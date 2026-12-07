import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  nom: text("nom").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["admin", "membre"] }).notNull().default("membre"),
  actif: boolean("actif").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Une zone = une ville + un rayon. Les DPE trouvés y sont rattachés. */
export const zones = pgTable("zones", {
  id: serial("id").primaryKey(),
  nom: text("nom").notNull(),
  codeInsee: text("code_insee").notNull(),
  departement: text("departement"),
  lon: doublePrecision("lon").notNull(),
  lat: doublePrecision("lat").notNull(),
  rayonKm: doublePrecision("rayon_km").notNull(),
  codesPostaux: jsonb("codes_postaux").$type<string[]>().notNull().default([]),
  actif: boolean("actif").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Paramètres de synchro (une seule ligne, clé "config"). */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});

/** Dernière version vue (dataUpdatedAt) de chaque jeu ADEME. */
export const jeuxState = pgTable("jeux_state", {
  jeu: text("jeu").primaryKey(),
  dataUpdatedAt: text("data_updated_at"),
});

/** Repère par jeu et par zone : plus grande date_reception_dpe vue. */
export const reperes = pgTable(
  "reperes",
  {
    jeu: text("jeu").notNull(),
    zoneId: integer("zone_id")
      .notNull()
      .references(() => zones.id, { onDelete: "cascade" }),
    repere: date("repere", { mode: "string" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.jeu, t.zoneId] })],
);

/** Verrou applicatif : évite deux synchros simultanées (cron + bouton). */
export const verrous = pgTable("verrous", {
  nom: text("nom").primaryKey(),
  jusquA: timestamp("jusqu_a", { withTimezone: true }).notNull(),
});

