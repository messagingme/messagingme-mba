# Plan : créer un agent IA en mode Simple, et donner vie à l'écran

> **Pour l'exécutant :** suivre ce plan tâche par tâche (superpowers:executing-plans). Les étapes sont des cases à cocher.

**But :** à « AI Agent > Créer », proposer un mode Simple (trois questions, agent actif à la fin) à côté du parcours
complet d'aujourd'hui, avec une mascotte animée et le logo Messaging Me tant que l'agent tourne sur le modèle par défaut.

**Architecture :** le chat Simple est SCRIPTÉ côté console (questions et boutons écrits d'avance). Deux routes serveur
neuves l'encadrent : l'une crée l'agent au premier clic (il faut un agent pour y importer la connaissance), l'autre
assemble et active tout à la fin, en un seul appel testable. L'IA n'intervient qu'une fois, pour rédiger l'objectif,
sur notre clé et sous le plafond des assistants, avec un gabarit de repli.

**Pile :** Fastify + Zod (API), Next.js (console), vitest, Playwright, Vercel AI Gateway par `GatewayChatClient`.

**Cadrage :** grill du 2026-12-21 (cette session), décisions recopiées ci-dessous.

**Statut (2026-12-22) :** les lots 0 à 3, la suite du 22 et trois correctifs venus du premier essai (`3da8f4c22`, récit au
journal) sont en production. Les cases ci-dessous n'ont pas été cochées une à une. Restent les essais réels 404 et 410.

## Décisions de Julien (2026-12-21)

- **Écran de choix** : deux cartes, « Simple » mis en avant (« prêt en 2 minutes »), « Toutes les options » à côté,
  plus discrète. Toutes les options = exactement le parcours d'aujourd'hui.
- **Le mode Simple est un chat scripté**, de la même famille visuelle que « Construire en parlant », limité à trois
  questions fermées avec des boutons. L'IA ne sert qu'à rédiger l'objectif à la fin.
- **Question 1, la base de connaissance** : Shopify (ou WooCommerce) relié, le site de la boutique est proposé d'office.
  Un « + » ajoute un document (PDF, Word), un autre site, un texte libre ou des questions-réponses.
- **Question 2, les données de la fiche** : des cartes montrent ce que l'agent pourra lire (champs, commandes, lien de
  suivi, champs HubSpot), puis UN oui/non. Pas de choix champ par champ.
- **Question 3, le transfert** : oui → « décrivez lesquelles » (texte libre), puis les horaires réglés DANS le chat
  (« Toujours » ou « Seulement pendant ces horaires », modifiables sur place). Non → « que se passe-t-il si un client a
  une réclamation ou demande un conseiller ? » (texte libre).
- **Nom, objectif, ton déduits** : nom « Assistant <nom de l'espace> », objectif service client rédigé à partir de la
  connaissance et des réponses, vouvoiement. Modifiables ensuite dans les onglets.
- **Modèle** : Claude Haiku 4.5, sans choix du client.
- **Fin** : l'agent est ACTIF mais n'est PAS désigné répondeur. Message de fin seul, au mot près :
  « Votre agent est prêt et actif. Il répondra à vos clients dès que vous l'aurez placé dans un scénario ou désigné
  comme répondeur. » suivi d'un lien vers la fiche d'aide.
- **Logo** : le logo Messaging Me tant que `modele` vaut le modèle par défaut du serveur ; le logo du fournisseur dès
  qu'un autre est choisi. Le modèle par défaut ne change pas.
