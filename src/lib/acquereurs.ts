/**
 * Acquéreurs et matching (lot 6) : quels logements repérés correspondent à la recherche d'un acquéreur,
 * et, dans l'autre sens, quels acquéreurs pourraient être intéressés par un logement.
 *
 * Une seule règle, `correspondance()`, utilisée dans les deux sens. La requête SQL `prefiltre()` ne fait
 * qu'écarter en base ce que la règle écarterait de toute façon (un test le vérifie).
 *
 * La pertinence (0 à 100) mesure l'adéquation à la recherche : surface 50, pièces 25, terrain 25.
 * Elle ne dit rien de la probabilité de vente : c'est le rôle du score de potentiel.
 */
import { and, eq, gte, inArray, isNull, lte, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { acquereurs, logements, users, type Acquereur } from "@/db/schema";
import { ETIQUETTES, TYPES_RECHERCHE } from "./labels";
import { scoreSql } from "./potentiel";

export { ETIQUETTES, TYPES_RECHERCHE };
/** Tolérance sur la surface : un logement un peu hors fourchette reste proposé, avec moins de points. */
export const TOLERANCE_SURFACE = 0.1;
/** Statuts à ne pas proposer : le propriétaire ne vend pas, ou ne veut pas être contacté. */
export const STATUTS_EXCLUS = ["opposition", "pas_interesse", "mandat_perdu"];
const POINTS = { surface: 50, pieces: 25, terrain: 25 };

export type Criteres = Pick<
  Acquereur,
  "types" | "surfaceMin" | "surfaceMax" | "piecesMin" | "terrainMin" | "zoneIds" | "codesPostaux" | "etiquettes"
>;

export interface BienMatching {
  type: string | null;
  surfaceM2: number | null;
  typologie: string | null;
  etiquetteDpe: string | null;
  codePostal: string | null;
  statut: string;
  remplacePar: string | null;
  surfaceParcelleM2: number | null;
  /** Zones auxquelles le logement est rattaché. */
  zoneIds: number[];
}

export interface Raison {
  points: number;
  texte: string;
}
export interface Correspondance {
  pertinence: number;
  raisons: Raison[];
}

/** « T4 » → 4 ; « T7 ou plus » → 7. */
export function piecesDe(typologie: string | null): number | null {
  const m = typologie?.match(/^T(\d+)/);
  return m ? Number(m[1]) : null;
}

const m2 = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} m²`;
const typesVoulus = (c: Criteres) => (c.types.length ? c.types : TYPES_RECHERCHE.map((t) => t.value as string));
const dansSecteur = (c: Criteres, b: BienMatching) =>
  (c.zoneIds.length === 0 && c.codesPostaux.length === 0) ||
  b.zoneIds.some((z) => c.zoneIds.includes(z)) ||
  (b.codePostal !== null && c.codesPostaux.includes(b.codePostal));

/** Le logement correspond-il à la recherche ? null si non, sinon la pertinence et ses raisons. */
export function correspondance(c: Criteres, b: BienMatching): Correspondance | null {
  if (b.remplacePar || STATUTS_EXCLUS.includes(b.statut)) return null;
  if (!b.type || !typesVoulus(c).includes(b.type)) return null;
  if (c.etiquettes.length && b.etiquetteDpe && !c.etiquettes.includes(b.etiquetteDpe)) return null;
  if (!dansSecteur(c, b)) return null;

  const raisons: Raison[] = [];

  // Surface
  if (c.surfaceMin === null && c.surfaceMax === null) raisons.push({ points: POINTS.surface, texte: "Surface : pas de critère." });
  else if (b.surfaceM2 === null) raisons.push({ points: 10, texte: "Surface inconnue : à vérifier." });
  else {
    const s = b.surfaceM2;
    const dedans = (c.surfaceMin === null || s >= c.surfaceMin) && (c.surfaceMax === null || s <= c.surfaceMax);
    const proche =
      (c.surfaceMin === null || s >= c.surfaceMin * (1 - TOLERANCE_SURFACE)) &&
      (c.surfaceMax === null || s <= c.surfaceMax * (1 + TOLERANCE_SURFACE));
    if (!proche) return null;
    raisons.push(
      dedans
        ? { points: POINTS.surface, texte: `${m2(s)} : dans la recherche.` }
        : { points: 20, texte: `${m2(s)} : un peu ${c.surfaceMin !== null && s < c.surfaceMin ? "petit" : "grand"} (moins de 10 % d’écart).` },
    );
  }

  // Pièces : la typologie du DPE est souvent approximative (beaucoup de « T1 » par défaut) : jamais éliminatoire.
  const pieces = piecesDe(b.typologie);
  if (c.piecesMin === null) raisons.push({ points: POINTS.pieces, texte: "Pièces : pas de critère." });
  else if (pieces === null) raisons.push({ points: 10, texte: "Nombre de pièces inconnu." });
  else if (pieces >= c.piecesMin) raisons.push({ points: POINTS.pieces, texte: `${b.typologie} : au moins ${c.piecesMin} pièces.` });
  else raisons.push({ points: 0, texte: `${b.typologie} d’après le DPE, à vérifier (la typologie y est souvent approximative).` });

  // Terrain : surface de la parcelle cadastrale, connue une fois la fiche ouverte (lot 5).
  if (c.terrainMin === null) raisons.push({ points: POINTS.terrain, texte: "Terrain : pas de critère." });
  else if (b.type !== "maison") raisons.push({ points: 10, texte: "Appartement : terrain ou jardin à vérifier." });
  else if (b.surfaceParcelleM2 === null) raisons.push({ points: 10, texte: "Terrain pas encore connu : ouvrez la fiche pour le chercher." });
  else if (b.surfaceParcelleM2 >= c.terrainMin) raisons.push({ points: POINTS.terrain, texte: `Parcelle de ${m2(b.surfaceParcelleM2)}.` });
  else return null;

  return { pertinence: raisons.reduce((s, r) => s + r.points, 0), raisons };
}

// --- En base ------------------------------------------------------------------------------

/** Conditions SQL nécessaires à une correspondance (elles écartent seulement ce que la règle écarterait). */
export function prefiltre(c: Criteres): SQL {
  const conds: (SQL | undefined)[] = [
    isNull(logements.remplacePar),
    notInArray(logements.statut, STATUTS_EXCLUS),
    inArray(logements.type, typesVoulus(c)),
  ];
  if (c.etiquettes.length) conds.push(or(isNull(logements.etiquetteDpe), inArray(logements.etiquetteDpe, c.etiquettes)));
  if (c.surfaceMin !== null) conds.push(or(isNull(logements.surfaceM2), gte(logements.surfaceM2, c.surfaceMin * (1 - TOLERANCE_SURFACE))));
  if (c.surfaceMax !== null) conds.push(or(isNull(logements.surfaceM2), lte(logements.surfaceM2, c.surfaceMax * (1 + TOLERANCE_SURFACE))));
  if (c.terrainMin !== null) {
    conds.push(sql`(${logements.type} <> 'maison' or ${logements.surfaceParcelleM2} is null or ${logements.surfaceParcelleM2} >= ${c.terrainMin})`);
  }
  if (c.zoneIds.length || c.codesPostaux.length) {
    const secteur: SQL[] = [];
    if (c.zoneIds.length) {
      secteur.push(
        sql`exists (select 1 from logement_zones x where x.numero_dpe = "logements"."numero_dpe" and x.zone_id in (${sql.join(c.zoneIds.map((z) => sql`${z}`), sql`, `)}))`,
      );
    }
    if (c.codesPostaux.length) secteur.push(inArray(logements.codePostal, c.codesPostaux));
    conds.push(or(...secteur));
  }
  return and(...conds)!;
}

// Colonne écrite en entier : dans une liste de champs, Drizzle omet le nom de la table, et
// « x.numero_dpe = "numero_dpe" » comparerait la sous-requête à elle-même.
const zonesDuLogement = sql<number[]>`coalesce((select json_agg(x.zone_id) from logement_zones x where x.numero_dpe = "logements"."numero_dpe"), '[]'::json)`;

export const champsBien = {
  numeroDpe: logements.numeroDpe,
  adresse: logements.adresse,
  commune: logements.commune,
  type: logements.type,
  surfaceM2: logements.surfaceM2,
  typologie: logements.typologie,
  etiquetteDpe: logements.etiquetteDpe,
  codePostal: logements.codePostal,
  statut: logements.statut,
  remplacePar: logements.remplacePar,
  surfaceParcelleM2: logements.surfaceParcelleM2,
  dateReception: logements.dateReception,
  zoneIds: zonesDuLogement,
};

export type BienPropose = BienMatching & {
  numeroDpe: string;
  adresse: string | null;
  commune: string | null;
  dateReception: string | null;
  score: number | null;
} & Correspondance;

/**
 * Logements correspondant à la recherche, du plus pertinent au moins pertinent ; à pertinence égale,
 * les mandats signés d'abord (proposables tout de suite), puis le meilleur potentiel, puis le plus récent.
 */
export async function biensPour(db: Db, c: Criteres, aujourdHui: string): Promise<BienPropose[]> {
  const rows = await db
    .select({ ...champsBien, score: scoreSql(aujourdHui) })
    .from(logements)
    .where(prefiltre(c));
  return rows
    .map((r) => {
      const m = correspondance(c, r);
      return m ? { ...r, ...m } : null;
    })
    .filter((r): r is BienPropose => r !== null)
    .sort(
      (a, b) =>
        b.pertinence - a.pertinence ||
        Number(b.statut === "mandat_signe") - Number(a.statut === "mandat_signe") ||
        (b.score ?? -1) - (a.score ?? -1) ||
        (b.dateReception ?? "").localeCompare(a.dateReception ?? ""),
    );
}

export type AcquereurInteresse = Pick<Acquereur, "id" | "nom" | "budgetMax"> & { conseiller: string | null } & Correspondance;

/** Acquéreurs actifs dont la recherche correspond au logement, du plus pertinent au moins pertinent. */
export async function acquereursPour(db: Db, b: BienMatching): Promise<AcquereurInteresse[]> {
  const actifs = await db
    .select({ acquereur: acquereurs, conseiller: users.nom })
    .from(acquereurs)
    .leftJoin(users, eq(users.id, acquereurs.conseillerId))
    .where(eq(acquereurs.actif, true));
  return actifs
    .map(({ acquereur: a, conseiller }) => {
      const m = correspondance(a, b);
      return m ? { id: a.id, nom: a.nom, budgetMax: a.budgetMax, conseiller, ...m } : null;
    })
    .filter((x): x is AcquereurInteresse => x !== null)
    .sort((x, y) => y.pertinence - x.pertinence || x.nom.localeCompare(y.nom, "fr"));
}

/** Zone supprimée : on la retire des recherches, sinon ces acquéreurs ne trouveraient plus rien. */
export async function retirerZoneDesAcquereurs(db: Pick<Db, "execute">, zoneId: number) {
  await db.execute(sql`
    update acquereurs set zone_ids = coalesce(
      (select jsonb_agg(e) from jsonb_array_elements(zone_ids) e where e <> to_jsonb(${zoneId}::int)), '[]'::jsonb)
    where zone_ids @> to_jsonb(array[${zoneId}::int])`);
}

// --- Formulaire -----------------------------------------------------------------------------

export type DonneesAcquereur = Omit<Acquereur, "id" | "actif" | "createdAt" | "updatedAt">;

const texte = (fd: FormData, cle: string, max = 200) => {
  const v = String(fd.get(cle) ?? "").trim().slice(0, max);
  return v === "" ? null : v;
};

/** Lit et vérifie le formulaire acquéreur. */
export function lireAcquereur(fd: FormData): { donnees: DonneesAcquereur } | { erreur: string } {
  const nom = texte(fd, "nom", 120);
  if (!nom) return { erreur: "Indiquez le nom de l’acquéreur." };
  const email = texte(fd, "email");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { erreur: "L’adresse e-mail n’est pas valide." };

  const entier = (cle: string, libelle: string, max: number): number | null | string => {
    const brut = String(fd.get(cle) ?? "").replace(/[\s  ]/g, "");
    if (brut === "") return null;
    const n = Number(brut.replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > max) return `${libelle} : nombre entre 0 et ${max.toLocaleString("fr-FR")} attendu.`;
    return Math.round(n);
  };
  const champs = {
    surfaceMin: entier("surfaceMin", "Surface minimale", 10_000),
    surfaceMax: entier("surfaceMax", "Surface maximale", 10_000),
    piecesMin: entier("piecesMin", "Pièces", 20),
    terrainMin: entier("terrainMin", "Terrain", 1_000_000),
    budgetMax: entier("budgetMax", "Budget", 100_000_000),
    conseillerId: entier("conseillerId", "Conseiller", 1_000_000_000),
  };
  const erreur = Object.values(champs).find((v) => typeof v === "string");
  if (erreur) return { erreur: erreur as string };
  const n = champs as Record<keyof typeof champs, number | null>;
  if (n.surfaceMin !== null && n.surfaceMax !== null && n.surfaceMin > n.surfaceMax) {
    return { erreur: "La surface minimale dépasse la surface maximale." };
  }

  const codes = String(fd.get("codesPostaux") ?? "").split(/[\s,;]+/).filter(Boolean);
  const invalide = codes.find((cp) => !/^\d{5}$/.test(cp));
  if (invalide) return { erreur: `Code postal invalide : « ${invalide} » (5 chiffres attendus).` };

  const types = fd.getAll("types").map(String).filter((t) => TYPES_RECHERCHE.some((x) => x.value === t));
  const etiquettes = fd.getAll("etiquettes").map(String).filter((e) => (ETIQUETTES as readonly string[]).includes(e));
  if (fd.has("etiquettesEnvoyees") && etiquettes.length === 0) return { erreur: "Cochez au moins une étiquette DPE." };

  return {
    donnees: {
      nom,
      telephone: texte(fd, "telephone", 40),
      email,
      notes: texte(fd, "notes", 2000),
      // Les deux types cochés, ou aucun : pas de filtre.
      types: types.length === TYPES_RECHERCHE.length ? [] : types,
      ...n,
      zoneIds: [...new Set(fd.getAll("zoneIds").map(Number).filter((z) => Number.isInteger(z) && z > 0))],
      codesPostaux: [...new Set(codes)],
      etiquettes: etiquettes.length === ETIQUETTES.length ? [] : etiquettes,
    },
  };
}

/** Résumé lisible d'une recherche : « Maison · 100 à 150 m² · 4 pièces et plus · terrain 500 m² · jusqu'à 450 000 € ». */
export function resumeRecherche(a: Criteres & Pick<Acquereur, "budgetMax">, nomsZones: Record<number, string> = {}): string {
  const surface =
    a.surfaceMin !== null && a.surfaceMax !== null
      ? `${a.surfaceMin} à ${m2(a.surfaceMax)}`
      : a.surfaceMin !== null
        ? `${m2(a.surfaceMin)} et plus`
        : a.surfaceMax !== null
          ? `jusqu’à ${m2(a.surfaceMax)}`
          : null;
  const secteur = [...a.zoneIds.map((z) => nomsZones[z]).filter(Boolean), ...a.codesPostaux].join(", ");
  return (
    [
      a.types.length ? a.types.map((t) => TYPES_RECHERCHE.find((x) => x.value === t)?.label ?? t).join(" ou ") : "Maison ou appartement",
      surface,
      a.piecesMin !== null ? `${a.piecesMin} pièces et plus` : null,
      a.terrainMin !== null ? `terrain ${m2(a.terrainMin)}` : null,
      a.etiquettes.length ? `DPE ${a.etiquettes.join(", ")}` : null,
      a.budgetMax !== null ? `jusqu’à ${a.budgetMax.toLocaleString("fr-FR")} €` : null,
      secteur || null,
    ]
      .filter(Boolean)
      .join(" · ")
  );
}
