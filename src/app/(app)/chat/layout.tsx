import { MessageCircle } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getMembers } from "@/lib/data";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { ChatFrame, ChatListItem, CreateGroupButton, type GroupItem } from "@/components/chat-controls";
import { ROLE_LABEL } from "@/lib/labels";

export default async function ChatLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSession();
  const supabase = await createClient();
  const [{ data }, members] = await Promise.all([supabase.rpc("chat_overview"), s.isPresident ? getMembers(supabase) : Promise.resolve([])]);
  const groups = (Array.isArray(data) ? data : []) as GroupItem[];
  const people = members.filter((m) => m.id !== s.userId).map((m) => ({ id: m.id, name: m.full_name, role: ROLE_LABEL[m.role] }));
  const list = (
    <>
      <RealtimeRefresh tables={["chat_messages"]} />
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h1 className="text-lg font-semibold">Chat</h1>
        {s.isPresident && <CreateGroupButton people={people} />}
      </div>
      <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
        {groups.length === 0 && (
          <li className="flex flex-col items-center gap-2 px-6 py-12 text-center text-sm text-muted"><MessageCircle className="h-8 w-8" aria-hidden />Nu faci parte din niciun grup. Președintele te poate adăuga într-unul.</li>)}
        {groups.map((g) => <li key={g.id}><ChatListItem g={g} /></li>)}
      </ul>
    </>
  );
  return <ChatFrame list={list}>{children}</ChatFrame>;
}
