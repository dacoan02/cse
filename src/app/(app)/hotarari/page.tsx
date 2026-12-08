import Link from "next/link";
import { ScrollText, Download } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button, Card, EmptyState, Input, PageHeader, Select, Table, Td, Th } from "@/components/ui";
import { formatDateShort } from "@/lib/format";

export const metadata = { title: "Registrul hotărârilor" };

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; an?: string }> }) {
  const sp = await searchParams;
  const s = await requireSession();
  const supabase = await createClient();
  const { data: years } = await supabase.from("school_years").select("id,label").order("starts_on", { ascending: false });
  const yearId = sp.an && (years ?? []).some((y: any) => y.id === sp.an) ? sp.an : s.year?.id ?? "";
  let q = supabase.from("resolutions").select("id,number,text,adopted_at,meeting_id,vote_id,meetings(title,starts_at)").eq("school_year_id", yearId).order("number", { ascending: false });
  if (sp.q) q = q.ilike("text", `%${sp.q.replace(/[%_]/g, "")}%`);
  const { data } = await q;
  const rows = (data ?? []) as any[];
  const label = (years ?? []).find((y: any) => y.id === yearId)?.label ?? s.year?.label ?? "";
  return (
    <>
      <PageHeader title="Registrul hotărârilor" description={`Hotărârile adoptate de ${s.institution.council_name}, numerotate în ordinea adoptării. An școlar ${label}.`}
        actions={<a href={`/api/hotarari?an=${yearId}`} className="inline-flex items-center gap-1 rounded-xl border border-line px-3 py-2 text-sm hover:bg-surface2"><Download className="h-4 w-4" aria-hidden />Descarcă (Excel)</a>} />
      <form className="mb-4 grid gap-3 sm:grid-cols-3" role="search">
        <Input name="q" placeholder="Caută în textul hotărârilor…" defaultValue={sp.q} aria-label="Caută" className="sm:col-span-2" />
        <div className="flex gap-2">
          <Select name="an" defaultValue={yearId} aria-label="An școlar">{(years ?? []).map((y: any) => <option key={y.id} value={y.id}>{y.label}</option>)}</Select>
          <Button type="submit" variant="secondary">Caută</Button>
        </div>
      </form>
      {rows.length === 0 ? <EmptyState icon={<ScrollText className="h-8 w-8" />} title="Nicio hotărâre" description="Hotărârile se consemnează din pagina fiecărei ședințe." /> : (
        <Card><Table>
          <thead><tr><Th>Nr.</Th><Th>Hotărârea</Th><Th>Ședința</Th><Th>Data</Th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <Td className="whitespace-nowrap font-semibold tabular-nums">{r.number}/{label}</Td>
              <Td className="max-w-xl whitespace-pre-line">{r.text}</Td>
              <Td><Link href={`/sedinte/${r.meeting_id}`} className="text-brand hover:underline">{r.meetings?.title ?? "—"}</Link>{r.vote_id && <> · <Link href={`/voturi/${r.vote_id}`} className="text-brand hover:underline">votul</Link></>}</Td>
              <Td className="whitespace-nowrap text-xs">{formatDateShort(r.adopted_at)}</Td>
            </tr>))}</tbody></Table></Card>)}
    </>
  );
}
