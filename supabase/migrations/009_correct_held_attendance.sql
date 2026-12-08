-- =====================================================================
-- 009: Corectarea prezenței și după încheierea ședinței
-- Organizatorul (președinte sau drept „manage_attendance”) poate schimba starea unui participant
-- în situația finală a unei ședințe încheiate. Se actualizează situația din arhivă, rândul
-- participantului (dacă există) și cifrele finale de cvorum; fiecare corecție intră în jurnal.
-- =====================================================================
create or replace function public.set_attendance_held(p_snapshot uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.meeting_attendance_snapshot; m public.meetings; v_new text; v_pres int; v_abs int; v_actor text;
begin
  if p_status not in ('present','absent','no_response') then raise exception 'Stare invalidă.'; end if;
  select * into s from public.meeting_attendance_snapshot where id = p_snapshot;
  if not found or s.institution_id is distinct from public.auth_institution() then raise exception 'Înregistrare inexistentă.'; end if;
  if not (public.is_president() or public.has_perm('manage_attendance')) then
    raise exception 'Nu ai dreptul să corectezi evidența prezenței.'; end if;
  select * into m from public.meetings where id = s.meeting_id;
  if m.status <> 'held' then raise exception 'Ședința nu este încheiată: folosește corectarea obișnuită.'; end if;

  v_new := case p_status when 'present' then 'present_by_organizer' else p_status end;
  if v_new = s.status then return; end if;

  update public.meeting_attendance_snapshot set status = v_new where id = p_snapshot;
  update public.meeting_participants
     set status = v_new, responded_at = case when p_status = 'no_response' then null else now() end, updated_by = auth.uid()
   where meeting_id = s.meeting_id and representative_id = s.representative_id;

  select count(*) filter (where status in ('present','present_by_organizer')), count(*) filter (where status = 'absent')
    into v_pres, v_abs from public.meeting_attendance_snapshot where meeting_id = s.meeting_id;
  perform set_config('app.internal', 'on', true);
  update public.meetings set q_present = v_pres, q_absent = v_abs,
         q_pending = greatest(q_total - v_pres - v_abs, 0),
         q_met = (q_total > 0 and v_pres >= q_required)
   where id = s.meeting_id;
  perform set_config('app.internal', 'off', true);

  select full_name into v_actor from public.profiles where id = auth.uid();
  insert into public.audit_log (institution_id, actor_id, actor_name, action, entity_type, entity_id, summary, details)
  values (s.institution_id, auth.uid(), v_actor, 'attendance.corrected_after_close', 'meetings', s.meeting_id, s.full_name,
          jsonb_build_object('de', s.status, 'la', v_new, 'sedinta', m.title));
end $$;
grant execute on function public.set_attendance_held(uuid, text) to authenticated;
