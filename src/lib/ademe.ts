/**
 * Clients HTTP : API DPE de l'ADEME (data-fair) et API Découpage administratif (geo.api.gouv.fr).
 * Pas de dépendance à Next.js : utilisable dans la synchro, les tests et les scripts.
 */

export const ADEME_BASE_URL =
  process.env.ADEME_BASE_URL ?? "https://data.ademe.fr/data-fair/api/v1/datasets";
export const GEO_API_URL = process.env.GEO_API_URL ?? "https://geo.api.gouv.fr";

export const JEUX = { existant: "dpe03existant", neuf: "dpe02neuf" } as const;
export type Jeu = keyof typeof JEUX;

export const PAGE_SIZE_API = 1000;
export const DEFAULT_RETRY_DELAYS_MS = [2_000, 10_000, 30_000];

const CHAMPS_COMMUNS = [
  "numero_dpe", "date_etablissement_dpe", "date_reception_dpe",
  "date_derniere_modification_dpe", "date_fin_validite_dpe", "numero_dpe_remplace",
  "type_batiment", "typologie_logement", "surface_habitable_logement",
  "annee_construction", "periode_construction", "etiquette_dpe", "etiquette_ges",
  "conso_5_usages_par_m2_ep", "emission_ges_5_usages_par_m2",
  "adresse_ban", "numero_voie_ban", "nom_rue_ban", "code_postal_ban", "code_insee_ban",
  "nom_commune_ban", "identifiant_ban", "score_ban",
  "adresse_brut", "adresse_complete_brut", "code_postal_brut", "nom_commune_brut",
  "complement_adresse_logement", "numero_etage_appartement", "nom_residence",
  "id_rnb", "numero_immatriculation_copropriete", "_geopoint",
];

/** Champs d'enrichissement (lot 2) : méthode, coût, chauffage, isolation. */
export const CHAMPS_ENRICHISSEMENT = [
  "methode_application_dpe", "numero_dpe_immeuble_associe", "cout_total_5_usages",
  "type_energie_principale_chauffage", "type_installation_chauffage",
  "qualite_isolation_enveloppe", "qualite_isolation_murs", "qualite_isolation_menuiseries",
  "qualite_isolation_plancher_bas", "qualite_isolation_plancher_haut_comble_amenage",
];

/**
 * Champs qui n'existent que dans le jeu « existant » : l'API refuse tout le `select`
 * si un champ demandé est absent du jeu (vérifié le 06/12/2026).
 */
const CHAMPS_EXISTANT_SEUL = [
  "qualite_isolation_plancher_haut_comble_perdu", "qualite_isolation_plancher_haut_toit_terrasse",
];

/** Champs demandés à l'API pour un jeu donné. */
export function selectFields(jeu: Jeu): string[] {
  return [...CHAMPS_COMMUNS, ...CHAMPS_ENRICHISSEMENT, ...(jeu === "existant" ? CHAMPS_EXISTANT_SEUL : [])];
}

/** Ligne brute renvoyée par l'API (champs de selectFields + _geo_distance). */
export type AdemeRow = Record<string, string | number | null | undefined> & { numero_dpe: string };

export type Fetcher = typeof fetch;

export interface HttpOptions {
  fetcher?: Fetcher;
  retryDelaysMs?: number[];
  /** Délai maximal d'une réponse (30 s par défaut). */
  timeoutMs?: number;
}

/** Erreur définitive (4xx) : inutile de réessayer. */
export class ApiError extends Error {}
/** Erreur passagère (429, 5xx, réseau) après épuisement des nouveaux essais. */
export class TransientError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function getJson<T = unknown>(url: string, opts: HttpOptions = {}): Promise<T> {
  const fetcher = opts.fetcher ?? fetch;
  const delays = opts.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  for (let attempt = 0; ; attempt++) {
    let error: Error;
    try {
      const res = await fetcher(url, {
        headers: { Accept: "application/json", "User-Agent": "dpe-crm/1.0" },
        cache: "no-store",
        signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
      });
      if (res.ok) return (await res.json()) as T;
      const body = (await res.text()).slice(0, 300);
      if (res.status !== 429 && res.status < 500) {
        throw new ApiError(`HTTP ${res.status} sur ${url} : ${body}`);
      }
      error = new TransientError(`HTTP ${res.status} sur ${url}`);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      error = err instanceof TransientError ? err : new TransientError(`Réseau : ${String(err)} sur ${url}`);
    }
    if (attempt >= delays.length) throw error;
    await sleep(delays[attempt]);
  }
}

function withParams(base: string, params: Record<string, string | number>): string {
  const u = new URL(base);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
  return u.toString();
}

