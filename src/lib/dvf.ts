/**
 * Ventes immobilières DVF (Demandes de valeurs foncières, DGFiP), version géolocalisée d'Etalab (geo-dvf).
 *
 * - Un fichier CSV par commune et par année, sur data.gouv.fr. Les cinq dernières années seulement
 *   (2021 à 2025 au 07/12/2026), avec plusieurs mois de retard.
 * - L'Alsace-Moselle (57, 67, 68) et Mayotte ne sont pas couverts (livre foncier).
 * - Les fichiers d'une commune sont chargés en base à la première fiche ouverte, puis gardés 60 jours.
 * - Licence : pas de réidentification des personnes, pas d'indexation par les moteurs de recherche.
 *   L'app est privée : rien n'est publié.
 */
import { and, desc, eq, gte, lte } from "drizzle-orm";
import type { Db } from "@/db";
import { dvfCommunes, dvfVentes, type VenteDvf } from "@/db/schema";
import { ApiError, type Fetcher } from "./ademe";
import { metresParDegre } from "./cadastre";

export const DVF_URL = process.env.DVF_URL ?? "https://files.data.gouv.fr/geo-dvf/latest/csv";
/** Les ventes d'une commune sont relues après ce délai (DVF est publié deux fois par an). */
export const DUREE_VALIDITE_JOURS = 60;
const DEPARTEMENTS_HORS_DVF = ["57", "67", "68", "976"];

// --- Commune ------------------------------------------------------------------------------

/**
 * Code commune utilisé par DVF. Paris, Lyon et Marseille sont publiés par arrondissement :
 * si on a le code de la ville entière, on le déduit du code postal.
 */
export function communeDvf(codeInsee: string | null, codePostal: string | null): string | null {
  if (!codeInsee) return null;
  const cp = codePostal ?? "";
  if (codeInsee === "75056" && cp === "75116") return "75116"; // 16e, partie nord
  if (codeInsee === "75056" && /^750\d\d$/.test(cp)) return `751${cp.slice(3)}`;
  if (codeInsee === "69123" && /^6900\d$/.test(cp)) return `6938${cp.slice(4)}`;
  if (codeInsee === "13055" && /^130\d\d$/.test(cp)) return `132${cp.slice(3)}`;
  return codeInsee;
}

export const departementDe = (commune: string) => (commune.startsWith("97") ? commune.slice(0, 3) : commune.slice(0, 2));
export const horsDvf = (commune: string) => DEPARTEMENTS_HORS_DVF.includes(departementDe(commune));

/** Années à demander : les six dernières années civiles terminées (celles qui n'existent pas sont ignorées). */
export function anneesDvf(aujourdHui: string): number[] {
  const an = Number(aujourdHui.slice(0, 4));
  return Array.from({ length: 6 }, (_, i) => an - 6 + i);
}

// --- Lecture des fichiers ----------------------------------------------------------------

/** CSV simple (virgules, guillemets doublés) → lignes de champs. */
export function lireCsv(texte: string): string[][] {
  const lignes: string[][] = [];
  let ligne: string[] = [];
  let champ = "";
  let guillemets = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (guillemets) {
      if (c === '"' && texte[i + 1] === '"') {
        champ += '"';
        i++;
      } else if (c === '"') guillemets = false;
      else champ += c;
    } else if (c === '"') guillemets = true;
    else if (c === ",") {
      ligne.push(champ);
      champ = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && texte[i + 1] === "\n") i++;
      ligne.push(champ);
      if (ligne.length > 1 || ligne[0] !== "") lignes.push(ligne);
      ligne = [];
      champ = "";
    } else champ += c;
  }
  if (champ !== "" || ligne.length) {
    ligne.push(champ);
    lignes.push(ligne);
  }
  return lignes;
}

type NouvelleVente = typeof dvfVentes.$inferInsert;
const TYPES_LOGEMENT: Record<string, "maison" | "appartement"> = { Maison: "maison", Appartement: "appartement" };

