"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";

type DemoScan = {
  domain: string;
  checkedAt: string;
  httpStatus: number;
  tlsProtocol: string | null;
  score: number;
  findings: Array<{ code: string; severity: string; title: string; description: string; recommendation: string; evidence?: string }>;
  summary: { total: number; critical: number; high: number; medium: number; low: number; info: number };
  scope: string;
};

export default function PublicScanDemo() {
  const [domain, setDomain] = useState("");
  const [scan, setScan] = useState<DemoScan | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setScan(null);
    setLoading(true);
    try {
      const response = await fetch("/api/public-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain }),
      });
      const payload = await response.json() as { error?: string; scan?: DemoScan };
      if (!response.ok || !payload.scan) throw new Error(payload.error || "The demo scan could not be completed.");
      setScan(payload.scan);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The demo scan could not be completed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="public-demo" id="free-scan">
      <div className="demo-copy">
        <span className="demo-kicker">OPEN PUBLIC DEMO · NO ACCOUNT REQUIRED</span>
        <h2>Try a free website security scan.</h2>
        <p>Test any public website domain. The demo checks its HTTPS homepage configuration without requiring DNS ownership verification or creating a customer account.</p>
        <div className="demo-limits"><span>3 scans per network / day</span><span>Passive HTTPS checks only</span><span>No report saved</span></div>
      </div>
      <form className="demo-form" onSubmit={submit}>
        <label htmlFor="public-scan-domain">Public website domain</label>
        <div className="demo-input-row">
          <input id="public-scan-domain" value={domain} onChange={(event) => setDomain(event.target.value)} placeholder="example.com" autoComplete="url" maxLength={253} required disabled={loading} />
          <button type="submit" disabled={loading || !domain.trim()}>{loading ? "Checking…" : "Run free scan"}</button>
        </div>
        <small>Enter only a domain name. Private IPs, local hosts and custom ports are blocked. The scan does not crawl or exploit the website.</small>
        {error && <p className="demo-error" role="alert">{error}</p>}
        {scan && <div className="demo-result" aria-live="polite">
          <div className="result-top"><div><span>DEMO SECURITY SCORE</span><strong>{scan.score}<small>/100</small></strong></div><div className="result-meta"><b>{scan.domain}</b><span>HTTP {scan.httpStatus} · {scan.tlsProtocol || "TLS details unavailable"}</span><span>{scan.summary.total} observations</span></div></div>
          <p className="result-scope">{scan.scope}</p>
          {scan.findings.length === 0 ? <p className="result-clean">No issues were detected in the limited checks performed. This is not a guarantee of security.</p> : <ul>{scan.findings.map((finding) => <li key={finding.code}><b>{finding.severity.toUpperCase()} · {finding.title}</b><span>{finding.recommendation}</span></li>)}</ul>}
          <Link href="/login?mode=signup">Create an account for verified domains and saved reports →</Link>
        </div>}
      </form>
      <style jsx>{`
        .public-demo{max-width:1180px;margin:0 auto;padding:34px 7vw 48px;display:grid;grid-template-columns:1fr 1.05fr;gap:34px;align-items:start;border:1px solid #29485b;border-radius:16px;background:linear-gradient(125deg,#10283a,#0b1b2b);box-shadow:0 18px 50px #02091455}
        .demo-kicker{color:#72dbea;font-size:9px;font-weight:800;letter-spacing:1.6px}.demo-copy h2{margin:13px 0;color:#f0f7ff;font-size:clamp(24px,3vw,34px);letter-spacing:-.8px}.demo-copy p{max-width:480px;color:#a5b9ca;font-size:13px;line-height:1.8}.demo-limits{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}.demo-limits span{padding:7px 9px;border:1px solid #34566b;border-radius:20px;color:#9bc4d2;font-size:9px}
        .demo-form{padding:19px;border:1px solid #2d4c61;border-radius:12px;background:#081827}.demo-form label{display:block;margin-bottom:9px;color:#d9e9f5;font-size:11px;font-weight:700}.demo-input-row{display:flex;gap:8px}.demo-input-row input{min-width:0;flex:1;padding:13px;border:1px solid #38546a;border-radius:7px;background:#0e2234;color:#f0f7ff;font-size:13px;outline:none}.demo-input-row input:focus{border-color:#59cfe1;box-shadow:0 0 0 2px #59cfe122}.demo-input-row button{padding:0 14px;border:0;border-radius:7px;background:linear-gradient(110deg,#1688b8,#286cce);color:white;font-size:11px;font-weight:800;cursor:pointer}.demo-input-row button:disabled{opacity:.55;cursor:not-allowed}.demo-form>small{display:block;margin-top:10px;color:#8299ac;font-size:10px;line-height:1.6}.demo-error{padding:10px;border:1px solid #8a4545;border-radius:7px;background:#421e26;color:#ffc7c7;font-size:11px;line-height:1.6}
        .demo-result{margin-top:18px;padding:15px;border:1px solid #31546a;border-radius:9px;background:#0d2030}.result-top{display:flex;justify-content:space-between;gap:12px}.result-top>div:first-child>span{display:block;color:#86a3b8;font-size:8px;letter-spacing:1px}.result-top strong{display:block;margin-top:4px;color:#7be0e8;font-size:34px}.result-top strong small{color:#8198ab;font-size:12px}.result-meta{display:grid;gap:4px;text-align:right;color:#9bb1c3;font-size:10px}.result-meta b{color:#e3f1fb;font-size:12px}.result-scope{color:#8da7bb;font-size:9px;line-height:1.6}.demo-result ul{display:grid;gap:10px;padding:0;list-style:none}.demo-result li{display:grid;gap:4px;padding-top:9px;border-top:1px solid #294254}.demo-result li b{color:#f1c58c;font-size:10px}.demo-result li span,.result-clean{color:#a9bdce;font-size:10px;line-height:1.6}.demo-result>a{display:inline-block;margin-top:8px;color:#75ddeb;font-size:10px;font-weight:700;text-decoration:none}
        @media(max-width:850px){.public-demo{margin:0 7vw;grid-template-columns:1fr;padding:25px;gap:16px}}@media(max-width:560px){.public-demo{margin:0 20px;padding:19px}.demo-input-row{flex-direction:column}.demo-input-row button{min-height:43px}.result-top{flex-direction:column}.result-meta{text-align:left}}
      `}</style>
    </section>
  );
}
