"use server";
import { headers } from "next/headers";
import { ActionError, runAction, type ActionResult } from "@/lib/action";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendPush } from "@/lib/push";

interface BrowserSubscription { endpoint?: string; keys?: { p256dh?: string; auth?: string } }

/** Salvează (sau mută pe utilizatorul curent) abonamentul push al acestui dispozitiv. */
export async function subscribePushAction(sub: BrowserSubscription): Promise<ActionResult> {
  return runAction(async ({ session }) => {
    const endpoint = sub?.endpoint ?? "";
    const p256dh = sub?.keys?.p256dh ?? "";
    const auth = sub?.keys?.auth ?? "";
    if (!/^https:\/\/.{10,2000}$/.test(endpoint) || !p256dh || !auth || p256dh.length > 200 || auth.length > 100) throw new ActionError("Abonamentul primit de la browser nu este valid.");
    const ua = (await headers()).get("user-agent")?.slice(0, 300) ?? null;
    const { error } = await createAdminClient().from("push_subscriptions").upsert({ user_id: session.userId, endpoint, p256dh, auth, user_agent: ua }, { onConflict: "endpoint" });
    if (error) throw new Error(error.message);
    return { ok: true, message: "Notificările pe acest dispozitiv sunt active." };
  });
}

export async function unsubscribePushAction(endpoint: string): Promise<ActionResult> {
  return runAction(async ({ supabase }) => {
    const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
    if (error) throw new Error(error.message);
    return { ok: true, message: "Notificările pe acest dispozitiv au fost dezactivate." };
  });
}

/** Trimite o notificare de test către dispozitivele utilizatorului curent. */
export async function testPushAction(): Promise<ActionResult> {
  return runAction(async ({ session }) => {
    const r = await sendPush([{ userId: session.userId, payload: { title: "Notificare de test", body: "Dacă vezi acest mesaj, notificările funcționează pe acest dispozitiv.", url: "/notificari", tag: "test" } }]);
    if (r.withoutSubscription) throw new ActionError("Nu ai niciun dispozitiv abonat. Activează mai întâi notificările.");
    if (r.sent === 0) throw new ActionError("Trimiterea a eșuat. Dezactivează și reactivează notificările, apoi încearcă din nou.");
    return { ok: true, message: `Notificare de test trimisă pe ${r.sent} ${r.sent === 1 ? "dispozitiv" : "dispozitive"}.` };
  });
}
