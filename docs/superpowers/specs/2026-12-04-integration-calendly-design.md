# Intégration Calendly : conception (2026-12-04)

Décisions de Julien du 2026-12-04, prises pour un client à 12 espaces (un par école et par campus, plusieurs
commerciaux par espace) : une vraie intégration réutilisable plutôt que le webhook entrant ; un jeton collé ; une
organisation Calendly ou plusieurs comptes de commerciaux par espace, les deux cas ; une annulation remet à Non ; ouverte
en Pro et au-delà. Le cadrage du client vit dans `docs/prive/` (non versionné).

## Intention

Un client fait prendre rendez-vous sur Calendly depuis WhatsApp, avec le lien du conseiller de chaque contact. Il veut
lire sur la fiche si le contact a réservé, et pour quand : pour relancer ou remonter à ses commerciaux ceux qui n'ont pas
réservé, et pour rappeler le rendez-vous à ceux qui l'ont fait (automation « avant ou après une date », qui existe). Sans
monter lui-même un webhook entrant, qui demande aujourd'hui une création d'abonnement par l'API de Calendly, une question
« numéro de portable » ajoutée au formulaire de réservation de chaque commercial, et un rapprochement par ce numéro.

## Objectifs

- Une réservation faite depuis un bouton envoyé par Messaging Me écrit sur la fiche du contact : RDV pris (Oui), la date
  et l'heure du RDV, la même date en clair dans le fuseau de l'espace, le nom du conseiller, le type de rendez-vous, et de
  quoi déplacer ou annuler le RDV depuis un bouton de modèle.
- Une annulation remet RDV pris à Non et efface la date, sauf s'il reste au contact un autre RDV actif ; un déplacement
  change la date et garde Oui. Les rappels « avant une date » suivent d'eux-mêmes (un report redonne un rappel, une date
  effacée n'en donne plus).
- Plusieurs comptes Calendly par espace (un par commercial), et un compte d'organisation partagé par plusieurs espaces.
- Trois déclencheurs d'automation : « RDV pris », « RDV annulé », « RDV déplacé », qui lancent un scénario pour le contact.
- Le rattrapage : les réservations faites pendant une coupure, par un compte ajouté à un espace déjà branché, ou depuis
  un lien marqué à la main avant le branchement (le cas de l'import du premier client), se relisent dans l'historique de
  Calendly et s'appliquent par le même traitement que le webhook.

## Non-objectifs

- Réserver depuis la conversation (l'agent qui lit les créneaux) : c'est le niveau « Dans la conversation » du besoin
  « agenda » du CSM, par connecteur API.
- La connexion OAuth (« Connecter Calendly ») et le lien de connexion à envoyer aux commerciaux : écartés par Julien au
  profit du jeton collé pour ce lot.
- Une confirmation WhatsApp automatique à la réservation : un scénario sur « RDV pris » la fait, si le client la veut.
- Les rendez-vous pris sans passer par un bouton de Messaging Me (lien donné par e-mail, sur le site) : ignorés et
  comptés, jamais rapprochés.

## Limites assumées

- **Seuls les BOUTONS lien sont marqués**, comme seuls les boutons sont suivis (décision de Julien du 2026-08-20 sur les
  liens suivis). Un lien de réservation écrit dans le TEXTE d'un message (par l'agent, dans l'Inbox, dans une variable
  de modèle) part tel quel, et sa réservation est ignorée et comptée. Un parcours qui doit faire réserver envoie un
  bouton ; la consigne d'un agent le dit (il lance le scénario du bouton, il n'écrit pas le lien).
- **Un lien transféré réserve au nom du contact d'origine** : si un proche réserve avec le bouton reçu par le contact, le
  RDV s'écrit sur la fiche du contact. C'est la limite de tout suivi de lien, déjà dite pour les clics d'un message
  transféré ; la fiche d'aide le dit en une phrase.

## Anti-objectifs (raté même si ça marche)

- 🔴 Un RDV écrit sur la fiche d'un AUTRE espace. Le rapprochement ne cherche que parmi les espaces qui ont branché le
  compte Calendly qui a reçu la réservation, avec le filtre `tenant_id` sur chaque requête (le rôle de l'application
  contourne la RLS).
