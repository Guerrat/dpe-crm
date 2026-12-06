import { describe, expect, it } from "vitest";
import { coefficientElectricite, echeanceLocation, etiquetteAReevaluer, genreDpe } from "@/lib/dpe-regles";

const DEC_2026 = new Date("2026-12-06T12:00:00Z");

describe("echeanceLocation (loi Climat)", () => {
  it("métropole : G interdit depuis 2025, F en 2028, E en 2034", () => {
    expect(echeanceLocation("G", "33000", DEC_2026)).toMatchObject({ annee: 2025, enVigueur: true, passoire: true });
    expect(echeanceLocation("F", "33000", DEC_2026)).toMatchObject({ annee: 2028, enVigueur: false, passoire: true });
    expect(echeanceLocation("E", "33000", DEC_2026)).toMatchObject({ annee: 2034, enVigueur: false, passoire: false });
    expect(echeanceLocation("D", "33000", DEC_2026)).toBeNull();
    expect(echeanceLocation(null, "33000", DEC_2026)).toBeNull();
  });

  it("F bascule au 1er janvier 2028, heure de Paris", () => {
    expect(echeanceLocation("F", "75011", new Date("2027-12-31T22:00:00Z"))?.enVigueur).toBe(false);
    expect(echeanceLocation("F", "75011", new Date("2027-12-31T23:30:00Z"))?.enVigueur).toBe(true);
  });

  it("outre-mer : calendrier décalé dans les DROM, rien d'affirmé ailleurs", () => {
    expect(echeanceLocation("G", "97400", DEC_2026)).toMatchObject({ annee: 2028, enVigueur: false });
    expect(echeanceLocation("F", "97600", DEC_2026)?.annee).toBe(2031);
    expect(echeanceLocation("E", "97200", DEC_2026)).toBeNull();
    expect(echeanceLocation("G", "97500", DEC_2026)).toBeNull(); // Saint-Pierre-et-Miquelon
    expect(echeanceLocation("G", "98800", DEC_2026)).toBeNull();
  });

  it("formule le texte selon que l'interdiction est déjà en vigueur", () => {
    expect(echeanceLocation("G", "33000", DEC_2026)?.texte).toMatch(/^Interdit à la location depuis le 1er janvier 2025/);
    expect(echeanceLocation("F", "33000", DEC_2026)?.texte).toMatch(/^Interdit à la location à partir du 1er janvier 2028/);
  });
});

describe("coefficient de l'électricité", () => {
  it("2,3 jusqu'en 2025, 1,9 en 2026, 1,7 dès 2027", () => {
    expect(coefficientElectricite("2025-12-31")).toBe(2.3);
    expect(coefficientElectricite("2026-01-01")).toBe(1.9);
    expect(coefficientElectricite("2026-12-31")).toBe(1.9);
    expect(coefficientElectricite("2027-01-01")).toBe(1.7);
  });

  it("signale une étiquette à réévaluer pour un chauffage électrique calculé avec un ancien coefficient", () => {
    const l = { energieChauffage: "Électricité", dateEtablissement: "2025-06-01", etiquetteDpe: "F" };
    expect(etiquetteAReevaluer(l, DEC_2026)).toEqual({ avant: 2.3, maintenant: 1.9 });
    // Un DPE de 2026 n'est concerné qu'à partir de 2027.
    expect(etiquetteAReevaluer({ ...l, dateEtablissement: "2026-03-01" }, DEC_2026)).toBeNull();
    expect(etiquetteAReevaluer({ ...l, dateEtablissement: "2026-03-01" }, new Date("2027-01-02"))).toEqual({ avant: 1.9, maintenant: 1.7 });
    expect(etiquetteAReevaluer({ ...l, energieChauffage: "Électricité d'origine renouvelable utilisée dans le bâtiment" }, DEC_2026)).not.toBeNull();
  });

  it("ne dit rien pour une autre énergie, une bonne étiquette ou une date inconnue", () => {
    const l = { energieChauffage: "Gaz naturel", dateEtablissement: "2025-06-01", etiquetteDpe: "F" };
    expect(etiquetteAReevaluer(l, DEC_2026)).toBeNull();
    expect(etiquetteAReevaluer({ ...l, energieChauffage: "Électricité", etiquetteDpe: "B" }, DEC_2026)).toBeNull();
    expect(etiquetteAReevaluer({ ...l, energieChauffage: "Électricité", dateEtablissement: null }, DEC_2026)).toBeNull();
  });
});

describe("genreDpe", () => {
  it("classe les méthodes publiées par l'ADEME", () => {
    expect(genreDpe("dpe appartement individuel")).toBe("logement");
    expect(genreDpe("dpe maison individuelle")).toBe("logement");
    expect(genreDpe("dpe appartement généré à partir des données DPE immeuble")).toBe("genere_immeuble");
    expect(genreDpe("dpe immeuble collectif")).toBe("immeuble");
    expect(genreDpe("dpe issu d'une étude thermique réglementaire RT2012 bâtiment : appartement")).toBe("etude_neuf");
    expect(genreDpe("dpe issu d'une étude energie environement réglementaire RE2020 bâtiment : immeuble")).toBe("etude_neuf");
    expect(genreDpe(null)).toBeNull();
  });
});
