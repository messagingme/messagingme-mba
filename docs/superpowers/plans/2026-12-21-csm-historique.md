# Historique et recherche des séances du CSM : plan d'implémentation

> **Pour l'exécutant :** cocher les étapes (`- [ ]`) au fil de l'eau.

**But :** retrouver, chercher et rouvrir ses anciennes séances du CSM depuis le panneau.

**Architecture :** deux méthodes de plus sur `SeanceCsmStore` (`historique`, `rouvrir`), une fonction pure qui fait le
titre, la recherche et l'extrait (`src/csm/console/historique.ts`), deux routes dans `src/http/csm.ts`, puis une vue
« historique » dans `PanneauCsm.tsx`. Aucune migration.

**Pile :** Fastify, pg, Zod, vitest ; Next.js, Playwright.

**Conception :** [docs/superpowers/specs/2026-12-21-csm-historique-design.md](../specs/2026-12-21-csm-historique-design.md)

## Méthode de livraison

**En direct**, sans agent, avec UNE relecture indépendante en fin de lot, parce que le chantier est isolé (le panneau du
CSM et ses deux routes), réversible (aucune migration, aucun envoi, aucun chiffre affiché) et tient en une dizaine de
fichiers. Le seul invariant caché, l'index partiel `csm_seances_une_ouverte`, est tenu par un test d'intégration
(tâche 1). Feature-loop n'apporterait rien : la moitié du critère se juge à l'œil (le défilement, le surlignage).

**Essai réel qui clôt** (au prochain numéro libre de `docs/prive/ESSAIS-REELS.md`), dans l'espace « Test CSM Vrtuel » :
écrire au CSM, « + », écrire autre chose ; ouvrir l'historique, chercher SANS accent un mot accentué de la première
séance, l'ouvrir : le message trouvé est à l'écran et surligné ; y écrire : le CSM répond avec le contexte d'avant, et la
seconde séance est dans l'historique.

## Contraintes globales

- Chaque requête filtre par `tenant_id` ET `user_id` : la RLS est contournée, ce filtre est le seul contrôle.
- Rétention inchangée : `CSM_SEANCES_RETENTION_DAYS` (30 j sans activité) ; rouvrir pose `maj_le = now()`.
- La recherche ne lit que les entrées `client` et `csm` au texte non vide, jamais les résultats d'outils.
- `q` passe par Zod `safeParse` : chaîne de 0 à 200 caractères après `trim`.
- Au plus `HISTORIQUE_MAX = 50` séances listées.
- Console vouvoyée, bilingue par `t(fr, en)`, sans tiret cadratin ni demi-cadratin, mot « séance » (comme « Nouvelle séance »).
- L'API se déploie AVANT le push de la console.

## Points de vigilance (à tenir par un test chacun)

