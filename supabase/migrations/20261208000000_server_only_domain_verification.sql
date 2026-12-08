-- Make DNS verification persistence server-only.
-- A customer JWT must never be able to call this SECURITY DEFINER function
-- directly and mark an arbitrary pending domain as verified.

drop function if exists public.mark_domain_verified(text);

create or replace function public.mark_domain_verified(
  p_domain text,
  p_user_id uuid
)
returns table (
  id uuid,
  domain text,
  verification_status text,
  verified_at timestamptz
)
language sql
security definer
set search_path = ''
as $$
  update public.domains as d
  set verification_status = 'verified',
      verified_at = now()
  where d.user_id = p_user_id
    and d.domain = p_domain
    and d.verification_status = 'pending'
  returning d.id, d.domain, d.verification_status, d.verified_at;
$$;

revoke all on function public.mark_domain_verified(text, uuid) from public;
revoke all on function public.mark_domain_verified(text, uuid) from anon;
revoke all on function public.mark_domain_verified(text, uuid) from authenticated;
grant execute on function public.mark_domain_verified(text, uuid) to service_role;
