"use client";

import { useActionState } from "react";
import { saveAcquereur } from "@/app/actions/acquereurs";
import type { DonneesAcquereur } from "@/lib/acquereurs";
import { ETIQUETTES, TYPES_RECHERCHE } from "@/lib/labels";

const PILULE =
  "flex cursor-pointer items-center gap-2 rounded-full border-2 border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-600 transition hover:border-slate-300 has-[:checked]:border-sky-400 has-[:checked]:bg-sky-100 has-[:checked]:text-sky-800 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-sky-100";

export function AcquereurForm({
  id,
  initial,
  membres,
  zones,
}: {
  id: number | null;
  initial: DonneesAcquereur;
  membres: { id: number; nom: string }[];
  zones: { id: number; nom: string }[];
}) {
  const [state, action, pending] = useActionState(saveAcquereur.bind(null, id), undefined);
  // React vide le formulaire après chaque action : en cas d'erreur, on réaffiche la saisie.
  const v = state?.erreur ? state.valeurs : undefined;
  const k = JSON.stringify(v ?? initial);
  const val = (cle: keyof DonneesAcquereur) => {
    if (v) return (v[cle] as string | undefined) ?? "";
    const x = initial[cle];
    return x === null || x === undefined ? "" : String(x);
  };
  const coche = (cle: "types" | "etiquettes" | "zoneIds", valeur: string, toutParDefaut: boolean) => {
    if (v) return ((v[cle] as string[] | undefined) ?? []).includes(valeur);
    const liste = (initial[cle] as (string | number)[]).map(String);
    return liste.length === 0 ? toutParDefaut : liste.includes(valeur);
  };

  return (
    <form key={k} action={action} className="card flex flex-col gap-5">
      <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="mb-3 text-sm font-semibold">Contact</legend>
        <label className="label">
          Nom
          <input name="nom" required maxLength={120} defaultValue={val("nom")} placeholder="Ex. Famille Durand" className="input" />
        </label>
        <label className="label">
          Téléphone
          <input name="telephone" type="tel" maxLength={40} defaultValue={val("telephone")} className="input" />
        </label>
        <label className="label">
          E-mail
          <input name="email" type="email" defaultValue={val("email")} className="input" />
        </label>
        <label className="label">
          Conseiller
          <select name="conseillerId" defaultValue={val("conseillerId")} className="input">
            <option value="">Personne</option>
            {membres.map((m) => (
              <option key={m.id} value={m.id}>{m.nom}</option>
            ))}
          </select>
        </label>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-semibold">Recherche</legend>
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-bold text-slate-600">Type</span>
          {TYPES_RECHERCHE.map((t) => (
            <label key={t.value} className={PILULE}>
              <input type="checkbox" name="types" value={t.value} defaultChecked={coche("types", t.value, true)} className="sr-only" />
              {t.label}
            </label>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <label className="label">
            Surface min. (m²)
            <input name="surfaceMin" inputMode="numeric" defaultValue={val("surfaceMin")} className="input" />
          </label>
          <label className="label">
            Surface max. (m²)
            <input name="surfaceMax" inputMode="numeric" defaultValue={val("surfaceMax")} className="input" />
          </label>
          <label className="label">
            Pièces
            <select name="piecesMin" defaultValue={val("piecesMin")} className="input">
              <option value="">Indifférent</option>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>{n} et plus</option>
              ))}
            </select>
          </label>
          <label className="label">
            Terrain min. (m²)
            <input name="terrainMin" inputMode="numeric" defaultValue={val("terrainMin")} placeholder="Maisons" className="input" />
          </label>
          <label className="label">
            Budget max. (€)
            <input name="budgetMax" inputMode="numeric" defaultValue={val("budgetMax")} className="input" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="etiquettesEnvoyees" value="1" />
          <span className="mr-1 text-xs font-bold text-slate-600">Étiquettes DPE acceptées</span>
          {ETIQUETTES.map((e) => (
            <label key={e} className={PILULE}>
              <input type="checkbox" name="etiquettes" value={e} defaultChecked={coche("etiquettes", e, true)} className="sr-only" />
              {e}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-semibold">Secteur</legend>
        <p className="text-xs text-slate-500">Zones ou codes postaux : un logement de l’un ou de l’autre convient. Rien de coché : partout.</p>
        {zones.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {zones.map((z) => (
              <label key={z.id} className={PILULE}>
                <input type="checkbox" name="zoneIds" value={z.id} defaultChecked={coche("zoneIds", String(z.id), false)} className="sr-only" />
                {z.nom}
              </label>
            ))}
          </div>
        )}
        <label className="label sm:max-w-md">
          Codes postaux
          <input name="codesPostaux" defaultValue={v ? val("codesPostaux") : initial.codesPostaux.join(", ")} placeholder="Ex. 33000, 33110" className="input" />
        </label>
      </fieldset>

      <label className="label">
        Notes
        <textarea name="notes" rows={3} maxLength={2000} defaultValue={val("notes")} placeholder="Ce qui compte pour lui : calme, transports, travaux acceptés…" className="input" />
      </label>

      <p className="rounded-[18px] bg-abricot px-4 py-2.5 text-sm text-[#7a4a00]">
        <strong>Données personnelles.</strong> Ne notez que ce qui sert à la recherche, jamais d’informations sur la santé,
        la situation familiale ou les revenus au-delà du budget. Supprimez la fiche quand la recherche est terminée, et au plus
        tard trois ans après le dernier contact.
      </p>

      {state?.erreur && <p className="rounded-[18px] bg-[#fde4e2] px-4 py-2.5 text-sm text-[#9b2c24]">{state.erreur}</p>}
      {state?.ok && <p className="rounded-[18px] bg-[#dcf0e1] px-4 py-2.5 text-sm text-[#1f6337]">Recherche enregistrée.</p>}
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? "Enregistrement…" : id === null ? "Créer l’acquéreur" : "Enregistrer"}
        </button>
      </div>
    </form>
  );
}
