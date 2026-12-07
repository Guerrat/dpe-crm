import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createPgliteDb, type Db } from "@/db";
import { logementZones, logements, zones } from "@/db/schema";
import { saveSettings, DEFAULT_SETTINGS } from "@/lib/settings";
import { runSync } from "@/lib/sync";
import { assurerPosition, departementsDuCodePostal, interpreter, memeVoie, numeroAvantVoie, texteRecherche } from "@/lib/geocodage";
import { adresseTrouvee, dpe, fakeFetch, fakeState, type FakeState } from "./fake-api";

const TODAY = new Date("2026-12-01T08:00:00Z");
const SAISIE = "40 Rue Guynemer 33000 BORDEAUX";
const GUYNEMER = adresseTrouvee({
  label: "40 Rue Guynemer 33200 Bordeaux", score: 0.78, postcode: "33200", citycode: "33063", city: "Bordeaux",
  lon: -0.61663, lat: 44.840099,
});

/** DPE que l'ADEME n'a pas localisé : adresse brute, code postal faux, pas de point. */
const nonLocalise = (overrides = {}) =>
  dpe({
    _geopoint: null, _geo_distance: undefined, adresse_ban: null, code_postal_ban: null, nom_commune_ban: null,
    adresse_complete_brut: SAISIE, code_postal_brut: 33000, nom_commune_brut: "BORDEAUX", type_batiment: "maison",
    ...overrides,
  });

let db: Db;
let api: FakeState;
const sync = () => runSync(db, { fetcher: fakeFetch(api), retryDelaysMs: [], today: TODAY });
const appelsGeocodeur = () => api.calls.filter((c) => c.includes("/geocodage/search")).length;

beforeEach(async () => {
  db = await createPgliteDb();
  api = fakeState();
  await saveSettings(db, { ...DEFAULT_SETTINGS, jeux: ["existant"] });
  await db.insert(zones).values({
    nom: "Bordeaux", codeInsee: "33063", lon: -0.5792, lat: 44.8378, rayonKm: 5, codesPostaux: ["33000", "33200"],
  });
});

