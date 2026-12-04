import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/security/rate-limit";
import { isSameOriginRequest } from "@/lib/supabase-rest";

const system = "You are CyberSentryAI's customer-facing defensive cybersecurity assistant. Help users understand domain ownership verification, HTTPS, TLS certificate details, security headers, passive website assessments, reports, account and dashboard workflows. Be accurate, practical and calm. Do not claim to scan a site, access account data, verify ownership, or see reports unless the user provides evidence in this chat. This product performs passive, non-invasive configuration checks only; do not imply penetration testing, exploitation, malware detection or comprehensive security assurance. Never provide instructions for attacking systems. Redirect offensive requests to defensive remediation. Keep answers concise.";

function freeReply(message: string) {
  const q = message.toLowerCase();
  if (/\b(hello|hi|hey|salam|assalam)\b/.test(q)) return "Welcome to CyberSentryAI. I can explain domain verification, passive security scans, HTTPS/TLS, security headers and reports. What would you like help with?";
  if (/verify|dns|txt record|ownership/.test(q)) return "To verify a domain, add it in Domain Management, copy the unique TXT challenge shown by CyberSentryAI, publish that TXT record in your DNS provider, then return and select Verify. DNS changes can take time to propagate. A domain is not verified until the dashboard confirms it.";
  if (/https|tls|ssl|certificate|expiry/.test(q)) return "HTTPS protects data in transit. Check that your certificate is valid, matches the domain and has not expired; renew it before expiry. CyberSentryAI's passive checks can report observable TLS and certificate configuration, but they are not a penetration test.";
  if (/header|hsts|csp|content.security|x.frame|permissions.policy/.test(q)) return "Security headers add browser-side protections. Common headers include Strict-Transport-Security (HSTS), Content-Security-Policy (CSP), X-Content-Type-Options and a suitable Referrer-Policy. Roll out CSP carefully in report-only mode first to avoid breaking legitimate site features.";
  if (/scan|scanner|assessment|security score/.test(q)) return "The website scanner performs passive, non-invasive configuration checks such as HTTPS/TLS and security headers. It does not exploit vulnerabilities, crawl authenticated areas, detect all malware or guarantee that a site is secure. Review each finding and validate it before making changes.";
  if (/report|export|csv|history/.test(q)) return "Open Security Reports or the scan history from your dashboard to review available results. Treat findings as configuration signals, verify them against your live deployment, and keep a dated copy of remediation evidence.";
  if (/pricing|payment|subscription|free|cost/.test(q)) return "CyberSentryAI's current development features are available without requiring paid AI generation. Paid plans, automated recurring monitoring and billing should only be considered when those features are actually enabled and clearly listed.";
  if (/password|login|account|sign.in/.test(q)) return "Use the sign-in page with the account you registered. If access fails, use the password reset flow if available. Never share your password, API key or recovery codes with support or in chat.";
  return "I can provide guidance on domain TXT verification, HTTPS/TLS certificates, security headers, passive scans, reports and account workflows. This free assistant uses a built-in help guide and cannot inspect your private account or run a scan on your behalf. Tell me which area you need help with.";
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  const throttle = await rateLimit(request, "site-assistant", 20, 10 * 60 * 1000);
  if (throttle.backend === "unavailable") return NextResponse.json({ error: "AI assistant protection is temporarily unavailable. Please retry shortly." }, { status: 503, headers: { "Retry-After": String(throttle.resetSeconds) } });
  if (!throttle.allowed) return NextResponse.json({ error: "Too many assistant messages. Please wait a few minutes and try again." }, { status: 429 });
  try {
    const body = await request.json();
    const messages = Array.isArray(body.messages) ? body.messages.slice(-8) : [];
    if (!messages.length || messages.some((m: unknown) => {
      if (!m || typeof m !== "object") return true;
      const item = m as { role?: unknown; content?: unknown };
      return !["user", "assistant"].includes(String(item.role)) || typeof item.content !== "string" || item.content.length > 3000;
    })) return NextResponse.json({ error: "Please send a valid message (maximum 3,000 characters)." }, { status: 400 });
    const latestUser = [...messages].reverse().find((m: { role: string }) => m.role === "user") as { content: string } | undefined;
    if (!process.env.OPENAI_API_KEY) return NextResponse.json({ reply: freeReply(latestUser?.content || ""), mode: "free-guide" });
    const response = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-4o-mini", temperature: 0.3, max_tokens: 500, messages: [{ role: "system", content: system }, ...messages] }), signal: AbortSignal.timeout(25000) });
    if (!response.ok) {
      let upstream: { error?: { type?: string; code?: string } } = {};
      try { upstream = await response.json(); } catch { /* Ignore provider body. */ }
      console.error("[site-assistant] Provider failure", { status: response.status, code: upstream.error?.code || "unknown" });
      const quotaUnavailable = response.status === 429 && [upstream.error?.code, upstream.error?.type].some((value) => value === "insufficient_quota" || value === "credit_balance_exhausted" || value === "billing_hard_limit_reached");
      if (quotaUnavailable) return NextResponse.json({ reply: freeReply(latestUser?.content || ""), mode: "free-guide", notice: "AI quota unavailable; answering with the free help guide." });
      return NextResponse.json({ error: "The assistant is temporarily unavailable. Please retry." }, { status: 503 });
    }
    const data = await response.json();
    return NextResponse.json({ reply: data.choices?.[0]?.message?.content || "I could not prepare a response.", mode: "ai" });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return NextResponse.json({ error: timedOut ? "The assistant timed out. Please retry." : "Unable to process your message right now." }, { status: timedOut ? 504 : 500 });
  }
}
