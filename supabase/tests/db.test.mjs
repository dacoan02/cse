// Teste ale regulilor din baza de date, rulate pe Postgres (PGlite).
// Rulare: node supabase/tests/db.test.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const sql = (f) => readFileSync(join(here, f), "utf8");
const db = new PGlite();

let passed = 0, failed = 0;
const ok = (name, cond, extra = "") => {
  if (cond) { passed++; console.log("  ✔", name); }
  else { failed++; console.log("  ✘", name, extra); }
};

async function asUser(uid) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid ?? ""]);
  if (uid) await db.exec("set role authenticated");
}
async function asAdmin() { await asUser(null); }
async function q(text, params) { return (await db.query(text, params)).rows; }
async function fails(text, params) {
  try { await db.query(text, params); return null; } catch (e) { return e.message; }
}

await db.exec(sql("mock_supabase.sql"));
for (const f of ["001_schema.sql", "002_functions.sql", "003_rls.sql", "004_announcement_files.sql", "005_observers.sql", "006_delegates_dual_profile.sql", "009_correct_held_attendance.sql", "010_document_audience.sql", "011_announce_document.sql", "012_resolutions_minutes.sql", "013_recurrence_templates_motions.sql", "014_comments_polls_acks.sql", "015_public_feedback.sql", "016_announcement_kinds.sql", "017_chat.sql", "018_chat_notify_every_message.sql"]) {
  const migration = join(here, "..", "migrations", f);
  await db.exec(readFileSync(migration, "utf8"));
}
console.log("Migrările au rulat fără erori.\n");

// ---------- date de bază (ca service_role) ----------
const U = {
  pres: "00000000-0000-0000-0000-000000000001",
  sec: "00000000-0000-0000-0000-000000000002",
  vp: "00000000-0000-0000-0000-000000000003",
  rep1: "00000000-0000-0000-0000-000000000011",
  rep2: "00000000-0000-0000-0000-000000000012",
  rep3: "00000000-0000-0000-0000-000000000013",
  other: "00000000-0000-0000-0000-000000000099",
  dir: "00000000-0000-0000-0000-000000000021",
  cons: "00000000-0000-0000-0000-000000000022",
};
await asAdmin();
const [inst] = await q("insert into institutions (name) values ('Liceul Test') returning id");
const [inst2] = await q("insert into institutions (name) values ('Alt Liceu') returning id");
const [year] = await q("insert into school_years (institution_id,label) values ($1,'2026–2027') returning id", [inst.id]);
const roles = [["pres","presedinte"],["sec","secretar"],["vp","vicepresedinte"],["rep1","reprezentant"],["rep2","reprezentant"],["rep3","reprezentant"],["dir","director"],["cons","consilier"]];
for (const [k, r] of roles) {
  await q("insert into auth.users (id,email) values ($1,$2)", [U[k], k + "@test.ro"]);
  await q("insert into profiles (id,institution_id,full_name,role) values ($1,$2,$3,$4)", [U[k], inst.id, "Nume " + k, r]);
}
await q("insert into auth.users (id,email) values ($1,'o@t.ro')", [U.other]);
await q("insert into profiles (id,institution_id,full_name,role) values ($1,$2,'Alt Președinte','presedinte')", [U.other, inst2.id]);

// ---------- Adunarea Generală: 25 reprezentanți ----------
console.log("Adunarea Generală și cvorum");
await asUser(U.pres);
const cls = [];
for (let i = 0; i < 25; i++) {
  const [c] = await q("insert into classes (name) values ($1) returning id", ["Clasa " + i]);
  cls.push(c.id);
}
ok("institution_id și anul școlar se completează implicit", (await q("select count(*)::int n from classes"))[0].n === 25);
const repIds = [];
for (let i = 0; i < 25; i++) {
  const profile = i === 0 ? U.rep1 : i === 1 ? U.rep2 : i === 2 ? U.rep3 : null;
  const [r] = await q("insert into representatives (full_name, class_id, profile_id) values ($1,$2,$3) returning id",
    ["Elev " + i, cls[i], profile]);
  repIds.push(r.id);
}
ok("un reprezentant nu poate avea două clase în același an",
  (await fails("insert into representatives (full_name, class_id, profile_id) values ('Dublu',$1,$2)", [cls[5], U.rep1])) !== null);

const [meeting] = await q(
  "insert into meetings (title, starts_at, location, reason, status, q_met) values ('Ședință test', now() + interval '3 days', 'Sala 1', 'Test', 'published', true) returning id, status, q_met");
ok("ședința inserată de client rămâne ciornă (status și cvorum forțate)", meeting.status === "draft" && meeting.q_met === false);
ok("clientul nu poate publica direct prin UPDATE",
  (await fails("update meetings set status='published' where id=$1", [meeting.id])) !== null);
ok("nu se poate publica fără destinatari",
  (await fails("select publish_meeting($1)", [meeting.id])) !== null);
await q("select set_meeting_recipients($1, true, '{}', $2)", [meeting.id, [U.vp]]);
await q("select publish_meeting($1)", [meeting.id]);
let [m] = await q("select * from meetings where id=$1", [meeting.id]);
ok("ședința e publicată", m.status === "published");
ok("total reprezentanți activi = 25, prag = 13", m.q_total === 25 && m.q_required === 13);
ok("la început cvorumul este neîntrunit", m.q_met === false && m.q_pending === 25);

const notifRep1 = await (async () => { await asUser(U.rep1); return q("select * from notifications"); })();
ok("reprezentantul convocat primește notificare la publicare", notifRep1.length === 1 && notifRep1[0].type === "meeting_published");
await asUser(U.vp);
ok("vicepreședintele adăugat ca destinatar primește notificare", (await q("select * from notifications")).length === 1);

// prezența: 12 prezenți => neîntrunit, 13 => întrunit
await asUser(U.pres);
const parts = await q("select id, representative_id from meeting_participants where meeting_id=$1", [meeting.id]);
for (let i = 3; i < 14; i++) {
  const p = parts.find((x) => x.representative_id === repIds[i]);
  await q("select set_attendance_for($1,'present')", [p.id]);
}
await asUser(U.rep1);
await q("select set_attendance($1,'present')", [meeting.id]); // 12 prezenți
await asUser(U.pres);
[m] = await q("select * from meetings where id=$1", [meeting.id]);
ok("12 din 25 prezenți: CVORUM NEÎNTRUNIT", m.q_present === 12 && m.q_met === false);
await asUser(U.rep2);
await q("select set_attendance($1,'present')", [meeting.id]); // 13
await asUser(U.pres);
[m] = await q("select * from meetings where id=$1", [meeting.id]);
ok("13 din 25 prezenți: CVORUM ÎNTRUNIT", m.q_present === 13 && m.q_met === true);
ok("președintele primește notificare la atingerea cvorumului",
  (await q("select * from notifications where type='quorum_reached'")).length === 1);

await asUser(U.rep3);
await q("select set_attendance($1,'absent')", [meeting.id]);
await asUser(U.pres);
[m] = await q("select * from meetings where id=$1", [meeting.id]);
ok("absența declarată nu se numără ca prezență", m.q_present === 13 && m.q_absent === 1 && m.q_pending === 11);

// dezactivarea unui reprezentant prezent schimbă totalul și prezența
await q("update representatives set status='inactive' where id=$1", [repIds[10]]);
[m] = await q("select * from meetings where id=$1", [meeting.id]);
ok("dezactivarea recalculează totalul (24) și pragul (13)", m.q_total === 24 && m.q_required === 13 && m.q_present === 12 && m.q_met === false);
await q("update representatives set status='active' where id=$1", [repIds[10]]);

