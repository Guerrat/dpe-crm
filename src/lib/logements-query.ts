import "server-only";
import { and, desc, eq, gte, ilike, inArray, isNotNull, isNull, like, lte, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { logements, users } from "@/db/schema";
import { isStatut, todayIso } from "./labels";
import { ETIQUETTES, TYPES_BATIMENT } from "./settings";
import { ENERGIES, METHODE_GENEREE_IMMEUBLE } from "./dpe-regles";
import { NIVEAUX, niveauSql, scoreSql, type Niveau } from "./potentiel";

export type SearchParams = Record<string, string | string[] | undefined>;

/** Créé ou mis à jour aujourd'hui (heure de Paris) : `updated_at` vaut la date d'import, puis celle de la dernière mise à jour ADEME. */
export const estNouveau = sql<boolean>`(${logements.updatedAt} at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date`;

export interface Filters {
  q: string;
  zone: string;
  jeu: string;
  type: string;
  etiquettes: string[];
  statut: string;
  assigne: string; // "", "moi", "personne", ou un id
  depuis: string;
  relance: boolean;
  opposition: boolean;
  /** Seulement les DPE créés ou mis à jour aujourd'hui. */
  nouveau: boolean;
  /** Inclure les DPE remplacés par un plus récent (masqués par défaut). */
  remplaces: boolean;
  /** Surface habitable en m² (null = pas de borne). */
  surfaceMin: number | null;
  surfaceMax: number | null;
  /** Écarter les DPE d'appartement générés depuis le DPE de l'immeuble (pas de visite du logement). */
  sansImmeuble: boolean;
  /** Famille d'énergie de chauffage (voir ENERGIES), "" = toutes. */
  energie: string;
  /** Niveau de potentiel (voir NIVEAUX), "" = tous. */
  niveau: Niveau | "";
  /** Ordre de la liste : les plus récents (défaut) ou le meilleur potentiel d'abord. */
  tri: "recent" | "potentiel";
}

/** Logement à jour : pas remplacé par un DPE plus récent. */
export const nonRemplace = isNull(logements.remplacePar);

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const all = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);
/** "45", "45,5" ou "45.5" → 45,5 ; vide, négatif ou illisible → null. */
const surface = (v: string | string[] | undefined) => {
  const s = first(v).trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
};

export function parseFilters(sp: SearchParams): Filters {
  return {
    q: first(sp.q).trim(),
    zone: first(sp.zone),
    jeu: first(sp.jeu),
    type: first(sp.type),
    etiquettes: all(sp.etiquette).filter((e) => ETIQUETTES.includes(e)),
    statut: first(sp.statut),
    assigne: first(sp.assigne),
    depuis: /^\d{4}-\d{2}-\d{2}$/.test(first(sp.depuis)) ? first(sp.depuis) : "",
    relance: first(sp.relance) === "1",
    opposition: first(sp.opposition) === "1",
    nouveau: first(sp.nouveau) === "1",
    remplaces: first(sp.remplaces) === "1",
    surfaceMin: surface(sp.surface_min),
    surfaceMax: surface(sp.surface_max),
    sansImmeuble: first(sp.sans_immeuble) === "1",
    energie: ENERGIES.some((e) => e.value === first(sp.energie)) ? first(sp.energie) : "",
    niveau: NIVEAUX.find((n) => n.value === first(sp.niveau))?.value ?? "",
    tri: first(sp.tri) === "potentiel" ? "potentiel" : "recent",
  };
}

