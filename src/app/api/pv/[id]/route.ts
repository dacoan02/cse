import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadMinutes, minutesToDocx, minutesToPdf } from "@/lib/minutes";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Neautentificat" }, { status: 401 });
  if (!s.canFollow || !s.year) return NextResponse.json({ error: "Nu ai dreptul să vezi procesul-verbal." }, { status: 403 });
  const supabase = await createClient();
  const model = await loadMinutes(supabase, id, { council: s.institution.council_name, institution: s.institution.name, yearLabel: s.year.label });
  if (!model || model.meeting.status === "draft" || model.meeting.status === "cancelled") return NextResponse.json({ error: "Ședință inexistentă." }, { status: 404 });
  const format = req.nextUrl.searchParams.get("format") === "docx" ? "docx" : "pdf";
  if (format === "pdf" && model.documentId) return NextResponse.redirect(new URL(`/api/documente/${model.documentId}`, req.url));
  const base = `proces-verbal-${model.meeting.startsAt.slice(0, 10)}`;
  const body = format === "docx" ? await minutesToDocx(model) : await minutesToPdf(model);
  const type = format === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf";
  return new NextResponse(new Uint8Array(body), { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${base}.${format}"`, "Cache-Control": "no-store" } });
}
