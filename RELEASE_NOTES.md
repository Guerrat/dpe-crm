# Notes de version

Ce qui change pour l'équipe, lot par lot. Le plus récent en haut.
Un lot est « non publié » tant qu'il n'est pas fusionné dans `main` et déployé sur https://dpe-crm.vercel.app.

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
