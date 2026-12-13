-- Zarvique-only atomic rate limiting for guest property enquiries.
-- Uses the existing Zarvique Supabase project; no shared CyberSentryAI services.
-- Only the trusted server role may invoke the RPC. Raw client IPs are never stored.

create table if not exists public.property_lead_rate_limits (
  key_hash text primary key,
  request_count integer not null,
  window_started_at timestamptz not null,
  expires_at timestamptz not null,
  constraint property_lead_rate_limits_key_hash_check
    check (key_hash ~ '^[0-9a-f]{64}$'),
  constraint property_lead_rate_limits_count_check
    check (request_count >= 1)
);

create index if not exists property_lead_rate_limits_expires_idx
  on public.property_lead_rate_limits (expires_at);

alter table public.property_lead_rate_limits enable row level security;
revoke all on table public.property_lead_rate_limits from public, anon, authenticated, service_role;

create or replace function public.consume_property_lead_rate_limit(
  p_key_hash text,
  p_limit integer default 5,
  p_window_seconds integer default 60
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_now timestamptz := pg_catalog.now();
begin
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$'
     or p_limit < 1 or p_limit > 100
     or p_window_seconds < 1 or p_window_seconds > 3600 then
    raise exception 'Invalid rate limit arguments';
  end if;

  delete from public.property_lead_rate_limits
  where expires_at <= v_now;

  insert into public.property_lead_rate_limits (
    key_hash, request_count, window_started_at, expires_at
  )
  values (
    p_key_hash, 1, v_now,
    v_now + pg_catalog.make_interval(secs => p_window_seconds)
  )
  on conflict (key_hash) do update
  set
    request_count = case
      when public.property_lead_rate_limits.expires_at <= v_now then 1
      else public.property_lead_rate_limits.request_count + 1
    end,
    window_started_at = case
      when public.property_lead_rate_limits.expires_at <= v_now then v_now
      else public.property_lead_rate_limits.window_started_at
    end,
    expires_at = case
      when public.property_lead_rate_limits.expires_at <= v_now
        then v_now + pg_catalog.make_interval(secs => p_window_seconds)
      else public.property_lead_rate_limits.expires_at
    end
  returning request_count into v_count;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.consume_property_lead_rate_limit(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_property_lead_rate_limit(text, integer, integer)
  to service_role;

comment on table public.property_lead_rate_limits is
  'Private, short-lived hashed client keys for Zarvique guest property enquiry rate limiting.';
