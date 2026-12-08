"use server";
import { randomUUID } from "node:crypto";
import { ActionError, optStr, runAction, str, type ActionResult } from "@/lib/action";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadMinutes, minutesHash, minutesToPdf } from "@/lib/minutes";
import type { SupabaseClient } from "@supabase/supabase-js";

async function rpc<T = unknown>(supabase: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new ActionError(error.message);
  return data as T;
}

export async function addResolutionAction(meetingId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async ({ supabase }) => {
    const n = await rpc<number>(supabase, "add_resolution", { p_meeting: meetingId, p_text: str(fd, "text"), p_vote: optStr(fd, "vote_id") });
    return { ok: true, message: `Hotărârea nr. ${n} a fost consemnată.` };
  });
}
export async function updateResolutionAction(id: string, fd: FormData): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { await rpc(supabase, "update_resolution", { p_id: id, p_text: str(fd, "text") }); return { ok: true, message: "Hotărârea a fost actualizată." }; });
}
export async function deleteResolutionAction(id: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { await rpc(supabase, "delete_resolution", { p_id: id }); return { ok: true, message: "Hotărârea a fost ștearsă." }; });
}
export async function saveMinutesAction(meetingId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { await rpc(supabase, "save_minutes", { p_meeting: meetingId, p_discussions: str(fd, "discussions") }); return { ok: true, message: "Procesul-verbal a fost salvat." }; });
}

/** Semnează procesul-verbal. După a doua semnătură se generează PDF-ul final și se arhivează ca document al ședinței. */
export async function signMinutesAction(meetingId: string): Promise<ActionResult> {
  return runAction(async ({ session, supabase }) => {
    if (!session.year) throw new ActionError("Nu există un an școlar activ.");
    const ctx = { council: session.institution.council_name, institution: session.institution.name, yearLabel: session.year.label };
    const model = await loadMinutes(supabase, meetingId, ctx);
    if (!model) throw new ActionError("Ședință inexistentă.");
    const res = await rpc<{ both: boolean; role: string }>(supabase, "sign_minutes", { p_meeting: meetingId, p_hash: minutesHash(model) });
    if (!res.both) return { ok: true, message: "Ai semnat procesul-verbal. Mai lipsește semnătura celeilalte părți." };

    const final = await loadMinutes(supabase, meetingId, ctx);
    if (!final) throw new ActionError("Ședință inexistentă.");
    const pdf = await minutesToPdf(final);
    const admin = createAdminClient();
    const path = `${session.institution.id}/sedinte/${randomUUID()}-proces-verbal.pdf`;
    const up = await admin.storage.from("documents").upload(path, pdf, { contentType: "application/pdf", upsert: false });
    if (up.error) throw new ActionError(`PDF-ul nu a putut fi salvat: ${up.error.message}`);
    const ins = await admin.from("documents").insert({
      institution_id: session.institution.id, title: `Proces-verbal semnat – ${final.meeting.title}`, category: "proces_verbal", storage_path: path,
      file_name: "proces-verbal.pdf", mime_type: "application/pdf", size_bytes: pdf.length, visibility: "toti", meeting_id: meetingId, uploaded_by: session.userId,
    }).select("id").single();
    if (ins.error) { await admin.storage.from("documents").remove([path]); throw new ActionError(ins.error.message); }
    await rpc(supabase, "finalize_minutes", { p_meeting: meetingId, p_document: ins.data.id });
    return { ok: true, message: "Procesul-verbal este semnat de ambele părți și a fost arhivat ca document al ședinței." };
  });
}
export async function withdrawMinutesSignatureAction(meetingId: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { await rpc(supabase, "withdraw_minutes_signature", { p_meeting: meetingId }); return { ok: true, message: "Semnătura a fost retrasă." }; });
}

// ---------- Moțiuni și amendamente ----------
export async function proposeMotionAction(meetingId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async ({ supabase }) => {
    await rpc(supabase, "propose_motion", { p_meeting: meetingId, p_kind: str(fd, "kind") || "motiune", p_title: str(fd, "title"), p_text: str(fd, "text") });
    return { ok: true, message: "Propunerea a fost depusă. Organizatorul o poate pune la vot." };
  });
}
export async function motionToVoteAction(motionId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async ({ supabase }) => {
    const minutes = parseInt(str(fd, "minutes") || "10", 10) || 10;
    await rpc(supabase, "motion_to_vote", { p_motion: motionId, p_minutes: minutes });
    return { ok: true, message: `Votul a fost deschis pentru ${minutes} minute. Reprezentanții au fost notificați.` };
  });
}
export async function closeMotionAction(motionId: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { await rpc(supabase, "close_motion", { p_motion: motionId }); return { ok: true, message: "Propunerea a fost retrasă." }; });
}
export async function motionToResolutionAction(motionId: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => {
    const n = await rpc<number>(supabase, "motion_to_resolution", { p_motion: motionId });
    return { ok: true, message: `Consemnată ca hotărârea nr. ${n}.` };
  });
}
