# CyberSentryAI Release Readiness

This checklist tracks engineering readiness. A checked item means the implementation or automated check exists; it is not a security certification.

## Current implementation baseline

- [x] Authenticated customer workspaces and account-scoped domain records.
- [x] DNS TXT ownership challenge and verification flow.
- [x] Passive HTTPS homepage assessment for verified customer domains.
- [x] Scan history and report records are scoped to the authenticated user.
- [x] Platform self-scan is restricted to CyberSentryAI Netlify hostnames and is optional diagnostics, not the main customer workflow.
- [x] Scanner pins the connection to a resolved public IPv4 address and does not follow redirects.
- [x] Scanner rejects redirects and non-success responses rather than creating misleading completed reports.
- [x] HTTP 206 Partial Content is rejected; the scanner no longer requests a one-byte range that caused partial-content results.
- [x] Shared API rate limiting uses atomic Upstash Redis counters when configured; protected endpoints fail closed if the configured shared store is unavailable.
- [x] Book Writing Studio is a separate workspace and does not use customer security-domain or scan data.

## Release gates — still required

### Public customer onboarding and scanner reliability
- [ ] Complete end-to-end tests using at least two separate customer accounts and verify cross-account domain/report isolation.
- [ ] Add IPv6 public-address validation and safe connection pinning; current scanner and anonymous demo paths are IPv4-only.
- [ ] Exercise DNS failure, no HTTPS listener, TLS failure, timeout, redirect, HTTP 206, 4xx/5xx, and normal HTTP 200 cases for both public demo and authenticated scans.
- [ ] Verify failed scans never create completed reports or update dashboard scores.
- [ ] Distinguish DNS ownership verified from HTTPS website reachable in all customer-facing screens.
- [ ] Add clear scan progress, cancellation/timeout feedback, and per-domain latest-report views.
- [ ] Review DNS rebinding, CNAME chains, IPv4/IPv6 mixed answers, and address changes before broad public launch.
- [x] Add an anonymous public demo scanner with a three-scan-per-IP daily quota, same-origin protection, bounded JSON input, public-domain validation, and no customer-data persistence.
- [ ] Add concurrency limits, abuse detection, and acceptable-use controls for arbitrary customer domains.

### Application security and data protection
- [ ] Review every API route for authentication, same-origin checks, bounded request bodies, authorization, and safe errors.
- [ ] Verify Supabase RLS and restricted RPCs with cross-account negative tests.
- [ ] Apply `20261208000000_server_only_domain_verification.sql` and set `SUPABASE_SERVICE_ROLE_KEY` as a secret Netlify server environment variable before DNS verification is enabled.
- [ ] Test session refresh, expired tokens, logout revocation, and cookie security.
- [ ] Confirm all production rate-limited routes use shared atomic limits and test Redis outage behaviour.
- [ ] Run dependency and secret scans; resolve findings with compatibility tests.
- [ ] Verify data export, account deletion, domain deletion, report retention, and backup/restore procedures.

### Product and operational readiness
- [ ] Test signup, login, logout, session expiry, domain add/verify, authorized scan, report history, and PDF export end-to-end.
- [ ] Verify dashboard health status against the configured Supabase project.
- [ ] Remove stale preview-domain scan data from production customer views or clearly label it as historical sample data.
- [ ] Consolidate repeated findings in Threat Intelligence and distinguish observations from confirmed attacks.
- [ ] Explain score methodology and scope; never imply a high score guarantees security.
- [ ] Add privacy policy, terms, acceptable-use policy, data retention/deletion guidance, and business support contact.
- [ ] Prepare production monitoring, alerting, backups, incident response, and rollback steps.
- [ ] Ensure customer onboarding supports ordinary public DNS providers, not only DuckDNS.

### Commercial readiness
- [ ] Define plan entitlements, usage metering, scan quotas, retention limits, and support levels.
- [ ] Select and verify a payment provider available to the business owner; document fees, tax, refunds, and compliance requirements.
- [ ] Implement server-enforced subscription entitlements and payment webhook verification.
- [ ] Test checkout, renewals, failed payments, cancellations, refunds, and entitlement changes before advertising paid plans.
- [ ] Publish service scope and support commitments before accepting paying customers.

## Product scope that must remain explicit

- Website scanning is currently passive HTTPS homepage configuration assessment, not penetration testing or exploit testing.
- DNS ownership verification proves control of DNS records; it does not prove a website host is configured.
- Threat Intelligence is currently derived from saved assessment findings; no external live threat feed is connected.
- Saved-report comparisons are not continuous monitoring.
- Rule-based analysis is not the same as hosted generative AI.
- Platform self-scan is an optional internal diagnostics feature. The public anonymous demo is separate and does not persist customer data; saved customer reports still require customer-owned, DNS-verified domains.
- A score describes only controls checked by this assessment and is not a security guarantee.

## Owner actions before production

1. Confirm the intended CyberSentryAI Supabase project has all repository migrations applied and verified.
2. Supply and approve public business contact, privacy, terms, and acceptable-use information.
3. Confirm production Netlify environment variables and Upstash Redis connectivity without exposing secret values.
4. Approve production release only after the release gates above are reviewed and tested.
