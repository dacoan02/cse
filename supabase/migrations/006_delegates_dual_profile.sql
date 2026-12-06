-- =====================================================================
-- 006: Delegați la ședințe și dublu profil (reprezentant + vicepreședinte/secretar)
--  1) meeting_participants.delegate_name / response_note: reprezentantul poate anunța
--     că nu poate veni și își trimite un delegat, sau că vine și aduce un delegat.
--     Delegatul este consemnat în evidență; NU modifică cvorumul și NU votează.
--  2) profiles.alt_role: al doilea profil al aceleiași persoane; schimbarea
--     profilului activ se face doar prin switch_profile().
-- =====================================================================

-- ---------- 1) Delegați ----------
alter table public.meeting_participants
  add column delegate_name text,
  add column response_note text,
  add constraint mp_delegate_len check (delegate_name is null or char_length(delegate_name) between 2 and 100),
  add constraint mp_note_len check (response_note is null or char_length(response_note) <= 300);
alter table public.meeting_attendance_snapshot add column delegate_name text;

drop function if exists public.set_attendance(uuid, text);
create or replace function public.set_attendance(
  p_meeting uuid, p_status text, p_delegate text default null, p_note text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare m public.meetings; v_del text; v_note text;
begin
  if p_status not in ('present','absent') then raise exception 'Stare invalidă.'; end if;
  v_del := nullif(btrim(coalesce(p_delegate, '')), '');
  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if v_del is not null and char_length(v_del) not between 2 and 100 then
    raise exception 'Numele delegatului trebuie să aibă între 2 și 100 de caractere.'; end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Nota poate avea cel mult 300 de caractere.'; end if;
  select * into m from public.meetings where id = p_meeting;
  if not found or m.institution_id is distinct from public.auth_institution() then raise exception 'Ședință inexistentă.'; end if;
  if m.status not in ('published','in_progress') then
    raise exception 'Prezența nu mai poate fi modificată pentru această ședință.'; end if;
  update public.meeting_participants
     set status = p_status, delegate_name = v_del, response_note = v_note,
         responded_at = now(), updated_by = auth.uid()
   where meeting_id = p_meeting and profile_id = auth.uid();
  if not found then raise exception 'Nu ești convocat la această ședință.'; end if;
end $$;
grant execute on function public.set_attendance(uuid, text, text, text) to authenticated;

create or replace function public.audit_attendance() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text; v_actor_name text;
begin
  if new.status is not distinct from old.status
     and new.delegate_name is not distinct from old.delegate_name then return null; end if;
  select full_name into v_name from public.representatives where id = new.representative_id;
  if v_name is null then select full_name into v_name from public.profiles where id = new.profile_id; end if;
  select full_name into v_actor_name from public.profiles where id = auth.uid();
  insert into public.audit_log (institution_id, actor_id, actor_name, action, entity_type, entity_id, summary, details)
  values (new.institution_id, auth.uid(), v_actor_name, 'attendance.updated', 'meeting_participants',
          new.meeting_id, v_name,
          jsonb_build_object('de', old.status, 'la', new.status)
          || case when new.delegate_name is not null then jsonb_build_object('delegat', new.delegate_name) else '{}'::jsonb end);
  return null;
end $$;

-- corecția organizatorului păstrează delegatul doar dacă starea rămâne „absent”/„prezent”
create or replace function public.finish_meeting(
  p_meeting uuid, p_ended_at timestamptz default null, p_decisions text default null
) returns void language plpgsql security definer set search_path = public as $$
declare m public.meetings;
begin
  select * into m from public.meetings where id = p_meeting;
  if not found or m.institution_id is distinct from public.auth_institution() then raise exception 'Ședință inexistentă.'; end if;
  if not public.can_manage_meetings() then raise exception 'Nu ai dreptul să încheii ședințe.'; end if;
  if m.status not in ('published','in_progress') then raise exception 'Doar o ședință publicată sau în desfășurare poate fi încheiată.'; end if;

  perform public.recompute_quorum(p_meeting);

  insert into public.meeting_attendance_snapshot (institution_id, meeting_id, representative_id, full_name, class_name, status, delegate_name)
  select m.institution_id, p_meeting, r.id, r.full_name, c.name, coalesce(mp.status, 'no_response'), mp.delegate_name
    from public.representatives r
    join public.classes c on c.id = r.class_id
    left join public.meeting_participants mp on mp.meeting_id = p_meeting and mp.representative_id = r.id
   where r.school_year_id = m.school_year_id and r.status = 'active'
  on conflict (meeting_id, representative_id) do update set status = excluded.status, delegate_name = excluded.delegate_name;

  perform set_config('app.internal', 'on', true);
  update public.meetings set status = 'held',
    started_at = coalesce(started_at, starts_at),
    ended_at = coalesce(p_ended_at, now()),
    decisions = coalesce(p_decisions, decisions)
  where id = p_meeting;
  perform set_config('app.internal', 'off', true);
end $$;

-- ---------- 2) Dublu profil ----------
alter table public.profiles
  add column alt_role text,
  add constraint profiles_alt_role_valid check (
    alt_role is null or (
      alt_role in ('reprezentant','secretar','vicepresedinte')
      and role in ('reprezentant','secretar','vicepresedinte')
      and role <> alt_role
      and (role = 'reprezentant' or alt_role = 'reprezentant')));

