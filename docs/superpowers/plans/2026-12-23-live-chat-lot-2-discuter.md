# Le chat sur le site, lot 2 : discuter

> **Pour l'agent qui exécute :** superpowers:executing-plans, tâche par tâche, un test rouge avant chaque code.

**But** : un visiteur ouvre le panneau sur le site d'un client, parle à un scénario, à un agent IA ou à l'équipe, et sa
conversation arrive dans l'Inbox comme une autre. Fermé à une liste d'espaces, SANDBOX d'abord.

**Conception** : [2026-12-23-live-chat-site-design.md](../specs/2026-12-23-live-chat-site-design.md). Lot 1 :
[le canal](2026-12-23-live-chat-lot-1-canal.md). Ce plan ne redit pas leurs raisons.

**Deux livraisons, une relecture chacune** : 2A le serveur (base, porte, panneau, réception), 2B la console et l'API
(réglage du widget, Inbox, contacts, réponse d'une application). Rien n'est visible d'un client avant 2B, et 2B ne l'est que
pour un espace de la liste.

## Contraintes de tout le lot

- 🔴 L'espace vient du WIDGET (son code, dans l'adresse), le visiteur vient du JETON signé. Jamais du corps d'une requête.
- 🔴 Une balise déjà posée continue de répondre exactement comme avant : le script d'un widget qui ouvre WhatsApp ne change pas
  d'un octet.
- Aucun texte ni en-tête ne nomme notre API en dur : la page s'ouvre sur l'adresse du script, qui sera celle d'une agence.
- Rien de ce que dit le navigateur n'est cru : un appui se retrouve dans ce qu'on a envoyé, un type de fichier se lit sur les
  octets, une langue se choisit chez lui.
- Rien n'est annoncé en public (aide, vitrine, doc de l'API, outils de Claude) : lot 6.
- Les tests existants du widget et de la réception WhatsApp passent sans être modifiés.

# Livraison 2A : le serveur

## Tâche 1 : la base

Un fichier, numéro lu au commit. `widgets.ouvre text not null default 'whatsapp'` (`whatsapp` ou `site`, CHECK) et
`widgets.chat jsonb` (nul : jamais réglé). La table est minuscule, mais `PgWidgetStore.lister` la lit à chaque message texte reçu :
🔴 la migration est en production AVANT que le code qui la lit n'arrive sur `main`. Elle part donc avec le lot 1, qui l'ignore.

**Interfaces** : `ReglageDuChat = { nom: string | null; accueil: string | null; phrases: string[]; whatsapp: boolean;
confidentialite: string | null }` et ses bornes (`web/lib/partage/widgets.ts` : 3 phrases de 60 caractères, accueil 300, nom
40), `lireReglageDuChat(v: unknown): ReglageDuChat` (jamais une erreur : ce qui ne se lit pas prend son défaut).

## Tâche 2 : le jeton du visiteur

`src/chat-site/jeton.ts`, HMAC dérivé de `AUTH_SECRET` pour ce seul usage, comme `src/emails-produit/desinscription.ts`.

- `signerVisiteur(tenantId, visiteurId, secret, le: Date): string` : `<visiteur>.<date>.<signature>`. L'espace est SIGNÉ, jamais
  écrit : le jeton vaut pour tous les widgets d'un espace et pour aucun autre.
- `lireVisiteur(jeton, tenantId, secret): { visiteurId: string; le: Date } | null`, en temps constant.
- `visiteurNe(tenantId, cle, secret): string` : l'identifiant du visiteur dérive d'une clé de 128 bits tirée par son navigateur. Un
  premier message renvoyé parce que sa réponse s'est perdue reste d'une seule personne, et n'arrive qu'une fois.
- `cleDeStockage(tenantId, secret): string` : l'empreinte courte sous laquelle le script range le jeton, une par espace.

**Tests** : un jeton d'un autre espace, retouché, tronqué, ou lu avec un secret vide, rend `null`.

## Tâche 3 : le message affiché, et l'appui

`src/chat-site/contenu.ts` et `src/chat-site/lecture.pg.ts`.

- `reponseDe(contenu, id): string | null` : le texte du bouton ou de la ligne qui porte cet identifiant ; un lien n'en est pas
  un.
- `PgLectureDuSite.fil(tenantId, visiteurId, depuis)` : les seules colonnes que le panneau montre (sens, texte, `contenu`, date),
  bornées à 100, la fin du fil à l'ouverture, et si un robot tient le fil ; `reponseProposee(tenantId, visiteurId, messageId, id)` ;
  `marquerLus(...)` pose `statut = 'read'` sur ce qui vient d'être montré. Un message sans `contenu` (l'équipe, l'API) montre son texte.
