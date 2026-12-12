-- Prevent ordinary members from changing their own Zarvique business role.
-- Initial signup role selection remains supported by handle_new_zarvique_user().
-- Trusted administrators (JWT app_metadata.role=admin) and service_role may change roles.

create or replace function public.prevent_profile_role_escalation()
returns trigger
language plpgsql
as $$
begin
  if new.account_type is distinct from old.account_type
     and coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin'
     and coalesce(auth.role(), '') <> 'service_role'
  then
    raise exception 'Changing your Zarvique account type is not permitted'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_profile_role_escalation on public.profiles;
create trigger prevent_profile_role_escalation
before update of account_type on public.profiles
for each row
execute function public.prevent_profile_role_escalation();
