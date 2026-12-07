-- Allow an authenticated user to remove only their own unverified domain.
-- Verified domains are intentionally immutable through this cleanup path.

create or replace function public.delete_pending_domain(p_domain text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted_count integer;
begin
  delete from public.domains as d
  where d.user_id = auth.uid()
    and d.domain = p_domain
    and d.verification_status = 'pending';

  get diagnostics deleted_count = row_count;
  return deleted_count = 1;
end;
$$;

revoke all on function public.delete_pending_domain(text) from public;
revoke all on function public.delete_pending_domain(text) from anon;
grant execute on function public.delete_pending_domain(text) to authenticated;
