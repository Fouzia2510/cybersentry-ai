import test from "node:test";
import assert from "node:assert/strict";
import { rateLimit } from "../src/lib/security/rate-limit.ts";

function request(headers: Record<string, string> = {}) {
  return new Request("https://cybersentryai.test/api", { headers });
}

function withoutUpstash() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  return () => {
    if (url === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = url;
    if (token === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = token;
  };
}

test("local development fallback allows the configured number and blocks the next", async () => {
  const restore = withoutUpstash();
  try {
    const key = "rate-limit-test-basic";
    assert.equal((await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.21" }), key, 2, 60_000)).allowed, true);
    assert.equal((await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.21" }), key, 2, 60_000)).allowed, true);
    const blocked = await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.21" }), key, 2, 60_000);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.ok(blocked.resetSeconds >= 1);
  } finally {
    restore();
  }
});

test("local development limits are isolated by client address", async () => {
  const restore = withoutUpstash();
  try {
    const key = "rate-limit-test-client-isolation";
    assert.equal((await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.22" }), key, 1, 60_000)).allowed, true);
    assert.equal((await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.23" }), key, 1, 60_000)).allowed, true);
    assert.equal((await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.22" }), key, 1, 60_000)).allowed, false);
  } finally {
    restore();
  }
});

test("prefers the Netlify client IP over the forwarded-for header", async () => {
  const restore = withoutUpstash();
  try {
    const key = "rate-limit-test-proxy-priority";
    const headers = {
      "x-nf-client-connection-ip": "198.51.100.24",
      "x-forwarded-for": "198.51.100.25",
    };
    assert.equal((await rateLimit(request(headers), key, 1, 60_000)).allowed, true);
    assert.equal((await rateLimit(request(headers), key, 1, 60_000)).allowed, false);
    assert.equal((await rateLimit(request({ "x-forwarded-for": "198.51.100.25" }), key, 1, 60_000)).allowed, true);
  } finally {
    restore();
  }
});

test("Upstash uses atomic shared counters and blocks across requests", async () => {
  const previousUrl = process.env.UPSTASH_REDIS_REST_URL;
  const previousToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const previousFetch = globalThis.fetch;
  let count = 0;
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const command = JSON.parse(String(init?.body)) as unknown[];
    assert.equal(command[0], "EVAL");
    assert.equal(command[2], "1");
    count += 1;
    return new Response(JSON.stringify({ result: [count, 30_000] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  try {
    const key = "rate-limit-test-shared";
    assert.equal((await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.30" }), key, 1, 60_000)).allowed, true);
    const blocked = await rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.30" }), key, 1, 60_000);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.equal(count, 2);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = previousUrl;
    if (previousToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = previousToken;
  }
});

test("configured Upstash failure fails closed instead of silently using per-instance memory", async () => {
  const previousUrl = process.env.UPSTASH_REDIS_REST_URL;
  const previousToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const previousFetch = globalThis.fetch;
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  globalThis.fetch = (async () => { throw new Error("simulated Redis outage"); }) as typeof fetch;

  try {
    const result = await rateLimit(request(), "rate-limit-test-outage", 5, 60_000);
    assert.equal(result.allowed, false);
    assert.equal(result.unavailable, true);
    assert.equal(result.resetSeconds, 60);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = previousUrl;
    if (previousToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = previousToken;
  }
});
