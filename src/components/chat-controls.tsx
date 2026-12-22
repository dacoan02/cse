"use client";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { MessageCircle, Send, ShieldCheck, Users } from "lucide-react";
import { ModalForm } from "@/components/modal";
import { ConfirmAction } from "@/components/confirm-action";
import { Avatar, Badge, Checkbox, Field, Input } from "@/components/ui";
import { relativeTime } from "@/lib/format";
import { createChatGroupAction, deleteChatGroupAction, deleteChatMessageAction, markChatReadAction, sendChatMessageAction, updateChatGroupAction } from "@/app/actions/chat";

interface Person { id: string; name: string; role: string }

/** Cadrul chatului: listă de conversații + conversație (două panouri pe ecran lat, pe rând pe telefon). */
export function ChatFrame({ list, children }: { list: ReactNode; children: ReactNode }) {
  const inConversation = usePathname() !== "/chat";
  return (
    <div className="glass flex h-[calc(100dvh-7.5rem)] overflow-hidden rounded-2xl sm:h-[calc(100dvh-8.5rem)]">
      <aside className={`${inConversation ? "hidden md:flex" : "flex"} w-full shrink-0 flex-col border-line md:w-80 md:border-r`}>{list}</aside>
      <section className={`${inConversation ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col`}>{children}</section>
    </div>
  );
}

export interface GroupItem { id: string; name: string; kind: string; is_member: boolean; members: number | null; last_body: string | null; last_at: string | null; last_author: string | null; unread: number }
export function ChatListItem({ g }: { g: GroupItem }) {
  const active = usePathname() === `/chat/${g.id}`;
  const Icon = g.kind === "executiv" ? ShieldCheck : g.kind === "general" ? Users : MessageCircle;
  return (
    <Link href={`/chat/${g.id}`} className={`flex items-center gap-3 px-4 py-3 transition hover:bg-surface2 ${active ? "bg-brand/10" : ""}`}>
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand"><Icon className="h-6 w-6" aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className={`truncate ${g.unread > 0 ? "font-semibold" : "font-medium"}`}>{g.name}</p>
          {g.last_at && <span className={`shrink-0 text-[11px] ${g.unread > 0 ? "font-medium text-brand" : "text-muted"}`}>{relativeTime(g.last_at)}</span>}
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm text-muted">{g.last_body ? <>{g.last_author ? `${g.last_author.split(" ")[0]}: ` : ""}{g.last_body}</> : g.is_member ? "Niciun mesaj încă" : "Nu ești membru"}</p>
          {g.unread > 0 && <Badge tone="brand">{g.unread}</Badge>}
        </div>
      </div>
    </Link>
  );
}

/** Marchează grupul ca citit, derulează la ultimul mesaj și reîmprospătează periodic (confirmările de citire ale celorlalți nu ajung prin Realtime). */
export function ChatLive({ groupId, lastId }: { groupId: string; lastId: string | null }) {
  const router = useRouter();
  useEffect(() => {
    const el = document.getElementById("chat-scroll"); if (el) el.scrollTop = el.scrollHeight;
    void markChatReadAction(groupId).then(() => router.refresh());
  }, [groupId, lastId, router]);
  useEffect(() => {
    const tick = () => { if (document.visibilityState === "visible") { router.refresh(); void markChatReadAction(groupId); } };
    const t = setInterval(tick, 15000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); };
  }, [groupId, router]);
  return null;
}

function hue(name: string) { let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }

export function ChatMessage({ id, mine, first, body, time, author, canDelete, seen, total }: {
  id: string; mine: boolean; first: boolean; body: string; time: string; author: string; canDelete: boolean;
  seen: { name: string; time: string }[]; total: number;
}) {
  const [open, setOpen] = useState(false);
  const all = total > 0 && seen.length >= total;
  const ticks = <span className={all ? "text-sky-300" : "text-white/70"} aria-label={seen.length ? `Văzut de ${seen.length}` : "Trimis"}>{seen.length ? "✓✓" : "✓"}</span>;
  const hasPanel = mine || canDelete;
  return (
    <div className={`flex items-end gap-2 ${mine ? "justify-end" : ""} ${first ? "mt-2" : ""}`}>
      {!mine && (first ? <Avatar name={author} size={28} /> : <span className="w-7 shrink-0" />)}
      <div className={`flex max-w-[85%] flex-col sm:max-w-[65%] ${mine ? "items-end" : "items-start"}`}>
        <div role={hasPanel ? "button" : undefined} tabIndex={hasPanel ? 0 : undefined} onClick={() => hasPanel && setOpen((v) => !v)}
          onKeyDown={(e) => { if (hasPanel && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setOpen((v) => !v); } }}
          className={`whitespace-pre-wrap break-words px-3 py-1.5 text-[15px] leading-snug shadow-sm sm:text-sm ${hasPanel ? "cursor-pointer" : ""} ${
            mine ? `bg-brand text-white ${first ? "rounded-2xl rounded-br-md" : "rounded-2xl"}` : `border border-line bg-[var(--glass-fill-a)] text-ink ${first ? "rounded-2xl rounded-bl-md" : "rounded-2xl"}`}`}>
          {!mine && first && <span className="mb-0.5 block text-xs font-semibold" style={{ color: `hsl(${hue(author)} 55% 38%)` }}>{author}</span>}
          {body}
          <span className={`float-right ml-3 mt-1.5 flex items-center gap-1 text-[10px] ${mine ? "text-white/70" : "text-muted"}`}>{time}{mine && ticks}</span>
        </div>
        {open && hasPanel && (
          <div className="mt-1 w-56 rounded-xl border border-line bg-[var(--glass-fill-a)] p-2.5 text-xs shadow-md backdrop-blur">
            {mine && (<>
              <p className="mb-1 font-semibold">{seen.length ? `Văzut de ${seen.length} din ${total}` : `Încă nevăzut de nimeni (${total})`}</p>
              {seen.length > 0 && <ul className="mb-1 max-h-40 space-y-0.5 overflow-y-auto">{seen.map((r) => <li key={r.name + r.time} className="flex justify-between gap-3"><span className="truncate">{r.name}</span><span className="shrink-0 text-muted">{r.time}</span></li>)}</ul>}
              {total - seen.length > 0 && seen.length > 0 && <p className="text-muted">Încă nevăzut de {total - seen.length}.</p>}
            </>)}
            {canDelete && <div className="mt-1.5 border-t border-line pt-1.5"><ConfirmAction size="sm" triggerVariant="ghost" action={deleteChatMessageAction.bind(null, id)} title="Șterge mesajul" description="Mesajul va dispărea pentru toți membrii grupului." confirmLabel="Șterge">Șterge mesajul</ConfirmAction></div>}
          </div>)}
      </div>
    </div>
  );
}

