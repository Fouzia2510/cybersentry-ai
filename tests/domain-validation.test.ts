import test from "node:test";
import assert from "node:assert/strict";
import { validatePublicDomain } from "../src/lib/security/domain-validation.ts";

test("accepts normalized public-domain-shaped hostname", () => {
  const result = validatePublicDomain(" HTTPS://Example.COM ");
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.hostname, "example.com");
});

test("rejects IP literals and local/reserved suffixes", () => {
  for (const value of ["127.0.0.1", "localhost", "service.local", "test.example", "x.onion"]) {
    assert.equal(validatePublicDomain(value).ok, false, value);
  }
});

test("rejects credentials, paths, ports, wildcard and malformed labels", () => {
  for (const value of ["https://user:pass@example.com", "example.com/path", "example.com:8080", "*.example.com", "-bad.example.com", "bad..example.com"]) {
    assert.equal(validatePublicDomain(value).ok, false, value);
  }
});

test("rejects excessive input and non-string values", () => {
  assert.equal(validatePublicDomain("x".repeat(260)).ok, false);
  assert.equal(validatePublicDomain(null).ok, false);
});
