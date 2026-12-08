-- =====================================================================
-- 010: Destinatarii documentelor
-- Noua vizibilitate „observatori”: conducerea + consilierul educativ și directorii.
-- Destinatarii pot fi schimbați și după postare (politica de update există deja: manage_documents).
-- =====================================================================
alter table public.documents drop constraint if exists documents_visibility_check;
alter table public.documents add constraint documents_visibility_check
  check (visibility in ('toti','conducere','observatori','restrans'));

create or replace function public.can_read_doc(d public.documents) returns boolean
language sql stable security definer set search_path = public as $$
  select d.institution_id = public.auth_institution() and (
    public.is_president()
    or d.uploaded_by = auth.uid()
    or (d.announcement_id is not null and exists (
          select 1 from public.announcements a
           where a.id = d.announcement_id and (
                 a.audience = 'toti'
              or (a.audience = 'conducere' and public.is_leadership())
              or (a.audience = 'selectie' and (public.is_leadership() or exists (
                    select 1 from public.announcement_recipients r where r.announcement_id = a.id and r.profile_id = auth.uid()))))))
    or (d.announcement_id is null and d.measure_id is null and d.visibility = 'toti' and (
          d.meeting_id is null
          or public.is_leadership()
          or exists (select 1 from public.meeting_participants mp join public.meetings m on m.id = mp.meeting_id
                      where mp.meeting_id = d.meeting_id and mp.profile_id = auth.uid() and m.status <> 'draft')))
    or (d.announcement_id is null and d.measure_id is null and d.visibility = 'conducere' and public.is_leadership())
    or (d.announcement_id is null and d.measure_id is null and d.visibility = 'observatori'
        and (public.is_leadership() or public.is_observer()))
    or (d.measure_id is null and d.visibility = 'restrans' and public.has_perm('view_feedback'))
    or (public.is_observer() and d.announcement_id is null and d.measure_id is null and d.feedback_id is null
        and d.visibility in ('toti','conducere')
        and (d.meeting_id is null or exists (select 1 from public.meetings m where m.id = d.meeting_id and m.status <> 'draft')))
  )
$$;
