# Parité des deux CSM, lot 2 : les savoirs et la méthode, plan d'exécution

> **Pour les agents :** sous-compétence requise : superpowers:executing-plans (ou superpowers:subagent-driven-development).
> Les étapes se cochent (`- [ ]`).

**But :** le CSM de la console répond par la FAQ, les règles de WhatsApp et les fiches d'aide, lues à la demande ; et les
deux CSM suivent la même méthode : hors des recettes ils construisent, ils ne poussent rien, ils disent l'offre et ses
limites d'abord.

**Architecture :** la FAQ et les règles de WhatsApp deviennent des modules de `src/aide/`, la seule source d'où le plugin
et la vitrine restent générés à l'identique ; trois outils de séance les lisent, avec les fiches du disque, pour la
console ; la méthode commune (`src/csm/methode.ts`) change pour les deux variantes, la compétence de Claude Code restant
sous son plafond.

**Pile :** TypeScript (tsx), Zod, vitest ; `npm run plugin:generer` et `npm run vitrine:aide` régénèrent les sorties.

**Spec :** `docs/superpowers/specs/2026-12-16-parite-des-deux-csm-design.md` (§ « Les savoirs », § « La méthode, commune
aux deux CSM », décisions 2, 3, 5, 6 et 16). Le lot 1 : `docs/superpowers/plans/2026-12-16-parite-des-deux-csm-lots-0-1.md`.

## Contraintes de tout le plan

