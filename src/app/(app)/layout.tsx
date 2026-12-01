import Link from "next/link";
import { Suspense } from "react";
import { Nav } from "@/components/nav";
import { requireUser } from "@/lib/dal";
import { logout } from "@/app/actions/auth";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  return (
    <>
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5">
          <Link href="/logements" className="text-base font-semibold tracking-tight text-sky-800">
            DPE CRM
          </Link>
          <Suspense>
            <Nav isAdmin={user.role === "admin"} />
          </Suspense>
          <form action={logout} className="ml-auto flex items-center gap-3 text-sm text-slate-500">
            <span>{user.nom}</span>
            <button type="submit" className="text-slate-500 underline-offset-2 hover:underline">
              Se déconnecter
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </>
  );
}
