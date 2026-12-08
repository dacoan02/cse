import "server-only";
import path from "node:path";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { compareByClassThenName } from "@/lib/sort";
import { MEETING_TYPE_LABEL, MODE_LABEL } from "@/lib/labels";

export interface MinutesModel {
  council: string; institution: string; yearLabel: string;
  meeting: { id: string; title: string; type: string; mode: string; startsAt: string; endedAt: string | null; location: string | null; reason: string | null; status: string };
  agenda: string[];
  quorum: { total: number; required: number; present: number; absent: number; pending: number; met: boolean };
  present: { name: string; cls: string; delegate: string | null }[];
  absent: { name: string; cls: string; delegate: string | null }[];
  noResponse: { name: string; cls: string; delegate: string | null }[];
  discussions: string;
  votes: { title: string; question: string; outcome: string; participation: string; options: { label: string; count: number }[] }[];
  resolutions: { number: number; text: string }[];
  legacyDecisions: string | null;
  signatures: { secretary: { name: string; at: string } | null; president: { name: string; at: string } | null };
  documentId: string | null;
}

const fmtDate = (v: string | null) => v ? new Intl.DateTimeFormat("ro-RO", { dateStyle: "long", timeZone: "Europe/Bucharest" }).format(new Date(v)) : "—";
const fmtTime = (v: string | null) => v ? new Intl.DateTimeFormat("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bucharest" }).format(new Date(v)) : "—";
const fmtDT = (v: string) => `${fmtDate(v)}, ${fmtTime(v)}`;

export async function loadMinutes(supabase: SupabaseClient, meetingId: string, ctx: { council: string; institution: string; yearLabel: string }): Promise<MinutesModel | null> {
  const { data: m } = await supabase.from("meetings").select("*").eq("id", meetingId).maybeSingle();
  if (!m) return null;
  const [agendaR, snapR, partsR, votesR, resR, minR, dirR] = await Promise.all([
    supabase.from("agenda_items").select("title").eq("meeting_id", meetingId).order("position"),
    supabase.from("meeting_attendance_snapshot").select("full_name,class_name,status,delegate_name").eq("meeting_id", meetingId),
    supabase.from("meeting_participants").select("status,delegate_name,representatives(full_name,classes(name))").eq("meeting_id", meetingId),
    supabase.from("votes").select("title,question,status,result").eq("meeting_id", meetingId).order("starts_at"),
    supabase.from("resolutions").select("number,text").eq("meeting_id", meetingId).order("number"),
    supabase.from("meeting_minutes").select("*").eq("meeting_id", meetingId).maybeSingle(),
    supabase.from("member_directory").select("id,full_name"),
  ]);
  const rows: { name: string; cls: string; status: string; delegate: string | null }[] =
    m.status === "held" && (snapR.data ?? []).length > 0
      ? (snapR.data as any[]).map((r) => ({ name: r.full_name, cls: r.class_name ?? "", status: r.status, delegate: r.delegate_name ?? null }))
      : ((partsR.data ?? []) as any[]).filter((r) => r.representatives).map((r) => ({ name: r.representatives.full_name, cls: r.representatives.classes?.name ?? "", status: r.status, delegate: r.delegate_name ?? null }));
  const sorted = rows.sort(compareByClassThenName);
  const isPresent = (s: string) => s === "present" || s === "present_by_organizer";
  const names = new Map(((dirR.data ?? []) as any[]).map((d) => [d.id as string, d.full_name as string]));
  const mm = minR.data as any;
  const votes = ((votesR.data ?? []) as any[]).filter((v) => v.status === "inchis" && v.result).map((v) => ({
    title: v.title as string, question: v.question as string, outcome: (v.result.outcome ?? "—") as string,
    participation: `${v.result.voted ?? 0} din ${v.result.eligible ?? 0} (${v.result.participation_pct ?? 0}%)`,
    options: ((v.result.options ?? []) as any[]).map((o) => ({ label: o.label as string, count: Number(o.count) })),
  }));
  return {
    ...ctx,
    meeting: { id: m.id, title: m.title, type: m.meeting_type, mode: m.mode, startsAt: m.started_at ?? m.starts_at, endedAt: m.ended_at, location: m.location, reason: m.reason, status: m.status },
    agenda: ((agendaR.data ?? []) as any[]).map((a) => a.title as string),
    quorum: { total: m.q_total, required: m.q_required, present: m.q_present, absent: m.q_absent, pending: m.q_pending, met: m.q_met },
    present: sorted.filter((r) => isPresent(r.status)).map(({ name, cls, delegate }) => ({ name, cls, delegate })),
    absent: sorted.filter((r) => r.status === "absent").map(({ name, cls, delegate }) => ({ name, cls, delegate })),
    noResponse: sorted.filter((r) => r.status === "no_response").map(({ name, cls, delegate }) => ({ name, cls, delegate })),
    discussions: (mm?.discussions ?? "") as string,
    votes,
    resolutions: ((resR.data ?? []) as any[]).map((r) => ({ number: r.number as number, text: r.text as string })),
    legacyDecisions: (m.decisions ?? null) as string | null,
    signatures: {
      secretary: mm?.secretary_signed_at ? { name: names.get(mm.secretary_signed_by) ?? "Secretar", at: mm.secretary_signed_at } : null,
      president: mm?.president_signed_at ? { name: names.get(mm.president_signed_by) ?? "Președinte", at: mm.president_signed_at } : null,
    },
    documentId: (mm?.document_id ?? null) as string | null,
  };
}

