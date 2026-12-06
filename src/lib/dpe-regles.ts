/**
 * Règles métier tirées des données du DPE : calendrier de la loi Climat, méthode du DPE,
 * coefficient de l'électricité, énergies de chauffage. Fonctions pures, sans base ni réseau.
 * Sources vérifiées le 06/12/2026 (service-public.gouv.fr, ecologie.gouv.fr).
 */

// --- Location : calendrier de la loi Climat et résilience ---------------------------------

/**
 * Année à partir de laquelle un logement de cette étiquette n'est plus « décent » pour un nouveau bail
 * (ni un renouvellement). Métropole : G 2025, F 2028, E 2034. Départements d'outre-mer : G 2028, F 2031.
 */
const CALENDRIER_METROPOLE: Record<string, number> = { G: 2025, F: 2028, E: 2034 };
const CALENDRIER_DROM: Record<string, number> = { G: 2028, F: 2031 };
/** Guadeloupe, Martinique, Guyane, La Réunion, Mayotte. */
const PREFIXES_DROM = ["971", "972", "973", "974", "976"];

export interface EcheanceLocation {
  annee: number;
  /** true si l'interdiction s'applique déjà à la date donnée. */
  enVigueur: boolean;
  /** « Passoire thermique » : étiquette F ou G. */
  passoire: boolean;
  texte: string;
}

export function echeanceLocation(
  etiquette: string | null,
  codePostal: string | null,
  aujourdHui: Date = new Date(),
): EcheanceLocation | null {
  if (!etiquette) return null;
  let calendrier = CALENDRIER_METROPOLE;
  if (codePostal?.startsWith("97") || codePostal?.startsWith("98")) {
    // Hors DROM (Saint-Pierre-et-Miquelon, Saint-Barthélemy…), le calendrier diffère : on ne dit rien.
    if (!PREFIXES_DROM.some((p) => codePostal.startsWith(p))) return null;
    calendrier = CALENDRIER_DROM;
  }
  const annee = calendrier[etiquette];
  if (!annee) return null;
  const enVigueur = aujourdHui >= new Date(`${annee}-01-01T00:00:00+01:00`);
  return {
    annee,
    enVigueur,
    passoire: etiquette === "F" || etiquette === "G",
    texte: enVigueur
      ? `Interdit à la location depuis le 1er janvier ${annee} : plus de nouveau bail ni de renouvellement.`
      : `Interdit à la location à partir du 1er janvier ${annee} (nouveaux baux et renouvellements).`,
  };
}

// --- Coefficient de l'électricité ---------------------------------------------------------

/**
 * Coefficient de conversion en énergie primaire de l'électricité selon la date d'établissement du DPE :
 * 2,3 jusqu'en 2025, 1,9 en 2026, 1,7 à partir du 1er janvier 2027.
 */
export function coefficientElectricite(date: string | Date): number {
  const iso = typeof date === "string" ? date : date.toISOString().slice(0, 10);
  if (iso < "2026-01-01") return 2.3;
  if (iso < "2027-01-01") return 1.9;
  return 1.7;
}

/**
 * Logement chauffé à l'électricité dont le DPE a été calculé avec un coefficient plus élevé
 * que celui en vigueur : son étiquette peut être meilleure aujourd'hui (argument de prospection).
 */
export function etiquetteAReevaluer(
  l: { energieChauffage: string | null; dateEtablissement: string | null; etiquetteDpe: string | null },
  aujourdHui: Date = new Date(),
): { avant: number; maintenant: number } | null {
  if (!l.energieChauffage?.startsWith("Électricité") || !l.dateEtablissement) return null;
  if (!l.etiquetteDpe || l.etiquetteDpe < "C") return null; // A ou B : rien à gagner qui compte.
  const avant = coefficientElectricite(l.dateEtablissement);
  const maintenant = coefficientElectricite(aujourdHui);
  return avant > maintenant ? { avant, maintenant } : null;
}

// --- Méthode du DPE -----------------------------------------------------------------------

export type GenreDpe = "logement" | "genere_immeuble" | "immeuble" | "etude_neuf";

/** Classe la `methode_application_dpe` de l'ADEME en quatre genres lisibles. */
export function genreDpe(methode: string | null): GenreDpe | null {
  if (!methode) return null;
  const m = methode.toLowerCase();
  if (m.includes("généré à partir des données dpe immeuble")) return "genere_immeuble";
  if (m.includes("étude")) return "etude_neuf";
  if (m.includes("immeuble collectif")) return "immeuble";
  return "logement";
}

export const GENRE_DPE_LABEL: Record<GenreDpe, string> = {
  logement: "DPE du logement",
  genere_immeuble: "Généré depuis le DPE de l’immeuble",
  immeuble: "DPE de l’immeuble entier",
  etude_neuf: "Étude thermique du neuf",
};

/** Valeur ADEME exacte des DPE générés depuis l'immeuble (pour filtrer en SQL). */
export const METHODE_GENEREE_IMMEUBLE = "dpe appartement généré à partir des données DPE immeuble";

// --- Énergies de chauffage ----------------------------------------------------------------

/** Familles d'énergie proposées dans les filtres, avec les motifs LIKE des valeurs ADEME. */
export const ENERGIES: { value: string; label: string; motifs: string[] }[] = [
  { value: "electricite", label: "Électricité", motifs: ["Électricité%"] },
  { value: "gaz", label: "Gaz", motifs: ["Gaz naturel", "GPL", "Propane", "Butane"] },
  { value: "fioul", label: "Fioul", motifs: ["Fioul%"] },
  { value: "bois", label: "Bois", motifs: ["Bois%"] },
  { value: "reseau", label: "Réseau de chaleur", motifs: ["Réseau%"] },
  { value: "charbon", label: "Charbon", motifs: ["Charbon"] },
];

// --- Isolation ----------------------------------------------------------------------------

export const ISOLATION_COULEUR: Record<string, string> = {
  insuffisante: "bg-[#fde4e2] text-[#9b2c24]",
  moyenne: "bg-[#ffeac2] text-[#7a4a00]",
  bonne: "bg-[#dcf0e1] text-[#1f6337]",
  "très bonne": "bg-[#2f7a4c] text-white",
};
