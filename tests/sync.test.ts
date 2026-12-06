import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createPgliteDb, type Db } from "@/db";
import { activites, jeuxState, logementZones, logements, reperes, syncRuns, users, zones } from "@/db/schema";
import { saveSettings, DEFAULT_SETTINGS } from "@/lib/settings";
import { normaliser, runSync } from "@/lib/sync";
import { resoudreVille, VilleAmbigue, type Fetcher } from "@/lib/ademe";
import { dpe, fakeFetch, fakeState, type FakeState } from "./fake-api";

const TODAY = new Date("2026-12-01T08:00:00Z");
let db: Db;
let api: FakeState;

async function addZone(nom = "Lyon", lon = 4.8351, lat = 45.758, rayonKm = 5) {
  const [z] = await db
    .insert(zones)
    .values({ nom, codeInsee: "69123", lon, lat, rayonKm, codesPostaux: ["69001", "69002"] })
    .returning();
  return z;
}

const sync = (extra = {}) =>
  runSync(db, { fetcher: fakeFetch(api), retryDelaysMs: [], today: TODAY, ...extra });

beforeEach(async () => {
  db = await createPgliteDb();
  api = fakeState();
  await saveSettings(db, { ...DEFAULT_SETTINGS, jeux: ["existant"] });
});

describe("normaliser", () => {
  it("complète le code postal brut à 5 chiffres et lit _geopoint en lat,lon", () => {
    const n = normaliser(
      dpe({ code_postal_ban: null, code_postal_brut: 1000, adresse_ban: null,
            adresse_complete_brut: "1 RUE X 01000 BOURG", _geopoint: "46.2,5.22" }),
      "existant", "rayon");
    expect(n.codePostal).toBe("01000");
    expect(n.adresse).toBe("1 RUE X 01000 BOURG");
    expect(n.lat).toBe(46.2);
    expect(n.lon).toBe(5.22);
  });
});

