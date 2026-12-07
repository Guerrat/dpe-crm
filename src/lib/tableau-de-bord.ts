/**
 * Indicateurs du tableau de bord : où en sont les logements, ce que l'équipe a fait sur la période,
 * et ce qui arrive de l'ADEME. Tout est calculé en base, à la demande (pas de table d'agrégats).
 *
 * Périmètre : logements à jour (pas remplacés par un DPE plus récent), éventuellement d'une zone.
 * Les activités, elles, comptent aussi sur les DPE remplacés depuis : c'est le travail de l'équipe.
 * Les dates d'activité sont lues à l'heure de Paris.
 */
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { STATUTS, TYPES_ACTIVITE } from "./labels";
import { niveauSql } from "./potentiel";

export const PERIODES = [
  { value: 7, label: "7 derniers jours" },
  { value: 30, label: "30 derniers jours" },
  { value: 90, label: "3 derniers mois" },
  { value: 365, label: "12 derniers mois" },
] as const;
export const PERIODE_DEFAUT = 30;
export const SEMAINES = 12;

/** Le parcours commercial, dans l'ordre ; les autres statuts sont des sorties. */
export const PARCOURS = ["nouveau", "a_contacter", "contacte", "interesse", "rdv", "estimation", "mandat_signe"] as const;
const EN_COURS = ["contacte", "interesse", "rdv", "estimation"];
const HORS_PROSPECTION = ["opposition", "pas_interesse", "mandat_signe", "mandat_perdu"];

export interface ParamsTdb {
  /** Date du jour à Paris (AAAA-MM-JJ). */
  aujourdHui: string;
  /** Nombre de jours de la période, aujourd'hui compris. */
  jours: number;
  zoneId: number | null;
}

export interface TableauDeBord {
  debut: string;
  kpis: {
    recus: number;
    prioritaires: number;
    prioritairesNonContactes: number;
    aRelancer: number;
    mandats: number;
    nonAssignes: number;
  };
  /** Pour chaque statut : logements qui y sont aujourd'hui, et logements qui y sont passés sur la période. */
  statuts: { statut: string; actuel: number; periode: number }[];
  membres: {
    id: number;
    nom: string;
    assignes: number;
    actions: number;
    rdv: number;
    estimations: number;
    mandats: number;
    aRelancer: number;
  }[];
  /** DPE reçus par semaine (du lundi), les plus anciennes d'abord, semaines vides comprises. */
  semaines: { lundi: string; recus: number; prioritaires: number }[];
  /** Par zone active (seulement sans filtre de zone). */
  zones: { id: number; nom: string; logements: number; prioritaires: number; enCours: number; mandats: number }[];
}

const jour = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const moinsJours = (d: string, n: number) => iso(jour(d) - n * 86_400_000);
/** Lundi de la semaine d'une date. */
export function lundiDe(d: string): string {
  const jourSemaine = (new Date(jour(d)).getUTCDay() + 6) % 7; // 0 = lundi
  return moinsJours(d, jourSemaine);
}

const liste = (valeurs: readonly string[]) => sql.join(valeurs.map((v) => sql`${v}`), sql`, `);
const dateParis = (col: SQL) => sql`(${col} at time zone 'Europe/Paris')::date`;

