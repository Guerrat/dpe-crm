/**
 * Synchronisation des DPE ADEME vers la base (voir la spec « Collecte des DPE ADEME par ville et rayon »).
 *
 * - Chaque jour, on lit `dataUpdatedAt` de chaque jeu ; s'il n'a pas changé, seules les zones
 *   jamais synchronisées sont traitées.
 * - Pour chaque zone : requête A (rayon) + requête B (DPE sans coordonnées, par code postal),
 *   filtrées sur date_reception_dpe >= repère − 1 jour.
 * - Budget de temps : on s'arrête proprement avant la limite des fonctions Vercel ;
 *   le passage suivant reprend (les repères des zones terminées sont enregistrés).
 */
import { and, eq, getTableColumns, inArray, lt, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import {
  activites,
  jeuxState,
  logementZones,
  logements,
  reperes,
  syncRuns,
  verrous,
  zones,
  type NewLogement,
  type Zone,
} from "@/db/schema";
import {
  type AdemeRow,
  type HttpOptions,
  type Jeu,
  ApiError,
  JEUX,
  TransientError,
  baseParams,
  datasetUpdatedAt,
  iterLines,
  paramsRayon,
  paramsRepli,
} from "./ademe";
import { getSettings, type SyncSettings } from "./settings";
import { STATUT_LABEL } from "./labels";

export const DEFAULT_LOOKBACK_DAYS = 14;

export interface SyncOptions extends HttpOptions {
  force?: boolean;
  /** Date du jour (tests). */
  today?: Date;
  /** Instant (ms epoch) au-delà duquel on ne commence plus de nouvelle zone ni de nouvelle page. */
  deadline?: number;
  origine?: "cron" | "manuel" | "cli";
}

export interface SyncResult {
  statut: "ok" | "partiel" | "erreur" | "rien" | "verrouille";
  nouveaux: number;
  modifies: number;
  jeuxTraites: Jeu[];
  erreurs: string[];
}

class BudgetEpuise extends Error {}

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return isoDate(d);
};

const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

function codePostal(row: AdemeRow): string | null {
  if (row.code_postal_ban) return String(row.code_postal_ban);
  const brut = row.code_postal_brut;
  return brut === null || brut === undefined || brut === "" ? null : String(brut).padStart(5, "0");
}

/** Transforme une ligne ADEME en ligne de la table logements (voir la spec). */
export function normaliser(row: AdemeRow, jeu: Jeu, localisation: "rayon" | "code_postal"): NewLogement {
  let lat: number | null = null;
  let lon: number | null = null;
  if (row._geopoint) {
    const [la, lo] = String(row._geopoint).split(",");
    lat = Number(la);
    lon = Number(lo);
  }
  return {
    numeroDpe: row.numero_dpe,
    jeu,
    dateEtablissement: str(row.date_etablissement_dpe),
    dateReception: str(row.date_reception_dpe),
    dateModification: str(row.date_derniere_modification_dpe),
    dateFinValidite: str(row.date_fin_validite_dpe),
    remplace: str(row.numero_dpe_remplace),
    type: str(row.type_batiment),
    typologie: str(row.typologie_logement),
    surfaceM2: num(row.surface_habitable_logement),
    anneeConstruction: num(row.annee_construction),
    periodeConstruction: str(row.periode_construction),
    etiquetteDpe: str(row.etiquette_dpe),
    etiquetteGes: str(row.etiquette_ges),
    consoKwhepM2An: num(row.conso_5_usages_par_m2_ep),
    gesKgco2M2An: num(row.emission_ges_5_usages_par_m2),
    adresse: str(row.adresse_ban) ?? str(row.adresse_complete_brut) ?? str(row.adresse_brut),
    numeroVoie: str(row.numero_voie_ban),
    rue: str(row.nom_rue_ban),
    codePostal: codePostal(row),
    commune: str(row.nom_commune_ban) ?? str(row.nom_commune_brut),
    codeInsee: str(row.code_insee_ban),
    complement: str(row.complement_adresse_logement),
    etage: num(row.numero_etage_appartement),
    residence: str(row.nom_residence),
    idBan: str(row.identifiant_ban),
    scoreBan: num(row.score_ban),
    idRnb: str(row.id_rnb),
    immatriculationCopro: str(row.numero_immatriculation_copropriete),
    lat,
    lon,
    localisation,
  };
}