describe("runSync", () => {
  it("premier passage : insère les DPE du rayon et du repli, enregistre repères et version", async () => {
    const zone = await addZone();
    api.rayon.dpe03existant = [dpe({ _geo_distance: 1234 }), dpe({ date_reception_dpe: "2026-11-25" })];
    api.repli.dpe03existant = [dpe({ _geopoint: null, _geo_distance: undefined, code_postal_ban: null, code_postal_brut: 69002 })];

    const res = await sync();

    expect(res.statut).toBe("ok");
    expect(res.nouveaux).toBe(3);
    const rows = await db.select().from(logements);
    expect(rows).toHaveLength(3);
    expect(rows.filter((r) => r.localisation === "code_postal")).toHaveLength(1);
    const links = await db.select().from(logementZones);
    expect(links.map((l) => l.distanceKm).sort()).toEqual([0.4, 1.2, null].sort());
    const [rep] = await db.select().from(reperes).where(eq(reperes.zoneId, zone.id));
    expect(rep.repere).toBe("2026-11-25");
    const [state] = await db.select().from(jeuxState);
    expect(state.dataUpdatedAt).toBe(api.updatedAt.dpe03existant);
    // Premier passage : borne basse = J-14.
    expect(api.calls.some((c) => c.includes("date_reception_dpe_gte=2026-11-17"))).toBe(true);
  });

  it("version inchangée : ne réinterroge pas les lignes", async () => {
    await addZone();
    api.rayon.dpe03existant = [dpe()];
    await sync();
    api.calls = [];
    const res = await sync();
    expect(res.statut).toBe("rien");
    expect(api.calls.filter((c) => c.includes("/lines"))).toHaveLength(0);
  });

  it("nouvelle version : repart du repère − 1 jour, met à jour un DPE modifié sans toucher au suivi CRM", async () => {
    await addZone();
    const d = dpe({ etiquette_dpe: "F" });
    api.rayon.dpe03existant = [d];
    await sync();
    await db.update(logements).set({ statut: "contacte" }).where(eq(logements.numeroDpe, d.numero_dpe));

    api.updatedAt.dpe03existant = "2026-12-02T20:00:00Z";
    api.rayon.dpe03existant = [
      { ...d, etiquette_dpe: "E", date_derniere_modification_dpe: "2026-11-30" },
      dpe({ date_reception_dpe: "2026-12-01" }),
    ];
    api.calls = [];
    const res = await sync();

    expect(res).toMatchObject({ statut: "ok", nouveaux: 1, modifies: 1 });
    expect(api.calls.some((c) => c.includes("date_reception_dpe_gte=2026-11-23"))).toBe(true);
    const [row] = await db.select().from(logements).where(eq(logements.numeroDpe, d.numero_dpe));
    expect(row.etiquetteDpe).toBe("E");
    expect(row.statut).toBe("contacte");
  });

  it("zones qui se chevauchent : un seul logement, deux rattachements", async () => {
    await addZone("Lyon");
    await addZone("Villeurbanne", 4.88, 45.77, 3);
    api.rayon.dpe03existant = [dpe()];
    const res = await sync();
    expect(res.nouveaux).toBe(1);
    expect(await db.select().from(logements)).toHaveLength(1);
    expect(await db.select().from(logementZones)).toHaveLength(2);
  });

  it("DPE remplacé : l'ancien pointe vers le nouveau", async () => {
    await addZone();
    const ancien = dpe({ date_reception_dpe: "2026-11-20" });
    const nouveau = dpe({ numero_dpe_remplace: ancien.numero_dpe });
    api.rayon.dpe03existant = [ancien, nouveau];
    await sync();
    const [row] = await db.select().from(logements).where(eq(logements.numeroDpe, ancien.numero_dpe));
    expect(row.remplacePar).toBe(nouveau.numero_dpe);
  });

  describe("DPE remplacé : reprise du suivi", () => {
    type Suivi = Partial<typeof logements.$inferInsert>;
    const logement = async (numero: string) =>
      (await db.select().from(logements).where(eq(logements.numeroDpe, numero)))[0];
    const suivre = (numero: string, suivi: Suivi) =>
      db.update(logements).set(suivi).where(eq(logements.numeroDpe, numero));
    const reprises = async (numero: string) =>
      db.select().from(activites).where(and(eq(activites.numeroDpe, numero), eq(activites.type, "reprise")));
    let version = 0;
    /** Nouvelle version ADEME qui renvoie ces DPE (dans le rayon). */
    const publier = (...rows: ReturnType<typeof dpe>[]) => {
      api.updatedAt.dpe03existant = `2026-12-0${++version}T20:00:00Z`;
      api.rayon.dpe03existant = rows;
      return sync({ force: true });
    };

    /** L'ancien DPE est importé et suivi par l'équipe, puis l'ADEME publie le DPE refait. */
    async function refaire(suiviAncien: Suivi) {
      await addZone();
      const ancien = dpe({ date_reception_dpe: "2026-11-20" });
      const nouveau = dpe({ date_reception_dpe: "2026-11-30", numero_dpe_remplace: ancien.numero_dpe });
      await publier(ancien);
      if (Object.keys(suiviAncien).length) await suivre(ancien.numero_dpe, suiviAncien);
      await publier(nouveau);
      return { ancien: ancien.numero_dpe, nouveau, numero: nouveau.numero_dpe };
    }

    it("le nouveau DPE reprend statut, assignation et relance, avec une trace dans l'historique", async () => {
      const [u] = await db.insert(users).values({ email: "a@test.fr", nom: "Alice", passwordHash: "x" }).returning();
      const { ancien, numero } = await refaire({ statut: "rdv", assigneA: u.id, prochaineAction: "2026-12-10" });

      expect(await logement(numero)).toMatchObject({ statut: "rdv", assigneA: u.id, prochaineAction: "2026-12-10" });
      expect((await logement(ancien)).remplacePar).toBe(numero);
      const traces = await reprises(numero);
      expect(traces).toHaveLength(1);
      expect(traces[0].contenu).toContain(ancien);
      expect(traces[0].contenu).toContain("Rendez-vous");
      expect(traces[0].userId).toBeNull();
    });

    it("rien à reprendre si l'ancien DPE n'était pas suivi", async () => {
      const { numero } = await refaire({});
      expect((await logement(numero)).statut).toBe("nouveau");
      expect(await reprises(numero)).toHaveLength(0);
    });

    it("une fois repris, le suivi n'est plus écrasé par les synchros suivantes", async () => {
      const { nouveau, numero } = await refaire({ statut: "rdv" });
      await suivre(numero, { statut: "contacte", prochaineAction: "2026-12-20" });
      await publier(nouveau);
      expect(await logement(numero)).toMatchObject({ statut: "contacte", prochaineAction: "2026-12-20" });
      expect(await reprises(numero)).toHaveLength(1);
    });

    it("une opposition levée à la main sur le nouveau DPE n'est pas remise par la synchro", async () => {
      const { nouveau, numero } = await refaire({ statut: "opposition" });
      expect((await logement(numero)).statut).toBe("opposition");
      await suivre(numero, { statut: "a_contacter" }); // nouvel occupant, par exemple
      await publier(nouveau);
      expect((await logement(numero)).statut).toBe("a_contacter");
    });

    describe("l'ancien DPE arrive après le nouveau", () => {
      /** Le nouveau est importé seul ; l'ancien arrive ensuite, déjà relié, et l'équipe le suit. */
      async function arriveeTardive(suiviNouveau: Suivi, suiviAncien: Suivi) {
        await addZone();
        const ancien = dpe({ date_reception_dpe: "2026-11-30" });
        const nouveau = dpe({ date_reception_dpe: "2026-11-30", numero_dpe_remplace: ancien.numero_dpe });
        await publier(nouveau);
        if (Object.keys(suiviNouveau).length) await suivre(nouveau.numero_dpe, suiviNouveau);
        await publier(ancien);
        expect((await logement(ancien.numero_dpe)).remplacePar).toBe(nouveau.numero_dpe);
        await suivre(ancien.numero_dpe, suiviAncien);
        await publier(nouveau);
        return nouveau.numero_dpe;
      }

      it("l'opposition s'impose même au nouveau DPE déjà suivi", async () => {
        const numero = await arriveeTardive({ statut: "a_contacter" }, { statut: "opposition" });
        expect((await logement(numero)).statut).toBe("opposition");
        expect(await reprises(numero)).toHaveLength(1);
      });

      it("un autre statut ne remplace pas le suivi déjà commencé du nouveau DPE", async () => {
        const numero = await arriveeTardive({ statut: "contacte" }, { statut: "rdv" });
        expect((await logement(numero)).statut).toBe("contacte");
        expect(await reprises(numero)).toHaveLength(0);
      });
    });
  });

  it("suit la pagination `next`", async () => {
    await addZone();
    api.pageSize = 2;
    api.rayon.dpe03existant = [dpe(), dpe(), dpe(), dpe(), dpe()];
    const res = await sync();
    expect(res.nouveaux).toBe(5);
  });

  it("budget dépassé : statut partiel, la version du jeu n'est pas enregistrée", async () => {
    await addZone();
    api.rayon.dpe03existant = [dpe()];
    const res = await sync({ deadline: Date.now() - 1 });
    expect(res.statut).toBe("partiel");
    expect(await db.select().from(jeuxState)).toHaveLength(0);
  });

  it("erreur 400 de l'API : statut erreur et message enregistré", async () => {
    await addZone();
    api.failWith = 400;
    const res = await sync();
    expect(res.statut).toBe("erreur");
    const [run] = await db.select().from(syncRuns);
    expect(run.message).toContain("HTTP 400");
  });

  it("refuse une deuxième synchro simultanée (verrou)", async () => {
    await addZone();
    api.rayon.dpe03existant = [dpe()];
    const [a, b] = await Promise.all([sync(), sync()]);
    expect([a.statut, b.statut].sort()).toEqual(["ok", "verrouille"]);
  });
});

describe("resoudreVille", () => {
  const geo = (data: unknown): Fetcher =>
    (async () => new Response(JSON.stringify(data), { status: 200 })) as unknown as Fetcher;
  const commune = (nom: string, code: string, population: number) => ({
    nom, code, population, codesPostaux: ["00000"], departement: { code: code.slice(0, 2) },
    centre: { type: "Point", coordinates: [2.3, 48.9] },
  });

  it("prend la commune quand le nom est exact et la population dominante", async () => {
    const c = await resoudreVille("Lyon", undefined, {
      fetcher: geo([commune("Lyon", "69123", 520000), commune("Lyons-la-Forêt", "27377", 700)]),
    });
    expect(c.codeInsee).toBe("69123");
  });

  it("signale une ville ambiguë (Saint-Denis)", async () => {
    await expect(
      resoudreVille("Saint-Denis", undefined, {
        fetcher: geo([commune("Saint-Denis", "97411", 155634), commune("Saint-Denis", "93066", 149077)]),
      }),
    ).rejects.toBeInstanceOf(VilleAmbigue);
  });
});
