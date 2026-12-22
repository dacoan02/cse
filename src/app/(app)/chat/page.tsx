import Link from "next/link";
import { MessageCircle, Users } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getMembers } from "@/lib/data";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { CreateGroupButton } from "@/components/chat-controls";
import { relativeTime } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/labels";

export const metadata = { title: "Chat" };
interface Overview { id: string; name: string; kind: string; is_member: boolean; members: number | null; last_body: string | null; last_at: string | null; last_author: string | null; unread: number }

export default async function Page() {
  const s = await requireSession();
  const supabase = await createClient();
  const [{ data }, members] = await Promise.all([supabase.rpc("chat_overview"), s.isPresident ? getMembers(supabase) : Promise.resolve([])]);
  const groups = (Array.isArray(data) ? data : []) as Overview[];
  const people = members.filter((m) => m.id !== s.userId).map((m) => ({ id: m.id, name: m.full_name, role: ROLE_LABEL[m.role] }));
  return (
    <>
      <RealtimeRefresh tables={["chat_messages"]} />
      <PageHeader title="Chat" description="Conversații de grup. Cel care trimite un mesaj vede cine l-a citit." actions={s.isPresident && <CreateGroupButton people={people} />} />
      {groups.length === 0 ? <EmptyState icon={<MessageCircle className="h-8 w-8" />} title="Nu faci parte din niciun grup" description="Președintele te poate adăuga într-un grup de chat." /> : (
        <div className="space-y-3">
          {groups.map((g) => (
            <Link key={g.id} href={`/chat/${g.id}`} className="block">
              <Card className="flex items-center gap-4 p-4 transition hover:border-brand/40">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand"><Users className="h-5 w-5" aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="truncate font-semibold">{g.name}</h2>
                    {g.last_at && <span className="shrink-0 text-xs text-muted">{relativeTime(g.last_at)}</span>}
                  </div>
                  <p className="truncate text-sm text-muted">
                    {g.last_body ? <>{g.last_author ? <span className="text-ink">{g.last_author}: </span> : null}{g.last_body}</> : "Niciun mesaj încă"}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">{g.members ?? 0} membri{g.kind !== "custom" && " · grup implicit"}{!g.is_member && " · nu ești membru"}</p>
                </div>
                {g.unread > 0 && <Badge tone="brand">{g.unread}</Badge>}
              </Card>
            </Link>))}
        </div>)}
    </>
  );
}
