import Link from "next/link";
import { Suspense } from "react";
import { Nav } from "@/components/nav";
import { LogoMaison } from "@/components/logo";
import { requireUser } from "@/lib/dal";
import { logout } from "@/app/actions/auth";

function initiales(nom: string) {
  return nom
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((m) => m[0]!.toUpperCase())
    .join("");
}

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  return (
    <>
      <header className="sticky top-0 z-20 bg-gradient-to-b from-slate-50 from-60% to-slate-50/0 px-4 pt-4 pb-3">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-2 rounded-[28px] bg-white/95 py-2 pr-3 pl-4 shadow-[0_8px_24px_rgba(120,70,40,0.10)] backdrop-blur">
          <Link href="/logements" className="flex items-center gap-2.5 text-slate-900">
            <LogoMaison />
            <span className="font-display text-xl font-semibold">DPE CRM</span>
          </Link>
          <Suspense>
            <Nav isAdmin={user.role === "admin"} />
          </Suspense>
          <form action={logout} className="ml-auto flex items-center gap-3 text-sm">
            <span className="flex items-center gap-2 font-bold text-slate-700">
              <span
                aria-hidden="true"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-abricot text-sm font-bold text-[#7a4a00]"
              >
                {initiales(user.nom)}
              </span>
              <span className="hidden sm:inline">{user.nom}</span>
            </span>
            <button type="submit" className="rounded-full px-3 py-1.5 font-bold text-slate-500 transition hover:bg-slate-100 hover:text-slate-700">
              Se déconnecter
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 pt-7 pb-12">{children}</main>
    </>
  );
}
