-- =====================================================================
-- 014: Comentarii, sondaje rapide, mesaje cu confirmare de citire
-- =====================================================================

-- ---------- Comentarii (ședințe, proiecte, sesizări) ----------
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  entity_type text not null check (entity_type in ('meeting','project','feedback')),
  entity_id uuid not null,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index comments_entity_idx on public.comments (entity_type, entity_id, created_at);
alter table public.comments enable row level security;

-- vede comentariile cine vede obiectul (politicile tabelelor respective decid; funcțiile rulează cu drepturile apelantului)
create or replace function public.can_see_entity(p_type text, p_id uuid) returns boolean
language sql stable set search_path = public as $$
  select case p_type
    when 'meeting' then exists (select 1 from public.meetings where id = p_id and status <> 'draft')
    when 'project' then exists (select 1 from public.projects where id = p_id)
    when 'feedback' then exists (select 1 from public.feedback_items where id = p_id)
    else false end
$$;
create policy comments_select on public.comments for select to authenticated
  using (institution_id = public.auth_institution() and public.can_see_entity(entity_type, entity_id));
create policy comments_insert on public.comments for insert to authenticated
  with check (institution_id = public.auth_institution() and author_id = auth.uid() and not public.is_observer()
              and public.can_see_entity(entity_type, entity_id));
create policy comments_delete on public.comments for delete to authenticated
  using (institution_id = public.auth_institution() and (author_id = auth.uid() or public.is_president()));
revoke all on public.comments from anon;
revoke update on public.comments from authenticated;
grant execute on function public.can_see_entity(text, uuid) to authenticated;
revoke execute on function public.can_see_entity(text, uuid) from public, anon;

create or replace function public.comments_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_title text; v_link text; v_owner uuid; v_assigned uuid; v_users uuid[]; v_name text;
begin
  if new.entity_type = 'meeting' then
    select title, created_by into v_title, v_owner from public.meetings where id = new.entity_id; v_link := '/sedinte/' || new.entity_id;
  elsif new.entity_type = 'project' then
    select title, created_by into v_title, v_owner from public.projects where id = new.entity_id; v_link := '/proiecte/' || new.entity_id;
  else
    select title, author_id, assigned_to into v_title, v_owner, v_assigned from public.feedback_items where id = new.entity_id;
    v_link := '/vocea-reprezentantilor/' || new.entity_id;
  end if;
  select array(select distinct u from unnest(
      array(select author_id from public.comments where entity_type = new.entity_type and entity_id = new.entity_id)
      || array[v_owner, v_assigned]) u where u is not null and u <> new.author_id) into v_users;
  select full_name into v_name from public.profiles where id = new.author_id;
  perform public.notify_users(new.institution_id, v_users, 'comment', 'Comentariu nou: ' || coalesce(v_title, ''),
    coalesce(v_name, 'Cineva') || ': ' || left(btrim(new.body), 120), v_link);
  return null;
end $$;
create trigger comments_notify_trg after insert on public.comments for each row execute function public.comments_after_insert();

