import type { Metadata } from "next";
import { desc } from "drizzle-orm";
import { getDb } from "@/db";
import { jeuxState, syncRuns } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { dateFr, SYNC_STATUT_LABEL } from "@/lib/labels";
import { ETIQUETTES, getSettings, TYPES_BATIMENT } from "@/lib/settings";
import { lancerSynchro, saveParametres } from "@/app/actions/synchro";
import { Etiquette, PageTitle } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Synchronisation" };
// La synchro manuelle tourne dans l'action de cette page : on lui laisse le maximum Vercel (Hobby).
export const maxDuration = 300;

const STATUT_COULEUR: Record<string, string> = {
  ok: "text-emerald-700",
  rien: "text-slate-500",
  partiel: "text-amber-700",
  erreur: "text-red-700",
  en_cours: "text-sky-700",
};

export default async function SynchroPage() {
  const user = await requireUser();
  const isAdmin = user.role === "admin";
  const db = await getDb();
  const [settings, runs, versions] = await Promise.all([
    getSettings(db),
    db.select().from(syncRuns).orderBy(desc(syncRuns.id)).limit(30),
    db.select().from(jeuxState),
  ]);
  const version = Object.fromEntries(versions.map((v) => [v.jeu, v.dataUpdatedAt]));

  return (
    <>
      <PageTitle sub="Chaque jour, Vercel appelle la synchro. Elle n'interroge l'ADEME que si un jeu de données a été republié (environ une fois par semaine).">
        Synchronisation
      </PageTitle>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4">
          <section className="card flex flex-col gap-3">
            <h2 className="text-sm font-semibold">Versions ADEME vues</h2>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <dt className="text-slate-500">DPE existants</dt>
              <dd>{version.existant ? dateFr(new Date(version.existant)) : "–"}</dd>
              <dt className="text-slate-500">DPE neufs</dt>
              <dd>{version.neuf ? dateFr(new Date(version.neuf)) : "–"}</dd>
            </dl>
            {isAdmin && (
              <form action={lancerSynchro} className="flex flex-col gap-2 border-t border-slate-100 pt-3">
                <label className="flex items-center gap-2 text-sm text-slate-600">
                  <input type="checkbox" name="force" value="1" />
                  Forcer (interroger l’API même sans nouvelle version)
                </label>
                <SubmitButton pendingLabel="Synchronisation en cours… (jusqu’à 4 min)">Synchroniser maintenant</SubmitButton>
              </form>
            )}
          </section>

          {isAdmin && (
            <form action={saveParametres} className="card flex flex-col gap-3">
              <h2 className="text-sm font-semibold">Paramètres de collecte</h2>
              <fieldset className="flex flex-col gap-1 text-sm">
                <legend className="mb-1 text-xs font-medium text-slate-600">Logements</legend>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="jeux" value="existant" defaultChecked={settings.jeux.includes("existant")} /> Existants
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="jeux" value="neuf" defaultChecked={settings.jeux.includes("neuf")} /> Neufs
                </label>
              </fieldset>
              <fieldset className="flex flex-col gap-1 text-sm">
                <legend className="mb-1 text-xs font-medium text-slate-600">Types de bâtiment</legend>
                {TYPES_BATIMENT.map((t) => (
                  <label key={t} className="flex items-center gap-2 capitalize">
                    <input type="checkbox" name="typesBatiment" value={t} defaultChecked={settings.typesBatiment.includes(t)} /> {t}
                  </label>
                ))}
              </fieldset>
              <fieldset className="text-sm">
                <legend className="mb-1 text-xs font-medium text-slate-600">Étiquettes DPE (aucune cochée = toutes)</legend>
                <div className="flex flex-wrap gap-2">
                  {ETIQUETTES.map((e) => (
                    <label key={e} className="flex items-center gap-1">
                      <input type="checkbox" name="etiquettesDpe" value={e} defaultChecked={settings.etiquettesDpe.includes(e)} />
                      <Etiquette value={e} />
                    </label>
                  ))}
                </div>
                <p className="mt-1 text-xs text-slate-500">Les DPE neufs sont presque tous classés A à D.</p>
              </fieldset>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="inclureSansCoordonnees" value="1" defaultChecked={settings.inclureSansCoordonnees} className="mt-0.5" />
                <span>
                  Inclure les DPE sans coordonnées (rattachés par code postal)
                  <span className="block text-xs text-slate-500">Environ 6 % des DPE existants et 26 % des neufs.</span>
                </span>
              </label>
              <p className="text-xs text-slate-500">
                Les changements s’appliquent aux prochains DPE collectés. Cochez « Forcer » pour relancer tout de suite.
              </p>
              <SubmitButton className="btn" pendingLabel="Enregistrement…">Enregistrer</SubmitButton>
            </form>
          )}
        </div>

        <section className="card overflow-x-auto p-0 lg:col-span-2">
          <h2 className="px-4 pt-4 text-sm font-semibold">Historique</h2>
          <table className="mt-2 w-full">
            <thead className="border-y border-slate-200 bg-slate-50">
              <tr>
                <th className="th">Début</th>
                <th className="th">Origine</th>
                <th className="th">Résultat</th>
                <th className="th">Nouveaux</th>
                <th className="th">Modifiés</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {runs.length === 0 && (
                <tr><td colSpan={5} className="td py-8 text-center text-slate-500">Aucune synchronisation.</td></tr>
              )}
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="td whitespace-nowrap tabular-nums">{dateFr(r.startedAt)}</td>
                  <td className="td capitalize text-slate-600">{r.origine}</td>
                  <td className={`td ${STATUT_COULEUR[r.statut] ?? ""}`}>
                    {SYNC_STATUT_LABEL[r.statut] ?? r.statut}
                    {r.message && <div className="max-w-md text-xs text-slate-500">{r.message}</div>}
                  </td>
                  <td className="td tabular-nums">{r.nouveaux}</td>
                  <td className="td tabular-nums">{r.modifies}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}
