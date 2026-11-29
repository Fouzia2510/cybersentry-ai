import { createHash } from "node:crypto";

type Bucket = { count: number; resetAt: number };
type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetSeconds: number;
  backend: "redis" | "memory" | "unavailable";
};

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;
const REDIS_SCRIPT = [
  "local count = redis.call('INCR', KEYS[1])",
  "local ttl = redis.call('PTTL', KEYS[1])",
  "if count == 1 or ttl < 0 then",
  "  redis.call('PEXPIRE', KEYS[1], ARGV[1])",
  "  ttl = tonumber(ARGV[1])",
  "end",
  "return {count, ttl}",
].join("\n");

function getClientKey(request: Request) {
  const client = request.headers.get("x-nf-client-connection-ip")?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "unknown";
  return createHash("sha256").update(client).digest("hex");
}

function memoryRateLimit(bucketKey: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  for (const [candidate, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(candidate);
  }
  let bucket = buckets.get(bucketKey);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(bucketKey, bucket);
  }
  if (buckets.size > MAX_BUCKETS) {
    const oldest = buckets.keys().next().value;
    if (oldest) buckets.delete(oldest);
  }
  bucket.count++;
  return {
    allowed: bucket.count <= limit,
    remaining: Math.max(0, limit - bucket.count),
    resetSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    backend: "memory",
  };
}

/**
 * Uses Upstash Redis REST + an atomic Lua script when configured.
 * The in-memory fallback is explicitly best-effort and is not shared between
 * serverless instances. A configured-but-unavailable Redis store fails closed.
 */
export async function rateLimit(
  request: Request,
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const hasRedisConfig = Boolean(redisUrl || redisToken);
  const bucketKey = `cybersentryai:ratelimit:${key}:${getClientKey(request)}`;

  if (!hasRedisConfig) return memoryRateLimit(bucketKey, limit, windowMs);
  if (!redisUrl || !redisToken) {
    return { allowed: false, remaining: 0, resetSeconds: 30, backend: "unavailable" };
  }

  try {
    const parsedUrl = new URL(redisUrl);
    if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
      throw new Error("Invalid Redis REST URL");
    }
    const response = await fetch(parsedUrl.toString(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redisToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["EVAL", REDIS_SCRIPT, "1", bucketKey, String(windowMs)]),
      cache: "no-store",
      signal: AbortSignal.timeout(1_500),
    });
    if (!response.ok) throw new Error("Redis rate-limit request failed");
    const payload = await response.json() as { result?: unknown; error?: string };
    if (payload.error || !Array.isArray(payload.result)) throw new Error("Invalid Redis rate-limit response");

    const [count, ttl] = payload.result;
    if (
      typeof count !== "number" || !Number.isSafeInteger(count) || count < 1
      || typeof ttl !== "number" || !Number.isFinite(ttl) || ttl < 0
    ) {
      throw new Error("Invalid Redis rate-limit counters");
    }
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetSeconds: Math.max(1, Math.ceil(ttl / 1000)),
      backend: "redis",
    };
  } catch {
    // Do not silently fall back to per-instance counters when shared enforcement
    // was explicitly configured: that would create a false sense of protection.
    return { allowed: false, remaining: 0, resetSeconds: 30, backend: "unavailable" };
  }
}
