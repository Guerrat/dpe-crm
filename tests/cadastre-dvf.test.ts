import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createPgliteDb, type Db } from "@/db";
import { dvfCommunes, dvfVentes, logements } from "@/db/schema";
import type { Fetcher } from "@/lib/ademe";
import { assurerParcelle, chercherParcelle, parcelleCourte } from "@/lib/cadastre";
import {
  anneesDvf,
  assurerCommune,
  chargerCommune,
  communeDvf,
  distanceM,
  extraireVentes,
  horsDvf,
  lireCsv,
  marcheLocal,
  quantile,
} from "@/lib/dvf";

// --- DVF : fichiers ------------------------------------------------------------------------

const ENTETE =
  "id_mutation,date_mutation,numero_disposition,nature_mutation,valeur_fonciere,adresse_numero,adresse_suffixe,adresse_nom_voie,adresse_code_voie,code_postal,code_commune,nom_commune,code_departement,ancien_code_commune,ancien_nom_commune,id_parcelle,ancien_id_parcelle,numero_volume,lot1_numero,lot1_surface_carrez,lot2_numero,lot2_surface_carrez,lot3_numero,lot3_surface_carrez,lot4_numero,lot4_surface_carrez,lot5_numero,lot5_surface_carrez,nombre_lots,code_type_local,type_local,surface_reelle_bati,nombre_pieces_principales,code_nature_culture,nature_culture,code_nature_culture_speciale,nature_culture_speciale,surface_terrain,longitude,latitude";

interface Ligne {
  id: string;
  date?: string;
  nature?: string;
  prix: number | "";
  numero?: string;
  voie?: string;
  commune?: string;
  parcelle?: string;
  type?: string;
  surface?: number | "";
  pieces?: number | "";
  culture?: string;
  terrain?: number | "";
  lon?: number;
  lat?: number;
}
const ligne = (l: Ligne) =>
  [
    l.id, l.date ?? "2025-03-10", "000001", l.nature ?? "Vente", l.prix, l.numero ?? "6", "", `"${l.voie ?? "RUE BOURGELAT"}"`, "1075", "69002",
    l.commune ?? "69382", "Lyon 2e Arrondissement", "69", "", "", l.parcelle ?? "69382000AT0089", "", "", "", "", "", "", "", "", "", "", "", "", "1",
    "", l.type ?? "", l.surface ?? "", l.pieces ?? "", l.culture ?? "", "", "", "", l.terrain ?? "", l.lon ?? 4.8264, l.lat ?? 45.7535,
  ].join(",");
const csv = (...lignes: Ligne[]) => [ENTETE, ...lignes.map(ligne)].join("\n") + "\n";

