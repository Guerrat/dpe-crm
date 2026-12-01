CREATE TABLE "activites" (
	"id" serial PRIMARY KEY NOT NULL,
	"numero_dpe" text NOT NULL,
	"user_id" integer,
	"type" text NOT NULL,
	"contenu" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jeux_state" (
	"jeu" text PRIMARY KEY NOT NULL,
	"data_updated_at" text
);
--> statement-breakpoint
CREATE TABLE "logement_zones" (
	"numero_dpe" text NOT NULL,
	"zone_id" integer NOT NULL,
	"distance_km" double precision,
	CONSTRAINT "logement_zones_numero_dpe_zone_id_pk" PRIMARY KEY("numero_dpe","zone_id")
);
--> statement-breakpoint
CREATE TABLE "logements" (
	"numero_dpe" text PRIMARY KEY NOT NULL,
	"jeu" text NOT NULL,
	"date_etablissement" date,
	"date_reception" date,
	"date_modification" date,
	"date_fin_validite" date,
	"remplace" text,
	"remplace_par" text,
	"type" text,
	"typologie" text,
	"surface_m2" double precision,
	"annee_construction" integer,
	"periode_construction" text,
	"etiquette_dpe" text,
	"etiquette_ges" text,
	"conso_kwhep_m2_an" double precision,
	"ges_kgco2_m2_an" double precision,
	"adresse" text,
	"numero_voie" text,
	"rue" text,
	"code_postal" text,
	"commune" text,
	"code_insee" text,
	"complement" text,
	"etage" integer,
	"residence" text,
	"id_ban" text,
	"score_ban" double precision,
	"id_rnb" text,
	"immatriculation_copro" text,
	"lat" double precision,
	"lon" double precision,
	"localisation" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"statut" text DEFAULT 'nouveau' NOT NULL,
	"assigne_a" integer,
	"prochaine_action" date
);
--> statement-breakpoint
CREATE TABLE "reperes" (
	"jeu" text NOT NULL,
	"zone_id" integer NOT NULL,
	"repere" date NOT NULL,
	CONSTRAINT "reperes_jeu_zone_id_pk" PRIMARY KEY("jeu","zone_id")
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"origine" text DEFAULT 'manuel' NOT NULL,
	"statut" text DEFAULT 'en_cours' NOT NULL,
	"nouveaux" integer DEFAULT 0 NOT NULL,
	"modifies" integer DEFAULT 0 NOT NULL,
	"message" text
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"nom" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" text DEFAULT 'membre' NOT NULL,
	"actif" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verrous" (
	"nom" text PRIMARY KEY NOT NULL,
	"jusqu_a" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "zones" (
	"id" serial PRIMARY KEY NOT NULL,
	"nom" text NOT NULL,
	"code_insee" text NOT NULL,
	"departement" text,
	"lon" double precision NOT NULL,
	"lat" double precision NOT NULL,
	"rayon_km" double precision NOT NULL,
	"codes_postaux" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"actif" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activites" ADD CONSTRAINT "activites_numero_dpe_logements_numero_dpe_fk" FOREIGN KEY ("numero_dpe") REFERENCES "public"."logements"("numero_dpe") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activites" ADD CONSTRAINT "activites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "logement_zones" ADD CONSTRAINT "logement_zones_numero_dpe_logements_numero_dpe_fk" FOREIGN KEY ("numero_dpe") REFERENCES "public"."logements"("numero_dpe") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "logement_zones" ADD CONSTRAINT "logement_zones_zone_id_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "logements" ADD CONSTRAINT "logements_assigne_a_users_id_fk" FOREIGN KEY ("assigne_a") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reperes" ADD CONSTRAINT "reperes_zone_id_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_activites_dpe" ON "activites" USING btree ("numero_dpe");--> statement-breakpoint
CREATE INDEX "idx_logement_zones_zone" ON "logement_zones" USING btree ("zone_id");--> statement-breakpoint
CREATE INDEX "idx_logements_reception" ON "logements" USING btree ("date_reception");--> statement-breakpoint
CREATE INDEX "idx_logements_statut" ON "logements" USING btree ("statut");--> statement-breakpoint
CREATE INDEX "idx_logements_relance" ON "logements" USING btree ("prochaine_action");