import { beforeEach, describe, expect, it } from "vitest";
import { createPgliteDb, type Db } from "@/db";
import { logements } from "@/db/schema";
import { listSelect, parseFilters, whereFor } from "@/lib/logements-query";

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

  it("filtre sur la surface, bornes incluses, sans les surfaces inconnues", async () => {
    expect(await numeros({ surface_min: "60", surface_max: "75,5" })).toEqual(["B", "F"]);
    expect(await numeros({ surface_min: "100" })).toEqual(["C"]);
    expect(await numeros({ surface_max: "30" })).toEqual(["A"]);
  });
});