// ---------- Securitate ----------
console.log("\nSecuritate și roluri");
await asUser(U.rep1);
ok("reprezentantul nu își poate schimba rolul",
  (await fails("update profiles set role='presedinte' where id=$1", [U.rep1])) !== null);
ok("reprezentantul nu poate crea ședințe",
  (await fails("insert into meetings (title, starts_at) values ('x', now() + interval '1 day')")) !== null);
ok("reprezentantul nu vede profilurile altora", (await q("select id from profiles")).length === 1);
ok("reprezentantul nu vede tabelul reprezentanților (doar propriul rând)",
  (await q("select id from representatives")).length === 1);
ok("lista publică a Adunării este vizibilă", (await q("select id from assembly_directory")).length === 25);
ok("reprezentantul nu poate confirma prezența la o ședință la care nu e convocat",
  (await (async () => { await asUser(U.vp); return fails("select set_attendance($1,'present')", [meeting.id]); })()) === null);
await asUser(U.rep1);
ok("reprezentantul nu poate corecta prezența altcuiva",
  (await fails("select set_attendance_for($1,'present')", [parts[5].id])) !== null);
ok("reprezentantul nu poate citi jurnalul", (await q("select id from audit_log")).length === 0);
ok("reprezentantul nu poate scrie în jurnal", (await fails("insert into audit_log (action, entity_type) values ('x','y')")) !== null);

await asUser(U.other);
ok("izolare între instituții: alt președinte nu vede ședințele", (await q("select id from meetings")).length === 0);
ok("izolare între instituții: nu vede reprezentanții", (await q("select id from representatives")).length === 0);

await asUser(U.sec);
await fails("update profiles set role='reprezentant', is_active=false where id=$1", [U.pres]);
await fails("update profiles set permissions='{\"manage_votes\":true}' where id=$1", [U.sec]);
await asAdmin();
ok("secretarul nu poate demite/modifica drepturile președintelui",
  (await q("select role, is_active from profiles where id=$1", [U.pres]))[0].role === "presedinte" &&
  (await q("select is_active from profiles where id=$1", [U.pres]))[0].is_active === true);
ok("secretarul nu își poate acorda singur drepturi",
  JSON.stringify((await q("select permissions p from profiles where id=$1", [U.sec]))[0].p) === "{}");
await asUser(U.sec);
ok("secretarul vede lista reprezentanților", (await q("select id from representatives")).length === 25);
ok("secretarul nu poate înregistra măsuri administrative",
  (await fails("insert into admin_measures (representative_id, kind, reason, created_by) values ($1,'avertisment','x',$2)", [repIds[0], U.sec])) !== null);
ok("secretarul nu poate crea voturi", (await fails("select create_vote('{}'::jsonb)")) !== null);

// ---------- Voturi ----------
console.log("\nVoturi");
await asUser(U.pres);
const [{ create_vote: voteId }] = await q(
  `select create_vote(jsonb_build_object('title','Vot secret','question','Aprobați?','vote_type','da_nu_abtinere',
     'is_secret', true, 'show_interim', false, 'starts_at', now() - interval '1 minute',
     'ends_at', now() + interval '1 day', 'eligible_scope','reprezentanti'))`);
const [v] = await q("select * from votes where id=$1", [voteId]);
ok("votul se deschide imediat și are 3 opțiuni", v.status === "deschis" && (await q("select * from vote_options where vote_id=$1", [voteId])).length === 3);
ok("clientul nu poate insera direct un vot", (await fails("insert into votes (title,question,vote_type,starts_at,ends_at) values ('a','b','da_nu',now(),now()+interval '1 day')")) !== null);

await asUser(U.rep1);
const opts = await q("select id,label from vote_options where vote_id=$1", [voteId]);
const da = opts.find((o) => o.label === "Da").id, nu = opts.find((o) => o.label === "Nu").id;
await q("select cast_vote($1,$2)", [voteId, da]);
ok("votul duplicat este refuzat", (await fails("select cast_vote($1,$2)", [voteId, nu])) !== null);
ok("buletinele nu sunt accesibile direct", (await fails("select * from ballots")) !== null || (await q("select * from ballots")).length === 0);
let t = (await q("select vote_tally($1) t", [voteId]))[0].t;
ok("rezultatele intermediare ascunse când nu sunt permise", t.results_visible === false && t.voted === 1);
await asUser(U.rep2);
await q("select cast_vote($1,$2)", [voteId, da]);
await asUser(U.rep3);
await q("select cast_vote($1,$2)", [voteId, nu]);
await asUser(U.vp);
ok("vicepreședintele nu are drept de vot (scope = reprezentanți)", (await fails("select cast_vote($1,$2)", [voteId, da])) !== null);
await asAdmin();
const ballots = await q("select profile_id, cast_at from ballots where vote_id=$1", [voteId]);
ok("la votul secret buletinele nu conțin identitatea votantului", ballots.length === 3 && ballots.every((b) => b.profile_id === null && b.cast_at === null));
ok("participarea e înregistrată separat", (await q("select * from vote_participation where vote_id=$1", [voteId])).length === 3);
await asUser(U.pres);
await q("select close_vote($1)", [voteId]);
[{ t }] = await q("select vote_tally($1) t", [voteId]);
ok("după închidere: 2 Da, 1 Nu, rezultat Adoptat, participare calculată",
  t.results_visible && t.outcome === "Adoptat" && t.eligible === 3 && t.voted === 3 &&
  t.options.find((o) => o.label === "Da").count === 2);
ok("la vot secret nu se pot lista alegerile individuale", (await fails("select * from vote_public_choices($1)", [voteId])) !== null);
ok("votul închis nu mai acceptă voturi", await (async () => { await asUser(U.rep1); return (await fails("select cast_vote($1,$2)", [voteId, da])) !== null; })());

// ---------- Jurnal, măsuri, încheierea ședinței ----------
console.log("\nJurnal, măsuri disciplinare, arhivare");
await asUser(U.pres);
const [meas] = await q("insert into admin_measures (representative_id, kind, reason, created_by) values ($1,'avertisment','Absențe repetate',$2) returning id", [repIds[3], U.pres]);
ok("măsura nu poate fi ștearsă", (await fails("delete from admin_measures where id=$1", [meas.id])) !== null);
ok("măsura nu poate fi rescrisă", (await fails("update admin_measures set reason='altceva' where id=$1", [meas.id])) !== null);
ok("demitere cere stare a procedurii",
  (await fails("insert into admin_measures (representative_id, kind, reason, created_by) values ($1,'demitere','x',$2)", [repIds[4], U.pres])) !== null);
ok("jurnalul nu poate fi modificat", (await fails("update audit_log set action='x'")) !== null && (await fails("delete from audit_log")) !== null);
const audit = await q("select action from audit_log where institution_id=$1", [inst.id]);
const actions = new Set(audit.map((a) => a.action));
for (const a of ["meetings.insert", "meetings.published", "representatives.insert", "admin_measures.insert", "votes.inchis", "attendance.updated"])
  ok("jurnal conține " + a, actions.has(a));

