import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createPgliteDb, type Db } from "@/db";
import { logements } from "@/db/schema";
import { listSelect, parseFilters, whereFor } from "@/lib/logements-query";
import { METHODE_GENEREE_IMMEUBLE } from "@/lib/dpe-regles";

describe("parseFilters", () => {
  it("lit les bornes de surface, avec virgule ou point décimal", () => {
    expect(parseFilters({ surface_min: "45,5", surface_max: "120" })).toMatchObject({ surfaceMin: 45.5, surfaceMax: 120 });
    expect(parseFilters({ surface_min: " 30.25 " }).surfaceMin).toBe(30.25);
  });

  it("ignore une surface vide, négative ou illisible", () => {
    for (const v of ["", "-10", "abc", "12m2", "1e3"]) {
      expect(parseFilters({ surface_min: v }).surfaceMin).toBeNull();
    }
    expect(parseFilters({}).surfaceMax).toBeNull();
  });

  it("lit le filtre d'énergie et ignore une valeur inconnue", () => {
    expect(parseFilters({ energie: "fioul" }).energie).toBe("fioul");
    expect(parseFilters({ energie: "nucleaire" }).energie).toBe("");
    expect(parseFilters({ sans_immeuble: "1" }).sansImmeuble).toBe(true);
    expect(parseFilters({}).sansImmeuble).toBe(false);
  });

  it("masque les DPE remplacés sauf demande explicite", () => {
    expect(parseFilters({}).remplaces).toBe(false);
    expect(parseFilters({ remplaces: "1" }).remplaces).toBe(true);
  });
});

describe("whereFor", () => {
  let db: Db;
  const numeros = async (sp: Record<string, string>) =>
    (await listSelect(db).where(whereFor(parseFilters(sp), 1)).orderBy(logements.numeroDpe)).map((r) => r.numeroDpe);

  beforeEach(async () => {
    db = await createPgliteDb();
    const base = { jeu: "existant", type: "appartement" };
    await db.insert(logements).values([
      { ...base, numeroDpe: "A", surfaceM2: 30 },
      { ...base, numeroDpe: "B", surfaceM2: 75.5 },
      { ...base, numeroDpe: "C", surfaceM2: 140 },
      { ...base, numeroDpe: "D", surfaceM2: null },
      // E a été refait : F le remplace.
      { ...base, numeroDpe: "E", surfaceM2: 60, remplacePar: "F" },
      { ...base, numeroDpe: "F", surfaceM2: 60, remplace: "E" },
    ]);
  });

  it("n'affiche pas les DPE remplacés par défaut", async () => {
    expect(await numeros({})).toEqual(["A", "B", "C", "D", "F"]);
  });

  it("les affiche quand on coche « Inclure les DPE remplacés »", async () => {
    expect(await numeros({ remplaces: "1" })).toEqual(["A", "B", "C", "D", "E", "F"]);
  });

  it("filtre par famille d'énergie de chauffage", async () => {
    await db.update(logements).set({ energieChauffage: "Bois – Granulés (pellets) ou briquettes" }).where(eq(logements.numeroDpe, "A"));
    await db.update(logements).set({ energieChauffage: "GPL" }).where(eq(logements.numeroDpe, "B"));
    await db.update(logements).set({ energieChauffage: "Électricité d'origine renouvelable utilisée dans le bâtiment" }).where(eq(logements.numeroDpe, "C"));
    expect(await numeros({ energie: "bois" })).toEqual(["A"]);
    expect(await numeros({ energie: "gaz" })).toEqual(["B"]);
    expect(await numeros({ energie: "electricite" })).toEqual(["C"]);
  });

  it("masque les DPE générés depuis l'immeuble, en gardant ceux à la méthode encore inconnue", async () => {
    await db.update(logements).set({ methodeDpe: METHODE_GENEREE_IMMEUBLE }).where(eq(logements.numeroDpe, "A"));
    await db.update(logements).set({ methodeDpe: "dpe appartement individuel" }).where(eq(logements.numeroDpe, "B"));
    expect(await numeros({ sans_immeuble: "1" })).toEqual(["B", "C", "D", "F"]);
  });

  it("filtre sur la surface, bornes incluses, sans les surfaces inconnues", async () => {
    expect(await numeros({ surface_min: "60", surface_max: "75,5" })).toEqual(["B", "F"]);
    expect(await numeros({ surface_min: "100" })).toEqual(["C"]);
    expect(await numeros({ surface_max: "30" })).toEqual(["A"]);
  });
});
