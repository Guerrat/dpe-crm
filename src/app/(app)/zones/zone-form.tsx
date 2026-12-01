"use client";

import { useActionState } from "react";
import { addZone } from "@/app/actions/zones";

export function ZoneForm() {
  const [state, action, pending] = useActionState(addZone, undefined);
  // React vide le formulaire après chaque action : on réaffiche les valeurs renvoyées en cas d'erreur.
  const values = state?.ok ? undefined : state?.values;
  const k = JSON.stringify(values ?? null);

  return (
    <form action={action} className="card flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="label min-w-52 flex-1">
          Ville
          <input key={`nom-${k}`} name="nom" required defaultValue={values?.nom ?? ""} placeholder="Ex. Lyon, Villeurbanne…" className="input" />
        </label>
        <label className="label w-32">
          Rayon (km)
          <input
            key={`rayon-${k}`}
            name="rayonKm"
            type="number"
            min="0.1"
            max="100"
            step="0.1"
            defaultValue={values?.rayonKm ?? "5"}
            required
            className="input"
          />
        </label>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? "Recherche…" : "Ajouter la zone"}
        </button>
      </div>
      <p className="text-xs text-slate-500">
        Le rayon part du centre de la commune. Pour couvrir tout Paris, comptez environ 7,5 km.
      </p>
      {state?.ok && <p className="rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Zone ajoutée. Elle sera synchronisée au prochain passage.</p>}
      {state?.error && <p className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-800">{state.error}</p>}
      {state?.candidats && (
        <div className="flex flex-wrap gap-2">
          {state.candidats.map((c) => (
            <button
              key={c.codeInsee}
              type="submit"
              name="codeInsee"
              value={c.codeInsee}
              formNoValidate
              className="btn"
              disabled={pending}
            >
              {c.nom} ({c.departement}) · {c.population?.toLocaleString("fr-FR") ?? "?"} hab.
            </button>
          ))}
        </div>
      )}
    </form>
  );
}
