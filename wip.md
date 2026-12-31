# WIP

> Ce fichier ne porte QUE le travail en cours. Un lot déployé en sort le jour même : son fonctionnel va dans
> [features.md](features.md), sa technique durable dans [documentation.md](documentation.md), son RÉCIT dans
> [docs/JOURNAL-TECHNIQUE.md](docs/JOURNAL-TECHNIQUE.md), ce qui reste à faire dans [todo.md](todo.md).
>
> ⚠️ **Un lot déployé qui traîne ici ne vieillit pas, il MENT.** Vidé pour la sixième fois le 2026-09-16 (il
> annonçait encore `93a10c4`), puis une septième le 2026-10-10 : 1 281 lignes, presque toutes déployées.

## L'ÉTAT EXACT, AU 2026-10-10

| | |
|---|---|
| `origin/main` | voir `git log` (ce fichier ne recopie plus un SHA, il a menti six fois) |
| L'API et les workers (chez Scaleway depuis le 2026-10-26) | la révision déployée se lit sous le titre de `/ops` (lot 4 du plan de performance), jamais ici ; déploiement par `deploy-scaleway.yml`, approuvé par Julien |
| Vercel | suit `origin/main` tout seul (la console, et la vitrine au push qui touche `site/`) |
| Migrations | 🔴 **LE NUMÉRO SE LIT, IL NE S'ÉCRIT NULLE PART** : `npm run migrations` (le dossier pour ce qui est pris, la base pour ce qui est appliqué). |
| CI | lue job par job sur `gh run view <id> --json jobs`, jamais sur le code de sortie du watch ; un rouge `toomanyrequests` (Docker Hub) n'a rien vérifié ; un rouge `unauthorized` sur la connexion à Docker Hub = jeton expiré ou révoqué, ou secret absent (CLAUDE.md) |
| Le récit | les lots déployés sont sortis de ce fichier le 2026-10-10, texte d'origine, vers [docs/JOURNAL-TECHNIQUE.md](docs/JOURNAL-TECHNIQUE.md) ; les essais dus vivent dans `docs/prive/ESSAIS-REELS.md`, les restes dans [todo.md](todo.md) |

## PLUSIEURS NUMÉROS SOUS UNE FORMULE (LOT 1 EN PRODUCTION LE 2026-12-29 ; LOT 2 EN COURS)

Solo 2 numéros, Pro 4, Business 10 : une connexion d'IA et une clé pour tous, un espace par numéro (spec
`docs/superpowers/specs/2026-12-29-plusieurs-numeros-design.md`, six lots). Le lot 1 pose le compte, sa formule, son équipe et le gel
des numéros en trop, sans rien de visible : aucun geste ne compose encore de compte (`documentation.md`, « Le compte » ; récit au journal).
Le lot 2 part en trois livraisons (plan `docs/superpowers/plans/2026-12-30-plusieurs-numeros-lot-2.md`) :
- **A, les limites comptées au compte** : en production le 2026-12-30, sans effet tant qu'aucun compte n'existe (aucun écart relevé sur les
  espaces en place ; récit au journal) ;
- **B, les gardes du premier compte** (le code public du numéro gelé, les accès tenus par le compte, l'essai et les achats une fois par
  compte, la conservation) : en production le 30 décembre (`b1c2c36e9`, run 52845947944), sonde d'après déploiement sans écart ;
- **C, le geste `/ops`** qui rattache et détache un espace, et son écran : en production le 31 décembre (`b1a61d50f`, run 52937657146) ; reste l'essai réel sur deux espaces de test.

Restent ensuite les lots 3 à 6 de la spec.

## UNE IA PRÉVENUE À CHAQUE MESSAGE REÇU (EN PRODUCTION, OUVERT À LA SANDBOX SEULE)

« Préviens-moi quand un client m'écrit », dit à ChatGPT : il s'abonne aux messages reçus par `/mcp` et une tâche se réveille à chacun, sans que
personne ne rappelle `wait_for_messages` (plan `docs/superpowers/plans/2026-12-28-evenements-mcp.md`). Réservé à partir du Pro (Julien, 2026-12-28),
et derrière `MCP_EVENEMENTS_ESPACES`. L'essai réel (459) est passé le 2026-12-29 : une phrase naturelle abonne ChatGPT, qui répond seul au client sur
WhatsApp. Reste :
- l'ouverture aux espaces Pro et plus, une fois la relecture du plugin par OpenAI finie, avec ce qui n'est PAS encore écrit : la fiche d'aide
  « Brancher Messaging Me dans ChatGPT », les tarifs du site, la FAQ du plugin, la recette de l'IA, la fiche de l'annuaire, la limite dans la vue de
  l'offre (`limitesVue`), et « Applications autorisées », qui appelle encore l'abonnement « un webhook » (`web/lib/oauth.ts`). La fiche dit deux choses
  vues à l'essai : demander de prévenir ET de répondre dans la même phrase, et qu'un répondeur automatique qui tient le fil répond avant l'IA.

## LE SAVOIR-FAIRE DU CSM POUR TOUTE IA (LOT 1 CONSTRUIT, FERMÉ SAUF LA SANDBOX ; RESTENT LE LOT 2, L'ESSAI RÉEL ET L'OUVERTURE)

