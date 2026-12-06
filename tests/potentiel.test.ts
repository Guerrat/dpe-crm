import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createPgliteDb, type Db } from "@/db";
import { logements, type NewLogement } from "@/db/schema";
import { METHODE_GENEREE_IMMEUBLE } from "@/lib/dpe-regles";
import { niveauDe, potentiel, scoreSql, type SourcePotentiel } from "@/lib/potentiel";

const AUJ = "2026-12-06";

const base: SourcePotentiel = {
  statut: "nouveau",
  remplacePar: null,
  remplace: null,
  dateEtablissement: "2026-11-20",
  dateReception: "2026-11-21",
  etiquetteDpe: "D",
  codePostal: "33000",
  methodeDpe: "dpe appartement individuel",
  isolationEnveloppe: "moyenne",
  coutAnnuelEur: 1200,
};
const score = (l: Partial<SourcePotentiel>, auj = AUJ) => potentiel({ ...base, ...l }, auj).score;

describe("potentiel", () => {
  it("DPE récent, logement visité, classé G : prioritaire, avec ses raisons du plus fort au plus faible", () => {
    const p = potentiel({ ...base, etiquetteDpe: "G" }, AUJ);
    expect(p.score).toBe(30 + 15 + 25);
    if (p.score === null) throw new Error();
    expect(p.niveau).toBe("prioritaire");
    expect(p.raisons.map((r) => r.points)).toEqual([30, 25, 15]);
    expect(p.raisons[0].texte).toContain("il y a 16 jours");
    expect(p.raisons[1].texte).toContain("ne peut plus être mis en location");
  });

  it("la fraîcheur décroît par paliers : 30, 90 puis 180 jours", () => {
    const visite = 15;
    expect(score({ dateEtablissement: "2026-11-06" })).toBe(30 + visite); // 30 jours
    expect(score({ dateEtablissement: "2026-11-05" })).toBe(20 + visite); // 31 jours
    expect(score({ dateEtablissement: "2026-09-07" })).toBe(20 + visite); // 90 jours
    expect(score({ dateEtablissement: "2026-06-09" })).toBe(10 + visite); // 180 jours
    expect(score({ dateEtablissement: "2026-06-08" })).toBe(visite);
    // Sans date d'établissement, on prend la date de réception.
    expect(score({ dateEtablissement: null, dateReception: "2026-12-01" })).toBe(30 + visite);
  });

  it("loi Climat : G interdit (+25), F à venir (+15), E à venir (+5) ; calendrier décalé outre-mer", () => {
    const sans = score({});
    expect(score({ etiquetteDpe: "G" })! - sans!).toBe(25);
    expect(score({ etiquetteDpe: "F" })! - sans!).toBe(15);
    expect(score({ etiquetteDpe: "E" })! - sans!).toBe(5);
    expect(score({ etiquetteDpe: "G", codePostal: "97400" })! - sans!).toBe(15); // G interdit en 2028 dans les DROM
    expect(score({ etiquetteDpe: "G", codePostal: "97400" }, "2028-02-01")! - score({}, "2028-02-01")!).toBe(25);
    expect(score({ etiquetteDpe: "G", codePostal: "97500" })).toBe(sans);
  });

  it("pénalise les DPE sans visite ou du neuf, sans descendre sous 0", () => {
    expect(score({ methodeDpe: METHODE_GENEREE_IMMEUBLE })).toBe(30 - 10);
    expect(score({ methodeDpe: "dpe issu d'une étude thermique réglementaire RT2012 bâtiment : appartement" })).toBe(20);
    expect(score({ methodeDpe: METHODE_GENEREE_IMMEUBLE, dateEtablissement: "2024-01-01" })).toBe(0);
    // Méthode inconnue (DPE pas encore complété) : ni bonus ni malus.
    expect(score({ methodeDpe: null })).toBe(30);
  });

  it("ajoute un DPE refait, des travaux à prévoir et un échange en cours, plafonné à 100", () => {
    expect(score({ remplace: "2633E0000000A" })).toBe(45 + 10);
    expect(score({ isolationEnveloppe: "insuffisante" })).toBe(45 + 10);
    expect(score({ coutAnnuelEur: 3000 })).toBe(45 + 10);
    expect(score({ isolationEnveloppe: "insuffisante", coutAnnuelEur: 4000 })).toBe(45 + 10); // un seul bonus travaux
    expect(score({ statut: "rdv" })).toBe(45 + 20);
    expect(score({ statut: "contacte" })).toBe(45);
    expect(score({ etiquetteDpe: "G", remplace: "X", isolationEnveloppe: "insuffisante", statut: "estimation" })).toBe(100);
  });

  it("hors prospection : opposition, refus, mandat et DPE remplacé n'ont pas de score", () => {
    for (const statut of ["opposition", "pas_interesse", "mandat_signe", "mandat_perdu"]) {
      const p = potentiel({ ...base, statut }, AUJ);
      expect(p.score).toBeNull();
    }
    const p = potentiel({ ...base, remplacePar: "2633E0000000B" }, AUJ);
    expect(p.score === null && p.horsProspection).toContain("2633E0000000B");
    // « À surveiller » reste dans la prospection.
    expect(score({ statut: "a_surveiller" })).toBe(45);
  });

  it("niveaux : 60 et plus prioritaire, 35 à 59 à suivre, en dessous classique", () => {
    expect(niveauDe(100)).toBe("prioritaire");
    expect(niveauDe(60)).toBe("prioritaire");
    expect(niveauDe(59)).toBe("a_suivre");
    expect(niveauDe(35)).toBe("a_suivre");
    expect(niveauDe(34)).toBe("classique");
    expect(niveauDe(0)).toBe("classique");
  });
});