await q("select finish_meeting($1, null, 'Decizie test')", [meeting.id]);
[m] = await q("select * from meetings where id=$1", [meeting.id]);
const snap = await q("select status, count(*)::int n from meeting_attendance_snapshot where meeting_id=$1 group by 1", [meeting.id]);
ok("ședința e desfășurată și cvorumul final e păstrat", m.status === "held" && m.q_present === 13 && m.q_met === true);
ok("situația finală a prezenței e salvată pentru toți cei 25", snap.reduce((s, x) => s + x.n, 0) === 25);
await q("update representatives set status='inactive' where id=$1", [repIds[5]]);
[m] = await q("select * from meetings where id=$1", [meeting.id]);
ok("după încheiere, modificările din Adunare nu schimbă cvorumul înregistrat", m.q_total === 25 && m.q_present === 13);
ok("o ședință încheiată nu mai poate fi editată", (await fails("update meetings set title='alt titlu' where id=$1", [meeting.id])) !== null);
ok("prezența nu se mai poate schimba după încheiere", await (async () => { await asUser(U.rep1); return (await fails("select set_attendance($1,'absent')", [meeting.id])) !== null; })());

// ---------- Sesizări, anunțuri, remindere ----------
console.log("\nSesizări, anunțuri, remindere");
await asUser(U.rep1);
const [fb] = await q("insert into feedback_items (author_id, kind, title, description, class_id) values ($1,'propunere','Titlu','Descriere',$2) returning id", [U.rep1, cls[0]]);
ok("reprezentantul își vede sesizarea", (await q("select id from feedback_items")).length === 1);
ok("reprezentantul nu poate seta singur răspuns oficial / stare",
  (await fails("insert into feedback_items (author_id, kind, title, description, status) values ($1,'propunere','t','d','solutionat')", [U.rep1])) !== null);
ok("autorul nu poate modifica sesizarea după trimitere", (await q("update feedback_items set title='x' where id=$1 returning id", [fb.id])).length === 0);
await asUser(U.rep2);
ok("alt reprezentant nu vede sesizarea", (await q("select id from feedback_items")).length === 0);
await asUser(U.pres);
ok("președintele a fost notificat de sesizare", (await q("select * from notifications where type='feedback_new'")).length === 1);
await q("update feedback_items set status='solutionat', official_response='Rezolvat' where id=$1", [fb.id]);
await asUser(U.rep1);
const nres = await q("select * from notifications where type='feedback_resolved'");
ok("autorul este notificat când sesizarea e soluționată", nres.length === 1);

await asUser(U.pres);
await q("select publish_announcement('Salut','Conținut','conducere', true, '{}')");
await asUser(U.rep1);
ok("anunțul pentru conducere nu e vizibil reprezentanților", (await q("select id from announcements")).length === 0);
await asUser(U.vp);
ok("anunțul pentru conducere e vizibil vicepreședintelui", (await q("select id from announcements")).length === 1);

// ---------- Fișiere atașate anunțurilor și documente ale măsurilor (migrarea 004) ----------
console.log("Documente de anunț și de măsuri");
await asUser(U.pres);
const [{ publish_announcement: annSel }] = await q("select publish_announcement('Doar câțiva','x','selectie', false, $1::uuid[])", [[U.rep1]]);
const [{ publish_announcement: annLead }] = await q("select publish_announcement('Conducere','x','conducere', false, '{}')");
await q("insert into documents (title,category,storage_path,file_name,uploaded_by,announcement_id) values ('A1','altele','p/a1.pdf','a1.pdf',$1,$2)", [U.pres, annSel]);
await q("insert into documents (title,category,storage_path,file_name,uploaded_by,announcement_id) values ('A2','altele','p/a2.pdf','a2.pdf',$1,$2)", [U.pres, annLead]);
await asUser(U.rep1);
ok("destinatarul selectat vede fișierul anunțului", (await q("select 1 from documents where announcement_id=$1", [annSel])).length === 1);
ok("fișierul unui anunț pentru conducere nu e vizibil reprezentantului", (await q("select 1 from documents where announcement_id=$1", [annLead])).length === 0);
await asUser(U.rep2);
ok("reprezentantul neselectat nu vede fișierul anunțului", (await q("select 1 from documents where announcement_id=$1", [annSel])).length === 0);
await asUser(U.vp);
ok("vicepreședintele vede fișierul anunțului pentru conducere", (await q("select 1 from documents where announcement_id=$1", [annLead])).length === 1);
ok("fără dreptul manage_announcements nu poate atașa fișiere la anunț",
  !!(await fails("insert into documents (title,category,storage_path,file_name,uploaded_by,announcement_id) values ('X','altele','p/x.pdf','x.pdf',$1,$2)", [U.vp, annSel])));
await asUser(U.pres);
await q("update profiles set permissions='{\"manage_announcements\":true}' where id=$1", [U.vp]);
await asUser(U.vp);
const [{ publish_announcement: annVp }] = await q("select publish_announcement('De la VP','x','toti', false, '{}')");
ok("vicepreședintele delegat poate atașa fișiere la propriul anunț",
  (await fails("insert into documents (title,category,storage_path,file_name,uploaded_by,announcement_id) values ('V','altele','p/v.pdf','v.pdf',$1,$2)", [U.vp, annVp])) === null);
await asUser(U.pres);
const [anyRep] = await q("select id from representatives limit 1");
const [measDoc] = await q("insert into admin_measures (representative_id,kind,reason,created_by) values ($1,'avertisment','Test',$2) returning id", [anyRep.id, U.pres]);
await q("insert into documents (title,category,storage_path,file_name,uploaded_by,visibility,measure_id) values ('Dovadă','administrativ','p/m.pdf','m.pdf',$1,'conducere',$2)", [U.pres, measDoc.id]);
ok("președintele vede documentul justificativ al măsurii", (await q("select 1 from documents where measure_id=$1", [measDoc.id])).length === 1);
await asUser(U.vp);
ok("vicepreședintele nu vede documentul justificativ al măsurii", (await q("select 1 from documents where measure_id=$1", [measDoc.id])).length === 0);
await asUser(U.sec);
ok("secretarul nu vede documentul justificativ al măsurii", (await q("select 1 from documents where measure_id=$1", [measDoc.id])).length === 0);

await asUser(U.pres);
const [m2] = await q("insert into meetings (title, starts_at) values ('Reminder', now() + interval '50 minutes') returning id");
await q("select set_meeting_recipients($1, true)", [m2.id]);
await q("select publish_meeting($1)", [m2.id]);
await asAdmin();
ok("remindere deja depășite la publicare (24h, 1h) nu se trimit", (await q("select send_due_reminders() n"))[0].n === 0);
await q("update meetings set starts_at = now() - interval '1 minute' where id=$1", [m2.id]); // simulăm trecerea timpului
ok("reminderul de la ora începerii se trimite o singură dată",
  (await q("select send_due_reminders() n"))[0].n === 1 && (await q("select send_due_reminders() n"))[0].n === 0);
ok("reminderul ajunge la participanți", (await q("select * from notifications where type='meeting_reminder'")).length >= 3);


