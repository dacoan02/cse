import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { toXlsx } from "@/lib/report-files";
import { formatDateShort } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Neautentificat" }, { status: 401 });
  const supabase = await createClient();
  const an = req.nextUrl.searchParams.get("an") || s.year?.id || "";
  const [{ data }, { data: y }] = await Promise.all([
    supabase.from("resolutions").select("number,text,adopted_at,meetings(title)").eq("school_year_id", an).order("number"),
    supabase.from("school_years").select("label").eq("id", an).maybeSingle(),
  ]);
  const label = (y as any)?.label ?? "";
  const rows = ((data ?? []) as any[]).map((r) => [`${r.number}/${label}`, r.text, r.meetings?.title ?? "", formatDateShort(r.adopted_at)]);
  const buf = await toXlsx([{ title: "Registrul hotărârilor", headers: ["Nr.", "Hotărârea", "Ședința", "Data"], rows }], `${s.institution.council_name} · An școlar ${label}`);
  return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="registrul-hotararilor-${label}.xlsx"`, "Cache-Control": "no-store" } });
}