create or replace function public.profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.institution_id <> old.institution_id then
    raise exception 'Un cont nu poate fi mutat în altă instituție.';
  end if;
  if auth.uid() is not null and not public.is_president() and not public.app_internal() then
    if new.role is distinct from old.role or new.alt_role is distinct from old.alt_role
       or new.is_active is distinct from old.is_active or new.permissions is distinct from old.permissions then
      raise exception 'Nu poți modifica rolul, statutul sau drepturile unui cont.';
    end if;
  end if;
  if old.role = 'presedinte' and old.is_active and (new.role <> 'presedinte' or not new.is_active) then
    if not exists (select 1 from public.profiles
                   where institution_id = old.institution_id and role = 'presedinte'
                     and is_active and id <> old.id) then
      raise exception 'Trebuie să existe cel puțin un președinte activ.';
    end if;
  end if;
  if old.is_active and not new.is_active then new.deactivated_at := now(); end if;
  if not old.is_active and new.is_active then new.deactivated_at := null; end if;
  new.updated_at := now();
  return new;
end $$;

-- Președintele acordă (sau retrage) al doilea profil unei persoane care este și reprezentant activ.
create or replace function public.set_dual_profile(p_profile uuid, p_alt text) returns void
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  if not public.is_president() then raise exception 'Doar președintele poate acorda un al doilea profil.'; end if;
  select * into p from public.profiles
   where id = p_profile and institution_id = public.auth_institution() and is_active;
  if not found then raise exception 'Cont inexistent sau dezactivat.'; end if;

  if nullif(p_alt, '') is not null then
    if not ((p.role = 'reprezentant' and p_alt in ('secretar','vicepresedinte'))
         or (p.role in ('secretar','vicepresedinte') and p_alt = 'reprezentant')) then
      raise exception 'Dubla funcție este doar reprezentant + vicepreședinte sau secretar executiv.'; end if;
    if not exists (select 1 from public.representatives r
                    where r.profile_id = p_profile and r.status = 'active' and r.school_year_id = public.current_year_id()) then
      raise exception 'Persoana trebuie să fie reprezentant activ al unei clase.'; end if;
  end if;

  perform set_config('app.internal', 'on', true);
  update public.profiles set alt_role = nullif(p_alt, '') where id = p_profile;
  perform set_config('app.internal', 'off', true);
end $$;
grant execute on function public.set_dual_profile(uuid, text) to authenticated;

-- Utilizatorul trece de la un profil la celălalt.
create or replace function public.switch_profile() returns text
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  select * into p from public.profiles where id = auth.uid() and is_active;
  if not found then raise exception 'Cont inexistent.'; end if;
  if p.alt_role is null then raise exception 'Contul tău nu are un al doilea profil.'; end if;
  perform set_config('app.internal', 'on', true);
  update public.profiles set role = p.alt_role, alt_role = p.role where id = p.id;
  perform set_config('app.internal', 'off', true);
  return p.alt_role;
end $$;
grant execute on function public.switch_profile() to authenticated;

