-- =====================================================================
-- 013: Ședințe recurente, șabloane de ordine de zi, moțiuni și amendamente
-- =====================================================================

-- ---------- Ședințe recurente ----------
alter table public.meetings add column if not exists series_id uuid;
create index if not exists meetings_series_idx on public.meetings (series_id) where series_id is not null;

-- ---------- Șabloane de ordine de zi ----------
create table public.agenda_templates (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  items text not null check (char_length(items) between 1 and 4000),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (institution_id, name)
);
alter table public.agenda_templates enable row level security;
create policy agenda_templates_select on public.agenda_templates for select to authenticated
  using (institution_id = public.auth_institution() and public.is_leadership());
create policy agenda_templates_insert on public.agenda_templates for insert to authenticated
  with check (institution_id = public.auth_institution() and public.is_leadership() and created_by = auth.uid());
create policy agenda_templates_update on public.agenda_templates for update to authenticated
  using (institution_id = public.auth_institution() and public.is_leadership())
  with check (institution_id = public.auth_institution() and public.is_leadership());
create policy agenda_templates_delete on public.agenda_templates for delete to authenticated
  using (institution_id = public.auth_institution() and public.is_leadership());
revoke all on public.agenda_templates from anon;

-- ---------- Moțiuni și amendamente ----------
create table public.motions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  kind text not null check (kind in ('motiune','amendament')),
  title text not null check (char_length(title) between 3 and 160),
  text text not null check (char_length(text) between 3 and 2000),
  proposed_by uuid references public.profiles(id) on delete set null,
  status text not null default 'propusa' check (status in ('propusa','la_vot','adoptata','respinsa','retrasa')),
  vote_id uuid references public.votes(id) on delete set null,
  resolution_id uuid references public.resolutions(id) on delete set null,
  created_at timestamptz not null default now()
);
create index motions_meeting_idx on public.motions (meeting_id);
alter table public.motions enable row level security;
-- vede moțiunile cine vede ședința (politicile tabelului meetings decid)
create policy motions_select on public.motions for select to authenticated
  using (institution_id = public.auth_institution() and exists (select 1 from public.meetings m where m.id = motions.meeting_id));
revoke all on public.motions from anon;
revoke insert, update, delete on public.motions from authenticated;

create or replace function public.propose_motion(p_meeting uuid, p_kind text, p_title text, p_text text) returns uuid
language plpgsql security definer set search_path = public as $$
declare m public.meetings; v_id uuid; v_name text;
begin
  select * into m from public.meetings where id = p_meeting;
  if not found or m.institution_id is distinct from public.auth_institution() then raise exception 'Ședință inexistentă.'; end if;
  if public.is_observer() then raise exception 'Directorul și consilierul educativ nu pot propune moțiuni.'; end if;
  if m.status <> 'in_progress' then raise exception 'Moțiunile și amendamentele se propun în timpul ședinței (după ce a început).'; end if;
  if not (public.is_leadership() or exists (select 1 from public.meeting_participants where meeting_id = p_meeting and profile_id = auth.uid())) then
    raise exception 'Doar participanții la ședință pot propune moțiuni.'; end if;
  if p_kind not in ('motiune','amendament') then raise exception 'Tip invalid.'; end if;
  if char_length(btrim(coalesce(p_title,''))) < 3 or char_length(btrim(coalesce(p_text,''))) < 3 then raise exception 'Completează titlul și textul propunerii.'; end if;
  insert into public.motions (institution_id, meeting_id, kind, title, text, proposed_by)
  values (m.institution_id, p_meeting, p_kind, btrim(p_title), btrim(p_text), auth.uid()) returning id into v_id;
  select full_name into v_name from public.profiles where id = auth.uid();
  perform public.notify_users(m.institution_id, array(select public.perm_holders(m.institution_id, 'manage_meetings')),
    'motion_proposed', case p_kind when 'motiune' then 'Moțiune nouă: ' else 'Amendament nou: ' end || btrim(p_title),
    coalesce(v_name, 'Un participant') || ' a propus în ședința „' || m.title || '”.', '/sedinte/' || p_meeting);
  perform public.minutes_audit(m.institution_id, p_meeting, 'motions.insert', btrim(p_title), jsonb_build_object('kind', p_kind));
  return v_id;
end $$;

