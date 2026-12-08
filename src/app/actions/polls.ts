"use server";
import { ActionError, runAction, str, type ActionResult } from "@/lib/action";
import type { SupabaseClient } from "@supabase/supabase-js";

async function rpc(supabase: SupabaseClient, fn: string, args: Record<string, unknown>) {
  const { error } = await supabase.rpc(fn, args);
  if (error) throw new ActionError(error.message);
}

export async function createPollAction(fd: FormData): Promise<ActionResult> {
  return runAction(async ({ supabase }) => {
    const options = str(fd, "options").split("\n").map((l) => l.trim()).filter(Boolean);
    const hours = Math.min(Math.max(parseInt(str(fd, "hours") || "24", 10) || 24, 1), 24 * 30);
    await rpc(supabase, "create_poll", {
      p_question: str(fd, "question"), p_options: options, p_multiple: str(fd, "multiple") === "on",
      p_audience: str(fd, "audience") || "reprezentanti", p_closes_at: new Date(Date.now() + hours * 3600_000).toISOString(),
    });
    return { ok: true, message: "Sondajul a fost lansat, iar destinatarii au fost notificați." };
  });
}
export async function answerPollAction(pollId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async ({ supabase }) => {
    const ids = fd.getAll("option").map(String).filter(Boolean);
    await rpc(supabase, "answer_poll", { p_poll: pollId, p_options: ids });
    return { ok: true, message: "Răspunsul tău a fost înregistrat." };
  });
}
export async function closePollAction(pollId: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { await rpc(supabase, "close_poll", { p_poll: pollId }); return { ok: true, message: "Sondajul a fost încheiat." }; });
}
export async function deletePollAction(pollId: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { await rpc(supabase, "delete_poll", { p_poll: pollId }); return { ok: true, message: "Sondajul a fost șters." }; });
}