Une IA branchée au serveur MCP sans le plugin a les outils, pas la méthode ; c'est par elle que les espaces Free travaillent. `get_playbook` lui rend
la méthode du CSM, ses neuf recettes, la table des outils du client et les règles de WhatsApp (plan
`docs/superpowers/plans/2026-12-31-savoir-faire-pour-toute-ia.md`). Reste :
- le lot 2, la variante sans vente pour ChatGPT et Codex (aucune formule, aucun prix, et pour chaque niveau s'il est compris dans la formule de
  l'espace) : sans elle, les clients d'OpenAI, les plus nombreux, ne reçoivent pas l'outil ;
- l'essai réel sur la SANDBOX (`docs/prive/ESSAIS-REELS.md`) : une IA sans plugin doit lire la recette d'elle-même avant de construire ;
- l'ouverture, sur un mot de Julien après la réponse d'OpenAI : l'outil au catalogue, la documentation, les tarifs, le plugin, les fiches d'aide.

## L'ENVIE DE SOLO À L'INSCRIPTION (EN PRODUCTION LE 2026-12-27 ; RESTENT LA RELECTURE EN BASE ET L'ESSAI RÉEL)

Une adresse venue du chemin Solo du tunnel de la vitrine se lit « voulait le Solo » dans `/ops`, onglet Activation (migration 0393,
récit au journal). Reste :
- la relecture de `inscriptions_attente.offre_solo` en base, depuis la machine des workers (booléen, non nul, défaut faux) : le run de
  déploiement n'en remonte que la ligne `0393 ... ok` ;
- l'essai réel : une adresse laissée depuis `/demarrer/` par le chemin Solo, relue dans la carte « E-mail laissé, espace pas créé », puis
  son rappel de trois heures, dont le lien doit mener au tunnel.

## LE LIVE CHAT, TROISIÈME CANAL (CONSTRUIT, OUVERT À LA SANDBOX SEULE ; RESTENT LES ESSAIS RÉELS, PUIS LA MISE EN VENTE)

Un visiteur du site d'un client discute par un widget, dans le même espace et sous les mêmes règles que WhatsApp (conception
`docs/superpowers/specs/2026-12-23-live-chat-site-design.md`). Le lot 1 est le canal, le lot 2 la discussion (le widget, le panneau, la
porte publique, l'Inbox), le lot 3 les formulaires et les fichiers du visiteur, le lot 4 l'équipe en direct (la cloche de l'Inbox, qui sert à tous
les canaux, la présence du visiteur, le point sur la bulle, l'heure de reprise), le lot 5 le widget qui continue sur WhatsApp ; la console le
montre là où il est permis. **Décidé par Julien le 2026-12-24 au soir** : un client l'ajoute quand il a déjà WhatsApp, le tunnel d'inscription n'en parle pas, un espace qui ne veut que lui
passe par nous, et il s'appelle « Live Chat ». Tout est fermé hors de `CHAT_SITE_ESPACES`. ⚠️ Depuis le 2026-12-25, la bulle des trois accueils
de la vitrine ouvre celui de la SANDBOX : de vrais visiteurs peuvent y écrire, et son agent IA leur répond. Reste, dans cet ordre :
- **l'essai réel du lot 1** : un scénario WhatsApp à boutons, liste, attente et agent IA, rejoué en SANDBOX depuis un téléphone,
  sans aucune différence ;
- **l'essai réel du lot 2** (la SANDBOX est ouverte depuis le 2026-12-25) : le même scénario sur la page d'essai, sur un vrai site et sur
  WhatsApp, une réponse de l'équipe à chacun, d'un iPhone, d'un Android et d'un ordinateur ;
- **l'essai réel du lot 3** : le même formulaire de deux écrans rempli sur le site puis sur WhatsApp laisse la même fiche ; une photo prise
  à l'iPhone et un PDF arrivent dans l'Inbox et s'ouvrent. Un premier client peut alors l'essayer ;
- **l'essai réel de la console** : un client qui a son numéro allume le Live Chat depuis l'Accueil, le pose sur un site et répond à son premier
  visiteur, sans aide ; un espace neuf s'inscrit sans en lire un mot ;
- **l'essai réel du lot 4** : un visiteur écrit d'un téléphone pendant que la console est derrière un autre onglet, et la demande se prend dans la
  minute ; panneau fermé, la réponse de l'équipe allume le point ; équipe fermée, le panneau dit quand elle reprend ;
- **l'essai réel du lot 5** : une conversation avec l'agent IA est passée du site à WhatsApp le 2026-12-25, une fiche et un fil. Reste un scénario à
  boutons commencé sur un ordinateur, le QR code scanné, sa question reposée au téléphone, et le site qui ne montre plus rien. Le refaire avec un
  numéro déjà client, puis entièrement depuis un iPhone et un Android ;
- **le dernier lot**, la mise en vente : sa conception attend l'accord de Julien.

## LE TUNNEL DU NUMÉRO ACCOMPAGNÉ (LES QUATRE LOTS EN LIGNE DEPUIS LE 2026-12-18 ; RESTENT DES ESSAIS RÉELS ET UN PANNEAU)

La page « Connecter WhatsApp » reprise à la demande de Julien (conception
`docs/superpowers/specs/2026-12-17-tunnel-numero-accompagne-design.md`, quatre lots). Le lot 1 (le tunnel : Free sans
l'étape du paiement, « Oui » au compte Meta Business vers l'application, les cartes à puces, les réponses gardées dans
l'onglet, ce qu'il reste à faire une fois connecté) est poussé le 2026-12-17, récit au journal. Reste :
- **l'essai réel du lot 1** par Julien (un espace Free, puis un Pro, jusqu'à la fenêtre de Meta ; le détour par Support) ;
- **le lot 2**, les fenêtres d'explication (le compte Meta Business, le moyen de paiement, l'iPhone de l'application,
  le nom affiché, les prix de la grille) : poussé le 2026-12-17, son essai réel par Julien ;
