"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { activites, logements, users } from "@/db/schema";
import { requireAdmin, requireUser } from "@/lib/dal";
import { isStatut, STATUT_LABEL, TYPES_ACTIVITE } from "@/lib/labels";

export async function updateSuivi(numero: string, fd: FormData) {
  const user = await requireUser();
  const db = await getDb();
  const statut = String(fd.get("statut") ?? "");
  const assigneRaw = String(fd.get("assigneA") ?? "");
  const prochaine = String(fd.get("prochaineAction") ?? "");
  if (!isStatut(statut)) throw new Error("Statut inconnu");
  if (prochaine && !/^\d{4}-\d{2}-\d{2}$/.test(prochaine)) throw new Error("Date de relance invalide");

  const [row] = await db.select().from(logements).where(eq(logements.numeroDpe, numero));
  if (!row) throw new Error("DPE introuvable");

  let assigne: number | null = null;
  let assigneNom: string | null = null;
  if (/^\d+$/.test(assigneRaw)) {
    const [u] = await db
      .select({ id: users.id, nom: users.nom })
      .from(users)
      .where(and(eq(users.id, Number(assigneRaw)), eq(users.actif, true)));
    if (!u) throw new Error("Utilisateur inconnu");
    assigne = u.id;
    assigneNom = u.nom;
  }

  await db.transaction(async (tx) => {
    if (statut !== row.statut) {
      await tx.insert(activites).values({
        numeroDpe: numero,
        userId: user.id,
        type: "statut",
        contenu: `${STATUT_LABEL[row.statut] ?? row.statut} → ${STATUT_LABEL[statut]}`,
        nouveauStatut: statut,
      });
    }
    if (assigne !== row.assigneA) {
      await tx.insert(activites).values({
        numeroDpe: numero,
        userId: user.id,
        type: "assignation",
        contenu: assigneNom ? `Assigné à ${assigneNom}` : "Plus assigné",
      });
    }
    await tx
      .update(logements)
      .set({ statut, assigneA: assigne, prochaineAction: prochaine || null })
      .where(eq(logements.numeroDpe, numero));
  });
  revalidatePath(`/logements/${numero}`);
}

export async function addActivite(numero: string, fd: FormData) {
  const user = await requireUser();
  const type = String(fd.get("type") ?? "");
  const contenu = String(fd.get("contenu") ?? "").trim();
  if (!TYPES_ACTIVITE.some((t) => t.value === type) || !contenu) return;
  const db = await getDb();
  await db.insert(activites).values({ numeroDpe: numero, userId: user.id, type, contenu });
  revalidatePath(`/logements/${numero}`);
}

const NUMERO_DPE = /^[0-9A-Z]{13}$/;
const MAX_SUPPRESSION = 1000;

/**
 * Supprime définitivement des logements (réservé aux administrateurs).
 * Leur historique et leurs rattachements aux zones partent avec eux (cascade).
 * Un logement supprimé peut revenir si une synchro le récupère à nouveau.
 */
export async function deleteLogements(fd: FormData) {
  await requireAdmin();
  const numeros = [...new Set(fd.getAll("numero").map(String))].filter((n) => NUMERO_DPE.test(n));
  if (numeros.length === 0) return;
  if (numeros.length > MAX_SUPPRESSION) throw new Error(`Au plus ${MAX_SUPPRESSION} logements à la fois.`);

  const db = await getDb();
  await db.delete(logements).where(inArray(logements.numeroDpe, numeros));
  revalidatePath("/logements");
}
