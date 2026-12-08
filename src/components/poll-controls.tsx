"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmAction } from "@/components/confirm-action";
import { ModalForm } from "@/components/modal";
import { Checkbox, Field, Input, ProgressBar, Select, Textarea } from "@/components/ui";
import { answerPollAction, closePollAction, createPollAction, deletePollAction } from "@/app/actions/polls";

export function CreatePollButton() {
  return (
    <ModalForm trigger="Lansează un sondaj" title="Sondaj rapid" description="Neoficial, fără cvorum și fără valoare de hotărâre. Răspunsurile individuale nu sunt vizibile nimănui." action={createPollAction} submitLabel="Lansează și notifică">
      <Field label="Întrebarea" htmlFor="p-q" required><Input id="p-q" name="question" required maxLength={300} placeholder="Ex.: Ce zi vi se potrivește pentru ședința următoare?" /></Field>
      <Field label="Variante de răspuns" htmlFor="p-o" required hint="Câte o variantă pe rând (minimum 2)."><Textarea id="p-o" name="options" rows={5} required /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Cine poate răspunde" htmlFor="p-a"><Select id="p-a" name="audience" defaultValue="reprezentanti"><option value="reprezentanti">Reprezentanții</option><option value="toti">Reprezentanții și conducerea</option><option value="conducere">Doar conducerea</option></Select></Field>
        <Field label="Durata" htmlFor="p-h"><Select id="p-h" name="hours" defaultValue="24"><option value="1">1 oră</option><option value="6">6 ore</option><option value="24">24 de ore</option><option value="72">3 zile</option><option value="168">7 zile</option></Select></Field>
      </div>
      <Checkbox name="multiple" label="Se pot alege mai multe variante" />
    </ModalForm>
  );
}

export interface PollView {
  id: string; question: string; multiple: boolean; closesAt: string; canManage: boolean;
  results: { closed: boolean; mine: string[]; show: boolean; voters: number; eligible: number; options: { id: string; label: string; count?: number }[] };
}

export function PollCard({ poll }: { poll: PollView }) {
  const r = poll.results; const total = Math.max(r.options.reduce((a, o) => a + (o.count ?? 0), 0), 0);
  return (
    <div className="space-y-3 p-5">
      {!r.closed && <ActionForm action={answerPollAction.bind(null, poll.id)} successMessage="Răspunsul tău a fost înregistrat." className="space-y-2">
        {r.options.map((o) => (
          <label key={o.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm hover:bg-surface2">
            <input type={poll.multiple ? "checkbox" : "radio"} name="option" value={o.id} defaultChecked={r.mine.includes(o.id)} className="h-4 w-4" />
            <span className="flex-1">{o.label}</span>
            {r.show && <span className="tabular-nums text-xs text-muted">{o.count ?? 0}</span>}
          </label>))}
        <SubmitButton>{r.mine.length ? "Schimbă răspunsul" : "Trimite răspunsul"}</SubmitButton>
      </ActionForm>}
      {r.closed && <ul className="space-y-2">{r.options.map((o) => (
        <li key={o.id} className="text-sm"><div className="mb-1 flex justify-between"><span>{o.label}{r.mine.includes(o.id) && <span className="ml-1 text-xs text-muted">(alegerea ta)</span>}</span><span className="tabular-nums text-muted">{o.count ?? 0}{total > 0 ? ` · ${Math.round((100 * (o.count ?? 0)) / total)}%` : ""}</span></div>
          <ProgressBar value={total > 0 ? ((o.count ?? 0) / total) * 100 : 0} label={o.label} /></li>))}</ul>}
      {!r.closed && !r.show && <p className="text-xs text-muted">Rezultatele se văd după ce răspunzi.</p>}
      <p className="text-xs text-muted">{r.voters} din {r.eligible} au răspuns · {r.closed ? "încheiat" : `se încheie ${new Intl.DateTimeFormat("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" }).format(new Date(poll.closesAt))}`}</p>
      {poll.canManage && <div className="flex gap-1">
        {!r.closed && <ConfirmAction size="sm" triggerVariant="secondary" variant="primary" action={closePollAction.bind(null, poll.id)} title="Încheie sondajul" description="Nu se mai pot trimite răspunsuri, iar rezultatele devin vizibile tuturor." confirmLabel="Încheie">Încheie acum</ConfirmAction>}
        <ConfirmAction size="sm" triggerVariant="ghost" action={deletePollAction.bind(null, poll.id)} title="Șterge sondajul" description="Sondajul și răspunsurile lui se șterg definitiv." confirmLabel="Șterge">Șterge</ConfirmAction>
      </div>}
    </div>
  );
}
