import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import https from "node:https";
import type { TLSSocket } from "node:tls";

export type FindingSeverity = "critical" | "high" | "medium" | "low" | "info";

export type SecurityFinding = {
  code: string;
  severity: FindingSeverity;
  title: string;
  description: string;
  recommendation: string;
  evidence?: string;
  deduction: number;
};

type SiteResponse = {
  statusCode: number;
  headers: import("node:http").IncomingHttpHeaders;
  tlsProtocol: string | null;
  certificateValidTo: string | null;
};


export function normalizeDnsLookupError(error: unknown): Error {
  const code = error && typeof error === "object" && "code" in error
    ? String((error as { code?: unknown }).code)
    : "";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return new Error("DNS lookup failed or is temporarily unavailable. Confirm the domain DNS records and try again.");
  }
  if (error instanceof Error) return error;
  return new Error("DNS lookup failed. Confirm the domain DNS records and try again.");
}

export function assertSuccessfulAssessmentStatus(statusCode: number) {
  if (statusCode >= 300 && statusCode < 400) {
    throw new Error(`The HTTPS server redirected this domain (HTTP ${statusCode}). Configure the verified hostname to serve the website directly over HTTPS, then scan again.`);
  }
  if (statusCode === 206) {
    throw new Error("The HTTPS server returned HTTP 206 Partial Content. A complete homepage response is required for a reliable assessment; check the website's range-response configuration and try again.");
  }
  if (statusCode < 200 || statusCode >= 300) {
    throw new Error(`The HTTPS server returned HTTP ${statusCode}. The page could not be assessed reliably; fix the website response and try again.`);
  }
}

export function isPublicIpv4(address: string) {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b, c] = parts;
  if (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 192 && b === 175 && c === 48) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  ) return false;
  return true;
}

function parseIpv6(address: string): bigint | null {
  if (isIP(address) !== 6 || address.includes("%")) return null;
  let input = address.toLowerCase();

  // Convert an IPv4-embedded tail into its two hexadecimal IPv6 groups.
  if (input.includes(".")) {
    const separator = input.lastIndexOf(":");
    const octets = input.slice(separator + 1).split(".").map(Number);
    if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
    const high = (octets[0] << 8) | octets[1];
    const low = (octets[2] << 8) | octets[3];
    input = `${input.slice(0, separator)}:${high.toString(16)}:${low.toString(16)}`;
  }

  const halves = input.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const groups = [...left, ...Array.from({ length: missing }, () => "0"), ...right];
  if (groups.length !== 8 || groups.some((group) => !/^[a-f0-9]{1,4}$/.test(group))) return null;

  return groups.reduce((value, group) => (value << 16n) | BigInt(`0x${group}`), 0n);
}

export function isPublicIpv6(address: string) {
  const value = parseIpv6(address);
  if (value === null) return false;

  const first = Number((value >> 112n) & 0xffffn);
  const second = Number((value >> 96n) & 0xffffn);

  // Only global-unicast 2000::/3 is eligible. Exclude special-purpose,
  // documentation, transition and benchmarking ranges within that block.
  if (first < 0x2000 || first > 0x3fff) return false;
  if (first === 0x2001 && second <= 0x01ff) return false; // 2001::/23
  if (first === 0x2001 && second === 0x0db8) return false; // 2001:db8::/32
  if (first === 0x2002) return false; // 6to4 transition
  if (first === 0x3fff && second <= 0x0fff) return false; // 3fff::/20 documentation
  return true;
}

type PinnedAddress = { address: string; family: 4 | 6 };

