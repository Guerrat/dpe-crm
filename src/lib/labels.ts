export const STATUTS = [
  { value: "nouveau", label: "Nouveau" },
  { value: "a_contacter", label: "À contacter" },
  { value: "contacte", label: "Contacté" },
  { value: "rdv", label: "Rendez-vous" },
  { value: "interesse", label: "Intéressé" },
  { value: "pas_interesse", label: "Pas intéressé" },
  { value: "opposition", label: "Opposition" },
] as const;
export type Statut = (typeof STATUTS)[number]["value"];
export const STATUT_LABEL: Record<string, string> = Object.fromEntries(STATUTS.map((s) => [s.value, s.label]));
export const isStatut = (v: unknown): v is Statut => STATUTS.some((s) => s.value === v);

export const TYPES_ACTIVITE = [
  { value: "note", label: "Note" },
  { value: "appel", label: "Appel" },
  { value: "courrier", label: "Courrier" },
  { value: "visite", label: "Visite / porte-à-porte" },
  { value: "email", label: "E-mail" },
] as const;
export const ACTIVITE_LABEL: Record<string, string> = {
  ...Object.fromEntries(TYPES_ACTIVITE.map((t) => [t.value, t.label])),
  statut: "Statut",
  assignation: "Assignation",
};

export const JEU_LABEL: Record<string, string> = { existant: "Existant", neuf: "Neuf" };

export const SYNC_STATUT_LABEL: Record<string, string> = {
  en_cours: "En cours",
  ok: "Terminée",
  partiel: "Partielle (reprise au prochain passage)",
  erreur: "Erreur",
  rien: "Rien de nouveau",
  verrouille: "Déjà en cours",
};

/** "2026-11-24" → "24/11/2026" ; Date → "24/11/2026 14:05". */
export function dateFr(v: string | Date | null | undefined): string {
  if (!v) return "";
  if (v instanceof Date) {
    return v.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" });
  }
  const [y, m, d] = v.slice(0, 10).split("-");
  return d && m && y ? `${d}/${m}/${y}` : v;
}

export const todayIso = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }); // AAAA-MM-JJ
