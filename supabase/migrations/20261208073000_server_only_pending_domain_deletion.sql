-- Restrict pending-domain deletion to the trusted server role.
drop function if exists public.delete_pending_domain(text);

create or replace function public.delete_pending_domain(
  p_domain text,
  p_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted_count integer;
begin
  delete from public.domains as d
  where d.user_id = p_user_id
    and d.domain = p_domain
    and d.verification_status = 'pending';

  get diagnostics deleted_count = row_count;
  return deleted_count = 1;
end;
$$;

revoke all on function public.delete_pending_domain(text, uuid) from public;
revoke all on function public.delete_pending_domain(text, uuid) from anon;
revoke all on function public.delete_pending_domain(text, uuid) from authenticated;
grant execute on function public.delete_pending_domain(text, uuid) to service_role;
