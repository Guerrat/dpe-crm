CREATE TABLE "dvf_communes" (
	"code_commune" text PRIMARY KEY NOT NULL,
	"charge_le" timestamp with time zone DEFAULT now() NOT NULL,
	"ventes" integer DEFAULT 0 NOT NULL,
	"derniere_vente" date
);
--> statement-breakpoint
CREATE TABLE "dvf_ventes" (
	"id_mutation" text PRIMARY KEY NOT NULL,
	"code_commune" text NOT NULL,
	"date_mutation" date NOT NULL,
	"type_local" text NOT NULL,
	"prix" double precision NOT NULL,
	"surface_bati" double precision NOT NULL,
	"pieces" integer,
	"surface_terrain" double precision,
	"id_parcelle" text,
	"adresse" text,
	"lat" double precision,
	"lon" double precision
);
--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "parcelle" text;--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "surface_parcelle_m2" integer;--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "cadastre_lu_le" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "idx_dvf_commune" ON "dvf_ventes" USING btree ("code_commune","type_local");--> statement-breakpoint
CREATE INDEX "idx_dvf_parcelle" ON "dvf_ventes" USING btree ("id_parcelle");--> statement-breakpoint
CREATE INDEX "idx_dvf_lat" ON "dvf_ventes" USING btree ("lat");