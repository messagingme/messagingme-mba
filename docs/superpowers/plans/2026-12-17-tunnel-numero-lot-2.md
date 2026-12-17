# Le tunnel du numéro, lot 2 : les fenêtres d'explication : plan

> **Pour qui exécute :** sous-skill requise : superpowers:executing-plans (méthode de Julien : un implémenteur, une
> relecture indépendante en fin de lot). Les étapes se cochent (`- [ ]`).

**But :** chaque question du tunnel qui suppose un savoir l'explique d'un clic, en image plutôt qu'en texte : ce qu'est
un compte Meta Business (une vraie capture), pourquoi un moyen de paiement (les trois catégories de Meta avec leurs prix
et les 1 000 réponses gratuites), ce que veut dire « le nom de votre entreprise s'affiche » (deux téléphones), et quelle
application est WhatsApp Business (un iPhone, l'icône qui pulse, WhatsApp barrée).

**Architecture :** trois fenêtres dans la modale unique de la console (`Modale`), leurs textes dans
`web/lib/questions-numero.ts` (français et anglais), les dessins de téléphones dans un seul fichier de maquettes
(`web/components/MaquettesTelephone.tsx`, déclaré comme tel dans `tests/web-icones.test.ts`). Les prix viennent d'une
copie de la grille de la vitrine écrite par `npm run vitrine:grille` (`web/lib/partage/grille-meta-france.json`), tenue
égale par un test. Les liens qui menaient aux fiches ouvrent les fenêtres ; chaque fenêtre garde le lien vers sa fiche.

**Technique :** Next.js (console, `web/`), TypeScript, Vitest, Playwright, le générateur de la grille
(`scripts/vitrine/grille-whatsapp.ts`).

**Conception :** `docs/superpowers/specs/2026-12-17-tunnel-numero-accompagne-design.md` (§ 8 pour ce lot, § 7.4 pour
l'iPhone à côté de la question), validée par Julien le 2026-12-17 ; il a demandé d'enchaîner sur ce lot le même jour.

## Méthode de livraison

**En direct**, sans agent implémenteur, avec **une relecture indépendante en fin de lot**, parce que c'est de
l'interface : du visuel et du texte, réversible (Vercel republie le commit d'avant), dont le bon rendu se juge à l'œil.
Aucun chemin de production ne change (aucune route, aucun envoi, aucune migration) ; l'API n'a pas à être redéployée.
feature-loop ne convient pas à l'UI (règle du projet) et rien ne justifie un workflow.

**Essai réel qui clôt le lot :** Julien, sur un espace de test en production, ouvre chaque fenêtre depuis « Connecter
WhatsApp » (« Qu'est-ce qu'un compte Meta Business ? » des deux endroits, « Pourquoi un moyen de paiement ? », « Voir »
sous la carte de l'API), regarde l'iPhone à côté de « Utilisez-vous l'application WhatsApp Business ? » sur ordinateur et
sur téléphone, et juge les prix (ceux de la grille du 2026-10-01).

## Contraintes globales

- Aucun cadratin ni demi-cadratin. Vouvoiement. Français et anglais pour chaque texte.
- Une seule modale (`Modale`), trois rayons, une famille d'icônes ; un `<svg>` n'existe que dans un fichier de maquettes
  déclaré (`tests/web-formes.test.ts`, `tests/web-icones.test.ts`).
- Les captures publiées ne nomment aucun client ni tiers : la capture du compte Meta Business est celle de Julien,
  recadrée sur le haut, sans la liste « To-do » ni sa photo.
- Les prix ne s'écrivent jamais à la main : ils viennent de la copie de la grille, avec sa date.
- Les `data-testid` existants gardent leur valeur (`compte-meta-quoi`, `carte-meta-liens`, `question-application`).
- Animation coupée pour qui la refuse (`motion-safe:`).

## Points à tenir (non couverts autrement)

1. **Une fenêtre ouverte pendant la fenêtre de Meta** : les liens qui ouvrent une fenêtre restent des liens neutres ; ils
   n'agissent pas sur la connexion en cours. Tâche 2.
2. **Le téléphone** : l'iPhone passe SOUS la question au téléphone, sans déborder (375 px). Tâche 4.
3. **La grille qui change de trimestre** : `vitrine:grille` réécrit la copie de la console ; un test refuse une copie
   différente de la grille. Tâche 1.
4. **Le clavier** : chaque fenêtre se ferme par Échap et la croix, son lien de fiche s'ouvre dans un nouvel onglet. Tâche 2.

---

### Tâche 1 : la grille de Meta lue par la console

**Fichiers :** `scripts/vitrine/grille-whatsapp.ts`, `web/lib/partage/grille-meta-france.json` (neuf),
`web/lib/grille-meta.ts` (neuf), `tests/vitrine-outil-couts.test.ts` ou un test neuf.

- Produit : `GRILLE_META_FRANCE: { enVigueurLe: string; prix: { marketing; utility; authentication; service } }` (micro-euros),
  `prixEnEuros(microEur: number, locale): string` (« 0,0712 € » / « €0.0712 »), `dateDeLaGrille(locale): string`.
- `ecrireGrille` écrit aussi la copie de la console (le marché FR et la date). Test : la copie est égale au marché FR et
  à la date de `site/outils/grille-whatsapp.json`.

### Tâche 2 : « Pourquoi un moyen de paiement ? » et « Qu'est-ce qu'un compte Meta Business ? »

**Fichiers :** `web/components/FenetresExplication.tsx` (neuf), `web/lib/questions-numero.ts`,
`web/components/QuiRegleMeta.tsx`, `web/components/ParcoursNumero.tsx`, `web/public/aide/compte-meta-business.webp`
(neuf, la capture recadrée), `web/e2e/connecter-whatsapp.spec.ts`, `web/e2e/qui-regle-meta.spec.ts`.

- Produit : `FenetrePaiement({ ligneDeCredit: boolean, onClose })` (testid `fenetre-paiement`) : la phrase de tête, les
  trois catégories (nom, exemples, prix de la grille), les 1 000 réponses gratuites par mois et par numéro puis le prix
  du service, la phrase « sans carte », hors Free la ligne de crédit, la date de la grille, le lien « Poser votre carte,
  pas à pas » (`AIDE_PAYER_META`). `FenetreCompteMeta({ onClose })` (testid `fenetre-compte-meta`) : la capture avec un
  rond sur le portefeuille et une flèche sur le menu, trois lignes, le lien vers `AIDE_COMPTE_META_BUSINESS`.
- Les deux liens de la rangée de la carte et `compte-meta-quoi` deviennent des boutons-liens qui ouvrent la fenêtre.
- e2e : chaque fenêtre s'ouvre de son lien, montre ses prix (ceux de la copie) ou sa capture, son lien de fiche, se ferme
  par Échap ; en Free, pas de ligne de crédit dans la fenêtre du paiement.

### Tâche 3 : le nom de l'entreprise

**Fichiers :** `web/components/MaquettesTelephone.tsx` (neuf), `web/components/FenetresExplication.tsx`,
`web/components/CarteDeChoix.tsx`, `web/lib/questions-numero.ts`, `tests/web-icones.test.ts`.

- Produit : `ListeConversations({ titre, nom })` (un téléphone, la liste des conversations, la première nommée `nom`),
  `FenetreNomAffiche({ onClose })` (testid `fenetre-nom-affiche`) : deux téléphones, « Avec l'application » avec
  `+33 6 39 98 12 34`, « Par l'API » avec « Boulangerie Martin », et « Le nom affiché se choisit chez Meta, qui le relit. »
- `CarteDeChoix` : une puce peut porter un lien « Voir » (`voir` sur la puce) ; la puce du nom de la carte de l'API et
  celle du numéro vu des cartes de l'application l'ont.
- e2e : « Voir » ouvre la fenêtre, les deux noms y sont.

### Tâche 4 : l'iPhone de WhatsApp Business

**Fichiers :** `web/components/MaquettesTelephone.tsx`, `web/components/ParcoursNumero.tsx`.

- Produit : `IphoneWhatsAppBusiness()` (testid `iphone-whatsapp-business`) : châssis, îlot, 9:41, une grille d'icônes
  neutres, **WhatsApp** barrée d'une croix rouge, **WA Business** (le logo de la console) entourée d'un anneau qui pulse
  (`motion-safe:`), la légende « L'icône avec un B : WhatsApp Business » / « Pas WhatsApp, l'application ordinaire ».
- À côté de « Utilisez-vous l'application WhatsApp Business ? » sur ordinateur, dessous au téléphone.
- e2e : l'iPhone est visible avec la question, sa légende ; au téléphone (375 px), il est sous la question et ne déborde
  pas.

### Tâche 5 : la doc, la vérification, la publication

- `features.md` (et les empreintes des fiches qui citent ses sections), `documentation.md`, le journal, `wip.md`.
- Les captures de l'aide refaites si l'étape 3 de « Connecter mon numéro » montre l'iPhone (`aide:captures`).
- Vérifier : typage, lint, tests racine ciblés, console (tsc, lint, vitest), e2e de la page sur un build de production ;
  relecture indépendante ; rebase sur origin, push, CI job par job. Rien à déployer côté API.
