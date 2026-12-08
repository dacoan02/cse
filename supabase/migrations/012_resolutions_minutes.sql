-- =====================================================================
-- 012: Hotărâri numerotate + proces-verbal cu semnare electronică simplă
-- =====================================================================

-- ---------- Hotărâri ----------
create table public.resolutions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  school_year_id uuid not null references public.school_years(id) on delete cascade,
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  vote_id uuid references public.votes(id) on delete set null,
  number integer not null check (number > 0),
  text text not null check (char_length(text) between 3 and 4000),
  adopted_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (institution_id, school_year_id, number)
);
create index resolutions_meeting_idx on public.resolutions (meeting_id);
alter table public.resolutions enable row level security;
create policy resolutions_select on public.resolutions for select to authenticated
  using (institution_id = public.auth_institution());

-- ---------- Proces-verbal ----------
create table public.meeting_minutes (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null unique references public.meetings(id) on delete cascade,
  institution_id uuid not null references public.institutions(id) on delete cascade,
  discussions text check (discussions is null or char_length(discussions) <= 20000),
  secretary_signed_by uuid references public.profiles(id) on delete set null,
  secretary_signed_at timestamptz,
  president_signed_by uuid references public.profiles(id) on delete set null,
  president_signed_at timestamptz,
  content_hash text,
  document_id uuid references public.documents(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.meeting_minutes enable row level security;
create policy minutes_select on public.meeting_minutes for select to authenticated
  using (institution_id = public.auth_institution() and (public.is_leadership() or public.is_observer()));

create or replace function public.minutes_audit(p_inst uuid, p_meeting uuid, p_action text, p_summary text, p_details jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  select full_name into v_name from public.profiles where id = auth.uid();
  insert into public.audit_log (institution_id, actor_id, actor_name, action, entity_type, entity_id, summary, details)
  values (p_inst, auth.uid(), v_name, p_action, 'meetings', p_meeting, p_summary, p_details);
end $$;

create or replace function public.minutes_signed(p_meeting uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select secretary_signed_at is not null or president_signed_at is not null
                     from public.meeting_minutes where meeting_id = p_meeting), false)
$$;

-- ---------- Hotărâri: adăugare / modificare / ștergere ----------
create or replace function public.add_resolution(p_meeting uuid, p_text text, p_vote uuid default null) returns integer
language plpgsql security definer set search_path = public as $$
declare m public.meetings; v_num int; v_id uuid;
begin
  select * into m from public.meetings where id = p_meeting;
  if not found or m.institution_id is distinct from public.auth_institution() then raise exception 'Ședință inexistentă.'; end if;
  if not public.can_manage_meetings() then raise exception 'Nu ai dreptul să consemnezi hotărâri.'; end if;
  if m.status not in ('in_progress','held') then
    raise exception 'Hotărârile se consemnează în timpul ședinței sau după încheierea ei.'; end if;
  if public.minutes_signed(p_meeting) then
    raise exception 'Procesul-verbal este semnat: retrage semnătura pentru a modifica hotărârile.'; end if;
  if p_text is null or char_length(btrim(p_text)) < 3 then raise exception 'Textul hotărârii este prea scurt.'; end if;
  if p_vote is not null and not exists (select 1 from public.votes where id = p_vote and meeting_id = p_meeting) then
    raise exception 'Votul ales nu aparține acestei ședințe.'; end if;

  perform pg_advisory_xact_lock(hashtext('resolutions:' || m.institution_id::text || m.school_year_id::text));
  select coalesce(max(number), 0) + 1 into v_num from public.resolutions
   where institution_id = m.institution_id and school_year_id = m.school_year_id;
  insert into public.resolutions (institution_id, school_year_id, meeting_id, vote_id, number, text, created_by)
  values (m.institution_id, m.school_year_id, p_meeting, p_vote, v_num, btrim(p_text), auth.uid()) returning id into v_id;
  perform public.minutes_audit(m.institution_id, p_meeting, 'resolutions.insert', 'Hotărârea nr. ' || v_num,
    jsonb_build_object('text', btrim(p_text)));
  return v_num;
end $$;

create or replace function public.update_resolution(p_id uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.resolutions;
begin
  select * into r from public.resolutions where id = p_id;
  if not found or r.institution_id is distinct from public.auth_institution() then raise exception 'Hotărâre inexistentă.'; end if;
  if not public.can_manage_meetings() then raise exception 'Nu ai dreptul să modifici hotărâri.'; end if;
  if public.minutes_signed(r.meeting_id) then
    raise exception 'Procesul-verbal este semnat: retrage semnătura pentru a modifica hotărârile.'; end if;
  if p_text is null or char_length(btrim(p_text)) < 3 then raise exception 'Textul hotărârii este prea scurt.'; end if;
  update public.resolutions set text = btrim(p_text) where id = p_id;
  perform public.minutes_audit(r.institution_id, r.meeting_id, 'resolutions.update', 'Hotărârea nr. ' || r.number,
    jsonb_build_object('de', r.text, 'la', btrim(p_text)));
end $$;

-- se poate șterge doar ultima hotărâre din an (numerotarea rămâne fără goluri)
create or replace function public.delete_resolution(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.resolutions;
begin
  select * into r from public.resolutions where id = p_id;
  if not found or r.institution_id is distinct from public.auth_institution() then raise exception 'Hotărâre inexistentă.'; end if;
  if not public.can_manage_meetings() then raise exception 'Nu ai dreptul să ștergi hotărâri.'; end if;
  if public.minutes_signed(r.meeting_id) then
    raise exception 'Procesul-verbal este semnat: retrage semnătura pentru a modifica hotărârile.'; end if;
  if exists (select 1 from public.resolutions where institution_id = r.institution_id and school_year_id = r.school_year_id and number > r.number) then
    raise exception 'Se poate șterge doar ultima hotărâre din an, ca numerotarea să rămână continuă.'; end if;
  delete from public.resolutions where id = p_id;
  perform public.minutes_audit(r.institution_id, r.meeting_id, 'resolutions.delete', 'Hotărârea nr. ' || r.number,
    jsonb_build_object('text', r.text));
end $$;

-- ---------- Proces-verbal ----------
create or replace function public.can_edit_minutes() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_president() or public.has_perm('manage_meetings') or public.has_perm('manage_documents')
$$;

create or replace function public.save_minutes(p_meeting uuid, p_discussions text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.meetings;
begin
  select * into m from public.meetings where id = p_meeting;
  if not found or m.institution_id is distinct from public.auth_institution() then raise exception 'Ședință inexistentă.'; end if;
  if not public.can_edit_minutes() then raise exception 'Nu ai dreptul să redactezi procesul-verbal.'; end if;
  if m.status not in ('in_progress','held') then raise exception 'Procesul-verbal se redactează după începerea ședinței.'; end if;
  if public.minutes_signed(p_meeting) then
    raise exception 'Procesul-verbal este semnat: retrage semnătura pentru a-l modifica.'; end if;
  insert into public.meeting_minutes (meeting_id, institution_id, discussions, updated_by)
  values (p_meeting, m.institution_id, nullif(btrim(coalesce(p_discussions, '')), ''), auth.uid())
  on conflict (meeting_id) do update set discussions = excluded.discussions, updated_by = auth.uid(), updated_at = now();
  perform public.minutes_audit(m.institution_id, p_meeting, 'minutes.saved', m.title);
end $$;

-- semnare: secretarul și președintele (rolul activ). Ambele semnături trebuie să poarte același conținut (hash).
create or replace function public.sign_minutes(p_meeting uuid, p_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.meetings; mm public.meeting_minutes; v_role text; v_both boolean := false;
begin
  select * into m from public.meetings where id = p_meeting;
  if not found or m.institution_id is distinct from public.auth_institution() then raise exception 'Ședință inexistentă.'; end if;
  if m.status <> 'held' then raise exception 'Procesul-verbal se semnează după încheierea ședinței.'; end if;
  select role into v_role from public.profiles where id = auth.uid() and is_active;
  if v_role not in ('secretar','presedinte') then raise exception 'Procesul-verbal îl semnează secretarul și președintele.'; end if;
  if p_hash is null or length(p_hash) < 32 then raise exception 'Conținut invalid.'; end if;

  insert into public.meeting_minutes (meeting_id, institution_id, updated_by) values (p_meeting, m.institution_id, auth.uid())
  on conflict (meeting_id) do nothing;
  select * into mm from public.meeting_minutes where meeting_id = p_meeting for update;
  if mm.document_id is not null then raise exception 'Procesul-verbal este deja semnat de ambele părți.'; end if;
  if (mm.secretary_signed_at is not null or mm.president_signed_at is not null) and mm.content_hash is distinct from p_hash then
    raise exception 'Conținutul procesului-verbal s-a schimbat după prima semnătură (de exemplu prezența sau hotărârile). Semnăturile se reiau: prima persoană își retrage semnătura și semnează din nou.';
  end if;

  if v_role = 'secretar' then
    if mm.secretary_signed_at is not null then raise exception 'Ai semnat deja.'; end if;
    update public.meeting_minutes set secretary_signed_by = auth.uid(), secretary_signed_at = now(), content_hash = p_hash where id = mm.id;
  else
    if mm.president_signed_at is not null then raise exception 'Ai semnat deja.'; end if;
    update public.meeting_minutes set president_signed_by = auth.uid(), president_signed_at = now(), content_hash = p_hash where id = mm.id;
  end if;
  select * into mm from public.meeting_minutes where id = mm.id;
  v_both := mm.secretary_signed_at is not null and mm.president_signed_at is not null;
  perform public.minutes_audit(m.institution_id, p_meeting, 'minutes.signed', m.title,
    jsonb_build_object('ca', v_role, 'hash', p_hash));
  return jsonb_build_object('both', v_both, 'role', v_role);
end $$;

create or replace function public.withdraw_minutes_signature(p_meeting uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.meetings; mm public.meeting_minutes; v_role text;
begin
  select * into m from public.meetings where id = p_meeting;
  if not found or m.institution_id is distinct from public.auth_institution() then raise exception 'Ședință inexistentă.'; end if;
  select * into mm from public.meeting_minutes where meeting_id = p_meeting for update;
  if not found then raise exception 'Nu există semnătură de retras.'; end if;
  if mm.document_id is not null then raise exception 'Procesul-verbal este finalizat (semnat de ambele părți) și nu mai poate fi modificat.'; end if;
  select role into v_role from public.profiles where id = auth.uid();
  if v_role = 'secretar' and mm.secretary_signed_by = auth.uid() then
    update public.meeting_minutes set secretary_signed_by = null, secretary_signed_at = null where id = mm.id;
  elsif v_role = 'presedinte' and mm.president_signed_by = auth.uid() then
    update public.meeting_minutes set president_signed_by = null, president_signed_at = null where id = mm.id;
  else raise exception 'Nu ai o semnătură de retras.'; end if;
  update public.meeting_minutes set content_hash = null
   where id = mm.id and secretary_signed_at is null and president_signed_at is null;
  perform public.minutes_audit(m.institution_id, p_meeting, 'minutes.signature_withdrawn', m.title, jsonb_build_object('ca', v_role));
end $$;

-- apelată de server după generarea PDF-ului final (documentul este atașat ședinței)
create or replace function public.finalize_minutes(p_meeting uuid, p_document uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.meetings; mm public.meeting_minutes;
begin
  select * into m from public.meetings where id = p_meeting;
  select * into mm from public.meeting_minutes where meeting_id = p_meeting for update;
  if not found or m.institution_id is distinct from public.auth_institution() then raise exception 'Ședință inexistentă.'; end if;
  if mm.secretary_signed_at is null or mm.president_signed_at is null then raise exception 'Lipsește una dintre semnături.'; end if;
  if not exists (select 1 from public.documents where id = p_document and meeting_id = p_meeting and institution_id = m.institution_id) then
    raise exception 'Document invalid.'; end if;
  update public.meeting_minutes set document_id = p_document where id = mm.id;
  perform public.notify_users(m.institution_id,
    array(select profile_id from public.meeting_participants where meeting_id = p_meeting and profile_id is not null)
      || array(select id from public.profiles where institution_id = m.institution_id and is_active
                and role in ('presedinte','secretar','vicepresedinte','director','consilier')),
    'minutes_signed', 'Proces-verbal semnat: ' || m.title, 'Procesul-verbal a fost semnat de secretar și președinte.', '/sedinte/' || p_meeting);
end $$;

grant execute on function public.add_resolution(uuid, text, uuid), public.update_resolution(uuid, text),
  public.delete_resolution(uuid), public.save_minutes(uuid, text), public.sign_minutes(uuid, text),
  public.withdraw_minutes_signature(uuid), public.finalize_minutes(uuid, uuid) to authenticated;
revoke execute on function public.minutes_audit(uuid, uuid, text, text, jsonb) from public, anon, authenticated;

revoke all on public.resolutions, public.meeting_minutes from anon;
revoke insert, update, delete on public.resolutions, public.meeting_minutes from authenticated;
revoke execute on function public.minutes_signed(uuid), public.can_edit_minutes() from public, anon;