/** Amprenta conținutului (fără semnături): legă semnăturile de textul exact al procesului-verbal. */
export function minutesHash(m: MinutesModel): string {
  const { signatures: _s, documentId: _d, ...rest } = m;
  void _s; void _d;
  return createHash("sha256").update(JSON.stringify(rest)).digest("hex");
}

const attLine = (r: { name: string; cls: string; delegate: string | null }) => `${r.name}${r.cls ? ` (${r.cls})` : ""}${r.delegate ? ` – delegat: ${r.delegate}` : ""}`;
const dateLine = (m: MinutesModel) => `${fmtDate(m.meeting.startsAt)}, ora ${fmtTime(m.meeting.startsAt)}${m.meeting.endedAt ? `–${fmtTime(m.meeting.endedAt)}` : ""}`;

/** Textul procesului-verbal ca listă de blocuri, folosită de ambele formate (PDF și Word). */
export type Block =
  | { t: "title"; text: string } | { t: "sub"; text: string } | { t: "h"; text: string }
  | { t: "p"; text: string } | { t: "ol"; items: string[] } | { t: "ul"; items: string[] }
  | { t: "table"; head: string[]; rows: string[][] } | { t: "sign"; left: [string, string]; right: [string, string] };

export function minutesBlocks(m: MinutesModel): Block[] {
  const b: Block[] = [
    { t: "sub", text: m.council.toUpperCase() }, { t: "sub", text: `${m.institution} · An școlar ${m.yearLabel}` },
    { t: "title", text: "PROCES-VERBAL" },
    { t: "sub", text: `al ședinței ${MEETING_TYPE_LABEL[m.meeting.type]?.toLowerCase() ?? ""} din ${fmtDate(m.meeting.startsAt)}` },
    { t: "h", text: "1. Date generale" },
    { t: "p", text: `Titlul ședinței: ${m.meeting.title}` },
    { t: "p", text: `Data și ora: ${dateLine(m)}` },
    { t: "p", text: `Locul și modul de desfășurare: ${m.meeting.location ?? "—"} (${MODE_LABEL[m.meeting.mode]?.toLowerCase() ?? m.meeting.mode})` },
  ];
  if (m.meeting.reason) b.push({ t: "p", text: `Motivul convocării: ${m.meeting.reason}` });
  b.push({ t: "h", text: "2. Prezența și cvorumul" },
    { t: "p", text: `Membri cu drept de vot: ${m.quorum.total}. Cvorum necesar: ${m.quorum.required}. Prezenți: ${m.quorum.present}. Absenți: ${m.quorum.absent}. Fără răspuns: ${m.quorum.pending}. Cvorumul ${m.quorum.met ? "a fost întrunit, ședința fiind statutar constituită" : "nu a fost întrunit"}.` });
  b.push({ t: "p", text: "Prezenți:" });
  b.push(m.present.length ? { t: "ol", items: m.present.map(attLine) } : { t: "p", text: "—" });
  if (m.absent.length) { b.push({ t: "p", text: "Absenți:" }, { t: "ol", items: m.absent.map(attLine) }); }
  if (m.noResponse.length) { b.push({ t: "p", text: "Fără răspuns:" }, { t: "ol", items: m.noResponse.map(attLine) }); }
  b.push({ t: "h", text: "3. Ordinea de zi" });
  b.push(m.agenda.length ? { t: "ol", items: m.agenda } : { t: "p", text: "Nu a fost consemnată o ordine de zi." });
  b.push({ t: "h", text: "4. Desfășurarea ședinței" });
  b.push({ t: "p", text: m.discussions.trim() || "Nu au fost consemnate discuții." });
  if (m.votes.length) {
    b.push({ t: "h", text: "5. Voturi" });
    b.push({ t: "table", head: ["Vot", "Rezultat", "Participare", "Detaliu"], rows: m.votes.map((v) => [`${v.title}\n${v.question}`, v.outcome, v.participation, v.options.map((o) => `${o.label}: ${o.count}`).join("; ")]) });
  }
  const n = m.votes.length ? 6 : 5;
  b.push({ t: "h", text: `${n}. Hotărâri adoptate` });
  if (m.resolutions.length) b.push({ t: "ul", items: m.resolutions.map((r) => `Hotărârea nr. ${r.number}: ${r.text}`) });
  if (m.legacyDecisions?.trim()) b.push({ t: "p", text: m.legacyDecisions.trim() });
  if (!m.resolutions.length && !m.legacyDecisions?.trim()) b.push({ t: "p", text: "Nu au fost adoptate hotărâri." });
  const sg = (x: { name: string; at: string } | null, role: string): [string, string] => x ? [`${role}: ${x.name}`, `Semnat electronic la ${fmtDT(x.at)}`] : [`${role}`, "Nesemnat încă"];
  b.push({ t: "h", text: `${n + 1}. Semnături` });
  b.push({ t: "sign", left: sg(m.signatures.secretary, "Secretar"), right: sg(m.signatures.president, "Președinte") });
  return b;
}

