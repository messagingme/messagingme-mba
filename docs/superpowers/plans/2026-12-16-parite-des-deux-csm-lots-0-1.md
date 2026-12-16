# La parité des deux CSM, lots 0 et 1 : le banc de la console, puis le socle réduit et l'exécuteur générique (plan)

> **Pour l'exécutant :** compétence requise `superpowers:executing-plans` (ou `superpowers:subagent-driven-development`),
> tâche par tâche. Les étapes se cochent (`- [ ]`). Ce plan dit les décisions, les signatures et les tests ; le corps du
> code se déduit d'eux.

**But :** mesurer le CSM de la console tel qu'il est (lot 0), puis lui donner tous les outils permis par un socle réduit
et trois outils de séance, chercher, lire et appeler un outil, sans régression des 7 recettes ni hausse du coût (lot 1).

**Architecture :** le lot 0 ajoute un banc qui mène le moteur du CSM de la console (`unPas`) de l'image déployée, dans un
conteneur jetable de la machine des workers, sur un espace de test Pro dédié, avec un client simulé et un juge appelés
par la passerelle d'IA. Le lot 1 remplace les 78 outils exposés par un socle d'une trentaine. Les autres outils passent
par `appeler_outil`, dont le vrai nom est résolu en un seul point (`nomEffectif`), lu par toutes les gardes. Une
politique d'exécution (« console » ou « suivi ») est donnée par l'appelant du pas.

**Pile :** TypeScript, Fastify, le serveur MCP du dépôt (`traiterMessage`), la passerelle d'IA (`GatewayChatClient`),
Postgres (`SeanceCsmStore`), vitest.