- `ouvertureAffichable(graphe): ContenuDuSite | null` (`src/chat-site/ouverture.ts`) : le premier bloc du scénario du widget, seulement
  un Message rapide à boutons ou une Question, sans donnée du contact ni fichier.

**Tests** : un visiteur ne lit que son fil, jamais celui d'un autre visiteur, d'un autre espace ni d'un numéro (intégration) ; un
identifiant absent du message est refusé ; un premier bloc qui nomme le prénom n'est pas affichable.

## Tâche 4 : la porte publique

`src/http/chat-site.ts`, module `chatSite`, classe `code-url`, fausse autorité dans `FAUSSES_AUTORITES`.

| Route | Ce qu'elle fait |
|---|---|
| `GET /chat/:code` | La page du panneau. Seule réponse de l'API qu'un autre site peut mettre dans un cadre |
| `POST /chat/:code/messages` | Un texte ou un appui. Rend le jeton au premier message |
| `GET /chat/:code/messages` | Ce qui est nouveau depuis un point |
| `GET /chat/:code/fichiers/:fichier` | Un fichier d'un message de ce visiteur, adresse signée d'un quart d'heure |
| `GET /chat/:code/essai` | Une page à nous qui porte la balise du widget |

- **Le jeton voyage dans un en-tête** (`x-chat-jeton`), jamais dans l'adresse. Pas de CORS : la page appelle sa propre origine.
- **En-têtes** : `ENTETES_SECURITE_API` reste posé partout ; la page et l'essai remplacent `content-security-policy` et retirent
  `x-frame-options` par une option de ROUTE (`config.entetes`), que le crochet lit. CSP de la page : `default-src 'none'`, le script par
  son empreinte `sha256`, Turnstile, images et vidéos de la même origine, `connect-src 'self'`, `frame-ancestors *`. Référent
  `strict-origin` : Turnstile demande sur quel site il tourne.
- **L'ordre de `POST`** : widget actif et ouvert sur le site, forme (`safeParse`, texte de 4 096 caractères au plus), jeton lu ou
  naissance (la clé, le défi vérifié), plafonds, appui retrouvé, place (lecture seule), mise en file. Un refus porte un code que le
  panneau traduit : `requete`, `indisponible`, `defi`, `trop`, `appui`, `conversation_effacee`. 🔴 Sans place, le message part quand
  même au worker : c'est sa porte qui prévient l'équipe, comme sur WhatsApp.
- **Turnstile** : `verifierAvecPanne(jeton, ip): 'accepte' | 'refuse' | 'muet'` à côté de `verifier`, inchangé ; `muet` passe, tenu
  par les plafonds. Clé du site absente : pas de défi, dit au démarrage.
- **Plafonds** (`src/chat-site/plafonds.ts`, table `compteurs_debit`), chacun réglable, 0 le coupe : 20 messages par minute et 200 par
  jour pour un visiteur, 20 nouveaux visiteurs par heure pour un réseau (`reseauDuClient`), 200 pour un espace.
- **La place** : `PgContactStore.aUnePlace(tenantId, visiteurId): Promise<boolean>`, la lecture d'`inconnusRefuses` extraite, jamais son
  effacement ; avec l'option du remplacement, oui.
- **Une fiche effacée** : jeton de plus de dix minutes sans fiche, donc 410, et le panneau repart à neuf. Plus jeune, elle est en
  train de naître.
- **Un fichier** : type lu sur les octets, `nosniff`, plages d'octets (sans elles un iPhone ne lit aucune vidéo). Ceux de la médiathèque
  se servent en flux ; les autres (une adresse du client, le visuel d'un modèle chez Meta) par le téléchargement gardé de l'envoi
  WhatsApp, quatre à la fois au plus, gardés cinq minutes en mémoire.

**Tests** : chaque refus et son code ; l'en-tête de cadre sur la page et sur elle seule ; un code inconnu et un widget qui ouvre WhatsApp
rendent la même absence ; un jeton d'un autre espace ne lit rien ; une plage d'octets.

## Tâche 5 : recevoir

File `chat-site-entrant` (`BASE_QUEUES`, 2 s, `FILES_NOTIFIEES`, rejeu dans le groupe, groupe = le visiteur) ; `src/chat-site/entrant.ts`,
sur le modèle de `src/application/entrant.ts`.

- `lireJobEntrantDuSite(data)`, `traiterEntrantDuSite(job, deps)`. L'ordre de la réception WhatsApp : déjà reçu, espace plein,
  `processInbound` avec le widget, automations, avance, remise. Identifiant du message : `site:<visiteur>:<numéro du navigateur>`.
- **STOP** : `messagesEcartes` et `processInbound` demandent `estUnStop(m)`, faux pour un visiteur. Une seule fonction pour les deux.
- **Le widget** : `arriveeParLeSite(tenantId, widget, m)`. L'étiquette `widget-<code>` ; le scénario du widget part quand personne ne
  suit et que le fil est neuf ou muet depuis plus de 24 heures, par le runner des automations et ses gardes.
- **Le premier message était déjà affiché** : le scénario démarre avec l'identifiant `…:ouverture`, puis le geste lui est donné comme
  réponse par l'avance. Sinon le message est consommé, comme la phrase d'un widget sur WhatsApp.
- `processTriggers`, `demarrageParLeRunner` et 🔴 l'avance commune du worker (`avanceDesParcours`, `src/worker.ts`, `'whatsapp'` en
  dur) lisent le canal sur l'adresse (`canalDuFil`). Sans la dernière, chaque réponse d'un visiteur serait écartée par l'exécuteur, puis
  déclarée prise par le parcours : il n'aurait aucune réponse. Tenu par un test du câblage, qui passe le vrai `avanceDesParcours`.

