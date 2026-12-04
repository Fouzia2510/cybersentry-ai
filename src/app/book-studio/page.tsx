"use client";

import Link from "next/link";
import { useState } from "react";

export default function BookStudioPage() {
  const [idea, setIdea] = useState("");
  const [title, setTitle] = useState("");
  const [genre, setGenre] = useState("Non-fiction");
  const [language, setLanguage] = useState("English");
  const [tone, setTone] = useState("Engaging and clear");
  const [length, setLength] = useState("Short book (8–12 chapters)");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function createBook(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setResult("");
    try {
      const response = await fetch("/api/book-studio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idea, title, genre, language, tone, length }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Book generation is unavailable.");
      setResult(data.manuscript);
    } catch (err) { setError(err instanceof Error ? err.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  return <main className="studio"><nav><Link href="/">◈ CyberSentryAI</Link><Link href="/">Back to home</Link></nav>
    <section className="intro"><span>CREATIVE WORKSPACE · AI WRITING</span><h1>Your ideas.<br/><em>Your book.</em></h1><p>Share your concept, a short overview or your own notes. Build a tailored outline and first manuscript draft in your chosen style.</p></section>
    <form className="builder" onSubmit={createBook}>
      <label>Book concept and your content overview<textarea required minLength={30} maxLength={12000} value={idea} onChange={e=>setIdea(e.target.value)} placeholder="Describe the book you want: its message, key ideas, story, audience, important points or any content you have already written…" rows={8}/></label>
      <div className="fields"><label>Working title<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Optional book title"/></label><label>Genre<select value={genre} onChange={e=>setGenre(e.target.value)}>{["Non-fiction","Fiction","Biography / Memoir","Business","Self-help","Education","Science & Technology","Poetry","Children’s book","Other"].map(x=><option key={x}>{x}</option>)}</select></label><label>Language<select value={language} onChange={e=>setLanguage(e.target.value)}>{["English","Urdu","Roman Urdu","Arabic","Spanish","French"].map(x=><option key={x}>{x}</option>)}</select></label><label>Writing style<select value={tone} onChange={e=>setTone(e.target.value)}>{["Engaging and clear","Professional and authoritative","Warm and conversational","Inspirational","Academic and research-led","Literary and descriptive","Simple for beginners"].map(x=><option key={x}>{x}</option>)}</select></label><label>Book size<select value={length} onChange={e=>setLength(e.target.value)}>{["Short book (8–12 chapters)","Standard book (12–18 chapters)","Detailed book (18–24 chapters)"].map(x=><option key={x}>{x}</option>)}</select></label></div>
      <button disabled={busy || idea.trim().length<30}>{busy ? "Creating your draft…" : "Create my book draft →"}</button>
      <small>AI-generated drafts need your review. Add only content you own or have permission to use.</small>
    </form>
    {error && <p className="error">{error}</p>}
    {result && <section className="result"><div><h2>Your manuscript draft</h2><button type="button" onClick={()=>navigator.clipboard.writeText(result)}>Copy manuscript</button></div><article>{result}</article></section>}
    <footer>Book Studio is a separate creative module. It does not access CyberSentryAI security data.</footer>
    <style jsx>{`
      .studio{min-height:100vh;background:radial-gradient(ellipse at 75% 0%,#12344a,#07111f 55%);color:#edf6ff;padding:0 7vw 60px;font-family:Arial,sans-serif}.studio nav{height:76px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #ffffff18}.studio a{color:#bfeaf1;text-decoration:none;font-weight:700}.intro{max-width:780px;padding:65px 0 35px}.intro span{font-size:10px;letter-spacing:2px;color:#65d5e5;font-weight:700}.intro h1{font-size:clamp(42px,7vw,72px);line-height:1.03;letter-spacing:-3px;margin:18px 0}.intro em{font-style:normal;color:#76d9e8}.intro p{max-width:650px;color:#9db1c4;line-height:1.8}.builder,.result{max-width:900px;border:1px solid #28445a;background:#0c1c2c;padding:28px;border-radius:16px;box-shadow:0 20px 60px #0003}.builder label{display:grid;gap:9px;color:#d9e8f5;font-size:12px;font-weight:700}.builder textarea,.builder input,.builder select{width:100%;box-sizing:border-box;background:#071421;border:1px solid #355268;border-radius:8px;padding:13px;color:#eef8ff;font:inherit;font-weight:400}.builder textarea{resize:vertical;line-height:1.6}.fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;margin:20px 0}.builder button,.result button{border:0;border-radius:8px;background:linear-gradient(110deg,#1688b8,#286cce);color:white;padding:14px 20px;font-weight:700;cursor:pointer}.builder button:disabled{opacity:.55;cursor:wait}.builder small{display:block;color:#7f97aa;margin-top:14px;line-height:1.6}.error{color:#ffb4b4}.result{margin-top:24px}.result>div{display:flex;align-items:center;justify-content:space-between;gap:12px}.result h2{font-size:22px}.result article{white-space:pre-wrap;line-height:1.8;color:#c4d4e2;max-height:800px;overflow:auto}.studio footer{max-width:900px;margin-top:25px;color:#7890a5;font-size:11px}@media(max-width:650px){.studio{padding:0 20px 40px}.intro{padding-top:45px}.fields{grid-template-columns:1fr}.builder,.result{padding:19px}.result>div{align-items:flex-start;flex-direction:column}}
    `}</style>
  </main>;
}
