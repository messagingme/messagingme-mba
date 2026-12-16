# Le Solo, lot 3 : la vente (plan)

> **Pour l'exécutant :** superpowers:executing-plans, tâche par tâche. Plan court et sans code.

**But :** que tout ce qui présente les offres dise le Solo, maintenant qu'il est en vente (prix posés le 2026-12-16 par
`docs/prive/offre-solo/poser-prix-solo.cjs`, la console et les refus le proposent déjà), et l'annoncer aux espaces Free.

**Spec :** [2026-12-16-offre-solo-design.md](../specs/2026-12-16-offre-solo-design.md), § « Où le Solo se vend » et
« Les textes à remettre au vrai ».

## Méthode de livraison

**En direct (Claude implémente), une relecture indépendante à la fin du lot**, parce que le lot est fait de textes et
de pages tenus par des tests de parité avec le code (vitrine, fiches d'aide, catalogue des outils), sans chemin de
paiement neuf : la production ne change que par ce qu'elle affiche. Pas de workflow (aucun balayage mécanique).

**Essai réel qui clôt la feature** : celui de la spec, par Julien sur un espace de test en Free : payer le Solo pour de
vrai (15 €), voir la console ouverte et le badge retiré, passer au Pro et relire la facture de prorata chez Stripe,
programmer la descente, puis rembourser. Inscrit dans `docs/prive/ESSAIS-REELS.md`.

## Tâches

1. **La page Tarifs** (`site/tarifs/`) : une carte Solo entre Free et Pro, ses chiffres marqués `data-offre` et ses
   fonctions `data-fonction` (celles qu'il ajoute à la Free ; le Pro n'ajoute alors plus de fonction, seulement des
   limites), le titre, la description, le chapeau, les données structurées et la FAQ (« la Free n'a pas la console » dit
   la marche du Solo). La grille passe à cinq colonnes. `tests/vitrine-pages.test.ts` suit la grille du code, Solo compris.
   Puis la page anglaise par son dictionnaire (`npm run vitrine:anglais`).
2. **Les étiquettes d'offre des outils** (`src/offres/offre-des-outils.ts`) : le Solo entre dans l'ordre ; un outil de la
   console se dit « Solo » (la plus petite offre qui l'ouvre). Régénérer ce qui les imprime (`npm run vitrine:cas`).
   🔴 La consigne du CSM les lit : prévenir la session CSM, et passer sa suite entière.
3. **Claude** : la description de `get_plan` nomme le Solo (`subscribe_pro` le fait depuis le lot 1). Régénérer la doc
   du MCP (`npm run doc:md`).
4. **L'aide et le fonctionnel** : `features.md` (section Offres), la fiche publique « Choisir mon offre » et sa jumelle
   anglaise, leurs empreintes, `npm run vitrine:aide` ; la FAQ du plugin (`scripts/plugin/faq.ts`, `npm run
   plugin:generer`, puis `vitrine:aide`), et la montée de version du plugin.
5. **L'e-mail aux espaces Free** : le texte (français, et anglais pour un administrateur en anglais) et la liste des
   destinataires, lue en base en lecture seule, remis à Julien. Rien ne part sans son accord écrit.
6. **Contrôles** : suite racine, auto-attaque, lint, puis une relecture indépendante.

## Ordre de déploiement

La vitrine part au push (Vercel). L'API (description de `get_plan`, consigne du CSM) par `deploy-scaleway` sans
migration, puis les fiches d'aide (chargées par le workflow), puis le plugin (`plugin.yml`), après l'API.
