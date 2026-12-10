-- Append-only audit of assistant (AI) calls made through the Pages Function.
-- Policy D2 "mínimo seguro": no prompt, photo or answer content is stored here,
-- only who called, when, which model, token usage, estimated cost and outcome.
-- The Pages Function writes with the caller's own JWT (no service_role).

create table public.ai_usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete restrict,
  project_ref text not null check (char_length(project_ref) between 1 and 128),
  kind text not null check (kind in ('survey', 'chat')),
  model text not null check (char_length(model) between 1 and 100),
  status text not null check (status in ('ok', 'refused', 'invalid-output', 'error', 'limit')),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cost_usd_estimate numeric(12, 6) not null default 0 check (cost_usd_estimate >= 0),
  photo_count integer not null default 0 check (photo_count between 0 and 20),
  photo_consent_confirmed boolean not null default false,
  created_at timestamptz not null default now(),
  check (photo_count = 0 or photo_consent_confirmed)
);

create index ai_usage_events_created_at_idx on public.ai_usage_events (created_at);
create index ai_usage_events_user_idx on public.ai_usage_events (user_id, created_at);

comment on table public.ai_usage_events is
  'Append-only audit of assistant calls: usage and outcome only, never content.';
comment on column public.ai_usage_events.project_ref is
  'Project identifier as sent by the app; local drafts may not exist remotely yet.';

alter table public.ai_usage_events enable row level security;

-- Internal users record only their own calls, stamped by the database clock.
create policy "ai usage insert own"
on public.ai_usage_events for insert
to authenticated
with check (
  user_id = auth.uid()
  and public.is_internal_user()
  and created_at between now() - interval '1 minute' and now() + interval '1 minute'
);

create policy "ai usage read own or representante"
on public.ai_usage_events for select
to authenticated
using (user_id = auth.uid() or public.has_internal_role('representante'));

-- No update/delete policies: the log is append-only for application roles.
revoke update, delete on public.ai_usage_events from authenticated, anon;

-- Organisation-wide estimated spend of the current month (UTC), used by the
-- Pages Function to enforce the monthly limit. Internal users only.
create or replace function public.ai_usage_month_total()
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_internal_user() then
    raise exception 'internal profile required' using errcode = '42501';
  end if;
  return coalesce((
    select sum(event.cost_usd_estimate)
    from public.ai_usage_events event
    where event.created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'
  ), 0);
end;
$$;

revoke all on function public.ai_usage_month_total() from public;
grant execute on function public.ai_usage_month_total() to authenticated;
