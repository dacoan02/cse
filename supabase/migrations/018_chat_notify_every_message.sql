-- 018: fiecare mesaj de chat notifică membrii (și push), ca în WhatsApp.
-- În lista de notificări rămâne o singură intrare per grup, cea mai recentă: cele necitite mai vechi sunt înlocuite.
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
  v_users := array(select u from unnest(public.chat_member_ids(p_group)) u where u <> auth.uid());
  delete from public.notifications where type = 'chat' and link = '/chat/' || p_group::text and not is_read and user_id = any (v_users);
  perform public.notify_users(g.institution_id, v_users, 'chat', 'Mesaj nou: ' || g.name, v_name || ': ' || left(v_body, 100), '/chat/' || p_group::text);
  return v_id;
end $$;
