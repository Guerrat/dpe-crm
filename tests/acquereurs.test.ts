import { beforeAll, describe, expect, it } from "vitest";
import { createPgliteDb, type Db } from "@/db";
import { acquereurs, logementZones, logements, users, zones, type NewLogement } from "@/db/schema";
import {
  retirerZoneDesAcquereurs,
  acquereursPour,
  biensPour,
  champsBien,
  correspondance,
  lireAcquereur,
  piecesDe,
  resumeRecherche,
  type BienMatching,
  type Criteres,
} from "@/lib/acquereurs";

const AUJ = "2026-12-07";

const libre: Criteres = {
  types: [], surfaceMin: null, surfaceMax: null, piecesMin: null, terrainMin: null, zoneIds: [], codesPostaux: [], etiquettes: [],
};
const maison: BienMatching = {
  type: "maison", surfaceM2: 120, typologie: "T5", etiquetteDpe: "E", codePostal: "33000", statut: "nouveau",
  remplacePar: null, surfaceParcelleM2: 600, zoneIds: [1],
};
const match = (c: Partial<Criteres>, b: Partial<BienMatching> = {}) => correspondance({ ...libre, ...c }, { ...maison, ...b });

describe("correspondance", () => {
  it("sans critère : tout logement en prospection, maison ou appartement, à 100", () => {
    expect(match({})?.pertinence).toBe(100);
    expect(match({}, { type: "appartement" })?.pertinence).toBe(100);
    expect(match({}, { type: "immeuble" })).toBeNull();
    expect(match({}, { type: null })).toBeNull();
  });

  it("écarte les logements hors prospection et les DPE remplacés ; garde les mandats signés", () => {
    for (const statut of ["opposition", "pas_interesse", "mandat_perdu"]) expect(match({}, { statut })).toBeNull();
    expect(match({}, { remplacePar: "X" })).toBeNull();
    expect(match({}, { statut: "mandat_signe" })).not.toBeNull();
    expect(match({}, { statut: "a_surveiller" })).not.toBeNull();
  });

  it("type, étiquettes et secteur (zones ou codes postaux) sont éliminatoires", () => {
    expect(match({ types: ["appartement"] })).toBeNull();
    expect(match({ etiquettes: ["A", "B", "C", "D"] })).toBeNull();
    expect(match({ etiquettes: ["E"] })).not.toBeNull();
    expect(match({ etiquettes: ["A"] }, { etiquetteDpe: null })).not.toBeNull(); // étiquette inconnue : gardé
    expect(match({ zoneIds: [2] })).toBeNull();
    expect(match({ zoneIds: [2, 1] })).not.toBeNull();
    expect(match({ codesPostaux: ["33110"] })).toBeNull();
    expect(match({ zoneIds: [2], codesPostaux: ["33000"] })).not.toBeNull(); // l'un ou l'autre
  });

  it("surface : 50 points dans la fourchette, 20 à moins de 10 % d'écart, éliminé au-delà", () => {
    expect(match({ surfaceMin: 100, surfaceMax: 150 })?.pertinence).toBe(100);
    expect(match({ surfaceMin: 130 })?.pertinence).toBe(70); // 120 ≥ 117
    expect(match({ surfaceMin: 130 })?.raisons[0].texte).toContain("un peu petit");
    expect(match({ surfaceMin: 134 })).toBeNull(); // 120 < 120,6
    expect(match({ surfaceMax: 110 })?.raisons[0].texte).toContain("un peu grand");
    expect(match({ surfaceMax: 109 })).toBeNull();
    expect(match({ surfaceMin: 100 }, { surfaceM2: null })?.pertinence).toBe(60);
  });

  it("pièces : jamais éliminatoire (typologie du DPE approximative)", () => {
    expect(match({ piecesMin: 4 })?.pertinence).toBe(100);
    expect(match({ piecesMin: 6 })?.pertinence).toBe(75);
    expect(match({ piecesMin: 6 })?.raisons[1].texte).toContain("à vérifier");
    expect(match({ piecesMin: 3 }, { typologie: null })?.pertinence).toBe(85);
    expect(piecesDe("T7 ou plus")).toBe(7);
    expect(piecesDe("Studio")).toBeNull();
  });

  it("terrain : parcelle connue (éliminatoire si trop petite), inconnue, ou appartement", () => {
    expect(match({ terrainMin: 500 })?.pertinence).toBe(100);
    expect(match({ terrainMin: 700 })).toBeNull();
    expect(match({ terrainMin: 700 }, { surfaceParcelleM2: null })?.pertinence).toBe(85);
    expect(match({ terrainMin: 700 }, { type: "appartement" })?.pertinence).toBe(85);
  });
});

