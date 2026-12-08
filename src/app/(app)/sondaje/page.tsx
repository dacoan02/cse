import { ListChecks } from "lucide-react";
import { requireNotObserver } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { CreatePollButton, PollCard, type PollView } from "@/components/poll-controls";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Sondaje rapide" };

export default async function Page() {
  const s = await requireNotObserver();
  const supabase = await createClient();
  const { data } = await supabase.from("polls").select("id,question,multiple,audience,closes_at,closed_manually_at,created_by,created_at").order("created_at", { ascending: false }).limit(50);
  const polls = (data ?? []) as any[];
  const results = await Promise.all(polls.map(async (p) => (await supabase.rpc("poll_results", { p_poll: p.id })).data as PollView["results"] | null));
  const views = polls.map((p, i) => ({ p, r: results[i] })).filter((x) => x.r) as { p: any; r: PollView["results"] }[];
  const open = views.filter((v) => !v.r.closed), closed = views.filter((v) => v.r.closed);
  const card = ({ p, r }: { p: any; r: PollView["results"] }) => (
    <Card key={p.id}>
      <CardHeader title={p.question} subtitle={<span className="flex flex-wrap items-center gap-2"><Badge>{r.closed ? "Încheiat" : "Deschis"}</Badge><span>lansat {formatDateTime(p.created_at)}</span></span>} />
      <PollCard poll={{ id: p.id, question: p.question, multiple: p.multiple, closesAt: p.closes_at, canManage: p.created_by === s.userId || s.isPresident, results: r }} />
    </Card>);
  return (
    <>
      <RealtimeRefresh tables={["polls", "poll_answers"]} />
      <PageHeader title="Sondaje rapide" description="Întrebări scurte către reprezentanți, fără valoare de vot oficial. Răspunsurile individuale rămân anonime." actions={s.isLeadership && <CreatePollButton />} />
      {views.length === 0 ? <EmptyState icon={<ListChecks className="h-8 w-8" />} title="Niciun sondaj" description={s.isLeadership ? "Lansează primul sondaj: destinatarii primesc notificare." : "Sondajele conducerii vor apărea aici."} /> : (
        <div className="space-y-6">
          {open.length > 0 && <section aria-label="Sondaje deschise" className="space-y-4">{open.map(card)}</section>}
          {closed.length > 0 && <section aria-label="Sondaje încheiate" className="space-y-4"><h2 className="text-sm font-semibold text-muted">Încheiate</h2>{closed.map(card)}</section>}
        </div>)}
    </>
  );
}