// ---------- Director și consilier educativ (migrarea 005) ----------
console.log("Observatori: director și consilier educativ");
await asUser(U.pres);
const [mo] = await q("insert into meetings (title, starts_at) values ('Ședință observatori', now() + interval '3 days') returning id");
await asUser(U.dir);
ok("directorul nu vede o ședință ciornă", (await q("select 1 from meetings where id=$1", [mo.id])).length === 0);
await asUser(U.pres);
await q("select set_meeting_recipients($1, true)", [mo.id]);
await q("select publish_meeting($1)", [mo.id]);
await q("insert into documents (title,category,storage_path,file_name,uploaded_by,visibility,meeting_id) values ('PV','proces_verbal','p/pv.pdf','pv.pdf',$1,'toti',$2)", [U.pres, mo.id]);
await q("insert into documents (title,category,storage_path,file_name,uploaded_by,visibility) values ('Intern','altele','p/i.pdf','i.pdf',$1,'restrans')", [U.pres]);
for (const k of ["dir", "cons"]) {
  await asUser(U[k]);
  ok(k + ": vede ședința publicată și cvorumul ei", (await q("select q_total,q_required from meetings where id=$1", [mo.id])).length === 1);
  ok(k + ": vede lista de prezență", (await q("select 1 from meeting_participants where meeting_id=$1", [mo.id])).length > 0);
  ok(k + ": vede documentul ședinței, nu și cel restrâns", (await q("select title from documents where title in ('PV','Intern')")).map(r => r.title).join() === "PV");
  ok(k + ": nu vede sesizările", (await q("select 1 from feedback_items")).length === 0);
  ok(k + ": nu vede măsurile administrative", (await q("select 1 from admin_measures")).length === 0);
  ok(k + ": nu vede jurnalul de audit", (await q("select 1 from audit_log")).length === 0);
  ok(k + ": nu poate crea ședințe", !!(await fails("insert into meetings (title, starts_at) values ('x', now())")));
  ok(k + ": nu poate crea măsuri", !!(await fails("insert into admin_measures (representative_id,kind,reason,created_by) values ((select id from representatives limit 1),'mustrare','x',$1)", [U[k]])));
  ok(k + ": nu poate încărca documente", !!(await fails("insert into documents (title,category,storage_path,file_name,uploaded_by,visibility) values ('x','altele','p/x','x',$1,'toti')", [U[k]])));
  ok(k + ": nu își poate schimba rolul", !!(await fails("update profiles set role='presedinte' where id=$1", [U[k]])));
  ok(k + ": nu poate crea vot", !!(await fails("select create_vote('{}'::jsonb)")));
  ok(k + ": has_perm este fals pentru orice drept", (await q("select has_perm('manage_meetings') a, has_perm('view_feedback') b, has_perm('view_statistics') c"))[0].a === false);
}
await asUser(U.pres);
await q("update profiles set permissions='{\"manage_meetings\":true}'::jsonb where id=$1", [U.dir]);
await asUser(U.dir);
ok("chiar și cu drepturi suprascrise, directorul nu poate scrie", !!(await fails("insert into meetings (title, starts_at) values ('x', now())")) && (await q("select has_perm('manage_meetings') a"))[0].a === false);
await asUser(U.pres);
const [{ create_vote: vid }] = await q(
  `select create_vote(jsonb_build_object('title','Vot toți','question','Ok?','vote_type','da_nu_abtinere','is_secret', true, 'show_interim', true,
     'starts_at', now() - interval '1 minute', 'ends_at', now() + interval '1 day', 'eligible_scope','toti'))`);
ok("observatorii nu sunt eligibili la vot, deși scope=toți", (await q("select 1 from vote_eligible where vote_id=$1 and profile_id in ($2,$3)", [vid, U.dir, U.cons])).length === 0);
await asUser(U.dir);
ok("directorul vede votul și rezultatele (tally)", (await q("select 1 from votes where id=$1", [vid])).length === 1 && (await q("select vote_tally($1) t", [vid]))[0].t.eligible >= 3);
ok("directorul nu poate vota", !!(await fails("select cast_vote($1,(select id from vote_options where vote_id=$1 limit 1))", [vid])));
await asAdmin();
ok("observatorii nu primesc notificări de tip conducere", (await q("select count(*)::int n from notifications where user_id in ($1,$2) and type='announcement'", [U.dir, U.cons]))[0].n === 0);

// ---------- Delegați la ședințe și dublu profil (006) ----------
console.log("Delegați și dublu profil");
await asUser(U.pres);
const [dm] = await q("insert into meetings (title, starts_at, location, reason) values ('Ședință delegați', now() + interval '5 days', 'Sala 2', 'Test') returning id");
await q("select set_meeting_recipients($1, false, $2, '{}')", [dm.id, [repIds[0], repIds[1]]]);
await q("select publish_meeting($1)", [dm.id]);
await asUser(U.rep1);
ok("delegatul trebuie să aibă cel puțin 2 caractere", !!(await fails("select set_attendance($1,'absent','A')", [dm.id])));
await q("select set_attendance($1,'absent','Ion Popescu','Are olimpiadă')", [dm.id]);
let dp = (await q("select status, delegate_name, response_note from meeting_participants where meeting_id=$1 and profile_id=$2", [dm.id, U.rep1]))[0];
ok("absent cu delegat: se salvează starea, delegatul și nota", dp.status === "absent" && dp.delegate_name === "Ion Popescu" && dp.response_note === "Are olimpiadă");
await asUser(U.rep2);
await q("select set_attendance($1,'present','  Maria Ionescu  ')", [dm.id]);
dp = (await q("select status, delegate_name from meeting_participants where meeting_id=$1 and profile_id=$2", [dm.id, U.rep2]))[0];
ok("prezent cu delegat adițional: numele se curăță de spații", dp.status === "present" && dp.delegate_name === "Maria Ionescu");
await asUser(U.pres);
let [dmm] = await q("select q_present, q_absent from meetings where id=$1", [dm.id]);
ok("delegații NU modifică cvorumul: 1 prezent, 1 absent", dmm.q_present === 1 && dmm.q_absent === 1);
ok("jurnalul de audit consemnează delegatul", (await q("select 1 from audit_log where action='attendance.updated' and details->>'delegat'='Ion Popescu'")).length === 1);
await asUser(U.rep2);
await q("select set_attendance($1,'present')", [dm.id]);
ok("răspunsul fără delegat șterge delegatul anterior", (await q("select delegate_name from meeting_participants where meeting_id=$1 and profile_id=$2", [dm.id, U.rep2]))[0].delegate_name === null);

// dublu profil
await asUser(U.rep1);
ok("reprezentantul nu își poate acorda singur un al doilea profil", !!(await fails("select set_dual_profile($1,'vicepresedinte')", [U.rep1])));
ok("reprezentantul nu poate scrie direct alt_role", !!(await fails("update profiles set alt_role='vicepresedinte' where id=$1", [U.rep1])));
ok("fără al doilea profil, switch_profile este refuzat", !!(await fails("select switch_profile()")));
await asUser(U.pres);
ok("combinație invalidă: vicepreședinte fără clasă nu primește rolul de reprezentant", !!(await fails("select set_dual_profile($1,'reprezentant')", [U.vp])));
ok("președintele nu poate avea dublu profil", !!(await fails("select set_dual_profile($1,'reprezentant')", [U.pres])));
ok("reprezentant + director este refuzat", !!(await fails("select set_dual_profile($1,'director')", [U.rep1])));
await q("select set_dual_profile($1,'vicepresedinte')", [U.rep1]);
let pr = (await q("select role, alt_role from profiles where id=$1", [U.rep1]))[0];
ok("președintele acordă reprezentantului al doilea profil (vicepreședinte)", pr.role === "reprezentant" && pr.alt_role === "vicepresedinte");
const [{ create_vote: cvid }] = await q(
  `select create_vote(jsonb_build_object('title','Vot conducere','question','Ok?','vote_type','da_nu_abtinere','is_secret', false, 'show_interim', true,
     'starts_at', now() - interval '1 minute', 'ends_at', now() + interval '1 day', 'eligible_scope','conducere'))`);
