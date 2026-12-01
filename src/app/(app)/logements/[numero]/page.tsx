import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { activites, logementZones, logements, users, zones } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { ACTIVITE_LABEL, dateFr, JEU_LABEL, STATUTS, TYPES_ACTIVITE } from "@/lib/labels";
import { addActivite, updateSuivi } from "@/app/actions/logements";
import { Etiquette, StatutBadge } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Fiche logement" };

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-sm">{children ?? <span className="text-slate-400">–</span>}</dd>
    </div>
  );
}

export default async function LogementPage({ params }: PageProps<"/logements/[numero]">) {
  await requireUser();
  const { numero } = await params;
  const db = await getDb();
  const [l] = await db.select().from(logements).where(eq(logements.numeroDpe, numero));
  if (!l) notFound();

  const [historique, rattachements, membres] = await Promise.all([
    db
      .select({ id: activites.id, type: activites.type, contenu: activites.contenu, createdAt: activites.createdAt, auteur: users.nom })
      .from(activites)
      .leftJoin(users, eq(users.id, activites.userId))
      .where(eq(activites.numeroDpe, numero))
      .orderBy(desc(activites.id)),
    db
      .select({ nom: zones.nom, distanceKm: logementZones.distanceKm })
      .from(logementZones)
      .innerJoin(zones, eq(zones.id, logementZones.zoneId))
      .where(eq(logementZones.numeroDpe, numero)),
    db.select({ id: users.id, nom: users.nom }).from(users).where(eq(users.actif, true)).orderBy(users.nom),
  ]);

  const carte =
    l.lat !== null && l.lon !== null
      ? `https://www.openstreetmap.org/?mlat=${l.lat}&mlon=${l.lon}#map=19/${l.lat}/${l.lon}`
      : null;

  return (
    <>
      <Link href="/logements" className="text-sm text-sky-800 hover:underline">← Logements</Link>

      <div className="mt-2 mb-5 flex flex-wrap items-start gap-4">
        <Etiquette value={l.etiquetteDpe} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight">{l.adresse ?? "Adresse inconnue"}</h1>
          <p className="text-sm text-slate-600">
            {[
              // L'ADEME met souvent 0 par défaut : on n'affiche l'étage que s'il est renseigné.
              (l.etage ?? 0) > 0 ? `Étage ${l.etage}` : null,
              l.complement,
              l.residence,
            ]
              .filter(Boolean)
              .join(" · ") || "Pas de complément d'adresse"}
          </p>
        </div>
        <StatutBadge statut={l.statut} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          {/* Suivi */}
          {/* La clé force un nouveau formulaire après enregistrement : React réinitialise les formulaires
              après une action, et un <select> reviendrait sinon à sa valeur initiale. */}
          <form
            key={`${l.statut}|${l.assigneA ?? ""}|${l.prochaineAction ?? ""}`}
            action={updateSuivi.bind(null, numero)}
            className="card grid gap-3 sm:grid-cols-4"
          >
            <h2 className="text-sm font-semibold sm:col-span-4">Suivi</h2>
            <label className="label">
              Statut
              <select name="statut" defaultValue={l.statut} className="input">
                {STATUTS.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </label>
            <label className="label">
              Assigné à
              <select name="assigneA" defaultValue={l.assigneA ?? ""} className="input">
                <option value="">Personne</option>
                {membres.map((m) => (
                  <option key={m.id} value={m.id}>{m.nom}</option>
                ))}
              </select>
            </label>
            <label className="label">
              Prochaine relance
              <input type="date" name="prochaineAction" defaultValue={l.prochaineAction ?? ""} className="input" />
            </label>
            <div className="flex items-end">
              <SubmitButton className="btn-primary w-full" pendingLabel="Enregistrement…">Enregistrer</SubmitButton>
            </div>
            {l.statut === "opposition" && (
              <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-4">
                Opposition enregistrée : ce logement ne doit plus être contacté. Il est masqué des listes par défaut.
              </p>
            )}
          </form>

          {/* Nouvelle activité */}
          <form action={addActivite.bind(null, numero)} className="card flex flex-col gap-3">
            <h2 className="text-sm font-semibold">Ajouter une action</h2>
            <div className="flex flex-col gap-3 sm:flex-row">
              <select name="type" className="input sm:w-48" defaultValue="note">
                {TYPES_ACTIVITE.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
              <textarea name="contenu" required rows={2} placeholder="Ce qui a été fait, la réponse obtenue…" className="input flex-1" />
            </div>
            <div className="flex justify-end">
              <SubmitButton pendingLabel="Ajout…">Ajouter</SubmitButton>
            </div>
          </form>

          {/* Historique */}
          <section className="card">
            <h2 className="mb-3 text-sm font-semibold">Historique</h2>
            {historique.length === 0 ? (
              <p className="text-sm text-slate-500">Aucune action pour l’instant.</p>
            ) : (
              <ol className="flex flex-col gap-3">
                {historique.map((a) => (
                  <li key={a.id} className="border-l-2 border-slate-200 pl-3">
                    <div className="text-xs text-slate-500">
                      <span className="font-medium text-slate-700">{ACTIVITE_LABEL[a.type] ?? a.type}</span>
                      {" · "}
                      {dateFr(a.createdAt)}
                      {a.auteur && ` · ${a.auteur}`}
                    </div>
                    <p className="whitespace-pre-wrap text-sm">{a.contenu}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        {/* DPE */}
        <aside className="card h-fit">
          <h2 className="mb-3 text-sm font-semibold">Diagnostic</h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Info label="N° DPE"><span className="font-mono text-xs">{l.numeroDpe}</span></Info>
            <Info label="Logement">{JEU_LABEL[l.jeu]}</Info>
            <Info label="Reçu le">{dateFr(l.dateReception)}</Info>
            <Info label="Valide jusqu’au">{dateFr(l.dateFinValidite)}</Info>
            <Info label="Type"><span className="capitalize">{l.type}</span></Info>
            <Info label="Typologie">{l.typologie}</Info>
            <Info label="Surface">{l.surfaceM2 ? `${l.surfaceM2.toLocaleString("fr-FR")} m²` : null}</Info>
            <Info label="Construction">{l.anneeConstruction ?? l.periodeConstruction}</Info>
            <Info label="Étiquette énergie"><Etiquette value={l.etiquetteDpe} /></Info>
            <Info label="Étiquette climat"><Etiquette value={l.etiquetteGes} /></Info>
            <Info label="Consommation">{l.consoKwhepM2An !== null ? `${l.consoKwhepM2An} kWhEP/m²/an` : null}</Info>
            <Info label="Émissions">{l.gesKgco2M2An !== null ? `${l.gesKgco2M2An} kgCO₂/m²/an` : null}</Info>
            <Info label="Code postal">{l.codePostal}</Info>
            <Info label="Commune">{l.commune}</Info>
            <Info label="Zones">
              {rattachements.length
                ? rattachements
                    .map((z) => (z.distanceKm !== null ? `${z.nom} (${z.distanceKm.toLocaleString("fr-FR")} km)` : z.nom))
                    .join(", ")
                : null}
            </Info>
            <Info label="Fiabilité adresse">
              {l.scoreBan !== null ? `${Math.round(l.scoreBan * 100)} %` : l.localisation === "code_postal" ? "Non géocodée" : null}
            </Info>
            {l.remplace && <Info label="Remplace le DPE"><span className="font-mono text-xs">{l.remplace}</span></Info>}
            {l.remplacePar && (
              <Info label="Remplacé par">
                <Link href={`/logements/${l.remplacePar}`} className="font-mono text-xs text-sky-800 hover:underline">{l.remplacePar}</Link>
              </Info>
            )}
          </dl>
          {carte && (
            <a href={carte} target="_blank" rel="noreferrer" className="btn mt-4 w-full">
              Voir sur la carte
            </a>
          )}
        </aside>
      </div>
    </>
  );
}
