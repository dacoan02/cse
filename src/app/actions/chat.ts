"use server";
import { ActionError, runAction, str, type ActionResult } from "@/lib/action";

type Sb = import("@supabase/supabase-js").SupabaseClient;
const rpc = async (supabase: Sb, fn: string, args: Record<string, unknown>) => {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new ActionError(error.message);
  return data;
};

export async function sendChatMessageAction(groupId: string, body: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => {
    await rpc(supabase, "send_chat_message", { p_group: groupId, p_body: body });
    return { ok: true, message: "Mesaj trimis." };
  });
}
export async function markChatReadAction(groupId: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { await rpc(supabase, "mark_chat_read", { p_group: groupId }); return { ok: true, message: "" }; });
}
export async function deleteChatMessageAction(id: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { await rpc(supabase, "delete_chat_message", { p_id: id }); return { ok: true, message: "Mesajul a fost șters." }; });
}
export async function createChatGroupAction(fd: FormData): Promise<ActionResult> {
  return runAction(async ({ supabase }) => {
    const name = str(fd, "name");
    if (name.length < 2) throw new ActionError("Denumirea grupului este prea scurtă.");
    await rpc(supabase, "create_chat_group", { p_name: name, p_members: fd.getAll("members").map(String) });
    return { ok: true, message: "Grupul a fost creat." };
  });
}
export async function updateChatGroupAction(id: string, fd: FormData): Promise<ActionResult> {
  return runAction(async ({ supabase }) => {
    const name = str(fd, "name");
    if (name.length < 2) throw new ActionError("Denumirea grupului este prea scurtă.");
    await rpc(supabase, "update_chat_group", { p_id: id, p_name: name, p_members: fd.getAll("members").map(String) });
    return { ok: true, message: "Grupul a fost actualizat." };
  });
}
export async function deleteChatGroupAction(id: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { await rpc(supabase, "delete_chat_group", { p_id: id }); return { ok: true, message: "Grupul a fost șters." }; });
}
