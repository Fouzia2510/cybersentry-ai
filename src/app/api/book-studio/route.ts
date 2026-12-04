import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/security/rate-limit";
import { isSameOriginRequest } from "@/lib/supabase-rest";

function buildFreeDraft(input: { idea: string; title?: string; genre?: string; language?: string; tone?: string; length?: string }) {
  const title = (input.title?.trim() || "A Working Book Title").slice(0, 160);
  const chapters = input.length?.startsWith("Detailed") ? 20 : input.length?.startsWith("Standard") ? 15 : 10;
  const chapterList = Array.from({ length: chapters }, (_, i) => {
    const labels = ["The Big Picture", "Foundations and Key Ideas", "Understanding the Challenge", "A Practical Framework", "Tools and Methods", "Putting the Plan into Practice", "Common Mistakes and How to Avoid Them", "Real-World Applications", "Your Action Plan", "The Road Ahead"];
    return `Chapter ${i + 1}: ${labels[i % labels.length]}\nPurpose: Develop this chapter using the author's concept below.\nKey points to cover:\n- Explain the core idea in the author's own context\n- Add a practical example or case study supplied or verified by the author\n- Include actionable steps and a short chapter summary\nAuthor research/input needed: [Add specific examples, evidence and sources]\n`;
  }).join("\n");
  return `# ${title}\n\n**Genre:** ${input.genre || "Non-fiction"}  \n**Language:** ${input.language || "English"}  \n**Writing direction:** ${input.tone || "Engaging and clear"}\n\n## Book positioning\nA structured first-draft framework based only on the author's supplied concept. Refine the audience, promise and scope before publication.\n\n## Author's original concept\n${input.idea.trim()}\n\n## Suggested table of contents\n${Array.from({length:chapters},(_,i)=>`${i+1}. ${["The Big Picture","Foundations and Key Ideas","Understanding the Challenge","A Practical Framework","Tools and Methods","Putting the Plan into Practice","Common Mistakes and How to Avoid Them","Real-World Applications","Your Action Plan","The Road Ahead"][i%10]}`).join("\n")}\n\n## Chapter development framework\n\n${chapterList}\n## Conclusion: Turning Ideas into Action\nSummarise the book's central message, restate practical next steps and leave readers with a realistic call to action.\n\n## Publication quality checklist\n- Verify every factual claim and add reliable citations.\n- Replace all prompts with original author-approved material.\n- Check originality, permissions, consistency and language editing.\n- Add an introduction, acknowledgements, glossary and references where appropriate.\n\n---\n**Free mode:** This is an editable structured manuscript framework, not AI-written finished prose. No paid AI service or API credits were used.`;
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  const throttle = await rateLimit(request, "book-studio", 3, 60 * 60 * 1000);
  if (!throttle.allowed) return NextResponse.json({ error: "You have reached the book-generation limit. Please try again later." }, { status: 429, headers: { "Retry-After": String(throttle.resetSeconds) } });
  let draftInput: { idea: string; title?: string; genre?: string; language?: string; tone?: string; length?: string } = { idea: "" };
  try {
    const body = await request.json();
    const { idea, title, genre, language, tone, length } = body;
    if (typeof idea === "string") draftInput = { idea, title, genre, language, tone, length };
    if (typeof idea !== "string" || idea.trim().length < 30 || idea.length > 12000) return NextResponse.json({ error: "Please provide a book overview between 30 and 12,000 characters." }, { status: 400 });
    const key = process.env.OPENAI_API_KEY;
    if (!key) return NextResponse.json({ manuscript: buildFreeDraft({ idea, title, genre, language, tone, length }), mode: "free-template" });
    const prompt = [
      "Create an original book manuscript draft based on the author's supplied concept. Preserve their intent, viewpoint, key ideas and requested audience. Do not invent personal experiences or present fabricated facts/research as verified. Where factual claims need sources, mark them [SOURCE NEEDED]. Do not imitate a living author or reproduce copyrighted books.",
      `Working title: ${String(title || "Suggest a fitting title").slice(0,160)}`,
      `Genre: ${String(genre || "Non-fiction").slice(0,80)}`,
      `Language: ${String(language || "English").slice(0,40)}`,
      `Style: ${String(tone || "Engaging and clear").slice(0,100)}`,
      `Target size: ${String(length || "Short book").slice(0,100)}`,
      "First provide a clear title, short positioning statement and table of contents. Then write a substantial, coherent first-draft manuscript with chapter headings and useful transitions. Stay faithful to the supplied concept; mark areas needing author input rather than padding with repetition.",
      "AUTHOR'S CONCEPT AND MATERIAL:\n" + idea.trim()
    ].join("\n\n");
    const response = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-4o-mini", temperature: 0.7, max_tokens: 7000, messages: [{ role: "system", content: "You are a professional developmental editor and book ghostwriter. Write original, structured manuscripts and honor the author's brief." }, { role: "user", content: prompt }] }), signal: AbortSignal.timeout(55000) });
    if (!response.ok) {
      let upstream: { error?: { type?: string; code?: string } } = {};
      try { upstream = await response.json(); } catch { /* Ignore provider body. */ }
      const quota = response.status === 429 && [upstream.error?.code, upstream.error?.type].some((value) => value === "insufficient_quota" || value === "credit_balance_exhausted" || value === "billing_hard_limit_reached");
      if (quota) return NextResponse.json({ manuscript: buildFreeDraft({ idea, title, genre, language, tone, length }), mode: "free-template", notice: "Paid AI quota is unavailable. A free editable manuscript framework was created instead." });
      console.error("[book-studio] Provider failure", { status: response.status, code: upstream.error?.code || "unknown" });
      return NextResponse.json({ manuscript: buildFreeDraft({ idea, title, genre, language, tone, length }), mode: "free-template", notice: response.status === 401 ? "AI credentials need administrator attention. A free editable framework was created instead." : "AI service is unavailable. A free editable framework was created instead." });
    }
    const data = await response.json();
    const manuscript = data.choices?.[0]?.message?.content;
    if (!manuscript) return NextResponse.json({ error: "The AI provider returned an empty draft." }, { status: 502 });
    return NextResponse.json({ manuscript, mode: "ai" });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    console.error("[book-studio] Falling back to free framework", { reason: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ manuscript: buildFreeDraft(draftInput), mode: "free-template", notice: timedOut ? "AI writing timed out. A free editable framework was created instead." : "AI writing is unavailable. A free editable framework was created instead." });
  }
}