describe("scoreSql donne le même score que potentiel()", () => {
  let db: Db;
  const lignes: NewLogement[] = [];

  beforeAll(async () => {
    db = await createPgliteDb();
    // Toutes les combinaisons utiles des critères : dates, étiquettes, outre-mer, méthode, travaux, statuts.
    const dates = [null, "2026-12-06", "2026-11-06", "2026-11-05", "2026-09-07", "2026-06-09", "2026-06-08", "2025-01-01", "2027-02-01"];
    const etiquettes = [null, "B", "E", "F", "G"];
    const codes = [null, "33000", "97400", "97500", "98800"];
    const methodes = [null, "dpe maison individuelle", METHODE_GENEREE_IMMEUBLE, "dpe immeuble collectif", "dpe issu d'une étude thermique réglementaire RT2012 bâtiment : appartement"];
    const statuts = ["nouveau", "rdv", "estimation", "opposition", "mandat_perdu", "a_surveiller"];
    let i = 0;
    for (const d of dates)
      for (const e of etiquettes)
        for (const c of codes) {
          i++;
          lignes.push({
            numeroDpe: `T${String(i).padStart(5, "0")}`,
            jeu: "existant",
            dateEtablissement: i % 3 === 0 ? null : d,
            dateReception: d,
            etiquetteDpe: e,
            codePostal: c,
            methodeDpe: methodes[i % methodes.length],
            statut: statuts[i % statuts.length],
            isolationEnveloppe: i % 4 === 0 ? "insuffisante" : i % 4 === 1 ? null : "bonne",
            coutAnnuelEur: i % 5 === 0 ? 3200 : i % 5 === 1 ? null : 900,
            remplace: i % 7 === 0 ? "ANCIEN" : null,
            remplacePar: i % 11 === 0 ? "NOUVEAU" : null,
          });
        }
    await db.insert(logements).values(lignes);
  });

  for (const auj of ["2026-12-06", "2028-01-01", "2031-06-15", "2035-01-01"]) {
    it(`au ${auj}`, async () => {
      const rows = await db.select().from(logements);
      const sqlScores = await db.select({ numero: logements.numeroDpe, score: scoreSql(auj) }).from(logements);
      const parNumero = new Map(sqlScores.map((r) => [r.numero, r.score]));
      const ecarts = rows
        .map((r) => ({ numero: r.numeroDpe, ts: potentiel(r, auj).score, sql: parNumero.get(r.numeroDpe) }))
        .filter((r) => r.ts !== r.sql);
      expect(ecarts).toEqual([]);
      expect(rows.length).toBe(lignes.length);
      // Le jeu d'essai couvre bien toute l'échelle : des scores variés et des hors prospection.
      const valeurs = new Set(sqlScores.map((r) => r.score));
      expect(valeurs.size).toBeGreaterThan(10);
      expect(valeurs.has(null)).toBe(true);
      expect([...valeurs].some((v) => v !== null && v >= 60)).toBe(true);
    });
  }

  it("le score SQL se lit comme un entier", async () => {
    const [r] = await db.select({ score: scoreSql(AUJ) }).from(logements).where(eq(logements.numeroDpe, "T00002"));
    expect(r.score === null || Number.isInteger(r.score)).toBe(true);
  });
});
