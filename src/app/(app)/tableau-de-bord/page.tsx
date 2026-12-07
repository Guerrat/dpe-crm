import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db";
import { zones as tableZones } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { dateFr, STATUT_LABEL, todayIso } from "@/lib/labels";
import { toQuery } from "@/lib/query-string";
import { PARCOURS, PERIODE_DEFAUT, PERIODES, tableauDeBord } from "@/lib/tableau-de-bord";
import { PageTitle, StatutBadge } from "@/components/ui";

export const metadata: Metadata = { title: "Tableau de bord" };

const premier = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const nombre = (n: number) => n.toLocaleString("fr-FR");
const SORTIES = ["a_surveiller", "pas_interesse", "mandat_perdu", "opposition"];

function Tuile({ href, valeur, titre, aide }: { href: string; valeur: number; titre: string; aide: string }) {
  return (
    <Link href={href} className="card flex flex-col gap-1 transition hover:border-sky-200 hover:bg-sky-50/40">
      <span className="font-display text-4xl font-semibold tabular-nums text-slate-900">{nombre(valeur)}</span>
      <span className="font-bold">{titre}</span>
      <span className="text-sm text-slate-500">{aide}</span>
    </Link>
  );
}

export default async function TableauDeBordPage({ searchParams }: PageProps<"/tableau-de-bord">) {
  await requireUser();
  const sp = await searchParams;
  const jours = PERIODES.find((p) => String(p.value) === premier(sp.periode))?.value ?? PERIODE_DEFAUT;
  const db = await getDb();
  const zonesList = await db.select({ id: tableZones.id, nom: tableZones.nom }).from(tableZones).orderBy(tableZones.nom);
  const zone = zonesList.find((z) => String(z.id) === premier(sp.zone)) ?? null;
  const aujourdHui = todayIso();
  const t = await tableauDeBord(db, { aujourdHui, jours, zoneId: zone?.id ?? null });

  // Liens vers la liste, avec la zone choisie.
  const liste = (params: Record<string, string>) => `/logements${toQuery({}, { ...params, zone: zone ? String(zone.id) : null })}`;
  const periodeLabel = PERIODES.find((p) => p.value === jours)!.label.toLowerCase();

  const parcours = t.statuts.filter((s) => (PARCOURS as readonly string[]).includes(s.statut));
  const sorties = t.statuts.filter((s) => SORTIES.includes(s.statut));
  const maxParcours = Math.max(1, ...parcours.map((s) => s.actuel));
  const maxSemaine = Math.max(1, ...t.semaines.map((s) => s.recus));
  const iMax = t.semaines.findIndex((s) => s.recus === maxSemaine);
  const totalSemaines = t.semaines.reduce((n, s) => n + s.recus, 0);

  return (
    <>
      <PageTitle sub={`Du ${dateFr(t.debut)} à aujourd’hui · ${zone ? `zone ${zone.nom}` : "toutes les zones"}`}>
        Tableau de bord
      </PageTitle>

      <form method="get" className="mb-5 flex flex-wrap items-end gap-3">
        <label className="label min-w-48">
          Période
          <select name="periode" defaultValue={String(jours)} className="input">
            {PERIODES.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
        </label>
        <label className="label min-w-48">
          Zone
          <select name="zone" defaultValue={zone ? String(zone.id) : ""} className="input">
            <option value="">Toutes</option>
            {zonesList.map((z) => (
              <option key={z.id} value={z.id}>{z.nom}</option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn-primary">Afficher</button>
      </form>

      <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tuile href={liste({ depuis: t.debut })} valeur={t.kpis.recus} titre={t.kpis.recus > 1 ? "DPE reçus" : "DPE reçu"} aide={`Sur les ${periodeLabel}`} />
        <Tuile
          href={liste({ niveau: "prioritaire", tri: "potentiel" })}
          valeur={t.kpis.prioritaires}
          titre={t.kpis.prioritaires > 1 ? "Prioritaires" : "Prioritaire"}
          aide={`Dont ${nombre(t.kpis.prioritairesNonContactes)} pas encore contacté${t.kpis.prioritairesNonContactes > 1 ? "s" : ""}`}
        />
        <Tuile
          href={liste({ relance: "1" })}
          valeur={t.kpis.aRelancer}
          titre="À relancer"
          aide={t.kpis.aRelancer ? "Relances arrivées à échéance" : "Aucune relance en attente"}
        />
        <Tuile
          href={liste({ statut: "mandat_signe" })}
          valeur={t.kpis.mandats}
          titre={t.kpis.mandats > 1 ? "Mandats signés" : "Mandat signé"}
          aide={`Sur les ${periodeLabel}`}
        />
      </div>

      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        {/* Parcours : où en sont les logements aujourd'hui, et ce qui a bougé sur la période */}
        <section className="card">
          <h2 className="text-lg">Où en sont les logements</h2>
          <p className="mb-4 text-sm text-slate-500">Nombre de logements à chaque étape aujourd’hui, et passages sur la période.</p>
          <div aria-hidden="true" className="mb-1 grid grid-cols-[9.5rem_1fr_4.5rem] gap-3 px-1 text-xs font-bold uppercase tracking-wide text-slate-500">
            <span>Étape</span>
            <span>Aujourd’hui</span>
            <span className="text-right">Période</span>
          </div>
          <ol className="flex flex-col gap-2.5">
            {parcours.map((s) => (
              <li key={s.statut}>
                <Link
                  href={liste({ statut: s.statut })}
                  className="grid grid-cols-[9.5rem_1fr_4.5rem] items-center gap-3 rounded-[14px] px-1 py-0.5 transition hover:bg-slate-50"
                  title={`${STATUT_LABEL[s.statut]} : ${s.actuel} aujourd’hui, ${s.periode} passage${s.periode > 1 ? "s" : ""} sur la période`}
                >
                  <span><StatutBadge statut={s.statut} /></span>
                  <span className="flex items-center gap-2">
                    <span
                      className="h-3 rounded-r-[4px] bg-sky-600"
                      style={{ width: `${(s.actuel / maxParcours) * 100}%`, minWidth: s.actuel ? 3 : 0 }}
                    />
                    <span className="text-sm font-bold tabular-nums text-slate-800">{nombre(s.actuel)}</span>
                  </span>
                  <span className="text-right text-xs tabular-nums text-slate-500">
                    {s.periode ? `+${nombre(s.periode)}` : "–"}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
          <p className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-sm text-slate-600">
            <span className="font-bold text-slate-700">Sorties</span>
            {sorties.map((s) => (
              <Link key={s.statut} href={liste({ statut: s.statut, ...(s.statut === "opposition" ? { opposition: "1" } : {}) })} className="hover:underline">
                {STATUT_LABEL[s.statut]} <span className="font-bold tabular-nums">{nombre(s.actuel)}</span>
              </Link>
            ))}
          </p>
        </section>

        {/* Arrivées : DPE reçus par semaine (une seule série, le titre la nomme) */}
        <section className="card flex flex-col">
          <h2 className="text-lg">DPE reçus par semaine</h2>
          <p className="mb-4 text-sm text-slate-500">
            Les {t.semaines.length} dernières semaines · {nombre(totalSemaines)} DPE, quelle que soit la période choisie.
          </p>
          <div className="relative flex min-h-44 flex-1 items-end gap-[2px] border-b border-slate-200" role="img" aria-label="Histogramme des DPE reçus par semaine ; le détail est dans le tableau ci-dessous.">
            {t.semaines.map((s, i) => {
              const etiquette = i === iMax || i === t.semaines.length - 1;
              return (
                <div
                  key={s.lundi}
                  className="group flex h-full flex-1 flex-col items-center justify-end"
                  title={`Semaine du ${dateFr(s.lundi)} : ${s.recus} DPE reçu${s.recus > 1 ? "s" : ""}, dont ${s.prioritaires} prioritaire${s.prioritaires > 1 ? "s" : ""}`}
                >
                  {etiquette && s.recus > 0 && (
                    <span className="mb-1 text-xs font-bold tabular-nums text-slate-700">{nombre(s.recus)}</span>
                  )}
                  <span
                    className="w-full max-w-6 rounded-t-[4px] bg-sky-600 transition group-hover:bg-sky-700"
                    style={{ height: `${(s.recus / maxSemaine) * 85}%`, minHeight: s.recus ? 3 : 0 }}
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-1.5 flex justify-between text-xs text-slate-500">
            <span>{dateFr(t.semaines[0].lundi).slice(0, 5)}</span>
            <span>Semaine du {dateFr(t.semaines.at(-1)!.lundi).slice(0, 5)}</span>
          </div>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer font-bold text-slate-600">Voir le tableau</summary>
            <table className="mt-2 w-full">
              <thead>
                <tr><th className="th pl-0">Semaine du</th><th className="th text-right">Reçus</th><th className="th pr-0 text-right">Prioritaires</th></tr>
              </thead>
              <tbody>
                {t.semaines.map((s) => (
                  <tr key={s.lundi} className="border-t border-slate-100">
                    <td className="td pl-0">{dateFr(s.lundi)}</td>
                    <td className="td text-right tabular-nums">{s.recus}</td>
                    <td className="td pr-0 text-right tabular-nums">{s.prioritaires}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </section>
      </div>

      {/* Équipe */}
      <section className="card mb-5">
        <h2 className="text-lg">Par membre</h2>
        <p className="mb-3 text-sm text-slate-500">
          Portefeuille et relances : aujourd’hui. Actions, rendez-vous, estimations et mandats : sur les {periodeLabel}.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead>
              <tr>
                <th className="th pl-0">Membre</th>
                <th className="th text-right" title="Logements assignés, encore en prospection">Portefeuille</th>
                <th className="th text-right" title="Notes, appels, courriers, visites et e-mails">Actions</th>
                <th className="th text-right">Rendez-vous</th>
                <th className="th text-right">Estimations</th>
                <th className="th text-right">Mandats</th>
                <th className="th pr-0 text-right">À relancer</th>
              </tr>
            </thead>
            <tbody>
              {t.membres.map((m) => (
                <tr key={m.id} className="border-t border-slate-100">
                  <td className="td pl-0 font-bold">
                    <Link href={liste({ assigne: String(m.id) })} className="hover:text-sky-800 hover:underline">{m.nom}</Link>
                  </td>
                  <td className="td text-right tabular-nums">{nombre(m.assignes)}</td>
                  <td className="td text-right tabular-nums">{nombre(m.actions)}</td>
                  <td className="td text-right tabular-nums">{nombre(m.rdv)}</td>
                  <td className="td text-right tabular-nums">{nombre(m.estimations)}</td>
                  <td className={`td text-right tabular-nums ${m.mandats ? "font-bold text-[#24573a]" : ""}`}>{nombre(m.mandats)}</td>
                  <td className={`td pr-0 text-right tabular-nums ${m.aRelancer ? "font-bold text-sky-700" : ""}`}>{nombre(m.aRelancer)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-slate-600">
          <Link href={liste({ assigne: "personne" })} className="font-bold hover:underline">
            {nombre(t.kpis.nonAssignes)} logement{t.kpis.nonAssignes > 1 ? "s" : ""} en prospection sans personne assignée
          </Link>
        </p>
      </section>

      {/* Zones (vue d'ensemble seulement) */}
      {t.zones.length > 0 && (
        <section className="card">
          <h2 className="mb-3 text-lg">Par zone</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px]">
              <thead>
                <tr>
                  <th className="th pl-0">Zone</th>
                  <th className="th text-right">Logements</th>
                  <th className="th text-right">Prioritaires</th>
                  <th className="th text-right" title="Contacté, intéressé, rendez-vous ou estimation proposée">En cours</th>
                  <th className="th pr-0 text-right">Mandats signés</th>
                </tr>
              </thead>
              <tbody>
                {t.zones.map((z) => (
                  <tr key={z.id} className="border-t border-slate-100">
                    <td className="td pl-0 font-bold">
                      <Link href={`/tableau-de-bord${toQuery({ periode: String(jours), zone: String(z.id) })}`} className="hover:text-sky-800 hover:underline">
                        {z.nom}
                      </Link>
                    </td>
                    <td className="td text-right tabular-nums">{nombre(z.logements)}</td>
                    <td className="td text-right tabular-nums">{nombre(z.prioritaires)}</td>
                    <td className="td text-right tabular-nums">{nombre(z.enCours)}</td>
                    <td className="td pr-0 text-right tabular-nums">{nombre(z.mandats)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
