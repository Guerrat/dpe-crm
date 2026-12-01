export type SearchParamsRecord = Record<string, string | string[] | undefined>;

/** Reconstruit une query string à partir des paramètres reçus, avec des valeurs remplacées ou retirées (null). */
export function toQuery(sp: SearchParamsRecord, override: Record<string, string | null> = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (k in override) continue;
    for (const x of Array.isArray(v) ? v : v ? [v] : []) q.append(k, x);
  }
  for (const [k, v] of Object.entries(override)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
}