-- Voturile „reprezentanți” și „conducere” țin cont și de al doilea profil.
create or replace function public.create_vote(p_data jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_inst uuid := public.auth_institution(); v_type text := p_data ->> 'vote_type';
  v_scope text := coalesce(p_data ->> 'eligible_scope', 'reprezentanti');
  v_starts timestamptz := coalesce((p_data ->> 'starts_at')::timestamptz, now());
  v_ends timestamptz := (p_data ->> 'ends_at')::timestamptz;
  v_labels text[]; v_label text; v_pos int := 0; v_ids uuid[]; v_elig int; v_status text; v_year uuid;
  v_meeting uuid := nullif(p_data ->> 'meeting_id', '')::uuid;
begin
  if v_inst is null or not public.can_manage_votes() then raise exception 'Nu ai dreptul să inițiezi voturi.'; end if;
  if coalesce(trim(p_data ->> 'title'), '') = '' or coalesce(trim(p_data ->> 'question'), '') = '' then
    raise exception 'Titlul și întrebarea sunt obligatorii.'; end if;
  if v_type not in ('da_nu','da_nu_abtinere','alegere_multipla','desemnare_persoana','consultativ') then
    raise exception 'Tip de vot invalid.'; end if;
  if v_ends is null or v_ends <= v_starts then raise exception 'Data de încheiere trebuie să fie după începere.'; end if;
  if v_ends <= now() then raise exception 'Data de încheiere trebuie să fie în viitor.'; end if;
  if v_meeting is not null and not exists (select 1 from public.meetings where id = v_meeting and institution_id = v_inst) then
    raise exception 'Ședință invalidă.'; end if;

  select array(select jsonb_array_elements_text(coalesce(p_data -> 'options', '[]'::jsonb))) into v_labels;
  v_labels := array(select trim(x) from unnest(v_labels) x where trim(x) <> '');
  if v_type = 'da_nu' then v_labels := array['Da','Nu'];
  elsif v_type = 'da_nu_abtinere' then v_labels := array['Da','Nu','Abținere'];
  end if;
  if coalesce(array_length(v_labels, 1), 0) < 2 then raise exception 'Un vot are nevoie de cel puțin două opțiuni.'; end if;

  v_year := public.current_year_id();
  v_status := case when v_starts <= now() then 'deschis' else 'programat' end;

  perform set_config('app.internal', 'on', true);
  insert into public.votes (institution_id, school_year_id, meeting_id, title, question, description, vote_type,
                            is_secret, show_interim, starts_at, ends_at, status, created_by)
  values (v_inst, v_year, v_meeting, trim(p_data ->> 'title'), trim(p_data ->> 'question'), p_data ->> 'description',
          v_type, coalesce((p_data ->> 'is_secret')::boolean, false), coalesce((p_data ->> 'show_interim')::boolean, false),
          v_starts, v_ends, v_status, auth.uid())
  returning id into v_id;
  perform set_config('app.internal', 'off', true);

  foreach v_label in array v_labels loop
    insert into public.vote_options (vote_id, label, position, is_abstention)
    values (v_id, v_label, v_pos, v_type = 'da_nu_abtinere' and v_label = 'Abținere');
    v_pos := v_pos + 1;
  end loop;

  select array(select jsonb_array_elements_text(coalesce(p_data -> 'eligible_ids', '[]'::jsonb))::uuid) into v_ids;
  insert into public.vote_eligible (vote_id, profile_id)
  select distinct v_id, p.id from public.profiles p
   where p.institution_id = v_inst and p.is_active and (
     (v_scope = 'reprezentanti' and 'reprezentant' in (p.role, p.alt_role))
     or (v_scope = 'conducere' and (p.role in ('presedinte','secretar','vicepresedinte') or p.alt_role in ('secretar','vicepresedinte')))
     or (v_scope = 'toti' and p.role in ('presedinte','secretar','vicepresedinte','reprezentant'))
     or (v_scope = 'selectie' and p.id = any (v_ids))
     or (v_scope = 'reprezentanti' and exists (
          select 1 from public.representatives r
           where r.profile_id = p.id and r.status = 'active' and r.school_year_id = v_year)))
  on conflict do nothing;

  select count(*) into v_elig from public.vote_eligible where vote_id = v_id;
  if v_elig = 0 then raise exception 'Niciun utilizator eligibil. Verifică selecția sau conturile reprezentanților.'; end if;

  perform public.notify_users(v_inst, array(select profile_id from public.vote_eligible where vote_id = v_id),
    'vote_started',
    case when v_status = 'deschis' then 'Vot deschis: ' else 'Vot programat: ' end || trim(p_data ->> 'title'),
    format('%s Votul se încheie pe %s.', trim(p_data ->> 'question'),
           to_char(v_ends at time zone 'Europe/Bucharest', 'DD.MM.YYYY HH24:MI')),
    '/voturi/' || v_id);
  return v_id;
end $$;