export async function tableauDeBord(db: Db, p: ParamsTdb): Promise<TableauDeBord> {
  const debut = moinsJours(p.aujourdHui, p.jours - 1);
  const zone = (alias: string) =>
    p.zoneId === null
      ? sql`true`
      : sql`exists (select 1 from logement_zones x where x.numero_dpe = ${sql.raw(alias)}.numero_dpe and x.zone_id = ${p.zoneId})`;
  // Logements à jour du périmètre.
  const actifs = sql`logements.remplace_par is null and ${zone("logements")}`;
  const prioritaire = niveauSql("prioritaire", p.aujourdHui);
  // Activités de la période sur un logement de la zone (alias a, jointes à logements).
  // Y compris sur un DPE remplacé depuis : le travail fait reste compté quand le propriétaire
  // fait refaire son DPE (fréquent juste après un mandat).
  const activitesPeriode = sql`from activites a join logements on logements.numero_dpe = a.numero_dpe
    where ${dateParis(sql`a.created_at`)} >= ${debut} and ${zone("logements")}`;
  const passages = (statut: string) =>
    sql`count(distinct a.numero_dpe) filter (where a.nouveau_statut = ${statut})::int`;

  const [kpis] = (
    await db.execute<TableauDeBord["kpis"]>(sql`
      select
        count(*) filter (where logements.date_reception >= ${debut})::int as "recus",
        count(*) filter (where ${prioritaire})::int as "prioritaires",
        count(*) filter (where ${prioritaire} and logements.statut in ('nouveau', 'a_contacter'))::int as "prioritairesNonContactes",
        count(*) filter (where logements.prochaine_action <= ${p.aujourdHui} and logements.statut <> 'opposition')::int as "aRelancer",
        count(*) filter (where logements.assigne_a is null and logements.statut not in (${liste(HORS_PROSPECTION)}))::int as "nonAssignes",
        (select ${passages("mandat_signe")} ${activitesPeriode}) as "mandats"
      from logements
      where ${actifs}`)
  ).rows;

  const actuels = (
    await db.execute<{ statut: string; n: number }>(sql`
      select logements.statut, count(*)::int as n from logements where ${actifs} group by logements.statut`)
  ).rows;
  const passes = (
    await db.execute<{ statut: string; n: number }>(sql`
      select a.nouveau_statut as statut, count(distinct a.numero_dpe)::int as n
      ${activitesPeriode} and a.nouveau_statut is not null
      group by a.nouveau_statut`)
  ).rows;
  const statuts = STATUTS.map((s) => ({
    statut: s.value,
    actuel: actuels.find((r) => r.statut === s.value)?.n ?? 0,
    periode: passes.find((r) => r.statut === s.value)?.n ?? 0,
  }));

  const types = TYPES_ACTIVITE.map((t) => t.value);
  const membres = (
    await db.execute<TableauDeBord["membres"][number]>(sql`
      select u.id, u.nom,
        (select count(*)::int from logements where logements.assigne_a = u.id and ${actifs}
           and logements.statut not in (${liste(HORS_PROSPECTION)})) as "assignes",
        (select count(*)::int ${activitesPeriode} and a.user_id = u.id and a.type in (${liste(types)})) as "actions",
        (select ${passages("rdv")} ${activitesPeriode} and a.user_id = u.id) as "rdv",
        (select ${passages("estimation")} ${activitesPeriode} and a.user_id = u.id) as "estimations",
        (select ${passages("mandat_signe")} ${activitesPeriode} and a.user_id = u.id) as "mandats",
        (select count(*)::int from logements where logements.assigne_a = u.id and ${actifs}
           and logements.prochaine_action <= ${p.aujourdHui} and logements.statut <> 'opposition') as "aRelancer"
      from users u
      where u.actif
      order by u.nom`)
  ).rows;

  const premierLundi = moinsJours(lundiDe(p.aujourdHui), 7 * (SEMAINES - 1));
  const parSemaine = (
    await db.execute<{ lundi: string; recus: number; prioritaires: number }>(sql`
      select to_char(date_trunc('week', logements.date_reception), 'YYYY-MM-DD') as lundi,
        count(*)::int as recus,
        count(*) filter (where ${prioritaire})::int as prioritaires
      from logements
      where ${actifs} and logements.date_reception >= ${premierLundi}
      group by 1`)
  ).rows;
  const semaines = Array.from({ length: SEMAINES }, (_, i) => {
    const lundi = iso(jour(premierLundi) + i * 7 * 86_400_000);
    const r = parSemaine.find((s) => s.lundi === lundi);
    return { lundi, recus: r?.recus ?? 0, prioritaires: r?.prioritaires ?? 0 };
  });

  const zones =
    p.zoneId !== null
      ? []
      : (
          await db.execute<TableauDeBord["zones"][number]>(sql`
            select z.id, z.nom,
              count(logements.numero_dpe)::int as "logements",
              count(logements.numero_dpe) filter (where ${prioritaire})::int as "prioritaires",
              count(logements.numero_dpe) filter (where logements.statut in (${liste(EN_COURS)}))::int as "enCours",
              count(logements.numero_dpe) filter (where logements.statut = 'mandat_signe')::int as "mandats"
            from zones z
            left join logement_zones x on x.zone_id = z.id
            left join logements on logements.numero_dpe = x.numero_dpe and logements.remplace_par is null
            where z.actif
            group by z.id, z.nom
            order by z.nom`)
        ).rows;

  return { debut, kpis, statuts, membres, semaines, zones };
}
