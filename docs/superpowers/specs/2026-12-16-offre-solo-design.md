# L'offre Solo (spec du 2026-12-16)

> Ajoute une cinquième offre entre la Free et le Pro : la console complète du Pro, avec des limites proches de celles de la
> Free. Le mécanisme des offres ne change pas ([spec offres v2](2026-10-16-offres-v2-design.md),
> [spec Business](2026-10-27-offre-business-design.md)) : l'offre se calcule en SQL (`offre_de_l_espace`), la grille vit
> une fois dans `src/offres/offres.ts`. Cadrée avec Julien le 2026-12-15 et le 2026-12-16 en quatre séries de questions.
>
> Dans ce document, **décision** = tranché par Julien ; **choix de Claude** = un défaut proposé, à relire.

## Ce que veut Julien

Une marche entre la Free et le Pro. Il y a 15 vrais espaces en Free au 2026-12-15. La Free se pilote seulement par
Claude et l'API, sans console, et le Pro coûte 49 € HT : l'écart est grand pour un indépendant qui veut juste répondre
depuis un écran. Le Solo lui ouvre la console sans prendre de ventes au Pro. **On passe du Solo au Pro parce qu'on
grandit** (un collègue, des contacts en plus), jamais parce qu'on bute sur un cadenas.

## Ce que fait le code aujourd'hui (relevé sur `origin/main` le 2026-12-16)

- `type Offre = 'base' | 'pro' | 'business' | 'entreprise'` (`src/offres/offres.ts`). Les littéraux `'pro'` et
  `'business'` apparaissent dans environ 190 et 100 fichiers (serveur, console, MCP, plugin, vitrine, tests) : chaque
  énumération des offres est à revoir, et le compilateur n'en voit qu'une partie (les `Record<Offre, …>` oui, les
  `offre === 'pro'` non).
- `offre_de_l_espace` (migration 0257) rend `entreprise`, puis `business` (drapeaux posés par `/ops`), puis `pro` dès
  qu'un abonnement vivant existe dans `abonnements_offre`, sinon `base`. La table ne dit pas QUELLE formule est payée :
  tout abonnement vivant vaut Pro.
- Le Pro se paie par Stripe Checkout (`src/stripe/pro.ts`, `ouvrirPro`), avec deux prix (`STRIPE_PRIX_PRO_MOIS`, `_AN`),
  relus chez Stripe et recoupés avec la grille (`PRIX_PRO_HT_CENTIMES`) avant tout paiement. L'abonnement porte
  `metadata.produit = 'pro'` ; le webhook (`src/stripe/traitement-abonnements.ts`) l'inscrit dans `abonnements_offre`.
  Sur le même abonnement vivent les sièges (`sieges`), les packs de contacts (`packs_contacts`) et l'essai (`essai_fin_le`).
- `ouvrirPro` refuse un espace dont le numéro est relié par QR code (filière `application`).
- La console est fermée en Free côté serveur par la fonction `console` ; le Pro l'ouvre par `FONCTIONS_PRO`.
- Le quota de modèles du mois (`envoisModelesMois`) est consommé dans la fabrique du client Meta
  (`src/meta/factory.ts`, `avantUnModele`) : **tout envoi de modèle y passe**, campagne de la console comprise. Ouvrir la
  console au Solo n'ouvre donc aucun contournement du quota.
- Les refus 402 (`src/offres/refus.ts`) nomment l'offre qui lève une limite (`offreQuiLeve`) ; une fonction absente
  propose aujourd'hui le Pro.
- `roleEffectif` et `estAdminSql` (`src/offres/membres.ts`) rendent tout membre administrateur en Pro, écrit
  `offre === 'pro'`.
- La conservation applique une grâce de 30 jours après une descente d'offre (`GRACE_RETOUR_BASE_JOURS`,
  `src/inbox/retention.ts`).
- Le numéro fourni est couvert par les offres dont `numeroInclus` est vrai (`OFFRES_NUMERO_INCLUS`, dérivé de la grille).

## La grille (décision)

| | Free | **Solo** | Pro |
|---|---|---|---|
| Prix HT | gratuit | **15 € par mois ou 150 € par an** | 49 € par mois ou 490 € par an |
| Essai | | **aucun, paiement direct** | 14 jours, carte demandée |
| Console | non (numéro, clés, offre, compte) | **tout ce qu'ouvre le Pro** | Inbox, scénarios, statistiques, e-mail, assistants |
| Utilisateurs | 1 | **1, sans siège payant** | 3, sièges à 15 € |
| Contacts | 100 | **250, refus quand c'est plein, sans pack** | 1 000, packs de 1 000 |
| Commission sur le crédit IA | 100 % | **50 %** | 20 % |
| Badge « Messaging Me » sur le widget | oui | **non** | non |
| Numéro fourni | à part | **à part** | inclus |
| Option « Ligne de crédit » | non | **non** (décision du 2026-12-16) | oui |
| Médiathèque | 0 | **25 Mo** | 100 Mo |
| Historique | 30 jours | **30 jours** | 60 jours |
| Widgets, automations, modèles par mois | 1, 10, 1 000 | **1, 10, 1 000** | 5, sans limite, sans limite |