**Tests** : la même suite d'événements par les deux canaux mène aux mêmes blocs ; un message redonné ne refait rien ; STOP ne désabonne
personne et n'est compté nulle part ; un contact bloqué ne reçoit rien ; retour après 24 heures ; un parcours qui attend garde la main ;
appui sur l'ouverture.

## Tâche 6 : la bulle et le panneau

- `src/chat-site/bulle.ts`, servie par la même route que le script de WhatsApp, dont elle partage le style et l'icône. Elle ouvre un
  cadre (380 par 600, plein écran sous 640 px), range et rend le jeton par `postMessage`, origine vérifiée des deux côtés. Stockage refusé
  par le navigateur : le jeton vit le temps de la page. Pas de « prêt » au bout de huit secondes : WhatsApp, ou « indisponible ».
- `src/chat-site/panneau.client.js` et `panneau.css`, lus au démarrage, écrits dans la page. Un fichier JavaScript simple, sans
  construction : textes, boutons, liste, cartes, images, vidéos et fichiers, saisie, reprise, langue du navigateur (français, anglais).
- Relecture : 2 s pendant l'échange, 0,7 s juste après un envoi, 10 s au bout de cinq minutes, rien quand le panneau est fermé ou
  l'onglet caché.
- Tout se pose par `textContent` et des propriétés ; un lien n'est suivi que s'il est en `http` ou `https`.
- Accessible : rôle `log` pour le fil, saisie étiquetée, Échap ferme, focus rendu à la bulle.

**Tests** : le script et le panneau EXÉCUTÉS contre un faux DOM, avec des textes hostiles ; deux appuis rapides n'en envoient qu'un ;
une réponse perdue se renvoie sous le même numéro.

## Tâche 6 bis : ce que la relecture du lot 1 a trouvé, à lever avant d'ouvrir la porte

- **L'identité, au-delà du numéro** : pour un visiteur, un appel API ou un outil de l'agent dont un paramètre vient de l'e-mail ou de la
  référence (`external_id`) de la fiche est refusé quand cette donnée est VIDE, comme il l'est déjà pour le numéro : vide, l'appel
  chercherait « les commandes de personne » et pourrait rendre celles de tous. Remplie par le visiteur, elle part, comme sur WhatsApp.
- **L'équipe est prévenue** : l'e-mail « une conversation attend votre équipe » part aussi pour un visiteur, sans fin de fenêtre ni numéro
  masqué (`src/inbox/store.pg.ts`, `src/emails-produit/alertes.ts`).
- **HubSpot** : une conversation de visiteur n'entre pas dans l'Inbox HubSpot (`src/hubspot/inbox.ts`) et n'est pas relancée
  (`src/analysis/passages-hubspot.ts`) ; la liste et la carte de la page « Messaging Me » disent la même fenêtre.
- **Le canal dit à l'application du client** : `agent.action`, la réponse de `POST /v1/messages/whatsapp` et le besoin de réponse lisent
  `canalDuFil` ; `/v1/conversations` dit qu'on peut répondre à un visiteur, là où `windowExpiresAt` nul veut dire « fermée ».
- **Deux gestes muets sur le site** : l'ancien bouton d'un modèle rejoue sa branche (`src/workflow/bouton-apres-parcours.pg.ts` lit
  `template_name`, que `src/chat-site/envois.ts` n'écrit pas), et « A cliqué sur le lien » part (`src/workflow/executor.ts` y annonce
  `'whatsapp'`, écarté ensuite pour un visiteur).
- **Un modèle sans bouton**, dans un espace où l'agent de Meta répond : le scénario continue, comme sur WhatsApp
  (`src/workflow/engine.ts`, `mbaActif`).
