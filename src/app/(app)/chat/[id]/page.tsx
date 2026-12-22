import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MessageCircle, ShieldCheck, Users } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getMembers, nameMap } from "@/lib/data";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { ChatComposer, ChatLive, ChatMessage, EditGroupButton } from "@/components/chat-controls";
import { ROLE_LABEL } from "@/lib/labels";

export const metadata = { title: "Chat" };
interface Msg { id: string; author_id: string | null; body: string; created_at: string }
interface Receipts { total: number; seen: Record<string, { name: string; at: string }[]> }
const TZ = "Europe/Bucharest";
const hhmm = (v: string) => new Date(v).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const dayKey = (v: string) => new Date(v).toLocaleDateString("ro-RO", { timeZone: TZ });
const dayLabel = (v: string) => {
  const now = new Date(); const d = dayKey(v);
  if (d === dayKey(now.toISOString())) return "Azi";
  if (d === dayKey(new Date(now.getTime() - 86400000).toISOString())) return "Ieri";
  return new Date(v).toLocaleDateString("ro-RO", { weekday: "long", day: "numeric", month: "long", timeZone: TZ });
};

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const supabase = await createClient();
  const { data: group } = await supabase.from("chat_groups").select("id,name,kind").eq("id", id).maybeSingle();
  if (!group) notFound();
  const editable = group.kind === "custom" && s.isPresident;
  const [{ data: msgs }, { data: rec }, { data: mem }, { data: sel }, all] = await Promise.all([
    supabase.from("chat_messages").select("id,author_id,body,created_at").eq("group_id", id).order("created_at", { ascending: false }).limit(200),
    supabase.rpc("chat_receipts", { p_group: id }),
    supabase.rpc("chat_group_members", { p_group: id }),
    editable ? supabase.from("chat_members").select("profile_id").eq("group_id", id) : Promise.resolve({ data: [] }),
    editable ? getMembers(supabase) : Promise.resolve([]),
  ]);
  const messages = ((msgs ?? []) as Msg[]).reverse();
  const members = (Array.isArray(mem) ? mem : []) as { id: string; name: string; role: string }[];
  const isMember = members.some((m) => m.id === s.userId);
  const receipts = (rec ?? null) as Receipts | null;
  const names = nameMap(members.map((m) => ({ id: m.id, full_name: m.name })));
  const people = (all as { id: string; full_name: string; role: string }[]).filter((m) => m.id !== s.userId).map((m) => ({ id: m.id, name: m.full_name, role: ROLE_LABEL[m.role] }));
  const lastId = messages.length ? messages[messages.length - 1].id : null;
  const Icon = group.kind === "executiv" ? ShieldCheck : group.kind === "general" ? Users : MessageCircle;
  let prevDay = ""; let prevAuthor: string | null = null;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <RealtimeRefresh tables={["chat_messages"]} filter={{ chat_messages: `group_id=eq.${id}` }} />
      {isMember && <ChatLive groupId={id} lastId={lastId} />}
      <header className="relative z-10 flex shrink-0 items-center gap-3 border-b border-line bg-[var(--glass-fill-a)] px-3 py-2.5">
        <Link href="/chat" className="rounded-full p-2 hover:bg-surface2 md:hidden" aria-label="Înapoi la conversații"><ArrowLeft className="h-5 w-5" /></Link>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand"><Icon className="h-5 w-5" aria-hidden /></span>
        <details className="group min-w-0 flex-1">
          <summary className="cursor-pointer list-none">
            <p className="truncate font-semibold leading-tight">{group.name}</p>
            <p className="truncate text-xs text-muted">{members.length} membri · apasă ca să-i vezi</p>
          </summary>
          <div className="absolute left-3 right-3 top-full mt-1 max-h-72 overflow-y-auto rounded-xl border border-line bg-[var(--glass-fill-a)] p-3 shadow-lg backdrop-blur sm:left-16 sm:right-auto sm:w-80">
            <ul className="space-y-1 text-sm">{members.map((m) => <li key={m.id} className="flex justify-between gap-3"><span>{m.name}</span><span className="text-xs text-muted">{ROLE_LABEL[m.role]}</span></li>)}</ul>
          </div>
        </details>
        {editable && <EditGroupButton id={id} name={group.name} people={people} selected={((sel ?? []) as { profile_id: string }[]).map((r) => r.profile_id)} />}
      </header>

      <div id="chat-scroll" className="min-h-0 flex-1 overflow-y-auto bg-[color-mix(in_srgb,var(--brand)_6%,transparent)] px-3 py-4 sm:px-5">
        {messages.length === 0 && <p className="mx-auto mt-10 w-fit rounded-full bg-[var(--glass-fill-a)] px-4 py-1.5 text-sm text-muted">Niciun mesaj încă. Scrie primul mesaj.</p>}
        <ul className="space-y-0.5">
          {messages.map((m) => {
            const mine = m.author_id === s.userId; const dk = dayKey(m.created_at);
            const newDay = dk !== prevDay; const first = newDay || prevAuthor !== m.author_id;
            prevDay = dk; prevAuthor = m.author_id;
            return (
              <li key={m.id}>
                {newDay && <p className="my-3 text-center"><span className="rounded-full bg-[var(--glass-fill-a)] px-3 py-1 text-xs font-medium capitalize text-muted shadow-sm">{dayLabel(m.created_at)}</span></p>}
                <ChatMessage id={m.id} mine={mine} first={first} body={m.body} time={hhmm(m.created_at)}
                  author={m.author_id ? names[m.author_id] ?? "Fost membru" : "Fost membru"} canDelete={mine || s.isPresident}
                  seen={mine ? receipts?.seen?.[m.id]?.map((r) => ({ name: r.name, time: hhmm(r.at) })) ?? [] : []} total={mine ? receipts?.total ?? 0 : 0} />
              </li>);
          })}
        </ul>
      </div>

      {isMember ? <ChatComposer groupId={id} /> : <p className="shrink-0 border-t border-line p-3 text-center text-sm text-muted">Nu ești membru al acestui grup, deci nu poți citi sau scrie mesaje.</p>}
    </div>
  );
}
