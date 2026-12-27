# Des prix dans la monnaie du client

> **Pour l'agent qui exécute :** superpowers:executing-plans, tâche par tâche, un test rouge avant chaque code.

**But** : un visiteur voit un prix rond dans sa monnaie dès le tunnel, et c'est ce montant exact qui est prélevé chaque mois.

**Demande** : Julien, 2026-12-25 (« les € c'est quand même pas la monnaie du monde entier », puis « rajoute la monnaie turque »).

**Principe** : une seule table de prix dans le code, une devise retenue par espace, et le même prix Stripe qui porte un montant par devise.
Cinq devises : euro (toute l’Europe, le Maroc, la Tunisie, les francs CFA), dollar, livre sterling, real, livre turque. Ailleurs : le dollar.

## Ce que Julien a décidé (2026-12-25)

1. **La grille** ci-dessous est validée.
2. **L'Europe entière est en euros**, zone euro ou pas, sauf le Royaume-Uni (livre sterling) et la Turquie (livre turque). Le Maroc et la
   Tunisie aussi.
3. **L'adresse IP propose la devise, et la personne peut en changer**, sous les cartes du tunnel et sur la page Offre, jusqu'à son premier
   paiement. Ce choix se montre en image avant d'être construit.

## La grille (HT)

| | Euro | Dollar | Livre sterling | Real | Livre turque |
|---|---|---|---|---|---|
| Solo, par mois | 15 | 19 | 14 | 99 | 899 |
| Pro, par mois | 49 | 59 | 45 | 329 | 2 990 |
| Utilisateur en plus (Pro) | 15 | 19 | 14 | 99 | 899 |
| 1 000 contacts en plus | 20 | 24 | 18 | 135 | 1 190 |
| Numéro fourni | 3,50 | 4,50 | 3,50 | 23 | 219 |
| Ligne de crédit, par numéro | 30 | 36 | 27 | 199 | 1 790 |
| Business, par mois | 349 | 419 | 319 | 2 299 | 20 990 |
| Utilisateur en plus (Business) | 10 | 12 | 9 | 69 | 599 |

À l'année, comme en euros : dix mois pour Solo, Pro et l'utilisateur en plus, douze mois pour les contacts.

**La règle qui l'a produite** : chaque prix rapporte au moins son équivalent en euros, après 2 % de conversion Stripe, au cours le plus
défavorable de trois relevés de la BCE.

| Pour 1 € | 31 déc. 2025 | 26 juin 2026 | 18 déc. 2026 |
|---|---|---|---|
| Dollar | 1,1750 | 1,1401 | 1,0704 |
| Livre sterling | 0,87260 | 0,86253 | 0,83648 |
| Real | 6,4364 | 5,9010 | 6,0752 |
| Livre turque | 50,4838 | 53,1573 | 55,0372 |

La livre turque a perdu 8 % en un an : ses prix ont 6 à 11 % de marge au cours du jour, d'où la relecture trimestrielle (tâche 9).

## Méthode de livraison

**Implémenteur par lot, puis une relecture du diff par lot** : la production emprunte ce chemin (paiement, webhook, montant affiché), un
abonnement pris dans une devise ne se défait pas, et le code porte des invariants invisibles (une seule devise par client Stripe).

**L'essai réel qui clôt** : la tâche 8, un vrai paiement en livres turques.

## Contraintes

- 🔴 **Le code avant Stripe.** Dès qu'un prix Stripe porte plusieurs devises, Checkout choisit seul celle du visiteur si la session n'en
  impose pas une. Ajouter les montants avant que chaque session dise sa devise ferait payer en dollars un écran qui annonce des euros.
- 🔴 **Une devise par espace.** Stripe refuse à un client deux abonnements actifs dans deux devises : numéro, utilisateurs, contacts et
  ligne de crédit suivent celle de la formule.
- 🔴 **Un écran ne montre jamais une devise que le serveur ne vend pas.** `DEVISES_EN_VENTE` (défaut `eur`) le tient, et sert de coupure.
- La devise d'un espace est `null` tant qu'on ne la connaît pas, et `null` se lit euro : rien ne change pour qui n'a rien vu.
- Qui paie déjà reste en euros. Les agences aussi.
- Aucun prix d'abonnement écrit en dur, dans aucune langue.

## Lot 0 : l'épreuve chez Stripe, en mode test

**Geste de Julien** : une clé secrète de TEST demandée une fois par le script, en saisie masquée, et gardée dans un fichier ignoré par git.

### Tâche 1 : le script d'épreuve

`docs/prive/prix-devises/epreuve.mjs` (non versionné) crée ses prix, ses clients et ses abonnements avec la carte de test, puis imprime oui ou
non à chaque question :

1. Un prix mensuel accepte-t-il les quatre autres devises, ajoutées APRÈS sa création ?
2. Un abonnement créé avec `currency=try` est-il facturé 899 livres ? Et une session Checkout qui impose `try` ?
3. Un utilisateur en plus ajouté à cet abonnement suit-il sa devise ?
4. 🔴 Un client abonné en dollars peut-il payer une recharge ponctuelle en euros, avec sa facture ?
5. Le bon de 3,50 € du numéro accepte-t-il un montant par devise, ajouté après coup ?
6. Le montant en livres turques d'un prix existant se change-t-il ? Si oui, que paie un abonné déjà là ?
7. Que rend `unit_amount` sur la ligne d'un abonnement en livres : 899 livres, ou 15 euros ?
8. Un client qui a déjà payé une recharge en euros peut-il s'abonner en livres ? Et changer de devise après une résiliation ?

**Fait le 2026-12-25, en mode test, taxe automatique comprise** (`docs/prive/prix-devises/resultats.json`) : oui partout, sauf à 6.

- **6 : non.** Un montant posé dans une devise ne se change plus (« immutable field for an existing currency »). La grille se pose donc une
  seule fois par prix, et toute révision crée un nouveau prix (tâche 9).
- **7 : 15 euros.** Sur la ligne d'un abonnement en livres, Stripe rend `eur` et `1500`, et le montant en livres seulement sur demande
  (`items.data.price.currency_options`). La tâche 4 en dépend.
- **8** : deux devises à la fois sont refusées, y compris pour une remise ou une ligne de facture en attente. Après résiliation, une autre
  devise passe.
- **Complément du même jour** (`complement-eur.mjs`) : `currency=eur` passe sur un prix qui n'a que l'euro, donc le lot 1 se livre avant les
  montants. Un Solo en livres turques passe au Pro en livres turques ; vers un Pro sans livres, Stripe refuse et rien n'est prélevé.
- Pas éprouvé : une recharge en euros payée jusqu'au bout par la page de Stripe (la page s'ouvre, une facture directe se paie). C'est dans la
  tâche 8.

