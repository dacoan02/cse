import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const secret = () => process.env.SUPABASE_SERVICE_ROLE_KEY ?? "dev-secret";

/** Jeton legat de momentul afișării formularului: respinge trimiterile instantanee (boți) și pe cele foarte vechi. */
export function issueFormToken(): string {
  const ts = String(Date.now());
  return `${ts}.${createHmac("sha256", secret()).update(`form:${ts}`).digest("hex")}`;
}
export function checkFormToken(token: string): "ok" | "fast" | "expired" | "invalid" {
  const [ts, sig] = token.split(".");
  if (!ts || !sig || !/^\d+$/.test(ts)) return "invalid";
  const expected = createHmac("sha256", secret()).update(`form:${ts}`).digest("hex");
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return "invalid";
  const age = Date.now() - Number(ts);
  if (age < 4000) return "fast";
  if (age > 2 * 3600_000) return "expired";
  return "ok";
}
/** Din adresa IP se păstrează doar o amprentă (nu se poate reconstitui adresa). */
export function ipFingerprint(forwardedFor: string | null, realIp: string | null): string {
  const ip = (forwardedFor?.split(",")[0] ?? realIp ?? "necunoscut").trim();
  return createHash("sha256").update(`ip:${ip}:${secret()}`).digest("hex").slice(0, 32);
}
