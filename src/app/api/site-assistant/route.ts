import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/security/rate-limit";
import { isSameOriginRequest } from "@/lib/supabase-rest";

const system = "You are CyberSentryAI's customer-facing defensive cybersecurity assistant. Help users understand domain ownership verification, HTTPS, TLS certificate details, security headers, passive website assessments, reports, account and dashboard workflows. Be accurate, practical and calm. Do not claim to scan a site, access account data, verify ownership, or see reports unless the user provides evidence in this chat. This product performs passive, non-invasive configuration checks only; do not imply penetration testing, exploitation, malware detection or comprehensive security assurance. Never provide instructions for attacking systems. If asked for offensive activity, redirect to defensive remediation. Keep answers concise.";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const throttle = await rateLimit(request, "site-assistant", 20, 10 * 60 * 1000);
  if (throttle.backend === "unavailable") {
    return NextResponse.json({ error: "AI assistant protection is temporarily unavailable. Please retry shortly." }, { status: 503, headers: { "Retry-After": String(throttle.resetSeconds) } });
  }
  if (!throttle.allowed) {
    return NextResponse.json({ error: "Too many assistant messages. Please wait a few minutes and try again." }, { status: 429, headers: { "Retry-After": String(throttle.resetSeconds) } });
  }

  try {
    const body = await request.json();
    const messages = Array.isArray(body.messages) ? body.messages.slice(-8) : [];
    if (!messages.length || messages.some((m: unknown) => {
      if (!m || typeof m !== "object") return true;
      const item = m as { role?: unknown; content?: unknown };
      return !["user", "assistant"].includes(String(item.role)) || typeof item.content !== "string" || item.content.length > 3000;
    })) {
      return NextResponse.json({ error: "Please send a valid message (maximum 3,000 characters)." }, { status: 400 });
    }
    const key = process.env.OPENAI_API_KEY;
    if (!key) return NextResponse.json({ error: "AI assistant setup is pending. Please contact the site administrator." }, { status: 503 });
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-4o-mini", temperature: 0.3, max_tokens: 500, messages: [{ role: "system", content: system }, ...messages] }),
      signal: AbortSignal.timeout(25000),
    });
    if (!response.ok) {
      let upstream: { error?: { type?: string; code?: string } } = {};
      try { upstream = await response.json(); } catch { /* Keep provider response private. */ }
      console.error("[site-assistant] OpenAI request failed", { status: response.status, type: upstream.error?.type || "unknown", code: upstream.error?.code || "unknown" });
      if (response.status === 401 || response.status === 403) {
        return NextResponse.json({ error: "The AI assistant credentials need administrator attention." }, { status: 503 });
      }
      if (response.status === 429) {
        return NextResponse.json({ error: upstream.error?.code === "insufficient_quota" ? "The AI assistant has reached its API usage or billing limit." : "The AI assistant is busy. Please wait and retry." }, { status: 503 });
      }
      return NextResponse.json({ error: "The AI assistant is temporarily unavailable. Please try again." }, { status: 502 });
    }
    const data = await response.json();
    return NextResponse.json({ reply: data.choices?.[0]?.message?.content || "I could not prepare a response." });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    console.error("[site-assistant] Request failed", { name: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: timedOut ? "The assistant took too long to respond. Please retry." : "Unable to process your message right now." }, { status: timedOut ? 504 : 500 });
  }
}
