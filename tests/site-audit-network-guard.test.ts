import test from "node:test";
import assert from "node:assert/strict";
import { assertSuccessfulAssessmentStatus, isPublicIpv4, isPublicIpv6, normalizeDnsLookupError } from "../src/lib/security/site-audit.ts";

test("accepts representative globally routable IPv4 addresses", () => {
  for (const address of ["1.1.1.1", "8.8.8.8", "93.184.216.34"]) {
    assert.equal(isPublicIpv4(address), true, address);
  }
});

test("rejects private, loopback, link-local, shared and reserved IPv4 ranges", () => {
  for (const address of [
    "0.1.2.3", "10.0.0.1", "100.64.0.1", "100.127.255.254",
    "127.0.0.1", "169.254.1.1", "172.16.0.1", "172.31.255.254",
    "192.0.0.1", "192.0.2.10", "192.168.1.1", "198.18.0.1",
    "198.51.100.5", "203.0.113.10", "224.0.0.1", "240.0.0.1",
  ]) {
    assert.equal(isPublicIpv4(address), false, address);
  }
});

test("rejects malformed IPv4 input", () => {
  for (const address of ["", "localhost", "1.2.3", "256.1.1.1", "-1.2.3.4", "1.2.3.999"]) {
    assert.equal(isPublicIpv4(address), false, address);
  }
});


test("accepts successful HTTP response statuses for assessment", () => {
  for (const status of [200, 201, 204, 299]) {
    assert.doesNotThrow(() => assertSuccessfulAssessmentStatus(status));
  }
});

test("rejects redirects instead of following them during assessment", () => {
  for (const status of [300, 301, 302, 307, 308]) {
    assert.throws(
      () => assertSuccessfulAssessmentStatus(status),
      new RegExp(`redirected this domain \\(HTTP ${status}\\)`),
    );
  }
});

test("rejects HTTP 206 partial responses as incomplete assessments", () => {
  assert.throws(
    () => assertSuccessfulAssessmentStatus(206),
    /HTTP 206 Partial Content.*complete homepage response is required/,
  );
});

test("rejects non-success HTTP responses as incomplete assessments", () => {
  for (const status of [0, 199, 400, 401, 403, 404, 429, 500, 503]) {
    assert.throws(() => assertSuccessfulAssessmentStatus(status), /could not be assessed reliably/);
  }
});

test("normalizes DNS not-found and temporary resolver errors", () => {
  for (const code of ["ENOTFOUND", "EAI_AGAIN"]) {
    const error = Object.assign(new Error("resolver detail"), { code });
    assert.match(normalizeDnsLookupError(error).message, /DNS lookup failed or is temporarily unavailable/);
  }
});

test("preserves DNS timeout detail for actionable feedback", () => {
  const timeout = new Error("DNS lookup timed out after 5 seconds. Try again shortly.");
  assert.equal(normalizeDnsLookupError(timeout), timeout);
});

test("accepts representative globally routable IPv6 addresses", () => {
  for (const address of ["2606:4700:4700::1111", "2001:4860:4860::8888", "2a00:1450:4001::1"]) {
    assert.equal(isPublicIpv6(address), true, address);
  }
});

test("rejects private, local, transition and documentation IPv6 ranges", () => {
  for (const address of [
    "::", "::1", "fc00::1", "fd12:3456:789a::1", "fe80::1", "ff02::1",
    "2001:db8::1", "2001:0::1", "2001:1::1", "2002::1", "2001:10::1", "2001:20::1", "3fff::1",
    "::ffff:192.168.1.1", "64:ff9b::808:808",
  ]) {
    assert.equal(isPublicIpv6(address), false, address);
  }
});

test("rejects malformed IPv6 input", () => {
  for (const address of ["", "localhost", "2001:::1", "not-an-ip", "1.1.1.1"]) {
    assert.equal(isPublicIpv6(address), false, address);
  }
});
