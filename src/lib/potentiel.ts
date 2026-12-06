/**
 * Score de potentiel d'un logement (0 à 100), expliqué critère par critère.
 *
 * - Il décrit le logement et son DPE, jamais ses occupants : pas de profilage de personnes.
 * - Ce n'est pas une probabilité de vente : un ordre de priorité, à ajuster avec les résultats réels
 *   (les statuts « Mandat signé » et « Mandat perdu » permettront de le faire).
 * - Une seule règle, deux écritures : `potentiel()` en TypeScript pour afficher les raisons,
 *   `scoreSql()` pour trier et filtrer en base. Un test vérifie qu'elles donnent le même score.
 */
import { sql, type SQL } from "drizzle-orm";
import { logements } from "@/db/schema";
import { echeanceLocation, genreDpe, type GenreDpe } from "./dpe-regles";
import { STATUT_LABEL } from "./labels";

// --- Barème ------------------------------------------------------------------------------

/** Un DPE se fait juste avant une vente ou une location : plus il est récent, plus le projet est actuel. */
const FRAICHEUR = [
  { jours: 30, points: 30 },
  { jours: 90, points: 20 },
  { jours: 180, points: 10 },
];
const POINTS_GENRE: Record<GenreDpe, number> = { logement: 15, genere_immeuble: -10, immeuble: 0, etude_neuf: -10 };
const POINTS_LOCATION = { interdite: 25, passoire: 15, autre: 5 };
const POINTS_DPE_REFAIT = 10;
const POINTS_TRAVAUX = 10;
/** Coût annuel d'énergie au-delà duquel on parle de travaux à prévoir. */
const SEUIL_COUT_EUR = 3000;
const POINTS_ECHANGE = 20;
const STATUTS_ECHANGE = ["interesse", "rdv", "estimation"];

/** Statuts qui sortent le logement de la prospection : pas de score. */
const HORS_PROSPECTION: Record<string, string> = {
  opposition: "Opposition : ce logement ne doit plus être contacté.",
  pas_interesse: "Le propriétaire n’est pas intéressé.",
  mandat_signe: "Mandat signé.",
  mandat_perdu: "Mandat perdu.",
};

export const NIVEAUX = [
  { value: "prioritaire", label: "Prioritaire", min: 60 },
  { value: "a_suivre", label: "À suivre", min: 35 },
  { value: "classique", label: "Classique", min: 0 },
] as const;
export type Niveau = (typeof NIVEAUX)[number]["value"];
export const NIVEAU_LABEL: Record<string, string> = Object.fromEntries(NIVEAUX.map((n) => [n.value, n.label]));

export function niveauDe(score: number): Niveau {
  return NIVEAUX.find((n) => score >= n.min)!.value;
}

// --- Calcul expliqué ---------------------------------------------------------------------

export interface SourcePotentiel {
  statut: string;
  remplacePar: string | null;
  remplace: string | null;
  dateEtablissement: string | null;
  dateReception: string | null;
  etiquetteDpe: string | null;
  codePostal: string | null;
  methodeDpe: string | null;
  isolationEnveloppe: string | null;
  coutAnnuelEur: number | null;
}

export interface Raison {
  points: number;
  texte: string;
}

export type Potentiel =
  | { score: number; niveau: Niveau; raisons: Raison[] }
  | { score: null; horsProspection: string };

const jour = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const moinsJours = (iso: string, n: number) => new Date(jour(iso) - n * 86_400_000).toISOString().slice(0, 10);
/** Le 1er janvier de l'année du jour, pour le calendrier de la loi Climat (heure de Paris à midi : pas d'ambiguïté). */
const midi = (iso: string) => new Date(`${iso}T12:00:00+01:00`);

