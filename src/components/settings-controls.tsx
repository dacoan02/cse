"use client";
import { useState } from "react";
import { ModalForm } from "@/components/modal";
import { ActionButton, ConfirmAction } from "@/components/confirm-action";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Checkbox, Field, Input, Select } from "@/components/ui";
import * as S from "@/app/actions/settings";
import { CONFIGURABLE_PERMS } from "@/lib/permissions";
import { hasPerm } from "@/lib/permissions";
import type { Profile } from "@/lib/types";

export function InviteLeaderButton() {
  return (
    <ModalForm trigger="Creează un cont nou" title="Cont nou: conducere, director sau consilier educativ" description="Setezi parola inițială; persoana primește datele de acces pe e-mail și o poate schimba din Setări. Drepturile suplimentare se configurează după creare." action={S.inviteLeaderAction} submitLabel="Creează contul">
      <Field label="Nume și prenume" htmlFor="il-n" required><Input id="il-n" name="full_name" required /></Field>
      <Field label="Adresa de e-mail" htmlFor="il-e" required><Input id="il-e" name="email" type="email" required /></Field>
      <Field label="Parola inițială" htmlFor="il-p" hint="Minim 8 caractere."><Input id="il-p" name="password" type="text" autoComplete="off" minLength={8} required /></Field>
      <Field label="Rol" htmlFor="il-r" hint="Directorul și consilierul educativ pot doar urmări ședințele, prezențele, documentele, cvorumul, proiectele și rezultatele voturilor."><Select id="il-r" name="role" defaultValue="vicepresedinte"><option value="vicepresedinte">Vicepreședinte</option><option value="secretar">Secretar executiv</option><option value="director">Director (doar urmărește activitatea)</option><option value="consilier">Consilier educativ (doar urmărește activitatea)</option></Select></Field>
    </ModalForm>
  );
}

export function LeaderRow({ p, isSelf }: { p: Profile; isSelf: boolean }) {
  const editable = p.role !== "presedinte";
  const observer = p.role === "director" || p.role === "consilier";
  return (
    <div className="flex flex-wrap items-center gap-1">
      {editable && !observer && (
        <ModalForm wide trigger="Rol și drepturi" triggerVariant="ghost" triggerSize="sm" title={`Drepturi: ${p.full_name}`} description="Bifează funcțiile delegate acestei persoane. Fără bifă, persoana le poate doar consulta (unde este cazul)." action={S.updateLeaderAction.bind(null, p.id)}>
          <Field label="Rol" htmlFor={`r-${p.id}`}><Select id={`r-${p.id}`} name="role" defaultValue={p.role}><option value="vicepresedinte">Vicepreședinte</option><option value="secretar">Secretar executiv</option></Select></Field>
          <div className="grid gap-2 sm:grid-cols-2">{CONFIGURABLE_PERMS.map((c) => (
            <Checkbox key={c.perm} name="perms" value={c.perm} defaultChecked={hasPerm(p, c.perm)} label={<><span className="font-medium">{c.label}</span><br /><span className="text-xs text-muted">{c.hint}</span></>} />))}</div>
        </ModalForm>)}
      {editable && (
        <ModalForm trigger="Resetează parola" triggerVariant="ghost" triggerSize="sm" title={`Parolă nouă pentru ${p.full_name}`} submitLabel="Salvează și trimite e-mail" description={`Datele de acces se trimit la ${p.email}.`} action={S.resendLeaderAccessAction.bind(null, p.id)}>
          <Field label="Parola nouă" htmlFor={`lp-${p.id}`} hint="Minim 8 caractere."><Input id={`lp-${p.id}`} name="password" type="text" autoComplete="off" minLength={8} required /></Field>
        </ModalForm>
      )}
      {editable && !isSelf && (p.is_active
        ? <ConfirmAction size="sm" triggerVariant="ghost" action={S.setProfileActiveAction.bind(null, p.id, false)} title="Dezactivează contul" description={`${p.full_name} nu se va mai putea autentifica. Istoricul acțiunilor rămâne păstrat.`} confirmLabel="Dezactivează">Dezactivează</ConfirmAction>
        : <ActionButton size="sm" variant="ghost" action={() => S.setProfileActiveAction(p.id, true)}>Reactivează</ActionButton>)}
    </div>
  );
}

export function IdentityForm({ v }: { v: { name: string; council_name: string; primary_color: string; year_label: string; logo: string | null } }) {
  const [color, setColor] = useState(v.primary_color);
  return (
    <ActionForm action={S.updateIdentityAction} successMessage="Identitatea vizuală a fost actualizată.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Numele instituției" htmlFor="i-n" required><Input id="i-n" name="name" defaultValue={v.name} required /></Field>
        <Field label="Denumirea consiliului" htmlFor="i-c" required><Input id="i-c" name="council_name" defaultValue={v.council_name} required /></Field>
        <Field label="Anul școlar curent" htmlFor="i-y"><Input id="i-y" name="year_label" defaultValue={v.year_label} /></Field>
        <Field label="Culoarea principală" htmlFor="i-col"><div className="flex items-center gap-2"><input id="i-col" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-10 w-14 cursor-pointer rounded border border-line bg-surface" /><Input name="primary_color" value={color} onChange={(e) => setColor(e.target.value)} pattern="#[0-9a-fA-F]{6}" className="max-w-32 font-mono" /></div></Field>
        <Field label="Logo (PNG/JPG/WebP, max. 200 KB)" htmlFor="i-l" hint="Folosește doar un logo pentru care ai permisiunea să-l utilizezi."><Input id="i-l" name="logo" type="file" accept="image/png,image/jpeg,image/webp" /></Field>
        {v.logo && <div className="flex items-end gap-3"><img src={v.logo} alt="Logo curent" className="h-12 w-12 rounded-lg border border-line object-contain" /><Checkbox name="remove_logo" label="Elimină logo-ul" /></div>}
      </div>
      <div className="flex justify-end"><SubmitButton>Salvează</SubmitButton></div>
    </ActionForm>
  );
}

