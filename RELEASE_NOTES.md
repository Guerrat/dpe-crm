# Notes de version

Ce qui change pour l'équipe, lot par lot. Le plus récent en haut.
Un lot est « non publié » tant qu'il n'est pas fusionné dans `main` et déployé sur https://dpe-crm.vercel.app.

---

## Adresses retrouvées quand l'ADEME ne les localise pas (publié le 7 décembre 2026)

Branche `claude/geocodage-ban`, construite sur `main`.

### Nouveautés

- Environ un DPE sur six arrive sans position : l'ADEME n'a pas su localiser l'adresse saisie par le diagnostiqueur, souvent à cause d'un mauvais code postal (« 40 Rue Guynemer 33000 » pour 33200). Ces logements n'avaient ni terrain, ni prix du quartier (« Commune inconnue »), ni point sur la carte.
- L'application cherche maintenant elle-même ces adresses dans la Base adresse nationale :
  - **adresse retrouvée** : position, code postal corrigé, terrain, prix du quartier et point sur la carte, comme pour les autres logements ;
  - **commune seulement** : quand la rue ou le numéro ne correspondent pas, on garde la commune, ce qui donne au moins les prix de la commune.
- La fiche l'indique : « Fiabilité adresse : retrouvée par l'application (78 %) » et une mention sous la carte « Terrain et prix du quartier ».
- La recherche se fait chaque matin pendant la synchro (les plus récents d'abord), et à la première ouverture d'une fiche concernée.

### À savoir

- **Prudence** : le service d'adresses propose toujours « le plus proche », parfois une autre rue avec un bon score (« 39 Rue du Bocage » → « 39 Rue Ducau »). La position n'est donc gardée que si le nom de la rue et le numéro qui le précède sont ceux saisis, dans le même département. Sinon, seulement la commune.
- Une seule recherche par DPE. Elle est refaite si l'ADEME republie le DPE.
- Sur la base de test (55 DPE sans position) : 11 adresses retrouvées au numéro près, les 44 autres à la commune (dont 39 logements neufs d'une rue nouvelle, encore sans numéros), aucun sans commune.

### Corrections

- Carte « Terrain et prix du quartier » : « ventes d'appartements » au lieu de « ventes de appartements ».

### Technique

- Migration `0005_geocodage_app`, uniquement additive : colonnes `geocodage`, `geocodage_score` et `geocodage_le` sur `logements`.
- Géocodeur de la Géoplateforme de l'IGN (`data.geopf.fr/geocodage`, sans clé), remplaçable par `GEOCODAGE_URL`. Code : `src/lib/geocodage.ts`.
- La distance aux zones (jusque-là vide pour ces DPE, rattachés par code postal) est calculée quand la position est retrouvée.

---

## Lot 6 : acquéreurs et matching (publié le 7 décembre 2026)

Branche `claude/lot-6-acquereurs`, construite sur le lot 5.

### Nouveautés

- **Page « Acquéreurs »** dans le menu, pour tous les membres :
  - la liste des acquéreurs en recherche, avec leur recherche résumée et leur conseiller ;
  - pour chacun, le nombre de biens qui correspondent, dont les nouveaux (DPE reçus ces 7 derniers jours) et ceux déjà sous mandat ;
  - un onglet pour les acquéreurs archivés.
- **Fiche acquéreur** :
  - contact (téléphone, e-mail), conseiller et notes ;
  - la recherche : maison ou appartement, surface minimale et maximale, nombre de pièces, terrain minimal, budget, étiquettes DPE acceptées ;
  - le secteur : des zones, des codes postaux, ou les deux (l'un ou l'autre suffit). Rien de coché signifie partout.
- **Biens correspondants**, sur la fiche acquéreur, classés par **pertinence** (0 à 100) :
  - surface (50 points) : dans la fourchette, ou un peu en dehors (moins de 10 % d'écart, 20 points) ;
  - pièces (25 points) ;
  - terrain (25 points), d'après la parcelle cadastrale du lot 5.
  - À pertinence égale : les mandats signés d'abord, puis le meilleur potentiel, puis le plus récent.
  - Ce qui reste à vérifier est indiqué sous la pertinence (« Nombre de pièces inconnu », « Terrain pas encore connu »).
- **Sur la fiche logement** : une carte « N acquéreurs pour ce bien » liste les acquéreurs dont la recherche correspond. C'est un argument concret pour contacter le propriétaire.
- **Archiver** un acquéreur le retire des fiches logement. **Supprimer** l'efface définitivement, après confirmation.

### À savoir

- La pertinence mesure l'adéquation à la recherche, pas la probabilité de vente : c'est le rôle du score de potentiel.
- **Jamais proposés** : les logements en opposition, pas intéressés ou au mandat perdu, et les DPE remplacés. Les mandats signés sont proposés : on peut les présenter tout de suite.
- **Ce qui écarte un logement** : le type, le secteur, une étiquette non acceptée, une surface à plus de 10 % de la fourchette, une parcelle plus petite que le terrain demandé.
- **Pièces** : la typologie du DPE est souvent absente pour les maisons, et souvent « T1 » par défaut. Elle ne fait donc jamais écarter un logement, elle donne seulement moins de points.
- **Terrain** : la parcelle n'est connue qu'une fois la fiche du logement ouverte (lot 5). Avant, le logement est gardé avec la mention « Terrain pas encore connu ».
- **Budget** : il est affiché, mais pas comparé, car les logements repérés n'ont pas de prix. La fiche logement donne une fourchette DVF.
- **RGPD** : les acquéreurs sont des données personnelles de clients. Le formulaire le rappelle : seulement ce qui sert à la recherche, et une suppression quand elle est terminée (au plus tard trois ans après le dernier contact).

### Corrections avant fusion (relecture des six lots)

- **Tableau de bord** : le travail fait sur un DPE refait depuis (actions, rendez-vous, mandats) reste compté. Avant, il disparaissait des chiffres dès que le propriétaire faisait refaire son DPE, ce qui est fréquent juste après un mandat.
- **Zones** : supprimer une zone la retire aussi des recherches d'acquéreurs. Sinon, ces acquéreurs ne trouvaient plus aucun bien.
- **Cadastre** :
  - une mise à jour du DPE par l'ADEME n'efface plus la parcelle déjà trouvée ;
  - elle n'est relue que si le point du DPE a bougé ;
  - la recherche abandonne au bout de 8 secondes si l'IGN ne répond pas, au lieu d'attendre jusqu'à deux minutes.
- **Rattrapage ADEME** : un lot refusé par l'API n'est plus redemandé à chaque synchro.

### Technique

- Migration `0004_acquereurs`, uniquement additive : nouvelle table `acquereurs`.
- Une seule règle, `correspondance()` dans `src/lib/acquereurs.ts`, sert dans les deux sens. La requête SQL ne fait qu'écarter en base ce que la règle écarterait. Un test le vérifie sur 128 logements et cinq recherches.

---

## Lot 5 : terrain et prix du quartier (publié le 7 décembre 2026)

Branche `claude/lot-5-cadastre-dvf`, construite sur le lot 4.

### Nouveautés

Une nouvelle carte **« Terrain et prix du quartier »** apparaît sur la fiche logement. Elle se charge après le reste de la fiche, pour ne pas la ralentir.

- **Terrain** : pour une maison, la surface de la parcelle cadastrale et sa référence (section et numéro). Pour un appartement, c'est la parcelle de l'immeuble.
- **Prix médian au m²** des maisons ou des appartements vendus autour, sur les 24 derniers mois de données :
  - à moins de 500 m s'il y a au moins 8 ventes ;
  - sinon à moins de 1 km ;
  - sinon dans toute la commune.
  - L'écart affiché à côté contient la moitié des ventes.
- **Fourchette indicative** : cet écart multiplié par la surface du DPE.
- **Ventes les plus proches** (jusqu'à 8, à moins de 1 km, sur 3 ans) : date, adresse, surface, pièces, terrain pour les maisons, prix, prix au m² et distance. Quand il y en a assez, on ne garde que celles de surface proche (± 30 %).
- **Déjà vendu sur cette parcelle** : les ventes passées de la maison elle-même, ou d'autres logements du même immeuble.

### À savoir

- **Des repères, pas une estimation.** L'état, l'étage et les travaux font varier le prix. La carte le rappelle.
- **Données DVF** (DGFiP, publiées par Etalab) :
  - elles couvrent seulement les cinq dernières années, avec plusieurs mois de retard (ventes jusqu'au 31/12/2025 aujourd'hui) ;
  - elles excluent l'Alsace-Moselle et Mayotte : la carte l'indique pour ces communes ;
  - seules les ventes d'un seul logement sont retenues (avec ses dépendances) : une vente groupée ou mêlée à un local commercial n'a pas de prix au m² fiable ;
  - les prix au m² en dehors de 300 à 30 000 € sont écartés.
- **Cadastre** : la parcelle est cherchée sous le point du DPE. Si ce point tombe sur la rue, on prend la parcelle la plus proche dans un rayon d'environ 15 m. Sans coordonnées, pas de parcelle.
- **Première ouverture** d'une fiche dans une commune : les ventes de la commune sont téléchargées (une à quelques secondes). Elles sont ensuite gardées 60 jours. La parcelle, elle, est cherchée une seule fois par logement.
- **Licence DVF** : pas de réidentification des personnes, pas d'indexation par les moteurs de recherche. L'app est privée, rien n'est publié.

### Technique

- Migration `0003_cadastre_dvf`, uniquement additive :
  - nouvelles colonnes `logements.parcelle`, `surface_parcelle_m2` et `cadastre_lu_le` ;
  - nouvelles tables `dvf_ventes` et `dvf_communes`.
- Sources, sans clé d'API :
  - API Carto de l'IGN (module cadastre) ;
  - fichiers geo-dvf par commune sur files.data.gouv.fr.
  - `APICARTO_URL` et `DVF_URL` permettent de les remplacer.
- Paris, Lyon et Marseille sont publiés par arrondissement : le code est déduit du code postal si besoin.
- Code : `src/lib/cadastre.ts`, `src/lib/dvf.ts`, et la carte dans `src/app/(app)/logements/[numero]/marche-local.tsx`.

---

## Lot 4 : tableau de bord (publié le 7 décembre 2026)

Branche `claude/lot-4-tableau-de-bord`, construite sur le lot 3. Le récap par e-mail est reporté : le tableau de bord n'a besoin d'aucun service externe.

### Nouveautés

- **Page « Tableau de bord »** dans le menu, pour tous les membres. On y choisit la période (7 jours, 30 jours, 3 mois ou 12 mois) et la zone.
- **Quatre chiffres clés**, chacun cliquable vers la liste filtrée :
  - DPE reçus ;
  - logements prioritaires, dont ceux pas encore contactés ;
  - relances arrivées à échéance ;
  - mandats signés.
- **Où en sont les logements** : le nombre de logements à chaque étape du parcours, de « Nouveau » à « Mandat signé ». À côté, le nombre de logements passés par chaque étape sur la période. Les sorties (à surveiller, pas intéressé, mandat perdu, opposition) sont résumées en dessous.
- **DPE reçus par semaine** sur 12 semaines, avec le détail en tableau.
- **Par membre** :
  - portefeuille en prospection et relances à faire, à la date du jour ;
  - actions, rendez-vous, estimations et mandats, sur la période.
  - Les logements en prospection sans personne assignée sont comptés à part.
- **Par zone** : logements, prioritaires, échanges en cours et mandats signés.

### À savoir

- Un mandat ou un rendez-vous est attribué à **la personne qui a changé le statut**, pas forcément à celle qui est assignée.
- Les DPE remplacés par un plus récent ne sont pas comptés.

### Technique

- Migration `0002_statut_des_activites` :
  - elle ajoute la colonne `activites.nouveau_statut` et un index sur la date des activités ;
  - elle remplit cette colonne pour l'historique, à partir du texte « Ancien → Nouveau » déjà enregistré.
- Le code actuellement en production reste compatible. Un changement de statut fait par l'ancien code entre la migration et la mise en ligne n'aurait pas de `nouveau_statut` : quelques minutes au plus, au moment du déploiement.
- Les indicateurs sont calculés à la demande, en SQL, dans `src/lib/tableau-de-bord.ts`.

---

## Lot 3 : score de potentiel expliqué (publié le 7 décembre 2026)

Branche `claude/lot-3-score-potentiel`, construite sur le lot 2.

### Nouveautés

- **Score de potentiel** de 0 à 100 sur chaque logement, en trois niveaux : **Prioritaire** (60 et plus), **À suivre** (35 à 59) et **Classique**.
- **Les raisons sont affichées** sur la fiche, avec leurs points :

  | Critère | Points |
  |---|---|
  | DPE établi depuis moins de 30 jours / 90 jours / 6 mois (un DPE se fait juste avant une vente ou une location) | +30 / +20 / +10 |
  | Logement visité par le diagnostiqueur | +15 |
  | DPE déduit de celui de l'immeuble, ou logement neuf | −10 |
  | Classé G, donc plus louable | +25 |
  | Classé F (location interdite en 2028) / classé E (en 2034) | +15 / +5 |
  | DPE refait | +10 |
  | Travaux à prévoir : isolation insuffisante ou plus de 3 000 € d'énergie par an | +10 |
  | Échange en cours : intéressé, rendez-vous ou estimation proposée | +20 |

- **Hors prospection** : un logement en opposition, pas intéressé, au mandat signé ou perdu, ou dont le DPE a été remplacé, n'a pas de score.
- **Liste** : une colonne « Potentiel », un tri « Trier par : Potentiel » et un filtre par niveau, aussi disponible sur la carte. L'export CSV gagne deux colonnes, `potentiel` et `niveau`.

### À savoir

- Le score décrit **le logement et son DPE, jamais ses occupants**. Ce n'est pas une probabilité de vente, mais un ordre de priorité.
- Il se recalcule chaque jour : un DPE perd des points en vieillissant.
- Les critères proposés par ChatGPT qu'on ne peut pas mesurer avec des données ouvertes ont été laissés de côté : bien détenu depuis 15 ans, forte demande, potentiel de division. Le barème sera ajusté quand les statuts « Mandat signé » et « Mandat perdu » auront assez d'historique.

### Technique

- Pas de migration : le score est calculé à la volée.
- Le barème est défini dans `src/lib/potentiel.ts`. Il est écrit une fois en TypeScript, pour expliquer les raisons, et une fois en SQL, pour trier et filtrer. Un test compare les deux calculs sur 225 combinaisons de logements et à quatre dates.

---

## Lot 2 : un DPE plus parlant (publié le 7 décembre 2026)

Branche `claude/lot-2-enrichissement-ademe`, construite sur le lot 1.

### Nouveautés

- **Passoires thermiques** : un bandeau sur la fiche des logements classés F ou G, avec le calendrier de la loi Climat.
  - Métropole : G est interdit à la location depuis le 1er janvier 2025, F le sera en 2028 et E en 2034. L'interdiction vaut pour les nouveaux baux et les renouvellements.
  - Départements d'outre-mer : G en 2028 et F en 2031.
- **Carte « Énergie et travaux »** sur la fiche :
  - coût annuel estimé de l'énergie ;
  - énergie de chauffage, en installation individuelle ou collective ;
  - isolation des murs, des fenêtres, de la toiture et du plancher, de « insuffisante » à « très bonne ».
- **Étiquette à réévaluer** : un logement chauffé à l'électricité dont le DPE a été calculé avec un ancien coefficient est signalé.
  - Le coefficient de l'électricité est passé de 2,3 à 1,9 en 2026, puis à 1,7 au 1er janvier 2027.
  - L'étiquette de ces logements peut donc être meilleure aujourd'hui : c'est un argument pour le propriétaire.
- **DPE « via l'immeuble »** : certains DPE d'appartement sont déduits de celui de l'immeuble, sans visite du logement. Ils représentent 18 % des DPE publiés depuis juin 2026.
  - Ils portent une pastille dans la liste.
  - Une case « Masquer les DPE via l'immeuble » les écarte, car ils ne signalent pas une vente.
  - La fiche renvoie vers le DPE de l'immeuble quand il est connu.
- **Filtre « Chauffage »** : électricité, gaz, fioul, bois, réseau de chaleur ou charbon. Il s'applique à la liste, à la carte et à l'export.
- **Export CSV** : trois colonnes en plus, `methode_dpe`, `cout_annuel_eur` et `energie_chauffage`.

### À savoir

- Les DPE déjà en base sont complétés **automatiquement** aux synchros suivantes.
  - Ils sont relus à l'ADEME par lots de 100.
  - Ni leur suivi ni leur pastille « NEW » ne changent.
  - Jusque-là, la fiche indique que ces informations arrivent.
- Le coût annuel et l'isolation sont des **estimations conventionnelles** du DPE, pas la consommation réelle des occupants.

### Technique

- Migration `0001_enrichissement_ademe` : 11 colonnes ajoutées à `logements`, sans rien modifier ni supprimer. Le code actuellement en production reste compatible.
- La colonne `champs_ademe` donne la version des champs lus pour chaque DPE. Pour ajouter d'autres champs ADEME plus tard, il suffira d'incrémenter `CHAMPS_ADEME_VERSION` : le rattrapage se refera de lui-même.
- Les champs demandés à l'ADEME dépendent du jeu : l'API refuse toute la requête si un champ n'existe pas dans le jeu « neuf ».

---

## Lot 1 : suivi commercial et conformité (publié le 7 décembre 2026)

Branche `claude/lot-1-crm-conformite`.

### Nouveautés

- **Quatre statuts en plus**, jusqu'au mandat : « Estimation proposée », « Mandat signé », « À surveiller » et « Mandat perdu ». Les statuts existants ne changent pas.
- **DPE refaits** : quand l'ADEME publie un DPE qui en remplace un autre, le nouveau reprend le suivi de l'ancien (statut, personne assignée, relance), avec une trace dans l'historique.
  - Une opposition est toujours reprise.
  - La reprise ne se fait qu'une fois : une opposition levée à la main sur le nouveau DPE n'est pas remise par la synchro.
  - Les DPE remplacés sont masqués des listes, avec une case pour les réafficher et une pastille « Remplacé ».
  - Sur la fiche, un bandeau renvoie vers le DPE le plus récent, et un lien vers l'ancien, où reste l'historique.
- **Liens utiles sur la fiche** : DPE officiel (observatoire ADEME), plan, cadastre (cartes.gouv.fr), bâtiment (RNB) et risques (Géorisques). Aucune adresse ne figure dans ces liens.
- **Carte** : elle s'ouvre cadrée sur les zones actives et dessine leur rayon.
- **Filtre de surface** (minimum et maximum, en m²), sur la liste, la carte et l'export.
- **Rappel sur le consentement** quand on note un appel : depuis le 11 août 2026, démarcher un particulier par téléphone demande son accord préalable.
- **Fiche** : identifiant du bâtiment (RNB), dates d'import et de mise à jour des données ADEME.

### Technique

- Pas de migration.