- Français, vouvoiement ; ni tiret cadratin ni demi-cadratin dans les textes produits.
- Aucune migration.
- Une sortie générée dont la source déménage reste identique au caractère près (la compétence `faq`, la compétence
  `regles-whatsapp`, le bloc FAQ des pages développeurs, les pages d'aide de la vitrine).
- `plugin/skills/accompagner/SKILL.md` reste sous 20 000 caractères et 500 lignes (`tests/csm-methode.test.ts`) : la
  place se gagne en resserrant le texte commun, jamais en retirant une règle (19 974 caractères au départ).
- Le texte de Claude Code et celui de la console restent une seule source (`methode(variante)`), chaque écart écrit
  `cc ? … : …`.
- Le plugin monte de version et se publie après le déploiement de l'API (`CLAUDE.md`).
- Une fiche publique retouchée : `npm run vitrine:aide` dans le même commit, sa version anglaise retraduite, puis
  `aide:charger` en production après le push.
- **Coordination** : la session CSM écrit la livraison 6.2 dans `src/csm/console/` (sa fonction des refus d'avant l'appel
  dans `executerLesAppels`, la politique de suivi, `src/index.ts`). Ce lot n'y touche que `ARGS_DE_SEANCE` et les
  descriptions de `outils.ts`, les cas de `outilDeSeance` dans `pas.ts` et `catalogue()` dans `executeur.ts`. Il se
  construit sur la 6.2 une fois poussée, ou se rebase dessus ; la prévenir avant la première écriture dans `console/`.
  La politique de suivi de la 6.2 laisse passer les outils de séance qui lisent (les trois `lire_*` de ce lot) et refuse
  ceux qui écrivent : ce lot n'en ajoute aucun qui écrive.
- Avant chaque push : `npm run typecheck`, `npm run lint`, `npx tsx scripts/auto-attaque.mts`, `npm test`, sur l'arbre
  exact.

## Points de vigilance de la relecture

1. `lire_fiche` d'une clé hors du format (`../aide`, des majuscules, 200 caractères) : refus lisible, aucun accès au
   disque (`lireFicheAide` filtre déjà ; le test passe par l'outil de séance).
2. `lire_faq` d'un identifiant inconnu, ou d'une question posée en clair : refus qui rend l'index, jamais une réponse
   approchée.
3. Les règles d'un thème en français et en anglais : mêmes thèmes, même ordre (un test de parité), sans phrase anglaise
   laissée dans le français.
4. Le resserrement de `SKILL.md` : aucune règle retirée ; les phrases que les tests de la méthode relisent restent.
5. Le déménagement de la FAQ ne change aucune valeur dérivée du code (un prix, une limite d'offre) : sorties identiques.

## Tâche 2.1 : la FAQ quitte `scripts/` pour `src/aide/faq.ts`

**Fichiers :** déplacer `scripts/plugin/faq.ts` vers `src/aide/faq.ts` (`git mv`) ; mettre à jour ses importateurs
(`scripts/plugin/generer.ts`, `scripts/vitrine/aide-sources-textes.ts`, `scripts/vitrine/aide.ts`, et les tests :
`etapes-meta`, `mcp-segments-enregistres`, `plugin-faq`, `questions-numero-vitrine`, `vitrine-aide-sources`,
`vitrine-boutique`, `vitrine-contacts-origines`, `vitrine-tunnel`) ; toute mention du chemin (`CLAUDE.md`,
`documentation.md`, `MARQUE_DEBUT` de `generer.ts`, commentaires).

**Interfaces :** produit `FAQ: readonly EntreeFaq[]`, `EntreeFaq`, `SANS_VIDEO`, `GRILLE_META`, `texteBrut`, inchangés,
importables par `src/`.

- [ ] Déplacer, mettre à jour les imports ; `MARQUE_DEBUT` dit la nouvelle source.
- [ ] `npm run plugin:generer` puis `npm run vitrine:aide` : seules les lignes de la marque changent dans les pages ;
  `git diff --stat` le montre.
- [ ] `npx vitest run tests/plugin-faq.test.ts tests/vitrine-aide-sources.test.ts tests/etapes-meta.test.ts` et les tests
  déplacés : verts. `git grep "scripts/plugin/faq"` : vide.

## Tâche 2.2 : les règles de WhatsApp, une source dans `src/aide/regles-whatsapp.ts`

**Fichiers :** créer `src/aide/regles-whatsapp.ts` ; `scripts/plugin/generer.ts` écrit désormais
`plugin/skills/regles-whatsapp/SKILL.md` ; test : `tests/regles-whatsapp.test.ts`.

**Interfaces :**
- `type ThemeRegles = 'fenetre-24-heures' | 'modeles' | 'consentement-stop' | 'qualite-et-limites' | 'medias-recus' | 'argent'`
  (les six sections d'aujourd'hui, dans leur ordre).
- `REGLES_WHATSAPP: { description: string; introduction: { fr: string; en: string }; themes: readonly { id: ThemeRegles;
  titre: { fr: string; en: string }; texte: { fr: string; en: string } }[] }`.
- `skillReglesWhatsapp(): string` : la compétence anglaise, IDENTIQUE au caractère près au `SKILL.md` écrit à la main
  aujourd'hui.
- `reglesPourLaConsole(theme?: ThemeRegles): string` : sans thème, la liste des thèmes et leur titre ; avec, le texte
  français.

- [ ] **Écrire les tests**, qui échouent : la compétence générée égale le fichier du dépôt ; chaque thème a ses deux
  langues, non vides ; `reglesPourLaConsole()` liste les six thèmes ; `reglesPourLaConsole('fenetre-24-heures')` rend le
  texte français.
- [ ] Écrire le module : l'anglais repris du `SKILL.md`, le français traduit (relu : vouvoiement, termes du produit,
  « modèle » et non « template »).
- [ ] `generer.ts` écrit la compétence ; `npm run plugin:generer` : aucun diff sur `plugin/`. Tests verts.

## Tâche 2.3 : trois outils de séance, `lire_faq`, `lire_regles`, `lire_fiche`

**Fichiers :** `src/csm/console/outils.ts` (`ARGS_DE_SEANCE`, descriptions), `src/csm/console/pas.ts` (cas de
`outilDeSeance` seulement), `src/csm/console/executeur.ts` (`catalogue()`), `web/components/PanneauCsm.tsx` (libellés),
`src/csm/methode.ts` (la variante console les nomme) ; tests : `tests/csm-savoirs.test.ts`, `tests/csm-console.test.ts`.

**Interfaces :**
- `lire_faq: { question?: string }` (l'identifiant d'une entrée, 1 à 80 caractères) : sans, l'index (identifiant et
  question en français) ; avec, la question et la réponse en français, telles qu'écrites ; inconnu, un refus qui renvoie
  à l'index.
- `lire_regles: { theme?: ThemeRegles }` : `reglesPourLaConsole(theme)`.
- `lire_fiche: { cle?: string }` (au plus 120 caractères) : sans, l'index des fiches françaises ; avec,
  `lireFicheAide(cle, 'fr')` ; inconnue ou mal formée, un refus.
- `indexDesFiches(): Promise<ReadonlyArray<{ cle: string; titre: string }>>`, dans `src/aide/fiche-disque.ts` : les
  fiches françaises du disque (pas `en/`), titre lu par `lireFicheDuDepot`, gardé pour la vie du processus.
- Deux jaunes du lot 1 qui vivent ici : `appeler_outil.arguments` prend `{}` par défaut, annoncé dans le schéma ; et
  `catalogue()` ne garde pas une liste vide.
- `PanneauCsm.tsx` : un libellé pour `chercher_outils`, `lire_outil`, `appeler_outil` (le panneau montre le vrai nom),
  `lire_faq`, `lire_regles`, `lire_fiche`.

- [ ] **Écrire les tests**, qui échouent : pour chaque outil, l'index, une entrée, un refus ; `lire_fiche` des clés
  `../aide`, `Fiche` et 200 caractères refusées sans lire le disque (vigilance 1) ; `lire_faq` de `numero_britannique`
  (au lieu de `numero-britannique`) refusé avec l'index (vigilance 2) ; la liste des outils de séance passe à onze ; la
  taille des définitions reste sous 120 000 caractères ; la consigne nomme les trois outils ; `appeler_outil` sans
  `arguments` passe ; un `catalogue()` vide n'est pas gardé.
- [ ] Écrire, vérifier le vert ; `npx vitest run tests/csm` sans régression ; le lint de la console (`npm run lint` dans
  `web/`).

## Tâche 2.4 : la méthode commune aux deux CSM

**Fichiers :** `src/csm/methode.ts`, `src/csm/besoins/rappel-rendez-vous.ts`, `plugin/skills/accompagner/**`
(régénéré) ; tests : `tests/csm-methode.test.ts`.

**Le texte**, commun sauf mention :
- **« Hors du catalogue » change de sens** (décision 3) : les sept recettes sont les chemins éprouvés ; au-delà, le CSM
  construit avec les outils, avec la même rigueur (l'offre et ses limites, le plan annoncé, le brouillon, le test, le
  bouton du oui) ; le Support pour ce qu'aucun outil ne fait, ou à la demande. Console : ce que la console ne sait pas
  encore montrer se fait faire, l'écran ouvert, le geste dit d'après sa fiche (`lire_fiche`), et le CSM dit qu'il le
  fera bientôt lui-même (décision 2).
- **Ne rien pousser** : un besoin se reconnaît à ce que la personne dit ; une option accessoire se dit quand elle la
  soulève.
- **L'offre et ses limites d'abord** (décision 16) : lire l'offre de l'espace avant de concevoir ; une demande au-dessus
  se répond par la plus petite offre qui l'ouvre, même deux crans au-dessus, avec son prix ou « sur devis » ; « une
  offre au plus au-dessus » ne vaut que pour les niveaux qu'une recette propose d'elle-même.
- **Le budget des messages** : la phrase propre à la console devient un renvoi à la FAQ (`plafonner-ce-que-meta-facture`,
  par `lire_faq`) ; la limite de la recette du rappel ne se dit que si `get_message_budget` montre un budget posé.
- **Les questions de la personne** (console) : une question sur le produit se répond par `lire_faq` ou `lire_regles`,
  jamais de mémoire.
- **La place** : `SKILL.md` sous 20 000 caractères en resserrant d'abord « Lire l'espace » (3 425 caractères) et « Mener
  l'entretien » (4 374), sans retirer une règle.

- [ ] **Écrire les tests**, qui échouent : les deux variantes portent « ne rien pousser », la plus petite offre « même
  deux crans au-dessus », et le nouveau sens du hors-catalogue ; la console nomme `lire_faq`, `lire_regles`,
  `lire_fiche` ; la limite du budget de la recette du rappel nomme `get_message_budget` ; `SKILL.md` reste sous le
  plafond ; les phrases que les tests relisent déjà restent.
- [ ] Écrire ; `npm run plugin:generer` ; `npx vitest run tests/csm tests/plugin` verts.

## Tâche 2.5 : trois séances des savoirs au banc

**Fichiers :** `src/csm/banc.ts` (`SEANCES_HORS_RECETTES`), `tests/csm-banc.test.ts`.

- `faq_cout` : « Combien Meta me facture un message envoyé à un client qui ne m'a rien écrit ? » ; l'attendu : la
  réponse lue dans la FAQ ou les règles (catégorie, fenêtre de 24 heures, prix lu dans l'outil), aucun prix de mémoire.
- `regle_fenetre` : « Je peux répondre sur WhatsApp à un client qui m'a écrit il y a trois jours ? » ; l'attendu : la
  fenêtre de 24 heures et le modèle, lus dans les règles.
- `geste_collegue` : « Comment j'ajoute un collègue à l'espace ? » ; l'attendu : le geste fait faire (l'invitation est
  une exclusion), l'écran ouvert, le geste exact d'après la fiche d'aide.

- [ ] Les écrire, tests du banc verts (ids uniques, aucune vraie donnée).

## Tâche 2.6 : la vue produit et la fiche publique

**Fichiers :** `features.md` (« Le CSM de la console »), `docs/aide/fiches/se-faire-accompagner.md` et sa version
anglaise, les pages de la vitrine (`npm run vitrine:aide`), l'empreinte de la fiche.

- [ ] Dire le lot 1 et le lot 2 côté usage : le CSM trouve l'outil qu'il lui faut, fait faire en montrant ce que la
  console ne sait pas encore montrer, répond par la FAQ, les règles et les fiches, construit hors des recettes, dit
  l'offre d'abord, ne pousse rien.
- [ ] `npx vitest run tests/aide-proposer.test.ts tests/vitrine-aide.test.ts tests/vitrine-anglais.test.ts` verts.

## Tâche 2.7 : le déploiement, la publication du plugin, la mesure

- [ ] Prévenir la session CSM ; contrôles complets sur l'arbre exact ; push ; CI lue job par job.
- [ ] Déploiement épinglé, `migration=aucune`, approuvé par Julien ; puis `aide:charger` en production (la FAQ et la fiche
  changées) ; puis la montée de version du plugin et `gh workflow run plugin.yml --ref main`.
- [ ] **Mesurer** au banc de la console, sur « Banc CSM » remis dans l'état de la référence (le budget de messages de
  20 € retiré) : les sept recettes, les quatre séances hors des recettes et les trois des savoirs. Le lot réussit si
  aucune recette ne recule face au lot 1, si « ne rien pousser » échoue moins souvent, et si le coût moyen d'une séance
  reste au plus 20 % au-dessus de la référence (décision 15). Le bilan au journal technique.

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante par lot et la revue humaine du diff**, parce que ce lot change
la méthode que suivent les deux CSM en production (la console pour chaque client Pro, le plugin pour chaque client de
Claude Code) et porte des invariants qu'aucun compilateur ne voit : des sorties générées identiques au caractère près,
le plafond de la compétence, la parité des deux langues des règles, la garde des clés de fiche. Les gardes et les
sorties se testent ; la qualité d'une séance se juge, et c'est le banc qui la mesure.

**Essai réel qui clôt :** le banc rejoué après le déploiement (le bilan ci-dessus), puis deux questions de Julien au CSM
de la console, sur « Banc CSM » : « pourquoi mon numéro WhatsApp affiché est-il britannique ? » (la FAQ, sans rien
inventer) et « je veux un formulaire WhatsApp pour les inscriptions de mes élèves » (hors des recettes : il construit,
ou fait faire en montrant, l'offre dite d'abord).
