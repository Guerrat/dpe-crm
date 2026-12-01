import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { AuthShell } from "@/components/auth-shell";
import { AuthForm } from "../login/auth-form";

export const metadata: Metadata = { title: "Premier compte" };
// Lit la base sans cookies : sans cette ligne, Next figerait la page au moment du build.
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const db = await getDb();
  const [any] = await db.select({ id: users.id }).from(users).limit(1);
  if (any) redirect("/login");
  return (
    <AuthShell
      title="Bienvenue"
      sub="Créons d’abord votre compte administrateur. Vous pourrez ensuite inviter l’équipe."
    >
      <AuthForm mode="setup" />
    </AuthShell>
  );
}