-- ---------- Sondaje rapide (neoficiale) ----------
create table public.polls (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  school_year_id uuid not null references public.school_years(id) on delete cascade,
  question text not null check (char_length(btrim(question)) between 3 and 300),
  multiple boolean not null default false,
  audience text not null default 'reprezentanti' check (audience in ('toti','reprezentanti','conducere')),
  closes_at timestamptz not null,
  closed_manually_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.polls(id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 120),
  position integer not null default 0
);
create table public.poll_answers (
  poll_id uuid not null references public.polls(id) on delete cascade,
  option_id uuid not null references public.poll_options(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (poll_id, option_id, user_id)
);
alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_answers enable row level security;

create or replace function public.poll_eligible(p_poll uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.polls p join public.profiles u on u.id = auth.uid() and u.is_active
     where p.id = p_poll and p.institution_id = u.institution_id and u.role not in ('director','consilier') and (
       p.audience = 'toti'
       or (p.audience = 'reprezentanti' and 'reprezentant' in (u.role, u.alt_role))
       or (p.audience = 'conducere' and u.role in ('presedinte','secretar','vicepresedinte'))))
$$;
create policy polls_select on public.polls for select to authenticated
  using (institution_id = public.auth_institution() and (public.is_leadership() or public.poll_eligible(id)));
create policy poll_options_select on public.poll_options for select to authenticated
  using (exists (select 1 from public.polls p where p.id = poll_options.poll_id));
-- fiecare își vede doar propriile răspunsuri; rezultatele se citesc agregat prin poll_results
create policy poll_answers_select on public.poll_answers for select to authenticated using (user_id = auth.uid());
revoke all on public.polls, public.poll_options, public.poll_answers from anon;
revoke insert, update, delete on public.polls, public.poll_options, public.poll_answers from authenticated;
grant execute on function public.poll_eligible(uuid) to authenticated;
revoke execute on function public.poll_eligible(uuid) from public, anon;

create or replace function public.create_poll(p_question text, p_options text[], p_multiple boolean, p_audience text, p_closes_at timestamptz)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_inst uuid := public.auth_institution(); v_id uuid; v_opts text[]; v_pos int := 0; v_label text; v_users uuid[];
begin
  if v_inst is null or not public.is_leadership() then raise exception 'Doar conducerea poate lansa sondaje.'; end if;
  if char_length(btrim(coalesce(p_question, ''))) < 3 then raise exception 'Întrebarea este prea scurtă.'; end if;
  if p_audience not in ('toti','reprezentanti','conducere') then raise exception 'Public invalid.'; end if;
  if p_closes_at is null or p_closes_at <= now() then raise exception 'Termenul sondajului trebuie să fie în viitor.'; end if;
  v_opts := array(select btrim(x) from unnest(coalesce(p_options, '{}')) x where btrim(x) <> '');
  if coalesce(array_length(v_opts, 1), 0) < 2 then raise exception 'Un sondaj are nevoie de cel puțin două variante de răspuns.'; end if;
  if array_length(v_opts, 1) > 12 then raise exception 'Cel mult 12 variante de răspuns.'; end if;
  insert into public.polls (institution_id, school_year_id, question, multiple, audience, closes_at, created_by)
  values (v_inst, public.current_year_id(), btrim(p_question), coalesce(p_multiple, false), p_audience, p_closes_at, auth.uid()) returning id into v_id;
  foreach v_label in array v_opts loop
    insert into public.poll_options (poll_id, label, position) values (v_id, v_label, v_pos); v_pos := v_pos + 1;
  end loop;
  select array(select id from public.profiles where institution_id = v_inst and is_active and role not in ('director','consilier') and (
      p_audience = 'toti'
      or (p_audience = 'reprezentanti' and 'reprezentant' in (role, alt_role))
      or (p_audience = 'conducere' and role in ('presedinte','secretar','vicepresedinte')))) into v_users;
  perform public.notify_users(v_inst, v_users, 'poll_created', 'Sondaj nou: ' || btrim(p_question),
    'Răspunde până pe ' || to_char(p_closes_at at time zone 'Europe/Bucharest', 'DD.MM.YYYY HH24:MI') || '. Nu este un vot oficial.', '/sondaje');
  return v_id;
end $$;

create or replace function public.answer_poll(p_poll uuid, p_options uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare p public.polls; v_n int;
begin
  select * into p from public.polls where id = p_poll;
  if not found or p.institution_id is distinct from public.auth_institution() then raise exception 'Sondaj inexistent.'; end if;
  if not public.poll_eligible(p_poll) then raise exception 'Nu faci parte din publicul acestui sondaj.'; end if;
  if p.closed_manually_at is not null or p.closes_at <= now() then raise exception 'Sondajul s-a încheiat.'; end if;
  p_options := array(select distinct x from unnest(coalesce(p_options, '{}')) x);
  v_n := coalesce(array_length(p_options, 1), 0);
  if v_n = 0 then raise exception 'Alege cel puțin o variantă.'; end if;
  if v_n > 1 and not p.multiple then raise exception 'La acest sondaj poți alege o singură variantă.'; end if;
  if (select count(*) from public.poll_options where poll_id = p_poll and id = any (p_options)) <> v_n then
    raise exception 'Variantă invalidă.'; end if;
  delete from public.poll_answers where poll_id = p_poll and user_id = auth.uid();
  insert into public.poll_answers (poll_id, option_id, user_id) select p_poll, x, auth.uid() from unnest(p_options) x;
end $$;

create or replace function public.close_poll(p_poll uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p public.polls;
begin
  select * into p from public.polls where id = p_poll;
  if not found or p.institution_id is distinct from public.auth_institution() then raise exception 'Sondaj inexistent.'; end if;
  if not (p.created_by = auth.uid() or public.is_president()) then raise exception 'Doar autorul sau președintele poate încheia sondajul.'; end if;
  update public.polls set closed_manually_at = now() where id = p_poll and closed_manually_at is null;
end $$;

create or replace function public.delete_poll(p_poll uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p public.polls;
begin
  select * into p from public.polls where id = p_poll;
  if not found or p.institution_id is distinct from public.auth_institution() then raise exception 'Sondaj inexistent.'; end if;
  if not (p.created_by = auth.uid() or public.is_president()) then raise exception 'Doar autorul sau președintele poate șterge sondajul.'; end if;
  delete from public.polls where id = p_poll;
end $$;

-- rezultate agregate; răspunsurile individuale nu sunt vizibile nimănui. Totalurile se văd după ce ai răspuns sau după încheiere.
create or replace function public.poll_results(p_poll uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.polls; v_closed boolean; v_mine uuid[]; v_show boolean; v_voters int; v_eligible int;
begin
  select * into p from public.polls where id = p_poll;
  if not found or p.institution_id is distinct from public.auth_institution() then return null; end if;
  if not (public.is_leadership() or public.poll_eligible(p_poll)) then return null; end if;
  v_closed := p.closed_manually_at is not null or p.closes_at <= now();
  v_mine := array(select option_id from public.poll_answers where poll_id = p_poll and user_id = auth.uid());
  v_show := v_closed or coalesce(array_length(v_mine, 1), 0) > 0 or p.created_by = auth.uid();
  select count(distinct user_id) into v_voters from public.poll_answers where poll_id = p_poll;
  select count(*) into v_eligible from public.profiles u where u.institution_id = p.institution_id and u.is_active and u.role not in ('director','consilier') and (
      p.audience = 'toti' or (p.audience = 'reprezentanti' and 'reprezentant' in (u.role, u.alt_role))
      or (p.audience = 'conducere' and u.role in ('presedinte','secretar','vicepresedinte')));
  return jsonb_build_object('closed', v_closed, 'mine', to_jsonb(v_mine), 'show', v_show, 'voters', v_voters, 'eligible', v_eligible,
    'options', case when v_show then (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label,
        'count', (select count(*) from public.poll_answers a where a.option_id = o.id)) order by o.position), '[]'::jsonb)
        from public.poll_options o where o.poll_id = p_poll)
      else (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label) order by o.position), '[]'::jsonb)
        from public.poll_options o where o.poll_id = p_poll) end);