## Lot 1 : le serveur, livré éteint

### Tâche 2 : la table des prix et des pays

`web/lib/partage/devises.ts`, lu par le serveur, la console et la vitrine, sans React.

- `Devise`, `DEVISES`, `ArticleTarif`, `TARIFS_HT: Record<Devise, Record<ArticleTarif, number>>` en centimes.
- `deviseDuPays(pays: string | null): Devise` : toute l'Europe, l'outre-mer, le Maroc, la Tunisie, les francs CFA, Comores et Pacifique vers
  l'euro ; `GB` et ses îles, `BR`, `TR` ; sinon le dollar. Un pays inconnu (`null`) : l'euro.
- `prixLisible(centimes, devise, langue)` : les centimes seulement s'il y en a. Le dollar se distingue hors de l'anglais (« 19 $US »).
- `PRIX_*_HT_CENTIMES` gardent leur nom et se lisent dans `TARIFS_HT.eur`.

**Tests** : les prix en euros n'ont pas bougé ; la règle de l'année tient dans chaque devise ; chaque pays d’Europe, le Maroc et la Tunisie ; le rendu dans les
neuf langues de la console.

### Tâche 3 : la devise d'un espace

Une migration, poussée et appliquée SEULE avant le code qui la lit : `tenants.devise`, nullable, limitée aux cinq codes. Elle ne remplit
rien : `null` se lit euro, et c'est `retenir` qui refuse la devise PROPOSÉE à qui a déjà vu ses prix en euros (un client Stripe, un essai).

- `src/offres/devise.pg.ts`, `PgDevisesStore` : `lire(tenantId)` rend `{ devise, figee }` ; `retenir(tenantId, devise, choisie)` y ajoute
  `changee` ; `suivre(tenantId, devise)` est l'écriture du webhook. Figée : un des quatre abonnements vit, ou l'espace relève d'une agence.
- `POST /tenants/:tenantId/offre/devise`, réservé aux admins. Proposée, elle ne remplit qu'un vide ; choisie, elle remplace. 409
  `devise_figee` pour un choix sur une devise figée, 422 pour une devise hors de `DEVISES_EN_VENTE`.
- 🔴 Le webhook écrit la devise de l'abonnement que Stripe confirme : une session ouverte en dollars puis payée après un changement
  laisserait sinon un espace en euros avec un client en dollars.

**Tests** (intégration) : vide rempli une fois ; choix remplacé ; figée par chacun des quatre abonnements ; le webhook gagne ; autre espace.

