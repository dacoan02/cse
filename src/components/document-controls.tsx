"use client";
import { ModalForm } from "@/components/modal";
import { ConfirmAction } from "@/components/confirm-action";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { deleteDocumentAction, updateDocumentAction, uploadDocumentAction } from "@/app/actions/content";
import { DOC_CATEGORY_LABEL } from "@/lib/labels";

export function UploadDocumentButton({ meetings }: { meetings: { id: string; title: string }[] }) {
  return (
    <ModalForm trigger="Încarcă document" title="Încarcă un document" description="PDF, Word, Excel, PowerPoint, imagini sau text (max. 15 MB)." action={uploadDocumentAction} submitLabel="Încarcă">
      <Field label="Titlu (opțional)" htmlFor="d-t" hint="Dacă lipsește, se folosește numele fișierului."><Input id="d-t" name="title" /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Categoria" htmlFor="d-c"><Select id="d-c" name="category" defaultValue="altele">{Object.entries(DOC_CATEGORY_LABEL).filter(([k]) => k !== "atasament").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Cine îl poate vedea" htmlFor="d-v"><Select id="d-v" name="visibility" defaultValue="toti"><option value="toti">Întreaga Adunare Generală</option><option value="observatori">Conducerea, consilierul educativ și directorii</option><option value="conducere">Doar conducerea</option></Select></Field>
      </div>
      <Field label="Asociază unei ședințe (opțional)" htmlFor="d-m"><Select id="d-m" name="meeting_id" defaultValue=""><option value="">— nicio ședință —</option>{meetings.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</Select></Field>
      <Field label="Descriere" htmlFor="d-d"><Textarea id="d-d" name="description" rows={2} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="notify" className="h-4 w-4" /> Anunță destinatarii (notificare în aplicație și pe telefon)</label>
      <Field label="Fișiere" htmlFor="d-f" required><Input id="d-f" name="files" type="file" multiple required /></Field>
    </ModalForm>
  );
}
export function EditDocumentButton({ doc, meetings }: {
  doc: { id: string; title: string; description: string | null; category: string; visibility: string; meeting_id: string | null };
  meetings: { id: string; title: string }[];
}) {
  const v = doc.visibility === "conducere" || doc.visibility === "observatori" ? doc.visibility : "toti";
  return (
    <ModalForm trigger="Editează" triggerVariant="ghost" triggerSize="sm" title="Editează documentul" description="Poți schimba oricând titlul, categoria și cine are acces la document." action={updateDocumentAction.bind(null, doc.id)} submitLabel="Salvează">
      <Field label="Titlu" htmlFor={`e-t-${doc.id}`} required><Input id={`e-t-${doc.id}`} name="title" defaultValue={doc.title} required /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Categoria" htmlFor={`e-c-${doc.id}`}><Select id={`e-c-${doc.id}`} name="category" defaultValue={doc.category}>{Object.entries(DOC_CATEGORY_LABEL).filter(([k]) => k !== "atasament").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Cine îl poate vedea" htmlFor={`e-v-${doc.id}`}><Select id={`e-v-${doc.id}`} name="visibility" defaultValue={v}><option value="toti">Întreaga Adunare Generală</option><option value="observatori">Conducerea, consilierul educativ și directorii</option><option value="conducere">Doar conducerea</option></Select></Field>
      </div>
      <Field label="Asociat ședinței" htmlFor={`e-m-${doc.id}`}><Select id={`e-m-${doc.id}`} name="meeting_id" defaultValue={doc.meeting_id ?? ""}><option value="">— nicio ședință —</option>{meetings.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</Select></Field>
      <Field label="Descriere" htmlFor={`e-d-${doc.id}`}><Textarea id={`e-d-${doc.id}`} name="description" rows={2} defaultValue={doc.description ?? ""} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="notify" className="h-4 w-4" /> Anunță destinatarii noi (cei care nu aveau deja acces)</label>
    </ModalForm>
  );
}
export function DeleteDocumentButton({ id, title }: { id: string; title: string }) {
  return <ConfirmAction size="sm" triggerVariant="ghost" action={deleteDocumentAction.bind(null, id)} title="Șterge documentul" description={`„${title}” va fi șters definitiv din arhivă.`} confirmLabel="Șterge">Șterge</ConfirmAction>;
}
