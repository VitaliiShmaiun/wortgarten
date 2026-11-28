create table public.wortgarten_events (
 user_id uuid not null references auth.users(id) on delete cascade,
 id uuid not null,
 kind text not null check (kind in ('seed','answer','words')),
 occurred_ms bigint not null check (occurred_ms>=0),
 payload jsonb not null check (jsonb_typeof(payload)='object' and octet_length(payload::text)<=2097152),
 created_at timestamptz not null default now(),
 primary key (user_id,id)
);
alter table public.wortgarten_events enable row level security;
revoke all on public.wortgarten_events from anon, authenticated;
grant select,insert on public.wortgarten_events to authenticated;
create policy "Read own learning events" on public.wortgarten_events for select to authenticated using ((select auth.uid())=user_id);
create policy "Append own learning events" on public.wortgarten_events for insert to authenticated with check ((select auth.uid())=user_id);

