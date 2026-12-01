import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/dal";
import { AuthForm } from "./auth-form";

export const metadata: Metadata = { title: "Connexion" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/logements");
  const db = await getDb();
  const [any] = await db.select({ id: users.id }).from(users).limit(1);
  if (!any) redirect("/setup");
  return (
    <main className="mx-auto mt-24 max-w-sm px-4">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">DPE CRM</h1>
      <p className="mb-6 text-sm text-slate-500">Connectez-vous pour accéder au suivi des logements.</p>
      <AuthForm mode="login" />
    </main>
  );
}