export function RemindersForm({ offsets }: { offsets: number[] }) {
  const presets = [10080, 2880, 1440, 180, 60, 15, 0];
  const label = (m: number) => m === 0 ? "La momentul începerii" : m >= 1440 ? `Cu ${m / 1440} ${m === 1440 ? "zi" : "zile"} înainte` : m >= 60 ? `Cu ${m / 60} ${m === 60 ? "oră" : "ore"} înainte` : `Cu ${m} minute înainte`;
  const extra = offsets.filter((o) => !presets.includes(o));
  return (
    <ActionForm action={S.updateRemindersAction} successMessage="Intervalele au fost salvate.">
      <div className="grid gap-2 sm:grid-cols-2">{presets.map((m) => <Checkbox key={m} name="offsets" value={String(m)} defaultChecked={offsets.includes(m)} label={label(m)} />)}</div>
      <Field label="Alte intervale (minute, separate prin virgulă)" htmlFor="r-c"><Input id="r-c" name="custom" defaultValue={extra.join(", ")} placeholder="ex. 30, 720" /></Field>
      <div className="flex justify-end"><SubmitButton>Salvează intervalele</SubmitButton></div>
    </ActionForm>
  );
}

export function PublicFeedbackToggle({ enabled, url }: { enabled: boolean; url: string }) {
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted">Orice elev din școală poate trimite o sesizare anonimă, fără cont, printr-un link public. Sesizările apar în „Vocea reprezentanților” cu mențiunea „Anonim”. Sunt limitate la 3 pe oră pentru fiecare dispozitiv, iar adresa IP nu se păstrează.</p>
      {enabled && <p className="break-all rounded-lg border border-line bg-surface2 px-3 py-2 font-mono text-xs">{url}</p>}
      <ActionButton variant={enabled ? "secondary" : "primary"} action={() => S.togglePublicFeedbackAction(!enabled)}>{enabled ? "Dezactivează formularul public" : "Activează formularul public"}</ActionButton>
    </div>
  );
}

export function NewYearButton() {
  return (
    <ModalForm trigger="Începe un an școlar nou" triggerVariant="secondary" title="An școlar nou" description="Structura anului curent se arhivează cu tot istoricul (ședințe, voturi, măsuri, documente). Se creează o Adunare Generală nouă, cu clasele copiate." action={S.newSchoolYearAction} submitLabel="Începe anul nou" submitVariant="danger">
      <Field label="Denumirea anului școlar" htmlFor="ny-l" required><Input id="ny-l" name="label" placeholder="2027–2028" required /></Field>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Început" htmlFor="ny-s"><Input id="ny-s" name="starts_on" type="date" /></Field><Field label="Sfârșit" htmlFor="ny-e"><Input id="ny-e" name="ends_on" type="date" /></Field></div>
      <Checkbox name="carry" label="Copiază reprezentanții activi în noua Adunare Generală (mandate noi)" />
    </ModalForm>
  );
}

export interface DualCandidate { profileId: string; name: string; className: string | null; role: string; altRole: string | null }

export function DualProfileButton({ candidates }: { candidates: DualCandidate[] }) {
  const free = candidates.filter((c) => c.role === "reprezentant" && !c.altRole);
  return (
    <ModalForm trigger="Acordă un al doilea profil" title="Dublă funcție" submitLabel="Acordă profilul" action={async (fd) => S.setDualProfileAction(String(fd.get("profile") ?? ""), fd)}
      description="Persoana rămâne reprezentantul clasei și primește în plus o funcție din conducere. Poate trece oricând de la un profil la celălalt din meniul din stânga.">
      <Field label="Persoana (reprezentant cu cont)" htmlFor="dp-p" required>
        <Select id="dp-p" name="profile" required defaultValue="">
          <option value="" disabled>Alege reprezentantul…</option>
          {free.map((c) => <option key={c.profileId} value={c.profileId}>{c.name}{c.className ? ` (${c.className})` : ""}</option>)}
        </Select>
      </Field>
      <Field label="Al doilea profil" htmlFor="dp-r" required hint="Drepturile suplimentare ale funcției se configurează din lista „Conducere” după ce persoana trece pe acel profil.">
        <Select id="dp-r" name="alt_role" defaultValue="vicepresedinte"><option value="vicepresedinte">Vicepreședinte</option><option value="secretar">Secretar executiv</option></Select>
      </Field>
    </ModalForm>
  );
}

export function DualProfileRow({ c, activeLabel, altLabel }: { c: DualCandidate; activeLabel: string; altLabel: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
      <div><p className="font-medium">{c.name}{c.className ? ` · ${c.className}` : ""}</p><p className="text-xs text-muted">Profil activ acum: {activeLabel} · Celălalt profil: {altLabel}</p></div>
      <ConfirmAction size="sm" triggerVariant="ghost" action={S.removeDualProfileAction.bind(null, c.profileId)} title="Retrage al doilea profil"
        description={`${c.name} va rămâne doar cu profilul activ acum (${activeLabel}). Clasa și istoricul rămân neschimbate.`} confirmLabel="Retrage profilul">Retrage al doilea profil</ConfirmAction>
    </div>
  );
}
