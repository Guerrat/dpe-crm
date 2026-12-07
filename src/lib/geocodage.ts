/**
 * Adresses que l'ADEME n'a pas su localiser (environ un DPE sur six) : l'app les cherche elle-même
 * dans la Base adresse nationale, via le service de géocodage de la Géoplateforme de l'IGN (sans clé).
 *
 * Cas typique : le diagnostiqueur a saisi le mauvais code postal (« 40 Rue Guynemer 33000 Bordeaux »
 * pour 33200). L'ADEME ne trouve rien ; le géocodeur retrouve l'adresse avec un bon score.
 *
 * Prudence : le géocodeur renvoie toujours « le plus proche », parfois une autre rue avec un bon score
 * (« 39 Rue du Bocage » → « 39 Rue Ducau », 0,69). On ne se fie donc pas au score seul :
 * - la position est gardée seulement si le nom de la rue et le numéro qui le précède sont ceux saisis,
 *   dans le même département (le code postal, lui, peut être corrigé) ;
 * - sinon, si la rue ou la commune trouvée est celle saisie, on garde seulement la commune (prix du quartier).
 */
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { logementZones, logements, zones, type Logement } from "@/db/schema";
import { ApiError, getJson, type HttpOptions } from "./ademe";

export const GEOCODAGE_URL = process.env.GEOCODAGE_URL ?? "https://data.geopf.fr/geocodage";

/** Score minimal pour garder la position (numéro et rue vérifiés par ailleurs). */
export const SCORE_MIN_ADRESSE = 0.4;
/** Logements lus par lot, et requêtes envoyées en même temps (le service accepte 50 par seconde). */
const LOT = 20;
const EN_PARALLELE = 5;

interface FeatureAdresse {
  geometry: { type: "Point"; coordinates: [number, number] } | null;
  properties: {
    label: string;
    score: number;
    type: string; // housenumber | street | locality | municipality
    name?: string;
    housenumber?: string;
    street?: string;
    postcode?: string;
    citycode?: string;
    city?: string;
    depcode?: string;
  };
}

export interface ResultatGeocodage {
  geocodage: "adresse" | "commune" | "echec";
  score: number | null;
  adresse?: string;
  codePostal?: string;
  codeInsee?: string;
  commune?: string;
  lat?: number;
  lon?: number;
}

const ECHEC: ResultatGeocodage = { geocodage: "echec", score: null };

/** Département(s) possibles d'un code postal ; null s'il est absent ou mal formé. */
export function departementsDuCodePostal(cp: string | null): string[] | null {
  if (!cp || !/^\d{5}$/.test(cp)) return null;
  if (cp.startsWith("20")) return ["2A", "2B"]; // Corse
  if (cp.startsWith("97") || cp.startsWith("98")) return [cp.slice(0, 3)]; // outre-mer
  return [cp.slice(0, 2)];
}

const departementDuCodeInsee = (code: string) => (code.startsWith("97") || code.startsWith("98") ? code.slice(0, 3) : code.slice(0, 2));

/** Texte envoyé au géocodeur : l'adresse saisie, complétée du code postal et de la commune s'ils manquent. */
export function texteRecherche(l: { adresse: string | null; codePostal: string | null; commune: string | null }): string | null {
  let q = (l.adresse ?? "").replace(/\s+/g, " ").trim();
  if (!q) return null;
  if (l.codePostal && !q.includes(l.codePostal)) q += ` ${l.codePostal}`;
  if (l.commune && !q.toLowerCase().includes(l.commune.toLowerCase())) q += ` ${l.commune}`;
  // Le service refuse un texte de plus de 200 caractères ou qui ne commence pas par une lettre ou un chiffre.
  q = q.replace(/^[^\p{L}\p{N}]+/u, "").slice(0, 200).trim();
  return q.length >= 3 ? q : null;
}

