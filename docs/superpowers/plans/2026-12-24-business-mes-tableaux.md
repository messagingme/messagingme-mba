# Le Business ouvre « Mes tableaux », quatre tableaux au plus

Demande de Julien, 2026-12-24 : « Oui, les ouvrir », en réponse à la question des tableaux de bord personnalisés, que la page
Tarifs promet au Business depuis le 2026-10-27 et que le code réservait à l'Entreprise.
Spec : `docs/superpowers/specs/2026-10-27-offre-business-design.md`, lot 2, « Mes tableaux ».

## Ce que le lot fait

- Une fonction d'offre `tableaux` (Business et Entreprise) : la route des tableaux, les compteurs `/stats/workflow/*` et les
  cinq outils MCP de Mes tableaux. `performance_lab` garde la Synthèse et l'écran d'analyse des conversations (Entreprise).
- Une limite `Limites.tableaux` : 4 en Business, sans limite en Entreprise, 0 là où la fonction est fermée. Elle refuse la
  création seule (402 `plan_limit_reached`), dans l'insertion du magasin : l'écran, l'outil MCP et le CSM y passent tous. Un
  espace descendu de l'Entreprise garde ses tableaux et les modifie.
- L'écran dit combien de tableaux il reste, avant qu'on en compose un de trop.
- La page Tarifs dit « 4 tableaux de bord personnalisés », marqués `data-fonction` et `data-offre`, donc tenus par un test.

Hors du lot : le plafond mensuel de l'analyse d'une Entreprise (`todo.md`).

## Méthode de livraison

En direct, puis UNE relecture indépendante du diff : la production emprunte ces gardes d'offre, mais le changement est petit,
réversible, et vérifiable par des tests. Aucun espace n'est en Business à ce jour.

L'essai réel qui clôt le lot : passer la SANDBOX en Business, ouvrir Performance Lab > Mes tableaux, en enregistrer quatre, et
voir le cinquième refusé avec sa phrase, à l'écran comme depuis Claude.

## Tests

- `tests/integration/tableaux-limite.integration.test.ts` : le cinquième refusé, la place rendue, un espace au-dessus qui
  modifie, le voisin qui ne compte pas.
- `tests/offres.test.ts`, `tests/offres-fonctions.test.ts` : la grille, les refus, la garde de chaque route.
- `tests/workflow-reports.test.ts`, `tests/mcp-performance-lab.test.ts` : le 402 de la route et le refus de l'outil.
- `web/lib/offre.test.ts` : une API d'avant garde les tableaux à l'Entreprise. `web/e2e/analytics-mes-tableaux.spec.ts` : les
  trois formules à l'écran.

## Déploiement

`migration=aucune`. Un seul push : la console neuve sait lire l'ancienne API (`apiSansTableaux`), puis l'API et les workers, puis
le plugin.
