ALTER TABLE "activites" ADD COLUMN "nouveau_statut" text;--> statement-breakpoint
CREATE INDEX "idx_activites_date" ON "activites" USING btree ("created_at");--> statement-breakpoint
-- Historique : les changements de statut déjà enregistrés ne gardaient que le texte « Ancien → Nouveau ».
-- On en déduit la valeur du nouveau statut (libellés de src/lib/labels.ts au moment de la migration).
UPDATE "activites" SET "nouveau_statut" = CASE split_part("contenu", ' → ', 2)
  WHEN 'Nouveau' THEN 'nouveau'
  WHEN 'À contacter' THEN 'a_contacter'
  WHEN 'Contacté' THEN 'contacte'
  WHEN 'Intéressé' THEN 'interesse'
  WHEN 'Rendez-vous' THEN 'rdv'
  WHEN 'Estimation proposée' THEN 'estimation'
  WHEN 'Mandat signé' THEN 'mandat_signe'
  WHEN 'À surveiller' THEN 'a_surveiller'
  WHEN 'Pas intéressé' THEN 'pas_interesse'
  WHEN 'Mandat perdu' THEN 'mandat_perdu'
  WHEN 'Opposition' THEN 'opposition'
END
WHERE "type" = 'statut' AND "nouveau_statut" IS NULL;