- **le suivi du lot 1** (plan `docs/superpowers/plans/2026-12-17-tunnel-numero-suivi-lot-1.md`) : « Souhaitez-vous qu'on
  vous fournisse un numéro ? » aussi sur l'API, des réponses qui disent ce qu'elles font, l'avertissement d'une ligne, le
  bloc « garder l'application » à deux lignes, l'historique qui reste à l'écran, la légende de l'icône WhatsApp Business (un +, pas un B) :
  son essai réel par Julien ;
- **le lot 3**, la fenêtre de Meta accompagnée : le bouton et le panneau livrés le 2026-12-18 (plan
  `docs/superpowers/plans/2026-12-18-tunnel-numero-lot-3.md`) ; restent l'essai réel de Julien sous Windows (Chrome, Edge)
  et le panneau de la ligne de crédit, qui attend ses captures de la fenêtre du partenaire.

## LE LIEN DU NUMÉRO POUR TOUTE IA (EN PRODUCTION LE 2026-12-25 ; RESTENT LES ESSAIS RÉELS ET CE QUE JULIEN TRANCHE)

Une IA donne un lien et la page pose les questions, quelle que soit l'IA (plan
`docs/superpowers/plans/2026-12-25-tunnel-numero-tous-assistants.md`). Les lots 1 à 3, le quota de `/mcp` et la porte OAuth sont en
production depuis le 2026-12-25 ; le lot 4 (l'aide et le site) est poussé le 26. Récits au journal, jaunes dans `todo.md`. Reste :
- **les essais réels 444 à 448** par Julien (`docs/prive/ESSAIS-REELS.md`), le 444 d'abord : un lien demandé à une IA qui n'est pas
  Claude, ouvert et suivi jusqu'au numéro relié. Aucun lien sans mode n'a encore été ouvert sur un espace sans numéro ;
- **les décisions du 28 décembre**, en production (`872a3d809`, run 52320774380) : le téléphone aligné sur la console, la page d'autorisation, l'e-mail de
  coupure à trente minutes, le démarrage en tête de la liste des outils. Restent leurs essais réels (456 et 457) ;
- **le changement de formule par une IA au clic d'un administrateur** (Solo vers Pro, Pro vers Solo) : en production le 28 décembre
  (`60884c372`, run 52336065973), puis simplifié le soir : de Solo à Pro, l'IA donne une page de Stripe et attend elle-même le paiement
  (`get_plan`, `attendre_formule`), en production le soir même (`25fe40d63`, run 52386215071, plugin 0.3.169). Restent son essai réel
  (458), avec une vraie carte, et les jaunes (`todo.md`) ;
- **« Quand Meta a fini et que notre page ne le sait pas »** : en production le 2026-12-27 (`3e19f6761`, run 52135705802) ; reste son
  essai réel (452), et ce que la relecture a laissé (`todo.md`) ;
- **l'essai 391** de Julien, la connexion sur un vrai iPhone.

## L'ESSAI GRATUIT SANS CARTE, SOLO ET PRO (EN PRODUCTION LE 2026-12-18 ; RESTENT L'ESSAI RÉEL ET DEUX DÉCISIONS)

Spec `docs/superpowers/specs/2026-12-17-essai-sans-carte-design.md`, plan
`docs/superpowers/plans/2026-12-17-essai-sans-carte.md`. Solo 7 jours, Pro 14 jours, sans carte ni page de Stripe, noté sur
l'espace ; à la fin sans paiement, retour en Free.
- **Lots A et B** (serveur et console) en production (`64f06d4c5`) ; **lot C** (vitrine en trois langues, skill, fiches,
  plugin 0.3.139) poussé et publié (`44053a46c`), le bot d'aide rechargé.
- **Essai réel 392** de Julien (`docs/prive/ESSAIS-REELS.md`).
- **Décidé par Julien le 2026-12-18** (« pousse les deux ») : l'écran de fin d'essai et son bandeau, et la ligne de
  crédit d'un essai Pro terminé, que l'API résilie par la fin de droit ordinaire. En production (`da184542f`).
- `src/csm/consigne.ts` (« essai de 14 jours sans carte ») part au prochain déploiement de l'API.

## L'OFFRE SOLO (EN VENTE DEPUIS LE 2026-12-16 ; RESTENT L'ANNONCE AUX FREE ET L'ESSAI RÉEL)

La console du Pro avec des limites proches de la Free, 15 € HT par mois ou 150 € HT par an (spec
`docs/superpowers/specs/2026-12-16-offre-solo-design.md`). Les lots 1a, 1b, 2 et 3 sont en production, récits au journal du
2026-12-16 ; ce qu'elle fait est dans `features.md`. Reste :
- **l'e-mail d'annonce** aux 18 espaces Free (`docs/prive/offre-solo/annonce-solo.mts`, à blanc par défaut, `--envoyer`
  seulement après l'accord écrit de Julien sur le texte et la liste) ;
- **l'essai réel 388** (un vrai paiement Solo, la montée, la descente, le remboursement) ;
- le code promo **SOLO1** (« Bon solo », créé par Julien le 2026-12-17) : −100 % une fois, réservé au produit Solo mensuel,
  sans plafond d'utilisations, vérifié en lecture seule ; le code n'a rien à faire (champ promo ouvert, contrôle sur le
  prix et non sur le montant payé) ;
- à part : `PgAbonnementsOffreStore.finir` lit sa ligne d'avant par un CTE au `returning` (même défaut que celui corrigé
  dans `modifier`), une fin de Pro rejouée réalerte sans doute.

## LE CSM VIRTUEL : LES ESSAIS RÉELS DES LOTS LIVRÉS ET LE PILOTE CALENDLY (EN COURS)

Le lot 2 (le savoir-faire, la compétence `accompagner` du plugin) est FINI le 2026-12-08, le lot 7 (les offres
supérieures en outils) le 2026-12-09, et le lot 4, le CSM DANS la console (« Me faire accompagner »), est livré le
2026-12-10 : ses livraisons 4.1 à 4.6 b sont en production ou en ligne. Leur récit est au
[journal](docs/JOURNAL-TECHNIQUE.md), ce qu'ils font dans `features.md`. Les essais réels 371 à 374 de Julien sont
passés (`docs/prive/ESSAIS-REELS.md`), le 372 le 2026-12-15 après deux corrections (le CSM lit ce que l'écran affiche,
mot pour mot, et sa flèche va au geste demandé). Aucun n'a montré une construction fausse : la livraison 4.6 c (un banc
pour le CSM de la console) n'est pas déclenchée (décision de Julien du 2026-12-10, `todo.md`).