### Tâche 4 : chaque paiement dit sa devise

- `lirePrixStripe` demande les montants par devise (Stripe ne les rend que sur demande). `src/stripe/prix.ts`, `ecartDePrix(...)`, remplace
  les huit contrôles « ce prix est en euros, au bon montant » de `abonnement.ts`, `descente-solo.ts`, `option-credit-whatsapp.ts`,
  `packs-business.ts`, `packs-contacts.ts`, `pro.ts` (deux) et `sieges.ts`.
- `creerSessionAbonnement`, `creerAbonnementNumeroSeul`, `creerAbonnementSolo` envoient la devise de l'espace. `creerSessionCheckout` (les
  recharges) envoie toujours `eur`.
- 🔴 `lireAbonnementStripe` lit la devise de l'abonnement et le montant de CETTE devise : sinon « Votre formule » risque d'annoncer 49 à qui
  paie 2 990 livres. `tarifDuPro` et la vue de l'offre rendent `devise`.
- Un montant absent chez Stripe : refus `prix_incoherent` et journal, jamais un repli silencieux en euros.
- `DEVISES_EN_VENTE` : `eur` obligatoire, code inconnu refusé au démarrage, valeur vide aussi. Déclarée dans `ops/scaleway/`, pour l'API et les workers (`src/offres/refus.ts`).

**Tests** : un inventaire exige `currency` de chaque appel qui crée une session ou un abonnement ; chaque contrôle refuse un montant faux dans
chaque devise ; la descente vers Solo et le numéro repris gardent la devise du Pro ; éteint, tout se comporte comme avant.

**Déploiement** : migration `avant`, puis l'API et les workers. Rien ne se voit.

## Lot 2 : la console et Claude

### Tâche 5 : les écrans

- La console retient la devise au premier écran connecté, page d'autorisation d'un outil d'IA comprise : elle lit `/pays`, puis appelle la
  route. Une panne laisse l'euro, sans bloquer.
- Les cartes du tunnel lisent leurs prix dans la vue de l'offre. `CARTES_OFFRE` perd ses prix écrits.
- Les cinq fonctions `euros` recopiées des écrans d'offre (`offre/page`, `AbonnementPro`, `EssaiOffre`, `EssaiTermine`, `SoloOffre`) et celle
  de `web/lib/offre.ts` laissent la place à `prixLisible`. Les prix en toutes lettres (surtout `questions-numero.ts` et `ParcoursNumero.tsx`) la
  reçoivent, dictionnaires compris (`npm run console:langues`).
- Le choix de devise (décision 3), et « recharge prélevée en euros » sous les recharges d'un espace dans une autre devise.
- API d'avant, sans `devise` : la console affiche l'euro.

**Tests** : `web/e2e` en livre turque, du tunnel à la page Offre ; cartes mesurées dans les sept langues, à 768 px et au téléphone avec
« 20 990 ₺ » ; un test refuse un prix de la grille écrit en dur dans `web/`.

### Tâche 6 : ce que disent Claude, le CSM et les e-mails

- MCP : `get_plan` et `subscribe_pro` rendent `montant_ht` et `devise` (`montant_ht_eur` reste pour un espace en euros) ; les descriptions, communes à tous les espaces, renvoient au montant
  de `get_plan` au lieu d'écrire « €49 ». Même traitement pour le numéro et la ligne de crédit.
- CSM (`src/csm/consigne.ts`), refus de limite (`src/offres/refus.ts`) et e-mails du numéro et des contacts : le prix de l'espace, symbole
  compris.
- FAQ, fiches d'aide et plugin gardent l'euro. La phrase « le prix s'affiche dans votre monnaie dans la console » part à l'ouverture (tâche 9) :
  avant elle, elle serait fausse.
- `doc:md`, `vitrine:cas`, `plugin:generer`, puis `vitrine:aide`.

**Tests** : le test des prix en dur s'étend à `src/stripe`, `src/mcp`, `src/csm`, `src/http`, `src/offres`, `src/emails-produit`,
`src/mise-en-ligne` et `src/aide`.

Relevé par la relecture du lot 1, à reprendre ici : `src/mcp/outils-offre.ts` nomme ses montants `pro_ht_eur`, `siege_ht_eur` et
`total_ttc_eur` ; l'écran tolère le refus `gere_par_agence` de la route ; l'annonce de l'autre période (`refusDAutrePeriodicite`) lit la devise
de l'espace, pas celle de l'abonnement.

**Déploiement** : l'API d'abord, la console ensuite. Toujours éteint.

