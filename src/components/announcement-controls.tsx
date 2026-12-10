"use client";
import { useState } from "react";
import { Check, Copy, Pin, PinOff } from "lucide-react";
import { ModalForm } from "@/components/modal";
import { ActionButton, ConfirmAction } from "@/components/confirm-action";
import { Button, Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { ackAnnouncementAction, deleteAnnouncementAction, publishAnnouncementAction, remindAnnouncementAction, togglePinAction } from "@/app/actions/content";
import { ANNOUNCEMENT_KIND_LABEL, AUDIENCE_LABEL } from "@/lib/labels";

export function PublishAnnouncementButton({ members, classes = [] }: { members: { id: string; name: string; role: string }[]; classes?: { id: string; name: string }[] }) {
  const [aud, setAud] = useState("toti");
  const [kind, setKind] = useState("informare");
  const forward = kind === "de_transmis";
  return (
    <ModalForm wide trigger="Publică un anunț" title="Anunț nou" description="Destinatarii primesc o notificare în aplicație." action={publishAnnouncementAction} submitLabel="Publică și notifică">
      <Field label="Tipul anunțului" htmlFor="an-k"><Select id="an-k" name="kind" value={kind} onChange={(e) => { setKind(e.target.value); if (e.target.value === "de_transmis" && aud === "conducere") setAud("toti"); }}>{Object.entries(ANNOUNCEMENT_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
      <Field label="Titlu" htmlFor="an-t" required><Input id="an-t" name="title" required maxLength={160} /></Field>
      <Field label="Conținut" htmlFor="an-c" required><Textarea id="an-c" name="content" rows={5} required /></Field>
      {forward && <Field label="Mesajul de copiat de către reprezentanți" htmlFor="an-s" hint="Textul exact pe care îl trimit în grupul clasei. Dacă lași gol, se copiază conținutul anunțului."><Textarea id="an-s" name="share_text" rows={5} /></Field>}
      <Field label="Destinatari" htmlFor="an-a"><Select id="an-a" name="audience" value={aud} onChange={(e) => setAud(e.target.value)}>{Object.entries(AUDIENCE_LABEL).filter(([k]) => !(forward && k === "conducere")).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
      {aud === "selectie" && <>
        {classes.length > 0 && <Field label="Clase întregi" hint="Reprezentanții activi ai claselor bifate primesc mesajul."><div className="grid max-h-32 grid-cols-3 gap-1.5 overflow-y-auto rounded-lg border border-line p-3 sm:grid-cols-6">
          {classes.map((c) => <Checkbox key={c.id} name="class_ids" value={c.id} label={c.name} />)}</div></Field>}
        <Field label="Persoane (opțional)"><div className="grid max-h-48 gap-1.5 overflow-y-auto rounded-lg border border-line p-3 sm:grid-cols-2">
          {members.map((m) => <Checkbox key={m.id} name="recipients" value={m.id} label={<>{m.name} <span className="text-muted">· {m.role}</span></>} />)}</div></Field></>}
      <Field label="Fișiere atașate (opțional)" htmlFor="an-f"><Input id="an-f" name="files" type="file" multiple /></Field>
      {forward ? <p className="rounded-lg border border-line bg-surface2 px-3 py-2 text-xs text-muted">Fiecare reprezentant va bifa „Am transmis clasei”, iar tu vezi cine a transmis și poți renotifica pe cei rămași, de câte ori e nevoie.</p>
        : <Checkbox name="require_ack" label="Cere confirmare de citire (vezi cine a citit și poți reaminti celorlalți)" />}
      <Checkbox name="pinned" label="Fixează anunțul în partea de sus a paginii" />
    </ModalForm>
  );
}
export function AnnouncementActions({ id, pinned }: { id: string; pinned: boolean }) {
  return (
    <div className="flex gap-1">
      <ActionButton size="sm" variant="ghost" action={() => togglePinAction(id, !pinned)}>{pinned ? <><PinOff className="h-4 w-4" aria-hidden />Defixează</> : <><Pin className="h-4 w-4" aria-hidden />Fixează</>}</ActionButton>
      <ConfirmAction size="sm" triggerVariant="ghost" action={deleteAnnouncementAction.bind(null, id)} title="Șterge anunțul" description="Anunțul va dispărea pentru toți destinatarii." confirmLabel="Șterge">Șterge</ConfirmAction>
    </div>
  );
}

export function AckButton({ id, forward = false }: { id: string; forward?: boolean }) {
  return <ActionButton size="sm" variant="primary" action={() => ackAnnouncementAction(id)}>{forward ? "Am transmis mesajul clasei" : "Confirm că am citit"}</ActionButton>;
}
export function CopyMessage({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); }
    catch { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); }
    setDone(true); setTimeout(() => setDone(false), 2500);
  }
  return (
    <div className="mt-3 rounded-xl border border-brand/30 bg-surface2 p-3">
      <p className="mb-1 text-xs font-medium text-muted">Mesaj de transmis elevilor din clasă</p>
      <p className="whitespace-pre-line text-sm">{text}</p>
      <div className="mt-2"><Button type="button" size="sm" variant="secondary" onClick={copy}>{done ? <><Check className="h-4 w-4" aria-hidden />Copiat</> : <><Copy className="h-4 w-4" aria-hidden />Copiază mesajul</>}</Button></div>
    </div>
  );
}
export interface AckRow { id: string; name: string; cls: string | null; at: string | null }
export function AckStatus({ id, rows, forward = false, reminders = 0 }: { id: string; rows: AckRow[]; forward?: boolean; reminders?: number }) {
  const done = rows.filter((r) => r.at).length; const pending = rows.length - done;
  return (
    <details className="mt-3 rounded-xl border border-line text-sm">
      <summary className="cursor-pointer px-3 py-2 font-medium">{forward ? "Au transmis clasei" : "Confirmări de citire"}: {done} din {rows.length}</summary>
      <div className="space-y-2 border-t border-line p-3">
        <ul className="grid max-h-56 gap-1 overflow-y-auto sm:grid-cols-2">
          {rows.map((r) => <li key={r.id} className="flex items-center justify-between gap-2"><span>{r.name}{r.cls && <span className="text-muted"> · {r.cls}</span>}</span><span className={r.at ? "text-ok" : "text-muted"}>{r.at ? (forward ? "✓ transmis" : "✓ citit") : "nu încă"}</span></li>)}
        </ul>
        {pending > 0 && <ActionButton size="sm" variant="secondary" action={() => remindAnnouncementAction(id)}>{forward ? "Renotifică" : "Reamintește"} cei {pending} {forward ? "care nu au transmis" : "care nu au confirmat"}</ActionButton>}
        {reminders > 0 && <p className="text-xs text-muted">Reamintiri trimise până acum: {reminders}</p>}
      </div>
    </details>
  );
}