/** `aujourdHui` : date du jour à Paris, AAAA-MM-JJ (voir todayIso). */
export function potentiel(l: SourcePotentiel, aujourdHui: string): Potentiel {
  if (l.remplacePar) return { score: null, horsProspection: `DPE remplacé par le ${l.remplacePar} : voir le plus récent.` };
  if (HORS_PROSPECTION[l.statut]) return { score: null, horsProspection: HORS_PROSPECTION[l.statut] };

  const raisons: Raison[] = [];

  const date = l.dateEtablissement ?? l.dateReception;
  if (date) {
    const jours = Math.round((jour(aujourdHui) - jour(date)) / 86_400_000);
    const palier = FRAICHEUR.find((p) => jours <= p.jours);
    if (palier) {
      raisons.push({
        points: palier.points,
        texte:
          jours <= 0
            ? "DPE établi aujourd’hui : un DPE se fait juste avant une vente ou une location."
            : `DPE établi il y a ${jours} jour${jours > 1 ? "s" : ""} : un DPE se fait juste avant une vente ou une location.`,
      });
    } else {
      raisons.push({ points: 0, texte: "DPE de plus de six mois : le projet a peut-être déjà abouti." });
    }
  }

  const genre = genreDpe(l.methodeDpe);
  if (genre) {
    const textes: Record<GenreDpe, string> = {
      logement: "Le diagnostiqueur a visité le logement.",
      genere_immeuble: "DPE déduit de celui de l’immeuble : pas de visite, pas forcément de projet.",
      immeuble: "DPE d’un immeuble entier : à voir avec le propriétaire unique ou le syndic.",
      etude_neuf: "Logement neuf : en général vendu par le promoteur.",
    };
    raisons.push({ points: POINTS_GENRE[genre], texte: textes[genre] });
  }

  const location = echeanceLocation(l.etiquetteDpe, l.codePostal, midi(aujourdHui));
  if (location) {
    raisons.push(
      location.enVigueur
        ? {
            points: POINTS_LOCATION.interdite,
            texte: `Classé ${l.etiquetteDpe} : il ne peut plus être mis en location. Le propriétaire doit rénover ou vendre.`,
          }
        : {
            points: location.passoire ? POINTS_LOCATION.passoire : POINTS_LOCATION.autre,
            texte: `Classé ${l.etiquetteDpe} : location interdite à partir de ${location.annee}.`,
          },
    );
  }

  if (l.remplace) {
    raisons.push({ points: POINTS_DPE_REFAIT, texte: "DPE refait : le propriétaire a fait refaire son diagnostic." });
  }

  const isolationFaible = l.isolationEnveloppe === "insuffisante";
  const coutEleve = l.coutAnnuelEur !== null && l.coutAnnuelEur >= SEUIL_COUT_EUR;
  if (isolationFaible || coutEleve) {
    const pourquoi = [
      isolationFaible ? "isolation insuffisante" : null,
      coutEleve ? `≈ ${(Math.round(l.coutAnnuelEur! / 100) * 100).toLocaleString("fr-FR")} € d’énergie par an` : null,
    ].filter(Boolean);
    raisons.push({ points: POINTS_TRAVAUX, texte: `Travaux à prévoir (${pourquoi.join(", ")}) : un argument pour vendre.` });
  }

  if (STATUTS_ECHANGE.includes(l.statut)) {
    raisons.push({ points: POINTS_ECHANGE, texte: `Échange en cours (« ${STATUT_LABEL[l.statut]} »).` });
  }

  const score = Math.max(0, Math.min(100, raisons.reduce((s, r) => s + r.points, 0)));
  return { score, niveau: niveauDe(score), raisons: raisons.sort((a, b) => b.points - a.points) };
}

// --- Même règle en SQL (tri et filtres) ---------------------------------------------------

const PREFIXES_DROM = ["971", "972", "973", "974", "976"];
/** Points écrits en clair dans la requête : un paramètre serait typé texte dans un CASE. */
const n = (x: number) => sql.raw(String(Math.trunc(x)));

