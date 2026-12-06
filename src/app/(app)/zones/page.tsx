import type { Metadata } from "next";
import Link from "next/link";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { zones } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { deleteZone, toggleZone } from "@/app/actions/zones";
import { PageTitle } from "@/components/ui";
import { ZoneForm } from "./zone-form";

export const metadata: Metadata = { title: "Zones" };

export default async function ZonesPage() {
  const user = await requireUser();
  const isAdmin = user.role === "admin";
  const db = await getDb();
  const list = await db
    .select({
      id: zones.id,
      nom: zones.nom,
      codeInsee: zones.codeInsee,
      departement: zones.departement,
      rayonKm: zones.rayonKm,
      codesPostaux: zones.codesPostaux,
      actif: zones.actif,
      // Même périmètre que la liste par défaut : sans les DPE remplacés par un plus récent.
      nb: sql<number>`(select count(*)::int from logement_zones x join logements l on l.numero_dpe = x.numero_dpe where x.zone_id = ${zones.id} and l.remplace_par is null)`,
    })
    .from(zones)
    .orderBy(zones.nom);

  return (
    <>
      <PageTitle sub="Chaque zone est une ville et un rayon. La synchro récupère les DPE déposés dans ces zones.">
        Zones de recherche
      </PageTitle>

      {isAdmin && <ZoneForm />}

      <div className="card mt-4 overflow-x-auto p-0">
        <table className="w-full min-w-[640px]">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="th">Ville</th>
              <th className="th">Rayon</th>
              <th className="th">Codes postaux</th>
              <th className="th">Logements</th>
              <th className="th">État</th>
              {isAdmin && <th className="th" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.length === 0 && (
              <tr>
                <td colSpan={6} className="td py-8 text-center text-slate-500">
                  Aucune zone. {isAdmin ? "Ajoutez une ville ci-dessus." : "Un administrateur doit en ajouter une."}
                </td>
              </tr>
            )}
            {list.map((z) => (
              <tr key={z.id}>
                <td className="td">
                  <span className="font-medium">{z.nom}</span>
                  <span className="ml-1 text-xs text-slate-500">({z.departement}) · INSEE {z.codeInsee}</span>
                </td>
                <td className="td tabular-nums">{z.rayonKm.toLocaleString("fr-FR")} km</td>
                <td className="td text-xs text-slate-600">{z.codesPostaux.join(", ")}</td>
                <td className="td tabular-nums">
                  <Link href={`/logements?zone=${z.id}`} className="text-sky-800 hover:underline">{z.nb}</Link>
                </td>
                <td className="td">
                  {z.actif ? <span className="text-emerald-700">Active</span> : <span className="text-slate-400">En pause</span>}
                </td>
                {isAdmin && (
                  <td className="td">
                    <div className="flex justify-end gap-1">
                      <form action={toggleZone.bind(null, z.id)}>
                        <button className="btn">{z.actif ? "Mettre en pause" : "Réactiver"}</button>
                      </form>
                      <form action={deleteZone.bind(null, z.id)}>
                        <button className="btn-danger" title="Les logements et leur suivi sont conservés">Supprimer</button>
                      </form>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