Le pilote Calendly du CSM (brief `docs/BRIEF-CLAUDE-CODE-CSM-INTEGRATEUR-2026-12-05.md`, chantier 2) est en
production depuis le 2026-12-07 : la migration 0350 par le run 47775842480 (relue en base), les lots A, B et C par le run
47787543915, le lot D par le run 47792394809. Lot A (`dea1eb1da`), la relance des invités qui n'ont pas réservé (plan
`docs/superpowers/plans/2026-12-06-relance-calendly-sans-rdv.md`) ; lot B (`1b62c92ff`), la correction du client au oui (plan
`docs/superpowers/plans/2026-12-07-pilote-calendly-correction.md`) ; lot C (`f4b040c85`), le oui d'une relance qui dit ce que
deviennent les invitations en attente (plan `docs/superpowers/plans/2026-12-07-pilote-calendly-relance-au-oui.md`) ; lot D
(`f72932b43`), les deux décisions de Julien du même jour : un rappel par date ET par réglage, et la reprise après une coupure
dans la méthode du CSM, sans table d'état (plan `docs/superpowers/plans/2026-12-07-pilote-calendly-rappel-par-reglage.md`).
Restent leurs essais réels, après l'essai 344 (354 à 357 dans `docs/prive/ESSAIS-REELS.md`, la reprise dans le 353). Le
lot E (plan `docs/superpowers/plans/2026-12-15-pilote-calendly-relance-console.md`), en production depuis le 2026-12-15
(run 49607594013), donne la relance à la console : son formulaire dans Automation, ses décisions sur la carte Calendly ;
son essai réel est le 380. Le lot F (plan `docs/superpowers/plans/2026-12-15-pilote-calendly-besoin-agenda.md`) : le
besoin « agenda » du CSM propose la relance, texte validé par Julien, en production (run 49623709084), plugin 0.3.131
publié et comparé ; son essai réel est le 381. La seconde source d'agenda (plan
`docs/superpowers/plans/2026-12-16-pilote-agenda-google.md`, décisions de Julien du 2026-12-16 : Google Agenda, par
une passerelle, Make) : l'essai réel sur la SANDBOX a passé la réservation, l'annulation et le report, et ses constats
sont dans le plan, avec les opérations communes aux deux parcours ; la recette « agenda » et le catalogue du CSM les
portent (plugin 0.3.134). Restent le rappel de la veille (essai 387), puis la démonstration par le CSM : la séance
`agenda_google` du banc, jouée une première fois, a trouvé le montage de l'essai sur la SANDBOX ; elle se rejoue sur un
espace sans lui, l'essai rangé.

Le lot 6, le suivi après séance (plan `docs/superpowers/plans/2026-12-16-csm-lot6-suivi-apres-seance.md`, sept décisions de
Julien des 15 et 16 décembre) : la livraison 6.1, le contrôle sans IA de J+1 et J+7 écrit dans `csm_suivis` (migration
0359), est en production depuis le 2026-12-16 (run 49766592493, migration relue en base) ; rien n'est encore envoyé ni
proposé. Son essai : relire le lendemain les constats écrits en production (la première passe, 10 constats J+7, est
sans défaut). La 6.2 (la correction préparée par le CSM sans personne, sur la page du oui ; plan
`docs/superpowers/plans/2026-12-16-csm-lot6-2-correction.md`, migration 0362) est en production depuis le 2026-12-17 (run
50007427500, migration relue en base), après une sonde de la 6.1 sans faux défaut (12 constats, tous sans défaut). La 6.3
(l'e-mail à l'administrateur et les alertes de la clé maison ; plan `docs/superpowers/plans/2026-12-17-csm-lot6-3-email.md`)
est en production depuis le 2026-12-17 (run 50036679598, `f8ef3e3a4`). Son essai réel tourne sur la SANDBOX : deux
passages refusés et consignés le 17, le contrôle du J+1 le 18 vers 10 h 40 UTC, puis la correction, l'e-mail et le clic
de Julien (`docs/prive/ESSAIS-REELS.md`, essai 389).

