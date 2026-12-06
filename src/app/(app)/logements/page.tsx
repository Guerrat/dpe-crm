import type { Metadata } from "next";
import Link from "next/link";
import { and, count, desc, eq, isNotNull, lte, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { logements, syncRuns, users, zones } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { dateFr, JEU_LABEL, STATUTS, todayIso } from "@/lib/labels";
import { estNouveau, nonRemplace, listSelect, orderFor, parseFilters, whereFor } from "@/lib/logements-query";
import { Etiquette, NewBadge, PageTitle, PotentielBadge, StatutBadge } from "@/components/ui";
import { FiltresLogements, VueSwitch } from "@/components/filtres-logements";
import { toQuery } from "@/lib/query-string";
import { genreDpe } from "@/lib/dpe-regles";
import { BulkDeleteForm } from "./bulk-delete-form";

export const metadata: Metadata = { title: "Logements" };

const PAGE_SIZE = 50;

function Fleche() {
  return (
    <svg className="ml-auto flex-none text-sky-700" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

export default async function LogementsPage({ searchParams }: PageProps<"/logements">) {
  const user = await requireUser();
  const isAdmin = user.role === "admin";
  const sp = await searchParams;
  const f = parseFilters(sp);
  const page = Math.max(1, Number(Array.isArray(sp.page) ? sp.page[0] : sp.page) || 1);
  const db = await getDb();
  const where = whereFor(f, user.id);

  const [[{ total }], rows, parStatut, [{ aRelancer }], [{ nouveauxDuJour }], zonesList, membres, [derniere]] =
    await Promise.all([
      db.select({ total: count() }).from(logements).where(where),
      listSelect(db).where(where).orderBy(...orderFor(f)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
      db.select({ statut: logements.statut, n: count() }).from(logements).where(nonRemplace).groupBy(logements.statut),
      db
        .select({ aRelancer: count() })
        .from(logements)
        .where(
          and(isNotNull(logements.prochaineAction), lte(logements.prochaineAction, todayIso()), ne(logements.statut, "opposition"), nonRemplace),
        ),
      db.select({ nouveauxDuJour: count() }).from(logements).where(and(estNouveau, ne(logements.statut, "opposition"), nonRemplace)),
      db.select({ id: zones.id, nom: zones.nom }).from(zones).orderBy(zones.nom),
      db.select({ id: users.id, nom: users.nom }).from(users).where(eq(users.actif, true)).orderBy(users.nom),
      db.select().from(syncRuns).where(ne(syncRuns.statut, "en_cours")).orderBy(desc(syncRuns.id)).limit(1),
    ]);
  const compteurs = Object.fromEntries(parStatut.map((r) => [r.statut, r.n]));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const prenom = user.nom.split(/\s+/)[0];
  const vueFiltree = f.relance || f.nouveau;

  const taches = [
    {
      href: "/logements?relance=1",
      valeur: aRelancer,
      titre: aRelancer > 1 ? "Relances prévues" : "Relance prévue",
      aide: aRelancer ? "Des personnes à recontacter aujourd’hui" : "Aucune relance aujourd’hui, profitez-en",
      pastille: "bg-sky-600 text-white",
    },
    {
      href: "/logements?statut=rdv",
      valeur: compteurs.rdv ?? 0,
      titre: "Rendez-vous en cours",
      aide: "Logements au statut « Rendez-vous »",
      pastille: "bg-abricot text-[#7a4a00]",
    },
    {
      href: "/logements?nouveau=1",
      valeur: nouveauxDuJour,
      titre: nouveauxDuJour > 1 ? "Nouveaux logements" : "Nouveau logement",
      aide: "Arrivés ou mis à jour aujourd’hui",
      pastille: "bg-[#e1efe6] text-[#24573a]",
    },
  ];

  return (
    <>
      {vueFiltree ? (
        <PageTitle sub={f.relance ? "Les relances dont la date est arrivée." : "Les DPE arrivés ou mis à jour aujourd’hui."}>
          {f.relance ? "À relancer" : "Nouveaux du jour"}
        </PageTitle>
      ) : (
        /* Bandeau d'accueil : les trois choses qui comptent aujourd'hui */
        <section className="relative mb-6 flex flex-wrap items-center gap-7 overflow-hidden rounded-[40px] bg-peche px-7 py-8 sm:px-10">
          <span aria-hidden="true" className="absolute -top-20 -right-16 h-72 w-72 rounded-full bg-[#fbd0b9]" />
          <span aria-hidden="true" className="absolute right-44 -bottom-28 h-56 w-56 rounded-full bg-abricot" />
          <div className="relative flex flex-[1_1_320px] flex-col gap-2">
            <h1 className="font-display text-[34px] leading-tight font-semibold sm:text-[38px]">
              Bonjour {prenom},<br />votre journée en douceur
            </h1>
            <p className="max-w-md text-[17px] text-[#6a4a3a]">
              {derniere
                ? `Les données sont à jour depuis le ${dateFr(derniere.finishedAt)}. Voici ce qui compte aujourd’hui, le reste peut attendre.`
                : "Ajoutez une zone puis lancez une première synchro : les logements arriveront ici."}
            </p>
          </div>
          <ol className="relative flex flex-[1_1_340px] flex-col gap-2.5">
            {taches.map((t) => (
              <li key={t.href}>
                <Link
                  href={t.href}
                  className="flex items-center gap-3.5 rounded-[22px] bg-white/90 px-4 py-3.5 transition hover:bg-white"
                >
                  <span className={`flex h-11 w-11 flex-none items-center justify-center rounded-full font-display text-xl font-semibold ${t.pastille}`}>
                    {t.valeur}
                  </span>
                  <span className="flex flex-col">
                    <span className="font-bold">{t.titre}</span>
                    <span className="text-sm text-slate-500">{t.aide}</span>
                  </span>
                  <Fleche />
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Statuts en pastilles (filtre rapide) */}
      <nav aria-label="Filtrer par statut" className="mb-5 flex flex-wrap gap-2">
        {STATUTS.map((s) => {
          const actif = f.statut === s.value;
          return (
            <Link
              key={s.value}
              href={`/logements${toQuery({}, { statut: s.value, ...(s.value === "opposition" ? { opposition: "1" } : {}) })}`}
              aria-current={actif ? "page" : undefined}
              className={`flex items-center gap-2 rounded-full border-2 bg-white py-1 pr-3.5 pl-1 text-sm transition ${actif ? "border-sky-400" : "border-transparent hover:border-slate-200"}`}
            >
              <StatutBadge statut={s.value} />
              <span className="font-bold tabular-nums">{compteurs[s.value] ?? 0}</span>
            </Link>
          );
        })}
      </nav>

      <FiltresLogements f={f} zones={zonesList} membres={membres} basePath="/logements" />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 px-1">
        <h2 className="font-display text-[22px] font-semibold">
          {total.toLocaleString("fr-FR")} logement{total > 1 ? "s" : ""}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <a href={`/api/export${toQuery(sp, { page: null })}`} className="btn">Exporter en CSV</a>
          <VueSwitch current="liste" sp={sp} />
        </div>
      </div>

      <BulkDeleteForm enabled={isAdmin}>
        <div className="overflow-x-auto pb-1">
          <table className="w-full min-w-[1080px] border-separate border-spacing-y-2">
            <thead>
              <tr>
                {isAdmin && (
                  <th className="th w-10 pl-5">
                    <input type="checkbox" data-select-all="" aria-label="Tout sélectionner sur cette page" className="align-middle accent-sky-600" />
                  </th>
                )}
                <th className={`th ${isAdmin ? "" : "pl-5"}`} colSpan={2}>Logement</th>
                <th className="th">Type</th>
                <th className="th">Zone</th>
                <th className="th">Potentiel</th>
                <th className="th">Statut</th>
                <th className="th">Assigné</th>
                <th className="th">Relance</th>
                <th className="th pr-6 text-right">Reçu le</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={isAdmin ? 10 : 9} className="rounded-[28px] bg-white px-6 py-12 text-center text-slate-500">
                    Rien à afficher ici pour l’instant. Essayez d’élargir un peu les filtres.
                  </td>
                </tr>
              )}
              {rows.map((r) => {
                const relanceEchue = r.prochaineAction && r.prochaineAction <= todayIso();
                return (
                  <tr
                    key={r.numeroDpe}
                    className="[&>td]:bg-white [&>td]:transition hover:[&>td]:bg-sky-50 has-[:checked]:[&>td]:bg-red-50 [&>td:first-child]:rounded-l-[28px] [&>td:last-child]:rounded-r-[28px]"
                  >
                    {isAdmin && (
                      <td className="td pl-5 align-middle">
                        <input
                          type="checkbox"
                          name="numero"
                          value={r.numeroDpe}
                          aria-label={`Sélectionner ${r.adresse ?? r.numeroDpe}`}
                          className="align-middle accent-sky-600"
                        />
                      </td>
                    )}
                    <td className={`td w-14 align-middle ${isAdmin ? "" : "pl-4"}`}>
                      <Etiquette value={r.etiquetteDpe} size="md" />
                    </td>
                    <td className="td align-middle">
                      <span className="flex flex-wrap items-center gap-2">
                        <Link href={`/logements/${r.numeroDpe}`} className="font-bold text-slate-900 hover:text-sky-800 hover:underline">
                          {r.adresse ?? "Adresse inconnue"}
                        </Link>
                        {r.nouveau && <NewBadge />}
                        {r.remplacePar && (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500" title={`Remplacé par le DPE ${r.remplacePar}`}>
                            Remplacé
                          </span>
                        )}
                        {genreDpe(r.methodeDpe) === "genere_immeuble" && (
                          <span
                            className="rounded-full bg-[#e6eef7] px-2 py-0.5 text-[11px] font-bold text-[#2c4a6e]"
                            title="DPE généré à partir de celui de l’immeuble : le logement n’a pas forcément été visité."
                          >
                            Via l’immeuble
                          </span>
                        )}
                      </span>
                      {/* L'ADEME met souvent 0 par défaut dans l'étage : on ne l'affiche que s'il est renseigné (> 0). */}
                      {(r.complement || (r.etage ?? 0) > 0) && (
                        <span className="block text-sm text-slate-500">
                          {[(r.etage ?? 0) > 0 ? `Étage ${r.etage}` : null, r.complement].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </td>
                    <td className="td align-middle whitespace-nowrap">
                      <span className="capitalize">{r.type ?? "–"}</span>
                      <span className="block text-sm text-slate-500">
                        {[r.typologie, r.surfaceM2 ? `${Math.round(r.surfaceM2)} m²` : null, JEU_LABEL[r.jeu]].filter(Boolean).join(" · ")}
                      </span>
                    </td>
                    <td className="td align-middle text-sm text-slate-600">
                      {r.zonesNoms ?? <span className="text-slate-400">Aucune</span>}
                      <span className="block text-slate-500">
                        {r.distanceKm !== null ? `${r.distanceKm.toLocaleString("fr-FR")} km` : r.localisation === "code_postal" ? "par code postal" : ""}
                      </span>
                    </td>
                    <td className="td align-middle"><PotentielBadge score={r.score} /></td>
                    <td className="td align-middle"><StatutBadge statut={r.statut} /></td>
                    <td className="td align-middle text-slate-600">{r.assigneNom ?? <span className="text-slate-400">Personne</span>}</td>
                    <td className={`td align-middle whitespace-nowrap tabular-nums ${relanceEchue ? "font-bold text-sky-700" : "text-slate-600"}`}>
                      {dateFr(r.prochaineAction) || <span className="text-slate-400">–</span>}
                    </td>
                    <td className="td pr-6 text-right align-middle whitespace-nowrap tabular-nums text-slate-500">{dateFr(r.dateReception)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </BulkDeleteForm>

      {pages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-center gap-2 text-sm text-slate-600">
          {page > 1 && <Link className="btn" href={`/logements${toQuery(sp, { page: String(page - 1) })}`}>Précédent</Link>}
          <span className="px-2 font-bold">Page {page} sur {pages}</span>
          {page < pages && <Link className="btn" href={`/logements${toQuery(sp, { page: String(page + 1) })}`}>Suivant</Link>}
        </nav>
      )}
    </>
  );
}