- **Le refus du RCS** dit « Passez par WhatsApp », ce qui n'a pas de sens devant un visiteur : la tâche 8 retire le RCS de sa
  conversation, ce refus ne s'affiche donc plus.
- **Les tests** : un bloc agent et un bloc condition dans le scénario joué par les deux canaux ; le vrai câblage de `affichage`
  (`src/workflow/wiring.ts`) ; « rien vers HubSpot » joué sur les chemins ci-dessus ; l'inventaire des envois (`tests/visiteur-chemins.test.ts`)
  voit aussi `rcsProvider.send(` et une enveloppe Meta écrite sur plusieurs lignes.

# Livraison 2B : la console et l'API

## Tâche 7 : le réglage du widget

`src/widgets/gestion.ts` accepte `ouvre` et `chat` hors de `CHAMPS` (que lisent les outils de Claude), refusés par leur nom à un espace
hors de la liste. `web/components/WidgetFormulaire.tsx` : le choix, les champs, l'aperçu du panneau, « Voir le chat », les deux
avertissements (personne n'est identifié sur le site ; ce scénario contient un formulaire que le chat n'affiche pas). La phrase et le
QR code ne s'affichent plus quand la bulle ouvre le chat sans WhatsApp.

## Tâche 8 : l'Inbox et les contacts

- `nomSansProfil` et `nomDeLaFiche` dans `web/lib/partage/visiteur.ts` : « Visiteur 3f9a » au lieu d'un `+site_…`, partout où un numéro
  s'affiche, et la recherche de l'Inbox le trouve sous ce nom.
- Pastille « Site » ; ni modèle, ni RCS, ni fichier, ni compte à rebours de 24 heures pour un visiteur.
- « Identifiant du visiteur » en lecture seule dans la fiche ; « Est un visiteur du site » en filtre et en condition de scénario, écrits
  une fois dans `web/lib/partage/contact-filters.ts`. L'audience d'une campagne se lit sans eux (`horsVisiteurs`).

## Tâche 9 : « Votre application » et le CSM

`POST /v1/messages/site` sur le modèle de `/v1/messages/rcs`, avec les mêmes clés que lui (`contactId`, `externalId`…) et non un
`visitorId` : l'événement « besoin de réponse », qui y renvoie pour un visiteur (`reply_with`, `src/evenements/besoin-reponse.ts`),
porte déjà `contact.id`, et un programme qui répond sur WhatsApp marche sans rien changer. Un contact WhatsApp y est refusé. `REFUS_NORMAUX`
(`src/csm/suivi/controle.ts`) apprend le refus de « Envoyer au MBA » pour un visiteur.

## Ce que les tests ci-dessus ne disent pas, et qui mordrait

1. Le site du client interdit les cadres étrangers (`frame-src`) : la bulle s'ouvre sur du vide. Le script le voit (la page ne dit
   jamais « prête ») et propose WhatsApp (tâche 6).
2. Deux onglets du même site : deux premiers messages feraient deux visiteurs. Le jeton rangé par le premier est relu avant l'envoi
   du second (tâche 6).
3. Un widget éteint ou repassé sur WhatsApp pendant qu'un panneau est ouvert : `indisponible`, jamais une boucle de relectures (tâche 4).
4. Le worker en retard : le visiteur voit son message tout de suite, « envoi » puis « envoyé », et la relecture ne le double pas
   (tâche 6).
5. Un scénario modifié entre l'affichage de l'ouverture et l'appui : l'appui ne correspond plus au premier bloc, le texte du bouton est
   traité comme un message écrit (tâche 5).

## Méthode de livraison

**Implémenteur par lot et une relecture du diff par livraison**, parce que la porte est publique, qu'elle écrit dans la base de tous les
clients et que la réception partagée avec WhatsApp est touchée. Un seul implémenteur, cette session.

**L'essai réel qui clôt le lot**, en SANDBOX : le même scénario à boutons joué sur la page d'essai, sur un vrai site étranger et sur
WhatsApp, puis une réponse de l'équipe à chacun ; depuis un iPhone, un Android et un ordinateur.

## Déploiement

1. La migration part avec le lot 1 (`migration=avant`). 2A : le code, `migration=aucune`, liste vide. Turnstile : Julien ajoute
   l'adresse de l'API au widget Cloudflare.
2. 2B : l'API d'abord, puis la console (elle est publiée à chaque push : l'écran tolère une API sans `ouvre`).
3. `CHAT_SITE_ESPACES` reçoit SANDBOX, puis l'essai.

**Retour arrière** : `CHAT_SITE_ESPACES` vide referme la porte sans déployer de code ; les bulles repassent sur WhatsApp en deux minutes.
