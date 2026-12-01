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
          className={`rounded-md px-3 py-1.5 text-sm font-medium ${
            i.active ? "bg-sky-100 text-sky-800" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