## Lot 3 : l'ouverture

### Tâche 7 : les montants chez Stripe

✅ Écrit et essayé sur le compte Stripe de test le 2026-12-26 ; lancé par Julien sur le vrai compte le 2026-12-27, onze objets posés et relus. `scripts/stripe/poser-devises.ts` lit `TARIFS_HT`, montre l'écart avec Stripe, puis pose les montants manquants, taxe en sus dans chaque devise, sur les dix prix d'abonnement et
le bon du numéro (`currency_options` aussi : sans elles, Stripe refuse la remise de l'essai hors de l'euro, et Julien est prévenu de la poser). Rejouable, il ne touche jamais un montant en euros. 🔴 Un montant posé est
définitif : il affiche tout et attend un oui avant d'écrire. **Geste de Julien** : une clé restreinte temporaire (prix et coupons en
écriture, produits en lecture), saisie dans son terminal, puis révoquée. Relancé, il vérifie sans rien écrire : pas d'option à part.

🔴 Il relève aussi le bon du numéro et le prix du numéro recréé à la fin d'un Pro : `ecartDePrix` ne les recoupe pas, un montant oublié
y bloquerait le passage au Pro ou couperait un numéro. Il reconnaît nos prix à leur montant en euros et à leur période, sans lire la configuration de la
production.

**À régler avant d'ouvrir** (relecture du lot 2, aucun rouge) :

- les textes d'e-mails réécrits dans `/ops` qui disent un prix en toutes lettres (« 3,50 € », « {{prix_pack_mois}} euros ») : ✅ relus en base le 2026-12-26, aucun e-mail n'est réécrit ;
- ✅ un pays qui n'a pas répondu se retient aussi pour l'onglet (`web/lib/devise.ts`) ;
- ✅ une devise refermée ne se lit plus dans les e-mails d'un espace sans abonnement (`src/worker.ts`) ;
- ✅ la page d'autorisation demande le pays à son ouverture, plus au clic.

✅ **Ouvert en production le 2026-12-27.** L'ordre : lots 1 et 2 en production, montants posés, l'outil relancé qui répond « PRÊT », puis `DEVISES_EN_VENTE=eur,usd,gbp,brl,try`.

### Tâche 8 : l'essai réel

Dans `docs/prive/ESSAIS-REELS.md`. Depuis une adresse turque : créer un espace, voir 899 ₺ sur la carte Solo, le même montant chez Stripe,
payer, le retrouver sur la page Offre et sur la facture, acheter une recharge en euros, puis se faire rembourser. Ensuite, un coup d'œil aux
cartes depuis les États-Unis, le Brésil et la France.

### Tâche 9 : le site et la relecture des prix

- ✅ Le site (2026-12-27) : `site/site.js` remplace les prix des pages Tarifs, des accueils et du tunnel, dans les trois langues. Sans réponse, ou
  pour un moteur de recherche : l'euro. La console n'est pas appelée : Vercel sert `/prix.json` selon le pays (`site/vercel.json`), et
  `npm run vitrine:prix` écrit les tables depuis `TARIFS_HT`, tenues par un test. Reste à voir : la page Tarifs depuis la Turquie (essai 450).
- ✅ La FAQ (reprise par l'aide, le plugin et le CSM), la fiche « Choisir mon offre » et `features.md`, avec l'ouverture.
- `npm run prix:cours`, au rendez-vous trimestriel de la grille de Meta : il lit les cours de la BCE et signale tout prix passé sous son
  équivalent en euros. Julien décide, rien ne change seul.
- Un abonné garde son prix ; la nouvelle grille vaut pour les suivants. Stripe refuse de changer un montant (épreuve 6) : une révision crée
  un nouveau prix. Chaque variable `STRIPE_PRIX_*` accepte alors une liste, le premier vendu, les suivants reconnus dans `gestion-pro.ts`,
  `sieges.ts`, les packs et la ligne de crédit. À livrer avant la première révision, pas avant l'ouverture.

## Retour arrière

`DEVISES_EN_VENTE=eur` : plus personne n'entre dans une autre devise, les abonnés en place gardent la leur. Le site suit la même déclaration : `npm run vitrine:prix`, puis pousser. 🔴 Une fois les montants posés chez
Stripe, jamais une image d'avant le lot 1 : elle n'impose pas la devise, et Checkout la choisirait seul.

## Hors de ce plan

- Le crédit IA et le crédit WhatsApp : leur comptabilité est en euros.
- Les agences, les tarifs de Meta affichés dans la console, et `/ops`.
- Le Business s'affiche dans la monnaie du client ; Julien le facture lui-même, dans cette monnaie.
