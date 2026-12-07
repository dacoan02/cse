import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendPush } from "@/lib/push";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Apelată de baza de date (pg_net) după crearea notificărilor, cu antetul `Authorization: Bearer $PUSH_SECRET`.
 * Corp: { ids: string[] } cu id-urile din tabelul notifications. Trimite câte o notificare push fiecărui destinatar abonat.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.PUSH_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Neautorizat" }, { status: 401 });
  let ids: unknown;
  try { ids = (await req.json()).ids; } catch { return NextResponse.json({ error: "Corp invalid" }, { status: 400 }); }
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || !ids.every((x) => typeof x === "string")) return NextResponse.json({ error: "Listă de id-uri invalidă" }, { status: 400 });

  const { data, error } = await createAdminClient().from("notifications").select("id,user_id,title,body,link").in("id", ids as string[]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  try {
    const result = await sendPush((data ?? []).map((n) => ({ userId: n.user_id, payload: { title: n.title, body: n.body, url: n.link, tag: n.id } })));
    return NextResponse.json({ ok: true, notifications: data?.length ?? 0, ...result });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
