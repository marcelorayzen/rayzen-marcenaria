-- Assistant usage audit rules. LOCAL stack only.
-- Synthetic identities; no customer data.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(10);

-- A: marceneiro; B: representante; D: authenticated user without a profile.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-00000000a1a1', 'ai-a@fixture.invalid'),
  ('bbbbbbbb-0000-4000-8000-00000000b2b2', 'ai-b@fixture.invalid'),
  ('dddddddd-0000-4000-8000-00000000d4d4', 'ai-d@fixture.invalid');
insert into public.profiles (id, display_name, role) values
  ('aaaaaaaa-0000-4000-8000-00000000a1a1', 'AI A', 'marceneiro'),
  ('bbbbbbbb-0000-4000-8000-00000000b2b2', 'AI B', 'representante');
insert into public.profile_roles (profile_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000a1a1', 'marceneiro'),
  ('bbbbbbbb-0000-4000-8000-00000000b2b2', 'representante');

create function pg_temp.act_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;

select pg_temp.act_as('aaaaaaaa-0000-4000-8000-00000000a1a1');
select lives_ok(
  $$insert into public.ai_usage_events (project_ref, kind, model, status, input_tokens, output_tokens, cost_usd_estimate)
    values ('project-1', 'chat', 'fixture-model', 'ok', 1000, 200, 0.008)$$,
  'internal user records own call'
);
select throws_ok(
  $$insert into public.ai_usage_events (user_id, project_ref, kind, model, status)
    values ('bbbbbbbb-0000-4000-8000-00000000b2b2', 'project-1', 'chat', 'fixture-model', 'ok')$$,
  '42501', null, 'cannot record a call for another user'
);
select throws_ok(
  $$insert into public.ai_usage_events (project_ref, kind, model, status, photo_count, photo_consent_confirmed)
    values ('project-1', 'survey', 'fixture-model', 'ok', 2, false)$$,
  '23514', null, 'photos require recorded consent'
);
select throws_ok(
  $$insert into public.ai_usage_events (project_ref, kind, model, status, created_at)
    values ('project-1', 'chat', 'fixture-model', 'ok', now() - interval '40 days')$$,
  '42501', null, 'cannot backdate a call out of the current month'
);
select is(public.ai_usage_month_total(), 0.008::numeric, 'month total visible to internal user');

select throws_ok(
  $$update public.ai_usage_events set cost_usd_estimate = 0$$,
  '42501', null, 'log cannot be updated'
);
select throws_ok(
  $$delete from public.ai_usage_events$$,
  '42501', null, 'log cannot be deleted'
);

select pg_temp.act_as('bbbbbbbb-0000-4000-8000-00000000b2b2');
select is((select count(*) from public.ai_usage_events), 1::bigint, 'representante reads all calls');

select pg_temp.act_as('dddddddd-0000-4000-8000-00000000d4d4');
select is((select count(*) from public.ai_usage_events), 0::bigint, 'user without profile reads nothing');
select throws_ok($$select public.ai_usage_month_total()$$, '42501', null, 'user without profile cannot read the total');

select * from finish();
rollback;
