# CyberSentryAI

**Website security assessment workspace**

CyberSentryAI is being developed as a multi-customer security SaaS for website owners and teams. Customers can register domains in their own authenticated workspace, prove DNS ownership, run authorized passive HTTPS configuration assessments, and review saved findings.

## Current product scope

- Account-based workspaces with authenticated sessions.
- Anonymous public demo scanner: visitors can run up to three passive HTTPS homepage checks per source IP per day without DNS ownership verification; demo results are not saved to customer history.
- Customer-owned domain registration and DNS TXT ownership verification.
- Passive HTTPS homepage checks for security headers, TLS protocol, and certificate information.
- User-scoped scan history and security reports.
- Rule-based remediation guidance based on recorded findings.
- Shared API rate limiting using Upstash Redis when configured; protected routes fail closed if the shared store is unavailable.
- A separate Book Writing Studio workspace, isolated from customer security-domain and scan data.

## Important limitations

- Website assessment is passive and limited to a public hostname's HTTPS homepage. Anonymous demo scans do not require ownership proof; saved customer scans require a DNS-verified domain. The network assessment path supports public IPv4 and globally routable IPv6 hosts, rejects mixed public/private DNS answer sets, and pins the resolved address for the HTTPS connection. It is not penetration testing, exploit testing, malware detection, or a guarantee that a site is secure.
- Threat Intelligence currently summarizes saved assessment findings; an external live threat feed and continuous monitoring are not connected.
- Security analysis is deterministic/rule-based unless a separately configured AI provider is explicitly enabled.
- DNS ownership verification proves control of DNS records, not that a web server or HTTPS service is available.
- Commercial subscriptions and paid entitlements must not be advertised as active until payment processing, plan enforcement, metering, refunds, and customer support workflows are implemented and tested.

## Development

Requirements: Node.js 22+ and npm.

```bash
git clone https://github.com/Fouzia2510/cybersentry-ai.git
cd cybersentry-ai
npm ci
npm run dev
```

Open http://localhost:3000.

Run quality checks:

```bash
npm run lint
npm test
npm run build
```

## Release policy

CyberSentryAI is under active development. Production release requires verified database migrations, cross-account authorization tests, scanner network-safety tests (including IPv4, IPv6, mixed DNS answers and CNAME/rebinding cases), end-to-end signup/domain verification/scan/report tests, dependency review, privacy and acceptable-use documentation, operational monitoring, backups, and tested rollback procedures.

## Repository

https://github.com/Fouzia2510/cybersentry-ai
