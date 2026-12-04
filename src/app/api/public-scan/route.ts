import { rateLimit } from "@/lib/security/rate-limit";
import { NextResponse } from "next/server";
import { validatePublicDomain } from "@/lib/security/domain-validation";
import { auditVerifiedWebsite } from "@/lib/security/site-audit";
import { getAccessToken, getAuthenticatedUser, isSameOriginRequest } from "@/lib/supabase-rest";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const throttle = await rateLimit(request, "public-website-scans", 3, 600000);
  if (throttle.backend === "unavailable") {
    return NextResponse.json({ error: "Rate-limit protection is temporarily unavailable. Please retry shortly." }, { status: 503, headers: { "Retry-After": String(throttle.resetSeconds) } });
  }
  if (!throttle.allowed) {
    return NextResponse.json({ error: "Public scan limit reached. Please wait before trying again." }, { status: 429, headers: { "Retry-After": String(throttle.resetSeconds) } });
  }

  const accessToken = await getAccessToken();
  if (!accessToken) return NextResponse.json({ error: "Sign in is required to run a public website assessment." }, { status: 401 });

  try {
    const user = await getAuthenticatedUser(accessToken);
    if (!user) return NextResponse.json({ error: "Your session has expired. Sign in again." }, { status: 401 });

    let body: unknown;
    try { body = await request.json(); } catch {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const input = typeof body === "object" && body !== null && "domain" in body
      ? (body as { domain?: unknown }).domain
      : undefined;
    const validated = validatePublicDomain(input);
    if (!validated.ok) return NextResponse.json(validated, { status: 400 });

    const audit = await auditVerifiedWebsite(validated.hostname);
    return NextResponse.json({
      ok: true,
      scan: {
        ...audit,
        scope: "One-time, non-invasive passive assessment of the public HTTPS homepage. No domain ownership verification, crawling, authentication, port scanning, exploitation, or intrusive requests. Results are not saved to scan history.",
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The public website assessment service is temporarily unavailable.";
    return NextResponse.json({ error: message }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
