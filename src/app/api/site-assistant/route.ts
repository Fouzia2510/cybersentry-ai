import { NextResponse } from "next/server";
import { rateLimit } from "@/lib/security/rate-limit";
import { isSameOriginRequest } from "@/lib/supabase-rest";

type ChatMessage = { role: "user" | "assistant"; content: string };

const fallback = (question: string) => {
  const q = question.toLowerCase();
  if (/dns|txt|domain|ownership|verify/.test(q)) return "To connect a website, add its domain in Domain Management and complete the DNS TXT ownership challenge at your DNS provider. Verification confirms control of the domain; it does not itself perform a security scan.";
  if (/scan|scanner|https|tls|certificate|header/.test(q)) return "Website Scanner is designed for restricted, passive checks such as HTTPS availability, TLS/certificate details and selected security headers. Only assess domains you own or are explicitly authorized to test.";
  if (/report|finding|vulnerab|severity/.test(q)) return "Security Reports contain findings observed by completed assessments. Prioritize critical and high-severity findings, review the evidence, apply vendor-recommended fixes, then run a new authorized assessment to verify changes.";
  if (/threat|intelligence/.test(q)) return "Threat Intelligence currently summarizes signals available from saved assessment data. External threat-intelligence feeds are not connected, so the workspace should not be treated as a live threat feed.";
  return "I can guide you through domain ownership and DNS TXT verification, passive website checks, HTTPS/TLS and security headers, vulnerability findings, and security reports. Tell me which area you are working on. Only assess websites you own or are authorized to test.";
};

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  const limit = await rateLimit(request, "site-assistant", 20, 60 * 60 * 1000);
  if (limit.unavailable) return NextResponse.json({ error: "Security rate limiting is temporarily unavailable. Please retry shortly." }, { status: 503 });
  if (!limit.allowed) return NextResponse.json({ error: "Assistant request limit reached. Please try again later." }, { status: 429, headers: { "Retry-After": String(limit.resetSeconds) } });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  if (!body || typeof body !== "object" || !("messages" in body) || !Array.isArray(body.messages)) return NextResponse.json({ error: "Provide a conversation." }, { status: 400 });
  const messages = (body.messages as ChatMessage[]).slice(-8).map((message) => ({
    role: message?.role === "assistant" ? "assistant" as const : "user" as const,
    content: typeof message?.content === "string" ? message.content.trim().slice(0, 1200) : "",
  })).filter((message) => message.content);
  const lastUser = [...messages].reverse().find((message) => message.role === "user");
  if (!lastUser) return NextResponse.json({ error: "Enter a question first." }, { status: 400 });
  const key = process.env.OPENAI_API_KEY;
  if (!key) return NextResponse.json({ reply: fallback(lastUser.content), mode: "guided-fallback" });
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        temperature: 0.3,
        max_tokens: 500,
        messages: [
          { role: "system", content: "You are the CyberSentryAI website assistant. Provide concise defensive cybersecurity guidance only. Never suggest attacking third-party systems, evading detection, stealing credentials, or exploiting targets. Explain that users must own or be authorized to assess a domain. Be honest about platform limitations: only passive HTTPS/TLS/certificate/security-header checks are represented; external threat feeds and continuous monitoring are not connected unless explicitly stated." },
          ...messages,
        ],
      }),
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
    });
    if (!response.ok) return NextResponse.json({ reply: fallback(lastUser.content), mode: "guided-fallback" });
    const data = await response.json();
    const reply = data.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) return NextResponse.json({ reply: fallback(lastUser.content), mode: "guided-fallback" });
    return NextResponse.json({ reply: reply.slice(0, 3000), mode: "ai" });
  } catch {
    return NextResponse.json({ reply: fallback(lastUser.content), mode: "guided-fallback" });
  }
}
