import Link from "next/link";
import type { Filters } from "@/lib/logements-query";
import { STATUTS } from "@/lib/labels";
import { ETIQUETTES, TYPES_BATIMENT } from "@/lib/settings";
import { ENERGIES } from "@/lib/dpe-regles";
import { NIVEAUX } from "@/lib/potentiel";
import { toQuery, type SearchParamsRecord } from "@/lib/query-string";
import { Etiquette } from "@/components/ui";

/** 60.5 → "60,5" : on réaffiche la saisie comme un utilisateur français l'écrirait. */
const nombreFr = (n: number | null) => (n === null ? "" : String(n).replace(".", ","));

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
        Chauffage
        <select name="energie" defaultValue={f.energie} className="input">
          <option value="">Toutes énergies</option>
          {ENERGIES.map((e) => (
            <option key={e.value} value={e.value}>{e.label}</option>
          ))}
        </select>
      </label>
      <label className="label">
        DPE reçu depuis
        <input type="date" name="depuis" defaultValue={f.depuis} className="input" />
      </label>
      <fieldset className="label">
        <legend className="mb-1.5">Surface (m²)</legend>
        <div className="flex items-center gap-1.5">
          <input
            name="surface_min"
            defaultValue={nombreFr(f.surfaceMin)}
            inputMode="decimal"
            placeholder="min"
            aria-label="Surface minimale en m²"
            className="input px-3 text-center"
          />
          <span aria-hidden="true" className="text-slate-400">–</span>
          <input
            name="surface_max"
            defaultValue={nombreFr(f.surfaceMax)}
            inputMode="decimal"
            placeholder="max"
            aria-label="Surface maximale en m²"
            className="input px-3 text-center"
          />
        </div>
      </fieldset>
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
      <label className="label">
        Potentiel
        <select name="niveau" defaultValue={f.niveau} className="input">
          <option value="">Tous</option>
          {NIVEAUX.map((n) => (
            <option key={n.value} value={n.value}>{n.label}</option>
          ))}
        </select>
      </label>
      {basePath === "/logements" && (
        <label className="label">
          Trier par
          <select name="tri" defaultValue={f.tri} className="input">
            <option value="recent">Plus récents</option>
            <option value="potentiel">Potentiel</option>
          </select>
        </label>
      )}
      <div className="col-span-2 flex flex-wrap items-end gap-x-5 gap-y-1.5 pb-1 text-sm text-slate-600 md:col-span-3 lg:col-span-2">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="opposition" value="1" defaultChecked={f.opposition} />
          Inclure les oppositions
        </label>
        <label className="flex items-center gap-2" title="Un DPE refait remplace l’ancien : seul le plus récent est affiché par défaut.">
          <input type="checkbox" name="remplaces" value="1" defaultChecked={f.remplaces} />
          Inclure les DPE remplacés
        </label>
        <label
          className="flex items-center gap-2"
          title="Ces DPE d’appartement sont déduits du DPE de l’immeuble : le logement n’a pas forcément été visité, ce n’est pas un signe de vente."
        >
          <input type="checkbox" name="sans_immeuble" value="1" defaultChecked={f.sansImmeuble} />
          Masquer les DPE « via l’immeuble »
        </label>
      </div>
      <div className="col-span-full flex flex-wrap items-end justify-end gap-2 lg:col-span-2">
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
