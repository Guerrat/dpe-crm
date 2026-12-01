"use client";

import { useActionState } from "react";
import { addMembre } from "@/app/actions/equipe";

export function MembreForm() {
  const [state, action, pending] = useActionState(addMembre, undefined);
  return (
    <form action={action} className="card flex flex-col gap-3">
      <h2 className="text-sm font-semibold">Ajouter un membre</h2>
      <div className="grid gap-3 sm:grid-cols-5">
        <label className="label">Nom<input name="nom" required className="input" /></label>
        <label className="label sm:col-span-2">E-mail<input type="email" name="email" required className="input" /></label>
        <label className="label">
          Mot de passe provisoire
          <input type="text" name="password" required minLength={10} className="input" autoComplete="off" />
        </label>
        <label className="label">
          Rôle
          <select name="role" className="input" defaultValue="membre">
            <option value="membre">Membre</option>
            <option value="admin">Administrateur</option>
          </select>
        </label>
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm">
          {state?.error && <span className="text-red-700">{state.error}</span>}
          {state?.ok && <span className="text-emerald-700">Membre ajouté. Transmettez-lui son mot de passe provisoire.</span>}
        </p>
        <button type="submit" className="btn-primary" disabled={pending}>{pending ? "…" : "Ajouter"}</button>
      </div>
    </form>
  );
}
