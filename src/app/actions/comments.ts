"use server";
import { ActionError, changed, runAction, str, type ActionResult } from "@/lib/action";

const TYPES = ["meeting", "project", "feedback"] as const;

export async function addCommentAction(entityType: string, entityId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async ({ supabase, session }) => {
    if (!TYPES.includes(entityType as (typeof TYPES)[number])) throw new ActionError("Tip invalid.");
    const body = str(fd, "body");
    if (!body) throw new ActionError("Scrie un comentariu.");
    if (body.length > 2000) throw new ActionError("Comentariul poate avea cel mult 2000 de caractere.");
    const { error } = await supabase.from("comments").insert({ institution_id: session.institution.id, entity_type: entityType, entity_id: entityId, author_id: session.userId, body });
    if (error) throw new ActionError(/row-level security/i.test(error.message) ? "Nu poți comenta aici." : error.message);
    return { ok: true, message: "Comentariul a fost adăugat." };
  });
}
export async function deleteCommentAction(id: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { changed(await supabase.from("comments").delete().eq("id", id).select("id")); return { ok: true, message: "Comentariul a fost șters." }; });
}
