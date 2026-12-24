# Le chat sur le site du client, troisième canal : conception

> **Décision** = dit par Julien (2026-12-23) ; **choix de Claude** = un défaut proposé, à relire. L'étude qui précède :
> `docs/ETUDE-LIVE-CHAT-2026-12-23.md`. Code lu sur `origin/main` à `7740cb600`. Rien n'est construit.
> Relue le même jour par un relecteur neuf ; ses questions sont réglées dans le texte. **Approuvée par Julien le
> 2026-12-23** (« oui construis »).

## Pourquoi

Julien veut projeter les conversations du produit sur le site de ses clients. Un widget y ouvre un chat, à côté de
WhatsApp et du RCS, avec à peu près les mêmes fonctions que WhatsApp, pour que les parcours existants s'y jouent tels
quels.

**Réussi** : un scénario écrit pour WhatsApp se joue sur le site sans qu'on y touche, et l'équipe traite les deux dans la
même Inbox.
**Raté, même si le chat marche** : un visiteur apprend quoi que ce soit d'une autre personne ; un envoi part chez Meta ou
en RCS vers un visiteur ; la réception WhatsApp change de comportement.

## Les décisions de Julien

1. Le chat vient **en plus** de WhatsApp, dans le même espace, jamais à la place.
2. Une conversation du site **arrive comme une conversation WhatsApp**.
3. **« Qui répond au client » vaut quel que soit le canal d'entrée.**
4. Un visiteur anonyme **compte dans la limite de contacts**, comme WhatsApp.
5. Il reçoit un **identifiant**, rangé parmi les champs de base et vide pour tous les autres contacts.
6. **Mêmes règles d'effacement pour tous** : dans un espace plein, c'est le plus ancien qui part, quel que soit le canal
   d'entrée.

D'où la règle qui tranche tout le reste (choix de Claude) : **dans le doute, le site fait comme WhatsApp.** Les écarts
sont listés plus bas, chacun avec sa raison.

## Ce que voit le visiteur

```
  Il ouvre la bulle : rien n'est enregistré      Il touche « Ma commande » : sa fiche naît
 +------------------------------------+         +------------------------------------+
 | Boutique X                       x |         | Boutique X                       x |
 |------------------------------------|         |------------------------------------|
 | Bonjour, que cherchez-vous ?       |         | Bonjour, que cherchez-vous ?       |
 |  [ Un devis ]  [ Ma commande ]     |         |                      Ma commande   |
 |                                    |         | Votre numéro de commande ?         |
 |------------------------------------|         |------------------------------------|
 | Écrire...                [Envoyer] |         | Écrire...                [Envoyer] |
 | Vous préférez WhatsApp ?           |         | Vous préférez WhatsApp ?           |
 +------------------------------------+         +------------------------------------+
```

1. **Il ouvre la bulle.** Le panneau s'affiche, en plein écran au téléphone. Si le widget lance un scénario, il montre
   déjà le premier message de ce scénario, avec ses boutons. Sinon, le message d'accueil et jusqu'à trois phrases à
   toucher. Rien n'est enregistré, ni dans son navigateur ni chez nous.
2. **Il écrit ou touche un bouton.** Sa fiche naît, la conversation entre dans l'Inbox, la règle « Qui répond »
   s'applique. Trois points s'affichent tant qu'un robot prépare la réponse.
3. **Il change de page, ou revient** avec le même navigateur : il retrouve sa conversation, ouverte si elle l'était.
4. **Il quitte le site** : ce qu'on lui écrit l'attend dans le panneau, rien ne le prévient. « Vous préférez
   WhatsApp ? » ouvre WhatsApp comme la bulle d'aujourd'hui, si l'espace a un numéro et si le client le garde affiché.
5. **« Nouvelle conversation »**, dans le menu du panneau, oublie la sienne sur ce navigateur (ordinateur partagé).

