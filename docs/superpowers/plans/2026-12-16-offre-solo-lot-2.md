# Le Solo, lot 2 : la console et les e-mails du Solo (plan)

> **Pour l'exécutant :** superpowers:executing-plans, tâche par tâche. Plan court et sans code.

**But :** que la console sache lire, vendre, faire monter et faire descendre le Solo, et que le Solo reçoive ses propres
e-mails (paiement refusé, alertes de limites). Rien n'est encore vendu : les prix Stripe du Solo restent vides jusqu'au
lot 3, et la console ne montre le Solo que quand la vue de l'offre le porte (`prixSolo` non nul, grille avec sa colonne).

**Spec :** [2026-12-16-offre-solo-design.md](../specs/2026-12-16-offre-solo-design.md). Le serveur (lots 1a et 1b) est en
production : la route `POST /offre/paiement` accepte déjà `formule`, la vue rend `prixSolo`, `abonnement.formule` et
`abonnement.descenteSolo`.

## Méthode de livraison

**En direct (Claude implémente), une relecture indépendante à la fin du lot**, parce que le lot est surtout un écran (la
page Offre), qui se juge à l'œil et exclut feature-loop, et que la partie serveur (six e-mails et leur balayage) est
petite et suit un motif existant. Ce n'est pas un balayage mécanique (pas de workflow). L'écran se vérifie dans le
navigateur sur une API simulée (les quatre états : Free avec le Solo en vente, Solo, Pro, Pro en descente programmée).

**Essai réel qui clôt le lot** : il se fait au lot 3, une fois les prix posés (un vrai paiement Solo depuis la page Offre,
la montée, la descente programmée puis annulée). Avant, la page d'une vraie Free en production ne doit pas changer.

## Tâches

1. **Les e-mails du Solo** (`src/emails-produit/catalogue.ts`, `alertes.ts`) : `paiement_refuse_solo`, et les alertes de
   limites du Solo (modèles du mois à 80 et 100 %, contacts à 80 et 100 %, contacts dépassés), en français et en anglais,
   qui disent « formule Solo » et proposent le Pro. `limitesAlertables('solo')` surveille ses limites avec ces clés ;
   `paiementRefuse` écrit au Solo au lieu de se taire. Tests : chaque clé a ses deux langues et ses variables, le balayage
   choisit la famille Solo, un paiement refusé d'un Solo émet son e-mail.
2. **La vue lue par la console** (`web/lib/offre.ts`) : `solo` dans les noms d'offres, sa colonne de grille facultative
   (absente tant qu'il n'est pas en vente), `prixSolo`, `abonnement.formule` et `abonnement.descenteSolo`. Une vue de Solo
   se lit (aujourd'hui elle rendrait `null`). Tests de lecture.
3. **Le paiement** (`web/lib/api/offre.ts`) : `payerPro` reçoit la formule.
4. **La page Offre** (`web/app/offre/page.tsx`) : une Free voit le Solo à côté du Pro quand il est en vente ; un Solo voit
   « Passer en Pro » (montée au prorata, confirmée) ; un Pro voit « Passer en Solo à l'échéance » (confirmé : ce qu'il perd,
   la date) ; une descente programmée se dit, et s'annule par l'annulation de la résiliation ; les retours `?solo=recu` et
   `?descente=programmee` se disent. Les écrans fermés lisent `offreQuiOuvre`, donc proposent le Solo seuls.
5. **La carte de l'abonnement** (`web/components/AbonnementPro.tsx`, vu aux captures) : elle ne connaissait que le Pro et
   disait « Votre abonnement Pro, 49 € » à un Solo, puis « repasse en formule Free » à un Pro en descente. Elle nomme le
   Solo et son prix de grille, et dit la descente avec un seul bouton, « Garder le Pro » (le bandeau séparé est retiré).
6. **Le numéro fourni ne suit que le Pro** (trouvé en relisant la carte, défaut du lot 1a sans victime, aucun Solo
   n'existant) : `suiteDuNumero`, `aAnnoncer` et `rendreLeNumero` prenaient tout abonnement vivant, donc un Solo avec un
   numéro aurait reçu l'e-mail « votre numéro passera à 3,50 € » ; la couverture du numéro (`etatDeLEspace`) comptait la
   fin d'un Solo. Filtre `formule = 'pro'` ; test d'intégration vu rouge sur chacune des trois mutations au banc PGlite.
7. **Contrôles** : suite racine, suite `web/`, lint de la console, `npm run aide:carte` si la barre change, e2e de la page
   Offre s'il en existe.

## Ordre de déploiement

Le serveur (tâche 1) part par `deploy-scaleway` sans migration. La console part au push (Vercel) : elle n'appelle aucune
route neuve, donc elle peut partir avant ou après. Avant le lot 3, aucune page ne change pour une vraie Free : la colonne
et les boutons du Solo ne paraissent qu'avec `prixSolo`.