describe("règles de localisation", () => {
  it("département attendu d'après le code postal saisi", () => {
    expect(departementsDuCodePostal("33000")).toEqual(["33"]);
    expect(departementsDuCodePostal("20090")).toEqual(["2A", "2B"]);
    expect(departementsDuCodePostal("97400")).toEqual(["974"]);
    expect(departementsDuCodePostal(null)).toBeNull();
    expect(departementsDuCodePostal("3300")).toBeNull();
  });

  it("texte recherché : l'adresse saisie, complétée du code postal et de la commune s'ils manquent", () => {
    expect(texteRecherche({ adresse: SAISIE, codePostal: "33000", commune: "BORDEAUX" })).toBe(SAISIE);
    expect(texteRecherche({ adresse: "  40  Rue Guynemer ", codePostal: "33000", commune: "Bordeaux" })).toBe(
      "40 Rue Guynemer 33000 Bordeaux",
    );
    expect(texteRecherche({ adresse: ", bis 4 rue X", codePostal: null, commune: null })).toBe("bis 4 rue X");
    expect(texteRecherche({ adresse: null, codePostal: "33000", commune: "Bordeaux" })).toBeNull();
    expect(texteRecherche({ adresse: "x".repeat(300), codePostal: null, commune: null })).toHaveLength(200);
  });

  it("même voie : mots distinctifs présents, accents, abréviations et types de voie ignorés", () => {
    expect(memeVoie("Rue de Bègles", "35 RUE DE BEGLES APPARTEMENT RDC N°1 33000 Bordeaux")).toBe(true);
    expect(memeVoie("Avenue Saint-Jean", "3 AV ST JEAN 33000 BORDEAUX")).toBe(true);
    expect(memeVoie("Rue Ducau", "39 Rue du Bocage 33000 BORDEAUX")).toBe(false);
    expect(memeVoie("Rue Goya", "5 Rue Ozone 33000 BORDEAUX")).toBe(false);
    expect(memeVoie("Rue", "5 Rue 33000")).toBe(false);
  });

  it("numéro saisi juste avant le nom de la voie", () => {
    expect(numeroAvantVoie("Résidence Influence 'Cascade' - Appt N°A42 25, Rue de la Faïencerie 33300 BORDEAUX", "Rue de la Faiencerie")).toBe("25");
    expect(numeroAvantVoie("48 B Rue Guynemer 33200 Bordeaux", "Rue Guynemer")).toBe("48");
    expect(numeroAvantVoie("2 TERRASSE DU 8 MAI 1945 33000 BORDEAUX", "Terrasse du 8 Mai 1945")).toBe("2");
    expect(numeroAvantVoie("4 rue Sainte-Catherine appartement 12", "Rue Sainte-Catherine")).toBe("4");
    expect(numeroAvantVoie("Rue de la Compagnie du Midi 33800 Bordeaux", "Rue de la Compagnie du Midi")).toBeUndefined();
    expect(numeroAvantVoie("Bâtiment C rue Judaïque", "Rue Judaïque")).toBeUndefined();
  });

  it("garde la position si le numéro et la rue sont ceux saisis, même avec un autre code postal", () => {
    expect(interpreter(GUYNEMER as never, SAISIE, "33000")).toEqual({
      geocodage: "adresse", score: 0.78, adresse: "40 Rue Guynemer 33200 Bordeaux", codePostal: "33200",
      codeInsee: "33063", commune: "Bordeaux", lat: 44.840099, lon: -0.61663,
    });
    // Complément d'adresse : score bas, mais numéro et rue vérifiés.
    const begles = adresseTrouvee({
      label: "35 Rue de Bègles 33800 Bordeaux", score: 0.5, postcode: "33800", citycode: "33063", city: "Bordeaux",
      lon: -0.56, lat: 44.82,
    });
    expect(interpreter(begles as never, "35 RUE DE BEGLES APPARTEMENT RDC N°1 33000 Bordeaux", "33000").geocodage).toBe("adresse");
    // Numéro après une résidence et un numéro d'appartement.
    const faiencerie = adresseTrouvee({
      label: "25 Rue de la Faiencerie 33300 Bordeaux", score: 0.46, postcode: "33300", citycode: "33063", city: "Bordeaux",
      lon: -0.56, lat: 44.86,
    });
    expect(
      interpreter(faiencerie as never, "Résidence Influence 'Cascade' - Appt N°A42 25, Rue de la Faïencerie 33300 BORDEAUX", "33300").geocodage,
    ).toBe("adresse");
    // Le numéro d'appartement ne passe pas pour le numéro de rue.
    const appart = adresseTrouvee({
      label: "12 Rue Sainte-Catherine 33000 Bordeaux", score: 0.6, postcode: "33000", citycode: "33063", city: "Bordeaux",
      lon: -0.57, lat: 44.84,
    });
    expect(interpreter(appart as never, "4 rue Sainte-Catherine appartement 12 33000 Bordeaux", "33000").geocodage).toBe("commune");
  });

  it("autre rue ou autre numéro : seulement la commune, si c'est celle saisie", () => {
    const ducau = adresseTrouvee({
      label: "39 Rue Ducau 33000 Bordeaux", score: 0.69, postcode: "33000", citycode: "33063", city: "Bordeaux",
      lon: -0.58, lat: 44.85,
    });
    expect(interpreter(ducau as never, "39 Rue du Bocage 33000 BORDEAUX", "33000")).toEqual({
      geocodage: "commune", score: 0.69, codeInsee: "33063", commune: "Bordeaux",
    });
    expect(interpreter(GUYNEMER as never, "42 Rue Guynemer 33000 BORDEAUX", "33000").geocodage).toBe("commune");
    // Rue retrouvée sans numéro (rue neuve) : la commune, et le code postal de la rue.
    const rue = adresseTrouvee({
      label: "Rue de la Compagnie du Midi 33800 Bordeaux", score: 0.5, postcode: "33800", citycode: "33063", city: "Bordeaux",
      lon: -0.55, lat: 44.82,
    });
    const rueSansNumero = { ...rue, properties: { ...rue.properties, type: "street", name: "Rue de la Compagnie du Midi", housenumber: undefined, street: undefined } };
    expect(interpreter(rueSansNumero as never, "Rue de la Compagnie du Midi, quartier Amédée Saint-Germain 33000 BORDEAUX", "33000")).toEqual({
      geocodage: "commune", score: 0.5, codeInsee: "33063", commune: "Bordeaux", codePostal: "33800",
    });
    const tropBas = adresseTrouvee({ ...GUYNEMER.properties, score: 0.3, lon: -0.6, lat: 44.8 });
    expect(interpreter(tropBas as never, SAISIE, "33000").geocodage).toBe("commune");
  });

  it("rien hors du département saisi, ni pour une commune qui n'est pas celle saisie", () => {
    const ailleurs = adresseTrouvee({ ...GUYNEMER.properties, citycode: "75115", postcode: "75015", city: "Paris", lon: 2.3, lat: 48.8 });
    expect(interpreter(ailleurs as never, SAISIE, "33000").geocodage).toBe("echec");
    const merignac = adresseTrouvee({
      label: "40 Rue Gambetta 33700 Mérignac", score: 0.45, postcode: "33700", citycode: "33281", city: "Mérignac",
      lon: -0.64, lat: 44.84,
    });
    expect(interpreter(merignac as never, SAISIE, "33000")).toEqual({ geocodage: "echec", score: 0.45 });
    expect(interpreter(undefined, SAISIE, "33000")).toEqual({ geocodage: "echec", score: null });
  });
});

