-- =====================================================================
-- 016: Tipuri de anunțuri, „de transmis elevilor din clasă” cu mesaj de copiat,
--      reamintiri repetabile
-- =====================================================================
alter table public.announcements add column if not exists kind text not null default 'informare'
  check (kind in ('informare','urgent','convocare','eveniment','de_transmis'));
alter table public.announcements add column if not exists share_text text;
alter table public.announcements add column if not exists reminders_count integer not null default 0;

drop function if exists public.publish_announcement(text, text, text, boolean, uuid[], boolean, uuid[]);
create or replace function public.publish_announcement(
  p_title text, p_content text, p_audience text, p_pinned boolean default false, p_recipients uuid[] default '{}',
  p_require_ack boolean default false, p_class_ids uuid[] default '{}',
  p_kind text default 'informare', p_share_text text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_inst uuid := public.auth_institution(); v_id uuid; v_users uuid[]; v_year uuid := public.current_year_id();
        v_ack boolean := coalesce(p_require_ack, false); v_prefix text;
begin
  if v_inst is null or not (public.is_president() or public.has_perm('manage_announcements')) then
    raise exception 'Nu ai dreptul să publici anunțuri.'; end if;
  if coalesce(trim(p_title), '') = '' or coalesce(trim(p_content), '') = '' then
    raise exception 'Titlul și conținutul sunt obligatorii.'; end if;
  if p_audience not in ('toti','conducere','selectie') then raise exception 'Public invalid.'; end if;
  if p_kind not in ('informare','urgent','convocare','eveniment','de_transmis') then raise exception 'Tip de anunț invalid.'; end if;
  if p_kind = 'de_transmis' then
    if p_audience = 'conducere' then raise exception 'Un anunț de transmis claselor se adresează reprezentanților, nu doar conducerii.'; end if;
    v_ack := true;  -- bifa „am transmis” folosește sistemul de confirmări
  end if;

  insert into public.announcements (institution_id, title, content, author_id, audience, pinned, require_ack, kind, share_text)
  values (v_inst, trim(p_title), trim(p_content), auth.uid(), p_audience, coalesce(p_pinned, false), v_ack, p_kind,
          case when p_kind = 'de_transmis' then nullif(trim(coalesce(p_share_text, '')), '') end)
  returning id into v_id;

  if p_audience = 'selectie' then
    insert into public.announcement_recipients (announcement_id, profile_id)
    select v_id, id from public.profiles where id = any (coalesce(p_recipients, '{}')) and institution_id = v_inst
    on conflict do nothing;
    insert into public.announcement_recipients (announcement_id, profile_id)
    select distinct v_id, r.profile_id from public.representatives r
     where r.class_id = any (coalesce(p_class_ids, '{}')) and r.school_year_id = v_year and r.status = 'active' and r.profile_id is not null
       and r.institution_id = v_inst
    on conflict do nothing;
    if not exists (select 1 from public.announcement_recipients where announcement_id = v_id) then
      raise exception 'Niciun destinatar cu cont activ în selecția făcută.'; end if;
    select array(select profile_id from public.announcement_recipients where announcement_id = v_id) into v_users;
  elsif p_audience = 'conducere' then
    select array(select id from public.profiles where institution_id = v_inst and is_active and role in ('presedinte','secretar','vicepresedinte')) into v_users;
  else
    select array(select id from public.profiles where institution_id = v_inst and is_active and role not in ('director','consilier')) into v_users;
  end if;

  v_prefix := case p_kind when 'urgent' then 'Anunț urgent: ' when 'convocare' then 'Convocare: ' when 'eveniment' then 'Eveniment: '
                          when 'de_transmis' then 'De transmis clasei: ' else 'Anunț: ' end;
  perform public.notify_users(v_inst, v_users, 'announcement', v_prefix || trim(p_title),
    case when p_kind = 'de_transmis' then 'Copiază mesajul, trimite-l elevilor din clasă și bifează „Am transmis”. '
         when v_ack then 'Se cere confirmare de citire. ' else '' end || left(trim(p_content), 140), '/anunturi');
  return v_id;
end $$;
grant execute on function public.publish_announcement(text, text, text, boolean, uuid[], boolean, uuid[], text, text) to authenticated;
revoke execute on function public.publish_announcement(text, text, text, boolean, uuid[], boolean, uuid[], text, text) from public, anon;

-- reamintiri repetabile (doar o protecție de un minut împotriva dublului clic)
create or replace function public.remind_announcement(p_id uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare a public.announcements; v_users uuid[];
begin
  select * into a from public.announcements where id = p_id;
  if not found or a.institution_id is distinct from public.auth_institution() then raise exception 'Anunț inexistent.'; end if;
  if not (a.author_id = auth.uid() or public.is_president() or public.has_perm('manage_announcements')) then raise exception 'Nu ai dreptul să trimiți reamintiri.'; end if;
  if not a.require_ack then raise exception 'Acest anunț nu cere confirmare.'; end if;
  if a.last_reminded_at is not null and a.last_reminded_at > now() - interval '1 minute' then
    raise exception 'Reamintirea tocmai a fost trimisă. Mai așteaptă un minut.'; end if;
  v_users := array(select u from unnest(public.announcement_audience(p_id)) u
                    where not exists (select 1 from public.announcement_acks k where k.announcement_id = p_id and k.user_id = u));
  perform public.notify_users(a.institution_id, v_users, 'announcement_reminder', 'Reamintire: ' || a.title,
    case when a.kind = 'de_transmis' then 'Nu ai bifat încă „Am transmis”. Trimite mesajul elevilor din clasă.' else 'Te rugăm să confirmi că ai citit anunțul.' end, '/anunturi');
  update public.announcements set last_reminded_at = now(), reminders_count = reminders_count + 1 where id = p_id;
  return coalesce(array_length(v_users, 1), 0);
end $$;
