import { getDb } from "@/db";
import { getCurrentUser } from "@/lib/dal";
import { JEU_LABEL, STATUT_LABEL, todayIso } from "@/lib/labels";
import { listSelect, orderFor, parseFilters, whereFor } from "@/lib/logements-query";
import { NIVEAU_LABEL, niveauDe } from "@/lib/potentiel";

const COLONNES: [string, (r: Awaited<ReturnType<typeof rowsFor>>[number]) => unknown][] = [
  ["numero_dpe", (r) => r.numeroDpe],
  ["logement", (r) => JEU_LABEL[r.jeu]],
  ["date_reception", (r) => r.dateReception],
  ["type", (r) => r.type],
  ["typologie", (r) => r.typologie],
  ["surface_m2", (r) => r.surfaceM2],
  ["etiquette_dpe", (r) => r.etiquetteDpe],
  ["etiquette_ges", (r) => r.etiquetteGes],
  ["adresse", (r) => r.adresse],
  ["complement", (r) => r.complement],
  ["etage", (r) => r.etage],
  ["residence", (r) => r.residence],
  ["code_postal", (r) => r.codePostal],
  ["commune", (r) => r.commune],
  ["zones", (r) => r.zonesNoms],
  ["distance_km", (r) => r.distanceKm],
  ["statut", (r) => STATUT_LABEL[r.statut] ?? r.statut],
  ["potentiel", (r) => r.score],
  ["niveau", (r) => (r.score === null ? "" : NIVEAU_LABEL[niveauDe(r.score)])],
  ["assigne_a", (r) => r.assigneNom],
  ["prochaine_relance", (r) => r.prochaineAction],
  ["remplace_par", (r) => r.remplacePar],
  ["methode_dpe", (r) => r.methodeDpe],
  ["cout_annuel_eur", (r) => r.coutAnnuelEur],
  ["energie_chauffage", (r) => r.energieChauffage],
  ["lat", (r) => r.lat],
  ["lon", (r) => r.lon],
];

async function rowsFor(sp: URLSearchParams, userId: number) {
  const record: Record<string, string | string[]> = {};
  for (const k of new Set(sp.keys())) {
    const v = sp.getAll(k);
    record[k] = v.length > 1 ? v : v[0];
  }
  const db = await getDb();
  const f = parseFilters(record);
  return listSelect(db).where(whereFor(f, userId)).orderBy(...orderFor(f));
}

const cell = (v: unknown) => {
  if (v === null || v === undefined) return "";
  const s = typeof v === "number" ? v.toString().replace(".", ",") : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Export CSV (séparateur « ; », BOM UTF-8 pour Excel) avec les mêmes filtres que la liste. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Non autorisé", { status: 401 });
  const rows = await rowsFor(new URL(request.url).searchParams, user.id);
  const lines = [COLONNES.map(([h]) => h).join(";"), ...rows.map((r) => COLONNES.map(([, f]) => cell(f(r))).join(";"))];
  return new Response("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="logements-${todayIso()}.csv"`,
    },
  });
}
