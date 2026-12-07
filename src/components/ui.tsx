import { STATUT_LABEL } from "@/lib/labels";
import { NIVEAU_LABEL, niveauDe } from "@/lib/potentiel";

/** Couleurs officielles de l'étiquette énergie, de A (vert) à G (rouge). */
const ETIQUETTE_COULEUR: Record<string, string> = {
  A: "bg-[#009c6d] text-white",
  B: "bg-[#52b153] text-white",
  C: "bg-[#78bd76] text-[#1d2a20]",
  D: "bg-[#f4e70f] text-[#2f2a05]",
  E: "bg-[#f0b40f] text-[#2f2405]",
  F: "bg-[#eb8235] text-white",
  G: "bg-[#d7221f] text-white",
};

export function Etiquette({ value, size = "sm" }: { value: string | null; size?: "sm" | "md" | "lg" }) {
  if (!value) return <span className="text-slate-400">–</span>;
  const dim = { sm: "h-6 w-6 text-xs", md: "h-11 w-11 text-lg", lg: "h-14 w-14 text-2xl" }[size];
  return (
    <span
      className={`inline-flex ${dim} flex-none items-center justify-center rounded-full font-display font-semibold ${ETIQUETTE_COULEUR[value] ?? "bg-slate-200"}`}
      title={`Étiquette ${value}`}
    >
      {value}
    </span>
  );
}

/** Statuts en tons doux (palette Foyer), texte foncé pour rester lisible. */
const STATUT_COULEUR: Record<string, string> = {
  nouveau: "bg-[#fce3d6] text-[#8a3820]",
  a_contacter: "bg-[#ffeac2] text-[#7a4a00]",
  contacte: "bg-[#f0e6f4] text-[#5e3b72]",
  rdv: "bg-[#e1efe6] text-[#24573a]",
  interesse: "bg-[#dcf0e1] text-[#1f6337]",
  estimation: "bg-[#fff1c9] text-[#6b4f00]",
  // Mandat signé : seule pastille pleine, c'est la victoire de l'équipe.
  mandat_signe: "bg-[#2f7a4c] text-white",
  a_surveiller: "bg-[#e6eef7] text-[#2c4a6e]",
  pas_interesse: "bg-[#f1ebe6] text-[#6a5a4f]",
  mandat_perdu: "bg-[#ece4df] text-[#5a4a40]",
  opposition: "bg-[#fde4e2] text-[#9b2c24]",
};

export function StatutBadge({ statut }: { statut: string }) {
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold ${STATUT_COULEUR[statut] ?? "bg-slate-100 text-slate-700"}`}
    >
      {STATUT_LABEL[statut] ?? statut}
    </span>
  );
}

const NIVEAU_COULEUR: Record<string, string> = {
  prioritaire: "bg-sky-600 text-white",
  a_suivre: "bg-abricot text-[#7a4a00]",
  classique: "bg-slate-100 text-slate-600",
};

/** Score de potentiel et son niveau ; « – » hors prospection (opposition, mandat, DPE remplacé…). */
export function PotentielBadge({ score, size = "sm" }: { score: number | null; size?: "sm" | "lg" }) {
  if (score === null) {
    return <span className="text-slate-400" title="Hors prospection">–</span>;
  }
  const niveau = niveauDe(score);
  const dim = size === "lg" ? "gap-2 px-4 py-1.5 text-sm" : "gap-1.5 px-2.5 py-0.5 text-xs";
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full font-bold ${dim} ${NIVEAU_COULEUR[niveau]}`}
      title={`Potentiel ${score} sur 100`}
    >
      <span className={`font-display tabular-nums ${size === "lg" ? "text-lg" : "text-sm"}`}>{score}</span>
      {NIVEAU_LABEL[niveau]}
    </span>
  );
}

/** Pastille « NEW » : créé ou mis à jour aujourd'hui. */
export function NewBadge() {
  return (
    <span className="inline-flex flex-none rounded-full bg-sky-600 px-2 py-0.5 text-[10px] font-bold tracking-wider text-white">
      NEW
    </span>
  );
}

export function PageTitle({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="mb-5">
      <h1 className="font-display text-3xl font-semibold tracking-tight">{children}</h1>
      {sub && <p className="mt-1 text-[15px] text-slate-600">{sub}</p>}
    </div>
  );
}

/** Pertinence d'un bien pour un acquéreur (0 à 100), en barre et en chiffre. */
export function Pertinence({ valeur }: { valeur: number }) {
  return (
    <span className="inline-flex items-center gap-2" title={`Pertinence ${valeur} sur 100`}>
      <span className="h-2 w-14 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
        <span className="block h-full rounded-full bg-sky-600" style={{ width: `${valeur}%` }} />
      </span>
      <span className="font-display text-sm font-semibold tabular-nums">{valeur}</span>
    </span>
  );
}
