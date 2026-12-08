/** Repetări pentru ședințe. Calculul se face pe data locală (fără mutarea orei la schimbarea orei de vară/iarnă). */
export type Repeat = "none" | "weekly" | "biweekly" | "monthly";
export const MAX_OCCURRENCES = 12;

const pad = (n: number) => String(n).padStart(2, "0");

/** raw: "YYYY-MM-DDTHH:mm" (oră locală). Întoarce data celei de-a i-a repetări, tot ca oră locală. */
export function shiftLocal(raw: string, repeat: Repeat, i: number): string {
  const [d, t] = raw.split("T"); const [y, mo, da] = d.split("-").map(Number); const [h, mi] = (t ?? "00:00").split(":").map(Number);
  let dt: Date;
  if (repeat === "monthly") {
    const target = mo - 1 + i; const ty = y + Math.floor(target / 12); const tm = ((target % 12) + 12) % 12;
    const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
    dt = new Date(Date.UTC(ty, tm, Math.min(da, last), h, mi));
  } else dt = new Date(Date.UTC(y, mo - 1, da + (repeat === "weekly" ? 7 : 14) * i, h, mi));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}:${pad(dt.getUTCMinutes())}`;
}
