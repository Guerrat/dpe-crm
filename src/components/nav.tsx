"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

export function Nav({ isAdmin }: { isAdmin: boolean }) {
  const path = usePathname();
  const relance = useSearchParams().get("relance") === "1";
  const items = [
    { href: "/logements", label: "Logements", active: path.startsWith("/logements") && !relance },
    { href: "/logements?relance=1", label: "À relancer", active: path === "/logements" && relance },
    { href: "/carte", label: "Carte", active: path === "/carte" },
    { href: "/acquereurs", label: "Acquéreurs", active: path.startsWith("/acquereurs") },
    { href: "/tableau-de-bord", label: "Tableau de bord", active: path === "/tableau-de-bord" },
    { href: "/zones", label: "Zones", active: path === "/zones" },
    { href: "/synchro", label: "Synchro", active: path === "/synchro" },
    ...(isAdmin ? [{ href: "/equipe", label: "Équipe", active: path === "/equipe" }] : []),
  ];
  return (
    <nav className="flex flex-wrap gap-1">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          className={`rounded-full px-4 py-2 text-sm transition ${
            i.active ? "bg-sky-100 font-bold text-sky-800" : "font-medium text-slate-600 hover:bg-slate-100"
          }`}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
