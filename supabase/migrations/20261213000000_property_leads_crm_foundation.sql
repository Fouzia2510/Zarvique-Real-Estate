-- Zarvique Property Leads CRM foundation.
-- Guest lead creation must be performed by a trusted server/Edge Function
-- using the service_role key. Never expose service_role credentials in browser code.
-- This migration does not modify existing properties or project_enquiries data.

create table if not exists public.property_leads (
  id uuid primary key default gen_random_uuid(),
  property_id uuid null references public.properties(id) on delete set null,
  property_owner_id uuid null references auth.users(id) on delete set null,
  assigned_agent_id uuid null references auth.users(id) on delete set null,
  sender_user_id uuid null references auth.users(id) on delete set null,
  full_name text not null,
  email text null,
  phone text not null,
  message text null,
  status text not null default 'new',
  source text not null default 'property_listing',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint property_leads_full_name_check
    check (char_length(btrim(full_name)) between 2 and 100),
  constraint property_leads_email_check
    check (email is null or char_length(email) <= 254),
  constraint property_leads_phone_check
    check (char_length(btrim(phone)) between 5 and 30),
  constraint property_leads_message_check
    check (message is null or char_length(message) <= 2000),
  constraint property_leads_status_check
    check (status = any (array['new','contacted','qualified','closed','spam'])),
  constraint property_leads_source_check
    check (source = any (array['property_listing','agent_profile','investment','construction','company']))
);

create index if not exists property_leads_owner_created_idx
  on public.property_leads (property_owner_id, created_at desc);
create index if not exists property_leads_agent_created_idx
  on public.property_leads (assigned_agent_id, created_at desc);
create index if not exists property_leads_property_created_idx
  on public.property_leads (property_id, created_at desc);
create index if not exists property_leads_status_created_idx
  on public.property_leads (status, created_at desc);

drop trigger if exists set_property_leads_updated_at on public.property_leads;
create trigger set_property_leads_updated_at
before update on public.property_leads
for each row execute function public.set_profile_updated_at();

alter table public.property_leads enable row level security;

drop policy if exists "Owners agents and admins can view assigned property leads"
  on public.property_leads;
create policy "Owners agents and admins can view assigned property leads"
on public.property_leads
for select
to authenticated
using (
  auth.uid() = property_owner_id
  or auth.uid() = assigned_agent_id
  or public.is_zarvique_admin()
);

-- No direct browser INSERT/UPDATE/DELETE policy is intentionally provided.
-- The trusted server endpoint will validate, rate-limit and create guest leads.
revoke all on table public.property_leads from public, anon, authenticated;
grant select on table public.property_leads to authenticated;
grant all on table public.property_leads to service_role;

comment on table public.property_leads is
  'Private CRM leads for Zarvique property, agent, investment and business enquiries. Created only by trusted server-side workflows.';
