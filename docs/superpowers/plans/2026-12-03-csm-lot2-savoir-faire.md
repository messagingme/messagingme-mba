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
9. Un sixième besoin s'ajoute au lot 2 (décision du 2026-12-03 au soir, à la lecture du document de relecture) :
   démarrer avec sa boutique Shopify, c'est-à-dire brancher la boutique, ses parcours, son agent IA qui lit les
   commandes, ses segments et ses ciblages ; la compétence `shopify` du plugin en mène une partie, le besoin y renvoie.
   Le lot 2 a une relecture et un essai réel de plus, sur un espace qui a une boutique.
10. Chaque besoin se revoit à l'aune des outils que le client a déjà (demande du 2026-12-04, à la relecture de
    l'agenda) : le CSM demande lequel et avec quelle offre, puis lit sa ligne dans une table des outils du client,
    vérifiée à la source et datée (`src/csm/outils-du-client.ts`), qui dit comment le brancher à notre webhook
    entrant. Les agendas (dix outils et quatre passerelles), les formulaires (douze, publicités de Meta comprises), les
    logiciels de devis (sept) et les boutiques en ligne (quatre, Shopify compris), lus le 2026-12-04. Et une
    confirmation de rendez-vous dit le jour et l'heure : le bloc « Fonction JS » des recettes les met en français
    (`src/csm/date-lisible.ts`).
11. Le catalogue parle du CSM, jamais de Claude (2026-12-04, à la lecture du document) : la même source sert la
    compétence de Claude Code (ou de Codex) et l'agent de la console du lot 4, donc un client du Pro sans Claude et un
    utilisateur de Claude reçoivent les mêmes réponses ; seul un geste qui passe par le Claude du client (ouvert dans
    le projet de son application) le nomme. La qualification des leads se joue dans l'agent IA, plus dans un parcours
    scripté. Le savoir-faire du CSM est servi en ressource par le MCP au lot 4, comme prévu.
