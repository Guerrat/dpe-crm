ALTER TABLE "logements" ADD COLUMN "geocodage" text;--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "geocodage_score" double precision;--> statement-breakpoint
ALTER TABLE "logements" ADD COLUMN "geocodage_le" timestamp with time zone;