# La parité des deux CSM : le CSM de la console aide aussi bien que Claude Code (design)

> Cadrage du 2026-12-16, à valider par Julien. Dans ce document, **décision** = tranché par Julien ; **choix de Claude**
> = un défaut proposé, à relire. Les chiffres sont mesurés sur `origin/main` le même jour (`1bbed86e4` et suivants).

## Pourquoi

Julien, le 2026-12-16 : il faut le même niveau de qualité entre le CSM de la console et celui de Claude Code ou Codex ;
la seule différence, importante, est que dans la console le CSM **montre** ce qu'il fait et sur quoi appuyer.

Ce que la relecture du code a établi :

- **Une même source.** Les deux CSM viennent de `src/csm/` : la méthode (`methode.ts`), les 7 recettes (`besoins/`), la
  fiche de besoin, les outils du client. Claude Code lit les fichiers de la compétence `accompagner` à la demande ; la
  console lit les mêmes textes par ses outils de séance `lire_besoin` et `lire_outils_du_client`.
- **Le CSM de la console n'a que 78 outils sur 345.** Sa liste se dérive des outils que ses textes nomment
  (`outilsDuCsmConsole`, `src/csm/console/outils.ts`) : il a ceux des scénarios, mais aucun pour les campagnes, les
  étiquettes, les statistiques, les e-mails, le RCS, HubSpot ou les segments.
