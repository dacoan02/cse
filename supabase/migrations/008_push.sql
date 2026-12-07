-- =====================================================================
-- 008: Notificări push (Web Push)
--  - push_subscriptions: abonamentele dispozitivelor fiecărui utilizator
--  - private.config: adresa și secretul rutei de trimitere (nu sunt expuse prin API)
--  - trigger pe notifications: după fiecare INSERT trimite, printr-un singur apel pg_net,
--    id-urile notificărilor către /api/push/notify. Dacă apelul eșuează, notificările din
--    aplicație se creează oricum.
-- Notă: rulează doar pe Supabase (pg_net nu există în testele PGlite).
-- Valorile private.config ('push_url', 'push_secret') se setează separat, nu se păstrează în repo.
-- =====================================================================
create extension if not exists pg_net;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.config (key text primary key, value text not null);
revoke all on private.config from public, anon, authenticated;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon;
grant select, delete on public.push_subscriptions to authenticated;
create policy push_sub_select on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
create policy push_sub_delete on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());

create or replace function public.notifications_push_dispatch() returns trigger
language plpgsql security definer set search_path = public, private, net as $$
declare v_url text; v_secret text; v_ids uuid[];
begin
  select value into v_url from private.config where key = 'push_url';
  select value into v_secret from private.config where key = 'push_secret';
  if v_url is null or v_secret is null then return null; end if;
  select array_agg(id) into v_ids from new_rows;
  if v_ids is null then return null; end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('ids', v_ids),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 8000);
  return null;
exception when others then
  return null; -- trimiterea push nu trebuie să blocheze niciodată crearea notificării
end $$;

create trigger notifications_push_trg after insert on public.notifications
  referencing new table as new_rows for each statement execute function public.notifications_push_dispatch();