⚠️ **Safari oublie un visiteur après sept jours sans visite** : il efface alors tout ce qu'un script a écrit
([WebKit](https://webkit.org/tracking-prevention/)). Revenu plus tard, il devient une nouvelle personne, donc un contact
de plus. Même chose en navigation privée. Les textes du panneau suivent la langue du navigateur, comme la bulle.

## Ce que voit le client

```
  Quand on clique sur la bulle       ( ) Ouvrir WhatsApp   (•) Discuter sur le site
  Nom affiché en haut du panneau     [ Boutique X                    ]
  Message d'accueil                  [ Bonjour, que cherchez-vous ?  ]
  Phrases proposées (3 au plus)      [ Un devis ]  [ Ma commande ]  [ + ]
  Qui répond                         (•) Comme les autres conversations
                                     ( ) Le répondeur automatique   ( ) Un scénario
  [x] Proposer aussi WhatsApp        Lien vers votre confidentialité (facultatif) [        ]
                                                                          [ Voir le chat ]
```

- **Un réglage du widget existant.** La balise déjà posée ne change pas : le site suit en moins de deux minutes. « Voir le
  chat » ouvre une page d'essai hébergée par nous, pour lui parler avant de le poser sur son site.
- **L'Inbox** : même liste, même « À traiter », une pastille « Site ». Un visiteur sans nom s'appelle « Visiteur » suivi
  de quatre caractères. On peut toujours lui répondre (pas de fenêtre de 24 heures) ; les gestes propres à WhatsApp et au
  RCS n'apparaissent pas.
- **Les contacts** : « Identifiant du visiteur » s'ajoute aux champs de base, en lecture seule, à côté de BSUID et de
  WhatsApp ID. « Est un visiteur du site » devient un filtre et une condition de scénario.

## Les règles

**Comme WhatsApp, sans exception** : scénario en attente, mots-clés, automations (« nouveau contact » compris), étiquette
et scénario du widget, prise en main et transfert à l'équipe, contact bloqué (son message n'apparaît nulle part, personne
ne répond, le panneau ne le lui dit pas), crédit IA du client, mention d'IA, conservation, effacement et export.

**Les écarts** (choix de Claude) :

| Sujet | Sur le site | Pourquoi |
|---|---|---|
| L'agent de Meta est le répondeur | L'équipe répond | Il ne parle que sur WhatsApp. C'est déjà ce que fait le produit quand un répondeur ne peut pas répondre. Le widget peut toujours lancer un scénario avec un agent IA |
| Fenêtre de 24 heures, numéro délié ou bloqué, crédit WhatsApp | Sans effet | Rien ne passe par Meta. Le chat marche même sans numéro relié |
| Template | Son texte et ses boutons, comme un message normal, Marketing compris | Le visiteur a ouvert le panneau lui-même et rien ne part vers une adresse : l'accord marketing n'a pas d'objet |
| Formulaire écrit en JSON, ou créé chez Meta | Le bloc échoue et l'équipe prend la conversation, comme pour un envoi refusé. L'écran du widget prévient quand son scénario en contient un | Sa structure n'est pas chez nous |
| Bloc Google Sheets | La ligne s'écrit, avec l'identifiant du visiteur dans la colonne du numéro | Sans numéro, le bloc se tait aujourd'hui : des demandes seraient perdues sans un mot |
| Blocs « Message RCS », « Envoyer au MBA » | La sortie « injoignable » du bloc ; l'équipe | Ce sont déjà leurs replis |
| Le mot STOP | Un mot comme un autre | Sans numéro, aucune campagne ne peut l'atteindre : il n'a rien à arrêter. Se taire laisserait sans réponse quelqu'un qui attend |
| Relance après une Attente | Écrite, mais lue seulement s'il revient | Rien ne prévient un visiteur parti |
| Espace plein, sans l'option « Le plus ancien laisse sa place » | Le panneau dit que le chat est indisponible | WhatsApp écarte le message en silence ; ici la personne est devant son écran |

**Espace plein : la règle d'aujourd'hui, inchangée** (décision 6). Un espace plein refuse tout nouveau venu. S'il a coché « Le
plus ancien laisse sa place » (Business, Entreprise), le contact créé le premier s'efface, qu'il soit venu par WhatsApp, par
le RCS ou par le site. Un visiteur n'est ni protégé ni sacrifié. Conséquences connues : avec 50 nouveaux visiteurs par jour,
un Pro (1 000 contacts) est plein en 20 jours et refuse alors aussi les nouveaux clients WhatsApp ; et chez un client qui a
coché l'option, un robot qui passerait la porte effacerait de vieux contacts. Les plafonds de cette porte sont donc la
protection.

🔴 **Sur le site, personne n'est identifié.** Un appel API écrit pour WhatsApp suppose que la personne est prouvée par son
numéro. Un visiteur n'en a pas : l'appel qui cherche « les commandes de ce contact » partirait sans numéro et pourrait
rendre celles de tout le monde. Trois parades (choix de Claude) :
- un appel API ou un outil de l'agent qui utilise le numéro ou le WhatsApp ID de la fiche est **refusé** pour un visiteur,
  que la donnée soit cochée « requise » ou non ;
- la consigne de l'agent IA dit que la personne n'est pas identifiée et que ce qu'elle tape ne prouve rien ;
- l'écran du widget le dit au client au moment où il choisit « Discuter sur le site ». Rien n'est bloqué : c'est lui qui
  sait ce que rendent ses appels.

**Offres** (choix de Claude) : toutes, dans le nombre de widgets déjà prévu (1 en Free et Solo, 5 en Pro, sans limite
au-delà). Aucun coût par message, seule l'IA se paie.

**Le RCS sort de cette conception** (choix de Claude). La décision 3 le vise aussi, et il ne la suit pas encore : un
message RCS hors scénario n'a pas de réponse et n'entre pas dans « À traiter ». Mais c'est un chantier en soi. L'agent IA
n'écrit que par WhatsApp ; un contact n'a qu'un seul « qui répond » pour ses deux canaux, si bien que l'agent de Meta
pourrait parler sur l'un pendant que l'équipe tient l'autre ; un STOP reçu en RCS est rangé à part, et un robot répondrait
par-dessus ; chaque réponse serait un message facturé. Il aura sa propre conception, que le lot 1 prépare : envoyer et
démarrer un scénario selon le canal.

## Les approches

| Voie | Ce qu'elle donne | Verdict |
|---|---|---|
| **Un vrai troisième canal** | Mêmes scénarios, même Inbox, même règle | **Retenue : c'est ce que décrit Julien** |
| Un chat pour les robots seuls, hors de l'Inbox | Plus court | L'équipe ne peut pas répondre : écartée |
| Brancher un outil de chat du marché | Rapide pour des humains | Aucun scénario ne s'y joue : écartée |
| Ranger l'identifiant du visiteur dans le BSUID | Aucune colonne, tout le produit le lit déjà | Il deviendrait une cible de campagne et un envoi partirait chez Meta : écartée |

Dans la voie retenue, trois choix techniques (choix de Claude) :
- **Recevoir par le worker**, comme la filière « application », et non dans l'API comme le RCS : le RCS y a perdu la
  dernière étape, la remise à qui répond. Et sans passer par `handleWebhookJob`, qui porte la production WhatsApp.
- **Un panneau dans un cadre (iframe)** servi par nous, et non du code dans la page du client : aucun autre site n'appelle
  notre API, et ses styles ne cassent pas le chat.
- **Relire souvent plutôt qu'une connexion ouverte** : le produit n'a pas de temps réel, et le conteneur allume une
  seconde copie vers 35 requêtes simultanées. Un vrai temps réel peut venir plus tard sans rien changer d'autre.

## Comment (choix de Claude)

### Le canal et l'identité

- **Une seule liste de canaux** (`whatsapp`, `rcs`, `site`), d'où dérivent types, libellés et validations. Quatre lectures
  au moins rangent aujourd'hui l'inconnu en « WhatsApp » (annexe). Le module s'appelle `src/chat-site/` : `site/` est la
  vitrine.
- **`contacts.visiteur_id`**, unique par espace, accepté par la contrainte d'identité. Valeur : `site_` et 128 bits tirés
  au hasard par le serveur. C'est aussi le `wa_id` de la conversation et du parcours, la clé par laquelle tout le produit
  route déjà.
- **Le canal se lit sur l'adresse du fil** (`wa_id`), jamais sur un réglage ni sur la fiche. Une fonction de
  `src/crm/identity.ts` reconnaît une adresse `site_` ; tout envoi, parcours ou remise vers elle est sur `site`. Aucun
  appelant n'a à y penser : l'Inbox, une automation, l'API ou Claude qui lancent un scénario sur un visiteur écrivent dans
  son panneau.
- **Quand on part d'une fiche**, son adresse est son numéro, sinon son BSUID, sinon son identifiant de visiteur
  (`waIdOf`). Un visiteur est donc une fiche sans numéro ni BSUID. Au lot 5, une fiche reliée aura deux fils et
  redeviendra partout un contact WhatsApp, sans rien changer ici.
- **Refus par construction** : `messagingTarget` et l'envoi RCS lèvent sur un visiteur ; aucune campagne ne le retient ni
  ne le compte dans son audience ; ni l'import, ni l'API, ni un scénario ne créent ou ne changent un identifiant `site_`.

### La porte publique

- **Le jeton.** Signé par le serveur (espace, visiteur, date) sur le modèle du lien de désinscription
  (`src/emails-produit/desinscription.ts`). L'espace et le visiteur viennent toujours de lui, jamais du corps de la
  requête. Il n'ouvre qu'une chose : les messages `site` de ce visiteur.
- **Où il vit.** Dans le stockage du site du client, écrit au premier message par le script de la bulle, qui le passe au
  cadre ; un seul par espace, commun à ses widgets. Safari efface le stockage d'un cadre tiers quand on le ferme : gardé
  là, le visiteur se perdrait chaque jour. ⚠️ Conséquence : les scripts du site du client peuvent lire ce jeton, donc
  cette conversation-là, et rien d'autre.
- **Une fiche effacée** rend son jeton caduc : le panneau repart d'une conversation neuve, sans recréer l'ancienne.
- **Les routes** : la page du panneau, ce qu'elle affiche à l'ouverture, envoyer, relire, la page d'essai. Toutes sur
  l'adresse du script. La page du panneau a ses propres en-têtes (l'API interdit tout cadre), et elle est la seule.