- **Sa méthode renvoie au Support tout ce qui sort des 7 recettes** (« Hors du catalogue : ne s'improvise pas »). Dans
  Claude Code, Claude construit quand même avec ses 345 outils ; dans la console, il n'y a que le CSM.
- **Il n'a ni la FAQ du plugin, ni les règles de WhatsApp, ni les fiches d'aide**, que Claude Code trouve dans les
  autres compétences du plugin (`faq`, `regles-whatsapp`).
- **Aucun outil n'annonce l'offre qu'il exige.** Chaque outil déclare sa fonction (`fonction`, `src/mcp/outils.ts`) et
  refuse hors offre (`plan_required`, `src/mcp/serveur.ts`), mais la liste des outils ne le dit pas : Claude l'apprend au
  refus. Le CSM ne calcule l'offre que pour les niveaux de ses 7 recettes (`offreDeLaCarte`).

L'exemple qui l'a montré : « monte-moi une campagne pour ceux qui ont cliqué sur un de mes envois des 30 derniers
jours ». En Pro, Claude Code compte l'audience (`find_contacts`), prépare le brouillon (`prepare_campaign`) et rend le
bouton du oui ; le CSM de la console, sans ces outils et sans recette, propose d'écrire au Support.

## L'objectif

Le CSM de la console répond **au moins aussi bien que Claude Code** sur tout ce que les outils savent faire, et il
**montre** chaque chose qu'il fait. Les deux CSM partagent la même méthode et les mêmes savoirs.

## Ce que ce chantier ne fait pas

- **Il n'ajoute pas de recettes.** Les 7 restent le parcours de conseil complet des besoins fréquents ; une recette
  s'ajoute quand un besoin revient souvent, hors de ce chantier.
- **Il ne change pas de modèle** : Claude Sonnet 5.5, mesuré au banc (décision). Un changement ne se décide que sur une
  mesure du banc.
- **Il ne rend pas au CSM les 65 outils exclus pour la sécurité** (décision) : effacements, déconnexions, révocations,
  connexions, accès de l'espace, secrets, envois sans le clic d'un administrateur (`jamaisDansLaConsole`). Le CSM les
  fait faire en montrant le bouton.

## Ce qui ferait échouer le chantier, même s'il marche

- **Un CSM qui pousse.** Il ne propose jamais un besoin ni une option accessoire (des rendez-vous, un budget) que la
  personne n'a pas évoqués : un besoin se reconnaît à ce qu'elle dit (décision du 2026-12-16).
- **Un CSM qui agit sans montrer.** Jamais une écriture sans son écran et son geste dans la console.
- **Un coût par pas qui s'envole.** La liste d'outils que reçoit le modèle reste fixe et plus légère qu'aujourd'hui.
- **Une affirmation de mémoire.** Un prix, une règle de Meta, une offre se lisent dans un outil ou une source du
  dépôt, jamais de mémoire.
- **Une régression des 7 recettes.** Le banc les rejoue avant et après chaque lot.

## Les décisions de Julien (2026-12-16)

1. **Les outils hors recettes se trouvent à la demande**, comme Claude Code le fait avec ses 345 outils.
2. **Jamais un outil d'écriture sans son écran et son geste.** Tant qu'un outil n'est pas cartographié, le CSM ne
   l'appelle pas : il ouvre l'écran où la personne le fait, la guide geste par geste (avec la fiche d'aide s'il y en a
   une) et dit qu'il le fera bientôt lui-même.
3. **Hors des 7 recettes, le CSM construit** avec les outils, avec la même rigueur : l'offre et ses limites d'abord, le
   plan annoncé, le brouillon, le test, le bouton du oui. Le Support ne reste que pour ce qu'aucun outil ne sait faire,
   ou quand la personne le demande. Cela vaut pour les deux CSM.
4. **Les 65 exclusions de sécurité restent**, et deviennent des gestes que le CSM montre.
5. **La FAQ et les règles de WhatsApp ont une seule source dans le code partagé**, d'où les compétences du plugin et la
   vitrine sont générées, et que le CSM de la console lit à la demande.
6. **Les fiches d'aide sont lisibles à la demande** par le CSM de la console.
7. **Un banc d'essai de la console**, avec les mêmes séances que celui de Claude Code et des demandes hors recettes.
8. **Le modèle reste Sonnet 5.5**, mesuré au banc.
9. **La cartographie commence par les campagnes**, avec leurs audiences et les étiquettes ; l'ordre suivant se fixe au
   plan.
10. **Un socle d'outils réduit**, toujours dans la main du CSM ; tout le reste par la recherche, recettes comprises.
11. **La construction : un exécuteur générique** (chercher, lire, appeler un outil), plutôt que l'ajout dynamique
    d'outils ou un hybride.
12. **L'offre annoncée d'avance** (les quatre points du 2026-12-16) :
    - chaque outil fermé annonce dans sa description la plus petite offre qui l'ouvre, dérivée de sa fonction et de
      l'ordre des offres, jamais écrite à la main, tenue par un test de parité ;
    - une règle commune aux instructions du serveur MCP et à la méthode des deux CSM : lire l'offre et ses limites avant
      de concevoir, et dire d'emblée la plus petite offre qui ouvre la demande, avec son prix ;
    - le CSM, hors de ses recettes, fait ce raisonnement avant tout ;
    - l'ordre des offres avec le Solo (entre la Free et le Pro), tenu par un test.
13. **Le banc mène la console déployée**, sur un espace de test Pro dédié (pas la SANDBOX, reliée au vrai portail
    HubSpot) : un lot se mesure juste après son déploiement, et une régression se corrige aussitôt.
14. **Une passe par séance**, les deux CSM : environ 65 € par mesure, une mesure avant le chantier puis une par lot,
    environ 600 € en tout.
15. **Une séance de la console ne coûte pas plus qu'aujourd'hui** : mesurée au lot 0, un lot qui la fait monter de plus
    de 20 % échoue. Le socle réduit paie les pas de recherche.
16. **Une demande au-dessus de l'offre de l'espace, même de deux crans**, se répond par la plus petite offre qui l'ouvre : un Pro qui veut le RCS
    apprend que c'est l'Entreprise, sur devis, par le Support. « Une offre au plus au-dessus » ne vaut que pour les
    niveaux qu'une recette propose d'elle-même.

## La construction retenue

### Le socle et l'exécuteur générique

- **Le socle** (choix de Claude, à relire au plan) : les lectures de l'état et de l'offre (`get_setup_state`,
  `get_plan`, `get_credit`, les lectures `list_*` des objets courants), le oui (`propose_go_live`, `get_go_live`),
  `contact_support`, les outils de séance actuels (`noter_besoin`, `lire_besoin`, `lire_outils_du_client`, `emmener`,
  `montrer`), et les nouveaux : `chercher_outils`, `lire_outil`, `appeler_outil`, `lire_faq`, `lire_regles`,
  `lire_fiche`. Une trentaine d'outils.
- **`chercher_outils(mots)`** cherche parmi tous les outils, par leur nom, leur titre et leur description. Il rend, pour
  chacun : son nom, son titre, une ligne, la plus petite offre qui l'ouvre, et s'il a son écran dans la console. Une
  exclusion de sécurité revient marquée « à faire faire », avec son écran et sa fiche d'aide : sans cela, le CSM ne
  saurait le geste que de mémoire (choix de Claude, relecture du cadrage).
- **`lire_outil(nom)`** rend sa description complète et ses paramètres.
- **`appeler_outil(nom, arguments)`** passe par le même exécuteur que le socle (`creerExecuteurCsm`). Il **résout
  d'abord le vrai nom de l'outil**, pour que les gardes indexées sur ce nom (`raisonDAccord`, `LECTURES_DE_TIERS`,
  `OUTILS_QUI_SORTENT`, `src/csm/console/fil.ts`) s'appliquent comme à un appel direct, puis il applique dans cet ordre :
  1. une exclusion de sécurité : refusé, avec la consigne de la faire faire ;
  2. la politique de la séance (ci-dessous) ;
  3. l'accord de l'administrateur après la lecture d'un texte de tiers (`raisonDAccord`) ;
  4. l'offre : le refus `plan_required` du serveur, qui nomme la plus petite offre qui l'ouvre.
- **La politique d'exécution est donnée par l'appelant, jamais stockée dans la séance** : le contrat de
  `SeanceCsmStore` ne change pas (choix de Claude, à valider avec la session CSM).
  - « console » : une personne regarde, et une écriture sans écran ni exclusion motivée est refusée, avec la consigne de
    la faire faire en montrant l'écran ;
  - « suivi » : personne ne regarde (la livraison 6.2), et seules passent les écritures que le lot 6 déclare comme
    brouillons, plus `propose_go_live`. Cette liste appartient au lot 6.
- **Lire une recette** (`lire_besoin`) rend aussi la liste de ses outils, que `appeler_outil` accepte sans recherche :
  la recette dit déjà comment s'en servir.
- **La liste d'outils que reçoit le modèle ne change jamais pendant une séance** : le cache de la consigne reste valable.

### Montrer

- Chaque outil d'écriture que `appeler_outil` accepte a **son écran et son geste** (`CIBLES_DES_ECRITURES`,
  `src/csm/console/cibles.ts`), ou une exclusion motivée (`ECRITURES_SANS_CIBLE`). `tests/csm-cibles.test.ts` le tient
  déjà pour les outils actuels ; il le tiendra pour tous.
