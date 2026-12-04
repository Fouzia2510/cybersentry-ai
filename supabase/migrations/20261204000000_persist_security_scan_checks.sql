-- Persist every individual result from the 21-point passive baseline.
alter table public.security_scans
  add column if not exists checks jsonb not null default '[]'::jsonb;
