# Klaviyo, lot A : un flow Klaviyo envoie un modèle WhatsApp (plan d'implémentation)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** la page Scénario > Automation > Klaviyo fabrique ce qu'un marchand colle dans l'action « Webhook » d'un flow
Klaviyo (adresse, en-tête, corps JSON) pour envoyer un modèle WhatsApp ou lancer un scénario au profil qui traverse le flow.

**Architecture:** aucune route neuve. Le corps fabriqué vise `POST /v1/sends` et passe par le cœur `lancerEnvoiPublic`
tel qu'il est. Une fonction pure (`web/lib/klaviyo-flow.ts`) traduit le choix de l'écran en corps ; un test racine prouve
que ce corps, une fois les variables Klaviyo remplies, passe les schémas du serveur. La page crée une clé d'API dédiée
(droit `sends:create` seul) par la route existante.

**Tech Stack:** Next.js (console `web/`), vitest (racine et `web/`), API Fastify inchangée.

**Spec:** `docs/superpowers/specs/2026-12-04-integration-klaviyo-design.md`, § « Lot A ».

## Méthode de livraison

**En direct, sans agent**, parce que le lot ne touche aucun chemin que la production emprunte : il ajoute une page et une
fonction pure qui fabriquent un corps pour une route existante, tout est réversible par un retrait de la page, et le
critère central (le corps passe les schémas du serveur) est vérifiable mécaniquement par un test. Une relecture
indépendante en fin de lot, comme pour tout lot.