/**
 * Score en SQL pour une date donnée, ou NULL hors prospection.
 * Les paliers dépendant de la date (fraîcheur, loi Climat) sont calculés ici, en TypeScript,
 * avec les mêmes fonctions que `potentiel()`.
 */
export function scoreSql(aujourdHui: string): SQL<number | null> {
  const l = logements;
  const date = sql`coalesce(${l.dateEtablissement}, ${l.dateReception})`;
  const fraicheur = sql.join(
    FRAICHEUR.map((p) => sql`when ${date} >= ${moinsJours(aujourdHui, p.jours)} then ${n(p.points)}`),
    sql` `,
  );

  const methode = sql`lower(${l.methodeDpe})`;
  const genre = sql`case
    when ${l.methodeDpe} is null then 0
    when ${methode} like '%généré à partir des données dpe immeuble%' then ${n(POINTS_GENRE.genere_immeuble)}
    when ${methode} like '%étude%' then ${n(POINTS_GENRE.etude_neuf)}
    when ${methode} like '%immeuble collectif%' then ${n(POINTS_GENRE.immeuble)}
    else ${n(POINTS_GENRE.logement)} end`;

  // Loi Climat : on calcule les points de chaque étiquette pour la métropole et les DROM à cette date.
  const pointsLocation = (codePostal: string) =>
    Object.fromEntries(
      ["E", "F", "G"].map((e) => {
        const loc = echeanceLocation(e, codePostal, midi(aujourdHui));
        const pts = !loc ? 0 : loc.enVigueur ? POINTS_LOCATION.interdite : loc.passoire ? POINTS_LOCATION.passoire : POINTS_LOCATION.autre;
        return [e, pts];
      }),
    );
  const metro = pointsLocation("75001");
  const drom = pointsLocation("97400");
  const estDrom = sql`left(${l.codePostal}, 3) in (${sql.join(PREFIXES_DROM.map((p) => sql`${p}`), sql`, `)})`;
  const autreOutreMer = sql`(${l.codePostal} like '97%' or ${l.codePostal} like '98%')`;
  const casEtiquettes = (pts: Record<string, number>) =>
    sql.join(Object.entries(pts).map(([e, p]) => sql`when ${l.etiquetteDpe} = ${e} then ${n(p)}`), sql` `);
  const location = sql`case
    when ${estDrom} then (case ${casEtiquettes(drom)} else 0 end)
    when ${autreOutreMer} then 0
    else (case ${casEtiquettes(metro)} else 0 end) end`;

  const travaux = sql`case when ${l.isolationEnveloppe} = 'insuffisante' or ${l.coutAnnuelEur} >= ${n(SEUIL_COUT_EUR)}
    then ${n(POINTS_TRAVAUX)} else 0 end`;
  const echange = sql`case when ${l.statut} in (${sql.join(STATUTS_ECHANGE.map((s) => sql`${s}`), sql`, `)})
    then ${n(POINTS_ECHANGE)} else 0 end`;
  const hors = sql.join(Object.keys(HORS_PROSPECTION).map((s) => sql`${s}`), sql`, `);

  return sql<number | null>`(case
    when ${l.remplacePar} is not null or ${l.statut} in (${hors}) then null
    else greatest(0, least(100,
      (case ${fraicheur} else 0 end)
      + ${genre}
      + ${location}
      + (case when ${l.remplace} is not null then ${n(POINTS_DPE_REFAIT)} else 0 end)
      + ${travaux}
      + ${echange}))
    end)::int`;
}

/** Condition SQL « le score est dans ce niveau ». */
export function niveauSql(niveau: Niveau, aujourdHui: string): SQL {
  const i = NIVEAUX.findIndex((n) => n.value === niveau);
  const min = NIVEAUX[i].min;
  const max = i > 0 ? NIVEAUX[i - 1].min : null;
  const score = scoreSql(aujourdHui);
  return max === null ? sql`${score} >= ${n(min)}` : sql`(${score} >= ${n(min)} and ${score} < ${n(max)})`;
}