end $$;
grant execute on function public.create_poll(text, text[], boolean, text, timestamptz), public.answer_poll(uuid, uuid[]),
  public.close_poll(uuid), public.delete_poll(uuid), public.poll_results(uuid) to authenticated;
revoke execute on function public.create_poll(text, text[], boolean, text, timestamptz), public.answer_poll(uuid, uuid[]),
  public.close_poll(uuid), public.delete_poll(uuid), public.poll_results(uuid) from public, anon;

-- ---------- Mesaje cu confirmare de citire ----------
alter table public.announcements add column if not exists require_ack boolean not null default false;
alter table public.announcements add column if not exists last_reminded_at timestamptz;
create table public.announcement_acks (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  acked_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);
alter table public.announcement_acks enable row level security;
create policy acks_select on public.announcement_acks for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.announcements a where a.id = announcement_id
         and (a.author_id = auth.uid() or public.has_perm('manage_announcements'))));
revoke all on public.announcement_acks from anon;
revoke insert, update, delete on public.announcement_acks from authenticated;

-- audiența unui anunț (profile id-uri active)
create or replace function public.announcement_audience(p_id uuid) returns uuid[]
language plpgsql stable security definer set search_path = public as $$
declare a public.announcements;
begin
  select * into a from public.announcements where id = p_id;
  if not found then return '{}'; end if;
  if a.audience = 'selectie' then
    return array(select r.profile_id from public.announcement_recipients r join public.profiles p on p.id = r.profile_id and p.is_active
                  where r.announcement_id = p_id and p.id <> a.author_id);
  elsif a.audience = 'conducere' then
    return array(select id from public.profiles where institution_id = a.institution_id and is_active and role in ('presedinte','secretar','vicepresedinte') and id <> a.author_id);
  end if;
  return array(select id from public.profiles where institution_id = a.institution_id and is_active and role not in ('director','consilier') and id <> a.author_id);
end $$;
revoke execute on function public.announcement_audience(uuid) from public, anon, authenticated;

