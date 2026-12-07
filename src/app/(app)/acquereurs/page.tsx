import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { acquereurs, users, zones } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { biensPour, resumeRecherche } from "@/lib/acquereurs";
import { dateFr, todayIso } from "@/lib/labels";
import { PageTitle } from "@/components/ui";

export const metadata: Metadata = { title: "Acquéreurs" };

/** Un bien « nouveau » pour un acquéreur : DPE reçu dans les 7 derniers jours. */
const JOURS_NOUVEAUX = 7;

export default async function AcquereursPage({ searchParams }: PageProps<"/acquereurs">) {
  await requireUser();
  const archives = (await searchParams).archives === "1";
  const db = await getDb();
  const aujourdHui = todayIso();
  const depuis = new Date(Date.parse(`${aujourdHui}T00:00:00Z`) - (JOURS_NOUVEAUX - 1) * 86_400_000).toISOString().slice(0, 10);

  const [liste, toutesZones] = await Promise.all([
    db
      .select({ a: acquereurs, conseiller: users.nom })
      .from(acquereurs)
      .leftJoin(users, eq(users.id, acquereurs.conseillerId))
      .where(eq(acquereurs.actif, !archives))
      .orderBy(desc(acquereurs.updatedAt)),
    db.select({ id: zones.id, nom: zones.nom }).from(zones),
  ]);
  const nomsZones = Object.fromEntries(toutesZones.map((z) => [z.id, z.nom]));
  // Peu d'acquéreurs (quelques dizaines) : un calcul par acquéreur suffit.
  const lignes = await Promise.all(
    liste.map(async ({ a, conseiller }) => {
      const biens = archives ? [] : await biensPour(db, a, aujourdHui);
      return {
        a,
        conseiller,
        biens: biens.length,
        nouveaux: biens.filter((b) => (b.dateReception ?? "") >= depuis).length,
        mandats: biens.filter((b) => b.statut === "mandat_signe").length,
      };
    }),
  );

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle sub="Leur recherche est comparée aux logements repérés : à vous de proposer le bon bien, ou de prospecter avec un acheteur en main.">
          Acquéreurs
        </PageTitle>
        <Link href="/acquereurs/nouveau" className="btn-primary">+ Nouvel acquéreur</Link>
      </div>

      <div className="mb-3 flex gap-1 text-sm">
        <Link href="/acquereurs" className={`rounded-full px-4 py-1.5 ${!archives ? "bg-sky-100 font-bold text-sky-800" : "text-slate-600 hover:bg-slate-100"}`}>
          En recherche
        </Link>
        <Link href="/acquereurs?archives=1" className={`rounded-full px-4 py-1.5 ${archives ? "bg-sky-100 font-bold text-sky-800" : "text-slate-600 hover:bg-slate-100"}`}>
          Archivés
        </Link>
      </div>

      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[760px]">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="th">Acquéreur</th>
              <th className="th">Recherche</th>
              <th className="th">Conseiller</th>
              {!archives && (
                <>
                  <th className="th text-right">Biens</th>
                  <th className="th text-right" title={`DPE reçus ces ${JOURS_NOUVEAUX} derniers jours`}>Nouveaux</th>
                  <th className="th text-right" title="Biens déjà sous mandat : à proposer tout de suite">Mandats</th>
                </>
              )}
              <th className="th">Mis à jour</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lignes.length === 0 && (
              <tr>
                <td colSpan={7} className="td py-8 text-center text-slate-500">
                  {archives ? "Aucun acquéreur archivé." : "Aucun acquéreur pour l’instant. Ajoutez le premier pour voir les biens qui lui correspondent."}
                </td>
              </tr>
            )}
            {lignes.map(({ a, conseiller, biens, nouveaux, mandats }) => (
              <tr key={a.id} className="hover:bg-slate-50/60">
                <td className="td">
                  <Link href={`/acquereurs/${a.id}`} className="font-bold text-sky-800 hover:underline">{a.nom}</Link>
                </td>
                <td className="td text-slate-600">{resumeRecherche(a, nomsZones)}</td>
                <td className="td">{conseiller ?? <span className="text-slate-400">–</span>}</td>
                {!archives && (
                  <>
                    <td className="td text-right font-bold tabular-nums">{biens}</td>
                    <td className="td text-right tabular-nums">
                      {nouveaux > 0 ? (
                        <span className="rounded-full bg-sky-600 px-2 py-0.5 text-xs font-bold text-white">+{nouveaux}</span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td className="td text-right tabular-nums">{mandats || <span className="text-slate-400">0</span>}</td>
                  </>
                )}
                <td className="td whitespace-nowrap text-slate-500">{dateFr(a.updatedAt).slice(0, 10)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
