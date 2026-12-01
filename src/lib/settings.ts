import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { settings } from "@/db/schema";
import type { Jeu } from "./ademe";

export interface SyncSettings {
  jeux: Jeu[];
  typesBatiment: string[];
  /** Vide = toutes les étiquettes. */
  etiquettesDpe: string[];
  inclureSansCoordonnees: boolean;
}

export const DEFAULT_SETTINGS: SyncSettings = {
  jeux: ["existant", "neuf"],
  typesBatiment: ["appartement", "maison"],
  etiquettesDpe: [],
  inclureSansCoordonnees: true,
};

export const ETIQUETTES = ["A", "B", "C", "D", "E", "F", "G"];
export const TYPES_BATIMENT = ["appartement", "maison", "immeuble"];

export async function getSettings(db: Db): Promise<SyncSettings> {
  const [row] = await db.select().from(settings).where(eq(settings.key, "config"));
  return { ...DEFAULT_SETTINGS, ...((row?.value as Partial<SyncSettings>) ?? {}) };
}

export async function saveSettings(db: Db, value: SyncSettings): Promise<void> {
  await db
    .insert(settings)
    .values({ key: "config", value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}