**Essai réel qui clôt le lot** : dans un compte Klaviyo (celui de Julien ou un compte gratuit qu'il ouvre), un flow de
test à une action Webhook remplie depuis la page, déclenché pour un profil au +33633921577. Attendu : le modèle arrive
avec la variable d'événement remplie ; un second déclenchement le même jour n'envoie rien (`idempotency_key_reused` dans
l'activité du webhook chez Klaviyo) ; un profil dont le prénom contient un guillemet double montre ce que Klaviyo fait du
JSON (voir Review Focus) ; et on note si l'action Webhook existe sur l'offre gratuite de Klaviyo.

**Où l'exécuter** : le dossier partagé a 85 commits de retard sur `origin/main` et porte le travail non commité d'autres
sessions. Le lot se fait dans une copie à part du code (mémoire `copie-a-part-arbre-partage`, à demander à Julien),
publiée en plomberie sur `origin/main`.

## Écarts à la spec

- **Pas de fonction d'offre `klaviyo`** : la Free n'a pas de console (fonction `console`, `src/offres/offres.ts`), donc
  une page de la console est déjà réservée au Pro et au-delà. La fonction ne se créera qu'au lot B si une route serveur
  propre à Klaviyo en a besoin.
- **Un scénario se lance sans variables** : le cœur refuse des variables par destinataire sur un scénario, et le modèle
  d'ouverture d'un scénario prend ses valeurs sur la fiche. Les données d'événement Klaviyo n'atteignent donc qu'un
  modèle envoyé seul ; la page le dit.
- **La clé d'idempotence porte l'identifiant Meta du modèle**, pas son nom et sa langue : un nom de modèle va jusqu'à
  512 caractères et la clé s'arrête à 255 (`CLE_IDEMPOTENCE_MAX`). L'identifiant est propre à un nom et une langue.

## Global Constraints

- Adresse : `BASE` de `web/lib/http.ts` suivi de `/v1/sends` ; en-tête `Authorization: Bearer <clé>` (`makeRequireApiKey`).
- Clé d'API : nom exact `Klaviyo`, droits `['sends:create']`, créée par `createApiKey` (`web/lib/api/integrations.ts`).
- Corps d'un modèle : `idempotencyKey` = `klaviyo:{{ person.phone_number }}:<id du modèle>` ; `target.template` = `{ name,
  language }` ; `recipients` = un seul destinataire, `phone` = `{{ person.phone_number }}` ; `params` = une entrée par
  position `1..N`, source `{ type: 'literal', value: <variable Klaviyo ou texte> }`, `fallback` seulement s'il est saisi.
- Corps d'un scénario : `idempotencyKey` = `klaviyo:{{ person.phone_number }}:<code scn_>` ; `target.scenario` = le code ;
  `category` = `utility`, ou `marketing` si « Envoi marketing » est coché ; ni `params` ni `variables`.
- « Envoi marketing » coché : le destinataire porte `consent: 'opted_in'` et `consentSource: 'klaviyo'`. Décoché : aucune
  de ces deux clés.
- Le nombre de variables d'un modèle est `varCountOf(body)` (`web/lib/fields.ts`), la règle des campagnes.
- Seuls les modèles `APPROVED` et les scénarios qui ont un `code` sont proposés.
- `web/lib/klaviyo-flow.ts` n'importe rien qui passe par l'alias `@/` : le test racine l'importe directement.
- Aucun texte de `web/app/developers/` ni des pages de documentation n'écrit « Klaviyo » (`tests/outils-tiers.ts`) : la
  recette vit dans la page de la console et la fiche d'aide.
- Vouvoiement dans la console (`tests/web-vouvoiement.test.ts`) ; formes et icônes de la console seulement
  (`tests/web-formes.test.ts`, `tests/web-icones.test.ts`) ; libellés bilingues par `t('…', '…')`.
- Aucun tiret cadratin ni demi-cadratin dans les textes écrits.

## Review Focus

1. **Une valeur Klaviyo qui contient un guillemet double ou un retour à la ligne** (prénom, titre de produit) : Klaviyo
   l'insère brute dans le JSON, qui devient illisible, et notre serveur répond 400 (Klaviyo classe alors l'appel en
   « Skipped »). La page le dit sous le corps ; l'essai réel mesure le cas, et un filtre d'échappement Klaviyo qui marche
   part au backlog s'il en existe un. Test : un texte fixe saisi dans la console qui contient `"` sort échappé (Tâche 1).
2. **Un profil sans téléphone** : `phone` vaut `""`, le destinataire est écarté sans erreur et rien ne part. La page
   conseille le filtre de flow « Phone Number is set ». Test : corps rendu avec un téléphone vide, `schemaCorps` passe et
   `schemaDestinataire` rend un destinataire sans `phone` (Tâche 1).
3. **Deux passages du même profil dans le même modèle en 24 h** (deux commandes le même jour) : le second rend
   `idempotency_key_reused` et rien ne part, règle reprise de l'action de workflow HubSpot. La page le dit. Test : deux
   corps rendus avec des valeurs différentes portent la même clé (Tâche 1).
4. **Une variable sans valeur** (profil sans prénom) : sans repli, le destinataire est écarté (`missing`) ; avec repli,
   le repli part. La page propose un repli par variable. Test : un `fallback` saisi apparaît dans `params`, un repli vide
   n'y apparaît pas (Tâche 1).
5. **Une rafale** (flow « ajouté au segment » lancé sur des milliers de profils) : au-delà du plafond d'appels de l'offre
   (60 par minute en Pro), l'API répond 429 et Klaviyo réessaie jusqu'à 17 fois sur 24 h. Rien ne se perd, l'envoi est
   retardé ; le quota quotidien de modèles de l'API (2 000 en Pro) s'applique. La page le dit sans chiffre (« le plafond
   d'appels par minute et le quota quotidien d'envois de votre offre »), avec un lien vers Paramètres > Offre : les
   chiffres changent d'une offre à l'autre et la console ne les lit pas aujourd'hui.

---

### Tâche 1 : la fabrique du corps, et sa parité avec le serveur

**Files:**
- Create: `web/lib/klaviyo-flow.ts`
- Test: `tests/klaviyo-flow-corps.test.ts`

**Interfaces:**
- Produces :
  - `type CibleFlow = { kind: 'modele'; id: string; name: string; language: string; nbVariables: number } | { kind: 'scenario'; code: string }`
  - `type ValeurVariable = { kind: 'profil'; cle: CleProfil } | { kind: 'evenement'; chemin: string } | { kind: 'texte'; texte: string }`
  - `type CleProfil = 'first_name' | 'last_name' | 'email' | 'phone_number'`
  - `const TAGS_PROFIL: ReadonlyArray<{ cle: CleProfil; libelle: readonly [string, string] }>` (libellés fr, en)
  - `interface ChoixFlow { cible: CibleFlow; valeurs: ValeurVariable[]; replis: string[]; marketing: boolean }`
  - `function cheminEvenementValide(chemin: string): boolean` : `^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$`, 100 caractères au plus
  - `function valeurKlaviyo(v: ValeurVariable): string` : `{{ person.<cle> }}`, `{{ event.<chemin> }}` ou le texte tel quel
  - `function corpsDuFlow(choix: ChoixFlow): Record<string, unknown>` : le corps décrit dans Global Constraints ; lève une
    `Error` si `valeurs.length !== nbVariables` ou si un chemin d'événement est invalide
  - `function texteDuCorps(choix: ChoixFlow): string` : `JSON.stringify(corpsDuFlow(choix), null, 2)`
  - `const NOM_CLE_KLAVIYO = 'Klaviyo'`, `const DROITS_CLE_KLAVIYO = ['sends:create'] as const`

- [ ] **Step 1 : écrire le test racine `tests/klaviyo-flow-corps.test.ts`**

Il importe `../web/lib/klaviyo-flow`, `schemaCorps` et `schemaDestinataire` de `../src/api/envoi-public`,
`validateParamMapping` de `../src/crm/template`, `cleIdempotence` et `CLE_IDEMPOTENCE_MAX` de `../src/api/idempotence`.
Une aide locale `rendre(texte, valeurs)` remplace chaque `{{ person.x }}` et `{{ event.y }}` par la valeur donnée, brute,
comme Klaviyo, puis `JSON.parse`. Cas :

```ts
it('un modèle à deux variables rendu par Klaviyo passe les schémas du serveur', () => {
  const corps = rendre(texteDuCorps({ cible: modele(2), valeurs: [{ kind: 'profil', cle: 'first_name' }, { kind: 'evenement', chemin: 'extra.checkout_url' }], replis: ['', ''], marketing: false }),
    { 'person.phone_number': '+33633921577', 'person.first_name': 'Léa', 'event.extra.checkout_url': 'https://boutique.fr/panier/1' });
  expect(schemaCorps.safeParse(corps).success).toBe(true);
  expect(validateParamMapping(corps.params, { accepterVariables: true })).toEqual([
    { position: 1, source: { type: 'literal', value: 'Léa' } },
    { position: 2, source: { type: 'literal', value: 'https://boutique.fr/panier/1' } },
  ]);
  expect(schemaDestinataire.safeParse(corps.recipients[0]).data).toEqual({ phone: '+33633921577' });
  expect(cleIdempotence(undefined, corps)).toEqual({ ok: true, cle: `klaviyo:+33633921577:${modele(2).id}` });
});
```

Et, chacun avec son `it` :
- un nom de modèle de 512 caractères donne une clé de `CLE_IDEMPOTENCE_MAX` caractères au plus ;
- « Envoi marketing » : `recipients[0]` porte `consent: 'opted_in'` et `consentSource: 'klaviyo'` ; décoché, aucune des deux clés ;
- un scénario : `target` vaut `{ scenario: 'scn_abc' }`, `category` vaut `utility` (`marketing` si coché), pas de `params`, et le corps passe `schemaCorps` ;
- un téléphone rendu vide : `schemaCorps` passe, et `schemaDestinataire` rend un objet sans `phone` (Review Focus 2) ;
- deux rendus aux valeurs différentes portent la même `idempotencyKey` (Review Focus 3) ;
- un repli saisi `client` apparaît en `fallback` de sa position ; un repli vide n'ajoute pas de clé `fallback` (Review Focus 4) ;
- un texte fixe `Taille 12"` sort échappé et le corps se relit (Review Focus 1) ;
- `cheminEvenementValide` refuse `''`, `extra..url`, `extra url`, `{{ x }}`, `a"b`, et un chemin de 101 caractères ; accepte `extra.checkout_url` et `Total` ;
- `corpsDuFlow` lève si le nombre de valeurs diffère de `nbVariables`.

- [ ] **Step 2 : lancer le test, le voir échouer**

Run : `npx vitest run tests/klaviyo-flow-corps.test.ts`
Attendu : FAIL, module `web/lib/klaviyo-flow` introuvable.

- [ ] **Step 3 : écrire `web/lib/klaviyo-flow.ts`** selon les signatures ci-dessus, sans import `@/`.

- [ ] **Step 4 : relancer le test**

Run : `npx vitest run tests/klaviyo-flow-corps.test.ts`
Attendu : PASS, tous les cas.

- [ ] **Step 5 : le vérifier dans les deux sens** : remplacer `'literal'` par `'variable'` dans `corpsDuFlow`, constater
l'échec du premier cas (`validateParamMapping` rend `null`), restaurer, relancer vert.

- [ ] **Step 6 : commit local** (`git commit --only web/lib/klaviyo-flow.ts tests/klaviyo-flow-corps.test.ts`).

### Tâche 2 : la page Scénario > Automation > Klaviyo

**Files:**
- Create: `web/app/automations/klaviyo/page.tsx` (calquée sur `web/app/automations/hubspot/page.tsx`, `active="automations-klaviyo"`)
- Create: `web/components/AutomationsKlaviyo.tsx`
- Modify: `web/lib/nav.ts` : `{ key: 'automations-klaviyo', href: '/automations/klaviyo', label: t('Klaviyo', 'Klaviyo') }`
  entre HubSpot et « Autres », toujours visible (aucun branchement n'est requis au lot A)
- Modify: les attentes de `web/lib/nav.test.ts` qui figent les enfants d'Automation, s'il y en a
- Regenerate: la carte de la console par `npm run aide:carte` (`tests/aide-carte.test.ts`)

**Interfaces:**
- Consumes : `TAGS_PROFIL`, `cheminEvenementValide`, `texteDuCorps`, `NOM_CLE_KLAVIYO`, `DROITS_CLE_KLAVIYO` (Tâche 1) ;
  `listTemplates`/`TemplateSummary` (`web/lib/api/templates.ts`), `listWorkflows` (`web/lib/api/scenarios.ts`),
  `listApiKeys`/`createApiKey` (`web/lib/api/integrations.ts`), `varCountOf` (`web/lib/fields.ts`), `BASE` (`web/lib/http.ts`).

Ce que la page montre, de haut en bas :
1. Titre « Automations Klaviyo », intro : un flow Klaviyo envoie un modèle WhatsApp ou lance un scénario, par l'action
   Webhook du flow.
2. **Ce que vous envoyez** : « Un modèle » ou « Un scénario » ; la liste des modèles approuvés (nom et langue) ou des
   scénarios qui ont un code ; la case « Envoi marketing » avec sa phrase d'attestation (« Vous attestez que ces
   personnes ont accepté de recevoir vos messages marketing sur WhatsApp »).
3. **Les variables** (modèle seulement) : une ligne par `{{n}}`, une liste « Prénom, Nom, E-mail, Téléphone, Donnée de
   l'événement…, Texte fixe… », un champ pour le chemin ou le texte, un champ « Si vide ». Un chemin invalide se signale
   sous son champ et le corps n'est pas affiché. Pour un scénario : la phrase de l'écart à la spec.
4. **À coller dans Klaviyo** : trois blocs avec un bouton Copier chacun : l'adresse, l'en-tête (`Authorization` et
   `Bearer <clé>`), le corps. La clé : si aucune clé active ne s'appelle `Klaviyo`, un bouton « Créer la clé Klaviyo » ;
   créée, elle s'affiche dans le bloc de l'en-tête avec « Copiez-la maintenant : elle ne se réaffichera pas » ; si une clé
   `Klaviyo` existe déjà, le bloc dit de reprendre celle déjà collée, avec « Créer une nouvelle clé ». Un refus de la
   route (plafond de clés de l'offre) s'affiche tel quel.
5. **Bon à savoir** : les quatre phrases du Review Focus 1, 2, 3 et 5 ; et le chemin de la recette chez Klaviyo (Flows >
   le flow > glisser « Webhook » > coller l'adresse, « Add Headers », le corps).

- [ ] **Step 1 : écrire la page, le composant et l'entrée de barre.**
- [ ] **Step 2 : `npm run aide:carte` à la racine.**
- [ ] **Step 3 : vérifications console**

Run : `cd web && npx tsc --noEmit && npm run lint && npm test`
Attendu : aucun échec.

- [ ] **Step 4 : la suite racine entière** (des tests racine lisent `web/`)

Run : `npm run typecheck && npm run lint && npm test`
Attendu : aucun échec, `tests/web-carte-console.test.ts`, `tests/aide-carte.test.ts`, `tests/web-vouvoiement.test.ts`,
`tests/web-formes.test.ts` et `tests/web-icones.test.ts` compris.

- [ ] **Step 5 : voir la page** dans un serveur Next démarré soi-même (mémoire `pieges-e2e-console`), connecté à la SANDBOX
en lecture : un modèle à variables choisi, le corps affiché, Copier qui copie. Capture d'écran pour le bilan.

- [ ] **Step 6 : commit local** des fichiers de la tâche, liste construite de ce qu'on a touché.

### Tâche 3 : ce que la fonction embarque (fonctionnel, manuel, aide)

**Files:**
- Modify: `features.md` : une section « Klaviyo : envoyer un modèle WhatsApp depuis un flow (Scénario > Automation >
  Klaviyo) » après « Webhooks entrants », qui dit ce que la page fabrique, le marketing attesté, les quatre limites du
  Review Focus, et que rien d'autre de Klaviyo n'est branché (segments et remontée : lots B et C).
- Modify: `documentation.md` : une phrase dans la partie de l'API publique : l'envoi depuis un flow Klaviyo n'a pas de
  route propre, il passe par `/v1/sends` et `lancerEnvoiPublic`, le corps vient de `web/lib/klaviyo-flow.ts`.
- Create: `docs/aide/fiches/envoyer-un-whatsapp-depuis-un-flow-klaviyo.md` et sa version `docs/aide/fiches/en/`
  (`publique: oui`, `ecran: automations-klaviyo`, `source_section` = le titre exact de la section, empreinte donnée par
  `npm run aide:proposer`, rubrique et rang voisins de `integrer-whatsapp-a-hubspot.md`).
- Regenerate: `npm run vitrine:aide` (la fiche publique devient une page de la vitrine).

- [ ] **Step 1 : écrire la section, la phrase et les deux fiches.**
- [ ] **Step 2 : `npm run vitrine:aide`.**
- [ ] **Step 3 : vérifier**

Run : `npx vitest run tests/aide-proposer.test.ts tests/aide-fiches-format.test.ts && npm test`
Attendu : aucun échec.

- [ ] **Step 4 : commit local.**

### Tâche 4 : relecture, publication, essai réel

- [ ] **Step 1 : une relecture indépendante du lot** (correctness, cas limites, sécurité de la clé affichée, rayon de
souffle sur `nav.ts` et la carte). Un rouge se corrige, les jaunes vont au `todo.md`.
- [ ] **Step 2 : publier** : `git fetch`, rejouer les commits sur `origin/main` en plomberie, compter les fichiers du
commit (liste non vide, aucun intrus), `git push origin <sha>:main`. Un push qui touche `web/` lance la CI de la console
(environ 16 minutes) : la regarder en arrière-plan, verdict job par job (`gh run view <id> --json jobs`).
- [ ] **Step 3 : `npm run aide:charger` en production** une fois la CI verte (la fiche entre dans l'aide de la console).
- [ ] **Step 4 : l'essai réel** de la section « Méthode de livraison », avec Julien pour le compte Klaviyo ; le résultat
entre dans `docs/prive/ESSAIS-REELS.md`.

## Hors lot

- Un outil Claude dédié : Claude sait déjà écrire un corps de `/v1/sends` depuis la documentation de l'API.
- Un nom de flow dans la ligne de Campagnes, des plafonds propres aux flows : l'approche A2 de la spec, si un marchand
  bute sur le plafond de l'API.
- Le filtre d'échappement Klaviyo (Review Focus 1), selon ce que l'essai réel mesure.
