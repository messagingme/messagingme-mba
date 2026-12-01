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

## 🔴 SUR `main`, PAS ENCORE DÉPLOYÉ : LE POOL PG-BOSS DU PRINCIPAL À 6 (incident 8, 2026-12-01)

`c04e837a1` passe `PGBOSS_MAX` du worker principal de 2 à 6 dans `ops/scaleway/docker-compose.workers.yml` (mesuré au
banc : les rafales se vident 2,6 fois plus vite ; budget de la base 141 sur 147). Julien a choisi de ne PAS le déployer
seul, pour ne pas emporter les lots MCP `973128e41` et `9ea1cb02e` avant leur relecture : il part avec le PROCHAIN
déploiement de `main` (`migration=aucune` de son côté), qui recrée le worker principal. À vérifier après ce
déploiement : `docker inspect mba-worker` montre `PGBOSS_MAX=6`. Ce paragraphe sort d'ici le jour de ce déploiement.

## LE CSM VIRTUEL, LOT 1 « TOUT EN OUTILS » (EN COURS)

Le plan du lot vit sur claude.ai (« Lot 1 : tout en outils », https://claude.ai/artifact/LfwZTpZXFZ6sNALo6jsGAw) ; les
plans de ses étapes vivent dans `docs/superpowers/plans/` (décision de Julien du 2026-11-24).
- B1, parité des adresses : `tests/parite-adresses.test.ts` et sa table `tests/parite/adresses.ts`, qui EST la liste
  de travail du lot (ses `aFaire` et ses `reste`). Plan : `2026-11-24-csm-lot1-b1-parite.md`.
- B1, parité des champs : `tests/parite-champs.test.ts`, la table `tests/parite/champs.ts` (le corps de chaque route
  d'écriture servie, et `ECARTS`, la suite de la liste de travail) et la comparaison `tests/parite/schemas.ts`.
- B0, les contrats partagés des outils (plan `2026-11-24-csm-lot1-b0-contrats.md`) : B0a, les refus codés
  (`CODES_REFUS`, `structuredContent`) ; B0b, l'écran de chaque écriture (`src/mcp/ecran.ts`) ; B0c, la trace d'audit
  (`mcp.ecriture`) ; B0d, le champ visé et la règle « omis ou vidé ». Déployé le 2026-11-24 (`79666e5b8`). Essai
  réel : le refus codé est vu en production ; l'écriture (son écran, sa trace) se joue avec l'essai du lot C, sur un
  espace de test. Les formats à unifier attendent l'arbitrage de Julien.
- Lot C (plan `2026-11-24-csm-lot1-c-clic-et-versions.md`) : en production le 2026-11-24. B3, les versions de
  scénario (0315, `6e519ca31` et `5a0860749`) ; B2, le oui de mise en ligne (0316, `2aa69b7be`, run 45475739722 : la
  page `/mise-en-ligne`, `propose_go_live`, `get_go_live`, `list_scenario_versions`) ; plugin 0.3.64. Relu sans rouge,
  les jaunes au `todo.md`. Essai réel en partie le 2026-11-25 (285, `docs/prive/ESSAIS-REELS.md`) : restent le
  répondeur, la restauration, le refus d'un brouillon changé et le non-admin, avec le pilote.
- Lots D et E (plans `2026-11-24-csm-lot1-d-brouillon.md` et `2026-11-24-csm-lot1-e-recette-pilote.md`) : en
  production le 2026-11-25 (run 45510634701). B4, le brouillon des outils, console comprise ; B5, la Question et
  l'Action dans la recette. Essai réel fait sur la SANDBOX (le brouillon, le lien de test, la mise en ligne d'un clic,
  la version 1), sauf le répondeur et la restauration, qui se jouent avec le pilote. L'option `brouillon` de `/v1` est
  reportée après le pilote (`todo.md`).
- Lot F (plan `2026-11-25-csm-lot1-f-simulation-deroule.md`), le chemin du pilote : en production le 2026-11-25. B6a,
  la simulation d'un parcours (`simulate_scenario`, `41cecf994`, run 45648987719) ; B6b, le lien de test
  (`get_scenario_test_link`), le déroulé d'un contact (`get_contact_journey`) et les deux journaux d'erreurs
  (`list_delivery_errors`, `list_system_errors`) (`d0e95ba24`, run 45676216975, plugin 0.3.70). Relu sans rouge à B6b,
  un rouge corrigé avant de pousser à B6a, les jaunes au `todo.md`. Essai réel fait sur la SANDBOX (289,
  `docs/prive/ESSAIS-REELS.md`).
- B9, le pilote : réussi le 2026-11-26 sur la SANDBOX (290, `docs/prive/ESSAIS-REELS.md`). Une demande en une phrase
  devient, par Claude seul, un parcours de qualification écrit en brouillon, simulé, joué au téléphone par le lien de
  test, mis en ligne d'un clic (publié et répondeur), suivi sur sa première vraie conversation ; 16 appels MCP, 4
  écritures, aucune opération coûteuse, 5 minutes. Le chemin du pilote (B2 à B6, B9) est fini.
- Lot H (plan `2026-11-26-csm-lot1-h-envois-au-oui.md`) : B8, les envois au oui, FINI le 2026-11-26. Livraison 1
  (campagnes et suppression de contacts, le code disparaît) en production (`76ca86cee`, avec `1ce125267`, plugin 0.3.73),
  essai réel 292 ; livraison 2 (modèle et scénario à une personne) en production (`182dbbdeb` et le correctif e2e
  `265eb2e09`, run 45872171348, plugin 0.3.74), essai réel 293. Le renvoi à un destinataire en échec passe à B10.
- Lot I (plan `2026-11-26-csm-lot1-i-reste-du-lot.md`) : B10, le reste du lot, les 158 routes `aFaire('B10')` de la table
  de parité, en sept livraisons. Livraison 1a (champs, étiquettes, création d'un contact : 7 outils) poussée
  (`57cbd2860`) ; 1b (l'import d'un CSV, les listes de conformité, l'historique, le bilan et l'export d'une fiche :
  8 outils) poussée (`e9eb3598e`) ; 1c (la poussée d'opt-out au oui : 2 outils, une action `poussee_optout` du oui)
  poussée (`733872f97`) : la livraison 1 est complète. Livraison 2 (l'Inbox) en trois temps : 2a (les marques d'une
  conversation, la transcription, les réglages de prise et de reprise : 4 outils, `566304ddb`, puis le correctif de la
  transcription trouvé à l'essai réel, `7cab408c2`), 2b (effacer les messages d'une conversation au oui : `e4f4f7bb6`)
  et 2c (la photo d'un message en bloc image : `4dfa2e9a0`). Les livraisons 1 et 2 sont en production le 2026-11-27
  (plugin 0.3.81), essais réels 294, 295 et 296. Livraison 3 (l'agent IA) : 3a (ses réglages, 8 outils : `737e062e8`,
  plugin 0.3.82, essai 297) et 3b (supprimer un agent au oui, retirer l'autonomie d'un outil : `073072e09`, plugin 0.3.84,
  essai 298), en production le 2026-11-27. Livraison 4 (les connecteurs) en trois temps : 4a (les systèmes connectés,
  la clé jamais par Claude, migration 0331 : `d6f1c5f38`, run 46036736713, plugin 0.3.85, essai 299) en production le
  2026-11-27 ; 4b (les appels et leur branchement sur un agent ; depuis Claude, seul un appel qui lit s'essaie :
  `9effd120a`, run 46083609138, plugin 0.3.86) et 4c (les serveurs MCP, sans clé depuis Claude : `4d853f09f`, run
  46156795813, plugin 0.3.87) en production le 2026-11-28, essais réels 300 et 301 à jouer (le MCP à reconnecter).
  Livraison 5 (les campagnes) en deux temps : 5a (la gestion des campagnes, le renvoi à un destinataire au oui ; un renvoi
  ne part plus que d'une campagne en cours ou terminée, la console comprise : `f09cbd5bc`, `f7ebcabfa`, avec le correctif
  des variables des appels `07f0c3bad`, run 46166089354, plugin 0.3.88) et 5b (les sept critères de la liste des
  contacts dans la cible commune, refusés plutôt que jetés : `adfe01926`, run 46176464771) en production le 2026-11-28,
  essais réels 302 et 303 faits. Livraison 6 (l'offre, le compte, l'équipe et le numéro) en quatre temps : 6a (l'offre :
  les factures et le tarif réel, la ligne de crédit dans `get_credit`, et au oui d'un admin un siège, un pack ou une place
  en plus ou en moins, la résiliation et le démarrage de la formule Pro : `ce5bc92c2`, run 46188576088, plugin 0.3.89) en
  production le 2026-11-28, essai réel 304 fait ; 6b (le compte : les clés d'API et les applications autorisées, leur
  révocation au oui, les préférences d'e-mails, le nom de l'espace, le fuseau seul : `93020b9ce`, run 46274557688,
  plugin 0.3.90) déployée le 2026-11-29, essai réel 305 à jouer ; 6c (l'équipe : inviter, nommer administrateur,
  réactiver et retirer au oui, renommer, rétrograder et désactiver directs : `195be56e3`, run 46281406761, plugin
  0.3.91) déployée le 2026-11-29, son essai réel à jouer (au plan) ; 6d (le numéro : ce que la déconnexion coupera, et
  délier, relier et déconnecter au oui) poussée. Livraison 7 en sept temps : 7a (les webhooks entrants, `210e6edb2`),
  7b (l'e-mail, `9b984fa1b`) et 7c (les formulaires WhatsApp, `7e89b91d2` puis son correctif `a519d72f4`) en production
  le 2026-11-30, essais réels 308 à 310 faits ; 7d (les automations, l'allumage au oui, `a7a505ef6`) en production le
  même soir, essai réel 311 fait ; 7e coupée en deux : 7e-1 (l'éditeur de scénario, `78f76cac4`) en production le
  2026-12-01 (run 46608614918, plugin 0.3.97), son essai réel 312 à jouer ; 7e-2 (la médiathèque, une bulle supprimée au
  oui, trois lectures, le rejeu des échecs) poussée. Restent 7f (chiffres et Shopify), 7g (les routes « en partie »), puis
  la livraison 8 et le test final de parité.
- Lot G (plan `2026-11-26-csm-lot1-g-prerequis.md`) : B7, les prérequis (`get_account_status`, `request_number_code`,
  `activate_number`, `contact_support`), en production le 2026-11-26 (`6fa36d7a3`, run 45819186413, plugin 0.3.71),
  essai réel fait (291, `docs/prive/ESSAIS-REELS.md`).
- La parité des critères et des routes Business et Entreprise (plan `2026-11-26-csm-lot1-parite-criteres-et-offres.md`,
  demandée par Julien le 2026-11-26 : « ne rien oublier »). `tests/parite/criteres.ts` : chaque critère d'audience de la
  console a son argument MCP, les sept derniers (l'exclusion d'étiquette, la joignabilité, le risque, un champ de la
  fiche, un nom ou un numéro combinés) depuis la livraison 5b de B10.
  `tests/parite/offres-superieures.ts` : les 116 routes Business et Entreprise, une par une, la liste du lot 7. Les dix
  routes Shopify « à part » sont tranchées (le chantier est fini) : deux `aFaire` B10 de plus (la pause de la boutique,
  les achats d'une fiche), des `reste` (retirer l'attestation, chercher un produit, une collection, une étiquette) et un écart de champ (`agent_id`).
- À relire par Julien : les exclusions proposées hors du plan (plomberie d'écran, HubSpot et l'agent de Meta restés
  ouverts au Pro, RCS, traduction de l'Inbox), chacune écrite avec sa raison dans la table, et les décisions Shopify.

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

## LA BASCULE SCALEWAY : FAITE, EN OBSERVATION

✅ **La production tourne chez Scaleway depuis le 2026-10-26 à 19 h 08** (douze minutes de coupure ; récit au journal,
procédure et retour arrière dans `DEPLOY.md`). On déploie par `gh workflow run deploy-scaleway.yml`, approuvé par
Julien. Pendant l'observation, le VPS (conteneurs Messaging Me arrêtés, sans redémarrage automatique) et Supabase
(figé) restent intacts : c'est le retour arrière, on n'y relance rien et on n'y écrit rien. Le ménage d'après est dans
`todo.md` (§ « Après la bascule Scaleway »).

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
et l'offre), le Pro gagne les sièges payants et un essai de 14 jours avec carte, l'Entreprise seule ouvre l'analyse, les
publicités, les chaînes, le CRM et le RCS, et promet la connexion SSO. Aucun client n'est en Pro (sonde du 2026-10-16) :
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