export async function minutesToPdf(m: MinutesModel): Promise<Buffer> {
  const pdfmake = (await import("pdfmake")).default as any;
  const f = path.join(process.cwd(), "node_modules/pdfmake/fonts/Roboto") + path.sep;
  pdfmake.setFonts({ Roboto: { normal: f + "Roboto-Regular.ttf", bold: f + "Roboto-Medium.ttf", italics: f + "Roboto-Italic.ttf", bolditalics: f + "Roboto-MediumItalic.ttf" } });
  pdfmake.setLocalAccessPolicy?.((p: string) => path.resolve(p).startsWith(path.resolve(f)));
  pdfmake.setUrlAccessPolicy?.(() => false);
  const content: any[] = [];
  for (const x of minutesBlocks(m)) {
    if (x.t === "title") content.push({ text: x.text, style: "title" });
    else if (x.t === "sub") content.push({ text: x.text, alignment: "center", color: "#475569", margin: [0, 0, 0, 2] });
    else if (x.t === "h") content.push({ text: x.text, style: "h" });
    else if (x.t === "p") content.push({ text: x.text, margin: [0, 0, 0, 4] });
    else if (x.t === "ol") content.push({ ol: x.items, margin: [0, 0, 0, 6] });
    else if (x.t === "ul") content.push({ ul: x.items, margin: [0, 0, 0, 6] });
    else if (x.t === "table") content.push({ table: { headerRows: 1, widths: ["*", "auto", "auto", "*"], body: [x.head.map((h) => ({ text: h, bold: true, fillColor: "#e2e8f0" })), ...x.rows.map((r) => r.map((c) => ({ text: c })))] }, layout: "lightHorizontalLines", fontSize: 9, margin: [0, 0, 0, 6] });
    else content.push({ columns: [{ stack: [{ text: x.left[0], bold: true }, { text: x.left[1], color: "#475569", fontSize: 9 }] }, { stack: [{ text: x.right[0], bold: true }, { text: x.right[1], color: "#475569", fontSize: 9 }] }], margin: [0, 8, 0, 0] });
  }
  const doc = { pageSize: "A4", pageMargins: [50, 50, 50, 50], defaultStyle: { font: "Roboto", fontSize: 10.5, lineHeight: 1.2 },
    styles: { title: { fontSize: 20, bold: true, alignment: "center", margin: [0, 14, 0, 2] }, h: { fontSize: 12, bold: true, color: "#1d4ed8", margin: [0, 12, 0, 4] } },
    footer: (page: number, count: number) => ({ text: `Proces-verbal – ${m.meeting.title} · pagina ${page} din ${count}`, alignment: "center", fontSize: 8, color: "#94a3b8" }), content };
  return Buffer.from(await pdfmake.createPdf(doc).getBuffer());
}

