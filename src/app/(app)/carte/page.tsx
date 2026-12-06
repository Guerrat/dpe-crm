import type { Metadata } from "next";
import { and, count, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { logements, users, zones } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { STATUT_LABEL } from "@/lib/labels";
import { estNouveau, parseFilters, whereFor } from "@/lib/logements-query";
import { FiltresLogements, VueSwitch } from "@/components/filtres-logements";
import { PageTitle } from "@/components/ui";
import { CarteDpe, type PointDpe } from "./carte-dpe";

export const metadata: Metadata = { title: "Carte" };

/** Au-delà, la carte reste fluide mais le navigateur charge trop de données d'un coup. */
const MAX_POINTS = 5000;


export default async function CartePage({ searchParams }: PageProps<"/carte">) {
  const user = await requireUser();
  const sp = await searchParams;
  const f = parseFilters(sp);
  const db = await getDb();
  const where = whereFor(f, user.id);
  const avecCoords = and(where, isNotNull(logements.lat), isNotNull(logements.lon));

  const [rows, [{ total }], [{ sansCoords }], zonesList, membres, zonesActives] = await Promise.all([
    db
      .select({
        numero: logements.numeroDpe,
        lat: logements.lat,
        lon: logements.lon,
        adresse: logements.adresse,
        complement: logements.complement,
        etiquette: logements.etiquetteDpe,
        statut: logements.statut,
        type: logements.type,
        typologie: logements.typologie,
        surface: logements.surfaceM2,
        dateReception: logements.dateReception,
        jeu: logements.jeu,
        nouveau: estNouveau,
      })
      .from(logements)
      .where(avecCoords)
      .orderBy(desc(logements.dateReception))
      .limit(MAX_POINTS),
    db.select({ total: count() }).from(logements).where(avecCoords),
    db.select({ sansCoords: count() }).from(logements).where(and(where, isNull(logements.lat))),
    db.select({ id: zones.id, nom: zones.nom }).from(zones).orderBy(zones.nom),
    db.select({ id: users.id, nom: users.nom }).from(users).where(eq(users.actif, true)).orderBy(users.nom),
    db
      .select({ id: zones.id, nom: zones.nom, lat: zones.lat, lon: zones.lon, rayonKm: zones.rayonKm })
      .from(zones)
      .where(eq(zones.actif, true))
      .orderBy(zones.nom),
  ]);
  // Filtre sur une zone : la carte s'ouvre sur celle-ci ; sinon sur toutes les zones actives.
  const zonesCarte = /^\d+$/.test(f.zone) ? zonesActives.filter((z) => z.id === Number(f.zone)) : zonesActives;

  const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const points: PointDpe[] = rows.map((r) => ({
    numero: r.numero,
    lat: r.lat!,
    lon: r.lon!,
    adresse: r.adresse ?? "Adresse inconnue",
    complement: r.complement,
    etiquette: r.etiquette,
    statut: STATUT_LABEL[r.statut] ?? r.statut,
    description: majuscule(
      [r.type, r.typologie, r.surface ? `${Math.round(r.surface)} m²` : null, r.jeu === "neuf" ? "neuf" : null]
        .filter(Boolean)
        .join(" · "),
    ),
    dateReception: r.dateReception,
    nouveau: Boolean(r.nouveau),
  }));
  const nbNouveaux = points.filter((p) => p.nouveau).length;

  return (
    <>
      <PageTitle
        sub={
          <>
            {total.toLocaleString("fr-FR")} logement{total > 1 ? "s" : ""} sur la carte
            {nbNouveaux > 0 && <> · <span className="font-medium text-red-700">{nbNouveaux} nouveau{nbNouveaux > 1 ? "x" : ""} aujourd’hui</span></>}
            {sansCoords > 0 && ` · ${sansCoords.toLocaleString("fr-FR")} sans coordonnées (non affichés)`}
            {total > MAX_POINTS && ` · seuls les ${MAX_POINTS.toLocaleString("fr-FR")} plus récents sont affichés`}
          </>
        }
      >
        Carte des logements
      </PageTitle>
      <div className="mb-3 flex justify-end">
        <VueSwitch current="carte" sp={sp} />
      </div>
      <FiltresLogements f={f} zones={zonesList} membres={membres} basePath="/carte" />
      <CarteDpe points={points} zones={zonesCarte} />
    </>
  );
}