- **Contre les robots** : Turnstile au premier message, puis des plafonds partagés entre les copies de l'API, chacun
  réglable et coupé à 0 : 20 messages par minute et 200 par jour pour un visiteur, 20 nouveaux visiteurs par heure pour un
  réseau, 200 par heure pour un espace. Au-delà, le panneau demande de réessayer plus tard. Un jeton refusé par Cloudflare
  est refusé ; si Cloudflare ne répond pas à notre serveur, le message passe, tenu par les plafonds (la vérification
  d'aujourd'hui confond les deux cas). Sans preuve du tout, le navigateur n'ayant rien obtenu, il ne part pas : le laisser passer
  viderait le défi de son sens.
- **Le lot 2 commence par un essai** : Turnstile dans un cadre posé sur un autre site, sa documentation ne dit pas s'il y
  fonctionne. S'il échoue, un petit calcul demandé au navigateur et vérifié par notre serveur le remplace.

### Recevoir

- L'API vérifie puis enfile dans une file neuve, `chat-site-entrant`, réveillée à l'instant. Le worker y enchaîne les
  briques de la réception WhatsApp, comme `src/application/entrant.ts`, en ajoutant celles que l'application n'a pas :
  widget, formulaires, automations.
- **La place se vérifie deux fois** : par l'API avant de répondre (une lecture seule, jamais `inconnusRefuses`, qui
  efface ; avec l'option, elle laisse entrer), puis par le worker au moment de créer, avec `inconnusRefuses` tel quel.