/** Mots en minuscules, sans accents ni ponctuation, abréviations courantes développées. */
const ABREVIATIONS: Record<string, string> = {
  st: "saint", ste: "sainte", gal: "general", gen: "general", dr: "docteur", mal: "marechal", pdt: "president",
  prof: "professeur", cdt: "commandant", lt: "lieutenant", av: "avenue", bd: "boulevard",
};
function mots(s: string): string[] {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((m) => ABREVIATIONS[m] ?? m);
}
/** Mots qui ne distinguent pas une voie d'une autre : type de voie et petits mots. */
const MOTS_NEUTRES = new Set([
  "rue", "avenue", "boulevard", "allee", "allees", "chemin", "place", "impasse", "route", "cours", "quai", "square",
  "passage", "voie", "sentier", "lotissement", "residence", "cite", "hameau", "rond", "point", "esplanade",
  "promenade", "parvis", "faubourg", "montee", "traverse", "venelle", "ruelle", "villa", "cour", "clos", "domaine",
  "mail", "parc", "terrasse", "de", "du", "des", "la", "le", "les", "l", "d", "a", "au", "aux", "en", "et", "sur",
]);

/** La voie trouvée est celle saisie : tous ses mots distinctifs figurent dans le texte recherché. */
export function memeVoie(voieTrouvee: string, saisie: string): boolean {
  const saisis = new Set(mots(saisie));
  const distinctifs = mots(voieTrouvee).filter((m) => !MOTS_NEUTRES.has(m));
  return distinctifs.length > 0 && distinctifs.every((m) => saisis.has(m));
}

/** Indice de répétition entre le numéro et la voie (« 48 B Rue… », « 12 bis… »). */
const INDICES = new Set(["bis", "ter", "quater", "a", "b", "c", "d"]);

/**
 * Numéro saisi juste avant le nom de la voie : « Résidence X, appt 42, 25 rue de la Faïencerie » → 25.
 * undefined si la voie n'est pas dans le texte ou si aucun numéro ne la précède.
 */
export function numeroAvantVoie(saisie: string, voie: string): string | undefined {
  const t = mots(saisie);
  const premier = mots(voie).find((m) => !MOTS_NEUTRES.has(m));
  const i = premier ? t.indexOf(premier) : -1;
  for (let j = i - 1; j >= 0; j--) {
    if (/^\d+$/.test(t[j])) return t[j];
    if (!MOTS_NEUTRES.has(t[j]) && !INDICES.has(t[j])) return undefined;
  }
  return undefined;
}

/** Ce qu'on garde de la meilleure réponse du géocodeur pour le texte `q`. */
export function interpreter(f: FeatureAdresse | undefined, q: string, codePostalSaisi: string | null): ResultatGeocodage {
  if (!f?.properties?.citycode) return ECHEC;
  const p = f.properties;
  const score = typeof p.score === "number" ? p.score : 0;
  const attendus = departementsDuCodePostal(codePostalSaisi);
  const departement = p.depcode ?? departementDuCodeInsee(p.citycode!);
  if (attendus && !attendus.includes(departement)) return { geocodage: "echec", score };

  const voie = p.street ?? (p.type === "street" ? p.name : undefined);
  const voieVerifiee = !!voie && memeVoie(voie, q);
  const numeroTrouve = p.housenumber?.match(/^(\d+)/)?.[1];
  const numeroSaisi = voie ? numeroAvantVoie(q, voie) : undefined;
  if (
    p.type === "housenumber" && f.geometry && score >= SCORE_MIN_ADRESSE && voieVerifiee &&
    numeroSaisi !== undefined && Number(numeroSaisi) === Number(numeroTrouve)
  ) {
    const [lon, lat] = f.geometry.coordinates;
    return { geocodage: "adresse", score, adresse: p.label, codePostal: p.postcode, codeInsee: p.citycode, commune: p.city, lat, lon };
  }
  // Numéro introuvable ou autre rue : la commune reste fiable si c'est celle saisie, ou si la rue l'est
  // (le code postal de la rue est alors gardé aussi : rue neuve encore sans numéros, par exemple).
  if (p.city && (voieVerifiee || memeVoie(p.city, q) || p.postcode === codePostalSaisi)) {
    return { geocodage: "commune", score, codeInsee: p.citycode, commune: p.city, ...(voieVerifiee ? { codePostal: p.postcode } : {}) };
  }
  return { geocodage: "echec", score };
}

export async function geocoder(q: string, opts: HttpOptions = {}): Promise<FeatureAdresse | undefined> {
  const url = new URL(`${GEOCODAGE_URL}/search`);
  url.searchParams.set("q", q);
  url.searchParams.set("index", "address");
  url.searchParams.set("limit", "1");
  const r = await getJson<{ features?: FeatureAdresse[] }>(url.toString(), opts);
  return r.features?.[0];
}

