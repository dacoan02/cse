"use client";
import { ConfirmAction } from "@/components/confirm-action";
import { ModalForm } from "@/components/modal";
import { Field, Select, Textarea } from "@/components/ui";
import type { ClientActionResult } from "@/components/action-form";

type FAct = (fd: FormData) => Promise<ClientActionResult>;
type Act = () => Promise<ClientActionResult>;

export function AddResolutionButton({ action, votes }: { action: FAct; votes: { id: string; title: string }[] }) {
  return (
    <ModalForm trigger="Adaugă hotărâre" triggerVariant="secondary" triggerSize="sm" title="Consemnează o hotărâre" description="Hotărârea primește automat următorul număr din anul școlar." action={action} submitLabel="Consemnează">
      <Field label="Textul hotărârii" htmlFor="r-t" required><Textarea id="r-t" name="text" rows={4} required placeholder="Ex.: Se aprobă organizarea activității „Ziua porților deschise” în data de…" /></Field>
      {votes.length > 0 && <Field label="Legată de un vot (opțional)" htmlFor="r-v"><Select id="r-v" name="vote_id" defaultValue=""><option value="">— fără vot asociat —</option>{votes.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}</Select></Field>}
    </ModalForm>
  );
}
export function EditResolutionButton({ action, text }: { action: FAct; text: string }) {
  return (
    <ModalForm trigger="Editează" triggerVariant="ghost" triggerSize="sm" title="Modifică hotărârea" action={action} submitLabel="Salvează">
      <Field label="Textul hotărârii" htmlFor="re-t" required><Textarea id="re-t" name="text" rows={4} required defaultValue={text} /></Field>
    </ModalForm>
  );
}
export function DeleteResolutionButton({ action, number }: { action: Act; number: number }) {
  return <ConfirmAction size="sm" triggerVariant="ghost" action={action} title="Șterge hotărârea" description={`Hotărârea nr. ${number} va fi ștearsă. Se poate șterge doar ultima hotărâre din an.`} confirmLabel="Șterge">Șterge</ConfirmAction>;
}
export function MinutesEditor({ action, value }: { action: FAct; value: string }) {
  return (
    <ModalForm trigger="Redactează desfășurarea" triggerVariant="secondary" triggerSize="sm" wide title="Desfășurarea ședinței" description="Discuțiile, intervențiile și propunerile, așa cum vor apărea în procesul-verbal." action={action} submitLabel="Salvează">
      <Field label="Text" htmlFor="m-d"><Textarea id="m-d" name="discussions" rows={14} defaultValue={value} /></Field>
    </ModalForm>
  );
}
export function SignMinutesButton({ action, label }: { action: Act; label: string }) {
  return <ConfirmAction variant="primary" triggerVariant="primary" size="sm" action={action} title="Semnează procesul-verbal"
    description="Semnătura electronică înregistrează numele, data și ora, și leagă semnătura de conținutul exact al procesului-verbal (prezență, hotărâri, discuții). Dacă ceva se schimbă după semnare, semnăturile se reiau." confirmLabel="Semnez" successMessage="Semnat.">{label}</ConfirmAction>;
}
export function WithdrawSignatureButton({ action }: { action: Act }) {
  return <ConfirmAction size="sm" triggerVariant="ghost" variant="primary" action={action} title="Retrage semnătura" description="Procesul-verbal poate fi din nou modificat, iar semnătura va trebui reluată." confirmLabel="Retrage" successMessage="Semnătura a fost retrasă.">Retrage semnătura</ConfirmAction>;
}