async function resolvePinnedAddress(hostname: string): Promise<PinnedAddress> {
  // Resolve A and AAAA together, reject mixed public/private answers, then pin
  // the connection to one vetted address to prevent a second DNS lookup.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const records = await Promise.race([
      lookup(hostname, { all: true, verbatim: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("DNS lookup timed out after 5 seconds. Try again shortly.")), 5000);
      }),
    ]);
    if (!records.length) throw new Error("The domain does not resolve to a public IP address.");
    const safe = records.every((record) =>
      record.family === 4 ? isPublicIpv4(record.address)
        : record.family === 6 ? isPublicIpv6(record.address)
          : false
    );
    if (!safe) throw new Error("The domain resolves to a non-public or unsupported network address and cannot be scanned.");
    const selected = records.find((record) => record.family === 4) ?? records.find((record) => record.family === 6);
    if (!selected) throw new Error("The domain does not resolve to a supported public IP address.");
    return { address: selected.address, family: selected.family as 4 | 6 };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function requestSite(hostname: string, address: string, family: 4 | 6, method: "HEAD" | "GET"): Promise<SiteResponse> {
  return new Promise((resolve, reject) => {
    const pinnedLookup = ((_: string, options: unknown, callback: (...args: unknown[]) => void) => {
      // Node may request either the single-address or all-address lookup shape.
      if (typeof options === "object" && options !== null && "all" in options && (options as { all?: boolean }).all) {
        callback(null, [{ address, family }]);
      } else {
        callback(null, address, family);
      }
    }) as NonNullable<import("node:https").RequestOptions["lookup"]>;

    const agent = new https.Agent({ keepAlive: false, lookup: pinnedLookup });
    const request = https.request({
      hostname,
      port: 443,
      path: "/",
      method,
      agent,
      lookup: pinnedLookup,
      servername: hostname,
      timeout: 8000,
      maxHeaderSize: 16 * 1024,
      headers: {
        "User-Agent": "CyberSentryAI-SecurityAudit/1.0",
        Accept: "text/html,application/xhtml+xml",

      },
    }, (response) => {
      clearTimeout(deadline);
      const socket = response.socket as TLSSocket;
      const certificate = socket.getPeerCertificate();
      const result: SiteResponse = {
        statusCode: response.statusCode ?? 0,
        headers: response.headers,
        tlsProtocol: socket.getProtocol() ?? null,
        certificateValidTo: certificate?.valid_to ?? null,
      };
      response.destroy();
      agent.destroy();
      resolve(result);
    });

    // Enforce a wall-clock deadline, not only an idle-socket timeout. A server
    // that slowly trickles response bytes must not keep a scan worker occupied.
    const deadline = setTimeout(() => {
      request.destroy(new Error("HTTPS connection timed out after 8 seconds. The domain resolved, but no web-server response completed on port 443. Confirm HTTPS hosting is configured and reachable."));
    }, 8000);
    request.once("error", (error) => {
      clearTimeout(deadline);
      agent.destroy();
      reject(error);
    });
    request.end();
  });
}

function hasHeader(headers: SiteResponse["headers"], name: string) {
  const value = headers[name.toLowerCase()];
  return typeof value === "string" ? value.trim().length > 0 : Array.isArray(value) && value.length > 0;
}

function finding(
  code: string,
  severity: FindingSeverity,
  title: string,
  description: string,
  recommendation: string,
  deduction: number,
  evidence?: string,
): SecurityFinding {
  return { code, severity, title, description, recommendation, deduction, ...(evidence ? { evidence } : {}) };
}

