"use client";

import { useState } from "react";

type Message = { role: "user" | "assistant"; content: string };

export default function HomeAssistant() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    { role: "assistant", content: "Hi! I’m your CyberSentryAI security guide. I can help with Domain Management and DNS TXT verification, Website Scanner findings, HTTPS/TLS, security headers, vulnerabilities and Security Reports. What would you like to work on?" },
  ]);

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    const next = [...messages, { role: "user" as const, content: text }];
    setMessages(next); setInput(""); setBusy(true);
    try {
      const response = await fetch("/api/site-assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next.slice(-8) }) });
      const data = await response.json();
      setMessages([...next, { role: "assistant", content: data.reply || data.error || "I couldn’t prepare a response. Please try again." }]);
    } catch {
      setMessages([...next, { role: "assistant", content: "The assistant is temporarily unavailable. Please try again shortly." }]);
    } finally { setBusy(false); }
  }

  return <div className="cs-chat">
    {open && <section className="cs-chat-panel" aria-label="CyberSentryAI assistant">
      <header><span><b>◈ CyberSentryAI Assistant</b><small>Security guidance · Defensive use only</small></span><button onClick={() => setOpen(false)} aria-label="Close chat">×</button></header>
      <div className="cs-chat-messages">{messages.map((m, i) => <p key={i} className={m.role}>{m.content}</p>)}{busy && <p className="assistant">Thinking…</p>}</div>
      <form onSubmit={e => { e.preventDefault(); void send(); }}><input value={input} onChange={e => setInput(e.target.value)} placeholder="Ask about domain verification, scans, reports…" aria-label="Your message"/><button disabled={busy || !input.trim()}>Send</button></form>
    </section>}
    <button className="cs-chat-launch" onClick={() => setOpen(v => !v)} aria-expanded={open}>◈ <span>{open ? "Close" : "Ask AI"}</span></button>
    <style jsx>{`
      .cs-chat{position:fixed;right:24px;bottom:24px;z-index:50;font-family:Arial,sans-serif}.cs-chat-launch{border:1px solid #4ccddd;border-radius:30px;background:#12384d;color:#e8fbff;padding:14px 19px;font-weight:700;box-shadow:0 12px 40px #0008;cursor:pointer}.cs-chat-panel{position:absolute;right:0;bottom:64px;width:min(360px,calc(100vw - 32px));height:440px;border:1px solid #31566c;border-radius:16px;background:#0b1928;color:#eaf5ff;box-shadow:0 20px 70px #0009;display:flex;flex-direction:column;overflow:hidden}.cs-chat header{padding:16px;display:flex;justify-content:space-between;border-bottom:1px solid #ffffff18}.cs-chat header span{display:grid;gap:5px}.cs-chat header small{color:#8da9bd;font-size:11px}.cs-chat header button{background:none;border:0;color:#d8f4ff;font-size:25px;cursor:pointer}.cs-chat-messages{padding:14px;display:flex;flex:1;flex-direction:column;gap:10px;overflow:auto}.cs-chat-messages p{max-width:90%;margin:0;padding:11px 12px;border-radius:11px;font-size:12px;line-height:1.6;white-space:pre-wrap}.cs-chat-messages .assistant{align-self:flex-start;background:#142d40;color:#d9eaf6}.cs-chat-messages .user{align-self:flex-end;background:#15506a;color:#fff}.cs-chat form{display:flex;gap:8px;padding:12px;border-top:1px solid #ffffff18}.cs-chat input{min-width:0;flex:1;border:1px solid #35566a;border-radius:8px;background:#081421;color:white;padding:11px;font-size:12px}.cs-chat form button{border:0;border-radius:8px;background:#1a7894;color:white;padding:0 13px;font-weight:700;cursor:pointer}.cs-chat form button:disabled{opacity:.5}@media(max-width:600px){.cs-chat{right:14px;bottom:14px}}
    `}</style>
  </div>;
}