describe("DVF : lecture des fichiers", () => {
  it("lit un CSV avec guillemets, virgules et guillemets doublés", () => {
    expect(lireCsv('a,b\r\n"x, y","il dit ""oui"""\n1,\n')).toEqual([["a", "b"], ["x, y", 'il dit "oui"'], ["1", ""]]);
  });

  it("garde les ventes d'un seul logement, avec ses dépendances et son terrain", () => {
    const ventes = extraireVentes(
      csv(
        // Appartement + cave : gardé (le prix est celui de l'appartement).
        { id: "A", prix: 180000, type: "Dépendance" },
        { id: "A", prix: 180000, type: "Appartement", surface: 45, pieces: 2, voie: "RUE DE LA RÉPUBLIQUE, BÂT B" },
        // Deux appartements vendus ensemble : prix global, écarté.
        { id: "B", prix: 400000, type: "Appartement", surface: 40 },
        { id: "B", prix: 400000, type: "Appartement", surface: 50 },
        // Local commercial avec le logement : écarté.
        { id: "C", prix: 300000, type: "Appartement", surface: 60 },
        { id: "C", prix: 300000, type: "Local industriel. commercial ou assimilé", surface: 30 },
        // Échange et VEFA : écartés.
        { id: "D", prix: 200000, nature: "Echange", type: "Maison", surface: 90 },
        { id: "E", prix: 250000, nature: "Vente en l'état futur d'achèvement", type: "Appartement", surface: 50 },
        // Maison sur deux parcelles : terrain = sol + jardin de la première + la seconde, sans doublon.
        { id: "F", prix: 420000, parcelle: "P1", type: "Maison", surface: 110, pieces: 5, culture: "S", terrain: 300 },
        { id: "F", prix: 420000, parcelle: "P1", type: "Dépendance", culture: "S", terrain: 300 },
        { id: "F", prix: 420000, parcelle: "P1", culture: "J", terrain: 200 },
        { id: "F", prix: 420000, parcelle: "P2", culture: "S", terrain: 150 },
        // Terrain seul : écarté.
        { id: "G", prix: 90000, culture: "AB", terrain: 800 },
        // Sans surface bâtie : écarté.
        { id: "H", prix: 150000, type: "Maison", surface: "" },
      ),
    );
    expect(ventes.map((v) => v.idMutation)).toEqual(["A", "F"]);
    expect(ventes[0]).toMatchObject({
      typeLocal: "appartement", prix: 180000, surfaceBati: 45, pieces: 2, surfaceTerrain: null,
      adresse: "6 RUE DE LA RÉPUBLIQUE, BÂT B", codeCommune: "69382", dateMutation: "2025-03-10",
    });
    expect(ventes[1]).toMatchObject({ typeLocal: "maison", surfaceBati: 110, surfaceTerrain: 650, idParcelle: "P1" });
  });

  it("code commune DVF : arrondissements de Paris, Lyon et Marseille ; zones non couvertes", () => {
    expect(communeDvf("75056", "75011")).toBe("75111");
    expect(communeDvf("75056", "75116")).toBe("75116");
    expect(communeDvf("69123", "69002")).toBe("69382");
    expect(communeDvf("13055", "13008")).toBe("13208");
    expect(communeDvf("75111", "75011")).toBe("75111");
    expect(communeDvf("33063", "33000")).toBe("33063");
    expect(communeDvf(null, "33000")).toBeNull();
    expect(horsDvf("57463")).toBe(true);
    expect(horsDvf("97611")).toBe(true);
    expect(horsDvf("97411")).toBe(false);
    expect(horsDvf("2A004")).toBe(false);
    expect(anneesDvf("2026-12-07")).toEqual([2020, 2021, 2022, 2023, 2024, 2025]);
  });
});

// --- DVF : chargement en base ----------------------------------------------------------------

let db: Db;
beforeEach(async () => {
  db = await createPgliteDb();
});

/** Fausse source geo-dvf : fichiers par URL, 404 sinon. */
function fauxDvf(fichiers: Record<string, string>) {
  const appels: string[] = [];
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input);
    appels.push(url);
    const cle = Object.keys(fichiers).find((k) => url.endsWith(k));
    return cle ? new Response(fichiers[cle]) : new Response("Not Found", { status: 404 });
  }) as Fetcher;
  return { fetcher, appels };
}

