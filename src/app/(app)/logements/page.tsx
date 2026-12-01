import type { Metadata } from "next";
import Link from "next/link";
import { and, count, desc, eq, isNotNull, lte, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { logements, syncRuns, users, zones } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { dateFr, JEU_LABEL, STATUTS, todayIso } from "@/lib/labels";
import { ORDER, listSelect, parseFilters, whereFor } from "@/lib/logements-query";
import { ETIQUETTES, TYPES_BATIMENT } from "@/lib/settings";
import { Etiquette, PageTitle, StatutBadge } from "@/components/ui";
import { BulkDeleteForm } from "./bulk-delete-form";

export const metadata: Metadata = { title: "Logements" };

const PAGE_SIZE = 50;

function toQuery(sp: Record<string, string | string[] | undefined>, override: Record<string, string | null>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (k in override) continue;
    for (const x of Array.isArray(v) ? v : v ? [v] : []) q.append(k, x);
  }
  for (const [k, v] of Object.entries(override)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
}

export default async function LogementsPage({ searchParams }: PageProps<"/logements">) {
  const user = await requireUser();
  const isAdmin = user.role === "admin";
  const sp = await searchParams;
  const f = parseFilters(sp);
  const page = Math.max(1, Number(Array.isArray(sp.page) ? sp.page[0] : sp.page) || 1);
  const db = await getDb();
  const where = whereFor(f, user.id);

  const [[{ total }], rows, parStatut, [{ aRelancer }], zonesList, membres, [derniere]] = await Promise.all([
    db.select({ total: count() }).from(logements).where(where),
    listSelect(db).where(where).orderBy(...ORDER).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
    db.select({ statut: logements.statut, n: count() }).from(logements).groupBy(logements.statut),
    db
      .select({ aRelancer: count() })
      .from(logements)
      .where(
        and(isNotNull(logements.prochaineAction), lte(logements.prochaineAction, todayIso()), ne(logements.statut, "opposition")),
      ),
    db.select({ id: zones.id, nom: zones.nom }).from(zones).orderBy(zones.nom),
    db.select({ id: users.id, nom: users.nom }).from(users).where(eq(users.actif, true)).orderBy(users.nom),
    db.select().from(syncRuns).where(ne(syncRuns.statut, "en_cours")).orderBy(desc(syncRuns.id)).limit(1),
  ]);
  const compteurs = Object.fromEntries(parStatut.map((r) => [r.statut, r.n]));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <PageTitle
        sub={
          derniere
            ? `Dernière synchro : ${dateFr(derniere.finishedAt)} · ${derniere.nouveaux} nouveaux DPE`
            : "Aucune synchronisation pour l'instant : ajoutez une zone puis lancez une synchro."
        }
      >
        {f.relance ? "À relancer" : "Logements"}
      </PageTitle>

      {/* Compteurs par statut */}
      <div className="mb-4 flex flex-wrap gap-2">
        {STATUTS.map((s) => (
          <Link
            key={s.value}
            href={`/logements${toQuery({}, { statut: s.value, ...(s.value === "opposition" ? { opposition: "1" } : {}) })}`}
            className={`card flex items-center gap-2 px-3 py-2 text-sm hover:border-sky-300 ${f.statut === s.value ? "border-sky-400" : ""}`}
          >
            <StatutBadge statut={s.value} />
            <span className="font-semibold tabular-nums">{compteurs[s.value] ?? 0}</span>
          </Link>
        ))}
        <Link
          href="/logements?relance=1"
          className={`card flex items-center gap-2 px-3 py-2 text-sm hover:border-sky-300 ${f.relance ? "border-sky-400" : ""}`}
        >
          <span className="text-slate-600">Relances échues</span>
          <span className="font-semibold tabular-nums text-amber-700">{aRelancer}</span>
        </Link>
      </div>

      {/* Filtres (formulaire GET : l'URL garde les filtres, partageable) */}
      <form className="card mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6" method="get">
        {f.relance && <input type="hidden" name="relance" value="1" />}
        <label className="label col-span-2">
          Recherche
          <input name="q" defaultValue={f.q} placeholder="Adresse, commune, n° DPE, complément…" className="input" />
        </label>
        <label className="label">
          Zone
          <select name="zone" defaultValue={f.zone} className="input">
            <option value="">Toutes</option>
            <option value="aucune">Aucune</option>
            {zonesList.map((z) => (
              <option key={z.id} value={z.id}>{z.nom}</option>
            ))}
          </select>
        </label>
        <label className="label">
          Statut
          <select name="statut" defaultValue={f.statut} className="input">
            <option value="">Tous</option>
            {STATUTS.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="label">
          Assigné à
          <select name="assigne" defaultValue={f.assigne} className="input">
            <option value="">Tout le monde</option>
            <option value="moi">Moi</option>
            <option value="personne">Personne</option>
            {membres.map((m) => (
              <option key={m.id} value={m.id}>{m.nom}</option>
            ))}
          </select>
        </label>
        <label className="label">
          Type
          <select name="type" defaultValue={f.type} className="input">
            <option value="">Tous</option>
            {TYPES_BATIMENT.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </label>
        <label className="label">
          Logement
          <select name="jeu" defaultValue={f.jeu} className="input">
            <option value="">Existant et neuf</option>
            <option value="existant">Existant</option>
            <option value="neuf">Neuf</option>
          </select>
        </label>
        <label className="label">
          DPE reçu depuis
          <input type="date" name="depuis" defaultValue={f.depuis} className="input" />
        </label>
        <fieldset className="label col-span-2">
          <legend className="mb-1">Étiquette DPE</legend>
          <div className="flex flex-wrap gap-2">
            {ETIQUETTES.map((e) => (
              <label key={e} className="flex items-center gap-1 text-sm font-normal text-slate-700">
                <input type="checkbox" name="etiquette" value={e} defaultChecked={f.etiquettes.includes(e)} />
                <Etiquette value={e} />
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex items-end gap-2 pb-1.5 text-sm text-slate-600">
          <input type="checkbox" name="opposition" value="1" defaultChecked={f.opposition} />
          Inclure les oppositions
        </label>
        <div className="col-span-2 flex flex-wrap items-end justify-end gap-2 md:col-span-3 lg:col-span-3">
          <Link href={f.relance ? "/logements?relance=1" : "/logements"} className="btn">Réinitialiser</Link>
          <a href={`/api/export${toQuery(sp, { page: null })}`} className="btn">Exporter en CSV</a>
          <button type="submit" className="btn-primary">Filtrer</button>
        </div>
      </form>

      <BulkDeleteForm enabled={isAdmin}>
      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[900px]">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              {isAdmin && (
                <th className="th w-8">
                  <input type="checkbox" data-select-all="" aria-label="Tout sélectionner sur cette page" className="align-middle" />
                </th>
              )}
              <th className="th">Reçu le</th>
              <th className="th">Adresse</th>
              <th className="th">Logement</th>
              <th className="th">DPE</th>
              <th className="th">Zone</th>
              <th className="th">Statut</th>
              <th className="th">Assigné</th>
              <th className="th">Relance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 && (
              <tr>
                <td colSpan={isAdmin ? 9 : 8} className="td py-10 text-center text-slate-500">
                  Aucun logement ne correspond à ces filtres.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.numeroDpe} className="hover:bg-sky-50/50 has-[:checked]:bg-red-50/60">
                {isAdmin && (
                  <td className="td">
                    <input
                      type="checkbox"
                      name="numero"
                      value={r.numeroDpe}
                      aria-label={`Sélectionner ${r.adresse ?? r.numeroDpe}`}
                      className="align-middle"
                    />
                  </td>
                )}
                <td className="td whitespace-nowrap tabular-nums text-slate-600">{dateFr(r.dateReception)}</td>
                <td className="td">
                  <Link href={`/logements/${r.numeroDpe}`} className="font-medium text-sky-800 hover:underline">
                    {r.adresse ?? "Adresse inconnue"}
                  </Link>
                  {/* L'ADEME met souvent 0 par défaut dans l'étage : on ne l'affiche que s'il est renseigné (> 0). */}
                  {(r.complement || (r.etage ?? 0) > 0) && (
                    <div className="text-xs text-slate-500">
                      {[(r.etage ?? 0) > 0 ? `Étage ${r.etage}` : null, r.complement].filter(Boolean).join(" · ")}
                    </div>
                  )}
                </td>
                <td className="td whitespace-nowrap">
                  <span className="capitalize">{r.type ?? "–"}</span>
                  <div className="text-xs text-slate-500">
                    {[r.typologie, r.surfaceM2 ? `${Math.round(r.surfaceM2)} m²` : null, JEU_LABEL[r.jeu]]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </td>
                <td className="td">
                  <div className="flex items-center gap-1">
                    <Etiquette value={r.etiquetteDpe} />
                    <span className="text-xs text-slate-400">GES</span>
                    <Etiquette value={r.etiquetteGes} />
                  </div>
                </td>
                <td className="td text-xs text-slate-600">
                  {r.zonesNoms}
                  <div className="text-slate-400">
                    {r.distanceKm !== null ? `${r.distanceKm.toLocaleString("fr-FR")} km` : r.localisation === "code_postal" ? "par code postal" : ""}
                  </div>
                </td>
                <td className="td"><StatutBadge statut={r.statut} /></td>
                <td className="td text-slate-600">{r.assigneNom ?? <span className="text-slate-400">–</span>}</td>
                <td className={`td whitespace-nowrap tabular-nums ${r.prochaineAction && r.prochaineAction <= todayIso() ? "font-semibold text-amber-700" : "text-slate-600"}`}>
                  {dateFr(r.prochaineAction)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </BulkDeleteForm>

      <div className="mt-3 flex items-center justify-between text-sm text-slate-600">
        <span>{total.toLocaleString("fr-FR")} logement{total > 1 ? "s" : ""}</span>
        <div className="flex items-center gap-2">
          {page > 1 && <Link className="btn" href={`/logements${toQuery(sp, { page: String(page - 1) })}`}>Précédent</Link>}
          <span>Page {page} / {pages}</span>
          {page < pages && <Link className="btn" href={`/logements${toQuery(sp, { page: String(page + 1) })}`}>Suivant</Link>}
        </div>
      </div>
    </>
  );
}