- **Rien en double** : le navigateur numérote ses messages, le serveur y ajoute l'identifiant du visiteur, parce que
  l'unicité des messages est commune à tous les espaces.
- **Un clic se vérifie** : le navigateur dit quel bouton de quel message, le serveur le retrouve dans ce qu'il a envoyé à
  ce visiteur. Absent, il est refusé.
- **Le scénario affiché à l'ouverture** : au premier geste, le worker lance le scénario, dont le premier message s'écrit
  dans le fil, puis traite le geste comme la réponse. Seulement si ce premier bloc est un Message rapide ou une Question
  sans donnée du contact ; sinon le panneau montre l'accueil et le scénario part au premier message, comme sur WhatsApp.
- **Au retour d'un visiteur** : un parcours qui attend encore sa réponse garde la main, si vieux soit-il, et son geste y
  répond. Sinon, le scénario du widget repart quand le dernier message du fil, de lui ou de nous, a plus de 24 heures,
  quel que soit le widget.
- **Les fichiers du visiteur** (lot 3) : les genres que le bloc Question sait attendre, 16 Mo au plus, type lu dans le
  contenu et non dans ce qu'annonce le navigateur. Rangés dans le magasin d'objets sous l'espace, effacés avec le message
  et au plus tard après sept jours, comme un fichier reçu sur WhatsApp. Hors du stockage de l'offre, avec leurs propres
  plafonds, réglables : 10 par jour pour un visiteur, 500 Mo pour un espace. Dans l'Inbox, seules les images de
  `MIMES_AFFICHABLES` s'affichent, le reste se télécharge. Le lien donné à un appel API (`src/workflow/piece-lien.ts`) lit
  ce magasin au lieu de Meta.

