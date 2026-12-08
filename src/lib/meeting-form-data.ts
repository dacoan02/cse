import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ROLE_LABEL } from "@/lib/labels";
import { compareByClassThenName } from "@/lib/sort";

export async function getMeetingFormData(supabase: SupabaseClient, yearId: string | undefined) {
  const [{ data: reps }, { data: members }, { data: tpls }] = await Promise.all([
    supabase.from("representatives").select("id,full_name,profile_id,classes(name)").eq("school_year_id", yearId ?? "").eq("status", "active").order("full_name"),
    supabase.from("member_directory").select("id,full_name,role").in("role", ["presedinte", "secretar", "vicepresedinte"]).order("full_name"),
    supabase.from("agenda_templates").select("id,name,items").order("name"),
  ]);
  return {
    templates: (tpls ?? []) as { id: string; name: string; items: string }[],
    reps: (reps ?? []).map((r: any) => ({ id: r.id as string, name: r.full_name as string, cls: (r.classes?.name ?? "") as string, hasAccount: !!r.profile_id })).sort((a, b) => compareByClassThenName({ cls: a.cls, name: a.name }, { cls: b.cls, name: b.name })),
    leaders: (members ?? []).map((m: any) => ({ id: m.id as string, name: m.full_name as string, roleLabel: ROLE_LABEL[m.role] })),
  };
}
