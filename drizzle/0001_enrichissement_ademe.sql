ALTER TABLE "logements" ADD COLUMN "methode_dpe" text;--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "dpe_immeuble" text;--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "cout_annuel_eur" double precision;--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "energie_chauffage" text;--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "installation_chauffage" text;--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "isolation_enveloppe" text;--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "isolation_murs" text;--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "isolation_menuiseries" text;--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "isolation_plancher_bas" text;--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "isolation_toiture" text;--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "champs_ademe" integer DEFAULT 1 NOT NULL;