- **Mascotte** : le logo Messaging Me animé avec des yeux, sans nom, « vivante mais sobre » (cligne, suit le curseur,
  salue, réfléchit pendant un import, se réjouit à l'activation). Partout : écran de choix, chat Simple, « Construire
  en parlant », liste d'agents vide. **Trois maquettes d'abord**, Julien choisit.
- **Claude Code ne suit pas** : `create_agent` et la skill `mise-en-service` restent tels quels.
- **Variante retenue : A, « la bulle qui parle »** (Julien, 2026-12-21, après les trois maquettes). Le logo entier
  sans retouche : deux yeux et un sourire dans la bulle, ses trois points quand elle réfléchit, les chevrons qui
  saluent puis prennent de l'élan. Tracés et animations de référence : l'artefact privé « Mascotte Messaging Me, trois
  maquettes », fichier `project/Main.dc.html` (yeux en `translate(150 180)` et `translate(310 180)`, viewBox
  `-40 -70 940 570`).

Hypothèses validées par Julien le même jour : la règle « quand transférer » devient la description de l'outil
« Passer la main » ; le texte de réclamation est recopié TEL QUEL en règle prioritaire en tête de l'objectif ; le oui
aux données pose et active « Lire la fiche du contact » ; WooCommerce est traité comme Shopify ; la rédaction de
l'objectif part sur notre clé ; un agent Simple s'ouvre ensuite dans tous ses onglets.

## Choix techniques (tranchés ici)

- **L'agent naît au premier clic** (« Commencer »), en brouillon, sur Haiku : la connaissance s'importe par les routes
  EXISTANTES de `src/http/agent-knowledge.ts`, qui exigent un `agentId`. Conséquence assumée : un parcours abandonné
  laisse un brouillon dans la liste, qui s'ouvre en mode complet.
- **Le crédit se juge au premier clic, pas à la fin** : `creerAgent` refuse déjà en 422 (`CREDIT_INSUFFISANT`) quand
  la clé de l'espace ne peut pas s'ouvrir. Le chat affiche ce refus avec un bouton « Recharger ». L'hypothèse 5 du grill
  (une ligne de crédit dans le message de fin) tombe : on n'atteint pas la fin sans crédit.
- **L'assemblage final est une seule route serveur**, pas l'orchestration côté console d'`appliquerProposition` : un
  appel, un résultat, et un test qui exerce la fonction qui ÉCRIT (la leçon écrite dans `web/lib/api-agent-setup.ts`).
- **Outils activés par le serveur**, comme « Lire la fiche du contact » depuis le 2026-11-23 : c'est la seule
  exception à « ajouté inactif », déjà décidée par Julien, étendue à « Chercher dans la base » et « Passer la main ».
- **Le site de la boutique** : Shopify, l'adresse publique lue par l'Admin GraphQL (`shop { primaryDomain { url } }`),
  repli sur `https://<domaine>.myshopify.com` ; WooCommerce, `adresse` de la boutique.
- **Aucune migration.** Nom, modèle, fiche, outils et mode de transfert existent déjà.
- **Le défaut du serveur est rendu à la console** : `GET /tenants/:tenantId/agents/modeles` ajoute `parDefaut` (ajout
  pur ; une console plus ancienne l'ignore, une console neuve sans lui retombe sur le logo du fournisseur).

## Méthode de livraison

**Implémenteur par lot + revue humaine du diff (Julien)**, parce que la route de fin ACTIVE un agent et pose des outils
qui parleront à de vrais clients dès qu'il sera branché (un chemin que la production emprunte), et que l'interface
n'est pas pour feature-loop (règle du projet). Une relecture indépendante par lot, en fin de lot. La mascotte (lot 0)
part **en direct** : une page de maquettes, réversible, sans effet sur la production.

**Essai réel qui clôt la feature** : dans la SANDBOX, avec la boutique Shopify de test reliée et un colis expédié
depuis le 23 novembre, créer un agent en mode Simple de bout en bout (site de la boutique + un PDF, données oui,
transfert oui pendant les horaires) ; vérifier le logo Anthropic et le message de fin ; le placer dans un scénario ;
depuis le +33633921577, demander « où en est ma commande ? » (il donne le lien de suivi), puis « je veux parler à un
conseiller » (il passe la main). Puis un second agent, transfert non, avec une adresse e-mail dans la réclamation : il
la donne au mot près. Inscrire l'essai dans `docs/prive/ESSAIS-REELS.md`.

## Contraintes globales

- Aucun tiret cadratin ni demi-cadratin, dans le code, les textes de la console et la doc.
- Console : vouvoiement (`tests/web-vouvoiement.test.ts`), trois rayons et une modale (`tests/web-formes.test.ts`),
  icônes Phosphor par `Icone` ; un `<svg>` écrit à la main n'est permis que dans la liste de `tests/web-icones.test.ts`.
- Chaque texte de console passe par `t(fr, en)`.
- Jamais « UChat » ; « Meta Business Agent » reste tel quel.
- Sortie de modèle lue par `safeParse`, bornes annoncées dans le schéma envoyé (`tests/agent-setup-bornes.test.ts`
  donne la règle) ; les textes du client vont au modèle dans un bloc de données délimité.
- Tout ce qui est sur notre clé réserve le budget assistant (`reserverBudget` / `solderReservation`,
  `src/assistant/budget.ts`).
- Ordre de mise en ligne : l'API se déploie AVANT que la console qui appelle ses routes soit poussée.

## Points de vigilance (non couverts par le cadrage, tous testés)

1. **Double clic sur « Terminer », ou relance après une coupure** : aucun outil en double, l'agent activé une fois
   (test dans la tâche 3).
2. **Nom déjà pris** (« Assistant Boutique » existe) : l'agent s'appelle « Assistant Boutique 2 », puis 3, jamais
   un 409 au client (test dans la tâche 1).
3. **Le site de la boutique ne se lit pas** (domaine public illisible, import refusé) : repli sur le domaine
   myshopify, refus affiché dans le chat, « Continuer » reste fermé tant qu'aucune fiche n'existe (tâches 2 et 7).
4. **Une adresse e-mail ou un lien dans le texte de réclamation** : recopiés au caractère près dans l'objectif, même
   quand le modèle échoue ou réécrit (test dans la tâche 4).
5. **L'IA tombe ou le plafond est atteint** : l'objectif vient du gabarit et l'activation réussit quand même (tâche 4).

---

## Lot 0 : maquettes de la mascotte (en direct)

### Tâche 0 : trois propositions animées

**Fichiers :** une page HTML autonome dans le dossier temporaire de la session, publiée en artefact privé.

- [ ] Partir du tracé de `web/components/Logo.tsx` (viewBox 858 × 432). Trois variantes : (A) deux yeux dans la bulle
  du logo ; (B) le logo arrondi en visage, yeux et sourire ; (C) un pictogramme réduit, yeux seuls. Chacune montre les
  quatre états `accueil`, `ecoute`, `reflechit`, `content`, en SVG + CSS seuls (aucune bibliothèque d'animation), et
  s'immobilise sous `prefers-reduced-motion: reduce`.
- [ ] Publier, envoyer le lien à Julien, noter sa variante dans ce plan (section « Décisions »).

## Lot 1 : l'API (un commit par tâche, déploiement `migration=aucune`)

### Tâche 1 : créer l'agent Simple

**Fichiers :**
- Créer : `src/agent/simple.ts`
- Modifier : `src/http/agents.ts` (route), `src/agent/modeles.ts` (constante)
- Test : `tests/agent-simple.test.ts`

**Interfaces :**
- Produit : `MODELE_AGENT_SIMPLE` (`src/agent/modeles.ts`), égal à `MODELE_AGENT_CLAUDE_CODE`, avec un commentaire qui
  dit pourquoi les deux portes partagent la mesure du 2026-10-05.
- Produit : `creerAgentSimple(deps: DepsAgentSimple, tenantId: string): Promise<Issue<{ agent: AgentComplet; siteBoutique: string | null }>>`.
- Produit : `DepsAgentSimple = DepsGestionAgents & { nomDeLEspace(tenantId): Promise<string>; siteDeLaBoutique(tenantId): Promise<string | null> }`.
- Produit : `POST /tenants/:tenantId/agents/simple`, corps vide, 201 `{ agent, siteBoutique }`.

- [ ] **Tests qui échouent** : `crée un brouillon sur Claude Haiku 4.5` (`agent.modele === 'anthropic/claude-haiku-4.5'`,
  `status === 'draft'`) ; `nomme l'agent « Assistant <espace> »` ; `ajoute 2, puis 3 quand le nom est pris`
  (le faux store lève `LabelAgentDejaPris` sur les deux premiers) ; `rend le refus de crédit tel quel` (422,
  message `CREDIT_INSUFFISANT`) ; `rend siteBoutique` (valeur du faux `siteDeLaBoutique`).
- [ ] Vérifier qu'ils échouent : `npx vitest run tests/agent-simple.test.ts`.
- [ ] Écrire `creerAgentSimple` : passe par `creerAgent` (même garde de clé), puis `modifierAgent` pour le modèle et
  `contenu.nom`. Le nom est borné à `MAX_LABEL_AGENT` AVANT le suffixe. Au plus 20 essais de suffixe, puis refus 409.
- [ ] Route dans `registerAgents` (même module `tenant`, même étape d'offre que `POST /agents`).
- [ ] Tests verts, puis `npx vitest run tests/scope-tenant.test.ts tests/parite-adresses.test.ts` : ajouter la
  décision dans `tests/parite/adresses.ts`, forme `exclue`, raison « parcours de console ; Claude Code garde
  create_agent (décision de Julien du 2026-12-21) ».
- [ ] Commit.

### Tâche 2 : l'adresse du site de la boutique

**Fichiers :**
- Créer : `src/shopify/domaine-public.ts`
- Modifier : `src/agent/simple.ts`
- Test : `tests/shopify-domaine-public.test.ts`, `tests/agent-simple.test.ts`

**Interfaces :**
- Produit : `lireDomainePublic(acces: { domaine: string; jeton: string }, appeler: typeof fetch): Promise<string | null>`
  (requête GraphQL `shop { primaryDomain { url } }`, même `API_VERSION_SHOPIFY` que `commandes-lues.ts`).
- Produit : `siteDeLaBoutique(deps, tenantId): Promise<string | null>` : Shopify relié → domaine public, sinon
  `https://<domaine>` ; WooCommerce relié → `adresse` ; rien → `null`.

- [ ] **Tests qui échouent** : `rend primaryDomain.url` ; `rend null sur 401, sur un corps illisible, sur une url
  absente` ; `siteDeLaBoutique retombe sur le domaine myshopify quand la lecture rend null` ; `rend l'adresse
  WooCommerce` ; `rend null sans boutique`.
- [ ] Les faire échouer, écrire, les faire passer. Même appel que `src/shopify/commandes-lues.ts` (`appeler`,
  par défaut `fetchPublic`, même `acces`), réponse lue par `safeParse`.
- [ ] Commit.

### Tâche 3 : terminer et activer

**Fichiers :**
- Modifier : `src/agent/simple.ts`, `src/http/agents.ts`
- Test : `tests/agent-simple.test.ts`

**Interfaces :**
- Consomme : `outilLireFiche`, `outilPasserLaMain`, `HANDLER_LIRE_FICHE`, `HANDLER_PASSER_LA_MAIN`
  (`src/agent/setup/couverture.ts`) ; `ajouterOutilDAgent`, `modifierOutilDAgent` (`src/http/agent-tools.ts`) ;
  `changerStatut` (`src/agent/gestion.ts`) ; `redigerObjectif` (tâche 4).
- Produit : `saisieFinSimple` (Zod) :
  `{ donnees: boolean, transfert: { mode: 'always' | 'business_hours', quand: string 1..2000 } | { mode: 'never', reclamation: string 0..500 } }`.
- Produit : `terminerAgentSimple(deps, tenantId, agentId, corps: unknown, auteur): Promise<Issue<AgentComplet>>`.
- Produit : `POST /tenants/:tenantId/agents/:agentId/simple/terminer`, 200 `{ agent }`.

- [ ] **Tests qui échouent** :
  - `active l'agent avec objectif, ton et les outils voulus` : `status === 'active'` ; `chercher_connaissance` posé et
    actif ; `lire_contact` posé et actif si `donnees` ; `escalader` posé et actif, description = `quand`, si transfert
    oui ; `transfertMode` recopié (`never` pour la branche non) ; `fiche.ton` contient « vouvoie ».
  - `deux appels de suite ne posent aucun outil en double` (un outil par handler après le second appel).
  - `refuse un agent qui n'est pas en brouillon` (409) et `refuse un corps invalide` (400, champ nommé).
  - `refuse sans fiche de connaissance` (422, message du lint `manquesAvantActivation`) : l'activation passe par
    `changerStatut`, donc par le même lint que partout.
  - `ne touche pas au répondeur de l'espace` (le faux `repondeur` n'est jamais appelé).
- [ ] Les faire échouer, écrire. Ordre des écritures : fiche (objectif, ton), puis outils (ajout si absent, sinon
  patch, par handler), puis `transfertMode`, puis le statut. La fiche porte `ficheVersionAttendue` lue au début.
- [ ] Tests verts, décision de parité (`exclue`, même raison), `npx vitest run tests/scope-tenant.test.ts`.
- [ ] Commit.

### Tâche 4 : rédiger l'objectif

**Fichiers :**
- Créer : `src/agent/simple-objectif.ts`
- Test : `tests/agent-simple-objectif.test.ts`

**Interfaces :**
- Produit : `redigerObjectif(deps: { modele: GatewayChatClient | null; nomModele: string; budget: BudgetAssistantDeps }, entree: EntreeObjectif): Promise<string>`.
- Produit : `EntreeObjectif = { espace: string; titresFiches: string[]; donnees: boolean; transfert: 'oui' | 'non'; reclamation: string | null }`.
- Produit : `gabaritObjectif(entree: EntreeObjectif): string` (le repli, exporté pour le test).

- [ ] **Tests qui échouent** :
  - `recopie la réclamation au caractère près en tête, sous « RÈGLE PRIORITAIRE »`, avec
    `reclamation = 'écrivez à sav@boutique.fr ou https://boutique.fr/retours'`, que le modèle réponde, échoue
    ou rende un texte qui réécrit l'adresse.
  - `retombe sur le gabarit` quand `modele` est `null`, quand le budget refuse (`reserverBudget` rend `null`), quand
    l'appel lève, quand la sortie échoue au `safeParse`.
  - `n'envoie au modèle que des titres, dans un bloc délimité`, au plus 30 titres de 120 caractères.
  - `annonce ses bornes dans le schéma` (`objectif` de 1 à 1500 caractères, borne lue dans le schéma Zod).
  - `solde la réservation` dans tous les cas où elle a été prise.
- [ ] Les faire échouer, écrire : le modèle rédige 2 à 4 phrases (qui est l'entreprise, ce que l'agent fait) ; le code
  ajoute ensuite la règle prioritaire et la consigne de connaissance. Modèle : `AGENT_SETUP_MODEL` sur `gatewayAide`.
- [ ] Tests verts, commit.

### Tâche 5 : le défaut du serveur, et le câblage

**Fichiers :**
- Modifier : `src/http/agents.ts` (`GET /agents/modeles`), `src/index.ts` (câblage : **l'annoncer aux sessions
  voisines avant d'éditer**, fichier de câblage partagé)
- Test : `tests/agents-modeles.test.ts` (ou le test existant de la route), `tests/agent-simple-cablage.test.ts`

**Interfaces :**
- Produit : réponse `{ modeles, parDefaut: string }`.

- [ ] **Tests qui échouent** : `GET /agents/modeles rend parDefaut` ; câblage : `les deps de l'agent Simple sont
  posées` avec un `satisfies` sur l'objet INTÉRIEUR (le contrôle des propriétés en trop ne traverse pas un spread),
  et un faux store dont la méthode lit `this` (une méthode détachée y casserait).
- [ ] Écrire, tests verts.
- [ ] Avant de pousser : `npm run typecheck`, `npm run lint`, `npm test`, `npx tsx scripts/auto-attaque.mts`, puis le
  banc PGlite si un store est touché. Commit en plomberie (fichier de câblage partagé), push, CI lue job par job.
- [ ] Déployer : `gh workflow run deploy-scaleway.yml --ref main -f migration=aucune`, approbation de Julien, puis
  sonde : `POST /agents/simple` et `GET /agents/modeles` répondent sur l'image.

## Lot 2 : la console (poussée APRÈS le déploiement du lot 1)

### Tâche 6 : la mascotte et le logo

**Fichiers :**
- Créer : `web/components/Mascotte.tsx`
- Modifier : `web/lib/logos-llm.ts`, `tests/web-icones.test.ts` (ajouter `components/Mascotte.tsx` aux permis, rubrique
  logos), `web/components/AgentConstruction.tsx:343` (la pastille `message` devient la mascotte), `web/app/agents/page.tsx`
  (liste vide, logo)
- Test : `tests/web-logos-llm.test.ts`

**Interfaces :**
- Produit : `<Mascotte etat="accueil" | "ecoute" | "reflechit" | "content" taille?: number />`, décorative
  (`aria-hidden`), immobile sous `prefers-reduced-motion`.
- Produit : `logoAffiche(modele: string, parDefaut: string | null): { src: string; alt: '' } | 'messagingme' | null`.

- [ ] **Tests qui échouent** : `rend 'messagingme' quand modele === parDefaut` ; `rend le logo du fournisseur sinon` ;
  `retombe sur logoDuModele quand parDefaut est null` (console neuve, API ancienne).
- [ ] Écrire la variante choisie au lot 0. Brancher le logo dans les deux usages de `logoDuModele`
  (`web/app/agents/page.tsx:392` et `:591`) sans toucher au nom accessible (alt vide : `agents-entete.spec.ts`).
- [ ] Tests verts, commit.

### Tâche 7 : l'écran de choix et le chat Simple

**Fichiers :**
- Créer : `web/components/AgentSimple.tsx`, `web/components/HorairesEditeur.tsx` (extrait de
  `web/app/parametres/page.tsx:125-210`, que la page réutilise)
- Modifier : `web/app/agents/page.tsx:558-575`, `web/lib/api-agent.ts`
- Test : `web/e2e/agents-simple.spec.ts`

**Interfaces :**
- Produit (`web/lib/api-agent.ts`) : `creerAgentSimple(tenantId): Promise<{ agent: Agent; siteBoutique: string | null }>`,
  `terminerAgentSimple(tenantId, agentId, saisie): Promise<{ agent: Agent }>`.
- Consomme : les fonctions d'import de connaissance déjà utilisées par l'onglet Connaissance (aperçu et import d'un
  site, document, fiche écrite), `getSettings` et `setBusinessHours`.

- [ ] L'écran de choix : la carte « Toutes les options » garde le champ et le bouton `data-testid="agent-creer"`
  TELS QUELS (les e2e `agents-fiche` et `guide-agent` cliquent dessus) ; la carte Simple porte
  `data-testid="agent-simple"`, la mascotte en `accueil`.
- [ ] Le chat, dans l'ordre : accueil ; question 1 (site de la boutique coché d'office s'il existe, sinon un champ
  d'adresse ; « + » : document, autre site, texte, questions-réponses ; mascotte en `reflechit` pendant un import ;
  « Continuer » fermé tant que la base est vide) ; question 2 (cartes de ce qui est relié, puis Oui / Non) ;
  question 3 (Oui → texte « quelles conversations » puis `HorairesEditeur` et « Toujours » / « Seulement pendant ces
  horaires » ; Non → texte « réclamation ou conseiller ») ; « Terminer » ; message de fin exact (section Décisions),
  mascotte en `content`.
- [ ] Les questions-réponses s'enregistrent en fiches écrites (une paire = une fiche, titre = question).
- [ ] **e2e** (routes simulées) : `parcours Simple complet jusqu'au message de fin` ; `le site de la boutique est coché
  d'office` ; `Continuer reste fermé sans fiche` ; `un refus de crédit au premier clic s'affiche avec Recharger` ;
  `la branche Non envoie mode never et le texte tel quel` ; `agent-creer marche toujours`.
- [ ] Suite racine entière (`npm test`, des tests racine lisent `web/`), `npm run lint` dans `web/`, build, e2e
  lancés sur un serveur démarré à la main (CLAUDE.md, § e2e). Commit, push.

## Lot 3 : la doc et l'aide

### Tâche 8 : tout ce qu'une fonction livrée embarque

**Fichiers :** `features.md` (section Agent IA), `docs/aide/fiches/construire-un-agent-ia.md` (publique : son
empreinte, sa version `en/` et `pt/`), `documentation.md` (les deux routes, le modèle Simple, le logo par défaut),
`docs/JOURNAL-TECHNIQUE.md`.

- [ ] Décrire le mode Simple et le logo dans `features.md`, relire la fiche, mettre son empreinte, `npx vitest run
  tests/aide-proposer.test.ts` vert AVANT le push.
- [ ] `npm run vitrine:aide`, `npm run vitrine:anglais`, `npm run vitrine:portugais`, `npm run aide:captures` pour
  l'écran de choix ; tests de la vitrine verts.
- [ ] Commit, push, puis `aide:charger` en production.
- [ ] L'essai réel (Méthode de livraison), puis `/sync`.

---

## Suite du 2026-12-22 : les retours de Julien à la première ouverture de l'écran

Trois demandes, qui remplacent les décisions correspondantes du 21 :

1. **Deux cartes de taille ÉGALE, chacune avec un seul bouton « Commencer ».** Le champ du nom quitte la carte « Toutes les
   options » : demandé d'un côté et pas de l'autre, il la faisait paraître plus compliquée.
2. **La première question est la même des deux côtés : « Nommez cet agent IA ».** Le nom est interne ; celui que l'agent se
   donne reste « Assistant <espace> » en mode Simple. Un nom déjà pris est refusé (plus de suffixe quand le nom est saisi).
3. **Le client COCHE ce que l'agent peut utiliser**, champ par champ (remplace « un seul oui/non »).

Choix techniques :

- **Le choix est tenu par le serveur**, dans `lire_contact` : ce qui n'est pas coché ne part pas au modèle. Il se range dans
  `agent_tools.output_paths` (« l'agent lit ces champs, et rien d'autre », comme un connecteur) : **aucune migration**. Vide =
  tout, donc aucun agent existant ne change.
- **Tout ce que l'outil rend est montré**, y compris les étiquettes et la dernière analyse (« Ses échanges précédents »), qu'il
  rendait sans que l'écran le dise. Clés et règle de lecture : `web/lib/partage/donnees-agent.ts`, commun aux deux côtés.
- **Une carte entièrement cochée se range en joker** (`champs:*`, `hubspot:*`) : un champ créé demain y entre. Partiellement
  cochée, elle énumère ses champs, et un champ neuf reste dehors jusqu'à ce qu'on le coche.
- **Tout est coché au départ** : on décoche ce que l'on ne veut pas. Rien de coché = l'outil n'est pas posé.
- **Le même choix se rouvre dans l'onglet Outils** (« Lire la fiche du contact », Modifier).
- **L'ancienne console reste servie** : `donnees: true | false` et une création sans nom sont encore acceptés.

### Méthode de livraison de la suite

**Implémenteur par lot + revue du diff**, parce que le filtre décide de ce qu'un agent en service lit d'un client (un chemin que
la production emprunte). Deux lots : l'API d'abord, déployée, puis la console et l'aide. Une relecture indépendante pour les
deux. **Essai réel** : l'essai 404 mis à jour, avec un champ décoché que l'agent doit déclarer ne pas connaître.
