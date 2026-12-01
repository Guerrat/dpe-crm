import { STATUT_LABEL } from "@/lib/labels";

/** Couleurs officielles de l'étiquette énergie, de A (vert) à G (rouge). */
const ETIQUETTE_COULEUR: Record<string, string> = {
  A: "bg-[#009c6d] text-white",
  B: "bg-[#52b153] text-white",
  C: "bg-[#78bd76] text-slate-900",
  D: "bg-[#f4e70f] text-slate-900",
  E: "bg-[#f0b40f] text-slate-900",
  F: "bg-[#eb8235] text-white",
  G: "bg-[#d7221f] text-white",
};

export function Etiquette({ value, size = "sm" }: { value: string | null; size?: "sm" | "lg" }) {
  if (!value) return <span className="text-slate-400">–</span>;
  const dim = size === "lg" ? "h-10 w-10 text-xl" : "h-6 w-6 text-xs";
  return (
    <span
      className={`inline-flex ${dim} items-center justify-center rounded font-bold ${ETIQUETTE_COULEUR[value] ?? "bg-slate-200"}`}
      title={`Étiquette ${value}`}
    >
      {value}
    </span>
  );
}

const STATUT_COULEUR: Record<string, string> = {
  nouveau: "bg-sky-50 text-sky-800 ring-sky-200",
  a_contacter: "bg-amber-50 text-amber-800 ring-amber-200",
  contacte: "bg-violet-50 text-violet-800 ring-violet-200",
  rdv: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  interesse: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  pas_interesse: "bg-slate-100 text-slate-600 ring-slate-200",
  opposition: "bg-red-50 text-red-700 ring-red-200",
};

export function StatutBadge({ statut }: { statut: string }) {
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUT_COULEUR[statut] ?? ""}`}
    >
      {STATUT_LABEL[statut] ?? statut}
    </span>
  );
}

export function PageTitle({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="mb-4">
      <h1 className="text-xl font-semibold tracking-tight">{children}</h1>
      {sub && <p className="mt-0.5 text-sm text-slate-500">{sub}</p>}
    </div>
  );
}