### Répondre

- **Envoyer, c'est écrire en base.** Une seconde version des quatre envois d'un bloc (`EnvoisDeBloc`), du texte de l'agent
  (`envoyerTexteAgent`) et de la réponse de l'équipe, de l'API et de Claude (`src/inbox/repondre.ts`), choisie par
  l'identité du destinataire. Une écriture qui échoue est un envoi qui échoue.
- **Une colonne `contenu`** sur `conversation_messages` garde le message tel qu'il s'affiche (texte, image ou fichier,
  boutons, liste, formulaire). Écrite pour le site seulement ; `body` garde le texte, que lisent l'Inbox et l'agent.
  « Effacer le contenu », la purge et l'export la couvrent comme `body`.
- **Un template** se lit chez Meta, comme aujourd'hui : sans compte WhatsApp relié, le bloc échoue comme aujourd'hui.
- **Quatre suppositions à lever dans `src/workflow/executor.ts`** : tout parcours naît sur WhatsApp ; un texte hors script
  ne va au répondeur que s'il vient de WhatsApp ; un template, une question ou un formulaire ramènent le parcours sur
  WhatsApp ; un message libre exige la fenêtre de 24 heures.

### Relire

Toutes les 2 secondes pendant l'échange, plus vite juste après un envoi, de moins en moins ensuite, jamais panneau fermé
ou onglet caché. La réponse ne nomme que des colonnes choisies. Un message affiché passe « lu » dans l'Inbox. Visé : la
suite d'un bouton en moins de 2 secondes.

### Qui répond

`remettreSiPersonneNeSuit` (`src/inbox/fil.ts`) reste l'unique décision. Pour un visiteur, le mode `mba` s'y lit `equipe`,
et les gardes du numéro et du crédit WhatsApp ne s'appliquent pas, ni là ni dans le démarreur du répondeur et le tour
d'agent. Le balayage qui rend les fils aux robots et le bouton qui rend la main suivent la même lecture. En mode « Votre
application », la demande part avec le canal `site` et l'adresse `POST /v1/messages/site`, à créer au lot 2 sur le modèle
de celle du RCS (documentée au lot 6).

## Les risques à tenir par des tests

1. Aucun chemin d'envoi vers Meta ou le fournisseur RCS n'accepte un visiteur : un inventaire automatique, comme
   `tests/optout-chemins.test.ts`.
