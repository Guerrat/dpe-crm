import { beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createPgliteDb, type Db } from "@/db";
import { activites, logementZones, logements, users, zones } from "@/db/schema";
import { lundiDe, tableauDeBord } from "@/lib/tableau-de-bord";

const AUJ = "2026-12-07"; // un lundi
let db: Db;
let alice: number;
let bruno: number;
let lyon: number;
let paris: number;

const base = { jeu: "existant", methodeDpe: "dpe appartement individuel", codePostal: "69001" };
/** Activité datée à midi, heure de Paris. */
const le = (d: string) => new Date(`${d}T12:00:00+01:00`);

beforeEach(async () => {
  db = await createPgliteDb();
  [{ id: alice }, { id: bruno }] = await db
    .insert(users)
    .values([
      { email: "a@x.fr", nom: "Alice", passwordHash: "x" },
      { email: "b@x.fr", nom: "Bruno", passwordHash: "x" },
    ])
    .returning({ id: users.id });
  await db.insert(users).values({ email: "c@x.fr", nom: "Chloé", passwordHash: "x", actif: false });
  [{ id: lyon }, { id: paris }] = await db
    .insert(zones)
    .values([
      { nom: "Lyon", codeInsee: "69123", lon: 4.83, lat: 45.76, rayonKm: 3 },
      { nom: "Paris", codeInsee: "75056", lon: 2.35, lat: 48.85, rayonKm: 2 },
    ])
    .returning({ id: zones.id });

  await db.insert(logements).values([
    // Prioritaire (récent, visité, G), pas encore contacté, assigné à Alice, relance échue.
    { ...base, numeroDpe: "L1", dateEtablissement: "2026-12-01", dateReception: "2026-12-02", etiquetteDpe: "G", assigneA: alice, prochaineAction: "2026-12-07" },
    // Rendez-vous chez Alice, reçu il y a 3 semaines.
    { ...base, numeroDpe: "L2", dateEtablissement: "2026-11-14", dateReception: "2026-11-16", etiquetteDpe: "D", statut: "rdv", assigneA: alice },
    // Mandat signé par Bruno.
    { ...base, numeroDpe: "L3", dateEtablissement: "2026-10-01", dateReception: "2026-10-02", etiquetteDpe: "E", statut: "mandat_signe", assigneA: bruno },
    // Ancien DPE remplacé : hors périmètre partout.
    { ...base, numeroDpe: "L4", dateReception: "2026-12-03", etiquetteDpe: "G", remplacePar: "L1", assigneA: alice },
    // Paris, non assigné, reçu il y a longtemps.
    { ...base, numeroDpe: "P1", codePostal: "75011", dateEtablissement: "2025-01-10", dateReception: "2025-01-10", etiquetteDpe: "C" },
  ]);
  await db.insert(logementZones).values([
    { numeroDpe: "L1", zoneId: lyon },
    { numeroDpe: "L2", zoneId: lyon },
    { numeroDpe: "L3", zoneId: lyon },
    { numeroDpe: "L4", zoneId: lyon },
    { numeroDpe: "P1", zoneId: paris },
  ]);
  await db.insert(activites).values([
    { numeroDpe: "L1", userId: alice, type: "appel", contenu: "Répondeur", createdAt: le("2026-12-05") },
    { numeroDpe: "L2", userId: alice, type: "note", contenu: "…", createdAt: le("2026-11-20") },
    { numeroDpe: "L2", userId: alice, type: "statut", contenu: "Contacté → Rendez-vous", nouveauStatut: "rdv", createdAt: le("2026-11-25") },
    { numeroDpe: "L3", userId: bruno, type: "statut", contenu: "Rendez-vous → Estimation proposée", nouveauStatut: "estimation", createdAt: le("2026-09-01") },
    { numeroDpe: "L3", userId: bruno, type: "statut", contenu: "Estimation proposée → Mandat signé", nouveauStatut: "mandat_signe", createdAt: le("2026-12-04") },
    // Ne compte pas comme une action : c'est une assignation.
    { numeroDpe: "L3", userId: bruno, type: "assignation", contenu: "Assigné à Bruno", createdAt: le("2026-12-04") },
    // Sur un DPE remplacé depuis (le propriétaire a refait son DPE) : le mandat reste compté.
    { numeroDpe: "L4", userId: alice, type: "statut", contenu: "Nouveau → Mandat signé", nouveauStatut: "mandat_signe", createdAt: le("2026-12-06") },
  ]);
});

