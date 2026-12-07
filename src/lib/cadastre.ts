/**
 * Parcelle cadastrale sous les coordonnées d'un DPE (API Carto de l'IGN, module cadastre, sans clé).
 *
 * Les coordonnées du DPE viennent de la Base adresse nationale : le point tombe parfois sur la rue.
 * Si aucune parcelle ne le contient, on cherche dans un carré d'environ 30 m et on prend la parcelle
 * la plus proche du point, en le signalant (« approchée »).
 */
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { logements } from "@/db/schema";
import { getJson, type HttpOptions } from "./ademe";

export const APICARTO_URL = process.env.APICARTO_URL ?? "https://apicarto.ign.fr/api";

/** Demi-côté du carré de recherche autour du point, en mètres. */
const RAYON_RECHERCHE_M = 15;

type Anneau = [number, number][];
interface FeatureParcelle {
  geometry: { type: "Polygon" | "MultiPolygon"; coordinates: Anneau[] | Anneau[][] } | null;
  properties: { idu: string; contenance: number | null };
}
interface ReponseCadastre {
  features: FeatureParcelle[];
}

export interface Parcelle {
  idu: string;
  contenanceM2: number | null;
  /** Vrai si le point n'était dans aucune parcelle : c'est la plus proche. */
  approchee: boolean;
}

/** Mètres par degré, à la latitude donnée (approximation locale, suffisante à quelques dizaines de mètres). */
export function metresParDegre(lat: number) {
  return { lon: 111_320 * Math.cos((lat * Math.PI) / 180), lat: 110_574 };
}

/** Distance (m) d'un point à un segment, dans un repère local en mètres. */
function distanceSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Distance (m) du point au contour d'une parcelle. */
export function distanceParcelle(f: FeatureParcelle, lon: number, lat: number): number {
  if (!f.geometry) return Infinity;
  const k = metresParDegre(lat);
  const polygones = (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates) as Anneau[][];
  let min = Infinity;
  for (const anneau of polygones.flat()) {
    for (let i = 1; i < anneau.length; i++) {
      const [ax, ay] = anneau[i - 1];
      const [bx, by] = anneau[i];
      min = Math.min(min, distanceSegment(0, 0, (ax - lon) * k.lon, (ay - lat) * k.lat, (bx - lon) * k.lon, (by - lat) * k.lat));
    }
  }
  return min;
}

const urlParcelles = (geom: object) => `${APICARTO_URL}/cadastre/parcelle?geom=${encodeURIComponent(JSON.stringify(geom))}`;

const versParcelle = (f: FeatureParcelle, approchee: boolean): Parcelle => ({
  idu: f.properties.idu,
  contenanceM2: f.properties.contenance ?? null,
  approchee,
});

/** Parcelle contenant le point, sinon la plus proche dans un rayon d'environ 15 m ; null si aucune. */
export async function chercherParcelle(lon: number, lat: number, opts: HttpOptions = {}): Promise<Parcelle | null> {
  // Appelé pendant l'affichage de la fiche : réponse rapide ou rien (on réessaiera à la prochaine ouverture).
  const http = { retryDelaysMs: [], timeoutMs: 8_000, ...opts };
  const exacte = await getJson<ReponseCadastre>(urlParcelles({ type: "Point", coordinates: [lon, lat] }), http);
  if (exacte.features.length > 0) return versParcelle(exacte.features[0], false);

  const k = metresParDegre(lat);
  const dLon = RAYON_RECHERCHE_M / k.lon;
  const dLat = RAYON_RECHERCHE_M / k.lat;
  const carre = {
    type: "Polygon",
    coordinates: [[[lon - dLon, lat - dLat], [lon + dLon, lat - dLat], [lon + dLon, lat + dLat], [lon - dLon, lat + dLat], [lon - dLon, lat - dLat]]],
  };
  const autour = await getJson<ReponseCadastre>(urlParcelles(carre), http);
  if (autour.features.length === 0) return null;
  const plusProche = autour.features
    .map((f) => ({ f, d: distanceParcelle(f, lon, lat) }))
    .sort((a, b) => a.d - b.d)[0].f;
  return versParcelle(plusProche, true);
}

export interface InfosCadastre {
  parcelle: string | null;
  surfaceParcelleM2: number | null;
  /** La recherche a échoué (API indisponible) : on réessaiera à la prochaine ouverture de la fiche. */
  indisponible: boolean;
}

/**
 * Parcelle d'un logement : lue en base si déjà cherchée, sinon demandée à l'API puis enregistrée.
 * Une parcelle introuvable est aussi enregistrée (on ne redemande pas à chaque ouverture).
 */
export async function assurerParcelle(
  db: Db,
  l: { numeroDpe: string; lat: number | null; lon: number | null; parcelle: string | null; surfaceParcelleM2: number | null; cadastreLuLe: Date | null },
  opts: HttpOptions = {},
): Promise<InfosCadastre> {
  if (l.cadastreLuLe || l.lat === null || l.lon === null) {
    return { parcelle: l.parcelle, surfaceParcelleM2: l.surfaceParcelleM2, indisponible: false };
  }
  let p: Parcelle | null;
  try {
    p = await chercherParcelle(l.lon, l.lat, opts);
  } catch {
    return { parcelle: null, surfaceParcelleM2: null, indisponible: true };
  }
  const valeurs = { parcelle: p?.idu ?? null, surfaceParcelleM2: p?.contenanceM2 ?? null };
  await db.update(logements).set({ ...valeurs, cadastreLuLe: new Date() }).where(eq(logements.numeroDpe, l.numeroDpe));
  return { ...valeurs, indisponible: false };
}

/** « 69382000AB0062 » → « AB 62 » (section et numéro, comme sur le plan cadastral). */
export function parcelleCourte(idu: string): string {
  const m = idu.match(/^.{5}.{3}([0-9A-Z]{2})(\d{4})$/);
  return m ? `${m[1].replace(/^0/, "")} ${Number(m[2])}` : idu;
}
