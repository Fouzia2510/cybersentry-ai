import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/security/rate-limit";
import { isSameOriginRequest } from "@/lib/supabase-rest";

type BookInput = { idea: string; title?: string; genre?: string; language?: string; tone?: string; length?: string; chapterTitle?: string; chapterNumber?: number; previousChapters?: string };
const labels = ["The Big Picture", "Foundations and Key Ideas", "Understanding the Challenge", "A Practical Framework", "Tools and Methods", "Putting the Plan into Practice", "Common Mistakes and How to Avoid Them", "Real-World Applications", "Your Action Plan", "The Road Ahead"];
function chapterCount(length?: string) { return length?.startsWith("Detailed") ? 20 : length?.startsWith("Standard") ? 15 : 10; }
function buildFreeDraft(input: BookInput) {
  const count = chapterCount(input.length);
  const title = (input.title?.trim() || "A Working Book Title").slice(0, 160);
  const chapters = Array.from({ length: count }, (_, i) => `Chapter ${i + 1}: ${labels[i % labels.length]}\nPurpose: Develop this chapter using the author's concept below.\nKey points to cover:\n- Explain the core idea in the author's own context\n- Add a practical example or case study supplied or verified by the author\n- Include actionable steps and a short chapter summary\nAuthor research/input needed: [Add specific examples, evidence and sources]\n`).join("\n");
  return `# ${title}\n\n**Genre:** ${input.genre || "Non-fiction"}  \n**Language:** ${input.language || "English"}  \n**Writing direction:** ${input.tone || "Engaging and clear"}\n\n## Author's original concept\n${input.idea.trim()}\n\n## Suggested table of contents\n${Array.from({length:count},(_,i)=>`${i+1}. ${labels[i%labels.length]}`).join("\n")}\n\n## Chapter development framework\n\n${chapters}\n## Conclusion: Turning Ideas into Action\nSummarise the book's central message, restate practical next steps and leave readers with a realistic call to action.\n\n---\n**Free mode:** This is a planning framework, not finished chapter prose. AI quota is unavailable; no generated prose is being represented as a completed book.**`;
}
function freeChapter(input: BookInput) {
  const n = Math.max(1, Math.min(24, Number(input.chapterNumber) || 1));
  const heading = (input.chapterTitle?.trim() || labels[(n - 1) % labels.length]).slice(0, 160);
  return `# Chapter ${n}: ${heading}\n\n> Chapter workspace only — AI quota is unavailable, so this is a writing scaffold, not a completed chapter.\n\n## Chapter purpose\nExplain how this chapter advances the book's central promise: ${input.idea.trim().slice(0, 500)}\n\n## Core explanation\n[Write the central idea in original, detailed prose. Define important terms, explain why the idea matters, and connect it to the reader's situation.]\n\n## Detailed discussion\n[Develop the idea step by step. Include relevant context, competing viewpoints, limitations and practical implications. Support factual claims with reliable sources.]\n\n## Example or case study\n[Add a real, permission-cleared example. Identify what happened, what can be learned and what should not be generalised.]\n\n## Practical application\n1. [First actionable step]\n2. [Second actionable step]\n3. [How the reader can evaluate progress]\n\n## Chapter summary\n[Summarise the key lessons in fresh language.]\n\n## Transition to the next chapter\n[Explain the question or skill the next chapter will build on.]\n`;
}
export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  const throttle = await rateLimit(request, "book-studio", 30, 60 * 60 * 1000);
  if (throttle.unavailable) return NextResponse.json({ error: "Security rate limiting is temporarily unavailable. Please retry shortly." }, { status: 503 });
  if (!throttle.allowed) return NextResponse.json({ error: "You have reached the writing limit. Please try again later." }, { status: 429, headers: { "Retry-After": String(throttle.resetSeconds) } });
  let input: BookInput = { idea: "" };
  try {
    const body = await request.json();
    const { idea, title, genre, language, tone, length, action, chapterTitle, chapterNumber, previousChapters } = body;
    if (typeof idea !== "string" || idea.trim().length < 30 || idea.length > 12000) return NextResponse.json({ error: "Please provide a book overview between 30 and 12,000 characters." }, { status: 400 });
    input = { idea, title, genre, language, tone, length, chapterTitle, chapterNumber, previousChapters };
    const mode = action === "chapter" ? "chapter" : "book";
    const key = process.env.OPENAI_API_KEY;
    if (!key) return NextResponse.json({ manuscript: mode === "chapter" ? freeChapter(input) : buildFreeDraft(input), mode: "free-template", notice: "AI quota is unavailable. This is an editable planning scaffold, not AI-written finished prose." });
    const safePrevious = typeof previousChapters === "string" ? previousChapters.slice(-9000) : "";
    const prompt = mode === "chapter" ? [
      "Write ONE complete, substantial book chapter in polished finished prose, not an outline, not notes, and not a list of prompts. Use a clear chapter title and useful subheadings. Explain concepts deeply, provide practical detail and illustrative examples; never invent real case studies, statistics, quotations, or citations. Mark claims needing evidence [SOURCE NEEDED]. Include an opening, coherent sections, practical application, concise chapter summary, and a natural transition to the next chapter. Avoid repetition.",
      `Book title: ${String(title || "Untitled book").slice(0,160)}`,
      `Genre: ${String(genre || "Non-fiction").slice(0,80)}; Language: ${String(language || "English").slice(0,40)}; Style: ${String(tone || "Engaging and clear").slice(0,100)}`,
      `Chapter ${Math.max(1,Math.min(24,Number(chapterNumber)||1))}: ${String(chapterTitle || "Next chapter").slice(0,160)}`,
      "Author's concept:\n" + idea.trim(),
      safePrevious ? "Previous chapter context (for continuity; do not repeat):\n" + safePrevious : ""
    ].filter(Boolean).join("\n\n") : [
      "Create a professional book plan: a compelling working title, audience and promise, concise synopsis, and a numbered table of contents with a distinct purpose and key coverage for every chapter. Do not write placeholder chapter prompts. Do not fabricate research.",
      `Requested size: ${String(length || "Short book").slice(0,100)}; Genre: ${String(genre || "Non-fiction").slice(0,80)}; Language: ${String(language || "English").slice(0,40)}; Style: ${String(tone || "Engaging and clear").slice(0,100)}`,
      "Author's concept:\n" + idea.trim()
    ].join("\n\n");
    const response = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-4o-mini", temperature: 0.7, max_tokens: mode === "chapter" ? 3800 : 2200, messages: [{ role: "system", content: "You are a professional developmental editor and book ghostwriter. Produce original, detailed, coherent writing and strictly honor the author's brief." }, { role: "user", content: prompt }] }), signal: AbortSignal.timeout(55000) });
    if (!response.ok) {
      let upstream: { error?: { type?: string; code?: string } } = {};
      try { upstream = await response.json(); } catch { /* Ignore provider body. */ }
      const quota = response.status === 429 && [upstream.error?.code, upstream.error?.type].some((v) => v === "insufficient_quota" || v === "credit_balance_exhausted" || v === "billing_hard_limit_reached");
      if (quota || response.status === 401) return NextResponse.json({ manuscript: mode === "chapter" ? freeChapter(input) : buildFreeDraft(input), mode: "free-template", notice: quota ? "Paid AI quota is unavailable. This is a writing scaffold, not a completed chapter." : "AI credentials need administrator attention. This is a writing scaffold, not a completed chapter." });
      console.error("[book-studio] Provider failure", { status: response.status, code: upstream.error?.code || "unknown" });
      return NextResponse.json({ manuscript: mode === "chapter" ? freeChapter(input) : buildFreeDraft(input), mode: "free-template", notice: "AI service is unavailable. A clearly labelled writing scaffold was returned." });
    }
    const data = await response.json();
    const manuscript = data.choices?.[0]?.message?.content;
    if (!manuscript) return NextResponse.json({ error: "The AI provider returned an empty response." }, { status: 502 });
    return NextResponse.json({ manuscript, mode: "ai" });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    console.error("[book-studio] Writing request failed", { reason: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ manuscript: buildFreeDraft(input), mode: "free-template", notice: timedOut ? "AI writing timed out. An editable framework was returned." : "AI writing is unavailable. An editable framework was returned." });
  }
}
