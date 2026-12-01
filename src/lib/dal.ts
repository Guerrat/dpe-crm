import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { readSessionUserId } from "./session";

export type CurrentUser = { id: number; nom: string; email: string; role: "admin" | "membre" };

/** Utilisateur connecté et actif (relu en base à chaque requête), ou null. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const uid = await readSessionUserId();
  if (!uid) return null;
  const db = await getDb();
  const [u] = await db
    .select({ id: users.id, nom: users.nom, email: users.email, role: users.role })
    .from(users)
    .where(and(eq(users.id, uid), eq(users.actif, true)));
  return u ?? null;
});

/** À appeler dans chaque page et action protégée. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/logements");
  return user;
}
