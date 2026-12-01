"use server";

import { revalidatePath } from "next/cache";
import { eq, not } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { requireAdmin } from "@/lib/dal";
import { hashPassword } from "@/lib/password";

export type MembreFormState = { error?: string; ok?: boolean } | undefined;

export async function addMembre(_: MembreFormState, fd: FormData): Promise<MembreFormState> {
  await requireAdmin();
  const nom = String(fd.get("nom") ?? "").trim();
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const role = fd.get("role") === "admin" ? "admin" : "membre";
  if (!nom || !email.includes("@")) return { error: "Nom et e-mail obligatoires." };
  if (password.length < 10) return { error: "Le mot de passe doit faire au moins 10 caractères." };
  const db = await getDb();
  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (exists) return { error: "Cet e-mail est déjà utilisé." };
  await db.insert(users).values({ nom, email, role, passwordHash: await hashPassword(password) });
  revalidatePath("/equipe");
  return { ok: true };
}

export async function toggleMembre(id: number) {
  const me = await requireAdmin();
  if (id === me.id) throw new Error("Vous ne pouvez pas vous désactiver vous-même.");
  const db = await getDb();
  await db.update(users).set({ actif: not(users.actif) }).where(eq(users.id, id));
  revalidatePath("/equipe");
}