describe("en base : biensPour et acquereursPour", () => {
  let db: Db;
  let bordeaux: number;
  let bouscat: number;
  const lignes: NewLogement[] = [];

  beforeAll(async () => {
    db = await createPgliteDb();
    [{ id: bordeaux }, { id: bouscat }] = await db
      .insert(zones)
      .values([
        { nom: "Bordeaux", codeInsee: "33063", lon: -0.58, lat: 44.84, rayonKm: 3 },
        { nom: "Le Bouscat", codeInsee: "33069", lon: -0.6, lat: 44.86, rayonKm: 1 },
      ])
      .returning({ id: zones.id });

    // Toutes les combinaisons utiles des critères de matching.
    const types = ["maison", "appartement", "immeuble", null];
    const surfaces = [null, 40, 89, 95, 120, 150, 166, 170];
    const typologies = [null, "T1", "T3", "T5"];
    const etiquettes = [null, "C", "F"];
    const statuts = ["nouveau", "mandat_signe", "opposition", "rdv", "mandat_perdu"];
    const parcelles = [null, 300, 800];
    const cps = ["33000", "33110", "33200"];
    let i = 0;
    for (const type of types)
      for (const surfaceM2 of surfaces)
        for (const typologie of typologies) {
          i++;
          lignes.push({
            numeroDpe: `L${String(i).padStart(4, "0")}`,
            jeu: "existant",
            dateReception: `2026-11-${String((i % 28) + 1).padStart(2, "0")}`,
            type,
            surfaceM2,
            typologie,
            etiquetteDpe: etiquettes[i % 3],
            statut: statuts[i % 5],
            surfaceParcelleM2: parcelles[i % 3],
            codePostal: cps[i % 3],
            remplacePar: i % 13 === 0 ? "AUTRE" : null,
          });
        }
    await db.insert(logements).values(lignes);
    await db.insert(logementZones).values(
      lignes.flatMap((l, j) => [
        ...(j % 2 === 0 ? [{ numeroDpe: l.numeroDpe, zoneId: bordeaux }] : []),
        ...(j % 5 === 0 ? [{ numeroDpe: l.numeroDpe, zoneId: bouscat }] : []),
      ]),
    );
  });

  const recherches: [string, Partial<Criteres>][] = [
    ["sans critère", {}],
    ["maison 100 à 150 m², terrain 500", { types: ["maison"], surfaceMin: 100, surfaceMax: 150, terrainMin: 500 }],
    ["appartement ≤ 90 m², 3 pièces, A à D", { types: ["appartement"], surfaceMax: 90, piecesMin: 3, etiquettes: ["A", "B", "C", "D"] }],
    ["secteur : zone Le Bouscat ou 33200", { zoneIds: [-1], codesPostaux: ["33200"] }],
    ["zone Bordeaux, 150 m² et plus", { zoneIds: [-2], surfaceMin: 150 }],
  ];

  for (const [nom, r] of recherches) {
    it(`le préfiltre SQL ne perd aucun logement : ${nom}`, async () => {
      const c: Criteres = {
        ...libre,
        ...r,
        zoneIds: (r.zoneIds ?? []).map((z) => (z === -1 ? bouscat : z === -2 ? bordeaux : z)),
      };
      const tous = await db.select(champsBien).from(logements);
      const attendus = tous.filter((b) => correspondance(c, b) !== null).map((b) => b.numeroDpe).sort();
      const obtenus = (await biensPour(db, c, AUJ)).map((b) => b.numeroDpe).sort();
      expect(obtenus).toEqual(attendus);
      expect(attendus.length).toBeGreaterThan(0);
      expect(attendus.length).toBeLessThan(tous.length);
    });
  }

  it("ordre : pertinence, puis mandat signé, puis potentiel", async () => {
    const biens = await biensPour(db, { ...libre, types: ["maison"], surfaceMin: 100, surfaceMax: 150 }, AUJ);
    for (let k = 1; k < biens.length; k++) {
      const [a, b] = [biens[k - 1], biens[k]];
      expect(a.pertinence).toBeGreaterThanOrEqual(b.pertinence);
      if (a.pertinence === b.pertinence && a.statut !== "mandat_signe") expect(b.statut).not.toBe("mandat_signe");
    }
    expect(biens[0].pertinence).toBe(100);
  });

  it("acquéreurs intéressés par un logement : actifs seulement, du plus pertinent au moins pertinent", async () => {
    const [{ id: alice }] = await db.insert(users).values({ email: "a@x.fr", nom: "Alice", passwordHash: "x" }).returning({ id: users.id });
    await db.insert(acquereurs).values([
      { nom: "Durand", types: ["maison"], surfaceMin: 130, conseillerId: alice, budgetMax: 450_000 },
      { nom: "Martin", types: ["maison"], surfaceMin: 100, surfaceMax: 150, zoneIds: [bordeaux] },
      { nom: "Archivé", actif: false },
      { nom: "Petit", types: ["appartement"] },
      { nom: "Ailleurs", codesPostaux: ["75011"] },
    ]);
    const r = await acquereursPour(db, { ...maison, zoneIds: [bordeaux] });
    expect(r.map((a) => [a.nom, a.pertinence])).toEqual([
      ["Martin", 100],
      ["Durand", 70],
    ]);
    expect(r[1]).toMatchObject({ conseiller: "Alice", budgetMax: 450_000 });
  });

  it("zone supprimée : retirée des recherches, les autres zones et codes postaux restent", async () => {
    const [{ id }] = await db
      .insert(acquereurs)
      .values({ nom: "Zones", zoneIds: [bordeaux, bouscat], codesPostaux: ["33200"] })
      .returning({ id: acquereurs.id });
    await retirerZoneDesAcquereurs(db, bouscat);
    await retirerZoneDesAcquereurs(db, 999);
    const tous = await db.select({ id: acquereurs.id, zoneIds: acquereurs.zoneIds }).from(acquereurs);
    expect(tous.find((a) => a.id === id)!.zoneIds).toEqual([bordeaux]);
    await retirerZoneDesAcquereurs(db, bordeaux);
    const apres = await db.select({ id: acquereurs.id, zoneIds: acquereurs.zoneIds }).from(acquereurs);
    expect(apres.find((a) => a.id === id)!.zoneIds).toEqual([]);
    expect(apres.filter((a) => a.id !== id).every((a) => !a.zoneIds.includes(bordeaux))).toBe(true);
  });
});

