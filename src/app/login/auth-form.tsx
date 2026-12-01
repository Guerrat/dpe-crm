"use client";

import { useActionState } from "react";
import { login, setup } from "@/app/actions/auth";

export function AuthForm({ mode }: { mode: "login" | "setup" }) {
  const [state, action, pending] = useActionState(mode === "login" ? login : setup, undefined);
  return (
    <form action={action} className="card flex flex-col gap-4 p-6">
      {state?.error && <p className="rounded-2xl bg-red-50 px-4 py-2.5 text-sm text-red-700">{state.error}</p>}
      {mode === "setup" && (
        <label className="label">
          Nom
          <input name="nom" required className="input" autoFocus />
        </label>
      )}
      <label className="label">
        E-mail
        <input type="email" name="email" required className="input" autoComplete="username" autoFocus={mode === "login"} />
      </label>
      <label className="label">
        Mot de passe{mode === "setup" && " (10 caractères minimum)"}
        <input
          type="password"
          name="password"
          required
          minLength={mode === "setup" ? 10 : undefined}
          className="input"
          autoComplete={mode === "setup" ? "new-password" : "current-password"}
        />
      </label>
      <button type="submit" className="btn-primary mt-1 min-h-12 text-base" disabled={pending}>
        {pending ? "…" : mode === "login" ? "Se connecter" : "Créer le compte administrateur"}
      </button>
    </form>
  );
}
