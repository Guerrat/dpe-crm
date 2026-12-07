import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { activites, logementZones, logements, users, zones } from "@/db/schema";
import { requireUser } from "@/lib/dal";
import { ACTIVITE_LABEL, dateFr, JEU_LABEL, RAPPEL_CONSENTEMENT_APPEL, STATUTS, todayIso, TYPES_ACTIVITE } from "@/lib/labels";
import { potentiel } from "@/lib/potentiel";
import { acquereursPour } from "@/lib/acquereurs";
import { liensExternes } from "@/lib/liens-externes";
import {
  echeanceLocation,
  etiquetteAReevaluer,
  genreDpe,
  GENRE_DPE_LABEL,
  ISOLATION_COULEUR,
} from "@/lib/dpe-regles";
import { addActivite, updateSuivi } from "@/app/actions/logements";
import { Etiquette, Pertinence, PotentielBadge, StatutBadge } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { MarcheLocalCarte, MarcheLocalChargement } from "./marche-local";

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

  const [historique, rattachements, membres, [ancienEnBase]] = await Promise.all([
    db
      .select({ id: activites.id, type: activites.type, contenu: activites.contenu, createdAt: activites.createdAt, auteur: users.nom })
      .from(activites)
      .leftJoin(users, eq(users.id, activites.userId))
      .where(eq(activites.numeroDpe, numero))
      .orderBy(desc(activites.id)),
    db
      .select({ id: zones.id, nom: zones.nom, distanceKm: logementZones.distanceKm })
      .from(logementZones)
      .innerJoin(zones, eq(zones.id, logementZones.zoneId))
      .where(eq(logementZones.numeroDpe, numero)),
    db.select({ id: users.id, nom: users.nom }).from(users).where(eq(users.actif, true)).orderBy(users.nom),
    l.remplace
      ? db.select({ numero: logements.numeroDpe }).from(logements).where(eq(logements.numeroDpe, l.remplace))
      : Promise.resolve([]),
  ]);

  const interesses = await acquereursPour(db, { ...l, zoneIds: rattachements.map((z) => z.id) });
  const liens = liensExternes(l);
  const location = echeanceLocation(l.etiquetteDpe, l.codePostal);
  const reevaluer = etiquetteAReevaluer(l);
  const genre = genreDpe(l.methodeDpe);
  const isolation = [
    ["Ensemble", l.isolationEnveloppe],
    ["Murs", l.isolationMurs],
    ["Fenêtres", l.isolationMenuiseries],
    ["Toiture", l.isolationToiture],
    ["Plancher bas", l.isolationPlancherBas],
  ].filter((x): x is [string, string] => x[1] !== null);
  const virgule = (n: number) => n.toLocaleString("fr-FR");
  const pot = potentiel(l, todayIso());

  return (
    <>
      <Link href="/logements" className="text-sm text-sky-800 hover:underline">← Logements</Link>

      {l.remplacePar && (
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[22px] bg-abricot px-5 py-3 text-sm text-[#7a4a00]">
          <span>Ce DPE a été refait depuis. Le suivi continue sur le plus récent.</span>
          <Link href={`/logements/${l.remplacePar}`} className="font-bold underline-offset-2 hover:underline">
            Ouvrir le DPE {l.remplacePar} →
          </Link>
        </p>
      )}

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

      {location?.passoire && (
        <p
          className={`mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[22px] px-5 py-3 text-sm ${
            location.enVigueur ? "bg-[#fde4e2] text-[#9b2c24]" : "bg-abricot text-[#7a4a00]"
          }`}
        >
          <strong className="font-display text-base font-semibold">Passoire thermique</strong>
          <span>{location.texte}</span>
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          {/* Suivi */}
          {/* La clé force un nouveau formulaire après enregistrement : React réinitialise les formulaires
              après une action, et un <select> reviendrait sinon à sa valeur initiale. */}
          <form
            key={`${l.statut}|${l.assigneA ?? ""}|${l.prochaineAction ?? ""}`}
            action={updateSuivi.bind(null, numero)}
            className="card grid gap-3 sm:grid-cols-[1.35fr_1fr_1fr_auto]"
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
          <form action={addActivite.bind(null, numero)} className="group card flex flex-col gap-3">
            <h2 className="text-sm font-semibold">Ajouter une action</h2>
            <div className="flex flex-col gap-3 sm:flex-row">
              <select name="type" className="input sm:w-48" defaultValue="note" aria-describedby="rappel-appel">
                {TYPES_ACTIVITE.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
              <textarea name="contenu" required rows={2} placeholder="Ce qui a été fait, la réponse obtenue…" className="input flex-1" />
            </div>
            {/* Visible seulement quand « Appel » est choisi : CSS pur, sans JavaScript. */}
            <p
              id="rappel-appel"
              className="hidden rounded-[18px] bg-abricot px-4 py-2.5 text-sm text-[#7a4a00] group-has-[option[value=appel]:checked]:block"
            >
              <strong>Consentement.</strong> {RAPPEL_CONSENTEMENT_APPEL}
            </p>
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

          {/* Terrain et prix du quartier (lot 5) : cadastre et ventes DVF, chargés après le reste de la fiche. */}
          <Suspense fallback={<MarcheLocalChargement />}>
            <MarcheLocalCarte l={l} />
          </Suspense>
        </div>

        <div className="flex flex-col gap-4">
          {/* Potentiel : score expliqué (lot 3) */}
          <section className="card h-fit">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">Potentiel</h2>
              <PotentielBadge score={pot.score} size="lg" />
            </div>
            {pot.score === null ? (
              <p className="text-sm text-slate-600">{pot.horsProspection}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {pot.raisons.map((r) => (
                  <li key={r.texte} className="flex items-start gap-3 text-sm">
                    <span
                      className={`mt-0.5 w-10 flex-none rounded-full py-0.5 text-center text-xs font-bold tabular-nums ${
                        r.points > 0 ? "bg-[#dcf0e1] text-[#1f6337]" : r.points < 0 ? "bg-[#fde4e2] text-[#9b2c24]" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {r.points > 0 ? `+${r.points}` : r.points === 0 ? "0" : `−${-r.points}`}
                    </span>
                    <span>{r.texte}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500">
              Le score décrit le logement et son DPE, pas ses occupants. C’est un ordre de priorité, pas une probabilité de vente.
            </p>
          </section>

          {/* Acquéreurs dont la recherche correspond (lot 6) */}
          {interesses.length > 0 && (
            <section className="card h-fit">
              <h2 className="mb-1 text-sm font-semibold">
                {interesses.length} acquéreur{interesses.length > 1 ? "s" : ""} pour ce bien
              </h2>
              <p className="mb-3 text-xs text-slate-500">Leur recherche correspond : un argument concret pour contacter le propriétaire.</p>
              <ul className="flex flex-col gap-2">
                {interesses.slice(0, 5).map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0">
                      <Link href={`/acquereurs/${a.id}`} className="font-bold text-sky-800 hover:underline">{a.nom}</Link>
                      <span className="block text-xs text-slate-500">
                        {[a.budgetMax !== null ? `jusqu’à ${a.budgetMax.toLocaleString("fr-FR")} €` : null, a.conseiller].filter(Boolean).join(" · ") || " "}
                      </span>
                    </span>
                    <Pertinence valeur={a.pertinence} />
                  </li>
                ))}
              </ul>
              {interesses.length > 5 && <p className="mt-2 text-xs text-slate-500">Et {interesses.length - 5} autre{interesses.length > 6 ? "s" : ""}.</p>}
            </section>
          )}

          {/* Énergie et travaux (champs ADEME du lot 2) */}
          <section className="card h-fit">
            <h2 className="mb-3 text-sm font-semibold">Énergie et travaux</h2>
            {l.champsAdeme < 2 ? (
              <p className="text-sm text-slate-500">
                Ces informations arrivent à la prochaine synchro : elle complète les DPE déjà enregistrés.
              </p>
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                  <Info label="Coût annuel estimé">
                    {l.coutAnnuelEur !== null ? `≈ ${virgule(Math.round(l.coutAnnuelEur / 10) * 10)} €/an` : null}
                  </Info>
                  <Info label="Chauffage">
                    {[l.energieChauffage, l.installationChauffage].filter(Boolean).join(" · ") || null}
                  </Info>
                  <Info label="Type de DPE">{genre ? GENRE_DPE_LABEL[genre] : null}</Info>
                  {l.dpeImmeuble && (
                    <Info label="DPE de l’immeuble">
                      <a
                        href={`https://observatoire-dpe-audit.ademe.fr/afficher-dpe/${encodeURIComponent(l.dpeImmeuble)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-xs text-sky-800 hover:underline"
                      >
                        {l.dpeImmeuble} ↗
                      </a>
                    </Info>
                  )}
                </dl>
                {genre === "genere_immeuble" && (
                  <p className="mt-3 rounded-[18px] bg-[#e6eef7] px-4 py-2.5 text-sm text-[#2c4a6e]">
                    DPE déduit de celui de l’immeuble : le logement n’a pas forcément été visité. Ce n’est pas, à lui seul,
                    un signe de mise en vente.
                  </p>
                )}

                {isolation.length > 0 && (
                  <>
                    <h3 className="mt-4 mb-2 text-xs text-slate-500">Isolation</h3>
                    <ul className="flex flex-col gap-1.5">
                      {isolation.map(([label, qualite]) => (
                        <li key={label} className="flex items-center justify-between gap-3 text-sm">
                          <span>{label}</span>
                          <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${ISOLATION_COULEUR[qualite] ?? "bg-slate-100 text-slate-700"}`}>
                            {qualite}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}

            {location && !location.passoire && (
              <p className="mt-4 text-sm text-slate-600">
                <span className="font-bold text-slate-800">Location · </span>
                {location.texte}
              </p>
            )}
            {reevaluer && (
              <p className="mt-3 rounded-[18px] bg-abricot px-4 py-2.5 text-sm text-[#7a4a00]">
                <strong>Étiquette à réévaluer.</strong> Chauffage électrique : ce DPE a été calculé avec un coefficient de{" "}
                {virgule(reevaluer.avant)} pour l’électricité, contre {virgule(reevaluer.maintenant)} aujourd’hui. Avec le calcul
                actuel, l’étiquette peut être meilleure : à vérifier sur l’observatoire de l’ADEME ou par un nouveau DPE.
              </p>
            )}
            <p className="mt-4 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500">
              Coût et isolation : estimations conventionnelles du DPE, pas la consommation réelle des occupants.
            </p>
          </section>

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
                {l.scoreBan !== null
                  ? `${Math.round(l.scoreBan * 100)} %`
                  : l.geocodage === "adresse" || l.geocodage === "commune"
                    ? `Retrouvée par l’application${l.geocodageScore !== null ? ` (${Math.round(l.geocodageScore * 100)} %)` : ""}${l.geocodage === "commune" ? ", commune seulement" : ""}`
                    : l.localisation === "code_postal"
                      ? "Non géocodée"
                      : null}
              </Info>
              {l.remplace && (
                <Info label="Remplace le DPE">
                  {/* L'historique des échanges reste sur l'ancien DPE : on y renvoie s'il est en base. */}
                  {ancienEnBase ? (
                    <Link href={`/logements/${l.remplace}`} className="font-mono text-xs text-sky-800 hover:underline">{l.remplace}</Link>
                  ) : (
                    <span className="font-mono text-xs">{l.remplace}</span>
                  )}
                </Info>
              )}
              {l.remplacePar && (
                <Info label="Remplacé par">
                  <Link href={`/logements/${l.remplacePar}`} className="font-mono text-xs text-sky-800 hover:underline">{l.remplacePar}</Link>
                </Info>
              )}
              {l.idRnb && <Info label="Bâtiment RNB"><span className="font-mono text-xs">{l.idRnb}</span></Info>}
            </dl>

            <h2 className="mt-5 mb-2 text-sm font-semibold">Liens utiles</h2>
            <ul className="flex flex-col gap-1.5">
              {liens.map((lien) => (
                <li key={lien.cle}>
                  <a
                    href={lien.href}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-3 rounded-[18px] px-3 py-2 transition hover:bg-slate-50"
                  >
                    <span className="flex flex-col">
                      <span className="text-sm font-bold text-slate-800">{lien.libelle}</span>
                      <span className="text-xs text-slate-500">{lien.aide}</span>
                    </span>
                    <span aria-hidden="true" className="ml-auto text-sky-700">↗</span>
                  </a>
                </li>
              ))}
            </ul>

            <p className="mt-4 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500">
              Source : données ouvertes de l’ADEME ({l.jeu === "neuf" ? "DPE logements neufs" : "DPE logements existants"}).
              <br />
              Importé le {dateFr(l.firstSeenAt)}
              {l.updatedAt.getTime() - l.firstSeenAt.getTime() > 60_000 && <> · données ADEME mises à jour le {dateFr(l.updatedAt)}</>}
              {l.dateModification && <> · DPE modifié le {dateFr(l.dateModification)}</>}
            </p>
          </aside>
        </div>
      </div>
    </>
  );
}