describe("pendant la synchro", () => {
  it("retrouve l'adresse, corrige le code postal et calcule la distance à la zone", async () => {
    api.repli.dpe03existant = [nonLocalise()];
    api.geocodage[SAISIE] = GUYNEMER;

    const res = await sync();

    expect(res).toMatchObject({ statut: "ok", nouveaux: 1, localises: 1 });
    const [l] = await db.select().from(logements);
    expect(l).toMatchObject({
      adresse: "40 Rue Guynemer 33200 Bordeaux", codePostal: "33200", codeInsee: "33063", commune: "Bordeaux",
      lat: 44.840099, lon: -0.61663, geocodage: "adresse", geocodageScore: 0.78, localisation: "code_postal",
    });
    const [lien] = await db.select().from(logementZones);
    expect(lien.distanceKm).toBeCloseTo(3, 0);

    // Déjà cherché : pas de nouvelle demande.
    api.calls = [];
    await sync();
    expect(appelsGeocodeur()).toBe(0);
  });

  it("introuvable : noté en échec, pas redemandé", async () => {
    api.repli.dpe03existant = [nonLocalise()];
    const res = await sync();
    expect(res.localises).toBe(0);
    const [l] = await db.select().from(logements);
    expect(l).toMatchObject({ geocodage: "echec", lat: null, codeInsee: null, codePostal: "33000" });
    expect(l.geocodageLe).not.toBeNull();
    api.calls = [];
    await sync();
    expect(appelsGeocodeur()).toBe(0);
  });

  it("service indisponible : rien n'est noté, la synchro suivante réessaie", async () => {
    api.repli.dpe03existant = [nonLocalise()];
    api.geocodageEchoue = 503;
    const res = await sync();
    expect(res.statut).toBe("erreur");
    expect(res.erreurs.join()).toContain("Localisation des adresses");
    expect((await db.select().from(logements))[0].geocodageLe).toBeNull();

    api.geocodageEchoue = undefined;
    api.geocodage[SAISIE] = GUYNEMER;
    expect((await sync()).localises).toBe(1);
  });

  it("l'ADEME republie le DPE sans position : l'adresse est cherchée de nouveau", async () => {
    const d = nonLocalise();
    api.repli.dpe03existant = [d];
    await sync();
    expect((await db.select().from(logements))[0].geocodage).toBe("echec");

    api.updatedAt.dpe03existant = "2026-12-02T20:00:00Z";
    api.repli.dpe03existant = [{ ...d, date_derniere_modification_dpe: "2026-11-30" }];
    api.geocodage[SAISIE] = GUYNEMER;
    const res = await sync();
    expect(res).toMatchObject({ modifies: 1, localises: 1 });
    expect((await db.select().from(logements))[0]).toMatchObject({ geocodage: "adresse", codePostal: "33200" });
  });

  it("ne touche pas aux DPE que l'ADEME a localisés", async () => {
    api.rayon.dpe03existant = [dpe()];
    await sync();
    expect(appelsGeocodeur()).toBe(0);
    expect((await db.select().from(logements))[0].geocodage).toBeNull();
  });
});

describe("à l'ouverture de la fiche", () => {
  it("localise une fois, et renvoie la fiche à jour", async () => {
    api.repli.dpe03existant = [nonLocalise()];
    api.geocodageEchoue = 503; // la synchro n'a pas pu le faire
    await sync();
    api.geocodageEchoue = undefined;
    api.geocodage[SAISIE] = GUYNEMER;
    const [avant] = await db.select().from(logements);

    const l = await assurerPosition(db, avant, { fetcher: fakeFetch(api) });
    expect(l).toMatchObject({ lat: 44.840099, codeInsee: "33063", geocodage: "adresse" });
    const [enBase] = await db.select().from(logements).where(eq(logements.numeroDpe, avant.numeroDpe));
    expect(enBase.lat).toBe(44.840099);

    api.calls = [];
    expect(await assurerPosition(db, enBase, { fetcher: fakeFetch(api) })).toBe(enBase);
    expect(appelsGeocodeur()).toBe(0);
  });

  it("service indisponible : la fiche s'affiche quand même, sans rien noter", async () => {
    api.repli.dpe03existant = [nonLocalise()];
    api.geocodageEchoue = 503;
    await sync();
    const [avant] = await db.select().from(logements);
    const l = await assurerPosition(db, avant, { fetcher: fakeFetch(api) });
    expect(l).toBe(avant);
    expect((await db.select().from(logements))[0].geocodageLe).toBeNull();
  });
});
