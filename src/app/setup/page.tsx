import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { AuthForm } from "../login/auth-form";

export const metadata: Metadata = { title: "Premier compte" };
// Lit la base sans cookies : sans cette ligne, Next figerait la page au moment du build.
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const db = await getDb();
  const [any] = await db.select({ id: users.id }).from(users).limit(1);
  if (any) redirect("/login");
  return (
    <main className="mx-auto mt-24 max-w-sm px-4">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Bienvenue</h1>
      <p className="mb-6 text-sm text-slate-500">
        Aucun compte n’existe encore. Créez le compte administrateur : il pourra ensuite ajouter l’équipe.
      </p>
      <AuthForm mode="setup" />
    </main>
  );
}
