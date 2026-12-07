# Notes de version

Ce qui change pour l'équipe, lot par lot. Le plus récent en haut.
Un lot est « non publié » tant qu'il n'est pas fusionné dans `main` et déployé sur https://dpe-crm.vercel.app.

---

## Lot 4 : tableau de bord (non publié)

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

## Lot 3 : score de potentiel expliqué (non publié)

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

## Lot 2 : un DPE plus parlant (non publié)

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

## Lot 1 : suivi commercial et conformité (non publié)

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
