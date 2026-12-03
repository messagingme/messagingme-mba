# CSM virtuel, lot 2 : le savoir-faire

Source : « Agent d'accompagnement : les lots » (https://claude.ai/artifact/Q26dfeJZWWojMoubm4kHrg), ligne du lot 2
(« Catalogue de solutions (5 besoins, puis 20) ; méthode d'entretien ; les trois modes ; format de la fiche de besoin ;
argumentaire du numéro UK ; règles de nommage des tags et des champs », livrable « un catalogue écrit et relu par
Messaging Me », fini quand « les 5 premiers besoins sont couverts, niveaux et prérequis compris »). Le contenu attendu
est celui du cadrage (https://claude.ai/artifact/DQeqdHF1c4UoibGJpYBfzv : « Les trois modes de conversation », « Faire
ou faire faire », « Proposer, construire, tester, publier, surveiller », « Catalogue de solutions, méthode d'entretien,
fiche de besoin ») et de l'état des lieux (« Qui choisit le tag, le champ et la valeur », quatre règles). Suit le lot 1,
clos le 2026-12-03.

## Les décisions de Julien (2026-12-03)

1. Les cinq premiers besoins sont ceux du cadrage : faire prendre rendez-vous (l'agenda), qualifier des leads, relancer
   un devis ou un panier, rappeler un rendez-vous pris ailleurs, répondre hors horaires. La relance de panier renvoie à
   la compétence `shopify` qui existe (le catalogue n'en écrit que l'aiguillage) ; son essai réel attend un espace qui a
   une boutique.
2. Le savoir-faire part dans le plugin public à la fin du lot, une fois les cinq besoins relus et essayés, sans attendre
   le banc du lot 3.
3. Un niveau qui demande une offre au-dessus de celle du client se propose, d'un niveau au plus, l'offre et son prix
   tirés du code, et ne se construit qu'après l'abonnement payé par la personne.
4. L'essai au téléphone n'est jamais exigé : la simulation, puis le bouton, le téléphone proposé. Une erreur de rendu se
   voit donc au premier vrai contact : après le clic, le CSM relit les premiers envois (`list_delivery_errors`,
   `get_contact_journey`) et dit ce qu'il y trouve.
5. « Pourquoi un numéro britannique ? » a une réponse publique, une entrée de la FAQ, sans nommer le partenaire, dont
   Julien écrit ou valide le fond (droit et attribution des numéros).
6. Un besoin hors du catalogue part au Support (`contact_support`, la fiche de besoin jointe) ; l'équipe propose un
   rendez-vous en réponse quand elle le juge utile.
7. Les noms des étiquettes et des champs suivent une convention du CSM (les quatre règles de l'état des lieux et la plus
   stricte des bornes du code), apprise au CSM et vérifiée sur le catalogue ; le serveur ne change pas, l'unification
   des formats reste au backlog.
8. Les quinze besoins suivants (le catalogue en vise vingt) s'écrivent après le banc du lot 3.

## Le but

Que le CSM conseille avant d'exécuter. Pour cinq besoins fréquents d'un petit compte Pro, deux à quatre niveaux de
solution, chacun avec ses prérequis et l'outil de lecture qui les vérifie, l'offre qu'il demande, ce que le CSM fait
(les outils du lot 1, dans l'ordre), ce que la personne fait, ce qui part au oui, comment on le teste, ses limites et la
fiche d'aide qui permet de le retoucher seul. Avec la méthode qui mène l'entretien d'une demande en une phrase jusqu'au
clic « Activer sur WhatsApp », et la fiche de besoin qui le note. Écrit une fois dans le dépôt, vérifié contre le code
par la CI, relu par Messaging Me, joué sur la SANDBOX par Claude Code, le CSM d'aujourd'hui. Le banc du lot 3 et l'agent
de la console du lot 4 liront la même source.

## Ce qui existe et qu'on réutilise

- Les outils du lot 1 et leur nom typé (`NomOutilMcp`, `web/lib/partage/catalogue-mcp.ts`) : un besoin qui cite un outil
  inconnu ne compile pas.
- `get_setup_state` (`src/mcp/mise-en-service.ts`) : `OUTILS_DE_L_ETAPE`, `AVERTISSEMENTS` et `bien_demarrer` suffisent
  aux trois modes et au bilan de santé ; `bien_demarrer.scenario_ou_campagne` dit déjà l'étape « premiers scénarios »
  que le cadrage voulait ajouter.
- La compétence `mise-en-service` du plugin mène déjà le branchement et la prise en main : le CSM la suit au lieu de la
  réécrire. Le lot écrit l'aiguillage, le bilan de santé, les premiers scénarios et le mode projet, qui passent tous par
  le catalogue ; la compétence `shopify` mène déjà la relance de panier, le catalogue y aiguille (décision 1).
- La chaîne du pilote B9 (essai 290) : `simulate_scenario`, `get_scenario_test_link`, `propose_go_live`, `get_go_live`,
  `get_contact_journey`, `list_delivery_errors`, `list_system_errors`. Son parcours devient le niveau 1 de la
  qualification.
- L'offre d'un niveau se dérive de ses outils (`offreDeLaCarte`, `scripts/vitrine/offres-outils.ts`), jamais écrite ;
  `lireRecette` (`src/workflow/recette.ts`) juge une recette type ; `DemandeAction` (`src/mise-en-ligne/`) type ce qui
  part au oui.
- Les fiches d'aide (`docs/aide/fiches/`) portent le « comment » : le catalogue les cite par leur nom.
- La génération et les gardes des compétences (`scripts/plugin/generer.ts`, `tests/plugin.test.ts` : chaque nom en code
  existe, aucun prix de Meta, `allowed-tools` en lecture seule) ; la FAQ (`scripts/plugin/faq.ts`), source unique des
  réponses publiques ; le modèle de `tests/agent-setup-bornes.test.ts` pour un schéma qu'un modèle remplit.
- `contact_support` (B7) pour l'escalade, le contexte de l'espace joint par le serveur.
- Trois restes du `todo.md` que le lot absorbe : la compétence apprend le bouton (lot C) ; une conversation d'essai
  finie à l'équipe se rend au répondeur (`control_conversation`, B9) ; la phrase de `plugin/README.md` sur l'envoi
  d'essai (lot D).

## Ce que le lot ne fait pas

- Aucun outil MCP, aucune route, aucune migration : la fiche de besoin en base, `noter_besoin`, le catalogue servi en
  ressource et l'escalade avec prise de rendez-vous sont des outils de séance (lot 4).
- Aucun changement de `get_setup_state` ni des formats du serveur (décision 7).
- Les quinze besoins suivants : après le banc du lot 3 (décision 8).
- Ni banc ni grille de notation (lot 3), ni mesure de l'activation (lot 0). Les modes 1 et 2 restent dans la compétence
  `mise-en-service`, propre à Claude Code : les porter dans `src/csm/` pour l'agent de la console est une question du
  lot 4.

## Les règles, communes à chaque livraison

- Une seule source, `src/csm/`. La compétence de Claude Code et la consigne que liront les lots 3 et 4 en sont
  générées, jamais retouchées à la main.
- Aucun chiffre écrit à la main : l'offre dérivée des outils, aucun prix de Meta, aucun compte d'outils ni de fiches.
- Un besoin passe `premier_jet`, puis `relu` sur la parole de Julien seulement, datée dans le commit. La relecture se
  fait sur un document claude.ai généré depuis la source ; ses commentaires sont reportés dans la source par Claude.
- En français (la langue du catalogue et de sa relecture), au vouvoiement ; le CSM répond dans la langue de la
  personne ; « Meta Business Agent » tel quel.
- Chaque essai réel : `get_setup_state` et `list_members` avant d'écrire (l'espace relié change) ; Julien joue le
  client et clique ; un tiers absent (agenda, CRM) est remplacé par un envoi d'essai au webhook entrant ; un modèle déjà
  approuvé sert quand l'attente de Meta ferait durer l'essai ; la SANDBOX est remise comme avant (répondeur,
  conversations d'essai rendues, automations éteintes) ; l'essai entre dans `docs/prive/ESSAIS-REELS.md`.
- 🔴 La compétence ne vit jamais dans `plugin/` avant la livraison 9 : la publication du plugin emporte la tête de
  `main`, une compétence posée là partirait avec le lot d'un pair.

## Livraisons

**1. Le socle : la forme d'un besoin, sa garde, les modes.** Production : non.
- Fait : le type d'un besoin (ses déclencheurs, ses questions de découverte, deux cas types, ses niveaux) et d'un niveau
  (la solution ; les prérequis, chacun avec l'outil de lecture qui le vérifie ; les outils dans l'ordre ; les gestes de
  la personne ; les actions au oui ; le test ; les limites ; la fiche d'aide ; une recette type facultative ; les tags
  et champs qu'il pose). L'état de chaque besoin (`a_ecrire`, `premier_jet`, `relu`), les cinq déclarés `a_ecrire`.
  `modeDeSeance` et `bilanDeSante`, fonctions pures sur le résultat de `get_setup_state`.
- Fichiers : `src/csm/types.ts`, `src/csm/catalogue.ts`, `src/csm/besoins/` (un fichier par besoin), `src/csm/modes.ts`,
  `tests/csm-catalogue.test.ts`, `tests/csm-modes.test.ts`.
- Tests : chaque outil existe ; chaque prérequis se vérifie par un outil en lecture seule (la règle « jamais une
  solution dont le prérequis n'est pas vérifié », rendue mécanique) ; l'offre de chaque niveau est dérivée ; chaque
  fiche citée existe ; chaque recette type passe `lireRecette` ; chaque nom de tag ou de champ suit la règle de nommage
  (minuscules et tirets bas, ce qui s'est produit, la plus stricte des bornes du code : `BORNES_GESTE`,
  `LONGUEUR_MAX_ETIQUETTE`, `LONGUEUR_CHAMP_MAX` ; ni `message` ni `deja_demande`) ; un besoin écrit a deux à quatre
  niveaux. Les modes : chaque étape et chaque avertissement a sa place (`satisfies Record`, une étape neuve ne compile
  pas sans décision) ; les cas sans numéro, numéro à activer, agent à faire, prêt sans scénario, prêt avec scénario,
  alerte présente. Chaque garde vérifiée dans les deux sens.
- Essai réel : le `get_setup_state` de la SANDBOX, lu par Claude et passé à `modeDeSeance` : mode et bilan sont ceux que
  Julien attend.
- Déploiement : aucun, la CI suffit.

**2. La méthode, la fiche de besoin et la compétence générée.** Production : non.
- Fait : la méthode du cadrage (découvrir, qualifier, proposer deux ou trois niveaux avec leurs limites, faire choisir,
  annoncer le plan, exécuter sans redemander, tester, montrer le bouton, finir la mise en service et dire quand c'est
  actif, récapituler) ; le bilan d'abord et les trois modes, leur table générée depuis `modes.ts` ; le mode qui change en
  route ; faire ou faire faire (paiements, OAuth, secrets, STOP, le oui) ; les quatre règles de nommage ; les leçons du
  pilote (rendre la conversation d'essai ; un modèle approuvé avant le bouton) ; l'offre au-dessus, d'un niveau au plus
  et construite après l'abonnement payé par la personne (décision 3) ; la simulation puis le bouton, le téléphone
  proposé sans être exigé, les premiers envois relus après le clic (décision 4) ; le hors catalogue au Support, la fiche
  de besoin jointe (décision 6). La fiche de besoin : un schéma Zod strict et son JSON Schema (la demande dite par la
  personne, le mode, le contexte, les prérequis vérifiés, les niveaux proposés et le choisi, le plan, l'état de chaque
  action, les écrans, les questions ouvertes). `consigneDuCsm()` assemble la méthode et les besoins relus (les premiers
  jets aussi, pour une compétence d'essai) ; lancé seul, le script écrit le `SKILL.md` dans le dossier qu'on lui donne.
- Fichiers : `src/csm/methode.ts`, `src/csm/fiche-besoin.ts`, `scripts/csm/consigne.ts`, `tests/csm-methode.test.ts`.
- Tests : chaque nom en code de la consigne est connu (la logique de `tests/plugin.test.ts`, étendue aux noms que le
  catalogue déclare) ; aucun prix de Meta ; la table des modes égale à sa génération ; toute borne de la fiche annoncée
  dans son JSON Schema ; la consigne est déterministe.
- Essai réel : à blanc sur la SANDBOX, une séance Claude Code qui charge la compétence générée (hors `plugin/`) reçoit un
  besoin encore à écrire : elle lit l'espace, dit le mode et le bilan, pose ses questions, tient la fiche, et s'arrête
  sur la conduite hors catalogue sans rien écrire ni envoyer.
- Déploiement : aucun.

**3 à 7. Un besoin par livraison** : agenda (faire prendre rendez-vous), qualification de leads, relance de devis ou de
panier, rappel de rendez-vous (pris ailleurs), répondeur hors horaires (décision 1 ; la relance de panier aiguille vers
la compétence `shopify`). En parallèle, un fichier
chacun ; les premiers jets peuvent partir dès la livraison 1, leurs essais attendent la 2. Production : non, sauf une
fiche publique.
- Fait : le premier jet depuis `features.md`, les fiches et le cadrage (l'agenda reprend son exemple à quatre niveaux, la
  qualification le pilote B9) ; la relecture de Julien ; l'essai réel ; l'état `relu`. Une fiche d'aide que le besoin
  cite et qui manque s'écrit ici, avec la règle des fiches publiques (`vitrine:aide`, sa version `en/`, `aide:charger`
  après le push).
- Fichiers : `src/csm/besoins/<besoin>.ts` ; s'il le faut, `docs/aide/fiches/<fiche>.md` et sa version `en/` (les
  fiches se poussent une livraison à la fois : les pages de la vitrine qu'elles régénèrent sont communes).
- Tests : la garde du socle sur ce besoin ; ses deux cas types joués par `simulate_scenario` pendant l'essai.
- Essai réel : sur la SANDBOX, Julien dit le besoin en une phrase ; le CSM (Claude Code avec la compétence générée)
  propose les niveaux, construit le niveau choisi en brouillon avec des noms conformes, simule les deux cas types,
  propose l'essai au téléphone sans l'exiger (décision 4), montre le bouton ; Julien clique ; le CSM dit quand c'est
  actif, relit les premiers envois et récapitule la fiche et les écrans. Le panier se joue sur un espace qui a une
  boutique (la SANDBOX n'en a pas), à défaut par simulation, et
  le dit.
- Déploiement : aucun, sauf une fiche publique (la vitrine au push, `aide:charger` en production ensuite).

**8. Le numéro britannique (décision 5).** Production : oui, la vitrine.
- Fait : une entrée de la FAQ, « Pourquoi un numéro britannique ? », sans nommer le partenaire : Claude en propose le
  premier jet depuis les faits publiés (prix, délai, code reçu par appel, fiche « numéro fourni »), Julien en écrit ou
  valide le fond (droit et attribution des numéros) ; `npm run plugin:generer` la pose dans la compétence `faq` et les
  deux
  pages développeurs ; la méthode y renvoie au moment du numéro. Indépendante des autres livraisons.
- Fichiers : `scripts/plugin/faq.ts`, et ce que le générateur réécrit (`plugin/skills/faq/SKILL.md`, le bloc FAQ des
  pages développeurs de `site/`).
- Tests : `tests/plugin-faq.test.ts` (sorties égales à la génération), ceux de la vitrine.
- Essai réel : la page développeurs en ligne la montre (curl), et une séance Claude Code y répond.
- Déploiement : la vitrine au push ; la compétence `faq` à la prochaine publication du plugin.

**9. La clôture et la publication (décision 2).** Production : oui, le plugin public.
- Fait : la garde de fin (les cinq besoins `relu`, la méthode relue) ; la relecture indépendante du code du lot (socle,
  consigne, gardes), une seule ; puis `generer.ts` écrit la compétence `accompagner` dans `plugin/skills/`,
  `plugin.json` monte, `plugin/README.md` dit la mise en ligne d'un clic ; `features.md` (serveur MCP), `documentation.md`
  (le module `src/csm/` et ses gardes), le journal, `wip.md`, `todo.md`.
- Fichiers : `tests/csm-catalogue.test.ts`, `scripts/plugin/generer.ts`, `plugin/skills/accompagner/SKILL.md` (généré),
  `plugin/.claude-plugin/plugin.json`, `plugin/README.md`, `tests/plugin.test.ts` (les noms que le catalogue déclare),
  les documents.
- Tests : la compétence publiée égale à sa génération ; les gardes de `tests/plugin.test.ts` ; `tests/aide-proposer.test.ts`
  si une section de `features.md` citée par une fiche change.
- Essai réel : après la publication, dans un Claude Code neuf au plugin mis à jour, un besoin rejoué de bout en bout sur
  la SANDBOX depuis la compétence publiée.
- Déploiement : aucune API ; `gh workflow run plugin.yml --ref main`, une fois vérifié que la tête de `main` ne porte
  aucun outil pas encore déployé (les livraisons 9d à 9g du lot 1 sont en cours).

Ordre : 1, puis 2 ; 3 à 7 en parallèle dès la 1, leurs essais après la 2 ; 8 dès que Julien a validé son texte, en
parallèle de tout ; 9 en
dernier.

## Ce que le lot remet au lot 3

`consigneDuCsm()` (la méthode et les cinq besoins relus), le schéma de la fiche de besoin, et les dix cas types (deux par
besoin), qui sont la dizaine de clients simulés du banc.

## Tests

Unitaires, sans base : les gardes du catalogue, des modes, de la méthode et de la consigne, chacune vérifiée dans les
deux sens (un outil inconnu, un tag à tiret, une étape neuve, une borne non annoncée : l'échec et son symptôme vus,
puis restauré). Avant chaque push : `npm test`, `npm run typecheck`, `npm run lint`, l'auto-attaque inchangée.

## Déploiement

Aucune migration, aucune API. Ne partent que la vitrine (fiches publiques et FAQ, au push), le contenu du bot d'aide
(`aide:charger` après une fiche publique) et le plugin (livraison 9, à la main).

## Méthode de livraison

Implémenteur par livraison, chacun dans sa copie et sur ses propres fichiers, parce que les livraisons 1 et 2 sont un
code court mais tenu par beaucoup de gardes (chaque nom, chaque borne, chaque offre vérifiés par la CI) et que les cinq
besoins s'écrivent en parallèle, un fichier chacun. Ni une boucle ni une revue de diff ne jugent ce qui compte ici (le
conseil est-il bon ?) : c'est la relecture de Julien, besoin par besoin, puis un essai réel sur la SANDBOX. La
production n'emprunte rien de ce lot avant la publication du plugin, et tout se défait par un commit. Une seule
relecture indépendante du code, en fin de lot, avant la publication. L'essai réel qui clôt le lot : un besoin rejoué de
bout en bout depuis la compétence publiée.