- 🔴 Un RDV écrit sur la mauvaise fiche : jamais de rapprochement par le numéro, le nom ou l'e-mail tapés dans Calendly.
- 🔴 Un déplacement qui efface la date du nouveau RDV, ou qui fait passer la fiche par Non (et partir « RDV annulé »).
  Calendly envoie une annulation marquée `rescheduled: true` et une réservation, dans un ordre non garanti.
- 🔴 Un contact qui a encore un RDV actif et dont la fiche dit Non, parce que son AUTRE RDV a été annulé.
- 🔴 Un appel non signé, ou rejoué, qui écrit sur une fiche.
- Un abonnement coupé en silence : Calendly réessaie pendant 24 h puis désactive l'abonnement ; l'écran doit le dire et
  le branchement le recréer, rattrapage compris.
- Débrancher un compte dans un espace qui coupe la remontée des autres espaces qui l'ont branché.

## Contraintes (faits relevés)

Relevés le 2026-12-04 sur developer.calendly.com (« Webhooks overview », « Create Webhook Subscription », « See how
webhook payloads change when invitees reschedule events », schéma du webhook), sauf ce qui est marqué « à relire » :

- Les webhooks de Calendly sont offerts sur toutes ses offres, gratuite comprise, depuis le 2026-11-06 (fiche Calendly du
  CSM, `src/csm/outils-du-client.ts`, et ses sources).
- Un abonnement ne se crée QUE par l'API (`POST /webhook_subscriptions` : `url`, `events`, `organization` toujours
  requis, `scope`, `user` ou `group` selon la portée, `signing_key` facultatif), avec un jeton personnel (« Personal
  access tokens » des outils de développeur). Portée `organization` (jeton d'un administrateur ou du propriétaire : toutes
  les réservations de ses membres), `group` (administrateur de l'organisation ou du groupe) ou `user` (tout membre, pour
  lui-même). Sans le droit, 403. Événements `invitee.created` et `invitee.canceled`.
- 🔴 **Depuis 2026, un jeton personnel neuf n'a AUCUN accès sans les droits (scopes) cochés à sa création**
  (« Scopes » sur developer.calendly.com, relu le 2026-12-04) : `users:read` (`GET /users/me`), `organizations:read`
  (le rôle), `webhooks:write` (créer, lire, supprimer l'abonnement ; il inclut `webhooks:read`), `scheduled_events:read`
  (le rattrapage, et la lecture des invités qu'exige la réception des livraisons). Un droit manquant rend 403 ; la carte
  nomme alors les quatre. Un jeton créé avant la règle garde l'accès complet.
- 🔴 **Sans `signing_key`, un abonnement créé avec un jeton personnel n'est PAS signé du tout.** La clé est donc fournie à
  la création ; Calendly ne la rend jamais ensuite : elle se garde chez nous, chiffrée. La signature :
  `Calendly-Webhook-Signature: t=<horodatage unix>,v1=<hex>`, où `v1` = HMAC-SHA256 de la clé sur `"<t>." + corps brut`
  (les octets reçus, avant toute lecture du JSON). Les exemples de Calendly refusent un horodatage de plus de 180 s.
  `v1` ne sert pas de clé d'idempotence.
- Les paramètres `utm_*` de l'adresse de réservation reviennent dans l'objet `tracking` de l'invité (`utm_campaign`,
  `utm_source`, `utm_medium`, `utm_content`, `utm_term`, `salesforce_uuid`) : vérifié dans le webhook. La liste des
  invités d'un rendez-vous (`GET /scheduled_events/{uuid}/invitees`, le rattrapage) rend le même objet Invitee ; l'essai
  réel le confirme (une réservation d'avant le branchement, remontée par le rattrapage).
- Un report fait deux livraisons : `invitee.canceled` de l'ancien invité (`rescheduled: true`, `new_invitee` = adresse du
  nouveau), et `invitee.created` du nouveau (`old_invitee` = adresse de l'ancien). La doc les donne dans cet ordre ; la
  fiche Calendly du CSM le dit non garanti, et le traitement ne compte pas dessus. Deux invités distincts : ne pas les
  fusionner.
- `scheduled_event.start_time` arrive en heure universelle, à la microseconde (`2026-12-07T13:00:00.000000Z`).
- L'invité porte ses adresses pour déplacer et pour annuler (`reschedule_url` : `https://calendly.com/reschedulings/<id>`,
  `cancel_url` : `https://calendly.com/cancellations/<id>`). Un bouton de MODÈLE n'accepte un champ qu'après le nom du
  site (règle « un lien propre à chaque contact ») : la fiche porte de quoi compléter `https://calendly.com/...` dans le
  modèle, pas l'adresse entière.
- Livraison : délais de 10 s pour se connecter et de 15 s pour lire ; toute réponse hors 2xx (redirection comprise) est un
  échec, réessayé avec un délai croissant pendant 24 h au plus ; ensuite l'abonnement passe `state: disabled` et il faut le
  SUPPRIMER puis en créer un neuf (`retry_started_at` date le premier échec non résolu). 🔴 **Une réponse 410 supprime
  l'abonnement sur-le-champ, sans nouvel essai** : notre route ne le rend que pour un compte disparu de chez nous (un
  compte sans clé ou sans branchement rend 401, Calendly réessaie : décision du 2026-12-04, jaune 6 de la relecture).