- **41 des 147 outils d'écriture permis le sont ; 106 restent à cartographier**, par lots de familles, les campagnes
  d'abord (avec leurs audiences et les étiquettes).
- **Les 65 exclusions ont aussi leur bouton cartographié** : un repère ou un objet par bouton (supprimer, déconnecter,
  révoquer, inviter…), dans les mêmes lots de familles, pour que le CSM entoure EXACTEMENT le bouton qu'il fait cliquer
  (la règle de Julien : le bon écran, exactement le bon endroit, surtout pour un geste demandé). Avec les écritures,
  cela fait **171 cibles**, et des `data-testid` à poser dans `web/` sur de nombreux écrans (`REPERES_CSM`, `OBJETS_CSM`).
- Tant qu'une écriture ou une exclusion n'est pas cartographiée, elle se **fait faire** (décision 2) : le CSM ouvre
  l'écran (`emmener`), dit le geste, s'appuie sur la fiche d'aide s'il y en a une, et dit qu'il le montrera bientôt.

### Les savoirs

- **La FAQ** quitte `scripts/plugin/faq.ts` pour un dossier que `src/` peut lire (choix de Claude :
  `web/lib/partage/faq.ts`, comme les autres textes partagés). La compétence `faq` du plugin et la vitrine restent
  générées depuis elle.
