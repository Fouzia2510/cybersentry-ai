import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/security/rate-limit";
import { isSameOriginRequest } from "@/lib/supabase-rest";

const system = "You are CyberSentryAI's customer-facing defensive cybersecurity assistant. Help users understand domain ownership verification, HTTPS, TLS certificate details, security headers, passive website assessments, reports, account and dashboard workflows. Be accurate, practical and calm. Do not claim to scan a site, access account data, verify ownership, or see reports unless the user provides evidence in this chat. This product performs passive, non-invasive configuration checks only; do not imply penetration testing, exploitation, malware detection or comprehensive security assurance. Never provide instructions for attacking systems. Redirect offensive requests to defensive remediation. Keep answers concise.";

function freeReply(message: string) {
  const q = message.toLowerCase();
  if (/\b(hello|hi|hey|salam|assalam)\b/.test(q)) return "Welcome to CyberSentryAI. I can guide you through Domain Management, ownership verification, passive website scans, HTTPS/TLS, security headers, vulnerabilities and Security Reports. Choose a topic or ask your question.";
  if (/verify|dns|txt record|ownership|domain.*add|add.*domain/.test(q)) return "DOMAIN OWNERSHIP VERIFICATION\n1. Sign in and open Domain Management.\n2. Select Add Domain and enter the hostname only (for example, example.com).\n3. Copy the unique TXT name and value generated for that domain.\n4. Open your DNS provider and add the TXT record exactly as shown. Do not replace existing records.\n5. Wait for DNS propagation, return to CyberSentryAI and select Verify.\n6. Confirm the dashboard status changes to Verified.\n\nIf verification fails: check the host/name field (some providers append the domain automatically), remove extra quotation marks or spaces from the value, ensure the record is publicly visible, and retry after propagation. Registration alone does not mean the domain is verified.";
  if (/https|tls|ssl|certificate|expiry|expired/.test(q)) return "HTTPS & TLS CHECKLIST\n• Open your site using https:// and confirm there is no browser certificate warning.\n• Confirm the certificate covers the exact hostname (including www if used), is within its validity dates and has a complete certificate chain.\n• Redirect HTTP to HTTPS and renew certificates before expiry.\n• Review TLS findings in Website Scanner and retest after fixing.\n\nCyberSentryAI reports observable HTTPS/TLS configuration; it does not perform a penetration test or guarantee that every connection or application path is secure.";
  if (/header|hsts|csp|content.security|x.frame|permissions.policy|referrer/.test(q)) return "SECURITY HEADERS\nReview these response headers on your website: Strict-Transport-Security (HSTS), Content-Security-Policy (CSP), X-Content-Type-Options: nosniff, Referrer-Policy and an appropriate Permissions-Policy. Use frame-ancestors in CSP to control embedding. Test CSP in Report-Only mode first, then enforce a policy that matches your site's scripts, styles, images and integrations. Re-run the passive scan after deployment. Avoid copying a strict policy blindly because it can break legitimate site features.";
  if (/scan|scanner|assessment|security score|website scanner/.test(q)) return "WEBSITE SCANNER\nOpen Website Scanner, choose a domain you own or are authorized to assess, and start the available passive check. The current scanner focuses on observable configuration such as HTTPS/TLS, certificate details and security headers. Review each finding, fix it at your hosting/server/CDN configuration, then run another scan to confirm the change. It is non-invasive: it does not exploit vulnerabilities, test passwords, crawl authenticated areas or detect every malware/application flaw.";
  if (/vulnerabilit|finding|severity|critical|high|medium|low|risk/.test(q)) return "VULNERABILITIES & FINDINGS\nOpen Vulnerabilities from the dashboard to review recorded findings and their severity. Read the evidence and affected hostname, confirm the condition on the live site, then prioritize exposed or high-impact configuration issues. Apply the correction at the web server, application or CDN, and run a fresh scan. A passive configuration finding is an indicator to investigate—not proof of exploitability. Do not treat an empty findings list as proof that a site is vulnerability-free.";
  if (/report|export|csv|history|download/.test(q)) return "SECURITY REPORTS\nOpen Security Reports or the scan history from your dashboard. Select the relevant domain and scan record to review the available findings and timestamps. Use CSV export when available for tracking remediation. Keep the original report, record what changed, and compare it with a new scan after deployment. Reports reflect only checks that CyberSentryAI actually performed; they are not a full audit or compliance certification.";
  if (/pricing|payment|subscription|free|cost|plan/.test(q)) return "ACCOUNT & PLAN INFORMATION\nUse the Pricing page to review the features currently offered. Do not assume recurring monitoring, team seats, automated alert delivery or payment-based entitlements are active unless they are explicitly available in the product. The built-in assistant guide works without a paid AI API key.";
  if (/password|login|account|sign.in|reset/.test(q)) return "ACCOUNT HELP\nUse Sign in with the email address registered to CyberSentryAI. If you cannot access the account, use the password reset option if it is available on the sign-in page. Never share passwords, reset links, API keys, TXT verification secrets or recovery codes in chat.";
  if (/alert|notification|monitor|continuous|schedule|real.time/.test(q)) return "MONITORING & ALERTS\nThe current scanner can run the checks exposed in Website Scanner when you initiate them. Do not assume continuous background monitoring, scheduled rescans or outbound alert delivery are active unless those controls are visible in your workspace. For now, run a fresh scan after important DNS, TLS, hosting or security-header changes.";
  return "I can help with these CyberSentryAI workflows:\n• Domain Management — add a domain and verify ownership with a DNS TXT record.\n• Website Scanner — understand passive HTTPS/TLS and security-header checks.\n• Vulnerabilities — interpret findings and plan remediation.\n• Security Reports — review scan history and export available results.\n• Account & Pricing — understand sign-in and currently available features.\n\nTell me which page or exact error you are seeing. I cannot access your private workspace, verify a domain or launch a scan on your behalf.";
}

