import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/security/rate-limit";
import { isSameOriginRequest } from "@/lib/supabase-rest";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const throttle = await rateLimit(request, "book-studio", 3, 60 * 60 * 1000);
  if (throttle.backend === "unavailable") {
    return NextResponse.json({ error: "Book Studio protection is temporarily unavailable. Please retry shortly." }, { status: 503, headers: { "Retry-After": String(throttle.resetSeconds) } });
  }
  if (!throttle.allowed) {
    return NextResponse.json({ error: "You have reached the book-generation limit. Please try again later." }, { status: 429, headers: { "Retry-After": String(throttle.resetSeconds) } });
  }

  try {
    const body = await request.json();
    const { idea, title, genre, language, tone, length } = body;
    if (typeof idea !== "string" || idea.trim().length < 30 || idea.length > 12000) {
      return NextResponse.json({ error: "Please provide a book overview between 30 and 12,000 characters." }, { status: 400 });
    }

    const key = process.env.OPENAI_API_KEY;
    if (!key) {
      return NextResponse.json({ error: "Book Studio AI is not configured yet. The administrator must add OPENAI_API_KEY to the deployment environment." }, { status: 503 });
    }

    const prompt = [
      "Create an original book manuscript draft based on the author's supplied concept. Preserve their intent, viewpoint, key ideas and requested audience. Do not invent personal experiences or present fabricated facts/research as verified. Where factual claims need sources, mark them [SOURCE NEEDED]. Do not imitate a living author or reproduce copyrighted books.",
      `Working title: ${String(title || "Suggest a fitting title").slice(0,160)}`,
      `Genre: ${String(genre || "Non-fiction").slice(0,80)}`,
      `Language: ${String(language || "English").slice(0,40)}`,
      `Style: ${String(tone || "Engaging and clear").slice(0,100)}`,
      `Target size: ${String(length || "Short book").slice(0,100)}`,
      "First provide a clear title, short positioning statement and table of contents. Then write a substantial, coherent first-draft manuscript with chapter headings and useful transitions. Stay faithful to the supplied concept; if the overview is too thin for a complete book, transparently mark areas needing author input rather than padding with repetition.",
      "AUTHOR'S CONCEPT AND MATERIAL:\n" + idea.trim()
    ].join("\n\n");

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        temperature: 0.7,
        max_tokens: 7000,
        messages: [
          { role: "system", content: "You are a professional developmental editor and book ghostwriter. Write original, structured manuscripts and honor the author's brief." },
          { role: "user", content: prompt }
        ]
      }),
      signal: AbortSignal.timeout(55000),
    });

    if (!response.ok) {
      let upstream: { error?: { type?: string; code?: string } } = {};
      try { upstream = await response.json(); } catch { /* Keep provider response private. */ }
      const type = upstream.error?.type || "unknown";
      const code = upstream.error?.code || "unknown";
      console.error("[book-studio] OpenAI request failed", { status: response.status, type, code });
      if (response.status === 401 || response.status === 403) {
        return NextResponse.json({ error: "Book Studio AI credentials were rejected. The administrator must check the OpenAI API key and project permissions." }, { status: 503 });
      }
      if (response.status === 429) {
        const quotaIssue = code === "insufficient_quota" || type === "insufficient_quota";
        return NextResponse.json({ error: quotaIssue ? "Book Studio AI has reached its API usage or billing limit. The administrator must check OpenAI project billing and usage limits." : "Book Studio AI is receiving too many requests. Please wait and try again." }, { status: 503 });
      }
      if (response.status === 404) {
        return NextResponse.json({ error: "The configured AI model is unavailable to this API project. The administrator must check OPENAI_MODEL access." }, { status: 503 });
      }
      return NextResponse.json({ error: "The AI writing provider returned an error. Please try again later; the administrator can check deployment logs." }, { status: 502 });
    }

    const data = await response.json();
    const manuscript = data.choices?.[0]?.message?.content;
    if (!manuscript) {
      console.error("[book-studio] OpenAI response contained no manuscript");
      return NextResponse.json({ error: "The AI provider returned an empty draft. Please try again." }, { status: 502 });
    }
    return NextResponse.json({ manuscript });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    console.error("[book-studio] Request failed", { name: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json(
      { error: timedOut ? "Book generation took too long. Please try a shorter book size or try again." : "Unable to create the manuscript right now." },
      { status: timedOut ? 504 : 500 }
    );
  }
}