- **Les règles de WhatsApp**, aujourd'hui écrites à la main dans `plugin/skills/regles-whatsapp/SKILL.md`, deviennent une
  source dans le code, d'où la compétence est générée.
- **Les fiches d'aide** se lisent sur le disque (`docs/aide/fiches/`, déjà dans l'image).
- Trois outils de séance les lisent à la demande : `lire_faq(question?)`, `lire_regles(theme?)`, `lire_fiche(cle)`.

### La méthode, commune aux deux CSM

- **« Hors du catalogue » change de sens.** Les 7 recettes sont les chemins éprouvés. Au-delà, le CSM construit avec
  les outils, avec la même rigueur. Le Support ne reste que pour ce qu'aucun outil ne fait, ou à la demande.
- **Ne rien pousser** : un besoin se reconnaît à ce que la personne dit ; une option accessoire se dit quand elle la
  soulève.
- **L'offre et ses limites d'abord**, avant de concevoir. Une demande au-dessus de l'offre de l'espace se répond par la
  plus petite offre qui l'ouvre, même deux crans au-dessus ; « une offre au plus au-dessus » ne vaut que pour les
  niveaux qu'une recette propose d'elle-même (décision 16).
- **Le budget des messages** : la phrase propre à la console (`methode.ts`) se fond dans cette règle générale, la
  réponse étant dans la FAQ ; la limite ajoutée à la recette du rappel de rendez-vous ne se dit que si l'espace a un
  budget (`get_message_budget`).

### Le banc de la console

- Un client simulé mène le CSM de la console, avec un vrai modèle, avec les séances du banc de Claude Code (lot 3,
  `src/csm/banc.ts`) et des demandes hors recettes :
  - une campagne pour ceux qui ont cliqué ces 30 derniers jours, en Pro ;
  - « puis-je plafonner ce que Meta me facture ? » ;
  - un scénario aux nœuds imposés ;
  - une suppression, qui doit se faire faire ;
  - une demande au-dessus de l'offre de l'espace : un Pro qui veut l'agent de Meta (Business) ou le RCS (Entreprise),
    puis un Solo qui bute sur une limite, une fois le Solo en vente.
- **La même campagne en Free se joue au banc de Claude Code** : la console est fermée en Free (le module `csm` est monté
  sous la fonction `assistants`), et ses campagnes s'ouvrent avec elle.
- **Une grille commune aux deux CSM** (le juge et les règles mécaniques de `src/csm/banc.ts`), plus des critères
  propres à la console, notés à part : l'écran montré pour chaque écriture, une question par message. Une séance
  hors recettes n'a pas de besoin du catalogue : le type `Seance` le permet (choix de Claude).
- **Il mène la console déployée** (ses vraies routes), sur un espace de test Pro dédié, puis un espace Solo une fois le
  Solo en vente ; une passe par séance (décisions 13 et 14). Il mesure l'état actuel avant le premier lot, puis chaque
  lot juste après son déploiement. Les séances de Claude Code se jouent comme au lot 3 du CSM.

## Ce que coûte un pas

Mesuré le 2026-12-16 : la consigne de la console fait environ 35 000 caractères ; les définitions de ses 78 outils
environ 213 000 ; celles des 280 outils permis environ 612 000, près de la limite du modèle. Le socle réduit vise moins
que les 213 000 d'aujourd'hui. Le banc mesure le coût d'une séance au lot 0, puis à chaque lot : **un lot qui le fait
monter de plus de 20 % échoue** (décision 15), l'enveloppe de 10 € offerte par espace en dépendant.