**La feuille de route unique du CSM** (Julien, 2026-12-17 ; la parité des deux CSM rejoint cette session) : la 6.2, la 6.3,
la cartographie des campagnes (plan `docs/superpowers/plans/2026-12-17-parite-cartographie-campagnes.md`), le lot 2 de la
parité (savoirs et méthode), puis son lot 3 (l'offre annoncée). Le plafond de la clé maison reste à 30 $ (même jour) :
avant une mesure du banc, Julien lit la dépense. La cartographie des campagnes est en production depuis le 2026-12-17
(`c8c0334f7`), son essai réel reste à faire. Le lot 2 de la parité (les savoirs et la méthode ; plan
`docs/superpowers/plans/2026-12-16-parite-des-deux-csm-lot-2.md`) est en production depuis le 2026-12-17 (`4ebc1f85f`,
run 50179339392), le plugin publié en 0.3.139 avec le lot C de l'essai sans carte. La mesure au banc, une seule pour la
cartographie et le lot 2, a montré que « ne rien pousser » ne mordait pas : le lot 2 bis (« proposer ce qui répond »,
plus une phrase sur ce qui existe au-dessus, décision de Julien) est en production depuis le 2026-12-18 (`4d97636fb`,
plugin 0.3.140) ; sa mesure n'est pas faite, Julien ne voulant plus de mesures au banc. Les essais réels : deux
questions de Julien au CSM de la console (`docs/prive/ESSAIS-REELS.md`, essai 393 ; le 394 pour la cartographie).
Le lot 3 (l'offre annoncée dans `tools/list`, `c09bc51c7`, plugin 0.3.141) et le lot 4 (la campagne de bout en
bout et le parcours de conversation, deux besoins neufs servis par les deux CSM, `2f1f6ee1e`, plugin 0.3.143) sont en
production depuis le 2026-12-18. Essai réel 401 (Julien, une campagne avec un parcours dans la console). Le lot 5 du CSM
virtuel (la voix) est GELÉ (Julien, 2026-12-18). Le lot 5 (les synchronisations et imports des outils branchés pour
l'audience, `646443c44`, plugin 0.3.144) est en production depuis le 2026-12-21. L'essai 401 est passé (Julien,
2026-12-21) ; ses sept retours (lot 6, `5dc893340`, plugin 0.3.145) sont en production le même jour : à rejouer par
Julien dans la console. Le lot 7 (contacts, champs et Inbox : onze écritures
que le CSM de la console fait lui-même, `3d548009c`) est en production depuis le 2026-12-22, essai réel 406. Le lot 8
(scénarios, formulaires, modèles d'e-mail, messages RCS et publicités : quatorze écritures, `b4ea52440`) l'est le même jour,
essai réel 408. Le lot 9 (l'agent de Meta : dix-neuf écritures, `ef6f6d88c`) est en production, essai réel 413.
Le lot 10 (HubSpot, Shopify et WooCommerce : neuf écritures, `9964229d8`) l'est aussi, essai réel 416.
Le lot 11 (agent IA, connecteurs, webhooks sortants, équipe, chaîne et widgets : vingt-deux écritures, `f057bd6f0`) l'est
aussi, essai réel 417.
Le lot 12 (l'argent, l'abonnement et la marque « un document par destinataire », `7efe4dfe7`) l'est aussi, essai réel 418 :
le CSM de la console fait tout ce que fait Claude Code, hors les exclusions. Reste de la parité : les jaunes au backlog.

## LE CSM VIRTUEL, LOT 0 : L'ONGLET ACTIVATION DE /OPS (EN PRODUCTION, UN ESSAI À FINIR)

En production depuis le 2026-12-04 au soir (run 47430905272). Ses décisions, prises en l'absence de Julien, sont à
revoir avec lui (plan `docs/superpowers/plans/2026-12-04-csm-lot0-activation.md`). L'essai réel 340 a fait ses deux
premiers points (sonde du vrai code, aucun écart avec les comptes faits à la main) ; reste le troisième : Julien ouvre
`/ops?tab=activation`.

## L'INTÉGRATION CALENDLY, POUR EDUSERVICES (EN PRODUCTION, RESTE L'ESSAI RÉEL)

Plan `docs/superpowers/plans/2026-12-04-integration-calendly.md`, spec du même jour, décidée par Julien le 2026-12-04 (Pro
et au-delà). 0343 est en production et relue en base ; le serveur aussi, depuis le 2026-12-04 à 22 h 16 UTC (run
47430905272, route sondée : 401). Le lot console (la carte, les trois déclencheurs, les quinze jaunes du serveur, 0345,
`get_calendly_state`, la fiche publique « Brancher Calendly » et ses captures, la carte de la page Intégrations) est
poussé en `f12220262` (revue finale de `972c776d2` : aucun rouge, ses jaunes dans `todo.md`). Il est en production
depuis le 2026-12-05 (run unique 47462760013, 0345 relue en base), et le plugin 0.3.108, qui porte sa ligne, est publié
(run 47512470371). Reste l'essai réel (`docs/prive/ESSAIS-REELS.md`, 344).

## GMAIL DANS TOOLS > SMTP EMAIL (EN PRODUCTION, ESSAI RÉEL PASSÉ ; RESTENT LA VIDÉO ET LA VÉRIFICATION DE GOOGLE)

Plan `docs/superpowers/plans/2026-12-06-gmail-smtp-email.md`. Migration 0349 et code en production le 2026-12-06 (runs
47664976254 et 47679928709) ; réglages Google posés et essai réel 349 passé le 2026-12-07. Restent : le paragraphe de
confidentialité en ligne (l'administrateur du site), puis la vidéo et la soumission au Centre de validation de Google
(`docs/prive/google/gmail-verification.md`). D'ici là, les clients voient l'écran « application non validée ».

## L'INTÉGRATION GOOGLE SHEETS, POUR EDUSERVICES (EN PRODUCTION, RESTENT LES RÉGLAGES GOOGLE ET L'ESSAI RÉEL)

Plan `docs/superpowers/plans/2026-12-04-integration-google-sheets.md`, spec du même jour (Pro et au-delà, OAuth sur le
compte Google du client, droit `drive.file` et sélecteur de Google). En production depuis le 2026-12-05 : 0346 le matin
(run unique 47462760013), le code à 11 h 54 UTC (run 47515369185, `857749707`, relu : route, workers, vrai magasin,
file `google-sheets`, fiche d'aide). Revue finale faite : deux rouges corrigés dans le lot, ses jaunes dans `todo.md`.
Rien ne s'active encore : sans les trois valeurs de Google, la carte dit l'intégration indisponible. Restent, dans
l'ordre :
1. Julien chez Google : les API Sheets, Drive et Picker activées, le droit `drive.file` ajouté, le client Web de la
   console (URI de redirection, un secret neuf), une clé d'API restreinte au Picker et aux sites (console, ancien nom,
   `docs.google.com`), le numéro du projet.
2. Julien les pose : `node docs/prive/google/poser-google.cjs` (la machine des workers, `GOOGLE_CLIENT_ID` vérifié des
   deux côtés avant d'écrire), puis les trois secrets du conteneur `mba-api` dans la console de Scaleway, que le script
   attend. Claude vérifie ensuite la carte disponible.
3. Le plugin 0.3.109 (sa ligne Google Sheets), publié quand la carte est disponible ; la carte de la vitrine et les
   captures de la fiche (le logo officiel est sur la carte de la console depuis le 2026-12-05, `84bbe9037`).
4. L'essai réel (`docs/prive/ESSAIS-REELS.md`, 345), puis la mise en service d'Eduservices (cadrage dans `docs/prive/`).

## LE CENTRE D'AIDE (EN COURS)

Le plan : [docs/superpowers/plans/2026-10-20-centre-d-aide.md](docs/superpowers/plans/2026-10-20-centre-d-aide.md) ; ce
qui est en ligne se lit dans [features.md](features.md) (« Le centre d'aide public et « Comment faire » »). Reste :
- les films des trois pages « Depuis Claude Code » sans film (connecter son numéro, répondre, préparer une campagne),
  dans le style des films de cas d'usage (une vraie fenêtre Claude Code, le téléphone à côté) ; les six films de
  console sont livrés (`~/engageme-motion/engageme-aide`) ;
- l'essai réel de Julien (`docs/prive/ESSAIS-REELS.md`), qui clôt le plan.

## LE LOT A DES MÉDIAS : EN PRODUCTION DEPUIS LE 2026-10-27, RESTE L'ESSAI RÉEL ET A2

Plan `docs/superpowers/plans/2026-10-14-medias-message-rapide.md` (section « Lot A »), spec du même jour ; récit au
journal, même date.
- ✅ Déployé (`060e6461`, migration 0256), les variables `OBJETS_*` posées, la sonde du bucket passée, la recopie faite :
  0 fichier en base, 34 au bucket. L'épreuve de la médiathèque froide est rejouée : aucune attente du pool de l'API.
- **Essai réel** qui clôt le lot : une image déposée par la console (bloc image d'un scénario) s'affiche, et une adresse
  `/m/` envoyée avant la recopie s'affiche encore après A2.
- **Plus tard** : la migration A2 (retrait de `bytes`, variables obligatoires) dans un déploiement à part, et la carte
  de `/ops` (A5), au `todo.md`.

## LA BASCULE SCALEWAY : FAITE

✅ **La production tourne chez Scaleway depuis le 2026-10-26 à 19 h 08** (douze minutes de coupure ; récit au journal,
procédure et retour arrière dans `DEPLOY.md`). On déploie par `gh workflow run deploy-scaleway.yml`, approuvé par
Julien. Le VPS est vidé de Messaging Me depuis le 2026-11-03 : plus de retour arrière par lui. Supabase reste figé, on n'y
écrit rien. Le ménage d'après est dans `todo.md` (§ « Après la bascule Scaleway »).

## TOUT SUR LA FICHE (LOTS 1 À 3 DÉPLOYÉS ET ESSAYÉS ; LOT 4 EN COURS)

Spec `docs/superpowers/specs/2026-09-30-fiche-unique-design.md`, plan
`docs/superpowers/plans/2026-09-30-fiche-unique.md` (le plan veut chaque lot essayé avant le suivant). Le récit
des trois lots est dans le journal technique, le présent dans `documentation.md` § Contacts.

- ✅ **Lot 1** (la dernière analyse recopiée sur la fiche) : essai réel fait le 2026-09-30, la copie s'est posée
  sur la fiche de Julien dans l'espace SANDBOX.
- ✅ **Lot 2a** (liste unique, connecteurs sur l'origine `fiche`) et **lot 2b** (filtres de la liste et du
  ciblage, bloc Condition), déployés et vérifiés par le vrai code en production.
- ✅ **Essai réel du lot 2 fait le 2026-10-02** : les filtres « sentiment négatif, urgence au moins 7 » trouvent la
  fiche dans la liste et dans le ciblage (Julien), et l'appel `signaler` de Messaging me Brevo envoie les vraies
  valeurs de la fiche (`EM_URGENCY` = 9 vu dans Brevo, l'ancien appel envoyait 8 en dur).
- ✅ **Lot 3** (« la dernière analyse d'un contact change », filtres de « conversation analysée », délai de
  relance réglable à l'écran) : déployé et ESSAYÉ le 2026-10-02 (journal technique : un contact qui reste mécontent
  ne relance rien, un contact qui le devient déclenche, dans la seconde). Plus deux corrections demandées pendant
  l'essai : le premier clic d'un choix remplace la valeur cochée d'office, et une automation se modifie.
- **Lot 4** (API contacts `lastAnalysis`, MCP, trois attributs de signaux, outil « Lire la fiche » de l'agent IA) :
  en cours.
- 🟡 **Jaunes du lot 2a encore ouverts** : les connecteurs et les signaux ne lisent pas encore la même liste
  (divergence voulue jusqu'au lot 4) ; le format des dates envoyées (ISO complet) reste à confirmer avec un
  premier intégrateur ; une note du journal sur le retour arrière du lot 2a (une API d'avant refuserait
  `fiche:*` à l'enregistrement).

## RENVOI DES LEADS À META (CADRAGE, RIEN DE CODÉ)

Spec [docs/superpowers/specs/2026-10-09-renvoi-leads-meta-design.md](docs/superpowers/specs/2026-10-09-renvoi-leads-meta-design.md),
Groupama PJ d'abord : `LeadSubmitted` pour chaque arrivée d'une publicité Click-to-WhatsApp, `QualifiedLead` quand un
robot passe la main à un humain, envoyés par une tâche du worker à la Conversions API for Business Messaging.

- **Attend Julien** : la validation de la spec, qui ouvre le plan ; l'utilisateur système et son jeton dans le BM
  Groupama ; la ligne `CONVERSIONS_META` dans `.env.prod`, posée par lui ; le code « Test events » du jeu de données.
- **Mesure 0a** (avant le plan) : un événement d'essai avec ce jeton, lu côté serveur sans jamais l'afficher.
- **Mesure 0b** : au premier vrai clic sur une publicité Groupama (aucune arrivée sur l'espace à l'écriture de la spec).

## LES ACTIONS DE L'AGENT IA (A, B ET C LIVRÉES LE 2026-10-13)

Plan : [docs/superpowers/plans/2026-10-13-actions-agent.md](docs/superpowers/plans/2026-10-13-actions-agent.md). Le
moteur, la console et Claude Code (plugin 0.1.5) sont livrés ; restent la date du jour dite au modèle (pour les
champs date) et l'essai réel 108.

## LE RÉPERTOIRE DE CLAUDE (EN PAUSE JUSQU'À LA BASCULE SCALEWAY)

Plan : [docs/superpowers/plans/2026-10-14-repertoire-claude.md](docs/superpowers/plans/2026-10-14-repertoire-claude.md).
Livrés : les outils MCP en anglais et annotés (livraison A, en production), le plugin 0.2.0 sur `main` (licence,
icône, liens légaux, section « Data and privacy »), pas encore publié dans le dépôt public (qui sert la 0.1.5).
Décision de Julien le 2026-10-14 : on reprend juste après la bascule Scaleway, dans cet ordre :

1. les pages légales, françaises et anglaises, mises en ligne sur www.messagingme.fr (Geoffrey a les fichiers) ;
2. la publication du plugin 0.2.0 (`gh workflow run plugin.yml --ref main`), pas avant : ses liens viseraient des
   pages absentes ;
3. ✅ l'espace de démo peuplé (livraison D, 2026-10-15) et le compte du relecteur créé par Julien ;
4. la soumission par Julien : le connecteur, puis le plugin. Les champs à recopier vivent dans `docs/prive/`.

L'espace de démo est « Messaging Me demo » (ex « Espace de Test superchat », +33 5 25 68 02 47), PAS la sandbox, qui
porte des contacts tiers et le travail des prospects (décision de Julien, 2026-10-15). Son jeton propre est un
utilisateur système qui n'expire jamais. Rempli le 2026-10-15 par nos propres outils MCP, signés par son
administrateur (autorisation révoquée ensuite) : un agent IA actif et répondant de l'espace, la vitrine importée,
deux modèles approuvés, une bulle, 10 € de crédit IA. Reste : des conversations depuis nos téléphones
(`docs/prive/ESSAIS-REELS.md`).

## LOT 6 ET 6 BIS : LES CAS D'USAGE, LA RUBRIQUE « SOLUTIONS », LES TARIFS ET LE DÉPÔT DU PLUGIN (CADRÉ LE 2026-10-15, REVU LE 2026-10-16)

Specs : [lot 6](docs/superpowers/specs/2026-10-15-cas-d-usage-design.md) (toutes les adresses, l'anatomie d'une page) et
[lot 6 bis](docs/superpowers/specs/2026-10-16-cas-d-usage-par-profil-design.md) (les profils, le registre, les dépôts),
validées par Julien ; plan : [docs/superpowers/plans/2026-10-16-cas-d-usage-solutions-depot.md](docs/superpowers/plans/2026-10-16-cas-d-usage-solutions-depot.md)
(livraisons 0 à E). Le menu devient
Fonctionnalités, Solutions (quatre secteurs, deux métiers, les cas), Développeurs, Tarifs ; sept pages de cas, en
français et en anglais, avec un film par cas. Le film 1 (prise de rendez-vous) est fait. Précédé de l'audit SEO de la
vitrine (`docs/prive/2026-10-15-audit-seo-vitrine.md`) et d'un geste de Julien : la Search Console et Bing Webmaster
Tools. Les liens de confidentialité et de conditions du plugin 0.2.0 rendent 404 : ils prendront les adresses des pages
légales que Geoffrey publie après la bascule (section du répertoire de Claude ci-dessus).
Où on en est (2026-10-21) : sept pages de cas en ligne avec leur film et leur recette, la page chapeau « SaaS et app
builders » (film du démarrage, une en 3D), la page de secteur Transport et mobilités (film `cas-transport`), le menu
Solutions (secteurs, puis les cas au survol), et depuis le 2026-10-21 la page Enseignement supérieur (film
`cas-education`, cas NEOMA, EDH et EDHEC) et la page Assurance (film `cas-assurance`, cas Gan Prévoyance, Groupama et
Mieux Assuré), et depuis le 2026-10-22 la page Voyage et tourisme (film `cas-tourisme`, cas Odalys). Reste : Agences,
hors ligne au registre. Le support (Vélo Rapide) est en ligne depuis le 2026-10-21, son film tourné sur l'espace
« Messaging Me demo », où l'agent « Vélo Rapide · Support » reste (actif, sans répondre). La page des tarifs est en ligne depuis la
livraison 8 des offres v2 (ci-dessous).

## CAMPAGNES ET CHAMPS DEPUIS CLAUDE (2026-10-20)

Spec : [docs/superpowers/specs/2026-10-20-campagnes-depuis-claude-design.md](docs/superpowers/specs/2026-10-20-campagnes-depuis-claude-design.md) ;
plans : [campagnes](docs/superpowers/plans/2026-10-20-campagnes-depuis-claude.md) et
[champs](docs/superpowers/plans/2026-10-20-champs-depuis-claude.md).
- **Tout est en production** (API et workers sur `21fbd99b`, migration 0245) : `find_contacts`, `tag_contacts`,
  `prepare_campaign`, `launch_campaign`, `list_conversations` étendu, le bouton « Programmer pour le … » de la console,
  `list_fields`, `create_field`, `set_contact_field`, et les jaunes des deux relectures. La FAQ « Claude peut-il préparer
  et lancer une campagne ? » est sur les pages Développeurs, et le plugin 0.2.0 est publié (liens légaux réparés).
- **Reste** : les essais réels 137 (campagnes), 138 (champs) et 139 (plugin) de `docs/prive/ESSAIS-REELS.md` ; la page
  de cas et son film, après l'essai réel (hors du lot, spec).

## LES OFFRES, DEUXIÈME VERSION (CADRÉ LE 2026-10-16)

Spec : [docs/superpowers/specs/2026-10-16-offres-v2-design.md](docs/superpowers/specs/2026-10-16-offres-v2-design.md),
validée par Julien ; plan : [docs/superpowers/plans/2026-10-16-offres-v2.md](docs/superpowers/plans/2026-10-16-offres-v2.md)
(huit livraisons). La Free se pilote par l'API et le MCP (console fermée sauf le numéro, les clés
et l'offre), le Pro gagne les sièges payants et un essai de 14 jours avec carte, l'Entreprise seule ouvre les
publicités, les chaînes, Salesforce et le RCS (HubSpot et l'analyse des conversations dès le Business, 2026-12-24), et promet la connexion SSO. Aucun client n'est en Pro (sonde du 2026-10-16) :
aucune transition.

- **Livraison 1, la grille additive** : en production (`b10ba2ff`, migration 0240). La fonction `console` existe mais ne
  ferme encore rien (livraison 3) ; l'Entreprise se règle dans /ops (contacts, commission). Essai réel 127.
- **Livraison 2, les limites de l'API par offre** : en production (`90d7d420`, migration 0241). Clés, appels et quotas
  du jour par offre, les modèles et les réponses comptés à part. Essai réel 128.
- **Livraison 3, la console fermée en Free** : en production (`79f15081`). Le serveur exige `console` hors d'une liste
  blanche ; la Free garde l'accueil (numéro, gestes Claude Code), les clés, la doc, l'offre, le compte et le support.
  Essai réel 129.
- **Livraison 4, la clé de l'application et le Pro depuis Claude** : en production (`89749782`). `create_api_key` (droits
  limités) et `subscribe_pro`, par la connexion de Claude seulement ; la skill du plugin les connaît (0.2.0, non publiée).
  Essai réel 130.
- **Livraison 5, le Pro resserré** : en production (`075babf7`, `84e312be`). Sans analyse, publicités ni chaînes, 5 000
  contacts, 20 % de commission ; alertes de contacts du Pro ; vitrine « envois illimités ». Essai réel 131.
- **Livraison 8, la page des tarifs** : en ligne (`fe9d40a8`), `/tarifs/` et `/en/pricing/`, `/pricing/` redirigée ; chaque
  chiffre et chaque fonction tenus sur le code par `tests/vitrine-pages.test.ts`. Essai réel 132.
- **Livraison 6, l'essai de 14 jours** : en production (`af79fec0`, migration 0243). Un espace qui n'a jamais eu de Pro
  commence par 14 jours d'essai avec carte ; le numéro payé à part s'arrête au premier paiement du Pro. Essai réel 133.
- **Livraison 7, les utilisateurs payés du Pro** : en production (`f182e6a9`, migration 0244, prix des sièges dans
  `.env.prod`). Une invitation au-delà des 3 utilisateurs propose un siège avec son prix, payé chez Stripe avant
  l'invitation ; la page Offre en retire un. Essai réel 134.
- **Reste la vitrine** (préparée, rendu vérifié, attend le oui de Julien) : sur `/tarifs/` l'essai de 14 jours et le prix
  d'un utilisateur de plus, la FAQ « Comment se paie le Pro ? », et la FAQ du plugin (« ajouter un collègue ») avec ses
  pages développeurs. La skill FAQ du plugin part avec la version 0.2.0, qui attend les CGU.

## CE QUI ATTEND UN ESSAI RÉEL

🔴 **La liste unique et à jour des essais réels de Julien vit dans `docs/prive/ESSAIS-REELS.md`** (2026-10-09, à sa
demande), non versionnée parce qu'elle porte des numéros de téléphone. Elle est tenue à chaque livraison. Cette section
en portait une copie partielle datée de septembre (l'agent de Meta après un silence, le lien de test, le journal
d'audit, « ça pousse ») : ses essais y sont repris, et son détail reste dans l'historique git.