/**
 * Ventes d'un seul logement extraites d'un fichier geo-dvf. Une mutation compte plusieurs lignes
 * (un local ou une culture de parcelle par ligne). On garde les ventes (« Vente ») d'exactement
 * une maison ou un appartement, avec au plus des dépendances : pas de local commercial, pas de lot.
 */
export function extraireVentes(csv: string): NouvelleVente[] {
  const [entete, ...lignes] = lireCsv(csv);
  if (!entete) return [];
  const col = Object.fromEntries(entete.map((nom, i) => [nom, i]));
  const mutations = new Map<string, string[][]>();
  for (const l of lignes) {
    const id = l[col.id_mutation];
    if (!id) continue;
    mutations.set(id, [...(mutations.get(id) ?? []), l]);
  }

  const ventes: NouvelleVente[] = [];
  const nombre = (v: string | undefined) => (v === undefined || v === "" ? null : Number(v));
  for (const [id, ls] of mutations) {
    const premiere = ls[0];
    if (premiere[col.nature_mutation] !== "Vente") continue;
    const locaux = ls.filter((l) => l[col.type_local] !== "");
    const logementsVendus = locaux.filter((l) => TYPES_LOGEMENT[l[col.type_local]]);
    if (logementsVendus.length !== 1) continue;
    if (locaux.some((l) => !TYPES_LOGEMENT[l[col.type_local]] && l[col.type_local] !== "Dépendance")) continue;
    const local = logementsVendus[0];
    const prix = nombre(premiere[col.valeur_fonciere]);
    const surface = nombre(local[col.surface_reelle_bati]);
    if (!prix || !surface || prix <= 0 || surface <= 0) continue;

    // Surface du terrain : chaque culture de chaque parcelle, une seule fois (elle se répète sur les lignes des locaux).
    const cultures = new Map<string, number>();
    for (const l of ls) {
      const s = nombre(l[col.surface_terrain]);
      if (s) cultures.set(`${l[col.id_parcelle]}|${l[col.code_nature_culture]}|${s}`, s);
    }
    const terrain = [...cultures.values()].reduce((a, b) => a + b, 0);
    const adresse = [local[col.adresse_numero], local[col.adresse_suffixe], local[col.adresse_nom_voie]].filter(Boolean).join(" ");

    ventes.push({
      idMutation: id,
      codeCommune: local[col.code_commune],
      dateMutation: local[col.date_mutation],
      typeLocal: TYPES_LOGEMENT[local[col.type_local]],
      prix,
      surfaceBati: surface,
      pieces: nombre(local[col.nombre_pieces_principales]),
      surfaceTerrain: terrain > 0 ? terrain : null,
      idParcelle: local[col.id_parcelle] || null,
      adresse: adresse || null,
      lat: nombre(local[col.latitude]),
      lon: nombre(local[col.longitude]),
    });
  }
  return ventes;
}

// --- Chargement en base ------------------------------------------------------------------

export interface OptionsDvf {
  fetcher?: Fetcher;
  /** Date du jour à Paris (AAAA-MM-JJ). */
  aujourdHui: string;
  /** Instant présent (tests). */
  maintenant?: Date;
}

