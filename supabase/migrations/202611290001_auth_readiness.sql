-- Existing restrictive policies and invoker RPCs use this predicate.
create or replace function private.training_aal_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal' = 'aal2', false)
    and exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null)
    and exists (
      select 1 from auth.mfa_factors
      where user_id = auth.uid() and status = 'verified' and factor_type = 'totp'
    );
$$;

alter table public.preferences
  add column preferred_name text check (char_length(preferred_name) between 1 and 50),
  add column coach_use_name boolean not null default false;

-- Self-service deletion requires a fresh authenticator verification in the current session.
create function public.delete_my_account() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.training_aal_allowed() or not exists (
    select 1 from jsonb_array_elements(auth.jwt()->'amr') as entry
    where entry->>'method' in ('mfa/totp', 'totp')
      and to_timestamp((entry->>'timestamp')::double precision)
        between now() - interval '5 minutes' and now() + interval '30 seconds'
  ) then
    return false;
  end if;
  delete from auth.users where id = auth.uid();
  return found;
end;
$$;
revoke all on function public.delete_my_account() from public, anon, authenticated;
grant execute on function public.delete_my_account() to authenticated;

-- Operator-only maintenance. Unknown account references fail closed.
create function private.cleanup_unverified_accounts(
  max_age interval default interval '7 days', batch_size integer default 100, dry_run boolean default true
) returns integer
language plpgsql set search_path = '' as $$
declare
  candidate record;
  relation record;
  has_data boolean;
  eligible integer := 0;
begin
  if max_age is null or max_age < interval '24 hours' or batch_size is null
    or batch_size not between 1 and 500 or dry_run is null then
    raise exception 'Invalid cleanup parameters';
  end if;
  for candidate in
    select id from auth.users
    where email is not null and email_confirmed_at is null and phone_confirmed_at is null
      and last_sign_in_at is null and invited_at is null
      and raw_app_meta_data->>'provider' = 'email'
      and created_at < now() - max_age
      and coalesce(confirmation_sent_at, created_at) < now() - interval '24 hours'
      and coalesce(recovery_sent_at, created_at) < now() - interval '24 hours'
    order by created_at, id for update skip locked
  loop
    has_data := false;
    for relation in
      select n.nspname, c.relname, a.attname
      from pg_catalog.pg_constraint k
      join pg_catalog.pg_class c on c.oid = k.conrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      left join pg_catalog.pg_attribute a on a.attrelid = c.oid
        and a.attnum = k.conkey[1] and cardinality(k.conkey) = 1
      where k.contype = 'f' and k.confrelid = 'auth.users'::regclass and n.nspname <> 'auth'
    loop
      if relation.attname is null then
        has_data := true;
      else
        execute format('select exists (select 1 from %I.%I where %I = $1)',
          relation.nspname, relation.relname, relation.attname) into has_data using candidate.id;
      end if;
      exit when has_data;
    end loop;
    if has_data then continue; end if;
    if not dry_run then delete from auth.users where id = candidate.id; end if;
    eligible := eligible + 1;
    exit when eligible >= batch_size;
  end loop;
  return eligible;
end;
$$;
revoke all on function private.cleanup_unverified_accounts(interval,integer,boolean) from public, anon, authenticated;

-- Shared server-side request budget across app instances. Only the app server can reserve attempts.
create table private.auth_request_budgets (
  bucket text not null,
  window_start timestamptz not null,
  attempts integer not null,
  primary key (window_start, bucket)
);

create function public.reserve_auth_request(bucket_key text, max_attempts integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  window_at timestamptz := date_trunc('minute', now());
  reserved integer;
begin
  if bucket_key !~ '^[a-f0-9]{64}$' or max_attempts not between 1 and 60 then
    return false;
  end if;
  delete from private.auth_request_budgets where window_start < window_at - interval '10 minutes';
  insert into private.auth_request_budgets as budget values (bucket_key, window_at, 1)
    on conflict (window_start, bucket) do update set attempts = budget.attempts + 1
    where budget.attempts < max_attempts
    returning attempts into reserved;
  return reserved is not null;
end;
$$;
revoke all on function public.reserve_auth_request(text,integer) from public, anon, authenticated;
grant execute on function public.reserve_auth_request(text,integer) to service_role;
