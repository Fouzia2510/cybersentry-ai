import { rateLimit } from "@/lib/security/rate-limit";
import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { validatePublicDomain } from "@/lib/security/domain-validation";
import {
  getAccessToken,
  getAuthenticatedUser,
  isSameOriginRequest,
  supabaseUserRequest,
} from "@/lib/supabase-rest";

const CHALLENGE_TTL_SECONDS = 30 * 60;

async function publishDuckDnsTxt(hostname: string, recordValue: string, token: string) {
  const subdomain = hostname.replace(/\.duckdns\.org$/i, "");
  const url = new URL("https://www.duckdns.org/update");
  url.searchParams.set("domains", subdomain);
  url.searchParams.set("token", token);
  url.searchParams.set("txt", recordValue);
  url.searchParams.set("verbose", "true");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(url.toString(), { cache: "no-store", signal: controller.signal });
    const body = (await response.text()).trim();
    const firstLine = body.split(/[\\r\\n]/, 1)[0]?.trim().toLowerCase() ?? "";
    if (!response.ok) {
      console.warn("DuckDNS TXT publish HTTP failure", response.status);
      return { ok: false as const, error: "DuckDNS returned an HTTP error. Check the token and DuckDNS service status." };
    }
    if (firstLine === "ok") return { ok: true as const };
    // DuckDNS often responds with KO for an invalid token or subdomain. Avoid logging or returning secrets.
    console.warn("DuckDNS TXT publish rejected", firstLine.slice(0, 24));
    return { ok: false as const, error: "DuckDNS rejected the update. Confirm the token and that this subdomain belongs to your DuckDNS account." };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "AbortError";
    console.warn("DuckDNS TXT publish request failed", timedOut ? "timeout" : "network");
    return { ok: false as const, error: timedOut ? "DuckDNS request timed out. Please retry shortly." : "DuckDNS could not be reached. Please retry shortly." };
  } finally {
    clearTimeout(timeout);
  }
}

export async function POST(request: Request) {
  const throttle = await rateLimit(request, "domains", 5, 600000);
  if (throttle.backend === "unavailable") return NextResponse.json({ error: "Rate-limit protection is temporarily unavailable. Please retry shortly." }, { status: 503, headers: { "Retry-After": String(throttle.resetSeconds) } });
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
    const validated = validatePublicDomain(input);
    if (!validated.ok) return NextResponse.json(validated, { status: 400 });

    const lookup = await supabaseUserRequest(
      `domains?domain=eq.${encodeURIComponent(validated.hostname)}&select=id,verification_status&limit=1`,
      accessToken,
    );
    if (!lookup.ok) return NextResponse.json({ error: "Could not check domain record. Apply the database migration and confirm RLS." }, { status: 503 });
    const rows = await lookup.json() as Array<{id:string; verification_status:string}>;
    if (rows[0]?.verification_status === "verified") {
      return NextResponse.json({ error: "This domain is already verified in your workspace." }, { status: 409 });
    }

    const secret = process.env.DOMAIN_VERIFICATION_SECRET;
    if (!secret || secret.length < 32) {
      return NextResponse.json({ error: "DOMAIN_VERIFICATION_SECRET must be configured with at least 32 characters." }, { status: 503 });
    }
    const expires = Math.floor(Date.now() / 1000) + CHALLENGE_TTL_SECONDS;
    const signature = createHmac("sha256", secret).update(`cybersentryai:v1:${validated.hostname}:${expires}`).digest("hex");
    const recordValue = `${expires}.${signature}`;

    if (validated.hostname.endsWith(".duckdns.org")) {
      const token = process.env.DUCKDNS_TOKEN;
      if (!token) return NextResponse.json({ error: "DUCKDNS_TOKEN is not configured on the server." }, { status: 503 });
      const published = await publishDuckDnsTxt(validated.hostname, recordValue, token);
      if (!published.ok) return NextResponse.json({ error: published.error }, { status: 502 });
    }

    if (!rows.length) {
      const insert = await supabaseUserRequest("domains", accessToken, {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ user_id: user.id, domain: validated.hostname, verification_status: "pending" }),
      });
      if (!insert.ok) return NextResponse.json({ error: "DNS challenge was published, but the pending domain could not be saved. Retry after checking database permissions." }, { status: 503 });
    }

    return NextResponse.json({
      ok: true,
      domain: validated.hostname,
      status: "verification_pending",
      recordType: "TXT",
      recordName: validated.hostname.endsWith(".duckdns.org") ? validated.hostname : `cybersentryai-verification.${validated.hostname}`,
      recordValue,
      expiresAt: new Date(expires * 1000).toISOString(),
      message: "Add this DNS TXT record, then request verification. No website scan has been started.",
    });
  } catch {
    return NextResponse.json({ error: "Supabase configuration or request failed." }, { status: 503 });
  }
}

type DomainRow = {
  id: string;
  domain: string;
  verification_status: "pending" | "verified";
  verified_at: string | null;
  created_at: string;
};

export async function GET() {
  const accessToken = await getAccessToken();
  if (!accessToken) {
    return NextResponse.json({ error: "Sign in is required." }, { status: 401 });
  }

  try {
    const user = await getAuthenticatedUser(accessToken);
    if (!user) {
      return NextResponse.json(
        { error: "Your session has expired. Sign in again." },
        { status: 401 },
      );
    }

    const response = await supabaseUserRequest(
      "domains?select=id,domain,verification_status,verified_at,created_at&order=created_at.desc",
      accessToken,
    );

    if (!response.ok) {
      return NextResponse.json(
        { error: "Could not load your domains. Check the database migration and RLS policies." },
        { status: 503 },
      );
    }

    const domains = (await response.json()) as DomainRow[];
    return NextResponse.json({
      ok: true,
      domains: domains.map((domain) => ({
        id: domain.id,
        domain: domain.domain,
        verificationStatus: domain.verification_status,
        verifiedAt: domain.verified_at,
        createdAt: domain.created_at,
      })),
    });
  } catch {
    return NextResponse.json(
      { error: "Supabase configuration or request failed." },
      { status: 503 },
    );
  }
}