describe("DVF : chargement d'une commune", () => {
  const AUJ = "2026-12-07";

  it("charge les années publiées, puis remplace tout au rechargement", async () => {
    const source = fauxDvf({
      "/2024/communes/69/69382.csv": csv({ id: "2024-1", date: "2024-05-02", prix: 200000, type: "Appartement", surface: 50 }),
      "/2025/communes/69/69382.csv": csv({ id: "2025-1", date: "2025-12-30", prix: 300000, type: "Appartement", surface: 60 }),
    });
    const r = await chargerCommune(db, "69382", { aujourdHui: AUJ, fetcher: source.fetcher });
    expect(r).toMatchObject({ ventes: 2, derniereVente: "2025-12-30" });
    expect(source.appels).toHaveLength(6);
    expect(source.appels[0]).toBe("https://files.data.gouv.fr/geo-dvf/latest/csv/2020/communes/69/69382.csv");

    const apres = fauxDvf({ "/2025/communes/69/69382.csv": csv({ id: "2025-2", prix: 1, type: "Maison", surface: 80 }) });
    await chargerCommune(db, "69382", { aujourdHui: AUJ, fetcher: apres.fetcher });
    const ids = (await db.select({ id: dvfVentes.idMutation }).from(dvfVentes)).map((v) => v.id);
    expect(ids).toEqual(["2025-2"]);
  });

  it("garde les ventes 60 jours, puis les relit", async () => {
    const source = fauxDvf({ "/2025/communes/33/33063.csv": csv({ id: "X", prix: 1000, type: "Maison", surface: 10, commune: "33063" }) });
    const t0 = new Date("2026-12-07T10:00:00Z");
    await assurerCommune(db, "33063", { aujourdHui: AUJ, fetcher: source.fetcher, maintenant: t0 });
    await assurerCommune(db, "33063", { aujourdHui: AUJ, fetcher: source.fetcher, maintenant: new Date("2027-02-04T10:00:00Z") });
    expect(source.appels).toHaveLength(6);
    await assurerCommune(db, "33063", { aujourdHui: "2027-02-06", fetcher: source.fetcher, maintenant: new Date("2027-02-06T10:00:00Z") });
    expect(source.appels).toHaveLength(12);
    const [c] = await db.select().from(dvfCommunes);
    expect(c.chargeLe.toISOString()).toBe("2027-02-06T10:00:00.000Z");
  });

  it("une erreur du serveur (autre que 404) n'efface pas les ventes déjà en base", async () => {
    const ok = fauxDvf({ "/2025/communes/69/69382.csv": csv({ id: "OK", prix: 200000, type: "Appartement", surface: 50 }) });
    await chargerCommune(db, "69382", { aujourdHui: AUJ, fetcher: ok.fetcher });
    const panne = (async () => new Response("boom", { status: 503 })) as Fetcher;
    await expect(chargerCommune(db, "69382", { aujourdHui: AUJ, fetcher: panne })).rejects.toThrow("503");
    expect(await db.select({ id: dvfVentes.idMutation }).from(dvfVentes)).toEqual([{ id: "OK" }]);
  });
});

// --- DVF : repères et ventes proches ---------------------------------------------------------

