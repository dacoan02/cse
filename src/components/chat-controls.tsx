"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send, Trash2 } from "lucide-react";
import { ModalForm } from "@/components/modal";
import { ConfirmAction } from "@/components/confirm-action";
import { Button, Checkbox, Field, Input } from "@/components/ui";
import { createChatGroupAction, deleteChatGroupAction, deleteChatMessageAction, markChatReadAction, sendChatMessageAction, updateChatGroupAction } from "@/app/actions/chat";

interface Person { id: string; name: string; role: string }

/** Marchează grupul ca citit, derulează la ultimul mesaj și reîmprospătează periodic (confirmările de citire ale celorlalți nu ajung prin Realtime). */
export function ChatLive({ groupId, lastId }: { groupId: string; lastId: string | null }) {
  const router = useRouter();
  useEffect(() => { void markChatReadAction(groupId); window.scrollTo({ top: document.body.scrollHeight }); }, [groupId, lastId]);
  useEffect(() => {
    const tick = () => { if (document.visibilityState === "visible") { router.refresh(); void markChatReadAction(groupId); } };
    const t = setInterval(tick, 15000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); };
  }, [groupId, router]);
  return null;
}

export function ChatComposer({ groupId }: { groupId: string }) {
  const router = useRouter();
  const [text, setText] = useState(""); const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition(); const ref = useRef<HTMLTextAreaElement>(null);
  function send() {
    const body = text.trim(); if (!body || pending) return;
    start(async () => {
      const r = await sendChatMessageAction(groupId, body);
      if (r.ok) { setText(""); setErr(null); router.refresh(); ref.current?.focus(); } else setErr(r.error);
    });
  }
  return (
    <div className="sticky bottom-0 -mx-1 mt-4 rounded-2xl border border-line bg-white/90 p-2 backdrop-blur">
      {err && <p className="px-2 pb-1 text-xs text-bad" role="alert">{err}</p>}
      <div className="flex items-end gap-2">
        <textarea ref={ref} value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={2000} aria-label="Mesaj"
          placeholder="Scrie un mesaj…" className="max-h-40 min-h-[2.5rem] flex-1 resize-none rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-brand"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} />
        <Button type="button" onClick={send} disabled={pending || !text.trim()} aria-label="Trimite"><Send className="h-4 w-4" aria-hidden /></Button>
      </div>
      <p className="px-2 pt-1 text-[11px] text-muted">Enter trimite mesajul, Shift+Enter trece pe rând nou.</p>
    </div>
  );
}

export function DeleteMessageButton({ id }: { id: string }) {
  return <ConfirmAction size="sm" triggerVariant="ghost" action={deleteChatMessageAction.bind(null, id)} title="Șterge mesajul" description="Mesajul va dispărea pentru toți membrii grupului." confirmLabel="Șterge"><Trash2 className="h-3.5 w-3.5" aria-label="Șterge mesajul" /></ConfirmAction>;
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