2. Le même scénario joué par les deux canaux suit les mêmes blocs : boutons, liste, texte hors script, attente, agent,
   condition, transfert.
3. Un jeton altéré, d'un autre visiteur ou d'un autre espace ne lit et n'écrit rien.
4. La relecture ne rend jamais un message WhatsApp ou RCS, même si la fiche en a.
5. Un espace plein suit la même règle quel que soit le canal : sans l'option, aucune fiche ne naît ; avec elle, le contact
   créé le premier part. La route publique n'efface rien.
6. Un message renvoyé, un job rejoué, deux onglets : une fiche, un message, un départ.
7. Une valeur de canal inconnue n'est lue « WhatsApp » nulle part.
8. Ni appel API ni outil d'agent qui utilise l'identité de la fiche ne part pour un visiteur.
9. Aucun visiteur n'est poussé vers HubSpot, Klaviyo, Shopify ou WooCommerce.
10. Ce qu'écrit un visiteur s'affiche toujours comme du texte, dans le panneau comme dans la console.
11. Les tests existants de la réception WhatsApp passent sans être modifiés.

## Ce que ça ne fait pas

Écrire le premier à un visiteur, campagne comprise. Faire parler l'agent de Meta sur le site. Afficher un formulaire écrit
en JSON ou créé chez Meta. Faire répondre un robot en RCS. Enregistrer un vocal dans le navigateur (un fichier audio,
oui). Réunir seul deux fiches : un numéro tapé dans le chat reste un champ ordinaire, il ne prouve rien. Ouvrir le panneau
sans clic.

## Livraison

Fermé à tous, sauf aux espaces d'une liste (`CHAT_SITE_ESPACES`, comme `HISTORIQUE_WHATSAPP_ESPACES`), SANDBOX d'abord. Un
premier client peut l'essayer dès la fin du lot 3.