// --- ADEME ---------------------------------------------------------------

export async function datasetUpdatedAt(dataset: string, opts?: HttpOptions): Promise<string | null> {
  const meta = await getJson<{ dataUpdatedAt?: string }>(`${ADEME_BASE_URL}/${dataset}`, opts);
  return meta.dataUpdatedAt ?? null;
}

/** Parcourt toutes les pages d'une requête en suivant `next` (pagination par curseur). */
export async function* iterLines(
  dataset: string,
  params: Record<string, string | number>,
  opts?: HttpOptions,
): AsyncGenerator<AdemeRow[]> {
  let url: string | undefined = withParams(`${ADEME_BASE_URL}/${dataset}/lines`, params);
  while (url) {
    const page: { results?: AdemeRow[]; next?: string } = await getJson(url, opts);
    yield page.results ?? [];
    url = page.next; // `next` contient déjà tous les paramètres
  }
}

export function baseParams(jeu: Jeu, depuis: string, typesBatiment: string[], etiquettes: string[]) {
  const p: Record<string, string | number> = {
    date_reception_dpe_gte: depuis,
    sort: "date_reception_dpe",
    size: PAGE_SIZE_API,
    select: selectFields(jeu).join(","),
  };
  if (typesBatiment.length) p.type_batiment_in = typesBatiment.join(",");
  if (etiquettes.length) p.etiquette_dpe_in = etiquettes.join(",");
  return p;
}

/** Requête A : DPE dans le rayon. Attention : longitude d'abord. */
export function paramsRayon(base: Record<string, string | number>, lon: number, lat: number, rayonKm: number) {
  return { ...base, geo_distance: `${lon},${lat},${rayonKm}km` };
}

/** Requête B : DPE sans coordonnées, rattachés par code postal. */
export function paramsRepli(base: Record<string, string | number>, codesPostaux: string[]) {
  return { ...base, qs: "NOT _exists_:_geopoint", code_postal_brut_in: codesPostaux.join(",") };
}

/** Relecture ciblée de DPE déjà en base, par numéro (rattrapage des nouveaux champs). */
export function paramsNumeros(jeu: Jeu, numeros: string[]) {
  return { numero_dpe_in: numeros.join(","), size: numeros.length, select: selectFields(jeu).join(",") };
}

// --- Géocodage des villes ------------------------------------------------------

export interface Commune {
  nom: string;
  codeInsee: string;
  departement: string;
  lon: number;
  lat: number;
  codesPostaux: string[];
  population: number | null;
}

export class VilleInconnue extends Error {}
export class VilleAmbigue extends Error {
  constructor(public candidats: Commune[]) {
    super("Ville ambiguë");
  }
}

interface GeoCommune {
  nom: string;
  code: string;
  codesPostaux?: string[];
  centre?: { coordinates: [number, number] };
  departement?: { code: string };
  population?: number;
}

const FIELDS_COMMUNE = "nom,code,codesPostaux,centre,departement,population";

function toCommune(d: GeoCommune): Commune {
  const [lon, lat] = d.centre!.coordinates;
  return {
    nom: d.nom,
    codeInsee: d.code,
    departement: d.departement?.code ?? "",
    lon,
    lat,
    codesPostaux: d.codesPostaux ?? [],
    population: d.population ?? null,
  };
}

/** Trouve une commune par code INSEE, ou par nom avec la règle de la spec. */
export async function resoudreVille(nom: string, codeInsee?: string, opts?: HttpOptions): Promise<Commune> {
  if (codeInsee) {
    try {
      const d = await getJson<GeoCommune>(
        withParams(`${GEO_API_URL}/communes/${encodeURIComponent(codeInsee)}`, { fields: FIELDS_COMMUNE }),
        opts,
      );
      if (!d.centre) throw new VilleInconnue(codeInsee);
      return toCommune(d);
    } catch (err) {
      if (err instanceof ApiError) throw new VilleInconnue(codeInsee);
      throw err;
    }
  }
  const data = await getJson<GeoCommune[]>(
    withParams(`${GEO_API_URL}/communes`, { nom, fields: FIELDS_COMMUNE, boost: "population", limit: 5 }),
    opts,
  );
  const candidats = data.filter((d) => d.centre).map(toCommune);
  if (candidats.length === 0) throw new VilleInconnue(nom);
  if (candidats.length === 1) return candidats[0];
  const [premier, second] = candidats;
  const nomExact = premier.nom.localeCompare(nom.trim(), "fr", { sensitivity: "base" }) === 0;
  if (nomExact && (premier.population ?? 0) >= 10 * Math.max(second.population ?? 0, 1)) return premier;
  throw new VilleAmbigue(candidats);
}