describe("marcheLocal", () => {
  const LAT = 45.75;
  const LON = 4.85;
  /** Point à `m` mètres au nord du logement. */
  const auNord = (m: number) => LAT + m / 110_574;
  let n = 0;
  const vente = (o: Partial<typeof dvfVentes.$inferInsert> & { m: number; prixM2: number }) => {
    const surface = o.surfaceBati ?? 50;
    return {
      idMutation: `V${++n}`, codeCommune: "69383", dateMutation: "2025-06-01", typeLocal: "appartement", surfaceBati: surface,
      prix: o.prixM2 * surface, lat: auNord(o.m), lon: LON, idParcelle: null, ...o,
    };
  };
  const logement = { type: "appartement", surfaceM2: 50, lat: LAT, lon: LON, parcelle: "69383000AB0001" };

  it("repère à 500 m s'il y a au moins 8 ventes, fourchette sur la surface du DPE", async () => {
    await db.insert(dvfVentes).values([
      ...[3000, 3500, 4000, 4200, 4400, 4600, 5000, 6000].map((p, i) => vente({ m: 50 * (i + 1), prixM2: p })),
      vente({ m: 30, prixM2: 100 }), // prix aberrant : ignoré
      vente({ m: 800, prixM2: 9000 }), // au-delà de 500 m
      vente({ m: 100, prixM2: 4000, typeLocal: "maison" }), // autre type
      vente({ m: 100, prixM2: 4000, dateMutation: "2023-05-31" }), // plus de 24 mois avant la dernière vente
    ]);
    const m = await marcheLocal(db, logement, "69383", "2025-12-31");
    expect(m.repere).toMatchObject({ rayonM: 500, ventes: 8, depuis: "2023-12-31", mediane: 4300 });
    expect(m.repere!.q1).toBeCloseTo(3875);
    expect(m.repere!.q3).toBeCloseTo(4700);
    expect(m.fourchette).toEqual({ bas: 195_000, haut: 235_000 });
    // Comparables : 36 mois, 1 km, même type, prix plausible, du plus proche au plus loin.
    expect(m.comparables.map((v) => Math.round(v.distanceM!))).toEqual([50, 100, 100, 150, 200, 250, 300, 350]);
  });

  it("élargit à 1 km, puis à la commune ; rien sous 8 ventes", async () => {
    await db.insert(dvfVentes).values(Array.from({ length: 8 }, (_, i) => vente({ m: 600 + i * 10, prixM2: 4000 })));
    expect((await marcheLocal(db, logement, "69383", "2025-12-31")).repere).toMatchObject({ rayonM: 1000, ventes: 8 });

    await db.delete(dvfVentes);
    await db.insert(dvfVentes).values(Array.from({ length: 8 }, (_, i) => vente({ m: 3000 + i, prixM2: 4000 })));
    const commune = await marcheLocal(db, logement, "69383", "2025-12-31");
    expect(commune.repere).toMatchObject({ rayonM: null, ventes: 8 });
    expect(commune.comparables).toEqual([]); // trop loin pour des ventes « proches »

    await db.delete(dvfVentes);
    await db.insert(dvfVentes).values(Array.from({ length: 7 }, (_, i) => vente({ m: 10 * i, prixM2: 4000 })));
    const peu = await marcheLocal(db, logement, "69383", "2025-12-31");
    expect(peu.repere).toBeNull();
    expect(peu.fourchette).toBeNull();
    expect(peu.comparables).toHaveLength(7);
  });

  it("comparables de surface proche quand il y en a au moins 3 ; ventes sur la même parcelle", async () => {
    await db.insert(dvfVentes).values([
      vente({ m: 10, prixM2: 4000, surfaceBati: 20 }),
      vente({ m: 20, prixM2: 4000, surfaceBati: 120 }),
      vente({ m: 300, prixM2: 4000, surfaceBati: 48 }),
      vente({ m: 400, prixM2: 4000, surfaceBati: 55 }),
      vente({ m: 500, prixM2: 4000, surfaceBati: 62 }),
      vente({ m: 0, prixM2: 4000, surfaceBati: 30, idParcelle: "69383000AB0001", dateMutation: "2019-01-01" }),
      vente({ m: 0, prixM2: 2500, surfaceBati: 80, idParcelle: "69383000AB0001", typeLocal: "maison", dateMutation: "2024-01-01" }),
    ]);
    const m = await marcheLocal(db, logement, "69383", "2025-12-31");
    expect(m.comparablesSurfaceProche).toBe(true);
    expect(m.comparables.map((v) => v.surfaceBati)).toEqual([48, 55, 62]);
    expect(m.memeParcelle.map((v) => v.dateMutation)).toEqual(["2024-01-01", "2019-01-01"]);
  });

  it("immeuble ou commune sans ventes : pas de repère", async () => {
    expect((await marcheLocal(db, { ...logement, type: "immeuble" }, "69383", "2025-12-31")).repere).toBeNull();
    expect(await marcheLocal(db, logement, "69383", null)).toMatchObject({ repere: null, comparables: [], memeParcelle: [] });
  });

  it("outils : quantile et distance", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([7], 0.25)).toBe(7);
    expect(distanceM(LAT, LON, auNord(250), LON)).toBeCloseTo(250, 0);
  });
});

// --- Cadastre ------------------------------------------------------------------------------

/** Carré de `cote` mètres dont le coin sud-ouest est à (dx, dy) mètres du point. */
function carre(lon: number, lat: number, dx: number, dy: number, cote: number) {
  const kLon = 111_320 * Math.cos((lat * Math.PI) / 180);
  const kLat = 110_574;
  const x = (m: number) => lon + m / kLon;
  const y = (m: number) => lat + m / kLat;
  return {
    type: "Polygon" as const,
    coordinates: [[[x(dx), y(dy)], [x(dx + cote), y(dy)], [x(dx + cote), y(dy + cote)], [x(dx), y(dy + cote)], [x(dx), y(dy)]]],
  };
}

