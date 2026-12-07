import type { Metadata } from "next";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { users, zones } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { PageTitle } from "@/components/ui";
import { AcquereurForm } from "../acquereur-form";

export const metadata: Metadata = { title: "Nouvel acquéreur" };

export default async function NouvelAcquereurPage() {
  const user = await requireUser();
  const db = await getDb();
  const [membres, listeZones] = await Promise.all([
    db.select({ id: users.id, nom: users.nom }).from(users).where(eq(users.actif, true)).orderBy(users.nom),
    db.select({ id: zones.id, nom: zones.nom }).from(zones).where(eq(zones.actif, true)).orderBy(zones.nom),
  ]);
  return (
    <>
      <Link href="/acquereurs" className="text-sm text-sky-800 hover:underline">← Acquéreurs</Link>
      <PageTitle sub="Sa recherche sera comparée aux logements repérés, à chaque ouverture.">Nouvel acquéreur</PageTitle>
      <AcquereurForm
        id={null}
        membres={membres}
        zones={listeZones}
        initial={{
          nom: "", telephone: null, email: null, notes: null, types: [], surfaceMin: null, surfaceMax: null, piecesMin: null,
          terrainMin: null, budgetMax: null, zoneIds: [], codesPostaux: [], etiquettes: [], conseillerId: user.id,
        }}
      />
    </>
  );
}