12. Un septième besoin (2026-12-04) : répondre avec les données du client. L'agent IA lit la fiche (les commandes
    Shopify comprises), puis le CRM du client par notre connecteur d'API, et y écrit ce que la conversation a appris ;
    un outil maison se branche par sa documentation, ou reçoit deux routes écrites par son développeur, ou par le
    Claude ou le Codex du client. La table des outils gagne la famille CRM, lue à la source le 2026-12-04.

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
- Fait à la livraison 1 (2026-12-03) : ce qui a été tranché en écrivant, les points marqués (à confirmer) étant des
  décisions prises seul. **La forme** (`src/csm/types.ts`) : un besoin est `a_ecrire` (identifiant, titre, déclencheurs
  au plus) ou écrit, `premier_jet` ou `relu` (déclencheurs et questions de découverte jamais vides, par le type ; deux
  cas types et deux à quatre niveaux, comptés par la garde). Un cas type porte le client du CSM (que le banc du lot 3
  jouera), un de ses contacts (que `simulate_scenario` jouera à l'essai réel) et ce qu'on attend (à confirmer). Un
  niveau porte son titre court (celui du tableau du cadrage), sa solution, ses prérequis (`quoi`, `verifiePar`, un
  `NomOutilMcp`), ses outils dans l'ordre, les gestes de la personne, ce qui part au oui (`DemandeAction['type']`), son
  test (ce qu'on regarde et ses outils), ses limites (jamais vides), sa fiche d'aide (son nom dans `docs/aide/fiches/`),
  une recette type facultative (`Recette`), ses étiquettes et ses champs (`NomPose` : le nom et ce qui le lit), et la
  compétence du plugin qui le mène déjà, facultative : c'est l'aiguillage de la relance de panier vers `shopify`
  (décision 1), seul moyen pour la livraison 5 de le dire sans retoucher le type (à confirmer). Aucun champ d'offre ni
  de prix : l'offre se dérive des outils par `offreDeLaCarte`, que seul le test importe. ⚠️ Conséquence pour les
  livraisons 3 à 7 : ce qu'aucune lecture de l'espace ne vérifie (le lien d'agenda, le webhook d'un agenda, la clé d'API
  d'un tiers, les prérequis du tableau du cadrage) n'est pas un prérequis mais un geste de la personne, vérifié ensuite
  par le test (`get_incoming_webhook` montre le dernier envoi reçu). **Le catalogue** (`src/csm/catalogue.ts`, un
  fichier par besoin dans `src/csm/besoins/`) : `agenda`, `qualification_leads`, `relance_devis_panier`,
  `rappel_rendez_vous`, `repondeur_hors_horaires`, dans l'ordre du cadrage, `a_ecrire`, chacun avec deux déclencheurs
  dans les mots d'un client, premier jet à relire avec son besoin. **La convention de nommage** (décision 7), dans
  `src/csm/catalogue.ts`, pour une étiquette, un champ et l'identifiant d'un besoin : `LONGUEUR_NOM_MAX`, la plus
  stricte de `BORNES_GESTE` (étiquette et champ), `LONGUEUR_MAX_ETIQUETTE` et `LONGUEUR_CHAMP_MAX`, calculée par
  `Math.min`, une seule pour les étiquettes et les champs (à confirmer) ; `refusDuNom` lit « minuscules et tirets bas »
  dans le code : un nom que `slugify` laisse tel quel (la clé que `create_field` dérive d'un libellé) et que
  `CLE_CHAMP_DEMANDE_RE` accepte (une lettre en tête, la clé d'une question de l'agent IA), donc des chiffres après la
  première lettre et un seul tiret bas entre deux mots (à confirmer) ; ni `message` ni `deja_demande`
  (`CLES_RESERVEES`). Des quatre règles de l'état des lieux, deux deviennent mécaniques (à confirmer) : un geste
  n'existe que si quelque chose le lit (`luPar` non vide), et réutiliser avant de créer (un niveau qui pose une
  étiquette cite `list_tags`, un champ `list_fields`). « Ce qui s'est produit » reste à la relecture : aucune liste de
  mots interdits, un webhook d'agenda peut dire vrai en posant `rdv_reserve` quand un geste de l'agent IA ne le peut
  pas ; « dire ce qu'on pose, sans redemander » est la méthode (livraison 2), servie par `luPar`. **La garde**
  (`tests/csm-catalogue.test.ts`) : la marque d'une lecture est l'annotation `readOnlyHint` de l'outil, lue comme
  `tests/plugin.test.ts` le fait pour `allowed-tools` ; un outil inconnu ne compile pas (`NomOutilMcp`), et la garde
  vérifie encore qu'il est servi. En plus de celles du plan, un prix écrit à la main (€, euro, centime, n'importe où
  dans le besoin) est refusé, et ce que la recette type pose, à toute profondeur (une Action, une Question, une
  extraction, un appel API, une Fonction JS), est déclaré dans le niveau (à confirmer). **Les modes**
  (`src/csm/modes.ts`) : `EtapeDeSeance` ajoute `premiers_scenarios` aux étapes de `get_setup_state` : `pret` sans
  scénario publié ni campagne lancée (`bien_demarrer.scenario_ou_campagne` faux) ; les deux étapes du numéro sont le
  mode `brancher`, celles de l'agent IA, du répondeur et de la bulle et les premiers scénarios `prendre_en_main`, `pret`
  le `projet`. La checklist illisible laisse l'étape de l'outil (à confirmer). Au bilan (`alerte`, `etape`, `relire`) :
  `numero_a_activer` est une `etape` (le mode 1 le mène, le bilan ne le redit pas), `lecture_manquee` se `relire` (sa
  source), tous les autres sont des alertes, y compris ceux que le cadrage ne citait pas (`credit_epuise`,
  `repondeur_gele_par_l_offre`, `numero_en_sommeil`, `plafond_ia_atteint`, à confirmer), dans l'ordre de l'outil ; un
  avertissement inconnu (un serveur plus récent) est une alerte ; la checklist ou le nom de l'espace illisibles (`null`)
  sont à relire. Le mode se lit sur ce qui a été lu, le bilan disant d'abord ce qu'il faut relire.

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
- Fait à la livraison 2 (2026-12-03) : ce qui a été tranché en écrivant, les points marqués (à confirmer) étant des
  décisions prises seul. **La méthode** (`src/csm/methode.ts`, `methode()`) : le texte source, en français ; il parle au
  CSM au vouvoiement et lui fait vouvoyer la personne en français (à confirmer). Ses parties : lire l'espace et le bilan
  de santé d'abord (`get_setup_state` à chaque reprise, `nom_espace` et `list_members` avant d'écrire) ; la table des
  modes et du bilan, GÉNÉRÉE depuis `modes.ts` (`tableDesModes`, une ligne par étape de séance puis une par
  avertissement, avec les noms des modes du cadrage, `NOMS_DES_MODES`, et le sens de chaque place, `SENS_DES_PLACES`,
  chacun tenu par un `satisfies Record`) ; les trois modes, les modes 1 et 2 renvoyés à la compétence `mise-en-service`,
  les premiers scénarios passant par le catalogue comme un projet ; le mode qui change en route ; l'entretien, temps par
  temps (découvrir, qualifier, proposer deux ou trois niveaux, faire choisir, annoncer le plan, exécuter en brouillon
  sans redemander, tester par la simulation des deux cas types puis le téléphone proposé, montrer le bouton par
  `propose_go_live`, dire « actif » sur `get_go_live` seulement, relire les premiers envois, récapituler) ; faire ou
  faire faire, un secret jamais dans la conversation, un paiement confirmé par le serveur ; l'offre au-dessus, d'une
  offre au plus, construite après l'abonnement payé (pour le Pro `subscribe_pro`, le Business demandé à Messaging Me par
  `contact_support`, puisque `subscribe_pro` le refuse) ; les quatre règles de nommage, la borne et les noms réservés
  lus dans leurs constantes ; les deux leçons du pilote ; le hors catalogue au Support, `contact_support` avec l'accord
  de la personne (à confirmer), la fiche jointe ; « Pourquoi un numéro britannique ? » renvoyé à la compétence `faq`,
  sans le fond. **La fiche de besoin** (`src/csm/fiche-besoin.ts`) : un `z.strictObject` à chaque niveau et son JSON
  Schema dérivé par `z.toJSONSchema` (`SCHEMA_FICHE_BESOIN`), que la compétence montre en entier (à confirmer). Ses clés
  en français et tirets bas, comme les sorties des outils : `demande`, `besoin` (l'identifiant du besoin reconnu, ou
  `null` hors du catalogue, une clé de plus que la liste du plan, à confirmer), `mode`, `contexte` (l'espace, l'offre,
  l'étape, les alertes dites), `prerequis_verifies` (le prérequis, l'outil qui l'a vérifié, ce qu'il a montré),
  `niveaux_proposes` (titre, offre, limites), `niveau_choisi` (son rang), `plan`, `actions` (chacune avec l'état du
  panneau du cadrage : `propose`, `valide`, `construit`, `teste`, `en_ligne`), `ecrans`, `questions_ouvertes`. Ses
  bornes vivent dans `BORNES_FICHE` (à confirmer), ses énumérations se lisent dans le code (les modes et les étapes de
  `modes.ts`, les offres de `DROITS`, les besoins du catalogue) ; aucune règle que le JSON Schema ne dirait. **La
  consigne** (`scripts/csm/consigne.ts`) : `consigneDuCsm()` assemble la méthode, la fiche et le catalogue ; un besoin
  relu y entre toujours, un premier jet avec l'option `premiersJets`, un besoin à écrire jamais (il se conduit hors du
  catalogue). L'offre affichée vit ICI, seul endroit qui puisse importer `offreDeLaCarte` : celle de chaque niveau,
  dérivée de ses outils, et les offres dans l'ordre en tête du catalogue, chacune avec son prix tiré de ses constantes
  (`PRIX_PRO_HT_CENTIMES` et `ESSAI_PRO_JOURS`, `PRIX_BUSINESS_HT_CENTIMES` ; la Free « gratuite », l'Entreprise « sur
  devis », faute de constante, à confirmer), par un `satisfies Record<Offre, string>`. Un niveau dit sa fiche d'aide par
  son titre et, publique, son adresse sur la vitrine ; la compétence qui le mène ; ce qu'il pose ; sa recette type.
  `skillDuCsm()` en fait un `SKILL.md` au format du plugin : la compétence `accompagner` (le nom de la livraison 9), sa
  description générée depuis les titres du catalogue, sans `allowed-tools` (la 9 en décidera, à confirmer). Lancé seul
  (`npm run csm:consigne -- <dossier> [--premiers-jets]`, un script npm comme les autres générateurs), le script écrit
  `<dossier>/SKILL.md` et refuse un dossier de `plugin/` (`refusDeLaCible`). **La garde**
  (`tests/csm-methode.test.ts`) : la logique de `tests/plugin.test.ts`, étendue aux noms que déclarent le résultat
  entier de `get_setup_state`, les modes et le bilan, les actions de la mise en ligne, les noms réservés, la fiche et le
  catalogue (ses états, ses identifiants, les noms qu'il pose), et qui lit un chemin à points segment par segment
  (`bien_demarrer.scenario_ou_campagne`) ; chaque partie de la méthode doit nommer les outils de sa décision.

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
- **Premier jet de Faire prendre rendez-vous (2026-12-03).** Quatre niveaux, du plus simple au plus outillé, tous en Pro
  (l'offre dérivée de leurs outils) : « Simple », un modèle à bouton de lien vers la page de réservation, lancé par une
  automation au mot-clé ; « Formulaire », pour qui n'a pas d'agenda en ligne, un formulaire WhatsApp qui demande le
  jour, le moment et le motif, la demande passant à l'équipe qui confirme ; « Suivi », le webhook de l'agenda qui range
  la date et l'événement, une confirmation à la réservation, la date vidée à l'annulation, puis une automation « 1 jour
  avant » qui envoie le rappel, dont le bouton « Je dois annuler » mène à l'équipe ; « Dans la conversation », l'agent
  IA qui lit les créneaux libres et réserve par deux appels d'un connecteur API, activés au nom de la personne, rien au
  oui. Laissé dehors : le « Formulaire avec choix de créneau » du cadrage, parce qu'un formulaire ne lit les
  disponibilités d'un agenda que relié à un serveur, ce que le produit ne construit pas (au Support, décision 6) ; il
  devient la demande que l'équipe confirme, au deuxième rang puisqu'il est plus simple que le suivi. Laissés aussi : le
  jour et l'heure dans la confirmation et le rappel, parce qu'un champ date part brut dans une variable de modèle
  (format international, souvent en heure universelle) ; et l'agenda qui ne s'ouvre que par une connexion Google ou
  Microsoft, que les connecteurs (clé, en-tête, identifiant et mot de passe) ne branchent pas. Une fiche manque pour
  retoucher seul le Suivi (champs, webhook, modèles, scénarios, automation) : son texte est proposé, le niveau cite en
  attendant « Recevoir des données par webhook ».
- **Premier jet de Qualifier des leads (2026-12-03, refait le 2026-12-04 autour de l'agent IA, décision 11).** Trois
  niveaux, sans recette type. « Avant l'équipe » (Free) : l'outil « Qualifier et transférer » de l'agent IA, qui pose
  les questions de la personne en un message quand un prospect demande un devis ou quelqu'un, puis transfère.
  « En conversation » (Free) : l'objectif de l'agent dit les critères du client (délai, budget, zone), des outils
  « Enregistrer une information sur le contact » les rangent sur la fiche, « Poser un tag sur le contact » trie
  (`lead_chaud`, `lead_froid`),
  « Lire la fiche du contact » reconnaît un client qui revient, achats Shopify compris, et la règle de passage à
  l'équipe vise le prospect sérieux. « Prospects reçus » (Pro) : un webhook entrant, au consentement affirmé par la
  personne, envoie un modèle approuvé ; à la réponse, l'agent du niveau 2 prend la conversation et lit ce que le
  formulaire a rangé. Sorti du catalogue : le parcours de tri du pilote B9 (le CSM le construit si on le lui demande).
  Laissés dehors : la répartition entre commerciaux (les groupes, en Business et Entreprise) ; le formulaire WhatsApp ;
  l'e-mail au commercial, les administrateurs étant déjà prévenus par e-mail. L'envoi au CRM est devenu le besoin 7.
- Premier jet de Relancer un devis ou un panier (2026-12-03) : quatre niveaux, l'offre dérivée de leurs outils.
  **Simple** (Free), un modèle de relance que la personne envoie depuis l'Inbox, ou que Claude prépare au oui
  (`modele`), pour un devis ou le panier de toute boutique. **Programmée** (Pro), la date d'envoi du devis notée sur la
  fiche (`devis_envoye_le`, « date et heure », écrite par la console ou par Claude) et une automation « après une date »
  qui lance la relance : elle se tait si le client a écrit pendant le délai, attend les heures d'ouverture, puis envoie
  le modèle à trois réponses en un clic (`devis_accepte`, puis l'équipe) ; vider la date l'annule. **Branchée** (Pro),
  la même relance, la date, le numéro et le lien du devis remplis par le webhook du logiciel de devis. **Panier
  Shopify** (Free), l'aiguillage vers la compétence `shopify` (décision 1). Une date plutôt qu'une étiquette : posée par
  Claude (`tag_conversation`, `tag_contacts`), une étiquette ne déclenche aucune automation, et une date vidée annule
  sans état à nettoyer au devis suivant. Laissé dehors : la relance par HubSpot (devis et étapes de deal : connecteur
  CRM de l'Entreprise, deux offres au-dessus du Pro, décision 3, qu'aucun outil MCP ne branche) ; la relance automatique
  d'un panier hors Shopify (aucun connecteur ; par webhook, la boutique devrait signaler aussi la commande pour
  l'arrêter, un montage jamais essayé : au Support, décision 6) ; la campagne groupée des devis en attente (une cible ne
  filtre pas un champ date par ancienneté) ; une seconde relance (faisable par une seconde automation sur la même date,
  gardée pour la relecture). Une fiche manque (« Relancer un devis resté sans réponse ») : son texte attend la décision
  de Julien, le catalogue cite les plus proches.
- **Premier jet de Rappeler un rendez-vous pris ailleurs (2026-12-03).** Quatre niveaux, dans
  `src/csm/besoins/rappel-rendez-vous.ts`. **Simple** : le fichier des rendez-vous à venir, importé chaque semaine, pose
  `date_rdv` (date et heure) et `heure_rdv` (texte) ; une automation « avant une date » lance le scénario de rappel (un
  modèle Service ; « Je confirme » pose `rdv_confirme`, « Je dois annuler » pose `rdv_annulation_demandee` et passe à
  l'équipe, comme une réponse écrite ou un échec de livraison). **Branché** : le même rappel, nourri par le webhook
  entrant de l'outil (ou de Make, n8n, Zapier), plus `statut_rdv` et une condition en tête qui n'écrit pas à un
  rendez-vous annulé. **Retour dans l'outil** : la réponse repart vers l'outil par un appel de connecteur dans chaque
  branche. **Par votre application** : l'aiguillage vers la compétence `rappels` du plugin (le code de l'application
  envoie le rappel, l'agent IA reporte). Trois pièges lus dans le code et dits aux niveaux : une variable de modèle rend
  la date brute (2026-12-04T10:30), d'où le jour en mots et l'heure tirée d'un champ texte ; une fiche ne porte qu'une
  date ; le webhook n'efface aucune valeur. Et un ordre : le bouton qui allume l'automation se prépare après le clic qui
  publie le scénario, sinon son clic est refusé. Laissés dehors : un format de date lisible dans les variables (aucun
  outil ni réglage ne le fait) ; la relance « Pas de réponse » du bloc modèle (console seulement, absente de la
  recette) ; le report par l'agent IA sur l'API d'un agenda, sans code (c'est le niveau « dans la conversation » de
  l'agenda ; ici, seulement par la compétence `rappels`) ; plusieurs rendez-vous à venir par client (une fiche, une
  date) ; la campagne quotidienne vers les rendez-vous du lendemain (un clic par jour et une heure d'envoi fixe, moins
  bien que l'automation) ; les webhooks sortants comme retour sans code (il faut une application qui les reçoit : le
  connecteur s'en passe, le niveau 4 les emploie) ; la confirmation au moment de la réservation (hors du rappel, et
  l'outil l'envoie souvent déjà) ; les rappels de rendez-vous HubSpot (Scénario > Automation > HubSpot : offre
  Entreprise, deux offres au-dessus du Pro, et aucun outil MCP ne règle ces lignes, hors de la décision 3).
- Premier jet de « Répondre hors horaires » (2026-12-03) : le répondeur de l'espace ne regarde pas l'heure ; seule la
  condition « heures d'ouverture » d'un scénario désigné répondeur aiguille selon l'heure, et la promesse d'un agent IA
  (`set_transfer_mode`, `business_hours`) dit quand l'équipe reprend sans changer qui répond. Trois niveaux : le message
  d'absence (un scénario répondeur, Pro) ; l'agent IA à toute heure, sa promesse réglée sur les heures d'ouverture
  (Free, aiguillé vers la compétence `mise-en-service`, sans bouton : le répondeur agent se désigne sur demande) ;
  l'agent IA la nuit et l'équipe le jour (un scénario répondeur qui confie la nuit à l'agent, toutes ses sorties menées
  à l'équipe, Pro). Les deux recettes types passent `lireRecette`, se compilent, passent les contrôles de publication et
  se simulent hors base ; celle de l'agent porte un identifiant nul que le CSM remplace. Laissés dehors : l'agent de
  Meta la nuit (Business ; aucun outil ne lit son état ni ne règle son passage de main aux heures d'ouverture, et
  « Envoyer au MBA » n'entre pas dans une recette) ; une qualification de nuit qui remplirait des champs (seule l'équipe
  les lirait sur la fiche, ce qu'interdit « un geste n'existe que si quelque chose le lit », et `qualification_leads` la
  couvre) ; un message propre au week-end (des familles de jours qui se trompent au premier horaire changé, quand
  l'agent calcule la réouverture exacte) ; jours fériés et pause de midi, que les heures d'ouverture ne savent pas dire
  (une semaine type, une plage par jour), écrits en limites.
- **Premier jet de Démarrer avec sa boutique Shopify (2026-12-03), le sixième besoin, décidé par Julien le soir même.**
  Quatre niveaux, dans `src/csm/besoins/boutique-shopify.ts`, l'offre dérivée de leurs outils. **Messages de commande**
  (Free) : l'aiguillage vers la compétence `shopify`, qui branche la boutique, écrit les trois messages (commande payée,
  expédiée, panier laissé), les allume sur l'attestation du marchand et importe ses clients abonnés. **Suivi par l'agent
  IA** (Free) : « Lire la fiche du contact » (`lire_contact`) rend à l'agent les dernières commandes du client qui écrit
  et le lien de suivi de son dernier colis ; la compétence `mise-en-service` construit l'agent s'il manque. **Réachat et
  reconquête** (Pro) : le rattrapage des commandes passées, puis des campagnes sur le clic de la personne, ciblées par
  les achats (dernière commande, réassort d'un produit, collection, a écrit sans commander), chaque cible gardée en
  segment enregistré. **Segments Shopify** (Pro) : la synchronisation des étiquettes et des segments que le marchand
  tient dans Shopify, puis les mêmes campagnes ; trois listes que le CSM ne confond jamais. Laissés dehors : la suite
  automatique d'une automation de la boutique (une demande d'avis après l'expédition, un second rappel du panier), que
  seule la console construit, son scénario étant du rayon `shopify`, hors des outils de scénario, et une recette ne
  disant pas une donnée Shopify : l'après-achat passe par une campagne, et le niveau 1 dit où est la suite ; la relance
  du panier avec l'agent IA, laissée à la compétence `shopify`, parce qu'en Free seul son premier message part et que
  l'offre dérivée du niveau 2 la dirait gratuite ; un réachat qui part seul après chaque achat (aucune automation ne
  part d'une commande, aucun champ date de la fiche ne porte la dernière) ; la copie d'une étiquette ou d'un segment
  Shopify en étiquette Messaging Me (`tag_contacts`), le segment enregistré gardant la cible sans la figer ; « Commande
  et dernière conversation » (`order_vs_analysis`, Entreprise, deux offres au-dessus du Pro, décision 3). Une fiche
  manque (« Relancer mes clients Shopify par leurs achats », segments enregistrés compris) : son texte attend Julien, le
  niveau 3 cite « Lancer une campagne » en attendant.
- **Premier jet de Répondre avec les données du client (2026-12-04), le septième besoin (décision 12).** Quatre
  niveaux, dans `src/csm/besoins/donnees-du-client.ts`, l'offre dérivée de leurs outils. **La fiche** (Free) : « Lire
  la fiche du contact » rend à l'agent le nom, les champs, la dernière analyse et, boutique Shopify branchée, les
  commandes récentes et le lien de suivi du dernier colis. **Son CRM, en lecture** (Pro) : un système du connecteur
  d'API, la clé collée dans la console, une recherche du client par son numéro pris sur la fiche (jamais donné par
  l'agent), les champs utiles choisis, l'appel donné à l'agent. **Son CRM, en écriture** (Pro) : une note, un prospect,
  une mise à jour, chaque appel qui écrit essayé dans la console par la personne. **Son outil maison** (Pro) : sa
  documentation lue, ou deux routes à écrire (retrouver un client par son numéro, écrire une note). La famille `crm` de
  la table des outils porte, pour neuf CRM (HubSpot, Salesforce, Pipedrive, Zoho CRM, Dynamics 365, Odoo, Brevo,
  noCRM.io, monday) et pour Axonaut et Sellsy, un bloc `api` : le mode de notre connecteur, la clé et son écran, la
  recherche par numéro, la lecture, l'écriture. Salesforce, Zoho CRM et Sellsy n'acceptent qu'OAuth en client
  credentials ou avec redirection, qu'aucun de nos modes ne fait : une passerelle Make ou n8n qui répond sert d'API à
  l'agent (`Passerelle.repondre`), ou l'intégration native de l'offre qui l'inclut. Au bac à sable, « Lire la fiche du
  contact » rend un inconnu et un appel qui porte une donnée du contact est simulé : la vraie lecture se constate par
  `test_connector_call` avec le numéro de la personne, puis sur une vraie conversation.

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
- **Livrée le 2026-12-04 (`fedd29491`).** L'entrée `numero-britannique` de `scripts/plugin/faq.ts`, en français et en
  anglais, texte validé par Julien sans la phrase sur l'attribution des numéros français (non établie) ; « tout de
  suite » plutôt que « dès le paiement », le numéro étant inclus sans paiement en formule Pro. Régénérés : la
  compétence `faq`, les deux pages développeurs et leur balisage FAQPage, et tout le centre d'aide, dont la recherche
  du menu porte les mots de la FAQ sur chaque page (`npm run vitrine:aide`, que ce plan ne prévoyait pas). Essai réel :
  les pages en ligne la montrent (essai 339) ; la réponse dans Claude Code attend la publication du plugin (livraison 9).

**9. La clôture et la publication (décision 2).** Production : oui, le plugin public.
- Fait : la garde de fin (chaque besoin du catalogue `relu`, la méthode relue) ; la relecture indépendante du code du lot (socle,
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

- **La relecture indépendante du code du lot (2026-12-06, sur `420062d35`) : aucun rouge, douze jaunes, tous réglés dans
  cette livraison, avant la publication.** Le socle et ses gardes tiennent (deux vues rouges sous mutation), rien en
  production ne lit `src/csm`, rien n'est dans `plugin/`. Les jaunes :
  1. la compétence tient en un seul `SKILL.md` d'environ 50 000 jetons, alors que Claude Code n'en rattache que les
     premiers milliers après une compaction : un `SKILL.md` court (la méthode, les modes, l'index des besoins) et des
     fichiers d'appui dans son dossier, lus à la demande (un par besoin, la table des outils du client, le schéma de la
     fiche) ; `consigneDuCsm()` reste d'un seul tenant pour les lots 3 et 4 ;
  2. des invariants vivent dans des commentaires, hors du texte relu (le délai de la relance, `DELAI_JOURS`, que la
     question du délai contredit ; le second scénario du rappel de l'agenda) : un champ `construction` du niveau, rendu ;
  3. la description annonce tout le catalogue quand le corps le filtre par état : le même prédicat, et la garde de fin
     (chaque besoin `relu`) avant que `generer.ts` écrive la compétence ;
  4. la publication du plugin ne garde pas la compétence (`plugin.yml` ne lance que les tests du plugin, qui ignorent
     les noms du CSM) : les tests du CSM dans le workflow, et une liste de noms connus partagée ;
  5. les noms qu'une recette LIT (condition, fonction, champs vidés, variables) ne sont vérifiés par rien ;
  6. les noms hors accents graves (dans les « lue par ») et les compétences nommées par la méthode échappent à la garde ;
  7. « les deux cas types, à jouer par `simulate_scenario` » est faux pour 15 niveaux sur 26 : « par le test du niveau » ;
  8. trois offres et un délai écrits à la main dans la table des outils : dérivés, ou retirés du texte ;
  9. une fiche de besoin peut dépasser ce que `contact_support` accepte (environ 37 000 caractères contre 5 000) ;
  10. la date lisible suppose l'heure d'été européenne : le dire ;
  11. la méthode ne dit pas que `create_field` dérive la clé du libellé ;
  12. de petits points (la lecture de `publique`, `verifie_par` en lecture seule, un outil en double dans l'agenda, le
      commentaire d'en-tête du fichier généré).
  Fait le 2026-12-06, avant les essais : la compétence en un `SKILL.md` de 171 lignes (environ 3 000 jetons) et neuf
  fichiers d'appui (`fichiersDuCsm`), `besoinsDe` pour le corps, la description et les fichiers, les notes de construction
  rendues (`construction`, la relance et l'agenda), les noms qu'une recette lit vérifiés (`nomsDeLaRecette`), les
  compétences nommées vérifiées, « le test du niveau », la clé d'un champ et la borne du Support dans la méthode, le délai
  du connecteur (8 secondes par défaut, pas dix) et les offres de la table sans chiffre écrit à la main, la règle d'heure
  d'été de la date lisible, la lecture de `publique` par `champDeFiche`, une liste de noms partagée avec les tests du
  plugin (`tests/csm-noms.ts`), et les tests du CSM dans `plugin.yml`. Reportés, avec leur raison : `verifie_par` en
  énumération des lectures, au lot 4, où un agent remplit la fiche (aujourd'hui, c'est Claude, que la méthode guide) ; les
  liens d'aide en anglais, avec les fiches anglaises du centre d'aide. Voulu, et gardé : `update_incoming_webhook` deux
  fois dans l'agenda (sa règle, puis son scénario branché au oui). Pour le lot 4 : `consigneDuCsm` et `offreDeLaCarte`
  vivent dans `scripts/`, hors de l'image et de ce que `src/` importe.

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
