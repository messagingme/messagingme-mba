# Segments enregistrés du mini CRM, plan d'implémentation

> **Pour l'implémenteur :** exécuter tâche par tâche (superpowers:executing-plans). Cases `- [ ]` pour le suivi.

**But :** enregistrer une combinaison de filtres du mini CRM sous un nom, et la réappliquer d'un clic dans le mini CRM
et à l'étape Audience d'une campagne.

**Architecture :** une table par espace garde l'objet `ContactFilters` (JSON) sous un nom. Un module de routes
`tenant` le lit et l'écrit, en revalidant les filtres par `normalizeContactFilters`. Un composant en tête de
`ContactFilterPanel` les propose ; comme le CRM et l'audience montent ce même panneau, les deux en profitent.

**Pile :** Fastify, Postgres (`pg`), Next.js, vitest.

**Spec :** `docs/superpowers/specs/2026-12-01-segments-enregistres-design.md` (lire avant de commencer).

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante du diff en fin de lot** (j'implémente dans la session, un
relecteur unique relit). Raison : un segment désigne QUI reçoit une campagne, et un filtre perdu en route (filtres vides)
vise tout l'espace ; ce risque se juge dans le diff, pas seulement par des tests verts.

**Essai réel qui clôt la feature :** sur l'espace SANDBOX en production, poser « a commandé » et « numéro commence par
06 », enregistrer le segment, recharger la page, l'appliquer dans le mini CRM (même nombre de contacts qu'avant
l'enregistrement), puis l'appliquer à l'étape Audience d'une nouvelle campagne (même nombre), sans lancer la campagne.

**Ordre de mise en production :** lot 1 (migration, puis API) déployé AVANT de pousser le lot 2 (écran) : la console
part chez Vercel au push et appellerait sinon une route absente. Le composant tolère quand même un 404 (il se cache).

## Contraintes globales

- Migration **0333** : 0332 est réservée par `0332_audiences_pub.sql` d'une session voisine (non poussée). Relire
  `npm run migrations` et `git ls-tree origin/main db/migrations/` juste avant de commiter.
- Nom : 1 à 80 caractères après `trim`, unique par espace sans tenir compte de la casse. 200 segments au plus par espace.
- Libellé à l'écran : « Segments enregistrés » (jamais « Segments » seul : « Segments Shopify » existe).
- Vouvoiement dans la console (`tests/web-vouvoiement.test.ts`), pas de tiret cadratin ni demi-cadratin.
- Chaque requête SQL du store porte `tenant_id = $1`.
- `src/server.ts` est un fichier de câblage partagé : annoncer avant de l'éditer, commiter en plomberie (`CLAUDE.md`).
- `src/http/contacts.ts` porte du travail non commité d'une session voisine, qui exporte déjà `normalizeContactFilters`.
  Si `origin/main` l'exporte au moment du lot, l'importer ; sinon ajouter le seul mot `export` dans ce fichier.

## Points de vigilance (ce qu'aucun test d'une tâche ne couvre seul)

1. Des filtres stockés qui ne passent plus la validation (critère retiré, clé de champ supprimée) : la lecture rend le
   segment marqué `illisible`, et l'écran refuse de l'appliquer. Test : tâche 2.
2. Des filtres stockés qui se normalisent en `{}` : refusés à l'enregistrement (400 « aucun filtre »), et marqués
   `illisible` à la lecture. Test : tâches 2 et 3.
3. Deux noms qui ne diffèrent que par la casse ou les espaces : 409. Test : tâche 2.
4. Un segment d'un autre espace (id deviné) : 404, jamais lu ni modifié. Test : `tests/scope-tenant.test.ts` le couvre
   dès que le module est au registre en classe `tenant` ; tâche 2 ajoute le cas sur le store.
5. Le préfixe `06 12` avec espace, `0033 6`, `+33 6`, `336` : tous donnent `+336`/`+3361 2…`. Test : tâche 1.

---

### Tâche 1 : le préfixe de numéro national (serveur)

