import test from "node:test";
import assert from "node:assert/strict";
import { validatePublicDomain } from "../src/lib/security/domain-validation.ts";

test("accepts a public domain for the anonymous HTTPS demo", () => {
  const result = validatePublicDomain("example.com");
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.hostname, "example.com");
    assert.equal(result.normalizedUrl, "https://example.com");
  }
});

test("normalizes an HTTP URL to the HTTPS-only demo target", () => {
  const result = validatePublicDomain("http://example.com");
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.normalizedUrl, "https://example.com");
});

test("rejects private IPs, localhost, reserved suffixes and custom ports", () => {
  for (const value of [
    "127.0.0.1", "10.0.0.1", "localhost", "service.internal",
    "example.local", "example.test", "example.com:8443",
  ]) {
    const result = validatePublicDomain(value);
    assert.equal(result.ok, false, value);
  }
});

test("rejects credentials, paths, query strings and wildcard hosts", () => {
  for (const value of [
    "https://user:pass@example.com", "https://example.com/admin",
    "https://example.com/?q=test", "*.example.com",
  ]) {
    const result = validatePublicDomain(value);
    assert.equal(result.ok, false, value);
  }
});