export async function auditVerifiedWebsite(hostname: string) {
  let address: string;
  let addressFamily: 4 | 6;
  try {
    const pinned = await resolvePinnedAddress(hostname);
    address = pinned.address;
    addressFamily = pinned.family;
  } catch (error) {
    throw normalizeDnsLookupError(error);
  }
  // Inspect the same response path browsers use. Some hosting platforms
  // return different security headers for HEAD than for a normal page GET.
  let response: SiteResponse;
  try {
    response = await requestSite(hostname, address, addressFamily, "GET");
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "";
    if (code === "ECONNREFUSED") throw new Error("The domain resolved, but its HTTPS server refused the connection on port 443. Configure an HTTPS web server before scanning.");
    if (code === "CERT_HAS_EXPIRED" || code === "CERT_INVALID" || code === "ERR_TLS_CERT_ALTNAME_INVALID") throw new Error("The HTTPS connection failed certificate validation. Check the site TLS certificate and hostname.");
    if (error instanceof Error && error.message.includes("timed out")) throw error;
    throw new Error("Could not establish a safe HTTPS connection. Check that a website is hosted on this domain and HTTPS is enabled.");
  }
  if (response.statusCode === 405 || response.statusCode === 501) {
    response = await requestSite(hostname, address, addressFamily, "HEAD");
  }

  // A reachable error page or redirect is not a completed security assessment.
  // Do not award a misleading score from headers on an authentication/error page
  // or silently follow redirects to a different host.
  assertSuccessfulAssessmentStatus(response.statusCode);

  const findings: SecurityFinding[] = [];
  const headers = response.headers;
  const csp = typeof headers["content-security-policy"] === "string" ? headers["content-security-policy"] : "";

  if (!hasHeader(headers, "strict-transport-security")) {
    findings.push(finding("missing-hsts", "medium", "HTTP Strict Transport Security is missing", "The HTTPS response does not include a Strict-Transport-Security header.", "Configure HSTS with an appropriate max-age. Add includeSubDomains only after confirming all subdomains support HTTPS.", 10));
  }
  if (!csp) {
    findings.push(finding("missing-csp", "medium", "Content Security Policy is missing", "No Content-Security-Policy header was observed on the homepage response.", "Deploy a tested Content Security Policy that restricts script, object, base, and frame sources.", 12));
  }
  if (!hasHeader(headers, "x-content-type-options")) {
    findings.push(finding("missing-nosniff", "low", "MIME-sniffing protection is missing", "The response does not include X-Content-Type-Options.", "Set X-Content-Type-Options: nosniff.", 4));
  }
  if (!hasHeader(headers, "x-frame-options") && !/frame-ancestors/i.test(csp)) {
    findings.push(finding("missing-frame-protection", "low", "Clickjacking protection is missing", "Neither X-Frame-Options nor a CSP frame-ancestors directive was observed.", "Set a suitable frame-ancestors CSP directive, or X-Frame-Options where legacy support is required.", 5));
  }
  if (!hasHeader(headers, "referrer-policy")) {
    findings.push(finding("missing-referrer-policy", "low", "Referrer Policy is missing", "The response does not define how much referrer information browsers should send.", "Set Referrer-Policy: strict-origin-when-cross-origin or a stricter policy suitable for the application.", 3));
  }
  if (!hasHeader(headers, "permissions-policy")) {
    findings.push(finding("missing-permissions-policy", "info", "Permissions Policy is not defined", "The response does not include a Permissions-Policy header.", "Explicitly disable browser capabilities that the site does not use, such as camera, microphone, and geolocation.", 1));
  }
  if (response.tlsProtocol && !["TLSv1.2", "TLSv1.3"].includes(response.tlsProtocol)) {
    findings.push(finding("legacy-tls", "high", "Legacy TLS protocol observed", `The TLS connection negotiated ${response.tlsProtocol}.`, "Configure the web server to support TLS 1.2 or TLS 1.3 and disable obsolete protocol versions.", 20, response.tlsProtocol));
  }
  if (response.certificateValidTo) {
    const expiry = Date.parse(response.certificateValidTo);
    const daysRemaining = Math.floor((expiry - Date.now()) / 86_400_000);
    if (Number.isFinite(expiry) && daysRemaining < 30) {
      findings.push(finding("certificate-expiring", daysRemaining < 7 ? "high" : "medium", "TLS certificate is expiring soon", `The presented TLS certificate expires in approximately ${Math.max(0, daysRemaining)} days.`, "Renew the TLS certificate and verify automatic renewal is working.", daysRemaining < 7 ? 15 : 8, response.certificateValidTo));
    }
  }

  const score = Math.max(0, 100 - findings.reduce((total, item) => total + item.deduction, 0));
  return {
    domain: hostname,
    checkedAt: new Date().toISOString(),
    httpStatus: response.statusCode,
    tlsProtocol: response.tlsProtocol,
    score,
    findings,
    summary: {
      total: findings.length,
      critical: findings.filter((item) => item.severity === "critical").length,
      high: findings.filter((item) => item.severity === "high").length,
      medium: findings.filter((item) => item.severity === "medium").length,
      low: findings.filter((item) => item.severity === "low").length,
      info: findings.filter((item) => item.severity === "info").length,
    },
    scope: "Passive HTTPS configuration checks for the verified domain homepage. No exploitation or intrusive testing is performed.",
  };
}
