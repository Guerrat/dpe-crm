"use client";

import { useRef, useState } from "react";
import { deleteLogements } from "@/app/actions/logements";
import { SubmitButton } from "@/components/submit-button";

/**
 * Enveloppe le tableau des logements : cases à cocher (name="numero"), case « tout
 * sélectionner » (data-select-all) et barre d'action de suppression.
 * Le tableau reste rendu côté serveur ; ce composant ne gère que la sélection.
 */
export function BulkDeleteForm({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  const form = useRef<HTMLFormElement>(null);
  const [count, setCount] = useState(0);

  if (!enabled) return <>{children}</>;

  const lignes = () => [...(form.current?.querySelectorAll<HTMLInputElement>('input[name="numero"]') ?? [])];
  const caseTout = () => form.current?.querySelector<HTMLInputElement>("input[data-select-all]");

  function majCompteur() {
    const toutes = lignes();
    const cochees = toutes.filter((c) => c.checked).length;
    const tout = caseTout();
    if (tout) {
      tout.checked = cochees > 0 && cochees === toutes.length;
      tout.indeterminate = cochees > 0 && cochees < toutes.length;
    }
    setCount(cochees);
  }

  function onChange(e: React.FormEvent<HTMLFormElement>) {
    const cible = e.target as HTMLInputElement;
    if ("selectAll" in cible.dataset) lignes().forEach((c) => (c.checked = cible.checked));
    majCompteur();
  }

  function toutDeselectionner() {
    lignes().forEach((c) => (c.checked = false));
    majCompteur();
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    const message =
      `Supprimer définitivement ${count} logement${count > 1 ? "s" : ""} ?\n\n` +
      "Leur suivi et leur historique seront effacés. Cette action est irréversible " +
      "(une synchro ultérieure peut toutefois les réimporter, sans leur historique).";
    if (count === 0 || !window.confirm(message)) e.preventDefault();
  }

  return (
    <form
      ref={form}
      onChange={onChange}
      onSubmit={onSubmit}
      action={async (fd) => {
        await deleteLogements(fd);
        setCount(0);
      }}
    >
      <div
        className={`mb-2 flex min-h-10 flex-wrap items-center gap-3 rounded-md px-3 py-1.5 text-sm ${
          count ? "bg-red-50 text-red-900 ring-1 ring-red-200" : "text-slate-500"
        }`}
      >
        {count === 0 ? (
          <span>Cochez des logements pour les supprimer.</span>
        ) : (
          <>
            <span className="font-medium">
              {count} logement{count > 1 ? "s" : ""} sélectionné{count > 1 ? "s" : ""}
            </span>
            <button type="button" onClick={toutDeselectionner} className="text-red-800 underline-offset-2 hover:underline">
              Tout désélectionner
            </button>
            <SubmitButton
              className="ml-auto inline-flex items-center rounded-md bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50"
              pendingLabel="Suppression…"
            >
              Supprimer la sélection
            </SubmitButton>
          </>
        )}
      </div>
      {children}
    </form>
  );
}