export const syncRuns = pgTable("sync_runs", {
  id: serial("id").primaryKey(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  origine: text("origine").notNull().default("manuel"), // cron, manuel, cli
  statut: text("statut").notNull().default("en_cours"), // en_cours, ok, partiel, erreur, rien
  nouveaux: integer("nouveaux").notNull().default(0),
  modifies: integer("modifies").notNull().default(0),
  message: text("message"),
});

export const logements = pgTable(
  "logements",
  {
    numeroDpe: text("numero_dpe").primaryKey(),
    jeu: text("jeu").notNull(), // existant | neuf
    dateEtablissement: date("date_etablissement", { mode: "string" }),
    dateReception: date("date_reception", { mode: "string" }),
    dateModification: date("date_modification", { mode: "string" }),
    dateFinValidite: date("date_fin_validite", { mode: "string" }),
    remplace: text("remplace"),
    remplacePar: text("remplace_par"),
    type: text("type"),
    typologie: text("typologie"),
    surfaceM2: doublePrecision("surface_m2"),
    anneeConstruction: integer("annee_construction"),
    periodeConstruction: text("periode_construction"),
    etiquetteDpe: text("etiquette_dpe"),
    etiquetteGes: text("etiquette_ges"),
    consoKwhepM2An: doublePrecision("conso_kwhep_m2_an"),
    gesKgco2M2An: doublePrecision("ges_kgco2_m2_an"),
    adresse: text("adresse"),
    numeroVoie: text("numero_voie"),
    rue: text("rue"),
    codePostal: text("code_postal"),
    commune: text("commune"),
    codeInsee: text("code_insee"),
    complement: text("complement"),
    etage: integer("etage"),
    residence: text("residence"),
    idBan: text("id_ban"),
    scoreBan: doublePrecision("score_ban"),
    idRnb: text("id_rnb"),
    immatriculationCopro: text("immatriculation_copro"),
    lat: doublePrecision("lat"),
    lon: doublePrecision("lon"),
    localisation: text("localisation"), // rayon | code_postal
    // Enrichissement ADEME (lot 2)
    methodeDpe: text("methode_dpe"), // methode_application_dpe, telle que publiée
    dpeImmeuble: text("dpe_immeuble"), // numero_dpe_immeuble_associe
    coutAnnuelEur: doublePrecision("cout_annuel_eur"), // cout_total_5_usages, estimation conventionnelle
    energieChauffage: text("energie_chauffage"),
    installationChauffage: text("installation_chauffage"), // individuel | collectif | mixte
    isolationEnveloppe: text("isolation_enveloppe"),
    isolationMurs: text("isolation_murs"),
    isolationMenuiseries: text("isolation_menuiseries"),
    isolationPlancherBas: text("isolation_plancher_bas"),
    isolationToiture: text("isolation_toiture"),
    /**
     * Version des champs ADEME lus pour ce DPE : 1 = avant le lot 2, 2 = avec l'enrichissement.
     * Le rattrapage relit les DPE dont la version est inférieure à CHAMPS_ADEME_VERSION.
     */
    champsAdeme: integer("champs_ademe").notNull().default(1),
    // Cadastre (lot 5) : parcelle sous les coordonnées du DPE, lue à l'ouverture de la fiche.
    parcelle: text("parcelle"), // identifiant cadastral (IDU), ex. 69382000AB0062
    surfaceParcelleM2: integer("surface_parcelle_m2"), // contenance cadastrale
    /** Date de la recherche de parcelle ; NULL = pas encore cherchée (une parcelle introuvable reste NULL). */
    cadastreLuLe: timestamp("cadastre_lu_le", { withTimezone: true }),
    /**
     * Adresse que l'ADEME n'a pas su localiser, retrouvée par l'app (Géoplateforme de l'IGN).
     * `geocodage` : adresse (position au numéro) | commune (commune seule) | echec.
     * `geocodage_le` NULL = pas encore cherchée. Remis à NULL quand l'ADEME republie le DPE.
     */
    geocodage: text("geocodage"),
    geocodageScore: doublePrecision("geocodage_score"),
    geocodageLe: timestamp("geocodage_le", { withTimezone: true }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    // Suivi CRM
    statut: text("statut").notNull().default("nouveau"),
    assigneA: integer("assigne_a").references(() => users.id, { onDelete: "set null" }),
    prochaineAction: date("prochaine_action", { mode: "string" }),
  },
  (t) => [
    index("idx_logements_reception").on(t.dateReception),
    index("idx_logements_statut").on(t.statut),
    index("idx_logements_relance").on(t.prochaineAction),
  ],
);

export const logementZones = pgTable(
  "logement_zones",
  {
    numeroDpe: text("numero_dpe")
      .notNull()
      .references(() => logements.numeroDpe, { onDelete: "cascade" }),
    zoneId: integer("zone_id")
      .notNull()
      .references(() => zones.id, { onDelete: "cascade" }),
    distanceKm: doublePrecision("distance_km"),
  },
  (t) => [primaryKey({ columns: [t.numeroDpe, t.zoneId] }), index("idx_logement_zones_zone").on(t.zoneId)],
);

export const activites = pgTable(
  "activites",
  {
    id: serial("id").primaryKey(),
    numeroDpe: text("numero_dpe")
      .notNull()
      .references(() => logements.numeroDpe, { onDelete: "cascade" }),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    type: text("type").notNull(), // note, appel, courrier, visite, email, statut, assignation
    contenu: text("contenu").notNull(),
    /** Pour un changement de statut (type « statut ») : la valeur du nouveau statut. Sert au tableau de bord. */
    nouveauStatut: text("nouveau_statut"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_activites_dpe").on(t.numeroDpe), index("idx_activites_date").on(t.createdAt)],
);

/**
 * Ventes immobilières (DVF, DGFiP) d'une commune, chargées à la demande depuis geo-dvf (data.gouv.fr).
 * On ne garde que les ventes d'un seul logement (maison ou appartement, avec ou sans dépendances) :
 * le prix d'une vente groupée ne dit rien du prix d'un logement.
 */
export const dvfVentes = pgTable(
  "dvf_ventes",
  {
    idMutation: text("id_mutation").primaryKey(),
    codeCommune: text("code_commune").notNull(),
    dateMutation: date("date_mutation", { mode: "string" }).notNull(),
    typeLocal: text("type_local").notNull(), // maison | appartement
    prix: doublePrecision("prix").notNull(),
    surfaceBati: doublePrecision("surface_bati").notNull(),
    pieces: integer("pieces"),
    surfaceTerrain: doublePrecision("surface_terrain"),
    idParcelle: text("id_parcelle"),
    adresse: text("adresse"),
    lat: doublePrecision("lat"),
    lon: doublePrecision("lon"),
  },
  (t) => [
    index("idx_dvf_commune").on(t.codeCommune, t.typeLocal),
    index("idx_dvf_parcelle").on(t.idParcelle),
    index("idx_dvf_lat").on(t.lat),
  ],
);

/** Communes dont les ventes DVF sont en base, et quand elles ont été chargées. */
export const dvfCommunes = pgTable("dvf_communes", {
  codeCommune: text("code_commune").primaryKey(),
  chargeLe: timestamp("charge_le", { withTimezone: true }).notNull().defaultNow(),
  ventes: integer("ventes").notNull().default(0),
  /** Date de la vente la plus récente du fichier (les données DVF ont plusieurs mois de retard). */
  derniereVente: date("derniere_vente", { mode: "string" }),
});

/**
 * Acquéreurs du portefeuille et leur recherche (lot 6). Données personnelles de clients :
 * le strict nécessaire à la recherche, à supprimer quand elle est terminée.
 */
export const acquereurs = pgTable(
  "acquereurs",
  {
    id: serial("id").primaryKey(),
    nom: text("nom").notNull(),
    telephone: text("telephone"),
    email: text("email"),
    notes: text("notes"),
    /** maison, appartement ; vide = les deux. */
    types: jsonb("types").$type<string[]>().notNull().default([]),
    surfaceMin: integer("surface_min"),
    surfaceMax: integer("surface_max"),
    piecesMin: integer("pieces_min"),
    /** Surface de parcelle minimale (maisons). */
    terrainMin: integer("terrain_min"),
    budgetMax: integer("budget_max"),
    /** Secteur : zones et codes postaux ; les deux vides = partout. */
    zoneIds: jsonb("zone_ids").$type<number[]>().notNull().default([]),
    codesPostaux: jsonb("codes_postaux").$type<string[]>().notNull().default([]),
    /** Étiquettes DPE acceptées ; vide = toutes. */
    etiquettes: jsonb("etiquettes").$type<string[]>().notNull().default([]),
    actif: boolean("actif").notNull().default(true),
    conseillerId: integer("conseiller_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_acquereurs_actif").on(t.actif)],
);

export type User = typeof users.$inferSelect;
export type Zone = typeof zones.$inferSelect;
export type Logement = typeof logements.$inferSelect;
export type NewLogement = typeof logements.$inferInsert;
export type VenteDvf = typeof dvfVentes.$inferSelect;
export type Acquereur = typeof acquereurs.$inferSelect;
