import { AuthShell } from "@/components/auth-shell";
import { Alert } from "@/components/ui";
import { PublicFeedbackForm } from "@/components/public-feedback-form";
import { createAdminClient } from "@/lib/supabase/admin";
import { issueFormToken } from "@/lib/public-form";
import { compareClass } from "@/lib/sort";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sesizare anonimă", robots: { index: false, follow: false } };

export default async function Page() {
  const admin = createAdminClient();
  const { data: insts } = await admin.from("institutions").select("id,name,council_name,settings").order("created_at").limit(20);
  const inst = (insts ?? []).find((i: any) => i.settings?.public_feedback_enabled === true) as { id: string; name: string; council_name: string } | undefined;
  if (!inst) {
    return <AuthShell title="Sesizare anonimă" subtitle="Formularul nu este activ momentan."><Alert tone="info">Conducerea Consiliului nu a activat încă acest formular. Poți vorbi direct cu reprezentantul clasei tale.</Alert></AuthShell>;
  }
  const { data: year } = await admin.from("school_years").select("id").eq("institution_id", inst.id).eq("is_current", true).maybeSingle();
  const { data: cls } = year ? await admin.from("classes").select("id,name").eq("school_year_id", year.id) : { data: [] };
  const classes = ((cls ?? []) as { id: string; name: string }[]).sort((a, b) => compareClass(a.name, b.name));
  return (
    <AuthShell title="Sesizare anonimă" subtitle={`${inst.council_name} · ${inst.name}. Spune-ne o problemă sau o idee. Nu îți cerem numele și nu salvăm adresa ta.`}
      footer={<>Mesajul ajunge la conducerea Consiliului. Nu vei primi răspuns personal, dar problemele sunt analizate în ședințe.</>}>
      <PublicFeedbackForm classes={classes} token={issueFormToken()} />
    </AuthShell>
  );
}