/**
 * Colonnes remplacées quand l'ADEME publie une version plus récente d'un DPE :
 * toutes sauf la clé, les dates techniques et le suivi CRM (statut, assignation, relance…).
 */
const NON_ECRASEES = new Set([
  "numeroDpe", "remplacePar", "firstSeenAt", "updatedAt", "statut", "assigneA", "prochaineAction",
]);
const UPDATE_SET = Object.fromEntries([
  ...Object.entries(getTableColumns(logements))
    .filter(([key]) => !NON_ECRASEES.has(key))
    .map(([key, col]) => [key, sql.raw(`excluded."${col.name}"`)]),
  ["updatedAt", sql`now()`],
]);

/** Suivi auquel l'équipe n'a pas encore touché (alias SQL `nouveau` ou `ancien`). */
const SUIVI_VIERGE = (t: "nouveau" | "ancien") =>
  sql.raw(`(${t}.statut = 'nouveau' and ${t}.assigne_a is null and ${t}.prochaine_action is null)`);

/**
 * Écrit une page de DPE en deux requêtes groupées.
 * Renvoie le nombre de nouveaux et de modifiés.
 */
async function ecrirePage(
  db: Db,
  rows: { data: NewLogement; distanceKm: number | null }[],
  zoneId: number,
): Promise<{ nouveaux: number; modifies: number }> {
  // Un même DPE ne peut pas apparaître deux fois dans un INSERT ... ON CONFLICT.
  const uniques = [...new Map(rows.map((r) => [r.data.numeroDpe, r])).values()];
  if (uniques.length === 0) return { nouveaux: 0, modifies: 0 };

  return db.transaction(async (tx) => {
    // Insère les nouveaux ; met à jour seulement si la date de modification est plus récente.
    // `xmax = 0` distingue une insertion d'une mise à jour (Postgres).
    const written = await tx
      .insert(logements)
      .values(uniques.map((r) => r.data))
      .onConflictDoUpdate({
        target: logements.numeroDpe,
        set: UPDATE_SET,
        setWhere: sql`coalesce(excluded.date_modification, '1900-01-01') > coalesce(${logements.dateModification}, '1900-01-01')`,
      })
      .returning({ inserted: sql<boolean>`(xmax = 0)` });

    await tx
      .insert(logementZones)
      .values(uniques.map((r) => ({ numeroDpe: r.data.numeroDpe!, zoneId, distanceKm: r.distanceKm })))
      .onConflictDoUpdate({
        target: [logementZones.numeroDpe, logementZones.zoneId],
        set: {
          distanceKm: sql`CASE WHEN excluded.distance_km IS NULL THEN ${logementZones.distanceKm}
                               WHEN ${logementZones.distanceKm} IS NULL THEN excluded.distance_km
                               ELSE LEAST(${logementZones.distanceKm}, excluded.distance_km) END`,
        },
      });

    // DPE remplacés. On traite les couples dont l'un des deux est dans la page :
    // l'ancien peut arriver avant le nouveau (synchro précédente) ou après (page suivante).
    const numeros = uniques.map((r) => r.data.numeroDpe!);
    const dansLaPage = or(inArray(sql`nouveau.numero_dpe`, numeros), inArray(sql`ancien.numero_dpe`, numeros));

    // 1. L'ancien pointe vers le nouveau (il est masqué des listes par défaut).
    await tx.execute(sql`
      update logements as ancien set remplace_par = nouveau.numero_dpe
      from logements as nouveau
      where nouveau.remplace = ancien.numero_dpe
        and ancien.remplace_par is distinct from nouveau.numero_dpe
        and ${dansLaPage}`);

    // 2. Le nouveau reprend le suivi de l'ancien (statut, assignation, relance) :
    //    - si personne n'y a encore touché et que l'ancien était suivi ;
    //    - même s'il est déjà suivi quand l'ancien est en opposition : le refus vaut pour la personne,
    //      pas pour un numéro de DPE.
    //    Une seule fois par DPE (la trace « reprise » en fait foi) : si l'équipe lève ensuite
    //    l'opposition sur le nouveau DPE (nouvel occupant, par exemple), la synchro ne la remet pas.
    const repris = await tx.execute<{ numero: string; ancien: string; statut: string }>(sql`
      update logements as nouveau
      set statut = ancien.statut, assigne_a = ancien.assigne_a, prochaine_action = ancien.prochaine_action
      from logements as ancien
      where nouveau.remplace = ancien.numero_dpe
        and ${dansLaPage}
        and not exists (
          select 1 from activites a where a.numero_dpe = nouveau.numero_dpe and a.type = 'reprise'
        )
        and (
          (${SUIVI_VIERGE("nouveau")} and not ${SUIVI_VIERGE("ancien")})
          or (ancien.statut = 'opposition' and nouveau.statut <> 'opposition')
        )
      returning nouveau.numero_dpe as numero, ancien.numero_dpe as ancien, ancien.statut as statut`);
    if (repris.rows.length) {
      await tx.insert(activites).values(
        repris.rows.map((r) => ({
          numeroDpe: r.numero,
          userId: null,
          type: "reprise",
          contenu: `Suivi repris du DPE ${r.ancien}, que celui-ci remplace (statut « ${STATUT_LABEL[r.statut] ?? r.statut} »).`,
        })),
      );
    }

    const nouveaux = written.filter((w) => w.inserted).length;
    return { nouveaux, modifies: written.length - nouveaux };
  });
}

