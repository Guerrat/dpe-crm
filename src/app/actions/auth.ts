"use server";

import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/password";
import { createSession, deleteSession } from "@/lib/session";

export type FormState = { error?: string } | undefined;

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

export async function login(_: FormState, fd: FormData): Promise<FormState> {
  const email = str(fd, "email").toLowerCase();
  const password = String(fd.get("password") ?? "");
  const db = await getDb();
  const [u] = await db.select().from(users).where(eq(users.email, email));
  if (!u || !u.actif || !(await verifyPassword(password, u.passwordHash))) {
    return { error: "E-mail ou mot de passe incorrect." };
  }
  await createSession(u.id);
  redirect("/logements");
}

/** Création du premier compte (administrateur) quand la base est vide. */
export async function setup(_: FormState, fd: FormData): Promise<FormState> {
  const nom = str(fd, "nom");
  const email = str(fd, "email").toLowerCase();
  const password = String(fd.get("password") ?? "");
  if (!nom || !email.includes("@")) return { error: "Nom et e-mail obligatoires." };
  if (password.length < 10) return { error: "Le mot de passe doit faire au moins 10 caractères." };

  const db = await getDb();
  const passwordHash = await hashPassword(password);
  // Insertion conditionnelle : n'aboutit que si aucun compte n'existe (pas de course possible).
  const created = await db.execute<{ id: number }>(sql`
    insert into users (email, nom, password_hash, role)
    select ${email}, ${nom}, ${passwordHash}, 'admin'
    where not exists (select 1 from users)
    returning id`);
  const id = created.rows[0]?.id;
  if (!id) redirect("/login");
  await createSession(id);
  redirect("/zones");
}

export async function logout() {
  await deleteSession();
  redirect("/login");
}