**Fichiers :**
- Modifier : `src/crm/phone.ts` (nouvelle fonction)
- Modifier : `src/crm/contact-store.pg.ts:2419-2423` (la clause `phonePrefix` l'utilise)
- Test : `tests/phone-prefixe.test.ts`

**Interfaces :**
- Produit : `prefixeE164(saisi: string): string`

- [ ] **Étape 1 : écrire le test qui échoue**

```ts
import { describe, it, expect } from 'vitest';
import { prefixeE164 } from '../src/crm/phone';

describe('prefixeE164', () => {
  it.each([
    ['06', '+336'], ['06 12', '+33612'], ['06.12', '+33612'], ['0033 6', '+336'],
    ['+33 6', '+336'], ['+336', '+336'], ['336', '+336'], ['+1', '+1'], ['  07 ', '+337'],
  ])('%s donne %s', (saisi, attendu) => { expect(prefixeE164(saisi)).toBe(attendu); });
  it('rend une saisie sans chiffre telle quelle, sans le +', () => { expect(prefixeE164('abc')).toBe('abc'); });
});
```

- [ ] **Étape 2 :** `npx vitest run tests/phone-prefixe.test.ts` → FAIL (`prefixeE164` absent).
- [ ] **Étape 3 : implémenter `prefixeE164`** : retirer espaces, points, tirets, parenthèses ; `+…` gardé ; `00…` → `+…` ;
  `0…` → `+33…` (France, le défaut de `normalizePhone`) ; chiffres seuls → `+…` ; toute autre saisie rendue telle quelle
  (le `like` ne trouvera personne, comme aujourd'hui). Brancher dans la clause SQL : `motifLike(prefixeE164(f.phonePrefix))`.
- [ ] **Étape 4 :** le test passe ; `npx vitest run tests/contacts` reste vert ; `grep -rn phonePrefix tests/` relu pour
  un test qui attendrait l'ancienne comparaison brute.
- [ ] **Étape 5 : commit** `--only src/crm/phone.ts src/crm/contact-store.pg.ts tests/phone-prefixe.test.ts`.

### Tâche 2 : la table et le store

**Fichiers :**
- Créer : `db/migrations/0333_segments_enregistres.sql`
- Créer : `src/crm/segments-enregistres.pg.ts`
- Test : `tests/integration/segments-enregistres.integration.test.ts` (Postgres de la CI, prouvé avant push sur le banc
  PGlite, recette `brain/LEARNINGS.md` 2026-11-17)

**Interfaces :**
- Produit :
  ```ts
  export interface SegmentEnregistre { id: string; nom: string; filtres: unknown; creePar: string | null; modifieLe: Date }
  export class NomDeSegmentPris extends Error {}
  export class TropDeSegments extends Error {}
  export class PgSegmentsEnregistresStore {
    constructor(pool: Pool)
    lister(tenantId: string): Promise<SegmentEnregistre[]>            // trié par nom
    creer(tenantId: string, nom: string, filtres: ContactFilters, par: string | null): Promise<SegmentEnregistre>
    modifier(tenantId: string, id: string, patch: { nom?: string; filtres?: ContactFilters }): Promise<SegmentEnregistre | null>
    supprimer(tenantId: string, id: string): Promise<boolean>
  }
  export const MAX_SEGMENTS_PAR_ESPACE = 200;
  export const MAX_NOM_SEGMENT = 80;
  ```
  `filtres` est rendu brut (`unknown`) : la route le revalide, le store ne juge pas.

- [ ] **Étape 1 : migration.** Table `segments_enregistres` : `id uuid pk default gen_random_uuid()`, `tenant_id uuid not
  null` (clé étrangère vers `tenants`, `on delete cascade`), `nom text not null check (char_length(nom) between 1 and
  80)`, `filtres jsonb not null`, `cree_par uuid null`, `cree_le`/`modifie_le timestamptz not null default now()`.
  Index unique `(tenant_id, lower(nom))`. Table neuve, rien ne la lit : `set local lock_timeout = '5s'` suffit.
  Vérifier comment la suppression d'un espace et la purge RGPD traitent leurs tables (`grep -rn "delete from tenants"
  src/`) : si une liste les nomme, y ajouter la table, et la migration devient bloquante (poussée seule, appliquée avant).
- [ ] **Étape 2 : tests d'intégration qui échouent** : créer puis lister (ordre par nom) ; `Achats` puis ` achats `
  → `NomDeSegmentPris` (23505 traduit) ; le 201e → `TropDeSegments` ; `modifier`/`supprimer` avec l'id d'un autre espace
  → `null`/`false` et la ligne intacte ; `modifier` du nom vers un nom pris → `NomDeSegmentPris`.
- [ ] **Étape 3 : implémenter le store.** Le plafond se compte dans la même transaction que l'insertion
  (`select count(*) ... for update` n'existe pas sur un agrégat : verrou d'avis par espace, `pg_advisory_xact_lock`, pris
  par le client de la transaction, jamais `this.pool`, cf. `CLAUDE.md`). `nom` stocké après `trim`.
- [ ] **Étape 4 :** suite d'intégration verte sur le banc PGlite ; `npm run typecheck`.
- [ ] **Étape 5 : commit** `--only` des trois fichiers.

### Tâche 3 : les routes

**Fichiers :**
- Créer : `src/http/segments-enregistres.ts`
- Modifier : `src/server.ts` (registre `modulesDeRoutes`, classe `tenant` ; dépendance construite dans `src/index.ts`
  comme les autres stores). Annonce aux sessions voisines avant l'édition, commit en plomberie.
- Modifier si besoin : `src/http/contacts.ts` (le mot `export`, cf. contraintes)
- Test : `tests/http-segments-enregistres.test.ts` (faux store en classe dont les méthodes lisent `this`)

**Interfaces :**
- Consomme : `PgSegmentsEnregistresStore` (tâche 2), `normalizeContactFilters(raw: unknown): ContactFilters`,
  `filtersActive(f: ContactFilters): boolean`, `FiltreContactInvalide`.
- Produit (même garde que les routes du mini CRM, `garde` = admin) :
  - `GET /tenants/:tenantId/contacts/segments-enregistres` → `{ segments: Array<{ id, nom, filtres: ContactFilters | null, illisible: boolean, modifieLe }> }`
  - `POST .../segments-enregistres` corps `{ nom, filtres }` → 201 le segment
  - `PATCH .../segments-enregistres/:id` corps `{ nom?, filtres? }` → 200 ; 404 inconnu
  - `DELETE .../segments-enregistres/:id` → 204 ; 404 inconnu
  - Refus : 400 nom vide ou trop long, 400 « aucun filtre » si `!filtersActive(normalizeContactFilters(filtres))`, 400
    message de `FiltreContactInvalide`, 409 nom pris, 409 plafond atteint.

- [ ] **Étape 1 : tests qui échouent** : POST de filtres `{}` → 400 et rien d'écrit ; POST avec `risque: 'inconnu'` → 400 ;
  GET d'un segment dont les filtres stockés lèvent `FiltreContactInvalide` → `illisible: true, filtres: null` et les
  autres segments rendus ; GET d'un segment stocké `{}` → `illisible: true` ; POST ok rend les filtres NORMALISÉS (pas le
  corps brut) ; PATCH du nom seul ne touche pas aux filtres ; DELETE d'un id inconnu → 404.
- [ ] **Étape 2 :** `npx vitest run tests/http-segments-enregistres.test.ts` → FAIL.
- [ ] **Étape 3 : implémenter**, l'espace lu par `espaceVerifie(req)`, l'auteur par l'identité de la session.
- [ ] **Étape 4 :** test vert ; `npx vitest run tests/scope-tenant.test.ts` vert (la route y entre seule) ;
  `npm run typecheck` ; `npm run lint` ; `npx tsx scripts/auto-attaque.mts` ; `npm test` entier.
- [ ] **Étape 5 : commit** (plomberie pour `src/server.ts`, `src/index.ts`), push, CI lue job par job, relecture
  indépendante du lot 1 (tâches 1 à 3), puis déploiement `migration=avant` et relecture en base de la table (colonnes,
  contrainte du nom, index unique).

### Tâche 4 : l'écran

**Fichiers :**
- Créer : `web/lib/segments-enregistres.ts` (lecture défensive de la réponse, appels des quatre routes)
- Créer : `web/components/SegmentsEnregistres.tsx`
- Modifier : `web/components/ContactFilterPanel.tsx` (le monter en tête du panneau)
- Modifier : `web/lib/campagne-brouillon.ts` (champ optionnel `segmentNom` de l'audience, repris défensivement)
- Test : `web/lib/segments-enregistres.test.ts`, cas ajouté dans `web/lib/campagne-brouillon.test.ts`

**Interfaces :**
- Consomme : les routes de la tâche 3.
- Produit : `segmentsEnregistresDe(v: unknown): SegmentEnregistreVue[] | null` (`null` si la réponse est illisible ou si
  la route rend 404) ; `<SegmentsEnregistres tenantId filters onApply(f: ContactFilters, nom: string) />`.

- [ ] **Étape 1 : tests qui échouent** : `segmentsEnregistresDe` écarte une entrée sans `id` ou sans `nom`, garde une
  entrée `illisible` sans filtres ; rend `null` pour un objet sans `segments`. Le brouillon garde et relit `segmentNom`,
  et l'ignore s'il n'est pas une chaîne.
- [ ] **Étape 2 :** tests rouges, puis implémentation. Comportement de l'écran :
  - Liste déroulante « Segments enregistrés » (cachée si la lecture rend `null`) ; un segment illisible y figure grisé
    avec « à refaire : un de ses filtres n'existe plus ».
  - Choisir un segment appelle `onChange(filtres)` du panneau : les filtres posés sont REMPLACÉS par ceux du segment.
  - Bouton « Enregistrer comme segment » visible si `filtersActive(filters)` : demande un nom dans la modale de la
    console (`tests/web-formes.test.ts` : une seule modale), puis POST. Un segment appliqué offre aussi « Remplacer »
    (PATCH des filtres courants), « Renommer » et « Supprimer » (confirmation par `e2e/aide/confirmation.ts` côté e2e).
  - Les refus de l'API s'affichent tels quels sous le contrôle.
- [ ] **Étape 3 :** `cd web && npm run lint && npx tsc --noEmit && npm run build` ; puis à la racine `npm test` entier
  (des tests racine lisent `web/`) ; `grep -rn "Segments" web/e2e` relu pour un sélecteur que « Segments enregistrés »
  rendrait ambigu (strict mode de Playwright).
- [ ] **Étape 4 : vérification au navigateur** : console locale (`npm run dev` dans `web/`, API locale), poser deux
  filtres, enregistrer, recharger, appliquer, vérifier le même total ; même geste à l'étape Audience d'une campagne.
- [ ] **Étape 5 : commit `--only`**, poussé APRÈS le déploiement du lot 1, relecture indépendante du lot 2, puis l'essai
  réel de la section « Méthode de livraison ». `features.md` reçoit la fonctionnalité (et `npx vitest run
  tests/aide-proposer.test.ts` avant le push, cf. `CLAUDE.md`).

## Jaunes de la relecture du lot 1 (2026-12-01), à prendre avec le lot 2

Le lot 1 n'a eu aucun rouge. La saisie sans chiffre (`-`, `00`), qui visait tout l'espace, est corrigée dans le lot 1.
Restent, à traiter avec la tâche 4 :

1. **Exclusions seules** : `filtersActive` compte un segment fait seulement d'exclusions (`tagsExclude`,
   `joignabiliteWhatsApp`, un champ `not_contains`) comme un filtre, alors qu'il vise presque tout l'espace. Le MCP le
   refuse déjà pour une cible (`src/mcp/cible.ts`, « une exclusion seule ») : refuser de même à l'enregistrement, par le
   même prédicat, avec son test.
2. **« Un critère retiré rend le segment illisible »** n'est vrai que pour le risque et des filtres devenus vides :
   `normalizeContactFilters` jette en silence une clé inconnue, un `tagMode` inconnu, un `fieldFilters` mal formé. Un
   segment se relirait alors élargi. Comparer, à la lecture, les clés stockées aux clés normalisées, et marquer illisible
   ce qui en a perdu ; et refuser à l'écriture un corps dont une clé a été jetée.
3. **Préfixe hors de France** : `0…` devient `+33…` quel que soit l'espace. Lire le pays de l'espace s'il existe, sinon
   le dire à l'écran sous le champ (« numéro au format international pour un pays hors de France »).
4. **Longueur du nom** : `nom.length` compte des unités UTF-16, la base des caractères. Compter par `[...nom].length`.
5. **Tests** : un segment d'exclusions seules, une clé inconnue mêlée à un vrai critère à la lecture.