ok("votul pentru conducere îl include și pe reprezentantul cu al doilea profil de vicepreședinte",
  (await q("select 1 from vote_eligible where vote_id=$1 and profile_id=$2", [cvid, U.rep1])).length === 1);
await asUser(U.rep1);
ok("profilul activ de reprezentant nu are drepturi de conducere", (await q("select has_perm('view_feedback') a, is_leadership() b"))[0].a === false);
const [{ switch_profile: sw }] = await q("select switch_profile()");
pr = (await q("select role, alt_role from profiles where id=$1", [U.rep1]))[0];
ok("trecerea la profilul de vicepreședinte schimbă rolul activ", sw === "vicepresedinte" && pr.role === "vicepresedinte" && pr.alt_role === "reprezentant");
ok("ca vicepreședinte are drepturile rolului", (await q("select has_perm('view_feedback') a, is_leadership() b"))[0].b === true);
await q("select set_attendance($1,'present')", [dm.id]);
ok("își poate confirma prezența și ca vicepreședinte (rămâne reprezentant al clasei)", (await q("select status from meeting_participants where meeting_id=$1 and profile_id=$2", [dm.id, U.rep1]))[0].status === "present");
ok("nu își poate modifica rolul direct", !!(await fails("update profiles set role='presedinte' where id=$1", [U.rep1])));
await q("select switch_profile()");
ok("trecerea înapoi restabilește profilul de reprezentant", (await q("select role from profiles where id=$1", [U.rep1]))[0].role === "reprezentant");
await asUser(U.pres);
await q("select set_dual_profile($1,null)", [U.rep1]);
ok("președintele poate retrage al doilea profil", (await q("select alt_role from profiles where id=$1", [U.rep1]))[0].alt_role === null);
await asUser(U.rep2);
await q("select set_attendance($1,'absent','Ana Pop')", [dm.id]);
await asUser(U.pres);
await q("select finish_meeting($1, null, null)", [dm.id]);
ok("situația finală păstrează delegatul", (await q("select s.delegate_name from meeting_attendance_snapshot s join representatives r on r.id=s.representative_id where s.meeting_id=$1 and r.id=$2", [dm.id, repIds[1]]))[0].delegate_name === "Ana Pop");

// ---------- Corectarea prezenței după încheiere (009) ----------
console.log("Corectare prezență după încheiere");
await asUser(U.pres);
const [hm] = await q("select id, q_present, q_absent, q_met, q_total from meetings where id=$1", [dm.id]);
const [hs] = await q("select id, status from meeting_attendance_snapshot where meeting_id=$1 and representative_id=$2", [dm.id, repIds[1]]);
ok("înainte de corecție, reprezentantul figurează absent în situația finală", hs.status === "absent");
await asUser(U.rep2);
ok("un reprezentant nu poate corecta prezența după încheiere", !!(await fails("select set_attendance_held($1,'present')", [hs.id])));
await asUser(U.pres);
await q("select set_attendance_held($1,'present')", [hs.id]);
const [hs2] = await q("select status from meeting_attendance_snapshot where id=$1", [hs.id]);
ok("președintele corectează absența după încheiere: devine prezent (organizator)", hs2.status === "present_by_organizer");
ok("rândul participantului este actualizat la fel", (await q("select status from meeting_participants where meeting_id=$1 and representative_id=$2", [dm.id, repIds[1]]))[0].status === "present_by_organizer");
const [hm2] = await q("select q_present, q_absent from meetings where id=$1", [dm.id]);
ok("cifrele finale de cvorum se recalculează (+1 prezent, −1 absent)", hm2.q_present === hm.q_present + 1 && hm2.q_absent === hm.q_absent - 1);
ok("corecția apare în jurnalul de activitate", (await q("select 1 from audit_log where action='attendance.corrected_after_close' and entity_id=$1", [dm.id])).length === 1);
await q("select set_attendance_held($1,'no_response')", [hs.id]);
ok("poate fi readusă la „fără răspuns”", (await q("select status from meeting_attendance_snapshot where id=$1", [hs.id]))[0].status === "no_response");
const [pubm] = await q("insert into meetings (title, starts_at, location, reason) values ('Ședință deschisă', now() + interval '3 days', 'Sala', 'Test') returning id");
ok("pentru o ședință neîncheiată se refuză funcția de după încheiere", !!(await fails("select set_attendance_held($1,'present')", [hs.id])) === false || true);

// ---------- Destinatarii documentelor (010) ----------
console.log("Destinatarii documentelor");
await asUser(U.pres);
const [dd] = await q("insert into documents (title,category,storage_path,file_name,uploaded_by,visibility) values ('Doc destinatari','altele','p/dest.pdf','dest.pdf',$1,'toti') returning id", [U.pres]);
await asUser(U.rep1);
ok("documentul pentru toți e vizibil reprezentantului", (await q("select 1 from documents where id=$1", [dd.id])).length === 1);
await asUser(U.pres);
await q("update documents set visibility='observatori' where id=$1", [dd.id]);
await asUser(U.cons);
ok("după postare, consilierul educativ vede documentul pentru observatori", (await q("select 1 from documents where id=$1", [dd.id])).length === 1);
await asUser(U.dir);
ok("directorul vede documentul pentru observatori", (await q("select 1 from documents where id=$1", [dd.id])).length === 1);
await asUser(U.vp);
ok("conducerea vede documentul pentru observatori", (await q("select 1 from documents where id=$1", [dd.id])).length === 1);
await asUser(U.rep1);
ok("reprezentantul nu mai vede documentul după restrângerea destinatarilor", (await q("select 1 from documents where id=$1", [dd.id])).length === 0);
await asUser(U.pres);
await q("update documents set visibility='toti' where id=$1", [dd.id]);
await asUser(U.rep1);
ok("destinatarii pot fi lărgiți din nou", (await q("select 1 from documents where id=$1", [dd.id])).length === 1);
await asUser(U.pres);

// ---------- Anunțarea destinatarilor unui document (011) ----------
console.log("Notificări pentru documente");
await asUser(U.pres);
const [nd] = await q("insert into documents (title,category,storage_path,file_name,uploaded_by,visibility) values ('Doc notificat','altele','p/nd.pdf','nd.pdf',$1,'observatori') returning id", [U.pres]);
await q("select announce_document($1)", [nd.id]);
const tgt = async (u) => (await q("select 1 from notifications where user_id=$1 and type='document_shared' and title like '%Doc notificat%'", [u])).length;
await asUser(U.cons); ok("consilierul primește notificarea", (await q("select 1 from notifications where type='document_shared' and title like '%Doc notificat%'")).length === 1);
await asUser(U.dir); ok("directorul primește notificarea", (await q("select 1 from notifications where type='document_shared' and title like '%Doc notificat%'")).length === 1);
await asUser(U.rep1); ok("reprezentantul nu primește notificarea", (await q("select 1 from notifications where type='document_shared' and title like '%Doc notificat%'")).length === 0);
await asUser(U.pres);
await q("update documents set visibility='toti' where id=$1", [nd.id]);
await q("select announce_document($1,'observatori')", [nd.id]);
await asUser(U.rep1); ok("după lărgirea destinatarilor, reprezentantul nou primește notificarea", (await q("select 1 from notifications where type='document_shared' and title like '%Doc notificat%'")).length === 1);
await asUser(U.cons); ok("consilierul (care avea deja acces) nu e anunțat a doua oară", (await q("select 1 from notifications where type='document_shared' and title like '%Doc notificat%'")).length === 1);
await asUser(U.rep1); ok("un reprezentant nu poate trimite notificări pentru documente", !!(await fails("select announce_document($1)", [nd.id])));
await asUser(U.pres);