export function ChatComposer({ groupId }: { groupId: string }) {
  const router = useRouter();
  const [text, setText] = useState(""); const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition(); const ref = useRef<HTMLTextAreaElement>(null);
  function grow() { const t = ref.current; if (t) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 128) + "px"; } }
  function send() {
    const body = text.trim(); if (!body || pending) return;
    start(async () => {
      const r = await sendChatMessageAction(groupId, body);
      if (r.ok) { setText(""); setErr(null); requestAnimationFrame(grow); router.refresh(); ref.current?.focus(); } else setErr(r.error);
    });
  }
  return (
    <div className="shrink-0 border-t border-line bg-[var(--glass-fill-a)] px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      {err && <p className="px-3 pb-1 text-xs text-bad" role="alert">{err}</p>}
      <div className="flex items-end gap-2">
        <textarea ref={ref} value={text} rows={1} maxLength={2000} aria-label="Mesaj" placeholder="Scrie un mesaj"
          onChange={(e) => { setText(e.target.value); grow(); }}
          className="max-h-32 min-h-[2.75rem] flex-1 resize-none rounded-3xl border border-line bg-white px-4 py-2.5 text-base text-slate-900 caret-slate-900 placeholder:text-slate-500 outline-none focus:border-brand sm:text-sm"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer: fine)").matches) { e.preventDefault(); send(); } }} />
        <button type="button" onClick={send} disabled={pending || !text.trim()} aria-label="Trimite mesajul"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-white transition disabled:opacity-40"><Send className="h-5 w-5" aria-hidden /></button>
      </div>
    </div>
  );
}

function MemberPicker({ people, selected }: { people: Person[]; selected: Set<string> }) {
  return (
    <Field label="Membri" hint="Tu faci parte din grup automat. Poți adăuga și director sau consilier educativ.">
      <div className="grid max-h-56 gap-1.5 overflow-y-auto rounded-lg border border-line p-3 sm:grid-cols-2">
        {people.map((m) => <Checkbox key={m.id} name="members" value={m.id} defaultChecked={selected.has(m.id)} label={<>{m.name} <span className="text-muted">· {m.role}</span></>} />)}
      </div>
    </Field>
  );
}
export function CreateGroupButton({ people }: { people: Person[] }) {
  return (
    <ModalForm wide trigger="Grup nou" title="Grup nou de chat" description="Membrii bifați văd mesajele grupului și pot scrie în el." action={createChatGroupAction} submitLabel="Creează grupul">
      <Field label="Denumirea grupului" htmlFor="cg-n" required><Input id="cg-n" name="name" required minLength={2} maxLength={60} /></Field>
      <MemberPicker people={people} selected={new Set()} />
    </ModalForm>
  );
}
export function EditGroupButton({ id, name, people, selected }: { id: string; name: string; people: Person[]; selected: string[] }) {
  return (
    <div className="flex gap-1">
      <ModalForm wide trigger="Membri și denumire" triggerVariant="secondary" triggerSize="sm" title="Modifică grupul" action={updateChatGroupAction.bind(null, id)} submitLabel="Salvează">
        <Field label="Denumirea grupului" htmlFor="eg-n" required><Input id="eg-n" name="name" defaultValue={name} required minLength={2} maxLength={60} /></Field>
        <MemberPicker people={people} selected={new Set(selected)} />
      </ModalForm>
      <ConfirmAction size="sm" triggerVariant="ghost" action={deleteChatGroupAction.bind(null, id)} title="Șterge grupul" description="Grupul și toate mesajele lui vor fi șterse definitiv." confirmLabel="Șterge grupul">Șterge</ConfirmAction>
    </div>
  );
}
