import Link from "next/link";
import type { Filters } from "@/lib/logements-query";
import { STATUTS } from "@/lib/labels";
import { ETIQUETTES, TYPES_BATIMENT } from "@/lib/settings";
import { toQuery, type SearchParamsRecord } from "@/lib/query-string";
import { Etiquette } from "@/components/ui";

/**
 * Filtres partagés par la liste et la carte des logements.
 * Formulaire GET : l'URL garde les filtres, on peut la partager ou passer d'une vue à l'autre.
 */
export function FiltresLogements({
  f,
  zones,
  membres,
  basePath,
  actions,
}: {
  f: Filters;
  zones: { id: number; nom: string }[];
  membres: { id: number; nom: string }[];
  basePath: "/logements" | "/carte";
  actions?: React.ReactNode;
}) {
  return (
    <form action={basePath} className="card mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6" method="get">
      {f.relance && <input type="hidden" name="relance" value="1" />}
      {f.nouveau && <input type="hidden" name="nouveau" value="1" />}
      <label className="label col-span-2">
        Recherche
        <input name="q" defaultValue={f.q} placeholder="Adresse, commune, n° DPE, complément…" className="input" />
      </label>
      <label className="label">
        Zone
        <select name="zone" defaultValue={f.zone} className="input">
          <option value="">Toutes</option>
          <option value="aucune">Aucune</option>
          {zones.map((z) => (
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
        <Link href={f.relance ? `${basePath}?relance=1` : f.nouveau ? `${basePath}?nouveau=1` : basePath} className="btn">Réinitialiser</Link>
        {actions}
        <button type="submit" className="btn-primary">Filtrer</button>
      </div>
    </form>
  );
}

/** Bascule Liste / Carte qui conserve les filtres en cours. */
export function VueSwitch({ current, sp }: { current: "liste" | "carte"; sp: SearchParamsRecord }) {
  const qs = toQuery(sp, { page: null });
  const item = (href: string, label: string, active: boolean) => (
    <Link
      href={`${href}${qs}`}
      className={`rounded-full px-4 py-1.5 text-sm font-bold transition ${active ? "bg-sky-600 text-white" : "text-slate-600 hover:bg-white"}`}
      aria-current={active ? "page" : undefined}
    >
      {label}
    </Link>
  );
  return (
    <div className="inline-flex gap-1 rounded-full bg-slate-100 p-1">
      {item("/logements", "Liste", current === "liste")}
      {item("/carte", "Carte", current === "carte")}
    </div>
  );
}