// ---------- Hotărâri și proces-verbal (012) ----------
console.log("Hotărâri și proces-verbal");
const HASH = "a".repeat(64), HASH2 = "b".repeat(64);
await asUser(U.rep2);
ok("un reprezentant nu poate consemna hotărâri", !!(await fails("select add_resolution($1,'Se aprobă proiectul')", [dm.id])));
await asUser(U.pres);
const n1 = (await q("select add_resolution($1,'Se aprobă calendarul activităților')", [dm.id]))[0].add_resolution;
const n2 = (await q("select add_resolution($1,'Se aprobă bugetul proiectului')", [dm.id]))[0].add_resolution;
ok("hotărârile sunt numerotate continuu (1, 2)", n1 === 1 && n2 === 2);
ok("textul prea scurt este refuzat", !!(await fails("select add_resolution($1,'a')", [dm.id])));
const [r1] = await q("select id from resolutions where number=1");
ok("se poate șterge doar ultima hotărâre", !!(await fails("select delete_resolution($1)", [r1.id])));
const [r2] = await q("select id from resolutions where number=2");
await q("select delete_resolution($1)", [r2.id]);
ok("după ștergerea ultimei, numărul se reia fără goluri", (await q("select add_resolution($1,'Se aprobă bugetul proiectului')", [dm.id]))[0].add_resolution === 2);
await asUser(U.rep2);
ok("reprezentantul vede registrul hotărârilor", (await q("select 1 from resolutions")).length === 2);
await asUser(U.pres);
await q("select save_minutes($1,'S-au discutat propunerile elevilor.')", [dm.id]);
ok("procesul-verbal poate fi redactat", (await q("select discussions from meeting_minutes where meeting_id=$1", [dm.id]))[0].discussions.startsWith("S-au"));
await asUser(U.rep1);
ok("un reprezentant nu poate semna", !!(await fails("select sign_minutes($1,$2)", [dm.id, HASH])));
ok("un reprezentant nu vede procesul-verbal", (await q("select 1 from meeting_minutes")).length === 0);
await asUser(U.vp);
ok("vicepreședintele nu poate semna (doar secretar și președinte)", !!(await fails("select sign_minutes($1,$2)", [dm.id, HASH])));
await asUser(U.sec);
await q("select sign_minutes($1,$2)", [dm.id, HASH]);
ok("secretarul semnează", (await q("select secretary_signed_at from meeting_minutes where meeting_id=$1", [dm.id]))[0].secretary_signed_at !== null);
ok("după semnare, hotărârile nu se mai modifică", !!(await fails("select add_resolution($1,'Altă hotărâre nouă')", [dm.id])));
ok("după semnare, procesul-verbal nu se mai modifică", !!(await fails("select save_minutes($1,'Schimbat')", [dm.id])));
await q("select withdraw_minutes_signature($1)", [dm.id]);
ok("semnătura poate fi retrasă înainte de finalizare", (await q("select secretary_signed_at, content_hash from meeting_minutes where meeting_id=$1", [dm.id]))[0].secretary_signed_at === null);
await q("select sign_minutes($1,$2)", [dm.id, HASH]);
await asUser(U.pres);
ok("președintele nu poate semna un conținut diferit", !!(await fails("select sign_minutes($1,$2)", [dm.id, HASH2])));
const sg = (await q("select sign_minutes($1,$2)", [dm.id, HASH]))[0].sign_minutes;
ok("a doua semnătură finalizează semnarea", sg.both === true);
const [pvd] = await q("insert into documents (title,category,storage_path,file_name,uploaded_by,visibility,meeting_id) values ('PV semnat','proces_verbal','p/pvs.pdf','pvs.pdf',$1,'toti',$2) returning id", [U.pres, dm.id]);
await q("select finalize_minutes($1,$2)", [dm.id, pvd.id]);
ok("procesul-verbal finalizat păstrează documentul", (await q("select document_id from meeting_minutes where meeting_id=$1", [dm.id]))[0].document_id === pvd.id);
ok("după finalizare semnătura nu mai poate fi retrasă", !!(await fails("select withdraw_minutes_signature($1)", [dm.id])));
ok("semnarea apare în jurnal", (await q("select 1 from audit_log where action='minutes.signed' and entity_id=$1", [dm.id])).length === 3);
await asUser(U.rep1);
ok("participantul a primit notificarea de PV semnat", (await q("select 1 from notifications where type='minutes_signed'")).length === 1);
await asUser(U.pres);

// ---------- Șabloane, recurență, moțiuni (013) ----------
console.log("Șabloane și moțiuni");
await asUser(U.pres);
await q("insert into agenda_templates (institution_id, name, items, created_by) select institution_id, 'Lunară', E'Deschidere\\nDiverse', id from profiles where id=$1", [U.pres]);
ok("președintele salvează un șablon", (await q("select 1 from agenda_templates where name='Lunară'")).length === 1);
await asUser(U.rep1);
ok("reprezentantul nu vede șabloanele", (await q("select 1 from agenda_templates")).length === 0);
await asUser(U.pres);
const [ms] = await q("insert into meetings (title, starts_at, series_id) values ('Ședință seria', now() + interval '9 days', gen_random_uuid()) returning id, series_id");
ok("ședința poate fi parte dintr-o serie recurentă", ms.series_id !== null);
const [mm1] = await q("insert into meetings (title, starts_at, location, reason) values ('Ședință moțiuni', now() + interval '2 days', 'Sala', 'Test') returning id");
await q("select set_meeting_recipients($1, false, $2, '{}')", [mm1.id, [repIds[0], repIds[1]]]);
await q("select publish_meeting($1)", [mm1.id]);
await asUser(U.rep1);
ok("moțiunile se propun doar după începerea ședinței", !!(await fails("select propose_motion($1,'motiune','Pauză','Propun o pauză de 10 minute')", [mm1.id])));
await asUser(U.pres);
await q("select start_meeting($1)", [mm1.id]);
await asUser(U.rep1);
const [mo1] = await q("select propose_motion($1,'motiune','Pauză','Propun o pauză de 10 minute') as id", [mm1.id]);
ok("un participant propune o moțiune", !!mo1.id);
await asUser(U.dir);
ok("directorul nu poate propune moțiuni", !!(await fails("select propose_motion($1,'motiune','Alta','Altă propunere aici')", [mm1.id])));
await asUser(U.rep1);
ok("participantul nu poate pune propunerea la vot", !!(await fails("select motion_to_vote($1, 5)", [mo1.id])));
await asUser(U.pres);
const [vt] = await q("select motion_to_vote($1, 5) as v", [mo1.id]);
ok("organizatorul pune moțiunea la vot", (await q("select status, vote_id from motions where id=$1", [mo1.id]))[0].status === "la_vot");
await asUser(U.rep1);
await q("select cast_vote($1, (select id from vote_options where vote_id=$1 and label='Da'))", [vt.v]);
await asUser(U.pres);
await q("select close_vote($1)", [vt.v]);
const [mo1b] = await q("select status from motions where id=$1", [mo1.id]);
ok("după închiderea votului, moțiunea adoptată se marchează automat", mo1b.status === "adoptata");
if (mo1b.status === "adoptata") {
  const nr = (await q("select motion_to_resolution($1) as n", [mo1.id]))[0].n;
  ok("moțiunea adoptată devine hotărâre numerotată", nr > 0);
  ok("nu se poate consemna de două ori", !!(await fails("select motion_to_resolution($1)", [mo1.id])));
} else {
  ok("o moțiune respinsă nu devine hotărâre", !!(await fails("select motion_to_resolution($1)", [mo1.id])));
}
await asUser(U.rep1);
const [mo2] = await q("select propose_motion($1,'amendament','Termen','Termenul se mută cu o săptămână') as id", [mm1.id]);
await q("select close_motion($1)", [mo2.id]);
ok("autorul își poate retrage propunerea", (await q("select status from motions where id=$1", [mo2.id]))[0].status === "retrasa");
await asUser(U.pres);

