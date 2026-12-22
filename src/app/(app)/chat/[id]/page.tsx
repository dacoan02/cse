import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getMembers, nameMap } from "@/lib/data";
import { Avatar, Card } from "@/components/ui";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { ChatComposer, ChatLive, DeleteMessageButton, EditGroupButton } from "@/components/chat-controls";
import { ROLE_LABEL } from "@/lib/labels";

export const metadata = { title: "Chat" };
interface Msg { id: string; author_id: string | null; body: string; created_at: string }
interface Receipts { total: number; seen: Record<string, { name: string; at: string }[]> }
const TZ = "Europe/Bucharest";
const hhmm = (v: string) => new Date(v).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const dayKey = (v: string) => new Date(v).toLocaleDateString("ro-RO", { timeZone: TZ });
const dayLabel = (v: string) => { const d = dayKey(v); const now = new Date(); const today = dayKey(now.toISOString()); const y = dayKey(new Date(now.getTime() - 86400000).toISOString());
  return d === today ? "Azi" : d === y ? "Ieri" : new Date(v).toLocaleDateString("ro-RO", { weekday: "long", day: "numeric", month: "long", timeZone: TZ }); };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const supabase = await createClient();
  const { data: group } = await supabase.from("chat_groups").select("id,name,kind").eq("id", id).maybeSingle();
  if (!group) notFound();
  const [{ data: msgs }, { data: rec }, { data: mem }, { data: sel }, all] = await Promise.all([
    supabase.from("chat_messages").select("id,author_id,body,created_at").eq("group_id", id).order("created_at", { ascending: false }).limit(200),
    supabase.rpc("chat_receipts", { p_group: id }),
    supabase.rpc("chat_group_members", { p_group: id }),
    group.kind === "custom" && s.isPresident ? supabase.from("chat_members").select("profile_id").eq("group_id", id) : Promise.resolve({ data: [] }),
    group.kind === "custom" && s.isPresident ? getMembers(supabase) : Promise.resolve([]),
  ]);
  const messages = ((msgs ?? []) as Msg[]).reverse();
  const members = (Array.isArray(mem) ? mem : []) as { id: string; name: string; role: string }[];
  const isMember = members.some((m) => m.id === s.userId);
  const receipts = (rec ?? null) as Receipts | null;
  const names = nameMap([...(all as { id: string; full_name: string }[]), ...members.map((m) => ({ id: m.id, full_name: m.name }))]);
  const people = (all as { id: string; full_name: string; role: string }[]).filter((m) => m.id !== s.userId).map((m) => ({ id: m.id, name: m.full_name, role: ROLE_LABEL[m.role] }));
  const lastId = messages.length ? messages[messages.length - 1].id : null;
  let prevDay = ""; let prevAuthor: string | null = null;
  return (
    <>
      <RealtimeRefresh tables={["chat_messages"]} filter={{ chat_messages: `group_id=eq.${id}` }} />
      {isMember && <ChatLive groupId={id} lastId={lastId} />}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/chat" className="rounded-lg border border-line p-2 hover:bg-surface2" aria-label="Înapoi la grupuri"><ArrowLeft className="h-4 w-4" /></Link>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold">{group.name}</h1>
            <details className="text-xs text-muted"><summary className="cursor-pointer">{members.length} membri</summary>
              <p className="mt-1 max-w-xl leading-relaxed">{members.map((m) => m.name).join(" · ")}</p></details>
          </div>
        </div>
        {group.kind === "custom" && s.isPresident && <EditGroupButton id={id} name={group.name} people={people} selected={((sel ?? []) as { profile_id: string }[]).map((r) => r.profile_id)} />}
      </div>
      <Card className="p-3 sm:p-4">
        {messages.length === 0 && <p className="py-10 text-center text-sm text-muted">Niciun mesaj încă. Scrie primul mesaj.</p>}
        <ul className="space-y-1">
          {messages.map((m) => {
            const mine = m.author_id === s.userId; const dk = dayKey(m.created_at); const newDay = dk !== prevDay; const sameAuthor = !newDay && prevAuthor === m.author_id;
            prevDay = dk; prevAuthor = m.author_id;
            const seen = mine ? receipts?.seen?.[m.id] ?? [] : [];
            return (
              <li key={m.id}>
                {newDay && <p className="my-3 text-center text-xs font-medium capitalize text-muted">{dayLabel(m.created_at)}</p>}
                <div className={`flex gap-2 ${mine ? "justify-end" : ""} ${sameAuthor ? "" : "mt-2"}`}>
                  {!mine && (sameAuthor ? <span className="w-8 shrink-0" /> : <Avatar name={m.author_id ? names[m.author_id] ?? "?" : "?"} size={32} />)}
                  <div className={`max-w-[85%] sm:max-w-[70%] ${mine ? "items-end text-right" : ""}`}>
                    {!mine && !sameAuthor && <p className="mb-0.5 text-xs font-medium text-ink">{m.author_id ? names[m.author_id] ?? "Fost membru" : "Fost membru"}</p>}
                    <div className={`group relative inline-block whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-left text-sm ${mine ? "bg-brand text-white" : "bg-surface2 text-ink"}`}>
                      {m.body}
                      <span className={`ml-2 inline-block align-bottom text-[10px] ${mine ? "text-white/70" : "text-muted"}`}>{hhmm(m.created_at)}</span>
                    </div>
                    {(mine || s.isPresident) && <span className="ml-1 opacity-60 hover:opacity-100"><DeleteMessageButton id={m.id} /></span>}
                    {mine && receipts && (
                      <details className="mt-0.5 text-[11px] text-muted">
                        <summary className="cursor-pointer list-none">{seen.length === 0 ? "Trimis" : `✓ Văzut de ${seen.length} din ${receipts.total}`}</summary>
                        {seen.length > 0 && <ul className="mt-1 inline-block rounded-lg border border-line bg-white p-2 text-left text-xs text-ink">
                          {seen.map((r) => <li key={r.name + r.at} className="flex justify-between gap-4"><span>{r.name}</span><span className="text-muted">{hhmm(r.at)}</span></li>)}</ul>}
                      </details>)}
                  </div>
                </div>
              </li>);
          })}
        </ul>
      </Card>
      {isMember ? <ChatComposer groupId={id} /> : <p className="mt-4 text-center text-sm text-muted">Nu ești membru al acestui grup, deci nu poți citi sau scrie mesaje.</p>}
    </>
  );
}