1. **Deux rouvertures simultanées** (double clic sur deux séances) : aucune 500, une seule séance ouverte à la fin (tâche 1).
2. **Accents, casse et mise en forme** : « parametres » trouve « **Paramètres** », « onglet reglages » trouve
   « [l'onglet Réglages](repere:reglages) », et « repere » ne trouve PAS la cible d'un lien (tâche 2).
3. **Une séance sans message de la personne** (un « + » sans rien écrire) n'apparaît jamais ; la séance ouverte qui en a
   un apparaît, marquée en cours (tâches 1 et 2).
4. **Le défilement vers le bas du fil** (l'effet sur `seance?.fil.length`) ne doit pas écraser le saut vers le message
   trouvé (tâche 4).
5. **Rouvrir pendant que le CSM travaille** : l'icône d'historique est désactivée tant que `travaille` (sinon la boucle en
   vol avance une séance fermée et finit en erreur) (tâche 4).

---

### Tâche 1 : le store

**Fichiers :**
- Modifier : `src/csm/console/seance-store.pg.ts`
- Modifier : `tests/csm-fixtures.ts` (`FauxSeances`)
- Test : `tests/integration/csm-seances.integration.test.ts`

**Interfaces produites :**
```ts
export interface TexteVisible { id: string; role: 'client' | 'csm'; texte: string }
export interface LigneHistorique { id: string; ouverte: boolean; majLe: Date; textes: TexteVisible[] }
// SeanceCsmStore
historique(tenantId: string, userId: string, limite: number): Promise<LigneHistorique[]>;
/** Ferme la séance ouverte de la personne (si c'en est une autre) et rouvre celle-ci ; `null` : pas à elle, ou absente. */
rouvrir(tenantId: string, userId: string, id: string): Promise<SeanceCsm | null>;
```

- [ ] **Étape 1 : tests d'intégration** (dans le `describe` existant, avec l'aide `espace()`) :
  - `historique : les séances de la personne qui ont un message d'elle, les plus récentes d'abord, sans résultat d'outil` :
    trois séances (une vide, une avec `client` + `csm` + `outil`, une plus récente) → deux lignes, ordre `maj_le` décroissant,
    `textes` ne contient que `client` et `csm` dans l'ordre du fil ; l'autre admin (`u2`) et un autre espace ne voient rien ;
    `limite` = 1 rend une ligne.
  - `🔴 rouvrir ferme l'ouverte et rouvre la cible ; deux rouvertures simultanées laissent une seule séance ouverte` :
    A fermée puis B ouverte ; `rouvrir(A)` rend A `ouverte: true`, `lire(B).ouverte === false` ; puis
    `Promise.all([seancesA.rouvrir(B), seancesB.rouvrir(C)])` sans rejet et `count(*) where ouverte` = 1 ; `rouvrir` par
    `u2` ou d'un autre espace rend `null` et ne ferme rien ; `maj_le` de la rouverte est postérieur à l'appel.
  - Les fils s'écrivent directement en SQL (`update csm_seances set fil = $1::jsonb`) avec des entrées valides pour `filSchema`.
- [ ] **Étape 2 :** `npm run typecheck` échoue (méthodes absentes de `PgSeanceCsmStore`).
- [ ] **Étape 3 : implémenter** dans `PgSeanceCsmStore` :
  - `historique` : une requête ; les textes extraits par `jsonb_array_elements(fil) with ordinality`, filtrés sur
    `e->>'role' in ('client','csm')` et `coalesce(e->>'texte','') <> ''`, agrégés dans l'ordre ; la séance n'entre que si
    un élément `client` existe ; `order by maj_le desc limit $3`. Les textes relus passent par un petit schéma Zod.
  - `rouvrir` : une transaction sur un client du pool, sous
    `select pg_advisory_xact_lock(hashtext('csm-seance:' || $1::text || ':' || $2::text))`, TOUTES les requêtes par ce
    client ; vérifier la cible (`id`, `tenant_id`, `user_id`) sinon `rollback` et `null` ; fermer l'ouverte
    (`id <> cible`, `maj_le = now()`), puis `ouverte = true, maj_le = now()` sur la cible, `returning ${COLONNES}`. Le bail
    n'est pas touché (commentaire : une séance fermée en plein pas garde le sien jusqu'à son échéance).
  - `FauxSeances` : les deux méthodes, même sémantique, `majLe` ajouté aux lignes (mis à jour par `ecrire`, `fermer`, `rouvrir`).
- [ ] **Étape 4 :** `npm run typecheck` vert. Les tests d'intégration ne tournent qu'en CI (jamais en local : le
  `DATABASE_URL` local est l'ancienne production) ; les jouer avant le push sur le banc PGlite (`brain/LEARNINGS.md`,
  2026-11-17) s'il est en place, sinon lire le job `integration` après le push.

### Tâche 2 : titre, recherche, extrait

**Fichiers :**
- Créer : `src/csm/console/historique.ts`
- Test : `tests/csm-historique.test.ts`

**Interfaces :**
- Consomme : `LigneHistorique` (tâche 1).
- Produit :
```ts
export const HISTORIQUE_MAX = 50;
export interface ElementHistorique {
  id: string; titre: string; maj_le: string; ouverte: boolean;
  /** Présent seulement quand on cherche : le texte autour de l'occurrence, découpé pour mettre le mot en gras. */
  extrait: { avant: string; trouve: string; apres: string } | null;
  entree_id: string | null;
}
export function texteAffiche(texte: string): string;           // sans `**`, `` ` ``, `[phrase](repere:cle)` → phrase, espaces réduits
export function elementsHistorique(lignes: LigneHistorique[], q: string): ElementHistorique[];
```

- [ ] **Étape 1 : tests** :
  - `le titre est le premier message de la personne, coupé à 80 caractères avec « … »`.
  - `sans recherche, toutes les séances, sans extrait`.
  - `🔴 accents, casse et mise en forme ignorés` : les trois cas du point de vigilance 2, `trouve` rendu tel qu'écrit
    (« Paramètres », avec l'accent) et `entree_id` = l'id du message.
  - `l'extrait vient du message le plus récent qui contient le mot, environ 60 caractères de part et d'autre, « … » aux coupes`.
  - `une séance qui ne contient pas le mot n'est pas rendue` ; `ouverte` et `maj_le` (ISO) recopiés.
