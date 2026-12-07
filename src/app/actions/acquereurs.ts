"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, not } from "drizzle-orm";
import { getDb } from "@/db";
import { acquereurs, users, zones } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { lireAcquereur } from "@/lib/acquereurs";

export type AcquereurFormState =
  | {
      erreur?: string;
      ok?: boolean;
      /** Valeurs saisies, réaffichées en cas d'erreur (React vide le formulaire après l'action). */
      valeurs?: Record<string, string | string[]>;
    }
  | undefined;

function valeursSaisies(fd: FormData): Record<string, string | string[]> {
  const v: Record<string, string | string[]> = {};
  for (const cle of new Set(fd.keys())) {
    if (cle.startsWith("$")) continue; // champs internes de React
    const tout = fd.getAll(cle).map(String);
    v[cle] = ["types", "etiquettes", "zoneIds"].includes(cle) ? tout : tout[0];
  }
  return v;
}

/** Crée (id null) ou modifie un acquéreur. Tous les membres peuvent le faire. */
export async function saveAcquereur(id: number | null, _: AcquereurFormState, fd: FormData): Promise<AcquereurFormState> {
  await requireUser();
  const lu = lireAcquereur(fd);
  if ("erreur" in lu) return { erreur: lu.erreur, valeurs: valeursSaisies(fd) };
  const d = lu.donnees;
  const db = await getDb();

  // Conseiller et zones : seulement des valeurs existantes.
  if (d.conseillerId !== null) {
    const [u] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, d.conseillerId), eq(users.actif, true)));
    if (!u) d.conseillerId = null;
  }
  if (d.zoneIds.length) {
    const connues = await db.select({ id: zones.id }).from(zones).where(inArray(zones.id, d.zoneIds));
    d.zoneIds = d.zoneIds.filter((z) => connues.some((c) => c.id === z));
  }

  if (id === null) {
    const [cree] = await db.insert(acquereurs).values(d).returning({ id: acquereurs.id });
    revalidatePath("/acquereurs");
    redirect(`/acquereurs/${cree.id}`);
  }
  await db.update(acquereurs).set({ ...d, updatedAt: new Date() }).where(eq(acquereurs.id, id));
  revalidatePath("/acquereurs");
  revalidatePath(`/acquereurs/${id}`);
  return { ok: true };
}

/** Archive ou réactive : un acquéreur archivé n'est plus proposé sur les fiches logement. */
export async function basculerArchive(id: number) {
  await requireUser();
  const db = await getDb();
  await db.update(acquereurs).set({ actif: not(acquereurs.actif), updatedAt: new Date() }).where(eq(acquereurs.id, id));
  revalidatePath("/acquereurs");
  revalidatePath(`/acquereurs/${id}`);
}

/** Suppression définitive (RGPD : quand la recherche est terminée). */
export async function supprimerAcquereur(id: number) {
  await requireUser();
  const db = await getDb();
  await db.delete(acquereurs).where(eq(acquereurs.id, id));
  revalidatePath("/acquereurs");
  redirect("/acquereurs");
}
