"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { requireAdmin } from "@/lib/dal";
import { runSync } from "@/lib/sync";
import { ETIQUETTES, saveSettings, TYPES_BATIMENT } from "@/lib/settings";
import type { Jeu } from "@/lib/ademe";

const BUDGET_MS = Number(process.env.SYNC_BUDGET_SECONDS ?? 240) * 1000;

/** Lance la synchro dans la requête (pas de tâche de fond sur Vercel), avec un budget de temps. */
export async function lancerSynchro(fd: FormData) {
  await requireAdmin();
  const db = await getDb();
  await runSync(db, {
    force: fd.get("force") === "1",
    origine: "manuel",
    deadline: Date.now() + BUDGET_MS,
  });
  revalidatePath("/synchro");
}

export async function saveParametres(fd: FormData) {
  await requireAdmin();
  const jeux = fd.getAll("jeux").map(String).filter((j): j is Jeu => j === "existant" || j === "neuf");
  const types = fd.getAll("typesBatiment").map(String).filter((t) => TYPES_BATIMENT.includes(t));
  let etiquettes = fd.getAll("etiquettesDpe").map(String).filter((e) => ETIQUETTES.includes(e));
  if (etiquettes.length === ETIQUETTES.length) etiquettes = [];
  const db = await getDb();
  await saveSettings(db, {
    jeux: jeux.length ? jeux : ["existant"],
    typesBatiment: types.length ? types : ["appartement", "maison"],
    etiquettesDpe: etiquettes,
    inclureSansCoordonnees: fd.get("inclureSansCoordonnees") === "1",
  });
  revalidatePath("/synchro");
}