- [ ] **Étape 2 :** `npx vitest run tests/csm-historique.test.ts` échoue (module absent).
- [ ] **Étape 3 : implémenter.** La comparaison se fait sur une forme sans accent ni casse (NFD, `\p{M}` retirés,
  minuscules) construite caractère par caractère avec, pour chaque caractère normalisé, l'index du caractère d'origine :
  c'est ce tableau qui ramène l'occurrence trouvée à `avant / trouve / apres` dans le texte affiché d'origine.
- [ ] **Étape 4 :** le test passe.

### Tâche 3 : les routes

**Fichiers :**
- Modifier : `src/http/csm.ts`
- Modifier : `tests/parite/adresses.ts` (à côté des routes `CSM_DE_LA_CONSOLE`)
- Test : `tests/http-csm.test.ts`

**Interfaces :**
- Consomme : `historique`, `rouvrir` (tâche 1), `elementsHistorique`, `HISTORIQUE_MAX` (tâche 2).
- Produit : `GET /tenants/:tenantId/csm/seances?q=` → `200 { seances: ElementHistorique[] }` ;
  `POST /tenants/:tenantId/csm/seance/:id/rouvrir` → `200 { seance: VueSeanceCsm }` ou `404 { code: 'introuvable' }`.

- [ ] **Étape 1 : tests** (nouveau `describe('l’historique et la réouverture')`) :
  - `🔴 la liste ne porte que les séances de l'admin connecté` : deux séances à l'admin (une fermée par la route
    `fermer`), une à `AUTRE_ADMIN` → deux éléments ; un membre `agent` → 403 ; l'admin d'un autre espace → rien des siennes.
  - `la recherche filtre et rend l'extrait` : `?q=parametres` ne rend que la séance qui contient « Paramètres ».
  - `q de plus de 200 caractères : 400`.
  - `🔴 rouvrir rend la séance ouverte, et la précédente passe fermée` ; `rouvrir` la séance d'`AUTRE_ADMIN` ou un id
    qui n'est pas un uuid : 404 `introuvable`.
