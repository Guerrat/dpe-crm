import type { Metadata } from "next";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { requireAdmin } from "@/lib/dal";
import { dateFr } from "@/lib/labels";
import { toggleMembre } from "@/app/actions/equipe";
import { PageTitle } from "@/components/ui";
import { MembreForm } from "./membre-form";

export const metadata: Metadata = { title: "Équipe" };

export default async function EquipePage() {
  const me = await requireAdmin();
  const db = await getDb();
  const list = await db
    .select({ id: users.id, nom: users.nom, email: users.email, role: users.role, actif: users.actif, createdAt: users.createdAt })
    .from(users)
    .orderBy(users.nom);

  return (
    <>
      <PageTitle sub="Chaque membre a son compte. Les administrateurs gèrent les zones, la synchro et l’équipe.">
        Équipe
      </PageTitle>
      <MembreForm />
      <div className="card mt-4 overflow-x-auto p-0">
        <table className="w-full min-w-[560px]">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="th">Nom</th>
              <th className="th">E-mail</th>
              <th className="th">Rôle</th>
              <th className="th">Depuis</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((u) => (
              <tr key={u.id} className={u.actif ? "" : "text-slate-400"}>
                <td className="td font-medium">{u.nom}</td>
                <td className="td">{u.email}</td>
                <td className="td">{u.role === "admin" ? "Administrateur" : "Membre"}</td>
                <td className="td tabular-nums">{dateFr(u.createdAt)}</td>
                <td className="td text-right">
                  {u.id !== me.id && (
                    <form action={toggleMembre.bind(null, u.id)}>
                      <button className={u.actif ? "btn-danger" : "btn"}>{u.actif ? "Désactiver" : "Réactiver"}</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
