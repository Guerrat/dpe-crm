CREATE TABLE "acquereurs" (
	"id" serial PRIMARY KEY NOT NULL,
	"nom" text NOT NULL,
	"telephone" text,
	"email" text,
	"notes" text,
	"types" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"surface_min" integer,
	"surface_max" integer,
	"pieces_min" integer,
	"terrain_min" integer,
	"budget_max" integer,
	"zone_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"codes_postaux" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"etiquettes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"actif" boolean DEFAULT true NOT NULL,
	"conseiller_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "acquereurs" ADD CONSTRAINT "acquereurs_conseiller_id_users_id_fk" FOREIGN KEY ("conseiller_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_acquereurs_actif" ON "acquereurs" USING btree ("actif");