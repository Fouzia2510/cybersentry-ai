"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

export default function BookStudioPage() {
  const [idea, setIdea] = useState("");
  const [title, setTitle] = useState("");
  const [genre, setGenre] = useState("Non-fiction");
  const [language, setLanguage] = useState("English");
  const [tone, setTone] = useState("Engaging and clear");
  const [length, setLength] = useState("Short book (8–12 chapters)");
  const [result, setResult] = useState("");
  const [chapterTitle, setChapterTitle] = useState("The Big Picture");
  const [chapterNumber, setChapterNumber] = useState(1);
  const [mode, setMode] = useState<"ai" | "free-template" | "">("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [restored, setRestored] = useState(false);
  const [saveState, setSaveState] = useState("Checking local drafts…");
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const chapters = useMemo(() => Array.from(result.matchAll(/^#{1,2}\\s+(Chapter\\s+\\d+\\s*[:—-].+)$/gim), (match) => match[1].trim()), [result]);
  const words = useMemo(() => result.trim() ? result.trim().split(/\s+/).length : 0, [result]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = localStorage.getItem("cybersentry-book-studio-draft-v1");
        if (saved) {
          const draft = JSON.parse(saved) as { idea?: string; title?: string; genre?: string; language?: string; tone?: string; length?: string; result?: string; mode?: "ai" | "free-template" | ""; chapterTitle?: string; chapterNumber?: number };
          setIdea(draft.idea || "");
          setTitle(draft.title || "");
          setGenre(draft.genre || "Non-fiction");
          setLanguage(draft.language || "English");
          setTone(draft.tone || "Engaging and clear");
          setLength(draft.length || "Short book (8–12 chapters)");
          setResult(draft.result || "");
          setChapterTitle(draft.chapterTitle || "The Big Picture");
          setChapterNumber(draft.chapterNumber || 1);
          setMode(draft.mode || "");
          setSaveState("Previous draft restored from this browser");
        } else {
          setSaveState("Your work will be saved automatically in this browser");
        }
      } catch {
        setSaveState("Local draft could not be restored in this browser");
      }
      setRestored(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!restored) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem("cybersentry-book-studio-draft-v1", JSON.stringify({ idea, title, genre, language, tone, length, result, mode, chapterTitle, chapterNumber }));
      } catch {
        setSaveState("Browser storage is full or unavailable — download a backup");
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [restored, idea, title, genre, language, tone, length, result, mode, chapterTitle, chapterNumber]);

  async function createBook(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(""); setNotice(""); setCopied(false);
    try {
      const response = await fetch("/api/book-studio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idea, title, genre, language, tone, length }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Book generation is unavailable.");
      setResult(typeof data.manuscript === "string" ? data.manuscript : "");
      setMode(data.mode === "ai" ? "ai" : "free-template");
      setNotice(data.notice || (data.mode === "ai" ? "AI first draft created. Review and edit before publication." : "Free structured framework created. Expand each chapter with your own writing and research."));
    } catch (err) { setError(err instanceof Error ? err.message : "Something went wrong."); }
    finally { setBusy(false); }
  }


  async function writeChapter() {
    setBusy(true); setError(""); setNotice(""); setCopied(false);
    try {
      const response = await fetch("/api/book-studio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "chapter", idea, title, genre, language, tone, length, chapterTitle, chapterNumber, previousChapters: result.slice(-9000) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Chapter writing is unavailable.");
      const chapter = typeof data.manuscript === "string" ? data.manuscript : "";
      setResult(current => current.trim() ? current.trimEnd() + "\\n\\n---\\n\\n" + chapter : chapter);
      setMode(data.mode === "ai" ? "ai" : "free-template");
      setNotice(data.notice || (data.mode === "ai" ? "A full chapter draft was generated. Review and edit it before publication." : "AI quota unavailable: a chapter writing scaffold was added, not finished prose."));
      setChapterNumber(n => Math.min(24, n + 1));
    } catch (err) { setError(err instanceof Error ? err.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  async function copyDraft() {
    try { await navigator.clipboard.writeText(result); setCopied(true); }
    catch { setError("Clipboard access was blocked. Select the manuscript text and copy it manually."); }
  }

  function refreshContents() {
    const headings = Array.from(result.matchAll(/^#{1,2}\\s+(Chapter\\s+\\d+\\s*[:—-].+)$/gim), (match) => match[1].trim());
    if (!headings.length) {
      setNotice("Add chapter headings such as “# Chapter 1: Introduction” to build the contents list.");
      return;
    }
    const contents = "## Table of Contents\\n\\n" + headings.map((heading, index) => `${index + 1}. ${heading.replace(/^Chapter\\s+\\d+\\s*[:—-]\\s*/i, "")}`).join("\\n");
    const withoutContents = result.replace(/^## Table of Contents\\r?\\n[\\s\\S]*?(?=\\n##?\\s|$)\\n*/im, "").trimStart();
    setResult(contents + "\\n\\n" + withoutContents);
    setNotice("Table of contents refreshed from your chapter headings.");
  }

  function jumpToChapter(heading: string) {
    const editor = editorRef.current;
    if (!editor) return;
    const position = result.toLowerCase().indexOf(heading.toLowerCase());
    if (position < 0) return;
    editor.focus();
    editor.setSelectionRange(position, position + heading.length);
    editor.scrollTop = Math.max(0, editor.value.slice(0, position).split("\\n").length * 22 - 100);
  }

  function exportPdf() {
    const popup = window.open("", "_blank", "noopener,noreferrer");
    if (!popup) {
      setError("Your browser blocked the print window. Allow pop-ups for this site, then try again.");
      return;
    }
    const escapeHtml = (value: string) => value.replace(/[&<>"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character] || character);
    popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title || "Book manuscript")}</title><style>body{font:11pt/1.65 Georgia,serif;color:#17212b;max-width:760px;margin:40px auto;padding:0 24px}h1{font-size:25pt}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:11pt/1.65 Georgia,serif} @page{size:A4;margin:22mm} @media print{body{margin:0;max-width:none;padding:0}}</style></head><body><h1>${escapeHtml(title || "Book manuscript")}</h1><pre>${escapeHtml(result)}</pre><script>window.onload=()=>window.print()<\/script></body></html>`);
    popup.document.close();
  }

  function downloadDraft() {
    const blob = new Blob([result], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = (title.trim() || "cybersentry-book-draft").replace(/[^a-z0-9-_]+/gi, "-").toLowerCase() + ".md";
    document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
  }

  return <main className="studio"><nav><Link href="/">◈ CyberSentryAI</Link><Link href="/">Back to home</Link></nav>
    <section className="intro"><span>CREATIVE WORKSPACE · BOOK STUDIO</span><h1>Turn your ideas<br/><em>into a book.</em></h1><p>Build a book outline and manuscript draft from your own concept. Choose your genre, language and writing direction, then edit, copy or download your work.</p></section>
    <form className="builder" onSubmit={createBook}>
      <label>Book concept and source material<textarea required minLength={30} maxLength={12000} value={idea} onChange={e=>setIdea(e.target.value)} placeholder="Describe the book: its central message, target readers, key ideas, chapters, story, examples and any notes you have already written…" rows={9}/><small className="counter">{idea.length.toLocaleString()} / 12,000 characters · Minimum 30</small></label>
      <div className="fields"><label>Working title<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={160} placeholder="Optional book title"/></label><label>Genre<select value={genre} onChange={e=>setGenre(e.target.value)}>{["Non-fiction","Fiction","Biography / Memoir","Business","Self-help","Education","Science & Technology","Poetry","Children’s book","Other"].map(x=><option key={x}>{x}</option>)}</select></label><label>Language<select value={language} onChange={e=>setLanguage(e.target.value)}>{["English","Urdu","Roman Urdu","Arabic","Spanish","French"].map(x=><option key={x}>{x}</option>)}</select></label><label>Writing style<select value={tone} onChange={e=>setTone(e.target.value)}>{["Engaging and clear","Professional and authoritative","Warm and conversational","Inspirational","Academic and research-led","Literary and descriptive","Simple for beginners"].map(x=><option key={x}>{x}</option>)}</select></label><label>Book size<select value={length} onChange={e=>setLength(e.target.value)}>{["Short book (8–12 chapters)","Standard book (12–18 chapters)","Detailed book (18–24 chapters)"].map(x=><option key={x}>{x}</option>)}</select></label></div>
      <button disabled={busy || idea.trim().length<30}>{busy ? "Building your draft…" : "Create book draft →"}</button>
      <small>Your content is sent to the writing endpoint to create the draft. Use only material you own or have permission to use.</small>
    </form>
    {error && <p className="error" role="alert">{error}</p>}
    {result && <section className="result"><div className="result-head"><div><h2>Your manuscript workspace</h2><p>{words.toLocaleString()} words · Editable draft · {saveState}</p></div><div className="actions"><button type="button" onClick={copyDraft}>{copied ? "Copied ✓" : "Copy"}</button><button type="button" onClick={downloadDraft}>Download .md</button><button type="button" onClick={exportPdf}>Print / Save PDF</button><button type="button" onClick={refreshContents}>Refresh contents</button></div></div>
      <div className="mode-note">{mode === "ai" ? "AI first draft" : "Free structured framework"} · {notice}</div>
      <div className="chapter-writer"><h3>Write the next chapter</h3><p>Generate one chapter at a time so the writing can be detailed and coherent. Previous text is supplied for continuity.</p><div className="chapter-fields"><label>Chapter number<input type="number" min="1" max="24" value={chapterNumber} onChange={e=>setChapterNumber(Math.max(1,Math.min(24,Number(e.target.value)||1)))}/></label><label>Chapter title<input value={chapterTitle} onChange={e=>setChapterTitle(e.target.value)} maxLength={160}/></label></div><button type="button" disabled={busy || idea.trim().length<30} onClick={writeChapter}>{busy ? "Writing chapter…" : "Generate full chapter →"}</button></div><label className="editor-label" htmlFor="manuscript-editor">Edit your manuscript</label>{chapters.length > 0 && <nav className="chapter-nav" aria-label="Chapter navigation"><strong>Jump to chapter</strong>{chapters.map((heading) => <button type="button" key={heading} onClick={() => jumpToChapter(heading)}>{heading}</button>)}</nav>}<textarea ref={editorRef} id="manuscript-editor" className="manuscript-editor" value={result} onChange={e=>setResult(e.target.value)} spellCheck />
      <p className="editor-tip">{saveState}. Local drafts stay in this browser on this device; they are not synced to an account or cloud. Download a backup before clearing browser data.</p>
    </section>}
    <footer>Book Studio is a separate creative workspace. It does not access CyberSentryAI security scans, domains or reports. Review facts, sources, permissions and originality before publishing.</footer>
    <style jsx>{`
      .studio{min-height:100vh;background:radial-gradient(ellipse at 75% 0%,#12344a,#07111f 55%);color:#edf6ff;padding:0 7vw 60px;font-family:Arial,sans-serif}.studio nav{height:76px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #ffffff18}.studio a{color:#bfeaf1;text-decoration:none;font-weight:700}.intro{max-width:780px;padding:65px 0 35px}.intro span{font-size:10px;letter-spacing:2px;color:#65d5e5;font-weight:700}.intro h1{font-size:clamp(42px,7vw,72px);line-height:1.03;letter-spacing:-3px;margin:18px 0}.intro em{font-style:normal;color:#76d9e8}.intro p{max-width:650px;color:#9db1c4;line-height:1.8}.builder,.result{max-width:900px;border:1px solid #28445a;background:#0c1c2c;padding:28px;border-radius:16px;box-shadow:0 20px 60px #0003}.builder label{display:grid;gap:9px;color:#d9e8f5;font-size:12px;font-weight:700}.builder textarea,.builder input,.builder select{width:100%;box-sizing:border-box;background:#071421;border:1px solid #355268;border-radius:8px;padding:13px;color:#eef8ff;font:inherit;font-weight:400}.builder textarea{resize:vertical;line-height:1.6}.builder .counter{margin:0;color:#7f97aa;font-size:11px}.fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;margin:20px 0}.fields label{display:grid;gap:9px}.builder button,.result button{border:0;border-radius:8px;background:linear-gradient(110deg,#1688b8,#286cce);color:white;padding:13px 18px;font-weight:700;cursor:pointer}.builder button:disabled{opacity:.55;cursor:wait}.builder>small{display:block;color:#7f97aa;margin-top:14px;line-height:1.6}.error{color:#ffb4b4}.result{margin-top:24px}.result-head{display:flex;align-items:center;justify-content:space-between;gap:15px}.result h2{font-size:22px;margin:0 0 6px}.result-head p,.chapter-writer{margin:20px 0;padding:16px;border:1px solid #31536a;border-radius:10px;background:#0a2030}.chapter-writer h3{margin:0 0 6px;font-size:16px}.chapter-writer p{color:#89a2b7;font-size:12px;line-height:1.6}.chapter-fields{display:grid;grid-template-columns:140px 1fr;gap:12px;margin:12px 0}.chapter-fields label{display:grid;gap:7px;font-size:12px;color:#d9e8f5}.chapter-fields input{width:100%;box-sizing:border-box;background:#071421;border:1px solid #355268;border-radius:8px;padding:10px;color:#eef8ff}.chapter-writer button{border:0;border-radius:8px;background:linear-gradient(110deg,#1688b8,#286cce);color:white;padding:12px 16px;font-weight:700;cursor:pointer}.chapter-writer button:disabled{opacity:.55;cursor:wait}.editor-tip{color:#89a2b7;font-size:12px;margin:0}.actions{display:flex;gap:8px;flex-wrap:wrap}.chapter-nav{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 14px;padding:12px;border:1px solid #31536a;border-radius:8px}.chapter-nav strong{width:100%;font-size:12px;color:#a9dce8}.chapter-nav button{background:#17364b;border:1px solid #3b647c;border-radius:6px;color:#dceefa;padding:7px 10px;font-size:11px;cursor:pointer}.mode-note{margin:20px 0;padding:12px 14px;border:1px solid #31536a;border-radius:8px;background:#10283a;color:#a9dce8;font-size:12px;line-height:1.6}.editor-label{display:block;margin-bottom:9px;font-size:12px;font-weight:700;color:#d9e8f5}.manuscript-editor{width:100%;min-height:560px;box-sizing:border-box;resize:vertical;background:#071421;border:1px solid #355268;border-radius:8px;padding:18px;color:#e2edf6;font:14px/1.8 ui-monospace,SFMono-Regular,Consolas,monospace}.editor-tip{margin-top:10px;line-height:1.6}.studio footer{max-width:900px;margin-top:25px;color:#7890a5;font-size:11px;line-height:1.7}@media(max-width:650px){.chapter-fields{grid-template-columns:1fr}.studio{padding:0 20px 40px}.intro{padding-top:45px}.fields{grid-template-columns:1fr}.builder,.result{padding:19px}.result-head{align-items:flex-start;flex-direction:column}.actions{width:100%}}
    `}</style>
  </main>;
}
