import test from "node:test";
import assert from "node:assert/strict";
import { isPublicIpv4 } from "../src/lib/security/site-audit.ts";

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