Dans `DROITS.solo` : `fonctions` = `FONCTIONS_PRO` ; `limites` = celles de `base`, sauf `contacts: 250`,
`commissionPct: 50`, `badge: false`, `stockageOctets: 25 * MO`. **Choix de Claude** : les limites invisibles (clés
d'API, appels par minute et par heure, quotas du jour, adresses de webhook, suppressions par jour) restent celles de la
Free. « Le plus ancien laisse sa place » et l'effacement des contacts inactifs restent au Business et à l'Entreprise
(`offreRemplaceLesAnciens` inchangé).

## Comment un espace devient Solo

### La formule de l'abonnement

- **Migration (à appliquer `avant`)** : `abonnements_offre.formule text not null default 'pro'`, CHECK
  `formule in ('pro', 'solo')`. Le défaut range chaque abonnement existant en Pro ; l'ancien code ignore la colonne et y
  survit.
- **Même migration** : `offre_de_l_espace` rend `solo` quand l'abonnement vivant porte `formule = 'solo'`, `pro` sinon.
  ⚠️ Le CHECK de toute colonne qui stocke une offre (s'il en existe un, à relever au plan) s'élargit dans la même
  migration.
- **La formule se lit sur le PRIX, à chaque événement** (choix de Claude) : le webhook compare le prix de l'abonnement
  aux quatre prix configurés (Pro et Solo, mois et an) et écrit la formule et la périodicité. Un passage de formule
  change le prix sans toucher aux métadonnées ; une formule déduite des métadonnées resterait fausse. Un prix inconnu
  est journalisé et ne change rien.
- Configuration : `STRIPE_PRIX_SOLO_MOIS` et `STRIPE_PRIX_SOLO_AN`, posés ensemble ou pas du tout, comme ceux du Pro.
  Vides, le Solo n'est pas en vente et rien ne le propose (page Offre, refus, Claude). `PRIX_SOLO_HT_CENTIMES =
  { mois: 1500, an: 15000 }` dans la grille, recoupé avec Stripe avant tout paiement. Julien crée les deux prix chez
  Stripe, en production seulement.

### Free vers Solo

`ouvrirPro` devient l'ouverture d'une formule (`'pro' | 'solo'`). Pour le Solo : pas d'essai, mêmes refus que le Pro
(Entreprise, Business, abonnement déjà vivant). **Choix de Claude** : le refus de la filière `application` (numéro relié
par QR code) vaut aussi pour le Solo, puisque ce qu'ouvre la console (scénarios, campagnes, modèles) passe par l'API
officielle.

### Solo vers Pro (décision : tout de suite, au prorata)

Le prix de l'abonnement passe du Solo au Pro de la même périodicité, la différence facturée sur-le-champ
(`proration_behavior=always_invoice`, déjà employé par `src/stripe/client.ts`). Le webhook relit le prix et pose
`formule = 'pro'`. Aucun essai sur ce passage. L'offre change dès que le webhook est traité.

### Pro vers Solo (décision : à la fin de la période)

Le client garde le Pro jusqu'à l'échéance, puis l'abonnement continue au prix du Solo. **Choix de Claude** : un
calendrier d'abonnement Stripe à deux phases (Pro jusqu'à `periode_fin`, puis Solo), créé depuis la page Offre ou par
Claude, annulable jusqu'à l'échéance. À la bascule, sans prorata, sièges et packs de contacts reviennent à zéro (le Solo
n'en vend pas). Puis les règles existantes d'une descente :
- membres au-delà de 1 suspendus, l'administrateur le plus ancien gardé (la règle de `src/offres/membres.ts` doit
  compter le Solo comme le Free et le Pro) ;
- contacts au-delà de 250 : création, import et nouvel inconnu refusés, et la suppression par Claude ouverte comme
  pour la Free ;
- **historique : purgé au-delà de 30 jours à la prochaine purge, sans grâce** (décision). La descente Pro vers Solo
  ne pose donc pas de date de descente pour la conservation ;
- numéro fourni : le Solo ne le couvre pas. La fin du numéro fourni doit se déclencher à cette bascule comme à la fin
  d'un Pro, sinon le numéro reste payé par nous (à relever au plan : quel événement la déclenche aujourd'hui).

### Solo vers Free

Une résiliation du Solo suit celle du Pro : il garde le Solo jusqu'à l'échéance, puis repasse en Free (console fermée,
grâce de 30 jours sur l'historique comme aujourd'hui).

## Les refus (décision : l'offre la moins chère qui ouvre)

- Une fonction de la console fermée en Free (`console`, `inbox`, `scenarios`, `statistiques`, `email`, `assistants`,
  étiqueter ou affecter une conversation) propose **le Solo**, avec son prix, quand il est en vente ; le Pro sinon.
- Une limite que le Solo lève (contacts de la Free à 100, médiathèque à 0) propose le Solo ; une limite qu'il ne lève pas
  (utilisateurs, modèles du mois, widgets, automations) propose le Pro. `offreQuiLeve` parcourt les offres dans l'ordre
  du prix, Solo compris.
- Un Solo qui bute sur une limite se voit proposer le Pro, jamais un siège ni un pack.
- Le refus de Claude et de l'API (402, `upgradeUrl`) dit la même chose que le cadenas de l'écran.

## Où le Solo se vend (décision : partout)

- **Page Offre de la console** : une colonne Solo entre Free et Pro, son bouton de paiement, et pour un Pro le bouton
  « Descendre en Solo à l'échéance ».
- **Les écrans fermés de la console** : le cadenas d'une Free propose le Solo à côté du Pro.
- **Par Claude** : `subscribe_pro` reçoit un paramètre `formule` (`pro` par défaut, ou `solo`) plutôt qu'un outil neuf
  (choix de Claude : un outil ajouté se répercute à cinq endroits, `catalogue-mcp-doc-md`). Sa description et celle de
  `get_plan` nomment le Solo ; `get_plan` rend la grille avec lui.
- **La vitrine** : `site/tarifs/` (une colonne de plus), puis sa version anglaise (`site/en/pricing/`) par le
  dictionnaire ; la fiche d'aide publique « Choisir mon offre » et sa page de vitrine (`npm run vitrine:aide`).

## L'annonce aux espaces Free (décision)

Un e-mail, une seule fois, aux administrateurs des espaces en Free le jour où le Solo est en vente. Julien relit le
texte et la liste des destinataires avant l'envoi. Il part par la poste des e-mails du produit, avec le lien de la page
Offre.

## Les textes à remettre au vrai

Avec le lot qui les rend faux : la FAQ du plugin (`scripts/plugin/faq.ts`, puis `npm run plugin:generer` et une
montée de `plugin.json`), le bot d'aide (fiches rechargées), la doc du MCP, `features.md` (section des offres, avec les
empreintes des fiches d'aide), `documentation.md`, et toute phrase qui dit « la Free ne se pilote jamais par la
console » sans dire qu'il existe une marche payante pour ça.

## Les lots, dans l'ordre

1. **Le serveur** : migration (`avant`), grille `solo`, ouverture du paiement, webhook et formule lue sur le prix,
   passage Solo vers Pro, refus, `subscribe_pro` et `get_plan`, membres et conservation. Tant que les deux prix Solo ne
   sont pas posés, rien ne propose le Solo : le lot peut partir avant que Julien crée les prix.
2. **La console** : page Offre, cadenas, descente du Pro vers le Solo. Poussée APRÈS le déploiement du lot 1 (un écran
   qui appelle une route neuve casse dès le push).
3. **La vente** : prix créés par Julien, vitrine française et anglaise, fiche d'aide, plugin, puis l'e-mail aux espaces
   Free.

## Méthode de livraison

Implémenteur par lot, puis revue humaine du diff : le chemin touche le paiement, un montant affiché et une migration
lue par le calcul de l'offre de chaque espace, que la production emprunte à chaque requête.

**L'essai réel qui clôt la feature** : sur un espace de test en Free, payer le Solo pour de vrai (15 €), vérifier la
console ouverte et le badge retiré, passer au Pro et relire la facture de prorata chez Stripe, programmer la descente en
Solo, puis rembourser.

## Ce qui ne change pas

La Free, le Pro, le Business et l'Entreprise gardent leur grille. Aucun espace existant ne change d'offre : la colonne
`formule` naît à `pro` pour chaque abonnement vivant.

## Hors du périmètre

Un essai du Solo. Des sièges ou des packs de contacts en Solo. Le Solo posé à la main dans `/ops`.

## Ce qui ferait échouer le projet même s'il marche

- Un Pro qui descend en Solo pour économiser 34 € par mois : la grille l'empêche si les limites mordent vraiment
  (1 utilisateur, 250 contacts, 30 jours). À mesurer trois mois après le lancement : combien de descentes, combien de
  montées.
- Une Free qui ne voit jamais le Solo : le cadenas et le refus de Claude doivent le nommer, pas seulement la page Offre.