-- publicare cu clase + confirmare de citire (înlocuiește varianta veche)
drop function if exists public.publish_announcement(text, text, text, boolean, uuid[]);
create or replace function public.publish_announcement(
  p_title text, p_content text, p_audience text, p_pinned boolean default false, p_recipients uuid[] default '{}',
  p_require_ack boolean default false, p_class_ids uuid[] default '{}'
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_inst uuid := public.auth_institution(); v_id uuid; v_users uuid[]; v_year uuid := public.current_year_id();
begin
  if v_inst is null or not (public.is_president() or public.has_perm('manage_announcements')) then
    raise exception 'Nu ai dreptul să publici anunțuri.'; end if;
  if coalesce(trim(p_title), '') = '' or coalesce(trim(p_content), '') = '' then
    raise exception 'Titlul și conținutul sunt obligatorii.'; end if;
  if p_audience not in ('toti','conducere','selectie') then raise exception 'Public invalid.'; end if;

  insert into public.announcements (institution_id, title, content, author_id, audience, pinned, require_ack)
  values (v_inst, trim(p_title), trim(p_content), auth.uid(), p_audience, coalesce(p_pinned, false), coalesce(p_require_ack, false))
  returning id into v_id;

  if p_audience = 'selectie' then
    insert into public.announcement_recipients (announcement_id, profile_id)
    select v_id, id from public.profiles where id = any (coalesce(p_recipients, '{}')) and institution_id = v_inst
    on conflict do nothing;
    -- reprezentanții activi ai claselor alese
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

  perform public.notify_users(v_inst, v_users, 'announcement', 'Anunț: ' || trim(p_title),
    case when coalesce(p_require_ack, false) then 'Se cere confirmare de citire. ' else '' end || left(trim(p_content), 140), '/anunturi');
  return v_id;
end $$;
grant execute on function public.publish_announcement(text, text, text, boolean, uuid[], boolean, uuid[]) to authenticated;
revoke execute on function public.publish_announcement(text, text, text, boolean, uuid[], boolean, uuid[]) from public, anon;

create or replace function public.ack_announcement(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a public.announcements;
begin
  select * into a from public.announcements where id = p_id;
  if not found or a.institution_id is distinct from public.auth_institution() then raise exception 'Anunț inexistent.'; end if;
  if not (auth.uid() = any (public.announcement_audience(p_id))) then raise exception 'Anunțul nu îți este adresat.'; end if;
  insert into public.announcement_acks (announcement_id, user_id) values (p_id, auth.uid()) on conflict do nothing;
end $$;

-- cine a confirmat / cine nu (doar autor și cei cu drept de anunțuri)
create or replace function public.announcement_ack_status(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a public.announcements;
begin
  select * into a from public.announcements where id = p_id;
  if not found or a.institution_id is distinct from public.auth_institution() then return null; end if;
  if not (a.author_id = auth.uid() or public.is_president() or public.has_perm('manage_announcements')) then return null; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name,
            'cls', (select c.name from public.representatives r join public.classes c on c.id = r.class_id
                     where r.profile_id = p.id and r.status = 'active' and r.school_year_id = public.current_year_id() limit 1),
            'at', k.acked_at) order by (k.acked_at is null), p.full_name), '[]'::jsonb)
          from unnest(public.announcement_audience(p_id)) u
          join public.profiles p on p.id = u
          left join public.announcement_acks k on k.announcement_id = p_id and k.user_id = p.id);
end $$;

create or replace function public.remind_announcement(p_id uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare a public.announcements; v_users uuid[];
begin
  select * into a from public.announcements where id = p_id;
  if not found or a.institution_id is distinct from public.auth_institution() then raise exception 'Anunț inexistent.'; end if;
  if not (a.author_id = auth.uid() or public.is_president() or public.has_perm('manage_announcements')) then raise exception 'Nu ai dreptul să trimiți reamintiri.'; end if;
  if not a.require_ack then raise exception 'Acest anunț nu cere confirmare de citire.'; end if;
  if a.last_reminded_at is not null and a.last_reminded_at > now() - interval '1 hour' then
    raise exception 'Ai trimis deja o reamintire în ultima oră.'; end if;
  v_users := array(select u from unnest(public.announcement_audience(p_id)) u
                    where not exists (select 1 from public.announcement_acks k where k.announcement_id = p_id and k.user_id = u));
  perform public.notify_users(a.institution_id, v_users, 'announcement_reminder', 'Reamintire: ' || a.title,
    'Te rugăm să confirmi că ai citit anunțul.', '/anunturi');
  update public.announcements set last_reminded_at = now() where id = p_id;
  return coalesce(array_length(v_users, 1), 0);
end $$;
grant execute on function public.ack_announcement(uuid), public.announcement_ack_status(uuid), public.remind_announcement(uuid) to authenticated;
revoke execute on function public.ack_announcement(uuid), public.announcement_ack_status(uuid), public.remind_announcement(uuid) from public, anon;

do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['comments','polls','poll_answers','announcement_acks'] loop
      begin execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then null; end;
    end loop;
  end if;
end $$;
