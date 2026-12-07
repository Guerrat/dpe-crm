import { getDb } from "@/db";
import type { Logement, VenteDvf } from "@/db/schema";
import { assurerParcelle, parcelleCourte } from "@/lib/cadastre";
import { assurerCommune, communeDvf, horsDvf, marcheLocal, prixM2, type MarcheLocal } from "@/lib/dvf";
import { assurerPosition } from "@/lib/geocodage";
import { dateFr, todayIso } from "@/lib/labels";

const nombre = (n: number) => Math.round(n).toLocaleString("fr-FR");
const euros = (n: number) => `${nombre(n)} €`;

function Carte({ children }: { children: React.ReactNode }) {
  return (
    <section className="card">
      <h2 className="mb-3 text-sm font-semibold">Terrain et prix du quartier</h2>
      {children}
    </section>
  );
}

export function MarcheLocalChargement() {
  return (
    <Carte>
      <p className="animate-pulse text-sm text-slate-500">Recherche de la parcelle et des ventes autour…</p>
    </Carte>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="mt-4 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500">{children}</p>
);

/** Parcelle (cadastre) et ventes DVF autour du logement. Chargé à part : la fiche s'affiche sans attendre. */
export async function MarcheLocalCarte({ l: lu }: { l: Logement }) {
  const db = await getDb();
  const aujourdHui = todayIso();
  // Adresse que l'ADEME n'a pas su localiser : l'app la cherche elle-même (une fois).
  const l = await assurerPosition(db, lu);
  const cadastre = await assurerParcelle(db, l);
  const commune = communeDvf(l.codeInsee, l.codePostal);

  let marche: MarcheLocal | null = null;
  let probleme: string | null = null;
  if (!commune) probleme = "Commune inconnue : impossible de chercher les ventes.";
  else if (horsDvf(commune)) probleme = "Les ventes ne sont pas publiées en Alsace-Moselle ni à Mayotte (livre foncier).";
  else {
    try {
      const c = await assurerCommune(db, commune, { aujourdHui });
      marche = await marcheLocal(db, { ...l, parcelle: cadastre.parcelle }, commune, c.derniereVente);
    } catch {
      probleme = "Les ventes n’ont pas pu être chargées (service data.gouv.fr indisponible). Réessayez plus tard.";
    }
  }

  const maison = l.type === "maison";
  const typeLabel = marche?.typeLocal === "maison" ? "maisons" : "appartements";
  const deType = typeLabel === "maisons" ? "de maisons" : "d’appartements";

  return (
    <Carte>
      <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-3">
        <div>
          <dt className="text-xs text-slate-500">{maison ? "Terrain" : "Parcelle de l’immeuble"}</dt>
          <dd className="text-sm">
            {cadastre.parcelle ? (
              <>
                <span className="font-bold">{cadastre.surfaceParcelleM2 !== null ? `${nombre(cadastre.surfaceParcelleM2)} m²` : "–"}</span>
                <span className="ml-2 text-xs text-slate-500" title={cadastre.parcelle}>
                  parcelle {parcelleCourte(cadastre.parcelle)}
                </span>
              </>
            ) : (
              <span className="text-slate-400">
                {cadastre.indisponible
                  ? "Cadastre indisponible"
                  : l.lat !== null
                    ? "Parcelle non trouvée"
                    : l.geocodage === "commune"
                      ? "Adresse retrouvée à la commune seulement"
                      : "Adresse introuvable"}
              </span>
            )}
          </dd>
        </div>
        {marche?.repere && (
          <>
            <div>
              <dt className="text-xs text-slate-500">Prix médian des {typeLabel}</dt>
              <dd className="text-sm">
                <span className="font-bold">{nombre(marche.repere.mediane)} €/m²</span>
                <span className="ml-2 text-xs text-slate-500">
                  {nombre(marche.repere.q1)} à {nombre(marche.repere.q3)}
                </span>
              </dd>
            </div>
            {marche.fourchette && (
              <div>
                <dt className="text-xs text-slate-500">Fourchette indicative ({nombre(l.surfaceM2!)} m²)</dt>
                <dd className="text-sm font-bold">
                  {euros(marche.fourchette.bas)} à {euros(marche.fourchette.haut)}
                </dd>
              </div>
            )}
          </>
        )}
      </dl>

      {marche?.repere && (
        <p className="mt-2 text-xs text-slate-500">
          {marche.repere.ventes} ventes {deType}{" "}
          {marche.repere.rayonM ? `à moins de ${nombre(marche.repere.rayonM)} m` : "dans la commune"}, depuis le{" "}
          {dateFr(marche.repere.depuis)}. La moitié des ventes se situe dans l’écart indiqué.
        </p>
      )}
      {probleme && <p className="mt-3 rounded-[18px] bg-slate-50 px-4 py-2.5 text-sm text-slate-600">{probleme}</p>}
      {marche && !marche.repere && marche.typeLocal && (
        <p className="mt-3 text-sm text-slate-500">Trop peu de ventes {deType} autour pour donner un repère de prix.</p>
      )}

      {marche && marche.memeParcelle.length > 0 && (
        <>
          <h3 className="mt-5 mb-2 text-xs text-slate-500">
            {maison ? "Déjà vendu sur cette parcelle" : "Ventes dans le même immeuble (même parcelle)"}
          </h3>
          <TableVentes ventes={marche.memeParcelle} maison={maison} />
        </>
      )}

      {marche && marche.comparables.length > 0 && (
        <>
          <h3 className="mt-5 mb-2 text-xs text-slate-500">
            Ventes {deType} les plus proches
            {marche.comparablesSurfaceProche && ` de ${nombre(l.surfaceM2!)} m² environ (± 30 %)`}
          </h3>
          <TableVentes ventes={marche.comparables} maison={maison} />
        </>
      )}

      <Note>
        Source : DVF (DGFiP), ventes publiées par Etalab
        {marche?.derniereVente ? ` jusqu’au ${dateFr(marche.derniereVente)}` : ""}. Ventes d’un seul logement, sans les ventes
        groupées. Ce sont des repères, pas une estimation : l’état, l’étage et les travaux font varier le prix. Cadastre : IGN.
        {l.geocodage === "adresse" &&
          " Adresse retrouvée par l’application : l’ADEME n’avait pas su localiser l’adresse saisie par le diagnostiqueur."}
        {l.geocodage === "commune" &&
          " Commune retrouvée par l’application : l’ADEME n’avait pas su localiser l’adresse saisie par le diagnostiqueur."}
      </Note>
    </Carte>
  );
}

function TableVentes({ ventes, maison }: { ventes: (VenteDvf & { distanceM?: number | null; memeParcelle?: boolean })[]; maison: boolean }) {
  const distance = ventes.some((v) => v.distanceM !== undefined);
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[560px]">
        <thead>
          <tr>
            <th className="th pl-1">Date</th>
            <th className="th">Adresse</th>
            <th className="th text-right">Surface</th>
            {maison && <th className="th text-right">Terrain</th>}
            <th className="th text-right">Prix</th>
            <th className="th text-right">€/m²</th>
            {distance && <th className="th pr-1 text-right">Distance</th>}
          </tr>
        </thead>
        <tbody>
          {ventes.map((v) => (
            <tr key={v.idMutation} className="border-t border-slate-100">
              <td className="td whitespace-nowrap pl-1 tabular-nums">{dateFr(v.dateMutation)}</td>
              <td className="td">
                <span className="capitalize">{v.adresse?.toLowerCase() ?? "–"}</span>
                {v.typeLocal !== (maison ? "maison" : "appartement") && (
                  <span className="ml-2 text-xs text-slate-500">{v.typeLocal}</span>
                )}
              </td>
              <td className="td whitespace-nowrap text-right tabular-nums">
                {nombre(v.surfaceBati)} m²{v.pieces ? <span className="text-slate-500"> · {v.pieces} p.</span> : null}
              </td>
              {maison && <td className="td whitespace-nowrap text-right tabular-nums">{v.surfaceTerrain ? `${nombre(v.surfaceTerrain)} m²` : "–"}</td>}
              <td className="td whitespace-nowrap text-right font-bold tabular-nums">{euros(v.prix)}</td>
              <td className="td whitespace-nowrap text-right tabular-nums">{nombre(prixM2(v))}</td>
              {distance && (
                <td className="td whitespace-nowrap pr-1 text-right tabular-nums">
                  {v.memeParcelle ? "même parcelle" : v.distanceM != null ? `${nombre(v.distanceM)} m` : "–"}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
