import { rateLimit } from "@/lib/security/rate-limit";
import { NextResponse } from "next/server";
import { validatePublicDomain } from "@/lib/security/domain-validation";
import {
  getAccessToken,
  getAuthenticatedUser,
  isSameOriginRequest,
  supabaseServiceRoleRequest,
} from "@/lib/supabase-rest";

export async function DELETE(request: Request) {
  const throttle = await rateLimit(request, "domains-delete", 5, 600000);
  if (throttle.unavailable) {
    return NextResponse.json({ error: "Security rate limiting is temporarily unavailable. Please retry shortly." }, { status: 503 });
  }
  if (!throttle.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait and retry." },
      { status: 429, headers: { "Retry-After": String(throttle.resetSeconds) } },
    );
  }
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const accessToken = await getAccessToken();
  if (!accessToken) return NextResponse.json({ error: "Sign in is required." }, { status: 401 });

  try {
    const user = await getAuthenticatedUser(accessToken);
    if (!user) return NextResponse.json({ error: "Your session has expired. Sign in again." }, { status: 401 });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }
    const input = typeof body === "object" && body !== null && "domain" in body
      ? (body as { domain?: unknown }).domain
      : undefined;
    const validated = validatePublicDomain(input);
    if (!validated.ok) return NextResponse.json(validated, { status: 400 });

    const result = await supabaseServiceRoleRequest("rpc/delete_pending_domain", {
      method: "POST",
      body: JSON.stringify({ p_domain: validated.hostname, p_user_id: user.id }),
    });
    if (!result.ok) {
      return NextResponse.json(
        { error: "Could not remove the pending domain. Check the server-side database configuration and retry." },
        { status: 503 },
      );
    }
    const deleted = await result.json() as boolean;
    if (!deleted) {
      return NextResponse.json(
        { error: "Only a pending domain in your own workspace can be removed. Verified domains are protected." },
        { status: 409 },
      );
    }
    return NextResponse.json({ ok: true, domain: validated.hostname, message: "Pending domain removed from your workspace." });
  } catch {
    return NextResponse.json({ error: "Domain cleanup service failed. Please retry." }, { status: 503 });
  }
}