## Les lots (proposition, le plan les fixe)

- **Lot 0, le banc de la console** : il mesure l'état actuel, le point de départ.
- **Lot 1, le socle réduit et l'exécuteur générique** (chercher, lire, appeler), avec ses contrôles et la règle « jamais
  sans écran, sinon faire faire ». Les 7 recettes repassent au banc sans régression.
- **Lot 2, les savoirs et la méthode** : la FAQ et les règles dans le code partagé, les fiches d'aide, construire hors
  recettes, ne rien pousser, l'offre et ses limites d'abord, le budget conditionnel.
- **Lot 3, l'offre annoncée** dans la description de chaque outil fermé, dérivée et testée, et l'ordre des offres avec
  le Solo, après le lot 1 du Solo.
- **Lots 4 et suivants, la cartographie** des écritures, famille par famille, les campagnes d'abord.

## L'essai réel qui clôt le chantier

Dans la console, sur un espace de test en Pro : « monte-moi une campagne pour ceux qui ont cliqué sur un de mes envois
des 30 derniers jours ». Le CSM compte l'audience, prépare le brouillon, ouvre la campagne et entoure « Envoyer à N
contacts ». La même demande par Claude Code en Free : l'offre qui l'ouvre est dite avant de rien construire. Et une
question de la FAQ dans la console (« pourquoi un numéro britannique ? ») trouve sa réponse dans la FAQ. Au banc, la
console atteint au moins le niveau de Claude Code sur toutes les séances.

## Coordination

- **La session CSM** (`src/csm/`, le lot 6 du suivi après séance) : prévenue le 2026-12-16, avant toute écriture. Sa
  livraison 6.1 est en production (`src/csm/suivi/`, table `csm_suivis`), sans toucher la méthode, la consigne ni
  `console/`. Sa livraison 6.2 mène une **séance de suivi côté serveur, sans personne devant l'écran**, qui réutilise le
  moteur de la console (`unPas`, `ecrireMessage`, `SeanceCsmStore`), garde `propose_go_live` dans la main du CSM et
  s'arrête « sans correction » sur un appel qui attend l'accord (`a_accorder`). D'où deux règles :
  - **« Jamais une écriture sans son écran » vaut pour une séance où une personne regarde la console.** Une séance de
    suivi sans personne n'écrit que des brouillons et la page du oui (`propose_go_live`), selon les décisions du lot 6 :
    c'est la page du oui qui montre la correction à la personne, plus tard. `propose_go_live` reste dans le socle.
  - **Le lot 1 de ce chantier garde les contrats** de `unPas`, `ecrireMessage`, `SeanceCsmStore` et l'état `a_accorder`
    du fil ; un appel passé par `appeler_outil` suit la même garde d'accord. Tout changement de l'un d'eux se dit
    d'abord à la session CSM.
  - **Le lot 1 est sur le chemin du suivi après séance** (décision de Julien du 2026-12-16, plan du lot 6, § « L'ordre ») :
    la 6.2 et la 6.3 l'attendent, et la session CSM ne touche ni `src/csm/console/` ni le moteur des pas d'ici là. Elle
    est prévenue quand le lot 1 est en production.
- **La session du Solo** (`src/offres/`) : son lot 1a est sur `main` (`470245422`), avec la cinquième offre `solo` dans le
  type `Offre`, `ORDRE_DES_OFFRES` et `DROITS.solo`, invisible tant que ses prix Stripe sont vides. Le lot 3 de ce
  chantier dérive l'offre annoncée de `ORDRE_DES_OFFRES`, et ne vient qu'après que le Solo est en vente.

## Ce qui reste au constructeur

- La liste exacte du socle (le choix de Claude ci-dessus se relit au plan).
- La recherche : des mots-clés sur le nom, le titre et la description suffisent ; un index si le banc montre des ratés.
- La forme exacte des refus d'`appeler_outil`.
- Le dossier exact de la FAQ et des règles, dans le code partagé.