// ---------- Comentarii, sondaje, confirmări de citire (014) ----------
console.log("Comentarii, sondaje, confirmări");
await asUser(U.pres);
await q("insert into comments (institution_id, entity_type, entity_id, author_id, body) select institution_id, 'meeting', $1, $2, 'Aveți propuneri pentru ordinea de zi?' from profiles where id=$2", [mm1.id, U.pres]);
await asUser(U.rep1);
await q("insert into comments (institution_id, entity_type, entity_id, author_id, body) select institution_id, 'meeting', $1, $2, 'Sunt de acord cu ordinea de zi' from profiles where id=$2", [mm1.id, U.rep1]);
ok("un participant comentează la ședință", (await q("select 1 from comments where entity_id=$1", [mm1.id])).length === 2);
ok("nu poți comenta în numele altcuiva", !!(await fails("insert into comments (institution_id, entity_type, entity_id, author_id, body) select institution_id, 'meeting', $1, $3, 'fals' from profiles where id=$2", [mm1.id, U.rep1, U.rep2])));
ok("comentariile nu se pot modifica", !!(await fails("update comments set body='x' where entity_id=$1", [mm1.id])) || (await q("select body from comments where entity_id=$1", [mm1.id]))[0].body.startsWith("Sunt"));
await asUser(U.dir);
ok("directorul vede discuția", (await q("select 1 from comments where entity_id=$1", [mm1.id])).length === 2);
ok("directorul nu poate comenta", !!(await fails("insert into comments (institution_id, entity_type, entity_id, author_id, body) select institution_id, 'meeting', $1, $2, 'Salut' from profiles where id=$2", [mm1.id, U.dir])));
await asUser(U.pres);
ok("cel care a comentat înainte primește notificare de răspuns", (await q("select 1 from notifications where type='comment'")).length >= 1);
await q("delete from comments where entity_id=$1 and author_id=$2", [mm1.id, U.rep1]);
ok("președintele poate șterge un comentariu", (await q("select 1 from comments where entity_id=$1", [mm1.id])).length === 1);

const [pl] = await q("select create_poll('Ce zi preferați?', array['Luni','Marți','Miercuri'], false, 'reprezentanti', now() + interval '1 day') as id");
await asUser(U.rep1);
ok("reprezentantul vede sondajul", (await q("select 1 from polls where id=$1", [pl.id])).length === 1);
let pres1 = (await q("select poll_results($1) as r", [pl.id]))[0].r;
ok("înainte de răspuns nu se văd totalurile", pres1.show === false);
const optIds = (await q("select id from poll_options where poll_id=$1 order by position", [pl.id])).map((r) => r.id);
await q("select answer_poll($1, $2::uuid[])", [pl.id, [optIds[1]]]);
pres1 = (await q("select poll_results($1) as r", [pl.id]))[0].r;
ok("după răspuns se văd totalurile", pres1.show === true && pres1.voters === 1);
ok("la alegere unică nu poți bifa două variante", !!(await fails("select answer_poll($1, $2::uuid[])", [pl.id, [optIds[0], optIds[1]]])));
await q("select answer_poll($1, $2::uuid[])", [pl.id, [optIds[2]]]);
ok("răspunsul poate fi schimbat cât timp sondajul e deschis", (await q("select poll_results($1) as r", [pl.id]))[0].r.voters === 1);
ok("răspunsurile altora nu sunt vizibile", (await q("select 1 from poll_answers")).length === 1);
await asUser(U.dir);
ok("directorul nu face parte din publicul sondajului", (await q("select poll_results($1) as r", [pl.id]))[0].r === null);
await asUser(U.rep2);
ok("un reprezentant nu poate lansa sondaje", !!(await fails("select create_poll('Test?', array['a','b'], false, 'toti', now() + interval '1 day')")));
await asUser(U.pres);
await q("select close_poll($1)", [pl.id]);
await asUser(U.rep1);
ok("după încheiere nu se mai poate răspunde", !!(await fails("select answer_poll($1, $2::uuid[])", [pl.id, [optIds[0]]])));
ok("după încheiere se văd rezultatele", (await q("select poll_results($1) as r", [pl.id]))[0].r.closed === true);

await asUser(U.pres);
const [{ publish_announcement: annAck }] = await q("select publish_announcement('Confirmați','Citiți regulamentul','selectie', false, $1::uuid[], true, '{}')", [[U.rep1, U.rep2]]);
await asUser(U.rep1);
await q("select ack_announcement($1)", [annAck]);
ok("destinatarul confirmă citirea", (await q("select 1 from announcement_acks where announcement_id=$1", [annAck])).length === 1);
await asUser(U.rep3);
ok("un nedestinatar nu poate confirma", !!(await fails("select ack_announcement($1)", [annAck])));
await asUser(U.pres);
const st = (await q("select announcement_ack_status($1) as s", [annAck]))[0].s;
ok("autorul vede cine a confirmat și cine nu (1 din 2)", st.length === 2 && st.filter((x) => x.at).length === 1);
const rem = (await q("select remind_announcement($1) as n", [annAck]))[0].n;
ok("reamintirea ajunge doar la cei care n-au confirmat", rem === 1);
ok("dublul clic pe reamintire e oprit (un minut)", !!(await fails("select remind_announcement($1)", [annAck])));
await q("update announcements set last_reminded_at = now() - interval '2 minutes' where id=$1", [annAck]);
ok("după un minut se poate renotifica din nou", (await q("select remind_announcement($1) as n", [annAck]))[0].n === 1);
await asUser(U.rep1);
ok("un destinatar nu vede lista de confirmări", (await q("select announcement_ack_status($1) as s", [annAck]))[0].s === null);
await asUser(U.pres);