describe("tableauDeBord", () => {
  it("indicateurs sur 30 jours, toutes zones", async () => {
    const t = await tableauDeBord(db, { aujourdHui: AUJ, jours: 30, zoneId: null });
    expect(t.debut).toBe("2026-11-08");
    expect(t.kpis).toEqual({
      recus: 2, // L1, L2 (L4 est remplacé, L3 et P1 trop anciens)
      prioritaires: 2, // L1, et L2 (30 récent + 15 visite + 20 rendez-vous = 65)
      prioritairesNonContactes: 1, // L1 seulement : L2 est déjà en rendez-vous
      aRelancer: 1, // L1 (relance aujourd'hui)
      mandats: 2, // L3, et L4 même si son DPE a été refait depuis
      nonAssignes: 1, // P1
    });
  });

  it("statuts : où en sont les logements, et passages sur la période", async () => {
    const t = await tableauDeBord(db, { aujourdHui: AUJ, jours: 30, zoneId: null });
    const s = Object.fromEntries(t.statuts.map((x) => [x.statut, x]));
    expect(s.nouveau).toEqual({ statut: "nouveau", actuel: 2, periode: 0 });
    expect(s.rdv).toMatchObject({ actuel: 1, periode: 1 });
    expect(s.estimation).toMatchObject({ actuel: 0, periode: 0 }); // passage en septembre, hors période
    expect(s.mandat_signe).toMatchObject({ actuel: 1, periode: 2 }); // L4 remplacé : passage compté, pas l'état actuel
    expect(t.statuts).toHaveLength(11);
  });

  it("par membre actif : portefeuille, actions et résultats de la période", async () => {
    const t = await tableauDeBord(db, { aujourdHui: AUJ, jours: 30, zoneId: null });
    expect(t.membres).toEqual([
      { id: alice, nom: "Alice", assignes: 2, actions: 2, rdv: 1, estimations: 0, mandats: 1, aRelancer: 1 },
      // Le mandat signé sort du portefeuille « à prospecter ».
      { id: bruno, nom: "Bruno", assignes: 0, actions: 0, rdv: 0, estimations: 0, mandats: 1, aRelancer: 0 },
    ]);
  });

  it("la période change les compteurs d'activité, pas l'état actuel", async () => {
    const t = await tableauDeBord(db, { aujourdHui: AUJ, jours: 7, zoneId: null });
    expect(t.debut).toBe("2026-12-01");
    const alice7 = t.membres.find((m) => m.nom === "Alice")!;
    expect(alice7).toMatchObject({ actions: 1, rdv: 0, assignes: 2 });
    const t365 = await tableauDeBord(db, { aujourdHui: AUJ, jours: 365, zoneId: null });
    expect(t365.membres.find((m) => m.nom === "Bruno")).toMatchObject({ estimations: 1, mandats: 1 });
  });

  it("filtre par zone", async () => {
    const t = await tableauDeBord(db, { aujourdHui: AUJ, jours: 365, zoneId: paris });
    expect(t.kpis).toMatchObject({ recus: 0, prioritaires: 0, mandats: 0, nonAssignes: 1 });
    expect(t.membres.every((m) => m.assignes === 0 && m.actions === 0)).toBe(true);
    expect(t.zones).toEqual([]);
  });

  it("par zone : logements, prioritaires, en cours et mandats", async () => {
    const t = await tableauDeBord(db, { aujourdHui: AUJ, jours: 30, zoneId: null });
    expect(t.zones).toEqual([
      { id: lyon, nom: "Lyon", logements: 3, prioritaires: 2, enCours: 1, mandats: 1 },
      { id: paris, nom: "Paris", logements: 1, prioritaires: 0, enCours: 0, mandats: 0 },
    ]);
  });

  it("DPE reçus par semaine : 12 semaines du lundi, vides comprises", async () => {
    const t = await tableauDeBord(db, { aujourdHui: AUJ, jours: 30, zoneId: null });
    expect(t.semaines).toHaveLength(12);
    expect(t.semaines[0].lundi).toBe("2026-09-21");
    expect(t.semaines.at(-1)).toEqual({ lundi: "2026-12-07", recus: 0, prioritaires: 0 });
    expect(t.semaines.find((s) => s.lundi === "2026-11-30")).toEqual({ lundi: "2026-11-30", recus: 1, prioritaires: 1 });
    expect(t.semaines.find((s) => s.lundi === "2026-11-16")).toMatchObject({ recus: 1 });
    expect(t.semaines.reduce((n, s) => n + s.recus, 0)).toBe(3); // L1, L2, L3
  });

  it("lundiDe", () => {
    expect(lundiDe("2026-12-07")).toBe("2026-12-07");
    expect(lundiDe("2026-12-13")).toBe("2026-12-07");
    expect(lundiDe("2026-12-06")).toBe("2026-11-30");
  });
});

describe("migration 0002 : statut des activités déjà enregistrées", () => {
  it("déduit le nouveau statut du texte « Ancien → Nouveau »", async () => {
    db = await createPgliteDb();
    await db.insert(logements).values({ numeroDpe: "X", jeu: "existant" });
    await db.insert(activites).values([
      { numeroDpe: "X", type: "statut", contenu: "Nouveau → À contacter" },
      { numeroDpe: "X", type: "statut", contenu: "Rendez-vous → Estimation proposée" },
      { numeroDpe: "X", type: "note", contenu: "A → B" },
    ]);
    // On rejoue l'UPDATE de la migration sur ces lignes.
    const { readFileSync, readdirSync } = await import("node:fs");
    const fichier = readdirSync("drizzle").find((f) => f.startsWith("0002_"))!;
    const update = readFileSync(`drizzle/${fichier}`, "utf8").split("--> statement-breakpoint").at(-1)!;
    await db.execute(sql.raw(update));
    const rows = await db.select({ type: activites.type, n: activites.nouveauStatut }).from(activites).orderBy(activites.id);
    expect(rows).toEqual([
      { type: "statut", n: "a_contacter" },
      { type: "statut", n: "estimation" },
      { type: "note", n: null },
    ]);
  });
});
