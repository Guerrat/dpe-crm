import { LogoMaison } from "./logo";

/** Fond chaleureux des pages de connexion : formes rondes pêche et abricot. */
export function AuthShell({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-12">
      <span aria-hidden="true" className="absolute -top-32 -right-24 h-96 w-96 rounded-full bg-peche" />
      <span aria-hidden="true" className="absolute -bottom-40 -left-24 h-[28rem] w-[28rem] rounded-full bg-abricot/70" />
      <div className="relative w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <LogoMaison size={56} />
          <h1 className="font-display text-3xl font-semibold">{title}</h1>
          <p className="text-[15px] text-slate-600">{sub}</p>
        </div>
        {children}
      </div>
    </main>
  );
}
