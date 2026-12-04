import { lookup } from "node:dns/promises";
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

async function resolvePinnedAddress(hostname: string) {
  // DNS lookups are bounded and the timer is always cleared to avoid lingering handles.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const records = await Promise.race([
      lookup(hostname, { all: true, verbatim: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("DNS lookup timed out after 5 seconds. Try again shortly.")), 5000);
      }),
    ]);
    const ipv4 = records.filter((record) => record.family === 4);
    if (!ipv4.length) throw new Error("The domain does not resolve to a public IPv4 address.");
    if (ipv4.some((record) => !isPublicIpv4(record.address))) {
      throw new Error("The domain resolves to a non-public network address and cannot be scanned.");
    }
    return ipv4[0].address;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function requestSite(hostname: string, address: string, method: "HEAD" | "GET"): Promise<SiteResponse> {
  return new Promise((resolve, reject) => {
    const pinnedLookup = ((_: string, options: unknown, callback: (...args: unknown[]) => void) => {
      // Node may request either the single-address or all-address lookup shape.
      if (typeof options === "object" && options !== null && "all" in options && (options as { all?: boolean }).all) {
        callback(null, [{ address, family: 4 }]);
      } else {
        callback(null, address, 4);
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
        // Read response headers only; the response is destroyed immediately below, so no body is downloaded.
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
  try {
    address = await resolvePinnedAddress(hostname);
  } catch (error) {
    throw normalizeDnsLookupError(error);
  }
  // Inspect the same response path browsers use. Some hosting platforms
  // return different security headers for HEAD than for a normal page GET.
  let response: SiteResponse;
  try {
    response = await requestSite(hostname, address, "GET");
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "";
    if (code === "ECONNREFUSED") throw new Error("The domain resolved, but its HTTPS server refused the connection on port 443. Configure an HTTPS web server before scanning.");
    if (code === "CERT_HAS_EXPIRED" || code === "CERT_INVALID" || code === "ERR_TLS_CERT_ALTNAME_INVALID") throw new Error("The HTTPS connection failed certificate validation. Check the site TLS certificate and hostname.");
    if (error instanceof Error && error.message.includes("timed out")) throw error;
    throw new Error("Could not establish a safe HTTPS connection. Check that a website is hosted on this domain and HTTPS is enabled.");
  }
  if (response.statusCode === 405 || response.statusCode === 501) {
    response = await requestSite(hostname, address, "HEAD");
  }

  // A reachable error page or redirect is not a completed security assessment.
  // Do not award a misleading score from headers on an authentication/error page
  // or silently follow redirects to a different host.
  assertSuccessfulAssessmentStatus(response.statusCode);

  const findings: SecurityFinding[] = [];
  const headers = response.headers;
  const csp = typeof headers["content-security-policy"] === "string" ? headers["content-security-policy"] : "";
  const hsts = typeof headers["strict-transport-security"] === "string" ? headers["strict-transport-security"].toLowerCase() : "";
  const permissions = typeof headers["permissions-policy"] === "string" ? headers["permissions-policy"] : "";
  const cacheControl = typeof headers["cache-control"] === "string" ? headers["cache-control"].toLowerCase() : "";
  const setCookies = headers["set-cookie"];
  const cookieValues = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
  const checks: Array<{ code: string; title: string; status: "pass" | "fail" | "info" | "not_applicable"; severity: FindingSeverity; deduction: number; evidence?: string; recommendation: string }> = [];
  const record = (code: string, title: string, passed: boolean | null, severity: FindingSeverity, deduction: number, recommendation: string, evidence?: string) => {
    checks.push({ code, title, status: passed === null ? "not_applicable" : passed ? "pass" : "fail", severity, deduction, recommendation, ...(evidence ? { evidence } : {}) });
    if (passed === false) findings.push(finding(code, severity, title, "The homepage HTTPS response did not meet this security baseline check" + (evidence ? " (" + evidence + ")" : "") + ".", recommendation, deduction, evidence));
  };

  // 21-point passive baseline. These checks inspect only the verified
  // hostname's HTTPS response and TLS handshake; they do not crawl or exploit.
  record("tls-modern", "Modern TLS protocol", response.tlsProtocol ? ["TLSv1.2", "TLSv1.3"].includes(response.tlsProtocol) : null, "high", 12, "Enable TLS 1.2 or TLS 1.3 and disable obsolete protocol versions.", response.tlsProtocol ?? undefined);
  const expiry = response.certificateValidTo ? Date.parse(response.certificateValidTo) : Number.NaN;
  const daysRemaining = Number.isFinite(expiry) ? Math.floor((expiry - Date.now()) / 86_400_000) : null;
  record("certificate-validity", "TLS certificate validity", daysRemaining === null ? null : daysRemaining >= 30, "high", 12, "Renew the TLS certificate and confirm automated renewal is operating.", daysRemaining === null ? undefined : String(daysRemaining) + " days remaining");
  record("hsts-present", "HSTS header", Boolean(hsts), "medium", 7, "Set Strict-Transport-Security with a suitable max-age.");
  const maxAgeMatch = hsts.match(/(?:^|;)\s*max-age=(\d+)/);
  const maxAge = maxAgeMatch ? Number(maxAgeMatch[1]) : null;
  record("hsts-max-age", "HSTS max-age", maxAge === null ? false : maxAge >= 15_768_000, "medium", 5, "Set HSTS max-age to at least 15,768,000 seconds after confirming HTTPS works across the site.", maxAge === null ? "max-age missing" : "max-age=" + maxAge);
  record("hsts-subdomains", "HSTS subdomain coverage", hsts ? /(?:^|;)\s*includesubdomains(?:;|$)/.test(hsts) : false, "low", 2, "Add includeSubDomains only after confirming every subdomain supports HTTPS.");
  record("hsts-preload", "HSTS preload readiness", hsts ? /(?:^|;)\s*preload(?:;|$)/.test(hsts) : false, "info", 1, "Consider HSTS preload only after reviewing eligibility and operational impact.");
  record("csp-present", "Content Security Policy", Boolean(csp), "medium", 8, "Deploy a tested Content-Security-Policy for the application.");
  record("csp-default-src", "CSP default-src directive", csp ? /(?:^|;)\s*default-src\s+/i.test(csp) : false, "medium", 5, "Define a restrictive default-src directive and explicit resource directives.");
  const unsafeCsp = csp.match(/(?:'unsafe-inline'|'unsafe-eval'|\*)/gi) ?? [];
  record("csp-unsafe-sources", "CSP unsafe source review", csp ? unsafeCsp.length === 0 : false, "medium", 5, "Remove broad wildcard sources and avoid unsafe-inline/unsafe-eval; use nonces or hashes where needed.", unsafeCsp.length ? unsafeCsp.join(", ") : undefined);
  record("csp-frame-ancestors", "CSP frame-ancestors", csp ? /(?:^|;)\s*frame-ancestors\s+/i.test(csp) : false, "low", 3, "Set frame-ancestors to 'none' or an explicit trusted-origin allowlist.");
  record("nosniff", "MIME sniffing protection", hasHeader(headers, "x-content-type-options") && String(headers["x-content-type-options"]).toLowerCase() === "nosniff", "low", 3, "Set X-Content-Type-Options: nosniff.");
  const referrer = typeof headers["referrer-policy"] === "string" ? headers["referrer-policy"].toLowerCase() : "";
  record("referrer-policy", "Referrer Policy", Boolean(referrer) && !["unsafe-url", "no-referrer-when-downgrade"].includes(referrer), "low", 2, "Set Referrer-Policy: strict-origin-when-cross-origin or a stricter suitable policy.");
  record("permissions-policy", "Permissions Policy", Boolean(permissions), "low", 2, "Disable browser capabilities the application does not require, such as camera, microphone and geolocation.");
  record("coop", "Cross-Origin-Opener-Policy", hasHeader(headers, "cross-origin-opener-policy"), "low", 2, "Set an appropriate Cross-Origin-Opener-Policy, commonly same-origin.");
  record("corp", "Cross-Origin-Resource-Policy", hasHeader(headers, "cross-origin-resource-policy"), "info", 1, "Set Cross-Origin-Resource-Policy where compatible with the resources served.");
  record("coep", "Cross-Origin-Embedder-Policy", hasHeader(headers, "cross-origin-embedder-policy"), "info", 1, "Consider Cross-Origin-Embedder-Policy if the application requires cross-origin isolation.");
  record("server-banner", "Server version disclosure", !hasHeader(headers, "server") || !/\d/.test(String(headers.server)), "info", 1, "Avoid exposing detailed server product and version information.", typeof headers.server === "string" ? headers.server : undefined);
  record("powered-by", "Technology banner disclosure", !hasHeader(headers, "x-powered-by"), "low", 2, "Remove the X-Powered-By response header.");
  const cookieAuditApplicable = cookieValues.length > 0;
  const cookieFlagsOk = cookieValues.every((cookie) => /;\s*secure(?:;|$)/i.test(cookie) && /;\s*httponly(?:;|$)/i.test(cookie) && /;\s*samesite=(strict|lax)(?:;|$)/i.test(cookie));
  record("cookie-flags", "Session cookie security flags", cookieAuditApplicable ? cookieFlagsOk : null, "high", 8, "Set Secure, HttpOnly and SameSite=Lax or Strict on session cookies.", cookieAuditApplicable && !cookieFlagsOk ? "One or more Set-Cookie values lack required flags" : undefined);
  const isHtml = typeof headers["content-type"] === "string" && /text\/html/i.test(headers["content-type"]);
  record("html-cache-policy", "HTML cache policy", isHtml ? (Boolean(cacheControl) && !/public/i.test(cacheControl)) : null, "low", 2, "Review HTML caching; use private/no-store for authenticated or sensitive pages.", cacheControl || undefined);
  const cors = typeof headers["access-control-allow-origin"] === "string" ? headers["access-control-allow-origin"].trim() : "";
  record("cors-wildcard", "Wildcard CORS policy", cors ? cors !== "*" : true, "medium", 5, "Avoid wildcard Access-Control-Allow-Origin on endpoints that handle user data or credentials.", cors || undefined);

  const score = Math.max(0, 100 - findings.reduce((total, item) => total + item.deduction, 0));
  const passedChecks = checks.filter((item) => item.status === "pass").length;
  const failedChecks = checks.filter((item) => item.status === "fail").length;
  const notApplicableChecks = checks.filter((item) => item.status === "not_applicable").length;
  return {
    domain: hostname,
    checkedAt: new Date().toISOString(),
    httpStatus: response.statusCode,
    tlsProtocol: response.tlsProtocol,
    score,
    checks,
    checksEvaluated: checks.length,
    checksPassed: passedChecks,
    checksFailed: failedChecks,
    checksNotApplicable: notApplicableChecks,
    findings,
    summary: {
      total: findings.length,
      critical: findings.filter((item) => item.severity === "critical").length,
      high: findings.filter((item) => item.severity === "high").length,
      medium: findings.filter((item) => item.severity === "medium").length,
      low: findings.filter((item) => item.severity === "low").length,
      info: findings.filter((item) => item.severity === "info").length,
    },
    scope: "21-point passive HTTPS configuration baseline for the verified domain homepage. Not a penetration test, application code audit, crawl, or guarantee that the website is vulnerability-free.",
  };
}
