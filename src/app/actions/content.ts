"use server";
import { ActionError, changed, optStr, requireStr, runAction, str, unwrap, type ActionResult } from "@/lib/action";
import { localInputToIso } from "@/lib/format";
import { uploadFiles, validFiles } from "@/lib/upload";

const rpc = async (supabase: import("@supabase/supabase-js").SupabaseClient, fn: string, args: Record<string, unknown>) => {
  const { error } = await supabase.rpc(fn, args);
  if (error) throw new ActionError(error.message);
};

export async function publishAnnouncementAction(fd: FormData): Promise<ActionResult> {
  return runAction(async (ctx) => {
    const audience = str(fd, "audience") || "toti";
    const recipients = fd.getAll("recipients").map(String);
    const classIds = fd.getAll("class_ids").map(String);
    if (audience === "selectie" && recipients.length === 0 && classIds.length === 0) throw new ActionError("Selectează cel puțin o clasă sau un destinatar.");
    const { data, error } = await ctx.supabase.rpc("publish_announcement", {
      p_title: requireStr(fd, "title", "Titlul"), p_content: requireStr(fd, "content", "Conținutul"), p_audience: audience, p_pinned: str(fd, "pinned") === "on", p_recipients: recipients, p_require_ack: str(fd, "require_ack") === "on", p_class_ids: classIds,
      p_kind: str(fd, "kind") || "informare", p_share_text: optStr(fd, "share_text"),
    });
    if (error) throw new Error(error.message);
    const files = validFiles(fd, "files");
    if (files.length) await uploadFiles(ctx, files, { category: "altele", folder: "anunturi", announcement_id: data as string });
    return { ok: true, message: str(fd, "kind") === "de_transmis" ? "Anunțul a fost publicat. Reprezentanții au primit mesajul de transmis claselor." : "Anunțul a fost publicat, iar destinatarii au fost notificați." };
  });
}
export async function togglePinAction(id: string, pinned: boolean): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { changed(await supabase.from("announcements").update({ pinned }).eq("id", id).select("id")); return { ok: true, message: pinned ? "Anunțul a fost fixat în partea de sus." : "Anunțul nu mai este fixat." }; });
}
export async function ackAnnouncementAction(id: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { await rpc(supabase, "ack_announcement", { p_id: id }); return { ok: true, message: "Mulțumim! Am notat confirmarea." }; });
}
export async function remindAnnouncementAction(id: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => {
    const { data, error } = await supabase.rpc("remind_announcement", { p_id: id });
    if (error) throw new ActionError(error.message);
    const n = Number(data ?? 0);
    return { ok: true, message: n ? `Reamintirea a fost trimisă către ${n} ${n === 1 ? "persoană" : "persoane"}.` : "Toți destinatarii au bifat deja." };
  });
}
export async function deleteAnnouncementAction(id: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { changed(await supabase.from("announcements").delete().eq("id", id).select("id")); return { ok: true, message: "Anunțul a fost șters." }; });
}

export async function uploadDocumentAction(fd: FormData): Promise<ActionResult> {
  return runAction(async (ctx) => {
    const files = validFiles(fd, "files");
    if (!files.length) throw new ActionError("Alege cel puțin un fișier.");
    const ids: string[] = [];
    const category = str(fd, "category") || "altele"; const meetingId = optStr(fd, "meeting_id");
    await uploadFiles(ctx, files, {
      ids, category: str(fd, "category") || "altele", folder: "arhiva", title: optStr(fd, "title") ?? undefined, description: optStr(fd, "description") ?? undefined,
      visibility: docVisibility(fd), meeting_id: optStr(fd, "meeting_id"), project_id: optStr(fd, "project_id"), activity_id: optStr(fd, "activity_id"),
    });
    // Convocatoarele asociate unei ședințe sunt deja anunțate automat participanților.
    const notify = str(fd, "notify") === "on" && !(category === "convocator" && meetingId);
    if (notify) for (const id of ids) await rpc(ctx.supabase, "announce_document", { p_doc: id });
    const base = files.length > 1 ? `${files.length} documente încărcate.` : "Documentul a fost încărcat în arhivă.";
    return { ok: true, message: notify ? `${base} Destinatarii au fost anunțați.` : base };
  });
}
function docVisibility(fd: FormData): "toti" | "conducere" | "observatori" {
  const v = str(fd, "visibility");
  return v === "conducere" || v === "observatori" ? v : "toti";
}
/** Modifică datele și destinatarii unui document deja postat. */
export async function updateDocumentAction(id: string, fd: FormData): Promise<ActionResult> {
  return runAction(async ({ supabase }) => {
    const title = str(fd, "title");
    if (!title) throw new ActionError("Titlul este obligatoriu.");
    const prev = unwrap(await supabase.from("documents").select("visibility").eq("id", id).single()) as { visibility: string };
    changed(await supabase.from("documents").update({
      title, description: optStr(fd, "description"), category: str(fd, "category") || "altele",
      visibility: docVisibility(fd), meeting_id: optStr(fd, "meeting_id"),
    }).eq("id", id).is("feedback_id", null).is("announcement_id", null).is("measure_id", null).select("id"));
    const notify = str(fd, "notify") === "on";
    if (notify) await rpc(supabase, "announce_document", { p_doc: id, p_prev_visibility: prev.visibility });
    return { ok: true, message: notify ? "Documentul a fost actualizat. Destinatarii noi au fost anunțați." : "Documentul și destinatarii au fost actualizați." };
  });
}
export async function deleteDocumentAction(id: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => {
    const doc = unwrap(await supabase.from("documents").select("storage_path").eq("id", id).single()) as { storage_path: string };
    changed(await supabase.from("documents").delete().eq("id", id).select("id"));
    await supabase.storage.from("documents").remove([doc.storage_path]);
    return { ok: true, message: "Documentul a fost șters." };
  });
}

export async function addCalendarEventAction(fd: FormData): Promise<ActionResult> {
  return runAction(async ({ supabase, session }) => {
    const end = optStr(fd, "ends_at");
    unwrap(await supabase.from("calendar_events").insert({
      title: requireStr(fd, "title", "Titlul"), description: optStr(fd, "description"), kind: str(fd, "kind") || "eveniment",
      starts_at: localInputToIso(requireStr(fd, "starts_at", "Data și ora")), ends_at: end ? localInputToIso(end) : null, created_by: session.userId,
    }).select("id"));
    return { ok: true, message: "Evenimentul a fost adăugat în calendar." };
  });
}
export async function deleteCalendarEventAction(id: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => { changed(await supabase.from("calendar_events").delete().eq("id", id).select("id")); return { ok: true, message: "Evenimentul a fost șters." }; });
}