async function syncZone(
  db: Db,
  jeu: Jeu,
  zone: Zone,
  settings: SyncSettings,
  today: Date,
  result: SyncResult,
  opts: SyncOptions,
): Promise<void> {
  const dataset = JEUX[jeu];
  const [rep] = await db
    .select({ repere: reperes.repere })
    .from(reperes)
    .where(and(eq(reperes.jeu, jeu), eq(reperes.zoneId, zone.id)));
  const depuis = rep ? addDays(rep.repere, -1) : addDays(isoDate(today), -DEFAULT_LOOKBACK_DAYS);
  let maxReception = rep?.repere ?? depuis;

  const base = baseParams(depuis, settings.typesBatiment, settings.etiquettesDpe);
  const requetes: ["rayon" | "code_postal", Record<string, string | number>][] = [
    ["rayon", paramsRayon(base, zone.lon, zone.lat, zone.rayonKm)],
  ];
  if (settings.inclureSansCoordonnees && zone.codesPostaux.length) {
    requetes.push(["code_postal", paramsRepli(base, zone.codesPostaux)]);
  }

  for (const [localisation, params] of requetes) {
    for await (const page of iterLines(dataset, params, opts)) {
      const rows = page.map((row) => {
        const data = normaliser(row, jeu, localisation);
        if (data.dateReception && data.dateReception > maxReception) maxReception = data.dateReception;
        const dist = row._geo_distance;
        return { data, distanceKm: typeof dist === "number" ? Math.round(dist / 100) / 10 : null };
      });
      const n = await ecrirePage(db, rows, zone.id);
      result.nouveaux += n.nouveaux;
      result.modifies += n.modifies;
      if (opts.deadline && Date.now() > opts.deadline) throw new BudgetEpuise();
    }
  }

  await db
    .insert(reperes)
    .values({ jeu, zoneId: zone.id, repere: maxReception })
    .onConflictDoUpdate({ target: [reperes.jeu, reperes.zoneId], set: { repere: maxReception } });
}

