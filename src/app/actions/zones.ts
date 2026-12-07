"use server";

import { revalidatePath } from "next/cache";
import { eq, not } from "drizzle-orm";
import { getDb } from "@/db";
import { zones } from "@/db/schema";
import { requireAdmin } from "@/lib/dal";
import { retirerZoneDesAcquereurs } from "@/lib/acquereurs";
import { ApiError, resoudreVille, TransientError, VilleAmbigue, VilleInconnue } from "@/lib/ademe";

export type ZoneFormState =
  | {
      error?: string;
      candidats?: { nom: string; codeInsee: string; departement: string; population: number | null }[];
      ok?: boolean;
      /** Valeurs saisies, réaffichées en cas d'erreur (React vide le formulaire après l'action). */
      values?: { nom: string; rayonKm: string };
    }
  | undefined;

export async function addZone(_: ZoneFormState, fd: FormData): Promise<ZoneFormState> {
  await requireAdmin();
  const nom = String(fd.get("nom") ?? "").trim();
  const codeInsee = String(fd.get("codeInsee") ?? "").trim();
  const rayonRaw = String(fd.get("rayonKm") ?? "");
  const values = { nom, rayonKm: rayonRaw };
  const rayonKm = Number(rayonRaw.replace(",", "."));
  if (!Number.isFinite(rayonKm) || rayonKm < 0.1 || rayonKm > 100) {
    return { error: "Le rayon doit être compris entre 0,1 et 100 km.", values };
  }
  if (!nom && !codeInsee) return { error: "Indiquez une ville.", values };

  try {
    const c = await resoudreVille(nom, codeInsee || undefined, { retryDelaysMs: [1_000] });
    const db = await getDb();
    await db.insert(zones).values({
      nom: c.nom,
      codeInsee: c.codeInsee,
      departement: c.departement,
      lon: c.lon,
      lat: c.lat,
      rayonKm,
      codesPostaux: c.codesPostaux,
    });
  } catch (err) {
    if (err instanceof VilleAmbigue) {
      return {
        error: `Plusieurs communes s'appellent « ${nom} » : choisissez la bonne.`,
        candidats: err.candidats.map(({ nom, codeInsee, departement, population }) => ({
          nom, codeInsee, departement, population,
        })),
        values,
      };
    }
    if (err instanceof VilleInconnue) return { error: `Commune introuvable : « ${nom || codeInsee} ».`, values };
    if (err instanceof ApiError || err instanceof TransientError) {
      return { error: "Le service de géocodage ne répond pas. Réessayez dans un instant.", values };
    }
    throw err;
  }
  revalidatePath("/zones");
  return { ok: true };
}

export async function toggleZone(id: number) {
  await requireAdmin();
  const db = await getDb();
  await db.update(zones).set({ actif: not(zones.actif) }).where(eq(zones.id, id));
  revalidatePath("/zones");
}

/**
 * Les logements et leur suivi sont conservés ; seul le rattachement à la zone disparaît.
 * La zone est aussi retirée des recherches d'acquéreurs.
 */
export async function deleteZone(id: number) {
  await requireAdmin();
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.delete(zones).where(eq(zones.id, id));
    await retirerZoneDesAcquereurs(tx, id);
  });
  revalidatePath("/zones");
  revalidatePath("/acquereurs");
}
