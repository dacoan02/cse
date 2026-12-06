"use client";
import { useState } from "react";
import { Check, X } from "lucide-react";
import { ActionButton } from "@/components/confirm-action";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Button, Field, Input } from "@/components/ui";
import { ATTENDANCE_LABEL } from "@/lib/labels";
import { ATTENDANCE_TONE } from "@/lib/tones";
import type { ClientActionResult } from "@/components/action-form";

export function MyAttendance({ status, delegate, note, locked, respond }: {
  status: string; delegate?: string | null; note?: string | null; locked: boolean;
  respond: (status: "present" | "absent", delegate: string, note: string) => Promise<ClientActionResult>;
}) {
  const initial = status === "absent" ? "absent" : status === "present" || status === "present_by_organizer" ? "present" : null;
  const [choice, setChoice] = useState<"present" | "absent" | null>(initial);
  const [editing, setEditing] = useState(initial === null);
  const absent = choice === "absent";
  return (
    <div className="space-y-3">
      <p className="text-sm">Răspunsul tău: <Badge tone={ATTENDANCE_TONE[status]}>{ATTENDANCE_LABEL[status]}</Badge></p>
      {delegate && <p className="text-sm">{status === "absent" ? "Te înlocuiește" : "Vine împreună cu delegatul"}: <span className="font-medium">{delegate}</span></p>}
      {note && <p className="text-sm text-muted">Notă: {note}</p>}
      {locked && <p className="text-sm text-muted">Răspunsul nu mai poate fi modificat pentru această ședință.</p>}
      {!locked && (
        <>
          <div className="flex flex-col gap-2 sm:flex-row" role="group" aria-label="Alege răspunsul">
            <Button type="button" variant={choice === "present" ? "success" : "secondary"} className="flex-1 py-3 text-base" aria-pressed={choice === "present"} onClick={() => { setChoice("present"); setEditing(true); }}><Check className="h-5 w-5" aria-hidden />VIN LA ȘEDINȚĂ</Button>
            <Button type="button" variant={absent ? "danger" : "secondary"} className="flex-1 py-3 text-base" aria-pressed={absent} onClick={() => { setChoice("absent"); setEditing(true); }}><X className="h-5 w-5" aria-hidden />NU POT VENI</Button>
          </div>
          {choice && editing && (
            <ActionForm className="space-y-3 rounded-2xl border border-ink/10 p-4" successMessage="Răspunsul a fost salvat."
              action={async (fd) => respond(choice, String(fd.get("delegate") ?? ""), String(fd.get("note") ?? ""))} onSuccess={() => setEditing(false)}>
              <Field label={absent ? "Trimiți un delegat în locul tău? (opțional)" : "Vii cu un delegat? (opțional)"} htmlFor="att-delegate"
                hint={absent ? "Scrie numele elevului care te înlocuiește la ședință. Lasă gol dacă nu trimiți pe nimeni." : "Scrie numele elevului care te însoțește. Lasă gol dacă vii singur."}>
                <Input id="att-delegate" name="delegate" defaultValue={delegate ?? ""} maxLength={100} placeholder="Nume și prenume delegat" autoComplete="off" />
              </Field>
              <Field label={absent ? "Motiv (opțional)" : "Notă (opțional)"} htmlFor="att-note">
                <Input id="att-note" name="note" defaultValue={note ?? ""} maxLength={300} autoComplete="off" />
              </Field>
              <p className="text-xs text-muted">Delegatul este consemnat în evidența ședinței. Nu se numără la cvorum și nu votează în locul reprezentantului.</p>
              <SubmitButton variant={absent ? "danger" : "success"}>{absent ? "Anunț absența" : "Confirmă prezența"}</SubmitButton>
            </ActionForm>
          )}
        </>
      )}
    </div>
  );
}

export function CorrectAttendance({ present, absent, reset }: { present: () => Promise<ClientActionResult>; absent: () => Promise<ClientActionResult>; reset: () => Promise<ClientActionResult> }) {
  return (
    <div className="flex gap-1">
      <ActionButton size="sm" variant="ghost" action={present}>Prezent</ActionButton>
      <ActionButton size="sm" variant="ghost" action={absent}>Absent</ActionButton>
      <ActionButton size="sm" variant="ghost" action={reset}>Resetează</ActionButton>
    </div>
  );
}
