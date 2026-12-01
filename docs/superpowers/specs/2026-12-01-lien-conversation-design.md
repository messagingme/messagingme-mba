# Le lien de la conversation sur la fiche contact : design

Date : 2026-12-01. Taille : petit lot.

## Intention

Dès qu'une conversation existe avec un contact (il nous a écrit, ou on lui a envoyé un modèle, un bloc de scénario,
une campagne, une réponse de l'IA), sa fiche du mini-CRM porte un champ de base **« Lien de la conversation »**
(`lien_conversation`) : l'adresse qui ouvre l'Inbox de la console directement sur ce fil. Le CSM virtuel (outils MCP),
les scénarios (`{{lien_conversation}}`), l'API publique, les webhooks et l'export CSV le lisent tous, pour renvoyer un
humain vers la bonne conversation par le code.

## Buts, non-buts

- Buts : le champ est présent sur chaque lecture de fiche, et il ouvre le bon fil dans le bon espace, quel que soit
  l'espace auquel la personne est connectée.
- Non-buts : la poussée vers une propriété de contact HubSpot (lot suivant, choix de Julien) ; une poussée Salesforce.
- Anti-but : un lien qui ouvre une Inbox vide sans rien dire, ou un champ que l'API ou un scénario pourraient écraser.

## Faits qui contraignent

- Un seul fil par contact et par espace (`unique (tenant_id, wa_id)`), créé par l'upsert de `upsertConversationByWaId`
  à l'entrant comme à la sortie. Le lien ne change donc jamais une fois le fil créé.
- `conversations (contact_id)` est déjà indexé (0039) : la recherche du fil d'un contact ne demande aucune migration.
- Le lien est fabriqué aujourd'hui à quatre endroits, sans l'espace : `src/socle.ts:354` (e-mail de passage à l'équipe,
  tâche HubSpot, analyse poussée), `src/mcp/ecran.ts:74`, `src/crm/contact-history.pg.ts:496`,
  `src/stats/conversation-stats.pg.ts:428`.

## Approches

- **A, retenue par Julien : calcul à la lecture.** Un fragment SQL unique trouve l'identifiant du fil du contact ; une
  fonction unique fabrique l'adresse. Aucune migration, aucun rattrapage, suit tout renommage de la console.
- B, écartée : recopier `conversation_id` sur `contacts`. Migration, rattrapage, écriture de plus sur le chemin chaud
  des envois, et une copie qui peut manquer puisque l'écriture du fil est au mieux.
- C, écartée : une vue « fiche enrichie ». Six requêtes à réécrire et un plan d'exécution changé sur la liste des contacts.

## Design

1. **Une fonction d'adresse** : `lienConversation(tenantId, conversationId)` rend
   `${APP_URL}/inbox?c=<fil>&e=<espace>`. Les quatre fabricants actuels passent par elle (chemins relatifs compris :
   une variante qui rend le chemin seul, pour les écrans de la console et l'écran MCP).
2. **Un fragment SQL** qui donne l'identifiant du fil d'un contact (par `contact_id`, dans l'espace du contact).
   Il est importé par les six lectures de fiche :
   - variables de scénario (`getResolvableByPhone`, puis `contactVars`, `src/crm/render.ts:40`) ;
   - MCP : `contactPublic` (`get_contact`, `search_contacts`) et la projection de `find_contacts` ;
   - API publique : `lireFicheApi` puis `formaterFicheApi` (`GET /v1/contacts/:id`, `POST /v1/contacts/search`) ;
   - webhooks : `contactPublic` des événements, et la copie faite à la main dans `besoin-reponse.ts` passe par lui ;
   - export CSV : une colonne exportable de plus ;
   - fiche de la console : une ligne « Lien de la conversation » avec un bouton Copier, à côté de « Identifiant API ».
3. **Le champ de base** `lien_conversation` entre dans `SYSTEM_FIELD_KEYS`, en lecture seule : refusé à l'écriture
   (API, scénario, MCP `set_contact_field`, import), slug réservé pour les champs perso, vide tant qu'aucun fil n'existe.
   Il n'est pas proposé comme source de variable d'un modèle Meta `{{1}}` (on ne l'envoie pas au client).
4. **L'Inbox lit `?e=`** : si l'espace diffère de celui de la session, elle appelle le changement d'espace existant
   (`POST /changer-espace`) puis recharge la même adresse ; refusé (404, session d'observation), elle affiche
   « Cette conversation appartient à un espace auquel vous n'avez pas accès ». Sans `e`, comportement inchangé
   (les liens déjà envoyés continuent de marcher).
5. **Un test d'inventaire** exige que chaque lecture de fiche nommée ci-dessus porte le champ (même famille que
   `tests/optout-chemins.test.ts`), pour qu'une septième lecture ne l'oublie pas en silence.

## Laissé au constructeur

- Avant de réserver le slug : vérifier en production (sonde en lecture seule) qu'aucun espace n'a un champ perso
  `lien_conversation` ; s'il en existe, le dire à Julien avant d'aller plus loin.
- Les dictionnaires anglais, la doc API publique et le catalogue MCP suivent (le champ est visible en dehors).
- Ordre de déploiement : l'API avant la console (l'Inbox qui lit `e` tolère l'ancienne API, mais la fiche lit un champ
  que seule la nouvelle API rend).

## Essai réel qui clôt le lot

Sur la SANDBOX : envoyer un modèle à +33633921577, lire `get_contact` par le MCP, ouvrir le lien rendu depuis une
session connectée à un AUTRE espace : la console bascule et ouvre le fil.
