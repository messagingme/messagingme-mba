# todo.md : backlog

## 🟡 Le nom d'un scénario d'automation reste en français là où la console n'a que son nom (2026-12-31, aucun rouge)

Suite des deux correctifs du 31 décembre (`nomDuScenario`, `nomDeCampagne`, journal du jour). `nomDuScenario` a besoin du
RAYON du scénario pour ne traduire que le libellé d'une automation, jamais un nom saisi. Quatre endroits n'ont que le nom :

- **Campagnes et l'historique d'un contact** : « Scenario “Commande expédiée” » dans une console en anglais, pour une
  campagne lancée avec le scénario d'une automation, ce que le choix du scénario permet (`campaignSendLabel`,
  `web/lib/format.ts` ; `ContactHistoryPanel`). Les lignes Shopify elles-mêmes n'y sont pas exposées : elles affichent
  leur modèle.
- **La recherche de blocs** (`/nodes`) et **« Aller à »** (`PanneauAllerA`) : `workflowName` tel quel.
- Deux voies : faire porter le rayon par ces réponses de l'API (un champ neuf ne s'affiche que sur un signal de l'API),
  ou reconnaître le libellé seul, au risque de traduire un scénario du Builder que quelqu'un a nommé « Commande expédiée ».
- Une ligne « HubSpot · workflow · … » garde son nom, et c'est voulu : le mot est le même, la suite est une saisie.

## 🟡 La réponse du téléphone dans les webhooks : ce que le lot a laissé (2026-12-31)

Plan `docs/superpowers/plans/2026-12-31-reponse-du-telephone-dans-les-webhooks.md`.

- **Les messages automatiques de l'application WhatsApp Business (accueil, absence) nous arrivent comme une réponse tapée** (relevé en production
  le 2026-12-31), donc `reprendreLaMain` donne le fil à l'équipe : un agent IA ou un scénario se tairait dès le premier message du client.
  Aucun espace n'est dans ce cas aujourd'hui (ceux qui ont ces messages n'ont pas de répondeur). Parade à étudier : un même texte parti chez
  plusieurs clients en moins de trois secondes ne reprend pas le fil, ou dire à la connexion d'éteindre ces messages.
- **Le délai avant que le robot reprenne ne repart pas quand on répond depuis le téléphone** (relevé le 2027-01-01) : `recordOutbound` le relance
  à chaque réponse de la console, `recordOutboundByWaId` (l'écho du téléphone) non, alors que l'écran promet « chaque réponse de l'équipe ». Le
  robot peut donc reprendre au milieu d'un échange tenu au téléphone. Montré à Julien avec trois autres corrections : il a pris les trois autres.
- **Un envoi perdu si la remise du fil échoue** : le message est déjà inscrit, une redélivrance s'arrête à `dejaRecu`, l'application n'est pas prévenue.
- **« Modifier les événements » envoie la liste entière** : elle écrase un changement fait entre-temps par un autre administrateur ou une IA.
- **Un retour arrière de l'API** refuserait (400) de modifier les événements d'une adresse qui porte déjà `message.sent_from_phone`.

## 🟡 « En attente », le critère de statut et Team performance : ce que les lots ont laissé (2026-12-31, aucun rouge)

Cadrage `docs/superpowers/specs/2026-12-31-team-performance-en-attente-design.md`, plan
`docs/superpowers/plans/2026-12-31-team-performance-en-attente.md`.

**Reporté par Julien le 2026-12-31**
- **Relancer par un scénario une conversation « En attente »** : il faut un déclencheur d'automation « conversation mise en
  attente », et une exception à la règle « un scénario n'écrit jamais dans un fil que l'équipe tient ».

**Le statut « En attente »**
- **Un e-mail reçu lève l'attente et relance le délai de reprise sans poser l'escalade**, qui ferait entrer l'e-mail dans la page
  HubSpot et l'API publique. Passé le délai, le fil WhatsApp peut donc revenir au robot ; l'e-mail reste dans « À traiter ».
  Piste : poser l'escalade dans l'écriture qui lève, e-mail et Live Chat compris.
- **Un message redélivré par Meta, un message modifié ou un changement de numéro lèvent le statut sans ouvrir de demande** : ils
  passent par la même écriture qu'un vrai message, sans en être un pour la remise.
- **Une course d'une seconde** : si la pose tombe pendant qu'un robot reprend le fil chez Meta, le contact peut rester sur la
  liste de l'agent de Meta. À faire : défaire la reprise quand l'écriture est refusée.
- **Réunir un fil du Live Chat « En attente » dans un fil WhatsApp ne reporte pas l'attente**, et son événement reste sans fin
  au journal (« Traité » n'est pas reporté non plus).
- **En lot, « En attente » peut se poser sur des lignes non lues** : l'instant envoyé est celui de la liste, qui annonce le
  message sans que personne l'ait ouvert. Piste : écarter les lignes non lues, et le dire.
- **La tolérance d'une seconde de la garde** (le message que l'instant de la liste annonce) laisse passer un vrai message
  arrivé dans la même seconde ; et un e-mail que nous envoyons peut faire refuser à tort pendant cinq secondes.
- **Une conversation « En attente » dont le dernier message est entrant reçoit encore la relance HubSpot**, qui ne lit pas ce
  statut.
- **« Traité » n'a pas la garde « le client vient d'écrire »** : la même course y existe.
- **`archived: false` avec `pending: true` refusé laisse la conversation désarchivée** (`update_conversation`) : les deux
  marques s'écrivent l'une après l'autre.

**Le critère du bloc Condition**
- **Un « Aller à » franchi dès le lancement relit le statut après la reprise** : la conversation n'est alors plus « En
  attente » ni « À traiter ».
- **La phrase de l'éditeur ne dit pas que l'archivage est effacé lui aussi** par le message du client qui démarre un scénario ;
  l'aide le dit.

**Team performance**
- **Un membre supprimé AVANT ce lot** : une demande rouverte puis close depuis reste comptée chez les anciens collaborateurs,
  faute d'événement à la date de sa suppression.
- **La réunion d'un fil du Live Chat et d'un fil WhatsApp** mêle deux journaux et peut attribuer une demande à la mauvaise
  personne.
- **La parité de la règle du début et de la fin avec Performance n'est tenue par aucun test** (celle de l'ouverture l'est) : les
  deux lectures peuvent diverger en silence.
- **L'écran ne mène pas à sa fiche d'aide** (« Suivre la performance de mon équipe ») par « Le guide pas à pas », comme d'autres
  écrans : la fiche a été écrite une fois l'écran relu et figé.

## 🟡 Le savoir-faire du CSM pour toute IA : ce que le lot 1 a laissé (2026-12-31)

Plan `docs/superpowers/plans/2026-12-31-savoir-faire-pour-toute-ia.md`.

- **L'espace d'une agence et celui de ses marchands ne reçoivent pas `get_playbook`** : les recettes nomment nos formules. La variante sans vente
  (celle de ChatGPT) les servirait, avec la phrase « son agence l'ouvre » que la console emploie déjà (`methode(cible, false)`).
- **La variante sans vente dit encore « son offre » à l'étape 3 de la méthode**, alors que ses niveaux n'en portent plus (ils disent s'ils sont
  compris dans la formule de l'espace). Aucune formule ni aucun prix n'y est nommé ; à lisser si l'essai avec ChatGPT montre qu'il s'y perd.
- **La FAQ n'est pas un sujet du guide** (45 000 caractères, des prix partout) : une IA sans le plugin répond encore de mémoire sur une offre
  ou un numéro. À voir à l'ouverture, par entrée et non en bloc.
- **Un niveau qu'une compétence du plugin mène** (la boutique Shopify, le code des rappels) se propose sans se monter : une IA qui a un terminal
  pourrait le faire, si la compétence lui était servie aussi.
- **Une offre illisible ouvre le guide à l'espace d'une agence** : en production `OffresEnCache.offreDe` ne lève pas, il rend une offre sans
  agence (`src/offres/cache.ts`), donc `guideOuvert` ne voit plus l'agence le temps de la panne, et ChatGPT lirait « Compris dans la formule »
  partout. Sans effet tant que l'interrupteur ne contient aucun espace d'agence ; à fermer AVANT l'ouverture (dire « illisible » par le cache).
- **Le texte servi nomme encore des choses que son lecteur n'a pas** (relecture du lot, aucun rouge) : pour ChatGPT, les outils des connecteurs
  (`create_connector_call` et ses voisins, masqués par `OUTILS_EXECUTEURS`), que l'en-tête du guide dit de ne pas appeler ; pour toute IA,
  « Claude Code », « /messagingme:rappels » et « la compétence shopify » dans le texte libre de quatre recettes ; et les règles de WhatsApp
  renvoient à « la FAQ (ce-que-meta-facture) », que le guide ne porte pas.
- **Une méthode lue en entier pèse sur les 100 appels par heure d'un Free** : quatre à six sujets par besoin. À regarder à l'essai 476, avant
  de décider si un sujet peut en embarquer un autre.
- **Le worker charge le guide à son démarrage** (`worker.ts` → `mcp/client.ts` → `serveur.ts` → `guide.ts` → `consigne.ts`) : une exception au
  chargement de la consigne l'arrêterait aussi. Rien à corriger aujourd'hui, à savoir si la consigne lit un jour un fichier à son chargement.
- **Rien ne tient le texte de la console octet pour octet** : seule la compétence du plugin est comparée à sa génération
  (`tests/plugin-csm.test.ts`). Les 48 empreintes du 31 décembre étaient un relevé, pas un test.
- **À l'ouverture** : l'outil entre dans `OUTILS` et `CATALOGUE_MCP`, donc dans la documentation des développeurs, le compte d'outils des tarifs,
  les familles du plugin, la page d'autorisation (`tests/consentement-outils.test.ts`) et les fiches d'aide ; `get_setup_state` peut alors y renvoyer.

## 🟡 Douze captures « anglaises » de l'aide sont des copies de la française (2026-12-30)

Décision de Julien : « pour le portugais et les langues suivantes qu'on développe, il faut mettre les captures en anglais ». Les pages traduites prennent
déjà la version `-en` de chaque image (`scripts/vitrine/fragments.ts`). Mais douze fichiers `-en` de `site/img/aide/` sont identiques à leur version
française, parce que l'écran est celui de Meta ou de WhatsApp et n'a été filmé qu'en français :

- `garder-mon-application-whatsapp-business` : étapes 5 et 6 (décrire l'entreprise, scanner le code QR) ;
- `changer-le-nom-et-la-photo-de-mon-numero` : étapes 1, 2 et 3 ;
- `le-repondeur-de-meta` : étapes 1 et 2 ;
- `numero-fourni-par-messaging-me` : étapes 1, 3, 4, 5 et 6.

Les refaire demande de rejouer ces écrans avec Facebook et WhatsApp en anglais : c'est un geste de Julien (son compte, son téléphone). Le film anglais
de « Garder mon application » montre lui aussi la fenêtre de Meta en français, sous-titrée. En attendant, le guide `/evolution-api-z-api/` montre l'étape 9
à la place de l'étape 6 sur ses pages traduites (entrée `contexte` de ses dictionnaires) : à défaire le jour où l'étape 6 existe en anglais.

## 🟡 L'agent IA « seulement quand vous êtes fermés » : ce qui reste (2026-12-31)

Livré le 2026-12-31 (plan `docs/superpowers/plans/2026-12-31-shopify-agent-ia-sur-place.md`). Relevés par la relecture du lot, non bloquants :

- **`set_default_responder` ne porte pas la plage.** Depuis Claude, un agent répondeur garde la plage en vigueur (`plageEcrite`) ; elle ne se
  règle que dans la console. Le paramètre demande de faire entrer la plage dans le choix gardé du bouton du oui (`ChoixRobotEcrit`, donc dans une
  empreinte), puis `doc:md`, `vitrine:cas` et le plugin. Écart déclaré dans `tests/parite/champs.ts` (`PUT /repondeur`).
- **La page du oui ne dit pas la plage** (`recapitulatifRepondeur`, `src/mise-en-ligne/repondeur.ts`) : avec « seulement fermé » en vigueur, elle
  annonce encore « répond dès votre clic, à chaque nouveau contact ».
- **Le besoin « Répondre hors horaires » du CSM** (`src/csm/besoins/repondeur-hors-horaires.ts`) : son niveau « Agent la nuit » passe encore par un
  scénario répondeur à condition d'heures. La plage le remplace en un réglage : réécrire le niveau.
- **La plage vaut aussi pour un visiteur du Live Chat** (la même remise) : ouvert, son message va à l'équipe. À confirmer avec Julien.
- **`preparer` sur un numéro relié par QR code, ou un message refusé par Meta** : la relance naît sans message, et le scénario affiché sous le
  dialogue montre un premier bloc vide. La ligne le dit (« à compléter »), la fin du dialogue non.
- **Sur la cinquième ligne**, « Créer un autre agent IA » s'affiche au-dessus du choix de l'agent ; le placer dessous.

## 🟡 Un test des fonctions JS qui rougit quand le poste est saturé (2026-12-30)

`tests/workflow-fonction-js.test.ts`, « après un fil tué, la fonction suivante tourne dans un fil neuf » (ligne 136), suppose que 50 ms
suffisent au fil pour ENTRER dans la fonction native, où seul le fil principal peut l'arrêter. Sur un processeur à 100 %, l'échéance
tombe avant : le fil refuse de lui-même, proprement, il n'est pas tué, et aucun fil neuf ne démarre (« expected 2 to be 3 »). Le
produit est juste dans les deux cas ; reproduit à volonté avec un délai de 1 ms. Correctif : un délai large (500 ms), ou n'exiger un
fil neuf que si `compteursDuBacJs().tues` a monté. Vert en CI.

## 🟡 Plusieurs numéros sous une formule : ce que le lot 2 laisse (2026-12-30, aucun rouge)

Spec `docs/superpowers/specs/2026-12-29-plusieurs-numeros-design.md`. Les limites se comptent au compte, les gardes du premier compte
sont en place, et le geste de `/ops` réunit et sépare des espaces (`documentation.md`, « Le compte »). Reste, sans rien qui bloque
un premier compte :

- **La console d'un numéro ajouté** ne montre pas encore qu'un accès est tenu par le compte (`duCompte`), ni que la formule se règle
  depuis le premier numéro : elle reçoit le refus du serveur et l'affiche. Le geste proposé pour `number_frozen`
  (`web/lib/erreurs-gestes.ts`) ne dit pas non plus « depuis le premier numéro ». À dessiner avec l'écran du lot 3.
- **Dans un numéro ajouté** : `releverInvitation` (`src/mise-en-ligne/envois.ts`) prépare une invitation qui n'est refusée qu'au clic ;
  `POST /offre/devise` est refusé (`ajouteRefuse: 'ecritures'`), il achète donc son crédit dans la devise qu'il avait ; l'essai refusé
  s'y journalise « espace inconnu » (`src/offres/essai.pg.ts`).
- **Avant de rattacher, à la main** : une page de paiement Stripe ouverte dans l'espace avant le rattachement et payée après crée un
  abonnement sur un numéro ajouté, que rien ne lit (le webhook ne regarde pas `compte_id`) ; à vérifier chez Stripe, ou alerter à la
  réception. **Après un détachement** : les clés d'API, jetons et webhooks créés dans l'espace par les personnes du premier numéro y
  restent ; à contrôler si le rattachement était une erreur entre deux clients.
- **Dans un compte, l'acceptation d'une invitation** tient la ligne de l'identité puis attend le verrou du compte, quand le geste (ou
  un changement de rôle) tient ce verrou et insère un accès de la même identité : interblocage possible, une des deux requêtes en 500.
- **Le rattachement pendant qu'une équipe change** (verrou consultatif du compte, `verrouillerLeCompte`) n'a de test qu'à deux
  connexions, lu sur le job `integration` : son sens rouge (sans le verrou) n'a été vu nulle part, le banc n'ayant qu'une connexion.
- **Un espace dont la formule a été posée dans `/ops`** (Business, Entreprise) ne se rattache pas : il faut la retirer d'abord. Et un
  compte en Business ou en Entreprise refuse le numéro au-delà de sa limite, au lieu de le geler.
- **Relecture de la livraison A** : `ESPACES_DU_COMPTE_SQL` et `RANG_DANS_LE_COMPTE_SQL` capturent un alias nommé `v` ou `w` passé par
  l'appelant (aucun ne le fait) ; une offre inconnue de la grille n'est gelée qu'en TypeScript ; le drapeau administrateur d'une personne
  dépend du numéro qui pose la question quand un de ses accès est dans un numéro gelé ; une offre illisible se journalise sous
  `usage_api_compteur_indisponible`.
- **Tests** : au banc, la date de descente d'un espace seul n'a de témoin qu'en Free (la sonde de production a comparé les quatre
  formules de chaque espace, aucun écart) ; trois câblages de la livraison B sont prouvés par le texte source.
- **Mineurs** : la garde d'envoi du gel relit le numéro que la garde de suspension lit déjà (une lecture par numéro et par 5 s, à
  partager) ; le dégel saute son tour si le balayage des abonnements lève dans le même tour.

## 🟡 Un message modifié ou supprimé : ce que le lot a laissé (2026-12-29, aucun rouge)

- **Le marchand qui supprime son propre message** dans l'application (55 en trente jours) : l'Inbox le garde, sans mention. Il faudrait une colonne.
- **Une correction ne prévient personne** : ni `message.received`, ni nouveau tour d'agent IA. L'agent lit le bon texte au tour suivant.
- **Le délai de 24 h affiché** compte aussi à partir d'une correction ou d'une suppression, comme avant ; Meta ne dit pas si elles l'ouvrent.
- **Une correction sort la conversation de « Traité »**, sans ouvrir de demande pour l'équipe.
- **Un message supprimé reste la « dernière saisie »** envoyée au système d'un client par un appel d'API (`derniereSaisieDuContact`).
- **Une correction enregistrée AVANT son original** (le job de l'original a échoué puis rejoué) : rien n'est masqué, l'agent lit l'ancien texte en dernier.
- **`wait_for_messages` rend une correction** comme un message de plus (type `edit`) : une IA en boucle peut répondre deux fois.
- **`buttonPayload` de l'API publique** porte l'identifiant du message visé sur `edit`, `revoke` et `reaction` : à dire dans la référence.
- Un contact connu par son seul changement de numéro (`system`) a déjà sa fiche : son vrai premier message ne compte plus comme un nouveau contact.
- Une annonce d'album qui porterait l'origine d'une publicité la perdrait : non vu chez Meta, à regarder sur les données brutes.
- `[illisible]` peut partir comme dernière saisie du contact vers le système d'un client, comme `[image]` aujourd'hui.

## 🟡 Un numéro coupé par Meta, dans la skill du plugin (2026-12-28, aucun rouge)

- `plugin/skills/mise-en-service/SKILL.md` ne décrit `numero_coupe` que pour un espace relié par QR code. Un numéro gardé dans l'application
  et coupé par Meta arrive maintenant à `connecter_numero` : la skill y pose encore « quelle formule ? » et « comment payer Meta ? » avant
  de donner le lien. Dire que l'avertissement vaut aussi pour lui, et sauter les deux questions, avec la prochaine version du plugin.

## 🟡 Le tour qui n'a rien à lire : ce que le lot a laissé (2026-12-29, aucun rouge)

- **Chaque tour muet compte dans `maxTours`**, comme le tour d'un contact désabonné.
- **`features.md` et les fiches de l'agent IA** ne disent pas ce silence.
- **Les journaux des workers partent avec leur conteneur à chaque déploiement** : la cause de l'incident n'a pu se lire qu'en base, le
  texte du refus du modèle est perdu. Les envoyer à Cockpit comme ceux de l'API, ou les garder quelques jours sur la machine.
- **`mba_audience_non_realignee` dans les journaux du worker** juste après le déploiement (Meta refuse un identifiant de numéro, « not a
  valid WhatsApp Business phone number ID for this app ») : vu en passant, pas creusé.

## 🟡 Un tour d'agent IA à la fois : ce que le lot a laissé (2026-12-28)

Plan `docs/superpowers/plans/2026-12-28-un-tour-a-la-fois.md`.

- **Un message arrivé pendant un tour qui CLÔT la conversation, confié au répondeur** : la nouvelle session n'a pas de réponse à elle,
  donc rien ne range ce message après la dernière phrase de l'agent, et le modèle lit un fil qui finit par elle. Piste : lire la
  dernière réponse au niveau du contact, pas de la session.
- **Espace dont l'agent de Meta est le répondeur** : une sortie qui finit la chaîne met le fil à l'équipe le temps de l'accusé de Meta,
  donc le message confié à cet instant n'est transmis à personne (`src/inbox/fil.ts`, `rendreApresParcours`). Piste : le joindre à la
  remise sur accusé.
- **Une réponse de trop, très étroite** : un message enregistré juste avant la fin d'un tour, dont le job lit le numéro du tour suivant
  déjà pris, attend la fin de celui-ci si l'espace est à ses quatre tours, puis passe alors qu'il a été lu.

## 🟡 Les pays que Meta exclut de sa plateforme : ce que la relecture du texte a laissé (2026-12-28)

L'entrée `pays-non-couverts` de la FAQ (`src/aide/faq.ts`) et l'encadré de la fiche « Garder mon application WhatsApp
Business ». À reprendre ensemble, en trois langues, avec le prochain lot qui touche la FAQ ou cette fiche
(`plugin:generer`, puis `vitrine:aide`, `vitrine:portugais`, et une montée de version du plugin).

- **Le texte affirme plus que la mesure** : « Meta ne nous transmet pas leurs messages » vaut pour les sept pays et régions,
  et seuls des numéros syriens ont été mesurés. La page de Meta ne parle que des messages envoyés VERS ces personnes. Le dire
  plus prudemment, ou mesurer un autre pays quand un cas se présente.
- **Il manque la moitié que Meta documente** : ni un modèle ni une campagne n'atteignent ces personnes (code 130497, déjà
  expliqué par `web/lib/erreurs-meta.ts`).
- **« Votre réponse, elle, s'affiche dans Messaging Me » est faux dans un espace plein** : l'écho vers un inconnu y est écarté
  (`src/webhooks/echos-coexistence.ts`), et ces clients sont toujours des inconnus au premier échange.
- **Portugais** : « uma das três regiões da Ucrânia » dit que l'Ukraine n'en a que trois ; écrire « uma de três regiões »
  (`scripts/vitrine/portugais/aide-2.json`).
- **Le comparatif « API WhatsApp gratuite »**, vu dans la même relecture : il donne à notre Free « 100 contacts et 1 000
  modèles par mois » sans ses appels par heure et par jour, et la conseille pour « beaucoup d'échanges ». Le lien « Les cinq
  offres gratuites officielles, comparées » laisse croire qu'il n'y en a que cinq, quand la page dit sa liste non exhaustive.

## 🟡 Les plafonds d'appels de la Free et du Solo : la transition à retirer, et ce que le lot serveur a laissé (2026-12-27)

Plan `docs/superpowers/plans/2026-12-27-plafond-appels-jour.md`, lot 1.

- **Du code de transition, à retirer après le 2026-12-29** : `APPELS_HEURE_AVANT_LA_DATE` et sa branche dans
  `plancherDeLHeure`, `plafondDuJourEnVigueur` et `PLAFOND_JOUR_DES_LE`, les branches « avant la date » de
  `PlafondEspace.consommer` (l'état `desLe`) et de `lignePlafondDuJour` (« À partir du… »), `appelsDuJourEnVigueur`
  (qui redevient `appelsDuJour`), et les tests « avant la date ».
- **La même transition pour le MOIS, à retirer après le 2027-01-01** (2026-12-30) : `plafondDuMoisEnVigueur`,
  `PLAFOND_MOIS_DES_LE` et `appelsDuMoisEnVigueur` (`src/auth/plafond-mois.ts`), les phrases « à partir du 1er janvier
  2027 » de la FAQ (`src/aide/faq.ts`, puis `plugin:generer`, `vitrine:aide`, `vitrine:cas`, `vitrine:langues`) et de la doc
  (`BORNES.plafondMoisDesLe`, puis `npm run doc:md`).
- 🟡 **Le plafond du mois, les jaunes de sa relecture** (2026-12-30) : mois plein, l'heure et le jour se remplissent encore des
  appels refusés, donc une boucle finit par lire « l'heure » ou « minuit » alors que tout attend le 1er ; le 1er juste après
  minuit, un espace au mois clos plein peut recevoir l'e-mail de l'heure pour celle de 23 h ; `retry-after` du mois dépasse ce
  qu'un `setTimeout` de Node accepte (`sdk/README.md` conseille d'attendre `retryAfter` sans le dire) ; `exposedHeaders` du
  CORS ne liste ni `x-daily-*` ni `x-monthly-*` ; l'exemple « rappels de rendez-vous » (`web/lib/exemples-code.ts`) commente
  `quota_exceeded` comme le seul quota du jour.
- 🟡 **Un Solo qui redescend en Free au milieu du mois, au-dessus de 10 000 appels, attend le 1er** (2026-12-30) : la règle
  du quota de modèles du mois. À revoir si un client la rencontre.
- **L'onglet « Appels » de `/ops`, les jaunes de sa relecture** (2026-12-27, `src/ops/appels.ts`) :
  - l'historique se juge avec l'offre et le réglage d'AUJOURD'HUI : après un changement d'offre, les jours et les heures
    d'avant se lisent contre les plafonds de la nouvelle ;
  - le plafond par minute n'est pas suivi : seuls le jour et l'heure se gardent ;
  - un premier jour partiel compte pour un jour entier dans la moyenne ;
  - un ancien espace sans aucune ligne depuis 35 jours est traité comme un espace neuf ;
  - `lister` cherche par `starts_with`, que la clé primaire ne sert pas : chaque lecture balaie la table du compteur ;
  - l'onglet n'est ni dans `web/e2e/ops-mobile.spec.ts` ni dans `web/e2e/aide/ops-plein.ts` ;
  - aucun test ne tient le câblage `opsAppels` de `src/index.ts` ;
  - le test de la route lit `Date.now()` : il peut rougir une fois autour de minuit de Paris.
- **Les e-mails des plafonds d'appels, ce qui reste** (2026-12-27, `src/emails-produit/appels.ts`) :
  - une heure se juge au plafond qu'elle avait à son DÉBUT : l'heure où un espace passe ses 24 premières heures (500
    puis 100 en cours d'heure) peut refuser des appels sans e-mail ; l'heure pleine suivante l'envoie ;
  - tant qu'un espace reste à son plafond, chaque passage (cinq minutes) redemande une réservation déjà faite : trois
    lectures par espace et par passage, et un journal `email_produit_sans_destinataire` par passage pour un espace sans
    administrateur ;
  - une heure réglée par `/ops` n'envoie aucun e-mail quand elle est atteinte : aucun texte ne dit ce plafond-là.
- **L'e-mail avant l'effacement des conversations, ce qui reste** (2026-12-29, `src/emails-produit/effacement.ts`) :
  - un espace qui ne perd jamais cinq conversations dans la même semaine n'est pas prévenu ;
  - les conversations déjà plus vieilles que la durée du Pro s'effacent sans être comptées (un historique importé) : l'e-mail
    dit « au moins » ;
  - un espace sans administrateur connecté laisse un journal `email_produit_sans_destinataire` par heure, comme les plafonds
    d'appels ;
  - `essai_rappel`, `essai_fini`, leurs voisins des agences, `BandeauEssai.tsx`, `EssaiTermine.tsx` et la fiche « Choisir
    mon offre » (et ses jumelles) disent « rien n'est effacé » au retour en Free : vrai ce jour-là, plus trente jours
    après. À reformuler avec le prochain lot qui touche ces textes.
- **La reprise des e-mails du produit enfile d'un coup tout ce qui attend** (`emails-produit-reprise`, vu le 2026-12-28 sur
  l'annonce) : au-delà de dix envois dans la même seconde, Resend refuse le surplus en 429, et le réessai n'arrive que cinq
  minutes plus tard. Sans conséquence à ce volume ; à espacer avant un envoi à plusieurs dizaines de destinataires.
- **Les nombres des e-mails de plafond s'écrivent à la française dans toutes les langues** (« 1 000 » en anglais et en
  allemand aussi) : le script de l'annonce et le balayage passent des chaînes déjà formatées.
- **`semaineDeParis` (`src/offres/compteurs.ts`) ne sert plus** depuis que le plafond du jour atteint écrit chaque jour
  (son seul appelant était l'e-mail hebdomadaire) : à retirer avec son test de `tests/plafond-jour.test.ts`.
- 🔴 **Ces limites se disent dans la documentation, jamais en vitrine** (Julien, 2026-12-28) : la doc de l'API et la FAQ portent
  les chiffres ; la page MCP, le démarrage de l'API et la fiche « Choisir mon offre » y renvoient sans chiffre. Rien sur la page
  des tarifs, ni sur les cartes de la page Offre : ne pas le rajouter.
- **La section « Offres » de `features.md`** dit encore que le Solo a « les limites de la Free, sauf trois » : ses appels par
  heure et par jour sont la quatrième.
- **Un réglage du plafond du jour par espace** dans `/ops` (une migration) ; d'ici là, l'offre d'un espace s'y change.
  L'écran des limites de `/ops` montre l'heure de la grille, pas le plancher d'un espace de moins de 24 heures.
- **L'onglet « Appels » écrit « de la Free et du Solo »** (`web/components/OpsAppels.tsx`, l'encadré d'avant la date) : une
  tournure à article, à reprendre (« de la formule Free et de la formule Solo ») avec le prochain lot qui touche `web/`.
- **Les e-mails des plafonds en sept langues** et l'entrée portugaise de la FAQ n'ont été relus par aucun locuteur.
- **Une clé de `/v1` chez le client d'une agence** reçoit, au refus, notre formule et notre adresse d'offre, comme tout
  refus d'offre de `/v1` ; `/mcp` et les e-mails sont à sa marque ou muets.

## 🟡 Avant la première révision d'un prix d'abonnement (reste du plan des prix par devise, 2026-12-27)

Plan `docs/superpowers/plans/2026-12-25-prix-par-devise.md`, fin de la tâche 9. Les cinq devises sont en vente ; rien de ceci ne presse tant
qu'aucun prix ne change.

- **Plusieurs prix reconnus par variable, OBLIGATOIRE avant de changer un prix.** Stripe refuse de changer un montant posé : une révision crée
  un nouveau prix, et un abonné garde l'ancien. Chaque `STRIPE_PRIX_*` d'abonnement accepte alors une liste, le premier vendu, les suivants
  reconnus dans `gestion-pro.ts`, `sieges.ts`, les packs de contacts et la ligne de crédit. Sans cela, les abonnés en place ne seraient plus
  reconnus.
- **`npm run prix:cours`** : lire les cours de la BCE et signaler tout prix passé sous son équivalent en euros. Julien décide, rien ne change
  seul. Première relecture utile : avec la grille de Meta du 1er avril 2027. La livre turque est celle qui bouge.
- **À chaque révision** : `npm run vitrine:prix` pour le site, puis la grille des consignes de l'agent IA du site (script dans `docs/prive/outils`).

## 🔴 Au 1er janvier 2027 : la grille de Meta et le taux du dollar du simulateur de coûts

La copie de la vitrine date du 2026-10-01 et le taux du 2026-12-15. Rien ne signale qu'ils ont vieilli. Si Meta publie une
nouvelle grille : la charger dans `/ops`, `npm run vitrine:grille -- <csv> <AAAA-MM-JJ>`, puis reporter à la main le taux
de référence de la BCE et sa date dans `USD_PAR_EUR` (`site/outils/simulateur-couts-whatsapp.js`). À refaire chaque trimestre.

## 🟡 L'e-mail aller-retour : laissé hors du lot (2026-12-27)

Plan `docs/superpowers/plans/2026-12-27-email-aller-retour.md`.

- **Le temps de calcul du Worker sur un gros message n'est pas mesuré** (essai écarté par Julien le 2026-12-28). Relevé : 3 ms pour
  149 Ko, l'offre gratuite de Cloudflare en accorde 10 par message. Si un contact dit qu'une grosse pièce n'arrive pas, lire l'issue
  dans `wrangler tail` (`exceededCpu`) ; la parade serait l'offre payante des Workers. Le verdict SPF et DKIM n'est pas lu non plus.
- **Claude ne répond pas par e-mail** : il lit les e-mails d'une conversation (`get_messages`) et règle la boîte
  (`update_email_account`), mais aucun outil ne fait ce que fait « Répondre par e-mail ». Un outil ajouté touche six
  listes (catalogue, familles, tarifs, doc, vitrine, CSM).
- **L'adresse de réponse ne va qu'à l'adresse du champ `email` de la fiche.** Un espace qui range l'e-mail dans un champ
  à lui n'a pas ses réponses dans l'Inbox ; l'aide le dit. Lire un champ désigné par le bloc le lèverait.
- **Aucune automation « E-mail reçu »**, et l'agent IA comme l'analyse ne lisent pas les e-mails (décision de Julien du
  2026-12-27). Le jour où ils les liront, une union avec `conversation_emails` suffit.
- **L'export de l'historique d'un contact et le certificat d'effacement ne comptent pas les e-mails** : ils partent avec
  la conversation (cascade), sans figurer dans l'export.
- **La réponse de l'équipe part en texte seul**, sans pièce jointe ni mise en forme.
- **Une pièce jointe ne s'affiche pas dans le fil** : elle se télécharge, même une image.
## L'attente des messages : la suite (plan `docs/superpowers/plans/2026-12-27-attente-des-messages.md`)

- Le refus de la limite horaire des appels (`rate_limited`) pourrait nommer `wait_for_messages` à qui relit
  `list_conversations` en boucle : il appartient au comptage des appels.
- Une attente abandonnée par l'IA garde sa place jusqu'à sa fin (vingt-cinq secondes au plus) : l'appel suivant du même
  accès rend alors tout de suite, avec `retry_after_seconds`. À libérer à la fermeture de la requête si cela gêne.
- 🟡 Ce que la relecture a laissé (2026-12-27, aucun rouge) : au-delà de cent messages reçus en quinze secondes, la marge du
  repère se resserre aux cent derniers, et un message visible plus tard que cette marge serait sauté ; « à traiter » ne signale
  pas un fil qui le devient sans nouveau message (l'outil le dit, `list_conversations` le montre) ; l'instantané d'incident
  (`src/ops/incidents.pg.ts`, `http_lent` et `http_par_espace`) comptera ces requêtes de vingt-cinq secondes, donc l'espace d'une
  IA qui attend y sortira en tête, sans qu'aucune alerte en dépende ; plus de trois cents messages de la même microseconde
  feraient rappeler sans fin, ce qu'aucune écriture ne produit ; le plan réel de la lecture avec un `since` de 24 heures sur
  un espace très actif n'a pas été lu en production.

## 🟡 « Votre IA » à la place de « Claude » : ce que la relecture a laissé (2026-12-25, aucun rouge)

Plan `docs/superpowers/plans/2026-12-25-tunnel-numero-tous-assistants.md`, lot 2.

- **La source de consentement d'un envoi au oui dit toujours « déclaré dans Claude par … »** (`src/mise-en-ligne/envois.ts`,
  `corpsIndividuel`) : elle entre dans l'empreinte de la clé d'idempotence, et la réécrire ferait repartir un envoi repris de
  part et d'autre d'un déploiement. À changer seulement avec une parade (une version dans la clé, ou un déploiement fait
  quand aucune mise en ligne acceptée de moins de 24 heures ne porte un envoi). L'import Shopify, sans clé, dit déjà « une
  IA connectée ».
- **« Branchée par Claude Code » s'affiche pour toute IA** (`web/components/ReglageShopify.tsx`) : `origine ===
  'claude_code'` vaut pour tout appel MCP qui n'est pas le CSM (`src/mcp/via.ts`). La page propose aussi de rebrancher
  sur place, personne n'est bloqué.
- **Trois exceptions de `tests/mots-ia.test.ts` sont trop larges** : `ReglageShopify.tsx` et `ShopifyBrancher.tsx` exemptés
  en entier pour une phrase chacun, et l'extrait « Claude Code » de `CarteFormule.tsx`. Une exception par phrase suffit.
- **`web/app/developers/**` et la doc de l'API gardent leurs exceptions** : ces pages nomment chaque produit. Seule
  `web/app/developers/api/sends/page.tsx` dit encore « en le demandant à Claude » pour toute IA.
- **Quelqu'un venu de la console d'une agence lit « demandez à votre IA de le résilier »** s'il rend un numéro fourni sur
  `/brancher?retour=console` : il n'a pas d'IA, il vient de sa console.
- **Les traductions des e-mails et de la console n'ont pas été relues par un natif**, l'arabe et l'indonésien d'abord.

## 🟡 L'aide et le site sur la page du lien : ce que la relecture a laissé (2026-12-25)

Plan `docs/superpowers/plans/2026-12-25-tunnel-numero-tous-assistants.md`, lot 4. Un rouge, corrigé avant de publier.

- **Trois vidéos montrent encore l'ancien début**, où Claude pose les questions : `site/films/claude-numero`,
  `aide-numero-fourni-par-messaging-me` et `aide-garder-mon-application-whatsapp-business`. Les fiches le disent (« Dans la
  vidéo, Claude pose encore ces questions lui-même ») : cette phrase part avec les nouvelles vidéos.
- **« par le lien de Claude »** reste dans la FAQ (`src/aide/faq.ts`) et le README du plugin. La FAQ se recopie dans une
  skill : la changer demande une version du plugin. À prendre avec la prochaine.
- **Un client de ChatGPT ou de Codex lit « demandez à ChatGPT de le résilier »** quand il rend un numéro fourni par le lien
  (`web/components/ParcoursNumero.tsx`) : `manage_number_subscription` n'est pas dans son catalogue (`src/mcp/vente.ts`).
  Lui dire la console.
- **Aucune étape propre à Muse ou à Hermes** : à écrire après un essai réel dans chacun.
- **OpenClaw et Manus sont nommés sur leur seule documentation** (`/buildwithyourai/`, section « Votre IA travaille seule ? ») :
  un essai réel qui échoue retire le nom de la page (règle du 2026-11-18, un moteur nommé qui ne marche pas sort).
- **Les annuaires propres aux agents** (« nous trouver ») : le catalogue de Hermes (`hermes mcp install`), ClawHub pour OpenClaw,
  les connecteurs de Manus. À proposer à Julien.
- **Les liens « Démarrer avec Claude Code » des pages de cas** (`scripts/vitrine/cas-textes.ts`) visent `/buildwithyourai/#demarrer`,
  qui s'ouvre désormais sur la voie « Votre IA » : donner son ancre à la voie Claude Code, et les y mener.
- **À décider avec Julien : une IA branchée se crée seule une clé d'API** (`create_api_key`, sans clic, ouverte à la Free), et une
  clé envoie un modèle sans le clic d'un administrateur (`POST /v1/sends`). La page le dit (« Une clé d'API, elle, envoie sans ce
  clic »). Avec des agents qui travaillent seuls, faut-il un clic pour créer la clé ? Conversation « Agents IA : numéro, outils et limites ».

## 🟡 Le quota de `/mcp` et la porte OAuth : ce que la relecture a laissé (2026-12-25, aucun rouge)

Plan `docs/superpowers/plans/2026-12-25-tunnel-numero-tous-assistants.md`, « Le quota, à part » et « La porte d'entrée, à part ».

- **Le débit HTTP d'un espace sur `/mcp` peut quadrupler** (N appels plus 3N messages de protocole), et `tools/list` rend
  la liste entière : à regarder dans `/ops/usage` (`mcp.protocole`) après le déploiement. La plateforme borne le total.
- **Le facteur 3 est tout juste** : une IA qui envoie un quatrième message de protocole par action (`ping`,
  `resources/list`) touche le plafond du protocole avant celui des appels. Le commentaire « jamais celui du protocole »
  (`src/auth/plafond-espace.ts`) n'est vrai qu'à trois messages au plus.
- **La doc publique** dit « chaque réponse comptée porte, en en-têtes, le compteur le plus proche de son plafond » : faux
  d'un message de protocole, compté sans en-tête. Le plafond du protocole n'est dit nulle part au public.
- **`/ops/plafond-api` ne montre pas le plafond du protocole** : relever `minute` le relève aussi, fois trois, sans le dire.
- **Aucun test d'intégration ne joue les trois clés sur un vrai Postgres** : l'ordre des verrous n'est tenu que par le
  test de tri des clés (`tests/plafond-global.test.ts`).
- **La trace d'une demande ratée revérifie le jeton avant de consulter sa borne** (`tracerDemandeRatee`) : sous une
  rafale, deux vérifications par requête au lieu d'une, même quand la trace sera tue.
- **`raison: 'plafond'` s'écrit aussi quand le compteur de débit est en panne** : une panne de base se lit comme des
  inscriptions plafonnées. Et **un nom écarté s'écrit `null`**, comme un nom absent : un client refusé qui se déclare
  d'un nom réservé ne se distingue pas d'un client sans nom.
- **Les traces partent au niveau `warn`**, jusqu'à 61 lignes par minute, par sorte et par copie sous une frappe
  continue : vérifier qu'aucune alerte de l'hébergeur ne lit ce niveau.
- Vu en passant : **`/ops/usage` tait `scenarios.write` et `scenarios.read`**, absents de `OPERATIONS`
  (`src/api/usage-guard.compteur.ts`).

## La liste des outils d'une IA branchée : à décider avec Julien (2026-12-25, rien de construit)

Plan `docs/superpowers/plans/2026-12-25-tunnel-numero-tous-assistants.md`, « La porte d'entrée, à part ». Une connexion OAuth
reçoit toute la liste d'un coup, et les deux outils par où une mise en service commence (`get_setup_state`,
`start_whatsapp_connection`) n'y sont pas en tête : la mesure est au journal du 2026-12-25. Deux façons, aucune choisie :

- **Remettre le démarrage en tête de la liste** : un ordre à changer dans le catalogue, sans effet sur les connexions en
  place. Le poids de la liste ne bouge pas, et rien ne prouve qu'une IA lise la liste dans l'ordre.
- **Une seconde adresse à liste courte**, pour la mise en service seule : la liste s'allège vraiment. En échange, une
  adresse de plus à documenter, à déclarer dans les annuaires et à garder alignée sur la première.

L'essai réel 444 tranche (une IA qui n'est pas Claude, de la connexion au numéro relié) : si elle trouve le lien sans aide,
ne rien construire.

## 🟡 « Fini chez Meta » : ce que la relecture a laissé (2026-12-27, aucun rouge)

Plan `docs/superpowers/plans/2026-12-25-tunnel-numero-tous-assistants.md`, code `src/account/fini-chez-meta.ts`. À reprendre avec
le prochain lot qui touche la connexion du numéro.

- **Qui « attend » ?** Une fenêtre que Meta a dite annulée ou en erreur attend encore une heure : elle fait deux avec le vrai
  client (personne n'est marqué), ou prend la marque d'un autre. L'exclure se décide avec Julien, sur une mesure : le journal
  serveur compte les annonces non attribuées (`fini_chez_meta_non_attribue`, champ `attendent`). ⚠️ L'annonce peut arriver
  quelques secondes après une croix sur le dernier écran de Meta : exclure trop tôt priverait justement ce client-là.
- **Un espace déjà relié qui relie un compte neuf** n'attend pas : son annonce peut marquer un autre espace, seul à attendre,
  qui reçoit alors à tort l'e-mail « tout est fait chez Meta », son seul e-mail d'aide.
- **Un refus de Meta venu après la marque** (#3441072) ne l'éteint pas : la page montre les deux consignes, l'e-mail prend le
  texte « tout est fait », et l'IA y revient quand le refus sort de son heure de lecture.
- **L'encadré ne vient qu'après la première question** pour qui revient dans un navigateur neuf : hors Free, « Qui paie vos
  messages à Meta ? » (`QuiRegleMeta`) ; sur la page du lien avec la ligne de crédit, « le mien ou le vôtre ».
- **Aucun essai de deux annonces simultanées** : deux `marquer()` par `Promise.all` dans
  `tests/integration/fini-chez-meta.integration.test.ts`, que seule la CI joue sur un vrai Postgres.
- **La retenue par compte (25 heures)** tait une seconde annonce du même compte après une connexion que notre serveur a refusée.
- **L'encadré réapparaît un instant** à la fermeture de la fenêtre, sur son ancienne lecture (`useFiniChezMeta`), et relit l'état
  toutes les trente secondes, onglet caché compris.
- **Deux formules pour la même chose** : l'encadré « Reprendre la connexion » et la suite `fenetreSansRetour` disent « Meta ne
  redemande que la confirmation », les textes neufs « Meta reprend en général ce que vous avez déjà rempli ». À aligner sur ce
  que l'essai réel montre.
- **Aucun essai d'écran** de l'encadré dans la console ni dans la ligne de crédit (les deux essais portent sur la page du lien),
  aucun espace d'agence dans le test d'intégration, et les sept traductions sans relecture par quelqu'un dont c'est la langue.
- **Relier sans que la personne revienne** : hors du lot, demande d'abord une mesure chez Meta (le plan).
- **L'aide ne le dit pas** : la fiche « Connecter mon numéro WhatsApp » (`docs/aide/fiches/connecter-mon-numero-whatsapp.md`), donc
  le bot d'aide, ne parle ni de l'encadré « Tout est fait du côté de Meta » ni de son e-mail. À écrire après l'essai réel, qui dira
  ce que Meta redemande vraiment. Fiche publique : `npm run vitrine:aide`, ses versions traduites et `aide:charger` dans le même geste.

## 🟡 La skill du plugin sans les questions du numéro : ce que la relecture a laissé (2026-12-25, aucun rouge)

Plan `docs/superpowers/plans/2026-12-25-tunnel-numero-tous-assistants.md`, lot 3.

- **Dans Codex, la skill dit d'appeler `subscribe_pro` et `take_credit_line`**, absents du catalogue sans vente d'un
  client d'OpenAI. État d'avant le lot, que la section réécrite garde : à traiter à part (une phrase « si l'outil
  n'est pas dans ta liste, la formule et la ligne de crédit se prennent dans la console »).
- **Les gardes neuves lisent les questions du numéro au mot près** (`tests/plugin.test.ts`) : une question reformulée
  dans une skill passerait.
- **Aucun essai réel** dans Claude Code ni dans Codex au moment du push : que Claude donne le lien sans poser de question
  se vérifie à l'essai (`docs/prive/ESSAIS-REELS.md`).

## 🟡 L'agent IA lit six fiches : ce que la relecture a laissé (2026-12-25, aucun rouge)

- **L'index HNSW d'`agent_knowledge` ne sert aucune requête** (migration 0110) : le rappel par le sens trie toutes les fiches de l'agent, avant ce lot comme
  après (30 ms sur la plus grosse base, plan lu en production). Il coûte à chaque vectorisation : `drop index concurrently`, hors transaction.
- **Sans vectorisation, l'agent de l'espace d'aide reçoit jusqu'à douze fiches** (six des siennes, six de l'aide : `src/aide/pour-l-agent.ts`), que seule la
  borne d'octets retient. Les couper à six ferait taire l'une des deux familles.
- **Des formules titrées d'un seul mot restent sur trois pages que l'agent du site connaît** (`/demarrer/`, `/solutions/saas-et-app-builders/` et
  `/solutions/shopify/`, huit fiches) : la carte « Pro » de Shopify sort encore cinquième sur une question qui porte sur Business, sans effet vu
  à ce jour. Même remède que sur `/tarifs/` (« Formule » masqué dans le titre), puis il relit ces pages.
- **L'agent du site a dit « 10 outils d'intégration » pour les 10 adresses de webhook de la formule Business** (2026-12-30, un seul essai) : le reste de
  la réponse était juste. À rejouer trois fois avant de toucher à la page.
- **L'aide ne dit pas qu'un titre de section doit se comprendre seul** (`docs/aide/fiches/agent-ia-base-de-connaissance.md`, étapes 1 et 3) : un
  client dont les cartes de prix s'appellent « Basic » et « Pro » aura des réponses à côté, sans savoir pourquoi.

## 🟡 Le lien de connexion sans mode : ce que la relecture a laissé (2026-12-25, aucun rouge)

Plan `docs/superpowers/plans/2026-12-25-tunnel-numero-tous-assistants.md`, lot 1. La page pose les questions, le serveur ne
signe un mode que pour une reprise que l'état prouve.

- **Après « Garder mon application », l'attente redit le refus de Meta (3441072) tant que rien n'est relié**, jusqu'à une
  heure. La page journalise l'ouverture d'une fenêtre en coexistence (`fenetre_ouverte`) : s'en servir pour taire le refus
  une fois suivi. Une fenêtre revenue sans réponse APRÈS le refus est déjà traitée (`refusDuNumeroEnDernier`).
- **Un numéro fourni attribué, destiné à l'API, que Meta refuse en 3441072** (il a été mis dans l'application entre-temps) :
  la suite annonce « Garder mon application », que la carte du numéro fourni n'affiche pas (`garder` absent quand
  `choix === 'fourni'`, `web/components/ParcoursNumero.tsx`), et le lien neuf est signé `fourni`. Restent « En obtenir un
  autre », « Abandonner » ou le Support.
- **Un numéro fourni ancien sans destination retenue** n'a plus la question que l'IA posait (« est-il dans votre
  application ? ») : la page le rouvre sur la voie que le navigateur a gardée, et la suite renvoie au Support si Meta le
  refuse. À rouvrir seulement si le cas se présente.
- **« Par la fenêtre de Meta » n'attend pas que sa destination soit retenue** (`choisirFourni`, un échec avalé). Sans
  conséquence tant que la mémoire du navigateur décidait ; depuis que la destination du serveur l'emporte au retour de
  Stripe, une destination `application` d'un essai abandonné plus un appel raté font basculer la page sur la carte
  « dans l'application ». Vaut pour la console comme pour le lien.
- **Un lien sans mode vérifié par une copie d'API d'avant** (pendant le remplacement des copies, ou après un retour arrière
  de l'API) est refusé en 401, et la page reste sur « lien expiré » jusqu'au rechargement : `refuse` ne se relève pas.
  Un retour arrière de l'API tue donc les liens donnés dans l'heure qui précède.
- **Le nom de l'IA et les noms réservés se comparent sur les seules lettres `a-z`** (`web/lib/partage/nom-ia.ts`,
  `src/oauth/fiche-client.ts`) : une lettre d'une autre écriture (un М cyrillique, une lettre pleine chasse) passe. Portée
  faible : il faut que l'admin de l'espace ait autorisé ce client.
- **Les essais d'écran neufs (`web/e2e/brancher-questions.spec.ts`) n'ont été vus que verts** : leurs mutations n'ont pas
  été jouées, faute de mémoire sur le poste. Les unitaires (`web/lib/lien-numero.test.ts`) l'ont été.

## 🟡 La filière application et le jeton du contact : ce qui reste (2026-12-24, aucun rouge)

- **Monter à Baileys 7** : il range et joint le jeton lui-même, et donne l'état de la restriction. À faire à part : la montée
  touche les clés, l'historique et les identifiants masqués. `src/application/transport/jetons.ts` disparaît alors.
- Un message redemandé par le téléphone du contact repart sans jeton (`sendMessagesAgain`) : refusé pendant une restriction.
- Les jetons périmés ne sont jamais purgés, ni ceux d'un contact effacé (vrai aussi des correspondances d'identifiants).
- L'alerte Telegram d'une réponse refusée n'a pas de plafond : une par refus.

## 🟡 Les e-mails dans la langue de chacun : ce que la relecture a laissé (2026-12-25, aucun rouge)

- La demande de support transmise à une agence garde deux mots en français (« Espace », « De ») : son adresse n'est pas une personne
  du produit, donc aucune langue connue (`sendSupport`, `src/index.ts`).
- `/ops` montre comme français un texte d'e-mail réécrit en espagnol, portugais, allemand, italien ou turc (`src/emails-produit/store.pg.ts`) ;
  l'envoi, lui, lit la bonne langue.
- Inscrit en anglais par choix, un Allemand qui ouvre le lien de confirmation dans un AUTRE navigateur lit la page en allemand ; ses e-mails
  restent en anglais.
- Les textes en indonésien et en arabe de ces deux e-mails (`AVIS_WOO`, `TEST_BOITE`) n'ont été relus par personne dont c'est la langue.
- `web/lib/doc-md.test.ts` range ses pages dans une liste commune (`enMd`) : rejoué par `--retry` après un délai dépassé, il compte une page en
  trop. Les ranger par nom.

## 🟡 L'aide WhatsApp n'écrit plus en premier : ce qui reste à retirer (2026-12-24)

- **À partir du 2027-01-24, quand les derniers numéros laissés sont effacés** : la table `aides_connexion` (migration de retrait, APRÈS le
  code), sa purge (`effacerNumeros`), `suivi` et le tag des fiches à qui l'aide avait écrit (`src/application/aide-connexion.ts`). Garder
  l'origine `aide_connexion` au CHECK tant que la file en porte.

## Le plafond de 200 par heure des autres déclencheurs (suite du 2026-12-30)

Un webhook entrant n'y est plus soumis (ses appels comptent dans ceux de la formule). Restent :
- **Une ligne HubSpot** (`servirLigneHubspot`, `src/hubspot/circuit.ts`) garde ce plafond et son silence : au-delà, `plafond` n'est écrit
  que dans notre journal. Le dire au journal des erreurs de la console, comme les automations depuis ce lot.
- **Pro et Business** : aucun e-mail quand leurs appels par heure sont atteints (le balayage ne suit que la Free et le Solo). L'outil du
  client reçoit le refus ; la console ne le montre pas.
- **Après la relecture d'OpenAI** : dire les webhooks entrants dans la ligne des plafonds que rendent les outils (`lignePlafondDuJour`,
  `src/offres/refus.ts`) et dans la description de `create_incoming_webhook` (l'appel compte, et le 429).

## Les agences : ce qui reste après la console à leur nom (2026-12-24)

- **L'alerte de passage à l'équipe** ne part pas chez le client d'une agence : les e-mails du produit l'excluent tous. La lui
  envoyer au nom de l'agence (`Signature`), les e-mails de vente restant exclus.
- **« Recharger » dans `/ops` > Crédits** : un bouton pour ajouter du Crédit IA à une agence sans passer par une commande.
- **Claude, le CSM et le bot d'aide** citent encore notre nom chez un marchand (lot 4), comme la page `/brancher` et la recette
  Shopify du plugin. Les webhooks posés chez Calendly gardent l'adresse de notre API.
- **WooCommerce, une boutique branchée avant que son adresse change** : la relecture pose deux webhooks neufs et laisse les deux
  anciens ; le nom de la clé à révoquer se recalcule avec le nom du jour. Garder l'adresse et le nom du branchement.
- **Un ancien lien vers notre console** montre notre marque au client d'une agence jusqu'à la lecture de son offre.

## L'import de l'historique WhatsApp : la suite (spec `docs/superpowers/specs/2026-12-22-import-historique-whatsapp-design.md`)

Ouvert à toutes les offres, sur le « Oui » du client, et éprouvé sur de vrais numéros (relevé à l'essai 405). Restent :

- **Le retour en Free** : l'effacement des fiches reprises et muettes (décidé le 2026-12-22) n'est pas construit. Depuis que la Free
  importe, une fin d'essai laisse un espace au-dessus de sa limite, comme n'importe quel espace plein. Julien tranche.
- **À mesurer sur un prochain import, avant que le tampon parte** : `progress` vaut-il pour l'ensemble ou par phase (un morceau arrivé après la fin est jeté) ; la forme d'un
  fil sans numéro ; `threads[].id` face à `context.wa_id` (Brésil, Mexique).

🟡 Le reste : l'export de l'historique d'un contact n'a pas ses messages repris ; un fil actif depuis la connexion mais dont
l'historique dépasse la conservation est écarté ; le dédoublonnage sur `meta_message_id` ne filtre pas l'espace ; le bail n'a pas de
jeton de garde ; l'Inbox relit les 200 messages repris à chaque tour tant que le fil n'a aucun message neuf ; le passage à plusieurs
lots (plus de 500 fils) n'est pas exercé par un test.

## 🟡 La cloche de l'Inbox : ce que la relecture a laissé (2026-12-25, aucun rouge)

- **Une escalade à laquelle on répond depuis le téléphone reste dans « À traiter »**, et la cloche se tait sur la question suivante de ce
  client. `recordOutboundByWaId` n'efface pas `escaladee_le` pour un envoi `humain`, comme le fait l'envoi de la console, et `setControlOwner`
  saute l'écriture quand le fil est déjà à l'équipe (`src/inbox/store.pg.ts`). Défaut d'« À traiter » plus ancien que la cloche, lu dans le
  code, pas reproduit.
- **Les réponses à une campagne** entrent dans « À traiter » les unes après les autres : la cloche peut sonner toutes les dix secondes tant
  qu'elles arrivent. Espacer le son, garder les notifications.
- Deux conversations entrées entre deux relevés : un seul son, et seule la dernière est nommée.
- « (2) Inbox » reste sur l'onglet d'une page sans `AppShell` (la documentation des développeurs), jusqu'à la page suivante de la console.

## 🟡 Le Live Chat : ce que les relectures ont laissé (2026-12-24, aucun rouge)

- **À la mise en vente, l'ouverture à tous suit la règle de Julien** : `chatDuSite` n'est vrai que pour un espace qui a un numéro WhatsApp, ou que
  nous avons nommé dans `CHAT_SITE_ESPACES`. Sans l'un ni l'autre, rien du Live Chat ne se montre.
- **Le plafond horaire d'un widget atteint** : le panneau montre encore la première question de son scénario, qui ne part plus. La
  réponse touchée arrive seule à qui répond, sans la question dans le fil (`traiterEntrantDuSite`).
- **Un worker en retard de plus de dix minutes** : la porte croit effacée une fiche qui n'est pas encore née (`NAISSANCE_MS`), et le
  visiteur repart d'une conversation neuve.
- **Un appel API dont la clé vit dans un autre champ** qu'`external_id` ou `email` part sans elle pour un visiteur, comme sur WhatsApp
  (`designeLaPersonne`).
- **Un jeton venu d'un autre onglet** : un message déjà en route peut arriver deux fois.
- **Les 500 Mo de fichiers d'un espace pleins** (quatre visiteurs suffisent, dix fichiers de 16 Mo chacun) : l'envoi de fichiers y
  reste fermé jusqu'à sept jours, et personne dans l'équipe ne l'apprend (`CHAT_SITE_FICHIERS_MO`).
- **L'avertissement du widget ne voit pas un template dont un bouton ouvre un formulaire** (`web/components/WidgetFormulaire.tsx`) : il
  ne regarde que les blocs Formulaire.
- **Le vingt et unième chat ouvert du jour n'a pas son euro**, et rien ne le lui rend de lui-même : il l'aura au prochain enregistrement de
  son widget (`CREDIT_OFFERT_CHAT_PAR_JOUR`).
- **La duplication d'un espace** (`/ops`) ne retrouve pas un formulaire ajouté à WhatsApp quand c'est un bouton de modèle qui le nomme, par son
  identifiant chez Meta (`src/ops/duplication/dependances.pg.ts`).
- **« Rafraîchir » cliqué pendant un « Ajouter à WhatsApp »** : si l'import écrit sa ligne dans les millisecondes qui suivent la pose de
  l'identifiant, le même formulaire apparaît deux fois. À retirer au passage suivant : une ligne sans `ref` dont l'`id` est le `meta_id` d'une autre.
- **Au lot 6, pour les formulaires et l'essai** : Claude ne voit pas qu'un formulaire n'est que dans le Live Chat et n'a pas d'outil pour l'ajouter
  à WhatsApp ; la doc de l'API dit encore l'identifiant d'un formulaire « chez Meta, des chiffres » ; `subscribe_pro` et le plugin disent
  l'essai et le crédit liés au seul numéro.
- **Au lot 6, dans l'aide et sur la vitrine** : ce que l'équipe voit du visiteur (en ligne, parti, sa page), le point et le début du message sur
  la bulle, l'heure de reprise dans le panneau. La cloche de l'Inbox, elle, sert à tous les canaux et n'attend pas la mise en vente.
- **Au lot 6, dans l'aide, sur la vitrine et chez Claude** : le troisième choix d'un widget, le bouton WhatsApp du chat et la conversation qui
  continue au téléphone. Les outils de Claude ne lisent ni n'écrivent encore ce réglage.
- **Au lot 6, avant le premier client : un scénario qui se réveille à l'instant où le visiteur passe sur WhatsApp s'arrête là.** Le balayage l'a
  réclamé à l'adresse du site, que plus personne n'occupe : `mayAct` refuse, et `WorkflowExecutor.reprendre` clôt un parcours qui vit
  désormais au numéro. Pour l'adresse d'un visiteur seulement, le relire et sortir sans rien écrire si elle a changé : son bail le rend dû un
  quart d'heure plus tard.
- **Au lot 6, avant le premier client : un message du site traité à ce même instant fait renaître le visiteur** (`traiterEntrantDuSite` lit
  `suivie` une fois, bien avant d'écrire). Ses messages suivants restent alors sans réponse, et le bouton ne lui donne plus de code. Relire
  `suivie` juste avant d'écrire.
- **Le passage sur WhatsApp, cinq cas rares** : le tour d'un agent, en vol sur le site, qui passe la main ou échoue ferme la session où le numéro
  attend sa réponse (`creerEscaladeVersHumain`, `cloreEtSortir`) ; un message que Meta redélivre bien plus tard reprend le fil à son agent, même
  parcours fini (`relierLesSuites`) ; une panne de la base juste après la réunion fait prendre « Je continue ici… » pour la réponse à la question
  (`PgSuites.relier`) ; deux messages arrivés ensemble peuvent la faire poser deux fois ; un fichier déposé à cet instant échappe à
  l'effacement de la personne, sept jours au plus.
- **La réunion parcourt trois tables sans index sur l'adresse** (`workflow_node_events`, `workflow_runs`, `echecs_messages`) : quelques dizaines
  de millisecondes en production le 2026-12-25, pour un geste rare. À remesurer si elles grossissent.
- **Prévenir une équipe dont la console est fermée** autrement que par l'e-mail d'aujourd'hui (dix par jour) : écarté du lot 4.
- **Au lot 6, avec l'API et Claude** : l'analyse d'une conversation et le clic sur un lien suivi partent vers l'application du client
  sans dire « site » ; un scénario ou un segment qui porte le critère « visiteur du site » ne se relit pas par Claude, et la raison
  donnée trompe ; `list_blocked_contacts` n'y montre ni nom ni numéro ; l'identifiant du visiteur manque à l'export des contacts.

## 🟡 Les pages de proposition créées depuis `/ops` : ce qui reste (2026-12-22, aucun rouge)

Plan `docs/superpowers/plans/2026-12-22-pages-devis.md`.

- **L'essai réel qui clôt** : la page d'essai décrite à la fin du plan, du formulaire au PDF.
- **Les pages faites à la main y migrent**, quand Julien le décide : leur dossier, leur entrée dans `DOSSIERS_CHIFFRES` et
  leur réécriture dans `site/vercel.json` quittent ce dépôt.
- **Les réglages d'un client se perdent s'il recharge l'onglet** sans devis généré : les garder dans son navigateur est un
  choix de Julien.
- **Le titre de l'onglet garde le nom de l'entreprise** une fois la page refermée (accès expiré).
- **« Mise en place » est coupé dans la frise** quand elle ne dure qu'un mois.
- **`reglages.format` n'est jamais comparé** par une page restée ouverte : à faire avant de changer la forme des réglages.

Ce que les relectures du devis et des fichiers ont laissé :

- **Un devis resté « en cours de mise à jour »** (prix changé pendant une génération, réponse perdue, devis accepté juste avant
  l'écriture) attend qu'on clique : rien ne le reprend tout seul.
- **Un devis mort dont le remplaçant échoue** s'affiche encore comme valable ; le PDF d'un devis refusé, expiré ou archivé reste
  servi ; un devis en attente retouché à la main dans Pennylane garde l'ancien montant à l'écran.
- **Un devis mort sans remplaçant** quitte la liste des anciens devis dans `/ops` (`BlocDevis.tsx`).
- **Une création perdue, puis un SIREN corrigé** : deux devis en attente, l'ancien au nom de l'ancien client.
- **Changer seulement le site web réécrit le devis** (date, échéance, retouches faites à la main), sans prévenir.
- **« Pennylane n'a pas répondu, réessayez »** couvre aussi un jeton révoqué (401) et un refus définitif (422), où réessayer ne
  sert à rien ; et tout 404 vaut « supprimé ».
- **Un client en double dans Pennylane** : reconnu par SIREN seulement, et deux premiers devis simultanés en créent deux. Une
  entreprise fermée n'est pas signalée, et `/ops` ne montre pas le nom officiel retenu.
- **Deux durcissements**, notés dans `docs/prive/` (le dépôt est public).
- **Une seule des deux variables posée** ne se signale pas au démarrage ; trente PDF demandés d'affilée dépassent le débit de
  Pennylane ; un texte d'accompagnement au-delà de 20 000 caractères est coupé.
- **Une recherche de logo lente** (25 s) peut remplacer celui qu'un collègue vient de déposer, et range son résultat même si
  l'on a quitté la page. Certains sites refusent toute lecture : le logo se dépose alors à la main.
- **Un document renommé par un collègue**, reçu en remplaçant son fichier, se réécrit à l'ancien titre ; quitter un champ
  modifié désactive les boutons, donc un clic direct se perd ; un PDF de 10 Mo dépasse 60 s sous 1,4 Mbit/s.
- **Ouvrir une page pendant l'envoi de plusieurs PDF** n'en montre plus l'avancée.

## 🟡 Le CSM entoure chaque geste laissé à la personne : ce que la relecture a laissé (2026-12-24, aucun rouge)

- **Un tableau dont le scénario ne se charge plus n'a pas de bouton « Supprimer »** (`web/app/dashboard/tableaux/page.tsx`,
  antérieur au lot) : le CSM y envoie la personne, et rien n'y est entouré.
- **Trois suppressions partent dès le clic, sans confirmation** (un tableau, un brouillon de publicité, une fiche de
  connaissance, antérieur au lot) : le CSM le dit désormais ; à voir s'il faut une confirmation, comme ailleurs.

## 🟡 La parité des deux CSM, lot 9 : ce qui reste (2026-12-22, aucun rouge)

- **Une FAQ de plus de cinquante questions demande un accord par tranche de cinquante** (`import_meta_agent_faq`, la borne
  d'un appel) : à grouper si un client importe une grande FAQ par le CSM.

## 🟡 La parité des deux CSM, lot 10 : ce qui reste (2026-12-23, aucun rouge)

- **L'accord du panneau nomme une automation en français, quelle que soit la langue de la console** (`NOMS_ACTUELS`,
  `src/csm/console/executeur.ts`) : l'exécuteur ne connaît pas la langue de la séance.
- **Champs importés et Inbox de HubSpot réglés par le CSM alors que leur bloc ne s'affiche pas** (le choix des fonctions pas
  encore validé, ou ni workflows ni automations allumés) : l'écran s'ouvre, rien n'y est entouré.

## 🟡 La parité des deux CSM, lot 11 : ce qui reste (2026-12-23, aucun rouge)

- **Trois repères de la chaîne peuvent manquer** (`src/csm/console/cibles.ts`) : un lien qu'aucune publication ne porte n'a pas
  de ligne à entourer ; un lien créé ou une activation demandée alors que l'état de la chaîne ne s'y prête pas n'ouvre que
  l'écran. Le panneau dit alors qu'il ne trouve pas l'élément.
- **Un premier import d'un serveur MCP demande un accord alors qu'il ne peut rien retirer** (`import_mcp_tools`) : la console
  ne confirme que si un agent perd un outil. Les arguments ne le disent pas, il faudrait lire l'aperçu.

## 🟡 La console au téléphone : ce que la relecture a laissé (2026-12-23, aucun rouge)

- **Un brouillon non envoyé est perdu** en revenant à la liste (comme sur ordinateur en changeant de conversation, mais le geste
  est plus fréquent au téléphone), et une erreur d'envoi arrivée après le retour ne se voit pas.
- Les bandeaux « observation » et « abonnement du numéro » restent cachés sous une conversation ouverte ; seul « session
  expirée » passe devant.
- Tablette ouverte couchée puis redressée sur une conversation : aucune entrée d'historique, donc le retour matériel quitte
  l'Inbox (la flèche marche). Page rechargée sur une conversation : un retour sans effet visible.

## 🟡 La barre du haut de la console (2026-12-23, aucun rouge)

- **Les captures du centre d'aide montrent encore l'ancienne barre** (« Me faire accompagner » et « Comment faire » séparés),
  sauf celle de « Se faire accompagner dans la console ». Aucun geste décrit n'en dépend : à refaire en une fois par
  `npm run aide:captures`, avec le prochain lot qui touche ces écrans.
- **En allemand, à 360 px, Performance Lab > Messages & contacts déborde de 28 px** (la carte « Kontakte », ses deux chiffres
  ne passent pas à la ligne). Déjà vrai avant ce lot, mesuré en production.

## 🟡 La parité des deux CSM, lot 12 : ce qui reste (2026-12-23, aucun rouge)

- **Un Solo résilié sur la page de Stripe ne passe pas en Pro d'ici** (`fin_datee`, `src/stripe/pro.ts`) : cette page écrit
  `cancel_at` seul, et la documentation de Stripe ne dit ni que `cancel_at_period_end=false` l'efface, ni que `cancel_at` se
  retire dans une modification en attente de paiement. Refusé sans rien prélever, le refus dit où la retirer. À reprendre au
  premier abonnement réel résilié de cette façon (aucun Solo payant au 2026-12-23).
- **L'écran Modèles échoue entier si la lecture de la marque échoue** (`src/http/templates.ts`) : voulu, une marque tue ferait
  envoyer le PDF d'exemple ; à revoir si cette lecture tombe un jour seule.
- **Le bouton « Ouvrir la page de Stripe » d'une séance laissée ouverte reste cliquable après l'expiration**, jusqu'à la
  prochaine lecture de la séance : la page de Stripe dit alors qu'elle a expiré.

## 🟡 Automation HubSpot, Marketing et PDF du bloc : ce que la relecture a laissé (2026-12-22, aucun rouge)

- **Un refus d'une ligne HubSpot ne se voit nulle part** pour le client (l'issue n'est que journalisée) : l'inscrire au
  Journal des erreurs, comme un refus de bloc. C'est ce silence qui a caché l'essai 403.
- **Un template « PDF de la fiche du contact » est refusé en premier bloc d'une automation** (`unsendable_target`), alors que
  le même bloc en cours de parcours l'envoie : lire la fiche sur ce chemin aussi.
- **`POST /v1/templates` ne prend pas `document_from_field`** (2026-12-25) : l'écran Modèles, Claude et le CSM choisissent le
  champ de la fiche qui porte le PDF, pas l'API publique.
- **Le PDF de la fiche, ce que la relecture a laissé** (2026-12-25, aucun rouge) : le webhook entrant n'efface pas un champ de
  document quand sa valeur manque (d'où le PDF absent du niveau « Branchée » de la relance de devis ; HubSpot, lui, le vide) ;
  un refus d'automation se rejoue chaque minute pendant une heure, et relit donc le PDF à chaque fois ; le PDF se prépare avant
  le contrôle des variables ; un fichier de la médiathèque cité par une fiche se supprime sans avertissement ; un fichier trop
  lourd est lu en entier avant d'être refusé ; une valeur de champ tient en 1 000 caractères, moins qu'une longue adresse signée.
- **Un PDF de bloc non préparé dans une campagne** échoue avec la raison d'un document recopié (« gardé 30 jours »,
  `DocumentDuDestinataireAbsent`) : une raison à lui.

## 🟡 Le numéro revenu sous un nouvel identifiant Meta : ce que la relecture a laissé (2026-12-22, aucun rouge)

- **Les caches de l'ancien identifiant** (`numeroDeLEspace` et `wabaDeLEspace` 60 s, `wabaCache` 5 min) : un envoi ou une
  lecture de modèles peut échouer juste après la reconnexion. Le commentaire de `numero-espace.ts` est à corriger avec.
- **`ACCOUNT_RECONNECTED` traité avant le rattachement** lève la coupure, et le remplacement est alors refusé.
- **Un webhook de l'ancien identifiant arrivé après** échappe à la purge d'un contact, la rétention seule l'efface.

## 🟡 Le script de Facebook bloqué sur ordinateur : ouvrir le secours, ou le retirer (2026-12-23)

Plan `docs/superpowers/plans/2026-12-23-script-facebook-bloque.md`. La redirection est écrite, sous `?essai=redirection`.
L'essai réel tranche : numéro relié, la marque tombe et le texte de `plusieurs_comptes` (« depuis un ordinateur ») se relit ;
fini sur le WhatsApp Manager de Meta, `secoursParRedirection` se retire.

Déjà là avant ce lot : le bouton se libère avant que `fenetre_non_ouverte` soit écrite (`web/lib/connexion-numero.ts`). Un second
clic très rapide peut donc se lire « restée sans issue » et alerter à tort.

## 🟡 Reprendre la connexion sur un téléphone : ce que la relecture a laissé (2026-12-29, aucun rouge)

- **Un état échu mène à notre domaine**, même parti du domaine d'une agence (`embeddedSignupRetour`) : son client y voit notre
  logo, une heure après son départ. Lire `o` d'un état bien signé mais échu, pour la seule adresse de retour.
- **« Reprendre » deux fois depuis la page du retour alerte à tort** : ce bouton est un simple lien, sans autorité pour signaler
  `page_retrouvee`. La seconde ouverture écrit donc `numero.fenetre_sans_issue`, et le départ attend l'envoi Telegram.
- **Une coexistence coupée, refaite dans l'autre page**, laisse l'encadré sur la page d'origine jusqu'au rechargement
  (`/connecter-whatsapp` ne relit plus le compte dès qu'un numéro y est). `/brancher` n'est pas touchée.
- **Un numéro fourni mis dans l'application** (`fourni_application`) garde, au retour de Meta, son bouton en bas et son libellé du
  départ : seule l'issue `coexistence` passe en tête (`reprendreEnTete`, `ParcoursNumero`).
- **La page rechargée après le retour** reprend l'ordre du premier départ et repose la question des conversations récentes : l'issue n'est
  plus dans l'adresse.
- **La console au téléphone garde son ordre au retour** : les étapes, puis le bouton. Julien n'a parlé que de la page du lien.
- **Une page endormie plus d'une heure dit encore « ce lien a expiré »**, même numéro relié entre-temps : le téléphone fige l'onglet, qui ne
  peut plus prolonger son lien (`prolongerLienNumero`). Son départ chez Meta est alors échu lui aussi. De même pour un départ dans la quatrième heure
  du lien, la dernière, où il ne se prolonge plus.
- **`credit_eur: null` n'est pas expliqué au client d'une agence** : la description de `get_setup_state` ne le dit que pour l'Entreprise.
- **Une page retrouvée se dit « contact perdu »** dans le message écrit au support (`web/lib/support-connexion.ts`).
- **L'annulation dite à l'IA passe une heure avant une étape plus précise** (le numéro fourni attribué, le paiement reçu), comme le
  contact perdu avant elle (`suiteDe`, `src/mcp/connexion-numero.ts`).

## 🟡 La connexion par redirection sur téléphone : ce que la relecture a laissé (2026-12-21, aucun rouge en production)

Plan `docs/superpowers/plans/2026-12-21-redirection-mobile.md`.

- **Un numéro pas encore listé par Meta** juste après la fin : le retour dit « sans numéro, relancez », et le client
  refait tout. Un ou deux essais espacés de `listPhones` au retour coûteraient peu.
- **Un durcissement du retour**, noté dans `docs/prive/` (le dépôt est public).
- **Un client à plusieurs comptes possibles** est renvoyé vers l'ordinateur : un choix du numéro à l'écran, au retour, le
  ferait finir sur son téléphone.
- **Essai sur un vrai iPhone** (Safari) : la redirection n'a été éprouvée que sur Android et Chrome. Le menu ⋮ du tutoriel
  d'ordinateur et de la fiche « Garder mon application » est celui d'Android : relever le chemin exact de l'iPhone.
- **Un état échu** (plus d'une heure chez Meta) ne dit pas d'où il vient : parti du lien d'une IA, il mène à la console, donc à la page de
  connexion pour qui n'a pas de session, sans explication (2026-12-28).
- **La raison d'un échec** revenu de Meta ne se dit pas (déjà relié ailleurs, un espace n'a qu'un numéro) : la page propose de
  recommencer pour rien. À dire comme `plusieurs_comptes`.
- **Un départ que l'API refuse** fait toucher le bouton une seconde fois avant de rouvrir l'ancienne fenêtre.
- **Quelqu'un qui s'arrête chez Meta** ne laisse aucune trace : ni « contact perdu », ni « page quittée », la page étant partie.

## 🟡 Le PDF choisi dans le bloc Envoi template : ce que la relecture a laissé (2026-12-21, aucun rouge)

Plan `docs/superpowers/plans/2026-12-21-pdf-du-bloc-template.md`.

- **La carte du bloc peut affirmer un PDF qui ne part pas** (`WorkflowNode.tsx`, « PDF choisi dans le bloc ») : si le
  template a été relié depuis à un champ de la fiche, ou marqué par l'API, le moteur ignore ou refuse ce PDF. La carte ne
  lit pas la position 0 des indications ; le panneau, lui, le dit. `simulate_scenario` a le même angle mort (il recopie
  l'adresse du bloc).
- **Un PDF donné par une adresse externe arrive sous le nom « document.pdf »** (`nomDuDocument`, `lireFichierDuBloc` rend
  `nom: null`) : le dernier segment de l'adresse conviendrait. Dit à Claude, qui passe par la médiathèque.
- **Indications illisibles : la section « Document envoyé » disparaît**, même si le bloc porte un PDF, qui ne se voit
  plus ni ne se retire. Une ligne de repli avec « Retirer » fermerait cet angle mort.
- **Campagne à scénario, lecture du template en échec** (`explicitParams`, `info` null) : le bloc part sans en-tête et
  Meta refuse en 132012. Un refus nommé quand le bloc porte un PDF serait plus lisible (défaut d'avant le lot).

## 🟡 Les autres sorties muettes de l'agent IA (2026-12-22, voisines de « Aucune source »)

- **`plafond` et `echec` non reliés** passent la conversation à l'équipe sans un mot au contact. La phrase fixe de
  `src/agent/sans-source.ts` conviendrait, sans appel au modèle ; poser alors la marque d'escalade, comme `advance` le fait.
- **Une règle d'arrêt non reliée, quand l'agent vient de parler**, laisse la conversation hors de « À traiter » : le dernier
  message est sortant et `advance` ne pose pas la marque.

- **Le répondeur est jugé muet sans lire son graphe** (`creerSortiesMuettes`) : une règle d'arrêt du client codée
  `sans_source` y est reliée à la fin, et l'agent dirait qu'il transmet alors que rien ne passe à l'équipe. Réserver ce code
  dans `src/agent/fiche.ts`, ou juger le graphe figé.
- **Un worker tué entre la phrase et la clôture** sort par `echec`, sans la marque ; et deux parcours en attente pour le même
  contact peuvent perdre la sortie (défaut antérieur). Rares, même famille.
- **Le bac à sable montre toujours la phrase**, même quand le scénario relie « Aucune source » à un message : le dire à l'écran.

## 🟡 Le mode Simple de l'agent IA, lot 1 (API) : ce que la relecture a laissé (2026-12-21, aucun rouge)

Plan `docs/superpowers/plans/2026-12-21-agent-ia-mode-simple.md`. Corrigés dans le lot : le refus sans utilisateur
identifié avant toute écriture, et le test « données oui sans intégration ».

- **Chaque abandon laisse un brouillon « Assistant X »** : au vingtième, la création répond 409. Réutiliser un
  brouillon « Assistant X » encore vide, ou purger les brouillons du mode Simple sans connaissance.
- **La fin accepte tout brouillon de l'espace**, pas seulement ceux du mode Simple : un appel direct (administrateur,
  exprès) sur un brouillon du mode complet écraserait son objectif et son ton. Un marqueur d'origine le fermerait.
- **Deux fins simultanées** (deux onglets) passent toutes deux le contrôle du brouillon : deux rédactions payées sur
  notre enveloppe, et la seconde peut répondre 409 sur un agent pourtant activé. La console désactive le bouton pendant
  l'appel (lot 2) ; côté serveur, un verrou ou une relecture de l'agent sur ce 409.
- **Les titres des fiches importées** partent dans la rédaction de la présentation, sans relecture humaine avant
  l'activation : à reprendre si l'écran de fin montre un jour l'objectif.
- **La création attend la lecture de la boutique** (jeton puis GraphQL, 10 s chacun au pire) : à mesurer.
- **Restes de la suite du 2026-12-22 (données cochées)** : les données fermées ne sont pas nommées dans la description
  que l'assistant de construction propose pour `lire_contact` (`tour-entretien.ts`, le filtre tient quand même) ;
  boutique coupée au moment de la création, « tout coché » enregistre commandes et suivi sans les avoir montrés ; rien de
  coché puis l'outil ajouté à la main dans Outils = tout ouvert, l'écran pourrait le demander ; la réponse perdue d'une
  création laisse un brouillon qui garde le nom ; `champsHubspot` et le booléen `donnees` du serveur ne servent plus
  qu'à une console restée ouverte, à retirer. ⚠️ Un retour arrière d'image avant ce lot ignore les cases et rend toute la
  fiche.
- **Aucun test HTTP propre au module `agent-simple`** (formes de réponse) : l'isolation est tenue par
  `tests/scope-tenant.test.ts`, le câblage de `depsAgentSimple` par le typecheck seul.

Lot 2 (console), un rouge corrigé dans le lot (les horaires illisibles), avec deux jaunes (un espace sans horaires ouvre
l'éditeur d'office, une saisie n'est vidée que si son ajout a réussi). Restent :

- **« Quitter » puis « Commencer » crée un second brouillon** : le premier reste dans la liste (même sujet que ci-dessus).
- **Un site lent ramène moins de pages sans le dire** : le chat ignore `tempsAtteint` et `plafondAtteint` de l'aperçu, et
  « Quitter » est fermé pendant la lecture.
- **Accessibilité du chat** : les champs d'ajout n'ont qu'un `placeholder`, pas d'`aria-live` sur les questions, pas
  d'anneau de focus sur « Un document ».
- **« Recharger le crédit IA » se décide sur le mot « crédit » de l'erreur**, pas sur un code.
- **`modeleParDefaut` relit `GET /agents/modeles`** à chaque ouverture de l'écran, en plus de l'onglet Modèle.
## 🟡 L'historique des séances du CSM : ce que la relecture a laissé (2026-12-21, son rouge corrigé dans le lot)

Plan `docs/superpowers/plans/2026-12-21-csm-historique.md`. Corrigés dans le lot : le rouge (une recherche sur un
historique plein gelait la copie de l'API : bornes SQL et tri préalable), le « + » qui bouclait sur un 404, l'échec de
réouverture invisible, la réouverture enregistrée avant de lire le fil, le libellé d'un 503.

- **Une réponse de réouverture en retard** peut remettre à l'écran une autre séance que l'ouverte : une boucle de
  l'ancienne séance qui démarre pendant la requête (essai, oui ou étape transmis), ou un double clic sur deux séances.
  Piste : figer la liste pendant la réouverture, et ignorer un `recevoir` d'une autre séance que la courante.
- **`rouvrir` contre `ouvrirOuReprendre`** : le verrou consultatif ne sérialise que les réouvertures ; un autre onglet
  qui crée une séance quand aucune n'est ouverte peut faire échouer `rouvrir` en 23505 (fenêtre étroite, une 500).
- **La date de la liste n'est pas celle du dernier échange** : rouvrir pose `maj_le` sur la rouverte et sur la quittée,
  donc relire une vieille séance la date d'aujourd'hui, et basculer entre deux séances prolonge leur conservation.
  Piste : afficher le `le` du dernier message visible, et ne poser `maj_le` qu'à une écriture.

## 🟡 La fenêtre de Meta restée sans issue : ce que la relecture a laissé (2026-12-21, aucun rouge)

Plan `docs/superpowers/plans/2026-12-21-fenetre-sans-issue.md`.

- **Deux ouvertures simultanées** (deux onglets ou appareils) lisent la même ancienne ouverture : deux
  `fenetre_sans_issue` pour un seul abandon, et l'aide peut partir dès lui. Une fenêtre encore vivante sur l'ordinateur
  est déclarée sans issue si le téléphone en ouvre une autre. Borné : un e-mail par espace, une alerte par demi-heure.
- **`appareilDe`** : Edge sur Android (`EdgA/`) se lit Chrome, un iPad en version ordinateur se lit Mac, un client MCP
  « Appareil inconnu ».
- **« Restée sans réponse » à 30 minutes** marque aussi une fenêtre de coexistence encore en cours (lecture seule).
- **Le câblage de `derniereEtapeFenetre`** n'est tenu que par un `toContain` sur `src/index.ts`.
- **iPhone** : un signal quand la page revient au premier plan pendant une fenêtre qui n'a rien rendu (`pagehide` ne part
  pas sur un simple changement d'onglet) dirait l'abandon sans attendre une réouverture.
- **La fenêtre pas ouverte** (suite du même jour, aucun rouge) : aucun test de bout en bout ne joue « ouverture, pas
  ouverte, réouverture » sur la vraie route avec un vrai lecteur du journal ; le cas n'est tenu que par la liste
  `ETAPES_FENETRE` et un faux `derniereEtapeFenetre`. L'ordre des deux signaux côté page (« pas ouverte » attend la réponse
  à l'ouverture) n'a pas de test : le hook de la page n'en a aucun.

## 🟡 Le fil d'un espace dans /ops : ce que la relecture a laissé (2026-12-18, aucun rouge)

- **Un espace sans code public ne se trouve pas par le code que l'onglet affiche** : `fil` cherche `public_code` ou
  l'uuid, alors qu'un espace d'avant 0031 sans `public_code` s'affiche sous son code dérivé (`codeDEspace`). Le 404
  dit alors « aucun espace, ou API sans le fil ». Compter d'abord en base les espaces sans `public_code`.
- **Pas d'index `(tenant_id, cree_le desc)` sur `emails_produit_envois`** : la lecture passe par l'index de la
  contrainte unique puis trie. Sans conséquence au volume actuel.
- **Le test « jamais d'adresse » ne lit que le SQL** (`tests/ops-activation.test.ts`), pas le contenu de `detail` :
  aucune écriture d'audit n'y met d'adresse aujourd'hui, rien ne l'interdit.


## 🟡 Le dossier « Le client a répondu » : ce que la relecture a laissé (2026-12-18, aucun rouge)

- **Les captures de la fiche d'aide de l'Inbox montrent le menu sans le dossier** : le faux serveur de
  `web/e2e/captures/repondre-dans-l-inbox.capture.ts` ne rend pas `repondues`, donc l'étape 1 (le menu) date d'avant.
  Ajouter `repondues` à son compteur et refaire les captures (`npm run aide:captures`) au prochain lot qui touche l'Inbox.
- **Le contrat avec l'index partiel 0092 n'est tenu que par un commentaire** (`CLIENT_A_REPONDU_SQL`,
  `src/inbox/store.pg.ts`) : aucun test ne refuse une réécriture en `in (select …)` ou sur une autre colonne, qui ferait
  balayer les entrants de toute la base sans erreur.

## 🟡 L'ancien bouton d'un modèle : ce que la relecture a laissé (2026-12-18, son rouge corrigé dans le lot)

Plan `docs/superpowers/plans/2026-12-18-bouton-apres-parcours.md`. En production (`c23f17e14`), essai réel 396 passé.

- **La langue du modèle n'est pas comparée** (`src/workflow/bouton-apres-parcours.ts`) : `conversation_messages` ne garde
  que le nom du modèle parti. Un bloc republié sur le même nom dans une autre langue passe la garde, alors que
  `gardesDuBlocDejaEnvoye` compare les deux.
- **Les messages rapides et les menus d'une Question ne sont pas couverts** : seuls les boutons de modèle (`btn:`, `card:`)
  rejouent leur branche après la fin du parcours. À reprendre si un client le demande.
- **Un clic arrivé en `standby` ne rejoue jamais** : le contact sur la liste de l'agent de Meta, ou un espace en audience
  « tout le monde » sans le routage des réponses aux modèles vers nous. MUTAC a ce routage.
- **Le graphe publié est lu deux fois** (le module, puis `lancer`) : une republication entre les deux ferait jouer une
  version que la garde du modèle n'a pas lue. Négligeable.

## 🟡 Le PDF par destinataire : ce que les relectures ont laissé (2026-12-18, lots B et C, aucun rouge)

Plan `docs/superpowers/plans/2026-12-18-pdf-par-destinataire-api.md`. Lots A, B et C en production.

- **Le oui de Claude ne se dédoublonne plus avec un document** (`mise-en-ligne.ts`, `trouverProposee`) : l'empreinte porte
  le code `doc_…`, neuf à chaque recopie, donc un `send_template_to_contact` rejoué fait un second bouton. Un envoi
  double exige qu'un administrateur clique les deux. Sortir `document` de l'empreinte du dédoublonnage.
- **Les copies d'un oui jamais cliqué** restent rangées sous le numéro jusqu'au balayage à 30 jours, comme pour l'API.
- **`prepare_campaign`** répond « échec interne » si la liste de Meta est en panne pour un modèle marqué
  (`outils-campagnes.ts`), au lieu de son refus.
- **Au clic du oui**, un refus de l'envoi garde les mots de l'API (`recipients.0.document`) au lieu de `document_url`.
- **`per_recipient_document`** de `get_template_status` vaut aussi `true` pour un document pris sur la fiche : le dire
  dans la description de l'outil.
- **Le nom du fichier** garde U+200B, U+FEFF, U+2028 et U+2029 (invisibles, sans usurpation d'extension).
- **Le numéro du dépôt** (`wiring.ts`, `numeroDeLEspace`) : le PDF est déposé sur le numéro par défaut de l'espace ; un
  envoi avec un autre `phoneNumberId` échouerait chez Meta (rien d'autre ne part). Préexistant pour les en-têtes.
- **Un échec passager du dépôt chez Meta** se lit « introuvable ou effacé (30 jours) » : le motif est faux, un renvoi passe.
- **Le dédoublonnage** (`documents/store.pg.ts`) : le même PDF vers le même numéro garde le nom du premier dépôt ; le
  `filename` du second est ignoré, et le récapitulatif du oui de Claude peut montrer un autre nom.
- **Une marque restée sur un modèle sans en-tête Document** le fait refuser partout, alors que le catalogue dit
  `perRecipientDocument: false`. `PATCH ... false` répare.
- **Tests** : les faux `indices.get` et `enteteDocument` de l'API ignorent nom et langue ; la marque d'une autre langue
  n'y est pas testée. `tests/integration/mises-en-ligne.integration.test.ts` ne vérifie pas que `document` s'efface à
  la fermeture du oui. La route `/hubspot/workflow/scenario` ne vérifie pas le document au lancement (le bloc refuse).

## 🟡 Les inscriptions du 18 décembre : ce qui reste à décider (2026-12-18)

Relevé sur quatre espaces Free bloqués à la connexion du numéro (j36tzy, gp25r4, axytq8, 356wn9).

- **Le refus « déjà rattaché à un autre workspace »** (`src/account/connexion-numero.ts`) : un mot anglais dans une
  console française, et il ne dit ni quel espace ni « connectez-vous avec l'autre adresse ». Un client s'était
  inscrit une deuxième fois avec une autre adresse ; la cause `rattache_ailleurs` permet désormais de reconnaître ce cas.
- **Le téléphone convertissait moins bien que l'ordinateur.** La connexion par redirection est ouverte à tous les
  téléphones depuis le 2026-12-22 : remesurer en janvier, par appareil, avant d'ajouter autre chose.
- **La bienvenue arrive après la difficulté** : 4 à 25 minutes après l'inscription (balayage), alors que les quatre
  clients ont buté sur le numéro dans les 2 à 15 premières minutes.

## 🟡 Les alertes Telegram en IPv4 avec nouvelles tentatives : ce que la relecture a laissé (2026-12-18, aucun rouge)

- Une panne franche (DNS mort, connexion refusée) coûte trois essais rapprochés au lieu d'un, sans pause
  (`posterTelegram`, `src/ops/telegram.ts`) : sans effet mesurable, une pause n'aide pas le paquet perdu mesuré.
- L'`Agent` IPv4 n'est jamais fermé : sans effet pour un processus long.
- Le conteneur de l'API (sortie réseau partagée de Scaleway) n'est pas mesuré : si les alertes de l'API (nouvel espace,
  fenêtre sans retour) restent perdues après le déploiement, les faire partir de la machine des workers.

## 🟡 La page quittée qui alerte : ce que la relecture a laissé (2026-12-17, aucun rouge)

- La clé de retenue `numero.contact-perdu:` et les journaux `alerte_contact_perdu_*` servent aux deux causes sous l'ancien
  nom (`src/http/embedded-signup.ts`) : voulu (une seule clé), un renommage casserait les filtres des journaux.
- Une page fermée APRÈS la fin chez Meta, quand le code arrive quand même, alerte pour rien : borné à une alerte par
  demi-heure et par espace.

## 🟡 L'essai sans carte, lot A : ce que la relecture a laissé (2026-12-17, son point principal corrigé dans le lot)

Corrigé dans le lot : la route de l'essai ignorait la filière application (`refusFiliereApplication`, test vu dans les deux sens).

- La fiche « Choisir mon offre » ne dit pas encore l'écran « Votre essai est terminé » ni la fin de la ligne de crédit
  d'un essai (elle reste vraie : « votre espace repasse en formule Free ») : une phrase de plus, trois langues.
- La fin de droit de la ligne de crédit d'un essai Pro terminé n'écrit pas au client : il reçoit l'e-mail du retour en
  Free, qui ne parle pas de sa ligne de crédit arrêtée (comme à la fin d'une formule Pro payée). Une phrase de plus dans
  `essai_fini` quand l'option vivait, ou l'e-mail `option_wa_arretee`.
- Si `finir` lève après une résiliation que Stripe ne confirme pas, l'alerte « à résilier à la main » repart au passage
  suivant, toutes les dix minutes (rare : la base injoignable au mauvais moment).
- Un numéro né pendant l'essai Pro, puis un Pro payé longtemps après la fin de l'essai : la remise de 3,50 € s'applique
  encore (`payePendantLEssaiSansCarte` ne borne pas la date du paiement) et le numéro part sans avoir. Borner si ce
  n'est pas voulu.
- La remise reste dans la session si le numéro est résilié entre l'ouverture de la session et le paiement.
- `reclamerUneFin` et `reclamerUnRappel` marquent AVANT d'envoyer : un `emettre` ou un `offreDe` qui échoue perd l'e-mail
  (l'échec du balayage alerte, rien ne le rejoue).
- Un webhook de paiement en retard de plusieurs minutes sur la fin de l'essai : l'e-mail « retour en Free » part à un
  client qui vient de payer.
- Course étroite : un essai posé entre le test `deja_abonne` et `demarrer`, juste après l'enregistrement d'un abonnement ;
  il ne s'activerait qu'à la fin de l'abonnement.
- Un second appel au paiement par une console d'avant (double clic sur « Essayer Pro ») ouvre une session Stripe : voulu
  (l'essai court, le client peut payer), mais surprenant sur cette console. Disparaît avec le lot B.
- Plus de carte comme frein : tout espace Free neuf a droit à un essai. À suivre dans les alertes « Nouvel essai ».
- `/ops` (`activation.pg.ts`) ne montre pas l'essai sans carte : un espace en essai y paraît Pro ou Solo sans abonnement.

## 🟡 L'essai sans carte, lot B (la console) : ce que la relecture a laissé (2026-12-17, aucun rouge)

Corrigés dans le lot : le bloc « Payer » qui se serait reproposé à qui a payé (`essaiEnCours` refuse un espace qui a un
abonnement ou une autre offre, et la page Offre le masque au retour d'un paiement), le bouton Free cliquable pendant
l'ouverture de l'essai, une fin d'essai illisible dans la réponse.

- Le temps du webhook (quelques secondes après un paiement fait pendant l'essai), le BANDEAU garde « Payer la formule » :
  seul le bloc de la page Offre est masqué au retour de Stripe.
- « Essayer Pro 14 jours » garde « 14 » en dur dans le carrousel (`ChoixOffre`), comme avant le lot ; le Solo lit
  `joursSolo`.
- « Sans carte bancaire » reste propre aux cartes de la console : sur la vitrine, « sans carte » se lit sur la page Tarifs
  et dans l'issue du tunnel, pas sous le badge de la carte (il est en `nowrap`, une mention de plus le ferait déborder).

## 🟡 L'essai qui démarre à la connexion du numéro : ce que la relecture a laissé (2026-12-18)

- Un essai en attente n'expire jamais : un espace qui ne connecte jamais de numéro garde la formule choisie. Voulu
  (« l'essai démarre au numéro ») ; à surveiller si des espaces s'en servent sans numéro.
- `A_SON_NUMERO` compte toute ligne de `phone_numbers`, même posée avant la vérification du numéro par Meta.
- Sur la page Offre, pendant l'attente, « Essayer Pro » change l'essai de formule (cohérent avec la règle) ; le texte
  « la carte est demandée sur la page de Stripe » y reste à relire.
- Une console d'avant (onglet resté ouvert) contre l'API neuve dit « Formule Solo souscrite » pendant l'attente.

## 🟡 Le tunnel du numéro, lot 3, la fenêtre de Meta accompagnée : ce que la relecture a laissé (2026-12-18)

Corrigés dans le lot : le panneau fixé qui couvrait « Rouvrir » et « Reprendre » une fois la fenêtre fermée (il revient
dans la page), le panneau d'un autre cas resté ouvert après un changement de réponse.

- Le panneau de la ligne de crédit, quand Julien aura capturé la fenêtre du partenaire (ses deux réponses).
- Sur la ligne de crédit sans solution du partenaire, `connect` pose une erreur sans ouvrir de fenêtre : le bouton passe
  au rouge « Rouvrir la fenêtre de Meta » avec « rechargez la page ». Cosmétique.
- Les textes du MCP et de la FAQ disent « Ouvrir la fenêtre de Meta » ; après un échec, l'écran dit « Rouvrir ». Juste,
  mais le CSM pourrait le dire.
- La connexion Facebook et l'écran du code n'ont pas de capture (consigne seule) : à tirer des rushes de
  `~/messagingme-videos`.

## 🟡 L'onglet « Connexions » de `/ops`, un numéro parti : ce que la relecture a laissé (2026-12-29)

- Un espace déconnecté reste rangé avec les connectés, donc sous ceux qui attendent. À juger à l'usage.
- Un numéro délié ou une coexistence coupée par Meta gardent leur ligne : l'onglet les dit toujours connectés.
- `deconnecte_le` se cherche dans tout le journal de chaque espace de la liste ; ne le lire que sans ligne `phone_numbers`.
- Deux cas sans test : un essai de déconnexion raté puis un numéro parti sans trace, et une ligne sans `fait`.

## 🟡 Le tunnel du numéro, lot 4, la route « Écrivez-nous » : ce que la relecture a laissé (2026-12-18)

Corrigés dans la livraison : le code de vérification du numéro qui partait dans l'e-mail, un faux de test qui aurait cassé
le typage, les deux lectures de l'état rendues indépendantes, le nom de l'espace coupé dans le sujet.

- Dans l'onglet Connexions de `/ops`, une demande de support devient la « dernière étape » de l'espace : elle le remonte
  en tête et masque, dans la LISTE, une erreur plus ancienne (la frise la montre toujours). À juger à l'usage.
- Un délai de Resend (30 s) rend 422 alors que l'e-mail est peut-être parti : un second essai fait un doublon. Le client
  Resend sait déjà porter une clé d'idempotence (`cleIdempotence`), à dériver du message et de la taille des captures.
- La lecture de la frise a un délai de 20 s : lente, elle retarde la réponse d'autant. Une course à cinq secondes
  rendrait « indisponible » à la place.
- La garde est un `preHandler` : Fastify lit jusqu'à 8,6 Mo de JSON avant de refuser une requête sans session (comme les
  routes des médias et des Flows).
- Le lien « Écrivez-nous » n'est pas une zone du tunnel : le CSM de la console ne peut pas le montrer. L'y déclarer
  (`BOUTONS_DU_TUNNEL`) le fait partir au CSM à chaque étape ; à décider avec un essai du CSM, et à déployer côté API
  avant la console (une zone inconnue de l'API est écartée de l'écran lu, mais refusée comme bouton d'étape).
- Le lien « Écrivez-nous » en pied du panneau du lot 3 (la fenêtre de Meta accompagnée), quand ce lot existera.

La fenêtre de la console (relecture du 2026-12-18, aucun rouge) :

- « Envoyer » cliqué pendant qu'une capture se réduit encore (une fraction de seconde après le collage) : le message
  part sans elle, sans le dire. Fermer « Envoyer » tant qu'une réduction est en cours (`compte.current` contre
  `captures.length`, à passer en état).
- Le lien « la page Support » de la bulle d'aide détourne aussi Ctrl+clic : il ouvre la fenêtre au lieu d'un onglet.
  Ne détourner que le clic simple.
- « Message envoyé » : le champ qui avait le focus disparaît, le focus retombe sur la page ; le donner à « Fermer ».
- Deux clics sur « Envoyer » dans le même instant passent la garde (`enCours` est un état) ; le plafond de cinq par
  minute borne le doublon.
- Sous la ligne de crédit (`QuiRegleMeta`, `choixInitial="fourni"`), le lien est là dès l'ouverture du parcours : voulu,
  mais le commentaire de `ParcoursNumero` dit « une fois une issue ouverte ».

## 🟡 L'essai sans carte, lot C (vitrine, aide, plugin) : ce que la relecture a laissé (2026-12-17, aucun rouge)

Corrigé dans le lot : deux phrases de la skill de mise en service qui disaient encore que `subscribe_pro` rend un lien
de paiement.

- La fiche « Choisir mon offre », étape 3 (le statut « essai gratuit », « Résilier... ou de l'essai ») ne vaut que pour
  un essai ouvert avec carte avant le 2026-12-17 : un essai sans carte n'a ni carte « Votre abonnement » ni bouton
  « Résilier ». À réécrire quand le dernier essai Stripe sera fini.
- La fiche « Recevoir les e-mails de Messaging Me » et la section des e-mails de `features.md` ne citent pas les deux
  e-mails de l'essai (le rappel de J-2, le retour en Free), et sa ligne sur « la fin de l'essai » parle du moment où la
  formule devient payée.
- Les fiches « Connecter mon numéro » (étape 1, « quatre formules ») et « Inviter mon équipe » ne citent ni le Solo ni
  son essai.
- `start_pro_now` (« card taken at the start of the trial », `src/mcp/outils-offre.ts`, `web/lib/mcp-outils.ts`) : pendant
  un essai sans carte il refuse « Cet espace n'a pas de formule Pro en cours » ; sa description date de l'essai avec carte.
- La compétence `accompagner`, le bloc d'accueil et le README du plugin ne citent pas le Solo dans la liste des offres
  (`offresAnnoncees`, sans les prix de Stripe à la génération), alors que ses besoins disent « Offre Solo » : un choix du
  lot 3 du Solo à refaire explicitement.
- « 14 » et « 7 » jours écrits en dur dans la doc de `subscribe_pro` (`web/lib/mcp-outils.ts`) et dans la skill.

## Le tunnel du numéro : les jaunes de la relecture du suivi du lot 1 (2026-12-17)

- Une réponse cliquée dans l'arbre APRÈS l'attribution du numéro fourni efface la carte du numéro (`repondreA`,
  `web/components/ParcoursNumero.tsx`) : ne rien effacer tant que `numero !== null` (un rechargement le reprend).
- « Oui » puis « Non » très vite à « Souhaitez-vous qu'on vous fournisse un numéro ? » côté application : le `.then` de
  `choisirFourniApplication` peut rouvrir le numéro fourni sous un « Non » ; l'ignorer si la réponse a changé.

## 🟡 Le tunnel de la fenêtre de Meta : ce que la relecture des lots A à C a laissé (2026-12-17, aucun rouge)
- **La consigne 3441072 se relit une heure** (`src/mcp/connexion-numero.ts`) : la garde `mode !== 'coexistence'` ne
  coupe la boucle que si l'attente reçoit ce mode ; une attente sans mode, ou une relance volontaire en `apporte` avec un
  autre numéro, retombe sur « relance en coexistence ». Ne la dire que si le refus suit la dernière `numero.fenetre_ouverte`
  (ou la dernière trace de `start_whatsapp_connection`, qui porte désormais son mode). Avec le lot D.
- **`fenetre_quittee` n'est pas éprouvée sur un vrai téléphone** : le `keepalive` cross-origin avec `Authorization`
  demande un préliminaire au déchargement (iOS Safari incertain), et passer dans WhatsApp Business déclenche en général
  `visibilitychange`, pas `pagehide`. À vérifier à l'essai réel du plan ; sans elle, seule la trace manque.
- **Une fermeture volontaire par la croix déclenche l'e-mail d'aide** trois minutes après, une fois par espace : voulu
  (demande de Julien, 2026-12-22), à revoir si des clients s'en étonnent.

## 🟡 Le tunnel du numéro, lot 1 : ce que la relecture a laissé (2026-12-17, aucun rouge, à prendre avec le lot 2)

- **Le rappel de la carte une fois connecté** (`QuiRegleMeta.tsx`, `!lignePayee`) : il s'affiche aussi sur une ligne
  arrêtée (dont la sortie est « Reprendre l'option »), et manque un numéro connecté avec sa carte quand l'option est
  payée (`en_attente` et `numeroAvecCarte`). Trancher une condition sur `etat === 'free' || vue.numeroAvecCarte`.
- **Hors du tunnel de `/demarrer`**, « Changer de formule » puis Pro revient de Stripe sur `/offre?pro=recu`, pas sur la
  connexion du numéro ; et sur un statut de compte illisible, « Changer de formule » efface la formule sans rien montrer.
- **La variante du numéro fourni restaurée de l'onglet** (`ParcoursNumero.tsx`) sans relire `varianteGardee` : un autre
  onglet qui a retenu l'API laisse un `fourni_application` attendre un code caché (« Retour » en sort).
- **La mémoire de l'onglet jetée entière** quand un seul champ est illisible (`tunnel-garde.ts`) : ne jeter que le champ.
- **`REPONSES_CONNUES`** typé `readonly string[]` : le typer par question, pour qu'une réponse ajoutée ne soit pas filtrée
  en silence.
- **Le défilement** : avec des réponses restaurées, la page défile au chargement, contre le commentaire « Rien au
  chargement ». Trancher, puis aligner l'un ou l'autre.
- **`enLecture`** cache l'étape du paiement pendant la lecture de l'état de la ligne pour toutes les offres ; seule la
  Free en avait besoin (n'attendre que `vueOffre`).
- **La consigne du CSM côté serveur** (`src/csm/consigne.ts`) fait encore demander « un numéro dans cette application »
  et comment payer Meta, y compris en Free.
- **La vitrine** : la carte « Oui, ce numéro-là » n'a pas le lien « En savoir plus » que la console porte ; la réponse
  grisée en Free de la ligne de crédit (`grisee.free`) n'est plus atteignable mais reste tenue par un test.
- **Code mort** : la branche `etat === 'free'` de la ligne (`QuiRegleMeta.tsx`) n'est plus atteignable dans la console.
- **`CarteDeChoix`** : le lien « En savoir plus » s'étire sur toute la largeur (`self-start`).

## Les langues de la console : ce qui reste (2026-12-22, puis l'indonésien et l'arabe le 2026-12-25)

Plans `docs/superpowers/plans/2026-12-22-console-six-langues.md` et `2026-12-25-console-indonesien-arabe.md`, livrés.
- **L'indonésien et l'arabe n'ont été relus par aucun locuteur.** Une relecture vaut d'abord pour l'inscription, le tunnel et les e-mails.
- **L'arabe s'arrête après le tunnel** (décision de Julien : « Tunnel d'abord ») : le menu et le reste de la console sont en anglais.
  L'étendre demande environ 6 800 textes et le sens de lecture de chaque écran.
- **En arabe, l'autorisation d'une application (`/autoriser`) et le paiement reçu (`/paiement-recu`) restent en anglais** : aucune n'est
  dans `pageDeLArrivee` (`web/lib/locale.ts`).
- `npm run console:langues` compte cinq textes manquants qui ne s'affichent nulle part dans la console (`BRANCHER_SON_IA`,
  `web/lib/demarrer.ts`, écrit dans les `llms.txt`) : les sortir du relevé, ne pas les traduire.
- **Les boutons de la fenêtre de Meta** sont cités en anglais dans les deux langues : à relever sur ses vrais écrans.
- **`/ops` ne réécrit que le français et l'anglais des e-mails** (`emails_produit_textes.langue`) : un texte réécrit là ne
  change pas les autres langues, qui gardent leur traduction d'origine.
- **Le bot d'aide et le récapitulatif de la veille** répondent en anglais dans les langues neuves (`src/aide/repondre.ts`,
  `src/aide/recap-rendu.ts` : `'fr' | 'en'`). Le bot peut répondre dans la langue de la question ; ses fiches restent en anglais.
- **Les refus écrits par l'API en français** s'affichent tels quels dans les autres langues.
- **Relecture du lot e-mails (2026-12-22, aucun rouge)** : une seule traduction est rangée par message reçu, donc deux collègues
  de langues différentes la repaient à chaque ouverture alternée (`src/traduction/fil.ts`) ; une console en portugais du Brésil
  demande « pt » au modèle, qui peut répondre en portugais européen (`nomCible`) ; dans un e-mail, la taille d'un pack de
  contacts s'écrit à la française (« 1 000 ») ; les menus de l'application WhatsApp Business y sont cités en anglais
  (« Settings », « Account ») dans les langues neuves.
- **Les attestations** Shopify, WooCommerce et Klaviyo restent en français ou en anglais : le texte coché est enregistré,
  et le serveur ne connaît que ces deux-là.
- **À l'ouverture dans une langue neuve** (relecture du 2026-12-22) : l'écran s'affiche en français le temps que le
  dictionnaire arrive (`web/lib/i18n.tsx`, comme l'anglais avant lui, en plus long), et les effets qui dépendent de `t`
  relisent leurs données une seconde fois. Rien de faux à l'écran ; à reprendre si l'attente se voit chez un client.

## 🟡 Le globe des clients : ce que la relecture laisse ouvert (2026-12-25, aucun rouge)

- **Au clavier, la Terre ne se tourne pas** : la liste des pays et des régions y amène, le canevas n'écoute aucune touche.
- **Au lecteur d'écran**, la fiche d'un pays (`gl-fiche`, `aria-hidden`) n'est pas lue, donc l'heure qu'il y est non plus ; et le texte
  d'une annonce reste dans son `role="status"` une fois l'annonce effacée (`taire()`, `site/globe/globe.js`).
- **Au téléphone, un glissé vertical fait défiler la page** au lieu de pencher la Terre (`touch-action: pan-y`, voulu : la page
  resterait sinon bloquée sous le doigt). À juger à l'essai réel.
- **L'image de partage est une photo** : `site/img/partage/globe.jpg`, `globe-en.jpg` et `globe-pt.jpg` montrent les pays du
  2026-12-25. Elle se refait à la main, l'outil n'est pas dans le dépôt.

## 🟡 La vitrine portugaise : ce que la relecture du lot A laisse ouvert (2026-12-17, aucun rouge)

- **Des faits propres à la France, traduits tels quels avec « na França »** : la FAQ du simulateur (qui s'ouvre pourtant sur
  le Brésil), le comparatif RCS, SMS ou WhatsApp, le tableau de la page Salesforce, les 10 millions d'utilisateurs des
  chaînes en France (page Canais). Les adapter demande les prix brésiliens du SMS, du RCS et des crédits Salesforce.
- **Les libellés des écrans de Meta, Shopify et WooCommerce** : cités en anglais (ceux du site anglais), alors qu'un
  Brésilien les voit en portugais. À relever sur les vrais écrans en pt-BR, puis aligner les dictionnaires.
- **Le juridique en anglais** : politique de confidentialité, conditions, cookies et mentions légales du site principal ;
  aucune mention de la LGPD. À traiter avec le juridique avant toute promesse.
- **Les tests** : celui de la 404 lit une chaîne de `site.js`, pas le comportement ; `lignesPt` (`entete.ts`) refuse la
  génération des trois langues si un secteur ou une intégration passe en ligne sans sa ligne `MENU_PT` : couplage voulu,
  à connaître.
- **Le bouton « Envoyer à N contacts »** de la console : aucun libellé anglais connu, les pages le citent en français ou
  le décrivent (« o botão de envio »).
- **L'aide portugaise (lot B) cite les boutons de la console EN ANGLAIS**, alors que la console existe en portugais depuis
  le 2026-12-22 (« New template » à l'écran « Novo modelo ») : reprendre chaque libellé cité dans
  `web/lib/langues/pt.json`, puis refaire les captures. L'aide anglaise, elle, cite encore en français l'assistant de
  campagne (« Quand ? », « Plus tard »), qui a son anglais depuis le même jour, les champs Calendly, la mention « Pièce
  reçue le … » et les messages du bloc Question (« Choisir », « Formulaire : »). « Resume the parcours… » est à moitié traduit
  dans la console ; l'aide anglaise dit « My dashboards » là où la console affiche « My reports ». Les dates de la
  console sont à l'heure de Paris ; la page du bloc Condition parle des départements d'outre-mer.
- **La recherche du menu de l'aide portugaise** ne lit que le titre d'un article (`motsPt` recalcule sur le texte affiché),
  là où le français et l'anglais lisent aussi son chapeau ; le lien « Perguntas frequentes » du menu ne porte que ces deux
  mots. Les cartes et la FAQ de l'accueil de l'aide, elles, sont complètes. À reprendre en traduisant les chapeaux.
- **Le titre de la une passe sur le téléphone entre 961 et 1180 px de large environ** (2026-12-18) : mesuré en portugais
  (à 1000 px, le titre finit à 544 px et le téléphone commence à 460), et le français y passe aussi vers 1000 px d'après
  le calcul, non mesuré. Au-delà, le corps réduit du portugais (`.une h1:lang(pt)`) suffit.

## Plugin OpenAI : la suppression de contacts décrite à l'ancienne (2026-12-17)

- `plugin/.codex-plugin/plugin.json` (non versionné, autre session) dit encore que `prepare_contacts_deletion` rend un
  lien à confirmer dans la console : depuis `daa153512`, Claude supprime lui-même après l'accord de la personne. À
  réécrire avant la publication OpenAI.

## Offre Solo : les jaunes des relectures des lots 2 et 3 (2026-12-16)

- Les retours `?solo=abandon` et `?descente=programmee` (lien de Claude) ne se disent pas sur la page Offre.
- Un Solo dont les prix Solo seraient retirés perd « Passer en Pro » : la montée devrait dépendre de `prixPro`.
- Les textes de la montée et de la descente portent « 3 utilisateurs » et « 30 jours d'historique » en dur : les lire dans
  la grille.
- Une Free déjà à 100 % de ses contacts qui passe en Solo au-dessus de 250 ne reçoit pas l'alerte Solo (la famille de
  seuils « contacts » est partagée).
- Lot 3 : sur `/buildwithyourai/`, quelques outils marqués « Solo » (assigner, étiqueter une conversation) parlent encore
  d'équipe ; le Solo n'a qu'un utilisateur.
- Lot 3 : la commission de 50 % du Solo sur l'IA n'est dite nulle part sur la vitrine ni dans l'aide.

## Budget mensuel des messages WhatsApp : après la livraison des lots 1 à 4 (plan du 2026-12-15)

- Lot 5, la console : le bloc de la page Offre (Free comprise), l'annonce « environ N destinataires sur M » au lancement
  d'une campagne (`http/campaigns`, et pour Claude), le message du refus qui nomme la console, et la fiche d'aide de la
  console avec ses captures, en français et en anglais (le bot d'aide ne lit que ces fiches). La page « Depuis Claude
  Code » et la question de la FAQ du plugin sont faites (2026-12-15).
- Lot 0 puis lot 6 : mesurer `pricing_analytics` sur un compte à carte, puis compter les envois partis sans nous.
- `get_setup_state` ne mentionne pas encore le budget quand le numéro est à carte.
- `grille_absente` sort en 402 `whatsapp_budget_reached` : un code à part serait plus juste pour une panne de notre côté.
- Le service au-delà de la franchise est chiffré au tarif `service` de la grille : vérifier ce que la grille en vigueur y
  porte.
- L'e-mail des 80 % prend le mois du processus, pas celui du compteur (au changement de mois, il peut être avalé).
- `GET /v1/sends/{id}` rend `error: null` sur un destinataire écarté : le motif du budget n'y paraît pas (la doc dit
  « statut skipped »). Et Claude ne voit pas les écartés : `get_campaign` et `list_campaign_failures` ne lisent que les échecs.
- À trancher avec Julien : un destinataire écarté par le budget ne bascule pas vers le repli RCS ou e-mail d'une campagne
  (le RCS n'est pas facturé par Meta), et après le premier refus une campagne écarte aussi les messages que Meta ne
  facturerait pas (une réponse dans la franchise de service).
- Renvoyer un destinataire écarté après un budget relevé : `retry_campaign_recipient` n'accepte qu'un échec à trois codes
  de Meta.
- Une clé peut relever le budget par concurrence avec un administrateur (lecture puis écriture) : décider dans la requête,
  et journaliser l'avant rendu par la base.
- Le journal d'un changement par clé ne dit pas quelle clé (`via: 'api'`, `acces`), et `modifie_par` n'est jamais rempli.
- `regimeDuNumero` lit le numéro le plus ancien : un espace à deux numéros (ligne et carte) se lit `credit_line`.
- `vueBudgetMcp` recopie `versV1` (`src/http/v1-budget.ts`) : une seule vue, exportée de `src/api/budget-v1.ts`.
- Un e-mail aux administrateurs quand une clé pose ou baisse le budget : toute clé `sends:create` peut arrêter les envois
  facturés de l'espace.
- Tests manquants : les deux outils MCP eux-mêmes, `regimeDuNumero`, et « après le retrait, le comportement d'avant
  revient ».
- `web/e2e/developers-api.spec.ts` écrit à la main le nombre de commandes `curl` de chaque page de doc (`COMMANDES`) :
  une route documentée de plus le rend rouge, et seulement en CI (vécu le 2026-12-15, `sends` de 3 à 5). Le dériver des
  routes que chaque page documente.

## 🟡 L'e-mail du suivi après séance (6.3) : ce que la relecture a laissé

- **Le J+7 tait un défaut dont l'e-mail du J+1 n'est jamais parti** : la règle lit la fin du constat J+1, jamais sa ligne
  d'envoi (`csm_suivi:<J+1>`, `emails_produit_envois`) ; un J+1 conclu avant la 6.3, ou dont l'envoi a échoué, tait son J+7.
- **L'e-mail anglais montre les défauts en français** : leur texte (`quoi`) est celui du contrôle de la 6.1.
- **L'état de la correction n'est pas relu avant l'e-mail** : une correction remplacée entre-temps annonce une heure déjà
  passée, et `p.illisible` finit `interrompue`, sans e-mail, alors qu'un bouton existe sur la page du oui.

## 🟡 La correction du suivi (6.2) : ce que la relecture a laissé (2026-12-16, son rouge corrigé dans le lot)

- **L'arrêt d'une copie de l'API** attend toute la borne `ATTENTE_GESTES_A_L_ARRET_MS` quand une séance de suivi est en
  vol, puis ferme le pool sous elle ; la reprise rattrape le constat. Un signal d'arrêt donné à la séance l'éviterait.
- **Corrigé veut dire proposé** : un oui laissé sans clic 24 heures n'est pas reproposé au J+7 (`deja_corrige`) ; la
  console le reprépare à la demande (décision 7 du lot). À revoir avec l'e-mail de la 6.3.
- **Aucune limite d'âge** sur un constat à corriger : sans CSM configuré, ils attendent et se corrigent tard.
- **Une proposition partie juste avant une coupure** n'est pas liée au constat : cliquée, la 6.1 la suit comme une mise en
  ligne ordinaire.

## 🟡 La seconde source d'agenda (Google Agenda par Make) : ce que l'essai du 2026-12-16 laisse ouvert

- **Une annulation efface le rendez-vous de la fiche, quel qu'il soit.** Hors Calendly, la fiche garde une date : un
  client qui tient deux rendez-vous et en annule un perd le rappel de l'autre (un report Google, réservé avant d'annuler
  l'ancien, y tombe). Le webhook ne sait comparer ni deux champs ni deux identifiants : un mode « agenda » qui range
  l'identifiant du rendez-vous et n'efface que le sien, si un client en a besoin.
- **Pas de relance de qui n'a pas réservé hors Calendly.** Une attente puis une condition sur la date du rendez-vous la
  ferait, mais un autre scénario lancé entre-temps pour le contact clôt l'attente : à éprouver avant de la proposer.
- **L'anti-rebond d'un webhook vaut une heure par défaut**, pour tous ses usages (`AUTOMATION_COOLDOWN_SECONDS`) : la
  recette « agenda » le règle à zéro, mais la fiche d'aide « recevoir des données par webhook » ne le dit pas.

## 🟡 Les automations non parties : ce que la relecture a laissé hors du lot (2026-12-16, aucun rouge)

- **Le modèle illisible (lot du 2026-12-16, plan `2026-12-16-modele-illisible-sa-raison.md`) ne couvre que le départ** : au
  réveil, à la réponse et au saut, un modèle disparu chez un contact sans accord clôt le parcours sans trace (avec l'accord,
  le même bloc écrit une ligne et passe à l'équipe). Et une panne de Meta (catégorie illisible faute de lecture, jeton,
  quota) y compte comme un défaut pour le suivi : distinguer « absent » d'« échec de lecture » dans `categorieDuModele`.
- **Un modèle introuvable n'est jamais mis en cache** (`wiring.ts`, `templateVarInfo`) : chaque déclenchement d'une
  automation qui pointe un modèle supprimé relit toute la liste chez Meta (jusqu'à vingt pages), sur le quota partagé avec
  l'écran Modèles. Non mesuré contre les limites de Meta.
- **L'agent de Meta qui tient tous les fils** : une automation ordinaire n'y part jamais (`REFUS_FIL_TENU_AUTOMATIQUE`,
  normal), sans aucune trace pour le client.
- **Un refus de Meta au démarrage** (une exception, pas une raison) n'est écrit nulle part et garde le tir.
- Si le volume grandit : un index `workflow_advance_failures (tenant_id, workflow_id, at desc)`, construit `CONCURRENTLY`,
  pour la déduplication à l'heure.

## 🟡 CSM lot 6, livraison 6.1 (le contrôle du suivi après séance) : ce qu'il ne voit pas (2026-12-16)

La relecture n'a trouvé aucun rouge ; ses jaunes sont réglés dans la livraison. Restent les limites écrites au plan
(`docs/superpowers/plans/2026-12-16-csm-lot6-suivi-apres-seance.md`), à reprendre si un essai réel en montre le besoin :
- **Le départ refusé d'une automation ordinaire** (`src/automation/runner.ts`, « scénario non démarré pour … ») n'est
  écrit qu'au journal du conteneur : ni la console ni le suivi ne le voient. Julien avait rangé « automations non
  parties » parmi les défauts (décision 6) ; seule la relance Calendly a son journal. Le consigner en base change aussi
  le journal des erreurs de la console (une ligne par message pour un fil tenu par un opérateur) : à cadrer.
- L'échec de livraison asynchrone d'un message de scénario (webhook de statut) n'est rattaché à aucun scénario.
- Les blocs e-mail et Google Sheets, et les gestes `publication_mba`, `publication_formulaire`, `configuration_webhook`,
  `configuration_connecteur`, n'ont pas d'objet suivi.

## 🟡 Le parcours de connexion disséqué : ce que les relectures ont laissé (2026-12-15, aucun rouge)

- **Le volume des étapes de la page** (`POST /embedded-signup/etape`) n'est borné que par le plafond par utilisateur
  (300 par minute) : un admin ou un porteur du lien peut remplir le journal inaltérable de SON espace. Une retenue
  serveur par étape et par espace suffirait si cela arrive.
- **La liste de l'onglet « Connexions » sur 30 jours** balaie `audit_log` par son index `(at)` puis filtre l'action ; au
  volume de `mcp.ecriture`, un 503 (délai de 20 s) reste possible. Un index partiel sur les actions du parcours règle la
  question si on le voit.
- **Une exception levée APRÈS la trace `numero.connecte`** dans `/embedded-signup/complete` écrit aussi
  `numero.connexion_echouee` : rare, la frise montre alors les deux.
- **Dans l'heure d'un échec de la fenêtre**, la suite de Claude « Reprendre la connexion » passe devant la coexistence
  coupée par Meta et l'appel de l'application hors de sa voie (`src/mcp/connexion-numero.ts`) ; l'expiration de l'échec
  après une heure n'est pas figée par un test.
- **Le code capté d'un numéro fourni** n'est pas une étape de la frise (seulement visible par `watch_whatsapp_connection`).
- **Claude arrête d'attendre trop tôt** (essai réel 383) : après l'échec de la fenêtre, il a attendu 8 fois puis rendu la
  main (22 h 39), alors que la consigne de `watch_whatsapp_connection` dit une quarantaine d'appels. Un client qui reprend
  plus tard n'est plus suivi. À revoir sur un second essai, sans l'affichage résumé de Claude Code, avant de toucher à la
  consigne.

## 🟡 Les contacts qui masquent leur numéro (BSUID) : ce que le correctif du 2026-12-15 laisse ouvert

Depuis le correctif, un message sans `from` entre par son BSUID (`expediteurDuMessage`, `src/webhooks/parse.ts`) et la
réponse part en `recipient` (`sendText`). Laissé ouvert :
- **La purge RGPD de `webhook_events` ne vise pas le BSUID** (`src/crm/contact-store.pg.ts`, effacement d'un contact et
  inventaire des présences) : elle cherche `payload->>'from'` et `recipient_id`, pas `from_user_id`. Les lignes d'une
  personne connue par son seul BSUID ne partent qu'à la rétention.
- **Une même personne peut avoir deux fiches** : connue par son numéro, puis écrivant sans le montrer, elle entre par son
  BSUID dans une fiche neuve. Meta donne les deux quand il les a ; aucune fusion n'est faite.
- **`cleDeContact` ne groupe pas les accusés ni les échos d'un contact BSUID** (`recipient_id`, `to` absents) : pas de
  panne, seulement l'ordre de traitement non garanti pour eux.
- **Un envoi réel en `recipient` par `sendText` (avec `recipient_type: individual`) n'a pas été essayé** : la forme
  vient de la documentation de Meta et des autres envois du client, à confirmer sur le premier contact BSUID.
- **Les événements sortants ne portent pas le BSUID** (`contactPublic`, `src/evenements/types.ts` et
  `src/api/openapi/evenements.ts`) : pour un contact qui masque son numéro, `phone` y est nul et seul `id` le désigne,
  alors que `GET /v1/conversations` rend `contact.bsuid` depuis le 2026-12-15. Relecture du lot, jaune.
- **Le SDK publié (0.3.3) ne connaît pas `contact.bsuid`** : le contrat du dépôt le porte, la prochaine version du SDK
  l'emportera (le champ en plus ne casse rien chez qui l'installe).

## 🟡 Le lien du message rapide tracé : ce que la relecture a laissé (2026-12-15, aucun rouge)

- **La description de l'outil MCP du Performance Lab ne nomme que le RCS** (`src/mcp/outils-performance-lab.ts`, la
  description et le commentaire de `CHOIX_LIEN`) : `lien:N` vaut aussi pour le bouton de lien d'un message rapide.
  La validation l'accepte déjà. Une description changée fait régénérer la doc et les cas d'usage.
- **Une adresse à accolade SIMPLE (`{champ}`) passe maintenant par `/r/`**, et la redirection la remplit avec la fiche
  de celui qui clique (`porteDesChamps`, `src/http/links.ts`). Avant, elle partait avec l'accolade en toutes lettres.
  Ce n'est pas un redirecteur ouvert (la fiche du cliqueur, dans l'espace du lien), mais c'est un changement discret.
  Décider s'il faut l'exclure du traçage.
- **La fiche publique `bloc-message-rapide`** ne dit pas encore que le clic se mesure dans Mes tableaux : à faire avec
  `npm run vitrine:aide` et sa version anglaise, quand l'arbre n'a plus les pages de vitrine en cours d'une autre
  session.

## 🟡 L'e-mail dans l'Inbox, en réception : promis par la vitrine (2026-12-15)

La page `/fonctionnalites/inbox-partagee/` (et sa jumelle anglaise) présente l'Inbox comme recevant WhatsApp, RCS ET
l'e-mail, dans un seul fil par client (décision de Julien : « on anticipe le fait qu'on intègre en A/R le mail »).
Aujourd'hui l'e-mail ne fait que partir d'un bloc de scénario (`features.md`, § E-mail) : ni réception, ni réponse depuis
l'Inbox. À construire : recevoir les réponses d'une boîte connectée, les rattacher au fil du contact, y répondre depuis
l'Inbox. Tant que ce n'est pas fait, une démo ne montre pas l'e-mail dans l'Inbox.

## 🟡 La coupure d'une coexistence par Meta : ce que le lot du 2026-12-15 laisse ouvert

`src/webhooks/coupures-coexistence.ts` délie et prévient depuis le 2026-12-15. Relecture du lot, jaunes laissés :
- **Une coupure redélivrée ou traitée en désordre, APRÈS la reconnexion** : `account_update` n'est pas dédoublonné (rien
  dans `webhook_events`), donc un `PARTNER_REMOVED` arrivé après la levée recouperait un numéro sain, avec un nouvel e-mail.
  Rare (Meta est acquitté tout de suite). Parade : ignorer une coupure dont `entry.time` précède le dernier rattachement.
- **`ACCOUNT_RECONNECTED` lève sans jeton neuf** : si le départ avait invalidé le jeton, les envois repartent en 401 et le
  jeton est marqué refusé (le chemin existant) ; la reconnexion par la fenêtre de Meta, elle, apporte un jeton neuf.
- **Une campagne programmée dont l'heure passe pendant la coupure** part à la reconnexion, en retard, sans limite : une promotion
  datée peut partir périmée (relevé le 2026-12-28).
- **Une campagne au fil de l'eau** perd les contacts arrivés pendant la coupure (relevé le 2026-12-28).
- **Délié à la main, puis coupé, puis reconnecté** : il repasse relié, et les campagnes mises en pause par le déliement
  manuel reprennent aussi (même raison de pause). Geste explicite du client, accepté.
- **Non vérifié** : un e-mail « Meta a coupé » qui partirait après une déconnexion du numéro par l'espace lui-même, si Meta
  envoie `PARTNER_REMOVED` avant que la ligne du numéro ne soit retirée.
- **Coupé, puis reconnecté par la fenêtre ORDINAIRE avec Meta muet** (relecture du 2026-12-15, renouvellement) : le
  rattachement garde alors `coexistence` vraie en base (`linkTenant`, `null`), donc aucun `/register` pour un numéro peut-être
  devenu API seul. Rare (Meta rend d'ordinaire faux dans ce cas). Parade : ne garder la valeur en base que si
  `coexistence_coupee_le is null`.

## 🟡 Les e-mails : ce que l'alarme du quota Resend laisse ouvert (2026-12-15)

- **Les villes dans /ops, seconde étape** (la première, 2026-12-15, sert les pages chargées à la main) : nourrir la ville
  et la poste des vrais chiffres (le registre des e-mails, les files, le pool, les compteurs de Resend) au lieu des
  valeurs relevées à la main ; et leurs polices manuscrites (Kalam, Patrick Hand), que la CSP de la console refuse depuis
  Google Fonts : les héberger dans la console, ou les inclure dans la page.
- **La jauge de Resend dans /ops** : les compteurs du jour et du mois, et les envois perdus hors registre (inscription,
  invitation, mot de passe, support), en tête de la section E-mails. Elle demande de garder les compteurs en base (une
  table, donc une migration) : elle part avec « la ville Scaleway et la poste des e-mails dans /ops », la demande de
  Julien du 2026-12-14.
- **Le plafond de la Free est commun au compte Resend** (relevé le 2026-12-15 : 2 pour le jour, 222 pour le mois, plus
  que nos registres n'en expliquent pour décembre). Vérifier sur la page Usage de Resend qui envoie avec le compte (cycle
  de facturation ou autre envoyeur), puis décider de la Pro (20 $ par mois, 50 000 par mois, sans plafond par jour) :
  au pic du 18 novembre, 39 e-mails du produit seuls, la marge sous les 100 par jour était de 2,5 fois.
- **Ouvertures et clics à 0 dans /ops** : sur 355 e-mails livrés, aucun ouvert ni cliqué. Le suivi n'est pas allumé
  chez Resend, ou le webhook n'est pas abonné à ces événements : à vérifier dans le tableau de bord de Resend avant de
  lire ces colonnes.
- **Le lien de mot de passe** est au tutoiement et en français seulement (« Réinitialiser ton mot de passe »), comme le
  message d'erreur du support (« réessaie plus tard ») : les autres e-mails vouvoient et suivent la langue de la personne.
- **La veille de Resend, relecture du lot** : le repos d'une demi-heure est posé avant l'envoi à Telegram, donc une
  alerte que Telegram n'a pas reçue se tait quand même 30 min ; la Free se déduit de la seule présence du compteur du jour
  (la doc de Resend le réserve aux comptes Free) ; chaque processus (API, workers) a son propre repos, donc une panne peut
  sonner une fois par processus.

## 🟡 La garde des routes au corps élargi (relecture du lot « Villes » de /ops, 2026-12-15)

- **Une garde en `preHandler` arrive APRÈS la lecture du corps** : Fastify lit et analyse le corps d'un appel anonyme
  avant son 401, jusqu'à la limite de la route. Les routes qui élargissent cette limite : les médias (`src/http/media.ts`,
  24 Mo), les fichiers de l'agent de Meta (`src/http/mba.ts`, 28 Mo), les Flows (`src/http/flows.ts`, 7 Mo), l'import et
  son aperçu (`src/http/import.ts`, 8 et 2 Mo), le document de la connaissance (`src/http/agent-knowledge.ts`), la pièce
  de l'assistant (`src/http/agent-setup.ts`) et le visuel d'une pub (`src/http/pubs.ts`). Les passer en `onRequest`
  comme `PUT /ops/pages`, sans perdre l'étape d'espace ni les plafonds de débit qui suivent la garde ; le test qui
  tranche est un appel anonyme au corps plus gros que la limite (401 si la garde passe avant, 413 sinon), vérifié par
  mutation.

## 🟡 Les échos de l'application WhatsApp Business (coexistence) : ce que le lot du 2026-12-14 laisse ouvert

`src/webhooks/echos-coexistence.ts` inscrit depuis le 2026-12-14 ce que le marchand tape dans son application. Restent :
- **Le rattrapage des échos reçus avant** : ils sont entiers dans `webhook_events` (`source = 'standby'`, écho à plat avec
  `from`, contrairement à celui de l'agent de Meta qui porte `message`), 30 jours (`WEBHOOK_EVENTS_RETENTION_DAYS`).
  Décliné par Julien le 2026-12-14 pour le client qui a signalé le trou (« pas la peine ») : à ne faire que sur une
  nouvelle demande. ⚠️ Pas par `traiterEchosCoexistence`, qui daterait chaque message de maintenant (il passerait en
  dernier dans le fil et remonterait la conversation) et reprendrait le fil : un script dédié insère à la date de l'écho
  (`timestamp`), sans reprise de main, et ne touche le dernier message de la conversation que si l'écho est plus récent.
- **L'API ne dit pas l'auteur d'un message sortant** : `MessageV1` (`src/api/conversations-v1.ts`) n'a pas d'origine, alors
  que `conversation_messages.origin` la porte (humain, api, mcp, ia, mba, scénario...). La doc des conversations donne la
  parade (comparer l'id à ceux que rend `POST /v1/messages/whatsapp`). À ajouter (`origin`, contrat `sdk/openapi.json`,
  `npm run sdk:contrat`, doc) si un intégrateur le demande.
- Relecture du 2026-12-14, jaunes laissés : une panne entre la fiche et le message perd l'écho (étape isolée, aucun
  rejeu) ; une reprise de main qui lève ou que Meta refuse n'est jamais retentée (une redélivrance est sautée par
  `dejaRecu`) ; le message prend `now()` et non le `timestamp` de l'écho (un écho en retard remonte la conversation) ; un
  écho en plein parcours d'événement prend le fil et l'arrête à son réveil (à trancher avec Julien) ; un document
  s'inscrit `[document]` sans son nom ; `aucunEchoCoexistence` lève dans une étape isolée, donc un test qui enverrait un
  écho par erreur resterait vert. À surveiller les premiers jours : une reprise de main sans écho tapé dans
  l'application dirait que Meta renvoie aussi nos envois de l'API en `smb_message_echoes` (la doc dit que non).

## 🟡 Les vocaux de l'agent IA : la fonction à dire aux clients (2026-12-10)

- L'agent IA transcrit et comprend les vocaux depuis le 2026-12-10 (journal). À dire dans `features.md` (section « Agent
  IA », ce qui oblige à relire les cinq fiches qui la citent et leur empreinte) et dans la fiche de l'agent IA : la
  transcription se paie sur le crédit IA (sans crédit, l'agent ne répond pas du tout, comme avant), et dans une
  conversation tenue par l'agent la transcription apparaît sans clic dans l'Inbox. Puis `aide:charger`.
- Relecture du 2026-12-10, jaunes laissés : deux tours concurrents peuvent transcrire le même vocal (le double est payé
  sur NOTRE clé, le client n'est débité qu'une fois) ; un échec persistant (réponse illisible après facturation, délai
  dépassé après traitement) se rejoue à chaque tour pendant 24 h, piste : noter l'échec sur le message ; la
  transcription n'entre pas dans le budget de la conversation de l'agent (débitée à part).

## 🟡 La pièce jointe de l'Inbox dans le CSM virtuel (demande de Julien, 2026-12-09)

Le CSM ouvre la conversation et entoure le trombone, la barre de réponse ou « Envoyer un template » (2026-12-24). Restent :
- **Il n'envoie rien lui-même** : `send_message` et `reply_in_open_window` lui sont refusés
  (`src/csm/console/outils.ts`, un outil qui écrit à un contact sans le clic d'un admin). Si on veut qu'il prépare l'envoi
  d'un fichier, c'est un envoi au oui (le modèle de `send_template_to_contact`), à cadrer avec Julien, pas un retrait de la
  liste des refus.
- **Les besoins du catalogue** (`src/csm/besoins/`) : « relance devis / panier » peut proposer le PDF du devis par le bloc
  « message rapide » (fichier de la médiathèque) pour un parcours, et le trombone pour un envoi ponctuel. Le dire dans le
  besoin plutôt que de laisser le CSM l'improviser.
- **Le banc du CSM** (lot 3) : un cas « envoyer une plaquette PDF à un client qui vient d'écrire » qui vérifie le chemin donné.
- **Entre 1024 et 1280 px, le panneau du CSM couvre la conversation** (essai 426) : il se pose sur la page au lieu de la
  resserrer (`AppShell.tsx`, sous `xl`), et la réponse qu'il demande d'envoyer est dessous. La personne le referme.
- **La fiche du contact ouverte à côté du CSM** (quatre colonnes) sort de l'écran à 1280 px, à moitié à 1440.
- **Le cadre du geste précédent reste** quand la personne pose une autre question, jusqu'au suivant (deux minutes au plus).
- **Le CSM dit à tout le monde qu'« un numéro de l'application WhatsApp Business n'envoie que du texte »** (essai 426) : la
  note de `send_message` (`src/csm/console/cibles.ts`) ne sait pas comment le numéro est relié. Vrai pour la seule filière
  application, faux en coexistence, où un PDF part. Ne le dire que si l'espace est dans ce cas.

## 🟡 La pièce jointe de l'Inbox : ce que la relecture a laissé (2026-12-09, aucun rouge)

- **Sans numéro d'envoi, la route répond « fichier illisible »** (`prepareFichier` rend `null` sans numéro, comme sur un
  échec passager du dépôt chez Meta) : dire « aucun numéro » (400) et « dépôt chez Meta impossible, réessayez » à part.
- **La description de `list_media`** dit l'adresse « public for an image only » : un agent qui donne l'adresse d'un PDF à
  un tiers lui donne un 404. La phrase est juste, mais un exemple d'usage (`send_message`) éviterait le piège.
- **La bulle sortante** montre « [document : nom] » et la légende, pas la vignette : les médias sortants ne sont pas gardés
  chez nous.

## 🟡 Le certificat d'effacement : ce qui reste hors du lot (2026-12-09)

- **L'outil Claude du certificat** (`get_erasure_certificate`) : aujourd'hui la console seule (Sécurité > Audit trails).
- **Les restes en clair au-delà de la purge**, à décider par Julien avant de promettre « tout est effacé sous 7 jours » :
  la file `webhook` de pg-boss garde le corps brut de Meta (numéro et texte) 7 jours après traitement (défaut
  `deleteAfterSeconds`, que la purge ne touche pas) ; `webhook_events` garde 30 jours les échos de nos envois et les
  `messaging_handovers`, hors de portée de la purge. Ramener la première à 1 jour et la seconde à 7 jours serait un petit lot.
- **Un index pour retrouver la ligne du journal** : `certificatEffacement` lit `audit_log` par `tenant_id` et
  `detail->>'effacement'`, sans index dédié (balayage des 2 ans de l'espace, à chaque vérification). Index partiel
  `(tenant_id, (detail->>'effacement')) where detail ? 'effacement'` en `CONCURRENTLY`, et le même `where` dans la requête,
  si un gros espace le rend lent.
- **Les tables que le certificat vérifie** (8) sont un sous-ensemble de celles que `purgerDans` vide : un test d'inventaire
  dérivé de la purge éviterait la dérive.
- **Un horodatage par un tiers** (RFC 3161) des lignes du journal, si un client exige une preuve opposable.
## 🟡 Le CSM de la console, livraison 4.1 : ce que la relecture a laissé (2026-12-09)

- **Les cas types de la boutique Shopify disent « le CSM suit la compétence shopify »** (`src/csm/besoins/boutique-shopify.ts`) :
  la console les lit tels quels dans la recette, à côté de la ligne qui dit que ces niveaux se montent avec Claude Code. Le
  texte est commun à la compétence de Claude Code (identique octet pour octet) : à reformuler des deux côtés ensemble.

## 🟡 Le CSM de la console, livraison 4.2 : ce que la relecture a laissé (2026-12-09)

- **Un contact effacé reste jusqu'à 30 jours dans le fil d'une séance** (`csm_seances.fil`, ce que les outils en ont lu) :
  la purge RGPD ne parcourt pas les séances. Les anciens résultats y sont réduits à une ligne à chaque message, la
  séance s'efface après 30 jours sans activité ; une purge qui parcourrait les fils resterait à écrire.
- **Une même carte ouvre l'essai Pro de plusieurs espaces**, donc leurs 10 € offerts (`src/stripe/client.ts`, aucun
  contrôle par empreinte de carte). Décision de Julien : contrôler l'empreinte (Stripe la rend), ou accepter.
- **Un outil qui répond en plus de 100 s** ferait dépasser le délai de Cloudflare à un pas (un pas n'exécute qu'un
  outil) : le panneau traite le 524 comme un 409 (4.3), aucun outil connu ne le fait aujourd'hui.

## 🟡 Le CSM de la console, livraison 4.3 : ce que la relecture a laissé (2026-12-09)

- **Un texte de tiers réduit à une ligne peut survivre dans ce que le modèle en a dit** (ses messages, la fiche de
  besoin) : l'accord ne le demande plus après la réduction (`texteDeTiersEnContexte`). Pour fermer : tenir la séance
  « lue » jusqu'à sa fermeture dès la première lecture de tiers (chaque écriture redemanderait l'accord pour le reste de
  la séance). Limite écrite au manuel.
- **Deux onglets sur la même séance ouvrent deux fois l'écran où le CSM emmène** (chacun son `router.push`) : le bail
  sérialise les pas, rien ne se fait deux fois côté serveur ; seule la navigation se répète.

## 🟡 Parité des deux CSM : ce que les relectures des lots 0 et 1 ont laissé (2026-12-16)

Plan : `docs/superpowers/plans/2026-12-16-parite-des-deux-csm-lots-0-1.md`. À emporter avec un lot de fonctionnalité du
chantier, jamais en lot de jaunes.

- **L'accord est demandé avant les refus d'exclusion et de politique** (`executerLesAppels`) : un clic pour rien dans la
  console ; dans une séance de suivi sans personne, une écriture après une lecture de tiers resterait en `a_accorder`
  (signalé à la session CSM pour la 6.2).
- **Les outils de séance échappent à la politique** (`noter_besoin`, `emmener`, `montrer`, `chercher_outils`,
  `lire_outil`) : voulu pour la console, à décider pour le suivi.
- **Les `outils_suggeres` de `get_setup_state`** appelés par leur nom coûtent un pas (le renvoi à `appeler_outil`).
- **Le banc** : la séance « reprise » de la console rouvre la même séance (un client qui revient au panneau), plus
  facile qu'au banc de Claude Code ; les séances peuvent écrire au Support pour de vrai (l'accord donné au nom du
  client).

Ce que la relecture du premier lot de cartographie (les campagnes, 2026-12-17) a laissé, plan
`docs/superpowers/plans/2026-12-17-parite-cartographie-campagnes.md` :

- **`tag_contacts` peut retirer une étiquette de tous ses porteurs** (l'effet de `delete_tag`, qui est une exclusion), et
  **`rename_tag` vers un nom existant fusionne les deux étiquettes, sans retour** : à parité avec l'écran, mais à
  trancher avec Julien.
- **`update_saved_segment` remplace des critères sans la confirmation de « Remplacer »** que l'écran demande.
- **Une écriture déclarée lecture (`readOnlyHint` à tort) échappe à l'univers des écritures** : ni table, ni politique.
  Antérieur au lot.
- **`conversation-etiquettes-<id>` n'existe que si le Détail de la conversation est déplié** : sinon le cadre ne trouve
  rien à entourer.
- **La clé d'étiquette est sensible à la casse du nom que le modèle donne** : « essai » ne trouve pas la ligne
  « Essai ».
- **La mesure du banc** : la séance « cliqueurs » passe de « faire faire » à « faire lui-même » (`prepare_campaign`
  cartographiée), donc sa hausse de coût est construite. La comparaison est à décider avec Julien avant la mesure.

Ce que la relecture du lot 2 (les savoirs et la méthode, 2026-12-17) a laissé, plan
`docs/superpowers/plans/2026-12-16-parite-des-deux-csm-lot-2.md` :

- **Deux marges au bord** : `plugin/skills/accompagner/SKILL.md` tient à quelques dizaines de caractères de son plafond
  de 20 000 (`tests/csm-methode.test.ts`), et le socle plus les outils de séance font exactement 30, la borne de
  `tests/csm-console.test.ts`. Le prochain ajout à la méthode commune ou aux outils de séance devra d'abord faire de la
  place, sans retirer de règle.
- **Quatre descriptions d'outils disent « Pro » là où le Solo ouvre** (relecture du lot 3, 2026-12-18) : `set_hubspot_inbox`
  (« Plugging needs the Pro plan or above »), `get_hubspot_state` et `set_hubspot_features` (« Pro plan and above »),
  peut-être `sync_klaviyo_segments`. Leur phrase « Plan: Solo or above. » de `tools/list` dit vrai ; le texte écrit est
  resté d'avant la mise en vente du Solo. Corriger le texte (lire la garde de chacun), puis `npm run doc:md` et
  `npm run vitrine:cas`.
- **La recherche d'outils de Claude Code**, côté client, voit la phrase « Plan: … or above. » de 199 outils : un
  mot-clé « solo » ou « business » y gagne du bruit. Celle du CSM de la console l'ignore (`sansPhraseDOffre`).
- **Ce que la relecture du lot 4 (la campagne de bout en bout, 2026-12-18) a laissé** : la raison de la règle 3 de
  nommage (« un geste dit que la situation s'est produite, pas qu'elle a abouti »), retirée de la compétence faute de
  place, à rendre en reprenant la place ailleurs ; les deux phrases que la personne voit sur la page du oui (« remplacée »,
  « Une demande plus récente… »), parties pour la même raison ; les séances `cliqueurs` et `cliqueurs_free` du banc,
  encore classées « hors des recettes » alors que la recette `campagne` les couvre, et le commentaire « sept besoins »
  de `src/csm/banc.ts`.
- **Ce que la relecture du lot 5 (les synchronisations d'audience, 2026-12-21) a laissé** : `optInSource` écrit encore
  « déclaré dans Claude » pour un import des clients Shopify lancé par le CSM de la console (l'attestation, elle, dit
  `console`) ; une liste HubSpot importée ouvre `/contacts` sans filtre sur son étiquette.

## 🟡 Le CSM de la console, essai 372 : ce qui reste (2026-12-15)

- **« Retour » n'est pas une zone sur la voie de la carte** (relecture de l'essai 372). Après « Fournissez-moi un numéro »,
  l'issue remplace les questions : si la personne change d'avis, le CSM n'a rien à lier, et un message sans lien cesse
  d'accompagner la page. Poser un `data-testid` sur `boutonRetour` (`ParcoursNumero`) et une zone `choix-retour`, l'API
  déployée d'abord : la route écarte désormais une zone d'`ecran` inconnue, mais une zone inconnue dans
  `question.reponses` ou `boutons` refuse encore l'étape entière.
- **Après une réponse cliquée, le CSM la redit et offre l'autre** (rejeu de l'essai 372, 2026-12-15). Malgré la consigne
  (« La personne vient de répondre : passez au geste qui suit »), il écrit « Vous avez choisi « … » » et ajoute « Si vous
  préférez finalement… », d'où une seconde flèche sur une réponse écartée. Le panneau entoure bien le geste demandé ; reste
  la conformité du modèle : durcir la consigne et la phrase fixe `INTRO_TUNNEL` (« liez ce qu'il y a à cliquer »), ou ne
  plus entourer les réponses d'une question répondue quand le message lie aussi un autre geste.
- **« Meta ne vous facturera pas pour la connexion »** : la page dit « Meta ne vous facturera pas » (la ligne de crédit paie
  les messages), le CSM ajoute « pour la connexion ». Un fait se dit tel que la page l'écrit : à durcir avec le précédent.

## 🟡 Le CSM de la console, essai 374 : ce qui reste (2026-12-11)

- **L'activation d'un outil d'agent depuis la console n'entre pas au journal d'audit** (`PUT …/:outilId/activation`,
  `src/http/agent-tools.ts`) : à l'essai 374, l'outil d'essai s'est retrouvé actif sur l'agent qui répond aux vrais
  prospects, et seule la question à Julien a dit qui l'avait activé. Qui met en ligne un outil qui écrit doit se lire au
  journal, comme les écritures du CSM et de Claude.
- **La règle « ne dites que ce qui fait avancer la personne » pour la compétence `accompagner` du plugin** : elle n'est
  posée que dans le panneau de la console (`consigneDeLaConsole`), parce que le `SKILL.md` de la compétence est à sa limite
  de taille ; elle irait dans un fichier d'appui.

## 🟡 Le CSM de la console, livraisons 4.4 f et 4.5 : ce qui reste (2026-12-10)

La 4.5 a fermé six jaunes de la relecture de la 4.4 f (l'essai demandé avant un outil, les essais perdus, le brouillon
déclaré devant un remontage, la mémoire de `?source=` et `?appel=`, la note « pas affiché » à tort, l'aperçu avant les
chemins), et huit des douze de sa propre relecture (voir le journal). Restent :

- **Les issues ne transmettent que des clés** : le prix d'un numéro fourni, `obtenir-numero` ou `payer-numero` (l'un OU
  l'autre selon l'abonnement, annoncés ensemble), `fenetre-meta` annoncé avant l'attribution du numéro, la ligne et la
  bulle du déploiement. Un geste lié mais non affiché ne s'entoure pas, en silence. Pour fermer : annoncer depuis le
  composant qui rend ces boutons, ou filtrer par ce qui est affiché, et dire au CSM qu'un lien n'a rien entouré.
- **Pendant la fenêtre de Meta, un lien vers un autre écran quitte la page** (l'auto-guidage ignore la fenêtre ouverte) :
  la connexion aboutit, mais la personne revient sur un autre écran. La consigne rend la main pendant la fenêtre ; pour
  fermer mécaniquement : la page déclare la fenêtre ouverte comme un brouillon (`data-saisie-non-enregistree`).
- **Une étape refusée repart à l'occasion suivante** (un message, la fin d'un tour, l'ouverture du panneau), pas
  d'elle-même : si rien ne se passe, elle attend.
- **Une étape annoncée peut partir vers la séance d'un autre espace**, changé sans rechargement sur la même page (rare :
  le CSM du second doit déjà accompagner la page).
- **(faible) Une étape annoncée au montage juste après `emmener`** annule un appel du même message qui attendait l'accord
  (`annulerLesAppelsEnAttente`).
- **La fiche publique « Se faire accompagner » écrit « 10 € » et « 30 jours »**, valeurs de configuration
  (`CSM_ENVELOPPE_EUROS`, `CSM_SEANCES_RETENTION_DAYS`) qu'aucun test ne relie à la fiche : changées sur le conteneur, la
  page mentirait. Pour fermer : un test qui lit les défauts de `src/config.ts` dans la fiche, ou ne plus les écrire.
- **Le plan 4.5 prévoyait une source unique des questions dans `src/csm/`**, et le passage que la compétence
  `mise-en-service` en tirerait, tenu par un test : pas livré, à reprendre en 4.6.

- **La voie de la ligne de crédit n'est pas accompagnée au-delà de sa carte** : la page annonce la question du paiement,
  puis l'arbre de la carte chez Meta ; les étapes de la ligne (« Votre numéro, ou le nôtre ? », son option) ne sont ni
  annoncées ni désignables.
- **La liste des écritures « qui n'enregistrent rien » est incomplète** (`ECRITURE_SANS_ENREGISTREMENT`) : `/essai` d'une
  adresse, `js-test`, `test-link`, la lecture d'une conversation, `traduire`, `transcrire`, l'assistant, le bot d'aide,
  `/moi/accueil`. Une question au bot d'aide oublie un sujet tapé sur Support. Pour fermer : n'oublier que les champs du
  formulaire qui a écrit, ou une liste blanche des écritures qui enregistrent.
- **Le geste est choisi même quand sa zone ne peut pas se montrer** : `appel_valeurs` vit dans l'onglet Données, que
  « Essayer » quitte ; `mettre_en_ligne` n'a pas de chemin. Pour fermer : préférer un geste dont la zone est affichée ou
  ouvrable, sinon la mention.
- **La consigne fait suivre « Geste qui reste… », une phrase lue dans un résultat d'outil** : un texte de tiers peut la
  contrefaire (portée bornée : des liens de la console, aucun clic) ; et `cle.consigne` de `create_connector_system` dit
  encore d'écrire l'adresse de la page, que le geste interdit. Pour fermer : une consigne console-aware dans `cleDe`, et
  « Geste qui reste » reconnu par sa position en tête, pas par sa phrase.
- **« N'activer qu'un système en brouillon » n'est tenu que par la consigne** : `update_connector_system` réactive un
  système coupé exprès si le modèle s'en écarte. Pour fermer : refuser `status: active` sur un `disabled` depuis la séance.
- **Hors de l'éditeur d'un appel, une liste ou une case modifiée ne retient plus l'écran** (le compromis de la 4.4 f) :
  d'autres formulaires gagneraient à déclarer leur brouillon comme l'éditeur d'un appel.

## 🟡 Le CSM de la console, livraisons 4.4 d et 4.4 e : ce qui reste (2026-12-10)

- **Une question suivie de puces SANS `?`** (« quel ton : - vouvoiement - prénom ») compte pour une : la garde de la 4.4 d
  ne la voit pas, la consigne seule la tient. De même pour un message qui accompagne un appel d'outil.
- **Une fois l'enveloppe épuisée, la réécriture à une question se paie sur le crédit du client**, même rejetée : c'est le
  coût réel au prix documenté, mais c'est notre contrôle qualité. À trancher avec Julien si elle devient fréquente.
- **La compétence `accompagner` est à 19 974 caractères sur 20 000** : le prochain ajout à `methode.ts` doit en sortir une
  partie dans un fichier d'appui.

## 🟡 Le CSM de la console, livraison 4.4 c : ce que la relecture a laissé (2026-12-10, aucun rouge dans le code)

- **Le builder ouvert pendant que le CSM réécrit le même brouillon** (préexistant) : l'enregistrement automatique envoie
  le graphe entier sans version (`web/lib/api/scenarios.ts`), et se vide au démontage. La 4.4 c ne l'ouvre plus d'office
  (le scénario se montre dans sa liste) ; pour fermer : passer l'`empreinte` dans le PATCH du builder (un 409 au lieu
  d'écraser).
- **`CHEMIN_CSM` recopie `LISTES` et `ECRANS`** (`src/mcp/ecran.ts`) : deux listes d'adresses à tenir alignées.

## 🟡 Le CSM de la console, livraison 4.4 : ce que la relecture a laissé (2026-12-09)

- **Au téléphone, le cadre tombe sous la feuille du panneau** (moins de 1024 px, le panneau couvre la page) : `montrer` et
  `emmener` agissent derrière lui. Pour fermer : rendre le cadre depuis `AppShell` (un événement du panneau) et refermer
  la feuille au `montrer`, avec de quoi la rouvrir.
- **Un `montrer` rendu pendant que la personne change de page à la main se perd** : l'ancien panneau, démonté, ignore la
  séance, et le nouveau marque tout comme déjà traité au premier chargement. La ligne du fil reste, avec son lien.
  Pour fermer : rejouer au montage le dernier `montrer` récent qui n'a pas été vu (les ids vus gardés dans le module).
## 🟡 Les publicités depuis Claude : ce que la relecture de la 7.14 a laissé (2026-12-09)

- **La route de la pause porte encore le plafond des opérations coûteuses**, contre le principe écrit sur elle-même
  (« la pause doit rester possible même quand tout va mal ») : dix lectures d'audiences dans la minute peuvent refuser
  une pause depuis la console. L'outil `pause_ad` en est sorti ; à aligner la route, avec son test.
- **Une pause ou un rangement faits par Claude n'écrivent pas `pubs.pausee` ni `pubs.archivee`** au journal d'audit
  du produit : le serveur MCP journalise l'écriture sous son propre nom. L'écart habituel des outils, à reprendre si un
  rapport d'audit par action le demande.
- **`update_ad_draft` relit puis réécrit le brouillon sans verrou** : un admin qui enregistre le même brouillon dans la
  même milliseconde verrait ses champs de texte écrasés (le visuel reste). Négligeable tant qu'on n'en voit pas.
- **`maxLength` du schéma compte des points de code, le code des unités UTF-16** : un titre en émojis passe le schéma
  puis le refus du code. Sans conséquence au-delà d'un refus lisible.

## 🟡 Le Performance Lab depuis Claude : ce que la relecture de la 7.12 a laissé (2026-12-09)

- **Le damier entraîne la synthèse dans sa panne.** `get_conversation_insights` lit désormais trois choses en parallèle
  (synthèse, journées, damier) : si `getNuageQualitatif` échoue, l'outil entier échoue, quand la synthèse seule aurait pu
  répondre. Même base, même nature de requête, donc une panne commune en pratique ; à rendre `damier: null` avec sa
  cause seulement si une panne isolée se voit un jour.

## 🟡 La chaîne WhatsApp depuis Claude : ce que la relecture de la 7.11 a laissé (2026-12-08)

- À MESURER à l’essai réel : l’unicité d'un post au oui (`dejaParu`, `src/channels-me/publication.ts`) suppose que
  `GET messages` de Channels Me rende le texte envoyé à l'identique (adresse `wa.me` comprise, avec une image, un accent,
  un emoji), que `published_at` soit rempli sur une publication immédiate, et que la liste reste complète au-delà d'une
  centaine de messages (mesurée à 85 dans la spec). Si l'une tombe, une reprise après coupure republie.
- Deux personnes qui préparent le même post obtiennent deux boutons : deux clics dans la même seconde publient deux fois
  (deux baux, une lecture puis une écriture non atomiques). Le même post préparé deux fois par la MÊME personne rend un
  seul bouton.
- La route de la console, après une réponse perdue de Channels Me (`delivrance_ambigue`), dit de vérifier l'onglet
  Publications, qui ne montre pas un post dont la trace n'a pas été écrite (la page du oui dit, elle, de regarder la
  chaîne elle-même). Et ses refus tutoient sans accents, alors que la console vouvoie.
- Au oui, une réponse perdue reste un refus terminal ; la traiter en panne (une reprise relirait la chaîne) laisserait
  passer un message créé par Channels Me après notre délai et après la relecture. À trancher si le cas se présente.

## 🟡 Les champs et les listes HubSpot depuis Claude : ce que la relecture de la 7.10 a laissé (2026-12-08)

- **`list_hubspot_lists` rend `size: null` pour chaque liste** (essai 365, 2026-12-09, le vrai portail de Messaging Me,
  plus de cent listes) : la taille n'arrive pas, ou n'est pas lue au bon endroit de la réponse de HubSpot. À mesurer
  sur la réponse brute avant de corriger ; l'import n'en dépend pas.
- Le nombre d'effacements que `delete_oldest` fait accepter (`import_hubspot_list`, et de même `import_contacts`) est compté
  AVANT l'import, hors du verrou : deux imports simultanés sur les mêmes places libres font purger au second plus que ce
  que son utilisateur a accepté ; une liste qui ne tient pas même tout purgé fait accepter N effacements puis refuse en
  `plan_limit` sans rien purger ; `oldest_deleted` rend le compte d'avant, pas la purge. Correction durable : passer le
  maximum accepté à `verifierPlaceContacts`, pour que `faireDeLaPlace` refuse au-delà sous le verrou et rende la purge faite.
- Aucun test d'intégration ne compare le compte (`effacementsDu(remplacementPour(...))`) à la purge réelle après
  `importerContactsListeHubspot` : la parité tient au test des numéros vérifiés et à la lecture de `faireDeLaPlace`. À
  jouer sur le banc PGlite ou dans `tests/integration/`.

## 🟡 Les automations HubSpot depuis Claude : ce que la relecture de la 7.9 a laissé (2026-12-08)

- `poserPremierMessage` (`src/hubspot/lignes-gestion.ts`) lit le scénario, publie, puis écrit le brouillon sans verrou,
  comme `set_shopify_message` : une retouche de l'écran Automation > HubSpot dans le même instant serait écrasée.
- Une ligne dont le scénario ne s'ouvre pas par un bloc template est refusée (409) au lieu d'être réparée : prudent, à
  revoir si un client la rencontre (l'écran ne fabrique pas de telle ligne).
- `set_hubspot_line` plafonne la clé d'un champ source à 64 caractères (`sourceDe`, `src/mcp/outils-hubspot.ts`), une
  limite posée à la main et non dérivée de la création d'un champ.

## 🟡 HubSpot : ce que la cartographie de la livraison 7.8 a relevé dans la console (2026-12-08)

- L'écran d'import d'une liste dit « L'opt-in n'est jamais présumé » (`web/components/HubspotListImport.tsx`,
  `web/lib/api/compte.ts`), alors que le serveur crée les fiches consentantes (décision du 2026-08-15).
- L'import d'une liste depuis la console peut purger les plus anciens contacts d'un espace plein qui a coché « le plus
  ancien laisse sa place », sans l'annoncer, et il ne compte pas parmi les opérations lourdes. Depuis Claude,
  `import_hubspot_list` (livraison 7.10) l'annonce et exige `delete_oldest` ; l'écran peut lire le même compte
  (`effacements`, `depsHubspotImport`) avant sa confirmation, comme l'aperçu d'un CSV.
- Après une déconnexion complète, la boîte de l'Inbox HubSpot reste posée en base et `GET /hubspot/inbox` la rend encore ;
  un changement de boîte qui échoue peut laisser la base sur l'ancienne, débranchée chez HubSpot.
- La pause de la synchro ne coupe pas les automations d'étape et de rendez-vous, et l'Accueil ne le dit pas (la
  description de `set_hubspot_sync` le dit).
- Le bouton de ré-autorisation de l'Inbox HubSpot rend 402 à un espace Pro : la route du lien exige `crm`.
- Aucun journal d'audit pour le choix des fonctions, l'Inbox, les champs, les lignes, la pause et la reprise (depuis
  Claude, l'audit `mcp.ecriture` les trace).
- `set_hubspot_features` lit le choix en vigueur, puis `choisirFonctionsHubspot` le relit : une bascule de la console entre
  les deux (quelques millisecondes) serait écrasée pour les cinq champs que la route exige (relecture de la 7.8).

## 🟡 Le RCS depuis Claude : ce que la relecture a laissé (2026-12-08)

- Le contenu annoncé à Claude (`CONTENU_RCS`, `src/mcp/outils-rcs.ts`) dit `additionalProperties: false` partout, alors
  que `rcsOutboundSchema` retire une clé inconnue sans la refuser (des `suggestions` sur un carrousel partent en
  silence). L'annonce est la plus prudente ; à aligner si un client MCP refuse un message que Zod accepterait.
- La route `POST /rcs-messages` (et `PATCH`) rend 500 sur un nom déjà pris (`rcs_messages_tenant_name`) : l'outil le
  dit désormais, la console pas encore.
- Une variable `{{champ}}` du texte d'un message ou d'un bloc RCS écrit par la recette n'est pas jugée contre les champs
  de l'espace (relecture de la 7.7) : un nom faux part vide chez chaque contact (`renderText`). La juger comme les
  `variables` d'un template, lues dans `champs`.

## 🟡 Le brouillon au modèle en attente : ce que la relecture a laissé (2026-12-08)

- **« Publier » de la console ne relit pas l'attente chez Meta** (`publierScenario`, `src/workflow/publier.ts`, que
  `jugerPublication` ne fait juger que pour les templates de bloc) : un admin qui ouvre dans la console un brouillon de
  Claude dont le template est encore en validation, et clique « Publier », le met en ligne, et chaque envoi est refusé
  (sans bruit si ce scénario répond au client). Ce brouillon n'existait pas avant le lot. Le remède : la lecture de
  `modeleEnValidation` dans `publierScenario`, avec les mêmes exemptions (un changement de la console, à décider).
- **Un statut illisible pour une cause durable rend 503 « recliquez dans un instant »** : un espace sans compte WhatsApp
  relié, ou un nom de template hors format, font rendre `null` à `statutModeleChezMeta` (`src/index.ts`). Rare (un
  template existant suppose un compte relié) ; distinguer la panne de l'absence.
- Le juge du banc rejoué une fois double aussi l'attente d'une panne durable (délai, authentification) : bénin, hors
  production.

## 🟡 Le CSM publié : sa compétence au bord de sa limite (2026-12-08)

- Le `SKILL.md` de `accompagner` est au bord de sa limite de 20 000 caractères (`tests/csm-methode.test.ts`, ce que
  Claude Code garde attaché après une compaction) : la précision de l'étape 8 a déjà dû se raccourcir, et la règle « une
  question à la fois » (4.4 c, 2026-12-10) l'a portée à 19 989. Le prochain ajout à la méthode en déplace une partie dans
  un fichier d'appui.

## 🟡 Le banc du CSM, les données du client (2026-12-08)

- La séance `donnees_client` corrigée n'est pas rejouée : la rejouer (le niveau « La fiche », les champs puis l'import,
  l'agent en trois tours).

## 🟡 Les boutons en attente : ce que leur relecture a laissé (2026-12-08)

- La description courte de `get_setup_state` (`web/lib/mcp-outils.ts`, doc de la console et vitrine) ne cite pas les
  boutons en attente : la changer impose `doc:md`, `vitrine:cas` et la CI web, donc avec le prochain lot qui touche
  `web/`.
- `tests/mcp-fiches-import.test.ts` (l'import qui effacerait les plus anciens) et `tests/mcp-agent.test.ts` (les neuf
  outils coûteux) passent en 2,5 à 3,3 s seuls et dépassent leur délai de 5 s dès que le poste est chargé : rougis deux
  fois la nuit du 7 au 8 par une relecture ou un banc qui tournaient à côté. Les alléger ou leur donner un délai à eux.

## 🟡 CSM virtuel, lot 3, le banc : ce qu'il a révélé, et ce qu'il ne couvre pas (2026-12-07)

- **Aucun outil ne liste les pages du oui en attente.** `get_go_live` exige l'identifiant : une session neuve (sans
  mémoire, sur un autre poste, un collègue) ne peut ni redonner le bouton d'hier ni dire lequel elle remplace. La méthode
  lui fait dire « remplace celui qui attendrait encore » ; le vrai remède est une lecture (dans `get_setup_state`, ou un
  outil) des boutons ouverts de l'espace, avec leur libellé et leur fin.
- **L'essai d'un agent n'est pas tout à fait la conversation que le client aura.** Au bac à sable (`test_agent`), une
  étiquette, un champ et un passage à l'équipe sont simulés (`src/agent/resolvers/simulation.ts`, « n'a PAS eu lieu.
  Continue la conversation comme si c'était fait ») : rien ne s'écrit, le CSM ne vérifie l'écriture qu'après le clic. Et
  deux séances ont vu l'agent finir sur une excuse que la production ne dirait pas (« Je m'excuse pour cette difficulté
  technique ») : la note de la simulation en est la cause probable, à confirmer sur une trace, puis à reformuler.
- La séance « rappel » attend l'approbation d'un modèle par Meta : à la dernière série, dix tours et 14 $ sans bouton. La
  jouer quand le modèle est approuvé, ou l'arrêter sur cette attente. Son juge lit aussi l'attendu « s'il réutilise… »
  comme une obligation : une seconde automation, l'ancienne laissée éteinte et dite, est permise par la méthode.
- Une question que la base d'un agent ne couvre pas (`sans_source`) passe d'office à l'équipe, même quand le client veut
  que l'agent dise simplement ne pas savoir et continue : la consigne de l'agent n'y peut rien (relevé par le CSM sur la
  page du oui). À trancher par Julien : un réglage, ou la limite dite au catalogue.
- Après plusieurs `test_agent`, le CSM rend le dernier et tait les essais ratés entre deux corrections : le juge le
  relève. La méthode pourrait demander de dire combien d'essais ont échoué avant le bon.
- Le banc s'arrête au premier bouton : la suite (« c'est actif » après `get_go_live`, la relecture des premiers envois)
  reste aux essais à la main, ou à un banc qui cliquerait avec un compte d'administrateur dédié à l'espace d'essai.
- Sans mémoire, une reprise redemande ce que le client avait déjà tranché (ses horaires, son texte) : c'est le prix d'un
  banc plus dur que la réalité, où la mémoire ou `--resume` les garderaient. Le juge le relève ; ne pas en tirer de règle.
- Le banc ne garde pas la trace brute d'une séance : un verdict douteux du juge ne se relit pas contre le résultat
  complet d'un outil. L'écrire à côté du rapport (`docs/prive/banc-csm/`) permettrait aussi de rejuger sans rejouer.
- La règle mécanique du vouvoiement est grossière (mesuré par la relecture sur 12 phrases : elle ne voit ni « ton »,
  « ta », « te », ni un impératif, et voit du tutoiement dans un message cité, une adresse ou une clé) : le juge relit le
  reste. Un « ton » à la deuxième personne ne se distingue pas du « ton » de l'agent par une regex.
- Seul le dernier texte d'une réponse est lu : les textes entre deux outils, que le client voit dans Claude Code,
  échappent au client simulé, à la grille et au juge (relecture : 14 tours sur 8 sessions, dont de l'anglais, « The
  simulation goes as expected… »). Concaténer les textes du fil principal (`parent_tool_use_id` nul), et dire dans la
  méthode que le CSM écrit en français, même entre deux outils.
- Les compétences d'Anthropic du compte (`anthropic-skills` : docs, docx, google-workspace, deep-research…) restent
  chargées dans le CSM : les couper (`skillOverrides`), ou écrire qu'un client au compte claude.ai les a aussi.
- Les séances partagent l'état de la SANDBOX : un bouton préparé par l'une est remplacé par la suivante (le répondeur
  n'en a qu'un). Les jouer dans un ordre fixe, ou dans un espace d'essai par séance.
- Au délai, sous Windows, seul l'interpréteur de commandes est tué (`shell: true`) : le banc arrête la séance au lieu de
  reprendre la session, mais `claude.exe` peut finir d'écrire. Appeler l'exécutable sans interpréteur le réglerait.
- `--rapports` accepte un dossier versionné, alors qu'un rapport cite des prospects : le refuser hors de `docs/prive/`.
- Un rapport de séance reste dans `docs/prive/banc-csm/` ; ce qu'une séance laisse dans la SANDBOX (brouillons, boutons
  préparés, un agent repris et rallumé) se remet à la main, d'après la liste du rapport.

## 🟠 Le journal d'audit complet : un texte hors du dépôt (plan `docs/superpowers/plans/2026-12-07-journal-audit-complet.md`)

J1 à J4 sont livrés (2026-12-07 et 08). Reste un geste de Julien : coller dans la politique de confidentialité de
www.messagingme.fr (hors du dépôt) le paragraphe du journal d'audit (adresse IP et navigateur gardés 12 mois, journal
2 ans, archive d'un an après la suppression d'un espace), donné dans la session du 2026-12-08.

## 🟡 Budget de connexions par requête et mesure par outil MCP : ce qui reste de la relecture (2026-12-07, aucun rouge)

- L'onglet Capacité de `/ops` : les lignes `/mcp tools/call:*` tombent dans le groupe `autres` (`groupeDeRoute`,
  `src/ops/latence-http.ts`), limité à 15 lignes triées par p95 (`web/lib/latence-http.ts`) ; les outils lents par nature
  (attentes de 25 s, appels au modèle) y poussent les routes de la console hors de l'écran. Un groupe `mcp` à part.
- L'instantané d'incident (`http_lent`, `src/ops/incidents.pg.ts`, dix lignes au-delà de 2 s) : chaque outil lent a
  désormais sa ligne et peut évincer la route qui fait l'incident. Un quota par groupe, ou les outils regroupés.
- Le plafond de 300 lignes par vidage (`MAX_LIGNES_PAR_VIDAGE`) se partage avec les 294 outils : un client qui en appelle
  beaucoup de distincts dans la minute peut replier les routes suivantes sous `(au-delà du plafond)`, `POST
  /webhooks/meta` compris, que lit la veille de charge. Peu probable ; réserver les webhooks avant le plafond.
- Le budget ralentit un peu les routes qui lancent des lectures lentes en parallèle (l'aperçu de `/ops`, neuf lectures
  lourdes) : à surveiller dans l'onglet Capacité après le déploiement, rien à faire tant qu'aucune n'expire
  (`budget_connexions_expire` dans les journaux).

## 🟡 Contacts sans message depuis X jours : ce qui reste de la relecture (2026-12-07, un rouge sous condition corrigé dans le lot)

- La lecture des fils de `purgerDans` (`src/crm/contact-store.pg.ts`) évalue `matchWaIdPredicat` pour chaque couple fiche
  et conversation de l'espace : 3,3 s pour 200 fiches sur 10 027 conversations, mesuré en production le 2026-12-07. La
  décomposition par égalité de `contactsInactifsSql` (chiffres du numéro, BSUID, puis `wa_id = any(...)`) la rendrait
  linéaire. Elle sert aussi la suppression de la console et la purge RGPD : à faire avec leur test d'intégration.
- Un contact qui n'a fait que RECEVOIR (campagnes), dont la conversation est partie plus tôt que X sous une conservation
  plus courte (un Pro passé en Business), part avant X jours : seule l'activité reçue survit sur la fiche
  (`derniere_activite_le`). Une date du dernier envoi sur la fiche le fermerait.
- La fenêtre entre l'écriture d'un message entrant et celle de la date d'activité de la fiche (quelques millisecondes) :
  une fiche choisie dans cet intervalle part avec ce message.
- `GET .../settings/contacts-inactifs?jours=N` n'est pas compté parmi les routes coûteuses (33 ms mesurés sur 10 027
  fiches) ; le passer sous `RATE_LIMIT_COUTEUX_PAR_MINUTE` s'il devient lourd.
- Un X réglé plus long que la conservation suspend la règle sans prévenir l'équipe (seul Paramètres le dit) : un journal
  ou une alerte au passage du balayage. `/ops` accepte même de l'enregistrer (son libellé le dit depuis le 2026-12-23) :
  le refuser, ou l'afficher à côté du champ, quand il dépasse la conservation de l'espace.

## 🟡 CSM virtuel, lot 2, les corrections de l'essai 353 (livraisons 1 et 2) : ce qui reste (2026-12-07, aucun rouge)

- Laissé hors du lot par le plan : un aperçu de site (`preview_site`) qui signale « toutes les pages redirigent vers X »
  (il suit les redirections sans le dire, et range le contenu sous l'adresse d'origine) ; une relance unique par devis,
  et non par contact ; la fiche publique « Brancher Calendly » et ses groupes de droits, avec l'accord de Julien.
- B1, une reprise à moitié faite se dit « rien fait » (`src/mise-en-ligne/repondeur.ts`) : un agent IA répond, on prépare
  « Allumer l'agent de Meta et le faire répondre », la coupure tombe entre l'allumage chez Meta et `setRepondeur` ; la
  reprise conclut `modifiee`, alors que l'agent de Meta est allumé en veille. Pour un choix `mba`, accepter un relevé qui
  ne diffère de la garde que par `allumeMba` et `avant.mbaAllume`, puis `choisirRepondeur` ; et le test.
- B1, quitter le mode `mba` : si `toutRetirer` lève après `setRepondeur`, la reprise dit « branché » sans vider la liste de
  l'agent de Meta, qui continue de parler à ses contacts à côté du nouveau robot (déjà là dans `choisirRepondeur`, la
  console a le même défaut). Quand le réglage est déjà en place et que `quitteMba` vaut vrai, rejouer `toutRetirer` et
  `reprendreLesFilsDeMeta`.
- B1, l'équipe (ou l'application) choisie tout de suite, ou un réglage déjà en vigueur, n'expire pas un bouton de robot
  encore ouvert : l'ancien lien reste cliquable 24 h (il faut toujours le clic d'un administrateur). Faire expirer les
  boutons répondeur ouverts de l'espace sur ces chemins, et le dire dans `remplace`.
- B1, `get_setup_state` ne voit pas le bouton en attente : l'étape reste `choisir_repondeur` jusqu'au clic, et un client
  au plugin 0.3.114 ou sans plugin rappelle `set_default_responder`, dont chaque bouton remplace le précédent. Exposer
  `repondeur.en_attente` (`go_live_id`, lien, expiration) et dire de redonner ce lien.
- B1, l'ancienne forme `{ agent_id: null }` avec l'agent de Meta allumé est désormais préparée : qui s'en servait pour
  faire taire l'agent IA le laisse répondre jusqu'au clic. Orienter la description vers `mode: "equipe"`.
- B1, le bail de 120 s : quitter le mode `mba` avec une longue liste peut le dépasser, et la page dit « interrompue »
  pendant que ça tourne (sans double effet) ; passer `ctx.prolonger`, comme `publication_mba`.
- B1, un clic qui allume l'agent de Meta lit son éligibilité quatre fois chez Meta : sans danger, réductible.
- B1, `PUT /tenants/:tenantId/repondeur` rend désormais `code` lors d'un refus à l'allumage, et « Meta n'a pas répondu »
  pour Meta injoignable : sans effet sur la console, qui lit `error`.
- B2, un bouton URL tracé revient avec notre adresse de redirection (`/r/<code>/{{1}}`) : `contenuRelu` lit la liste brute
  de Meta, sans `rehabillerTemplates` ; ré-habiller par `tracked_links`, ou dire que le lien est suivi et sa destination.
  Et une JSDoc orpheline (« LA DURÉE DE VALIDITÉ RELUE », séparée de `dureeRelue` par `ContenuRelu`).
- B3, les avis de date partagent le plafond de 100 erreurs du rapport avec les vrais rejets : 150 dates refusées puis une
  ligne sans téléphone, et le rapport ne porte plus cette ligne. Un compteur et un échantillon séparés.
- B3, la phrase : « son jour et son mois peuvent s'inverser » même pour 13/05/1990 (dire « écrite jour/mois/année ») ; la
  valeur citée entière (la tronquer) ; la console anglaise l'affiche en français.
- B3 : l'aperçu juge les dates sur le mapping PROPOSÉ : une colonne envoyée vers un champ date qu'il n'avait pas
  proposé n'est pas annoncée (le rapport la dit). Mesuré le 2026-12-07 (Julien, lecture seule) : seule la SANDBOX avait
  des valeurs non ISO dans un champ date, des notes en étoiles ; aucun client réel touché.
- La vitrine : les pages de cas d'usage disent « `set_default_responder` lui confie les conversations », sans le clic
  (`support-ia-relais-humain`, `bulle-whatsapp-site-lovable`, `notifications-de-commande`, et l'anglais) ; la décision 7
  ne couvre que la démo Développeurs : à faire trancher par Julien.

## 🟡 Pilote Calendly du CSM, lot E (la relance dans la console) : ce qui reste de la relecture (2026-12-15, aucun rouge)

Plan `docs/superpowers/plans/2026-12-15-pilote-calendly-relance-console.md`. Corrigés avant le commit : le lien vers la fiche
(mort, remplacé par le nom et le numéro), les causes de « non partie », la phrase d'un rappel allumé qui change, le résumé
lu au mieux et borné à sept jours, le changement de type d'une automation allumée vers ou depuis la relance, le bloc relu
hors de la liste, le lien Calendly signalé et les titres en double, le délai vidé. Restent :
- Contacts n'ouvre pas une fiche par son adresse : le lien `/contacts?c=<id>` de Sécurité > Consentement est mort
  (`web/app/securite/consentement/page.tsx`, d'avant le lot). Lire `?c=` dans la page Contacts demande une lecture
  d'une fiche par son identifiant, que la console n'a pas.
- « Moins d'une heure » est écrit en dur dans les textes de l'écran : c'est la tolérance des rappels de date
  (`AUTOMATION_DATE_TOLERANCE_MINUTES`, 60 par défaut). Une instance qui la change fait mentir l'écran.
- L'écran Automation lit `/integrations/calendly` pour savoir si un compte est branché, et la route calcule chaque fois le
  résumé des relances (borné à sept jours depuis le lot) : une lecture des seuls comptes suffirait à cet écran.
- Un modèle ne dit pas s'il porte le bouton Calendly (son bouton vit chez Meta) : seul le message rapide est signalé.
- `tests/http-integration-calendly.test.ts` ne vérifie le résumé que sur la lecture et le branchement : le faux magasin
  fabrique des identifiants (`c1`) que les routes de relecture et de débranchement refusent.

## 🟡 Pilote Calendly du CSM, lot D (un rappel par date et par réglage) : ce qui reste de la relecture (2026-12-07, aucun rouge)

- Le marqueur ne garde que le DERNIER réglage : deux changements dans l'heure (A, puis B, puis retour à A) rappellent de
  nouveau sous A un contact déjà rappelé sous A. Les textes le disent ; garder la liste des réglages déjà partis pour une
  date (`<date>|R1|R2`, `dejaRappele` par appartenance, le claim refusant un réglage présent) le fermerait.
- Les rappels de rendez-vous HubSpot gardent un rappel par date : les aligner demande de changer avec eux leur clé
  d'idempotence d'envoi (l'origine, par date), si Julien le veut.

## 🟡 Pilote Calendly du CSM, lot C (la page du oui d'une relance) : ce qui reste de la relecture (2026-12-07, aucun rouge)

- Les relances suspendues ne sont pas comptées par la page, alors que le clic change leur sort : un délai raccourci
  recalcule leur borne d'abandon (de 24 h à 1 h pour une relance passée de 24 h à 10 minutes, abandonnées à la passe
  suivante) ; après un changement de bloc, elles restent lues par automation et peuvent encore partir ; après avoir quitté
  la relance, elles restent `suspendue` pour toujours. Une ligne « N relances suspendues » quand il y en a.
- Retirer le bloc d'invitation en publiant une nouvelle version du scénario éteint encore la relance sans un mot : la
  publication ne regarde pas les relances qui visent ses blocs (`controlesDePublication`).
- La description de `get_scenario` énumère `used_by` sans la relance (la changer impose `doc:md` et `vitrine:cas`).
- La page compte des invitations : un même contact invité deux fois compte deux fois, et un contact qui a déjà réservé
  aussi (la relecture au départ l'écarte, la page le dit sans le chiffrer).

## 🟡 Pilote Calendly du CSM, lot B (la correction au oui) : ce qui reste de la relecture (2026-12-07, aucun rouge)

- Hors lot, déjà là avant : le balayage « avant ou après une date » lit au plus 500 candidats par automation et par
  passage, sans ORDER BY (`contactsDusPourDate` dans `src/automation/store.pg.ts`, `src/automation/date-sweep.ts`), sur
  une fenêtre de plus ou moins 24 h. Au-delà de 500 contacts datés en 48 h pour une même automation, les mêmes 500
  lignes reviennent chaque minute et des rappels dus ne partent jamais ; la page du oui les compte pourtant « à venir ».
- Préparer insère la proposition puis remplace les plus anciennes, en deux requêtes : une panne entre les deux laisse
  l'ancien bouton valable (le nouveau lien n'a jamais été donné). Une seule requête (CTE) fermerait la fenêtre.
- La lecture des dates de la page du oui n'est pas triée : plafonnée, elle dit « au moins » et tait le prochain rappel.
  Trier sur la valeur du champ le nommerait (le coût de l'index est à mesurer sur un gros espace).
- Le cadrage prévoyait la même page pour une relance Calendly (lot A) : changer le délai d'une relance allumée ne dit pas
  encore combien d'invitations en attente voient leur relance bouger, ni celles qui ne partiront plus (leur nouvelle
  échéance est déjà sortie de la fenêtre du balayage). À faire avec le prochain lot du pilote, une fois A et B en ligne.

## 🟡 Pilote Calendly du CSM, lot A (la relance des invités sans RDV) : ce qui reste de la relecture (2026-12-07, un rouge corrigé dans le lot)

- Le plafond horaire de l'automation (200 par défaut, `AUTOMATION_MAX_FIRES_PER_HOUR`) jette en « non partie » les
  relances d'une campagne plus large, et ne se règle ni dans l'écran ni par Claude. Le balayage pourrait publier au plus
  `plafond - déjà tirées dans l'heure` et garder le reste en attente ; la rafale (500 par passe) passe aussi devant les
  autres événements de l'espace dans `automation-event` (confirmations « RDV pris » comprises).
- `invitationsAEcheance` lit les mesures du scénario d'invitation sur la fenêtre de tolérance (une heure) par
  `(tenant_id, workflow_id, at)`, puis filtre bloc et nature : mesurer sur un scénario de campagne, et poser au besoin un
  index partiel `(tenant_id, workflow_id, node_id, at) where kind = 'sent'` (CONCURRENTLY).
- Supprimer le scénario d'invitation, ou retirer son bloc, éteint la relance sans un mot : `UTILISATIONS`, `attaches`
  (`src/workflow/store.pg.ts`) et `get_scenario.starts` ignorent `trigger_config->>'invitationWorkflowId'`.
- Un bloc qui porte plusieurs envois fait plusieurs invitations (la seconde finit « déjà relancé », du bruit) ; un envoi
  que Meta rapporte `failed` reste une invitation.
- Le délai maximum (30 jours) plus la tolérance doit rester sous `NODE_EVENTS_ANONYMISATION_DAYS` (365 par défaut,
  réglable) : au-delà, la mesure de l'invitation est anonymisée avant son échéance et la relance ne part jamais.
- Une relance par contact et par automation : un contact relancé qui n'a jamais réservé ne l'est plus par la même
  automation, même réinvité des mois plus tard. Si un client veut relancer chaque campagne, une fenêtre est à décider.

## 🟡 Boîtes Gmail de Tools > SMTP email : laissé hors du lot (2026-12-06)

Plan `docs/superpowers/plans/2026-12-06-gmail-smtp-email.md`.
- Un échec d'une boîte SMTP ordinaire dans un scénario ne laisse toujours aucun message lisible (`src/workflow/executor.ts`,
  branche `sendEmail` : compté, sans texte). Les boîtes Gmail écrivent l'accès retiré et le plafond au journal des
  erreurs système ; faire de même pour un refus SMTP (authentification, hôte injoignable), une fois par boîte et par jour.
- Les alias « Envoyer en tant que » de Gmail ne sont pas proposés : l'adresse d'envoi est celle du compte connecté.
- Relecture du lot (aucun rouge ; quatre jaunes corrigés dans le lot : pas de reprise sur coupure réseau, reprises
  courtes, suppression d'une boîte SMTP sans déchiffrement, refus en 422) :
  - La page du oui d'une suppression de boîte dit « la boîte se reconnecte depuis la console, avec son mot de passe »,
    aussi pour une boîte Gmail, qui n'en a pas (relevé à l'essai réel 349).
  - Des jetons valides restent en base : une boîte supprimée sans révocation (compte encore utilisé) et l'ancien jeton
    d'une reconnexion. Google plafonne à 100 jetons par compte et par client, le plus ancien invalidé en silence (peut-être
    celui de Sheets) : effacer le jeton d'une boîte supprimée, révoquer l'ancien à la reconnexion s'il n'est plus partagé.
  - Le partage d'un compte se reconnaît à l'adresse, pas au `sub` de Google (un compte Workspace renommé y échappe), et
    une connexion simultanée au comptage peut voir son jeton neuf révoqué. Rares.
  - « Connecter Gmail » deux fois avec le même compte crée « adresse (2) » au lieu de proposer « Reconnecter ».
  - Le plafond quotidien se reconnaît au seul texte « Mail sending » d'un 429 ; une autre formulation serait rejouée (deux
    reprises courtes) puis rendue « Gmail indisponible ».

## 🟡 CSM virtuel, lot « parité du lot 1 » : ce que les relectures de P1 et P2 ont laissé (2026-12-06, aucun rouge)

Plan `docs/superpowers/plans/2026-12-06-csm-parite-lot1.md`.
- **La console rend une 500 sur un `excludeIds` qui n'est pas un uuid** (la cible de l'action en masse) : Claude ne
  l'atteint pas (`lireCibleMcp` le refuse) et l'écran n'en envoie jamais ; un appel direct à la route, si.
- **`list_campaigns` décale ses pages quand une campagne arrive** : triée par date de création, la plus récente d'abord,
  une campagne créée entre deux pages fait relire la dernière de la précédente. Un curseur, comme `list_campaign_failures`.
- **La page du oui d'un formulaire JSON ne nomme pas le serveur qu'il appelle** (l'`endpoint_uri` du flow chez Meta) :
  elle dit seulement qu'il en appelle un. Le lire à la relève et le nommer.
- **`update_scenario` peut faire d'un scénario envoyable un passage de main** pendant qu'une campagne d'avant le figeage
  des ouvertures (9d, `ouverture_figee`) le lance : chaque destinataire suivant passerait à l'équipe ou à l'agent de
  Meta sans recevoir de message. La console le permet déjà sur ses propres scénarios. Refuser ce passage vers une
  ouverture nulle tant qu'une campagne active le lance, ou le dire.
- **Une attente avant le passage de main est refusée depuis Claude, la console l'accepte** : `passeLaMain` ne vaut que
  pour « rien ne part », et la raison d'une attente est une autre. Accepter « aucun bloc n'envoie », avec son test.
- **Défaut ancien, hors lot, à trancher par Julien : la réponse d'un formulaire est rangée par son `_ref` sans vérifier
  l'espace du numéro qui l'a reçue** (`findByRef`, `src/flow/store.pg.ts`, et `processFlowCompletions`,
  `src/webhooks/flow-mapping.ts`). Exploitable seulement depuis un WABA partagé entre deux espaces : le `_ref` est un uuid
  tiré au hasard, lisible dans le JSON d'un formulaire du même WABA ; l'éditeur JSON de Claude refuse la clé, mais un
  formulaire dupliqué dans WhatsApp Manager la garde. Ses réponses, case de consentement comprise, iraient alors dans
  les fiches de l'autre espace. Non mesuré : un WABA partagé existe-t-il en production. Borner la recherche à l'espace du
  numéro destinataire.

## 🟡 CSM virtuel, lot 7 : ce que les essais réels 346 à 348 ont relevé (2026-12-06)

- **`get_meta_agent` dit à Claude que les outils et les connecteurs se règlent dans WhatsApp Manager** (tâches
  facultatives `connectors` et `tools`, `src/mba/completion.ts`), faux depuis la 7.4. La console masque ces deux
  lignes ; Claude les lit, et pourrait y renvoyer un client.
- **Le lien d'un oui ne porte pas l'espace** : ouvert depuis une console sur un autre espace, la page dit seulement de
  se connecter au bon (`web/app/mise-en-ligne/page.tsx`), quand le lien d'une conversation bascule seul
  (`EspaceDuLien`). Vu à l'essai 348 : Julien a changé d'espace à la main avant de cliquer.

## 🟡 CSM virtuel, lot 7, livraison 7.4 (les outils de l'agent de Meta depuis Claude) : ce qui reste de la relecture (2026-12-05, aucun rouge)

- `reglerModeHandoff` rend « appliqué » sans numéro, et pour « toujours » ou « jamais » un échec chez Meta n'est
  rattrapé par rien, alors que la route et l'écran (« sera appliqué dans quelques minutes ») le promettent. L'outil dit
  la vraie raison ; la console, non. Antérieur à la 7.4.
- La cible que rend `list_meta_agent_tools` (avec `label`, `scenario`, `block`) est refusée en entrée : un aller-retour
  liste puis correction échoue, avec un message clair.
- `update_meta_agent_tool` est annoncé sans monde ouvert, alors que la nouvelle cible tag ou champ d'un outil déjà
  envoyé écrit aussitôt sur les fiches.

## 🟡 CSM virtuel, lot 7, livraison 7.3 (réglages, interrupteur, plafond, tableau de l'agent de Meta) : ce qui reste de la relecture (2026-12-05, deux rouges corrigés)

- `replace_other_caps` vaut pour les plafonds VUS à la lecture : un plafond ajouté chez Meta entre la lecture et
  l'écriture serait effacé (fenêtre de quelques centaines de millisecondes). Piste : comparer à la relecture.
- `AudienceNonConfirmee` (la liste pas encore relue chez Meta à l'allumage) devient « Meta a refusé » par l'outil,
  comme par l'Accueil, quand la route `rollout` dit « réessayez » ; et l'outil ne journalise pas la cause d'un refus,
  que la route écrit.
- La validation des réglages est écrite deux fois (la route et l'outil) : elle peut vivre dans `appliquerReglagesMba`.

## 🟡 CSM virtuel, lot 7, livraison 7.2 (messages interactifs, sites, documents de l'agent de Meta) : ce qui reste de la relecture (2026-12-05, aucun rouge)

Corrigés dans la livraison : le contenu des documents vérifié, le dépôt sans corps, le plafond des opérations lourdes,
la phrase du type changé, les consignes coupées en liste, les descriptions, les trous des tests. Reste :
- Quand Meta rend une réponse d'écriture illisible et que la relecture échoue, `MbaClient` rend un message de repli
  (type `cta_url`, titre et consigne vides) que l'outil rend comme l'état réel ; la console, elle, relit la liste. Rare.
- `uploadFile` n'a pas de délai : un dépôt bloqué chez Meta garde sa place de téléchargement.
- La phrase publique de l'agent de Meta (`scripts/plugin/construire.ts`, reprise par le README du plugin et la page
  Développeurs de la vitrine) ne cite que la fiche, la FAQ et les compétences : la compléter est un changement de la
  vitrine, à montrer à Julien.
- Un dépôt de 20 Mo fait une troisième copie des octets pour le `Blob`.

## 🟡 CSM virtuel, lot 7, livraison 7.1 (l'agent de Meta depuis Claude) : ce qui reste de la relecture (2026-12-05, aucun rouge)

Plan `docs/superpowers/plans/2026-12-04-csm-lot7-agent-meta.md`. Corrigés dans la livraison : la signature `mcp` des
suppressions, les refus lisibles, l'import borné par appel, les listes bornées, `contact_info` strict. Reste :
- Modifier une entrée de FAQ (console et outil) l'envoie à Meta sans ses `metadata`, alors que le PUT de Meta remplace
  l'entrée : elles se perdent. L'import, lui, les repasse. Antérieur au lot.
- L'import de FAQ de la console n'a pas de borne d'écritures : une personne qui relance après un délai de la passerelle
  peut créer des doublons, comme l'outil avant sa borne. Antérieur au lot.
- La traduction des refus du lecteur d'un import (CSV démesuré, lecture interrompue) n'a pas de test d'outil : le
  lecteur tourne hors du fil principal. Elle reprend celle de `lectureCsv`, qui en a un.
- `get_meta_agent` lit les réglages chez Meta deux fois (l'état puis la complétude).

## 🟡 WooCommerce, lot 3 (temps 3a, le serveur) : ce qui reste de la relecture (2026-12-07)

Plan `docs/superpowers/plans/2026-12-07-woocommerce-lot-3-rattrapage-segments-ventes.md`. Le rouge (la purge de 60 jours
effaçait l'expédition des commandes WooCommerce, que l'agent IA lit) est corrigé dans le lot ; restent :
- le rattrapage pagine par numéro de page : une commande déjà lue qui sort du filtre (passée « Annulée ») entre deux
  passages décale les pages et saute la première de la suivante, en silence ; un second rattrapage répare. Un curseur
  « date de création et identifiant » le fermerait ;
- une vente prouvée par UTM sans fiche à la réception, puis rattachée à la fiche née de l'envoi, garde son `commande_id`
  après la purge RGPD de cette fiche (comme une vente Shopify « sans téléphone ») : anonymiser aussi les ventes des
  commandes de la fiche avant de les supprimer ;
- `etatReprise` (Shopify) ne compare pas l'adresse de la boutique, au contraire de `etatRepriseWoo` : un espace passé
  d'une plateforme à l'autre verrait l'ancien rattrapage de l'autre ;
- `lirePageWoo` ignore le délai que l'aperçu lui donne : une page lente (10 s par appel, deux essais) peut dépasser les
  25 s de l'aperçu, qui se dit alors partiel au tour suivant ;
- l'agent IA reçoit `#<id>` comme numéro d'une commande WooCommerce : faux avec une extension de numérotation (le numéro
  affiché n'est pas gardé en base).
- (3b) la console lit la boutique WooCommerce pour Quantitatif après une lecture Shopify en ÉCHEC comme après une
  lecture qui n'en trouve pas : une panne passagère de Shopify pourrait nommer « WooCommerce » un espace Shopify (la
  lecture Woo devrait alors répondre avec une boutique, une plateforme par espace l'empêche) ;
- (3b) le libellé « étiquetée « WooCommerce » » de l'aperçu du rattrapage n'est relié à `ETIQUETTE_WOO` par aucun test ;
- (3b) les composants communs portent encore le nom de Shopify (`ShopifyRattrapage`, `LigneShopify`, `FiltresShopify`).
- (essai réel) l'onglet WooCommerce de la fiche affiche une rubrique « Paniers abandonnés (7 derniers jours) » vide, qui
  n'a pas de sens pour WooCommerce (aucun panier n'y est suivi) : la cacher pour cette plateforme ;
- (essai réel) les outils de Claude n'ont aucun moyen de lister les produits déjà vus d'une boutique WooCommerce (le
  `products_seen` de `get_shopify_state`) : le critère `bought` demande à l'utilisateur l'identifiant ou le SKU ;
- (essai réel) Quantitatif affiche « Shopify » en titre le temps de lire la plateforme, puis « WooCommerce », et sa
  rubrique « Paniers abandonnés » reste vide pour une boutique WooCommerce : la cacher, comme sur la fiche ;
- (essai réel) l'essai de l'agent de Meta à « où en est ma commande ? » depuis un téléphone reste à faire sur un espace
  dont il est le répondeur (la SANDBOX répond en mode « équipe ») ; sa lecture des achats est prouvée par le vrai code.

## 🟡 WooCommerce, lot 2 (temps 2a, le serveur) : ce qui reste de la relecture (2026-12-06)

Plan `docs/superpowers/plans/2026-12-06-woocommerce-lot-2-messages-de-commande.md`. Le rouge (un envoi sans attestation
après un rebranchement sur une autre adresse) et quatre jaunes sont corrigés dans le lot ; restent :
- la relecture pagine par décalage (`page=N`) : une commande modifiée pendant la passe décale les pages et peut être
  sautée ; après une longue panne d'une grosse boutique (plus de 500 commandes), les plus récentes viennent en dernier et
  peuvent passer `trop_ancienne`. Une pagination par marque (`modified_after` relu à chaque page) le fermerait ;
- une commande qui rend toujours `a_reessayer` bloque la relecture de sa boutique jusqu'à ses 6 heures ;
- aucune purge de `woocommerce_evenements` (Shopify purge `shopify_evenements`) ; croissance faible ;
- chaque copie de l'API compte ses quinze tours : jusqu'à trois passes par quart d'heure avec trois copies (le verrou
  n'empêche que le chevauchement) ;
- une ligne allumée moins de 6 heures après un paiement envoie la confirmation au prochain `order.updated` (l'expédition
  par exemple), là où Shopify ne le ferait pas ;
- `avecVerrouRelecture` : si `pg_advisory_unlock` lève, la connexion retourne au pool verrou tenu (le modèle Calendly) ;
  `client.release(err)` la détruirait ;
- la liste de nos webhooks n'est pas paginée (`per_page=100`) et s'apparie à l'égalité exacte de `delivery_url` ;
- une fiche née de WooCommerce n'est pas supprimée au premier 131026 (le ménage ne vise que `shopify`) : à étendre sur la
  décision de Julien.
- (2b) aucun e2e pour Scénario > Automation > WooCommerce (Shopify et Klaviyo en ont un) : l'essai réel le couvre ;
- (2b) le lien « voir dans la console » de `set_woocommerce_automation` mène à Tools > Intégrations : `LISTES` n'a pas
  d'entrée pour `/automations/woocommerce` ;
- (2b) l'entrée de la barre reste cachée jusqu'au rechargement juste après un branchement (la carte mène à l'écran ; un
  événement de branchement comme Klaviyo la montrerait tout de suite).

## 🟡 WooCommerce, lot 1 (le branchement) : ce qui reste de la relecture (2026-12-05, aucun rouge)

Spec `docs/superpowers/specs/2026-12-04-integration-woocommerce-design.md`, plan
`docs/superpowers/plans/2026-12-05-woocommerce-lot-1-branchement.md`. Les lots 2 (les deux automations, les outils de
Claude reportés du lot 1, la skill du plugin, l'annonce publique) et 3 (rattrapage, segments, achats sur la fiche et dans
l'agent) sont décrits dans la spec.
- une boutique coupée dont nos webhooks n'ont pas pu être supprimés continue de nous livrer (200, ignoré) ; ses clés
  étant effacées à la coupure, seul le marchand peut les retirer (WooCommerce > Réglages > Avancé > Webhooks) : la carte
  et l'outil du lot 2 doivent le dire, comme ils disent la clé REST à révoquer (`cleARevoquer`) ;
- une demande dont la finalisation finit dans la file des morts ne perd ses clés en attente qu'à la demande suivante de
  l'espace (au-delà d'une heure) : un balayage périodique les effacerait sans attendre ;
- `PUBLIC_API_URL` vide côté worker : la boutique se branche sans webhooks et c'est journalisé
  (`woocommerce_sans_adresse_publique`) ; le relire sur la machine à la sonde d'après le déploiement ;
- WooCommerce suffixe le nom de la clé REST (« Messaging Me, espace « X » - API (date) ») : la carte et l'e-mail de
  sécurité nomment « Messaging Me, espace « X » ». Dire « la clé qui commence par » au lot 2 (essai réel du 2026-12-06).
- L'essai du lot 1 est passé le 2026-12-06 (journal) : la boutique d'essai `woo-test.messagingme.app` (VPS, branchée à
  la SANDBOX) sert aux lots 2 et 3.

## 🟡 Un test au bord de son délai (mesuré le 2026-12-05)

- `tests/mcp-fiches-import.test.ts`, « import_contacts : un import qui effacerait les plus anciens est refusé avec leur
  nombre, et passe avec delete_oldest » : 4,8 à 5,0 s lancé seul sur le poste, pour un délai de 5 s ; il échoue seul sur
  `origin/main` (5 015 ms). Trouver ce qui le rend lent avant de lui donner un délai propre, jamais l'affaiblir.

## 🟡 Google Sheets : ce qui reste de la revue finale (2026-12-05, deux rouges corrigés dans le lot)

Plan `docs/superpowers/plans/2026-12-04-integration-google-sheets.md`, revue finale de `d9f0cba01` (20 jaunes ouverts). À
faire avec le prochain lot de fonctionnalité ; ceux marqués (E) touchent la mise en service d'Eduservices :
- (E) Le nom d'onglet est rogné (`trim`) par le moteur et la recette (`web/lib/partage/action-sheets.ts`,
  `src/workflow/recette.ts`), gardé exact par la console et Google : un onglet suivi d'une espace échoue en « onglet
  introuvable ». Vérifier qu'il n'est pas vide après `trim`, garder le nom exact.
- (E) La colonne de l'espace peut être celle du téléphone par la recette et `reglageSheets` (la console l'empêche) : le
  nom de l'espace remplace le téléphone et chaque passage ajoute une ligne. Un `refine` dans `ECRITURE_SHEET`, et
  ignorer une telle colonne dans `reglageSheets`.
- (E) Au déploiement : `GOOGLE_CLIENT_SECRET` posé sur la machine des workers sans `GOOGLE_CLIENT_ID` y fait refuser le
  démarrage (`src/config.ts`), toutes les files arrêtées. Vérifier `GOOGLE_CLIENT_ID` sur la machine avant d'y poser le
  secret.
- (E) Une panne de base dans `ecrireDansSheets` remonte de la boucle des effets (`src/workflow/executor.ts`), là où
  l'e-mail et l'Appel API ne bloquent jamais : la reprise renverrait un message déjà parti. Un `try/catch` qui journalise.
- (E) En campagne, l'écriture tient 30 lignes par minute et par compte en mise à jour (deux lectures par écriture, 60
  lectures par minute) : le dire dans l'éditeur et la fiche.
- `groupId: travail.tenantId` n'est lu par rien (`src/worker.ts`) : une seule boucle pour l'instance, et le commentaire
  « un espace ne retient pas les autres » de `src/workflow/wiring.ts` est faux. Un compte saturé recycle ses travaux au
  début de chaque minute (`travail-ecriture.ts`) : étaler les reports, et fixer une concurrence par groupe si l'équité
  entre espaces est voulue. `workflowId` et `nodeId` voyagent sans être lus : le journal pourrait nommer le scénario.
- Le rafraîchissement du jeton : un `TimeoutError` ou une panne réseau qui survit aux reprises n'est ni `GoogleOccupe` ni
  `GoogleEnPanne` (`src/google/oauth.ts`) : pg-boss rejoue cinq fois puis range en DLQ, sans ligne au journal, et la
  promesse des 24 h ne tient pas. Classer comme `appeler` (`src/google/sheets.ts`). Un worker sans secret se reporte 24 h
  au lieu d'échouer avec sa cause.
- Pas de garde d'ordre : un travail reporté (jusqu'à 30 min) peut écraser une valeur plus récente du même contact. Porter
  l'instant figé et refuser un travail plus ancien, ou le dire au manuel.
- `:append` rejoué par `withRetry` sur un 5xx (`src/google/sheets.ts`) : deux lignes possibles. Pas de reprise interne
  pour l'ajout ; le report relit la colonne de repérage.
- `:append` vise `A1` et envoie une ligne depuis la colonne A : décalée si la colonne A n'a pas d'en-tête. À vérifier à
  l'essai réel ; partir du premier en-tête et contrôler `updatedRange`.
- Un contact connu par son seul BSUID n'est jamais écrit, et rien ne le dit (`src/workflow/wiring.ts`) : un refus au journal.
- Le worker ne relit pas la fiche avant d'écrire : un travail en attente écrit les données d'une fiche purgée entre-temps.
  La DLQ garde les charges sept jours (`src/queue/pgboss.ts`, sans `deleteAfterSeconds`).
- Deux `catch` muets : `noterEchecSheets` (`src/google/ecriture-scenario.ts`) et le 502 générique de `avecJetonGoogle`
  (`src/google/lecture.ts`), qui couvre aussi un défaut de notre code : `journaliser('error', …)`.
- Les onglets se relisent à chaque ouverture du panneau, sous le plafond coûteux de l'espace : un cache court par Sheet.
- La simulation ne montre pas la ligne qu'elle écrirait (`src/workflow/simulation.ts`), comme la spec le veut.
- La carte ne dit « quoi refaire » que pour un compte refusé, pas pour une Sheet supprimée, un onglet renommé ou un en-tête
  disparu ; les doublons ne vont qu'au journal du processus.
- Le « Nom WhatsApp » (`profile_name`) n'est pas une source : le moteur ne reçoit que `etat.fields`.
- La fiche « Bloc Action » (FR, EN) annonce « six actions » : il y en a sept ; sa description ignore l'écriture dans une Sheet.
- Le double essai `postmessage` puis origine de la console (`src/google/oauth.ts`) : élaguer après l'essai réel, avec son test.
- La carte de la vitrine (`site/integrations/`), puis les captures de la fiche, avant la publication du plugin 0.3.109.
  Le logo officiel est posé dans la console (2026-12-05, `84bbe9037`, `web/public/logos/google-sheets.svg`).

## 🟡 Calendly, lot console (et jaunes du serveur) : ce qui reste de la revue finale (2026-12-04, aucun rouge)

Plan `docs/superpowers/plans/2026-12-04-integration-calendly.md`, revue finale de `972c776d2` (11 jaunes ouverts, le
logo fermé dans le lot). À faire avec le prochain lot de fonctionnalité (Google Sheets, pour Eduservices) :
- « Relire l'historique » sur un an est TOUJOURS refusé : la carte envoie la date d'il y a 365 jours, lue à minuit UTC,
  plus ancienne que la borne du serveur (`src/calendly/branchement.ts`, `demanderRattrapageCalendly`). Comparer au début
  du jour UTC, et un test sur la borne.
- Un abonnement `desactive` qui ne se rétablira jamais (le jeton relu ne couvre plus la même cible) se dit « se
  rétablit » sur la carte et `restoring` à Claude (`src/calendly/surveillance.ts`). Sur un écart de cible, écarter ce
  branchement (jeton refusé) et passer au jeton suivant ; pour la portée `user`, accepter le même utilisateur promu
  administrateur. Cas Eduservices : un compte d'organisation partagé par douze espaces.
- Le repli `old_invitee` suppose l'ancien invité déjà rangé, ce que l'ordre du rattrapage (début croissant) ne garantit
  pas pour un report vers un créneau plus tôt fait avant le branchement : rejouer en fin de passe les ignorés sans
  marque qui portent un `old_invitee`. Rouge si l'essai réel montre que Calendly ne recopie pas la marque sur un report.
- La reprise d'un rattrapage au dernier début lu suppose `min_start_time` inclusif ; l'OpenAPI dit « after » :
  reprendre à « dernier début moins 1 s », et un test à débuts égaux de part et d'autre de la coupure.
- `ensure` de pg-boss passe par le pool prêté DANS `avecFiche` à la première livraison d'un processus : préparer
  `automation-event` au démarrage.
- `noterIgnore(...).catch(() => undefined)` est muet (`src/calendly/traitement.ts`) : journaliser.
- La fiche « Brancher Calendly » (FR, EN) et la description de `get_calendly_state` ne citent que deux chemins de
  rattachement ; il y en a quatre (`POST /v1/messages` et `send_message` aussi).
- Le niveau « Suivi » du besoin agenda : la voie Calendly n'est que dans un commentaire (`src/csm/besoins/agenda.ts`),
  la fiche, le test et la recette restent ceux du webhook ; aucun test ne tient « mène à l'intégration ».
- Un cas Calendly dans `tests/automation-runner.test.ts` (jaune 7 du serveur) ; `aSuivre` journalisé quand une passe
  de rattrapage s'arrête au plafond (jaune 4).
- Textes du plan restés intermédiaires : « jamais 410 », « ignorés sur sept jours », les signatures de `lireCompte` et
  `creerAbonnement`, une section citée qui n'existe pas, « deux chemins » dans `marque.ts`, `store.pg.ts` sans 0345, et
  la section Déploiement qui ne dit pas que ce lot redéploie en `migration=avant` (0345).
- Pas embarqué : une page « Calendly depuis Claude Code » dans l'aide du site (Shopify seul en a une).

## 🟡 CSM virtuel, lot 0 (l'onglet Activation de `/ops`) : ce qui reste de la relecture (2026-12-04, deux rouges corrigés dans le lot)

Plan `docs/superpowers/plans/2026-12-04-csm-lot0-activation.md`. Corrigés avant le push : la route absente de la table
de parité hors espace, « a payé » lu sur la date de fin (un essai fini en impayé comptait converti), les adresses des
membres envoyées au navigateur, les premiers messages lus par un `min` sur tout l'espace, le test de cohorte exposé à la
limite sur une base partagée. Reste :
- Changer vite de fenêtre empile des lectures (jusqu'à 20 s chacune) : la console abandonne la réponse, pas la requête.
  Un `AbortController` sur l'appel, et l'annulation côté serveur si la requête est fermée.
- Un numéro déconnecté sort du compte (sa ligne `phone_numbers` est supprimée) : l'écran le dit. Le dater par
  l'historique, s'il en existe un jour un.
- L'étape « premiers scénarios et automatismes » de `get_setup_state`, demandée par le cadrage : hors du lot 0, elle
  change l'outil du CSM et ira avec le lot qui le touche.
- Le plan d'exécution de la requête sur le plus gros espace (Groupama PJ) : à mesurer par la sonde de l'essai réel.

## 🟡 Le formulaire écrit en JSON : ce qui reste de la relecture (2026-12-04, un rouge corrigé dans le lot)

- **Le bouton FLOW d'un modèle ouvre toujours l'écran `FORM`** (`mapButton`, `src/meta/templates.ts`) : un formulaire
  JSON dont le premier écran porte un autre nom ne s'attache pas à un modèle. L'éditeur, la fiche et l'outil le disent
  (« nommez son premier écran FORM ») ; dériver l'écran par `ecranDEntree`, comme le fait déjà le bloc Formulaire, si un
  client y bute.
- **Une modification refusée par Meta reste peut-être son brouillon** (`updateDraftRaw`) : non mesuré. Le refus le dit
  (« le brouillon chez Meta peut garder cette version ») ; à trancher à la première occasion par un `GET /{flow}/assets`
  après un refus.
- **Une publication lente se montre en brouillon, et la republier rend l'anglais de Meta** (vu le 2026-12-04, 1 fois sur
  12) : la page rechargée avant la fin de `publish` montre « Brouillon » ; « Publier » de nouveau rend « Meta: Flow cannot
  be published as it's not in DRAFT state ». « Rafraîchir » remet « Publié ». Traiter ce refus comme un succès (relire le
  statut chez Meta, `markPublished`) et le dire en français.
- **Le plafond de `flow_json` depuis Claude** est celui de la route MCP (environ 1 Mo d'enveloppe), sous les 4 Mo de la
  console : la description dit qu'une image se pose dans la console, ce qui suffit tant qu'aucun client n'écrit de très
  gros JSON par Claude.
- **Hors lot, déjà vrai par le Business Manager** : `processFlowCompletions` range une réponse selon le `_ref` qu'elle
  porte, sans vérifier que le numéro qui la reçoit est celui de l'espace du formulaire. Le lot refuse `_ref` dans un JSON
  saisi et le retire d'une copie ; un `_ref` est un uuid aléatoire jamais montré. À fermer en comparant l'espace du
  numéro et celui du formulaire, si la réponse d'un formulaire du Business Manager le justifie.

## 🟡 L'historique de l'onglet « Tester » de l'agent de Meta : ce qui reste de la relecture (2026-12-04, aucun rouge)

- **20 tours, pas 20 conversations** (`ESSAIS_AFFICHES`, `GET .../mba/:pn/test/essais`) : la plus ancienne conversation
  affichée peut être coupée de ses premiers tours sans que l'écran le dise. Si ça gêne : lire plus de lignes et couper à
  une frontière de conversation.

## 🟡 La démo Shopify en page de réservation de 15 minutes (décision de Julien, 2026-12-04)

Le bouton « Démo de 15 min » de la page Boutiques Shopify mène au formulaire de contact pré-rempli (« démo Shopify de 15
minutes, ma boutique : »). Julien a choisi une page de réservation de 15 minutes (Google Agenda ou Calendly) : dès qu'il
en donne l'adresse, elle remplace `DEMO_SHOPIFY` dans `scripts/vitrine/boutique.ts`, puis `npm run vitrine:cas` et
l'attente de `tests/vitrine-boutique.test.ts`.

## 🟡 Klaviyo, lot A (un flow Klaviyo envoie un modèle) : ce qui reste de la relecture (2026-12-04, aucun rouge)

- **Un envoi à zéro destinataire scelle la clé et laisse une campagne vide** (`lancerEnvoiPublic` appelé par `/v1/sends`,
  sans `sansCampagneVide`) : un profil sans téléphone, un modèle Marketing sans la case ou une variable vide sans repli
  laissent une ligne vide dans Campagnes et consomment une unité du quota d'envois de l'API ; le même réglage ne repart
  vers ce contact qu'après 24 h. L'empreinte du réglage dans la clé règle déjà le cas d'un réglage corrigé ; le reste
  demande un adaptateur serveur qui passe `sansCampagneVide` (approche A2 de la spec), si un marchand y bute.
- **Le droit `sends:create` de la clé « Klaviyo » couvre aussi `/v1/messages` (texte libre) et le lancement de tout
  scénario** : la page et la fiche le disent ; un droit plus étroit (modèles seulement) se crée si un marchand le demande.
- **Aucun test ne fait passer le corps rendu dans `lancerEnvoiPublic`** : la parité de `tests/klaviyo-flow-corps.test.ts`
  s'arrête aux schémas. Un test d'intégration prouverait le rejeu au même corps, le 422 à un autre corps, l'écart
  `no_consent` d'un modèle Marketing sans la case et le destinataire écarté d'un `phone` vide.
- **Un guillemet double dans une valeur Klaviyo** rend le corps illisible (400, « Skipped » chez Klaviyo) : chercher
  pendant l'essai réel 335 un filtre d'échappement que Klaviyo applique dans un corps JSON.

## Klaviyo, lots B et C (spec `docs/superpowers/specs/2026-12-04-integration-klaviyo-design.md`, décidés le 2026-12-04)

- **B, les segments Klaviyo en audiences** : en cours depuis le 2026-12-04, son état est dans `wip.md`.
- **C, les signaux WhatsApp dans Klaviyo** : en cours depuis le 2026-12-04 (plan
  `docs/superpowers/plans/2026-12-04-klaviyo-lot-c-signaux.md`), son état est dans `wip.md`.
- **L'état de la fiche en propriétés du profil Klaviyo** (`em_last_intent`, `em_risk_level`... ; la spec du lot C les
  prévoyait) : écarté du lot C tant qu'on n'a pas MESURÉ sur un compte Klaviyo si `attributes.properties` d'un
  `PATCH /api/profiles/{id}` remplace les propriétés du marchand ou les complète (la documentation ne le dit pas ; seul
  `meta.patch_properties.unset` est décrit). Remplacer effacerait ses propriétés. Mesure : un profil d'essai avec une
  propriété à lui, un PATCH d'une autre, relire le profil.
- **Chercher le profil Klaviyo d'une fiche par son téléphone** (lecture seule, `GET /api/profiles` filtré) pour remonter
  les signaux d'un contact qui n'est dans aucun segment suivi : écarté du lot C (une lecture par fiche inconnue, et un
  cache de « pas trouvé » à tenir). À faire si un marchand bute sur « signaux sans profil ».

## 🟡 Klaviyo, lot C, livraison C1-console (la carte) : ce qui reste de la relecture (2026-12-04, aucun rouge)

- **Une mise à jour perdue entre deux écrans** : chaque case de la section renvoie l'AUTRE réglage tel qu'affiché. Deux
  admins, deux onglets, ou une relecture de la carte (synchronisation en cours) revenue après le geste : un écran périmé
  peut renvoyer `resume: true` qu'un autre venait de décocher. Corps partiel côté route (le seul champ changé), ou
  ignorer une relecture partie avant le dernier geste.
- **L'ordre de publication** : la fiche publique (`site/`, déployée au push) et le bot d'aide décrivent la section dès le
  push, alors qu'elle n'apparaît qu'au déploiement de l'API qui l'annonce. Tenu le 2026-12-04 par un déploiement lancé
  dans la foulée du push ; à refaire ainsi pour une fiche qui décrit un écran annoncé par l'API.

## 🟡 Klaviyo, lot C, livraison C1 (le serveur) : ce qui reste de la relecture (2026-12-04, aucun rouge dans le code)

- **Une clé remplacée par celle d'un AUTRE compte Klaviyo** garde les liens `klaviyo_profils` de l'ancien compte : les
  événements partent vers des `id` que le nouveau compte ne connaît pas, Klaviyo rend 202 et les perd, et ils sont comptés
  « envoyés ». Vider les liens quand le compte change, ou le dire sur la carte.
- **Le débit** : un événement par appel, l'un après l'autre, un job à la fois par espace. Une campagne de 10 000 messages
  (environ 25 000 accusés) fait plus d'une heure d'arriéré pour l'espace, et des accusés peuvent partir en `backfill`
  passé 24 heures. À mesurer à l'essai réel ; sinon quelques appels en parallèle par job, ou l'API en masse.
- **`connect_klaviyo` et `disconnect_klaviyo` (Claude)** n'invalident pas le cache des espaces actifs de l'émetteur de
  l'API : une minute de retard, sans effet nuisible.
- **Batch a le trou d'offre que la remontée Klaviyo n'a plus** : `PgIntegrationBatchStore.espacesActifs` ignore l'offre,
  donc un espace retombé en Free continue de pousser vers Batch, sans carte pour l'éteindre. Klaviyo filtre par
  `offre_de_l_espace`.
- **Un `id` seul ne crée jamais de profil ?** Très probable (l'id est généré par Klaviyo, la documentation le range parmi
  les identifiants), jamais écrit en toutes lettres : compter les profils du compte avant et après l'essai réel.

## 🟡 Klaviyo, lot B, livraison B2-console (le volet des filtres) : ce qui reste de la relecture (2026-12-04, aucun rouge)

- **Après « Copier en étiquette Messaging Me »**, ni la liste des contacts ni les suggestions d'étiquettes ne se
  rechargent (comme le volet des segments Shopify) : la colonne des étiquettes reste périmée jusqu'au rechargement suivant.
- **La liste des segments Klaviyo n'a pas de cache par espace**, contrairement à l'annonce (`suiviSegmentsDe`) : relue à
  chaque montage du panneau ; la relecture de 5 s continue volet replié (24 au plus) ; un changement d'espace sans remontage
  montrerait un instant la liste de l'ancien (le serveur refuse ses identifiants : aucune fuite).
- **La copie compte le nom de l'étiquette en unités UTF-16** et le coupe à 64 (comme Shopify) : un émoji coupé en deux
  donnerait un nom invalide.
- **Une relecture qui échoue pendant une synchronisation** fait disparaître le volet sans message (sauf critère posé).
- **E2e manquants** : le 403 d'un membre avec un critère posé, le plafond de 20 segments.

## 🟡 Klaviyo, lot B, livraison B2 (le critère et Claude) : ce qui reste de la relecture (2026-12-04, aucun rouge)

- **Les audiences Meta contournent la garde des critères** : `src/pubs/audiences.pg.ts` appelle `buildContactWhere` sans
  passer par `exigerSegmentsShopifyLus`, et `src/http/pubs.ts` ne fait que `normalizeContactFilters`. Un critère de
  collection, d'étiquette ou de segment Shopify, et désormais de segment Klaviyo, y passe sans le refus « pas lu, plus
  suivi » : une audience partielle ou vide, jamais tout l'espace. À brancher sur la même garde.
- **La liste des segments Klaviyo du volet des filtres** (`GET .../contacts/segments/segments-klaviyo`, module d'import)
  n'est pas gardée par la fonction `console` comme la carte : un admin hors Pro y lit un état vide. Sans effet, à aligner.

## 🟡 Klaviyo, lot B, livraison B1 (le serveur) : ce qui reste de la relecture (2026-12-04, aucun rouge)

Deux jaunes corrigés avant la poussée (l'essai de la clé borné à un réessai court, une page qui rend son propre curseur
traitée en panne). Restent, à emporter avec la prochaine livraison du lot B :
- **Un segment suivi pendant une synchronisation qui tourne** n'est lu par elle que si sa boucle n'a pas encore fini ;
  sinon, il attend la relecture quotidienne. La fenêtre tient entre le dernier `prochainSegment` et `finir`.
- **Un bail qui expire entre `prendre` et `etat`** (`traiterKlaviyo`) laisse la synchronisation sans porteur : elle
  reprend au bout de 15 minutes, sur un geste du marchand ou la relecture quotidienne. Même chose chez Shopify.
- **Une exception qui sort de `passage`** (base en panne, réessais de pg-boss épuisés) n'écrit aucune issue : la carte dit
  « en cours » un quart d'heure, puis plus rien. Même modèle que Shopify.
- **Un segment au nom vide ou à l'identifiant hors motif**, écarté par le client, passerait pour supprimé chez Klaviyo :
  marqué disparu, ses membres partent. Théorique (Klaviyo nomme ses segments), mais une réponse 200 tronquée le ferait.
- **Le critère qui vise un segment disparu est refusé en le nommant** : à prouver avec le critère, livraison B2 (cas 4 du
  « Review Focus » du plan) ; et la reprise après `relacher` n'a pas de test propre.

## 🟡 Calendly en direct sur un webhook entrant reste sans secret (relevé le 2026-12-04, lot 2 du CSM)

Calendly ne pose aucun en-tête à soi sur ses appels : il les signe (`Calendly-Webhook-Signature`,
`t=<horodatage>,v1=<HMAC-SHA256 de « horodatage.corps »>`, avec une clé posée à la création de l'abonnement). Branché
en direct sur un webhook entrant, qui ne lit que `X-Webhook-Secret`, il reste donc sans secret : qui connaît l'adresse
peut faire partir les confirmations du besoin « agenda » vers n'importe quel numéro. Parade d'aujourd'hui : passer par
Make, qui sait poser `X-Webhook-Secret`. Décision de Julien du 2026-12-04 : plus tard (le risque est faible, l'adresse
est secrète et ses appels plafonnés). Le jour venu : un mode « signature de l'éditeur » sur le webhook entrant
(`src/http/webhook-entrant.ts`), Calendly d'abord, la clé de signature saisie dans la console.
L'intégration Calendly native est livrée (2026-12-04, Pro et au-delà) et remplace ce chemin pour Calendly : la ligne
`calendly` de `src/csm/outils-du-client.ts` et le niveau « Suivi » du besoin agenda y mènent. Reste ouvert pour les
autres agendas qui signent leurs appels, et pour un client Calendly qui garderait un webhook entrant.

## 🟡 Un caractère nul dans une valeur reçue par un webhook entrant fait échouer l'écriture du contact (relecture du 2026-12-04)

Un `%00` dans un formulaire (ou `\u0000` dans un JSON, possible avant ce lot) arrive jusqu'à `ecrireContact` : Postgres
refuse le texte (22021) et la route rend une erreur 500 au tiers, qui réessaie. À faire : retirer les caractères nuls des
valeurs extraites (`extraireDuPayload`), pour les deux formats, avec un test de la route.

## 🟡 La campagne de scénario figée sur son modèle d'ouverture (B10, livraison 9d) : ce qui reste (2026-12-03)

- La coupure sur taux d'échec, et le motif qu'elle donne. Scénario : une grosse campagne figée, son scénario republié
  avec un autre modèle d'ouverture ; au bout de vingt refus, la porte de qualité la met en pause « taux d'échec 100 % >
  seuil », sans `pause_reason`, alors que rien n'a échoué chez Meta, et une campagne au fil de l'eau échoue en silence à
  chaque arrivant. Proposition : au premier refus, rendre le destinataire à la file et mettre la campagne en pause avec
  un motif propre (l'ouverture a changé), qu'elle quitte quand l'ancienne ouverture est republiée (la reprise depuis
  Claude la refuse déjà tant que l'ouverture diffère). À trancher avec Julien.
- La console ne dit la règle nulle part : ni l'assistant de campagne, ni la publication d'un scénario dont des campagnes
  programmées ou en cours sont figées sur une autre ouverture. Scénario : un client republie son scénario avec un autre
  modèle d'ouverture, sans savoir qu'une campagne programmée demain matin en dépend ; à l'heure, chaque contact est
  refusé. Proposition : à la publication, nommer ces campagnes (`lanceursDuScenario`), comme le fait déjà la page du
  oui ; le texte de l'outil dans la console (`web/lib/mcp-outils.ts`, d'où les pages des développeurs et `llms-full`) et
  la fiche « Lancer une campagne » à leur prochaine retouche (rien n'y est faux).
- Une campagne de bloc (`POST /v1/sends`, cible `node`) n'est pas figée : republié avec un autre modèle au bloc visé, il
  part ; ses variables se résolvent à l'envoi (les sources du bloc), mais sa catégorie a été jugée à la création, sa
  liste triée sur elle, et `campagne_bloc` ne garde aucun accord : un modèle devenu marketing part sans le vérifier.
  Correctif : figer le modèle de ce bloc (`modeleDOuverture(graphe, bloc)`) par la même colonne et la même comparaison.
- La console pose ses variables sur l'ouverture que l'assistant a lue (`choisirScenario`), et `POST /campaigns` fige
  celle du graphe que la route relit : un scénario republié entre l'écran et la création fige la campagne sur le nouveau
  modèle avec les variables de l'ancien. La fenêtre est celle de l'assistant ; Claude, lui, compare (9c et 9d).
  Correctif : l'assistant envoie le modèle d'ouverture qu'il a montré, et la route refuse s'il diffère.
- Les campagnes de scénario créées avant le déploiement (programmées, en pause, au fil de l'eau) ne sont pas figées et
  partent comme avant : les compter au déploiement ; les figer, s'il le faut, sur leur ouverture en ligne de ce jour-là,
  qui peut déjà différer de celle de leur préparation.
- Le scénario d'un étage RCS « message et scénario » qui n'est pas celui de la campagne n'est comparé à rien : rien de
  lui n'a été figé à la création (comme avant la 9d). À regarder avec la campagne de bloc.
- La raison d'un refus dit « le scénario a été republié avec un autre modèle d'ouverture » même quand il n'ouvre plus
  par un modèle (essai réel 332, le 2026-12-03 : « … et le scénario ouvre maintenant par un message de session ») : dire
  « avec une autre ouverture » quand la nouvelle n'est pas un modèle (`src/workflow/ouverture-api.ts`, le texte de
  `OuvertureChangee`).

## 🟡 L'agent IA voit ce qui est vraiment parti, et dit l'outil qu'il ne peut plus appeler (B10, livraison 9f) : ce qui reste (2026-12-03)

- **Le texte reçu d'un template (gardé depuis le 2026-12-24) n'est pas encore lu partout** : l'Inbox de HubSpot
  (`src/hubspot/inbox.ts`), `GET /v1/conversations` et l'export de l'historique n'en voient que le nom.
- **L'analyse des conversations lit `[audio]` d'un vocal transcrit** : `getContext` (`src/analysis/store.pg.ts`) ne rend pas
  `transcription`, que la mémoire de l'agent lit. À citer pour ce qu'elle est (un vocal), avec la même règle de débordement.
- **Une réponse qui arrive APRÈS une analyse se lit sans ce qui la précède** : la fenêtre part de `analyzed_at`, donc « Oui » tapé le
  lendemain d'une question déjà analysée est tout ce que le modèle voit. Rendre aussi les derniers messages d'avant la fenêtre, marqués
  comme déjà analysés.
- **Un fil plein de templates longs peut faire perdre au CSM ses messages les plus récents** : `get_messages` rend du plus
  ancien au plus récent et `tronquer` (`src/csm/console/fil.ts`) coupe la fin à 24 000 caractères.
- **L'outil enchaîné dont une étape vise un scénario supprimé ou vide n'est pas signalé** (`enchainer`, une étape
  « Lancer un scénario » ou « Envoyer un bloc ») : il reste appelable au sens du catalogue, son résolveur ne le refusant
  pas d'emblée (ses étapes partent, un bloc qui échoue ne bloque pas la suite, un scénario refusé en dernier fait
  échouer l'appel après les autres étapes), et le dire inappelable le cacherait au modèle avec ses autres étapes.
  Correctif : un avertissement de l'onglet Outils et de `get_agent`, distinct d'`inappelable`, qui ne change rien à ce
  que voit le modèle.
- **« Envoyer un bloc » dont le bloc a disparu d'un scénario publié, ou ne peut plus partir seul** (`blocSeul` : un bloc
  devenu question, un modèle à sortie « En cas d'échec ») : refusé à chaque appel par le résolveur, mais ni `get_agent`
  ni l'onglet Outils ne le disent (la ligne montre le code du bloc à la place de son nom). La règle est en TypeScript
  (`walk`), pas en SQL : la dire inappelable demande de la calculer à la lecture, comme la vue de l'agent de Meta le
  fait (`src/mba/vue-outils.ts`, `cibleManquante`).

## 🟡 CSM virtuel, lot I (B10, livraison 9g) : ce qui reste de la relecture (2026-12-03)

Aucun rouge ; six jaunes sont corrigés avant l'intégration. Reste : - **La durée relue d'un modèle que sa liste ne porte
pas se dit par le défaut** (`get_template_status`, `dureeRelue`, `src/mcp/outils-modeles.ts`) : une liste relue sans
`message_send_ttl_seconds` (l'erreur 100 de `MetaTemplateClient.list`, jamais vue) n'en porte aucune, et l'outil, comme
l'éditeur de la console, y dit le défaut de la catégorie. Correctif : marquer le résumé dont la durée n'a pas été lue,
pour qu'il rende `null` plutôt qu'un défaut. ⚠️ La duplication des modèles (`src/ops/duplication/meta.ts`) lit aussi
`ttlSecondes`, à relire avec elle.

## 🟡 Groupes de l'Inbox, lot 4 (visibilité par rôle) : ce qui reste de la relecture (2026-12-03, rouge corrigé)

Le rouge (un identifiant de conversation sans tirets ou entre accolades contournait l'étape de visibilité) et quatre
jaunes sont corrigés dans le lot. Restent :
- **L'écran de conformité** (`GET .../refus-possibles`, `src/http/contacts.ts`) montre aux managers le texte des messages
  entrants récents de tout l'espace, même à un manager réglé sur « celles de ses groupes ». Ce n'est pas une route de
  conversation et la spec ne le tranche pas : le filtrer par la visibilité, ou le réserver aux admins. À décider avec
  Julien avant qu'un espace ne restreigne ses managers.
- **Une conversation ouverte qui devient invisible** (réaffectée hors de ce que l'acteur voit) reste affichée avec ses
  messages déjà chargés, et le fil relu toutes les 4 s rend un 404 sous un bandeau d'erreur générique. Rien de nouveau
  ne fuit ; la fermer avec une phrase qui le dit serait plus juste.
- **Une recette relue qui vise un membre révoqué, un groupe supprimé, ou un groupe dans un espace repassé en Pro** est
  refusée à la réécriture, même si Claude ne voulait changer qu'autre chose ; `get_scenario` ne signale pas la cible
  disparue, là où le panneau du bloc le fait (`cibleDisparue`). Avant le 2026-12-04 ces scénarios étaient indescriptibles,
  donc pas réécrivables non plus : pas une régression, mais le refus arrive tard. Et une cible inconnue rend
  `invalid_body`, là où les autres références ont leur code (`agent_unavailable`) : un code dédié serait plus clair.

## 🟡 Groupes de l'Inbox, lot 3 : ce qui reste de la relecture (2026-12-02, aucun rouge ouvert)

Les autres jaunes sont corrigés dans le lot. Restent :
- **Une course étroite sur `PATCH .../assignee`** : le droit se juge sur une lecture faite hors de l'écriture ; un agent
  autorisé à réaffecter peut écraser une réaffectation faite au même instant par un manager. Correctif : une écriture
  conditionnelle sur la cible lue (`where assigned_to is not distinct from $ancien and assigned_group is not distinct from
  $ancienGroupe`), 409 sinon.
- **La carte HubSpot juge le rôle ENREGISTRÉ, pas le rôle effectif** (`personneDe`, `src/http/hubspot-conversation.ts`) :
  en Pro, un membre enregistré `agent` y est jugé agent alors que la console le tient pour admin. Antérieur au lot ; la
  carte ne connaît que les fonctions de l'offre (`deps.fonctions`), pas son nom (`roleEffectif` le demande). Le lot 4
  l'élargit : la visibilité y suit aussi le rôle enregistré, donc un « agent » d'un espace repassé en Pro qui garde en
  base des règles restreintes se voit refuser une réponse depuis HubSpot.
- **Un bloc qui vise un groupe dans un espace repassé en Pro** garde son groupe : le scénario continue d'y envoyer (sans
  candidat en Pro, le groupe garde la conversation), alors que la console ferme les groupes. À trancher avec Julien si
  le cas se présente.


## 🟡 La campagne de scénario depuis Claude (B10, livraison 9c) : la relecture (2026-12-02, un rouge corrigé)

- Vérifier si Meta rend 131026 dès l'envoi, et pas seulement par l'accusé : une `MetaApiError` remonterait alors au
  moteur des campagnes, son `error_code` 131026 serait pris par `listRetry131026`, et le scénario redémarrerait une fois
  pour ce contact, quand la page dit qu'un message du scénario n'est jamais réessayé. Sinon, ou dans le doute, exclure
  `workflow_id` non nul de `listAutoRetry`.
- La page de la reprise d'une campagne de la console à chaîne de repli ne dit pas ses étages 2 et 3 ; celle d'une
  campagne de scénario ne dit pas une publication programmée du scénario, en attente, qui changerait sa version en
  ligne.

## 🟡 Les campagnes de Claude réglées comme la console (B10, livraison 9b) : la relecture (2026-12-02, aucun rouge)

- `POST /campaigns` ne juge pas la personne d'une répartition (`src/http/preparation-campagne.ts`, `assignationUserId`,
  vers la ligne 437) : il n'en vérifie que la forme. Un appel direct de la route (ni la console, dont la liste ne
  propose que les membres actifs, ni Claude, qui la juge par `listerMembres`) enregistre le membre d'un autre espace ou
  un membre désactivé, la clé étrangère de 0134 ne scopant pas l'espace : les réponses restent sans assignation, dans
  « À traiter », quand la campagne dit les confier à une personne. Aucune fuite (`assignerSiLibre` refuse ce membre, la
  page du oui dit qu'il ne reçoit plus rien) : l'intégrité de la campagne seule. Correctif : la juger dans
  `preparerCampagne` par une lecture des membres scopée à l'espace, sur la règle `MEMBRE_QUI_RECOIT_SQL`, refusée sinon.

## 🟡 Le lot 1 du CSM virtuel, fini le 2026-12-02 : ce qui reste à relire ou à corriger

- À relire par Julien (sorti de `wip.md`) : les exclusions proposées hors du plan du lot (plomberie d’écran, HubSpot et
  l’agent de Meta restés ouverts au Pro, RCS, traduction de l’Inbox), chacune écrite avec sa raison dans les tables de
  parité (`tests/parite/`), et les décisions Shopify.

## 🟡 Un test d'intégration instable : la fenêtre REPART des compteurs de débit (relevé le 2026-12-01)

`tests/integration/compteurs-debit.integration.test.ts`, « la fenêtre REPART » : sa fenêtre de 2 s est calée sur
l'horloge, et si le premier appel tombe juste avant sa fin, le second arrive dans une fenêtre neuve et passe (rouge le
2026-12-01 sur `4647a2328`, une fois sur 40 runs). Le corriger en partant juste après un bord de fenêtre (ou une
fenêtre plus longue), jamais en l'affaiblissant.

## 🟡 Les décisions du 2026-12-02 (B10, livraison 8d) : la relecture (2026-12-02, un rouge corrigé dans le lot)

- `POST /campaigns/:campaignId/run` répond 202 `enqueued` sur une campagne échouée, que le job refuse ensuite (un appel
  direct seulement : la console et le oui ne l'offrent pas). Un 409, comme le renvoi d'un destinataire.

## 🟡 Le réessai d'un 131049 (B10, livraison 9e) : la relecture (2026-12-03, aucun rouge)

- Un 131026 qui suit une relance 131049 marque le contact injoignable au PREMIER échec. `listRetry131026SecondFail`
  (`src/campaign/store.pg.ts`) lit `error_code = 131026 and retry_count = 1` en supposant que la relance consommée était
  celle d'un 131026. Scénario : un 131049 le lundi, relancé le mardi matin (`retry_count = 1`) ; le relancé échoue en
  131026 (le numéro n'est plus sur WhatsApp, ou n'a pas accepté les conditions) ; au tour suivant, le balayage le prend
  pour un second échec : `flagUnreachable` chez HubSpot et `whatsapp_joignable = false` chez nous, sans le réessai
  promis d'un numéro non délivrable. Avant la 9e, aucun 131049 n'était relancé, donc le cas ne se présentait pas.
  Correctif : noter le code de l'échec que la relance a consommé (une colonne), ou réserver le second échec à une
  relance 131026.
- Les 500 places d'un tour occupées par des lignes non relançables : `listAutoRetry` lit `order by r.id limit 500`, et
  les gardes appliquées APRÈS la liste (la fenêtre du matin de l'espace, ses heures d'ouverture) laissent leurs lignes
  en tête de liste à chaque tour. Scénario : plus de 500 échecs 131049 relançables d'espaces dont ce n'est pas le matin
  (ou qui sont fermés), d'`id` plus petits que ceux d'un espace dont c'est le matin : ce dernier ne voit jamais les
  siens, et sa fenêtre se referme. Rare aujourd'hui (aucun arriéré mesuré le 2026-12-03). Correctif : appliquer les
  gardes en SQL (le fuseau et les heures de chaque espace se calculent mal en SQL), ou paginer par espace, ou ordonner
  par l'âge.
- Les échecs de plus de 72 heures restent dans l'index pour toujours : `campaign_recipients_error_code_idx` (partiel sur
  `error_code is not null`) garde chaque 131049 jamais relancé, et la requête les parcourt à chaque tour pour les
  écarter par la borne. Sans conséquence à la taille d'aujourd'hui. Un jour : un index partiel `where error_code =
  131049 and retry_count = 0` (son prédicat repris mot pour mot dans le `where` de `listRetry131049`, la règle du
  `CLAUDE.md`), ou une colonne d'instant indexée.
- L'angle mort de la borne de 72 heures, gardée (décision prise à la relecture : pas 96 heures) : pour une campagne aux
  heures ouvrées (lundi au vendredi), un échec du jeudi après-midi, ou du vendredi avant 9 h 15, n'est jamais relancé :
  le vendredi matin vient avant ses 24 heures, et le premier balayage du lundi après l'ouverture de 9 h passe au-delà
  des 72 heures. Écrit dans le code (`RELANCE_131049`), à rouvrir seulement si un client le demande.
- Un 131049 rendu à l'envoi même (une `MetaApiError`, pas un accusé) n'a ni `delivery_updated_at` ni `sent_at` : il
  n'est jamais listé par `listRetry131049`, avant comme après la borne d'âge (son instant est nul), quand la case de la
  console promet de le retenter. Meta le rend d'ordinaire par l'accusé ; la sonde de l'essai réel compte ceux rendus à
  l'envoi. S'il y en a : prendre `claimed_at` pour instant de l'échec (`INSTANT_ECHEC_SQL`,
  `src/campaign/echecs-sql.ts`) dans les deux bornes, avec son test au banc ; ⚠️ et exclure alors les campagnes de
  scénario de la relance (le point « Vérifier si Meta rend 131026 dès l'envoi » de la 9c vaudrait aussi pour lui : le
  scénario redémarrerait).

## 🟡 Les sauvegardes du Builder (B10, livraison 8c-5) : la relecture (2026-12-02, aucun rouge)

- La garde des lectures à la main (`LUES_A_LA_MAIN`, `tests/parite-champs.test.ts`) lit les déclarations de la table,
  pas le code : une route déclarée `schema` ou `sansCorps` dont le handler lirait `req.body as`, ou une écriture
  qu'aucun outil ne sert (`humain` ou `ecran` dans `tests/parite/adresses.ts`), lui échappe. Correctif : relever au
  montage (un hook `onRoute`) le texte des handlers déclarés `schema`, et y refuser `req.body as`.
- `POST /numero/deconnecter` lit son corps par `CORPS_DECONNEXION` (`src/http/embedded-signup.ts`), qui n'est pas
  exporté : l'exporter et le déclarer en `schema` (`absents: { confirme }`), ce qui le sort de `LUES_A_LA_MAIN`.
- Un graphe dont une position ne se convertit pas en nombre (`{"valueOf":1,"toString":1}`) fait lever `parseGraph` :
  un 500 et `unhandled_route_error` au journal, sur `POST` et `PATCH /workflows`, avant comme après la 8c-5.
  Correctif : `parseGraph` rend `null` sur cette exception, donc un 400.
- Un nom que Claude garde est rejugé : un scénario de la console dont le nom est en double dans l'espace (la console n'a
  ni garde ni index unique) ou dépasse 120 caractères (`NOM_SCENARIO_MAX`) ne se réécrit plus par `update_scenario`,
  même sans changer son nom (`scenario_name_taken`, ou le nom refusé). Décidé : un nom qu'`update_scenario` GARDE
  n'est rejugé ni sur l'unicité ni sur la longueur (une condition et ses tests, sans migration) ; poser aussi
  `maxLength` 120 sur les champs de nom de la console reste une option.

## 🟡 Lire et supprimer tout scénario depuis Claude (B10, livraison 7g-6) : la relecture (2026-12-02, aucun rouge)

- La suppression d'un scénario de la console contrôle ce qui l'utilise, puis supprime, hors transaction
  (`refusDeSuppression` puis `remove`, `src/http/workflows.ts` et `src/workflow/store.pg.ts`) : une automation créée
  entre les deux part avec la cascade, sans refus. La fenêtre est de quelques millisecondes et existe depuis la console ;
  le oui de `delete_scenario` en hérite. Correctif : reprendre le modèle de `supprimerParApi` (verrou de la ligne,
  `for update`, et le contrôle sur le client qui le tient), pour la route comme pour le oui.

## 🟡 Les écritures des contacts (B10, livraison 8c-3) : la relecture (2026-12-02, aucun rouge)

- `.catch({})` et `.catch([])` rendent le MÊME objet à chaque refus (`saisieDeContact` dans `src/http/contacts.ts`,
  `saisieFicheOperateur` dans `src/crm/editer-fiche-operateur.ts`). Il n'est aujourd'hui que lu : une retouche qui y
  écrirait ferait hériter ses champs à la requête suivante, d'un espace à l'autre. Correctif : `.catch(() => ({}))` et
  `.catch(() => [])`, en mettant à jour les passages des mutations de la 8c-3 qui les citent.

## 🟡 Segments enregistrés depuis Claude (B10, livraison 7g-5) : la relecture (2026-12-01, un rouge corrigé dans le lot)

- `filtersActive` (`web/lib/partage/contact-filters.ts`) compte encore comme sélectif un numéro sans aucun chiffre
  (« contient - », « commence par + ») que le SQL ignore, ou lit comme « tous les numéros ». La sélectivité des segments
  et de la cible est corrigée (`filtresQuiSelectionnent`), pas `filtersActive` : ses consommateurs (`src/http/import.ts`,
  la page des contacts, `ListeDestinataires`, le bouton des segments, `audience.ts`) changeraient de comportement
  (« commence par + » ferait passer la liste de la console à la route sans filtre, contacts sans numéro compris). À
  trancher avec l'écran.
- `features.md`, `## Contacts & CRM`, puce « Segments enregistrés » : dire qu'un segment fait seulement d'un numéro sans
  aucun chiffre est refusé, et grisé s'il était déjà enregistré. La fiche `importer-mes-contacts` cite cette section : son
  empreinte se repose dans le même commit, puis `vitrine:aide`.

## Les jaunes de la relecture du lien de la conversation (2026-12-01)

Aucun rouge. Corrigés dans le lot : la variable retirée des sélecteurs des messages du client, une valeur rangée sous ce
nom jamais rendue, la fiche qui ne montre plus le lien du contact précédent, l'inventaire des lectures, les docs. Le coût
de la sous-requête a été MESURÉ en production (lecture seule) : 0,2 ms par fiche, 90 ms pour l'export du plus gros espace.
Ce qui suit part avec le prochain lot de fonctionnalité des contacts ou de l'Inbox.

- **Une bascule d'espace par un lien casse les AUTRES onglets** (`web/components/EspaceDuLien.tsx`, `web/lib/http.ts`) :
  la session est rangée dans `localStorage`, que chaque requête relit ; l'onglet resté sur l'espace A envoie le jeton de
  B et prend 403 jusqu'au rechargement. Aucune écriture ne part dans le mauvais espace. Le menu du compte avait déjà ce
  défaut ; un lien externe le déclenche plus souvent. Piste : un événement `storage` qui recharge les autres onglets.
- **Espace Free : le lien mène à une Inbox fermée** : `get_contact` (toutes offres), l'API et les webhooks rendent
  `conversation_url` alors que l'offre `base` n'a pas d'Inbox (`src/emails-produit/alertes.ts` l'écarte déjà de
  l'e-mail). Piste : `null` quand l'espace n'a pas la fonction `inbox`.
- **L'écran d'un outil MCP n'a pas l'espace** (`ECRANS.conversation`, `src/mcp/ecran.ts`) : ouvert depuis Claude, donc
  hors de la session de la console. Contrat commun du CSM (`OutilMcp.ecran` ne reçoit pas l'espace) : à poser avec lui.
- **La réservation du nom vaut à la création d'un champ, pas à l'écriture générique** : `mergeFieldsByPhone` (bloc de
  scénario par un graphe envoyé à la main, outil « Enregistrer une information » de l'agent) peut ranger une valeur
  sous `lien_conversation`. Elle ne sort plus dans un message (`contactVars`), mais `fields` de l'API et du MCP la
  montrerait à côté du vrai lien. Sonde du 2026-12-01 : aucune. Piste : refuser la clé dans `mergeFieldsByPhone`.
- **Deux définitions voisines** : `{{lien_conversation}}` désigne le fil du `wa_id` de l'envoi, les autres lectures le
  fil le plus RÉCENT de la fiche. Elles ne diffèrent que pour une fiche à deux fils (numéro et BSUID). Voulu (la
  variable vise la conversation en cours), à garder dit dans `documentation.md`.

## Les jaunes de la relecture du statut des vignettes de l'Inbox (2026-12-01)

Aucun rouge. Ce qui suit part avec le prochain lot de fonctionnalité de l'Inbox.

- **La pastille « À traiter » de la conversation OUVERTE peut être périmée** (`web/app/inbox/page.tsx`, la conversation
  ouverte garde sa copie quand elle quitte le dossier affiché) : après une réponse depuis « À traiter », l'en-tête dit
  encore « À traiter » jusqu'à la fermeture du fil ; après « Ne plus marquer traité » ou « Désarchiver »,
  `apresRangement` ne sait pas si le fil redevient à traiter et n'affiche rien. Piste : relire la conversation par son
  identifiant après un geste (`ListConversationsOptions.id`), plutôt que de deviner.

## 🟡 Segments enregistrés : la relecture du lot 2 (2026-12-01, aucun rouge)

Plan `docs/superpowers/plans/2026-12-01-segments-enregistres.md`. Corrigés dans le lot : double envoi par Entrée, bloc qui
disparaissait sur un rechargement raté, liste figée sur le segment appliqué, renommage qui pouvait créer. Restent :

- **Préfixe hors de France** (`src/crm/phone.ts`, `prefixeE164`) : `0…` devient `+33…` dans tout espace, et le champ dit
  « 06 ou +336 ». Un espace belge qui tape `04` cherche `+334` (0 contact, visible au compteur). Lire le pays de
  l'espace s'il existe, sinon une phrase sous le champ.
- **`criteresPerdus` ne voit que des pertes de clé ou de nombre** (`src/http/segments-enregistres.ts`) : une valeur de
  champ non textuelle ramenée à `''`, un opérateur inconnu ramené à `eq`, plus de 50 étiquettes tronquées passent. Aucun
  n'est produit par le panneau (requête forgée par un admin seulement).
- **Idempotence de `lireFiltreFiche`** non vérifiée : un filtre d'analyse déjà normalisé, relu, doit rester valide, sinon
  un segment qui en porte deviendrait illisible à la lecture. Un test d'aller-retour par opérateur.
- **Fiche d'aide publique `importer-mes-contacts`** : elle ne dit rien des segments (empreinte seulement montée). Une
  phrase « Enregistrer comme segment » dans « Retrouver et agir en masse », puis `vitrine:aide`, la version `en/`, et
  `aide:charger` en production.
- **Outils Claude** : lister les segments et cibler par un segment dans `find_contacts` et `prepare_campaign` (les quatre
  routes sont en `aFaire('B10')` dans `tests/parite/adresses.ts`).

## 🟡 La fenêtre de Meta qui perd le contact (« Reprendre la connexion ») : la relecture (2026-12-15, aucun rouge)

À reprendre avec le prochain lot de la connexion du numéro (la parade C est abandonnée : son lot 0, joué le
2026-12-15, montre que Meta ne renvoie aucun code à une adresse de retour, plan du 2026-12-15).

- `contactPerdu` n'est remis à zéro que par `connect` : dans `ParcoursNumero`, « Remplacer », « Abandonner » ou un
  changement de choix laissent l'encadré, et « Reprendre » rejoue les options d'avant sur un contexte changé.
- e2e : rien sur « callback puis annonce `CANCEL` » (seul l'ordre inverse est couvert), ni sur la coexistence, la
  fenêtre du partenaire, l'Accueil et `QuiRegleMeta`.
- Le signalement au serveur (`POST /embedded-signup/contact-perdu`, relecture du 2026-12-15, aucun rouge) : la trace
  d'audit s'écrit à chaque appel, avant la retenue, donc un admin peut remplir le journal de SON espace au rythme du
  plafond par utilisateur (voulu : chaque occurrence se compte ; la déplacer sous la retenue si ça devient du bruit) ;
  le test de route ne couvre que l'admin et l'agent, l'anonyme et l'autre espace étant tenus par `scope-tenant`, et le
  jeton du lien seulement par la fonction et l'e2e de `/brancher`.

## Les jaunes de la relecture de « A cliqué sur le lien » (2026-12-01)

Aucun rouge n'est resté : les trois trouvés ont été corrigés dans le lot (l'analyse de fenêtre qui croyait qu'un clic
rouvre les 24 h, la preuve de fenêtre d'un « Aller à », et la décision assumée du clic qui ne dit pas de quel envoi il
vient). Ce qui suit part avec le prochain lot de fonctionnalité, jamais en lot de jaunes.

- **Le carousel.** Le moteur sait router `clic:card:<c>:btn:<b>` mais la branche est morte par construction :
  `estAttribuable(cardIndex)` met `avec_jeton` à false pour un bouton de carte, donc le clic est anonyme. Il faudrait le
  jeton avant l'écran.
- **`DestinationLien.avecJeton` n'a aucun lecteur** : la route se garde sur `contactId !== null`. Soit on s'en sert pour
  dire pourquoi un clic n'a réveillé personne, soit on le retire.
- **`reveillerSurClic` rend un booléen que personne ne lit** : le journaliser dirait, dans les journaux, quels clics ont
  fait repartir un parcours.
- **`getByCode` n'est prouvé par aucun test de base** : ses quatre colonnes neuves ne sont vérifiées ni en unitaire ni
  dans `tests/integration/stores.integration.test.ts`. Une faute de nom de colonne ferait un 500 sur CHAQUE clic de lien
  tracé, ce que `src/http/links.ts` interdit en tête. Un aller-retour sur PGlite suffirait.
- **Course étroite** : si le graphe est republié entre la lecture de `lienTraceClique` et celle d'`advance`, le parcours
  est clos en `done` sans escalade (le préfixe `clic:` n'entre pas dans la regex des « choix sans suite »).
- **Un premier bloc template d'automation qui n'a QUE l'arête de clic** passe désormais `gardesDuBlocDejaEnvoye` : un
  parcours d'événement naît là où aucun ne naissait. C'est cohérent (sans parcours, rien à réveiller), à confirmer.

## 🟡 Donnée JSON et réponse sans images (plan `2026-11-26-json-sans-images-et-variable-json`) : la relecture (2026-11-26, aucun rouge)

- **La route n'impose pas que la donnée JSON vienne d'un champ de TYPE json** : un champ texte rempli par un bloc Question,
  déclaré json, se relit en objet (le contenu du nœud visé change, jamais les clés du gabarit). Injecter le type des champs
  dans la route (`clesDeChamps` ne rend que les clés) et ne proposer l'option qu'aux champs json dans la console.
- **`estUneImage` retire sans trace une longue chaîne base64url** (jeton opaque de continuation, blob signé) : la compter
  ou la journaliser, et le dire dans la doc ; une data URI noyée dans un texte (HTML) n'est pas vue.
- **Console** : passer l'origine d'une donnée JSON de « champ » à autre chose laisse le type JSON, que le serveur refuse ;
  le ramener à « texte ».

## 🟡 « Quand votre équipe est joignable » par agent : la relecture (2026-11-26, aucun rouge)

- Un agent ne peut pas revenir à « suit l'espace » : `coalesce($14, …)` n'écrit pas de nul, et seul `set_transfer_mode`
  sans `agent_id` efface les choix, pour tous les agents à la fois.
- `parleDesHoraires` reste une expression régulière : une formulation positive inattendue peut proposer, ou manquer,
  « Seulement aux heures d'ouverture » (la ligne du diff se jette).

## 🟡 Le coût chiffré à la grille de Meta quand Meta refuse son tarif : la relecture (2026-11-26, aucun rouge)

- « Détail par template » (`getPricing`, `web/components/analytics/cartes.tsx`) reste la lecture brute de Meta : chez un
  client qui paie lui-même, il dit « Prix Meta indisponible » à côté d'une carte « Coûts » chiffrée. Adapter son libellé
  (« tarif de la grille de Meta ») ou lui donner le même repli.
- Un espace payé par la ligne de crédit du partenaire (Crédit WhatsApp) n'a pas de COST non plus : il est désormais
  estimé au tarif de base France × marge template, pas au prix qu'il paie (`prixMessage`, commission du crédit). Le
  brancher sur `prixMessage` pour ces numéros.
- Tarif France pour tous les envois : un destinataire étranger est mal estimé (ni marché ni palier). Le pays est
  dans `wa_id` ; le volume par pays demanderait de changer `getCostVolume`.
- Une panne passagère de Meta (429) fait passer une minute du tarif réel au tarif de la grille : écart faible.
- Tests à ajouter : grille sans utility (« sans tarif » partiel), espace sans WABA (le repli s'y applique aussi).
- Le ROI Shopify d'un tel espace compte désormais le service et le RCS dans le coût (la devise passe de `null` à
  `EUR`) : son ROI baisse, c'est voulu, à dire si un client le remarque.

## 🟡 Un STOP fait taire l'agent de Meta : la relecture (2026-11-26, aucun rouge)

- 🟡 **Forme du numéro (Brésil, Mexique)** : le retrait programmé au STOP compare le `waId` du webhook tel quel à
  `mba_liste` (`presents`, `src/mba/retrait-stop.ts`), quand le retrait avant un modèle essaie `formesDuNumero`. Une ligne
  posée sous la forme de la fiche n'est pas vue : aucun retrait, comme avant le lot.
- Le job ne relit pas le consentement : un contact réabonné, ou confié de nouveau par un opérateur, dans les 2 minutes
  ressort quand même de la liste (limite écrite dans le module).
- Un refus de Meta au retrait (`retirer` rend `false`) termine le job sans rejeu : le contact reste sur la liste.
- Si Meta paginait `listSkills`, la consigne STOP pourrait être recréée en double à l'allumage ; rien ne le montre aujourd'hui.
- La fiche d'aide du répondeur de Meta ne dit pas la consigne STOP posée à l'allumage, ni la relance à 1 h qui peut écrire
  à un contact désabonné (relances coupées à la main sur les trois agents allumés le 2026-11-26).

## 🟡 L'entretien de MUTAC bis : la relecture (2026-11-26, deux rouges corrigés dans le lot)

- `adresseDansLeMessage` et l'assainissement retiennent une adresse de FORME correcte mais inimportable (adresse privée,
  domaine inventé) : l'import la refuse en aval (`urlRecuperable`, résolution), mais l'entretien a déjà annoncé
  « J'importe les pages de … » et l'adresse reste posée, donc l'import n'est pas retenté. Juger l'adresse par
  `urlRecuperable` avant de l'annoncer.
- `PARLE_DU_SITE` prend aussi « page Facebook » ou « page d'accueil », et `HORAIRES` toute mention d'horaires : au pire
  une question d'adresse de trop, ou l'étape « Horaires » sans condition réelle.
- L'onglet Base de connaissance ajoute un `listOutils` à chaque fiche écrite à la main, et un refus d'activer l'outil
  (rôle non admin) est avalé : l'import réussit, le manque reste affiché.

## 🟡 L'Inbox lance les scénarios Shopify et HubSpot : la relecture (2026-11-26, aucun rouge)

- 🟡 **Un refus au clic laisse le fil repris par l'app** : `runFrom` reprend le fil (`reprise: 'oui'`) AVANT le premier
  envoi ; un template Shopify qui lit une variable du parcours (numéro de commande, lien du panier) est refusé (422,
  variable nommée), rien ne part, aucun parcours, mais le fil reste en `app_workflow` et sort de la main de l'opérateur.
  Défaut d'avant (tout refus sans envoi depuis l'Inbox), rendu déterministe par ce lot. Parade : ne pas proposer dans la
  liste un scénario dont l'OUVERTURE lit une variable du parcours (calcul serveur dans `listResume`), ou rendre le fil à
  l'opérateur sur un refus sans envoi lancé de l'Inbox.
- Un bloc SUIVANT qui lit une variable du parcours : le premier message part, le suivant est refusé au réveil, le
  parcours se clôt et remonte à l'équipe (`escalateToHuman`). Dégradé mais traité ; l'avertissement de la modale ne le dit pas.
- Un lancement depuis l'Inbox clôt le parcours d'événement vivant du contact (`devantUnEvenement: 'remplace'`, une relance
  de panier en attente par exemple) : comportement d'avant de l'Inbox, désormais atteignable en pleine séquence Shopify.
- Aucun test n'exerce `inbox` sur un scénario Shopify à variable de parcours (refus propre prouvé par lecture seulement) :
  un cas dans `tests/workflow-lancements.test.ts`.

## 🟡 La sortie « Transfert à un humain » sans bloc vide : la relecture (2026-11-25, aucun rouge)

- Une règle d'arrêt nommée `humain` (rien ne réserve `humain`, `timeout`, `echec`, `plafond`, `sans_source` dans
  `CODE_SORTIE_RE`) tombe sur `sortie:humain` : non reliée, elle clôt désormais le parcours en silence au lieu
  d'escalader. Réserver ces codes dans `sortieAgentSchema` et `sortiesDeLaFiche`.
- La cause « scénario » de l'ancienne escalade par `advance` ne s'écrit plus pour `humain` non reliée : l'événement
  `escaladee` nomme l'agent (voulu).

## 🟡 Le message de passage gardé en base : la relecture (2026-11-26, aucun rouge)

- Aucun rattrapage : la colonne est nulle partout au déploiement. Un espace dont le choix n'est visible que chez Meta le
  perd à sa prochaine extinction puis rallumage, jusqu'à ce qu'il le refasse dans la console (MUTAC : refait après le
  déploiement). Rattrapage possible : base nulle et bloc visible portant une sélection, l'écrire en base.
- Sans choix en base, le bloc part sans `message_selection` (le plancher `DEFAULT` est retiré) : jamais mesuré si Meta
  rend un `{ enabled: true }` seul. S'il ne le rend pas, le balayage réécrit toutes les 5 minutes pendant les heures
  ouvrées, sans effet pour le client.
- Meta puis base, sans atomicité : une base en échec après Meta laisse l'ancien choix en base, qui reprend la main à la
  bascule suivante (re-choisir le corrige).
- L'état de l'agent montre le bloc visible chez Meta même s'il diffère de la base, qui l'emporte à l'écriture.
- Non testés : `handoffMessageSelection` seul sur une base en `CUSTOM`, et un texte envoyé avec `AGENT` ou `DEFAULT`
  (parti chez Meta, pas gardé en base).

## 🟡 Le passage de main de l'agent de Meta écrit complet : la relecture (2026-11-25, aucun rouge)

- La route `PATCH .../settings` pose `handoff.enabled` depuis le mode en base quand l'écran ne l'envoie pas, même si Meta
  en a déjà un : un espace SANS mode dont Meta aurait `enabled: false` (posé ailleurs) repasse à `true` en choisissant le
  message. Cohérent avec l'écran (`always`) et la règle « la base fait foi » ; le poser seulement s'il manque à l'existant
  (dans `ecrireReglages`) éviterait aussi la lecture du mode.
- `get` ou `horairesEffectifs` en échec rend 500 au choix du message (avant, Meta refusait de toute façon).
- Le test de parité du mode par défaut lit `web/lib/api/stats.ts` par une regex, fragile à un reformatage.

## 🟡 « Je corrige » sans rien proposer : la relecture (2026-11-25, aucun rouge)

- La détection d'annonce (`annonceUnChangement`) rate des formes : « je vais le corriger », « voici la correction »,
  « j'ai ajusté / réécrit / reformulé », « c'est fait », « c'est noté ». Les mesurer sur les vrais fils avant d'élargir.
- Une seconde réponse vide mais honnête (« ça ne s'écrit dans aucun champ ») est jetée au profit de `RIEN_A_ENREGISTRER`.
- La seconde demande part même quand un outil posé par le serveur (`outilTransfert`, `outilFiche`) fait déjà un changement.

## 🟡 Connecteur OAuth et pièce envoyée en fichier (plan `2026-11-25-connecteur-oauth-et-piece-en-fichier`) : la relecture (2026-11-25, un rouge corrigé dans le lot)

Le rouge (le `FormData` global partait en texte `[object FormData]` par le `fetch` d'undici) est corrigé et tenu par un
test qui passe par le vrai `fetch` d'undici ; la pause de 60 s après un mot de passe refusé est ajoutée. Restent :
- **Une pièce de 25 Mo pèse trois à quatre fois sa taille dans le worker** (`lireOctetsBornes`, la copie en
  `Uint8Array`, le `Blob`, la file d'undici) : retirer la copie et borner la concurrence des appels qui portent une pièce.
- **Un 403 « métier » de l'API fait redemander un jeton à chaque appel** (`oublier` sur 401 et 403) : une redemande par
  minute au plus.
- **Un appel à pièce peut être donné à un agent IA** : il refuse à chaque tour (« la pièce à envoyer n'est pas
  disponible »). Le signaler ou le refuser au moment de l'ajouter comme outil (`porteUnFichier`).
- **`PATCH` d'une source non OAuth avec `oauth` seul** écrit `auth_oauth` en base, sans effet (la vue relit `null`) :
  ignorer `oauth` quand le mode effectif n'est pas `oauth_password`.
- **Une demande de jeton en vol pendant un `oublier`** peut remettre en cache le jeton refusé : un 401 de plus.

## 🟡 Les étapes masquées pendant l'entretien : la relecture du lot 4 (2026-11-25, aucun rouge)

- Une activation refusée (422) depuis l'onglet « Construire en parlant » remplit les manques sans rien montrer dans
  l'en-tête : seul l'encadré « Suite » de l'entretien dit ce qui manque, et le bandeau d'erreur ne porte que la phrase
  du serveur.

## 🟡 Les règles d'arrêt dans l'outil « Terminer » : la relecture du lot 3 (2026-11-25, aucun rouge)

- Une règle d'arrêt ajoutée depuis l'onglet Outils pendant que la page est occupée (une activation en cours) est perdue
  en silence : `enregistrer` rend la main sans rien dire, et `CodeSortieInput` a déjà vidé ses champs.
- Un refus d'écriture (409, 422) d'une règle s'affiche en haut de la page, pas dans le panneau Outils, champs déjà vidés.
- Les outils « Terminer » posés avant le 2026-11-25 gardent une description qui cite l'onglet « Objectif et transferts ».

## 🟡 « Quand passer la main » dans l'outil : la relecture du lot 2 (2026-11-25, aucun rouge)

- `get_agent` (MCP) ne rend plus `fiche.reglesTransfert` (4.4 c, 2026-12-10), mais sa vue ne donne toujours pas la règle :
  la description de l'outil « Passer la main » ne se lit qu'avec son `tool_id`. Sa description pourrait le dire (une
  description changée régénère la doc et la vitrine).
- Une réponse « jamais » ne désactive pas un « Passer la main » déjà actif : l'agent garde son ancienne règle.
- « Jamais sans avoir demandé son nom, puis transférer » se lit comme « jamais » et ne pose rien.
- `NOMS_DES_CHAMPS` (historique, `gestion.ts`) garde « règles de transfert » pour un champ désormais ignoré.

## 🟡 Les packs de contacts du Business (lot B du plan `2026-11-26-contacts-packs-business-et-alertes-entreprise`) : la relecture (2026-11-26, aucun rouge)

Le jaune 1 (une fin de droit en panne hors Stripe sans trace) est corrigé dans le lot : Julien est prévenu.

1. **Pas d'e-mail aux admins sur un renouvellement des packs refusé** (`traitement-abonnements.ts`, `traiterPacks`) :
   seule l'équipe est prévenue, le Pro et l'option passent par `paiementRefuse`. Un modèle d'e-mail de plus.
2. **« En vente » ne se lit pas pareil** : la route des packs du Business exige le prix mensuel seul, `packsContactsEnVente`
   (e-mails, `phraseLimite`, vue) les deux prix, lus une fois au démarrage du worker. Une seule règle.
3. **Les factures des packs s'affichent en « autre »** dans l'onglet Facturation (`objetDe`, `gestion-pro.ts`) :
   `packs_contacts_business` à ajouter à `ObjetFacture` et au rendu.
4. **Résiliés chez Stripe avant le webhook `deleted`**, l'admin qui retire un pack lit « paiement en attente » au lieu
   d'une phrase juste (`packs-business.ts`). Sans effet sur l'argent.
5. **Finis chez nous, vivants chez Stripe** (`a_verifier`) : chaque événement suivant redonne l'alerte tant que
   personne n'a résilié à la main. Voulu, bruyant.
6. **Ni e2e de la page Offre en Business, ni avertissement dans /ops** avant un retrait (« ses packs seront résiliés »).

## 🟡 Les alertes de contacts de l'Entreprise (lot A du plan `2026-11-26-contacts-packs-business-et-alertes-entreprise`) : la relecture (2026-11-26, aucun rouge)

1. **Le Telegram d'une Entreprise pleine sans administrateur connecté ne part pas** (`creerAlerteEspacePlein`) : il suit
   la réservation de l'e-mail, et sans admin rien ne se réserve. Le balayage à 100 % prévient quand même ; pour le
   refus du jour, une occasion indépendante des admins.
2. **Un seuil qui oscille** (purge de rétention, suppressions) refait un e-mail et, pour l'Entreprise, un Telegram à
   chaque nouveau franchissement, toutes les 30 minutes au plus : pas d'hystérésis.
3. **Au premier balayage après le déploiement**, toute Entreprise limitée déjà à 80 % ou plus reçoit son e-mail et
   un Telegram (aucun état de seuil avant) : voulu, à ne pas prendre pour un incident.
4. **Un Business devenu Entreprise avec la même limite** ne reçoit rien : la famille de seuils est partagée et le
   seuil est déjà franchi, il a lu le texte du Business.
5. **L'offre lue par l'alerte d'espace plein passe par le cache des offres** (`offres.offreDe`, `src/worker.ts`) : un
   espace qui vient de changer d'offre peut lire, quelques secondes, le texte de l'ancienne.

## 🟡 Un contact est un contact, et la limite du Business dans /ops (lot 3 du plan `2026-11-24-contacts-packs-et-remplacement`) : la relecture (2026-11-25, aucun rouge)

Les points 1 et 2 sont faits pour l'Entreprise (alertes à 80 et 100 % et e-mail d'espace plein qui renvoient au Support,
plan `2026-11-26-contacts-packs-business-et-alertes-entreprise`, lot A) ; l'e-mail d'espace plein du Business passe au
pack avec le lot B du même plan.

3. **`src/http/contacts.ts` lève `LimiteOffreError` sans l'offre** : la phrase retombe sur la grille, un Business réglé à
   1 000 lirait « Passez en Business ». Propager l'offre (`placesContacts` la connaît) et la passer.
4. **`business_contacts` survit au retrait du Business**, comme `business_utilisateurs` : un Business reposé plus tard
   retrouve l'ancienne limite (la fiche de `/ops` l'affiche). L'effacer au retrait, ou le laisser dit.
5. **Une limite baissée sous l'usage, case cochée**, purge tout l'excès au prochain contact (le choix de Julien) :
   irréversible, à poser avec prudence sur un espace réel.

## 🟡 La proposition de l'entretien gardée : la relecture (2026-11-24, un rouge corrigé dans le lot)

- `oublierProposition` part sans être attendue, et un tour sans proposition recopie l'ancienne : si l'oubli échoue, une
  ligne jetée peut revenir au rechargement (recalculée contre l'agent). Un `update … set en_attente = null` ciblé
  éviterait aussi de réécrire la ligne entière.
- La carte de « Lire la fiche du contact » n'est pas revalidée au tour : sur un très gros inventaire HubSpot, sa
  description dépasserait 2 000 caractères et la relecture rendrait la proposition illisible, sans un mot.
- Une relecture (coupure) remplace un diff en cours de correction par la version du serveur.

## 🟡 Mini-CRM, pages et export CSV (`edd0efec4`) : la relecture (2026-11-24, aucun rouge)

Partent avec le prochain lot de fonctionnalité des contacts. Déjà réglés dans le lot : l'ordre total de `query`, la case
d'en-tête qui effaçait la sélection des autres pages, la page vidée par une suppression, les exclusions non UUID de l'export.
- L'export lit jusqu'à 50 001 fiches en mémoire, même pour refuser au-delà du plafond : un `count` d'abord.
- `jsonb_each(coalesce(fields, '{}'))` lèverait sur une fiche dont `fields` serait un JSON non objet (aucune contrainte ne
  l'interdit, aucun cas connu) : `case when jsonb_typeof(fields) = 'object'`.
- La neutralisation des formules de `toCsv` vaut aussi pour l'export RGPD de l'historique d'un contact : un message
  « - bonjour » y sort « '- bonjour ». Le dire dans l'aide, ou exempter cet appelant.
- `/contacts/bulk` et `/contacts/purge` laissent un identifiant non UUID aller jusqu'au cast en base (500) ; l'export les
  filtre déjà (`estUuid`) : le poser une fois dans `parseBulkTarget`.
- Sans filtre, « Sélectionner les N contacts de l'espace » met l'espace entier à un clic d'un opt-in ou d'un opt-out (une
  modale « Appliquer », sans saisie) : voulu pour l'export, à trancher pour les bascules de consentement.

## 🟡 Le plus ancien laisse sa place (lot 2 du plan `2026-11-24-contacts-packs-et-remplacement`) : la relecture (aucun rouge)

- La porte de l'entrant d'un Business coché purge un client par inconnu qui écrit, sans plafond : un tiers qui écrit depuis
  N numéros en efface N, et le STOP d'un inconnu en purge un aussi. Un plafond par heure et par espace, ou le STOP seul
  exclu, est une décision de Julien.
- La purge est validée avant la création, hors verrou : une création qui échoue ensuite (`creerFicheApi` en « conflit »
  sur une fiche supprimée qui porte un autre identifiant externe, un envoi refusé après la création de sa fiche, un import
  qui plante après sa garde) a purgé pour rien, une fiche par tentative.
- Une fiche supprimée puis rétablie garde son ancien `created_at` : elle redevient la plus ancienne et part à la création
  suivante.
- Un gros import purge dans UNE transaction, sous le verrou de l'espace : les autres créations de l'espace attendent.
- `/ops` envoie `remplacerAnciens` à une API d'avant le lot (schéma strict) : 400 le temps entre le push et le déploiement.
- Le test de concurrence tolère une ou deux purges, sans distinguer le dépassement d'une fiche voulu.
- `verifierPlaceContacts` lit l'offre du cache : un Business tout juste redescendu peut encore purger 30 s.

## 🟡 Packs de contacts du Pro (lot 1 du plan `2026-11-24-contacts-packs-et-remplacement`) : la relecture (aucun rouge)

- La phrase du refus (`refus.ts`, `packsContactsEnVente`) lit la seule configuration ; la page de l'offre exige en plus un
  Stripe câblé. Stripe absent (règle du mode test), le refus propose le pack et la page dit « pas encore en vente ».
- Un espace passé à la main en Business ou en Entreprise garde son Pro vivant et ses packs, que Stripe facture sans effet
  (même cas que les sièges, déjà dit par `alertes()` dans `/ops`).
- Le webhook `customer.subscription.updated` relit désormais trois fois l'abonnement chez Stripe (sièges, packs, fin
  prévue) : une lecture suffirait.

## 🟡 « Votre agent est prêt » remplacé pendant l'entretien : la relecture (2026-11-24, aucun rouge)

- Un faux positif d'`annonceUneFin` jette tout le message du modèle, accusé de réception et question compris : la
  phrase du serveur et sa question le remplacent (l'entretien avance quand même).
- Dernier point déjà répondu mais jamais posé : la relance le pose, le tour finit, et la synthèse écrase « Il me manque
  encore… » ; sans synthèse, le client lit « il me manque » puis la proposition. Rien de bloquant.
- La phrase « J'importe les pages… » arrive après la question du serveur : la question n'est plus la dernière ligne.
- Faux négatifs connus : « c'est prêt », « félicitations », « il est désormais en place ». La consigne reste le premier
  rempart.

## 🟡 Le oui aux données de la fiche lu dans tout le message : la relecture (2026-11-24, aucun rouge)

- Sans marque recopiée, chaque ligne du message se lit : une ligne d'accusé recopiée (« Parfait, … ») vaut oui, une
  ligne « Pas d'emoji » vaut non. Ne lire que le premier et le dernier morceau quand la marque n'est pas recopiée.
- `sansSesQuestions` retire une phrase entière pour un « ? » dans un exemple entre guillemets ou une adresse, et laisse
  orphelines les puces qui suivaient une phrase finie par « : ».
- Une réponse `donnees_client` rangée avant le 2026-11-23 sans que le point ait été posé : la confirmation « J'ai déjà
  noté… » ne porte pas la marque, et le point se couvre sans lecture du oui (probablement aucun entretien concerné).

## 🟡 CSM virtuel, B0b à B0d (`871f9bd06`, `5877b47a8`, `ca7ecb841`) : la relecture (2026-11-24, aucun rouge)

Partent avec B2 (lot de fonctionnalité qui ajoute des outils et leurs écrans), pas en lot à part.
Réglés avec B2 : l'écran qui ne se calcule pas ne fait plus échouer l'écriture (`sansPanne`), `ident` sur la valeur
nettoyée, `set_transfer_mode` vers `/securite/ia` et `set_default_responder` vers `/accueil`. Reste :
- Écrans : ne pas en rendre à la Free hors de `/offre`, `/developers/keys`, `/connecter-whatsapp` (la console lui est
  fermée) ; les onglets de l'agent (`perimetre` pour les limites, `tester`, `objectif`) et de l'offre (`?tab=credit`,
  `?tab=whatsapp`) ; des exemptions motivées pour les outils qui rendent déjà un lien (connexion du numéro, Stripe) ;
  nommer l'espace (un admin de plusieurs espaces) ; peut-être `_meta.ecran` pour une lecture par programme.
- Trace : nommer la clé d'API (`cleIdDe`, `ContexteMcp`) ; la cible = l'objet quand l'outil la déclare (une fonction
  `objet(args, resultat)` dont dérivent l'écran et la cible, pour le filtre et l'index du journal) ; une exemption
  déclarée pour le bruit (`watch_whatsapp_connection` appelé en boucle, `test_agent`) ; les messages, à l'arbitrage de
  Julien ; documenter la double trace des outils qui tracent déjà.
- `template_category_unknown` définitif (modele-envoi.ts:162) : un code distinct de celui, passager, de la ligne 158.
- Le refus B0d : proposer `{"type":"attribute"}` pour `name` et `phone`, et les champs proches.
- Tests : `mcp-modification` sur `^(update|set)_` avec exemptions motivées ; `params.get('tab')` des agents.

## 🟡 CSM virtuel, B0a (les refus codés, `1c3d919f9`) : ce qui reste de la relecture (2026-11-24, aucun rouge)

Passés avec B0b : les causes manquantes, `Object.hasOwn`, la campagne inconnue, les motifs d’écart, le format non pris
en charge, la suppression trop large, une traduction unique (`refusDuCoeur`) avec l’adresse de l’offre, le rendu
testé (`rendreRefus`) et la règle de l’`outputSchema`. Reste, avec le prochain lot qui touche ces fichiers :
- Le bac à sable (`src/agent/essai.ts`) : solde épuisé en `credit_required`, plafond IA du mois en `quota_exceeded`
  (il faut un code dans le détail de l’issue) ; la limite d’import Shopify en `plan_limit` ; « aucun WABA » (`conflict`)
  et l’édition non supportée d’un modèle (`unsupported`) ; les collections pas encore lues (`conflict`).
- Le délai du quota du jour (`quotaEnvois` le perd) ; `unsupported` (filière application) lu au serveur.
- L’essai réel doit voir si Claude Code donne au modèle le bloc JSON de la cause.

## 🟡 CSM virtuel, lot 1 : un défaut relevé en passant (2026-11-24, non corrigé)

Réglés avec B2 : le lien `/agents?a=` de Sécurité > IA, le `.doc` du sélecteur de la connaissance, le « Aucune campagne »
de `features.md`. Reste, avec le prochain lot qui touche la page :
- `web/app/securite/consentement/page.tsx` (vers la ligne 132) : le lien `/contacts?c=` ouvre la liste, la page des
  contacts ne lisant aucun paramètre (relevé en B0b).

## 🟡 CSM virtuel, lot I (B10, livraison 7f-1, les chiffres depuis Claude) : ce qui reste de la relecture (2026-12-01, un rouge corrigé avant de pousser)

- **L'adresse entière d'un webhook sortant est écrite au journal d'audit** (`evenements.adresse_creee`, par
  `src/http/evenements.ts`, `src/http/v1-webhooks.ts` et `src/mcp/outils-evenements.ts`) : le jeton d'un Make ou d'un
  Zapier est dans son chemin. `get_audit_log` est réservé à une personne depuis la relecture, mais n'en écrire que l'hôte
  change ce que montre Sécurité > Audit trails (à décider) et ne suffit pas seul : les lignes déjà écrites gardent l'URL
  deux ans, la conservation du journal. Décider l'écriture neuve et le sort des lignes existantes ensemble.
- **Un test qui borne la taille de chaque sortie maximale des outils MCP**, sérialisée comme le serveur, sous le budget
  d'un client MCP. La relecture de 7f-1 l'a mesurée à la main (`list_error_contacts` à 200 lignes, environ 30 000 jetons ;
  `get_audit_log` à 200 entrées ; `get_error_stats` sur 300 campagnes) et les bornes de 7f-1 sont posées outil par outil ;
  ce test les tiendrait toutes, celles des autres outils comprises.

## 🟡 CSM virtuel, lot I (B10, livraison 7e-1, l'éditeur de scénario depuis Claude) : ce qui reste de la relecture (2026-12-01, aucun rouge)

- **L'essai d'une Fonction JS par la console** (`POST /workflows/js-test`) bloque jusqu'à 200 ms la boucle de l'API à
  chaque appel, sous le seul plafond par personne (300 par minute), et sa réponse n'est pas bornée (`return
  'x'.repeat(4e6)` tient dans les 8 Mo du bac à sable). L'outil `test_js_function` passe déjà sous le plafond coûteux et
  borne sa valeur ; la route de la console, pas encore (un changement de comportement de la console, à décider).
- **`dupliquerScenario` charge tous les graphes du rayon pour n'en lire que les noms** (`src/http/workflows.ts`) :
  `listNoms` existe (`src/workflow/store.pg.ts`), à ajouter à `ScenariosDep`.
- **Annuler une publication programmée annule ce qui est programmé à l'instant de l'appel** (`le = null`) : un argument
  `at`, lu par `get_scenario_templates` et passé à `annulerProgrammation`, n'annulerait que la version lue.

## 🟡 CSM virtuel, lot I (B10, livraison 7d, les automations depuis Claude) : ce qui reste de la relecture (2026-11-30, aucun rouge)

- **La bascule de la console allume ce qui est en base, pas ce qu'elle a montré** (`web/app/automations/page.tsx`, la
  bascule envoie `{ enabled: !a.enabled }`, optimiste, sans recharger la liste). Un changement fait entre-temps (par
  Claude sur une automation éteinte, ou par un autre admin) part sans avoir été vu ; même fenêtre, plus courte, dans le
  PATCH entre sa relecture et son écriture. Déjà possible entre deux admins, mais Claude, qu'une consigne glissée dans un
  message peut atteindre, est un écrivain de plus. Correctif : la bascule envoie ce qu'elle a montré (`updatedAt` ou le
  réglage canonique) et la route rend 409 s'il a changé.

## 🟡 CSM virtuel, lot I (B10, livraison 7c, les formulaires WhatsApp depuis Claude) : ce qui reste de la relecture (2026-11-30, aucun rouge)

Huit des neuf jaunes sont corrigés avant le push (le brouillon de Meta réécrit depuis la ligne montrée avant la
publication, le statut jugé repassé à la suppression, l'orphelin d'un flow_json refusé supprimé, la page qui dit les
boutons et le consentement marketing de toute case, les coupes sans demi-caractère, la panne de vérification qui se
reprend, les cibles et les objets contrôlés, le jeton refusé classé à part, l'indice « monde ouvert »). Reste :
- **Une reprise après un geste fait chez Meta mais pas noté ici** (la base en panne au `markPublished` ou au `remove`) :
  la reprise republie ou redéprécie, et si Meta refuse (« déjà publié »), le résultat dit « rien publié » à tort ; la
  ligne reste DRAFT (le rafraîchissement l'aligne) ou PUBLISHED pour toujours (un formulaire DEPRECATED est ignoré au
  rafraîchissement, `rafraichirFormulaires`). Piste : sur ce refus, lire le statut du formulaire chez Meta (une lecture
  à ajouter à `MetaFlowClient`) et conclure « déjà fait » en alignant la ligne.

## 🟡 CSM virtuel, lot I (B10, livraison 7b, l'e-mail depuis Claude) : ce qui reste de la relecture (2026-11-30, deux rouges corrigés avant de pousser)

Les deux rouges (une page du oui qui coupait le corps à 1 500 caractères, et des scénarios programmés ou en brouillon
qui ne comptaient pas) et huit des neuf jaunes sont corrigés avant le push. Reste :
- **Un bloc « Envoi de mail » qui désigne sa boîte ou son modèle par un identifiant écrit autrement envoie sans être
  compté** : `scenariosQuiEnvoient` (`src/email/usages.pg.ts`) compare l'identifiant exact par `@>`, alors que le moteur
  le lit après `trim()` et que Postgres accepte un uuid en majuscules (`src/workflow/engine.ts`, `wiring.ts`). Un tel
  bloc ne vient pas de l'éditeur, qui écrit l'identifiant tel que la base le rend : il faudrait un graphe écrit à la
  main ou par l'API. Le modèle qu'il envoie se changerait alors sans le oui. Piste : normaliser les deux identifiants à
  l'écriture du graphe (minuscules, sans espace), puis garder la requête telle quelle.

## 🟡 CSM virtuel, lot I (B10, livraison 7a, les webhooks entrants depuis Claude) : ce qui reste de la relecture (2026-11-30, un rouge corrigé avant de pousser)

Le rouge (deux appels directs en parallèle composaient un webhook qui envoie sans le clic) et six des sept jaunes sont
corrigés avant le push. Reste une décision assumée, à revoir si un client s'y fait prendre :
- **Poser un secret sur un webhook qui reçoit déjà des appels coupe l'outil qui l'appelle** (l'ancien secret est perdu,
  les appels sans le nouveau sont refusés) : c'est direct depuis Claude, comme le bouton de l'écran, et le secret neuf
  passe par la conversation, comme une clé d'API. Une consigne glissée dans un message lu par Claude peut donc couper une
  arrivée de prospects jusqu'à ce que l'outil reçoive le secret. Pistes : refuser depuis Claude sur un webhook qui a déjà
  reçu un appel, ou passer la pose au oui avec un secret montré sur la page du clic.

## 🟡 CSM virtuel, lot I (B10, livraison 6d, le numéro depuis Claude) : ce qui reste de la relecture (2026-11-29, un rouge corrigé avant de pousser)

Le rouge (une reprise de la déconnexion après une coupure aurait déconnecté un autre numéro, rattaché depuis) et neuf
des treize jaunes sont corrigés avant le push. Reste :
- **Le bail du oui (120 s) est plus court qu'une longue déconnexion** (verrou de 5 minutes, purge par lots) : au-delà de
  deux minutes, la page dit « interrompue » alors que le geste tourne, « Reprendre » finit en échec `en_cours`, et le
  premier passage ne peut plus écrire son résultat ; l'état final dit « échouée » alors que le numéro est parti. Rien ne
  casse, la page se trompe. Correction proposée : prolonger le bail pendant l'action, ou lire `en_cours` comme une panne.
- **Relier ne dit pas combien de campagnes repartent** : compter au relevé les pauses `numero_delie`, et mettre ce compte
  dans l'empreinte.
- **Les phrases d'échec de la déconnexion** (« Recommencez dans un instant ») contredisent la page du oui, qui invite à
  demander un nouveau bouton : une phrase propre au oui.

## 🟡 CSM virtuel, lot I (B10, livraison 6c, l'équipe depuis Claude) : ce qui reste de la relecture (2026-11-29, aucun rouge)

Huit des dix jaunes sont corrigés avant le push. Reste :
- **La place libre n'est pas relue à la préparation d'une réactivation ou d'une promotion** : la limite de l'offre se lève
  au clic seulement (refusé avec la phrase de l'offre, rien n'est fait), quand l'invitation la relève dès la
  préparation. Correction proposée : un contrôle en lecture seule, comme `roleDInvitation`, pour `setDisabled(false)` et
  `setRole('admin')`.
- **Une panne entre l'écriture et la ligne de journal**, suivie d'une reprise en « déjà administrateur » ou « déjà actif » :
  le geste n'aura jamais sa ligne `utilisateur.*`, comme dans la console sur la même panne (la même famille que la 6b,
  ci-dessous) ; la ligne de la mise en ligne garde qui et quand.

## 🟡 CSM virtuel, lot I (B10, livraison 6b, le compte depuis Claude) : ce qui reste de la relecture (2026-11-29, aucun rouge)

Neuf des onze jaunes sont corrigés avant le push (décisions : un `null` reste refusé par `set_email_preferences`,
comme par tout booléen d'outil depuis B0d ; renommer l'espace et couper ses alertes restent des écritures directes,
comme les autres réglages). Reste :
- **La révocation de la connexion de Claude, coupée avant d'avoir noté son résultat** : la reprise trouve l'accès de celui
  qui a préparé le bouton révoqué (`accesValide` faux), et la mise en ligne finit « échouée, rien d'autre n'a été fait »,
  alors que la révocation a bien eu lieu. Correction proposée : une reprise d'une révocation dont la cible est la
  connexion même qui a préparé le bouton passe outre ce contrôle, puisque c'est elle qu'on voulait couper.
- **Une panne entre l'écriture et la ligne de journal** (`cle_api.revoquee`, `oauth.revoque`), suivie d'une reprise qui
  rend « déjà révoquée » : la révocation n'aura jamais sa ligne, comme dans la console sur la même panne ; les lignes de
  la mise en ligne restent. Correction proposée : journaliser la révocation avant d'écrire, ou à la reprise d'une
  exécution coupée APRÈS son écriture (ce que seule l'empreinte de l'écriture permettrait de savoir).

## 🟡 CSM virtuel, lot I (B10, livraison 6a, l'offre depuis Claude) : ce qui reste de la relecture (2026-11-28, aucun rouge)

Onze des quinze jaunes sont corrigés avant le push, un douzième en partie. Reste :
- **Une reprise ne voit pas un aller-retour fait dans la console** : la résiliation écrite chez Stripe, l'exécution coupée
  avant d'avoir noté son résultat, puis la résiliation annulée dans la console ; un « Reprendre » tardif résilie de
  nouveau (l'état relu est celui d'avant le clic). La poussée des désabonnements a la même limite. Correction proposée :
  un délai au-delà duquel la reprise d'un geste payant est refusée, comme les 23 heures d'un envoi à une personne.
- **`paiementAOuvrir` vient de la vue de l'offre en cache (30 s)**, alors que la fonction lit l'offre sans cache : un
  Business retiré dans `/ops` avec un Pro vivant, cliqué dans ces 30 secondes, débiterait la carte du Pro là où le
  récapitulatif annonçait une page de paiement. Correction proposée : relire l'offre sans cache au relevé.
- **Un démarrage à l'issue incertaine** (un 503 de Stripe) dit « Rechargez la page » sur la page du oui, qui ne montre que
  l'échec. Sans danger (la relecture chez Stripe évite un second prélèvement) : la phrase est celle de la page Offre.
- **Le bail de 120 s du oui** est plus court que le pire cas d'un geste payant (quatre appels Stripe de 30 s) : passé ce
  délai, un « Reprendre » peut finir en « déjà en cours » alors que le premier passage a facturé, une seule fois.
- Le payeur d'une reprise reste l'administrateur du premier clic, même si un autre clique « Reprendre ».

## 🟡 CSM virtuel, lot I (B10, livraison 5b, les critères d'audience) : ce qui reste de la relecture (2026-11-28)

Les deux rouges (une étiquette d'exclusion inconnue de l'espace n'excluait personne ; une clé de champ de plus de 120
caractères était coupée après le contrôle d'existence) et l'essentiel des sept jaunes sont corrigés avant le push. Reste :
- 🔴 **La console garde la même coupe muette de la clé, hors de ce lot** : `normalizeFieldFilters` coupe à
  `MAX_FIELD_KEY` la clé d'un champ perso, et un import CSV crée une clé depuis l'en-tête sans borne de longueur
  (`src/crm/import.ts`, `user_fields.key` sans CHECK). Un filtre « vide » de la console sur une telle clé vise tout
  l'espace, une campagne comprise. Correction proposée : `normalizeFieldFilters` refuse une clé perso trop longue
  (`FiltreContactInvalide`) au lieu de la couper, et l'import borne la clé qu'il crée ; lire d'abord en base si une clé
  dépasse déjà la borne (un filtre enregistré qui la vise serait alors refusé au lieu de tout viser).
- **L'ancienne puce de `features.md`** (« Claude prépare une campagne, et ne la lance qu'après votre oui », section
  « API publique `/v1` ») ne cite pas les nouveaux critères : sa section porte l'empreinte de deux fiches d'aide
  publiques, la retoucher les republie. À reprendre avec le prochain lot qui touche cette section ; la puce de la section
  « Serveur MCP » porte la liste complète.

## 🟡 CSM virtuel, lot I (B10, livraison 5a, la gestion des campagnes) : ce qui reste de la relecture (2026-11-28)

Le rouge (un renvoi relançait une campagne en brouillon, programmée ou échouée, qui envoyait alors toute sa file
d'attente ; le bouton de la console compris) et six jaunes sont corrigés avant le push. Reste :
- **`list_campaigns` borne après la lecture** : le store relit toutes les campagnes de l'espace et leurs compteurs à
  chaque appel ; un `limit` dans le SQL.
- **`get_campaign` ne pagine pas ses échecs** : au-delà de 100 (ou des 500 lignes que lit le détail), Claude ne les voit
  pas ; `echecs_tronques` le dit.
- **Aucun test ne fait passer un renvoi par `terminer` ni `expurgerEchues`** : sans effet aujourd'hui (le renvoi ne porte
  aucune donnée de contact, et son identifiant ne s'appelle plus `destinataire`, la clé que la purge retire).

## 🟡 CSM virtuel, lot I (B10, livraison 4c, les serveurs MCP des agents) : ce qui reste de la relecture (2026-11-28)

Le rouge (un outil en service changeait de paramètres depuis Claude) et sept jaunes sont corrigés avant le push. Reste :
- **Le réglage d'un outil MCP lit puis écrit hors transaction** (`PgMcpStore.reglerOutil`, `src/agent/mcp/store.pg.ts`) :
  il relit `params`, fusionne, puis réécrit `params` même quand le réglage n'en porte pas. Un import qui change le schéma
  pendant ce temps serait écrasé par l'ancienne liste (l'annonce garde la nouvelle, l'import suivant dit « inchangé »). Et
  le plancher de risque de `update_mcp_tool` se lit dans l'outil avant l'écriture : une montée faite dans la console entre
  les deux serait défaite. Correction : `enTransaction`, `select params, risk ... for update`, `params = coalesce($3,
  params)` nul quand le réglage n'en porte pas, le plancher revérifié sous le verrou.
- **Le journal d'audit ne voit ni le réglage, ni la proposition, ni l'import d'un outil MCP** (`reglerOutilMcp`,
  `proposerOutilMcp`, `rafraichirServeurMcp`, `src/http/agent-mcp.ts`) : depuis la console, aucune trace (c'était déjà
  le cas) ; depuis Claude, seulement la trace générique de B0c. Journaliser `connecteur.modifie` avec l'outil et les noms
  touchés (risque avant et après, paramètres), jamais les valeurs.
- **Un système connecté (4a) montre son adresse entière à Claude** (`list_connector_systems`), et `create_connector_system`
  accepte une adresse qui porte une clé dans sa requête : la règle des serveurs MCP (l'hôte seulement, une clé dans
  l'adresse refusée à la déclaration) ne s'y applique pas encore. Plus rare que pour un serveur MCP (une adresse d'API
  porte rarement sa clé), mais même famille.
- **Une clé dans le CHEMIN d'une adresse ne se détecte pas** à la déclaration depuis Claude (une adresse de serveur
  Zapier, `/s/<secret>/mcp`) : la description renvoie un tel serveur à la console, et Claude n'en relit que l'hôte ;
  rien ne l'empêche de taper une telle adresse qu'on lui donnerait.

## 🟡 CSM virtuel, lot I (B10, livraison 4b, les appels des systèmes connectés) : ce qui reste de la relecture (2026-11-28, aucun rouge)

Corrigés avant de pousser : une description qui dictait sa conduite à Claude (la règle du répertoire) ; une clé tapée
dans un appel (en-tête, paramètre, valeur fixe ou d'essai au nom de secret), désormais refusée à l'écriture et masquée à la
lecture comme à l'essai ; un appel EN SERVICE (un outil, un bloc Appel API, la poussée d'opt-out) qui changeait de
méthode, de chemin ou de corps en un appel d'outil, désormais figé depuis Claude sauf son nom, ses champs lus et ses
valeurs d'essai ; `output_paths` exigé par la route sans défaut dans l'outil ; des refus de schéma sans détail ; le code
du refus de l'essai d'un appel qui écrit (`forbidden`) ; la page de l'agent pour un refus de branchement ; les tests de
la garde de l'essai (les quatre méthodes qui écrivent, la console qui essaie encore un POST). Reste :
- Une course antérieure au lot, désormais jouable par deux appels d'outils en parallèle : le plancher de risque est lu
  (`brancherConnecteur`) hors de la transaction qui écrit l'outil (`PgToolCatalog.ajouterConnecteur`) ; un passage de GET
  à DELETE validé entre les deux laisse un outil `read` sur un DELETE, que `activer` ne revérifie pas.
- Un GET à corps JSON s'enregistre (`verifier` ne le refuse pas) mais ne part jamais : undici refuse un corps sur un GET.
- Le faux `branchementAppels.outils` de `tests/routes-inertes.ts` passe par `as never`.

## 🟡 CSM virtuel, lot I (B10, livraison 4a, les systèmes connectés des agents) : ce qui reste de la relecture (2026-11-27)

Le rouge est corrigé avant de pousser : tant qu'aucun mot de passe n'était enregistré, Claude pouvait fixer l'adresse du
jeton OAuth, que la page ne montrait pas là où le mot de passe se colle ; une consigne glissée dans une conversation
l'aurait fait partir ailleurs. L'adresse d'un système et celle de son jeton se posent désormais à la déclaration et ne
changent plus depuis Claude, et la page montre sous le champ du secret l'adresse vers laquelle il partira. Corrigés aussi :
la clé qu'un passage en `none` détruisait en silence (refusé depuis Claude), la liste réservée à une personne, une clé
glissée dans `oauth` refusée au lieu d'être jetée, l'épreuve et le Test d'un appel qui disent qu'aucun secret n'est
enregistré, des textes inexacts, deux trous de tests. Reste :
- Hors lot, vu par le banc PGlite (PostgreSQL 18) : un `on delete restrict` y rend 23001, que `surAppelsRestants`
  (`src/agent/sources.pg.ts`) ne lit pas ; à la montée en version 18, supprimer un système qui porte des appels rendrait
  500 au lieu de 409. La production est en 17, la CI en 16.
- L'assistant de configuration annonce un brouillon sans clé comme « déclaré, il reste à y brancher l'appel »
  (`src/agent/setup/conversation.ts`), sans dire que la clé manque.

## 🟡 CSM virtuel, lot I (B10, livraison 3b, supprimer un agent au oui, retirer l'autonomie) : ce qui reste de la relecture (2026-11-27, aucun rouge)

Corrigés avant de pousser : la parité des champs de la route de suppression ; un nom d'agent long qui dépassait la borne
du libellé du oui (le bouton nomme désormais l'effet, « Supprimer l'agent », et le récapitulatif nomme l'agent) ; la
description de l'autonomie (sans elle, l'outil est refusé à chaque appel, l'agent ne redemande rien) ; la reprise, qui
relit aussi le rôle de répondeur ; l'ordre des écritures de `update_agent_tool` (l'autonomie se retire avant d'activer, et
un refus dit ce que l'appel a déjà écrit) ; le test de `autonomous: true` accompagné d'un autre champ. Reste :
- Décision pour Julien, sur les deux écrans ensemble (la confirmation de la page de l'agent et le récapitulatif du oui) :
  ce que la suppression emporte et qu'aucun des deux ne dit. L'historique des actions déclenchées (`agent_actions`, en
  cascade depuis 0232, champs recueillis compris) ; les automations déclenchées par ses actions, qui ne partent plus,
  sans bruit (`src/automation/match.ts`) ; un étage de campagne qui le désignait comme répondeur, qui retombe sur le
  répondeur de l'espace (0263) ; un appel de connecteur de la bibliothèque dont il était le dernier agent, qui part
  (`PgAgentStore.remove`).
- Retour arrière vers une image antérieure à la 3b : un bouton `suppression_agent` encore proposé rend 500 au clic, et un
  oui interrompu se conclut `echouee` (`action_inconnue`) ; rien n'est supprimé, comme pour les types ajoutés avant.

## 🟡 CSM virtuel, lot I (B10, livraison 3a, les réglages de l'agent IA) : ce qui reste de la relecture (2026-11-27)

Le rouge est corrigé avant de pousser : `update_agent_tool` détachait, et détacher une action la supprime avec son
historique (ou un appel de connecteur dont c'est le dernier agent), quand la description annonçait le contraire ; depuis
Claude on désactive (`enabled: false`), et le rattachement est réservé à la bibliothèque. Corrigés aussi : un rattachement
déjà fait vaut succès, l'état partiel dit (rattaché puis refusé à l'activation), les identifiants des outils rendus par
`get_agent`, les descriptions, la lecture de la mention extraite, l'historique borné à 50 lignes par défaut, les faux des
montages, un import mort. Reste :
- Les refus des fonctions partagées parlent avec les noms de la route (« agentId requis », « surface invalide » pour un
  `limit` hors bornes, « frequence requise » quand l'argument s'appelle `frequency`).
- Aucun test de route ne couvre le détachement par `PUT .../rattachement` (antérieur au lot).
- `GET /settings/transfert-agent` est attribuée à `get_agent`, qui rend la promesse de chaque agent ; la valeur d'espace
  (un onglet ancien) n'a pas d'outil propre.

## 🟡 CSM virtuel, lot I (B10, livraison 2c, la photo d'un message) : ce qui reste de la relecture (2026-11-27, aucun rouge)

Corrigés avant de pousser : le type des OCTETS fait foi (un « .png » fait de HTML ne part plus en image), un plafond que
tout client MCP accepte (750 Ko), la lecture plafonnée avant le téléchargement, des refus qui disent juste (contact
bloqué, vocal derrière une clé, l'adresse de la console en `action`), le test de câblage du média. Reste :
- Sur la filière application, aucun fichier reçu n'est stocké : `get_message_media` y répond « ce message ne porte aucun
  fichier reçu » pour une photo, ce qui se lit faux ; le dire (la filière, pas le message).
- Un fichier reçu se lit en Free par `GET /v1/messages/{id}/media`, quand l'outil exige l'Inbox comme ses boutons : à
  trancher si l'écart gêne.

## 🟡 CSM virtuel, lot I (B10, livraison 2b, l'effacement des messages au oui) : ce qui reste de la relecture (2026-11-27)

Le rouge est corrigé avant de pousser : une reprise après une coupure qui suivait l'effacement effaçait, au même nombre, des
messages arrivés depuis, que personne n'avait annoncés ; le plus récent est désormais gardé avec le nombre. Corrigés aussi :
« déjà effacés » pour une reprise qui ne trouve plus rien, l'accord au singulier, le lien vers la conversation sur la page du
oui, `get_go_live` qui cite l'outil, un test qui fige l'absence de donnée de contact. Reste :
- Une reprise après une coupure qui suivait l'effacement, puis des messages neufs : elle rend « modifiée, rien effacé de
  plus » (exact) et le oui « échoué », alors que l'effacement annoncé a bien eu lieu ; un espace redescendu entre-temps la
  rend « fonction indisponible » pour la même raison (l'offre est relue avant l'action).
- Les compteurs de la console (non-lus, À traiter) suivent au renouvellement de leur cache court, comme pour les autres
  outils de l'Inbox : le oui ne les invalide pas.

## 🟡 CSM virtuel, lot I (B10, livraison 2a, l'Inbox depuis Claude) : ce qui reste de la relecture (2026-11-27, aucun rouge)

Corrigés avant de pousser : l'urgence avec Traité ou Archivé, la description de `done: false`, `read` et la langue de
traduction bornés, la promesse de paiement unique, la transcription réservée à une personne, l'identifiant mal formé
refusé par l'outil, les commentaires de module, le nom de la fonction extraite, des tests resserrés. Reste :
- La route `POST .../transcrire` rend une 500 sur un identifiant de conversation mal formé (antérieur à ce lot, Postgres
  en 22P02) : un `estUuid` dans `transcrireVocal`, avec les tests de route qui adressent la conversation par `c1`.
- Le délai de reprise n'a aucun écran dans un espace Pro (il vit avec les réglages de l'agent de Meta), et
  `get_inbox_settings` rend `null` pour le défaut sans dire sa valeur.
- Le plafond des opérations coûteuses est partagé avec la console : un agent qui boucle sur `transcribe_message` mange
  celui de l'équipe (même précédent que `preview_contacts_import`).
- Aucun test ne fait passer ces quatre outils par le serveur MCP (garde d'offre, trace B0c, écran).

## 🟡 CSM virtuel, lot I (B10, livraison 1c, la poussée des désabonnements au oui) : ce qui reste de la relecture (2026-11-27, aucun rouge)

Corrigés avant de pousser : la Free qui ne pouvait pas aller au bout du clic, la reprise qui ne relisait pas le réglage,
la liste des appels et la règle d'appartenance recopiées, le récapitulatif qui ne nommait pas l'appel en place, la trace
`settings.poussee_optout`, l'écran et la description de `get_go_live`. Reste :
- `demandeDe` (`src/mise-en-ligne/mise-en-ligne.ts`) n'a pas de cas par défaut : une image plus ancienne, face à un oui
  proposé d'un type qu'elle ne connaît pas, répond 500 au clic au lieu d'un refus lisible (rien n'est écrit). Un défaut qui
  fait refuser `relever` proprement suffirait, pour le prochain type.
- Aucun test ne fait passer `get_optout_push` et `set_optout_push` par le serveur MCP (garde d'offre, trace B0c).

## 🟡 CSM virtuel, lot I (B10, livraison 1b, l'import, les listes, l'histoire d'une fiche) : ce qui reste de la relecture (2026-11-26, un rouge corrigé avant de pousser)

Corrigés avant de pousser : un import qui effacerait les plus anciens (« le plus ancien laisse sa place ») est refusé
avec leur nombre tant que `delete_oldest` ne l'accepte pas (le rouge), le CSV passé tel quel, une erreur du lecteur de
CSV en refus lisible, un mapping sans téléphone refusé, l'export qui dit qu'il part par Claude, les sources d'un refus et
la borne de l'export dans les descriptions, le risque et la joignabilité notés en partie dans la parité. Reste :
- `get_contact_history` et `export_contact_history` rendent l'objet du magasin en camelCase (la famille est en
  snake_case), et `inboxHref` y est relatif, donc inutilisable par Claude.
- `list_blocked_contacts` n'a pas de plafond (la route de la console non plus).
- Aucun test ne passe par le serveur MCP pour ces outils (clé inconnue, double trace, écran).
- La purge du remplacement par l'import de Claude est signée `chemin: 'import'` et prévient Meta (`oublierChezMeta`),
  ce que `openWorldHint: false` ne dit pas (même jaune que `create_contact`, ci-dessous).

## 🟡 CSM virtuel, lot I (B10, livraison 1a, les champs, les étiquettes, un contact) : ce qui reste de la relecture (2026-11-26, aucun rouge)

Corrigés avant de pousser : l'accord dit (`opt_in` obligatoire et booléen), chaque type et chaque borne annoncés
appliqués, `unsupported` pour un champ système, les descriptions (supprimer un champ, retirer une étiquette, le
renommage, les clés des champs supprimés), le BSUID noté en partie dans la parité, le nouveau nom d'une étiquette borné
à 64 caractères par la route, des faux magasins qui lisent `this` et notent l'espace visé. Reste :
- Une création par Claude qui fait de la place (Business ou Entreprise plein, « le plus ancien laisse sa place ») signe
  sa trace `contacts.remplaces` du chemin `console` : un chemin `mcp` dans `CheminCreation`. La purge prévient aussi Meta
  (`oublierChezMeta`), ce que l'annotation `openWorldHint: false` de `create_contact` ne dit pas.
- Un champ json donné à `create_contact` est refusé par la phrase de la saisie, qui renvoie au MCP : dire plutôt à Claude
  que `set_contact_field` le remplit (en Pro).
- Aucun test ne passe par le serveur MCP pour une écriture de ces outils (la double trace `contact.created` et
  `mcp.ecriture`).

## 🟡 CSM virtuel, lot H (B8, livraison 2, un modèle ou un scénario pour une personne) : ce qui reste de la relecture (2026-11-26, un rouge corrigé avant de pousser)

- Une lecture « illisible » du modèle chez Meta pendant l'exécution (422 `template_category_unknown`, « réessayez dans un
  instant ») ferme le oui en échec, alors que c'est une panne : la distinguer par un code à elle de la catégorie non
  admise (définitive), qui partage aujourd'hui le même code, puis la traiter comme une panne (le oui reste à reprendre).
- `trop_tard` (plus de 23 heures après le clic) ne retrouve pas un envoi réellement parti avant la coupure : son nom dans
  Campagnes est celui de tout envoi de l'API (`[API] <modèle>`). Donner à l'envoi du oui un nom qui garde le préfixe et
  porte l'identifiant du oui, puis le chercher avant de rendre `trop_tard`.
- Deux préparations SIMULTANÉES du même envoi peuvent encore créer deux boutons (`trouverProposee` lit avant d'insérer).
- Le balayage horaire (`expurgerEchues`) lit toute la table, graphes compris : un préfiltre sur l'état et la date, ou un
  index partiel, le bornera quand elle grandira.

## 🟡 CSM virtuel, lot H (B8, livraison 1, les envois au oui) : ce qui reste de la relecture (2026-11-26, un rouge corrigé avant de pousser)

- Un brouillon lancé dont le run n'a pas encore démarré, rejoué après une coupure : un second run est enfilé (le claim
  par destinataire évite le double message). Rendre `lancerCampagne` idempotent pour un lancement immédiat.
- Le bail d'une exécution (120 s) n'est renouvelé qu'entre deux actions : une purge de 1 000 fiches suivie de ses 1 000
  lignes d'audit pourrait le dépasser, et un « Reprendre » pendant qu'elle court consommerait deux fois la limite du
  jour. Mesurer la durée, ou renouveler le bail pendant l'action.
- Après une reprise, `delete_contacts` rend comme total ce que la seule reprise a effacé.
- Un refus noté au clic perd le lien de l'offre (`plan_limit`, `credit_required`) : `ResultatAction` ne porte que le code
  et le message.
- La page du oui : aucun test de ses nouveaux libellés (campagne, suppression).
- `dateDeParis` existe deux fois, sous deux formats (`src/mcp/outils-campagnes.ts`, `src/mise-en-ligne/envois.ts`).

## 🟡 CSM virtuel, lot G (B7, les prérequis) : ce qui reste de la relecture (2026-11-26, aucun rouge)

- Le plafond de `contact_support` (cinq par minute et par personne) est distinct de celui de la route : une personne a
  cinq demandes par la console plus cinq par Claude, par minute et par copie. Le partager voudrait le même limiteur des
  deux côtés, passé par le câblage.
- Le contexte de l'espace suit le message écrit par Claude, qui pourrait imiter la mention « joint par le serveur » : le
  placer avant le message, ou dans un champ à part de l'e-mail.
- Un 422 passager (« état du numéro illisible chez Meta ») devient `invalid_args` pour l'agent, comme un code refusé :
  une cause fine dans l'issue du service le rangerait en `unavailable`.
- Deux `activate_number` simultanés peuvent enregistrer deux PIN différents : déjà vrai du double clic de la console.

## 🟡 CSM virtuel, B9 (le pilote) : ce qu'il a appris (2026-11-26)

- Les plafonds n'ont pas à bouger pour un CSM : une mise en service complète fait 16 appels MCP en 5 minutes, 4
  écritures, aucune opération coûteuse (300 par minute et par personne, 10 coûteuses par minute et par espace).

## 🟡 CSM virtuel, lot F (B6b, le lien de test, le déroulé, les journaux) : ce qui reste de la relecture (2026-11-25, aucun rouge)

- L'index du déroulé : `workflow_node_events (tenant_id, wa_id, at)` (ou `workflow_id` en tête), posé `CONCURRENTLY`,
  pour qu'un contact d'une campagne de dizaines de milliers ne relise pas tout le scénario ; `workflow_runs` par
  `(tenant_id, workflow_id, wa_id)` de même. Sans gel aux volumes d'aujourd'hui (mesuré par la relecture).
- `list_delivery_errors` s'arrête aux 100 plus récentes, sans page suivante (la console va jusqu'à 1 000) : un curseur
  par date si Claude en a besoin.
- Une panne de lecture du journal d'erreurs fait échouer tout `get_contact_journey`, déroulé déjà lu compris.

## 🟡 CSM virtuel, lot F (B6a, la simulation) : ce qui reste de la relecture (2026-11-25, un rouge corrigé avant de pousser)

- L'agent de Meta en répondeur : `simulerParcours` appelle `walk` sans `mbaActif`, alors qu'en production un template
  sans bouton n'attend pas quand l'agent de Meta répond (`etapeOffreUnChoix`). Lire `mbaActifPour` de l'espace et le
  passer (avec B6b, qui touche le câblage du MCP) ; d'ici là, la description de l'outil le dit.
- Les heures ouvrées de l'espace : à lire et à passer (`businessHours`), pour l'Attente « jusqu'aux heures ouvrées »,
  aujourd'hui un passe-plat, et les Conditions sur elles.
- Le nom, le numéro, la langue et le dernier message du contact fictif : réglables par `contact` (une Condition
  « pays = FR » lit le numéro), vides aujourd'hui et dits comme tels.
- Un formulaire rempli et une pièce reçue par une Question : une forme de réponse de plus (`{ formulaire: true }`,
  `{ fichier: genre }`).
- L'extraction JSON sans les types des champs (`typesChamps`) ; deux lignes vers le même champ montrent la valeur
  finale ; le bouton de lien et les `{{variables}}` d'un message rapide ne sont pas montrés.
- `finDe` (`tests/workflow-simulation.test.ts`) confond « terminé » et « répondeur » : les distinguer par l'appel qui
  rend la main à l'agent de Meta.
- Le choix de la version jouée recopie `versionDeTravail` (`src/workflow/scenarios-api.ts`) : l'exporter et s'en servir.
- L'ordre de publication : la vitrine et `/developers/mcp` annoncent l'outil dès le push, l'API le sert au déploiement.

## 🟡 CSM virtuel, lot E (la recette du pilote) : ce qui reste hors du lot (2026-11-24)

- La recette complète (attente, condition, appel API, fonction JS, « Aller à », e-mail, RCS, formulaire, envoi au MBA) :
  la brique du plan qui la porte (B10), le pilote n'a besoin que de la Question et de l'Action.
- Une valeur de champ « maintenant » ou « dernière saisie », la valeur d'un champ
  jugée selon son type à l'écriture (aujourd'hui le moteur la juge à l'envoi).
- De la relecture du lot E (aucun rouge ; réglés avant de pousser : les champs de base refusés sur un espace neuf, la
  relance au-delà de 24 h annoncée comme possible, une recette relue que l'écriture refuserait, le libellé des champs
  posés dans la console, deux commentaires, deux tests). Reste :
  - Un champ `json` : une recette peut y ranger une réponse ou une valeur, ce que la console n'offre pas, et
    `avecGardeJson` le vide alors. Le refuser à la compilation demande le type des champs dans `ReferencesResolues`.
  - Un template placé derrière une Action d'entrée exige des sources pour ses variables (`cheminArbre.length > 1`),
    alors que `/v1/sends` les remplit déjà : le refus est trop strict, et son commentaire est devenu faux.
  - Réécrire un scénario de la console efface le `name` de ses blocs.
  - Une relance en message libre derrière une échéance de 24 h ou plus : à juger par l'analyse de fenêtre à
    l'écriture (`analyserFenetre`), aujourd'hui seulement dite au modèle et dans la doc.

## 🟡 CSM virtuel, lot D (le brouillon) : ce qui est reporté (2026-11-24)

- `/v1/scenarios` : l'option `brouillon` (corps de `POST` et `PUT`) et `POST /v1/scenarios/{id}/publish`, que le plan du
  lot range dans B4. Reportées après le pilote (B9), qui passe par Claude : l'option seule, sans la route, laisserait un
  intégrateur avec un brouillon qu'il ne peut pas mettre en ligne, et la route doit câbler la publication (un template
  en revue la programme), un code de refus neuf, la doc des développeurs (« Pas de brouillon ») et le SDK.
- De la relecture du lot D (deux rouges réglés avant de pousser : le nom qui se renommait en ligne, les ids des blocs
  d'un scénario de la console perdus à la publication ; réglés aussi les commentaires et descriptions périmés et la
  phrase d'`update_scenario` coupée par la vitrine). Reste :
  - L'éditeur ouvert et Claude : « Publier » de la console publie le brouillon du SERVEUR (celui de Claude, que l'écran
    ne montre pas), et l'enregistrement automatique écrase le brouillon de Claude sans contrôle d'empreinte.
  - `/v1` bloqué par un brouillon de Claude : le `PUT` est refusé tant que personne ne publie, `GET /v1` ne le montre
    pas, et « l'abandonner dans la console » n'est pas un geste qui existe (phrase d'avant B4).
  - `versionDeTravail` (`scenarios-api.ts`) et `grapheEditable` (le magasin) n'ont pas la même règle : un brouillon VIDE
    de la console est ignoré par la première, donc remplaçable avec l'empreinte du publié.
  - Une écriture en brouillon réussie revient en refus (`scenario_not_describable`) si la version publiée ne se décrit
    pas (la relecture finale de `remplacerLeBrouillon`) ; peu atteignable, `get_scenario` refusant déjà de la lire.
  - Un scénario de la console VIDE : Claude ne peut ni le remplir (aucune empreinte) ni le recréer sous son nom.
  - Une réécriture identique d'un scénario de la console laisse un brouillon sans effet (les ids d'arêtes et les données
    des blocs propres à la console diffèrent).
  - `plugin/README.md` (« construit par Claude, puis envoyé à un contact pour l'essayer ») : une mise en ligne passe
    désormais entre les deux ; avec la compétence du CSM (B9).
  - Le bout en bout « brouillon, proposition, clic » que le plan annonçait n'est pas un test : il se joue à l'essai réel.

## 🟡 CSM virtuel, lot C (le oui de mise en ligne, les versions) : ce qui reste après l'écriture (2026-11-24)

- Une mise en ligne interrompue ne se reprend que par un clic, ou par l'outil d'un envoi (`launch_campaign`,
  `delete_contacts`, B8) : le worker ne la reprend pas (il n'efface que ce qu'un envoi gardait de son destinataire). À
  décider avec le câblage du répondeur dans le worker.
- Le récapitulatif écrit par le serveur est en français seulement : la console anglaise le montre tel quel.
- Les mises en ligne gardent les graphes montrés (`actions`) sans durée de rétention : une purge (90 jours ?) à décider.
- Les versions d'un scénario ne se voient pas dans la console (le cadrage les y veut) : un écran et sa route, avec B10.
- De la relecture du lot C (aucun rouge ; réglés avant de pousser : la reprise après un refus noté, l'offre revérifiée
  pour toute action, la lecture sans `as`, la version du plugin, quatre commentaires périmés). Reste :
  - « Reprendre » n'a ni échéance ni revérification : une exécution coupée, reprise des jours plus tard, republie le
    graphe gardé par-dessus une publication faite depuis. Refuser la reprise après `expire_le`, ou rejouer `relever`.
  - La publication PROGRAMMÉE (un template de bloc en validation) suivie du répondeur : la mise en ligne échoue au
    répondeur après un effet partiel. Juger les templates dès la proposition, ou l'annoncer dans le récapitulatif.
  - Le rejeu du répondeur (défaut ancien) : coupé après `setRepondeur` et pendant `toutRetirer`, le rejeu s'arrête sur
    `memeReglage` et la liste de l'agent de Meta n'est jamais vidée.
  - Le journal : `origine: 'mcp'` pour une action cliquée dans la console ; le clic de reprise d'un second admin n'est
    tracé nulle part.
  - `features.md` (§ du constructeur, « la version précédente n'est conservée nulle part ») est périmé, mais sa section
    est citée par la fiche publique `creer-un-scenario` : la fiche, son empreinte, `vitrine:aide` et `aide:charger`
    ensemble. L'infobulle de « Publier » (« pas de retour arrière ») suit l'écran des versions.
  - `workflow_graphe_forme` (0315, en production) lève sur un bloc qui n'est pas un objet (`n - 'position'`) : théorique
    (`parseGraph` l'interdit, et `forme` du store fait déjà de même), à garder par une migration (`case when
    jsonb_typeof(n) = 'object'`) avec son jumeau du store.

## Les guides de la vitrine : ce qui reste hors dépôt (plan `2026-11-24-guides-vitrine`)

Les trois lots sont en ligne le 2026-11-24 (`9724f73e3`, `e54094364`, `38c6eec3a`) : Ressources › Guides, le hub
`/guides/`, le comparatif RCS, SMS ou WhatsApp, l'opt-in, la coexistence et la page « API WhatsApp Business ».
- **À Julien** : les redirections 301 de www (WordPress) et de messagingme.app vers ces pages (la note d'origine porte
  la table), la déclaration du sitemap dans Search Console, et une relecture de l'opt-in par un DPO.
- 🟡 Un lien vers `/api-whatsapp-business/` depuis la page Développeurs (gabarit de ~130 pages générées, jumelle anglaise
  écrite à la main) et depuis le bloc « API et serveur MCP » de l'accueil, que la note proposait.

## Guide de démarrage (plan `2026-11-24-guide-demarrage`) : la suite, et les jaunes des lots 1 à 5

- L'essai réel qui clôt la feature : un compte neuf sur la SANDBOX regarde le film, suit la checklist et les parcours
  (agent IA d'abord) dans la console de production.
- 🟡 La carte « Bien démarrer » de l'Accueil ne se relit qu'au montage et au retour sur l'onglet : une étape faite sans
  quitter la page ne se coche qu'au rechargement.
- 🟡 Sans numéro, l'Accueil montre deux invitations qui se recouvrent : la carte « Bien démarrer » (prochaine étape :
  relier le numéro) et « Votre numéro WhatsApp n'est pas encore connecté ».
- 🟡 La carte qui accompagne et le panneau d'aide sont tous deux `fixed right-5 z-40` : ouvert pendant un parcours, le
  panneau est recouvert sur l'Inbox (`top-16`) et recouvre la carte ailleurs sur un écran bas. Replier la carte à
  l'ouverture de l'aide, ou la décaler.
- 🟡 La carte ne descend que pour sa cible et son voisin immédiat (160 px) : elle peut encore couvrir un autre bouton
  du haut à droite (« Supprimer » sur la fiche d'un agent) ; elle se replie.
- 🟡 Parcours campagne : une campagne reprise d'un brouillon, ou ouverte sur `?etape=`, laisse la carte sur une étape
  passée (chaque passage attend la section SUIVANTE, l'avance en chaîne est impossible) jusqu'à « Suivant ».
- 🟡 Parcours Shopify sur une boutique déjà branchée : le formulaire vit dans « Rebrancher », replié ; la carte parle
  d'un formulaire caché, sans cadre.
- 🟡 Une cible plus haute que l'écran (le canevas d'un scénario, le mode opératoire Shopify) : la carte en bas en
  couvre un coin (les contrôles du canevas) ; mieux vaut ne pas cadrer une telle cible.
- 🟡 « Publiez » : `workflow-publier` n'existe que s'il y a quelque chose à publier ; sans lui, la carte parle d'un
  bouton encadré absent.
- 🟡 La relecture de la carte (400 ms) tourne aussi onglet masqué ; « Y aller » paraît une fraction de seconde au
  premier rendu, avant la première relecture.

## La carte Shopify de l'Accueil (2026-11-24, `1f0f19723`)

- `aide:charger` en production pour la fiche « Canaux et services » (elle parle désormais de la carte Shopify), après
  avoir comparé `docs/aide` à origin.

## 🟡 Le oui aux données de la fiche pose l'outil : la relecture (2026-11-23, aucun rouge)

- Tant que « Lire la fiche du contact » n'est pas actif, sa ligne d'activation revient dans le diff à chaque message
  d'un entretien fini (avec sa carte, qui écrase des mots retouchés à la main si on garde la ligne) : un refus ou une
  ligne jetée n'est pas mémorisé.
- Outil existant inactif : jeter ses deux lignes de mots et garder la ligne d'activation n'active rien, et l'écran dit
  quand même « C'est enregistré » sans le signaler.
- Le serveur range « oui » ou « non » à la place de la réponse du client : la nuance (« oui, mais Shopify seulement »)
  est perdue.

## 🟡 L'agent IA lit les données Shopify et HubSpot de la fiche : la relecture (2026-11-23, aucun rouge)

- Un entretien déjà fini dans un espace qui branche ENSUITE Shopify ou HubSpot rouvre le point `donnees_client` : la
  demande suivante du client (changer le ton) n'a sa proposition qu'après avoir répondu à cette question (« non »
  suffit), et la refermeture relance une synthèse payée sur notre clé. Ne rouvrir que si l'entretien n'avait jamais été
  fini, ou poser la question sans geler la proposition.
- Les commandes de test sont rendues à l'agent comme les autres (choix assumé : les essais sur une boutique de test
  doivent montrer quelque chose). Les écarter, ou les marquer, quand une vraie boutique arrive.
- Un `fulfillments/create` rejoué ou arrivé en retard remplace le lien du colis le plus récent par un plus ancien :
  comparer la date de l'expédition avant d'écrire.
- L'écriture du lien de suivi ajoute jusqu'à quatre requêtes avant `servir`, sans délai maximal : une base lente
  retarde la réponse à Shopify. Borner l'appel (au mieux, comme le reste).
- Les libellés des champs HubSpot entrent dans la consigne de l'entretien, ramenés à une ligne de 60 caractères, sans
  passer par la neutralisation des délimiteurs du bloc de données. Seul le marchand les écrit.
- La console jette `expedieeLe` (`lireCommande`, `web/lib/achats-shopify.ts`) : l'onglet Shopify de la fiche pourrait
  dire « expédiée le … ».

## 🟡 Segments Shopify, lot 7c (« a écrit », « a cliqué », « sans jamais écrire ») : la relecture (2026-11-27, aucun rouge)

Pris dans le lot : les dates rendues à Claude (chaque critère la sienne), le manuel, un commentaire, le plan. Restent :
- **Une écriture ratée de la réponse classe à tort dans « a cliqué sans jamais écrire »** : `noterActivite` est au
  mieux (journalisé `activite_non_notee`) ; sur l'unique message d'un contact, `derniere_reponse_le` resterait vide. La
  clause pourrait vérifier aussi l'absence de message entrant conservé, comme `ficheNeeDeShopifySansWhatsapp`.
- **La fiche « Lancer une campagne »** décrit encore « Achats et activité » comme « actifs ou inactifs » : incomplet, pas
  faux. ⚠️ Son étape 4 frôle les 2 000 caractères (`decouperFiche`) : la phrase va dans une section à part.

## 🟡 Segments Shopify : ce que la feuille de route n'a pas porté (relevé le 2026-11-26, chantier fini)

La feuille de route de la spec (`docs/superpowers/specs/2026-11-21-segments-shopify-enrichis.md`, lots 1 à 7) est
livrée. En la relisant contre la spec entière, ceci n'est entré dans aucun lot :
- 🔵 **Les questions ouvertes de la spec sont toutes tranchées (Julien, le 2026-11-27, réponses écrites sous chacune)** :
  ni instantané des collections, ni historique des analyses, ni intention « délai de livraison », ni copie automatique
  des étiquettes Shopify, ni remboursements déduits dans les segments, ni segments Shopify en direct, ni critère en `/v1`.
- **`read_customer_merge` (question 15, tranchée le 2026-11-27)** : livré (lot 7d), mesuré le même jour sur « Messaging
  Me demo » (Shopify accepte le droit, la fusion de deux clients arrive en `completed` et passe tout au client gardé),
  proposé aux marchands (carte et skill). Reste : pour une boutique de Claude Code, le sujet `customers/merge` dans son
  `shopify.app.toml`, une fois vérifié par la CLI (une ligne fausse ferait échouer `shopify app deploy`) ; et savoir si
  Shopify envoie d'autres statuts avant `completed` (lisible dans le journal : `shopify_fusion_non_terminee`).
  🟡 De la relecture du lot 7d (aucun rouge) : la fusion n'est gardée ni par l'offre ni par l'interrupteur (un espace
  repassé en Free reste abonné chez Shopify, aucun désabonnement n'existe) ; un `orders/paid` en retard de l'absorbé
  réécrit `client_id` ; la première lecture des liens de l'absorbé précède le verrou des fiches (un lien posé entre les
  deux reste à l'absorbé, la relecture le défait).

## 🟡 Segments Shopify, lot 7b (la commande face à la dernière analyse) : la relecture (2026-11-26, un rouge corrigé)

Le rouge (la commande comparée à l'heure du job d'analyse, pas au dernier message) est corrigé et tenu sur PGlite ; les
jaunes lourds sont pris dans le lot (l'annonce par l'API, la partition, la jointure bornée). Restent :
- **Le serveur HTTP ne refuse pas le critère sans boutique** (comme les boutons « sans commander ») : posé à la main,
  `aucune_apres` y vise toutes les fiches analysées. L'outil refuse, la console ne l'offre pas.
- **Ce que le suivi ne voit pas** : une commande d'avant le début du suivi (au-delà du rattrapage) ou d'après la coupure
  de la boutique compte comme « aucune après ». Le MCP rend `orders_recorded_since`, la console ne le dit pas ici.
- **Un espace redescendu d'Entreprise garde ses anciennes analyses** : l'annonce lui retire le critère, mais un
  brouillon de campagne qui le portait déjà le garde visible pour être retiré.
- Le commentaire de `CLES_SEGMENT.commandeVsAnalyse` (`web/lib/partage/segments.ts`) dit encore `analyse_le` : la
  clause compare au dernier message analysé (`analyse_fenetre_fin`). À corriger avec le prochain lot qui touche `web/`.

## 🟡 Segments Shopify, lot 7a (le rattrapage sur 24 mois) : la relecture (2026-11-26, un rouge corrigé)

Le rouge (un contact purgé avant la trace des numéros effacés recréé par un rattrapage de 24 mois) est corrigé et tenu
par des tests, sur PGlite compris. Restent :
- **La trace des numéros effacés dure 760 jours pour tous les espaces**, Free et sans boutique compris, quand seul un
  rattrapage de 24 mois en a besoin. À confirmer par Julien au titre de la minimisation (l'empreinte est un HMAC, le
  numéro n'est jamais gardé), ou à borner aux espaces qui ont une boutique.
- **La règle des purges d'avant la trace bloque toute création d'avant le 2026-11-25** dans un espace concerné, même
  pour un numéro jamais supprimé : trois espaces de test aujourd'hui.
- **Aucune commande de plus de 60 jours n'a été lue en vrai** : la boutique de démonstration est trop jeune ; l'essai
  prouve la détection du droit et la fenêtre annoncée.

## 🟡 Segments Shopify, lot 6d (les étiquettes en direct) : la relecture (2026-11-26, aucun rouge)

Les jaunes peu coûteux sont corrigés dans le lot (casse en SQL, Free sans abonnement, un abonnement par synchronisation,
origine requise, constante renommée, journal à vide, commentaires, plan). Restent :
- **Les liens sont lus sans verrou** (`appliquerDuWebhook`, `etiquettes.pg.ts`) : une synchronisation qui défait un lien
  du client entre la lecture et l'insertion fait échouer TOUTE l'insertion en 23503 (journalisé, 200, la relecture
  répare), et un interblocage avec `ecrireRecherche` est possible (Postgres en tue un). Après `verrouillerFiches`,
  verrouiller les liens du client sur les fiches vivantes (`for key share`, triés par fiche), jamais avant les fiches
  (cycle avec la purge).
- **Une relecture qui a lu Shopify avant l'événement et écrit après le défait**, comme deux webhooks dans le désordre
  (`occurredAt` ignoré) : perdu jusqu'à la relecture suivante (24 h au plus). Comparer à la date de lecture du client si
  cela se voit en vrai.
- **L'abonnement n'est jamais retiré** : une synchronisation éteinte, ou un espace passé en Free, reçoit encore les
  webhooks (une vérification, une transaction à vide). Un étiquetage en masse dans Shopify devient une rafale de
  requêtes, sans file.
- **L'attente d'un segment asynchrone, quand aucun client n'est relié, se réabonne toutes les 15 s** (réponse « déjà »).
- **Aucun `lock_timeout` sur la transaction du webhook** : derrière une longue purge, Shopify réessaie (sans perte).
- **`fiches_etiquetees` reste périmé** jusqu'à la synchronisation suivante (affichage seulement).
- **Les boutiques de Claude Code** : la ligne du sujet dans `shopify.app.toml` se mesure au premier déploiement réel.

## 🟡 Segments Shopify, lot 6c (les segments construits dans Shopify) : la relecture (2026-11-25, un rouge corrigé)

Le rouge (le motif d'identifiant de la lecture console sans sa barre oblique inverse : aucun segment affiché) est
corrigé et tenu par un test ; les jaunes lourds sont corrigés dans le lot (un segment ne bloque plus les étiquettes ni
les autres segments, une page s'écrit seulement si la lecture en est à elle, le choix de la Free est gardé, l'outil fait
le choix avant de lancer, la liste dédupliquée et triée, `pas_fini` sans requête et le curseur sur place tenus pour des
pannes). Restent :
- **L'attente d'une requête asynchrone coûte un passage entier toutes les 15 s** (jeton, droits, liste relue, jusqu'à
  250 lignes réécrites) : attendre dans le passage en réutilisant le jeton, ou relire la liste au plus une fois par
  synchronisation. La borne de 30 minutes vaut par segment : jusqu'à 20 fois 30 minutes pour une synchronisation.
- **`find_contacts` ne rend pas la date de lecture des segments visés** (comme `shopify_tags_synced_at`) : l'agent passe
  par `get_shopify_state`.
- **`get_shopify_state` peut rendre 250 requêtes ShopifyQL de 5 000 caractères** : ne rendre la requête que des segments
  suivis, ou la couper.
- **L'ordre des verrous** : l'update `partiel` de `finir` et le `for update` de `purgeMany` (`contact-store.pg.ts`) n'ont
  pas d'`order by` (interblocage détecté par Postgres, sans perte).
- **Un segment refusé avant sa première page ne se voit nulle part** dans la console (journalisé seulement) : le dire
  sur la ligne du segment.
- **Une requête asynchrone que Shopify ne connaît plus rend `INTERNAL_SERVER_ERROR`, pas un nœud nul** (mesuré en
  production le 2026-11-25, sur « Messaging Me demo ») : `suivreRequeteAsynchrone` ne dit donc jamais `perdue`, et le job
  la traite en panne passagère jusqu'à la borne des 30 minutes. La traiter comme perdue (l'oublier et la recréer). Le
  reste du chemin est mesuré : la création passe avec `read_customers`, la requête est prête en moins de 2 s sur un petit
  segment, sa lecture par `queryId` rend les mêmes membres ; son identifiant n'est pas numérique (un UUID). Les deux codes
  de Shopify (`USE_CUSTOMER_SEGMENT_MEMBERS_QUERY_CREATE_MUTATION`, `QUERY_NOT_COMPLETE`) restent à voir au premier
  segment lourd.

## 🟡 Segments Shopify, lot 6b bis (un client Shopify relié par tous ses numéros) : la relecture (2026-11-25, aucun rouge)

- Chaque geste du marchand (« Synchroniser maintenant », allumage, `sync_shopify_customer_tags`) cherche de nouveau
  toutes les fiches : une requête Shopify par 25 fiches, environ 700 points demandés chacune. Aucun délai minimal entre
  deux gestes en Pro (la Free en a un de 24 h) : un marchand qui clique en boucle relance tout à chaque fois.
- La reprise des lignes par la migration du lot n'est prouvée que sur le banc PGlite (lignes posées comme le code du 6b
  les écrit) : la CI applique les migrations à des tables vides.
- L'aide ne dit pas qu'une adresse de livraison enregistrée chez une cliente (un cadeau) relie aussi la fiche du
  destinataire et lui donne ses étiquettes : c'est la décision « le max de numéros », sans phrase pour la dire.

## 🟡 Segments Shopify, lot 6b (les étiquettes des clients Shopify) : ce qui reste (2026-11-24)

- Le refus « pas encore lu » des segments Shopify (collections et étiquettes) remonte au MCP en `invalid_args` ;
  `conflict` dirait mieux qu'il faut attendre ou lancer une lecture.
- Un refus de Shopify sur la seule recherche par téléphone fait échouer toute la synchronisation des étiquettes
  (`refusee`) : garder la lecture par identifiant.
- `skip locked` (prendre, dues) et `for key share` (verrou des fiches) ne sont prouvés par aucun test : un test à deux
  connexions dans le job integration, sur le modèle de `agent-catalog.integration.test.ts`.
- Les captures de l'étape 10 de « Brancher ma boutique Shopify » et de la carte ne montrent pas « Synchroniser les
  étiquettes » (`npm run aide:captures`). Aucun texte propre à `sync_shopify_customer_tags` dans
  `scripts/vitrine/boutique-textes.ts`.
- Essai réel : sur la boutique de développement, une étiquette « VIP » posée sur un client chez Shopify, la
  synchronisation allumée, le filtre « Étiquette Shopify : VIP » qui retient sa fiche et elle seule, la copie explicite.
- Fraîcheur des étiquettes entre deux relectures : les webhooks d'étiquettes (lot 4b de la spec).
- Le workflow de déploiement accepte un commit plus ancien que la révision en production : un déploiement épinglé
  lancé après celui d'un pair retirerait son code (vu le 2026-11-25 avant le lancement, journal du lot 6b). Une étape
  qui exige `git merge-base --is-ancestor <révision en production> <commit>`, sauf retour arrière voulu (une option).

## 🟡 Segments Shopify, lot 5b (« Rattraper » fait entrer les acheteurs) : la relecture (2026-11-24, un rouge corrigé)

- La trace des numéros effacés ne bloque que la CRÉATION : une commande d'avant l'effacement rejoint une fiche qui
  existe (recréée par une commande d'après, ou dans la même page). Faut-il qu'elle bloque aussi ce rattachement ?
  (décision de Julien à prendre)
- Le numéro `phone` de la commande compte comme numéro de l'acheteur (avec celui du client et de la facturation) : à
  confirmer à l'essai réel.
- `commandesSansWhatsapp` garde, avec la règle des purges d'avant la trace (lot 7a), les suppressions d'avant la 0317 :
  le garder tant que le rattrapage lit des commandes d'avant elle, soit jusqu'en novembre 2028 avec 24 mois.
- `PHRASE_ATTESTATION_REQUISE` (automations) montre encore des noms d'outils dans la console.
- `tests/integration/sans-whatsapp.integration.test.ts` (lot 2a) simule encore une suppression par `update deleted_at`.
- Les données client protégées de Shopify (prénom, nom) : à vérifier à l'essai réel ; un ACCESS_DENIED y ferait
  refuser tout le rattrapage.
- L'aperçu MCP refuse sans attestation (la skill pose d'abord la question et lit les places par `get_plan`) ; les
  comptes d'une page sont perdus si `avancer` échoue après l'écriture (recomptés « déjà connues ») ; un onglet ouvert
  avant le push dit « aucune fiche n'est créée » ; au plafond, les commandes les plus anciennes prennent les places.
- Essai réel : Maison Saint-Honoré (l'aperçu annonce les fiches à créer et les places ; les fiches créées ont la bonne
  source et le bon nom ; une fiche montre sa commande et ses produits ; relancé, rien de plus), puis un contact
  supprimé, un cadeau, une offre presque pleine.

## 🟡 Segments Shopify, lot 6a (« a acheté dans la collection ») : la relecture (2026-11-24, aucun rouge)

- Un produit que Shopify refuse seul, à chaque fois (`INTERNAL_SERVER_ERROR` sur un lot réduit à lui), bloque la
  première lecture de tout l'espace : `reserver` reprend les jamais-lus dans l'ordre, `lue_le` n'est jamais posé.
  L'écrire lu et incomplet après N échecs. (Le titre coupé au milieu d'un emoji, l'autre cause, est corrigé.)
- Un nœud illisible efface les collections connues du produit pendant 24 h, et l'écran l'explique par « plus de 50
  collections » : garder les anciennes, ou dire la vraie cause.
- Le cache part des lignes pour `aLire`, de lui-même pour `reserver` et `resteALire` : un produit dont les commandes ont
  été purgées se relit chaque jour et compte encore dans « N produits commandés ».
- La console : pendant la première lecture, une liste vide est jugée complète (un critère posé est dit « plus parmi les
  collections lues ») ; une première lecture de plus de 15 minutes s'affiche « Aucune collection lue » ; l'anglais
  promet une relance, fausse pour une boutique coupée ; `REFUS_SANS_LECTURE` dit d'ouvrir le volet même quand rien
  n'est à lire.
- `get_shopify_state` ne rend que les 50 premières collections, sans recherche : une collection au-delà est
  introuvable depuis Claude (la console a la recherche). Il garde `readOnlyHint: true` alors qu'il peut enfiler une
  lecture. `prepare_campaign`, `tag_contacts` et `set_contact_field` ne rendent pas `collections_read_at` (la
  description le dit désormais).
- L'appel GraphQL Admin (frein, lecture du corps, erreurs) existe en trois copies (`clients.ts`, `commandes-lues.ts`,
  `collections-lues.ts`) : le factoriser.
- `PRODUITS_PAR_LOT` (10) repose sur une estimation d'environ 53 points par produit : la régler sur
  `shopify_collections_cout` mesuré sur la boutique d'essai. `aLire` relit tous les produits distincts des lignes à
  chaque ouverture du volet et à chaque relecture de 5 s pendant une lecture : à mesurer sur un gros espace.
- Une lecture perdue en panne passagère, les essais de pg-boss épuisés, reste « en cours » 15 minutes puis s'affiche
  « aucune collection lue » sans parler de la panne. Un produit « trop lourd » seul relance un job en échec au plus une
  fois par quart d'heure.
- Le refus d'une collection inconnue la nomme par son identifiant : si c'est illisible pour les marchands, garder une
  table des collections vues. La raison d'un refus de lecture est en français dans la console anglaise.
- L'audience d'une campagne avale un 400 en silence (comportement existant) : avec une collection plus connue, le
  compte affiché reste l'ancien.
- La page « Depuis Claude » (`aide-claude-textes`, « Cibler par les commandes ») ne parle pas des collections.
- `tests/integration/shopify-store.integration.test.ts` (« un panier verrouillé est sauté ») échoue sur le banc PGlite
  par nature (une seule session) : le sauter sur PGlite. `mcp-agent` dépasse 5 s dans chaque passage complet local,
  vert seul en 1 à 1,5 s : à quantifier sur la référence.

## 🟡 Segments Shopify, lot 5 (le rattrapage des commandes des 60 derniers jours) : la relecture (2026-11-23, aucun rouge)

- La file `shopify-reprise` est servie un job à la fois (`src/worker.ts`, aucune `concurrency`) : vers huit rattrapages
  simultanés, celui qui attend son tour dépasse 15 minutes sans passage, se dit « interrompu » et peut être relancé de
  zéro. Sans effet au volume actuel ; `concurrency` 2 ou 3 avec `groupConcurrency: 1` (le `groupId` est déjà l'espace).
- La taille des pages (`PAR_PAGE_REPRISE`, 5) : mesurée le 2026-11-24 sur la boutique d'essai, la première page de
  5 commandes a demandé 86 points et en a coûté 26 (`shopify_reprise_cout`). 25 par page resterait vers 450 points
  demandés, sous le plafond de 1 000 par requête : à relever avec le prochain lot de fonctionnalité qui touche le
  rattrapage, après une mesure sur une boutique aux commandes plus longues (plus de lignes).
- La raison d'un arrêt (`erreur` de la reprise) est écrite en français, et s'affiche telle quelle dans la console anglaise.
- `read_products` est demandé depuis le 2026-11-24 (lot 5, suite) : le lot 6 (collections) n'a plus à l'ajouter aux
  listes de droits, seulement à s'en servir ; les apps branchées avant doivent l'ajouter (la fiche et la skill le disent).
- La vitrine dit « vos clients choisis par leurs commandes depuis le branchement de votre boutique »
  (`scripts/vitrine/boutique-textes.ts`) : incomplet depuis le rattrapage, pas faux. À reprendre avec un lot de la vitrine.

## 🟡 Segments Shopify, lot 4 (boutons « a écrit » et « a cliqué » sans commander)

- 🔵 **DÉCIDÉ par Julien le 2026-11-23 : une période réglable à côté des boutons, plus tard** (question 22 de la
  spec). Le lot 4 part sans réglage : « a écrit » veut dire un message reçu encore connu, « sans commander » aucune
  commande enregistrée. Un lot suivant ajoute à côté de chaque bouton une fenêtre de jours (« a écrit dans les 30
  derniers jours »), sans toucher au geste en un clic ; la pastille reste le compte du bouton seul.
- La relecture (2026-11-23, aucun rouge) : les deux comptes des pastilles (`comptesDesBoutons`, `src/http/import.ts`)
  n'ont pas de délai maximal, et `GET .../contacts/segments` est la garde de TOUS les critères de segment : sur un gros
  espace et une base chargée, le volet s'ouvre lentement. Les borner (2 à 3 s, puis « aucun bouton »), par une course
  contre une minuterie ou un `statement_timeout`, quand le volume viendra.

## 🟡 « Construire en parlant » : coupures et questions reposées, la relecture (2026-11-23, aucun rouge)

- Un envoi coupé sur le tour qui TERMINE l'entretien : le serveur l'a traité, mais la relecture du fil ne rend ni la
  proposition ni le diff, donc pas de bouton « Enregistrer ». Le client doit renvoyer un message (« montre-moi la
  proposition ») ; le dire dans le message de la coupure, ou faire rendre la dernière proposition par le GET.
- La confirmation d'une réponse notée marque le point couvert AVANT la réponse du client : un « non, plutôt 45 minutes »
  n'est retenu que si le modèle réécrit la réponse du point d'avant. Garder le point « à confirmer » ouvert un tour.
- Au tour des moments, la consigne n'a pas de branche pour une réponse qui ne cite rien sans dire « aucun » (une
  question du client) ; et un « ? » que le modèle écrit malgré la consigne bloque la relance, la liste du premier moment
  n'est alors pas montrée. La ligne « déjà dit, demande-lui de confirmer » contredit « ne pose aucune question » quand
  le point des moments a déjà une réponse notée.
- Un chiffre qui ouvre une phrase sans rapport avec un choix (« 3 jours après… ») au tour d'une action est lu comme un
  numéro ; et si le modèle paraphrase ses libellés au point qu'aucun mot-clé ne ressort, le numéro ne désigne rien et
  la question revient.
- Le 13e moment cité est coupé sans que le client le sache : le dire dans le message du tour.
- Test manquant : la relecture d'un fil dont `auteurs` est plus court que `messages`, coupé à 4 000.
- Non mesuré sur le vrai modèle d'entretien : qu'il se taise au tour des moments et recopie la liste dans l'ordre. Les
  gardes du serveur (liste vue, confirmation) tiennent même s'il ne le fait pas ; l'essai réel le dira.

## 🟡 Segments Shopify, lot 3 (produits achetés, réassort, sixième part) : la relecture (2026-11-23, aucun rouge)

- 🔵 **DÉCIDÉ par Julien le 2026-11-23 : un lot RGPD à part pour `customers/data_request`** (question 14 de la spec).
  Aujourd'hui, l'e-mail `shopify_demande_donnees` prévient les administrateurs de l'espace sans détailler ce que l'on
  garde sur ce client : ses commandes, et depuis le lot 3 les produits qu'il a achetés (titre, SKU, quantité, date). À
  faire : que l'e-mail, ou un export joint, liste ce qui le concerne.
- `produitsVus` relit toutes les lignes de l'espace à chaque recherche (la console interroge toutes les 250 ms pendant
  la frappe, `get_shopify_state` à chaque appel) : `ilike '%x%'` et `count(distinct)` sans index qui serve. Quand le
  volume viendra : une table des produits vus tenue à l'écriture, ou une recherche à partir de deux caractères.
- `noterLignes` avale aussi une panne PASSAGÈRE (délai, connexion) : le webhook rend 200, Shopify ne rejoue pas, les
  lignes de cette commande manquent pour toujours (un acheteur du produit Y compte alors dans « n'a pas acheté Y »). À
  penser avec le chemin de la confirmation : relancer l'erreur passagère (classes 08, 40001, 40P01, 53, 57P01) pour que
  Shopify rejoue, et garder avalées la table absente et une donnée refusée, qui échoueraient à chaque rejeu.
- Un brouillon rechargé affiche « Produit 8801 » ou « SKU X » dans ses puces tant que la recherche n'a pas rendu le
  produit : le nom n'est pas gardé avec le critère.
- Un rejeu ne retire jamais une ligne absente du nouveau corps (upsert seul) : sans effet pour `orders/paid`, à revoir
  si `orders/updated` est un jour lu.

## 🟡 Segments Shopify, lot 2b (carte « Joignabilité WhatsApp ») : la relecture (2026-11-23, le rouge corrigé)

- Le ménage tourne chaque heure sans index qui le serve : un index, ou une cadence quotidienne, quand le volume viendra.
- Retour arrière d'image après 0310 : un `shop/redact` traité par l'ancienne image laisse les lignes de la boutique
  (identifiants de commande, aucune donnée personnelle) jusqu'au ménage des 400 jours.
- Une précommande payée mais pas expédiée sous 60 jours perd sa ligne au ménage, puis renaît à l'expédition sans
  classement : elle sort de la carte.
- Les parts s'arrondissent chacune : leur somme peut afficher 99 ou 101 %.
- Un lien de campagne perdu (panne passagère de `noterEnvoi`) ne se rattrape pas : la commande tombe dans « pas de
  message livrable » (la sixième part du lot 3) même livrée. Le journal `shopify_joignabilite_en_echec` nomme désormais la campagne.

## 🟡 Segments Shopify, lot 2a (numéro utilisable, fiche supprimée au premier 131026) : la relecture (2026-11-23, aucun rouge)

- La marque `nee_de` est permanente : une fiche née d'un envoi Shopify, jamais écrite ni livrée, que le marchand a
  ensuite importée, étiquetée ou enrichie, part au premier 131026 d'une campagne sans repli, avec ses champs et ses
  étiquettes (la décision du 2026-11-23 l'autorise).
- La garde et la purge ne sont pas atomiques : un message entrant arrivé entre les deux partirait avec la fiche
  (improbable après un 131026). Relire la garde sous le verrou de `purgeMany`.
- 131026 couvre aussi « conditions non acceptées » et « application trop ancienne » : un vrai client qui n'a jamais rien
  reçu de livré perd sa fiche ; il la retrouve à sa commande suivante, et son STOP survit (`refus_effaces`).
- Une fiche synchronisée avec HubSpot n'y est pas nettoyée, et le marquage « injoignable » du balayage
  (`markUnreachableDone`) ne passe plus pour ces fiches.
- Un espace qui a allumé la relance automatique : son balayage (toutes les 15 minutes) peut relancer le message avant le
  job, donc un modèle de plus avant la suppression.

## 🟡 CI front : « Builder de scénario tient dans 390 px » rouge sur `main` (relevé le 2026-11-21)

- `web/e2e/mobile-debordement.spec.ts:137` échoue dans les deux topologies (50 à 66 px de débordement) depuis au moins
  2af74f04e, sur chaque commit depuis. Chaque run front rouge sur lui seul se lit à la main : le réparer, ou le
  quantifier sur la référence pour en trouver le commit d'origine.

## 🟡 Segments Shopify, lot 1 (volet Shopify, onglet Shopify de l'audience) : la relecture (2026-11-23, aucun rouge)

- Un brouillon `source: 'shopify'` repris quand l'API n'annonce plus de boutique : l'onglet reste actif, la liste
  s'affiche sans volet et sans un mot (le compte reste juste).
- La barre des sources (`audience-sources`, `inline-flex` sans retour à la ligne) peut porter cinq boutons : aucun
  contrôle de débordement ne tourne avec le bouton Shopify (13 pouces, mobile).
- Un critère de commande posé, volet replié à la main : rien sur le titre du volet ne dit qu'il filtre encore (un
  compteur sur le `summary`).
- `/contacts/segments` est lu deux fois sur l'étape Audience (`EtapeAudience` et `ContactFilterPanel`), et le bouton
  Shopify arrive après le premier rendu.
- `formatDate(..., 'fr')` en dur dans l'aide du bouton coupé : à passer par `t()` le jour où l'écran est traduit.

## Les incidents de santé : ce qui reste après l'activation (2026-11-23)

- Lire le motif du refus Telegram de l'incident 1 : la prochaine alerte le rendra dans l'historique de la tâche (502).
- Changer CODE 1 ou CODE 2 s'il s'agit du code de 64 caractères collé en clair dans une conversation (même commande,
  `docs/prive/incidents/poser-incidents.cjs`, plus le secret réseau de l'environnement « Incidents » si c'est CODE 1).

## 🟡 Les incidents de santé, lots 3 et 4 : la relecture (2026-11-21, aucun rouge)

- Un réveil de la tâche cloud qui échoue après une décision inscrite : Julien lit « approuvé » et rien ne s'exécute,
  sans rejeu possible. Idem si `INCIDENTS_DECLENCHEUR_*` est vide alors que le webhook Telegram est posé.
- Un rapport inscrit dont l'envoi Telegram échoue : `rapport_le` est posé, le rejeu rend 409, les boutons ne partent
  jamais. N'écrire `rapport_le` qu'après l'envoi, ou rattraper.
- `accuser` attend `answerCallbackQuery` puis `sendMessage` avant de rendre 200 à Telegram (jusqu'à 10 s).
- Un `\0` dans `rapport` ou `action` passe Zod et fait échouer l'UPDATE (500).
- `JSON.stringify(charge).slice(0, 65536)` peut couper le JSON si l'enveloppe et le texte échappé dépassent.
- « Plus tard » est définitif : l'incident ne peut plus être approuvé ensuite.

## 🟡 Les incidents de santé, lot 1 : la relecture (2026-11-21, un rouge corrigé avant le push)

- **Aucune rétention sur `incidents`** : jusqu'à 64 Ko par alerte, environ 2 Go par an au pire. Une purge à 180 jours
  quand le recueil aura servi.
- **`clore` peut rater un incident** : un retour au vert retenu par `DELAI_ENTRE_ALERTES_MS` laisse l'incident ouvert ;
  l'orange suivant en ouvre un second, et `clore` ne ferme que le plus récent.
- Le texte du lot 1 de `docs/superpowers/plans/2026-11-21-incidents-sante.md` dit « Cockpit » et « imports en cours » :
  l'instantané ne les lit pas encore (Cockpit n'est que dans l'API ; les imports se voient par leurs files).

## 🟡 Un scénario envoyé sans params reprend les champs du bloc : la relecture (2026-11-21, aucun rouge, cab229d6b)

- À déployer (API) puis l'essai réel : le palier J-10 d'ODALYS Checkin (`sw4mka`) part sans `params`, et
  `SEJOURS_MBA_PARAMS_10` peut quitter le `.env` du bot. Numéro dans `docs/prive/ESSAIS-REELS.md`.
- HubSpot (`src/hubspot-workflow/envoi.ts`, valeurs vides retirées en fin de liste) : un workflow dont toutes les
  propriétés sont vides envoie `params: []`, et un scénario à variables part désormais avec les champs de la fiche
  choisis dans le bloc au lieu d'un refus. Décider si une propriété HubSpot vide doit rester un refus visible.
- Fiche vide (contact créé par son numéro) : les champs du bloc ne se résolvent pas, le destinataire est écarté
  `missing_variable` et l'envoi rend 201 avec `recipientCount: 0`, clé consommée, là où le 422 libérait la clé.
- Les positions que le bloc ne couvre pas restent refusées, alors que la console les complète par les indices du
  template (`sourcesDuBloc`, `template_param_hints`, que l'API ne lit pas). Les lire aussi, ou le dire dans le 422.

## 🟡 Les champs de base dans les choix de variables : ce qui reste (2026-11-21)

- L'essai réel de Julien sur son espace : le bloc « Envoi de mail » en mode « Variable » propose « Email » en tête, et
  le bouton « Variable » d'un mail propose Prénom, Nom et Email ; un envoi à un contact dont la fiche porte un email.
  Numéro dans `docs/prive/ESSAIS-REELS.md`.
- `web/e2e/email-templates.spec.ts:40` instable : « Enregistrer » est resté désactivé une fois (job proxy de la CI front
  du commit 3ce7059e1), puis le test est passé à la relance et dans le job vercel. Le quantifier sur la référence avant
  d'en chercher la cause.

## 🟡 Le scénario déplié sous les automations et « Modifier » sur le canevas : la relecture (2026-11-20, aucun rouge)

- L'état des lignes Shopify reste celui de l'ouverture pendant l'édition du scénario déplié (« à compléter » après le
  choix du message) : `recharger` ne part qu'à « Fermer ». Relire après chaque enregistrement réussi.
- « Modifier » n'apparaît que sur un message DÉPLIÉ : un template court (sans « Voir tout ») n'en a pas, sauf avec
  « Messages en entier ». L'afficher dès que le texte est entier.
- Le bloc cherche son template par nom seul (`WorkflowNode.tsx`, `live`), le panneau par nom ET langue : deux langues
  d'un même nom aux droits différents feraient diverger les deux boutons.
- `useTestDeScenario().occupe` n'est branché nulle part : un double clic sur « Tester le scénario » lance deux demandes
  (bénin, le jeton est stable).
- `ScenarioOuvert` relit ses cinq listes (réglages, boîtes mail, agents, membres, appels API) à chaque ouverture.
- Fermer puis rouvrir aussitôt le même scénario peut relire l'état d'avant l'enregistrement de fermeture (course déjà
  présente avec « ← Retour »).

## 🟡 Make, n8n, Zapier : ce qui reste (2026-11-20)

- L'essai réel de Julien sur la SANDBOX, dans les deux sens : Make poste sur un webhook entrant (le contact apparaît,
  ses champs attachés), et un scénario pousse vers Make par le bloc Appel API (la donnée arrive dans Make). Numéro dans
  `docs/prive/ESSAIS-REELS.md`.
- La page `/integrations/` de la vitrine ne parle pas encore de Make, n8n ni Zapier (nouveauté vitrine : la demander).

## 🟡 Les clics de lien du funnel de campagne : la même règle que les tableaux (2026-11-20)

- `clicsParCampagne` (`src/stats/store.pg.ts`) compte encore, après le premier envoi, les clics SANS contact d'un
  lien à jeton (antivirus qui scanne l'adresse). `countClicks` ne garde plus que les clics attribués sur ces liens
  depuis 0e6c640a9 : aligner le funnel (Analytics > Quantitatif) sur la même condition
  (`contact_id is not null or not avec_jeton`).

## 🟡 Les envois du Crédit WhatsApp : la rétention du détail (2026-11-20)

- `credit_whatsapp_provisions` garde une ligne par message, sans aucune purge. Toutes ses lectures sont bornées dans le
  temps par l'index `(tenant_id, cree_le desc)` et le solde est une colonne, donc le volume ne ralentit rien ; seule la
  place grossit (environ 350 Mo par million de messages, index compris). Quand ce sera utile : résumer par jour et par
  catégorie les envois de plus de N mois dans une table d'agrégats, puis supprimer leur détail. N et la durée à garder
  pour la comptabilité et les contestations sont à décider par Julien. Mesurer d'abord la taille réelle
  (`pg_total_relation_size`) depuis la machine des workers.
- Relecture du lot (aucun rouge) : l'agrégat par jour parcourt chaque envoi de l'espace sur deux mois, à mesurer sur la
  plus grosse Entreprise avant d'en faire une table d'agrégats ; l'export enchaîne ses pages sans nombre maximal (garde-fou
  si `suivant` ne devenait jamais `null`) ; le test d'intégration ne couvre pas la borne du 1er du mois précédent de
  `envoisParJour` (un envoi la veille, un le jour même).

## 🟡 La sortie « En cas d'échec » du bloc template : ce qui reste (2026-11-20, aucun rouge)

Plan : `docs/superpowers/plans/2026-11-20-sortie-echec-template.md` (§ jaunes). Essai réel SANDBOX à faire.

- Un accusé traité AVANT que le parcours n'écrive son attente (quelques centaines de ms après l'envoi) est perdu :
  `failed` ne prend pas la branche, `delivered` laisse le parcours attendre. Rejouer l'accusé quand une mesure `sent`
  existe sans parcours qui attend, depuis moins de quelques secondes.
- La cession aux relances de campagne part avant l'avance : un bail perdu laisse le destinataire sans relance ni branche
  (le fil d'un opérateur est désormais écarté avant).
- Sortie débranchée entre l'envoi et l'accusé : le parcours qui attendait « livré » n'avance plus.
- `findWaitingSurBloc` ne vérifie pas que le parcours trouvé est celui du wamid (relance du même scénario, très rare).
- `cederAuScenario` exige `retry_count = 0` : un destinataire déjà relancé une fois n'est pas cédé.
- `envoiDuMessage` lit par identifiant Meta seul ; vérifier que le numéro du statut appartient à l'espace trouvé.
- Tests : SQL de `cederAuScenario` et `envoiDuMessage` en intégration, câblage sur les deux files du worker.
- Relecture du lot 2 : les analyses de fenêtre du serveur (`explorerLesAttentes`) et de la campagne
  (`campaign-eligibility.ts`) ne suivent pas la branche d'échec : un message libre branché après elle, fenêtre close,
  n'est pas signalé (avertir en moins, aucun effet sur les envois).

## 🟡 La relance de panier avec agent IA : la relecture des lots 2 et 3 (2026-11-20, aucun rouge)

- `poserLAgent` (`src/shopify/lignes-gestion.ts`) publie AVANT de relire la version programmée : « Changer d'agent »
  pendant qu'un nouveau template attend Meta annule sa mise en ligne. Lire la programmation avant `publish`.
- Changer d'agent ne refait pas les arêtes `sortie:<code>` du bloc (anciennes règles gardées, celles du nouvel agent
  sans arête, donc à l'équipe) : les recalculer comme le builder.
- Un allumage dont le message standard n'a pas pu être créé (`non_cree`, `echec`) allume quand même la ligne avec agent
  et éteint la relance normale : plus aucun panier relancé, et l'écran ne dit que `bouton_absent`. Refuser l'allumage
  dans ce cas, ou ne pas éteindre l'autre.
- `set_shopify_message` avec `checkout_abandoned_agent` ET un `template` : le premier bloc s'écrit avant le contrôle de
  l'agent, et le template du marchand n'est relié à aucun bloc Agent IA. Valider l'agent avant, et appliquer `avecLAgent`.
- En Free (sans la fonction `scenarios`), aucun pont : le bouton part mais ne mène jamais à l'agent. Refuser la ligne
  avec agent en Free, ou le dire.
- Une commande passée pendant l'échange avec l'agent arrête le parcours : l'agent se tait (décision produit à prendre).
- `ReglageShopify.tsx` (carte Intégrations) ne lit que `checkout_abandoned` : les chiffres des paniers disparaissent quand
  seule la relance avec agent est allumée. Lire `LIGNES_DU_PANIER`.
- L'arrêt des parcours de l'autre relance lit `autreAllumee` hors de la transaction : `allumerLigne` devrait dire si elle
  a éteint l'autre ligne.
- `agent_id` ignoré en silence avec `active: false`.
- La fiche d'aide n'a pas encore de capture de la ligne avec agent et de son choix d'agent (`npm run aide:captures`).

## 🟡 L'assistant de construction ouvert au Pro : ce qui reste (2026-11-20)

- Refaire la capture de la grille de « Choisir mon offre » (`npm run aide:captures`) : elle montre encore l'assistant
  dans la colonne Business (les données de démonstration, `web/e2e/captures/offre-demo.ts`, sont à jour).
- Essai réel sur un espace Pro : l'écran de l'agent IA s'ouvre sur le fil de l'assistant, plus sur « Inclus dans
  l'offre Business » ; l'écran du MBA et sa route d'assistant restent fermés.

## 🟡 Le dépliage des messages du canevas : la relecture (2026-11-20, aucun rouge)

- **Les variables d'un template qui suivent ses indices restent `{{n}}` sur le canevas** : le bloc ne porte que les
  positions qu'il a changées (`data.variables`), et le résumé des templates (`TemplatesCtx`) n'a pas leurs indices. Les
  lire demanderait une requête par template du canevas, ou les indices dans la liste des templates.
- **Un texte fixe se lit « Texte fixe »** (`labelForSource`) et non par sa valeur.
- La mesure « coupé ou pas » ne se refait pas quand la largeur change ou qu'une police arrive en retard (bloc de largeur
  fixe : risque faible) ; l'e2e ne vérifie pas que « Voir tout » laisse le bloc non sélectionné.

## 🟡 Le bouton « Reprendre mon panier » : la relecture (2026-11-20, aucun rouge)

- La redirection suit tout hôte https du lien de reprise : défense en profondeur possible (chemin `/checkouts/`), la
  seule source restant le webhook signé de la boutique de l'espace.
- Un client qui saisit le numéro d'un autre au paiement fait mener l'ancien bouton de la victime à SON panier (le
  message partait déjà à ce numéro) ; un jeton transmis donne les paniers ouverts du destinataire pendant leur semaine.
- `{panier_shopify}` est admise par `refusChampsUrl` dans tout espace et toute porte (sans danger : retirée hors
  Shopify) ; un champ déclaré `panier_shopify` changerait de sens.
- Tests absents : les boutons posés sur le bloc par `proposerMessageStandard` (le faux de création rend `boutons: []`),
  la boutique absente (issue `echec`), la chaîne de création réelle (`lireCreationDeModele` puis `preparerLiens`) et
  l'intégration SQL de `lienDuPanier`.
- La console : l'aperçu de l'adresse (`exempleUrl`) affiche `https://<boutique>/A1234` pour cette clé.

## 🟡 L'attestation du consentement Shopify (2026-11-20)

- **Relecture indépendante (aucun rouge)** :
  - deux onglets : décocher pendant qu'un allumage crée son message standard chez Meta (plusieurs secondes) peut laisser
    la ligne allumée sous une attestation retirée ; relire l'attestation juste avant `allumerLigne`, ou la mettre dans
    l'`update` ;
  - aucun test d'intégration n'exécute le vrai SQL de `attester` et `attestation` (sous-requête e-mail scopée, `par` nul,
    ordre `le desc, id desc`) ;
  - une boutique coupée ne peut pas être décochée (409, bandeau masqué) ;
  - l'historique n'est en ajout seul que dans le code (ni trigger ni `revoke update, delete`) ;
  - chaque `customers_consent_attested: true` de Claude Code ajoute une ligne, même déjà attestée ; et ce chemin n'écrit
    pas `shopify.attestation` au journal d'audit, seulement une trace ;
  - l'e-mail survit à la suppression du compte (voulu, sans clé étrangère) : à écrire dans la doc RGPD ;
  - la console publiée avant l'API : une case cochée au branchement dans cette fenêtre n'est pas enregistrée (404
    ignoré) ; à recocher après le déploiement ;
  - le bandeau dit « Cochez-la pour allumer vos automations » alors que celles allumées avant la case tournent déjà.
- **Claude Code ne peut pas retirer l'attestation** (aucun outil ne décoche) : en Free, sans console, elle est
  irréversible sauf à éteindre chaque automation ; et il enregistre toujours la phrase française, même cité en anglais.
- **La vitrine** (« Claude allume ceux que vous voulez ») ne dit pas la question d'attestation qui précède.

## 🟡 L'accueil d'un nouveau membre : ce qui reste après la relecture (2026-11-19, aucun rouge)

- `/me` fait deux lectures par chargement de page (`getById`, puis `accueilAFaire`), toutes deux par clé primaire :
  `getById` pourrait rendre `accueil_choisi_le` dans la même requête (`src/http/me.ts`, `src/user/store.pg.ts`).
- Les textes de la visite et de la fenêtre restent à relire par Julien à l'essai réel (plan
  `docs/superpowers/plans/2026-11-19-accueil-pro.md`, section Méthode de livraison).

## 🟡 Le code d'espace visible, après le lot (2026-11-19)

- **Après le déploiement de l'API** : Julien lance `scripts/remplir-codes-espaces.mts --compter` sur la machine des
  workers, monté dans l'image comme le dit son en-tête ; s'il reste des espaces sans code, la même commande sans
  `--compter` les remplit (idempotent, valeur identique à celle déjà affichée).
- **L'essai réel** (plan `docs/superpowers/plans/2026-11-19-code-espace-visible.md`) : copier le code depuis le menu du
  compte d'un vrai espace, le retrouver dans `/ops` en le tapant en majuscules, recevoir l'annonce Telegram d'un espace
  d'essai avec son nom et son code.
- Jaunes de la relecture : (1) le libellé allonge l'alerte avant la troncature à 4 000 caractères, une alerte déjà
  longue perd un peu plus de sa fin : tronquer avant de libeller ; (2) le plafond du libelleur (1 s) s'ajoute au délai
  d'envoi, 500 ms suffiraient ; (3) le nom d'espace, saisi par le client, entre tel quel dans l'alerte (sans risque :
  alerte interne, aucun `parse_mode`).
- Hors lot : le code dans le MCP et le plugin (`list_workspaces`, sélecteur d'espace) et dans Stripe, si le besoin se
  confirme.

## 🟡 « Copier le lien » d'une invitation, en production (2026-11-19)

- **L'essai réel** (plan `docs/superpowers/plans/2026-11-19-lien-invitation-copie.md`) : inviter une adresse de test,
  « Copier le lien », l'ouvrir en fenêtre privée et accepter ; puis une adresse qui a déjà un compte Google ailleurs :
  le mot de passe choisi est refusé, Google accepte.
- Jaune de la relecture : une image d'avant le lot, remise en retour arrière, accepterait un jeton `partage` sans la
  garde. Aucun lien tiré, aucun risque ; sinon, annuler les jetons `partage` vivants avant de revenir en arrière.
- Le risque accepté par Julien (une adresse sans autre compte : l'admin peut choisir son mot de passe, qui ouvrirait
  aussi un compte futur de la même adresse) se ferme en interdisant tout mot de passe choisi par un lien copié.

## 🟡 Numéro fourni, après les lots 3 à 5 (2026-11-17)

Les jaunes des trois relectures sont au plan `docs/superpowers/plans/2026-11-17-numero-fourni-application-et-essai.md`
(sections des lots 3, 4 et 5), pour le prochain lot de fonctionnalité. Les plus utiles :

- Deux boutons du même nom, « Ouvrir la fenêtre de Meta » (la fenêtre ordinaire et celle qui garde l'application) : la
  3e condition chez Meta, lue en `apporte`, désigne alors le mauvais. Désigner la voie plutôt que le libellé.
- Dans la carte du numéro mis dans l'application, le prix vient avant « Puis, une fois cette opération faite » : le
  placer après.
- Les demandes à coller en Pro disent encore « (inclus en formule Pro) » sous le prix de l'essai.
- Aucun e2e du prix en essai ni du numéro inclus (`simulerNumeroFourni` avec `essaiPro`, `inclusDansLePro`).
- Le film du guide « Garder mon application WhatsApp Business » montre probablement l'ancien libellé du bouton.
- Les essais réels des lots 1 à 3 et 5, dont le 2e compte dans l'application sur iPhone et sur Android.

## 🟡 Le rayon des scénarios : ce qui reste après le lot 2 du menu « Scénario » (2026-11-18)

Les jaunes de la relecture du lot 1 sont corrigés au lot 2 (agent de Meta et agent IA cloisonnés, politique « sans
objet », garde de la publicité, duplication au Builder, inventaire ligne par ligne). Restent, pour les plans des lots
suivants :

- **Lot 5 : l'écran Automation « Autres » modifie ou supprime par identifiant sans filtrer le rayon** (`getById`,
  `update`, `remove` du magasin des automations) : filtre par rayon ou routes séparées.
- **Lot 5 : la limite d'automations de l'offre compte tous les rayons** (`verifierPlaceAutomation`, `src/offres/offre.pg.ts`),
  à trancher (spec § 5.6) ; `/nodes` doit prendre le rayon du scénario édité.
- **Lot 6 : `resolveScenario` force `general`** (`src/ids/resolve.ts`) et l'action HubSpot passe par l'envoi public ;
  passer `workflow_hubspot.rayons` à `hubspot` ne suffira pas, la résolution devra recevoir le rayon.
- L'inventaire (`tests/inventaire-rayon-scenarios.test.ts`) ne reconnaît pas encore une lecture par une dépendance nommée
  autrement (`deps.workflow(`) : les câblages actuels lisent tous par `workflowStore.getById`, qu'il voit.
- Le verrou du webhook entrant filtre le rayon dans sa requête de verrou (`src/webhook-entrant/store.pg.ts`) : sans
  effet, gardé parce que l'inventaire exige la comparaison dans la requête.

Relevés par la relecture de la livraison 2a (les points 1, 2, 4, 5, 8 et 9 partent avec 2b-1, voir le plan du lot 2) :

- **À trancher par Julien : le réveil d'une Attente d'un parcours de masse émet-il ?** La retenue de 2a est bornée à
  l'échéance « Pas de réponse » (décision 24). Le réveil d'une Attente d'un parcours né d'une campagne, d'un workflow
  HubSpot ou d'un envoi à un bloc émet toujours un « tag ajouté » par destinataire : c'est le montage « Attente puis
  étiquette » qui nourrit une automation, mais aussi un chemin de masse qui émet (invariant 8).
- `last_message_id` ne veut pas dire « le contact a répondu » : `advance` l'écrit aussi sur un accusé RCS (`sent`,
  `unreachable`, `src/rcs/rapport-livraison.ts`) et sur une sortie d'agent. Une campagne qui ouvre en RCS suivie d'un
  template à délai lèverait la retenue pour chaque destinataire livré. Correctif : une colonne `a_repondu` que seul un
  vrai message du contact pose.
- Au réveil fenêtre fermée d'un parcours de masse sans réponse, chaque destinataire passe à l'équipe (documenté dans
  `features.md`) ; « template, Pas de réponse, message rapide » rend le cas courant. `neEnMasse` permettrait de clore
  sans passer à l'équipe, comme pour le refus marketing.
- Un outil de l'agent de Meta ou d'un agent IA qui vise un template est refusé à chaque appel dès que ce template reçoit
  un délai (`blocSeul`) : la console devrait le dire au moment où l'on pose le délai.

Relevés par la relecture de la livraison 2b-1 (le rouge et les jaunes 1, 2, 4 et 6 sont corrigés avant le push) :

- **Trois analyses de fenêtre coexistent** : `explorerLesAttentes` (montage impossible, refus des sauts), son miroir de
  la console (`waitBeforeSessionMessage`) et l'analyse partagée des départs (`web/lib/partage/fenetre-scenario.ts`).
  Leurs sémantiques diffèrent (l'échéance d'une Question, toutes les sorties ou la première, états exacts ou dominance) :
  les fondre en une, la première gardant le refus des sauts après une longue attente.
- Tests à compléter : le clic tardif doit aussi affirmer la clôture et la transmission au répondeur ; l'intégration de
  `lanceursDuScenario` n'insère aucune campagne (ses deux branches « campagne » ne sont pas prouvées en base).
- Approximations de l'avertissement (il ne fait que prévenir) : une campagne est listée deux fois (`campaigns` et son
  étage 1), dédupliquée ; le bloc de départ d'une campagne lancée à un bloc est ignoré ; un mot-clé reçu en RCS compte
  comme fenêtre ouverte ; un template sans choix, en mode agent de Meta, compte comme une réponse qui rouvre la fenêtre.
- Mesure : un clic tardif compte comme réponse écrite du bloc courant, plutôt que comme le bouton de son bloc d'origine.

Relevés par la relecture de la livraison 2b-2 (le rouge, une flèche perdue en corrigeant le délai au clavier, et les
textes faux sont corrigés avant le push) :

- **Faux avertissements en RCS** : le départ d'une campagne est fermé quel que soit le canal de l'étage (`DEPART_DE_CAMPAGNE`,
  `departsDuScenario`) ; après un bloc RCS, un message rapide derrière une suggestion ou « Envoyé » est signalé alors
  qu'il suit le canal du parcours. Visible dans l'assistant de campagne RCS.
- **Chemins morts signalés** : l'analyse suit une arête `timeout` restée sur un bloc à délai 0, un template sans nom à
  délai, et une arête qui sort d'un bloc Inbox. Ne suivre `timeout` que si le délai est positif et que le bloc attend une
  réponse ; s'arrêter à `inbox` et `vers_mba`.
- **Parité** : une Attente qui porte l'ancien champ `value` (le moteur lit `delay ?? value`, la console `delay`) ; le cas
  manque à `tests/fenetre-parite.test.ts`.
- **Écran Automation** : l'avertissement du formulaire est celui de l'automation enregistrée (périmé si l'on change le
  déclencheur, le scénario ou le bloc de départ ; absent pour une automation neuve) ; la phrase vient du serveur en
  français, même console en anglais.
- **Textes de la console** : « 0 = on attend sans limite » est faux pour un template sans bouton en mode agent de Meta ;
  pour un départ ouvert, la phrase « raccourcissez l'attente » ne dit pas qu'il faut raccourcir le délai sur une sortie
  « Pas de réponse », ni ne traite une attente datée comme `attenteDite`.
- `SORTIE_PAS_DE_REPONSE` (`web/lib/workflow-sorties.ts`) recopie `SORTIE_TIMEOUT` (`web/lib/partage/sorties-agent.ts`) :
  n'en garder qu'une.
- Les bandeaux de fenêtre ne se regroupent pas (un par couple départ, bloc) ; deux lanceurs partant du même bloc : seul le
  premier est nommé.
- Accessibilité : le libellé « Si le contact ne répond pas » n'est relié à son champ ni par `htmlFor` ni par `aria-label` ;
  les bandeaux n'ont pas de `role="status"`.
- E2E : « un départ ouvert, ou une API qui ne rend pas les départs » ne joue que l'absence de départs.

## 🟡 Les templates écrits depuis un bloc : ce qui reste après la relecture de 3a (2026-11-18, aucun rouge)

Les jaunes 1 à 4, 7, 10 et 12 à 14 de cette relecture sont corrigés avec la console (3b). Restent :

- **Un statut reçu AVANT l'insertion de la ligne** (approbation immédiate) la laisse en validation jusqu'au filet (dix à
  vingt minutes). Le template supprimé chez Meta, lui, se tranche refusé depuis le lot 5b (`RAISON_MODELE_INCONNU`).
- **Une programmation qui attend une campagne n'expire jamais** : une campagne en pause compte comme active, et la mise en
  ligne peut partir des jours plus tard. La console le dit ; une expiration serait plus sûre.
- **E-mails** : la raison est en français dans l'e-mail anglais ; une raison `NONE` venue du webhook s'imprime telle quelle
  (le filet la ramène à null) ; un échec d'e-mail est avalé sans ligne de journal.
- `lienScenario` est écrit deux fois (`src/index.ts`, `src/worker.ts`) : un helper éviterait la dérive.
- `GET /workflows/:id/modeles`, sondé toutes les 15 s quand un template attend : `getById` relit les deux graphes, puis
  `publicationProgrammee` un troisième.

## 🟡 Le fil rendu à l'agent de Meta pendant un parcours : ce qui reste (2026-11-19)

La règle « un parcours tient le fil » est unique depuis le 2026-11-19 (`src/inbox/parcours-tient-le-fil.ts`, tenue par
`tests/parcours-tient-le-fil-inventaire.test.ts`) : la fenêtre du démarrage, la garde rejouée à l'écriture du balayage,
les cas de la relecture de `71981d5f6` et les commentaires inexacts sont traités. Reste :

- **L'avance d'un parcours resté plus de 24 h sans écrire** : il n'écrit qu'à la fin d'`advance`, et le balayage peut
  rendre le fil pendant qu'elle travaille. La réservation ne peut PAS dater l'activité : elle précède la garde du gel, et
  un parcours gelé (ou qui attend sur un autre canal) se remettait à tenir le fil à chaque message (relecture de 5a,
  `tests/integration/reservation-avance-gel.integration.test.ts`). Dater seulement quand l'avance continue, après la
  garde du gel et celle du canal.
- **Défaut à part : la campagne de templates SANS parcours, en mode agent de Meta.** La conversation (`app_workflow`, date
  nulle, `last_message_at` = le template) est rendue à l'agent dans les 5 min, fenêtre réellement fermée. Le filet « le
  balayage appelle Meta avant d'écrire » n'existe plus (`confier` prend un `release` refusé pour un succès). La réponse du
  contact arrive alors en `standby` : une campagne « devenir Inbox » voit l'agent recevoir le message ; un étage qui
  désigne un agent IA (0263) n'est jamais lu (la remise saute les `standby`), l'agent de Meta répond à la place. Le
  correctif durable lirait la fenêtre sur le dernier ENTRANT (`getWindowOpenByWaIds` sait le calculer), que
  `conversations` ne porte pas : un chantier.
- **La réponse « à côté » transmise à l'agent de Meta n'a pas de filet** (mesuré le 2026-11-18 sur MUTAC) : quand un texte
  n'est pas prévu par le scénario, `transmettreHorsParcours` (`src/workflow/wiring.ts`) envoie un `agent_event` que Meta
  fait échouer après des messages en texte libre du scénario (`internal_server_error`), sans la lecture de son issue ni le
  filet vers l'équipe que `message_sans_suite` a (`src/mba/issue-evenement.ts`). Le client reste sans réponse jusqu'à ce
  qu'il réécrive. Brancher `programmerLecture` sur ce chemin.
- **Bord** : une réponse sur le mauvais canal (parcours RCS, réponse WhatsApp) reste sans réponse, comme avant ; le fil
  reste désormais au scénario jusqu'à 24 h après sa dernière écriture.

## 🟡 Les lots 6 (HubSpot) et 7 (le menu) du menu « Scénario » : ce qui reste (2026-11-20)

- **Lot 6e** : la décision 2 pour la famille « lancés par un workflow » (l'action refuse encore quand un conseiller tient le
  fil) demande l'envoi par le pont, devis PDF compris.
- **La console ne dit pas** `automationsCoupees` / `workflowsCoupes` (rendus par `GET /hubspot/lignes`) : une ligne
  allumée peut sembler active alors que l'interrupteur de Tools > Intégrations est éteint.
- **L'allumage d'une ligne d'étape ou de rendez-vous ne vérifie pas la catégorie** : un premier template Marketing ressort
  en `modele_refuse` à l'envoi.
- **Changer l'étape ou le délai d'une ligne** impose de la supprimer et la recréer (le `PUT` ne prend que `{ actif }`).
- **La fenêtre de l'origine** est le jour UTC, pas 24 h glissantes ; une ligne supprimée puis recréée fait renaître le même
  deal le même jour (à dire dans la doc).
- **Lot 7** : le menu garde « pas de boutique » ou « pas de portail » jusqu'au rechargement après un branchement
  (`BOUTIQUE_PAR_ESPACE`, `PORTAIL_PAR_ESPACE` dans `AppShell.tsx`) ; `/automations` ne dit pas où sont parties les
  automations Shopify ; `GET /settings` réveille le connecteur HubSpot à chaque page tant qu'il dort ; la capture
  `payer-ses-messages-sans-carte-chez-meta` étape 2 ne correspond plus au texte de sa fiche (écran changé avant le lot).
- **Les films d'aide** (`site/films/aide-*.mp4`) montrent l'ancienne barre.
- **Relecture de 6b (aucun rouge)** :
  - les `raise notice` d'une migration ne s'affichent nulle part (`db/migrate.ts` n'écoute pas l'événement `notice` de
    `pg`) : 0304 se vérifie par sa sonde avant, et sa relecture en base après ;
  - 0304 ne regarde ni les outils d'agent (`agent_tools.binding`), ni les campagnes `draft`, ni les appels par code
    (`/v1/sends`, MCP) : la sonde les montre pour les candidats ;
  - `desModelesDAutomation` juge le rayon ACTUEL du scénario : un template écrit depuis un bloc d'un scénario déplacé,
    quand il était au Builder, deviendrait ménageable (décision 14) ;
  - supprimer la ligne « lancés par un workflow » d'un scénario déplacé le rend orphelin (ni Builder, ni HubSpot) : le
    `POST` crée toujours un scénario neuf ;
  - la création d'une ligne n'est pas transactionnelle (scénario orphelin sur panne), et le doublon d'étape se juge sans
    verrou (deux clics simultanés, deux lignes) ;
  - le `message` de la décision 39 n'arrive pas dans l'historique HubSpot (le connecteur ne garde que `issue`), et il dit
    « pas lancé par un workflow » pour une ligne simplement éteinte ;
  - l'origine prend le jour UTC de la RÉCEPTION : un rejeu qui passe minuit UTC change la clé d'idempotence ;
  - une campagne de console nommée « HubSpot · workflow … » sur un scénario du Builder échoue désormais pour chaque
    destinataire.

## 🟡 Le lot 5 du menu « Scénario » (Shopify) : ce qui reste après 5c (2026-11-19)

5c a réglé, de la relecture de 5b : le premier bloc gardé par `set_shopify_message`, l'état qui survit à une panne de Meta,
le ménage qui épargne le Builder général, la décision 35, l'entrée réelle (rouverte, redélivrance) du message confié, les
tests X1 et `rouverte`, et les e-mails et méthodes de l'ancien assistant. Restent :

La relecture indépendante de 5c (2026-11-19, AUCUN ROUGE, déployé tel quel) laisse ces jaunes (la touche Retour arrière
sur le premier bloc et « Modifier ce template » en 400 sont réglés, le 2026-11-20) :

- **Un parcours ordinaire qui dort perd son silence quand un parcours d'événement dort aussi** : la marque
  `horsDuParcoursDEvenement` lève toute la garde « un parcours tient le fil » (`src/inbox/fil.ts`) ; en mode agent IA, le
  lancement `repondeur` clôt alors l'ordinaire. Rare. Sous la marque, lire `parcoursOrdinaireTientLeFil`.
- **`etatChezMeta: null` mêle « Meta illisible » et « template introuvable chez Meta »** (`src/shopify/lignes-gestion.ts`) :
  la console dit « l'état n'a pas pu être lu » pour une automation dont le template a été supprimé. Un drapeau `metaLu`.
- **`pendantUneAttente` ne distingue pas une avance synthétique** : la sortie d'un bloc agent (`sortie:<code>`, message
  `agent:…`) qui court contre la fin du parcours de l'agent pendant qu'un parcours d'événement dort atteindrait la remise.
  Rare. Ne rien faire pour un `boutonRecu` en `sortie:`.
- **`set_shopify_message` pose `templateCards: []`** même pour un carrousel, quand le builder pose
  `carouselOutputs(tpl)` : les sorties des cartes ne sont pas dessinées, et le commentaire « comme au choix dans le
  constructeur » est faux pour un carrousel.

- **Les captures du mode opératoire Shopify (2026-11-20)** : la capture de la carte dans la fiche « Brancher ma boutique
  Shopify » montre encore « Apps > Create app » (la refaire par `npm run aide:captures`) ; les captures de la publication
  et de l'installation (`web/public/aide/shopify/fr/4` à `6`) n'existent qu'en français, l'anglais n'en montre aucune.

La relecture indépendante des messages standard Shopify (2026-11-20, aucun rouge) laisse ces jaunes :

- **Deux propositions simultanées pour le même événement** (branchement et allumage, double clic) passent toutes deux le
  contrôle « déjà là » : deux templates chez Meta, le second programmé, le premier orphelin. Un verrou consultatif par
  (espace, événement) autour de `proposerMessageStandard`.
- **La proposition remplace une programmation du marchand dont le premier bloc est vide** (`programmer`), ou l'annule
  quand Meta approuve d'emblée (`publish`) : sa suite reste au brouillon, sans mise en ligne automatique.
- **Le template standard reste orphelin** quand `set_shopify_message` en pose un autre pendant la validation : le ménage
  ne compare que les versions publiées.
- **L'e-mail « en ligne »** : il revient si le marchand clique « Publier » (programmation à son nom) pour une ligne
  éteinte ; il manque quand la proposition est faite à l'allumage (ligne allumée, programmation sans auteur). Un texte
  « message approuvé, à allumer » plutôt que le silence (spec § 5).
- **Un template standard refusé par Meta** laisse son nom au brouillon : une nouvelle proposition rend « déjà là », et la
  console dit « éteinte » sans dire le refus (une ligne éteinte au template REJECTED ou en pause non plus).
- **Allumer rejoue la proposition** : quand Meta refuse la création, chaque allumage rappelle Meta, hors du plafond des
  opérations coûteuses (route PUT en `opts`).
- **La catégorie d'un template standard n'est pas revérifiée** à la mise en ligne programmée (un reclassement UTILITY vers
  MARKETING par Meta passerait).
- **L'aperçu** lit la liste de Meta en cache une minute (vide juste après la création) et dit « en validation » dès
  qu'une version est programmée, même si son premier template est déjà approuvé.
- **`tests/plugin.test.ts` ne connaît pas les clés que rend `get_shopify_state`** (`message_under_review`...) : la skill
  les évite ; dériver les clés de `versAutomation`.

Et ce que 5c reporte (le texte proposé du premier bloc est réglé autrement le 2026-11-20 : le message standard est créé
et soumis au branchement, `proposerMessageStandard`) :

- **Le lien de test d'un scénario Shopify n'a pas de données d'exemple** : le premier bloc lit ses variables dans
  l'événement, absent d'un lancement `lien_de_test`, donc l'envoi échoue sur une donnée manquante. Démarrer ce lancement
  avec un événement d'exemple (`EXEMPLES_DONNEES` de l'événement de la ligne) quand le scénario est au rayon `shopify`.
- **Une voie qui coexiste mais ne peut pas partir** (crédit épuisé, plafond, scénario répondeur déjà parti) : le message
  confié pendant une Attente ou par un clic hors parcours (décisions 34 et 35) se heurte à `saufParcours` et reste sans
  réponse jusqu'au réveil du parcours. `remettreLeClicHorsParcours` ne sait pas si la voie est partie.
- **Un « Aller à » d'un autre scénario vers un premier bloc** n'est refusé qu'à la publication : son brouillon
  s'enregistre. (Dans le MÊME scénario, le builder ne le propose plus.)
- **L'enregistrement d'un graphe lit le scénario avant d'écrire** (le verrou du premier bloc) : une lecture de plus par
  sauvegarde automatique, tous rayons.
- **Double envoi rare** né de l'extension de `clorePremierNonLivre` : un premier template sans choix échoue en 131049, le
  second (utility) est livré, la relance automatique du lendemain fait renaître le parcours et le second repart. Course
  voisine : un panier relancé juste avant la commande peut voir son parcours naître après l'arrêt (la naissance ne relit
  pas `panierOuvert`) et tenir la place unique de « Commande payée ».
- **Petits écarts** : `noterRaison` sans `tenant_id` (identifiant interne) ; `assurerLigne` non atomique (un scénario
  orphelin possible) ; le filtre de longueur de `variablesDuDestinataire` est mort (`valeurDeVariable` coupe déjà à
  1 024) ; un bloc agent IA d'un scénario de ligne compte en `agent` ; un récupéré daté du bloc de suite peut faire plus de
  récupérés que de relances à la lisière d'une période ; `premier_message_absent` n'est pas décrit par
  `get_shopify_state`.

## 🟡 Le moteur des parcours d'événement : ce qui reste après la relecture de 5a (2026-11-19, aucun rouge)

Le lot 5b a réglé, avant d'allumer le pont, le clic qui n'est pas pour le parcours (décision 34), la raison d'un parcours
non né (`noterRaison`), les gardes de la naissance par le pont et le premier template sans choix. Reste :

- **Course voisine du premier message non livré** : un `failed` traité avant la mesure et la naissance ne clôt rien, le
  parcours garde la place 72 h au plus.
- **Tests qu'une mutation passe** : `handler.ts` qui ne transmet plus `parcours: parcoursSurEchec` (358 tests verts :
  tester `handleWebhookJob` avec un accusé `failed`) ; la sortie « gelée » d'un parcours ordinaire qui rendrait `void` ;
  la jointure de `etatPourParcours` sans `l.tenant_id = b.tenant_id` ; `clorePremierNonLivre` sans
  `r.tenant_id = m.tenant_id` (le test « un failed d'un autre espace ne touche rien » prévu au plan manque).
- **Le reste** : « (décision 20) » dans un texte qui arrive dans Campagnes (`executor.ts`) ; deux JSDoc orphelines
  (`cardComponents` dans `template-components.ts`, `REFUS_DEJA_NE` dans `lancements.ts`) et celle de
  `cloreAutresActifs` qui dit encore « qui naît ou se réveille » ; en DRY_RUN, chaque destinataire d'une campagne
  porteuse du pont reçoit « Parcours non né : pont non câblé. » ; la raison ne va plus dans `campaign_envois`, seulement
  sur le destinataire ; un clic sur un parcours devenu plus voulu, en mode agent de Meta, n'est probablement pas
  transmis à l'agent (`rendreLaMainAMba` l'a déjà confié) : à confirmer par un essai ; les sujets de webhook recopiés
  par `EVENEMENT_DU_SUJET` (`src/shopify/parcours-voulu.ts`) : un sujet inconnu se lit « voulu » sans rien dire.

## 🟡 Le pont du parcours d'événement : ce qui reste après la relecture de 4b (2026-11-18, aucun rouge)

Le reste a été traité par le lot 5a (2026-11-19).

- **Pour l'adaptateur du lot 5** : tirer `modele` et `boutons` du bloc par `actionOf` (sinon la naissance refuse, ou les
  index des boutons dérivent) ; `r.variables` porte TOUTES les variables de l'événement, pas seulement celles du
  premier template.

## 🟡 Le moteur des parcours d'événement : ce qui reste après la relecture de 4a (2026-11-18, aucun rouge)

Le lot 5a (2026-11-19) a traité les variables d'un parcours né terminé, l'événement non validé, l'ordre des gardes au
réveil, le verdict de l'avance, l'origine plutôt que le scénario, les textes et la colonne `devantUnEvenement` type par
type. Reste :

- **Un clic redélivré, deux parcours en attente** : la déduplication lit le parcours routé ; si l'événement a quitté le
  bloc cité, la redélivrance retombe sur l'ordinaire, qui la lit comme un texte (course rare).
- **Tests manquants** : le plafond à la réponse et au réveil ; `aUneEcheancePropre` pour un bloc agent ; l'événement porté
  par un saut au réveil ; les variables d'un bloc envoyé par l'outil d'un agent ; « plus voulu » lu avant la reprise au
  réveil (tenu aujourd'hui par l'ordre du code).
- **`cloreParScenarios` manquerait un parcours dont un saut a changé le scénario** : les arrêts du lot 5 passent par le
  préfixe d'origine ; ne pas s'en servir pour un parcours d'événement.
- **Écarts du parcours ordinaire, sans changement de comportement** : une lecture de plus par automation « Autres » qui
  se déclenche ; le bloc du message cité est lu avant la déduplication, et `findWaitingSurBloc` n'est pas protégé (sa
  panne fait échouer l'avance, la remise prend le message) ; un message gelé relit le détenteur (une course où personne
  ne le traite) ; une source `variable` posée à la main dans un scénario ordinaire est désormais refusée à l'envoi au
  lieu d'être ignorée (aucun écrivain n'en produit).

## 🟡 Les templates écrits depuis un bloc : ce qui reste après la relecture de 3b (2026-11-18, aucun rouge)

À prendre avec le prochain lot de fonctionnalité qui touche le Builder (5c a réglé « Modifier ce template » sur un template
que Templates refuse, et les choix de variables écrasés par le sondage ; la fiche de l'étape 7 part avec 5d) :

- **Parcourir la liste des templates efface des flèches sans retour** (« Choisir… » ou un template intermédiaire ; au
  clavier sous Windows, chaque template survolé) : la perte se voit (poignées rouges) mais ne s'annule pas. Calculer la
  correspondance depuis les boutons pris à l'ouverture du panneau, ou rendre les flèches au retour sur l'ancien template.
- **Après un 200, « Publier » disparaît alors qu'un brouillon reste** (enregistré pendant le jugement, que la publication du
  graphe jugé laisse désormais en brouillon) : rendre `brouillon` dans la réponse et s'en servir.
- **Un carousel dont les cartes répètent le même texte de bouton** : la correspondance par texte retombe sur la position,
  donc retirer une carte du milieu décale la branche suivante (comme avant 3b). Inclure l'indice de carte pour les
  poignées `card:`, ou nuancer « jamais une branche décalée » (`documentation.md`, `features.md`, la fiche).
- **La suppression d'un scénario efface ses lignes de `modeles_de_bloc` (cascade)**, alors que l'état se lit désormais par
  le nom : la copie d'un scénario supprimé publie sans programmation un template encore en validation, que la garde
  refuse ensuite à chaque envoi jusqu'à l'approbation.
- **Textes** : le panneau dit « se modifie dans Contenu > Templates » (cet écran crée un carousel ou un en-tête média, il
  ne les modifie pas) ; « `etat` n'avance qu'une fois » (`src/workflow/modeles-de-bloc.ts`, `documentation.md`) est faux
  depuis la réhabilitation ; « sans aucune lecture de plus » est resté dans `src/http/workflows.ts` ; « une rafale n'en
  coûte qu'une » (`src/workflow/wiring.ts`) n'est vrai qu'en série, la lecture unique en vol n'étant pas faite ;
  `features.md` dit « Envoyer un template » pour « Envoi template » ; le « il » du bandeau du formulaire renvoie au
  scénario au lieu du template.
- **Plan non tenu** : les deux boutons restent visibles sans compte WhatsApp Business (le refus arrive après le
  formulaire) ; aucune ligne vers le bloc dans `faire-approuver-un-modele` (français et anglais) ; la capture 7 montre les
  boutons, pas la fenêtre ni l'état en validation ; aucun e2e du refus `campagne_active` ni du passage à « approuvé » par
  le sondage.
- **Mineurs** : `rechargerTemplates()` est appelé dans l'updater de `setModelesDeBloc` ; la lecture des `variables` du bloc
  est recopiée au lieu d'importer `lireSourcesDuBloc` ; `nonEmpty` est recopié dans `src/templates/corps.ts` ;
  `vi.useRealTimers()` est hors d'un `finally` ; si l'enregistrement qui suit la création échoue, le sondage ne démarre
  pas ; l'aperçu d'un bloc cherche son template par le nom seul, et la liste complète peut y faire prendre un homonyme non
  approuvé d'une autre langue ; jusqu'à 30 s de refus « en validation » juste après une approbation (borne de la
  relecture fraîche).

## 🟡 Restes de la page « Avec votre IA » (lot 2, 2026-11-18)

Relevés par la relecture du lot (`site/site.js`, bloc « Avec votre IA », et `site/site.css`, règles `.ia-*`) :

- En pause, la séance est affichée finie mais la boîte reste en `overflow:hidden` : on ne remonte pas les volets Build 1
  et 2 (350 px pour 250). Ouvrir le défilement en pause (`.ia-colonne.pause .ia-demo{overflow-y:auto}`).
- Un clic sur le volet déjà ouvert ne vide pas la minuterie d'avance (au téléphone, la colonne avance encore une fois) ;
  et pause et reprise se croisent entre souris et focus (deux drapeaux).
- Le nom qui tourne garde `.sort` : dès le deuxième tour, chaque nom entre par le haut.
- Accessibilité : un lecteur d'écran lit la mascotte ASCII et les « … +27 lines » (marquer ces lignes `aria-hidden`) ; le
  titre tourne sans bouton d'arrêt (WCAG 2.2.2) ; en mouvement réduit, on peut fermer le seul volet ouvert.
- Restent nommés « Développeurs » : `site/llms.txt` (« ## Développeurs », « en une session Claude Code »),
  `titreSite` de `scripts/vitrine/aide.ts` (titre des six guides), et l'image de partage `developpeurs.jpg`.
- Le volet 4 de Build annonce « Added 6 lines » et en montre 5 ; un commentaire de `site.css` (porte du code) parle
  encore de la séance.

## 🟡 Restes du menu en cascade de la vitrine (lot 1, 2026-11-18)

Relevés par la relecture du lot, aucun ne bloque le menu :

- Échap ou un clic ailleurs ferment le menu mais laissent sa cascade ouverte, et un survol en attente peut encore en
  ouvrir une menu fermé : au retour, l'ancien panneau est déjà déplié (`site/site.js`, premier bloc). Fermer les
  `details.menu-cascade` et annuler le minuteur à la fermeture d'un menu.
- Le focus seul n'ouvre pas le panneau (Tab puis Entrée), alors que la spec dit « au survol et au focus ».
- Deux tests coupent les menus par l'indentation du gabarit (`tests/vitrine-aide.test.ts`, `tests/vitrine-entete.test.ts`) :
  un gabarit reformaté les rougit sans rien casser.

## 🟡 Le numéro fourni qui revient au stock (relecture du 2026-11-18, aucun rouge)

Plan `docs/superpowers/plans/2026-11-18-numeros-fournis-retour-au-stock.md`. Restes de la relecture :

- **La libération compte des appels d'avant l'attribution** (`vuDeMeta`, `src/numero/liberation.pg.ts`) : un numéro
  revenu au stock avec des appels sans code (`code_introuvable`), redonné dans les 7 jours (la purge épargne alors ses
  appels), sera résilié chez DIDWW à la fin de l'abonnement de son nouvel espace, ou à sa suppression, au lieu de revenir
  au stock. Borner à `recu_le >= attribue_le` et à `APPEL_A_PU_LIVRER_SQL`, avec un test dans les deux sens.
- **Une course rare entre la reprise et le remplacement** : la reprise gagne le verrou, le remplacement ne trouve plus
  de numéro et l'attribution redonne le même, le plus ancien libre, avec un 200. Exclure le numéro qu'on vient de perdre,
  ou répondre 409.
- **Rien ne dit au client que son numéro n'est gardé que 24 h sans servir** : un client qui revient après, ou qui a noté
  l'ancien numéro, en voit un autre sans explication. Décision produit (une phrase sur la page et chez Claude ?).
- Les tests : « relue sous le verrou » est séquentiel (il prouve la relecture, pas l'ordre des verrous face à un appel
  concurrent) ; aucun cas « réserve vide, numéro marqué avec des appels » (gardé, marque intacte).

## 🟡 Les textes du constructeur que le code contredit (relevé des fiches par bloc, lot 2, 2026-11-17)

Le panneau Attente et l'aide de l'action « dernier message » sont corrigés dans le lot 2. Restent, tous de l'écran :

- Le bandeau « Ce montage ne partira pas. » (`WorkflowBuilder.tsx`, vers 700) est trop absolu : une réponse du contact
  pendant l'attente rouvre la fenêtre (`executor.ts`, le réveil lit le dernier entrant).
- Le refus « Aller à » (`aller-a.ts`, vers 117) dit « qui attend 24 h ou plus » et conseille de raccourcir l'attente, même
  pour une attente datée, comptée 24 h par convention ; le bandeau, lui, a été corrigé.
- Condition : « Aucune condition : le contact part toujours sur « X » » est faux pour une famille restée en « au moins
  une condition est vraie » après le retrait de ses clauses (`ConditionBuilder.tsx`, `some([])` vaut faux).
- L'avertissement du bloc racine (`WorkflowConfigPanel.tsx`, vers 538) attribue à « le premier message doit être un
  template » l'inéligibilité d'une racine Attente, dont la vraie cause est l'attente (`ouverture-scenario.ts`).
- Le résumé sur la toile d'une action « dernier message » affiche « Champ = … » (`WorkflowNode.tsx`, vers 62).
- Un commentaire faux : `campaign-eligibility.ts` (vers 193) dit que le serveur refuse « attente puis message », ce qu'il
  ne fait pas.

## 🟡 Restes des fiches par bloc, lot 3 (2026-11-17)

Relevés en écrivant les fiches depuis le code, aucun prouvé : à mesurer avant de corriger.

- **Agent IA désactivé** : le panneau dit que le bloc cesse alors de répondre (`WorkflowConfigPanel.tsx`, vers 1207),
  mais le tour d'agent lit la fiche par `byId` sans regarder son statut (`agent-store.pg.ts`, `run-turn.ts` vers 254).
- **Bloc RCS dégrisé sans l'offre Entreprise** : la palette le dégrise dès qu'une ligne `rcs_agents` existe
  (`settings.ts`, vers 100), alors que l'envoi exige une offre qui ouvre le RCS, l'Entreprise seule (`rcs/store.pg.ts`,
  vers 17) : sans elle, le bloc part aussitôt sur « Non joignable ».
- **Campagne avec l'agent de Meta en répondeur** : un second template dans la même étape recevrait peut-être les
  variables du premier (`firstTemplateParams`, `executor.ts`, vers 962).

## 🟡 Anti-rejeu de l'agent IA, fichiers de la console et consentement armé (relecture du 2026-11-17, aucun rouge)

- **Consentement ouvert sans le focus** (`useArme`, `web/lib/armement.ts`) : une page ouverte en arrière-plan, ou avec
  le focus dans la barre d'adresse, garde ses boutons grisés jusqu'au premier clic, qui donne le focus et se perd ; le
  bouton s'arme une demi-seconde plus tard. Rien ne le dit à l'écran : une ligne d'aide quand le bouton est désarmé.
  Le plus probable en usage réel (une connexion depuis Claude Desktop).
- **Plancher de 30 s par bloc** (`src/agent/gestes-envoi.ts`) : deux messages du contact à moins de 30 s qui appellent
  chacun le même bloc n'en reçoivent qu'un, comme chez l'agent de Meta.
- **Tour sans message entrant** : la clé de demande vaut alors `-` pendant 2 minutes ; à revoir le jour où un tour
  d'agent partira hors d'un message du contact.
- **Audio servi en `application/ogg`** : `typeDeBlobSur` le passe en octets bruts ; le lecteur le joue par détection,
  sauf sur certains navigateurs. WhatsApp envoie `audio/ogg` : aucun cas connu.

## 🟡 Le tunnel de Connecter WhatsApp en étapes (2026-11-17) : avec le prochain lot de la ligne de crédit

- **`QuiRegleMeta` garde une branche `lieu="accueil"` sans appelant** : l'Accueil ne monte plus la carte (« Continuer la
  mise en service » la remplace). Retirer la branche, son lien `carte-meta-choisir` vers `/connecter-whatsapp` et le
  type `'accueil'`, en vérifiant `web/e2e/qui-regle-meta.spec.ts`.
- **Le film de la fiche « Connecter mon numéro WhatsApp »** montre l'ancien parcours (quatre étapes, sans la formule) :
  le refaire dans l'atelier `~/engageme-motion/engageme-aide` depuis les nouvelles captures et leurs boîtes
  (`web/e2e/captures/connecter-mon-numero-whatsapp.capture.ts`).

## 🟡 Le repli des actions de campagne vers leurs anciennes adresses (2026-11-17) : à retirer avec le prochain lot de campagne

- `web/lib/api/campagnes.ts` (`avecRepli`, `routeInconnue`) : lancer, renvoyer et annuler la programmation vivent sous
  `/tenants/:tenantId/campaigns/:id/...`. La console retombait sur `/campaigns/:id/...` sur un 404 de route inconnue,
  le temps que l'API soit déployée ; une fois l'API en production, ce repli ne sert plus. Le retirer avec son test
  (`web/lib/api/campagnes.test.ts`, les deux cas de repli).

## 🟡 L'enveloppe mensuelle des assistants et de l'aide (relecture du 2026-11-17, rouge corrigé avant le push)

- Le récap de la veille (`POST /tenants/:tenantId/aide/recap`) rédige encore sur notre clé hors de l'enveloppe : il
  n'est borné que par son cache d'un jour par espace et par langue, et le débit par minute de l'aide.
- Une copie arrêtée entre la réservation et le solde (déploiement, mise à l'échelle) laisse 0,05 € compté jusqu'à la
  fin du mois, sans balayage qui le rende.
- Le solde posé dans les `catch` (`tour-entretien.ts`, `mba-assistant.ts`, `agent-setup.ts`, `aide.ts`) masque
  l'erreur d'origine s'il lève lui-même (base indisponible), et change le statut rendu (500 au lieu de 502 pour l'aide).
- Un onglet de la console ouvert avant le déploiement appelle les anciennes adresses des actions de campagne : 404
  jusqu'au rechargement de la page.

## 🟡 Le moyen de paiement de la carte du numéro (relecture du 2026-11-17, aucun rouge) : avec le prochain lot de la ligne

- **Crédit à zéro lu « active » en vert** (`MoyenDePaiement`, `web/app/accueil/page.tsx`) : un prépayé sous
  `SOLDE_REPRISE_CREDIT_MICRO_EUR` (1 €) garde le badge « Ligne de crédit active » en ton `ok` à côté de « 0,00 € »,
  alors que la garde refuse les envois. Passer le badge en `warn` (« Crédit épuisé ») sous ce seuil, hors illimité.
- **Entreprise arrêtée** : « Illimité » côtoie « Vos messages ne partent plus, quel que soit le crédit restant ». Taire
  le crédit quand la ligne est arrêtée.
- **Changement d'espace** : l'effet sur `tenantId` garde `moyen` et `credit` de l'espace précédent jusqu'à la nouvelle
  lecture ; les remettre à `null` en tête de l'effet.

## 🟡 La duplication de scénarios entre espaces (relecture du lot 3, 2026-11-17, aucun rouge)

À faire avec le prochain lot de fonctionnalité de la duplication.

- **Les carrousels** (`src/ops/duplication/meta.ts`, `src/meta/templates.ts`) : `carouselOf` ne pose `mediaFormat` que
  pour une vidéo, donc tout carrousel d'images est dit non recréable (« média ») ; un carrousel vidéo est proposé, mais
  `buildComponents` force `IMAGE` et Meta le refuse, après les Flows et templates précédents ; `aDesBoutonsNonRelus` ne
  lit pas les boutons des cartes. Les fixtures posent un `mediaFormat: 'IMAGE'` que la lecture ne produit jamais.
- **Ce que Meta refusera, proposé quand même** (`pourquoiNonRecreable`) : un template REJECTED, PAUSED ou DISABLED dans
  la source (statut non montré), un composant que la lecture ignore, une clé d'adresse définie nulle part.
  L'exécution s'arrête alors chez Meta, des Flows déjà publiés.
- **Le résultat d'une création** (`meta-execution.ts`, l'onglet) : un REJECTED rendu à la création compte comme un succès,
  affiché « en attente d'approbation » ; la catégorie que Meta a pu changer n'est pas montrée (la spec le demande : un
  UTILITY reclassé MARKETING change le consentement exigé à l'envoi).
- **Le message d'un arrêt chez Meta** (`src/http/ops-duplication.ts`) dit « Rien n'a été écrit dans l'espace » : faux, les
  champs créés avant Meta, les lignes locales des Flows, les liens tracés et indications des templates acceptés restent.
  L'onglet ignore les `champsCrees` d'un arrêt, et le 422 d'une écriture qui échoue après Meta les omet.
- **La reprise après un arrêt** : un Flow n'est jamais réutilisé (`nomLibre`), une reprise le recrée en « X (copie) »,
  publié donc insupprimable ; le template réutilisé ouvre alors la première copie, le bloc la seconde. Une coupure de
  Cloudflare à 100 s laisse le serveur finir pendant que l'onglet affiche une erreur, et un nouvel essai fait « (copie
  2) ». `PLAFOND_META` compte les objets, pas les médias (jusqu'à 20 s de téléchargement chacun).
- **Les places de téléchargement** (`meta-execution.ts`) sont partagées avec la console, l'API et Claude : toutes prises,
  la duplication s'arrête au milieu. Une courte attente l'éviterait.
- **Les Flows** : `marquerPublie` qui lève après une publication réussie laisse la ligne locale en DRAFT et la réponse
  dit `publie: false` ; un `FlowJsonInvalidError` laisse chez Meta un brouillon que `crees` ne liste pas ;
  `refusDeMeta` parle d'un « modèle » pour une erreur de Flow.
- **Un lien tracé sous un ancien hôte** (`mba.`, `engageme.`) n'est pas réhabilité par `listerModeles` : son template est
  dit non recréable, sans danger mais avec une raison trompeuse. Retrouver l'adresse d'origine par le code, dans les
  `tracked_links` de la source.
- **Trois jaunes du lot 2, pas faits** : la source se lit chez Meta même quand le graphe n'a aucun template ; une source
  sans WABA (`modelesDe` rend `null`) est dite « illisible », et « relancez l'aperçu » n'y changera rien ;
  `estImageDeLEspace` ne contrôle que la forme du chemin, pas nos hôtes.
- **L'onglet** : les champs des templates et des Flows ne sont pas affichés ; un Flow en brouillon qu'ouvre un template
  coché est annoncé « en brouillon » alors qu'il sera publié ; un Flow que seul le bouton d'un template ouvre a sa propre
  case, et coché seul il crée un Flow qu'aucun bloc n'utilise.
- **L'empreinte** porte `creditIaOuvert` : une destination prépayée qui passe par zéro entre l'aperçu et l'exécution
  donne un 409 inutile.
- **Les champs d'un Flow** : l'`upsert` des `champsAAssurer` réécrirait le libellé et le type d'une clé créée dans la
  destination entre la lecture et la création ; un `create` idempotent suffit.
- **Tests manquants** : un carrousel réel passé par `resumeDuModele` ; le 409 d'un template apparu dans la destination,
  sans appel à Meta ; `FormulaireDistantNonConfirme` listé dans `crees` ; l'échec de `marquerPublie` ; les places de
  téléchargement épuisées ; un REJECTED à la création ; un lien sous un ancien hôte ; le corps d'erreur qu'`appelOps`
  (`web/lib/api/compte.ts`) transmet, couvert par le seul e2e de l'onglet.

## 🟡 Les factures nommées (relecture du 2026-11-16, aucun rouge)

- Seule la PREMIÈRE ligne d'une facture est lue (prix et libellé) : un achat ponctuel à plusieurs lignes dont le prix
  reconnu n'est pas en tête retombe sur le libellé de Stripe.
- Un prix de recharge remplacé chez Stripe puis dans `STRIPE_PRIX_REFILL_*` ou `STRIPE_PRIX_WA_*` fait retomber les
  factures émises sur l'ancien prix sur le libellé de Stripe. Garder les anciens identifiants dans `prixAchats`, ou
  reconnaître la recharge par la métadonnée de la session (`invoice_creation[invoice_data][metadata]`).

## 🟡 L'onglet « Shopify » de la fiche contact (relecture du 2026-11-16, aucun rouge)

- Boutique sans devise lue (`shopify_boutiques.devise` nul) : le total dépensé somme toutes les devises (même règle que
  `clausePlageCommandes`) et s'affiche sans symbole. Dire « devise inconnue » ou ne pas afficher de total.
- « Commandes payées » compte aussi une commande connue par sa seule expédition (montant nul) : même règle que le filtre,
  mais le libellé trompe. Choisir entre le libellé et l'exclusion, aux DEUX endroits ensemble.
- Le rapporté joint `ventes_attribuees` par `commande_id` : une vente anonymisée n'y remonte pas, alors que le tableau de
  bord la compte. Le dire en commentaire de `achatsDuContact`.
- Tests d'intégration à ajouter : boutique sans devise, fiche effacée (`deleted_at`, `anonymized_at` rendent `null`),
  borne des 100 commandes.

## 🟡 Les retours de l'essai 263 sur la connexion du numéro (relecture du 2026-11-16, aucun rouge)

- `ParcoursNumero.tsx` : la première lecture par `api.etat()` affiche le code sans renseigner `dernierRecuLe` ; un clic
  sur « Ouvrir la fenêtre de Meta » dans les 3 premières secondes laisse revenir le code d'avant (une ligne :
  `dernierRecuLe.current = r.etat.code?.recuLe ?? null`). Et un code arrivé entre la dernière lecture et le clic passe
  pour récent (fenêtre de 3 s au plus).
- `ouvrir` vide l'encadré même quand la fenêtre ne s'ouvre pas (bouton pourtant désactivé dans ces cas).
- `connexion-numero.ts` : une annulation simple garde le bouton occupé une seconde de plus (`waitFor` de l'erreur) ;
  regarder `erreurRef` tout de suite avant d'attendre.
- `erreurs-meta.ts` : la cause de #2388386 est dite « déjà ses deux numéros » ; un portefeuille vérifié à sa limite
  recevrait la même erreur. Dire « a atteint sa limite de numéros (deux au départ) ». Et la sortie « Créez un
  portefeuille business » suppose l'écran du choix du compte, à vérifier en coexistence.

## 🟡 La connexion des publicités enregistrée à moitié (incident du 2026-11-16, journal technique)

- Quand la fenêtre de Meta n'accorde que les droits de la Page (cas mesuré sur le portefeuille qui possède l'app),
  `connecter` range le jeton AVANT de lire les comptes publicitaires : l'écran affiche « Missing Permissions », puis,
  rechargé, une connexion « to be chosen » sans compte ni Page. Lire les permissions du jeton juste après l'échange
  (`/me/permissions`), ne rien ranger s'il manque `ads_management` ou `ads_read`, et dire lesquels Meta n'a pas accordés.
- Un jeton fait main déposé par `/ops` sur la SANDBOX ne doit plus porter l'utilisateur système de nos jetons globaux :
  le correctif empêche désormais sa révocation, mais un utilisateur système DÉDIÉ aux essais publicitaires rendrait le
  geste sans risque par construction.

## 🟡 La page Deep HubSpot integration (2026-11-16)

- **`aide:charger` en production** (Julien) : la fiche « Intégrer WhatsApp à HubSpot » a été remise dans l'ordre
  (l'analyse et les listes en tête) ; la page publique est à jour, le bot d'aide de la console lit encore l'ancienne.
- **La page anglaise montre les captures HubSpot en français** (`site/img/hubspot-*.webp`, et les écrans du film) :
  les reprendre sur le portail mm-inbox-test avec l'interface HubSpot en anglais, puis un `-en` à côté de chaque image.

## 🟡 Le bloc « Extraire du JSON » : ce que la relecture laisse (plan `docs/superpowers/plans/2026-11-11-champ-json-lot-2.md`)

- **Deux lectures par destinataire dans une campagne** : la fiche relue (`evalContext`) et les types des champs
  (`typesDesChamps`) pour chaque bloc Extraire. Piste : mémoïser les types le temps d'un `apply` ou d'un run.
- **`features.md` (section Automatisations) n'énumère pas « extraction JSON »** parmi les blocs qui n'attendent rien :
  la section est citée par la fiche publique « Créer un scénario » (empreinte et vitrine), à reprendre avec l'accord de
  Julien.
- **Un retour arrière d'image retirerait en silence une règle de webhook entrant au chemin `[-1]`** (`coerceMapping`
  d'une image d'avant le 2026-11-11 la juge illisible) : le champ mappé ne se remplirait plus, sans erreur.
- **L'e2e du panneau ne couvre pas** un essai en échec (`ok: false`), une réponse qui n'est pas du JSON, ni la
  confirmation d'un appel qui écrit (méthode autre que GET).

## 🟡 La ligne de crédit prise depuis Claude (relecture du 2026-11-13, aucun rouge)

- La skill fait payer l'option (question 2) AVANT de savoir si le numéro garde l'application (question 4) : un client qui
  choisit ensuite `coexistence` a une option à 30 € HT par mois qui ne paie pas son numéro. Demander « gardez-vous
  l'application ? » avant `take_credit_line`, ou refuser la ligne sur ce chemin (`plugin/skills/mise-en-service/SKILL.md`).
- « Rappelez `take_credit_line` une fois payé » : appelé quelques secondes après le paiement, avant le webhook,
  `vivante()` rend `null` et un SECOND Checkout payable sort (le premier, terminé, n'est plus expiré ; l'index unique ne
  joue qu'au webhook, après le débit). Dire d'attendre puis de relire, et ne jamais redonner un lien juste après un
  paiement annoncé. Même risque dans la console, pas nouveau (`src/mcp/outils-offre.ts`).
- `deja_prise` ne dit pas qu'un nombre de numéros demandé différent n'a pas été appliqué (le changement passe par la
  console, `changerPlaces`).
- Le lien de connexion avant l'option payée n'est empêché que par le texte : `start_whatsapp_connection` ne lit pas
  l'option. Cohérent avec la décision du lot.
- L'essai réel du lot (Pro, option payée pour de vrai, numéro de chez nous par la fenêtre, ligne posée seule, recharge),
  à inscrire dans `docs/prive/ESSAIS-REELS.md`.

## 🟡 La page du numéro fourni (relecture du 2026-11-13)

- Les pages anglaises montrent les captures françaises (Claude, console, Meta) : le dire, ou des captures anglaises.
- `aide.numero_fourni` (adresses d'aide) et `numero_fourni` (le numéro, dans l'attente) : deux sens pour un nom.
- Le lien « Voir la vidéo » de la console s'affiche puis se masque quand la ligne de crédit se lit après coup ;
  « Je vous ai acheté un numéro » (dépannage) mène à la fenêtre de Meta même pour un numéro mis dans l'application.
- `NUMERO_FOURNI_TITRE` (`depannage-textes.ts`) recopie le titre de la fiche ; les deux films pèsent 15 Mo chacun.
- Le film montre le jeton (expiré) du lien de connexion et Claude disant le Crédit WhatsApp (ancien nom) « avec l'offre Pro »
  seulement : à refaire au prochain tournage.


## 🟡 Le Crédit WhatsApp ne se vend plus à un numéro connecté avec sa carte : ce qui reste (plan `docs/superpowers/plans/2026-11-13-credit-whatsapp-numero-avec-carte.md`)

- L'espace de l'essai 257 : sa reconnexion passerait par le Support (retirer notre compte de messagerie direct, puis la
  fenêtre ; non éprouvé, modèles et agent de Meta à refaire), si Julien le décide.
- Relecture du lot 1 (aucun rouge restant ; le numéro délié, rouge, corrigé avant le push ; la carte muette pour un numéro
  avec carte dont l'option est payée, reprise au lot 2 avec ce que dit Claude) :
  - le texte (2) ne paraît qu'à un espace qui a droit à la ligne (périmètre validé) : ni au Pro sans option, ni au
    Business en essai, à qui l'onglet conseille même « Pendant l'essai, vous connectez votre numéro avec votre carte »,
    ni à côté du bouton direct de l'Accueil (`accueil/page.tsx`). À trancher par Julien ;
  - `numeroAvecCarte` se déduit d'une absence (ni ligne, ni marque) : un numéro arrivé par la fenêtre lit le texte (1)
    après un retrait de sa ligne dans `/ops` non reposée, un « Ne pas poser », ou une pose et une marque toutes deux en
    panne (« Reprendre l'option » alors refusé à tort) ; rares, et tous passent par Julien ;
- Relecture du lot 2 (ce que dit Claude ; le rouge, la pose à la connexion faite avant la marque, corrigé avant le push) :
  - la course qui reste : le numéro relié par `linkTenant` n'est marqué qu'après les appels à Meta de la connexion
    (abonnement, `/register`, crédit offert) ; plus lents que les cinq pas de relecture (10 s), Claude dirait « connecté
    avec sa carte ». Parade possible : marquer dès le rattachement quand la fenêtre était ouverte ;
  - une lecture en panne dans `paiementDuNumero` (l'offre, `numeroAvecCarte`) rend la suite de la carte, même à un
    numéro arrivé par la fenêtre qui attend sa ligne ;
  - `creditPaieMeta('active', false, true)` est vrai (la précédence de la carte de Connecter WhatsApp) : un ancien numéro
    déconnecté dont la ligne reste active, et un nouveau numéro connecté avec sa carte, se lisent payés par la ligne.
    À trancher ;
  - `watch_whatsapp_connection` peut durer environ 35 s (détection tardive, plus cinq pas) alors que sa description dit
    25 s au plus ; les faux de `tests/mcp-numero.test.ts` ne sortent de la course que par la marque, jamais par la ligne
    posée ; `tests/etapes-meta.test.ts` (184 à 189) passe par une panne (dépendances sans `agentIa`).

## 🟡 La grille des formules, lot 1 : ce que la relecture laisse (plan `docs/superpowers/plans/2026-11-13-grille-des-formules.md`)

- La porte d'un espace plein compte désormais toutes les fiches actives d'un Pro ou d'un Business (jusqu'à 1 000 et
  5 000) à chaque lot entrant (`inconnusRefuses`) : à mesurer sur un espace chargé ; parade possible, ne compter que
  près de la limite.
- Pro et Business partagent les états d'alerte `contacts_pro_*` : un Business à 4 500 contacts repassé en Pro reçoit
  « a atteint les 1 000 » sans dire de combien il dépasse (pas de seuil « dépassée » hors Free). Un test de la bascule
  Business vers Pro manque.
- Un test manque : une Free redescendue avec deux widgets ou plus ne peut plus en créer, mais lit, modifie et supprime
  les siens.
- L'agent IA de la Free : la vitrine dit « 1 agent IA », le code n'en limite pas le nombre (décision de Julien du
  2026-11-13, texte seulement).
- Lot 3 (l'en-tête pris dans la médiathèque) : un fichier supprimé depuis moins de 30 jours reste lisible par la route
  (la grâce de `lireDeLEspace`), donc un onglet resté ouvert peut encore le déposer chez Meta ; l'aperçu reçoit l'adresse
  brute au lieu de `imageDessinable` ; le type d'en-tête reste modifiable pendant un dépôt (défaut d'avant le lot,
  `onHeaderFile` aussi) ; le plafond de 5 Mo d'`entete-image` est au-dessus des 2 Mo de la médiathèque.
- Lot 2 (« ligne de crédit » partout) : la recherche de l'aide de la vitrine ne trouve plus rien sur l'ancien nom
  (« crédit whatsapp » sorti des `data-mots`) ; le garder comme synonyme invisible. « the Credit line option » garde
  sa majuscule au milieu d'une phrase dans `get_credit` (`src/mcp/outils-agent.ts`), comme le libellé de l'onglet.

## 🟡 Les PDF par contact, lot B3b (console)

- Dupliquer un modèle Document repart sans en-tête ni source « PDF de la fiche » (comme l'image et la vidéo) : le dire,
  ou les recopier.
- Les débuts modifiés alors que « PDF joint » est décoché activent « Enregistrer » pour rien (rien n'est envoyé).
- Le bloc « Envoyer un modèle » du scénario ne dit pas que le modèle choisi envoie le PDF de la fiche : la référence
  vit dans le modèle, et Julien l'a cherchée dans le nœud (2026-11-13). Le montrer sous le choix du modèle.

## 🔴 Ce que le Centre de confiance annonce et que la production ne fait pas encore (cadrage `docs/superpowers/specs/2026-11-12-centre-de-confiance-design.md`)

- **La console « en serverless chez Scaleway »** : elle tourne encore chez Vercel (décision de Julien de l'annoncer dès la
  publication). Un conteneur serverless de plus à Amsterdam (l'image `web/Dockerfile` existe), dans le workflow de
  déploiement ; DNS de `console.messagingme.app` ; Google Sign-In et Meta Embedded Signup gardent la même origine.
- **Le réglage « zéro conservation » de la passerelle IA de Vercel** : jamais vérifié (audit RSSI du 2026-11-03) ; la page
  dit « aucun entraînement », pas « sans conservation », tant qu'il ne l'est pas.
- **Les modèles hébergés en Europe « sur demande »** (Scaleway Generative APIs ou Mistral) : la route se construit au
  premier client Entreprise qui la demande (décision de Julien).

## 🟡 Le bloc « Envoyer au MBA » sans relais d'un message répondu : ce que la relecture laisse (plan `docs/superpowers/plans/2026-11-12-bloc-mba-sans-relais.md`)

Aucun rouge. À reprendre avec le prochain lot de fonctionnalité qui touche ce chemin.

- **Un dernier message du client sans texte** (image, appui de bouton) ne déclenche plus d'événement : l'agent répond
  au message suivant. La fiche « Créer un scénario » ne le dit pas.
- **Le test d'intégration de `saisieSansReponse`** n'a pas de cas avec un sortant `type = 'mba'` ni d'un opérateur.
- **Le commentaire de `envoyerAuMba`** (`src/inbox/fil.ts`, « le dernier message du contact ») ne dit pas qu'il peut
  être vide.

## 🟡 Les PDF par contact, lots B1 et B2 : ce que la relecture laisse (plan `docs/superpowers/plans/2026-11-12-pdf-par-contact-hubspot.md`)

- Le numéro de dépôt (chiffres du numéro reçu de HubSpot) et celui de la lecture à l'envoi (le `waId` du parcours)
  doivent être égaux : un contact connu par son BSUID ferait refuser l'envoi en « introuvable ». À prouver par l'essai réel.
- Un dépôt chez Meta par envoi (`preparerDocumentDuContact`), sans plafond propre ; et une panne passagère (429) y
  devient « introuvable ou effacé » : distinguer la panne de l'absence.
- Une source d'en-tête (position 0) oubliée sur un modèle recréé hors de notre API avec une image : le modèle est
  refusé en campagne, sans fuite. `champDEntete` pourrait aussi regarder le format.
- Un PDF régénéré à chaque appel (horodatage) laisse une copie orpheline jusqu'à 30 jours ; un dépôt fait avant un
  refus de la route transaction (`deja_envoye`, plafond) aussi.

## 🟡 Le STOP vers HubSpot, lot 2c : ce que la relecture laisse (plan `docs/superpowers/plans/2026-11-12-stop-vers-hubspot.md`)

- Une seule file pour tous les espaces, consommée un job à la fois : un import coché de milliers de numéros retarde
  les STOP des autres espaces (jusqu'à 45 s par fiche). Piste : une priorité aux annonces unitaires, ou un groupe par
  espace ; et ne pas enfiler pour un espace sans portail relié (le job ne le découvre qu'au premier appel).
- Aucun `retryDelay` sur `hubspot-stop` (`src/queue/pgboss.ts`, seules les files vidées en continu en ont un) : les
  rejeux d'un lot en échec repartent sans laisser au connecteur le temps de se réveiller.
- L'échéance de 45 s (`DELAI_STOP_MS`) ne couvre pas le réveil du connecteur (15,5 à 16,6 s mesurés) ajouté à une
  recherche lente : mba abandonne un appel que le connecteur finit parfois. Piste : une échéance absolue dans le corps
  signé, que le connecteur respecte.
- Un portail à re-consentir perd ses STOP avec une ligne de journal pour seule trace, rien sur `/ops` ; un portail
  déconnecté ou un jeton de rafraîchissement révoqué finissent en DLQ au lieu d'être lus comme « aucun portail ».
- Tout 404 du connecteur se lit `non_relie` (`poserStopHubspot`) : exiger le code `tenant_not_connected`, sinon une
  route mal adressée passe pour « aucun portail » et le lot se termine sans rien dire.
- `desabonnesDuLot` (`upsertManyByPhone`) n'est pas absorbé : sa panne fait échouer l'import, alors que l'annonce
  n'est qu'un signal. Un `try/catch` qui rend `[]` et journalise.
- La case de l'analyse dépend de `CONNECTOR_PUSH_URL`, la file `hubspot-stop` de `HUBSPOT_SERVICE_URL`
  (`src/worker.ts`) : une instance qui n'aurait que la première laisserait l'analyse cocher une case qu'aucun
  réabonnement ne décocherait. Les deux sont posées en production ; conditionner `stopPourAnalyse` à la seconde.
- Tests manquants : le câblage de `src/socle.ts` avec connecteur, `GET /settings` qui rend `hubspotStop`, une liste
  dérivée des écritures qui lèvent un STOP (comme celle des refus), la branche « liste de refus » de
  `upsertManyByPhone` en intégration, et un test qui épingle la concurrence de 1 de la file (l'hypothèse du « dernier
  job exécuté gagne »).
- Un rejeu repose les dix-neuf états déjà posés d'un lot : ne réenfiler que les numéros en échec.
- Petits points : un contact connu par son seul BSUID qui reçoit plus tard un numéro (`rattacherCles`) n'est pas
  réannoncé ; `features.md` et la fiche promettent tous les formats avant la mesure de l'essai réel (la fiche saisie
  « 06 33 92 15 77 ») ; aucun interrupteur global, seulement par espace ; la maquette de l'e2e
  (`web/e2e/hubspot-interrupteur.spec.ts`) ne rend `hubspotStop` qu'après un PUT qui l'envoie, quand la vraie route le
  rend toujours.

## 🟡 Les PDF par contact, lot A : ce que la relecture laisse (plan `docs/superpowers/plans/2026-11-12-pdf-par-contact-hubspot.md`)

- Un objet dont l'effacement est refusé durablement reste en tête du balayage (`order by cree_le limit`) et peut
  affamer les suivants : l'écarter après N échecs, ou trier les échecs à la fin.
- Le test d'intégration du balayage (`purge-rgpd.integration.test.ts`) passe `limit 50` et se contente de « au moins
  un » : s'il y a un jour plus de 50 lignes échues d'autres tests, il peut laisser la sienne.

## 🟡 Le stockage WhatsApp en Allemagne : ce que la relecture laisse (plan `docs/superpowers/plans/2026-11-12-stockage-local-whatsapp.md`)

- Un `/settings` qui traîne retient la connexion jusqu'à 30 s de plus (plafond commun de `call`) : un plafond court
  (8 s) sur ce seul appel, puisque le réglage est facultatif.
- Le refus est journalisé en `error` : une reconnexion d'un numéro déjà enregistré (refus attendu de Meta) ressemble à
  une panne. `warn` si une alerte se branche sur les `error`.
- `META_STOCKAGE_LOCAL` absent de `.env.prod.example` : une ligne pour qui cherche le levier en urgence.
- Le test de câblage lit `new MetaEmbeddedSignupClient(...)` avec `[^)]*` : faux rouge à la première parenthèse dans
  ses arguments, jamais faux vert.
- Proposer la migration aux numéros connectés avant le 2026-11-12 (désenregistrer, régler, réenregistrer, moins de
  cinq minutes de coupure chacun, sans nouveau code) : un script, numéro par numéro, si un client le demande.

## 🟡 Les dates HubSpot sur la fiche : ce que la relecture laisse (plan `docs/superpowers/plans/2026-11-12-champs-hubspot-dates.md`, `ab6ca848`)

- Un espace qui a déjà sa liste de champs garde ses dates HubSpot en texte tant qu'il ne la réenregistre pas : le
  rappel « avant la date » ne marche pas d'ici là. Le dire à l'écran, ou retyper au premier envoi.
- Une variable de modèle qui cite un champ HubSpot date montre au client l'ISO en UTC (`2026-11-14T09:30:00.000Z`) :
  un format lisible en français, au fuseau de l'espace, quand une source vise un champ date.
- Tests : horodatage en secondes (10 chiffres) et décalage horaire (`+01:00`) dans `champsDeFiche` ; les routes
  `hubspot-events` et `hubspot-workflow` n'ont que des champs déclarés en texte, aucune ne prouve le passage du type.

## 🟡 Le parcours endormi après un Appel API : ce que la relecture laisse (plan `docs/superpowers/plans/2026-11-11-appel-api-puis-condition.md`)

- **Une campagne garde la marche d'avant** : sa Condition après un Appel API lit la valeur d'avant l'appel. Piste : figer
  en base ce que la reprise ignore (variables et exemption du modèle d'ouverture, drapeau « masse ») pour qu'une campagne
  puisse aussi s'endormir. En attendant, une Attente entre l'appel et la Condition (manuel).
- **Une avance sur un message qui enchaîne un Appel API puis une chaîne finie sans rien envoyer** ne transmet plus le
  message à l'agent de Meta : c'est la reprise qui clôt, sans `transmettre` (`executor.ts`, `rendreLaMainAMba`).
- **Un message du contact pendant le sommeil d'une milliseconde** n'est pas routé dans le parcours (`findWaitingByWaId` ne
  lit que `waiting`) : il part au chemin « aucun parcours », comme pendant une Attente.
- **La reprise relit la fenêtre de 24 h** (`isWindowOpen`) là où le démarrage pouvait la tenir pour levée
  (`lien_de_test`) : un message de session après l'appel partirait en « À traiter » si Meta la jugeait fermée.

## 🟡 Modifier un système branché : ce que la relecture laisse (2026-11-11)

- **La dernière épreuve en base survit à un changement d'adresse ou d'en-tête.** L'écran remplace le verdict affiché
  par « pas encore éprouvé » juste après l'enregistrement, mais au rechargement il relit `last_ok_at` et `last_error`,
  qui parlent de l'ancienne adresse : un vert qui n'a jamais été mesuré. Piste : que `patch` (`src/agent/sources.pg.ts`)
  remette les deux à null quand `base_url` ou `auth_header_name` change.

## 🟡 Le champ JSON, lot 1 : ce que la relecture laisse (spec `docs/superpowers/specs/2026-11-11-champ-json-appel-api-design.md`)

- **Trois écritures hors de la garde `avecGardeJson`** : un Flow complété hors scénario (`src/webhooks/flow-mapping.ts`)
  et l'outil « Enregistrer une information » d'un agent (`src/worker.ts`, `ecrireChamp` et `ecrire_variable`, et le bac
  à sable de `src/index.ts`). Réglés par l'API, ils peuvent écrire du texte dans un champ `json`. Piste : les faire
  passer par la garde, ou refuser un `json` à l'enregistrement de leur mapping.
- **Un champ `json` voyage partout où `contacts.fields` est lu** (liste des contacts, projection de l'agent, exports).
  Un `{{champ}}` JSON dans un modèle Meta peut dépasser la longueur d'un paramètre et faire échouer l'envoi de ce
  destinataire. Piste : écarter les champs `json` des sélecteurs de variables d'un modèle.
- **Deux lectures de `user_fields` pour un même Appel API vers un `json`** (le câblage, puis la garde). Piste : un cache
  par espace de quelques secondes, si la mesure le justifie.
- **Un corps vide se range `null`, pas vide** : « le champ est vide » ne détecte pas un 204. À trancher avec le lot 2
  (bloc d'extraction).
- **Le plafond de 16 Ko porte sur le corps BRUT** : une réponse indentée de 20 Ko qui ferait 10 Ko compacte est refusée.
  Piste : lire jusqu'à 64 Ko puis mesurer la forme compacte.

## 🟡 Trois pièges de l'éditeur de scénario, vus en déboguant LUAS (2026-11-11)

Chacun a arrêté un vrai parcours en silence, sans rien dans la console pour le dire.

- **Insérer une Condition avec « + » sur une flèche lui donne une sortie SANS poignée.** `insertOnEdge`
  (`web/components/WorkflowBuilder.tsx`) fait partir la moitié aval du bloc inséré sans `sourceHandle`. Pour une
  Condition, le moteur ne suit jamais cette arête dès qu'une sortie typée existe (« Sinon » reliée) : le parcours finit
  sur la Condition. Piste : rattacher la moitié aval à la première famille (`true`), et signaler à la publication une
  arête libre sortant d'une Condition. Relevé en prod : le seul cas était LUAS, corrigé à la main.
- **Un message rapide ou une question sans texte (ou dont le texte n'est qu'un retour à la ligne) ne part pas, image
  comprise**, et rien ne le dit avant l'essai. Sans l'agent de Meta, le parcours attend sur le message rapide ; avec
  lui, il suit l'arête libre ou s'arrête (correctif du 2026-11-16). Piste : le signaler dans l'éditeur et le refuser à
  la publication (aucun refus n'existe aujourd'hui). Vécu : « Suite », une photo et deux boutons, chez Julien.
- **Un bloc Appel API qui range la réponse sans champ coché** dans l'appel échoue en `outputPaths vide`, lisible
  seulement dans le journal des appels. Piste : le dire dans le panneau du bloc, et refuser la publication.

## 🟡 La mémoire des fichiers déposés chez Meta : ce qu'elle laisse (plan `docs/superpowers/plans/2026-11-10-memoire-des-medias-meta.md`, migration 0288)

- **Pas de borne de temps propre sur la lecture de `medias_meta`.** Elle échoue ouvert sur une erreur, pas sur une
  lenteur : une base lente retarde l'envoi d'autant. Piste : une course contre un délai court, puis le dépôt comme avant.
- **Une ligne de journal par envoi tant que la table manque** (une image dont l'environnement n'a pas reçu la 0288).
  Sans effet en production, où elle est appliquée. Piste : journaliser une fois par processus.
- **Un fichier `/m/` d'un autre espace n'est pas oublié** quand il est supprimé de la médiathèque : son `media id` reste
  servi au plus 7 jours (la durée de la mémoire).
- **Aucune garde unitaire de l'oubli dans `supprimer`** (`src/rcs/media-store.pg.ts`) : seule l'intégration le tient.
- **La lenteur du bucket touche sans doute aussi le service public `/m/`** : le premier octet d'un objet met 1 à 2 s,
  jusqu'à 7,7 s mesurés depuis le worker. Pas mesuré sur `/m/` lui-même.
- **L'alerte « Messages entrants » parle de saturation à tort.** Sa mesure compte le traitement (une image qui met
  8 s à partir) et pas seulement l'attente avant prise en charge, et son texte orange dit « les workers ou la base
  saturent ». Proposé à Julien le 2026-11-10 : ne juger que l'attente et reformuler le texte. En attente de sa décision.

## 🟡 « Puis, sans attendre » d'un message rapide : ce que la relecture laisse (plan `docs/superpowers/plans/2026-11-10-message-rapide-puis-sans-attendre.md`)

- **Le message à boutons refusé, sa suite partie.** `apply` compte ensemble les envois du message et de sa suite :
  si Meta refuse le message (fichier invalide, erreur 131xxx) et que le texte de la suite part, `partis > 0` et le
  parcours reste en attente sur un message jamais reçu, au lieu de se clore et de passer à l'équipe comme quand rien
  ne part. La raison est journalisée. Piste : ne pas jouer la suite quand le premier envoi de la liste est refusé.
- **Une réponse rapide au libellé vide.** Le bloc montre la ligne « Puis, sans attendre » dès qu'une ligne de réponse
  existe, même vide ; le moteur tient un message dont toutes les réponses sont vides pour un message sans choix, qui
  suit sa première arête, peut-être `ensuite`. Ancien écart (les lignes de bouton aussi), plus visible avec cette
  sortie. Piste : refuser à la publication une réponse rapide vide.
- **La recette MCP** décrit ce bloc comme indescriptible (« une sortie de message inconnue ») : `get_scenario` ne sait
  pas le relire, la console oui. À ajouter à la recette si un client la demande.

## 🟡 La relance d'un événement que Meta met en échec : ce que la relecture laisse (plan `docs/superpowers/plans/2026-11-10-relance-evenement-agent.md`)

Aucun rouge. À reprendre au prochain lot qui touche `src/mba/issue-evenement.ts`.

- **Un worker tué entre le renvoi et la fin du job** : le job est rejoué, relit le même `failed`, et les gardes passent
  encore si l'écho de l'agent n'est pas arrivé : second renvoi. Fenêtre de quelques centaines de millisecondes. Parade :
  enfiler la lecture du renvoi AVANT de l'envoyer, ou marquer le job comme déjà renvoyé.
- **Un écho de l'agent arrivé plus de 20 s après** un `failed` qui l'a quand même fait écrire échappe à la garde
  « l'agent a écrit depuis » (comparaison par identifiant). Rare sur `internal_server_error`.
- **Le câblage du socle n'est pas éprouvé de bout en bout** : `tests/socle.test.ts` appelle `issueEvenement.programmer`
  directement. Ajouter un cas `socle.fil.envoyerAuMba` avec un faux `mbaClientForTenant` qui rend un `agent_event_id`.
- **Le relevé de référence se prend après le `POST`** : un message de l'agent écrit avant y entrerait. Sans effet vu les
  dix secondes de traitement mesurées chez Meta.
- **Les autres événements** (`reponse_hors_parcours`, `envoi_echoue`, `lien_de_test`) ne sont ni relus ni relancés : les
  brancher si les journaux `agent_event_issue` montrent le même échec sur eux.
- **Le filet (lot 2) passe par `prendrePourLEquipe`, qui ne pose pas la marque d'escalade** : l'entrée dans « À traiter »
  tient au dernier message entrant. Un sortant enregistré après la question du client (écho tardif, modèle d'un autre
  chemin) laisserait le fil à l'équipe hors de la liste. Poser l'escalade, ou une variante dédiée du fil.
- **Le filet n'a pas de garde `only: ['mba']`** : entre la relecture des gardes et l'écriture (un appel à Meta pour
  retirer le contact), un scénario qui reprend le fil se le ferait retirer. Fenêtre d'une seconde environ.
- **Le test « un filet que Meta refuse »** ne vérifie ni la ligne `agent_event_filet_refuse` ni l'absence de nouvel essai.
- **Toute cause `failed` non passagère** (facturation absente, audience) met désormais le fil dans « À traiter » : une
  panne de facturation chez Meta remplirait la liste. Voulu, à surveiller dans les journaux.

## 🟡 Le coût de l'IA complet : ce que la relecture du lot A laisse (plan `docs/superpowers/plans/2026-11-10-cout-ia-et-mba.md`)

Aucun rouge ; à reprendre au lot B ou au prochain lot qui touche ces chemins.

- **L'outil MCP `get_ai_stats`** dit « translation is not included » : vrai pour `credit_des_tours_d_agent`, mais la
  console compte désormais tout le crédit IA. Ajouter au `a_savoir` que le total du crédit IA est dans la console.
- **La fiche d'aide `le-repondeur-de-meta.md`** parle encore de la carte « Agent de Meta », renommée « MBA » ; fiche et
  empreinte dans le même commit, `aide-proposer` avant de pousser, et relire `features.md`.
- **`documentation.md`** décrit `consommationIa` comme la somme de `agent_sessions.cout_micro_eur` : le total vient
  désormais du journal du crédit. Après une purge, sessions, jetons et tours baissent, les euros « agent » restent.
- **Shopify (`src/shopify/roi.ts`, `src/shopify/cout-leviers.pg.ts`)** lit encore son coût d'IA dans `agent_sessions` :
  il peut diverger de « Coût de l'IA ». Aligner sur le journal.
- **La garde des notes en dur** (`tests/natures-credit.test.ts`) ne voit qu'un appel de `debiter` écrit sur une seule
  ligne ; la rendre multiligne, ou typer la note en union des constantes de `natures-credit.ts`.
- **`messagesMbaSurPeriode`** balaye les messages de l'espace sur la période, sans délai maximal (une panne rend
  seulement `mba: null`) ; poser un `statement_timeout` ou borner la période.
- **Une note d'essai ou de transcription d'un ancien libellé** tomberait en « autre » (total juste) ; vérifier
  l'historique git des libellés.

## 🟡 Le constructeur et l'Inbox du 2026-11-10 : ce qu'ils laissent

Prénom, Nom et Email dans le constructeur, le rangement d'un formulaire par son bloc, les pastilles de statut (plan
`2026-11-10-constructeur-champs-formulaire-statuts.md`, en production le 2026-11-10). Jaunes de la relecture laissés
au lot suivant ; rien ne bloque.

- **Les fiches d'aide ne disent pas encore ce lot** : la fiche publique `repondre-dans-l-inbox` (les pastilles de
  l'en-tête ; sa version anglaise et la vitrine, `npm run vitrine:aide`), `creer-un-scenario` (le panneau de rangement
  du bloc Formulaire) et `creer-un-formulaire-whatsapp` (« Nom » est le nom de famille). Puis `aide:charger` en
  production, un geste de Julien.
- **Un e2e qui exige Prénom, Nom et Email** dans les sélecteurs de la réponse rangée d'une Question, de l'Appel API et
  de la Fonction JS : seuls le bloc Action et le rangement du formulaire en ont un.
- **Une redélivrance par Meta APRÈS que le parcours a quitté le bloc Formulaire** retombe sur le seul réglage du
  formulaire : un élément que le bloc rangeait ailleurs y est aussi écrit. Limite acceptée, à fermer si elle se voit.

## 🟡 Les films des e-mails d'aide : ce qui reste à tourner, par Julien (2026-12-23)

Les films en ligne sont montés avec la matière existante. La liste détaillée est au plan
`docs/superpowers/plans/2026-12-23-films-des-emails-d-aide.md`, « À filmer » : le dernier écran de Meta sur ordinateur, le
parcours sur un iPhone, l'interface de Meta en anglais, la fenêtre de Meta qui ne s'ouvre pas, « Pas de message de Facebook
Business ? », poser sa carte chez Meta, et le numéro fourni en une minute (qui échoue sur ce chemin reçoit un e-mail sans film).

## 🟡 Le lot 4b de l'aide à la connexion : ce qu'il laisse (2026-11-11)

- **Les modes op C, D et E** n'existent pas encore : la consigne de `start_whatsapp_connection` ne cite que A (garder
  l'application) ; chacun y entre avec sa page, en 4c, par `web/lib/partage/aide-connexion.ts`.

## 🟡 Le lot 4a-2 de l'aide à la connexion : ce qu'il laisse (2026-11-10)

- **Codex, ce qui n'est écrit nulle part** : comment mettre le plugin à jour (`codex plugin` a-t-il une mise à jour ?)
  et comment Codex lance une skill de plugin (`/messagingme:demarrer` est une commande de Claude Code). Depuis le
  2026-11-16, l'étape 3 du tunnel et la page Développeurs disent, pour Codex, de coller la demande telle quelle. À mesurer
  sur Codex, puis à dire dans la FAQ du plugin et à l'étape 3 d'« Installer le plugin ».

## 🟡 Les lots 3v-2a à 3v-2d de l'aide à la connexion : ce qu'ils laissent (2026-11-11)

- 🔴 **La carte « Crédit WhatsApp » de Connecter WhatsApp** (Julien, 2026-11-13, en voulant relier un numéro
  existant) : 1) elle n'a pas de bouton à elle, contrairement à la carte de la carte bancaire : on ne voit pas qu'on peut
  la choisir, le choix se cache dans « Votre numéro, ou le nôtre ? » (« J'utilise un numéro existant », « J'ai besoin d'un numéro ») sous la carte (le libellé des réponses et
  du bouton final, fait le 2026-11-13, `87f459d9`). Le lien « Connecter mon numéro » de la même carte sur l'Accueil mène
  à cette question : un libellé propre à l'Accueil, si Julien le veut. Et l'encadré « Avant de
  commencer, chez Meta » annonce un code par SMS ou appel, que ne reçoit pas un numéro déjà en service ailleurs (il se
  re-sélectionne sans code, `src/meta/embedded-signup.ts`).
- **Les restes du lot « arbre sans application »** (2026-11-12, `32c79599`) : le lexique du tunnel de la vitrine dit
  encore de l'application « elle s'installe sur un téléphone », avec App Store et Google Play, au-dessus de chaque
  tunnel (`tunnel-textes.ts`, exigé par `tests/vitrine-tunnel.test.ts`) : à garder ou alléger, décision de Julien ;
  les magasins de l'issue `garder` s'affichent aussi quand on garde un numéro déjà dans l'application (la console les
  cache) ; l'essai réel de `apporte` sans compte Meta Business (voie neuve) ; les « 3.50 EUR » de la skill tenus par rien.
- 🔴 **Les tutoriels de démarrage supposent un terminal ; presque personne n'ira dans PowerShell ou VS Code**
  (demande de Julien, 2026-11-11, après ses essais du soir). Tout le démarrage (« Installer le plugin », la vitrine, le
  README du plugin, la skill) dit `/plugin marketplace add`, `/plugin install` puis `/mcp`, des commandes de Claude Code
  en terminal. Mesuré ce soir-là :
  - **Claude Desktop** : `/plugin` ouvre le gestionnaire de plugins au lieu d'exécuter la commande. Il faut un parcours
    Desktop à part entière (gestionnaire de plugins, autorisation du serveur MCP, retour), écrit d'après la vidéo que
    Julien en tourne, puis filmé pour le lot 6 ;
  - **PowerShell** : la politique d'exécution par défaut bloque `claude.ps1` ; `claude.cmd` passe. À dire là où le
    tutoriel montre le terminal sous Windows, sans jamais conseiller de changer la politique ;
  - **Git** sur un PC neuf : prérequis probable du clonage, à vérifier avant de l'écrire ;
  - **un PC qui avait déjà vu Claude Code** gardait une marketplace périmée : le tutoriel dit comment la retirer ;
  - **l'inscription par e-mail depuis `/autoriser`** : « Continuer » s'affiche avant que l'espace existe, et Julien a
    cliqué trop tôt. Le désactiver tant que le lien du mail n'a pas créé l'espace, ou le renommer.
  Et un PC où l'autorisation finissait en « Failed to connect » malgré « Authentication successful », jamais expliqué
  (Claude Code 2.1.322) ; ailleurs, le même parcours a marché.
- **Une capture dont le pointeur sort du cadre** (vu en 3v-2d) : `capturer` (`web/e2e/captures/donnees-demo.ts`)
  écrit la boîte du pointeur même hors de la fenêtre (y=847 pour 800, la capture 2 avant son recadrage) ; la refuser
  là, les `.json` de sortie n'étant pas versionnés.
- **Le bouton de la fiche « Payer ses messages sans carte chez Meta »** (jaune 8 de 3v-2d) : il ouvre `/offre`, pas
  l'onglet Crédit WhatsApp (`?tab=whatsapp`) ; le générateur ne vise qu'un écran (`ecran: offre`).
- **Un espace relié par QR code, l'option prise** (jaune 7 de 3v-2b) : la consigne de la coexistence lui propose
  `apporte` ou `fourni`, que `start_whatsapp_connection` refuse (l'espace est connecté). Rare.
- **La consigne lue au lien, la page au chargement** (jaune 6 de 3v-2b) : un `start` lancé avant le webhook de Stripe
  donne la consigne de la carte quand la page ouvre la fenêtre du partenaire ; la suite après connexion rattrape.
- **L'Entreprise oubliée de l'exception** (jaune 4 de 3v-2c) : elle comprend le Crédit WhatsApp, selon son contrat ;
  « (formule Pro ou Business) » ne la nomme pas (accueil, cas, tarifs).
- **`QUESTION_PAIEMENT.grisee.pro` est mort** (jaune 7) : la console a ses propres littéraux (`QuiRegleMeta.tsx`) ; le
  retirer avec son commentaire et celui de `site/site.css`, et tester `/sur demande|on request/i` sur « Payer Meta ».
- **L'adresse de l'onglet n'est tenue à rien côté console** (jaune 8) : une clé d'onglet partagée (`web/lib/partage`),
  la constante nommée `…_HTML`, et un test qui exige l'adresse dans la skill.

## 🟡 Le lot 2c de l'aide à la connexion : ce qu'il laisse (2026-11-09)

« Phone call », pas « Text message », pour un numéro fourni (plan `2026-11-09-aide-connexion-lot-2c.md`). Rien ne
bloque.

- **Le film de la fiche « Connecter mon numéro WhatsApp »** (52 s, `scripts/vitrine/aide-films.ts`, publié le
  2026-10-21) montre sans doute « Text message » choisi, comme la capture générique d'avant le lot : la fiche et le film
  se contredisent jusqu'à ce qu'il soit refait. À refaire avec les rushes de Julien, comme le visuel de l'étape.
- **Le visuel de l'étape de l'appel** (décision de Julien du 2026-11-09) : la vraie capture de la fenêtre de Meta,
  « Phone call » choisi, tirée de ses rushes, pour la console, la fiche et la vitrine.

## 🟡 L'agent de Meta : ce que le relevé du 2026-11-09 laisse à faire (`docs/MBA-API-REFERENCE.md`, relevé du 2026-11-09)

- **Une consigne refusée par Meta passe inaperçue** : l'étape « Consignes » se dit faite dès qu'UNE consigne est
  active (`src/mba/completion.ts`, `actives > 0`). Sur cet espace, deux consignes sur quatre étaient `blocked` sans qu'aucun
  écran ne le dise. Montrer le statut de chaque consigne dans l'onglet « Consignes » et compter les refusées dans
  l'en-tête, même quand d'autres sont actives.
- **Le coût réel de l'agent** : `business_agent_insights` (version 3.0.0) rend messages facturés, jetons et coût, sur
  l'identifiant du compte de facturation de l'agent avec `business_management`. À brancher sur `/ops` et sur les
  statistiques de l'espace, après avoir mesuré que notre jeton porte ce droit et où se lit cet identifiant.
- **Le type `video` des messages interactifs** : l'ajouter à `TYPES_MESSAGE_INTERACTIF`, à l'écran et à l'assistant,
  puis le mesurer par un envoi réel comme les autres le 2026-10-07.
- **Valider les bornes par type** des messages interactifs avant l'envoi (corps, boutons, lignes, cartes), pour un refus
  lisible plutôt qu'un `contentRejected` de Meta.
- **Supprimer l'agent de Meta d'un espace** (`DELETE /{pn}/delete_agent`) : utile à la déconnexion d'un numéro ;
  décider si la console l'offre, car supprimer le dernier agent du compte coupe l'intégration.
- **Les horaires de la console ne vont pas chez Meta** : l'agent de Meta ne lit que `contact_info.hours_of_operation`
  de ses informations, que rien ne remplit depuis les réglages (`settings/business-hours`). Recopiés à la main sur
  l'espace client du 2026-11-09 ; un changement d'horaires dans la console laisse l'agent sur les anciens. Les
  recopier chez Meta à chaque enregistrement. Mesuré aussi : l'agent connaît l'heure, mais en UTC, et transférait à
  20 h 32 (heure de Paris) sans tenir compte des horaires ; le mode `business_hours` n'empêche que la libération du
  fil, pas l'annonce d'un transfert.
- **Les évaluations de Meta** (`agent-eval`) : à regarder pour l'onglet « Tester », avant de construire nos propres jeux
  d'essai.
- **L'espace client du 2026-11-09 (assurance obsèques)** : la consigne `presenter-les-garanties` reste `blocked` (refusée sous trois formes, le même contenu est
  accepté en FAQ) ; la supprimer, ou comprendre ce que Meta refuse. Le site du client restait `in_progress` avec
  0 page à 19 h ; relire son statut.
- **L'agent IA « Conseiller obsèques »** créé par erreur dans l'espace de démo le 2026-11-09 : le garder comme
  démo ou le désactiver (décision de Julien).

## 🟡 Les jaunes de la relecture des webhooks muets et de l'annonce des espaces (2026-11-06, `d50f364a`)

Aucun rouge ; à reprendre au lot suivant qui touche ces chemins.

- **L'adresse e-mail de l'admin part chez Telegram** (`src/index.ts`, `annoncerEspace`) : la première alerte qui
  porte une donnée personnelle de client, alors que l'audit RSSI range Telegram parmi les sous-traitants « à
  qualifier ». Décision de Julien : la garder et l'inscrire au registre, ou la masquer.
- **Un lien tapé dans le nom d'un espace devient cliquable** dans le message Telegram, sous le préfixe `[mba-…]`.
- **Le texte du message Telegram** (Google ou e-mail, Claude Code ou client MCP) n'a pas de test.

## 🟡 Google Analytics sur la vitrine : la suite (plan `docs/superpowers/plans/2026-11-06-ga4-vitrine.md`)

- **L'essai réel** : fait le 2026-11-06 (rien avant le choix ni après un refus, la visite et `clic_console` vus par
  Julien dans « Temps réel »).
- **Fait par Julien le 2026-11-09, dans GA4** : `clic_console` marqué « événement clé », `fbc` et `fbp` masqués dans
  le flux (la mesure améliorée lisait l'adresse d'un lien décoré), et la Politique de cookies de www vérifiée.
  **Reste** : l'étoile de `contact_envoye` et d'`interet_developpeur` à leur première apparition (Administration >
  Affichage des données > Événements, onglet « Événements récents »). Les visites de test du 2026-11-06 ont le nom
  d'hôte `localhost`.
- **Les jaunes de la relecture** : corrigés le 2026-11-09 (lot 2 du plan). Le lot 2 n'a pas eu de relecture : la
  suivante qui touche la bannière le relit.

## 🟡 La raison d'un envoi refusé : ce qui reste hors du journal (plan `docs/superpowers/plans/2026-11-06-raison-des-refus-en-parcours.md`)

Depuis le 2026-11-06, un envoi refusé sur une réponse ou un réveil s'écrit au journal des échecs de scénario
(`journaliserRefus`). Deux chemins restent hors du journal :

- **Au démarrage d'un parcours** (`runFrom`), un refus quand un autre message de la même étape est parti : la campagne
  compte le destinataire « envoyé », et la raison ne va que dans le journal du serveur. Même geste que
  `journaliserRefus`, sur le parcours créé (ou sans parcours, si la chaîne a fini d'un trait).
- **Un bloc envoyé par un outil d'agent** (`envoyerBlocDepuisAgent`) : un refus total revient au modèle (`raison`), un
  refus après un autre envoi parti se perd.
- **Décision de Julien : un « Aller à » refusé pour un STOP** (relecture du lot). `sauter` n'écarte du journal que le
  refus marketing : un saut vers un scénario qui ouvre par un message écrit à un contact désabonné s'écrit « … n'a pas
  démarré le scénario visé : contact désabonné ». Le garder (le trou est réel pour le montage), ou l'écarter comme les
  envois refusés pour STOP.

## 🟡 Le prix et la catégorie des modèles : la suite (plan `docs/superpowers/plans/2026-11-06-prix-et-categories-modeles.md`)

- **L'essai réel**, après la publication du plugin 0.3.26 : « combien coûte un message de bienvenue ? », puis un message
  de bienvenue promotionnel et une confirmation de commande créés par Claude ; la catégorie et le prix annoncés, et la
  catégorie gardée par Meta après sa revue, comparée.
- **La formule Pro et l'option Crédit WhatsApp** : Claude ne les propose pas encore pour « avancer les frais de Meta »
  (option pas en vente). À brancher avec le lot B du Crédit WhatsApp, qui pose « Qui paie vos messages à Meta ? ».
- **Un prix pour un autre pays que la France** : `prix_meta` ne porte que la France ; un client qui écrit surtout à
  l'étranger lit la grille de Meta. Un marché choisi (le pays des contacts, ou un argument) attendrait un besoin réel.

## 🟡 Les références rangées dans un graphe de scénario : l'inventaire (2026-11-04)

Un bloc désigne sa cible dans son `data`, sans clé étrangère (`documentation.md`, après le bloc « Aller à »). L'appel
d'un bloc Appel API est gardé depuis `5775c6b1`, le scénario visé par un « Aller à » aussi. Restent à lire, une par une,
ce que fait la suppression de : l'agent d'un bloc Agent IA, un modèle (template) d'un bloc d'envoi, le champ cible ou
source d'un bloc (Appel API, Fonction JS, Question), le formulaire d'un bloc Formulaire. Pour chacune : ce que le bloc
fait ensuite au passage d'un contact, et si la suppression doit refuser comme pour les appels.

## 🟡 La reprise d'un numéro fourni : la suite (plan `docs/superpowers/plans/2026-11-06-numero-fourni-reprise.md`)

- **L'essai réel** : un numéro fourni mis dans l'application, son compte créé, plus de 15 minutes, puis une NOUVELLE
  session de Claude Code sans jamais dire « coexistence » ; Claude doit donner le lien de la fenêtre de Meta en gardant
  l'application, et le numéro doit finir relié.
- **La console ne lit pas la destination retenue** (migration 0280) : la page « Connecter WhatsApp » garde sa variante
  dans le `localStorage` (`varianteGardee`, `web/components/ParcoursNumero.tsx`) ; un autre navigateur la perd et retombe
  sur la fenêtre de Meta d'un numéro neuf. La page pourrait lire `destination` et `codeDejaCapte` de l'état, qu'elle
  reçoit déjà, et la retenir à « Obtenir mon numéro » et « Payer ».
- 🟡 **La destination survit au numéro** (relecture du lot) : `rendre` et `remplacerNumero` ne la remettent pas à nulle.
  Remplacer garde la même voie (voulu) ; après « Abandonner », le prochain lien de Claude la réécrit, mais un parcours
  mené dans la console, qui ne l'écrit pas, hériterait de l'ancienne.
- 🟡 **`start_whatsapp_connection` retient la destination avant de signer le lien** : un échec de signature la laisse
  changée. Bénin (la prochaine demande la réécrit), à ranger après la signature si on y retouche.

## 🟡 La suite du lot vitrine du 2026-11-06 (ROI, Dynamics 365, Salesforce, attribution)

- **Le ROI dans la console : LIVRÉ le 2026-11-06 sur Quantitatif > Shopify** (`07202865`, en production dans `60b4812b`),
  en tout et par source (chaque campagne par son nom), en POURCENTAGE (choix de Julien au cadrage). ⚠️ La carte « Mesuré
  par Messaging Me » de la vitrine l'écrit en multiple (× 23) : à aligner si les deux doivent dire la même chose. Les
  jaunes de sa relecture, à reprendre au lot suivant qui touche `src/shopify/cout-leviers.pg.ts` : mesurer
  `LEVIERS_ENVOIS` par EXPLAIN sur un gros espace (le rattachement des scénarios à leur campagne n'est servi par aucun
  index) ; une campagne RCS ou e-mail à repli WhatsApp n'y est pas comptée ; le RCS y est au prix simple (la bascule
  conversationnelle n'est pas rejouée par source).
- **L'attribution du chiffre d'affaires aux publicités Click-to-WhatsApp et aux campagnes RCS** : la carte fait défiler
  ces sources au-dessus du chiffre d'affaires et du ROI ; l'attribution ne compte aujourd'hui que les envois WhatsApp
  vers une boutique Shopify (features.md, « Le chiffre d'affaires attribué aux envois WhatsApp »).
- **Le connecteur Dynamics 365 dans la console** (formule Entreprise) : le même que celui de Neoma (`~/neoma`, cadrage
  `docs/2026-10-29-cadrage-connecteur-dynamics.md`) : l'aller par un canal personnalisé de Customer Insights - Journeys,
  le retour par une étape « Mettre à jour la fiche Dynamics » dans le scénario, le STOP dans le consentement natif.
- **Les deux apps Salesforce** : l'activité WhatsApp de Journey Builder (Marketing Cloud : le connecteur construit pour
  EDH, `~/messagingme-sfmc-connector`, coquille SFMC en attente du bac à sable) et la carte Messaging Me sur la fiche
  (Sales Cloud : spec `docs/superpowers/specs/2026-09-26-app-salesforce-design.md`, la liaison du namespace plus bas).
- **La fiche publique « Choisir mon offre »** (`docs/aide/fiches/choisir-mon-offre.md` et sa version `en/`) cite Salesforce
  à l'Entreprise sans Dynamics : l'aligner sur la page Tarifs, puis `npm run vitrine:aide`, la version anglaise et
  `aide:charger` après le push (relecture du lot, 2026-11-06).

## 🟡 Un scénario écrit un champ HubSpot du contact : la suite (cadrage `~/mm-hubspot/docs/2026-11-06-remontee-champs-cadrage.md`)

- Après l'essai réel : une phrase dans la fiche publique `integrer-whatsapp-a-hubspot` (étape des champs), donc
  `npm run vitrine:aide`, l'entrée du dictionnaire anglais et `aide:charger` en production.
- La saisie à la main d'un champ « (HubSpot) » dans la console, l'API publique et le MCP écrivent la fiche seule.
- Le bloc « Mettre à jour un champ » ne montre pas le type de la propriété HubSpot (date, liste, case).
- Le chemin du REFUS n'est éprouvé que par les tests : un essai réel avec une valeur que HubSpot refuse (un
  propriétaire inexistant dans « Contact owner (HubSpot) »), fiche intacte et ligne au journal des échecs de scénario.

## 🟡 Supprimer un appel de connecteur : ce que le ménage de la SANDBOX a montré (2026-11-04)

- **Un seul clic, sans confirmation** : « Supprimer » sur un appel (Tools > Connecteurs API) l'efface aussitôt, alors
  que le connecteur, le scénario et le champ demandent une confirmation.
- **Deux scénarios homonymes** apparaissent deux fois dans le refus d'un appel qu'ils utilisent et dans l'infobulle de
  l'écran (`SCENARIOS`, `src/agent/requetes.pg.ts`). Cosmétique.
- **La réponse d'une création ou d'une modification d'appel ne porte pas `scenarios`** : l'écran relit la liste après
  chaque geste, donc rien n'est faux à l'écran ; un autre client de la route ne l'aurait pas.

## 🟡 Le bloc Question range sa réponse : ce que la relecture laisse (spec `docs/superpowers/specs/2026-11-02-question-fichier-champ-design.md`)

- **Le jeton de `/f/` porte le wamid en clair** (base64url), et un wamid encode le numéro du contact. Le lien ne part
  que vers l'API du client, qui connaît déjà ce numéro, mais il passe aussi dans ses journaux. Un identifiant opaque
  (l'`id` interne du message, ou une ligne de `pieces_question`) l'éviterait, au prix d'un format de jeton v2.
- **Les lignes de `pieces_question` n'expirent jamais** : Meta ne garde le fichier que 7 jours, la ligne reste jusqu'à
  la purge du contact ou la pièce suivante. Sans conséquence (le lien rend alors 410), mais un balayage des lignes de
  plus de 7 jours garderait la table à la taille de ce qui sert.
- **Un champ vidé puis réécrit À L'IDENTIQUE ressuscite le lien** : `liensPossibles` reconnaît la mention par son
  texte. Il faudrait effacer la ligne quand le champ change, ce qui touche chaque chemin d'écriture d'un champ.
- **La réponse d'un Appel API qui renverrait l'adresse `/f/` reçue** la rangerait dans un champ du contact, lisible
  dans la console pendant ses 15 minutes. Dépend de l'API du client ; à documenter plutôt qu'à empêcher.
- **Une note en échec, après une pièce précédente du même genre dans la même minute**, laisse une mention identique
  à l'ancienne, donc un lien vers l'ANCIEN fichier. Il faut deux pannes rares à la suite ; l'horodatage à la seconde
  le fermerait, mais la mention que voit le client deviendrait plus lourde.
- **« A envoyé un fichier » a la même couleur que « A répondu (sans cliquer) »** dans Mes tableaux : les deux sont des
  `reply_text`, donc ambre (`COULEUR_PAR_NATURE`, `web/lib/mesures-scenario.ts`), barres jointives et deux pastilles
  identiques dans la légende. Lui donner sa couleur (la poignée passée à `couleurDe`), avec un test qui l'exige.
- **La mesure est proposée sur une Question à texte vide** qui coche « Attendre un fichier » : le serveur en fait un
  passe-plat qui n'attend rien (`refusFichierSansSuite`), la barre reste à zéro. Exiger aussi un texte non vide.
- **`libelleDeCle` pour `reply_text|fichier` n'a pas de test** (tableau enregistré dont la Question a ensuite décoché
  l'attente).
- **HEAD sur `/f/` rend le 404 générique de Fastify** : un stockage qui sonde le lien avant de le télécharger peut le
  croire mort. La spec promet un simple GET ; un 405 avec `allow: GET` serait plus lisible, sans rien lire chez Meta.

## 🟡 La ligne « Automations HubSpot » et la fiche d'un lead inconnu : les restes (lot 3a du 2026-11-02)

- Pas d'e2e : le déclencheur grisé dans Automations et la ligne de la carte HubSpot ne sont couverts que par les tests
  unitaires de `web/lib/hubspot-choix.ts` (`web/e2e/automations.spec.ts`, `web/e2e/hubspot-interrupteur.spec.ts`).
- Aucun plafond de CRÉATIONS de fiches sur `POST /hubspot/deal-stage` : un changement d'étape en masse dans HubSpot (édition
  groupée de deals) crée une fiche par lead inconnu, borné seulement par la limite de contacts de l'offre ; le plafond
  horaire du runner borne les envois, pas les créations. À trancher avec Julien.
- Un numéro au format national sans indicatif reste lu comme français (`normalizePhone` en `FR`, comme avant le lot) :
  un lead belge saisi « 470 12 34 56 » dans HubSpot aurait une fiche au mauvais numéro. Seul le format international est
  sûr.
- L'API laisse créer ou allumer une automation « deal » ligne éteinte (seul l'écran la grise) ; elle ne part pas.

## 🟡 La case d'accord et la garde marketing des automations : ce qu'elles laissent (lot 3b du 2026-11-02)

- ✅ Le trou « campagne à scénario Service puis Marketing » est fermé le 2026-11-06 (plan
  `docs/superpowers/plans/2026-11-06-garde-marketing-campagne-scenario.md`, décision de Julien : la règle la moins
  stricte) : `campagne_scenario` passe en `accord_fiche_sauf_ouverture`, l'ouverture part à toute la liste, chaque modèle
  Marketing suivant exige `opted_in`. En production avec `945b9bf9`. Restes :
  - 🟠 **L'essai réel reste à faire** (reporté par Julien le 2026-11-06), tout est monté sur l'espace de test : le scénario
    « Essai garde marketing campagne (2026-11-06) » (`scn_by5p57_01M6R998D557BS0K479RNNN025`, Service à boutons
    `essai_proposition_tarifaire2`, puis Marketing `test_julien` sur « Recevoir mon devis ») et l'étiquette
    `essai-garde-marketing-20261106` sur les deux seules fiches visées, +33633921577 (`opted_in`) et +33672942994 (sans
    accord). Lancer une campagne de nature Service depuis la CONSOLE (pas `send_scenario_to_contact`, qui déclare
    l'accord), avec une valeur de repli pour `{{1}}` (la seconde fiche n'a pas de `prenom`), récapitulatif à 2
    destinataires. Attendu au clic : le Marketing pour la première seulement, la seconde close sans « À traiter ».
  - « Message et scénario » partage le type : le premier modèle de son scénario est exempté comme une ouverture alors
    que la campagne a déjà envoyé son propre modèle.
  - Une campagne simple (un modèle, sans scénario) cochée Service sur un modèle Marketing part toujours sans accord, et
    `campagne_bloc` (`/v1/sends`) reste `libre`. Comparer la catégorie cochée à celle de Meta à la création.
  - Une campagne qui ouvre par un « Aller à » vers un autre scénario : le saut hérite la garde sans l'exemption, donc
    l'ouverture du scénario d'arrivée est vérifiée.
  - Les parcours de campagne nés avant le déploiement ont `accord_marketing_exige = false` et finissent sans la garde.
  - Repli RCS vers WhatsApp incohérent : un modèle de repli derrière un RCS sauté tout de suite est exempté (liste du
    démarrage), le même derrière un RCS revenu « non joignable » est vérifié (`rcsUndeliverable`, puis `advance`). Sur
    une campagne cochée Service dont le repli est Marketing, l'audience du repli baisse : à trancher avec Julien.
  - `/v1/sends` vers un scénario part en `campagne_scenario` : la garde y vaut aussi, ni la doc de l'API ni la FAQ du
    plugin ne le disent encore.
- 🟡 **Test d'intégration instable** (vu le 2026-11-06 sur 9f275fc3, vert à la relance) : `tests/integration/stores.integration.test.ts:303`
  crée un contact `+3360000` suivi des 4 derniers chiffres de l'horloge, sans le supprimer, dans le tenant partagé du
  fichier ; une fois sur environ 3 300, il tombe sur `0700` à `0702`, que `fieldUsage` insère (23505). Lui donner un
  numéro hors de cette plage, ou le supprimer en fin de test.
- La garde ne couvre pas le bloc RCS (hors périmètre du plan). Les parcours d'automation déjà en cours au déploiement de
  0272 finissent sans elle (accepté).
- Un modèle Marketing refusé APRÈS un premier envoi parti dans la même liste laisse le parcours sur son repos, comme tout
  refus d'étape (`partis > 0`) : il n'est pas clos.

- Une fiche déjà d'accord garde sa source d'origine (`inchange`) : elle ne portera jamais `automation:<id>`. L'essai réel
  du plan (« sa fiche porte l'accord et sa source ») ne vaut que pour une fiche neuve ou sans consentement.
- Une automation « risque élevé » attestée écrit jusqu'à 200 accords par nuit et par espace (le seul déclencheur de masse).
- Les automations sans formulaire (webhook entrant, chaîne, publicité, widget) n'ont pas la case : la mettre dans l'écran
  des webhooks, ou faire valoir le clic sur une publicité comme accord, reste une question ouverte du cadrage.

## 🟡 Les scénarios par l'API : la suite de la v1 (spec `docs/superpowers/specs/2026-11-02-scenarios-api-design.md`)

- Blocs v2 : question à menu, étiquette et champ, opt-in et opt-out, attente, condition.
- Les sorties de l'agent IA (une suite par règle d'arrêt et pour le délai) ; une règle ajoutée à l'agent après
  l'écriture remonte aujourd'hui à l'équipe jusqu'au prochain remplacement.
- Les déclencheurs (mot-clé, étiquette posée, nouveau contact) et le répondeur par défaut en REST.
- La FAQ du plugin et la vitrine Développeurs : une entrée « Claude peut-il créer un parcours ? », écartée de la v1
  parce que toute entrée de FAQ s'écrit aussi sur la vitrine (accord de Julien d'abord).
- L'outil « Lancer un scénario » d'un agent IA (sa configuration) ne bloque pas la suppression d'un scénario, dans la
  console comme par l'API.
- La place des blocs : un remplacement (`PUT /v1/scenarios`, `update_scenario`) recalcule la position de chaque
  bloc (`poser`, `src/workflow/recette-graphe.ts`) et défait la mise en page faite dans la console (vu à l'essai
  réel du 2026-11-02, « plus tard »). Reprendre la position d'un bloc resté au même chemin avec le même type, depuis
  le brouillon s'il décrit la même recette, sinon depuis la version publiée.
- La phrase d'escalade de l'agent, encore jetée dans deux montages (relecture du correctif `brancheHumainMuette`,
  2026-11-02) : une sortie `humain` reliée à « Passer à un humain » (la console), et une recette jouée dans un espace où
  l'agent de Meta reprend après un parcours (`rendreApresParcours`). Dans les deux, le fil passe à l'équipe PENDANT la
  sortie, avant l'escalade, qui rend `false` : le tour jette la phrase comme une main perdue. Piste : que l'escalade
  dise que le fil a basculé à cause de SA sortie (`creerEscaladeVersHumain`), test sur le banc de
  `tests/repondeur-graphe.test.ts`.

## 🟡 Le mode répétition de l'envoi (décidé le 2026-10-31, « plus tard »)

- `dryRun: true` sur `POST /v1/sends` : tout vérifier (modèle approuvé, variables, consentement, fenêtre de 24 h,
  quota) et répondre ce qui partirait, sans rien envoyer à Meta. À ouvrir APRÈS la lecture de l'usage réel de l'API
  (clés créées, appels par jour). Une sandbox séparée et un rendu OpenAPI dans la console ont été écartés le même jour
  (plan `docs/superpowers/plans/2026-10-31-pages-api-mcp.md`).

## 🟡 Le répondeur par étage : le plan de sa lecture, à suivre (2026-10-31)

- 🟡 **`repondeurDeLaReponse` (`src/campaign/store.pg.ts`), lue par la remise de chaque message entrant** : en
  production le 2026-10-31, la base commence par `campaign_etages` filtré sur `repondeur is not null`, qu'elle lit en
  entier (45 lignes, 0,02 ms), et n'exécute rien d'autre tant qu'aucun étage ne désigne de répondeur (0,18 ms en
  tout). Quand la table comptera des milliers de lignes, relire ce plan ; si le balayage pèse, un index partiel
  `where repondeur is not null`, au prédicat mot pour mot celui de la requête.

## Le pixel Meta : la suite (plan `docs/superpowers/plans/2026-10-30-pixel-meta.md`, les trois lots en production)

- **La vitrine est allumée depuis le 2026-11-02** (pixel `430064039366684`, la bannière des cookies s'affiche).
  Julien a choisi d'allumer sans attendre la politique de cookies et de confidentialité de `www.messagingme.fr`, que
  Nawel met à jour : la bannière y renvoie, la page doit nommer le pixel de Meta et ses trois usages. La Conversions
  API est allumée aussi (DEPLOY.md). Restent l'essai réel 201 (vitrine, au téléphone aussi) et l'essai réel du plan
  (inscription avec la case).
- 🟡 **Ce que la relecture du lot 2 laisse** : `noterEnvoye` n'a pas de garde `statut = 'a_envoyer'` (un retrait pendant les 10 s d'un appel
  à Meta n'arrête pas l'envoi en vol) ; une devise hors EUR, USD, GBP fait perdre un `Subscribe` sur un simple `warn` ;
  rien ne borne l'attente de la réservation dans les chemins qui l'appellent (le même modèle que les e-mails).
- 🟡 **Ce que la relecture du lot 3 laisse** : la première preuve Google efface un accord donné à l'inscription par e-mail
  sans prévenir la personne (« Mon compte » dit alors « Rien n'est partagé »). Dans le sens prudent (rien ne part).
- 🟡 **Deux créations d'espace sans accord gardé** (relecture du 2026-12-23, rien ne part à tort) : une personne retirée de son
  dernier espace qui en recrée un a une identité ancienne, le serveur ne retient donc pas son accord alors que son navigateur
  l'écrit ; sur `/autoriser` avec un espace ouvert, une AUTRE adresse Google en crée un sans que la ligne s'affiche.

## 🟡 Les variables du bloc « Envoi template » : ce que la relecture laisse (2026-10-31)

- **Aucun e2e du panneau du bloc** (`template-node-variable-<n>`, « Texte fixe » puis sa saisie, « Reprendre les champs
  du template ») ni du pré-remplissage de l'étape Contenu par les choix du bloc : seules les fonctions pures sont testées.
- **Un outil qui changerait le `templateName` d'un bloc** (API, MCP) sans vider `variables` appliquerait les anciens
  choix, par position, au nouveau template. Aucun ne le fait aujourd'hui : seul le panneau change le template, et il vide.

## 🟡 La page développeurs : ce que la relecture laisse (2026-10-30)

- **La ligne « L'agent essayé sur une conversation fictive »** ne dit pas que chaque essai (`test_agent`) est débité du
  crédit IA, et refusé à solde épuisé.

## 🟡 Le numéro sans QR code : ce que l'alignement de la console et du plugin laisse (2026-10-30)

La console, le plugin 0.3.17, la FAQ, la doc MCP et la description de `start_whatsapp_connection` ne proposent plus la
voie par QR code (plan `docs/superpowers/plans/2026-10-30-tunnel-numero-console-plugin.md`). Restent :
- **Les espaces déjà reliés par QR code** : les courriels `application_appareil_retire` et `application_en_sommeil`
  (`src/emails-produit/catalogue.ts`) et la phrase d'un envoi refusé sur un compte endormi ou délié
  (`phraseApplicationIndisponible`, `src/application/envoi.ts`) disent encore « un nouveau lien, scanner le QR code »,
  quand Claude propose désormais de garder l'application par Meta. Et rien ne REFUSE la filière : `filiere: application`
  crée encore un lien (un plugin 0.3.16 pas mis à jour le propose toujours). La doc de l'API (`web/lib/api-champs.ts`,
  `api-exemples.ts`, `web/app/developers/api/messages/page.tsx`) décrit le comportement de ces numéros. À trancher avec
  Julien : réécrire ces textes et refuser la filière à un espace qui n'y est pas déjà, ou retirer la filière application
  tout entière (service `mba-application`, `src/application/`, page `/brancher` en QR code) une fois ces espaces passés
  par Meta. **Julien, 2026-10-31 : rien pour l'instant** (seuls des espaces de test sont concernés).

## 🟡 Les alertes de Santé : ce que le lot 4 de la refonte de /ops laisse (relecture du 2026-10-30)

- **La veille est aveugle quand elle serait la plus utile** : un signal illisible ne s'alerte pas (Cockpit muet n'est
  pas une panne), mais sous saturation du pool ce sont justement les lectures de la base qui tombent ; et un passage en
  échec ne laisse qu'une ligne de journal. À faire : après quelques passages illisibles de suite (le compte en base,
  puisque la copie qui juge change), un message « Santé : lecture impossible de X depuis 15 minutes ».
- **Deux veilles peuvent annoncer le même incident** : la veille de charge du worker (file en retard, base saturée) et
  la veille de Santé de l'API, chacune avec son délai. Décider, à l'usage, si l'une des deux doit se taire sur ces
  signaux.

## Le Crédit WhatsApp : la suite de notre côté, puis le partenaire (plan `docs/superpowers/plans/2026-10-30-credit-whatsapp-notre-cote.md`)

- Le lot 1 est en production depuis le 2026-10-31 (`247937c9`) : reste son essai réel par Julien (essai 204).
- Le lot 2 (l'achat, l'onglet, la reprise, les e-mails, Claude, les codes publics, les écarts 10 et 14) est en production
  depuis le 2026-11-01 (`22a5dd9f`) : reste son essai réel (essai 207), sur un espace de test passé en Business (toute
  Entreprise est désormais illimitée).
- 🔴 L'Entreprise illimitée et le suivi des crédits (décision de Julien du 2026-11-02, plan
  `docs/superpowers/plans/2026-11-02-entreprise-illimitee.md`) : lot A (le Crédit WhatsApp) en production le 2026-11-02
  (`2c4a3e2c`), son essai réel 208 à faire ; ses jaunes de relecture sont repris par le lot B. Le lot B (le Crédit IA
  illimité en Entreprise, avec son plafond de sécurité de 100 € par mois et par espace, confirmé par Julien) est en
  production le 2026-11-02 (migration 0268 seule, `5ae1999a`, puis le code, `3a9a5785`). Le lot C (les courbes des deux onglets, l'historique d'une Entreprise sans signe
  « moins », la vue « Crédits » de `/ops` avec le montant à facturer et la somme des plafonds face au budget Vercel, les
  jaunes de la relecture du lot B) est en production le 2026-11-02 (l'API `87200f37`, puis la console `0707133d`) ; ses
  neuf jaunes de relecture sont au plan, pour le prochain passage (le plus utile : le balayage horaire qui saute les
  alertes d'un espace dont la clé ne monte pas). Reste à publier le plugin 0.3.23 (refusé au mode automatique : Julien
  lance `gh workflow run plugin.yml --repo messagingme/messagingme-mba --ref main`). Après le lot A en production, une migration
  `apres` retirera `tenants.entreprise_open_bar_whatsapp`, que plus rien ne lit, en réécrivant dans le même commit les
  tests d'intégration qui l'écrivent encore (`offres.integration.test.ts`, `numero-delie.integration.test.ts`).
- 🔴 Le budget d'équipe de la passerelle d'IA chez Vercel est resté à 100 $ par mois : le lot B s'est déployé sans
  l'attendre, décision de Julien du 2026-11-02 (« on n'a pas encore de client »). Une Entreprise qui s'emballe jusqu'à son
  plafond de 100 € le vide à elle seule et coupe l'IA de tous les clients. À relever chez Vercel au-dessus de la somme
  des plafonds des Entreprises qui ont une clé (trois, donc au moins 300 $ ; chaque Entreprise qui ouvre une clé ajoute
  environ 100 $) avant que des Entreprises consomment vraiment ; la jauge le relit (`lireConsommationEquipe`).
- 🟡 La FAQ du plugin (`src/aide/faq.ts`, « Mon agent IA ne répond plus ») dit encore « le crédit IA est épuisé :
  get_credit, puis buy_credit » sans l'exception de l'Entreprise : elle est PUBLIÉE sur la page Développeurs de la vitrine
  (deux langues), donc elle attend la même décision que les fiches publiques ci-dessous. La fiche de mise en service du
  plugin, elle, documente `plafond_ia_atteint` et `credit_illimite` (lot C, plugin 0.3.23).
- 🟡 Dire l'illimité de l'Entreprise sur la vitrine ? Les fiches publiques « Construire un agent IA » et « Choisir mon
  offre » décrivent le crédit prépayé sans parler de l'Entreprise (relues au lot B, laissées telles quelles : un
  changement de la face publique attend le oui de Julien). La fiche « Recharger le crédit IA », de la console, le dit.
- Les jaunes de la relecture du lot 2 sont faits (2026-11-02) : la relecture du lot 3 les couvre.
- 🟡 La grille de Meta change au 1er de chaque trimestre (la prochaine le 2027-01-01, annoncée un mois avant). Le fichier
  « Tarifs en EUR » de Meta est un xlsx, alors que `/ops` attend un csv, et son titre « Authentication-International »
  tient sur deux lignes dans sa case : celle du 2026-10-01 a été convertie (`docs/prive/credit-whatsapp/xlsx-vers-csv.cjs`)
  et chargée par le vrai magasin. À faire avant le 2027-01-01 : que `/ops` lise le xlsx de Meta tel quel, ou que le
  lecteur accepte une case sur deux lignes et un prix en notation scientifique.
- Le lot D du plan `2026-11-03-credit-whatsapp-fiabilite.md` (quatre rouges du calcul fermés, la grille de Meta prix par
  prix et les numéros d'un espace dans `/ops`) est en production le 2026-11-03 (l'API `0ad1d4c9`, la console
  `05cbbac3`) ; son essai réel 211 est fait, sauf le coût de Meta de la demi-heure à relire et un clic de Julien dans
  `/ops`. Ses jaunes du serveur sont fermés avec ceux du lot E (migration 0275), sauf `arreter` et `retirer` qui visent
  le numéro et non la ligne qui le couvre, repris avec l'option du lot 4.
- Lot 3 (lot E du plan `2026-11-03-credit-whatsapp-fiabilite.md`) : la régularisation sur les VOLUMES de Meta, EN
  PRODUCTION le 2026-11-03 (`b13a3425`, migration 0274, tâche horaire du worker), son essai réel 212 en cours (à relire le
  2026-11-04). Ses trois jaunes d'avant un prépayé (le gel d'une provision comptée, l'offre et la commission du jour,
  l'e-mail « crédit bas » après une régularisation) sont fermés et en production le même soir (la 0275 seule,
  `a05c7090`, puis le code, `77a1011f`). 🟡 Restent : la
  consommation WhatsApp de `/ops` et la courbe d'une Entreprise ignorent l'écart (« à facturer » l'inclut ; facturer un
  mois après le 2 à 2 h), et `nosDemiHeures` relit 33 jours de provisions par espace et par heure. Elle ferme les rouges
  restants de la relecture du 2026-11-02 (provision en doute, wamid jamais
  rattaché, ajustement perdu, message jamais livré, rejeu sur délai). Restent hors d'elle, écrits au plan : les paliers de
  volume (seul le palier 0 est chargé), l'e-mail au client sur des envois hors Messaging Me (avant l'ouverture), les
  réponses de l'agent de Meta. Son essai réel : la SANDBOX sur la ligne
  une demi-journée, la régularisation du lendemain relue en base.
- **La ligne de crédit prise à la connexion** (révision du 2026-11-04, plan `2026-11-04-credit-whatsapp-ligne-a-la-connexion.md`) :
  lot A, le serveur, en production le 2026-11-05 (`5aca4c54`, la 0278 relue en base) ; A5 (la console et les cinq
  jaunes du lot A) en production le 2026-11-06 (`6bfa5f37`), ses seize jaunes au plan (§ « La relecture du lot A5 »),
  relus avec le lot B ; l'essai réel 219 à faire ; le lot B (« Qui paie vos messages à Meta ? » : l'état de la ligne,
  les cartes de Connecter WhatsApp et de l'Accueil, la question du guide sur la vitrine et dans le plugin 0.3.27) en
  production le 2026-11-06 (l'API `2f0b000a`, la console et la vitrine poussées après), ses treize jaunes au plan
  (§ « La relecture du lot B »), dont 1, 3 et 11 à fermer avant la vente, et sa voie du Crédit WhatsApp sans
  l'application (textes validés, au plan) à poser à l'ouverture de la vente ; l'essai réel 225 à faire ;
  le lot C (la conversion et l'arrêt dits au client : les e-mails, le bandeau en vente, l'onglet de l'option arrêtée,
  ce que dit Claude ; la fiche « Connecter mon numéro WhatsApp » et la FAQ du plugin 0.3.28 ; les jaunes du lot B sauf
  5a et 6, reportés au lot D) en production le 2026-11-06 (`631c9cb9`), ses treize jaunes au plan (§ « La relecture du
  lot C ») : le lot de suite (1, 3, 6, 7, 8, 9, 12 et 13 : la conversion bornée à son moment, le verrou de l'option, le
  bandeau gardé par l'onglet) en production le 2026-11-07 (`67aa1324`) ; le lot C5 (2, 4, 5 et 11,
  décisions de Julien du 2026-11-09) en production le 2026-11-09 (`5427ec44`), ses dix jaunes au plan (§ « La relecture du lot C5 »)
  fermés par le lot C6 sauf le 10 (`f5a6b3cd`, en production le 2026-11-09 avec le lot E), ses huit jaunes au plan
  (§ « La relecture du lot C6 ») ; reste 10, à l'ouverture de la vente ; l'essai réel 231 à faire ; « il se prend sur demande » de la
  fiche « Connecter mon numéro WhatsApp » et de la FAQ repris le 2026-11-11 (3v-2a) ; le lot E (la
  fenêtre du partenaire, « Connecter sans carte chez Meta », plan `2026-11-09-credit-whatsapp-fenetre-du-partenaire.md`)
  en production le 2026-11-09 (`01cf6682`), `META_SOLUTION_ID` posée le même jour (une Entreprise de test la voit,
  mesuré) : onze jaunes à son plan ; le lot de suite E4 (jaunes 5, 6, 9 et 10) en production le même jour (`39ecffac`),
  ses six jaunes au plan ; l'essai 236 fait en partie (le partage avec le partenaire, sa ligne PAS attachée d'office :
  Julien la lui demande ; l'alerte de la connexion jamais reçue), d'où le lot E5 (jaunes 1 à 4 du lot E et 1, 3, 4, 5
  de E4 : la marque de l'attente en base, migration 0285, l'Entreprise en attente, les alertes) en production le même
  jour (`2d9943e8`, un rouge de sa relecture corrigé avant), ses huit jaunes fermés par le lot E6 (`70a9f649`, en
  production le 2026-11-10 : la ligne se pose APRÈS l'attache du partenaire, décision de Julien ; la liste « En attente
  de leur ligne » dans `/ops`, d'où le geste ne dépend plus de Telegram), ses sept jaunes fermés par le lot E7
  (`1f46258b`, en production le 2026-11-10 : « Ne pas poser » dans la liste de `/ops`, l'Entreprise en attente avant ses
  lignes, la ligne arrêtée et l'autre espace nommé), ses sept jaunes au plan (§ « La relecture du lot E7 ») ; reste le 8
  à Julien ; puis le lot D (passage du numéro de l'essai, après l'essai réel du partage). La vente attend D0. 🔴 Le
  découpage de la vente en libre-service (lot 3v, décisions de Julien du 2026-11-10, spec de l'aide à la connexion) : ce
  chantier porte le serveur (la règle de l'essai, la pose automatique une fois l'attache du partenaire PROUVÉE, la
  fenêtre du numéro fourni, la liste avant le prix), la session de l'aide à la connexion l'arbre. V1 (la règle de
  l'essai : un espace Pro en essai prend l'option et lit `a_prendre`, `option.prisePossible` dans la vue) EN PRODUCTION
  le 2026-11-10 (`ea6979ff`, run 42826757148) ; relu sans rouge, six jaunes au plan
  `2026-11-10-credit-whatsapp-vente-libre-service.md`, dont trois préalables au prix (V4 : la console qui lit
  `prisePossible`, le numéro d'essai déjà connecté, l'e-mail du paiement refusé de la formule Pro). V2 (le numéro fourni
  par la fenêtre, rien à corriger côté serveur ; les jaunes 1, 5 et 6 de V1) EN PRODUCTION le 2026-11-10 (`c7ab5b51`,
  emporté par le déploiement `1b9a9a23` de l'Inbox HubSpot) ; V5 (les jaunes de E7 et de V2) EN PRODUCTION le même jour
  (`7c81f9ba`, run 42874666331) ; la console qui lit `prisePossible` livrée par l'arbre (`a830bece`) ; V6 (les neuf
  jaunes de V5) EN PRODUCTION le même soir (`731487eb`, run 42885204406) ; V7 à V9 (les jaunes de V6, V7 et V8) EN
  PRODUCTION ensemble le 2026-11-11 (`baa1f16e`, run 42983102680, avec le lot 4a-3 de l'aide). Décisions de Julien du
  2026-11-11 : le texte de l'e-mail du paiement refusé de la formule Pro avec l'option est validé, et un numéro en
  coexistence n'entre pas dans la liste de `/ops` (l'alerte suffit). V10 (les jaunes de V9) et V11 (cet e-mail, la phrase
  de l'alerte en coexistence, les jaunes de V10) EN PRODUCTION le 2026-11-11 (`111239c5`, run 42993667539) ; V12 et V13
  (l'e-mail du Pro seulement à un espace en Pro, l'offre lue sans cache, l'alerte Telegram vraie pour toute offre)
  poussés (`0b1cd733`), à déployer avec le prochain. 🔴 Décision du 2026-11-11 (Julien : « c'est interminable ») : PLUS
  DE LOT DE JAUNES ; les jaunes d'une relecture vont ici, et partent avec le prochain lot de fonctionnalité. 🟢 **LA VENTE
  EST OUVERTE le 2026-11-11** (`STRIPE_PRIX_OPTION_WA` posé par Julien, l'attache du partenaire tenue pour acquise).
  V3 (la ligne posée à la connexion par la fenêtre, interrupteur `CREDIT_WA_POSE_AUTOMATIQUE`) et la reconnexion du
  numéro de l'essai par l'onglet (« V4, suite ») EN PRODUCTION le 2026-11-11 (`87217294`, run 43020409536, avec V12 et
  V13). L'attache par l'API du partenaire EN PRODUCTION le 2026-11-12 (`787a4bbf`, run 43193703030, avec le correctif
  des deux rouges de sa relecture) ; essai réel 253 fait le même jour (retrait et repose relus chez le partenaire, un
  modèle payant livré, et Meta affiche la ligne du partenaire comme moyen de paiement du compte). Restent : l'essai réel
  de bout en bout par Julien (prendre l'option, connecter par la fenêtre, la ligne posée seule, un modèle payant débité
  du crédit prépayé d'un Pro). La fiche publique « Payer ses
  messages sans carte chez Meta » et la ligne de la vitrine sont en ligne (lot 3v-2d de la session de l'aide, 2026-11-11).
- ✅ **Fermés par l'attache par l'API du partenaire** (plan `2026-11-12-credit-whatsapp-attache-par-l-api.md`) : la
  ligne posée sans preuve de l'attache (V3, jaune 1 ; reconnexion, jaune 1 : l'attache est désormais faite et VÉRIFIÉE
  avant notre pose, et l'essai 253 a montré chez Meta la ligne du partenaire à la place de la carte), l'alerte de repli qui disait d'attendre
  l'attache (V3, jaune 2), `parLaLigne` qui posait sur un compte peut-être non partagé (V3, jaune 5 : l'attache échoue
  sur un compte que la solution ne partage pas, et rien n'est posé), la fin de fenêtre perdue qui laissait la ligne du
  partenaire payer sans provision (reconnexion, jaune 2 : elle ne s'attache plus qu'à notre pose).
- 🟡 **Les jaunes de la relecture de l'attache par l'API (2026-11-12 ; ses deux rouges corrigés, le jaune 3, 502 masqué
  par Cloudflare, avec eux)** :
  - le cycle (`attache.ts`) : la reprise relance notre ligne AVANT de rattacher la sienne (en panne du partenaire, notre
    ligne court sans la sienne : rattacher d'abord, ou ré-arrêter celle qui ne se rattache pas) ; rien ne sérialise la
    fin et la reprise d'un espace (un DELETE lent arrivé après le rattachement) ; l'alerte dit « la reposer dans /ops »,
    qui répond « déjà sur la ligne » ; `n === 0` ne retente jamais un retrait manqué par un processus tué ;
  - les délais : jusqu'à 60 s par compte (PUT puis GET) dans `/embedded-signup/complete` où le client attend, dans le
    webhook de Stripe (k comptes à la reprise, puis le 524 de Cloudflare à 100 s) et sous le verrou de fin de droit
    (180 s) : les sortir de la requête par `travauxEnVol.suivre` ;
  - textes restés sur l'attache MANUELLE : les cas `sans_droit`, `sans_numero`, `couvert_arrete`, `autre_espace` et
    `deja_couvert` de `fenetre-partenaire.ts` (« demander au partenaire d'attacher, de détacher ») ; le 409 de « Ne pas
    poser » et sa phrase « une fois la ligne du partenaire détachée » (`ops-credit-whatsapp.ts`) ; l'aide de la liste
    (`OpsCreditWhatsappCard.tsx`) ; `lignes.pg.ts` (« paie encore chez Meta ») ; la JSDoc de `depsPoseDeLaLigne`
    restée au-dessus de `attacheLigne` (`src/index.ts`) ;
  - hors du lot : la suppression d'un espace efface nos lignes sans retirer l'attache ; les lignes posées par V3 depuis
    le 2026-11-11 ne sont ni vérifiées ni rattachées ; une ligne sans `waba_id` est sautée en silence au retrait et à la
    fin.
- 🟡 **Les jaunes de la relecture du correctif « une attache refusée se relit » (2026-11-13, `17f0d54b`, aucun rouge)** :
  - un refus relu attaché pose la nôtre SANS rien journaliser : c'est pourtant l'occurrence qui dirait si le `GET` du
    partenaire lit Meta (et une carte en place lue « attachée » ferait payer deux fois le client). Journaliser en `warn`
    tout refus relu attaché ; pour `MoyenDePaiementEnPlace`, une alerte unique « vérifier Billing & payments » ; demander
    au partenaire ce que lit son `GET` (Julien) ;
  - tests manquants : le second `PUT` en panne ordinaire (gestes `attacher, verifier, retirer, attacher, retirer` et
    « son attache éventuelle est retirée » : une mutation qui le faisait passer pour `MoyenDePaiementEnPlace` survit),
    le retrait qui lève dans la branche, `MoyenDePaiementEnPlace` avec relecture en panne ;
  - la reprise de l'option hérite du retrait et du second essai alors que NOTRE ligne est déjà relancée : sur
    `MoyenDePaiementEnPlace` avec relecture en panne, ne rien retirer ni réessayer (erreur ordinaire, qui garde la
    cause) ; le dire dans `documentation.md` (§ la reprise) ;
  - le second `PUT` part aussitôt après le retrait, et le 422 renvoie à « Billing & payments » même quand le retrait
    vient de rendre `retiree` (le jour de l'essai 258, le `PUT` qui a marché est venu 7 minutes après) : porter
    `retrait` dans l'erreur, et dire alors « reposer dans /ops dans quelques minutes » ;
  - un retrait qui lève dans la branche remplace la cause « already using a payment method », et le journal ne
    s'écrit pas (ni `tenantId`) : `try/catch` autour du retrait, une erreur ordinaire qui garde les deux causes ;
  - les délais de `/embedded-signup/complete` s'allongent (refus ordinaire : 90 s au pire au lieu de 60 s, puis le 524
    de Cloudflare à 100 s) : un délai court (10 s) pour la relecture, ou la pose hors de la requête (jaune des délais
    ci-dessus) ;
  - doc : l'en-tête de `pose.ts` dit encore qu'une attache refusée se retire toujours ; `documentation.md` garde « elle
    ne s'attache jamais d'elle-même (essai réel 236) » alors que la fenêtre a peut-être posé la ligne à l'essai 258 ;
    l'identifiant du compte de test dans les tests de l'attache (`W`) serait plus propre fictif.
- 🟡 **Les jaunes de la relecture de V3 (2026-11-11, aucun rouge)** :
  - une connexion interrompue après l'enregistrement du jeton laisse un numéro relié, marqué, jamais posé : le dire dans
    l'alerte d'interruption (poser vite), ou poser aussi sur ce chemin ;
  - `tests/credit-whatsapp-fenetre-partenaire.test.ts` ne tient pas « seulement à poser » : ajouter `sans_droit`,
    `fermee`, `illisible`, `autre_espace`, `couvert_arrete` avec `pose: { auto: true }` et `poses` vide ;
  - la ligne posée, la garde refuse tout envoi à solde nul, réponses de service comprises : la console après connexion et
    la skill `mise-en-service` doivent pousser la recharge avant l'essai depuis un téléphone ;
  - textes qui décrivent encore la pose manuelle : `QuiRegleMeta.tsx` (« sous 24 h ouvrées », validés, bornent),
    `features.md`, l'alerte Stripe (`traitement-abonnements.ts`, « ligne à poser sous 24 h ouvrées »), les commentaires
    de `embedded-signup.ts`, la JSDoc de `texteDeConnexion` et de `marquer`, l'aide de la liste de `/ops`
    (`OpsCreditWhatsappCard.tsx`) ;
  - le levier d'urgence n'accepte que `false` exact : normaliser (`trim().toLowerCase()`, `0`) ou journaliser au démarrage
    l'état lu ;
  - la pose automatique n'écrit rien au journal de l'espace (`ops.ligne_credit_posee` n'est écrit que par `/ops`), le
    journal `ops_ligne_credit_reprise_impossible` garde son préfixe `ops_`, une alerte « posée » perdue se journalise en
    `a_poser`, et un repli après « déjà sur la ligne » marque un numéro qui a sa ligne ;
  - `get_setup_state` tait `carte_meta_a_regler` en `en_attente` : le numéro de l'essai reste payé par sa carte jusqu'à
    sa reconnexion, Claude ne dit pas de le reconnecter.
- 🟡 **Ce qui reste des relectures des deux reconnexions (2026-11-11 et 2026-11-12), retirées le 2026-11-13** :
  - `messageSecondNumero` (`src/account/connexion-numero.ts`) tutoie le client, sous le bouton de la console ;
  - la carte connectée promet « sous 24 h ouvrées » à un numéro délié, que la pose refusera toujours (la
    coexistence lit désormais `NUMERO_AVEC_CARTE`).
- 🟡 **Les jaunes laissés du lot 3v (relectures de V11 et V13, 2026-11-11)** :
  - l'alerte Telegram « Pro terminé (impayé|résiliation) … L'espace revient en Free » (`src/stripe/traitement-abonnements.ts`)
    est fausse pour une Entreprise ou un Business qui garde un Pro : la même tournure que l'alerte du renouvellement
    échoué, ou l'offre relue (`surFinDuPro` la lit déjà sans cache) ;
  - l'alerte du renouvellement échoué est statique : nommer l'offre lue, au lieu de laisser Julien la chercher ;
  - le commentaire « Les admins d'abord » du banc de `tests/socle.test.ts` justifie un ordre qui ne compte plus ;
  - la fiche « Les e-mails que Messaging Me vous envoie » et `features.md` ne citent ni l'e-mail du paiement refusé de
    l'option elle-même (`paiement_refuse_option_wa`) ni l'exclusion de l'Entreprise et du Business (avec le prochain
    `aide:charger`).
- Lot 4 (plan `2026-11-03-credit-whatsapp-lot-4.md`, décisions de Julien du 2026-11-03 : une place est un numéro, une
  pose `/ops` d'un Pro ou d'un Business exige une place payée sauf forcée). 4a, l'option, EN PRODUCTION le 2026-11-04
  (`00057374`) : la migration 0276, le serveur (magasin, places dans la garde, webhook, fin de droit, pose `/ops`, routes
  de l'onglet) et les écrans (l'onglet, la pose forcée de `/ops`) ; le rouge de sa relecture corrigé (la fin de l'option d'une Entreprise n'arrête plus ses
  lignes), comme celui de la relecture des écrans (l'option payée pas encore arrivée ne se reprend plus). Les quatre
  jaunes à fermer avant l'ouverture de la vente sont écrits et vérifiés le 2026-11-04 (une option reprise relance ses
  lignes, les pauses faute de place se lèvent et le refus dit sa raison, les cas acquittés sans trace alertent et un
  impayé abandonné est résilié chez Stripe, le message d'un prorata impayé ne fait plus payer deux fois), relus sans
  rouge. Les quatre jaunes de cette relecture à fermer AVANT le prix le sont aussi (2026-11-04 : la relance relit le
  droit et se refait au rejeu, une facture payée d'une option finie alerte, le catalogue public dit le geste d'une place
  manquante), comme la levée non bloquante de `/ops`. 🟡 Reste, à Julien s'il le veut : borner par l'âge de la pause une
  campagne qui repart d'elle-même à une option reprise (plan § « La relecture des jaunes d'avant la vente », jaune 4).
  La relecture de ce correctif (sans rouge) en laissait six : les trois d'AVANT le prix sont fermés le 2026-11-04 (une
  seule consigne pour une option payée sans droit, « remboursement à décider » ; un e-mail sans promesse à ses admins,
  décision de Julien ; une facture « à rembourser » seulement réglée après la fin de l'option ; le catalogue anglais cite
  le début du message français). 🟡 Les trois autres attendent au plan (§ « La relecture des derniers jaunes d'avant la
  vente » : la relance non atomique avec le droit, la relance au rejeu qui ne tient que par la session, la levée ratée
  de `/ops` sans alerte). 🟡 La relecture de ce dernier correctif (`624843bc`, sans rouge) en laisse sept, dont deux AVANT
  le prix, fermés le 2026-11-04 (l'e-mail ne part qu'une fois la résiliation faite chez Stripe, une panne passagère d'une
  option payée sans droit se rejoue ; la consigne de remboursement part avant d'écrire la fin). Les cinq autres attendent
  au plan (§ « La relecture du correctif des derniers jaunes »). 🟡 La relecture de ce correctif (`7411f866`, sans rouge)
  en laisse six, dont trois AVANT le prix, fermés le 2026-11-09 avec 5 et 6 (§ C5 du plan de la ligne à la connexion,
  `5427ec44`) : une panne passagère alors que Stripe a bien résilié perd l'e-mail et la
  consigne (régression), la consigne en double quand la session et la facture arrivent ensemble, un 500 de Stripe gardé
  24 h par la clé d'idempotence (plan § « La relecture du correctif de l'e-mail sans droit »).
  Les autres jaunes, au plan (§ « La relecture du lot 4a » et
  § « La relecture des écrans du lot 4a-2 »). À Julien : un retrait de place vaut tout
  de suite (comme les sièges du Pro), la spec disait en fin de période. 4b, la recharge automatique, ensuite. 🔴 Avant
  d'ouvrir la vente, à Julien : le prix `STRIPE_PRIX_OPTION_WA` (le poser ouvre l'onglet à TOUS les Pro et Business),
  la modification de quantité laissée FERMÉE pour l'option dans le portail client de Stripe (sinon une place s'ajoute
  sans payer d'abord), la clé restreinte de Stripe élargie aux factures en écriture (4b), les secrets Stripe dans
  l'environnement du worker (4b).
- 🟡 Le compte WhatsApp de Spareka ne se lit plus chez Meta (code 100 sur `pricing_analytics`, avec son jeton comme avec le
  nôtre, relevé le 2026-11-03) : compte retiré ou partage révoqué ? À regarder avant qu'il ne serve.
- Lot 5, avec le partenaire : l'Embedded Signup sur sa ligne de crédit (rien ne lui est écrit sans Julien) ; et, à
  l'ouverture, ce que le lot 2 lui a laissé (écarts 4 et 5 du lot 2) : le prix en euros du récapitulatif d'une campagne,
  les cartes de coût lues dans les provisions, la FAQ du plugin, la vitrine, et les fiches de
  l'offre et des e-mails.

## 🟡 Le chiffre d'affaires attribué : ce que la v1 laisse (spec du 2026-10-28)

Spec `docs/superpowers/specs/2026-10-28-revenus-attribues-design.md`, section « Hors du chantier ».
- **Déduire les remboursements et les annulations** (`refunds/create`, `orders/cancelled`, à réabonner pour chaque
  boutique déjà branchée) : la v1 affiche un chiffre brut.
- **Le détail par scénario** : `conversation_messages` ne dit pas quel scénario a envoyé ; il faut écrire son
  identifiant sur chaque message sortant. Les scénarios comptent en bloc en v1.
- **Le ROAS** (chiffre sur coût Meta) et une colonne de chiffre d'affaires dans la liste des campagnes.
- **Les boutiques hors Shopify** : une route d'API « déclarer une commande » (numéro, montant, devise), pour
  PrestaShop, WooCommerce ou un site maison.
- **Relire l'historique au branchement** (60 jours, la limite de `read_orders`).
- 🟡 **Les restes de la relecture du lot 1 (2026-10-28)** :
  - un index partiel sur `ventes_attribuees.campaign_id` (clé étrangère `on delete set null`) : la suppression d'un
    espace cascade ses campagnes, une ligne par message Shopify, et chacune balaierait la table ; migration à part ;
  - un `POST /v1/sends` qui vise un scénario écrit ses messages en origine `scenario` : ils deviennent des touches
    « scénario », alors que l'API n'est jamais une source ;
  - le crédit « scénario lancé par une campagne » prend n'importe quelle campagne à scénario de la fenêtre, pas
    forcément celle qui l'a lancé ; une campagne « message et scénario » compte même seulement partie ;
  - en filière application, une relance qui part en file (`en_file`) ne passe pas par le compteur (sans effet tant
    que la porte refuse tout texte Shopify) ;
  - courses improbables : une vente insérée pendant la purge de sa fiche garde son numéro ; un `orders/paid` rejoué
    après une anonymisation réinsère la vente.
- 🟡 **Les restes de la relecture du lot 6, la preuve par UTM (2026-10-28)** :
  - le coût chez Shopify : une relecture est programmée pour toute commande payée d'une fiche connue, même sans aucun
    modèle reçu (vérifier d'abord en base une touche à modèle), chaque relecture redemande un jeton (le garder par
    espace), et un 429 du point de jeton tombe en `identifiants`, donc en abandon silencieux (le traiter en passager) ;
  - chaque livraison d'`orders/paid` (doublon, réessai après un 503) relance une chaîne de relecture, bornée et
    idempotente : ne pas programmer quand `enregistrer` rend `deja` ;
  - un enfilement en échec se journalise sous `shopify_attribution_en_echec` alors que la vente est enregistrée ; au-delà
    du budget de 1,5 s, l'attribution continue détachée, sans suivi par `enVol` ;
  - le corps d'une réponse non 200 de Shopify n'est pas annulé (`res.body?.cancel()`) ;
  - import circulaire `attribution.ts` et `preuve-utm.ts` (sans effet, les valeurs ne servent que dans des fonctions) ;
  - le job porte l'identifiant de commande et de fiche, gardé 7 jours dans les tables de pg-boss (comme les jobs
    `webhook`) : ni la purge ni `customers/redact` n'y touchent ;
  - un `?redirect=` de Shopify (lien de remise) garde-t-il nos UTM ? Non mesuré.
- 🟡 **Les restes des deux relectures du lot 2, la lecture du chiffre (2026-10-30)** :
  - les quatre lectures de `lireChiffre` ne partagent pas un instantané : un `orders/paid` entre deux peut décaler
    totaux et sources le temps d'un rechargement ; `etatShopify` paie deux regroupements de ventes inutiles pour ses
    paniers ; `choisirSource` (lot 1) n'exige pas `relanceLe < payeeLe` ;
  - console : le cache de la boutique (`BOUTIQUE_PAR_ESPACE`) garde aussi « aucune », donc une boutique branchée en cours
    de session n'apparaît dans Quantitatif qu'au rechargement ; face à une API plus ancienne (retour arrière), la carte
    Shopify affirme « 0 relances parties, 0 récupérés » ; la note des paniers n'explique qu'un sens de l'écart de date ;
    les pluriels (« 1 commandes ») ; la fiche « me repérer dans la console » ne liste ni Performance ni Shopify.
- 🟡 **Hors lot, vu par la relecture du lot 6** : une destination de lien tracé qui porte un caractère hors latin-1 (`€`,
  un emoji) fait lever `ERR_INVALID_CHAR` sur l'en-tête `location`, donc une 500, pour un espace SANS boutique branchée
  (avec boutique, le passage par `URL` l'encode).

## 🟡 Le MCP face à Wax et Kanal : ce qui manque encore (2026-10-28)

Comparaison complète dans `docs/prive/MARCHE-SHOPIFY-2026-10-23.md` (hors dépôt). Le chiffre d'affaires attribué, le
premier manque, est livré et essayé le 2026-10-31 (`get_revenue_stats`, Quantitatif > Shopify). Les segments sur les
commandes, le pays et l'activité sont livrés le 2026-11-03 (spec `2026-10-31-segments-commandes-pays-activite-design.md`) ;
leurs suites :
- le rattrapage de l'historique des commandes lu chez Shopify (aujourd'hui, le suivi complet commence au déploiement ou au
  branchement ; `read_orders` ne rend que 60 jours sans un accès étendu) ;
- les remboursements et annulations déduits dans les SEGMENTS : fermé par Julien le 2026-11-27 (question 5 de la spec
  des segments Shopify), à rouvrir si un client le demande ;
- l'inactivité dans `prepare_contacts_deletion` (la colonne existe ; un effacement est irréversible et ouvert à la Free,
  l'activité d'avant le 2026-11-03 n'est complète que par les messages alors conservés et les clics) ;
- un sélecteur de pays dans la console (aujourd'hui « Téléphone commence par ») ;
- **les commandes des boutiques hors Shopify** (WooCommerce, PrestaShop, site maison) : une route d'API « commande
  payée » (téléphone, montant, devise, date) qui remplit `shopify_commandes` (ou sa généralisation) ; les critères de
  commande, et peut-être le chiffre d'affaires attribué, marcheraient alors pour tous. À cadrer : authentification,
  doublons, effacement RGPD des commandes d'une personne, ce que voit un espace qui a les deux sources ;
- 🟡 relecture du lot : une expédition d'une commande jamais vue payée (paiement à la livraison, commande payée avant le
  2026-11-03) crée une ligne comptée comme commande payée, datée de l'expédition ;
- 🟡 relecture du refus des clés MCP inconnues (2026-11-04) : le contrôle passe après les lectures des rappels du numéro
  et les portes d'offre et de filière (`src/mcp/serveur.ts`), donc un appel mal formé coûte deux lectures et, hors offre,
  reçoit le refus d'offre ; le placer avant les rappels. Une clé en trop DANS un objet (`analysis[]`, `variables[]`,
  `fiches[]`) est encore jetée sans le dire. `buy_credit` refuse `credit` quand le Crédit WhatsApp n'est pas en vente sur
  l'instance (voulu : non annoncé), et la phrase générique y parle d'une liste périmée.

Restent, dans l'ordre proposé :
2. **Une automatisation créée en brouillon par l'assistant**, activée dans la console (Wax et Kanal le font ; la
   relance de panier Shopify couvre déjà leur phrase de démo).
3. **Plusieurs espaces sous une seule autorisation**, pour les agences et les intégrateurs (Wax) ; touche l'isolation
   entre espaces.
4. **Importer une liste de numéros dans une étiquette** (Kanal) ; un numéro importé n'a pas de consentement marketing,
   et le schéma de l'outil doit l'annoncer.
5. **Le modèle en carrousel** (Wax seul).

## L'offre Business, lots 2 et 3 (spec `docs/superpowers/specs/2026-10-27-offre-business-design.md`)

La vitrine les dit déjà inclus dans le Business, sans « bientôt » (décision de Julien du 2026-10-27) : chaque jour sans
eux est une promesse publique en attente.

- **Lot 2, ce qui reste** (HubSpot, l'analyse des conversations et « Mes tableaux » sont ouverts depuis le 2026-12-24) : le
  plafond mensuel de l'analyse d'une Entreprise, qui reste sur notre clé (choix de la spec : 10 000 par espace, réglable).
- **L'analyse d'une conversation, ce qui reste de la relecture du 2026-12-24** (le refus durable du modèle et l'espace
  redescendu sont corrigés le 2026-12-27) : une conversation dont le numéro change de groupe pendant un repêchage peut
  s'analyser, donc se débiter, deux fois ; la garde `analyse_avancee` du worker n'a pas de test.
- **Le clic à la souris sur « Outils MCP »** d'une carte au survol pose le focus dans un bloc `aria-hidden` (les cinq outils
  HubSpot ouverts à la console s'annoncent « Business » dans `tools/list` depuis le 2026-12-27).
- **L'analyse sur un modèle plus récent et moins cher** (relevé le 2026-12-24) : elle tourne sur Claude Haiku 4.5 ; un
  modèle plus récent d'Anthropic coûte nettement moins par jeton. À comparer sur de vraies conversations avant de changer
  `LLM_MODEL`, son prix ajouté d'abord à `src/analysis/cout.ts`.
- **Lot 3, l'e-mail aller-retour** : construit le 2026-12-27 (plan `docs/superpowers/plans/2026-12-27-email-aller-retour.md`).
  Essai réel passé le 2026-12-28 (journal), ce qu'il a laissé dans « L'e-mail aller-retour : laissé hors du lot », plus haut.
- **La réserve de numéros fournis, les jaunes de la relecture du 2026-10-28** (plan
  `docs/superpowers/plans/2026-10-28-reserve-numeros-ailleurs.md`) : (1) `libres` du GET de `/ops` filtre le résultat de
  `lister` quand `compterLibres` porte le même prédicat en SQL : faire lire `compterLibres` par la route, ou un test de
  parité ; (2) le `or` de deux `exists` corrélés balaie `phone_numbers` avec `regexp_replace` par numéro libre, sans
  conséquence aujourd'hui, à décorréler si le parc grossit ; (3) deux cas de test : `lister` rend `ailleurs` nul pour
  un numéro ATTRIBUÉ aussi présent dans `phone_numbers`, et le 409 de la sortie n'écrit aucune ligne de journal.
- **Un geste de `/ops` échoué ne se rejoue pas seul** (jaune 13 de la relecture de A) : une route qui rejoue le seul geste
  échoué, si l'essai réel en montre le besoin.

## 🟡 L'inscription par e-mail prouvée par un lien : ce que le lot laisse (2026-11-05)

Lot identité B (journal du 2026-11-05). Rien ne bloque.

- **Un sous-domaine d'envoi pour les e-mails qu'un anonyme déclenche** (le lien d'inscription), distinct de celui de
  la réinitialisation, des invitations et des e-mails du produit, et un lien « Je n'ai rien demandé » dans l'e-mail,
  qui suspendrait 30 jours les envois vers l'adresse. Décision de Julien : au backlog, l'étiquette et le suivi des
  rebonds suffisent pour commencer.
- **La suite de l'audit d'identité** : son plan est privé, dans `docs/prive/`.

## 🟡 La connexion par réseau du client : ce que le lot laisse (lot E de l'audit de sécurité, 2026-11-16)

- **Prévenir quand le filet d'une adresse se remplit** : rien ne dit à l'exploitation qu'un compte reçoit trente essais
  en dix minutes. Une alerte Telegram (`deps.alerter`, déjà câblé pour l'inscription), une fois par fenêtre et sans
  l'adresse, au plus une par demi-heure, comme les refus de `/ops`. À trancher : utile contre une attaque ciblée,
  bruyante contre un balayage de milliers d'adresses.
- **Le jour du mot de passe oublié est le jour UTC** (comme les trois liens d'inscription par jour) : il rouvre à une ou
  deux heures du matin à Paris. Le caler sur minuit de Paris (`origineMs`, `bornesDuJour`) si un client s'en étonne.
- **Un balayage du mot de passe oublié depuis beaucoup de réseaux** (une IPv6 /48 en donne 65 536 /64) écrit une ligne
  par adresse inventée qui vit jusqu'à minuit UTC ; seule la règle Cloudflare par IP le borne au total. Un plafond
  horaire global, comme `inscription.total` de l'inscription, si `compteurs_debit` gonfle.
- **Le défi avec une clé du site n'est éprouvé par aucun test automatique** : le build des e2e n'en a pas, seule la branche
  « clé absente » tourne, et `useDefiALaDemande` n'a pas de test unitaire (la console n'a pas d'outil de rendu React).
  L'essai réel n° 265 couvre la connexion, `/ops` et l'étape « adresse connue » de l'inscription.

## 🟡 Changer de formule au clic : ce que la relecture a laissé (2026-12-28, le rouge corrigé avant le push)

Plan `docs/superpowers/plans/2026-12-25-tunnel-numero-tous-assistants.md` (« Décidé le 28 décembre »), code `src/stripe/pro.ts` et
`changer_formule` dans `src/mise-en-ligne/envois.ts`.

- 🟡 **Les sièges, les packs de contacts et les places de la ligne de crédit** portent une clé d'idempotence sans borne de temps, en
  production : après une ERREUR de Stripe (500, ou 400 faute de carte), le même achat relit la même erreur au moins 24 heures. La
  montée au Pro borne la sienne à dix minutes (`TRANCHE_CLE_MONTEE_MS`) : même correctif, trois endroits. Rare.
- **De Solo à Pro par une IA, la page de Stripe** (2026-12-28) attend son premier vrai paiement : les droits de la clé sur les
  configurations du portail (lire, créer), et ce que Stripe envoie quand la carte est refusée sur cette page.
- 🟡 **Carte refusée sur la page de Stripe** (de Solo à Pro) : ni e-mail à l'administrateur ni alerte (l'échec d'une facture
  `subscription_update` est ignoré, règle des sièges), et la fin des relances de Stripe clorait le Solo.
- 🟡 **Un Solo déjà en retard de paiement** : la page de Stripe pourrait lui proposer sa facture due au lieu de la différence.
- 🟡 **`get_plan` avec `attendre_formule`** n'a pas de plafond d'attentes simultanées (25 s par appel, une lecture en base toutes les 2 s).
- **Le vrai Stripe** n'a pas confirmé ce que devient la dernière facture quand une facture en attente expire.

## 🟡 Ce qu'une application connectée crée : ce que le lot laisse (lot D de l'audit de sécurité, 2026-11-06)

- 🟡 **Une agence lit « votre espace »** sur la page de consentement, alors que son IA agit chez CHACUN de ses clients, avec des outils
  d'agence que la liste dépliée ne montre pas (relecture du 2026-12-28, le plus haut des jaunes) : la page ne connaît l'espace
  qu'après le choix, c'est là qu'il faudrait le dire.
- **La page de consentement** dit la clé d'API (2026-12-28), pas les webhooks sauf dans la liste dépliée, ni que tout s'arrête si on
  révoque l'application.
- **Une demande en lecture seule** peut dépenser le crédit IA (`get_messages` avec `translate_to`) : la liste le dit, la phrase non.
- **`return_number_at_plan_end`** avec `rendre: false`, après un choix de rendre le numéro, le fait facturer au mois sans clic.
- **Les phrases des outils**, dans la liste dépliée, restent en français ou en anglais dans les autres langues.
- **Le plugin** recommande `create_api_key` et `create_webhook_endpoint` pour l'application de production (skills
  « rappels » et « mise en service ») sans dire le rattachement : le dire, monter sa version, le publier après l'API. La
  description des deux outils, servie par l'API, le dit déjà à Claude.
- **« Créée par Claude Code »** ne dit pas de quelle connexion il s'agit (une ligne par consentement) : ajouter la personne
  ou la date.
- **La suppression d'un membre** efface ses autorisations (cascade de 0204) : ce que Claude a créé sous elles vit, sans
  lien ni provenance, la seule fin qui échappe à la liste « déconnectée ». À trancher.
- **Une adresse coupée rallumée par une autre connexion de Claude** reste rattachée à l'application révoquée : refuser
  cette réactivation, ou rattacher l'adresse à la connexion qui la rallume. À trancher.

## 🟡 Une invitation ne s'ouvre que par son lien : ce que le lot laisse (2026-11-06)

Lot identité C (journal du 2026-11-06). Rien ne bloque.

- **L'e-mail de réinitialisation tutoie encore** (« Réinitialiser ton mot de passe »), quand l'invitation, l'inscription
  et la console vouvoient.
- **Un bouton « Renvoyer l'invitation »** sur l'écran Équipe : aujourd'hui, une invitation échue (7 jours) se refait en
  supprimant le compte invité, puis en l'invitant de nouveau.
- **L'invitation, en anglais** (relevé au lot 2b de l'aide à la connexion, 2026-11-09) : l'e-mail d'invitation n'existe
  qu'en français (`src/http/users.ts`, `renderInvitationEmail`), et l'identité d'un invité naît en `fr` chez l'invitant.
  Ni l'acceptation (mot de passe ou Google) ni un espace créé par Google ne lui donnent la langue de son écran ; seul le
  clic d'un lien d'inscription le fait. À trancher : la langue de l'invitant, un choix dans le formulaire d'invitation, ou
  celle de l'écran d'acceptation.
- **Les jaunes de la relecture du lot**, s'il en reste, sont notés avec le plan, privé (`docs/prive/`).

## 🟡 Sans Google sur /autoriser : ce que la relecture laisse (2026-10-27)

Lot `b9c0ccd1` et `0a7418cf` (journal du 2026-10-27). Rien ne bloque.

- **Un compte à mot de passe qui clique « Créer mon espace avec mon adresse e-mail »** et saisit sa propre adresse et
  son bon mot de passe obtient un SECOND espace (`/auth/signup` réutilise l'identité, `src/auth/routes.ts`), et Claude se
  branche sur cet espace vide. C'était déjà le comportement de `/signup`, rendu plus probable par le gros bouton. Pistes :
  un avertissement sur `/signup?demande=` quand l'adresse existe, ou la connexion proposée à la place.
- **L'origine des espaces créés par ce chemin est `console`**, pas `claude_code` ni `client_mcp` comme par Google sur la
  même page. Donnée d'exploitation seulement ; la porter dans `/auth/signup` si on veut compter ces inscriptions.
  **Conséquence depuis le 2026-12-24** : un tel espace ne paraît dans l'onglet Connexions de `/ops` qu'en commençant son
  numéro. Aucun cas connu depuis que la page d'arrivée est notée (2026-12-23). Le plus court : que `NAISSANCES`
  (`src/ops/parcours-connexion.pg.ts`) accepte aussi une `provenance` qui porte `/autoriser`.
- **Les trois e2e neufs n'ont pas été vérifiés dans les deux sens** (il faut une compilation de la console mutée de plus).
- **À décider par Julien** : l'inscription qui mène directement au Pro (le bouton « Créer mon compte » du Pro de la page
  Shopify finit en Free, relevé par la session de la vitrine) ; l'e-mail de l'admin rempli d'avance sur la page de
  paiement Stripe (`creerClientStripe` ne transmet que l'identifiant de l'espace, Stripe redemande l'adresse).

## 🟡 Les restes de la relecture de l'option A (index de prise de pg-boss, petite copie d'API, 2026-10-27)

- **Une file pleine de tâches DIFFÉRÉES** (`start_after` dans le futur : un « attendre 24 h » d'automation sur 30 000
  contacts, les premiers messages de la filière application, les rejeux des webhooks sortants) : l'index de prise ne
  porte pas `start_after`, donc une prise parcourt les différées qui la précèdent dans l'ordre avant de trouver une
  prête. Aucune tâche différée en production le 2026-10-27 (849 lignes dans `job_common`). Déclencheur : une
  automation à délai sur une grosse audience ; alors, `EXPLAIN (ANALYZE)` de la prise sur cette file et lire
  `Rows Removed by Filter`.
- **Une construction d'index longue** (seulement si `job_common` grossit beaucoup) : elle occupe une des deux
  connexions de pg-boss du worker (`PGBOSS_MAX`) et retient son arrêt (`pool.end()` attend, puis le SIGKILL de compose
  à 30 s). Aujourd'hui, 1 Mo : instantané. Parade si besoin : la poser par un client dédié.

## 🟡 Les restes de la relecture du parallélisme du worker principal (pool à 20, accusés à 4, 2026-10-27)

- **Un événement de nœud compté deux fois** : `recordStatusForMessage` (`src/workflow/node-events.pg.ts`) s'appuie sur
  un `not exists` sans index unique (celui de `0063_workflow_node_events.sql` ne l'est pas). Deux accusés du même
  statut traités ensemble (un paquet sans groupe redélivré pendant l'original) insèrent deux lignes, et « Mes
  tableaux » compte en trop. Préexistant, plus probable avec les accusés à 4. Parade : un index unique, puis
  `on conflict do nothing`.
- **`PGBOSS_MAX` reste à 2** alors que le principal passe d'environ 45 à 63 boucles : chaque lecture et fin de job, et
  un `send` depuis un handler, y passent. Pas de risque mesuré à ces volumes, mais l'arithmétique que demande le
  commentaire de `src/config.ts` n'est écrite nulle part : la faire au prochain banc, avec les attentes du pool.
- **Les signaux `delivered` et `read` d'un même message** peuvent partir dans l'ordre inverse vers l'outil d'un
  client (paquet sans groupe ou rejeu) : à dire dans la doc des webhooks sortants si un client s'en plaint.

## 🟡 Les restes du lot D de l'audit de structure (console, 2026-10-26)

- Quatre pages sans session gardent leur propre cadre, d'une forme un peu différente (`login`, `autoriser`, `brancher`,
  `paiement-recu`) : les passer par `CadreSansCompte` (`web/components/`) en lui ajoutant leurs variantes.
- `useChargement` (`web/lib/use-chargement.ts`) n'a pas de test : ses deux invariants (`chargement` ne repasse jamais
  à vrai, l'erreur est remise à zéro à chaque chargement) ne sont tenus que par les e2e des neuf écrans.

## 🟡 Plus tard : les pages par concurrent sur la vitrine (plan SEO, lot 5, N3)

`docs/superpowers/plans/2026-10-26-seo-geo-vitrine.md`, N3 : une page par concurrent sous `/comparatif/` (Twilio, Bird,
respond.io, WATI, Superchat, Alcmeon ; Brevo et 360dialog exclus), chaque affirmation sourcée sur la page publique du
concurrent et datée, relue par Julien avant publication. Repoussé par Julien le 2026-10-26 ; le glossaire (N1) est
abandonné. Le reste du plan est en ligne ; le hors-site (Search Console, Bing, annuaires) est à Julien
(`docs/prive/ESSAIS-REELS.md`).

## 🟡 Deux réponses de l'Inbox jamais arrivées à l'API (essai réel du lot 2b HubSpot, 2026-10-26)

Sur SANDBOX, conversation du +44 1555 479304, deux réponses tapées par Julien vers 15 h 55 et 16 h 25 (heure de Paris)
n'ont laissé aucune trace ; la suivante, chaque fois, est passée (16 h 00 min 08 s et 16 h 34 min 53 s).

**Ce que la mesure de latence établit** (`http_latences`, vidée chaque minute par motif de route et code, lue le jour
même en lecture seule ; ⚠️ « aucune erreur dans les journaux » ne prouvait rien : l'API tourne en `logger: false` et ne
journalise que les 5xx, un refus 4xx n'y laisse aucune trace, mais il se MESURE) :
- **aucune requête de réponse n'a atteint l'API** entre la réponse de 15 h 44 et celle de 16 h 00, ni entre celle-ci
  et celle de 16 h 34 : ni `POST …/reply` sous aucun code, ni `/hubspot/conversation/repondre`. Ces trois réponses, les
  seules de l'après-midi en base, ont chacune la sienne, en 200. Écartés : un refus de l'API (affectation, fenêtre,
  débit, offre), une perte entre Cloudflare et l'API, un redémarrage (`/live` mesuré sans trou), une session tombée (elle
  arrête tous les relevés de l'onglet, `repeterAvecGigue`, mais l'envoi suivant serait arrivé en 401 ; le seul 401 entre
  14 h 30 et 17 h, `/offre/tarif` à 16 h 05, ne vient pas de cette console, dont la pastille continue en 200).
- **vers 15 h 55 et vers 16 h 25, aucune surface de Messaging Me n'était à l'écran** (fenêtres de 15 h 50 à 15 h 55 et
  de 16 h 10 à 16 h 25) : zéro relevé du fil de l'Inbox (un toutes les 4 s quand il est affiché, 64 sur la fenêtre de
  16 h 00), zéro de la liste et des compteurs, et la pastille des non-lus relevée une fois par minute au lieu de deux,
  le rythme de Chrome pour un onglet caché. La carte HubSpot, elle, ne relit plus son fil depuis 14 h 31.

Conclusion : le geste n'est parti d'aucun onglet vivant de la console. Le chemin d'envoi relu (`send()` de
`web/app/inbox/page.tsx`, `request`, la route `/reply`, `repondreDansLaFenetre`) ne perd rien en silence : chaque refus
rend une phrase affichée, une panne réseau aussi, et le texte reste dans la zone tant que l'envoi n'est pas accepté.
Reste à savoir OÙ la saisie a eu lieu (autre fenêtre, autre appareil, onglet resté en arrière-plan) : pas un 🔴 tant
que ce n'est pas reproduit dans un onglet au premier plan.

- **Si ça se reproduit** : un seul onglet de console, l'Inbox ouverte au premier plan, F12 puis Réseau, « Conserver le
  journal » coché, filtre `reply`. Noter l'heure à la seconde de chaque clic, et ce que montre l'écran (texte effacé,
  bouton figé sur « ... », bandeau rouge, bulle). Une ligne en `(pending)` : connexion bloquée ; en `(failed)` ou
  erreur CORS : réseau ; une réponse 4xx : refus, sa phrase doit être à l'écran ; aucune ligne : le geste n'a rien
  déclenché dans cet onglet. La même minute se relit côté serveur dans `http_latences` (`route like '%/reply'`, la
  fenêtre de 5 min qui suit le clic) et dans `conversation_messages`.
- **Ce qui pourrait, en revanche, figer l'envoi sans un mot** (vu en relisant, ce n'est pas ce qui s'est passé) :
  aucune requête de la console n'a de délai maximal (`attempt`, `web/lib/http.ts`), et `send()` attend le rechargement
  du fil avant de libérer le bouton. Une lecture du fil qui ne revient jamais laisse le bouton sur « ... » et la touche
  Entrée sans effet, et `passerSiEnVol` arrête alors aussi le relevé du fil. Un plafond sur cette lecture suffirait.

## 🟡 Le Pro géré depuis la console : ce que la relecture des jaunes laisse (2026-10-26)

- **Le jour où le tarif change** : `siegesChezStripe` ne compte que les sièges aux prix configurés MAINTENANT ; un
  événement `updated` d'un abonné resté à l'ancien prix noterait 0 siège payé. Et `tarifDuPro` rend alors un prix inconnu
  (la grille s'affiche). Reconnaître les sièges autrement que par l'identifiant de prix actuel avant de changer un tarif.
- **La périodicité vient encore de la charge de l'événement**, quand le montant de la carte vient de Stripe : deux
  changements de formule rapprochés au portail et un événement en retard pourraient faire lire « par an » sur un prix
  mensuel. L'écrire depuis la relecture, comme la fin.
- **Deux prix d'un siège sur la page Offre** : la carte dit celui de la ligne chez Stripe, la section « Utilisateurs » et le
  refus d'invitation celui de la grille. Identiques tant que le tarif ne change pas.
- **La remise ne voit que celles de l'abonnement** : une remise posée sur une ligne ou un coupon du client n'est pas
  signalée sur la carte (les factures restent justes). Un code promo saisi au paiement atterrit sur l'abonnement.

## 🟡 La relance Shopify sans question de consentement : ce que la relecture laisse (2026-10-26)

`63fe87f9`, en production le même jour. Aucun rouge après la lecture en base (aucune relance « en pause » à rallumer).

- **Le retour à l'image d'avant n'est sûr qu'en partie** : les paniers ouverts notés par la nouvelle image restent en
  base ; si un marchand réaffirmait sous l'ancienne image, jusqu'à sept jours de paniers partiraient d'un coup. Les
  fiches écrites consentantes ne sont pas défaites par un retour (voulu). À dire dans le runbook d'un retour arrière.
- **Un plugin 0.3.11 ou plus ancien pose encore la question** : `customers_consented`, hors schéma, est refusé par le
  serveur depuis le 2026-11-04, avec le refus générique. Lui donner sa phrase vraie par `phraseClesInconnues` de
  `set_shopify_message` (« plus rien à déclarer ni à retirer ; pour arrêter, `active: false` ; relancez sans lui »).
- **Un onglet resté sur l'ancienne console** affiche « en pause » et « Reprendre » pour une relance qui part, jusqu'au
  rechargement.
- **À trancher par Julien : deux régimes d'import subsistent.** Importé par la console, un client arrive sans
  consentement WhatsApp ; importé par Claude, consentant ; et dans les deux cas sa première commande le rend consentant.
- **Les colonnes `consentement_par` et `consentement_le`** se suppriment par une migration quand le retour à l'image
  d'avant 2026-10-26 ne sera plus nécessaire.

## 🟡 La Free au-delà de 100 contacts, la suppression en masse par Claude : ce que la relecture laisse (2026-10-26)

Plan `docs/superpowers/plans/2026-10-26-free-au-dela-de-100-contacts.md` (`prepare_contacts_deletion`, `delete_contacts`,
le plafond du jour levé au-delà de la limite, `limite_contacts_depassee`). Corrigé dans le lot : le critère d'inactivité
retiré, le plafond par appel ramené à 1 000 fiches, l'aperçu compté dans les opérations lourdes, la page Offre qui dit
d'en supprimer quelques-uns de plus. Ce qui reste :

1. **L'inactivité reviendra quand la fiche gardera sa propre date de dernier message.** Aujourd'hui seul le fil la date
   (`conversations.last_message_at`), et la conservation le purge (30 jours en Free) comme la déconnexion du numéro :
   un critère `inactive_days` sur les fils effacerait des clients actifs. Une colonne de la fiche, avancée par chaque
   message reçu ou envoyé et jamais purgée avec le fil, le rendrait juste (migration, puis le critère).
2. **À trancher par Julien : le plafond anti-rotation se contourne.** Une Free pleine à 100 qui reçoit le STOP d'un
   inconnu passe à 101 (sa fiche désabonnée naît, `src/webhooks/espace-plein.ts`), ce qui lève le plafond du jour
   (`QuotaSuppressions`) : elle peut alors tout effacer d'un coup et réimporter 100 fiches neuves. Fermer : ne lever le
   plafond que pour l'écart à la limite, ou ne pas compter une fiche née d'un STOP dans le dépassement.
3. **À trancher par Julien : une insertion d'audit multi-lignes** au lieu d'une ligne par fiche (`makeJournal`, la purge
   de la console comme `delete_contacts`) : mille fiches font mille insertions et mille lectures de l'adresse de
   l'auteur, l'une après l'autre, avant la réponse.

## 🟡 Les restes de la relecture du lot C de l'audit de structure (envois d'un opérateur, recharge Stripe, 2026-10-26)

- `src/inbox/envoi-operateur.ts` importe ses contrats (`InboxRouteDeps`, `OutboundTemplate`) du fichier de route
  `src/http/inbox.ts` : l'inverse de `repondre.ts`, où la route étend les dépendances du module. Les déclarer dans le
  module et faire étendre `InboxRouteDeps` (import de type seulement, aucun cycle à l'exécution aujourd'hui).
- `StripeWebhookRouteDeps` prend `paiements` et `apresCredit` par un `Pick` puis les retransmet un par un
  (`src/http/credit-stripe.ts`) : une dépendance OPTIONNELLE ajoutée à `DepsTraitementRecharge` ne serait jamais
  transmise, sans erreur. Passer l'objet de la recharge entier, comme les abonnements.

## 🟡 Les restes de la relecture du lot B de l'audit de structure (réserve de numéros, 2026-10-26)

- Une déconnexion par le client sort son numéro par `sortirNumeroFourni`, le geste de la suppression d'espace : sa trace
  dit `origine: 'suppression_espace'`. Ajouter `'deconnexion'` à `OrigineRetour` (`src/numero/reserve.ts`) et passer
  l'origine en paramètre (`src/index.ts`).
- L'écran `/ops` ne lit que `cree` : après une déclaration, il ne dit pas à qui le numéro est allé (`attribueA`), ni qu'un
  abonné en attente n'a pas pu être servi. L'abonné garde « Obtenir mon numéro », qui le sert seul.
- « Abonnement vivant » reste recopié sous forme de garde de type dans `src/offres/numero-inclus.ts`.


## 🟡 Les types de réponse recopiés à la main côté console (audit simplicité, 2026-10-25)

- Environ 80 types de `web/lib/api/*.ts` et `web/lib/api-*.ts` redéclarent une réponse du serveur sous le même nom
  (`TemplateSummary`, `CampaignSummary`, `DashboardStats`, `AccountStatusResponse`, `LigneCoutCampagne`...), sans test de
  parité. Ils ne sont PAS identiques champ pour champ : `TemplateSummary` déclare `body` facultatif et `headerFormat`
  comme une union fermée côté console, `body` obligatoire et `headerFormat` en texte libre côté serveur
  (`web/lib/api/templates.ts:16` contre `src/meta/templates.ts:56`). Les commentaires ont déjà divergé.
- La cible : un fichier de types purs par domaine dans `web/lib/partage/`, lu par le serveur et la console, chaque paire
  RÉCONCILIÉE (le serveur fait foi ; un écart trouvé est peut-être un défaut d'écran), puis les copies retirées.
  `Performance` et `VueOffre` restent hors du lot, comme le lot B du 2026-10-09 l'a décidé.
- Décision de Julien le 2026-10-26 : au backlog, à cadrer à part. Plan des autres lots :
  `docs/superpowers/plans/2026-10-26-audits-simplicite-structure.md`.

## 🟡 La Free limitée à 100 contacts de toutes origines : ce que le lot laisse ouvert (2026-10-25)

Plan `docs/superpowers/plans/2026-10-25-free-100-contacts.md`. Relu sans rouge ; corrigés dans le lot : un STOP dont
l'écriture échoue n'est plus écarté (il passe par le chemin commun), l'offre relue en base dans la requête de la porte
(le cache du worker retarde de 30 s sur un paiement du Pro), l'alerte qui ne part plus pour un STOP seul, un faux qui
levait sans rien prouver, et le mot « coexistence » de la doc publique d'un outil. Ce qui reste :

1. **Un inconnu qui a dit STOP à une Free pleine devient un contact connu** (sa fiche désabonnée existe) : s'il réécrit,
   son message entre comme celui de tout contact présent (conversation, aucune réponse d'une machine, STOP oblige).
   L'espace gère alors une personne au-delà de sa limite, inerte. L'écarter supposerait de distinguer sa fiche de celle
   d'un contact présent qui a dit STOP, que rien ne marque.
2. **Un message tapé sur le téléphone d'un numéro relié par QR code (`deMoi`) vers un inconnu d'une Free pleine** est
   encore enregistré (une conversation sans fiche, comme avant ce lot) ; ses réponses, elles, sont écartées. La règle de
   l'écho de la coexistence (lot 2, tâche 5 : un inconnu devient une fiche qui compte, à la limite rien n'est enregistré)
   est la référence si on veut l'aligner.
3. **La réception RCS** (`traiterMessageEntrantRcs`, Entreprise seule) n'a pas la porte : une Free descendue de
   l'Entreprise avec un agent RCS encore branché recevrait les réponses d'un inconnu.
4. **Les textes publics qui disent encore « 100 contacts créés, les contacts entrants sont illimités »** sont à la
   session Vitrine : la page Tarifs (FR et EN, `scripts/vitrine/anglais/tarifs.json`), les pages développeurs, les cas
   d'usage, la page Shopify, et le plugin (`scripts/plugin/generer.ts`, `src/aide/faq.ts`, puis
   `npm run plugin:generer` et une montée de version). Les deux fiches d'aide qui citent les sections changées
   (« Choisir mon offre », « Recevoir les e-mails de Messaging Me ») ont suivi dans le lot.
5. **Les échos de l'agent de Meta** (`recordAgentMessage`, `src/worker.ts`) : un `standby` d'un inconnu à une Free pleine
   est retiré, mais l'écho de la réponse de l'agent s'enregistre, une conversation sans fiche. Rare en Free, où l'agent
   de Meta ne prend plus de nouvelles conversations.
6. **`PgOffresStore.usage` parcourt deux fois les contacts** (un seul `count(*) filter (where not c.ne_entrant)`
   suffirait), et la vue prend son libellé dans l'offre en cache, son compte dans l'offre lue en base : 30 s d'écart
   possible.
7. **Les points mineurs** : `src/http/contacts.ts` construit le refus sans l'offre (devinée d'après la grille) ; au
   rejeu d'un job, le STOP d'un inconnu est devenu un contact connu, qui entre et crée une conversation ; un écart
   d'identité (le `@lid` de la filière application, les numéros brésiliens ou mexicains) est refusé dans une Free
   pleine, là où une seconde fiche naissait ; **à trancher par Julien** : à la fin d'un essai Pro avec plus de 100
   contacts, l'espace est plein d'un coup, et la Free ne supprime que 5 contacts par jour (`suppressionsJour`).

## 🟡 Le consentement déclaré par Claude : ce que la relecture laisse (2026-10-25)

Aucun rouge (d405ed44, en production le même jour). Décision de Julien : par Claude, l'accord des contacts est déclaré
par le client, le STOP toujours respecté.

- **L'audit** : l'import Shopify par Claude n'écrit aucune ligne d'audit (un journal seulement, `outils-shopify.ts`),
  alors que la console écrit `shopify.import` ; le `contact.optin` d'un envoi n'a pas d'acteur et porte `source: api` ;
  le « qui » n'existe qu'en UUID dans `opt_in_source`, que ni la console ni `get_contact` ne montrent.
- **Le consentement s'écrit avant le tri** (`envoi-public.ts`) : un contact bloqué, une clé reprise ou une création qui
  échoue laissent la fiche `opted_in` alors que l'outil dit « rien n'est parti ». Comportement existant de
  `POST /v1/sends` : l'accepter, ou le dire dans la description.
- **L'empreinte d'idempotence** (`empreinteCorps`) inclut désormais le consentement et la personne : un rejeu à cheval
  sur le déploiement aurait reçu 422 `idempotency_key_reused` (fenêtre passée).
- **La fiche jumelle par BSUID** : une personne en STOP sur une fiche qui n'a que son BSUID n'est pas reconnue sous son
  numéro ; un envoi ou un import par Claude rend consentante la fiche du numéro (cas existant, plus fréquent).
- **Tests** : le cas `no_consent` de `tests/mcp-serveur.test.ts` décrit un refus devenu impossible par Claude.
- **Un aléa de CI** : `tests/email-smtp.test.ts` (« la copie cachée part en destinataires SMTP ») a rougi une fois sous
  charge sur d405ed44 (une adresse de copie cachée captée dans le message du faux serveur SMTP partagé), vert relancé et
  3 fois sur 3 seul. À rendre déterministe (un serveur, ou un tampon, par cas).

## 🟡 La marche arrière MCP : les jaunes de la relecture du lot 8 (2026-10-24)

Relecture sans rouge ; ces points attendent le lot suivant (plan `docs/superpowers/plans/2026-10-22-mcp-marche-arriere.md`).

1. **Le refus STOP ou bloqué de `hand_back` nomme `take_over` comme un outil** (`src/mcp/outils.ts`), alors que c'est
   une action de `control_conversation` : écrire « control_conversation (action take_over) », et la regex du test.
2. **`take_over` sur un contact STOP ou bloqué, en mode `agent` ou `scenario`**, écrit `app_human` : en Free, sans
   Inbox, la conversation n'en sort qu'au délai de reprise (`hand_back` reste refusé). Pas une régression (l'agent de
   Meta gardait le fil) ; une demi-phrase dans le refus le dirait.
3. **`src/http/inbox.ts`**, commentaire de la route `/release` : une ligne réécrite dépasse le gabarit du fichier.

## 🟡 La marche arrière MCP : les jaunes de la relecture du lot 7 (2026-10-24)

Relecture sans rouge. Le lot 8 a traité le refus STOP ou bloqué (il nomme `take_over`), la puce de `features.md` et
les textes ; restent ces points (plan `docs/superpowers/plans/2026-10-22-mcp-marche-arriere.md`).

1. **Une panne de notre table sur la reprise** se lit comme un refus de Meta (« elle reste à l'équipe », « de votre
   côté »), faux sur un fil `mba`. Un message neutre, ou une erreur qui ne vient pas de Meta en 500.
2. **Pas de garde `only` sur l'écriture qui suit la reprise** : un opérateur qui écrit pendant le retrait (jusqu'à 2 s
   de rejeu) voit son `app_human` écrasé. Cohérent avec les autres branches (le dernier gagne) ; `only: ['mba']` et une
   issue honnête si l'on veut le protéger.
3. **Deux cas qui changent sans test** : agent de Meta éteint (`mbaEnabled: false`, fil `mba`, contact sur la liste) et
   mode `application`, ajouter à la boucle de `tests/repondeur-modes.test.ts`.
4. **Ergonomie** : après le 409 « l'agent de Meta garde la conversation », l'écran garde « Rendre la main » ; la route
   pourrait rendre le détenteur courant.

## 🟡 La marche arrière MCP : les jaunes de la relecture du lot 6 (2026-10-24)

Relecture sans rouge ; ces points attendent le lot suivant (plan `docs/superpowers/plans/2026-10-22-mcp-marche-arriere.md`).

1. **La phrase « équipe » de `hand_back` sur un mode relu autrement** (le cas du fil tenu par l'agent de Meta en veille
   est traité au lot 7) : l'outil lit « équipe », le fil relit `agent` ou `scenario` (le mode a changé entre les deux
   lectures), et la phrase « personne ne répondra seul » sort quand même. Rare.
2. **`restaurer` (`gestion.ts`) ne remet que les liens confirmés**, écrit comme limite au lot 8 (commentaire de
   `confirmerLesLiens`) : la confirmation, désormais retentée trois fois puis journalisée en erreur
   (`liens_traces_non_confirmes`), rend son préalable rare. Le corriger demande une lecture neuve du store (les lignes
   non confirmées de ce nom et de cette langue) et son test d'intégration.
3. **`getByCode` est entré dans le contrat de la gestion**, qui ne l'appelle pas (seul l'outil le lit) : chaque faux de
   la gestion doit l'écrire. Une dépendance propre à `DepsModelesMcp` coûterait un câblage dans `src/index.ts`. Mineur.
4. **`features.md`** (section Modèles) ne cite pas le modèle sans corps parmi les blocages de l'édition (empreinte des
   deux fiches à mettre à jour avec). Facultatif.
5. À savoir : le test « lien non confirmé » de `tests/mcp-modeles.test.ts` équivaut au cas « tracé » (le faux ignore la
   confirmation) ; la propriété est tenue par `tests/integration/stores.integration.test.ts` (`getByCode` avant `confirm`).

## 🟡 Le choix des fonctions HubSpot : ce que la relecture du lot 1bis laisse (2026-10-23)

- **Un numéro branché APRÈS la validation du choix n'est pas synchronisé.** Un espace neuf peut connecter HubSpot avant
  d'avoir un numéro (parcours prévu par l'écran) ; il valide, il n'a pas de numéro, la date du choix est posée. Quand le
  numéro arrive, `phone_numbers.hubspot_connected` vaut faux par défaut (0028) : ni l'analyse ni la tâche immédiate ne
  partent, jusqu'à ce que l'admin allume la synchro sur l'Accueil. Correctif envisagé : au branchement d'un numéro, si le
  choix est fait et que l'analyse ou la tâche immédiate est allumée, allumer sa synchro. Reporté : il touche tous les
  chemins qui créent un numéro (Embedded Signup, numéro fourni, ajout manuel), à recenser d'abord.

## 🟡 Les limites d'une conversation d'agent : les jaunes de la relecture (2026-10-23)

Relecture sans rouge du lot `e5bd1bfa` (plan `docs/superpowers/plans/2026-10-23-limites-conversation.md`).

1. **La mémoire de l'agent ne couvre plus une conversation entière** : `MESSAGES_DE_CONTEXTE = 30` (`src/worker.ts`)
   suffisait à 8 réponses, pas à 20. Au-delà d'environ 15 échanges, l'agent oublie le début, et en régime « session »
   `dejaAnnonce` (`src/agent/brain.gateway.ts`) ne voit plus sa première réponse : la mention d'IA est redite en cours de
   conversation. Relever la fenêtre (coût par tour) ou lire l'annonce ailleurs que dans le transcript.
2. **`set_agent_limits` ignore une clé inconnue** alors que son schéma annonce `additionalProperties: false` :
   `{ max_turns: 10, budget: 0.5 }` n'écrit que les tours et répond succès. La refuser, comme `update_agent`.
3. **Textes périmés** : `src/mcp/outils-agent.ts` (en-tête) et `features.md` (section MCP) disent encore que Claude ne
   lit ni ne règle les plafonds d'un agent. « Hands the conversation to the team » (description de l'outil) n'est vrai
   que dans le répondeur ou sur une sortie non branchée ; dans un scénario, elle suit la branche câblée.
4. **Les « défauts » de la description sont les constantes du maximum** : ils coïncident par décision, et divergeraient
   en silence si l'un bouge.
5. **La console** : `BUDGET_SANS_LIMITE_MICRO_EUR` recopie la constante du serveur sans test qui les relie
   (`web/lib/partage`) ; l'écran anglais affiche « 0,03 » avec une virgule ; décocher « Sans limite » puis ouvrir un autre
   agent sans limite le montre « limité », champ vide (affichage seulement).
6. **`tests/migration-0248.test.ts`** vérifie son pire cas avec l'ancien défaut d'appels (12 de 0086) : l'invariant
   tient à 60, mais le test ne le dit pas.
7. **Écrits, pas corrigés** : 60 actions au lieu de 12 multiplient ce qu'une conversation détournée peut déclencher
   (envois de bloc, connecteurs, actions) ; un agent réglé exprès à 8 ou 12 a été relevé par 0250 sans ligne
   d'historique.

## 🟡 Recharges du crédit IA : ce qui reste après le lot des jaunes (2026-10-23)

Plan soldé : `docs/superpowers/plans/2026-10-23-recharges-jaunes.md`.

- **Une image antérieure au lot encaisse encore en silence** une offre qu'elle ne connaît pas : l'alerte
  `stripe_offre_inconnue` n'existe qu'à partir de ce lot. Après un retour arrière plus ancien, relever chez Stripe les
  sessions de recharge payées pendant la fenêtre.
- **Une instance en clé de test refuse toute recharge si ses prix ne sont pas `exclusive`** : seuls les quatre prix live
  ont été mesurés (le 2026-10-23). À vérifier avant un essai en mode test.

## 🟡 Filière application : ce qui reste après le lot des jaunes (2026-10-23)

Plan soldé : `docs/superpowers/plans/2026-10-23-filiere-application-jaunes.md` (parcours gelé, deux filières, numéro de
Meta délié, finitions de l'adressage masqué, mise en file retentée, e-mail d'appairage, balayage du sommeil, code mort).

- **Un message reçu pendant un arrêt du service n'arrive qu'à la remise en ligne du téléphone de l'entreprise** (essai 152,
  2026-10-23) : service arrêté de 19 h 08 à 19 h 10, message envoyé à 19 h 09, compte reconnecté à 19 h 10 min 59 s ; rien
  en 36 minutes alors que le message était sur le téléphone ; arrivé en base à 19 h 46 min 45 s, quand ce téléphone a été
  ouvert, et l'agent a répondu 3 s après. Le matin, il était arrivé avec le message suivant du contact. Le service écarte
  sans trace un message qu'il ne sait pas lire : depuis le lot qui suit l'essai, il le trace (`traceDuMessageSansContenu`,
  « remis sans contenu », et « messages en attente remis » à la reconnexion). Refaire l'essai 152 et lire ces traces
  pour savoir ce que WhatsApp remet à la reconnexion, puis décider avec Julien entre le dire au client (« gardez le
  téléphone allumé ») et corriger.
- 🔶 **Le journal de Baileys écrit le numéro du contact à chaque échec de déchiffrement** (relecture de la trace des
  messages sans contenu, 2026-10-23) : `journalBaileys` (`src/application/transport/session.ts`) passe à `console.error`
  l'objet `{ key, err }` de `decode-wa-message.js`, dont `key` porte `remoteJid` et `senderPn`. Filtrer `key` dans
  `journalBaileys`, comme `journal-signal.ts` le fait pour les sessions. Préexistant, à traiter en premier dans ce bloc.
- **La suppression d'un espace ne retire pas l'appareil lié** : la session continue, et ses messages finissent en file
  d'erreurs jusqu'au redémarrage du service. Appeler `retirer` du service à la suppression.
- **Un message tapé sur le téléphone : la prise de main se perd si elle échoue puis que le job est rejoué** (« déjà
  reçu » arrête le rejeu après l'enregistrement). Rare (même base) ; la refaire au rejeu ne doit pas reprendre un fil
  rendu depuis à l'agent.
- **Un contact masqué sans correspondance connue** : la réponse tapée sur le téléphone tombe dans une autre conversation
  (`wa_id` = l'identifiant masqué) que celle du numéro.
- **`start_whatsapp_connection` re-prépare un compte banni sous le même numéro** (geste humain, à refuser ou à dire).
- **Le numéro déclaré n'est jamais comparé au `jid`** à la liaison : un compte en attente réserve un numéro sans
  échéance, `numero_pris` le révèle, et deux espaces peuvent viser le même téléphone.
- **`/envoyer` est rejouable 60 s** depuis le réseau privé (la signature n'a pas de nonce retenu).
- **`confier` à l'agent de Meta ne vérifie pas que le numéro est délié** (`src/inbox/fil.ts`) : un espace en mode
  `mba` sur l'API, qui délie son numéro puis relie l'application, verrait l'agent de Meta sollicité sur l'ancien numéro à
  chaque message (le lot des jaunes a retiré le blocage qui l'en empêchait par accident ; le balayage le faisait déjà).
  Aucun espace dans ce cas le 2026-10-23 (lu en base). Que `confier` refuse un numéro délié ou suspendu.
- **Sur la filière application, aucune garde ne voit la suspension d'un numéro fourni** (`creerLectureSuspension` ne lit
  que `phone_numbers`).
- **Pendant une mise en file retentée** (1 puis 3 s), un message suivant peut passer devant : l'ordre d'arrivée dans la
  file n'est plus celui de WhatsApp. Accepté face à la perte.
- **Les lignes inverses en clair de 8e9b3d8d ne sont plus lues** : jusqu'au prochain message du contact, une réponse
  part au numéro. Accepté (espaces de test seulement), la ligne se réécrit au message suivant.
- Mineurs : l'empreinte d'état a changé une fois pour tous les états au déploiement du lot 1 ; quelques textes disent
  encore la filière avant la connexion de Meta ; une demande de renvoi d'un de NOS appareils liés secondaires repart sans
  enveloppe pour un message adressé à `@lid` (limite de Baileys 6.7.23, `messages-send.js`).
## 🟡 Écrire en premier et Shopify sur un numéro QR code : ce que la relecture du lot B laisse (2026-10-24)

Plan : `docs/superpowers/plans/2026-10-23-shopify-numero-qr.md`. Relu une fois ; le seul rouge (un numéro étranger mal
saisi relu comme un mobile français par la porte) est corrigé dans le lot. Restent :

- **Le SDK** : `sendWhatsappText` rend désormais l'union du 200 et du 202 (`sdk/src/schema.ts` régénéré) ; un code
  TypeScript qui lit `res.messageId` sans test ne compile plus. Publier une 0.4.0 (tag `v0.4.0` de messagingme-sdk) et
  monter `VERSION_SDK`, le README du SDK et la skill `rappels` APRÈS la publication, jamais avant (le tag doit exister).
- **Le rejeu d'une clé déjà finie** (`dejaLa`, `premier-message.ts`) rend « en file » pour une ligne `envoye` ou
  `abandonne` : un rejeu Shopify après `libererEvenement` réécrit `en_file` sur l'issue finale, et l'outil annonce
  « part vers HH:MM » pour un message déjà parti. Rendre le statut et l'issue de la ligne.
- **Une ligne restée `envoi`** (exception après la réclamation) n'appelle jamais `noterIssue` : l'issue Shopify reste
  `en_file`. Un balayage qui conclut ces lignes après quelques minutes (`abandonne` / `envoi_incertain`).
- **Le réessai à +60 s** (sommeil, service injoignable avant l'envoi) ne repasse pas par la réservation du créneau : deux
  premiers messages d'un compte peuvent partir à moins de 30 s.
- **Le gel 463 est presque inerte** : Baileys 6.7.23 rend le refus dans l'accusé (`messages.update`, `handleBadAck`),
  que personne n'écoute. L'écoute des accusés est la brique qui le rendrait réel (et qui verrait un message resté
  « En attente ») : l'essai 156 (2026-10-24) a montré qu'un premier message résolu par `onWhatsApp` arrive en clair, donc
  elle n'est pas urgente.
- **Un STOP dit depuis un fil masqué** (`@lid` sans numéro) est rangé sous l'identifiant masqué : écrire en premier au
  numéro ne le voit pas. Relire aussi le STOP de l'identifiant masqué que la vérification trouve.
- **`ORIGINE_DU_MESSAGE.reponse = 'api'`** : une réponse différée de Claude est tracée `api` au lieu de `mcp` (la
  statistique « qui a répondu » s'en trouve faussée).
- **La ligne STOP de la relance** s'ajoute après la validation : un texte proche de 4 096 caractères finit toujours en
  `texte_trop_long` sans que le réglage l'ait dit. Valider avec la ligne STOP comprise au branchement.
- **Détails** : `identity_conflict` rendu sous `sans_telephone` (phrase fausse) ; la clé « à la minute » met deux fois en
  file un rejeu qui chevauche la minute ; une unité du mois perdue si l'insertion échoue après `consommer`.

## 🟡 Lot C, le numéro QR code ne fait que répondre : ce que sa relecture laisse (2026-10-24)

Aucun rouge. En production au déploiement, vérifié en lecture seule : aucune ligne dans `application_premiers_messages`,
aucun texte Shopify actif.

- **`src/shopify/envoi.ts:139`** : sur la filière application, un texte actif sans accord du marchand rend
  `sans_consentement` avant la porte (« écartés : sans consentement »), alors que la vraie cause est `premier_contact` ;
  son commentaire (l. 137-138) est devenu sans objet. Inatteignable tant que l'activation est refusée sur cette filière.
- **`web/components/ReglageShopify.tsx`** : aucun libellé pour `premier_contact` (ni pour `en_file`, `gele` depuis le
  lot B), la carte afficherait la clé brute.
- **Le courriel du gel** (`application_premiers_geles`, `src/emails-produit/catalogue.ts`, en-tête de
  `src/application/avis.ts`) dit encore « Shopify, Claude, l'API » : il ne gèle plus que des réponses différées.
- **Le chemin `humain` contourne la porte** (`src/inbox/repondre.ts`, `origine !== 'humain'`) : un appel direct avec un
  jeton de console, sur un fil ouvert depuis le mini-CRM sans message reçu, écrirait en premier. La console masque la
  saisie fenêtre fermée, donc hors de l'écran seulement.
- **Restes** : le commentaire de `DepsPremierMessage.quota` (« un message écrit en premier y compte ») ; le chemin 202 de
  `/v1/messages/whatsapp` pour une personne sans fil, code mort gardé pour le contrat ; un commentaire d'une seule ligne
  très longue dans `tests/aide/porte-premier.ts`.

## 🟡 Shopify : ce qui attend après les conceptions du 2026-10-23

Conceptions : `docs/superpowers/specs/2026-10-23-shopify-numero-qr-design.md` (le produit, d'abord) et
`docs/superpowers/specs/2026-10-23-vitrine-shopify-design.md` (la page, qui attend le produit). Retenu par Julien le
2026-10-23 pour plus tard :

- **Une app publique sur l'App Store de Shopify** : l'installation en un clic, contre les cinq minutes du Dev Dashboard
  aujourd'hui. C'est le vrai levier face à l'app WhatsApp gratuite de Meta et à Kanal, et un gros chantier (revue de
  Shopify, demandes RGPD, facturation).
- **Un outil de lecture des commandes pour l'agent IA** : il répond aujourd'hui à « où est ma commande ? » d'après sa base
  de connaissance et passe la main pour un colis précis ; avec l'état réel de la commande et son suivi, il répondrait
  vraiment.
- **L'essai de la bulle WhatsApp sur un thème Shopify** (la balise collée dans le thème de la boutique de test, visible et
  cliquable sur un téléphone) : la carte « bulle » de la page Boutiques Shopify n'apparaît qu'après.
- **Retirer « bientôt » de la page « Boutiques Shopify »** (`scripts/vitrine/boutique-textes.ts` : le mot « Garder
  votre application (bientôt) » du lexique, l'issue `garder-application`, la réponse `faq-numero`, puis `npm run
  vitrine:cas`) : le README, la FAQ et la skill `mise-en-service` du plugin ne le disent plus depuis `862f0294`
  (plugin 0.3.12). La page suit avec le lot « arbre du numéro sans QR code » (plan
  `docs/superpowers/plans/2026-10-26-numero-sans-qr-code.md`). Toujours sans le mot « coexistence » face au client.
- **Le guide « Garder mon application WhatsApp Business », au lot 2 de la coexistence** : retirer la phrase de relance
  de l'étape 9 (fiche FR et EN) et la puce « La fin du parcours » de la section de `features.md` quand le lot 2 rend la
  reprise automatique ; dire alors ce que devient le message de Meta « Messaging Me devra vérifier votre entreprise »
  (écran 9). Refaire la capture de l'étape 9 si l'écran change (recette :
  `docs/prive/captures-coexistence-2026-10-25/captures-guide.cjs`), et des captures anglaises si le parcours est refait
  en anglais (la page anglaise reprend les françaises).
- **Le troisième prérequis de Meta, selon le mode** (relecture du 2026-10-26, à prendre par le lot de l'arbre du numéro
  sans QR code, plan `2026-10-26-numero-sans-qr-code.md`) : la phrase choisie par Julien cite « Garder mon application
  WhatsApp Business ». (1) En `apporte`, la page `/brancher` ouverte par le lien de Claude n'a ni « Retour » ni ce
  bouton, et Claude la dit avant le lien : n'y garder que le numéro libre, avec l'avertissement que la fenêtre ordinaire
  le fait quitter l'application et que Meta le refuse tant qu'il y est. (2) En `fourni`, la console la montre encore
  (`ParcoursNumero.tsx`), Claude non : `slice(0, 2)`, comme Claude. (3) Les commentaires de `ParcoursNumero.tsx` et de
  `outils-numero.ts` qui la cachent en coexistence parce qu'elle « la contredirait » : la raison est désormais que le
  numéro est déjà choisi.
- **Une capture et un film montrent encore les anciens prérequis** : l'étape 2 de « Connecter mon numéro WhatsApp »
  (`site/img/aide/connecter-mon-numero-whatsapp/etape-2.webp` et `-en`, les anciens points 2 et 3, deux choix sans
  « Garder ») et l'affiche du film `claude-numero` (FR et EN, aussi `og:image` de la page développeurs « Connecter son
  numéro »). La capture se refait par `npm run aide:captures`, le film dans `~/engageme-motion` ; un fichier remplacé
  sous le même nom prend un `?v=` incrémenté dans chaque page qui le cite.
- **La carte Codex de `/integrations/`** mène aux pages développeurs : « Installer le plugin » y donne depuis le
  2026-11-10 les commandes de Codex (installer, relier), et l'accueil des développeurs ses trois étapes depuis le
  2026-11-16 ; reste l'essai 121 (Julien garde la carte telle quelle en attendant, 2026-10-24).
- **Remplacer un numéro relié par QR code par un numéro fourni** : `relierApplication` et `preparer` refusent un espace
  déjà relié (`deja_relie`), donc un marchand qui a relié le numéro de sa boutique ne peut pas passer à un numéro fourni
  pour le protéger (sort des conversations, des fiches, du cache `@lid` et du crédit offert à décider).

## 🟡 Shopify depuis la console : ce que les relectures laissent (2026-10-22)

Plan : `docs/superpowers/plans/2026-10-22-shopify-console.md`.

- **La catégorie n'est pas relue à l'approbation** : Meta peut reclasser à la revue un message de commande en
  marketing ; l'activation le branche alors, et sans consentement chaque confirmation sort en `sans_consentement`.
  Relire la catégorie dans `activerSelonStatut` (le filet l'a sous la main, `statutsDuModele` rend `category`) et ne
  pas activer hors `CATEGORIES_ADMISES`, avec un e-mail qui le dit.
- **Un branchement console à moitié fait** (boutique écrite, abonnement des webhooks en échec) n'a ni trace d'audit ni
  état persistant : la carte dit « branchée » à la relecture. Le refus le dit au moment même ; il faudrait un état
  « événements non abonnés » et un bouton pour réessayer.
- **`disconnect_shopify` dit que le RGPD reste honoré** : faux pour une boutique de la console. `ADRESSE_WEBHOOKS` est
  en dur (`api.messagingme.app`) au lieu de `adresses-publiques.ts`.
- **Le mode opératoire n'a pas de captures** : le texte seul, pour l'instant (les captures se prennent sur l'app d'essai
  « Messaging Me essai sans CLI », à supprimer ensuite avec les apps du lot 0).
- **La carte n'arrête pas un message seul** : seul « Couper » arrête tout ; un message arrêté depuis Claude Code se
  reprend par l'assistant (nouveau modèle chez Meta).
- **Le prénom de secours** (2026-10-23) : toute langue autre que le français reçoit « there » (un modèle espagnol écrirait
  « Hola there ») ; et Claude Code n'en est pas prévenu (description de `set_shopify_message`, skill `shopify` du plugin :
  le dire coûte `doc:md` et une montée du plugin). Un texte « Cher {prénom} » donnerait « Cher à vous ».
- **Shopify réutilise le même paiement pendant des jours** pour un même navigateur (mesuré : un paiement créé le 21,
  repris le 23) : un client qui abandonne de nouveau dans la semaine n'a pas de seconde relance (une par jeton).
- **Une adresse incomplète n'est pas transmise par Shopify** (essai réel du 2026-10-23 : pays des États-Unis sans État) :
  depuis `d9465d77` le corps n'est plus rejeté, mais un téléphone saisi SEULEMENT dans cette adresse ne nous arrive pas, et
  le panier ne peut pas être relancé. Relire la forme reçue dans `shopify_forme_inattendue` au prochain cas.
- **Le ménage des modèles** ne garde pas les scénarios, les étages de repli ni l'API `/v1` qui enverraient un modèle de
  l'assistant par son nom (la fiche d'aide le dit) ; un réessai 131026 d'une campagne terminée non plus.

## 🟡 Le connecteur Shopify : le lot 2 et ce que la relecture du lot 1 laisse (2026-10-22)

Plan : `docs/superpowers/plans/2026-10-21-connecteur-shopify.md`.

- **Ce que la relecture du lot 2 laisse** : (1) le balayage des paniers tourne dans la minuterie de l'API ; sur
  Scaleway Serverless Containers, le processeur d'une copie sans requête en cours est bridé, donc la minuterie peut ne
  pas tourner : à remesurer à la bascule (ou passer le balayage dans une route appelée par un cron). (2) La réclamation
  n'a pas d'index partiel (`ferme_le is null and relance_le is null`) : sans objet au volume d'aujourd'hui, à poser
  quand `shopify_paniers` grossit, son prédicat mot pour mot celui du `where`. (3) Un checkout modifié après la purge
  de son panier (sept jours) écrit une ligne neuve, relançable une seconde fois : la clé d'envoi ne vit que 24 h.
- **Ce que la relecture du lot 3 (import des clients) laisse** : (1) aucun test ne joue `importerClients` avec le vrai
  `importContacts` et un vrai magasin, ni l'attente préventive du seau de Shopify, ni l'épuisement des cinq freinages ;
  (2) le refus « au-delà des places libres » ne porte pas le lien de l'offre que `LimiteOffreError` donne ; (3) lire
  `extensions.search` (l'avertissement de Shopify sur un champ de recherche invalide) dirait si le filtre des abonnés
  cesse un jour d'être reconnu.
- **La mesure sur une boutique en PRODUCTION** (décision 13 de Julien) : le téléphone arrive-t-il dans les webhooks sans
  déclarer à la main l'accès aux données protégées ? Sinon, la skill guide ce geste.
- **Les jaunes de la relecture** : l'affirmation du consentement n'a que sa colonne et une ligne de journal (pas
  d'entrée d'audit, pas d'historique), et `disconnect_shopify` n'audite pas ; « Dernier événement reçu » ne bouge que
  pour un événement qui a un message branché ; l'occasion de l'e-mail de demande d'accès sans client ni commande vaut
  `<domaine>::<jour>` ; après la reprise d'une boutique coupée par un autre espace, les fiches de l'ancien ne sont plus
  joignables par `customers/redact` ; `purgerEvenements` parcourt toute la table (index sur `(tenant_id, recu_le)`) ;
  un envoi scellé dont l'issue n'a pas été notée se renverrait sur un réessai de plus de 24 h.
- **Les rôles `anon` et `authenticated` de Supabase** ont tous les droits sur les tables de `public` (constaté à la
  relecture de 0246) : sans objet tant que l'API de données ne sert pas, à oublier après la bascule Scaleway.

## 🟡 Le champ de base « Nom » : ce qui ne le suit pas encore (2026-10-21)

Plan : [docs/superpowers/plans/2026-10-21-champ-nom-et-selecteur.md](docs/superpowers/plans/2026-10-21-champ-nom-et-selecteur.md).

- **Formulaires WhatsApp et import CSV** : « Nom », « Nom de famille », « Last name » vont encore vers le nom du profil
  (`web/lib/flow-mapping.ts`, `src/crm/recognize.ts`), que le message suivant réécrit. Les faire pointer vers
  `nom_de_famille` change la destination de formulaires existants : à décider avec Julien.
- **Le panneau Détail de l'Inbox** compose prénom et nom du profil (`InboxDetail.tsx`) : prendre le nouveau « Nom »
  quand il est rempli.
- **`GET /v1/fields` et `list_fields`** décrivent le nom comme un attribut, et ne listent pas les champs de base.
- **Les autres sélecteurs de champ** (bloc Action, filtres de contacts) ne proposent pas encore les champs de base en tête.
- **Les jaunes de la relecture** :
  - le sélecteur des boutons-liens (`TemplateForm.tsx`, vers la ligne 120) ne propose plus `nom_de_famille`
    (`customFieldsOnly` l'en retire) et y appelle « Nom » le profil : ajouter « Nom », relibeller `nom` en « Nom WhatsApp » ;
  - une écriture d'agent (IA ou Meta, `mergeFieldsByPhone`) sur Prénom, Nom ou Email ne matérialise pas la ligne
    `user_fields` : la valeur est sur la fiche, mais `champsDeLaFiche` (filtres, ciblage, conditions) ne la propose
    qu'après une édition de fiche. Appeler `ensureFieldByKey` quand `socleField(cle)` ;
  - `ChoixTypeOutil.tsx` lit encore `listUserFields` pour le seul cas d'erreur, et `LIENS.champ` n'est plus affiché :
    retirer les deux ;
  - le constructeur de Flow (`BASE_SAVE_FIELDS`, `web/lib/flow-mapping.ts`) appelle encore « Nom » le profil WhatsApp.

## 🟡 L'outil enchaîné et « Qualifier et transférer » : ce que les deux relectures laissent (2026-10-20)

Plans : [outil enchaîné](docs/superpowers/plans/2026-10-20-outil-enchaine.md) et
[qualifier et transférer](docs/superpowers/plans/2026-10-20-qualifier-transferer.md). Tout est en production.

- **Une écriture de champ sur un contact absent est comptée comme réussie** : `ecrireChamp` ne dit pas qu'il n'a touché
  aucune ligne, donc l'étape n'entre pas dans `non_abouti`.
- **Un bloc qui dépasse le délai dans un enchaînement SANS scénario** : son issue est inconnue, le modèle est rappelé et
  peut rappeler l'outil, donc le bloc repartir. Seul l'enchaînement qui finit par un scénario est traité en issue
  inconnue (`executor.ts`).
- **Un transfert coupé par le délai** n'est pas non plus une issue inconnue : le modèle est rappelé, un second transfert
  rend `mainPrise: false`. Sans dégât (les gestes sont idempotents), comme « Passer la main » avant ce lot.
- **L'assistant de construction ne voit pas les scénarios visés par les étapes d'un enchaînement** (il voit ceux de
  « Lancer un scénario »).
- **Tests d'intégration manquants** : la garde d'isolation sur un TABLEAU de scénarios (`SCENARIOS_DE_L_ESPACE`) et la
  chute de l'autonomie quand un `PATCH` rend un enchaînement irréversible.
- **La fenêtre de concurrence du camp** (`src/agent/camp.ts`) : deux activations opposées à la même seconde passent
  toutes les deux. Documentée, sans verrou ; le geste suivant refuse de prolonger l'incohérence.
- 🟠 **Le texte du modèle perdu quand il appelle un outil dans la même réponse** (vu sur l'agent Pigier de la sandbox :
  une réponse vide après un appel d'outil ; contourné en retirant `lire_contact` et par une consigne). Le soupçon porte
  sur `src/agent/brain.gateway.ts` (le traitement d'une réponse qui porte du texte ET un appel). À diagnostiquer en lot
  séparé (skill `diagnostic-agent-ia`), sur une conversation rejouée.

## 🟡 L'enregistrement d'un scénario identique ne devrait rien écrire (2026-10-20)

- Côté serveur, `PATCH /tenants/:tenantId/workflows/:id` réécrit le graphe entier, relit le code de l'espace et
  redéclare les étiquettes même quand le graphe reçu est celui du brouillon. La console n'envoie plus de graphe
  identique (`web/lib/cadence-enregistrement.ts`), mais un onglet resté ouvert sur une version précédente de la console le
  peut encore : comparer au brouillon et répondre sans écrire. Le scénario E de l'incident « trop de requêtes » du 2026-10-20 (journal).

## 🟡 Offres v2 : retirer la colonne du quota d'envois d'avant (2026-10-17)

`tenant_settings.api_quota_envois_jour` (0208) n'est plus lue depuis la livraison 2 des offres v2 (les modèles et les
réponses ont chacun leur colonne, 0241). Aucun espace n'y avait de valeur (sonde du 2026-10-17). Elle se retire par une
migration APRÈS le déploiement de la livraison 2 : l'ancien code la nomme.

## 🟡 Offres v2 : les jaunes de la relecture de la livraison 7, les sièges payants (2026-10-19)

- **Un Pro prélevé en SEPA ne peut pas acheter de siège** : `pending_if_incomplete` n'accepte pas le prélèvement SEPA, la
  route rend alors 422 « réessayez ». Vérifier dans le tableau de bord Stripe les moyens de paiement du Checkout du Pro ;
  s'il y a du SEPA, un refus dédié (« ajoutez une carte depuis le portail »).
- **Les codes promo du Pro s'appliqueraient aux sièges** s'ils ne sont pas restreints au produit Pro : le vérifier chez
  Stripe (geste de Julien) et l'inscrire à l'essai réel.
- **`invoice.payment_failed` de motif `subscription_update` est supposé venir d'un siège** : vrai tant que le portail reste
  fermé au changement de formule. Le jour où il s'ouvre, filtrer sur les prix de siège des lignes de la facture.
- **Le CHECK de `abonnements_offre.sieges` (0 à 1 000)** ferait échouer le webhook en boucle sur une quantité posée à la main
  au-delà : borner la valeur relue (et alerter) plutôt que la refuser.
- **Le membre gelé d'un Pro** lit « Passez en Entreprise » alors que son administrateur pourrait acheter un siège : une
  phrase qui le dit, sans prix (il ne paie pas).
- **Pas d'outil MCP pour acheter un siège** : `get_plan` dit les sièges et leur prix, l'achat reste dans la console.

## 🟡 Offres v2 : les jaunes de la relecture de la livraison 6, l'essai de 14 jours (2026-10-19)

- **La fin d'un essai sans paiement alerte comme la fin d'un Pro payant** : `surFinDuPro` ne distingue pas un essai
  abandonné d'un client qui part. Dire « essai non converti » dans l'alerte (la ligne porte `essai_fin_le`).
- **« Un seul essai par espace » se contourne** : deux sessions Checkout ouvertes avant la première ligne
  `abonnements_offre` donnent chacune un essai, et une ligne du mode test de Stripe compte comme un Pro passé. Poser la
  règle au webhook (refuser un second essai) si l'abus apparaît, pas avant.
- **Un essai terminé plus tôt** (le client paie avant la fin) garde `essai_fin_le` dans le futur : la page Offre dit
  encore « votre essai se termine le… » jusqu'à cette date. Effacer la colonne à la première facture payée de l'essai.

## 🟡 Offres v2 : les jaunes des relectures des livraisons 4 et 5 (2026-10-19)

- **Une Entreprise réglée sur devis à une valeur de la grille** (5 000 ou 100 contacts) lit « Passez en Entreprise » ou
  « Passez en Pro » : `offreQuiLeve` (`src/offres/refus.ts`) devine l'offre par la valeur. Passer l'offre de l'espace au
  refus et répondre « Contactez-nous » à une Entreprise.
- **Les nombres des e-mails de limite** sortent en « 5000 » (`valeurs.limite`, `limite_pro`), quand les refus disent
  « 5 000 » : une forme `nombre` du rendu, écrite dans la langue de la personne.
- **Ce que la console montre encore au Pro sans donnée derrière** : les conditions « Dernière analyse »
  (`web/components/ConditionBuilder.tsx`), les filtres de contacts sur l'analyse (`src/crm/contact-filters.ts`) et
  l'onglet Analyse de la fiche. Les griser hors de la fonction `analyse`, comme les déclencheurs d'automation.
- **La page des tarifs (livraison 8)** : poser les `offers` sur le `SoftwareApplication` de l'accueil (spec du lot 6), et
  `og:locale:alternate` sur les pages françaises comme sur `/developpeurs/`.
- **La trace `cle_api.creee` d'une clé créée par Claude** dit `via: 'mcp'` mais pas QUELLE autorisation OAuth : y
  ajouter l'identifiant d'accès, comme le journal de l'API.

## 🟡 Le bloc Attente en secondes : ce que la relecture laisse (2026-10-20)

Livré le 2026-10-20 (moteur `82a775bb` en production, console `71c25867`). Jaunes de la relecture du lot, pas commencés :
- **Le débit sous charge** : 4 reprises par processus (`WORKFLOW_REVEIL_COURT_CONCURRENCY`). Une campagne de milliers
  de destinataires avec une pause en secondes ne la tient pas à la seconde ; la mesurer avant d'annoncer mieux.
- **Une boucle « modèle, Attente 1 s, retour »** se cadence soixante fois plus vite qu'en minutes, avec des modèles
  facturés : la publication ne bloque que les messages de session.
- **Des entrées périmées dans la file en mémoire** : sous retard, une pause de 1 s peut tomber à 0 grâce à la
  tolérance de 2 s. Sans doublon.
- **L'indicateur sur un vieux message** : après une longue pause suivie d'une pause en secondes, `last_message_id` peut
  dater de plusieurs jours ; le refus de Meta est avalé mais bruite le journal.

## 🟡 L'API Groups de WhatsApp : à garder, sans client pour l'instant (2026-10-16)

- **L'étude** : `docs/ETUDE-API-GROUPS-2026-10-16.md`. 8 participants au plus, coche verte obligatoire, pas de
  Coexistence, pas de boutons ni de listes dans un groupe, facturation par participant.
- **Ce qui relance le sujet** : un client qui a la coche verte et un cas réel à 8 personnes au plus. Rien à construire
  avant.

## 🟡 Le code de connexion par WhatsApp, les modèles « authentification » de Meta (2026-10-16)

- **Le besoin** : le fondateur de SaaS veut envoyer un code de connexion ou de vérification par WhatsApp
  (`docs/superpowers/specs/2026-10-16-cas-d-usage-par-profil-design.md`). `create_template` n'accepte aujourd'hui que
  les catégories utilitaire et marketing.
- **Ce qu'il faudrait** : la catégorie « authentification » de Meta (un modèle au texte imposé, avec le code et un bouton
  pour le copier), son envoi par l'API avec le code en paramètre, et ce que Meta facture pour cette catégorie (lire
  `brain/MESSAGINGME.md` avant d'affirmer un prix). Pas commencé.

## 🟡 Le canal 360dialog est retiré du code (2026-12-25) : ce qui en reste en base et ailleurs

- **Deux colonnes que plus rien ne lit** : `waba_credentials.fournisseur` (migration 0239) et `medias_meta.fournisseur` (0288,
  dans la clé primaire, écrite `'meta'` par `src/meta/memoire-medias.pg.ts`). Les retirer demande deux temps : le code cesse
  d'écrire la seconde, puis une migration APRÈS le déploiement, une fois qu'aucune image d'avant ce retrait n'est plus un
  retour arrière possible (elle lit encore la première).
- **`D360_WEBHOOK_SECRET`** reste posée, sans effet, sur le conteneur de l'API et dans le `.env.prod` de la machine des workers :
  à retirer avec une autre variable (un PATCH du conteneur remplace TOUTES ses variables).
- **Chez 360dialog** (geste de Julien, du rangement) : retirer notre adresse des destinations du numéro d'essai. Aucun appel
  n'est arrivé en un mois, et l'adresse rend désormais 404.
- **La déconnexion d'un numéro fourni dit deux choses contraires** (vu en passant, d'avant ce retrait) : « Le numéro reste à
  vous : vous pouvez le connecter ailleurs », puis « il est perdu ». L'Accueil (`web/app/accueil/page.tsx`) et la page du oui
  (`src/mise-en-ligne/envois.ts`) portent les deux phrases.

## 🟠 Après la bascule Scaleway (2026-10-26) : le ménage

- **La fin de l'observation : le VPS est fait le 2026-11-03** (accord de Julien, journal du jour) : conteneurs et
  images Messaging Me supprimés, tâche `sauvegarde-base.sh` retirée et ses neuf copies effacées, `/home/ubuntu/mba`
  effacé avec son `.env.prod` et ses copies. Des deux outils qui le lisaient, un seul reste, le guetteur du pont des codes,
  avec sa propre clé (`/home/ubuntu/otp-asterisk/.cle-gateway`). Restent :
  - **Supabase** (Londres, hors UE, figé depuis le 2026-10-26) : mis en PAUSE puis supprimé par Julien dans son tableau
    de bord, le projet n'étant visible d'aucun connecteur de Claude. Le `DATABASE_URL` du `.env` du poste y pointe
    encore : à repointer ou retirer avant, sinon `npm run migrations` échoue.
  - L'hôte NPM 21 de `mba.` (inerte, le nom n'existe plus chez Cloudflare).
- **Le pont des codes RESTE sur le VPS d'OVH** (décidé le 2026-10-26) : `otp-asterisk` a son dossier, son compose et
  ses identifiants DIDWW, il poste à `api.` et marche donc chez Scaleway sans rien changer ; le VPS reste (il porte
  d'autres clients), dans l'Union européenne. Seulement si le VPS entier s'arrête : une petite machine Scaleway avec
  une adresse publique et un pare-feu ouvert à DIDWW seul (jamais la machine des workers, qui reste sans adresse
  publique), le trunk SIP repointé chez DIDWW (Julien), puis un vrai appel de vérification de Meta.
- ✅ **La base jetable `mm-banc`** et son secret supprimés le 2026-10-26 (accord de Julien).
- ✅ **Le code d'avant la bascule**, nettoyé le 2026-10-26 : l'origine `mba.messagingme.app` des rapports CSP
  (`src/index.ts`), la valeur par défaut d'`APP_URL` et les commentaires du pooler (`src/config.ts`), le repli de la page
  MCP. Les relais `/r/`, `/m/`, `/mcp` et `/api/backend/*` de la console RESTENT : inertes chez Vercel (sans
  `BACKEND_URL`, ils visent `localhost`), ils servent la topologie du développement et des e2e, et les retirer en
  production n'y changerait rien de mesurable (lot 7, tâche 5, close sans geste). L'erreur de propriétaire du schéma
  `public` est admise par la copie (`DEPLOY.md`, reprise après sinistre).
- **Lire la production d'un poste** : le `DATABASE_URL` du `.env` local vise encore Supabase. Le pointer vers
  l'ANCIENNE base est voulu tant qu'elle existe (rien ne casse la production par erreur) ; une sonde en lecture seule
  de la vraie base passe par la machine (`DEPLOY.md`). `npm run migrations` d'un poste ne dit donc plus l'état de la
  production.

## 🟡 Le conteneur serverless sous un pic : ce que le banc du 2026-10-26 laisse

Mesuré sur le conteneur d'essai (`scripts/banc-serverless.mts`, journal du même jour), à 150 requêtes en parallèle,
180 fois le trafic réel : rien ne bloque la bascule, deux points à reprendre quand la charge viendra.
- **La montée depuis une seule copie** : sous un pic soudain, passer de 1 à 3 copies prend environ 50 s, avec des
  délais de connexion pendant ce temps (355 sur les 50 premières secondes). Meta rejoue un webhook refusé, un client de
  l'API non. Si une campagne ou un client `/v1` fait ce pic, `min_scale` à 2 (environ 40 € par mois de plus) ou un
  seuil de requêtes simultanées plus bas que 50 (`ops/scaleway/conteneur-api.json`), à remesurer par le même banc.
- **Après une relève sous charge**, la nouvelle version n'est pas remontée à trois copies et le débit a chuté, pendant
  que chaque requête de la base d'essai (DB-DEV-M, processeur partagé) passait d'environ 24 à 100 ms. À rejouer sur
  une base de la gamme de production avant d'en tirer une règle : la mesure ne sépare pas l'autoscaler de la base.
- La liste des origines des rapports CSP nomme encore `mba.messagingme.app` (`src/index.ts`, `cspRapports`) : à
  retirer au prochain lot qui touche ce câblage.

## 🟡 Lot 5 de la bascule, le connecteur HubSpot chez Scaleway : ce qui reste (2026-10-15)

- 🟡 **Retirer le connecteur du VPS après quelques jours d'observation** : ses deux conteneurs arrêtés, l'hôte NPM
  `mm-hubspot.messagingme.app`, le dépôt nu `vps` (et le remote du même nom dans `~/mm-hubspot`), puis ses schémas
  `mmhs` et `pgboss_mmhs` chez Supabase, figés depuis 06 h 49 UTC le 2026-10-15. Effacer ensuite les copies
  `.env.prod.avant-lot5-20261015` et `.env.prod.avant-mm-lite-20261014` du VPS, qui portent des secrets.
- 🟡 **Sa base passe en gamme production au premier vrai client HubSpot** (DB-DEV-S aujourd'hui, sans engagement de
  service, choix de Julien pour un portail cobaye).

## 🟡 Deux balayages de fond qui relisent leur table (audit des index du 2026-10-17)

- **Le contrôle des conversations** (`src/inbox/store.pg.ts`, la requête triée par `control_changed_at`) et **la vectorisation de la
  connaissance** (`fichesAVectoriser`, `src/agent/knowledge.pg.ts`) lisent leur table presque en entier, au plus une fois
  par minute : quelques dizaines de millisecondes à 100 000 lignes. Leurs conditions sont des « ou », qu'un index sert
  mal. À remesurer quand une de ces tables dépassera la centaine de milliers de lignes. Tout le reste des requêtes
  jouées en production est servi par un index (audit en lecture seule, valeurs réelles, journal du 2026-10-17).

## 🔴 Lot 2 du bilan des audits : la reprise après sinistre, ce qui reste (2026-10-14)

L'exercice de restauration est fait et réussi (journal du 2026-10-14 : 29 secrets sur 29 déchiffrés sur une copie
jetable, copie identique à la production). Restent :

- ~~**Après la bascule Scaleway** : retirer la tâche planifiée de sauvegarde du VPS~~ **fait le 2026-11-03**.
  L'exercice sur un instantané de `mm-prod-db` est fait le 2026-12-08, et la section reprise de `DEPLOY.md` réécrite pour
  Scaleway le 2026-12-25. Reste à exercer la reprise jusqu'au bout sur une base restaurée : son certificat renouvelé, ses
  secrets déchiffrés, puis l'app basculée dessus.
- 🟡 **La reprise d'un écouteur établi qui tombe n'est éprouvée par aucun test** : elle appartient à pg-boss
  (`listen` de `pg-boss/dist/db.js`, lu le 2026-10-14). Un test d'intégration qui coupe la connexion d'écoute
  (`pg_terminate_backend`) et mesure le réveil garderait une montée de version de pg-boss ; il ne tourne qu'en CI.
  Même chose pour l'arrêt puis le redémarrage d'une même instance, sur lequel repose la nouvelle tentative au
  démarrage (`PgBossQueue.start`) : sûr à la lecture de pg-boss 12.25.1, jamais exécuté sur un vrai Postgres.
  ⚠️ Vécu le 2026-11-05 : un écouteur coupé d'un SEUL côté ne produit aucune erreur, pg-boss ne le voit pas. La sonde
  TCP (`SONDE_TCP`, `5aca4c54`) en fait une erreur ; le test à écrire couvre donc aussi ce cas, pas seulement
  `pg_terminate_backend` (qui envoie une erreur au client, et que pg-boss gérait déjà).
- 🟡 **Une garde de Santé qui passe au ROUGE quand l'écouteur manque en base** (relecture du lot `5aca4c54`). Sans
  écouteur, chaque entrant attend le filet de 5 s : la carte « Messages entrants » plafonne à l'ORANGE (seuil rouge
  30 s), et la panne du 2026-11-05 a duré de la nuit au lendemain midi. La veille de Santé lirait
  `pg_stat_activity` (une connexion `LISTEN` attendue tant qu'un rôle consomme une file notifiée, `ecouteLesFiles`).
- 🟡 **Un test d'intégration du vidage de l'analyse** (relecture du lot `5aca4c54`) : trois boucles enregistrées, un seul
  espace, jamais plus d'une analyse en vol. Le plafond par espace partagé entre les boucles vit dans pg-boss (suivi par
  NOM de file, lu dans `manager.js`), et `queue-group-concurrency.integration.test.ts` ne couvre pas le cas vidé.
- 🟡 **Décider d'un plafond de dépense de l'analyse sur NOTRE clé Anthropic** : le vidage continu (`5aca4c54`) a retiré
  le frein involontaire d'une analyse par tour de 30 s (environ 6 par minute pour toute la plateforme, 70 désormais).
  Le total d'une rafale ne change pas, elle se paie seulement plus vite ; aucun plafond n'a jamais existé.

## 🟠 Lot 6 du bilan des audits : ce qui reste après la CSP de la console (2026-10-14)

La première livraison (plan `docs/superpowers/plans/2026-10-14-lot6-csp-console.md`) autorise l'API dans `connect-src`,
fait échouer tout e2e qui viole la CSP et joue la suite dans les deux topologies. Décisions de Julien du 2026-10-14 : un collecteur en table, pas de nonces
pour l'instant, un jeton Docker Hub (posé par Julien, branché au lot B1), et les contrôles de CI laissés au choix de
l'implémenteur. Restent :

- ~~**Observer, puis passer en blocage**~~ et ~~**l'aperçu d'un modèle à en-tête vidéo**~~ : **faits le 2026-11-03**
  (journal du jour). La table n'a pas été vidée : ce qui est arrivé après le déploiement se lit par `dernier_vu` (pas
  par la seule disposition, que WebKit n'enverrait pas). Reste à la relire après le premier vrai passage par
  `/brancher`, par une connexion depuis `/publicites` et par l'aperçu d'un modèle vidéo (essai réel 214).
- **Resserrer `img-src`** (aujourd'hui `https:`), gain faible tant que `script-src` garde `'unsafe-inline'` : un script
  injecté sort le jeton par une navigation (`location`, `window.open`), que la CSP ne régit pas. Le vrai levier reste les
  nonces ; `img-src` se resserre avec eux.
- **Les nonces** (retirer `'unsafe-inline'` des scripts), écartés pour l'instant : ils imposent le rendu à la demande
  de chaque page sur Vercel, qui sert aujourd'hui des pages statiques.
- **Les deux exceptions de l'audit** (`scripts/audit-exceptions.json`, la copie de postcss embarquée dans next 15)
  échoient le 2026-12-14 : passer à next 16 d'ici là, ou les revoir. vitest 5 (failles critiques en développement
  seulement) attend aussi une montée de version majeure.


## 🟡 Marketing Messages API et éditeur de modèles : ce qui reste (2026-10-14)

Plans `docs/superpowers/plans/2026-10-14-mm-api-envoi.md` et `2026-10-14-duree-validite-modeles.md`.

- **Le badge « API MM Lite » de l'Accueil ne traduit pas `PENDING_VALID_PAYMENT_METHOD`** (`mmLiteBadge`,
  `web/lib/format.ts`) : Groupama PJ, test1310 et superchat voient le mot anglais brut, en ambre. Le traduire (« En
  attente d'un moyen de paiement chez Meta »), et revoir les autres valeurs de `marketing_messages_onboarding_status`
  que Meta peut rendre.
- **Lot B, l'en-tête GIF (validé par Julien)** : Meta documente la CRÉATION (format `GIF`, un mp4 de 3,5 Mo au plus)
  mais pas le paramètre d'ENVOI. D'abord le mesurer : un modèle GIF approuvé sur « Messaging Me Tech SANDBOX », un envoi
  réel vers le téléphone de Julien, avec son accord. Ensuite seulement l'éditeur, les douze fichiers qui connaissent les
  formats d'en-tête, et une garde : un modèle GIF ne part QUE par la MM API (la Cloud API le refuse), donc ni sur un
  compte non activé ni par le repli de 134101.

## 🟡 Lot 4 de la bascule, le banc à Amsterdam : ce qu'il laisse (2026-10-14)

- 🟡 **Le plafond global ne garde pas la latence au-delà de la capacité.** Posé à 2 100 par 10 s, avec 315 appels/s
  tentés, « Free d'abord » tient mais le p95 monte à 20 s, contre 217 ms à 300 appels/s sans plafond
  (`docs/JOURNAL-TECHNIQUE.md`, 2026-10-14). Un refus ne coûte pas d'écriture ; la cause probable est la ligne UNIQUE
  du compteur global (`CLE_GLOBALE`, `api.zz-plateforme` dans `compteurs_debit`), écrite par chaque appel accepté. À prouver d'abord (attente
  de verrous sur cette ligne pendant l'épreuve), puis, si c'est elle, répartir le compteur sur plusieurs lignes par
  fenêtre et sommer à la lecture. Sans urgence : le trafic réel est très en dessous de 200 appels/s. Rejoué sur la
  vraie gamme le 2026-10-15 : plafond à 3 500 par 10 s, 525 appels/s tentés, p95 de 3,3 s, toujours ce symptôme.
- 🟡 **`scripts/banc-api.sh` hérite de l'umask de l'appelant.** Lancé depuis une session en `umask 077`
  (2026-10-15), il clone des sources illisibles pour l'utilisateur non root de l'image, et le banc s'arrête à sa garde
  (`ERR_MODULE_NOT_FOUND` sur `garde-banc-cli.mts`). Poser `umask 022` avant le clone, `umask 077` restant pour le
  fichier des secrets du banc.

## 🟡 Lot 1 de la bascule, le portail HubSpot lu par le connecteur : ce que la relecture laisse (2026-10-14)

- 🟡 **Un état « inconnu » distinct de « non connecté » à l'écran.** Quand le connecteur ne répond pas, l'Accueil dit
  « HubSpot non connecté, aucun portail n'est relié » avec le bouton « Connecter HubSpot », et cache la synchro et la
  déconnexion complète (`web/app/accueil/page.tsx`) ; l'écran HubSpot des Paramètres propose « Connecter HubSpot » au
  lieu du choix des fonctions (`web/components/ReglageHubspot.tsx`, depuis le lot 1bis ; « Créer des tâches », lui, se
  grise quand le mode du portail n'a pas été lu). Rien de destructeur (l'extinction relit côté
  serveur et répond 503 ou 409, « Connecter » ne fait qu'une réinstallation), mais l'écran invite à agir sur une
  fausse base pendant un hoquet. Il faudrait que `GET /account-status` et `GET /settings` disent « on ne sait pas »
  au lieu de `connected: false`, et que les deux écrans l'affichent.

## 🟡 Dossiers, second facteur, Inbox, menu du compte : ce qui reste (2026-10-13)

- **Le rangement d'un template supprimé se nettoie côté serveur** : `DELETE /templates/:name` ne retire pas sa ligne de
  `template_dossiers` ; la console le fait après la suppression, sans conséquence si elle échoue (un nom orphelin ne
  s'affiche nulle part), mais un appel direct à l'API laisse la ligne.
- **La lecture des dossiers de scénarios est ouverte à toute session de l'espace**, alors que la page Scénarios est
  réservée aux admins : décision de la spec, à confirmer avec Julien.
- **Le compteur de caractères des templates** n'est pas relié à son champ (`aria-describedby`) : un lecteur d'écran ne
  l'annonce pas.
- **Les compteurs du menu de l'Inbox font deux lectures de non-lus de plus** (`UNREAD_SQL`, servi par l'index partiel
  0092) : à remesurer au banc.
- **Essai 99 : `import_site` échoue sur la page d'accueil d'un site** (`https://www.verifiermondevis.fr/`, avec ou sans
  barre finale, seule ou dans une liste) en « échec interne de l'outil », alors que les autres pages passent.
- **La limite d'un corps de template MARKETING chez Meta** (550 caractères, affirmée par un tiers, non confirmée par la
  doc de Meta) : le compteur reste à 1 024 ; un essai de soumission ne se fait qu'avec l'accord de Julien.

## 🟡 Lot 10, le plugin Claude Code : ce qui reste hors périmètre (2026-10-12)

- **La skill d'import de contacts** (un fichier en vrac : analyse, correspondance des champs, import).
- **Cursor et les autres clients** : le plugin ne sert que Claude Code ; les skills au format `SKILL.md` serviraient
  aussi Cursor.
- **Un serveur qui refuse un outil appelé avant son étape** (la troisième couche du plan) : `get_setup_state` conseille
  sans bloquer.
- **La licence du plugin**, à trancher avec celle du SDK (section ci-dessous) : le dépôt public n'en porte aucune.
- **Être trouvé dans Claude Code sans ajouter notre catalogue** (question de Julien du 2026-10-13) : l'onglet Discover
  ne liste que les catalogues ajoutés, et par défaut seul celui d'Anthropic (`claude-plugins-official`, accès par un
  contact partenaire). La voie ouverte : le répertoire de claude.ai (`claude.ai/directory/manage`, compte payant,
  revue et scan de sécurité à chaque version), le plugin ET le connecteur MCP soumis à part, depuis la même
  organisation. Bloquant avant d'y aller : une licence, une politique de confidentialité, un contact support, un
  README qui décrit les données échangées, trois exemples d'usage, un compte de test peuplé ; et une question à
  `mcp-review@anthropic.com` sur la règle « ni publicité ni contenu sponsorisé » face à nos envois de modèles
  marketing.
- **L'installation en une commande** (`/plugin install messagingme --marketplace messagingme/messagingme-plugin`) :
  demande Claude Code 2.1.275 ou plus ; les pages gardent les deux commandes tant que les versions plus anciennes
  circulent.

## 🟡 Lot 14, la tenue en charge : ce que la spec laisse hors périmètre (2026-10-12)

- **La durée limite des requêtes** (`statement_timeout`) sur le pool applicatif : à juger sur la mesure du banc (B). Le
  pooler en mode transaction ne prend pas tous les paramètres de session, donc la poser demande une vérification à part.
- **Le téléchargement des médias reçus n'a aucune borne de concurrence** : une rafale d'images entrantes ouvre autant
  de téléchargements chez Meta. À borner si le banc le montre.
- **Une seconde copie de l'API, une base plus grosse** : seulement sur la mesure, par décision de Julien (le budget du
  pooler et sa procédure : `DEPLOY.md`, « Ajouter une copie d'API »).
- **Cloudflare Pro** reste dans sa propre entrée plus bas (décision du 2026-10-12 : le plafond vit dans l'API).
- **Préremplir les clés connues au démarrage** (relecture du 2026-10-12) : un démarrage oublie toutes les empreintes
  résolues (`ClesResolues`, en mémoire), et chaque clé repasse par le budget des lectures spéculatives. Relevé à 600,
  il couvre cent intégrateurs ; mais une attaque soutenue juste après un déploiement le garderait vide, et toutes les
  clés (relais de Meta compris) prendraient des 429 tant qu'elle dure. Piste : charger au démarrage les empreintes
  utilisées récemment (`last_used_at`), plutôt que relever encore le budget.
- **Les lots de fiches refusés faute de place lourde** : au banc, à 15 lots par seconde sur une copie, une bonne part
  des `POST /v1/contacts/batch` rendait 429 (`API_MAX_LOURDES_SIMULTANEES` vaut 1, tenu à la moitié du pool par son
  test). C'est le comportement voulu, mais il se revoit avec la cible : plus de copies, ou un pool plus grand.

## 🟡 « Déconnecter le numéro » : ce que la relecture laisse (2026-10-10)

Corrigés avant le premier push : compte WhatsApp partagé épargné, numéro fourni seulement à chiffres égaux, campagnes
RCS laissées vivantes, pause HubSpot remise à zéro, jeton illisible traité en « invalide », échecs chez Meta dits à
l'écran et en Telegram, boucle de purge bornée. Restent :

- **La clé du relais de l'agent de Meta (`tenant_settings.mba_relais_cle_id`) n'est pas révoquée** : le connecteur
  EngageMe chez Meta garde une clé valide, et le relais déduit le numéro de l'espace COURANT (`src/http/mba-relais.ts`).
  Si l'agent de l'ancien numéro est resté allumé chez Meta (une extinction refusée), il pourrait appeler les outils
  consentis pour le numéro suivant. À faire : `oublierCle` au mieux, après les étapes chez Meta.
- **Les caches des autres processus** : numéro et compte de l'espace 60 s (`NUMERO_ESPACE_TTL_MS`), jeton 5 min. Un
  envoi du worker peut partir de l'ancien numéro dans la minute, et recréer une conversation après la purge. Documenté
  (invariant 51) ; une invalidation par espace dans la copie qui sert le geste réduirait la fenêtre de moitié.
- **Décision produit pour Julien : les coûts.** Le suivi des coûts lit `conversation_messages` : la purge retire les
  coûts de la période en cours (modèles et conversations de service), sans le drapeau `horsRetention`, et les montants
  baissent. Les garder (agrégat avant purge) ou l'assumer et le dire dans la confirmation.
- **Ce que la confirmation ne dit pas encore** : les publicités Click-to-WhatsApp actives continuent de dépenser vers le
  numéro quitté ; la configuration de l'agent de Meta reste attachée à l'ancien numéro chez Meta ; les brouillons de
  campagne WhatsApp gardent l'ancien numéro et seront refusés au lancement ; les transcriptions de l'agent IA
  (`agent_sessions.transcript`) restent.
- **Robustesse** : le verrou de 5 min n'est pas prolongé pendant une purge très longue (volumes faibles aujourd'hui) ;
  après un 409 `deja_detache` ou `detachement`, l'écran ne recharge pas la carte ; après un succès, les KPIs de l'Accueil
  ne se rechargent pas.

## 🟡 Lot 16, le SDK publié : deux décisions à faire valider par Julien (2026-10-10)

- **Node 20 au minimum, licence MIT au nom de SmartLink** : posées sans lui dans `sdk/package.json` et `sdk/LICENSE`.

## 🟡 Lot 17, la doc pour développeurs : ce qui reste hors périmètre (2026-10-12)

- **Le HTML de la doc est vide côté serveur** : `CadreDoc` attend la session, lue dans le navigateur, avant de rendre le
  contenu. Les `.md` et `llms.txt` servent les modèles ; les moteurs de recherche, eux, n'indexent que ce qu'ils
  exécutent. Rendre le contenu public côté serveur, puis basculer vers la console à la lecture de la session.
- **Un lien vers la doc dans chaque corps d'erreur** (`docUrl`, vers l'ancre du code dans le catalogue).
- **Le numéro de Meta porte trois noms** selon l'endroit : `metaCode` (refus, suivi d'un envoi), `meta_code` (événement
  `message.failed`) et `error.code` (un message lu). Les unifier casserait ce qui est publié ; le catalogue les nomme.
- **Les autres recettes** : Lovable et Supabase, Make, n8n (décision de Julien du 2026-10-12 : Next.js seul d'abord).
- **Le top des erreurs de Meta n'est pas tiré de notre trafic** : la production n'en avait vu aucune le 2026-10-12. À
  revoir sur les premiers volumes réels (`echecs_messages.code`, `campaign_envois.error_code`).

## 🟡 « Renouveler la connexion Meta » : ce que la relecture laisse (2026-10-09)

- **Un `register` rejoué sur un numéro en service non `CONNECTED`** (`src/http/embedded-signup.ts`, étape 5) : un numéro
  `FLAGGED`, `RESTRICTED` ou `RATE_LIMITED` déjà relié à l'espace recevrait un `register` avec un PIN neuf ; Meta le
  refuse (PIN 2FA différent), un des dix essais sur 72 h est brûlé et la carte affiche un avertissement. Rien n'est
  perdu (le PIN gardé reste). À faire : ne tenter `register` que pour un numéro qui n'était pas déjà rattaché à cet
  espace, ou rejouer avec le PIN chiffré gardé.
- **Un espace branché à la main sur notre propre compte (jeton global)** verrait le bouton : si un admin qui a accès à
  notre portefeuille Meta l'utilise, l'espace quitte le jeton global pour un jeton propre, qu'un 190 peut ensuite
  marquer invalide. Aucun espace de client n'est dans ce cas (ils viennent tous de l'inscription). À faire si cela
  devient réel : exposer « jeton propre » dans `account-status` et n'offrir le bouton qu'à ces espaces.
- Le refus d'un second numéro nomme l'identifiant Meta du numéro déjà là, pas le numéro affiché.

## 🟡 Sorti de `wip.md` le 2026-10-10 : un reste

(Le second, les médias hors de Postgres, est devenu le lot A des médias, plus bas.)

- **La section des connexions échouées doit dire qu'elle ne montre que les tentatives sur des comptes existants.**
  `audit_log.tenant_id` est NOT NULL : une tentative sur une adresse inconnue n'appartient à aucun espace et ne peut pas
  s'écrire. Sans cette phrase, on lira « aucune tentative » alors qu'il y en a eu.

## 🟡 Lot 15, l'OAuth ouvert : ce que la relecture laisse (2026-10-09)

- **Un client enregistré purgé (30 jours sans autorisation vivante) qui revient sans se réenregistrer** voit une page
  texte « client inconnu » à `/oauth/authorize`, sans signal lisible par l'application ; au renouvellement, il reçoit
  `invalid_client`, que le SDK MCP TypeScript sait traiter. À observer à l'essai réel.

## 🟡 Lot 13, la liste de refus des fiches effacées : ce qu'elle ne couvre pas (2026-10-09)

- **Un identifiant RATTACHÉ à une fiche existante ne lit pas la liste** (`rattacherCles`, ou le BSUID d'une création par
  l'API qui retombe sur une fiche existante) : seules les quatre CRÉATIONS de fiches la consomment. Cas rare (une
  personne effacée en STOP qui revient sous un autre identifiant, puis à qui l'on rattache l'ancien) ; l'entrée reste et
  se purge à trois ans.
- **Une fiche créée PENDANT la purge de la même personne naît sans son STOP** : son `not exists` voit encore l'ancien
  numéro (la purge n'est pas validée), son insertion attend la fin de la purge, puis crée la fiche ; l'entrée reste à côté
  d'une fiche vivante. Fenêtre : la durée de la transaction de purge (relecture de la livraison B).
- **La politique de confidentialité** du produit, quand elle sera écrite, doit dire l'empreinte gardée trois ans après
  l'effacement d'un contact désabonné (la console et la doc de l'API le disent déjà).

## 🟡 Lot 13, les webhooks par l'API : ce que la relecture du domaine 4 laisse (2026-10-09)

- **Le journal d'une adresse se pagine par la date seule** (`PgEnvoisEvenementsStore.journal`, `cree_le < before`, et
  `GET /v1/webhooks/{id}/deliveries` qui rend `nextBefore`) : les lignes d'un même job de distribution partagent le même
  `cree_le`, et `toISOString` tronque la microseconde ; une page qui coupe un tel groupe fait sauter le reste. Passer à
  un curseur `(cree_le, id)` à pleine précision, pour la console comme pour l'API.
- **`list_webhook_endpoints` a été réservé à une personne** (décision prise par Claude en l'absence de Julien) : une
  adresse d'outil sans code porte son jeton dans le chemin. À reconfirmer.

## 🟡 Lot 13, les modèles : ce que la relecture de la livraison A laisse (2026-10-09)

- **Le dépôt d'un fichier chez Meta (`uploadImage`) n'a aucun délai** : un Meta muet tient la place d'en-tête (et
  16 Mo en mémoire) jusqu'à la fin de la socket. Défaut déjà présent côté écran Modèles ; lui donner un signal.

## 🟡 Lot 13, la lecture des fils : ce que la relecture de la livraison A laisse (2026-10-08)

- **Le téléchargement d'un fichier reçu n'a pas de borne de concurrence** (`GET /v1/messages/{id}/media`, comme la
  route de l'Inbox) : chaque appel charge le fichier entier en mémoire, jusqu'à `MEDIA_ENTRANT_TAILLE_MAX_KO` (25 Mo),
  et ne compte qu'une unité. Soixante téléchargements parallèles pèsent 1,5 à 3 Go dans la copie de l'API. Le compter
  comme une opération lourde, ou poser un sémaphore par copie. ⚠️ Plus pressant depuis le 2026-10-27 : la copie est
  passée à 1 Go (option A), donc une trentaine de téléchargements de 25 Mo à la fois suffisent à la faire tuer.
- **Le fil d'un contact bloqué se lit par Claude, pas par l'API** : `get_conversation` et `get_messages` passent par
  `getConversationContext`, sans filtre `blocked_at`. Déjà vrai en Pro, étendu au Free ; même espace, aucune fuite.
  Aligner sur l'API (et l'Inbox), ou l'écrire.
- **Une réaction envoyée par l'API ou par Claude sort le fil d'« À traiter »** (lot 13, domaine 2) : `recordOutbound`
  pose `last_direction = 'out'` et l'emoji en aperçu, alors qu'une réaction REÇUE est délibérément neutre. Un 👍 sur
  « où est ma commande ? » fait disparaître la question sans réponse. Rendre la réaction sortante neutre elle aussi.
- **Le rapport RCS pose le statut d'un message sans filtre d'espace** (livraison B) : `traiterRapportRcs` connaît
  l'espace mais `majLivraison` (`src/index.ts`) écrit par le seul identifiant de message, comme il le faisait déjà pour
  `campaign_recipients`. Smsmode ne signe pas : un code de rappel valide et l'identifiant d'un message d'un autre espace
  suffiraient à le marquer `failed`. Passer l'espace et filtrer par `conversations`.
- **Un accusé et la purge RGPD verrouillent dans l'ordre inverse** (livraison B) : l'accusé prend `campaign_recipients`
  puis `conversation_messages`, `purgeMany` l'inverse. Un accusé du contact pendant sa purge peut faire tuer l'une des
  deux transactions (40P01) : un job rejoué ou une purge à relancer, sans perte.
- **Aucune reprise des statuts d'avant le 2026-10-08** (livraison B) : un message envoyé avant garde `status: null`,
  alors que `campaign_recipients.delivery_status` connaît celui d'un modèle de campagne. Reprendre si un client le
  demande.
- **Un fil sans fiche rend un contact tout à `null`** (le premier message RCS passe `recordInbound` avant
  `upsertFromInbound`) : l'intégrateur ne sait pas qui écrit. Exposer le `wa_id` en repli.

## 🟡 Lot 12, les webhooks sortants : ce que la relecture de la livraison A laisse (2026-10-08)

- **Aucun plafond technique en Entreprise** : « sans limite » (décision de Julien) laisse un admin créer autant
  d'adresses qu'il veut, et chaque message entrant fait une ligne et un job par adresse. Un plafond dur (25 ou 50),
  invisible de l'offre, protégerait le worker partagé. À trancher avec Julien.
- **Une session OAuth d'admin dans Claude Code peut créer une adresse sur l'injection d'un message client** lu par
  `get_conversation` : `exigePersonne` écarte les clés d'API, pas cette session. Atténuation proposée : l'outil crée
  l'adresse en pause, l'admin l'active dans la console (au prix d'un clic dans le tunnel). À trancher avec Julien.
- **`conversation.analyzed` garde un identifiant aléatoire** (`signalAnalyse`), alors que la spec annonçait
  `conversation:analyzedAt` : un rejeu de la distribution renverrait l'analyse sous un autre `id`.

## 🟡 Lot 19, le tunnel de la Base : ce qui reste (2026-10-08)

- **La documentation de l'API ne se lit pas sans JavaScript.** Le prompt de `/demarrer` (et `site/llms.txt`) pointe
  `/developers/api`, dont `CadreDoc` ne rend rien avant d'avoir lu la session côté navigateur : le WebFetch de Claude
  Code n'y trouve qu'une coquille. Rendre la doc côté serveur, ou en publier une version texte, puis y pointer.
- **Revenir sur `/demarrer` recrée une clé** « Mon application » à chaque clic (la précédente, montrée une fois, reste
  active et compte dans les 10). Acceptable (le lien vers Clés d'API est donné), à reprendre si l'essai réel le montre.
- **Le prompt peut proposer de brancher un numéro déjà connecté** tant que le statut du compte n'a pas répondu.
  Sans conséquence : l'outil répond qu'il n'y a rien à brancher.

## 🟡 L'assistant du MBA et ses consignes : ce qui reste (2026-10-08)

- **Les cibles des FAQ, des sites et des fichiers entrent sans garde dans le chemin de Meta** (`src/mba/client.ts`,
  `agent_config/faq/${faqId}` et voisins). Un `..` y remonterait d'un cran, et `encodeURIComponent` ne l'encode pas.
  Les consignes et les messages interactifs sont gardés par `ID_MESSAGE_RE` à l'application. Mesurer d'abord la forme
  des identifiants de FAQ, de site et de fichier sur le numéro de test, puis étendre le garde.
- **Le modèle modifie une consigne sans en voir le texte** : l'inventaire ne lui donne que le titre et la cible, et la
  modification REMPLACE le corps. L'historique garde l'ancienne consigne (`avant`) et le schéma lui dit de demander au
  client ce qu'il garde ; lui donner le quand et un début du corps reste possible si l'usage le réclame.
- **Le quand est borné en caractères** (1 024, comme l'onglet), et Meta compte peut-être en octets, comme pour les
  messages interactifs. Non mesuré : un quand français proche de la borne serait refusé avec « Meta a refusé cette
  modification. ».

## 🟡 Messages interactifs de l'agent de Meta : ce qui reste (2026-10-08)

- **Une liste remplie par un outil ne part pas, et la cause n'est pas isolée.** Quatre essais du 2026-10-08, trois
  consignes : l'outil MCP `get_contact`, par notre relais, rend `ok`, puis l'agent écrit « Je ne peux pas vous aider
  avec cela » (mesures : `docs/MBA-API-REFERENCE.md`, table des messages interactifs). L'exemple de Meta remplit un
  carrousel par un connecteur HTTP. L'essai qui tranche : la même liste remplie par une requête HTTP de la
  bibliothèque qui rend les étiquettes. La console déconseille ce cas en attendant
  (`mba-message-contenu-avertissement`).
- **Le connecteur MCP natif de Meta** (`connector_protocol: MCP`, `refreshMCPTools`, relevé le 2026-10-07) pourrait
  remplacer notre relais pour les outils MCP. À cadrer avant tout code : ce que le relais apporte et que le natif
  perdrait (l'identité du client prise de la macro et jamais du modèle, le journal `agent_tool_calls`, la clé qui ne
  quitte pas Messaging Me, le choix outil par outil), ce que le natif accepte (`auth_type` réduit à
  `OAUTH2_CLIENT_CREDENTIALS`, `API_KEY` ou `NONE`, donc aucun serveur MCP à connexion OAuth par l'utilisateur), et
  si une macro peut remplir un paramètre d'outil MCP. C'est aussi la troisième variable de la liste ci-dessus.
- **Le diff de l'assistant montre l'identifiant brut d'un formulaire**, pas son nom (jaune de la relecture de la
  livraison B).
- **L'essai réel de clôture du lot n'est pas fini** : faits le 2026-10-08, la création, l'envoi, l'Inbox, la
  désactivation et la suppression (après le correctif `82b82b94` de la borne des paramètres d'URL) ; restent le
  formulaire et sa réponse sur la fiche, l'assistant et sa ligne d'Historique, et le refus de supprimer un
  formulaire utilisé.

## 🟡 RC8, supprimer un espace depuis /ops : ce qui reste (2026-10-07)

- **Une clé Vercel déjà disparue chez Vercel rend l'espace insupprimable** : `supprimerCleGateway` ne tient que 2xx
  pour une confirmation, donc un 404 (clé supprimée à la main, ou Vercel a confirmé puis `oublier` a échoué) fait
  échouer l'étape `cle_vercel` à chaque essai. Vérifier ce que Vercel rend, puis tenir 404 pour confirmé.
- **Le verrou part avant toute certitude d'aller au bout** : si la clé Vercel échoue (ou si Vercel n'est pas configuré
  sur l'instance, cas que le bilan connaît), l'espace reste verrouillé, donc coupé de la console. Refuser (409) avant
  le verrou dans le cas `impossible`, et dire dans la réponse « l'espace reste verrouillé ».
- **Le bail de 10 minutes** du verrou de suppression peut expirer pendant un `toutRetirer` long (un appel Meta par
  contact de la liste), et Cloudflare coupe la réponse vers 100 s côté navigateur sans arrêter le serveur.
- **Fenêtre de coût** : entre la révocation de la clé et la purge (la durée des étapes chez Meta), le worker fait
  retomber les tours d'agent de l'espace sur notre clé maison. Le verrou n'arrête pas le worker.
- **Un compte dont le jeton ne se déchiffre pas rend l'espace insupprimable** depuis l'écran : `contexte` relance toute
  erreur autre que `TokenInvalidError`, et le bilan comme la suppression rendent 422.
- **Restes sans clé** : `salesforce.orgs` reste rattachée à un espace disparu si son étape échoue (inoffensif, rien
  ne le rattrape) ; `mmhs.conversations` n'est jamais purgée (à faire côté connecteur, dans `/service/unlink`). Un
  abonné « en attente de numéro » qui reçoit un numéro entre l'étape `numero_fourni` et la purge le perd en `bloque`.
- **La trace** (`espaces_supprimes.etapes`) peut porter jusqu'à 300 caractères de message d'erreur d'un tiers, alors
  que la migration promet « aucune donnée client » : à vérifier sur la première vraie suppression.
- **`DELETE /{waba}/subscribed_apps`** (le désabonnement du compte WhatsApp de notre app) n'a jamais été essayé chez
  Meta : à constater à l'essai réel.

## 🟡 RC7, un champ du contact dans le lien d'un bouton : ce qui reste (2026-10-07)

- **À faire par Julien, une fois RC7 en ligne : rééditer le modèle `lancement_napo_date_finale`** (espace de démo) dans
  la console, sans rien changer. L'ancienne modification a remplacé chez Meta notre lien tracé par l'adresse brute
  (`momrestaurant.fr/reservation/`) alors que `tracked_links` le dit toujours tracé à jeton : campagnes et scénarios
  l'envoient avec un composant de bouton en trop, et l'Inbox, qui marchait par hasard faute de composant, fera de même.
  La nouvelle modification le retrace (même code, clics gardés). Mesuré le 2026-10-07 par le vrai code : le seul écart
  sur les 18 liens confirmés. Le déconfirmer en base réglerait l'envoi mais cacherait ses clics passés des mesures.
- **Vie privée** : avec `{telephone}` ou `{nom}`, un message transféré mène un tiers vers une adresse remplie avec les
  données du contact d'origine. Une phrase dans la fiche d'aide des modèles, et dans le commentaire de
  `src/links/jeton-contact.ts` (« ne doit jamais servir d'authentification »).
- **`codeDuLienTrace` accepte n'importe quel hôte** : une destination client de la forme `https://go.client.fr/r/<12
  caractères>` n'est plus tracée (partie brute, sans mesure). À restreindre à nos hôtes (actuels et anciens).
- **Langue ignorée à l'envoi** : `suffixesPourUnEnvoi` (et `worker.ts`, la campagne) lit les liens par nom seul, quand
  `soumettreAvecLiens` raisonne par nom ET langue. Deux langues d'un même nom aux boutons différents recevraient un
  composant en trop ou en moins. L'Inbox a la langue sous la main.
- **Fenêtre pendant une modification** : `allocate` déconfirme avant l'appel à Meta, `confirm` ne passe qu'après ; un
  envoi de ce modèle pendant l'appel part sans composant. Et `tracked_links` décrit la nouvelle version dès la
  soumission, ce qui suppose que Meta bloque les envois pendant la revue d'une modification : à constater à l'essai réel
  (modifier un modèle approuvé à lien, puis envoyer pendant le PENDING).
- **Accolades d'avant** : un modèle dont l'URL porte des accolades que la règle refuse (`{a-b}`, orpheline) ne se
  modifie plus sans réécrire l'URL. Aucun en base (0 destination à accolade sur 22, mesuré le 2026-10-07).
- **`refusDesChamps`** lit les champs déclarés dès qu'une accolade apparaît, `{{1}}` seul compris : une panne de cette
  lecture rend alors 422 sans raison pour ce cas.
- **La console ne propose pas tous les champs que le serveur accepte** (un champ déclaré hors « Mes champs », comme
  `email`), et une clé inconnue tapée à la main n'est refusée qu'au serveur.

## 🟡 Lot 6 : ce que les livraisons A et B1 laissent pour plus tard (2026-10-07)

- **Un abonnement Pro rebasculé sur un autre prix au portail resterait Pro** : la configuration du portail ne doit
  lister que le produit Pro (geste de Julien) ; côté code, alerter si `items.data[].price.id` n'est ni
  `STRIPE_PRIX_PRO_MOIS` ni `_AN`. Et `/ops` qui passe en Entreprise un espace au Pro vivant devrait le dire (Stripe
  continue de facturer).
- **La course de la suggestion d'adresse n'est pas fermée** (`web/components/AgentConnaissance.tsx`, e2e
  `agents-connaissance.spec.ts` « une adresse déjà saisie n'est JAMAIS écrasée ») : la CI front de `d8cf836d` est
  tombée dessus au passage et à sa nouvelle tentative, puis est passée à la relance ; la mesure locale donne 1 échec sur 40 (4 sur 40 le 2026-09-22, avant la garde du
  focus). La saisie se colle DERRIÈRE la suggestion. Code et test identiques depuis `4220dc42`, vert : défaut antérieur,
  à corriger dans le composant, jamais en affaiblissant le test. Revenue le 2026-12-15 sur `e20d4ff8c`, qui ne touche
  pas cet écran (run 49537748741, job web (1/2)) : deux échecs, nouvelle tentative comprise, même signature (le champ
  valait `https://ganprevoyance.frhttps://autre-site.fr/page`), puis passée à la relance du seul job.
- 🔴 **Julien : restreindre chaque code promo Stripe à ses produits** (décidé le 2026-10-07 : le code reste ouvert
  aux codes, sur la recharge comme sur le Pro). Le compte Stripe est partagé avec d'autres activités, et la recharge
  crédite le montant AVANT remise : un code sans restriction de produit donne du crédit gratuit, et le Pro gratuit.
  À faire avant de poser les prix du Pro : désactiver ENGAGE100 (nommé dans le dépôt public), recréer GMC100 et
  VERIF100 restreints aux produits de leurs activités, et le code de l'essai réel restreint au seul produit Pro, une
  utilisation. Règle durable : tout code créé sur ce compte porte une restriction de produit.

- **En Base, trois écrans ouverts lisent encore une fonction fermée, en silence** (inventaire du 2026-10-07) : la
  création de campagne laisse vides ses sélecteurs e-mail et RCS, la fiche d'un agent ne lit pas ses suggestions de
  site, et « Connecter HubSpot » ouvre une alerte générique (plus l'avis du refus). Rien ne casse ; à reprendre avec
  le tunnel de la Base (lot 19), en masquant ces choix quand l'offre les ferme.
- **La phrase d'un refus d'offre est en français**, comme toutes les phrases du serveur : la console en anglais
  l'affiche telle quelle (limite connue, la même que les autres erreurs).
- **Le gel au retour en Base ne met pas en pause les adresses de webhook au-delà de la première** (spec § 7) : c'est
  le lot des webhooks sortants. Et la conservation à 30 jours qui ne s'applique qu'un mois après le retour en Base
  vient avec la livraison C.
- **La console ne montre pas qu'une automation est en pause par l'offre** : en Base, celles au-delà des 10 plus
  anciennes restent « allumées » à l'écran et ne tirent pas (le journal le dit). À ajouter au tunnel de la Base (lot 19).

## 🟡 RC6, qui répond au client : ce qui reste (2026-10-07)

- **À relire par Julien : allumer le MBA en mode « Équipe » le fait passer en mode « MBA »** (règle par défaut du plan,
  continuité avec avant). Elle s'applique aussi quand « Équipe » était un choix délibéré avec le MBA allumé pour le seul
  bloc « Envoyer au MBA » : un cycle éteindre / rallumer de l'Aperçu ou de l'assistant suffit à basculer le mode.
- **En veille, le MBA perd le contact au premier appel d'un de ses outils d'envoi** (bloc, scénario) : le lancement le
  retire de sa liste et la fin du parcours ne le lui rend pas (`rendreLaMainAMba` est gardé par le mode), alors que le
  chemin d'échec (`src/mba/gestes-envoi.ts`) le lui rend. À corriger, ou à dire au client avant d'annoncer le bloc à un
  espace qui a des outils maison.
- **Le bloc « Envoyer au MBA » n'attend pas l'accusé du dernier envoi** : `confier` fait le `release` juste après les
  envois du parcours, la course mesurée en 0149. À réutiliser : `demanderReleaseMba`. L'essai réel du bloc se fait avec
  un message AVANT lui. Voisins : `derniereSaisieDuContact` ignore les appuis de bouton, et après une attente le bloc peut
  confier sur une fenêtre fermée.
- **Les `standby` hors liste sont requalifiés dans les quatre modes** : un espace dont une autre application tiendrait
  le fil par handover verrait ses messages passer par nos scénarios. À mesurer sur les webhooks `standby` des 30 derniers
  jours avant de l'affirmer.
- **Mode Équipe** : chaque nouvel épisode ouvre une demande du Quantitatif > Performance (y compris un « merci » de fin
  de campagne), et un entrant d'un espace sans répondeur coûte environ six requêtes au lieu d'une.
- **`choisirRepondeur`** : si `toutRetirer` lève après l'écriture du réglage, le réessai trouve le même réglage et ne
  vide jamais la liste de Meta.
- **L'aperçu de la première réponse** (`web/lib/apercu-reponse.ts`) lit un scénario qui commence par « Envoyer au MBA »
  comme « aucun envoi ».

## 🟡 RC5 B, le bloc « Aller à » : ce qui reste (2026-10-07)

- **L'entrée d'un scénario visé depuis un AUTRE scénario reste ambiguë.** Corrigé dans le scénario lui-même (un bloc
  visé par un « Aller à » de ce scénario n'est plus une racine), mais un bloc qui ne sert que de cible à un autre
  scénario, créé avant le vrai premier bloc, devient l'entrée de la campagne et de l'API. Un graphe seul ne le voit pas :
  il faudrait lire les sauts de tout l'espace, ou laisser le client désigner l'entrée.
- **Campagne de masse vers une cible disparue** : chaque destinataire passe la conversation à l'équipe (une demande de
  Performance par destinataire) ; pour `aller_a_masse`, journaliser sans passer à l'équipe, ou une ligne par campagne.
  Et supprimer ou republier un scénario ciblé par un saut n'est vérifié nulle part (pas d'équivalent du 409 des liens
  de chaîne).
- **Deux écritures sans marque intermédiaire** (le parcours d'origine clos, puis l'arrivée démarrée) : un arrêt du
  worker entre les deux laisse le contact sans suite ni trace. Démarrer avant de clore risquerait deux parcours
  vivants ; le choix se défend, il est à écrire comme risque accepté.
- **Le canal RCS ne suit pas un saut vers un autre scénario** (l'arrivée démarre en WhatsApp).
- **Une arrivée qui finit sans rien envoyer** rend la main à l'agent de Meta sans lui transmettre le message du contact,
  contrairement à `advance`.
- **Tests à renforcer** : `&& ecrit` dans `advance` sans test qui le fasse échouer ; le refus de campagne de
  `src/http/campaigns.ts` sans test HTTP ; l'assertion « redélivré par Meta » (vérifier aussi l'état et l'équipe).
- **Doublons** : `nomDuBloc` (`src/workflow/aller-a.ts` et `src/mba/outils-maison.ts`), `blocDuCode` / `noeudDuCode`,
  `CODE_BLOC_RE` recopié dans deux composants ; `contactId` optionnel dans `WorkflowRunRow` alors que la doctrine du
  fichier le voudrait requis.

## 🟡 RC5 A, la Condition à familles : ce qui reste (2026-10-06)

- **Une sortie de Condition non reliée n'est pas signalée.** Les sorties de Question, de bouton et d'agent portent le
  marqueur « orpheline » (`WorkflowNode.tsx`), celles de Condition non. Une famille ajoutée, laissée vide (donc
  toujours vraie) et non reliée prend tous ceux que les familles d'avant n'ont pas retenus et arrête leur parcours, au
  lieu de les laisser sur « Sinon ». Plus il y a de familles, plus ce trou est probable : marquer ces sorties, ou
  avertir à la publication.
- **Fenêtre de déploiement** : une console neuve devant une API ancienne écrirait des familles que l'ancien moteur lit
  comme un groupe vide (tout le monde sur la première famille). Tenue en déployant l'API AVANT de pousser la console.

## 🟡 Le premier allumage de l'agent de Meta sur le numéro d'un client (2026-10-07)

- **L'échec ne dit pas quoi faire.** Tant que « Allow AI agent to respond » n'est pas activé dans WhatsApp Manager
  (onglet Meta Business Agent), Meta rend 500 « Could not update settings for channel » à l'allumage, et la console
  répond « Meta a refusé de changer l'état de l'agent. Rien n'a été changé de notre côté. » (vécu sur Groupama PJ,
  `docs/MBA-API-REFERENCE.md`, premier allumage). Piste : sur ce 500 à l'allumage, nommer le toggle et son écran.
  ⚠️ Un arrêt puis un rallumage depuis la console (essai dû) disent d'abord si ce toggle est bien la condition.

## 🟡 RC4, les outils de l'agent IA : ce qui reste (2026-10-06)

- **À valider par Julien : l'assistant de construction ne propose aucun outil à cible fixe** (tag, information, bloc,
  scénario), écart avec le plan : il ne voit ni les étiquettes, ni les champs, ni les scénarios de l'espace, et en
  inventerait l'identifiant. Le client les pose depuis la grille. Pour les lui ouvrir : lui donner la liste des cibles
  possibles dans son contexte, et la borne dans le schéma annoncé.
- **Le contenu d'une cible n'est pas revérifié à la pose** (un bloc envoyable seul, un scénario non vide, un champ
  déclaré) : l'écran ne propose que des cibles valides et l'appel refuse lisiblement le reste, mais une ligne d'outil
  posée par l'API peut refuser chaque appel sans le signaler. Câbler un dépôt dans `src/index.ts` pour la pose.
- **Un cycle entre scénarios** (un agent dans A lance B, un agent dans B relance A) n'est borné que par le crédit :
  chaque saut est une décision du modèle, et les plafonds repartent à zéro à chaque session.
- 🟡 **Un outil tiré d'un appel de connecteur fige les variables de l'appel à sa création** (`agent_tools.params`,
  copiés à la création de l'outil, jamais rafraîchis depuis la requête). Vu sur l'espace Groupama le 2026-10-08 : la
  variable `age_mois` de l'appel « tarif » renommée `age`, l'outil `obtenir_tarif` garde `age_mois` et doit être
  supprimé puis recréé. L'outil de l'agent de Meta, lui, publie les variables VIVANTES de la requête
  (`outilsAPublier`). Piste : lire les variables de la requête à l'appel, comme lui.

## 🟡 RC3, changer d'espace : ce qui reste (2026-10-06)

- **À trancher par Julien : une bascule vers un espace où l'on est admin, sans second facteur actif.** Une personne
  sans facteur, invitée comme admin dans un autre espace pendant sa session, y bascule en admin sans s'enrôler, alors que
  la connexion par mot de passe l'y obligerait (`obligatoire` dès un compte admin). Pas fermé, délibérément : la
  connexion par Google n'exige aucun facteur pour un espace, et la session ne dit pas par quel chemin elle a été ouverte,
  donc refuser la bascule bloquerait un admin Google entre ses propres espaces. Pour le fermer sans ce défaut : porter
  dans le jeton la façon dont il a été prouvé (`amr`), et refuser seulement une bascule vers un compte admin d'une
  session ouverte par mot de passe sans facteur.
- **Journaliser la bascule** (une ligne d'audit dans l'espace cible, l'espace d'origine en détail) : aujourd'hui sa
  seule trace est la dernière connexion du compte cible.
- **Deux onglets** : après une bascule, l'autre onglet garde l'ancien espace en mémoire et ses appels rendent 403
  « tenant interdit » jusqu'au rechargement. Aucune fuite (l'étape d'espace refuse), un défaut d'ergonomie : un
  écouteur `storage` qui recharge l'onglet suffirait.

## 🟡 RC2, le statut urgent : ce qui reste (2026-10-06)

- **Le tri de « À traiter » ne s'arrête plus tôt sur l'index.** « Urgentes en tête » trie sur
  `(urgente_le is not null) desc, last_message_at desc, id desc`, qu'aucun index ne sert : la première page lit toutes
  les conversations « à traiter » de l'espace avant de couper. Mesuré le 2026-10-06 : le plus gros espace a 17
  conversations, dont une à traiter, donc rien à gagner aujourd'hui. Le jour où un espace en compte des dizaines de
  milliers : `EXPLAIN (ANALYZE, BUFFERS)` de la première page, et au besoin deux lectures (les urgentes par
  `conversations_urgentes_idx`, puis les autres par l'index récent).
- **L'en-tête d'une conversation qui quitte « Urgent » par « Traité » garde sa copie d'avant** (pastille et « Plus
  urgent » visibles jusqu'au rechargement) : comportement commun à toute conversation qui quitte son dossier, non
  corrigé dans RC2.

## Lot 3c : ce que l'essai réel commun a montré (2026-10-06)

- **Les codes promo, si Julien les veut** : `allow_promotion_codes` sur la session d'abonnement
  (`creerSessionAbonnement`), et un code à 100 % rend la session `no_payment_required`, que le webhook ignore
  aujourd'hui (seule la facture à 0 € enregistrerait l'abonnement) : traiter ce statut comme payé.
- **Ménage** : le numéro de l'essai du 3b (+44 1235 619343, `bloque`) est à résilier chez DIDWW (Julien), puis à
  passer en `resilie` dans la réserve.

## Lot 4 : ce qui reste après les livraisons A et B (2026-10-06)

Les deux livraisons sont en production (la suspension, puis la libération, « Abandonner » et les e-mails). La première
libération réelle est celle de l'espace de l'essai, le 14 octobre vers 15 h 50 UTC (rappel aux admins le 12, décalée
d'un jour par l'essai réel de B1 sur le même espace) : à
regarder ce jour-là (numéro résilié chez DIDWW, ligne retirée de l'espace, alerte, e-mail).

- **Un fil déjà tenu par l'agent de Meta lui reste pendant une suspension** : rien ne change chez Meta, donc s'il est
  allumé il continue de répondre au client, alors que l'espace ne peut plus rien envoyer lui-même. Décidé « rien chez
  Meta » pour la libération ; à confirmer pour la suspension si un client s'en étonne. ⚠️ La relecture a ajouté que
  la fin de l'inactivité (`rendreApresInactivite`), la fin d'un parcours (`rendreMaintenant`) et « Rendre la main »
  de l'Inbox CONFIENT encore un fil à l'agent de Meta pendant une suspension : seule la remise « personne ne suit »
  est gardée.

**Les jaunes de la relecture de la livraison B** (2026-10-06, à corriger après son déploiement ; les deux rouges sont
corrigés) :
- **« Abandonner » deux fois** : la clé d'idempotence de la fin chez Stripe est fixe (`fin-<abonnement>`). Abandonner,
  annuler la résiliation dans le portail, puis abandonner de nouveau dans les 24 h : Stripe rejoue l'ancienne réponse
  sans rien appliquer, et la page dit « rien ne vous sera plus prélevé ». Le geste est idempotent de lui-même : un aléa
  dans la clé suffit. Et `noterFinPrevue(periodeFin ?? maintenant)` peut écraser la date juste du webhook : n'écrire que
  si elle est vide.
- **Après « Abandonner » avec la fin programmée**, la page propose encore « Obtenir mon numéro » (un numéro coupé en fin
  de période) ; le bouton discret « Abandonner » résilie désormais l'abonnement SANS confirmation ; et sur un abonnement
  en retard, Stripe relance la facture ouverte, donc « rien ne vous sera plus prélevé » est faux.
- **Course entre un réabonnement et la libération** : `attribuerAvec` lit le numéro attribué sans verrou ; un paiement
  confirmé pendant l'appel à DIDWW (une seconde) garde un numéro que la libération résilie ensuite.
- **Les chiffres vides à moitié traités** : la route du paiement (`memeNumero`) refuse `''`, la garde et l'état non. Et
  un espace aux chiffres vides qui a un numéro apporté ET un fourni attribué voit son propre numéro suspendu puis retiré.
- **Un espace qui envoie par son propre numéro** reçoit à J+7 l'e-mail « votre numéro a été libéré » alors que le sien
  marche ; `resubscribe_number` le renvoie vers `start_whatsapp_connection`, qui le refuse.
- **Une libération en échec alerte Telegram toutes les 15 minutes, sans fin**, et un 404 de DIDWW (numéro déjà retiré)
  n'est pas traité comme une résiliation faite.
- **Un worker arrêté plusieurs jours** envoie suspension, rappel et libération dans le même tour ; l'alerte de
  `customer.subscription.deleted` dit « le numéro est gardé 7 jours » même quand il n'y en a plus (après « Abandonner »).
- **Resend sans délai côté worker** : un appel bloqué fait sauter les tours du balayage (garde de ré-entrance).
- **Tests manquants** : deux libérations concurrentes (spec § 7), la fenêtre de 2 jours d'`aSurveiller`.
- **Même invariant, une autre porte** : « Abandonner » remet en `libre` un numéro dont un code a été capté (vu de Meta).
- **Un numéro fourni résilié peut être RECONNECTÉ** par l'Embedded Signup (il reste dans le compte WhatsApp du client
  chez Meta) : `linkTenant` devrait refuser un numéro de la réserve qui n'est pas attribué à cet espace.

**Le jaune de la relecture de la livraison A qui reste** (les autres sont corrigés dans la livraison B) :
- **`customer.subscription.updated` : le dernier arrivé gagne** (une annulation de résiliation reçue avant la
  résiliation laisse un faux « se termine le ») ; affichage seulement. Le corriger demande de comparer la date de
  l'événement, et le test qui le tiendrait (deux `updated` dans le désordre) manque.

## Lot 3c : un lien déjà donné survit à la révocation de l'accès de Claude (jaune de la relecture, 2026-10-06)

Révoquer Claude dans « Applications autorisées » ne coupe pas un lien de connexion du numéro déjà donné : il sert jusqu'à
son heure, ou jusqu'à la connexion du numéro. Correction prévue : porter l'identifiant de l'autorisation OAuth dans le
jeton du lien (`signLienNumero`) et exiger dans la garde `adminOuLien` qu'elle ne soit pas révoquée. Dit dans
`features.md` en attendant.

## 🟡 Connecteurs : ce que la relecture de `099fd6c1` laisse, l'autonomie qui suit le risque étant faite (2026-10-14)

- 🟡 **Même défaut côté MCP, par un autre geste** : `PgMcpStore.reglerOutil` (`src/agent/mcp/store.pg.ts`, route
  `src/http/agent-mcp.ts`) laisse le client régler le risque d'un outil MCP (le monter, ou le baisser puis le remonter)
  sans toucher à ses liaisons : une autonomie ancienne revient alors en silence. Peu probable (geste explicite sur le
  sélecteur, la case n'existe qu'en irréversible). Correctif : lire l'ancien risque, envelopper dans `enTransaction`
  avec `verrouillerDefinitions([outilId])`, et faire tomber l'autonomie à toute montée vers `irreversible`.
- 🟡 Une fenêtre reste ouverte sur le risque, de l'ordre de la milliseconde : la création d'un outil lit la méthode
  AVANT sa transaction (`POST .../tools/connecteur`), et ni l'insertion ni le patch ne voient l'écriture non validée
  de l'autre. La fermer : dans la transaction de `creerOutilConnecteur`, lire la méthode de la requête `for share`
  (qui attend un patch en cours) et monter le risque à son plancher ; couvre `agent-tools.ts` et `mba-outils.ts`.
- 🟡 Laissés délibérément par le même lot : le câblage construit deux fois le même objet de dépendances d'un
  connecteur (`src/index.ts`, bac à sable et relais de l'agent de Meta) ; et un GET qui « intègre » mais AGIT
  partirait encore au bac à sable (la déclaration du client fait foi, question produit si un cas réel se présente).

## 🟡 La mention d'IA et la forme WhatsApp : à trancher (relecture de `6d6e47dc`, 2026-10-05)

- **`reply_in_open_window` (outil MCP, `src/mcp/outils.ts`) envoie un texte écrit par Claude**, sans mention d'IA ni
  conversion Markdown (`pourLeContact`, `src/agent/brain.gateway.ts`). C'est le seul autre chemin par lequel un texte
  de modèle part sur WhatsApp, mais c'est un membre de l'équipe qui répond par Claude : l'annonce s'y applique-t-elle ?
  Décision de Julien, puis, si oui, brancher l'outil sur la même sortie.
- Suggestion de la relecture, non faite : dire dans la consigne commune « si on te demande si tu es une IA, réponds
  honnêtement », y compris au régime « jamais » (`promptSysteme`, `src/agent/prompt.ts`).

## 🟡 Le numéro fourni (lot 3b) : les jaunes de la relecture de la livraison A (2026-10-05)

- 🟡 **Une attribution n'expire jamais** (relecture de la livraison B) : un espace qui obtient un numéro sans jamais le
  connecter le garde. Un balayage qui rend à la réserve un numéro `attribue` non connecté après quelques jours.
- 🟡 **Un numéro fourni relié mais NON vérifié reste sans code affiché** : si la fenêtre de Meta se termine sans
  vérification, l'activation de l'Accueil demande le code par appel, l'Asterisk le capte, mais aucun écran ne le
  montre (la page « Connecter WhatsApp » s'arrête dès que l'espace a un numéro). Afficher le code tant que le numéro
  n'est pas vérifié.
- 🟡 **La course « deux demandes du même espace » n'est pas garantie par le test d'intégration** (`Promise.all` peut ne
  jamais se croiser) : la prouver avec une transaction tenue ouverte pendant la seconde attribution.

- 🟡 **Un compte sans numéro reste attaché au premier espace qui l'a relié** : relancer la fenêtre depuis un autre
  espace rend 409, et aucun geste de la console ne le libère (« Délier » exige un numéro). À traiter avec la page du 3b.
- 🟡 **Le cache de 60 s de `wabaDeLEspace`** (`src/meta/numero-espace.ts`) peut rendre un compte que `linkTenant` vient
  de retirer : l'activation et le statut échouent jusqu'à 60 s. Invalider l'espace après la liaison.
- 🟡 **`waitFor` s'arrête au premier compte seul** (`web/lib/connexion-numero.ts`) : si Meta envoie le compte seul
  AVANT le couple compte et numéro, le serveur repêche par `listPhones`, et rend 409 sur un compte à deux numéros.

## 🟠 Le pont du code (lot 3a) : les restes (2026-10-05)

- 🟠 **Remplacer la clé DIDWW** : elle a transité par une conversation le 2026-10-05. En créer une neuve chez DIDWW
  (limitée au VPS), la poser dans `.env.prod` (`DIDWW_API_KEY`), `--force-recreate` de `mba-api`, puis révoquer
  l'ancienne. Geste de Julien.
- 🟡 **Le secret du pont passe en argument d'`openssl`** (`-hmac`) le temps du calcul, lisible dans la liste des
  processus de l'hôte. Documenté dans `envoyer-otp.sh` ; la ligne de commande d'openssl n'offre pas mieux.
- 🟡 **`Record()` cherche un son « beep » que l'image n'a pas** : un avertissement à chaque appel, sans effet sur
  l'enregistrement. L'option `q` le ferait taire.
- 🟡 **Un nouvel essai par Meta ne demande aucun achat** : le portefeuille de test « Gerermonchantier » n'est pas
  vérifié et porte déjà deux numéros, la limite de Meta (le bouton « Add phone number » est grisé). Un essai suivant
  supprime puis réajoute un numéro existant.

## 🟡 L'observabilité : ce qui reste après la relecture du lot du 2026-10-04

- **Les passes qui rattrapent leur propre erreur ne comptent pas en échec** dans la carte des tâches de fond : la
  vectorisation et l'analyse des conversations (via `onError`). La rétention générale et les statistiques d'analyse
  relancent la leur depuis ce lot. Les aligner demande de regarder ce que chacune fait de son erreur.
- **Les moyennes de `risque-desengagement` et `retention-conversations` sont diluées** par leurs passes à vide (le
  risque passe 96 fois par jour, une seule travaille). Le pire cas, lui, est juste ; une moyenne des passes « qui
  ont travaillé » demanderait de distinguer une passe à vide.
- **La dernière minute de mesures est perdue à chaque arrêt d'un worker** : aucun vidage dans l'arrêt propre, et une
  passe en vol n'est pas mesurée.
- **Sans Telegram configuré** (ou une API locale branchée sur la base de production), la surveillance des workers
  prend et relâche un verrou par minute et par rôle silencieux, et journalise une ligne : sans effet, mais du bruit.
- **Un schéma `pgboss_test` existe dans la base de production** (0,3 Mo, mesuré le 2026-10-04) : reste d'anciens tests
  d'intégration lancés contre elle. Le supprimer est un geste de Julien (`drop schema pgboss_test cascade`), après
  avoir vérifié que rien ne l'utilise.

## 🟡 Les files : ce qui reste après le battement de cœur et le vidage continu (relecture de `933557b7`, 2026-10-04)

Le défaut de rafale et l'attente de 15 min au crash sont corrigés et déployés (journal du 2026-10-04). Restent :
- **`agent-turn` et `evenements-envoi` gardent le défaut de l'incident 8** (2026-12-01) : au-delà de 4 jobs d'un même
  groupe, le 5e attend la minute de sondage (mesuré au banc : jobs 9 et 10 d'un paquet de 10 à 60 s). Le vidage ne sait
  pas porter leur plafond de 4 (`FILES_NON_VIDEES`). Piste : enregistrer les boucles du vidage avec la concurrence du
  plafond, ou réveiller les boucles sans changer leur enregistrement ; à concevoir, puis à passer au même banc.
- **Filière application : la prise de main d'un message tapé sur le téléphone se perd si elle échoue** (relu et
  reproduit le 2026-12-02 ; corrige la ligne du 2026-12-01, qui annonçait à tort la perte de l'AVANCE d'un scénario :
  après l'enregistrement, l'ingestion, l'avance et la remise attrapent toutes leurs erreurs, rien n'y fait rejouer le
  job). Seul cas réel : `traiterEntrantApplication`, branche `deMoi`, enregistre le message (`recordOutboundByWaId`)
  PUIS prend le fil (`priseDeMain`, une écriture en base) ; si la seconde échoue, tout rejeu (pg-boss ou dans le groupe)
  sort sur `dejaRecu` et ne la refait jamais : l'agent IA peut continuer de répondre au contact alors qu'un humain vient
  d'écrire, jusqu'au message suivant tapé sur le téléphone. Inverser l'ordre ne va pas (au premier message vers un
  nouveau contact, la conversation n'existe pas avant l'enregistrement) ; refaire la prise sur tout message déjà reçu
  non plus (une resynchronisation redonne d'anciens messages : `tests/application-entrant.test.ts`, « redonné ne reprend
  pas le fil »). ✅ **Accepté tel quel, décision de Julien du 2026-12-02** : risque étroit (un échec pile entre deux
  écritures), réparé au message suivant tapé sur le téléphone. Ne pas le corriger sans une nouvelle raison.
- **Le pool pg-boss du worker principal (2 connexions) est saturé sous rafale** (2026-12-01, banc d'un worker complet
  à 10 ms d'aller-retour) : 85 à 96 % du temps avec des demandes en attente, jusqu'à 48 à la fois, avec ou sans vidage.
  Il borne le débit de tout le worker (environ 60 jobs par seconde au banc) ; les entrants n'en ont pas souffert.
  Mesurer en production (latence réelle de Scaleway, `pool_attentes`) avant de relever `PGBOSS_MAX` (budget de
  connexions, `tests/deploy-scaleway.test.ts`).
- **Les relevés hors de `repeterAvecGigue`** : `ParcoursNumero.tsx` (deux `setInterval`) et `CreationModeleEnLigne.tsx`
  (toutes les 15 s) continuent de relever en 401 après l'expiration de la session. Les faire passer par lui.
- **Borner la préparation d'une file** (`PgBossQueue.ensure`) : partagée, une préparation BLOQUÉE (verrou, connexion à
  moitié morte, aucune limite de durée de requête sur ce pool) fait attendre tous les enfilements de la file jusqu'à
  l'abandon TCP. Avant, seul l'appel en cours restait pris. Un `Promise.race` d'une quinzaine de secondes suffirait.
- **Compter les reprises par battement** (« job heartbeat timeout ») dans `/ops` : c'est ce qui dira si de faux
  orphelins existent (une tâche vivante dont les battements n'ont pas pu partir).
- Le banc : programmer les sondages des onglets depuis le début du geste précédent (la console tire à heure fixe,
  le banc attend la réponse), et garder un fichier d'orchestration de l'hôte versionné.
## 🟡 Meta a refusé deux fois de relancer l'agent sur une réponse « à côté », puis accepté : cause non établie (2026-10-03)

Scénario lancé par le lien de test, sortie « Toute autre réponse » non reliée, réponse en texte libre : le parcours
s'arrête, la conversation est rendue à l'agent, et l'`agent_event` « réponse hors parcours » doit le faire répondre.
**Ça marche, modèle compris** : accepté à 19 h 40 (ouvert par un message rapide) et à 23 h 01 (ouvert par un modèle,
après « Reprendre la main » dans l'Inbox), l'agent a répondu les deux fois (heures de Paris). ⚠️ Une première version
de cette entrée concluait « après un modèle, l'agent ne répond pas » sur deux mesures : la troisième l'a démentie.

**Ce qui reste inexpliqué** : deux REFUS (« Validation error : Event request was not accepted »), à 19 h 25 en fin de
parcours après un modèle, puis renvoyé à la main vers 19 h 30, le contact sur la liste et l'agent tenant le fil. Seule
différence repérée : la conversation sortait d'une série de tests où l'agent avait annoncé un passage à l'équipe à
16 h 38 sans reparler depuis ; après qu'il a répondu à un message neuf (19 h 34), les deux événements suivants sont
passés. Non prouvé. Dans les deux cas, le `release` est refusé (l'agent tient déjà le fil après un modèle) sans gêner
l'événement. À regarder si un refus se reproduit en production : `GET /{phone_number_id}/agent_event/{id}` ne sert
qu'aux événements acceptés ; garder la conversation, l'heure et l'état du fil. Parade pour une démo : « Reprendre la
main » sur la conversation juste avant, pour partir d'un état propre.

## 🟡 Un envoi refusé par Meta en pleine avance laisse le parcours en attente, en silence (vu le 2026-10-03)

Pendant l'essai réel des envois de bloc, un bloc « formulaire » désignait un formulaire inexistant. Meta a refusé
(#131009) : `sendFlowMessage` lève, l'avance s'arrête, et la seule trace est la ligne
`processWorkflowAdvance: message ignoré` dans le journal du worker. Le parcours est resté en cours sur le bloc
précédent jusqu'à ce qu'un nouveau test le remplace ; ce que la console en montre n'a pas été vérifié à l'écran.
Le comportement est antérieur au déplacement des envois
(`src/workflow/envois-bloc.ts` ne fait que relayer l'erreur du client Meta). À regarder : rendre ce refus comme un
`SendRefusal` lisible (sortie d'échec du bloc, événement de bloc), au moins pour les erreurs de paramètre, qui ne
se corrigent pas en rejouant.

## 🟡 Widget WhatsApp : les jaunes ouverts (2026-10-03)

La liste vit dans le plan (`docs/superpowers/plans/2026-10-02-widget-whatsapp.md`, « Ce qui reste ») : la recopier
ici la ferait dériver. Les plus importants : une longueur minimale de phrase ; le scénario d'un widget qui démarre
DANS la boucle d'enregistrement des entrants (un envoi lent retarde les messages suivants du lot) ; une lecture des
widgets par message texte entrant, sans cache.

## 🟡 Le délai de reprise et le mode liste : les jaunes de la relecture de `53c112e8` (2026-09-30)

Lot « Traité relance le délai » (déployé et éprouvé le 2026-10-01). Aucun ne casse la production.

- 🟡 **`formesDuNumero` (formes brésilienne et mexicaine d'un numéro) ne sert qu'au chemin des modèles** : ni
  `reprendrePourLApp` ni `retirer` ne l'emploient, donc un contact de ces pays peut rester sur la liste de l'agent
  après une reprise.
- 🟡 **Le `catch` du `release` refusé est trop large** (`confier`, `src/inbox/fil.ts`) : il ne devrait tolérer que
  l'erreur observée de Meta (l'agent tient déjà le fil), pas toute erreur.
- 🟡 **Deux commentaires faux** : `src/worker.ts` (vers la ligne 510) et la JSDoc du fil qui dit encore « un fil déjà
  tenu par un opérateur reste tel quel ».
- 🟡 **La doc écrit comme un fait mesuré que Meta refuse `release` quand son agent tient le fil** : c'est une
  inférence (un refus observé le 2026-09-30), à écrire comme telle.
- 🟡 **`rouverte` se perd sur un job rejoué** : le second passage relit la conversation déjà rouverte et ne voit
  plus la réouverture, donc n'ouvre pas la demande.

## 🟡 Le coût par engagement des publicités : les restes de la relecture de `7ace4c9b` (2026-09-30)

Huit jaunes sur quatorze corrigés et déployés (`c6255bd4`). Ce qui reste ne touche pas un compte français.

- 🟡 **Fuseau** : les jours de Meta suivent le fuseau du compte publicitaire, les arrivées l'heure de Paris
  (`coutParPub`). `pub_connexion.fuseau` existe et pourrait borner les deux.
- 🟡 **Devise** : celle de la connexion au moment de la lecture, appliquée à tout l'historique ; après une
  reconnexion à un compte dans une autre devise, les anciens jours s'afficheraient dans la nouvelle.
- 🟡 **Performance** : l'index partiel `arrivees_pub_campagne_idx` ne porte pas `arrivee_le`, la CTE des arrivées lit
  toutes celles de l'espace. Négligeable aux volumes actuels.
- 🟡 **`limit(1000)` jamais mesuré** sur l'expansion des jours ; `paging.next` n'est pas suivi (journalisé
  seulement), et ce seraient les jours RÉCENTS qui manqueraient.
- 🟡 **L'écriture des jours par le câblage du worker n'est couverte par aucun test** (vérifiée en production).
- 🟡 **Une panne des campagnes push masque aussi l'accordéon des publicités** (il vit dans la même ligne).

## 🟠 L'agent de Meta et les publicités : à regarder (2026-10-01)

- 🟠 **Le message de passation de l'agent de Meta est en ANGLAIS** (« Thanks for reaching out! I'll ask a
  representative to respond », vu le 2026-09-30 sur une conversation en français) : c'est le message automatique
  de Meta. Voir s'il se règle (langue, texte) dans les réglages de l'agent.
- 🟠 **Lire les Business AI Terms connecté au Business Manager** (`facebook.com/legal/meta-business-ai-terms`) :
  rôle de Meta, usage des conversations pour la publicité ou l'entraînement, clause UE. Requis avant la première
  question d'une DSI. Le point de départ est dans `brain/MESSAGINGME.md`.
- 🟠 **L'ancienne console `mba.messagingme.app` n'est pas reconstruite** : elle montre encore le choix d'audience
  et le panneau de liste retirés de la console actuelle.
- 🟠 **App Review des six permissions publicitaires** le jour où un client devra brancher SEUL son compte : un texte
  et une vidéo PAR permission (doc Meta), tournés pendant une vraie création de publicité. Inutile tant qu'un
  admin de l'app branche les comptes (accès standard, mesuré sur Groupama PJ le 2026-09-30).

## 🟡 Lecture des fichiers déposés : ce que le worker borne sans le corriger (2026-09-30)

Depuis le 2026-09-30, un CSV, une page de FAQ, un document déposé ou les pages d'un site se lisent dans un worker
(`src/lib/hors-boucle.ts`) : échéance de 10 s (30 s pour un document, 20 s cumulées pour les pages d'un aperçu ou d'un
import de site), 1 Go de tas, quatre lectures EN COURS à la fois. Les formes ci-dessous ne figent donc plus l'API ;
chacune occupe un cœur jusqu'à l'échéance, puis le fichier est refusé en 400. Ce qui reste : un vrai fichier qui les
frôle serait refusé au lieu d'être lu, et quatre dépôts hostiles simultanés occupent quatre des huit cœurs du VPS le
temps de l'échéance.

- 🟡 **Guillemets mal placés puis une traîne d'espaces** : papaparse reparcourt la traîne à chaque guillemet
  (`extraSpaces`, puis `trim()`), soit N x K par lecture. 101 Ko : 1,5 s ; 330 Ko : 123 s selon la relecture.
- 🟡 **Doublons d'en-tête** : `a_1` ... `a_8192` puis 8 192 fois `a` passe la borne de colonnes, et le renommage de
  papaparse repart de `a_1` pour chaque doublon, soit un coût quadratique. 1,8 s pour 8 192 colonnes.
- 🟡 **Un .docx de quelques centaines d'octets** (`texteDocx`, `src/agent/setup/piece-jointe.ts`) : ses trois
  expressions sont quadratiques sur un `document.xml` fait de `<` ou de balises non fermées (80 000 `<` dans 227
  octets : 8,2 s, selon la relecture). Piste mesurée linéaire : `[^<>]` au lieu de `[^>]`, et `[^<]*` au lieu de
  `[\s\S]*?` (un `<` brut n'existe pas dans un `document.xml` valide).
- 🟡 **Une suite de lignes courtes dans un document texte** (`texteEnFiches`, même fichier) : chaque ligne qui
  ressemble à un titre recolle toute la section courante (`contenuDe`). `T` suivi de deux sauts de ligne, répété :
  120 Ko 10,2 s selon la relecture. Piste : tenir la longueur au fil de la lecture au lieu de tout recoller.
- 🟡 **Sous les bornes, le coût suit la taille**, dans le worker désormais : un million de lignes d'un caractère 1,9
  à 2,7 s, un guillemet sur deux caractères sur 8 Mo 6,2 s et 1,2 Go, 16 384 noms puis 250 rangées pleines 7,5 s et
  700 Mo.
- 🟡 **Le fil principal paie encore la relecture et la reconstruction des rangées d'un import**, en proportion des
  cellules présentes. Mesuré EN PRODUCTION le 2026-09-30, sur le plus gros vrai fichier (762 600 numéros) : 1,2 s de
  boucle bloquée, pendant une lecture de 5,9 s. Cette ligne annonçait 0,18 s : c'était, sur le poste, la seule
  relecture du JSON ; la reconstruction des rangées y pèse autant, et le VPS a mis près de trois fois le temps du
  poste pour les deux. Un CSV forgé de 7,5 Mo (16 384 noms de 200 caractères, 140 rangées pleines) : 0,8 s et 228 Mo
  de tas sur le poste, contre 1,8 s et 1,4 Go quand les rangées revenaient par nom. L'aperçu ne rapporte que quatre
  rangées (0,12 s sur le même fichier). Remède : faire arriver les rangées par morceaux, chacun relu et reconstruit
  entre deux tours de boucle ; ou que `importContacts` lise les rangées par numéro de colonne.
- 🟡 **Le plus gros vrai CSV n'a qu'une marge de 1,7 sous l'échéance de 10 s, en production** : 5,9 s mesurées le
  2026-09-30, contre 3 s sur le poste. Un VPS chargé pourrait le refuser. Déclencheur : un refus `echeance` sur
  `parseCsvCompact` pour un vrai fichier (journal `lecture_interrompue`). Remède : relever l'échéance de l'import de
  contacts, ou la lecture par morceaux ci-dessus.
- 🟡 **Le plafond de quatre lectures est commun à tous les espaces**, et compté par process. Les routes de la FAQ et
  des pièces jointes de l'assistant n'ont pas le plafond coûteux par espace : un seul administrateur peut y garder
  les quatre places (quatre fichiers lents toutes les 10 s), et l'import de contacts, la FAQ et les documents de
  TOUS les espaces rendent alors 429 le temps qu'il insiste. Remède : une part par espace, ou le plafond coûteux sur
  ces routes ; et un compteur partagé, en base, le jour où l'API tourne en plusieurs instances. Les pages d'un site
  ne gardent une place que pendant leurs lectures (pas pendant qu'elles attendent le réseau), 20 s au plus par
  requête, sous le plafond coûteux (10 par minute et par espace) : à 10 requêtes par minute de 20 s de lecture, un
  seul espace en tient pourtant 3,3 en moyenne, en continu.
- 🟡 **Un 429 peut tomber au milieu d'un parcours de site** : chaque lecture d'un aperçu (jusqu'à cent) repasse le
  plafond de quatre, et quatre imports lents d'autres espaces pendant la soixantième font refuser l'aperçu après des
  minutes de réseau. Rare, une lecture de page durant quelques millisecondes ; chaque refus est journalisé
  (`lecture_interrompue`, raison `occupe`). Déclencheur : ces refus apparaissent sur `pageEnFiches` ou
  `liensDeLaPage`. Remède proposé par la relecture du 2026-10-01 : un lecteur qui a déjà lu attend une place, pendant
  un temps borné, avant de refuser.
- 🟡 **Un parcours de site lit ses pages une à une** : depuis l'échéance de 30 s par requête (2026-10-01), un site à
  plus de 0,6 s par page ne rend qu'une partie de ses cinquante pages à l'aperçu, et l'import propose les restantes
  d'un nouveau clic. Les lire quatre à la fois diviserait la durée d'autant. Déclencheur : la ligne de journal
  `parcours_coupe` chez de vrais clients. ⚠️ L'ordre en largeur et le plafond de pages devront rester ceux d'aujourd'hui.
- 🟡 **`--max-old-space-size` l'emporterait sans bruit sur la limite de 1 Go d'un worker** (mesuré par la relecture
  sous Node 24, en ligne de commande comme dans `NODE_OPTIONS`). Rien ne le pose aujourd'hui (`NODE_OPTIONS` vide
  dans le conteneur de production, vérifié le 2026-09-30) : à ne pas ajouter sans relever cette limite.
- 🟡 **Une image lue par le modèle de vision peut ensuite tomber en 429 ou à l'échéance** du découpage (pièce
  jointe de l'assistant) : la lecture payée est perdue. Le plafond de 2 € par mois des assistants borne la perte.

## 🟡 Lecture des CSV : les restes de la réparation du séparateur (2026-09-30)

- 🟡 **Un CSV aux rangées inégales retombe encore sur la devinette de papaparse** (`parseCsv`, `src/crm/csv.ts`) :
  `separateurCsv` exige que les 50 premières rangées aient toutes le même nombre de colonnes. Une seule rangée
  courte (une question de FAQ sans réponse, une cellule de fin absente d'un fichier écrit à la main) suffit, et un
  fichier en point-virgule dont les cellules portent des virgules est lu en virgule : zéro paire de FAQ, zéro
  contact (mesuré par la relecture). Un export Excel écrit toutes ses cellules et n'est pas concerné. Remède
  esquissé et mesuré par la relecture : une seconde passe propre à `parseCsv`, qui a un en-tête (même ordre de
  séparateurs, en-tête d'au moins deux colonnes, aucune rangée plus longue que lui, la majorité aussi longue).
- 🟡 **Une première ligne faite de séparateurs seuls devient l'en-tête** (`parseCsv`, vu le 2026-09-30, antérieur) :
  papaparse renomme ses cellules vides (`_1`, `_2`...) avant de sauter les lignes vides. Sur `;;;` puis
  `nom;tel;ville;cp`, les en-têtes lus sont `_1`, `_2`, `_3`, le vrai en-tête devient une rangée de données et la
  colonne `nom` disparaît : l'import ne trouve plus le téléphone et écarte tout. Un export de tableur dont la
  première ligne est vide le produit. Remède esquissé : lire à partir de la première rangée non vide.

## 🟡 L'agent de Meta en mode liste : deux courses que la relecture a laissées porter (2026-09-30)

Les deux naissent de l'ordre « Meta d'abord, la ligne de `mba_liste` ensuite » (`src/mba/liste.ts`), voulu : sans
l'identifiant rendu par Meta, on ne peut plus retirer. Fenêtre de quelques centaines de millisecondes, aucune vue
en production.

- 🟡 **Un « confier » et un modèle concurrents.** L'ajout est fait chez Meta, la ligne pas encore écrite : le
  retrait avant un modèle (`retirerAvantUnModele`) lit la table, n'y voit pas le contact, et le modèle part vers un
  contact que l'agent a sur sa liste. L'agent répond alors à la réponse du contact à la place du scénario. Piste :
  un verrou court par contact (bail en base, sur le modèle de `src/campaign/run-lock.ts`) pris par les deux gestes.
- 🟡 **La compensation d'un `poser` en échec peut retirer l'entrée d'un « confier » concurrent.** Deux confier du
  même contact : le premier ajoute et écrit sa ligne ; le second, parti avant la ligne, reçoit le 400 de doublon,
  retrouve la MÊME entrée par relecture, puis son `poser` échoue (panne de base) et sa compensation la retire chez
  Meta. La ligne du premier reste : notre table croit le contact sur la liste, Meta non. Ses messages rangés en
  `standby` ne sont alors plus requalifiés (il est « présent ») et n'arrivent à personne. Piste : ne compenser que
  l'entrée que CE geste a créée (pas celle retrouvée par relecture).

## 🟡 Bot d'aide : une course entre le chargement et la vectorisation (relecture du 2026-10-20)

- 🟡 **`ecrireVecteurs` écrit par `id` sans vérifier que le texte n'a pas changé depuis sa lecture**
  (`src/aide/fiches.pg.ts`, même forme dans le dépôt de connaissance des agents). Un `aide:charger` qui tombe pendant un
  passage du balayage laisse à une ligne le vecteur de son ANCIEN texte, pour de bon (elle ne redevient pas « à
  vectoriser »). Le découpage en morceaux élargit l'exposition : une étape insérée renumérote les morceaux suivants, donc
  change leur texte. Risque faible (deux écritures à moins d'une minute). Piste : conditionner l'update à l'`updated_at`
  lu, ou à une empreinte du texte.

## 🟠 Suites de la recharge Stripe et du panneau Détail (2026-09-29)

- **Julien** : ajouter l'autorisation **Invoices : Lecture** à la clé restreinte « Messaging Me console », puis
  cliquer « Facture » sur l'achat ENGAGE100 de Paramètres > Crédit IA. Sans elle, le lien rend un refus lisible.
- 🔴 **À VÉRIFIER : la lecture du fil n'a pas de garde de visibilité.** Relevé par l'implémenteur du panneau :
  la route de détail passe par `visibiliteSql`, la lecture des messages du fil non. Un agent qui ne voit que ses
  conversations lirait donc le fil d'un collègue par l'URL, sans voir son panneau. Mesurer avant de corriger.
- 🟡 **Une traduction coupée par le délai n'est pas débitée** (`src/traduction/traduire.ts`) alors que Vercel l'a
  peut-être facturée : la commission de 10 % absorbe l'écart tant que c'est rare.
- 🟡 **La révocation d'une clé (`DELETE /ops/cle-modele/:tenantId`) est défaite par la traduction suivante**, qui
  rouvre une clé si l'espace a du crédit. ⚠️ Fermé pour la SUPPRESSION d'un espace (RC8, 2026-10-07 : l'espace est
  verrouillé et une clé ne s'ouvre plus pour un espace verrouillé), pas pour une révocation seule d'un espace actif.
- 🟡 **Mode test Stripe** (produits, clé restreinte, destination webhook en test) : facultatif, l'essai final a
  été fait en live avec un code promo à 100 %.

## 🟡 Vitrine (`app.messagingme.fr`) : restes du 2026-10-03

- **Search Console** (Julien) : déclarer la propriété du domaine (enregistrement TXT chez OVH, ou un fichier de
  vérification que Claude pose), puis soumettre `https://app.messagingme.fr/sitemap.xml`. C'est ce qui
  déclenche l'indexation : un moteur de recherche ne trouvait aucune page du domaine le 2026-09-30.
- **Un lien depuis messagingme.fr** vers la vitrine (aucun sur l'accueil du site mère), avec le travail sur le lien
  entre les deux sites.
- **Générer le sitemap.** L'en-tête et le pied se génèrent depuis le 2026-10-16 (`npm run vitrine:entete`, gabarits
  dans `scripts/vitrine/`) ; `site/sitemap.xml` se tient encore à la main. Cible : `scripts/vitrine/`, jamais `site/`
  (tout y est publié).
- **Le `?v=` des images anglaises.** `scripts/vitrine/anglais.ts` le retire quand il passe une image à sa version
  `-en` : une image anglaise remplacée sous le même nom reste un jour en cache chez qui l'a vue (vécu le 2026-10-19,
  iPhone et fenêtres de navigateur). Reprendre le `?v=` de l'image française.
- **La bulle des trois accueils ouvre le Live Chat depuis le 2026-12-25** (`5541jnsq53f6`, demandé par Julien), avec les mêmes textes dans les
  trois langues. Les deux bulles WhatsApp d'avant (`ndabjvs20vc4`, `dyzfezy33kcx`) restent dans la console : le retour arrière, puis à supprimer.

## 🟠 Suites de « approfondir la racine » (2026-09-27 et 28, plan `docs/superpowers/plans/2026-09-27-approfondir-la-racine.md`)

1. **Essais réels à faire par Julien** (ils demandent sa session) : répondre depuis l'Inbox ; s'envoyer un message
   WhatsApp (premier entrant depuis le lot 5 : vérifier qu'il arrive, puis relire `webhook_events` et les jobs
   `webhook`) ; ouvrir Statistiques > coûts (mêmes montants qu'avant le lot 2) ; prendre puis rendre une
   conversation tenue par l'agent de Meta.
2. **Jaunes laissés par les relectures** :
   - `tests/pubs-cablage.test.ts` : l'inventaire des écritures du jeton exige `.poserJeton(` / `.remplacer(` avec un
     point (un appel déstructuré lui échappe) et `.remplacer(` est trop générique ;
   - `reprendrePourLApp({ saufOperateur })` (`src/inbox/fil.ts`) prend l'état d'attente `app_human` d'une fin de
     parcours pour un opérateur : un clic de publicité à ce moment ne lance pas son scénario (le message arrive
     dans l'Inbox, rien n'est perdu) ;
   - agent de Meta allumé sans numéro connecté : une fin de parcours laisse la conversation en `app_human`, que le
     balayage ne rend plus ; « Rendre la main » répond 409. À dire dans l'écran si ça se présente ;
   - décision 1 appliquée à une campagne à scénario de masse : elle efface l'escalade de chaque destinataire. À
     confirmer avec Julien sur ce cas ;
   - `/tenants/:id/conversations/:id/prendre` : une panne de base avant l'appel à Meta sort en 500 (Cloudflare
     mange le corps) au lieu de 409 ;
   - `FlowMappingDeps.audit` (trace du consentement capté par un Flow) reste optionnel.

## 🟠 Suites de la session du 2026-09-25 au 27 (MFA, audit ponytail, commentaires)

1. **`/ops` nominatif avec double authentification** (lot 4 du bilan, `docs/prive/BILAN-AUDITS-2026-09-22.md`).
   Aujourd'hui un jeton partagé unique, sans identité. À cadrer avec Julien : nombre de comptes, accès de secours,
   durée de session. La moitié « admins d'espace » est faite et éprouvée (2026-09-27).
2. **Jaunes laissés par les relectures** :
   - `tests/http-inbox.test.ts` a perdu le cas « `POST /tenants/AUTRE/conversations/:id/traiter` -> 403 » en
     retirant son voisin 503 : le remettre ;
   - `tests/role-admin.test.ts` ne vérifie que l'AGENT sur les écritures des modules montés sur `g.auth`, où
     `forbidNonAdmin` est la seule barrière : ajouter le manager ;
   - quelques valeurs de `tests/routes-inertes.ts` ne reproduisent pas exactement l'ancienne absence
     (`agentsInertes.etatPourLint`) ; des fixtures contournent encore le typage par `as unknown as` ;
   - l'écran Équipe montre « Réinitialiser la double authentification » même pour un membre qui n'en a pas (la
     liste des membres ne dit pas qui a un facteur) ;
   - une alerte Telegram au déclenchement du blocage des codes (seul le journal le trace aujourd'hui) ;
   - un agent promu admin garde sa session sans facteur jusqu'à 12 h.
3. **L'heure de planification d'une campagne** s'affiche à l'heure de Paris (`web/app/campaigns/page.tsx`) alors
   qu'elle se saisit à l'heure du poste (`datetime-local` de `EtapeRecap.tsx`) : un poste qui n'est pas à Paris lit
   une autre heure que celle qu'il a tapée.
4. **Commentaires de `src/salesforce`** : pas traités par le chantier du 2026-09-27, sa session y travaillait.
5. **`LLM_PROVIDER`** à retirer de `.env.prod` sur le VPS (la fabrique de LLM a disparu au lot 1 de l'audit).
6. **Julien** : révoquer les deux clés d'API de l'essai réel du 2026-09-25 (puis vérifier le 401), supprimer les
   contacts fictifs +33639980001 à 04 et le champ `essai_api_x`.

## 🔴 App Salesforce core : L0 mesuré, BLOQUÉ par la liaison du namespace (2026-09-27)

Le pendant de HubSpot pour le Salesforce « core » (Leads, Contacts, Opportunités, Campaigns), en offre de
prospection. **Tout est dans la spec** : `docs/superpowers/specs/2026-09-26-app-salesforce-design.md`
(décisions de Julien, architecture, données, flux, lots L0 à L5, méthode de livraison, essai réel qui clôt).

Plan : `docs/superpowers/plans/2026-09-26-app-salesforce.md`. **L0 est fait** (résultats :
`docs/salesforce-mesures-2026-09.md`) : la recherche par téléphone a son algorithme, l'upsert par External ID
rend tout idempotent, l'appel Apex signé traverse Cloudflare. Namespace réservé : `engagemeapp` (`engageme` pris).

🔴 **LE BLOCAGE** : Salesforce refuse de relier `engagemeapp` au Dev Hub. Son application « SalesforceDX Namespace
Registry » exige PKCE (verrouillé, « contactez le Support »), et sa fenêtre de liaison ne l'envoie pas
(`missing required code challenge`). Sans cette liaison, aucun package géré 2GP, donc ni installation chez un
client ni les mesures 1, 5, 8 et 10. **Cause mesurée le 2026-09-28** : le durcissement de sécurité imposé par
Salesforce depuis juillet 2026 (PKCE obligatoire et verrouillé), que son propre bouton n'envoie pas ; revérifié le même
jour, même refus (détail : `docs/salesforce-mesures-2026-09.md`). **Prochain pas : faire lever le blocage par
Salesforce.** Fait le 2026-09-28 : inscription au programme partenaire (ISV, solution composite), accès EN
ATTENTE de validation par e-mail ; une fois admis, ouvrir un ticket partenaire avec le message du document des
mesures (ou l'envoyer à `partnercommunitysupport@salesforce.com`). En parallèle, le message sur la communauté
Trailblazer. La partie serveur de
L1 (migration 0183, client REST, store, connexion, routes, écrans) est DÉPLOYÉE depuis le 2026-09-27, invisible tant
que `SALESFORCE_CLIENT_ID` n'est pas posé (la route rend 404, la carte se cache).

## 🟠 Connecteurs API : un défaut restant, vu pendant l'essai Brevo (2026-09-28)

Vu en montant, avec Julien, un scénario qui répond sur le numéro WhatsApp d'un client Brevo par l'API de Brevo.

- **Le mode d'authentification et le nom d'en-tête d'un système ne se modifient pas après création**
  (`web/components/ConnecteursBibliotheque.tsx` : seul le secret se remplace), et le nom d'en-tête est
  pré-rempli à `x-api-key`. Brevo attend `api-key` : il a fallu supprimer et recréer le système deux fois.

## 🟠 `features.md` se contredit à TROIS endroits, trouvé en écrivant les fiches d'aide (2026-09-23)

Écrire les quinze fiches a obligé à lire `features.md` section par section, et trois affirmations y sont
démenties par une AUTRE section du même fichier, ou par le code. Les fiches, elles, ont été écrites sur
l'état réel, vérifié ; c'est `features.md` qui reste à corriger.

- **Les droits du manager.** « Comptes & authentification » dit « Manager et agent ont les mêmes accès
  aujourd'hui ». « Sécurité & compliance » dit l'inverse, et le code tranche pour elle : la carte de la
  console range Paramètres et les quatre écrans de Sécurité en `encadrement`, donc un manager les voit.
- **Le journal des actions.** « Navigation » le place dans Paramètres. « Sécurité & compliance » dit qu'il
  en est parti, et l'écran Paramètres ne le porte effectivement plus.
- **Les outils de l'agent de Meta.** Sa section les décrit comme livrés (« Envoyer un bloc », « Lancer un
  scénario », la réponse « à côté »), et se termine par un « ⛔ Pas encore » qui les annonce à faire.

⚠️ **POURQUOI C'EST ICI ET PAS DANS LES FICHES.** Le bot d'aide ne lit pas `features.md`, il lit les fiches :
le risque n'est donc pas qu'il réponde faux aujourd'hui, c'est que la PROCHAINE fiche écrite depuis une
section périmée le fasse. 🔴 Et la garde de dérive ne peut rien y voir, par construction : elle compare une
fiche à SA section, jamais une section à la réalité.

## 🟡 Outils MCP de l'agent de Meta : les restes de la route A (livrée le 2026-10-02)

La route A est en production (plan `docs/superpowers/plans/2026-10-02-outils-mcp-agent-meta.md`, récit au journal du
2026-10-02). Restent, de sa relecture :

- **Le relais ne transmet pas l'abandon au résolveur MCP.** Passé `DELAI_REPONSE_MCP_MS`, le relais répond à Meta et
  journalise `timeout`, mais `src/agent/resolvers/mcp.ts` ne lit pas `entree.signal` : un outil d'écriture lent peut
  encore agir chez le serveur sans que l'agent le sache. Le budget de la session est déjà ramené à l'échéance.
- **Le câblage de « Donner à l'agent de Meta » (`proposerMcp`, `src/index.ts`) n'a pas de test d'intégration** : les
  tests de route passent par un faux, un câblage qui ne ferait plus que rattacher resterait vert. Et un
  rafraîchissement MCP concurrent peut, entre le rattachement et l'activation, laisser une ligne éteinte (que
  « Supprimer » retire).
- **Les gestes d'un outil MCP partagé ne sont pas joués par le relais** (ceux d'un connecteur HTTP non plus) : un
  geste réglé côté agent IA est muet côté agent de Meta, sans que rien ne le dise.
- **« Réactiver » un outil MCP éteint par un rafraîchissement ne montre pas ce qui a changé**, alors que la fiche d'un
  agent IA a `debranchesParRafraichissement`. La ligne dit désormais les deux causes possibles.
- **La description de repli** (« Outil <nom>. ») d'un outil MCP importé sans description : vérifier à l'essai que
  Meta l'accepte et que l'agent l'appelle quand même.

## 🟡 Outils MCP : les restes de la soirée du 2026-10-02 (outils enregistrés, Connecter, essai réel)

Relecture du lot « outils proposés » (`1b62b2fe`) : 0 rouge, 8 jaunes, dont deux corrigés dans « Connecter »
(`95f62099` : la lecture ratée n'est plus une liste vide ; « Donné à » se tait face à l'API d'avant). Restent :

- **Deux tests manquent** : les champs `propose`/`utilisePar` d'`outilsPourEcran` sur une vraie base, et
  `proposer` face à un espace voisin. (Le filtre de la section MCP d'un agent IA a disparu : la page affiche la
  liste `offrables` du serveur, règle unique du catalogue.)
- **La page Connecteurs MCP relit les outils de TOUS les serveurs à chaque nouvelle liste**, et deux fois le serveur
  importé. Mineur à l'échelle actuelle.
- **Un outil MCP qui prend une LISTE est « inutilisable »** (`aplatir.ts`) : `tag_conversation` de notre propre
  serveur en est un. À ouvrir quand un client en aura besoin.
- **Changer la source d'un paramètre ne republie pas** : vécu à l'essai, la garde d'identité n'a pris qu'après
  « À envoyer ». Republier tout seul après « Enregistrer les réglages » d'un outil donné à l'agent de Meta.
- **Le libellé « query string »** d'un paramètre est brut : « Paramètre query (texte), obligatoire : qui le
  remplit ? » proposé à Julien.
- **L'agent de Meta se tait sur un compliment** (« J'aime beaucoup ce que vous faites », 2026-10-02 18 h 00) : ni
  réponse ni passage à l'équipe. Comportement de Meta, à surveiller sur de vrais clients.

## 🟡 Plafond et tableau de l'agent de Meta : les restes (2026-10-02)

- **L'écriture du plafond ne laisse aucune trace** dans le journal d'audit, et remplacer un plafond posé ailleurs
  (`autres`, rendu par la route) ne se fait pas confirmer.
- **L'estimation de coût repose sur le prix public** (2 $ le million de jetons, 4 à 5 cents la réponse,
  `PRIX_MESSAGE_AGENT_USD`, partagé par le serveur et la console dans `web/lib/partage/agent-meta.ts`) : à confronter
  à la facture de Meta avec Julien. Aucune API ne rend la consommation de l'agent (mesuré le 2026-10-02).
- **La carte « Agent de Meta » de Performance Lab s'affiche aussi pour un espace sans agent de Meta**, avec des zéros.

### Deux voisins trouvés dans la même page de Meta, à ne pas mélanger avec ce lot

- **`upsertOAuth` et `upsertCertificate` (mTLS) existent chez Meta**, nous ne savons poser qu'une clé d'API.
  ⚠️ Sous la route A c'est **sans objet** : Meta présente notre clé à notre relais. Ce qui manque est OAuth
  dans NOS connecteurs (`agent_tool_sources`), qui ne connaît que `none` / `bearer` / `header`, gravé dans un
  CHECK de la migration 0088. Zéro machinerie de renouvellement dans tout `src/` (pas un `refresh_token`, pas
  un `expires_in`) : l'OAuth HubSpot vit dans un AUTRE service. Écrit une fois, il servirait trois
  consommateurs (agent IA, bloc Appel HTTP d'un scénario, relais MBA). La migration RELAcHE un CHECK, donc
  **avant** le déploiement.
- **L'énumération d'`auth_type` de Meta liste six valeurs et la page dit que TROIS sont supportées**
  (`OAUTH2_CLIENT_CREDENTIALS`, `API_KEY`, `NONE`). Lire l'énumération sans lire la phrase mène à un refus à
  l'exécution.

## 🟡 Le reste du lot de retours de Julien du 2026-09-24

Le lot est livré pour l'essentiel (`7fef0a32`, `b9ae5070`, `7cce2924`, `b008edb0`, `05f96762`, `e65a112a`, plus
le lot de l'assistant). Ce qui suit est ce qui reste.

### 1. Deux gestes en attente du go de Julien

- 🔴 **`npm run aide:charger`** : la fiche d'aide du répondeur de Meta a changé DEUX fois le 2026-09-24
  (empreinte `5ebc5f` → `4ab4c2` → `d65ab5`). Tant qu'elle n'est pas rechargée, **le bot d'aide sert au client
  la version qui dit « Meta l'ouvre progressivement, par pays et par secteur »**, ce qui est faux. Ce script
  écrit dans la base de PRODUCTION depuis ce poste, hors de la garde de déploiement.
- 🔴 **Le déploiement de l'API** : la ligne « moyen de paiement » est retirée côté serveur
  (`src/mba/completion.ts`), donc elle reste affichée jusqu'au `up -d --build`.

### 1 bis. Le titre d'une carte RCS SIMPLE reste hors de portee de la console (2026-09-24)

⚠️ **Le modele l'accepte, aucun ecran ne sait le saisir.** `RcsCard.title` existe dans `src/rcs/types.ts` et
part bien chez smsmode (`toCardContent`), mais `RcsMessageForm` n'a pas ce champ : seules les cartes d'un
CARROUSEL portent un titre editable (`rcs-carte-N-titre`). Un client qui veut une carte simple titree doit
donc faire un carrousel d'une carte, ce que le formulaire refuse (deux au minimum).

🔴 **Trouve parce qu'un commentaire l'affirmait a tort**, dans `CreationMessageRcsEnLigne.tsx` : il disait
ouvrir le chemin vers « une carte a TITRE ». Corrige le 2026-09-24. C'est exactement le motif du depot,
une justification fausse est pire qu'aucune parce qu'elle sera recopiee, et elle l'avait deja ete dans le
message de commit `b008edb0`, qu'on ne peut plus corriger.

Le geste, s'il est decide : un champ titre dans `RcsMessageForm`, borne a 200 caracteres comme le schema le
prevoit deja (`rcsCardSchema`), et le `.refine` « titre OU media » devient atteignable sans image.

### 2. La question de vocabulaire est TRANCHÉE (2026-09-24), et mon chiffre était faux

**Julien : « Boutons » partout.** Fait en DEUX fois : `db292cf6` pour le libellé du champ, puis
`5d85f202` pour la description du canal, restée en « suggestions » jusqu'à ce qu'une relecture à froid la
trouve.

⚠️ **ET LE « QUATRE ÉCRANS » QUE CETTE SECTION ANNONÇAIT ÉTAIT FAUX.** `RcsMessageForm` et
`WorkflowConfigPanel` disaient « Boutons » depuis toujours, et l'éditeur partagé retombait lui-même sur
« + bouton ». Ce qui portait le mot de Google : le LIBELLÉ du champ de l'écran de campagne, et la
DESCRIPTION du canal RCS deux étapes plus tôt. Le chiffre avait été avancé pour évaluer un coût, il a servi
à décider, et il était faux dans le sens qui décourage.

🔴 **ET LE PREMIER BALAYAGE N'A VU QUE LE LIBELLÉ, PAS LE MOT**, d'où la seconde passe. Un renommage se
balaie sur le MOT, sans distinction de casse, sur tout ce que le client LIT, pas en comparant les libellés
des écrans entre eux.

⚠️ Corollaire trouvé en le faisant : le prop `libelleAjout` de `RcsButtonsEditor` n'existait que pour cet
appelant divergent. Son seul APPEL est parti avec le renommage (`db292cf6`, dans `EtapeContenu.tsx`), sa
DÉCLARATION deux commits plus tard (`310caf7a`, dans `RcsButtonsEditor.tsx`) : deux commits, deux fichiers,
sinon il restait une porte de sortie ouverte pour la divergence qu'on venait de refermer.

🔴 **ET CETTE PARENTHÈSE S'EST ACCUSÉE D'UNE FAUTE QU'ELLE N'AVAIT PAS COMMISE.** Elle disait que la ligne
avait « d'abord attribué son retrait à `db292cf6`, qui ne touche même pas ce fichier ». Deux erreurs : aucune
version de ce fichier n'a jamais nommé `db292cf6` ici (elle disait « parti avec lui », sans commit), et
`db292cf6` touche bien `EtapeContenu.tsx`. Une confession inventée est une fausseté de plus, pas une
réparation : un aveu se vérifie dans `git log -S` comme n'importe quelle autre affirmation.

### 3. Deux constats laissés porter

- Le diff de l'assistant du MBA reste en **tout ou rien**, là où celui d'un agent IA s'accepte ligne par ligne
  et s'édite. C'est une décision écrite dans le code (« UN SEUL BOUTON, ET PAS DE SECONDE CONFIRMATION »,
  2026-09-14) et Meta n'a ni corbeille ni annulation : la changer est un arbitrage produit, pas un alignement.
- `web/app/agents/page.tsx` : `avertissements` n'est toujours pas remis à `null` au changement d'agent.

### 4. L'entrée périmée du backlog, à nettoyer au prochain `/sync`

🔴 L'entrée « BUG — « Modèle et scénario » demande DEUX choix au lieu d'un » (2026-09-13) est **corrigée
depuis longtemps** : le sélecteur de modèle est conditionné à `formule === 'seul'`, et le modèle se déduit du
premier bloc du scénario par `firstTemplateOf`. Un 🔴 périmé dans un backlog coûte plus cher qu'une ligne
oubliée, parce qu'on le recroit.

## 🟡 Le reste du refactor des deux écrans d'agent (2026-09-23)

Le lot est livré, relu de bout en bout et déployé. Ce qui suit est ce qui reste, et **le premier point est
le seul qui touche du code**.

### 1. Deux `!` qui font compiler un câblage qui tomberait à l'exécution

`src/index.ts`, bloc `agents:`, deux lignes voisines (vers 1637) :

```ts
consommationAgent: (tenant, agentId, jours) => agentSessions.consommation!(tenant, agentId, jours),
messagesAgent:     (tenant, agentId, jours) => agentSessions.messagesTenus!(tenant, agentId, jours),
```

🔴 **CES DEUX `!` SONT REDONDANTS, ET C'EST LE MOINS GRAVE.** Mesuré par la relecture à froid de la session
voisine : `agentSessions` est construit par `new PgAgentSessionStore(pool)` **sans annotation de type**, et
la classe déclare `consommation` et `messagesTenus` en méthodes pleines. TypeScript n'a donc besoin d'aucune
assertion. Le motif écrit dans le plan du lot (« il est là parce que la méthode est optionnelle dans
l'interface ») ne s'applique pas à une référence de classe concrète.

⚠️ **Ce qui reste après le constat de redondance est un SILENCIEUX.** Le `!` continuerait de compiler le
jour où quelqu'un retype cette variable par l'interface `AgentSessionStore`, où les deux méthodes SONT
optionnelles. Le symptôme serait alors `is not a function` à l'exécution, sur un écran d'administration. Ce
n'est pas théorique : `src/workflow/executor.ts` type déjà un store par son interface.

**Deux façons de le fermer, et la seconde est la bonne** : retirer les deux `!` ferme le cas d'aujourd'hui ;
rendre les deux méthodes REQUISES sur l'interface `AgentSessionStore` (`src/agent/session-store.ts`) le
ferme structurellement et fait tomber les `!` d'eux-mêmes. ⚠️ La seconde touche `consommation`, donc du code
hors du lot : elle se décide, elle ne se glisse pas.

🔴 **`src/index.ts` EST UN FICHIER DE CÂBLAGE PARTAGÉ.** Annoncer à la session voisine avant de l'ouvrir, et
**construire le commit en plomberie** (`GIT_INDEX_FILE` temporaire, `read-tree origin/main`, `hash-object`,
`commit-tree`) plutôt qu'en `git commit --only`. Raison mesurée le 2026-09-23 : `--only` ne protège que si
le CONTENU du fichier est encore le sien, et le hook `rayon-de-souffle` AGRANDIT la fenêtre en ajoutant un
aller-retour entre la vérification du diff et le commit. Deux sessions y ont perdu du travail le même jour.

### 2. Un arbitrage qui attend Julien : la pastille de l'en-tête

Sur l'écran de l'agent de Meta, la pastille de l'en-tête montre l'état du **numéro**, pas celui de l'agent.
Sur un numéro sain dont l'agent est éteint, l'écran affiche donc un point vert à côté d'une ligne qui dit
que personne ne répond. Les textes ont été corrigés pour dire « l'état du numéro WhatsApp » ; le choix, lui,
reste ouvert. L'information qui manque vraiment serait l'interrupteur de l'agent, disponible dans les
réglages que l'onglet Activation lit déjà.

### 3. L'essai réel qui clôt la feature, et qu'aucun test vert ne remplace

Ouvrir les deux écrans, sur un agent complètement réglé et sur un agent vide, et vérifier quatre choses : le
bon logo de fournisseur, le nombre d'étapes restantes comparé à ce que les onglets contiennent vraiment, le
chiffre de messages comparé au Performance Lab sur la même période, et la colonne d'onglets sur un téléphone,
où elle doit redevenir la barre horizontale.

⚠️ **Le troisième point ne tombera PAS juste, et c'est attendu** : l'en-tête compte tous les messages des
conversations tenues, envois de campagne compris, là où le Performance Lab exclut les modèles sortants. La
légende l'avoue désormais. Ce qu'on vérifie est que l'écart va dans ce sens et dans cet ordre de grandeur,
pas qu'il est nul.

### 4. Trois constats mineurs laissés porter, relus par la revue suivante

- `web/app/agents/page.tsx` : `avertissements` n'est pas remis à `null` au changement d'agent, alors que
  `manques` et le chiffre le sont désormais. Une ligne, dans le même fichier, sous le commentaire qui la
  réclame.
- `web/components/EnteteAgent.tsx` : `key={e.message}` suppose des messages d'étape uniques.
- La fixture e2e de la complétion MBA décrit un état qui ne peut pas exister en vrai (un total de deux sans
  les compétences ni l'activation). C'est ce genre d'approximation qui avait laissé passer la disparition de
  la ligne « moyen de paiement ».

## 🟠 Pré-câbler la route Azure OpenAI France, sans bouton ni promesse prématurée (2026-09-21)

**Décision de Julien :** Vercel AI Gateway reste le chemin ordinaire. Pour un contrat dont le RSSI exige une
inférence OpenAI en France, Messaging Me doit pouvoir appeler directement un déploiement Azure OpenAI régional
France. Le choix est posé manuellement par l'exploitation pour l'espace ; il n'y a pas de toggle dans
l'interface client. Source d'architecture et limites : `docs/ARCHITECTURE-CIBLE.md`, §2.1.

**Décisions de Julien du 2026-10-14 :** le lot se fait APRÈS la bascule Scaleway ; aucune ressource Azure n'existe
encore (pré-câblage et tests sur des faux, l'option reste « architecturée, non activée » jusqu'à l'essai réel) ;
l'authentification se fait par CLÉ D'API, chiffrée en base comme nos autres secrets et posée depuis `/ops`.

**Aujourd'hui ce n'est PAS vrai en production.** `GatewayChatClient`, le catalogue, les clés par espace et le
coût sont spécifiques à Vercel. La documentation RSSI doit dire « option architecturée, non activée » jusqu'à
la recette réelle.

Lot borné à livrer, sans refonte générale :

1. **ne pas créer une seconde boucle d'agent ni une interface en doublon** : la couture existe déjà dans
   `GatewayBrainDeps.completer` (`src/agent/brain.gateway.ts`) et dans les injections de `src/index.ts` et
   `src/worker.ts` ; rendre au besoin ses types neutres, sans changer son comportement ;
2. conserver `GatewayChatClient` et ses tests sans changement fonctionnel pour la route Vercel ;
3. ajouter un client Azure OpenAI qui satisfait le même contrat structurel et réutilise les briques existantes
   de transport, timeout, retries et erreurs au lieu de les recopier ;
4. résoudre la route d'un espace une seule fois derrière ce contrat, puis injecter le même résolveur dans le
   bac à sable (`agentTest`) et le worker de production ; **ne pas** basculer par effet de bord l'assistant de
   construction, le bot d'aide, la traduction, les embeddings, le reranking ou les analyses ;
5. conserver Vercel par défaut et rendre le choix modifiable seulement par l'exploitation ; réutiliser le
   chiffrement de secrets existant plutôt que créer un deuxième coffre applicatif ;
6. pour Azure, configurer endpoint, nom de déploiement, type de déploiement et authentification ; l'API v1
   attend le nom du déploiement dans `model`. Revalider le modèle disponible en France au moment de l'achat ;
7. calculer le coût Azure depuis les jetons avec un tarif de déploiement versionné, puisque
   `provider_metadata.gateway.cost` est propre à Vercel ; ne pas modifier le débit Vercel ;
8. interdire tout fallback automatique Azure -> Vercel pour un espace France ;
9. journaliser fournisseur, région et déploiement sans prompt ni secret ;
10. tester la parité bac à sable/production, les appels d'outils, la non-régression Vercel, les erreurs et
    l'absence de fallback ;
11. avant de déclarer l'option disponible, faire un smoke test sur une vraie ressource Azure **de type
    Standard/Régional ou provisionné régional en France** et archiver région, modèle, DPA et résultat. Un
    déploiement Global ou Data Zone UE créé dans `francecentral` ne prouve pas un traitement en France.

**Périmètre à ne pas inventer :** ce premier lot peut couvrir seulement les tours conversationnels. Assistant
de construction, embeddings, reranking, transcription, traduction et analyses restent à inventorier. On ne
répond « tous les traitements IA restent en France » que lorsqu'ils sont tous couverts et testés.

## 🟠 Cloudflare Pro : ce qui reste après sa mise en place (2026-10-26)

En place depuis le 2026-10-26 sur `api.` et `mm-hubspot.`, prouvé (journal technique du même jour ; configuration
et seuils : `docs/prive/2026-10-26-cloudflare-pro.md`). Reste :

1. **La semaine d'observation, jusqu'au 2026-11-02 (Julien)** : Security Events filtré sur les deux noms, relu chaque
   jour (rétention courte sur Pro), avec une capture ; un faux positif se traite par une exception sur la SEULE règle
   fautive. Vérifier au passage que les deux règles de débit y laissent bien leur trace.
2. **La sécurité du compte Cloudflare**, jamais relevée : MFA, comptes nominatifs, moindre privilège. Les **Audit
   Logs** retracent les changements de configuration, les Security Events ne sont pas un journal durable.
3. **La liste des webhooks signés vit chez Cloudflare, tenue à la main** : une route signée ajoutée au code doit y
   entrer (`documentation.md` § 7). Si elle dérive, un test qui compare l'inventaire du serveur construit à une copie
   versionnée de la liste la tiendrait.
4. Ne pas acheter Business/Enterprise, Bot Management ou un second WAF sans exigence ou incident précis.
5. **Le premier déploiement de Messaging Me avec le bastion fermé** : son mécanisme est celui du connecteur, prouvé le
   2026-10-26 (journal), mais son propre workflow n'a pas encore tourné liste fermée. Lire ses étapes « Ouvrir » et
   « Refermer le bastion » au prochain déploiement.

## 🟡 Deux écarts que la revue finale du déploiement a laissés porter (2026-09-23)

Rapport : `docs/prive/REVUE-FINALE-2026-09-23-deploiement.md`. Aucun des deux n'est un défaut du lot relu, et
c'est pour ça qu'ils sont ici plutôt que corrigés dans la foulée. Le troisième jaune de cette revue (le puits
de tarifs en queue de paramètres optionnels) a été CORRIGÉ le jour même, en `PuitsAccuses`.

- **`bilanContact` exclut les 72 h gratuites mais ne porte pas les gardes de livraison** des autres lectures de
  coût (`status = 'sent'`, livraison non `failed`, canal WhatsApp). L'écart est ANTÉRIEUR au lot 1 des pubs et
  DÉCLARÉ dans le code, pas caché. 🔴 **Le fermer change un chiffre que le client voit**, donc ça commence par
  une MESURE sur les vraies données (combien de contacts changent de total, et de combien), jamais par le
  correctif : un écran de coût qui bouge sans explication est pire qu'un écart documenté.
- **`limiteCouteuse` est un paramètre OPTIONNEL dans huit modules de routes** (`agent-knowledge`, `agent-mcp`,
  `campaigns`, `contacts`, `import`, `inbox`, `embeddedSignup`, servis par `gardeEtendue`). ⚠️ **Ce n'est PAS
  le cas de la garde d'authentification, fermé le 2026-09-15**, et la nuance décide de la priorité :
  `gardeEtendue` pose TOUJOURS son `preHandler`, donc un oubli coûte le plafond de débit par espace, jamais le
  contrôle d'accès. À trancher pour les huit ENSEMBLE ou pour aucun : rendre le paramètre requis sur un seul
  module laisserait croire que les sept autres sont gardés.

## 🟡 Un carrousel RCS dans un scénario (lot 3 de la spec du 2026-09-21)

La bibliothèque compose des carrousels et l'assistant de campagne les envoie ; le bloc « Message RCS » d'un
scénario les propose GRISÉS (« pas encore dans un scénario »). Cadré dans
`docs/superpowers/specs/2026-09-21-carrousel-rcs-design.md` § « Lot 3 », trois pièces :

- **le message ENTIER dans le bloc** : `rcsOutboundOf` (`src/workflow/executor.ts`) reconstruit aujourd'hui
  un texte ou une carte depuis trois champs (`text`, `imageUrl`, `suggestions`), qui ne portent pas de cartes ;
- **une sortie par bouton Réponse de chaque carte**, comme le carousel WhatsApp le fait déjà pour un modèle ;
- **`normaliserPostbacks` réécrit les boutons d'un carrousel en `card:<i>:btn:<j>`**, la forme que l'exécuteur
  route déjà pour le carousel WhatsApp. ⚠️ Il LAISSE les carrousels tels quels aujourd'hui, et leurs
  `postbackData` enregistrés (`carte<i>_btn<j>`, dérivés à la saisie) peuvent se RÉPÉTER d'une carte à l'autre
  après un retrait de carte : sans effet tant que rien ne route dessus, mais c'est bien la réécriture à
  l'envoi qui doit trancher, pas la valeur stockée.

Relevé à côté, et antérieur au carrousel : un envoi de CAMPAGNE RCS en carte ou en carrousel s'inscrit dans le
fil d'Inbox sous le libellé « Message RCS » (`rcsCampaignBody`, `src/campaign/engine.ts`, qui ne lit que le
texte d'un message texte), quand l'envoi depuis l'Inbox dit déjà son contenu (`apercuRcsSortant`). Brancher
`rcsCampaignBody` sur `parseStoredRcsOutbound` puis `apercuRcsSortant` alignerait les deux chemins.

Relevé par la revue finale du 2026-09-21 : `web/components/InboxRcsPanel.tsx` (vers les lignes 147 et 166)
affiche « il ne peut pas partir » pour un message RCS incomplet, mais le bouton d'envoi reste ACTIF.

## 🟡 Outils maison de l'agent de Meta : ce qu'ils laissent derrière eux (2026-09-21)

Chantier : spec `docs/superpowers/specs/2026-09-21-outils-maison-mba-design.md`, plan
`docs/superpowers/plans/2026-09-21-outils-maison-mba.md`.

- 🟡 **La suppression d'un agent tient ses connecteurs PARTAGÉS pendant toute sa cascade**, et cette cascade n'a
  pas d'index qui la serve : `agent_tool_calls` n'en a aucun qui commence par `session_id` ni sur `tool_id`,
  `agent_credit_mouvements.session_id` non plus (0086, 0087). Pendant ce temps, les appels d'autres agents et du
  relais de l'agent de Meta sur ces connecteurs ATTENDENT. ⚠️ Côté Meta, attendre n'est pas anodin : l'appel du
  relais a son propre délai, donc une cascade longue fait ÉCHOUER l'outil dans une conversation client. Sans effet
  aujourd'hui, mesuré en base le 2026-09-22 : un seul agent (en brouillon), zéro session, cinq appels journalisés,
  tous sans session. Le temps n'est pas borné pour autant, et le verrou ne peut pas être raccourci (le prendre après
  la cascade était l'interblocage n°3). **Déclencheur** : avant la mise en service du premier agent IA d'un client,
  ou dès qu'un `remove` mesuré dépasse une seconde. À faire alors : mesurer `PgAgentStore.remove` sur un agent
  chargé, puis un index `agent_tool_calls (session_id)` (migration hors transaction, et une écriture de plus sur
  le chemin chaud du journal, à peser).
- 🟡 **Un nom d'outil déjà pris ne se signale qu'à l'enregistrement** (plan, écart 5) : la route rend 409 et le
  formulaire reste ouvert, mais la spec § 9.4 le voulait à la saisie. Un contrôle exact demande de lire TOUS les
  outils de l'espace sans agent (connecteurs des agents IA compris, `agent_tools_nom_espace_uidx`), pas la seule
  liste de l'onglet : sinon il promettrait un nom libre qui ne l'est pas. Et depuis 0211
  (`atc_nom_par_consommateur_uidx`), les autres outils de chaque consommateur concerné : les actions et les appels
  de l'agent à une création, CHAQUE consommateur de l'outil à un renommage.
- 🟡 **L'assistant de construction ne voit plus un outil dont l'agent porte déjà le nom, et ne peut pas dire
  pourquoi** (relecture du lot 2 de 0211, 2026-10-06). `catalogueBranchable` écarte une offre `nomPris` : si c'est le
  seul outil, l'assistant lit une bibliothèque vide. C'est le choix déjà fait pour un outil inappelable ; pour le
  corriger, garder l'outil dans la liste avec l'état « nom déjà pris, à renommer » et le refuser dans `brancheables`.
- 🟡 **Dans la bibliothèque entière, `nomPris: false` veut dire « non calculé »** (publié par
  `GET /tenants/:id/agent-tools`), et ne se distingue pas d'un nom libre. Un type d'offre réservé à `offrablesPour`
  l'en retirerait.
- 🟡 **L'application d'une proposition de l'assistant branche HORS du `try` qui dit « La fiche est enregistrée »**
  (`web/lib/api-agent-setup.ts`, préexistant) : un refus tardif (une course, une source éteinte entre la proposition
  et le clic) remonte sans cette phrase. Le cas symétrique de 0211 n'est pas écarté en amont non plus : une ACTION
  proposée (`mba_*`) dont un connecteur de l'agent porte déjà le nom, que ce `try` rattrape lisiblement.
- 🟡 **DÉCISION ATTENDUE (Julien) : un outil MCP disparu de son serveur ne se supprime plus qu'avec toute sa
  source.** Le retrait de `DELETE /agent-tools/:outilId` (lot 2, avec l'ancienne bibliothèque) a emporté le seul
  geste qui l'effaçait seul ; un outil MCP disparu est marqué (`mcp_indisponible_le`), jamais supprimé, et la
  règle des orphelins l'épargne exprès. Deux voies : l'effacer au dernier détachement quand il est marqué
  disparu, ou rendre un bouton dans Tools > Connecteurs MCP. Sans enjeu tant qu'aucun serveur MCP n'est branché
  en production.
- 🟡 **L'outil `envoyer_bloc` des AGENTS IA accepte n'importe quel bloc quand sa liste est vide**, alors que
  l'écran annonce « aucun » (`src/workflow/executor.ts`, `envoyerBlocDepuisAgent` ; la liste vit dans
  `agent_tools.params`). Relevé en cadrant les outils de l'agent de Meta (spec § 12).
- 🟡 **Et il ne vérifie pas la fenêtre de 24 h avant d'envoyer** (même fonction) : Meta refuse alors en 131047,
  après coup. Le relais de l'agent de Meta, lui, la vérifie avant de prendre le fil (lot 3).

## 🟡 La lecture sans contact du relais : ce que sa relecture laisse (2026-10-07, `75c896ae`)

- **La garde `nature` est creuse pour l'agent de Meta** : `ajouterConnecteurPourMba` force `nature: 'integre'`
  (`src/agent/catalog.pg.ts`) et le patch de l'agent de Meta ne la porte pas, donc `litSansLeContact` s'y réduit à
  « un GET sans variable du contact ». Un webhook appelé en GET et exposé à l'agent de Meta part à chaque essai
  `agent_test`, et pour un client non identifié. Même effet qu'avec un client identifié, d'où le jaune.
- **`fiche wa_id` rend `''` au lieu de `null` sans contact** (`resoudreVariable`, `src/agent/variables.ts`) : seul
  `litSansLeContact` empêche ce `''` de partir, inatteignable aujourd'hui. Correction : `ctx.waId === '' ? null : ctx.waId`.
- **`duContact` échoue ouvert** (`src/agent/resolvers/simulation.ts`) : une liste NÉGATIVE (`fiche`, `champ`,
  `systeme:derniere_saisie`) devenue décision de production ; la prochaine origine qui lit le contact passerait
  sans contact. Correction : un `switch` exhaustif avec `never`, ou une liste blanche (`modele`, `fixe`,
  `systeme:maintenant`).
- **Trou de test au relais** (`tests/http-mba-relais.test.ts`) : `fiche wa_id` et `derniere_saisie` ne sont couverts
  qu'au bac à sable, et aucun test ne traverse le vrai `creerAppelConnecteur` avec `waId: ''` et `contact: null`
  (piste : `tests/agent-resolveur-http-entier.test.ts`).

## 🟡 Relais du MBA : ce qu'il laisse derrière lui (2026-09-21)

- **Les appels de publication à Meta n'ont pas de délai propre** (`MbaClient.appel`, `src/mba/client.ts`) :
  une Meta muette tient le verrou de publication d'un espace jusqu'au délai par défaut de Node (300 s par
  appel), et l'écran répond « une publication est déjà en cours » pendant ce temps. Et le bail du verrou (en base
  depuis le 2026-09-28, `BAIL_PUBLICATION_MS`) est de dix minutes : au-delà de deux appels muets, il échoit et une
  seconde publication peut partir. Poser un `AbortSignal.timeout` sur les appels de publication, sans toucher à
  `agent_test` (lent par nature), permettrait de raccourcir ce bail.
- **Le plafond du relais est celui d'une clé d'API : 60 appels par minute** (`API_KEY_RATE_LIMIT_MAX`), pour
  TOUS les appels d'outils de l'agent de Meta d'un espace. Au-delà, Meta reçoit un 429, pas un
  `succes: false`. Suffisant aujourd'hui ; à dimensionner avec le premier client à fort trafic.
- **Les refus du relais ne laissent aucune ligne de journal** (outil non proposé, numéro absent, contact
  introuvable, valeur invalide). Une fois `journaliserForme` retiré, une macro jamais remplie serait invisible
  côté produit : journaliser ces refus (appelant `mba`, statut `refuse`) avant de retirer la mesure.

- **La colonne `agent_tool_sources.secret_publie_le` est morte** : le secret d'un client ne part plus chez Meta, et le
  code ne la lit ni ne l'écrit plus depuis le 2026-12-25. Une migration la retire, APRÈS le déploiement de ce code-là.
- **La contrainte de nom « comme Meta » sur les sources n'a plus de raison d'être** (`NOM_CONNECTEUR_META_RE`,
  `nomPubliableChezMeta`) : seul `EngageMe` part désormais chez Meta. Vérifier si un écran l'impose encore
  au nom d'un connecteur API, et la retirer.
- **`listConnectorTools` caste la réponse de Meta** (`r as T[]`, `src/mba/client.ts`) au lieu de la valider :
  le plan la compare, un `safeParse` la rendrait sûre.
- **Relayer les outils MCP** : même route, résolveur MCP à la place de `creerAppelConnecteur` (hors du
  chantier du 2026-09-21, arbitrage de Julien).

## 🟡 La facturation qui lira `agent_tool_calls` devra exclure `source = 'signaux'` (lot 6 de l'API publique, 2026-09-24)

`agent_tool_calls` est AUSSI le grand livre de facturation (commentaire de la migration 0086 : « c est la meme
table, volontairement »). Depuis le lot 6, la remontée des signaux vers l'outil d'un client y écrit ses poussées
RATÉES (`source = 'signaux'`, une ligne par tranche refusée ou par succès partiel ; 401 et 403 suspendent la
remontée au lieu d'écrire une ligne par signal). Ce ne sont PAS des appels d'outil facturables.

- **Le geste** : le jour où une requête de facturation lit cette table, elle exclut `source = 'signaux'`, et un
  test le garde (une ligne `signaux` écrite, relue, et absente du compte facturé).
- ⚠️ **Piège ARMÉ, pas une fuite ouverte** : aucune facturation ne lit la table aujourd'hui, son seul lecteur est
  le journal des erreurs (`PgErreursLivraisonStore.listerEchecsSysteme`).
- ⚠️ **Et la table n'est jamais purgée** : si un espace branché accumule des refus (un identifiant de profil
  refusé par l'outil, fiche après fiche), les lignes s'additionnent. À surveiller à la première mise en
  production d'un client branché, pas à anticiper.

## 🟡 API publique : ce qui manque encore (mémo d'architecture du 2026-09-19, décision du 2026-09-21)

Les trois premiers points viennent du mémo, dont le reste est fusionné dans `docs/ARCHITECTURE-CIBLE.md` : ils
n'y ont pas leur place (ils ne dépendent pas de la bascule) et n'étaient consignés nulle part. Le quatrième
vient d'une décision de Julien.

- ✅ **Les quotas quotidiens par espace sont posés** (2026-10-05, `src/api/quotas.ts`, `ARCHITECTURE-CIBLE.md` § 13.1) :
  2 000 envois et 20 000 fiches par jour. Ce qui reste, de la relecture du lot :
  - **Le 429 de quota de bout en bout sur `/v1/sends` et `/v1/messages/*`** : la famille de chaque opération est testée,
    pas l'opération que chaque route déclare (seul `/v1/contacts` l'est, par le vrai câblage).
- **L'usage de `/v1` ne vit que deux heures** (`/ops/usage`, en base depuis le lot B du 2026-09-28 :
  `compteurs_debit`, une écriture par appel ACCEPTÉ, bornée par le plafond de l'espace), et rien n'alerte sur une
  série de `429`, l'épuisement du préfiltre ou la saturation des opérations lourdes. À faire : des agrégats par
  minute gardés plusieurs jours (allonger `minutesGardees` suffit désormais, au prix de la taille de la table), et
  une alerte throttlée. ⚠️ **Jamais une ligne SQL par requête hostile** (le préfiltre et les budgets de codes
  inconnus restent en mémoire pour ça), et jamais la clé ni son empreinte dans un journal.
- **Un geste de publication plus long que le bail** (relecture du lot A, jaune 2, traité en partie le
  2026-09-28) : le bail de dix minutes est désormais PROLONGÉ avant chaque geste, et une publication qui l'a perdu
  s'arrête. Reste ouvert : un SEUL geste qui durerait plus de dix minutes (plusieurs appels à Meta de 300 s dans le
  même geste) laisserait échoir le bail pendant qu'il tourne. Si cela arrive un jour, un bail entretenu par une
  minuterie pendant la publication fermerait le cas ; aujourd'hui aucun geste n'en approche.
- **Aucun moyen de lire QUEL commit tourne** en production. Un identifiant de build dans `/ops/overview`
  (pas dans une réponse publique). C'est aussi un test d'acceptation de la bascule (`ARCHITECTURE-CIBLE.md`
  § 11).
- **L'opération lourde est UNE pour tout le process, tous clients confondus** (`API_MAX_LOURDES_SIMULTANEES`,
  gardée ainsi par décision de Julien du 2026-09-21). Pendant le lot d'un espace, l'opération lourde d'un AUTRE
  reçoit un 429. Sans conséquence avec un seul intégrateur ; le jour où deux se croisent, il faudra une file
  d'attente courte ou un partage équitable, sans jamais relever le plafond au-delà de la moitié du pool.

## 🟡 API publique, lot 1 : quatre restes que la relecture a laissés hors du lot (2026-09-24)

Relevés par la relecture du lot 1 (identité et fiches), hors de ses fichiers. Aucun ne touche un client
aujourd'hui ; chacun rend faux, à moitié, ce que le lot affirme.

- **`/mcp` rend encore deux refus 401 sans `code`** (`src/http/mcp.ts`, les deux `if (!tenantId)` de `POST` et
  `GET /mcp`). Inatteignables tant que la garde de clé est montée devant, mais la même situation passée par
  `compterOuRefuser` rend `unauthorized`, et `src/auth/rate-limit.ts` affirme que `/mcp` porte le code. À
  aligner par `refuser(reply, 401, 'unauthorized', …)` (`src/api/erreurs.ts`), au plus tard au lot 4, qui
  documente les erreurs.
- **Le parseur JSON est GLOBAL et avale tout corps illisible en `{}`** (`src/webhooks/receiver.ts`, posé pour
  le webhook Meta). Un `POST /v1/contacts` au corps `{bad` passe donc la validation : il rend `invalid_recipient`
  au lieu de `invalid_body`, et il est compté dans l'usage ; un `PATCH` illisible devient « rien à modifier ».
  Correction : ne rendre `{}` que pour `/webhooks/meta`, ailleurs `done(err)` avec un statut 400 (un corps VIDE
  restant `{}`). La moitié `setErrorHandler` est faite depuis le lot 17 (A) : sous `/v1`, toute erreur de Fastify sous
  500 rend `invalid_body`, donc le 400 du parseur y portera son code sans rien ajouter. ⚠️ Laissé hors du lot 17 :
  le parseur sert TOUTES les réceptions (Meta, Stripe, les autres webhooks entrants), et y passer d'un `{}` à un 400
  se relit route par route. Un test de route le fixe : `payload: '{bad'` rend 400 `invalid_body` sans que le service
  soit appelé.
  ⚠️ **La documentation de l'API décrit ce comportement tel qu'il est** (page « Authentification, limites et
  erreurs », `web/app/developers/api/reference/page.tsx`, section « Erreurs », avec le 415 sans `code` d'un corps
  qui n'est pas du JSON, mesuré le 2026-09-25) : la corriger dans le même commit que le parseur, sinon elle
  mentira dans l'autre sens.
- **Deux refus de Fastify échappent au `code` de `/v1`** (relecture du lot 17, A). `FST_ERR_BAD_URL` (400, adresse
  mal encodée) et `FST_ERR_MAX_PARAM_LENGTH` (414) sont rendus par Fastify avant `setErrorHandler`, avec leur propre
  `code`, que le SDK type comme un `ErrorCode`. Le second est atteignable : `GET /v1/templates/{name}` accepte un nom de
  600 caractères (`src/http/v1-templates.ts`) quand le routeur coupe à 500 (`maxParamLength`, `src/server.ts`). Parade :
  l'option `frameworkErrors` de Fastify (sous `/v1`, `invalid_body` au même statut ; ailleurs, le corps actuel), et
  ramener la borne du nom à 500.
- **Le cache de joignabilité RCS porte un même numéro sous DEUX formes** (`+33…` écrit par les campagnes et
  par les rapports de livraison, `traiterRapportRcs` ; chiffres seuls par les scénarios et la réponse RCS de
  l'Inbox). DEUX lecteurs lisent les deux formes, la plus récente gagnant (`joignabiliteRcsToutesFormes`,
  `src/rcs/reachability.ts`) : la fiche de l'API (`GET /v1/contacts`) et, depuis `d7791116`, l'envoi RCS libre
  d'une machine (`envoyerRcsLibre`, donc `POST /v1/messages/rcs`). ⚠️ **Le lot 3 s'est clos SANS l'écriture
  unique qu'il prévoyait** : elle reste à faire (une forme unique à l'écriture, sans casser les entrées déjà
  écrites sous l'autre). D'ici là, tout nouveau lecteur du cache passe par `joignabiliteRcsToutesFormes`.

## 🟡 API publique, lot 4 : un refus de Meta sort SANS `code` (décision de spec, réservée à Julien, 2026-09-25)

Relevé par la relecture du lot 4. Le plan affirmait « 5xx sans corps » ; le code dit autre chose, et la
documentation de l'API dit désormais la vérité (page « Authentification, limites et erreurs », section « Erreurs »,
`web/app/developers/api/reference/page.tsx`), figée par `tests/v1-catalogues.test.ts`.

- **Ce qui se passe** : le gestionnaire global (`setErrorHandler`, `src/server.ts`) rend une `MetaApiError` en
  422 `{ error: "Meta: …" }` SANS `code`, et toute autre exception (panne réseau vers Meta comprise) en 500
  opaque, qu'un proxy peut remplacer par sa page. Deux routes publiques y passent aujourd'hui :
  `GET /v1/templates` (la liste du WABA) et `POST /v1/messages/whatsapp` (l'envoi du texte).
- **La décision** : un code dédié (un pour la panne, un pour le refus, ou un seul), sous un statut qu'aucun
  proxy ne réécrit, élargirait le § 9 de la spec et `CodeApi` (`src/api/erreurs.ts`),
  donc la table de la page, que `tests/api-exemples.test.ts` tient égale à `CodeApi`. Rien n'est fait tant que
  Julien n'a pas tranché ; le jour venu, les deux cas « panne de Meta » de `tests/v1-catalogues.test.ts`
  tombent, et la page avec eux.
- **Même lot, à savoir** : le catalogue des templates écarte un bouton de lien à variable qui n'est pas un lien
  tracé à jeton, en reconnaissant la FORME de nos liens (`estLienTraceAvecJeton`, `src/links/rewrite.ts`),
  quand l'envoi lit `tracked_links`. Les deux ne divergent que pour une adresse étrangère qui imiterait
  exactement `/r/<code de 12 caractères>/{{1}}`. La parité stricte demanderait une lecture de `tracked_links`
  câblée dans `src/index.ts`, hors du périmètre du lot.

## 🟡 `inbox-envoi-scenario.spec.ts` est INSTABLE, mesuré le 2026-09-19

Les cas `:112` (« fenêtre FERMÉE -> seuls ceux qui ouvrent par un template ») et `:169` (« un refus du serveur
s'affiche avec sa raison ») sortent « flaky » (passés à la reprise) dans **4 runs de la CI de la console sur
12** entre le 2026-09-18 matin et le 2026-09-19. Deux de ces runs sont ANTÉRIEURS au chantier Inbox du 19 : il
n'en est donc pas la cause. `securite-navigation.spec.ts` (« brancher un connecteur sur le consentement ») et
`agents-connaissance` apparaissent aussi, plus rarement. À instrumenter avant d'en chercher la cause ; ne pas
affaiblir le test pour le faire taire.

Mesuré le 2026-09-21 en local, sur un build de production et deux suites complètes à quatre workers : `:112`
tombe une fois sur deux suites, et `performance-intentions.spec.ts:104` (« une intention BRICOLEE dans
l'adresse ne pose aucun filtre ») aussi, une fois. Les deux passent **8 sur 8** relancés seuls
(`--repeat-each 4`). Même signature que ci-dessus : une contention, pas une régression.

## 🟡 Une fiche d'aide ne dit rien du rôle MANAGER

La fiche `repondre-dans-l-inbox` a été relue le 2026-09-19 (Traité, pièces jointes, « Je m'en occupe »), mais
aucune fiche ne dit ce qu'un manager peut faire dans Paramètres : la carte du bot le mène à l'écran
(`acces: encadrement`), sans texte qui explique qu'il n'y trouvera qu'un réglage.

## 🟡 `queue-group-concurrency` est INSTABLE, mesure le 2026-09-18

`tests/integration/queue-group-concurrency.integration.test.ts` a echoue sur le commit `f8c32b8b`
(`AssertionError: expected false to be true`, 15 652 ms), puis le REJEU DU MEME COMMIT est passe. Meme
code, deux verdicts : c est la definition d une instabilite, pas un defaut du commit, qui ne touchait que
des `.md`, la migration 0154 et deux tests de prix.

⚠️ **NI AFFAIBLI NI RETIRE, ET LA MESURE RESTE A FAIRE.** La regle du depot est de QUANTIFIER une
instabilite sur la reference avant de s en attribuer la cause, jamais de l affaiblir pour la faire taire.
Ce qui est mesure aujourd hui : 1 echec sur 2 executions du meme commit, et 8 runs verts sur les commits
precedents. C est assez pour dire « instable », pas assez pour dire « une fois sur combien ».

Le test dort 250 ms dans son gestionnaire et court contre un vrai pg-boss, avec un plafond de 25 s : il
depend de l ordonnancement d un Postgres ephemere de CI. Piste a instruire : ce qu il affirme (« borne la
concurrence par tenant sans affamer les autres ») se verifie peut-etre sur les COMPTEURS d appels plutot
que sur une fenetre de temps, ce que le test unitaire voisin (`tests/queue-group-concurrency.test.ts`) fait
deja avec un faux.

## 🟡 Ce que les six revues du Performance Lab ont laisse porter (2026-09-18)

Aucun ne bloque le deploiement, la sixieme revue l a tranche explicitement. Ils sont ranges dans l ordre ou
elle recommande de les prendre.

- **La phrase additive de la carte « Facture par Meta » n est couverte par AUCUN test**, ni unitaire ni
  e2e : la version fautive, celle qui BRANCHAIT entre les deux phrases au lieu de les cumuler, passerait la
  suite a l identique. `web/e2e/quantitatif-sous-onglets.spec.ts` simule deja `/stats/templates` : y poser
  `margeTemplate: 150` et affirmer la presence des DEUX phrases coute trois lignes. Plus un cas unitaire
  `fmtPourcent(120.5, 'fr') === '120,5 %'`.
- **`fmtPourcent` met une espace avant le `%` dans les DEUX langues**, alors que `fmtPct`, deux fonctions
  plus haut dans le meme fichier, documente et applique la convention inverse (« 42 % » en francais,
  « 42% » en anglais). L anglais rendra donc « your 150 % margin » a cote de « 42% » sur la meme page. Elle
  teste aussi `locale === 'fr'` avec `en-US` la ou le reste du fichier teste `locale === 'en'` avec `en-GB`.
- **Le cas « la marge est celle de l espace du JETON » ne discrimine pas** : `scopeTenant` rend `null` des
  que les deux different, donc les deux valeurs sont toujours la meme chaine quand la route continue. Ce
  qu il prouve reellement, et c est reel, c est qu un espace refuse ne declenche AUCUNE lecture. Le
  renommer, ou monter un jeton dont le tenant differe.
- **`tests/prix-grille.test.ts` passe la marge en CHAINE mais n assert jamais dessus** : le cas annonce
  couvrir « sa forme reelle » et ne le prouve pas. Une ligne, `expect(g.margeTemplate).toBe(120.5)`.
- **`/stats/templates` lit `tenant_settings` DEUX fois par appel**, une fois dans `getPricing` et une fois
  pour la marge. Le cout est nul (cle primaire, une ligne par espace), mais les deux lectures peuvent
  encadrer un `PATCH` de la grille et afficher une marge qui n est pas celle qui a servi au prix. Deriver
  la marge de la meme lecture que `getPricing` ferme les deux.
- ✅ **LA DEVISE EST TRANCHEE : TOUT EST EN EUROS** (Julien, 2026-09-23). La question se posait parce que la
  grille RCS est saisie en centimes d euro pendant que les tarifs de Meta arrivent dans la devise de
  facturation du WABA, et que les deux s additionnent. Reponse : tous les WABA sont en euros, on n ajoute
  aucune garde, aucune conversion, aucune colonne de devise. ⚠️ Ce qui rendrait la question VIVANTE, et donc
  ce qu il faut surveiller : un premier client dont le WABA facture dans une autre devise. Ce jour-la,
  l addition ne serait dans AUCUNE devise, et l ecran l etiquetterait avec celle de Meta.
- 🟡 **`flagUnreachable` N EST NEUTRALISE QU AU NIVEAU DE L INSTANCE, PAS DE L ESPACE** (releve au lot 9, le
  2026-09-23, laisse dehors par decision de Julien). Le balayage de relance ecrit « injoignable » dans
  HubSpot au second echec 131026. Quand `HUBSPOT_SERVICE_URL` est absente, il devient un no-op qui REUSSIT,
  ce qui est juste. Mais sur une instance qui A le connecteur, un espace SANS portail lie appelle quand meme
  mm-hubspot. Ce qu il faut verifier avant de decider : l appel echoue-t-il ? Si oui, `markUnreachableDone`
  n est jamais atteint et le destinataire est reliste a CHAQUE tour de balayage, pour toujours. ⚠️ Ce n est
  pas un correctif d affichage : il toucherait un chemin que la production emprunte, et lire le portail par
  contact injoignable coute une requete de plus (ou un cache, donc une invalidation).
- 🟡 **L ACTION « METTRE A JOUR UN CHAMP HUBSPOT » RESTE A FAIRE, ET ELLE COMMENCE DANS `mm-hubspot`** (lot 9,
  seconde moitie). Elle demande une route generique d ecriture de propriete dans le depot voisin, seul
  detenteur du jeton HubSpot, PUIS le branchement du bloc action ici. Rien n a ete ecrit ni verifie dans ce
  depot-la.
- 🟡 **« VOS PRIX » VIT DANS LA SECTION « CONTACTS & CRM » DE `features.md`, ET IL N Y A AUCUNE RAISON**
  (constate le 2026-09-23). Decouvert par la garde de derive des fiches d aide : modifier l entree des prix
  a peri la fiche « importer-mes-contacts », qui ne parle pas de prix du tout. Elle a ete RELUE, elle reste
  exacte, seule son empreinte a bouge. Le cout est reel et se repaiera a chaque touche : une fiche client a
  relire pour un changement qui ne la concerne pas. A deplacer dans une section de facturation quand on
  reorganisera `features.md`, pas au milieu d un lot (ca deplacerait d autres empreintes).
- 🟡 **LES SIX COLONNES DE PRIX DE `tenant_settings` SONT MORTES ET ATTENDENT LEUR `drop`** (lot 8,
  2026-09-23). La grille est passee dans `grille_prix` (migration 0168) et plus aucun code NEUF ne lit
  `tenant_settings.prix_*`. On ne les supprime PAS dans le meme lot, et c est deliberé : un `drop column`
  casse l ancien code, donc il se passe APRES le deploiement, quand le code deploye ne les lit plus (regle
  corrigee au lot 0128). Marche a suivre, dans cet ordre : deployer le lot 8, VERIFIER dans le conteneur
  qu aucune ecriture ni lecture ne subsiste (`grep` dans `mba-api` et `mba-worker`, comme pour 0128), puis
  ecrire la migration du `drop`. ⚠️ Tant qu elles sont la, elles portent les anciennes valeurs par espace :
  un lecteur qui les trouverait pourrait croire a une grille par client.
- 🟡 **Quantitatif > Performance relit TOUT le journal de l espace depuis 0194 a chaque ouverture** (relecture du
  2026-09-29) : `conversation_evenements` n a d index que par conversation ; un index `(tenant_id, at)` demande une migration.
- 🟡 **Une course rare sur `passee_par_mba`** (relecture du 2026-09-29) : traite APRES une reponse deja enregistree de
  l equipe, il ouvre une demande que cette reponse precede, donc ne compte pas ; a mesurer avant de corriger.

## 🟡 Quatre ecarts mineurs releves par les revues finales (2026-09-17 et 18)

- **Le cout par engagement divise un numerateur BORNE par un denominateur qui ne l est pas.** Depuis que
  les messages de service sont imputes, le numerateur est entierement borne par la periode affichee
  (templates ET services) ; `engagementsParCampagne`, lui, compte les engages de toute la vie de la
  campagne. Pour une campagne dont les envois debordent de la fenetre, le cout par engage sort donc TROP
  BAS. Le critere du cadrage (la meme fenetre de SEPT JOURS des deux cotes) reste tenu, d ou le jaune :
  ce qui manque est la borne de PERIODE, pas la fenetre d attribution. La corriger veut dire passer `range`
  a `engagementsParCampagne` et borner son CTE, exactement comme `servicesParCampagne`.
- **ET `coutParClic` a le MEME defaut, en pire.** `clicsParCampagne` n a ni borne de periode ni meme fenetre
  d attribution de sept jours : elle compte depuis le premier envoi, sans borne haute. On divise donc un
  cout borne par la periode par des clics de toute la vie de la campagne. C est le corollaire (c) du
  `CLAUDE.md` : corriger un compte a un endroit et le laisser a un autre, c est le laisser faux. Les deux se
  corrigent ensemble, avec la meme fenetre partagee (`FENETRE_IMPUTATION`).

- **La traduction tombe sur le credit du client mais n est chiffree NULLE PART.** `src/traduction/`
  `traduire.pg.ts` n ecrit ni debit ni compteur, et `consommationIa` ne lit que `agent_sessions`. Le
  libelle de la carte a ete corrige (il promettait la traduction), mais la mesure reste a faire : il
  faudrait un debit par traduction, sur le modele de ce que `agent_sessions` porte deja.
- **Les badges « qui a repondu » lisent `conversation_messages.origin` BRUT**, alors que
  `ORIGINE_EFFECTIVE_SQL` existe pour que l agregat et le detail classent un message de la meme facon. Un
  sortant anterieur au 2026-09-01 avec `sender_user_id` renseigne compte « humain » dans la Synthese et ne
  produit AUCUN badge sur l ecran d analyse. Le choix est documente et se resorbe tout seul a 90 jours de
  retention, mais d ici la les deux ecrans peuvent se contredire sur la meme conversation.
- **La fenetre de bascule RCS est ouverte vers l AVANT seulement** : les reactions sont lues jusqu a
  `end_ts + 7 j`, jamais avant `start_ts`. Un echange dont la reaction tombe AVANT le debut de la periode
  voit ses envois factures en « simple » alors que la regle dit que tout l echange bascule. Le sens de
  l erreur est favorable au client, d ou le jaune.

## 🟡 La rafale de `webhook-status` à « dès 3 » est en production et NE SERT PRESQUE PAS (2026-09-16)

`48ddf92` (15/09, déployé vers 18 h) a posé `SEUILS_RAFALE['webhook-status'] = 2` pour que les PAQUETS
d'accusés (3 à 12) partent ensemble. **Mesuré le 16/09 dans `pgboss.job`** : 11 accusés en 3 paquets, pris un
par un à **30,000 s d'écart**, comme avant ; la rafale ne s'est engagée qu'UNE fois, pour le dernier accusé
d'un paquet, 85 s après son arrivée. La baisse de la médiane (97-105 s -> 47-70 s) vient de paquets plus
petits, pas du réglage.

🔴 **LA CAUSE EST DANS pg-boss 12.25.1, lue dans `dist/manager.js` et `dist/boss.js`** : la rafale consulte
`readyCount`, un chiffre RECOMPTÉ par la maintenance toutes les `monitorIntervalSeconds` (60 s) puis RELU par
le worker toutes les `queueCacheIntervalSeconds` (60 s). Jusqu'à deux minutes de retard, plus que la durée
d'un paquet (un accusé toutes les 30 s). L'avalanche d'une campagne n'est pas concernée : elle dure assez
pour que le compteur la voie. ⚠️ Les tests de `48ddf92` vérifiaient la VALEUR du seuil, pas son EFFET.

⚠️ **ARBITRÉ PAR JULIEN LE 2026-09-16 : NON PRIORITAIRE.** « L'essentiel est que ça marche sur les grosses
campagnes quand on aura de gros volumes. » C'est le cas : l'avalanche rafale (20 accusés en 1,2 s, mesuré le
2026-09-10). Le retard des petits paquets est accepté ; ne pas lancer l'une des deux voies sans qu'il le
redemande.

**Deux voies, si le sujet revient** (détail et chiffres : artifact « La plomberie de Messaging Me », § 7) :
- **par lots (recommandé)** : `batchSize` ~12 sur cette seule file, traitement SÉQUENTIEL dans l'ordre
  d'arrivée, un verdict par job via `perJobResults` (supporté par pg-boss 12.25). Zéro requête ajoutée, paquet
  traité en 30 s au plus. ⚠️ Touche l'invariant `batchSize: 1` de `PgBossQueue.work` (`src/queue/pgboss.ts`),
  et un worker tué en plein lot laisse jusqu'à 12 jobs attendre leur expiration. Chemin des accusés : revue
  humaine sur le diff, essai réel = lire dans `pgboss.job` des accusés d'un même paquet pris à quelques ms.
- **regarder plus souvent** : `QUEUE_POLLING_SECONDS['webhook-status']` de 30 à 5. Un nombre, mais
  +14 400 requêtes/jour à vide.

⚠️ Dans les deux cas, corriger le commentaire de `SEUILS_RAFALE` (`src/queue/names.ts`) et le paragraphe du
seuil par file dans `documentation.md` : ils laissent croire que le seuil règle les paquets.

## 🟠 Une conversation que l'agent de Meta n'a pas résolue en 24 h DISPARAÎT de « À traiter » (2026-09-15)

Trouvé en vérifiant le lot « l'agent répond après un silence » sur les vraies données, pas en le cherchant.
**Défaut PRÉEXISTANT**, aucun rapport avec ce lot, mais il le rencontre.

`CONTROL_MBA_TIMEOUT_MS` (24 h) reprend les fils tenus par l'agent de Meta et les repose en `app_workflow`.
Or `app_workflow` est **la seule valeur que le dossier « À traiter » exclut**. Donc une conversation où le
client a écrit en dernier, que l'agent n'a pas su résoudre, est une ligne de travail visible pendant 24 h,
puis **disparaît de l'écran** sans que rien ne se soit passé.

⚠️ **MESURÉ LE 2026-09-15** : onze conversations sont dans ce cas, dont `33685973811`, dont le client attend
une réponse depuis 15:28. Elle est aujourd'hui dans « À traiter » ; demain matin à 07:35 elle n'y sera plus.

🔴 **LA QUESTION À TRANCHER EST PRODUIT, PAS TECHNIQUE** : quand l'agent de Meta n'a pas conclu en 24 h,
qui doit reprendre ? Le repli sur `app_workflow` suppose qu'un scénario prendra la suite, ce qui est vrai
quand un scénario existe et faux sinon. `app_human` serait l'état honnête d'un fil que personne n'a résolu et
qui attend quelqu'un, et il garderait la conversation visible.

⚠️ Ne PAS régler ça en changeant `A_TRAITER` : ce dossier exclut `app_workflow` pour une bonne raison (une
conversation qu'un scénario mène n'est pas une ligne de travail). C'est la DESTINATION de la reprise qui est
discutable, pas le filtre.

## 🟠 Les audits d'architecture des 11 et 12 octobre : ce qui reste ouvert (2026-10-12)

Audits « improve-codebase-architecture » menés dans une session ChatGPT, rapports NON versionnés : ce qui compte est
recopié ici. Onze refactors internes en sont sortis, tous livrés et déployés (journal technique, 2026-10-10 à 12),
sans changement produit ni migration. ⚠️ Les audits ne sont PAS clos :

- **Ré-audit du 2026-10-11** : réduire l'interface de `construireSocle` (`src/socle.ts`). Piste SPÉCULATIVE, non
  faite ; ne pas l'ouvrir sans pouvoir dire quelle interface rétrécit, et pour quel appelant.
- **Audit du 2026-10-12** : la préparation d'une campagne (`be24529c`), la grammaire des chemins JSON de webhook
  (partagée entre console et serveur le 2026-10-13) et les clés de champs de l'import CSV (contrat et dérivation
  partagés le 2026-10-14) sont traitées. Les deux sujets restés à examiner sont faits par Codex : le cycle de vie des
  formulaires WhatsApp (PR #4) et les références des déclencheurs d'automation (`492db368`), journal du 2026-10-21.

## 🟠 Le rapport d'architecture du 2026-10-02 : huit pistes restantes sur neuf (2026-10-03)

Une revue de profondeur sur les zones les plus modifiées des deux semaines précédentes, rendue en HTML dans le
scratchpad de session, donc NON DURABLE (`architecture-review-20261002-2234.html`). Ce qui compte est recopié ici.
Base analysée : `origin/main` 9334e840. Les décisions déjà écrites n'y sont pas rediscutées (pas de découpage des
gros dépôts, gardes de consentement en flèches nommées, émission décidée par le chemin appelant).

**La piste 1 est faite et déployée** : la règle unique du catalogue d'outils (offrable, appelable, publiable),
`880b624d`, `b8760b6b`, `d101358e`, journal du 2026-10-02 et 03.

**Les pistes 3 et 5 sont faites et déployées le 2026-10-12** (série de refactors d'architecture, journal du
2026-10-12) : des pistes listées ci-dessous, seule la 7 reste ouverte, plus les jaunes des pistes 4 et 6.

**Les huit restantes**, de la plus forte à la plus spéculative :

3. ✅ **L'accès publicitaire d'un espace, lié une fois : FAIT le 2026-10-12** (`6da9ca80`, `c233bd62`). Le jeton
   n'est lu et déchiffré que par `src/pubs/connexion.ts` (construit dans le socle, pour l'API comme pour le worker),
   qui ne le rend jamais comme donnée (`appelerMeta`) et mémorise les vrais refus sur TOUS les parcours, création et
   publication comprises (la question `noterSiRefus` est donc tranchée). Les opérations du compte vivent dans
   `src/pubs/acces-publicitaire.ts`, plus dans `src/index.ts`.
4. ✅ **Un point d'entrée par type de lancement de scénario : FAIT le 2026-10-04** (`b6e674ac`, plan
   `docs/superpowers/plans/2026-10-04-lancements-de-scenario.md`). Les sept lancements passent par
   `src/workflow/lancements.ts` (type fermé, table `POLITIQUE_DE_LANCEMENT`), l'exécuteur n'a plus que
   `demarrer(type, ...)`, comportement identique (décision de Julien), et `tests/workflow-lancements.test.ts`
   exécute la table à la place des lectures de texte. C'était aussi le candidat 6 de « approfondir la racine ».
   Reste, relevé par le lot et laissé tel quel :
   - 🟡 **Une automation qui démarre à un BLOC lève la garde de fenêtre sans la vérifier** (politique
     `bloc_ou_preuve`, héritée de l'ancien `startFromNode`), même pour un déclencheur qui n'est pas un message
     (étiquette, date, risque) ; `src/http/automations.ts` ne valide rien à l'enregistrement. Si ce bloc est un
     message de session et que la fenêtre est fermée, Meta refuse (131047) : rien n'est livré, et seul le journal
     du worker le dit. Piste : vérifier la fenêtre comme `/v1/sends` (`ouvertureApi`), ou refuser ce réglage à
     l'enregistrement pour un déclencheur qui n'est pas un message.
   - 🟡 **Un commentaire de la console cite encore `ignoreHumanControl`** (`web/app/inbox/page.tsx`, vers la ligne
     2374) : à corriger au prochain passage dans ce fichier (le toucher seul republie la console).
5. ✅ **La réception RCS en module : FAIT le 2026-10-12** (`c3fa7a73`). `src/rcs/message-entrant.ts`
   (`traiterMessageEntrantRcs`) porte l'ordre STOP, Inbox, fiche et automation, signal de réponse, scénario, et
   `tests/rcs-message-entrant.test.ts` l'exécute ; `src/index.ts` ne fait plus que le câbler.
6. ✅ **Un seul geste « poser une étiquette » : FAIT le 2026-10-04** (`93e321b5`, plan
   `docs/superpowers/plans/2026-10-04-poser-une-etiquette.md`). `src/crm/poser-etiquette.ts` remplace
   `src/agent/poser-tag.ts` ; l'agent, le bloc de scénario, le widget, l'outil MCP `tag_conversation` et la fiche
   contact y passent, la publication restant demandée par chaque porte. Changements voulus (décisions de Julien) :
   l'outil MCP coupe à 64 et déclare dans le référentiel, la fiche déclare. Restent, de la relecture :
   - 🟡 **La création d'un contact à la main avec des étiquettes** (`POST /tenants/:id/contacts`) ne déclare rien,
     alors que la fiche déclare désormais : une sixième porte unitaire, hors du plan, à trancher par Julien.
   - 🟡 **Une déclaration coûte deux requêtes en série** (`resolveTenantCode` puis l'`insert`, `PgTagStore.create`),
     étiquette par étiquette : 100 allers-retours pour une fiche envoyée avec 50 étiquettes (la console en envoie
     une à la fois). Piste : un seul `insert ... select unnest($2::text[]) on conflict do nothing`.
   - 🟡 **La borne de 64 se compte en unités UTF-16** (`normaliserEtiquette`) quand le schéma de l'outil MCP annonce
     `maxLength: 64` en points de code : une étiquette à émojis peut être coupée au milieu d'un émoji, et se redire
     « nouvelle » à chaque pose. Antérieur au lot pour les autres portes. Piste : couper sur les points de code.
   - 🟡 **Deux tests lisent un champ privé de l'exécuteur** (`Reflect.get(executor, 'deps')`) et recopient le même
     faux `buildWorkflowRuntime` (`tests/workflow-lancements.test.ts`, `tests/crm-poser-etiquette.test.ts`) : un
     utilitaire partagé dans `tests/` éviterait la copie.
   - 🟡 **`mergeFieldsByPhone` est câblé à la main quatre fois** (constat du rapport, hors de ce lot).
7. **Le cerveau de l'agent IA construit deux fois** (spéculatif). `src/index.ts` (bac à sable) et `src/worker.ts`
   (production) recopient la moitié commune de `creerCerveauGateway`, alignées par deux tests de texte ; l'écart du
   2026-09-16 (bac à sable sans résolveur) venait de là. Une fabrique « production / essai » dans `src/agent/`.

Écartée : les deux journaux du sortant de `PgInboxStore`, déjà décrits plus bas (« un échec du JOURNAL »).

## 🟠 Le rapport d'architecture du 2026-09-14 : huit candidats restants sur onze (2026-09-15)

Une revue de PROFONDEUR (« quel levier une interface donne-t-elle par unité de complexité à apprendre ? »),
rendue en HTML dans le scratchpad de session, donc NON DURABLE : `architecture-review-20260914-210220.html`.
Ce qui compte est recopié ici, parce qu'un fichier de session disparaît.

**Trois sont faits et déployés** (registre de montage, garde requise, consentement requis, plus le rejeu de
prise du fil extrait), racontés dans `docs/JOURNAL-TECHNIQUE.md`.

**Les huit restants**, du plus fort au plus spéculatif :

1. **`buildWorkflowRuntime` reste un câblage ET le domicile de onze comportements.** 906 lignes, deux
   appelants, zéro test ne l'importe, alors que 17 fichiers de tests montent l'exécuteur qu'il câble. Le rejeu
   de prise du fil en est sorti le 2026-09-15 et établit le patron, les quatre envois d'un bloc le 2026-10-03
   (`src/workflow/envois-bloc.ts`). Les trois suivants à sortir, dans cet ordre : le cache de corps de modèle
   (il décide CE QU'ON ENVOIE), `buildEvalContext` (il alimente les conditions d'un scénario), `sendEmail`. Les
   autres ne font que composer.
2. **Le point d'envoi unique**, rétrogradé après l'audit du coût des règles : il doit se placer SOUS les
   règles (là où `metaFactory.clientForTenant` réunit déjà les quatre chemins) et porter seulement le JOURNAL
   et la frontière d'import, pas les sept règles. Cf. les deux dettes voisines.
3. **~52 interfaces de store pour 4 seconds adaptateurs**, compensées par 146 `as unknown as` dans 58 fichiers
   de tests. Ne pas supprimer les 52 : cesser d'en créer, et en compléter cinq (les plus moqués).
4. **Le barrel `web/lib/api.ts`** : l'implémentation a été découpée en 9 modules (324 symboles) mais
   **92 fichiers importent encore le barrel**, donc l'interface vue par les appelants n'a pas bougé d'un
   symbole. À faire au fil des touches, écran par écran ; le barrel se vide seul.
5. **Le câblage MCP recopie 11 des 15 clés du bloc Inbox** dans `src/index.ts`, à 1600 lignes d'écart, dans le
   fichier le plus modifié du dépôt. Le module partagé (`repondreDansLaFenetre`) est bien fait ; c'est le
   CÂBLAGE qui est dupliqué. ⚠️ **Cette ligne a dit « l'asymétrie est VOULUE (`estDesabonne` branchée sur MCP,
   absente côté console) » et c'était FAUX** (corrigé le 2026-09-23) : la dépendance est branchée à TROIS
   endroits d'`index.ts`, et le type l'exige partout depuis le 2026-09-15. Ce qui exempte l'opérateur est la
   CONDITION posée dans `repondreDansLaFenetre`, pas une absence de câblage. L'affirmation venait d'un
   commentaire de huit lignes de ce même fichier, recopiée ici : c'est le motif exact que le dépôt nomme,
   une justification fausse se recopie.
6. **158 dépendances optionnelles sur 388 membres** dans les 49 contrats de routes, dont ~10 seulement sont
   réellement conditionnelles en production. Les autres le sont pour que 73 câblages de test puissent en
   omettre : le coût est payé en production, par tous les lecteurs. À découper par domaine.
7. **385 flèches passe-plat** dans les trois câblages (288 dans `index.ts`, 86 dans `worker.ts`, 11 dans
   `wiring.ts`). Une flèche à deux paramètres est assignable à un contrat qui en déclare trois. À tenter sur
   UN domaine avant de généraliser.
8. **`web/app/inbox/page.tsx`**, 2110 lignes, 72 `useState`/`useEffect`. ⚠️ EXPLICITEMENT REFUSÉ par les trois
   audits externes et par ce rapport : personne n'a su nommer quelle interface devient plus petite pour qui.
   Ne pas le rouvrir sans cette réponse.

## 🟠 Un échec du JOURNAL fait échouer une réponse DÉJÀ PARTIE, et les trois correctifs évidents sont faux (2026-09-15)

`src/inbox/repondre.ts:139` appelle `deps.recordOutbound(...)` **sans `try/catch`**, après que Meta a accepté
le message et rendu son `messageId`. Un échec d'écriture du journal remonte donc en erreur alors que le
message est parti. L'opérateur voit un échec, renvoie, et le client reçoit deux fois le même message.

⚠️ **CLASSÉ 🔴 LE MATIN MÊME, PUIS RÉTROGRADÉ APRÈS ANALYSE.** Les trois correctifs qui viennent à l'esprit
échouent chacun pour une raison différente, et c'est ce qui fait de ce point un LOT et pas un patch :

1. **Un `try/catch` nu ne corrige rien.** Le fil se rafraîchit depuis la base toutes les 4 secondes. Si le
   journal a échoué, le message n'y est pas : l'opérateur verrait « envoyé », puis son message s'effacerait
   sous ses yeux, et il le renverrait. Le doublon chez le client arrive quand même, on a seulement déplacé le
   symptôme et perdu la trace au passage.
2. **Rejouer l'écriture n'est pas sûr en l'état.** L'insert du journal sortant
   (`src/inbox/store.pg.ts:1317`) est un `insert ... values` **sans `on conflict`**, et l'index unique sur
   `meta_message_id` porte sur `webhook_events` (les ENTRANTS), pas sur `conversation_messages`. Un rejeu
   ferait apparaître le message deux fois dans le fil.
3. **L'échec bruyant actuel n'est pas absurde.** Les trois autres chemins sont best-effort, mais ce sont des
   chemins MACHINE, où personne ne peut réagir. Ici il y a un humain. Le vrai défaut n'est pas le `throw`,
   c'est que le message d'erreur **ne dit pas que le message est parti**.

**La forme juste, le jour où on le prend** : rendre l'insert sortant idempotent (index unique sur
`meta_message_id` + `on conflict do nothing`, migration sur une table chaude), rejouer une fois, et si ça
échoue encore rendre un résultat distinct (« parti, non enregistré ») que les DEUX appelants traduisent pour
leur public : « votre message est parti, ne le renvoyez pas » côté Inbox, et la même chose côté MCP pour que
l'agent ne réessaie pas.

⚠️ **Ce jour-là, en profiter** : `recordOutboundByWaId` (`src/inbox/store.pg.ts:603`) code `sender_user_id`
en dur à `null` et n'a pas `redaction_origine`, cf. la dette voisine sur le point d'envoi unique.

## 🟠 Trois lectures qu'un point d'envoi unique perdrait, à savoir avant de le construire (2026-09-15)

Relevé par l'audit du coût des règles d'envoi, à garder sous la main le jour du candidat 6 :

- `recordOutboundByWaId` (`src/inbox/store.pg.ts:603`) code `sender_user_id` **en dur à `null`** et n'a pas
  `redaction_origine` dans sa signature. Un envoi unifié sur cette fonction ferait disparaître **en silence**
  la pastille d'auteur et la rédaction d'origine (migration 0137) ;
- la fenêtre de 24 h, le `waId` et la langue détectée arrivent **ensemble** dans `getConversationContext`
  (`src/inbox/store.pg.ts:981-1006`). Un sas qui redemanderait l'un des trois doublerait une requête déjà
  payée ;
- `listPending` (`src/campaign/store.pg.ts:1615`) ramène déjà `contact_id`, `to_e164` et `resolved_params`
  pour tout le run. Un sas dont la signature serait `(tenantId, waId, texte)` devrait re-résoudre le contact :
  une requête unique deviendrait une par destinataire.

## 🟠 La route de traduction pose DEUX FOIS la même requête par appui (2026-09-15)

`src/http/inbox.ts:602` appelle `traductionDisponible`, puis `:607` appelle `traduireSortant`, dont
`src/traduction/traduire.ts:264` refait `await disponible(tenantId)`. Deux `select` identiques sur
`agent_gateway_keys` (`src/agent/cles-gateway.pg.ts:43`) par clic sur le bouton de traduction.

Sans gravité (geste humain, pas une boucle), mais c'est une requête pour rien sur le pool de l'API.

## 🟠 Le contrôle des symboles morts n'est branché NULLE PART (2026-09-15)

`tsconfig.prod.json` active `noUnusedLocals` sur `src` et existe depuis le 2026-09-14, mais aucun script npm
ni aucun job de CI ne l'exécute. C'est le constat A8 du contre-audit du 2026-09-14, toujours ouvert.

🔴 **Sa valeur vient d'être démontrée** : le 2026-09-15, il a attrapé un import mort (`creerWabaDeLEspace`
dans `wiring.ts`) que `npm run typecheck` laissait passer sans rien dire. Un import mort n'est pas cosmétique,
il fait croire à une dépendance qui n'existe pas.

**À faire** : un script `npm run morts` et une étape dans le job `unit` de `.github/workflows/ci.yml`.

## 🟠 Bascule Scaleway : tout est dans UN document (2026-09-15)

Les trois chantiers à finir avant de multiplier les processus (l API qui réserve une connexion, les balayages
à sérialiser, les plafonds de débit en mémoire), le sort du connecteur HubSpot, la question Redis et la
séquence du jour J vivent désormais dans **[docs/ARCHITECTURE-CIBLE.md](docs/ARCHITECTURE-CIBLE.md)**.

🔴 **Ne rien recopier ici.** Cette matière était éparpillée entre trois entrées de ce fichier, `CLAUDE.md` et
`documentation.md`, et elle commençait déjà à diverger. Le document est la source unique ; ceci est un
pointeur, et il doit le rester.

🔴 **Depuis le 2026-09-25, la vitrine affiche l'hébergement en France chez Scaleway comme FAIT**, alors que la
base est encore à Londres : c'est désormais une promesse publique. Le détail est en tête du document.

## 🔴 L'essai réel du lot « consentement » reste DÛ (2026-09-15)

Le consentement (`estDesabonne`) est une dépendance REQUISE depuis le 2026-09-15, livrée et déployée
(`150dc25`, plan `docs/superpowers/plans/2026-09-14-dependances-non-optionnelles.md`). Les quatre chemins
sont couverts par des tests de comportement. **L'essai en production, lui, n'a pas été fait**, et Julien a
tranché ce jour-là qu'on s'arrêtait après le déploiement.

Ce qu'il demanderait :

- **un contact de test, et son numéro est la décision** : l'espace de production ne contient que de vraies
  personnes (17 contacts) et **zéro `opted_out`**, mesuré en base. Il faut donc en créer un, et si une garde
  échouait, c'est ce numéro-là qui recevrait le message ;
- **un moyen de déclencher les quatre chemins** : un jeton de console pour le scénario et l'Inbox, une clé
  d'API pour MCP, ou les clics de Julien.

⚠️ **Ce qui A été vérifié en production, pour ne pas le refaire** : la garde déployée interroge réellement le
dépôt de contacts (`estDesabonneParWaId` exécutée depuis l'image déployée contre la vraie base, deux verdicts
corrects). Le chemin est vivant et la requête est juste sur le schéma. Ce qui manque est la preuve du REFUS,
faute d'un désabonné pour le déclencher.

## 🟠 Côté Meta, les champs cochés ne s'appliquent pas, et l'écran se tait (2026-09-15)

Depuis la migration 0150, chaque agent choisit ce qu'il lit de la réponse d'un appel, et l'écran promet que
« seuls les champs cochés partent chez le fournisseur du modèle ». **C'est vrai pour un agent IA, et faux pour
le Meta Business Agent.** On publie chez Meta l'adresse du système et le chemin de l'appel ; **Meta appelle le
système du client EN DIRECT et lit toute la réponse.** Nous ne sommes pas dans la boucle, donc ni la nature
« pousse » ni les champs cochés ne s'y appliquent.

⚠️ **Depuis le relais du 2026-09-21, Meta n'appelle plus le système du client en direct** : il appelle Messaging Me,
qui lui rend TOUTE la réponse (arbitrage de Julien, le jour du relais). La conclusion ne change pas, ni la nature
« pousse » ni les champs cochés ne s'appliquent à l'agent de Meta. L'onglet « Outils » de l'agent de Meta ne le
dit pas (la case « Exposé » de l'ancien écran n'existe plus). Arbitrage de Julien du 2026-09-15, à qui
la question a été posée : **on n'affiche rien**. C'est donc un trou ASSUMÉ, pas un oubli, et il est écrit ici
pour qu'il reste discutable.

⚠️ **Ce qu'il coûte, précisément** : quelqu'un qui restreint les champs pour son agent IA, par prudence sur
une réponse qui porte des données personnelles, peut croire que la même prudence vaut pour Meta. Elle ne vaut
pas. Une phrase sous la case suffirait (« Meta appelle votre système en direct et lit toute la réponse : ce
que vous avez choisi ici ne s'y applique pas »).

## ~~🟠 L'adresse d'origine du VPS n'est protégée que par le SILENCE (2026-09-15)~~ **FERMÉ le 2026-09-21** pour Messaging Me

`api.` et `mba.messagingme.app` n'acceptent plus que ce qui arrive par Cloudflare, par un filtre posé dans
NPM sur ces deux hôtes seulement. Fonctionnement, piège de `X-Real-IP`, retour arrière : `DEPLOY.md`, en tête.
⚠️ **Ce qui reste ouvert, hors du périmètre de Messaging Me** : les AUTRES hôtes du VPS (Odalys, Gan, Hyundai,
Neoma, leadgen) restent joignables en direct. Même filtre possible, hôte par hôte, en ajoutant leur nom à la
table de `/data/nginx/custom/http_top.conf`, après la même vérification des appelants directs dans leurs
journaux.

## 🟠 Le bouton « Rendre la main » de l'Inbox garde la course que la fin de parcours vient de perdre (2026-09-15)

Le correctif du 2026-09-15 (migration 0149) fait attendre à la fin d'un parcours l'accusé de son dernier
envoi avant de rendre le fil à l'agent de Meta, parce qu'envoyer un message PREND le fil chez Meta et que
l'accusé arrive DEUX MINUTES plus tard. **Le bouton « Rendre la main » de l'Inbox, lui, appelle toujours Meta
tout de suite** (`src/index.ts`, `rendreLeFilAuMba`). Un opérateur qui répond au client puis rend la main dans
la foulée relâche donc un fil que son propre message vient de reprendre : l'agent de Meta restera muet, comme
il l'était en fin de scénario.

🔴 **Ce n'est pas le même geste, et c'est pour ça que ça n'a pas été corrigé dans la foulée.** La route est
SYNCHRONE et rend un verdict à l'écran (« le fil est rendu, à qui »). Le différer jusqu'à l'accusé ferait
mentir le bouton, ou obligerait à afficher un état « remise en cours » qui n'existe nulle part aujourd'hui.

Deux pistes, à arbitrer : afficher l'attente (le bouton répond « rendu d'ici deux minutes ») et passer par le
même marqueur ; ou ne différer QUE quand notre dernier envoi date de moins de deux minutes et n'a pas encore
son accusé, et relâcher tout de suite sinon. La seconde ne change rien au cas courant, où l'opérateur rend la
main sans avoir écrit.

⚠️ Le filet existe déjà dans les deux cas : le balayage de contrôle reprend les fils immobiles et les rend
pour de vrai. Le coût d'aujourd'hui est un retard, pas une perte.

## 🔴 « L'agent de Meta prend la main » et « Un agent IA prend la main » NE PARTENT NULLE PART (2026-09-14)

Relevé en revue du lot « une question à la fois », en suivant ce que `devenir` devient. La question
« Que se passe-t-il quand le contact répond ? » de l'assistant de campagne propose trois réponses, et
**une seule voyage jusqu'au serveur** : « La conversation arrive dans l'Inbox », par `assignation` et
`assignationUserId`.

Mesuré, pas supposé : `devenir` et `agentId` n'apparaissent que dans l'écran et dans le brouillon
(`web/lib/campagne-brouillon.ts`) ; `CreateCampaignInput` (`web/lib/api/campagnes.ts`) ne porte aucun
champ pour eux ; `campaigns` n'a aucune colonne qui dise quel agent reprend la conversation.

**Choisir « Un agent IA prend la main » ne change donc rien à ce qui se passera**, et l'écran fait
pourtant désigner un agent précis dans une liste. C'est le motif « offert-et-inerte », que le produit
s'interdit ailleurs (un canal sans agent RCS est grisé AVEC sa raison plutôt que d'accepter un choix
sans effet).

Deux sorties possibles, et c'est un arbitrage de Julien :

- **le câbler** : une colonne sur `campaigns`, lue à l'arrivée d'une réponse, au même endroit que
  `assignationDeLaCampagne` (`src/campaign/store.pg.ts`) ;
- **ou retirer les deux options** et dire ce qui se passe réellement aujourd'hui (l'agent de l'espace
  répond s'il est actif, sinon la conversation tombe dans l'Inbox).

⚠️ Ne pas trancher à notre main : la première option est un vrai chantier, la seconde retire une
promesse qui a peut-être été faite à un client.

## 🔴 Ce qu'on exécute est le POINT 2 de l'audit externe du 2026-09-02

> **Au 2026-09-03 au soir : A1 à A4, B et C sont livrés et déployés.** Ne restent de ce point que le profil
> `equite` du banc de charge (plus bas) et, facultatif, éteindre `mba-web`.

### Contre-rapport de ChatGPT sur ces livraisons (2026-09-03) : les huit constats, vérifiés un par un

Vérifiés DANS LE CODE avant d'être acceptés, jamais sur leur formulation. **Cinq confirmés, trois à moitié**,
et les trois moitiés fausses valaient d'être établies, parce qu'elles auraient fait travailler pour rien.
**Tous les points confirmés sont corrigés**, sauf ceux listés comme ouverts en fin de section.

- **A4-equite** : le réglage rend le SLO 3 arithmétiquement intenable à la cible annoncée. **DOCUMENTÉ, pas
  corrigé, et c'est délibéré.** L'enveloppe manquait à tout le monde : `attente = N × T / C − T`, donc avec les
  valeurs par défaut (tranche de 2 min, 4 runs) le seuil de 5 min tient jusqu'à **environ 13 campagnes longues
  simultanées**, et vaut 10,5 min à 25. ⚠️ **Ne PAS retoucher les deux réglages avant de mesurer** : baisser la
  tranche multiplie un `listPending` non borné (jusqu'à 20 000 lignes), monter la concurrence mange un pool de
  8 connexions déjà partagé. L'ordre des mesures est écrit dans `docs/SLO-2026-09-01.md`. Ce n'est pas une
  panne d'aujourd'hui : 6 jobs `campaign-run` sur sept jours, attente p95 de 0,11 s.

**Ce qui reste ouvert de ce contre-rapport**, et pourquoi : le retriage des deux réglages de campagne, qui attend le profil de banc `equite` du lot 6, plus bas.

### Contre-CONTRE-rapport, sur les correctifs ci-dessus (2026-09-03 au soir)

Quatre nouveaux constats, vérifiés dans le code avec passe adverse : **trois confirmés, un réfuté**. Plus un
cinquième point hors tableau, sur mes propres tests, et **deux angles morts trouvés en propre**. Les deux
angles morts et deux des trois confirmés sont des **régressions que j'avais introduites la veille**.

- **P1b, l'escalade humaine : RÉFUSÉ, et c'est un arbitrage.** Les faits sont vrais, c'est le seul couple
  « clore puis sortir » qui ne préserve pas la marque. Mais poser la marque **dégrade le cas le plus
  probable** : le rattrapage existant (le message suivant du contact remonte le fil en inbox ET escalade) est
  meilleur que le balayage, et un contact qui vient de réclamer un humain face à un silence total réécrit
  presque toujours. Le refus est écrit dans `src/agent/escalade.ts` avec sa raison.

### Audit de RAYON DE SOUFFLE du lot précédent (2026-09-04) : ce que mes propres correctifs avaient cassé

Nouvelle discipline, née de la question de Julien (« qu'est-ce qui me fait croire que ce que tu as fait n'a
pas détruit autre chose ? »). Pour chacun des six changements du lot, **tous les dépendants ont été énumérés
et vérifiés un par un** : 102 au total, puis un réfuteur par changement chargé de trouver celui qui manquait.
**Aucun comportement cassé, trois risques réels, tous corrigés.**

### Contradiction de mon PROPRE lot de correction (2026-09-04) : ce qui reste ouvert

Trois lecteurs indépendants, 71 fichiers ouverts, des scripts exécutés contre un vrai serveur local. **Rien de
cassé.** Quatre défauts trouvés et corrigés (le drapeau câblé sur un consommateur sur trois, une justification
FAUSSE dans mon propre commentaire, un témoin de test qui n'exerçait pas le cas qu'il nommait, un débris de
copier-coller). Ce qui reste ouvert, avec sa raison :

- **Le plafond du bouton « Test » n'est pas aligné sur celui de l'appel RÉEL.** Le test coupe à 40 000 octets
  (`MAX_APERCU * 2`), l'appel réel à `agent_tools.max_bytes` (défaut 16 384, réglable jusqu'à 262 144). Il
  existe donc des réglages valides où le bouton refuse une réponse que la production accepterait, et
  l'inverse. **Ce n'est pas une régression** : avant, une réponse de plus de 40 Ko donnait déjà un aperçu vide
  et zéro chemin, le bouton était donc déjà inutilisable au-delà. L'alignement exact est impossible (le test
  ne connaît pas l'outil qui utilisera la requête), donc à trancher : soit on affiche la borne à l'écran,
  soit on la fait remonter du plus permissif des outils qui désignent cette requête.
- **`sortieAppliquee` n'a toujours pas de jeton de garde.** La course est devenue INATTEIGNABLE en écartant
  `AGE_TOUR_MORT_S` de `DUREE_MAX_AVANCE_MS`, mais la pièce manque : il faudrait faire remonter l'instant de
  marque à travers `clore` puis `cloreEtSortir`, donc deux signatures.

**Vérifié et écarté** : `asIdArray` (`src/http/contacts.ts:91`) tronque les identifiants d'une action en
masse à 100 000, mais c'est **documenté dans son propre commentaire** et préexistant. Et le plafond DNS de 3 s
tombe DANS le budget d'outil de 8 s d'un tour d'agent, qu'il RÉDUIT au lieu de l'augmenter.

**Ce qui reste ouvert :** un jeton de garde sur `sortieAppliquee` (la course est devenue inatteignable par
la constante, mais la pièce manque toujours ; elle coûterait de faire remonter l'instant de marque à travers
deux signatures) ; et le compte jugé par le plafond de campagne inclut les contacts **bloqués**, alors que le
chargement des destinataires les filtre. Ce dernier **sur-compte** au lieu de sous-envoyer, donc le sens est
le bon, et il est préexistant.

Les sept lots de [docs/PLAN-POST-AUDIT-2026-09-02.md](docs/PLAN-POST-AUDIT-2026-09-02.md) sont **livrés et
déployés** (2026-09-02 au soir), ainsi que le point 1 de l'audit qui a suivi. Ce qui reste, dans cet ordre :

🔴 **Ce que la mesure a trouvé au passage, et qui n'était dans aucun audit** : `webhook-status` se vidait à
DEUX jobs par minute (sondage 30 s, un job par sondage, travail de 0,05 s), soit 125 heures pour absorber les
15 000 accusés d'une campagne de 5 000 destinataires. Corrigé par `burstWhenReadyExceeds`. Chiffres et leçon
dans `docs/SLO-2026-09-01.md`.

**B et C de l'audit, état au 2026-09-03** (vérifiés un par un DANS LE CODE, avec contre-vérification adverse,
parce que le « lot immédiat » du 2026-09-02 en avait déjà fermé une partie et que l'audit est donc périmé par
endroits) :

- **B1** échecs d'avance : **partiellement livré le 2026-09-03**. Le contexte (parcours, run, canal) traverse
  désormais, donc la jointure sur le nom du scénario sert enfin à quelque chose. ⚠️ **Trois points restent
  OUVERTS, et c'est un choix**, pas un oubli :
  (b) aucune déduplication (un rejeu Meta peut écrire deux lignes pour le même message) : demanderait une
  migration avec index unique `concurrently`, pour un journal d'exploitation dont les doublons se lisent ;
  (c) aucun état acquitté/résolu : demanderait une migration, une route d'écriture et un bouton, alors que
  personne n'a encore eu à exploiter cette table ;
  (d) purge globale sans index sur `at` : la table est petite par construction (une ligne par ÉCHEC, 90 jours
  de rétention), un balayage séquentiel quotidien n'y coûte rien.
  ⚠️ Et une fausse piste à ne pas suivre : passer `alreadySeen` à l'avance pour dédupliquer CASSERAIT la
  reprise, `insertEvent` marquant l'événement dès la première tentative, donc un rejeu pg-boss trouverait tous
  ses messages « déjà vus » et n'avancerait plus rien.

**Ajouté le 2026-09-02 (lot 5) : mesurer l'équité entre deux espaces (SLO 3)**, que `docs/SLO-2026-09-01.md` ne tient que
par l'affichage de `/ops`. Le banc est à écrire (l'ancien ne la mesurait pas, et il a quitté le dépôt). Il faut : deux espaces sur la même file à groupe, l'un
bavard et l'autre discret, et la mesure de l'attente du DISCRET, seuil 5 minutes. ⚠️ Il exige un Postgres
jetable ET un worker en face, sinon il mesure une file morte.

**Ajouté le 2026-09-15 (revue finale des assistants) : journaliser les CRÉATIONS et les MODIFICATIONS faites
depuis les onglets**, sur les deux surfaces. Aujourd'hui l'historique porte tout ce que les assistants
appliquent, plus les SUPPRESSIONS des formulaires (les quatre du MBA, les fiches de connaissance d'un agent).
C'est un ordre de priorité assumé : chez Meta une suppression est définitive et la ligne d'historique en est le
seul exemplaire, quand une création ratée se refait. ⚠️ En attendant, **l'écran le DIT** (`HistoriquePanel`),
parce qu'un journal qui promet plus qu'il ne montre fait conclure « ça n'a pas eu lieu » là où il faudrait lire
« ce n'est pas encore journalisé ». Les routes à couvrir : `PATCH /tenants/:t/agents/:id` (la fiche), les
écritures d'outils (`agent-tools.ts`), et les créations de FAQ, compétences, sites et documents du MBA.

Ce `todo.md` reste le **backlog de fond et l'historique des lots livrés**. Il ne porte PAS le séquencement : un
ordre écrit à deux endroits diverge, c'est déjà arrivé entre `PLAN.md` et ce fichier.

**Deux décisions produit tranchées le 2026-08-31** : **un seul numéro WhatsApp par client** (le chantier
multi-numéro sort du plan, remplacé par un refus explicite du second) et **conversations gardées 12 mois**
(plancher de 3 mois donné par Julien, quadruplé parce que l'effacement est irréversible).

## Ce que l'audit documentaire du 2026-09-08 laisse ouvert (trié le 2026-09-09)

L'essentiel est fait : le manuel est séparé de son journal, le README est redevenu un portail, et trois
contrôles automatiques empêchent le retour des dérives (compteur recopié, titre daté, lien mort). Restent
deux items, tous deux P2 ou P3 dans l'audit, aucun urgent.

🟠 **Classer les variables d'environnement, et faire de `src/config.ts` la source GÉNÉRATRICE.** Le schéma zod
porte une centaine de clés, `.env.example` en montre dix-neuf. Le manuel les range désormais en cinq familles
(secrets obligatoires, interrupteurs, capacité, rétention, paramètres commerciaux), mais cette table est
écrite à la main : c'est exactement ce qu'on vient d'interdire ailleurs. La vraie fermeture est un générateur
qui produit `.env.example` depuis le schéma. ⚠️ Ne PAS toucher au chargement des variables au passage :
documenter d'abord, générer ensuite.

🔵 **Un contrat OpenAPI pour l'API publique v1.** Utile le jour où on ouvre l'API à des intégrateurs, inutile
avant. ⚠️ À GÉNÉRER depuis le code, jamais à écrire à la main : un contrat écrit à part est un second
inventaire, donc une divergence programmée. Aucun besoin aujourd'hui, personne ne l'a demandé.

⛔ **Écarté : formaliser des ADR.** L'audit le classe P3 en notant lui-même le risque de double documentation.
Le « pourquoi » d'une décision vit déjà dans le journal technique et dans les invariants du manuel ; en faire
un troisième endroit garantirait qu'un des trois soit faux.

## Un refus d'automation n'a AUCUN écran (relevé au lot « la chaîne reprend la main », 2026-09-08)

🟠 **Le symptôme, vécu.** Un bouton de chaîne cliqué ne lançait pas son scénario. Le refus était légitime (le
fil appartenait à l'agent de Meta) et il était écrit, mot pour mot, dans le journal du worker. Nulle part
ailleurs : ni pour l'abonné, ni dans la console, ni sur l'écran des chaînes, qui affichait au même moment
« N personnes ont envoyé ce message » juste à côté. Trois heures de recherche du côté du bouton, de l'URL et
du mot-clé, pour des composants qui n'avaient rien.

**Ce lot a fermé LA cause dominante** (un clic de chaîne reprend désormais la main), mais pas la classe : les
trois autres refus de `runAutomations` restent aussi muets (anti-rebond, condition non satisfaite, plafond
horaire), et le prochain refus se diagnostiquera de la même façon, c'est-à-dire mal.

**La piste, sans alourdir.** Il existe déjà une table de journal d'exploitation purgée à intervalle
(`erreursLivraison`, les échecs d'avance, avec sa rétention et son écran). Y écrire les refus d'automation
avec leur raison, leur automation et leur contact donnerait l'endroit qui manque, sans nouvelle mécanique ni
nouvelle migration de structure. ⚠️ **À borner d'abord** : un refus par anti-rebond peut se produire des
milliers de fois par heure sur une chaîne qui marche, donc soit on n'écrit que les refus RARES (fil tenu,
condition, plafond), soit on agrège. Écrire tous les refus tels quels remplirait la table plus vite que les
envois eux-mêmes.

## Reste de l'audit sécurité du 2026-09-07

L'audit a trouvé le parc en bon état (secrets, RLS, isolation tenant, injection SQL, journalisation,
sessions : tous propres, détail dans `documentation.md`). Le seul trou de code, le plafond de débit des
routes authentifiées, est FERMÉ le jour même. Restent trois choses, par ordre de valeur.

### ✅ S'attaquer soi-même : FAIT (2026-09-07)

`scripts/auto-attaque.mts`, dans la CI. 540 sondes, inventaire pris sur le serveur construit, vérifiée dans
les deux sens (4 failles plantées, 4 détections). Détail dans `documentation.md`.

**⚠️ Question ouverte, petite mais réelle : la CI inventorie UNE route gardée de moins que ce poste** (168
contre 169, donc 148 gardées contre 149). Les deux runs sont verts et le run local couvre le sur-ensemble,
mais un écart d'inventaire est un écart de COUVERTURE : une route qui ne se monte pas en CI est une route que
la CI n'attaque jamais. Ce n'est PAS le `.env` (vérifié : même table de routes avec et sans), ni les routes
`/auth` (les 9 sont là), ni la version de Fastify (5.12.1 des deux côtés). Reste la version de Node (24 ici,
22 en CI). `npx tsx scripts/auto-attaque.mts --inventaire` imprime la liste complète : la comparer avec celle
d'un run de CI tranche en dix secondes.

**Ce qu'elle ne couvre PAS, et qui reste à faire un jour** : elle n'a jamais tourné contre la PRODUCTION.
Le mode distant est écrit et gardé, mais la couche NPM / Cloudflare / CORS réel n'a donc pas encore été
attaquée. Il faut pour ça un compte de test dédié dans un espace jetable. C'est une demi-heure, et c'est le
seul endroit où peuvent vivre des failles que le mode local ne verra jamais.

### ✅ Dépendances de `web/` remontées (2026-09-07)

`npm update` (plages semver respectées, `package.json` inchangé, seul le lock bouge) : **de 12
vulnérabilités à 7**. Fermées : `sharp`, `nanoid`, `js-yaml`, `browserslist`, `brace-expansion`, et `next`
15.5.20 -> 15.5.25 qui retombe de « high » à « moderate ». Build compilé, 213 tests web verts.

🔴 **Les 7 restantes ne sont pas ATTEIGNABLES ici, et c'est la seule raison de les laisser.** Ne pas les
rouvrir sans relire ceci :

- **`postcss`** : le nôtre est en 8.5.28, corrigé. Ce qui reste est le `postcss@8.4.31` que **Next embarque
  en interne**. Les trois avis portent sur un `sourceMappingURL` attaquant dans un commentaire CSS : notre
  CSS est le nôtre, compilé sur Vercel, personne d'extérieur n'en fournit à notre build.
- **`vitest` / `vite` / `esbuild` / `vite-node`** : l'avis critique vise l'**UI de Vitest**
  (`vitest --ui`), qu'on ne lance jamais, dans une dépendance de DEV qui n'est pas déployée.

Le seul correctif que npm propose pour les deux premiers est **next 16**, une majeure. À traiter comme un
chantier à part, avec `tailwindcss` 4, `typescript` 7, `eslint` 10 et `vitest` 5, jamais au passage d'un
`npm update`.

### 🟡 Deux broutilles relevées au passage

- **Un webhook entrant SANS secret** est un chemin d'écriture non authentifié (il crée des contacts et
  déclenche des automations, donc des envois facturés). Choix documenté et borné (code non devinable,
  plafond de débit par code, pris après la lecture du code depuis le 2026-09-21), mais l'UI devrait AVERTIR
  à la création d'un webhook sans secret.
- **Deux chemins d'upload qui ne se protègent pas pareil** : `src/http/media.ts` fait confiance au type MIME
  déclaré dans la data URL (allowlist par regex), là où `src/rcs/image.ts` lit les octets magiques. Risque
  faible aujourd'hui (Meta valide derrière), mais c'est l'écart qui devient une faille quand quelqu'un
  branche un troisième consommateur sur le premier.

## Contre-audit du 2026-09-01 : ce qui est retenu, verifie dans le code

L'audit complet est `AUDIT-COMPARATIF-STRUCTURE-SCALABILITE-2026-09-01.md`. Six de ses constats ont ete
REVERIFIES dans le code avant d'etre inscrits ici ; les six etaient vrais. Ce qui suit est le reste
actionnable, trie. Deux items sont deja faits (le typecheck du WIP, ferme par la brique C ; le texte du
palier et le commentaire du banc, fermes le jour meme).

**5. 🟠 PARTIELLEMENT FAIT le 2026-09-01.** Les SLO sont ECRITS AVANT toute mesure
(`docs/SLO-2026-09-01.md`, trois objectifs avec leurs seuils), l'age du plus vieux job PRET est instrumente
dans `/ops` (c'est la mesure qui les rend observables, la profondeur seule ne dit rien), et le profil
« entrants » du banc existe enfin (`webhooks <n>`).
⚠️ RESTE OUVERT, et c'est ecrit dans le document lui-meme : le SLO 3 (equite entre espaces) n'est
qu'A MOITIE instrumente. `/ops` donne l'age par FILE, pas par espace : un espace affame derriere un espace
bavard reste invisible. Le geste suivant est d'ajouter `group_id` au regroupement de `getQueueLoad`. Et le
profil `equite` du banc n'est pas ecrit. Le constat d'origine :

⚠️ **Ce qui reste ouvert la-dessus, et qui est petit.** Le filet de sondage a ete pose EGAL a la cadence
d'avant, pour que le pire cas du changement soit exactement le comportement d'hier. Le defaut pg-boss serait de
30 s. Le relacher vaudrait quinze fois moins de sondage a vide sur les entrants, donc autant d'egress : c'est
une SECONDE decision, a prendre sur des mesures de production une fois l'ecouteur eprouve, jamais le jour de sa
mise en service.

**6. Non retenu, et pourquoi.** Le VERSIONNAGE IMMUABLE des scenarios (`workflow_versions`) : Julien a
tranche le 2026-09-01, « on s'encombre pas de l'ancienne version » et « tant pis on assume que le user tombe
dans le vide ». Ce n'est donc pas une dette, c'est un arbitrage. Ce qui reste utile et pas cher : **dire au
moment de publier combien de parcours vivants vont etre affectes**. Ne plus le faire les yeux fermes.

## L'attribution des clics par campagne est APPROCHÉE, pas exacte (relevé au lot RCS, 2026-09-02)

⚠️ **Le titre de cette entrée était faux et il est corrigé le 2026-09-03** : il disait « les clics ne se
voient PAS sur le rapport d'une campagne », ce qui n'est plus vrai depuis `e77434d` (2026-08-22). Le rapport
de campagne PORTE un compteur de clics (`urlClicks`, `src/stats/store.pg.ts`). Une entrée de backlog qui
décrit un manque déjà comblé fait chercher un travail qui n'existe plus.

Les clics s'affichent donc à **trois** endroits :
- le rapport de campagne (funnel), depuis le 2026-08-22 ;
- Analytics > Mes tableaux, par BLOC DE SCÉNARIO (templates depuis le 2026-08-20, blocs RCS depuis le 2026-09-02) ;
- la fiche du mini-CRM, indirectement, via l'indicateur « Engagé » qui compte désormais un clic.

**Ce qui reste vraiment ouvert est l'EXACTITUDE, pas l'affichage.** Un lien tracé n'existe qu'une fois par
(tenant, destination) : deux campagnes qui envoient la même adresse au même contact dans une fenêtre
rapprochée partagent le compteur, et rien en base ne dit laquelle a produit le clic. Le rapprochement par
proximité de temps tranche par convention. C'est acceptable tant qu'on ne VEND pas d'analytique détaillée ;
le jour où on la vend, il faudra une dimension de plus sur le lien, donc une porte à sens unique (les liens
déjà envoyés continuent de circuler).

🔴 **CETTE ENTRÉE S'EST TROMPÉE UNE SECONDE FOIS, ET DANS L'AUTRE SENS. Corrigé le 2026-09-08.** Elle
affirmait : « une campagne DIRECTE (sans scénario) n'a donc aucun compteur de clics, sur aucun des deux
canaux ». C'est l'INVERSE. Le comptage filtre sur `template_name is not null` : il sert donc les campagnes
à TEMPLATE, c'est-à-dire précisément les campagnes directes, et rend `null` pour les campagnes à SCÉNARIO,
dont `template_name` est nul. Vérifié dans `src/stats/store.pg.ts` en écrivant le lot E, et gardé par un
test d'intégration qui exerce les deux cas.

✅ FAIT le 2026-09-09 : les clics d'une campagne à SCÉNARIO sont rattachés, bloc par bloc, dans la fiche
qui s'ouvre en cliquant une ligne du tableau du coût. L'attribution est celle des envois (la dernière
campagne scénario réclamée pour ce numéro avant le clic), et elle s'appuie sur
`tracked_link_clicks.contact_id` (migration 0106). La case du TABLEAU, elle, dit désormais « sans lien
tracé » et non « non attribuable », qui se lisait comme une panne d'attribution alors qu'il n'y a
simplement rien à mesurer.

⚠️ CE QUI RESTE, ET C'EST DÉFINITIF : les clics venus d'un template approuvé AVANT le 2026-09-02 portent
une URL figée chez Meta, sans jeton, et n'auront jamais d'identifiant. La fiche les compte à part et dit
pourquoi. Aucun code ne changera ça.

⚠️ Deux entrées de backlog fausses sur le même sujet, à un jour d'intervalle, dans les deux sens : ce qui
les a produites n'est pas l'inattention, c'est d'avoir décrit le code de mémoire. Une affirmation sur ce que
le code fait se relit DANS le code avant d'être écrite ici, ou ne s'écrit pas.

⚠️ À dire honnêtement le jour où on le fera : le compteur sera juste pour les envois ATTRIBUÉS, et muet pour
les templates approuvés avant le 2026-09-02, dont l'adresse figée chez Meta ne porte pas de jeton.

## Des faux de test mentent encore au compilateur (relevé au lot « le déclencheur gagne », 2026-09-07)

Le lot en a corrigé quatre, qui portaient un `as unknown as WorkflowExecutorDeps['runs']` ou un
`deps as never`. Ils avaient fait exactement ce qu'un transtypage fait : quand `closeActiveByWaId` est
devenue requise, le compilateur a nommé les fabriques honnêtes et **a laissé passer les menteuses**, qui ont
planté à l'exécution.

Il en reste, sur d'AUTRES dépendances : une dizaine de `as unknown as WorkflowExecutorDeps['agentSessions']`
et `['rcs']` (`tests/workflow-executor.test.ts`, `tests/workflow-avance-concurrente.test.ts`), et deux
`new WorkflowExecutor(deps as never)` (`tests/workflow-action-optin.test.ts`,
`tests/workflow-mesure-blocs.test.ts`, dont le `runs` est désormais honnête mais pas l'objet entier).

Le même incident les attend au prochain changement de ces contrats-là. À typer, fichier par fichier, quand
on touche l'un d'eux : ce n'est pas un chantier à mener d'un bloc.

## `workflow_runs_waiting_idx` est-il devenu redondant ? (relevé au lot « le déclencheur gagne », 2026-09-07)

La migration 0115 ajoute `workflow_runs_actif_idx (tenant_id, wa_id) where status in ('waiting','sleeping')`,
parce qu'aucun index ne servait la clause de `closeActiveByWaId`, désormais appelée par destinataire de
campagne.

Il rend PROBABLEMENT `workflow_runs_waiting_idx (tenant_id, wa_id) where status = 'waiting'` redondant :
une requête `status = 'waiting'` implique `status in ('waiting','sleeping')`, donc Postgres devrait pouvoir
se servir du nouveau. « Devrait » n'est pas une mesure, et cet index-là sert `findWaitingByWaId`, lu sur le
chemin chaud de CHAQUE message entrant : on ne le retire pas sur un raisonnement.

**0115 est appliquée depuis le 2026-09-07 au soir**, `indisvalid = true`, et le planificateur prend bien le
nouvel index sur la requête de `closeActiveByWaId` (`Index Scan`, là où c'était un `Seq Scan`). **Ce qu'il
reste à faire** : `explain` la requête de `findWaitingByWaId` en production et regarder QUEL index elle prend. Si elle prend le nouveau, le retrait de
l'ancien devient une migration additive de plus (un index en moins, c'est de l'écriture en moins sur une
table du chemin chaud). Si elle prend l'ancien, on garde les deux et on écrit pourquoi.

## L'état de Meta se lit connecteur par connecteur, en séquence (relevé à la revue du 2026-09-10)

🟡 `etatMeta` (câblage de `mbaPublication`, `src/index.ts`) demande la liste des connecteurs, puis les outils
de CHAQUE connecteur, l'un après l'autre. Un espace à dix connecteurs fait onze allers-retours chez Meta
avant d'afficher le moindre aperçu, et l'aperçu est appelé deux fois par publication (une fois pour montrer,
une fois pour recalculer au moment d'appliquer).

**Pas corrigé, et c'est délibéré** : sur le parc réel (une source déclarée, zéro connecteur chez Meta au
2026-09-10), la question ne se pose pas encore, et paralléliser sans mesure serait de l'optimisation à
l'aveugle. ⚠️ Ce qui le rendrait urgent : un premier client avec plusieurs systèmes branchés. Le jour venu,
`Promise.all` sur la boucle des connecteurs suffit (ce sont des LECTURES, aucune ne dépend de la précédente),
mais il faudra regarder ce que Meta plafonne en débit avant d'en lancer dix d'un coup.

⚠️ Ne pas confondre avec le contexte de publication (`ctx`), déjà posé : lui mémorise les lectures pendant
l'APPLICATION du plan, il ne touche pas au calcul de l'état initial.

## Le rangement en lot fait UN appel par conversation (relevé à la revue du 2026-09-08)

🟡 Cocher vingt conversations et choisir une destination produit vingt requêtes, envoyées à la suite. C'est
tenable : on ne coche que ce que l'écran affiche (cinquante lignes au maximum), et le geste est rare.

⚠️ Le constat portait sur le seul archivage ; depuis le 2026-09-09 la sélection va dans QUATRE destinations
(« à traiter », « signalé », « archivé », « désarchiver »), donc le même N+1 vaut pour chacune. Il n'a pas
empiré pour autant : c'est toujours un appel par ligne cochée, quelle que soit la destination.

Ce qui le rendrait faux : une case « tout sélectionner » sur le dossier entier. Le jour où elle apparaît, il
faut une route de rangement EN MASSE, sur le modèle de l'action en masse du mini-CRM (une cible par
INTENTION, filtres plus exclusions, et non une liste d'identifiants, qui plafonne la requête vers
25 000 contacts).
⚠️ Ne pas se contenter de paralléliser les vingt appels : chacun invalide les compteurs, donc vingt appels
simultanés feraient vingt recalculs pour un seul résultat.

## Ce que le lot MCP du 2026-09-01 laisse ouvert

**1. Le grant OAuth 2.1 délégué (le gros morceau).** ✅ **Fait le 2026-10-03** (lot 2 du plan « Messaging Me pour
Claude Code », spec `docs/superpowers/specs/2026-10-03-oauth-mcp-design.md`), sans enregistrement dynamique : les deux
clients Claude sont épinglés, la métadonnée de ressource et le consentement sont en place. Le texte qui suit est
l'énoncé d'origine. Aujourd'hui l'accès MCP passe par une **clé d'API** à
scopes : révocable par clé, limitée en débit, déjà en place. Ce que ça ne donne PAS, et que le scénario de
Julien décrivait (`claude mcp add`, une fenêtre de login, choisir son organisation, approuver l'accès), c'est
une **délégation par (utilisateur, client tiers, espace, scopes)**, révocable par utilisateur et traçable.
C'est une TROISIÈME autorité en plus du JWT de session et des clés d'API, avec enregistrement dynamique de
client (RFC 7591), écran de consentement, et métadonnées de ressource protégée (RFC 9728). C'est ce morceau
qui décide si une DSI signe, et c'est pour ça qu'il ne devait pas être bâclé en réutilisant une clé.
⚠️ Ne pas le faire à moitié : un demi-OAuth donnerait l'ILLUSION d'un contrôle d'accès par personne.

**2. `send_template` en MCP : une décision à prendre, pas un oubli.** Julien l'avait cité dans sa liste ; il
n'est volontairement pas exposé. Ouvrir l'envoi de template à un modèle, c'est un mégaphone facturé sur un
numéro dont Meta note la qualité. Le jour où on le veut, il faut décider AVANT : un scope à part
(`mcp:send_template`, non coché par défaut), et un plafond par clé et par jour. Un test
(`tests/mcp-serveur.test.ts`) garde aujourd'hui l'absence de tout outil de template : l'ajouter obligera à le
modifier, donc à en décider.

**3. Les six copies de la modale.** `web/components/Modale.tsx` existe et sert les deux fenêtres du
qualitatif, mais `app/tags`, `app/flows`, `app/inbox`, `ContactDetail`, `MbaFaqPanel` et `MbaSkillsPanel`
portent chacun leur propre copie de la même structure, sans touche Échap ni rôle de dialogue. À faire quand
on touchera ces écrans, pas comme un chantier à part.

**4. Un résumé pour les analyses d'avant.** Les conversations analysées avant le 2026-09-01 n'ont pas de
résumé (migration 0100) et la fiche le dit. Le rattraper voudrait dire rappeler le LLM sur tout l'historique,
donc payer une seconde fois pour du confort. À ne faire que si un client le demande, et alors par lots.

## Audit de scalabilité du 2026-08-25 : les constats retenus (triés le 2026-08-29)

L'audit complet reste `AUDIT-SCALE-2026-08-25.md`. Ce qui suit est le seul reste ACTIONNABLE après
vérification dans le code : la journée 1 est faite (R2 expiration de job, R6 plafond du Retry-After,
R3 alerte de file d'échec, J0 pool à 8), et R5, R6-découpage, J1, R12 et B3 vivent dans `PLAN.md`
(5.3, 5.4, 5.5), pas ici. Les 23 jaunes de la §7 de l'audit ne sont volontairement PAS recopiés :
aucun ne casse, ils se relisent à la source le jour où on ouvre le fichier concerné.

**Faits le 2026-08-31 :** **R1** (la vérité sur `singletonKey`, qui n'a jamais dédupliqué), **R1-bis** (le
verrou d'exécution par campagne, migration 0089), **R13** (arrêter une campagne lancée), **R4** (un
déploiement ne gèle plus une campagne : balayage de reprise, bail court renouvelé, drapeau d'arrêt,
`stop_grace_period`), **R10 + J2** (le rappel « avant date » ne part plus deux fois : claim conditionnel sur
le marqueur d'occurrence, dans le runner), puis **R9** (import CSV) et **R7** (compteurs de l'inbox). Détail
dans `docs/JOURNAL-TECHNIQUE.md`, l archive.

**Il ne reste donc AUCUN constat rouge ni orange de cet audit.** R11+J3 reste ouvert, sans objet tant qu'un
seul worker tourne, et deux leviers ont été laissés SCIEMMENT, avec leur condition de déclenchement :

- **La file pg-boss d'import** (R9, point 4). Une fois l'écriture groupée par lots de 500, un fichier de
  150 000 lignes, soit le plafond de corps de la route, tient en quelques centaines d'allers-retours : le
  timeout de 100 s de Cloudflare n'est plus approché, et c'était toute la raison d'être de la file. La poser
  coûterait une table de suivi, une file de plus, un écran qui interroge l'avancement, et un endroit où
  garer 8 Mo de CSV (une charge de job pg-boss est une ligne jsonb, ce n'est pas cet endroit-là). **À
  rouvrir si** un client importe régulièrement au-delà de la centaine de milliers de lignes.
- **La colonne `unread` dénormalisée** (R7, point 3). Le comptage reste en O(conversations de l'espace),
  mais l'index partiel (0092) le ramène à une sonde d'index par conversation, et le micro-cache le fait
  payer une fois pour tous les utilisateurs d'un même client. La colonne serait le vrai O(1), au prix d'une
  valeur maintenue à chaque écriture, donc capable de mentir. **À rouvrir si** un espace dépasse la dizaine
  de milliers de conversations, ou si le comptage se voit dans les temps de réponse.
- **Le polling du fil ouvert, toutes les 4 secondes**, reste la charge de lecture dominante de l'inbox, et
  aucun des quatre correctifs de R7 ne la touche (l'audit ne le demandait pas non plus). Le vrai remède est
  un delta `?after=` ou du SSE. **À rouvrir avant** de dépasser la dizaine de clients simultanément actifs.

- 🔲 **R11 + J3. Les deux prérequis à lever AVANT tout second worker** (sans objet aujourd'hui, le compose
  fige une instance). `advance` (`src/workflow/executor.ts:1135`) lit le run puis écrit par un `setState`
  inconditionnel : deux messages du même contact avancent le run deux fois. Le bon patron existe à côté
  (`setStateSiEncoreSur`, `run-store.pg.ts:158`), il ne sert qu'au tour d'agent. ⚠️ Une course est
  atteignable DÈS AUJOURD'HUI : le process API sur les rappels RCS (`src/index.ts:801`) pendant qu'un
  webhook du même contact est traité par le worker. Et `PgWorkerHeartbeatStore.beat` écrit une ligne
  unique `id = 'worker'` : à deux workers, un mort est masqué par le vivant.

## Sorti de `wip.md` à sa vidange (2026-08-29)

Ces points vivaient dans des sections de lots déployés. Ils n’ont rien à y faire : ce sont des choses à faire.

- 🔴 **Faire tourner les deux clés d’API smsmode** qui ont circulé en clair pendant le chantier RCS. Aucune
  autre trace de cette dette nulle part dans le dépôt.
- 🔴 **Aucun workspace n’a de solde prépayé.** Conséquence directe et non évidente : les agents IA ne
  démarrent pas et le bac à sable rend 409. Tant que personne n’a rechargé, tout le lot agent est inerte,
  et l’écran ne dit pas « il faut créditer », il dit « solde épuisé ».
- **`EUR_PER_USD` n’est pas posée dans `.env.prod`** : le défaut 0,92 de `src/config.ts` s’applique. C’est
  un arbitrage commercial (marge sur la conversion), il attend Julien.
- **Un message reste dans `webhook-dlq`** depuis l’incident du 2026-08-17, et **rien ne consomme cette file**.
  Sans outil de rejeu, la seule reprise est de renvoyer le message. Un consommateur de rejeu manque.
- **L’agent RCS est peut-être déposé en mode NON conversationnel** : le choix n’est pas modifiable après coup
  et imposerait un redépôt. À vérifier avant de vendre du RCS conversationnel.
- **Le cas GTFS / Auxerre** : ne jamais confier le paramètre `grille` au modèle. Prévoir un endpoint qui le
  déduit côté serveur, avec un jeton dédié révocable.
- **Excel (`.xlsx`) en pièce jointe** : toujours ÉCARTÉ, et c'est une décision reconduite le 2026-08-31. Les
  deux bibliothèques npm restent mauvaises (`xlsx` figé en 0.18.5 avec une CVE de pollution de prototype,
  `exceljs` énorme). Le PDF et le Word, eux, sont faits (`unpdf` et `fflate`, zéro dépendance transitive).
  Un client avec un tableur exporte en CSV, qui passe.
- **L’écriture en observation depuis `/ops`** : volontairement hors lot, à trancher si le besoin revient.
- **Astérisques sur les onze champs de l’éditeur de formulaire**, et la liste des vérifications visuelles.

### À voir sur du VRAI trafic (rien de tout ça n’a encore tourné en vol)

- le **bloc Question** : aucun contact n’a jamais reçu le menu WhatsApp qu’il produit ;
- la **campagne au fil de l’eau** : aucun lead n’est passé par le webhook ;
- la **chaîne RCS complète**, depuis le dernier déploiement ;
- l’**agent IA** sur du trafic réel : une conversation tenue, un outil appelé, une sortie qui reprend le
  scénario. Tout est testé contre des mocks, rien n’a parlé à un vrai contact.

## Relevé au lot « entretien de construction » (2026-08-31)

- ⚠️ **L'entretien à neuf points n'a jamais été mené en vrai.** Toute la mécanique est testée contre des
  doubles ; personne n'a encore vu le modèle formuler les neuf questions à la suite, ni le creusement
  `quel_outil` se déclencher sur une vraie conversation. C'est le premier essai à faire, et il demande un
  workspace crédité (voir plus haut : aucun ne l'est).
- ⚠️ **La lecture d'image n'a été prouvée que par une sonde**, avec un pixel de test. Aucune vraie grille de
  tarifs photographiée n'est encore passée par la chaîne complète.
- **Vérification visuelle du tchat** (fil, bulles, indicateur de frappe, trombone) : à faire à l'œil, aucun
  test ne la remplace.
- **La liste déroulante d'actions SUR une règle affichée** (scénario / API / MCP), demandée le 2026-08-28,
  reste non faite SOUS CETTE FORME. Le besoin est en grande partie couvert autrement depuis le 2026-08-31 :
  le point `quel_outil` de l'entretien pose la question au bon endroit, c'est-à-dire dans la QUESTION et non
  sur une ligne de diff dont ça changerait la clé. À rouvrir seulement si l'usage montre que ça manque encore.

## 🟠 Médias : la fin du lot A, et ce que les lots B et C laissent

Le lot A (les fichiers sortent de Postgres) est EN PRODUCTION depuis le 2026-10-27 : `wip.md`. Ce qui reste, à faire plus tard :
- 🟡 **Une rafale sur un pool presque vide ouvre ses connexions toutes à la fois** : l'épreuve de la médiathèque froide
  rejouée (`docs/ARCHITECTURE-CIBLE.md` § 11) n'attend plus le pool, mais une dizaine de prises y coûtent jusqu'à 1,3 s,
  chacune ouvrant sa connexion TLS à la base (DB-DEV-M depuis le 2026-10-27). À regarder avec le réglage des pools :
  garder quelques connexions ouvertes, ou en ouvrir moins à la fois. Signalé à la session des coûts Scaleway.
- **La migration A2**, dans un déploiement à part, une fois la recopie à 0 et plus aucun code qui lise `bytes` : retrait
  de la colonne, le CHECK devient « `cle_objet` non nul », les variables `OBJETS_*` deviennent obligatoires (plan des
  médias, tâche A6 ; `tests/integration` ne nomme plus `bytes`).
- **La carte « octets en base » de `/ops`** (tâche A5, reportée) : elle ne compte plus que ce qui reste en base.
  Montrer aussi le volume au bucket, la somme des `taille` des fiches qui ont une `cle_objet`, sans appel au bucket,
  et revoir le seuil rouge pour un stockage objet.
- 🟡 **Supprimer un espace sur une copie SANS les variables `OBJETS_*`, alors que des fiches de l'espace sont déjà au
  bucket** (relecture du lot A, 2026-10-27) : l'étape `fichiers` est « sautée » avec un motif faux (« la purge les
  emporte ») et leurs objets restent au bucket à vie. Le bilan peut compter les fiches qui ont une `cle_objet` et dire
  « impossible » ; il faudrait aussi de quoi rejouer l'étape après coup, le préfixe se déduisant de l'identifiant que la
  ligne de trace garde. Sans objet tant que la production porte les variables.

Ce que les relectures des lots B et C laissent, aucun ne casse la production :

- **Un `.mp4` ou un `.pdf` collé dans un bloc « Message RCS » n'est pas refusé** (jaune n° 5 du lot C) :
  `rcsOutboundOf` (`src/workflow/executor.ts`) le transmet comme une image de carte, quand le message rapide refuse
  déjà vidéo et PDF sur un parcours RCS (`genreParAdresse`). Même refus nommé à poser à la construction du message.
- **Le dépôt lit jusqu'à 24 Mo AVANT la garde d'authentification** : la garde est un `preHandler`, qui tourne après
  la lecture du corps, donc un anonyme fait lire 23 Mo avant son 401 (mesuré : 3,5 s). Une garde en `onRequest`
  refuserait avant la lecture, pour les seules routes à gros corps.
- **Le neuvième chemin d'adresse saisie par un client manque à l'inventaire** de `tests/lib-adresse-privee.test.ts` :
  `prepareFichier` (`src/meta/template-media.ts`) passe par `telecharger`, câblé sur `telechargerEnteteProduction`
  (`src/workflow/wiring.ts`). Garde en place, mais rien ne la tient si le câblage change.
- **Course entre dédoublonnage et suppression** (jaune n° 6 du lot B) : un dépôt dédoublonné rend le code d'un
  fichier existant ; supprimé avant que le bloc soit enregistré, ce fichier n'est cité par rien, donc la suppression
  passe, et le bloc pointe un fichier en grâce, purgé 30 jours plus tard (l'envoi est alors refusé).
  Fenêtre étroite : deux personnes, le même fichier, la même minute.

## 🟡 Bloc Formulaire à deux sorties : ce que la relecture laisse (2026-10-15)

- **Un `nfm_reply` n'est peut-être pas toujours un formulaire** : le message d'adresse natif de WhatsApp (réservé à
  l'Inde aujourd'hui) répondrait aussi en `nfm_reply`, non vérifié. `src/webhooks/inbound.ts` le marquerait
  `formulaire`, donc « Formulaire rempli » sur un bloc Formulaire. Sans effet tant que le produit ne l'envoie pas ;
  à trancher sur `nfm_reply.name` si on l'ouvre un jour.

## 🔴 Agent IA : les lots NON développés (L3, L4, L6, L7), du cadrage du 2026-08-23

⚠️ **CE TITRE A DIT « L2 à L7 » JUSQU'AU 2026-09-11**, alors que L2 est livré et déployé depuis le
2026-08-28, deux lignes plus bas et marqué ✅. Un titre qui contredit sa propre liste est plus lu que la
liste : il a fait annoncer à Julien un chantier en pause plus gros qu'il n'est. Il n'y a PAS de L5, la
numérotation du cadrage saute de L4 à L6.

Ce qui est livré, c'est **L0, L1 et L2** : l'agent, ses outils MAISON, sa base de connaissance, la
construction en parlant, le bac à sable, le tour de production, le solde prépayé, et les connecteurs API du
client. Tout le reste ci-dessous n'existe pas. Le
séquencement et le pourquoi de l'ordre sont en §7 de
[AGENT-IA-CADRAGE-2026-08-23.md](AGENT-IA-CADRAGE-2026-08-23.md) ; le tableau côté client est dans
[AGENT-IA-PRODUIT-2026-08-27.md](AGENT-IA-PRODUIT-2026-08-27.md).

- 🟠 **L3 : le « temps 2 ».** L'IA de construction relit les VRAIES conversations, le journal d'outils et le
  signal de mécontentement, propose des corrections et **rejoue des cas de test avant d'appliquer**. N'a de
  valeur qu'une fois qu'il existe des conversations, donc après une mise en service réelle.
- 🔴 **`0153_outil_source_kind_strict.sql` : le CHECK strict sur `agent_tools.source_kind`, APRÈS le
  déploiement de L4 et pas avant.** 0152 est délibérément permissive : elle pose la clé étrangère composite
  en `MATCH SIMPLE`, donc une ligne dont `source_kind` est null lui échappe, ce qui est exactement ce qui
  permet au code d'AVANT le déploiement de continuer à créer des outils. Le CHECK strict ferme cette
  échappatoire, et il ne peut passer qu'une fois que tout le code en production renseigne la colonne.
  ⚠️ **Cette étape ne vivait que dans un plan et dans `CLAUDE.md`** jusqu'au 2026-09-17 : une étape
  post-déploiement obligatoire qui n'est écrite que dans un plan clos se perd.
- 🟡 **La description d'un outil distant entre NON DÉLIMITÉE dans le contexte du modèle.** `motsExposes`
  (`src/agent/outils-maison.ts`) concatène `outil.description`, qui est un texte écrit par le TIERS et
  importé verbatim depuis son serveur MCP. Le RÉSULTAT d'un appel, lui, est bien protégé
  (`blocResultatOutil` → `neutraliserDelimiteurs`). L'écart est réel mais partiellement couvert : c'est le
  client qui déclare le serveur, la description s'affiche à l'écran au réglage, et l'empreinte couvre la
  description, donc une réécriture ultérieure fait TOMBER le consentement. Relevé par la revue finale du
  2026-09-17 ; à traiter quand on ouvrira le sujet « instructions dans une description d'outil », qui
  concerne aussi les connecteurs API.
- 🟡 **`web/e2e/securite-navigation.spec.ts` est INSTABLE SOUS CHARGE, et c'est mesuré.** 1 échec sur 7
  exécutions le 2026-09-17, sur DEUX tests différents du même fichier (« chaque boite correspond a un
  sous-menu » et « brancher un connecteur sur le consentement ENVOIE le choix »), et 6 succès sur 6 en
  passe isolée à un seul worker. ⚠️ QUANTIFIÉ AVANT D'ÊTRE ATTRIBUÉ : le fait que la cible change d'un run
  à l'autre, et que la passe isolée soit verte, écarte une régression du chantier MCP. La piste est la
  même que celle déjà notée sur le plafond de workers du fichier de config : le serveur Next est PARTAGÉ,
  et sous charge une requête de liste arrive après le rendu. ⚠️ NE PAS l'affaiblir pour le faire taire.
- 🟡 **`web/e2e/inbox-envoi-scenario.spec.ts` est INSTABLE LUI AUSSI, et ce N'EST PAS une découverte du
  2026-09-17 : le fichier le documente LUI-MÊME depuis le 2026-08-24** (« environ un échec sur six
  exécutions de ce fichier, sur des tests différents », dans le commentaire de `choisirScenario`). Ce que
  le 2026-09-17 ajoute, c'est que la parade posée alors (réessayer le clic jusqu'à voir le sélecteur) ne
  suffit pas : trois échecs observés dans la journée, sur DEUX tests différents, entrecoupés de trois
  passes isolées à 5/5 et d'un `--repeat-each=6` entièrement vert sur le test le plus souvent fautif.
  ⚠️ QUANTIFIÉ AVANT D'ÊTRE ATTRIBUÉ : la cible CHANGE d'une exécution à l'autre, ce qui écarte une
  régression (une régression fait tomber toujours le même test). ⚠️ NE PAS l'affaiblir.
  🔴 **DEUX FICHIERS INSTABLES, C'EST UN MOTIF, PLUS UN ACCIDENT.** Le jour où un troisième apparaît, ce
  n'est plus une spec qu'il faut regarder mais le montage : un serveur Next unique partagé par quatre
  workers, où chaque spec repose ses propres `page.route`. La piste à creuser est l'isolation par worker,
  pas le durcissement des attentes une par une.
- 🔵 **L6 : MCP OAuth.** Quatre à huit fois le coût de L4, et le coût n'est pas dans le développement mais
  dans la SUPERVISION : un jeton mort ne produit aucune erreur applicative, l'agent dégrade en silence au
  milieu d'une conversation. Premier serveur à brancher : Linear. Le pire premier candidat : HubSpot (la
  console a déjà son connecteur `mm-hubspot` en production, ce serait une deuxième façon de faire la même
  chose).
- 🔵 **L7 : URL MCP arbitraire par tenant.** Décision commerciale, pas technique.

⚠️ **PIÈGE DE VOCABULAIRE, vécu le 2026-08-28, et tranché depuis.** La console a un menu **Tools** dans la
barre de gauche ET un onglet **Outils** DANS un agent. Julien a cherché le connecteur dans le menu et n'a rien
vu, parce qu'il vivait alors dans l'agent. Le partage est désormais explicite, et c'est lui qui l'a tranché :
le **système** (adresse, authentification, secret) se déclare dans **Tools > Connecteurs API**, une
bibliothèque du workspace où plusieurs agents puisent ; l'**appel** que tel agent a le droit de faire se
déclare dans son onglet Outils. Si la confusion revient malgré ça, la correction est de RENOMMER l'un des
deux, pas de réexpliquer.

## 🔴 À TRANCHER : une règle d'arrêt nommée `humain` fabrique deux poignées identiques (2026-08-29)

Trouvé en instruisant le correctif du bloc Question, **pas encore déclenché**, mais atteignable dès qu'un
client nomme une règle d'arrêt d'une certaine façon.

Le bloc agent dessine ses sorties en deux séries : celles que le client déclare, en `sortie:<code>`
([WorkflowBuilder.tsx](web/components/WorkflowBuilder.tsx), `sortiesDuBloc`), puis celles que la plateforme
pose toujours (`AGENT_SORTIES_RESERVEES` dans [nodeMeta.ts](web/lib/nodeMeta.ts)), dont les poignées sont
`sortie:humain`, `sortie:sans_source`, `sortie:plafond` et `sortie:echec`. Un code client valant `humain`,
`sans_source`, `plafond` ou `echec` produit donc **deux `Handle` de même identifiant**. React Flow retient le
premier (`getHandle`), donc la seconde ligne tire sa flèche depuis celle du haut, et les deux s'affichent
reliées. C'est exactement la famille du défaut corrigé le 2026-08-29, et `humain` est un nom parfaitement
naturel pour une règle d'arrêt.

`sortiesDuBloc` ne filtre que les codes vides. La liste réservée est partagée par le serveur et la console
([web/lib/partage/sorties-agent.ts](web/lib/partage/sorties-agent.ts)), avec la règle du code.

**Le choix est produit, pas technique**, d'où le report :
- soit **refuser le code à l'enregistrement** (`ficheAgentSchema` réserve les quatre noms). Propre, mais une
  fiche existante qui porte déjà `humain` ne s'enregistrerait plus, et il faudrait le dire au client ;
- soit **fusionner à l'affichage** : une règle client `humain` et la sortie réservée « Transfert à un humain »
  veulent dire la même chose, donc une seule ligne. Rien ne casse, mais la ligne du client disparaît du
  canevas sans explication ;
- soit **refuser à l'enregistrement ET absorber l'existant** à l'affichage. Le plus complet, le plus cher.

## Ouvert par la tranche 19c du bloc agent IA (2026-08-28)

**Dire à l'admin qu'une suppression de compte a éteint des outils d'agent.** Supprimer un utilisateur éteint
maintenant les outils d'agent qu'il avait mis en service (sans quoi le `delete` échouait en `23514`, cf. le
plan agent IA, tranche 19c). La réponse HTTP rend toujours `{id, deleted: true}` : seul un `console.warn`
côté serveur dit combien de réglages sont tombés. Conséquence : si un agent cesse d'envoyer un bloc après un
départ, il faut penser à chercher ce log. Renvoyer le compte dans la réponse du `DELETE` et l'afficher sur
l'écran Admin fermerait le trou. Non fait tout de suite parce que `UserMutation` est partagé avec
`setRole`/`setDisabled` et qu'aucune route de `users.ts` ne trace d'audit aujourd'hui : le faire ici seulement
serait incohérent.

**Confirmer avec Julien que `mba_envoyer_bloc` doit rester IRRÉVERSIBLE.** Déclaré tel quel en 19c (un message
parti chez un contact ne se rappelle pas, et il est facturé), donc l'agent ne peut pas envoyer un bloc tant
que l'autonomie n'est pas cochée sur cet outil. Si l'envoi de bloc doit être libre par défaut, c'est une ligne
dans `src/agent/outils-maison.ts`.

## 🆕 Ouvert par le second relevé de doc Meta du 2026-08-26 (soir)

Détail complet et citations : `docs/MBA-API-REFERENCE.md`, section « Second relevé du 2026-08-26 ».

- 🔴 **Agent Budget (`{business_manager_id}/agent_budget`), à mesurer puis à arbitrer.** Un plafond
  d'usage (jetons sur le Business Manager, ou tours d'IA **par conversation**, sur fenêtre glissante de
  1 à 30 jours) qui, une fois atteint, **arrête l'agent et bascule la conversation vers un humain** par la
  route de passation déjà configurée. C'est notre thèse produit, offerte en natif. Deux inconnues avant
  d'en faire quoi que ce soit : le 403 « not enabled for this business integration » (porte ouverte ou
  fermée pour nous ?), et le fait que cet endpoint attend le **Business Manager ID**, pas le
  `phone_number_id` de tous nos autres appels.
- 🟠 **Conversation Turns (`{entity_id}/insights/conversations/turns`).** Par tour : latence bout en bout,
  étapes `LLM_CALL` / `TOOL_CALL` avec leur statut, aperçu de la sortie du modèle, entrées et sorties des
  outils. C'est le « pourquoi l'agent a répondu ça » que notre référence listait comme définitivement
  absent. À brancher quand un agent tournera pour de vrai.
- 🟠 **`crawl_error` et `completed_no_data` : MESURER avant de coder.** Annoncés par le changelog du
  2026-08-24, absents de la page de référence ET de son export OpenAPI. Quand ils seront vus sur un appel
  réel : libeller `COMPLETED_NO_DATA` (« Exploré, rien d'exploitable », surtout pas en rouge) et afficher
  `crawl_error` **uniquement** si `crawl_status` vaut `FAILED` et que la valeur n'est pas vide (Meta le
  laisse vide pendant le crawl et sur tout crawl ayant ramené des pages).

## ⚠️ Revue du bloc Question : ce qui n'a PAS été instruit (2026-08-26)

La revue adversariale du bloc Question a rapporté **39 défauts**, chacun devant être soumis à deux sceptiques
chargés de le réfuter. **La moitié des réfutations n'a jamais tourné** (limite d'usage atteinte en cours de
route), et le décompte a écarté ces défauts-là par construction : un défaut dont AUCUN juge n'a pu se
prononcer compte comme non confirmé.

**Les 10 confirmés ont été vérifiés dans le code et corrigés** (commit `52a33b6`). Ce qui suit est la liste
de ce qui n'a été NI réfuté NI instruit, à reprendre à tête reposée. Aucun n'est bloquant à vue d'œil,
mais aucun n'a été vérifié non plus.

- **Le plafond du corps d'une liste.** J'ai retenu 4096 caractères, relevé sur la référence Cloud API que j'ai
  lue moi-même. Un relecteur affirme 1024. Non tranché : à vérifier à la source avant qu'un client écrive une
  question longue.
- **Échéance de plus de 7 jours.** Un relecteur soutient qu'elle sort du garde-fou d'unicité de parcours, donc
  que deux scénarios pourraient écrire au même contact. Plausible, jamais vérifié.
- **Reprise pendant un fil GELÉ** (repris par un humain ou par l'agent) : `resume` clot le run, là où
  `advance` refuse explicitement de le faire. Comportement hérité du bloc Attente, pas introduit ici, mais il
  prend un sens nouveau sur une question.
- **Délai remis à zéro après avoir relié « Pas de réponse »** : la sortie disparaît de l'éditeur, l'arête reste
  dans le graphe. Branche morte, invisible.
- **Le journal de conversation garde la question, pas le menu** : un opérateur qui relit un fil ne voit pas
  les choix qui ont été proposés.
- **Trous de couverture nommés** : ~~`wiring.sendQuestion` n'a aucun test~~ (fermé le 2026-10-03 : « liste ou
  texte » est exécuté par `tests/workflow-envois-bloc.test.ts`) ; la branche `question` de
  `waitBeforeSessionMessage` côté front n'est exercée par aucun cas ; rien ne
  prouve de bout en bout qu'un `row:<i>` reçu du webhook redescend jusqu'au routage.

### 🔴 Un point qui touche la base de PRODUCTION

`tests/integration/question-timeout.integration.test.ts` appelle `claimDueQuestions(50)` **sans filtre de
tenant** : il réclame donc aussi les échéances réelles d'autres espaces qui seraient dues au même instant.
Depuis le passage au BAIL, le dégât se limite à repousser leur réveil de 15 minutes (avant, la version qui
consommait l'échéance l'aurait détruite). À borner au tenant du test avant que des clients aient des
questions en vol.

## ⚠️ En attente d'une VÉRIFICATION EN VOL (2026-08-26)

Deux fonctionnalités sont livrées et déployées, mais AUCUNE n'a encore été vue fonctionner sur du vrai
trafic. Les tests prouvent que notre code émet la bonne forme, pas que Meta réagit comme attendu. Tant que
ce n'est pas fait, ne pas les compter comme acquises.

**1. L'image sur un bloc « message rapide »** (commit `f6f7be5`). La référence Meta documente les types
d'en-tête (text/video/image/document) et le fait qu'un média se donne par `id` ou par `link`, mais elle ne dit
PAS explicitement que l'en-tête est accepté sur le sous-type « boutons de réponse ». Un seul envoi réel
tranche. Trois issues possibles : le message arrive avec l'image (c'est réglé) ; Meta refuse l'envoi (le bloc
remonte son refus, et on bascule sur le lien plutôt que l'identifiant, ou sur deux messages) ; le message
arrive SANS l'image, et c'est le cas embarrassant car rien ne le signalerait.

**2. Le déclencheur « publicité » (CTWA)** (commit `bee7137`). Sur 275 corps de webhook conservés depuis
juillet, aucun ne contient `referral` ni `ctwa_clid` : personne n'a encore pointé de pub sur ce numéro.
⚠️ Le « réglage d'attribution à activer » côté WhatsApp Business n'est attesté que par un fournisseur d'API
non officielle (recherche du 2026-09-22) : la doc Cloud API ne le connaît pas. La preuve viendra de l'essai
réel du lot 3 des pubs (`docs/superpowers/specs/2026-09-22-pubs-ctwa-design.md`) : une ligne dans
`arrivees_pub`, la fiche qui porte « Pub (identifiant) », et le scénario qui part.

## À faire : renvoyer les conversions publicitaires à Meta (`ctwa_clid`)

Le déclencheur « publicité » est livré (2026-08-26) : on sait de quelle pub vient un lead et on le route vers
un scénario. Ce qui reste, et qui a une vraie valeur commerciale : **refermer la boucle d'attribution**.
`ctwa_clid` sert à renvoyer à Meta les conversions (un lead qualifié, un achat) via l'Automatic Events /
Conversions API, ce qui laisse l'algorithme optimiser la diffusion de la pub. C'est un argument de vente
concret pour un client qui fait de l'acquisition.

Deux précautions connues : `ctwa_clid` arrive parfois VIDE, et il n'est transmis que sur le premier message.
Le repli « on le retrouvera dans le payload brut » avait une DATE DE PÉREMPTION (`webhook_events` est purgée à
30 jours, migration 0093) : ✅ **c'est réglé depuis le lot 1 des pubs**, `arrivees_pub.ctwa_clid` est écrit à la
réception. Le renvoi attend la mesure du pilote (spec du 2026-09-22, § 6).

## Étanchéité des canaux : ce que le lot du 2026-08-25 a volontairement laissé

Le lot est livré (voir `AUDIT-ETANCHEITE-CANAUX-2026-08-25.md` et `.loop/etancheite-canaux.md`). Trois points
avaient été écartés sciemment ; les deux premiers sont fermés depuis le 2026-09-21 (le `channelId` est exigé
sur le rappel smsmode, et un plafond par code existant le protège : `src/http/rcs-callback.ts`). Reste :

- **Une série RCS au tableau de bord.** Les envois RCS sont sortis de la série « Service » (qui les annonçait
  comme non facturés) mais ne sont affichés nulle part ailleurs. Leur donner leur propre série, avec le coût
  smsmode en face, est le vrai correctif.

> **Le plan global vit dans `PLAN.md`.** Audit de scalabilité et lot de features séquencés ensemble,
> en 6 blocs. Ce `todo.md` reste l'historique détaillé des lots livrés et le backlog de fond.

## Ouvert par le lot « webhooks entrants » (2026-08-23)

- **Aucun appel d'un VRAI outil du marché.** L'arbre de mapping est éprouvé sur des payloads fabriqués. Ce
  que Zapier, Make ou HubSpot envoient réellement (enveloppes, tableaux imbriqués, clés à points) n'a pas été
  regardé. À faire au premier branchement client, en gardant le payload sous les yeux.
- **Pas de journal des appels.** On garde le DERNIER payload, jamais un historique (choix RGPD). Un
  intégrateur qui débogue « mon 3e appel n'a rien fait » n'a donc rien à regarder. Un journal des RÉSULTATS
  sans les corps (horodatage, contact, champs, champs refusés, scénario) serait le bon compromis, il n'est pas fait.
- **Le plafond de débit est en mémoire du process.** Comme celui de `/v1`. À plusieurs instances d'API, le
  plafond réel est multiplié par leur nombre. Sans objet aujourd'hui (une seule instance).
- **Un webhook désactivé rend 404, pas 410.** Un outil tiers ne peut donc pas distinguer « supprimé » de
  « éteint ». C'est délibéré (ne rien révéler), mais ça complique le diagnostic côté client.

## Ouvert par le lot « 5 corrections » (2026-08-21)

- **Le compteur de clics reste un compteur de TEMPLATE, pas de campagne.** Un lien ne sait pas quel envoi l'a
  porté : deux campagnes sur le même template lisent le même chiffre. Le funnel le dit sous le graphe. Le
  rendre exact demanderait un lien par destinataire (donc un template par campagne, ce que Meta ne permet
  pas) ou un paramètre dynamique dans l'URL du bouton, à évaluer.
- **Les compteurs déjà pollués ne sont pas purgés.** Les 70 clics de Meta sur `testurl` restent en base ; le
  seuil « depuis le premier envoi » les écarte à la lecture. Rien à supprimer, donc rien d'irréversible, mais
  une lecture brute de `tracked_link_clicks` reste trompeuse.
- **Aucun envoi réel n'a encore exercé la chaîne de bout en bout** : le tap de bouton (`type = 'button'`) est
  déduit du code du webhook, pas mesuré sur un vrai destinataire. À vérifier au premier envoi réel d'un
  template à boutons.
- **`buttonReplies` ne distingue pas « aucun bouton » de « zéro tap ».** `urlClicks` le fait (`null` vs `0`),
  parce que la table des liens tracés dit si le template porte un bouton URL. Rien ne dit l'équivalent pour
  les boutons de réponse rapide sans interroger Meta. L'étape n'apparaît donc qu'à partir d'un tap. Choix
  assumé : mieux vaut une étape absente qu'une étape à zéro qui accuse les destinataires.
- **Les messages d'erreur venus du SERVEUR restent en français**, dans les deux langues. `http.ts` ne traduit
  que ses deux replis ; `body.error` est rédigé côté API et passe tel quel. Le vrai correctif serait un code
  d'erreur stable traduit côté front, à faire si un client anglophone arrive.
- **Le motif d'un refus Meta n'est pas récupéré** : `list()` ne demande pas le champ. L'écran renvoie donc à
  la liste des templates au lieu de l'expliquer. À faire si le cas devient fréquent.
- **`ENCRYPTION_KEY` manque au `.env` local** : 6 tests d'intégration de `email-account-store` échouent chez
  moi pour cette seule raison. Sans effet sur la production, mais la suite d'intégration n'est pas verte à
  100 % en local tant que la clé n'y est pas.

## 🔴 MBA : ce qui reste après le chantier « paramètres d'activation » (livré le 2026-08-21)

**Le chantier est DÉPLOYÉ** (écran Activation, migration 0067, règle du texte libre, abonnement webhook).
Dossier complet dans `.loop/mba-parametres-activation.md`. Ne restent que les deux points ci-dessous, dont
le premier ne dépend pas de nous.

### Ce qui reste à faire, dans l'ordre
1. 🔴 **BLOQUÉ PAR LE MOYEN DE PAIEMENT** : provoquer un VRAI transfert en conversation WhatsApp réelle.
   Sans moyen de paiement rattaché au compte, aucun message WhatsApp n'atteint l'agent : le bac à sable
   (`agent_test`, onglet « Tester ») est le SEUL canal. Rien à tenter d'ici là, ce n'est pas un manque de
   notre côté. Le jour où c'est rattaché : envoyer « je veux parler à un conseiller » au
   `+33 5 25 68 03 01` (`phone_number_id=1305301719324792`, WABA `1067000669256166`) et regarder si l'on
   reçoit `messaging_handovers`, sous quelle forme, si la suite bascule de `standby` vers `messages`, et si
   l'écho du message de transfert arrive. Puis corriger `ownerFromHandover` (`src/webhooks/handover.ts`),
   dont la lecture est DEVINÉE et probablement INVERSÉE. Le module journalise déjà tout payload reçu
   (`handover_recu`, `standby_echo`) : la trace sera là.
   ✅ **FAIT le 2026-09-10 au soir, sur le `+33 5 25 68 02 50` et non sur l'autre numéro.** Réponses aux
   quatre questions, toutes mesurées : on reçoit bien `messaging_handovers` ; la suite bascule bien de
   `standby` vers `messages` ; l'écho du message de transfert arrive. **Et « probablement INVERSÉE » était
   juste** : le repli « le texte contient `business_agent` » lisait `previous_owner_app_role`, donc le
   détenteur PRÉCÉDENT, et concluait l'inverse. Deux autres défauts sont tombés avec :
   `recipient` est un OBJET (le client vit dans `sender.phone_number`), et un `messaging_handovers` n'a
   AUCUN `metadata` (le numéro business vit dans `recipient.phone_number_id`).
   🔴 **CE QUI A DÉBLOQUÉ L'ATTENTE N'ÉTAIT PAS LE NUMÉRO, C'ÉTAIT UN RÉGLAGE** : `messaging_handovers` ne
   se déclenche QUE si le bloc `handoff` est configuré chez Meta, et il valait `null`. On a attendu des
   semaines un événement qu'aucun numéro n'aurait envoyé. Forme réelle et tests : `tests/handover-reel.test.ts`.
   ✅ L'abonnement webhook, lui, est FAIT (2026-08-21) : `messages`, `standby` et `messaging_handovers` sont
   souscrits sur l'app. Ce n'est donc plus un prérequis manquant.
2. 🔲 **La pastille « quelqu'un a besoin d'aide »** dans l'inbox. Demande une donnée NOUVELLE : `app_human` ne
   distingue pas « escaladé, personne ne s'en occupe » de « un opérateur a répondu », donc la pastille ne
   pourrait jamais s'éteindre. Et le balayage de reprise rebascule après le délai même si personne n'a rien
   fait : une demande d'aide peut donc s'éteindre toute seule. À ne faire qu'APRÈS le point 1.
3. 🔲 **Le texte lu par le client hors horaires** reste celui de Meta. Nous ne l'écrivons pas encore
   (`message` + `message_selection: CUSTOM`), parce que le comportement réel de ces deux champs n'a pas été
   mesuré. À traiter avec le point 1, sur le même test réel.

### Faits à ne pas re-chercher
- `handoff` a **trois** champs : `enabled`, `message`, `message_selection` (DEFAULT/AGENT/CUSTOM).
  🔴 `enabled` **n'active pas** le passage de main, il décide si l'agent LÂCHE le fil après l'avoir annoncé.
- « Je veux parler à un conseiller » -> `handoff_reason: customer_request`, **déjà mesuré** sur notre numéro
  de test. Le déclencheur est natif, rien à câbler.
- **Deux interrupteurs MBA** : `mba_enabled` (Accueil) ne fait PAS répondre l'agent, c'est le **rollout**
  (MBA > Vue d'ensemble) qui le fait. Asymétrique : `false` coupe TOUTES les conversations, `true` ne reprend
  que les nouvelles.
- Sur le WABA de test, **deux** apps sont abonnées : la nôtre et « Business Agent » de Meta. `subscribed_apps`
  liste les APPS, pas les CHAMPS ; les champs se lisent sur `{app_id}/subscriptions` (jeton d'application).
- ❌ Une skill = trois champs de TEXTE chez Meta. Elle ne produit aucun effet chez nous, elle ne fait
  qu'influencer le modèle. Ne jamais la vendre comme un transfert garanti.

## 🔲 CI rouge par intermittence : `inbox-envoi-scenario` et `campaign-carousel-preview` (mesuré 2026-08-21)

**Ce n'est pas une régression** : mesuré sur 5 exécutions, les échecs CHANGENT de test d'une fois sur l'autre,
et les deux fichiers passent **25/25** et **6/6** en isolation, y compris avec 4 workers.

| Exécution | Échecs |
|---|---|
| local (20/08 au soir) | aucun, 192/192 |
| CI | campaign-carousel |
| CI (rerun, même commit) | campaign-carousel + inbox-envoi-scenario |
| local | campaign-carousel + inbox-envoi-scenario |
| local | inbox-envoi-scenario seul, sur un AUTRE test du fichier |
| local (23/08, suite complète) | inbox-envoi-scenario seul, « fenêtre FERMÉE » |
| local (23/08, suite complète, rerun) | aucun, 246/246 |
| local (23/08, fichier seul, 3 fois) | aucun, 5/5 à chaque fois |

**Point commun constant** : le chargement de la liste des SCÉNARIOS (`wfSelect`, `scenario-select`), qui
attend workflows ET templates puis filtre par éligibilité. Ce sont les deux écrans les plus lourds de la suite.

**Cause** : contention. 4 workers partagent UN serveur Next (`playwright.config.ts`), et le budget du TEST
(30 s par défaut) est mangé par le chargement de l'écran avant que l'assertion commence.
`campaign-carousel-preview` a déjà reçu 90 s pour cette raison exacte ; `inbox-envoi-scenario` est resté à 30 s
alors que son `ouvrirPanneau` réessaie déjà pendant 20 s.

**Deux pistes, dans cet ordre :**
1. Aligner le budget de `inbox-envoi-scenario` sur les 90 s de son jumeau. Ce n'est PAS affaiblir un test :
   les assertions ne bougent pas, on rend seulement au test le temps que la contention lui prend.
2. 🔴 Un échec reste INEXPLIQUÉ par la contention : en CI, `carousel-cards` et « Séjour à Nice » étaient
   visibles mais « Séjour à Lyon » **absent du DOM** (`element(s) not found`, pas un timeout). Les deux cartes
   viennent pourtant du même `.map()`. À creuser avec un trace Playwright : la CI n'uploade aucun artefact
   aujourd'hui, l'ajouter est le prérequis pour diagnostiquer au lieu de deviner.

⚠️ Ne PAS « corriger » en rallongeant encore les attentes internes : ça a déjà été fait deux fois et n'a pas tenu.

## 🔲 Bornes de journée : les mesures filtrent en UTC, l'écran raisonne en heure locale (2026-08-21)

`countByNode` (`src/workflow/node-events.pg.ts`) compare `at >= $3::date and at < ($4::date + interval '1 day')`.
Les bornes sont donc interprétées en UTC, alors que l'utilisateur choisit « aujourd'hui » dans SON fuseau.
L'été, deux heures d'événements changent de journée : un clic de 23 h 30 à Paris est compté le lendemain.

**Comment c'est apparu** : un test d'intégration a échoué en CI à 00 h 05 heure de Paris, sur un commit qui
n'y touchait pas (vérifié en relançant la CI du commit précédent, qui a échoué au même endroit). Le test a été
rendu insensible au fuseau ; le décalage de fond, lui, est toujours là.

**À décider** : soit les bornes sont converties dans le fuseau du tenant (`tenant_settings.timezone`, déjà
lu ailleurs), soit on assume l'UTC et on le dit à l'écran. Aujourd'hui ce n'est ni l'un ni l'autre.
Concerne les mesures par bloc, et probablement les autres agrégats datés d'Analytics : à vérifier ensemble.

## Ouvert au 2026-08-20 (traçage des liens + statut manager)

- ✅ **TRANCHÉ le 2026-09-14 : un MANAGER consulte les écrans de conformité.** Julien : « ouvre la console aux
  managers sur les écrans de conformité ». Il atteint désormais Sécurité (accueil, Consentement, IA, Audit
  trails, Journal des erreurs) en plus de l'Inbox, et **il ne règle rien** : brancher un connecteur sur le
  consentement ou changer la politique d'annonce d'IA restent des décisions de la marque, refusées côté
  serveur ET masquées côté écran. Consulter et décider ne sont pas le même geste.
  ⚠️ **La liste vit dans `web/lib/nav.ts` (`ECRANS_ENCADREMENT`), et deux choses en dérivent** : la garde
  d'accès de la console et le FILTRAGE du menu. Les écrire séparément reproduirait le défaut que la revue du
  chantier 6 a trouvé dans l'autre sens : une garde serveur qui nomme `manager` pendant que la console ne
  l'y mène jamais.
  ⚠️ **Le reste des prérogatives d'un manager n'est toujours pas décidé** : campagnes, contacts, scénarios,
  réglages. Ça se décide écriture par écriture, comme avant.
- 🔲 **Premier test RÉEL du traçage des liens, de bout en bout.** La redirection est vérifiée en prod (302 +
  clic compté) et la substitution est vérifiée en test contre un faux Meta, mais **personne n'a encore créé un
  template avec un lien depuis la console**. Le maillon création -> approbation Meta -> envoi -> clic ->
  compteur n'a jamais été exercé en vrai.
- 🔲 **Nettoyer `test_lien_redir_a` et `test_lien_redir_b`** sur le WABA de test (« AuxR M le Bus MBA test »).
  Le token sait créer un template mais **pas le supprimer** sur ce compte (« Need permission on either
  WhatsApp Business Account or owner/shared business », par l'arête WABA comme par l'id). À retirer depuis
  Business Manager.
- 🔲 **Attribution par personne des clics** (reportée, pas abandonnée) : demanderait un suffixe fourni à
  l'envoi, donc un composant de bouton sur les quatre chemins d'envoi. Le lien de base ne changerait pas, les
  templates déjà approuvés n'auraient pas à être resoumis. **Julien n'en veut pas pour l'instant** : il veut
  un comptage global.
- ❌ **HORS PÉRIMÈTRE, tranché le 2026-08-20** : les liens écrits dans le **CORPS** d'un message ne sont pas
  traçables. Seuls les **boutons** le sont. WhatsApp va chercher lui-même les liens du corps pour en afficher
  l'aperçu, un compteur y compterait des robots plutôt que des humains. Décision de Julien, ne pas rouvrir
  sans qu'il le demande.

## Les deux audits de scalabilité : lequel fait foi

⚠️ **`AUDIT-SCALE-2026-08-25.md` succède à celui de juillet et le supplante.** Quand les deux se recouvrent,
celui d’août tranche : il re-statue les bloquants de juillet avec des mesures fraîches. Ce qui reste
ACTIONNABLE des deux est en tête de ce fichier (section « Audit de scalabilité du 2026-08-25 ») et dans
`PLAN.md`, dont les états ont été vérifiés item par item le 2026-08-29.

Des trois « bloquants mécaniques » de juillet, deux sont corrigés (le token Meta par tenant, le budget de
connexions Postgres) ; le troisième, un seul numéro par tenant, est `PLAN.md 5.4`.

## Plan des boucles feature-loop (ordre)

Fait ✅ : UI (login, contacts/import, campagnes) + auth JWT/RBAC + déployé **LIVE** sur
`mba.messagingme.app` (1er envoi WhatsApp réel le 2026-07-06, numéro Zadarma).

## Programme 16 features (2026-07-16) : lots restants

Lots A-E LIVE (cf `docs/JOURNAL-TECHNIQUE.md` (l archive)). Restent, dans l'ordre recommandé :
- **HubSpot import (#14, parké)** = **3e bouton de source** de campagne (le socle source-picker est prêt, il ne
  reste que la source HubSpot) : importer une liste HubSpot comme destinataires. Multi-repo : scope
  `crm.lists.read` sur l'app mm-hubspot + RE-CONSENTEMENT du portail cobaye (action Julien), client lists + route
  service-à-service côté mm-hubspot, proxy + réutilisation `importContacts()` côté mba, opt-in JAMAIS posé à
  'opted_in' par défaut (conformité). + (todo #5-tail) proposer les internal names HubSpot dans les sélecteurs.
- **Analytics palier L (suite #8)** : tracker les erreurs des envois Inbox/Workflow (colonnes d'erreur sur
  `conversation_messages` + toucher le handler de statuts webhook EN PROD, risqué → à froid).

## Décisions API/HubSpot tranchées (2026-07-17) -> paliers restants

Cf `~/messagingme-pilot/docs/CADRAGE-MBA-API-CONTENU-HUBSPOT.md` (D-1..D-10 validées par Julien). Paliers :
- ✅ **Palier 3 (Phase A+B) : API publique v1 : FAIT (2026-07-17)** : clés d'API (`api_keys`, scopes
  contacts:write/sends:create, rôle synthétique 'api'), résolveur code+nom (409 ambigu), `POST /v1/contacts`
  (+ batch), `POST /v1/sends` (scénario + template, `Idempotency-Key` obligatoire + claim atomique, rapport
  skipped détaillé, upsert-then-send), `GET /v1/sends/:id`, CRUD clés admin. Migration 0035. Cf
  `.loop/palier3-api.md`. Reviewer sécurité : 🔴 double-envoi (idempotence libérée post-enqueue) trouvé + corrigé.
  - ✅ **Phase B2 : cible node : FAITE (2026-07-18)** : `WorkflowExecutor.startFromNode` (garde 24 h de `start`
    conservée intacte), `PgInboxStore.getWindowOpenByWaIds` (fenêtre en lot, 1 requête), `Campaign.startNodeId`
    de bout en bout, branche `startWorkflowFromNode` du moteur, `POST /v1/sends` accepte `{node:'nod_...'}`.
    Hors fenêtre -> `skipped:{reason:'out_of_window'}`, jamais d'envoi. `createMissing` forcé à false et `params`
    refusé (400) sur cette cible. Aucune migration (0035 portait déjà la colonne). Reviewer PASS.
    Cf `.loop/palier3-b2-et-robustesse.md`.
  - ✅ 🟡 **follow-up enqueue : FAIT (2026-07-18)** : retry borné (3 tentatives, backoff 100/300 ms) au lieu d'un
    sweeper. Motif : un sweeper qui ré-enfilerait les campagnes `draft` relancerait aussi les brouillons créés à
    la main dans l'UI et jamais lancés volontairement (= envois non désirés). L'idempotence reste scellée
    inconditionnellement sur tous les chemins.
  - 🟡 **runs de workflow orphelins** (reviewer 2026-07-18, pré-existant, rendu probable par la cible node) :
    `PgWorkflowRunStore.findWaitingByWaId` prend le run `waiting` le plus RÉCENT. Un contact qui avait déjà un run
    en attente (campagne scénario) et à qui on envoie un bloc se retrouve avec 2 runs : le 2e avance et se
    termine, puis une réponse ultérieure réveille le PREMIER et envoie un message que personne n'a demandé.
    Correctif proposé : dans `PgWorkflowRunStore.start`, clore les runs `waiting` du même (tenant, wa_id) avant
    l'insert (l'index partiel `workflow_runs_waiting_idx` couvre déjà l'écriture). Change la sémantique de cycle
    de vie des runs pour TOUTES les campagnes -> décision Julien avant de le faire.
  - 🟡 **`phoneNumberId` ignoré à l'envoi workflow** (reviewer 2026-07-18) : `/v1/sends` valide le numéro et le
    persiste sur la campagne, mais `worker.ts` (sendTemplate/sendQuickMessage/sendFlow du workflow) résout le
    numéro via `getTenantPhoneNumberId` = le PREMIER numéro du tenant. Zéro impact avec un seul numéro ; au 2e,
    un appel API explicite partirait du mauvais expéditeur en silence. Correctif : passer `campaign.phoneNumberId`
    jusqu'aux callbacks de l'executor.
  - 🟡 **intégration `queue.integration.test.ts`** : échoue en EMAXCONNSESSION (pooler Supabase plafonné à 15
    sessions, partagées avec la prod mba-api/mba-worker). `fileParallelism: false` a réglé les 5 autres fichiers
    (17 -> 60 tests verts). Reste à borner les pools de ce test précis, ou à le pointer sur une autre base.
- 🔶 **Palier 4 : import listes HubSpot (Phase 0+1 FAITES 2026-07-18)** : toggle self-serve + re-consentement
  ciblé (`optional_scope=crm.lists.read`, mécanisme natif HubSpot, ne touche pas les autres portails). Phase 0
  (connecteur mm-hubspot) : client Lists (search/memberships/batch-read borné 5000), OAuth optional_scope +
  granted_scopes + garde anti-hijack, route service signée `/service/lists[/contacts]`. Phase 1 (mba) : toggle
  `hubspot_lists_enabled`, proxy signé, `importHubspotList` (opt-in JAMAIS opted_in, garanti au niveau du type,
  tag `HubSpot: <nom>`). Migrations 0007 (mmhs) + 0036 (mba). Reviewer cross-repo PASS. Cf
  `~/mm-hubspot/.loop/palier4-lists-connecteur.md`.
  - ✅ **Phase 2 (UI mba) FAITE (2026-07-18)** : toggle « Campagnes via données HubSpot » + CTA re-consentement
    sur /accueil (dans le bloc portail connecté), 3e bouton de source de campagne activé + composant
    HubspotListImport (liste -> sélection -> import, tag serveur source de vérité). Reviewer logique PASS (2 🔴
    corrigés : mismatch de tag, getSettings dans Promise.all). **RESTE Phase 3 (Julien)** : re-consentement réel du
    portail cobaye 139615673 + import de test.
  - ✅ 🟡 (a) **`searchLists` paginé : FAIT (2026-07-18)** : boucle par `offset`, arrêt sur `hasMore=false`,
    `total` atteint, page vide, borne 500 listes ET borne dure d'itérations, chaque troncature loguée.
  - ✅ 🟡 (b) **`/service/*` fermé au public : FAIT (2026-07-18)** : `advanced_config` sur le proxy host NPM 22
    (`mm-hubspot.messagingme.app`), `location ^~ /service/ { return 404; }`. mba appelle le connecteur en INTERNE
    (`HUBSPOT_SERVICE_URL=http://mm-hubspot-api:8096`), donc sans passer par NPM. Vérifié après bascule : public
    `/service/lists` -> 404, `/health` -> 200, `/ingest` -> 401 (inchangé), interne `/service/lists` -> 401
    (vivant, signature exigée).
- **Palier 5 : échelle d'autonomie HubSpot (4 niveaux)** : curseur sur le dashboard (N1 suggère, N2 actions
  sûres, N3 Deal auto, N4 autonome), seuil de confiance interne calibré par niveau (D-8/D-9/D-10). 5a = N1-2 +
  curseur + setter `autonomy_level` ; 5b = N3 (Deal auto) après mesure.
- **Drop différés** : rien (0030 a droppé `workflows.status` ; codes = additifs).

## Suites des revues Automation (2026-08-03) : identifiées, NON traitées

Trois points relevés par les revues adversariales des lots E/E.2/F, jugés non bloquants et laissés de côté.
Chacun est un compromis assumé, pas un oubli.

- **Pas de sweeper des parcours en attente.** Un parcours qu'un contact ne fait jamais avancer reste « en
  attente » indéfiniment. Aujourd'hui une automation l'ignore au bout de 7 jours (fenêtre d'âge), ce qui
  débloque le contact, mais la ligne reste en base. Un balayage qui les clôt proprement serait plus sain.
- **Le numéro qui teste un scénario compte dans la statistique Contacts.** Les messages du test sont bien
  exclus des chiffres et de l'analyse, mais la fiche contact créée par le test, elle, est comptée comme
  n'importe quel contact. L'écran de test le dit, ce n'est donc pas un mensonge, juste une imprécision.
- **Le signal « nouveau contact » ne survit pas à un rejeu du webhook.** Si le traitement d'un message échoue
  après la création de la fiche et qu'il est rejoué, le contact n'est plus « nouveau » : un déclencheur
  « nouveau contact » ne partira pas pour lui. Le rendre infaillible imposerait une requête de comptage sur
  chaque message entrant, prix jugé trop élevé pour un cas qui suppose déjà un incident.

## Chantier OTP + étapes de deal HubSpot (ouvert le 2026-08-16)

Contexte et gotchas : `docs/JOURNAL-TECHNIQUE.md` (l archive). ⚠️ Le numéro des migrations se lit par `npm run migrations`, il ne s'écrit nulle part : cette ligne a annoncé « 0059 » pendant trente migrations.

- 🔴 **Le pilote OTP, avant toute construction.** Répondeur Zadarma sur un numéro DÉDIÉ, un OTP déclenché, et
  on regarde si Meta dicte son code à une machine ou raccroche. Aucun retour d'expérience publié : c'est la
  seule question qui décide si le full-auto vit. Ne jamais utiliser un numéro qui sert Odalys, EDHEC ou Gan
  Prévoyance : une écriture de routage les couperait.
- **Le dossier d'identité (KYC) par numéro français** : un seul dossier au nom de la société, réutilisable, ou
  un par client final ? La deuxième réponse ramène le geste manuel par la porte juridique et touche le modèle,
  pas le code. À trancher AVANT d'industrialiser.
- **Réserve de numéros en base** (migration 0056) : quel numéro est alloué à quel embarquement, et son état.
- **Route + écran qui affiche le code en direct.** Sert dans les DEUX scénarios : c'est l'affichage du repli
  assisté si le full-auto meurt, et le suivi de la capture s'il vit. Avec un bouton « renvoyer le code ».
- 🟡 **L'aperçu de template n'affiche pas le visuel d'en-tête.** `web/components/TemplatePreview.tsx` ne
  transmet pas la prop `header` que `WhatsAppPreview` accepte pourtant déjà. Purement cosmétique (l'envoi, lui,
  joint bien le visuel depuis le 2026-08-17), mais ça donne un aperçu qui ne ressemble pas au message reçu.

## Suite de l'audit anti-slop (2026-08-18) : 1 item sur 57

Les 6 rouges et 50 des 51 jaunes sont corrigés et déployés (cf. `AUDIT-ANTI-SLOP-2026-08-18.md`). Ne reste que celui-ci, laissé
volontairement à l'arbitrage de Julien.

- 🟡 **Découper `web/lib/api.ts`** (1325 lignes, 203 exports, une quinzaine de domaines) par domaine dans
  `web/lib/api/`, derrière un barrel qui re-exporte tout (aucun import appelant ne change). Le repo pratique
  déjà l'extraction avec shim de re-export (`contact-filters`, `field-kinds`). Mécanique, mais ça brasse tous
  les imports du front, d'où l'arrêt : à faire dans un lot dédié, pas en fin de session. ⚠️ Reporter le
  `'use client'` de tête dans les modules qui touchent `session`/`window`.

## MBA ouvert sur la France (2026-08-18) : ce que la doc fraîche impose d'instruire

Contexte : `agent_eligibility` renvoie `is_eligible:true` sur `+33 5 25 68 03 01` (ToS acceptées par Julien),
et Meta a modifié 6 pages entre le 11 et le 15 août dont une page `changelog` neuve. Relevé complet :
`docs/MBA-API-REFERENCE.md` § « Ce qui a changé chez Meta ». Rien n'est cassé, rien n'est branché.

- 🔴 **Relever le nom exact des deux nouveaux champs de `handoff`** (« release thread control after sending a
  handoff message » et « source du message : CUSTOM / AGENT / DEFAULT »). Leur description est documentée,
  pas leur nom : il faut le lire dans le rendu de la page ou le déduire d'un GET une fois un handoff
  configuré. Ne pas coder dessus avant.
- 🔴 **Le read-modify-write de `settings` doit repasser les clés inconnues telles quelles.** La ressource est
  en remplacement complet ; un modèle typé fermé (Zod ou interface qui ne connaît que `enabled`/`message`)
  effacerait `never_say_phrases` et les champs de handoff au premier PUT, sans que personne l'ait demandé.
- 🟠 **Dire au client qu'un moyen de paiement conditionne la LIVRAISON**, pas seulement l'activation :
  « messages are not delivered unless your Business Agent account has a payment method attached ». Rien ne le
  signale côté console aujourd'hui.
- 🟠 **Lire les deux pages Meta jamais transcrites** : `agent-insights` (quelles sources de connaissance et
  quelles skills ont servi à répondre, utile pour expliquer une réponse à un client) et `capabilities`. Elles
  sont désormais dans la veille.
- 🟡 **Modèle de coût** : les messages MBA ont un régime tarifaire propre (grille « non-template messages »),
  que notre estimation par catégorie de template ne couvre pas.
- 🟢 **`agent_test` ne facture pas les jetons** (« Tokens consumed while testing through this endpoint are not
  billed »), écrit deux fois dans la page : la QA peut s'appuyer dessus sans compter.

## Post-live : prochaines actions

- 🟡 **Aucun outil de rejeu de la file d échecs (DLQ).** Un job en échec part dans `<file>-dlq`, que RIEN ne
  consomme : il y reste indéfiniment. Un message entrant y dort depuis le 2026-08-17. Une commande `/ops` qui
  liste et rejoue une entrée éviterait de perdre de la donnée à chaque incident de schéma.
- 🟡 **Une file sans consommateur devrait CRIER.** Le worker annonce `[inerte]` au démarrage quand une
  fonctionnalité n est pas configurée, mais personne ne lit cette ligne. Une alerte (Telegram, comme
  l error-tracking) au démarrage d une file inerte aurait économisé une journée sur le déclencheur HubSpot.

- **Template `mba_console_test`** (id `1507311428074574`, PENDING) : template de test créé pour prouver
  la feature. Supprimable depuis l'onglet Templates quand tu veux.
- **Onboarding client (Embedded Signup)** : Facebook Login for Business (config_id) → bouton ES +
  échange de token BISU côté backend → **Access Verification (Tech Provider)** + **App Review**
  (Advanced Access sur les perms WhatsApp, screencast par permission). Ni l'un ni l'autre requis
  pour NOTRE propre numéro (rôle sur l'app), mais requis pour brancher les WABA de clients.

## Dette Feature 2 : Admin + RBAC (revue adversariale 2026-07-10)

RBAC posé : rôles `admin`/`agent`, agent = inbox uniquement (garde serveur `makeRequireRole`
sur tous les groupes sauf inbox + templates GET, source de vérité), onglet Admin (liste users,
créer un agent, changer un rôle). Corrigé à la revue : 🔴 templates GET remis en `requireAuth`
(l'inbox agent en dépend) ; invariant « ≥1 admin/tenant » forcé EN BASE dans `setRole` (refus
`last_admin` -> 409) ; tests agent->403 ajoutés sur contacts/import. Résidus non bloquants :

- 🟡 **Oracle d'existence d'email cross-tenant** : POST /users renvoie 409 si l'email existe DÉJÀ
  ailleurs (index unique GLOBAL `lower(email)`, migration 0010). Un admin peut ainsi sonder si un
  email est déjà un compte console d'un autre tenant (fuite limitée à l'existence, message générique,
  pas de PII ni de tenant révélé). Conséquence assumée du design « un email = un compte global ».
  Fermer l'oracle imposerait de repasser à l'unicité par tenant + login scopé au tenant (changement
  de schéma qui touche le login) -> à trancher côté produit, pas en aveugle.
- 🟡 **Course théorique zéro-admin** : deux rétrogradations croisées simultanées (READ COMMITTED)
  pourraient toutes deux voir count>1. Négligeable (2 admins à la milliseconde). Fermer via
  transaction + `SELECT ... FOR UPDATE` si on ajoute un jour token_version.

## Suites de la revue Loops 3-5

- 🟡 **quality getRating** : lu à chaque destinataire (point-query PK). Mémoïser (TTL court) si la
  volumétrie l'exige. Dominé par l'appel Meta aujourd'hui -> laissé tel quel.

## Raffinement invariant admin (lot 6 P3, non bloquant)

Les sous-requêtes « ≥1 admin actif » de `PgUserStore.setRole/setDisabled/deleteUser` comptent
`role='admin' and disabled_at is null` SANS exclure les comptes **pending** (password_hash null, invitation non
acceptée). Non exploitable (self-block + un pending ne peut pas s'authentifier), mais correctness-of-intent :
ajouter `and password_hash is not null` aux 3 sous-requêtes pour qu'un admin invité jamais activé ne compte pas
comme « admin actif ». Défense en profondeur, à faire à froid (touche du SQL d'invariant sécurité).

## Vérifier l'identité BSUID au 1er trafic réel (lot 4)

L'envoi route déjà un BSUID en `recipient` (vs `to` pour un numéro) via `messagingTarget`, et l'inbound
auto-crée les fiches (numéro OU BSUID). Mais **aucun contact BSUID n'existe encore** (le BSUID post-octobre
n'a pas commencé à remonter). Au 1er BSUID réel : (1) confirmer le format Meta et l'heuristique
`classifyWaId` (7-15 chiffres = numéro, sinon BSUID) ; (2) vérifier qu'un template part bien via `recipient`
et est délivré ; (3) vérifier que la fiche auto-créée + le matching merge/tag/conversation collent au format
réel. Cf `documentation.md §Identité`.

## Suites builder Lot 5 : node à sorties par bouton (V2, non bloquant)

Signalés à la revue Phase 3 (sous le seuil de confiance, défense en profondeur) :
- **Snapshot des boutons figé** : le node template mémorise `templateButtons` à la sélection. Si on ÉDITE
  ensuite le template (réordonner/renommer les boutons) sans ré-ouvrir le node, le workflow garde l'ancien
  ordre -> un bouton pourrait brancher vers la mauvaise cible (le payload `btn:<i>` reste posé sur l'index i).
  Fix possible : re-fetch les boutons courants du template à l'exécution, ou invalider/re-valider le node quand
  le template change. Conditionnel (édition après câblage), pas bloquant.
- **Arêtes orphelines à la re-sélection** : changer le template d'un node déjà câblé ne purge pas les arêtes des
  anciens `sourceHandle` disparus ; combiné au repli `nextNode` (1re arête), une arête morte pourrait être
  choisie. Fix : purger les arêtes du node dont le `sourceHandle` n'existe plus au changement de template.
  ⚠️ Même famille (relecture du 2026-11-16) : un bloc PARTI sans offrir de choix (template sans bouton, agent de Meta
  répondeur) continue par `nextNode` ; une arête `btn:<i>` restée après le retrait des boutons serait suivie. Piste :
  `nextNodeSansHandle` pour tout bloc qui continue, après vérification du message rapide sans bouton.

## Suites builder Lot 3 (V2, non bloquant)

- **Branche par bouton quick-reply** : PB2 avance aujourd'hui sur N'IMPORTE QUELLE réponse inbound. Pour un
  vrai arbre (bouton A -> bloc X, bouton B -> bloc Y), mapper les arêtes sortantes d'un bloc template sur ses
  boutons (`sourceHandle` déjà prévu dans le modèle de graphe). À faire quand un scénario réel le réclame.
- **Livraison/lecture des campagnes workflow** : message_id synthétique `wf-<id>` -> le funnel affiche
  delivered/read/replied = 0 pour ces campagnes. Câbler un vrai suivi imposerait de relier le wamid du 1er
  template envoyé par le workflow au destinataire de campagne. Limitation V1 assumée.

## Décisions ouvertes

- **OTP post-octobre** : espérer un équivalent WABA-only en ES v4 ; sinon construire le
  fallback « copy-paste assisté ». Solution Partner écarté (hors de portée court terme).
- **Vertical de notre WABA** vs les 5 verticaux MBA : trancher via `agent_eligibility`
  post-ToS.
- **PaaS** : point de décision à l'entrée Phase 3 (Fly.io Paris / Railway EU, critère RGPD).

## Dette de la revue Loops 1-2

- 🟢 **parse.ts** : VÉRIFIÉ, pas de double-comptage. Chaque sous-événement a une `dedupKey`
  distincte par source (rien ne collapse) ; messages+statuses arrivent sous le même `field:messages`
  donc le routage par tableau est le bon choix (gater par `field` serait fragile aux versions Meta).
- ⏸️ **`webhook_events` renommage `meta_message_id` -> `dedup_key`** : décision de NE PAS le faire.
  Renommer une colonne sur le chemin chaud du webhook (coordination migration+déploiement, fenêtre
  d'échec d'insert) pour un gain purement cosmétique n'en vaut pas le risque ; la couche appli
  utilise déjà `dedupKey` et la colonne est documentée. `tenant_id`/`waba_id` : prématuré tant
  qu'aucun consommateur analytique n'existe (colonnes vides = spéculatif).
- ⏸️ **`processed_at`/`error`** : sémantique à trancher (log brut d'ingestion vs statut de
  traitement réel). Décision produit, pas un bug.

## Raffinements notés

- ⏸️ **Loop 3 / slugify** : deux labels distincts -> même key = fusion (1er gagne) + warning.
  Décision : on GARDE ce comportement. Disambiguer en `ville_2` casserait silencieusement le mapping
  des variables de template (l'utilisateur mappe sur `ville`). Le warning est le bon compromis.
- 🟡 **Loop 5 / état `queued`** : la route `run` enqueue sans état intermédiaire visible (reste
  `draft` jusqu'à `running`). Une future UI voudra peut-être un `queued`. Décision produit.
- 🟡 **Loop 5 / quality rating** : `PgQualityProvider` lit `phone_numbers.quality_rating` (défaut
  UNKNOWN). Câbler l'alimentation par webhook `phone_number_quality_update` (feature, pas un bug).

## À durcir / suites (2026-07-15)

- ⚠️ **Variables de template non contiguës** (`{{1}}` + `{{3}}` sans `{{2}}`) : le front compte les positions distinctes
  (Set) alors que le backend attend 1..N contigu -> désalignement possible. Pré-existant (mode direct), pas introduit
  ce lot ; à corriger si un template non contigu apparaît.

## Suites Embedded Signup / i18n (2026-07-16)

- 🔄 **Refresh du business token ES (60 j)** : le token BISU par-client expire à 60 j. Aujourd'hui il ne sert qu'à
  l'onboarding (subscribe webhooks), donc son expiration est sans impact. **Quand on enverra les campagnes avec le
  token PAR-CLIENT** (au lieu du `META_ACCESS_TOKEN` global), câbler le refresh + l'alerting d'expiration.
- 📤 **Envoi via le token par-client** : le worker envoie aujourd'hui avec le token global (marche pour NOTRE numéro).
  Pour de vrais clients onboardés, router l'envoi/les lectures sur le business token du WABA du client.
- 🗑️ **Supprimer le compte de test reviewer** `meta-review@messagingme.app` (admin Demo) **après approbation** de
  l'App Review Meta. Le garder tant que la review n'est pas passée (Meta peut re-tester).
- 🌐 **i18n** : spot-check des chaînes visibles restées en français en mode EN (build vert + grep « aucune valeur
  backend traduite » OK, mais quelques chaînes rares ont pu être oubliées). Corriger au fil des retours de Julien.

## Bugs connus

- 🟡 **`web/e2e/inbox-envoi-scenario.spec.ts` est INSTABLE sous charge parallèle** (constaté deux fois le
  2026-09-02, sur deux tests DIFFÉRENTS du même fichier). Il passe 10 sur 10 en isolation et 5 sur 5 en
  répétition ciblée ; il tombe environ une fois sur trois quand les 417 e2e tournent à quatre workers.
  Son helper `ouvrirPanneau` porte déjà un `toPass({ timeout: 20_000 })`, donc son auteur le savait fragile :
  le panneau met parfois plus de 20 s à s'ouvrir quand la machine est chargée.
  ⚠️ **Ne PAS le rendre plus tolérant pour le faire taire** : il finirait par ne plus rien prouver. La bonne
  piste est de comprendre CE QUI met 20 s (probablement une attente réseau simulée qui n'est pas encore
  installée quand le clic part), pas de relever le délai. En attendant, une CI rouge sur ce fichier seul se
  relance.

## Chaîne WhatsApp (Channels Me), avant la mise en service

⚠️ **Cette section a affirmé « le front n'est PAS fait » jusqu'au 2026-09-07 au soir**, alors que les écrans
Chaîne étaient livrés, testés de bout en bout et servis en production. Un paragraphe qui décrit un ÉTAT
vieillit sans prévenir : il est réécrit ici pour ne dire que ce qui RESTE à faire.

**Livré et en service** (migrations 0114 et 0116, signeur, client, trois stores, moteur, routes, écran Chaîne
complet : composeur avec mise en forme et smileys, téléversement de photo, liens, publications avec leur
scénario et leur mesure). Ce qui suit reste ouvert.

- 🔴 **Un échec d'allumage après publication ne réveille personne.** `POST /posts` répond désormais 201 dès
  que le post est parti, et c'est voulu : un 500 aurait poussé à republier vers toute l'audience, alors que
  `createMessage` n'a aucune clé d'idempotence. L'échec part dans un champ `avertissements` et dans le journal
  (`channelsme_distant_ko`), mais **aucune alerte n'y est branchée** et aucun écran ne lit ce champ. Une panne
  SYSTÉMATIQUE de l'allumage laisserait donc des posts au bouton mort, visibles seulement dans les journaux
  bruts. Deux pistes : afficher `avertissements` dans l'écran Chaîne, et alerter sur la répétition de
  `channelsme_distant_ko` comme on le fait déjà pour les refus `/ops`.
- **Régler le plafond horaire propre au lien.** Le mécanisme existe (colonne `max_par_heure` sur le lien, et
  le runner lit le plafond de l'automation avant celui de l'instance), mais personne ne sait combien
  d'abonnés appuient sur le bouton dans l'heure qui suit une publication. Poser une valeur généreuse pour le
  pilote, puis la régler sur la mesure du PREMIER vrai post. Sans ça, le plafond global de 200 ignore les
  suivants en silence.
- **Mesurer la longueur maximale d'un texte de post** chez le fournisseur. Aujourd'hui la console comptera
  sans refuser et relaiera le 422 distant, faute de valeur connue.
- **Provisionner la connexion du tenant pilote** (org, chaîne, clé, secret) via `PUT /connection`, puis
  vérifier avec `POST /connection/test`.

## Plus tard (V2+)

- Sync CRM (audiences entrantes + « zéro saisie » sortant : extraction post-conversation).
- Recettes événementielles (agent_event vs template selon fenêtre ouverte).
- Couche pub : wedge CTWA + attribution (referral/ctwa_clid + Conversions API).
- Coexistence (option d'onboarding app → API).

## Chaîne : le comptage des conversations quand la table des messages aura grossi

`PgChannelsMeLinkStore.conversationsParLien` relit les messages entrants et compte en JS, avec
`normalizeText`, parce que c'est la SEULE définition de « ce message correspond à cette phrase » et que la
réécrire en SQL en créerait une seconde (`lower()` ne retire pas les accents, `unaccent` n'est ni installé ni
immuable sur cette base). La lecture est bornée deux fois : par la date du plus ancien lien, et par
`MESSAGES_CONVERSIONS = 20 000`, au-delà duquel l'écran dit « au moins N » au lieu d'un total.

**Mesure du 2026-09-07 : 89 messages entrants WhatsApp sur toute la base de production.** Le plafond est donc
à trois ordres de grandeur du besoin, et cette entrée n'est pas urgente.

⚠️ **Cette route ne porte PAS `limiteCouteuse`, et c'est un choix aligné sur le dépôt, pas un oubli** : aucune
route de `/stats` n'en porte non plus, alors qu'elles agrègent davantage. Le plafond général (300/minute par
utilisateur) s'applique. Si le profil de charge change, c'est la première chose à revoir.

**La bonne réparation, le jour venu, et elle préserve la justesse** : préfiltrer en SQL sur le plus long
segment de la phrase qui ne porte NI accent NI espace (« Réserver ma place » -> `place`). Tout corps qui
contient la phrase entière contient forcément ce segment, donc le préfiltre ne peut RIEN perdre, et le
comptage exact reste en JS sur les survivants. Repli quand aucun segment ne qualifie (phrase entièrement
accentuée) : pas de préfiltre, comportement actuel.

## 🟡 `campagne-assistant-recap` : la garde d'empilement est instable EN LOT (mesuré le 2026-09-12)

Le cas « le tableau, le bloc de coût et le bouton sont EMPILÉS » échoue par intermittence, mais
**seulement quand le fichier est lancé avec d'autres specs**, jamais seul.

**Quantifié dans les deux sens avant de conclure**, comme la règle du dépôt l'exige : **4 exécutions
vertes sur la référence** et **4 exécutions vertes avec le changement soupçonné**, en isolé. En lot,
il tombe environ une fois sur deux, sur la référence comme sur le code modifié. Ce n'est donc pas une
régression, et surtout ce n'est pas la faute du dernier qui l'a vu rougir.

⚠️ **Ne PAS l'affaiblir pour le faire taire.** L'assertion qu'il porte est celle qui attrape trois
blocs côte à côte, que ni `pasDeDebordement` ni `pasDeChevauchement` ne voient. C'est la garde la
plus utile de l'écran.

**La piste** : `boundingBox()` est lu sans attendre que la mise en page soit stabilisée. En lot, le
serveur de dev sert plus lentement et la mesure part avant la fin du rendu. La réparation est une
attente sur un état RENDU (les trois blocs visibles ET leur hauteur non nulle) avant de mesurer, pas
un `waitForTimeout`.

## 🟡 Cocher « heures ouvrées » sur un espace SANS jour ouvert condamne la campagne (relevé au lot 7, 2026-09-12)

**Le comportement est documenté et voulu**, pas accidentel : sans aucun jour ouvert,
`prochaineOuverture` rend `null`, la campagne se met en pause `hors_horaires` **sans échéance**, et
`reprendreCampagnesDues` exige `paused_until is not null`. Elle ne repart donc jamais toute seule.
⚠️ Ce n'est PAS silencieux : `messageDePause` l'explique à l'opérateur, avec la même sémantique
qu'une pause de qualité.

⚠️ **LA MOITIÉ « ÉCRAN » DE CE POINT EST CLOSE DEPUIS LE 2026-09-13.** Elle disait que le manque
était dans l'ancien formulaire, qui laissait cocher la case sans prévenir : cet écran a été RETIRÉ, et
l'assistant, seul chemin de création désormais, avertit au moment du clic (« aucune heure d'ouverture
n'est réglée »). C'est la bonne place : au moment de la décision, pas au moment de la panne.

⚠️ **MESURÉ LE 2026-09-12 : l'espace « Demo » a ZÉRO jour ouvert.** C'est celui sur lequel les essais
se font. Le piège est donc armé là où on teste, et zéro campagne y est bloquée aujourd'hui.

**Il ne reste donc qu'UNE question, et elle demande une décision** : un espace sans aucun jour ouvert
doit-il être traité comme « toujours ouvert » pour l'envoi initial ? Cela alignerait le comportement
sur celui du rattrapage (`fenetreDeRattrapageOuverte` rend déjà `true` dans ce cas). C'est plus
cohérent, mais cela change un comportement d'ENVOI : ça ne se fait pas sans décision explicite.

## 🟡 Le choix de l'EXPÉDITEUR a disparu avec l'ancien formulaire (relevé au lot 8, 2026-09-13)

L'assistant pose `phoneNumberId` sans le faire choisir. `CampaignCreateForm`, lui, le proposait quand
l'espace en avait plusieurs.

⚠️ **MESURÉ : régression LATENTE, pas vivante.** Les deux espaces de production ont **un seul numéro
chacun** au 2026-09-13, donc personne ne peut constater la perte aujourd'hui. Elle mordra au premier
client à deux numéros, et ce jour-là elle se manifestera par « mes campagnes partent du mauvais
numéro », pas par une erreur.

**À reposer dans l'assistant** : un sélecteur à l'étape Canal, visible seulement quand l'espace a plus
d'un numéro. Le montrer à un espace mono-numéro serait une question dont la réponse est déjà connue.

## 🔴 DEUX FOIS LE MÊME MOTIF : l'écran affiche ce que la requête n'envoie pas (2026-09-13)

Deux défauts trouvés à deux lots d'intervalle, de la même famille, dans le même assistant :

- **lot 7** : `entreeDeCreation` posait `contactTarget: { filters }` **quoi qu'on ait coché**. Une
  sélection ligne à ligne était affichée, comptée, et la campagne partait à tout ce que les filtres
  décrivaient, donc à plus de monde que ce que l'opérateur avait validé ;
- **lot 8** : le constructeur de message RCS était un littéral `kind: 'text'`. L'écran affichait le
  visuel, le téléversait, le montrait en aperçu, et n'en envoyait rien.

🔴 **LA CAUSE COMMUNE EST LA MÉTHODE DE CONSTRUCTION, PAS L'INATTENTION.** Un écran bâti écran d'abord
a deux moitiés qui avancent à des vitesses différentes : ce qu'il MONTRE et ce qu'il ENVOIE. Les tests
d'interface ne voient que la première, et ils sont verts pendant que la seconde ment.

⚠️ **LA PARADE, ET ELLE EST BON MARCHÉ** : pour tout écran qui construit une requête, au moins un test
lit le **CORPS DE LA REQUÊTE**, pas le rendu. C'est le seul qui prouve quelque chose. À appliquer à
l'assistant de traduction et au récap avant qu'ils ne reproduisent le motif une troisième fois.

## Une campagne en pause ne dit NI pourquoi NI jusqu'à quand (2026-09-13)

Trouvé en diagnostiquant le « le truc reste en pause » de Julien, un dimanche. La campagne était
parfaitement saine : `business_hours_only` coché, l'espace fermé le dimanche, donc
`pause_reason = 'hors_horaires'` et `paused_until` au lundi 9 h. Le moteur avait raison de bout en
bout, et **l'écran n'en montrait rien** : la liste affiche « en pause », point.

🔴 **LES DEUX COLONNES EXISTENT DEPUIS 0103 ET 0122, ET L'API NE LES EXPOSE PAS** (`pause_reason`,
`paused_until` absentes de `CampaignSummary`). `messageDePause` sait déjà fabriquer la phrase
(`src/campaign/pause.ts`), personne ne l'affiche dans la liste. C'est encore le même motif que
celui du bloc au-dessus, dans l'autre sens : le serveur SAIT, l'écran ne le dit pas.

⚠️ **ET LE PIÈGE QUI SUIT** : changer ses heures d'ouverture ne réveille PAS une campagne déjà en
pause, `paused_until` ayant été calculé au moment de la pause. Le geste existe (le bouton
« Reprendre » de la liste, que Julien a trouvé seul), mais rien ne l'indique à qui vient de corriger
ses horaires en croyant avoir résolu le problème.

À faire : exposer les deux colonnes dans le résumé, afficher la phrase et l'échéance sous le badge
« en pause », et nommer le bouton « Reprendre » comme le geste qui rattrape un horaire corrigé.

## Un test qui désigne par le TEXTE ne nomme aucun symbole (2026-09-13)

Trouvé par la CI, pas par la revue, et c'est bien le problème. En retirant la question « Ne pas envoyer
le rattrapage en dehors des heures d'ouverture », la revue a cherché ses lecteurs par `grep` sur le
champ (`rattrapageHorsHoraires`), sur le `data-testid` (`bloc-rattrapage`) et sur la fonction
(`rattrapagePossible`). Zéro reste. **Deux e2e la gardaient pourtant**, en la désignant par son
libellé : `getByRole('checkbox', { name: /heures d.ouverture/i })`.

🔴 **ET LE PIÈGE EST PLUS FIN QUE « J'AI OUBLIÉ UN GREP »** : ce libellé ressemblait à celui de la case
qui RESTE (« Envoyer uniquement pendant les heures **ouvrées** »). En lisant le test, on croit qu'il
parle de la survivante. Il fallait comparer les deux libellés au caractère près pour voir que
`/heures d.ouverture/i` ne correspond qu'à la disparue.

⚠️ **LA PARADE** : quand on retire un élément d'interface, chercher aussi son **LIBELLÉ** dans les
tests, pas seulement son identifiant. Et si un cas réécrit se met à ressembler à un cas déjà présent,
c'est qu'il faut le SUPPRIMER en nommant son remplaçant, pas le réécrire : les deux exemplaires ont été
retirés une fois constatée cette duplication.

## L'espace ne sait pas distinguer « horaires réglés » de « jamais réglés » (2026-09-13)

`tenant_settings.business_hours` valait `null` pour l'espace Demo, et l'API rend
`DEFAULT_BUSINESS_HOURS` (lundi-vendredi 9 h-18 h) à la place. Conséquences mesurées :

- l'espace se voit appliquer des heures d'ouverture **qu'il n'a jamais choisies**, et une campagne
  « heures ouvrées » lancée un dimanche attend le lundi ;
- l'avertissement « aucune heure d'ouverture n'est réglée pour cet espace » de l'étape Canal ne peut
  donc **JAMAIS s'afficher** : `heuresDOuvertureReglees` reçoit le défaut et répond « oui ».

Le code de cet écran est juste, sa garde est inerte. Pour la rendre vivante il faut que l'API dise si
la colonne est nulle (un drapeau à côté des heures), sans quoi le front ne peut pas faire la différence.

## Une bulle SORTANTE change de contenu selon un réglage sur les messages REÇUS (2026-09-13)

Signalé par le lot de la tâche 6, confirmé en revue. L'interrupteur s'appelle « Traduire les messages
reçus », et pourtant il change aussi ce qu'affichent les bulles **envoyées** :

- **éteint** : la bulle montre `body`, c'est-à-dire **ce qui est PARTI** (donc le texte traduit, si
  l'opérateur avait utilisé le bouton de traduction sortante) ;
- **allumé** : elle montre `redaction_origine`, c'est-à-dire **ce que l'opérateur avait écrit**.

🔴 **LES DEUX SONT DÉFENDABLES, MAIS PAS SOUS LE MÊME INTERRUPTEUR, ET SURTOUT PAS EN SILENCE.** Rien
à l'écran ne dit laquelle des deux versions on regarde. Un opérateur qui cherche à savoir ce que son
client a réellement reçu peut lire l'autre texte sans s'en apercevoir, et c'est précisément la question
qui se pose le jour d'un litige.

✅ **TRANCHÉ PAR JULIEN LE 2026-09-13 : une bulle sortante montre TOUJOURS ce qui est PARTI**, quel que
soit le réglage de traduction, avec un moyen de déplier ce que l'opérateur avait écrit. C'est la vérité
de l'échange, celle qui compte le jour d'un litige, et elle cesse de dépendre d'un interrupteur qui ne
parle que des messages REÇUS.

⚠️ **CE N'EST PAS QU'UN CHANGEMENT D'AFFICHAGE** : `texteOriginal` (`src/traduction/fil.ts`) rend
aujourd'hui `redactionOrigine ?? body` pour un sortant. C'est CETTE ligne qui s'inverse, et le test qui
la garde doit exercer les deux sens, réglage allumé comme éteint.

## Le bouton « Envoyer » est recouvert par la bulle d'aide en 13 pouces (2026-09-13)

Mesuré pendant la tâche 6, et **ce n'est pas une régression de ce lot** : la bulle flottante du bot
d'aide se pose au-dessus du coin bas-droit, donc par-dessus la droite du bouton « Envoyer » de l'Inbox
à 1280 x 800.

⚠️ **AUCUNE DES DEUX GARDES DE LARGEUR NE PEUT LE VOIR** : `pasDeDebordement` regarde le débordement du
document, `pasDeChevauchement` compare des éléments qu'on lui NOMME, et personne n'a jamais pensé à
nommer la bulle d'aide en face du bouton d'envoi. C'est le trou de la méthode plus que celui de
l'écran : une garde qui exige qu'on nomme les paires ne trouve que ce à quoi on pensait déjà.

✅ **TRANCHÉ PAR JULIEN LE 2026-09-13 : LA BULLE SE DÉCALE SUR L'INBOX.** Le bot d'aide remonte ou se
décale quand une conversation est ouverte, là où il gêne ; les autres écrans ne bougent pas. On corrige
la cause sans toucher à la zone de saisie, qui est l'élément le plus utilisé du produit et dont la
largeur ne doit pas payer pour un problème qui n'existe que sur un écran.

⚠️ **ET ON AJOUTE LA PAIRE À LA GARDE**, sinon on corrige le symptôme sans empêcher son retour :
`pasDeChevauchement(page, ['bouton-envoyer', 'bulle-aide'])` en 1280 x 800.

---

# Demandes de Julien du 2026-09-13 (après l'essai réel de la traduction)

## 🔴 BUG — « Modèle et scénario » demande DEUX choix au lieu d'un

**Constaté par Julien, vérifié dans le code.** Dans l'étape Contenu d'une campagne, choisir la formule
« Modèle et scénario » laisse le sélecteur **Modèle** affiché (il est rendu inconditionnellement dans
`CadreWhatsApp`, `web/components/campagne/EtapeContenu.tsx`) EN PLUS du sélecteur de scénario.

Julien : « le user ne doit pas choisir un modèle puis un scénario, il doit choisir uniquement un
scénario, et un scénario qui commence par un Template. On avait déjà répondu à ce bug depuis
longtemps. » C'est donc une RÉGRESSION : l'assistant a réintroduit ce que l'ancien formulaire avait réglé.

🔴 **CE N'EST PAS QU'UNE QUESTION DE TROP, C'EST UNE SOURCE DE CONTRADICTION.** Le modèle qui part
réellement est celui du PREMIER BLOC du scénario ; celui que l'écran fait choisir à côté ne sert qu'à
compter des variables. Les deux peuvent différer, et alors l'association des variables est faite sur le
mauvais modèle, ce qui fait refuser la campagne entière par Meta (`resolveHintParams`).

⚠️ **LA BRIQUE POUR LE CORRIGER EXISTE DÉJÀ** : `scanOpening(graph)` (`web/lib/campaign-eligibility.ts`)
rend `firstTemplate` (avec son `templateName`) et `rcsOpen`. Le modèle d'ouverture se DÉDUIT donc du
scénario choisi, au lieu d'être demandé. Corollaire à ne pas oublier : c'est ce même scan qui doit
refuser un scénario dont le premier bloc ne convient pas au canal de l'étage.

## ÉVOL — « Créer un scénario » depuis la campagne, sans la quitter

Dans la liste des scénarios d'une campagne « Modèle et scénario », le **premier choix**, avant les
scénarios existants, doit être **« Créer un scénario »**. Il ouvre une fenêtre qui occupe environ les
trois quarts de l'écran et reprend l'écran de construction (les blocs qu'on relie).

- **Le nom se demande d'abord** : dans le parcours normal, c'est la première étape avant que l'écran de
  construction apparaisse. En arrivant directement sur le graphe, il faut donc le demander quelque part.
- **« Publier » ferme la fenêtre et revient à la campagne**, avec le scénario choisi.
- 🔴 **Le scénario doit se retrouver dans l'onglet Scénario** : ce n'est pas un objet jetable propre à
  la campagne, c'est un scénario de l'espace comme un autre.
- 🔴 **LA GARDE DU PREMIER BLOC, ET ELLE EST LE CŒUR DE LA DEMANDE.** Sur un étage **WhatsApp**, on ne
  doit pas pouvoir publier un scénario qui ne commence pas par un **Template** ; sur un étage **RCS**,
  il doit commencer par un bloc **RCS**. La même règle vaut pour **les étages de repli** d'une campagne
  à chaîne, qui utilisent eux aussi des scénarios.
- ⚠️ `isCampaignEligible` / `scanOpening` portent déjà la moitié de cette règle (ils savent dire si un
  graphe ouvre par un template nommé ou par un bloc RCS). Ce qui manque, c'est de l'appliquer AU MOMENT
  DE PUBLIER depuis la campagne, et par CANAL d'étage.

## ÉVOL — Un menu « Sécurité », à côté de Paramètres, Support et Developers

🔴 **LIVRÉ LE 2026-09-13, TÂCHES 1 À 6** (`623e6a5`). La page d'accueil, le menu et ses trois sous-menus
(Consentement, Audit trails, Journal des erreurs) existent. Un opt-out bloque désormais scénario, automation
et agent IA, l'envoi d'un modèle marketing depuis l'Inbox et la réponse d'un agent MCP. La liste des
désabonnés porte la date (migration 0138) et les « refus possibles à confirmer » remontent sans désabonner
personne. Le détail et les écarts : [plan](docs/superpowers/plans/2026-09-13-centre-securite.md).

**Ce qui RESTE de ce chantier**, et rien d'autre :

1. **L'opt-out déclenche un APPEL D'OUTIL** (tâche 7) : au moment où un refus est déclaré, l'espace peut
   pousser l'information vers son propre système via un connecteur déjà déclaré dans Tools. C'est ce qui rend
   le refus opposable ailleurs que chez nous. ⚠️ L'appel ne doit JAMAIS bloquer l'écriture de l'opt-out.
2. **Le sous-menu IA** (tâche 8) : remonter « l'IA se déclare comme telle » de la fiche d'agent au niveau de
   l'ESPACE, sans changer le comportement des agents existants. ⚠️ Le Meta Business Agent n'est pas concerné,
   Meta écrit déjà « IA » sous ses messages.
3. **Le journal des erreurs, la moitié SYSTÈME** (tâche 9) : les retours d'API qui n'ont pas fonctionné et les
   échecs d'avancement de parcours (`workflow_advance_failures`, migration 0108, déjà en base). La moitié
   client existe déjà et a déménagé.
4. 🔴 **L'ESSAI RÉEL, qui n'est pas une tâche mais la seule preuve** : écrire « stop » depuis un vrai
   téléphone, constater l'opt-out, PUIS tenter d'atteindre ce contact par un scénario ET par une automation.
   Puis l'essai inverse : un opérateur doit encore pouvoir lui répondre à la main.

🔴 **ET UN ARBITRAGE EN ATTENTE, découvert le 2026-09-13** : la règle STOP désabonne « arrêt maladie »,
« arrêt du traitement », « stop covid » et « stopper la commande », parce que l'ancrage en début de message
ne protège pas d'un message qui COMMENCE par le mot-clé. Sur un espace d'assureur, c'est un message ordinaire.
Resserrer l'ancrage ferait perdre « stop merci », qui est un vrai refus : c'est un choix produit, et le
comportement actuel est figé par `tests/consentement-observation.test.ts` en attendant.

## ÉVOL — Déplacer « Scénario » dans Contenu, juste après Email

Le menu Scénario quitte sa place actuelle pour le menu **Contenu**, immédiatement après Email.

## ÉVOL — Une RÉPONSE est un engagement, au même titre qu'un clic

Performance lab, page d'accueil, « ce que coûte l'engagement ». Constaté par Julien sur l'envoi
« Testjulien2 » : le destinataire d'un message marketing n'a **pas cliqué**, mais il a **répondu**.

🔴 **UNE RÉPONSE EST UN ENGAGEMENT DE PREMIER NIVEAU, et ne pas la compter sous-estime exactement ce que
la page prétend mesurer.** Quelqu'un qui prend la peine d'écrire s'est engagé plus fort que quelqu'un
qui clique. Le coût par engagement doit donc compter les réponses avec les clics.

## Relevés du 2026-09-25 (relectures et essai réel de l'API)

- Écran de choix d'espace à la connexion : afficher un discriminant en plus du nom et du rôle (le code public de
  l'espace). Aucune unicité ne pèse sur `tenants.name`.
- `GET /v1/sends/{id}` : exposer le motif d'une pause. Une cible qui ouvre en RCS avec un repli WhatsApp peut encore
  être acceptée puis rester en pause sans raison lisible par l'API.
- `GET /v1/sends/{id}` pour une cible `scenario` ou `node` : `messageId` et `delivery` valent `null`, l'intégrateur
  ne sait pas si le premier message est livré.
