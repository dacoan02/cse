-- =====================================================================
-- 017: Chat de grup. Grupuri implicite (Biroul executiv; Biroul executiv + Adunarea
--      Generală, fără director/consilier) și grupuri personalizate create de președinte.
--      Cel care trimite vede cine a citit mesajul.
-- =====================================================================
create table public.chat_groups (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 60),
  kind text not null check (kind in ('executiv','general','custom')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index chat_groups_system_idx on public.chat_groups (institution_id, kind) where kind in ('executiv','general');

create table public.chat_members (
  group_id uuid not null references public.chat_groups(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  primary key (group_id, profile_id)
);
create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.chat_groups(id) on delete cascade,
  institution_id uuid not null references public.institutions(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index chat_messages_group_idx on public.chat_messages (group_id, created_at desc);
create table public.chat_reads (
  group_id uuid not null references public.chat_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

-- membrii unui grup: cei implicite se calculează din roluri, deci persoanele noi intră automat
create or replace function public.chat_member_ids(p_group uuid) returns uuid[]
language plpgsql stable security definer set search_path = public as $$
declare g public.chat_groups;
begin
  select * into g from public.chat_groups where id = p_group;
  if not found then return '{}'; end if;
  if g.kind = 'executiv' then
    return array(select id from public.profiles where institution_id = g.institution_id and is_active
                  and (role in ('presedinte','secretar','vicepresedinte') or alt_role in ('secretar','vicepresedinte')));
  elsif g.kind = 'general' then
    return array(select id from public.profiles where institution_id = g.institution_id and is_active and role not in ('director','consilier'));
  end if;
  return array(select p.id from public.chat_members m join public.profiles p on p.id = m.profile_id and p.is_active
                where m.group_id = g.id and p.institution_id = g.institution_id);
end $$;
revoke execute on function public.chat_member_ids(uuid) from public, anon, authenticated;

create or replace function public.chat_member(p_group uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.chat_groups g join public.profiles p on p.id = auth.uid() and p.is_active and p.institution_id = g.institution_id
     where g.id = p_group and (
       (g.kind = 'executiv' and (p.role in ('presedinte','secretar','vicepresedinte') or p.alt_role in ('secretar','vicepresedinte')))
       or (g.kind = 'general' and p.role not in ('director','consilier'))
       or (g.kind = 'custom' and exists (select 1 from public.chat_members m where m.group_id = g.id and m.profile_id = p.id))))
$$;
grant execute on function public.chat_member(uuid) to authenticated;
revoke execute on function public.chat_member(uuid) from public, anon;

alter table public.chat_groups enable row level security;
alter table public.chat_members enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_reads enable row level security;
create policy chat_groups_select on public.chat_groups for select to authenticated
  using (public.chat_member(id) or (public.is_president() and institution_id = public.auth_institution()));
create policy chat_members_select on public.chat_members for select to authenticated
  using (public.chat_member(group_id) or public.is_president());
create policy chat_messages_select on public.chat_messages for select to authenticated using (public.chat_member(group_id));
create policy chat_reads_select on public.chat_reads for select to authenticated using (user_id = auth.uid());
revoke all on public.chat_groups, public.chat_members, public.chat_messages, public.chat_reads from anon;
revoke insert, update, delete on public.chat_groups, public.chat_members, public.chat_messages, public.chat_reads from authenticated;

-- grupurile implicite, pentru fiecare instituție (existentă sau nouă)
create or replace function public.ensure_chat_groups() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.chat_groups (institution_id, name, kind) values (new.id, 'Biroul executiv', 'executiv'), (new.id, 'Biroul executiv + Adunarea Generală', 'general')
  on conflict do nothing;
  return new;
end $$;
create trigger institutions_chat_groups after insert on public.institutions for each row execute function public.ensure_chat_groups();
insert into public.chat_groups (institution_id, name, kind)
select i.id, 'Biroul executiv', 'executiv' from public.institutions i on conflict do nothing;
insert into public.chat_groups (institution_id, name, kind)
select i.id, 'Biroul executiv + Adunarea Generală', 'general' from public.institutions i on conflict do nothing;

-- grupuri personalizate (doar președintele)
create or replace function public.create_chat_group(p_name text, p_members uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_inst uuid := public.auth_institution(); v_id uuid;
begin
  if v_inst is null or not public.is_president() then raise exception 'Doar președintele poate crea grupuri.'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Denumirea grupului este prea scurtă.'; end if;
  insert into public.chat_groups (institution_id, name, kind, created_by) values (v_inst, trim(p_name), 'custom', auth.uid()) returning id into v_id;
  insert into public.chat_members (group_id, profile_id)
  select v_id, id from public.profiles where institution_id = v_inst and is_active and (id = any (coalesce(p_members, '{}')) or id = auth.uid());
  return v_id;
end $$;
create or replace function public.update_chat_group(p_id uuid, p_name text, p_members uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare g public.chat_groups;
begin
  select * into g from public.chat_groups where id = p_id;
  if not found or g.institution_id is distinct from public.auth_institution() or not public.is_president() then raise exception 'Nu ai dreptul să modifici acest grup.'; end if;
  if g.kind <> 'custom' then raise exception 'Grupurile implicite nu se pot modifica.'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Denumirea grupului este prea scurtă.'; end if;
  update public.chat_groups set name = trim(p_name) where id = p_id;
  delete from public.chat_members where group_id = p_id;
  insert into public.chat_members (group_id, profile_id)
  select p_id, id from public.profiles where institution_id = g.institution_id and is_active and (id = any (coalesce(p_members, '{}')) or id = auth.uid());
end $$;
create or replace function public.delete_chat_group(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g public.chat_groups;
begin
  select * into g from public.chat_groups where id = p_id;
  if not found or g.institution_id is distinct from public.auth_institution() or not public.is_president() then raise exception 'Nu ai dreptul să ștergi acest grup.'; end if;
  if g.kind <> 'custom' then raise exception 'Grupurile implicite nu se pot șterge.'; end if;
  delete from public.chat_groups where id = p_id;
end $$;

-- trimiterea unui mesaj; notifică membrii, dar câte o singură dată cât timp nu au deschis grupul
create or replace function public.send_chat_message(p_group uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare g public.chat_groups; v_id uuid; v_name text; v_users uuid[]; v_body text := trim(coalesce(p_body, ''));
begin
  if not public.chat_member(p_group) then raise exception 'Nu faci parte din acest grup.'; end if;
  if v_body = '' then raise exception 'Scrie un mesaj.'; end if;
  if char_length(v_body) > 2000 then raise exception 'Mesajul poate avea cel mult 2000 de caractere.'; end if;
  select * into g from public.chat_groups where id = p_group;
  insert into public.chat_messages (group_id, institution_id, author_id, body) values (p_group, g.institution_id, auth.uid(), v_body) returning id into v_id;
  insert into public.chat_reads (group_id, user_id, read_at) values (p_group, auth.uid(), now())
  on conflict (group_id, user_id) do update set read_at = now();
  select full_name into v_name from public.profiles where id = auth.uid();
  v_users := array(select u from unnest(public.chat_member_ids(p_group)) u
                    where u <> auth.uid() and not exists (select 1 from public.notifications n
                      where n.user_id = u and n.type = 'chat' and n.link = '/chat/' || p_group::text and not n.is_read));
  perform public.notify_users(g.institution_id, v_users, 'chat', 'Mesaj nou: ' || g.name, v_name || ': ' || left(v_body, 100), '/chat/' || p_group::text);
  return v_id;
end $$;

create or replace function public.delete_chat_message(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.chat_messages;
begin
  select * into m from public.chat_messages where id = p_id;
  if not found or not public.chat_member(m.group_id) then raise exception 'Mesaj inexistent.'; end if;
  if not (m.author_id = auth.uid() or public.is_president()) then raise exception 'Poți șterge doar mesajele tale.'; end if;
  delete from public.chat_messages where id = p_id;
end $$;

create or replace function public.mark_chat_read(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.chat_member(p_group) then return; end if;
  insert into public.chat_reads (group_id, user_id, read_at) values (p_group, auth.uid(), now())
  on conflict (group_id, user_id) do update set read_at = now();
  update public.notifications set is_read = true where user_id = auth.uid() and type = 'chat' and link = '/chat/' || p_group::text and not is_read;
end $$;

-- lista grupurilor mele, cu ultimul mesaj și numărul de mesaje necitite
create or replace function public.chat_overview() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'last_at' desc nulls last), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', g.id, 'name', g.name, 'kind', g.kind, 'is_member', public.chat_member(g.id),
      'members', array_length(public.chat_member_ids(g.id), 1),
      'last_body', lm.body, 'last_at', lm.created_at, 'last_author', (select full_name from public.profiles where id = lm.author_id),
      'unread', case when public.chat_member(g.id) then (select count(*) from public.chat_messages m
                  where m.group_id = g.id and m.author_id is distinct from auth.uid()
                    and m.created_at > coalesce((select read_at from public.chat_reads r where r.group_id = g.id and r.user_id = auth.uid()), '-infinity')) else 0 end) as x
    from public.chat_groups g
    left join lateral (select body, created_at, author_id from public.chat_messages where group_id = g.id order by created_at desc limit 1) lm on true
    where g.institution_id = public.auth_institution()
      and (public.chat_member(g.id) or public.is_president())
  ) s
$$;

create or replace function public.chat_group_members(p_group uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.chat_member(p_group) or public.is_president() then
    (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'role', p.role) order by p.full_name), '[]'::jsonb)
       from public.profiles p where p.id = any (public.chat_member_ids(p_group)))
  else '[]'::jsonb end
$$;

-- cine a citit mesajele mele din grup (vede doar autorul)
create or replace function public.chat_receipts(p_group uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_total int; v_seen jsonb;
begin
  if not public.chat_member(p_group) then return null; end if;
  v_total := coalesce(array_length(array_remove(public.chat_member_ids(p_group), auth.uid()), 1), 0);
  select coalesce(jsonb_object_agg(m.id, (
      select coalesce(jsonb_agg(jsonb_build_object('name', p.full_name, 'at', r.read_at) order by r.read_at), '[]'::jsonb)
        from public.chat_reads r join public.profiles p on p.id = r.user_id
       where r.group_id = m.group_id and r.user_id <> auth.uid() and r.read_at >= m.created_at
         and r.user_id = any (public.chat_member_ids(m.group_id)))), '{}'::jsonb)
    into v_seen
    from (select id, group_id, created_at from public.chat_messages where group_id = p_group and author_id = auth.uid() order by created_at desc limit 100) m;
  return jsonb_build_object('total', v_total, 'seen', v_seen);
end $$;

grant execute on function public.create_chat_group(text, uuid[]), public.update_chat_group(uuid, text, uuid[]), public.delete_chat_group(uuid),
  public.send_chat_message(uuid, text), public.delete_chat_message(uuid), public.mark_chat_read(uuid),
  public.chat_overview(), public.chat_group_members(uuid), public.chat_receipts(uuid) to authenticated;
revoke execute on function public.create_chat_group(text, uuid[]), public.update_chat_group(uuid, text, uuid[]), public.delete_chat_group(uuid),
  public.send_chat_message(uuid, text), public.delete_chat_message(uuid), public.mark_chat_read(uuid),
  public.chat_overview(), public.chat_group_members(uuid), public.chat_receipts(uuid) from public, anon;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin execute 'alter publication supabase_realtime add table public.chat_messages';
    exception when duplicate_object then null; end;
  end if;
end $$;
