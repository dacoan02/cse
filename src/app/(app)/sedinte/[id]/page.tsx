import { compareByClassThenName } from "@/lib/sort";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, MapPin, Video, FileText } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getMembers, nameMap } from "@/lib/data";
import { Badge, Card, CardHeader, DemoBadge, PageHeader, Table, Td, Th, Alert } from "@/components/ui";
import { QuorumPanel } from "@/components/quorum-panel";
import { MyAttendance, CorrectAttendance } from "@/components/attendance-controls";
import { MeetingActions, AgendaEditor, DocUploader } from "@/components/meeting-actions";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { Comments } from "@/components/comments";
import { ATTENDANCE_LABEL, DOC_CATEGORY_LABEL, MEETING_STATUS_LABEL, MEETING_TYPE_LABEL, MODE_LABEL, VOTE_STATUS_LABEL } from "@/lib/labels";
import { ATTENDANCE_TONE, MEETING_TONE, VOTE_TONE } from "@/lib/tones";
import { formatBytes, formatDateTime, formatTime } from "@/lib/format";
import * as A from "@/app/actions/meetings";
import * as MA from "@/app/actions/minutes";
import { AddResolutionButton, EditResolutionButton, DeleteResolutionButton, MinutesEditor, SignMinutesButton, WithdrawSignatureButton, ProposeMotionButton, MotionToVoteButton, CloseMotionButton, MotionToResolutionButton } from "@/components/minutes-controls";
import type { DocumentRow, Meeting, Vote } from "@/lib/types";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const supabase = await createClient();
  const { data } = await supabase.from("meetings").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const m = data as Meeting;
  const [agendaR, partsR, docsR, votesR, snapR, members, dirR, resR, motR, tplR, minR] = await Promise.all([
    supabase.from("agenda_items").select("*").eq("meeting_id", id).order("position"),
    supabase.from("meeting_participants").select("id,status,responded_at,profile_id,representative_id,delegate_name,response_note,representatives(full_name,classes(name))").eq("meeting_id", id),
    supabase.from("documents").select("*").eq("meeting_id", id).order("created_at"),
    supabase.from("votes").select("*").eq("meeting_id", id).order("starts_at"),
    supabase.from("meeting_attendance_snapshot").select("*").eq("meeting_id", id).order("full_name"),
    getMembers(supabase),
    supabase.from("assembly_directory").select("profile_id,full_name,class_name"),
    supabase.from("resolutions").select("*").eq("meeting_id", id).order("number"),
    supabase.from("motions").select("*").eq("meeting_id", id).order("created_at"),
    s.isLeadership ? supabase.from("agenda_templates").select("id,name,items").order("name") : Promise.resolve({ data: [] }),
    s.canFollow ? supabase.from("meeting_minutes").select("*").eq("meeting_id", id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const dir = new Map(((dirR.data ?? []) as any[]).map((d) => [d.profile_id as string, d]));
  const agenda = agendaR.data ?? [];
  const parts = (partsR.data ?? []) as any[];
  const docs = (docsR.data ?? []) as DocumentRow[];
  const votes = (votesR.data ?? []) as Vote[];
  const snap = (snapR.data ?? []) as any[];
  const canManage = s.can("manage_meetings");
  const names = nameMap(members);
  const resolutions = (resR.data ?? []) as { id: string; number: number; text: string; vote_id: string | null }[];
  const minutes = minR.data as any;
  const motions = (motR.data ?? []) as { id: string; kind: string; title: string; text: string; status: string; vote_id: string | null; resolution_id: string | null; proposed_by: string | null }[];
  const templates = (tplR.data ?? []) as { id: string; name: string; items: string }[];
  const MOTION_STATUS: Record<string, string> = { propusa: "Propusă", la_vot: "La vot", adoptata: "Adoptată", respinsa: "Respinsă", retrasa: "Retrasă" };
  const signed = !!(minutes?.secretary_signed_at || minutes?.president_signed_at);
  const finalized = !!minutes?.document_id;
  const canResolve = canManage && (m.status === "in_progress" || m.status === "held") && !signed;
  const me = parts.find((p) => p.profile_id === s.userId);
  const open = m.status === "published" || m.status === "in_progress";
  const canMotion = m.status === "in_progress" && !s.isObserver && (me || s.isLeadership);
  const showQuorum = m.status !== "draft" && m.status !== "cancelled" && (s.canFollow || !!me);
  const agendaText = agenda.map((a: any) => a.title).join("\n");

  return (
    <>
      <RealtimeRefresh tables={["meetings", "meeting_participants", "motions"]} filter={{ meetings: `id=eq.${id}`, meeting_participants: `meeting_id=eq.${id}`, motions: `meeting_id=eq.${id}` }} />
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-2">{m.title} {m.is_demo && <DemoBadge />}</span>}
        description={<span className="flex flex-wrap items-center gap-2"><Badge tone={MEETING_TONE[m.status]}>{MEETING_STATUS_LABEL[m.status]}</Badge><Badge>{MEETING_TYPE_LABEL[m.meeting_type]}</Badge><Badge>{MODE_LABEL[m.mode]}</Badge>{m.series_id && <Badge>Ședință recurentă</Badge>}</span>}
        actions={<MeetingActions id={id} status={m.status} archived={m.archived} canManage={canManage}
          publish={A.publishMeetingAction.bind(null, id)} start={A.startMeetingAction.bind(null, id)} cancel={A.cancelMeetingAction.bind(null, id)}
          finish={A.finishMeetingAction.bind(null, id)} remove={A.deleteDraftMeetingAction.bind(null, id)} archive={A.archiveMeetingAction.bind(null, id, !m.archived)} />} />

      {m.status === "cancelled" && <div className="mb-4"><Alert tone="error" title="Ședința a fost anulată">{m.cancelled_reason ?? "Nu a fost indicat un motiv."}</Alert></div>}
      {m.status === "draft" && <div className="mb-4"><Alert tone="warn">Aceasta este o ciornă. Participanții nu au fost notificați și nu o văd.</Alert></div>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Detalii" />
            <dl className="grid gap-4 p-5 text-sm sm:grid-cols-2">
              <Item label="Data și ora">{formatDateTime(m.starts_at)}{m.expected_end_at && <> – {formatTime(m.expected_end_at)}</>}</Item>
              <Item label="Locația"><span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4 text-muted" aria-hidden />{m.location ?? "—"}</span></Item>
              {m.online_link && <Item label="Participare online"><a href={m.online_link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand hover:underline"><Video className="h-4 w-4" aria-hidden />Deschide linkul</a></Item>}
              <Item label="Motivul convocării" wide>{m.reason ?? "—"}</Item>
              {m.description && <Item label="Descriere" wide><span className="whitespace-pre-line">{m.description}</span></Item>}
              {m.started_at && <Item label="Început efectiv">{formatDateTime(m.started_at)}</Item>}
              {m.ended_at && <Item label="Încheiată">{formatDateTime(m.ended_at)}</Item>}
            </dl>
          </Card>

          <Card>
            <CardHeader title="Ordinea de zi" action={(s.can("edit_agenda") || canManage) && open || (s.can("edit_agenda") && m.status === "draft") ? <AgendaEditor agenda={agendaText} action={A.saveAgendaAction.bind(null, id)} canNotify={open} templates={templates} /> : undefined} />
            <div className="p-5">{agenda.length === 0 ? <p className="text-sm text-muted">Ordinea de zi nu a fost încă publicată.</p> :
              <ol className="list-decimal space-y-1.5 pl-5 text-sm">{agenda.map((a: any) => <li key={a.id}>{a.title}</li>)}</ol>}</div>
          </Card>

          <Card>
            <CardHeader title="Documente" subtitle="Convocator, anexe, procesul-verbal" action={s.can("manage_documents") && m.status !== "draft" || s.can("manage_documents") ? <DocUploader action={A.uploadMeetingDocAction.bind(null, id)} secretaryPv={m.status === "held"} /> : undefined} />
            <ul className="divide-y divide-line">
              {docs.length === 0 && <li className="p-5 text-sm text-muted">Niciun document atașat.</li>}
              {docs.map((d) => (
                <li key={d.id} className="flex items-center gap-3 px-5 py-3">
                  <FileText className="h-5 w-5 shrink-0 text-muted" aria-hidden />
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{d.title}</p><p className="text-xs text-muted">{DOC_CATEGORY_LABEL[d.category]} · {d.file_name} {formatBytes(d.size_bytes) && `· ${formatBytes(d.size_bytes)}`}</p></div>
                  <a href={`/api/documente/${d.id}`} className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-sm hover:bg-surface2"><Download className="h-4 w-4" aria-hidden />Descarcă</a>
                </li>
              ))}
            </ul>
          </Card>

          {votes.length > 0 && <Card>
            <CardHeader title="Voturi desfășurate" />
            <ul className="divide-y divide-line">{votes.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <Link href={`/voturi/${v.id}`} className="font-medium text-brand hover:underline">{v.title}</Link>
                <span className="flex items-center gap-2">{v.result?.outcome && <span className="text-muted">{v.result.outcome}</span>}<Badge tone={VOTE_TONE[v.status]}>{VOTE_STATUS_LABEL[v.status]}</Badge></span>
              </li>))}</ul>
          </Card>}

          {(m.status === "in_progress" || (m.status === "held" && motions.length > 0)) && <Card>
            <CardHeader title="Moțiuni și amendamente" subtitle="Propuse în timpul ședinței; organizatorul le poate pune la vot pe loc." action={canMotion ? <ProposeMotionButton action={MA.proposeMotionAction.bind(null, id)} /> : undefined} />
            <ul className="divide-y divide-line">
              {motions.length === 0 && <li className="p-5 text-sm text-muted">Nicio propunere până acum.</li>}
              {motions.map((mo) => (
                <li key={mo.id} className="space-y-1 px-5 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2"><Badge>{mo.kind === "motiune" ? "Moțiune" : "Amendament"}</Badge><span className="font-medium">{mo.title}</span><Badge tone={mo.status === "adoptata" ? "ok" : mo.status === "respinsa" ? "bad" : mo.status === "la_vot" ? "brand" : "neutral"}>{MOTION_STATUS[mo.status]}</Badge>{mo.proposed_by && <span className="text-xs text-muted">propusă de {names[mo.proposed_by] ?? dir.get(mo.proposed_by)?.full_name ?? "un participant"}</span>}</div>
                  <p className="whitespace-pre-line text-muted">{mo.text}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {mo.status === "propusa" && canManage && m.status === "in_progress" && <MotionToVoteButton action={MA.motionToVoteAction.bind(null, mo.id)} />}
                    {mo.status === "propusa" && (canManage || mo.proposed_by === s.userId) && <CloseMotionButton action={MA.closeMotionAction.bind(null, mo.id)} />}
                    {mo.vote_id && <Link href={`/voturi/${mo.vote_id}`} className="text-brand hover:underline">Vezi votul</Link>}
                    {mo.status === "adoptata" && !mo.resolution_id && canResolve && <MotionToResolutionButton action={MA.motionToResolutionAction.bind(null, mo.id)} />}
                    {mo.resolution_id && <span className="text-xs text-muted">Consemnată ca hotărâre</span>}
                  </div>
                </li>))}
            </ul>
          </Card>}

          {(m.status === "held" || m.status === "in_progress") && <Card>
            <CardHeader title="Hotărâri adoptate" subtitle="Numerotate automat în ordinea adoptării, pe an școlar." action={canResolve ? <AddResolutionButton action={MA.addResolutionAction.bind(null, id)} votes={votes.map((v) => ({ id: v.id, title: v.title }))} /> : undefined} />
            <ul className="divide-y divide-line">
              {resolutions.map((r) => (
                <li key={r.id} className="flex items-start gap-3 px-5 py-3 text-sm">
                  <span className="mt-0.5 shrink-0 rounded-md bg-surface2 px-2 py-0.5 text-xs font-semibold tabular-nums">Nr. {r.number}</span>
                  <p className="min-w-0 flex-1 whitespace-pre-line">{r.text}</p>
                  {canResolve && <div className="flex shrink-0"><EditResolutionButton action={MA.updateResolutionAction.bind(null, r.id)} text={r.text} /><DeleteResolutionButton action={MA.deleteResolutionAction.bind(null, r.id)} number={r.number} /></div>}
                </li>))}
              {resolutions.length === 0 && !m.decisions && <li className="p-5 text-sm text-muted">Nu au fost consemnate hotărâri.</li>}
              {m.decisions && <li className="px-5 py-3 text-sm"><p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Alte decizii consemnate la încheiere</p><p className="whitespace-pre-line">{m.decisions}</p></li>}
            </ul>
          </Card>}

          {s.canFollow && (m.status === "held" || m.status === "in_progress") && <Card>
            <CardHeader title="Proces-verbal" subtitle="Generat automat din prezență, ordinea de zi, voturi și hotărâri."
              action={canManage || s.can("manage_documents") ? (m.status === "held" || m.status === "in_progress") && !signed ? <MinutesEditor action={MA.saveMinutesAction.bind(null, id)} value={minutes?.discussions ?? ""} /> : undefined : undefined} />
            <div className="space-y-4 p-5 text-sm">
              {minutes?.discussions ? <p className="whitespace-pre-line text-muted">{minutes.discussions}</p> : <p className="text-muted">Desfășurarea ședinței nu a fost încă redactată (opțional).</p>}
              <div className="flex flex-wrap gap-2">
                <a href={`/api/pv/${id}?format=pdf`} className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 hover:bg-surface2"><Download className="h-4 w-4" aria-hidden />Descarcă PDF</a>
                <a href={`/api/pv/${id}?format=docx`} className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 hover:bg-surface2"><Download className="h-4 w-4" aria-hidden />Descarcă Word</a>
              </div>
              {m.status === "held" && <div className="grid gap-3 sm:grid-cols-2">
                {([["Secretar", "secretary", "secretar"], ["Președinte", "president", "presedinte"]] as const).map(([label, key, role]) => {
                  const at = minutes?.[`${key}_signed_at`] as string | null; const by = minutes?.[`${key}_signed_by`] as string | null;
                  const mine = s.profile.role === role;
                  return (
                    <div key={key} className="rounded-xl border border-line p-3">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
                      {at ? <p className="mt-1 font-medium">{names[by ?? ""] ?? label}<span className="block text-xs font-normal text-muted">semnat electronic la {formatDateTime(at)}</span></p> : <p className="mt-1 text-muted">Nesemnat încă</p>}
                      <div className="mt-2 flex gap-2">
                        {!at && mine && !finalized && <SignMinutesButton action={MA.signMinutesAction.bind(null, id)} label="Semnează" />}
                        {at && by === s.userId && !finalized && <WithdrawSignatureButton action={MA.withdrawMinutesSignatureAction.bind(null, id)} />}
                      </div>
                    </div>);
                })}
              </div>}
              {finalized && <Alert tone="success" title="Proces-verbal semnat de ambele părți">Versiunea oficială (PDF) a fost arhivată în documentele ședinței și participanții au fost anunțați.</Alert>}
              {m.status === "in_progress" && <p className="text-xs text-muted">Procesul-verbal se semnează după încheierea ședinței.</p>}
            </div>
          </Card>}
        </div>

        <div className="space-y-6">
          {me && open && <Card className="p-5">
            <h2 className="mb-3 text-base font-semibold">Prezența ta</h2>
            <MyAttendance key={`${me.status}-${me.delegate_name}`} status={me.status} delegate={me.delegate_name} note={me.response_note} locked={false} respond={A.setAttendanceAction.bind(null, id)} />
          </Card>}
          {me && !open && m.status === "held" && <Card className="p-5"><h2 className="mb-2 text-base font-semibold">Prezența ta</h2><Badge tone={ATTENDANCE_TONE[me.status]}>{ATTENDANCE_LABEL[me.status]}</Badge>{me.delegate_name && <p className="mt-2 text-sm">Delegat: <span className="font-medium">{me.delegate_name}</span></p>}</Card>}
          {showQuorum && <QuorumPanel total={m.q_total} required={m.q_required} present={m.q_present} absent={m.q_absent} pending={m.q_pending} met={m.q_met} final={m.status === "held"} />}
        </div>
      </div>

      {s.canFollow && m.status !== "draft" && m.status !== "cancelled" && (
        <Card className="mt-6">
          <CardHeader title={m.status === "held" ? "Situația finală a prezenței" : "Participanți"} subtitle={m.status === "held" ? "Păstrată în arhivă la încheierea ședinței. Organizatorul o poate corecta și după încheiere; fiecare corecție rămâne în jurnalul de activitate." : "Se actualizează în timp real."} />
          <Table>
            <thead><tr><Th>Nr.</Th><Th>Nume</Th><Th>Clasa</Th><Th>Stare</Th><Th>Delegat</Th>{(open || m.status === "held") && s.can("manage_attendance") && <Th>Corectare (organizator)</Th>}</tr></thead>
            <tbody>
              {(m.status === "held" && snap.length > 0
                ? snap.map((p, i) => ({ key: p.id, i, name: p.full_name, cls: p.class_name, status: p.status, delegate: (p.delegate_name ?? null) as string | null, pid: null as string | null, sid: p.id as string | null }))
                    .sort(compareByClassThenName)
                : parts.map((p, i) => ({ key: p.id, i, name: p.representatives?.full_name ?? dir.get(p.profile_id)?.full_name ?? names[p.profile_id] ?? "—", cls: p.representatives?.classes?.name ?? dir.get(p.profile_id)?.class_name ?? "Conducere", status: p.status, delegate: (p.delegate_name ?? null) as string | null, pid: p.id as string, sid: null as string | null }))
                  .sort(compareByClassThenName)
              ).map((p, i) => (
                <tr key={p.key}>
                  <Td className="tabular-nums text-muted">{i + 1}</Td><Td className="font-medium">{p.name}</Td><Td>{p.cls}</Td>
                  <Td><Badge tone={ATTENDANCE_TONE[p.status]}>{ATTENDANCE_LABEL[p.status]}</Badge></Td>
                  <Td>{p.delegate ?? <span className="text-muted">—</span>}</Td>
                  {(open || m.status === "held") && s.can("manage_attendance") && <Td>
                    {p.pid && <CorrectAttendance present={A.setAttendanceForAction.bind(null, p.pid, "present")} absent={A.setAttendanceForAction.bind(null, p.pid, "absent")} reset={A.setAttendanceForAction.bind(null, p.pid, "no_response")} />}
                    {p.sid && <CorrectAttendance present={A.setAttendanceHeldAction.bind(null, p.sid, "present")} absent={A.setAttendanceHeldAction.bind(null, p.sid, "absent")} reset={A.setAttendanceHeldAction.bind(null, p.sid, "no_response")} />}
                  </Td>}
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
      {m.status !== "draft" && (s.canFollow || me) && <Comments type="meeting" id={id} session={s} />}
    </>
  );
}

function Item({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return <div className={wide ? "sm:col-span-2" : ""}><dt className="text-xs font-medium uppercase tracking-wide text-muted">{label}</dt><dd className="mt-0.5">{children}</dd></div>;
}
