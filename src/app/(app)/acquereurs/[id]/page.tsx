import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { acquereurs, users, zones } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { biensPour, resumeRecherche } from "@/lib/acquereurs";
import { dateFr, todayIso } from "@/lib/labels";
import { basculerArchive, supprimerAcquereur } from "@/app/actions/acquereurs";
import { Etiquette, PageTitle, Pertinence, PotentielBadge, StatutBadge } from "@/components/ui";
import { AcquereurForm } from "../acquereur-form";

export const metadata: Metadata = { title: "Acquéreur" };

const AFFICHES = 50;

export default async function AcquereurPage({ params }: PageProps<"/acquereurs/[id]">) {
  await requireUser();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const db = await getDb();
  const [a] = await db.select().from(acquereurs).where(eq(acquereurs.id, id));
  if (!a) notFound();

  const [membres, toutesZones, biens] = await Promise.all([
    db.select({ id: users.id, nom: users.nom, actif: users.actif }).from(users).orderBy(users.nom),
    db.select({ id: zones.id, nom: zones.nom, actif: zones.actif }).from(zones).orderBy(zones.nom),
    biensPour(db, a, todayIso()),
  ]);
  const nomsZones = Object.fromEntries(toutesZones.map((z) => [z.id, z.nom]));
  const conseiller = membres.find((m) => m.id === a.conseillerId)?.nom;

  return (
    <>
      <Link href="/acquereurs" className="text-sm text-sky-800 hover:underline">← Acquéreurs</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle sub={resumeRecherche(a, nomsZones)}>
          {a.nom}
          {!a.actif && <span className="ml-3 align-middle text-sm font-bold text-slate-500">Archivé</span>}
        </PageTitle>
        <div className="flex flex-wrap items-center gap-2">
          <form action={basculerArchive.bind(null, a.id)}>
            <button className="btn" title={a.actif ? "Il ne sera plus proposé sur les fiches logement" : undefined}>
              {a.actif ? "Archiver" : "Remettre en recherche"}
            </button>
          </form>
          <details className="relative">
            <summary className="btn-danger cursor-pointer list-none">Supprimer…</summary>
            <form
              action={supprimerAcquereur.bind(null, a.id)}
              className="absolute right-0 z-10 mt-2 w-72 rounded-[22px] border border-slate-200 bg-white p-4 text-sm shadow-lg"
            >
              <p>La fiche et sa recherche seront effacées définitivement.</p>
              <button className="btn-primary mt-3 w-full bg-red-700 hover:bg-red-800">Supprimer définitivement</button>
            </form>
          </details>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-x-6 gap-y-1 text-sm text-slate-600">
        {a.telephone && <a href={`tel:${a.telephone.replace(/\s/g, "")}`} className="text-sky-800 hover:underline">{a.telephone}</a>}
        {a.email && <a href={`mailto:${a.email}`} className="text-sky-800 hover:underline">{a.email}</a>}
        <span>Conseiller : {conseiller ?? "personne"}</span>
        <span>Mis à jour le {dateFr(a.updatedAt)}</span>
      </div>
      {a.notes && <p className="mb-4 whitespace-pre-wrap rounded-[22px] bg-white/70 px-5 py-3 text-sm text-slate-700">{a.notes}</p>}

      <section className="card overflow-x-auto p-0">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-5 pb-3">
          <h2 className="text-sm font-semibold">
            {biens.length === 0 ? "Aucun bien ne correspond pour l’instant" : `${biens.length} bien${biens.length > 1 ? "s" : ""} correspond${biens.length > 1 ? "ent" : ""}`}
          </h2>
          <p className="text-xs text-slate-500">
            Classés par pertinence (surface, pièces, terrain), puis mandats signés et potentiel.
            {biens.length > AFFICHES && ` Les ${AFFICHES} premiers.`}
          </p>
        </div>
        {biens.length > 0 && (
          <table className="w-full min-w-[900px]">
            <thead className="border-y border-slate-200 bg-slate-50">
              <tr>
                <th className="th pl-5">Logement</th>
                <th className="th">Bien</th>
                <th className="th">DPE</th>
                <th className="th">Statut</th>
                <th className="th">Potentiel</th>
                <th className="th pr-5">Pertinence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {biens.slice(0, AFFICHES).map((b) => {
                const aVerifier = b.raisons.filter((r) => r.points < 25 && !r.texte.endsWith("pas de critère."));
                return (
                  <tr key={b.numeroDpe} className="hover:bg-slate-50/60">
                    <td className="td pl-5">
                      <Link href={`/logements/${b.numeroDpe}`} className="font-bold text-sky-800 hover:underline">
                        {b.adresse ?? b.numeroDpe}
                      </Link>
                      <div className="text-xs text-slate-500">Reçu le {dateFr(b.dateReception)}</div>
                    </td>
                    <td className="td whitespace-nowrap">
                      <span className="capitalize">{b.type}</span>
                      <div className="text-xs text-slate-500">
                        {[b.typologie, b.surfaceM2 ? `${Math.round(b.surfaceM2)} m²` : null, b.surfaceParcelleM2 ? `terrain ${b.surfaceParcelleM2.toLocaleString("fr-FR")} m²` : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </td>
                    <td className="td"><Etiquette value={b.etiquetteDpe} /></td>
                    <td className="td"><StatutBadge statut={b.statut} /></td>
                    <td className="td"><PotentielBadge score={b.score} /></td>
                    <td className="td pr-5">
                      <Pertinence valeur={b.pertinence} />
                      {aVerifier.map((r) => (
                        <div key={r.texte} className="mt-1 max-w-64 text-xs text-slate-500">{r.texte}</div>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {biens.length === 0 && (
          <p className="px-5 pb-5 text-sm text-slate-500">
            Élargissez la recherche (surface, secteur, étiquettes) ou attendez les prochains DPE : la liste se met à jour à chaque synchro.
          </p>
        )}
      </section>

      <h2 className="mt-8 mb-3 font-display text-xl font-semibold">Modifier la recherche</h2>
      <AcquereurForm
        id={a.id}
        membres={membres.filter((m) => m.actif || m.id === a.conseillerId)}
        zones={toutesZones.filter((z) => z.actif || a.zoneIds.includes(z.id))}
        initial={a}
      />
    </>
  );
}
