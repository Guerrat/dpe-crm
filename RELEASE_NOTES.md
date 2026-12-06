# Notes de version

Ce qui change pour l'équipe, lot par lot. Le plus récent en haut.
Un lot est « non publié » tant qu'il n'est pas fusionné dans `main` et déployé sur https://dpe-crm.vercel.app.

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
