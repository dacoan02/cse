"use server";
import { headers } from "next/headers";
import { ActionError, str, type ActionResult } from "@/lib/action";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkFormToken, ipFingerprint } from "@/lib/public-form";

const KINDS = ["problema", "sesizare", "propunere", "alte_observatii"];
const MAX_PER_IP_HOUR = 3, MAX_GLOBAL_HOUR = 30;

/** Sesizare anonimă trimisă din formularul public (fără cont). Verificări: formular activat, jeton, câmp-capcană, limite pe oră. */
export async function submitPublicFeedbackAction(fd: FormData): Promise<ActionResult> {
  try {
    if (str(fd, "website")) return { ok: true, message: "Mulțumim! Sesizarea a fost trimisă." }; // câmp-capcană completat de boți: ignorat discret
    const tok = checkFormToken(str(fd, "token"));
    if (tok === "fast") throw new ActionError("Ai trimis formularul prea repede. Mai așteaptă câteva secunde și încearcă din nou.");
    if (tok !== "ok") throw new ActionError("Formularul a expirat. Reîncarcă pagina și completează-l din nou.");

    const kind = str(fd, "kind"), title = str(fd, "title"), description = str(fd, "description"), classId = str(fd, "class_id");
    if (!KINDS.includes(kind)) throw new ActionError("Alege tipul mesajului.");
    if (title.length < 4 || title.length > 160) throw new ActionError("Titlul trebuie să aibă între 4 și 160 de caractere.");
    if (description.length < 10 || description.length > 3000) throw new ActionError("Descrierea trebuie să aibă între 10 și 3000 de caractere.");
    if ((`${title} ${description}`.match(/https?:\/\//gi) ?? []).length > 2) throw new ActionError("Mesajul conține prea multe linkuri.");

    const admin = createAdminClient();
    const { data: insts } = await admin.from("institutions").select("id,settings").order("created_at").limit(20);
    const inst = (insts ?? []).find((i: any) => i.settings?.public_feedback_enabled === true) as { id: string } | undefined;
    if (!inst) throw new ActionError("Formularul public nu este activ momentan.");
    const { data: year } = await admin.from("school_years").select("id").eq("institution_id", inst.id).eq("is_current", true).maybeSingle();
    if (!year) throw new ActionError("Formularul nu este disponibil momentan.");
    let cls: string | null = null;
    if (classId) {
      const { data: c } = await admin.from("classes").select("id").eq("id", classId).eq("school_year_id", year.id).maybeSingle();
      if (!c) throw new ActionError("Clasa aleasă nu este validă.");
      cls = c.id;
    }

    const h = await headers();
    const ip = ipFingerprint(h.get("x-forwarded-for"), h.get("x-real-ip"));
    const since = new Date(Date.now() - 3600_000).toISOString();
    const [{ count: mine }, { count: all }] = await Promise.all([
      admin.from("public_submissions").select("id", { count: "exact", head: true }).eq("ip_hash", ip).gte("created_at", since),
      admin.from("public_submissions").select("id", { count: "exact", head: true }).gte("created_at", since),
    ]);
    if ((mine ?? 0) >= MAX_PER_IP_HOUR) throw new ActionError("Ai trimis deja mai multe mesaje în ultima oră. Încearcă din nou mai târziu.");
    if ((all ?? 0) >= MAX_GLOBAL_HOUR) throw new ActionError("Primim foarte multe mesaje acum. Încearcă din nou peste puțin timp.");

    const ins = await admin.from("feedback_items").insert({
      institution_id: inst.id, school_year_id: year.id, author_id: null, is_public: true, kind, title, description, class_id: cls, importance: "mediu", status: "nou",
    }).select("id").single();
    if (ins.error) throw new ActionError("Mesajul nu a putut fi trimis. Încearcă din nou.");
    await admin.from("public_submissions").insert({ ip_hash: ip });
    return { ok: true, message: "Mulțumim! Sesizarea ta anonimă a fost trimisă conducerii Consiliului." };
  } catch (e) {
    return { ok: false, error: e instanceof ActionError ? e.message : "A apărut o eroare. Încearcă din nou." };
  }
}