- [ ] **Étape 2 :** les tests échouent (404 de Fastify).
- [ ] **Étape 3 : implémenter** les deux routes avec `opts` (la garde d'admin) ; la liste par
  `elementsHistorique(await deps.seances.historique(tenantId, userId, HISTORIQUE_MAX), q)` ; la réouverture par
  `deps.seances.rouvrir` puis `vueDeLaSeance`. Ajouter `'GET /csm/seances'` et `'POST /csm/seance/:id/rouvrir'` à
  `tests/parite/adresses.ts` sous `CSM_DE_LA_CONSOLE`.
- [ ] **Étape 4 :** `npx vitest run tests/http-csm.test.ts tests/scope-tenant.test.ts tests/parite` vert ;
  `npm run typecheck`, `npm run lint`, `npx tsx scripts/auto-attaque.mts` verts.
- [ ] **Étape 5 :** `documentation.md`, section du CSM de la console : les deux routes, la règle « chacun ses séances »,
  le verrou de `rouvrir`. ⚠️ `documentation.md` porte le travail non commité d'une autre session : le patch se construit
  sur `git show origin/main:documentation.md`, jamais depuis l'arbre.
- [ ] **Étape 6 : commit API seul** (plomberie ou `--only` sur la liste de CE lot, relue en cherchant l'intrus), push,
  verdict CI job par job (`gh run view <id> --json jobs`), puis
  `gh workflow run deploy-scaleway.yml --ref main -f migration=aucune` quand Julien peut approuver. Le guet du run et du
  déploiement part en arrière-plan ; la tâche 4 commence tout de suite.

### Tâche 4 : le panneau

**Fichiers :**
- Modifier : `web/lib/api-csm.ts`, `web/components/Icone.tsx`, `web/components/PanneauCsm.tsx`
- Test : `web/e2e/csm-historique.spec.ts` (sur le modèle de `web/e2e/csm-essai.spec.ts`)

**Interfaces :**
- Consomme : les deux routes de la tâche 3.
- Produit :
```ts
export type ElementHistoriqueCsm = { id: string; titre: string; maj_le: string; ouverte: boolean;
  extrait: { avant: string; trouve: string; apres: string } | null; entree_id: string | null };
export const historiqueCsm = (tenantId: string, q: string): Promise<{ seances: ElementHistoriqueCsm[] }>;
export const rouvrirSeanceCsm = (tenantId: string, id: string): Promise<{ seance: SeanceCsm }>;
```

- [ ] **Étape 1 : e2e** (routes simulées ; la route `/csm/seances` se déclare AVANT tout motif `/csm/seance`, qu'elle
  contient) :
  - `l'icône ouvre la liste, la recherche part avec q, l'extrait met le mot en gras`.
  - `🔴 un clic rouvre la séance : POST /rouvrir, retour au fil, le message trouvé visible (toBeInViewport) et marqué
    data-trouve` (point de vigilance 4 : le fil simulé est assez long pour que le bas et le message trouvé ne tiennent pas
    ensemble).
  - `🔴 l'icône est désactivée pendant un pas en vol` (route `/pas` retenue).
  - `historique vide : la phrase qui le dit, avec les 30 jours`.
- [ ] **Étape 2 :** l'e2e échoue (aucun `data-testid="csm-historique"`).
- [ ] **Étape 3 : implémenter.**
  - `Icone` : `historique: ClockCounterClockwiseIcon` (même paquet que les autres).
  - En tête du panneau, avant le « + » : bouton `data-testid="csm-historique"`, titre « Historique des séances » /
    « Session history », `disabled={travaille}`.
  - Vue historique à la place du fil (`data-testid="csm-historique-liste"`) : champ « Rechercher dans vos séances » /
    « Search your sessions » (requête 300 ms après la dernière frappe, réponse périmée ignorée), « Revenir à la séance »
    / « Back to the session », éléments `data-testid="csm-historique-element"` (titre, date courte, « en cours » /
    « current », extrait avec `trouve` en `<strong>`). Vide : « Aucune séance pour l’instant. Une séance sans activité
    est effacée au bout de 30 jours. » Sans résultat : « Aucune séance ne contient « {q} ». »
  - Clic : la séance en cours ne se rouvre pas (retour au fil) ; sinon `rouvrirSeanceCsm`, la même remise à zéro que
    `nouvelleSeance` (PAUSE, `traites`, `vusCsm`, `finDuCadre`), `recevoir`, `avancer` si `suite_due`. Un refus passe
    par `erreurDe` ; un 404 sans code (route pas encore déployée) dit « L’historique n’est pas encore disponible. ».
  - Saut : `data-entree={e.id}` sur les messages `client` et `csm` ; une cible en attente (`entree_id`) fait défiler
    le fil jusqu'à elle par `scrollTop` (jamais `scrollIntoView`, qui déplace la page), et l'effet de défilement vers le
    bas cède la place tant qu'elle n'est pas servie ; `data-trouve` et un fond de surlignage 3 s.
- [ ] **Étape 4 :** l'e2e passe (serveur démarré soi-même, `CLAUDE.md` § e2e) ; dans `web/`, `npm run lint` ; à la racine,
  `npm test` ENTIER (`tests/web-vouvoiement.test.ts`, `tests/web-icones.test.ts` lisent `web/`).

### Tâche 5 : le mode d'emploi, puis le push de la console

**Fichiers :**
- Modifier : `features.md` (le paragraphe « La séance » du CSM), `docs/aide/fiches/se-faire-accompagner.md`
  (« Repartir de zéro » devient « Repartir de zéro, ou retrouver une séance »), pages générées par `npm run vitrine:aide`,
  `npm run vitrine:anglais`, `npm run vitrine:portugais`, `docs/JOURNAL-TECHNIQUE.md`.

- [ ] **Étape 1 :** écrire les deux textes, relire la fiche, mettre à jour son `source_empreinte`, régénérer les pages.
- [ ] **Étape 2 :** `npx vitest run tests/aide-proposer.test.ts tests/vitrine-anglais.test.ts` vert, puis `npm test` entier.
- [ ] **Étape 3 :** une fois l'API de la tâche 3 en production (relue par sonde), commit de la console et de la
  documentation, push (`&&` après les tests, jamais `;`), annonce aux sessions voisines après la sortie du push, puis
  `aide:charger` en production.

### Tâche 6 : relecture et essai réel

- [ ] **Étape 1 :** UNE relecture indépendante du lot entier (`/revue`, avec sa section « Rayon de souffle » : qui
  supposait qu'une séance fermée ne se rouvre jamais ? `prendreBail`, `ecrire` et la purge).
- [ ] **Étape 2 :** inscrire l'essai réel ci-dessus dans `docs/prive/ESSAIS-REELS.md` et le donner à Julien.
