import { MessageSquare } from "lucide-react";
import type { Session } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getMembers, nameMap } from "@/lib/data";
import { Avatar, Card, CardHeader } from "@/components/ui";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { CommentForm, DeleteCommentButton } from "@/components/comment-controls";
import { addCommentAction } from "@/app/actions/comments";
import { relativeTime } from "@/lib/format";

/** Discuție sub o ședință, un proiect sau o sesizare. Vizibilitatea o decide baza de date (RLS), la fel ca pentru obiectul comentat. */
export async function Comments({ type, id, session, title = "Discuție", hint }: { type: "meeting" | "project" | "feedback"; id: string; session: Session; title?: string; hint?: string }) {
  const supabase = await createClient();
  const [{ data }, members] = await Promise.all([
    supabase.from("comments").select("id,author_id,body,created_at").eq("entity_type", type).eq("entity_id", id).order("created_at"),
    getMembers(supabase),
  ]);
  const names = nameMap(members);
  const rows = (data ?? []) as { id: string; author_id: string; body: string; created_at: string }[];
  return (
    <Card className="mt-6">
      <RealtimeRefresh tables={["comments"]} filter={{ comments: `entity_id=eq.${id}` }} />
      <CardHeader subtitle={hint} title={<span className="inline-flex items-center gap-2"><MessageSquare className="h-4 w-4" aria-hidden />{title} {rows.length > 0 && <span className="text-sm font-normal text-muted">({rows.length})</span>}</span>} />
      <ul className="divide-y divide-line">
        {rows.length === 0 && <li className="p-5 text-sm text-muted">Niciun comentariu încă.</li>}
        {rows.map((c) => (
          <li key={c.id} className="flex gap-3 px-5 py-3 text-sm">
            <Avatar name={names[c.author_id] ?? "?"} size={32} />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted"><span className="font-medium text-ink">{names[c.author_id] ?? "Utilizator"}</span> · {relativeTime(c.created_at)}</p>
              <p className="mt-0.5 whitespace-pre-line break-words">{c.body}</p>
            </div>
            {(c.author_id === session.userId || session.isPresident) && <DeleteCommentButton id={c.id} />}
          </li>))}
      </ul>
      {!session.isObserver && <div className="border-t border-line p-4"><CommentForm action={addCommentAction.bind(null, type, id)} /></div>}
    </Card>
  );
}