create or replace function public.motion_to_vote(p_motion uuid, p_minutes integer default 10) returns uuid
language plpgsql security definer set search_path = public as $$
declare mo public.motions; v_vote uuid; v_min int := greatest(least(coalesce(p_minutes, 10), 240), 1);
begin
  select * into mo from public.motions where id = p_motion;
  if not found or mo.institution_id is distinct from public.auth_institution() then raise exception 'Moțiune inexistentă.'; end if;
  if not (public.can_manage_meetings() and public.can_manage_votes()) then raise exception 'Nu ai dreptul să pui la vot.'; end if;
  if mo.status <> 'propusa' then raise exception 'Această propunere nu mai poate fi pusă la vot.'; end if;
  if not exists (select 1 from public.meetings where id = mo.meeting_id and status = 'in_progress') then
    raise exception 'Ședința nu este în desfășurare.'; end if;
  v_vote := public.create_vote(jsonb_build_object(
    'title', case mo.kind when 'motiune' then 'Moțiune: ' else 'Amendament: ' end || mo.title,
    'question', mo.text, 'vote_type', 'da_nu_abtinere', 'is_secret', false, 'show_interim', true,
    'starts_at', now(), 'ends_at', now() + make_interval(mins => v_min),
    'meeting_id', mo.meeting_id, 'eligible_scope', 'reprezentanti'));
  update public.motions set status = 'la_vot', vote_id = v_vote where id = p_motion;
  return v_vote;
end $$;

create or replace function public.close_motion(p_motion uuid) returns void
language plpgsql security definer set search_path = public as $$
declare mo public.motions;
begin
  select * into mo from public.motions where id = p_motion;
  if not found or mo.institution_id is distinct from public.auth_institution() then raise exception 'Moțiune inexistentă.'; end if;
  if mo.status <> 'propusa' then raise exception 'Doar o propunere încă nepusă la vot poate fi retrasă.'; end if;
  if not (mo.proposed_by = auth.uid() or public.can_manage_meetings()) then raise exception 'Nu ai dreptul să retragi această propunere.'; end if;
  update public.motions set status = 'retrasa' where id = p_motion;
  perform public.minutes_audit(mo.institution_id, mo.meeting_id, 'motions.withdrawn', mo.title);
end $$;

-- o moțiune adoptată se consemnează ca hotărâre numerotată
create or replace function public.motion_to_resolution(p_motion uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare mo public.motions; v_num int;
begin
  select * into mo from public.motions where id = p_motion;
  if not found or mo.institution_id is distinct from public.auth_institution() then raise exception 'Moțiune inexistentă.'; end if;
  if mo.status <> 'adoptata' then raise exception 'Doar o propunere adoptată devine hotărâre.'; end if;
  if mo.resolution_id is not null then raise exception 'Propunerea a fost deja consemnată ca hotărâre.'; end if;
  v_num := public.add_resolution(mo.meeting_id, case mo.kind when 'motiune' then 'Se adoptă moțiunea: ' else 'Se adoptă amendamentul: ' end || mo.title || '. ' || mo.text, mo.vote_id);
  update public.motions set resolution_id = (select r.id from public.resolutions r join public.meetings m on m.id = mo.meeting_id
                                              where r.institution_id = mo.institution_id and r.school_year_id = m.school_year_id and r.number = v_num)
   where id = p_motion;
  return v_num;
end $$;

-- rezultatul votului actualizează automat starea moțiunii
create or replace function public.motions_vote_closed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'inchis' and old.status is distinct from 'inchis' then
    update public.motions set status = case when new.result ->> 'outcome' = 'Adoptat' then 'adoptata' else 'respinsa' end
     where vote_id = new.id and status = 'la_vot';
  end if;
  return null;
end $$;
create trigger motions_vote_closed_trg after update of status on public.votes
  for each row execute function public.motions_vote_closed();

grant execute on function public.propose_motion(uuid, text, text, text), public.motion_to_vote(uuid, integer),
  public.close_motion(uuid), public.motion_to_resolution(uuid) to authenticated;

-- Funcțiile din 012 nu trebuie să fie executabile anonim
revoke execute on function public.add_resolution(uuid, text, uuid), public.update_resolution(uuid, text),
  public.delete_resolution(uuid), public.save_minutes(uuid, text), public.sign_minutes(uuid, text),
  public.withdraw_minutes_signature(uuid), public.finalize_minutes(uuid, uuid) from public, anon;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.motions;
  end if;
exception when duplicate_object then null;
end $$;