describe("formulaire acquéreur", () => {
  const fd = (entrees: [string, string][]) => {
    const f = new FormData();
    for (const [k, v] of entrees) f.append(k, v);
    return f;
  };

  it("lit et normalise la recherche", () => {
    const r = lireAcquereur(
      fd([
        ["nom", "  Famille Durand "], ["telephone", "06 12 34 56 78"], ["email", "durand@example.fr"],
        ["types", "maison"], ["surfaceMin", "100"], ["surfaceMax", "150,5"], ["piecesMin", ""], ["terrainMin", "500"],
        ["budgetMax", "450 000"], ["zoneIds", "3"], ["zoneIds", "3"], ["zoneIds", "x"], ["codesPostaux", "33000, 33110;33000"],
        ["etiquettesEnvoyees", "1"], ...ETIQ.map((e): [string, string] => ["etiquettes", e]), ["conseillerId", ""],
      ]),
    );
    expect(r).toEqual({
      donnees: {
        nom: "Famille Durand", telephone: "06 12 34 56 78", email: "durand@example.fr", notes: null, types: ["maison"],
        surfaceMin: 100, surfaceMax: 151, piecesMin: null, terrainMin: 500, budgetMax: 450_000, conseillerId: null,
        zoneIds: [3], codesPostaux: ["33000", "33110"], etiquettes: [],
      },
    });
  });

  it("deux types cochés = pas de filtre ; erreurs lisibles", () => {
    const ok = lireAcquereur(fd([["nom", "X"], ["types", "maison"], ["types", "appartement"], ["etiquettes", "F"], ["etiquettes", "G"]]));
    expect(ok).toMatchObject({ donnees: { types: [], etiquettes: ["F", "G"] } });
    expect(lireAcquereur(fd([["nom", " "]]))).toEqual({ erreur: "Indiquez le nom de l’acquéreur." });
    expect(lireAcquereur(fd([["nom", "X"], ["email", "pas-un-mail"]]))).toMatchObject({ erreur: expect.stringContaining("e-mail") });
    expect(lireAcquereur(fd([["nom", "X"], ["surfaceMin", "150"], ["surfaceMax", "100"]]))).toMatchObject({ erreur: expect.stringContaining("minimale") });
    expect(lireAcquereur(fd([["nom", "X"], ["budgetMax", "-3"]]))).toMatchObject({ erreur: expect.stringContaining("Budget") });
    expect(lireAcquereur(fd([["nom", "X"], ["codesPostaux", "3300"]]))).toMatchObject({ erreur: expect.stringContaining("« 3300 »") });
    expect(lireAcquereur(fd([["nom", "X"], ["etiquettesEnvoyees", "1"]]))).toMatchObject({ erreur: expect.stringContaining("étiquette") });
  });

  it("résumé de la recherche", () => {
    const resume = (...a: Parameters<typeof resumeRecherche>) => resumeRecherche(...a).replace(/ /g, " ");
    expect(
      resume({ ...libre, types: ["maison"], surfaceMin: 100, surfaceMax: 150, piecesMin: 4, terrainMin: 500, budgetMax: 450_000, zoneIds: [1], codesPostaux: ["33110"] }, { 1: "Bordeaux" }),
    ).toBe("Maison · 100 à 150 m² · 4 pièces et plus · terrain 500 m² · jusqu’à 450 000 € · Bordeaux, 33110");
    expect(resume({ ...libre, budgetMax: null, surfaceMax: 60, etiquettes: ["F", "G"] })).toBe("Maison ou appartement · jusqu’à 60 m² · DPE F, G");
  });
});

const ETIQ = ["A", "B", "C", "D", "E", "F", "G"];