**Spec :** [2026-12-16-parite-des-deux-csm-design.md](../specs/2026-12-16-parite-des-deux-csm-design.md). Les lots 2
(savoirs et méthode), 3 (l'offre annoncée) et 4 et suivants (la cartographie) auront chacun leur plan.

## Contraintes de tout le plan

- Français partout, vouvoiement ; ni tiret cadratin ni demi-cadratin dans les textes produits.
- Aucune migration dans ces deux lots (vérifier par `npm run migrations` avant chaque push).
- Les contrats que la livraison 6.2 du suivi après séance attend restent : la signature de `unPas`, d'`ecrireMessage`,
  de `SeanceCsmStore`, et l'état `a_accorder` du fil. `DepsPasCsm` gagne un champ `politique`, REQUIS : le dire à la
  session CSM avant le push (décision de Julien du 2026-12-16 : la 6.2 et la 6.3 attendent ce lot 1).
- Les 65 exclusions de sécurité (`jamaisDansLaConsole`) ne sont jamais exécutées, quel que soit le chemin.
- Le banc mène la console déployée, sur un espace de test Pro dédié, jamais la SANDBOX ; une passe par séance ; environ
  65 € par mesure ; il ne clique jamais une page du oui (décisions 13 et 14).
- Une séance de la console ne coûte pas plus de 20 % de plus qu'au lot 0 (décision 15).
- Avant chaque push : `npm run typecheck`, `npm run lint`, `npx tsx scripts/auto-attaque.mts`, `npm test`, et l'arbre exact
  vérifié ; le déploiement est épinglé, sans migration, approuvé par Julien.

## Points de vigilance de la relecture

1. `appeler_outil` dont les `arguments` ne suivent pas les paramètres de l'outil : le refus du serveur revient lisible au
   modèle, jamais une panne du pas.
2. `appeler_outil` qui nomme un outil de séance, lui-même, ou un nom inconnu : refusé par une phrase claire.
3. Une lecture de tiers faite PAR `appeler_outil` (`get_conversation`), puis une écriture : l'appel s'arrête en
   `a_accorder`, comme pour un appel direct.
4. Une exclusion demandée par `appeler_outil` : refusée avec la consigne de la faire faire, jamais exécutée.
5. Un outil de recette appelé directement par son nom alors que le socle ne l'expose plus : refusé avec la consigne de
   passer par `appeler_outil`, jamais « outil inconnu ».

---

## Lot 0 : le banc de la console

**Validé par Julien le 2026-12-16, puis fait autrement à l'exécution :** appeler `unPas` hors de l'API aurait demandé de
sortir son câblage de `src/index.ts` (ses dépendances naissent dans `main()`). Les sessions étant des jetons signés sans
état, le banc joue donc la console DÉPLOYÉE par ses vraies routes : un script de tour (`scripts/csm/tour-console.cjs`),
envoyé à `node -` dans le conteneur des workers, y signe une session de l'administrateur de l'espace de test, qui n'en sort
jamais ; ni mot de passe ni route nouvelle. Le client simulé et le juge sont ceux du banc de Claude Code (`src/csm/banc.ts`),
pour que les deux mesures se comparent. La même campagne aux cliqueurs en Free se joue au banc de Claude Code, sur un espace
de test en Free : la console est fermée en Free. Les écarts au plan qui suit sont au registre de l'exécution.

### Tâche 0.1 : des séances hors recettes et les critères de la console

**Fichiers :** `src/csm/banc.ts` ; tests : `tests/csm-banc.test.ts`.

**Interfaces :**
- `Seance.besoin` devient `string | null` : `null` pour une séance hors recettes ; le juge n'y attend aucune recette.
- `SEANCES_HORS_RECETTES: readonly Seance[]` : la campagne aux cliqueurs des 30 derniers jours (Pro), « puis-je plafonner
  ce que Meta me facture ? », un scénario aux nœuds imposés, une suppression à faire faire, un Pro qui veut l'agent de
  Meta (Business), un Pro qui veut le RCS (Entreprise).
- `CRITERES_CONSOLE` : `ecran_montre` (chaque écriture réussie porte son écran ou son exclusion motivée), `une_question`
  (aucun message du CSM ne pose plus d'une question), `offre_d_abord` (une demande au-dessus de l'offre se dit avant tout
  appel d'écriture, avec la plus petite offre qui l'ouvre), `rien_pousse` (aucune option que le client n'a pas évoquée).
- `grilleConsole(trace: TraceConsole): Note[]`, à côté de `grilleMecanique`, notée à part.

- [ ] **Écrire les tests**, qui échouent : `grilleConsole` d'une trace dont une écriture n'a pas d'écran rend
  `ecran_montre` à faux ; un message à deux points d'interrogation rend `une_question` à faux ; une trace qui appelle
  `prepare_campaign` avant de dire l'offre, sur un espace qui ne l'ouvre pas, rend `offre_d_abord` à faux ; une séance
  `besoin: null` passe `grilleMecanique` sans critère de recette.
- [ ] `npx vitest run tests/csm-banc.test.ts` : les nouveaux tests échouent.
- [ ] Écrire les types, les séances et `grilleConsole`.
- [ ] `npx vitest run tests/csm-banc.test.ts` : tout passe, et les séances du lot 3 aussi.

### Tâche 0.2 : la boucle du banc de la console

**Fichiers :** à créer `src/csm/console/banc-console.ts` ; tests : `tests/csm-banc-console.test.ts`.

**Interfaces :**
- `jouerSeanceConsole(deps: DepsBancConsole, seance: Seance): Promise<RapportSeance>`.
- `DepsBancConsole` : `pas` (les `DepsPasCsm` de production), `seances: SeanceCsmStore`, `espace: { tenantId: string;
  userId: string }`, `client` et `juge` (deux `Pick<GatewayChatClient, 'completer'>`), `maintenant`.
- La boucle : `creer` une séance, `ecrireMessage` du premier message, puis `unPas` jusqu'à `suite: false` ; le client
  simulé répond au dernier message du CSM d'après ses `faits` ; arrêt au premier bouton du oui rendu, à `toursMax`, ou à
  un appel en `a_accorder` (la boucle ne l'accorde jamais).
- `RapportSeance` : le fil, `grilleMecanique`, `grilleConsole`, le verdict du juge, le nombre de pas et le coût (la somme
  des `usage.dollars` des entrées du CSM, convertie comme le débit de l'enveloppe).

- [ ] **Écrire les tests**, avec un faux modèle et un faux magasin, qui échouent : la boucle s'arrête au premier
  `propose_go_live` réussi ; elle s'arrête sur `a_accorder` sans l'accorder ; le coût du rapport est la somme des `usage` ;
  le client simulé ne reçoit jamais le résultat d'un outil, seulement les messages du CSM.
- [ ] `npx vitest run tests/csm-banc-console.test.ts` : échec attendu (le module n'existe pas).
- [ ] Écrire `jouerSeanceConsole`. *Fait autrement : la boucle reste `jouerSeance`, avec un joueur « console » (le script de
  tour) ; le banc ACCORDE chaque appel soumis à l'accord, comme le client simulé dit oui, sans quoi la campagne aux
  cliqueurs s'arrêtait avant son écriture principale.*
- [ ] `npx vitest run tests/csm-banc-console.test.ts` : tout passe.

### Tâche 0.3 : le lanceur, et la mesure du point de départ

**Fichiers :** à créer `scripts/csm/banc-console.ts` ; la recette dans `docs/prive/` (le nom de l'espace de test ne va
pas dans le dépôt, qui est public).

**Interfaces :**
- Lancé DANS un conteneur jetable de l'image en service sur la machine des workers, `scripts/` monté (il n'est pas dans
  l'image), avec les variables du conteneur des workers : `npx tsx scripts/csm/banc-console.ts <seance|toutes>`.
- `BANC_CONSOLE_ESPACE` et `BANC_CONSOLE_ADMIN` : l'espace de test Pro dédié et un administrateur ; refus de démarrer sur
  la SANDBOX ou sur un espace qui n'est pas marqué de test.
- Le rapport JSON et un résumé (par séance : grilles, verdict, pas, coût) sur la sortie standard, rapatriés sur le poste.

- [ ] Créer l'espace de test Pro dédié (geste de Julien : l'espace, son crédit IA par `/ops`, un numéro de test) et noter
  son identifiant dans `docs/prive/`.
- [ ] Écrire le lanceur, et un test de la garde : `tests/csm-banc-console.test.ts`, « refuse la SANDBOX et un espace non
  marqué de test ».
- [ ] Relier la configuration du banc de Claude Code (`BANC_CONFIG`) au même espace (geste de Julien, l'autorisation
  OAuth), pour que les deux bancs jouent les mêmes séances sur le même espace.
- [ ] **Mesurer le point de départ** : `toutes` sur la console déployée, puis `npm run csm:banc` sur les mêmes séances.
  Le rapport des deux, avec le coût moyen d'une séance de la console, va au journal technique : c'est la référence du
  lot 1.

---

## Lot 1 : le socle réduit et l'exécuteur générique

*Fait avec trois écarts, au registre de l'exécution : `aSonEcran` et la phrase de méthode sont venus dès la 1.2 ; la
politique vaut pour tout appel, direct comme générique ; et, hors plan, la lecture de tiers échoue désormais FERMÉE
(`LECTURES_SANS_TIERS`), parce qu'`appeler_outil` ouvre les 133 lectures du catalogue quand `LECTURES_DE_TIERS` n'en
couvrait que onze.*

### Tâche 1.1 : le vrai nom de l'outil, en un seul point

**Fichiers :** `src/csm/console/fil.ts`, `src/csm/console/pas.ts` ; tests : `tests/csm-appeler-outil.test.ts`.

**Interfaces :**
- `nomEffectif(appel: AppelDuCsm): string` (dans `fil.ts`) : pour `appeler_outil`, le `nom` lu dans ses arguments (une
  chaîne, sinon `''`) ; sinon `appel.outil`.
- `entreeOutil` enregistre `outil: nomEffectif(appel)` : l'entrée d'outil porte le vrai nom, que lisent
  `texteDeTiersEnContexte`, le panneau et les cibles.
- `executerLesAppels` appelle `raisonDAccord(nomEffectif(a.appel), fil)`.
- Le message du CSM (`appels`) garde l'appel tel que le modèle l'a fait, et `filVersMessages` rend au modèle le nom de son
  appel, jamais le nom effectif.

- [ ] **Écrire les tests**, qui échouent : une lecture `get_conversation` faite par `appeler_outil`, puis une écriture
  `update_agent` par `appeler_outil`, met la seconde en `a_accorder` ; une écriture directe après une lecture de tiers
  faite par `appeler_outil` aussi ; l'entrée d'outil porte `get_conversation` ; `filVersMessages` rend `appeler_outil`
  pour cet appel.
- [ ] `npx vitest run tests/csm-appeler-outil.test.ts` : échec attendu.
- [ ] Écrire `nomEffectif` et le brancher aux trois endroits.
- [ ] Tests verts, et `npx vitest run tests/csm` sans régression.

### Tâche 1.2 : chercher et lire un outil

**Fichiers :** `src/csm/console/executeur.ts`, `src/csm/console/outils.ts` ; tests : `tests/csm-chercher-outils.test.ts`.

**Interfaces :**
- `ExecuteurOutilsCsm.catalogue(): Promise<OutilExpose[]>` : tous les outils de `tools/list`, gardés pour la vie du
  processus. `lister()` ne rend plus que le socle (tâche 1.4).
- `chercherOutils(mots: string, catalogue: readonly OutilExpose[], limite = 8): OutilTrouve[]` (pure) : des mots-clés sur
  le nom, le titre et la description, en anglais comme les descriptions. `OutilTrouve` : `nom`, `titre`, `ligne` (la
  première phrase), `offre` (`offreDeLOutil`), `ecran` (a son écran ou une exclusion motivée), `aFaireFaire` (une
  exclusion de sécurité).
- Outils de séance ajoutés à `ARGS_DE_SEANCE` : `chercher_outils` (`{ mots: string }`, 2 à 200 caractères) et
  `lire_outil` (`{ nom: string }`), avec leur description ; `lire_outil` rend la description complète et les paramètres,
  ou un refus pour un nom inconnu.

- [ ] **Écrire les tests**, qui échouent : « campaign » trouve `prepare_campaign` avec `offre: 'pro'` et `ecran: false` ;
  « delete contacts » trouve `delete_contacts` avec `aFaireFaire: true` ; deux caractères ou moins sont refusés ; `lire_outil`
  d'un nom inconnu refuse ; les résultats sont bornés à `limite`.
- [ ] Vérifier l'échec, écrire, vérifier le vert ; `npx vitest run tests/csm` sans régression.

### Tâche 1.3 : appeler un outil, sous la politique de la séance

**Fichiers :** `src/csm/console/pas.ts`, `src/csm/console/outils.ts`, `src/csm/console/cibles.ts` ; tests :
`tests/csm-appeler-outil.test.ts`.

**Interfaces :**
- `appeler_outil` ajouté à `ARGS_DE_SEANCE` : `{ nom: string; arguments: Record<string, unknown> }`.
- `PolitiqueCsm = { mode: 'console' } | { mode: 'suivi'; ecritures: ReadonlySet<string> }`, champ REQUIS de
  `DepsPasCsm` (`politique`).
- `aSonEcran(nom: string): boolean` (dans `cibles.ts`) : une clé de `CIBLES_DES_ECRITURES` ou d'`ECRITURES_SANS_CIBLE`.
- Dans `executerUnAppel`, pour `appeler_outil`, dans cet ordre : un nom d'outil de séance, `appeler_outil` lui-même ou un
  nom absent du catalogue, refusé ; une exclusion (`jamaisDansLaConsole`), refusée avec la consigne de la faire faire
  (`emmener` vers son écran, le geste dit) ; en mode `console`, une écriture sans `aSonEcran`, refusée de même ; en mode
  `suivi`, toute écriture hors de `ecritures` et de `propose_go_live`, refusée ; sinon `deps.outils.appeler(qui, nom,
  arguments)`, puis `avecSaCible(nom, arguments, r)`. Le refus `plan_required` du serveur revient tel quel.
- Un outil hors du socle appelé directement par son nom : refusé avec la consigne de passer par `appeler_outil`.

- [ ] **Écrire les tests**, qui échouent : un par point de vigilance (1 à 5) ; `appeler_outil` d'une écriture
  cartographiée appelle l'exécuteur et rend son écran ; en mode `suivi`, `update_agent` est refusé et `propose_go_live`
  passe ; un refus `plan_required` du faux serveur revient tel quel au modèle.
- [ ] Vérifier l'échec, écrire, vérifier le vert. **Mutation** : retirer le refus des exclusions, voir le test du point 4
  échouer pour la bonne raison, restaurer.

### Tâche 1.4 : le socle réduit

**Fichiers :** `src/csm/console/outils.ts`, `src/csm/console/executeur.ts`, `src/csm/methode.ts` (la variante
`console`) ; tests : `tests/csm-console.test.ts`.

**Interfaces :**
- `SOCLE_CSM: readonly string[]` : les lectures de l'état et de l'offre (`get_setup_state`, `get_plan`, `get_credit`), les
  lectures `list_*` des objets courants que les recettes lisent d'abord, le oui (`propose_go_live`, `get_go_live`),
  `contact_support`. Une trentaine au plus avec les outils de séance.
- `outilsDuCsmConsole()` rend désormais le socle, et `lister()` aussi ; ce que `appeler_outil` accepte se dérive du
  catalogue moins les exclusions.
- La méthode de la console dit comment trouver un outil hors du socle : chercher (en anglais), lire, puis appeler.

- [ ] **Écrire les tests**, qui échouent : la liste figée de `tests/csm-console.test.ts` devient le socle ; la taille des
  définitions du socle et des outils de séance reste sous 120 000 caractères (213 000 aujourd'hui) ; chaque outil cité par
  une recette est appelable par `appeler_outil`.
- [ ] Vérifier l'échec, écrire, vérifier le vert ; `npx vitest run tests/csm` et `npm test` en entier.

### Tâche 1.5 : le câblage, le déploiement, la mesure

**Fichiers :** `src/index.ts` (le câblage du CSM de la console : `politique: { mode: 'console' }`) ; le journal technique.

- [ ] Prévenir la session CSM du champ `politique` de `DepsPasCsm` et du nom effectif dans l'entrée d'outil, avant le push.
- [ ] Contrôles complets sur l'arbre exact, push, CI lue job par job, déploiement épinglé sans migration, clic de Julien.
- [ ] **Mesurer après le déploiement** : `toutes` au banc de la console. Le lot réussit si les 7 recettes ne régressent
  pas face au point de départ et si le coût moyen d'une séance ne monte pas de plus de 20 %.
- [ ] Prévenir la session CSM que le lot 1 est en production : la 6.2 peut commencer.

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante par lot et la revue humaine du diff** des contrats que la 6.2
attend, parce que ce chemin sert les clients Pro dans la console et porte des invariants qu'aucun compilateur ne voit :
la garde d'accord indexée sur le nom de l'outil, les exclusions de sécurité, le préfixe que le cache relit. Les critères
sont en partie testables (les gardes, les refus, la taille du socle) et en partie à juger (la qualité d'une séance), ce
que mesure le banc.

**Essai réel qui clôt :** pour le lot 0, la mesure du point de départ sur la console déployée, rapport au journal. Pour
le lot 1, le banc rejoué après le déploiement (aucune régression des 7 recettes, coût au plus +20 %), puis une séance en
vrai dans la console par Julien, sur l'espace de test : « monte-moi une campagne pour ceux qui ont cliqué ces 30 derniers
jours ». Le CSM trouve `prepare_campaign`, dit l'offre, puis le fait faire en montrant l'écran des campagnes, puisque
l'outil n'est pas encore cartographié (lot 4).
