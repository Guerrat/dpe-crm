import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/dal";
import { AuthShell } from "@/components/auth-shell";
import { AuthForm } from "./auth-form";

export const metadata: Metadata = { title: "Connexion" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/logements");
  const db = await getDb();
  const [any] = await db.select({ id: users.id }).from(users).limit(1);
  if (!any) redirect("/setup");
  return (
    <AuthShell title="Bon retour parmi nous" sub="Connectez-vous pour retrouver vos logements.">
      <AuthForm mode="login" />
    </AuthShell>
  );
}
