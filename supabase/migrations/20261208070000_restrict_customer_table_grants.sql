-- Least-privilege grants for customer-facing tables.
-- RLS policies remain the row-level boundary; table grants are narrowed
-- so anonymous clients cannot access these exposed public-schema tables.

revoke all privileges on table public.domains, public.security_scans,
  public.platform_security_scans, public.scans, public.findings from public;
revoke all privileges on table public.domains, public.security_scans,
  public.platform_security_scans, public.scans, public.findings from anon;

grant select, insert on table public.domains to authenticated;
revoke update, delete, truncate, references, trigger
  on table public.domains from authenticated;

grant select, insert on table public.security_scans to authenticated;
revoke update, delete, truncate, references, trigger
  on table public.security_scans from authenticated;

grant select, insert on table public.platform_security_scans to authenticated;
revoke update, delete, truncate, references, trigger
  on table public.platform_security_scans from authenticated;

grant select on table public.scans, public.findings to authenticated;
revoke insert, update, delete, truncate, references, trigger
  on table public.scans, public.findings from authenticated;
