alter table public.coach_usage add column unconfirmed_micros bigint check (unconfirmed_micros >= 0);

create function public.reserve_coach_turn(owner_id uuid, settings_revision uuid, cost_micros bigint)
returns jsonb language plpgsql set search_path = '' as $$
declare
  budget bigint;
  total bigint;
  attempts bigint;
  last_attempt timestamptz;
  request_id uuid;
begin
  select monthly_micros into budget from public.coach_settings
    where user_id=owner_id and revision=settings_revision and enabled and consent_at is not null for update;
  if not found or cost_micros is null or cost_micros<0 then
    return jsonb_build_object('reason','settings');
  end if;
  select coalesce(sum(coalesce(billed_micros,reserved_micros)+coalesce(unconfirmed_micros,0)),0),count(*),max(created_at)
    into total,attempts,last_attempt from public.coach_usage
    where user_id=owner_id and created_at>=date_trunc('month',now(),'UTC');
  if attempts>=240 then return jsonb_build_object('reason','monthly_requests'); end if;
  if total+cost_micros>budget then return jsonb_build_object('reason','monthly_budget'); end if;
  if last_attempt>clock_timestamp()-interval '2 seconds' then return jsonb_build_object('reason','cooldown'); end if;
  update public.coach_usage set answer=null,topic=null,context_hash=null,discarded=true
    where id in (
      select id from public.coach_usage where user_id=owner_id and answer is not null
        order by created_at desc,id offset 19
    ) or (user_id=owner_id and created_at<now()-interval '90 days' and answer is not null);
  insert into public.coach_usage(user_id,reserved_micros,created_at)
    values (owner_id,cost_micros,clock_timestamp()) returning id into request_id;
  return jsonb_build_object('id',request_id);
end;
$$;
revoke all on function public.reserve_coach_turn(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.reserve_coach_turn(uuid,uuid,bigint) to service_role;

create or replace function public.reserve_coach_request(owner_id uuid, settings_revision uuid, cost_micros bigint)
returns uuid language sql set search_path = '' as $$
  select (public.reserve_coach_turn(owner_id,settings_revision,cost_micros)->>'id')::uuid;
$$;

create or replace function public.pgt_schema_ready()
returns boolean language sql stable set search_path = '' as $$
  select to_regclass('public.workouts') is not null
    and to_regclass('public.nutrition_days') is not null
    and to_regclass('public.integration_credentials') is not null
    and to_regclass('public.coach_usage') is not null
    and to_regclass('public.coach_conversations') is not null
    and to_regclass('public.coach_turns') is not null
    and to_regclass('public.push_registrations') is not null
    and to_regprocedure('public.acquire_sync(uuid)') is not null
    and to_regprocedure('public.reserve_coach_request(uuid,uuid,bigint)') is not null
    and to_regprocedure('public.reserve_coach_turn(uuid,uuid,bigint)') is not null
    and exists(select from pg_catalog.pg_policies where schemaname='public' and tablename='workouts'
      and policyname='verified_session' and permissive='RESTRICTIVE');
$$;