export async function minutesToDocx(m: MinutesModel): Promise<Buffer> {
  const d = await import("docx");
  const kids: any[] = [];
  const para = (text: string, o: any = {}) => new d.Paragraph({ children: text.split("\n").flatMap((line, i) => [new d.TextRun({ text: line, break: i ? 1 : 0, bold: o.bold, color: o.color, size: o.size })]), alignment: o.align, spacing: { after: 100 }, heading: o.heading });
  for (const x of minutesBlocks(m)) {
    if (x.t === "title") kids.push(para(x.text, { bold: true, size: 40, align: d.AlignmentType.CENTER }));
    else if (x.t === "sub") kids.push(para(x.text, { color: "475569", align: d.AlignmentType.CENTER }));
    else if (x.t === "h") kids.push(para(x.text, { bold: true, size: 26, color: "1D4ED8", heading: d.HeadingLevel.HEADING_2 }));
    else if (x.t === "p") kids.push(para(x.text));
    else if (x.t === "ol") x.items.forEach((it, i) => kids.push(para(`${i + 1}. ${it}`)));
    else if (x.t === "ul") x.items.forEach((it) => kids.push(para(`• ${it}`)));
    else if (x.t === "table") kids.push(new d.Table({ width: { size: 100, type: d.WidthType.PERCENTAGE }, rows: [x.head, ...x.rows].map((r, ri) => new d.TableRow({ tableHeader: ri === 0, children: r.map((c) => new d.TableCell({ children: [para(c, { bold: ri === 0 })] })) })) }));
    else kids.push(new d.Table({ width: { size: 100, type: d.WidthType.PERCENTAGE }, rows: [new d.TableRow({ children: [x.left, x.right].map((s) => new d.TableCell({ borders: { top: { style: d.BorderStyle.NONE, size: 0, color: "FFFFFF" }, bottom: { style: d.BorderStyle.NONE, size: 0, color: "FFFFFF" }, left: { style: d.BorderStyle.NONE, size: 0, color: "FFFFFF" }, right: { style: d.BorderStyle.NONE, size: 0, color: "FFFFFF" } }, children: [para(s[0], { bold: true }), para(s[1], { color: "475569" })] })) })] }));
  }
  const doc = new d.Document({ creator: m.council, title: `Proces-verbal – ${m.meeting.title}`, styles: { default: { document: { run: { font: "Calibri", size: 22 } } } }, sections: [{ children: kids }] });
  return Buffer.from(await d.Packer.toBuffer(doc));
}