- `GET /scheduled_events` : `organization` (portée organisation) ou `user` (un conseiller), `min_start_time`, `sort=
  start_time:asc`, `count` (100 au plus) et `page_token` ; le rattrapage lit par passes et reprend au dernier début lu.
- Hôte fixe `api.calendly.com` : `fetch` avec `withRetry`, pas la garde d'adresse publique (comme Batch et Klaviyo).
- Le jeton se chiffre par `ENCRYPTION_KEY`, ne se réaffiche jamais, et son branchement comme son débranchement entrent
  au journal des actions.
- Offre : Pro et au-delà, par la fonction `console` (la console elle-même), SANS fonction d'offre neuve, comme Klaviyo
  (décision de Julien du 2026-12-04 pour Klaviyo, reprise ici) : `toutes('console')` sur les routes d'espace, rien à
  ajouter à `src/offres/offres.ts` ni à la parité des offres. La Free voit la carte et le lien vers le Pro.
- Les gardes du dépôt qu'un module de routes neuf doit satisfaire : `tests/scope-tenant.test.ts` (les routes d'espace),
  `tests/parite-hors-espace.test.ts` (la route signée et sa raison), `tests/parite-adresses.test.ts`, et l'auto-attaque
  (`npm run auto-attaque`, jouée par le job `unit`) : un module hors classe `tenant` y déclare sa fausse autorité dans
  `FAUSSES_AUTORITES`, sinon la CI rougit alors que `npm test` est vert.
- Une table qui garde des données d'un contact (rendez-vous, invité) est nommée par la purge RGPD : sa migration part
  SEULE, appliquée avant le code (règle du `CLAUDE.md`).
