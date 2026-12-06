import { describe, expect, it } from "vitest";
import { isStatut, STATUT_LABEL, STATUTS } from "@/lib/labels";
import { liensExternes } from "@/lib/liens-externes";

describe("statuts", () => {
  it("garde toutes les valeurs déjà enregistrées en production", () => {
    // Renommer une de ces valeurs rendrait des logements existants « inconnus ».
    for (const v of ["nouveau", "a_contacter", "contacte", "rdv", "interesse", "pas_interesse", "opposition"]) {
      expect(isStatut(v)).toBe(true);
    }
  });

  it("propose les statuts du parcours jusqu'au mandat", () => {
    expect(STATUT_LABEL.estimation).toBe("Estimation proposée");
    expect(STATUT_LABEL.mandat_signe).toBe("Mandat signé");
    expect(STATUT_LABEL.mandat_perdu).toBe("Mandat perdu");
    expect(STATUT_LABEL.a_surveiller).toBe("À surveiller");
    expect(new Set(STATUTS.map((s) => s.value)).size).toBe(STATUTS.length);
  });
});

describe("liensExternes", () => {
  const complet = { numeroDpe: "2633E3039122U", idRnb: "3ZTES9WVSFNY", lat: 44.846844, lon: -0.581613, codeInsee: "33063" };

  it("donne les cinq liens quand toutes les données sont là", () => {
    const liens = liensExternes(complet);
    expect(liens.map((l) => l.cle)).toEqual(["dpe", "carte", "cadastre", "rnb", "georisques"]);
    expect(liens[0].href).toBe("https://observatoire-dpe-audit.ademe.fr/afficher-dpe/2633E3039122U");
    expect(liens.find((l) => l.cle === "rnb")!.href).toBe("https://rnb.beta.gouv.fr/carte?q=3ZTES9WVSFNY");
  });

  it("centre le cadastre sur le logement (longitude d'abord) avec la couche des parcelles", () => {
    const url = new URL(liensExternes(complet).find((l) => l.cle === "cadastre")!.href);
    expect(url.origin + url.pathname).toBe("https://cartes.gouv.fr/explorer-les-cartes/");
    expect(url.searchParams.get("c")).toBe("-0.581613,44.846844");
    expect(url.searchParams.get("l")).toContain("CADASTRALPARCELS.PARCELLAIRE_EXPRESS");
  });

  it("ne garde que le DPE officiel sans coordonnées ni RNB", () => {
    expect(liensExternes({ ...complet, idRnb: null, lat: null, lon: null }).map((l) => l.cle)).toEqual(["dpe"]);
  });

  it("n'envoie jamais l'adresse aux sites externes", () => {
    for (const l of liensExternes(complet)) {
      expect(new URL(l.href).searchParams.has("adresse")).toBe(false);
    }
  });
});