/** Prend le verrou de synchro pour 5 minutes. Renvoie false s'il est déjà pris. */
async function prendreVerrou(db: Db): Promise<boolean> {
  await db.insert(verrous).values({ nom: "sync", jusquA: new Date(0) }).onConflictDoNothing();
  const pris = await db
    .update(verrous)
    .set({ jusquA: sql`now() + interval '5 minutes'` })
    .where(and(eq(verrous.nom, "sync"), lt(verrous.jusquA, sql`now()`)))
    .returning({ nom: verrous.nom });
  return pris.length === 1;
}

async function libererVerrou(db: Db) {
  await db.update(verrous).set({ jusquA: new Date(0) }).where(eq(verrous.nom, "sync"));
}

export async function runSync(db: Db, opts: SyncOptions = {}): Promise<SyncResult> {
  const result: SyncResult = { statut: "rien", nouveaux: 0, modifies: 0, jeuxTraites: [], erreurs: [] };
  if (!(await prendreVerrou(db))) {
    result.statut = "verrouille";
    return result;
  }

  const [run] = await db
    .insert(syncRuns)
    .values({ origine: opts.origine ?? "manuel" })
    .returning({ id: syncRuns.id });
  const today = opts.today ?? new Date();
  let partiel = false;

  try {
    const settings = await getSettings(db);
    const zonesActives = await db.select().from(zones).where(eq(zones.actif, true));

    for (const jeu of settings.jeux) {
      if (opts.deadline && Date.now() > opts.deadline) {
        partiel = true;
        break;
      }
      try {
        const updatedAt = await datasetUpdatedAt(JEUX[jeu], opts);
        const [prev] = await db.select().from(jeuxState).where(eq(jeuxState.jeu, jeu));
        const versionChangee = opts.force || !prev || prev.dataUpdatedAt !== updatedAt;

        let aTraiter = zonesActives;
        if (!versionChangee) {
          // Version inchangée : seules les zones jamais synchronisées sont traitées.
          const ids = zonesActives.map((z) => z.id);
          const deja = ids.length
            ? await db
                .select({ zoneId: reperes.zoneId })
                .from(reperes)
                .where(and(eq(reperes.jeu, jeu), inArray(reperes.zoneId, ids)))
            : [];
          const dejaIds = new Set(deja.map((d) => d.zoneId));
          aTraiter = zonesActives.filter((z) => !dejaIds.has(z.id));
        }
        if (aTraiter.length === 0) continue;

        for (const zone of aTraiter) {
          if (opts.deadline && Date.now() > opts.deadline) throw new BudgetEpuise();
          await syncZone(db, jeu, zone, settings, today, result, opts);
        }
        await db
          .insert(jeuxState)
          .values({ jeu, dataUpdatedAt: updatedAt })
          .onConflictDoUpdate({ target: jeuxState.jeu, set: { dataUpdatedAt: updatedAt } });
        result.jeuxTraites.push(jeu);
      } catch (err) {
        if (err instanceof BudgetEpuise) {
          partiel = true;
          break;
        }
        if (err instanceof ApiError || err instanceof TransientError) {
          result.erreurs.push(`${jeu} : ${err.message}`);
          continue;
        }
        throw err;
      }
    }
    result.statut = result.erreurs.length
      ? "erreur"
      : partiel
        ? "partiel"
        : result.jeuxTraites.length
          ? "ok"
          : "rien";
  } catch (err) {
    result.statut = "erreur";
    result.erreurs.push(err instanceof Error ? err.message : String(err));
  } finally {
    await db
      .update(syncRuns)
      .set({
        finishedAt: sql`now()`,
        statut: result.statut,
        nouveaux: result.nouveaux,
        modifies: result.modifies,
        message:
          [partiel ? "Budget de temps atteint : reprise au prochain passage." : "", ...result.erreurs]
            .filter(Boolean)
            .join(" ; ") || null,
      })
      .where(eq(syncRuns.id, run.id));
    await libererVerrou(db);
  }
  return result;
}
