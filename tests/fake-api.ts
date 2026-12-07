/** Fausse API ADEME + geo.api.gouv.fr pour les tests (remplace `fetch`). */
import type { AdemeRow, Fetcher } from "@/lib/ademe";

export interface FakeState {
  updatedAt: Record<string, string>;
  /** Lignes renvoyées par la requête A (rayon), par jeu de données. */
  rayon: Record<string, AdemeRow[]>;
  /** Lignes renvoyées par la requête B (sans coordonnées), par jeu de données. */
  repli: Record<string, AdemeRow[]>;
  /** Autres lignes connues de l'API, trouvables seulement par numéro (rattrapage). */
  catalogue: Record<string, AdemeRow[]>;
  pageSize: number;
  calls: string[];
  failWith?: number;
  /** Géocodeur (Géoplateforme) : réponses par texte recherché ; aucune réponse par défaut. */
  geocodage: Record<string, unknown>;
  /** Code HTTP renvoyé par le géocodeur seulement. */
  geocodageEchoue?: number;
}

export function fakeState(partial: Partial<FakeState> = {}): FakeState {
  return {
    updatedAt: { dpe03existant: "2026-11-25T20:12:52Z", dpe02neuf: "2026-11-25T22:15:58Z" },
    rayon: { dpe03existant: [], dpe02neuf: [] },
    repli: { dpe03existant: [], dpe02neuf: [] },
    catalogue: { dpe03existant: [], dpe02neuf: [] },
    geocodage: {},
    pageSize: 1000,
    calls: [],
    ...partial,
  };
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

export function fakeFetch(state: FakeState): Fetcher {
  return (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    state.calls.push(url.toString());
    if (state.failWith) return json({ error: "boom" }, state.failWith);

    const m = url.pathname.match(/\/datasets\/([^/]+)(\/lines)?$/);
    if (m) {
      const [, dataset, lines] = m;
      if (!lines) return json({ dataUpdatedAt: state.updatedAt[dataset] });
      const sp = url.searchParams;
      let rows: AdemeRow[];
      const numeros = sp.get("numero_dpe_in")?.split(",");
      if (numeros) {
        const tout = [...(state.rayon[dataset] ?? []), ...(state.repli[dataset] ?? []), ...(state.catalogue[dataset] ?? [])];
        rows = tout.filter((r) => numeros.includes(r.numero_dpe));
      } else {
        const source = sp.get("geo_distance") ? state.rayon[dataset] : state.repli[dataset];
        const depuis = sp.get("date_reception_dpe_gte") ?? "0000";
        rows = (source ?? []).filter((r) => String(r.date_reception_dpe) >= depuis);
      }
      const offset = Number(sp.get("after") ?? 0);
      const page = rows.slice(offset, offset + state.pageSize);
      const next = offset + state.pageSize < rows.length ? new URL(url) : null;
      next?.searchParams.set("after", String(offset + state.pageSize));
      return json({ total: rows.length, results: page, ...(next ? { next: next.toString() } : {}) });
    }
    if (url.pathname === "/geocodage/search") {
      if (state.geocodageEchoue) return json({ error: "indisponible" }, state.geocodageEchoue);
      const f = state.geocodage[url.searchParams.get("q") ?? ""];
      return json({ type: "FeatureCollection", features: f ? [f] : [] });
    }
    if (url.pathname.startsWith("/communes")) return json([]);
    return json({ error: "not found" }, 404);
  }) as Fetcher;
}

let seq = 0;
export function dpe(overrides: Partial<AdemeRow> = {}): AdemeRow {
  seq += 1;
  return {
    numero_dpe: `2669E${String(1000000 + seq).padStart(7, "0")}X`,
    date_etablissement_dpe: "2026-11-24",
    date_reception_dpe: "2026-11-24",
    date_derniere_modification_dpe: "2026-11-24",
    type_batiment: "appartement",
    etiquette_dpe: "D",
    adresse_ban: "15 Rue Lanterne 69001 Lyon",
    code_postal_ban: "69001",
    nom_commune_ban: "Lyon",
    _geopoint: "45.7663,4.8318",
    _geo_distance: 397.04,
    ...overrides,
  } as AdemeRow;
}

/** Réponse du géocodeur de la Géoplateforme. */
export function adresseTrouvee(p: {
  label: string; score: number; type?: string; postcode: string; citycode: string; city: string; lon: number; lat: number;
}) {
  // « 40 Rue Guynemer 33200 Bordeaux » → numéro « 40 », voie « Rue Guynemer ».
  const m = p.label.match(/^(\d+\S*)\s+(.*?)\s+\d{5}\s/);
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [p.lon, p.lat] },
    properties: {
      label: p.label, score: p.score, type: p.type ?? "housenumber", housenumber: m?.[1], street: m?.[2],
      postcode: p.postcode, citycode: p.citycode,
      city: p.city, depcode: p.citycode.slice(0, 2), _type: "address",
    },
  };
}
