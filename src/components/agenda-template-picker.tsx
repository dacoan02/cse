"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Select } from "@/components/ui";
import { deleteAgendaTemplateAction } from "@/app/actions/meetings";
import { useToast } from "@/components/toast";

export interface AgendaTemplate { id: string; name: string; items: string }

/** Alege un șablon (completează textarea-ul cu id-ul dat) și, opțional, salvează ordinea de zi curentă ca șablon nou. */
export function AgendaTemplatePicker({ templates, targetId }: { templates: AgendaTemplate[]; targetId: string }) {
  const [sel, setSel] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter(); const toast = useToast();
  const apply = (id: string) => {
    setSel(id);
    const t = templates.find((x) => x.id === id);
    const el = document.getElementById(targetId) as HTMLTextAreaElement | null;
    if (t && el) { el.value = t.items; el.dispatchEvent(new Event("input", { bubbles: true })); }
  };
  return (
    <div className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-2">
      {templates.length > 0 && <div>
        <label className="mb-1 block text-xs font-medium text-muted" htmlFor="tpl">Folosește un șablon</label>
        <div className="flex gap-2">
          <Select id="tpl" value={sel} onChange={(e) => apply(e.target.value)}><option value="">— alege un șablon —</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
          {sel && <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await deleteAgendaTemplateAction(sel); if (r.ok) { toast.success(r.message ?? "Șters."); setSel(""); router.refresh(); } else toast.error(r.error); })}>Șterge</Button>}
        </div>
      </div>}
      <div className={templates.length ? "" : "sm:col-span-2"}>
        <label className="mb-1 block text-xs font-medium text-muted" htmlFor="tpl-name">Salvează ordinea de zi ca șablon (opțional)</label>
        <Input id="tpl-name" name="template_name" maxLength={80} placeholder="Ex.: Ședința lunară" />
      </div>
    </div>
  );
}