⚠️ **L'ordre a changé le 24 décembre 2026** : des clients auront le chat sans avoir WhatsApp (Julien). Après le lot 3 vient donc
[le chat pour un client sans WhatsApp](2026-12-24-live-chat-sans-whatsapp-design.md), puis l'équipe en direct, la mise en vente, et « Continuer sur
WhatsApp » en dernier, pour ceux qui ont les deux. Le soir même, Julien en a réduit la portée (l'en-tête de cette conception le dit) et a nommé
le canal « Live Chat », en français aussi, sa pastille comprise.

| Lot | Contenu | Essai réel qui le clôt |
|---|---|---|
| 1. Le canal | Liste des canaux, identité, moteur, agent, remise, Google Sheets, `contenu`. Rien à l'écran | Un scénario WhatsApp rejoué en SANDBOX : aucune différence |
| 2. Discuter | Porte publique, panneau, réglage du widget, textes, boutons, listes, images et fichiers envoyés par nous, Inbox, contacts | Le même scénario à boutons sur le site et sur WhatsApp, puis une réponse de l'équipe à chacun |
| 3. Formulaires et fichiers | Les 11 types de champ, et les fichiers du visiteur | Un formulaire de plusieurs écrans remplit les mêmes champs que par WhatsApp ; une photo arrive dans l'Inbox |
| 4. L'équipe en direct | Son et notification pour l'équipe, visiteur présent ou parti, page où il est, point « non lu » sur la bulle, horaires, coordonnées à laisser | Une demande prise pendant que le visiteur attend |
| 5. Relier la même personne | Un bouton « Continuer sur WhatsApp » : le message envoyé du téléphone prouve le numéro, une seule fiche ensuite | Commencé sur le site, fini au téléphone, une seule fiche |
| 6. Mise en vente | Analyse et chiffres par canal, API publique, aide, vitrine, outils et recette de Claude, mesure de charge | Un premier client qui paie |

Ce document suffit pour planifier les lots 1 à 3. **Les lots 4, 5 et 6 auront chacun leur conception** ; le lot 5 surtout,
le produit ne sachant pas réunir deux fiches.

- **Méthode** : un implémenteur par lot et une relecture du diff. Les lots 1 à 3 touchent des chemins que la production
  emprunte (moteur, agent, remise, limite de contacts), avec des invariants que le compilateur ne voit pas.
- **Ordre** : la base avant le code (colonnes, index, contrainte relâchée : l'ancien code les ignore), l'API avant la
  console, et l'écran du widget ne montre le réglage que si l'API le rend.
- **Gestes de Julien** : ajouter l'adresse de l'API au Turnstile chez Cloudflare (lot 2), approuver les déploiements.
- Le `CLAUDE.md` du projet interdit le multicanal : cette ligne change au lot 1.

## Laissé à celui qui construit

La forme exacte de `contenu`, dérivée de ce que reçoivent déjà les fonctions d'envoi. La façon dont le panneau sait qu'un
robot travaille. La fabrication du script du panneau (léger, sans ressource externe, jamais servi par l'adresse de la
console, où un défaut atteindrait les sessions des opérateurs). Le rythme fin de la relecture. L'affichage d'un carrousel.

**À vérifier en construisant** : combien de visiteurs simultanés tient une copie de l'API (calcul : 100 visiteurs en plein
échange font 50 à 75 appels par seconde, pour 150 mesurés au banc).

## Annexe : où toucher

Le tableau par sujet est à la fin de l'étude. En plus :

- **Le prédicat commun de l'identité** : `matchWaIdPredicat` (`src/crm/contact-store.pg.ts:327`), lu par 16 fichiers.
- **Ses copies, à étendre à la main** : `src/crm/identity.ts` ; `src/automation/store.pg.ts:322` et `:328` ;
  `contactsInactifsSql` et `purgerDans` (`src/crm/contact-store.pg.ts`) ; `src/crm/transition-consentement.ts:238` ;
  `src/links/tracked-links.pg.ts:367` ; `src/api/envoi-public.ts:461` ; `src/mcp/outils-scenarios.ts:551` ;
  `web/lib/fields.ts:65` ; `web/lib/api/contacts.ts:54`. Les fiches naissent en quatre endroits du magasin des contacts.
- **L'Inbox affiche `+` suivi du `wa_id`** faute de nom (`web/app/inbox/page.tsx:843` et `:1683`).
- **L'inconnu lu « WhatsApp »** : `src/api/conversations-v1.pg.ts:91`, `src/api/suivi-envoi.ts:78`,
  `src/campaign/store.pg.ts:1510`, `src/inbox/store.pg.ts:351`. À l'inverse, `src/automation/event-job.ts:129` jette un
  événement dont il ne connaît pas le canal.
- **Un champ de base se réserve sans entrer dans `SYSTEM_FIELD_KEYS`**, sinon l'API publique peut l'écrire : le précédent
  est `CLE_LIEN_CONVERSATION`.
- **L'identité donnée à un appel ou à un outil** : `src/agent/variables.ts` (`wa_id` vient du tour, pas de la fiche),
  `src/agent/resolvers/http.ts:240` (`requis`) et `src/agent/completer-arguments.ts:26` (tout outil, ceux du serveur MCP
  du client compris).
- **La place** : `inconnusRefuses` (`src/crm/contact-store.pg.ts:469`), qui suit le prédicat commun, sans rien y changer.
- **Google Sheets** : `src/workflow/wiring.ts:670` rend `null` sans téléphone, et `src/google/ecriture-scenario.ts`
  s'arrête là. Et `trouverLigne` (`src/google/reperage.ts:53`) ne compare que des numéros : une adresse `site_` n'y
  retrouverait jamais sa ligne et en ajouterait une à chaque passage. Elle se compare telle quelle.
- **Toute file neuve entre dans `BASE_QUEUES`** et `FILES_NOTIFIEES` (`src/queue/names.ts`) ; tout module de routes hors
  classe `tenant` déclare sa fausse autorité dans `FAUSSES_AUTORITES`.
