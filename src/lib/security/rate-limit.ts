import { createHash } from "node:crypto";

type Bucket = { count: number; resetAt: number };
export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetSeconds: number;
  unavailable?: boolean;
};

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

// The Lua script makes INCR + first-hit expiry one atomic Redis operation.
const REDIS_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
return { current, ttl }
`;

function localRateLimit(bucketKey: string, limit: number, windowMs: number): RateLimitResult {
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

  bucket.count += 1;
  return {
    allowed: bucket.count <= limit,
    remaining: Math.max(0, limit - bucket.count),
    resetSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}

/**
 * Uses Upstash Redis for cross-instance enforcement on Netlify. Local memory is
 * only a development fallback when neither Upstash variable is configured.
 * If a configured shared store is unavailable, requests fail closed.
 */
export async function rateLimit(
  request: Request,
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const client = request.headers.get("x-nf-client-connection-ip")?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "unknown";
  const clientHash = createHash("sha256").update(client).digest("hex").slice(0, 32);
  const bucketKey = `cybersentryai:ratelimit:${key}:${clientHash}`;

  const restUrl = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const restToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (!restUrl && !restToken) {
    return localRateLimit(bucketKey, limit, windowMs);
  }
  if (!restUrl || !restToken || !restUrl.startsWith("https://")) {
    return { allowed: false, remaining: 0, resetSeconds: 60, unavailable: true };
  }

  try {
    const response = await fetch(restUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${restToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        "EVAL",
        REDIS_SCRIPT,
        "1",
        bucketKey,
        String(windowMs),
      ]),
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });

    if (!response.ok) throw new Error(`Upstash HTTP ${response.status}`);
    const payload = await response.json() as { result?: unknown; error?: unknown };
    if (!Array.isArray(payload.result) || payload.result.length < 2) {
      throw new Error("Unexpected Upstash rate-limit response");
    }

    const count = Number(payload.result[0]);
    const ttlMs = Number(payload.result[1]);
    if (!Number.isSafeInteger(count) || count < 1 || !Number.isFinite(ttlMs) || ttlMs < 0) {
      throw new Error("Invalid Upstash rate-limit values");
    }

    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetSeconds: Math.max(1, Math.ceil(ttlMs / 1000)),
    };
  } catch {
    // Do not silently fall back to per-instance memory in production: that
    // would make configured shared limits appear stronger than they are.
    console.error("[rate-limit] Shared rate-limit store unavailable; request rejected.");
    return { allowed: false, remaining: 0, resetSeconds: 60, unavailable: true };
  }
}