export function whereFor(f: Filters, userId: number): SQL | undefined {
  const c: (SQL | undefined)[] = [];
  if (f.q) {
    const like = `%${f.q}%`;
    c.push(
      or(
        ilike(logements.adresse, like),
        ilike(logements.commune, like),
        ilike(logements.numeroDpe, like),
        ilike(logements.complement, like),
        ilike(logements.residence, like),
      ),
    );
  }
  if (/^\d+$/.test(f.zone)) {
    c.push(
      sql`exists (select 1 from logement_zones x where x.numero_dpe = ${logements.numeroDpe} and x.zone_id = ${Number(f.zone)})`,
    );
  } else if (f.zone === "aucune") {
    // Logements rattachés à aucune zone (par exemple après la suppression d'une zone).
    c.push(sql`not exists (select 1 from logement_zones x where x.numero_dpe = ${logements.numeroDpe})`);
  }
  if (f.jeu === "existant" || f.jeu === "neuf") c.push(eq(logements.jeu, f.jeu));
  if (TYPES_BATIMENT.includes(f.type)) c.push(eq(logements.type, f.type));
  if (f.etiquettes.length) c.push(inArray(logements.etiquetteDpe, f.etiquettes));
  if (isStatut(f.statut)) c.push(eq(logements.statut, f.statut));
  else if (!f.opposition) c.push(ne(logements.statut, "opposition"));
  if (f.assigne === "moi") c.push(eq(logements.assigneA, userId));
  else if (f.assigne === "personne") c.push(isNull(logements.assigneA));
  else if (/^\d+$/.test(f.assigne)) c.push(eq(logements.assigneA, Number(f.assigne)));
  if (f.depuis) c.push(sql`${logements.dateReception} >= ${f.depuis}`);
  if (f.nouveau) c.push(estNouveau);
  if (f.relance) c.push(and(isNotNull(logements.prochaineAction), lte(logements.prochaineAction, todayIso())));
  if (f.surfaceMin !== null) c.push(gte(logements.surfaceM2, f.surfaceMin));
  if (f.surfaceMax !== null) c.push(lte(logements.surfaceM2, f.surfaceMax));
  if (!f.remplaces) c.push(nonRemplace);
  // `is distinct from` garde les DPE pas encore complétés (méthode inconnue).
  if (f.sansImmeuble) c.push(sql`${logements.methodeDpe} is distinct from ${METHODE_GENEREE_IMMEUBLE}`);
  const energie = ENERGIES.find((e) => e.value === f.energie);
  if (energie) c.push(or(...energie.motifs.map((m) => like(logements.energieChauffage, m))));
  if (f.niveau) c.push(niveauSql(f.niveau, todayIso()));
  return and(...c);
}

export function listSelect(db: Db) {
  return db
    .select({
      numeroDpe: logements.numeroDpe,
      jeu: logements.jeu,
      dateReception: logements.dateReception,
      type: logements.type,
      typologie: logements.typologie,
      surfaceM2: logements.surfaceM2,
      etiquetteDpe: logements.etiquetteDpe,
      etiquetteGes: logements.etiquetteGes,
      adresse: logements.adresse,
      complement: logements.complement,
      etage: logements.etage,
      residence: logements.residence,
      codePostal: logements.codePostal,
      commune: logements.commune,
      statut: logements.statut,
      remplacePar: logements.remplacePar,
      methodeDpe: logements.methodeDpe,
      coutAnnuelEur: logements.coutAnnuelEur,
      energieChauffage: logements.energieChauffage,
      prochaineAction: logements.prochaineAction,
      lat: logements.lat,
      lon: logements.lon,
      localisation: logements.localisation,
      assigneNom: users.nom,
      nouveau: estNouveau,
      score: scoreSql(todayIso()),
      distanceKm: sql<number | null>`(select min(x.distance_km) from logement_zones x where x.numero_dpe = ${logements.numeroDpe})`,
      zonesNoms: sql<string | null>`(select string_agg(z.nom, ', ' order by z.nom) from logement_zones x join zones z on z.id = x.zone_id where x.numero_dpe = ${logements.numeroDpe})`,
    })
    .from(logements)
    .leftJoin(users, eq(users.id, logements.assigneA));
}

export const ORDER: SQL[] = [desc(logements.dateReception), sql`${logements.numeroDpe}`];

/** Ordre de la liste et de l'export : par date, ou par potentiel (hors prospection en dernier). */
export function orderFor(f: Filters): SQL[] {
  if (f.tri !== "potentiel") return ORDER;
  return [sql`${scoreSql(todayIso())} desc nulls last`, ...ORDER];
}
