"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { submitPublicFeedbackAction } from "@/app/actions/public";
import { FEEDBACK_KIND_LABEL } from "@/lib/labels";

export function PublicFeedbackForm({ classes, token }: { classes: { id: string; name: string }[]; token: string }) {
  return (
    <ActionForm action={submitPublicFeedbackAction} resetOnSuccess successMessage="Mulțumim! Sesizarea a fost trimisă.">
      <input type="hidden" name="token" value={token} />
      {/* câmp-capcană pentru boți: nu trebuie completat */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden"><label>Site<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      <Field label="Despre ce este vorba?" htmlFor="pk" required><Select id="pk" name="kind" defaultValue="problema">{Object.entries(FEEDBACK_KIND_LABEL).filter(([k]) => ["problema", "sesizare", "propunere", "alte_observatii"].includes(k)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
      <Field label="Clasa vizată (opțional)" htmlFor="pc"><Select id="pc" name="class_id" defaultValue=""><option value="">— nu vreau să precizez —</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
      <Field label="Titlu" htmlFor="pt" required><Input id="pt" name="title" required minLength={4} maxLength={160} /></Field>
      <Field label="Descriere" htmlFor="pd" required hint="Nu scrie date personale (nume complete, numere de telefon) dacă vrei să rămâi anonim."><Textarea id="pd" name="description" rows={6} required minLength={10} maxLength={3000} /></Field>
      <SubmitButton className="w-full" pendingLabel="Se trimite…">Trimite anonim</SubmitButton>
    </ActionForm>
  );
}