export async function POST(request: NextRequest) {
  let latestUserContent = "";
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  const throttle = await rateLimit(request, "site-assistant", 20, 10 * 60 * 1000);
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
    latestUserContent = latestUser?.content || "";
    if (!process.env.OPENAI_API_KEY) return NextResponse.json({ reply: freeReply(latestUserContent), mode: "free-guide" });
    const response = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-4o-mini", temperature: 0.3, max_tokens: 500, messages: [{ role: "system", content: system }, ...messages] }), signal: AbortSignal.timeout(25000) });
    if (!response.ok) {
      let upstream: { error?: { type?: string; code?: string } } = {};
      try { upstream = await response.json(); } catch { /* Ignore provider body. */ }
      console.error("[site-assistant] Provider failure", { status: response.status, code: upstream.error?.code || "unknown" });
      const quotaUnavailable = response.status === 429 && [upstream.error?.code, upstream.error?.type].some((value) => value === "insufficient_quota" || value === "credit_balance_exhausted" || value === "billing_hard_limit_reached");
      if (quotaUnavailable) return NextResponse.json({ reply: freeReply(latestUserContent), mode: "free-guide", notice: "AI quota unavailable; answering with the free help guide." });
      return NextResponse.json({ reply: freeReply(latestUser?.content || ""), mode: "free-guide", notice: "AI service unavailable; answering with the built-in CyberSentryAI guide." });
    }
    const data = await response.json();
    return NextResponse.json({ reply: data.choices?.[0]?.message?.content || "I could not prepare a response.", mode: "ai" });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    console.error("[site-assistant] Falling back to built-in guide", { reason: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ reply: freeReply(latestUserContent), mode: "free-guide", notice: timedOut ? "AI response timed out; the built-in help guide is available." : "AI service unavailable; answering with the built-in help guide." });
  }
}
