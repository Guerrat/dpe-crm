# DPE CRM

Application de suivi des logements (appartements et maisons) qui viennent de faire un **diagnostic de performance énergétique**. Les DPE sont récupérés chaque jour dans les données ouvertes de l'ADEME, autour de villes choisies et dans un rayon donné. L'équipe suit ensuite chaque logement : statut, personne assignée, date de relance et historique des actions.

## Fonctionnalités

- **Zones** : une ville et un rayon en km. Les homonymes (« Saint-Denis ») sont proposés au choix.
- **Synchronisation quotidienne** depuis l'API DPE de l'ADEME : jeux `dpe03existant` (logements existants) et `dpe02neuf` (logements neufs).
  - Requête par rayon autour du centre de la commune.
  - Requête de repli par code postal pour les DPE sans coordonnées (environ 6 % des existants, 26 % des neufs).
  - Si l'ADEME n'a rien republié (une fois par semaine environ), le passage s'arrête après deux petites requêtes.
- **Liste des logements**, avec des filtres combinables : zone, statut, personne assignée, type, existant ou neuf, étiquette, date de réception, recherche libre. On y trouve aussi les compteurs par statut, la vue « À relancer » et l'export CSV (compatible Excel).
- **Fiche logement** :
  - les données du DPE et un lien vers la carte ;
  - le suivi : statut, assignation, date de relance ;
  - l'historique des actions : notes, appels, courriers, visites, e-mails, et les changements de statut et d'assignation, enregistrés automatiquement.
- **Équipe** : des comptes par e-mail et mot de passe, avec deux rôles. Un administrateur gère les zones, la synchro et l'équipe ; un membre fait le suivi.
- **Statuts commerciaux**, du premier contact au mandat : nouveau, à contacter, contacté, intéressé, rendez-vous, estimation proposée, mandat signé, à surveiller, pas intéressé, mandat perdu, opposition.
- Le statut **Opposition** masque le logement des listes par défaut. Il sert aux personnes qui ne veulent pas être contactées.
- **DPE refaits** : quand l'ADEME publie un DPE qui en remplace un autre, le nouveau reprend le suivi de l'ancien (statut, assignation, relance), une seule fois et avec une trace dans l'historique. Une opposition est toujours reprise. Les DPE remplacés sont masqués des listes par défaut.
- **Énergie et travaux** sur la fiche : coût annuel estimé, énergie et type de chauffage, isolation (murs, fenêtres, toiture, plancher). Les passoires (F, G) portent un bandeau avec le calendrier d'interdiction de location de la loi Climat. Un chauffage électrique calculé avec un ancien coefficient (2,3 ou 1,9, contre 1,7 en 2027) est signalé : son étiquette peut être meilleure aujourd'hui.
- **DPE « via l'immeuble »** : les DPE d'appartement déduits de celui de l'immeuble, sans visite du logement, sont signalés et peuvent être masqués. Un filtre par énergie de chauffage complète la liste, la carte et l'export.
- **Score de potentiel** (0 à 100, trois niveaux) : il est calculé à partir de l'âge du DPE, de la visite du logement, de la loi Climat, d'un DPE refait, des travaux à prévoir et des échanges en cours. Chaque point est expliqué sur la fiche, et la liste peut être triée et filtrée par potentiel. Le score décrit le logement, pas ses occupants.
- **Tableau de bord** : chiffres clés (DPE reçus, prioritaires, relances, mandats), répartition par étape du parcours, DPE reçus par semaine, et suivi par membre et par zone. La période et la zone se choisissent.
- **Terrain et prix du quartier** sur la fiche : surface de la parcelle cadastrale (IGN), prix médian au m² des ventes autour (DVF), fourchette indicative pour la surface du DPE, ventes les plus proches et ventes passées sur la même parcelle.
- **Acquéreurs** : la recherche de chaque acquéreur (type, surface, pièces, terrain, étiquettes, secteur, budget) est comparée aux logements repérés. Les biens qui correspondent sont classés par pertinence, et chaque fiche logement liste les acquéreurs intéressés.
- **Liens utiles** sur la fiche : DPE officiel (observatoire ADEME), plan, cadastre (cartes.gouv.fr), bâtiment (RNB), risques (Géorisques). Ce sont de simples liens : aucune adresse n'y figure.

## Pile technique

- Next.js 16 (App Router, server actions) et Tailwind CSS 4.
- Drizzle ORM sur Postgres. En production, Neon via le Marketplace Vercel. En local, PGlite (Postgres en WASM), sans rien à installer.
- Sessions par cookie signé avec `jose` ; mots de passe hachés avec scrypt (`node:crypto`).
- Vercel Cron pour la synchro quotidienne ; Vitest pour les tests.

## Lancer en local

```bash
npm install
npm run dev
```

Ouvrir http://localhost:3000. Au premier lancement, la page `/setup` crée le compte administrateur. La base locale est dans `./data/pglite`, qui n'est pas versionné : supprimez ce dossier pour repartir de zéro.

Autres commandes :

```bash
npm test             # tests (API ADEME simulée, base PGlite en mémoire)
npm run lint
npm run typecheck
npm run db:generate  # après une modification de src/db/schema.ts : crée la migration SQL dans drizzle/
```

## Déployer sur Vercel

1. Pousser le projet sur GitHub et l'importer dans Vercel (le framework Next.js est détecté).
2. Dans **Storage**, ajouter une base **Neon** (Marketplace) et la relier au projet. Vercel injecte alors `DATABASE_URL`, et en général `DATABASE_URL_UNPOOLED`.
3. Dans **Settings → Environment Variables**, ajouter :
   - `SESSION_SECRET` : `openssl rand -base64 32` ;
   - `CRON_SECRET` : au moins 16 caractères, sans espaces.