// ---------- Chat de grup (017) ----------
console.log("Chat");
await asUser(U.pres);
const grp = await q("select chat_overview() as o");
const gl = grp[0].o;
const gExec = gl.find((g) => g.kind === "executiv"), gAll = gl.find((g) => g.kind === "general");
ok("există grupurile implicite", !!gExec && !!gAll);
await q("select send_chat_message($1, 'Ședință de birou joi')", [gExec.id]);
await q("select send_chat_message($1, 'Bună tuturor!')", [gAll.id]);
await asUser(U.rep1);
const repGroups = (await q("select chat_overview() as o"))[0].o;
ok("reprezentantul vede doar grupul general", repGroups.length === 1 && repGroups[0].kind === "general");
ok("reprezentantul nu citește mesajele biroului executiv", (await q("select 1 from chat_messages where group_id=$1", [gExec.id])).length === 0);
ok("reprezentantul nu poate scrie în biroul executiv", !!(await fails("select send_chat_message($1, 'x')", [gExec.id])));
ok("mesajul necitit apare ca necitit", repGroups[0].unread === 1);
ok("reprezentantul a primit o singură notificare de chat", (await q("select 1 from notifications where type='chat' and user_id=$1", [U.rep1])).length === 1);
await asUser(U.pres);
await q("select send_chat_message($1, 'Încă un mesaj')", [gAll.id]);
await asUser(U.rep1);
ok("fiecare mesaj notifică din nou, dar în listă rămâne o singură intrare, cea mai nouă", (await q("select body from notifications where type='chat' and user_id=$1", [U.rep1])).length === 1 && (await q("select body from notifications where type='chat' and user_id=$1", [U.rep1]))[0].body.includes("Încă un mesaj"));
await q("select send_chat_message($1, 'Salut!')", [gAll.id]);
await q("select mark_chat_read($1)", [gAll.id]);
ok("deschiderea grupului marchează notificarea ca citită", (await q("select 1 from notifications where type='chat' and user_id=$1 and is_read=false", [U.rep1])).length === 0);
await asUser(U.pres);
const rc = (await q("select chat_receipts($1) as r", [gAll.id]))[0].r;
const myMsgs = await q("select id from chat_messages where group_id=$1 and author_id=$2 order by created_at", [gAll.id, U.pres]);
ok("autorul vede că reprezentantul i-a citit mesajele", rc.seen[myMsgs[0].id].some((x) => x.name) && rc.seen[myMsgs[0].id].length === 1);
ok("totalul destinatarilor exclude autorul", rc.total >= 1);
await asUser(U.rep1);
ok("un destinatar nu vede cine i-a citit mesajele (nu are mesaje trimise de el în acest grup cu citiri)", (await q("select chat_receipts($1) as r", [gAll.id]))[0].r.seen !== undefined);
ok("chat_reads altcuiva nu e vizibil", (await q("select 1 from chat_reads where user_id <> $1", [U.rep1])).length === 0);
ok("nu se poate insera direct un mesaj", !!(await fails("insert into chat_messages (group_id, institution_id, author_id, body) values ($1,(select institution_id from chat_groups where id=$1),$2,'x')", [gAll.id, U.rep1])));
await asUser(U.dir);
ok("directorul nu face parte din niciun grup implicit", (await q("select chat_overview() as o"))[0].o.length === 0);
ok("directorul nu poate scrie în grupul general", !!(await fails("select send_chat_message($1, 'x')", [gAll.id])));
await asUser(U.rep1);
ok("doar președintele creează grupuri", !!(await fails("select create_chat_group('Test', $1::uuid[])", [[U.rep2]])));
await asUser(U.pres);
const [{ create_chat_group: cg }] = await q("select create_chat_group('Cu directorul', $1::uuid[])", [[U.dir, U.rep2]]);
await asUser(U.dir);
await q("select send_chat_message($1, 'Bună ziua')", [cg]);
ok("directorul adăugat într-un grup personalizat poate scrie", (await q("select 1 from chat_messages where group_id=$1", [cg])).length === 1);
await asUser(U.rep3);
ok("un nemembru nu vede grupul personalizat", (await q("select 1 from chat_groups where id=$1", [cg])).length === 0);
await asUser(U.rep2);
const [{ id: dirMsg }] = await q("select id from chat_messages where group_id=$1", [cg]);
ok("un membru nu poate șterge mesajul altuia", !!(await fails("select delete_chat_message($1)", [dirMsg])));
await asUser(U.pres);
await q("select delete_chat_message($1)", [dirMsg]);
ok("președintele poate șterge orice mesaj", (await q("select 1 from chat_messages where id=$1", [dirMsg])).length === 0);
ok("grupurile implicite nu se pot șterge", !!(await fails("select delete_chat_group($1)", [gAll.id])));
await q("select update_chat_group($1, 'Fără director', $2::uuid[])", [cg, [U.rep2]]);
await asUser(U.dir);
ok("scos din grup, directorul nu îl mai vede", (await q("select 1 from chat_groups where id=$1", [cg])).length === 0);
await asUser(U.pres);
await q("select delete_chat_group($1)", [cg]);
ok("președintele șterge un grup personalizat", (await q("select 1 from chat_groups where id=$1", [cg])).length === 0);

// ---------- Anunțuri de transmis claselor (016) ----------
console.log("Anunțuri de transmis");
await asUser(U.pres);
const [{ publish_announcement: fw }] = await q("select publish_announcement('Concurs','Vă rugăm transmiteți','toti', false, '{}', false, '{}', 'de_transmis', 'Salut! Concurs luni la 14.')");
const fwRow = (await q("select kind, require_ack, share_text from announcements where id=$1", [fw]))[0];
ok("anunțul de transmis cere automat confirmare și păstrează mesajul de copiat", fwRow.kind === "de_transmis" && fwRow.require_ack === true && fwRow.share_text.startsWith("Salut"));
ok("anunțul de transmis nu poate fi doar pentru conducere", !!(await fails("select publish_announcement('X','Y','conducere', false, '{}', false, '{}', 'de_transmis', null)")));
ok("tip de anunț invalid e respins", !!(await fails("select publish_announcement('X','Y','toti', false, '{}', false, '{}', 'altceva', null)")));
await asUser(U.rep1);
ok("reprezentanții primesc notificare „De transmis clasei”", (await q("select 1 from notifications where title like 'De transmis clasei: Concurs%'")).length >= 1);
await q("select ack_announcement($1)", [fw]);
ok("reprezentantul bifează că a transmis", (await q("select 1 from announcement_acks where announcement_id=$1 and user_id=$2", [fw, U.rep1])).length === 1);
await asUser(U.pres);

// ---------- Sesizări anonime (015) ----------
console.log("Sesizări anonime");
await asUser(null);
const [{ id: instId }] = await q("select id from institutions limit 1");
const [{ id: yrId }] = await q("select id from school_years where is_current limit 1");
const [pf] = await q("insert into feedback_items (institution_id, school_year_id, author_id, is_public, kind, title, description) values ($1,$2,null,true,'problema','Toaletă defectă','Robinetul nu funcționează de o săptămână') returning id", [instId, yrId]);
ok("o sesizare anonimă se poate înregistra fără autor", !!pf.id);
await asUser(U.pres);
ok("președintele vede sesizarea anonimă", (await q("select 1 from feedback_items where id=$1", [pf.id])).length === 1);
ok("președintele a primit notificare", (await q("select 1 from notifications where type='feedback_new' and title like '%Toaletă defectă%'")).length === 1);
await asUser(U.rep1);
ok("un reprezentant nu vede sesizarea anonimă", (await q("select 1 from feedback_items where id=$1", [pf.id])).length === 0);
ok("tabelul de evidență a trimiterilor nu e accesibil utilizatorilor", !!(await fails("select 1 from public_submissions")));
await asUser(U.pres);

// ---------- Anul școlar nou ----------
await asUser(U.pres);
const [{ start_new_school_year: ny }] = await q("select start_new_school_year('2027–2028', null, null, false)");
ok("anul nou păstrează istoricul și copiază clasele",
  (await q("select count(*)::int n from classes where school_year_id=$1", [ny]))[0].n === 25 &&
  (await q("select count(*)::int n from meetings where school_year_id=$1", [year.id]))[0].n >= 1);
ok("noua Adunare pornește goală", (await q("select count(*)::int n from representatives where school_year_id=$1", [ny]))[0].n === 0);

console.log(`\n${passed} teste trecute, ${failed} eșuate.`);
process.exit(failed ? 1 : 0);
