/** Ordonare naturală a claselor: 5A, 5B, 6A … 9F, 10A … 12F (nu alfabetic: 10A înaintea lui 5A). */
const collator = new Intl.Collator("ro", { numeric: true, sensitivity: "base" });

/** Compară două nume de clase; valorile goale (ex. membri din conducere, fără clasă) vin la sfârșit. */
export function compareClass(a: string | null | undefined, b: string | null | undefined): number {
  const x = (a ?? "").trim(), y = (b ?? "").trim();
  if (!x && !y) return 0;
  if (!x) return 1;
  if (!y) return -1;
  return collator.compare(x, y);
}

/** Compară după clasă, apoi alfabetic după nume. */
export function compareByClassThenName(a: { cls?: string | null; name: string }, b: { cls?: string | null; name: string }): number {
  return compareClass(a.cls, b.cls) || a.name.localeCompare(b.name, "ro");
}
