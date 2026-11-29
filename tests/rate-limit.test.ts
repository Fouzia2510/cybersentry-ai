import test from "node:test";
import assert from "node:assert/strict";
import { rateLimit } from "../src/lib/security/rate-limit.ts";

function request(headers: Record<string, string> = {}) {
  return new Request("https://cybersentryai.test/api", { headers });
}

test("rate limit allows the configured number of requests and blocks the next", () => {
  const key = "rate-limit-test-basic";
  assert.equal(rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.21" }), key, 2, 60_000).allowed, true);
  assert.equal(rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.21" }), key, 2, 60_000).allowed, true);

  const blocked = rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.21" }), key, 2, 60_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.resetSeconds >= 1);
});

test("rate limits are isolated by client address", () => {
  const key = "rate-limit-test-client-isolation";
  assert.equal(rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.22" }), key, 1, 60_000).allowed, true);
  assert.equal(rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.23" }), key, 1, 60_000).allowed, true);
  assert.equal(rateLimit(request({ "x-nf-client-connection-ip": "198.51.100.22" }), key, 1, 60_000).allowed, false);
});

test("prefers the Netlify client IP over the forwarded-for header", () => {
  const key = "rate-limit-test-proxy-priority";
  const headers = {
    "x-nf-client-connection-ip": "198.51.100.24",
    "x-forwarded-for": "198.51.100.25",
  };
  assert.equal(rateLimit(request(headers), key, 1, 60_000).allowed, true);
  assert.equal(rateLimit(request(headers), key, 1, 60_000).allowed, false);
  assert.equal(rateLimit(request({ "x-forwarded-for": "198.51.100.25" }), key, 1, 60_000).allowed, true);
});
