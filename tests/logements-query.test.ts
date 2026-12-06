import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createPgliteDb, type Db } from "@/db";
import { logements } from "@/db/schema";
import { listSelect, orderFor, parseFilters, whereFor } from "@/lib/logements-query";
import { todayIso } from "@/lib/labels";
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

describe("potentiel : filtre par niveau et tri", () => {
  let db: Db;
  const il_y_a = (jours: number) => {
    const d = new Date(`${todayIso()}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - jours);
    return d.toISOString().slice(0, 10);
  };
  const liste = async (sp: Record<string, string>) => {
    const f = parseFilters(sp);
    return (await listSelect(db).where(whereFor(f, 1)).orderBy(...orderFor(f))).map((r) => [r.numeroDpe, r.score]);
  };

  beforeEach(async () => {
    db = await createPgliteDb();
    const base = { jeu: "existant", methodeDpe: "dpe appartement individuel", codePostal: "33000" };
    await db.insert(logements).values([
      // 30 (récent) + 15 (visite) + 25 (G) = 70 : prioritaire
      { ...base, numeroDpe: "P", dateEtablissement: il_y_a(5), dateReception: il_y_a(4), etiquetteDpe: "G" },
      // 30 + 15 = 45 : à suivre
      { ...base, numeroDpe: "S", dateEtablissement: il_y_a(10), dateReception: il_y_a(9), etiquetteDpe: "D" },
      // 15 (visite seule, DPE ancien) : classique, mais le plus récent reçu
      { ...base, numeroDpe: "C", dateEtablissement: il_y_a(400), dateReception: il_y_a(1), etiquetteDpe: "C" },
      // Hors prospection : pas de score
      { ...base, numeroDpe: "M", dateEtablissement: il_y_a(2), dateReception: il_y_a(2), etiquetteDpe: "G", statut: "mandat_signe" },
    ]);
  });

  it("lit le niveau et le tri, avec des valeurs par défaut sûres", () => {
    expect(parseFilters({ niveau: "prioritaire", tri: "potentiel" })).toMatchObject({ niveau: "prioritaire", tri: "potentiel" });
    expect(parseFilters({ niveau: "urgent", tri: "prix" })).toMatchObject({ niveau: "", tri: "recent" });
  });

  it("trie par meilleur potentiel, les hors prospection en dernier", async () => {
    expect(await liste({ tri: "potentiel" })).toEqual([["P", 70], ["S", 45], ["C", 15], ["M", null]]);
    // Par défaut : les plus récemment reçus d'abord.
    expect((await liste({})).map(([n]) => n)).toEqual(["C", "M", "P", "S"]);
  });

  it("filtre par niveau", async () => {
    expect(await liste({ niveau: "prioritaire" })).toEqual([["P", 70]]);
    expect(await liste({ niveau: "a_suivre" })).toEqual([["S", 45]]);
    expect(await liste({ niveau: "classique" })).toEqual([["C", 15]]);
  });
});