function fauxCadastre(reponses: { point: object[]; carre: object[] } | "panne") {
  const appels: string[] = [];
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    appels.push(url.toString());
    if (reponses === "panne") return new Response("boom", { status: 502 });
    const geom = JSON.parse(url.searchParams.get("geom")!);
    const features = geom.type === "Point" ? reponses.point : reponses.carre;
    return Response.json({ type: "FeatureCollection", features });
  }) as Fetcher;
  return { fetcher, appels };
}

describe("cadastre", () => {
  const LON = 2.3795;
  const LAT = 48.859;
  const parcelle = (idu: string, contenance: number, geometry: object) => ({ type: "Feature", geometry, properties: { idu, contenance } });

  it("parcelle sous le point", async () => {
    const f = fauxCadastre({ point: [parcelle("75111000BL0036", 384, carre(LON, LAT, -5, -5, 10))], carre: [] });
    expect(await chercherParcelle(LON, LAT, { fetcher: f.fetcher })).toEqual({ idu: "75111000BL0036", contenanceM2: 384, approchee: false });
    expect(f.appels).toHaveLength(1);
  });

  it("point sur la rue : la parcelle la plus proche dans le carré de recherche", async () => {
    const f = fauxCadastre({
      point: [],
      carre: [
        parcelle("LOIN", 2162, carre(LON, LAT, 9, -5, 20)), // à 9 m à l'est
        parcelle("PROCHE", 384, carre(LON, LAT, -5, 3, 20)), // à 3 m au nord
      ],
    });
    expect(await chercherParcelle(LON, LAT, { fetcher: f.fetcher })).toEqual({ idu: "PROCHE", contenanceM2: 384, approchee: true });
    expect(f.appels).toHaveLength(2);
  });

  it("enregistre la parcelle une fois ; une panne n'est pas enregistrée", async () => {
    await db.insert(logements).values({ numeroDpe: "D1", jeu: "existant", lat: LAT, lon: LON });
    const lire = async () => (await db.select().from(logements).where(eq(logements.numeroDpe, "D1")))[0];

    const panne = fauxCadastre("panne");
    expect(await assurerParcelle(db, await lire(), { fetcher: panne.fetcher, retryDelaysMs: [] })).toEqual({
      parcelle: null, surfaceParcelleM2: null, indisponible: true,
    });
    expect((await lire()).cadastreLuLe).toBeNull();

    const ok = fauxCadastre({ point: [parcelle("75111000BL0036", 384, carre(LON, LAT, -5, -5, 10))], carre: [] });
    expect(await assurerParcelle(db, await lire(), { fetcher: ok.fetcher })).toMatchObject({ parcelle: "75111000BL0036", surfaceParcelleM2: 384 });
    await assurerParcelle(db, await lire(), { fetcher: ok.fetcher });
    expect(ok.appels).toHaveLength(1);
    expect(await lire()).toMatchObject({ parcelle: "75111000BL0036", surfaceParcelleM2: 384 });

    // Introuvable : enregistré aussi, pour ne pas redemander à chaque ouverture.
    await db.insert(logements).values({ numeroDpe: "D2", jeu: "existant", lat: LAT, lon: LON });
    const rien = fauxCadastre({ point: [], carre: [] });
    const d2 = (await db.select().from(logements).where(eq(logements.numeroDpe, "D2")))[0];
    expect(await assurerParcelle(db, d2, { fetcher: rien.fetcher })).toMatchObject({ parcelle: null, indisponible: false });
    expect((await db.select().from(logements).where(eq(logements.numeroDpe, "D2")))[0].cadastreLuLe).not.toBeNull();
  });

  it("référence courte : section et numéro", () => {
    expect(parcelleCourte("69382000AB0062")).toBe("AB 62");
    expect(parcelleCourte("330630000A0105")).toBe("A 105");
    expect(parcelleCourte("bizarre")).toBe("bizarre");
  });
});