4. Déployer. Le script `build` applique les migrations (`scripts/migrate.ts`) avant `next build`.
5. Ouvrir l'URL de production, puis `/setup` pour créer le compte administrateur, ajouter les zones et lancer une première synchro depuis l'écran **Synchro**.

### Synchronisation planifiée

- `vercel.json` déclare un cron quotidien sur `/api/cron/sync` à 5 h UTC.
- Vercel appelle cette route en GET avec `Authorization: Bearer <CRON_SECRET>`. Sans le bon secret, elle répond 401.
- Sur le plan Hobby, un cron tourne au plus une fois par jour, avec une précision d'une heure. C'est suffisant, puisque l'ADEME republie ses données chaque semaine.
- Les fonctions Vercel sont limitées à 300 s. Une synchro s'arrête donc proprement après `SYNC_BUDGET_SECONDS` (240 s par défaut), avec le statut « partielle », et reprend au passage suivant.
- Un verrou en base empêche deux synchros simultanées, par exemple le cron et le bouton.

## Données et limites à connaître

- **Fraîcheur** : l'API ADEME est mise à jour une fois par semaine. Un DPE apparaît donc 1 à 8 jours après son dépôt.
- **Adresses** : environ 14 % des DPE existants ont une adresse peu fiable (score BAN < 0,5). Le champ « étage » vaut souvent 0 par défaut : l'app ne l'affiche que s'il est renseigné. Le complément d'adresse est une saisie libre du diagnostiqueur.
- **Estimations** : le coût annuel et l'isolation sont ceux, conventionnels, du DPE, pas la consommation réelle des occupants.
- **Nouveaux champs** : quand on ajoute des champs ADEME, `CHAMPS_ADEME_VERSION` (dans `src/lib/sync.ts`) est incrémenté et la synchro relit d'elle-même, par lots de 100, les DPE déjà en base. Ni leur suivi ni leur date de mise à jour ne changent.
- **Ventes (DVF)** : cinq dernières années seulement, avec plusieurs mois de retard ; ni l'Alsace-Moselle ni Mayotte. On ne garde que les ventes d'un seul logement. Les ventes d'une commune sont téléchargées à la première fiche ouverte, puis gardées 60 jours. Ce sont des repères, pas une estimation. La licence interdit de réidentifier les personnes et de laisser les moteurs de recherche indexer ces données.
- **Cadastre** : la parcelle est cherchée sous les coordonnées du DPE, ou la plus proche à environ 15 m si le point tombe sur la rue.
- **Adresses non localisées par l'ADEME** (environ 17 % des DPE existants fin 2026, souvent un code postal mal saisi) : l'app les cherche dans la Base adresse nationale, via le géocodeur de la Géoplateforme de l'IGN (`GEOCODAGE_URL`), pendant la synchro et à l'ouverture de la fiche. La position n'est gardée que si la rue et le numéro qui la précède sont ceux saisis, dans le même département ; sinon seulement la commune (pour les prix). Une seule recherche par DPE, refaite si l'ADEME le republie.
- **Acquéreurs (RGPD)** : ce sont des données personnelles de clients. On ne garde que ce qui sert à la recherche, et on supprime la fiche quand la recherche est terminée.
- **Pas de propriétaire** : les données ouvertes ne contiennent ni nom ni coordonnées.
- **RGPD** : une adresse précise (étage, porte) permet d'identifier l'occupant. Toute prospection doit l'informer et respecter son droit d'opposition (statut « Opposition »). À valider avec votre DPO avant la mise en production.

## Organisation du code

```
src/
  db/schema.ts           schéma Drizzle (une source pour Postgres et PGlite)
  db/index.ts            connexion : Postgres si DATABASE_URL, sinon PGlite
  lib/ademe.ts           clients HTTP : API DPE (pagination, nouveaux essais) et géocodage des villes
  lib/sync.ts            synchronisation : version des jeux, repères par zone, budget de temps, verrou
  lib/logements-query.ts filtres de la liste (partagés avec l'export CSV)
  lib/dpe-regles.ts      règles métier : loi Climat, coefficient de l'électricité, méthode du DPE
  lib/potentiel.ts       score de potentiel : barème, raisons, et même calcul en SQL pour le tri
  lib/tableau-de-bord.ts indicateurs du tableau de bord (requêtes SQL)
  lib/cadastre.ts        parcelle sous un point (API Carto de l'IGN)
  lib/dvf.ts             ventes DVF : chargement par commune, repères de prix, ventes proches
  lib/geocodage.ts       adresses non localisées par l'ADEME : recherche et vérification (Géoplateforme)
  lib/acquereurs.ts      matching acquéreurs et logements : règle, préfiltre SQL, formulaire
  lib/session.ts, dal.ts sessions et contrôle d'accès
  app/actions/*          server actions (suivi, acquéreurs, zones, synchro, équipe, connexion)
  app/(app)/*            pages protégées : logements, fiche, carte, acquéreurs, tableau de bord, zones, synchro, équipe
  app/api/cron/sync      route appelée par Vercel Cron
  app/api/export         export CSV
drizzle/                 migrations SQL générées
tests/                   tests de la synchro, du rattrapage, des filtres, des règles métier, des liens, du cadastre, de DVF et du matching
RELEASE_NOTES.md         ce qui change pour l'équipe, lot par lot
```