- La fonction livrée embarque tout : sa section de `features.md`, sa fiche d'aide, le manuel, la page Intégrations de la
  vitrine, les outils de Claude (un état de l'intégration, les trois déclencheurs dans `create_automation`), et la ligne
  Calendly du CSM (`src/csm/outils-du-client.ts`) qui doit désormais conduire à l'intégration native.

## Approches

**Le rapprochement d'une réservation et d'une fiche.**
- **R1, retenue : l'identifiant de la fiche voyage dans l'adresse de réservation**, en `utm_content`. Calendly le rend
  dans `tracking`, et la réservation se range sur la fiche qu'il désigne, cherchée parmi les espaces qui ont branché le
  compte. Rien à ajouter au formulaire de réservation, aucune faute de frappe possible, et plusieurs espaces sur un même
  compte se départagent d'eux-mêmes. L'identifiant (un uuid) est opaque, non devinable, et n'ouvre rien sans session.
- R2, écartée : le numéro tapé dans une question « Phone number » du formulaire de réservation (ce que fait le webhook
  entrant). Question à ajouter chez chaque commercial, fautes, autre numéro que celui de WhatsApp.
- R3, écartée : le jeton public des liens suivis (`contacts.jeton_public`, `src/links/jeton-contact.ts`). Il ne naît
  qu'au premier lien SUIVI : un bouton de message rapide n'en crée pas (son adresse part en clair, voir « Marquer les
  liens »), et un lien préparé à l'import, avant tout envoi, ne pourrait pas le porter.

**La connexion.** Le jeton collé est retenu (décision de Julien) : le plus petit lot, aucune application à déclarer chez
Calendly. L'OAuth avec un lien de connexion à envoyer aux commerciaux reste la suite naturelle si la diffusion le
demande (non-objectif de ce lot).

**L'abonnement.**
- **Retenu : un abonnement par compte Calendly**, partagé par les espaces qui branchent le même compte (un jeton
  d'organisation collé dans douze espaces fait UN abonnement). L'événement arrive une fois, et l'identifiant de la fiche
  désigne l'espace.
- Écarté : un abonnement par espace. Avec une organisation partagée par douze espaces, chaque réservation arriverait
  douze fois, et onze espaces devraient la reconnaître comme étrangère.
- Un même invité peut quand même arriver deux fois (le jeton d'un commercial dans un espace, celui de son organisation
  dans un autre) : le traitement est idempotent sur l'invité et l'événement.

**L'état de la fiche.**
- **Retenu : la fiche se RECALCULE depuis les RDV reçus du contact.** Chaque invité reçu est gardé (sa fiche, son
  espace, sa date, actif ou annulé, remplacé par qui), et la fiche montre le prochain RDV actif. L'ordre d'arrivée ne
  compte plus : un report reçu à l'envers, un rattrapage qui relit le passé ou deux RDV dont l'un s'annule donnent la
  même fiche. La table existe de toute façon pour l'idempotence, et elle désigne une fiche : nommée par la purge, sa
  migration part seule, avant le code.
- Écarté : le dernier événement écrit la fiche. Une annulation remettrait Non alors qu'un autre RDV tient, et l'ordre non
  garanti d'un report ferait passer la fiche par Non.

## Conception

### Brancher un compte (Tools > Intégrations, volet « Calendly »)

- Le modèle est Batch, l'intégration « clé collée » du dépôt : secret chiffré par `encryptSecret` (`src/crypto/secretbox.ts`)
  et jamais rendu, module `src/http/integration-<nom>.ts` monté sous la garde admin
  (`entree(…, 'tenant', …, toutes('console'))` dans `src/server.ts`), corps lu par Zod `.strict()`, journal
  `integration.modifiee` / `integration.debranchee`, carte dans un `VoletIntegration` de
  `web/app/integrations/page.tsx` gardée par `useFermeture`. Différence avec Batch : plusieurs comptes par espace, et un
  même compte dans plusieurs espaces.
- On colle un jeton personnel. Le test lit le compte (`GET /users/me`, puis son organisation et son rôle) et affiche ce
  que le jeton couvre : « Organisation X, toutes les réservations de ses membres » pour un administrateur, « Les
  réservations de Jean Dupont » sinon. Le branchement crée (ou rejoint) l'abonnement avec notre clé de signature, puis
  lance le rattrapage.
- Plusieurs comptes par espace, listés avec leur portée, l'état de leur abonnement (actif, désactivé par Calendly, jeton
  refusé), la dernière réservation reçue, et sur sept jours le nombre de RDV rangés et de RDV ignorés (sans bouton de
  Messaging Me). « Relire l'historique » et « Débrancher » par compte.
- Débrancher retire le compte de CET espace ; l'abonnement n'est supprimé chez Calendly que lorsque plus aucun espace ne
  l'utilise.
- Les champs de fiche de l'intégration sont déclarés au premier branchement (`ensureFieldByKey`), avec des clés fixes
  préfixées comme les champs `hs_*` de HubSpot : RDV pris (Oui ou Non), date du RDV (`datetime` : `normaliserDate`
  garde l'heure universelle de Calendly telle quelle), date en clair (texte), conseiller (texte), type de rendez-vous
  (texte), et ce qu'il faut à un bouton de modèle pour déplacer et pour annuler. Les noms affichés sont lisibles
  (« RDV pris (Calendly) »). Ils s'écrivent par `ecrireChampsFiche` (`src/crm/contact-store.pg.ts`), comme le lien de
  suivi Shopify : sans événement d'automation, les déclencheurs de l'intégration s'en chargent.

### Marquer les liens

- L'invariant : l'adresse `calendly.com` d'un BOUTON lien, ouverte par un contact connu d'un espace qui a au moins un
  compte branché, porte `utm_content=<identifiant de la fiche>`, plus nos UTM habituels quand elle n'en porte aucun
  (`src/links/utm.ts` : `utm_source=whatsapp`, `utm_medium=messagingme`, la règle de `avecUtm`). La reconnaissance ne
  lit que `utm_content`, cherché parmi les fiches des espaces branchés au compte.
- La marque ne se pose qu'à partir du premier branchement d'un espace : les envois d'un espace qui n'a rien branché ne
  changent pas, et ses propres UTM non plus.
- Deux chemins, mesurés le 2026-12-04, et la marque se pose sur chacun :
  - le bouton lien d'un message de SESSION (bloc « message rapide ») part EN CLAIR : `lienPourLeContact`
    (`src/workflow/engine.ts`) remplit les champs, puis `sendCtaUrl` (`src/meta/client.ts`) l'envoie, sans lien suivi
    ni jeton. C'est le chemin du bouton RDV, dont toute l'adresse vient souvent d'un champ de la fiche : la marque
    s'ajoute à l'envoi ;
  - le bouton lien d'un MODÈLE passe par `/r/<code>/<jeton>` (`src/http/links.ts`), qui résout le contact au clic puis
    applique `avecUtm` avant la redirection : la marque s'ajoute là, au même endroit. Un champ n'y est admis qu'après le
    nom du site (`refusChampsUrl`) : un modèle porte `https://calendly.com/…` en dur.
  Le constructeur fait l'inventaire de tous les chemins qui envoient un bouton lien (Inbox, agent, RCS compris) et le
  tient par un test, comme `tests/lib-adresse-privee.test.ts` tient ceux des adresses saisies.
- Un lien préparé à la main au même format (l'identifiant de la fiche en `utm_content`) est respecté, jamais marqué une
  seconde fois. Une adresse qui porte déjà un `utm_content` qui n'est pas le nôtre : le constructeur tranche (le
  remplacer, ou la laisser et compter la réservation comme ignorée).
- Un contact inconnu (message parti sans fiche) : pas de marque, la réservation sera ignorée et comptée.

### Recevoir

- Une route par compte, `POST` sur une adresse dérivée de `PUBLIC_API_URL` (jamais du domaine de la console), de classe
  `signature-service` dans le registre `modulesDeRoutes`, avec sa raison dans `tests/parite/hors-espace.ts`. Ces
  modules n'ont ni garde, ni étape d'espace, ni étape d'offre : le handler vérifie lui-même que l'espace a la fonction
  `console` (comme `src/http/hubspot-events.ts` vérifie `crm`). Le corps brut est déjà rangé dans `req.rawBody` par l'analyseur JSON de
  `registerReceiver`.
- Elle vérifie la signature avec la clé du compte, refuse un horodatage trop vieux (180 s, comme les exemples de
  Calendly) et une signature fausse (jamais par un 410), puis TRAITE dans la requête, comme Shopify et Stripe : aucune
  file neuve. Le traitement est court (quelques écritures et un événement d'automation enfilé), bien sous les 15 s de
  Calendly ; une panne de notre côté rend un 5xx, et Calendly réessaie pendant 24 h.
- Le traitement, le même pour le webhook et pour le rattrapage :
  1. lit `tracking.utm_content` et cherche la fiche qu'il désigne parmi les espaces branchés à ce compte, `tenant_id`
     dans chaque requête ; pas de `utm_content`, ou une fiche introuvable ou supprimée : ignoré et compté ;
  2. range l'invité dans la table des RDV reçus (une ligne par invité : fiche, espace, date, conseiller, type, de quoi
     déplacer et annuler, actif ou annulé, et l'invité qui le remplace). Une réception déjà vue pour cet invité et cet
     événement ne refait rien (sur le modèle de `shopify_evenements` et de `reserverEvenement`) ;
  3. `invitee.canceled` avec `rescheduled: true` ne retire pas son RDV tant que l'invité qui le remplace n'est pas
     arrivé : la fiche ne passe jamais par Non pendant un report ;
  4. recalcule la fiche depuis les RDV actifs du contact : le prochain à venir (à défaut le plus récent) donne RDV pris
     = Oui, sa date, sa date en clair (fuseau de l'espace), son conseiller (l'hôte du rendez-vous), son type et de quoi
     le déplacer ou l'annuler ; aucun RDV actif : RDV pris = Non, date et liens effacés ;
  5. compare la fiche avant et après, et en tire au plus un déclencheur (section suivante).

### Les déclencheurs

« RDV pris », « RDV annulé », « RDV déplacé », proposés dans Automations dès qu'un compte est branché, par le chemin
général des automations, celui du webhook entrant : trois types dans `AUTOMATION_TRIGGER_KINDS` et `FENETRE_AU_DEPART`
(`web/lib/partage/automations.ts`), `matchesTrigger` (`src/automation/match.ts`), la validation de
`src/http/automations.ts`, puis `enfilerEvenementAutomation` vers la file `automation-event` et `runAutomations`. Ils
arrivent à froid comme « tag posé » : le scénario commence par un modèle s'il écrit au contact, ou ne fait que des
actions (écrire dans Google Sheets, poser un tag, prévenir l'équipe). Ce ne sont pas des chemins de masse : une
réservation lance au plus un scénario.

Ils suivent l'état de la FICHE, pas les événements de Calendly : Non vers Oui, « RDV pris » ; Oui vers Non, « RDV
annulé » ; Oui vers Oui avec une autre date, « RDV déplacé ». Un report fait donc un seul « RDV déplacé », quel que soit
l'ordre de ses deux livraisons, et l'annulation d'un RDV quand un autre tient n'en fait aucun. Pendant un rattrapage, un
déclencheur ne part que si le RDV qu'il concerne est encore à venir : relire trente jours d'historique ne fait pas
partir une rafale de messages sur des RDV passés.

### Rattrapage et surveillance

- Le rattrapage relit `GET /scheduled_events` du compte (organisation ou utilisateur) depuis une date (le branchement :
  trente jours en arrière ; « Relire l'historique » : la date choisie), puis les invités de chaque rendez-vous, annulés
  compris, et passe chaque invité dans le même traitement que le webhook. L'idempotence et la fiche recalculée le
  rendent rejouable sans dégât.
- Une tâche périodique relit l'état de chaque abonnement (`state`, `retry_started_at`). Désactivé par Calendly : il est
  supprimé puis recréé avec une clé neuve, le rattrapage repart de la dernière réception, et l'écran le dit. Jeton refusé
  (401, 403) : la remontée de ce compte s'arrête, la carte demande un jeton neuf, et une ligne va au journal des erreurs.

## Ce qui reste au constructeur

- Les noms des tables et des clés de champs.
- La forme exacte de ce que la fiche garde pour les boutons « Déplacer » et « Annuler » d'un modèle.
- Le pas de la surveillance des abonnements, et le délai de fraîcheur de la signature.
- La forme de l'outil d'état de Claude (outil neuf, ou extension d'un existant).
- Les points exacts du code où la marque s'ajoute, tant que l'invariant « Marquer les liens » tient sur tous les chemins
  d'envoi d'un bouton lien.
- Ce que devient un RDV remplacé dont le nouvel invité n'arrive jamais (une livraison perdue) : le rattrapage suivant le
  rattrape, ou un délai au-delà duquel le remplacé cesse de compter.

## Essai réel qui clôt le lot

Un compte Calendly gratuit, son jeton collé dans un espace de test. Un scénario envoie au +33633921577 le bouton vers ce
compte ; réservation depuis le téléphone : la fiche passe à RDV pris = Oui avec la date et la date en clair, et le
scénario de « RDV pris » part. Déplacement : la nouvelle date, toujours Oui, un seul « RDV déplacé ». Un second RDV pris
puis le premier annulé : la fiche reste Oui, sur le second. Annulation du dernier : Non, date vide. Un appel forgé sans
signature valide est refusé. Une réservation faite AVANT le branchement, depuis un lien marqué à la main, remonte par le
rattrapage. Le même jeton branché dans un second espace de test ne fait pas un second abonnement, et une réservation du
premier espace ne touche rien dans le second.