async function fichierCommune(commune: string, annee: number, fetcher: Fetcher): Promise<string | null> {
  const url = `${DVF_URL}/${annee}/communes/${departementDe(commune)}/${commune}.csv`;
  const res = await fetcher(url, { headers: { "User-Agent": "dpe-crm/1.0" }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (res.status === 404) return null; // année non publiée, ou aucune vente cette année-là
  if (!res.ok) throw new ApiError(`DVF : HTTP ${res.status} sur ${url}`);
  return res.text();
}

/** Recharge toutes les ventes d'une commune (remplace celles déjà en base). */
export async function chargerCommune(db: Db, commune: string, opts: OptionsDvf) {
  const fetcher = opts.fetcher ?? fetch;
  const fichiers = await Promise.all(anneesDvf(opts.aujourdHui).map((a) => fichierCommune(commune, a, fetcher)));
  const ventes = fichiers.flatMap((f) => (f ? extraireVentes(f) : []));
  const derniereVente = ventes.reduce<string | null>((max, v) => (max === null || v.dateMutation > max ? v.dateMutation : max), null);
  const ligne = { codeCommune: commune, chargeLe: opts.maintenant ?? new Date(), ventes: ventes.length, derniereVente };
  await db.transaction(async (tx) => {
    await tx.delete(dvfVentes).where(eq(dvfVentes.codeCommune, commune));
    for (let i = 0; i < ventes.length; i += 500) {
      await tx.insert(dvfVentes).values(ventes.slice(i, i + 500)).onConflictDoNothing();
    }
    await tx.insert(dvfCommunes).values(ligne).onConflictDoUpdate({ target: dvfCommunes.codeCommune, set: ligne });
  });
  return ligne;
}

/** Ventes de la commune en base, chargées ou rechargées si besoin. */
export async function assurerCommune(db: Db, commune: string, opts: OptionsDvf) {
  const [existante] = await db.select().from(dvfCommunes).where(eq(dvfCommunes.codeCommune, commune));
  const maintenant = opts.maintenant ?? new Date();
  if (existante && maintenant.getTime() - existante.chargeLe.getTime() < DUREE_VALIDITE_JOURS * 86_400_000) return existante;
  return chargerCommune(db, commune, { ...opts, maintenant });
}

// --- Repères de prix et ventes proches -----------------------------------------------------

/** Prix au m² retenus pour les repères : en dehors, erreur de saisie ou vente atypique. */
export const PRIX_M2_MIN = 300;
export const PRIX_M2_MAX = 30_000;
/** Nombre minimal de ventes pour donner un repère. */
export const VENTES_MIN = 8;
const RAYONS_M = [500, 1000];
const MOIS_REPERE = 24;
const MOIS_COMPARABLES = 36;
const COMPARABLES = 8;

export const prixM2 = (v: Pick<VenteDvf, "prix" | "surfaceBati">) => v.prix / v.surfaceBati;
const prixPlausible = (v: VenteDvf) => {
  const p = prixM2(v);
  return p >= PRIX_M2_MIN && p <= PRIX_M2_MAX;
};

/** Quantile (interpolation linéaire) d'une liste triée. */
export function quantile(tries: number[], q: number): number {
  const pos = (tries.length - 1) * q;
  const bas = Math.floor(pos);
  const haut = Math.ceil(pos);
  return tries[bas] + (tries[haut] - tries[bas]) * (pos - bas);
}

const moinsMois = (iso: string, mois: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - mois);
  return d.toISOString().slice(0, 10);
};

export function distanceM(lat1: number, lon1: number, lat2: number, lon2: number) {
  const k = metresParDegre((lat1 + lat2) / 2);
  return Math.hypot((lon2 - lon1) * k.lon, (lat2 - lat1) * k.lat);
}

export interface Repere {
  /** Rayon en mètres, ou null pour toute la commune. */
  rayonM: number | null;
  ventes: number;
  depuis: string;
  q1: number;
  mediane: number;
  q3: number;
}

export type VenteProche = VenteDvf & { distanceM: number | null; memeParcelle: boolean };

export interface MarcheLocal {
  commune: string;
  derniereVente: string | null;
  typeLocal: "maison" | "appartement" | null;
  repere: Repere | null;
  /** Fourchette indicative : prix au m² du quartier (1er et 3e quartiles) × surface du DPE. */
  fourchette: { bas: number; haut: number } | null;
  comparables: VenteProche[];
  /** Surface proche de celle du logement (± 30 %) : sinon, toutes surfaces. */
  comparablesSurfaceProche: boolean;
  /** Ventes sur la même parcelle, toutes dates : la maison elle-même, ou d'autres logements de l'immeuble. */
  memeParcelle: VenteDvf[];
}

interface SourceMarche {
  type: string | null;
  surfaceM2: number | null;
  lat: number | null;
  lon: number | null;
  parcelle: string | null;
}

function repereDe(ventes: VenteDvf[], rayonM: number | null, depuis: string): Repere | null {
  const prix = ventes.filter(prixPlausible).map(prixM2).sort((a, b) => a - b);
  if (prix.length < VENTES_MIN) return null;
  return { rayonM, ventes: prix.length, depuis, q1: quantile(prix, 0.25), mediane: quantile(prix, 0.5), q3: quantile(prix, 0.75) };
}

const arrondi = (x: number, pas: number) => Math.round(x / pas) * pas;

/**
 * Repères de prix et ventes proches pour un logement, à partir des ventes DVF en base.
 * `derniereVente` : date de la vente la plus récente de la commune (les fenêtres partent de là,
 * pas d'aujourd'hui, car DVF a plusieurs mois de retard).
 */
export async function marcheLocal(db: Db, l: SourceMarche, commune: string, derniereVente: string | null): Promise<MarcheLocal> {
  const typeLocal = l.type === "maison" || l.type === "appartement" ? l.type : null;
  const vide: MarcheLocal = {
    commune, derniereVente, typeLocal, repere: null, fourchette: null, comparables: [], comparablesSurfaceProche: false, memeParcelle: [],
  };
  if (!derniereVente) return vide;

  const memeParcelle = l.parcelle
    ? await db.select().from(dvfVentes).where(eq(dvfVentes.idParcelle, l.parcelle)).orderBy(desc(dvfVentes.dateMutation)).limit(6)
    : [];
  if (!typeLocal) return { ...vide, memeParcelle };

  const depuisRepere = moinsMois(derniereVente, MOIS_REPERE);
  const depuisComparables = moinsMois(derniereVente, MOIS_COMPARABLES);
  let repere: Repere | null = null;
  let comparables: VenteProche[] = [];
  let surfaceProche = false;

  if (l.lat !== null && l.lon !== null) {
    const { lat, lon } = l;
    const k = metresParDegre(lat);
    const rayonMax = RAYONS_M.at(-1)!;
    const autour = await db
      .select()
      .from(dvfVentes)
      .where(
        and(
          eq(dvfVentes.typeLocal, typeLocal),
          gte(dvfVentes.dateMutation, depuisComparables),
          gte(dvfVentes.lat, lat - rayonMax / k.lat),
          lte(dvfVentes.lat, lat + rayonMax / k.lat),
          gte(dvfVentes.lon, lon - rayonMax / k.lon),
          lte(dvfVentes.lon, lon + rayonMax / k.lon),
        ),
      );
    const avecDistance = autour
      .filter((v) => v.lat !== null && v.lon !== null)
      .map((v) => ({ ...v, distanceM: distanceM(lat, lon, v.lat!, v.lon!), memeParcelle: v.idParcelle !== null && v.idParcelle === l.parcelle }))
      .filter((v) => v.distanceM <= rayonMax && prixPlausible(v));

    for (const r of RAYONS_M) {
      repere = repereDe(avecDistance.filter((v) => v.distanceM <= r && v.dateMutation >= depuisRepere), r, depuisRepere);
      if (repere) break;
    }

    const proches = l.surfaceM2 ? avecDistance.filter((v) => v.surfaceBati >= l.surfaceM2! * 0.7 && v.surfaceBati <= l.surfaceM2! * 1.3) : [];
    surfaceProche = proches.length >= 3;
    comparables = (surfaceProche ? proches : avecDistance)
      .sort((a, b) => a.distanceM - b.distanceM || b.dateMutation.localeCompare(a.dateMutation))
      .slice(0, COMPARABLES);
  }

  if (!repere) {
    const deLaCommune = await db
      .select()
      .from(dvfVentes)
      .where(and(eq(dvfVentes.codeCommune, commune), eq(dvfVentes.typeLocal, typeLocal), gte(dvfVentes.dateMutation, depuisRepere)));
    repere = repereDe(deLaCommune, null, depuisRepere);
  }

  const fourchette =
    repere && l.surfaceM2 ? { bas: arrondi(repere.q1 * l.surfaceM2, 5_000), haut: arrondi(repere.q3 * l.surfaceM2, 5_000) } : null;
  return { ...vide, repere, fourchette, comparables, comparablesSurfaceProche: surfaceProche, memeParcelle };
}

