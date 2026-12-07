import "server-only";
import * as webpush from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";

export interface PushPayload { title: string; body?: string | null; url?: string | null; tag?: string }
export interface PushResult { sent: number; failed: number; removed: number; withoutSubscription: number }

let configured = false;
function configure() {
  if (configured) return;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) throw new Error("Lipsesc cheile VAPID (NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY).");
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "https://cse-daci3.vercel.app", pub, priv);
  configured = true;
}

/** Trimite fiecare mesaj către toate dispozitivele abonate ale utilizatorului. Abonamentele expirate se șterg. */
export async function sendPush(items: { userId: string; payload: PushPayload }[]): Promise<PushResult> {
  configure();
  const admin = createAdminClient();
  const users = [...new Set(items.map((i) => i.userId))];
  const result: PushResult = { sent: 0, failed: 0, removed: 0, withoutSubscription: 0 };
  if (!users.length) return result;

  const { data: subs, error } = await admin.from("push_subscriptions").select("user_id,endpoint,p256dh,auth").in("user_id", users);
  if (error) throw new Error(error.message);
  const byUser = new Map<string, { endpoint: string; p256dh: string; auth: string }[]>();
  for (const s of subs ?? []) byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s]);

  const jobs: { sub: { endpoint: string; p256dh: string; auth: string }; body: string }[] = [];
  for (const it of items) {
    const list = byUser.get(it.userId);
    if (!list?.length) { result.withoutSubscription++; continue; }
    const body = JSON.stringify({
      title: it.payload.title.slice(0, 120),
      body: (it.payload.body ?? "").slice(0, 180),
      url: it.payload.url || "/notificari",
      tag: it.payload.tag,
    });
    for (const sub of list) jobs.push({ sub, body });
  }

  const dead = new Set<string>();
  for (let i = 0; i < jobs.length; i += 25) {
    const chunk = jobs.slice(i, i + 25);
    const settled = await Promise.allSettled(chunk.map((j) =>
      webpush.sendNotification({ endpoint: j.sub.endpoint, keys: { p256dh: j.sub.p256dh, auth: j.sub.auth } }, j.body, { TTL: 86400, urgency: "normal" })));
    settled.forEach((s, k) => {
      if (s.status === "fulfilled") result.sent++;
      else {
        const code = (s.reason as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410) dead.add(chunk[k].sub.endpoint); else result.failed++;
      }
    });
  }
  if (dead.size) {
    await admin.from("push_subscriptions").delete().in("endpoint", [...dead]);
    result.removed = dead.size;
  }
  return result;
}