type ALocaliser = Pick<Logement, "numeroDpe" | "adresse" | "codePostal" | "commune">;

/**
 * Cherche l'adresse d'un logement et enregistre le résultat, même un échec (pas de nouvelle tentative
 * tant que l'ADEME ne republie pas le DPE). Une panne du service (TransientError) n'enregistre rien.
 */
export async function localiser(db: Db, l: ALocaliser, opts: HttpOptions = {}): Promise<ResultatGeocodage> {
  const q = texteRecherche(l);
  let r = ECHEC;
  if (q) {
    try {
      r = interpreter(await geocoder(q, opts), q, l.codePostal);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err; // requête refusée pour cette adresse : échec définitif
    }
  }

  const trouve = r.geocodage !== "echec";
  await db
    .update(logements)
    .set({
      geocodage: r.geocodage,
      geocodageScore: r.score,
      geocodageLe: new Date(),
      ...(trouve ? { codeInsee: r.codeInsee, commune: r.commune } : {}),
      ...(r.codePostal ? { codePostal: r.codePostal } : {}),
      ...(r.geocodage === "adresse" ? { adresse: r.adresse, lat: r.lat, lon: r.lon } : {}),
    })
    // Pas d'écrasement si la synchro a entre-temps reçu une position de l'ADEME.
    .where(and(eq(logements.numeroDpe, l.numeroDpe), isNull(logements.lat)));

  if (r.geocodage === "adresse") {
    // Rattaché à ses zones par code postal, sans distance : on la calcule maintenant.
    await db.execute(sql`
      update ${logementZones} as lz
      set distance_km = round((6371 * 2 * asin(sqrt(
            power(sin(radians(z.lat - ${r.lat}) / 2), 2)
            + cos(radians(${r.lat})) * cos(radians(z.lat)) * power(sin(radians(z.lon - ${r.lon}) / 2), 2)
          )))::numeric, 1)::double precision
      from ${zones} as z
      where z.id = lz.zone_id and lz.numero_dpe = ${l.numeroDpe}`);
  }
  return r;
}

/** À l'ouverture de la fiche : localise le logement s'il ne l'a jamais été. Ne bloque jamais l'affichage. */
export async function assurerPosition(db: Db, l: Logement, opts: HttpOptions = {}): Promise<Logement> {
  if (l.lat !== null || l.geocodageLe) return l;
  try {
    const r = await localiser(db, l, { retryDelaysMs: [], timeoutMs: 5_000, ...opts });
    const trouve = r.geocodage !== "echec";
    return {
      ...l,
      geocodage: r.geocodage,
      geocodageScore: r.score,
      geocodageLe: new Date(),
      ...(trouve ? { codeInsee: r.codeInsee ?? null, commune: r.commune ?? l.commune } : {}),
      ...(r.codePostal ? { codePostal: r.codePostal } : {}),
      ...(r.geocodage === "adresse" ? { adresse: r.adresse ?? l.adresse, lat: r.lat!, lon: r.lon! } : {}),
    };
  } catch {
    return l; // service indisponible : on réessaiera
  }
}

/**
 * Pendant la synchro : localise les logements sans position jamais cherchés, les plus récents d'abord.
 * Renvoie `interrompu` si le budget de temps est atteint (le passage suivant reprend).
 */
export async function localiserSansPosition(
  db: Db,
  opts: HttpOptions & { deadline?: number } = {},
  compteur: { localises: number } = { localises: 0 },
): Promise<{ interrompu: boolean }> {
  for (;;) {
    if (opts.deadline && Date.now() > opts.deadline) return { interrompu: true };
    const lot = await db
      .select({ numeroDpe: logements.numeroDpe, adresse: logements.adresse, codePostal: logements.codePostal, commune: logements.commune })
      .from(logements)
      .where(and(isNull(logements.lat), isNull(logements.geocodageLe)))
      .orderBy(sql`${logements.dateReception} desc nulls last`, desc(logements.numeroDpe))
      .limit(LOT);
    if (lot.length === 0) return { interrompu: false };
    for (let i = 0; i < lot.length; i += EN_PARALLELE) {
      const resultats = await Promise.all(lot.slice(i, i + EN_PARALLELE).map((l) => localiser(db, l, opts)));
      compteur.localises += resultats.filter((r) => r.geocodage !== "echec").length;
    }
  }
}
