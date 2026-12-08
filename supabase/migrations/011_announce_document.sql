-- =====================================================================
-- 011: Anunțarea destinatarilor unui document
-- announce_document: trimite notificare celor care au (acum) acces la document.
-- Dacă se dă p_prev_visibility (după o editare), sunt anunțați doar cei care nu aveau deja acces.
-- =====================================================================
create or replace function public.doc_audience(p_inst uuid, p_visibility text, p_meeting uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.id), '{}') from public.profiles p
   where p.institution_id = p_inst and p.is_active and (
     case p_visibility
       when 'conducere' then p.role in ('presedinte','secretar','vicepresedinte')
       when 'observatori' then p.role in ('presedinte','secretar','vicepresedinte','director','consilier')
       when 'toti' then
         case when p_meeting is null then true
              else p.role in ('presedinte','secretar','vicepresedinte','director','consilier')
                   or exists (select 1 from public.meeting_participants mp where mp.meeting_id = p_meeting and mp.profile_id = p.id)
         end
       else false end)
$$;

create or replace function public.announce_document(p_doc uuid, p_prev_visibility text default null) returns integer
language plpgsql security definer set search_path = public as $$
declare d public.documents; v_now uuid[]; v_prev uuid[]; v_users uuid[]; v_title text;
begin
  select * into d from public.documents where id = p_doc;
  if not found or d.institution_id is distinct from public.auth_institution() then raise exception 'Document inexistent.'; end if;
  if not (public.is_president() or public.has_perm('manage_documents')) then
    raise exception 'Nu ai dreptul să anunți destinatarii documentului.'; end if;
  if d.announcement_id is not null or d.measure_id is not null or d.feedback_id is not null then return 0; end if;
  if d.meeting_id is not null and exists (select 1 from public.meetings m where m.id = d.meeting_id and m.status = 'draft') then return 0; end if;

  v_now := public.doc_audience(d.institution_id, d.visibility, d.meeting_id);
  if p_prev_visibility is not null then
    v_prev := public.doc_audience(d.institution_id, p_prev_visibility, d.meeting_id);
    select coalesce(array_agg(u), '{}') into v_users from unnest(v_now) u where not (u = any (v_prev));
  else
    v_users := v_now;
  end if;
  v_title := case when p_prev_visibility is null then 'Document nou: ' else 'Ai acces la documentul: ' end || d.title;
  perform public.notify_users(d.institution_id, v_users, 'document_shared', v_title,
    coalesce(d.description, d.file_name), '/documente');
  return coalesce(array_length(array(select u from unnest(v_users) u where u is distinct from auth.uid()), 1), 0);
end $$;
grant execute on function public.announce_document(uuid, text) to authenticated;
