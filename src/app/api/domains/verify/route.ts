import { rateLimit } from "@/lib/security/rate-limit";
import { createHmac, timingSafeEqual } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import { NextResponse } from "next/server";
import { validatePublicDomain } from "@/lib/security/domain-validation";
import {
  getAccessToken,
  getAuthenticatedUser,
  isSameOriginRequest,
  supabaseServiceRoleRequest,
  supabaseUserRequest,
} from "@/lib/supabase-rest";

export async function POST(request: Request) {
  const throttle = await rateLimit(request, "verify", 8, 600000);
  if (throttle.unavailable) return NextResponse.json({ error: "Security rate limiting is temporarily unavailable. Please retry shortly." }, { status: 503 });
  if (!throttle.allowed) return NextResponse.json({ error: "Too many requests. Please wait and retry." }, { status: 429, headers: { "Retry-After": String(throttle.resetSeconds) } });
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const accessToken = await getAccessToken();
  if (!accessToken) return NextResponse.json({ error: "Sign in is required." }, { status: 401 });
  try {
    const user = await getAuthenticatedUser(accessToken);
    if (!user) return NextResponse.json({ error: "Your session has expired. Sign in again." }, { status: 401 });
    let body: unknown;
    try { body = await request.json(); } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }
    const input = typeof body === "object" && body !== null && "domain" in body ? (body as {domain?: unknown}).domain : undefined;
    const token = typeof body === "object" && body !== null && "token" in body ? (body as {token?: unknown}).token : undefined;
    const validated = validatePublicDomain(input);
    if (!validated.ok) return NextResponse.json(validated, { status: 400 });
    if (typeof token !== "string" || token.length > 256 || !/^\d+\.[a-f0-9]{64}$/.test(token)) {
      return NextResponse.json({ error: "Verification token is invalid." }, { status: 400 });
    }

    const lookup = await supabaseUserRequest(
      `domains?domain=eq.${encodeURIComponent(validated.hostname)}&select=id,verification_status&limit=1`,
      accessToken,
    );
    if (!lookup.ok) return NextResponse.json({ error: "Could not load your domain record." }, { status: 503 });
    const rows = await lookup.json() as Array<{id:string; verification_status:string}>;
    if (!rows.length || rows[0].verification_status !== "pending") {
      return NextResponse.json({ error: "No pending domain verification was found in your workspace." }, { status: 404 });
    }

    const [expiresText, supplied] = token.split(".");
    const expires = Number(expiresText);
    if (!Number.isSafeInteger(expires) || expires <= Math.floor(Date.now() / 1000)) {
      return NextResponse.json({ error: "Verification token expired. Generate a new DNS challenge." }, { status: 400 });
    }
    const secret = process.env.DOMAIN_VERIFICATION_SECRET;
    if (!secret || secret.length < 32) return NextResponse.json({ error: "Verification service is not configured." }, { status: 503 });
    const expected = createHmac("sha256", secret).update(`cybersentryai:v1:${validated.hostname}:${expires}`).digest("hex");
    const expectedBuffer = Buffer.from(expected, "hex");
    const suppliedBuffer = Buffer.from(supplied, "hex");
    if (expectedBuffer.length !== suppliedBuffer.length || !timingSafeEqual(expectedBuffer, suppliedBuffer)) {
      return NextResponse.json({ error: "Verification token is invalid." }, { status: 400 });
    }

    // Check both supported TXT locations and briefly retry DNS propagation.
    let matched = false;
    let lastDnsError = "";
    const txtHosts = [`cybersentryai-verification.${validated.hostname}`, validated.hostname];
    for (let attempt = 0; attempt < 4 && !matched; attempt++) {
      for (const txtHost of txtHosts) {
        try {
          const records = await resolveTxt(txtHost);
          if (records.some((record) => record.join("") === token)) {
            matched = true;
            break;
          }
        } catch (error) {
          lastDnsError = error instanceof Error ? error.message : "DNS lookup failed";
        }
      }
      if (!matched && attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    if (!matched) {
      const duckdns = validated.hostname.endsWith(".duckdns.org");
      return NextResponse.json({ error: duckdns
        ? "DuckDNS TXT challenge was published but is not visible in DNS yet. Wait a few seconds and retry Verify. " + (lastDnsError ? "DNS detail: " + lastDnsError : "")
        : "DNS TXT value was not found or did not match. Add the exact challenge value to your DNS provider and retry." }, { status: 409 });
    }

    // Only the trusted server may persist verification after the DNS proof.
    // The database RPC no longer accepts ordinary authenticated customer JWTs.
    const verified = await supabaseServiceRoleRequest("rpc/mark_domain_verified", {
      method: "POST",
      body: JSON.stringify({ p_domain: validated.hostname, p_user_id: user.id }),
    });
    if (!verified.ok) return NextResponse.json({ error: "DNS matched, but the server could not persist verification. Check the server-only Supabase key and database migration." }, { status: 503 });
    const result = await verified.json();
    if (!result || (Array.isArray(result) && result.length === 0)) {
      return NextResponse.json({ error: "Domain verification could not be persisted for this account." }, { status: 409 });
    }
    return NextResponse.json({ ok: true, domain: validated.hostname, status: "verified", message: "Domain ownership verified. You can now run passive HTTPS security checks from Website Scanner." });
  } catch {
    return NextResponse.json({ error: "DNS verification service failed. Please retry." }, { status: 503 });
  }
}
