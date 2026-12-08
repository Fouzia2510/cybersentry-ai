import { NextResponse } from "next/server";
import { rateLimit } from "@/lib/security/rate-limit";
import { validatePublicDomain } from "@/lib/security/domain-validation";
import { auditVerifiedWebsite } from "@/lib/security/site-audit";
import { isSameOriginRequest } from "@/lib/supabase-rest";

const noStore = { "Cache-Control": "no-store, max-age=0" };

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403, headers: noStore });
  }

  // Production must use the shared Upstash counter; never silently downgrade
  // anonymous quotas to per-instance memory on a public SaaS deployment.
  if (process.env.NODE_ENV === "production" &&
      (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN)) {
    return NextResponse.json({ error: "The free scan service is not configured for public use yet." }, { status: 503, headers: noStore });
  }

  // Anonymous demo: three passive HTTPS checks per source IP per 24 hours.
  // Upstash is configured for shared enforcement; fail closed if unavailable.
  const throttle = await rateLimit(request, "public-demo-scan", 3, 24 * 60 * 60 * 1000);
  if (throttle.unavailable) {
    return NextResponse.json({ error: "The free scan service is temporarily unavailable. Please retry later." }, { status: 503, headers: noStore });
  }
  if (!throttle.allowed) {
    return NextResponse.json(
      { error: "You have used today's three free demo scans from this network. Create an account to manage verified domains and saved reports.", resetSeconds: throttle.resetSeconds },
      { status: 429, headers: { ...noStore, "Retry-After": String(throttle.resetSeconds) } },
    );
  }
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return NextResponse.json({ error: "Content-Type must be application/json." }, { status: 415, headers: noStore });
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > 2048) {
    return NextResponse.json({ error: "Request is too large." }, { status: 413, headers: noStore });
  }

  let body: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) return NextResponse.json({ error: "Request body is required." }, { status: 400, headers: noStore });
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 2048) {
        await reader.cancel();
        return NextResponse.json({ error: "Request is too large." }, { status: 413, headers: noStore });
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400, headers: noStore });
  }

  const input = typeof body === "object" && body !== null && "domain" in body
    ? (body as { domain?: unknown }).domain
    : undefined;
  const validated = validatePublicDomain(input);
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400, headers: noStore });

  try {
    // The shared audit engine resolves and pins a public IPv4 or IPv6 address,
    // rejects any private/reserved DNS answer, validates TLS, and never follows redirects.
    // This route deliberately does not require DNS ownership or write customer data.
    const audit = await auditVerifiedWebsite(validated.hostname);
    return NextResponse.json({
      ok: true,
      demo: true,
      saved: false,
      remainingToday: throttle.remaining,
      scan: {
        ...audit,
        scope: "Free anonymous demo: passive HTTPS homepage response, selected security headers, TLS protocol and certificate expiry. Public IPv4 and IPv6 hosts only. No crawling, exploit testing, malware detection or continuous monitoring.",
      },
    }, { headers: noStore });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The website could not be assessed safely.";
    return NextResponse.json({ error: message }, { status: 502, headers: noStore });
  }
}
