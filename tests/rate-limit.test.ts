import test from "node:test";
import assert from "node:assert/strict";
import { rateLimit } from "../src/lib/security/rate-limit.ts";

function request(headers: Record<string, string> = {}) {
  return new Request("https://cybersentryai.test/api", { headers });
}

function clearRedisConfig() {
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
}

test("in-memory fallback allows the configured number and blocks the next", async () => {
  clearRedisConfig();
  const key = "rate-limit-test-basic";
  assert.equal((await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.21" }), key, 2, 60_000)).allowed, true);
  assert.equal((await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.21" }), key, 2, 60_000)).allowed, true);

  const blocked = await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.21" }), key, 2, 60_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.backend, "memory");
  assert.ok(blocked.resetSeconds >= 1);
});

test("in-memory limits are isolated by client address", async () => {
  clearRedisConfig();
  const key = "rate-limit-test-client-isolation";
  assert.equal((await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.22" }), key, 1, 60_000)).allowed, true);
  assert.equal((await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.23" }), key, 1, 60_000)).allowed, true);
  assert.equal((await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.22" }), key, 1, 60_000)).allowed, false);
});

test("prefers the Netlify client IP over the forwarded-for header", async () => {
  clearRedisConfig();
  const key = "rate-limit-test-proxy-priority";
  const headers = {
    "x-nf-client-connection-ip": "198.51.100.24",
    "x-forwarded-for": "198.51.100.25",
  };
  assert.equal((await rateLimit(request(headers), key, 1, 60_000)).allowed, true);
  assert.equal((await rateLimit(request(headers), key, 1, 60_000)).allowed, false);
  assert.equal((await rateLimit(request({ "x-forwarded-for": "198.51.100.25" }), key, 1, 60_000)).allowed, true);
});

test("uses the shared Redis backend when configured", async () => {
  const originalFetch = globalThis.fetch;
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  globalThis.fetch = async () => new Response(JSON.stringify({ result: [1, 60_000] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
  try {
    const result = await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.30" }), "redis-test", 3, 60_000);
    assert.equal(result.backend, "redis");
    assert.equal(result.allowed, true);
    assert.equal(result.remaining, 2);
  } finally {
    globalThis.fetch = originalFetch;
    clearRedisConfig();
  }
});

test("fails closed when configured Redis is unavailable", async () => {
  const originalFetch = globalThis.fetch;
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  globalThis.fetch = async () => { throw new Error("network unavailable"); };
  try {
    const result = await rateLimit(request(), "redis-outage-test", 3, 60_000);
    assert.equal(result.backend, "unavailable");
    assert.equal(result.allowed, false);
  } finally {
    globalThis.fetch = originalFetch;
    clearRedisConfig();
  }
});

test("does not silently use memory when Redis configuration is incomplete", async () => {
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.test";
  try {
    const result = await rateLimit(request(), "redis-config-test", 3, 60_000);
    assert.equal(result.backend, "unavailable");
    assert.equal(result.allowed, false);
  } finally {
    clearRedisConfig();
  }
});

test("fails closed on non-success Redis HTTP responses", async () => {
  const originalFetch = globalThis.fetch;
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  globalThis.fetch = async () => new Response("server error", { status: 503 });
  try {
    const result = await rateLimit(request(), "redis-http-error-test", 3, 60_000);
    assert.equal(result.backend, "unavailable");
    assert.equal(result.allowed, false);
  } finally {
    globalThis.fetch = originalFetch;
    clearRedisConfig();
  }
});

test("fails closed on malformed Redis counter payloads", async () => {
  const originalFetch = globalThis.fetch;
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  globalThis.fetch = async () => new Response(JSON.stringify({ result: ["invalid", -1] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
  try {
    const result = await rateLimit(request(), "redis-malformed-test", 3, 60_000);
    assert.equal(result.backend, "unavailable");
    assert.equal(result.allowed, false);
  } finally {
    globalThis.fetch = originalFetch;
    clearRedisConfig();
  }
});

test("rejects Redis URLs that are not HTTPS", async () => {
  process.env.UPSTASH_REDIS_REST_URL = "http://redis.example.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  try {
    const result = await rateLimit(request(), "redis-insecure-url-test", 3, 60_000);
    assert.equal(result.backend, "unavailable");
    assert.equal(result.allowed, false);
  } finally {
    clearRedisConfig();
  }
});

test("normalizes surrounding quotes and whitespace in Redis environment values", async () => {
  const originalFetch = globalThis.fetch;
  process.env.UPSTASH_REDIS_REST_URL = '  "https://redis.example.test"  ';
  process.env.UPSTASH_REDIS_REST_TOKEN = '  "test-token"  ';
  let capturedUrl = "";
  let capturedAuth = "";
  globalThis.fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedAuth = new Headers(init?.headers).get("Authorization") ?? "";
    return new Response(JSON.stringify({ result: [1, 60_000] }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
  };
  try {
    const result = await rateLimit(request(), "redis-env-normalize-test", 3, 60_000);
    assert.equal(result.backend, "redis");
    assert.equal(capturedUrl, "https://redis.example.test/");
    assert.equal(capturedAuth, "Bearer test-token");
  } finally {
    globalThis.fetch = originalFetch;
    clearRedisConfig();
  }
});
