# CyberSentryAI

**AI-Powered Website Cybersecurity Monitoring Platform**

CyberSentryAI is a cybersecurity platform designed to help website owners and security teams identify potential vulnerabilities, analyze security risks, monitor threats, and receive actionable remediation guidance.

## Core Features

- Website security monitoring
- Vulnerability detection and analysis
- AI-assisted security assessments
- Risk identification and prioritization
- Security recommendations and remediation guidance
- Threat monitoring and reporting

## Technology Stack

- Next.js
- React
- TypeScript
- CSS
- Node.js

## Getting Started

### Prerequisites

- Node.js
- npm
- Git

### Installation

Clone the repository:

```bash
git clone https://github.com/Fouzia2510/cybersentry-ai.git
```

Navigate into the project:

```bash
cd cybersentry-ai
```

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Open http://localhost:3000 in your browser.

## Security checks and rate limiting

- Run automated checks with `npm test`.
- Configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in the deployment environment to enable atomic, shared rate limits across serverless instances.
- When shared Redis is configured but unavailable, protected API routes fail closed with HTTP 503 instead of silently falling back to weaker per-instance limits.
- Without those variables, the app uses a clearly documented best-effort in-memory fallback; this is not distributed enforcement.
- Automated tests do not replace a full security audit or end-to-end penetration test.

## Project Status

Currently under development.

## Project Vision

To build an intelligent cybersecurity platform that makes website security monitoring, vulnerability assessment, and threat analysis more accessible.

## Repository

https://github.com/Fouzia2510/cybersentry-ai

## License

License information will be added before public distribution.
