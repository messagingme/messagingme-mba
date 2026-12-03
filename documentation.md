# documentation.md : le manuel technique de Messaging Me

> **Ce fichier décrit le système TEL QU'IL EST.** Il ne raconte pas comment on y est arrivé : ça, c'est
> [docs/JOURNAL-TECHNIQUE.md](docs/JOURNAL-TECHNIQUE.md), qui ne fait jamais autorité sur le présent.

## Table des matières

1. [Objet, public, et qui dit la vérité](#1-objet-public-et-qui-dit-la-vérité)
2. [Le système en dix minutes](#2-le-système-en-dix-minutes)
3. [Carte des domaines](#3-carte-des-domaines)
4. [Les quatre flux critiques](#4-les-quatre-flux-critiques)
5. [Données et multi-tenant](#5-données-et-multi-tenant)
6. [Asynchrone, concurrence, idempotence](#6-asynchrone-concurrence-idempotence)
7. [Sécurité et secrets](#7-sécurité-et-secrets)
8. [Configuration](#8-configuration)
9. [Tests et preuves](#9-tests-et-preuves)
10. [Exploitation](#10-exploitation)
11. [Limites connues](#11-limites-connues)
12. [Invariants actifs](#12-invariants-actifs)
13. [Modules partagés](#13-modules-partagés)
14. [Gouvernance documentaire](#14-gouvernance-documentaire)

---

## 1. Objet, public, et qui dit la vérité

**Messaging Me** est une console SaaS qui déploie et pilote la stack conversationnelle d'un client : WhatsApp
(Cloud API, Marketing Messages, Meta Business Agent), RCS, e-mail. Un client y branche son numéro, importe ses
contacts, construit des scénarios, envoie des campagnes, répond dans une boîte de réception, et laisse un
agent IA tenir une partie des conversations.

Ce manuel s'adresse à quelqu'un qui va **modifier le code**. Le fonctionnel vu utilisateur vit dans
[features.md](features.md), et il vaut mieux le lire d'abord si la question est « qu'est-ce que ça fait ».

### 🔴 Qui dit la vérité, selon la question

C'est le point le plus important de ce fichier. Une documentation qui demande au lecteur de départager
plusieurs affirmations ne sert à rien : pour chaque fait qui BOUGE, voici sa source canonique, et ce manuel ne
la recopie pas.

| La question | La source qui tranche | Pourquoi pas ici |
|---|---|---|
| Comment le code se comporte | **le code**, et les tests qui le tiennent | un manuel vieillit, un test échoue |
| Quelles migrations sont APPLIQUÉES en production | **la base** : `select name from public.schema_migrations order by name desc` | qualifier `public.` : plusieurs schémas de cette base portent une table de ce nom |
| Quelle est la dernière migration, et le prochain nom libre | **`npm run migrations`** (le dossier pour ce qui est pris, la base pour ce qui est appliqué) | un compteur écrit à la main a dérivé dans quatre documents, `CLAUDE.md` compris |
| Quelles variables existent et quels sont leurs défauts | **`src/config.ts`** (schéma zod), gabarits dans `.env.example` et `.env.prod.example` | une centaine de clés, recopiées elles dérivent |
| Quelles files existent | **`src/queue/names.ts`** (`BASE_QUEUES`) | un compte écrit à la main est faux au premier ajout |
| Comment on déploie, et comment on revient en arrière | **[DEPLOY.md](DEPLOY.md)** | c'est un runbook exécutable, pas un récit |
| Ce que le produit fait, vu du client | **[features.md](features.md)** | |
| Ce qui reste à faire | **[todo.md](todo.md)**, et lui seul | un « reste à faire » qui existe à deux endroits en existe zéro |
| Ce sur quoi on travaille en ce moment | **[wip.md](wip.md)** | |
| Pourquoi telle décision a été prise en juillet | **[docs/JOURNAL-TECHNIQUE.md](docs/JOURNAL-TECHNIQUE.md)** | il décrit l'état d'alors, jamais celui d'aujourd'hui |

### 🔴 Trois notions de « dernière migration », à ne jamais confondre

Elles divergent régulièrement, et les confondre coûte une collision de nom ou un déploiement dans le mauvais
ordre, c'est-à-dire un risque de production.

1. **la dernière PRÉSENTE dans le dépôt** : `ls db/migrations/ | tail -1` ;
2. **la dernière APPLIQUÉE en production** : la requête ci-dessus, et rien d'autre. Un fichier peut être
   commité et poussé sans être appliqué ;
3. **le prochain NOM libre** : le numéro suivant celui du point 1, pas du point 2.

`npm run migrations` (`db/etat.ts`) les dit toutes les trois, et aucun document ne les écrit : un compteur tenu à la
main a dérivé jusque dans `CLAUDE.md` (onze fois), avant d'y être supprimé le 2026-10-10.

---

## 2. Le système en dix minutes

### Deux noms, deux hébergeurs

```
        navigateur, Meta, contacts, opérateur télécom
        |                                    |
        | (en direct, SANS Cloudflare)   Cloudflare (Proxied, règle « Jeton d'origine api »)
        |                                    |
console.messagingme.app            api.messagingme.app
   la console                      un NOM, pas une machine
     VERCEL                   -> SCALEWAY, Amsterdam : conteneur serverless mba-api (privé)
  (root dir = web/)                réseau privé mm-prive : mba-worker, mba-worker-analyse et
                                   mba-application sur la machine mm-workers ; base mm-prod-db
```

| Nom | Sert | Où | Déploiement |
|---|---|---|---|
| `console.messagingme.app` | la console | **Vercel**, projet `messagingme-mba`, Root Directory `web` | automatique à chaque `git push` |
| `api.messagingme.app` | l'API, les workers, la base | **Scaleway**, région `nl-ams` (CNAME vers le conteneur, nuage orange) | `gh workflow run deploy-scaleway.yml`, approuvé par Julien (`DEPLOY.md`) |

🔴 **`api.messagingme.app` est un NOM, pas une machine, et c'est tout l'intérêt.** Le front, les contacts qui
cliquent un lien tracé et l'opérateur télécom ne connaissent que cette étiquette. Le déménagement de l'API du VPS
d'OVH vers Scaleway, le 2026-10-26, n'a coûté côté adresse qu'un CNAME chez Cloudflare et un domaine déclaré sur le
conteneur (12 minutes de coupure, données comprises). Le conteneur est PRIVÉ : il refuse tout appel sans le jeton
d'accès que pose la règle de Cloudflare, donc on ne le joint qu'à travers Cloudflare.

🔴 **`mba.messagingme.app` N'EXISTE PLUS** (supprimé chez Cloudflare le 2026-10-26, avant la bascule) : Meta, la
sonde UptimeRobot et le MCP appellent `api.` depuis le 2026-10-15. Les liens `/r/` et `/m/` déjà envoyés sous ce nom
ont cessé de répondre, ce que Julien a assumé en écartant la redirection. Changer l'URL de rappel chez Meta est sans
perte : Meta vérifie la nouvelle adresse avant de l'enregistrer, et rejoue pendant 7 jours un envoi en échec.

🔴 **`console.` NE RELAIE RIEN VERS L'API.** Les rewrites de `web/next.config` (`/api/backend/*`, `/r/`,
`/m/`) visent `BACKEND_URL`, absente chez Vercel : elles retombent sur `localhost` et rendent
`404 DNS_HOSTNAME_RESOLVED_PRIVATE` (mesuré sur les trois le 2026-09-21). Une adresse que le produit DISTRIBUE
(lien tracé, visuel, rappel d'un fournisseur, webhook entrant) se construit donc TOUJOURS par
`adressesPubliques` (`src/lib/adresses-publiques.ts`), jamais sur `APP_URL`, qui est le nom du front. Le rappel
smsmode et les boutons RCS l'ont oublié jusqu'au 2026-09-21 : `tests/rcs-adresses-cablage.test.ts` les garde.

### Les conteneurs

Chez Scaleway, à Amsterdam, sur le réseau privé `mm-prive` (172.16.0.0/22) :

| Conteneur | Ce que c'est | Où |
|---|---|---|
| `mba-api` | Fastify : webhooks, API console, API publique v1, `/ops`, `/r/`, `/m/`, `/w/`, `/mcp` | conteneur serverless, port `:8095`, de 1 à 3 copies (`ops/scaleway/conteneur-api.json`) |
| `mba-worker`, `mba-worker-analyse` | pg-boss (les files) plus une quinzaine de balayeurs. **Aucune adresse, personne ne les appelle** | machine `mm-workers` (`ops/scaleway/docker-compose.workers.yml`) |
| `mba-application` | le service de la filière « application WhatsApp Business » | machine `mm-workers`, `:8090` sur son adresse privée, que l'API appelle |

Le pont des codes des numéros fournis (`ops/otp-asterisk/`, § 8) reste sur le VPS d'OVH, seul morceau du produit
qui n'a pas déménagé : il poste à `api.messagingme.app` comme n'importe quel appelant.

Le worker voyage avec l'API : il lit la base et travaille. Son point d'entrée est `src/worker-cli.ts` (`npm run
worker` et la commande des conteneurs `mba-worker*`), qui charge l'environnement puis appelle `demarrerWorker()`.
`src/worker.ts` n'a AUCUN effet de bord à l'import : un test peut l'importer sans démarrer les files ni les
minuteries (`tests/worker-import.test.ts`). Lancer `src/worker.ts` directement ne démarre donc rien.

### Stack

- **Runtime** : Node >= 22 (`engines` de `package.json`, images `node:22-alpine`), TypeScript ESM.
  ⚠️ **`tsx` en dev ET en production** : le conteneur lance `npx tsx`, jamais `node dist`. La configuration est
  en `moduleResolution: Bundler` sans extensions, donc `node dist` casse. Plus de script `build` ni `start` à la
  racine : le contrôle est `npm run typecheck`.
- **API** : Fastify 5. **Validation** : zod, toujours `safeParse`, jamais `parse`.
- **File** : pg-boss, sur le même Postgres que les données (schéma `pgboss`). Pas de file en mémoire : elle
  perdrait les jobs au redémarrage.
- **Base** : PostgreSQL 17 managé chez **Scaleway** (`mm-prod-db`, DB-DEV-M depuis le 2026-10-27, Amsterdam), base `rdb`, une seule
  adresse, PRIVÉE (172.16.0.8), TLS vérifié par son certificat dans l'image (`certs/scaleway-mm-prod.crt`). Connexions
  directes, sans pooler : le budget de ses 150 connexions (selon la gamme) se tient dans `tests/deploy-scaleway.test.ts`. Elle ne se
  lit pas d'un poste, seulement par la machine des workers (`DEPLOY.md`). Supabase (Londres) a été la base jusqu'au
  2026-10-26 et reste figée, comme retour arrière : le `DATABASE_URL` d'un poste y pointe encore.
- **Front** : Next.js 15 App Router (`web/`), **Tailwind pur** (pas de shadcn), tokens maison
  (brand/ink/mint/coral/gold/navy). Deux dépendances de production hors React et Next : `@xyflow/react`
  (l'éditeur de graphe) et `qrcode`. **Aucune bibliothèque de graphiques** : les courbes, donuts et nuages de
  points sont du SVG écrit à la main.
- **Auth** : JWT (jose HS256), scrypt asynchrone, session dans un en-tête `Authorization`, jamais un cookie.
- **E-mail** : deux chemins sans rapport. **Resend** pour les mails du produit (support, formulaire de contact de
  la vitrine et secours du livre blanc, invitation, réinitialisation, et les e-mails aux admins des espaces de `src/emails-produit/`, § 6),
  destinataire et expéditeur fixés côté serveur. **nodemailer / SMTP par workspace** pour le
  CANAL e-mail du builder, boîte déclarée par le client, mot de passe chiffré au repos.

### Comment le navigateur trouve l'API

`web/lib/http.ts` lit `NEXT_PUBLIC_API_URL`, avec repli sur `/api/backend` (le proxy de même origine, donc
zéro CORS). ⚠️ **`NEXT_PUBLIC_API_URL` est FIGÉE AU BUILD côté Vercel** : la changer sans redéployer ne fait
rien, en silence. Même piège pour toute variable `NEXT_PUBLIC_*`.

---

## 3. Carte des domaines

Où regarder avant de modifier quoi que ce soit.

| Domaine | Responsabilité | Backend | Front | Tables | File ou balayeur |
|---|---|---|---|---|---|
| **Réception** | recevoir, dédupliquer et router tout ce qui entre de Meta | `src/webhooks/` | | `webhook_events` | `webhook`, `webhook-status` |
| **Contacts (mini-CRM)** | identité, champs, tags, consentement, import, purge | `src/crm/` | `/contacts` | `contacts`, `user_fields`, `tags` | |
| **Campagnes** | envoi de masse, cadence, garde-fous, planification, reprise | `src/campaign/` | `/campaigns` | `campaigns`, `campaign_recipients` | `campaign-run` + 4 balayeurs |
| **Scénarios** | le graphe, son moteur pur, l'exécution par contact | `src/workflow/` | `/workflows` | `workflows`, `workflow_runs`, `workflow_node_events` | `wake-sweep` |
| **Automations** | déclencher un scénario sur un événement | `src/automation/` | `/automations` | `automations`, `automation_fires` | `automation-event`, `date-sweep` |
| **Inbox** | la conversation, son détenteur, son affectation, l'archivage | `src/inbox/` | `/inbox` | `conversations`, `conversation_messages` | `control-sweep` |
| **E-mails du produit** | les e-mails aux admins des espaces (alertes, puis transferts et commerciaux), leurs textes et chiffres dans `/ops` | `src/emails-produit/`, `src/http/ops-emails.ts`, `src/http/webhook-resend.ts` | `/ops`, `/compte` | `emails_produit_envois`, `emails_produit_textes`, `emails_produit_interrupteurs`, `emails_produit_desinscriptions`, `identities.langue` | `emails-produit`, `emails-produit-reprise` |
| **Traduction** | lire les entrants dans sa langue, traduire un sortant avant l'envoi | `src/traduction/` | `/inbox` | `conversation_messages` (`traduction`), `contacts` (`langue_detectee`) | |
| **Agent IA** | un bloc de scénario qui tient la conversation seul, avec des outils, ou le répondeur de l'espace (§ 4.4) | `src/agent/`, `src/repondeur/` | `/agents` | `agents`, `agent_tools`, `agent_tool_consommateurs`, `agent_sessions`, `agent_knowledge`, `agent_credits` (`repondeur_alertes_credit` n'est plus écrite depuis la migration 0234) | `agent-turn` |
| **Meta Business Agent** | l'agent de META (pas le nôtre) : activation, passage de main, consignes et messages interactifs (vivent chez Meta, aucune table chez nous) | `src/mba/` | `/mba` | `tenant_settings` | réconciliation du passage de main (`src/mba/handoff.ts`) |
| **Canal RCS** | deuxième canal, agent de marque chez smsmode | `src/rcs/`, `src/channels-me/` | `/rcs-messages`, `/chaine` | `rcs_agents`, `rcs_media` | |
| **Canal e-mail** | troisième canal, SMTP par workspace | `src/email/` | `/email-templates` | `email_accounts`, `email_templates` | |
| **Formulaires (Flows)** | les WhatsApp Flows et leur mapping vers les fiches ; préparation pure (`preparation.ts`), cycle Meta/local (`lifecycle.ts`) et transaction champs + formulaire (`persistence.pg.ts`) | `src/flow/`, `src/meta/flow-json.ts` | `/flows` | `flows`, `user_fields` | |
| **Analyse de conversation** | ce que le LLM comprend d'un fil clos | `src/analysis/` | `/dashboard`, `/performance` | `conversation_analysis` | `analyze-conversation`, `push-analysis` |
| **Statistiques** | volumes, funnel, erreurs, coût ; les mêmes fonctions servent les chiffres de Claude Code (`get_message_stats`, `src/mcp/outils-chiffres.ts` : maille calculée depuis les séries par jour, l'essentiel et 30 jours sans la fonction `statistiques`) | `src/stats/`, `src/mcp/outils-chiffres.ts` | `/dashboard` | lecture seule | |
| **Liens tracés** | compter les clics sur les boutons URL d'un template | `src/links/` | | `tracked_links`, `tracked_link_clicks` | |
| **Webhooks entrants** | un tiers poste du JSON, on en fait un contact et un événement | `src/webhook-entrant/` | `/webhooks` | `webhooks` | |
| **Webhooks sortants** | l'application du client reçoit les événements, signés et réessayés 24 h (§ 6) | `src/evenements/`, `src/http/evenements.ts`, `src/mcp/outils-evenements.ts` | `/developers/evenements` | `adresses_evenements`, `envois_evenements` | `evenements-distribution`, `evenements-envoi` |
| **Connecteur HubSpot** | import de listes, étapes de deal, la tâche d'un passage à l'équipe (`push-handoff`, ci-dessous § 6), le choix des fonctions par le client (§ 6) | `src/hubspot/`, `src/crm/hubspot-service.ts`, `src/analysis/push-handoff.ts`, `src/http/hubspot-choix.ts` | `/tuto-hubspot`, Tools > Intégrations | `tenant_settings` (`hubspot_*`) | `hubspot-catchup`, `push-handoff` |
| **Publicités Click-to-WhatsApp** | connecter le compte publicitaire, créer (image ou vidéo, audiences), publier, suivre, router le prospect | `src/pubs/`, `src/meta/pubs*.ts`, `src/http/pubs.ts` | `/publicites` | `pub_connexion`, `publicites`, `pubs_brouillons`, `pubs_connues`, `arrivees_pub`, `audiences_pub` | balayage de suivi, file `audience-push` |
| **Widget WhatsApp** | une bulle sur le site du client qui ouvre WhatsApp avec une phrase, et ce qui se passe quand cette phrase arrive | `src/widgets/`, `src/http/widgets.ts`, `src/http/widget-public.ts` | `/widgets` | `widgets`, `widget_tirs` | aucune : une étape de `processInbound` |
| **API publique v1** | ce qu'un intégrateur du client appelle, son contrat OpenAPI (`GET /openapi.json`, dérivé de `src/api/openapi/`), et le SDK TypeScript qui en tire ses types (`sdk/`, publié par `.github/workflows/sdk.yml` dans le dépôt public `messagingme-sdk`) | `src/api/`, `src/http/v1-*.ts`, `src/http/openapi.ts`, `sdk/`, `scripts/sdk-contrat.ts` | `/developers` | `api_keys`, `api_idempotency` | |
| **Serveur MCP et son OAuth** | Claude et les autres clients MCP (ChatGPT, Cursor, VS Code, Lovable) lisent et agissent dans un espace, par une clé d'API ou un jeton OAuth (§ 7) | `src/mcp/`, `src/http/mcp.ts`, `src/oauth/`, `src/http/oauth.ts`, `src/http/oauth-consentement.ts` | `/developers/mcp` | `oauth_autorisations`, `oauth_codes`, `oauth_clients` | `retention-oauth` |
| **Exploitation** | vue cross-tenant, recharge de crédit, alertes, suppression d'un espace, duplication d'un scénario entre espaces (§ 10) | `src/ops/` | `/ops` | `worker_heartbeat`, `audit_log`, `espaces_supprimes` | `dlq-sweep` |
| **Numéros fournis** | la réserve de numéros DIDWW, et le pont qui lit le code que Meta dicte en appelant (lot 3a) | `src/otp/`, `src/didww/`, `src/http/otp-pont.ts`, `src/http/ops-numeros.ts`, `ops/otp-asterisk/` | `/ops` | `numeros_fournis`, `codes_verification` | purge du balayage de rétention |
| **Offres** | l'offre d'un espace (Base, Pro, Entreprise), ses fonctions, ses limites, le refus 402 (§ 7), le paiement du Pro, la porte d'un espace plein | `src/offres/`, `src/http/offre.ts`, `src/http/ops-offre.ts`, `src/http/offre-paiement.ts`, `src/stripe/pro.ts`, `src/webhooks/espace-plein.ts` | `/offre`, la barre (`web/lib/nav.ts`) | `abonnements_offre`, `tenants` (`offre_entreprise`), `contacts` (`ne_entrant`), `compteurs_debit` | aucune : une étape au montage, des compteurs |
| **Crédit WhatsApp** | payer ses messages WhatsApp sur un solde chez nous quand un numéro est sur la ligne de crédit d'un partenaire : grille de Meta, garde avant l'envoi, ajustement à l'accusé, estimation au lancement, achat par Stripe, reprise des campagnes (§ 7) | `src/credit-whatsapp/`, `src/meta/factory.ts`, `src/http/ops-credit-whatsapp.ts`, `src/http/credit-whatsapp.ts`, `src/stripe/achat-whatsapp.ts` | Paramètres > Offre, onglet Crédit WhatsApp ; `/ops` | `credits_whatsapp`, `credit_whatsapp_provisions`, `credit_whatsapp_mouvements`, `lignes_credit_whatsapp`, `grilles_meta`, `grille_meta_tarifs`, `credit_whatsapp_reglages` | aucune : la garde dans la fabrique, l'ajustement sur `webhook` et `webhook-status`, le contrôle au départ dans le balayage des campagnes programmées |
| **Auth et comptes** | connexion, invitations, rôles, multi-espace | `src/auth/`, `src/user/` | `/login`, `/admin` | `users`, `identities`, `auth_tokens` | |

---

## 4. Les quatre flux critiques

### 4.1 Un message arrive

🔴 **DEUX FORMES DE PAYLOAD, ET LA SECONDE EST IMBRIQUÉE.** Un `change` de champ `standby` place son
contenu **sous `value.standby`**, en laissant `metadata` au premier niveau. Tout lecteur d'un `change` passe
donc par **`valeurEffective` (`src/webhooks/change.ts`)**, qui remonte le contenu ; sur un payload normal,
elle le rend inchangé. Lire `value.messages` en direct est un défaut : il ne lève rien, il rend un tableau
vide, et le job se termine « avec succès ».

🔴 **CE QUE `standby` VEUT DIRE, MESURÉ, ET CETTE PAGE A DIT L'INVERSE PENDANT DES SEMAINES.** Elle
affirmait : « quand le Meta Business Agent tient le fil, Meta n'envoie plus `field: "messages"` mais
`field: "standby"` ». **Faux.** Relevé sur 30 jours de webhooks réels le 2026-09-15 :

| | |
|---|---|
| messages ENTRANTS du client | **126, tous en `messages`** |
| entrants arrivés en `standby` | **zéro** |
| payloads `standby` | **23, aucun ne porte d'expéditeur**, tous un `message` SORTANT |

`standby` était donc **l'ÉCHO de ce que l'agent de Meta ENVOIE**, pas un canal d'entrants : le 2026-09-15 à
07:58:39 un message du client est arrivé en `messages` alors que l'agent de Meta tenait le fil, ce que prouve
sa réponse sept secondes plus tard.

🔴 **DEPUIS LE 2026-09-29, UN ENTRANT ARRIVE AUSSI EN `standby`, ET C'EST LA LISTE DE L'AGENT QUI DIT À QUI IL
PARLE.** Mesuré ce jour-là sur le numéro de test : après un MODÈLE, la réponse du contact arrive en `standby`
(un modèle rend la conversation à l'agent chez Meta, un message libre nous la donne), et en mode liste Meta
continue d'y ranger des messages alors que l'agent se tait. Juste après le rattachement, avant
`processInbound` et tout ce qui lit `field`, la réception réécrit donc en `messages` le `standby` d'un contact
ABSENT de la liste de l'agent (`requalifierLesStandby`, `src/webhooks/standby-hors-liste.ts` ; une lecture des
réglages et une de la liste par espace et par lot, qui lève en échec et fait rejouer le job). L'avance (texte et
bouton), les automations, la remise « personne ne suit », le routage et l'arrivée publicitaires le traitent
comme un message ordinaire, et la correction du détenteur n'écrit pas `mba`. Le champ reçu reste sur l'entrant
(`fieldRecu`) et au journal (`standby_hors_liste`). Contact PRÉSENT sur la liste : le `standby` reste un
`standby`, et la garde `field !== 'messages'` (automations, avance, jeton de test) le fait taire, l'agent lui
parlant. 🔴 C'est le MODE de l'espace qui décide si un `standby` d'un contact absent est pour nous
(`standbyPourNous`, `src/repondeur/mode.ts`, RC6), et dans les cinq modes il l'est : l'agent de Meta répondeur ne
parle qu'à sa liste, en veille il ne répond qu'aux contacts qu'un bloc ou une campagne qui le désigne lui a confiés, éteint Meta peut croire encore
tenir le fil d'un contact qu'il servait, en mode « Équipe » l'équipe doit voir le message dans « À traiter », et en
mode « Application » l'application du client doit le recevoir. ⚠️ Avant RC6, un espace sans répondeur ne requalifiait
rien (« une autre application tient le fil »).
`WebhookJobDeps` rend `listeALArrivee` obligatoire avec `inbox`.

🔴 **CE QUE L'AGENT DE META ENVOIE S'ENREGISTRE DANS L'INBOX, COMPOSANTS COMPRIS** (lot « messages interactifs »,
2026-10-07). `processHandovers` (`src/webhooks/handover.ts`) enregistre chaque écho de l'agent sous `type = 'mba'` :
le texte simple tel quel, sinon le texte lisible d'un composant (`texteDeLEcho`, `src/webhooks/echo-interactif.ts`) :
le corps, puis `[Boutons : …]`, `[Liste « … » : …]`, `[Bouton lien « … » : <adresse>]`, `[Formulaire « … »]`,
`[Carrousel : …]` ou `[Demande de position]` ; la légende d'une image ; le nom d'un lieu. Avant, un composant était
INVISIBLE et l'opérateur lisait « Voir les détails ci-dessous. » puis « 10 h » sans voir la liste. Les formes sont
mesurées (`tests/echos-mba-fixtures.ts`) : un formulaire part en `galaxy_message`, jamais `flow`, et chaque composant
suit un écho texte d'accompagnement, parfois en anglais, qui s'enregistre aussi. Un sous-type inconnu s'enregistre
en `[message interactif]` et son payload complet part au journal (`standby_echo_inconnu`). Le CLIC du client sur ce
composant revient en `standby` (bouton `button_reply`, ligne `list_reply`, formulaire `nfm_reply`, carte d'un
carrousel en `type: 'button'`), donc il reste à l'agent : ni automation ni avance de scénario ne le prend
(`tests/webhook-triggers.test.ts`).

⚠️ **UNE CONSIGNE PART DANS LA FORME DE META, PAR L'ONGLET COMME PAR L'ASSISTANT** : `title` (slug), `description`
(le QUAND, 1 024 au plus) et `skill` (le corps), typés `Skill` dans le contrat de connaissance et l'inventaire
(`src/mba/connaissance.ts`, `src/mba/assistant/inventaire.ts`). Un `PUT` aux noms inconnus rend 200 et ne change rien (mesuré
le 2026-10-08) : un corps mal nommé ne se voit pas à la réponse, d'où le type plutôt que `unknown`. Les opérations
`competence.*` de l'assistant portent `titre`, `quand` et `instruction`, et l'inventaire lui donne la cible de
chaque consigne. Le `PUT` remplace le corps entier : la modification par l'assistant lit d'abord la consigne et
l'historique en garde la copie (`avant`). L'identifiant d'une consigne reste opaque : seuls les segments `.` et `..`
sont refusés, puis le client l'encode dans le chemin. `ID_MESSAGE_RE` reste propre aux messages interactifs.

🔴 **LES MUTATIONS DE CONNAISSANCE DU MBA PASSENT PAR UN SEUL MODULE** (`src/mba/connaissance.ts`) : FAQ,
consignes, sites, fiche d'activité et suppression de fichiers. La console et l'assistant ne choisissent plus
eux-mêmes l'`agent_id`, la fusion de `contact_info`, la politique d'URL ni l'ordre Meta puis historique. Le client
Meta est transmis comme objet entier, jamais comme une méthode détachée, parce que ses méthodes lisent leur instance.
La console ne journalise que les suppressions, l'assistant journalise toutes ses opérations. Si Meta a accepté mais
que l'historique échoue, le geste reste un succès explicite avec avertissement, jamais une erreur à rejouer.

⚠️ **LES MESSAGES INTERACTIFS VIVENT CHEZ META, COMME LES CONSIGNES** (`/{numéro}/agent-ui-skills`, client
`src/mba/client.ts`, validation `src/mba/messages-interactifs.ts`). Leur contrat pur vit à un seul endroit,
`web/lib/partage/messages-interactifs.ts`, lu par le serveur, l'assistant et la console : les neuf types, les bornes
en octets, le titre en slug, l'identifiant de formulaire et la forme « Quand » de la consigne. La console ne garde
dans `web/lib/messages-interactifs.ts` que les libellés, icônes, aides et canevas. Ce que la mesure du 2026-10-07 impose au code :
les bornes de Meta se comptent en OCTETS UTF-8 (titre 64, consigne 20 000), le titre est un SLUG comme celui d'une
consigne (minuscules, chiffres, tirets ; `TITRE_RE`, gardé identique à `TITRE_SKILL_RE`), un `PUT` qui change le type rend 200 et
l'IGNORE (le type et le formulaire ne se modifient donc pas, on supprime et on recrée), la pagination suit
`paging.cursors.after` sans jamais de `next`. Un message de type formulaire n'ouvre qu'un formulaire PUBLIÉ de
l'espace (`PgFlowStore.isPublished`, à la route comme à l'assistant), et supprimer un formulaire qu'un message
interactif ouvre est refusé (409 qui le nomme ; 422 si Meta ne répond pas, jamais un 5xx dont Cloudflare masquerait
le corps). Depuis l'onglet, seule la suppression se journalise, comme pour les consignes ; l'assistant journalise
tout. Le schéma de l'outil `proposer` de l'assistant est écrit à la main (`SCHEMA_PROPOSITION_MBA`) et tenu à la
parité avec Zod, valeurs comprises (`tests/mba-assistant-bornes.test.ts`). Une écriture acceptée par Meta (2xx) ne
lève jamais, même si sa réponse est illisible : le client relit par la liste, sinon il rend ce qu'il a envoyé
(`relireApresEcriture`), sans quoi un second clic créerait un doublon. La garde de suppression d'un formulaire ne
prend pour « pas d'agent » que 400, 403 et 404 ; 408 et 429 refusent, sur les réglages comme sur la liste.

⚠️ **DEUX EFFETS DES ÉCHOS DOUBLÉS, À CONNAÎTRE.** Un tour de l'agent qui envoie un composant enregistre désormais deux
messages (la phrase, puis le composant) : `messagesEcritsParMba` les compte tous deux, donc l'estimation de coût de
l'agent (messages × prix, `PRIX_MESSAGE_AGENT_USD`) les compte aussi, sans preuve que Meta facture la phrase et le
composant séparément (la facture du Billing Hub fait foi). Et l'attente de fin de tour des outils maison
(`creerAttendreFinDuTour`, `src/mba/fin-de-tour.ts`) s'arrête au premier écho neuf : le second, s'il arrive après son
relevé, peut la faire conclure un peu tôt. Le journal `fin-de-tour:` le dira.

⚠️ **ET ON N'EN DÉDUIT PLUS LE DÉTENTEUR** (2026-09-15). `accorderLeDetenteur` écrivait `app_workflow` sur
chaque entrant qu'on croyait tenu par l'agent, donc sur chaque message de chaque client : c'est la valeur que
le dossier « À traiter » EXCLUT, et elle rendait invisible toute conversation dont le scénario venait de
finir. Les deux seuls signaux fiables sont un `standby` (l'agent vient de parler) et un
`messaging_handovers` / `control_passed` (il nous passe la main). L'Inbox et les accusés de livraison, eux,
enregistrent les deux formes. **Enregistrer n'est pas répondre.**

⚠️ **Un écho porte son contenu sous `message`** : `{id, timestamp, message: {to, text: {body}, recipient}}`.
`message.to` est le `wa_id`, `message.recipient` est le BSUID : les intervertir rattache le message de
l'agent à un contact qui n'existe pas.

**Un numéro porté par 360dialog (BSP) entre par une autre porte, puis rejoint la même file.** 360dialog relaie le
format de Meta sans le signer : il appelle `POST /webhooks/360dialog/:phoneNumberId` avec un Basic propre au numéro,
dérivé de `D360_WEBHOOK_SECRET` (`src/webhooks/receiver-360dialog.ts`, classe `signature-service`, non montée sans
la variable). Deux invariants : 🔴 **chaque changement du corps doit porter le numéro de l'adresse** (lu par
`valeurEffective`, comme le worker), sinon 403 et rien n'est versé, faute de quoi le secret d'un numéro écrirait au
nom d'un autre ; un changement **sans numéro** (niveau WABA, statut d'un modèle) n'est pas versé. Le corps à poser
chez 360dialog se calcule par `scripts/webhook-360dialog.mts`. Les statuts de modèle n'arrivent PAS par ce webhook
(mesuré : un modèle approuvé n'y a rien envoyé) : ils se relèvent par `GET /v1/configs/templates`.

**Envoyer depuis un numéro 360dialog : le fournisseur du compte, et une clé que Graph ne reçoit jamais.**
`waba_credentials.fournisseur` (migration 0239) vaut `meta` ou `360dialog` ; pour `360dialog`, `business_token_enc`
porte la clé d'API du NUMÉRO. 🔴 `resolveForTenant` et `resolveForWaba`, que lit tout ce qui parle à Graph, lèvent
`CompteChez360dialog` pour un tel compte : un client Graph construit avec la clé l'enverrait chez Meta, et le 401
l'invaliderait (tous les envois de l'espace coupés). Seules `resolvePourEnvoi` (la fabrique : `MetaClient` reçoit le
fournisseur et parle à `waba-v2.360dialog.io` en `D360-API-KEY`, sur `/messages` et `/marketing_messages`) et
`cle360dialog` (les médias : `Media360dialogClient`) la rendent, et `tests/inventaire-cle-360dialog.test.ts` tient la
liste de leurs appelants. Les **modèles** passent par `Template360dialogClient` (contrat `ClientModeles` : `external_id`
pour identifiant, statut remis en MAJUSCULES, jamais modifiable, pagination `limit`/`offset`), les **Flows** par
`MetaFlowClient` en fournisseur `360dialog` (tout sous `/flows/...`, aucune page suivante suivie hors de 360dialog).
🔴 Le visuel d'un modèle lu chez 360dialog est une URL publique quelconque : à l'envoi, seul le CDN de Meta garde le
téléchargement direct (`estCdnDeMeta`), une adresse `/m/` se lit dans la médiathèque de l'espace, tout le reste passe
par le téléchargement GARDÉ. L'en-tête d'un modèle CRÉÉ sur un tel espace est une image de sa médiathèque (adresse `/m/`,
la forme mesurée) ; une vidéo y est refusée. Ce qui reste Graph (statut du numéro, agent de Meta, tarif) échoue donc
FERMÉ pour un tel espace ; le tarif de Meta y est « absent » (les coûts prennent alors la grille de Meta), et toute autre route qui heurte
`CompteChez360dialog` rend un 409 lisible (gestionnaire d'erreurs de `src/server.ts`), jamais un 500. `account-status`
dit le `fournisseur` (lu en SQL avec le numéro, rien n'est déchiffré) ; pour 360dialog il n'interroge pas Meta, et sa
pastille est grise « connecté », ou rouge quand la clé a été refusée. La connexion par Embedded Signup est REFUSÉE sur un
tel espace (elle remplacerait sa clé par un jeton Meta). L'admin de l'espace n'a plus aucun geste pour relier un numéro
ou recoller sa clé (bouton « Onboard with 360dialog » et sa route retirés le 2026-11-17). Un
numéro 360dialog se rattache seulement par `POST /ops/360dialog/:tenantId` (`src/http/ops-360dialog.ts`) : la clé collée, le
numéro et le compte LUS par `/health_status`, les gardes de `linkTenant`, puis notre webhook posé en gardant les
destinations existantes (`Config360dialogClient.poserWebhook`). Le numéro affiché, qu'aucune route ne rend avec la clé,
est facultatif.

**La filière application : un compte de l'application WhatsApp Business relié comme appareil lié, et une autre porte vers
la même ingestion.** 🔴 Plus proposée depuis le 2026-10-30 (Julien : « on supprime une bonne fois pour toutes l'option QR code ») : ni la console, ni la skill, ni la description de `start_whatsapp_connection` ne l'offrent ; la valeur `filiere: application` reste acceptée, et le code sert les espaces déjà reliés, dont la suite est la coexistence sur le même numéro. Le service `mba-application` (`src/application/service.ts`, un seul exemplaire : deux copies
ouvriraient deux fois la même session) tient une session Baileys 6.7.23 par compte relié (`comptes_application`,
migration 0247 ; son état chiffré dans `comptes_application_auth`, AAD = compte, catégorie, clé) et verse chaque message
d'une conversation individuelle dans la file `application-entrant` (groupe = l'espace). Le worker le traite par
`traiterEntrantApplication` (`src/application/entrant.ts`) : l'ingestion commune (`processInbound` : fiche, STOP,
écriture, détenteur), puis l'AVANCE du parcours en attente (`processWorkflowAdvance`, la même `avanceDesParcours` que la
réception de Meta : un agent IA qui converse est un parcours en attente), puis la remise. Un message tapé sur le téléphone
du compte (`deMoi`) est une réponse humaine qui prend le fil. Ses identifiants sont `app:<compte>:<id>`
(`meta_message_id` est unique dans toute la base). L'API et le worker parlent au service par des routes internes signées
(`x-mm-service-signature`, `src/application/client.ts`) et ne chargent pas Baileys. La filière d'un espace se lit par
`filiereDe` : un numéro de Meta connecté prime. 🔴 **Une réponse part à l'IDENTIFIANT MASQUÉ du contact** quand il nous a
écrit depuis lui, ou qu'une vérification avant un premier message l'a appris (`verifier`, `onWhatsApp`, retenu seulement
sous le numéro que WhatsApp confirme, `src/application/transport/resolution.ts`) (`adresseDeReponse`, `src/application/transport/session.ts` ; la correspondance `lid-du-numero` s'écrit
avec `numero-du-lid`) : adressée à son numéro, elle restait « En attente de ce message » sur son mobile et s'affichait sur
son ordinateur. La conversation garde le numéro pour clé. 🔴 **Le socket a un `getMessage`** sur une mémoire des 500
derniers envois PAR COMPTE (`memoiresDesComptes`, qui survit aux reconnexions) : sans lui, Baileys ne renvoie rien à
l'appareil qui demande un renvoi. Les quatre messages de `libsignal` qui portent une session, clés privées comprises,
s'écrivent sans elle (`taireLesClesDeSignal`, tenu par un test qui lit la bibliothèque installée). Un message que
Baileys remet SANS CONTENU (indéchiffré, ou marque d'attente que le téléphone doit compléter) se trace, sans numéro,
identifiant de contact ni texte : son identifiant, la remise (`notify` ou `append`), sa marque et, pour un
`CIPHERTEXT`, la raison donnée par Baileys (`traceDuMessageSansContenu`) ; la fin de la remise de ce qui attendait
pendant une coupure se trace aussi (« messages en attente remis »). ⚠️ Mesuré (essai 152) : un message reçu pendant une
coupure du service n'arrive qu'à la remise en ligne du téléphone de l'entreprise.

**Écrire en premier sur la filière application** (plan `docs/superpowers/plans/2026-10-23-shopify-numero-qr.md`). Tout
message qui ne répond pas à un message reçu du contact dans les 24 heures (même règle que l'API, `FENETRE_SERVICE_MS`)
passe par UNE porte, `enfilerPremierMessage` (`src/application/premier-message.ts`, objet `depsPremier` de
`src/index.ts`) : Shopify en texte, `/v1/messages/whatsapp` sans fil ou hors des 24 heures, et les réponses de Claude ou
de l'API hors des 24 heures (`repondreAvec` les détourne ; l'opérateur `humain` répond toujours directement). 🔴 **La
porte n'accepte plus que le mode `conversation`** (décision de Julien du 2026-10-24) : une réponse différée à un contact
qui a écrit (le fil a un `lastInboundAt`), avec ou sans accord déclaré, rien ne s'écrit sur la fiche. Tout autre mode
écrirait en premier et rend `premier_contact`, avant la clé, la fiche et le compte des messages du mois : un appareil lié
qui écrit en premier à un inconnu est sanctionné par WhatsApp (mesuré : déconnecté en 401 2,8 s après, puis message
refusé dans l'accusé, erreur 463). `brancherMessage` refuse donc tout message Shopify actif sur cette filière, et l'outil
`write_first_message` n'existe plus. Ses gardes, dans l'ordre : la filière, le compte (banni = `numero_coupe`), le premier
contact, une clé déjà vue (idempotence, `application_premiers_messages`, migration 0252), le gel, la fiche (jamais créée ;
absente = `premier_contact`), STOP puis blocage, puis UNE unité de `envoisModelesMois` (`QuotaModeles`, la même limite
que les modèles de l'API, sans remboursement). Le créneau se réserve sous un verrou consultatif par espace : au moins 30 s plus un
aléa entre deux premiers messages d'un espace ; jamais un refus. Le job `application-premier-message` (groupe =
l'espace, un envoi à la fois par numéro) RÉCLAME la ligne (`en_file` -> `envoi`) : un job en double ne fait rien, et un
crash après la réclamation laisse `envoi`, donc au plus une fois. Il relit STOP, blocage, compte, gel et filière,
réveille un compte en sommeil (trois essais), vérifie le numéro (`verifier`, l'identifiant masqué déjà connu d'abord),
envoie, trace le message sans prendre le fil, puis inscrit l'issue chez l'appelant (`noterIssueShopify`). Un service
injoignable PENDANT l'envoi est terminal (`envoi_incertain`) : jamais deux envois. Une ligne plus vieille de 24 heures
ne part plus (`expire`). Un refus de WhatsApp reconnu (code 463) gèle les premiers messages du compte 72 heures et
prévient les administrateurs ; Baileys 6.7.23 ne le lève presque jamais (l'accusé arrive après l'envoi, non écouté).
La file se purge à 30 jours, et la purge RGPD d'une fiche efface ses lignes (`purgeMany`).


```
Meta -> POST /webhooks/meta (mba-api)
   signature X-Hub-Signature-256 vérifiée AVANT de lire le corps
   -> payload brut enfilé dans `webhook` (par le pool applicatif de l'API, prêté à pg-boss, § 6)
   -> 200 immédiat (cible < 50 ms), zéro logique métier
                      |
      worker, job `webhook` :
        dédup par meta_message_id (les webhooks arrivent en double)
        rattachement à l'espace, puis un `standby` d'un contact absent de la liste de
          l'agent de Meta devient un `messages` (une lecture de la liste par lot)
        auto-création ou mise à jour du contact (isolée : un échec ne casse pas l'inbox)
        capture du referral CTWA (premier message seulement) : champs de la fiche
        enregistrement dans le fil
        arrivée publicitaire (`arrivees_pub`, ctwa_clid et standby compris), isolée
        routage du lead publicitaire (lot 3), isolé : il ANNOTE l'arrivée ci-dessus et
          RESTREINT les déclencheurs ci-dessous, et il reprend le fil à l'agent de Meta
          (le contact quitte sa liste) quand la publicité confie ses prospects à un
          scénario (jamais à un opérateur)
        puis, DANS CET ORDRE et chacun isolé en try/catch :
          1. mapping de formulaire  (nfm_reply -> champs de la fiche) : d'abord ce que le bloc
             Formulaire en attente range, puis le réglage du formulaire, qui le saute
          2. jeton de test          (CONSOMME le message, personne d'autre ne le voit)
          3. automations            (mot-clé, tag, lien de chaîne) -- CONSOMMENT aussi,
             et le routage publicitaire peut n'en autoriser QU'UNE, ou aucune
          4. rendu des fils pris pour rien (le routage a pris le fil, rien n'a démarré)
          5. avance de scénario     (le contact a répondu, sur ce qui reste)
          6. remise au répondeur de l'espace quand personne ne suit, selon son MODE (§ 4.4) :
             l'agent de Meta (règle 2 du mode liste), un agent IA, un scénario, ou l'équipe
```

🔴 **LE ROUTAGE PUBLICITAIRE EST ENCADRÉ PAR SES DEUX VOISINS, ET C'EST LA MOITIÉ DE SON COMPORTEMENT.**
Après l'arrivée, parce qu'il annote la ligne qu'elle vient d'écrire ; avant les déclencheurs, parce que
c'est eux qu'il restreint. Il perce aussi, pour UN cas et un seul, la doctrine « un message `standby` ne
déclenche rien » : un lead dont il a DÉJÀ repris le fil chez Meta. Le rendu des fils pris pour rien vient
après les déclencheurs, parce qu'eux seuls savent si quelque chose a réellement démarré.

🔴 **L'ordre n'est pas décoratif, et chaque maillon est isolé.** Ils partagent le MÊME job : une exception
dans l'un rejouerait le job entier, donc les statuts de livraison et l'avance de scénario avec. Aucun ne throw.

🔴 **LES AUTOMATIONS PASSENT AVANT L'AVANCE, et le message est CONSOMMÉ.** Quand un message est à la fois une
réponse attendue par le parcours en cours et le déclencheur d'un autre scénario, **le déclencheur gagne,
toujours** (décision produit). Dans l'ordre inverse, l'ancien parcours avançait et ENVOYAIT son bloc suivant,
puis le nouveau scénario démarrait et le tuait : le client recevait deux messages, dont un venant d'un
parcours qu'on venait d'abandonner. ⚠️ Fermer le parcours ne suffit pas, il faut lui RETIRER le message.

⚠️ **« Consommé » se propage par union**, du jeton de test vers les automations puis vers l'avance : un seul
message ne déclenche jamais deux choses.

⚠️ **`webhook-status` est une file SÉPARÉE** de `webhook`. Les accusés de livraison de Meta (sent, delivered,
read) arrivent par rafales : une campagne de 5 000 messages en produit trois par destinataire. Sur la même
file, une rafale d'accusés retardait la réponse à un vrai client.

🔴 **Les accusés gardent le tarif que Meta annonce** (`tarifs_meta`, migration 0163), sur les DEUX files qui
voient des accusés : `WebhookJobDeps` rend `tarifsMeta` obligatoire avec `delivery`. Toute lecture de COÛT
exclut les messages `free_entry_point` (les 72 h gratuites qui suivent un clic sur une pub) par un fragment
unique, `horsEntreeGratuite` (`src/stats/entree-gratuite.ts`) ; les courbes de VOLUME les comptent,
délibérément. Un message sans ligne de
tarif reste compté comme payant.

⚠️ **Le referral d'une publicité Click-to-WhatsApp n'arrive que sur le PREMIER message** après le clic. Ne pas
le capter à l'arrivée, c'est perdre l'origine du lead définitivement. Il atterrit dans deux champs de contact
(`pub_id`, `pub_titre`) plutôt que dans une colonne dédiée : l'origine devient ainsi filtrable, utilisable
comme variable et segmentable en campagne, sans migration. `ctwa_clid` peut arriver VIDE, n'en jamais faire
une condition. Chaque arrivée garde aussi sa ligne dans `arrivees_pub` (migration 0163), `standby` compris :
c'est la seule trace de `ctwa_clid`. La purge RGPD efface `ctwa_clid` et garde la ligne (elle anonymise la
fiche sans la supprimer, donc la cascade ne joue pas). `WebhookJobDeps` rend `arriveesPub` obligatoire avec
`inbox`.

🔴 **UNE AUDIENCE PERSONNALISÉE DE META SE CONSTRUIT DEPUIS UN SEGMENT, ET TROIS EXCLUSIONS SONT EN SQL**
(`audiences_pub`, migration 0332). La console crée chez Meta une audience « liste de clients »
(`subtype: CUSTOM`, `customer_file_source: USER_PROVIDED_ONLY`) dans le compte publicitaire de l'espace, puis la
file `audience-push` y pousse les contacts du segment par paquets de 10 000 empreintes SHA-256, un job par paquet
qui se réenfile. Le segment est désigné par les MÊMES critères que le mini-CRM (`buildContactWhere`), et
`numerosApres` (`src/pubs/audiences.pg.ts`) écarte **qui a répondu STOP** (`opt_out_at`), **un contact bloqué** et
**une fiche sans numéro**. Ces trois exclusions sont dans la requête, jamais à l'écran : une garde de consentement
qui dépend de l'écran se contourne par l'API.

⚠️ **L'empreinte d'un numéro a UN point de passage** (`numeroPourMeta` puis `empreinteNumero`,
`src/pubs/audience-liste.ts`) : les chiffres, indicatif pays compris, sans `+` ni séparateur, puis SHA-256
hexadécimal minuscule. Une normalisation qui s'en écarte remplit l'audience d'empreintes qui ne correspondent à
personne, et RIEN ne le dit : Meta répond 200 et compte les lignes reçues. Seuls `num_received` et
`num_invalid_entries` de sa réponse le trahissent, d'où leur lecture à chaque paquet. ⚠️ **Le compte rendu par
l'audience est un plancher d'affichage** : mesuré le 2026-12-01, 26 001 empreintes factices poussées pour un
`approximate_count_lower_bound` de 1000. Il ne dit RIEN de la correspondance réelle et ne doit jamais être présenté
comme un taux de reconnaissance.

🔴 **UNE AUDIENCE S'ENTRETIENT UNE FOIS PAR JOUR, ET C'EST LÀ QUE LE DÉSABONNÉ SORT** (lot 2). La poussée empêche un
désabonné d'ENTRER dans une audience ; elle ne le fait pas sortir de celle où il était déjà, et sans entretien un
contact qui répond STOP après la poussée resterait ciblé par la publicité du client. La minuterie `audiences-entretien`
(horaire, rôle `analyse`) traite chaque audience vue il y a plus de 20 h, en deux appels indépendants et idempotents :
le **retrait** (`DELETE /{id}/users`) des sortants de l'espace (`opt_out_at`, `blocked_at`, `deleted_at`, numéro encore
présent), puis la **réouverture** de l'audience, qui fait repousser tout le segment par le travail de la file. 🔴 Le
retrait passe EN PREMIER et la repoussée ne part pas s'il a échoué : au pire l'audience est incomplète, jamais trop
large. Le même passage réenfile les poussées restées en route (statut `en_cours` sans nouvelle depuis une heure) sans
toucher à leur curseur.

⚠️ **`usersreplace` n'est PAS utilisé, et c'est un choix documenté** : au-delà de 10 000 membres sa session s'étale sur
plusieurs lots, et la documentation de Meta ne dit ni si l'ancien contenu reste en place entre le premier lot et le
dernier, ni ce qu'il advient d'une session jamais terminée. Mesuré le 2026-12-01 : le plus gros espace porte 10 019
contacts poussables, 19 au-dessus de la limite par requête, donc un remplacement n'aurait pas tenu en un appel.
⚠️ **La limite assumée** : un contact qui quitte le segment par un critère que rien ne date (une étiquette retirée, un
pays changé) n'est PAS retiré, faute de savoir qui est dans l'audience ; la remise à plat est de supprimer l'audience
et de la recréer. ⚠️ Une erreur d'entretien s'écrit dans `erreur` SANS passer le statut à `echec`, qui exclurait
l'audience des passages suivants pour une panne passagère.

🔴 **LE CURSEUR DE POUSSÉE NE RECULE JAMAIS**, et c'est ce qui tient la poussée sans verrou : aucune file de ce
dépôt ne déduplique (§ automation), donc deux jobs peuvent vivre pour la même audience, et sans cette garde le plus
lent rejouerait indéfiniment le même paquet en gonflant les compteurs. Un refus DÉFINITIF de Meta (un 4xx autre que
429 : Conditions des audiences non acceptées par le portefeuille du client, compte publicitaire partagé en lecture
seule, audience supprimée) marque l'audience `echec` avec sa cause et ne lève pas ; un échec PASSAGER lève, pour que
pg-boss réessaie. La connexion publicitaire défaite en pleine poussée compte comme définitive.

🔴 **L'ÉTAPE DU WIDGET EST LA DERNIÈRE DE `processInbound`** (`src/widgets/arrivee.ts`). Chaque étape au-dessus
voit exactement ce qu'elle voyait sans widget, et un message qui ne porte aucune phrase ne coûte qu'une lecture des
widgets de son espace (`reconnaissanceDesWidgets`). Un message TEXTE qui CONTIENT la phrase d'un widget actif (à la
casse, aux accents et aux espaces près ; la plus longue gagne) reçoit l'étiquette `widget-<code>`, dérivée du code
donc stable quand le widget est renommé, et qui n'émet AUCUN événement d'automation. Puis le devenir du widget :
`scenario` démarre son scénario par le runner des automations et toutes ses gardes, sur une automation construite
en mémoire dont le propriétaire est `POSSESSEUR_WIDGET` (`src/automation/match.ts`). Son type de lancement
(`typeDeLancementDe` : `automatisme_publicite_ou_widget`) REPREND donc le fil à l'agent de Meta et le LAISSE à un
opérateur qui le tient, comme une publicité ; un `standby` démarre comme un `messages`, la reprise retirant le contact de la liste de l'agent avant
tout envoi, ou annulant le démarrage si Meta refuse. Le message qui démarre le scénario est CONSOMMÉ : ni
automation, ni avance de parcours, ni remise à l'agent de Meta ne le voient. `mba`, `agent` (grisé « à venir » à
l'écran et refusé par l'API) et `null` ne démarrent rien. Les tirs du widget vivent dans `widget_tirs`, pas dans
`automation_fires`, qui référence `automations`.

### 4.2 Une campagne part

```
POST /tenants/:tenantId/campaigns          création : destinataires matérialisés, variables résolues
POST /tenants/:tenantId/campaigns/:id/run  -> job `campaign-run` (expiration DIMENSIONNÉE au volume et au débit)
   runCampaign :
     verrou d'exécution (bail + jeton de garde + drapeau de relance)
     pour chaque destinataire pending :
       arrêt du service ? durée max du lot atteinte ? hors heures ouvrées ?
       relecture du statut (l'opérateur a pu mettre en pause)
       quality gate Meta
       claim ATOMIQUE (pending -> sending)   <- ce qui empêche le double envoi
         et relit la fiche : purge, STOP ou blocage posés depuis -> écarté (`skipped`), rien ne part
       envoi, puis résultat persisté HORS du catch d'envoi
```

**La création se fait en deux temps, lecture puis écriture.** `preparerCampagne` (`src/http/preparation-campagne.ts`)
porte TOUTES les validations et lectures de `POST /tenants/:tenantId/campaigns` : canal, scénario et son ouverture,
appartenance à l'espace (numéro, agent RCS, modèle e-mail, webhook), étages et leur normalisation, plafond de
destinataires, résolution de l'audience. Il n'écrit rien et rend soit l'entrée figée, soit le refus HTTP.
`src/campaign/create.ts` écrit ensuite la campagne et ses destinataires dans une transaction ; la route ne garde que
l'authentification, la réponse et l'avertissement de palier. 🔴 Quatre audiences à ne pas confondre : **absente** =
tous les contacts de l'espace ; **liste explicitement vide** = refusée, jamais « tous » ; **filtrée** (`contactTarget`)
= résolue une fois, bornée au plafond ; **au fil de l'eau** = aucune audience initiale, les contacts arrivent par
webhook entrant. Le vocabulaire (campagne, audience, étage, au fil de l'eau) est défini dans `GLOSSARY.md`.

🔴 **Le claim atomique par destinataire est la seule garantie anti-double-envoi.** Ni la file ni le verrou ne
la donnent : aucune file de ce dépôt ne déduplique quoi que ce soit (voir § 6).

⚠️ **Le tour de rôle d'une campagne (les réponses assignées à l'équipe) tient UN rang par campagne**
(`campaigns.tour_de_role_rang`, `integer`, sans repliage) : un rang par étage ferait tourner deux roulements sur la
même équipe, et un repliage (l'ancien `% 32767` d'un `smallint`) servait deux fois de suite la même personne. Le
DEVENIR d'une réponse (l'Inbox, l'agent de Meta, un scénario), lui, se règle par étage (`campaign_etages.devenir`).

🔴 **Le consentement se lit DEUX fois : à la construction de la liste (`optInAllows`), puis au moment d'envoyer,
par le claim** (`PgRecipientStore.claim`, son `returning` lit la fiche par sa clé primaire). Une campagne étalée
(débit bas, pause, heures ouvrées) part des heures après sa construction : une purge, un STOP ou un blocage posés
entre les deux rendent un écart, marqué `skipped` avec son motif (`MOTIF_ECART_A_L_ENVOI`, celui du STOP étant le
texte du scénario), jamais `failed` (la porte de qualité ne le compte pas). Le destinataire est réservé quand
même : un seul run l'écarte. La purge se lit sur `anonymized_at` et prime : le run tient le VRAI numéro lu à son
début, et une fiche purgée n'est ni désabonnée ni bloquée pour autant.

🔴 **Un plafond de numéro Meta ne se compte pas en échec du destinataire.** Le refus vise le numéro émetteur,
pas ce contact : on le rend à la file, on met la campagne en pause, et le balayage de reprise la relance. Le
compter en échec le rendrait injoignable sans intervention, et le suivant échouerait pareil.

**Trois motifs de pause, deux se reprennent seuls** : `debit` (une limite de cadence, qui retombe) et
`hors_horaires` (la fenêtre d'envoi du client, qui rouvre) portent un `paused_until` ; `qualite` (Meta juge le
numéro dégradé) n'en a jamais et attend une décision humaine. Relancer une pause de qualité sans rien changer
aggrave le problème et peut coûter le numéro.

⚠️ **L'expiration du job est DIMENSIONNÉE**, pas fixe : un timeout fixe ne couvre pas un run throttlé long, et
pg-boss le rejouerait en parallèle, doublant le débit. Elle est plafonnée à 23 h, parce que pg-boss REFUSE
toute expiration atteignant 24 h par un assert strict.

⚠️ **Une campagne AU FIL DE L'EAU ne se TERMINE pas** : elle sort en `running` au lieu de `completed`, sinon
son webhook cesserait de la nourrir et plus aucun lead ne serait contacté, sans le moindre signal. Son seul
point final est `POST /campaigns/:id/stop`.

🔴 **Une campagne ÉCHOUÉE ne repart jamais** (relecture de la livraison 8d de B10). « Déconnecter le numéro », son seul
écrivain (`CAMPAGNE_A_ARRETER_SQL`, `src/account/deconnexion-numero.pg.ts`), l'arrête pour de bon avec son attente, et
`campaignRunJob` refuse de la démarrer, comme une pause (son rapport le dit : `campagne échouée`). La relance
automatique des échecs (131026, 131049, la bascule d'étage) ne lit pas le statut de la campagne, ni la relance d'un run
par lui-même : sans ce refus, leur run la remettait en `running` et envoyait toute l'attente. Aucun enfileur ne la
relance légitimement : la console n'offre « Lancer » qu'à un brouillon ou une pause, le oui et le renvoi la refusent, et
les balayages des campagnes programmées, en pause, gelées ou au fil de l'eau ne prennent pas ce statut.

🔴 **Les relances automatiques ne visent qu'une campagne en cours ou terminée, et celle d'une limite de Meta (131049)
part le matin de l'espace, jamais plus de 72 heures après l'échec** (livraison 9e de B10 et sa relecture). Le réessai
d'un 131049 ou d'un 131026 et la bascule d'étage enfilent un run, qui enverrait toute l'attente d'un brouillon, d'une
campagne programmée ou en pause : leurs listes ne prennent qu'une campagne en cours, ou terminée hors fil de l'eau, la
règle du renvoi à la main (`renvoiOuvert`) écrite en SQL à côté d'elle (`RENVOI_OUVERT_SQL`, `src/campaign/renvoi.ts`) ;
le verdict d'un second 131026, qui n'envoie rien, les prend toutes. La fenêtre du matin est `matinDansLeFuseau`
(`src/campaign/retry-sweep.ts`, de 8 h comprise à midi exclue), dans le fuseau de chaque espace (`horairesEffectifs`,
celui de ses heures d'ouverture, demandé une fois par espace et par tour), sur l'heure lue en NOMBRE
(`heureDansLeFuseau` : la partie `hour` de `formatToParts`, `hourCycle: 'h23'`) : le texte de `format` en `fr-FR` (« 10
h ») se lisait `NaN`, et aucune relance n'était partie avant le 2026-12-03 ; un fuseau illisible saute les 131049 de son
espace. `listRetry131049` ne liste qu'un échec d'au moins 24 et d'au plus 72 heures (`RELANCE_131049`), sur l'instant de
l'accusé de Meta, sinon de l'envoi ; plus vieux, rien ne l'écrit, sa ligne reste en échec avec son code. La remise en
attente (`resetForRetry`) relit le budget que sa liste a lu (`retry_count = $2`) : elle est le verrou à l'exécution,
deux tours qui se chevauchent ne réessaient pas deux fois. La seule clause qu'un index sert est `r.error_code = 131049`
(`campaign_recipients_error_code_idx`, partiel sur `error_code is not null`, que l'égalité implique) : une borne s'y
ajoute à côté, jamais dans cette clause. Les nombres sont lus par la page du oui et la description de `retry_failures` ;
la case de la console (`RELANCE_LIMITE_META`, `web/lib/campagne-chaine.ts`) et le catalogue des erreurs les recopient
dans `web/`, tenus égaux par `tests/relance-131049.test.ts`.

### 4.3 Un scénario s'exécute

`walk(graph, startNodeId, ctx?, opts?)` est **PUR** : aucune IO. Il rend les actions à jouer et un état de
repos ; `executor` fait l'IO et persiste.

| Repos rendu par `walk` | Ce que ça veut dire | Qui reprend |
|---|---|---|
| `waiting` | on attend une réponse du contact | `advance`, sur le message suivant |
| `waiting` + `timeoutInMs` | bloc Question, ou template à délai « pas de réponse » : la réponse OU l'échéance | `advance` ou `claimDueQuestions` |
| `sleeping` + `resumeInMs` | bloc Attente : on attend le temps | `wake-sweep` |
| `rcs_send` | main rendue : `walk` ne peut pas savoir si le numéro est joignable | l'executor, après l'IO |
| `agent_turn` | main rendue : `walk` ne peut pas savoir ce que le modèle décidera | l'executor, après le tour |
| `aller_a` + `cible` | main rendue : un « Aller à » vise un bloc d'un AUTRE scénario (ou aucun), que `walk` ne lit pas | l'executor, qui clôt le parcours puis saute (`sauter`) |
| `inbox` | terminal, la conversation remonte à un humain | |
| `vers_mba` | terminal, bloc « Envoyer au MBA » (RC6) : l'agent de Meta prend la conversation | l'executor, qui confie APRÈS avoir clos le parcours (`confierAuMbaParLeBloc`), sans second rendu |
| `done` | fin de chaîne | |

🔴 **Le bloc Question et le template à délai sont les seuls à attendre la réponse ET le temps.** Ils restent `waiting`
et portent EN PLUS un `resume_at` : les mettre en `sleeping` pour obtenir l'échéance ferait perdre la réponse du
contact. Le délai d'un template (`timeoutValue`, `timeoutUnit`, lu par `delaiSansReponseMs`, mêmes unités et même
plafond que la Question) ne vaut que si un template part (`actionOf` non nul) ; il retient le parcours même en mode agent
de Meta (spec du menu « Scénario », décision 25). Sans délai, un template se comporte exactement comme avant, et une
flèche `timeout` résiduelle n'est jamais suivie comme « suite » (`nextNodeHorsTimeout`).

🔴 **La sortie « En cas d'échec » d'un template (poignée `non_livre`, `SORTIE_NON_LIVRE`) n'est prise QUE par l'accusé
`failed` de Meta.** Aucune suite libre ne la prend (`nextNode` et `nextNodeHorsTimeout` l'excluent) : la prendre pour une
suite enverrait un contact bien servi dans la branche d'échec. Reliée, elle fait attendre le template là où il
continuait sans attendre (agent de Meta actif, parcours d'événement) ; ailleurs il attendait déjà la réponse. L'accusé
passe EN PREMIER dans `processStatuses` (`creerLivraisonTemplates`, `src/workflow/livraison-template.ts`), avant la
livraison et la remise du fil : `failed` prend la sortie (`templateNonLivre`), `delivered` ou `read` la suite libre là
où le parcours n'attendait que lui (`templateLivre`). Un parcours d'événement qui la prend fait sortir son destinataire
de campagne des relances AVANT d'envoyer (`cederAuScenario`), un parcours ordinaire dont le fil est à un opérateur ne
fait rien. Un refus SYNCHRONE de Meta (erreur de réglage) ne la prend pas. L'outil d'un agent refuse d'envoyer seul un
tel template (`blocSeul`), et la recette d'un scénario l'écrit `si_echec`.

🔴 **La sortie « A cliqué sur le lien » d'un template (poignées `clic:btn:<i>`, `web/lib/partage/sortie-clic-lien.ts`)
n'est prise QUE par notre redirection.** Un bouton lien ne renvoie rien à WhatsApp : le parcours qui attend sur le bloc
n'en repartait que si le contact ÉCRIVAIT (l'arête libre), et le cas « il fait tout sauf appuyer sur le bouton » n'était
ni visible ni prévu. `GET /r/:code/:jeton` (`src/http/links.ts`), seul endroit où le clic se sait, appelle
`reveillerSurClic`, câblé sur `WorkflowExecutor.lienTraceClique` : le numéro vient de la fiche (`waIdOfContact`), le
modèle et le RANG du bouton de la ligne du lien tracé (`getByCode`). Le parcours ne repart que si son bloc envoie CE
modèle dans CETTE langue, et que la sortie de CE rang est branchée ; sinon rien, et c'est le comportement d'avant.
Comme l'accusé de Meta, un clic n'est PAS un message du contact : `signalDeBloc` (une seule définition, lue par toutes
les gardes d'`advance`) lui retire la mesure de réponse, la transmission à l'agent de Meta et la remise hors parcours.
Un clic de robot ne réveille rien (`estClicAutomatique` : Meta clique chaque bouton pendant la revue du modèle, et un
préfetch ferait avancer tous les parcours tout seuls) ; un clic anonyme non plus (sans jeton, on ne sait pas de qui il
vient) ; un lien de message RCS non plus (ni modèle, ni rang). `estSortieDUnSignal` tient la règle commune : ni
`nextNode` ni `nextNodeHorsTimeout` n'empruntent jamais ces sorties. ⚠️ Elle suppose un lien que NOUS suivons : un
modèle créé dans la console l'est toujours (chaque bouton URL est tracé à la soumission, `boutonsTracables`), un modèle
importé de Meta garde son adresse figée chez lui et sa sortie ne partira jamais. ⚠️ L'écran ne la propose pas sur un
bouton de carte de carousel, que le moteur sait pourtant router (et le jeton y manquerait aussi : `estAttribuable`
refuse un bouton de carte). ⚠️ **Le clic ne dit pas de QUEL envoi il vient**, et c'est assumé : un code est alloué par
(espace, modèle, langue, carte, rang) et réutilisé à chaque envoi, donc un contact qui remonte son fil et appuie sur le
bouton d'un envoi plus ancien du même modèle fait avancer le parcours qui attend aujourd'hui sur ce bloc. La parade des
réponses rapides (`messageCite`, `blocDuClic`) est hors de portée faute d'identifiant de message dans `tracked_links` ;
`tests/workflow-template-clic-lien.test.ts` épingle la décision.

🔴 **La reprise d'une échéance réserve le tour, comme `advance`.** La réclamation du balayage ne pose qu'un bail sur
`resume_at` et le parcours reste `waiting` : sans réservation, une réponse du contact arrivée pendant que le lot attend
sa reprise passait par `advance`, puis la reprise rejouait l'instantané réclamé et envoyait la relance EN PLUS de la
branche choisie. `resume` réserve donc le tour d'une échéance (`reserverAvance`, sous la condition du dernier message
qu'elle a réclamé : une réponse traitée depuis, même si elle laisse le parcours sur son bloc, la fait renoncer ; refusé :
on sort sans rien envoyer ni écrire), passe le battement du tour à ses envois comme `advance` (un bail perdu arrête les
suivants), écrit par `setStateSiEncoreSur` avec le jeton et rend le tour dans un `finally`. Coût assumé : une réponse
arrivée PENDANT la reprise n'avance pas le parcours et n'est pas transmise au répondeur (elle reste dans l'Inbox). Le
réveil d'une Attente ne réserve rien : `advance` n'atteint pas un parcours `sleeping`. ⚠️ Les longues attentes
(`explorerLesAttentes`, montage impossible et refus des sauts) ne suivent PAS la sortie « Pas de réponse » : ce qui la
suit relève de l'analyse de fenêtre, qui prévient sans refuser (décision 16).

🔴 **Un clic sur un ANCIEN message n'est pas un bouton du bloc courant.** Les sorties sont positionnelles (`btn:<i>`,
`card:<c>:btn:<b>`, `row:<i>`) : un bouton du premier template, tapé une fois la relance partie, arrivait comme le bouton
de même rang de la relance. Le webhook lit le message cité par le clic (`context.id`, `messageCite`) ; `advance`
retrouve le bloc qui l'a envoyé dans les mesures d'envoi (`workflow_node_events.meta_message_id`, kind `sent`, filtré
par espace, `blocDuMessage`) et, s'il s'agit d'un AUTRE bloc que celui où le parcours attend, lit le clic comme une
réponse écrite. Message inconnu ou lecture en panne : la lecture positionnelle d'avant. Les payloads ne changent pas :
l'API publique les expose tels quels (`buttonPayload`).

🔴 **La réponse rangée d'un bloc Question, et la pièce jointe** (spec `docs/superpowers/specs/2026-11-02-question-fichier-champ-design.md`).
Les réglages vivent dans `node.data` (`champReponse`, `rangerLigne`, `attendreFichier`, `genresFichier`), lus par
`reglagesQuestion` (`src/workflow/question-piece.ts`) ; un bloc sans eux ne range rien. Dans `advance`, une pièce se
classe par son type MIME (`classerPiece`, jamais par la catégorie de WhatsApp, un sticker jamais) ; acceptée, elle
prend la poignée `fichier` (`SORTIE_FICHIER`) et RIEN d'autre : sans cette arête elle remonte à un humain, et la
publication d'un brouillon qui attend un fichier sans elle est refusée (422 `fichier_sans_suite`). Quatre invariants :
- **Le champ ne reçoit qu'une MENTION** (`mentionDePiece`), jamais le fichier ni un lien. La table `pieces_question`
  (migration 0269) relie (espace, contact, champ) au message de Meta et à la mention EXACTE ; la purge d'un contact,
  qui anonymise la fiche sans la supprimer, efface ses lignes elle-même.
- **Le lien se fabrique à l'appel, et seulement là** : `creerAppelHttpScenario` (`src/workflow/appel-http.ts`)
  remplace un champ qui porte ENCORE la mention notée par `<PUBLIC_API_URL>/f/<jeton>` (`src/workflow/piece-lien.ts`,
  HMAC d'une clé dérivée d'`AUTH_SECRET`, 15 minutes). Un champ réécrit depuis part tel quel. L'agent IA, la poussée
  d'un désabonnement et le bouton « Essayer » n'ont pas cette capacité, et le lien n'entre dans aucun journal.
- **La mention neuve s'écrit même si sa note échoue** : sinon le champ garderait la mention d'une pièce plus ancienne,
  encore notée, et l'Appel API enverrait le lien de l'ancienne pièce.
- **`GET /f/:code` (classe `code-url`, `src/http/piece-question.ts`)** : un jeton faux, échu ou d'un autre espace rend
  le MÊME 404 sans rien lire ni tracer ; le message se relit dans l'espace du jeton, le fichier par `lireMediaMessage`
  (mêmes en-têtes que l'Inbox) ; jamais de 5xx ; plafond PAR PIÈCE (jamais par `req.ip`, qui est le proxy), refusé en
  429 `rate_limited` avec `retry-after` ; chaque téléchargement trace `piece.telechargee` à l'espace. 🔴 Pas de HEAD
  (`exposeHeadRoute: false`) : celui que Fastify expose par défaut jouerait tout le gestionnaire, lecture chez Meta,
  trace et plafond compris, pour ne rien servir.
- **La pièce part EN FICHIER quand le corps est un « formulaire »** (`multipart/form-data`, migration 0325) : une ligne
  `fichier` de la requête porte le lien que l'Appel API vient de fabriquer, et `lecteurDesPieces`
  (`src/workflow/appel-http.ts`) le télécharge par `/f/` (même relecture, même plafond, même trace `piece.telechargee`)
  avant de l'envoyer (`materialiserFormulaire`, `src/agent/corps-formulaire.ts`). 🔴 Il ne télécharge QUE les liens de
  cet appel : une ligne `fichier` qui vaut autre chose est refusée, sinon elle ferait télécharger n'importe quelle
  adresse depuis le worker. `fichiers` est REQUIS dans `AppelConnecteur` : `null` pour l'agent IA, la poussée
  d'opt-out et le relais du MBA, qui refusent alors l'appel au lieu d'envoyer le texte à la place du fichier. Délai
  `DELAI_APPEL_PIECE_MS` (30 s) et lecture de la réponse jusqu'à `MAX_OCTETS_REPONSE_PIECE` (2 Mo) pour ces appels.

🔴 **Une réponse rangée dans un champ `json` perd ses images** (`sansImages`, `src/lib/sans-images.ts`, dans
`valeurPourChampJson`) : data URI d'image ou base64 d'au moins 1 000 caractères, clé ou élément de liste retiré. Une
pièce d'identité ne doit pas devenir une donnée de fiche (console, export, API). **Une donnée de type `json`**
(`TypeVariable`) se relit en objet (`lireValeurJson`) et, seule dans un corps JSON, s'insère telle quelle ; vide, elle
disparaît d'une liste (`construireCorps`, `variablesJson`). La route la réserve à l'origine `champ` et au corps JSON brut ;
`paramsDuConnecteur` et le relais du MBA ne l'exposent jamais au modèle.

🔴 **Une source `oauth_password` ne porte pas de jeton, elle le DEMANDE** (`src/agent/jeton-oauth.ts`, migration 0325).
`agent_tool_sources.auth_oauth` garde ce qui n'est pas secret (adresse du jeton, `client_id`, identifiant, scope), le
mot de passe reste dans `auth_secret_enc`. `jetonsOAuth.entetes(source)` est le point de passage UNIQUE des en-têtes
d'authentification pour le résolveur, l'épreuve et l'essai (tout mode ; les autres délèguent à `enTetesAuthSource`).
Le jeton se demande par le transport des connecteurs (adresse publique vérifiée, pas de redirection, lecture bornée),
se garde EN MÉMOIRE par copie jusqu'à `expires_in` moins 30 s, sous une EMPREINTE de la configuration (un mot de passe
changé ne réutilise pas l'ancien jeton), une seule demande en vol par source ; un 401 ou 403 de l'API l'oublie. Un
jeton refusé n'envoie AUCUN appel au système du client. Un serveur MCP ne peut pas être `oauth_password` (route).

🔴 **Le canal est porté par le PARCOURS, pas par le bloc** (`workflow_runs.channel`). Un bloc « message
rapide » dit l'INTENTION, pas le tuyau : WhatsApp et RCS savent tous deux le faire. Un bloc RCS réellement
envoyé fait passer le parcours en `rcs`, un template le ramène à `whatsapp`, un message rapide suit le canal
courant. Un bloc RCS **sauté** (opt-out, agent absent) ne bascule rien : le repli « non joignable » est
WhatsApp, et le faire partir en RCS chez un contact qu'on vient de constater injoignable n'aurait aucun sens.

🔴 **Les variables d'un template envoyé par un bloc : le bloc d'abord, le template ensuite, la campagne au-dessus.**
Le premier template d'un scénario lancé en campagne reçoit ses valeurs déjà résolues par contact (`paramMapping`,
`firstTemplateParams`), que l'étape Contenu pré-remplit avec les choix du bloc. Tout autre envoi prend, position par
position, la source choisie dans le bloc (`node.data.variables`, jugée une par une par `parseParamHints` dans
`actionOf`) puis celle posée sur le template (`template_param_hints`), fusionnées par `sourcesDuBloc`
(`src/workflow/template-send.ts`) ; une position sans source ou un champ vide fait refuser l'envoi. La route HubSpot
« transaction » fait la même fusion (`modeleDOuverture` rend les choix du bloc). Le bloc n'enregistre que les
positions qui diffèrent du template (`web/lib/variables-bloc-template.ts`) : les autres continuent de le suivre.

🔴 **Un template non approuvé ne part pas chez Meta** (menu « Scénario », lot 3, décision 27). La branche des indices de
`sendTemplate` (`src/workflow/envois-bloc.ts`) refuse un statut autre qu'approuvé, relu HORS du cache de cinq minutes
(`templateVarInfo(..., { frais: true })` : un template tout juste approuvé serait sinon refusé), sur la langue du bloc
seulement (un repli sur le nom seul laisse Meta trancher) ; un statut absent ne bloque pas. Le refus nomme la cause
(« en validation chez Meta », « refusé par Meta », « mis en pause par Meta »...) au lieu d'une erreur de Meta : c'est le
cas courant du lien de test, qui joue le brouillon, donc un template écrit depuis un bloc et encore en validation. Le
premier template d'une campagne (valeurs déjà résolues) n'est pas concerné.

🔴 **La fenêtre de 24 h de WhatsApp gouverne ce qui peut OUVRIR et ce qui peut SUIVRE, et ce sont deux règles
distinctes.** Peuvent ouvrir à froid : un **template** WhatsApp, ou un **bloc RCS** configuré (le RCS n'a
aucune fenêtre, c'est une règle de WhatsApp et pas du monde). Après une attente, seul un template part encore ;
un message rapide, une question ou un formulaire seront refusés. Cette règle a **trois détenteurs** :
`besoinsFenetre` (reprise), la garde de `runFrom` (ouverture à froid) et `ouvertureApi` (API publique,
`src/workflow/ouverture-api.ts`, qui juge ce qui part en PREMIER depuis l'entrée ou depuis le bloc visé). Un
« Aller à » vers un autre scénario passe par la deuxième : le parcours d'arrivée est un démarrage (voir plus bas).

🔴 **Un démarrage de parcours a un TYPE, et le type décide de tous ses réglages** (`src/workflow/lancements.ts`).
`TypeDeLancement` est une liste fermée : Inbox, agent de Meta (scénario, bloc), agent IA (scénario), automatisme
(ordinaire, chaîne, publicité ou widget), lien de test, campagne (scénario, bloc), répondeur (agent IA, scénario), et le saut d'un « Aller
à » (`aller_a`, `aller_a_masse`), le seul que l'exécuteur lance lui-même, sans demande à l'entrée de lancement. `POLITIQUE_DE_LANCEMENT` donne pour chacun
la reprise du fil (`non` : arrêté par un fil tenu ; `oui` : repris même à un opérateur ; `sauf_operateur` : repris à
l'agent de Meta seulement), la publication des étiquettes posées (jamais sur un chemin de masse), le graphe joué
(publié ; fourni par l'appelant ; brouillon figé pour le seul lien de test ; fourni et figé pour le seul répondeur)
et la garde de fenêtre (gardée, selon la preuve de l'appelant, levée sur un bloc de départ d'automation, levée), et
comment se clôt la session d'agent IA du parcours que le démarrage remplace (`sessionRemplacee` : `interrompue`, close en
`erreur`, pour tous les types sauf `agent_ia_scenario`, où elle est `retiree`, close en `sortie` avec le motif
`scenario_lance`, qui n'est PAS un handle du bloc). Dans les deux cas le parcours remplacé est CLOS, jamais avancé. Qu'un
graphe se fige ne se décide qu'à un endroit, `grapheAFiger`, que l'exécuteur lit à la création du parcours. `WorkflowExecutor.demarrer` lit la table
lui-même : aucun câblage ne pose plus de réglage brut, il choisit un type et passe par l'entrée `creerLancements`,
construite par `buildWorkflowRuntime` sur l'exécuteur du processus (l'API et le worker ont donc la même). Une
automation reçoit son type de `typeDeLancementDe` (`src/automation/match.ts`), sur son propriétaire NOMMÉ ; le
runner construit la demande et le worker la transmet telle quelle. `tests/workflow-lancements.test.ts` exécute la
table type par type, sur le vrai contrôle du fil.

🔴 **Un parcours né d'une automation n'envoie un modèle Marketing qu'à une fiche d'accord** (décision A du cadrage
mm-hubspot du 2026-11-02, colonne `marketing` de `POLITIQUE_DE_LANCEMENT` : `accord_fiche` pour les trois
`automatisme_*`, `accord_fiche_sauf_ouverture` pour `campagne_scenario`, `libre` pour tout le reste). La garde vit dans
`apply`, gouvernée par le paramètre que pose le CHEMIN, jamais dans `sendTemplate` : les campagnes à bloc et l'API publique
ont déjà filtré sur leur propre règle (`optInAllows`, à la construction), et le workflow HubSpot a écrit l'accord sur la fiche avant tout envoi (ou refusé tout Marketing du
graphe). À chaque bloc Modèle, après le STOP qui prime toujours : la catégorie, lue sur le même cache que l'envoi
(`categorieDuModele`, sur `templateVarInfo`), Marketing ou illisible exige `opted_in` sur la fiche, lu EN DIRECT
(`aAccordMarketing`, `aAccordMarketingParWaId`), une fois par liste d'effets ; un Service part. Sans accord, le bloc est
sauté et les envois qui le suivent dans la liste aussi (les étiquettes et les champs se posent), motif
`MOTIF_SANS_ACCORD_MARKETING`. Un bloc « consentement » du scénario posé avant vaut accord (la fiche est relue). La
règle se FIGE à la naissance du parcours (`workflow_runs.accord_marketing_exige`, migration 0272, écrite par `start`,
relue par les quatre lectures « !== false » : une lecture qui l'oublierait fait refuser au lieu de laisser partir) et
voyage dans les trois reprises (`resume`, `advance`, `envoyerBlocDepuisAgent`) et dans les « Aller à » (le départ `saut`
la porte, requise ; `accordMarketingExige` est la seule lecture de la politique). Rien de parti : au démarrage rien n'est
créé (le runner journalise et efface le tir) ; à une reprise ou à un saut, le parcours se CLÔT en `done`, sans passer à
l'équipe ni entrer au journal des échecs de scénario, et la main revient à l'agent de Meta (un déclencheur de masse, un deal
HubSpot sur une étape peuplée, remplirait sinon « À traiter »). Au réveil, la fenêtre de 24 h fermée ne l'emporte pas
quand le Marketing refusé précède tout message qui l'exigeait (« attendre, Marketing, message rapide » : ces messages
auraient été sautés avec lui), un bloc agent compris ; un message de session placé AVANT reste, lui, remonté à l'équipe,
même derrière un e-mail parti (il ne compte ni comme envoi parti, ni comme refus). Les deux dépendances sont requises ; les fixtures disent
`toujoursDAccord` (le comportement d'avant) ou `jamaisDAccord` (`tests/consentement.ts`), et `categorieIllisible` est
dans `depsInertes`. Les parcours nés avant la colonne valent `false` et finissent sans la garde. Le bloc RCS n'y passe pas.

🔴 **Une campagne à scénario garde tout modèle Marketing SAUF son ouverture** (décision de Julien du 2026-11-05, la règle
la moins stricte : l'audience ne bouge pas). Sa liste est triée à la construction sur la catégorie COCHÉE pour la campagne,
qui décrit son modèle d'ouverture ; `accord_fiche_sauf_ouverture` fige la garde à vrai dans le parcours, et
`ouvertureExemptee` (départ depuis l'entrée seulement) fait partir sans elle le PREMIER modèle de la liste du démarrage
(`apply` en `sauf_ouverture`, jamais figé : une reprise n'a pas d'ouverture). Tout modèle Marketing suivant (même liste
quand l'agent de Meta répond, réveil, réponse, bloc d'un agent, « Aller à ») part seulement à une fiche `opted_in`, et un
refus clôt le parcours sans passer à l'équipe, comme pour une automation. L'ouverture n'est pas revérifiée parce que la
catégorie de la campagne est un choix à la main : une campagne cochée Service sur un modèle Marketing verrait sinon ses
destinataires sans accord refusés au démarrage, comptés `failed` par la porte de qualité, qui peut la mettre en pause.
⚠️ « Message et scénario » partage le type : le premier modèle de son scénario est exempté comme une ouverture. ⚠️ Un
envoi `/v1/sends` qui démarre un scénario depuis son entrée part aussi en `campagne_scenario` : la garde vaut pour
l'intégrateur. ⚠️ Un modèle de repli WhatsApp derrière un RCS sauté tout de suite est dans la liste du démarrage (exempté) ;
derrière un RCS revenu « non joignable », il part par `advance` (vérifié).

⚠️ **Répondre à un message RCS ne rouvre pas la fenêtre WhatsApp** : ce sont deux tuyaux distincts. Seul le
formulaire reste impossible derrière un RCS, n'ayant aucun équivalent : le parcours ne fait pas semblant, il
remonte la conversation à un humain.

⚠️ **Le builder MIROITE cette analyse côté front** (`web/lib/campaign-eligibility.ts`), parce que la frontière
de build interdit de partager un module. `tests/web-campaign-eligibility.test.ts` compare les DEUX
implémentations sur une table de graphes. 🔴 **Cette table doit contenir une valeur INCONNUE**, pas seulement
les valeurs légitimes : c'est le seul cas où deux formulations « équivalentes » (liste blanche contre
négation) se séparent, et c'est exactement celui qu'on n'écrit pas parce qu'il « n'arrive jamais ».

⚠️ **L'index d'une réponse EST sa sortie** (`btn:<i>`, `row:<i>`). Les libellés vides sont filtrés APRÈS
numérotation : filtrer avant renuméroterait, et le contact partirait dans la mauvaise branche. Supprimer une
ligne depuis le panneau passe par un événement que le BUILDER traite, parce que lui seul voit les arêtes. Changer le
template d'un bloc (choisi dans la liste, ou écrit depuis le bloc, menu « Scénario », lot 3) fait SUIVRE à chaque flèche
de bouton le bouton du nouveau template qui porte le même texte, dans l'ordre des boutons, sinon elle part
(`flechesSuivantLesBoutons`, `web/lib/workflow-sorties.ts`) : jamais une branche décalée ; « Pas de réponse » et la sortie
libre ne bougent pas.

🔴 **Le bloc Formulaire a deux sorties** : `rempli` (`SORTIE_FORMULAIRE_REMPLI`, `web/lib/partage/sorties-formulaire.ts`)
et l'arête libre, « Toute autre réponse ». La réception marque un `nfm_reply` (`InboundMessage.formulaire`), jamais
déduit du `buttonPayload`, qui porte alors le JSON de la réponse ; n'importe quel formulaire renvoyé compte. Sur ce
bloc, `advance` ignore tout autre payload (un bouton d'un ancien message ne nomme aucune de ses sorties) : `rempli`,
sinon l'arête libre, sinon l'arrêt. Un formulaire renvoyé passe donc par l'arête libre quand `rempli` n'est pas
reliée, ce qui garde intacts les montages d'une seule flèche. Sa mesure porte `rempli`, pas le JSON.

🔴 **Un bloc traversé sans rien envoyer ne suit que l'arête libre** (`nextNodeSansHandle`), jamais la première venue
(`nextNode`) : celle-ci peut être `btn:<i>`, `row:<i>` ou `timeout`, l'issue d'un message qui n'est jamais parti. Cela
vaut pour le message rapide sans texte et le template sans modèle quand l'agent de Meta est le répondeur (sans lui, ils
attendent, par historique), et pour la question sans texte dans tous les cas ; sans arête libre, le parcours s'arrête.
`walk` et `waitBeforeSessionMessage` répondent pareil. Tenu par `tests/workflow-choix-controle.test.ts`.

🔴 **Un message rapide à boutons a une sortie `ensuite`, « Puis, sans attendre »** (`SORTIE_ENSUITE`,
`web/lib/partage/sortie-ensuite.ts`, 2026-11-10). `walk` parcourt sa suite APRÈS avoir posé l'envoi du message, en
`sansAttente`, puis rend `waiting` sur LE MESSAGE : un parcours n'a qu'un curseur, et un tap revient en `btn:<i>` sans
nommer son message. La suite ne contient donc que des blocs qui n'attendent rien (`passeSansAttente`) : le moteur
s'arrête AVANT le premier qui attendrait, sans l'envoyer, et la publication le refuse (422 `suite_qui_attend`,
`refusSuiteQuiAttend`). `advance` ne la prend jamais : un tap suit `btn:<i>`, un texte l'arête libre (`ensuite` porte
une poignée). Un message sans bouton n'a pas cette sortie, et le builder retire l'arête quand la liste des réponses
devient vide (`sansSortieEnsuite`) : `nextNode` la suivrait sinon, invisible. Un modèle à boutons ne l'a pas.

🔴 **Le bloc Formulaire RANGE les éléments qu'il cite, pour son scénario** (2026-11-10). `data.rangement` :
`{ <clé de l'élément>: <clé du champ> }`, `''` = ne pas enregistrer, lu défensivement (`rangementDuBloc`,
`web/lib/partage/rangement-formulaire.ts`). La console n'y garde que les EXCEPTIONS au réglage du formulaire ; elle lit
les éléments sur `GET /flows/:id/sorties` (en base pour un formulaire de Messaging Me, dans le flow_json chez Meta pour
un formulaire du Business Manager, qui n'a ni `_ref` ni `mapping` : `sortiesDuFlowJson` lit le `payload` des actions
`complete`, seul contenu de `response_json`). L'écriture se fait dans le job du webhook, AVANT l'avance qui quitte le
bloc (`rangerParLesParcours`, `src/webhooks/rangement-par-le-parcours.ts`), sur la réponse COMPLÈTE
(`InboundMessage.reponseFormulaire`, le `buttonPayload` étant tronqué à 2 000 caractères), par l'écriture de fiche du
parcours (HubSpot compris). Le bloc ne range que la réponse au formulaire QU'IL a envoyé : son `flow_token` le nomme
(`jetonDeFormulaire`, `formulaireDuJeton`), parce que n'importe quel formulaire renvoyé fait avancer le bloc et que nos
clés sont des mots courants. Ses clés reviennent à `processFlowCompletions`, qui les SAUTE : un élément ne s'écrit
jamais à deux endroits, et décider et écrire au même endroit fait qu'une avance gelée (fil tenu par un opérateur) ne
le perd pas. Le consentement reste au formulaire (il tient au composant OptIn). ⚠️ Limite acceptée : une redélivrance
APRÈS que le parcours a quitté le bloc retombe sur le seul réglage du formulaire.

🔴 **Le bloc Condition a des FAMILLES** (RC5, `src/workflow/conditions.ts`). `data.familles` : 10 au plus, chacune
`{ code, nom, groupe }`, son groupe de clauses en ET ou en OU. Le moteur les teste dans l'ordre et suit la PREMIÈRE
vraie, sinon « Sinon » (`sortieDeCondition`). Une famille sort par une poignée tirée de son CODE, jamais de sa place
(`poigneeDeFamille`) : `true` pour la famille d'origine, `famille:<code>` pour une famille ajoutée, `false` pour
« Sinon ». Réordonner ou retirer une famille ne décale donc aucune arête, contrairement aux lignes de menu ci-dessus ;
le retrait passe par l'événement `wf-condition-familles` (même contrat que `wf-agent-change`), qui retire SON arête et
aucune autre. Une famille vraie mais non reliée arrête le parcours, comme une branche non reliée avant elle.
- **Compatibilité sans migration** : un bloc SANS `familles` (tous ceux d'avant) se lit comme UNE famille de code `true`
  portant son `match` / `clauses`. Ses sorties restent `true` / `false`, et ni le graphe publié ni ses arêtes ne bougent.
  L'écran garde cette forme tant qu'il n'y a qu'une famille d'origine sans nom (`ecrireFamilles`) ; dès qu'il y en a
  deux, ou un nom, `familles` fait foi et l'ancienne forme est effacée. `tests/condition-familles.test.ts` fait
  passer des graphes d'avant par le moteur neuf contre le pas « condition » d'avant, recopié mot pour mot.
- 🔴 **`sortiesDeCondition(node)` est le SEUL endroit qui nomme ces sorties** (familles puis « Sinon »), côté serveur et
  dans son miroir console (`web/lib/condition-familles.ts`, parité tenue par `tests/web-condition-familles-parity.test.ts`).
  `true` et `false` étaient écrits en dur à sept endroits (`walk`, `scanOpening`, `waitBeforeSessionMessage`, leurs
  deux miroirs, les mesures d'un scénario, les flèches du canevas d'Analytics) : un lecteur qui les nommerait encore
  ne verrait pas une famille neuve, sans aucune erreur. L'aperçu de première réponse, lui, ne lit aucune sortie : une
  Condition y reste indécidable, familles ou pas.
- **Bornées au moteur, pas à la publication** : `parseGraph` ne lit pas `data`, et la publication ne valide de `data`
  que les blocs « Aller à » (ci-dessous). Au-delà de dix, le surplus est ignoré ; un code invalide, en double ou égal à `false` écarte sa
  famille (`famillesDeCondition`). Même doctrine que `MAX_DESTINATAIRES_EMAIL` : un refus à l'enregistrement
  automatique bloquerait tout le scénario pour un bloc, et l'écran ne produit ni l'un ni l'autre.
- **Les champs SYSTÈME** : trois clauses que la plateforme sait sans saisie. `dernier_message_recu` (les opérateurs
  d'une date, sur le dernier message ENTRANT, tous canaux, réaction exclue : `PgInboxStore.dateDernierMessageRecu`),
  `langue_detectee` (`contacts.langue_detectee`, comparée sur la langue principale sans casse :
  `PgContactStore.langueDetecteeParWaId`), `pays` (« est l'un de », déduit du numéro par `paysDuNumero`,
  `src/crm/phone.ts`). Les deux premières coûtent une requête chacune, faite SEULEMENT si un bloc (ou la condition
  d'une automation) les teste, sur le modèle de la dernière saisie (`BesoinsContexte`, `besoinsDesClauses`) ; le pays
  se lit sur le numéro déjà dans le contexte. Absent veut dire VIDE, jamais une valeur inventée : un contact qui n'a
  jamais écrit n'est ni « plus vieux » ni « plus récent » que sept jours, une langue jamais apprise n'est pas
  « français », un contact sans numéro n'a aucun pays.

🔴 **Le bloc « Aller à »** (RC5, `aller_a`, `src/workflow/aller-a.ts`). `data.cible` porte le code public d'un bloc
(`nod_<client>_<ULID>`, `data.code`) de n'importe quel scénario de l'espace, `data.cibleLibelle` le nom que l'écran a
retenu. Aucune sortie. Les réponses déjà données suivent le contact sans rien transporter : un parcours ne porte aucune
variable propre, tout vit sur la fiche.
- **Même scénario** : `walk` suit le saut comme une flèche (`blocDuCode` sur le graphe JOUÉ, le brouillon figé d'un test
  compris), dans le même enchaînement. Un retour sur un bloc déjà visité est arrêté par sa garde `visited` : c'est la
  réponse à une boucle sans pause, et une pause (une réponse, un réveil) la réarme. `scanOpening`,
  `waitBeforeSessionMessage` et leurs miroirs console, l'aperçu de première réponse et les mesures le suivent pareil.
- **Autre scénario** : `walk` rend `aller_a`. L'appelant (`runFrom`, `advance`, `resume`) applique les actions, ÉCRIT la
  fin de CE parcours (`done`), puis `WorkflowExecutor.sauter` résout la cible (`resoudreBloc`, le `resolveNode` de
  `/v1/sends`, sur les graphes PUBLIÉS de l'espace) et démarre un parcours du scénario visé SUR le bloc visé, par
  `demarrer`, donc par toutes les gardes de `runFrom`. Type `aller_a` (reprise `oui`, publie, graphe publié, fenêtre
  selon preuve), ou `aller_a_masse` quand le saut est franchi au démarrage d'une campagne : 🔴 sans lui, une campagne
  publierait un « tag ajouté » par destinataire. Le départ `saut` porte la preuve de fenêtre (le démarrage qui l'a
  franchi, l'entrant qui l'a déclenché, l'état RÉEL de la fenêtre au réveil), le compteur de sauts et le message
  déclencheur (inscrit comme déjà reçu, sinon sa redélivrance avancerait le parcours neuf). Une cible de CE scénario
  absente du graphe joué ne se cherche jamais dans une autre version.
- 🔴 **Garde anti-boucle ENTRE scénarios** : `walk` ne voit qu'un graphe. Le compteur `sauts` voyage dans le départ
  (un appel direct, aucune file), et au-delà de `MAX_SAUTS_SANS_PAUSE` (20) le saut n'a pas lieu.
- **Un saut qui n'a pas lieu** (boucle, aucune cible, cible disparue ou d'un autre espace, scénario d'arrivée qui refuse
  de démarrer, panne) est un trou de montage : une ligne au journal des échecs de scénario
  (`workflow_advance_failures`, `journaliserEchec`), et la conversation passe à l'équipe, sans escalade. Le
  démarrage qui l'a franchi rend `true` : la suite est l'affaire du saut.
- 🔴 **La publication refuse** (`refusDePublication`, 422 `aller_a_invalide`, seulement si le brouillon porte un saut) :
  un saut sans cible, une cible ni dans le brouillon ni dans la version publiée d'un autre scénario de l'espace, et un
  saut vers un autre scénario atteint après 24 h d'attente cumulée (`sautsApresAttenteLongue`) dont le bloc visé envoie
  d'abord un message de session (`scanOpening` depuis lui, en suivant les sauts). La console ne voit pas le graphe d'à
  côté, d'où un refus et non un avertissement ; le même montage DANS le scénario reste l'avertissement de l'écran. Une
  campagne et l'API publique refusent un scénario dont un saut vers ailleurs précède le premier envoi
  (`sautsHorsScenario`).
- **Dupliquer un scénario** recale ses sauts internes sur les codes neufs de la copie (`sautsDeLaCopie`) : sans ça, la
  copie enverrait ses contacts dans l'original. Un saut vers un autre scénario ne bouge pas.
- **L'écran** : la palette « Aller à », un panneau qui choisit la cible par scénario puis bloc (ce scénario : ses blocs
  du brouillon qui ont un code ; un autre : ses blocs publiés, `GET /nodes`) ou par un code collé, et sur chaque carte un
  bouton qui copie `data.code`, grisé tant que le bloc n'en a pas. Le code d'un bloc neuf arrive par la réponse du
  `PATCH` (`useEnregistrementScenario`, `surCodes`), recopiée sur la carte.

🔴 **Une référence rangée dans un graphe n'a pas de clé étrangère.** Un bloc désigne sa cible par une valeur de son
`data` (l'appel d'un « Appel API » par `requestId`, le code visé par un « Aller à », l'agent d'un bloc Agent IA, un
modèle, un champ) : la base ne garde rien. La suppression de la cible la cherche donc elle-même dans `graph` ET
`draft_graph`, hors scénarios système : un appel de connecteur se refuse en 409 en nommant ses scénarios
(`scenariosQuiUtilisent`, `src/agent/requetes.pg.ts`), comme un scénario visé par un « Aller à ». Ce balayage ne va
jamais dans la projection commune d'un magasin (`parId`), que chaque appel d'outil et chaque bloc relisent, et un
`nodes` qui n'est pas un tableau s'ignore au lieu de faire lever `jsonb_array_elements`. Les autres références (agent,
modèle, champ, formulaire) restent à inventorier (`todo.md`).

#### Le fichier d'un message rapide, et la médiathèque

Spec `docs/superpowers/specs/2026-10-14-medias-message-rapide-design.md`, plan du même jour.

- **Le champ** : `data.imageUrl` du bloc porte une image, une vidéo MP4 ou un PDF, sous la forme `/m/<code>.<ext>` ;
  l'extension dit le genre (`genreParAdresse`, `src/medias/fichier.ts`). Le nom du champ ment depuis la vidéo : les
  graphes enregistrés le portent, le renommer les réécrirait tous.
- **Le dépôt** (`POST /tenants/:tenantId/rcs/media`) : le type se tranche sur les octets (`typeFichier` ; un MOV ou un
  3GP renommé est refusé), une vidéo est lue au dépôt (`verifierVideo` : H.264, son AAC unique, jamais le profil High
  avec images B qu'Android ne lit pas), 2 Mo pour une image, 16 Mo pour une vidéo ou un PDF, nom nettoyé
  (`nomDeFichier`), contrôles réunis dans `jugerFichier` (`src/http/rcs-media.ts`). Le quota est une limite de l'offre
  (`Limites.stockageOctets`), vérifié sous verrou d'espace dans `PgRcsMediaStore.deposer` ; un fichier identique
  (empreinte SHA-256) rend sa fiche sans rien consommer. Claude dépose par l'adresse publique d'un fichier
  (`add_media`) : le téléchargement gardé des en-têtes (`telechargerFichierProduction`, sur `telechargerOctets`), puis
  `jugerFichier` ; jamais un fichier en base64 dans la conversation.
- **Qui lit quoi** : `/m/` ne sert QUE les images (l'opérateur RCS les télécharge) ; une vidéo ou un PDF n'ont aucune
  adresse publique. L'envoi les lit par (espace, code) (`TemplateMediaPreparer.prepareFichier` sur
  `lireDeLEspace`), sans HTTP, puis les téléverse chez Meta (30 jours là-bas, cache de 7 jours par espace, numéro et
  adresse). 🔴 Une adresse qui n'est pas une fiche de l'espace a été saisie par le client : elle passe par le
  téléchargement gardé des en-têtes de modèle (`telechargerEnteteProduction` : `fetchPublic`, `resolutionPublique`, sans
  redirection, lecture bornée), jamais par un `fetch` nu, et son type se relit sur les octets. La console ouvre un
  fichier sous session (`GET /tenants/:tenantId/rcs/media/:code/fichier`) et l'enregistre (lien `download`).
- **L'envoi** : l'en-tête d'un interactif est typé (`EnTeteMedia`), un fichier sans bouton part par `sendMedia` (le PDF
  sous son nom), et le texte est borné à `TEXTE_MAX_AVEC_FICHIER_OU_BOUTON` (1 024, la légende de Meta) par un refus
  nommé. Sur un parcours RCS, une vidéo ou un PDF font refuser le bloc (`envoyerQuickEnRcs`).
- **Le stock** : la suppression est refusée tant que `utilisations` trouve le code (scénarios brouillon ET publié,
  messages RCS vivants, campagnes non `completed` et étages de leur chaîne, brouillons de campagne), puis douce
  pendant `GRACE_SUPPRESSION_JOURS` : `/m/` sert encore le fichier, pour un visuel RCS téléchargé tard. L'étape `medias`
  de la rétention générale efface au-delà. 🔴 Les écrans qui téléversent sont inventoriés par
  `tests/medias-lieux.test.ts` : un écran neuf qui pose `<ChampImageHebergee>` doit dire où son contenu est enregistré.
- **Où vivent les octets** (lot A, migration 0256) : au bucket `mm-medias-prod` (Object Storage, Amsterdam, privé)
  quand les cinq variables `OBJETS_*` sont posées, en base (`rcs_media.bytes`) sinon. Une fiche est l'un OU l'autre,
  jamais les deux ni aucun (CHECK `rcs_media_bytes_ou_objet`) : au bucket, elle garde la clé
  `tenants/<tenant_id>/<code>.<ext>` (`cle_objet`) et `bytes` est vide. La lecture sait faire les deux tant que la
  recopie n'a pas vidé la base (`scripts/medias-vers-objets.mts`, rejouable) ; `/m/` sert l'objet en FLUX, la
  connexion à la base rendue dès la fiche lue. Le dépôt envoie l'objet AVANT la transaction (16 Mo ne tiennent ni le
  verrou ni une connexion), et l'efface si la fiche n'est pas écrite. La purge du worker efface l'objet PUIS la fiche ;
  la suppression d'un espace efface son préfixe (étape `fichiers`, avant la purge). Le magasin
  (`src/lib/magasin-objets.ts`) est construit une fois par processus dans le socle et passé, `null` compris, à chaque
  `PgRcsMediaStore` : sans lui, une fiche au bucket ne se lit pas, et ça se voit (erreur, jamais un 404 muet). La carte
  « octets en base » de `/ops` ne compte que ce qui reste en base.
- **Le cache devant `/m/`** : Cloudflare garde chaque image un jour (le `cache-control` de la route), sous une clé qui
  IGNORE la chaîne de requête (règle de cache « Images /m/ sans chaîne de requête » de la zone `messagingme.app`). 🔴 La
  route ne lit donc jamais un paramètre de requête : une variante (`?w=200`) recevrait la copie de l'adresse nue.

#### Un scénario écrit par l'API ou le MCP (spec `docs/superpowers/specs/2026-11-02-scenarios-api-design.md`)

Un seul service, `src/workflow/scenarios-api.ts`, que `/v1/scenarios` (`src/http/v1-scenarios.ts`) et les outils
`create_scenario`, `get_scenario`, `update_scenario`, `delete_scenario` (`src/mcp/outils-scenarios.ts`) appellent pour
juger, écrire et relire une recette. Deux écarts voulus, de Claude seul (B10, livraison 7g-6) : `get_scenario` lit par
`lireScenarioEnLecture`, qui rend en vue ce que la recette ne dit pas, et y joint ce qui lance le scénario, lu par les
fonctions de la console (ci-dessous) ; `delete_scenario` envoie un scénario de la console au oui d'un admin, par la
suppression de la console (ci-dessous), au lieu du refus de `supprimerScenario`.
`send_scenario_to_contact` (même fichier) prépare au oui le départ d'un scénario vers UNE personne par
`preparerEnvoiIndividuel` (`src/mcp/outils-modeles.ts`), comme `send_template_to_contact` ; le clic l'envoie avec la
cible `scenario` et `category: utility`, que le chemin public durcit en la catégorie du template d'ouverture lue chez
Meta (`src/mise-en-ligne/envois.ts`).

🔴 **Le graphe brut n'entre jamais de l'extérieur.** L'appelant envoie une RECETTE (`src/workflow/recette.ts`, lue par
`lireRecette` : Zod `safeParse`, schéma fermé, bornes de `web/lib/partage/message-rapide.ts`, les mêmes que l'éditeur et
le moteur). `compilerRecette` (`recette-graphe.ts`) en fait le graphe que la console écrit, champ pour champ :
`templateButtons` recopiés du template approuvé, branche `btn:<index du bouton dans le template>`, sorties de l'agent
recopiées dans `data.sorties` et câblées comme `grapheDuRepondeur` (règles d'arrêt, `humain` et `timeout` vers une fin
silencieuse ; `echec`, `plafond`, `sans_source` sans arête), arête libre pour la réponse écrite. Une réponse rapide
sans suite est refusée : cliquée, elle remonterait à l'équipe en trou de montage (`boutonSansSuite`). Un template sans
réponse rapide termine le parcours : avec l'agent de Meta en répondeur, il n'attend pas, et une suite en message de
session ferait refuser tout le démarrage.

🔴 **Les identifiants des blocs dérivent de leur chemin dans la recette et de leur type** (empreinte de l'entrée, du
texte de chaque bouton suivi). Un remplacement redonne donc le même id à un bloc resté au même endroit, et son code
`nod_` est repris du graphe publié : un contact arrêté dessus reprend au bon endroit (`grapheDuRun` lit le publié), et
`/v1/sends` comme les « Aller à » qui visent ce code continuent de le trouver. 🔴 À chemin, type et sorties égaux, un
bloc du graphe remplacé garde aussi son id et sa place (`signatureDe`, `src/workflow/recette-graphe.ts`) : un scénario
dessiné dans la console nomme ses blocs par UUID, et sans cette reprise sa réécriture par Claude (lot 1 du CSM virtuel,
B4) changeait l'id de chaque bloc, donc faisait perdre le sien à chaque parcours en cours une fois publiée.

🔴 **Sans option, toute écriture publie** (`creerPublieParApi`, `remplacerPublieParApi`, `src/workflow/store.pg.ts`) :
`graph` et `published_at`, jamais `draft_graph`. `workflows.origine` (migration 0267) vaut `api` pour ces scénarios,
`console` pour les autres, que l'API ne remplace ni ne supprime (sauf leur brouillon, ci-dessous). Le nom est unique dans l'espace, comparé comme `/v1/sends` le
résout (casse et espaces aux bords ignorés), sous un verrou consultatif de l'espace.

🔴 **Le remplacement est gardé par l'empreinte de la RECETTE, pas du graphe** : la console réenregistre un scénario à la
simple ouverture (les positions bougent). L'empreinte (`empreinteRecette`) se calcule sur la recette relue
(`decompilerGraphe`) et se contrôle sous le verrou de la ligne ; un brouillon de la console qui décrit une autre
recette fait aussi refuser. Un graphe que la recette ne sait plus dire (bloc hors des quatre formes, branches qui se
rejoignent, bloc isolé) rend `scenario_not_describable`.

`get_scenario`, lui, ne le refuse plus (B10, livraison 7g-6) : par la même lecture que l'API (`lectureDe`, que partagent
`vueDe` et `lireScenarioEnLecture`), il rend en vue de lecture (`vueDuGraphe`, `src/workflow/vue-du-graphe.ts`) chaque
version que la recette ne dit pas, publiée (`graph`) ou brouillon (`draft_graph`) : l'entrée, et chaque bloc par une
liste blanche de son type, en clés anglaises, lue par les mêmes lectures que le moteur, avec son code `nod_` (seul un
code que `CODE_BLOC_RE` reconnaît : une ancienne Fonction JS garde son source dans `data.code`), ses sorties et le bloc
où elles mènent (pour un carrousel, la carte et le texte du bouton, jamais un lien ni un média) ; `not_describable`
porte la raison de la recette. Une version vue n'a ni recette ni empreinte : seule la console la réécrit.
`update_scenario` en brouillon rend la même lecture après son écriture (`enLecture`), sans quoi une version publiée que
la recette ne dit pas ferait refuser la réponse d'une écriture faite. Le GET de `/v1/scenarios` refuse toujours.
`get_scenario` rend aussi ce qui lance le scénario (`starts`) : ses départs (`departsDe`, celle du Builder), ce qui
l'utilise (`utilisationsDuScenario`), et ce que la suppression couperait sans être refusée (`PgWorkflowStore.attaches`,
dans l'espace : parcours en attente ou endormis, outils d'agent qui le visent, jeton d'essai, et les brouillons qui le
nomment : campagne en brouillon, étage d'une campagne en brouillon, brouillon de publicité). Un outil vise un scénario
par `outilViseLeScenario` (`src/agent/outil-vise-scenario.ts`), le prédicat que lit aussi `retirerAutonomieVisant`,
comparé sans la casse des deux côtés : `z.string().uuid()` accepte un identifiant en majuscules et la cible le garde.

🔴 **Le brouillon (lot 1 du CSM virtuel, B4) ne passe que par les outils MCP** : `brouillon: true` sur `create_scenario`
et `update_scenario` ; `/v1/scenarios` n'a pas l'option (reportée, `todo.md`). `creerBrouillonParApi` crée la ligne avec
le `graph` vide de la colonne et la recette dans `draft_graph` : rien ne peut la lancer, et le déclencheur des versions
(0315) n'en fait aucune. `remplacerBrouillonParApi` n'écrit que `draft_graph` et le nom, sur tout scénario du Builder,
console comprise, et efface le brouillon quand il redit le publié à la disposition près (la règle de `update`). Son
contrôle, sous le verrou de la ligne, compare l'empreinte au BROUILLON en cours, ou au publié sans brouillon : un
brouillon de la console enregistré entre la lecture et l'écriture fait refuser, et un état qu'une recette ne dit pas
rend `scenario_not_describable`. La vue (`vueDe`) rend `publie`, la recette et l'empreinte publiées (nulles sans
publication), et `brouillon` (sa recette et son empreinte), ou `brouillonNonDecrit` pour un brouillon de la console
qu'une recette ne dit pas. Rien n'est écrit au journal : la publication, elle, passe par la mise en ligne
(`propose_go_live`, action `publier`), qui l'y inscrit. 🔴 Le nom n'a pas de brouillon : en brouillon, celui d'un
scénario publié ne change pas (refusé sur `nom`), sinon il serait renommé en ligne sans clic et un envoi `/v1/sends` qui
le vise par son nom tomberait en 404 ; libre tant que rien n'est publié. 🔴 `/v1` garde son contrat (`versV1`,
`src/http/v1-scenarios.ts`, tenu par `tests/v1-scenarios.test.ts`) : sa vue n'a ni `publie` ni `brouillon`, et un
scénario qui n'existe qu'en brouillon y est refusé (`scenario_not_describable`) plutôt que rendu avec une recette nulle
que le contrat du SDK promet remplie. Remplacer en publiant un tel scénario est refusé de même, et un brouillon en
attente (console ou Claude) fait refuser la publication directe qui l'effacerait.

🔴 **La Question et l'Action dans la recette (lot 1 du CSM virtuel, B5)** : `question` compile vers le bloc que la
console pose, champ pour champ (`body`, `rows`, `buttonLabel`, `champReponse`, `rangerLigne`, `timeoutValue`,
`timeoutUnit`, sorties `row:<i>`, libre et `timeout`) ; `action` vers un bloc `action` (première opération à plat, les
suivantes dans `data.suite`, `web/lib/partage/actions-bloc.ts` : `add_tag`, `remove_tag`, `set_field` à valeur fixe,
`clear_field`). Les bornes sont celles du moteur (`QUESTION_LIMITES`, `QUESTION_MAX_ROWS`, l'échéance du bloc Attente,
30 jours) et chacune est annoncée au modèle et au contrat de `/v1`. Une échéance va avec sa suite `sans_reponse`, jamais
seule, et l'inverse ; avec un menu, la réponse écrite est `autre_reponse`, sans menu `suite`. La relecture ne rend
une Question que si la recette la redonne : une Question qui attend un fichier, une échéance non entière ou sans
sortie, une ligne sans suite, une opération de consentement ou à valeur « maintenant » ou « dernière saisie » restent à
la console, et une recette relue que `lireRecette` refuserait aussi (deux lignes au même titre réglées dans la
console) : `get_scenario` ne rend jamais ce que `update_scenario` refuse. `signatureDe` compte les lignes et l'échéance
d'une Question comme ses sorties. Les champs connus d'une recette sont ceux de l'espace PLUS les champs de base
(`SOCLE_FIELDS` : prénom, nom, e-mail), qui n'entrent dans `user_fields` qu'à leur première écriture. ⚠️ À
l'échéance, la fenêtre de 24 h est souvent close : une relance en message libre ou en Question n'atteint le contact
que dans les 24 h de son dernier message, au-delà seul un template l'atteint (le moteur passe sinon à l'équipe).

🔴 **La simulation d'un parcours (lot 1 du CSM virtuel, B6)** : `simulate_scenario` (lecture, `src/mcp/outils-scenarios.ts`)
joue le brouillon, sinon la version publiée, pour un contact fictif dont Claude écrit les réponses (`simulerParcours`,
`src/workflow/simulation.ts`). La fonction est PURE : elle ne reçoit aucune dépendance, donc elle ne peut ni envoyer,
ni appeler un connecteur, ni écrire, et un test refuse tout import hors du moteur. La marche est celle de la production
(`walk`, et `applyToWork` exporté pour elle) ; l'aiguillage d'une réponse (`advance`) et la reprise d'une échéance ou
d'une Attente (`reprendre`) sont recopiés dans `aiguiller`, et 🔴 **c'est la parité de
`tests/workflow-simulation.test.ts` qui les tient égaux** : elle joue le `WorkflowExecutor` réel sur les mêmes réponses
(choix de menu, bouton de template derrière un bouton de lien, réponse rapide, réponse écrite avec et sans sortie
libre, choix sans sortie à lui, échéance avec et sans sa sortie, bloc Attente, extraction JSON, Condition qui lit la
réponse rangée, fenêtre close ou rouverte par une réponse), sur une fiche que ses écritures tiennent à jour, et exige
les mêmes effets et la même fin. Un changement de l'aiguillage de l'exécuteur se reporte dans `aiguiller`, et une sorte
de réponse neuve entre dans la parité. Les réponses rapides sont celles que Meta montre (trois au plus, titres de 20
caractères, `sendInteractive`) ; un bloc qui n'a rien envoyé ne propose aucun choix ; une Attente ou une échéance fait
avancer l'horloge des Conditions de date et du champ « maintenant ». La fenêtre de 24 h est jouée : le contact vient
d'écrire, chaque réponse la rouvre, une Attente ou une échéance la fait courir, et une reprise hors fenêtre retient les
messages de session et finit à l'équipe, comme `reprendre`. Ce que la simulation ne joue pas est nommé dans sa sortie
ou dans la description de l'outil, jamais deviné : un appel API, une fonction JS ou le consentement (`non_joue` ; le
champ qu'un appel remplirait garde la valeur de départ du contact fictif, que `contact.champs` peut donner), un message
RCS (`non_simule`), un « Aller à » vers un autre scénario (arrêt au seuil), un formulaire rempli, une pièce reçue, un
clic sur un message plus ancien, les heures ouvrées de l'espace, le nom, le numéro et la langue du contact, et l'agent
de Meta en répondeur (un template sans bouton attend en simulation quand sa suite part aussitôt en production).
🔴 **Les entrées sont bornées comme une vraie fiche et la sortie a un budget** : une valeur de champ fictive tient en
1 000 caractères (`VALEUR_CHAMP_RECETTE_MAX`), un choix en 200, une réponse écrite en 4 096 ; 20 réponses, 60 reprises,
et `SORTIE_MAX` (100 000 caractères), au-delà duquel la simulation s'arrête et le dit. Sans eux, des blocs « Extraire
du JSON » qui recopient une longue valeur à chaque ligne figeraient la copie de l'API qui joue la simulation.

🔴 **Le lien de test, le déroulé d'un contact et les journaux d'erreurs (lot 1 du CSM virtuel, B6b)** :
`get_scenario_test_link` rend le jeton de la console (`ensureTestToken`, posé au premier appel puis rendu tel quel) et
son lien `wa.me` vers le numéro de Meta, lu comme la console (`numeroAffiche`, jamais celui de la seule application
WhatsApp Business, dont la filière ne lit pas les mots de test) ; il exige une personne, puisque le mot fait jouer le
brouillon sur le téléphone de qui l'envoie ; il reste une lecture (le premier appel pose le jeton, rendu tel quel
ensuite, et `AnnotationsMcp` range toute écriture avec les destructives). `get_contact_journey` lit `PgDeroule` (`src/workflow/deroule.pg.ts`) : les 5 derniers
parcours du contact dans le scénario et ses 100 derniers passages de bloc (`workflow_node_events`) dans la fenêtre de
ces parcours, jamais au-delà de 90 jours (un parcours qui attend n'expire pas), chaque requête filtrée par espace ; ses
blocs sont nommés par le brouillon et le publié, et les 10 dernières erreurs de livraison de son numéro suivent,
filtrées sur le numéro exact (le journal cherche par morceau). `list_delivery_errors` et `list_system_errors`
lisent le magasin des deux journaux de la console (`PgErreursLivraisonStore`), avec ses filtres, 100 lignes au plus.
⚠️ Le journal des passages n'a pas d'index par numéro : la requête suit `(tenant_id, workflow_id, at)` et relit tout
le scénario dans la fenêtre pour un contact qui a peu de passages (mesuré : 160 000 lignes lues pour une campagne de
50 000 contacts). Sans gel aux volumes d'aujourd'hui ; l'index `(tenant_id, wa_id, at)` est au `todo.md`.

🔴 **Les prérequis d'une mise en service (lot 1 du CSM virtuel, B7)**, quatre outils au nom d'une personne :
`get_account_status` rend la lecture de l'Accueil, que la console réserve aux admins (`lireEtatDuCompte`,
`src/http/account.ts`, la même pour la route `GET /account-status` et pour l'outil, appel à Meta et enregistrement
compris) ; `request_number_code` et `activate_number` appellent `demanderCodeNumero` et `activerNumero` sur les
dépendances mêmes de leurs routes (le quota de Meta, la lecture d'état avant d'agir, la trace `numero.active` au nom de
la personne, le refus lisible d'un numéro relié par 360dialog) et comptent dans la limite des opérations lourdes, qui
refuse avant tout appel à Meta ; `contact_support` envoie par le `sendSupport` de la console, aux bornes de son
formulaire, l'adresse de réponse lue en base, le contexte de l'espace (la lecture de `get_setup_state`) joint par le
serveur, cinq demandes par minute et par personne, et journalise un envoi en panne avant de le masquer. Les dépendances
des trois routes sortent en constantes nommées de `src/index.ts` (`depsEmbeddedSignup`, `depsAccount`, `depsSupport`) :
la console et le MCP reçoivent les mêmes objets, jamais une recopie (`tests/mcp-outils-prerequis.test.ts` lit le
câblage). L'étape `activer_numero` de `get_setup_state` propose ces outils.

🔴 **Les envois au oui (lot 1 du CSM virtuel, B8)** : un lancement, une programmation ou une reprise de campagne, une
suppression de contacts, l'envoi d'un modèle ou d'un scénario à UNE personne (`send_template_to_contact`,
`send_scenario_to_contact`), le choix de l'appel de connecteur prévenu à chaque désabonnement (`set_optout_push`,
B10 livraison 1c, action `poussee_optout` : des données de contact partent chez ce tiers ; le clic relit l'appel DANS
l'espace et le réglage montré, le même `setOptoutRequestId` que l'écran des paramètres), et l'effacement des messages
d'une conversation (`erase_conversation_messages`, B10 livraison 2b, action `effacement_messages`, fonction de l'Inbox :
le même `effacerMessages` que le bouton « Effacer le contenu » ; le nombre de messages montré et le plus récent, lus par
`etatDesMessages`, entrent dans l'empreinte, et le clic comme une reprise refusent si l'un ou l'autre a changé, sans rien
effacer, car le même nombre peut être fait d'autres messages ; une reprise qui n'en trouve plus aucun rend « déjà
effacés » sans rien refaire ; la page du oui lie la conversation), et les gestes payants de l'offre (B10 livraison 6a,
actions `quantite_offre`, `resiliation_pro`, `demarrer_pro` : un siège, un pack de contacts ou un numéro de la ligne de
crédit en plus ou en moins, résilier ou garder la formule Pro, la démarrer pendant l'essai ; les MÊMES fonctions que la
page Offre et l'onglet de la ligne de crédit, `offreDeLaConsole` et `changerPlaces` dans `src/index.ts`, 🔴 au nom de
l'administrateur qui clique, jamais de la personne qui a préparé ; la quantité de départ et son prix entrent dans
l'empreinte, et une reprise ne refacture rien, la fonction rendant la quantité déjà atteinte), et les révocations du
compte (B10 livraison 6b, actions `revocation_cle` et `revocation_application` : une clé d'API ou une application
autorisée, par les MÊMES dépôts que la page des clés, `revoke` et `revoquer`, et le même journal ; ce qui est montré
entre dans l'empreinte, le nom de la clé, l'application qui l'a créée, si elle a déjà servi et si c'est la clé de l'agent
de Meta, ou le client, s'il est encore connecté, si c'est la connexion de Claude, et les clés (par leur nom) et les
adresses de webhook (par leur hôte, jamais l'adresse entière) qu'il a créées et qui seront coupées avec lui, jamais la
personne qui a autorisé ; 🔴 rien de ce qui bouge tout seul n'y entre : la date du dernier appel d'une clé, réécrite à
chaque appel, rendrait caduc le clic sur toute clé qui sert ; un nom d'application déclaré se dit « non vérifié », par
le même `provenanceClient` que la console, `web/lib/partage/provenance-client.ts` ; une reprise qui ne trouve plus rien
à couper rend « déjà révoquée » sans rien journaliser), et les gestes de l'équipe qui donnent accès à l'espace ou ne se
défont pas (B10 livraison 6c, actions `invitation_membre`, `promotion_admin`, `reactivation_membre`, `retrait_membre` : les
MÊMES fonctions que Compte & équipe, `inviterMembre`, `changerRoleMembre`, `changerEtatMembre`, `retirerMembre`, au nom
de l'administrateur qui clique, que l'e-mail d'invitation nomme ; l'invitation est relue comme la route la lit
(`lireInvitation`), refusée pour une adresse déjà là et, dès la préparation, faute de place (`roleDInvitation`, la règle de
`createPending`) ; le rôle montré est le rôle EFFECTIF (`roleEffectif` : en formule Pro, tout membre est administrateur,
et nommer administrateur y est refusé comme dans la console) ; la personne visée se montre par son adresse d'abord, son
nom ensuite, sans ce qui pourrait le déguiser ; « pas sur soi-même » se compare sans la casse, comme Postgres compare les
uuid ; une reprise qui trouve le geste fait le dit, sans second e-mail, et une reprise qui ne trouve plus la personne
visée (effacée) ne s'exécute pas ; 🔴 l'adresse et le nom de la personne
visée ne se gardent que sous `destinataire`, que la fermeture et le balayage effacent, comme ceux d'un envoi à une
personne, `PORTE_UN_CONTACT`), et les gestes du numéro (B10 livraison 6d, actions `delier_numero`, `relier_numero`,
`deconnexion_numero` : les MÊMES fonctions que l'Accueil, `delierLeNumero`, `relierLeNumero`, `deconnecterLeNumero`
extraites de `src/http/embedded-signup.ts`, appelées sur `depsEmbeddedSignup`, la déconnexion sous le MÊME verrou
partagé ; le relevé lit le numéro tel que la console le lit, son état délié compris, et le bilan de la confirmation de
l'Accueil ; 🔴 ce qui bouge à chaque contact qui écrit n'entre pas dans l'empreinte, ni le nombre de conversations ni la
liste de l'agent de Meta (seul compte qu'il y ait des conversations), et ce qui bouge rarement y entre, dans le sens sûr
(les campagnes à arrêter, l'état de l'autorisation chez Meta) ; 🔴 l'exécution relit le numéro MONTRÉ, par son
identifiant et sa date de rattachement (`rattacheLe`, une reconnexion recrée la ligne), sous le verrou pour la
déconnexion : une reprise après une coupure ne touche jamais un autre numéro rattaché depuis ; le numéro affiché
s'efface de la mise en ligne à sa fermeture ; une reprise qui trouve le geste fait le dit), et les webhooks entrants (B10
livraison 7a, actions `configuration_webhook`, `suppression_webhook`, `retrait_secret_webhook` : les MÊMES fonctions que
l'écran Webhooks, `modifierWebhook`, `supprimerWebhook`, `retirerSecretWebhook`, extraites de `src/http/webhooks-admin.ts`
avec `creerWebhook`, `poserSecretWebhook` et `oublierContenuWebhook` que les outils appellent directement ; 🔴 un
changement ne passe au oui que si le webhook ENVOIE après lui, actif avec un scénario ou une campagne qui s'en nourrit,
son nom mis à part (`changementAuOui`, `src/webhook-entrant/configuration.ts`) ; une création ne lit jamais de scénario ;
ce qui bouge à chaque appel (le dernier contenu, sa date, le compte des fiches créées) n'entre pas dans l'empreinte ;
🔴 l'exécution REJOUE le relevé et n'écrit rien si ce que la page a montré n'est plus vrai, puis écrit le réglage MONTRÉ,
jamais le corps partiel refusionné sur un état relu (`reglageAEcrire`, comme l'outil direct : deux appels directs en
parallèle composaient sinon un webhook qui envoie sans le clic) ; une reprise qui trouve le geste fait le dit ; la
fonction `console`, comme l'écran, fermé en Free ; les outils ne rendent l'adresse d'un webhook qu'à sa création), et
l'e-mail (B10 livraison 7b, actions `suppression_boite_email`, `modification_modele_email`, `suppression_modele_email` : les
MÊMES fonctions que les écrans E-mail SMTP et Modèles, extraites de `src/http/email.ts` ; un modèle ne passe au oui que si
un scénario l'envoie, `scenariosQuiEnvoient`, `src/email/usages.pg.ts`, par son graphe en ligne, programmé ou brouillon ;
la page montre le passage changé du sujet et du corps, avant et après, en entier dans le texte qui l'entoure, dont les
bords ne coupent jamais un caractère (la page s'enregistre en JSON), et ne se prépare pas au-delà de 3 000 caractères
changés d'un seul tenant ; le relevé rejoué à l'exécution, puis le contenu MONTRÉ écrit entier ; une boîte se connecte
dans la console, son mot de passe ne passant jamais par Claude ; la fonction `email`), et les formulaires WhatsApp
(B10 livraison 7c, actions `publication_formulaire`, `retrait_formulaire` : les MÊMES fonctions que l'écran Formulaires,
extraites de `src/http/flows.ts` ; la page de la publication montre chaque écran dans la lecture de Claude
(`ecransLisibles`, `src/flow/lecture.ts` : la cible de chaque réponse, une condition par son libellé, une image par sa
seule présence), et la garde porte l'empreinte du contenu entier, images comprises ; au clic, le brouillon de Meta est
réécrit depuis la ligne d'ici, dont l'empreinte est celle de la page, puis publié (un brouillon retouché ailleurs ne part
jamais sans avoir été vu) ; un brouillon, qui ne part vers
personne, s'écrit directement ; les scénarios qui envoient un formulaire se lisent par la requête commune des blocs,
`src/workflow/scenarios-du-bloc.pg.ts`, la même que pour l'e-mail ; la fonction `scenarios`), et les automations (B10
livraison 7d, action `configuration_automation` : les MÊMES fonctions que l'écran Automation, extraites de
`src/http/automations.ts` ; l'allumage, et tout changement d'une automation qui reste allumée, son nom mis à part,
passent au oui (`changementAuOui`, `src/automation/reglage.ts`) ; la page dit en mots le déclencheur, le scénario lancé,
l'anti-rebond et le plafond horaire que le moteur appliquera, et l'attestation marketing ; au clic, le relevé rejoué,
puis le réglage MONTRÉ écrit entier ; la case d'accord ne passe jamais par Claude ; la fonction `console`), et la
suppression d'une bulle (B10 livraison 7e-2, action `suppression_widget` : la MÊME suppression que l'écran Widgets ;
la garde porte le nom, le code et l'allumage de la bulle ; déjà supprimée, l'exécution le dit sans rien refaire ;
ouverte à toutes les offres), et le consentement posé en masse (B10 livraison 7g-4, action `consentement_contacts`,
préparée par `set_contacts_consent`, qui montre d'abord le compte et un échantillon de la cible au numéro masqué : la MÊME
écriture que l'action en masse de la liste des contacts, `basculerConsentementEnMasse`, extraite de la route
`POST .../contacts/bulk`, autorité `action_en_masse`, qui ne lève jamais un STOP ; la garde porte les identifiants des
fiches VIVANTES de l'espace figés à la préparation, 1 000 au plus (au-delà, refusé sans découpage), ce que l'écriture fera
de chacune, compté par `issueDeLaTransition`, l'empreinte de leur consentement, qui rend le clic caduc dès qu'une fiche a
changé, même à nombres égaux, celle de l'état que l'écriture leur laissera, sur laquelle une reprise dit « déjà fait »
sans réécrire, et pour un retrait l'appel prévenu de chaque désabonnement, par son identifiant et son libellé ;
l'exécution relit les fiches et l'appel, et n'écrit rien sur un état qui n'est plus celui du clic ; la trace
`contact.optin` ou `contact.optout` au nom de l'admin qui clique, avec `via: 'mise_en_ligne'` et l'identifiant du oui ;
la fonction `console`), partent sur
le clic d'un admin, par le oui de mise en ligne (`mises_en_ligne`) :
`src/mise-en-ligne/envois.ts` porte leur relevé (ce qui est gardé, montré, et relu au clic), leur bouton, leur
récapitulatif et leur exécution, rejouable sans double effet ; ils n'ont aucune branche par défaut
(un type sans sa ligne ne compile pas, `never`, et un type inconnu est refusé par la phrase `ACTION_INCONNUE`, jamais pris
pour une suppression). Un envoi est SEUL dans sa mise en ligne. La publication d'un scénario NOMME ce qui part hors de WhatsApp (B10, livraison 7g-8,
`ceQuiPart`, `src/mise-en-ligne/ce-qui-part.ts` : chaque appel, son libellé, sa méthode, l'hôte de son système et les
données de la fiche qu'il emporte ; chaque e-mail, sa boîte, son modèle, ses destinataires ; ce que le scénario écrit
lui-même dans un champ qu'ils lisent ; un appel, une boîte ou un modèle supprimés), et ce qu'elle nomme entre dans
l'empreinte relue au clic : un appel, une boîte ou un modèle changés entre la page et le clic rendent le clic `modifiee`. `reprendre`, que
`launch_campaign` et `delete_contacts` appellent, reprend une exécution acceptée et coupée, et n'accepte JAMAIS : seule
la route de la console accepte. Le câblage passe au oui les MÊMES objets que la console (`depsCampagnes`,
`depsSuppression`, `depsEnvois`, `src/index.ts`). Les réponses dans une conversation ouverte (`reply_in_open_window`,
`send_message`) partent directement, hors du oui (décision de Julien du 2026-11-26). Un envoi à une personne :
- la préparation juge la cible par les pièces du cycle de `POST /v1/sends`, sans rien écrire (`jugerCible`,
  `src/api/envoi-public.ts` : le modèle approuvé chez Meta et ses variables, le scénario qui peut partir, la catégorie
  de Meta, qui entre dans l'empreinte), et refuse une fiche qui a dit STOP ou bloquée ; le numéro est ramené au format
  de la fiche (`e164DepuisSaisie`) ; un scénario se garde par son identifiant et son code `scn_`, que l'envoi vise (renommé
  avant le clic, son nom change l'empreinte et le clic est refusé). Préparé deux fois, le même envoi rend le même bouton
  (`trouverProposee` : même personne, même empreinte, pas encore cliqué) ;
- le clic envoie par ce cycle, sans compteur (un envoi de la console : hors du quota du jour de l'API, qui se compte par
  clé ; le plafond coûteux s'est compté à la préparation), sous la clé d'idempotence `oui:<id>:<rang>` : une reprise
  retrouve le rapport de l'envoi fait, et une clé encore « en cours » est une panne (le oui reste à reprendre), pas un
  refus. 🔴 La clé vit 24 heures : au-delà de `DELAI_DE_REPRISE_INDIVIDUELLE_MS` (23 heures) après le clic, une
  reprise est refusée (`trop_tard`), elle pourrait envoyer une seconde fois ;
- 🔴 le numéro, les valeurs et le numéro masqué montré ne vivent dans le oui que le temps du clic : `terminer` les
  efface (avec le récapitulatif et l'empreinte) dans la requête qui ferme le oui, et le balayage horaire du worker
  (`expurgerEchues`, tâche `mises-en-ligne-expurgees`) quand le bouton a expiré ou que le clic est trop ancien pour
  reprendre. Une campagne et une suppression ne gardent aucune donnée de contact : des identifiants, et pour une
  campagne l'état que sa page montre (le nom et l'adresse de la personne d'une répartition, et depuis la livraison 9c de
  B10 le graphe publié de son scénario et ce qu'il fait partir hors de WhatsApp).
- 🔴 une action que la version en service ne connaît pas (écrite par une image plus récente, relue après un retour
  arrière) échoue fermée (`action_inconnue`) : prise pour une publication, elle publierait un brouillon sans contrôle
  (le retour arrière vers une image d'avant ce lot : `DEPLOY.md`).

🔴 **Le fichier d'un message se lit à chaque envoi** et se vérifie une fois à l'écriture par le MÊME chemin que l'envoi
(`lireFichierDuBloc`, `src/meta/template-media.ts` : fiche de la médiathèque de l'espace, sinon téléchargement gardé),
sans être stocké. **Ce qui utilise un scénario** (`utilisationsDuScenario` : automation, campagne qui peut encore
partir, publicité, widget, lien de chaîne, répondeur, « Aller à » d'un autre scénario) bloque sa suppression, par
l'API comme par la console.

La suppression de la console est une fonction partagée (`refusDeSuppression`, `supprimerScenarioDeLaConsole`,
`src/http/workflows.ts`) : sa route et le oui de `delete_scenario` y passent (B10, livraison 7g-6). Un scénario fait
dans la console, ou une copie de `duplicate_scenario` (origine `console`), se supprime depuis Claude au clic d'un admin
(`suppression_scenario`) : la garde porte ce que la page montre (contacts en cours, outils d'agent qui le visent, lien
d'essai, brouillons qui le nomment, publication), et tout ajout entre la page et le clic le rend caduc ; un contact
sorti depuis, non (la demande porte le compte montré, `enCoursMontre`, et le relevé tient la page pour juste tant que le
compte réel ne le dépasse pas). L'exécution rejoue le relevé, et ce que la console refuse est refusé avec sa phrase. Les
brouillons perdent leur scénario (`on delete set null`), comme depuis la console, qui ne les retient pas : la page les
nomme en information. `supprimerScenario` (l'API, et `delete_scenario` pour un scénario de `create_scenario` ou de
l'API) refuse toujours un scénario de la console.

### 4.4 Un agent IA répond

```
bloc agent atteint -> executor ouvre une session -> job `agent-turn`
   run-turn : garde de solde (à l'ENTRÉE du tour, jamais à l'écriture)
     brain.gateway.penserTrace :   <- LA boucle, partagée par la production ET le bac à sable
       annonce d'IA due à CE tour ? décidée par le code, sur le régime de l'ESPACE (0126, remontée à
       l'espace par 0140 : l'obligation pèse sur la marque déployante, pas sur chaque robot)
       prompt : la phrase annoncée EN TÊTE au tour où elle part, pour que le modèle ne l'écrive pas
       appel du modèle (Vercel AI Gateway, seul chemin livré aujourd'hui)
       si appel d'outil : executor d'outil (validation, injection, budget de temps, journal, troncature)
         résultat encadré par `blocResultatOutil`, jamais concaténé au prompt
       jusqu'à une SORTIE nommée, un plafond, ou une erreur
       texte qui part : `pourLeContact` (Markdown ramené à WhatsApp, puis la phrase d'annonce DEVANT)
   -> le parcours repart par le handle `sortie:<code>`, et la frise note la règle (`sortie_agent`)
```

🔴 **LA PHRASE D'ANNONCE D'IA EST ÉCRITE PAR LE CODE, JAMAIS PAR LE MODÈLE** (AI Act, article 50 ; 2026-10-05).
`penserTrace` n'a qu'une sortie pour le texte, quel que soit le chemin de la boucle (réponse simple, réponse après un
outil, texte ou `message` d'une sortie, phrase d'une escalade) : `pourLeContact`, qui pose la phrase devant, suivie
d'une ligne vide, quand elle est due, sauf si le texte COMMENCE déjà par elle, en mots entiers (`commencePar` :
sans casse, apostrophe, espace insécable ni ponctuation finale ; une sous-chaîne quelconque ne suffit pas, « IA » est
dans « spécialiste »). La demander au modèle ne tenait pas : mesuré sur un agent en production, il ne l'écrivait que
dans la réponse sans appel d'outil, une sur cinq. « Une fois par session » se décide sur la même preuve : `dejaAnnonce`
ne compte qu'un message de l'agent qui commence par la phrase, jamais un autre sortant (un bloc de `mba_envoyer_bloc`,
une réponse d'opérateur), sans quoi un bloc envoyé en premier la taisait pour toute la session. Un tour qui n'envoie
rien ne la porte pas, elle part avec le premier texte. Le même passage ramène le Markdown du modèle à WhatsApp
(`markdownVersWhatsApp` : `**gras**` devient `*gras*`, `***fort***` `*_fort_*`, les marques de titre tombent, un lien
`[texte](https://...)` devient « texte : adresse ») ; la phrase du client, elle, n'est pas convertie, et les messages
de l'Inbox ne passent jamais par là. Et il borne le tout à `TEXTE_WHATSAPP_MAX` (4 096) : c'est la réponse du modèle
qui est coupée, jamais la phrase, entre deux caractères entiers. Trop long, Meta refusait l'envoi, et comme
`envoyerTexteAgent` lève, le job était rejoué jusqu'au balayage sans que le contact reçoive rien. Un message d'essai
suit la même borne (`MAX_CARACTERES_MESSAGE_ESSAI`), pour qu'une réponse se renvoie dans l'essai suivant.

🔴 **CE QUE LIT CHAQUE TOUR : LES TRENTE DERNIERS MESSAGES DU CONTACT, SUR TRENTE JOURS**, pour tous les agents,
quelle que soit la conversation (`MEMOIRE_JOURS`, `src/agent/run-turn.ts` ; `MESSAGES_DE_CONTEXTE`, `src/worker.ts` ;
`PgInboxStore.messagesDepuis`, qui garde les plus récents et les rend dans l'ordre). La borne n'est pas l'ouverture
de la session : le message qui déclenche un parcours est enregistré AVANT qu'elle s'ouvre, et le premier tour doit
le lire. Chaque entrée porte son instant (`at`) : l'annonce d'IA « une fois par session » ne compte que les sorties
datées de l'ouverture de la session ou après (`dejaAnnonce`, `src/agent/brain.gateway.ts` ; le tour passe
`sessionOuverteLe`), sinon un modèle de campagne de la veille la ferait taire.

🔴 **UN MODÈLE ENVOYÉ N'ENTRE JAMAIS DANS CETTE MÉMOIRE PAR SON LIBELLÉ** (B10, livraison 9f, essai réel R2 du
2026-12-03 : la première réponse d'un agent après un modèle de scénario recopiait « Template
« essai_9a_format_complet » »). Le fil ne garde d'un modèle qu'un libellé d'aperçu : « Template « nom » » pour un
scénario (`logTemplateSent`), « Template « nom » (valeurs) » pour le moteur des campagnes (une campagne, un envoi à une
personne par Claude ou `POST /v1/sends`, Shopify, HubSpot : `lancerEnvoiPublic` crée une ligne de campagne),
« [template] nom » pour un opérateur de l'Inbox (`envoyerModeleDansLeFil`). Le texte rendu n'est gardé nulle part : le
texte du modèle vit chez Meta (`TemplateSummary.body`, jamais copié en base), ses valeurs ne sont gardées que par le
moteur des campagnes (dans son libellé, celles qui sont parties, et dans `campaign_recipients.resolved_params`, celles
de la construction) ; celles d'un scénario, résolues à l'envoi, et celles d'un opérateur, nulle part. La mémoire se
construit donc par `entreeDeMemoire` (`src/agent/memoire.ts`), que le câblage du tour appelle sur `messagesDepuis` (qui
rend aussi `type` et `template_name`) : un message sortant de type `template` devient une note (« [Note, pas un
message : … N’écris jamais cette note au contact.] »), avec les valeurs du seul libellé du moteur des campagnes, situées
par le nom de la colonne, jamais découpées, écrites en DONNÉE (bornées à 300 caractères entiers, leurs crochets changés
en parenthèses, en chaîne JSON, `valeursEnDonnee` : une valeur saisie ailleurs, le prénom d'un client Shopify, ne
referme jamais la note pour en ouvrir une autre), et sans le nom du modèle (un nom interne que l'agent répéterait au
contact) ; tout autre message garde l'entrée d'avant, au caractère près (`tests/agent-memoire.test.ts`, un différentiel
sur des conversations engendrées, jusqu'à ce que le vrai cerveau envoie au modèle). 🔴 Et la note ne part jamais au
contact : une réponse du modèle qui la recopie, en tête ou plus loin, la perd à la sortie unique du texte du cerveau
(`sansNoteRecopiee`, `penserTrace`, la sœur de `ressembleAUnBlocOutil`), le reste part, rien s'il ne reste rien, et
`alerter` le signale ; un tour de démarrage dont le bloc agent suit le modèle sans attente lit un historique qui finit
par elle. ⚠️ La garde reconnaît la note telle qu'elle est écrite, en français, à la casse et aux blancs près (le crochet
ouvrant n'est facultatif qu'en tête de la réponse : « une note, pas un message vocal » reste une phrase) ; une
paraphrase ou une traduction lui échappe. ⚠️ Le corps du fil ne change pas : l'écran, l'analyse (`texteDuMessage`,
`src/analysis/engine.ts`, qui décrit le libellé à sa façon) et l'export le lisent. ⚠️ Le libellé du moteur des campagnes
(`src/campaign/engine.ts`) est le seul endroit où la mémoire trouve des valeurs : un format changé là ne fait rien
lever, les valeurs disparaissent de la note, et `tests/agent-memoire.test.ts` le voit (il fait écrire le libellé par le
vrai moteur).

🔴 **CE QUI VARIE DANS LE TEMPS SE DIT DANS LES DEUX SENS, À CHAQUE TOUR**, parce que cette mémoire rend au modèle
ses propres phrases d'hier. La disponibilité de l'équipe (`promptSysteme`, `src/agent/prompt.ts`) est écrite
joignable OU fermée selon le mode de l'AGENT (`agents.transfert_mode`, 0330, réglé sur son outil « Passer la main »),
sinon celui de l'espace (`agent_transfert_mode`), sinon `always` (`lireContexteAgentComplet`) ; `set_transfer_mode`
sans `agent_id` règle l'espace ET efface le choix de chaque agent, d'une seule instruction. Elle est suivie d'une phrase
qui déclare périmé tout message plus ancien annonçant une autre disponibilité de l'équipe ou une autre date de
reprise. Une consigne muette laisse le modèle répéter la date de reprise périmée que sa mémoire lui rend.
⚠️ L'heure courante n'y entre pas : elle changerait la consigne à chaque minute, dont le début est servi par le
cache (`agent-cache:`). Équipe joignable, l'agent DOIT annoncer, avant d'appeler l'outil, qu'un conseiller reprend la
conversation ici même ; dans un scénario, la branche `humain` parle à sa place et cette phrase est jetée
(`src/agent/brain.gateway.ts`). Le mode et les heures d'ouverture se règlent aussi depuis Claude (`set_transfer_mode`,
`set_business_hours`, toutes offres, une personne requise), les heures par les validateurs de la route de la console
(`reglerHeuresOuverture`, `src/agent/reglages.ts`).

🔴 **QUI RÉPOND AU CLIENT** (`src/repondeur/`, RC6, plan `docs/superpowers/plans/2026-10-06-rc6-qui-repond.md` ; le
lot 5 en posait la moitié agent IA, spec `docs/superpowers/specs/2026-10-04-repondeur-par-defaut-design.md`) : un seul
réglage de l'espace, le MODE (`tenant_settings.repondeur_mode`, 0217, `MODES_REPONDEUR` dans `src/repondeur/mode.ts`),
décide qui répond à un nouveau contact ou à un message que ni un scénario, ni un mot-clé, ni un humain ne tient :
`mba` (l'agent de Meta), `agent` (un agent IA, `repondeur_agent_id`), `scenario` (un scénario publié,
`repondeur_workflow_id`, au plus une fois par `repondeur_delai_scenario_s` pour un même contact), `equipe`
(personne : la conversation entre dans « À traiter ») ou `application` (l'application du client, par une adresse de
webhooks sortants, `repondeur_adresse_id`, 0224). Les invariants :
- 🔴 **ALLUMÉ N'EST PLUS RÉPONDEUR.** `mba_enabled` dit l'agent de Meta DISPONIBLE ; il n'est le répondeur qu'en mode
  `mba` (`leMbaRepond`). Hors de ce mode il est en VEILLE : ni la remise « personne ne suit », ni « Rendre la main »,
  ni la fin de parcours (`mbaActifPour` de l'exécuteur, câblé sur `leMbaRepond`), ni le balayage
  (`modesParTenant`) ne lui confient un contact. Seul le bloc « Envoyer au MBA » le fait. En veille, Meta ne le fait
  jamais répondre de lui-même : son agent est en `ALLOWLISTED_ONLY` et ne parle qu'aux contacts de `mba_liste`, ce qui
  rend la veille sûre. 🔴 Répondeur (mode `mba`), il est en `EVERYONE` (`audienceVoulue`, `src/mba/audience.ts`,
  décision de Julien du 2026-11-20) : un inconnu qui écrit au numéro lui arrive directement chez Meta.
  La contrainte « une seule voix » de 0209 est supprimée (0217).
- **Le mode qui s'applique** (`modeEffectif`) : un mode dont la cible a disparu (agent supprimé ou désactivé,
  scénario supprimé, agent de Meta éteint, adresse supprimée) se lit `equipe`, et la carte de l'Accueil le dit. 🔴 Les CHECK de 0217 sont
  À SENS UNIQUE (une cible n'existe que dans son mode, jamais l'inverse) : refuser un mode `agent` sans agent ferait
  échouer la suppression d'un agent (leçon de 0144). Désactiver l'agent répondeur remet sa cible à nul et garde le
  mode (`oublierRepondeurSi`), d'où l'avertissement.
- **Le seul écrivain du réglage** : `choisirRepondeur` (`src/repondeur/reglage.ts`), partagé par
  `PUT /tenants/:tenantId/repondeur` (et l'ANCIENNE `PUT .../agents/repondeur`, `{ agentId }`, gardée pour la console
  d'avant RC6), admins seulement, et l'outil MCP `set_default_responder` (qui exige une personne et accepte encore
  l'ancienne forme `{ agent_id }` : un agent = `agent`, `null` = `mba` si l'agent de Meta est allumé, sinon `equipe`).
  `agent` exige un agent actif et le modèle sur l'instance ; `scenario` un scénario publié de l'espace (le magasin
  cache le scénario système) et un délai de 1 h à 30 jours ; `mba` un agent de Meta configurable (un numéro, et Meta
  l'a ouvert) et l'ALLUME s'il est éteint, par le chemin de l'Accueil (`activationPour`, `src/http/mba.ts`). Le
  réglage s'écrit AVANT tout effet ; puis, si l'espace QUITTE le mode `mba`, les contacts de l'agent de Meta sont
  retirés de sa liste (`ListeDeLAgent.toutRetirer`, par paquets, un refus compté sans arrêter les autres) et ses fils
  rendus aux robots (`ControleDuFil.reprendreLesFilsDeMeta`, un `prise_mba` chacun, au mieux : un échec ne défait pas
  le geste). Dans l'ordre inverse, une remise passée entre les deux lirait encore `mba` et remettrait le contact sur
  la liste. Le geste laisse sa ligne `repondeur` dans l'historique des réglages. `GET /tenants/:tenantId/repondeur`
  rend ce que la carte lit en un appel (mode écrit et effectif, cibles, agent de Meta allumé et configurable, agents
  actifs, scénarios publiés). `GET /agents` et `list_agents` disent quel agent IA répond.
- **L'interrupteur de l'agent de Meta suit deux règles, dans la même instruction que le drapeau**
  (`PgTenantSettingsStore.setMbaEnabled`) : allumer quand personne ne répond (mode `equipe`, ou une cible disparue)
  passe le mode à `mba`, la continuité d'avant RC6 ; éteindre en mode `mba` le passe à `equipe` (la console le fait
  confirmer). Allumer en mode `agent` ou `scenario` laisse le mode : l'agent de Meta est en veille.
- **Le mode Scénario** (`src/repondeur/scenario.ts`) : la remise RÉCLAME le départ avant de reprendre le fil à
  l'équipe, par UNE instruction gardée sur `contacts.repondeur_scenario_le` (`PgContactStore.reclamerDepartRepondeur`) :
  deux entrants simultanés, un seul départ, l'autre à l'équipe. Une colonne plutôt qu'une lecture de `workflow_runs`,
  que la rétention purge et qu'aucun index ne sert par contact. Dans le délai, la conversation va à l'équipe, avec la
  marque d'escalade ; un lancement refusé consomme quand même le délai. Type de lancement `repondeur_scenario` : jamais
  à un opérateur, étiquettes publiées, graphe publié, fenêtre prouvée par l'entrant.
- **Le mode Application** (lot 12, livraison B, `src/evenements/besoin-reponse.ts`) : la remise reprend le fil à
  l'équipe (et à l'agent de Meta, dont la reprise au changement de mode n'est faite qu'au mieux) puis demande la
  réponse à l'application par `conversation.needs_reply`, une ligne d'`envois_evenements` vers l'adresse DÉSIGNÉE (sans
  abonnement), enfilée en priorité 2 sur `evenements-envoi`, réessais compris (`prioriteDuType`). Son identifiant dérive
  de l'identifiant du message, et la ligne s'écrit par `creerNeuf` (`on conflict do nothing`) : une redélivrance, ou le
  lead d'une publicité qui passe par deux chemins de remise, n'enfile pas deux fois. Le corps porte le message tel
  qu'enregistré (type, texte, transcription), relu par son identifiant : la fin de parcours ne passe aucun texte. Le fil reste `app_workflow`, hors
  d'« À traiter ». **Aucun repli** (décision de Julien du 2026-10-08) : une application muette laisse le message sans
  réponse, ses réessais se lisent au journal. Seule une adresse qui NE PEUT PAS recevoir (en pause, ou au-delà de
  l'offre par le même rang que l'envoi) passe le message à l'équipe, comme le mode Équipe ; une panne de la demande
  aussi (l'erreur remonte jusqu'à l'appelant de la remise, qui la journalise : aucun rejeu, le message est à l'équipe). `choisirRepondeur` refuse une adresse
  inconnue (404), en pause ou gelée par l'offre (422). La réponse arrive par `POST /v1/messages/whatsapp` : sur un fil
  que l'application tient (`ControleDuFil.tenuParLApplication` : mode Application, fil `app_workflow`, et AUCUN
  parcours qui attend la réponse du contact, celui-là la réponse le coupe), elle ne prend PAS le fil (`filTenuParLApplication`
  dans `repondreDansLaFenetre`), sinon la conversation passerait à l'équipe au premier envoi ; et en mode Application
  la route compte l'opération `messages.reponse_application`, hors des quotas quotidiens, sous le plafond par
  minute.
- **Le mode Équipe** : la remise passe le fil à l'équipe (`app_human`, pot commun) avec une demande ET la marque
  d'escalade, que la première réponse d'un humain efface : sans elle, le balayage rendrait aux robots, au bout du délai
  de reprise, une conversation à laquelle personne n'a répondu, et elle sortirait d'« À traiter ». Un fil que l'équipe
  tient lui reste, délai écoulé ou non. Rien pour une redélivrance, une réaction seule, un contact muet.
- **Le bloc « Envoyer au MBA »** (type `vers_mba`, terminal, sans sortie ; 🔴 un type NEUF, `mba_handoff` reste un
  passe-plat) : dans tous les modes, `ControleDuFil.envoyerAuMba` confie le contact (liste, `release`, fil `mba`) et
  prévient l'agent avec le message du contact resté SANS réponse (`saisieSansReponse` : le dernier message de la
  conversation s'il vient du client, sinon rien) pour qu'il y réponde tout de suite. Si le scénario a parlé après lui
  (« posez-nous votre question »), rien n'est transmis, aucun événement ne part, et l'agent répond à la question
  suivante, qui lui arrive directement : un message du client que NOUS avons reçu, relayé à l'agent, échoue chez Meta ;
  le parcours se termine SANS second rendu, et remplace un parcours en cours. Agent de Meta éteint : la frise le dit
  (`mba_indisponible`, 0217), le fil passe à l'équipe avec une demande, et une ligne entre au journal des échecs de
  scénario. ⚠️ Si le scénario vient d'envoyer un message, le `release` peut être annulé par Meta (l'envoi prend le
  fil) ; c'est la liste qui décide si l'agent parle.
- **Un scénario système caché par espace pour ancre** (§ 5), et un graphe construit à CHAQUE démarrage depuis la
  fiche de l'agent (`grapheDuRepondeur`, `src/repondeur/graphe.ts`), figé dans le parcours (type de lancement
  `repondeur`, `fourni_fige`). Ses règles d'arrêt, `humain` et `timeout` mènent à une fin silencieuse ; `echec`,
  `plafond` et `sans_source` n'ont pas d'arête, donc la conversation passe à l'équipe (`boutonSansSuite`). 🔴 Une sortie
  `humain` NON câblée ne passe pas par là : le moteur arrête le parcours et ne bascule rien (`advance`), parce que
  l'escalade de l'agent (`src/agent/escalade.ts`) passe le fil juste après, gardée `only: ['app_workflow']` ; basculer
  avant elle, ou rendre la main à l'agent de Meta, lui ferait rendre `false`. Non câblée vaut donc une fin muette, et
  `timeout` non câblé aussi (la reprise finit comme sur une fin vide). 🔴 Et le tour GARDE cette phrase dans le
  répondeur (`ContexteTourAgent.repondeur`, lu par `estRepondeur`) : ailleurs, équipe joignable, il la jette parce que
  la branche `humain` du scénario parle à sa place ; ici, rien ne parle après lui. 🔴 Même chose pour tout parcours
  dont la sortie `humain` du bloc finit MUETTE (rien, ou des blocs Action puis rien, `brancheHumainMuette`,
  `src/workflow/branche-humain.ts`), lue sur le graphe que le parcours joue : c'est le montage d'une recette de l'API,
  dont le contact ne recevait rien quand l'agent passait la main (essai réel du 2026-11-02). Tout autre bloc après la
  sortie est tenu pour parlant, et la phrase reste jetée (une seule voix). ⚠️ « Passer à un humain » derrière `humain`
  laisse encore le contact sans la phrase : il bascule le fil pendant la sortie, avant l'escalade (`todo.md`).
- **Le démarreur** (`creerDemarreurRepondeur`, `src/repondeur/demarrer.ts`) lit l'agent (actif) et le solde AVANT de
  démarrer : à sec, rien ne démarre (ni parcours, ni session), la conversation passe à l'équipe et l'alerte part. Le
  parcours naît en ayant reçu le message déclencheur (`last_message_id`, le dernier du contact qui n'est pas une
  réaction) : redélivré, il n'enfile pas un second tour.
- 🔴 **UNE RÉACTION NE FAIT PAS PARLER UN AGENT IA**, comme l'agent de Meta se tait sur un pouce levé. Elle ne démarre
  pas le répondeur (la remise « personne ne suit », `reactionsSeules`), et en pleine conversation elle n'enfile pas
  de tour : la porte Meta
  passe le TYPE du message à l'avance (`WorkflowAdvanceDeps.advance`, `entrant.reaction`, câblé dans `src/worker.ts`),
  et la branche agent de `WorkflowExecutor.advance` sort sans réveiller l'agent ni RIEN écrire : `setStateSiEncoreSur`
  réécrit `resume_at` sans coalesce, et l'échéance d'inactivité posée par le dernier tour (la sortie `timeout`) serait
  effacée sans qu'aucun tour ne la repose. Une réaction redélivrée rentre et ressort de même (sa mesure compte double).
  Son `buttonPayload` (l'identifiant du message visé) ne suffit pas à la reconnaître : un retrait de réaction n'a pas
  d'emoji, une réaction peut arriver sans identifiant.
  Le contrôle du fil se construit avant l'exécuteur : le socle branche le démarreur par une liaison tardive qui LÈVE
  tant qu'elle n'est pas faite (`src/socle.ts`, tenue par `tests/socle.test.ts`).
- **L'alerte de crédit épuisé** (`src/repondeur/alerte-credit.ts`) : un e-mail du produit (modèle `credit_epuise`,
  § 6) aux admins déjà connectés de l'espace, avec le lien de recharge, une fois par jour du fuseau de l'espace au
  plus. 🔴 Le « une par jour » est l'occasion `jour:AAAA-MM-JJ` du journal des envois, unique par personne : une
  seule réservation, quelle que soit la copie. Le démarreur la déclenche, et le tour de tout agent qui sort faute de
  CRÉDIT (le solde, ou le plafond de la clé chez le Gateway), jamais sur un plafond de conversation.
  `repondeur_alertes_credit` (migration 0209) n'est plus écrite depuis la migration 0234.
- RCS : hors périmètre, le répondeur ne répond qu'aux entrants WhatsApp.

⚠️ **LE FOURNISSEUR IA N'EST PAS ENCORE INTERCHANGEABLE.** `GatewayChatClient`, le catalogue, le coût rendu
par le Gateway et les clés par espace sont spécifiques à Vercel. La cible prévoit une route Azure OpenAI
régionale France activable manuellement pour certains contrats, sans bouton dans Messaging Me ; tant que le lot
n'est pas livré et testé, elle reste une option d'architecture et non une capacité de production. La source
unique de cette cible et de ses limites est `docs/ARCHITECTURE-CIBLE.md`, §2.1.

🔴 **CE QUE LA RECHERCHE DE CONNAISSANCE LIT, L'AGENT LE REÇOIT.** Le plein texte, le rappel vectoriel et le
reclassement lisent une fiche entière ; l'agent en reçoit au plus `CORPS_MAX`
(`src/agent/resolvers/connaissance.ts`). Une fiche ne dépasse donc jamais cette borne : `MAX_CORPS`
(`src/agent/scrape.ts`) en DÉRIVE, et c'est lui qui borne l'import d'une page, celui d'un document, la route
d'une fiche écrite à la main et l'écran, qui le rejoue (`web/lib/agent-connaissance.ts`). Une section plus
longue est découpée en « (suite N) » par `empilerEnFiches`, jamais tronquée ; le CSV a son découpage à lui, par
rangées, sous la même borne. Plus longue, une fiche serait retenue pour une phrase que l'agent ne reçoit pas.
⚠️ Tout nouveau chemin d'écriture d'une fiche passe par cette borne. Le bot d'aide tient le même invariant à sa
façon : `db/charger-aide.ts` charge chaque fiche du mode d'emploi plus longue que `MORCEAU_MAX` en morceaux
`<fiche>#<n>` (`decouperFiche`, `src/aide/fiches.ts`), une étape par morceau, chacun commençant par son marqueur
`**N. Titre.**`, et `src/aide/repondre.ts` importe la même borne ; une fiche plus courte reste entière sous sa clé.
Une réponse cite ses sources par la clé de leur FICHIER (le `#<n>` d'un morceau retiré) et leur titre ; la console
les ouvre dans le panneau d'aide par `GET /tenants/:tenantId/aide/fiches/:cle`, qui lit le fichier sur le disque
(`src/aide/fiche-disque.ts`, `docs/aide` étant dans l'image), en anglais quand `en/<cle>.md` existe. La clé est
validée par une expression fermée avant tout accès au disque, et la console tolère encore l'ancienne forme (un
titre seul, affiché sans lien).
La structure d'une fiche (chapeau, étapes, encadrés « Bon à savoir ») se lit par `src/aide/structure.ts`. Une fiche
modifiée n'atteint le bot qu'après `npm run aide:charger` en production (`DEPLOY.md`). Une fiche PUBLIQUE (`publique:
oui`) est aussi une page du centre d'aide de la vitrine : retouchée, elle se régénère par `npm run vitrine:aide` dans le
même commit (sinon `tests/vitrine-aide.test.ts` est rouge), et sa version anglaise (`docs/aide/fiches/en/`) se
retraduit, son `traduit_de` recalé (`tests/aide-fiches-anglais.test.ts`).
⚠️ Le chargeur est un MIROIR : il retire toute clé absente des fiches de la révision qu'il lit (« N retirées »). Le
lancer depuis une révision plus ancienne que la dernière chargée défait donc le chargement d'un pair, en silence côté
bot : avant `aide:charger`, comparer `docs/aide` de sa révision à `origin/main` et charger la plus récente, au besoin
en montant son `docs/aide` dans l'image en service (seulement si `src/aide` et le chargeur n'ont pas changé).

🔴 **LA DÉFINITION D'UN OUTIL APPARTIENT À L'ESPACE, LE CONSENTEMENT AU COUPLE (outil, consommateur).**
`agent_tools` porte ce qu'un outil EST (son nom, unique par espace pour une définition d'espace et par agent
pour une action depuis 0157, sa description, ses paramètres, sa liaison, son risque, ses plafonds) ;
`agent_tool_consommateurs` porte qui a le droit de s'en servir. Les tenir ensemble obligeait à redécrire le même
outil pour chaque agent, donc à corriger ses mots à N endroits, et rendait impossible de l'exposer au Meta
Business Agent sans lui inventer une fiche d'agent.

🔴 **UN CONSOMMATEUR NE VOIT JAMAIS DEUX OUTILS DU MÊME NOM (0211).** Les deux index partiels de 0157 ne se
recoupent pas : une action et un appel de connecteur pouvaient porter le même nom, et un agent qui utilise les
deux recevait deux fonctions homonymes. Les trois fournisseurs du Gateway refusent alors le tour ENTIER en 400 non
rejouable (mesuré le 2026-10-05). La garde est dans la base : `agent_tool_consommateurs.tool_name`, copie du nom
tenue par une clé étrangère composite `(tool_id, tool_name)` en `on update cascade`, et l'index unique
`atc_nom_par_consommateur_uidx` sur `(tenant_id, consommateur, tool_name)`. Toute insertion de liaison écrit
`tool_name` ; un renommage suit par la cascade, et l'index refuse celui qui ferait un doublon chez N'IMPORTE QUEL
consommateur de l'outil, pas seulement chez l'agent dont l'écran renomme. Le refus rend `NomOutilDejaPris`
(création, renommage) ou le refus de rattachement `nom_pris`, en 409. ⚠️ Un index, pas une vérification lue puis
écrite : deux créations simultanées passeraient toutes les deux. `tool_name` est NOT NULL depuis 0213 :
une insertion de liaison qui l'oublierait échoue en 23502, au lieu d'échapper à l'index en silence.

⚠️ **LE CONSOMMATEUR EST UNE CLÉ TEXTE**, `agent:<uuid>` ou `mba:<phone_number_id>`, fabriquée par
`src/agent/consommateur.ts` et jamais concaténée ailleurs ; sa FORME est verrouillée par un CHECK, parce
qu'une faute de frappe produirait une ligne MUETTE (aucun consommateur ne la lit, l'outil paraît simplement
inactif, et il n'y a rien à diagnostiquer). Une clé texte plutôt qu'une clé étrangère parce qu'un
consommateur n'est pas toujours une ligne de notre base : **le MBA est un numéro chez Meta**, et c'est
précisément ce qui en fait un consommateur comme un agent.

🔴 **Le consentement humain est porté par la BASE, pas par une convention** : deux CHECK sur
`agent_tool_consommateurs` (`actif = false or active_par is not null`, `autonome = false or autonome_par is
not null`). La spec MCP exige un consentement humain avant invocation ; notre agent n'a aucun humain au
runtime, donc le consentement est déplacé du runtime vers la CONFIGURATION. Ils sont RECOPIÉS À L'IDENTIQUE
depuis 0086 : les perdre en remontant la définition aurait vidé 0086 de son contenu sans que rien ne le
signale.

🔴 **CE QUE MESSAGING ME A, META L'A : la publication ÉCRASE** (décision de Julien du 2026-09-10). La
réconciliation se fait sur les NOMS, jamais sur un identifiant Meta qu'on stockerait (une table de
correspondance dériverait dès qu'un client supprime un connecteur dans WhatsApp Manager). Corollaire assumé :
renommer un outil chez nous se lit « supprimer l'ancien, créer le nouveau », et l'aperçu le dit avant le clic.
Le plan est PUR (`src/mba/publication.ts`, aucune IO) et il compare la description et TOUTE la définition
envoyée (méthode, chemin, en-têtes, corps), normalisée : en comparer une partie rendait la publication
silencieusement incomplète. `src/mba/orchestration-publication.ts` est le point de passage de l'aperçu et de
l'exécution : il recalcule le plan sous verrou, construit le contexte typé partagé par les gestes et classe leurs
échecs. La route HTTP ne traduit que son résultat.

🔴 **META APPELLE LE RELAIS, PLUS LE SYSTÈME DU CLIENT** (migration 0161, spec
`docs/superpowers/specs/2026-09-21-relais-mba-design.md`). Un espace qui expose au moins un outil a UN
connecteur chez Meta, `EngageMe`, dont l'adresse est `PUBLIC_API_URL` + `/mba/relais` ; chaque outil y est un
`POST /outils/<id>`. Les invariants :
- **L'espace vient de la CLÉ** (`POST /mba/relais/outils/:outilId`, monté dans l'entrée `v1`, même
  `requireApiKey` et même limiteur que l'API publique), jamais de l'adresse ; l'outil doit être exposé ET
  actif pour `mba:<numéro de l'espace>`.
- **Le contact vient d'un en-tête lié à la macro `WHATSAPP_PHONE_NUMBER`** (`X-Contact-WhatsApp`) : Meta le
  remplit, son modèle ne le choisit pas. Pas de contact identifié, pas d'appel, sauf un appel de connecteur qui LIT
  sans rien savoir du contact (`litSansLeContact`, la règle du bac à sable d'un agent IA : un GET, une réponse
  intégrée, un risque `read`, aucune variable de la fiche, d'un champ du contact ni de sa dernière saisie). Il part
  alors sans contact.
  C'est ce qui fait marcher un devis dans le bac à sable de Meta (`agent_test`), dont la macro vaut 16 chiffres ne
  désignant aucun client. Un geste maison, un outil MCP ou un appel qui lit la fiche restent refusés.
- **Seules les variables `modele` sont déclarées chez Meta** et lues dans le corps (`lireValeursModele`, Zod) ;
  les autres viennent du mini-CRM, dans `creerAppelConnecteur`, avec la lecture `entier` (réponse complète,
  bornée) et le journal sous l'appelant `mba`. Un échec métier rend 200 `{ succes: false, erreur }`.
- **La clé « Agent de Meta »** est une clé d'API de l'espace au droit `mba:relais`, absent d'`API_SCOPES`
  (`web/lib/partage/droits-api.ts`) : aucun écran ne l'attribue. `tenant_settings.mba_relais_cle_id` retient celle qui est
  chez Meta (Meta ne rend jamais un secret) ; toute écriture du connecteur pose une clé NEUVE dans l'ordre
  de `src/mba/cle-relais.ts` (créer, écrire chez Meta, retenir après l'accusé, révoquer TOUTE autre clé
  `mba:relais` de l'espace ; après un échec, plus aucune n'est retenue, donc la publication suivante en
  repose une). Chaque création et révocation est auditée (`cle_api.creee`, `cle_api.revoquee`). Elle se crée
  SANS plafond (`PgApiKeyStore.create`) et ne compte pas dans les clés actives de l'espace (§ 7).
- 🔴 **Une seule publication à la fois par espace** (`POST /mba-publication` rend 409 à la seconde) : deux
  poses de clé entrelacées se révoqueraient l'une l'autre. Le verrou est un verrou COURT en base
  (`mba-publication:<espace>`, `src/db/verrous-courts.ts`), donc commun à toutes les copies de l'API ; son jeton
  de garde fait qu'une publication ne relâche que le sien. Bail de dix minutes (`BAIL_PUBLICATION_MS`) : une
  publication ordinaire dure moins d'une minute, et un bail échu en cours de route rouvrirait la course.
- ⚠️ `agent_tool_sources.secret_publie_le` (0129) et `marquerSecretPublie` ne sont plus lus : le secret d'un
  client ne part plus chez Meta. Colonne morte, à retirer (`todo.md`).

🔴 **UN OUTIL MAISON DE L'AGENT DE META N'APPELLE PERSONNE** (migration 0162, spec
`docs/superpowers/specs/2026-09-21-outils-maison-mba-design.md`). Il est publié sous `EngageMe` comme un
connecteur, mais le relais exécute son geste lui-même. Les invariants :
- **Stockage** : une ligne d'`agent_tools` avec `origin = 'mba'`, `agent_id` null et `pour_agent_meta = true`,
  exposée par une ligne de consentement `mba:<numéro>` née active au nom de l'administrateur qui crée. La cible
  (l'étiquette, le champ, le bloc, le scénario) vit dans `binding`, validée à CHAQUE lecture par `cibleMaisonSchema`
  (`src/mba/outils-maison.ts`, `.strict()`) : une cible illisible n'est ni publiée ni exécutée.
- **Le contrat de l'onglet Outils est partagé** (`web/lib/partage/outils-mba.ts`, plus `risque-outil.ts` pour le
  niveau de risque) : types d'outil, formes de cible saisie et affichée, vue d'un outil et bornes des textes, lus par
  la route (`src/http/mba-outils.ts`), la vue serveur (`src/mba/vue-outils.ts`) et la console. Les handlers et la
  présentation restent chacun de leur côté ; aucun des trois ne recopie le contrat.
- **Les handlers sont À PART de ceux des agents IA** (`tag_fixe`, `champ_fixe`… contre `poser_tag`…), et un test
  tient leur disjonction : un outil de l'agent de Meta qui atteindrait un agent IA serait refusé, pas joué.
- **Jamais proposé ni rattachable à un agent IA** : `listCatalogue` l'exclut, `rattacherConsommateur` refuse un
  consommateur `agent:` sur un outil `pour_agent_meta`. Son nom partage l'index unique de l'espace
  (`agent_tools_nom_espace_uidx`) : deux outils ne peuvent pas porter le même nom sous `EngageMe`.
- **La cible est FIXÉE par l'administrateur** ; Meta ne fournit que la valeur d'un champ (`{"valeur": …}`,
  bornée à la liste permise). Les gestes réutilisent `poserTagDepuisAgent` (la pose commune,
  `src/crm/poser-etiquette.ts`, en publiant : déclaration, `tag_added` si nouveau) et `mergeFieldsByPhone`. Le
  journal ne porte que la nature du geste, jamais une valeur du client.
- **Ce qui part chez Meta** se calcule dans `src/mba/outils-a-publier.ts` (appels de connecteur, gestes maison et
  outils MCP appelables), testé ; une action d'agent IA exposée par l'ancienne route, une cible illisible ou un MCP
  non activable ou disparu de son serveur ne partent pas. Un MCP sans description part sous « Outil <nom>. », Meta
  exigeant ce champ. ⚠️ Changer la source d'un paramètre sur Connecteurs MCP ne republie rien : la ligne de l'onglet
  passe « À envoyer », et c'est l'envoi qui retire le paramètre de ce que Meta déclare. Un MCP déclare à Meta ses seuls paramètres `modele` ; le
  relais pose les autres (`completerArguments`, le point de passage partagé avec l'exécuteur d'un agent IA) et
  l'appelle sous `DELAI_REPONSE_MCP_MS`, sous les trois secondes de Meta.
- **L'onglet « Outils » du MBA** parle aux routes `src/http/mba-outils.ts` (`/tenants/:tenantId/mba-outils`),
  qui ne voient que le consommateur `mba:<numéro>`. `src/http/agent-catalogue.ts` ne garde que la lecture de la
  bibliothèque (agents IA, assistant). « Supprimer » retire l'outil à l'agent de Meta (`retirerDeMba` : SUPPRIME
  un outil qui n'a plus de consommateur, DÉTACHE un connecteur partagé). Le départ d'un collaborateur éteint ses
  consentements (`deleteUser`) : l'outil passe « Désactivé » et se rallume par `PUT …/:id/actif`.

🔴 **UNE ACTION OU UN CONNECTEUR HTTP QUE PLUS PERSONNE N'UTILISE PART ; UN OUTIL MCP RESTE** (décision de
Julien, 2026-09-21). Plus aucun écran ne supprime une définition à la main : l'effacement suit le DERNIER
détachement, par trois chemins qui portent la même condition (plus aucun consommateur) : `detacher` (un agent IA
retire l'outil), `PgAgentStore.remove` (un agent est supprimé) et `retirerDeMba` (l'agent de Meta le retire).
Sans elle, un connecteur orphelin gardait son nom pris et bloquait la suppression de sa requête dans Connecteurs
API, sans écran pour s'en défaire. Un outil MCP reste parce qu'il vient d'un import et doit rester branchable.
- 🔴 **L'effacement VERROUILLE la définition avant son `not exists`** (`verrouillerDefinitions`,
  `src/agent/catalog.pg.ts`) : sans ce verrou, un rattachement concurrent, pas encore validé donc invisible,
  partait dans la cascade. Et tout insert de consentement sur une définition existante prend `for key share`
  (`rattacherConsommateur`) : il attend un effacement en cours et rend `false`, jamais une erreur de clé
  étrangère. 🔴 **UN ORDRE DE VERROUS POUR LES CONSENTEMENTS ET LE JOURNAL** : l'AGENT, ses SESSIONS, les
  DÉFINITIONS (triées par identifiant), puis ce qui en dépend (lignes de consentement, appels journalisés). Le
  journal d'un appel prend la session avant l'outil (l'ordre de ses déclencheurs de clé étrangère, figé par un
  test) ; un consentement `agent:` verrouille son agent avant l'outil (`verrouillerAgentDuConsommateur`) ;
  `detacher` et `retirerDeMba` prennent la définition avant la ligne de consentement, et l'effacement d'une
  définition touche ensuite les appels (`tool_id on delete set null`). D'où `PgAgentStore.remove` : verrouiller
  l'agent et ses sessions, lire ses consentements, verrouiller leurs définitions, et SEULEMENT ENSUITE la cascade
  et le retrait. Les trois autres ordres essayés interbloquaient (40P01, donc un 500) ; le JSDoc de `remove` les
  nomme. Les chemins VOISINS s'y alignent : l'import d'un serveur MCP verrouille d'un bloc, par identifiant, les
  définitions existantes qu'il va écrire, AVANT ses insertions (chacune prend le serveur par sa clé étrangère, et
  la suppression d'un serveur prend ses outils puis le serveur) ; la suppression d'un serveur MCP verrouille ses
  outils par identifiant avant sa cascade ; la
  relecture d'une source de connaissance prend l'agent avant ses fiches. Tout nouveau chemin qui écrit plusieurs
  définitions passe par `verrouillerDefinitions` ; `tests/integration/outils-maison-mba.integration.test.ts`
  rejoue chacun de ces interblocages, le consommateur fantôme et le cas inverse.
- 🔴 **UN BLOC PART SEUL** (`blocSeul`, `src/mba/outils-maison.ts`) : le bloc désigné par son CODE public
  (`nod_…`), dans un graphe RÉDUIT à lui seul, et seulement si ce graphe se termine sans rien attendre (`walk`,
  `mbaActif: true`). Un bloc à boutons, une question, un formulaire, une attente, un agent IA ou un bloc RCS sont
  refusés, avec leur raison. Vérifié à la création (route) et à CHAQUE appel du relais : le scénario PUBLIÉ a pu
  changer. Le relais l'envoie par un démarrage au bloc (le type de lancement `agent_meta_bloc`) : il REPREND le fil à
  l'agent de Meta, envoie, et le lui rend à l'accusé (0149). Hors fenêtre de 24 h, seul un bloc fait de modèles part.
- **Lancer un scénario** passe par le type de lancement `agent_meta_scenario`, la MÊME politique que le bouton de
  l'Inbox (fenêtre ouverte : garde levée, fermée : garde posée), et un scénario sans bloc publié est refusé.
- 🔴 **TOUT ÉCHEC APRÈS LA REPRISE DU FIL LE REND, EXCEPTION COMPRISE** (`src/mba/gestes-envoi.ts`, testé) :
  `runFrom` reprend le fil puis peut refuser (désabonné, envoi refusé), et rend alors une raison SANS rendre la
  main, parce que ses autres appelants ont un opérateur ; il peut aussi LEVER (Meta refuse un modèle en pause,
  coupure réseau), et l'exception traverse tout. Dans les deux cas le relais appelle
  `ControleDuFil.rendreApresParcours` (le geste de fin de parcours, `src/inbox/fil.ts`). Si la reprise
  elle-même a échoué, ce geste ne touche à rien (`only: ['app_workflow']`). Une PANNE d'envoi ne s'invite pas à
  réessayer (`erreurDePanne`) : le message a pu partir avant l'exception.
  Un contact bloqué ne reçoit ni bloc ni scénario (`DepsMaison.estBloque`, lu AVANT tout envoi).
- 🔴 **UN ENVOI NE SE REJOUE PAS POUR LE MÊME CLIENT, QUELLE QUE SOIT LA COPIE QUI SERT LE RAPPEL**
  (`src/mba/anti-rejeu.ts`) : deux clés prises d'un seul geste dans les verrous courts, le plancher (client et
  outil, 30 s) et la demande (client, outil et dernier message reçu, 2 min). Un rappel rend « déjà traitée » ; un
  refus relâche les deux ; une exception les garde (le message a pu partir). Une prise impossible (base
  injoignable) lève : rien ne part. **L'agent IA tient la même règle pour « Envoyer un bloc »** et l'étape « bloc »
  d'un outil enchaîné (`creerGestesEnvoiAgent.envoyerBloc`, `src/agent/gestes-envoi.ts`), dans son propre espace de
  clés (`agent-envoi:…`, le bloc tenant lieu d'outil) : un rappel rend `deja`, que le modèle lit « déjà envoyé, ne
  rappelle pas » (`BLOC_DEJA_ENVOYE`) et que l'enchaînement ne compte pas comme une étape ratée.
- 🔴 **L'ARRÊT D'UNE COPIE ATTEND LES ENVOIS LAISSÉS EN ROUTE** : un envoi qui dépasse `DELAI_REPONSE_ENVOI_MS`
  continue après la réponse (fin de tour de l'agent, jusqu'à 15 s). Le relais le confie à `TravauxEnVol`
  (`src/lib/en-vol.ts`), et `arreterApi` (`src/shutdown.ts`) l'attend après le serveur et AVANT la file et le
  pool, au plus `ATTENTE_GESTES_A_L_ARRET_MS` (20 s depuis le signal, sous le filet de 25 s). Au-delà, l'arrêt
  continue et le journalise.
- 🔴 **LA RÉPONSE « À CÔTÉ » PART CHEZ L'AGENT DE META** : dans la branche « il a écrit » d'`advance`, le fil est
  rendu PUIS CE message du client (lu par son identifiant, `corpsDuMessage`) lui est transmis par `agent_event`
  (`src/mba/transmettre-hors-parcours.ts`, testé ; l'événement dans `src/mba/evenement.ts`, `payload` en chaîne
  JSON bornée à 4 096 caractères APRÈS échappement, `to` en E.164 avec « + », mesuré). Seulement sur un VRAI
  message WhatsApp : cette branche reçoit aussi une réaction (sa charge porte le message visé) et un rapport RCS,
  qui ne se transmettent pas. Seulement si le fil est vraiment à lui (`mba`) : une conversation de test (marquée
  avant le 2026-10-03 : le lien de test ne marque plus rien), un release refusé ou un marqueur en attente laissent
  un autre détenteur. Rien sur une fin normale de parcours ni
  sur un bouton sans suite (qui part à un humain), ni pour un message sans texte.
- 🔴 **LE MARQUEUR DE 0149 NE SE POSE PLUS SUR UN ENVOI DÉJÀ TRAITÉ PAR META** (`demanderReleaseMba`) : il
  n'attend que si notre dernier envoi est le dernier message du fil (aucun ENTRANT plus récent), n'est pas acquitté
  (`conversation_messages.accuse_le`, posé au premier statut par `consommerReleaseMba`, 0162) et a moins de
  `ENVOI_EN_VOL` (dix minutes : Meta acquitte en une seconde). Sans cela, la réponse « à côté » et la question
  expirée gelaient le fil en `app_human` jusqu'au balayage. La borne de temps traite aussi les envois ANTÉRIEURS
  au lot 4, acquittés sans que personne n'écrive `accuse_le`.
- Le relais REFUSE d'écrire un champ supprimé du mini-CRM (`DepsMaison.champExiste`, même liste que la ligne
  rouge de l'onglet). Un outil « Désactivé » (départ de son auteur) reste LISTÉ chez Meta jusqu'au prochain
  envoi, rien ne republiant à ce départ : la ligne propose de l'en retirer. La vue porte le RISQUE, et l'onglet
  dit « irréversible » : l'agent de Meta appelle sans validation humaine.

🔴 **UN SERVEUR MCP EST UNE SOURCE COMME UNE AUTRE, et c'est ce qui rend le lot petit.** Il n'y a pas de
table dédiée : un serveur est une ligne d'`agent_tool_sources` avec `kind = 'mcp'`, ses outils sont des
lignes d'`agent_tools` avec `origin = 'mcp'`, et tout ce qui existe déjà (consentement par consommateur,
plafonds, journal des appels, risque, autonomie) s’applique sans être réécrit. Ce que l’import ajoute vit
dans quatre colonnes nullables (`mcp_annonce`, `mcp_non_activable`, `mcp_indisponible_le`, `mcp_vu_le`).
Le transport est à part (`src/mcp/client.ts`), la traduction d’une annonce en outil est PURE
(`src/agent/mcp/`), et la route n’orchestre que les deux.

🔴 **LA PREMIÈRE CONNEXION ACTIVE LE SERVEUR.** Une source MCP naît `draft` ; `PgMcpStore.appliquer` la passe à
`active` en fin d'import, jamais depuis `disabled`. Le résolveur refuse une source qui n'est pas active : sans
cette écriture, aucun outil MCP n'était appelable, et les fixtures, qui créaient leurs sources actives, le
cachaient. À l'écran, « Connecter » enchaîne l'aperçu (qui marque la réponse du serveur) et l'import ; il ne
demande confirmation que si un agent perdrait un outil (`consentementsTombes > 0`).

🔴 **DEUX ÉTAGES DE CHOIX, ET LE PREMIER VIT SUR L'OUTIL (0199).** `agent_tools.mcp_propose` dit si un outil MCP est
enregistré pour les agents de l'espace (vrai à l'import). `rattacherConsommateur` refuse un outil MCP non
enregistré, pour un agent IA comme pour l'agent de Meta. `PgMcpStore.proposer` refuse de désenregistrer un outil
rattaché à un agent et rend leurs noms (`UTILISE_PAR`, la sous-requête que l'écran affiche aussi). Il verrouille
l'outil par `verrouillerDefinitions`, en `for update` : c'est ce verrou qui fait attendre le `for key share` d'un
rattachement concurrent, puis relire `mcp_propose`. Un `for no key update` rouvrirait la course en silence.

🔴 **LA RÈGLE D'UN OUTIL S'ÉCRIT DANS LE CATALOGUE, JAMAIS CHEZ UN APPELANT.** Trois termes, définis une fois dans
`src/agent/catalog.pg.ts` (fragments `CAUSE_INAPPELABLE`, `ENREGISTRE`, `DE_LA_BIBLIOTHEQUE`) :
- **appelable** (un outil) : ce que son résolveur accepterait, à l'état de l'outil et de sa source. Sa source
  (serveur MCP, ou celle de la REQUÊTE d'un connecteur HTTP) est active et du bon type, et il n'est ni marqué non
  activable ni disparu de son serveur. Un outil maison l'est, SAUF depuis la livraison 9f de B10 l'outil d'un agent IA
  qui envoie un bloc d'un scénario ou le lance (`envoyer_bloc`, `lancer_scenario`) quand ce scénario n'est plus une
  ligne de l'espace, hors scénario système, dans le Builder (`scenario_supprime`, la lecture du moteur : `getById`,
  `rayonAdmis`, `graphePublie` du câblage), ou quand son graphe publié n'a aucun bloc (`scenario_non_publie` :
  `entryNode` nul, « le scénario est vide ») ; la cible se lit par la clé primaire, convertie en uuid sous garde (un
  `case`) seulement quand son texte, sans la casse, a la forme qu'écrit Zod : une cible illisible ne lève jamais, et
  `listActifs`, lu à chaque tour, prend la clé (comparée en texte, elle ne pouvait prendre que l'index de l'espace ;
  `tests/integration/agent-catalog.integration.test.ts` lit le plan) ; une forme que Postgres lirait mais que Zod
  n'écrit jamais (accolades, sans tirets) est dite morte. Sinon, `inappelable` porte la cause (`non_activable`,
  `disparu`, `source_inactive`, `scenario_supprime`, `scenario_non_publie`), et `messageInappelable` son texte
  (`raisonInappelable` celui de la console, son miroir, tenu égal au type du serveur par
  `tests/agent-inappelable-scenario.test.ts` ; une cause qu'il ne connaît pas encore y rend un texte générique, jamais
  `undefined`, et la console et l'API se déploient dans n'importe quel ordre). ⚠️ Ce qui dépend de l'appel (requête
  effacée, connecteur « intègre » sans champ, bloc qui ne peut plus partir seul d'un scénario publié, `blocSeul`) reste
  au résolveur ; et deux outils qui visent un scénario restent hors de la cause, délibérément : ceux de l'agent de Meta
  (`bloc_fixe`, `scenario_fixe`), dont l'onglet dit déjà un scénario disparu ou vide et qui sont publiés quand même, le
  relais refusant (`src/mba/vue-outils.ts`), et l'outil enchaîné, que son résolveur ne refuse pas d'emblée (ses étapes
  partent, un bloc qui échoue ne bloque pas la suite) ;
- **offrable** (un outil, à un consommateur) : outil de la bibliothèque de l'espace, enregistré s'il est MCP,
  appelable, et pas déjà rattaché à ce consommateur. C'est `offrablesPour`, la liste « ajouter un outil » de l'agent
  de Meta, de la page d'un agent IA (`GET …/agents/:agentId/tools/offrables`) et de l'assistant de construction ;
- **publiable** (chez Meta) : donné à l'agent de Meta, activé, et appelable (`outilsAPublier` lit `inappelable`).

La porte (`rattacherConsommateur`) applique les mêmes fragments et rend sa raison (`Rattachement`, texte par
`messageDuRefus`). ⚠️ Une exception, délibérée : un outil dont le consommateur porte déjà le nom (0211) reste
offert, et la porte le refuse (`nom_pris`) en disant quoi renommer ; le cacher ne dirait pas pourquoi il manque.
L'offre le dit (`nomPris`, calculé par le catalogue) : l'assistant de construction l'écarte, lui qui branche APRÈS
avoir écrit la fiche (`catalogueBranchable`).
L'activation (`activerConsommateur`) refuse un outil inappelable ; `listActifs`, ce que voit le
modèle d'un agent IA, n'en rend aucun. ⚠️ `listActifsConsommateur` reste NON filtré : le relais de l'agent de Meta y
cherche l'outil que Meta appelle, et refuse lui-même un outil mort. ⚠️ Côté agent de Meta, un connecteur HTTP sur une
source qui n'est pas active est refusé AVANT d'être créé (`ajouterConnecteurPourMba`) : créer puis activer y est un
seul geste. Un appelant qui refiltre recrée ce que cette règle remplace : cinq copies, en trois versions qui se
contredisaient.

🔴 **CE QU'ON LIT D'UN SERVEUR N'EST PAS CE QU'ON TRANSMET.** Le transport lit une réponse jusqu'à
`LECTURE_MCP_MAX_OCTETS` (1 Mo, comme le catalogue) ; `agent_tools.max_bytes` borne ensuite ce que le modèle reçoit
(`borner`, dans l'exécuteur et dans le relais). Lire sous `max_bytes` faisait échouer en « réponse trop grosse »
tout serveur réel (Microsoft Learn rend 50 à 70 Ko).

🔴 **LE CROISEMENT origin/kind EST FERMÉ PAR UNE CLÉ ÉTRANGÈRE COMPOSITE, PAS PAR UN DÉCLENCHEUR** (0152) :
`agent_tools (source_id, source_kind)` référence `agent_tool_sources (id, kind)`. Sans elle, un outil
`origin='mcp'` pouvait pointer une source `kind='http'`, et le résolveur serait parti dans la mauvaise
branche, c'est-à-dire aurait POSTé une enveloppe JSON-RPC sur l'API métier d'un client.
⚠️ **Elle est en `MATCH SIMPLE`** : une ligne dont `source_kind` est null lui échappe, ce qui est exactement
ce qui permet au code d’avant le déploiement de continuer à créer des outils. Le résolveur porte donc la
même vérification en ceinture, et le CHECK strict viendra APRÈS le déploiement.
⚠️ **Elle n’a PAS de clause `on delete`, et la suppression d’un connecteur marche quand même** : sa jumelle
sur `source_id` seul porte `on delete cascade`, qui s’exécute d’abord, si bien que le `NO ACTION` de la
composite, différé en fin d’instruction, ne trouve plus rien. Vérifié sur PostgreSQL 17.6 en reconstruisant
la topologie exacte sur des tables TEMPORAIRES, contre-épreuve comprise (sans la cascade, la composite
refuse en `23503`) : ce n’est pas de la chance, c’est la cascade qui l’autorise.

🔴 **UNE LISTE PARTIELLE NE FAIT JAMAIS DISPARAÎTRE UN OUTIL.** `tools/list` est paginé ; une page qui
échoue rend un ÉCHEC, jamais les pages déjà lues, et un catalogue tronqué (bornes atteintes) pose
`tronque: true`. Dans les deux cas la règle est la même : **on AJOUTE et on MET À JOUR, on ne RETIRE
jamais**. Un appelant qui prendrait une liste partielle pour le catalogue entier marquerait « disparus » la
moitié des outils d'un client et ferait tomber leurs consentements, pour une panne réseau d'une seconde.

🔴 **CE QUE LE MODÈLE VOIT EST UN SOUS-ENSEMBLE DE CE QUI PART.** `ParamOutil.source` vaut `modele`,
`contact`, `champ` ou `fixe` ; seul `modele` entre dans le schéma envoyé au fournisseur, les trois autres
sont injectés par le runtime à l'appel. C'est la garde anti-IDOR du lot : un paramètre cloué ne peut pas
être influencé par ce qu’un contact raconte. `reporterClouage` rejoue ces choix à chaque rafraîchissement,
par `cheminMcp` : sans lui, un changement de schéma rouvrirait la garde en silence.

🔴 **UN PARAMÈTRE IMPOSÉ PAR LE CATALOGUE N'EST JAMAIS STOCKÉ, ET L'EXPOSITION COMME LA VALIDATION LE LISENT.**
`agent_tools.params` garde la copie des paramètres écrite à la pose d'un outil maison (`paramsInitiaux`) : un
paramètre ajouté au catalogue n'atteindrait aucun outil déjà posé. `OutilCatalogue.paramsImposes`
(`src/agent/outils-maison.ts`) porte ceux qui valent pour tous (le `message` de `terminer` et celui de l'escalade, que
le tour envoie quand le modèle appelle l'outil sans rien écrire : plusieurs modèles proposés escaladent sans un mot),
et `paramsEffectifs` (la copie, plus les imposés
qu'elle ne déclare pas, pour un outil maison seulement) est la lecture de l'exposition au modèle (`outilExpose`)
ET de la validation des arguments (`executeTool`, étape 3) : lu d'un seul côté, un argument annoncé serait retiré
par `z.object`, sans erreur. Ni `paramsInitiaux` ni le catalogue rendu à la console ne les portent ; le schéma « ce
que le modèle voit » de l'onglet Outils les montre. Un imposé est ANNONCÉ requis et TOLÉRÉ absent, `null` ou
vide : l'obligation fait poser la question à un modèle de raisonnement, et un appel refusé pour l'avoir oublié
ferait boucler l'agent jusqu'au plafond. Les outils de l'agent de Meta, les connecteurs et les outils MCP n'en
reçoivent aucun (`handlerMaison`), et leurs lecteurs (relais, publication, résolveur MCP) gardent `paramsOutil`.

🔴 **UNE SORTIE PART AVEC SON DERNIER MESSAGE.** `terminer` porte l'imposé `message` : certains modèles appellent
l'outil qui termine sans écrire de texte à côté, et le tour s'arrête sur l'appel. Le résolveur (le même en
production et au bac à sable, `terminerAvec`, `src/agent/resolvers/mba.ts`) le rend rogné en `dernierMessage`,
absent s'il est vide. Le cerveau (`texteDeSortie`, `src/agent/brain.gateway.ts`) envoie le texte de la réponse qui
porte l'appel s'il n'est pas vide, sinon ce message, sinon rien ; un message qui porte nos délimiteurs est écarté
et alerté, la sortie reste. La phrase d'annonce d'IA s'y ajoute ensuite comme sur tout texte (`pourLeContact`, § 4.4).
`run-turn` l'envoie avant de faire sortir le parcours, comme tout texte de décision, et le bac à sable le montre
et l'archive. ⚠️ Le texte écrit à côté d'un appel d'outil n'est, lui, pas passé à
`ressembleAUnBlocOutil` : seule une réponse sans appel l'est.

🔴 **LES OUTILS À CIBLE D'UN AGENT IA (RC4, 2026-10-06), alignés sur ceux de l'agent de Meta.** `poser_tag`,
`ecrire_variable`, `envoyer_bloc` et `lancer_scenario` agissent sur une cible FIXÉE par l'administrateur, écrite dans
`binding` à côté du `handler` et lue à CHAQUE usage par `cibleOutilAgentSchema` (`src/agent/outils-maison.ts`,
`.strict()`, en `safeParse`) : `{ tag }`, `{ champ, valeurs }`, `{ workflowId, code }`, `{ workflowId }`. Les handlers
restent disjoints de ceux de l'agent de Meta (`tag_fixe`…), seuls les champs se ressemblent. Les invariants :
- **La pose exige la cible** (`ajouterOutilMaison`, `src/agent/reglages.ts`, 400 lisible sinon), son `handler` est
  celui de l'outil et jamais celui du corps, à la pose comme à la correction (`PATCH .../tools/:id`, `cible`).
  Plusieurs outils du même handler sur un agent sont permis, un par cible, sous des noms distincts (0211). Le
  scénario d'une cible est cherché dans l'espace par l'écriture elle-même (`PgToolCatalog.ajouter` et
  `patchConsommateur`, un `exists` sur `workflows`) : un scénario d'un autre espace rend 404. ⚠️ Le CONTENU de la
  cible (bloc envoyable seul, scénario non vide, champ déclaré) n'est pas revérifié à la pose, faute de dépôt câblé
  dans la route (`src/index.ts`) : l'écran ne propose que des cibles valides, et l'appel refuse lisiblement le reste.
- **Le résolveur lit la cible, jamais les arguments du modèle** (`resolvers/mba.ts`, `cibleLue`) : un modèle qui
  passe `tag: "autre"` pose le tag fixé. Une cible illisible refuse l'appel (`CIBLE_ILLISIBLE`, journalisé) au lieu
  d'agir, et l'outil n'est pas exposé (`outilExpose` rend `null`). Le bac à sable lit la cible de la même façon.
- **Le modèle ne remplit qu'une valeur**, celle d'une information : `poser_tag`, `envoyer_bloc` et
  `lancer_scenario` n'ont aucun paramètre ; `ecrire_variable` garde `valeur`, ÉNUMÉRÉE par `paramsEffectifs` quand
  `valeurs` n'est pas vide, donc annoncée au modèle ET appliquée par la validation, jamais recopiée dans `params`.
- **Un bloc part SEUL** (`creerGestesEnvoiAgent`, `src/agent/gestes-envoi.ts`) : relu dans le graphe PUBLIÉ de son
  scénario, réduit par `blocSeul` (la règle de l'agent de Meta), puis envoyé par `envoyerBlocDepuisAgent` sur ce
  graphe fourni, sans faire bouger le parcours de l'agent. Le bloc peut venir d'un autre scénario que celui où
  l'agent parle (le répondeur n'en a aucun).
- 🔴 **LANCER UN SCÉNARIO EST TERMINAL.** La dépendance de l'outil vérifie le désabonnement, lance par le type
  `agent_ia_scenario` (fenêtre prouvée par l'état de la conversation), puis clôt la session (`sortie`,
  `scenario_lance`) et le parcours de l'agent s'il vit encore (un scénario fait d'actions muettes ne remplace
  rien). Le résolveur rend `scenarioLance`, le cerveau s'arrête sans rappeler le modèle et sans texte (le scénario
  parle déjà), et `runTurn` rend `scenario_lance` sans envoi, sans échéance, sans `sortir` : aucune sortie du bloc
  agent ne repart derrière le scénario lancé, et aucune fin de parcours ne rend la main à l'agent de Meta entre
  les deux. Un refus (scénario dépublié, supprimé, contact désabonné, fil tenu) ne clôt rien : le modèle lit la
  raison et répond. Relancer le scénario où l'agent parle est refusé (il retomberait sur l'agent). ⚠️ Un lancement
  plus long que le délai de l'outil (8 s par défaut) est rendu en `timeout` au modèle alors qu'il aboutit ensuite :
  le modèle répond par-dessus le scénario, risque résiduel connu.
- **Le MODÈLE de l'assistant de construction ne propose aucun outil à cible** (`OUTILS_PROPOSABLES`,
  `src/agent/setup/proposition.ts`) : il ne voit ni tags, ni champs, et en inventerait l'identifiant. Schéma annoncé
  et schéma appliqué lisent la même liste ; `assainirProposition` retire un outil à cible proposé quand même, sans
  faire tomber le tour. 🔴 **Une seule exception, et elle ne passe pas par le modèle** (2026-10-12) : le scénario
  d'un moment, que le SERVEUR rapproche de la liste réelle des scénarios en ligne (voir « Le scénario d'un moment »
  ci-dessous).
- Les deux outils qui envoient sont `irreversible` : sans l'autonomie cochée, le tronc commun refuse chaque appel.

🔴 **LES ACTIONS D'UN AGENT IA (`declencher_action`, plan `docs/superpowers/plans/2026-10-13-actions-agent.md`).** Un
cinquième outil à cible : `{ nom, consigne, champs }`, chaque champ `{ code, libelle, type, valeurs? }` (types texte,
nombre, date, email, liste), au plus `BORNES_ACTION.champs` champs et `BORNES_ACTION.parAgent` actions par agent
(compté à la pose, `ajouterOutilMaison`). Les invariants :
- **Les paramètres sont DÉRIVÉS des champs** (`paramsDeLAction` dans `avecValeursDuChamp`), un par champ, TOUS
  facultatifs, jamais stockés ; le nom et la consigne de l'action sont dits au modèle dans la description exposée.
- **Un format faux est rendu au modèle** (`valeursDesChamps`, `src/agent/actions.ts`) : une date qui n'est pas un
  `AAAA-MM-JJ` réel, un e-mail invalide, un nombre illisible, une valeur hors liste. Un champ absent ou vide est absent.
- 🔴 **Une fois par jour, par contact et par action, tenu par la BASE** (`agent_actions_une_par_jour`, migration 0232,
  `PgActionsAgent.reserver` en `on conflict do nothing`), le jour lu dans le fuseau de l'espace. Déjà partie : le
  modèle lit `deja_declenchee_aujourdhui` ; une information donnée APRÈS le premier déclenchement ne part pas.
- **L'ordre de `declencherAction`** : la réservation, puis le webhook `agent.action` (la distribution d'espace,
  `distribuerEvenementEspace`) ; si son écriture échoue, la réservation est rendue et l'erreur remonte. Puis la frise
  (`action_agent`, la cause nomme l'agent et l'action) et l'automation `agent_action` (`{ actionId }`), qui ne
  défont rien : le webhook est déjà enfilé.
- 🔴 **L'identifiant d'événement vient de la CLÉ NATURELLE** (`idEvenementAction` : action, contact, jour), jamais de
  la ligne réservée, et « déjà partie » REJOUE la distribution sous ce même identifiant : un processus tué entre la
  réservation et le webhook se répare au rappel suivant, et rien ne part deux fois (une ligne d'envoi déjà là ne
  repart pas, une ligne jamais tentée est réenfilée et le job en trop se trouve périmé).
- **Le tour CONTINUE** (aucun drapeau d'arrêt) : le modèle reçoit la consigne et écrit sa phrase au contact. Le bac à
  sable juge les valeurs comme en production et ne fait rien partir.
- Le menu du déclencheur d'automation lit `GET /tenants/:tenantId/automations/actions-agent`. Les lignes
  d'`agent_actions` s'effacent en cascade avec la conversation (index `agent_actions_conversation_fk_idx`, 0233),
  l'outil, l'agent ou l'espace. Une valeur texte fait au plus `BORNES_ACTION.texte` caractères, borne annoncée au
  modèle dans la description du champ.
- **La console** pose l'action par la carte « Déclencher une action » de l'onglet Outils (`CibleAction.tsx`), propre à
  l'agent IA (la grille partagée avec l'agent de Meta ne la montre qu'avec `onChoisirAction`). 🔴 Le code d'un champ
  ENREGISTRÉ ne suit plus son libellé : c'est la clé que l'application du client lit dans `fields`. La carte prévient
  quand aucune adresse de webhook n'est abonnée à `agent.action`.
- **Claude Code** pose, modifie et supprime une action par `set_agent_action` et `delete_agent_action`
  (`reglerAction` et `supprimerAction`, `src/agent/reglages.ts`, les mêmes gardes que la console : `lireCibleSaisie`,
  `ajouterOutilMaison` et son plafond). Une action neuve y est ACTIVÉE au nom de la personne (un espace Free n'a pas
  de console), une action modifiée garde son état ; le nom technique est tiré du nom (`nomTechniqueDAction`).
  `get_agent` rend les actions à part (`actions`, avec leur cible), `get_conversation` les dernières actions de la
  conversation (`agent_actions`, `PgActionsAgent.listerDeLaConversation`).
- ⚠️ Le déclencheur `agent_action` démarre son scénario comme `tag_added` : la fenêtre n'y est prouvée que par un
  message entrant, donc un scénario qui OUVRE par un message de session est refusé, et un scénario qui ouvre par un
  modèle coupe le parcours de l'agent. Seul un scénario fait d'actions (tag, e-mail) laisse l'agent continuer.

🔴 **L'OUTIL ENCHAÎNÉ (`enchainer`, `src/agent/enchainement.ts`, 2026-10-20).** Un sixième outil à cible :
`{ etapes }`, de 1 à `BORNES_ENCHAINEMENT.etapes` étapes que l'administrateur range, exécutées DANS SON ORDRE par
`resolvers/mba.ts`. Sept types : `demander` (`{ champ, question, valeurs }`, la seule que le modèle remplit), `valeur`
(un champ et une valeur fixes), `tag`, `urgent`, `bloc` (`{ workflowId, code }`), `scenario` (`{ workflowId }`),
`transferer` (le geste de `escalader`, la conversation en « À traiter »). Les invariants :
- **Les paramètres DÉRIVENT des étapes** (`paramsDeLEnchainement`, par `paramsEffectifs`) : un par `demander`, nommé
  par la clé du champ (d'où `CLE_CHAMP_DEMANDE_RE`), facultatif, énuméré par ses valeurs ; plus `deja_demande`,
  booléen REQUIS dès qu'il y a une question. Rien n'est recopié dans `params`.
- 🔴 **UNE QUESTION AU PLUS** (`planEnchainement`, pure, partagée par la production et le bac à sable) : une réponse
  manquante et `deja_demande` faux, l'outil n'exécute RIEN et rend les questions (`consigneDeQuestions`) ; sinon tout
  s'exécute avec ce qui a été donné, refus compris. C'est le modèle qui porte « déjà demandé » : un état serveur
  aurait demandé un câblage du journal d'appels dans le résolveur, et le bac à sable, sans journal, n'aurait pas su le
  rejouer. Le défaut probable est un `true` trop tôt, donc un passage sans qualification, jamais un contact bloqué.
- 🔴 **DEUX RÈGLES D'ORDRE, tenues par le schéma** (`fauteDOrdre`, dans `cibleEnchainementSchema`) et redites à
  l'écran (`manqueDeLEnchainement`, `web/lib/agent-outils.ts`, parité tenue par `tests/web-agent-outils.test.ts`) :
  un `scenario` ou un `transferer` est la DERNIÈRE étape, et il n'y en a qu'un ; aucun `bloc` ni `scenario` avant la
  dernière `demander`. La seconde vient de ce
  que l'outil n'exécute RIEN tant qu'une réponse manque : les questions passent toujours avant toutes les étapes, et un
  bloc rangé avant une question partirait après la réponse, à rebours de l'ordre affiché. Un tag, une valeur fixe ou
  l'urgence ne montrent pas cet écart : leur place est libre. Une réponse est ramenée à `BORNES_ENCHAINEMENT.texte`
  caractères, borne annoncée au modèle ; une chaîne vide sur une énumération facultative vaut « non fourni »
  (`schemaArguments`, `executor.ts`), sinon le modèle, refusé, pouvait choisir une valeur au hasard pour passer.
- **Le risque dérive des étapes** (`risqueDeLEnchainement`) : `irreversible` dès qu'un bloc ou un scénario en fait
  partie, `write` sinon, calculé à la pose (`risqueDeLOutil`, `src/agent/reglages.ts`) et réécrit par
  `patchConsommateur` quand les étapes changent. 🔴 Une étape de bloc ou de scénario ajoutée après coup fait TOMBER
  l'autonomie dans la même instruction (CTE `avant`, `autonomie`), comme la montée de risque d'un connecteur : un oui
  donné à une écriture ne vaut pas pour un envoi. L'outil refuse alors chaque appel jusqu'à ce qu'on la recoche, et la
  ligne le dit.
- **Tous les scénarios visés sont de l'espace** : la garde d'isolation de l'écriture prend un TABLEAU
  (`scenariosDeLaCible`, `catalog.pg.ts`), un pour un bloc ou un lancement, ceux des étapes pour un enchaînement.
- **Un échec ne bloque pas le passage à l'équipe** : une écriture, un tag, l'urgence ou un bloc qui échoue est noté
  (`non_abouti`) et la suite part ; un scénario refusé rend un échec, la session reste vivante. Le scénario où l'agent
  parle est refusé AVANT toute étape. Un dépassement de délai sur un enchaînement qui finit par un scénario arrête le
  tour comme `lancer_scenario` (`executor.ts`, `issueInconnue`).
- **Le transfert est le geste de `escalader`** (`escaladerVersHumain`) : `rendu` arrête le tour, `mainPrise` garde la
  phrase (envoyée, comme celle d'`escalader`, seulement en répondeur, branche `humain` muette ou équipe fermée,
  `brain.gateway.ts` ; sinon la branche `humain` du scénario parle), et `message` (la dernière phrase de l'agent) est un paramètre DÉRIVÉ, présent seulement quand les étapes
  finissent par le transfert, annoncé requis et toléré absent comme celui d'`escalader` (`paramsAvecDerivations`).
  `deja_demande` et `message` sont donc des clés interdites à une question (`CLES_RESERVEES`). Un transfert qui échoue
  propose UN rappel, sauf si un bloc est déjà parti (il repartirait).

🔴 **« QUALIFIER ET TRANSFÉRER » (`qualifier_transferer`, 2026-10-20) : une carte à part, le MÊME moteur.** Sa cible
n'est qu'une liste de questions (`cibleQualificationSchema`, `{ questions: [{ champ, question, valeurs }] }`), traduite
en étapes `demander` puis `transferer` (`etapesDeLaQualification`) pour l'exposition, la production et le bac à sable.
Le schéma ne laisse passer ni étape, ni bloc, ni ordre à juger : c'est ce qui en fait une carte distincte.

🔴 **CHOISIR SON CAMP (`src/agent/camp.ts`, 2026-10-20).** Un agent passe à l'équipe en qualifiant d'abord (camp
`qualification` : `qualifier_transferer`, ou un `enchainer` qui finit par `transferer`) OU directement (camp `direct` :
`escalader`, ou une règle d'arrêt `humain: true`), jamais les deux. UNE classification (`campDeLOutil`), lue par deux
portes uniques : `PgToolCatalog` (activation et `PATCH` d'une cible d'outil ACTIF, refus en `OutilNonActivable`, 409)
et `PgAgentStore.patch` (règles NOUVELLEMENT cochées seulement, refus en `CampEnConflit`, 409 par `modifierAgent`).
L'assistant de construction ne pose pas la case (retirée à l'assainissement, `proposition.ts`) : il ne l'annonce pas et
son diff ne la montre pas. Les trois
écrivains de la fiche (console, `update_agent`, assistant de construction) passent par `modifierAgent`, les trois
appelants de l'activation (onglet, `set_agent_tools`, pose d'une action) par `activer`. Chaque refus nomme ce qu'il
faut désactiver. ⚠️ Lecture puis écriture sans verrou commun : deux activations opposées à la même seconde passeraient
toutes les deux, une incohérence de réglage que le geste suivant refuse de prolonger. Seuls les consommateurs `agent:`
ont un camp. `tests/agent-camp.test.ts` et `tests/integration/agent-camp.integration.test.ts`.

🔴 **LA CASE « PASSE À UN HUMAIN » SE GARDE PAR CODE** (`avecCasesHumainGardees`, `src/agent/gestion.ts`). Les règles
d'arrêt sont remplacées en entier, et l'assistant de construction ne connaît pas la case : sans cette fusion, chacune
de ses écritures la décocherait, et la qualification deviendrait activable à côté d'une règle qui transfère. Une
valeur donnée l'emporte, une règle neuve naît décochée, une case décochée ne s'écrit pas. Rien ne change à
l'exécution : la case ne sert qu'au camp.

**« Enregistrer une information » cite son champ** (2026-10-20) : une ligne « Ce qu'il enregistre » dans les mots
exposés de l'agent IA (`champDeLOutil`, la clé lue sur la cible), et la description de la variable publiée chez Meta
(`variablesPourMeta`) ; comparée en entier à la publication, elle part à la prochaine publication de chaque espace.

🔴 **LE CHAMP DE BASE « NOM » A LA CLÉ `nom_de_famille`, JAMAIS `nom`** (2026-10-21). Il est socle (`SOCLE_FIELDS`,
`web/lib/partage/champs.ts`), rangé dans `contacts.fields` comme `prenom` et `email`, donc jamais réécrit. La clé `nom`
désigne déjà le nom du PROFIL (`profile_name`, que chaque message entrant réécrit) dans `CHAMPS_FICHE_FIXES`, les
connecteurs (`contact:nom`, `fiche:nom`), les paramètres d'outils et les adresses de boutons (`valeursDeLaFiche`) : la
réutiliser aurait changé en silence ce qui part chez des tiers. Le champ de base `name` s'affiche « Nom WhatsApp ».
Le sélecteur de champ des outils d'agent (`CibleChamp`) propose les champs socle en tête, puis les champs créés par
ordre alphabétique ; l'agent de Meta tient un champ socle pour existant avant sa première écriture (`socleField`, à la
création, sur la ligne de l'onglet et à chaque appel). Les choix de champ du constructeur de scénarios qui ÉCRIVENT
proposent les trois socles avant leur première écriture (`champsEcrivables`, `web/lib/fields.ts`, 2026-11-10), comme
l'éditeur de formulaires, où « Nom » vise `nom_de_famille` depuis le même jour (l'ancienne cible `@profile_name` reste
routée et s'affiche « Nom WhatsApp », `NOM_WHATSAPP`). Les listes qui LISENT un champ les proposent aussi : les
variables d'un message (mail, RCS, modèles d'email : `emailVariableFields`, qui passe par `champsEcrivables`) et le
destinataire « Variable » du bloc e-mail (`champsDestinataireEmail`, « Email » en tête). Le serveur les lit dans
`contacts.fields` comme tout champ perso ; une fiche qui ne les a pas remplis rend du vide. ⚠️ L'import CSV envoie encore « Nom de famille » vers
`profile_name` (`src/crm/recognize.ts`).

🔴 **Le modèle ne choisit jamais une cible.** Sur un connecteur API client, l'adresse est figée sur la source,
le gabarit est écrit par un administrateur, et `construireCible` vérifie que l'URL finale reste SOUS l'adresse
de base, segment par segment, après encodage. Le `wa_id` vient du TOUR, pas de la projection du contact : la
projection part chez le fournisseur de modèle et ne porte donc pas le numéro.

🔴 **Ce que le modèle remplit pour un connecteur se LIT sur sa requête, il ne se recopie pas** (2026-10-08). Les
paramètres d'un outil de connecteur sont les variables « décidée par l'agent » de SA requête, relues à chaque
lecture de l'outil : `PgToolCatalog` les ramène avec lui (`requete_variables` dans `COLONNES`, filtrée sur l'espace
de l'outil) et `versOutil` en dérive les paramètres par `paramsDuConnecteur` (`src/agent/requetes.ts`), après la
même relecture que le résolveur (`lireVariables`). L'exposition (`outilExpose`), la validation des arguments
(`executeTool`, étape 3) et le résolveur (`creerAppelConnecteur`, étape 4) lisent donc la même liste, et une
variable renommée ou ajoutée dans Tools atteint chaque agent au tour suivant. `agent_tools.params` n'est lue que
pour un outil maison ou MCP, dont les paramètres portent des réglages propres (valeurs permises, sources d'un
paramètre MCP) ; un connecteur la laisse à son défaut `[]`, et ceux créés avant le 2026-10-08 y gardent une copie
que rien ne lit. ⚠️ Un retour arrière vers une image antérieure relirait la colonne : les connecteurs d'avant
retrouveraient leur copie périmée (le défaut revient), ceux créés depuis seraient exposés SANS paramètre. Il
faudrait alors réécrire `agent_tools.params` des connecteurs depuis leur requête (la dérivation de
`paramsDuConnecteur`, en SQL, filtrée sur l'espace), plutôt que recréer les outils, ce qui ferait perdre leur
activation et leur autonomie, et republier chez Meta.

🔴 **Le risque d'un outil est DÉRIVÉ de la méthode HTTP** (`GET` -> read, `POST`/`PUT`/`PATCH` -> write,
`DELETE` -> irréversible) et ne peut être que MONTÉ. Un client qui déclarerait `read` un `DELETE` désarmerait
la garde d'autonomie sur une action irréversible. Il SUIT la méthode quand la requête en change :
`PgRequeteStore.patch` monte au nouveau plancher, dans la transaction de l'écriture, les outils branchés qui sont en
dessous, et ne redescend jamais les autres (rien ne distingue un risque dérivé d'un risque monté par le client).
🔴 Une montée qui rend un outil IRRÉVERSIBLE fait tomber son autonomie, dans la même transaction (`autonome = false`
sur `agent_tool_consommateurs`, `autonome_par` gardé pour l'instruction) : le oui avait été donné pour une écriture,
et l'exécuteur ne lit l'autonomie que sur un outil irréversible. Même règle que le rafraîchissement MCP.
🔴 Recibler ou réécrire DEPUIS CLAUDE un outil irréversible qui agit seul (B10, livraison 7g-3 : son nom, sa description,
quand ne pas l'appeler, ses gestes, sa cible, sa nature, ses champs lus ; pas son titre, que le modèle ne voit pas) lui
retire son autonomie dans l'écriture même de la correction : l'option `retirerAutonomie` de
`PgToolCatalog.patchConsommateur`, que seul Claude passe, dans sa CTE `autonomie`, chez TOUS les agents de l'outil (les
mots d'un connecteur ou d'un outil MCP sont ceux de chaque agent qui s'en sert), que le `returning` nomme ; la correction
est jugée en entier avant la première écriture, donc une saisie refusée ne retire rien. La même option dans la CTE de
`reglerOutilMcp` (`update_mcp_tool` qui réécrit quand ne pas appeler un outil MCP irréversible). Un scénario que Claude
publie sans brouillon fait tomber l'autonomie des outils qui le visent (un bloc, un lancement, une étape
d'enchaînement : `retirerAutonomieVisant`), juste APRÈS la publication et hors de sa transaction : un appel d'agent
tombé entre les deux agirait encore seul. La route de la console ne passe jamais l'option.
⚠️ Un connecteur irréversible, né sur un DELETE ou monté par un changement de méthode, est refusé à chaque appel d'un
agent IA (étape 2 de l'exécuteur) tant que l'autonomie n'est pas cochée : depuis RC4, sa ligne le dit, et « Modifier »
offre la case.

🔴 **Le filtre de sortie est obligatoire.** `outputPaths` dit ce que l'agent a le droit de lire d'une réponse
client. Sur un outil maison, c'est nous qui écrivons la réponse ; sur un connecteur, non.

🔴 **Il s'applique UNE fois, là où la réponse brute est lue** : `creerAppelConnecteur` (étape 9), qui rend des clés
À PLAT portant le chemin entier (`tarifs.integrale`), forme que le bloc « Appel HTTP » d'un scénario range telle
quelle dans un champ. L'exécuteur ne refiltre pas (`executeTool`, étape 7, ne fait que borner) : un second filtre
qui DESCEND dans l'objet jette tout champ imbriqué, l'enveloppe d'un échec et celle du bac à sable, sans erreur. Un
test du résolveur seul ne le voit pas ; celui qui fait traverser sa sortie réelle dans l'exécuteur, si
(`tests/agent-resolveur-http-nature.test.ts`).

🔴 **Le filtre ne borne que l'agent IA : vers un champ `json`, le bloc « Appel API » range la réponse ENTIÈRE**
(spec `docs/superpowers/specs/2026-11-11-champ-json-appel-api-design.md`). Le TYPE du champ cible décide de la lecture,
dans `creerAppelHttpScenario` (`typeDuChamp`, requise) : aucun champ, l'appel pousse ; un champ `json`, la lecture
`entier` du résolveur, rangée compacte (un texte non JSON devient une chaîne JSON, un corps vide `null`) ; tout autre
type, les clés filtrées comme ci-dessus. Le plafond du champ (16 Ko, `MAX_OCTETS_CHAMP_JSON`) borne la LECTURE même, sur
le corps BRUT (une réponse indentée de 20 Ko qui en ferait 10 compacte est refusée) : une réponse plus grosse est un refus
du transport, donc une ligne du journal des appels et un champ vidé. Un corps vide se range `null`, pas vide.

🔴 **Une Condition après un Appel API ou une Fonction JS lit la valeur RANGÉE, parce que le parcours s'endort sur l'appel**
(plan `docs/superpowers/plans/2026-11-11-appel-api-puis-condition.md`). `walk` décide les Conditions sur une copie du
contexte et l'appel ne part qu'à l'application : avec `attendreLesAppels`, après un tel bloc qui range un champ et a une
suite, la marche rend `sleeping` sur lui (1 ms) ; l'exécuteur fait l'appel, le réveil court reprend au bloc suivant sur
un contexte relu. Seul `walkResolved` pose l'option, et seulement pour un démarrage UNITAIRE, un réveil ou une avance.
⚠️ **Deux exceptions gardent la marche d'avant** (la Condition lit la valeur d'avant l'appel) : un démarrage de MASSE
(`publieLesEtiquettes` faux : campagne, workflow HubSpot, bloc de l'agent de Meta), dont la reprise perdrait les
variables et l'exemption du modèle d'ouverture et publierait les étiquettes ; et une suite qui revient sur l'appel sans
traverser un bloc qui attend (`revientSansAttente`), où chaque réveil rappellerait le client sans fin. Pour une campagne,
mettre une Attente entre l'appel et la Condition.

🔴 **Un champ `json` ne porte qu'un JSON valide de 16 Ko au plus, et ne se remplit que par un scénario, l'API publique
et le MCP.** Les écritures de fiche d'un parcours passent toutes par `avecGardeJson` (`src/workflow/garde-json.ts`) :
une valeur qui n'est pas un JSON valide vide le champ (blocs Action, Question, Fonction JS, rangement d'un formulaire).
`validateFieldValue('json', …)` remplace pour ce type la borne de 1 000 caractères (recopiée dans
`src/webhook-entrant/chemin.ts` et `src/hubspot-workflow/champs.ts`, qui ne visent jamais un `json`). Les SAISIES le
refusent par `refusSaisieJson` : fiche et action en masse de la console, édition par l'Inbox, import CSV (colonne
ignorée et dite), webhook entrant et création à la main (`preparateurDeChamps`, option `json` requise : `refuser`,
l'API publique `accepter`). L'API publique le reçoit en CHAÎNE (`valeurDeChamp` refuse un objet). Son type ne change
plus, dans aucun sens (`PATCH .../user-fields/:key`, 409). Une condition de scénario le lit comme un texte : la console
ne propose que « vide », « pas vide » et « contient ».
⚠️ **Trois écritures restent HORS de la garde** : un WhatsApp Flow complété hors scénario (`src/webhooks/flow-mapping.ts`)
et l'outil « Enregistrer une information » d'un agent IA (`ecrireChamp` et `ecrire_variable`, `src/worker.ts`, et le
bac à sable dans `src/index.ts`). Ils écrivent le champ que l'administrateur a choisi, et la console ne leur propose
pas un champ `json` ; un graphe ou un outil réglé par l'API peut quand même en viser un. Le bloc d'extraction doit
donc tolérer une valeur qui n'est pas du JSON (chemin absent, champ cible vidé).

🔴 **Le bloc « Extraire du JSON » range ses valeurs sur la copie de travail ET les valide par le type de leur cible,
par le même calcul que l'exécuteur** (plan `docs/superpowers/plans/2026-11-11-champ-json-lot-2.md`). L'action
`extraireJson` (`{ champSource, lignes }`, au plus `MAX_LIGNES_EXTRACTION` lignes de `web/lib/partage/extraire-json.ts`)
n'attend pas (`BLOCS_SANS_ATTENTE`) : une Condition placée après la lit sans sommeil, campagne comprise. `applyToWork`
et l'exécuteur passent tous deux par `valeurPourCible` (`src/workflow/engine.ts`) : sans cette validation sur la copie,
une Condition prenait sa branche sur une valeur que l'exécuteur refusait ensuite. Les types viennent de
`typesDesChamps` (dépendance requise de l'exécuteur), chargés dans `ctx.typesChamps` par `buildCtx` seulement quand le
graphe porte le bloc. L'exécuteur relit la source par le contexte d'évaluation, jamais la copie. Vident la cible : un
chemin absent, une source qui n'est pas du JSON, une valeur que le type refuse, un entier au-delà de 2^53
(`valeurExtraite` rend vide plutôt qu'un nombre arrondi).

🔴 **Une condition reconnaît un filtre d'analyse à sa CLÉ, jamais à son opérateur** (`estFiltreAnalyse`,
`web/lib/champs-fiche.ts` : une clé du catalogue d'analyse ou un préfixe `analyse_`, comme le moteur). `gte`, `lte`,
`is_true` et `is_false` sont aussi des opérateurs de champ perso : les reconnaître à l'opérateur renvoyait un champ perso
nombre sur « Dernière analyse », dans le constructeur de Condition comme dans les filtres de la liste des contacts.

⚠️ **La nature et les champs lus d'un appel déjà posé se modifient ENSEMBLE** (`PATCH .../tools/:outilId`,
2026-10-05) : des champs sans nature sont refusés, `integre` exige au moins un champ, `pousse` n'en lit aucun (la
même `refusLecture` qu'à la création), et une nature hors d'un connecteur API est refusée. La cohérence se juge donc
sur la requête, sans lire l'outil avant d'écrire, et `patchConsommateur` fait suivre la liste à la nature dans la
même instruction : vidée sur `pousse`, remplacée sur `integre`, intouchée sans nature (le patch de l'agent de Meta
n'en porte pas). La définition étant partagée, la modifier depuis un agent change ce que lisent tous ses
consommateurs.

⚠️ **Le bac à sable n'appelle pour de vrai qu'un connecteur qui LIT** (`connecteurEssai`,
`src/agent/resolvers/simulation.ts`), par le résolveur de production, donc avec ses gardes et son filtre : c'est le
seul moyen d'éprouver un devis sans conversation réelle (décision de Julien, 2026-10-05). « Qui lit » se juge sur
quatre faits : la requête est un GET (ce qui part sur le réseau, lu sur la REQUÊTE : le `binding` d'un connecteur est
vide) ; l'outil intègre la réponse (« il pousse » est la seule déclaration du client qu'il agit) ; son risque est
resté `read` (il monte avec la méthode et ne redescend jamais : une requête repassée en GET garde des outils
simulés) ; aucune variable ne vient du contact (il n'y en a pas au bac à sable, et `wa_id` y vaudrait
`bac-a-sable`, une valeur inventée). 🔴 Cette règle (`litSansLeContact`) a un second consommateur, le relais de
l'agent de Meta, qui fait partir SANS CONTACT ce qu'elle juge « qui lit » : la durcir ou l'assouplir change les
deux. Le reste est simulé (`connecteurSimule`) : les champs déclarés avec une valeur
d'exemple, et une note qui nomme l'appel par le LIBELLÉ et la méthode de sa requête, jamais par son chemin, qui
part chez le fournisseur du modèle et porte parfois le jeton d'un webhook. Un essai n'écrit ni notre journal
(`JOURNAL_MUET`) ni l'épreuve de la source (`marquerEpreuve` muet, câblé dans `src/index.ts`). Le coût accepté :
un essai consomme du quota chez le client et apparaît dans SES journaux, comme le bouton « Essayer » d'une
requête ; `test_agent` est donc en monde ouvert.

**Deux modèles, deux métiers** : `AGENT_SETUP_MODEL` (l'assistant de construction, sortie structurée
imbriquée, tourne rarement) et `AGENT_MODEL` (le runtime, à chaque message). Le boot REFUSE la clé du Gateway
sans les deux : le repli sur `LLM_MODEL` donnerait à un agent l'identifiant de l'ANALYSE de conversation,
servie en direct par Anthropic, que le Gateway ne connaît pas.

🔴 **Une sortie structurée passe par UN outil imposé, et il part en `tool_choice: 'required'`**
(`GatewayChatClient.completer`). Le Gateway choisit lui-même le fournisseur d'un modèle : il sert `zai/glm-4.7`
depuis Bedrock, qui IGNORE le choix nommé et répond en texte, quand il respecte `required` (mesuré le 2026-10-12).
Le nom ne part que pour désigner un outil parmi plusieurs. Les quatre appelants (assistant de construction, bot
d'aide, récap, traduction) déclarent chacun un seul outil et prennent le PREMIER appel de son nom : un fournisseur
peut en rendre plusieurs.

🔴 **Les moments de l'entretien de construction se reprennent aussi depuis `reponses`.** Le serveur prend les moments
un par un depuis la liste `bascules` ; un modèle les range souvent dans la réponse texte du point, une entrée par
moment (GLM 4.7 à chaque fois, Haiku 4.5 une fois sur deux, mesuré le 2026-10-12). `momentsDesReponses` les reprend,
sur le SEUL tour qui répond à la question des moments et tant que la liste n'a rien tenu : une réponse « d'avance »
ou réécrite ferait sinon naître un moment jamais cité, ou rouvrirait un entretien fini.
🔴 **Un moment ne naît qu'au tour qui les recueille, et la réponse du client à la liste numérotée se lit sans le
modèle.** D'un tour à l'autre, le modèle reformule un moment déjà cité : hors du tour qui les recueille,
`basculesDuTour` écarte ce qui n'apparie rien, et rattache au moment demandé la seule entrée porteuse d'une action ou
d'un moyen. Au tour qui demande l'action du moment N, si le modèle n'a rien rendu (3 fois sur 4 mesuré, Haiku 4.5),
`actionChoisie` lit le numéro ou le mot du choix dans le message du client. Une liste de moments remplie répond au
point qui les recueille, même sans réponse texte (2026-10-12, agent SMATIS : trois fois la même question, un moment
en double).
🔴 **Le numéro se lit dans la liste que le client a VUE** (2026-11-23, entretien de Julien). Le modèle réordonne
parfois les choix ; `actionChoisie` cherche donc le numéro dans la dernière liste numérotée du dernier message de
l'assistant et lit cette ligne par ses mots, et ne retombe sur `CHOIX_ACTION` que si aucune ligne ne porte ce numéro.
Un chiffre est lu s'il ouvre le message (« 1 aussi ») ; plus loin, c'est souvent un nom (« Relance J+3 »), et les mots
décident. Chiffre et mots en désaccord : rien n'est retenu. La consigne demande en plus de recopier la liste telle quelle.
🔴 **Au tour qui recueille les moments, le modèle ne pose pas le point d'après.** Ce point est calculé avant la réponse,
donc sans les moments, et c'était le délai de silence : le modèle sautait les questions d'action, et le délai, répondu
hors de son tour, revenait à la fin. S'il cite des moments, le modèle se tait et la relance du serveur pose l'action du
premier, avec la liste canonique (`consigneDuTour`).
🔴 **La relance d'un point déjà répondu fait confirmer, elle ne repose pas la question** (`questionDeRelance`). Un
point n'est couvert que posé par le serveur ET répondu ; une réponse donnée pendant qu'on parlait d'autre chose est
notée sans être posée. Quand la relance tombe sur un tel point, elle montre la réponse notée (« J'ai déjà noté, pour
<sujet> : … C'est bien ça ? ») : le point passe devant le client, qui corrige une réponse inventée par le modèle, sans
s'entendre reposer une question à laquelle il a répondu. Un seul point par relance : un modèle qui rend toutes les
réponses d'un coup ne couvre toujours rien.
🔴 **La relecture de l'entretien ramène les bornes, elle ne refuse plus l'état** (`lireEtat`). Le serveur écrit
lui-même au-delà de certaines bornes (une réponse d'assistant reçoit la relance, l'annonce d'import et le bloc de fin) ;
refusées, elles rendaient l'entretien vierge, et le tour suivant écrasait le fil en base. Les textes se coupent à leur
borne, les listes gardent leurs premiers éléments (les moments, plafonnés aussi à l'écriture), le fil et ses auteurs
leurs derniers, une action inconnue ou une adresse hors borne s'oublient. Le contenu d'un message relu n'a plus de borne.
🔴 **La console distingue une coupure d'un refus** (`web/components/AgentConstruction.tsx`). Une relecture du fil qui
échoue affiche « Réessayer », jamais un entretien vierge avec ses exemples cliquables : un exemple envoyé ainsi entrait
dans le réglage de l'agent. Un envoi coupé (pas une `ApiError`) relit le fil : reçu par le serveur, sa réponse
s'affiche ; pas reçu, le message revient dans la zone de saisie.
🔴 **Le point des données de la fiche n'existe que si une intégration écrit sur les fiches** (`pointDonneesClient`,
décision de Julien du 2026-11-23). Le contexte de construction porte les intégrations (`integrations` : une boutique
Shopify non coupée, les champs HubSpot importés par clé et libellé, clés `hs_contact_`, `hs_deal_`, `hs_calc_`) ; sans
elles, l'ordre du jour est celui de tous les espaces. Avec, le point `donnees_client` se pose juste après
`connaissance`, et sa question ne nomme QUE ce qui est branché. Il vit hors de `AGENDA`, mais son code est connu du
schéma (`CODES_POINTS`) et de la fusion des réponses (`ORDRE_DES_CODES`), sinon sa réponse serait jetée et la
question reviendrait. ⚠️ Un entretien déjà fini dans un espace qui branche ensuite une intégration rouvre ce seul
point au tour suivant.
🔴 **Sur un oui, c'est le SERVEUR qui pose la lecture de la fiche, et « Enregistrer » l'active** (décision de Julien du
2026-11-23 : une question non suivie d'un outil en place ne sert à rien). Ce point n'a qu'UN juge, le serveur : le oui
ou le non se lit dans le message du client (`ouiOuNon`, sans le modèle, comme `actionChoisie`), et seulement si la
dernière question de l'assistant portait la marque « Répondez oui ou non. » (`MARQUE_OUI_OU_NON`), sinon un « ok
merci » vaudrait oui à une question jamais posée ; ce que le modèle range pour ce point est ignoré, et sans réponse
lisible la question revient. La réponse se cherche dans TOUT le message (`reponseOuiOuNon`) : seul compte ce qui suit la
dernière marque recopiée, coupé aux lignes, aux flèches et aux « ? », et un oui avec un non ne décide rien. Tant que le
point est ouvert, c'est le serveur qui pose sa question, SEULE : elle remplace celles du modèle, dont il ne garde que
l'accusé de réception (`sansSesQuestions`) ; deux questions dans un message, le client répond à l'autre et l'entretien ne
finit jamais. Seul le serveur dit que l'agent est prêt : pendant l'entretien, un message du modèle qui l'annonce
(`annonceUneFin`) part entier, remplacé par `PAS_ENCORE_FINI` et la question du point ouvert.
Agent complet (évolution), un changement annoncé se propose : un message qui annonce une correction (« je corrige », « j'ai ajouté », « cliquez sur « Enregistrer » », `annonceUnChangement`) avec une proposition vide fait redemander UNE fois la proposition au modèle (`consigneDeReparation`) ; s'il ne vient toujours aucun changement, le message est remplacé par `RIEN_A_ENREGISTRER`, jamais laissé prétendre.

Un site nommé sans son adresse fait demander l'adresse (`siteSansAdresse`, `src/agent/setup/couverture.ts`) : au tour où le client répond au point `connaissance`, la question du serveur (`QUESTION_ADRESSE`) remplace celle du modèle, une seule fois par construction (la couverture ne change pas : un client sans site ne tourne pas en rond, un entretien fini ne se rouvre pas) ; l'adresse se lit aussi dans le message du client, nom de domaine nu compris (`adresseDansLeMessage`, un nom de fichier écarté). Une réponse qui renvoie à plus tard ne l'exige pas. Le site retenu fait activer « Chercher dans la base de connaissance » à l'enregistrement (`outilsAActiver`, au tour de fin ou d'import seulement), et l'onglet Base de connaissance active cet outil après tout ajout de fiches, sauf s'il a été désactivé à la main. L'assainissement relit une liste rendue en texte (`bascules`, `reponses`) et retire une `connaissanceUrl` qui n'est pas une adresse (`https://` ajouté à un domaine nu) : ce sont des tours qui se perdaient en 422. Une condition sur les heures d'ouverture (`parleDesHoraires`) ajoute au bloc de fin l'étape qui dit où régler horaires et passage de main.
🔴 **« Quand passer la main » est la description de l'outil `escalader`, plus un champ de fiche** (2026-11-25) : le
prompt ne lit plus `reglesTransfert`, resté dans la fiche et ignoré. L'entretien transforme la règle que le modèle
propose en outil posé et activé (`outilPasserLaMain`, sauf « jamais », et jamais chez un agent qui qualifie avant de
transférer, que le camp refuserait) ; `update_agent` l'écrit par `reglerPasserLaMain` (description avant activation,
fiche avant outil). La consigne ne promet un transfert que si l'agent a un chemin vers l'équipe (`peutPasserLaMain` :
un outil d'un camp, ou une règle d'arrêt vers un humain).
🔴 **La proposition survit au tour qui l'a produite** (`en-attente.ts`) : gardée avec l'entretien (`enAttente`), elle
revient à la relecture (`GET /setup`), RECALCULÉE contre l'agent actuel (une ligne déjà enregistrée n'y est plus), par
la même construction que le tour (`rendreProposition`). « Enregistrer » et « Tout jeter » l'oublient
(`DELETE /setup/proposition`), sinon une ligne jetée reviendrait. Un tour sans proposition garde la précédente. Sur un oui, l'entretien fini, le serveur met dans la
proposition l'outil `lire_contact` avec des mots qu'il écrit lui-même (`outilLireFiche`) : UN outil généraliste, qui rend
toute la fiche, et une description qui sert de CARTE (quand l'appeler, où regarder : `shopify_lien_suivi` et
`expediee_le` pour une livraison, chaque champ HubSpot par sa clé et son libellé), plus un « ne pas utiliser » qui
interdit d'inventer. Ce que le modèle avait proposé pour cet outil est remplacé. Le serveur en demande l'activation
(`outilsAActiver`) : une ligne `outil.lire_contact.actif` du diff, même quand ses mots sont déjà les bons, qui se garde
ou se jette et ne se réécrit pas. C'est la SEULE exception à « tout outil ajouté par l'assistant naît inactif »
(`appliquerProposition`, `web/lib/api-agent-setup.ts`) : un outil en lecture seule, que le client vient de relire.
🔴 **« Enregistrer et activer » enchaîne deux gestes qui existaient déjà, dans cet ordre** (2026-11-24, console seule) :
l'enregistrement de la proposition (`onApplique`, le chemin de « Enregistrer »), puis, s'il a réussi, l'activation de
l'en-tête (`changerStatut('active')`, `web/app/agents/page.tsx`), qui juge donc la fiche ENREGISTRÉE ; son refus 422 pose
ses manques dans l'encadré « Suite » et ne défait pas l'enregistrement. Le bouton n'existe que pour un agent pas encore
actif ; il est alors le geste principal, « Enregistrer » le secondaire.
🔴 **Le lien de suivi du dernier colis s'écrit sur la fiche** (`lienDeSuiviAuMieux`, `src/shopify/traitement.ts`).
À chaque `fulfillments/create`, AVANT `servir` (qui s'arrête tout de suite sans ligne allumée), pause comprise, le
`tracking_url` lu BRUT (une adresse http(s) entière, jamais coupée à la borne d'une variable) va dans le champ
`shopify_lien_suivi` (type `url`, déclaré au premier lien) de la fiche du téléphone de l'expédition, si elle existe :
jamais une fiche créée pour l'écrire. Par `ecrireChampsFiche`, qui n'émet aucun événement d'automation. Au mieux : une
panne se journalise (`shopify_lien_suivi_en_echec`) et ne coûte pas le message d'expédition.

🔴 **Le site donné pendant l'entretien s'importe en TÂCHE DE FOND** (décision de Julien, 2026-10-12). Au tour où
l'adresse retenue change, la route lance `importerLeSiteDeLEntretien` sans l'attendre (un parcours prend jusqu'à 30 s),
journalise son issue (`agent_setup_import_site`) et l'annonce dans le message. Elle passe par `apercuSite` puis
`importerSite`, donc par les gardes de l'onglet (adresse publique, même origine, plafond, échéance). ⚠️ Rien n'est relu
si une fiche vient déjà de ce site : relire une adresse remplace ses fiches, corrections comprises. ⚠️ Lancée dans
le process de l'API, elle se perd si l'API redémarre pendant le parcours : l'adresse reste dans le champ de l'onglet,
pré-rempli par `/setup/suggestions`, et l'import s'y relance d'un geste.

🔴 **Le scénario d'un moment se choisit dans l'entretien, et sa cible vient de la liste RÉELLE** (décision de Julien,
2026-10-12, `src/agent/setup/scenarios.ts`). Le tour POST lit les scénarios en ligne de l'espace (dépendance
`scenariosEnLigne`, `listResume` filtré sur un graphe non vide, la règle `estEnLigne` du sélecteur de l'onglet Outils ;
pas dans `etatCourant`, que l'ouverture de l'onglet appelle aussi), et `etatCourant` porte le `workflowId` des outils
`lancer_scenario` de l'agent. La question du moyen d'un moment « scénario » les liste par leur nom (quinze au plus, et
toujours « ou décrivez »). Au tour qui la pose, un scénario NOMMÉ par le client (`scenarioDuMoyen`, en mots entiers :
nom exact normalisé, sinon le nom contenu dans la réponse, le plus englobant si plusieurs, sinon pour une réponse d'au
moins quatre caractères un seul nom qui la contient ; deux candidats = aucun) devient le moyen sous son nom exact,
parce que le modèle le paraphrase. Un scénario nommé dans le message ne vaut que pour le moment sur lequel porte le tour
(son action ou son moyen), pour un moment dont le modèle rend un moyen qui désigne le MÊME scénario (un changement
d'avis), ou pour le seul moment « scénario » qui n'en a encore jamais eu ; sinon, un moyen qui désignait déjà un
scénario est rétabli si le modèle le reformule. ⚠️ Le message brut du client ne devient jamais un moyen : il partirait
dans la consigne du tour, hors du bloc de données ; au second passage du point sans moyen noté, un marqueur fixe
(`MOYEN_DECRIT_PAR_LE_CLIENT`) ferme le point et ne désigne aucun scénario. Hors entretien, à chaque tour comme le diff, `scenariosDesMoments` rapproche chaque
moment « scénario » et écarte ceux que l'agent vise déjà ; chacun devient une ligne `scenario.<workflowId>` dont le
texte est la SITUATION (`situationDuMoment`), et `proposition.scenarios` porte la cible. La console
(`appliquerProposition`) pose l'outil par `POST .../tools` avec `cible: { workflowId }`, un nom `lancer_<nom>` suffixé
s'il est pris (`nomLibre`), puis la consigne de l'onglet Outils (`TEXTES_AGENT_PAR_TYPE.scenario`) complétée de la
situation gardée. ⚠️ Une ligne jetée, ou absente, ne pose rien. ⚠️ L'outil naît éteint ET sans autonomie (action
irréversible) : le bloc « Pour finir » dit les deux gestes, sans lesquels l'agent ne lance jamais le scénario.

**Le catalogue proposé au client** est une liste CHOISIE (`src/agent/modeles.ts`), intersectée avec le
catalogue réel du Gateway et tarifée en direct. Deux critères pour y entrer : le modèle sait **appeler des
outils** (sinon il n'a pas une réponse dégradée, il en a une INVENTÉE) et il parle correctement français.

---

## 5. Données et multi-tenant

### 🔴 L'isolation entre clients est en CODE, pas en base

Le rôle de l'application (`mba_admin`) possède les tables : **la RLS serait contournée**. Le filtrage
`tenant_id = $1` sur CHAQUE requête est donc le SEUL contrôle.

`scopeTenant` (`src/http/scope.ts`) est la RÈGLE de ce contrôle pour toutes les routes `:tenantId` de la
console, et elle **ÉCHOUE FERMÉ** : sans `req.auth`, elle refuse au lieu de rendre le tenant pris dans l'URL.
Un garde-fou de `buildServer` couvre les modules à routes `:tenantId`, tenu par `tests/scope-tenant.test.ts`.
Sa couverture est **dérivée** du registre des modules de routes (`modulesDeRoutes`, `src/server.ts`), où
chaque module déclare sa classe d'accès : il n'y a aucune liste de modules à tenir à jour.

🔴 **LA RÈGLE S'APPLIQUE AU MONTAGE, JAMAIS DANS UN HANDLER** (lot 3 de l'audit ponytail, 2026-09-26). `entree`
(`src/server.ts`) monte chaque module déclaré `acces: 'tenant'` par `monterAvecEtapeEspace`, qui ajoute l'étape
`etapeEspace` EN DERNIER à la chaîne `preHandler` de chacune de ses routes `:tenantId` : après la garde
d'authentification (qui pose `req.auth`), après la garde de rôle et le plafond coûteux, donc exactement là où
se trouvait la première instruction du handler. Elle refuse en 403 `{ error: 'tenant interdit' }`. Le handler
lit l'espace par `espaceVerifie(req)`, qui **LÈVE** si l'étape n'a pas tourné : une route oubliée rend un 500
opaque, jamais un espace non vérifié. Trois choses à savoir :
- **le critère est la CLASSE du module, puis le chemin.** Les modules `session-ops` (`/ops/credits/:tenantId`)
  portent aussi des `:tenantId`, sans session d'espace : ils ne passent pas par le poseur, leur autorité est la
  session d'exploitation ;
- **les routes d'un module `tenant` SANS `:tenantId` ne reçoivent pas l'étape** : les trois routes de campagne
  adressées par `:campaignId` s'isolent par `req.auth.tenantId` et le filtre du store, et `/m/:fichier` est
  publique ;
- **un `addHook('preHandler')` de contexte ne convient pas** : il tourne AVANT les gardes de route, donc sans
  `req.auth`, et refuserait toute la console. Et le poseur construit toujours une NOUVELLE chaîne : celle d'un
  module est souvent partagée (`requireAdmin` est un seul tableau), un `push` y empilerait l'étape.

Un test qui monte un module à la main passe par `monterAvecEtapeEspace`, comme la production, jamais par un
contournement dans `src/`. La preuve se lit sur le serveur CONSTRUIT (`tests/serveur-sonde.ts` monte le vrai
registre avec les vraies gardes, sans base) : `tests/scope-tenant.test.ts` exige que chaque route `:tenantId`
d'un module `tenant` finisse par l'étape, une seule fois et derrière au moins une garde, qu'aucune autre ne la
porte, et qu'une session d'un autre espace y soit refusée avant le handler, sans un seul appel de dépendance.

### Identité d'un contact : un numéro OU un BSUID

`src/crm/identity.ts` : `waIdOf(phone, bsuid)` est la clé de routage WhatsApp, `classifyWaId(waId)` la lit à
l'envers (7 à 15 chiffres -> numéro, sinon BSUID). `contacts` porte `phone_e164` **ou** `bsuid`, contrainte
« au moins un », deux index uniques partiels.

⚠️ **Trois formats coexistent et se confondent facilement** : le fil porte un `wa_id` SANS `+`
(`33612345678`), la fiche un E.164 (`+33612345678`), et le cache de joignabilité RCS a pour clé l'E.164. La
correspondance passe par le prédicat partagé `MATCH_BY_WAID_SQL`, jamais par une égalité directe.

⚠️ **Il n'y a PAS de colonne `contacts.email`, délibérément** : l'adresse vit dans le jsonb `contacts.fields`, sous une
clé que le client nomme lui-même (« email », « mail »...), et l'étage e-mail d'une campagne désigne cette clé
(`campaign_etages.email_champ`). Une colonne créerait une seconde vérité, vide, que la campagne lirait.

⚠️ **Le cache de joignabilité RCS est écrit par le RAPPORT DE LIVRAISON**, smsmode ne sachant pas la dire avant
l'envoi : un échec définitif y pose « injoignable », une livraison « joignable », pour l'agent qui a envoyé et
toujours en E.164 (`traiterRapportRcs`, `src/rcs/rapport-livraison.ts`). `envoyerRcsLibre` le lit directement
pour une MACHINE seulement (l'opérateur de l'Inbox n'y est pas soumis), et un « injoignable » plus vieux que
`TTL_MS` ne refuse plus rien.

⚠️ **La règle d'AFFICHAGE « numéro sinon BSUID » n'est PAS factorisée** : elle est réécrite à la main dans
`web/lib/api.ts` (`contactIdentity`, le seul vivant), `src/api/sends-build.ts` et `src/campaign/build.ts`.
Chantier ouvert, pas un acquis.

### Les tables, par domaine

Les colonnes citées sont celles dont le comportement dépend. La forme complète se lit dans `db/migrations/`.

**Comptes et accès**

- `tenants` (`status` ∈ trial | active | locked, `public_code` : le code d'espace, racine des identifiants publics de
  l'API, AFFICHÉ depuis le 2026-11-19 dans le menu du compte, `/ops` et les alertes Telegram ; tout affichage passe
  par `codeDEspace`, qui retombe sur `deriveTenantCode(id)` quand la colonne est vide ; 🔴 un repère, aucune route ne
  l'accepte à la place d'un `tenantId`), `users` (`role` ∈ **admin | manager |
  agent**), `identities` (le mot de passe vit sur l'ADRESSE, pas sur le compte : « une adresse = UN mot de
  passe » est exprimé par la structure ; le SECOND FACTEUR y vit aussi, migration 0182 : `mfa_secret_enc`,
  `mfa_active_le`, `mfa_dernier_pas`, `mfa_secret_attente_enc`), `mfa_codes_secours` (empreintes SHA-256 des
  codes de secours d'une identité, `utilise_le`, cascade sur l'identité), `auth_tokens` (invite | reset,
  `token_hash` sha256, consommation atomique dans le `update ... returning`).
- `espaces_supprimes` (0219) : une ligne par espace supprimé depuis `/ops` (§ 10), SANS clé étrangère (l'espace n'existe
  plus) ; elle sert aussi de pierre tombale aux jobs de file de cet espace.
- ⚠️ **Trois rôles, et DEUX niveaux de droits.** Un `agent` n'a que l'Inbox. Un `manager` y ajoute les écrans
  de CONFORMITÉ (Sécurité : accueil, Consentement, IA, Audit trails, Journal des erreurs), qu'il CONSULTE, et
  il affecte les conversations. Il RÈGLE une seule chose : `tenant_settings.agents_peuvent_prendre`, la seule
  écriture du module de réglages montée sous `gardeEncadrement` (`/settings/agents-peuvent-prendre`) ; l'écran
  Paramètres ne lui montre que cette section. Tout le reste est `admin`.
  ⚠️ Le sélecteur d'affectation lit `GET /conversations/membres-affectables` (encadrement), PAS `GET /users`
  (admin) : avec la seconde, un manager avait un menu vide.
- `groupes` et `groupe_membres` (0334, fonction d'offre `groupes` : Business et Entreprise) : les groupes de l'Inbox,
  leur `regle` ∈ **aucune | hasard | tour_de_role**, et leurs membres (`poids` 0 à 100 pour le tirage, ne compte que pour
  un agent ; `derniere_reception_le` pour le tour de rôle). Nom unique par espace à la casse et aux blancs près
  (`groupes_nom_unique`). 🔴 Un membre n'entre dans un groupe que si le groupe ET le membre sont de l'espace, vérifiés
  dans la même requête (`PgGroupesStore.poserMembre`) : `groupe_membres.tenant_id` n'est tenu par aucune clé composite.
  Routes `/groupes` aux admins (`gardeAdmin`), outils MCP au nom de la personne (`src/mcp/outils-groupes.ts`).
- 🔴 **Une conversation va à une personne OU à un groupe OU à personne** : `conversations.assigned_group` (0334, `on
  delete set null`, supprimer un groupe rend ses conversations au pot commun) et `conversations_cible_unique_check`
  (`assigned_to is null or assigned_group is null`). Tout écrivain de `assigned_to` vide `assigned_group` dans la même
  instruction, sinon la contrainte le refuse en 23514. Index partiels `conversations_assigned_group_idx` (0337,
  `assigned_group is not null`, mot pour mot dans les requêtes qu'il sert) et `conversation_evenements_groupe_idx` (0338,
  sans lui supprimer un groupe parcourrait toute la table des événements). `conversation_evenements` est altérée par sa
  propre migration (0335) : jamais deux verrous forts tenus ensemble sur les deux tables chaudes.
  `tests/affectation-exclusive.test.ts` lit chaque instruction SQL de `src/` qui pose `assigned_to` et exige qu'elle
  nomme `assigned_group` (pour le vider, ou pour l'exiger vide) : la contrainte n'existe pas dans un faux magasin.
- 🔴 **L'ENVOI À UN GROUPE EST UN SEUL CHEMIN** : `PgInboxStore.envoyerAuGroupe`, pour le menu de l'Inbox (`PATCH
  .../assignee` avec `{ groupe }`), le bloc de scénario (`data.groupeA`, exclusif avec `assigneA` ; le moteur fait gagner
  le groupe si un graphe portait les deux) et Claude (`assign_conversation` avec `group_id`). Une transaction : la
  ligne du groupe `for update` (deux envois simultanés au même groupe se suivent, donc vont à deux agents), la
  conversation `for no key update`, les candidats (rôle effectif `agent`, actifs, déjà connectés, membres), le choix
  par `choisirDestinataire` (`src/inbox/distribution.ts`, pur : hasard pondéré dans un ordre stable, tour de rôle sur
  `derniere_reception_le` puis `entre_le` puis l'identifiant), puis l'écriture exclusive et son événement (`assignee`
  avec `groupe_id`, ou `affectee_groupe` quand le groupe garde). Sans candidat, le groupe garde ; un groupe inconnu
  rend `groupe_inconnu` et n'écrit rien. Une campagne ne prend pas une conversation qu'un groupe garde
  (`assignerSiLibre`, `campagneAssignanteDuContact` : `assigned_group is null`).
- 🔴 **LES RÈGLES D'AFFECTATION SONT PURES ET UNIQUES** (`src/inbox/assignment.ts`) : `voit`, `peutEcrire`,
  `peutPrendre`, `peutReaffecter`, `cibleAutorisee`, sur une `PorteeActeur` (rôle effectif, groupes et collègues de
  l'acteur, règles de l'espace) que `PgInboxStore.porteeDe` lit en une requête. Les routes d'écriture, la liste (ses
  drapeaux `peutAffecter`, `peutPrendre`, `peutEcrire` par conversation), `membres-affectables` (filtrés par
  `cibleAutorisee`) et la carte HubSpot les appellent ; la console ne fait que suivre les drapeaux. Les deux règles de
  réaffectation (`agents_peuvent_reaffecter`, `managers_hors_groupes`, 0334) se lisent et s'écrivent par
  `GET` et `PATCH /tenants/:tenantId/regles-affectation` (module des groupes : admins, fonction `groupes`, journal
  `settings.regles_affectation`) et par `get_inbox_settings` / `update_inbox_settings` (refusées en Pro), comme les
  quatre règles de visibilité (`visibilite_agents`, `visibilite_agents_non_affectees`, `visibilite_managers`,
  `visibilite_managers_non_affectees`, 0334 ; côté Claude `agents_see`, `agents_see_unassigned`, `managers_see`,
  `managers_see_unassigned`). Leurs défauts (`REGLES_PAR_DEFAUT`) sont le comportement d'avant les groupes.
- 🔴 **UNE CONVERSATION INVISIBLE EST UNE CONVERSATION INCONNUE** (visibilité par rôle, lot 4 des groupes). `voit` a
  deux jumelles SQL dans `src/inbox/assignment.ts` : `visibiliteSql` (ce que l'acteur voit : la liste, les compteurs
  du menu, « À traiter ») et `ecritureSql` (ce qu'il voit ET peut écrire : le panneau Détail et le badge des
  non-lus). `tests/integration/inbox-visibilite.integration.test.ts` les tient égales à `voit` et `peutEcrire`,
  conversation par conversation, sur une table de cas. Chaque route `:conversationId` de l'Inbox passe par
  `etapeVisibilite` (`src/http/inbox.ts`), posée EN DERNIER par un `onRoute` limité au module, après `etapeEspace`
  et `etapeOffre` : invisible = 404 « conversation inconnue », comme une conversation d'un autre espace ; un admin
  passe sans lecture. `tests/inbox-visibilite-routes.test.ts` liste ces routes depuis Fastify (une route ajoutée y
  entre seule) et `tests/scope-tenant.test.ts` n'admet cette étape finale que sur elles. Les lignes du menu de gauche
  (`parMembre`, `parGroupe`) et `voitNonAffectees` suivent `lignesVisibles`. Les compteurs sont gardés 5 s PAR
  ACTEUR (`cleActeur`, invalidés par préfixe d'espace ; les admins, qui voient tout, partagent une entrée), la portée
  aussi, par acteur toujours : une règle changée ou un membre retiré d'un groupe mord en 5 s au plus sur les accès, 10 s
  sur les compteurs. Un identifiant de conversation que `estUuid` refuse rend 404 à qui n'est pas admin : Postgres
  lirait la forme sans tirets ou entre accolades comme le même uuid. Les outils MCP agissent en administrateur, la
  visibilité ne les concerne pas.
  🔴 **La liste est UNE, et trois choses en dérivent** : `ECRANS_ENCADREMENT` / `accesAutorise`
  (`web/lib/nav.ts`) servent la garde d'accès de la console, le FILTRAGE du menu, et la carte du bot d'aide.
  Côté serveur, la garde correspondante est `requireEncadrement` (`src/server.ts`). Les deux moitiés doivent
  bouger ensemble : une garde serveur qui nomme un rôle sans que la console y mène n'est pas une capacité,
  c'est une promesse, et c'est exactement ce que la revue du chantier 6 a trouvé.
  ⚠️ **Le reste des prérogatives d'un manager n'est pas décidé** (campagnes, contacts, scénarios, réglages) :
  ça se décide écriture par écriture, cf. `todo.md`.
- `oauth_autorisations` et `oauth_codes` (0204) : une autorisation par PASSAGE dans le consentement, pour UN espace
  et une personne admin (`tenant_id` et `user_id` en cascade : supprimer le compte révoque). Elle porte UNE paire de
  jetons vivante, remplacée à chaque renouvellement : `acces_hash` (1 h), `refresh_hash`, `refresh_precedent_hash`
  (le précédent, qui reconnaît un rejeu), `refresh_expire_le` (30 jours sans usage), `refresh_max_le` (90 jours, fixé
  au premier échange), `revoque_le`. `client_id` est borné par un CHECK de FORME (une adresse `https` ou `mcl_` et 32
  caractères, 0227) et `scopes` à `mcp:read` et `mcp:write`. `client_nom`, `client_marque` et `client_hote` (0227)
  gardent le client affiché d'un client non épinglé, pour les applications autorisées. `oauth_clients` (0227) : les
  clients ENREGISTRÉS par `POST /oauth/register`, anonymes, sans secret. Un code (60 s, usage unique) garde son défi PKCE et son adresse de retour. Seules des
  empreintes SHA-256 y entrent ; le rôle et la désactivation ne sont PAS recopiés, ils se relisent dans `users`. Ce
  qu'une application crée sous une autorisation (clé d'API, adresse de webhook) lui est rattaché (0282) et meurt avec sa
  révocation par un admin ; la purge (30 jours après la fin) épargne une autorisation dont une création vit encore
  (§ Ce qu'une application connectée crée meurt avec sa révocation).
- 🔴 **La connexion multi-espace est en deux temps.** Un seul espace -> session directe. Plusieurs -> le
  serveur rend la LISTE et un jeton de CHOIX, jamais une session. Ce jeton ne peut pas tenir lieu de session
  (pas de `tenantId` ni de `role` à la racine, `kind` vérifié) et il PORTE la liste signée des espaces
  autorisés : sans elle, présenter un jeton légitime avec l'identifiant d'un espace quelconque suffirait à y
  entrer.

**Contacts**

- `contacts` : `fields jsonb` (merge qui n'écrase jamais une clé absente), `tags text[]`, opt-in tracé,
  `deleted_at` (soft delete, index partiel), `anonymized_at`, `blocked_at`.
- 🔴 **Le risque de désengagement vit SUR LA FICHE** (migration 0178, lot 7 de l'API publique) :
  `risque_niveau`, `risque_score`, `risque_raisons`, `risque_calcule_le`, nuls tant que la fiche n'a jamais été
  calculée (les raisons valent alors un tableau vide). La cohérence est un CHECK en base : `inconnu` n'a jamais
  de score, et un niveau ne va jamais sans sa date. Le SEUL écrivain est le balayage de nuit (§ 6). La grille
  (points, seuils, niveaux, codes) vit dans `src/engagement/risque.ts`, en règles PURES, et sa justification
  dans la spec (`docs/superpowers/specs/2026-09-24-api-publique-coherente-design.md` § 19) : elle n'est pas
  recopiée ici. Trois lecteurs : la fiche de l'API publique (`engagementRisk`), la ligne de la console
  (`ContactRow.risque`, dont chaque `select` nomme `COLONNES_RISQUE`) et le filtre de la liste.
- 🔴 **`risque_calcule_le` veut dire « à ce niveau DEPUIS le », pas « calculé le »** (2026-09-25). Le balayage
  ne réécrit QUE les fiches dont la valeur change (garde `is distinct from` sur le niveau, le score et les
  raisons, dans `PgRisqueStore.ecrire`) : réécrire chaque nuit toutes les fiches évaluées produisait une version
  morte par fiche et par nuit dans la table du chemin chaud. La date ne bouge qu'au changement de NIVEAU ; un
  score ou des raisons qui changent au même niveau sont réécrits sans elle. La console dit « depuis le », l'API
  le dit de `computedAt`. C'est aussi la trace que lit le plafond du jour du déclencheur « risque élevé » (§ 6).
- ⚠️ **L'index du risque `contacts_tenant_risque_idx` ne sert PAS la lecture des fiches à réévaluer**, contrairement
  à ce que dit le commentaire de la migration 0178 : `risque_niveau is not null` n'y est qu'une branche d'un OU
  dont une autre est un `exists`, et aucun index ne sert la condition entière (la requête parcourt les fiches de
  l'espace). Il sert le filtre par niveau et le compte du plafond du jour, deux égalités nues. Une migration
  appliquée ne se réécrit pas : la correction vit dans `PgRisqueStore.contactsAEvaluer` et ici.
- 🔴 **Le filtre par niveau de risque se REFUSE au lieu de s'ignorer**, comme les filtres de la dernière analyse
  (ci-dessous) : ce sont les deux seuls. Une valeur hors des quatre niveaux lève `FiltreContactInvalide` dans
  `buildContactFilters`, et son `statusCode` la fait rendre en 400 par le gestionnaire d'erreurs, sur toute route
  qui lit des filtres, sans que la route ait à le traiter. Ignorée, elle ne poserait aucune clause, et « risque
  élevé » rendrait tout l'espace à une campagne. ⚠️ Son prédicat est une égalité NUE, `risque_niveau = $n`, derrière `tenant_id = $1 and deleted_at
  is null` : c'est le contrat de l'index partiel `contacts_tenant_risque_idx (tenant_id, risque_niveau) where
  deleted_at is null`, et `tests/contact-where.test.ts` relit la migration pour le tenir. Une fiche jamais
  calculée n'est dans aucun niveau, `inconnu` compris : `inconnu` est un calcul qui n'a rien pu observer.
  ⚠️ La console ne PROPOSE ce filtre que si l'API a montré qu'elle le connaît (une ligne de `/contacts` porte la
  clé `risque`, `apiConnaitLeRisque`) : une API qui ne le connaît pas l'ignorerait, et « élevé » rendrait tout
  l'espace. Un filtre déjà posé reste affiché.
- 🔴 **La dernière analyse vit SUR LA FICHE** (colonnes `analyse_*`, migration 0196, chantier « Tout sur la
  fiche », spec `docs/superpowers/specs/2026-09-30-fiche-unique-design.md`). Son SEUL écrivain est
  `PgConversationAnalysisStore.save`, dans la transaction de l'analyse, et `tests/fiche-analyse-ecrivains.test.ts`
  le tient. Règle de la plus récente : une analyse n'écrase la copie que si sa borne de fenêtre est postérieure ou
  égale (`analyse_fenetre_fin`), l'ancienne copie lue `for update`. La copie est entière ou absente (CHECK de
  cohérence) et survit à l'effacement de la conversation, sauf `analyse_conversation_id`, qui retombe à `null` ;
  le résumé, lui, part avec la conversation (il suit `analyse_conversation_id` quand la copie existe). Aucune
  reprise de l'historique : une fiche se remplit à sa prochaine analyse. Le risque lit la copie, et retombe sur
  les conversations pour une fiche qui n'en a pas.
- 🔴 **Hors de la console, quatre lecteurs de la copie, et le résumé n'en suit que deux.** L'API publique rend
  `lastAnalysis` SANS résumé (décision 15 de la spec : il reprend les propos du client), lecture seule, la clé
  étant écartée par les schémas d'écriture. Le MCP rend `last_analysis` AVEC le résumé de la même analyse, en UNE
  requête par page (`PgContactStore.analysesEtResumes`, l'espace filtré sur les deux tables). L'outil
  `mba_lire_contact` de l'agent IA rend `derniere_analyse` et `resume` par `analyseEtResumeParWaId`, pour le
  contact du TOUR seulement, une dépendance REQUISE du résolveur et HORS de `projectionPourTiers` : les
  connecteurs, qui reçoivent cette projection, ne voient rien de plus. Il rend aussi, depuis le 2026-11-23, les
  achats Shopify du même contact (`lireAchatsShopify`, dépendance requise, la lecture de l'onglet Shopify de la fiche,
  `achatsDuContact`), réduits par `achatsPourLeModele` aux commandes récentes (paiement, montant, produits, expédition)
  et à leur nombre : ni attribution, ni chiffre rapporté, ni paniers, et aucune clé sans boutique. Une lecture ratée
  rend `shopify_indisponible` avec le reste de la fiche. Les signaux lisent ses huit valeurs avec
  la fiche (`COLONNES_FICHE`, aucune requête de plus) et les envoient avec CHAQUE signal (`attributsRelus`) : un
  signal d'analyse rejoué après une analyse plus récente ne réécrit donc pas un état périmé chez l'outil.
- 🔴 **La liste unique des champs de la fiche est `src/crm/champs-fiche.ts`** : les données envoyées d'un
  connecteur (origine `fiche`), les filtres de contacts, le ciblage d'une campagne et le bloc Condition la
  lisent, la console la reçoit de `GET /tenants/:t/champs-fiche` (admin, comme `/user-fields`, qui n'est PAS
  enrichie : les variables de message ne reçoivent jamais l'analyse). Ses clés sont réservées : ni la
  bibliothèque de champs, ni l'import CSV, ni l'API, ni un formulaire Flow ne peuvent en faire un champ perso
  (`estCleReservee`, ensemble séparé de `SYSTEM_FIELD_KEYS`), `nom` et `wa_id` exceptés pour un formulaire.
- 🔴 **Les filtres de la dernière analyse passent par `fieldFilters`**, jamais par un membre neuf de
  `ContactFilters` : un serveur plus ancien ignorerait ce membre, et l'audience deviendrait l'espace entier. Une
  clé d'analyse va à SA colonne par la carte fermée de `src/crm/filtre-fiche.ts` (seule source des noms de
  colonne du SQL), avec les opérateurs de son type (`in`, `gte`, `lte`, `is_true`, `is_false`,
  `newer_than_days`, plus `empty`/`not_empty`) ; le sujet ne se filtre pas. Une valeur ou un opérateur invalide
  lève `FiltreContactInvalide` (400), et `parseFilters` normalise HORS du `try` qui décode le JSON, sans quoi le
  refus deviendrait « aucun filtre ». Un filtre qui n'a pas traversé la validation pose `false`, jamais l'absence
  de clause. `null` ne satisfait aucune comparaison et seul `empty` le retient ; une note de 0 est une mesure.
  Le bloc Condition applique la MÊME sémantique (`evaluerFiltreFiche`) sur `EvalContext.analyse`, membre séparé
  de `fields` (la fonction JS d'un scénario reçoit `fields`), rempli par `getContactStateByWaId` ; la parité
  avec le SQL est tenue contre une vraie base (`tests/integration/filtre-fiche.integration.test.ts`). La console
  ne propose ces filtres que si `champs-fiche` répond, et `filtresRepris` garde leurs opérateurs.
- 🔴 **Les critères de segment passent eux aussi par `fieldFilters`** (spec
  `docs/superpowers/specs/2026-10-31-segments-commandes-pays-activite-design.md`) : six clés réservées
  (`segment_commandes`, `segment_depense`, `segment_derniere_commande`, `segment_actif`, `segment_inactif`,
  `segment_pays`, `estCleReservee` les refuse à un champ perso), l'opérateur `segment` et une valeur JSON (une plage
  `{min, max, jours}`, un nombre de jours, une liste de pays ISO). `lireSegment` la valide et la ramène à sa forme
  canonique, ou lève `FiltreContactInvalide` : plage vide, minimum au-dessus du maximum, « au moins 0 » sans maximum
  pour le nombre de commandes et la dépense, borne hors de `BORNES_SEGMENTS`, pays sans indicatif ; une liste de plus de
  `MAX_FIELD_FILTERS` qui porte un segment est refusée au lieu d'être tronquée. `clauseSegment` (`src/crm/segments.ts`)
  pose des sous-requêtes non corrélées (`id in` pour un minimum, `id not in` pour un maximum seul, qui garde les
  contacts sans commande), chacune avec `o.tenant_id = $1` ; une valeur illisible pose `false`. Les commandes se
  comptent toutes devises, la dépense ne somme que la devise de la boutique actuelle ; « inactif » retient les fiches
  jamais actives, « actif » non ; le pays est un `or` de préfixes E.164 (`libphonenumber-js`), et un pays qui partage
  son indicatif sans en être le pays principal (`paysPrincipalDe` : CA, PR, JE, KZ) est refusé en nommant celui qui le
  cible, puisque le numéro ne les distingue pas. La console ne propose ces critères que si `GET .../contacts/segments` répond
  (`FiltresAchatsActivite` pour l'activité), et les critères de commande que si l'espace a une boutique, dans le volet
  repliable `FiltresShopify` (spec du 2026-11-21) ; un critère déjà posé reste visible dans les deux. Chacun reçoit tous
  les critères de segment et ne remplace que les siens. L'onglet « Shopify » de l'audience d'une campagne
  (`SourceAudience` `shopify`) est la liste de contacts, ce volet ouvert : `audienceParListe` (`web/lib/audience.ts`)
  décide du chargement et du compte pour `crm` et `shopify`, la création ne lit que filtres et sélection. L'outil MCP
  refuse un critère de commande sans boutique, puisque « au plus 0 commande » y viserait tout l'espace. « A écrit »
  (`segment_reponse`) et « a cliqué » (`segment_clic`, segments Shopify enrichis, lot 7c) lisent `derniere_reponse_le` et
  `dernier_clic_le` (0312), un nombre de jours chacun, sans boutique ; 🔴 « a cliqué sans jamais écrire »
  (`segment_clic_sans_reponse`) exige `derniere_reponse_le is null`, jamais « rien depuis N jours ». Les réponses ne sont
  complètes que depuis `REPONSES_COMPLETES_DEPUIS` (avant, 0312 n'a lu que les messages encore conservés) : la console
  le dit sous le critère, l'outil par `reply_complete_since` pour les deux critères qui lisent la réponse ; les clics,
  conservés `TRACKED_CLICKS_RETENTION_DAYS`, le sont depuis leur début. La console ne les offre que sur
  `reponsesCompletesDepuis` de `GET .../contacts/segments`.
- 🔴 **Les segments enregistrés gardent des FILTRES, jamais une liste de contacts** (spec
  `docs/superpowers/specs/2026-12-01-segments-enregistres-design.md`). Table `segments_enregistres` (migration 0333) :
  l'objet `ContactFilters` en JSON sous un nom, partagé par l'espace, unique par espace sans tenir compte de la casse
  (index `segments_enregistres_nom_idx` sur `(tenant_id, lower(nom))`), `MAX_SEGMENTS_PAR_ESPACE` compté sous un verrou
  consultatif par espace (`src/crm/segments-enregistres.pg.ts`). Routes `GET|POST /tenants/:tenantId/contacts/segments-enregistres`
  et `PATCH|DELETE .../:id`, garde admin comme le mini-CRM (`src/http/segments-enregistres.ts`). 🔴 Les filtres passent par
  `normalizeContactFilters` à l'écriture ET à la lecture, et des filtres vides viseraient tout l'espace, donc : refus
  d'un jeu qui ne sélectionne personne de précis (`filtresQuiSelectionnent`, `web/lib/partage/contact-filters.ts`, le
  MÊME prédicat que la cible d'un outil MCP : une exclusion seule ne compte pas) ; refus d'un critère que l'analyseur
  jetterait (`criteresPerdus` : clé inconnue de ce serveur, valeur non reconnue, filtres de champ perdus), parce que
  relu sans lui le segment s'élargirait en silence ; à la lecture, ces deux cas rendent le segment `illisible` sans ses
  filtres, et la console ne l'applique pas. Le composant `SegmentsEnregistres`, en tête de `ContactFilterPanel`, sert
  donc le mini-CRM et l'audience d'une campagne ; appliquer REMPLACE les filtres posés, et il se cache si la route ne
  répond pas. Une campagne ne garde pas le segment : elle garde ses filtres et fige sa liste à la création.
  Les routes et les outils de Claude (B10, livraison 7g-5, `src/mcp/outils-segments.ts`) passent par les MÊMES gestes,
  extraits des handlers : `creerSegment`, `modifierSegment`, `supprimerSegment` rendent une issue que chaque porte traduit
  (un statut et `{ error }`, un refus d'outil), et `relireFiltres` est LA relecture d'un segment stocké, illisible avec sa
  raison. 🔴 Son contrat, et ses limites : lisible veut dire lu sans perte et sélectif sur la FORME des filtres
  (`filtresQuiSelectionnent`), pas que le SQL en retiendra un critère, et AUCUN contrôle de l'espace n'y est refait (une
  étiquette exclue ou un champ qui n'existe plus, l'analyse hors de l'offre, un critère de commande sans boutique). Qui
  applique un segment hors de l'écran (la cible de Claude, demain une audience) refait ces contrôles, et n'applique jamais
  un segment illisible. Deux formes qui passaient sont fermées en amont : un préfixe ou des chiffres de numéro sans aucun
  chiffre ne sélectionnent plus (le SQL ignorait les uns, lisait `+` comme « tous les numéros ») ; la clé d'un filtre de
  champ est rognée avant d'être classée (`normalizeFieldFilters`), comme le SQL la rogne, sans quoi une clé réservée
  entourée d'espaces était rangée en champ perso puis appliquée comme un critère de segment jamais validé. Claude n'écrit
  jamais des filtres de la console : il donne les critères de `find_contacts`, lus par la cible commune entière
  (`lireCibleMcp`) avant les contrôles de la route, et les relit sous cette forme (`criteresDesFiltres`, `src/mcp/cible.ts`,
  le chemin inverse de la cible).
- **« Téléphone commence par » compare au format stocké** : `prefixeE164` (`src/crm/phone.ts`), appelé par
  `buildContactWhere`, ramène `06` à `+336`, `00…` à `+…`, des chiffres seuls à `+…` ; 🔴 une saisie sans chiffre
  (`-`, `00`) reste telle quelle, sinon réduite à `''` ou `+` elle deviendrait un `like '%'` sur tout l'espace. Le `0`
  national prend `+33` quel que soit l'espace (limite au `todo.md`). La saisie reste affichée telle quelle dans la console.
- 🔴 **Le déclencheur « un champ d'analyse devient » (`analyse_devient`) naît de la copie, jamais d'un balayage.**
  `save` rend la copie faite (ancienne et nouvelle valeurs, lues dans sa transaction), le job d'analyse la passe
  au point de sortie (`AnalyseTerminee`, un type à part de `StoredConversationAnalysis`, contrat de la poussée
  HubSpot), et le worker la met dans l'événement `analysis` avec toutes les valeurs. La config est UN filtre de
  dernière analyse (`{cle, op, valeur}`, relu par `lireFiltreFiche`, opérateurs bornés à `OPERATEURS_DEVIENT`) :
  il part quand la nouvelle copie le satisfait et l'ancienne non, une fiche jamais analysée ne satisfaisant rien.
  Un rejeu recopie la même analyse, donc ne fait rien naître ; une analyse plus ancienne que la copie n'écrit pas,
  donc non plus. Anti-rebond par défaut de 7 jours par contact (`antiRebondParDefaut`), la même garde
  anti-boucle que « conversation analysée » (au moins 3 600 s si on le règle). « Conversation analysée » filtre
  aussi sur tous les champs d'analyse (`filtres`, lus sur les valeurs de l'événement par `evaluerFiltreFiche`) ;
  `sentiment` et `unresolvedOnly` restent lus tels quels. ⚠️ Une analyse lance ses automations DANS le worker :
  un événement `analysis` qui passerait par la file `automation-event` y perd valeurs et copie, et n'y fait
  partir ni « devient » ni filtre. 🔴 **Retour arrière de l'API sous ce lot : éteindre d'abord les automations
  « conversation analysée » qui portent des `filtres`.** Une image plus ancienne ignore une automation
  `analyse_devient` (type inconnu, écarté par `toRow`), mais elle lit une « conversation analysée » filtrée
  comme si elle n'avait que son ressenti : « urgence au moins 7 » partirait à chaque analyse. ⚠️ Une transition
  manquée ne se rejoue pas : si l'anti-rebond, la condition ou un fil tenu empêchent le départ, l'analyse
  suivante voit l'ancienne copie égale à la nouvelle.
- 🔴 **`/v1/contacts` désigne une personne par sa FICHE, et UNE fonction la trouve** : `resoudreFiche`
  (`src/api/fiche.ts`). Quatre clés, `contactId`, `externalId`, `phone`, `bsuid` : toutes celles qu'on donne
  doivent désigner la même fiche (sinon `identity_conflict`, et la fiche n'est pas modifiée) ; une clé que la
  fiche ne porte pas encore lui est RATTACHÉE, jamais substituée, et le rattachement est tout ou rien (le
  `where` de `rattacherCles` et celui du `do update` de `creerFicheApi` gardent chaque clé demandée) ;
  `contactId` ne crée jamais rien. Elle rend une fiche, jamais une adresse : l'adresse d'envoi se calcule sur
  la fiche. `contacts.external_id` est unique PAR ESPACE (index partiel `contacts_tenant_external_id_uidx`), et
  la purge l'efface avec le numéro. 🔴 L'API ne fait naître ni champ ni étiquette (2026-09-26) : une clé de
  champ ou une étiquette inconnue de l'espace refuse la fiche AVANT la résolution (`champInconnu: 'refuser'`,
  `etiquettesInconnues`), donc « rien n'est écrit » n'a plus d'exception. ⚠️ `/v1/sends` (mode `phone`, `jamais` pour une ouverture de session), `/v1/messages/whatsapp` et `/v1/messages/rcs` (mode `jamais`) passent par cette même résolution ; les deux dernières rattachent une clé neuve même quand le message est ensuite refusé.
  ⚠️ Rattacher un numéro à une fiche qui n'avait qu'un BSUID change son adresse WhatsApp (`waIdOf` préfère
  le numéro).
- 🔴 **L'API écrit champs, étiquettes et nom par `editerFicheApi`, jamais par `applyEdits`** : une requête
  filtrée par `deleted_at is null`, sans transaction ni client dédié. Une fiche purgée entre la résolution et
  l'écriture n'est donc pas réécrite (`unknown_contact`), et un lot ne retient pas une connexion par élément.
  `applyEdits` (la fiche de la console) pose le même filtre sous son verrou : une fiche purgée y rend 404.
- 🔴 **La transition du consentement est écrite UNE fois : `src/crm/transition-consentement.ts`.** Les six
  écritures de `PgContactStore` qui posent `opt_in_status` (`upsertByPhoneReturningId`, `upsertManyByPhone`,
  `setOptInByWaId`, `ecrireConsentementParId`, `applyEdits`, `applyEditsMany`) composent ses fragments ; aucune
  n'écrit `opt_out_at` ni un `case` de consentement elle-même (gardé par `tests/optout-poussee.test.ts`). Trois
  règles : un statut inchangé ne réécrit RIEN (ni la date, ni la source, ni `updated_at` d'une écriture qui ne porte
  que le consentement) et ne s'annonce pas ; un STOP (`opted_out` vers `opted_in`) ne se lève que par une autorité
  de `LEVE_UN_STOP` ; `unknown` n'est jamais une destination. **Qui lève un STOP** : la fiche de la console
  (`fiche`), l'import CSV case cochée (`import_csv_coche`), la personne (mot STOP, formulaire coché : `personne`)
  et le bloc « Action » d'un scénario (`scenario`) ; **jamais** l'action en masse (`action_en_masse`, décision du
  2026-10-03), l'import sans case et HubSpot (`import`), le webhook entrant et la création à la main
  (`webhook_ou_saisie`), ni l'API publique (`api`, qui rend `refuse`). L'autorité est un type fermé, passée par
  l'appelant quand elle varie (`setOptInByWaId`, `LotContacts.autorite`) : un appelant qui l'oublie ne compile
  pas. La règle vit en TypeScript (`issueDeLaTransition`) et le SQL en est DÉPLIÉ (la liste des couples
  « statut d'avant, statut voulu » qui écrivent), jamais réécrit.
  🔴 `ecritureDuConsentement` est l'instruction des quatre écritures dédiées : l'état d'avant lu SOUS VERROU
  (`for update`, deux STOP simultanés n'annoncent qu'une fois), l'écriture gardée par le changement de statut et
  par l'espace (`espace`, le paramètre de l'appelant qui le porte : il laisse Postgres servir l'index d'espace sur
  une masse large), et pour chaque fiche `ecrite`, `passe` (passée à `opted_out`, à annoncer APRÈS le `commit`) et `garde` (STOP gardé),
  lus sur la copie verrouillée. L'action en masse prend le rendu `compte`, UNE ligne agrégée : elle rend
  `{ affected, stopsGardes }`, la route `set_optin` les renvoie et la console dit « N fiches ont gardé leur
  STOP » (en tolérant une réponse sans ce nombre). Un upsert ne demande jamais `opted_out` (types `ContactUpsert`
  et `LotContacts`) : il n'a rien à annoncer. Une fiche ne NAÎT `opted_out` que par la liste de refus (point
  suivant), avec la date d'origine ; hors de là, ces types l'empêchent. L'API crée en `unknown`
  (`creerFicheApi`) puis écrit le consentement par la transition, qui pose la date et annonce le passage (décision
  de Julien du 2026-10-03 : un refus envoyé par l'API reste annoncé au système du client). La fiche de la console
  (`applyEdits`) rend `consentementChange`, et la route ne journalise `contact.optin` ou `contact.optout` que
  s'il est vrai. La table de cas : `tests/integration/transition-consentement.integration.test.ts`.
- 🔴 **Le désabonnement WhatsApp remonte dans HubSpot** (plan `docs/superpowers/plans/2026-11-12-stop-vers-hubspot.md`,
  migration 0292). Chaque passage du consentement s'annonce APRÈS le `commit` : un refus par `annoncerDesabonnement`
  (enveloppé par `annoncerAussiAHubspot`, qui l'ajoute à la poussée du connecteur API et aux signaux), un STOP LEVÉ par
  `annoncerReabonnement`, le quatrième paramètre de `PgContactStore`. Seules les trois écritures qui peuvent lever un
  STOP l'appellent : `setOptInByWaId` et `applyEdits` lisent `leve` dans `ecritureDuConsentement` (le pendant de
  `passe`), et `upsertManyByPhone`, pour un lot qui lève (`import_csv_coche`), lit les numéros encore désabonnés AVANT
  d'écrire (`desabonnesDuLot`, hors verrou : l'annonce n'est qu'un signal). Liste dérivée par
  `tests/optout-poussee.test.ts`. Les deux annonces enfilent `hubspot-stop` (`src/crm/hubspot-stop.ts`, lots de 20,
  seulement avec `HUBSPOT_SERVICE_URL`), consommée un job à la fois par le rôle `principal` : le job relit l'ÉTAT
  (`consentementParWaId`) et le pose par le flag `stop` de `/service/contact-flag` du connecteur (`poserStopHubspot`,
  un essai sous 45 s), donc le dernier job exécuté pose l'état du moment. Le réglage `tenant_settings.hubspot_stop`
  (« Désabonnement WhatsApp », allumé par défaut, relu à l'exécution) l'éteint ; une fiche sans numéro (BSUID seul) ou
  d'un numéro hors E.164 est passée ; une fiche en échec n'arrête pas les suivantes (le lot les tente toutes, puis lève,
  et pg-boss le rejoue en entier) ; un portail à re-consentir est journalisé et laissé. L'événement d'analyse porte `stop: { date? }` pour un
  contact désabonné d'un espace qui a la case allumée (`stopPourAnalyse`), jamais « réabonné ». Le contrat côté
  connecteur vit dans le `documentation.md` de `~/mm-hubspot`.
- 🔴 **La liste de refus des fiches effacées** (`src/crm/refus-effaces.ts`, migration 0226, décision de Julien du
  2026-10-09). La purge anonymise le numéro : sans elle, une fiche recréée avec le même numéro repartait sans son
  STOP. `purgeMany`, dans sa transaction et AVANT l'anonymisation, écrit dans `refus_effaces` une EMPREINTE de chaque
  identifiant (numéro, BSUID) d'une fiche en STOP WhatsApp ou RCS, avec la date d'origine de chaque canal. L'empreinte
  est un HMAC par espace dont la clé est dérivée d'`ENCRYPTION_KEY` (HKDF) : un hachage simple d'un numéro se
  renverse, celui-ci non sans la clé, et changer `ENCRYPTION_KEY` viderait la liste de fait. Les quatre insertions de
  fiches (`upsertByPhoneReturningId`, `upsertManyByPhone`, `upsertFromInbound`, `creerFicheApi`, comptées par
  `tests/refus-effaces.test.ts`) la CONSOMMENT dans la même requête (`cteRefus`) : la fiche naît `opted_out` avec
  `opt_out_at` d'origine, la source `liste_de_refus` et le STOP RCS, sauf si la création lève un STOP
  (`issueDeLaTransition('opted_out', …)`, donc l'import CSV case cochée seul) ; l'entrée est supprimée dans les deux
  cas, la fiche porte désormais la vérité. Deux gardes : une entrée n'est consommée que si AUCUNE fiche ne porte déjà
  l'identifiant (une fiche existante fait retomber la requête dans son `on conflict`, ou lever une unicité, et
  l'instruction annulée rend l'entrée), et la branche `on conflict` reçoit
  la demande d'ORIGINE (`affectationsDUpsert(autorite, demande)`), jamais le statut de la liste : une fiche vivante
  réabonnée n'est jamais désabonnée. Aucune annonce au système du client : ce STOP a déjà été annoncé. Rétention :
  trois ans depuis le STOP le plus récent de l'entrée (`RETENTION_REFUS_ANS`, balayage de rétention du worker).
  La purge lit ses fiches `for update` : un STOP concurrent est écrit avant elle, ou attend qu'elle finisse.
  ⚠️ Un identifiant RATTACHÉ à une fiche existante (`rattacherCles`) ne lit pas la liste.
- 🔴 **La trace des numéros effacés** (`numeros_effaces`, migration 0317, BLOQUANTE ; segments Shopify enrichis, lot 5b,
  décision de Julien du 2026-11-24 : « un contact supprimé n'est JAMAIS recréé par le rattrapage »). `purgeMany`, dans
  la même transaction que la liste de refus, garde pour TOUTE fiche qui avait un numéro, STOP ou non, l'empreinte de ce
  numéro (le même HMAC, `empreinteRefus`) et la date de la dernière purge (`efface_le`). Personne ne renaît en STOP par
  elle et aucune création ne la consomme : seul le rattrapage des commandes Shopify la lit (`effacementsDesNumeros`).
  Rétention : 760 jours depuis la dernière purge (`RETENTION_NUMEROS_EFFACES_JOURS`, qui reste au-dessus de la fenêtre
  LONGUE du rattrapage, 24 mois, `FENETRE_LONGUE_MOIS`, `tests/numeros-effaces.test.ts` ; 90 jours avant le lot 7a, donc
  une trace effacée avant n'est pas revenue). 🔴 Elle n'existe que depuis le soir du 2026-11-24 : dans un espace qui a
  purgé un contact AVANT (`anonymized_at` antérieure à `TRACE_DES_EFFACEMENTS_DEPUIS`), une commande payée avant cette
  date ne fonde aucune fiche au rattrapage, elle se rattache seulement (`purgesAvantTrace`, lot 7a), étape `numeros-effaces` du balayage de rétention, sur sa
  seule date toujours renseignée. 🔴 Sans la table, toute purge échoue en 42P01 : la migration part SEULE, avant le code.
- 🔴 **Un consentement posé par l'API passe par `ecrireConsentementParId`**, qui n'écrit RIEN quand la valeur
  ne change pas : un outil qui renvoie `opted_out` à chaque appel ne repousse pas la date du désabonnement et
  n'écrit pas une ligne d'audit par appel. Sur une fiche déjà `opted_in`, un `opted_in` d'une autre source ne
  réécrit rien : la source d'origine du consentement est gardée. L'opt-out s'annonce au connecteur du client
  comme sur les autres chemins, et l'audit porte `contact.optin` ou `contact.optout` avec la source `api`.
  Une fiche purgée entre la résolution et cette écriture rend `unknown_contact`, jamais « mis à jour ».
- 🔴 **L'API ne réabonne jamais** (décision de Julien du 2026-09-24) : un `consent: "opted_in"` sur une fiche
  `opted_out` rend 409 `opted_out` et n'écrit RIEN, ni le consentement, ni les champs, ni les étiquettes, ni une
  clé rattachée : le refus tombe AVANT la résolution de la fiche, qui écrit (`clesDesignentUnStop`,
  `src/api/contacts-v1.ts`) ; dans `/v1/contacts/batch`, l'élément est en erreur `opted_out`. Un STOP arrivé
  pendant l'appel est refusé par le dépôt lui-même (`ecrireConsentementParId` rend `refuse`). Sur `/v1/sends`, le
  destinataire est écarté `opted_out` et la fiche reste désabonnée. Qui lève un STOP : les autorités de
  `LEVE_UN_STOP` (plus haut), jamais l'API.
- 🔴 **Les upserts par numéro ne lèvent pas un STOP non plus** (2026-09-26), sauf l'import CSV case cochée.
  `upsertByPhoneReturningId` (webhook entrant, création à la main) et `upsertManyByPhone` (import HubSpot, import
  CSV) gardent, sur une fiche `opted_out`, le statut, `opt_out_at` ET `opt_in_source` (la source dit le canal du
  STOP au signal) ; le nom, les champs et les tags se mettent à jour quand même. La seule exception est un lot
  d'autorité `import_csv_coche`, que pose la route CSV quand la case opt-in est cochée (décision de Julien du
  2026-09-26 : c'est l'opérateur qui le demande, pour tout le fichier). Un upsert qui redit `opted_in` sur une fiche
  déjà `opted_in` garde la source d'origine. Le bloc « Action » d'un scénario (`setOptInByWaId`, autorité
  `scenario`) lève un STOP (décision de Julien du 2026-10-03).
- **Une valeur de champ invalide refuse la fiche entière, sauf au webhook entrant** (décision de Julien du
  2026-10-14). `upsertContactsFromApi` prend `champsInvalides` : `refuser` par défaut (création à la main), `ignorer`
  au seul câblage du webhook (`src/index.ts`, tenu par `tests/api-contacts-upsert.test.ts`), qui écrit le téléphone,
  le nom et les champs valables et rend les refusés dans `champsRefuses`. Un outil tiers ne voit pas notre écran :
  perdre le contact pour une date ambiguë coûtait plus que l'écrire sans elle. ⚠️ Sur une fiche existante, un champ
  refusé garde son ANCIENNE valeur (la fusion `contacts.fields || excluded.fields` de l'upsert) et le scénario part
  quand même : une variable périmée, pas une variable vide (celle-ci ne part jamais, `resolveTemplateParams` la rend
  dans `missing`, `src/crm/template.ts`).
- **Dans `/v1/contacts/batch`, les éléments d'une même personne s'écrivent DANS L'ORDRE** : deux éléments qui
  partagent une clé normalisée forment une chaîne séquentielle (`enChaines`, `src/api/contacts-v1.ts`), les
  chaînes partant par vagues bornées. En parallèle, le second pouvait se résoudre avant que le premier ait
  créé la fiche.
- 🔴 **Un appel de `/v1/contacts` est borné** (décision de Julien du 2026-09-26) : `MAX_BATCH` fiches par lot
  (`src/http/v1-contacts.ts`), `MAX_PAR_FICHE_EN_LOT` champs et étiquettes par fiche dans un lot, `MAX_PAR_FICHE`
  à l'unité et en `PATCH` (`src/api/contacts-upsert.ts`). Seule la taille du lot pèse sur la base : un lot tient
  l'UNIQUE place d'opération lourde du process. Le nombre de champs ne coûte rien (une fiche = une écriture), il
  borne un corps et le vocabulaire touché. Ces constantes sont les chiffres de la doc publique (`BORNES`, tenues
  égales par `tests/api-exemples.test.ts`), et c'est pourquoi aucune variable d'environnement ne les règle.
- 🔴 **`opted_out` et `unknown` ne veulent pas dire la même chose.** `optInAllows` exige un opt-in EXPLICITE
  pour une campagne **marketing** : un contact `unknown` est donc écarté **en silence**, seul `utility` passe.
  La saisie manuelle et l'import CSV créent en opt-in par défaut ; l'import HubSpot aussi, depuis le
  2026-08-15 (source `hubspot_list` : le consentement est géré dans HubSpot, qui en porte la preuve), sauf sur
  une fiche qui a dit STOP (cf. plus haut). L'API publique crée en `unknown`, sauf `consent` explicite, et sait
  écrire `opted_out` comme `opted_in` (jamais lever un STOP, cf. plus haut).
- 🔴 **Un seul geste de destruction.** `POST /contacts/purge` exige `confirm: 'SUPPRIMER'`. Il EFFACE ce qui
  identifie (conversation, messages, analyse, parcours, déclenchements, cache RCS) et ANONYMISE ce qui porte
  le quantitatif : le numéro devient `anon:<uuid>` ALÉATOIRE, pas une empreinte, qui serait réversible sur un
  espace de numéros français. Les totaux d'envoi et de livraison restent donc justes.
  Sur la fiche, elle vide aussi ce qui DÉCRIT la personne (étiquettes, risque, langue détectée, joignabilité
  WhatsApp, source du consentement, auteur du blocage) et GARDE ce qui dit NON (statut d'opt-in et sa date,
  STOP RCS, date du blocage) : sans numéro, un refus n'identifie personne, et l'effacer est la seule des deux
  erreurs qui ne se rattrape pas. La course avec un run de campagne en cours (il tient le vrai numéro en
  mémoire) est fermée ailleurs : `claim` écarte d'abord une fiche purgée (`anonymized_at`, motif `efface`), et
  les balayages de relance et de bascule ne reprennent plus une ligne purgée (`to_e164 = 'anonyme'`, que la
  purge écrit), qui garde son statut pour les totaux.
  `derniere_activite_le` (migration 0273, le dernier message reçu ou clic attribué, pour les segments) y est remise
  à nul : elle dit quand la personne a agi. Ses deux seuls écrivains sont `recordInbound` (une instruction à part,
  après le message, qui ne lève jamais : une panne ne perd pas le message) et `recordClick` avec un contact, scopés par
  l'espace, et elle ne recule jamais ; elle survit à la purge des conversations, que la conservation de l'espace efface.
  Ses deux détails (migration 0312, segments Shopify, lot 4) suivent les mêmes règles et partent avec elle :
  `derniere_reponse_le` (le dernier message reçu, réaction et bouton compris) et `dernier_clic_le` (le dernier clic
  attribué), écrites dans la MÊME instruction au mieux que `derniere_activite_le` par chacun des deux chemins, par
  `greatest`, qui ignore le nul et ne fait jamais reculer une date.
  🔴 **Toute colonne ajoutée à `contacts` décide son sort dans l'`update` de `purgeMany`**, où chaque colonne
  porte sa raison ; et un écrivain qui vise une fiche par son identifiant filtre `deleted_at is null`
  (l'identifiant survit à la purge, dans `campaign_recipients.contact_id` entre autres).
- 🔴 **L'export CSV d'une sélection (`POST /contacts/export`, admin) ne sort que des colonnes permises.**
  `colonnesExportables` (`web/lib/partage/export-contacts.ts`) les définit pour la console ET pour le serveur, qui
  refuse toute autre en 400 : ni étiquettes, ni champs d'intégration, ni analyse, ni risque. Des champs de la fiche,
  `lignesAExporter` ne lit que les clés cochées, par le sélecteur de l'action en masse (espace, fiches vivantes).
  Le serveur rend du JSON, la console construit le fichier. Plafond `EXPORT_CONTACTS_MAX`, trace `contacts.exportes`
  (le nombre et les colonnes, jamais les valeurs). ⚠️ Un champ d'intégration se reconnaît à son PRÉFIXE
  (`estChampIntegration` : `hs_`, `shopify_`) : une intégration qui écrira demain sur la fiche sous un autre préfixe
  y entre, sinon ses données deviennent exportables. `toCsv` (`web/lib/csv.ts`) préfixe d'une apostrophe un texte
  qu'un tableur lirait comme une formule, pour TOUS les exports de la console.
  🔴 **Toute table qui porte un `wa_id` est visée par UN jeu, `waIdsDeLaPersonne`** (`purgeMany`) : les numéros des
  fils de la personne, les chiffres de sa fiche ET son BSUID, les trois formes que `matchWaIdPredicat` rattache à une
  fiche. La rétention efface les fils et garde la fiche : un jeu tiré des seuls fils laissait le numéro, ou le BSUID, à
  une demande d'effacement tardive. Une table ajoutée qui porte un `wa_id` entre dans ce jeu, sous `tenant_id = $1`.
  🔴 **Les PDF recopiés de HubSpot (`documents_contact`, 0291) sont MARQUÉS, pas effacés, par la purge** : numéro et nom
  vidés, `a_effacer_le` posé, dans sa transaction. L'objet au bucket part au balayage suivant de la rétention générale
  (`PgDocumentsContact.purgerEchus`, `src/documents/store.pg.ts`), qui efface aussi tout document de plus de
  `CONSERVATION_DOCUMENTS_JOURS` (30, décision de Julien du 2026-11-12) : l'objet PUIS la ligne, puis le champ
  `hs_calc_document` de la fiche qui portait son code. La transaction de la purge n'appelle jamais le bucket.
  Effacer un parcours (`workflow_runs`) emporte en cascade ses sessions d'agent IA et leurs appels d'outils (0086) :
  les sessions, jetons et tours de « Coût de l'IA » (lus dans `agent_sessions`) et le journal des erreurs système
  (`listerEchecsSysteme`, sur `agent_tool_calls`) ne comptent plus une personne effacée, quand ses euros, eux, restent :
  `consommationIa` lit le montant au journal du crédit (`agent_credit_mouvements`, `session_id` en `on delete set null`),
  par nature (`natureDuMouvement`, `src/agent/natures-credit.ts`), et `getCoutIa` y ajoute le MBA estimé
  (`messagesMbaSurPeriode` × `estimationMbaMicroEur`, `web/lib/partage/agent-meta.ts`, la base de la carte « MBA »).
- 🔴 **Bloqué n'est pas supprimé.** `contacts.blocked_at` est une DÉCISION humaine (plus aucun envoi,
  conversation masquée) ; `conversation_analysis.abusive` est un CONSTAT posé par l'analyse, qui ne déclenche
  rien. Les mélanger laisserait un modèle bloquer des clients tout seul. Les messages d'un contact bloqué
  restent ENREGISTRÉS : filtrer à la réception ferait disparaître une résiliation ou une menace juridique.
  🔴 **Le blocage se relit juste avant chaque envoi d'un robot, pas seulement à son entrée** : la garde que relisent
  la réponse d'un agent IA (`run-turn`), les envois d'un parcours (l'exécuteur) et les gestes d'envoi de l'agent est
  `machineSeTaitParWaId` (STOP ou bloqué), sous le nom de dépendance `estDesabonne`. Lue seulement à l'entrée, un
  contact bloqué pendant une session d'agent recevait ses réponses jusqu'à la fin de la session (essai réel du
  2026-10-23). `tests/blocage-robots.test.ts` tient la lecture et ses trois câblages.

**Campagnes**

- `campaigns` : `status` ∈ draft | scheduled | running | paused | completed | failed. `template_name` et
  `workflow_id` sont **exclusifs** (couplage au template par CHAÎNE, pas de FK). `webhook_id` = campagne au
  fil de l'eau, `business_hours_only`, `pause_reason` + `paused_until`, `rate_per_minute` (1 à 80).
- `campaign_recipients` : `status` interne ∈ pending | sending | sent | failed | skipped, plus
  `delivery_status` (le cycle Meta, écrit MONOTONE par message_id). Contrainte
  `(campaign_id, contact_id)` : c'est elle qui empêche un doublon au fil de l'eau.

**Scénarios**

- `workflows` (`graph jsonb`, plus un brouillon : l'enregistrement automatique n'atteint pas les contacts,
  seul « Publier » met en ligne, ou la mise en ligne d'une version programmée, ci-dessous), `workflow_runs` (`status` ∈ waiting | sleeping | inbox | done, `resume_at`,
  `channel`, `last_message_id` pour la dédup d'avance, posé dès la naissance quand le lancement nomme le message
  qui le déclenche), `workflow_node_events`.
- 🔴 **CHAQUE VERSION PUBLIÉE D'UN SCÉNARIO EST GARDÉE** (`workflow_versions`, migration 0315, lot 1 du CSM virtuel).
  Elle s'écrit en base, par le DÉCLENCHEUR `workflows_version` : toute écriture qui change `workflows.graph`, quel que
  soit le chemin (publication de la console, création et remplacement par l'API ou le MCP, mise en ligne programmée),
  insère une version numérotée par scénario, et un chemin ajouté demain aussi. Seulement quand le graphe n'est pas vide
  et qu'il diffère de la DERNIÈRE version autrement que par la disposition des blocs : la comparaison passe par
  `workflow_graphe_forme`, le jumeau SQL de `forme` du store (`src/workflow/store.pg.ts`), et
  `tests/migration-0315.test.ts` exige que les deux restent la même expression. Le brouillon n'en fait donc pas, un bloc
  déplacé dans un scénario publié non plus, et une version garde la disposition de sa publication. Le déclencheur n'a
  pas de session : QUI a publié se lit au journal d'audit (`workflow.published`). La lecture (`PgVersionsScenario`,
  `src/workflow/versions.pg.ts`) est scopée à l'espace ; la suppression d'un scénario ou d'un espace emporte ses
  versions (clés étrangères en cascade).
- 🔴 **UN SCÉNARIO SYSTÈME N'EXISTE POUR AUCUNE LECTURE PUBLIQUE** (`workflows.systeme`, liste fermée
  `SYSTEMES_SCENARIO`, une ligne par espace par l'index unique partiel `workflows_systeme_uidx`). Le seul est
  `repondeur`, l'ancre des parcours du répondeur de l'espace, nommée « Répondeur automatique », graphe vide. Le
  filtre `systeme is null` est posé DANS le magasin (`PgWorkflowStore`), sur chacune de ses lectures et écritures
  publiques : listes, détail, résolution `/v1` par nom ou code, catalogue `/v1`, outils MCP et de l'agent de Meta,
  jeton de test, modification, publication, suppression. Seules `assurerScenarioSysteme` (la crée ou la rend, sans
  course : son `on conflict` porte le prédicat exact de l'index) et `designation` (la frise et le journal disent
  « Répondeur automatique ») la voient. `tests/workflow-store-systeme.test.ts` inventorie les méthodes de la classe :
  une méthode ajoutée doit y être rangée, filtrée ou non.
- 🔴 **LE RAYON D'UN SCÉNARIO ET D'UNE AUTOMATION, CLOISONNÉ DANS LES DEUX SENS** (`workflows.rayon`,
  `automations.rayon`, migration 0293, liste fermée `RAYONS` de `src/workflow/rayon.ts` : `general`, `shopify`,
  `hubspot`, défaut `general`). `general` est le Builder et Scénario > Automation > Autres ; `shopify` et `hubspot` sont
  les scénarios que lance un événement de la boutique ou de HubSpot (spec `docs/superpowers/specs/2026-11-18-menu-scenario-automations-design.md`).
  Le rayon est fixé à la création et ne se modifie jamais. Un chemin qui liste, choisit ou lance un scénario ne voit
  que son rayon, et un scénario d'un autre rayon s'y refuse EXACTEMENT comme un inconnu (son existence ne fuit pas).
  Où c'est tenu : les listes du magasin prennent le rayon en paramètre REQUIS (le compilateur énumère les appelants) ;
  les méthodes `...ParApi` (API publique, Claude Code, MCP) ne voient que `general`, en dur ; le nom est unique PAR
  rayon ; `lancer` refuse un rayon que la politique du type n'admet pas (`POLITIQUE_DE_LANCEMENT[type].rayons` : le lien
  de test, l'Inbox et la campagne (`campagne_scenario`) les admettent tous, les deux dernières depuis le 2026-11-26, leurs
  listes lues par `GET /workflows?rayons=tous`, comme celle de Mes tableaux : les trois seules listes qui traversent les
  rayons ; un template qui lit une variable du parcours y est refusé au clic, variable nommée. Une campagne n'a pas
  d'événement : sa création refuse une source `variable` (`validateParamMapping` sans `accepterVariables`) et un scénario
  qui lit une donnée d'événement plus loin que son template d'ouverture (`donneesDEvenementLues`), sa garde
  `getWorkflowGraph` lit tous les rayons, et la liste de ses modèles se range par le champ `modeles` du résumé, les noms
  des templates du graphe en ligne) ; un « Aller à » résout sa cible dans le rayon du scénario d'origine (`resoudreBloc`,
  `resolveNode(…, rayon)`) ; une automation et son scénario sont du même rayon (`scenarioDuRayon`). ⚠️ `getById`
  ignore le rayon, délibérément : il relit le graphe d'un parcours en cours, quel que soit son rayon. Toute lecture par
  identifiant qui VALIDE un choix compare donc `.rayon` elle-même, et `tests/inventaire-rayon-scenarios.test.ts` le
  tient (avec le SQL qui lit `workflows` hors du magasin) : une lecture ajoutée compare le rayon ou entre dans sa liste
  avec sa raison. Le moteur (`listEnabled`) sert les automations de tous les rayons.
- 🔴 **LA FENÊTRE AU DÉPART : PRÉVENIR, JAMAIS REFUSER** (menu « Scénario », décisions 11, 16 et 17). Une seule analyse,
  `analyserFenetre` (`web/lib/partage/fenetre-scenario.ts`), part des DÉPARTS d'un scénario (ouverts ou fermés) et relève
  un message de session atteint fenêtre fermée, ou un « Aller à » vers un autre scénario atteint fermé. Une réponse ou un
  clic rouvre la fenêtre ; la sortie « Pas de réponse » la laisse en l'état et ajoute son délai ; une Attente ajoute sa
  durée ; 24 h cumulées ferment. Chaque délai compte au moins 60 s (le pas du balayage), et l'analyse ne garde qu'UNE
  valeur par bloc, par dominance (fenêtre fermée, sinon le plus grand cumul ouvert) : des boucles d'attentes de durées
  différentes resteraient sinon combinatoires. Chaque côté fournit SA lecture des blocs (`REGLES_FENETRE_MOTEUR`, `REGLES_FENETRE_CONSOLE`), tenues
  égales par `tests/fenetre-parite.test.ts`. Les départs viennent du serveur (`departsDuScenario`, rendus par
  `GET /workflows/:id`) : fermé pour les rayons Shopify et HubSpot, ouvert à l'entrée pour le Builder, plus un départ
  fermé par campagne active et par automation allumée dont le déclencheur ne naît pas d'un message
  (`FENETRE_AU_DEPART`, aligné sur `kindsFor` du runner). `GET /automations` rend, par ligne, l'avertissement
  (`avertissementDeLAutomation`), une seule lecture des graphes publiés pour toute la liste. Le builder affiche un bandeau
  par constat, l'écran Automation la phrase sous la ligne ; aucune route ne refuse pour une raison de fenêtre.
- **Les dossiers** (0229, `src/dossiers/`, routes `src/http/dossiers.ts`) : `dossiers` (`type` scenario | template,
  `nom` de 1 à 60 caractères par `char_length`, unique par espace et par type sur `lower(nom)`), `workflows.dossier_id`
  (nullable, `on delete set null`, index partiel `workflows_dossier_idx`) et `template_dossiers` (un template se range
  par son NOM, clé `(tenant_id, template_name)`, `on delete cascade`). Un niveau, deux listes séparées, 50 dossiers au
  plus par type (tenu par `PgDossierStore.creer`). 🔴 L'isolation est dans le magasin : chaque requête porte
  `tenant_id = $1`, un dossier n'est accepté que de l'espace ET du type demandés (`ranger` rend `dossier_inconnu`), et
  le scénario système n'est ni rangé ni lu (`systeme is null`). La liste des scénarios et celle des templates ne
  portent pas le dossier : `GET /dossiers?type=` rend les dossiers et le rangement, la console fusionne (elle tolère le
  404 du routeur, `routeInconnue`). La copie d'un scénario et la suppression d'un template suivent dans la console.
- 🔴 **Un run endormi est CLOS par le démarrage suivant, pas préservé.** `closeActiveByWaId` couvre `waiting`
  ET `sleeping` et efface `resume_at`. Sans les deux, une automation lancerait un second parcours en parallèle
  et les deux écriraient au réveil. ⚠️ Devant un parcours d'ÉVÉNEMENT, la colonne `devantUnEvenement` décide
  (ci-dessous) : un démarrage qui lui cède ne clôt rien, un démarrage qui coexiste ne clôt que les parcours ordinaires.
- 🔴 **AU PLUS UN PARCOURS D'ÉVÉNEMENT PAR CONTACT, ET DES PARCOURS ORDINAIRES** (menu « Scénario », lots 4 et 5,
  décisions 21 et 28 à 31). Un parcours né d'un événement (`workflow_runs.evenement`, `{ origine, variables, messageId,
  noeudDepart }`, relu ENTIER par `lireEvenement`) a une place unique, tenue par l'index unique de 0298
  (`parcoursDEvenementActif` reprend son prédicat mot pour mot) ; le 23505 devient le refus `evenement_actif`. La colonne
  `devantUnEvenement` de `POLITIQUE_DE_LANCEMENT` dit qui le REMPLACE (Inbox, lien de test, campagnes, chaîne, publicité,
  widget : `closeActiveByWaId`), qui lui CÈDE (automations « Autres », un second événement : rien n'est écrit) et qui
  COEXISTE (répondeurs, outils d'agent, sauts : `closeOrdinairesByWaId`) ; `tests/workflow-lancements.test.ts` la tient
  type par type. Il naît sur le template déjà envoyé (départ `deja_envoye`, sans le rejouer), UNE fois par origine et par
  contact quel que soit son statut (`insert … where not exists`, servi par l'index 0300 ; refus `deja_ne` : une relance
  d'envoi ne le rejoue pas), sauf si le précédent a été clos sur un premier message non livré (ci-dessous). Un événement
  illisible est refusé (`evenement_invalide`, `evenementValide`), et un parcours qui naît déjà terminé n'écrit pas ses
  variables. À une réponse comme au réveil, il reprend le fil à l'agent de Meta mais s'ARRÊTE devant un opérateur (un gel
  garderait la place), se clôt quand `parcoursEncoreVoulu` le dit, lu AVANT la reprise du fil (pour une origine Shopify,
  `shopify:<domaine>:<sujet>:<référence>` : la boutique absente, coupée ou en pause, la ligne de l'événement éteinte, le
  panier qui n'est plus ouvert ; `src/shopify/parcours-voulu.ts`), et clôt les parcours qui coexistaient quand il reprend
  la main. Au réveil, les gardes du graphe absent et du plafond passent aussi avant la reprise du fil, et un message de
  session atteint fenêtre fermée le clôt et rend la main à l'agent de Meta, sans passer à l'équipe. Une étape sans choix
  ne le retient pas ; une attente sans échéance propre reçoit 72 h (`PLAFOND_ATTENTE_EVENEMENT_MS`), à la fin desquelles
  il se clôt sans suivre aucune flèche. Ses variables se lisent dans la source `variable` d'un template et, préfixées
  (`{{shopify.checkout_url}}`), dans le texte ; elles ne vont jamais sur la fiche et s'effacent à sa fin (son origine
  reste). ⚠️ Une variable RENDUE dans un message envoyé (le lien d'un panier) est dans le fil comme tout message : l'agent
  IA et l'agent de Meta la lisent dans l'historique de la conversation ; seul l'événement l'oublie.
  🔴 **Un clic ne va à un parcours d'événement que sur SON message.** Un clic qui cite un message d'un autre scénario, ou
  le premier message d'un événement FRÈRE (même bloc de départ, un autre `messageId`), n'est pas pour lui (décision 34) :
  la remise le donne à la voie désignée (le répondeur de la campagne, sinon le mode de l'espace ;
  `remettreLeClicHorsParcours`, `src/inbox/fil.ts`). Une voie qui COEXISTE (agent IA, scénario répondeur, application :
  `VOIES_QUI_COEXISTENT`) le prend et le parcours continue d'attendre ; sinon (agent de Meta, équipe), le parcours
  s'ARRÊTE par son origine et la remise leur donne le clic : jamais deux maîtres du fil. Deux parcours peuvent attendre
  ensemble : un clic va à celui qui attend sur le bloc du message cité (`findWaitingSurBloc`).
  🔴 **Pendant une Attente, la même règle (décision 35).** Aucun parcours n'attend le contact et son parcours d'événement
  DORT (`parcoursDEvenementEndormi`, le prédicat de l'index 0298 plus le sommeil) : ce qu'il écrit ou clique est servi
  comme ce clic (`pendantUneAttente`, `src/workflow/executor.ts`). Une voie qui coexiste répond et le parcours reprend à
  son réveil ; sinon il s'arrête et l'agent de Meta ou « À traiter » prend le client. Un parcours ORDINAIRE qui dort
  garde le silence (`src/inbox/parcours-tient-le-fil.ts`) ; rien pour une réaction, hors WhatsApp, ni quand un opérateur
  ou l'agent de Meta tient le fil. Le message confié emporte son entrée réelle (`rouverte`, `redelivre`, que la réception
  transmet à l'avance : `processWorkflowAdvance`) : une conversation « Traité » rouverte rouvre la demande de l'équipe
  qui tient le fil, une redélivrance de Meta ne relance pas le robot. L'application coexiste vraiment : sa réponse par
  l'API ne prend pas un fil que seul un parcours d'événement tient (`tenuParLApplication` lit
  `parcoursOrdinaireTientLeFil`), sinon le parcours s'arrêtait à son réveil ou au clic suivant.
  🔴 **`advance` rend un verdict** : `true` pris, `false` non pris (un opérateur tient le fil, un gel, un clic qui n'est
  pas pour lui, un clic sur un parcours plus voulu), rien pour les sorties qui gardent la règle d'avant (« tour perdu »,
  « canal attendu »). `avanceDuParcours` le lit AVANT de relire « à nous ». ⚠️ La réservation du tour (`reserverAvance`)
  ne date pas l'activité du parcours : elle précède la garde du gel. `arreterParcours` clôt les parcours d'événement par
  origine, par scénarios ou par PRÉFIXE d'origine (`cloreParPrefixe`, `starts_with`, pour un contact ou pour tous),
  sessions d'agent comprises.
  Le pont : une campagne template porteuse de `campaigns.parcours_evenement` (option INTERNE de l'envoi public, un corps
  HTTP qui la porte est refusé en 400 ; jamais écrite pour une campagne RCS ou à scénario, `insertCampaignRow`) envoie
  ses réponses rapides avec leur payload `btn:<i>` (`composantReponseRapide`, seul constructeur,
  `src/meta/template-components.ts`). Quand Meta a accepté, le moteur écrit D'ABORD le destinataire `sent` et le fil de
  l'Inbox, puis pose la mesure « envoyé » du bloc et demande le parcours une fois, avec l'identifiant Meta du message ;
  un refus ou une panne écrit ensuite sa raison sur le destinataire (`noterRaison`, la raison seule : le statut `sent`
  reste, et une relance 131026 voit encore son destinataire). La naissance par le pont passe les gardes de `start` avant
  l'escalade (`gardesDuBlocDejaEnvoye` : événement valide, origine pas encore née, `ORIGINE_DEJA_NEE`). En DRY_RUN, ni
  mesure ni naissance (capacités câblées dans le bloc `dryRun` du worker). Un accusé `failed` du premier message clôt le
  parcours né sur lui, s'il est encore sur son bloc de départ, ou s'il n'a encore reçu aucun message du contact (un premier
  template sans choix a pu avancer seul) (`clorePremierNonLivre`, puits `parcoursSurEchec` des deux
  files d'accusés : l'espace et le contact lus dans la mesure « envoyé », les variables effacées, la marque
  `premierNonLivre` qui rend la naissance possible à la relance). Sans la colonne, la campagne envoie exactement ce
  qu'elle envoyait.
- 🔴 **UN PARCOURS JOUE LE MÊME GRAPHE DU DÉBUT À LA FIN**, et un seul point de passage le décide :
  `grapheDuRun(run, lirePublie)` (`src/workflow/executor.ts`), lu par les TROIS reprises (`resume`,
  `runEnAttenteSur`, `advance`). Il rend `workflow_runs.graphe_fige` s'il y en a un, le publié sinon.
  `graphe_fige` est `null` pour tout parcours de scénario du client : le LIEN DE TEST le pose, parce qu'il est le
  seul chemin d'exécution à jouer le brouillon, et le RÉPONDEUR, dont le graphe est construit au démarrage et que
  sa ligne de scénario ne porte pas. La poser par campagne recopierait le même objet une fois par destinataire. La colonne est REQUISE dans `WorkflowRunRow` et dans `DueRun`, donc le compilateur oblige
  chaque lecture de parcours à la transporter, balayage des endormis compris.
- **La publication programmée** (menu « Scénario », lot 3, décision 18 ; migration 0296). « Publier » pendant la
  validation d'un template écrit depuis un bloc copie le brouillon JUGÉ dans `workflows.programmed_graph`
  (`programmed_at` à la milliseconde, `programmed_by`) ; la mise en ligne se fait à la dernière approbation, jamais sous
  une campagne active (elle attend, le filet la retente), par `mettreEnLigneLaVersionProgrammee`, UNE instruction
  conditionnée à `programmed_at`. Toute publication explicite (`publish`, `remplacerPublieParApi`) remet les trois
  colonnes à null : elle l'emporte. Un template refusé, ou un contrôle de publication qui ne passe plus (un « Aller à »
  sans cible), annule la programmation à sa date. Les e-mails `scenario_programme_en_ligne` et
  `scenario_programme_refuse` vont aux administrateurs, une fois par programmation (`occasion` = scénario et date),
  sauf l'e-mail « en ligne » d'une programmation SANS auteur au rayon `shopify` : c'est le message standard d'une
  boutique (`tenterMiseEnLigne`), dont la ligne est éteinte ; le refus garde son e-mail.
- `modeles_de_bloc` (migration 0296) : un template écrit depuis un bloc du constructeur (`src/workflow/modeles-de-bloc.ts`),
  clé (espace, nom, langue), et son état tranché par Meta (`en_validation`, `approuve`, `refuse`, raison bornée à 300).
  La ligne est la marque « créé par le builder » : le nom naît côté serveur (`nomDuModeleDeBloc`, nom du scénario puis
  horodatage en base 36), jamais dans le corps reçu. `trancher` n'écrit que si la ligne est encore en validation : le
  statut rejoué par Meta et le filet ne trouvent ensuite plus rien. Un scénario dont le brouillon ne nomme aucun
  template de bloc se publie exactement comme avant, sans aucune lecture chez Meta ni des campagnes (une seule lecture
  de `modeles_de_bloc`). Le filet de l'API (toutes les dix minutes) relit chez Meta vingt templates encore en validation
  depuis plus de dix minutes, tirés au hasard, puis retente vingt programmations anciennes (`relireModelesDeBloc`) ; le
  worker tranche au statut reçu, dans sa propre capture (`surStatutDesModeles`). Un template que Meta ne connaît plus
  (supprimé) se lit REFUSÉ, avec sa raison (`statutRelu`, `RAISON_MODELE_INCONNU`) : la version programmée qui l'attendait
  tombe et le dit, au lieu d'attendre à vie.
- 🔴 **LE PREMIER BLOC D'UNE AUTOMATION EST VERROUILLÉ** (rayon Shopify, décisions 13 et 23, lot 5). Le bloc marqué
  `data.verrouille` (`MARQUE_PREMIER_BLOC`), posé par le serveur à la naissance de la ligne, reste le MÊME (la référence
  est le bloc marqué de la version en ligne, ou du brouillon d'une copie jamais publiée), reste un template, et rien n'y
  mène, ni flèche ni « Aller à » (`refusDuVerrou`, `src/shopify/premier-bloc.ts`). L'enregistrement (`PATCH`, qui lit
  le scénario avant d'écrire) et les contrôles de publication (la route et la version programmée) refusent en 422
  `premier_bloc_verrouille` ; un « Aller à » d'un autre scénario vers un premier bloc est refusé à la publication
  (`viseUnPremierBloc`). `GET /nodes?scenario=<id>` liste les blocs du rayon du scénario édité, et le panneau « Aller à »
  la demande. Le builder respecte la marque (`web/lib/partage/premier-bloc.ts`, partagée avec le serveur) : ni ✕ ni
  poignée d'entrée sur le bloc, ni « Supprimer » au panneau, ni suppression du bloc au clavier (`deletable: false`, posé par
  `toRF`, `web/lib/workflow-canevas.ts` : sans lui, la touche Retour arrière retirait ses flèches), aucune connexion qui
  y entre, et
  « Aller à » ne le propose pas. Il s'ouvre par `?open=<id>` quel que soit le rayon (une automation n'est pas dans la liste
  du Builder). Dans un scénario `shopify`, les variables d'un template proposent les données de l'événement de sa ligne
  (toutes pour une copie : `donneesDuScenario`), en source `variable` (`var:<clé>`) rangée sur le bloc, et un texte
  WhatsApp insère `{{shopify.<clé>}}` ; une donnée déjà choisie reste affichée, jamais remplacée par « Nom ». 🔴 Une
  source `variable` n'entre JAMAIS dans les `paramHints` d'un template (le serveur les refuse, 400) : « Modifier ce
  template » les écarte de ce qu'il envoie et les rend au bloc (`variablesDuBloc`, `TemplateForm` puis
  `surModeleCree`), sans quoi le message partirait sans ses données. L'éditeur d'un scénario au rayon `shopify` ou
  `hubspot` revient à sa page d'automations (`/automations/shopify`, `/automations/hubspot`), le rayon lu sur le
  scénario et non dans l'adresse. Le scénario d'une ligne
  ne se supprime pas : ses utilisations nomment l'automation (`UTILISATIONS`), la clé étrangère de `shopify_lignes` étant
  en cascade.
- **Le texte entier d'un message sur le canevas** (Julien, 2026-11-20 ; `TexteDuBloc`, `web/components/WorkflowNode.tsx`).
  L'aperçu d'un template (3 lignes), l'introduction d'un carrousel (2) et le résumé d'un message rapide, d'une question ou
  d'un message RCS (1) sont coupés par `line-clamp` ; « Voir tout » / « Réduire » apparaît quand le texte dépasse (mesuré
  après rendu, `nodrag` : le clic ne déplace ni ne sélectionne le bloc). L'interrupteur « Messages en entier » de la barre
  déplie tous les blocs (`ApercuBlocCtx`, retenu sur le poste dans `localStorage`, clé `mba.builder.messagesEnEntier`).
  Les `{{n}}` d'un template se lisent par le nom de ce que le BLOC y envoie (`lireSourcesDuBloc`, `labelForSource`) ;
  une position que le bloc ne règle pas reste `{{n}}`, ses indices vivant dans le template.
- 🔴 **LE MÉNAGE DES TEMPLATES REMPLACÉS DANS UNE AUTOMATION** (spec § 5.1, lot 5). À chaque mise en ligne d'un scénario
  d'automation (la route, `set_shopify_message`, une version programmée), chaque template que la version d'avant
  envoyait, que la nouvelle ne nomme plus ET qui a été écrit depuis un bloc d'un scénario d'AUTOMATION (une ligne de
  `modeles_de_bloc` dont le scénario d'origine n'est pas au rayon général : `desModelesDAutomation`, décision 14) est
  programmé à l'oubli un quart d'heure plus tard (`programmerMenage`, travail `type: 'bloc'` de la file
  `shopify-oubli-modele`). Le worker relit sa marque et vérifie qu'aucun graphe de l'espace ne le nomme plus (publié,
  brouillon ou programmé, tous rayons : `nommeLeModele`) avant de le supprimer, sous la garde des campagnes actives.
  Jamais au rayon général (décision 14) ; un template choisi à la main ne part jamais.
- 🔴 **UN CONTACT RÉEL NE TOMBE JAMAIS DANS UN BROUILLON.** `grapheEditable(wf)` n'apparaît qu'à UN endroit
  des chemins d'exécution : l'entrée des lancements (`src/workflow/lancements.ts`), pour le seul type dont la
  politique joue le brouillon (`lien_de_test`, `graphe: 'brouillon_fige'`) ; tous les autres types jouent
  `wf.graph`. `tests/workflow-lancements.test.ts` exécute la colonne type par type, et l'inventaire de
  `tests/workflow-graphe-fige.test.ts` tient le reste de `src/`.
  🔴 Et ce brouillon, joué par son lien d'essai, ne fait partir ni e-mail ni appel API qu'un bloc publié À L'IDENTIQUE
  (même id, même type, mêmes données) ne porte pas (B10, livraison 7g-8, `sansTiersNonPublies`,
  `src/workflow/essai-tiers.ts`, au même point de passage) : un bloc neuf ou changé est vidé, traversé et nommé au
  journal (`nonJoueEnEssai`), sans quoi un brouillon écrit par Claude sur une consigne glissée enverrait par le mot de
  test. Un mot de test ne devient ni la phrase d'une bulle ni celle d'un lien de chaîne (`lireJetonDeTest`, refus 400).

**Conversations**

- `conversations` (`control_owner`, `assigned_to`, `archived_at`, `traitee_le`, `last_direction`,
  `escaladee_le`, `urgente_le` et `urgente_par`), `conversation_messages` (`media_id`, `media_mime`, `media_nom`), `conversation_evenements`
  (migration 0192, le journal que lit le panneau Détail de l'Inbox).
- 🔴 **LE JOURNAL DES ÉVÉNEMENTS D'UNE CONVERSATION** (`conversation_evenements`, `src/inbox/evenements.ts`) :
  assignée, désassignée, prise à l'agent de Meta, rendue à l'agent, passée à l'équipe par l'agent, traitée,
  archivée, signalée, urgente et leurs inverses, rouverte par un message du contact, et terminée par un agent IA
  (`sortie_agent`, sa règle d'arrêt dans la cause, écrit par `sortirDuBlocAgent`), et le bloc « Envoyer au MBA »
  qui a trouvé l'agent de Meta éteint (`mba_indisponible`, 0217, `noterMbaIndisponible`, le scénario dans la cause). Lu par
  `GET /tenants/:tenantId/conversations/:conversationId/detail` (`PgInboxStore.detailConversation`), les 50
  derniers, sous la règle d'écriture de `src/inbox/assignment.ts` (`ecritureSql`) : un acteur n'y lit que ce qu'il
  voit et peut écrire, sinon 404. Deux règles d'écriture, tenues par `PgInboxStore` et par lui seul :
  - **l'événement s'écrit DANS la requête du changement** (une CTE), jamais dans une seconde : deux écritures
    laisseraient une fenêtre où l'un existe sans l'autre. `tests/inbox-evenements.test.ts` compte, dans chaque
    écriture, autant d'`insert into conversation_evenements` que de requêtes ;
  - **seulement si la valeur a VRAIMENT changé** : l'état d'avant est lu dans un sous-select verrouillé
    (`for no key update`, le verrou que l'`update` prend lui-même ; `for update` bloquait aussi les insertions
    filles, message ou événement, dont la clé étrangère pose `for key share`), ou, pour un upsert, dans
    l'instantané de la requête. Réassigner au même, archiver
    l'archivée, libérer une libre n'écrivent rien. Sur le chemin de chaque message reçu, `rouverte` ne s'écrit
    que si `archived_at` ou `traitee_le` était posé avant et ne l'est plus : un message ordinaire n'écrit rien,
    une réaction sur une conversation seulement traitée non plus (elle ne retire pas ce statut), une réaction
    sur une conversation archivée écrit `rouverte` (elle la sort d'Archivé).
  ⚠️ **Une ligne porte un acteur OU une cause.** Les écritures reçoivent un `AuteurDuChangement` REQUIS
  (`{ collaborateur }` ou `{ cause }`) : les gestes de la console passent la session, les chemins automatiques
  leur cause (« automatique : campagne Rentrée », « automatique : scénario Bienvenue », celles de `CAUSES` dans
  `src/inbox/fil.ts`). Un acteur nul SANS cause est donc un collaborateur supprimé depuis (`on delete set null`),
  que l'écran dit « ancien collaborateur ». Un identifiant qui n'est pas un uuid (clé d'API, observation /ops,
  session sans identifiant) devient nul AVANT la base (`colonnesAuteur`), sans quoi le changement lui-même
  échouerait, et porte alors une CAUSE (`CAUSE_CLE_API`, `CAUSE_HORS_COMPTE`) : sans elle, une clé d'API se lisait
  « ancien collaborateur ». ⚠️ Les lignes écrites entre le déploiement de 0192 et ce correctif par une telle
  identité n'ont ni acteur ni cause : elles restent lues « ancien collaborateur ».
  ⚠️ La lecture (`detailConversation`) ne nomme que des collaborateurs DE L'ESPACE (`users.tenant_id =
  e.tenant_id`, pour l'acteur, la cible et l'assigné) : un identifiant qu'elle n'y retrouve pas se lit « ancien
  collaborateur ». Une assignation dont l'acteur est la cible est marquée `prise`, que l'écran dit « Prise en
  charge ».
  ⚠️ Côté détenteur du fil, s'écrit ce qui touche l'agent de Meta (`prise_mba`, `rendue_mba`, `passee_par_mba`)
  et, depuis 0194, les deux bornes d'une demande du Quantitatif > Performance : `escaladee` quand un geste qui
  ouvre une demande (`EcritureDuFil.ouvreUneDemande`, posé par `passerAUnHumain` et `prendrePourLEquipe`, et par
  eux seuls) fait passer un fil d'un robot (`app_workflow` ou `mba`) à l'équipe, drapeau d'escalade ou non, avec
  une cause qui nomme le scénario, l'agent IA ou la campagne (portée par l'appelant, qui l'exige) ; et
  `rendue_scenario` quand un fil `app_human` repasse à `app_workflow`. `escaladee` s'écrit aussi SANS bascule
  (`PgInboxStore.ouvrirUneDemande`, cause `CAUSE_REOUVERTURE`) quand un client rouvre une conversation « Traité » ou
  archivée que l'équipe tient encore, avant son délai de reprise (`ControleDuFil.remettreSiPersonneNeSuit`) : c'est
  une nouvelle demande pour elle, qui pose AUSSI la marque collante `escaladee_le`, dans la même requête que
  l'événement : le client attend l'équipe, et le délai ne la lui reprend plus tant que personne n'a répondu
  (décision du 2026-10-01). Le drapeau `escalade` d'une bascule, lui, ne pose que la marque, jamais l'événement. Un opérateur qui prend le fil en écrivant, et l'état d'attente
  d'une fin de parcours, n'écrivent rien. Les branches de l'agent de Meta passent AVANT `rendue_scenario` : un fil
  qui quitte `mba` reste `prise_mba`, et s'il va à l'équipe par un geste qui ouvre une demande, il écrit la prise
  PUIS `escaladee`. Une escalade qui sort la conversation d'Archivé ou de Traité le dit aussi (`desarchivee`,
  `non_traitee`, avec sa cause). Le type se lit sur
  les colonnes (le fil quitte `mba` : prise ; il y va : rendu), SAUF quand l'écriture le dit
  (`EcritureDuFil.rendAgentDeMeta`) : « Rendre la main » sur un fil que notre colonne croit déjà `mba`, quand l'agent
  est le répondeur, écrit `app_workflow`, et les colonnes y liraient une prise (en veille, c'en est une : le geste le
  lui reprend, `prise_mba`). La rétention est
  celle de la conversation (`on delete cascade`). La migration amorce le journal depuis l'état réel (cause
  `CAUSE_AMORCAGE`), une ligne par fait daté.
  ⚠️ **L'en-tête de la migration 0192 est inexact sur deux points** (relecture du 2026-09-29 ; le fichier est
  appliqué et ne se corrige pas, la vérité est ici) : l'amorçage lit `conversations` CINQ fois (une par branche de
  son `union all`), pas une ; et sa clé étrangère vers `tenants` pose, elle aussi, son verrou pendant la
  transaction. L'amorçage a recopié `assigned_by` et `signalee_par` sans filtrer l'espace : c'est pourquoi la
  lecture le filtre. ⚠️ Même chose pour l'en-tête de 0194, qui dit `escaladee` écrit « drapeau d'escalade posé » :
  vrai à son écriture, faux depuis le 2026-09-29, où c'est `ouvreUneDemande` qui décide (ci-dessus).
- 🔴 **LES DEMANDES DU QUANTITATIF > PERFORMANCE** (`GET /tenants/:tenantId/stats/performance`, garde admin et
  période des autres statistiques). Elles ne sont PAS stockées : `PgPerformanceStore.lire`
  (`src/stats/performance.pg.ts`) les reconstruit du journal, et `calculerPerformance` (`src/stats/performance.ts`)
  en tire les durées. Une durée stockée deviendrait fausse le jour où l'espace change ses horaires.
  - **Ouverture** : `escaladee` ou `passee_par_mba`, seulement si rien n'était ouvert, c'est-à-dire si l'événement
    d'ouverture ou de fin qui précède sur la conversation (`lag`) est une fin, ou s'il n'y en a pas. Deux passages
    sans fin entre eux font UNE demande. Un client qui rouvre une conversation « Traité » de l'équipe écrit un
    `escaladee` après le `traitee` qui a clos la précédente : la lecture en fait une nouvelle demande, sans rien
    savoir de plus, et son début est ce message du client.
  - 🔴 **Début** (le chrono part quand le CLIENT a écrit) : l'ouverture si, à cet instant, le dernier message
    significatif de la conversation est entrant ; sinon le premier message entrant qui suit l'ouverture et précède
    la fin. Significatif (`MESSAGE_SIGNIFICATIF_SQL`) : un entrant, un modèle sortant (`type = 'template'`), ou un
    sortant `origin = 'humain'` ; les autres messages d'un robot (scénario, agent IA, agent de Meta) ne rendent pas
    la balle au client. Sans entrant, la demande n'a jamais commencé et n'est comptée NULLE PART : une campagne
    « modèle puis passer à un humain » n'en compte que pour les destinataires qui répondent, datées de leur
    réponse. La période et le jour (Paris, `STATS_TZ`) se lisent sur le début : sa réponse et sa fin peuvent tomber
    après la période.
  - **Fin** : le premier `traitee`, `archivee`, `rendue_mba` ou `rendue_scenario` qui suit l'ouverture. Son auteur
    est l'acteur de l'événement ; nul AVEC une cause, c'est « automatique » (un geste sans auteur connu : délai de
    reprise, scénario qui reprend la conversation, y compris lancé depuis l'Inbox, clé d'API) ; nul SANS cause, ou
    introuvable dans l'espace, c'est un ancien collaborateur (la règle du journal, ci-dessus).
  - **Réponse** : le premier message `direction = 'out'` de l'équipe (`REPONSE_DE_L_EQUIPE_SQL`, le pendant SQL de
    `vautReponseDeLEquipe` : `origin = 'humain'`, écrit dans l'Inbox, texte, modèle ou RCS, ou `origin = 'mcp'` avec un
    `sender_user_id`, Claude au nom d'une personne ; une réaction n'en est jamais une, de Claude comme d'un humain)
    entre le début et la fin, attribué à son `sender_user_id`. Ni l'API, ni un assistant MCP derrière une clé, ni une
    campagne, ni un robot. La lecture rend aussi la DERNIÈRE réponse avant la fin. ⚠️ Limite connue : supprimer le
    compte d'un collaborateur met son `sender_user_id` à null (0017) ; ses réponses de l'Inbox restent comptées (à un
    ancien collaborateur), ses réponses par Claude cessent d'en être une, après coup.
  - **Durées** : en heures d'ouverture de l'espace (`tempsOuvre`, `src/lib/heures-ouvrees.ts` : jours civils du
    fuseau, ouvertures murales converties en instants, donc juste au changement d'heure). Un espace sans aucun
    créneau exploitable (`horairesExploitables`) est compté en temps brut, et la réponse le dit (`mode: 'brut'`).
    Les horaires lus sont ceux de `settingsStore.get`, défauts du serveur compris : ceux que l'écran Paramètres
    montre. Médiane et 90e centile en TypeScript, par interpolation (`percentile_cont`), `null` sans mesure.
  - 🔴 **Une fin automatique après une réponse s'arrête à la dernière réponse.** Le balayage ne rend jamais un fil
    dont l'escalade attend sa première réponse ; cette réponse efface la marque, et le balayage rend ensuite le fil
    au robot au bout du délai de reprise de l'espace (deux heures par défaut) compté depuis la DERNIÈRE réponse
    humaine, faute de « Traité ». Pour une demande close par un geste automatique et répondue, la résolution
    s'arrête donc à la dernière réponse avant la fin, sans quoi elle mesurerait le minuteur ; elle reste résolue.
  - ⚠️ **Les résolues SANS réponse sont une catégorie à part, hors du temps de résolution** : une demande close
    sans qu'aucun collaborateur ait répondu (archivée, marquée Traité, reprise par un scénario, ou rendue par le
    balayage quand le passage n'a pas posé de marque d'escalade) n'a pas de travail de l'équipe à mesurer.
  - **Par collaborateur** : la réponse va à celui qui a répondu le premier ; « demandes closes » compte TOUTES
    celles qu'il a closes, avec ou sans réponse, et la médiane de résolution ne porte que sur celles qui ont eu une
    réponse.
  - ⚠️ **« Encore ouvertes » et la plus ancienne portent sur TOUTES les demandes ouvertes en ce moment**, depuis le
    début de la mesure et quelle que soit la période : la lecture les rend en plus de celles de la période
    (`dansLaPeriode` à faux). Les autres compteurs sont ceux de la période, dont les demandes se partagent entre
    résolues, résolues sans réponse et encore ouvertes.
  - **Écriture des durées** (`fmtDuree`, `web/lib/performance.ts`) : en heures d'ouverture, jamais de jours (« 45 h
    12 ») ; un jour y vaudrait 24 heures ouvrées. En temps brut, les jours s'écrivent.
  - ⚠️ **La mesure démarre à l'application de 0194**, lue dans `public.schema_migrations`
    (`MIGRATION_DES_DEMANDES`) : avant elle, ni le passage d'un scénario ni le retour au scénario n'étaient datés,
    donc une demande de l'agent de Meta d'avant 0194 pouvait n'avoir jamais de fin. Aucune ouverture antérieure
    n'est comptée, et l'écran dit « mesuré depuis le ... ».
  - ⚠️ Le journal n'a d'index que par conversation : la lecture filtre l'espace sur `conversations` et sur le
    journal, puis descend par conversation, et relit tous les événements depuis le début de la mesure (les encore
    ouvertes n'ont pas de borne de date). Le début, qui coûte deux lectures de messages, n'est calculé que pour les
    demandes encore ouvertes ou qui peuvent commencer dans la période. À surveiller le jour où un espace porte des
    dizaines de milliers d'événements (`todo.md`).
- 🔴 **UNE ESCALADE EST « À TRAITER » TOUT DE SUITE** (`escaladee_le`, migration 0164), et TROIS chemins la
  posent : l'agent de Meta qui nous passe le fil (`control_passed`, sauf sur un fil qu'un parcours tient : Meta envoie
  aussi ce signal quand nous retirons le contact de la liste de son agent, et au clic sur un template routé vers nous,
  ce qui n'est pas une escalade), le bloc « passer à un humain » d'un
  scénario, et l'escalade d'un agent IA (une demande ouverte sans bascule la pose aussi, `ouvrirUneDemande`,
  ci-dessus). Les trois font la même promesse au client, et souffraient du même
  défaut : leur dernière phrase est SORTANTE, donc la conversation n'entrait dans le dossier qu'au message
  suivant du client. Elle devient `app_human`, entre dans le dossier même si la dernière phrase est sortante,
  et sort d'« Archivé » et de « Traité ». Elle y reste jusqu'à ce que quelqu'un agisse : la PREMIÈRE réponse
  d'un opérateur, « Traité », « Archiver » ou le bouton « Rendre la main » la clôt, et le balayage de reprise
  ne rend JAMAIS un fil escaladé à l'agent (arbitrage de Julien : on ne le lui rend qu'après une réponse
  humaine, puis les 2 h habituelles). Une réponse de Claude signée d'une personne (jeton OAuth) vaut celle d'un
  opérateur (`vautReponseDeLEquipe`, 2026-10-22) : sans elle, une Free qui répond par Claude restait escaladée pour
  toujours. Une clé d'API (agent tiers) reste un automate et ne la clôt pas.
  🔴 **Tout geste où un ROBOT reprend le fil la clôt aussi** (arbitrage de Julien du 2026-09-27) : l'agent de
  Meta à qui on rend le fil (accusé du dernier envoi, client que personne ne suit, fin de parcours dès son état
  d'attente) et un scénario lancé délibérément. Sans ça, la conversation restait dans « À traiter » pendant que
  l'agent répondait, ou collée pour toujours quand Meta refusait la remise (le balayage l'excluait).
  ⚠️ Un `standby` de Meta postérieur à l'escalade fait exception : il prouve que l'agent a repris le fil, et la
  clôt.
  🔴 CE QUI N'EST PAS UNE ESCALADE, et la nuance décide du sort du fil : un ÉCHEC (fenêtre de 24 h fermée à la
  reprise d'un parcours, envoi refusé, bouton qui ne mène nulle part) remonte bien la conversation à l'équipe,
  mais SANS le drapeau. Le contact vient d'écrire dans la plupart de ces cas, donc « À traiter » la porte déjà
  par son `last_direction` ; poser le drapeau n'ajouterait que la collance, et l'agent de Meta ne reprendrait
  plus jamais ce fil. Le choix se fait au POINT D'APPEL (`escalateToHuman(..., escalade)`), jamais dans le
  câblage, qui le relaie.
  ⚠️ DEUX POINTS D'APPEL NE RÉPONDENT PAS PAR OUI OU PAR NON, ils LISENT. Au DÉMARRAGE d'un scénario (le
  chemin des campagnes), le drapeau suit ce que le contact a reçu : un scénario qui ouvre directement sur
  « passer à un humain » sans rien envoyer poserait une escalade par destinataire, sur des gens à qui on n'a
  rien promis, et aucune action de masse ne les libère. Et au rattrapage d'un parcours resté sur un bloc
  d'agent IA sans session vivante, le drapeau suit le STATUT de la session close : `sortie` est une fin
  délibérée (c'est l'escalade de l'agent), `erreur`, `plafond` et `inactivite` sont des pannes.
  🔴 **La RAISON d'un envoi refusé sur une réponse ou un réveil s'écrit au journal des échecs de scénario**
  (`journaliserRefus` de l'exécuteur, vers `workflow_advance_failures`, « échec de scénario » à l'écran) : une ligne
  par contact et par bloc refusé, le nom du bloc, la raison rendue par l'envoi, puis l'issue (parcours arrêté et passé
  à l'équipe, ou autres messages de l'étape partis, sans rien dire de la suite). La ligne ne s'écrit qu'une fois l'état
  du parcours écrit : perdue, l'écriture dit qu'un autre traitement le tient. Au réveil fenêtre fermée, une ligne sur
  le premier bloc retenu (le bloc agent quand il est seul, avec sa propre raison), sauf pour un contact qui a dit STOP,
  puis une par refus de la partie exécutée. Jamais le STOP (WhatsApp, ou RCS : `MOTIF_DESABONNE_RCS`) ni l'absence
  d'accord marketing (des règles), ni un tour perdu. Au mieux : le journal en panne n'empêche ni l'arrêt ni le passage
  à l'équipe. Une erreur LEVÉE par le client Meta (131009...) ne passe pas par là : sur une réponse, le gestionnaire du
  webhook l'écrit telle quelle (`processWorkflowAdvance`, sans le bloc) ; au réveil, le balayage la journalise au
  serveur et reprend le parcours plus tard. Un refus au DÉMARRAGE n'y entre pas : sa raison remonte à l'appelant (la
  campagne l'écrit sur son destinataire), sauf quand un autre message de l'étape est parti, où elle se perd encore.
- 🔴 **LES DOSSIERS N'ONT PAS LA MÊME NATURE, et c'est ce qui décide de ce qu'on peut y ranger.**
  « Archivé » (`archived_at`), « Traité » (`traitee_le`) et l'affectation (`assigned_to`) sont des ÉTATS
  ÉCRITS ; « À traiter » est DÉRIVÉ (`A_TRAITER_SQL`, `src/inbox/store.pg.ts` : scénario qui ne tient pas le
  fil, dernier message qui n'est pas de nous OU escalade de l'agent de Meta en cours, pas marquée traitée),
  donc y ranger une conversation veut dire PRENDRE le fil ; et
  « Signalé » réunit DEUX sources, le constat de l'analyse (`conversation_analysis.abusive`) et un
  signalement humain (`signalee_le`, migration 0123). ⚠️ Les deux sources restent SÉPARÉES : `abusive` est
  recalculé à chaque ré-analyse, un signalement humain écrit dedans disparaîtrait au passage suivant. La
  liste rend `signaleeMain` pour que l'écran sache quoi proposer.
- 🔴 **L'ÉTIQUETTE D'UNE LIGNE DIT SON DOSSIER, PAR LA MÊME CONDITION.** `listConversations` rend aussi `aTraiter`
  (`archived_at is null` et `A_TRAITER_SQL`, comme le compteur), `signalee` (l'union des deux sources ci-dessus, comme le
  filtre) et `archivee` ; la console en tire les pastilles de chaque ligne et de l'en-tête du fil par une seule règle
  (`pastillesStatut`, `web/lib/inbox-rangement.ts`). Une condition recopiée autrement que celle du dossier ferait dire
  à la ligne autre chose que l'endroit où elle apparaît : `tests/integration/inbox-compteurs.integration.test.ts` compare
  chaque drapeau à l'appartenance au dossier, dans les deux sens.
- 🔴 **« URGENT » EST UNE DÉCISION, ÉCRITE, ET LA SEULE MARQUE QUI CHANGE UN ORDRE** (`urgente_le`, `urgente_par`,
  migration 0216). Posée ou retirée par tout rôle de la console (`POST .../urgent` et `.../ne-plus-urgent`, auteur pris
  dans la session) ou par l'outil `mba_marquer_urgent` d'un agent IA (`marquerUrgenteParWaId`, la conversation du
  contact du tour, `urgente_par` nul et l'agent nommé dans la cause de l'événement ; il ne quitte pas sa session).
  Poser une urgence déjà posée garde la première (heure, auteur) et n'écrit rien. Sans lien avec
  `conversation_analysis.urgence`, la note de l'analyse : même séparation que `signalee_le` et `abusive`.
  ⚠️ **« Traité » et l'archivage la lèvent** quand ils se posent (`basculerRangement`, dans la même requête, avec
  `urgence_levee` au nom du même auteur, un seul `insert` pour les deux événements) ; les retirer ne la remet pas.
  Le dossier « Urgent » lit `urgente_le is not null`, le prédicat exact de `conversations_urgentes_idx`, hors
  archivées.
- 🔴 **« À TRAITER » MET LES URGENTES EN TÊTE, ET C'EST LE SEUL DOSSIER QUI CHANGE D'ORDRE** : `order by
  (urgente_le is not null) desc, last_message_at desc, id desc`, quand tous les autres gardent
  `last_message_at desc, id desc`. Le curseur de ce dossier porte donc le RANG d'urgence en tête de son tuple
  (`ListConversationsOptions.before.urgente`, paramètre `beforeUrgente`), tel que la page précédente l'a rendu et
  jamais relu en base : sans lui, une page qui s'arrête à la frontière entre urgentes et non urgentes reprend au
  mauvais endroit (des doublons d'un côté, un trou de l'autre), sans erreur. Absent, il vaut « non urgent ».
- 🔴 **UN MESSAGE DU CONTACT ROUVRE, DANS L'ÉCRITURE QUI L'ENREGISTRE** (`upsertConversationByWaId`) : il
  sort d'Archivé et retire « Traité ». Le chemin appelant décide (`rouvre: { archive, traite }`), jamais la
  dépendance partagée : un envoi automatisé ne rouvre rien. ⚠️ Une RÉACTION emoji sort d'Archivé mais ne
  retire pas « Traité » ni ne change `last_direction` (arbitrage du 2026-09-19) ; `last_direction` n'est lu
  QUE par « À traiter ». « Traité » n'est pas exclusif : la conversation reste dans « Tout ».
  ⚠️ **Un fil SANS AUCUN message n'entre pas dans « À traiter »** (2026-09-23) : c'est le cas d'une
  conversation qu'un opérateur vient d'OUVRIR depuis la fiche d'un contact. Le dossier veut dire « la balle
  est dans notre camp », et l'ouvrir soi-même ne met la balle dans aucun camp. Elle y entre au premier
  message du contact. ⚠️ Un `last_direction` nul voulait dire « on ne sait pas » jusqu'à la reprise de la
  migration 0130 ; il veut dire « aucun message » depuis, et c'est ce qui autorise à l'exclure.
- 🔴 **UNE PIÈCE JOINTE REÇUE N'EST PAS COPIÉE CHEZ NOUS** : on garde l'identifiant de Meta et on sert les
  octets à la demande (`lireMediaRecu`, `src/inbox/media-entrant.ts`). Meta efface un média REÇU au bout de
  SEPT jours (`DUREE_MEDIA_RECU_JOURS`, mesuré ; trente jours ne vaut que pour ce qu'on téléverse) : le fil
  rend `mediaExpire`, la route rend 410 `media_expire`. Seules les images matricielles se servent `inline`,
  tout le reste en `attachment` + `nosniff` (`MIMES_AFFICHABLES`, parité avec l'écran tenue par un test).
  🔴 **Côté console, le type est REVU avant toute URL d'objet** : `requestBlob` (`web/lib/http.ts`) retype par
  `typeDeBlobSur` (`web/lib/piece-jointe.ts`) ; ne gardent leur type que les images affichables, l'audio, la vidéo et le
  PDF, le reste devient `application/octet-stream`. Une URL `blob:` vit dans l'origine de la session : un vocal annoncé
  `text/html` y exécutait son script dès qu'on ouvrait son adresse (mesuré, `web/e2e/inbox-vocal.spec.ts`).
  Plafond propre, `MEDIA_ENTRANT_TAILLE_MAX_KO`, indépendant de la transcription.
- 🔴 **UN AGENT PREND ; IL NE RÉAFFECTE QUE SI UN ADMIN L'Y AUTORISE** : `peutPrendre` (`src/inbox/assignment.ts`),
  conversation à personne ou gardée par un de ses groupes, et `agents_peuvent_prendre` activé (ou encadrement).
  L'écriture est CONDITIONNELLE (`prendreSiLibre`, `assigned_to is null` et le groupe permis dans le `where`) ; la
  liste rend `peutPrendre` par la même règle. Réaffecter : `peutReaffecter`, ses propres conversations seulement, et
  seulement si `agents_peuvent_reaffecter` (Business et Entreprise, coupé par défaut), vers les cibles de
  `cibleAutorisee` (les membres et groupes de ses groupes, tout le monde s'il n'est dans aucun).
- 🔴 **`control_owner` et `assigned_to` sont ORTHOGONAUX** : le premier dit QU'EST-CE QUI parle (scénario,
  humain, agent Meta), le second QUEL HUMAIN s'en occupe. Une conversation peut être affectée ET tenue par le
  scénario. La règle d'accès vit dans `src/inbox/assignment.ts`, PURE, et ne reçoit même pas `control_owner` :
  si quelqu'un le lui passait, le code ne compilerait plus. Griser un bouton ne protège rien, le refus vient
  du serveur.
- 🔴 **`control_owner` NE S'ÉCRIT QUE DANS `src/inbox/fil.ts`** (`creerControleDuFil`, construit une fois par
  processus dans le socle). Chaque geste y a son nom (un humain écrit, « Reprendre la main », « Rendre la main »,
  fin de parcours, remise sur accusé, client que personne ne suit, reprise pour un scénario, réponse de campagne
  « Inbox », passage à un humain, passation de l'agent de Meta, entrant `standby`, balayage), et le module porte
  seul ce que chacun faisait à sa façon : **Meta d'abord, la colonne ensuite, rien d'écrit sur un refus** (deux
  exceptions : l'état d'attente `app_human` d'une fin de parcours, posé avant la remise ; la marque d'accusé,
  consommée avant l'appel), un **rejeu** pour toute reprise (le retrait de la liste), jamais pour une remise,
  et la **marque d'escalade**. `tests/fil.test.ts` exécute la table contre un faux Meta, un dépôt et une liste en
  mémoire, refuse tout autre appelant de l'écriture ou du `release`, tout autre appelant de la liste que
  `src/mba/liste.ts`, et toute trace de `take`. Trois règles qui y vivent :
  - **agent de Meta allumé, aucun numéro connecté : la colonne ne bouge pas vers l'agent**, quelle que soit la
    porte (balayage, fin de parcours, client qui revient, bouton, qui répond alors 409) ;
  - **un démarrage que le CLIENT déclenche ne prend pas le fil à un opérateur** (`saufOperateur` : l'automation
    d'une publicité, le routage d'un lead, le scénario d'un widget ; la réponse de campagne « Inbox » laisse un fil d'opérateur tel quel) ;
    les lancements EXPLICITES (campagne, Inbox, lien de chaîne, `/v1/sends`, jeton de test, relais de l'agent de
    Meta) le prennent, opérateur compris.
    ⚠️ La garde lit NOTRE colonne, que `processInbound` corrige d'abord. Un lead arrivé en `standby` y fait écrire
    `mba` (`entrantEnStandby` : Meta fait autorité) dès que la conversation n'est pas escaladée, ou que le
    `standby` est daté après l'escalade ; le routage voit alors un fil de l'agent de Meta et le reprend pour le
    scénario de la publicité, comme le scénario d'un widget le reprend pour le sien. Elle ne protège donc un opérateur que là où notre colonne le dit encore maître du
    fil : un entrant `messages` (le cas mesuré de tous les entrants), ou un `standby` antérieur à une escalade ou
    non daté ;
  - **la réponse à une campagne « Inbox » prend le fil pour l'ÉQUIPE** (`app_human`) : la remise « personne ne
    suit » du même job le voit et s'abstient, aucune automation ne démarre (`app_workflow` seul le permet).
    🔴 **À la PREMIÈRE réponse seulement, et à la campagne la PLUS RÉCENTE** (relecture du lot 4,
    `PgCampaignRepo.campagneAssignanteDuContact`). La requête choisit d'abord la dernière campagne servie au
    contact, puis regarde si elle porte un devenir ou une affectation : une campagne plus récente qui ne décide
    de rien masque une ancienne campagne « Inbox ». Et elle rend `premiereReponse` (au plus un entrant depuis
    `sent_at`, celui qu'on traite), sans lequel `assignerReponse` ne prend pas le fil. Sans ces deux règles, une
    campagne « Inbox » SANS affectation, qui ne pose jamais `assigned_to`, reprenait le fil à chaque message du
    contact, pour toujours : elle défaisait un « Rendre la main » et figeait le scénario d'une campagne envoyée
    depuis. L'affectation, elle, garde sa seule borne `assigned_to is null`.
  ⚠️ Un entrant `standby` est corrigé AVANT l'affectation dans `processInbound` (relecture du lot 4) : dans l'ordre
  inverse, une première réponse de campagne « Inbox » arrivée en `standby` était prise pour l'équipe, puis réécrite
  `mba` par ce même `standby`, alors que Meta venait de nous céder le fil ; la prise n'ayant lieu qu'une fois, rien
  ne la refaisait.
- 🔴 **LA REMISE « PERSONNE NE SUIT » SUIT LE MODE** (RC6, `remettreSiPersonneNeSuit`, un `switch` sans `default` :
  un mode ajouté ne compile pas sans sa branche). Mêmes gardes, dans le même ordre, pour tous (délai de l'équipe,
  parcours en attente, numéro bloqué), puis : `mba` confie à Meta ; `agent` et `scenario` passent les gardes d'un
  robot (redélivrance, réaction seule, fil de test, contact désabonné ou bloqué, numéro) et démarrent l'agent IA ou
  le scénario (`DepsControleDuFil.repondeur`, REQUIS, liaison tardive du socle) ; `equipe` passe le fil à l'équipe.
  Un fil de l'équipe dont le délai est écoulé revient d'abord à `app_workflow` pour un robot (son lancement ne le
  prend jamais à un opérateur). Une RÉACTION ne démarre rien (`reactionsSeules`, lu sur le TYPE par la remise, jamais
  sur un texte vide, puisque le message « à côté » confié plus bas arrive sans texte). Si le robot ne peut pas
  répondre (crédit épuisé, modèle absent, agent inactif, scénario injouable, lancement refusé), la conversation passe
  à l'équipe avec une demande. Hors du mode `mba`, « Rendre la main », la fin de parcours et le balayage laissent le
  fil à `app_workflow`, et le prochain message relance le répondeur du mode ; le message « à côté » d'un parcours qui
  finit va à ce répondeur (`WorkflowExecutorDeps.confierAuRepondeur`, par cette même remise).
- 🔴 **UNE CAMPAGNE PEUT DÉSIGNER LE RÉPONDEUR DE SA PREMIÈRE RÉPONSE** (2026-10-30, migration 0263,
  `campaign_etages.repondeur` et `repondeur_agent_id`, plan `docs/superpowers/plans/2026-10-30-repondeur-par-etage.md`).
  Sous « le répondeur automatique prend la main » (`devenir: 'mba'`), un étage WHATSAPP désigne l'agent de Meta ou un agent
  IA actif (une réponse RCS ou e-mail ne passe jamais par la remise : refusé ailleurs) ; nul = le répondeur de l'espace. La remise lit `PgCampaignRepo.repondeurDeLaReponse` (la campagne la plus
  récente servie au contact, choisie avant le filtre, l'étage de `etage_courant`, la PREMIÈRE réponse depuis l'envoi,
  réactions non comptées) et, après ses gardes, le répondeur désigné REMPLACE le mode pour ce seul message : un agent IA
  par la branche `agent` (son lancement retire le contact de la liste de Meta avant de parler, jamais deux voix),
  l'agent de Meta par la branche `mba` s'il est allumé sous l'offre, sinon frise `mba_indisponible` et l'équipe. Une
  seule garde lit la campagne avant : en mode `equipe`, un fil de l'équipe au délai écoulé revient au répondeur désigné,
  comme le balayage le rendrait à son passage (un opérateur dans son délai, une escalade sans réponse gardent l'équipe).
  L'agent de Meta désigné ne prend ni redélivrance ni réaction seule. À la création, l'agent IA est lu scopé à l'espace et
  doit être actif, et l'agent de Meta hors de l'offre est refusé en 402 (`preparerCampagne`). Les messages suivants
  suivent de nouveau le mode : un agent IA clos rend la main au répondeur de l'espace, l'agent de Meta garde le contact
  tant qu'il est sur sa liste. ⚠️ Aucune fenêtre de temps, comme pour le devenir « Inbox » : une campagne ancienne décide
  du premier message d'un contact qui ne lui a jamais répondu.
- 🔴 **L'AGENT DE META EST TOUJOURS EN MODE LISTE, ET C'EST LA PLATEFORME QUI TIENT LA LISTE** (mesuré le
  2026-09-29). Un contact absent de la liste n'entend jamais l'agent, même quand Meta lui a rendu le fil : c'est
  le seul interrupteur par contact que Meta nous donne. L'action `take` de `thread_control` ne nous rendait rien
  (200 sans effet, ou la phrase de passation de l'agent au client) : elle n'existe plus. Deux gestes, dans
  `src/inbox/fil.ts`, sur `src/mba/liste.ts` :
  - **confier** = ajouter le contact à la liste (Meta en E.164, PUIS la ligne de `mba_liste` avec l'identifiant
    rendu, l'ajout défait si la ligne échoue ; un contact déjà dans notre table ne coûte aucun appel ; le 400
    sans code que Meta rend sur un doublon se résout par UNE relecture), puis `release`. Agent éteint, aucun
    numéro, ou fil de test sur un chemin automatique (seules les conversations marquées avant le 2026-10-03 le
    sont : le lien de test ne marque plus rien) : rien. 🔴 Un `release` refusé APRÈS la liste n'est pas une
    erreur : c'est la liste qui décide si l'agent parle, et Meta refuse le `release` quand son agent tient déjà
    le fil, ce qui arrive après tout modèle (essai réel du 2026-09-30). Il est journalisé et le contact est
    confié ; si nous tenions en fait le fil, le prochain message arrive chez nous et la remise le rejoue ;
  - 🔴 **la liste TOURNE** (2026-10-08) : Meta la plafonne à 20 contacts par numéro (`PLAFOND_LISTE`, page
    agent-allowlist, 400 au-delà). Quand celle du numéro est pleine dans notre table, le contact dont la
    conversation est la moins récemment active (le plus tardif de son dernier message et de son entrée sur la liste,
    `PgListeStore.moinsActive`) sort AVANT l'ajout ; si Meta la dit pleine alors que notre table ne l'était pas
    (relecture à 20 entrées sans ce contact), un autre sort et l'ajout est tenté UNE fois de plus. Un 400 sur une
    liste qui n'est pas pleine ne fait sortir personne. Le droit de faire sortir quelqu'un est REQUIS à chaque ajout
    (`faireDeLaPlace`) : le balayage d'inactivité ne l'a pas (il confierait en rafale des fils endormis, ferait sortir
    ceux qui parlent à l'agent et brûlerait le quota de Meta, partagé par tous les espaces), et un identifiant qui
    n'est pas un numéro non plus ; liste pleine, ils lèvent `ListePleine` sans aucun appel. Le contact sorti qui
    réécrit arrive en `standby` hors liste, et la remise le confie de nouveau. C'est un pont : au-delà de 20 conversations simultanées avec l'agent, la
    liste « bat », et la cible est le routage de Meta (Conversation Routing), qui ne se règle que dans Meta Business
    Suite ;
  - **reprendre** = retirer le contact (Meta, avec le numéro et l'identifiant gardés, PUIS la ligne ; un 404
    vaut retrait ; un rejeu sur une erreur rejouable, jamais deux ; absent de la table, aucun appel). 🔴 Il ne
    dépend pas de l'allumage de l'agent : une ligne présente se retire même agent éteint, sinon l'agent
    répondrait à ce contact le jour où on le rallume. `false` = refus de Meta, et chaque appelant garde son
    comportement de refus (409 dans l'Inbox, démarrage de scénario annulé avec le motif « le contact n'a pas pu
    être retiré de la liste de l'agent de Meta », lead `reprise_refusee`). Une panne de `mba_liste` LÈVE, elle
    n'est jamais rendue comme un refus : le job ou la requête échoue et se rejoue ;
  - 🔴 **un STOP fait sortir de la liste, 2 minutes après** (2026-11-26) : `creerOptOutEntrant` (`src/mba/retrait-stop.ts`),
    le STOP des deux files de réception (`webhook`, `application-entrant`), écrit la fiche `opted_out` PUIS, si le contact
    est sur la liste, enfile `mba-retrait-stop` à `DELAI_RETRAIT_STOP_MS` : Meta fait taire l'agent dès que le contact
    sort, et retiré à l'instant, il perdrait la confirmation que l'agent prépare. Le job fait `retirer`. Une panne de la
    lecture ou de l'enfilement est journalisée et ne fait jamais échouer le désabonnement. Sans effet en `EVERYONE`, où
    seule la consigne STOP joue.
  🔴 **L'audience suit le répondeur** (2026-11-20) : `EVERYONE` quand l'agent de Meta est le répondeur de l'espace,
  `ALLOWLISTED_ONLY` sinon (`audienceVoulue`). Elle s'aligne chez Meta (`creerAlignerAudience`, au mieux, jamais
  bloquante) après chaque geste qui change le répondeur ou l'allumage : « Qui répond au client » (juste après le réglage,
  avant le vidage de la liste qui peut lever), l'interrupteur de l'Accueil, l'onglet Aperçu, la mise en service de
  l'assistant. 🔴 Le filet : `realignerLesAudiences` (tâche `audience-mba` du worker, au démarrage puis toutes les
  15 min) réaligne chaque espace qui a un numéro relié, sous son offre (`sousLOffre`) ; il rattrape un alignement en
  échec et les chemins qui changent le répondeur sans geste (une offre retirée, `PUT /settings` qui éteint le drapeau,
  une course avec le passage de main). Un espace dont Meta refuse la lecture (403, le plus souvent les conditions de
  l'IA de Meta jamais acceptées : onze espaces le 2026-11-20) est mis de côté 6 h (`PAUSE_AGENT_INACCESSIBLE_MS`), avec un
  avertissement, au lieu d'une erreur et d'un appel à Meta toutes les 15 minutes. Une écriture des réglages (`modifierSettings`, dont le
  passage de main que le balayage réécrit à chaque ouverture et fermeture des heures ouvrées) GARDE l'audience que Meta
  avait : l'imposer effaçait chaque jour l'`EVERYONE` de MUTAC, et un inconnu restait sans réponse. ⚠️ En `EVERYONE`,
  l'agent répond aussi aux réponses à nos modèles, sauf si le routage des conversations de Meta Business Suite les
  adresse à Messaging Me (réglé à la main ; la fiche d'aide du répondeur de Meta le décrit). L'allumage, lui, impose la
  liste et suit l'ordre de Meta : l'audience, une relecture, puis `rollout.enabled` (`ecrireRollout`) ; l'agent ne
  s'ouvre à tout le monde qu'à l'alignement qui suit. Une
  relecture qui ne rend pas encore la liste est refaite UNE fois après `RELECTURE_AUDIENCE_ATTENTE_MS` (Meta
  peut propager avec retard) ; toujours pas, on n'allume pas. 🔴 Allumé, l'agent reçoit la consigne STOP
  (`poserConsigneStop`, `src/mba/consigne-stop.ts`) s'il n'en a aucune de ce titre, APRÈS le PUT qui allume et sans
  jamais faire échouer l'allumage : quand Meta lui envoie les messages libres, il reçoit le STOP en même temps que nous,
  et sa consigne est le seul levier qui joue avant sa réponse. Une liste de consignes illisible ne crée rien. Les trois chemins d'allumage écrivent ensuite
  notre drapeau `tenant_settings.mba_enabled`, que toute la mécanique de la liste lit : `mba-activation`
  (l'Accueil), `rollout` (l'onglet Aperçu) et la mise en service de l'assistant. Le PATCH des réglages refuse
  `aiAudience` (400), et la liste n'a plus de route : une entrée posée à la main échapperait à notre table.
- 🔴 **AUCUN MODÈLE NE PART VERS UN CONTACT DE LA LISTE** : `MetaClientFactory.clientForTenant`, par où passent
  tous les envois, enveloppe `sendTemplate` et `sendMarketing` d'un retrait préalable (`listeDeLAgent`, requise
  comme `numerosDelies`). Un modèle rend la conversation à l'agent chez Meta : sur la liste, l'agent répondrait
  à la réponse du contact à la place du scénario. Retrait refusé : le modèle ne part pas
  (`RetraitDeLaListeRefuse`, une `MetaApiError` 503 que `classify` range en rejouable et qui n'est jamais un
  plafond du numéro ; la campagne marque le destinataire en échec avec ce motif, l'Inbox l'affiche, le scénario
  suit son chemin d'échec d'envoi). Le retrait cherche la ligne sous les deux formes du numéro
  (`formesDuNumero`) : le modèle part vers le numéro de la fiche, la ligne porte le `wa_id` du webhook, et les deux
  diffèrent pour un mobile brésilien d'avant le 9 ou un mobile mexicain (`521`). Coût : une lecture par modèle, un
  appel à Meta pour les seuls contacts de la liste. Un message libre ne retire rien : il nous donne la conversation.
- 🔴 **UN MESSAGE QUE PERSONNE NE PREND EST CONFIÉ À L'AGENT, QUI Y RÉPOND TOUT DE SUITE**
  (`remettreSiPersonneNeSuit`) : après ses gardes (agent allumé, aucun parcours en attente, pas d'opérateur dans son
  délai de reprise, ci-dessous),
  confier, écrire `mba`, puis `agent_event` `message_sans_suite` avec le texte reçu (`src/mba/evenement.ts` ; le
  corps enregistré, donc `[audio]` pour un vocal, dont la transcription ne se fait qu'à la demande).
  Plusieurs messages du même contact dans un lot : un seul geste, textes bout à bout, dans la borne de 4 096
  caractères (`processRemiseMbaEntrant` ; `rendreLesFilsSansReponse` fait de même pour les leads). 🔴 Si confier
  échoue, aucun événement, et la conversation passe à l'équipe (`app_human`, cause « l'agent de Meta n'a pas pu
  prendre la conversation ») : laissée `app_workflow`, elle sortait d'« À traiter » sans réponse, cas
  systématique d'un identifiant qui n'est pas un numéro. Sur une conversation DÉJÀ confiée (sur la liste et
  `mba`), l'événement ne part que si Meta vient d'accepter le `release` : nous tenions donc le fil et l'agent n'a
  pas vu ce message. Refusé, son agent tient déjà le fil : c'est la réponse « à côté » d'un scénario, transmise
  par la fin du parcours dans le même lot, et un second événement ferait répondre l'agent deux fois. Un
  événement refusé est journalisé, la colonne reste `mba`. « Rendre la main », la fin de parcours et le balayage
  confient SANS événement : l'agent parle au prochain message du client.
  🔴 **ACCEPTÉ N'EST PAS TRAITÉ.** Chaque `message_sans_suite` accepté est confié au suivi de son issue
  (`DepsControleDuFil.suiviDesEvenements`, requis) : une tâche de la file `agent-evenement-issue`
  (`src/mba/issue-evenement.ts`) lit `GET /{numéro}/agent_event/{id}` 20 s plus tard (trois lectures au plus). Sur
  `failed` passager (`internal_server_error`, `agent_temporarily_unavailable`), l'événement est renvoyé UNE fois ; un
  échec définitif (renvoi en échec ou refusé, autre cause) passe la conversation à l'équipe
  (`prendrePourLEquipe`, `CAUSE_FILET`), donc dans « À traiter ». Renvoi et filet sont gardés : fil toujours `mba`,
  et ni le client ni l'agent n'ont écrit depuis l'envoi (identifiants de message relevés à l'envoi, jamais
  d'horloge). Toute issue se journalise (`agent_event_issue`). Mesuré : après des messages en texte libre d'un
  scénario, Meta échoue sur TOUT événement de la conversation jusqu'à ce que le client réécrive.
- ⚠️ **LA PURGE RGPD RETIRE AUSSI LE CONTACT DE LA LISTE** : `purgeMany` supprime sa ligne de `mba_liste` dans
  sa transaction et la rend, et la route retire l'entrée chez Meta APRÈS avoir répondu (au mieux, journalisé,
  suivi par `TravauxEnVol` pour que l'arrêt de la copie l'attende) : un appel à un tiers ne se fait pas dans une
  transaction qu'il retiendrait, et une grosse purge attendant Meta dépasserait le délai de Cloudflare.
- ⚠️ `on delete set null` sur l'affectataire : supprimer un membre LIBÈRE ses conversations. Une conversation
  que plus personne ne peut prendre serait invisible et sans réponse.
- ⚠️ `control_changed_at` se rafraîchit à CHAQUE réponse humaine sur un fil `app_human`
  (`PgInboxStore.recordOutbound`) et à chaque « Traité » posé sur un tel fil (`basculerRangement`, dans la même
  requête ; le retirer et archiver n'y touchent pas) : le compte à rebours de reprise court depuis le plus tardif
  des deux. Reposer le même détenteur, lui, ne le rafraîchit pas (`setControlOwner` n'écrit rien), et « Traité » ne
  rend pas la main.
- 🔴 **« UN PARCOURS TIENT LE FIL » EST UNE SEULE RÈGLE, ET AUCUNE PORTE AUTOMATIQUE NE LA CONTOURNE**
  (`src/inbox/parcours-tient-le-fil.ts`). Un fil `app_workflow` appartient au scénario quand un parcours du contact,
  dans cet espace, attend ou dort et a écrit son état depuis moins de 24 h (`DELAI_PARCOURS_TIENT_LE_FIL_MS`, que
  `CONTROL_WORKFLOW_TIMEOUT_MS` reprend ; la soupape d'un parcours abandonné), OU quand le scénario ou une campagne lui a
  écrit il y a moins de 2 minutes SANS que le contact ait répondu depuis (la fenêtre du démarrage : `runFrom` envoie
  avant d'écrire le parcours ; seuls les envois d'origine `scenario` et `campagne` comptent, jamais l'écho de l'agent de
  Meta ; et la première réponse du contact la ferme, sans quoi sa réponse à une campagne sans scénario était ignorée de
  toutes les portes). Le signal de passation de Meta ajoute sa propre marge : 2 minutes après qu'un robot a pris le fil
  (`control_changed_at`), l'écho de notre reprise peut précéder tout envoi. La date de prise du fil n'y
  entre pas : nulle pour une conversation née d'un envoi, jamais rafraîchie quand un scénario démarre sur un fil déjà à
  lui. Les portes automatiques qui l'appliquent : le signal de passation de Meta (`marquerEscalade`), le balayage
  (`listHeldControl`, rejouée avant de confier et à l'écriture, `rendreApresInactivite`), la remise à l'arrivée d'un
  message (une Attente comprise), le mode « Votre application », et la prise par l'équipe (campagne « devenir Inbox »,
  filet de l'agent de Meta). Les gestes délibérés (opérateur, HubSpot, le scénario lui-même) et le `standby` de Meta en
  sont exemptés. Un message du contact pendant une Attente ne coupe donc pas le scénario : il repart à son réveil, et
  personne ne répond d'ici là (décision de Julien du 2026-11-19). `tests/parcours-tient-le-fil-inventaire.test.ts` refuse
  un geste neuf qui retire le fil sans être classé. Sans cette règle, mesuré les 18 et 19 novembre (SANDBOX, MUTAC) : le clic sur un bouton de template allait à
  l'IA, ou le parcours était gelé à la réponse suivante ou au réveil de son Attente, sans une ligne au journal des
  échecs.
- 🔴 **LE DÉLAI DE REPRISE EST UNE SEULE RÈGLE, À DEUX LECTEURS** (`repriseDue`, `src/inbox/delai-reprise.ts`) : le
  balayage (`runControlSweep`) et la remise « personne ne suit ». Une escalade sans réponse n'est jamais échue, un
  délai absent ou nul garde la main, un fil non daté est échu. Le délai de l'espace
  (`tenant_settings.control_handback_seconds`) prime sur `CONTROL_HUMAN_TIMEOUT_MS`. La fenêtre de service n'en fait
  pas partie : le balayage saute une fenêtre fermée, la remise part d'un message du client, qui vient de l'ouvrir.
  Délai échu, un client qui écrit dans un fil `app_human` est donc confié TOUT DE SUITE à l'agent de Meta (s'il est
  allumé), qui répond à ce message ; l'écriture de `mba` ne prend que depuis `app_human` et sans escalade venue
  entre-temps (`only`, `saufEscalade`), sous la cause « le contact réécrit après le délai de reprise ». Avant le
  délai (ou délai à 0, ou agent éteint), le fil reste à l'équipe, et si CE message vient de rouvrir la conversation
  (`recordInbound` rend `rouverte`, `processInbound` le garde par message, le job le passe à la remise, sans relecture
  qui ferait une course), une demande s'ouvre pour elle, avec l'escalade (`escaladee`, ci-dessus) : passé le délai,
  elle reste à l'équipe tant que personne n'a répondu. Une réaction n'en ouvre pas.
- 🔴 **`conversation_messages.body` N'A PAS LE MÊME SENS DANS LES DEUX DIRECTIONS, et tous ses lecteurs
  en dépendent.** Sur un message ENTRANT, `body` porte ce que le client a ÉCRIT, et `traduction` porte
  notre lecture dans la langue de l'opérateur. Sur un message SORTANT, `body` porte ce qui est PARTI,
  donc le texte traduit quand l'opérateur a fait traduire sa réponse, et `redaction_origine` porte ce
  qu'il avait écrit. Le principe est le même des deux côtés : **`body` est ce que le CLIENT a vu ou
  écrit**, jamais notre version de confort.
  ⚠️ Les lecteurs de `body` héritent donc de ce sens : l'aperçu de l'Inbox, l'historique donné à
  l'agent, l'analyse de conversation et l'export lisent ce que le client a vu. C'est cohérent, et c'est
  ce qui fait foi le jour d'un litige.
  ⚠️ `traduction_langue` est bornée aux deux langues de la console (`fr`, `en`) par un CHECK : une
  valeur hors de cet ensemble ne serait jamais reconnue comme « déjà traduit », et la même traduction
  serait repayée à chaque ouverture du fil.
- 🔴 **UNE REQUÊTE DE FIL PEUT DURER PLUS LONGTEMPS QUE LA PÉRIODE DE RAFRAÎCHISSEMENT, et l'écran en
  tient compte.** Le fil se redemande toutes les 4 secondes ; traduire ses entrants s'accorde jusqu'à
  20 secondes. Un tour qui tombe pendant qu'une requête est en vol PASSE SON TOUR
  (`enCoursRef`, `web/app/inbox/page.tsx`) au lieu de l'annuler : annuler ne fait qu'abandonner la
  réponse, l'appel au modèle est déjà parti et déjà facturé. C'est une borne de dépense, pas un confort,
  et elle est tenue par `web/e2e/inbox-traduction-polling.spec.ts`, qui COMPTE les requêtes.

**Réglages d'espace** (`tenant_settings`, une ligne par tenant, aucun défaut « allumé »)

| Colonne | Ce qu'elle gouverne |
|---|---|
| `mba_enabled` | l'agent Meta Business Agent est actif sur cet espace |
| `repondeur_mode` | qui répond au client (§ 4.4, 0217, 0224) : `mba`, `agent`, `scenario`, `equipe` (défaut) ou `application`. Le seul écrivain est `choisirRepondeur` ; `setMbaEnabled` le change aussi, dans la même instruction que le drapeau (allumer quand personne ne répond passe en `mba`, éteindre en `mba` passe en `equipe`) |
| `repondeur_agent_id` | l'agent IA du mode `agent` (0209). CHECK à sens unique `tenant_settings_repondeur_agent_chk` : non nul seulement en mode `agent`. Clé étrangère en `on delete set null` : supprimer l'agent laisse le mode `agent` sans agent, lu `equipe` |
| `repondeur_workflow_id` et `repondeur_delai_scenario_s` | le scénario du mode `scenario` et son délai (1 h à 30 jours, 24 h par défaut), même règle à sens unique (`tenant_settings_repondeur_scenario_chk`), clé étrangère en `on delete set null` vers `workflows` |
| `repondeur_adresse_id` | l'adresse de webhooks sortants du mode `application` (0224), même règle à sens unique (`tenant_settings_repondeur_adresse_chk`), clé étrangère en `on delete set null` vers `adresses_evenements` : supprimer l'adresse laisse le mode lu `equipe` |
| `hubspot_lists_enabled` | l'import de contacts HubSpot (pas les étapes de deal) |
| `hubspot_actif` | l'interrupteur HubSpot de l'espace (0179, Tools > Intégrations) : allumé, le bloc HubSpot de l'Accueil s'affiche, numéro ou pas. `false` par défaut ; la reprise de 0179 l'a allumé pour les espaces reliés à un portail (`mmhs.tenant_portals` joint à `mmhs.portals`, la lecture de `getHubspotPortal`), gardée par `to_regclass` parce qu'une base sans connecteur n'a pas ce schéma. 🔴 **On ne l'éteint pas tant qu'un portail est relié** : `PATCH /settings/hubspot-actif` rend 409, sinon les analyses continueraient de partir vers HubSpot depuis un espace où il paraît éteint. 🔴 Et une lecture du portail en ÉCHEC refuse l'extinction (503, « réessayez »), elle ne vaut jamais « pas relié » ici : seul un schéma du connecteur absent (`42P01`) rend `false` dans le câblage (`src/index.ts`), toute autre erreur remonte, et seul l'affichage (`GET /settings`) la rattrape en « pas relié ». On délie d'abord (« Déconnexion complète »), et un espace SANS numéro le fait par `POST /hubspot/deconnexion`, la même fonction que la porte d'un numéro. ⚠️ Il ne gouverne PAS le masquage des fonctions HubSpot des campagnes et des automations, qui suit le portail relié (`hubspotPortalConnecte`), ni l'entrée Scénario > Automation > HubSpot de la barre (`navSansHubspot`), que `AppShell` lit dans `GET /settings` une fois par espace, jamais dans `GET /account-status` (deux appels chez Meta et une écriture à chaque lecture). ⚠️ Côté console, `undefined` (API plus ancienne) n'est pas `false` : `affichageHubspotAccueil` (`web/lib/hubspot-actif.ts`) garde alors l'ancien comportement |
| `campaigns_paused` | coupe-circuit d'envoi pour tout l'espace |
| `auto_retry_enabled` | auto-relance des échecs des campagnes d'AVANT la migration 0165 ; ce réglage n'a plus d'écran et ne s'écrit plus. Une campagne créée depuis obéit à SA case `campaigns.reessayer` (`campaigns.reessai_par_campagne`) |
| `timezone` et `business_hours` | le fuseau (une heure murale sans fuseau est interprétée là) et les horaires |
| `mba_handoff_mode` | `always` \| `business_hours` \| `never`. 🔴 La base est la source de vérité : `src/mba/handoff.ts` l'écrit, l'applique chez Meta (`reglerModeHandoff`) et la réconcilie à chaque balayage (`reconcilierHandoffSurHoraires`), la route et le worker appelant ce même module. Une panne de Meta n'annule pas le choix (la route rend `appliqueChezMeta: false`). ⚠️ Le balayage ne relit que les espaces en `business_hours` : c'est là seulement qu'il retente ; un échec en `always` ou `never` attend le prochain enregistrement du choix. Dans le balayage, l'échec d'un espace n'arrête pas les autres. L'état lu chez Meta a TROIS valeurs : un booléen (la valeur réelle), `'absent'` (jamais configuré : on écrit, même pour `false`), `null` (aucun numéro ou aucun agent : aucune écriture à l'aveugle). 🔴 Meta CACHE le bloc `handoff` tant que `enabled` vaut `false` (mesuré chez MUTAC le 2026-11-26), et REFUSE un bloc sans `enabled` : `'absent'` veut donc aussi dire « éteint », et hors horaires le balayage réécrit le même bloc éteint à chaque passage, sans effet pour le client ; la route du message de passage pose l'`enabled` que le mode veut à l'instant quand l'écran ne l'envoie pas (`handoffVouluMaintenant`) ; un espace sans mode vaut `always`, comme l'écran |
| `mba_handoff_message` | le message de passage à un humain choisi dans la console (0328) : `{message_selection: DEFAULT|AGENT}` ou `{message_selection: CUSTOM, message}`, nul tant que rien n'est choisi. 🔴 C'est la seule mémoire du choix, Meta cachant le bloc d'un passage éteint : toute écriture du bloc le reprend d'ici (le balayage, le changement de mode, l'interrupteur seul), par-dessus ce que Meta rend, et l'état de l'agent le montre quand Meta cache le bloc. Un choix neuf ne s'y enregistre qu'APRÈS que Meta l'a accepté : refusé mais gardé, il ferait échouer chaque bascule du balayage. Lu par `lireMessagePassage` (`safeParse`, illisible = nul), écrit par `poserMessagePassage` |

`PgTenantSettingsStore.horairesEffectifs` est la porte des chemins d'exécution qui ne consomment que le fuseau et
les heures d'ouverture (campagnes, scénarios, automations, risque, handoff et courriels). Elle masque la ligne
persistée et applique ensemble `Europe/Paris` et les horaires lun-ven 9 h-18 h quand la ligne ou ses colonnes sont
absentes. Le `select *` reste interne pour qu'un déploiement de code avant migration puisse encore lire une ancienne
base ; les appelants ne refont ni ces défauts ni cette compatibilité.

**Publicités**

- `pubs_brouillons` : un FORMULAIRE mémorisé, jamais une publicité (aucun identifiant Meta, aucune dépense).
  Le visuel est une image (`visuel_octets`, `bytea`, que seule la lecture d'UN brouillon sélectionne) OU une
  vidéo, dont seul l'identifiant chez Meta est gardé (`video_id`, migration 0187), jamais les octets.
  🔴 **Un seul visuel à la fois** : `PgBrouillonsPubStore.mettreAJour` efface l'un quand l'autre est POSÉ (non
  nul), et le CHECK `pubs_brouillons_un_visuel_chk` en est la ceinture. `audiences_incluses` et
  `audiences_exclues` sont des `text[]` d'identifiants Meta, vides par défaut, relus chez Meta à la création.
  Une clé absente du corps veut dire « ne pas toucher », pour l'image, la vidéo et les audiences : un écran qui
  ne les connaît pas ne les efface pas en enregistrant.
- 🔴 **Une vidéo ne s'arrête jamais chez nous.** Elle est déposée chez Meta dès qu'elle est choisie, en trois
  gestes (`POST /pubs/videos` ouvre et rend le premier morceau que Meta attend, `POST
  /pubs/videos/:session/morceaux?debut=&fin=` relaie chaque morceau, `POST /pubs/videos/:session/fin` clôt).
  Le NAVIGATEUR découpe le fichier comme Meta le demande : un seul envoi de 100 Mo buterait sur les plafonds de
  Cloudflare (taille d'une requête, délai de réponse). Chaque morceau traverse l'API EN FLUX : le parseur
  `application/octet-stream` ne lit rien (il tourne avant les gardes), le gestionnaire lit la tête du morceau
  (signature `ftyp`, durée si `moov` est au début, `src/pubs/video.ts`), puis `transfererMorceauVideo`
  (`src/meta/pubs-creation.ts`) relaie le reste dans un corps multipart construit en flux, à longueur exacte.
  La taille des morceaux est décidée par Meta et non documentée : on relaie ce qu'il demande.
- 🔴 **La créa ne part que sur une vidéo `ready`.** `creerLaPublicite` (`src/pubs/creation.ts`) relit, AVANT la
  campagne, l'état de la vidéo et celui de chaque audience demandée (`delivery_status` 200) : un refus y est
  `refusee` (409), rien n'a été créé. La vignette de la créa est l'image PRÉFÉRÉE de Meta, rapatriée (sans le
  jeton, HTTPS seulement, bornée, signature vérifiée) puis redéposée par `adimages` : on ne cite jamais une
  adresse de son CDN. Le rattrapage est celui de l'image : tout créé en pause, campagne supprimée sur échec.
- 🔴 **Advantage+ audience est explicite** (`ciblage`, `src/meta/pubs-payloads.ts`) : `targeting_automation.
  advantage_audience = 1` sur tout ensemble, sinon Meta l'active en silence depuis v23. Il impose un âge minimum
  entre 18 et 25 ans et un maximum à 65, que la route refuse avec des mots et que `ciblage` refuse encore en
  levant. Les audiences incluses deviennent des suggestions ; les exclusions restent fermes.
- ⚠️ **Non documenté chez Meta, isolé à un endroit** : le lien WhatsApp d'une créa vidéo, posé dans
  `call_to_action.value.link` (`VALEUR_BOUTON_VIDEO`), faute de champ `link` dans `video_data`. La première
  création réelle tranche.

**Widgets**

- `widgets` (0200) : une ligne par bulle. 🔴 **Le `code` est une porte à SENS UNIQUE** : il est dans l'adresse du
  script collé sur le site du client (`/widget/<code>.js`), aucun `update` ne le réécrit, et il donne aussi
  l'étiquette de source. `devenir` vaut `agent`, `mba`, `scenario` ou `null` (le réglage de l'espace), avec des
  CHECK à SENS UNIQUE sur `agent_id` et `workflow_id`, écrits `coalesce(devenir = 'x', false)` parce qu'un CHECK qui
  vaut NULL est satisfait. Les deux clés étrangères sont en `on delete set null` : un scénario supprimé rend le
  widget INERTE sans le détruire. `widgets_phrase_key` rend la phrase unique par espace, à la casse et aux espaces
  près.
- `widget_tirs` (0201) : l'anti-rebond et le plafond horaire du scénario d'un widget, clé `(widget_id, wa_id)`. Il
  porte un numéro : 🔴 la purge RGPD l'efface par TOUS les identifiants de la personne (`waIdsDeLaPersonne` : ses
  fils, les chiffres de sa fiche et son BSUID), parce que la rétention efface les fils et garde la fiche.
- 🔴 **Un seul point de passage pour écrire : `src/widgets/gestion.ts`**, appelé par la route de la console
  (`src/http/widgets.ts`, réservée aux admins, lecture comprise) ET par les outils MCP (`create_widget`,
  `update_widget`, `list_widgets`, `list_scenarios`). Ses contrôles, que la base ne fait pas : la limite de widgets
  de l'offre (`limites.widgets` : Free 1, Pro 5, Business et Entreprise sans limite ; refus 402 `plan_limit_reached`, et
  un espace au-dessus garde les siens) ; le scénario désigné appartient au MÊME espace (sinon fuite entre espaces) et, quand la requête le
  choisit, a une version publiée ; le devenir `agent` est refusé ; et la phrase. L'espace des phrases d'un espace
  est **widgets UNION liens de chaîne**, comparés par INCLUSION dans les deux sens après normalisation et
  ponctuation finale retirée (`src/widgets/phrases.ts`, partagé avec la création d'un lien de chaîne). Une phrase
  déjà vue dans des messages reçus est refusée, les arrivées par un widget n'y comptant pas. Une phrase qui
  COMMENCE par un mot d'arrêt est refusée, sinon `estDemandeArret` désabonnerait chaque visiteur avant l'étape du
  widget ; même règle pour un lien de chaîne.

**Journal**

- `webhook_events` : le corps brut de chaque webhook Meta, `meta_message_id` unique (c'est l'idempotence).
  ⚠️ **Purgé** : balayage du worker sur `WEBHOOK_EVENTS_RETENTION_DAYS`.
  🔴 **Une ligne par ÉVÉNEMENT, rattachée à son espace par `phone_number_id`** (migration 0093), seul discriminant
  d'espace d'un payload Meta : le numéro business de SON `change`, `metadata.phone_number_id`, ou
  `recipient.phone_number_id` pour une bascule de contrôle, qui n'a pas de `metadata` (`numeroBusinessDuChange`).
  `parseWebhook` le pose sur chaque événement et `handleWebhookJob` passe l'événement ENTIER à `insertEvent`, jamais
  une recopie de ses champs : c'est la recopie qui l'a perdu (journal, 2026-10-08), et `tests/handler.test.ts` tient
  le chemin du payload à l'insertion. Un payload qui nomme deux numéros donne des lignes qui gardent chacune le sien.
  ⚠️ **La ligne garde l'événement, pas le `change`** : le numéro n'est pas dans le payload stocké (sauf pour une
  bascule), donc une ligne écrite à `null` ne se rattache JAMAIS après coup, et seule la rétention l'efface.
  **Ce qui lit la colonne** : la purge par contact (`PgContactStore.purgeMany`), qui vise la personne par
  `payload->>'from'` (entrant) ou `payload->>'recipient_id'` (statut), dans les numéros de l'espace. Elle n'atteint
  ni les échos (la personne y est dans `message.to`) ni les bascules (dans `sender.phone_number`), laissés à la
  rétention. La suppression d'un espace (§ 10) ne touche pas la table, délibérément.
- `workflow_advance_failures` (0108) : le journal des échecs de scénario, lu dans Sécurité > Journal des erreurs
  (origine `scenario`), seul domicile de ces échecs. Il porte le numéro tel que l'exécuteur le tient (`waId` : chiffres
  nus, ou BSUID), que la lecture rattache à la fiche par `matchWaIdPredicat`. ⚠️ **Purgé** : balayage du worker sur
  `AVANCE_ECHECS_RETENTION_DAYS`. 🔴 La purge RGPD efface les lignes de la personne par `waIdsDeLaPersonne` (ses fils,
  les chiffres de sa fiche ET son BSUID, les trois formes que la lecture reconnaît) : une personne sans numéro dont la
  rétention a effacé le fil n'est plus désignée que par son BSUID.
- `audit_log` : **AJOUT SEUL**, ni update ni delete, sinon il ne prouve rien. Il ne porte JAMAIS de donnée
  personnelle, seulement l'identifiant interne du contact : y écrire le numéro au moment d'une suppression
  annulerait la suppression. `actor_email` est DÉNORMALISÉ pour que l'historique reste lisible après le départ
  d'un collaborateur ; sans compte ni adresse, l'acteur est le système (une adresse sans compte est l'exploitation). Écriture best-effort : une panne de journal ne doit pas
  empêcher un client d'exercer son droit à l'effacement.
  🔴 **LA RÈGLE « PAS DE DONNÉE PERSONNELLE » EST MÉCANIQUE, PLUS UNE CONVENTION** : `PgAuditStore.record` est
  le point de passage unique de toutes les écritures, et il FILTRE les clés interdites (`CLES_INTERDITES`)
  avant l'`insert`. Il filtre au lieu de lever, parce que lever ferait perdre la ligne entière, donc
  échangerait une donnée de trop contre une trace manquante ; et le retrait est ANNONCÉ (`__refuses` dans le
  détail, plus une erreur en console), parce qu'une transformation silencieuse ferait croire à son auteur que
  sa trace est complète. ⚠️ La comparaison porte sur la **clé exacte**, jamais en sous-chaîne : `emailSent`
  contient « email » sans être une donnée personnelle, et une garde en sous-chaîne l'effacerait.
  ⚠️ `action` est un `text` LIBRE, sans CHECK : le type `AuditAction` est la SEULE garde contre une faute de
  frappe, et un nom mal orthographié s'écrirait sans que rien ne proteste.
  Ce qu'il couvre, au-delà des contacts : les accès et les portes (collaborateurs, clés d'API, Claude, webhooks,
  connecteurs, numéro), les réglages sensibles (boîtes d'envoi e-mail, canal RCS, fréquence de la mention IA, modèle
  et phrase de mention d'un agent, par `modifierAgent` quelle que soit la porte ; jamais un mot de passe ni une clé),
  et les gestes de `/ops` qui touchent un espace (`makeTraceOps`, `src/audit/journal.ts` : offre, verrou, crédit, clé du
  modèle révoquée, connexion publicitaire, balayage du risque, ouverture d'une session d'observation ; l'adresse de
  l'exploitant pour acteur, l'espace pour cible, jamais la note). Le rejeu des files d'échec, commun à tous les espaces,
  et les LECTURES de `/ops` n'y entrent pas. 🔴 Le vocabulaire des actions est UN catalogue,
  `web/lib/partage/actions-journal.ts` : chaque clé porte son libellé français et anglais, le serveur en dérive le type
  `AuditAction` qu'il a le droit d'écrire, la console et l'export CSV en lisent les libellés (`ACTIONS_JOURNAL`). Une
  action nouvelle ne compile donc pas sans ses deux libellés ; une ancienne ligne dont l'action n'y figure plus reste
  lisible (la colonne est un texte libre). `tests/journal-libelles.test.ts` tient le reste.

### Les identifiants publics

Chaque entité porte un code `<type>_<code-client>_<ULID>` (ex. `scn_by5p57_01KXNVZD0NP4WY7WAEHA4765G5`),
ADDITIF strict : les uuid internes restent la source de vérité des relations. `src/ids/code.ts` est PUR. Les
codes de bloc sont mintés **côté serveur** au save du graphe, avec une regex anti-forge : un code valide du
même tenant est préservé par référence, tout le reste est re-minté.

⚠️ **Deux longueurs de code, deux raisons.** Une clé d'ACCÈS publique (webhook entrant, visuel RCS) fait 26
caractères base32, soit 130 bits : c'est elle qui tient l'accès à elle seule. Un code de lien tracé se
contente de 60 bits parce qu'il doit tenir dans l'URL d'un bouton WhatsApp. Le code d'un widget a la même forme
que celui d'un lien tracé : il ne donne aucun accès, il désigne une bulle publique, et il ne change jamais (bloc
« Widgets » plus haut).

### Le schéma `salesforce` (l'app Salesforce)

L'app Salesforce (spec et plan du 2026-09-26) range ses données dans un schéma À PART, `salesforce` (migration
0183), le premier que ce dépôt crée. Trois règles le rendent extractible vers sa propre base le jour où des
clients réels le justifient :

- 🔴 **un seul fichier le lit et l'écrit**, `src/salesforce/store.pg.ts`, et ce fichier ne nomme aucune table de
  `public` ; aucun autre fichier ne nomme une table `salesforce.*`. Tenu par `tests/salesforce-isolation.test.ts` ;
- **aucune clé étrangère vers `public`**, aucun `search_path` (tables toujours qualifiées) : tenu par
  `tests/salesforce-migration.test.ts`. Conséquence : supprimer un espace n'emporte pas sa ligne ;
- **le store reçoit son pool par le constructeur** : c'est la couture. Le jour de l'extraction, il faudra en plus
  un `pg_dump --schema=salesforce`, un moyen de migrer l'autre base (le runner n'applique que `DATABASE_URL`) et
  une connexion chiffrée propre : ce n'est PAS une simple variable.

`tenant_id = $1` sur chaque requête, sauf DEUX lectures transverses comptées par le test : `orgParIdentifiant`
(l'org qui signe un appel entrant DONNE l'espace) et `espacesConnectes` (le cache de l'émetteur de signaux).
Le secret qui signe les appels d'une org est chiffré DANS le store (`ENCRYPTION_KEY`) ; `lire` ne le
sélectionne pas. L'interrupteur de l'espace, lui, vit dans le coeur (`tenant_settings.salesforce_actif`), parce
que `salesforce.orgs` n'a pas de ligne avant la connexion.

### Les tables `shopify_*` (le connecteur Shopify)

Le connecteur Shopify (plan `docs/superpowers/plans/2026-10-21-connecteur-shopify.md`, migration 0246) range ses
données dans `public`, et non dans un schéma à part : la purge d'une fiche nomme ses lignes, et la suppression d'un
espace passe par la cascade vers `tenants`. Le marchand crée l'app dans SON organisation Shopify (la skill `shopify`
du plugin pilote la CLI) et nous transmet son identifiant et son secret ; la connexion est vérifiée chez Shopify
(`client_credentials`, `src/shopify/connexion.ts`) avant que le secret ne soit gardé, chiffré par `ENCRYPTION_KEY`
dans `PgShopifyStore`. Le jeton rendu n'est ni gardé ni renouvelé : les webhooks portent tout ce qu'un message utilise.

- 🔴 **une adresse pour toutes les boutiques**, `POST /shopify/webhooks` (classe `signature-service`) : le domaine de
  `X-Shopify-Shop-Domain` est contrôlé par sa forme AVANT la base, le secret de CETTE boutique vérifie le HMAC du corps
  brut, et rien du corps n'est lu avant. Le secret passe par un cache d'une minute, absence comprise ; aucun plafond de
  débit avant la vérification (un tiers ferait refuser les vrais webhooks d'un marchand) ;
- 🔴 **les messages passent par l'envoi public** (`lancerEnvoiPublic`, troisième adaptateur, `src/shopify/envoi.ts`),
  JAMAIS par le moteur de scénario : une automation ordinaire ne reprend pas le fil (`automatisme_ordinaire`), donc
  une confirmation ne partirait pas quand l'agent de Meta ou un opérateur tient la conversation, et quand elle part,
  elle clôt le parcours et la session d'agent en cours. La clé d'idempotence est la clé métier
  (`shopify:<boutique>:orders/paid:<id>`), le compteur ne décompte pas le plafond de l'API publique, les valeurs partent
  en variables du destinataire (jamais écrites sur la fiche), et `sansCampagneVide` évite une ligne de Campagnes à zéro
  destinataire ;
- 🔴 **LES DEUX RELANCES DU PANIER SONT EXCLUSIVES** (migration 0306) : `shopify_lignes.evenement` porte une quatrième
  valeur, `checkout_abandoned_agent` (`AutomationShopify`, `web/lib/partage/shopify-messages.ts`), qui n'est PAS un
  événement de Shopify : elle part sur le webhook et la réclamation du panier abandonné (`evenementDe`). Une seule des
  deux relances est allumée par espace (`PgShopifyStore.allumerLigne` éteint l'autre dans sa transaction, les deux lignes
  verrouillées dans un ordre fixe), et chaque lecture du panier (réclamation, « encore voulu », traitement, retour sur
  investissement) passe par `LIGNES_DU_PANIER` ou `lignesDe`. Son scénario standard relie la réponse rapide du template
  au bloc Agent IA (`avecLAgent`, `src/shopify/lignes-gestion.ts`), sorties d'échec sans arête, donc à l'équipe,
  escalade et inactivité sans arête aussi (une fin muette), et un bloc de fin seulement pour ses règles d'arrêt ;
  l'agent vit dans ce bloc, choisi à l'allumage parmi les agents actifs. Un agent non actif sort d'un tour par la
  branche d'échec (`runTurn`).
- 🔴 **UNE LIGNE PAR ÉVÉNEMENT, ET SON SCÉNARIO** (menu « Scénario », lot 5, migration 0299) : `shopify_lignes` porte,
  par espace et par événement, le scénario du rayon `shopify` et son interrupteur. Le circuit (réception, relance)
  envoie le PREMIER BLOC PUBLIÉ de ce scénario (`premierBloc`, `src/shopify/premier-bloc.ts`) par l'envoi public, avec
  toutes les données de l'événement en variables du destinataire ; un premier bloc illisible note l'issue
  `premier_message_absent`. Avec une suite et la fonction `scenarios` de l'offre, l'envoi porte le pont
  (`parcours_evenement`) : le parcours d'événement naît sur ce premier message. La ligne naît ÉTEINTE avec un scénario
  d'un seul bloc verrouillé, publié, sans template chez Meta (`assurerLigne`, `src/shopify/lignes-gestion.ts`), au
  branchement de la boutique (le message standard, ci-dessous), au premier allumage dans la console (`PUT
  .../integrations/shopify/lignes/:evenement`) ou au premier `set_shopify_message`. Allumer une ligne sur un numéro
  relié par QR code (filière `application`) est refusé en 409 (`PHRASE_SHOPIFY_QR_CODE`), comme par
  `set_shopify_message` ; l'éteindre reste permis. Éteindre une ligne arrête ses parcours par son préfixe d'origine ; la pause de la boutique
  (`PATCH .../integrations/shopify { pause }`, `pause_le`) arrête ceux de la boutique, comme la coupure, et la reprise
  ne relance que les paniers modifiés après elle (`paniers_depuis`, posé aussi au rallumage de la ligne du panier).
  Ces gestes se journalisent (`shopify.pause`, `shopify.reprise`, `shopify.ligne`). 🔴 `reglerLigne` avec `actif: true`
  sur une ligne DÉJÀ allumée (la console renvoie `actif: true` avec un nouveau délai du panier, `set_shopify_message`
  avec `active` true) la laisse allumée, sans refus ni proposition : seul `actif: false` mène à l'extinction ;
- 🔴 **L'ATTESTATION DU CONSENTEMENT DES CLIENTS** (décision de Julien du 2026-11-20, plan
  `docs/superpowers/plans/2026-11-20-shopify-attestation-consentement.md`, migration 0305) : `shopify_attestations` est
  un historique en AJOUT SEUL (espace, boutique, `coche`, la phrase `texte` mot pour mot, `par` sans clé étrangère,
  `email` lu en base depuis `users` de CET espace, `origine` `console` ou `claude_code`, `le`) ; l'état en vigueur est
  la DERNIÈRE ligne de l'espace (`PgShopifyStore.attestation`, index `(tenant_id, le desc, id desc)`). La phrase vient
  de `TEXTE_ATTESTATION_SHOPIFY` (`web/lib/partage/shopify-messages.ts`), choisie par le SERVEUR selon la langue reçue,
  jamais d'un texte du client. Elle couvre les offres depuis le 2026-11-24 (lot 5b : le rattrapage crée des fiches
  consentantes sur sa foi) ; une attestation donnée avant reste en vigueur, l'état ne lisant que la case et la boutique
  (`attestationEnVigueur`). `reglerAttestation` (`src/shopify/lignes-gestion.ts`) exige une boutique branchée ;
  décocher éteint les lignes allumées et arrête leurs parcours (`attestation retirée`). `reglerLigne` refuse le premier
  allumage d'une ligne sans attestation cochée en 409 (`PHRASE_ATTESTATION_REQUISE`, la même phrase pour la console et
  Claude Code) ; une ligne allumée avant elle continue. Deux portes : la console (`POST
  .../integrations/shopify/attestation { coche, langue }`, Zod strict, journalisé `shopify.attestation` ; la carte de
  branchement l'appelle juste après `POST .../integrations/shopify`, dont le corps reste strict, et n'active son bouton
  que case cochée ; le bandeau en tête d'`AutomationsShopify`, qui lit `attestation` défensivement et ne montre rien
  devant une API qui ne la rend pas) et le MCP (`customers_consent_attested: true` sur `connect_shopify`, enregistrée
  APRÈS le branchement, ou sur `set_shopify_message`, AVANT le réglage ; phrase française, origine `claude_code`).
  `etatShopify` rend `attestation` (cochée, le, email, texte, boutique) et `get_shopify_state`
  `customers_consent_attested` (et `customers_consent_attested_at` quand elle l'est) ;
- **`set_shopify_message` pose le template du premier bloc** (décision 7) : la ligne et son scénario naissent s'ils
  manquent ; la suite est gardée, et un template dont les réponses rapides ne mènent plus aux branches d'où part une
  flèche est refusé ; seules les clés du template changent (template, langue, boutons, cartes, variables : la sortie
  « Pas de réponse » et le code du bloc restent) ; le brouillon en cours reçoit le même bloc ; une version programmée est annulée par cette
  publication, et l'outil le dit. Les contrôles chez Meta (approuvé, catégorie admise, nombre de variables) ne valent
  que pour allumer ; un numéro relié par QR code n'allume rien. La liste des templates illisible chez Meta : l'état des
  lignes se lit sans l'état de chaque template (`etatChezMeta` nul), et brancher un premier bloc est refusé en 503 avant
  toute écriture. L'outil rend les automations et dit les étapes qu'il ne
  change pas (elles se changent dans la console) ; sans la fonction `scenarios` (Free), seule la première part ;
- 🔴 **LE MESSAGE STANDARD D'UNE LIGNE** (spec `docs/superpowers/specs/2026-11-20-shopify-messages-standard-design.md`,
  `proposerMessageStandard`, `src/shopify/lignes-gestion.ts`) : `connecterShopify` le propose pour les trois événements
  (`proposerLesMessagesStandard`, les deux portes de branchement), et l'allumage d'une ligne dont aucune version ne
  nomme de template le propose aussi. Le corps vient de `TEXTES_PROPOSES` (`web/lib/partage/shopify-messages.ts`, source
  unique console et serveur) par `corpsStandard` (`src/shopify/messages-standard.ts`) : repères nommés en `{{n}}`, les
  données en sources `variable` du bloc (jamais dans les indices du template), Utility pour les commandes, Marketing et
  `PIED_STOP` pour le panier, en français. Le texte du panier ne porte aucune adresse : son lien est le bouton
  `BOUTON_PANIER` (« Reprendre mon panier ») vers `adresseDuBoutonPanier(domaine)`, `https://<boutique>/{panier_shopify}`
  (le domaine lu par `deps.store.lire` ; sans boutique, l'issue est `echec`), que la création change en lien tracé
  (§ « Les destinations à champs du contact ») ; les boutons que rend la création vont dans `templateButtons` du bloc
  (un bouton lien n'a pas de sortie). Un message standard créé avant ce bouton garde `{{checkout_url}}` dans son texte,
  et rien ne le réécrit. Le template naît par la porte du builder (`creerModeleDuBloc` : nom généré
  côté serveur, ligne `modeles_de_bloc`, donc ménagé le jour où le marchand le remplace). 🔴 En validation, il va dans
  une VERSION PROGRAMMÉE sans auteur (`programmer(…, null, …)`), JAMAIS dans le publié : une ligne allumée pendant
  l'attente n'envoie rien (`premier_message_absent`) au lieu de consommer chaque événement en `modele_refuse`, et la
  mise en ligne à l'approbation passe par le chemin commun ; approuvé d'emblée, il est publié. Le brouillon reçoit le
  même bloc. Jamais par-dessus le message du marchand (un template dans le publié, le programmé ou le brouillon arrête
  tout), jamais sur la filière `application`, et jamais levé : sans compte WhatsApp Business ou sur refus de Meta, la
  raison se journalise (`shopify_message_standard_non_cree`) et le branchement comme l'allumage passent. La ligne n'est
  jamais allumée par lui ;
- **l'état d'une ligne porte son aperçu** (`EtatLigne.apercu`, `etatDesLignes`) : le corps et le pied du template de la
  version programmée s'il y en a une, sinon du publié, les exemples rangés par position (`EXEMPLES_DONNEES` pour une
  source `variable`, `{{n}}` sinon) et `enValidation`. La console le lit défensivement (`lireApercu`,
  `web/lib/api-shopify.ts`, publiée avant l'API) pour la bulle au survol de chaque ligne, et `etatDeLAutomation`
  (`web/lib/shopify-lignes.ts`) en tire deux états d'une ligne éteinte : `prete` (template publié approuvé) et
  `eteinte_en_validation` ; allumée sans template publié mais avec une version programmée, elle est `en_validation`.
  `get_shopify_state` rend `message` (le corps) et `message_under_review`, et sa note dit qu'à l'approbation,
  `set_shopify_message` avec ce template et `active` true allume l'automation ;
- **la bascule (migration 0302)** : les anciens messages (`shopify_messages`) sont éteints et les attentes de l'ancien
  assistant (`shopify_messages_attente`) vidées ; les deux tables ne se lisent plus que par `get_shopify_state` (pour
  les plugins d'avant) et par le ménage des modèles de l'assistant. L'assistant est retiré : `POST
  .../integrations/shopify/messages` répond 410 avec la phrase qui dit où les messages se règlent, et `PATCH
  .../messages/:evenement` règle encore le délai de la relance, pour l'écran d'avant. Ses e-mails et les méthodes du
  magasin qui n'écrivaient que pour lui sont retirés. La console règle les automations sur leur page, Scénario >
  Automation > Shopify (`/automations/shopify`, `AutomationsShopify` : interrupteur, état, délai du panier, scénario ;
  la bulle du message au survol et au focus, la ligne cliquable vers son scénario ; le premier allumage d'un événement
  sans ligne ouvre le builder ; sans boutique, la page le dit et mène à la carte) et la pause dans Tools >
  Intégrations (`ReglageShopify`). L'entrée de la barre suit la boutique (`navSansShopify`, `web/lib/nav.ts`), lue par
  `AppShell` sur la Console comme sur le Performance Lab, une fois par espace et par chargement ; sur sa propre page, elle
  reste ;
- **le traitement se fait DANS la requête**, et Shopify tient lieu de file : l'envoi public n'existe que dans l'API, un
  503 fait réessayer Shopify, et chaque événement se réserve (`shopify_evenements`, bail de 2 minutes) ; aucun ordre
  n'est supposé entre sujets (mesuré : `orders/paid` arrive avant `orders/create`) ;
- **une boutique `coupee` garde son secret** : plus aucun message, mais les trois sujets RGPD se vérifient encore
  (`shop/redact` arrive environ 48 h après la désinstallation), et tout autre webhook signé reçoit 200 et s'ignore. La
  ligne part par `shop/redact` ou avec l'espace ;
- **`shopify_commandes` relie commande, client Shopify et fiche**, pour que `customers/redact` retrouve la fiche née
  du téléphone de livraison ; `purgeMany` efface ses lignes et les paniers du numéro, par requête explicite (la purge
  anonymise la fiche, la cascade sur `contacts` ne joue pas). L'effacement demandé par Shopify passe par
  `effacerContacts` HORS limite du jour. Depuis la migration 0273, elle porte aussi `payee_le`, `montant`, `devise` et
  `test`, pour les segments : `attribuerCommande` écrit CHAQUE commande payée d'une fiche existante, message branché ou
  non et avant de chercher une source, sans jamais lever (une panne se journalise, l'attribution continue) ; `servir`
  la réécrit après la confirmation, pour la fiche que l'envoi vient de créer. Une expédition (`fulfillments/create`)
  n'écrase ni la date ni le montant. `shopify_boutiques.commandes_depuis` dit depuis quand TOUTES les commandes sont
  suivies : la migration pour les boutiques d'alors, puis chaque rebranchement après une coupure, ou sur une autre
  boutique, par `connecter`. Une commande d'un numéro sans fiche n'est pas gardée. ⚠️ `customers/redact` purge TOUTE
  fiche liée aux commandes nommées, y compris une fiche liée seulement pour les segments (un cadeau livré au numéro
  d'un contact existant) : décision de Julien du 2026-11-03, la règle d'avant étendue à toutes les boutiques.
- 🔴 **`ventes_attribuees` fige le chiffre d'affaires attribué** (migration 0261, spec
  `docs/superpowers/specs/2026-10-28-revenus-attribues-design.md`) : à la réception d'`orders/paid`, AVANT la
  confirmation et dans un budget (`BUDGET_ATTRIBUTION_MS`, `src/shopify/traitement.ts`), une commande payée d'une fiche
  EXISTANTE (par le téléphone de la commande ; aucune fiche n'est créée) revient à une seule source (`choisirSource`,
  `src/shopify/attribution.ts`) : le panier relancé qu'elle paie (preuve `panier`), sinon le dernier envoi livré des
  5 jours (campagne, une automation Shopify, scénario du Builder, agent IA `ia`, agent de Meta `mba`). Une panne ou une lenteur se
  journalise et ne retarde jamais la confirmation. Le montant est `shop_money` (devise de la boutique), sinon
  `total_price` et `shopify_boutiques.devise` ; une commande de test est gardée avec `test = true`. Les champs que seule
  l'attribution lit se lisent absents sous une forme inattendue (`.catch(null)`), jamais refusés : un refus rejetterait
  le corps, et la confirmation avec ;
- 🔴 **les noms des lignes de Campagnes sont un contrat lu par l'attribution** : elle reconnaît la relance
  (`LIGNE_RELANCE_PANIER`) et écarte les autres lignes Shopify (`PREFIXE_LIGNE_SHOPIFY`), les envois `[API] `
  (`PREFIXE_ENVOI_API`) et ceux des workflows HubSpot (`PREFIXE_LIGNE_HUBSPOT`). Renommer une ligne sans toucher
  `src/shopify/ventes.pg.ts` fausserait les sources en silence, et une vente est figée ;
- **effacer une personne n'efface pas le fait** : `purgeMany` vide `commande_id` des ventes de la fiche ;
  `customers/redact` et l'effacement du branchement (`effacerBranchement`) vident aussi `contact_id` ; montant, devise,
  date et source restent. `relances_panier_jour` compte les relances PARTIES par jour de Paris, sans personne : les
  paniers, eux, partent à 7 jours avec leur téléphone.
- 🔴 **la redirection d'un lien tracé porte nos UTM pour un espace qui a une boutique branchée** (`src/links/utm.ts`,
  `src/http/links.ts`) : `utm_source=whatsapp`, `utm_medium=messagingme`, `utm_campaign=<nom du modèle>`, ajoutés APRÈS
  le remplissage des champs, jamais par-dessus un `utm_` du marchand, et AJOUTÉS au texte de la requête, jamais par
  resérialisation (un lien déjà livré ne change que par cet ajout). Un lien sans modèle (RCS) n'en porte pas. Le
  marchand les voit dans ses propres rapports Shopify ;
- **la preuve par UTM se relit 30 minutes après la commande** (file `shopify-preuve-utm`, worker principal,
  `src/shopify/preuve-utm.ts`) : le webhook ne porte que la page d'arrivée de la PREMIÈRE visite, et Shopify calcule le
  parcours client après coup (mesuré : 14 minutes). La réception programme la relecture APRÈS avoir figé la vente (sauf
  panier relancé payé) ; le worker relit `customerJourneySummary.lastVisit` (API `2026-10`, jeton `client_credentials`
  de l'app de la boutique) toutes les 30 minutes, quatre essais au plus ; nos UTM rendent la vente prouvée et la donnent
  à la dernière touche du modèle nommé (`appliquerPreuveUtm`) : jamais par-dessus une preuve `panier`, et une vente
  absente n'est créée que pour une fiche vivante et une boutique branchée avant le paiement (un rebranchement suit un
  effacement qui a pu anonymiser la vente). Une panne de Shopify se relit plus tard ; seule une panne de notre base lève.
  Chaque relecture écrit une ligne `shopify_preuve_utm` (espace, commande, essai, issue) : sans elle, l'issue ne se lisait
  qu'en rejouant la relecture à la main ;
- 🔴 **le chiffre se lit par UNE lecture, pour trois surfaces** (plan 2026-10-30) : `chiffreVentes`
  (`src/shopify/chiffre.ts`, sur `PgVentesStore.lireChiffre`) sert la route `GET /tenants/:tenantId/stats/ventes`
  (Quantitatif > Shopify, fonction `statistiques`), l'outil MCP `get_revenue_stats` (toutes les offres) et les récupérés de
  l'état de la boutique (`etatShopify`, 7 jours de Paris). Les montants sont sommés par Postgres (`trim_scale`), PAR DEVISE,
  et voyagent en texte décimal jusqu'à l'écran, qui ne les additionne jamais ; les commandes de test sortent dans un bloc à
  part, de même forme. Les ventes se comptent à la date du PAIEMENT ; relances parties, récupérés et montant récupéré à
  la date de la RELANCE (`relances_panier_jour.jour`, `ventes_attribuees.relance_le`), pour se comparer entre eux : la
  carte Shopify les rend ensemble (`relancesParties`, `recuperes`), à part de ses compteurs par panier ouvert.
- **l'onglet « Shopify » de la fiche contact lit UN contact, pas une période** (plan 2026-11-16) :
  `GET /tenants/:tenantId/contacts/:contactId/shopify` (module `contacts`, même garde que `/resume` et `/bilan`) sert
  `PgVentesStore.achatsDuContact`, forme partagée `web/lib/partage/achats-shopify.ts`. Deux règles, chacune celle d'une
  surface voisine pour que les nombres se recoupent : le RÉSUMÉ (nombre, dépense, dernière commande) est celui des filtres
  du volet Shopify qui ciblent ce client (`src/crm/segments.ts` : toutes ses lignes de `shopify_commandes`, test
  compris, dépense dans la devise de la boutique) ; le RAPPORTÉ par WhatsApp est celui du chiffre attribué (test exclu,
  part prouvée = `preuve` non nulle, par devise), joint par `commande_id`. Les paniers se retrouvent par le numéro de la
  fiche (`shopify_paniers.telephone`), donc sur 7 jours au plus. La console ne montre l'onglet que si
  `/contacts/segments` dit une boutique (branchée ou coupée), et lit la route au clic seulement.
- 🔴 **le ROI des messages compte EXACTEMENT les messages que l'attribution prend pour des touches** (plan 2026-11-06) :
  `GET /tenants/:tenantId/stats/roi` (fonction `statistiques`, console seulement, `get_revenue_stats` ne le lit pas) sert
  `roiVentes` (`src/shopify/roi.ts`), qui met en face du chiffre brut de `chiffreVentes` (et de sa série cumulée par
  Postgres, `lireSerieChiffre`) le coût des leviers lu par `PgCoutLeviersStore` (`src/shopify/cout-leviers.pg.ts`). Le
  périmètre des leviers (campagnes hors lignes Shopify, `[API]` et HubSpot, relance de panier, messages d'origine
  scénario, IA ou agent de Meta) vit UNE fois, dans `src/shopify/perimetre-leviers.ts`, interpolé par `TOUCHES` ET par
  la lecture du coût ; `tests/shopify-perimetre-leviers.test.ts` casse si l'une recopie sa condition. Un message de
  scénario lancé par une campagne coûte à la campagne (`ATTRIBUTION_CAMPAGNE_SCENARIO`, exporté de
  `src/stats/store.pg.ts`). 🔴 **Une ligne par automation Shopify** (décision 32, lot 5) : un message du scénario d'une
  LIGNE (la mesure `workflow_node_events` de son bloc, par l'identifiant Meta) est une touche et un coût de l'automation
  de la ligne (`ligneDuMessage`, `sourceDeLaLigne`) : la suite du panier sous `relance_panier` (datée de l'envoi qui
  touche), celle des commandes sous `commande_payee` et `commande_expediee`, sans l'heuristique de rattachement à une
  campagne. Le premier message d'une commande reste hors leviers : il suit la vente. `get_revenue_stats` nomme
  l'automation de chaque ligne (`automation`). Le prix se choisit message par message : la provision non rendue du Crédit WhatsApp
  (EUR) si le message en a une, sinon l'estimation de `getPrixLeviers` (`src/stats/chiffrage.ts` : `prixFactures`, et le
  prix de service de `prixServiceEffectif`, le même que le coût par campagne), le RCS au prix SIMPLE de la grille (la
  bascule conversationnelle n'est pas rejouée par source : un coût RCS peut être sous-estimé, l'écran dit « estimé »).
  Un e-mail n'a pas de prix : coût `partiel`. L'IA (`agent_sessions.cout_micro_eur`) entre en EUR sous la source
  « agent ». Le ROI ne porte que sur les coûts dans la devise de la boutique (`autresDevises` pour le reste, jamais
  converti) et vaut `null` quand rien n'a coûté. Seul le pourcentage passe par un flottant ; les montants du chiffre
  restent du texte.

- 🔴 **chaque envoi né d'un événement Shopify écrit la fiche consentante** (décision de Julien du 2026-10-26, sur
  l'attestation du marchand depuis le 2026-11-20, ci-dessus) : `consent: opted_in` et la source `shopify:<boutique>`, bornée par `MAX_OPT_IN_SOURCE`, pour la commande,
  l'expédition et la relance. `appliquerConsentement` ne lève jamais un STOP : la fiche reste désabonnée et le tri
  l'écarte (tenu par `tests/v1-sends.test.ts`, sur le vrai cycle de l'envoi public). Les colonnes `consentement_par` et
  `consentement_le` de `shopify_boutiques` ne sont plus lues ; la connexion les efface encore, pour que l'image d'avant,
  qui les lit, reste un retour arrière sûr. Les routes de la console acceptent encore `consentementAffirme` et
  l'ignorent : un onglet resté sur l'ancien bundle l'envoie ;
- 🔴 **un numéro que WhatsApp ne porte pas ne garde pas de fiche** (segments Shopify enrichis, lot 2a, décision de Julien
  du 2026-11-23). Deux pièces. (1) `telephoneDeCommande`, `telephoneDExpedition` et `telephoneDeCheckout` passent
  `sauterFixes` à `telephoneE164` : un candidat `estUnFixe` est sauté, le suivant essayé ; `customers/redact` et l'import
  des abonnés appellent `telephoneE164` sans l'option, un effacement doit retrouver la fiche d'un fixe. L'attribution
  d'une commande (`attribution.ts`) passe aussi par `telephoneDeCommande` : une commande dont le seul numéro est un fixe
  ne se rattache plus à une fiche, comme la spec le veut (« on ne rattache une commande que pour un numéro adressable »).
  (2) L'envoi
  Shopify passe `neeDe: 'shopify'` à l'envoi public (option interne, jamais lue du corps), et `creerFicheApi` pose
  `contacts.nee_de` (migration 0309) sur une fiche qu'il vient d'INSÉRER, par une écriture à part et au mieux, pour que
  0309 ne soit pas bloquante. Le rattrapage des commandes (lot 5b) la pose aussi sur les fiches d'acheteurs qu'il crée
  (`LotContacts.neeDe`, dans sa transaction : jamais une fiche créée sans sa marque). Au `failed` 131026, `processStatuses` enfile en dernier le job `shopify-sans-whatsapp`
  (`src/shopify/sans-whatsapp.ts`, câblé sur `webhook` ET `webhook-status`, `tests/sans-whatsapp-cablage.test.ts`) ; le
  job relit les gardes en une requête (`PgRecipientStore.ficheNeeDeShopifySansWhatsapp`) puis purge par `purgeMany` et
  `oublierChezMeta`, hors limite de suppressions du jour. Les gardes, chacune une raison de garder la fiche : marque
  `shopify`, échec 131026 toujours écrit, `retry_count < 2` (2 = sortie « En cas d'échec » prise ou injoignable traité),
  sans étage de repli, fiche vivante, ni activité ni message entrant, et aucun message déjà livré ou lu (le numéro est
  alors sur WhatsApp, le 131026 dit autre chose qu'un numéro mort). Une fiche importée, saisie ou née d'un entrant
  n'est jamais visée : le repli d'une campagne et la branche d'échec d'un scénario se servent du même 131026 ;
- 🔴 **la joignabilité des commandes se LIT au moment de la carte, rien ne s'écrit dans les accusés** (segments Shopify
  enrichis, lot 2b, migration 0310). Deux tables sans téléphone, nom ni adresse : `shopify_joignabilite`, une ligne par
  commande (`classement` posé à `orders/paid` par `classementDeCommande`, les mêmes candidats et la même règle que le
  message ; `test` ; `expediee_le`, la PREMIÈRE expédition) ; `shopify_envois`, la campagne d'une confirmation ou d'un
  avis d'expédition vers sa commande, posée par le rappel `surCampagne` de `envoyerShopify` (au premier passage : un
  webhook rejoué après `servi` ne revient pas jusqu'à l'envoi ; un rejeu de la clé rend la même campagne).
  🔴 **Une commande ne compte qu'une fois son paiement vu** : une commande payée avant la mise en service (ou avant le
  branchement) naît à son expédition SANS classement, et `PgJoignabiliteStore.lire` (`src/shopify/joignabilite.pg.ts`)
  ne lit que les lignes classées ; sa confirmation, partie sans lien vers elle, l'aurait rangée en attente et fait lire
  un taux proche de 0 % des semaines durant. Une commande payée à la livraison entre à son `orders/paid`. `lire` range
  chaque commande expédiée de la période dans la première part qui s'applique, sur `campaign_recipients` joint par une
  campagne DE L'ESPACE : livrée (`delivered` ou `read`), supprimée (`failed` 131026 d'une ligne que la purge a
  anonymisée, `to_e164 = 'anonyme'`), puis le classement, puis « en attente » (un message encore en vol : pas parti, ou
  un simple `sent`) et enfin « pas de message livrable » (aucun message relié, ou tous en échec, un 131026 dont la fiche
  est gardée compris ; la sixième part, décidée par Julien le 2026-11-23 et livrée avec le lot 3). Le
  filtre d'espace du lien et celui de la campagne ont chacun leur cas dans l'intégration : l'un masquait l'autre.
  🔴 **Tout s'écrit au mieux**, pour que 0310 ne soit pas bloquante : `joignabiliteAuMieux` dans le traitement, la garde
  de `envoyerShopify` autour du rappel ; une commande se classe ligne éteinte et pause comprises, jamais pour une
  boutique coupée. 🔴 **L'effacement avec le branchement** (`effacerBranchement` : `shop/redact`, la désinstallation d'une
  boutique de la console, la reprise par un autre espace) passe par `effacerJoignabiliteDuBranchement`, DANS la
  transaction derrière un point de reprise (`savepoint`) : un `try/catch` nu laisserait la transaction en `25P02` sur une
  table absente et ferait échouer tout `shop/redact` (prouvé sur Postgres par
  `tests/integration/joignabilite-shopify.integration.test.ts`). `customers/redact` efface les commandes citées ; le
  ménage du worker (`shopifySweep`, seule requête transverse) retire une ligne jamais expédiée ou jamais vue payée à 60
  jours, toute ligne 400 jours après son EXPÉDITION (une précommande payée il y a plus d'un an se lit encore), et une
  campagne reliée avec sa commande ; le simple Couper garde tout, comme les commandes. La route
  `GET /tenants/:tenantId/stats/joignabilite` (fonction `statistiques`) rend `JoignabiliteShopify`
  (`web/lib/partage/joignabilite-shopify.ts`) ; la console cache la carte sur un 404 ou un corps illisible
  (`lireJoignabilite` refuse des parts qui ne font pas le total), et l'arrondi n'y produit jamais un faux « 0 % » ni un
  faux « 100 % » (`pourcentLisible`) ; une réponse à cinq parts (API d'avant le lot 3) se lit encore, sans sixième ligne ;
- 🔴 **les lignes des commandes payées s'écrivent avec la commande, au mieux** (segments Shopify enrichis, lot 3,
  migration 0311). `lignesDeCommande` (`src/shopify/donnees.ts`) lit `line_items` sans jamais refuser la commande (une
  ligne illisible s'écarte seule ; 250 au plus, dans l'ordre du corps, `shopify_commandes.lignes_tronquees` au-delà ;
  ni prix ni montant). Elles voyagent dans `DetailsCommande`, et `lierCommande` les écrit après la commande, aux DEUX
  appels (l'attribution et la confirmation), par une instruction à part dont la panne se journalise
  (`shopify_lignes_non_notees`) : 🔴 une erreur de `lierCommande` rendrait 503 à Shopify sur le chemin de la
  confirmation, et le webhook se rejouerait jusqu'au désabonnement. `shopify_commande_lignes` pointe sa commande par
  une clé étrangère en cascade : la purge d'une fiche, `customers/redact` et l'effacement du branchement l'emportent.
  Les critères « a acheté » (TOUS les produits, une sous-requête chacun), « n'a pas acheté » (AUCUN ; refusé seul par
  `normalizeFieldFilters`, il viserait presque tout l'espace) et « réassort » (le DERNIER achat d'un produit, un achat
  connu exigé) vivent dans `src/crm/segments.ts` ; une carte cadeau n'y entre jamais (décision de Julien du
  2026-11-23). 🔴 `ligneVisee` reprend MOT POUR MOT le prédicat des deux index partiels (`tests/contact-where.test.ts`
  le tient, et `tests/integration/shopify-produits.integration.test.ts` vérifie l'index servi). La console ne les
  propose que sur `produits: true` de `GET .../contacts/segments` ; `GET .../contacts/segments/produits` cherche les
  produits DÉJÀ VUS (jamais le catalogue, 20 au plus, `%` et `_` à la lettre), et `get_shopify_state` en rend les 20
  plus achetés à l'assistant, au mieux. L'onglet Shopify de la fiche lit les lignes par une requête à part, au mieux :
  il existait avant elles et ne doit pas tomber avec elles. Les collections (lot 6a) ont leur paragraphe plus bas ;
  le droit `read_products` qu'elles exigent est demandé dès le lot 5, pour le rattrapage (décision de Julien du 2026-11-24) ;
- **les deux boutons prêts du volet Shopify** (segments Shopify enrichis, lot 4) : « a écrit sans commander »
  (`segment_ecrit_sans_commande`) et « a cliqué sans commander » (`segment_clic_sans_commande`), valeur `true` et rien
  d'autre (`lireSegment` refuse le reste), réservés aux espaces à boutique (`CLES_COMMANDES`). La date du geste non
  nulle, et aucune ligne de `shopify_commandes` pour la fiche DANS L'ESPACE, sans fenêtre (une commande de test ou
  remboursée compte). Leur pastille compte le bouton SEUL, jamais croisé avec les autres filtres (décision de Julien du
  2026-11-23) : deux `count` dans `GET .../contacts/segments` (`boutons`), avec une boutique seulement, au mieux. 🔴 Une
  panne les omet sans faire tomber cette réponse, qui est la garde de TOUS les critères de segment. La console masque un
  bouton à zéro ou sans compte, sauf déjà posé. Le MCP les annonce `enum: [true]` (`wrote_without_order`,
  `clicked_without_order`) : la borne appliquée est annoncée ;
- **la dernière commande face à la dernière analyse** (segments Shopify enrichis, lot 7b, Entreprise) :
  `segment_commande_vs_analyse`, l'une des valeurs fermées de `RAPPORTS_ANALYSE_COMMANDE` (`aucune_apres`,
  `commande_apres`, `analyse_apres_commande`), refusée sinon (`lireSegment`). 🔴 Le temps de l'analyse est son DERNIER
  MESSAGE (`analyse_fenetre_fin`), jamais `analyse_le`, l'heure du passage du job, au moins 25 minutes plus tard : une
  commande payée entre les deux (la question, puis l'achat) serait dite « avant » et relancée à tort (relecture du lot).
  La clause relit la fiche par une jointure à `contacts` DANS L'ESPACE, bornée aux fiches analysées, jamais par une
  corrélation avec la requête principale (son alias change d'un lecteur à l'autre) ; une fiche sans analyse n'est dans
  aucune valeur, une commande au même instant que le dernier message est « avant » (les trois valeurs font une partition).
  L'outil (`order_vs_analysis`, énumération annoncée) le refuse sans boutique et sans la fonction `analyse` ; la console
  l'offre dans le volet Shopify des filtres (pas dans la section « Dernière analyse » : il ne marche qu'avec une
  boutique, décision de Julien du 2026-11-26 ; `CLES_SHOPIFY`, donc posé il ouvre le volet), et seulement si
  `GET .../contacts/segments` l'annonce (`analyseCommandes` : une boutique ET la fonction `analyse`),
  ce qui le ferme aussi à une API plus ancienne, qui refuserait la clé en 400. ⚠️ Le serveur HTTP ne refuse pas le critère
  sans boutique, comme les boutons « sans commander » : posé à la main, `aucune_apres` y vise toutes les fiches analysées ;
- 🔴 **le rattrapage des commandes passées** (segments Shopify enrichis, lot 5, migration 0313,
  `src/shopify/reprise.ts`) : les commandes payées CRÉÉES depuis minuit (UTC) il y a 60 jours, ou 24 mois au même jour
  du mois (lot 7a, `fenetreDuRattrapage` : hors Free, quand l'app a `read_all_orders`, lu avec les autres droits ; la
  fenêtre s'écrit sur la reprise au lancement et une offre changée en route n'y touche pas). 🔴 Une reprise LONGUE (sa
  fenêtre commence plus de 90 jours avant, `repriseLongue`) exige `read_all_orders` à chaque passage du job : sans lui,
  `refuse` (`READ_ALL_ORDERS_RETIRE`), Shopify ne rendant sinon que 60 jours en silence. Les commandes sont lues par l'API Admin
  GraphQL (`lirePageCommandes`, `src/shopify/commandes-lues.ts`, par `fetchPublic`), reformées en corps du webhook
  `orders/paid` puis validées par `schemaCommande` : le même numéro (`telephoneDeCommande`), le même montant et les
  mêmes lignes (`detailsDeCommande`) qu'une commande reçue. Seules les payées comptent (`PAID`, `PARTIALLY_REFUNDED`,
  `REFUNDED`). 🔴 Avant toute lecture, les droits de l'app (`lireDroitsDeLApp`, `currentAppInstallation.accessScopes`) :
  sans `read_products`, refus (`SANS_READ_PRODUCTS`), au lancement comme au passage du job, car `product` et `variant`
  d'une ligne n'existent par l'API qu'avec ce droit (mesuré le 2026-11-24 ; le webhook, lui, porte leurs identifiants
  sans lui). Un champ refusé se dit par le message de Shopify, jamais par une cause devinée. Une commande DÉJÀ notée
  garde sa fiche ; elle ne reçoit ses lignes que si elle n'en a aucune et que sa
  fiche est active (`commandesConnues`, `aCompleter`) : réécrire une commande complète la dirait tronquée à tort, le
  rattrapage lisant 50 lignes par commande quand le webhook en garde 250. Une inconnue rejoint la fiche ACTIVE de son
  numéro (`fichesParNumeros`, celle que `findByPhone` donnerait au webhook), sinon celle de son ACHETEUR
  (`telephoneDeLAcheteur` : le client, le champ `phone` de la commande, puis la facturation ; jamais la livraison).
  🔴 **Sans fiche, celle de l'acheteur est CRÉÉE** (lot 5b, décision de Julien du 2026-11-24, migration 0318), jamais
  sur le numéro de la livraison (un destinataire de cadeau n'entre pas : la commande est comptée sans fiche) : par le
  chemin de l'import des abonnés, `upsertManyByPhone` (consentante, la trace `sourceDuConsentement` qui nomme
  l'attestation, étiquette `Shopify`, autorité `import` qui ne lève jamais un STOP, la liste de refus, la limite
  revérifiée), marquée `nee_de = 'shopify'` sur les seules fiches insérées (le premier 131026 la supprime donc comme
  celle née d'un envoi, tant qu'elle n'a jamais écrit ni rien reçu), avec le nom de l'acheteur qui va avec ce numéro
  (`nomDeLAcheteur`). 🔴 La page s'écrit en UNE transaction (`ecrirePage`) : les fiches, puis chaque commande par
  `lierCommandeDans` (ses lignes derrière un point de reprise, au mieux : une ligne refusée laisse la fiche et la
  commande) ; une autre panne n'en laisse rien. Deux commandes du même acheteur : une fiche (dédoublonnées par la page,
  puis par `upsertManyByPhone` et l'index unique). 🔴 Jamais créée quand l'un des numéros de la commande appartenait à
  un contact SUPPRIMÉ après son paiement (la trace des numéros effacés, `effacementsDesNumeros` ; une date de paiement
  illisible devant une trace vaut un paiement d'avant ; une commande payée après l'effacement crée sa fiche, comme le
  webhook), est dans la liste de refus (`numerosEnRefus`), ou a été refusé en 131026 sur une fiche supprimée depuis
  (`commandesSansWhatsapp`, `shopify_envois`, qui couvre les suppressions d'avant la trace). La trace ne garde que la
  CRÉATION : une commande d'avant l'effacement rejoint une fiche qui existe (recréée par un autre chemin, ou par une
  commande d'après dans la même page). Les places de l'offre se lisent par page (`placesContacts`, les mêmes prédicats
  que le refus) et les acheteurs les prennent dans l'ordre des commandes ; au-delà, la commande est comptée
  `hors_plafond`. 🔴 Sans l'attestation EN VIGUEUR de la boutique (`attestationEnVigueur`), l'aperçu et le lancement
  refusent avant tout appel à Shopify, en deux voix (cause `attestation_absente`) : la console dit où cocher
  (`PHRASE_ATTESTATION_RATTRAPAGE`), l'outil MCP quoi demander au marchand (`PHRASE_ATTESTATION_RATTRAPAGE_CLAUDE`) ; le
  job la relit avant chaque page écrite et se clôt en `refuse` si elle est retirée (`PHRASE_ATTESTATION_RETIREE`, lue
  par les deux). Ni attribution de vente, ni joignabilité, ni message ; `commandes_depuis` ne bouge pas. Les lectures
  sont groupées par page (`commandesConnues`, `fichesParNumeros`, `numerosEnRefus`, `effacementsDesNumeros`,
  `commandesSansWhatsapp`, `placesContacts`), jamais une par commande. L'aperçu simule les créations d'une page à
  l'autre en mémoire (`Simulation`), sans rien garder après l'appel, et dit `remplitLesPlaces` quand ses fiches
  prendraient les dernières places d'une offre qui compte tous les contacts (`toutesOrigines` : ensuite, un inconnu qui
  écrit le premier est refusé). `shopify_reprises` tient
  une ligne par rattrapage, sans aucune donnée de personne : 🔴 un index unique partiel refuse une seconde reprise
  VIVANTE par espace (le lancement rend 409 avec la date de la vivante) ; le job (file `shopify-reprise`, rôle
  `analyse`) la prend par un BAIL de 180 s et un JETON DE GARDE renouvelés à chaque page, passe 2 minutes au plus,
  enfile sa suite PUIS libère le bail, et reprend au curseur. 🔴 TOUTE panne (Shopify, base, secret illisible) libère le
  bail et remonte : pg-boss rejoue, ses essais s'usent, puis la file d'échec ; tenu, le bail ferait réenfiler chaque
  rejeu sans rien user, sans fin. Un refus de Shopify clôt en `refuse` ; la boutique, relue avant d'écrire chaque page,
  coupée, effacée ou remplacée (la reprise garde son domaine) clôt en `erreur`. La dernière page et la fin s'écrivent
  ensemble (`finir` ajoute ses comptes) ; un job qui n'a pas pu être enfilé clôt sa reprise (`annuler`). Une reprise
  vivante sans passage depuis 15 minutes, bail mort, se dit `interrompue` et se clôt en `erreur` au lancement suivant.
  Une page trop lourde (5xx, `MAX_COST_EXCEEDED`) se redemande deux fois plus petite ; chaque passage journalise le coût
  de sa première page (`shopify_reprise_cout`). L'aperçu (`apercuReprise`) lit 25 s au plus, frein de Shopify compris
  (`delaiMs` borne l'appel entier), sans rien écrire, et dit `complet: false` quand il n'a pas tout lu, panne comprise.
  Les portes : trois routes de la carte (`.../commandes/apercu`, `.../commandes/rattrapage` en `POST` 202 et en `GET`,
  admin) et trois outils MCP ouverts à toutes les offres, à une personne nommée. Le dernier rattrapage TERMINÉ APRÈS le
  début du suivi courant (`fini_le >= commandes_depuis` : sans trou entre les deux) se lit dans `suiviSegments`, AU
  MIEUX (une panne le tait, jamais le suivi) : `GET .../contacts/segments` le rend (`rattrapeesDepuis`), `find_contacts`
  aussi (`orders_backfilled_since`) ;
- 🔴 **les collections des produits achetés** (segments Shopify enrichis, lot 6a, migration 0314, `src/shopify/collections.ts`) :
  une collection n'est pas dans la ligne, elle se lit sur le produit, chez Shopify, par un job (file `shopify-collections`,
  rôle `analyse`), JAMAIS sur le chemin du webhook. Le cache : `shopify_produits` (un produit vu dans les lignes, hors
  cartes cadeaux, son titre, `collections_lues_le`, `collections_incompletes` au-delà de 50 collections, un bail et un
  jeton), `shopify_produit_collections` (ses collections à la dernière lecture, REMPLACÉES en bloc, clé étrangère en
  cascade, index `(tenant_id, collection_id)`) et `shopify_collections_lecture` (l'état par espace : `lue_le`, la dernière
  lecture ABOUTIE, `demandee_le`, l'issue et son message ; jamais une colonne de `shopify_boutiques`, que chaque webhook
  lit). La lecture s'ENFILE à la lecture de la liste (`lireCollections` : `GET .../contacts/segments/collections`, et
  `get_shopify_state`) quand un produit des lignes n'a jamais été lu ou date de plus de 24 h, boutique branchée
  seulement ; `demander` ne pose qu'une demande vive à la fois (15 minutes, puis une minute après chaque issue), et un
  job qui n'a pas pu être enfilé efface la sienne. Aucun passage de toutes les boutiques. Le job lit d'abord les droits
  (`lireDroitsDeLApp`) : sans `read_products`, issue `sans_droit` et rien n'est lu. Puis il inscrit les produits des
  lignes (`synchroniser`, identifiants de 1 à 19 chiffres), 🔴 RÉSERVE les produits à lire par lots de 10 (`for update
  skip locked`, un bail de 180 s et un jeton : pg-boss ne déduplique rien, deux jobs ne lisent jamais le même produit, et
  un porteur dont le bail a été repris n'écrit plus rien), les lit par `nodes(ids:)` avec `collections(first: 50)`
  (`lireCollectionsDesProduits`, `src/shopify/collections-lues.ts`, par `fetchPublic`, chaque réponse par Zod), et les
  écrit dans une transaction : `hasNextPage` les dit incomplets, un nœud nul (produit supprimé chez Shopify) est LU sans
  collection, une réponse qui n'a pas un nœud par produit demandé ne s'écrit pas. La boutique est relue avant chaque
  écriture (coupée, effacée ou remplacée : rien de ce lot ne s'écrit). 🔴 Toute panne pendant un lot rend son bail avant
  de remonter (pg-boss rejoue) ; un lot trop lourd se redemande plus petit ; chaque passage journalise le coût de son
  premier lot (`shopify_collections_cout`) et passe 2 minutes au plus, puis se réenfile. La lecture est aboutie (`lue`)
  quand plus aucun produit n'est à lire. Le critère `segment_collection` (`{ collections: 1 à 20 identifiants, jours? }`,
  `lireSegment`) retient les fiches qui ont acheté au moins un produit de CHACUNE des collections (une sous-requête
  chacune, `ligneDansLaCollection`, le prédicat de l'index partiel des produits repris mot pour mot, `tenant_id = $1` sur
  les trois tables), telles qu'elles sont dans la boutique à la DERNIÈRE LECTURE. 🔴 Il est REFUSÉ, jamais « personne »,
  sans lecture aboutie ou pour une collection pas connue (`refusDesCollections`, `src/shopify/collections.pg.ts`) : la
  garde est posée dans `PgContactStore` sur CHAQUE lecture par filtres (`ouFiltres`, `selecteurDeMasse`, les seuls
  appelants de `buildContactWhere` et `buildBulkSelector`, tenu par `tests/collections-refus.test.ts`), donc liste,
  compte, action en masse, cible de campagne et suppression ; son `FiltreContactInvalide` rend 400 aux routes et un
  refus de l'outil au MCP (`src/mcp/serveur.ts`). La console ne le propose que sur `collections: true` de
  `GET .../contacts/segments` ; `find_contacts` rend `collections_read_at` (`suiviSegments`, au mieux). L'effacement du
  branchement emporte les trois tables (migration BLOQUANTE pour cette raison) ; le simple Couper les garde, sans relecture.
  `read_all_orders` entre dans la liste des droits (console, skill) ; le rattrapage le lit depuis le lot 7a ;
- 🔴 **les étiquettes des clients Shopify** (segments Shopify enrichis, lot 6b, migration 0319 ; lot 6b bis, migration 0326 ;
  `src/shopify/etiquettes.ts`) :
  les étiquettes que le marchand pose sur ses clients DANS SHOPIFY, dans une table à part, JAMAIS dans `contacts.tags`
  (les étiquettes Messaging Me) : un même mot des deux côtés fait deux critères, et le magasin
  (`src/shopify/etiquettes.pg.ts`) n'écrit jamais `contacts` (tenu par `tests/migration-0319.test.ts`). Quatre tables :
  `shopify_clients` (les LIENS entre clients Shopify et fiches, plusieurs à plusieurs depuis la 0326 : clé
  `(tenant_id, client_id, contact_id)`, `vu_le`), `shopify_etiquettes` (les étiquettes de chaque couple fiche-client,
  `client_id` depuis la 0326, REMPLACÉES en bloc à chaque lecture de CE client ; une fiche porte l'union de celles de ses
  clients ; une clé étrangère vers le lien, en cascade : un lien défait emporte ses étiquettes ; 255 caractères au plus,
  la borne de Shopify, index `(tenant_id, lower(etiquette))`), `shopify_fiches_cherchees` (une fiche déjà cherchée
  par son téléphone ; ni le téléphone ni le résultat ; le geste du marchand les efface toutes, la relecture quotidienne
  jamais) et `shopify_etiquettes_synchro` (l'état par espace :
  `allumee`, ÉTEINTE par défaut, `synchro_le` la dernière synchronisation ABOUTIE, la demande, la synchronisation en
  cours, son dernier client lu, l'issue, les comptes, le bail et le jeton ; jamais une colonne de `shopify_boutiques`).
  Les trois tables de la fiche cascadent avec elle, chacune par un index sur `contact_id` seul (migration 0320 : leurs clés
  commencent par `tenant_id`, la cascade ne nomme que `contact_id`) ; `purgeMany` (qui anonymise sans supprimer) et `effacerBranchement`
  les nomment, l'état d'abord (l'ordre des verrous de l'écriture), d'où la migration BLOQUANTE ; `contactsLies`
  (`customers/redact`) ne passe JAMAIS par `shopify_clients` (lot 6b bis : une fiche reliée par une adresse peut être celle
  d'un proche, que l'effacement du client ne doit pas purger) ; la fiche du client se retrouve par son numéro et ses
  commandes, et `oublierClientShopify` défait tous ses liens, ses étiquettes partant avec eux. La synchronisation s'allume sur la carte
  (`PUT .../integrations/shopify/etiquettes`, qui lance aussitôt) ou par `sync_shopify_customer_tags` ; « maintenant »
  (`POST .../etiquettes/synchro`) ; une seule vit à la fois (`demander`, `synchroVivante` : commencée, et un bail qui court
  ou un progrès de moins de 15 minutes ; 🔴 chaque terme sous `coalesce(..., false)`, sans quoi une synchronisation
  périmée au bail nul, ce que laisse toute panne, valait NULL et ne se relançait plus jamais), et la Free n'en demande qu'une par 24 h (429,
  `rate_limited` au MCP, avec le délai). La relecture quotidienne part du balayage horaire de Shopify du worker
  (`relancerEtiquettesDues`, `dues` : la seule requête transverse, les espaces ALLUMÉS, boutique branchée, offre autre que
  `base` par `offre_de_l_espace`, dernière demande de plus de 24 h ; `for update skip locked`), jamais un passage de toutes
  les boutiques. Le job (file `shopify-etiquettes`, rôle `analyse`) 🔴 prend la synchronisation par un BAIL (`prendre`,
  `for update skip locked`, 180 s, un jeton) ; chaque écriture verrouille d'abord la ligne d'état PAR CE JETON (un porteur
  dont le bail a été repris n'écrit plus rien), puis les fiches visées `for key share` en ne gardant que les ACTIVES (en
  conflit avec le `for update` de `purgeMany` : une fiche purgée n'est jamais écrite). Il lit d'abord les droits (sans
  `read_customers`, issue `sans_droit`), puis en deux temps repris au passage suivant. 🔴 Un client se relie à CHAQUE fiche
  de ses numéros chez Shopify (lot 6b bis, décision de Julien du 2026-11-25, « le max de numéros ») : ses coordonnées
  (`defaultPhoneNumber`) et ses adresses enregistrées (`addressesV2`, 10 au plus ; mesuré, la dernière commande n'apporte
  aucun numéro de plus), chacun normalisé au pays de SON adresse (`numerosDuClient`) ; plusieurs clients d'un
  numéro relient tous sa fiche. JAMAIS par une commande notée (`shopify_commandes`, dont la fiche est celle du téléphone
  de livraison d'abord) : seul ce que Shopify rend pour le client relie. Il cherche les fiches pas encore cherchées, reliées
  ou non (`aChercher`, le prédicat de `contacts_tenant_phone_uidx` repris ; 25 par recherche `phone:... OR phone:...`,
  dix clients rendus au moins, cinquante au plus, le plafond du coût ; chaque client REVÉRIFIÉ sur ses numéros, un client
  illisible rendant la page incomplète ; un curseur de téléphone le temps d'un passage ; une recherche COMPLÈTE remplace
  les liens de la fiche cherchée, une page incomplète se redemande plus petite et n'en défait aucun), puis lit les clients reliés par lots de 250 depuis le dernier lu (`nodes(ids:)`,
  `src/shopify/etiquettes-lues.ts`, par `fetchPublic`, chaque réponse par Zod, une réponse qui n'a pas un nœud par client
  ou qui porte une erreur ne s'écrit pas), ses étiquettes remplacées sur chacune de ses fiches. Un nœud nul (client
  supprimé ou fusionné chez Shopify) perd tous ses liens, leurs étiquettes et la marque de ses fiches ; un lien vers une
  fiche qui n'existe plus se défait, et un client dont aucune fiche n'existe plus est compté puis oublié. La boutique est
  relue avant chaque écriture ; le frein de Shopify est respecté, le coût du premier lot de chaque temps journalisé
  (`shopify_etiquettes_cout`), un passage dure 2 minutes au plus puis se réenfile ; toute panne rend le bail avant de
  remonter. La synchronisation est aboutie (`lue`) quand le dernier client relié est lu. Le critère
  `segment_etiquette_shopify` (`{ etiquettes: 1 à 20 textes de 1 à 255 caractères, mode: toutes | une }`, `lireSegment`,
  dédupliquées sans la casse) compare SANS LA CASSE (`ficheAvecEtiquetteShopify`, l'expression de l'index reprise mot pour
  mot, `tenant_id = $1`) ; 🔴 il est REFUSÉ, jamais « personne », tant qu'aucune synchronisation n'a abouti
  (`refusDesEtiquettesShopify`, `src/shopify/etiquettes-garde.ts`, posée avec celle des collections dans
  `exigerSegmentsShopifyLus` de `PgContactStore`), puis s'applique même à une étiquette que personne ne porte. La console
  ne le propose que sur `etiquettesShopify: true` de `GET .../contacts/segments` ; `GET .../contacts/segments/etiquettes-shopify`
  rend les 50 étiquettes que portent le plus de fiches et l'état (une lecture seule, qui n'enfile rien) ; `find_contacts`
  rend `shopify_tags_synced_at`, `get_shopify_state` l'état et la liste (`shopify_tags`). La copie vers une étiquette
  Messaging Me est l'action en masse (ou `tag_contacts`) sur la cible du critère : jamais la synchronisation. 🔴 LES
  ÉTIQUETTES EN DIRECT (lot 6d, sans migration) : les sujets GraphQL `CUSTOMER_TAGS_ADDED` et `CUSTOMER_TAGS_REMOVED`
  (`SUJETS_ETIQUETTES`, `src/shopify/abonnements.ts`) s'abonnent À PART du branchement, au mieux, pendant chaque
  synchronisation d'une boutique de la CONSOLE hors Free, une fois les téléphones cherchés et avant le premier client lu
  (un refus ne bloque rien, un sujet déjà abonné vaut « déjà ») ; jamais une
  boutique de Claude Code, dont le `shopify.app.toml` ne les porte pas (l'écriture du sujet dans le toml n'est pas vérifiée,
  et une ligne fausse ferait échouer `shopify app deploy`). Le récepteur (`traiterWebhookShopify`) accepte
  `customer.tags_added` et `customers/tags_added` (la doc ne dit pas l'en-tête exact), lit `{ customerId, tags }` par Zod
  et applique TELS QUELS les ajouts ou les retraits (`appliquerDuWebhook`, sans la casse au retrait) sur chaque fiche
  ACTIVE reliée au client, synchronisation allumée et hors Free, en une écriture, sans appel à Shopify ni file ; il répond
  TOUJOURS 200 (une panne se journalise, la relecture quotidienne répare). Un sujet inconnu se journalise par son nom
  (`shopify_sujet_inconnu`). L'onglet
  Shopify de la fiche lit ses étiquettes au mieux. LA FUSION DE DEUX CLIENTS (lot 7d, sans migration) : le sujet
  `CUSTOMERS_MERGE` (`SUJETS_FUSION`, droit `read_customer_merge`) s'abonne au même moment que les étiquettes, à part, et
  SEULEMENT si l'app a le droit ; le récepteur lit `customers/merge` (les GID du client gardé et du client absorbé, le
  statut) et n'agit que sur `completed` en toutes lettres (la doc ne dit pas quand l'événement part : tout autre statut
  se journalise, un corps illisible journalise le NOM de ses clés). `fusionnerClients` fait passer au gardé, dans
  l'espace et en une transaction, les liens de l'absorbé vers les fiches actives (sans doubler une fiche déjà liée au
  gardé), leurs étiquettes, puis retire ces liens et fait passer ses commandes notées ; toujours 200. Elle verrouille
  d'abord la ligne de `shopify_etiquettes_synchro` de l'espace, comme toute écriture de la synchronisation (sans elle,
  rien à fusionner). La relecture par numéro fait foi : un lien recopié sur une fiche dont le numéro n'est pas resté dans
  le client fusionné disparaît à la recherche suivante, et les étiquettes propres au gardé n'atteignent les fiches reçues
  qu'à la relecture. Le droit est dans `DROITS_SHOPIFY` et la skill depuis sa mesure du 2026-11-27 (Shopify l'accepte sans approbation,
  `tests/shopify-droits-parite.test.ts` tient les deux listes égales) ; une boutique de Claude Code a le droit mais pas le
  sujet, que son `shopify.app.toml` ne déclare pas tant que la CLI ne l'a pas vérifié ;
- 🔴 **les segments natifs Shopify** (segments Shopify enrichis, lot 6c, migration 0327 ; `src/shopify/segments-lues.ts`,
  le troisième temps de `src/shopify/etiquettes.ts`) : les segments que le marchand construit DANS SHOPIFY, lus par la
  MÊME synchronisation que les étiquettes (le même interrupteur, le même bail et le même jeton, la même relecture
  quotidienne). Deux tables : `shopify_segments` (la liste lue, relue au début du troisième temps de chaque passage, 13 points :
  identifiant, nom, requête ShopifyQL gardée pour l'affichage et JAMAIS réévaluée ; `suivi`, le choix du marchand, 20 au
  plus, `BORNES_SEGMENTS.segmentsShopifyMax` ; `absent_le` quand une liste COMPLÈTE ne le rend plus, ses membres partent et
  son nom reste pour le refus ; `lu_le`, la dernière lecture complète de ses membres ; `partiel` ; les comptes ; et la lecture
  en cours : `lecture_debut`, `curseur`, `requete_asynchrone`, `lecture_membres`) et `shopify_segment_membres` (les FICHES de
  chaque segment, `vu_le` ; aucune liste brute des membres, un membre sans fiche est compté puis oublié ; en cascade avec la
  fiche et avec le segment, index `contact_id` pour la première). `purgeMany` et `effacerBranchement` les nomment (migration
  BLOQUANTE). Le choix : `PUT .../integrations/shopify/segments` (`{ segments }`, exactement ces segments, la liste vide arrête
  tout) ou `segments` de `sync_shopify_customer_tags` (`suivreSegmentsShopify` ; synchronisation déjà allumée, l'outil fait le
  choix seul) ; un segment inconnu ou disparu refuse le choix entier, un segment quitté perd ses membres et sa lecture, et le
  choix lance une synchronisation (refusée, la Free qui attend, le choix reste écrit et la prochaine le lit). Le troisième temps,
  après les clients : chaque segment SUIVI pas encore lu dans CETTE synchronisation (`prochainSegment`, `lu_le` comparé à
  `en_cours_depuis` ; une lecture commencée par une synchronisation morte repart de zéro), page par page de 1 000 membres
  (`customerSegmentMembers(segmentId:)`, environ 140 points ; le numéro d'un membre est celui du client), chaque page écrite
  sous le jeton (`ecrirePageSegment`), et seulement si la lecture en est encore à cette page (`curseur is not distinct from`
  le curseur lu : décoché puis recoché pendant l'appel, le segment repart de sa première page) : les fiches ACTIVES de ses
  clients par `shopify_clients` (tous leurs numéros) entrent, datées. 🔴 La DERNIÈRE page clôt la lecture : les appartenances plus anciennes que `lecture_debut` partent, les comptes
  s'écrivent ; jamais avant, une lecture inachevée ne rétrécit pas la cible, et `finir` sur une autre issue que `lue` marque
  `partiel` les segments en cours de lecture. Un segment lourd (`USE_CUSTOMER_SEGMENT_MEMBERS_QUERY_CREATE_MUTATION`) passe
  par la requête asynchrone : `customerSegmentMembersQueryCreate`, suivie (`done`), pas prête le passage rend son bail et se
  réenfile dans 15 s (`REQUETE_ASYNCHRONE_ATTENTE_S`), prête elle se lit par `queryId` ; perdue chez Shopify, elle est oubliée
  et recréée au passage suivant. 🔴 LES SEGMENTS NE BLOQUENT JAMAIS LES ÉTIQUETTES : une liste refusée, un segment refusé et
  une requête pas prête au-delà de 30 minutes depuis la première (`REQUETE_ASYNCHRONE_MAX_MS`, datée par `lecture_debut`,
  contrôlée sans appel) sont journalisés (`shopify_segments_refuses`, `shopify_segment_saute`) et laissés de côté pour le
  passage (`prochainSegment(..., sauf)`) ; la synchronisation aboutit, le segment commencé se dit partiel et la suivante le
  reprend de zéro. Sans la borne, une requête jamais prête la réenfilerait sans fin ; avec un arrêt en `erreur`, elle
  empêchait de dater les étiquettes lues et de lire les segments suivants (relecture du lot). `pas_fini` sans requête et
  une page qui rend son propre curseur sont des pannes.
  Aucun webhook de segment. Le critère `segment_segment_shopify` (`{ segments: 1 à 20 identifiants en chiffres, mode: toutes
  | une }`, `ficheDansLeSegmentShopify`, `tenant_id = $1`, servi par la clé primaire) est 🔴 REFUSÉ en nommant le segment,
  jamais « personne », pour un segment inconnu, disparu, plus suivi ou jamais lu (`refusDesSegmentsShopify`, dans
  `exigerSegmentsShopifyLus`). La console ne le propose que sur `segmentsShopify: true` ; `GET .../contacts/segments/segments-shopify`
  rend la liste et l'état (une lecture seule) ; `get_shopify_state` la rend sous `shopify_segments`, et l'outil cible par
  `shopify_segments`. La copie vers une étiquette Messaging Me est, comme pour les étiquettes, l'action en masse ;
- **le secret qui vérifie doit être celui de la boutique relue** : le cache d'une minute ne laisse pas passer un
  webhook de l'ancienne app après une reconnexion, et `shop/redact` n'efface jamais une boutique `connectee` ;
- 🔴 **la relance de panier est balayée DANS L'API** (`src/shopify/relance.ts`, la minuterie d'une minute de
  `src/index.ts`), pour la même raison que le traitement : l'envoi public n'existe qu'ici. Chaque copie balaie ; la
  réclamation (`reclamerPaniersDus`, `for update skip locked`) pose `relance_le` dans la même écriture, donc un panier
  n'est relancé qu'une fois, et une relance qui échoue après sa réclamation est perdue, pas renvoyée. Un panier dû :
  ouvert, avec téléphone et lien, sa dernière modification au-delà du délai de SA boutique (connectée, hors pause, la
  ligne du panier allumée, le panier modifié après `paniers_depuis`). Un panier ne se garde que si cette ligne est
  allumée et la boutique hors pause (une relance branchée plus tard ne relance pas d'un coup des paniers notés sans
  elle), et toute connexion efface les paniers de l'espace. Avant d'envoyer la relance d'un panier, les parcours des
  AUTRES paniers du contact s'arrêtent (décision 33 : le plus récent prend la place) ; une commande arrête le parcours de
  son panier AVANT la confirmation, sans jamais la bloquer (`fermerSiPanier`). 🔴 Une
  commande (`orders/create` ou `orders/paid`, par `checkout_token`) ou un `completed_at` ferme TOUJOURS le panier qui
  existe, relance éteinte comprise (éteinte puis rallumée, elle relancerait sinon un client qui a commandé), et ne
  l'ÉCRIT fermé d'avance que relance active ; elle ferme aussi les autres paniers ouverts de son numéro. Un panier
  fermé ne se rouvre jamais, l'envoi le relit juste avant de partir, et il part au bout de sept jours (minuterie
  `shopify-evenements` du worker).
- 🔴 **l'import des clients ne retient que les ABONNÉS, revérifiés client par client** (`src/shopify/clients.ts`) :
  Shopify ignore en silence un filtre de recherche inconnu, et `customersCount` ignore tout filtre (mesuré). Le filtre
  envoyé ne sert qu'à lire moins de pages ; c'est `estAbonne` (e-mail ou SMS `SUBSCRIBED`) qui décide. Seul le
  téléphone du CLIENT (`defaultPhoneNumber`) est retenu : `customers/redact` ne porte que lui. La lecture s'arrête à
  `BUDGET_LECTURE_MS` (le proxy coupe à 45 s) en rendant `complet: false`. Les fiches
  passent par `importContacts`, le chemin de l'import HubSpot : depuis la console SANS consentement (`optIn: false`),
  depuis Claude consentantes (`declarePar`, la personne connectée : `optIn: true` et une source qui la nomme, décision de
  Julien du 2026-10-25), autorité `import` (un STOP reste un STOP), étiquette `Shopify`, aucun événement d'automation.
  L'envoi au oui de `send_template_to_contact` déclare de même l'accord de la personne (`consent: opted_in` dans le
  corps de `POST /v1/sends`, signé de la personne qui a préparé), que `appliquerConsentement` refuse sur une fiche
  désabonnée. L'aperçu compte les
  places par `placesContacts`, sur les MÊMES prédicats que `verifierPlaceContacts` (`FICHE_ACTIVE`,
  toutes origines) : l'annonce et le refus comptent pareil. Un nombre au-delà des places libres est refusé avant d'écrire. Le jeton
  `client_credentials` se redemande à chaque appel (`demanderJeton`), avec le secret que `acces` déchiffre pour
  l'espace.

- 🔴 **deux origines de branchement, jamais confondues** (`shopify_boutiques.origine`, migration 0249) :
  `claude_code`, l'app de la CLI, dont les webhooks sont déclarés dans l'app (`shopify.app.toml`) ; `console`, l'app
  créée à la main sur le tableau de bord développeur de Shopify, qui n'a AUCUN écran pour ses webhooks : notre serveur
  les abonne par l'API au branchement (`abonnerWebhooks`, six sujets, « already been taken » vaut « déjà », mesuré).
  Abonner ceux d'une app de la CLI ferait tout recevoir en double. Les sujets RGPD ne s'abonnent pas sans la CLI : une
  boutique de la console ne reçoit pas les demandes d'effacement (le marchand efface à la main), et sa désinstallation
  (`app/uninstalled`) EFFACE son branchement au lieu de le couper, puisque `shop/redact` ne viendra jamais ;
- 🔴 **le ménage différé** (`src/shopify/preparation.ts`, file `shopify-oubli-modele`) : un travail programmé (`oublierPlusTard`,
  un quart d'heure plus tard) que le worker traite (`traiterOubli`) en RELISANT avant de supprimer, parce que supprimer
  tout de suite ferait échouer les envois qui ont lu l'ancien modèle juste avant (confirmation en vol, lot de relances
  réclamé). Deux sortes de travaux : un modèle de l'ancien assistant (`shopify_<événement>_<horodatage base 36>`,
  reconnu par `estModeleDeLAssistant` : le nom exact ET un horodatage plausible), gardé tant qu'un ancien message ou une
  attente le nomme, que plus aucun geste n'enfile depuis le lot 5 ; un template de bloc d'une automation (`type:
  'bloc'`, ci-dessus). La suppression est celle de l'écran Modèles (`supprimerUnModele`), qui refuse tant qu'une
  campagne active s'en sert : un refus se retente toutes les heures, six fois, puis s'abandonne
  (`shopify_modele_oubli_abandonne`). Une relance porte en pied « Répondez STOP... » (une réponse texte désabonne ; un
  bouton, non) ;
- **le prénom de secours** (2026-10-23, `avecPrenomDeSecours`) : le prénom est facultatif au paiement de Shopify ; un
  envoi (relance comme message de commande) qui demande `first_name` sans l'avoir le remplace par `PRENOM_DE_SECOURS`
  (« à vous », « there », selon la langue du modèle, la règle du pied), au lieu de finir en `donnee_manquante` (relance
  consommée). Les autres données manquantes, elles, bloquent toujours l'envoi ;
- **les textes, les données et leurs libellés** vivent dans `web/lib/partage/shopify-messages.ts`, que le serveur
  importe (`src/shopify/donnees.ts`) : la console et le serveur disent la même chose.

`tenant_id = $1` sur chaque requête du store, sauf SIX lectures transverses nommées dans le fichier :
`boutiqueParDomaine` et `couperParDomaine` (le domaine DONNE l'espace), `purgerEvenements`, `reclamerPaniersDus` (qui
joint chaque panier à sa boutique et à sa ligne par `tenant_id`), `purgerPaniers` et `attentesAnciennes` (l'ancien filet
de l'activation, sans appelant depuis le lot 5b : à retirer avec l'écran d'avant).

---

## 6. Asynchrone, concurrence, idempotence

### Les files

**Source unique : `BASE_QUEUES` dans `src/queue/names.ts`.** Le nombre réel de files côté `/ops` est **chaque
file de base plus sa DLQ** (`dlqName`) : ne l'écrivez pas en chiffres, il a déjà été faux ici ET dans un
commentaire du code.

La cadence de polling se règle **par file**, sur la latence réellement utile, pas sur un défaut global :

| Latence | Cadence | Files |
|---|---|---|
| conversationnelle (quelqu'un attend) | 2 s | `webhook`, `agent-turn` |
| interactive (l'opérateur regarde l'écran) | 5 s | `campaign-run`, `automation-event`, `evenements-distribution`, `evenements-envoi` (l'application d'un client attend) |
| de fond (personne n'attend) | 30 s | `webhook-status`, `analyze-conversation`, `push-analysis`, `hubspot-catchup`, `optout-poussee`, `hubspot-stop`, les files d'adaptateur de signaux (`signaux-batch`, et toute future `signaux-*`) |
| dépôt inspecté, consommé par personne | 60 s | toute DLQ |

La carte de latence de `/ops` passe au rouge au-delà du seuil de la FILE (`seuilLatenceSecondes`, même fichier) : 30 s,
le SLO d'un message entrant, ou trois cadences pour une file sondée lentement, qui attend jusqu'à une cadence avant même
d'être vue. Le serveur l'envoie avec chaque ligne ; l'écran ne tient aucune liste de files. ⚠️ `webhook-status` reste
vert jusqu'à 90 s, alors que le retour d'un fil à l'agent de Meta attend l'accusé de notre dernier envoi
(`demanderReleaseMba`) : une reprise retenue jusque-là ne se voit pas en rouge. Depuis qu'elle est vidée en continu
(ci-dessous), un paquet d'accusés n'attend plus que la première lecture, 30 s au plus.

🔴 **Pourquoi pas le défaut de pg-boss (2 s partout)** : mesuré, le polling à vide des quatre process (mba api
et worker, mm-hubspot api et worker) produisait 663 000 requêtes et 249 Mo d'egress par jour pour 157 jobs en
table, soit 7,5 Go par mois contre 5 Go inclus. L'egress d'un sondage à vide est du pur overhead.

**Deux mécanismes corrigent la lenteur sans la supprimer** : les files dont la latence se RESSENT sont
réveillées par LISTEN/NOTIFY (`FILES_NOTIFIEES`), et toute file qui accumule au-delà de son seuil de rafale
cesse d'attendre entre deux prises jusqu'à s'être vidée. ⚠️ La concurrence, elle, ne bouge pas : c'est elle qui
protège les entrants, pas la cadence. Rendre une rafale rapide n'autorise pas à en traiter deux ensemble.

🔴 **LE SEUIL DE RAFALE EST PAR FILE** (`SEUILS_RAFALE`, défaut `SEUIL_RAFALE`), et la distinction qui l'impose
est celle entre une AVALANCHE et un PAQUET. Le défaut est calibré sur l'avalanche d'une campagne ; l'usage
ordinaire d'une file d'accusés est un paquet de trois à douze, qui n'atteint jamais ce défaut et se vide donc
au rythme de l'horloge. ⚠️ La comparaison de pg-boss est STRICTE (`readyCount > seuil`) : le nombre écrit est
celui d'AVANT le déclenchement, et un seuil de `3` posé en pensant « dès trois » laisserait hors rafale le cas
le plus fréquent, sans aucun symptôme. ⚠️ Ce qui rend un seuil bas SÛR n'est pas sa valeur, c'est la garde
anti-boucle de pg-boss : la rafale exige que la dernière prise ait ramené un job, donc une file vide retombe
toujours sur sa cadence lente et l'egress au repos ne bouge pas. ⚠️ Pour la file des accusés, le seuil bas n'a
PAS suffi : le compte qu'il compare est en cache 60 s, et un paquet arrivé entre deux rafraîchissements passait un
job par cadence (98 s pour le dernier, mesuré en production). C'est le vidage continu qui la règle (plus bas).

🔴 **LA CONCURRENCE MULTIPLIE LE SONDAGE, et le tableau ci-dessus ne se lit pas sans elle.** Chaque unité de
concurrence est un worker pg-boss avec SA PROPRE boucle : une file sonde `concurrence / cadence` fois par
seconde, pas `1 / cadence`. `agent-turn` (concurrence 12, cadence 2 s) tapait ainsi la base six fois par
seconde pour une file vide. C'est pourquoi le FILET de sondage, celui qui s'applique quand la notification
est vivante, vaut `SONDAGE_FILET_NOTIFIE` (60 s) et non la cadence de base : la notification annule le
sommeil du worker à l'instant (vérifié dans la source de pg-boss et mesuré à 37 ms sur 102 jobs réels), et
`pollingIntervalSeconds` reste le repli automatique quand l'écouteur n'a PAS PU S'OUVRIR : sa première ouverture se
retente trois fois au démarrage (`ATTENTES_ECOUTE_MS`, `PgBossQueue.start`, avant tout traitement enregistré), et
seul le dernier échec alerte. Un écouteur établi qui tombe, lui, est rouvert par pg-boss (attente doublée jusqu'à
30 s), qui réveille alors toutes les boucles des files notifiées ; pendant la coupure, le filet s'applique toujours,
pas la cadence de base. 🔴 **pg-boss ne le rouvre que sur une ERREUR**, et un écouteur ne fait qu'attendre : coupé d'un
seul côté, il restait « établi » côté worker pour toujours (vécu le 2026-11-05, absent de la base depuis la nuit,
chaque entrant à 0,6-4,3 s au lieu de 0,01). La sonde TCP (`SONDE_TCP`, `src/db/sonde-tcp.ts`, 60 s) est posée sur
les connexions de pg-boss, écouteur compris : une base qui a fermé répond par un refus à la première sonde, un chemin
muet se voit en une douzaine de minutes, et l'erreur part en alerte Telegram (`queue.onError`). Seule `webhook` a un filet court
(`FILETS_NOTIFIES`, 5 s), la ceinture du vidage continu ci-dessous ; `agent-turn` garde 60 s, ses douze boucles
rendraient un filet court coûteux.

🔴 **UNE NOTIFICATION NE RÉVEILLE CHAQUE BOUCLE QUE POUR UNE LECTURE**, d'où le vidage continu de `webhook`
(`FILES_VIDEES_EN_CONTINU`). Plusieurs notifications reçues pendant un traitement se fondent en un seul drapeau,
et une boucle qui a traité un message repart dormir son filet si rien ne l'a notifiée entre-temps ; la rafale ne
s'engage que sur un compte mis en cache. Ce qui arrive plus vite que le worker ne traite restait donc en file
jusqu'au filet (mesuré sur le banc des trente espaces : 120 messages d'un coup, le pire à 67 s). `webhook` est
donc enregistrée boucle par boucle, et chaque message traité les réveille toutes (`notifyWorker`) jusqu'à une
lecture vide : 8,6 s au pire sur la même rafale. Le plafond d'un message à la fois par contact tient, pg-boss le
suivant par nom de file. ⚠️ Pas `burstWhenBatchFull` (il exige des lots de deux, et `batchSize: 1` protège une
tâche réussie du rejeu de sa voisine en échec), ni de seuil de rafale à zéro (refusé au démarrage, minimum 1).

`webhook-status` est vidée en continu elle aussi, SANS être notifiée : Meta rend ses accusés par paquets de trois ou
quatre, sous le compte en cache de la rafale, et la file les prenait un par lecture de 30 s (98 s pour le dernier d'un
paquet, mesuré dans `pgboss.job`). Un paquet attend désormais la lecture suivante, puis se vide d'une traite. Sa
cadence de 30 s et sa boucle unique ne bougent pas : elle ne prend toujours qu'une connexion, et une grosse campagne se
vide au rythme de la rafale d'avant. Le vidage ne se déclenche que par `notifyWorker`, indépendant de LISTEN.

`analyze-conversation` l'est aussi (2026-11-05), sans être notifiée : une analyse à la fois par espace puis un tour de
30 s laissait vingt conversations d'un espace s'analyser en dix minutes, pour 2,5 s de travail chacune. Les deux
plafonds restent (un par espace, suivi par pg-boss sur toutes les boucles de la file, et
`ANALYZE_CONVERSATION_CONCURRENCY` en tout). ⚠️ Le débit maximal passe d'environ 6 à 70 analyses par minute, sur notre
clé Anthropic et sans plafond de dépense : une rafale se paie plus vite, pour le même total. Ce qui suit l'analyse suit
son rythme : les automations « conversation analysée » et les signaux partent jusqu'à 24 fois par minute et par espace
(la garde STOP s'applique toujours), la poussée vers HubSpot garde sa cadence de 30 s et absorbe le surplus en file.
Une panne d'Anthropic de plus de cinq minutes épuise désormais les tentatives de tout l'arriéré (10, 20, 40, 80, 160 s)
au lieu d'une analyse par tour : pic de file d'échec et d'alertes, sans perte, la conversation restée `queued` étant
remise en file par le balayage (`reclaimStaleQueued`, `src/analysis/sweep.ts`).

`automation-event` l'est aussi (2026-12-01), et reste notifiée : six boucles, un démarrage de scénario à la fois par
espace. Une boucle qui tombait sur l'espace déjà servi revenait à vide (pg-boss rend le job en trop à la file), et un
reste sous le seuil de rafale attendait le filet de 60 s : 325 s pour le plus vieux, mesuré pendant une campagne. Les
deux plafonds ne bougent pas, donc ni l'ordre des événements d'un espace ni les connexions. ⚠️ Un événement en échec
est rejoué 10 à 20 s plus tard (il l'était aussitôt), donc après les suivants du même espace.

🔴 **TOUTES LES FILES SONT VIDÉES EN CONTINU, SAUF `FILES_NON_VIDEES`** (2026-12-01, incident 8). Rejouées une par une avec
les réglages réels de leur consommateur, 21 files sur 27 prenaient un petit paquet d'un même groupe à un job par cadence
(une boucle seule) ou à un job par MINUTE et par groupe (plusieurs boucles sous un plafond par groupe : réveillées
ensemble, une seule passe, les autres rendent le job et se rendorment le filet). Le vidage est devenu le défaut, et une
exception s'écrit avec sa raison : `agent-turn` et `evenements-envoi`, dont le plafond de 4 par groupe ne tient pas dans
des boucles de concurrence 1 (pg-boss refuserait de démarrer ; `PgBossQueue.work` retombe sur l'enregistrement normal et
le journalise, `vidage_impossible_plafond_par_groupe`). Coût mesuré sur un worker complet (pool pg-boss de 2, 10 ms
d'aller-retour) : nul au repos, 2,5 à 10 % de requêtes de plus sous une rafale de milliers de jobs, aucune incidence sur
les entrants. `tests/integration/queue-vidage-toutes.integration.test.ts` relit chaque `queue.work` de `src/worker.ts`
et exige qu'un paquet de 10 jobs d'un même espace parte dans la cadence de sa file, le dernier au plus 10 s après le
premier.

🔴 **LES MESSAGES REÇUS D'UN CONTACT SE REJOUENT DANS LEUR GROUPE** (`REJEU_DANS_LE_GROUPE_MS`, `webhook` et
`application-entrant`, 2026-12-01). Un job en échec quitte son groupe pour sa file de rejeu, et le suivant du même
contact passe devant : mesuré, `webhook` traitait 2, 3 puis 1 quand le premier échouait une fois. Il est désormais
retenté sur place, son groupe tenu, après 1 s puis 3 s (4 s au plus, décision de Julien), avant d'être rendu à pg-boss.
Une panne qui dure ne bloque donc les suivants d'un contact que 4 s. Tenu par
`tests/integration/queue-ordre-entrants.integration.test.ts` et `tests/queue-rejeu-groupe.test.ts`.

🔴 **CHAQUE FILE PORTE UN BATTEMENT DE CŒUR** (`BATTEMENT_SECONDES`, 20 s, rafraîchi toutes les 5 s pendant le
traitement), posé par `updateQueue` puisque les files existent. La supervision de pg-boss passe toutes les
`SURVEILLANCE_FILES_SECONDES` (10 s) et son moniteur toutes les 9 (pg-boss compare strictement), sur le SEUL worker
principal (`superviseLesFiles`) : elle couvre toutes les files, et la doubler doublait l'egress de sa relecture de
`pgboss.queue`. Le cache des files de chaque processus garde son défaut de 60 s, pour la même raison. Sans
battement, la tâche en cours d'un worker mort (crash, mémoire, `docker kill`) attendait son expiration, 15 min,
avant d'être rejouée (mesuré : 932 s ; avec lui : 29 s). Il reconnaît un worker MORT sans tuer une tâche LENTE, ce
qu'une expiration courte ferait, et quatre battements manqués sont exigés avant de rejouer. ⚠️ Les tâches recopient
le battement de leur file à leur création : celles déjà en file lors d'un déploiement gardent l'ancien comportement.
⚠️ **Un retour arrière du code ne retire PAS le battement des files** (il vit dans `pgboss.queue`) : pg-boss
continuerait de le rafraîchir à son défaut (la moitié du battement) et de surveiller toutes les 60 s, soit deux
battements de marge seulement. Le retirer avec le code : `updateQueue(<file>, { heartbeatSeconds: null })`. Même
chose pour le délai de rejeu d'une file vidée en continu (ci-dessous), qui reste dans `pgboss.queue` : sans danger,
mais `updateQueue(<file>, { retryDelay: 0 })` le retire.

🔴 **LES FILES VIDÉES EN CONTINU ONT UN DÉLAI DE REJEU** (`DELAI_REJEU_VIDAGE_SECONDES`, 10 s, doublé à chaque tentative).
Les files sont créées sans délai : une tâche en échec est remise en file aussitôt, et le vidage la relit tout de
suite. Sans ce délai, ses six tentatives s'enchaînaient en une seconde jusqu'à la file d'échec pendant une panne
passagère de la base, là où le filet de 60 s les étalait sur plusieurs minutes.

🔴 **Toute nouvelle file entre dans `BASE_QUEUES`**, sinon elle est invisible de `/ops` et sa DLQ n'est
surveillée par personne. `tests/queue-names.test.ts` dérive la liste des `queue.work(...)` du worker et casse
si on l'oublie ; `QUEUE_POLLING_SECONDS` et `FILES_NOTIFIEES` doivent aussi porter une entrée.

### 🔴 Aucune file de ce dépôt ne déduplique quoi que ce soit

Elles sont créées sans `policy`, donc en `standard`, et pg-boss n'y applique aucun index unique (vérifié dans
sa source ; le paramètre `singletonKey`, qui n'a jamais rien fait, a été retiré). **N'écrivez jamais de code
ni de commentaire qui compte sur « un seul job vivant par clé »** : deux enfilements = deux jobs qui tournent.
La policy étant IMMUABLE après création, on ne peut pas non plus la rattraper sur les files existantes.

### L'unicité d'exécution se pose à l'EXÉCUTION

Modèle de référence : `src/campaign/run-lock.ts`. Trois pièces en font un verrou et pas un drapeau :

1. un **bail**, sinon un worker tué en plein envoi bloque la campagne à vie ;
2. un **jeton de garde**, sinon le porteur d'un bail périmé supprime le verrou de celui qui l'a repris ;
3. un **drapeau de relance**, sinon le travail arrivé pendant le run est perdu.

🔴 **Une réclamation de balayage POSE UN BAIL, elle n'efface pas la marque.** `claimDueSleeping` repousse
`resume_at` de quelques minutes en RESTANT `sleeping` ; effacer l'échéance garantirait de la PERDRE au premier
refus de Meta ou redéploiement, laissant un fil tenu par un parcours mort que rien ne répare. Passer à
`waiting` serait pire encore : le run redeviendrait visible d'`advance`, et un message du contact pendant la
reprise rejouerait le même bloc.

🔴 **Une clé d'idempotence EN COURS est un verrou, et elle en porte deux pièces** (`api_idempotency`,
`src/api/idempotency-store.pg.ts`). Son **bail** : une pose jamais scellée depuis plus de
`DUREE_CLE_EN_COURS_MAX_MS` est abandonnée (son traitement est mort), et `claim` la retire avant d'insérer, pour
le MÊME corps seulement (un autre corps reste un 422 toute la vie de la clé) ; une clé SCELLÉE ne s'abandonne
jamais, seule sa durée de 24 h la libère. Son **jeton de garde** (`jeton`) : `possede`, `complete` et `release`
ne touchent que la ligne de LEUR jeton. `POST /v1/sends` demande `possede` juste avant de créer la campagne, puis
crée la campagne ET scelle la clé dans UNE transaction (`createWithRecipientsSiConfirme`, `complete` recevant le
client de cette transaction) : une campagne d'API n'existe que si sa clé la désigne. Copie tuée ou clé reprise
entre-temps, tout est annulé, et il ne reste aucun brouillon qu'on pourrait lancer depuis la console. C'est le
jeton, pas la durée du bail, qui empêche le double envoi ; le bail décide seulement combien de temps une clé
abandonnée bloque son client. ⚠️ Le code d'avant 0203
scelle et libère SANS jeton : une copie ancienne qui vivrait plus d'un bail à côté d'une copie neuve pourrait
écraser le scellement de celle-ci. Impossible avec une seule copie (`stop_grace_period` de 30 s, très en deçà du
bail) ; un déploiement progressif à plusieurs copies doit garder son délai d'arrêt sous le bail.

### Les e-mails du produit : la réservation est le dédoublonnage, le balayage est le réessai

`src/emails-produit/` (migration 0234). Le **catalogue** des modèles vit dans le code (clé, catégorie `service`,
`transfert` ou `commercial`, variables, textes d'origine FR et EN) ; `emails_produit_textes` ne garde que les textes
modifiés dans `/ops` (rétablir supprime la ligne), `emails_produit_interrupteurs` les modèles coupés.

- **L'émetteur** (`creerEmetteurEmails`, construit dans le socle, utilisé par l'API et le worker) réserve une ligne
  d'`emails_produit_envois` par destinataire, unique sur `(tenant_id, cle, identity_id, occasion)`, puis enfile un
  job `emails-produit` par ligne CRÉÉE. 🔴 Le dédoublonnage est cette contrainte : aucune file ne déduplique. Les
  destinataires `admins` sont les admins actifs DÉJÀ connectés (`last_login_at` posé).
- **Le travail** (`creerTravailEmail`) fait UNE tentative : il relit, AU MOMENT D'ENVOYER, l'interrupteur, la
  désinscription de la personne (qui ne coupe jamais un modèle `service`), sa langue (`identities.langue`), son
  appartenance active à l'espace et le texte de `/ops`. Il PREND l'envoi (`prendre` : bon numéro de tentative, et un
  bail de dix minutes dans `prochain_essai_le`), envoie par l'expéditeur unique (`creerEnvoyeurProduit`, borné à 30 s),
  garde l'identifiant Resend et vide les valeurs. Un 429, un 5xx ou une panne réseau laissent `a_envoyer` avec l'heure
  du prochain essai (5 min, 15 min, 1 h, 3 h) ; un autre 4xx ou le cinquième échec passent `echec`.
- **La langue** (`identities.langue`, `fr` par défaut) s'apprend à la NAISSANCE de l'identité, depuis l'écran où
  l'inscription commence : la console l'envoie à `/auth/google` et `/oauth/consentement/google` (`langue()` de
  `web/lib/http.ts`, lue au clic), et `/signup` la joint à la demande du lien (la langue de la page,
  `inscriptions_attente.langue`, reprise au clic ; la page de confirmation n'en envoie pas). `ensureIdentity` ne l'écrit
  qu'à l'insertion : une identité existante garde la sienne, et seul le choix de la personne la change ensuite (menu du
  compte, `/compte`, par `poserLangue`). Une identité née d'une invitation naît en `fr`. Le clic d'un lien d'inscription
  qui reprend une identité sans mot de passe ni compte ouvert (née d'une invitation, ou dont tous les comptes ont été
  supprimés) lui donne la langue de sa demande ; la même identité qui revient par Google garde la sienne.
- **La reprise** (`emails-produit-reprise`, toutes les cinq minutes) remet en file les lignes `a_envoyer` créées
  depuis plus de cinq minutes dont l'heure est passée : les mises en file perdues, les réessais et les baux échus. Son
  `where` reprend le prédicat de l'index partiel `emails_produit_envois_a_envoyer_idx`.
- **Le webhook de Resend** (`/webhooks/resend`, signature Svix vérifiée sur le corps brut, `RESEND_WEBHOOK_SECRET`)
  date la livraison, l'ouverture, le clic, le rebond ou la plainte sur la ligne de l'identifiant Resend ; une plainte
  désinscrit la personne des commerciaux. Ce sont les chiffres du mois de `/ops`.
- **La désinscription** : un lien signé (`/e/desinscription/:code`, HMAC dérivé d'`AUTH_SECRET` pour ce seul usage),
  dont le GET n'écrit rien et le POST (celui du bouton et de `List-Unsubscribe-Post`) coupe une catégorie pour une
  personne ; « Mon compte » la rétablit (`/tenants/:tenantId/moi/emails`).
- La rétention garde le journal treize mois ; il part en cascade avec l'espace et l'identité.
  🔴 Une occasion se réserve donc PAR PERSONNE et pour treize mois : un e-mail « une fois » dont le déclencheur se
  répète (chaque facture, chaque mise à jour) partirait à un admin arrivé plus tard, puis à tous un an après. Un tel
  déclencheur se borne au moment qu'il annonce (modèle : `signalerConversionDuPro`, la conversion du Crédit WhatsApp).
- **Les alertes** (`src/emails-produit/alertes.ts`) décident qu'un e-mail part, et de son occasion :
  - le crédit bas, par le crochet `surDebit` du magasin du crédit (tous les débits y passent), sur le seul débit qui
    franchit 0,50 € ; occasion : le dernier mouvement positif du crédit, qu'une recharge renouvelle ;
  - le paiement refusé, par le traitement des abonnements de Stripe (`paiementRefuse`) ; occasion : la facture. Le Pro
    d'un espace qui a une option Crédit WhatsApp vivante (en cours ou en retard) reçoit sa variante
    (`paiement_refuse_pro_option`), qui dit l'arrêt de l'option avec l'offre : repassée en Free, la formule la résilie
    d'office, sans `option_wa_arretee`. Une option illisible fait partir l'e-mail d'avant, et le journal le dit. L'anti-doublon
    étant compté par modèle, une version déjà partie pour la facture fait taire l'autre (`occasionReservee`) : une option
    prise ou résiliée entre deux essais de Stripe n'envoie pas les deux. Ce silence se décide par espace, pas par
    personne (un admin arrivé entre deux essais ne reçoit rien), et la première version RÉSERVÉE scelle la facture, même
    coupée dans `/ops` ou ignorée (`occasionReservee` ne regarde pas le statut) : une option illisible au premier essai
    fait partir l'e-mail d'avant, la variante se tait ensuite. Un espace dont l'offre effective n'est pas le Pro
    (`offre_de_l_espace` : une Entreprise ou un Business priment sur un Pro vivant ; un Pro en retard reste un Pro) ne
    reçoit aucun des deux, qui y seraient faux, et l'alerte de Julien dit le Pro superflu à résilier. L'offre se lit SANS
    le cache : le cache ne lève jamais et rend l'Entreprise sur une panne, ce qui tairait l'e-mail ; sans lui, une offre
    illisible laisse partir l'e-mail, et le journal le dit ;
  - les limites de la Free et du Pro, par le balayage `emails-produit-limites` (trente minutes) : les modèles du mois
    (occasion : le mois de Paris) et les contacts (occasion : la génération du franchissement, `emails_produit_seuils`,
    migration 0235, posée par une instruction gardée par `not atteint`) ; seul le seuil le plus haut franchi s'écrit.
    `limitesAlertables` choisit les textes de l'offre : la Free (`limite_*`, « Passez en Pro », qui citent la limite de
    contacts du Pro lue dans `DROITS`), le Pro (ses contacts seuls, `limite_contacts_pro_*`, qui renvoient au Business)
    et le Business (`limite_contacts_business_*`, qui renvoient à l'Entreprise ; ses seuils sont ceux de la famille
    `contacts_pro`) ; l'Entreprise dont /ops a posé une limite (`limite_contacts_entreprise_*`, qui renvoient au Support,
    `_remplacement` à 100 % quand l'option « le plus ancien laisse sa place » est active, mêmes seuils), et pour elle
    seule un Telegram par franchissement (`alerterEquipe`) ; sans limite, rien. Les contacts s'y comptent par
    `PgOffresStore.usage`, donc comme la limite (toutes les fiches actives, `ficheActive`). Au-dessus de 100 %, la Free a un seuil de
    plus, `depassee` (strictement plus de fiches que la limite, `SEUILS_CONTACTS`) : un espace revenu en Free avec
    3 000 contacts franchit les trois d'un coup et ne reçoit que `limite_contacts_depassee`, qui cite le nombre de
    contacts et celui à supprimer. 🔴 Les seuils de la famille qui n'est pas celle de l'offre se relâchent TOUS,
    `depassee` compris : sinon une Free passée en Pro puis revenue au-delà de sa limite ne serait plus prévenue ;
  - l'espace Free plein qui écarte un nouveau client (`creerAlerteEspacePlein`, appelée par la porte,
    `src/webhooks/espace-plein.ts`) ; occasion : le jour, dans le fuseau de l'espace (`plein:<jour>`), donc un e-mail par
    jour au plus quel que soit le nombre d'inconnus écartés ; il ne cite que la limite ;
  - le passage à l'équipe (`prevenirEquipe`, construit par le socle), appelé par les trois chemins d'un robot qui passe
    la main et seulement si la bascule a eu lieu (`passerAUnHumain` et `marquerEscalade` rendent ce verdict) ; pour un
    scénario, seulement avec `escalade` et si l'exécuteur le permet (`prevenir` : la réponse d'un contact ou un
    démarrage unitaire, `politique.publieLesEtiquettes` ; jamais un démarrage de masse, un réveil ni un saut). 🔴 Il
    n'écrit que si le contact a écrit depuis moins de quinze minutes
    (`ATTENTE_RECENTE_MS`) : c'est la garde contre le démarrage d'une campagne et les réveils en masse ; occasion : le
    dernier message du contact, donc deux passages pour le même message n'envoient qu'un e-mail. Au-delà de
    `PLAFOND_TRANSFERTS_JOUR` passages dans le jour de Paris pour l'espace (`transfertsDuJour` compte les OCCASIONS
    réservées, pas les destinataires), plus rien ce jour-là. ⚠️ Le compte précède la réservation sans verrou : deux
    passages simultanés au bord du plafond peuvent le dépasser de peu, ce qui est accepté. Un espace dont l'offre
    n'ouvre pas l'Inbox (`inboxOuverte`, la Free) reçoit `transfert_equipe_free` : répondre depuis Claude ou
    l'application, le bouton vers l'offre ; une offre illisible garde l'e-mail ordinaire. 🔴 Le plafond compte les DEUX
    clés (`CLES_TRANSFERT`), sinon la version Free y échapperait.
- **Le passage à l'équipe dans HubSpot** (`push-handoff`, `src/analysis/push-handoff.ts`). `prevenirEquipe` est la
  composition de l'e-mail ci-dessus (inchangé, avec son filtre du quart d'heure) et d'un enfilement `push-handoff`
  `{ tenantId, waId }` (`composerPassageEquipe`), posé seulement quand `HUBSPOT_SERVICE_URL` est configuré. 🔴 L'enfilement
  passe AVANT les filtres de l'e-mail : la garde de masse est rejouée par le job (ci-dessous), pas tenue par les appelants
  (une automation `avant_date`, `tag_added`, `webhook` ou `hubspot_deal_stage` passe `prevenir`) ; un enfilement en échec est journalisé (`push_handoff_enfilement_impossible`)
  et ne remonte jamais chez l'appelant. La file vit sur le worker `principal`, sondée toutes les 10 s, et n'est
  travaillée qu'avec un connecteur configuré. Le job relit l'état frais (`getEtatPassage`, `src/analysis/enrichment.ts`,
  filtré sur `tenant_id`) : `escaladee_le` nul (escalade déjà close, ou échec remonté sans le drapeau) ou conversation
  absente, il s'arrête ; 🔴 aucun entrant WhatsApp, ou le dernier plus vieux que `escaladee_le` moins `ATTENTE_RECENTE_MS`
  (la règle de l'e-mail), il s'arrête (`push_handoff_sans_attente`) : c'est la garde contre une automation qui passe la
  main sur des centaines de contacts silencieux ; une ligne non reliée à HubSpot ou en pause (`getHubspotGateStatus`, la porte de `push-analysis`),
  il s'arrête sans marque de rattrapage. Sinon il appelle `POST /service/handoff` du connecteur (`pousserHandoff`, signé
  par `callService` avec `HUBSPOT_SERVICE_SECRET`) avec `e164` (la valeur de `contactE164` de l'analyse, `e164DuWaId`), le
  nom du profil, le lien de la conversation (la fonction `lienConversation` du socle, celle de l'e-mail), `finFenetre`
  (dernier entrant WhatsApp + 24 h, jamais nulle en pratique puisque le job exige un entrant) et `occasion` = `conversationId:escaladee_le`
  en ISO, la clé qui empêche le connecteur de créer une seconde tâche sur un rejeu. 2xx finit le job, un 404
  `tenant_not_connected` (espace sans portail) aussi ; 🟡 tout AUTRE 404 (route absente parce que le connecteur n'est
  pas encore déployé, par exemple) est un refus, comme un autre 4xx (400, 401, 409) : journalisé en erreur
  (`push_handoff_refuse`), il finit le job, puisque le rejouer rendrait le même refus. Le confondre avec « sans
  portail » perdrait la demande sans trace. Un objet HubSpot introuvable en cours de route (contact supprimé ou
  fusionné) revient en 503 du connecteur, qui a oublié le contact en cache : 429, 5xx et réseau sont rejoués par
  `withRetry` puis lèvent, et pg-boss rejoue le job.
  L'analyse poussée au connecteur (`EnrichedAnalyzedEvent`, `buildEvent`) porte le même lien (`lienConversation`).
- **La tâche se coche, la relance, STOP** (lot 2b de la reprise humaine, migration 0254, `src/analysis/passages-hubspot.ts`).
  🔴 Un contact désabonné n'ouvre aucune tâche : `push-handoff` lit `estDesabonne` (requise) avant tout, parce qu'après
  un STOP l'agent de Meta passe la main à l'équipe. Une escalade poussée s'inscrit dans `passages_hubspot` (occasion,
  instant de l'escalade). 🔴 La clôture se CONSTATE au lieu de s'écrire : trois écritures effacent une escalade
  (`recordOutgoing` sur le chemin chaud, `basculerRangement`, `setControlOwner(effacerEscalade)` et sa dizaine
  d'appelants), donc la minuterie `hubspot-clotures` (une minute, rôle `principal`) compare chaque passage ouvert à sa
  conversation : escalade vidée ou remplacée par une plus récente ; pour une relance, une réponse d'une personne
  (`origin = 'humain'` ou signée d'un membre), un robot, Traité, Archivé ou une escalade. Elle appelle
  `POST /service/handoff-clos` (`cloreHandoff`) et pose `clos_le` sur un 2xx ou un 404 sans objet ; un refus laisse le
  passage ouvert pour le tour suivant. Puis elle cherche les RELANCES : espace qui a choisi HubSpot avec la tâche
  immédiate, équipe qui tient le fil, aucune escalade ni attente de fin de parcours, ni Traité ni Archivé, dernier
  message du client entre `HUBSPOT_RELANCE_EQUIPE_MINUTES` (10, 0 éteint) et 24 h, aucun passage pour ce message. La
  relance s'inscrit AVANT d'être enfilée (`push-handoff` avec `relance.occasion`), ce qui la rend unique par message ;
  le job la clôt s'il ne la pousse pas (plus due, ligne non reliée, refus). Deux copies qui balaient ensemble ne
  doublent rien.
- **Le choix des fonctions HubSpot** (lot 1bis, migration 0251, `src/http/hubspot-choix.ts`). Le client branche ce
  qui lui plaît : quatre interrupteurs par espace dans `tenant_settings` (`hubspot_analyse`, `hubspot_passage`,
  `hubspot_injoignable` allumés par défaut, `hubspot_reponse` éteint) et la date `hubspot_choix_valide_le`, lus À PART
  du reste des réglages (`lireChoixHubspot`, comme l'interrupteur Salesforce). Une base en retard ou un espace sans
  ligne rend les défauts, soit le comportement d'avant : un déploiement avant `migrate` ne coupe rien. Chaque chemin
  relit son choix au moment d'agir : `push-analysis` (éteint, rien n'est poussé ni marqué à rattraper, et une marque
  d'avant est effacée, sinon le balayage du rattrapage la ré-enfilerait sans fin), `push-handoff` (avant même de
  relire l'état), le contact injoignable (`flagSelonLeChoix` : éteint, un succès sans appel, pour ne pas bloquer la
  clôture de `runRetrySweep`). `PUT /tenants/:tenantId/hubspot/choix` (admin, monté avec un connecteur, SANS garde
  d'offre au montage) écrit les choix et la liste HubSpot en une transaction, refuse en 402 le seul passage d'ÉTEINT
  à ALLUMÉ de ce que l'offre n'ouvre pas (`analyse`, `crm` pour les listes, `inbox` pour la réponse ; un espace
  descendu d'offre garde ce qui l'était et peut tout éteindre), en 409 sans portail relié, et allume la synchro du
  numéro principal à la PREMIÈRE validation (date encore nulle ; une installation ne la posait jamais ; un numéro en
  pause n'est pas touché), AVANT d'écrire la date : un échec n'a donc rien posé, la validation suivante réessaie.
  🔴 « Créer des tâches » est FACULTATIF dans le corps : absent, le mode du portail n'est pas touché. Il vaut pour tout
  le portail et la console ne le connaît que par une lecture qui peut échouer ; elle ne l'envoie qu'à la validation
  (s'il est connu) ou quand c'est sa ligne qu'on bascule, sinon chaque bascule d'une autre ligne le réécrirait depuis
  une valeur devinée. Présent, il part au connecteur (`poserModeTaches`, `POST /service/routing-mode`) : un échec le
  dit (`tachesAppliquees: false`), il ne défait pas le reste. La reprise de 0251 ne date le choix que des espaces dont
  un numéro est synchronisé (l'ancien `hubspot_actif` ne prouvait rien) : les autres verront l'étape de choix à leur
  connexion. `GET /settings` rend le choix ; `lireHubspotPortal` rend
  `routingMode` quand le connecteur le donne.
- **La conversation lue et répondue depuis la carte HubSpot** (lot 2 de la reprise humaine,
  `src/http/hubspot-conversation.ts`, classe `signature-service`, montée avec `HUBSPOT_SERVICE_SECRET`). Trois routes
  que seul le connecteur appelle, signées comme `POST /hubspot/deal-stage` : `POST /hubspot/conversation/fil` (les
  derniers messages par pages de `MESSAGES_PAR_PAGE`, avec le curseur de l'API publique, la fenêtre, qui tient le fil,
  l'escalade, l'affectataire et `peutRepondre` pour la personne), `.../repondre` et `.../rendre`. Chacune vérifie, dans
  l'ordre : l'offre (`inbox`, 402), le réglage « Répondre depuis HubSpot » (`hubspot_reponse`, 403
  `reponse_hubspot_eteinte`), la conversation DANS l'espace (404), puis la personne : l'adresse que HubSpot a signée
  dans la carte désigne un membre ACTIF de l'espace (ni désactivé, ni en attente), sinon personne. Une conversation
  affectée ne se répond et ne se rend que par son affectataire, un admin ou un manager (`peutEcrire`, 403
  `assigned_to_other`). 🔴 HubSpot ne répond JAMAIS à un contact qui a dit STOP (409 `contact_desabonne`, décision de
  Julien du 2026-10-26) : la console laisse un membre accuser réception d'un désabonnement, la carte non, puisque son
  auteur peut être sans compte et que, sur la filière application, rien d'autre n'arrêterait une réponse tardive ; la
  lecture le dit (`contactDesabonne`, `peutRepondre`). 🔴 La réponse passe par `repondreDansLaFenetre` avec
  `depsRepondre`, en origine `humain` : la fenêtre, la prise du fil et la clôture d'escalade de la console ; elle est
  signée du membre (sinon sans auteur). 🔴 Une clé par message : `api_idempotency` sous le préfixe `hubspot:` (pose atomique, bail, jeton de
  garde), car la signature se rejoue cinq minutes et `hubspot.fetch` rejoue sur un 5xx ; même clé et même texte rendent
  la réponse du premier envoi, un autre texte est un 422, un envoi en cours un 409. Un refus du chemin d'envoi, ou un
  refus EXPLICITE de Meta (`MetaApiError`, 422 `meta_rejected`), rend la clé ; une coupure (délai, réseau) la garde en
  cours jusqu'à son bail, car Meta a peut-être pris le message. 🔴 La réponse a un plafond par personne et par espace
  (`HUBSPOT_REPONSES_PAR_MINUTE`, défaut 20, 0 le désactive ; `PlafondPartage` nommé `hubspot.reponses`, compté au
  total des copies, base muette : laisse passer), parce que ces routes signées n'ont pas le plafond par utilisateur de
  la console. La personne y est l'EMPREINTE de son adresse, jamais l'adresse en clair ; il passe après STOP et avant la
  clé, donc un refus (429 `rate_limited`) ne réserve rien. « Rendre la main » passe par
  `rendreLaMainSousConsentement` (un contact STOP ou bloqué n'est jamais confié à l'agent de Meta) et porte lui aussi
  une clé, une par clic, sous le préfixe `hubspot-rendre:` : au-delà de 8 s le connecteur rend 504 et `hubspot.fetch`
  rejoue, et le rejeu rend la réponse du premier geste au lieu de réécrire le fil. Un geste qui n'a rien changé (refus
  de Meta, contact muet, aucun numéro) rend la clé. L'audit de latence les range avec l'Inbox (`groupeDeRoute`).
  🔴 Un contact BLOQUÉ ne reçoit rien non plus depuis HubSpot (409 `contact_bloque`, `estBloque`), réponse comprise ; le
  fil le dit (`contactBloque`) et `peutRepondre` le compte. Un numéro délié ou suspendu, levé AVANT Meta, rend la clé avec
  son code (`refusAvantEnvoi`, `src/http/hubspot-modeles.ts`), comme un refus explicite de Meta.
- **Un modèle envoyé depuis la carte HubSpot, fenêtre fermée** (sous-lot « relancer » de la reprise humaine,
  `src/http/hubspot-conversation.ts` et `src/http/hubspot-modeles.ts`). Deux routes de plus, sous les mêmes gardes
  communes : `POST /hubspot/conversation/modeles` (les modèles du catalogue de `GET /v1/templates`, invariant 35, sans
  carrousel, jugés pour CE contact : un marketing ne peut partir qu'à une fiche `opted_in`, `optInAllows` ; les valeurs
  pré-remplies par `resolveHintParams`, la fiche et les indices lus une fois) et `.../modele` (l'envoi). Un réglage à
  part, `hubspot_modeles` (migration 0255, faux par défaut), qui ne vaut que réponse allumée : la route du choix l'écrit
  à faux quand la réponse s'éteint, et le garde quand le corps ne le nomme pas (403 `modeles_hubspot_eteints`).
  L'envoi, dans cet ordre : gardes communes, réglage, affectation, STOP ou bloqué (409), filière application (409
  `whatsapp_app_no_template`, elle n'envoie pas de modèle), le modèle relu par `templateVarInfo` et `verdictModele`
  (jamais reçu de la carte : catégorie et nombre de variables viennent de Meta ; carrousel 422), le consentement (409
  `no_consent`), une valeur que Meta refuserait (`VALEUR_ACCEPTEE`, plus de 1 024 caractères ; 422 `invalid_value`
  avec sa position), l'en-tête média préparé en `media id` (`prepareHeaderMedia`, invariant 9) et BORNÉ
  (`DELAI_ENTETE_DEFAUT_MS`, 5 s, sous les 8 s du connecteur ; 422 `header_media_slow`, journalisé
  `hubspot_entete_lent`), puis seulement la clé (`hubspot-modele:`), le plafond `HUBSPOT_MODELES_PAR_MINUTE` (défaut 5,
  `hubspot.modeles`, à part des réponses ; APRÈS la clé, pour qu'un rejeu ne compte pas, et un refus rend la clé),
  `possede`, et STOP ou blocage relus une dernière fois (la clé est alors rendue). 🔴 Tout ce qui peut traîner passe
  AVANT la clé : passé son bail de cinq minutes, une clé « en cours » se reprend, et une préparation lente aurait fait
  partir deux modèles. Pour la même raison, la clé d'un geste fait (réponse, modèle, rendre) se scelle en trois essais
  (`sceller`) : non scellée, elle se reprendrait au bout du bail et un nouvel essai referait le geste. Le fil rend le
  `statut` de Meta de chaque message (`conversation_messages.statut`, migration 0225) : la carte dit un modèle non
  délivré au lieu de « Modèle envoyé ».
- **Les conversations qui attendent un humain, pour la page « Messaging Me » de HubSpot** (lot 4 de la reprise humaine,
  `POST /hubspot/conversation/a-traiter`, `src/inbox/a-traiter-hubspot.pg.ts`). Signée comme les autres, sans
  conversation dans le corps : `{tenantId, auteurEmail}`. Les gardes de l'espace (offre `inbox` 402, réglage « Répondre
  depuis HubSpot » 403), puis la ligne : le numéro principal relié à HubSpot (`etatLigneHubspot`), sinon 409
  `ligne_non_reliee` avec sa `raison` (`pause`, `coupee`, `sans_numero`, la filière application comprise). La personne ne
  refuse rien : elle donne `peutRepondre`, l'envoi rejuge tout. Le prédicat est le dossier « À traiter » de la console
  (`A_TRAITER_SQL`, exporté, pas recopié), restreint aux fils `app_human`, ni archivés, sans fin de parcours en attente,
  d'un numéro ni bloqué ni STOP : lus par le numéro comme les routes d'envoi (`matchWaIdPredicat`, indexé par la
  migration 0096), même sans fiche reliée, et le blocage aussi sur la fiche, comme la console. L'ordre : les urgentes, puis l'attente la plus
  ancienne (l'escalade, sinon le premier message du client sans réponse), 200 au plus (`A_TRAITER_MAX`), le total.
  L'affectataire nommé sans son adresse (`affectataire`, la convention de `fil`).
- **Un modèle WhatsApp envoyé par un workflow HubSpot du client** (l'action « Envoyer un modèle WhatsApp », cadrage
  `~/mm-hubspot/docs/2026-10-27-action-workflow-modele-cadrage.md`, `src/http/hubspot-workflow.ts`,
  `src/hubspot-workflow/envoi.ts` et `src/hubspot-workflow/plafonds.ts`, classe `signature-service`, montée avec
  `HUBSPOT_SERVICE_SECRET`). Deux routes que seul le connecteur appelle, signées comme les autres :
  `POST /hubspot/workflow/modeles` (la liste de l'action, avec le nom de l'espace que le connecteur montre dans la liste
  « Espace », `nomEspace`) et `POST /hubspot/workflow/modele` (l'envoi,
  `{tenantId, telephone, modele, langue, valeurs, workflowId}`, l'espace ramené en minuscules). Un modèle est jugé par
  `jugerPourWorkflow`, pour la liste ET pour l'envoi : le verdict de `GET /v1/templates` (`verdictModele(modeleLuDe(t))`,
  variables = max des positions), puis Service seulement, sans carrousel, dix variables au plus. Trois sortes de réponses.
  Les gardes de l'ESPACE, définitives : l'offre `crm` (402), le réglage `hubspot_workflows` (migration 0259, faux par
  défaut, INDÉPENDANT de la réponse ; 403 `workflows_hubspot_eteints`), la ligne reliée (`etatLigneHubspot`, 409
  `ligne_non_reliee` avec sa `raison`), la filière application (409 `whatsapp_app_no_template`). Les refus d'un ENVOI, en
  200 avec une `issue` d'un jeu fermé (`IssueWorkflow`), que le connecteur montre dans l'historique du workflow : un
  numéro vide ou illisible (`sans_numero` ; lu par `e164DepuisSaisie`, donc `447911123456` sans « + » passe), un numéro
  que WhatsApp ne porte pas (`fixe`, `estUnFixe` : ligne fixe et numéros de service partout, le 09 en France, sur les
  métadonnées complètes de libphonenumber ; une plage « fixe ou mobile » passe), une valeur que Meta refuserait ou une
  variable manquante ou en trop (`valeur_invalide` ; retours à la ligne et tabulations ramenés à une espace, champs vides
  de la fin retirés, puis le compte comparé à celui du modèle), un modèle Marketing (`marketing_refuse`) ou absent,
  carrousel, non envoyable (`modele_refuse`). Ces refus-là se jugent AVANT la clé, sur le catalogue (en cache une
  minute) : ils ne comptent rien. Enfin, ce que HubSpot doit RELANCER (décision 6), jamais en 409 : la minute pleine
  (429 `rate_limited`), une clé en vol (429 `en_cours`, `RELANCE_EN_COURS_SEC`), Meta muet (503 `meta_indisponible`,
  `RELANCE_META_SEC`, le catalogue qui lève comme la catégorie illisible au cœur), toujours avec `Retry-After` et
  `retryAfterSec`. Puis le quatrième adaptateur de `lancerEnvoiPublic`, après `/v1/sends`, l'outil MCP et Shopify :
  🔴 AUCUN `consent` dans le destinataire (l'inscription dans un workflow n'est pas un accord ; un numéro inconnu devient
  une fiche sans consentement), et l'option `serviceSeulement` du cœur, qui refuse un modèle que Meta dit autre
  qu'Utility (422 `template_rejected` avec sa `categorie`, la clé rendue, rien de créé). SAUF « Envoi marketing »
  (décision de Julien du 2026-11-02) : le connecteur transmet `accordMarketing: true` quand le client l'a choisi dans
  l'action, et `marketing: true` aux deux listes ; les juges (`jugerPourWorkflow`, `jugerScenarioPourWorkflow`)
  admettent alors le Marketing (jamais une autre catégorie), le destinataire porte `consent: opted_in` et
  `consentSource: hubspot-workflow:<id du workflow>`, et `serviceSeulement` tombe. Le vrai `appliquerConsentement`
  n'écrit pas cet accord sur une fiche `opted_out` : un STOP reste infranchissable (`tests/v1-sends.test.ts`). Comme la
  source porte le workflow, un second workflow attesté au même modèle et au même contact dans les 24 h rend
  `deja_envoye` au lieu de rejouer le rapport. L'accord vaut pour le CONTACT : il est écrit avant les refus qui suivent
  (crédit WhatsApp, limite du mois, contact bloqué) et sert ensuite à toutes les campagnes Marketing de l'espace.
  La catégorie y est lue chez
  Meta par le cache de cinq minutes du moteur (`templateVarInfo`) : un modèle reclassé Marketing peut encore partir
  quelques minutes, comme par `/v1/sends`. 🔴 La clé `hubspot-workflow:<numéro>:<modèle>:<langue>`, SANS le workflow ni
  les valeurs : sa vie (`DUREE_CLE_IDEMPOTENCE_MS`, 24 h au moins, épinglée par un test car le `trop_tard` à 20 h du
  connecteur en dépend) EST la garde « pas deux fois le même modèle au même contact en 24 h » ; le même corps rejoue le
  rapport (même `sendId`), d'autres valeurs rendent `deja_envoye`. Une ligne de Campagnes par envoi, « HubSpot · workflow
  <id> », aucune quand personne ne part (`sansCampagneVide`). Deux plafonds par espace, au total des copies, à part de
  l'API, comptés ENSEMBLE en un seul appel au compteur (toutes les fenêtres ou aucune) : `HUBSPOT_WORKFLOWS_PAR_MINUTE`
  (60) et `HUBSPOT_WORKFLOWS_PAR_JOUR` (2 000, le jour de Paris, comme les quotas de l'offre), 0 désactive, base muette :
  laisse passer. Le cœur les appelle juste après la clé : ils comptent les TENTATIVES (un contact STOP ou bloqué, un
  numéro délié aussi), jamais un rejeu ni un `deja_envoye`. Le jour plein l'emporte sur la minute et rend
  `plafond_jour`. La route du choix écrit le réglage (champ `workflows` facultatif, fonction `crm`) et `GET /settings`
  le rend (`hubspotWorkflows`) ; la console l'affiche dans Tools > Intégrations > HubSpot (« Workflows HubSpot : envoyer
  des modèles et lancer des scénarios », fonction `crm`, indépendante de la réponse) et la fiche `integrer-whatsapp-a-hubspot`
  l'explique. L'action elle-même vit dans le connecteur (`~/mm-hubspot`, `src/workflow/action.ts`). Le câblage est tenu
  par `tests/hubspot-workflow-cablage.test.ts`.
- **L'action « Lancer un scénario Messaging Me »** (cadrage `~/mm-hubspot/docs/2026-10-29-action-workflow-scenario-cadrage.md`,
  décisions validées par Julien le 2026-10-29) : deux routes jumelles, `POST /hubspot/workflow/scenarios` (la liste) et
  `POST /hubspot/workflow/scenario` (le lancement), sur les mêmes gardes, le même réglage et les mêmes plafonds. Un
  scénario se juge par `jugerScenarioPourWorkflow` (liste ET lancement) : un code `scn_`, une ouverture
  `whatsapp_template` (`ouvertureApi` ; ni message de session, ni RCS, dont la catégorie ne serait que déclarée), son
  modèle d'ouverture au catalogue et accepté par `jugerPourWorkflow`, et 🔴 AUCUN autre bloc « Modèle » du graphe
  Marketing ou absent du catalogue : le cœur et l'exécuteur ne jugent que l'ouverture, et un modèle sans bouton ne fait
  pas attendre le parcours (relecture du 2026-10-29). L'offre sans `scenarios` rend une liste vide et
  l'issue `hors_offre`. 🔴 Une conversation qu'un opérateur tient (`getControlOwner === 'app_human'`) rend
  `conseiller_en_main` AVANT la clé ; le démarrage, dans le worker, se fait en `workflow_hubspot` (`reprise:
  'sauf_operateur'`, aucune étiquette publiée, fenêtre gardée), le type que le moteur de campagne lit sur le nom de la
  ligne (`lancementDeCampagne`, `src/hubspot-workflow/ligne.ts` : pas de colonne, que chaque envoi écrirait). Le même
  adaptateur (`envoyerPourWorkflow`, cible scénario) : catégorie `utility` déclarée (le cœur retient la plus stricte, lue
  chez Meta), valeurs en source `literal` (un appel, un destinataire), clé `hubspot-workflow-scenario:<numéro>:<code>`.
- **L'action « Lancer un scénario Messaging Me (transaction) »** (cadrage
  `~/mm-hubspot/docs/2026-10-29-action-workflow-transaction-cadrage.md`, décisions validées par Julien le 2026-10-29) :
  `POST /hubspot/workflow/transaction`, sur les gardes de l'action scénario (`garderLancement`, la même fonction, le
  même ordre) et le même adaptateur, la même clé. Le connecteur a lu HubSpot (le contact unique de la transaction, le
  propriétaire et son lien de réservation) et transmet `champs`, les champs HubSpot choisis par l'espace (voir le point
  suivant). L'ancienne forme `{ prenom, conseiller, lienAgenda }` est refusée (400) depuis le 2026-11-03.
  🔴 Le modèle d'ouverture est rempli DANS la route, par les sources posées sur le modèle (`template_param_hints`,
  `resolveHintParams`), sur la fiche vue avec ces champs (un champ vide est retiré de la vue) : le chemin d'une
  campagne ne lit pas ces sources à l'envoi, il reçoit des valeurs fixes, et un tableau vide y compte comme « fourni ».
  Une valeur manquante rend `valeur_invalide` avant la clé. 🔴 Les champs s'écrivent sur la fiche par l'option
  `champsFiche` du cœur d'envoi : dans `confirmer`, par le `tx` qui crée la campagne et scelle la clé, sur l'unique
  destinataire (`ecrireChampsFiche`), donc jamais sur un rejeu, un tri vide ou un refus ; seuls les workflows HubSpot
  (transaction et scénario) la passent. L'autorisation optionnelle `agenda` (lecture des pages de réservation) est
  admise par `POST /tenants/:id/hubspot/install-link`.
- **Les champs HubSpot choisis** (lot 2 du plan `~/mm-hubspot/docs/2026-11-02-champs-hubspot-et-accord-plan.md`,
  `src/hubspot-workflow/champs.ts`, `src/http/hubspot-champs.ts`). La liste vit chez le connecteur
  (`tenant_portals.champs_hubspot`), par espace : `GET /tenants/:id/hubspot/champs` la relit avec les propriétés
  importables du portail et les deux calculés (`lireChampsHubspot`, `POST /service/champs`), `PUT` la remplace
  (`poserChampsHubspot`, `POST /service/champs/poser`). Les deux routes sont admin, sous l'offre `crm` posée au montage.
  Le contrat, recopié chez le connecteur : un champ `{ objet: 'contact' | 'deal' | 'calcule', propriete }`, la propriété
  à `/^[a-z0-9_]{1,53}$/` (la clé tient dans les 64 caractères d'une clé de l'API), les calculés de
  `CALCULES_HUBSPOT` (`conseiller`, `lien_agenda`, `lien_devis`, `pdf_devis`), 20 au plus, calculés compris, sans doublon. 🔴 mba seul fabrique les clés de fiche, depuis le nom
  interne et jamais depuis le libellé : `hs_contact_<p>`, `hs_deal_<p>`, `hs_calc_<calculé>` (un calculé ne rencontre
  jamais une propriété de transaction du même nom), en `text` sauf les trois liens calculés en `url` et les propriétés
  HubSpot `datetime` et `date`, déclarées `datetime` et `date` (`typeChampHubspot`, le type relu chez le connecteur à
  l'enregistrement, jamais pris dans le corps), libellé HubSpot suivi de « (HubSpot) ». Un champ `hs_*` existant resté en
  `text` dont la propriété est une date passe en date à la déclaration (`updateField`) ; aucun autre changement de type.
  `champsDeFiche` reçoit les champs déclarés avec leur type : une date est posée en ISO (`normaliserDate`), 🔴 une date
  illisible, ambiguë ou sans heure est RETIRÉE et journalisée (`hubspot_champ_date_illisible`, clé et raison, jamais la
  valeur), les autres types partent bruts, sans validation ni mise en forme. C'est ce qui permet au déclencheur
  `avant_date` (qui n'accepte qu'un champ `datetime`) de viser la date d'un rendez-vous pris dans HubSpot. 🔴 Le `PUT` relit les libellés chez le
  connecteur (jamais ceux du corps, `strict`), refuse une propriété absente ou filtrée (400 `propriete_inconnue`), puis
  DÉCLARE les champs (`ensureFieldByKey`, idempotent) AVANT de poser la liste : une liste posée sans déclaration ferait
  envoyer des valeurs que mba ignore. Un champ décoché n'est jamais supprimé (un modèle peut encore le viser). Les
  valeurs voyagent brutes et groupées (`{ contact, deal, calcules }`), chaque propriété choisie présente, `''` quand
  HubSpot la rend vide, coupées à 1 000 caractères par le connecteur ; `champsDeFiche` pose une valeur, RETIRE une
  valeur vide, ne touche pas une propriété non reçue, et 🔴 n'écrit qu'une clé DÉCLARÉE dans l'espace (`champsDeclares`,
  relu à chaque appel) : mba ne relit pas la liste du connecteur à l'envoi. `POST /hubspot/workflow/scenario` reçoit
  `champs: { contact }` (facultatif), `POST /hubspot/deal-stage` la forme groupée (facultative, écrite seulement quand
  une automation correspond, ci-dessous). Pannes du connecteur : réveil (délai de
  `DELAI_CHAMPS_MS`, `ConnecteurEnReveil`) et route absente (404 sans `tenant_not_connected`, `ConnecteurPasAJour`)
  rendent 503 avec leur code, l'écran dit « connexion en cours » ou « mise à jour en cours », jamais « aucun champ ».
- **Le calculé `document`, le PDF propre au contact** (lot B1 du plan `2026-11-12-pdf-par-contact-hubspot.md`) : le
  connecteur y met une adresse `https` SIGNÉE, à courte vie (jusqu'à `ADRESSE_DOCUMENT_MAX`, 4 096 caractères). Les routes
  transaction et étape de transaction la passent à `recopierDocumentRecu` (`src/documents/recopie.ts`) AVANT
  `champsDeFiche`, seulement si `hs_calc_document` est déclaré : téléchargement par `telechargerEnteteProduction`
  (format DOCUMENT : https, hôte public vérifié, aucune redirection, 16 Mo, signature `%PDF-`), dépôt par
  `PgDocumentsContact.deposer` (le même fichier de moins d'un jour rend son code), et la fiche ne reçoit que le CODE
  `doc_…`. 🔴 L'adresse ne s'écrit ni sur la fiche, ni dans la campagne, ni au journal ; un refus ou une panne RETIRE le
  champ (décision 3 du cadrage).
- **Les débuts de nom du calculé `document`** (lot B3) : la liste choisie accepte, sur ce seul calculé, `debuts` (au plus
  5, de 40 caractères, `schemaDebutsDocument`), transmis tels quels au connecteur, qui retient la pièce jointe dont le
  nom commence par l'un d'eux, et relus à la lecture (`champLibelle`). ⚠️ Tant que l'écran Intégrations ne les gère pas,
  un enregistrement depuis la console les efface (la liste entière est remplacée).
- **L'en-tête DOCUMENT qui vient de la fiche** (lot B2, `src/documents/entete.ts`) : un modèle à en-tête Document peut
  dire que son document est celui d'un champ de la fiche (`enteteDepuisChamp` à la création ou à la modification d'un
  modèle, refusé ailleurs qu'un en-tête Document). La règle vit dans `template_param_hints` à la POSITION 0 (`POSITION_ENTETE`),
  qu'aucune résolution de variable ne voit (`resolveHintParams` parcourt 1..n, `parseParamHints` la refuse) ; un
  enregistrement des seules variables la GARDE (`sourcesAEnregistrer`), un modèle qui perd son en-tête Document la perd.
  🔴 SEUL UN SCÉNARIO l'envoie (`enteteDeLaFiche`, `src/workflow/envois-bloc.ts`, les deux branches du bloc modèle) : le
  code lu sur la fiche, le document de CET espace et de CE numéro (`PgDocumentsContact.lire`), déposé chez Meta et envoyé
  par identifiant avec son nom (`headerFilename`) ; fiche sans document ou document effacé : le bloc refuse en le nommant.
  Partout ailleurs le modèle partirait avec son fichier d'exemple (un devis témoin), donc : la campagne directe est
  refusée entière (`getTemplateHeaderMedia` du worker) ; l'envoi à la main (Inbox et carte HubSpot) est refusé AVANT tout
  appel à Meta (`EnteteDeLaFicheRefusee` levée par `creerEnvoiModeleInbox`, rendue en 422 `header_from_contact` par
  `envoyerModeleDansLeFil`) : 🔴 ce chemin reçoit l'adresse d'en-tête dans le CORPS de la requête, un média non préparé y
  retomberait sur le lien du fichier d'exemple (rouge de la relecture du lot B2) ; la carte ne propose pas le modèle, et l'action transaction rend `valeur_invalide`
  quand la fiche n'aura pas de document.
- **Un parcours qui écrit un champ HubSpot du CONTACT le remonte** (cadrage
  `~/mm-hubspot/docs/2026-11-06-remontee-champs-cadrage.md`) : les écritures de fiche de l'exécuteur (`setField`,
  `clearField`) sont enveloppées dans le câblage par `avecRemonteeHubspot` (`src/hubspot-workflow/remontee.ts`,
  `src/workflow/wiring.ts`), l'exécuteur ne sait rien de HubSpot. Une clé `hs_contact_<p>` part au connecteur
  (`ecrireChampContactHubspot`, `POST /service/champs/ecrire`, un essai sous `DELAI_ECRITURE_CHAMP_MS`), qui trouve le
  contact par `searchByPhone`, sans création. 🔴 Le miroir ne s'écrit qu'après `ecrit` ; un refus ou une panne laisse la
  fiche telle quelle et va au journal des échecs de scénario (`workflow_advance_failures`), le parcours continue. Fiche
  SEULE, comme avant : champ retiré de la liste (`non_choisi`), espace sans portail (404 `tenant_not_connected`), route
  absente (le 404 de Fastify, `error: 'Not Found'`), contact absent de HubSpot ou sans numéro. `portal_disconnected` et
  tout autre 404 sont des échecs visibles. 🔴 Une valeur VIDE écrite par `setField` (un Appel API ou une Fonction JS en
  échec vide son champ) ne remonte jamais ; seul `clearField` vide la propriété. `hs_deal_*` et `hs_calc_*` restent
  locaux, comme la saisie dans la console, l'API publique et le MCP.
- **Le lien et le PDF du devis** (cadrage `~/mm-hubspot/docs/2026-11-02-lien-du-devis-cadrage.md`, décisions 1 à 5) :
  deux calculés de plus, `lien_devis` (`hs_quote_link`, la page publique du devis) et `pdf_devis`
  (`hs_pdf_download_link`), clés `hs_calc_lien_devis` et `hs_calc_pdf_devis`, type `url`. C'est le CONNECTEUR qui
  choisit le devis (le plus récent de la transaction qui a un lien public, ni `DRAFT`, ni `PENDING_APPROVAL`, ni
  `VOID`, ni `REJECTED`, ni expiré) et ne les lit que là où il y a une transaction (l'action transaction, le changement
  d'étape) ; mba reçoit `''` ou une URL `https` bornée (`lienCalcule`, le même schéma que le lien de réservation), et
  `''` RETIRE le champ : un modèle d'ouverture dont une source le vise rend `valeur_invalide`. La lecture demande la
  portée FACULTATIVE `crm.objects.quotes.read` ; sans elle, `/service/champs` rend les deux avec `disponible: false`,
  la console les grise (`accesAAutoriser`, `web/lib/hubspot-champs.ts`) et propose « Autoriser l'accès aux devis et à
  l'agenda », qui demande `POST /tenants/:id/hubspot/install-link` avec le grant `devis` (`ALLOWED_GRANTS`) : le
  connecteur redemande TOUTES les portées facultatives à chaque grant. 🔴 Le lien est public (quiconque l'a voit le
  devis) : aucun journal ne le porte.
- **Les conversations WhatsApp dans l'Inbox HubSpot** (lot 1 du plan `~/mm-hubspot/docs/2026-11-06-inbox-hubspot-lot1-plan.md`,
  migrations 0283 et 0284, `src/hubspot/inbox.ts`, `src/http/hubspot-inbox.ts`). L'admin choisit, dans Tools > Intégrations > HubSpot,
  la boîte de réception où la ligne WhatsApp de l'espace (son PREMIER numéro, la règle de `getEtatPassage`) est branchée ;
  le connecteur crée le compte de canal du canal personnalisé « WhatsApp (Messaging Me) » (`PUT /tenants/:id/hubspot/inbox`,
  qui n'écrit `hubspot_inbox_boite` qu'APRÈS la réponse du connecteur ; brancher exige la fonction `inbox`, débrancher
  jamais). Il faut au portail les trois portées `conversations.*`, que seul Sales Hub ou Service Hub Pro accorde. La
  minuterie `hubspot-inbox` (15 s, rôle `principal`) relit `conversation_messages` des espaces branchés après leur curseur
  (`hubspot_inbox_curseur_le`, `hubspot_inbox_curseur_id`, l'ordre du balayage, lu et écrit en TEXTE à la microseconde : un `Date`
  le tronquerait et ferait republier le dernier message à chaque tour ; il ne recule jamais) jusqu'à `now() - 30 s`, et pousse au plus
  50 messages par espace et par tour (`POST /service/inbox/messages`) ; le curseur n'avance qu'après un lot accepté, et
  HubSpot déduplique un lot rejoué par l'identifiant du message. 🔴 Aucun chemin d'envoi n'est touché : c'est une
  RELECTURE. Sans rattrapage : une ligne non reliée ou en pause, un portail sans portées, ou rien d'arrivé, et le curseur
  avance à la borne. Un contact connu par son seul BSUID n'est pas publié (le canal identifie par numéro). Le connecteur
  qui n'a plus de compte de canal (portail délié) fait débrancher l'espace ici aussi.
  🔴 **Lot 1 bis (2026-11-09) : SEULES les conversations qui attendent un humain entrent dans l'Inbox**, selon le prédicat
  de la page « Messaging Me » de l'app (`ATTEND_UN_HUMAIN_SQL`, `src/inbox/a-traiter-hubspot.pg.ts`, partagé, jamais
  recopié) et actives depuis le branchement (`hubspot_inbox_branche_le`). À chaque tour, par espace : les SORTIES
  (l'équipe ne tient plus le fil, « Traité », archivée, ou le contact a dit STOP ou a été bloqué, `CONTACT_JOIGNABLE_SQL` :
  `inbox_hubspot_entrees.sortie_le` ; la suite lit une conversation jusqu'à l'instant de sa sortie), puis les ENTRÉES (10 au plus :
  le contexte des 24 dernières heures, 20 messages au plus, est publié AVANT que l'entrée s'inscrive, pour qu'une panne
  rejoue l'entrée entière), puis la SUITE des conversations entrées par le curseur. Une conversation que l'agent IA règle
  seule n'y apparaît jamais ; une réponse du conseiller ne la fait pas sortir (elle n'est plus « à traiter » mais l'équipe
  tient le fil). Débrancher ferme toutes les entrées.
  🔴 **Lot 3 (2026-11-10) : le conseiller qui a la main est posé sur le fil HubSpot**, dans un seul sens (mba fait foi ;
  une réaffectation faite dans HubSpot ne remonte pas). Entre les entrées et la suite, chaque tour pousse au connecteur
  (`POST /service/inbox/affecter`, 10 au plus par espace, un essai sous 20 s) les entrées ouvertes dont l'affecté (son
  adresse en minuscules, `conversations.assigned_to`) diffère de `inbox_hubspot_entrees.affectation_poussee` (migration
  0287 ; `''` pour « personne », NULL tant que rien n'a été posé). Personne n'a la main dans mba (à l'entrée, ou après une
  désaffectation) : le connecteur pose le PROPRIÉTAIRE de la fiche HubSpot du contact, retrouvée par son numéro (décision
  de Julien du 2026-11-10) ; sans propriétaire, il retire l'affectation si quelqu'un avait été posé, sinon il laisse le
  fil aux règles de HubSpot. `fait`, `inconnu` (adresse sans utilisateur dans le portail) et `refuse` retiennent la
  valeur poussée ; `fil_inconnu` est rejoué, derrière les entrées jamais tentées (`affectation_tentee_le`). 🔴 Cette étape ne lève
  jamais : une portée absente (`conversations.write`, facultative), un refus ou une panne laissent partir les messages.
  La console propose la réautorisation tant que le portail ne l'a pas accordée (`affectation: false` dans
  `GET /tenants/:id/hubspot/inbox`) ; le journal le dit une fois par processus (`hubspot_inbox_affectation_sans_portee`).
  🔴 **Lot 4 (2026-11-11) : fermer le fil dans l'Inbox HubSpot rend la main au répondeur** (décision de Julien : un
  conseiller qui répond dans HubSpot n'ouvre jamais la console ; la règle « mba fait foi » cède sur ce seul point). Après
  les affectations, chaque tour relit au connecteur (`POST /service/inbox/etats`, 10 au plus par espace, chacune au plus
  une fois par minute, `inbox_hubspot_entrees.etat_lu_le`, migration 0290) l'état du fil des entrées que l'équipe tient
  (`app_human`, ni « Traité » ni archivée). Un fil fermé APRÈS l'entrée et après le dernier message du CLIENT (les
  sortants ne comptent pas : le conseiller répond puis ferme), relu juste avant le geste (`toujoursAFermer`), reçoit les
  deux gestes de la console : « Rendre la main » sous la garde du consentement (`rendreLaMainSousConsentement`), puis
  « Traité », signés `automatique : fil fermé dans l’Inbox HubSpot`. L'entrée sort au tour suivant. Rouvrir le fil dans
  HubSpot ne fait rien. 🔴 Cette étape ne lève jamais non plus.

- **Le changement d'étape d'un deal HubSpot** (`POST /hubspot/deal-stage`, `src/http/hubspot-events.ts`, lot 3a du plan
  `~/mm-hubspot/docs/2026-11-02-champs-hubspot-et-accord-plan.md`, décisions 5 et 7). Dans l'ordre, après la signature
  et le `safeParse` : 🔴 la ligne « Automations HubSpot » (`tenant_settings.hubspot_automations`, migration 0270, lue
  `=== true` donc migration `avant` obligatoire ; offre `crm` pour l'allumer ; `automations` facultatif dans le corps du
  choix, absent = gardé) ; éteinte, 200 `triggered: false` avant toute fiche, tout champ, tout événement (un événement
  déjà en file part quand même). Puis le numéro normalisé comme avant (`normalizePhone` en `FR`, puis `waIdOf`). Puis
  🔴 « une automation correspond-elle ? » par `automationsCandidates` (`src/automation/runner.ts`), la définition du
  runner : allumée, déclencheur qui correspond, permise par l'offre (le gel). Aucune : le comportement d'avant (contact
  connu publié, inconnu rien), sans fiche ni champ, sinon chaque changement d'étape du portail créerait une fiche et
  entamerait la limite de contacts. Une : contact bloqué, rien ; sinon la fiche par `resoudreFiche` (mode `phone`, donc
  `creerFicheApi` : limite de contacts de l'offre, `plan_limit_reached` en 200 `triggered: false`, et liste de refus ;
  aucun événement d'automation émis), les champs reçus écrits HORS transaction (`PgContactStore.ecrireChampsFiche`,
  filtré par espace et `deleted_at is null`), puis l'enfilement. La fiche existe donc avant que le worker lance le
  scénario (`lancements` la relit par `findIdByWaId`). Dans Automations, le déclencheur est grisé quand la ligne est
  éteinte (`declencheurDealGrise`, `web/lib/hubspot-choix.ts`) ; une API qui ne rend pas `hubspotAutomations` le
  laisse montré, et la carte HubSpot n'envoie la clé qu'à une API qui la connaît (corps strict).
- **L'attestation de l'accord marketing d'une automation** (lot 3b du même plan, décisions 6 et B : la case du
  formulaire, pour tous les déclencheurs). Trois colonnes sur `automations` (migration 0271, `avant`) :
  `accord_marketing_par` (le compte, sans clé étrangère : la trace survit au compte), `accord_marketing_email` (son
  adresse, résolue dans l'écriture même par un sous-select scopé `tenant_id`, comme `reglages_historique`) et
  `accord_marketing_le` (NULL = non attestée, c'est elle que lit `toRow`), plus `automations_accord_marketing_chk` (pas
  de « qui » sans « quand »). 🔴 Le tampon n'est JAMAIS lu du corps : `POST`/`PATCH /automations` ne prennent qu'un
  booléen `accordMarketing` (tout autre type : 400), la route pose `{ par: req.auth.userId }` (`tamponAccord`), et
  l'UPDATE garde le tampon d'origine d'une automation déjà attestée (chaque terme lit la ligne d'avant) ; `false` efface,
  absent ne touche rien (une console d'avant restée ouverte n'efface rien) ; la case seule est un PATCH valide. La liste
  rend le tampon (`AutomationRow.accordMarketing`, REQUIS : une fabrique sans formulaire, widget compris, dit `null`),
  l'adresse à un admin seulement (un agent la reçoit à `null`, qui et quand restent) ;
  `listEnabled` le lit (`COLS`), sinon l'accord serait nul partout sans qu'aucun type ne bouge. Au déclenchement,
  `runAutomations` écrit l'accord APRÈS l'anti-rebond, la condition et le plafond, AVANT `markFired` (un échec lève dans
  le `catch` et ne consomme pas l'anti-rebond) : `ecrireAccord`, dépendance REQUISE (les fixtures disent
  `aucunAccordEcrit`, `tests/consentement.ts`), câblée dans le worker par `ecrivainDAccord(contactStore,
  depsConsentementDe(...))` : la fiche du numéro, puis `appliquerConsentement` (autorité `api` : un STOP rend `refuse`,
  le scénario part quand même et l'exécuteur écarte la personne ; `inchange` garde la source d'origine), source
  `automation:<id>`, journal `contact.optin` d'origine `automation` (le paramètre `origine` d'`appliquerConsentement`,
  `api` par défaut). 🔴 Jamais par `setOptInByWaId` ni par l'autorité `scenario`, qui lèvent un STOP. L'écriture
  n'émet aucun événement d'automation.
- **Le visuel d'en-tête d'un modèle envoyé depuis l'Inbox part en `media id`** (`creerEnvoiModeleInbox`,
  `mediaDuModele`) : l'adresse que l'écran passe est celle du CDN de Meta, que l'invariant 9 dit refusée en 131053 ;
  le visuel du modèle se re-téléverse comme pour le bloc de scénario. Sans visuel au modèle, ou si la préparation
  échoue, l'adresse de l'écran part comme avant. L'envoi est celui de l'Inbox (`envoyerModeleDansLeFil`, dépendances partagées
  `envoiModeleOperateur` de `src/index.ts`) : il prend le fil, signé du membre, en origine `humain`, donc clôt
  l'escalade ; chaque refus porte un code, que le connecteur transmet tel quel.
- **L'accompagnement** (`src/emails-produit/accompagnement.ts`, balayage `emails-produit-accompagnement`, trente
  minutes, des modèles `commercial`) : la bienvenue (moins de 48 h après la création), puis trois relances à occasion
  fixe, donc une fois chacune : le numéro absent après 24 h, le répondeur effectif `equipe` (`modeEffectif` sous
  l'offre, `sousLOffre`, comme la console) 24 h après le PREMIER numéro encore relié, aucun message (fils de test exclus) après sept jours. 🔴 Chaque relance ne part que dans
  les `VALIDITE_JOURS` qui suivent son déclencheur, et seuls les espaces créés depuis moins de `FENETRE_JOURS` sont lus
  (`espacesRecents`) : un espace déjà au-delà ne reçoit rien le jour où le code arrive. Un espace verrouillé (sa
  suppression a commencé) n'est lu ni ici ni par le récapitulatif (`espacesOuverts`).
- **Le récapitulatif de la semaine** (même balayage) : le lundi à partir de 9 h de Paris et le mardi
  (`semaineARecapituler`, `null` les autres jours), la semaine du lundi au dimanche qui précède, pour les seuls espaces
  dont l'offre est `base` ; occasion `semaine:<lundi>`, lue AVANT de compter (`occasionReservee`), donc le mardi
  rattrape un lundi manqué sans doubler ni recompter. `recapDeLaSemaine` compte sur la borne des
  statistiques (`BOUNDS_CTE`, `STATS_TZ`) les messages WhatsApp du fil (un envoi de campagne y est écrit une fois) et
  les demandes de l'écran Performance (`TYPES_OUVERTURE`), fils de test exclus. Une semaine sans message n'écrit rien.

### Les conversions de nos publicités : aucune sans accord, une par fait

`src/pub/` (migration 0265, spec `docs/superpowers/specs/2026-10-30-pixel-meta-design.md`). Ce sont les conversions de NOS
publicités Meta (l'acquisition de Messaging Me), envoyées par la Conversions API au pixel de Messaging Me, pas celles
d'un client. Le pixel lui-même vit sur la vitrine (`site/site.js`), derrière une bannière, et n'envoie que `PageView`.

- **Trois faits**, chacun une fois : `CompleteRegistration` (une identité NEUVE, par l'une des trois routes de
  création : `/auth/signup`, `/auth/google`, `/oauth/consentement/google`), `NumeroConnecte` (le premier numéro
  vérifié d'un espace, par l'une des trois filières : Cloud et application autour de l'offre de bienvenue, 360dialog
  autour de `lierNumero`, par `puisSignaler` dans le câblage) et `Subscribe` (la première facture d'offre payée non
  nulle, dans le traitement des abonnements Stripe). La personne d'un fait d'espace est l'admin actif le plus ancien.
- **L'émetteur** (`creerEmetteurConversions`, construit dans le socle) réserve une ligne de `conversions_meta`, unique
  sur `cle` (`inscription:<identité>`, `numero:<espace>`, `pro:<espace>`), qui est aussi l'`event_id` envoyé à Meta,
  puis enfile un job `conversions-meta`. 🔴 Il ne lève jamais : une panne de sa table ou de sa file ne fait échouer ni
  une inscription, ni une connexion de numéro, ni un webhook Stripe. 🔴 Il réserve TOUJOURS, fonction allumée ou non : le
  journal note chaque fait à son heure, sinon un fait accompli pendant l'extinction resterait libre et partirait comme
  neuf une fois l'accord donné. La migration 0265 a réservé en `ignore` (raison `anterieur`) les numéros et les offres
  déjà là : pas de rattrapage pour les espaces d'avant.
- **L'accord** vit sur l'identité (`identities.pub_consenti_le`, avec `pub_fbc` et `pub_fbp`, les identifiants de clic et
  de navigateur que la vitrine a passés à la console, et `pub_navigateur`, le navigateur de la requête qui a donné
  l'accord, que Meta exige pour un événement de site web). Il s'enregistre quand la case de la création de compte est cochée
  (champ `pub` du corps, validé par `lireChampPub`), ou par l'interrupteur de « Mon compte »
  (`/tenants/:tenantId/moi/partage-meta`), qui accorde comme il retire ; retirer efface l'accord et ses identifiants,
  et abandonne dans la même transaction ce qui attendait.
- **Le travail** (`creerTravailConversion`) relit AU MOMENT D'ENVOYER : la fonction allumée, l'accord (🔴 `cree_le`,
  l'heure du fait, doit suivre `pub_consenti_le` : un fait antérieur à l'accord ne part jamais), l'âge du fait (Meta
  refuse plus de sept jours). L'empreinte SHA-256 de l'adresse ne part que pour une adresse PROUVÉE
  (`identities.adresse_prouvee_le`) : posée par la première entrée Google, ou à la naissance de l'identité par le lien
  d'inscription (§ 7, l'inscription par e-mail). 🔴 Un accord donné avant la première preuve Google n'est pas forcément
  celui du titulaire : cette preuve l'efface, et l'entrée Google qui coche la case le réenregistre aussitôt.
  L'inscription par lien n'en a pas besoin : son accord se donne au clic. L'IP et le navigateur ne partent que pour l'inscription, et s'effacent de la ligne dès l'envoi fini. Le
  jeton part dans le corps, jamais dans l'adresse. Un 429, un 5xx ou une panne réseau réessaient (5 min, puis 30 min) ;
  un autre 4xx ou le troisième échec passent `echec`. Même prise à bail et même reprise (`conversions-meta-reprise`)
  que les e-mails du produit. Seul le worker envoie, donc seul lui lit `META_PIXEL_ID` et `META_CAPI_TOKEN` : sans la
  paire, une conversion est notée `ignore` (`eteint`).

### Les webhooks sortants : une tentative par job, comptée dans la ligne

Deux files, branchées sur le bus des signaux (`creerEmetteur`, une destination de plus, qui n'enfile que les signaux
qu'une adresse ACTIVE a cochés). `evenements-distribution` fige chaque événement (`text`, jamais `jsonb`, qui
réordonnerait les clés sous la signature) et écrit une ligne d'`envois_evenements` par adresse, unique sur
`(adresse_id, evenement_id)` : un message que Meta redélivre ou une distribution rejouée n'envoie pas deux fois.
`evenements-envoi` fait UNE tentative par job ; le job porte le numéro de la tentative, et la ligne qui n'en est plus
là le rend périmé (doublon, rejeu, envoi livré). En échec, l'essai suivant s'ENFILE avant de s'écrire (`startAfter`) :
un arrêt entre les deux laisse un job de trop, jamais un envoi « en cours » que plus rien ne relance. Le calendrier
(30 s, 2 min, 10 min, 30 min, puis toutes les heures, pendant 24 h) et les gardes réseau vivent dans
`src/evenements/envoi.ts`, qui câble lui-même `fetchPublic` et `resolutionPublique`. L'adresse n'est jamais suspendue ;
un `410` n'arrête que cet envoi. Au-delà de la limite de l'offre, les adresses les plus récentes sont gelées au point
d'envoi, dans le même ordre (`cree_le, id`) côté distribution et côté envoi. Signature : Standard Webhooks
(`src/evenements/signature.ts`, tenue par le vecteur publié). Purges : le journal par l'offre (balayage de rétention
générale) et les envois d'un contact par `PgContactStore.purgeMany`. Le mode « Application » du répondeur écrit ses
lignes `conversation.needs_reply` hors du bus (sans abonnement, vers l'adresse désignée seule) et les enfile en priorité 2,
devant les autres envois (§ 4.4). Une action de l'agent IA (`agent.action`, décochée par défaut) passe aussi par
`distribuerEvenementEspace`, avec son contact (`contactId` de la ligne d'envoi, pour la purge). Un événement d'ESPACE, sans contact, passe par `distribuerEvenementEspace` : les mêmes
adresses servies (`adressesServies`, le même gel par l'offre), une ligne par adresse qui a coché son type. C'est le
chemin de `template.status_changed` (lot 13, domaine 3, livraison C) : le champ `message_template_status_update` de
Meta, au niveau du COMPTE, devient une source `template_status` du découpage (`parse.ts`, clé
`tpl:<modèle>:<statut>:<instant de Meta>`), puis l'étape `processStatutsModeles` retrouve l'espace par son compte
(`waba.id`) dans la file `webhook` (`nAQueDesAccuses` n'envoie jamais un statut de modèle vers la file des accusés).
Un payload qui ne porte que des statuts de modèles lève sur une panne et se rejoue ; mêlé à des messages, l'étape est
isolée par `tenter`. L'identifiant d'événement dérive de la clé : une redélivrance ne part pas deux fois. L'application
Meta doit être abonnée au champ (geste du tableau de bord), et elle l'est, en v26.0 quand les autres champs sont en
v25.0 : la lecture (`statutRecuSchema`, `src/webhooks/statuts-modeles.ts`) n'exige que `event`, l'identifiant, le nom
et la langue du modèle, et ignore tout champ en plus.

### Plusieurs copies de l'API : ce qui ne doit arriver qu'une fois se garde en base

L'API peut tourner en plusieurs copies derrière un répartiteur (le worker reste un exemplaire par rôle). Une garde
tenue dans la mémoire d'une copie ne voit pas les autres : ce qui ne doit arriver qu'UNE fois pour tout le service
passe par les **verrous courts** (`src/db/verrous-courts.ts`, table `verrous_courts`, migration 0185), sur le
modèle de `run-lock.ts` : une prise prend toutes ses clés ou aucune, en une transaction et dans l'ordre des clés ;
une clé échue se reprend (l'échéance est le bail, lue à l'heure de la base) ; on ne relâche que ce qui porte
encore son jeton. Deux usages : l'anti-rejeu des envois de l'agent de Meta (`mba-envoi:…`) et la publication du
relais (`mba-publication:…`), plus, depuis le lot B, la minute entre deux demandes de code d'un numéro
(`es-code:…`) et le repos entre deux alertes de `/ops` (`ops.alerte`). Une prise se PROLONGE avec son jeton
(`prolonger`, `false` dès qu'une clé ne le porte plus) : la publication repousse son bail avant chaque geste et
s'arrête si elle l'a perdu. Toute instruction qui touche plusieurs clés les verrouille dans l'ordre de la clé
(`order by cle for update`), comme la prise : dans l'ordre physique, un relâchement ou une purge pouvait tenir la
clé qu'une prise attendait pendant qu'il attendait la sienne, et Postgres en tuait un (40P01). Les clés échues sont
effacées par la rétention générale du worker. Le double des tests (`tests/verrous.ts`) tient les mêmes règles ; la
course entre deux copies et l'ordre des verrous se prouvent contre Postgres
(`tests/integration/verrous-courts.integration.test.ts`).

🔴 **CE QUI DOIT ÊTRE TENU AU TOTAL SE COMPTE EN BASE** (lot B, 2026-09-28) : les plafonds de débit partagés
comptent dans `compteurs_debit` (migration 0186, `src/db/debit.ts`), une ligne par clé et par fenêtre FIXE alignée
sur l'heure de la base, toutes les fenêtres d'un appel ou aucune, un appel compté seulement s'il tient sous le
plafond (`insert ... on conflict do update ... where n + pas <= plafond returning n`). Ce qui y compte et ce qui
reste par copie : § 7, les plafonds. Chaque copie pose devant la base la mémoire de SES fenêtres pleines
(`memoireDesPleines`, posée par `buildServer`) : une fenêtre vue pleine le reste jusqu'à sa fin, donc un refus ne
coûte plus d'écriture (sans elle, une boucle d'intégrateur qui réessaie contre un plafond atteint ferait une
écriture par essai sur le pool de la copie). Les fenêtres échues sont effacées toutes les cinq minutes
(`compteurs-debit`, ci-dessous). La course se prouve contre Postgres
(`tests/integration/compteurs-debit.integration.test.ts`), deux copies du vrai `buildServer` sur un même compteur
par `tests/plafonds-partages.test.ts`.

Ce qui reste par copie, et pourquoi c'est juste :
- **le jeton Meta en cache** (5 min, `MetaCredentialsResolver`) : une copie peut garder l'ancien jeton après une
  reconnexion. Sur une erreur d'auth, elle vide SON cache et ne marque invalide que le chiffré qui a échoué
  (`markTokenInvalid(waba, chiffré)`), jamais le jeton neuf ; une reconnexion (un chiffré neuf) repart `active` ;
- **la garde du numéro délié** (5 s) : seule la copie qui sert « Délier » vide son cache, les autres gardent
  leur réponse jusqu'à 5 s (§ 12, invariant 38) ;
- **les envois qui continuent après la réponse** : chaque copie attend les siens à l'arrêt (`arreterApi`), comme
  le signal d'un clic sur un lien suivi, qui part après le 302 ;
- **les plafonds qui restent en mémoire** et les places d'opérations lourdes : § 7, les plafonds.

### Les balayeurs du worker

Tous en `unref()`, chacun avec sa variable de cadence (les valeurs sont dans `src/config.ts`).

Ils se répartissent entre DEUX RÔLES de worker, choisis par `WORKER_ROLE` (table d'appartenance dans
`src/worker/roles.ts`, tenue par `tests/worker-roles.test.ts`, qui la dérive de `worker.ts` dans les deux sens) :
`principal` porte le chemin que la production emprunte (webhooks, campagnes, scénarios, tours d'agent, purges,
reprises), `analyse` porte l'analyse des conversations et ce qu'elle alimente, et `all`, le défaut, porte tout.
Les minuteries d'infrastructure du processus (`heartbeat`, `pool-attentes`) tournent dans les deux. 🔴
`agregats-analyse` reste sur `principal` avec `retention-conversations` : ils se parlent par un drapeau en
mémoire (`agregatsAJour`), et les séparer arrêterait la purge RGPD en silence. Le filtre des files vit dans
`PgBossQueue.neTravailleQue` et non aux enregistrements, parce que des tests dérivent les files consommées du
texte de `worker.ts`. ⚠️ Un rôle peut ENFILER vers une file qu'il ne consomme pas (l'analyse déclenche signaux et
automations, servis par le principal) : ça tient parce que `enqueue` crée sa file lui-même.

| Balayeur | Ce qu'il fait |
|---|---|
| reclaim | ramène à `pending` un destinataire `sending` trop vieux |
| `campaign/schedule-sweep` | enfile les campagnes programmées dues, PUIS marque `running` |
| campagne au fil de l'eau | relance celles qui ont un destinataire en attente |
| `campaign/reprise-sweep` | reprend les pauses à échéance (`debit`, `hors_horaires`) |
| `campaign/retry-sweep` | auto-relance des échecs d'une campagne en cours ou terminée : la bascule d'étage, le 131026 tout de suite, le 131049 le matin de l'espace (`matinDansLeFuseau`), de 24 à 72 heures après l'échec |
| `workflow/wake-sweep` | réveille les parcours endormis et réclame les blocs Question à échéance |
| `inbox/control-sweep` | rend la main au scénario après le délai de reprise |
| `mba/handoff` (`reconcilierHandoffSurHoraires`) | applique le mode `business_hours` du passage de main Meta et réconcilie l'état chez Meta avec la base, pour les seuls espaces en `business_hours`, un échec restant local à l'espace |
| `analysis/sweep` | réclame les conversations closes à analyser |
| `automation/date-sweep` | déclencheur « X avant ou après la date d'un champ » |
| `engagement/balayage` | le risque de désengagement, une fois par nuit (3 h à 6 h, heure de Paris) et par espace : relit les faits par lots, écrit le niveau, émet les signaux sur un CHANGEMENT de niveau et l'événement d'automation `risque_eleve` sur un PASSAGE en élevé. Aussi à la demande, pour un espace : `POST /ops/risque/:tenantId` |
| `account/status-sweep` | statut et qualité des numéros Meta, et le blocage pour moyen de paiement (`waba_paiement_bloque`, 0231) |
| rattrapage HubSpot | relance les marques restées sur un numéro reconnecté |
| purge des payloads webhook | rétention du dernier payload d'un webhook entrant |
| purge des événements Meta | `WEBHOOK_EVENTS_RETENTION_DAYS` |
| `ops/dlq-sweep` | alerte Telegram sur les DLQ non vides |
| `webhooks-muets` | toutes les 5 min et au démarrage, alerte Telegram quand au moins 5 jobs de la file `webhook` arrivent en 60 min sans aucun événement dans `webhook_events` ; un job fait seulement de notifications du compte (`CHAMPS_DU_COMPTE`, une connexion de numéro en envoie une dizaine) ne compte pas, un champ inconnu ou un payload sans `change` si. L'alerte n'est donnée qu'une fois par silence, mémoire perdue à chaque redémarrage |
| `retention-conversations` | toutes les heures (`principal`), après les agrégats : lots de 500 (`PURGE_CONVERSATIONS_PAR_LOT`) enchaînés tant qu'ils sont pleins, dans un budget de 2 min par passe (`purgerJusquAEpuisement`), sans plafond journalier |
| `veille-charge` | chaque minute (`principal`), quatre alertes Telegram, au plus une par clé toutes les 30 min (§ Surveillance) |
| `consommation-vercel` | toutes les heures (`principal`), seulement avec `VERCEL_API_TOKEN` : le budget d'équipe de la passerelle d'IA, alertes à 80 % et 95 % (§ Surveillance) |
| `compteurs-debit` | toutes les 5 min, efface les fenêtres échues des plafonds partagés (`compteurs_debit`) : une tentative de connexion sur une adresse inventée écrit une ligne, six heures de rafale en garderaient des millions |
| `retention-oauth` | toutes les 6 h (`principal`), efface les codes OAuth échus depuis une heure et les autorisations révoquées ou expirées depuis 30 jours, par paquets (`PgOauthStore.purger`), puis les clients enregistrés de plus de 30 jours qu'aucune autorisation vivante n'utilise (`PgOauthClientsStore.purger`) |
| heartbeat | écrit `worker_heartbeat`, UNE LIGNE PAR RÔLE (clé = le rôle), lu par `/ops` pour voir un worker mort et par l'API pour alerter quand il se tait ; une ligne unique laisserait le survivant masquer la mort de l’autre |

🔴 **LE BALAYAGE DU RISQUE EST LE SEUL CHEMIN DE MASSE QUI ÉMET UN ÉVÉNEMENT D'AUTOMATION** (exception décidée,
spec § 19, invariant 8). Ses bornes en sont la condition, et elles vivent au point d'émission
(`src/engagement/balayage.ts`) : il n'émet que sur un PASSAGE en élevé, jamais chaque nuit où le contact y
reste ; au plus `PLAFOND_DECLENCHEMENTS_PAR_JOUR` (200) par JOUR (Paris) et par espace, `/ops` compris (au-delà,
le niveau est écrit, rien ne part, et le bilan le compte) ; puis le plafond horaire de chaque automation, et un
anti-rebond de 30 jours par contact pour une automation « risque élevé » qui n'en règle pas (`antiRebondParDefaut`,
`src/automation/match.ts`) : la grille n'a pas d'hystérésis, un contact qui oscille autour d'un seuil repasserait
en élevé. Un STOP ou un blocage donne « élevé » SANS déclencher.
🔴 **Le plafond se compte depuis minuit (Paris), pas par exécution** : chaque passage commence par compter les
passages en élevé déclenchables déjà écrits aujourd'hui (`PgRisqueStore.declenchablesDepuis`, lu sur la fiche :
un niveau `eleve` daté d'aujourd'hui, hors STOP, blocage et fiche sans adresse) et ne garde que le reste. Compté
par exécution, un lancement `/ops` à 10 h s'ajoutait aux 200 de la nuit. ⚠️ Ce compte peut sur-compter (automation
éteinte, publication en échec), ce qui ne fait que restreindre, et deux passages SIMULTANÉS sur un même espace
comptent chacun avant d'écrire.
🔴 **Et l'automation ne part pas la nuit** : l'événement est enfilé avec un départ différé (`startAfter` de
pg-boss, `enfilerEvenementAutomation(..., depart)`) jusqu'à la prochaine ouverture de l'espace
(`departDuDeclencheur`, par `prochaineOuverture`, la brique des campagnes « heures ouvrées ») ; un espace sans
ouverture exploitable part à 9 h, heure de Paris. Le NIVEAU, lui, est écrit tout de suite. Il ÉCRIT avant de déclencher : un arrêt entre les deux perd un déclenchement, l'ordre
inverse en doublerait un, facturé. Chaque espace est isolé (une panne est dans son bilan, le suivant passe). Le
« déjà balayé aujourd'hui » vit en mémoire du worker : un redémarrage dans la fenêtre relance un passage sans
effet, puisqu'aucun niveau ne change.

⚠️ **L'ordre enfiler / marquer n'est pas le même partout, et c'est voulu.** Le balayage des campagnes
PROGRAMMÉES enfile puis marque : un échec d'enfilement laisse la campagne `scheduled`, reprise au tour
suivant. Celui des REPRISES marque d'abord, parce que c'est l'écriture qui RÉCLAME la ligne, sinon deux
balayages enfileraient deux runs. On échange un double envoi possible contre un retard d'une minute.

🔴 **LES DÉPARTS SONT LISSÉS, et ce n'est pas une optimisation de latence.** Toutes ces tâches sont
programmées au démarrage, donc elles partent de t=0, et leurs cadences sont des multiples les unes des autres :
elles se REJOIGNENT périodiquement, et une minute de rendez-vous demande deux fois plus de connexions qu'une
minute ordinaire sur un pool qui n'en a que huit. `registreDeTaches` décale donc le premier tour de chaque
tâche selon son RANG d'enregistrement (`decalageDeLissage`, déterministe, borné par la minute ET par la
cadence de la tâche, donc aucune ne tourne moins souvent qu'on l'a demandée). ⚠️ Ce qu'on protège est un
INDICATEUR, pas une latence : l'attente sur pool saturé est le seul signal de saturation du produit, et un
signal allumé en permanence par une cause structurelle ne signale plus rien (même leçon que la migration
0111). ⚠️ Sans `immediat`, le décalage ne lance AUCUNE passe : la première arrive à `décalage + cadence`, le
registre ne déclenchant toujours pas de passe implicite.

🔴 **LA PASSE DE DÉMARRAGE PASSE PAR LE REGISTRE** (`immediat`), donc sous la même garde de ré-entrance : un
premier tour qui arrive pendant qu'elle tourne encore est sauté et journalisé. 🔴 **Et elle part AU DÉCALAGE de
la tâche, pas à son enregistrement** : lancées toutes à t=0, la vingtaine de passes de démarrage du principal
échappaient au lissage, et chaque redémarrage du worker faisait sa propre minute de rendez-vous. Le décalage
vient du rang d'enregistrement, compté par rôle : nul au seul rang 0 (le battement de cœur, qui n'est pas
`immediat`), donc les balayages du principal partent entre 2 et 58 s après le démarrage, et un arrêt pendant ce
délai annule la passe (`tests/worker-taches.test.ts`). ⚠️ Un worker qui ne vit pas une minute (redémarrage en
boucle) ne joue donc pas ses passes les plus tardives, rétentions comprises : elles reprennent dès qu'il tient. Les gardes locales de
`reveil-parcours` et `tours-agent-bloques` sont parties ; celles de `creerDlqSweep` et
`creerWebhooksMuetsSweep` restent, liées à leur compteur.

### Deux pools Postgres

- **`DATABASE_URL`** = la base de production en connexion DIRECTE (Scaleway n'a pas de pooler). Sert le **pg-boss du
  worker**, **tous les scripts CLI** (`db/migrate.ts`, `db/seed.ts`), qui lisent cette variable en direct, et le pool
  applicatif. 🔴 Le pg-boss du worker exige une connexion de SESSION : son écoute (`LISTEN`), sa supervision et sa
  migration ne survivent pas à un pooler en mode transaction, qui réassigne le backend entre transactions.
- **`APP_DATABASE_URL`** : VIDE en production depuis la bascule, donc repli sur `DATABASE_URL`. Elle désignait le
  mode TRANSACTION du pooler de Supabase ; le code la garde pour une base qui en aurait un.
- 🔴 **L'API n'ouvre AUCUN pool pg-boss : elle PRÊTE son pool applicatif** (`new PgBossQueue(pool)`, le `db` de
  pg-boss). Elle ne fait qu'empiler, et chaque instruction de l'empilement est autonome (un `insert`, ou un bloc
  `BEGIN; ...; COMMIT;` envoyé d'un seul message), donc le mode transaction lui convient. Le prêt éteint tout le
  reste dans `PgBossQueue`, pas au site d'appel : ni migration (c'est le worker ; pg-boss VÉRIFIE seulement la
  version du schéma au démarrage, et l'API refuse de démarrer si elle diffère, DEPLOY.md « Montée de version de
  pg-boss »), ni supervision, ni écoute, ni cron. Il reste, sur le pool prêté : quatre `select` au démarrage, le
  cache des files (un `select` par minute), les `send`, et au premier enfilement de chaque file sa création et ses
  réglages (`createQueue`, puis `updateQueue` pour le réveil, le battement et le délai de rejeu). Conséquence : **une copie de l'API ne coûte plus aucune
  session**, quel que soit leur nombre. `pool_attentes` (ligne `api`, ou `api-<copie>` quand `API_COPIE` nomme une
  copie parmi plusieurs, ou `api-<fin du nom d'hôte>` quand elle vaut `auto`, pour des copies identiques qu'aucun
  réglage ne distingue : `src/ops/nom-copie.ts`) mesure ce pool. `/ops` n'en montre que les processus qui ont écrit
  récemment (`silenceMax` de `lireDernieresMinutes`, `src/ops/pool-attentes.pg.ts`), sinon chaque copie recyclée y
  resterait affichée. ⚠️ Un `send` part sur une connexion
  prise au pool, jamais sur celle d'une transaction ouverte : enfiler DANS une transaction (`enTransaction`) n'y
  inscrirait pas la tâche (comme avant) et prendrait une SECONDE connexion au même pool. Aucun code ne le fait
  (l'opt-out annonce après le `commit`).
- 🔴 **LA RÉCEPTION DE META A SON PROPRE POOL** (lot 14, `creerPoolReception`, `src/db/pool.ts`) : une seconde
  instance pg-boss, prêtée elle aussi, sur un pool de `DB_POOL_RECEPTION_MAX` connexions (4, déclaré dans
  `ops/scaleway/conteneur-api.json`), que seul le récepteur du webhook de Meta emprunte (`buildServer` reçoit cette file-là ; tout ce
  qui empile ailleurs dans l'API garde la file du pool applicatif). Une rafale sur `/v1`, `/mcp` ou la console peut
  prendre tout le pool applicatif sans faire attendre l'accusé d'un webhook. Son attente se mesure à part
  (`mesureAttenteReception`) et s'écrit dans `pool_attentes` sous `<NOM_API>-reception` : la carte du pool et l'alerte
  « base saturée » le voient. Il compte dans le budget de la base (`tests/deploy-scaleway.test.ts`), le worker ne
  l'ouvre pas. ⚠️ Sa taille borne le débit d'accusés (environ une instruction par aller-retour vers la base et par connexion) :
  sous une rafale qui le dépasse, l'attente approche le délai de connexion de 8 s, au-delà duquel la réception rend 500
  et Meta rejoue. Quatre au minimum, exigé par le test du budget (la mesure : `src/config.ts`).
- **`DB_POOL_MAX`** est instancié **PAR PROCESS** : chaque worker le fixe dans `ops/scaleway/docker-compose.workers.yml`,
  chaque copie de l'API le reçoit de `ops/scaleway/conteneur-api.json` (le défaut de la configuration n'est qu'un
  repli). Ce qui mord est `max_connections` de la base, 200 dont 3 réservées : la somme des pools de tous les
  processus, DEUX versions de l'API comptées pendant un déploiement (l'ancienne sert jusqu'à ce que la nouvelle soit
  prête), plus une marge, doit y tenir. `tests/deploy-scaleway.test.ts` en fait le compte et refuse un réglage qui le
  dépasse : **ajouter des copies d'API ou un worker, c'est repasser ce test.** Le banc du serverless l'a mesuré (au
  plus 11 connexions par copie, 42 au total, 4 copies pendant une relève). Le budget du pooler de Supabase
  (`tests/budget-pooler.test.ts`) ne tient plus que le compose du VPS, gardé pour le retour arrière : il part avec lui.
- **`PGBOSS_MAX`** (workers seuls) : les connexions de pg-boss de chaque worker, plus sa connexion d'écoute, dans le
  même budget. Le connecteur HubSpot a sa propre base depuis le 2026-10-15 et n'y prend plus rien. Le principal en a 6 chez Scaleway depuis le
  2026-12-01 (2 sur le VPS) : au banc d'un worker complet à 10 ms d'aller-retour, ses 2 connexions étaient occupées
  96 % du temps sous une rafale et bornaient le débit de tout le worker (22 000 jobs vidés en 362 s, 161 s avec 4,
  138 s avec 6). Un pool pg-boss plus grand ne fait pas tourner plus de jobs à la fois (la concurrence de chaque file
  ne change pas) : il retire l'attente pour prendre et rendre un job, donc le travail réel arrive plus vite au pool
  applicatif et à la base.
- **`DB_CONN_TIMEOUT_MS`** : le défaut `pg` est une attente ILLIMITÉE, donc un pool saturé rend une requête
  HTTP qui ne répond jamais, sans erreur ni trace.

⚠️ Le partage de base avec mm-hubspot est sûr parce que mba est **search_path-agnostique** (tables en `public`
par défaut, `mmhs` TOUJOURS qualifié) et que toutes ses transactions passent par un client dédié.

---

## 7. Sécurité et secrets

### Les gardes, et ce que chacune ferme

| Garde | Où | Ce qu'elle ferme |
|---|---|---|
| Conteneur privé et jeton d'origine | le conteneur `mba-api` (privé chez Scaleway) et la règle « Jeton d'origine api » de Cloudflare, qui pose `X-Auth-Token` (`docs/ARCHITECTURE-CIBLE.md` § 7.3) | un appel direct sur l'adresse technique du conteneur, qui contournerait Cloudflare : refusé (403) |
| Cloudflare Managed Ruleset (offre Pro de la zone) | `api.` et `mm-hubspot.`, SAUF les webhooks signés (règle « Webhooks signés : pas de règles gérées ») | une attaque connue portée par une requête (injection, Log4Shell, etc.), arrêtée avant le conteneur |
| Deux règles de débit Cloudflare, par IP | `/v1` et `/mcp` (« Fusible de l'API externe ») ; les entrées anonymes qui écrivent, les deux formulaires de la vitrine compris, contact et livre blanc (« Entrées anonymes qui écrivent ») | une seule adresse qui vide le budget des clés inconnues ou le plafond global, ou qui essaie mille comptes : le code compte par réseau du client les essais sur UNE même adresse (connexion, inscription, lot E de l'audit) et quelques portes à petit débit toutes adresses confondues (mot de passe oublié, demande et clic d'un lien d'inscription, page d'une invitation), rien qui arrête un balayage de mille comptes |
| Signature du webhook | avant de lire le corps | un tiers qui se ferait passer pour Meta |
| `etapeEspace` (règle `scopeTenant`), posée au montage | toute route `:tenantId` d'un module `tenant` (§ 5) | l'accès aux données d'un autre client (IDOR) |
| `requireAdmin` (`g.admin`, au montage) ; `forbidNonAdmin` dans le handler des modules sur `g.auth`, plus deux écarts délibérés sur `g.admin` (`contacts`, dont les lectures de conformité passent par `g.encadrement`, et `mbaAssistant`) | écritures | un opérateur d'inbox qui modifierait la configuration |
| Plafonds de débit | routes authentifiées | l'épuisement par un client, volontaire ou non |
| Session d'exploitation (`makeRequireOps`, `src/auth/middleware.ts`) | `/ops` | l'exploitation cross-tenant par qui n'est pas une adresse de `OPS_EMAILS` avec son second facteur |
| Jeton d'accès OAuth (`mbo_`) dans `makeRequireApiKey`, relu en base à chaque appel | `/mcp` ; `/v1` et le relais le refusent faute de leurs droits | un Claude dont l'autorisation est révoquée ou échue, ou dont la personne n'est plus admin ou est désactivée |
| Second facteur (`apresLeMotDePasse`, `src/auth/routes.ts`) | connexion par mot de passe, inscription, invitation acceptée, et toute connexion d'exploitation (Google compris) | une session d'admin d'un espace qui l'exige (`facteurExigeSql`), ou d'exploitation, ouverte avec le seul mot de passe |
| `urlRecuperable` + `resolutionPublique` | toute URL saisie par un client | le SSRF vers le réseau interne |
| `analyserChampsUrl` à la création, `remplirChampsUrl` au clic (`src/links/champs-url.ts`) | destination d'un bouton « Lien » à champs du contact (§ 10) | une valeur de fiche, écrite par le contact, qui ferait de `/r/` un redirecteur ouvert |
| `lireCorpsBorne` | toute réponse distante | l'épuisement mémoire par un corps géant |
| Signature `ftyp`, bornes du morceau (`src/pubs/video.ts`), parseur d'octets muet | dépôt d'une vidéo publicitaire | autre chose qu'une vidéo envoyé chez Meta sous l'identité du client, et un corps tamponné avant l'authentification |
| En-têtes de sécurité | toute réponse de l'API et de la console | ce qu'une faille future pourrait faire depuis le navigateur |
| Étape d'offre (`etapeOffre`, `src/offres/etape.ts`), posée au montage juste après `etapeEspace` | les routes des modules dont l'entrée du registre déclare une fonction, et la console sur toutes les autres routes d'espace hors `MODULES_OUVERTS_AU_FREE` | l'usage d'une fonction que l'offre de l'espace n'ouvre pas (402 `plan_feature_unavailable`) |

🔴 **UNE ROUTE SIGNÉE AJOUTÉE AU CODE ENTRE DANS LA RÈGLE CLOUDFLARE « WEBHOOKS SIGNÉS »** (2026-10-26). Sur ces
chemins, le corps est le texte d'un tiers ou du client final (un message WhatsApp, une réponse tapée dans HubSpot), et
l'appelant est authentifié par sa signature avant toute lecture : un faux positif du pare-feu y serait un message perdu
en silence, rejoué puis bloqué de la même façon. Ils sortent donc des règles gérées, et de rien d'autre. La liste vit
chez Cloudflare, pas dans le dépôt : elle se recalcule depuis le serveur construit
(`npx tsx scripts/auto-attaque.mts --inventaire=true`, classes `signature-*` et `code-url` qui reçoivent un corps, plus
le relais de l'agent de Meta). De même, une entrée anonyme qui écrit entre dans la règle de débit « Entrées anonymes
qui écrivent ». Aucun challenge sur `api.` ni `mm-hubspot.` (règle « API : aucun challenge ») : tout y est appelé par
`fetch` ou par une machine. La configuration exacte, ses seuils et ses preuves : `docs/prive/2026-10-26-cloudflare-pro.md`,
hors du dépôt.

### L'époque des sessions (lot identité A, 2026-11-04)

`identities.sessions_depuis` (migration 0277) : toute session émise AVANT cet instant est refusée en 401, par la garde
des espaces (`makeRequireAuth`), par celle de l'exploitation (`makeRequireOps`) et par celle du lien du numéro
(`adminOuLien`, 2026-11-05). `setPassword` la pose (réinitialisation, changement, acceptation d'une invitation), et
l'effacement du second facteur aussi, à l'horloge de l'API (celle qui signe le `iat`). La comparaison est à la seconde :
une session de la même seconde passe, un jeton sans `iat` tombe, une époque qui n'est pas une date refuse
(`sessionAnterieure`). Le changement de mot de passe et la désactivation du facteur rendent une session neuve, que la
console range (`remplacerJeton`). ⚠️ Accepter une invitation en CHOISISSANT un mot de passe (adresse qui n'en avait
pas) pose l'époque de l'IDENTITÉ : ses sessions Google dans ses autres espaces tombent aussi. Une adresse qui avait déjà
un mot de passe donne l'actuel, et rien ne change (lot identité C).

### L'inscription par e-mail, prouvée par un lien (lot identité B, 2026-11-05)

Une adresse INCONNUE ne crée rien à `POST /auth/signup` : la demande attend dans `inscriptions_attente` (migration
0279), un lien part, et l'identité, l'espace et la session naissent au clic (`POST /auth/signup/confirm`), l'adresse
prouvée (`adresse_prouvee_le`, posée dans l'insertion même de l'identité). Une adresse CONNUE garde son chemin : avec
son mot de passe, un espace de plus tout de suite ; sans mot de passe, 409 `adresse_connue`, et la console le demande.
- 🔴 **L'invariant** : seuls des secrets posés par le titulaire PROUVÉ ouvrent l'identité. La demande ne garde ni mot de
  passe, ni nom d'espace, ni nom, ni accord publicitaire (qu'un tiers aurait pu saisir) : la page du lien les demande.
  Elle garde l'adresse, la langue de l'e-mail, le choix du Pro, « venue d'une application » (retour à l'onglet de
  connexion) et les identifiants publicitaires du formulaire, servis seulement si l'accord est donné au clic.
- **Le lien** : `<APP_URL>/signup/confirm/<jeton>?lang=` (jeton dans le chemin, comme `/reset`), 24 heures
  (`DUREE_LIEN_INSCRIPTION_MS`, `web/lib/partage/inscription.ts`), sha256 seul en base. Plusieurs demandes vivantes par
  adresse ; la première confirmée efface toutes celles de l'adresse dans la transaction qui crée l'espace, verrous pris
  sur TOUTES les demandes de l'adresse d'abord (sinon deux clics croisés s'interbloquent). Une identité de l'adresse qui
  existe au clic n'est reprise QUE si elle n'a ni mot de passe ni compte ouvert (née d'une invitation jamais acceptée,
  lot identité C) ; toute autre : tout est annulé, la demande reste, 409 `adresse_connue`. Le jeton
  est relu avant le scrypt du mot de passe choisi. Refus en 400 et 409, jamais 401 (la console viderait une autre
  session). La rétention générale du worker efface les demandes échues.
- **L'e-mail** (`src/auth/email-inscription.ts`) : au vouvoiement, français ou anglais, AUCUN texte saisi (un nom
  d'espace d'anonyme y deviendrait un message signé Messaging Me), sans « Business Agent » dans l'en-tête, étiqueté
  `categorie=inscription` chez Resend. Envoi ATTENDU : sans `sendEmail` ou `APP_URL`, 503 sans demande ; un envoi raté
  efface sa demande. Le webhook de Resend compte leurs rebonds et plaintes à part (`inscription.retours`, par jour) et
  alerte sur Telegram au cinquième.
- **Le défi et les plafonds** (`src/auth/inscription-lien.ts`), sur la seule branche inconnue, après le refus
  d'exploitation et les dépendances : Turnstile si `TURNSTILE_SECRET_KEY` est posée (échec fermé : panne de Cloudflare
  = refus), puis UN comptage de trois fenêtres, tout ou rien, fermé sur panne : 3 liens par adresse et par jour UTC, 10
  demandes par heure et par réseau (`reseauDuClient` : une IPv6 compte par /64), et un total horaire qui alerte sur
  Telegram à 30 et refuse au-delà de `INSCRIPTION_PLAFOND_HEURE` (200 ; 0 = aucun refus, le levier d'urgence). Trois
  appels séparés laisseraient une demande refusée par l'un brûler les liens du jour de l'adresse visée.
- **Ce que le lot n'a pas changé** : les identités nées par e-mail avant lui restent telles quelles (décision de
  Julien), et une adresse connue reçoit toujours son 409.

**L'annonce d'un espace né** (2026-11-06) : quel que soit son chemin (Google, e-mail direct, lien, Claude Code ou un
client MCP), `PgUserStore` l'annonce APRÈS le commit (`annoncerEspace`), et l'API la câble sur Telegram : nom, adresse
de l'admin, Google ou e-mail, origine, identifiant. Une annonce qui échoue ne fait jamais échouer l'inscription ; une
transaction annulée (adresse déjà prise) n'annonce rien.

### Une invitation ne s'ouvre que par son lien (lot identité C, 2026-11-06)

`users.invitation_en_attente` (migration 0281) : vrai pour un compte créé par une invitation (`createPending`, la SEULE
écriture à vrai) tant qu'elle n'est pas acceptée ; faux pour tout autre compte (inscription, Google, seed, ancien), qui
ne devient donc jamais une invitation parce que sa marque de connexion manque. `users.invite_par` garde le compte qui
invite. Reprise de la migration : les comptes qui ont reçu un jeton d'invitation (`auth_tokens`, que rien ne purge hors
la cascade d'un compte supprimé), sans connexion ET sans mot de passe sur le compte. La trace est positive : ni le compte
semé par `db/seed.ts` ni un compte Google dont la marque de connexion a échoué ne deviennent des invitations. Un compte en
attente ne reçoit jamais de marque de connexion (`touchLastLogin`), et une invitation révoquée ne s'accepte pas.
- 🔴 **La règle** : un compte en attente n'ouvre rien et ne compte pour rien. `getByEmail` (entrée Google de la console
  et du consentement du plugin, sélecteur d'espaces, `autoriser`) et `findIdentity` (connexion par mot de passe, noms de
  l'écran de choix) ne le rendent pas ; une adresse qui n'a que lui est, pour Google, une adresse inconnue (son propre
  espace naît), et pour l'inscription par e-mail aussi, quand son identité n'a pas de mot de passe (le lien part, le clic
  s'y rattache, § précédent). Il ne compte ni pour « le second facteur exigé » (`facteurExigeSql`), ni pour
  « ailleurs » de la réinitialisation du facteur par un admin, ni pour le journal par identité (`PgMfaStore.comptes`),
  ni parmi les admins de l'invariant « au moins un admin » (dernier admin).
- 🔴 **Le filet** : la garde de session (`getAuthState` rend null pour lui) et la résolution OAuth (`resoudreAcces`,
  `renouveler`) le refusent. Un jeton de choix, de code ou d'enrôlement signé avant le lot, une autorisation du plugin
  donnée avant lui, ou un chemin qu'on aurait oublié de filtrer, n'ouvrent rien.
- **La page `/invite/<jeton>`**, seule porte : `POST /auth/invitations/apercu` (l'espace, l'adresse invitée, l'invitant
  nom et adresse, `aUnMotDePasse` ; rien consommé) ; `POST /auth/invitations/accept` (l'adresse qui a un mot de passe
  donne l'ACTUEL, vérifié sans minimum de longueur et sans rien écrire ; sinon un mot de passe choisi, au minimum) ;
  `POST /auth/invitations/google` (l'adresse Google égale à l'adresse invitée, sinon 403 `autre_adresse` ; une session
  comme `/auth/google`). La preuve se vérifie AVANT de consommer le jeton : un échec le laisse valable. L'acceptation
  (`accepterInvitation`) est UNE transaction : jeton consommé, identité verrouillée (le rattachement d'un lien
  d'inscription verrouille la même), mot de passe posé seulement `where password_hash is null` (sinon
  `mot_de_passe_existe`, 409, tout annulé), drapeau levé. L'état du second facteur se relit APRÈS. Les trois routes
  passent d'abord le plafond `invitation` (par réseau du client) ; l'acceptation par mot de passe aussi `accept` (par
  jeton). Jamais 401.
- **Le lien copié depuis la console** (`POST /tenants/:t/users/:u/lien-invitation`, migration 0301) : l'e-mail n'arrive
  pas, l'admin fait passer un lien NEUF (l'ancien n'existe qu'en empreinte). `remplacerInvitation` (une transaction : le
  compte verrouillé et exigé invitation en attente de l'espace, non révoquée ; les jetons d'invitation vivants annulés ;
  un jeton marqué `auth_tokens.partage`). 🔴 Un jeton `partage` ne prouve pas la boîte : `accepterInvitation` refuse qu'il
  CHOISISSE le mot de passe d'une identité qui a un autre compte, ouvert ou en attente (`lien_partage`, 409, tout annulé,
  jeton intact), sinon l'admin entrerait dans les autres espaces d'une personne connectée par Google. Google et le mot de
  passe actuel restent ouverts. Risque accepté (Julien, 2026-11-19) : sur une adresse sans aucun autre compte, l'admin
  qui garde le lien peut choisir le mot de passe de l'identité lui-même ; il n'ouvre d'abord que son espace, mais aussi
  tout compte que la personne ouvrira plus tard avec la même adresse, jusqu'à une réinitialisation par e-mail. Le
  journal (`utilisateur.lien_invitation`) ne porte jamais le lien.
- **« Mot de passe oublié »** (`compteAReinitialiser`) vise aussi une identité dont le seul compte est une invitation en
  attente : la réinitialisation prouve l'adresse et n'ouvre rien, et un membre retiré puis réinvité, qui garde son mot
  de passe, doit pouvoir le reprendre avant d'accepter.
- **La console** : sans aperçu lisible (API d'avant le lot, 429, 503, réseau, réponse d'une autre forme), la page garde
  l'ancien formulaire SANS bouton Google : l'ancien bouton appelait `/auth/google`, qui crée un espace neuf.
- **L'e-mail d'invitation** : « <nom> (<adresse>) vous invite à rejoindre l'espace <espace> », au vouvoiement, par le
  même libellé que la page (`libelleInvitant`, `web/lib/partage/invitation.ts`).

### Ce qu'une application connectée crée meurt avec sa révocation (lot D de l'audit de sécurité, 2026-11-06)

`api_keys.oauth_autorisation_id` et `adresses_evenements.oauth_autorisation_id` (migration 0282, clé étrangère
`on delete set null`, index partiels `where oauth_autorisation_id is not null`) : l'autorisation OAuth sous laquelle une
application connectée (Claude, Claude Code, un client enregistré) a créé une clé d'API (`create_api_key`) ou une adresse
de webhook sortant (`create_webhook_endpoint`). Vide pour la console, l'API publique, le relais de l'agent de Meta, et
tout ce qui a été créé avant 0282.
- 🔴 **La règle** : révoquer l'application dans « Applications autorisées » (`PgOauthStore.revoquer`) révoque ses clés et
  met ses adresses en pause, dans la même transaction que l'autorisation, `tenant_id` reposé sur chaque écriture. C'est
  le SEUL geste qui coupe (décision du 2026-11-06) : la révocation par le client (RFC 7009), le rejeu d'un jeton de
  renouvellement, la fin de vie (30 jours sans usage, 90 au plus) et la purge laissent vivre. Une déconnexion, ou deux
  sessions de Claude Code qui se renouvellent ensemble, n'arrêtent jamais l'application d'un client.
- 🔴 **Une application finie reste listée** tant qu'une de ses créations vit (`connectee` faux), pour que l'admin puisse
  toujours la couper : `revoquer` accepte une autorisation déjà finie (il pose `revoque_le` s'il manque ; 404 seulement
  pour une autorisation inconnue, ou déjà révoquée sans rien à couper), et la purge l'épargne tant qu'une création vit,
  ce qui garde aussi la provenance.
- 🔴 **Le verrou** : une création liée (clé, adresse) et une réactivation liée (`modifierAdresse` avec `active: true` sous
  une personne OAuth) prennent `verrouillerAutorisationVivante` (`for share` sur l'autorisation, `revoque_le is null`)
  dans leur transaction, avant l'insertion ou l'update. La révocation (`for no key update`) attend leur fin et les coupe,
  ou bien elles la trouvent passée et refusent (`AUTORISATION_REVOQUEE`, 403). Le verrou de la clé étrangère
  (`for key share`) ne suffirait pas : il ne bloque pas une mise à jour de `revoque_le`. Dans la création d'une clé, ce
  verrou précède le verrou consultatif du plafond ; l'offre sans limite passe par la même transaction.
- **Ce qui l'affiche** : la liste des applications rend `creations` (clés et adresses actives) et `connectee` ; la boîte de
  révocation les nomme, relues au clic ; les listes des clés et des webhooks de la console portent `application` (nom,
  marque, hôte), par `clientDeLAutorisation`, le même calcul que la liste des applications : un nom déclaré reste
  « non vérifié ». La vue publique `/v1/webhooks` ne la rend pas.
- **Ce qui n'est pas lié** : supprimer un membre efface ses autorisations (cascade de 0204) ; le lien de ses créations
  passe à vide et elles vivent, comme une clé de la console d'un admin parti.

### L'offre d'un espace (lot 6)

Responsabilité : dire quelles fonctions un espace a, et borner ce qu'il crée ou envoie. Ce n'est PAS une garde de
sécurité : c'est un levier commercial, et une route ouverte à tort ne fuit aucune donnée d'un autre espace.

- 🔴 **UNE SEULE DÉFINITION DE L'OFFRE, EN SQL** : `offre_de_l_espace(tenant_id)` (migrations 0218 et 0257), Entreprise si
  `tenants.offre_entreprise`, sinon Business si `tenants.offre_business`, sinon Pro si un `abonnements_offre` vivant
  (`fini_le` nul), sinon Base. Le code la lit
  par `PgOffresStore.offreDe`, derrière `OffresEnCache` (30 s, vidé par l'exploitation sur sa copie) ; les balayages
  qui en dépendront l'appelleront dans leur requête. Les VALEURS (fonctions, limites) vivent une fois, dans
  `DROITS` (`src/offres/offres.ts`) ; la console et `get_plan` les lisent dans la vue de l'offre (`grille`), jamais
  recopiées.
- 🔴 **L'OFFRE GRATUITE S'APPELLE « FREE » DEHORS, `base` DEDANS** (décision de Julien du 2026-10-08) : la base, `Offre`,
  `DROITS` et `offre_de_l_espace` gardent `base` ; la vue de l'offre (`offrePublique`, `src/offres/vue.ts`) est le SEUL
  point de traduction, et rend `free` dans `offre` et dans les clés de la `grille`, donc à `GET /offre` et à `get_plan`.
  La console lit encore `base` d'une API plus ancienne et le ramène à `free` (`lireVueOffre`), parce qu'elle est
  publiée avant l'API.
- **Les fonctions se gardent au montage, route par route.** L'entrée d'un module dans `modulesDeRoutes` déclare
  une `FonctionDeRoute` (`toutes`, `ecritures`, ou `fonctionDesStatistiques`) ; `monterAvecEtapeEspace` pose
  `etapeOffre` derrière `etapeEspace`. 🔴 Le module des statistiques se partage d'après l'ÉCRAN qui lit chaque route :
  une route lue aussi par un écran ouvert à la Base (l'accueil, la page Campagnes) reste ouverte, et c'est la
  console qui grise l'écran payant ; la table complète est tenue par `tests/offres-fonctions.test.ts`, qui lit
  `src/http/stats.ts`.
- 🔴 **Ce que compte la limite de contacts : toutes les fiches actives, dans toutes les offres** (décisions de Julien
  du 2026-10-25, du 2026-11-13 et du 2026-11-25), nées d'un message entrant comprises. `contacts.ne_entrant` s'écrit
  toujours, mais aucun compte ne le lit. La limite voyage avec son offre (`LimiteContacts`, `limiteContactsDe`, câblée par
  le socle) ; le prédicat SQL s'écrit une fois (`ficheActive`, `src/crm/contact-store.pg.ts`), lu par les gardes du
  magasin et par `PgOffresStore.usage`. La vue de l'offre porte `contactsToutesOrigines`, toujours vrai, pour qui le lit
  déjà (`get_plan`), et la phrase du refus dit « ceux qui vous écrivent compris » ; pour un Business ou une Entreprise,
  elle renvoie au Support, qui relève la limite dans `/ops` (la grille ne la devine pas d'une limite posée). La vue porte
  aussi `contactsEnTrop` (2026-10-26), l'usage au-delà de la limite (0 sous elle, pile à elle, ou sans limite) : la
  page `/offre` le dit sous la jauge des contacts, avec la marche à suivre, et `get_plan` le rend ; la console le lit
  en tolérant son absence (0), elle est publiée avant l'API. Les textes publics qui disent ce que compte cette limite
  (Tarifs, pages développeurs, Shopify, cas d'usage, README et FAQ du plugin) la suivent, tenus par
  `tests/vitrine-contacts-origines.test.ts`.
- 🔴 **La porte d'un espace plein** (`src/webhooks/espace-plein.ts`) : quand les fiches actives d'un espace remplissent
  sa limite (une Entreprise comprise, depuis le 2026-11-25, si une limite est posée dans `/ops`), le message d'un inconnu (aucune fiche active ne porte son `wa_id`, numéro ou BSUID) n'entre pas, sur les trois
  portes : la file `webhook` (Meta et 360dialog), juste après l'écart des numéros déliés et avant le journal brut, et la
  file `application-entrant`, avant l'ingestion commune. `PgContactStore.inconnusRefuses` décide, en une requête par
  espace et par lot (rien n'est lu sans limite) ; les places qui restent vont aux premiers inconnus du lot. 🔴 Elle
  relit l'offre EN BASE dans la même requête (le cache du worker retarde de 30 s sur un paiement ou un changement
  d'offre) et, si elle a changé, prend la limite de CETTE offre par `droitsDe` (la grille, ou la limite posée dans
  `/ops` pour le Business et l'Entreprise, relue dans la même requête), jamais celle du cache : sans quoi un espace passé
  de Free à Pro refuserait encore ses clients à 100. Le Pro et le Business relisent toujours leurs packs (chacun les siens). Une offre inchangée garde la
  limite du cache : une limite changée dans `/ops` vaut à la réception au plus 30 s plus tard. Le STOP d'un
  inconnu écarté est retenu par les deux écritures de `processInbound` (la fiche, puis le refus), et rien d'autre.
  L'écart est journalisé `entrant_ecarte_espace_plein`, sans le numéro ni le texte. La porte ne lève jamais : une lecture
  en échec laisse entrer. Requise dans `WebhookJobDeps` et `DepsEntrantApplication` (`aucunEspacePlein` dans les tests).
  ⚠️ Un message tapé sur le téléphone d'un numéro relié par QR code (`deMoi`) n'est pas un entrant : il garde son chemin.
- 🔴 **Le plus ancien laisse sa place** (décision de Julien du 2026-11-24, migration 0322
  `tenant_settings.contacts_remplacer_anciens`) : en Business et en Entreprise (`offreRemplaceLesAnciens`), l'option cochée
  remplace le refus d'un espace plein par la purge des plus anciens. Un seul mécanisme, `PgContactStore.faireDeLaPlace` :
  une transaction, un verrou d'avis par espace (`contacts-place:<espace>`), le recompte SOUS le verrou (`ficheActive`),
  les `n` plus anciens par `created_at` puis `id` hors des fiches que la création vise (un import ne purge pas une fiche
  qu'il met à jour, l'entrant ne purge pas qui écrit dans le même lot), puis `purgeMany` par le même client
  (`purgerDans`). L'appelant crée ensuite, hors du verrou : deux créations simultanées ne purgent jamais deux fois la même
  place, mais l'espace peut dépasser d'une fiche, que la création suivante résorbe. Ce qui ne tient pas une fois tout
  purgé est refusé (`LimiteOffreError`), sans rien purger. L'option se relit EN BASE dans la requête qui compte
  (`verifierPlaceContacts`, `placesContacts`, `inconnusRefuses`), jamais dans le cache de l'offre. Les trois gardes de
  création la suivent ; la porte de l'entrant, en Business et en Entreprise, purge puis laisse entrer, et un échec du
  remplacement laisse entrer aussi. 🔴 Jamais dans la transaction d'un appelant (`q`, le rattrapage Shopify) : la purge y
  serait tracée et retirée chez Meta même si l'appelant annulait ; le rattrapage compte alors « au-delà du plafond ».
  Après le `commit`, `apresRemplacement` (`src/socle.ts`) retire chez Meta les lignes de la liste de l'agent, puis écrit
  `contacts.remplaces` au journal de l'espace : le nombre, les identifiants internes et le chemin (`entrant`, `import`,
  `console`, `api`), jamais un numéro ni un nom. Le quota des suppressions du jour ne s'applique pas (il ne vaut qu'en
  Free, où l'option n'existe pas). Réglée par `PATCH /tenants/:tenantId/settings/contacts-remplacer-anciens` (un
  administrateur, 409 `offre_business_requise` hors Business et Entreprise, décocher passe toujours) et par la fiche
  d'offre de `/ops` (`remplacerAnciens`, tracée). Les aperçus le disent : l'import CSV rend `remplacement { nouveaux,
  placesLibres }` (la console extrapole sur la tête d'un gros fichier), les clients Shopify `effacements`.
- **Les limites se comptent là où l'on crée** : contacts dans `PgContactStore` (les trois insertions, sur le prédicat de
  l'offre ; `upsertFromInbound` ne vérifie rien, la porte passe avant lui), automations allumées sans propriétaire
  (`src/offres/automations.ts`, webhooks entrants compris), membres actifs et invitations (`src/offres/membres.ts`),
  modèles du mois civil de Paris au point d'envoi unique (`QuotaModeles`, `src/meta/factory.ts`, tout ou rien sur
  `compteurs_debit`), suppressions du jour par `effacerContacts` (`QuotaSuppressions`), que la purge de la console,
  `DELETE /v1/contacts/{id}` et `delete_contacts` appellent. 🔴 Un espace au-delà de sa limite de contacts n'a plus de
  plafond du jour (décision de Julien du 2026-10-26) : `QuotaSuppressions.consommer` lit `placesContacts` (la définition
  de la porte), seulement pour une offre qui a ce plafond, et ne compte rien tant que les fiches comptées dépassent la
  limite ; pile à elle, le plafond reprend. Une réponse dans la fenêtre de 24 h n'est jamais comptée. Un compteur, ou
  une lecture des fiches, qui ne répond pas laisse passer l'action et journalise l'incident.
- **Le refus** : `LimiteOffreError`, traduite en 402 `plan_limit_reached` par le gestionnaire central de
  `buildServer` ; les deux corps (`corpsRefusFonction`, `corpsRefusLimite`) portent `upgradeUrl` (`APP_URL` + `/offre`).
- **La console** lit `GET /tenants/:tenantId/offre` (`web/lib/use-offre.ts`, gardée une minute) : la barre marque
  les écrans dont la fonction est fermée (`navPourOffre`, la fonction est déclarée sur l'entrée de `web/lib/nav.ts`),
  la coquille remplace l'écran fermé par `EncartOffre`, et un 402 sur un GESTE (pas sur une lecture) affiche un avis
  au-dessus des fenêtres. Un écran ouvert qui lit au chargement une fonction gardée attend `useFermeture` et dit
  « Inclus dans l'offre ». 🔴 Une offre illisible ou une route absente (404) veut dire « inconnue », donc tout ouvert.
- **L'Entreprise se pose dans `/ops`** (`PUT /ops/offre/:tenantId`, note obligatoire pour poser ou retirer l'offre, facultative pour la régler, trace `ops_offre` signée de son
  auteur), avec sa limite d'utilisateurs et `tenant_settings.conversation_retention_days`. 🔴 La conservation ABSENTE
  du corps reste telle quelle : changer d'offre ne déclenche jamais la purge (irréversible) des conversations. Deux
  réglages de devis s'y ajoutent (spec offres v2, migration 0240) : les contacts, toutes origines (`tenants.entreprise_contacts`), et
  la commission sur le crédit IA (`tenants.entreprise_commission_pct`, un ENTIER de 0 à 100) ; absents du corps,
  inchangés ; `null`, le défaut de l'Entreprise (sans limite, 10 %). Une offre illisible se replie sur l'Entreprise PAR
  DÉFAUT : une Entreprise négociée sous 10 % paie 10 % le temps de la panne.
- **Le Business se pose par la même route** (spec du 2026-10-27, migration 0257) : `business` (booléen),
  `utilisateursBusiness` (vide = les cinq de la grille) et `contactsBusiness` (`tenants.business_contacts`, migration
  0324, vide = les 5 000 de la grille, lue par `droitsDe`), une seule offre posée à la main à la fois (`entreprise` et
  `business` vrais ensemble : 400 ; poser l'Entreprise retire le Business). `business_quitte_le` date la sortie, comme
  `entreprise_quittee_le`, pour la grâce de la conservation et la couverture du numéro. Le GET et le PUT rendent les
  `alertes` (`PgOffresStore.alertes` : Pro payé vivant, numéro payé à part, numéro fourni sans couverture au retrait) ;
  le PUT joue ensuite ses `gestes`, chacun sans lever (journalisé `ops_offre_geste_echoue`) : à l'entrée en Business,
  l'arrêt du numéro payé à part puis le complément du crédit offert (`completerCreditBusiness`, jusqu'à
  `CREDIT_OFFERT_BUSINESS_MICRO_EUR`, une fois par espace, `credits_offerts.complement_business_le`) ; au retrait d'une
  offre posée à la main, la fin du numéro fourni s'il n'est plus couvert (`surFinDeLOffreManuelle`, une ligne `ops_` dans
  `abonnements_numero`, que la garde du client Stripe refuse d'envoyer chez Stripe). Aucun objet Stripe : `ouvrirPro`
  refuse un Business (409 `deja_business`). Un geste échoué ne se rejoue pas seul : le relancer, c'est retirer puis
  reposer l'offre, en sachant que le retrait lance la fin du numéro fourni non couvert.
- 🔴 **En Pro, tout membre est administrateur** (spec Business) : le rôle EFFECTIF (`roleEffectif`,
  `roleAdminEffectifSql`, `src/offres/membres.ts`) est posé par la garde à chaque requête (`getUserState`), relu en SQL
  par la validité et le renouvellement d'un jeton OAuth, les destinataires des e-mails du produit et le second facteur
  exigé (`facteurExigeSql`), et rendu par `/me`, d'où la console met sa session à jour. Le rôle enregistré ne bouge pas :
  il reprend effet en Business ; changer un rôle en Pro est refusé (409 `roles_en_business`), et une invitation en Pro
  enregistre un administrateur.
- **La fenêtre de bienvenue d'un nouveau membre** : `users.accueil_choisi_le` (migration 0303), PAR COMPTE d'un espace,
  vide tant que la personne n'a pas choisi (le tour, un raccourci, « Ne plus afficher »). `/me` rend `accueilAFaire`,
  posé seulement vrai et jamais pour la session d'observation ; `POST /tenants/:tenantId/moi/accueil` (corps vide,
  strict) le remplit pour le compte de la SESSION, filtré par `tenant_id` (`accueilAFaire`, `marquerAccueil`,
  `src/user/store.pg.ts`). La coquille monte `AccueilBienvenue` (Modale) hors Free, et `VisiteConsole` sur l'événement
  `VISITE_EVENT` (`web/lib/accueil-console.ts`) ; la visite s'ancre sur l'attribut `data-nav` des entrées du menu
  (`AppShell`) : renommer une clé de `lib/nav.ts` fait sauter son étape en silence. Les comptes antérieurs à 0303 sont
  marqués, sauf les invitations alors en attente.
- **« Bien démarrer »** (plan `2026-11-24-guide-demarrage`) : `GET /tenants/:tenantId/demarrage`, réservé aux
  administrateurs, rend cinq oui/non que la checklist de la console coche d'elle-même (`PgDemarrageStore`,
  `src/demarrage/store.pg.ts`, une requête, `tenant_id = $1` dans chaque sous-requête) : `numero` (un numéro rattaché,
  délié compris, comme `hasNumber`), `outil` (boutique Shopify `connectee`, ou `hubspot_connected` sur un numéro, que la
  pause remet à faux), `scenarioOuCampagne` (un scénario publié hors `systeme`, ou une campagne programmée, en cours, en
  pause ou terminée), `agent` (un agent `active`), `bulle` (une bulle `actif`). Une progression, jamais un compteur.
  La console (`web/lib/bien-demarrer.ts`) en fait la checklist de la fenêtre de bienvenue, de la carte de l'Accueil et
  de l'entrée de l'aide, montrées sous UNE condition (`bienDemarrerOuvert`, `AppShell` : ni Free, ni observation).
- **Les parcours guidés** (`web/lib/guide/parcours.ts`, carte `GuideCompagnon`, montée par la coquille pour un
  administrateur) : une étape = un écran (motif sur chemin et requête), une cible (`data-testid`), un texte, et ce qui la
  fait passer (`page`, `present`, `clic` écouté en capture, `manuel`). L'état vit dans `sessionStorage` (`mba.guide`).
  Quatre parcours : `agent`, `shopify`, `campagne` (il commence sur `/contacts`), `scenario` ; un geste de la checklist
  les lance par son champ `parcours`.
  🔴 Une cible est un `data-testid` de la console : renommer l'un de ceux que cite un parcours casse
  `web/lib/guide/parcours.test.ts`, qui refuse une cible introuvable dans `web/app` et `web/components`.
- **Le widget personnalisable** (`widget_personnalise`, Business et Entreprise) : hors offre, une apparence nouvelle
  (couleur, position, libellé, avatar) est refusée en 402, une valeur standard ou déjà enregistrée passe sans rien changer
  (`src/widgets/gestion.ts`), et le script public sert l'apparence standard (`APPARENCE_STANDARD`,
  `presentationDeLOffre`, `src/http/widget-public.ts`) ; rien n'est effacé. 🔴 Hors offre, la console n'envoie JAMAIS
  l'apparence (`sansApparence`, `web/lib/widgets.ts`) : un formulaire grisé qui l'enverrait réécrirait le réglage d'une
  Entreprise par l'apparence standard pendant la fenêtre où la console publiée devance l'API. Une API qui ne connaît pas
  encore `widget_personnalise` laisse l'apparence ouverte (`lireVueOffre`).
- **Les refus nomment l'offre qui lève la limite ou ouvre la fonction** (`src/offres/refus.ts`) : déduite de la grille
  (l'offre dont c'est la limite, puis la suivante qui va plus haut ; l'offre la moins chère qui ouvre la fonction). Une
  limite absente de la grille (une Entreprise réglée) dit « Contactez-nous ».
- 🔴 **La fonction `console`** (Pro, Business et Entreprise, spec offres v2) dit si l'espace se pilote depuis la console. **Le
  serveur la garde par défaut** : chaque module d'espace l'exige sur ses routes sans fonction propre, sauf
  `MODULES_OUVERTS_AU_FREE` (`src/server.ts` : l'offre et ses paiements, le numéro, les clés d'API, le consentement
  OAuth, le compte, la session, les e-mails de l'utilisateur, le support). Un module ajouté naît donc fermé à la Free,
  et une campagne lancée depuis la console ne peut plus échapper au quota de l'API. `/v1` et `/mcp` ne sont pas des
  modules d'espace et restent ouverts. **La console fait de même** : `ECRANS_FREE` (`web/lib/nav.ts` : accueil, clés,
  doc de l'API, MCP, offre, compte, support) est ouvert à toutes les offres, tout autre écran exige `console` (barre
  grisée, encart qui renvoie vers l'accueil), et l'accueil d'une Free ne lit ni les réglages ni les statistiques.
  `tests/offres-fonctions.test.ts` prouve la liste blanche route par route. Une API qui ne connaît pas encore la
  fonction (aucune offre de sa grille ne la porte) laisse la console ouverte (`lireVueOffre`).
- 🔴 **Le Pro se paie chez Stripe, et seul le webhook signé l'ouvre** (livraison B1). `POST /tenants/:tenantId/offre/paiement`
  (`{periodicite}`, admin, plafond coûteux, SANS garde d'offre puisque c'est une Base qui paie, `src/http/offre-paiement.ts`)
  ouvre une session Checkout en mode abonnement (`ouvrirPro`, `src/stripe/pro.ts`) sur `STRIPE_PRIX_PRO_MOIS` ou
  `STRIPE_PRIX_PRO_AN` (posés ensemble ou aucun ; absents, 503 `pro_indisponible`, et la vue de l'offre rend `prixPro`
  nul, donc la console montre le Support au lieu des boutons). Le prix est relu chez Stripe et recoupé avec
  `PRIX_PRO_HT_CENTIMES` (sinon 422 `prix_incoherent`) ; la métadonnée `produit: pro` est posée sur la session ET sur
  l'abonnement, et le code promo est ouvert. Le retour dépend de l'appelant (`RetourPro`) : la console revient sur `/offre`,
  l'outil MCP `subscribe_pro` sur la page publique `/paiement-recu?produit=pro`, faute de session de console. Un espace déjà Pro reçoit le portail (`portail: true`), que
  `POST .../offre/portail` ouvre aussi ; une Entreprise sans Pro vivant est refusée (409 `deja_entreprise`), un Business
  aussi (409 `deja_business`). Le webhook
  Stripe aiguille sur `produit: pro` (par `safeParse`) AVANT le chemin du numéro et écrit `abonnements_offre` par
  `PgAbonnementsOffreStore` (`src/offres/abonnements-offre.pg.ts`), son seul écrivain : rejouer ne duplique rien, la fin
  de période ne recule jamais, un abonnement fini le reste, et un second Pro vivant pour un espace bute sur
  `abonnements_offre_un_vivant_par_espace` et prévient Julien (la session et la facture du MÊME abonnement arrivées
  ensemble heurtent aussi cet index : un nouvel essai quand la ligne de CET abonnement existe). Une session
  `no_payment_required` (code promo à 100 %) ouvre le Pro comme un paiement ; `en_retard` reste Pro, seul `fini_le`
  (`customer.subscription.deleted`, raison `impaye` si Stripe dit `payment_failed` ou `payment_disputed`) le termine, et
  `finir` dit si c'est la première fin (un rejeu ne réalerte pas).
  🔴 **Le Pro se gère depuis la console** (2026-10-26, `src/stripe/gestion-pro.ts`). La vue de l'offre porte `abonnement`
  (`PgAbonnementsOffreStore.resume` : le vivant, sinon le dernier fini, avec `cree_le`), son statut calculé une seule fois
  par `statutDuPro` (`src/offres/vue.ts`, fini > en retard > fin posée > essai > actif) ; `prochaineEcheanceLe` est nul en
  retard, une fois passé, et dès qu'une fin est posée. `POST /tenants/:tenantId/offre/resiliation` (`{ resilier }`, admin,
  plafond coûteux) pose ou retire `cancel_at_period_end` sur le Pro VIVANT de l'espace (409 `aucun_pro` sinon), avec une
  clé d'idempotence PAR DEMANDE (une clé par abonnement rejouerait la première réponse pendant 24 h), relit la fin dans la
  réponse par `finPrevueDe` (`src/stripe/client.ts`, le calcul que le webhook Pro et celui du numéro partagent) et l'écrit
  par `modifier`, comme `customer.subscription.updated` le refera ; un échec de cette écriture n'échoue pas la route. Une
  fin DATÉE (`cancel_at` posé au tableau de bord) n'est pas retirée : 409 `fin_datee`, car la retirer recalcule la période
  et peut proratiser. `GET /tenants/:tenantId/offre/factures` (admin, garde seule : le plafond coûteux est celui des
  campagnes) liste les 24 dernières factures du client Stripe de l'espace (`listerFacturesStripe`) : brouillons, statuts
  inconnus, factures illisibles ou d'un autre client écartés une à une, adresses `https` seules, l'objet lu sur la
  métadonnée `produit` de l'abonnement (`pro`, `numero`), sinon le libellé de la première ligne. La console : la carte
  `AbonnementPro` et `FacturesEspace` (`web/components/`), sur l'onglet Offre ; sans `abonnement` (API plus ancienne),
  l'ancien bloc du portail reste. L'essai de la vue se déduit du même résumé (une seule lecture de la table). La carte lit
  le prix de l'abonné par `GET /tenants/:tenantId/offre/tarif` (`tarifDuPro` : les lignes de l'abonnement chez Stripe, le
  Pro séparé de ses sièges par leurs prix configurés, et la présence d'une remise), la grille à défaut. 🔴 Le webhook
  `customer.subscription.updated` du Pro écrit la fin RELUE chez Stripe (`finPrevueChezStripe`), pas celle de la charge :
  un événement en retard après « Résilier » puis « Annuler la résiliation » remettait une fin que Stripe n'avait plus. Une
  panne passagère de la relecture fait échouer le webhook (Stripe rejoue), un refus durable rend la charge.
  🔴 **L'essai de 14 jours** (spec offres v2, livraison 6, `ESSAI_PRO_JOURS`) : `ouvrirPro` le donne à un espace sans
  AUCUNE ligne `abonnements_offre` (`dejaEuUnPro`), par `subscription_data[trial_period_days]`, la carte toujours
  demandée et l'abonnement annulé s'il n'a aucun moyen de paiement à la fin ; la métadonnée `essai` est posée sur la
  session ET l'abonnement, donc chaque événement la porte, quel que soit l'ordre de livraison. Le webhook écoute aussi
  `customer.subscription.created`, où SEUL un abonnement `trialing` marqué Pro enregistre le Pro (un `active` ou un
  `incomplete` attend la facture payée, comme hors essai), et recopie `trial_end` dans `essai_fin_le` (migration 0243,
  `coalesce` : un événement qui ne la porte pas la garde). 🔴 `surPassageEnPro(tenant, { arreterLeNumeroSeul })` :
  pendant l'essai, les avis et les pauses du numéro sont levés mais l'abonnement du numéro payé à part n'est PAS
  arrêté ; la première facture payée d'un abonnement marqué essai l'arrête si elle est non nulle (`amount_paid > 0`) OU
  si c'est une facture de cycle (`billing_reason = subscription_cycle`, le cas d'un code promo à 100 %). Un essai
  abandonné ne l'a donc jamais touché, et `surFinDuPro` le trouve vivant : `deja_abonne`, rien n'est recréé en double,
  sauf si le client a demandé à rendre le numéro (`rendreNumero`), qui l'arrête alors avec un avoir (`rendu`). La vue
  de l'offre porte `essai: { jours, possible, finLe }` ; la console (`/offre`) et `subscribe_pro` (`essai_jours`) le
  disent.
  🔴 **Pendant l'essai, le numéro fourni n'est PAS inclus** (lot 2 du 2026-11-17, `inclutLeNumero`,
  `src/offres/numero-inclus.ts`) : sans quoi un essai sans paiement donnait un numéro gratuit. Il se paie à part,
  3,50 € par mois, et le passage en Pro le rend. À l'enregistrement d'un numéro payé pendant un essai vivant
  (`payePendantLEssai` : l'abonnement du numéro créé pendant l'essai d'un Pro non fini, la même règle partout),
  `surNumeroPayePendantLEssai` pose sur l'abonnement Pro le coupon « une fois » `STRIPE_COUPON_NUMERO_ESSAI` (3,50 € HT,
  créé par Julien dans Stripe) par `poserRemiseUneFois` : Stripe REMPLACE la liste `discounts`, donc les remises en
  place sont reprises (`discounts[i][discount]`), et un coupon déjà présent n'est pas reposé ; un échec prévient Julien
  avec le geste à faire. Au passage en Pro, l'abonnement du numéro s'arrête SANS avoir seulement si le coupon figure sur
  la facture payée (`couponSurFacture`, la facture passée par le webhook) : « une fois », il quitte l'abonnement après
  elle, donc seule la facture le prouve. Sinon (variable vide, numéro payé avant l'essai, facture illisible), l'avoir au
  prorata reste : dans le doute, le client garde son remboursement. ⚠️ Le droit au numéro lit l'essai
  (`offreQuiInclutLeNumero`), l'alerte d'un impayé non (`inclusDansLOffre`, la grille brute) : elle dit ce que fera la
  suspension, dont la couverture SQL (`OFFRES_NUMERO_INCLUS`) compte un Pro en essai.
  🔴 **L'essai écourté** (révision du Crédit WhatsApp du 2026-11-04, `demarrerProMaintenant`, `src/stripe/gestion-pro.ts`,
  `POST /tenants/:tenantId/offre/pro/demarrer`, un administrateur sous le plafond coûteux) : l'abonnement est relu chez
  Stripe (plus en essai : rien ne part, 409 `pas_en_essai`), puis `trial_end=now` en `error_if_incomplete` (un refus de
  paiement rend 402 `paiement_refuse` et laisse l'essai tel quel ; une authentification demandée par la banque aussi),
  sans prorata, hors session, une clé d'idempotence par demande et un verrou court de 60 s par espace contre le double
  clic. Une résiliation programmée en base refuse avant tout (409 `resiliation_programmee`, ni verrou ni appel chez
  Stripe) ; une issue INCONNUE chez Stripe (panne passagère, délai dépassé : 503) GARDE le verrou, qui échoit seul, pour
  qu'un second clic ne relise pas un abonnement encore en essai pendant que le prélèvement court. La facture de la
  période est relue dépliée (`expand[]=latest_invoice`) : la réponse dit `paye` vrai pour une facture `paid` seulement ;
  un prélèvement différé (SEPA) arrête l'essai sans être encaissé, `paye` faux, et la console ne l'annonce pas comme
  fait. La fin d'essai est notée tout de suite (`noterFinEssai`, seulement vers plus tôt et sur un essai en cours), le
  webhook la réécrit : il recopie `trial_end` quel que soit le statut, et une fin d'essai déjà passée ne recule plus
  (`modifier`, et `enregistrer` avec la même garde), pour qu'un avis en retard ne rouvre pas l'essai. La session et la
  facture à 0 € d'un essai, qui ne disent pas sa fin, en portent une PROVISOIRE (maintenant plus les jours de la marque
  `essai`, ou la fin de la facture) qui ne remplit qu'un vide ; la création de l'abonnement écrit l'exacte. Sans elle,
  un essai enregistré avant la création de son abonnement était lu « payé dès le départ ». La console porte le geste
  dans le bloc de l'abonnement Pro seulement (`DemarrerPro`), confirmé avec la fin de l'essai aujourd'hui et le prix de
  la formule : l'option Crédit WhatsApp se prend dès le début de l'essai, plus rien ne démarre la formule pour elle.
  🔴 La facture de l'écourtement est une
  `subscription_update`, le motif du prorata d'un siège, mais du plein prix et sans aucune ligne de prorata : une
  `subscription_update` ne compte comme période payée que si TOUTES ses lignes portent
  `parent.subscription_item_details.proration = false`. Non nulle, elle arrête alors le numéro payé à part et compte pour
  nos publicités, comme une première facture de cycle ; une ligne de prorata, une ligne d'un autre parent ou aucune ligne
  lue la laissent exclue des deux. ⚠️ Avec un code promo à 100 %, elle vaut 0 sans être de cycle, et le numéro payé à
  part n'est pas arrêté : à la main (le 0 € reste réservé au cycle, pour qu'une mise à jour à 0 € pendant l'essai
  n'arrête rien).
  ⚠️ **Retour arrière** : une image antérieure à la livraison 6 ignore la métadonnée `essai`. Un essai en cours
  n'y arrêterait plus l'abonnement du numéro payé à part au premier paiement (le client paierait les deux), et une
  session d'essai ouverte avant et payée après arrêterait le numéro dès le début de l'essai. Avant un retour arrière,
  compter les essais en cours (`select count(*) from abonnements_offre where essai_fin_le > now()`) et, s'il y en a,
  arrêter ces numéros à la main à leur premier paiement.
  🔴 **Les sièges du Pro** (spec offres v2, livraison 7, `src/stripe/sieges.ts`, migration 0244 `abonnements_offre.sieges`) :
  la limite d'utilisateurs du Pro vaut 3 plus les sièges payés, posée dans `droitsDe` SEULEMENT (lue par l'invitation,
  `verifierPlaceMembre`, ET par le gel, `creerGelMembres` : un membre payé n'est jamais gelé). L'invitation lit l'offre SANS
  cache (`offresSansCache`, `src/index.ts`) : celle qui suit l'achat peut tomber sur une autre copie ; le gel garde le cache
  (30 s au plus de retard sur une autre copie). Le refus d'une invitation garde le code `plan_limit_reached` et ajoute
  `siege: { cible, periodicite, prixHtCentimes }` seulement si un siège la ferait passer : les sièges en vente
  (`STRIPE_PRIX_SIEGE_MOIS` et `_AN`, ensemble), une INVITATION (pas une réactivation), exactement à la limite, et ni un
  administrateur de trop (refusé d'abord) ni une adresse déjà membre (le doublon est vérifié avant la limite). La console
  propose alors l'achat et tait le bandeau. L'achat (`POST /tenants/:tenantId/offre/sieges`, `{ depuis, cible }`, un siège à
  la fois) relit l'abonnement chez Stripe, refuse un état de départ périmé (409 `sieges_changes` : un « Ajouter » ne devient
  jamais un retrait), recoupe le prix (`PRIX_SIEGE_HT_CENTIMES`, formule du Pro), puis change UNE ligne avec
  `always_invoice` et `pending_if_incomplete` : rien ne change tant que le prorata n'est pas payé (402
  `paiement_siege_incomplet` avec la facture ; réglée plus tard, Stripe applique le changement et le webhook le relit).
  La clé d'idempotence porte l'état de départ (`siege-<abonnement>-<actuel>-<cible>-<dernière facture>`), une même
  modification encore en vol rend 409 `sieges_en_cours`, et la base note ce que Stripe RELIT après la modification. Seul un
  espace EN Pro achète (une Entreprise qui garde un Pro vivant, non). Le webhook relit les sièges chez Stripe à chaque
  `customer.subscription.updated` (jamais dans la charge, qui peut être plus ancienne) ; un refus durable de Stripe (4xx,
  réponse illisible) est journalisé et alerté sans bloquer la mise à jour du Pro, une panne passagère le fait rejouer. Un
  `invoice.payment_failed` de `billing_reason = subscription_update` (un prorata refusé) ne met pas le Pro en retard, et un
  `invoice.paid` de ce motif n'est jamais le premier paiement de l'essai, sauf l'essai écourté, reconnu à ses lignes sans
  prorata (plus haut). Un retrait se fait sans prorata ni remboursement,
  refusé tant que les membres actifs dépassent 3 plus la cible ; une ligne de siège posée à la main chez Stripe (deux
  lignes, ou l'autre formule) est refusée en 409 `sieges_a_regler`.
  ⚠️ **Les lignes de siège se reconnaissent à leur PRIX** (`STRIPE_PRIX_SIEGE_*`) : changer ces identifiants sans migrer les
  lignes existantes ferait noter 0 siège au prochain événement (des membres payés gelés) et créerait une seconde ligne au
  prochain achat. Un nouveau tarif se fait en passant chaque abonnement au nouveau prix chez Stripe AVANT de changer
  `.env.prod`. ⚠️ **Retour arrière des sièges** : une image antérieure à la livraison 7 ignore `sieges` et gèlerait les
  membres payés ; compter d'abord `select count(*) from abonnements_offre where sieges > 0 and fini_le is null`.
  🔴 **Les packs de contacts du Pro** (décision de Julien du 2026-11-24, `src/stripe/packs-contacts.ts`, migration 0321
  `abonnements_offre.packs_contacts`) : la même mécanique que les sièges, sur deux autres prix (`STRIPE_PRIX_PACK_CONTACTS_MOIS`
  et `_AN`, ensemble ; `PRIX_PACK_CONTACTS_HT_CENTIMES`, 20 € par mois, 240 € par an), une autre route
  (`POST /tenants/:tenantId/offre/packs-contacts`), une autre clé d'idempotence (`pack-contacts-…`) et d'autres causes
  (`packs_contacts_*`, `paiement_pack_contacts_incomplet`). La limite de contacts du Pro vaut 1 000 plus 1 000 par pack, dans
  `droitsDe` SEULEMENT ; la porte de l'espace plein (`inconnusRefuses`) relit les packs EN BASE dans sa requête, pour qu'un
  pack acheté sur une copie vaille tout de suite à la réception ; les créations, elles, lisent l'offre en cache (30 s au
  plus sur une autre copie, comme les sièges). 🔴 Les deux prix se posent APRÈS le déploiement de l'API ET des workers
  qui portent les packs : un ancien code lirait un Pro qui en a payé à 1 000 et refuserait ses entrants. Un retrait est refusé (409 `contacts_en_trop`) tant que les
  contacts comptés (`PgOffresStore.usage`) dépassent 1 000 plus 1 000 fois la cible : rien n'est jamais effacé pour faire
  de la place. Le tarif réel du Pro (`tarifDuPro`) met les lignes de pack à part, comme celles des sièges. Les mêmes
  avertissements valent : les lignes de pack se reconnaissent à leur prix, et une image antérieure ignore les packs (elle
  refuserait les créations et les entrants d'un Pro qui en a payé : compter `packs_contacts > 0 and fini_le is null`).
  🔴 **Les packs de contacts du Business** (décisions de Julien du 2026-11-26, `src/stripe/packs-business.ts`, migration 0329
  `packs_contacts_business`, magasin `src/offres/packs-business.pg.ts`) : le Business est facturé hors Stripe, ses packs
  prennent donc un ABONNEMENT À PART, sur le modèle de l'option Ligne de crédit, au seul prix MENSUEL du pack
  (`STRIPE_PRIX_PACK_CONTACTS_MOIS`), marqué `produit: packs_contacts_business` (session et abonnement) ; sa quantité est
  le nombre de packs, et une seule vivante par espace (index partiel). La même route que le Pro
  (`changerPacksContactsDeLOffre` choisit le chemin sur l'offre relue SANS cache) : sans abonnement vivant, le premier pack
  rend l'adresse d'une session Checkout (verrou court, sessions ouvertes des packs expirées, prix relu chez Stripe, codes
  promo fermés), et seul le webhook signé l'enregistre ; ensuite, un pack à la fois change la quantité (le prorata facturé
  et appliqué seulement payé, la clé `pack-business-…`), et le retrait du dernier résilie l'abonnement, sans avoir. La
  limite vaut la limite de `/ops` (ou les 5 000 de la grille) plus 1 000 par pack vivant (en retard compris), dans
  `droitsDe` SEULEMENT, lue par `PgOffresStore.offreDe` (`OffreEspace.business`) et relue EN BASE par la porte. Le webhook
  (`traiterPacks`, aiguillé sur la marque avant le numéro) relit les packs chez Stripe à chaque événement et vide le cache
  de l'offre à chaque écriture. 🔴 **La fin de droit** (`finDeDroitPacks`) : quand l'espace n'est plus en Business (retiré
  dans `/ops`, ou l'Entreprise posée à sa place, geste `finDeDroitPacks` de `jouerLesGestes`), l'abonnement est résilié
  chez Stripe sans remboursement, relu au besoin, et noté fini (`fin_de_droit`) ; des packs payés alors que l'espace
  n'est plus en Business le sont aussi, l'équipe décidant du remboursement. Une résiliation que Stripe ne confirme pas se
  dit sur Telegram, et un paiement suivant sur l'abonnement fini chez nous le redit. La suppression d'un espace liste
  l'abonnement des packs parmi ceux à résilier à la main. Les alertes de contacts du Business et l'e-mail de son espace
  plein proposent le pack (`limite_contacts_business_pack_*`, `espace_plein_entrant_business`) quand les packs sont en
  vente, l'Entreprise sinon. ⚠️ **Retour arrière** : une image antérieure ignore les packs du Business (elle refuserait
  les entrants d'un Business qui en a payé, et laisserait ses packs facturés au retrait du Business) : compter
  `select count(*) from packs_contacts_business where fini_le is null`.
  ⚠️ **Le compte Stripe est partagé avec d'autres activités** : tout code promo actif sans restriction de produit
  s'applique au Pro, au numéro fourni, et à la recharge, qui crédite le montant AVANT remise. Restreindre chaque code à ses produits se
  fait chez Stripe.
  🔴 Chaque écriture vide le cache de l'offre de la copie qui reçoit ; les autres copies suivent en 30 s au plus.
- 🔴 **Une offre illisible laisse tout passer** : `OffresEnCache` rend alors les droits de l'Entreprise, sans les
  garder, et journalise `offre_illisible`. Une panne de la lecture ne coupe ni l'Inbox ni les envois d'un client.
- 🔴 **Le gel au retour en Base se pose aux points d'exécution, et n'écrit rien** (livraison B2a, spec § 7) : tout revient
  au réabonnement. Cinq points, chacun unique dans le dépôt :
  - les démarrages de parcours (`creerLancements`, colonne `horsOffre` de `POLITIQUE_DE_LANCEMENT`) : sans `scenarios`,
    refus (`REFUS_SCENARIOS_HORS_OFFRE`) de tout démarrage d'un scénario du client, sauf les automations, le répondeur
    agent IA et les sauts « Aller à » d'un parcours en cours ;
  - le déclencheur (`runAutomations`, `permisesParLOffre`) : sous une limite d'automations, seules les plus anciennes du
    client tirent (`PgAutomationStore.plusAnciennes`, la population de `verifierPlaceAutomation`) ; chaîne, publicité
    et widget selon leur fonction (`chaines`, `publicites`, et `scenarios` pour le widget, qui démarre un scénario du
    client) ;
  - qui répond (`sousLOffre`, `src/repondeur/mode.ts`) : sans `agent_meta` l'agent de Meta se lit éteint, sans
    `scenarios` le scénario répondeur se lit absent ; lu par le contrôle du fil (sa seule lecture des réglages,
    `reglagesDe`), `mbaActifPour`, `modesParTenant` (l'offre dans la même requête) et `lireRepondeur` ;
    `choisirRepondeur` refuse ces deux modes hors offre (402, `refusFonction`) ;
  - les membres en trop (`creerGelMembres`, `limiteDepassee`, `PgUserStore.rangMembre`), en Base et en Pro SEULEMENT
    (en Entreprise, une limite posée depuis `/ops` ne bloque que les invitations) : administrateurs d'abord, du plus
    ancien au plus récent, puis les autres ; `requireAuth` refuse en 402 `plan_limit_reached` avec `acces: 'suspendu'`
    sur TOUTE requête (la console affiche alors une page, avec « Réessayer »), comme la garde des jetons de Claude
    (`AccesOauthResolu.horsOffre`, jamais un 401 qui relancerait la connexion) et celle du lien de connexion du numéro
    (`makeRequireAdminOuLien`) ; le changement d'espace ne propose pas un espace où le compte est en trop ;
  - les outils de Claude (`OutilMcp.fonction`, requise) : hors offre, l'outil reste listé et `traiterMessage` refuse avec
    la phrase et le lien de l'offre avant de l'exécuter.

  Autour de ces cinq points, ce qui ne doit pas les contourner : le routage d'une publicité lit la pub absente sans
  `publicites` (`processRoutagePub` : aucune reprise du fil chez Meta) ; les outils « Envoyer un bloc » et « Lancer un
  scénario » des deux agents (`src/agent/gestes-envoi.ts`, `src/mba/gestes-envoi.ts`) refusent sans `scenarios` avant
  tout geste, et avant l'attente de fin de tour de l'agent de Meta, avec `INDISPONIBLE_POUR_LE_MODELE` (une phrase
  qu'un agent peut redire au contact : ni offre, ni prix) ; et ce qui CHOISIRAIT un scénario hors offre est refusé à
  la création en 402 `plan_feature_unavailable` : un widget au devenir « scénario » (`src/widgets/gestion.ts`, un widget
  d'avant reste modifiable), une campagne ou un étage à scénario, un `POST /v1/sends` vers un scénario ou un bloc
  (avant le compteur d'usage et la clé d'idempotence). L'ancienne forme du réglage du répondeur passe par
  `choixDeLAncienneFormeSousLOffre`.
- 🔴 **Les coûts suivent l'offre** (livraison C) :
  - la commission (voir « Qui paie quoi ») ; le coût de la recherche dans la connaissance entre dans le coût du tour,
    donc aussi dans le budget par conversation de l'agent (`budgetMicroEur`, les trois contrôles de `boucler` et de
    `run-turn`) : son défaut passe de 30 000 à 70 000 micro-euros (migration 0222, qui relève aussi les agents restés au
    défaut), la place d'avant pour le modèle plus les 12 appels d'outils permis par défaut, tous en recherche, en Base
    (`tests/migration-0222.test.ts` le chiffre) ;
  - l'analyse des conversations ne part pas hors de l'offre : `claimForAnalysis` lit l'offre en SQL (`offre_de_l_espace`,
    une fois par conversation réclamée) et passe en `hors_offre`, au lieu de `queued`, la conversation d'un espace dont
    l'offre n'ouvre pas la fonction `analyse` (`OFFRES_SANS_ANALYSE`, lu dans la grille : la Base et le Pro). Un
    nouveau message, entrant ou sortant, la remet en `pending` comme `done` et `failed` ; passer en Entreprise n'analyse
    donc jamais le passé en rafale. Les déclencheurs d'automation nés d'une analyse (`DECLENCHEURS_D_ANALYSE`,
    `src/http/automations.ts`) se refusent en 402 à la création sans cette fonction ; un PATCH qui garde le déclencheur
    d'une automation existante passe (un espace descendu de l'Entreprise) ;
  - la conservation (`retentionEffective`, `src/inbox/retention.ts`, et en SQL `dureeConservationSql`, le MÊME texte lu
    par la purge `purgeConversationsOlderThan`, qui MATÉRIALISE une durée par espace, et par `hors_retention` des coûts de
    la synthèse) : en Base, 30 jours (la grille, ou le réglage de l'espace s'il est plus court), mais seulement une fois
    passés
    `GRACE_RETOUR_BASE_JOURS` (30) après l'entrée en Base, `BASE_DEPUIS_SQL` : la création de l'espace, la fin de son
    dernier Pro, ou sa sortie de l'Entreprise (`tenants.entreprise_quittee_le`, migration 0221, posée par
    `PgOffresStore.ecrireEntreprise` au seul passage de l'Entreprise à la Base). Avant, et hors Base, la règle d'avant :
    le réglage de l'espace, sinon le défaut. Changer d'offre ne purge donc jamais sur le coup. L'écran de synthèse
    (`conversation-stats.pg.ts`) lit la même règle. Le levier d'urgence (`CONVERSATION_RETENTION_DAYS=0`) gagne sur tout.

🔴 **LE RÔLE ADMIN SE POSE AU MONTAGE, ET `forbidNonAdmin` NE VIT QUE LÀ OÙ UN AGENT PASSE LA GARDE** (lot 3 de
l'audit ponytail, 2026-09-26). Un module monté sur `g.admin` (`[requireAuth, makeRequireRole(['admin'])]`)
refuse un agent ou un manager AVANT le handler, avec le même 403 que `forbidNonAdmin`
(`{ error: 'action réservée aux administrateurs' }`) : un second refus dans ses handlers ne pouvait jamais
répondre, il a été retiré. Les modules montés sur `g.auth` (leur LECTURE est ouverte à un agent) gardent
`forbidNonAdmin` sur leurs écritures, et c'est alors leur SEULE barrière de rôle. Deux modules admin gardent
délibérément les deux : `mbaAssistant` (décision écrite dans `src/server.ts`) et `contacts`, dont les lectures
de conformité sont composées sur `g.admin` : tant que ce n'est pas corrigé, retirer ses refus d'écriture ferait
dépendre la purge et l'action en masse de cette composition.

⚠️ **LA BARRIÈRE D'UN MODULE ADMIN TIENT DONC À UN MOT DU REGISTRE** (`g.admin` dans son entrée). Le remplacer
par `g.auth` ne casse ni le typecheck ni un test de module monté avec une garde ouverte. `tests/role-admin.test.ts`
le voit, sur le serveur construit : chaque route qui a perdu son `forbidNonAdmin` refuse un agent et un manager
(403, même corps, handler jamais atteint), un admin l'atteint, et dans l'autre sens les écritures des modules
`g.auth` refusent toujours un agent DANS le handler.

🔴 **LES EN-TÊTES DE SÉCURITÉ SONT ENFORÇANTS DES DEUX CÔTÉS** (API depuis le 2026-09-10, CSP de la console depuis
le 2026-11-03). La surface de l'API est petite et connue (du JSON, deux redirections, des images, deux pages HTML
d'erreur de lien) : sa CSP est donc fermée, `default-src 'none'`, et elle vit dans `src/http/entetes-securite.ts`. La
console est une application Next entière avec le SDK Meta et Google Sign-In : sa CSP (`web/next.config.mjs`) est
d'abord restée en Report-Only, le temps de lire ce que les vrais navigateurs signalaient (les appels du SDK Meta vers
`www.facebook.com` et `connect.facebook.net` pendant la connexion d'un numéro, invisibles des e2e), puis bloque.
`tests/web-csp-media.test.ts` tient le mode, ces deux hôtes et `media-src`. ⚠️ Elle garde `script-src 'unsafe-inline'`
(Next injecte ses scripts ; les nonces imposeraient le rendu à la demande de chaque page sur Vercel) et
`img-src https:`. Les quatre autres en-têtes (anti-frame, `nosniff`, référent, capacités) sont enforçants des deux
côtés.

🔴 **LA CSP DE LA CONSOLE AUTORISE L'ORIGINE DE L'API QU'ELLE APPELLE, lue au build** : `connect-src` reçoit
l'origine de `NEXT_PUBLIC_API_URL` quand elle est absolue (Vercel : `https://api.messagingme.app`), comme `BASE`
dans `web/lib/http.ts` ; sans elle (console du VPS), `'self'` couvre le rewrite `/api/backend`. Trois contrôles la
tiennent : chaque e2e échoue si une page viole la politique (`web/e2e/aide/test.ts`, une fixture automatique,
imposée à tous les specs par `tests/e2e-garde-csp.test.ts`), et la CI front joue la suite dans la topologie livrée
(`E2E_TOPOLOGIE=vercel` : API absolue sur une autre origine, `web/playwright.config.ts`) ;
`web/scripts/verifier-base-api.mjs` vérifie que le build de production scelle l'adresse ET que sa CSP autorise son
origine. ⚠️ Playwright ne vérifie pas le CORS d'une réponse interceptée : celui-là ne tient qu'à `CORS_ORIGINS`.

🔴 **CE QUE LES VRAIS NAVIGATEURS SIGNALENT SE LIT DANS `csp_rapports`** (migration 0236). Les e2e ne voient que ce
qu'ils dessinent et simulent les tiers (SDK Meta, Google Sign-In) : seuls les navigateurs des clients disent ce qu'une
vraie session charge. La directive `report-uri` de `web/next.config.mjs` les envoie au collecteur, sur la même base que
`BASE` (`https://api.messagingme.app/csp-rapports` sur Vercel, vérifiée au caractère près par
`web/scripts/verifier-base-api.mjs` : le navigateur ne suit aucune redirection ; `/api/backend/csp-rapports` sur le VPS).
Ils postent à `POST /csp-rapports` (`src/http/csp-rapports.ts`, classe `anonyme`), qui répond 204
sans corps à tout corps lu (413 au-delà de 32 Ko, 415 pour un autre type) et ne retient (`src/csp/rapports.ts`) que les
rapports d'une page de nos origines (`CORS_ORIGINS`, `APP_URL` et la console du VPS, `src/index.ts`), d'une règle de la
liste fermée `DIRECTIVES_CSP`, réduits à la règle, l'ORIGINE bloquée (ou son mot-clé), le CHEMIN de la page sans
requête et identifiants masqués, et la disposition : rien de personnel. Une ligne par combinaison, avec un compteur ;
la table s'arrête à `MAX_LIGNES_CSP` combinaisons (`src/csp/store.pg.ts`), et un plafond de débit global compté par
rapport borne l'écriture. Depuis le blocage (2026-11-03), plus aucune politique d'observation n'est servie : toute ligne
dont `dernier_vu` est postérieur est quelque chose que la politique a réellement bloqué (ou une extension du navigateur,
ou un faux rapport), à lire après tout tiers ajouté à la console. ⚠️ Se fier à `dernier_vu`, pas à la seule
disposition : un navigateur qui ne l'envoie pas (WebKit, à notre connaissance) est rangé en `report`.
⚠️ **Elle se lit en lecture seule, et deux signes rendent la lecture invalide** : n'importe
qui peut poster un faux rapport déclarant une page de la console, donc une table PLEINE (`MAX_LIGNES_CSP` lignes) ou des
`premier_vu` tous en rafale disent du bruit, pas la console (vider et réobserver) ; et le plafond atteint fait lire sans
écrire, donc un trou dans les dates n'est pas une absence de violation.

⚠️ **`Referrer-Policy: no-referrer` sur l'API ferme une fuite RÉELLE**, la seule de cette liste :
`/r/<code>/<jeton>` identifie un destinataire, et un référent le livrerait au site de destination.

⚠️ **HSTS n'est pas posé par le code** : Cloudflare le pose devant l'API (`max-age` 6 mois, sans
`includeSubDomains` ni `preload`), Vercel devant la console. Le reposer dans le code créerait une seconde
source pour une valeur unique, et c'est le plus court des deux `max-age` qui gagnerait sans qu'on le sache.

🔴 **LE CONTENEUR TOURNE EN `node` (uid 1000), PAS EN ROOT** (2026-09-10). Ce qui le rend tenable est
vérifié et non supposé : l'application n'écrit RIEN sur disque à l'exécution et le compose ne monte aucun
volume. Le jour où un chemin écrira quelque chose, il lui faudra un répertoire possédé par `node`, et le
conteneur le dira en refusant de démarrer plutôt qu'en silence. La CI le vérifie à chaque exécution, pour l'image de
l'API comme pour celle de la console (`mba-web`), et ce contrôle bloque.

🔴 **LES CONTRÔLES DE SÉCURITÉ DE LA CI : CE QUI BLOQUE, ET L'EXCEPTION DATÉE** (job `securite` de `ci.yml`, et
`codeql.yml`). Un contrôle ne bloque que sur un périmètre qu'on sait tenir ; le reste laisse une trace datée, lue à
chaque lot qui touche aux dépendances.
- **Bloquent** : les failles hautes et critiques des dépendances de PRODUCTION de l'API et de la console
  (`scripts/audit-production.ts`, une étape par dossier), les failles critiques avec correctif des images de l'API et
  de la console (trivy épinglé par empreinte), et l'uid des deux images.
- **Laissent une trace** : gitleaks, semgrep, l'audit complet (développement compris), les failles hautes des images,
  et CodeQL (`security-extended`, alertes dans l'onglet Security de GitHub), chaque nuit et après chaque déploiement
  réussi, plus à chaque push (`.github/workflows/codeql.yml`). ⚠️ `workflow_run` désigne le déploiement par son NOM :
  renommer « Deploiement Scaleway (API et workers) » la ferait taire sans erreur (`tests/ci-decoupage.test.ts`).
  La CI front joue la topologie `vercel` en deux moitiés (`--shard`), avec le cache de compilation de Next
  (`.github/workflows/ci-web.yml`, dont les commentaires portent les raisons et les mesures).
- **Une faille sans correctif accessible** (une version majeure à franchir, un paquet embarqué par un autre) s'inscrit
  dans `scripts/audit-exceptions.json` : l'identifiant GHSA de l'avis, le dossier, le paquet, la raison (pourquoi elle
  n'est pas exploitable chez nous) et une échéance, deux mois au plus. Passé ce jour, l'avis bloque de nouveau : on
  corrige, ou on renouvelle l'exception en relisant sa raison. Une exception qui ne sert plus est signalée à chaque
  passage, à retirer. `tests/audit-production.test.ts` tient la règle et vérifie que les étapes bloquantes n'ont pas
  de `continue-on-error`.
- **Une faille d'une IMAGE sans correctif accessible** (un paquet que l'image de base embarque, comme le npm de
  `node:22-alpine`) s'inscrit dans `.trivyignore`, au même régime : sa raison sur la ligne juste au-dessus, son échéance
  en `exp:` (deux mois au plus), que trivy applique lui-même. Seules les deux étapes bloquantes le lisent
  (`--ignorefile`) : la trace montre encore la faille excusée. Trivy ne signale pas une entrée devenue inutile : la
  retirer quand l'image de base est corrigée. Le même test tient l'échéance et la raison de chaque entrée.
- **Un rapport illisible** (registre de npm injoignable) bloque aussi : relancer, comme un `toomanyrequests`.
- **Un avis paraît sans aucun commit** : le job rougit entre deux runs, sur tous les lots à la fois. Le rouge se lit par
  l'avis qu'il cite, pas par le dernier commit. Quand une version corrigée entre dans la plage du paquet qui la tire, elle
  se pose dans le verrou SEUL : `npm update <paquet> --package-lock-only`, dans un dossier qui ne contient que
  `package.json` et le verrou (jamais dans une copie dont `node_modules` est partagé, que la commande réécrirait). Puis
  `npx tsx scripts/audit-production.ts <dossier>` rend BLOQUANT sur l'ancien verrou et OK sur le nouveau.

🔴 **AUCUNE SESSION D'ADMIN SANS SECOND FACTEUR DANS UN ESPACE QUI L'EXIGE, SAUF PAR GOOGLE** (plan
`docs/superpowers/plans/2026-09-25-mfa-admins.md`, puis le réglage par espace du 2026-10-13). Après le mot de passe,
`apresLeMotDePasse` (`src/auth/routes.ts`) décide avant tout accès : une identité qui a un facteur actif reçoit
`{ mfaToken }`, quel que soit son rôle ou le réglage ; une identité qui a un compte `admin` actif dans un espace dont
`tenants.second_facteur_admins` est vrai (migration 0230, faux par défaut et pour les espaces existants), et aucun
facteur, reçoit `{ enrolToken }` ; les autres reçoivent la suite d'avant (session si un espace, jeton de choix sinon).
Cette règle s'écrit UNE fois (`facteurExigeSql`, `src/auth/facteur-exige.ts`), lue par `findIdentity` (`facteurExige`)
et par l'état du facteur (`obligatoire`), que lisent l'inscription, l'invitation et Mon compte. Le réglage se pose dans
Compte & équipe (`GET` et `PUT /tenants/:tenantId/second-facteur`, module `admin`, tracé au journal). Ce qui
AFFAIBLIT l'espace redemande le mot de passe de l'admin qui le fait (`motDePasseConfirme`, `src/http/users.ts`) :
décocher l'exigence, réinitialiser le facteur d'un autre membre ; 403 sans lui ou faux, 409 pour un compte sans mot de
passe, cinq essais par minute et par compte. Mon compte refuse
de retirer le facteur d'un admin d'un espace qui l'exige et d'une adresse de `OPS_EMAILS` (`raison` : `espace` ou
`exploitation`). La connexion, l'inscription (elle crée un admin d'un espace qui n'exige rien, donc rend la session) et
l'invitation acceptée passent toutes par là ; `/auth/google` non, par décision de Julien,
SAUF pour une connexion d'exploitation (`ops: true`), où Google prouve l'adresse et jamais le second facteur.
Les deux jetons d'étape suivent le modèle du jeton de choix : un `kind` à eux, la liste SIGNÉE des comptes, ni
`tenantId` ni `role` à la racine, et `verifySession` refuse tout jeton qui porte un `kind`. ⚠️ **AUCUN
INTERRUPTEUR** : ni drapeau ni variable ne saute l'étape, et un magasin du second facteur absent FERME (503 sur
l'étape, donc aucune session d'admin), il n'ouvre jamais. Les tests passent par le vrai parcours (`tests/mfa.ts`).

🔴 **LE MOT DE PASSE SE LIT LÀ OÙ IL S'ÉCRIT : SUR L'IDENTITÉ.** `getPasswordHash` (l'ancien mot de passe vérifié
au changement) lit `identities`, comme la connexion ; `users.password_hash` n'est qu'une copie de transition. Et
l'inscription d'une adresse déjà connue exige son mot de passe (`motDePasseDeLAdresse`, 409 sinon, et pour une
identité sans mot de passe). Sans ces deux gardes, s'inscrire avec l'adresse d'un autre puis changer « son » mot de
passe ouvrait tous ses espaces (fermé le 2026-09-26).

🔴 **CHANGER D'ESPACE REJOUE LE CHOIX DE LA CONNEXION, SANS NOUVELLE PREUVE, ET SANS PROLONGER LA SESSION** (RC3,
2026-10-06, `src/http/espaces.ts`, monté avec `/me` sur la garde `g.auth`). `GET /tenants/:tenantId/espaces` rend les
comptes de l'identité de la SESSION (son adresse par `getSessionUser`, puis `getByEmail`, sans les comptes révoqués
comme `/auth/google`), moins ceux que `makeRequireAuth` refuserait (relus par le même `getUserState` : compte révoqué,
espace suspendu, membre en trop de l'offre), chacun avec `actuel`. `POST /tenants/:tenantId/changer-espace` `{ tenantId }` signe une session pour
le compte de l'identité dans la cible, avec SON rôle, et rend la forme de `suiteDeConnexion`. Trois règles la tiennent :
une cible hors de cette liste rend **404, jamais 403** (qui confirmerait qu'un espace existe) ; la session neuve garde
**l'échéance (`exp`) du jeton présenté** (`echeanceSession`, puis `signSession` avec un instant absolu), sinon deux
bascules par jour prolongeraient une session sans jamais repasser par une preuve ; une **session d'observation**
(`/ops`) est refusée (403), elle ouvrirait les autres espaces de l'identité observée, et sa liste est vide. Aucune
preuve n'est redemandée, par décision de Julien : la connexion propose déjà ces espaces-là avec cette preuve-là.
⚠️ Un espace suspendu n'est ni listé ni ouvert : la session neuve y serait refusée dès son premier appel, et la
personne ne pourrait même plus relire la liste pour revenir. La connexion, elle, le propose encore au choix.
⚠️ **CE QUE LA BASCULE CHANGE POUR UN JETON VOLÉ** : « la même preuve que la connexion » vaut pour un mot de passe, pas pour un
jeton. Avant RC3, un jeton de session (lisible par tout script de la page, il vit dans `localStorage`) n'ouvrait que SON
espace ; il ouvre désormais tous les espaces de son adresse, admin compris, jusqu'à son échéance, que la bascule ne
prolonge pas. C'est la conséquence assumée de la décision « sans nouvelle preuve ». La seule trace d'une bascule est la
dernière connexion du compte cible (`markLogin`).

⚠️ **LE FACTEUR EST SUR L'IDENTITÉ, PAS SUR LE COMPTE** (`identities`, comme le mot de passe) : une personne
admin dans deux espaces s'enrôle une fois. D'où la réinitialisation en deux portes : un admin d'espace
(`DELETE /tenants/:tenantId/users/:userId/mfa`) ne peut pas toucher une identité qui a un compte ailleurs (409),
ce cas passe par l'exploitation (`POST /ops/mfa/reinitialiser`, note obligatoire).

🔴 **LES ÉCHECS SE COMPTENT EN BASE** (`identities.mfa_echecs`, 0184). Chaque série de 5 codes faux consécutifs bloque le
code de l'application pour une durée qui double (15 min, 30 min, ... 24 h au plus) ; un succès remet le compteur à zéro.
Pendant un blocage, un code de secours reste accepté (80 bits ne se devinent pas) : c'est la porte du vrai titulaire. Le
plafond de 5 essais par minute, en mémoire, reste en plus. L'enrôlement volontaire depuis Mon compte exige le mot de passe
(403 s'il est faux, jamais 401, qui ferait perdre la session à la console), et les jetons d'étape ne portent pas les noms
d'espaces, relus après le code.

🔴 **LE SECRET EST CHIFFRÉ, LES CODES DE SECOURS SONT HACHÉS, ET LES DEUX CONSOMMATIONS SONT ATOMIQUES.** Le
secret TOTP (et celui d'un enrôlement en cours) passe par `encryptSecret` avec `ENCRYPTION_KEY`. Les dix codes de
secours (80 bits chacun) ne sont stockés qu'en SHA-256 : un hachage lent n'ajoute rien à 80 bits tirés au hasard,
et un hachage déterministe permet de consommer un code par UN `update ... where utilise_le is null returning`.
L'anti-rejeu TOTP tient de la même façon : le pas accepté s'écrit par un `update` conditionnel
(`mfa_dernier_pas < $2`), et seul ce qui a écrit est accepté. Un code faux, rejoué ou hors fenêtre rend le MÊME
401 ; au-delà de cinq essais par minute et par identité, 429. `mfa.echec` s'écrit au journal sans le code, et
sans être attendu sur le chemin de réponse.

🔴 **LE MINIMUM DU MOT DE PASSE EST DE 8 CARACTÈRES, SANS RÈGLE DE COMPOSITION** (décision de Julien du 2026-11-11 ; il
a été de 12 du 2026-09-10 à cette date), et il ne
mord que sur les quatre chemins qui en CHOISISSENT un. `/auth/login` compare un hash et ne regarde jamais
la longueur : un compte existant continue de se connecter, et ne rencontre la règle qu'au prochain
changement. Le serveur et les quatre écrans la lisent au même endroit (`web/lib/partage/mot-de-passe.ts`) :
elle était écrite huit fois, et quatre copies ont dérivé le jour même du changement.

🔴 **L'OAUTH DEVANT `/mcp`** (migration 0204, spec `docs/superpowers/specs/2026-10-03-oauth-mcp-design.md`). Claude
Code et claude.ai se connectent à `/mcp` sans clé : la personne clique « Authenticate », prouve qui elle est,
clique « Autoriser » dans un espace où elle est admin, et Claude reçoit un jeton. Les clés d'API ne changent pas.
- **La surface publique** (`src/http/oauth.ts`, classe `anonyme`) : `GET /.well-known/oauth-protected-resource`
  et `.../oauth-protected-resource/mcp` (RFC 9728), `GET /.well-known/oauth-authorization-server` (RFC 8414),
  `GET /oauth/authorize` (302 vers `<APP_URL>/autoriser?demande=<jeton signé>`), `POST /oauth/token`,
  `POST /oauth/revoke` (toujours 200), `POST /oauth/consentement/demande`, `.../google` et `.../autoriser`. La
  console (`src/http/oauth-consentement.ts`, classe `tenant`, `g.admin`) : `POST /tenants/:tenantId/oauth/autoriser`
  (le même clic avec la session), `GET /tenants/:tenantId/oauth/autorisations` et `DELETE .../:id` (404 si inconnue,
  d'un autre espace ou déjà révoquée ; `oauth.revoque` au journal).
- 🔴 **TOUT SE DÉRIVE DE `PUBLIC_API_URL`, JAMAIS DE `Host`** (`src/oauth/metadonnees.ts`) : l'émetteur, la
  ressource (`<PUBLIC_API_URL>/mcp`) et chaque adresse annoncée. Le client compare l'adresse qu'il appelle au champ
  `resource` (RFC 9728, 3.3) : renommer `api.messagingme.app` ou son `/mcp` déconnecterait tous les Claude
  autorisés. Sans `PUBLIC_API_URL`, rien ne se monte (404 partout, la route de la console comprise) : l'émetteur
  serait l'adresse de la console. `mba.messagingme.app/mcp` reste à clé seulement : son proxy envoie `/.well-known/*`
  à l'ancienne console, et la ressource annoncée ne correspondrait pas.
- **Le 401 de `/mcp`** porte `WWW-Authenticate: Bearer resource_metadata=..., scope="mcp:read mcp:write"` (plus
  `error="invalid_token"` quand un jeton `mbo_` a été présenté), et c'est lui qui déclenche la connexion chez Claude.
  Posé par un crochet de la route `/mcp` (`src/http/mcp.ts`), jamais par la garde partagée : ni `/v1`, ni un 403, ni
  un 429 ne le portent. Et seulement quand l'hôte appelé est celui de `PUBLIC_API_URL`, ce qui suppose que NPM
  transmet le `Host` d'origine (à mesurer après le déploiement : `curl -si -X POST https://api.messagingme.app/mcp`).
- **Trois sortes de clients** (`src/oauth/clients.ts`, `src/oauth/resolution.ts`, lot 15, spec
  `docs/superpowers/specs/2026-10-09-oauth-autres-clients-design.md`). **Épinglés** : les fiches de Claude Code et de
  claude.ai, RECOPIÉES et jamais récupérées (pas de dépendance au Cloudflare de claude.ai) ; `npm run oauth:fiches` les
  relit à chaque déploiement de l'API (`DEPLOY.md`). **À fiche d'identité** : tout autre `client_id` qui est une
  adresse `https` (ChatGPT), dont la fiche est récupérée à `/oauth/authorize` SEULEMENT, avec toutes les gardes d'une
  adresse saisie (`src/oauth/fiche-client.ts` : résolution publique, `fetchPublic`, aucune redirection, 10 Ko, 5 s,
  cache 10 min ou 1 min), son `client_id` égal à l'adresse au caractère près ; le domaine prouve l'éditeur.
  **Enregistrés** : `POST /oauth/register` (RFC 7591, anonyme) rend `mcl_…` sans secret ; leur nom est DÉCLARÉ (ni
  invisible, ni « Claude »). Le serveur REMPLACE ce qu'il ne fait pas (RFC 7591, § 2) : une adresse de retour hors
  politique est écartée et seul un client sans adresse utilisable est refusé (Cursor déclare aussi `cursor://`), un
  mode d'authentification avec secret devient `none`. Plafonds de l'enregistrement et des fiches : par adresse du client
  (`CF-Connecting-IP`, `ipIndicative` : `req.ip` est le proxy) ET globaux, en secours d'un en-tête forgé. Les adresses de retour d'un client non épinglé : `https`, ou `http://localhost` et
  `127.0.0.1` sur tout port, rien d'autre (`adresseDeRetourPermise`, décision de Julien). L'échange et le
  renouvellement ne lisent jamais de fiche : ils vérifient la forme avant le plafond, puis qu'un enregistré existe
  encore. Le client affiché est scellé dans la demande signée (`client`), puis gardé sur l'autorisation. Client inconnu
  ou adresse de retour non validée : 400 en texte, AUCUNE redirection. Un espace né par un autre client que Claude
  porte l'origine `client_mcp`.
- **Les jetons sont opaques**, jamais des JWT : `mbo_` l'accès (1 h, `expires_in` rendu), `mbr_` le renouvellement
  (30 jours sans usage, 90 au plus, remplacé à chaque usage), `mbc_` le code (60 s, usage unique, brûlé même si
  l'échange échoue ensuite). PKCE S256 seul. 🔴 **Un ancien jeton de renouvellement présenté révoque toute
  l'autorisation** (RFC 9700, 4.14) : `invalid_grant`, et Claude redemande une connexion. ⚠️ Deux renouvellements
  simultanés du même jeton y mènent aussi.
- **La garde** (`makeRequireApiKey`) reste le seul point d'entrée de `/mcp`, `/v1` et du relais : le préfixe aiguille
  (`mba_` vers les clés, `mbo_` vers les autorisations), le même ordre (forme, budget des empreintes inconnues,
  plafond de l'ESPACE, partagé avec `/v1`), et la base relue à chaque appel : révoquée, échue, compte désactivé ou
  plus admin, 401 ; espace suspendu, 403 (un 401 relancerait la connexion en boucle). `req.auth.role` reste `api`,
  la personne vit dans `req.apiPersonne` et signe les réponses et assignations faites par `/mcp`, et le journal
  d'usage range l'appel sous `oauth:<autorisation>`. Un jeton ne porte que `mcp:read` et `mcp:write` (CHECK) : `/v1`
  et le relais le refusent par leurs droits.
- 🔴 **LE CONSENTEMENT N'EST JAMAIS SAUTÉ, ET SEUL UN ADMIN AUTORISE.** La page vit dans la console (la CSP de l'API
  est fermée, l'origine de la console est déjà autorisée chez Google). Deux preuves d'identité : la session de la
  console, ou un jeton Google frais vérifié comme `/auth/google`, qui rend une preuve signée (`oauth_choix`, 5 min,
  liée à l'empreinte de LA demande). Les deux portes passent par UNE fonction, `autoriser` (`src/oauth/autoriser.ts`),
  qui relit le rôle en base AU CLIC, jamais dans la preuve ni la session. Une adresse Google inconnue crée son espace
  par le MÊME chemin que `/auth/google` (`creerEspaceParGoogle`, `src/auth/routes.ts`). Pas de second facteur exigé :
  c'est la règle de la connexion Google à un espace. **Sans Google**, la page envoie à `/signup` ou `/login` avec
  `?demande=`, et ces pages ramènent à `/autoriser` une fois la session ouverte (`avecDemande`, `web/lib/oauth.ts`) :
  seule la demande voyage, la destination est fixe (aucune redirection ouverte), et le consentement relit la demande
  et attend le clic comme à l'arrivée. Google y est remplacé par un lien qui ramène à `/autoriser` (`RetourGoogle`) :
  il ouvrirait la console sans revenir.
- 🔴 **LES BOUTONS QUI ACCORDENT L'ACCÈS NE PARTENT PAS SUR UN CLIC PIÉGÉ** (`useArme`, `web/lib/armement.ts`) : désactivés
  tant que la page n'a pas été visible ET active une demi-seconde, désarmés dès qu'elle perd le focus ou se cache, et
  le geste relit l'armement sans attendre le rendu. Un double-clic piégé (une fenêtre tierce fermée au premier appui)
  fait tomber le second appui juste après le retour du focus ; `frame-ancestors 'none'` n'y pouvait rien.
- **Les erreurs de `/oauth/token` sont au format OAuth et en 400** (`invalid_grant`, `invalid_request`,
  `invalid_client`, `invalid_target`, `unsupported_grant_type`) : un refus n'est jamais un 5xx, dont Cloudflare
  remplacerait le corps. Seule une panne de base y rend 500, délibérément : un `invalid_grant` ferait jeter ses
  jetons à Claude pour une panne passagère ; leur `error_description` est en anglais ASCII (RFC 6749, 5.2). Une demande expirée rend 400
  `demande_expiree`, jamais 401 : la route de la console le rend aussi. Toute réponse de `/oauth/*` part en
  `Cache-Control: no-store`. Aucun jeton, code, vérificateur ni empreinte dans un journal ; `oauth.autorise` et
  `oauth.revoque` ne portent que le client et les droits. La révocation par le client lui-même n'est pas tracée :
  elle ne connaît que le jeton, pas l'espace.

🔴 **LES OUTILS MCP DE L'AGENT IA ET DU CRÉDIT AGISSENT AU NOM D'UNE PERSONNE** (lot 8a, spec
`docs/superpowers/specs/2026-10-03-mcp-agent-ia-design.md`). Les outils de `src/mcp/outils-agent.ts` permettent à
Claude de créer un agent IA, d'écrire sa fiche, de lui donner sa connaissance et ses outils sûrs, de l'essayer, de
l'activer, et d'ouvrir une recharge du crédit.
- **Personne requise** : un outil `exigePersonne` n'est ni listé ni appelable quand `ContexteMcp.personne` est nul,
  c'est-à-dire avec une clé d'API. `outilsPour(ctx)` (`src/mcp/outils.ts`) filtre `tools/list` ET `tools/call`, et le
  refus est mot pour mot celui d'un outil inconnu. La raison : une clé `mcp:write` peut être branchée comme connecteur
  d'un agent qui lit des messages de clients, et une injection y modifierait un agent ou ouvrirait un paiement. Toutes
  les écritures de l'agent le portent ; ses lectures (`list_agents`, `get_agent`, `list_knowledge`, `get_credit`)
  restent lisibles par une clé, comme `get_number_subscription` (un statut et une échéance, rien qui engage). Le
  droit (`mcp:read` / `mcp:write`) et l'exigence d'une personne de chaque outil se déclarent UNE fois, dans
  `web/lib/partage/catalogue-mcp.ts`, que les handlers étalent (`ficheOutilMcp`) et que la documentation publique lit ;
  les textes français et anglais restent dans la documentation, les handlers dans `src/mcp/`. Les familles d'outils
  (`FAMILLES_OUTILS`, `web/lib/partage/familles-outils.ts`) vivent à côté du catalogue : la page Serveur MCP de la
  console, le README du plugin et la page Boutiques Shopify les lisent. Cette page porte une ancre par outil, son nom,
  dérivée du catalogue dans `PAGES_DOC` (`web/lib/doc-api-pages.ts`) : la vitrine y mène. La répartition est
  tenue par `tests/mcp-agent.test.ts` et `tests/mcp-numero.test.ts`, la correspondance entre le catalogue et les outils
  réellement chargés par `tests/mcp-doc-parite.test.ts`.
  `preview_site` est une lecture (`mcp:read`) qui exige une personne, et la seule lecture en monde ouvert : il lit un
  site tiers. La sonde 15 de l'auto-attaque le vérifie sur le serveur construit.
- **Les règles du répertoire de Claude** (2026-10-14) : toute écriture porte `destructiveHint: true`, imposé par le type
  `AnnotationsMcp` (claude.ai demande alors une confirmation à chaque écriture) ; les titres, descriptions,
  descriptions des paramètres et `INSTRUCTIONS_MCP` sont en anglais et décrivent ce que fait l'outil sans dicter de
  conduite à Claude ; les refus et les valeurs rendues restent en français. `tests/mcp-repertoire.test.ts` tient les
  trois règles. ⚠️ Un texte à la fois rendu et décrit existe en deux langues (`ACTION_WEBHOOK`, `ACTION_WEBHOOK_EN`),
  et le même test exige qu'ils citent les mêmes repères.
- 🔴 **Une clé d'argument hors du schéma d'un outil est REFUSÉE, jamais ignorée** (2026-11-04) : ignorée, elle élargirait
  ce que l'outil touche (un critère neuf jeté par une image plus ancienne, `DEPLOY.md`). `traiterMessage` la refuse avant
  l'outil, sur le schéma que `tools/list` annonce, par un résultat `isError` qui nomme la clé et celles que l'outil
  accepte (`refusDesClesInconnues`, `src/mcp/serveur.ts`), et `tools/list` annonce `additionalProperties: false` pour
  tout outil. Un outil qui sait où se règle ce qu'on lui demande donne sa phrase (`phraseClesInconnues` : l'`url` de
  `update_webhook_endpoint`, les plafonds, le libellé ou le statut qu'`update_agent` renvoie à leur outil). Le contrôle
  vaut au premier niveau : dans un objet imbriqué, c'est l'outil qui refuse (les plages de commandes le font).
  `tests/mcp-serveur.test.ts` le tient.
- **Une seule vérité** : chaque outil appelle la fonction de la console (`src/agent/gestion.ts`, `connaissance.ts`,
  `essai.ts`, `reglages.ts`, `src/stripe/paiement.ts`), sur les MÊMES objets que les routes (`src/index.ts`,
  `agentsDeLaConsole` et ses voisins). Un refus devient un refus d'outil avec la phrase de l'écran, suivie de ses
  détails en JSON (la liste des manques d'une activation, le code d'un refus de paiement) : `valeurOuRefus`,
  `src/mcp/saisie.ts`.
- 🔴 **Un refus d'outil dit sa CAUSE, pas seulement sa phrase** (lot 1 du CSM virtuel, B0a) : `RefusOutil` exige un code
  du vocabulaire FERMÉ `CODES_REFUS` (`src/mcp/saisie.ts`), que le type impose à chaque site. Le serveur rend la phrase en
  premier bloc, inchangée, puis `structuredContent` (`code`, `message`, et selon le cas `retry_after_s`, `action`,
  `cause`) et la même chose en JSON dans le bloc suivant. Un refus d'une fonction partagée prend sa famille par UNE
  traduction (`familleDuRefus` : la cause fine de l'API publique d'abord, sinon le statut ; `refusDuCoeur`,
  `valeurOuRefus`), le plafond des opérations lourdes son délai (`refusDuPlafond`). Une famille de plus se décide dans
  `CODES_REFUS`, jamais à un site (`tests/mcp-refus-codes.test.ts`, `tests/mcp-serveur.test.ts`). 🔴 Aucun outil ne
  déclare d'`outputSchema` qui n'admette la forme d'un refus : le SDK TypeScript valide `structuredContent` contre lui,
  refus compris (`rendreRefus`, `src/mcp/serveur.ts`).
- **Un résultat d'outil est du JSON dans un bloc texte, sauf des blocs** (B10, livraison 2c) : un outil qui rend
  `BlocsMcp` (`src/mcp/saisie.ts`) voit ses blocs partir tels quels, avant l'écran et les rappels. Seul
  `get_message_media` s'en sert : une photo reçue revient en bloc image, son type reconnu à ses OCTETS (`signatureImage`,
  les signatures de `reconnaitre` sans rien décompresser, une des `MIMES_AFFICHABLES`), jamais à ce qu'annonce l'expéditeur, sous `TAILLE_MAX_IMAGE_MCP` (750 Ko : la base64
  reste sous le 1 Mo qu'acceptent les clients MCP), par la MÊME lecture que l'Inbox et l'API (`lireMediaRecu`), câblée
  avec ce plafond (`lireImageRecue`, refus sur la taille annoncée par Meta avant le téléchargement), et l'identifiant
  interne que traduit le dépôt de `get_message_status` ; un vocal renvoie vers `transcribe_message`, tout autre fichier
  vers la conversation de la console, avant tout téléchargement.
- 🔴 **Une écriture rend l'écran de ce qu'elle a fait** (lot 1 du CSM virtuel, B0b) : chaque outil d'écriture déclare
  `ecran` (un chemin de la console, `src/mcp/ecran.ts` : la fiche d'un agent et son onglet, un scénario, une conversation,
  sinon la liste de l'objet), et le serveur ajoute `{ "ecran": <adresse sur APP_URL> }` dans un bloc entre le résultat,
  inchangé, et les rappels. `tests/mcp-ecran.test.ts` exige l'écran de chaque écriture, relie chaque chemin à une page
  de `web/app` et chaque paramètre au code de sa page. ⚠️ La fiche d'un contact n'a pas d'adresse : la page des contacts
  ne lit aucun paramètre.
- 🔴 **Une écriture réussie par MCP laisse sa trace au journal d'audit** (lot 1 du CSM virtuel, B0c) : le serveur écrit
  `mcp.ecriture` (cible : l'outil ; détail : `via: 'mcp'`, `par` une personne ou une clé, l'autorisation OAuth de la
  personne, l'écran), jamais les arguments, qui peuvent porter des données de contact. Une lecture ou un refus ne laisse
  rien. Best-effort par `tenter`, comme `makeJournal`. La dépendance `journal` de `DepsMcp` est REQUISE : un câblage qui
  l'oublierait ne compilerait pas (`tests/mcp-serveur.test.ts`, `tests/oauth-mcp.test.ts`).
- **Un champ visé existe, un champ omis n'est pas touché** (lot 1 du CSM virtuel, B0d) : `set_contact_field` et les
  variables de `prepare_campaign` refusent un champ absent de l'espace (`not_found`, les champs de base comptent), comme
  la recette d'un scénario. Chaque outil de modification dit sa famille dans sa description : partiel (« only the fields
  provided change », `null` vide un champ facultatif là où le schéma l'annonce) ou remplacement (`update_template`,
  `update_scenario`) ; `tests/mcp-modification.test.ts` oblige un outil de modification ajouté à choisir.
  Un écran qui ne se calcule pas (une panne de `ecran` ou de `adresseEcran`) ne fait jamais d'une écriture faite un
  échec : elle revient sans écran (`sansPanne`, `src/mcp/serveur.ts`), sinon l'agent la rejouerait.
- 🔴 **LE OUI DE MISE EN LIGNE** (lot 1 du CSM virtuel, B2 ; `src/mise-en-ligne/`, table `mises_en_ligne`, migration
  0316 ; décisions de Julien du 24 novembre). `propose_go_live` (au nom d'une personne) relit l'état de chaque action sans
  rien écrire et garde une mise en ligne : les actions dans l'ordre qui tient (les publications, puis le répondeur), ce qui
  a été montré (le graphe d'un brouillon ou d'une version), l'empreinte de l'état relu, et un libellé et un récapitulatif
  ÉCRITS PAR LE SERVEUR (le CSM ne choisit pas les mots du bouton qui vaut accord). Trois actions : `publier` (le
  brouillon tel que montré), `restaurer` (republier une version), `repondeur` (le scénario répond, comme
  `set_default_responder` en mode scénario). Les invariants :
  - 🔴 **Le clic passe par une seule porte** : `POST /tenants/:tenantId/mises-en-ligne/:id/accepter`, sous la garde
    `admin` de la console. Aucun jeton OAuth ni clé d'API n'ouvre une route de la console (`verifySession`), une session
    d'observation y est en lecture seule, et aucun outil n'importe `accepter` (`tests/mcp-mise-en-ligne.test.ts`).
  - **Il vaut pour ce qui a été montré** : le clic relit l'état et recalcule l'empreinte (les graphes sans leurs
    positions : un bloc déplacé ne change rien), puis accepte en UNE requête conditionnelle (proposée, pas échue, même
    empreinte). C'est le graphe GARDÉ qui part, par `publierScenario` (`src/workflow/publier.ts`), le service que
    « Publier » de la console appelle aussi : mêmes contrôles, même jugement des templates de bloc, même ménage, même
    journal ; un brouillon retouché après le clic reste un brouillon.
  - **Une fois, 24 heures** : non cliquée, elle expire (la lecture le dit, rien ne s'écrit) ; un second clic rend le
    résultat sans rien refaire.
  - **L'exécution court dans la requête du clic, sous un bail** (`execution_jeton`, `execution_bail`, 120 s renouvelées
    à chaque action) : deux exécutions ne courent jamais ensemble, chaque résultat s'écrit sous le jeton, une action
    refusée arrête la suite (`echouee`). Une panne rend le bail et laisse la mise en ligne acceptée : la page dit
    « interrompue », un clic la reprend après le dernier résultat écrit (chaque action est rejouable sans double effet).
    ⚠️ Rien ne la reprend sans un clic (ou l'outil d'un envoi, `reprendre`) : le worker ne fait qu'effacer ce qu'un envoi
    à une personne gardait de son destinataire (`expurgerEchues`).
  - 🔴 **Les accès se relisent à la prise du bail**, dans la même requête : l'admin qui a cliqué l'est encore, la personne
    qui a préparé aussi, et son autorisation OAuth n'est pas révoquée. Sinon : `echouee`, code `acces_revoque`.
  - **Le journal** : `mise_en_ligne.acceptee` (qui a cliqué), `mise_en_ligne.faite` ou `.echouee`, et chaque action garde
    sa propre trace (`workflow.published`, l'historique du répondeur), au nom de l'admin qui a cliqué.
  La page (`web/app/mise-en-ligne/page.tsx`) et le serveur partagent le contrat de la vue (`web/lib/partage/mise-en-ligne.ts`).
- 🔴 **Le plafond des opérations coûteuses est celui de la console** : `buildServer` construit UN `PlafondPartage`
  (`Gardes.plafondCouteux`), dont dérive `limiteCouteuse`, et le pose dans les dépendances du MCP au montage
  (`DepsMcp.couteux` ; le câblage fournit `CablageMcp`, sans lui). Même instance, même clé (l'espace) : les outils
  coûteux (un essai facturé, un ajout ou une suppression de connaissance, un site, un document, un paiement) le
  consomment avant leur fonction, en plus de l'unité de débit de l'appel MCP. Leur liste est tenue par
  `tests/mcp-agent.test.ts`.
- **`update_agent` filtre ses arguments** : objectif, ton, personnalité, règles de transfert, règles d'arrêt, modèle
  (liste fermée), `fiche_version` et `mention_ia_langue`, une des phrases relues de `MENTIONS_IA` (`src/agent/gestion.ts`,
  français et anglais), que `create_agent` accepte aussi. Toute autre clé est REFUSÉE, pas ignorée : `modifierAgent` est
  la porte de l'administrateur et accepte aussi les plafonds, une mention d'IA en texte libre, le libellé et le
  statut. Claude ne lit pas le texte de la mention : `get_agent` rend seulement sa langue (`personnalisee` pour un
  texte écrit dans la console), même si `test_agent` rend la phrase en tête de la réponse, comme le contact la lira.
- **`set_agent_limits` écrit les trois plafonds d'une conversation** (`maxTours`, `maxAppelsOutils`, `budgetMicroEur`)
  par `modifierAgent`, donc avec ses bornes et sa ligne `fiche_agent` signée de la personne ; ses bornes à lui
  (`MAX_TOURS_AGENT`, `MAX_APPELS_OUTILS_AGENT`, `BUDGET_CONVERSATION_MAX_MICRO_EUR`, `src/agent/gestion.ts`) sont
  celles de la saisie de la console, un budget à `null` écrit le maximum (« sans limite », 0248) et se relit `null`. Une
  valeur hors bornes est refusée, jamais ramenée. `get_agent` rend ces limites dans `limites`, À CÔTÉ de `agent` : la
  vue que rendent `create_agent` et `update_agent` ne change pas.
- **La personne signe** : la ligne `fiche_agent` de l'historique (origine `mcp`), l'activation des outils sûrs
  (`active_par`), la suppression d'une fiche de connaissance (origine `mcp`, par `journaliserSuppressionDe`), et le
  payeur d'une recharge. L'historique de la console l'affiche « par Claude ».
- **`create_api_key` et `subscribe_pro` appellent les fonctions de la console** (`creerCleApi`, `ouvrirPro`,
  `src/mcp/outils-offre.ts`) : l'outil n'y ajoute que la personne (`exigePersonne`, donc invisibles derrière une clé) et
  le plafond des opérations coûteuses. La clé est rendue une fois avec la variable où la ranger (`VARIABLE_CLE`), et la
  description dit qu'elle passe par la conversation. Ses droits sont LIMITÉS (`DROITS_PAR_CLAUDE`) : ni `mcp:*`, ni
  `webhooks:write`, ni `contacts:admin`, pour qu'une consigne glissée dans un message lu par Claude ne fabrique pas une clé
  qui exfiltre ou efface et survit à la révocation de Claude. Le portail d'un espace déjà Pro est rendu sans montant. Ouverts à toutes les offres (`fonction: null`) : c'est la Free qui
  en a besoin.
- **Le compte depuis Claude** (`src/mcp/outils-compte.ts`, B10 livraison 6b) : les clés d'API et les applications
  autorisées se lisent par les MÊMES dépôts que la page des clés (`listByTenant`, `lister`, passés entiers), sans jamais
  une clé, avec la marque et l'hôte du nom de chaque application, et `courante` signale la connexion de Claude ; leur
  révocation passe au oui (`revocation_cle`, `revocation_application`). Les préférences d'e-mails sont celles de la
  PERSONNE (`identiteDuCompte`), lues et réglées par les fonctions extraites de la route de Mon compte
  (`preferencesEmails`, `reglerPreferencesEmails`), dans les noms des paramètres de l'outil ; 🔴 se réabonner aux e-mails
  d'information est un consentement, que la personne donne sur sa page, jamais depuis Claude (`information_emails` n'y
  accepte que `false`, comme l'autonomie d'un outil d'agent ne s'y donne pas) ; le nom de
  l'espace par celle de Compte & équipe (`renommerEspace`), avec son journal `espace.renomme`, qui nomme l'auteur et
  jamais les deux noms. Le fuseau seul passe par `set_business_hours` : `reglerHeuresOuverture` accepte `timezone` sans
  `hours`, et les jours restent. Tous réservés à une personne (`exigePersonne`), ouverts à toutes les offres.
- **L'équipe depuis Claude** (`src/mcp/outils-equipe.ts`, B10 livraison 6c) : 🔴 ce qui DONNE accès à l'espace (inviter,
  nommer administrateur, réactiver un compte) et le retrait se préparent au oui ; renommer, rétrograder et désactiver
  passent tout de suite par les fonctions extraites des routes de Compte & équipe, au nom de la personne (ses gardes : pas
  sur soi-même, un administrateur actif au moins), avec leur journal. Le lien d'une invitation, un secret au porteur,
  n'a pas d'outil : il se tire sur la page (`humain` dans la parité). `list_members` rend l'état de chaque membre.
  L'invitation passe par une seule constante du câblage, pour la route et pour le oui (`invitationDeLaConsole`,
  `src/index.ts`).
- **Le numéro depuis Claude** (`src/mcp/outils-numero-gestes.ts`, B10 livraison 6d) : ce que la déconnexion coupera se
  lit (`get_disconnection_impact`, le bilan de l'Accueil) ; 🔴 délier, relier et déconnecter se préparent au oui, tous
  trois, et pas seulement la déconnexion : délier perd les messages que les clients écrivent pendant qu'il dure, relier
  fait repartir des campagnes arrêtées. Remplacer et abandonner le numéro fourni n'ont pas d'outil : ce sont des boutons
  du parcours que le lien de `start_whatsapp_connection` ouvre (`ICI_PAR_LE_LIEN` dans la parité).
- **`take_credit_line` prend l'option ligne de crédit par la MÊME prise que l'onglet** (`ouvrirOption`, origine `claude`,
  retour sur `/paiement-recu?produit=option_credit_whatsapp`) : tous ses refus remontent avec leur code, `numero_avec_carte`
  compris. Une option déjà vivante rend `deja_prise` et son `statut` sans ouvrir de session : c'est ainsi que Claude sait
  qu'elle est payée. 🔴 L'option se prend AVANT le lien de connexion (sa description, celle de
  `start_whatsapp_connection` et la skill `mise-en-service` le disent) : un numéro connecté d'abord reste à sa carte.
- 🔴 **La marche arrière : ce qu'une offre permet de commencer, elle permet de le finir** (plan
  `docs/superpowers/plans/2026-10-22-mcp-marche-arriere.md`). La Free n'a plus de console : chaque geste qu'un outil
  laissait « à la console » y devient un outil, sur la fonction du bouton : `control_conversation` (`reprendreLaMain`,
  `rendreLaMain`, sans personne exigée, comme `reply_in_open_window` qui prend déjà le fil), `update_webhook_endpoint`
  et `delete_webhook_endpoint` (`modifierAdresse`, `tournerSecret`, `supprimerAdresse`, la modification AVANT la rotation
  pour qu'un refus ne laisse pas un secret neuf que personne n'a vu ; la suppression de l'adresse qui répond aux
  clients le dit dans son résultat, le réglage lu avant elle, car l'`on delete set null` de 0224 envoie leurs messages
  à l'équipe jusqu'au prochain `set_default_responder`), `update_template` et `delete_template`
  (`modifierUnModele`, `supprimerUnModele`, comptés dans les opérations coûteuses, une erreur de Meta rendue lisible par
  `refusDeMeta`), `block_contact` (`setBlocked`) et, au Pro, `control_campaign` (`pauseCampaign`, `cancelSchedule`).
  🔴 **La reprise d'une campagne en pause** prépare un oui sur l'état en pause, motif de la pause compris (B8,
  `src/mise-en-ligne/envois.ts`), et c'est le clic d'un admin qui la lance : tout de suite, sa date prévue passée étant
  ignorée. Aucun refus ne renvoie vers `prepare_campaign`, qui créerait une campagne neuve vers tous les destinataires :
  tout refus de `launch_campaign` sur une campagne en pause porte la consigne de reprise (`CONSIGNE_DE_REPRISE`).
  Rejouée après une coupure, l'exécution ne lance rien sur un état qui n'est plus celui du clic (statut, destinataires
  en attente, motif de la pause) : une pause posée depuis par l'admin n'est jamais levée sans un nouveau clic.
  `get_messages` rend l'identifiant public de chaque message (`idPublic` : la requête des messages de
  l'Inbox lit `meta_message_id`), celui que lit `get_message_status`.
  🔴 **Les gardes que la console laisse à un geste humain, l'outil les pose** (lot 2, les jaunes de la relecture) :
  `control_conversation` ne rend pas la main sur un contact qui a dit STOP ou qui est bloqué (`rendreLaMain` confie à
  l'agent de Meta sans la garde du consentement, et l'outil s'ouvre derrière une clé d'API). En mode « équipe » (lu
  sous l'offre, `sousLOffre`, comme le contrôle du fil), il la rend, pour tout contact, et le DIT (`repondeur`,
  `a_savoir`, qui nomme aussi le STOP ou le blocage) : le geste sort la conversation d'« À traiter » et rend un
  parcours qui attendait le contact, seul moyen d'une Free sans Inbox. Aucun de nos robots n'y écrit au contact : l'outil
  passe par `rendreLaMainSousConsentement`, qui refuse de confier un contact STOP ou bloqué à l'agent de Meta
  (`contact_muet`, rien n'est écrit) sur le mode qu'il relit LUI-MÊME au moment de confier (un mode passé à `mba`
  après la lecture de l'outil ne passe donc pas), et les robots relisent STOP ou bloqué avant d'écrire
  (`machineSeTaitParWaId`). Le bouton de la console garde `rendreLaMain`, sans cette garde : un geste humain délibéré.
  Sur un fil que l'agent de Meta tient sans être le répondeur (en veille, confié par un bloc « Envoyer au MBA »),
  rendre la main le lui REPREND (retrait de la liste, comme « Reprendre la main ») avant de le rendre aux robots, par
  l'outil comme par la console (lot 7) : sinon il gardait le fil chez Meta et répondait au message suivant. Meta qui
  refuse le retrait : `AgentDeMetaGardeLeFil`, un refus lisible, rien n'est écrit. Sur un fil `mba`, l'Inbox n'offre que
  « Reprendre la main », dans tous les modes : la route `/release` ne l'atteint que depuis un écran périmé, et l'outil,
  qui ne regarde pas le détenteur, y menait seul. Un contact STOP ou bloqué reste refusé par l'outil hors du mode
  « équipe », et le refus nomme `take_over`, qui reprend le fil à l'agent de Meta sans rien écrire au contact (lot 8).
  `prepare_resume` rend le motif de la pause et sa phrase (`pauseDe`, lu hors de l'empreinte du code, et
  `messageDePause`), et refuse une pause qu'un autre geste lève (numéro délié, abonnement impayé). `update_template`
  refuse un bouton Flow ou un lien qui prend une variable sans être l'un de nos liens tracés (`/r/<code>/{{1}}` sous
  tout hôte, `codeDuLienTrace`, dont le code appartient à cet espace, confirmé ou non, lu par `getByCode` et seulement
  pour un lien de cette forme, et qui se retrace à la correction) : le format de Meta de l'outil ne les renvoie pas. Une
  base qui ne répond pas à cette lecture est un refus « réessayez ». Ce refus est jugé dans `modifierUnModele` (`refusDeLAppelant`), sur le modèle qu'elle lit chez
  Meta, jamais dans le cache d'une minute de la liste, et en une seule lecture ; la console n'en passe pas. Un bouton
  que la lecture ne relit pas (téléphone, code à copier, appel, catalogue) rend le modèle non éditable pour tous
  (`isSimpleEditable`), et le résumé le dit (`boutonsNonRelus`) pour que la duplication de la console le signale.
  Après une création, une correction ou une suppression par Claude, la liste en cache s'oublie
  (`DepsModelesMcp.oublier`). ⚠️ Ce cache vit dans UNE copie de l'API : avec plusieurs copies, une autre montre
  l'ancien état jusqu'à une minute, et un changement fait dans l'écran Modèles ne l'oublie pas.
- **`buy_credit` annonce le montant HORS TAXE** de l'offre : la taxe est calculée par Stripe Tax sur la page de
  paiement, selon le pays et le numéro de TVA saisis, donc aucun TTC n'est connu avant le paiement. Seul le webhook
  signé crédite.
- **`import_document_text` suit le chemin d'un fichier texte déposé** (`importerTexteDocument`,
  `src/agent/connaissance.ts`) : même `normaliser`, même découpe hors de la boucle sous la même échéance
  (`LECTURE_DOCUMENT`, celle de `lireDocumentHorsBoucle`), même provenance et même remplacement par nom. Un caractère
  nul est refusé en 400, comme le chemin fichier refuse un binaire : Postgres le refuse dans un `text`, et l'écriture
  lèverait. `tests/agent-connaissance-texte.test.ts` compare les deux chemins.
- **Les bornes de chaque saisie de la console sont annoncées dans le schéma de l'outil**, lues dans son Zod : l'extracteur
  partagé `tests/aide/bornes-zod.ts`, appliqué par `tests/mcp-agent.test.ts` (et par `tests/mcp-widgets.test.ts`).
- ⚠️ Un agent créé et activé par Claude ne répond à aucun client tant qu'un scénario publié ne le contient pas, ou
  qu'il n'est pas choisi pour répondre au client (`set_default_responder`, mode `agent`) : les descriptions des outils
  le disent.

🔴 **LE CORS EST EN LISTE BLANCHE ET SANS `credentials`, et les deux comptent.** `CORS_ORIGINS` refuse `*` AU
CHARGEMENT de la configuration. Jamais `credentials: true` : la session voyage dans un en-tête
`Authorization`, jamais dans un cookie, donc **il n'y a aucun CSRF aujourd'hui** ; l'activer en créerait un de
toutes pièces. Vide = aucun en-tête CORS n'est posé, ce qui est le bon défaut.

🔴 **Un paramètre d'URL va jusqu'à 500 caractères (`maxParamLength`, `src/server.ts`), pas 100.** Au-delà de sa
borne, Fastify rend 414 AVANT tout hook, donc SANS en-tête CORS : la console n'y voit qu'un « Failed to fetch » et la
route ne compte même pas dans `http_latences`. Or Meta identifie une consigne ou un message interactif de son agent
par un `pfbid…` de 106 caractères : avec le défaut de 100, aucune modification ni suppression n'arrivait à la route
(`tests/server-parametres-longs.test.ts`).

🔴 **Deux plafonds de débit, et 0 les désactive.** `RATE_LIMIT_USER_PAR_MINUTE` (clé = utilisateur, posé DANS
`makeRequireAuth` donc hérité par tous les modules gardés) et `RATE_LIMIT_COUTEUX_PAR_MINUTE` (clé = ESPACE)
sur import, aperçu, action en masse, purge, export, lancement de campagne, et les routes lourdes de la
connaissance d'un agent (suppression en masse, import d'un document, aperçu et import d'un site), plus les outils MCP
coûteux de l'agent IA, sur la MÊME instance (`Gardes.plafondCouteux`, ci-dessus). Mettre l'une à 0 est le levier
d'urgence : un mauvais calibrage couperait la console de tous les clients, et un `--force-recreate` va plus
vite qu'un déploiement de code. ⚠️ Le premier reste LOCAL À LA COPIE, délibérément (ci-dessous) ; le second compte
dans le compteur partagé : un espace a ses opérations coûteuses au TOTAL des copies.

🔴 **CE QUI COMPTE AU TOTAL DES COPIES DE L'API, ET CE QUI RESTE PAR COPIE** (lot B, 2026-09-28). N copies
servaient N fois chaque plafond tenu en mémoire. Ce qui borne un espace, une identité ou un quota de Meta passe
dans le compteur PARTAGÉ (`compteurs_debit`, migration 0186, § 6) ou dans les verrous courts ; chaque plafond y a
une politique ÉCRITE pour le cas où la base ne répond pas (`PlafondPartage.siLaBaseEchoue`, requise à la
construction) :

| Plafond | Où il compte | Base muette |
|---|---|---|
| API publique par espace (`/v1` et `/mcp`, minute et heure), et ses `x-ratelimit-*` | compteur partagé | l'appel PASSE, sans en-têtes (refuser tous les intégrateurs sur une panne passagère déclencherait leurs rejeux au retour de la base, et la route a de toute façon besoin de la base) |
| opérations coûteuses d'un espace (`RATE_LIMIT_COUTEUX_PAR_MINUTE`), routes de la console et outils MCP coûteux confondus | compteur partagé | l'opération PASSE (même raison) |
| usage de l'API publique (`/ops/usage`, et le quota par espace le jour où il existera) | compteur partagé | l'appel PASSE (le garde observe, il ne devient pas la panne) |
| connexion : un essai de mot de passe (`login` et l'inscription d'une adresse connue : le réseau du client et l'adresse, plus le filet de l'adresse), `signup` (réseau et adresse), `forgot-password` (le réseau, puis l'adresse seule, par jour), le choix d'espace, `reset-password`, `invitations/accept` et `google` (clé sur leur jeton) ; clé = l’EMPREINTE de `source::discriminant` (jamais l’adresse ni le jeton en clair : la clé vit en base, donc dans ses sauvegardes) | compteur partagé | la tentative est REFUSÉE (429, « vérification momentanément impossible ») : une panne n'ouvre jamais un essai de plus |
| la minute entre deux demandes de code d'un numéro (`/numero/code`, le quota de Meta : dix requêtes sur 72 h) | verrou court `es-code:<numéro>`, jamais relâché | REFUSÉE (429), Meta n'est pas appelé |
| refus de `/ops` et repos de leur alerte Telegram | compteur partagé (`ops.refus`), verrou court `ops.alerte` | le refus est journalisé (`dansLaFenetre: null`), aucune alerte |
| OAuth : un MÊME code ou jeton de renouvellement sur `/oauth/token` (`oauth.jeton`, 10/min), le consentement par jeton Google ou par preuve (`oauth.consentement`, 20/min), clé = l’empreinte de `ip::jeton` | compteur partagé | REFUSÉ (429), comme la connexion |

Restent EN MÉMOIRE, par copie, délibérément :
- **le plafond par utilisateur** (`RATE_LIMIT_USER_PAR_MINUTE`, 300/min) : le plus fréquent (chaque requête de la
  console), le porter en base coûterait une écriture par requête ; N copies en font N fois 300, ce qui borne encore un
  compte qui martèle ;
- **les petits plafonds** : l'aide et le support (par compte), le formulaire de contact de la vitrine (un seul
  compteur pour tous : sans `trustProxy`, `req.ip` est le proxy), celui du livre blanc (par adresse de Cloudflare,
  plus un filet global ; au-delà, le visiteur a son PDF mais rien n'est transmis), la chaîne (demandes de lien), le relais du Meta
  Business Agent (par clé), le budget des empreintes et des codes jamais résolus (`API_KEY_PREFILTRE_MAX`,
  `CODES_INCONNUS_PAR_MINUTE`, qui protègent la base AVANT toute lecture, donc ne peuvent pas la payer), les codes de
  `/w/:code` et `/rcs/callback/:code`, les trente téléchargements par minute d'une même pièce reçue par un bloc
  Question (`/f/:code`, clé = l'espace et le message du jeton, comptée APRÈS sa lecture, jamais `req.ip`), et les
  cinq essais par minute du second facteur (le total est tenu en base par le blocage progressif de 0184) ;
- **les places d'opérations lourdes simultanées** (`API_MAX_LOURDES_SIMULTANEES`) : elles protègent le pool DE LA
  COPIE, que chaque copie a pour elle seule ; les compter au total diviserait la capacité sans rien protéger de plus ;
- **les caches sans invalidation** : N copies font N fois les lectures, aucune ne rend un résultat faux.

🔴 **LE COÛT : UNE ÉCRITURE PAR APPEL COMPTÉ, ET AUCUNE PAR REFUS RÉPÉTÉ.** Concernés : les routes de `/v1` et
`/mcp` (le plafond, une instruction à deux lignes, plus l'usage, une instruction à deux lignes : deux allers-retours
de plus par appel accepté, bornés par le plafond de l'espace, celui de son offre), les
routes coûteuses (gestes manuels, rares), les routes anonymes de la connexion (une par tentative, à deux lignes pour un
essai de mot de passe), la demande de code d'un numéro, et chaque refus de `/ops`. Le plafond par utilisateur, qui voit
passer toute la console, n'y passe PAS. Un refus coûte une écriture la première fois qu'une copie voit la fenêtre
pleine, puis plus rien jusqu'à sa fin (`memoireDesPleines`) ; un refus d'une fenêtre sur deux en coûte une seconde, qui
rend ce que l'autre avait compté. ⚠️ Plus de plafond de clés vivantes sur la connexion : il bornait la MÉMOIRE d'une
copie contre un robot qui invente des adresses ; en base, ces lignes vivent le temps de leur fenêtre (une minute, dix
pour le filet d'une adresse, un jour pour les liens de réinitialisation) et la tâche `compteurs-debit` efface les
échues toutes les cinq minutes. Le fusible contre une telle rafale est au bord : la règle de débit Cloudflare
« Entrées anonymes qui écrivent », par IP (§ 7, tableau des gardes).

🔴 **UN ESSAI DE MOT DE PASSE SE COMPTE SUR LE RÉSEAU DU CLIENT, JAMAIS SUR `req.ip`** (lot E de l'audit de sécurité,
2026-11-16). Fastify tourne sans `trustProxy` : `req.ip` est le frontal de Scaleway pour tout le monde, et une clé
`req.ip::adresse` serait un plafond par adresse pour toute la plateforme, qu'un anonyme remplit pour fermer la connexion
du titulaire. `compterEssai` (`src/auth/tentatives.ts`) sert la connexion (entrée `/ops` comprise) et l'inscription d'une
adresse connue avec les MÊMES clés, pour qu'alterner les deux routes ne double rien. Il compte en un appel, toutes les
fenêtres ou aucune :
- le RÉSEAU du client et l'adresse (`reseauDuClient` : l'IPv4, ou le /64 d'une IPv6, lus dans `CF-Connecting-IP`),
  10 par minute (`loginRateLimit`) ;
- le FILET de l'adresse, tous réseaux confondus, 30 par 10 minutes (`FILET_PAR_ADRESSE`) : un refus du réseau ne le
  consomme pas, mais à son rythme permis UN seul réseau le remplit en trois minutes. N'importe qui peut donc imposer le
  défi à n'importe quelle adresse, `/ops` compris, et c'est voulu : il ne peut plus la fermer.

Le filet plein n'est pas un refus : il exige le défi Turnstile (403 `code: 'defi'`), que la console affiche
(`useDefiALaDemande`) et que le titulaire résout. ⚠️ Sans clé secrète (`TURNSTILE_SECRET_KEY`), il n'y a pas de défi et
le filet plein REFUSE, titulaire compris, jusqu'à la fin de sa fenêtre : un seul réseau rouvrirait alors le constat de
l'audit à chaque fenêtre. Le démarrage le dit (`turnstile_inactif`). Avec un jeton, le réseau se compte AVANT
l'appel à Cloudflare : les vérifications sont bornées par réseau ET par adresse (10 par minute), et d'une adresse à
l'autre par la seule règle Cloudflare par IP. Échec fermé, comme l'inscription : Cloudflare muet, le défi échoue, et
Google reste ouvert. ⚠️ **La borne réelle de la force brute** : 30 essais par 10 minutes sans rien résoudre, puis un
jeton de défi par essai. Des services vendent des jetons résolus : au-delà du filet, un attaquant qui paie n'est plus
borné que par réseau (10 par minute et par adresse), sur autant de réseaux qu'il en tient. Le défi arrête le robot qui
ne paie pas, et rend la force brute coûteuse ; il ne la rend pas impossible.

Le mot de passe oublié se compte en deux temps : le RÉSEAU du client d'abord, 10 par minute toutes adresses confondues
(les lignes de l'ADRESSE vivent un jour : sans lui, un robot qui balaie des adresses en écrirait autant que Cloudflare
laisse passer de requêtes), puis l'ADRESSE seule, tous réseaux confondus, et c'est voulu : elle borne les e-mails qu'un tiers fait
partir vers une boîte, 5 par jour UTC (décision de Julien du 2026-11-16, avec son revers : un tiers peut épuiser la
journée d'une adresse, et un lien ne vaut qu'une heure). Dans cet ordre, un refus du réseau n'entame pas les liens de
l'adresse visée. La page « Mot de passe oublié » dit ce refus et l'heure de réouverture (`Retry-After`) ; il ne révèle
aucun compte, compté avant toute lecture. `CF-Connecting-IP` est fiable (§ 7.7 de
`docs/ARCHITECTURE-CIBLE.md`) : le conteneur ne répond qu'avec le jeton d'origine que pose Cloudflare, et l'en-tête
n'est forgeable que par qui détient ce jeton. Si cette garde tombait, le filet resterait la borne de la force brute.

🔴 **Les portes publiques ont leurs propres plafonds, et un plafond ne compte que des clés qui EXISTENT.**
- `/v1` et `/mcp` : un budget GLOBAL (`API_KEY_PREFILTRE_MAX`, clé constante, 600 par minute) freine les empreintes
  jamais résolues par ce process AVANT la requête en base ; une empreinte résolue en est exemptée, sinon une attaque
  qui l'épuise couperait tous les clients. ⚠️ Un démarrage oublie toutes les empreintes résolues : chaque clé et chaque
  jeton actifs repassent une fois par ce budget après chaque déploiement, qui doit donc couvrir en une minute ceux de
  tous les intégrateurs actifs (le pourquoi de 600 : `src/config.ts`). Puis le plafond de l'ESPACE (`src/auth/plafond-espace.ts`, 2026-09-25),
  commun à toutes ses clés : deux fenêtres fixes qui s'appliquent ensemble, comptées toutes ou aucune. Leur valeur
  (`valeurEffective`, `src/auth/plafond-espace.ts`) : le réglage de l'espace, sinon celle de son offre
  (`Limites.appelsMinute` et `appelsHeure`, `src/offres/offres.ts` : 30 et 500 en Free, 60 et 1 000 en Pro), sinon la
  configuration (`API_PLAFOND_MINUTE`, défaut 60, `API_PLAFOND_HEURE`, défaut 1 000, celle de l'Entreprise) ; la
  configuration à `0` éteint aussi l'offre, mais une valeur non nulle ne la bride pas (brider la plateforme est le rôle
  du plafond global). L'offre se lit dans `OffresEnCache` ; illisible, la configuration
  s'applique. Elles se comptent sur l'ESPACE d'une clé résolue (avant la lecture
  de la clé dès qu'elle est connue, l'espace étant retenu avec l'empreinte dans `ClesResolues` ; après la lecture
  la première fois). Une fausse clé n'entre donc jamais dans le compteur. Depuis le lot B, les fenêtres vivent dans
  le compteur PARTAGÉ (calées sur la minute et l'heure pleines, heure de la base) : le plafond est tenu au total des
  copies, et `x-ratelimit-*` disent le compte commun. Il compte des APPELS : le
  travail reste mesuré par le garde d'usage. Un espace peut porter son réglage (`tenant_settings.api_plafond_minute`
  et `_heure`, migration 0181, `null` = défaut, CHECK > 0), lu à travers un cache de 30 s (une lecture partagée par
  rafale ; en cas d'échec, le dernier réglage connu, sinon le défaut) et réglé par `GET`/`PUT
  /ops/plafond-api/:tenantId` (session d'exploitation, note obligatoire, ligne `ops_plafond_api` avec l'état d'avant et `par`,
  et une ligne `api.limites_modifiees` au journal d'audit de l'espace, la seule trace qui survive au conteneur ; le `GET`
  rend aussi la consommation du jour, `null` quand le compteur ne répond pas, lisible dans `/ops` par le lien « quotas API »
  d'un espace ;
  la route pose dans le cache le réglage écrit (`poser`), qui reste le dernier réglage connu si une relecture
  échoue). Refus : 429 `rate_limited`, `Retry-After` = la fenêtre pleine qui se libère le
  plus tard, message qui la nomme avec son plafond ; les `x-ratelimit-*` décrivent la fenêtre la plus proche de
  son plafond. `0` en configuration éteint la fenêtre pour les espaces sans réglage, offre comprise (levier
  d'urgence) ; un réglage d'espace reste appliqué. Le `GET` de `/ops` rend en `defaut` ce qui s'applique sans
  réglage, donc la valeur de l'offre de l'espace. ⚠️ Le cache du réglage, lui, reste par copie : un plafond relevé par `/ops`
  s'applique tout de suite sur la copie qui a servi l'écriture, dans les 30 s sur les autres.
- 🔴 **Le plafond de TOUTE la plateforme** (`src/auth/plafond-global.ts`, lot 14) : un compteur partagé par fenêtre de
  10 secondes, tous espaces, clés et jetons OAuth confondus (`api.zz-plateforme`, triée après celles de l'espace), compté dans la MÊME instruction
  que les deux fenêtres de l'espace (toutes ou aucune : un refus de l'espace ne consomme pas la plateforme, et
  inversement, et la mémoire des fenêtres pleines sert les refus sans écrire). Deux plafonds sur ce compteur : un espace
  de l'offre Base n'est accepté que sous la part Free (`API_PLAFOND_GLOBAL_PART_FREE` %, défaut 50), un espace payant
  jusqu'au plafond (`API_PLAFOND_GLOBAL_PAR_10S`) ; une seule clé suffit parce que la mémoire ne réutilise un refus que
  pour un plafond au plus égal. Une offre illisible compte comme payante. Refus : 429 `rate_limited`, `Retry-After`
  jusqu'à la fin de la fenêtre, message « la plateforme est saturée » ; une part Free arrondie à 0 refuse tout Free sans
  compter. Les refus s'agrègent en mémoire et s'écrivent toutes les 2 s (`api.global-refus|free` et `|payant`, fenêtres
  d'une minute gardées dix), lus par la veille de charge. **`0` éteint** (le défaut du code). La production porte une
  valeur PROVISOIRE dans `.env.prod`, mesurée au banc sur l'infrastructure actuelle, à reposer à la bascule Scaleway
  (`docs/ARCHITECTURE-CIBLE.md`, § 7.8). La clé du relais du Meta Business Agent n'y entre pas (elle n'atteint pas
  `PlafondEspace`).
- **Les quotas QUOTIDIENS par espace** (`src/api/quotas.ts`, migrations 0208 et 0241, décision du 2026-10-04, trois
  familles depuis la spec offres v2) : le plafond compte des appels, le quota le TRAVAIL d'un jour civil de Paris, en
  trois familles, les modèles (`sends.create` en destinataires ; un envoi parti sur le clic d'un oui n'y entre pas, c'est
  un envoi de la console), les réponses
  (`messages.send`) et les fiches (`contacts.batch` en fiches, `contacts.upsert`). 🔴 Les modèles et les réponses sont
  deux familles pour qu'un envoi de modèles qui épuise la sienne ne bloque jamais une réponse. Valeur : le réglage
  d'espace (`tenant_settings.api_quota_modeles_jour`, `_reponses_jour`, `_fiches_jour`, `null` = défaut, CHECK > 0),
  sinon l'offre (`Limites.modelesJour` et `reponsesJour` : 500 et 2 000 en Free, 2 000 et 2 000 en Pro), sinon la
  configuration (`API_QUOTA_ENVOIS_JOUR` pour les deux familles d'envoi, `API_QUOTA_FICHES_JOUR` ;
  `QUOTAS_API_DEFAUT`, 2 000 et 20 000 ; `0` éteint, offre comprise, levier d'urgence). `api_quota_envois_jour`
  (0208) n'est plus lue, à retirer par une migration suivante. Lu dans le MÊME cache que le plafond et réglé par la
  même route `PUT /ops/plafond-api/:tenantId` (cinq champs requis). Compté par le garde d'usage dans la MÊME opération que l'usage : refusé, rien n'est compté, et un
  lot qui dépasserait est refusé en entier. La fenêtre est un jour de Paris (la date dans la clé, l'origine à son
  minuit, sa durée de 23, 24 ou 25 h : `origineMs` du compteur partagé), donc `Retry-After` dit l'attente jusqu'au
  minuit suivant. Refus : 429 `quota_exceeded`. Un envoi est compté APRÈS la clé d'idempotence : un rejeu ou un envoi en
  cours ne compte pas, et un envoi refusé par le quota libère sa clé. Deux conséquences : ces appels n'apparaissent plus
  dans `/ops/usage` (seul le plafond d'appels les voit), et un envoi refusé coûte la pose et la libération de sa clé,
  bornées par le plafond d'appels de l'espace. Compteur en panne : l'appel passe, comme tout le garde, et une alerte
  Telegram (`ServerDeps.alerter`) dit, au plus toutes les 30 min, que les quotas ne sont plus tenus.
- La clé du relais du Meta Business Agent (droit `mba:relais`, attribué par la seule publication) n'entre PAS
  dans ce plafond : elle garde un compteur PAR CLÉ (`API_KEY_RATE_LIMIT_MAX`, sur l'empreinte), pour qu'un
  intégrateur qui charge l'API ne coupe pas les outils de l'agent de Meta en pleine conversation.
- `/w/:code`, `/rcs/callback/:code` et `/widget/:code.js` : AVANT la base, un budget COMMUN
  (`CODES_INCONNUS_PAR_MINUTE`, clé constante, en silence, une instance par porte) freine les codes jamais résolus
  par ce process, et un code résolu en est exempté, comme une clé sur `/v1`. Épuisé, il rend 429, sauf au widget,
  qui rend son script inerte sans cache (la réponse s'exécute dans la page d'un client). APRÈS la lecture, pour
  les deux premières seulement (le widget n'a pas de plafond par code : sa réponse se met en cache 60 s chez le navigateur et le CDN (🔴 chez le navigateur
  GRÂCE À une Cache Rule Cloudflare, « Widget WhatsApp » : `https://api.messagingme.app/widget/*`, Browser TTL
  « Respect origin TTL », posée le 2026-10-03 ; sans elle, Cloudflare impose 4 h à tout `.js`, son Browser Cache
  TTL par défaut, et un réglage changé dans la console met jusqu'à 4 h à apparaître), et son
  rendu se garde 30 s par code dans le process, `cacheCourt`, parce qu'un paramètre de requête contourne le
  premier), le
  plafond par code EXISTANT (`WEBHOOK_IN_RATE_LIMIT_*`, `RCS_CALLBACK_PAR_MINUTE`). Le second se calcule sur le débit RCS d'un run de campagne, et ne tient que parce
  qu'un seul run tourne à la fois par espace ; des tests tiennent le débit, la concurrence par groupe et le
  `groupId` de chaque enfilement. Les envois RCS d'un scénario n'y passent pas : la marge les absorbe. Un code
  déjà résolu prend aussi son plafond AVANT la base (un refus ne coûte plus de lecture), et un budget épuisé se
  journalise au plus une fois par minute. ⚠️ `/r/:code` et `/m/:code` n'ont PAS ce frein, délibérément : leurs
  codes réels sont très nombreux et cliqués en rafale par des contacts, un tel budget y refuserait des clics réels
  après un redémarrage.
- La règle qui les unit : un limiteur consulté AVANT la base sur une clé choisie par l'appelant, avec une table
  bornée, se remplit de clés inventées, et le vrai client, dont l'entrée expire à chaque fenêtre, revient comme
  une clé neuve et se fait refuser. La protection devient un moyen de couper un client.
- Un rappel RCS doit désigner l'agent de son code : sans `channelId`, 403. Le CODE reste l'authentification
  (smsmode ne signe pas ses rappels, et le `channelId` n'est pas un secret) ; exiger le canal ferme la forme la
  plus simple d'un corps forgé, celle qui l'omet.
- Les en-têtes `x-ratelimit-*` ne décrivent que le plafond de l'appelant (sa clé, son compte, son espace). Un
  budget partagé se consomme EN SILENCE (`consommerEnSilence`) : ses en-têtes diraient à n'importe qui où en
  est le budget de tous. Tout limiteur à 0 est désactivé, et ne pose aucun en-tête.
- UNE opération lourde de l'API publique à la fois (`API_MAX_LOURDES_SIMULTANEES`), pour tout le process : un
  lot de contacts prend la moitié du pool. Un autre espace attend donc son tour en 429 ; c'est un choix (la
  réception des messages passe avant l'équité entre intégrateurs). Par COPIE, délibérément : c'est le pool de la
  copie qu'elle protège.

🔴 **Une URL saisie par un client se vérifie DEUX FOIS : sur son TEXTE, et sur ce vers quoi elle RÉSOUT.**
`urlRecuperable` lit le texte de l'hôte (elle refuse `localhost`, les littéraux privés et leurs formes
hexadécimale, entière, IPv6 et IPv4 mappée) ; `resolutionPublique` (`src/lib/adresse-privee.ts`) ferme ce
qu'un texte ne peut pas voir : un nom public dont l'enregistrement A pointe sur les métadonnées du fournisseur
ou sur le réseau Docker. Trois règles la rendent juste : **une seule adresse interdite condamne le nom** ;
**une résolution qui ÉCHOUE ou qui TRAÎNE est un REFUS** ; et une **plage se compare en ARITHMÉTIQUE, jamais
en préfixe de chaîne** (`fe80::/10` fait dix bits, pas quatre caractères). L'inventaire des chemins concernés
est tenu par `tests/lib-adresse-privee.test.ts`, plus par une page qui dérive.
⚠️ **Un refus ne dit pas toujours « interne ».** Un nom introuvable (échec, délai, réponse vide) est refusé pareil,
sans appel, mais son verdict porte `introuvable` : le transport des connecteurs (`src/agent/transport-connecteur-http.ts`)
le range alors en `reseau` (« injoignable », comme un `ENOTFOUND` pendant l'appel), jamais en `adresse_interne`, que
seul un nom qui pointe vers l'intérieur produit. Les confondre fait chercher une faille là où il n'y a qu'une panne.

🔴 **L'adresse se revérifie à l'OUVERTURE de la connexion.** La vérification ci-dessus et l'appel faisaient
deux résolutions distinctes : un DNS hostile pouvait répondre public à la première, interne à la seconde
(« DNS rebinding »). Tout appel HTTP vers une adresse saisie par un client passe donc par `fetchPublic`
(`src/lib/connexion-publique.ts`) : un littéral y est jugé tout de suite, un nom est résolu par un `lookup`
qui refuse l'intérieur, et la socket s'ouvre sur ce qui a été vérifié. Le SMTP d'une boîte d'envoi, qui n'est
pas du HTTP, reçoit sa socket de nous (option `getSocket` de nodemailer) : `ouvrirSocketPublique` applique la
même garde, essaie les adresses vérifiées l'une après l'autre, et laisse à nodemailer le nom d'hôte pour TLS.
Le même test d'inventaire exige ces branchements de chaque chemin, client MCP et SMTP compris, et chaque chemin
HTTP dit au refus à la connexion ce que dit la vérification préalable (redirection refusée comprise).
⚠️ `fetch` et `Agent` viennent du MÊME paquet `undici` : la
production tourne en Node 22 (undici 6 embarqué), le poste en Node 24, et mélanger les deux versions est le
piège. ⚠️ Pour le HTTP, la vérification préalable reste : elle rend un refus lisible, là où un refus à la
connexion ne remonte que comme une panne réseau. Le SMTP n'en a pas : son refus arrive à l'envoi, et le bouton
« Tester » le traduit. ⚠️ Le pare-feu de l'hôte ne protège pas ce chemin : le trafic reste dans
le réseau Docker, il ne traverse jamais l'interface publique.

🔴 **Un corps de réponse distante se lit EN FLUX** (`lireCorpsBorne`), jamais avec `res.text()` suivi d'un test
de taille : le corps entier entrerait en mémoire avant d'être jeté, et `.length` compte des unités UTF-16,
donc un corps d'idéogrammes passe un plafond « en octets » à trois fois sa taille. Ses consommateurs doivent
lire ses TROIS verdicts : `trop_gros`, `casse` (un flux coupé n'est pas un corps vide, sans quoi on annonce un
succès sur une lecture ratée) et le texte. ⚠️ Les clients de NOS API (Meta) n'y passent pas : hôtes
fixes et de confiance.

🔴 **Ce qui est servi est décidé par la SIGNATURE du fichier**, jamais par le type déclaré au téléversement.
Servir un fichier pour ce qu'il prétend être est la façon classique de transformer un hébergeur d'images en
hébergeur de pages : un PDF renommé en `.png` est refusé en **415**. Trois formats seulement (JPEG, PNG, GIF),
pas de SVG, qui est du XML exécutable. La réponse porte `nosniff` et le type réel.

### Le Crédit WhatsApp : payer ses messages sur un solde chez nous

**Responsabilité.** Un espace dont un numéro est sur la ligne de crédit d'un partenaire paie ses messages WhatsApp sur un
solde prépayé chez nous, en micro-euros HT, distinct du crédit IA ; il ne met aucune carte chez Meta. Le partenaire n'est
nommé nulle part dans le dépôt. Spec : `docs/superpowers/specs/2026-10-30-credit-whatsapp-design.md` ; plan :
`docs/superpowers/plans/2026-10-30-credit-whatsapp-notre-cote.md`.

**Points d'entrée.** `src/credit-whatsapp/` (la grille de Meta, le prix d'un message, la garde, l'ajustement à l'accusé,
l'estimation d'un lancement, les conditions d'un espace, les magasins), la fabrique d'envoi (`src/meta/factory.ts`), le
lancement d'une campagne (`src/campaign/lancement.ts`, `schedule-sweep.ts`), les accusés (`src/webhooks/delivery.ts`),
`/ops` (`src/http/ops-credit-whatsapp.ts` : la grille, chargée puis lue prix par prix avec le prix client, la commission,
les numéros d'un espace et leur couverture par la ligne, un numéro posé ou retiré, le solde ou le mois d'une Entreprise, les
envois par jour de Paris sur deux mois et l'export CSV d'un mois, envoi par envoi, lu par pages sur la clé
`(cree_le, id)` ; `src/http/ops-offre.ts` : la commission négociée d'une Entreprise), l'onglet de la
console (`src/http/credit-whatsapp.ts`, module d'espace `creditWhatsapp` : la vue de l'onglet et l'ouverture d'un achat ;
`web/components/OngletCreditWhatsapp.tsx`), l'achat par Stripe (`src/stripe/achat-whatsapp.ts`, `offres-whatsapp.ts`, le
webhook commun `traitement-recharge.ts`), la reprise (`leverPausesCreditWhatsapp`, `src/account/numero-delie.pg.ts`), les
e-mails (`creerAlertesCreditWhatsapp`, `src/emails-produit/alertes.ts`) et Claude (`get_credit`, `buy_credit`,
`get_setup_state`).

**Données** (migrations 0264, 0266, 0274, 0275 et 0276) : `credits_whatsapp` (le solde), `credit_whatsapp_provisions` (une par
envoi : `provisionne`, `rendu` ou `ajuste`, `illimite` pour celle d'une Entreprise, la commission qui l'a chiffrée, et la
demi-heure sous laquelle une régularisation l'a comptée), `credit_whatsapp_mouvements` (achats,
recharges, régularisations), `lignes_credit_whatsapp` (un numéro sur la ligne, arrêté ou retiré), `grilles_meta` et
`grille_meta_tarifs` (les tarifs publiés par Meta, en euros), `credit_whatsapp_reglages` (la commission globale),
`credit_whatsapp_regularisations` (l'écart de chaque jour de Paris entre les volumes de Meta et nos provisions, son
détail, l'alerte partie), `options_credit_whatsapp` (l'abonnement Stripe de l'option d'un espace et ses places relues
payées, une vivante par espace), et sur `tenants` la commission des messages d'une Entreprise.
`tenants.entreprise_open_bar_whatsapp` n'est plus ni lue ni écrite.

**Invariants.**
- 🔴 La garde vit dans la fabrique d'envoi, et tout client Meta se construit là (`tests/credit-whatsapp-inventaire.test.ts`) :
  chaque méthode `send*` d'un numéro sur la ligne prend sa provision AVANT l'appel, par un débit conditionnel atomique
  (`solde − prix >= 0`) ; illimitée, la provision s'écrit marquée, sans débit. Un compte 360dialog n'est jamais gardé.
- Solde = mouvements − provisions non rendues et non illimitées, vérifié en intégration après toute suite d'écritures.
- Un refus net de Meta rend la provision, un refus définitif de la MM API rendu en 500 compris (134100 à 134102,
  `estTerminalMemeEn5xx`) ; une panne réseau la garde (le message est peut-être parti), la régularisation tranche sur les
  volumes de Meta.
- 🔴 Une ligne couvre tout le compte WhatsApp (WABA) de son numéro, parce que Meta attache la ligne au compte : la garde
  lit la ligne du numéro, ou à défaut celle d'un autre numéro du même compte (`PgLignesCreditStore.lireLigne`), donc un
  numéro ajouté ou remplacé dans le compte est provisionné sans geste. Une écriture sur une ligne vide tout le cache des
  lignes. Un accusé lit encore une ligne retirée depuis moins de 35 jours (`ligneDesAccuses`) : un échec ou une gratuité
  arrivés après le retrait rendent la provision du message parti avant. `/ops` lit la couverture d'un numéro par la même
  lecture (`ligneDuNumero`) : la ligne d'un AUTRE espace sur son compte (la garde refuse alors ses envois) et une ligne
  couvrante arrêtée s'y disent ; et une pose est refusée (409) quand le compte du numéro est déjà couvert, une ligne par
  compte.
- L'accusé corrige au mieux : un échec ou un message que Meta ne facture pas est rendu ; une catégorie reclassée, ou un
  service facturé que nous avions compté dans la franchise, est corrigé une fois au prix de la grille ; `delivered` date la
  livraison. Un ajustement manqué ne fait jamais échouer le job.
- Le prix d'un message : la grille en vigueur au jour de PARIS (`grilleEnVigueur`, le même jour que `grilleAu` de la
  régularisation), au marché du pays du destinataire (pour un destinataire sans numéro, le
  code ISO qui préfixe son BSUID, « FR.1349… », que Meta y met pour ça ; au plus cher quand il est illisible), majoré de
  la commission, globale ou négociée par une Entreprise, par une seule formule (`prixClient`) que `/ops` affiche aussi. Les 1 000 premiers messages de service d'un numéro dans
  le mois sont à zéro.
- 🔴 Toute Entreprise est illimitée (décision de Julien du 2026-11-02, spec `2026-11-02-entreprise-illimitee-design.md`),
  lue par `offre_de_l_espace` et rien d'autre (`PgConditionsCreditStore`, son `openBar`) : jamais refusée pour le solde,
  qui ne bouge pas (ni à la prise, ni au retour, ni à la correction d'une provision `illimite`), rien à acheter. Chaque
  message reste provisionné pour la facture du mois : l'onglet affiche « Illimité » et ce coût (`consommationDuMois`, mois
  de Paris, les seules provisions `illimite` : celles d'un espace passé en Entreprise en cours de mois ont été payées sur
  son solde), `get_credit` aussi, `get_setup_state` n'avertit jamais. Un espace qui quitte l'Entreprise retrouve son solde
  d'avant ; `/ops` prévient, au retrait, d'un numéro sur la ligne sans de quoi payer un message
  (`ligneCreditWhatsappSansCredit`). La commission négociée ne vaut elle aussi qu'en Entreprise.
- Un solde nul ou négatif ne laisse rien partir, pas même un message de la franchise : tout s'arrête à zéro, réponses
  comprises.
- Le refus : 402 `whatsapp_credit_exhausted` (solde), 409 `whatsapp_credit_line_inactive` (ligne arrêtée, ou aucune grille
  en vigueur), partout, codes publics de `/v1` compris (`STATUT_PAR_CODE`) ; `POST /v1/sends` les rend avant de créer quoi
  que ce soit : un solde nul avant de résoudre les destinataires (`refusAvantEffets`), puis le premier message réel chiffré
  comme sa provision, pays de son destinataire et catégorie que Meta donne au modèle d'ouverture (`refusPourMessage`, le
  même calcul que `avant`, qui ne provisionne rien). Un 5xx de Meta (hors 134100 à 134102), un délai ou une panne réseau
  gardent la provision (le message est peut-être parti) ; un refus de Meta sous 500 la rend. Une campagne qui bute passe en pause `credit_whatsapp_epuise` ou `ligne_credit_inactive`, jamais en échec ;
  un lancement qui manquerait de crédit est refusé avec ce qui manque, une campagne programmée est mise en pause à son
  départ, sans rien envoyer.
- 🔴 Pas de double envoi : un bloc de scénario lit `refusAvantEffets` avant tout effet (`verifierNumeroWhatsApp`), et un
  refus du crédit au milieu d'un bloc, une fois un effet irréversible passé (envoi, e-mail, appel d'API), devient un refus
  d'étape au lieu d'être relancé : rejoué à la reprise, le bloc renverrait ce qui est déjà parti
  (`tests/credit-whatsapp-bloc-milieu.test.ts`). Les envois, e-mails et appels qui suivent dans la liste ne partent pas ;
  ses étiquettes et ses champs se posent encore, comme après un désabonnement. Au réveil ou à la réponse du contact, le parcours avance si un message
  WhatsApp est parti, sinon il est clos et passe à l'équipe (il ne reprend pas après un achat). Au démarrage, sans
  message WhatsApp parti, le refus est relevé marqué « après effets » (`CreditWhatsappRefusApresEffets`) : la campagne
  résout ce destinataire en échec et se met en pause (un seul contact touché, `tests/campaign-engine.test.ts`),
  l'automation garde son tir.
- L'achat : quatre offres (`wa_50` à `wa_500`, le crédit égal au HT), sans code promo, `metadata.produit = credit_whatsapp`.
  Le webhook aiguille sur ce produit AVANT la recharge IA, ne crédite qu'une fois par session (la table `stripe_paiements`
  commune, donc jamais par les deux voies), refuse un montant qui ne vaut pas l'offre, et n'appelle jamais
  `remonterPlafondApresRecharge` ; une image plus ancienne qui recevrait un produit inconnu alerte au lieu d'acquitter.
  Ouvert à un espace hors Free et hors Entreprise dont un numéro est sur une ligne active (`achatPermis`).
- La reprise : après chaque crédit, les campagnes en pause `credit_whatsapp_epuise` d'un espace dont le solde atteint un
  euro (`SOLDE_REPRISE_CREDIT_MICRO_EUR`, très au-dessus du prix d'un message : un reste qui ne couvre plus un message ne
  relance rien) ou d'une Entreprise (dès son passage en Entreprise dans `/ops`) repartent, en `scheduled` si leur départ était programmé, et seulement si leur numéro
  est encore relié ; un balayage horaire (`credit-whatsapp-reprise`, rôle `principal`) rattrape un avis manqué.
- Les e-mails : `credit_whatsapp_bas` quand un débit, d'un envoi ou d'une régularisation, fait passer le solde sous 10 €
  (occasion : le dernier achat ou la dernière recharge automatique, jamais une régularisation, donc une fois par crédit
  acheté), `credit_whatsapp_epuise`
  sur un refus faute de solde (une fois par jour du fuseau de l'espace, tentée au plus une fois toutes les dix minutes par
  espace et par processus : la garde la lance à chaque refus). Les seuils (10 €, et l'euro de la reprise, du « presque
  épuisé » de l'onglet et de `get_setup_state`) vivent dans `web/lib/partage/credit-whatsapp.ts`. Une alerte ne lève jamais.
- La ligne d'un numéro et la catégorie d'un modèle se lisent par une lecture en vol partagée ; un échec de lecture de la
  catégorie chez Meta est gardé 30 s, pas plus.
- Un compte qui ne reçoit AUCUN `COST` de `pricing_analytics` (un compte payé par la ligne d'un partenaire) a un résumé de
  coût inconnu, jamais « 0 € » ; un compte qui en reçoit garde la lecture point par point.
- 🔴 **Quand Meta ne rend aucun tarif, les écrans de coût prennent la grille de Meta** (`prixFactures`,
  `src/stats/chiffrage.ts`) : son tarif de base France (`prixMetaFrance`), margé comme l'autre. C'est le cas de TOUT compte
  que le client paie lui-même (Meta refuse `pricing_analytics` en code 10 hors BSP, mesuré chez MUTAC le 2026-11-26), d'un
  compte 360dialog et d'une panne. Seulement quand le résumé est ABSENT : un résumé partiel garde ses trous, et une devise
  de compte autre que l'euro ne se mélange jamais à la grille. Sans grille chargée, « sans tarif » comme avant.
  « Détail par template » (`getPricing`) reste, lui, la lecture brute de Meta.
- 🔴 **La régularisation sur les volumes de Meta** (`src/credit-whatsapp/regularisation.ts`, tâche horaire
  `credit-whatsapp-regularisation` du rôle `principal`) est le seul filet de ce que la garde et l'accusé ne voient pas
  (une provision en doute, un accusé perdu, un message jamais livré, un rejeu qui envoie deux fois, un envoi hors
  Messaging Me). Meta ne rend le COÛT que de notre propre compte, jamais d'un compte client (code 10, mesuré) : elle lit
  donc ses VOLUMES par demi-heure (numéro, pays, catégorie, type, palier) et les chiffre par `prixMessage`, à la grille
  en vigueur CE JOUR-LÀ (`grilleAu`), avec l'offre et la commission de la plupart des provisions du jour
  (`conditionsDuJour` ; celles du moment quand aucune ne les porte, avant la 0275) : un changement d'offre ou de
  commission depuis ne fait pas tomber le jour du côté de la nouvelle. Elle ne recalcule que la veille et l'avant-veille
  de Paris (le jour en cours, jamais : ses volumes arrivent en retard), sur les seules demi-heures ENTIÈRES couvertes par
  une ligne (celle qu'entame la pose ou le retrait contient des messages payés par la carte du client), et range nos
  provisions par leur livraison, à défaut leur création. 🔴 Une provision comptée est FIGÉE dans sa demi-heure
  (`tranche_regularisee`) : une livraison connue plus tard ne la recompte pas dans un autre jour, et un accusé ne la rend
  ni ne la corrige plus (l'écart de son jour porte déjà ce que Meta a facturé pour elle). L'écriture relit la somme des
  provisions figées et n'écrit rien si un accusé l'a changée depuis la lecture de la passe : la passe suivante recalcule.
  L'écart d'un jour REMPLACE le précédent, sous un verrou par espace et par jour (`verrouRegularisation`) : un prépayé
  reçoit le mouvement `regularisation` du jour et le solde suit ; une Entreprise n'a aucun mouvement, l'écart va au mois
  à facturer (`consommationDuMois`, l'onglet « Crédits » de `/ops`). Des volumes illisibles, une grille absente ou un
  message impossible à chiffrer n'écrivent rien. Un écart positif au-delà de 0,50 € et de 2 % du jour (des envois que
  nous n'avons pas vus) prévient Julien une fois par jour, et un solde prépayé sous -50 € aussi (il fait retirer la
  ligne ; jugé sur l'offre du moment, pas sur celle du jour). Hors de son champ : les paliers de volume tant que seule la
  grille de base est chargée, et l'e-mail au client (avant l'ouverture).
- 🔴 **L'option, 30 € HT par numéro et par mois** (lot 4a, `src/stripe/option-credit-whatsapp.ts`, migration 0276) : un
  abonnement Stripe mensuel à part, dont la quantité est le nombre de PLACES ; une place est un NUMÉRO couvert par une
  ligne `'option'` (décision de Julien du 2026-11-03), alors qu'une ligne couvre tout son compte. Le Pro et le Business y
  ont droit, jamais la Free ; une Entreprise n'en a pas besoin. 🔴 Elle se prend par UNE règle (`optionPrenable`,
  `src/offres/formule-payee.ts`, décisions de Julien du 2026-11-10, plan `2026-11-10-credit-whatsapp-vente-libre-service.md`) :
  un Pro au statut actif DÈS LE DÉBUT de son essai de 14 jours, même quand l'arrêt de sa formule est déjà programmé (il la
  paie tout de suite, la formule se facture au bout de l'essai), et un Business confirmé (sa date d'essai effacée,
  `tenants.offre_business_essai_fin_le`, migration 0278, posée et confirmée dans `/ops`, qui refuse en 400 une date sur un
  espace que l'écriture ne laisse pas en Business) ; sinon 409 `option_apres_essai` (un Business en essai, que Julien
  confirme), ou `formule_en_retard` pour un Pro vivant en retard de paiement (`formuleEnRetard`, la vraie raison, décision
  du 2026-11-09), avant toute session Stripe. Un essai non payé arrête l'option à la clôture de la formule par Stripe, sans
  remboursement : la fin de droit, le mois payé de l'option couvrant les relances. La prise reste ouverte jusqu'à la fin
  programmée d'un Pro résilié (décision du 2026-11-09) : la fin de droit résiliera alors l'option sans rembourser le mois
  entamé. La prise, l'état des cartes (`a_prendre` pour un Pro en essai), la vue de l'onglet (`option.prisePossible` ;
  `option.formulePayee` dit seulement la formule payée) et la reprise après un arrêt (`repriseOuverte`) lisent cette même
  règle : un écran ne vend jamais ce que la prise refuse. Stripe d'abord, sans essai, codes promo fermés, une place
  ajoutée n'existe que relue payée (`pending_if_incomplete`), un retrait s'applique sans prorata et jamais sous les
  numéros couverts. Le webhook l'aiguille par sa marque APRÈS le Pro et AVANT le numéro (qui acquitte en silence ce
  qu'il ne reconnaît pas), et relit ses places chez Stripe à chaque événement ; un paiement qu'il ne peut ni relire ni
  enregistrer, une option finie chez nous que Stripe dit vivante, ou une facture d'une option finie réglée APRÈS sa fin
  chez nous (réglée avant, elle payait un mois entamé ; `status_transitions.paid_at` comparé à `finieLe`), alerte
  Julien. La garde refuse (`ligne_inactive`, avec
  la raison « pas de place dans l'option », `detail: 'place_manquante'`, sous le même code d'API) un numéro d'une ligne
  `'option'` au-delà des places, rangés par le numéro de la ligne puis l'ancienneté, délié exclu
  (`numerosCouvertsParOption`, `src/credit-whatsapp/places.ts`) ; ni une Entreprise ni une ligne `'ops'` ne comptent
  de places. Les pauses de campagne `ligne_credit_inactive` se lèvent à chaque enregistrement d'une option qui y a droit
  (prise, reprise, rejouée), à des places notées en plus et à une pose dans `/ops` (`leverPausesLigneCredit`, seulement
  si l'espace a une ligne active et un numéro relié ; dans `/ops`, une levée qui échoue est journalisée sans faire échouer
  la pose) ; une campagne d'un numéro encore hors des places y retourne au premier envoi. Dans `/ops`, la pose d'un Pro ou d'un Business consomme des places, tout le compte devant y tenir (409
  `places_manquantes`), sauf une pose FORCÉE et signée, dont la ligne reste `'ops'`. La fin : plus aucune offre qui y
  donne droit (la fin d'un Pro sans Business ni Entreprise, le retrait d'une offre posée à la main) la résilie tout de
  suite sans avoir (`finDeDroitOption`), Stripe qui abandonne un impayé la finit (un `unpaid`, qu'il garderait vivant et
  prélèverait encore, est d'abord résilié chez lui, `resilierOptionChezStripe`, relu sur toute erreur comme la fin de
  droit : sans confirmation, une alerte « à vérifier » et la fin quand même, sans levée) ; ses lignes sont alors arrêtées, pas
  retirées, 🔴 jamais celles d'une Entreprise (`illimite` du traitement du webhook) : la garde lit l'arrêt d'une ligne
  AVANT l'illimité, et une Entreprise n'a besoin d'aucune option. Chaque enregistrement d'une option relit d'abord le droit
  (`finDeDroitOption`) : une option payée sans offre qui y donne droit (un Checkout ouvert pendant l'essai du Pro, réglé
  après sa fin) est résiliée et ses lignes restent arrêtées ; ses admins reçoivent un e-mail sans promesse
  (`option_wa_sans_droit`, une fois par abonnement), seulement une fois la résiliation faite chez Stripe, et Julien une
  consigne unique, « remboursement à décider » (décision du 2026-11-04 : au cas par cas), l'un et l'autre AVANT d'écrire
  la fin (l'avis `deleted` que notre résiliation déclenche peut l'écrire avant nous). 🔴 Une résiliation ne se compte
  que RELUE : sur toute erreur de Stripe (une réponse perdue, un 500, le 409 de la clé d'idempotence, un arrêt déjà fait),
  l'abonnement est relu ; résilié, la suite est la même ; sinon, ou illisible, « à vérifier » : la fin est écrite, les
  lignes arrêtées, et Julien résilie à la main et prévient les admins, sans e-mail. Rien ne lève : un rejeu de Stripe
  retombait sur un abonnement déjà résilié (la session relue n'y repasse plus) ou sur le même 500, que la clé
  d'idempotence garde 24 h. Une seule fin de droit à la fois par espace ET par cas (verrou court
  `option.fin:<cas>:<espace>`, `en_cours` pour la seconde, qui laisse faire la première) : la consigne ne part qu'une fois,
  et une fin du Pro traitée au même instant ne fait pas taire une option payée sans droit. Son bail (3 minutes) reste plus
  long que le pire cas qu'il protège : la résiliation et sa relecture (deux délais HTTP de 30 s) et trois alertes. 🔴 La fin de droit prend son cas en paramètre
  requis (`fin_de_droit` ou `payee_sans_droit`), et le webhook la reçoit par `brancherFinDeDroit` : une flèche à un
  paramètre avalerait le cas en silence. Avec le droit, il relance les lignes que la fin d'une
  précédente avait arrêtées (`relancerLesLignesDeLOption`), à chaque enregistrement et pas seulement le premier, pour
  qu'un rejeu de Stripe refasse une relance interrompue. Poser l'Entreprise ne résilie pas l'option : la
  fenêtre de `/ops` l'annonce (`optionCreditWhatsappVivante`), Julien la résilie chez Stripe. Une seule ligne en cours
  par compte WhatsApp, tenue par la base (`lignes_credit_whatsapp_un_compte_uidx`). La vente s'ouvre quand
  `STRIPE_PRIX_OPTION_WA` est posé : l'onglet paraît alors pour tout Pro et Business. ⚠️ L'onglet n'est donc plus
  « un numéro sur la ligne » : Claude (`get_setup_state`, `get_credit`) lit `surLaLigne`
  (`src/credit-whatsapp/achat-permis.ts`), jamais l'onglet, sans quoi le solde à zéro d'un Pro sans ligne passerait pour
  des envois coupés ; l'onglet, de son côté, ne dit jamais « épuisé » à un espace sans numéro sur la ligne.
- 🔴 **« Qui paie vos messages à Meta ? »** (révision du 2026-11-04, lot B) : l'état du Crédit WhatsApp d'un espace
  (`etatLigneCredit`, `src/credit-whatsapp/etat-ligne.ts`) vaut `free`, `essai` (l'option ne se prend pas encore : un
  Business en essai, ou une formule Pro en retard de prélèvement), `a_prendre` (un espace Pro dès son essai, ou un
  Business confirmé, sans option ; une Entreprise sans ligne ni numéro qui attend la sienne, sur demande ; un numéro
  connecté en direct avec sa carte n'y passe jamais, la fenêtre du partenaire ne se rouvrant pas à un espace qui a déjà
  un numéro), `en_attente`
  (l'option payée, aucune ligne posée), `active` ou `arretee` (toutes ses lignes arrêtées).
  `GET /tenants/:tenantId/credit-whatsapp/etat`, lisible par tout membre et fermé à la Free comme tout le module, le rend
  avec `enVente` (l'option se prend en ligne) et `avecApplication` (tous les numéros non déliés de l'espace gardent
  l'application, `tousGardentLApplication`, décision 8 ; la vue de l'onglet porte le même champ). La console en tire deux
  cartes (`web/components/QuiRegleMeta.tsx`), la première question du guide du numéro sur Connecter WhatsApp. 🔴 Sans
  numéro, ce tunnel est la SEULE porte vers la fenêtre de Meta : l'Accueil n'a qu'une carte, « Continuer la mise en
  service », en tête de page (`ReprendreMiseEnService`, `web/app/accueil/page.tsx`, avec la clé 360dialog), et
  l'interrupteur « Numéro WhatsApp » de Canaux et services y mène aussi (`connecter_numero`) ; une entrée qui ouvrirait
  la fenêtre en direct rendrait la question du paiement facultative. La carte du moyen de paiement chez Meta (« Je mets un moyen de
  paiement (Visa / Mastercard) sur mon compte Meta Business », avec ses deux liens, `QUESTION_PAIEMENT.carte`) ouvre le
  guide une fois CHOISIE : aucune voie n'est choisie d'avance, et sur Connecter WhatsApp la page est un tunnel d'étapes
  (`EtapeTunnel`, `web/components/FilLigne.tsx`) : la formule (faite), la question du paiement, puis la connexion du
  numéro, qui n'apparaît qu'après la réponse ; seul un numéro fourni déjà en route (payé ou attribué) reprend sans
  reposer la question. Les deux réponses sont à égalité avant le choix ; la carte choisie, la ligne de crédit passe en
  retrait et la page dit que la carte se pose après la connexion (`CARTE_PLUS_TARD`). L'encadré « Avant de commencer,
  chez Meta » (`EncadreChezMeta`) n'est pas dans ce tunnel (`choixInitial` nul) : ses questions le disent une à une ;
  il reste sur `/brancher` et sur la voie de la ligne. Elle cède la place quand une ligne est payée ou posée. 🔴 « Crédit WhatsApp » reste grisée « sur demande » tant que l'option n'est
  pas en vente, dans TOUS les états, essai compris : jamais « Prendre l'option » pour une option qui ne se prend pas en
  ligne. En vente, un Pro la prend dès le début de son essai (`a_prendre`) ; un Business en essai et un Pro en retard
  lisent la raison du refus du serveur (`raisonAttenteOption`, `web/lib/offre.ts`), et l'onglet décide sur
  `option.prisePossible`, jamais sur `formulePayee`. L'option payée, la fenêtre du partenaire demande « Votre numéro, ou
  le nôtre ? » (`QUESTION_LIGNE_NUMERO`) : le sien après la phrase validée de Julien, le nôtre par le parcours du numéro
  fourni ouvert par la même fenêtre (`ParcoursNumero` avec `parLaLigne` : la solution du partenaire, la fin par la ligne,
  ses conditions chez Meta sans carte, jamais `fourni_application`). Une Free l'est sans lire la route (402), par la vue de l'offre. Prise depuis une carte, l'option compte
  un numéro et ramène sur Connecter WhatsApp (`origine: 'connecter'`, le corps d'avant sans elle), dont le retour garde la
  prise fermée jusqu'à relire l'option. `get_setup_state` tait `carte_meta_a_regler` en `active`, et en `en_attente` sauf
  pour un numéro connecté avec sa carte (`numeroAvecCarte`, que la ligne ne prendra jamais). La même
  question se pose sur la vitrine (`scripts/vitrine/tunnel-textes.ts`, une réponse grisée par formule, `Reponse.grisee`)
  et dans la skill de mise en service du plugin, aux mêmes mots (`tests/questions-numero-vitrine.test.ts`) ; chaque voie
  qui garde l'application y dit qu'on paie Meta avec sa carte.
- 🔴 **La fenêtre du partenaire** (lot E, plan `2026-11-09-credit-whatsapp-fenetre-du-partenaire.md`). La fenêtre de Meta
  ouverte avec la solution multi-partenaires du partenaire de la ligne (`extras: { setup: { solutionID }, featureType: '',
  sessionInfoVersion: '3' }`, `optionsFenetreMeta`, jamais en coexistence) : le compte qu'elle connecte est partagé avec
  lui, qui y branche sa ligne ; seule notre application envoie. 🔴 L'identifiant (`META_SOLUTION_ID`, des chiffres ou
  rien, contrôlé au démarrage ; vide, ou l'inscription non configurée = fermée à tous) ne part que par
  `GET /embedded-signup/config`, réservée à un administrateur ou au lien de Claude Code (`adminOuLien`), et seulement à
  l'espace que `solutionDuPartenaire` désigne (`src/credit-whatsapp/fenetre-partenaire.ts`) : un droit à la ligne
  (`droitALaLigne` : une Entreprise ; une formule Pro, essai compris, ou un Business, avec une option vivante et une place
  libre ; jamais une Free) et AUCUN numéro rattaché, délié compris, comme pour `hasNumber` et `linkTenant`. 🔴 Un
  numéro déjà là ne la rouvre jamais : Meta refuse qu'un compte que notre application sert déjà en direct repasse par la
  fenêtre (mesuré le 2026-11-13 sur MUTAC, essai 257 : #2494156, « A paid messaging account already exists for this
  partner », un compte de messagerie par partenaire ; et `POST /<compte>/set_solution_migration_intent` rend 400,
  sous-code 2593118, un geste réservé au partenaire qui a intégré le compte). Les reconnexions qui le tentaient (l'onglet
  d'une formule Pro, le lien d'une Entreprise) sont retirées ; seule voie connue, non éprouvée : retirer notre compte de
  messagerie direct, puis la fenêtre (modèles et agent de Meta à refaire), au Support. À l'inverse, un compte servi par
  un AUTRE fournisseur passe par la fenêtre (essai 258) : un compte de messagerie neuf à nous, à côté du sien. **Un
  numéro connecté avec sa carte** (`numeroAvecCarte`, même fichier : un numéro Meta rattaché, délié compris, qu'aucune ligne ne
  couvre et qui n'attend pas la sienne, coexistence comprise) **ne se voit plus vendre l'option** (décision de Julien du
  2026-11-13) : la prise la refuse (`numero_avec_carte`, avant les refus de la formule : sa raison est définitive), l'onglet rend `prisePossible`
  faux et `numeroAvecCarte`, l'état des cartes `numeroAvecCarte` (jamais pour une Free ; une lecture en panne y vaut
  faux, journalisée `numero_avec_carte_illisible`, la prise relisant), et l'e-mail comme le bandeau de la conversion
  (`BandeauLigneCredit.tsx`) se taisent ; la carte et l'onglet disent le texte validé (`NUMERO_AVEC_CARTE`, `QuiRegleMeta.tsx`), et la carte chez Meta
  d'un espace qui a droit à la ligne avertit avant la connexion (`AVERTISSEMENT_CARTE`). Une règle qui ne se lit pas
  ferme la fenêtre, journalisée (`fenetre_partenaire_illisible`), sans faire échouer la configuration ni l'état des
  cartes. La route de l'état des cartes n'en dit qu'un booléen (`fenetrePartenaire`). Sans numéro, la carte « Crédit
  WhatsApp » de Connecter WhatsApp montre alors « Connecter mon numéro » et devient la voie active ; dans
  l'onglet, une place payée sans numéro (`PlaceLibre`, un administrateur, la configuration lue seule) mène à Connecter
  WhatsApp quand la fenêtre est ouverte, au Support sinon. La carte chez Meta se reprend
  d'un clic, et le bouton du partenaire, resté en second, referme
  son guide dans le même clic que la fenêtre, sans recharger la page (chaque voie porte sa connexion ; seule celle dont
  le bouton a ouvert la fenêtre en envoie la fin). Le crochet refuse d'ouvrir la fenêtre sans identifiant, jamais une connexion
  directe à sa place. `POST /embedded-signup/complete` reçoit `parLaLigne` (la trace d'audit `numero.connecte` le garde),
  relit le droit (sans la condition « aucun numéro », et sans compter parmi les couverts le numéro qui vient d'arriver)
  et la ligne qui couvre déjà le compte, toute origine et tout espace (`ligneDuNumero`, la lecture de la pose de `/ops`),
  puis alerte Julien (`connexionParLaLigne`). 🔴 **La ligne du partenaire s'attache par SON API, à notre demande**
  (`src/credit-whatsapp/attache.ts`, plan `2026-11-12-credit-whatsapp-attache-par-l-api.md`) : elle ne s'attache jamais
  d'elle-même (essai réel 236), nous en payons la consommation, donc nous seuls décidons quels comptes y sont branchés.
  Trois appels sur un compte WhatsApp, un jeton JWT HS256 (`iss` = notre émetteur, `aud` = `whatsapp-cloud`, cinq
  minutes) : attacher (`PUT`, jusqu'à 11 s mesurées, d'où 30 s de délai ; rejouable sur une attache faite par elle,
  refusé par Meta, « is already using a payment method », sur un moyen de paiement qu'elle n'a pas posé), vérifier (`GET`,
  `creditLineAdded`), retirer (`DELETE` ; « Credit line is not attached » se lit comme déjà retirée). Les trois
  variables `LIGNE_PARTENAIRE_URL`, `_EMETTEUR` et `_SECRET` (secrète), toutes ou aucune, contrôlées au démarrage ; ni
  l'adresse ni le partenaire ne s'écrivent dans le dépôt. **La pose** (`poserLaLigne`, `src/credit-whatsapp/pose.ts`, la
  MÊME pour `/ops` et la connexion : mêmes contrôles, mêmes places, mêmes refus) refuse un numéro déjà sur la ligne,
  puis attache ET vérifie la ligne du partenaire AVANT de poser la nôtre. 🔴 **Une attache refusée ou coupée se RELIT
  d'abord** (`attacherEtVerifier`) : trouvée en place (là avant nous, ou faite malgré la panne), la nôtre se pose sans
  rien retirer. Refusée parce que Meta voit déjà un moyen de paiement (`MoyenDePaiementEnPlace`), elle se retire par
  l'API puis se redemande UNE fois ; refusée encore, la pose le dit (une carte, ou la ligne d'un autre fournisseur, à
  retirer dans « Billing & payments ») sans rien retirer de plus. Une attache non confirmée autrement (refusée et relue
  absente, démentie, ou dont la vérification lève) ne pose rien (422, la cause dite) et se RETIRE, car elle a pu se faire
  quand même ; une pose qui lève après l'attache la retire aussi. **Le retrait** dans `/ops` retire la ligne du partenaire AVANT la nôtre,
  lue en base et non par le cache de 5 s : la nôtre retirée, la garde ignore le numéro, et ses envois partiraient sans
  provision. Une panne garde donc la nôtre (422) ; « déjà retirée » laisse continuer. **Un compte que le partenaire ne
  voit pas** (erreur Graph 100/33, mesurée sur un compte inconnu, `CompteInconnuDuPartenaire`) ne peut ni porter sa
  ligne ni en être retiré par son API, et réessayer n'y change rien : la pose le refuse sans rien retirer, le retrait
  retire la nôtre et alerte Julien. **La fin de l'option** (fin de droit et webhook de Stripe,
  `arreterLesLignesEtLeursAttaches`) retire l'attache APRÈS l'arrêt (la garde refuse les envois d'une ligne arrêtée) ;
  **la reprise** la rattache, vérifiée (`relancerLesLignesEtLeursAttaches`) ; une panne de ces deux-là alerte Julien sans
  faire échouer le geste. Sans les variables, la pose de `/ops` ne touche pas au partenaire.
  **À la connexion (V3)**, dans le cas « à poser » (un droit, aucun compte déjà couvert, hors coexistence), la ligne se
  pose seule, et l'alerte dit la pose et l'attache vérifiée. 🔴 Le numéro est marqué AVANT la pose (2026-11-13) : la pose
  attend l'attache du partenaire (des secondes, jusqu'à cinq appels), et sans marque ni ligne il se lirait pendant ce
  temps connecté avec sa carte (`numeroAvecCarte`, que Claude lit en suivant la connexion) ; la ligne posée éteint la
  marque aussitôt (les deux dates prises en base). Cette pose
  automatique n'existe qu'avec l'API configurée ; `CREDIT_WA_POSE_AUTOMATIQUE=false` (défaut `true`, sans déployer) est
  son levier d'urgence. Éteinte, refusée ou en panne (`pose_a_la_connexion_impossible`), le numéro attend dans la liste
  de `/ops`, et l'alerte en ajoute la cause ; dans le cas « à poser », elle dit alors de poser dans `/ops` (qui attache)
  si l'API est configurée, sinon de demander l'attache au partenaire, puis de poser quand il la confirme ; un compte déjà sur une ligne ACTIVE de l'espace (citée par son numéro), vérifier l'attache : là, « Ne pas
  poser » lève l'attente ; absente, retirer la nôtre jusqu'à elle, puis la reposer ; sur une ligne ARRÊTÉE de l'espace
  (citée par son numéro ; la garde refuse ses envois), comme sur celle d'un AUTRE espace, nommé avec le numéro de sa
  ligne (`getTenantName`), vérifier l'attache d'abord, puis retirer et poser dans le même geste ; un numéro en
  coexistence (il garde l'application, et la pose le refuse) ne passe pas sur la ligne, et cette connexion ne le marque pas : rien à
  poser ; sur un compte déjà couvert, une ligne arrêtée ou celle d'un autre espace, son alerte dit de ne rien retirer, ne
  rien poser, ne rien demander au partenaire sans décision (retirer sans pouvoir poser ouvrirait des envois payés par le
  partenaire, sans provision), et dans les autres cas elle le dit en plus de l'absence de droit ou de la cause ; un compte relié
  sans numéro, rien à poser (le numéro connecté ensuite par la fenêtre a sa propre alerte) ; sans droit, ne rien poser et
  demander au partenaire de ne rien attacher ; la fenêtre fermée chez nous (variable vide, page restée ouverte) ou un
  droit illisible, l'alerte le dit. Le numéro n'est marqué (`phone_numbers.par_la_ligne_le`, migration 0285 : il attend
  sa ligne) QUE dans les cas qui attendent (`CAS_QUI_ATTENDENT` : « à poser », « ligne arrêtée », « autre espace », et la
  ligne active dont l'attache reste à vérifier), puis relu (`marquerPuisRelire`) : l'alerte dit ce que la marque a FAIT
  (il attend dans la liste ; il n'y attend pas ; il n'est pas, ou plus, de l'espace ; une marque ou une relecture en
  panne, au journal), jamais la seule décision de marquer, et ne promet « Ne pas poser » que s'il y attend. Une marque qui
  ne trouve pas le numéro dans l'espace se journalise en avertissement (`marque_par_la_ligne_absente`). 🔴 Une ligne de l'espace posée depuis
  la marque l'éteint pour de bon : retirée ensuite, l'Entreprise relit « sur demande » et le conseil de sa carte chez
  Meta (`numerosDeLEspace`, `attendLigne`, requis dans les types ; le rouge de la relecture du lot E5). Ce prédicat est
  écrit une fois (`ATTEND_LIGNE_SQL`, `src/credit-whatsapp/lignes.pg.ts`) et sert aussi la liste « En attente de leur
  ligne » de la carte Crédit WhatsApp de `/ops` (`GET /ops/credit-whatsapp/en-attente`, tous espaces) : le geste à faire
  ne dépend pas de Telegram. Une ligne qui ne viendra pas (le partenaire n'attache pas, le client renonce), ou une
  attache vérifiée sur un compte déjà couvert, se lève par « Ne pas poser » dans cette liste
  (`POST /ops/credit-whatsapp/en-attente/:tenantId`, une note) : l'attente s'efface, par le même prédicat, et le journal
  de l'espace en garde la trace sans la note, qui reste au journal du serveur (`ops.attente_ligne_abandonnee` :
  l'administrateur de l'espace lit ce journal, et une note peut nommer le partenaire). L'espace relit alors ses lignes :
  une Entreprise sans ligne, « sur demande » et le conseil de sa carte chez Meta ; un compte déjà couvert, sa ligne, qui
  couvre bien son numéro (« payés par votre Crédit WhatsApp », à juste titre) l'attache vérifiée seulement : sans attache,
  « Ne pas poser » laisse notre ligne en place, et le client paierait deux fois (sa carte chez Meta et notre provision) ou
  Meta refuserait ses envois ; on retire alors la nôtre, et le numéro reste dans la liste jusqu'à ce qu'on la repose,
  l'attache confirmée (la carte de `/ops` le dit) ; une Entreprise qui ne garde que la ligne
  active d'un ancien numéro d'un AUTRE compte WhatsApp, « payés par votre Crédit WhatsApp » aussi, sans que son numéro
  soit couvert ; une option payée sans ligne reste en attente. 🔴 « Ne pas poser » est refusé (409, `couvert_autre_espace` ou `couvert_arrete`) tant que
  la ligne d'un AUTRE espace, ou une ligne ARRÊTÉE de l'espace, couvre encore le compte : la garde refuse ses envois, et
  l'attente effacée, plus rien ne le rappellerait. Le refus nomme la ligne qui bloque (`ligne` : l'espace, son nom, le
  numéro de la ligne) et dit de ne la retirer qu'une fois la ligne du partenaire détachée, ou en posant la nouvelle
  dans le même geste : retirée seule, elle ouvrirait des envois payés par le partenaire sans provision. Une fin
  `parLaLigne` que notre serveur refuse, ou qu'une erreur interrompt (avant de remonter en 500), alerte aussi
  (`fenetreRefuseeParLaLigne`) : le compte est peut-être déjà partagé ; la cause d'un refus est écrite au journal du
  serveur (`fenetre_partenaire_refusee`), que l'alerte cite. Interrompue, la connexion a pu rattacher son numéro : le
  numéro annoncé s'il est rattaché, et nul autre (`linkTenant` refuse un second numéro : un autre rattaché est étranger à
  cette connexion) ; sans annonce, le seul rattaché du compte du corps, et sans compte non plus, le seul de l'espace
  (`numeroDeLaConnexion`) ; une annonce mal formée n'est pas une annonce absente : un numéro mal formé n'a rien pu
  rattacher, un compte mal formé sans numéro annoncé ne retombe sur aucun de ces replis, et un numéro bien formé se cherche
  par lui-même, son compte fût-il mal formé. Il est marqué selon les règles de la connexion, jamais en coexistence, puis relu (rejouée, la
  marque garde son premier moment, qu'une ligne posée depuis a pu éteindre), et l'alerte dit ce qu'en sait la liste : il
  y figure, il n'y est pas (marque éteinte ou attente levée), cette connexion ne l'y a pas mis (rien à poser,
  coexistence), aucun numéro de cette connexion (dont un numéro parti de l'espace avant la relecture), ou une lecture en
  panne qu'elle ne prétend pas savoir. Une alerte de connexion en coexistence ne promet jamais la liste, et ne prétend pas
  non plus qu'il en est absent : une connexion antérieure a pu le marquer, `linkTenant` garde cette marque en réécrivant
  la coexistence, et la liste ne regarde pas la coexistence. Décision de Julien du 2026-11-11 : un numéro en coexistence
  n'entre pas dans la liste, même quand une ligne arrêtée ou celle d'un autre espace bloque ses envois ; l'alerte suffit.
  Le refus et l'interruption ont chacun leur retenue, une alerte par espace et par demi-heure (`RETENUE_ALERTE_REFUS_MS`,
  des verrous courts ; une alerte retenue se journalise ; une alerte que Telegram n'a pas reçue rend la sienne, jamais
  une alerte incertaine, délai dépassé ou coupure en cours, qui a pu partir ; une connexion jamais établie, adresse
  introuvable ou refusée, compte pour non reçue : `envoyerTelegram`, `src/ops/telegram.ts`) ; un refus se dit par un
  libellé fixe par statut, jamais par le message de Meta, et le compte n'est cité que s'il est fait de chiffres : la fin
  vient du navigateur. Une alerte que Telegram ne reçoit pas se journalise par son cas, jamais par son texte, qui porte le
  numéro affiché (`alerte_fenetre_partenaire_perdue` ; `alerte_fenetre_partenaire_incertaine` pour une alerte
  incertaine). Une Entreprise dont un numéro attend sa ligne lit `en_attente` (`etatLigneCredit`, AVANT ses lignes : une
  ligne d'avant la marque peut couvrir le compte, arrêtée ou active à vérifier, et l'attente prime ; Claude, par
  `get_credit`, et l'onglet lisent les lignes seules, et disent `envois_arretes` pour une ligne arrêtée, ce qui est vrai,
  la garde refusant ses envois jusqu'à la nouvelle ; une ligne active les y dit sur la ligne, ses envois partant et se
  provisionnant pendant que seule la carte attend, jusqu'au « Ne pas poser » ou à une ligne reposée) : la carte dit
  « Votre ligne s'ouvre sous 24 h ouvrées »,
  l'Accueil et `get_setup_state` ne lui demandent pas sa carte chez Meta (`creditPaieMeta`). La pose automatique attend
  la réponse du partenaire sur son mode d'attache.
- 🔴 **La conversion et l'arrêt dits au client** (révision du 2026-11-04, lot C). La conversion
  (`signalerConversion`, `src/credit-whatsapp/conversion.ts`) a trois appelants : le démarrage de la formule Pro avant la
  fin de son essai, APRÈS la fin notée en base ; `/ops`, au passage d'un Business à confirmé ; le webhook, par
  `signalerConversionDuPro`, à chaque facture de période payée de la formule Pro (jamais la facture à 0 € d'un essai ni le
  prorata d'un siège) et à chaque mise à jour d'un Pro actif (ce qui rattrape un essai écourté au tableau de bord de
  Stripe, ou une fin d'essai que le démarrage n'a pas pu écrire). 🔴 Le webhook ne la dit qu'à son MOMENT : dans les
  `FENETRE_CONVERSION_JOURS` (25) qui suivent la fin de l'essai du Pro, sinon sa souscription, et jamais avant : une fin
  d'essai encore à venir veut dire un essai qui court, rien de payé, à cinq minutes de tolérance près entre l'horloge de
  Stripe et la nôtre (`TOLERANCE_HORLOGE_MS` : la fin d'un essai écourté vaut l'instant de Stripe, que notre horloge peut
  suivre de quelques secondes, et rien ne la rattraperait). La réservation de l'occasion `conversion` est par
  personne et purgée à treize mois, et sans cette fenêtre un admin arrivé plus tard, puis tous les admins un an après,
  recevraient l'e-mail à une échéance quelconque. Elle relit ensuite l'offre sans cache et l'état des cartes (`a_prendre`
  seulement : jamais un espace qui a déjà son option ou une ligne, ni une Free ou une Entreprise ; un espace Pro en essai
  le lit aussi, et c'est la date qui l'écarte), puis émet aux admins : `ligne_credit_disponible` quand l'option est en vente,
  `ligne_credit_sur_demande` sinon. La vente se lit par une seule règle, `optionEnVente`
  (`src/stripe/option-credit-whatsapp.ts`), que lisent la route de l'état, la vue de l'onglet, l'e-mail et la porte de
  l'onglet (`portesCreditWhatsapp`). La prise de l'option tient un verrou court par espace (`option.prendre:<espace>`)
  le temps d'expirer les sessions encore ouvertes du client et d'en créer une : un second clic reçoit 409
  `option_en_cours`. Les deux e-mails de la conversion sont `commercial` (décision du 2026-11-09) : une proposition
  payante porte le lien de désinscription, et ne part plus à qui a coupé les e-mails d'information. L'arrêt : à chaque
  passage d'une fin d'option dans le webhook (`finir`), rejeu et fin partagée entre l'`updated` impayé et le `deleted`
  compris, 🔴 l'e-mail `option_wa_arretee` se décide sur l'ÉTAT, pas sur ce que l'appel a arrêté : toutes les lignes de
  l'espace arrêtées, l'une de l'option (`arretDesLignes`, la règle de l'onglet), aucune autre option vivante, une fin en
  base qui n'est pas une fin de droit, et la reprise ouverte (`repriseOuverte`, `src/offres/formule-payee.ts` : la règle
  de la prise et un Pro dont la fin programmée n'est pas passée, lus par les mêmes lectures que la prise, `formuleDe`).
  La réservation `option:<abonnement>` le garde unique. 🔴 Seulement dans les `FENETRE_ARRET_JOURS` (3) qui suivent la fin
  en base, la durée des rejeux de Stripe : un événement plus tardif (une métadonnée retouchée sur l'abonnement résilié,
  un événement renvoyé à la main) ne le dit plus. Jamais une Entreprise, un Pro en retard ou dont la fin programmée est
  passée, une option sans ligne, ni l'option payée sans droit, qui a le sien. Un espace qui garde une ligne posée à la
  main active n'en reçoit pas, ni une option arrêtée hors vente (`optionEnVente` : l'e-mail dirait « reprenez l'option ») ;
  dans ces deux cas l'alerte à Julien le dit, une fois (décisions du 2026-11-09). L'alerte de fin part avant la lecture
  des lignes : une panne de cette lecture fait rejouer l'événement sans la perdre. Toutes les lignes arrêtées se lisent par
  une seule règle (`arretDesLignes`, `src/credit-whatsapp/etat-ligne.ts`) : la vue de l'onglet en tire `ligneArretee` et
  `optionArretee` (dont une ligne venue de l'option), `get_credit` en tire `envois_arretes` et `option_arretee`.
  L'onglet dit alors la sortie, « Reprendre l'option » (sa section) et « Connecter avec ma carte chez Meta » ; des lignes
  posées à la main gardent l'avis qui renvoie au Support. Le bandeau de la conversion
  (`web/components/BandeauLigneCredit.tsx`) est monté par l'AppShell pour un administrateur d'un Pro ou d'un Business qui
  a l'onglet Crédit WhatsApp (`ongletCreditWhatsapp` de la vue de l'offre), et ne lit la route de l'état que dans ce cas :
  hors vente et sans ligne, aucune lecture ; il paraît en vente et `a_prendre`, masqué d'un clic sur ce navigateur.
  « Ajoutez votre carte chez Meta » se tait quand le Crédit WhatsApp paie Meta (`creditPaieMeta`,
  `web/lib/partage/credit-whatsapp.ts`), et une lecture illisible de l'état ou des numéros le laisse dire, à Claude
  (`get_setup_state`) comme sur l'Accueil. L'option payée ne le tait pas pour un numéro connecté avec sa carte
  (`numeroAvecCarte`, troisième argument requis de la règle) : la ligne ne le prendra jamais. Illisible, `get_setup_state`
  le lit comme oui ; la route de l'état, elle, le rend faux (journalisé), et l'Accueil se tait alors.

**Pannes.** Sans grille de Meta en vigueur, la garde refuse tout envoi d'un numéro sur la ligne : `/ops` refuse donc d'y
poser un numéro tant que la grille n'est pas chargée. Sans les quatre prix Stripe (`STRIPE_PRIX_WA_50` à `_500`, posés
ensemble ou pas du tout, refusé au démarrage sinon), l'achat répond 503 et l'onglet dit « pas encore disponible ». Sans
`STRIPE_PRIX_OPTION_WA`, l'option répond 503 et l'onglet ne la montre pas. Le solde d'un espace et ses envois par jour se lisent dans `/ops`, fenêtre de l'offre, qui exporte le détail d'un mois en CSV.

**Limites.** `todo.md`, section du Crédit WhatsApp.

### 🔴 Aucun message destiné à l'utilisateur dans un 5xx

Mesuré : par l'URL publique, un `502 {"error":"..."}` revient en `text/html` de 6 429 octets, la page de
Cloudflare, notre corps disparu. **Le nom qui sert l'API (`api.`) est Proxied**, comme celui du connecteur HubSpot ; la
console `console.`, servie en direct par Vercel, ne l'est pas, et ne porte aucune réponse de l'API. Un refus lisible
sort donc en **422** (409 pour une ambiguïté, 400 pour une saisie invalide), et il est **journalisé côté
serveur** en plus : le corps peut être détruit en route, le log reste.

🔴 **UN `catch` LARGE NE RENVOIE JAMAIS `err.message` DANS UN 4xx.** Il attrape aussi NOTRE panne (une lecture
en base, une clé déchiffrée), et un 4xx traverse Cloudflare : le texte d'une erreur Postgres partirait au
navigateur. Pour un appel au modèle, seule une panne du FOURNISSEUR se dit, en phrase rédigée par
`direPanneModele` ; tout le reste est RELANCÉ, et le gestionnaire global rend un 500 opaque qu'il journalise.
Côté console, `messageDErreur` fait de ce 500 (ou de la page HTML de Cloudflare) une phrase traduite qui garde
le statut.

⚠️ **Un 5xx reste juste quand l'écran ne lit pas le corps ET que la panne est la nôtre** : l'aide et le récap
de la console (le panneau pose son propre texte), la déconnexion HubSpot (connecteur interne, déjà rejoué). La
raison est écrite au-dessus de chaque 502 gardé. ⚠️ La mesure qui fonde cette section a été faite sur un
**502** : qu'un 503 soit remplacé de la même façon n'a pas été mesuré.

🔴 **`req.log` ET `app.log` SONT MUETS** : Fastify tourne en `logger: false`, et son journal est alors une
fonction vide (mesuré : `app.log.error` vaut `function noop () { }`). Toute trace passe par `journaliser`, et
`tests/journal-muet.test.ts` refuse tout ACCÈS au journal de Fastify dans `src/` : un appel, mais aussi le
journal passé en valeur ou déstructuré. Il le lit sur l'arbre syntaxique, parce qu'une recherche ligne à ligne
n'a pas vu `reglagePrise(tenant, acteur, req.log)`.

**Astuce de diagnostic** : comparer l'appel INTERNE (dans le réseau Docker) et l'appel PUBLIC isole la couche
coupable en une mesure.

### Les secrets

Tous côté serveur, jamais dans le bundle `web/` ni en `NEXT_PUBLIC_*` : `META_ACCESS_TOKEN`,
`META_APP_SECRET`, `ENCRYPTION_KEY`, `AUTH_SECRET` (il signe aussi les sessions d'exploitation), `AI_GATEWAY_API_KEY`, `VERCEL_API_TOKEN`,
`COCKPIT_TOKEN` (lecture seule des métriques de Scaleway, `/ops`), `SCW_FACTURATION_CLE` (lecture seule de la
facturation de Scaleway, `/ops`), la clé Supabase.

🔴 **`VERCEL_API_TOKEN` n'est pas un secret comme les autres, et le confondre avec `AI_GATEWAY_API_KEY`
coûterait cher.** La seconde ne sait que DÉPENSER sous un plafond ; le premier sait FABRIQUER des clés
facturées à l'équipe, autant qu'on veut. Sa compromission n'est donc pas bornée par nos plafonds applicatifs.
Le seul contre-feu est le **plafond d'ÉQUIPE posé chez Vercel**, hors de ce dépôt et hors d'atteinte de qui
lirait le `.env.prod` : il borne les dégâts quel que soit le nombre de clés créées.

**Chiffrés au repos** (AES-256-GCM, `src/crypto/secretbox.ts`, même patron partout) : les tokens business
d'Embedded Signup (`waba_credentials`), les clés RCS par workspace (`rcs_agents.api_key_enc`), les clés AI Gateway par espace (`agent_gateway_keys.cle_chiffree`), les mots de
passe SMTP (`email_accounts.password_enc`), les secrets de connecteur API (`agent_tool_sources`), les clés d'un
outil qui reçoit les signaux (la table de son adaptateur, dans `src/signaux/`), le secret TOTP d'une identité
(`identities.mfa_secret_enc`, et `mfa_secret_attente_enc` pendant l'enrôlement).

**Hachés, jamais stockés en clair** : les clés d'API publiques (`api_keys`, sha256), les jetons d'invitation et
de réinitialisation (`auth_tokens`), les secrets de webhook entrant, les codes de secours du second facteur
(`mfa_codes_secours`, sha256), les jetons et codes OAuth (`oauth_autorisations`, `oauth_codes`, sha256).

**Un plafond de clés d'API actives par offre** (`Limites.clesApi` : 2 en Free, 10 en Pro, sans limite en Entreprise ;
spec offres v2) : la clé de trop est refusée en 402 `plan_limit_reached` (`limite: 'clesApi'`), les révoquées ne
comptent pas, la clé du relais de l'agent de Meta non plus, et un espace au-delà (retour en Free) garde ses clés.
C'est une borne d'exposition (moins de secrets oubliés chez d'anciens intégrateurs), pas de débit : le plafond de l'API
est déjà commun à toutes les clés de l'espace. Toute création passe par `creerCleApi` (`src/auth/creer-cle.ts`) : les
droits, le plafond de l'offre et la trace `cle_api.creee`, pour la route de la console comme pour l'outil MCP `create_api_key`
(dont la trace porte `via: 'mcp'`, et qui prend par défaut `DROITS_CLE_APPLICATION`, les droits de la page « Démarrer »).
🔴 Le compte et l'insertion se font sous un verrou consultatif par espace (`creerSousPlafond`, clé
`api_keys:<espace>`) : sans lui, des créations simultanées dépassent le plafond. Sans limite, rien n'est compté.
`create`, sans plafond, sert la clé du relais. La console suppose dix (`MAX_CLES_API_ACTIVES`,
`web/lib/partage/droits-api.ts`) tant que l'offre est inconnue.

🔴 **`/ops` EST NOMINATIF, AVEC SECOND FACTEUR** (plan `docs/superpowers/plans/2026-09-28-ops-nominatif.md`).
Plus de jeton partagé : `OPS_TOKEN` n'existe plus, et il n'y a aucun accès de secours. `OPS_EMAILS` (des
adresses séparées par des virgules, refusée au chargement si une entrée n'en a pas la forme, vide = `/ops`
fermé pour tous) désigne qui entre. La connexion est celle de la console, avec un paramètre : `/auth/login` ou
`/auth/google` avec `ops: true`. Après l'identité prouvée, `entreeOps` (`src/auth/routes.ts`) refuse en 403 une
adresse hors de la liste, puis passe par la porte du second facteur (code si un facteur est actif, enrôlement
sinon, comme un admin) avec une étape marquée `ops`, signée avec le reste. Au bout du code, `suiteDeConnexion`
rend `{ sessionOps, email }` : une session de portée `ops` (`signSessionOps`, 12 h, `sub` = l'identité), qui
porte l'adresse et le moyen qui a prouvé le facteur.
- **Trois remparts contre une session d'exploitation sur le seul mot de passe**, chacun vérifié seul en le
  retirant : `entreeOps` passe `obligatoire: true` ; `apresLeMotDePasse` force l'enrôlement d'une étape `ops` ;
  `suiteDeConnexion` LÈVE sur une étape `ops` sans moyen vérifié, que seules `/auth/mfa/verifier` et
  `/auth/mfa/activer` lui passent.
- **Deux portées qui se refusent l'une l'autre.** `verifySession` refuse tout jeton qui porte un `kind` (une
  session d'exploitation n'ouvre AUCUNE route d'espace) ; `verifySessionOps` exige `kind: 'ops'` et le moyen
  (une session d'espace, même d'admin, même au même secret, n'ouvre pas `/ops`).
- **Relu à CHAQUE requête** (`makeRequireOps`) : la signature d'abord (un appel sans session valide ne coûte
  aucune lecture), puis l'identité relue en base : son adresse (celle de la BASE, pas celle du jeton) doit être
  dans la liste, et son facteur toujours actif. Retirer quelqu'un de `OPS_EMAILS` (puis `--force-recreate`) ou
  réinitialiser son facteur coupe son accès à la requête suivante, sans attendre 12 heures. L'ancien en-tête
  `x-ops-token` n'est plus lu nulle part, ni autorisé par le CORS.
- 🔴 **L'inscription libre refuse une adresse de la liste** (`/auth/signup`, même 409 qu'une adresse prise, sans
  demande ni e-mail) : une adresse d'exploitation naît par une invitation ou par Google. Le lien d'inscription prouve
  désormais l'adresse (2026-11-05), mais la décision du lot laisse `/ops` tel quel ; le refus est gardé. N'inscrire
  dans `OPS_EMAILS` qu'une adresse dont le compte existe déjà et dont l'adresse est prouvée (Google, ou le lien
  d'inscription).
- **Sans l'écran** (verrou d'un espace, recharge, rejeu de DLQ, réinitialisation d'un facteur) : la session
  d'exploitation est un `Bearer`. L'obtenir par `POST /auth/login` (`{ email, password, ops: true }`) puis
  `POST /auth/mfa/verifier` (`{ mfaToken, code }`), qui rend `sessionOps` ; ou la reprendre dans la console
  connectée à `/ops` (`localStorage`, clé `mba.sessionOps`). Puis `curl -H "authorization: Bearer <sessionOps>"`.
- **Chaque écriture signe sa trace** : `par` (l'adresse, lue par `auteurOps`) dans la ligne de journal de
  chacune des neuf écritures, la note signée (`noteSignee`) dans `grille_prix.modifie_par` et dans la note du
  mouvement de crédit, l'adresse pour acteur des lignes `mfa.reinitialise` écrites dans les espaces de la
  personne, et `observateur` dans le jeton d'observation. La connexion elle-même laisse `ops_connexion`.
  Aucune migration : les colonnes qui portaient la note portent désormais aussi l'auteur.
- ⚠️ **La surveillance reste** : au 5e refus dans une fenêtre de 5 minutes, une alerte Telegram part, throttlée,
  et une session dont l'adresse a quitté la liste compte comme un refus. 🔴 **Le jeton présenté n'est JAMAIS
  journalisé.**
- La console garde la session d'exploitation sous sa propre clé (`mba.sessionOps`, `web/lib/session.ts`), à
  part de la session d'espace : observer un espace remplace la seconde sans fermer la première. L'ancienne clé
  `mba.ops` est effacée à la première lecture. Le menu du compte montre un lien « Exploitation » quand `/me`
  rend `exploitation: true` (un confort, jamais une autorisation).

⚠️ **`/ops` n'est plus en lecture seule, et il porte NEUF écritures.** `POST /ops/observe` (ouvrir une
observation), `POST /ops/credits/:tenantId` (recharger le solde prépayé, **la seule écriture d'argent du
produit**, là précisément pour qu'un client ne puisse pas créditer son propre compte),
`POST /ops/verrou/:tenantId`, `PATCH /ops/prix`, `DELETE /ops/cle-modele/:tenantId`,
`POST /ops/pubs/connexion/:tenantId`, `POST /ops/dlq/replay` et `POST /ops/risque/:tenantId` (le balayage
du risque de désengagement d'un espace, lancé tout de suite : il écrit les fiches, émet les signaux et peut
déclencher des automations, sous le plafond du JOUR qu'il partage avec la nuit), plus
`PUT /ops/plafond-api/:tenantId` (le plafond et les quotas quotidiens de l'API d'un espace), qui vit dans `src/http/ops-plafond-api.ts`.
Compté dans ces deux fichiers le 2026-09-25.

🔴 **LA NOTE OBLIGATOIRE N'EST PAS UN INVARIANT DE `/ops` : SIX SUR NEUF L'EXIGENT.** Mesuré route
par route le 2026-09-23 : `credits`, `verrou`, `prix` et `pubs/connexion` refusent sans note (et `risque`
puis `plafond-api`, ajoutées le 2026-09-25, aussi) ; `observe`,
`cle-modele` et `dlq/replay` acceptent sans. ⚠️ **Cette page a affirmé le contraire le jour même**, en
corrigeant une liste qui ne citait que deux écritures sur six : la correction a énoncé un invariant
général à partir des quatre routes qu'elle venait de lire, et elle a en plus oublié la septième
(`dlq/replay`, qui renfile des campagnes et des webhooks). **Un compte en prose se mesure ou ne s'écrit
pas** : un lecteur qui croit « toutes traçables » ne cherchera pas la trace qui manque. Depuis le
2026-09-28, les neuf disent QUI (`par`) ; `cle-modele` et `dlq/replay` ne disent toujours pas POURQUOI.

⚠️ **Ce qui vaut, lui, pour les huit** : elles sont délibérément **cross-espace**, parce que `/ops`
s'authentifie par la session d'exploitation (`makeRequireOps`) et jamais par une session d'espace. Leurs
dépendances sont requises par le type : toutes les routes, `dlq/replay` comprise, sont montées dès que le
module l'est.

🔴 **ET UNE SESSION D'ESPACE, D'OBSERVATION OU NON, N'ATTEINT JAMAIS `/ops` : elle est refusée en 401 par
`makeRequireOps`, faute de portée `ops`.** Ce n'est PAS la garde de méthode qui l'arrête : celle-là vit
dans `makeRequireAuth` et ne s'exécute pas sur cette surface, qui n'a qu'un `preHandler`,
`makeRequireOps`, et ne lit jamais `req.auth`. `scripts/auto-attaque.mts` le tient sur la classe
`session-ops` (sonde 5 : un admin d'espace, l'ancien `x-ops-token`, une session d'exploitation signée
ailleurs, et une session bien signée dont l'identité n'a pas de facteur actif, qui doit atteindre la
relecture du facteur) et dans l'autre sens (sonde 5 bis : une session d'exploitation sur chaque route
d'espace).

⚠️ **CETTE LIGNE A ÉTÉ FAUSSE TROIS FOIS DE SUITE, LE MÊME JOUR, ET C'EST ÇA QUI EST INSTRUCTIF.** Elle
a d'abord nommé « la garde de MÉTHODE », puis « la garde d'observation » : deux mécanismes réels, aucun
des deux à cet endroit. À chaque fois la correction a changé le NOM sans aller lire QUI monte le
`preHandler`, dans le paragraphe même qui prêche la mesure. **Un mécanisme de sécurité se nomme en
l'ayant suivi jusqu'à son point de montage**, jamais de mémoire.

🔴 **`POST /ops/pubs/connexion/:tenantId` est la SEULE route du dépôt qui reçoit un secret Meta dans
un corps de requête**, et la seule qui REMPLACE une connexion existante là où l'écran la refuse. Elle
existe parce que Meta interdit au portefeuille qui possède l'application d'être son propre client : sans
elle, MessagingMe ne pourrait pas faire ses propres publicités avec son propre produit. Le jeton est
vérifié chez Meta avant d'être gardé, chiffré au repos, jamais renvoyé ni journalisé.

🔴 **ET L'ANCIEN ACCÈS N'EST PAS TOUJOURS RÉVOQUÉ, DÉLIBÉRÉMENT.** Cette page a affirmé qu'il l'était
« avant d'être écrasé », sans condition. C'est faux dans le cas le plus COURANT, et le croire ferait
conclure qu'aucun accès vivant ne reste derrière. `DELETE /me/permissions/<perm>` porte sur le couple
(application, **entité**), pas sur LE jeton : remplacer le jeton d'un utilisateur système par un autre
du même portefeuille, c'est-à-dire l'usage normal de cette route, donne deux jetons de la MÊME entité,
et retirer les permissions de l'ancien DÉSARMERAIT le neuf. Le dépôt compare donc les identités
(`GET /me`) et ne retire que si elles DIFFÈRENT. Sinon il le DIT, et il y a **deux** cas de non-retrait, pas un :
`meme_entite` (identités égales) et `indetermine` (Meta n'a pas dit qui portait l'un des deux jetons).
Les deux appellent le même geste, et l'ancienne chaîne
reste VALIDE jusqu'à ce qu'on régénère le jeton de l'utilisateur système chez Meta. ⚠️ Ce geste-là
invalide AUSSI le jeton qu'on vient de déposer : il faut le redéposer derrière.

🔴 **La session d'observation est en LECTURE SEULE par une garde GLOBALE fondée sur la MÉTHODE HTTP** :
`GET` et `HEAD` passent, tout le reste est refusé. Une garde route par route aurait laissé passer celle qu'on
oublie, et surtout toute route d'écriture AJOUTÉE DEMAIN est couverte sans que personne y pense. Effet
heureux : le marquage « lu » est un POST, donc refusé, et regarder une conversation ne fait pas disparaître
les non-lus du client.

🔴 **Changer le nom du front casse tout tiers qui VÉRIFIE L'ORIGINE**, pas seulement ceux à qui on donne une
URL. Un webhook se reconfigure parce qu'on lui a donné une adresse ; une liste d'origines se reconfigure parce
que le tiers vérifie D'OÙ VIENT L'APPEL. Les deux concernés, à compléter SANS retirer l'ancienne origine :
**Google Sign-In** (Cloud Console, « Origines JavaScript autorisées ») et **Meta Embedded Signup** (Connexion
Facebook, « Valid OAuth Redirect URIs » ET « Allowed Domains for the JavaScript SDK »).

---

## 8. Configuration

**La source canonique est `src/config.ts`**, un schéma zod qui refuse au démarrage ce qui est incohérent. Les
gabarits `.env.example` et `.env.prod.example` n'en montrent qu'une partie : ils servent à démarrer, pas à
inventorier.

Les clés se rangent en cinq familles, et savoir laquelle on touche dit le risque. Les réglages que personne ne
réglait (délais internes, concurrences, `CAMPAIGN_RUN_MAX_MS`, `WEBHOOK_PAYLOAD_RETENTION_DAYS`…) sont des
constantes du bloc `constantes` en fin de `src/config.ts` depuis le 2026-09-25 : on les change dans le code.

| Famille | Exemples | Ce qu'un mauvais réglage coûte |
|---|---|---|
| **Secrets obligatoires** | `AUTH_SECRET`, `META_APP_SECRET`, `DATABASE_URL`, `ENCRYPTION_KEY` | le boot échoue, ou une faille |
| **Interrupteurs de fonctionnalité** | `META_ES_CONFIG_ID`, `AI_GATEWAY_API_KEY`, `DRY_RUN`, `CONVERSATION_ANALYSIS_ENABLED`, `OPS_EMAILS`, et `META_MM_LITE` (`false` par défaut, § 12, invariant 54) | vide = la fonctionnalité est OFF, proprement (503 explicite, file non consommée, `/ops` fermé pour tous) |
| **Capacité** | `DB_POOL_MAX`, `PGBOSS_MAX`, `RATE_LIMIT_*` | latence, saturation muette, ou coupure de service |
| **Rétention** | `WEBHOOK_EVENTS_RETENTION_DAYS` | une réponse RGPD fausse |
| **Paramètres commerciaux** | `EUR_PER_USD`, `CREDIT_OFFERT_MICRO_EUR`, `ENTREPRISE_PLAFOND_IA_EUROS_MOIS` (100 par défaut, jamais 0) | ce qu'on facture, ce qu'on offre (la commission vit dans la grille des offres, `src/offres/offres.ts`), et ce qu'une Entreprise peut consommer d'IA par mois avant que son plafond de sécurité ne l'arrête |
| **Provisionnement des clés client** | `VERCEL_API_TOKEN` + `VERCEL_TEAM_ID` | les deux vides = éteint ; une seule moitié = refus au boot (chaque création d'agent échouerait, donc plus aucun client ne pourrait en créer) |
| **Conversions de nos publicités** | `META_PIXEL_ID` + `META_CAPI_TOKEN` (workers seulement) | les deux vides = éteint ; un seul = éteint et une ligne au démarrage du worker, jamais un refus ; l'API réserve sans elles |
| **Recharge par Stripe** | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRIX_REFILL_5`, `_10`, `_50`, `_100` | vides = recharge fermée (un prix vide ferme sa seule offre) (la route rend 503, le webhook n'est pas monté) ; une clé sans préfixe `sk_`/`rk_` + `live_`/`test_`, ou la clé sans le secret du webhook (ou l'inverse) = refus au boot |

🔴 **Le boot ÉCHOUE VITE plutôt que de dégrader en silence**, et c'est délibéré : `AUTH_SECRET` trop court en
production, `CORS_ORIGINS` à `*`, une entrée de `OPS_EMAILS` qui n'a pas la forme d'une adresse, `AI_GATEWAY_API_KEY` sans ses deux modèles,
`VERCEL_API_TOKEN` sans `VERCEL_TEAM_ID` ou sans `ENCRYPTION_KEY`, `STRIPE_SECRET_KEY` sans un préfixe qui dise son mode, une seule moitié de Stripe (la clé seule laisserait payer sans que rien ne crédite ; le secret seul monterait un webhook qui ignore le mode de la clé). Chacun de ces cas produirait sinon une panne en pleine conversation, des semaines plus tard.

⚠️ **`EUR_PER_USD` est un paramètre commercial, pas un cours.** Le Gateway facture en dollars, tous nos
compteurs sont en micro-euros. Aller chercher un cours en temps réel ferait varier le prix d'une même
conversation d'un jour à l'autre, pour un gain nul, et ajouterait une dépendance réseau sur le chemin d'un
tour. Un taux absent ou aberrant retombe sur 1, JAMAIS sur 0 : un zéro rendrait toute consommation gratuite,
donc désarmerait le plafond en silence.

🔴 **QUI PAIE QUOI, ET À QUEL PRIX.** Sur le **crédit prépayé du client**, au **prix client** : le coût du
Gateway au taux `EUR_PER_USD`, majoré de la commission de l'OFFRE de l'espace (`commissionPour`,
`src/offres/commission.ts` : 100 % en Base, 20 % en Pro, 10 % en Entreprise, lue dans la grille par `OffresEnCache`),
calculé par `prixClientMicroEur` (`src/agent/devise.ts`), seul point de calcul du montant débité. Ses appelants : le
cerveau de l'agent (donc le tour de production et l'essai du bac à sable, qui y ajoutent le coût de la recherche dans
la connaissance, rendu par l'outil : `SortieResolveur.coutDollars`), la traduction des conversations, la vectorisation
des fiches de connaissance (`balayerVectorisationPayee`, un appel par espace, seulement pour un espace dont l'accès
est ouvert : `PgKnowledgeStore.fichesAVectoriser` le filtre en SQL par `acces_credit_ia`) et la transcription d'un
vocal de l'Inbox (`DepsTranscrire.facturation`, refus en 402 : `CreditEpuise` sans solde, `PlafondIaAtteint` pour une
Entreprise à son plafond). La recherche, la vectorisation et la
transcription partent sur NOTRE clé et leur coût est DÉBITÉ (la vectorisation espace par espace, un espace en échec
n'arrêtant pas les autres ; la transcription seulement si SON écriture a pris, `ecrireTranscription` n'écrivant que sur
un message pas encore transcrit, donc deux clics simultanés ne paient qu'une fois) ; la passerelle le rend dans la réponse
(`providerMetadata.gateway.cost`, et `provider_metadata` pour le reranker, mesuré le 2026-10-08). Le tarif annoncé dans
la liste des modèles lit la même commission (`modelesProposes(tenantId)`) : le prix affiché est le prix payé. Sur
**notre clé** et à nos frais : les deux assistants de configuration et le bot d'aide, mesurés au coût brut
(`microEurosDepuisDollars`, que `tests/agent-devise.test.ts` refuse ailleurs) et plafonnés par espace dans UNE enveloppe
mensuelle, réservée avant chaque appel puis soldée au coût réel (`reserverBudget`, `src/assistant/budget.ts`) ; la
vectorisation des fiches d'aide ; la transcription du pont des codes d'un numéro fourni (notre infrastructure).
⚠️ **La traduction se débite à chaque appel mais s'inscrit au journal en UNE ligne par espace et par jour de
Paris** (raison `traduction`, colonne `jour`, index unique partiel de 0190, upsert de
`PgCreditStore.debiterTraduction`). Accès fermé (solde nul, ou Entreprise à son plafond, cause `plafond`) : pas de
traduction. Sa clé de modèle s'ouvre à la première
traduction s'il y a du crédit (`creerAssureurDeCle`, `src/agent/provisionner-cle.ts`), EN ARRIÈRE-PLAN : une
promesse en vol par espace, et le GET du fil rend la cause `cle_en_preparation` sans l'attendre (Vercel peut
prendre jusqu'à 30 s, le fil se rafraîchit toutes les 4). Le crédit se lit avant de partir : sous le minimum
d'une clé (1 $, environ 0,92 €), la cause est `credit_insuffisant`, distincte de `credit` (épuisé). Un répit
d'une minute suit un échec chez Vercel. Une clé ILLISIBLE en base (`PgCleGatewayStore.lireEtat` la distingue
d'une absence) n'en fait ouvrir aucune autre : elle se journalise, une fois par répit, et la traduction reste
indisponible (`cle`). Le fil vérifie l'espace UNE fois par rafraîchissement (`Traducteur.ouvrir`). L'ouverture en
vol est confiée à `travauxEnVol` (déclaré AVANT le traducteur dans `src/index.ts`) : l'arrêt d'une copie l'attend,
sans quoi une clé créée chez Vercel ne s'enregistrait pas chez nous. Quand la cause disparaît, la console reprend
le fil ENTIER au tour suivant (`tourDuFil`, `web/lib/fil-synchro.ts`) : le delta seul laissait
l'historique en VO.
⚠️ **Le plafond de la clé Vercel reste le cumul crédité au COÛT BRUT** : notre solde, décompté au prix client,
s'épuise avant lui. Il n'est qu'un filet pour un bug de comptage. Il suit les TROIS portes d'entrée du crédit
(achat Stripe, recharge `/ops`, crédit offert), chacune appelant `remonterPlafondApresRecharge` après sa
transaction (l'achat et l'offre en arrière-plan, suivis par `travauxEnVol`), et l'ouverture de la clé elle-même.
🔴 **La cible se RECALCULE, elle ne s'incrémente pas** (`PgCleGatewayStore.ajusterPlafond`) : le solde, plus tout
ce qui en a été débité depuis `agent_gateway_keys.created_at`, c'est-à-dire tout ce qui a été crédité depuis
l'ouverture de la clé, plafond initial compris. Sous le verrou de la ligne de la clé (`for update`, tenu pendant
l'appel à Vercel), la cible se lit dans une SECONDE instruction, qui voit donc ce que la remontée précédente a
noté. Deux remontées simultanées convergent, et un crédit écrit pendant l'ouverture de la clé (quand il n'y avait
encore rien à remonter) est rattrapé par la remontée qui suit l'enregistrement de la clé.
🔴 **L'ACCÈS AU CRÉDIT IA SE LIT EN UN SEUL ENDROIT, ET UNE ENTREPRISE EST ILLIMITÉE** (décision de Julien du
2026-11-02, spec `docs/superpowers/specs/2026-11-02-entreprise-illimitee-design.md`, migration 0268). « Cet espace
peut-il consommer de l'IA ? » est la fonction SQL `acces_credit_ia(espace, plafond_defaut)` : `ok`, `epuise` (un
prépayé, solde nul ou négatif) ou `plafond` (une Entreprise dont la consommation du mois de Paris,
`consommation_ia_du_mois`, a atteint son plafond : `tenants.entreprise_plafond_ia_micro_eur`, sinon
`ENTREPRISE_PLAFOND_IA_EUROS_MOIS`). `PgAccesCreditIaStore` (`src/agent/acces-credit.ts`) la lit pour le tour, l'essai, le
démarreur du répondeur, la traduction et la transcription ; la vectorisation la lit dans sa requête. Un accès
d'Entreprise se garde dix secondes, un prépayé se relit à chaque fois. `tests/credit-ia-acces-inventaire.test.ts`
refuse un nouveau lecteur du solde qui déciderait ailleurs.
- Un débit d'Entreprise (`debiter`, `debiterTraduction`) écrit son mouvement marqué `illimite` SANS toucher au solde ;
  la décision se prend dans la MÊME instruction, sur `offre_de_l_espace`. Un crédit reste un crédit. ⚠️ La ligne du
  jour des traductions garde le drapeau de son PREMIER débit : un espace qui change d'offre dans la journée a une ligne
  du jour au mauvais drapeau, l'écart se limitant aux traductions de ce jour-là.
- Sa clé Vercel s'ouvre sans solde : sa marge (`margeDeCle`, son plafond du mois) s'ajoute au plafond de naissance comme
  à la cible de `ajusterPlafond`, dont la somme des débits compte ses débits illimités. Le balayage horaire
  `plafond-ia-entreprises` (rôle `principal`, `src/agent/plafond-ia.ts`, une passe au démarrage) remonte la clé de chaque
  Entreprise et prévient Julien sur Telegram à 80 % puis à 100 %, une fois par seuil et par mois (`alertes_plafond_ia` :
  la marque se pose avant l'envoi, et se retire si Telegram n'a pas pris le message).
- L'achat de Crédit IA lui est refusé (409 `credit_ia_illimite`, `ouvrirPaiement`, console et `buy_credit`). Les écrans
  (`GET /agents/solde`, `get_credit`, `get_setup_state`) lisent `PgAccesCreditIaStore.etat` : l'illimité, la consommation
  du mois, le plafond atteint ; son solde figé ne s'affiche pas.
- `/ops` règle son plafond (`PUT /ops/offre`) ; poser l'Entreprise ou changer son plafond joue le geste
  `reglerIaEntreprise` : les alertes du mois réarmées (`oublierAlertesDuMois`), la clé remontée en arrière-plan
  (`remonterPlafondCle`, qui LÈVE sur un échec, contrairement à `remonterPlafondApresRecharge` : le balayage horaire s'en
  sert aussi, pour compter en échec une clé que Vercel refuse de monter). La clé d'une Entreprise à son plafond chez
  Vercel prévient l'exploitation (`alerterExploitation`, Telegram limité par clé) ; le client, jamais.
🔴 **LA COURBE DE 90 JOURS D'UN CRÉDIT SE RECONSTRUIT À REBOURS DEPUIS LE SOLDE COURANT** (lot C, `src/lib/serie-credit.ts`),
jamais en cumulant depuis le premier jour de la fenêtre, qui ne voit pas ce qui la précède. Chaque store
(`PgCreditStore.serie`, `PgCreditWhatsappStore.serie`) rend, en UNE instruction avec le solde courant, ce qui a fait bouger
le solde chaque jour de Paris et ce qui a été consommé (`generate_series` donne chaque jour, mouvement ou pas) ; la fin
d'aujourd'hui est le solde courant, la fin de la veille est celle du lendemain moins ce qui a bougé le lendemain. Côté IA,
le solde bouge des mouvements non illimités et la consommation compte tous les débits ; côté WhatsApp, l'invariant du
solde découpé par jour (mouvements, au jour de leur écriture, moins provisions prépayées non rendues). La précision est
celle du jour : une provision rendue un autre jour que sa prise ne compte ni d'un côté ni de l'autre. La courbe voyage
dans les réponses existantes des deux onglets (`GET /agents/mouvements` et `GET /tenants/:tenantId/credit-whatsapp`, champ
`serie`) : une console plus récente que l'API n'en reçoit pas et n'affiche rien. La console trace le solde d'un prépayé,
la consommation d'une Entreprise.
🔴 **LA VUE « CRÉDITS » DE `/ops`** (`GET /ops/credits`, `PgCreditsOpsStore`, `src/ops/credits.pg.ts`) : un espace par ligne, ses
deux crédits, le mois de Paris en cours et le précédent, et le montant à FACTURER d'une Entreprise (ses débits IA et ses
provisions WhatsApp illimités, au prix client) ; en une instruction, donc un instantané. Avec la somme des plafonds IA des
Entreprises qui ont une clé, en euros et en dollars au taux `EUR_PER_USD`, que l'écran compare au budget d'équipe de
Vercel (`GET /ops/vercel`).
⚠️ **`CREDIT_OFFERT_MICRO_EUR`** (1 € par défaut depuis le lot 6, pour toutes les origines) s'offre au PREMIER numéro WhatsApp que
**Meta dit vérifié**, jamais à la liaison seule (`PgEmbeddedSignupStore.linkTenant` n'offre rien : elle tourne
avant que la route ne sache si le numéro est `NOT_VERIFIED`). La route l'appelle (`offrirCredit`, câblé par
`creerOffreDeBienvenue`) à l'inscription si Meta le dit `CONNECTED`, `VERIFIED`, ou vient d'accepter son
enregistrement ; sinon à l'activation, dès que le code est accepté (ou si Meta le dit déjà vérifié ou activé). Une
offre qui échoue ne fait pas échouer la route. `offrirAuNumeroVerifie` relit le numéro dans `phone_numbers` DE CET
ESPACE et insère dans `credits_offerts` : clé primaire sur l'espace, unique sur l'identifiant Meta (0191), unique
sur le numéro AFFICHÉ normalisé en E.164 (0193, `NUMERO_AFFICHE_SQL`, la même expression que la reprise), SANS clé
étrangère pour survivre à l'espace ; le crédit et son mouvement `offert` ne s'écrivent que si l'insertion a pris.
Un numéro retiré puis rajouté sous un autre identifiant ne repart donc pas avec 5 €. Les migrations ont marqué à
zéro les espaces qui avaient déjà un numéro (pas rétroactif). La création d'un espace n'offre rien : sans preuve,
l'offre s'y récoltait par script. Les raisons de mouvement sont listées par `RaisonMouvement`
(`src/agent/credits.ts`), et la lecture les rend telles qu'écrites.
⚠️ **L'historique du client** (`PgCreditStore.historique`) lit les `JOURS_HISTORIQUE` derniers jours, sur ses DEUX
branches (les tours d'agent agrégés par jour, et le reste tel qu'écrit) : l'index `(tenant_id, at desc)` ne
connaît pas la raison, donc une branche sans fenêtre parcourait tous les mouvements de l'espace. Une ligne
`achat` porte son paiement (`paiementId`, la session Stripe) et s'il a une facture (`facture`).

🔴 **LE PONT DU CODE DES NUMÉROS FOURNIS** (lot 3a, `src/http/otp-pont.ts`, spec
`docs/superpowers/specs/2026-10-05-pont-du-code-design.md`). Meta vérifie un numéro que nous fournissons en l'appelant ;
l'Asterisk du VPS (`ops/otp-asterisk/`) décroche, enregistre en arrière-plan (`MixMonitor`) en envoyant trois fois la
touche 5, puis poste l'enregistrement à `POST /internes/otp/appels/:numero/:appel` (classe `signature-service`). La
touche sert à l'appel de l'application WhatsApp, qui dit « appuyez sur 5 » avant de dicter son code ; celui de Meta
(Cloud API) n'en attend aucune et dicte le sien dès le décroché, et la touche part hors du son (`rfc4733`).
- 🔴 **L'adresse est publique** (l'API n'est que sur le réseau Docker, l'Asterisk passe par `api.messagingme.app`) :
  c'est la signature qui la ferme, au format de nos services (`x-mm-service-signature`, `verifyRequest`), sur le corps
  brut, la méthode et le CHEMIN, qui porte le numéro et l'identifiant d'appel. Elle est vérifiée avant tout. Le script
  et `signRequest` signent à l'identique, tenu par `tests/otp-asterisk-signature.test.ts`, qui exécute le vrai script.
- La route transcrit sur NOTRE clé (le service des vocaux), extrait le code (`src/otp/extraire-code.ts`, français et
  anglais, « unanimité ou rien ») et écrit l'appel dans `codes_verification`, unique par `appel_id`. Un appel sans
  code certain s'écrit aussi, avec sa cause, et rend 200 : le rejouer donnerait le même résultat.
- `OTP_PONT_SECRET` vide : la route n'est pas montée. La réserve se remplit par `/ops` (`src/http/ops-numeros.ts`) :
  le serveur retrouve le numéro chez DIDWW et le branche sur le trunk de l'Asterisk (`src/didww/client.ts`, qui ne sait
  ni acheter ni résilier), puis l'inscrit `libre`. Sans `DIDWW_API_KEY` ou `DIDWW_TRUNK_OTP_ID`, la déclaration rend
  503. ⚠️ La configuration ne refuse PAS de démarrer sur une clé sans trunk : `.env.prod` porte encore la ligne d'une
  clé révoquée, et une garde au démarrage aurait coupé l'API au premier déploiement.
- 🔴 **Côté Asterisk, trois verrous, parce que le conteneur est en `network_mode: host` sur un VPS sans pare-feu
  actif** : le numéro appelé (écrit par l'appelant SIP) n'entre dans une commande du shell (la fin de `MixMonitor`) qu'après `FILTER` ; le point d'entrée
  sans mot de passe n'est reconnu que par l'adresse (`identify_by = ip`) ; et `ops/otp-asterisk/pare-feu.sh` ne laisse
  arriver le SIP (5080) et le son (20000-20100) que des plages de DIDWW, relancé au démarrage par la crontab de root.
  Les plages du pare-feu et celles de la section `identify` restent identiques, et l'IAX2 (chargé par défaut par
  l'image, 4569/udp) reste déchargé : `tests/otp-asterisk-config.test.ts` tient les deux. ⚠️ `pjsip.conf` (les
  identifiants) n'est pas versionné : un correctif qui le touche s'applique aussi à la main sur le VPS.
- 🔴 **Le blocage pour moyen de paiement chez Meta** (le guide « compte Meta », migration 0231). Dans notre montage
  (Tech Provider), Meta facture le client sur la carte de son compte WhatsApp ; sans carte valable, `health_status`
  rend `can_send_message: BLOCKED` avec, sur l'entité WABA, l'erreur 141006 (mesuré le 2026-10-13 ;
  `primary_funding_id` est réservé aux BSP et refusé en erreur 10). `getWabaHealth` (`src/meta/phone-number.ts`) en
  tire `paiementBloque` (`CODES_PAIEMENT_META`), le pull le transporte, `saveStatus` l'écrit dans
  `phone_numbers.waba_paiement_bloque` (null = pas encore lu), au balayage des statuts et à chaque Accueil.
  L'Accueil en fait un bandeau, `get_setup_state` l'avertissement `carte_meta_a_regler` avec `etapes_carte_meta`.
  La carte du numéro de l'Accueil dit son moyen de paiement (`moyenDePaiementNumero`, `web/lib/partage/credit-whatsapp.ts`) :
  un numéro payé par la ligne de crédit lit « Ligne de crédit active » (ou en cours d'ouverture, ou arrêtée) et le crédit
  restant (« Illimité » pour une Entreprise), jamais le renvoi vers Business Manager Meta, gardé pour les autres. Les
  textes viennent de `web/lib/partage/etapes-meta.ts` (`PREREQUIS_META`, dits aussi par la page « Connecter WhatsApp »
  et la consigne de `start_whatsapp_connection`, lus PAR POSITION : la console
  montre [0] en gardant l'application, [0] et [1] au numéro fourni, tout au numéro apporté, Claude [0] et [1] au numéro
  fourni et tout au numéro apporté ; `PREREQUIS_LIGNE` en est la version sans carte ; `ETAPES_CARTE_META`), et la fiche `ce-qu-il-faut-chez-meta` les
  reprend mot pour mot (`tests/etapes-meta.test.ts`).
- 🔴 **Le contenu des messages stocké en Allemagne** (stockage local de la Cloud API, plan
  `docs/superpowers/plans/2026-11-12-stockage-local-whatsapp.md`). `MetaEmbeddedSignupClient.register`, seule source de
  `/register` (connexion et « Activer le numéro »), pose JUSTE AVANT `POST /{numéro}/settings`
  (`storage_configuration`, `IN_COUNTRY_STORAGE_ENABLED`, région `META_STOCKAGE_LOCAL`, défaut `DE`, seul pays de
  l'Union proposé par Meta). Meta ne l'accepte que sur un numéro non enregistré, et ne le change plus ensuite sans
  désenregistrer. Un refus est journalisé (`stockage_local_refuse`) et n'empêche PAS l'enregistrement (décision de
  Julien). Ce que ça couvre : le texte et les médias, gardés en Allemagne après au plus 60 minutes de traitement
  ailleurs (90 en Marketing Messages API). Ce que ça ne couvre pas : le carnet de contacts de Meta, les numéros connectés
  avant le 2026-11-12 (laissés tels quels, choix de Julien), un numéro en coexistence (jamais `/register` chez nous) et
  un compte 360dialog. `META_STOCKAGE_LOCAL` vide = rien n'est demandé (levier, sans déployer).
- 🔴 **Le numéro fourni côté client** (lot 3b, `src/http/numero-fourni.ts`, page `/connecter-whatsapp`). En
  Embedded Signup v4, rien ne fait sauter l'écran du numéro de la fenêtre de Meta : le client y TAPE le numéro que la
  page lui attribue, choisit la vérification par SMS (« Text message ») de préférence, et recopie le code que la
  page affiche. Les étapes affichées sont aussi celles que redisent les outils MCP : une seule source,
  `ETAPES_NUMERO_FOURNI` (`web/lib/partage/etapes-numero-fourni.ts`), tenue par `tests/etapes-numero-fourni.test.ts`. Aucune de ces routes
  ne parle à Meta : la fenêtre vérifie, `/embedded-signup/complete` relie et active comme pour un numéro apporté.
  L'attribution (`attribuer`) prend un `libre` en `for update skip locked` et pose ensemble statut, espace et heure ;
  l'index `numeros_fournis_un_par_espace` tient deux demandes du même espace. Le code d'un espace (`codeDeLEspace`) ne
  se lit que sur SON numéro, reçu après l'attribution et dans les 15 minutes, jamais avec sa transcription. Sous
  `ALERTE_RESERVE_SEUIL` numéros libres, Telegram, au plus une fois par jour (verrou court `numeros.reserve-basse`).
  🔴 **Un numéro remplacé ne sort de la réserve que si un appel a pu livrer un code** (« Le code n'arrive pas ? En
  obtenir un autre », `remplacerNumero`, plan du 2026-11-18). `APPEL_A_PU_LIVRER_SQL` : un appel reçu depuis
  l'attribution avec un code lu (sauf un appel de l'application sûrement caché, plus bas) ou une transcription en panne,
  que le rejeu de l'enregistrement peut encore changer en code. Notre central décroche seul : un code que nous n'avons
  pas lu, personne ne l'a eu. Sinon le numéro revient au stock (`rendu`). Sans AUCUN appel, il revient et porte une
  marque (`remplace_sans_appel_le` et `remplace_sans_appel_par`, l'espace, 0294) ; quand un AUTRE espace le remplace à
  son tour sans appel, et qu'aucun appel n'est arrivé depuis la marque (`MARQUE_D_UN_AUTRE_SQL`), il passe en `bloque`
  (pas résilié, `cause: 'sans_appel'` : Meta le refuse sans doute, déjà actif ailleurs). Le même client qui retombe sur
  le numéro qu'il a rendu ne le bloque pas. Un numéro rendu après un appel perd sa marque, et un numéro marqué
  s'attribue après les autres (`attribuerAvec`). Rien de libre derrière : l'espace garde son numéro, sa marque intacte,
  et le verrou d'une heure du remplacement se relâche. Chaque retour et chaque blocage partent sur Telegram
  (`numeroRendu`, `numeroBloque`).
  🔴 **Un numéro attribué qui n'a jamais servi revient au stock** (même plan, `src/numero/reprise-inutilises.ts`, tâche
  `numeros-inutilises` du worker, toutes les heures, rôle principal) : attribué depuis 24 h
  (`DELAI_NUMERO_INUTILISE_HEURES`), aucun appel depuis 24 h, aucun appel qui a pu livrer un code, aucun abonnement du
  numéro vivant dans l'espace (l'abonné le paie, et le lui reprendre ne libère rien : il passerait en file d'attente, et
  `numerosDisponibles` lui garderait un numéro), et rien qui le porte (un compte d'application sur ce numéro ou sur
  cette ligne de la réserve, un numéro de Meta aux mêmes chiffres, ou un numéro de Meta de l'espace aux chiffres
  inconnus, comme `vuDeMeta`). La condition (`inutiliseSql`) est relue sous le verrou de la ligne avant l'écriture ; le
  numéro va d'abord à l'abonné qui attend (`servirLAttente`, origine `inutilise`), et Julien reçoit une ligne Telegram
  directe par numéro (la limite par clé de `alert` ferait taire le second d'un même tour). Un client qui revient en
  obtient un autre.
  🔴 **Un numéro de la réserve que quelqu'un utilise déjà ne part jamais** (`UTILISE_AILLEURS_SQL`,
  `src/otp/store.pg.ts`) : un compte d'application qui porte ce numéro, quel que soit son statut (retiré chez nous,
  l'application reste en service sur le téléphone), ou un numéro API d'un espace aux mêmes chiffres. Le prédicat se
  DÉDUIT à chaque lecture, aucun statut ne le porte : l'attribution l'applique, `compterLibres` aussi (l'alerte et le
  parcours du Pro ne promettent pas un numéro qu'elle refuserait), et `lister` le dit à `/ops` (`ailleurs`), qui ne le
  compte pas parmi les libres. `/ops` sort un numéro `libre` de la réserve (`POST /ops/numeros-fournis/:id/sortir`,
  note obligatoire) en le passant en `bloque` ; rien ne l'y remet depuis l'écran. ⚠️ La garde déduite ne vit que tant que
  sa preuve existe : l'espace supprimé (cascade) ou son compte d'application relié à un autre numéro, le numéro redevient
  attribuable. Un numéro qu'on sait utilisé hors de nos écrans se sort donc de la réserve.
- 🔴 **Le lien de connexion du numéro que donne Claude Code** (lot 3c, `start_whatsapp_connection`, page `/brancher`).
  Un JWT d'un genre à part (`kind: 'lien_numero'`, `signLienNumero`, une heure) : `verifySession` le refuse, donc
  aucune route d'espace ne s'ouvre avec lui. Seule la garde `adminOuLien` (`makeRequireAdminOuLien`) l'accepte, et
  elle n'est posée que sur les modules `numeroFourni` et `embeddedSignup` : `tests/scope-tenant.test.ts` appelle
  chaque route d'espace avec ce jeton et exige un refus partout ailleurs. À chaque appel, l'utilisateur qui l'a
  demandé est relu (actif, admin), et sans chargeur d'état aucun lien n'est accepté ; une écriture est refusée (409
  `lien_termine`) dès que l'espace a un numéro connecté ET activé (`status = CONNECTED`, la règle de l'Accueil), sauf
  « Abandonner » le numéro fourni, qui juge lui-même. « Délier » et « relier » restent sur la seule garde admin. Le jeton voyage après le `#` du lien, la page le garde dans `sessionStorage` et n'envoie jamais la
  session de la console. L'état de la connexion (`lireEtatConnexion`, `src/otp/etat-connexion.ts`) est la MÊME
  lecture pour la page (`GET /tenants/:tenantId/connexion-numero`) et pour `watch_whatsapp_connection`, qui rend la
  main au plus tard à 25 s : le proxy de `api.messagingme.app` coupe une réponse à 45 (`proxy_read_timeout`).
  Ce que les deux outils disent à Claude est écrit pour une personne qui ne voit pas leurs résultats : la `consigne`
  porte l'adresse DANS la phrase qui exige le lien EN ENTIER, en texte simple (un bloc de code est coupé par un
  terminal), avec la page gardée ouverte ; et elle fait dire AVANT le lien ce qui va se passer et qui paie, selon le
  mode, depuis les textes partagés de `web/lib/partage/` (`ETAPES_FENETRE_GARDER`, `CODE_VERIFICATION_FOURNI`,
  `CE_QUI_EST_FACTURE`, l'adresse du mode op et, en fin de consigne, celle du dépannage dans `aide-connexion.ts`). Les
  adresses d'aide n'ont que cette source : `get_setup_state` en rend quatre aux deux étapes du numéro (`aide`), la
  skill les nomme par ce champ, et `tests/aide-connexion-adresses.test.ts` vérifie chacune sur le site et refuse une
  adresse d'aide tapée à la main dans le plugin ou `src/mcp/`.
  La `suite` (`suiteDe`, `src/mcp/outils-numero.ts`) dit, selon l'étape, où la personne doit être (la page, la fenêtre de
  Meta, le numéro attribué ; payé sans numéro, « en préparation »), puis, une fois connecté, fait relire
  `get_setup_state` : le crédit offert y apparaît quelques secondes après la liaison, écrit quand Meta dit le numéro
  vérifié (`offrirCredit`). 🔴 **Le filet du lien** : sur les deux suites d'une attente SANS SIGNE de la personne
  (`COEXISTENCE_EN_COURS`, `RIEN_ENCORE`), la réponse porte un lien neuf (`lien`) et le rappel de l'écrire si le dernier
  message de Claude n'en contenait aucun. Ce lien ne se signe que dans le mode que `start_whatsapp_connection` aurait
  donné tel quel (`modeDuLienNeuf` : sur l'API seulement, et pour un numéro fourni dans le mode de la destination
  retenue, celle que la suite suit, sauf la reprise que le serveur prescrit lui-même, `modeDeReprise` en
  `coexistence`, qui donne le lien de la coexistence) ; sinon `null`, et le rappel renvoie au lien de
  `start_whatsapp_connection`. D'où
  `idempotentHint: false` sur l'attente comme sur `start_whatsapp_connection` : chacune signe un lien de plus.
  🔴 **L'abonnement du numéro fourni** (lot 3c, livraison B, migration 0214, `src/stripe/abonnement.ts`,
  `src/stripe/abonnements.pg.ts`). 3,50 € HT par mois en abonnement Stripe (`STRIPE_PRIX_NUMERO`, relu chez Stripe
  avant chaque paiement : récurrent, mensuel, euros, 350 centimes). `POST /tenants/:tenantId/numero-fourni/abonnement`
  n'ouvre rien chez Stripe si l'espace a un numéro, un abonnement vivant, ou si la réserve n'a plus de numéro que
  personne n'attend (les libres sont dus d'abord aux abonnés en attente, `enAttenteDeNumero`) ; `POST .../numero-fourni`
  n'attribue plus sans abonnement vivant (`actif` ou `en_retard`), sauf un numéro déjà attribué. Le webhook
  (`checkout.session.completed` en mode abonnement, `invoice.paid`, `invoice.payment_failed`,
  `customer.subscription.updated`, `customer.subscription.deleted`) appelle `enregistrer`, qui écrit l'abonnement ET attribue le numéro dans la même
  transaction ; l'ordre d'arrivée ne change pas l'état final (une facture payée arrivée d'abord enregistre depuis
  `parent.subscription_details.metadata`), `resilie` est terminal, la fin de période ne recule jamais. Un second
  abonnement vivant pour un espace (deux onglets) échoue sur `abonnements_numero_un_par_espace` et prévient Julien.
  Le champ « code promo » de la page de Stripe est ouvert (décision de Julien du 2026-10-13) ; une session
  `no_payment_required` (code à 100 %) enregistre l'abonnement et attribue le numéro comme un paiement.
  ⚠️ La session et la facture du MÊME abonnement arrivées ensemble peuvent aussi heurter cet index (il n'arbitre pas
  le `on conflict`) : `enregistrer` réessaie une fois quand la ligne de CET abonnement existe. Un événement rejoué pour
  un abonnement résilié n'attribue rien et ne prévient personne (`etat: 'resilie'`).
  Payé sans numéro (réserve vidée entre-temps) : Julien est prévenu, et le prochain numéro déclaré dans /ops, ou rendu
  par « Abandonner » d'un autre espace, revient à l'abonné le plus ancien. Le portail client de Stripe (carte,
  factures, résiliation) s'ouvre depuis la console par `POST .../numero-fourni/portail`, à la session d'admin SEULE :
  le lien de Claude Code ne l'ouvre pas (`tests/scope-tenant.test.ts`), Claude a `manage_number_subscription`.
  🔴 **L'état de l'abonnement se CALCULE sur des dates, aucun balayage ne l'écrit** (lot 4, migration 0215,
  `src/stripe/etat-abonnement.ts`). Le webhook pose trois dates sur `abonnements_numero` : `premier_echec_le` au
  premier passage en `en_retard` (gardé par `coalesce`, effacé au retour en `actif`), `fini_le` au passage en
  `resilie`, et `fin_prevue_le` depuis `customer.subscription.updated` (`cancel_at`, sinon la plus lointaine
  `items.data[].current_period_end` quand `cancel_at_period_end` ; l'API `2025-11-17.clover` n'a plus la fin de
  période à la racine). 🔴 Stripe ne garantit pas l'ordre des événements : un échec dont la facture couvre une
  période DÉJÀ payée (`periode_fin` au moins égale à la fin de ses lignes) est un rejeu arrivé après le paiement, et
  `majStatut` ne l'écrit pas ; sans quoi un client qui a payé serait coupé sept jours plus tard. `etatAbonnement` en déduit `libere` (`libere_le`, livraison B), `suspendu` (fini, ou impayé
  depuis `DELAI_COUPURE_IMPAYE_MS`, 7 jours), `en_retard`, `fin_prevue` ou `actif` ; un abonnement fini dont
  aucun numéro n'est attribué est `libere`. La date de libération vaut `fini_le` plus `DELAI_LIBERATION_MS`
  (7 jours). Une seule lecture fait foi pour la console, le MCP et la garde d'envoi : `etatDeLEspace(tenantId)`.
  🔴 Elle applique la couverture du Pro (`couvertureParLePro`, lot 6 B1) : un Pro vivant (`abonnements_offre`, `fini_le`
  nul) rend l'abonnement `actif`, sans fin ni libération ; un Pro fini APRÈS la fin de l'abonnement du numéro y
  substitue sa propre fin, donc sept jours de plus avant la libération. Seul un Pro payé chez Stripe couvre, jamais
  l'Entreprise posée par nous. `PgLiberationStore.liberer` relit ce Pro dans sa transaction, avec la même grâce : le
  balayage a lu l'état AVANT elle, et la résiliation chez DIDWW est irréversible. Elle prend en tête le verrou
  d'espace `VERROU_NUMERO_PRO_SQL` (`src/numero/verrou-numero-pro.ts`), le même que l'enregistrement d'un Pro, pour
  qu'un Pro écrit pendant la libération ne la voie pas passer outre.
  🔴 **Le numéro fourni est INCLUS dans le Pro** (lot 6, B2b, `src/offres/numero-inclus.ts`, migration 0220). Un Pro
  vivant donne droit à un numéro sans abonnement du numéro (`droitAuNumero` de `src/http/numero-fourni.ts`, la même
  garde pour obtenir et remplacer) ; le paiement du numéro y rend 409 `inclus_dans_le_pro`, et l'état de la connexion
  porte `inclusDansLePro`. Le webhook du Pro appelle deux gestes REJOUABLES, à chaque événement qui les concerne :
  `surPassageEnPro` (les avis de suspension oubliés, les pauses `numero_suspendu` levées, et l'abonnement du numéro
  seul vivant arrêté chez Stripe par `DELETE /v1/subscriptions/:id` avec `prorate` et `invoice_now`, donc un avoir sur
  le solde du client ; un refus prévient Julien) et `surFinDuPro`. À la fin d'un Pro résilié À SA FIN PRÉVUE (à
  `MARGE_FIN_PREVUE_MS` près : un Pro arrêté tout de suite n'a rien annoncé, et ne recrée rien), sans
  `abonnements_offre.rendre_numero`, avec un numéro attribué et sans numéro seul vivant, l'abonnement du numéro seul est
  CRÉÉ sur la carte du Pro (`default_payment_method` de l'abonnement Pro : Checkout y range la carte, pas sur le client),
  en `error_if_incomplete` et hors session, puis enregistré tout de suite. Sinon (impayé, numéro rendu, carte refusée ou
  absente) un espace qui n'a JAMAIS eu de ligne de numéro en reçoit une, finie à la fin du Pro et au nom du Pro
  (`porterLaFinParLePro`) : le lot 4 la suspend puis la libère comme un abonnement fini, et aucun appel chez Stripe ne
  la vise (elle n'est pas vivante). La suite s'annonce à la fin prévue du Pro : `VueOffre.suiteDuNumero` pour la page
  Offre, `rappelDeLaSuiteDuPro` sur chaque réponse d'outil MCP, et un e-mail aux admins depuis le balayage du worker
  (`aAnnoncer`, `noterAnnonce` sur `abonnements_offre.suite_annoncee_le`, effacée quand la fin est retirée). « Rendre »
  se pose par `PUT /tenants/:tenantId/offre/numero` (admin) ou l'outil `return_number_at_plan_end`.
  `GET /tenants/:tenantId/abonnement-numero` (tout membre, `src/http/abonnement-numero.ts`) la rend pour le bandeau
  de la console (`web/components/BandeauAbonnement.tsx`, dans `AppShell`, aucun bandeau si la route manque). Côté
  MCP, `rappelDeLAbonnement` ajoute un second bloc de texte à CHAQUE réponse d'outil, refus compris, tant que
  l'espace est en retard ou suspendu ; `resubscribe_number` ouvre un nouveau paiement (retour `claude`, page
  publique `/paiement-recu`) quand l'abonnement est fini, le portail quand il est impayé ou que sa fin est
  programmée, et refuse sinon. Le paiement d'un espace qui a déjà son
  numéro n'est permis que si ce numéro est CELUI qu'on lui avait fourni (`memeNumero`, mêmes chiffres) : c'est le
  réabonnement, qui rend le même numéro sans la fenêtre de Meta. Un AUTRE numéro relié que le numéro fourni (le
  sien) n'est jamais « suspendu » (`numeroApporte` : fini, il est `libere` ; impayé, `en_retard` sans date de
  coupure), et des chiffres inconnus (affichage vide) comptent pour le numéro fourni, ici comme dans la garde. Le
  balayage `abonnements-numero` (rôle `principal`, toutes les 15 minutes et au démarrage,
  `src/numero/balayage-abonnements.ts`) part de l'abonnement COURANT de chaque espace (`aSurveiller`, dans l'ordre de
  `deLEspace`) et ne fait que des gestes, chacun noté une fois dans `abonnements_numero_avis` APRÈS avoir réussi (un
  envoi raté se rejoue ; un paiement efface les avis de suspension, pour qu'une seconde suspension prévienne) :
  l'alerte Telegram et l'e-mail aux admins à la suspension, le rappel 2 jours avant la libération, la libération
  elle-même à J+7 puis son alerte et son e-mail (`src/numero/avis-abonnement.ts`, un e-mail du produit aux admins déjà
  connectés, § 6 ; l'avis se note dès que son émission est réservée), et la
  levée des pauses `numero_suspendu` des espaces qui ne sont plus suspendus.
  🔴 **La libération** (`PgLiberationStore.liberer`, `src/numero/liberation.pg.ts`) tient l'abonnement (`for update
  skip locked`), le numéro fourni et le délié dans UNE transaction, appel DIDWW compris (`ClientDidww.resilier`,
  `PATCH /dids/{id}` avec `terminated: true`, réponse exigée à `terminated: true`) : un échec chez DIDWW annule tout et
  se rejoue, le numéro restant suspendu. Vu de Meta (relié aux mêmes chiffres, ou un code capté pour lui) : sa ligne
  `phone_numbers` est SUPPRIMÉE (les campagnes WhatsApp vivantes et celles en pause `numero_suspendu` passent d'abord en
  pause `numero_delie`), résilié chez DIDWW, `resilie` dans la réserve ; jamais vu : `libre`, et il sert d'abord un
  abonné qui attend ; sans numéro : la date seule. 🔴 Supprimé et non délié : un espace n'a droit qu'à UN numéro
  (`linkTenant`, `lierCompteSansNumero`, la route du paiement), et une ligne déliée gardée lui interdisait pour toujours
  d'en connecter un autre ; aucune clé étrangère ne la référence. Un espace réabonné ne se libère pas. Seul un numéro aux
  chiffres du fourni quitte l'espace : un numéro apporté jamais. 🔴 La preuve « code capté » tient parce que la purge
  des codes (`purgerAvant`, 7 jours) épargne ceux d'un numéro ATTRIBUÉ. Le worker reçoit la clé DIDWW
  (`DIDWW_API_KEY`) ; absente, une libération à résilier échoue et le dit. « Abandonner » d'un abonné programme la fin chez Stripe (`programmerFinAbonnement`,
  `cancel_at_period_end=true`, la clé restreinte doit pouvoir écrire les abonnements) et la note aussitôt
  (`noterFinPrevue`) : `enAttenteDeNumero` exclut une fin programmée. Un refus de Stripe n'empêche pas l'abandon et
  prévient Julien. 🔴 « Abandonner » ne rend à la réserve qu'un numéro jamais vérifié : un code capté depuis
  l'attribution, sans borne de temps (`codeCapteDepuisLAttribution`), ou un compte de l'application vivant, le fait garder
  (`bloque`, Julien prévenu, `numeroFourniAGarder`), parce qu'il porte peut-être un compte WhatsApp Business, celui du
  numéro fourni mis dans l'application compris (mode `fourni_application`, 2026-10-31) ; la règle de la libération
  (`vuDeMeta`), quelle que soit la voie.
  🔴 **La reprise d'un numéro fourni se CALCULE, elle ne se devine pas** (plan 2026-11-06, migration 0280). La destination
  du numéro (`tenants.numero_fourni_destination` : `api`, la fenêtre de Meta ; `application`, dans l'application WhatsApp
  Business) est retenue par `start_whatsapp_connection` (modes `fourni` et `fourni_application`, jamais `coexistence`, qui
  peut porter le numéro de la personne), avec son heure (`numero_fourni_destination_le`), et seulement quand elle CHANGE.
  L'état de la connexion la porte (`destination`), avec `codeDejaCapte` : un code arrivé depuis l'attribution ET depuis
  cette heure, sans autre borne. 🔴 Les deux bornes comptent : un code reçu par la fenêtre de Meta avant que la personne
  ne choisisse l'application ne prouve aucun compte de l'application, et reposer l'heure à chaque lien redemandé ferait
  oublier un compte déjà créé. `modeDeReprise` (`src/otp/etat-connexion.ts`) en tire le mode du lien
  neuf : `application` vérifiée = `coexistence` (le compte de l'application existe, il ne reste qu'à le garder),
  `application` sans code = `fourni_application`, `api` = `fourni`, inconnue = `null`. `get_setup_state` le rend
  (`numero.reprise`) ; la suite de `watch_whatsapp_connection` suit la destination retenue, le `mode` passé seulement à
  défaut ; `start_whatsapp_connection` refuse `fourni` quand la reprise est `coexistence`. Sans elle, le jeton d'une heure,
  le code de 15 minutes et le `mode` facultatif étaient les seuls à savoir où allait le numéro : passé l'un d'eux, Claude
  redonnait les étapes de création du compte ou celles d'un numéro neuf. ⚠️ La console garde sa variante dans le
  `localStorage` (`varianteGardee`) et ne lit pas cette destination, mais elle la RETIENT depuis le lot 3 du 2026-11-17 :
  le choix d'un numéro de chez nous dans son arbre appelle `POST /tenants/:tenantId/numero-fourni/destination` (`api`
  ou `application`), qui ne la pose que quand elle change, la règle de Claude. Sans elle, la garde qui suit cachait le
  code de l'application à un numéro mis dans l'application depuis la console.
  🔴 **Le code d'un appel de l'application WhatsApp ne se montre que sur la voie de l'application** (lot 1 du
  2026-11-17). Un numéro fourni tapé dans l'application WhatsApp au lieu de la fenêtre de Meta y crée un compte à
  l'insu de tout le monde : son appel se reconnaît à son menu (`MOTIF_MENU_APPLICATION`, « press » ou « appuyez » dans
  la transcription). `CODE_A_MONTRER_SQL` (`codeDeLEspace`) le montre si la destination ACTUELLE est `application` ;
  `APPEL_APPLICATION_CACHE_SQL` le juge sûrement caché si l'espace n'était pas sur cette voie AU MOMENT de l'appel
  (destination inchangée depuis), et il ne compte alors ni comme code capté ni comme preuve. L'état de la connexion le
  dit (`appelApplication`, `appelDeLApplicationRecent`), la console et Claude le disent (`APPEL_APPLICATION`,
  `APPEL_DE_L_APPLICATION`), et cet appel ne retient pas le numéro au remplacement ni à la reprise d'un numéro inutilisé
  (`APPEL_A_PU_LIVRER_SQL`, plus haut), lu sous un `for update` posé avant la lecture (READ COMMITTED : la lecture faite
  dans la même instruction verrait l'instantané d'avant le verrou).
  ⚠️ Ces attentes de 25 s entrent dans `http_latences` sous la route `/mcp`, avec les autres outils : un p95 de `/mcp`
  qui grimpe sur /ops ne dit pas une régression tant qu'on ne l'a pas lu par outil.
  **La connexion sans carte par le lien (lot 3v-2b).** La configuration du lien (`GET /embedded-signup/config`, garde
  `adminOuLien`) rend `solutionId` par la même règle que la console (`solutionDuPartenaire`) ; `/brancher` passe
  `parLaLigne="si-ouverte"` à `ParcoursNumero`, qui ouvre alors la fenêtre du partenaire en `apporte` (conditions
  `PREREQUIS_LIGNE` et `NUMERO_LIGNE_MIEN`) et en `fourni`, jamais en gardant l'application. `start_whatsapp_connection`
  lit la même règle (`fenetrePartenaire` de `DepsNumeroMcp`, câblée dans `src/index.ts`) et dit la connexion sans carte,
  ses conditions et le crédit à recharger. Connecté, `watch_whatsapp_connection` choisit sa suite par qui paie
  (`paiementDuNumero`) : la carte chez Meta, la ligne de crédit (ligne active ; en attente de sa ligne, sans recharge,
  refusée avant), ou la carte quand même : connecté avec elle (`numeroAvecCarte`) alors que la ligne aurait pu le prendre
  (l'option payée, ou une Entreprise), le numéro n'y passera jamais, et Claude le dit comme la console (le Support pour
  changer) avec les étapes de la carte. Hors de ces deux cas, la règle ne se lit pas. 🔴 Le numéro est relié
  (`linkTenant`) AVANT sa marque « arrivé par la fenêtre », que `connexionParLaLigne` pose après les appels à Meta de la
  connexion (abonnement, `/register`, crédit offert) et AVANT la pose de sa ligne : entre les deux, `numeroAvecCarte` le
  lit connecté avec sa carte. `paiementStable` relit tant qu'elle le dit, jusqu'à la fin de l'attente et au moins cinq
  pas (10 s) : une connexion dont ces appels à Meta dépassent ce temps resterait lue « avec sa carte ».
- **L'origine de l'espace** (`tenants.origine`, migration 0212) : `claude_code` quand l'espace naît par la connexion
  OAuth de Claude Code (`src/http/oauth.ts`), `console` sinon. Elle ne décide plus du crédit offert (1 € pour toutes
  les origines, lot 6) : c'est une donnée d'exploitation. `createTenantWithAdmin` l'exige toujours dans le contrat des
  routes d'authentification : une porte d'entrée qui l'oublierait ne compile pas.

🔴 **LA RECHARGE PAR STRIPE** (lot 2, 2026-09-29, `src/http/credit-stripe.ts`, `src/stripe/`). Le client REST
est écrit sans SDK (formulaire `x-www-form-urlencoded`, `Stripe-Version` épinglée sur celle de la destination
webhook, `Idempotency-Key` sur chaque création, `client-<espace>` pour le client Stripe), avec un transport
injectable : aucun test n'appelle Stripe.
- `POST /tenants/:tenantId/credit/paiement` (admin, plafond coûteux) : le corps ne porte qu'une offre
  (`OFFRES_RECHARGE` : `refill_5`, `refill_10`, `refill_50`, `refill_100` ; l'onglet Crédit IA de la console les propose toutes les quatre depuis le 2026-10-26, `buy_credit` celles dont le prix est configuré, par `selonInstance` dans `tools/list`) ; le prix Stripe vient de la configuration, le crédit de `src/stripe/offres.ts`
  (dérivé du HT). Le client Stripe de l'espace est créé au premier achat et gardé PAR MODE (`stripe_clients`,
  clé `(tenant_id, livemode)`) : un client de test n'existe pas en live. 🔴 **Le prix est relu chez Stripe AVANT
  tout** (`lirePrixStripe`, la clé restreinte a les prix en lecture) : s'il ne vaut pas le HT de l'offre, en
  `eur`, hors taxe (`tax_behavior` à `exclusive`, sinon le crédit dérivé du HT dépasserait l'encaissé), la route rend 422 `prix_incoherent` et une trace `stripe_prix_incoherent`, sans rien créer, au lieu de
  laisser payer un paiement que le webhook refuserait de créditer. La session Checkout porte la taxe
  automatique, l'Adaptive Pricing ÉTEINT (le client paie en euros, que le webhook sait recouper), la collecte du
  numéro de TVA, l'adresse de facturation requise, la facture, et nos métadonnées (`tenant_id`, `offre`,
  `client_reference_id`). Une erreur de Stripe rend 422 lisible et son message part au journal, jamais au
  navigateur. Clé de test : seul un exploitant (`OPS_EMAILS`) peut payer (`creerPayeurAutorise`, dont le câblage
  est tenu par `tests/credit-cablage.test.ts`).
- `GET /tenants/:tenantId/credit/factures/:sessionId` (mêmes gardes, même règle du mode test) : le paiement se relit
  dans `stripe_paiements` DE CET ESPACE (`PgStripeStore.factureDe`), puis sa facture chez Stripe
  (`lireFactureStripe`, `GET /v1/invoices/{id}`, la clé restreinte doit avoir les factures en lecture) ; la route
  rend `{ url }` depuis `hosted_invoice_url`, https seulement. Paiement inconnu ou d'un autre espace : 404
  `paiement_inconnu`, sans appel à Stripe ; sans facture : 404 `sans_facture` ; facture sans page hébergée : 422 ;
  erreur de Stripe : 422, jamais 5xx. Le lien entre un mouvement `achat` et son paiement est une DONNÉE
  (`agent_credit_mouvements.stripe_session_id`, migration 0193, écrite par `crediterAchat` dans la transaction du
  webhook), jamais la note ; la reprise de 0193 a rattaché par la note, une fois, l'achat d'avant la colonne.
- `POST /webhooks/stripe` (classe `signature-service`) : 🔴 **la signature d'abord**, sur le corps brut
  (HMAC SHA-256 de `t.corps`, chaque `v1`, temps constant, cinq minutes), 401 sinon, avant toute lecture ;
  puis `safeParse`. Seuls `checkout.session.completed` payé et `checkout.session.async_payment_succeeded`
  créditent ; une session sans nos métadonnées rend 200 sans effet. Nos métadonnées avec une offre que la version ne
  connaît pas (retour arrière d'image), une fois réglée : aucun crédit, 200, trace `stripe_offre_inconnue` et alerte
  (à créditer à la main ou à rembourser). Un événement d'un autre `livemode` que la clé
  configurée ne crédite rien (200, trace `stripe_mode_incoherent`). 🔴 **Le recoupement** : `amount_subtotal`
  doit valoir le HT de l'offre, en `eur`, et la référence désigner le même espace, sinon aucun crédit et une trace
  `stripe_paiement_incoherent`. 🔴 **L'idempotence** : UNE transaction (ligne `stripe_paiements`, clé primaire
  sur la session, puis crédit et mouvement `achat`) ; un conflit veut dire déjà crédité (rejeu de Stripe, ou
  second événement de la même session). Une panne de base rend 5xx et Stripe rejoue ; une session illisible rend
  422 pour la même raison. La réponse part dès la transaction passée : la remontée du plafond Vercel suit sans
  être attendue par Stripe (suivie par l'arrêt propre du processus, `travauxEnVol`).
  🔴 **La route ne garde que le protocole** : signature, enveloppe, contrôle du mode, recharge du crédit IA et
  traduction en réponse HTTP. Les événements d'ABONNEMENT (le Pro et le numéro fourni) sont reconnus, interprétés et
  appliqués par `creerTraitementAbonnements` (`src/stripe/traitement-abonnements.ts`, `tests/traitement-abonnements.test.ts`),
  qui rend une issue que la route traduit. Une panne inattendue y remonte pour que Stripe rejoue ; un espace supprimé
  (23503) est définitif : alerte puis acquittement.
- Le retour de Stripe se fait sur l'adresse historique de la page Crédit IA (`APP_URL/parametres/credit`), que
  `web/next.config.mjs` redirige vers l'onglet `/offre?tab=credit` en gardant sa requête (2026-10-26), et ne crédite
  rien : il relit le solde et l'historique, et reconnaît l'arrivée à la ligne `achat` postérieure au départ vers
  Stripe (`achatArriveDepuis`, `web/lib/api-credit.ts`), dès la première lecture : un solde comparé à lui-même ne
  « montait » jamais quand le webhook passait avant.
- La console ouvre la facture dans un onglet ouvert SYNCHRONEMENT au clic, qui reçoit son adresse ensuite (sinon
  bloqué comme fenêtre surgissante), `opener` coupé ; un échec referme l'onglet vide et se dit dans la page.

⚠️ **Un changement de `.env.prod` exige `docker compose up -d --force-recreate`** : `env_file` n'est rechargé
qu'à la recréation, pas à un `restart`.

⚠️ **`DB_SSL`, `DB_SSL_CA_FILE` et `DB_SSL_INSECURE` sont lues par `src/db/ssl.ts`, PAS par `config.ts`.**

---

## 9. Tests et preuves

### Les niveaux, et ce que chacun prouve

| Niveau | Commande | Ce que ça prouve | Ce que ça NE prouve pas |
|---|---|---|---|
| **Unitaire** (`tests/`) | `npm test` | la logique pure, les gardes, les formes | rien de ce qui touche la base |
| **Intégration** (`tests/integration/`) | `npm run test:integration` | les requêtes réelles, les contraintes, les index | l'écran |
| **Bout en bout** (`web/e2e/`) | `npx playwright test`, dans `web/` | ce que l'utilisateur voit et déclenche, l'API étant simulée | le serveur |
| **Typecheck** | `npm run typecheck` | les contrats | le comportement |

### 🔴 Le `DATABASE_URL` local pointe la PRODUCTION

Lancer les tests d'intégration en local **crée et supprime des tenants en production**. Ne pas les lancer
d'ici. La CI monte un Postgres jetable (job `integration`) : **c'est le run GitHub qui fait foi**, jamais un
`npm test` vert en local, qui n'a vérifié que la moitié.

Pour un besoin ponctuel, la voie documentée est un Postgres jetable (image pgvector sur le VPS, tunnel SSH,
`DB_SSL=off`, `ENCRYPTION_KEY` requis même pour un test non cryptographique).

### 🔴 Trois règles de preuve, chacune apprise à ses dépens

1. **Un test de non-régression se vérifie DANS LES DEUX SENS.** Un test qui passe après un correctif ne prouve
   rien tant qu'on n'a pas vu qu'il ÉCHOUE sans lui : remettre le code fautif, constater l'échec ET son
   symptôme, restaurer. ⚠️ Une mutation qui ne COMPILE pas ne prouve rien non plus : c'est le compilateur qui
   garde, pas le test. ⚠️ Et une mutation doit reproduire la VRAIE régression : une mutation qui produit une
   autre situation, elle aussi correcte, ne prouve rien.
2. **Un test qui recopie l'hypothèse du code ne la vérifie pas, il l'immunise.** Vécu : un test exigeait
   `signer(corps_envoyé) === X-Signature`, ce qui était l'invariant du module, juste partout sauf dans le cas
   qui échouait. Le test vert a donné la confiance qui a empêché d'aller mesurer.
3. **Un test instable se QUANTIFIE avant d'être accusé** : N exécutions sur le code d'avant. Jamais supposer,
   et jamais l'affaiblir pour le faire taire.

⚠️ **Une promesse d'effacement ne se teste pas avec un faux.** Les tests à faux store prouvaient que la route
appelle `purgeMany`, jamais que `purgeMany` efface quelque chose : c'est ainsi que trois pièges de format sont
partis en production. `tests/integration/purge-rgpd.integration.test.ts` écrit, purge, et RELIT ce qui reste.

⚠️ **Une garantie de MISE EN PAGE se vérifie géométriquement**, pas textuellement : une classe de grille
perdue au prochain refactor ne casse aucune assertion de texte. Les rectangles se mesurent
(`boundingBox()`).

⚠️ **`inbox-envoi-scenario.spec.ts` est INSTABLE, y compris en isolé, et ce n'est pas le code qui bouge.**
Mesuré le 2026-09-08 : 15 exécutions isolées, 15 succès. Re-mesuré le 2026-09-09 sur la MÊME machine, après
une journée de suites lourdes : **1 échec sur 5 en isolé**. Et surtout, **la RÉFÉRENCE échoue au même taux**
(5 exécutions sur le code d'avant le lot du jour : 1 échec) : le changement en cours n'y est pour rien.

🔴 **C'est la mesure sur la référence qui vaut, pas le souvenir d'une mesure précédente.** Sans elle, on
s'attribue une instabilité de machine et on part corriger un code qui n'a rien. La note « 15/15 » écrite la
veille aurait suffi à faire conclure l'inverse.

**Ne pas l'affaiblir**, et ne pas le réparer non plus tant que la CI reste verte (`retries: 1`, ressources
dédiées) : le jour où il tombe EN CI, c'est un vrai défaut.

### Sondes committées

Certaines vérités ne s'obtiennent qu'en interrogeant le tiers. Ces scripts sont dans le dépôt et se rejouent :
`scripts/sonde-flow-live.mts` (le générateur de flow_json contre le WABA réel), `scripts/fumee.mjs` (tous les
chemins publics après un déploiement), `npm run auto-attaque` (sondes d'attaque sur les routes RÉELLES,
inventoriées depuis le serveur).

### La parité entre la console et les outils MCP

Chaque route de console ouverte au Pro a une décision dans `tests/parite/adresses.ts` : l'outil MCP qui la sert, un
geste laissé à la personne, ou une exclusion motivée, chacun avec sa raison ; aucune n'est « à faire » ni servie « en
partie », le type ne le permet pas et `tests/parite-adresses.test.ts` tient ce que le compilateur ne voit pas (de même
pour les critères d'audience et les clés de requête lues). Ce que la recette d'un scénario ne dit pas est une décision
écrite bloc par bloc, `RESTE_A_L_EDITEUR` (chacun avec sa raison : la décision Q1 (a) de la 7g, ou le consentement, qui
n'entre jamais dans une recette ; le bloc RCS et l'envoi au MBA relèvent du lot 7, `OFFRES_SUPERIEURES`), et
`tests/parite-editeur.test.ts` lie chaque entrée à un graphe que `decompilerGraphe` refuse pour elle : le jour où la
recette apprend l'un de ces blocs, le job `unit` rougit et dit de retirer l'entrée.
L'inventaire
vient du registre réel, et l'offre qu'exige chaque route se MESURE par l'étape d'offre (`tests/parite/inventaire.ts`) :
les routes Business et Entreprise en sortent seules. Une route d'écriture servie par un outil déclare son corps dans
`tests/parite/champs.ts` (le schéma Zod qu'elle applique, exporté du code), et ce schéma est comparé à l'entrée de
l'outil (`tests/parite/schemas.ts`) : chaque champ, chaque valeur permise et chaque borne de la route doit s'y
retrouver, ou figurer dans `ECARTS`, la liste de travail. Une entrée d'outil faite de formes (`oneOf`, le format de Meta
d'un modèle) se met aussi à plat forme par forme (`aplatir(…, { formes: true })`, `components[]<BODY>.text`), à côté de
la fusion des alternatives, qui ne garde que la borne de la dernière visitée : une route s'y compare par ses `noms`,
composant par composant (livraison 9a de B10). Le caractère requis s'y note aussi, sur option (`requis`) : la parité
générale ne le compare pas, un outil pouvant fournir lui-même un champ que la route exige ; le format de Meta d'un
modèle si (relecture de la 9a). 🔴 **Une route ajoutée dans `src/http` prend donc sa ligne
dans la table**, sinon le job `unit` est rouge (`tests/parite-adresses.test.ts`, `tests/parite-champs.test.ts`).
Les routes qui lisaient leur corps sans schéma (`A_LA_MAIN` dans la table, les 32 écritures confiées à la livraison 8 du
lot I) en ont toutes reçu un, de la 8c-1 à la 8c-5, sans rien changer à ce qu'elles répondent : un corps qui n'est pas
un objet se lit vide, une clé inconnue est ignorée, chaque refus garde son statut, sa phrase et son ordre, une tolérance
de la lecture d'avant reste (`.catch`, `z.coerce`). Les lectures sans schéma exporté que la parité compare qui restent
(`aLaMain`, chacune avec sa raison) forment une liste fermée (`LUES_A_LA_MAIN`, `tests/parite-champs.test.ts`) : une
route neuve ne s'y déclare pas, elle lit son corps par un schéma exporté qu'elle déclare en `schema`, et une route de la
liste qui gagne le sien en sort. ⚠️ La garde lit les déclarations de la table, pas le code : une route déclarée `schema`
ou `sansCorps` dont le handler lirait `req.body as`, ou une écriture qu'aucun outil ne sert, lui échappe.
`tests/corps-par-schema.test.ts` le tient pour chaque route passée : la route applique le schéma même que la
parité déclare (un espion pendant un vrai appel fait rendre au schéma une autre valeur, et l'effet la suit), elle répond
comme le code d'avant sur les corps limites,
et le schéma refuse tout ce que la route refuse, y compris ce qu'une fonction partagée refuserait après lui (sinon la
parité ne le comparerait pas).
Un schéma lu d'un bloc évalue toutes ses parts avant de rendre son verdict : il change l'ordre des refus dès qu'une de ses
parts convertit en pouvant lever (`String` sur une valeur dont la forme texte lève, comme `{ "toString": 1 }`) ou qu'un
refus d'avant venait APRÈS une lecture en base (un champ inconnu avant un nom illisible). Une telle route se lit donc champ
par champ, par la part du schéma (`schema.shape.x`), dans l'ordre de la lecture d'avant (livraison 8c-3 : la masse, la
purge, la fiche, l'import), et la conversion d'une valeur jugée au type d'un champ reste APRÈS la lecture de ce champ.
`tests/corps-par-schema-contacts.test.ts` en tient la place, sur le code d'avant comme sur celui d'après.
Un champ dont la règle est une fonction partagée qui rend une valeur (le graphe d'un scénario, `parseGraph`) entre dans
le schéma par une transformation qui l'APPELLE, jamais par une copie de ses règles : le schéma rend ce que la fonction
rendait, à l'octet, et lève ce qu'elle levait ; il se lit donc à sa place, après les champs que la route jugeait avant
lui (livraison 8c-5 : le nom d'un scénario avant son graphe, `tests/corps-par-schema-scenarios.test.ts`, sur le code
d'avant comme sur celui d'après).

Une route servie par un outil déclare aussi chaque clé de sa requête qu'elle lit (`tests/parite/lectures.ts`) :
l'argument de l'outil qui la sert, un critère de la cible des contacts (que tient `tests/parite/criteres.ts`), ou une
exclusion motivée. Ces clés se MESURENT : au montage de l'inventaire, la sonde (`lecturesDeConsole`) pose
dès l'arrivée de chaque requête une `query` qui note chaque clé lue, par le handler comme par une étape de la route,
puis rejoue la route avec un identifiant et un nombre dans son adresse, une valeur dans chaque clé déjà lue et deux
valeurs dans chaque paire de clés lues, jusqu'à ce qu'aucune clé neuve n'apparaisse ; chaque route servie doit avoir vu
son handler atteint. ⚠️ Une clé lue derrière une branche que la sonde n'atteint pas lui échappe : deux paramètres
d'adresse de formes différentes (tous prennent la même à la fois), trois clés ou plus qui exigent chacune une valeur
différente, un service qui répond autrement que les bouchons, une clé lue dans une copie de la requête ou dans
l'adresse brute (`req.url`). Une route sans outil n'a rien à déclarer : sa décision vaut pour toute sa requête. Les
routes que l'inventaire ne monte pas (la connexion, l'OAuth, l'exploitation, les webhooks reçus, les adresses à code,
l'API publique et le serveur MCP, `/live` et `/health`) ont chacune leur raison dans `tests/parite/hors-espace.ts`, dans
une liste fermée qui va avec leur classe d'accès, et aucune n'est sous `/tenants/:tenantId` : avec `ADRESSES` et
`OFFRES_SUPERIEURES`, chaque route de l'API (`buildServer`) a sa ligne. Le service de la filière application
(`npm run application`) et le worker (`npm run worker`) sont deux autres processus, hors de ces tables. 🔴 Une clé de
requête qu'une route servie apprend à lire prend donc sa ligne elle aussi, sinon le job `unit` est rouge
(`tests/parite-lectures.test.ts`, `tests/parite-hors-espace.test.ts`).

---

## 10. Exploitation

**La procédure exécutable vit dans [DEPLOY.md](DEPLOY.md).** Ce qui suit est ce qu'il faut avoir en tête avant
de l'ouvrir.

### 🔴 Ce qui se décide à chaque déploiement

- **`gh run list` AVANT**, et le verdict se lit sur `gh run view <id> --json jobs`, **job par job**.
  `gh run watch --exit-status` a rendu 0 sur un run EN ÉCHEC : ne jamais s'y fier. ⚠️ Un push qui ne touche
  que des `.md` ne déclenche aucun run (`paths-ignore`) : c'est le dernier commit DE CODE qu'il faut regarder.
- **`git log <commit-déployé>..HEAD` AVANT**, parce que plusieurs sessions poussent sur `main` : on n'embarque
  pas que son propre travail.
- **L'ordre migration / déploiement dépend du TYPE de la migration.** Une migration qui AJOUTE une colonne
  écrite par le code passe **AVANT** (sinon le chemin chaud échoue en boucle : vécu, 1 h 30 sans enregistrer
  un seul message entrant). Une migration qui RETIRE une colonne encore lue par l'ancien code passe **APRÈS**.
  La question se pose à chaque fois plutôt que de suivre une routine.
- 🔴 **Les migrations vivent DANS L'IMAGE** (`COPY db ./db`) : un `migrate` applique celles de l'image qu'on lui
  donne, et répond « à jour » sans rien signaler sur une image ancienne. Le workflow de déploiement construit donc
  l'image du commit, puis migre avec elle, sur la machine des workers (la base n'a qu'une adresse privée).
- **Une seule exécution de `migrate` à la fois** (verrou d'avis Postgres) : deux lancements simultanés visent la
  MÊME base. La seconde est refusée tout de suite, avec le message qui le dit.
- **Une migration HORS TRANSACTION** (`-- migrate: no-transaction`, obligatoire pour `CREATE INDEX
  CONCURRENTLY`) n'a **aucun filet** : un échec à mi-parcours n'annule rien et la migration est rejouée depuis
  le début, donc chaque instruction doit être idempotente. `tests/migration-directives.test.ts` garde les deux
  sens de la règle sur les fichiers réels.
- 🔴 **Vérifier la migration EN BASE après coup**, pas par l'absence d'erreur : `information_schema` pour une
  colonne, `pg_indexes` pour un index, `pg_constraint` pour une contrainte, et la requête du chemin chaud
  EXÉCUTÉE. Sans trafic, un silence dans les journaux ne prouve rien.
- ⚠️ **Le nom d'une contrainte créée en ligne est généré par Postgres.** Avant d'écrire un `drop constraint if
  exists`, LIRE ce nom en base : un nom deviné à côté laisserait l'ancienne contrainte en place ET ajouterait
  la nouvelle, un `if exists` ne protégeant que de l'absence.

### 🔴 Le 502 après un `up --build` : la cause, et pourquoi il ne doit plus durer

Recréer un conteneur lui donne une nouvelle IP sur `mcp-robot_default`. Un `proxy_pass` qui écrit le nom en dur
est résolu au CHARGEMENT de nginx : il tape l'ancienne adresse jusqu'au `nginx -s reload`. C'était le cas des
quatre routes de `mba.` (le chemin des webhooks de Meta) ; elles passent par une variable depuis le 2026-10-03,
comme l'hôte `api.`, donc nginx relit l'adresse seul (au plus 10 s). Mesuré en recréant `mba-api` sans
recharger NPM : 502 pendant les 4 à 5 s du redémarrage lui-même, puis 200 sur les deux portes. ⚠️ **`docker
network connect` ne répare rien** : le conteneur est déjà sur le bon réseau. ⚠️ Une route ajoutée à
`advanced_config` avec un nom écrit en dur RAMÈNE le défaut : toujours `set $var conteneur;` puis
`proxy_pass http://$var:port;` (et un `rewrite` pour retirer un préfixe, qu'un `proxy_pass` par variable ne
retire pas).

🔴 **Le contrôle public reste obligatoire après CHAQUE `up --build`**, pas seulement quand on se méfie, et il se fait sur le BON chemin : sur un hôte à routage par chemin, une URL servie par un AUTRE
conteneur rend 404 et ressemble à une panne qui n'existe pas. `node scripts/fumee.mjs` fait ce contrôle.

### Une porte à sens unique

🔴 **Dès qu'un template portant un lien `/r/<code>` est approuvé et ENVOYÉ, son adresse circule dans des
messages livrés.** Retirer la route `/r/:code`, la table `tracked_links` ou le rewrite Next les casserait
TOUS, sans recours. Le retour arrière n'existe qu'avant le premier envoi tracé. Même raisonnement pour
`/m/<code>` (les visuels RCS) et pour les liens de chaîne déjà publiés.

⚠️ **Ces adresses publiques passent par un rewrite de `web/next.config.mjs`, GELÉ au build de l'image web.**
Une route publique nouvelle vaut mieux sous le rewrite attrape-tout `/api/backend/:path*`, qui lui n'est pas
gelé.

### Les destinations à champs du contact

La destination d'un bouton « Lien » peut porter des champs du contact en accolades SIMPLES
(`https://site.fr/commande/{numero_commande}`) : un champ déclaré de l'espace, ou `prenom`, `nom`, `telephone`
(`CLES_DE_BASE_URL`). Elle est stockée telle quelle dans `tracked_links.destination`. Meta reçoit toujours le lien
tracé à jeton (`/r/<code>/{{1}}`) et ne voit jamais le champ.

- **Au clic**, le jeton se résout UNE fois, DANS L'ESPACE DU LIEN, pour les deux usages (`resoudreJeton`,
  `src/links/tracked-links.pg.ts`) : l'identité du contact (l'attribution du clic) et, seulement si la destination
  porte des champs (`porteDesChamps`), les valeurs de sa fiche, qui remplacent chaque `{cle}` encodée
  (`remplirChampsUrl`, `src/links/champs-url.ts`) : `nom` est le nom du profil, `telephone` le numéro. Une fiche
  masquée (`deleted_at`) reste attribuable mais ne prête plus ses valeurs. Valeur vide, jeton `anon`, inconnu, mal
  formé ou absent (forme `/r/:code`), lecture en échec : le champ est retiré, et la redirection a lieu (302,
  `no-store`, jamais de 5xx) ; si la lecture complète échoue, une lecture légère tente encore de garder
  l'attribution. Un clic automatique (robot, revue de Meta) n'est pas compté, mais sa destination à champs se
  remplit quand même. 🔴 Sur un lien à jeton (`avec_jeton`), « Mes tableaux » (`countClicks`) ne compte que les
  clics ATTRIBUÉS : un clic sans contact y vient de la revue de Meta, qui ouvre le bouton depuis un navigateur
  ordinaire avec une valeur d'exemple (le filtre par agent ne la voit pas), ou d'un antivirus qui scanne
  l'adresse. Un lien sans jeton (antérieur à 0106) garde ses clics anonymes, seuls disponibles.
- 🔴 **Un champ ne se trouve qu'après l'hôte** (chemin, requête, fragment). Une valeur de fiche peut être écrite
  par le contact : dans le schéma, l'utilisateur, l'hôte ou le port, elle ferait de notre domaine un redirecteur
  ouvert. La règle se lit sur le TEXTE (`analyserChampsUrl`), parce que `new URL` accepte `{x}` dans un nom d'hôte.
  Elle refuse à la création (`refusDesChamps`, `src/http/templates.ts`), et l'adresse remplie est revalidée au clic
  (même origine que la destination sans ses champs, `isSendableButtonUrl`) ; sinon, 302 vers la destination sans
  ses champs. La règle (`analyserChampsUrl`) est partagée avec la console (`web/lib/partage/champs-url.ts`).
- 🔴 **La clé réservée `{panier_shopify}`** (`CLE_PANIER_SHOPIFY`, `web/lib/partage/champs-url.ts`) n'est pas un champ
  de la fiche : `refusChampsUrl` l'admet partout comme une clé connue, et la console la propose (« Lien du panier
  (Shopify) », qui pose l'adresse entière `https://<boutique>/{panier_shopify}`) dans le formulaire de template d'un bloc
  d'un scénario Shopify (`FormulairePourUnBloc.domaineBoutique`, lu par `WorkflowBuilder` dans l'état Shopify). Au clic,
  si la destination la porte et que le jeton est résolu, `lienDuPanier` (`PgTrackedLinkStore`) lit dans
  `shopify_paniers` le lien de reprise du dernier panier noté pour le NUMÉRO du contact (jointure sur `contacts` par
  `tenant_id` et `phone_e164`, DANS L'ESPACE DU LIEN), le plus récent (`maj_le`) des paniers encore OUVERTS (`ferme_le`
  nul : un panier payé ne se reprend pas) ; une fiche masquée ne prête pas son panier, comme ses champs. L'option de la
  console n'apparaît que dans le scénario du panier abandonné. Ce lien vient du webhook signé de la boutique, jamais du
  contact ; il est suivi s'il est en
  `https://` et envoyable (`isSendableButtonUrl`), NORMALISÉ par `new URL().href` (un accent brut ferait lever l'en-tête
  `Location`), sans exiger l'origine de la destination (le checkout de Shopify n'est pas forcément sur le domaine de la
  boutique) : `repriseSuivable`, `src/http/links.ts`. Sans panier (purgé après sa semaine, numéro inconnu,
  jeton `anon` ou inconnu), lien non https, ou lecture en échec (`panier_lien_non_lu`) : le chemin des champs, qui
  retire la clé, donc la boutique. Le clic se compte comme celui de tout lien tracé.
- Une destination sans champ, ou qui ne se laisse pas analyser (accolade dans l'hôte, orpheline, mêlée à `{{1}}`),
  suit exactement le chemin d'avant, sans lecture de fiche.
- Un bouton de carte de carousel est tracé sans jeton : un champ y est refusé à la création. Si le traçage échoue,
  un bouton à champs fait REFUSER la soumission (422 lisible) au lieu du repli sur l'adresse saisie, qui enverrait
  `{cle}` en clair chez Meta.

### Dupliquer un scénario dans un autre espace

L'onglet « Dupliquer » de `/ops` (`web/components/OpsDuplication.tsx`) : espace source, scénario, espace de destination,
puis un récapitulatif dont les cases, décochées par défaut, choisissent les dépendances qui partent avec le scénario
(en base, et chez Meta les templates et Flows absents de la destination), puis la copie. Quatre routes `session-ops`
(`src/http/ops-duplication.ts`, la garde de `/ops`) :
`GET /ops/duplication/espaces` (avec la présence d'une WABA), `GET /ops/duplication/espaces/:tenantId/scenarios` (les
scénarios publics, jamais celui du répondeur), `POST /ops/duplication/apercu` et `POST /ops/duplication`. Spec :
`docs/superpowers/specs/2026-11-16-duplication-scenario-entre-espaces-design.md`.

- **Ce que devient chaque bloc** (`copierGraphe`, `src/ops/duplication/graphe.ts`, `switch` exhaustif sur les types de
  bloc) : ce qui pointe un objet de l'espace source est DÉBRANCHÉ et listé (« aller vers », même vers un bloc du même
  scénario ; « assigner », qui va alors au pot commun ; agent IA, appel API, boîte et modèle d'e-mail, Flow). Les clés de
  champ, les tags et les templates sont collectés. Les codes publics sont refaits au code client de la destination (la
  copie rend la table ancien code vers nouveau), et la source d'un bloc JS ancien passe de `data.code` à `data.js` avant
  (`sourceDuBlocJs`).
- **Les dépendances cochées** (`src/ops/duplication/dependances.ts`, pur ; `dependances.pg.ts`, lectures et copies).
  L'aperçu liste les agents IA, requêtes d'appel API et modèles d'e-mail que le graphe désigne (`referencesDuGraphe`),
  lus dans l'espace SOURCE seulement, avec le nom de chaque copie : le même s'il est libre, sinon « X (copie) », « X
  (copie N) » (insensible à la casse, sauf pour un modèle d'e-mail) ; un outil de l'espace prend `nom_copie`,
  `nom_copie_N`, jamais le nom d'une action d'un agent qui le consomme (`atc_nom_par_consommateur_uidx`). Une case doit
  désigner une dépendance référencée ET lue, sinon 400 et rien n'est écrit. Un identifiant de bloc qui n'est pas un
  UUID (écrit par l'API REST) n'est pas lu : son bloc arrive débranché. Ce qui part :
  - **un agent**, en `draft` : sa fiche et ses réglages, sa connaissance avec ses vecteurs et leur modèle (aucune
    revectorisation, rien de débité), ses actions (`agent_id` = la copie) et ses outils de l'espace. Chaque liaison
    arrive DÉSACTIVÉE et non autonome : le consentement se donne dans la destination (`active_par`). Ne suivent pas :
    sa clé Gateway, ses sessions et son historique, un outil MCP (à reconnecter), une action qui vise un AUTRE
    scénario, une action qui vise un bloc que la version copiée n'a plus (`cible_illisible` : elle garderait le code de
    la source). Une action qui vise le scénario copié vise sa copie et le nouveau code de son bloc (`rebrancherCible`).
    Cocher un agent emporte les requêtes et sources de ses outils d'appel. Un outil de l'espace consommé par deux agents
    cochés est copié une fois, puis lié aux deux.
  - **une requête**, avec sa source, en-têtes compris, sans ses `valeurs_test` (celles d'un vrai contact, peut-être).
    La source garde son statut, sans `secret_publie_le` (la date d'acceptation par Meta pour CET espace, 0129) ; 🔴 son
    secret est recopié CHIFFRÉ tel quel (même `ENCRYPTION_KEY`), jamais déchiffré, jamais rendu (l'aperçu dit
    seulement « secret copié »), jamais journalisé hors du label de sa source. Une requête ou une source partagée n'est
    copiée qu'une fois. Seule une requête qu'un bloc désigne a sa case (`parUnBloc`) ; celle que seul un outil appelle
    se montre sous son agent, et une requête de bloc qu'emporte l'agent coché est cochée et verrouillée à l'écran.
  - **un modèle d'e-mail** : le bloc le reçoit, sa boîte d'envoi reste vide, donc listée à rebrancher.
  - Les champs que nomment les copies (variable `champ` d'une requête, `{{clé}}` d'un e-mail par `variablesDuTexte`,
    cible d'une action, geste « champ » d'un outil) se créent comme ceux du graphe ; les tags que posent les actions et
    les gestes « tag » se déclarent avec eux. L'aperçu dit, pour chaque dépendance, les champs que sa copie créerait.
    Le déclencheur « action d'agent » ne suit toujours pas, même quand l'agent est copié.
- **Les templates et les Flows chez Meta** (`src/ops/duplication/meta.ts`, pur ; `meta-execution.ts`, les appels). Un
  template que le scénario envoie est RÉUTILISÉ s'il existe dans la WABA de destination (même nom, même langue), À
  RECRÉER s'il en est absent et se regénère à l'identique (une case), NON RECRÉABLE sinon, raison dite : source
  illisible, introuvable, catégorie, en-tête ou boutons que la création ne sait pas soumettre, média sans adresse, lien
  tracé de la source resté dans une adresse, Flow sans écrans. Décoché ou non recréable, son bloc arrive DÉBRANCHÉ
  (`debrancherTemplates`) : un template absent ne bloque plus. Un Flow ouvert par un bloc ou par le bouton d'un template
  a sa case, et un template coché emporte le Flow de son bouton. La source se lit par `listerModeles` (adresses
  d'origine des boutons remises à la place de nos liens tracés) ; la création passe par `creerUnModele`, le chemin de la
  console : ses gardes, ses liens tracés alloués dans la DESTINATION, ses médias redéposés, ses indications de variables
  recopiées. Un Flow se recrée en brouillon (`creerFormulaire`, les champs que son mapping nomme créés s'ils manquent),
  puis se publie s'il l'est dans la source ou si un bouton l'ouvre. 🔴 **Meta d'abord, tout ou rien pour le scénario** :
  les champs que nomment les adresses des boutons, puis les Flows, puis les templates, AVANT la transaction de base. Un
  refus de Meta arrête tout (422) et le scénario n'est pas copié ; ce qui a déjà été créé chez Meta y reste, nommé dans
  la réponse et dans le journal, avec ce que ces créations ont écrit dans la destination hors de la transaction : les
  champs créés avant Meta, la ligne locale de chaque Flow et ses champs, les liens tracés et les indications de
  variables de chaque template accepté. ⚠️ Le message du 422 dit encore « Rien n'a été écrit dans l'espace » (`todo.md`).
  Au plus 10 templates et Flows à recréer par duplication (`PLAFOND_META`, un blocage au-delà).
- **Les déclencheurs** (`copierDeclencheurs`, `src/ops/duplication/declencheurs.ts`) : copiés ÉTEINTS, jamais avec
  l'attestation d'accord marketing (elle engage une personne de la source). Ne suivent pas : un déclencheur lié à un
  objet de la source (webhook entrant, étape HubSpot, publicité, action d'agent, automation possédée), un « nouveau
  contact » quand la destination en a déjà un, un mot-clé dont tous les mots y sont déjà pris (un mot pris est retiré,
  comparé par `normalizeText`).
- **Le plan** (`planifierDuplication`, `src/ops/duplication/plan.ts`) : un champ absent se crée avec la définition de la
  source ; un conflit de type garde celui de la destination et se signale. Bloquent : une destination sans WABA, la
  même source et destination, plus de 10 templates et Flows cochés. Se signalent : un template non approuvé, un
  template homonyme dont les boutons diffèrent de ceux de la source (une réponse `btn:<i>` partirait vers une autre
  branche), une image hébergée par l'espace source (un fichier `/m/` de la médiathèque), une offre de destination qui
  n'ouvre pas les scénarios, une destination sans crédit IA quand un agent est proposé (`acces_credit_ia` : aucune
  offre ne ferme l'agent IA, c'est son crédit qui le fait taire), une clé définie nulle part.
- 🔴 **L'aperçu et l'exécution calculent le même plan**, et l'exécution refuse (409) si son empreinte n'est plus celle de
  l'aperçu, AVANT de juger les cases (un agent supprimé depuis l'aperçu se dit « relancez l'aperçu »). L'empreinte se
  calcule sur l'ÉTAT LU (JSON aux clés triées, templates triés par nom et langue, déclencheurs lus par `created_at,
  id`), jamais sur le plan : la copie tire des codes de blocs neufs à chaque calcul. N'y entrent que les templates que
  le scénario envoie, et d'un template de la source sa signature (`signatureModele`) : l'adresse de ses médias, que
  Meta signe à chaque lecture, changerait d'un appel à l'autre. Les cases cochées n'y entrent pas.
- **L'écriture** (`PgDuplicationStore.ecrire`, `src/ops/duplication/store.pg.ts`) : UNE transaction sur son client. Le
  nom « X (copie N) » choisi sous le verrou de nom de la destination (`nomPrisSousVerrou`), les champs, puis les
  sources, requêtes, modèles d'e-mail et agents avec leurs outils, puis le scénario en BROUILLON (`insererBrouillon`,
  avec l'identifiant tiré d'avance que les actions copiées visent déjà), son graphe posé sur les copies (`rebrancher`,
  un bloc Flow sur le Flow recréé) et vidé des templates ni réutilisés ni cochés, puis les déclencheurs par
  `PgAutomationStore` construit sur ce client. 🔴 Chaque copie est un `INSERT … SELECT` filtré sur l'espace source,
  l'espace de destination en valeur écrite, et elle LÈVE si elle n'insère rien : la transaction est annulée (un test
  d'intégration appelle chaque copie avec la ligne d'un troisième espace). Une duplication à la fois par destination
  (verrou court `duplication-scenario:<id>`, 5 min : il couvre les appels à Meta). Les tags se déclarent après, au
  mieux (un échec est journalisé en `warn`). Une écriture qui échoue APRÈS des créations chez Meta les nomme dans sa
  réponse : une nouvelle duplication réutilisera les templates, désormais présents dans la destination.
- **La trace** : `ops.scenario_duplique` au journal d'activité de la DESTINATION, l'exploitant pour auteur, le
  scénario, les copies, les templates et les Flows recréés par leur nom ; la ligne de journal
  `ops_duplication_scenario` porte l'exploitant (`par`), les labels des sources dont le secret a été recopié et ce qui
  a été créé chez Meta.
- 🔴 **Meta, lu sans cache** : les templates de la destination se lisent sans le cache du catalogue, et une lecture qui
  échoue rend un 422, jamais une liste vide prise pour « aucun template » ; un jeton WhatsApp invalide de la destination
  se dit (« reconnectez son numéro »), un refus durable aussi. Ceux de la source se lisent pour comparer les boutons et
  pour recréer un absent, et une lecture qui échoue y est seulement signalée (ses templates absents deviennent non
  recréables). Rien ne s'écrit chez Meta hors des cases cochées. Jamais de 5xx.

### Supprimer un espace

Depuis le lien « supprimer » d'une ligne de la table des espaces de `/ops` : `GET /ops/espaces/:tenantId/suppression`
(le bilan) puis `DELETE /ops/espaces/:tenantId` `{ nom }` (`src/http/ops-suppression.ts`, classe `session-ops`, la
garde de `/ops`). 🔴 **Définitif** : une purge réelle en base, après la saisie EXACTE du nom (casse comprise, sans les
espaces en tête et en fin), revérifiée par le serveur. Une seule suppression à la fois par espace, pour toutes les
copies (verrou court `suppression-espace:<id>`, 10 min). Jamais de 5xx : une suppression qui a tourné rend 200 avec
`supprime` et le déroulé de ses étapes, qu'elle ait abouti ou non.

**Le bilan** (`PgSuppressionEspaceStore.bilan`, lu AVANT la cascade) : nom, création, comptes, crédit restant, le
client Stripe et les abonnements (numéro fourni et offre Pro) avec le lien du tableau de bord dans le bon mode
(`lienTableauStripe`, `src/stripe/liens.ts`), le numéro fourni et s'il a été vu de Meta, l'agent de Meta et sa liste,
Salesforce, HubSpot, la clé Vercel, les adresses effacées et gardées, et les étapes prévues (`prevoirEtapes`) : à
faire, sautée (et pourquoi), ou impossible.

**Les étapes** (`src/ops/suppression-espace.ts`), dans l'ordre :
1. **le verrou** (`tenants.status = 'locked'`). Échec : arrêt.
2. 🔴 **la clé Vercel**, révoquée chez Vercel puis chez nous (`revoquerCleGateway`, qui lit l'identifiant en clair : une
   clé illisible se révoque aussi). **Échec, ou clé présente sur une instance sans Vercel : arrêt, rien n'est purgé**
   (la cascade emporterait l'identifiant d'une clé qui facture).
3. **au mieux**, chaque échec noté sans arrêter la suite : l'agent de Meta éteint (le chemin de l'Accueil,
   `activationPour`, si notre drapeau le dit allumé) ; sa liste vidée (`toutRetirer`) ; le compte WhatsApp désabonné de
   notre app (`DELETE /{waba}/subscribed_apps`, avec le jeton de l'espace relu au geste) ; Salesforce délié
   (`deconnecter`, ou la ligne seule oubliée si l'app n'est pas configurée sur l'instance) ; HubSpot délié
   (`/service/unlink` du connecteur, qui révoque aussi le jeton si c'était le dernier espace du portail) ; le numéro
   fourni sorti (`PgLiberationStore.sortirDeLEspaceSupprime`, la décision de la libération : jamais vu de Meta, rendu à
   la réserve et donné à l'abonné qui attend ; vu de Meta, résilié chez DIDWW ; DIDWW absent ou en refus, `bloque`).
4. **la purge**, en UNE transaction (`PgSuppressionEspaceStore.purger`) : la ligne de l'espace verrouillée, refus si une
   clé Vercel s'est rouverte entre-temps ; le filet du numéro fourni (encore attribué : `bloque`) ; les enfants des clés
   en `restrict` ou `no action` d'abord (publications et liens de chaîne, outils, requêtes de connecteur), puis
   `delete from tenants` et la cascade ; puis les identités de cet espace qui n'ont plus AUCUN compte, sauf une adresse
   de `OPS_EMAILS` ; puis la ligne de trace.

🔴 **Un objet Meta partagé ne se touche pas.** Les trois étapes chez Meta sont SAUTÉES si le compte WhatsApp ou le
numéro de l'espace sont nommés par un autre espace (`phone_numbers`, `waba`, `waba_credentials`, `campaigns`,
`mba_liste`, `agent_tool_consommateurs`), ou si les appels partiraient avec le jeton GLOBAL (`META_ACCESS_TOKEN`, celui
de notre propre compte : un espace sans jeton propre) ou un jeton marqué invalide. Désabonner notre propre compte de
notre app couperait les webhooks des autres espaces. Le bilan les annonce sautées, avec la raison.

**Les personnes.** Une adresse qui n'a plus aucun autre espace est effacée (identité, mot de passe, second facteur) ;
une adresse qui en a d'autres, ou une adresse de l'exploitation, est gardée.

**Ce que le verrou arrête, et ce qu'il n'arrête pas.** Il ferme la console, `/v1`, `/mcp` et le relais (403
`tenant_locked`), et aucune clé Vercel ne s'ouvre plus pour l'espace (`assurerCleGateway` et `creerAssureurDeCle`
refusent un espace verrouillé : la traduction ne rouvre plus une clé révoquée). Il n'arrête PAS le worker (webhooks
entrants, tours d'agent IA, qui retombent sur la clé maison entre la révocation et la purge, scénarios endormis,
campagnes déjà enfilées, balayages), ni une session d'observation (lecture seule).

**Les jobs en file d'un espace supprimé.** Après la purge, un job qui échoue et nomme un espace de
`espaces_supprimes` (`tenantId` dans ses données, ou son groupe) se termine en silence, avec une ligne
`job_espace_supprime`, au lieu de finir dans la file des morts (`PgBossQueue.abandonnerSi`, branché par le worker sur
la pierre tombale `creerPierreTombale`). Un job qui réussit ne la lit pas ; un espace absent pour une autre raison
reste une panne.

**Ce qui reste chez les tiers, et ce qui est gardé.**
- **Stripe** : le client et les abonnements restent ; la clé restreinte ne résilie pas, Julien le fait à la main avec
  les liens montrés par le bilan et la réponse. Une facture payée ou une session rejouée pour un espace disparu rend
  200 et prévient Julien sur Telegram avec le lien de l'abonnement (`src/stripe/traitement-abonnements.ts`, 23503) ;
  une recharge payée pour un espace disparu aussi (à rembourser, `src/stripe/traitement-recharge.ts`).
- **Meta**, quand ses étapes sont sautées (partagé, jeton global) ou en échec : l'agent, sa liste, l'abonnement du
  compte à notre app restent, à défaire à la main.
- **DIDWW**, quand le numéro sort en `bloque` : à résilier à la main.
- **HubSpot** : `mmhs.conversations`, le journal du connecteur, n'a pas de rétention et n'est pas touché : le schéma
  `mmhs` appartient au connecteur, qu'on ne nomme que par son canal de service. Si le délien échoue, le portail reste
  relié, à délier à la main.
- **Gardé délibérément** : 🔴 `credits_offerts` (la mémoire « jamais deux offres pour un numéro » : l'effacer rendrait
  l'offre récoltable par suppression et recréation), `webhook_events` (sa propre rétention), les compteurs et verrous
  courts à clé texte (ils échoient).

**La trace** : une ligne `espaces_supprimes` (migration 0219 : nom, création, date, `par`, les étapes et les nombres de
lignes purgées, aucune donnée client), écrite DANS la transaction de la purge, et une ligne de journal
`ops_suppression_espace` signée de l'exploitant.

### Surveillance

`/ops/verrou/:tenantId` (session d'exploitation, POST, note obligatoire) : pose ou retire le verrou d'un
espace (`tenants.status`). Il ferme la console ET l'API publique (`/v1`, `/mcp` rendent 403
`tenant_locked`), et aucune clé Vercel ne s'ouvre plus pour l'espace. 🔴 Il n'arrête PAS les campagnes déjà
enfilées : la séquence complète (verrouiller, lister les campagnes en cours, les mettre en pause) est dans le
runbook de `DEPLOY.md`.

`/ops/risque/:tenantId` (session d'exploitation, POST, note obligatoire) : lance TOUT DE SUITE le balayage du
risque de désengagement d'un espace, pour l'essai réel et le dépannage, et rend son bilan (fiches évaluées,
changements de niveau, automations déclenchées, passages au-delà du plafond, échecs). Il tourne DANS la
requête. Rejoué, il ne redéclenche rien : un passage en élevé déjà écrit n'en est plus un. Un espace
verrouillé n'est pas sauté (c'est un geste explicite). Son plafond est celui du JOUR, partagé avec la nuit : ce
que la nuit a déjà déclenché compte (`dejaDeclenches` dans le bilan). Les automations qu'il publie partent à
l'ouverture de l'espace (`departLe` dans le bilan) : tout de suite pendant les heures d'ouverture, sinon à la
suivante.

`/ops/usage` (session d'exploitation) : l'usage de l'API publique agrégé PAR MINUTE, par espace, par clé et
par opération, avec le TRAVAIL demandé (un lot de 50 contacts y compte 50, pas 1). En mémoire du process
qui sert la requête, jamais en base : une ligne SQL par appel ferait amplifier par la journalisation la
charge qu'elle observe. Aucun seuil n'est posé à ce jour, ces compteurs OBSERVENT.

`/ops/overview` (session d'exploitation) : rollup par tenant, charge des files, battement de chaque rôle de worker. Les DLQ non
vides déclenchent une alerte Telegram. Le SLO vit dans [docs/SLO-2026-09-01.md](docs/SLO-2026-09-01.md).

**L'écran `/ops` a quatre onglets** (refonte, [spec](docs/superpowers/specs/2026-10-27-ops-refonte-design.md)) : Santé
(par défaut, lisible au téléphone), Capacité, Clients (la table des espaces et ses fenêtres : observation, offre, quotas,
suppression) et Réglages (seuils de capacité, grille de prix, numéros fournis, adresses d'exploitation). L'onglet vit dans l'adresse
(`/ops?tab=capacite`). Santé et Capacité lisent leurs propres routes et disent « au prochain déploiement de l'API » sur
un 404, parce que la console part au push et l'API plus tard. Santé ne charge PAS la vue d'ensemble (`/ops/overview`,
la lecture la plus lourde de la table des jobs) : c'est l'onglet qu'on ouvre pendant un incident ; elle se lit en
arrivant sur un autre onglet, et Santé rend elle-même la révision affichée sous le titre.
- `GET /ops/sante` : une pastille par brique (API, workers, base, entrants, accusés), une jauge de marge, les derniers
  signaux de Meta et les incidents. Le SERVEUR juge (`evaluerSante`, `src/ops/sante.ts`) et rend les seuils en
  vigueur (réglables dans Réglages) : l'écran ne fait que mettre en mots.
  - 🔴 « Pas de trafic » et « lecture impossible » ne se confondent pas : une brique sans trafic est verte, une brique
    dont la lecture a échoué est ORANGE et marquée `indisponible`, et la jauge se dit `partielle`. Sous saturation, ce
    sont justement ces lectures qui tombent. Jamais de 500 pour autant.
  - Le retard des files se juge sur le dernier quart d'heure (le pire du p95 et de l'âge du plus vieux en attente).
  - La part d'erreurs de l'API ne compte ni la sonde de vie (`/live`) ni `/ops`, et ne se juge qu'à partir de
    `EFFECTIF_MIN_API` requêtes dans l'heure.
  - Les signaux de Meta sont lus dans `webhook_events`, écrite par le WORKER quand il traite l'événement : l'écran dit
    « enregistré », et une file en retard y ressemble à un silence (la pastille des entrants départage).
  - Les compteurs d'incidents disent leur fenêtre : erreurs 5xx sur 24 h, jobs en échec gardés par pg-boss (7 jours),
    jobs en attente dans les files d'échec.
- `GET /ops/capacite?jours=` (1 à 30, 30 par défaut) : par heure, les copies d'API allumées (`pool_attentes`, une ligne
  par processus et par minute, la réception exclue) et les attentes du pool ; par file et par heure, le retard
  (`mesures_files_heures`, les seules `FILES_DE_CAPACITE`). L'écran en tire un point par jour de Paris et compte les
  montées à deux copies sur 7 jours (`web/lib/ops-capacite.ts`). Chaque copie écrit sous son propre nom
  (`API_COPIE=auto`) : un déploiement fait recouvrir l'ancienne et la nouvelle une minute ou deux, donc une heure ne
  compte « à deux copies » qu'à partir de `MINUTES_MONTEE_MIN` minutes.
- `mesures_files_heures` (migration 0258) : le worker principal relève toutes les 15 minutes, depuis la table `job` de
  pg-boss, les jobs TERMINÉS de l'heure en cours et de la précédente (p95 d'attente, p95 et maximum de bout en bout) ;
  `on conflict` réécrit l'heure, donc une heure se complète d'une passe à l'autre. pg-boss efface ses jobs terminés
  au bout de sept jours (son défaut, `deleteAfterSeconds`) : cette table est ce qui donne les 30 jours. Un relevé en
  échec lève, et la carte « Tâches de fond » le compte. ⚠️ La table `job` n'a aucun index sur `completed_on` : le
  relevé la parcourt, comme la carte de latence. Sa durée se lit dans « Tâches de fond » (`mesures-files`).
- Les rétentions des mesures que lit l'onglet (`pool_attentes`, `http_latences`, `taches_mesures`,
  `mesures_files_heures`, `memoire_workers`) sont de 30 jours ; leurs constantes font foi.
- **Cockpit** (lot 2, `src/ops/cockpit.ts`) : le processeur, la mémoire, le disque et les connexions de la base, le
  processeur et la mémoire de la machine des workers, la mémoire de la pire copie d'API, et les copies de la porte
  HubSpot, en PromQL sur la source « Scaleway Metrics » du projet (31 jours gardés). Jeton en LECTURE des métriques,
  `COCKPIT_TOKEN`, posé par Julien dans les secrets du conteneur de l'API ; l'adresse de la source a son défaut dans
  `src/config.ts` (elle n'est pas secrète). Sans jeton, ses briques et ses courbes sont absentes. Les noms des séries
  et chaque formule ont été MESURÉS avant d'être écrits (relevés dans `docs/prive/cockpit-metriques.txt` et
  `cockpit-formules.txt`). Une requête de l'instant a 4 s, une de trente jours 10 s ; un succès se garde une minute
  (dix pour les trente jours), un échec, même partiel, 30 s. Cockpit muet, un signal seul illisible ou une série vide
  (ressource renommée, jeton sans accès) : « mesure indisponible », jamais l'écran en panne ni une courbe à zéro ; un
  échec se journalise une fois par signal, par son statut (`cockpit_illisible`), jamais le jeton (pris sans espace
  autour, un retour à la ligne collé avec lui rendrait l'en-tête invalide). La porte HubSpot endormie n'a AUCUNE série
  chez Cockpit : zéro copie, pas une lecture en échec. Les courbes de trente jours prennent le pire de chaque heure par
  sous-requête (`max_over_time(...[1h:5m])`), et la requête simple si la sous-requête est refusée.
- **La mémoire des workers** (lot 2, `src/ops/memoire-worker.ts`, migration 0260) : chaque worker lit SON groupe de
  contrôle chaque minute (`memory.current` moins `inactive_file`, le calcul de `docker stats`, et `memory.max`) et
  l'écrit dans `memoire_workers`, une ligne par rôle et par heure (la dernière valeur, le pire de l'heure). À part du
  battement, que son échec ne touche jamais ; un relevé en échec lève, compté par « Tâches de fond ». Santé ne juge que
  les relevés de moins de 5 minutes. Aucun relevé frais est vert (pas encore de mesure), sauf pour un worker qui bat,
  démarré depuis plus de 3 minutes, sans relevé frais : son relevé échoue, la pastille est orange (sous saturation,
  c'est justement l'écriture qui tombe). Une lecture en échec, orange aussi. ⚠️ Un relevé par minute ne voit pas une
  montée jusqu'à l'arrêt en moins d'une minute ; seule la ligne « Worker démarré » des incidents la trahit.
- **Le coût Scaleway du mois** (lot 3, `src/ops/facture-scaleway.ts`, `GET /ops/cout`, carte en tête de Capacité) :
  la consommation depuis le 1er par l'API de facturation (`v2beta1/consumptions`, hors taxes, avant remise), sa
  projection AU RYTHME DU MOIS (la spec : le coût rapporté aux jours écoulés, étendu au mois ; une réduction faite en
  cours de mois n'y entre qu'en partie, l'écran le dit), le détail par poste de la facture et les lignes les plus
  chères, la remise que Scaleway annonce. Le chiffre couvre TOUTE l'organisation (un second projet s'y ajouterait).
  Le mois est demandé explicitement et le cache tombe quand il change ; la projection se rapporte aux jours couverts
  par les données (jusqu'à la mise à jour de Scaleway). La pagination finit sur une page incomplète ; au-delà de dix
  pages, rien plutôt qu'un total tronqué. Une lecture en échec garde la dernière bonne valeur du mois, un jour au plus.
  Une clé DÉDIÉE : application IAM `ops-facturation`, `BillingReadOnly` au
  niveau de l'ORGANISATION, `SCW_FACTURATION_CLE` dans les secrets du conteneur de l'API (jamais la clé de
  `claude-code` ni celle du déploiement) ; l'organisation a son défaut dans `src/config.ts`. La forme de la réponse a
  été MESURÉE avant d'être écrite ; une autre forme, une autre devise, un refus ou un délai rendent « indisponible »,
  signalés par leur statut seul (`facture_scaleway_illisible`). Trois heures de cache (Scaleway met la consommation à
  jour quelques fois par jour), cinq minutes après un échec.
- **Les seuils réglables** (lot 4, `src/ops/seuils.ts`, migration 0262, `GET` et `PATCH /ops/seuils`, carte en tête de
  Réglages) : l'orange et le rouge de chaque signal, TOUS d'un coup, bornés (`BORNES_SEUILS`), l'orange sous le rouge
  (sauf la 2e copie d'API : des montées, puis des minutes), une note obligatoire signée de son auteur comme la grille de
  prix. La validation refuse et nomme le champ, elle ne corrige pas. Une seule ligne en base (`seuils_capacite`), relue
  signal par signal : un signal absent ou abîmé reprend son défaut (`SEUILS_DEFAUT`, ceux de la spec), et une lecture
  en échec rend les défauts : l'écran et les alertes ont toujours des seuils. Santé, Capacité (les seuils en pointillés
  sur les courbes) et les alertes lisent les mêmes.
- **Les alertes de Santé sur Telegram** (lot 4, `src/ops/veille-sante.ts`) : à chaque changement d'état d'un signal
  (orange, rouge, retour au vert), un message avec la mesure, les deux seuils et le geste du rouge. Une aggravation
  part aussitôt ; une baisse ou un retour au vert, au plus une fois par signal et par demi-heure depuis la dernière
  alerte. 🔴 Dans l'API, pas dans la veille de charge du worker (écart au plan) : le processeur de la
  base et de la machine viennent de Cockpit, dont le jeton n'est que dans le conteneur de l'API. Toutes les cinq
  minutes, une seule copie juge (un verrou court en base, `veille-sante`), avec EXACTEMENT les lectures de l'écran
  (`sourcesSante` puis `lireEntreesSante`, `src/ops/sante-lecture.ts`, où s'écrivent les fenêtres et les deux files
  jugées), et sans repli sur les défauts : des seuils illisibles font sauter le passage. Deux bruits se taisent : le
  retard des files dans le quart d'heure qui suit le démarrage d'un worker (son p95 contient le redémarrage), et la
  part d'erreurs de l'API sous 200 requêtes dans l'heure (une 500 isolée la nuit). L'état connu de Telegram est la dernière ligne de `alertes_capacite`
  (purgée à 30 jours par le worker), qui fait aussi l'historique des incidents de Santé. Un signal illisible ne se juge
  pas ; les workers (leur silence a déjà son alerte) et la porte HubSpot non plus. Un message que Telegram ne prend pas
  ne se note pas : le passage suivant réessaie. La veille de charge du worker garde ses propres alertes : une file en
  retard ou une base saturée peut donc envoyer DEUX messages, chacun avec son délai. Le battement et la 2e copie d'API
  ne jouent que sur l'écran.
- **Les incidents de santé** (plan `docs/superpowers/plans/2026-11-21-incidents-sante.md`). Chaque alerte PARTIE (veille
  de santé de l'API, veille de charge du worker) ouvre une ligne `incidents` (`src/ops/incidents.ts`) ; le retour au
  vert clôt la dernière ouverte de son signal. La capture n'est jamais attendue et n'empêche jamais l'alerte. Son
  instantané (`PgIncidentsStore.lireInstantane`) se lit sur UNE connexion, en transaction en lecture seule, chaque
  requête plafonnée à 3 s, et un seul instantané sert toutes les alertes d'une minute : il part souvent quand la base
  sature. Il ne garde ni le `group_id` d'un contact ni texte de requête (données personnelles possibles), et se borne à
  60 000 caractères. Pour une file en retard, il dit QUI attend (`prets_par_groupe` : l'espace, ses jobs en cours en
  base, son dernier départ, et combien de jobs d'autres groupes sont partis pendant qu'il attendait), et la capture du
  worker principal y joint ses jobs en vol vus de l'intérieur (`en_vol_worker`, `PgBossQueue.enVol`) : pg-boss tient
  le plafond par groupe en mémoire sans rien en publier. « Autres partis, rien en cours en base ni en vol » désigne un
  groupe tenu hors des lectures par ce compteur ; un job en vol depuis longtemps, un traitement pendu. L'incident inscrit réveille la tâche cloud Claude « Incidents de santé » (`incidents-declencheur.ts`,
  `INCIDENTS_DECLENCHEUR_URL` et `_TOKEN`) en UNE tentative : le déclencheur n'a pas de clé d'idempotence. La tâche n'a
  aucun accès à la production ; sa consigne vit dans le dépôt privé `messagingme-incidents` (`CONSIGNE.md`). Elle rend
  son rapport à `POST /internes/incidents/:id/rapport` (`INCIDENTS_RAPPORT_TOKEN` en en-tête, comparé en temps
  constant) : les secrets réseau des tâches claude.ai ne s'injectent qu'en en-tête, et Telegram veut son jeton dans
  l'adresse, donc c'est NOTRE serveur qui envoie sur Telegram. Un rapport s'inscrit une fois ; refusé par Telegram, il
  rend 502 avec le motif de Telegram et n'est pas marqué rendu, pour être renvoyé. Les clics arrivent par le webhook
  du bot, `POST /internes/telegram/webhook` (déclaré réduit aux `callback_query`) : jeton `TELEGRAM_WEBHOOK_SECRET`,
  puis l'auteur du clic doit être `TELEGRAM_CHAT_ID` ; la décision s'inscrit une fois, sur une issue 2 seulement, et
  réveille la tâche. Routes montées seulement avec leur jeton. ⚠️ Ces quatre variables vivent dans les variables EN
  CLAIR de `mba-api` et dans le `.env.prod` de la machine : la table des secrets du conteneur porte des secrets posés à
  la main dont l'API ne rend que l'empreinte, on ne la renvoie jamais (`docs/prive/incidents/poser-incidents.cjs`).
- Les briques de Santé du lot 2, et leurs seuils par défaut (`SEUILS_DEFAUT`, ceux de la spec, réglables) : mémoire
  des workers (le plus chargé, 70 et 85 % de sa limite), machine des workers (processeur sur 15 min, 60 et 80 %),
  processeur de la base (60 et 80 %, rouge : DB-DEV-L), porte HubSpot (éveillée ou endormie, jamais une panne). La jauge compte aussi le
  processeur de la base, celui de la machine et la mémoire des workers. Dans Capacité, chaque courbe commence à son
  premier jour mesuré : avant, un jour sans mesure se dessinerait à zéro.

**La veille de charge** (`src/ops/veille-charge.ts`, worker principal, chaque minute) lit les mesures que seul `/ops`
lisait, et alerte sur Telegram au plus une fois par clé toutes les 30 minutes :
- une **file en retard** : le plus vieux job qui ATTEND (créé ou à rejouer, `start_after` passé, `PgOpsStore.agesDAttente` ;
  un job en cours n'attend pas, un run de campagne dure le temps de sa campagne, et un job dont le GROUPE a déjà un job
  en cours attend son tour, pas une place : une seconde campagne du même espace, par exemple) depuis plus de 60 s sur
  `webhook` et `webhook-status`, plus de 5 min ailleurs ; jamais une file des morts. ⚠️ Dans les quelques secondes
  entre la fin d'un job de groupe et la prise du suivant, ce dernier peut apparaître avec l'âge de sa création : une
  alerte rare, sans suite si elle ne revient pas ;
- la **réception de Meta lente** : p95 de `POST /webhooks/meta` au-delà de 2 s sur la dernière fenêtre de 5 minutes
  complète, d'au moins 20 requêtes (`PgHttpLatencesStore.lireFenetre`) ;
- la **base saturée** : sur une minute d'un processus, au moins 5 % des prises de connexion ont attendu un pool plein, et
  la plus longue plus de 200 ms, sur au moins 20 prises. `pool_attentes` ne garde ni centile ni histogramme (presque
  toutes les prises valent zéro) : c'est ce qui s'approche d'un p95 ;
- le **plafond global atteint** : au moins un refus ces deux dernières minutes, Free et payants comptés à part.
Une lecture en échec n'empêche pas les trois autres et se journalise (`veille_charge_lecture_impossible`).

**Le budget d'équipe de Vercel** (`src/agent/llm/consommation-equipe.ts`). La passerelle d'IA a un budget d'ÉQUIPE
mensuel (100 $), au-dessus des plafonds par clé : à 100 %, Vercel refuse tous les appels de l'équipe (402), donc chaque
bot de chaque client se tait. Lu par `GET api.vercel.com/ai-gateway/budgets/list` (jeton de compte) : la documentation
de Vercel ne donne pas la réponse, sa forme a été MESURÉE (`{ budgets: [{ scopeType, limitAmount, currentSpend,
refreshPeriod, active, archived, ... }] }`, en dollars, sans pagination) et toute autre forme lève. La jauge retient le
plus grand de deux chiffres, le compteur du budget d'équipe et la somme des clés à période mensuelle : mesuré, le
premier peut être en retard sur la seconde (0 $ contre 7,96 $). Le worker la lit toutes les heures et alerte à 80 % puis
à 95 %, une fois par seuil et par mois civil UTC, et une fois par mois s'il n'y a aucun budget d'équipe ; ce « une fois »
est tenu par `compteurs_debit` (plafond 1 sur la fenêtre du mois), pas en mémoire. Une lecture en échec alerte
(`vercel:lecture`). `GET /ops/vercel` (session d'exploitation) la lit à la demande pour sa carte de `/ops` (502 et le
message, jamais le corps, sur une lecture en échec ; `configure: false` sans jeton), aux mêmes seuils de couleur
(`web/lib/ops-mesures.ts`). Julien relève le budget lui-même, chez Vercel. 🔴 La veille compare aussi le budget à **la somme des
plafonds IA des Entreprises qui ont une clé** (`plafondsEntreprisesDollars`, lot C) : chacune peut consommer son plafond
dans le mois sans solde pour l'arrêter avant, donc au-delà du budget une seule qui s'emballe coupe l'IA de tous les
clients (rouge de la relecture du lot B). L'alerte part une fois par mois et par budget, comme les seuils ; la somme est
comptée au prix client, en dollars au taux du jour, ce qui majore ce que Vercel compterait.

**La latence HTTP par route** (carte de `/ops/overview`, sur 24 h). Chaque requête de l'API est mesurée par un
crochet `onResponse` (`src/server.ts`), ou `onRequestAbort` sous le code 499 quand le client l'abandonne avant sa
réponse (ce sont les plus lentes, qu'`onResponse` ne voit jamais), sous le MOTIF de sa route (`req.routeOptions.url`, jamais l'adresse
réelle ; une adresse qu'aucune route ne reconnaît tombe sous `(aucune route)`), par méthode et code de retour,
dans des tranches de durée à bornes fixes (`BORNES_LATENCE_MS`, `src/ops/latence-http.ts`). Chaque copie vide sa
mesure chaque minute dans `http_latences` (fenêtres de cinq minutes, sous `NOM_API`), comme l'attente du pool :
`/ops` est servi par UNE copie et voit les autres par la table.
- p50 et p95 se tirent des tranches ADDITIONNÉES entre copies et fenêtres, parce qu'un centile ne s'additionne
  pas. Ce sont des MAJORANTS : la borne haute de la tranche, plafonnée par le maximum mesuré.
- La carte colore le p95 au-delà de 800 ms (le haut de la fourchette de l'audit du 2026-10-02), à partir de 20
  requêtes, sur ce qui DOIT être rapide : les webhooks entrants (Meta, Stripe, `/w/`, rapport RCS, HubSpot) et les
  lectures de l'Inbox. Pas ses écritures ni ses médias, ni le reste, lents par nature (envoi chez Meta, modèle,
  import, export) : ils crieraient au loup (`web/lib/latence-http.ts`).
- Au-delà de `MAX_LIGNES_PAR_VIDAGE` lignes entre deux vidages, une ligne neuve se replie sous
  `(au-delà du plafond)` : un robot qui balaie toutes les routes ne gonfle pas la table.
- Rétention `RETENTION_LATENCES_JOURS`, purgée par le balayage de rétention du worker. Écriture et lecture au
  mieux : une mesure ne fait jamais tomber ce qu'elle mesure.
- 🔴 Changer les bornes rend les lignes déjà en base incohérentes : vider la table dans le même déploiement.

**Les tâches de fond des workers** (carte de `/ops/overview`, sur 24 h, migration 0207). Le registre des tâches
(`src/worker/taches.ts`) mesure CHAQUE passe de CHAQUE tâche, réussie ou non, sans que la tâche y pense : une tâche
ajoutée est mesurée d'office. Une passe qui rend un nombre déclare ses lignes (les purges, les statistiques
d'analyse, le risque de désengagement) ; les autres n'ont que leur durée, et leurs lignes valent `null`, pas zéro.
Chaque worker agrège en mémoire (`MesureTaches`) et vide chaque minute dans `taches_mesures`, par heure et sous le
nom de son processus, dans la passe `pool-attentes` (elle tourne sur les deux rôles). La carte met la plus lente en
tête et passe en rouge une passe au-delà de `SEUIL_TACHE_LENTE_MS` (cinq minutes, le déclencheur de l'audit) ou une
passe en échec, ou un tour sauté (la passe précédente tournait encore : c'est la seule trace d'une passe bloquée,
qui ne finit jamais et n'a donc pas de durée). La passe des statistiques d'analyse faite au DÉMARRAGE tourne hors du
registre : elle est mesurée à la main, sous le même nom, sinon la carte ne la verrait que les jours sans déploiement.
Rétention `RETENTION_TACHES_JOURS`, purgée par la rétention générale ; écriture et lecture au mieux.
⚠️ Une passe qui rattrape sa propre erreur ne compte pas en échec. La rétention générale et les statistiques
d'analyse relancent la leur après l'avoir journalisée et alertée (`enEchec` vide, pour ne pas journaliser deux fois) ;
la vectorisation et l'analyse des conversations, non : leurs échecs se lisent dans leurs alertes.

**Les octets en base** (`GET /ops/stockage`, carte de `/ops`). La taille de la base, les plus grosses tables, et les
trois familles de fichiers gardées dans Postgres : la médiathèque (`rcs_media.bytes` : images, vidéos, PDF), visuels des brouillons de pub
(`pubs_brouillons.visuel_octets`), Flows (`flows.elements`, images en base64 comprises). Rouge au-delà de
`SEUIL_FICHIERS_EN_BASE_OCTETS` (500 Mo) de fichiers : le moment de les sortir vers un stockage objet. ⚠️ Mesure
coûteuse (le catalogue entier, une demi-seconde) : sa propre route, lue à l'ouverture de l'écran, jamais dans la vue
d'ensemble. `octet_length` lit la taille dans l'en-tête de la valeur, sans charger les octets.

**L'alerte quand un worker se tait ou redémarre en boucle** (`src/ops/surveillance-workers.ts`). L'API, le seul
processus qui ne dépend pas des workers, lit le battement de chaque rôle à chaque minute. Deux signes :
- **le silence** : au-delà de `SEUIL_SILENCE_WORKER_S` (trois minutes : plus large que le rouge de l'écran, pour ne
  pas alerter à chaque déploiement), une alerte Telegram qui dit la conséquence (messages, campagnes, analyses), un
  rappel par heure tant que dure le silence, puis le retour (« sans redémarrage » quand le worker était figé) ;
- **la boucle** : le battement reste frais, chaque redémarrage le réécrit, mais l'heure de démarrage change
  `SEUIL_BOUCLE_DEMARRAGES` fois en `FENETRE_BOUCLE_MS` (cinq en un quart d'heure, au-dessus de trois déploiements
  rapprochés). Sans ce signe, un worker qui plante après son premier battement passerait pour vivant.

🔴 Une alerte par épisode pour tout le service : un verrou court décide quelle copie envoie. La clé du silence porte
l'ÉPISODE (`alerte-worker:<rôle>:<dernier battement>`) : un second silence est une autre clé, annoncé aussitôt, même
par une copie de l'API qui vient de redémarrer et n'a rien en mémoire. Le retour, lui, n'est annoncé que par la copie
qui a annoncé le silence. Une alerte que Telegram refuse relâche son verrou : la minute suivante réessaie.
⚠️ Une ligne de battement abandonnée (un rôle retiré) alerte toutes les heures : l'effacer avec le changement de
rôles, comme l'a fait 0202. ⚠️ La sonde `vps-watch` (dépôt
messagingme-pilot) ne voit qu'un conteneur ARRÊTÉ, toutes les quinze minutes, et seulement sur le VPS : un worker
figé ou qui redémarre en boucle n'était vu de personne.

---

## 11. Limites connues

**Elles vivent dans [todo.md](todo.md), et nulle part ailleurs.** Un « reste à faire » qui existe à deux
endroits en existe zéro : l'un des deux sera fait sans que l'autre le sache.

Les deux qui ont le plus de conséquences aujourd'hui :

- **Les plafonds qui restent par copie** (le plafond par utilisateur, les petits plafonds, § 7) : N copies les
  servent N fois, délibérément ; les plafonds qui bornent un espace, une identité ou un quota de Meta comptent au
  total depuis le lot B (2026-09-28).
- **`web/lib/api.ts`** reste un hub de plus de 200 exports, dette connue et en croissance.

---

## 12. Invariants actifs

Ce qui gouverne encore le code aujourd'hui. Le récit de la découverte de chacun est dans le journal ; ce qui
suit est la règle, en une formulation courte.

### Sur les données

1. **`tenant_id = $1` sur CHAQUE requête.** La RLS est contournée (le rôle de l'application possède les tables), c'est le seul contrôle.
2. **`null` n'est pas `0`.** Une mesure absente et une mesure nulle sont deux faits différents ; un
   `if (!valeur)` fait disparaître la seconde, et l'écran reste crédible sans elle.
3. **Un merge jsonb n'écrase jamais une clé absente**, et un patch de fiche importe TOUJOURS
   `fichePatchSchema` : `ficheAgentSchema.partial()` ne rend PAS un objet partiel, le `.default()` survit au
   `.partial()`, et enregistrer l'objectif effacerait le ton et toutes les règles d'arrêt.
4. **Un index PARTIEL est un contrat avec une requête PRÉCISE.** Élargir le `where` sans élargir le prédicat
   ne produit aucune erreur, seulement un plan d'exécution différent.
5. **Une garde de validation se calcule sur l'état EFFECTIF après écriture** (`patch ?? courant`), jamais sur
   le corps de la requête : sinon elle ne ferme qu'un sens.
6. **On refuse une donnée ambiguë en le DISANT, on ne la devine pas.** Une date mal devinée ne ressemble pas à
   un bug, elle ressemble à une date : elle ne se voit qu'au moment où un rappel part un mois trop tôt, chez
   le client.
58. 🔴 **Une référence portée par une configuration se valide sur son EXISTENCE dans l'espace, pas sur sa forme**
   (`validateTriggerReferences`, `src/http/automations.ts`) : `avant_date.fieldKey` désigne un champ « date et
   heure » de l'espace, `agent_action.actionId` une action de l'espace. La vérification se refait à l'activation,
   même seule (une activation ne ranime pas une référence supprimée depuis) ; désactiver reste toujours possible.

### Sur les envois

7. **L'émission d'un événement d'automation est gouvernée par le CHEMIN appelant**, jamais par la dépendance
   partagée. L'exécuteur de scénario sert AUSSI les campagnes : publier depuis la pose de tag ferait émettre
   un événement par destinataire. Le défaut est « n'émet pas ». La pose d'une étiquette sur UN contact
   (`src/crm/poser-etiquette.ts`), commune aux cinq portes unitaires, n'a pas de défaut du tout : `publier` y
   est une option REQUISE, que l'agent et la fiche passent à vrai, le widget, l'outil MCP et le bloc de scénario
   à faux (l'exécuteur publiant à part, selon le lancement).
8. **Aucun chemin de MASSE n'émet** (action en masse, import CSV, API publique, campagne). Ajouter une
   émission sur l'un d'eux = envoi de masse involontaire et facturé. ⚠️ UNE exception, décidée et bornée : le
   balayage du risque de désengagement émet `risque_eleve` (§ 6, « Les balayeurs du worker »). ⚠️ Et la relance
   « Pas de réponse » d'un parcours né d'un chemin de masse (campagne, workflow HubSpot, envoi à un bloc :
   `workflow_runs.ne_en_masse`, migration 0295, figé à la naissance par `!publieLesEtiquettes`) n'émet rien tant que le
   contact n'a pas répondu (`masseMuette` dans `resume`) ; un « Aller à » franchi alors saute en `aller_a_masse`. Le
   réveil d'une Attente, lui, émet comme avant (question ouverte pour Julien, `todo.md`).
9. **Un template avec en-tête média ou carousel EXIGE son média à CHAQUE envoi**, et il faut envoyer un
   `media id`, jamais un `link` : l'URL du CDN de Meta est ACCEPTÉE puis échoue deux secondes plus tard en
   `131053`, son propre téléchargeur se prenant un 403. Le piège est invisible à une sonde qui se contente de
   lire l'URL. ⚠️ La clé du cache de préparation porte le NUMÉRO d'envoi : un `media id` est scopé au numéro
   qui l'a téléversé. Ce cache vit en mémoire ET en base (`medias_meta`, migration 0288, `PgMemoireDesMedias`) :
   espace, numéro, fournisseur, usage (`visuel` d'un modèle ou `fichier` d'un bloc) et empreinte de l'adresse,
   7 jours depuis le DÉPÔT, partagé par les redémarrages. Sans lui, chaque déploiement faisait relire le bucket
   (1,1 à 7,7 s par fichier, mesuré) et redéposer chez Meta. Il échoue OUVERT (base en panne, table absente : on
   dépose comme avant), la suppression d'un fichier de la médiathèque l'oublie, la suppression d'un espace
   l'emporte par la cascade. ⚠️ Un identifiant refusé par Meta APRÈS l'envoi (message parti, jamais livré) n'est
   plus guéri par un redémarrage : `delete from medias_meta where tenant_id = '<espace>'` (puis un redémarrage du
   worker, qui garde aussi sa mémoire) force le redépôt de tous les fichiers de l'espace.
10. **Le refus d'un visuel est AVANT la boucle** : y passer dans la boucle ferait voir 100 % d'échecs au
    quality gate, qui mettrait la campagne en pause avec un diagnostic trompeur.
11. **Un envoi qui n'a rien montré au contact ne se journalise pas** ; un envoi qui est parti se journalise
    toujours, quel que soit son déclencheur (campagne, inbox, bloc de scénario). Un opérateur qui voit la
    réponse sans voir la question ne peut pas reprendre la conversation.

Ajoutés par le lot 3 de l'API publique, et numérotés après le dernier invariant de ce § 12 pour ne décaler
aucun renvoi :

32. **L'échec d'un message LIBRE s'écrit dans `echecs_messages`, et lui seul** (`processStatuses` pour Meta,
   `traiterRapportRcs` pour smsmode) : un échec qui a touché un destinataire de campagne est déjà porté par sa
   ligne, et un message d'origine `campagne` est exclu à l'écriture. La lecture de plus n'a lieu que sur un
   échec qui n'a touché aucun destinataire : un statut ordinaire de Meta ne coûte aucune requête. Un rapport
   smsmode qui DEVANCE l'inscription du message dans le fil est écrit quand même, origine inconnue
   (`noterSansMessage`). Le journal des erreurs le lit en quatrième source (`message`) ; Analytics l'exclut
   (`campagnesSeulement`), parce que son compteur par code ne compte que les campagnes ; la purge RGPD efface
   les lignes de la personne.
33. **Un RCS libre a UN chemin, `envoyerRcsLibre`**, pour le bouton de l'Inbox et `POST /v1/messages/rcs`.
   Une MACHINE ne l'envoie qu'à une fiche qui a consenti ou nous a déjà écrit, qui n'a dit STOP ni en général
   ni en RCS, et que le cache ne dit pas injoignable ; l'OPÉRATEUR n'est soumis qu'au STOP RCS, par le point de
   passage unique de l'envoi, et son bouton reste celui d'avant.
34. **Les variables d'un destinataire de l'API ne touchent jamais la fiche** : `campaign_recipients.variables`,
   relues à l'envoi d'un message RCS (elles priment sur le champ de fiche du même nom) et au renvoi F7, remises
   à `null` par la purge RGPD. Un scénario ou un bloc les refuse (400) : il n'a nulle part où les ranger. ⚠️ Un
   parcours d'ÉVÉNEMENT porte, lui, ses variables (`workflow_runs.evenement.variables`) : seul un événement interne les
   remplit, l'API publique les refuse toujours pour un scénario.

Ajouté par le lot 4 de l'API publique :

35. **Le catalogue `/v1/templates` et l'envoi `/v1/sends` jugent un template par la MÊME construction**,
   `modeleLuDe` (`src/api/modele-envoi.ts`), que la lecture partagée `templateVarInfo` emploie aussi, puis
   `verdictModele`. Elle porte `raisonNonEnvoyable` : un en-tête d'un format qu'aucun envoi ne remplit, ce que
   le moteur refuse avant de partir (`carouselSendBlocker`, `headerMediaSendBlocker`, l'adresse du visuel
   tenant lieu d'identifiant), un en-tête TEXTE à variable (aucun paramètre d'en-tête texte n'est produit) et
   une adresse de bouton à variable qui n'est pas un lien tracé à jeton (`estLienTraceAvecJeton`,
   `src/links/rewrite.ts`). Le catalogue n'annonce pas ce template, l'envoi le refuse en 422
   `unsendable_target` (cible template, template d'ouverture d'un scénario, template d'un bloc), et
   `tests/v1-sends.test.ts` tient les deux sur les mêmes templates. Le jour où l'envoi remplit l'un de ces
   paramètres, `raisonNonEnvoyable` cesse de l'écarter, pour les deux à la fois. Un scénario publié est listé
   même s'il ne peut pas partir : `opening` le dit, et `entryNode` donne le bloc à viser pour une ouverture de
   session. Le nombre de variables du template d'ouverture n'est PAS relu pour `/v1/scenarios` (il coûterait la
   liste complète du WABA par appel) : il se lit dans `/v1/templates`.
36. **Le template qu'une cible `node` fait partir est lu chez Meta, comme celui d'un scénario**
   (`modeleDOuverture(graph, depuis)`) : la catégorie retenue est la plus stricte de la lue et de la déclarée
   (`categoriePlusStricte`), illisible = refus. Le nombre de variables, lui, ne se compare PAS : `params` est
   refusé sur un bloc, dont le template résout ses variables par les sources de la console, contact par contact.
   Un SCÉNARIO appelé sans `params` (absent ou vide) reprend les champs choisis dans son bloc d'ouverture
   (`modeleDOuverture(graph).sources`, argument `duBloc` de `modeleEnvoyable`) s'ils couvrent exactement les
   positions 1 à N du corps, sans source `variable` : ils deviennent le `paramMapping` de l'envoi, résolu par
   destinataire comme un `params` fourni. Seuls les champs du BLOC comptent, pas les indices posés sur le template
   (`template_param_hints`, que l'API ne lit pas). `params` fourni prime et son compte reste vérifié ; des champs
   qui ne couvrent pas tout laissent le 422 `unsendable_target`, qui le dit ; un template sans variable ignore des
   champs restés d'une version précédente.
37. **`POST /v1/messages/whatsapp` cherche le fil, il ne le crée jamais** (`PgInboxStore.filDuContact`, même
   fragment de `wa_id` que `ouvrirConversationDuContact`) : sans fil, pas d'entrant, donc fenêtre fermée par
   construction, 422 sans rien écrire. `POST /v1/messages/rcs`, lui, ouvre le fil APRÈS l'envoi, et rend
   `conversationId: null` si ce fil est devenu introuvable entre-temps (le message, lui, est parti).
38. **Un numéro DÉLIÉ n'envoie rien, et c'est `MetaClientFactory.clientForTenant` qui le refuse** (migration
   0180, bloc « Canaux et services » de l'Accueil). Délier ne touche à rien chez Meta : `phone_numbers.delie_le`
   est posé sur tous les numéros de l'espace, le jeton chiffré reste, et « Relier » le remet à nul. Le refus
   (`NumeroDelieError`, `statusCode = 409`) sort en 409 lisible de toute route d'envoi par le gestionnaire
   d'erreurs, sans qu'aucune ne le connaisse. La garde est REQUISE dans `MetaClientFactoryOpts` (`numeroDelie`).
   ⚠️ Elle est mise en cache 5 s par process (`NUMERO_DELIE_TTL_MS`) : un envoi peut encore partir 5 s après
   « Délier », du worker comme de toute copie de l'API autre que celle qui a servi le geste (elle seule vide son
   cache ; aucune invalidation ne traverse les processus, et cette fenêtre de 5 s est acceptée). Dans l'autre
   sens, le worker ou une autre copie peut refuser à tort pendant 5 s après « Relier » : aucune pause `numero_delie` ne s'écrit sans relecture en base hors cache
   (`numerosDelies.pauserCampagne`, `PgNumeroDelieStore.pauserCampagne` : une seule instruction, `status in
   ('running','scheduled')` et `exists` sur `phone_numbers.delie_le` avec `for share`, sérialisée avec `relier` ; elle
   n'écrase jamais une pause d'opérateur ; requise dans `RunJobDeps`, transmise au moteur), et une automation refusée efface son tir,
   SAUF un rappel « avant la date » : son balayage republie tout rappel sans marqueur, donc l'effacer le relancerait
   chaque minute et rejouerait ce que le parcours a fait avant l'envoi refusé.
   `POST /v1/messages/whatsapp` rend ce refus en 409 `number_unlinked` dans l'enveloppe `{ error, code }` ;
   `POST /v1/sends` refuse avant de créer l'envoi, en 409 `number_unlinked`, quand le premier envoi est WhatsApp ; le
   MCP le traduit en `RefusOutil` ; les routes de la console le rendent en 409 `{ error }`. Un parcours vérifie le
   numéro avant tout effet dès qu'il enverra par WhatsApp (`verifierNumeroWhatsApp`, `envoieParWhatsApp`, câblé sur
   `MetaClientFactory.verifierNumero`), au démarrage (`runFrom`) comme à chaque reprise (`resume`, `advance`,
   `envoyerBlocDepuisAgent`) : l'e-mail et l'appel API qui précèdent ne partent pas et ne se rejouent pas. Sans la
   garde des reprises, le bail de 15 minutes d'un réveil (ou chaque message du contact) rejouait ces effets tant que
   le numéro restait bloqué (`tests/numero-bloque-reprise.test.ts`). Limite : le cache de 5 s.
39. **Délier met en pause `numero_delie` les campagnes `running` et `scheduled` de l'espace dont un étage est
   WhatsApp** (repli compris), `paused_until` à nul, `scheduled_at` gardé. Le balayage de reprise ne les voit
   jamais (motif hors du `where` de `reprendreCampagnesDues` et du prédicat de `campaigns_reprise_idx`, tenu par
   `tests/numero-delie-migration.test.ts`). « Relier » les rend `scheduled` si `scheduled_at` est posé, `running`
   sinon, et c'est le balayage des campagnes gelées qui les relance dans la minute : aucun enfilement depuis
   l'API. Une campagne lancée ou reprise PENDANT la déliaison est mise en pause au premier refus du point de
   passage, même quand WhatsApp n'est qu'un repli. En cours de run, un scénario démarré par destinataire
   (campagne de scénario, cible `node`) qui bute sur ce refus rend son destinataire à la file (`relacher`, jamais
   `failed`) et arrête le run ; sur un étage « message et scénario », le destinataire reste `sent` (message parti,
   scénario non démarré) et le run s'arrête après lui, sauf s'il était le dernier : la campagne sort alors par son
   statut normal. Une campagne « Au fil de l'eau » en pause n'inscrit aucun
   arrivant (`listRunningByWebhook` ne lit que `running`).
40. **Les entrants d'un numéro délié sont écartés en TÊTE du job `webhook`** (`ecarterLesEntrantsDelies`), avant
   le journal brut et chaque étape : messages, échos de l'agent de Meta et bascules de contrôle. Les ACCUSÉS de
   livraison sont gardés. Coût : une lecture par clé primaire de `phone_numbers` par lot, zéro pour un lot
   d'accusés purs. Une lecture en échec rend le lot tel quel (comportement d'avant), jamais un job en échec.
   Routes : `POST /tenants/:tenantId/numero/delier` et `/numero/relier` (admin), journalisées `numero.delie` et
   `numero.relie`. **Débrancher la chaîne** (`DELETE /tenants/:tenantId/channels-me/connection`, admin) supprime la
   seule ligne `channelsme_connections` : liens et publications n'ont aucune clé étrangère vers elle, les posts
   déjà parus et leurs boutons continuent de démarrer leur scénario. Sur l'Accueil, la pastille d'une carte se
   déduit de son interrupteur par `teinte(ligne, aTerminer)` (`web/lib/canaux-services.ts`) : `null` quand l'état est
   inconnu, jamais un gris (un gris dirait « éteint », ce qu'on n'a pas lu) ; `ligneRcs('echec')` ne donne ni
   interrupteur ni pastille ; la pastille du numéro passe à l'ambre quand `status.dot` est rouge ou ambre
   (`numeroASurveiller`). La carte Shopify lit `GET /tenants/:tenantId/integrations/shopify` (`ligneShopify`) : un 404
   de routeur (instance sans Shopify) ou une lecture en échec ne donne pas d'interrupteur ; sinon son geste
   `ouvrir_shopify` vaut dans les deux sens, sans confirmation, et mène à Tools > Intégrations, seul endroit qui
   coupe une boutique (la coupure retire l'app chez Shopify). ⚠️ Jamais un geste nul pour une boutique branchée :
   `Toggle` désactivé se peint grisé et ne se lit plus comme allumé. Les logos vivent dans
   `web/components/LogosCanaux.tsx` (SVG inline, tracés Simple Icons ; icône de la Chaîne WhatsApp dessinée maison) ;
   `LogoHubSpot` y sert aussi le bloc HubSpot de l'Accueil.
   Les chiffres des cartes : `GET /tenants/:tenantId/accueil/volumes` (module stats, garde admin) rend `{ jours,
   whatsapp: { envoyes, recus }, rcs: { envoyes, recus } }` sur une fenêtre glissante de `JOURS_VOLUMES` (30) jours,
   calculé par `PgStatsStore.volumesParCanal` depuis `conversation_messages` (par `channel` et `direction`, fils de
   test exclus, modèles INCLUS, isolation par `cv.tenant_id = $1`, préfiltre `cv.last_message_at > now() - jours - 1 h`
   servi par `conversations_tenant_recent_idx`, exact parce que les trois écritures de message avancent
   `last_message_at`). Ce périmètre diffère volontairement de
   « Messages échangés », qui exclut les modèles sortants : sans eux, un espace qui ne fait que des campagnes lirait
   « 3 envoyés » après 5 000 messages. La console ne lit la réponse que par `lireVolumesCanaux`
   (`web/lib/chiffres-canaux.ts`), qui rend `null` sur toute forme inattendue : la carte n'affiche alors rien,
   jamais un zéro inventé. Le chiffre de l'agent de Meta : `GET /tenants/:tenantId/mba/:phoneNumberId/messages` rend
   `{ messages }`, le nombre de messages `direction = 'out'` dont l'origine effective (`ORIGINE_EFFECTIVE_SQL`) vaut
   `mba`, sur les fils non test de l'espace (`c.tenant_id = $1`), sans borne de date
   (`PgStatsStore.messagesEcritsParMba`, dépendance requise de la route) ;
   `direction = 'out'` tient le prédicat de l'index partiel `conversation_messages_origin_idx` (0099). Il s'affiche
   par `ChiffreMessagesTenus` (`web/components/EnteteAgent.tsx`) en mode MBA (`mba: true`, libellé seul), dans le
   cadre de l'agent de Meta de l'Accueil et dans MBA > Paramètres ; l'agent IA garde `{ messages, jours }` et sa
   légende. La colonne des dossiers de l'Inbox mesure `calc(theme(spacing.60) + theme(spacing.px))` et part du bord,
   pour que sa bordure tombe sous le séparateur de l'entête (`lg:w-60` puis `w-px`, `AppShell`) ;
   `inbox-dossiers.spec.ts` le mesure.
62. 🔴 **Le message d'un inconnu à une Free pleine est écarté juste après ceux d'un numéro délié** (2026-10-25,
   `ecarterLesInconnusDesEspacesPleins`), avant le journal brut et chaque étape, accusés gardés, et de la même façon
   avant l'ingestion de la filière application (`messagesEcartes`). La lecture du numéro vers l'espace est celle du job
   (`uneLectureParNumero`), partagée avec le rattachement : la porte n'ajoute aucune lecture de `phone_numbers`. Coût :
   en Entreprise, rien que l'offre en cache (`OffresEnCache`) ; en Free, en Pro et en Business, une requête de plus par
   espace et par lot (depuis le 2026-11-13 pour les deux derniers). Seul le
   STOP d'un inconnu passe, pour écrire sa fiche désabonnée, jamais sa conversation. Une lecture en échec laisse entrer.
41. **Le nom de l'espace** : `GET /tenants/:tenantId/nom` rend `{ nom }`, `PATCH` avec `{ nom }` le change. Les deux
   vivent dans le module `admin` (`src/http/users.ts`, monté avec `g.admin`) : `scopeTenant` et la garde admin du
   groupe, un agent ou un manager reçoit 403. Validation par `nomEspace` (`src/user/nom-espace.ts`), partagée avec
   `/auth/signup` et le nom construit par l'inscription Google : rogné, 1 à 80 caractères, sans `\p{Cc}`, `\p{Cf}`,
   `\p{Zl}`, `\p{Zp}` ni remplissage hangul, au moins une lettre ou un chiffre. Écriture par `PgUserStore.setTenantName`, sans migration
   (`tenants.name` existe depuis 0001). Un nom inchangé n'écrit rien. Audit `espace.renomme`, cible
   `{ kind: 'tenant', id }`, détail VIDE : un nom d'espace peut être celui d'une personne
   (« Espace de <nom complet> », ou « <nom complet>’s workspace » depuis un écran anglais, à l'inscription Google), et
   `audit_log` est gardé deux ans. La carte « Espace » de Compte & équipe traduit le 404 d'une API pas encore déployée par un
   message au lieu d'une panne.
42. **Un numéro fourni dont l'abonnement est SUSPENDU n'envoie rien, au même point que le délié** (lot 4,
   `MetaClientFactory.verifierNumero`). La garde lit d'abord le délié, puis la suspension (le délié prime), et lève
   `NumeroDelieError` ou `NumeroSuspenduError`, deux filles de `NumeroBloqueError` (`motif`, `statusCode = 409`) :
   chaque appelant attrape la mère, et la route publique rend `number_unlinked` ou `number_suspended` selon le
   motif (`POST /v1/messages/whatsapp`, et `POST /v1/sends` avant de créer l'envoi). La suspension ne vise que le
   numéro FOURNI : `creerLectureSuspension` exige que le numéro connecté ait les chiffres du numéro attribué, sans
   quoi un numéro apporté par le client n'est jamais coupé par notre abonnement. Cache de 5 s par process
   (`creerGardeNumeroSuspendu`), REQUIS dans `MetaClientFactoryOpts` (`numerosSuspendus`). Les campagnes se mettent
   en pause `numero_suspendu` (sans relecture en base, contrairement au délié) ; le webhook la lève au paiement
   (`leverPausesSuspension`), et le balayage la lève aussi, ce qui rattrape une pause reposée par une copie dont le
   cache disait encore « suspendu » juste après le paiement (au pire 15 minutes). Le tour d'un agent IA lit
   `numeroBloque` AVANT le modèle : rien n'est débité, la session reste ouverte. La remise d'un fil que personne ne
   suit le laisse à l'équipe, comme sans numéro. Un fil déjà tenu par l'agent de Meta lui reste : rien ne change
   chez Meta.
43. **Un template à lien tracé reçoit son suffixe à CHAQUE envoi, quel que soit le chemin**, et `tracked_links`
   décrit ce que Meta porte. Un bouton soumis en `/r/<code>/{{1}}` exige un composant `url` (131008 sans lui,
   132000 en trop) : la campagne le calcule en lot, le bloc de scénario et l'envoi manuel de l'Inbox
   (`src/inbox/envoi-modele.ts`) par `suffixesPourUnEnvoi` (`src/links/suffixes-envoi.ts`). Seuls les liens
   CONFIRMÉS `avec_jeton` hors carte de carousel comptent. La création ET l'édition d'un template passent par
   `soumettreAvecLiens` (`src/http/templates.ts`) : Meta accepte, les liens soumis sont confirmés et ceux d'avant
   qui ne sont plus dans le template déconfirmés (`deconfirmer`, leur code redirige toujours) ; Meta refuse (quota
   d'éditions, nom déjà pris), les liens d'avant sont remis dans leur état (même code, destination, jeton,
   confirmés), parce qu'`allocate` remet la confirmation à zéro sur chaque position qu'il touche. Un bouton qui porte
   déjà NOTRE lien (`codeDuLienTrace` : le ré-habillage ne connaît que l'hôte d'aujourd'hui, un template soumis sous
   un ancien nom réaffiche donc notre lien brut) n'est ni retracé (son code pointerait vers lui-même) ni déconfirmé.
44. **La lecture des fils par l'API (lot 13, domaine 1) vit dans un magasin À PART** (`PgConversationsV1`,
   `src/api/conversations-v1.pg.ts`), en lecture seule : la liste de l'Inbox est sur le chemin chaud de l'écran, on
   ne l'alourdit pas pour l'API. 🔴 Chaque requête filtre `conversations.tenant_id` ; `conversation_messages` n'a pas
   de `tenant_id`, la jointure est le contrôle. « À traiter » y est le MÊME prédicat que l'Inbox (`A_TRAITER_V1_SQL`,
   recopié, tenu par `tests/v1-conversations.test.ts`), et un contact bloqué y disparaît comme dans l'Inbox.
   L'identifiant PUBLIC d'un message est celui de Meta (`meta_message_id`, celui que rendent l'envoi et les
   événements), sinon `msg_<uuid>` ; le curseur est opaque (base64url de l'instant à la microseconde et de
   l'identifiant), et un curseur illisible rend 400 `invalid_cursor`, jamais une page qui recommence. Le droit
   `conversations:read` est neuf et N'A PAS été donné aux clés existantes (décision de Julien du 2026-10-08) ; la page
   « Démarrer » le donne à la clé qu'elle crée. Le fichier d'un message reçu passe par la MÊME `lireMediaMessage` que
   l'Inbox (une seule définition dans `src/index.ts`, `tests/media-cablage.test.ts`). Côté Claude, les trois outils
   qui LISENT un fil, et `reply_in_open_window` (comme `POST /v1/messages/whatsapp`, décision de Julien du
   2026-10-08), sont ouverts dans toutes les offres ; seuls étiqueter et affecter gardent `fonction: 'inbox'`.
   🔴 **Le statut d'un message envoyé** (`conversation_messages.statut` et `statut_le`, migration 0225) s'écrit dans
   la MÊME requête que la livraison d'un destinataire de campagne (`PgRecipientStore.updateDeliveryByMessageId`, un
   CTE de plus), donc par toute file qui applique des accusés, avec la même règle (ne jamais reculer, sauf vers
   l'échec) ; `statut_le` est l'instant de l'accusé selon Meta, sinon l'heure de réception. Le compte rendu reste
   celui des destinataires de campagne, dont l'appelant déduit l'échec d'un message libre. Un message reçu ne rend
   jamais de statut, et un échec est définitif ; son code et son motif viennent d'`echecs_messages` (message libre),
   sinon de `campaign_recipients` (modèle de campagne). Aucune reprise : un message envoyé avant le 2026-10-08 garde
   un statut `null`.
45. **L'envoi au format de Meta (`POST /v1/messages`, lot 13, domaine 2) partage TOUTES les gardes du texte** :
   `repondreAvecUnMessage` et `repondreDansLaFenetre` passent par le même `repondreAvec` (`src/inbox/repondre.ts`),
   et les deux routes par les mêmes étapes (`jusquAuFil`, `envoyerEtRepondre`, `src/http/v1-messages.ts`) : une garde
   ajoutée vaut pour les deux. Le corps est validé par `schemaMessageMeta` (`src/api/message-meta.ts`, strict, bornes de
   Meta dans `BORNES_META`), puis SEUL le type et son contenu partent (`corpsPourMeta`) par `MetaClient.sendMessage`,
   le destinataire étant celui de la fiche. Les médias ne passent que par une URL https (`link`) : Meta les cherche,
   rien ne transite chez nous. L'Inbox garde l'aperçu (`apercuDuMessage`) et le type.
46. **Un modèle créé par l'API ou par Claude (lot 13, domaine 3) passe par la création de l'écran Modèles** :
   `creerUnModele` (`src/http/templates.ts`) porte les champs des liens, le compte WhatsApp, le flow publié et la
   soumission avec les liens tracés ; la route de la console, `POST /v1/templates` et `create_template` l'appellent.
   Le corps de Meta est validé par `schemaModeleMeta` puis traduit par `versModeleConsole` (`src/api/modele-meta.ts`) ;
   `create_template` et `update_template` l'ANNONCENT à Claude (livraison 9a de B10, décision de Julien du 2026-12-02) :
   chaque composant en `oneOf`, nommé par la valeur fixe de son `type`, chaque borne, la liste des langues, `https://`,
   la durée ; `update_template` n'annonce qu'un en-tête texte, le seul qu'il pose. Le schéma annoncé est écrit avec les
   constantes du format (`BORNES_MODELE`, `MOTIF_NOM_MODELE`, `BORNES_DUREE`) et tenu à
   `z.toJSONSchema(schemaModeleMeta)` par `tests/mcp-modeles-format.test.ts` (la mise à plat de la parité, forme par
   forme, le caractère requis compris) : une borne ajoutée au format sans être annoncée rend le job `unit` rouge. ⚠️ La
   liste des langues n'entre pas au contrat OpenAPI : elle y changerait `language: string` en une union dans les types
   du SDK, un resserrement pour les intégrateurs. ⚠️ Une adresse annoncée ne porte pas de `format: 'uri'` : un
   validateur strict y refuserait un champ de la fiche (`{ville}`) ou un accent, que Zod accepte (relecture de la 9a).
   `creerModeleDepuisMeta` (`src/api/creer-modele.ts`) ajoute le seul geste propre à l'API, l'en-tête par adresse :
   `telechargerEntete` (`src/api/entete-par-url.ts`, gardes d'une adresse saisie par un client, type décidé par la
   signature des octets) puis le dépôt chez Meta de l'écran Modèles (`uploadImage`), sous une des trois places de la
   copie (`placesDeTelechargement`), tenue du téléchargement à la fin du dépôt. Les champs `{cle}` des liens sont jugés
   AVANT le téléchargement. Une erreur de Meta se traduit par `refusDeMeta` : jeton refusé (409 `meta_auth_failed`),
   passagère (429 avec `Retry-After`), contenu refusé (422 `meta_rejected`). La création compte `templates.create` à
   l'usage, hors quota du jour, et ne prend PAS la place lourde (une par copie), qu'un téléchargement de 20 s prendrait
   aux envois. `create_template` et `send_template_to_contact` exigent une personne (jeton OAuth) : une clé d'API ne les
   voit pas. Par Claude, l'accord de la personne est déclaré par le client (décision de Julien du 2026-10-25) : le clic
   du oui de `send_template_to_contact` envoie `consent: opted_in` signé de la personne qui a préparé, que
   `appliquerConsentement` refuse sur une fiche désabonnée.
   🔴 **Le prix que Claude dit vient de la grille de Meta, jamais d'une skill** (plan 2026-11-06) : `list_templates` rend
   `prix_meta` (le tarif de BASE de Meta par message livré en France, par catégorie, sans commission ni palier, et la
   date de la grille), `create_template` celui de SA catégorie, tous deux par `prixMetaFrance` (`src/mcp/prix-meta.ts`)
   sur la grille du Crédit WhatsApp (`grilleMeta`, `grilleEnVigueur`). Sans tarif français, rien : jamais le tarif d'un
   autre marché sous le nom de la France. Une grille absente ou illisible rend `null` sans faire échouer l'outil. Les
   skills ne chiffrent aucun prix (`tests/plugin.test.ts`) : elles renvoient à `prix_meta`. Les règles des catégories
   que Claude applique avant de soumettre sont dans la skill `regles-whatsapp`, reprises des pages de Meta.
47. **Le cœur de `POST /v1/sends` est une fonction, `lancerEnvoiPublic` (`src/api/envoi-public.ts`)**, que la route et
   le clic d'un envoi au oui (`src/mise-en-ligne/envois.ts`, pour `send_template_to_contact` et
   `send_scenario_to_contact`) appellent sur les MÊMES dépendances (`depsEnvois`, `src/index.ts`) : validation,
   idempotence, cible, gardes du numéro, modèles du mois, destinataires, consentement, campagne scellée avec sa clé,
   enfilement. Elle rend `{ statut, corps }` au lieu d'écrire la réponse ; le compteur est celui de l'appelant (le garde
   d'usage pour la route ; aucun pour le clic, un envoi de la console), appelé au même endroit. Le oui juge d'abord la
   cible par ses pièces, sans rien écrire (`jugerCible`). L'outil refuse les valeurs que Meta refuserait à l'envoi
   (retour à la ligne, tabulation, cinq espaces de suite), et le oui construit le corps de l'API pour une personne, ses
   valeurs en sources `literal`.
56. **Une campagne depuis l'assistant passe par la console, et ne part que sur le clic d'un admin (le oui, B8)**
   (`src/mcp/outils-campagnes.ts`, spec `docs/superpowers/specs/2026-10-20-campagnes-depuis-claude-design.md`). Les
   quatre outils sont gardés par la fonction `console` (celle des campagnes de l'écran) ; les filtres d'analyse, par
   `analyse`. La cible (`src/mcp/cible.ts`) passe par `parseBulkTarget` et REFUSE ce que la console accepte : une cible
   sans critère (qui serait « tous les contacts »), et tout ce qui dépasse un plafond (refusé, jamais tronqué).
   `tag_contacts` est l'action en masse (`applyEditsMany`) : plafond coûteux, aucune émission ; elle pose (`add_tags`) et
   retire (`remove_tags`, B10, livraison 7g-4), l'un des deux au moins, jamais la même étiquette dans les deux. `prepare_campaign` lit le
   modèle chez Meta comme `POST /v1/sends` (`modeleEnvoyable`, `src/api/modele-envoi.ts` ; la catégorie est celle de
   Meta, jamais choisie par l'assistant), puis appelle `preparerCampagne` et `createCampaignWithRecipients` sur le MÊME
   objet que la route (`depsCampagnes`, `src/index.ts`), avec le débit et le réessai de l'assistant de la console par
   défaut (60 messages par minute, réessai coché : `DEBIT_*_CAMPAGNE`, égaux à ceux de `web/lib/campagne-chaine.ts` par
   un test), toujours passés, donc toujours portés par la campagne (`reessai_par_campagne`), et, depuis la livraison 9b
   de B10, les heures ouvrées avec le rattrapage que l'assistant en dérive (`businessHoursOnly`,
   `rattrapageHorsHoraires: !heuresOuvrees`, jamais un autre couple ; décochées par défaut, d'où le rattrapage à toute
   heure), refusées, à la préparation comme au clic d'un brouillon, dans un espace dont les heures réglées n'ouvrent
   aucun jour (`horairesExploitables` sur les heures que lit le moteur, `REFUS_HEURES_SANS_OUVERTURE` dans
   `src/campaign/pause.ts` ; un espace qui ne les a jamais réglées prend celles du serveur, qui ouvrent), les réponses à
   l'équipe (`devenir` « inbox », jamais avec un répondeur désigné : `problemeDeRepondeur`) et leur répartition
   (`assignation`, seulement avec elles, sa personne lue dans l'espace par `listerMembres`, ni désactivée ni invitée en
   attente, refusée sinon) ; le récapitulatif d'un lancement dit le débit, les heures, le réessai et ce que devient une
   réponse (par `devenirEffectif` : la personne par son adresse et son nom, `quiEst`, l'agent IA désigné par son nom),
   pas celui d'une reprise, qui dit l'échéance d'une pause hors des heures d'ouverture (portée par la garde du clic,
   `jusqua`) ; la date choisie se range sur le brouillon (`prevue_le`)
   sans le programmer. Aucun code n'est plus délivré (B8, lot 1 du CSM virtuel) : `prepare_campaign` prépare un oui
   (`mises_en_ligne`, action `campagne`, `src/mise-en-ligne/envois.ts`) qui garde l'état RELU en base
   (`etatPourConfirmation` : modèle, catégorie, date, variables, destinataires en attente, statut, et depuis la
   livraison 8d de B10 le débit et le réessai des échecs ; ce dernier lu par la règle même du balayage de relance,
   `REESSAI_EFFECTIF_SQL` dans `src/campaign/store.pg.ts` : la case de la campagne, sinon l'ancien réglage de son
   espace ; depuis la livraison 9b, les heures ouvrées, le rattrapage, le devenir et le répondeur du PREMIER étage, la
   répartition, l'adresse et le nom de sa personne, lus par la condition même de l'affectation, `MEMBRE_QUI_RECOIT_SQL`
   dans `src/inbox/assignation-campagne.ts`, partagée avec `assignerSiLibre` : un membre de cet espace, non désactivé ;
   et le nom de l'agent IA désigné, un agent actif de cet espace, sinon aucun) ; le clic d'un admin
   le relit, refuse ce qui a changé, puis appelle `lancerCampagne` (`src/campaign/lancement.ts`), la fonction du bouton
   « Lancer » : un brouillon daté est PROGRAMMÉ à sa date, une campagne en pause reprend tout de suite. `launch_campaign`
   prend l'identifiant du oui, rend ce que le clic a fait et reprend une exécution coupée : une campagne qui n'est plus
   en brouillon ni en pause est « déjà partie », jamais relancée. La table `campagne_confirmations`
   (`src/campaign/confirmation.ts`) reste la MARQUE d'un brouillon de l'assistant, seul cas où `replaces` le supprime
   (après la création du nouveau). La console montre la
   date d'un tel brouillon et son bouton devient « Programmer pour le … » (`lancementDuBrouillon`). Le quota du jour des
   modèles de l'API ne s'applique pas : une campagne de l'assistant est une campagne de la console. Une liste de
   `contact_ids` se résout DANS l'espace (`contactIdsForTarget`) et une liste qui n'y désigne personne est refusée ;
   sur un espace à plusieurs numéros, `prepare_campaign` exige `phone_number_id` ; un brouillon qui n'aurait aucun
   destinataire est supprimé aussitôt et refusé avec ses motifs.

   Depuis la livraison 9c de B10 (décision de Julien du 2026-12-02), `prepare_campaign` prépare aussi une campagne de
   scénario, celle de l'assistant (« Modèle et scénario ») : `scenario`, l'identifiant ou le code `scn_` d'un scénario
   du Builder lu dans l'espace du jeton par `lireParApi`, comme les outils de scénario (un scénario Shopify ou HubSpot,
   que la console accepte, y est inconnu), exclusif du modèle et passé à la route sous `workflowId`, sans modèle. Avant
   le plafond et Meta : l'offre `scenarios`, un graphe publié vide (`conflict`), la règle d'ouverture de la route,
   sortie de `preparerCampagne` en `refusDOuverture` (`src/http/preparation-campagne.ts` : même phrase, même rang, 400,
   que la route rejuge sur le graphe qu'elle relit), et une ouverture RCS (`canalDOuverture`), que l'assistant refuse
   aussi. Le modèle d'ouverture est celui de `modeleDOuverture`, jugé chez Meta par `modeleEnvoyable`, qui donne la
   catégorie ; sans `variables`, les champs choisis dans le bloc d'ouverture en tiennent lieu s'ils couvrent les
   positions 1 à N (`duBloc`, comme `POST /v1/sends`, point 36), et passent le contrôle des champs des variables données
   (B0d : un champ que l'espace n'a pas est nommé dans le refus, `not_found`). Le débit, le réessai et les heures
   ouvrées partent comme dans la console ; les réponses à l'équipe, la répartition et le répondeur sont refusés
   (`invalid_args`) : le scénario répond tant que son parcours attend, puis le répondeur de l'espace. Le récapitulatif
   de l'outil ne rend ni le réessai ni ce que devient une réponse, et la reprise de `control_campaign`
   (`prepare_resume`) rend le scénario d'une campagne de scénario, jamais un modèle vide. 🔴 Le graphe relu après la
   création doit être celui que l'outil a jugé (comparé sans disposition) : republié pendant la préparation, le
   brouillon neuf est retiré et l'outil refuse (`conflict`), avant que l'ancien d'un `replaces` ne parte. L'état relu
   porte alors `workflowId` (la colonne que lit le moteur) et `scenario` (`ScenarioDeCampagne` : la ligne de l'espace
   hors scénario système, comme `getById` la lit au départ de chaque parcours, son nom, la dernière version de
   `workflow_versions` et sa date, son graphe PUBLIÉ sans disposition, `sansDisposition` de `src/workflow/graph.ts`) ;
   la garde du clic porte aussi ce que le scénario fait partir hors de WhatsApp (`ceQuiPart`, relu au clic, pas par une
   exécution reprise). Republié, modifié, renommé ou supprimé depuis le bouton, le clic est `modifiee` ; un brouillon ou
   des blocs seulement déplacés ne changent rien ; une campagne dont la ligne n'est plus un scénario de l'espace est
   refusée dès la préparation du oui (409). La page, au lancement comme à la reprise, dit le scénario et sa version, son
   modèle d'ouverture et ses variables, puis chaque envoi possible de son graphe publié, tous les blocs, joignables ou
   non, chacun une fois, hors de WhatsApp compris (`envoisDuParcours`, `src/workflow/envois-du-parcours.ts`, bloc par
   bloc par la lecture de `actionOf` et les conversions du moteur) ; seul en sort le bloc qu'elle nomme à part, le
   modèle d'une ouverture WhatsApp lisible : le modèle de repli d'une ouverture RCS, ou celui d'une ouverture illisible,
   y est dit, avec l'accord du contact qu'il ne vérifie pas, le premier modèle du départ partant comme une ouverture. Un
   « Aller à » vers un autre scénario, un type inconnu et les outils d'un agent IA ou de l'agent de Meta (lancer un
   scénario, envoyer un bloc, appeler une API), qu'elle ne décrit pas, se disent, avec le conseil d'ouvrir le scénario
   ou l'agent dans la console. Elle ne promet pas le réessai : le destinataire d'une campagne de scénario porte
   `wf-<id>`, que l'accusé d'échec de Meta ne retrouve pas. Aux heures ouvrées, seuls les départs attendent
   l'ouverture : la suite du parcours part à son heure, sauf une Attente réglée sur les heures ouvrées, ce que la page
   et la description de `business_hours_only` disent. 🔴 Rien n'est figé : le moteur relit le graphe publié au départ de
   chaque contact puis à chacune de ses étapes (`campagne_scenario`, `graphe: 'publie'`), mais les variables résolues et
   la catégorie sont posées à la préparation, sur le modèle d'ouverture d'alors, que le moteur ne compare pas à
   l'ouverture en ligne (`todo.md`) ; la page dit la relecture, et ce qui est fixé. ⚠️ Un scénario envoie depuis le plus
   ancien numéro de l'espace (`getTenantPhoneNumberId`), jamais depuis le `phone_number_id` de sa campagne (`todo.md`) :
   `prepare_campaign` prend donc ce numéro pour une campagne de scénario, et refuse tout autre `phone_number_id`
   (l'exigence d'un `phone_number_id` sur un espace à plusieurs numéros ne vaut que pour une campagne de modèle).
57. **Les champs depuis l'assistant n'ont aucune logique propre** (`src/mcp/outils-champs.ts`). `list_fields` lit le
   référentiel comme `GET /v1/fields` ; `create_field` appelle `creerChamp` (`src/http/fields.ts`), celle de l'écran
   Contenu et de `POST /v1/fields` (clé dérivée du libellé, champ de base refusé) ; tous deux sont ouverts à toutes les
   offres, comme l'API. `set_contact_field` est l'action en masse « définir un champ » du mini-CRM : la garde
   `defPourEcriture` (exportée de `src/http/contacts.ts`, un champ de base absent est créé à la volée),
   `validateFieldValue` puis `canonicalizeFieldValue`, et `applyEditsMany`, qui n'émet aucun événement ; fonction
   `console`, plafond des opérations coûteuses, cible de `lireCibleMcp`. Le reste du menu Contenu (B10, livraison 1a)
   passe par les fonctions que les routes appellent désormais aussi : `modifierChamp` et `supprimerChamp`
   (`src/http/fields.ts` ; la suppression n'efface que la définition, les valeurs restent dans `contacts.fields`),
   `renommerEtiquette` et `supprimerEtiquette` (`src/http/tags.ts`), `creerContactALaMain` (`src/http/contacts.ts` :
   validation des champs contre l'espace, opt-in par défaut pour l'écran, que l'outil exige au contraire (`opt_in`), un
   accord donné devant être un booléen (sinon 400 après le numéro, avec la phrase de l'import, `ACCORD_INVALIDE`, depuis
   la relecture de la livraison 8d de B10),
   l'upsert de la console `creerUnContactALaMain` partagé dans `src/index.ts`, limite de contacts, ligne
   `contact.created`) ; les outils vivent dans `src/mcp/outils-champs.ts` et `src/mcp/outils-fiches.ts`. La livraison 1b
   y ajoute l'import d'un CSV par `apercuImport` et `importerCsv` (`src/http/import.ts` : la route garde sa case,
   `import_csv_coche` qui lève un STOP, donnée seulement par un accord lu, un booléen ou rien, un accord d'une autre
   forme étant refusé en 400 par `importerCsv` depuis la livraison 8d de B10, quand l'outil passe toujours `import` ; 🔴
   avant d'écrire, l'outil calcule par
   `effacementsDeLImportPour` ce que « le plus ancien laisse sa place » effacerait, et refuse en `conflict` tant que
   `delete_oldest` n'accepte pas ce nombre, comme l'aperçu de la console l'annonce avant sa confirmation), les refus
   possibles par `refusPossibles`
   et l'export RGPD par `exporterHistorique` (`src/http/contacts.ts`, la trace `contact.exporte` au nom de l'auteur) ;
   les désabonnés, les bloqués, l'historique et le bilan sont lus sur les MÊMES magasins que les routes (`contactStore`,
   `contactHistoryStore`, `chiffrage`, câblés dans `src/index.ts`). L'Inbox depuis Claude (B10, livraison 2a) vit dans
   `src/mcp/outils-inbox.ts` : les marques d'une conversation par les MÊMES écritures que ses boutons (`inboxStore`), la
   transcription par `transcrireVocal` (`src/http/inbox.ts`, partagée avec la route, sa cause dans le vocabulaire fermé
   des refus) et la reprise par `reglerReprise` (`src/http/settings.ts`, bornée à `MAX_REPRISE_S`).
   La fiche (B10, livraison 7g-4) : `update_contact` passe par `creerEditionFicheOperateur`
   (`src/crm/editer-fiche-operateur.ts`, l'écriture de la fiche de la console, sur `contactStore` passé entier). 🔴 Jamais
   d'étiquette à ajouter (le cas d'usage publierait « tag ajouté », donc lancerait une automation sur étiquette sans clic)
   ni de consentement : la garde est l'entrée qu'il passe, réduite au nom et aux champs vidés, et le refus des clés
   inconnues par le serveur ; la pose d'étiquettes qu'il fournit (`AUCUNE_POSE`) ne publie rien, et n'est pas une garde
   (le cas d'usage ne l'appelle qu'après avoir écrit les étiquettes, et avale son rejet). Les bornes du nom et des champs
   vidés sont celles du cas d'usage, exportées (`LONGUEUR_MAX_NOM_FICHE`, `CHAMPS_A_RETIRER_MAX`), refusées au-delà par
   l'outil au lieu d'être coupées.
63. 🔴 **Une suppression de contacts en masse depuis l'assistant n'efface que les fiches montrées** (2026-10-26,
   `src/mcp/outils-suppression.ts`, plan `docs/superpowers/plans/2026-10-26-free-au-dela-de-100-contacts.md`). Deux
   outils ouverts à toutes les offres, au nom d'une personne : `prepare_contacts_deletion` (rien n'est écrit) rend le
   compte, dix fiches au plus et un code ; `delete_contacts` reprend la MÊME sélection et ce code. La sélection est la
   cible des campagnes (`lireCibleMcp`, donc `parseBulkTarget`) sans l'analyse ni les conversations, plus `oldest` ;
   🔴 une clé inconnue est REFUSÉE, jamais ignorée (un critère jeté élargirait ce qu'on efface), une sélection sans
   critère ou de plus de `MAX_FICHES_PAR_SUPPRESSION` fiches aussi (jamais tronquée), et une borne hors de son
   intervalle est refusée (`limiteEntiere`), jamais ramenée. 🔴 **Aucun critère d'inactivité** (`inactive_days` est une
   clé inconnue) : le seul dernier message daté est celui des fils (`conversations.last_message_at`), que la
   conservation purge (`purgeConversationsOlderThan`, 30 jours en Free) et que la déconnexion du numéro efface ; une fiche
   sans fil paraîtrait « jamais active », et l'outil effacerait des clients actifs. Elle reviendra avec une date de
   dernier message gardée sur la fiche (`todo.md`). La sélection se résout par `PgContactStore.selectionAEffacer` : le
   sélecteur de l'action en masse (espace, fiches vivantes) et un ordre TOTAL (`created_at`, puis `id`), sans quoi
   l'aperçu et l'effacement désigneraient d'autres fiches à date égale. Les deux outils comptent dans le plafond des
   opérations coûteuses, comme `prepare_campaign` et la purge de la console. Aucun code
   depuis B8 : `prepare_contacts_deletion` prépare un oui (action `suppression`) qui garde les SEULS identifiants des
   fiches montrées, jamais leur nom ni leur numéro ; le clic d'un admin les relit, refuse si l'une a été effacée depuis
   (empreinte), puis efface ces fiches-là et elles seules (une fiche entrée dans la sélection depuis l'aperçu n'est pas
   touchée). `delete_contacts` prend l'identifiant du oui, rend le bilan du clic et reprend un effacement coupé avec les
   fiches qui restent ; la page du oui est ouverte à la Free (`MODULES_OUVERTS_AU_FREE`). L'effacement est
   `effacerContacts` sur les MÊMES objets que la console (limite du jour, purge, retrait chez l'agent de Meta), et chaque
   fiche laisse sa ligne `contact.purged` (`{ lot, via: 'mise_en_ligne' }`), signée de l'admin qui a cliqué. Le plafond
   par appel est de mille fiches : la purge est une transaction et l'audit écrit une ligne par fiche, des durées non
   mesurées derrière le proxy.
48. **Les webhooks sortants gérés par une clé (`/v1/webhooks`, lot 13, domaine 4) n'ont aucune logique propre** :
   `src/http/v1-webhooks.ts` appelle les fonctions de `src/evenements/gestion.ts` (celles de la console et des outils
   MCP du lot 12), traduit les noms en anglais (`WebhookV1`, `DeliveryV1`, partagées avec les outils
   `list_webhook_endpoints` et `get_webhook_deliveries`) et les refus en codes de l'API. Droit `webhooks:write` ;
   chaque écriture est auditée par `journalDeLApi` (`src/api/journal-api.ts`) : derrière une clé, l'acteur reste vide
   (une clé n'est pas un compte, et `audit_log.actor_user_id` est un uuid), la clé est dans le détail avec `via: 'api'`.
   L'essai et le rejeu en masse passent sous le plafond coûteux de la console.
49. **Les champs et l'effacement par l'API (lot 13, domaine 5) passent par la console** : `creerChamp`
   (`src/http/fields.ts`) pour un champ personnalisé, et `effacerContacts` (`src/crm/effacement.ts`) pour une fiche, que
   la purge du mini-CRM appelle aussi : la limite du jour de l'offre (`quotaSuppressions`, le MÊME objet, levée tant que
   l'espace dépasse sa limite de contacts), tout ou rien, puis `PgContactStore.purgeMany`, puis le retrait chez l'agent
   de Meta APRÈS la réponse. La fiche est d'abord résolue
   VIVANTE dans l'espace (`etatPourEnvoi`, `deleted_at is null`) : une fiche d'un autre espace ou déjà effacée rend 404
   sans entamer la limite, et l'effacement passe sous le plafond coûteux de la console. Une fiche en STOP laisse son
   empreinte dans la liste de refus (§ du consentement). Il n'y a pas de route d'import d'un fichier : le lot
   `POST /v1/contacts/batch` reste à `MAX_BATCH` (relevé, il garderait plus longtemps la place lourde unique du
   processus, celle de `/v1/sends`), et la doc donne la recette d'un fichier envoyé en lots.
54. **La Marketing Messages API (ex-MM Lite) tient à UN interrupteur, `META_MM_LITE`** (plan du 2026-10-14), éteint
   par défaut. Allumé, TOUT modèle marketing part par `/marketing_messages` (`MetaClient.sendMarketing`) sur les
   trois chemins : la campagne et le bloc de scénario (la catégorie LUE chez Meta, `categorieDuModele` et
   `templateVarInfo`), l'Inbox (la catégorie déclarée par l'écran, tirée de la liste des modèles de Meta). 🔴 Jamais
   `campaign.category` : c'est un choix de CONSENTEMENT, « Marketing » par défaut dans l'assistant, qu'un modèle
   utility peut porter, et `/marketing_messages` refuse tout modèle non marketing (134100). Le statut du compte n'est
   PAS lu : l'envoi pose `product_policy: CLOUD_API_FALLBACK`, et Meta repasse lui-même par la Cloud API un compte
   qui n'a pas signé les conditions. Ses refus ne sont jamais rejoués (`TERMINAUX_MEME_EN_5XX`, 134102 arrivant en
   HTTP 500). 134100 et 134102 sont des échecs d'envoi ; 134101 (modèle créé, ou réutilisé après 7 jours sans envoi,
   il y a moins de 10 minutes) repart aussitôt par `/messages` dans `sendMarketing`, une seule unité du quota du mois
   (choix de Julien, sans quoi une campagne sur un modèle dormant se mettait en pause). Les accusés de ces envois portent `marketing_lite`, et
   `pricing_analytics` `MARKETING_LITE`, que `parsePricing` compte dans `marketing` (même prix). **En production,
   l'interrupteur est allumé** (`.env.prod`). Un compte s'ACTIVE chez Meta par le bouton « Connecter WhatsApp » (la
   configuration Embedded Signup en service porte les deux produits, Cloud API ET Marketing Messages API, figés à sa
   création) ou par WhatsApp Manager ; Meta n'active qu'avec un moyen de paiement valide. L'état se lit dans
   `marketing_messages_onboarding_status` (`ELIGIBLE`, `PENDING_VALID_PAYMENT_METHOD`, `ONBOARDED`...), relevé avec la
   santé du compte et affiché dans le panneau de l'Accueil.
55. **Un jeton d'espace n'est déclaré mort que sur le code 190 ou un HTTP 401** (`isMetaAuthError`, que
   `pullFromError` importe). Jamais sur le seul type `OAuthException`, que Meta pose sur la plupart de ses refus
   d'envoi (100, 132000, 4, 134101...) : l'intercepteur de la fabrique invalidait alors le jeton d'un espace entier
   sur un simple refus, et coupait tous ses envois jusqu'à une reconnexion (vu le 2026-10-05).
59. 🔴 **Un effet que le fournisseur a accepté ne redevient jamais une erreur à retenter, et une reprise locale ne
   rejoue jamais l'effet distant.** Pour un message (réponses WhatsApp, modèles et RCS de l'Inbox, MCP, routes
   publiques WhatsApp et RCS ; pas les campagnes ni les scénarios) : seule l'écriture locale, idempotente, est
   rejouée une fois (`journaliserEnvoiAccepte`, `src/inbox/journal-sortant.ts`) ; si elle échoue encore, la réponse
   reste un succès qui porte l'identifiant du fournisseur et `journal: 'unrecorded'`
   (`web/lib/partage/journal-sortant.ts`). La console vide le brouillon et dit de ne pas renvoyer, MCP rend le même
   état, les routes HTTP répondent 200. Pour un formulaire (`src/flow/lifecycle.ts`) : la confirmation locale est
   reprise une fois après l'accord de Meta ; une création qui ne s'écrit toujours pas supprime son brouillon chez
   Meta, et si cette compensation échoue, l'erreur rend l'identifiant Meta à réconcilier.
64. **Un graphe ne passe en ligne que par une publication explicite ou par la mise en ligne d'une version programmée,
   et la première efface la seconde** (menu « Scénario », lot 3). La mise en ligne programmée est UNE instruction
   conditionnée à sa date : une publication à la main ou une écriture de l'API entre-temps l'emporte, et deux mises en
   ligne concurrentes n'en font qu'une. Elle ne se fait jamais sous une campagne active. Le nom d'un template écrit
   depuis un bloc naît côté serveur, et le constructeur ne le modifie jamais chez Meta : une modification en crée un
   nouveau, et l'ancien est gardé (décision 27). L'écran Templates et l'outil `update_template` peuvent, eux, le modifier.

### Sur les contrats externes

12. **Toujours `safeParse`, jamais `parse`**, sur tout webhook entrant et toute sortie JSON d'un LLM. Jamais
    de `as` sur un payload externe.
13. **Signature vérifiée AVANT de lire le corps** d'un webhook entrant.
14. **Une entrée utilisateur dans un prompt LLM est un bloc de données DÉLIMITÉ**, jamais concaténée au prompt
    système. `blocResultatOutil` encadre chaque résultat d'outil pour la même raison.
15. **Toujours 200 sur un appel bien formé d'un tiers, même si rien n'a été fait.** Un tiers qui reçoit une
    erreur réessaie en boucle, et beaucoup désactivent le webhook après quelques échecs. Le détail passe dans
    le corps.
16. **Un mapping s'applique en itérant sur NOTRE mapping, jamais sur les clés reçues** : sinon un tiers écrit
    où il veut en nommant ses clés comme nos champs.
17. **Le tenant vient du CODE de l'URL, jamais du corps**, sur toute route publique remise à un tiers.
18. **Ce qui est servi est décidé par la SIGNATURE du fichier**, jamais par le type déclaré au téléversement.
50. **Le contrat OpenAPI se DÉRIVE, il ne s'écrit pas à côté** (lot 16). `GET /openapi.json` est construit depuis le
    registre `src/api/openapi/registre.ts`, dont les schémas d'ENTRÉE sont ceux que les routes appliquent, et depuis
    les schémas des événements. `tests/openapi.test.ts` tient le registre égal à l'index de la doc (lui-même égal
    aux routes montées), y passe chaque exemple de la doc, produit chaque événement par les vrais constructeurs, et
    exige au typage que chaque schéma de réponse soit le type que sa route rend : une route `/v1` ajoutée, un champ
    de réponse ajouté ou un événement ajouté sans son entrée casse la CI. Ce que l'intégrateur REÇOIT n'est jamais
    fermé (`additionalProperties: false` retiré des réponses et des événements) : ajouter un champ n'est pas un
    changement cassant, et un client généré ne doit pas casser ce jour-là. À l'inverse, un champ que la route exige y est
    requis même passé par un `z.preprocess` (que Zod rend facultatif en entrée), et le test le vérifie sur le JSON émis.
    🔴 **Le SDK (`sdk/`) n'est jamais en retard sur ce contrat** : `sdk/openapi.json` et ses types (`sdk/src/schema.ts`,
    générés par `openapi-typescript`, dépendance de développement à version exacte) se refont par `npm run sdk:contrat`,
    et `tests/sdk-contrat.test.ts` les régénère depuis le code et exige l'égalité au caractère près. Toute modification
    du contrat se livre donc avec `npm run sdk:contrat`, sinon la CI est rouge. Le SDK n'a aucune dépendance
    d'exécution, ne relance rien, et vérifie les signatures par Web Crypto (`tests/sdk-webhook.test.ts` le tient
    contre `enTetesSignes`, le vrai code d'envoi). Il se publie À LA MAIN, après le `up` de l'API qui porte son contrat
    (`gh workflow run sdk.yml --ref main`, `DEPLOY.md`), jamais sur un push : publié avant, il typerait des routes
    encore en 404. L'action tient en deux jobs : la construction exécute le code npm SANS aucun secret, la
    publication ne fait tourner aucun code npm et seule voit `SDK_DEPLOY_KEY` (sans lui, elle ne fait rien). Une
    version publiée ne bouge plus : un contenu changé sous la même version fait échouer le run sans rien pousser.
51. **Un numéro DÉCONNECTÉ quitte l'espace, et l'ORDRE du geste porte deux invariants** (« Déconnecter le numéro »,
    2026-10-10, `src/account/deconnexion-numero.ts` pour le déroulé, `deconnexion-numero.pg.ts` pour la base). À la
    différence de « Délier » (invariant 38), le numéro, ses comptes WhatsApp et leur jeton sont SUPPRIMÉS : aucune clé
    étrangère ne vise `phone_numbers`, la cascade de `waba` emporte `waba_credentials`, et l'espace redevient sans
    numéro, donc `linkTenant` accepte ensuite un autre numéro. 🔴 Un compte WhatsApp qui porte encore le numéro d'un
    AUTRE espace n'est jamais supprimé (la cascade de `phone_numbers.waba_id` l'emporterait). Les conversations de
    l'espace partent avec (fils entiers, RCS compris, par lots de `CONVERSATIONS_PAR_LOT` puis le reste dans la
    transaction), les campagnes de canal PRINCIPAL WhatsApp pas finies passent `failed` (une campagne RCS à repli
    WhatsApp reste vivante : `failed` pourrait être remis `running` par une relance, et son étage WhatsApp devient
    simplement inservable), les webhooks bruts des numéros, les consentements `mba:<numéro>` et la liste de l'agent de
    Meta sont effacés, `mba_enabled` retombe à faux, le répondeur `mba` à `equipe` et `campaigns_paused` (la pause
    HubSpot, portée par la ligne du numéro) à faux. `credits_offerts` n'est PAS touché : le crédit de bienvenue reste
    « une fois par numéro ». Le numéro fourni ne sort que si ses chiffres sont ÉGAUX à ceux du numéro connecté
    (inconnus : il reste, on ne résilie pas chez DIDWW sur un doute). 🔴 **Les gestes chez Meta passent AVANT la transaction** : ils lisent le
    jeton dans `waba_credentials`, qu'elle emporte. 🔴 **Le numéro fourni est jugé « vu de Meta » AVANT que sa ligne
    parte** (`vuDeMeta` lit `phone_numbers`) : jugé après, un numéro tenu par Meta retournerait à la réserve et serait
    attribué à un autre client. Il ne sort que s'il EST le numéro connecté (ses chiffres), comme pour « Abandonner »,
    puis sa fin d'abonnement se programme en fin de période (`programmerLaFinDuNumero`, partagé avec « Abandonner »).
    Les gestes chez Meta et la règle « objet partagé » sont ceux de la suppression d'un espace (`objetsMetaDeLEspace`,
    `jetonMetaDeLEspace` dans le câblage) : rien chez Meta sur un compte qu'un autre espace nomme, ni avec le jeton
    global ou illisible. Un échec de la purge arrête tout avant le moindre détachement ; un échec chez Meta est noté,
    n'arrête rien, se dit dans le compte rendu de l'écran et part en alerte Telegram (le numéro a quitté la console,
    plus aucun écran ne le rattraperait) ; la route répond 409 avec ses étapes, jamais 5xx, et un verrou court par
    espace empêche deux gestes simultanés. ⚠️ Fenêtre acceptée : le numéro et le compte de l'espace sont en cache
    60 s par processus (`NUMERO_ESPACE_TTL_MS`) et le jeton 5 min ; un envoi du worker peut encore partir de l'ancien
    numéro dans la minute qui suit.
52. **La mise en service se LIT en un appel, et ne bloque rien** (lot 10). `get_setup_state` (`src/mcp/mise-en-service.ts`)
    assemble ce que les outils voisins lisent déjà (offre, crédit, numéro, agents et leurs manques, répondeur et la cible
    du mode qui répond, bulles), plus la checklist « Bien démarrer » de l'Accueil, par le dépôt de sa route
    (`PgDemarrageStore`, B10, livraison 7g-1), lue À CÔTÉ d'`etatMiseEnService`, qui ne la reçoit pas : sa panne rend
    `null`, sans `lecture_manquee`, et aucune étape n'en dépend ; et il rend l'étape suivante avec ses outils (`OUTILS_DE_L_ETAPE`, un nom inconnu ne compile pas).
    Trois règles le rendent sûr : 🔴 **un répondeur CHOISI n'est jamais défait** (agent de Meta, scénario,
    application, lus sur le mode ÉCRIT, même gelé par l'offre, qui le dit par `repondeur_gele_par_l_offre`) : il saute
    les étapes de l'agent IA et du répondeur ; 🔴 **une source en panne rend `null` et `lecture_manquee:<source>`**
    (et une trace au journal), l'étape qu'elle aurait dite est sautée, l'outil n'échoue jamais en entier ; et rien n'est
    refusé ailleurs (la « troisième couche » du plan, un outil refusé avant son étape, est hors
    du lot). La consigne d'initialisation du serveur le nomme pour toute mise en service.
53. **Le plugin Claude Code vit dans `plugin/`, se publie à la main, et sa FAQ a une seule source** (lot 10).
    `plugin/` est copié tel quel dans `messagingme/messagingme-plugin` par `.github/workflows/plugin.yml`, sur le
    modèle du SDK (deux jobs, seul le second voit `PLUGIN_DEPLOY_KEY` et publie `plugin/` extrait du commit lui-même,
    jamais le dossier où `npm ci` a tourné ; une version publiée ne bouge plus), APRÈS le `up`
    de l'API qui porte les outils que ses skills nomment. `tests/plugin.test.ts` tient les manifestes (même nom partout,
    serveur = l'API publique sans clé), chaque outil cité par une skill, et `allowed-tools` (lectures et attente du
    numéro seulement, sous leur nom complet `mcp__plugin_messagingme_messagingme__<outil>`). La FAQ s'écrit dans
    `scripts/plugin/faq.ts`, chaque réponse avec sa source et les chiffres de nos offres tirés du code, aucun prix de
    Meta ; `npm run plugin:generer` l'écrit dans la skill `faq` (et dans la vitrine quand ses pages portent les marques),
    et `tests/plugin-faq.test.ts` exige l'égalité. Un saut de ligne (`\n`) dans une réponse devient un `<br>` sur la
    vitrine et un paragraphe dans la skill : une liste 1), 2), 3) va à la ligne à chaque point. L'accueil du plugin aussi (`blocAccueil`, `scripts/plugin/generer.ts`,
    entre les marques `accueil` des skills `demarrer` et `mise-en-service` et du README) : les deux offres chiffrées depuis
    `DROITS`, la connexion MCP comme étape 1 avec la commande de Codex ; Claude le recopie au lieu d'écrire son intro, et
    `tests/plugin-readme.test.ts` refuse un autre nombre de contacts que celui de la grille. « Ce que vous pouvez construire » s'écrit de même dans
    `scripts/plugin/construire.ts`, publié dans les deux pages développeurs et le README du plugin : chaque ligne que
    Claude fait seul cite ses outils, et l'étiquette d'offre s'en dérive (`offreDeLaCarte`, qui lit la `fonction` de
    l'outil ; elle ne voit pas ce qu'un outil ouvert en Free y rend en moins, `get_message_stats` sans coût ni détail,
    donc sa ligne ne le promet pas) ; `tests/plugin-readme.test.ts` exige chaque famille d'outils citée par une ligne.
    ⚠️ Un push des seuls `.md` de `plugin/` ne lance pas la CI
    (`paths-ignore`) : `plugin.yml` rejoue ces tests avant toute publication. 🔴 **Ce que la console et la vitrine font
    taper vient d'une seule constante** (`COMMANDES_PLUGIN`, `COMMANDE_DEMARRAGE`, `SERVEUR_PLUGIN_MCP`,
    `web/lib/demarrer.ts`), que `tests/plugin.test.ts` dérive des manifestes et du README du plugin : la page `/demarrer`,
    les pages développeurs, le bloc de l'accueil et l'écran Serveur MCP les affichent, une commande par bloc (collées
    ensemble, Claude Code n'en lancerait qu'une). ⚠️ **Claude Code met de côté le serveur d'un plugin qui duplique un
    serveur configuré à la main à la même adresse** (mesuré le 2026-10-13 dans son journal : « Suppressing plugin MCP
    server … duplicates manually-configured ») : les outils gardent alors le nom du serveur de la personne, et les
    `allowed-tools` du plugin ne s'appliquent plus. Rien n'est en double.
56. **La durée de validité d'un modèle (`message_send_ttl_seconds`) a ses bornes dans `web/lib/partage/duree-validite.ts`**
    (plan du 2026-10-14) : la console y prend ses durées proposées, la route de la console (`parseTemplateFields`) et le
    format de Meta de l'API et de Claude (`schemaModeleMeta`, depuis la livraison 9a de B10 : `POST /v1/templates`,
    `create_template`, `update_template`) y prennent les bornes de Meta par catégorie (marketing de 12 h à 30 jours,
    utility de 30 s à 12 h ou `-1` pour 30 jours) et refusent ce que Meta refuserait, avec la même phrase
    (`refusDeDuree`, `src/templates/corps.ts` ; dans le format de Meta, les 30 jours d'un utility y sont écrits `-1`).
    Le format de Meta borne aussi l'entier de `-1` à 30 jours (`BORNES_DUREE`, les défauts des deux catégories), ce que
    son contrat et son schéma annoncé disent ; `null` ou absente, aucune durée ne part, à la création comme à la
    correction. Meta garde la durée d'un modèle corrigé sans elle : mesuré le 2026-12-03 sur un modèle UTILITY (l'essai
    réel 327, sur la SANDBOX : réglé à une heure, corrigé par `update_template` sans durée, relu « 1 heure » pendant la
    validation comme après), ce que la description d'`update_template` dit, datée et bornée à ce qui a été mesuré
    (livraison 9g de B10 et sa relecture). Un changement de catégorie n'en envoie aucune de lui-même, et lui n'est pas
    mesuré : la description dit de donner celle de la nouvelle catégorie, dont le défaut efface l'ancienne. 🔴
    **Le défaut n'envoie rien** : sans durée choisie, le corps envoyé à Meta est celui d'avant le
    lot ; à l'édition seulement, revenir au défaut depuis une autre durée envoie le défaut, pour l'effacer chez Meta.
    ⚠️ `MetaTemplateClient.list` DEMANDE le champ : un champ que Meta ne connaîtrait pas ferait échouer toute la liste
    (erreur 100), donc l'écran des modèles, les campagnes et les scénarios qui la lisent pour envoyer. Sur une erreur 100,
    la liste est donc relue sans lui (on perd l'affichage de la durée, jamais les envois). L'éditeur n'affiche le champ
    que pour marketing et utilitaire : la liste contient aussi des modèles d'authentification. Meta n'applique la durée
    d'un modèle marketing qu'aux envois par la Marketing Messages API (invariant 54), et l'efface quand il reclasse un
    modèle. Claude la relit par `get_template_status` (livraison 9g de B10) : `message_send_ttl_seconds` et
    `message_send_ttl_default` à chaque langue, tirés de la liste de `list_templates` (`DepsModelesMcp.lister`, la liste
    en cache d'une minute, lue après le statut, une seule fois, en même temps que les sources des variables, et attendue
    au plus `ATTENTE_DUREE_MS`, trois secondes : au-delà, la lecture en vol remplit le cache pour l'appel suivant) et
    dits par `dureeAffichee`, la fonction de l'éditeur. 🔴 **Une liste en retard sur le statut que Meta vient de rendre
    ne dit pas la durée, et s'oublie** (`listeEnRetard`, relecture de la 9g) : une langue qu'elle ne montre pas, ou
    qu'elle dit sous un autre statut ou une autre catégorie, rend `null` pour les deux, et `oublierLaListe` la fait
    relire au prochain lecteur. Sans cela, la durée d'avant se combinait à la catégorie d'après (un défaut jamais lu),
    et les outils de scénario, qui lisent le MÊME cache, refusaient jusqu'à une minute un modèle que
    `get_template_status` disait approuvé (`template_not_approved`). Une liste illisible ou trop lente rend aussi
    `null`, et le journal le dit (`mcp_modeles_duree_illisible`). `statutsDuModele`, partagée avec `GET
    /v1/templates/{name}`, ne la porte pas. ⚠️ Une liste relue sans le champ (l'erreur 100 ci-dessus) et celle d'un
    compte 360dialog (`Template360dialogClient.list` la jette même quand 360dialog la renvoie) n'en portent aucune :
    l'outil y dit le défaut de la catégorie (au backlog).

### Sur le code

19. **Avant d'écrire un helper, chercher s'il existe déjà** (§ 13). Un audit a supprimé une centaine de copies
    de fonctions que le dépôt possédait déjà.
20. **Un `Pick<T, ...>` recopié pour être RETRANSMIS est une liste à tenir alignée à la main, et elle
    dérive.** 🔴 Et le contrôle des propriétés en trop **NE TRAVERSE PAS un spread** : littéral direct ->
    TS2353, spread -> rien, `satisfies` EXTÉRIEUR -> rien, `satisfies` sur l'objet INTÉRIEUR du spread ->
    TS2561. Un câblage qui construit ses dépendances par spread n'a AUCUNE garde tant qu'on ne la pose pas
    SUR le spread.
21. **Un module `.ts` qui produit du texte destiné à l'écran prend un `locale` REQUIS**, ou porte ses libellés
    en paires `[fr, en]`. ⚠️ TypeScript ne protège PAS le rendu : `{f.label}` où `label` est une paire compile
    sans broncher et React affiche « NomName ».
22. **Les tags BCP47 sont confinés à `web/lib/day.ts` et `web/lib/format.ts`.** ⚠️ `Intl.NumberFormat` en
    français insère une espace INSÉCABLE ÉTROITE (U+202F) devant l'unité : un test qui compare sans le savoir
    échoue en affichant un attendu et un reçu visuellement identiques.
23. **Jamais de backtick dans un commentaire SQL** : nos requêtes vivent dans des gabarits JS délimités par
    des backticks, un seul dans un commentaire `--` ferme la chaîne et tsc rend une cascade d'erreurs qui ne
    pointent pas sur la vraie ligne.
24. **Un `count` d'agrégat SANS `group by` rend TOUJOURS une ligne**, même quand aucune ligne n'entre. Une
    requête censée distinguer « rien à mesurer » de « zéro » rend donc zéro dans les deux cas.
25. **Changer la NATURE d'une entrée de nav casse ses appelants**, comme un changement de signature : `href`
    et `children` s'excluent dans `NavEntree`, donc passer de l'un à l'autre change le rôle ARIA rendu, et
    tout ce qui visait l'entrée par son rôle vise désormais le mauvais.
26. 🔴 **Une règle qui doit tenir PARTOUT ne voyage jamais dans une dépendance optionnelle.** Un consommateur
    qui la reçoit absente la dégrade en silence : le programme est valide, rien ne le signale, et la règle ne
    s'applique pas sur ce chemin. C'est vrai de la garde d'authentification comme du consentement, et les
    deux ont été fermées pour cette raison. Le corollaire est dans les tests : une fixture qui OMET la
    dépendance cache son hypothèse, une fixture qui déclare `gardeOuverte` ou `jamaisDesabonne` la dit.
27. 🔴 **Un type qui EXIGE une dépendance ne dit pas qu'elle est POSÉE.** Un module peut la recevoir et ne
    pas s'en servir : des options de route écrites `{ ...garde }` au lieu de `{ ...opts }` répandent la garde
    au lieu de l'objet qui la porte, et la route part sans `preHandler`. Le compilateur ne voit rien, et le
    symptôme est un 403 sur un geste légitime (ou une porte ouverte, dans l'autre sens). C'est ce que vérifie
    `tests/scope-tenant.test.ts` en inspectant ce que Fastify a réellement enregistré.
60. 🔴 **Une route HTTP traduit une requête et une issue ; elle ne possède pas un protocole métier.** L'ordre des
    effets (vérifier, persister, appeler le fournisseur, compenser, compter) vit dans un module de domaine qui rend
    une issue TYPÉE, testable sans Fastify, et que tous ses appelants partagent (route, MCP, worker) : les
    propriétaires sont listés au § 13 (modèles, envoi public, connexion d'un numéro, passage de main, formulaires,
    entretien de configuration, import MCP, envoi SMTP).
61. **Une réexportation sans rôle se remplace par un import depuis le propriétaire**, et un intermédiaire qui ne
    calcule qu'une ligne se supprime. Un module d'adaptation qui reste importe le
    contrat sans en garder de copie (`src/webhook-entrant/chemin.ts`, `web/lib/chemin-json.ts`,
    `web/lib/contact-filters.ts`).
62. 🔴 **Deux machines de Messaging Me ne se répondent pas en boucle** (`src/agent/nos-machines.pg.ts`, décision de
    Julien du 2026-10-30). Un message qui vient d'un numéro EN SERVICE dans un autre espace (numéro API non délié,
    compte de l'application relié ou en sommeil), quand le dernier sortant de cet espace vers nous, de moins de 120 s,
    n'est pas une réponse d'équipe (`vautReponseDeLEquipe`), ne reçoit pas de réponse de l'agent IA : `runTurn` lit
    `ecritParNosMachines` (requise) au rang des plafonds, se tait sans modèle ni débit, session ouverte. Un message
    tapé à la main depuis ce numéro (écho `humain`) a toujours sa réponse. Non couverts : un robot d'un autre éditeur,
    une boucle entre deux scénarios, et la course où le tour lit l'envoi d'en face avant qu'il soit journalisé.

### Sur la méthode

26. **Avant de commiter, énumérer les DÉPENDANTS de ce qu'on a changé** : qui LIT ce symbole, qui suppose son
    ancienne valeur, quelle constante d'un AUTRE fichier doit lui rester ordonnée, quel index le sert, quel
    commentaire l'affirme, quel TEXTE d'écran est devenu faux. Le hook `rayon-de-souffle.js` en calcule la
    moitié mécanique au `git commit`.
27. **Un câblage n'a par construction aucun dépendant** : la seule question à lui poser est l'INVERSE,
    « qu'est-ce que ce câblage suppose du module que je viens de changer ? ».
28. **Élargir le domaine d'une réparation sans élargir ce qu'elle TRANSPORTE** est le motif de régression
    numéro un : une valeur en dur juste sur l'ancien domaine devient fausse sans que rien ne le signale.
29. **Une transition terminale faite de deux écritures doit laisser, ENTRE LES DEUX, l'état que son réparateur
    sait reconnaître.** La réparation passe par la MARQUE, pas par l'ordre : inverser l'ordre paraît plus sûr
    et peut être FAUX.
30. **Un texte d'écran est un LECTEUR du comportement qu'on change.** Un avertissement qui décrit une
    conséquence devient faux dès qu'on élargit le domaine, et il envoie alors l'opérateur chercher un réglage
    qui n'existe pas.
31. **Un menu ne propose jamais un choix SANS EFFET VISIBLE, ni le même choix à deux endroits.** Les deux
    défauts sont invisibles de la couche serveur : l'appel part, la route rend 200, et l'écran ne change pas.
    L'opérateur en conclut que la console est cassée. Le cas de référence est le rangement de l'Inbox
    (`web/lib/inbox-rangement.ts`) : ranger dans le dossier où l'on est déjà, marquer « signalé » une
    conversation archivée alors que le dossier « Signalé » exclut les archivées, ou proposer « ne plus
    signaler » sur un constat de l'analyse, qui n'est pas effaçable à la main. ⚠️ Cette règle se teste sur le
    CHOIX DES OPTIONS, pas sur l'appel : un test qui vérifie qu'une requête est partie passe dans les deux
    sens.

---

## 13. Modules partagés

Points de passage OBLIGÉS. Chacun existe parce que la même chose était écrite plusieurs fois et avait commencé
à diverger. **Avant d'écrire un helper, chercher ici.**

### Le code partagé entre le serveur et la console : `web/lib/partage/`

Une règle que le serveur APPLIQUE et que la console AFFICHE s'écrit une fois, ici, au lieu d'être recopiée puis
tenue alignée par un test de parité. Rangé côté console parce que c'est le seul endroit que Vercel et l'image de
`mba-web` voient ; le serveur l'importe en relatif (`../../web/lib/partage/...`) et l'image de l'API le copie (ligne
`COPY` du `Dockerfile`). 🔴 Deux règles, tenues par `tests/partage.test.ts` : le dossier n'importe que lui-même (ni
alias `@/`, ni paquet, ni `../`), et l'image de l'API le copie dès que `src/` l'importe, faute de quoi l'API ne
démarre plus. ⚠️ Depuis `web/lib`, la console l'importe en RELATIF : des tests du serveur lisent `web/lib`, et le
serveur ne connaît pas l'alias. Ce qu'il porte : les champs d'adresse (`champs-url`), l'URL de bouton envoyable
(`button-url`), l'identifiant de bouton de carrousel, la joignabilité WhatsApp, les types et la forme des événements
d'une conversation, les modes du répondeur et son mode effectif, les niveaux et codes du risque, les bornes et le
parseur de durée de la vidéo publicitaire, le parcours d'ouverture d'un scénario
(`ouverture-scenario`, commun au moteur et à la console ; leurs lectures d'un bloc configuré et des sorties de
condition gardent un test de parité), le contrat des messages interactifs de l'agent de Meta
(`messages-interactifs`), le contrat de l'onglet Outils de l'agent de Meta et le niveau de risque d'un outil
(`outils-mba`, `risque-outil`), les faits mécaniques du catalogue MCP (`catalogue-mcp` : droit et personne requise de
chaque outil), le vocabulaire du journal d'audit avec ses libellés (`actions-journal`), et depuis le 2026-10-13 : le
message RCS et sa borne de texte (`rcs`), les langues d'un modèle (`langues-modeles`), les types de champ, les champs
de base et socle (`champs`), les textes que la console reconnaît dans une réponse (`textes-serveur` : corps opaque d'un
5xx, refus d'un code de second facteur), les droits d'une clé d'API (`droits-api`), les types de bloc et le plafond de
destinataires e-mail (`blocs`), les sorties du bloc agent et la règle du code d'une règle d'arrêt (`sorties-agent`), les
fichiers, consignes et prix de l'agent de Meta (`agent-meta`), les plafonds de pièce jointe de l'assistant
(`piece-jointe`), les déclencheurs d'automation et leurs opérateurs (`automations`), les étapes du guide Salesforce
(`salesforce`), les bornes d'une publicité (`publicite`), les codes d'une analyse (`analyse`), le motif d'une pastille
`{{nom}}` (`pastille`), le nom de paramètre d'une Fonction JS (`fonction-js`), les étapes du numéro fourni que
la page affiche et que Claude redit (`etapes-numero-fourni`), ce qu'il faut chez Meta, les prérequis et le chemin
de la carte (`etapes-meta`), le contrat des filtres du mini-CRM (`contact-filters` : critères, opérateurs, noms des
paramètres d'adresse, cible d'une action en masse, que la console écrit et le serveur relit ;
`tests/contact-filters-roundtrip.test.ts` le transporte en `Required<ContactFilters>`, donc un critère ajouté oblige
à compléter la preuve), la grammaire des chemins JSON (`chemin-json`), les clés de champs de l'import CSV
(`cle-champ`), la réponse d'un envoi accepté (`journal-sortant`), et depuis le 2026-10-26 la longueur minimale d'un
mot de passe (`mot-de-passe`), les bornes d'un widget (`widgets`), l'échelle des notes d'une analyse (dans `analyse`) et
la clé du champ de consentement par défaut (dans `champs`). 🔴 Pour ces valeurs (types, bornes,
droits, libellés), le fichier est la SOURCE : ce manuel dit où elles vivent, il ne les recopie pas. Une copie qui reste
ailleurs (une liste de libellés d'écran, une règle liée à la base ou à `zod`, une logique qui entraînerait le serveur
avec elle) garde son test de parité.

### Backend

| Module | Ce qu'il porte |
|---|---|
| `src/http/scope.ts` | `scopeTenant` (la RÈGLE d'accès tenant), `etapeEspace` et `monterAvecEtapeEspace` (où elle s'applique : au montage des modules `tenant`, jamais dans un handler), `espaceVerifie` (ce qu'un handler de route `:tenantId` lit : l'espace vérifié, et il lève sans l'étape), `nonEmpty`, `estUuid` |
| `src/api/modele-envoi.ts` | ce qu'un envoi de l'API sait d'un template : `modeleLuDe` (la construction de la lecture partagée `templateVarInfo` ET du catalogue `/v1/templates`), `raisonNonEnvoyable` (ce qu'aucun envoi ne peut faire partir) et `verdictModele`. Le catalogue n'annonce que ce que l'envoi accepte |
| `src/server.ts` -> `modulesDeRoutes` | 🔴 le point de passage OBLIGÉ pour monter un module de routes. Chaque entrée déclare sa `ClasseDAcces` (six valeurs, pas deux), et la couverture du garde-fou d'authentification s'en DÉRIVE au lieu d'être recopiée, comme l'étape d'espace (posée par `entree` sur les seuls modules `tenant`). Monter une route ailleurs la sort du garde-fou et de l'étape : si elle lit l'espace par `espaceVerifie`, elle rend un 500 au lieu de servir, sinon aucune erreur ne le dit |
| `src/mba/orchestration-publication.ts` -> `PublicationMba` | 🔴 le point de passage OBLIGÉ pour apercevoir et exécuter une publication chez Meta : résolution du numéro, instantané et recalcul du plan sous verrou, contexte typé commun aux gestes, prolongation et libération du verrou, classement des échecs. `src/http/mba-publication.ts` ne fait que traduire son `Issue` en HTTP |
| `src/templates/gestion.ts` | 🔴 le cycle de vie d'un modèle WhatsApp, commun à la console, l'API et MCP : vérifications préalables, création, liste et reconstruction des liens suivis, modification, suppression, statuts, gardes des campagnes actives, compensations des liens. `src/http/templates.ts` n'est qu'un adaptateur |
| `src/api/envoi-public.ts` -> `lancerEnvoiPublic` | 🔴 le cycle d'un envoi public, commun à `/v1`, MCP, Shopify et l'action de workflow HubSpot : schéma du corps, cible, destinataires et données, consentement et quotas, plafond de destinataires, idempotence et reprise d'un rapport existant, création du lot, enfilement à reprise bornée, rapport et erreurs publiques |
| `src/account/connexion-numero.ts` -> `connecterNumero`, `demanderCodeNumero`, `activerNumero` | 🔴 le protocole de connexion d'un numéro : échange du code Meta, découverte du WABA et du numéro, preuve d'appartenance, rattachement à l'espace, abonnement aux webhooks, enregistrement, identifiants et PIN, crédit offert, demande de code (délai partagé entre copies, `cleDemandeCode`), vérification et activation. `src/http/embedded-signup.ts` traduit les issues |
| `src/numero/reserve.ts` -> `servirLAttente`, `droitAuNumero`, `numerosDisponibles` | la réserve de numéros fournis : un numéro qui y revient (rendu, remplacé sans code lu, repris inutilisé, libéré, sorti d'un espace supprimé ou déconnecté, déclaré dans `/ops`) va à l'abonné qui attend le sien depuis le plus longtemps, jamais à celui qui vient de le rendre. `servirLAttente` ne lève jamais : le geste d'avant a réussi. Pas de numéro avant le paiement, et un Pro ne prend pas celui d'un abonné qui attend |
| `src/mba/client.ts` -> `ecrireRolloutPuisDrapeau` | « Meta d'abord, nous ensuite » pour l'allumage de l'agent de Meta (route `PUT .../rollout`, assistant) : un refus de Meta ne laisse pas notre drapeau dire le contraire. `appliquerActivation` reçoit les deux écritures en dépendances séparées |
| `src/mba/connaissance.ts` -> `appliquerMutationConnaissance` | les écritures de connaissance de l'agent de Meta, communes à la console et à l'assistant : véritable `agent_id` des consignes, lecture-fusion-écriture de la fiche d'activité, URL, identifiants opaques et politique d'historique après succès Meta |
| `src/mba/handoff.ts` -> `reglerModeHandoff`, `reconcilierHandoffSurHoraires` | le passage de main à l'agent de Meta : le choix en base, son application chez Meta et sa réconciliation (`mba_handoff_mode`, § 5) |
| `src/flow/preparation.ts`, `src/flow/lifecycle.ts` | un formulaire WhatsApp : la préparation SANS écriture (écrans, mappings, champs CRM à assurer, rien de partiel sur un refus), puis l'ordre des effets chez Meta et en base (invariant 59) |
| `src/agent/setup/tour-entretien.ts` -> `creerTourEntretien` | un tour de l'entretien de configuration d'un agent : chargement, budget, contexte, appel du modèle, validation de la proposition, progression des questions, fusion des réponses, synthèse finale, comptabilisation, persistance, import différé du site retenu. `src/http/agent-setup.ts` traduit l'issue |
| `src/agent/mcp/rafraichissement.ts` -> `creerRafraichissementMcp` | l'aperçu et l'import d'un serveur MCP externe, par la même préparation : source, type, connexion, catalogue, plan de changement, adresses publiques, écriture transactionnelle |
| `src/email/resolver.ts` -> `EmailAccountResolver.prepareSend` | l'envoi SMTP d'une boîte : une fonction d'envoi prête, sans exposer à l'appelant le mot de passe déchiffré ni le transport ; partagé par la route de la console et les scénarios, son cache invalidé à chaque écriture de compte |
| `src/crm/contact-store.pg.ts` -> `MATCH_BY_WAID_SQL` | résoudre un contact par `wa_id` (E.164 exact, chiffres nus, BSUID) |
| `src/crm/contact-store.pg.ts` -> `ficheActive` | 🔴 ce que compte la limite de contacts (toutes les fiches actives, dans toutes les offres, 2026-11-25) et son prédicat SQL : les gardes du magasin et `PgOffresStore.usage` le lisent, jamais une copie |
| `src/workflow/engine.ts` -> `cibleDuSaut`, `blocDuCode` ; `src/workflow/aller-a.ts` | 🔴 où mène un « Aller à » : dans le graphe joué d'abord, ailleurs par `resoudreBloc`. `aller-a.ts` porte ce qui lit plusieurs scénarios : `MAX_SAUTS_SANS_PAUSE` et `refusDePublication`. Voir § 4.3 |
| `src/workflow/conditions.ts` -> `sortiesDeCondition`, `famillesDeCondition` | 🔴 les sorties d'un bloc Condition (une par famille, puis « Sinon ») et la lecture de ses familles, compatibilité des blocs d'avant comprise. Aucun lecteur du graphe n'écrit `true` / `false` : voir § 4.3 |
| `src/crm/identity.ts` -> `waIdOfTarget` | la règle wa_id pour une cible d'envoi |
| `src/api/fiche.ts` -> `resoudreFiche` | 🔴 trouver la fiche d'une personne à partir des clés reçues par l'API publique. Une seconde résolution divergerait sur la règle multi-clés, et une personne aurait deux fiches |
| `src/api/consentement.ts` -> `appliquerConsentement` | le consentement écrit par une machine, et sa ligne d'audit |
| `src/api/erreurs.ts` | `STATUT_PAR_CODE` et `refuser` : la forme `{ error, code }` des erreurs de `/v1/contacts`, `/v1/sends`, `/v1/messages/whatsapp`, `/v1/messages/rcs`, des catalogues et de la garde de clé ; tout nouveau refus de l'API publique passe par là. 🔴 Toute réponse d'erreur JSON sous `/v1` porte un `code` de cette table : ce qu'aucune route ne nomme, le gestionnaire commun de `src/server.ts` le nomme (une erreur de Meta classée par `src/api/refus-meta.ts`, le même classement que les routes : `meta_auth_failed`, `rate_limited` si elle est passagère, sinon `meta_rejected` avec `metaCode` ; `internal_error` pour une panne ; `invalid_body` pour un refus de forme de Fastify ; `route_not_found` par la portée `/v1`) ; hors `/v1`, la console garde `{ error }` seul (`tests/v1-erreurs-code.test.ts`, dans les deux sens). ⚠️ Deux refus du routeur de Fastify passent avant tout gestionnaire et gardent leur code `FST_ERR_…` (adresse mal encodée, paramètre de plus de 500 caractères) : `todo.md` |
| `src/crm/date-iso.ts` | normaliser une date venue d'un tiers, et REFUSER l'ambigu en le disant |
| `src/crm/contact-filters.ts` | les règles de filtrage des contacts (bornes, opérateurs, plafonds), et le refus d'un niveau de risque inconnu (`FiltreContactInvalide`, 400) |
| `src/crm/csv.ts` -> `separateurCsv`, `parseCsv` | 🔴 le séparateur d'un CSV reçu d'un client, ESSAYÉ dans l'ordre (point-virgule, tabulation, virgule, barre) : le premier qui rend, sur les 50 premières rangées, un tableau régulier d'au moins deux colonnes l'emporte. Laissée seule, la devinette de papaparse prend la virgule dès que les cellules d'un fichier en point-virgule en portent assez (une réponse de FAQ, une adresse). L'import de contacts et son aperçu, l'import de FAQ de l'agent de Meta et la connaissance d'un agent y passent ; sans tableau régulier, `parseCsv` retombe sur la devinette et la connaissance lit du texte libre. Une seconde règle lirait le même fichier autrement selon l'écran. 🔴 `parseCsv` refuse AVANT la lecture, par `CsvTropGros` (un 400 lisible sur chacune de ses routes), deux formes qui tiendraient la boucle d'événements plusieurs secondes : plus de 1 048 576 lignes, lignes vides comprises (le maximum d'Excel ; fins de ligne `\n` et `\r` comptées à part, le plus grand l'emporte, puisque papaparse prend l'une, l'autre ou les deux), ou un en-tête de plus de 16 384 colonnes, le maximum d'Excel aussi. L'en-tête compté est la plus large des rangées jusqu'à la première non vide, parce que papaparse prend pour en-tête une première rangée de séparateurs seuls (il renomme ses doublons avant de sauter les vides). ⚠️ Ces bornes ne bornent PAS le temps de lecture : d'autres formes, sous elles, coûtent des secondes à des minutes (`todo.md`), d'où la lecture hors de la boucle (`src/lib/hors-boucle.ts`) : les routes appellent `parseCsvHorsBoucle`, jamais `parseCsv`. 🔴 Une cellule absente reste absente, ses lecteurs la lisent comme vide : compléter chaque rangée jusqu'à la largeur de l'en-tête coûtait en-têtes x rangées |
| `web/lib/partage/cle-champ.ts` -> `slugify`, `cleChampCsv`, `CsvColumnMapping` | Le contrat unique des clés de champs de l'import CSV pour l'aperçu, la console et le serveur. Une clé explicite désigne exactement un champ ; absente ou vide, elle est dérivée de l'en-tête (minuscules, accents retirés, séparateurs `_`, repli `field`). `src/crm/import.ts` la résout une seule fois par colonne avant les collisions, les définitions et les valeurs. Les clés des champs fixes de la fiche restent écartées avec un avertissement dans le rapport. |
| `src/engagement/risque.ts` | 🔴 la grille du risque de désengagement, en règles PURES (`calculerRisque`), ses niveaux et ses codes de raisons (`NIVEAUX_RISQUE`, `RAISONS_RISQUE`), les seuils par défaut et `passeEnEleve`. Niveaux et codes vivent dans `web/lib/partage/risque.ts`, partagés avec la console. La base (CHECK de 0178), l'API et les signaux lui sont tenus |
| `src/inbox/evenements.ts` | 🔴 le journal des événements d'une conversation : ses types et la forme du détail (dans `web/lib/partage/evenements-conversation.ts`, partagés avec la console ; miroir du CHECK en vigueur, tenu par les tests de migration), `AuteurDuChangement` (le paramètre requis de toute écriture de l'Inbox), `colonnesAuteur` (un identifiant qui n'est pas un uuid devient nul avant la base, et porte une cause), `automatique` (la forme d'une cause), `auteurDeLEnvoi` (qui prend le fil en écrivant) et `acteurSql` (l'acteur résolu DANS l'espace) |
| `src/inbox/envoi-operateur.ts` -> `envoyerModeleDansLeFil`, `envoyerRcsDansLeFil`, `prendreLeFilPuisInscrire` | ce qu'un opérateur envoie dans un fil hors de la réponse texte (un modèle, un RCS) : le désabonnement et la catégorie lue chez Meta pour un modèle, le carousel, l'envoi, puis la queue commune « prendre le fil, inscrire l'envoi accepté » (invariant 59), que `POST /v1/messages/rcs` partage. Les routes lisent le corps, vérifient le fil et son affectation, et traduisent l'issue |
| `src/inbox/ouverture.ts` -> `creerOuvertureConversationInbox` | 🔴 l'ouverture d'une conversation dans un espace : elle prouve la portée une fois puis enferme espace et conversation dans une capacité étroite. Cette capacité porte la lecture du contexte et du fil (curseur précis, fenêtre, langue, détenteur, dégradation de traduction), le média, la transcription et le marquage lu. Les routes ne peuvent plus oublier la garde avant une lecture par identifiant nu. Les méthodes du store restent appelées sur leur objet afin de préserver leur `this`. |
| `src/stats/range.ts` -> `BOUNDS_CTE` | les bornes de date, robustes au changement d'heure |
| `src/inbox/origine.ts` -> `ORIGINE_EFFECTIVE_SQL` | 🔴 le fragment SQL qui dit d'OÙ vient un message sortant, avec sa dérivation bornée pour l'historique d'avant la migration 0099. Il attend l'alias `m` pour `conversation_messages`. Le recopier ferait diverger un total de sa ventilation : la ventilation du Performance Lab et le compte de messages de l'en-tête de l'agent de Meta doivent classer un message de la même façon. ⚠️ Une requête qui le lit se restreint aux SORTANTS (`m.direction = 'out'`), sans quoi elle sort du prédicat de l'index partiel `conversation_messages_origin_idx`, sans qu'aucune erreur ne le dise. `THEME_DE_ORIGINE` et `DETAIL_IA` vivent dans le même fichier, pour la même raison |
| `src/stats/prix.ts` -> `coutRcsEuros()` | le prix d'un lot de RCS depuis la grille UNIQUE (simple / conversationnel ; « de l'espace » jusqu'au 2026-09-23, où la grille est devenue globale, migration 0168). 🔴 Deux écrans l'appliquent, « coût des messages envoyés » et « coût par engagement » : la formule tient en une ligne, ce qui est exactement pourquoi elle allait être recopiée, et deux copies donneraient deux prix pour le même envoi |
| `src/stats/store.pg.ts` -> `envoisTemplateFacturables()` | les envois facturables d'une période, et 🔴 l'UNIQUE heuristique d'attribution d'un fait à une campagne à scénario, désormais lue par TROIS mesures (les envois, les événements de bloc, les clics de lien) : la dernière campagne scénario réclamée pour ce numéro avant le fait. Une seconde heuristique, même voisine, donnerait deux vérités sur le même écran |
| `src/campaign/echecs-sql.ts` | 🔴 la POPULATION d'un échec d'envoi et sa DATE, lues par quatre écrans |
| `src/campaign/store.pg.ts` -> `insertCampaignRow`, `summarySelect()` | l'INSERT d'une campagne et la projection des résumés |
| `src/campaign/pause.ts` | pourquoi une campagne est en pause, et ce que l'opérateur lit |
| `src/meta/template-components.ts` | le SEUL constructeur de composants d'envoi (en-tête média, carousel, boutons tracés) |
| `src/meta/template-media.ts` | préparer un visuel, pour les cartes comme pour l'en-tête |
| `src/crypto/secretbox.ts` | AES-256-GCM, le seul chiffrement au repos du dépôt |
| `src/auth/totp.ts` | 🔴 le second facteur sur `node:crypto` seul : base32 RFC 4648 (PAS l'alphabet Crockford de `src/ids/code.ts`, qu'une application d'authentification décoderait autrement), `codeAuPas`, `verifierCode` (fenêtre de plus ou moins un pas, anti-rejeu par le dernier pas, comparaison en temps constant), `uriOtpauth`, et les codes de secours (`genererCodesSecours`, `empreinteCodeSecours`) |
| `src/auth/mfa-store.pg.ts` -> `PgMfaStore` | l'état du second facteur d'une IDENTITÉ : chiffrement du secret, activation qui ne remplace jamais un facteur actif, pas et code de secours consommés par un `update` conditionnel, réinitialisation (refusée à un admin d'espace pour une identité multi-espace). `tests/mfa.ts` en porte le double en mémoire, aux mêmes conditions |
| `src/auth/mfa.ts` -> `creerMachineMfa` | 🔴 la machine d'état du second facteur : vérification des jetons d'étape, plafonds, anti-rejeu, blocage, consommation des secours, enrôlement, activation, régénération, désactivation et ordre des écritures. Elle reçoit une commande normalisée et rend un résultat nommé ; `src/auth/mfa-routes.ts` ne fait que traduire entre Fastify et cette interface. Le store reste un OBJET et chaque méthode est appelée sur lui : `PgMfaStore` dépend de son `this` |
| `src/auth/routes.ts` -> `apresLeMotDePasse`, `suiteDeConnexion` | 🔴 la porte qui décide si un second facteur est dû, et la suite d'une connexion (session si un espace, jeton de choix sinon). UNE fonction pour la connexion, `/auth/mfa/verifier` et `/auth/mfa/activer` : trois copies divergeraient sur « ouvrir ou demander ». Une étape d'exploitation (`etape.ops`, via `entreeOps`) y passe aussi : toujours le code ou l'enrôlement, puis une session d'exploitation, signée seulement avec le moyen vérifié que seules les deux commandes du code passent |
| `src/auth/middleware.ts` -> `makeRequireOps`, `auteurOps`, `estAdresseOps` | 🔴 la garde de `/ops` (session d'exploitation, puis l'adresse relue en base dans `OPS_EMAILS` et le facteur toujours actif, à CHAQUE requête), l'auteur d'une écriture d'exploitation (échoue fermé sans la garde), et la comparaison d'une adresse à la liste (sans la casse, liste vide = personne). Une seule garde, construite par `buildServer` (`Gardes.ops`) pour tous les modules `session-ops` |
| `src/lib/adresse-privee.ts` | `resolutionPublique` : ce qu'un texte d'URL ne peut pas voir |
| `src/lib/page-distante.ts` | `urlRecuperable` (garde SSRF) et `fetchUrlBorne` (redirections revalidées saut par saut ; 10 s par saut, et le signal facultatif d'une requête l'arrête plus tôt). 🔴 L'aperçu et l'import d'un site (`src/http/agent-knowledge.ts`) ont une échéance de 30 s de réseau par requête (`ECHEANCE_PARCOURS_MS`), passée à chaque lecture de page et à `visiter` : NPM coupe à 60 s sans réponse (aucun `proxy_read_timeout` posé, donc le défaut de nginx) et un parcours n'avait aucune durée maximale, une page écartée ne comptant pas dans les cinquante. L'aperçu dit alors `tempsAtteint`, y compris quand l'échéance coupe la dernière page de la file ; l'import écrit ce qu'il a lu et rend les pages qu'il n'a pas eu le temps de lire (`restantes`), que la console propose d'un clic et garde jusqu'au prochain import ; chaque coupure est journalisée (`parcours_coupe`). 30 s de réseau, 3 s de résolution DNS (`DELAI_RESOLUTION_MS`), 20 s de lecture (`LECTURE_PAGES`) et, pour l'import, ses écritures (une transaction par page, après les lectures) tiennent sous les 60 s : la somme est tenue par un test, aucune des trois constantes ne se change seule. L'import nomme aussi les pages qui ont atteint le plafond de fiches (`tronquees`) : l'écran comparait le total écrit au plafond par page |
| `src/lib/corps-borne.ts` | lire un corps distant EN FLUX, avec ses trois verdicts : `lireCorpsBorne` pour du texte, `lireOctetsBornes` pour du binaire (une image), qui ne décode pas en UTF-8 |
| `src/lib/hors-boucle.ts` -> `avecLecteur`, `horsBoucle` | 🔴 lire un fichier déposé par un client, ou les pages d'un site, HORS de la boucle d'événements, dans un worker qu'on peut tuer. Un lecteur (`avecLecteur`) garde son worker le temps d'une requête et le tue quand elle finit : plusieurs lectures, une à la fois, sous une échéance CUMULÉE (10 s par défaut, 30 s pour un document, 20 s pour les pages d'un aperçu ou d'un import de site, qui ne paient ainsi qu'un démarrage) ; `horsBoucle` en est la lecture unique. 1 Go de tas, quatre lectures EN COURS à la fois (429 au-delà, sans démarrer de worker ; un lecteur qui attend le réseau n'en occupe aucune, et il rend son worker après 5 s sans lecture, `REPOS_MS` : ce plafond borne les lectures, pas les workers vivants, qui pèsent 15 à 25 Mo au repos), chaque refus journalisé (`lecture_interrompue`), résultat rendu en JSON. 🔴 Ce qui revient au fil principal n'est pas borné par le worker : chaque lecture n'y rapporte que ce dont sa route a besoin, sous une forme compacte (`parseCsvHorsBoucle` rend les rangées indexées par numéro de colonne, `apercuCsvHorsBoucle` quatre rangées, `lireDocumentHorsBoucle` les seules fiches, en un seul worker par document). `extraireDepuisCsvHorsBoucle`, `extraireDepuisHtmlHorsBoucle`, `texteEnFichesHorsBoucle`, `pageEnFichesHorsBoucle` et `liensDeLaPageHorsBoucle` complètent la liste (`visiter` reçoit l'extraction des liens en paramètre, sans défaut), et `tests/lecture-hors-boucle-inventaire.test.ts` refuse ailleurs tout appel direct comme tout passage en référence : sous toutes les bornes de forme, des fichiers de quelques centaines de Ko, et des pages de quelques dizaines, figeaient l'API des secondes à des minutes, pour tous les espaces. L'import d'un site lit et découpe toutes ses pages AVANT d'en écrire une : un refus en cours de route n'en laisse aucune à moitié |
| `src/lib/cache-court.ts` | le micro-cache du dépôt : durée de vie ET mutualisation des appels en vol |
| `src/lib/magasin-objets.ts` -> `MagasinObjets`, `creerMagasinObjets`, `prefixeEspace` | le bucket des fichiers (lot A des médias), par S3 standard : déposer, lire en flux ou en entier, effacer, effacer un préfixe. Construit une fois par processus dans le socle (`magasinObjets`), `null` sans les variables `OBJETS_*`. ⚠️ Sommes de contrôle seulement là où S3 les exige, et effacements UNITAIRES (jamais `DeleteObjects`) : les stockages compatibles S3 ne lisent pas tous celles que le SDK ajoute par défaut. Le faux en mémoire : `tests/magasin-objets-faux.ts` |
| `src/lib/horodatage-iso.ts` -> `horodatageIso` | 🔴 toute date REÇUE d'un appelant (API publique, console, MCP) : ISO 8601 avec fuseau, secondes FACULTATIVES, valeur intacte. zod 4.6 exige les secondes par défaut, là où 4.4 les laissait facultatives : un `.datetime(` nu refuserait une heure écrite à la minute. `tests/horodatage-iso.test.ts` refuse tout `.datetime(` hors de ce fichier |
| `src/lib/journal.ts` -> `journaliser` | la ligne de journal JSON du dépôt (`{ lvl, msg, ... }`). 🔴 `req.log` et `app.log` sont MUETS (`logger: false`). Une `Error` y garde son message, sa CAUSE sur un niveau (un `fetch failed` sans son `ENOTFOUND` ne dit rien) et sa pile au niveau `error` ; un champ illisible est remplacé SEUL, sans emporter ses voisins ; elle ne lève jamais. L'espace s'y écrit `tenantId`, tenu par un test |
| `src/meta/numero-espace.ts` | le numéro Meta d'un espace, mis en cache. 🔴 Il ne garde QUE les réponses POSITIVES : une réponse nulle devient fausse à l'instant où un client branche son premier numéro, et le cache étant par process, aucune invalidation ne traverse l'API et le worker. C'est ce qui rend acceptable de mettre en cache une décision |
| `src/lib/http-get.ts` | une lecture GET injectable, testable sans réseau |
| `src/lib/heures-ouvrees.ts` -> `prochaineOuverture` | « quand est le prochain créneau ouvert ? », pour le bloc Attente et les campagnes |
| `src/lib/heures-ouvrees.ts` -> `fenetreDeRattrapageOuverte` | « a-t-on le droit de RATTRAPER maintenant ? ». 🔴 Autre question que `business_hours_only` (l'envoi initial, côté moteur), et une semaine entièrement fermée y rend `true` : sinon ses rattrapages gèlent pour toujours |
| `src/lib/heures-ouvrees.ts` -> `tempsOuvre`, `mesureurDeTempsOuvre`, `horairesExploitables` | « combien de temps OUVRÉ entre deux instants ? », pour le Quantitatif > Performance. Temps brut quand l'espace n'a aucun créneau exploitable, et l'appelant le dit |
| `src/lib/adresses-publiques.ts` | les adresses que le produit DISTRIBUE (`/r/`, `/m/`, `/w/`) |
| `src/lib/lien-conversation.ts` -> `lienConversationConsole`, `cheminConversation` | l'adresse d'une conversation dans l'Inbox quand elle SORT de la console : le champ `lien_conversation` de la fiche (variables, MCP `conversation_url`, API `conversationUrl`, webhooks, export, résumé de la fiche), l'e-mail de passage à l'équipe, la tâche HubSpot, l'analyse poussée. Sur `APP_URL` (une page du FRONT, comme un lien d'e-mail ; jamais `adressesPubliques`, qui sert les adresses de l'API). 🔴 Elle porte l'espace (`&e=`) : `EspaceDuLien` (`web/components/EspaceDuLien.tsx`) bascule par `/changer-espace` avant que l'Inbox ne lise quoi que ce soit, une seule fois, et dit le refus sans recharger. `tests/lien-conversation.test.ts` refuse toute autre fabrique de `/inbox?c=` dans `src/`, hors des écrans relatifs de la console qu'il nomme |
| `src/crm/contact-history.pg.ts` -> `filDeLaFicheSql` | 🔴 LE fil d'une fiche, en sous-requête : le plus récent des fils rattachés par `CONVERSATION_DU_CONTACT_SQL` (par `contact_id`, ou par `wa_id` pour un fil né avant la fiche), dans l'espace de la fiche. `filsDesContacts` (une requête par page), l'export (seulement si la colonne est cochée), la fiche des webhooks et le résumé de la fiche le citent ; les variables d'envoi lisent le fil par le `wa_id` de l'envoi, qui en est la clé. `lien_conversation` est CALCULÉ, jamais stocké, et hors de `SYSTEM_FIELD_KEYS` (une clé de base serait inscriptible par l'API `fld_<espace>_sys_<clé>` et proposée aux modèles Meta) : il est réservé par `estCleReservee` |
| `src/agent/devise.ts` | dollars du Gateway -> micro-euros, en UN endroit |
| `src/agent/modeles.ts` | les modèles proposables et leur tarif client : le menu ET la garde d'écriture y lisent |
| `src/llm/errors.ts` -> `direPanneModele` | ce qu'un échec d'appel au modèle a le droit de dire au client, ou `null` : c'est alors NOTRE panne, que l'appelant RELANCE en 500 opaque. ⚠️ `fetch failed` et un abandon n'y sont attribués au modèle que parce que, dans ses quatre appelants, le seul `fetch` est l'appel au modèle |
| `src/agent/llm/tool-schema.ts` -> `paramsOutil` | 🔴 la séparation des sources d'un paramètre (`modele` vs `contact` ou `fixe`). Deux lectures divergentes rendraient la cible au modèle, donc un IDOR |
| `src/agent/outils-maison.ts` -> `paramsEffectifs` | 🔴 les paramètres d'un outil d'agent IA tels que le modèle les voit et que l'exécuteur les valide : sa liste (la copie en base d'un outil maison ou MCP, les variables de sa requête pour un connecteur), plus les imposés du catalogue (`paramsImposes`), par `paramsOutil`. L'exposition et l'exécuteur la lisent tous deux : `paramsOutil(outil.params)` à leur place perdrait un imposé d'un seul côté |
| `src/agent/requetes.ts` -> `lireVariables`, `paramsDuConnecteur` | 🔴 la relecture UNIQUE des variables d'une requête (formes anciennes réécrites), partagée par le résolveur et le catalogue, et ce que le modèle remplit pour un connecteur (les seules variables `modele`, garde anti-IDOR). Le catalogue les dérive à chaque lecture (`versOutil`) : une copie sur l'outil divergeait au premier renommage, et deux relectures pourraient exposer une variable que le résolveur ne cherche pas |
| `src/agent/setup/proposition.ts` | ce que l'IA de construction a le DROIT de proposer. 🔴 La FRONTIÈRE est la liste des CLÉS et les énumérations FERMÉES, jamais une longueur : les bornes sont de l'hygiène, et `assainirProposition` les RAMÈNE avant que Zod ne juge, au lieu de perdre le tour. ⚠️ Toute borne appliquée est annoncée dans le schéma envoyé au modèle, et un test le dérive plutôt que de le relire |
| `src/crm/poser-etiquette.ts` | 🔴 poser une étiquette sur UN contact, le geste des cinq portes unitaires (agent IA et agent de Meta, bloc de scénario, widget, outil MCP `tag_conversation`, fiche contact) : nettoyer (`normaliserEtiquette`, `nettoyerEtiquettes` : espaces, 64 caractères, vides et doublons), poser, déclarer dans le référentiel (au mieux), et publier `tag_added` sur les seules nouvelles, SI l'appelant le demande (`publier`, requise). `apresPose` sert la fiche, qui pose dans la transaction d'`applyEdits` ; `publierEnDiffere`, l'exécuteur. Construit une fois par `buildWorkflowRuntime`, rendu à l'API et au worker. Les chemins de masse (import, API publique, action en masse) n'en prennent que le nettoyage |
| `src/agent/contexte.ts` | ce que le cerveau doit savoir d'un agent (production ET bac à sable), et `lireContexteAvecReglages`, la lecture UNIQUE des réglages de l'espace pour ses deux politiques, branchée par le worker ET par l'API |
| `src/agent/memoire.ts` -> `entreeDeMemoire`, `sansNoteRecopiee` | ce que le cerveau d'un agent IA lit de chaque message du fil : un modèle envoyé par une note, jamais son libellé d'aperçu ni son nom, avec les valeurs que le libellé du moteur des campagnes porte ; tout autre message tel quel. Le câblage du tour (`lireConversation`, `src/worker.ts`) la construit sur `PgInboxStore.messagesDepuis`. Et la garde de sortie du cerveau (`penserTrace`), qui retire la note d'une réponse du modèle qui la recopie |
| `src/agent/fiche.ts` | les DEUX schémas de fiche : celui qui LIT, celui qui PATCHE |
| `src/webhooks/json.ts` | `asArray`, `asRecord`, `texteNonVide`, `objetOuNull` : lecture défensive d'un JSON tiers (payload Meta, réponse MCP, schéma d'outil) |
| `src/queue/names.ts` | les files, leur cadence, leur DLQ, leur réveil |
| `src/signaux/types.ts` | 🔴 le DICTIONNAIRE des signaux remontés vers l'outil d'un client, indépendant de tout outil : noms d'événements et d'attributs, noms des CHAMPS de chaque événement (`CHAMPS_EVENEMENT`), borne des textes, résumé en morceaux, `idSignal` (l'`em_event_id` STABLE et opaque), `identifiantPoussable` (la fiche se pousse-t-elle, et sous quel identifiant : une règle pour le complément et pour l'adaptateur), libellé neutre du journal des erreurs. Un adaptateur le traduit, il ne l'étend ni ne le renomme. La documentation publique (`web/lib/signaux-dictionnaire.ts`) lui est tenue par `tests/web-signaux-parite.test.ts`, sans nommer aucun outil |
| `src/signaux/emetteur.ts` | 🔴 le SEUL point d'émission d'un signal : il ne lève jamais, ne lit rien tant qu'aucun espace n'a branché d'outil, ne transporte que ce que le chemin chaud sait déjà, et enfile des jobs bornés (`SIGNAUX_PAR_JOB`) avec leur priorité (`PRIORITE_SIGNAL` : les accusés derrière). La fiche, l'origine et l'analyse se relisent au moment de pousser (`completer.ts`) |
| `src/signaux/completer.ts` | relit, au moment de pousser, ce qu'un signal ne transporte pas (fiche et consentement courants, contexte d'un message, lien, analyse). 🔴 CONTRAT : il porte la règle d'identité de l'adaptateur actuel (`identifiantPoussable`, une fiche ne se pousse que sous son `externalId`, sinon ni contexte ni lien ne sont relus). Un adaptateur qui désignerait un profil autrement devra lui passer SON critère, sinon il recevrait des signaux amputés sans erreur |
| `src/salesforce/client.ts` | 🔴 le SEUL client de l'API d'une org Salesforce : jeton client credentials par org (cache par process, un seul renouvellement sur `INVALID_SESSION_ID`), `fetchPublic` et lecture bornée (l'adresse est saisie par un client), classement des erreurs sur le CODE de Salesforce et non sur le statut, refus d'adresse et redirection définitifs AVANT tout rejeu, quota du client relevé à chaque réponse. L'adresse passe d'abord par `lireMyDomain` (`src/salesforce/my-domain.ts`), et la connexion d'une org par `src/salesforce/connexion.ts` (contrat avec le package figé là) |
| `src/ids/code.ts` | les identifiants publics et les codes de lien |
| `src/db/verrous-courts.ts` -> `VerrousCourts` (`PgVerrousCourts`) | 🔴 ce qui ne doit arriver qu'UNE fois pour toutes les copies de l'API : `prendre(clés)` rend une prise ou `null` (toutes les clés ou aucune, une clé échue se reprend), `relacher(prise)` ne libère que ce qui porte encore son jeton, `prolonger(prise, durée)` repousse l'échéance tant que le jeton tient (`false` sinon : le travail gardé doit s'arrêter). Un `Set` ou une `Map` en mémoire pour ce rôle ne voit qu'une copie. Chaque usage préfixe ses clés (`mba-envoi:`, `mba-publication:`, `es-code:`, `ops.alerte`). Un délai « pas deux fois en N secondes » est une prise jamais relâchée. Le double des tests vit dans `tests/verrous.ts`, jamais dans `src/` |
| `src/db/debit.ts` -> `CompteurDebit` (`PgCompteurDebit`, `memoireDesPleines`) | 🔴 ce qui doit être tenu au TOTAL des copies de l'API : `compter(fenêtres)` compte un appel dans toutes ses fenêtres ou aucune, seulement s'il tient sous chaque plafond, et rend l'état de chacune sur l'horloge de la base ; `lister(préfixe)` sert `/ops/usage`. Une `Map` de compteurs en mémoire pour ce rôle sert N fois le plafond. Chaque usage préfixe ses clés (`api.minute|`, `couteux|`, `connexion.login|`, `usage|`, `ops.refus`). Le compteur en mémoire (`debit.memoire.ts`) est le défaut d'un serveur sans base et le double des tests, jamais un câblage de production (`tests/debit-cablage.test.ts`) |
| `src/auth/plafond-partage.ts` -> `PlafondPartage`, `consommerPartageAvecEntetes` | un plafond à une fenêtre dans le compteur partagé, avec sa politique OBLIGATOIRE si la base ne répond pas (`siLaBaseEchoue` : `laisser-passer` pour ce qui protège la charge, `refuser` pour ce qui protège d'une attaque). Le plafond de l'API publique a ses deux fenêtres dans `plafond-espace.ts` |
| `src/lib/en-vol.ts` -> `creerTravauxEnVol` | 🔴 un travail qu'une réponse HTTP laisse derrière elle et dont la perte a une conséquence pour quelqu'un (un envoi du relais annoncé « c'est parti », le signal d'un clic que l'outil du client attend) se confie ici : `arreterApi` (`src/shutdown.ts`) l'attend, borné, avant de fermer la file et le pool. ⚠️ Restent des `void` hors suivi, qu'un arrêt de copie peut couper, et c'est accepté : les écritures d'observation (horodatage de connexion et d'usage d'une clé, lignes d'audit d'un échec de connexion ou du second facteur, compte d'un refus de `/ops`) et l'e-mail du mot de passe oublié (la réponse ne promet rien, l'utilisateur redemande) |
| `src/db/transaction.ts` -> `enTransaction` | LA transaction du dépôt : `begin`, `commit` si le travail rend, `rollback` s'il lève, connexion relâchée dans tous les cas (y compris un `rollback` qui échoue), et c'est l'erreur D'ORIGINE qui remonte. ⚠️ Rendre sans lever VALIDE : un travail qui a écrit et ne doit rien laisser doit lever (`PgUserStore.deleteUser` garde donc sa transaction à la main) |
| `src/worker/taches.ts` -> `programmer(nom, cadence, passe, { immediat, enEchec })` | les tâches périodiques du worker. `immediat` lance la passe de démarrage, au décalage de lissage de la tâche, SOUS la même garde de ré-entrance que les autres ; `enEchec` porte le journal et l'alerte (`echecDeBalayage`, `src/worker.ts`). Une passe lancée à côté (`void passe()`) échappe à la garde |
| `src/lib/tenter.ts` -> `tenter` | une étape ISOLÉE : son échec est journalisé (`console.error(echec, message)`) puis avalé |
| `src/lib/erreur.ts` -> `messageDe`, `texteDe` | le message d'une valeur levée : `messageDe` rend la valeur elle-même si ce n'est pas une `Error`, `texteDe` la convertit en texte. Un repli différent (« erreur inconnue ») reste sur place |
| `src/meta/graph.ts` -> `appelGraph` | l'appel Graph authentifié des clients WhatsApp (modèles, flows, lecture du numéro, ajout et vérification d'un numéro, média entrant) : `Bearer`, `fetch` injectable, `MetaApiError` si non-2xx. ⚠️ Ni `ClientGraph.call` (plafond de durée, `ErreurGraph`), ni `MbaClient`, ni le transport des envois |
| `src/campaign/enqueue.ts` -> `relanceurDeCampagnes` | l'enfilement d'un run au débit RÉSOLU sur la configuration du process : les relances du worker (hors planification et reprise après plafond, qui résolvent le débit dans leur balayage) et l'envoi de l'API publique |
| `src/stats/chiffrage.ts` -> `creerChiffrage` | 🔴 toutes les lectures de COÛT de la console (statistiques, fiche de campagne, bilan contact) : le tarif Meta et son cache (60 s, un par process, `null` jamais mémorisé), la marge, la classification RCS simple ou conversationnel (`repartirRcs`) la lecture des liens tracés d'un scénario (`liensDesTemplates`) et « Coût de l'IA » (`getCoutIa` : le journal du crédit par nature, plus le MBA estimé ; une panne de lecture du MBA rend `mba: null`, jamais une erreur), écrites une fois. La racine le construit et passe ses membres aux routes ; `tests/chiffrage.test.ts` l'exécute contre de faux dépôts |
| `src/pubs/connexion.ts` -> `creerConnexionPub` | 🔴 la connexion publicitaire d'un espace, et le SEUL endroit où son jeton est lu et déchiffré, pour l'API comme pour le worker (construite une fois par `construireSocle`) : jeton chiffré au repos, connexion concurrente, révocation (Meta d'abord, puis la base), état du compte en cache 2 min, dépôt de jeton par `/ops`. Le jeton ne sort jamais comme donnée : un appelant reçoit `appelerMeta`, une opération qui le consomme et mémorise les vrais refus de Meta. Trois accès : `avecJeton` (le jeton seul), `avecConfiguration` (jeton, compte publicitaire et Page, `ConnexionPubIncomplete` sans eux), `siConnecte` (le worker : seule l'absence de connexion est absorbée) |
| `src/pubs/acces-publicitaire.ts` -> `creerAccesPublicitaire` | les opérations du compte publicitaire, toutes authentifiées par la connexion ci-dessus : création et publication d'une publicité, pause, vidéos, audiences. `src/index.ts` lui fournit ses dépendances et n'en porte aucune ; les modules métier (`creation.ts`, `video.ts`, `routage.ts`, `suivi.ts`) gardent leurs règles. `tests/pubs-acces-publicitaire.test.ts` |
| `src/rcs/message-entrant.ts` -> `traiterMessageEntrantRcs` | 🔴 le traitement d'une réponse RCS, une fois le rappel smsmode authentifié par la route, dans cet ordre : STOP (opt-out et signal) avant toute autre écriture, Inbox, fiche contact puis automation, signal de réponse, reprise du scénario. Automations et scénario sont secondaires : leur panne ne fait pas rejouer un rappel dont l'opt-out et l'Inbox sont écrits. `src/index.ts` ne fait que le câbler ; `tests/rcs-message-entrant.test.ts` exécute l'ordre |
| `src/stripe/traitement-abonnements.ts` -> `creerTraitementAbonnements` | le cycle de vie des abonnements Stripe (le Pro, le numéro fourni) : classement des événements, lecture de leurs objets, transitions, effets rejouables. La route `credit-stripe.ts` garde signature, enveloppe, mode, aiguillage et HTTP ; la recharge du crédit IA vit dans `traitement-recharge.ts` (§ 8, la recharge par Stripe) |
| `src/stripe/traitement-recharge.ts` -> `creerTraitementRecharge` | la recharge du crédit IA par Stripe : la session Checkout lue, reconnue comme une de nos recharges, payée, au montant HT de son offre et pour cet espace, puis créditée une fois (idempotence par session) ; l'argent encaissé sans crédit (offre inconnue, espace supprimé) alerte. `src/http/credit-stripe.ts` garde la signature, l'enveloppe, le mode et l'aiguillage, et traduit l'issue (422 seulement pour une session illisible) |
| `src/http/preparation-campagne.ts` -> `preparerCampagne`, `refusDOuverture` | toutes les validations et lectures de la création d'une campagne, sans aucune écriture ; `src/campaign/create.ts` écrit (§ 4.2). `refusDOuverture` : pourquoi un scénario ne peut pas ouvrir une campagne, dans la phrase de la route, que `prepare_campaign` juge aussi avant Meta (une règle, deux lecteurs) |
| `src/workflow/envois-du-parcours.ts` -> `envoisDuParcours` | ce que le graphe publié d'un scénario peut faire partir vers un contact, bloc par bloc par la lecture de `actionOf` et les conversions du moteur (`String(x ?? '')`), tous les blocs, chacun une fois, un type inconnu et un saut vers un autre scénario compris, hors le seul bloc que la page nomme à part (`exclu` : le modèle d'une ouverture WhatsApp lisible) : la page du oui d'une campagne de scénario. Pur ; hors de WhatsApp, c'est `ceQuiPart` |
| `src/workflow/graph.ts` -> `sansDisposition` | le graphe sans la position de ses blocs (la règle de `forme`) : ce que porte la garde du clic d'une campagne de scénario, et ce que `prepare_campaign` compare au graphe relu après la création |
| `src/campaign/lancement.ts` -> `lancerCampagne` | le lancement d'une campagne (programmer à une date, ou lever la pause puis enfiler le run dans le groupe de l'espace) : le bouton « Lancer » de la console et `launch_campaign` de l'assistant |
| `src/campaign/confirmation.ts`, `confirmation.pg.ts` | la marque d'un brouillon préparé par l'assistant (`campagne_confirmations`, que seul `replaces` remplace) et l'empreinte de l'état ; le code n'est plus délivré depuis B8 (le oui, `src/mise-en-ligne/envois.ts`) |
| `src/mcp/cible.ts` -> `lireCibleMcp` | la cible d'un outil de campagne de l'assistant, devant `parseBulkTarget` : jamais sans critère, jamais tronquée, l'analyse réservée à l'Entreprise, un critère de commande refusé sans boutique, une exclusion jamais seule (étiquettes, injoignables, champ qui « ne contient pas »), une étiquette d'exclusion ou un champ inconnus de l'espace refusés, une valeur mal formée refusée là où le mini-CRM la jetterait ; un segment enregistré (`saved_segment`, seul) relu par `relireFiltres`, puis ses critères traduits par `criteresDesFiltres` et rejoués par cette même lecture pour ses seuls REFUS (un segment illisible, ou que le chemin inverse ne sait pas dire, en `conflict`) : 🔴 ce qui s'applique, ce sont les filtres STOCKÉS, comme dans la console, le rejeu rognant et retypant la valeur d'un champ que la console compare brute |
| `web/lib/partage/segments.ts`, `src/crm/segments.ts` -> `clauseSegment` | 🔴 les critères de segment (commandes, dépense, dernière commande, activité, pays) : clés réservées `segment_*` et opérateur `segment` dans `fieldFilters`, bornes communes à la console, au serveur et au schéma MCP, la clause SQL de chacun ; leur validation est `lireSegment` (`src/crm/contact-filters.ts`) |
| `src/api/modele-envoi.ts` -> `modeleEnvoyable`, `numeroDEnvoi` | un modèle jugé envoyable chez Meta (et sa catégorie), et le numéro d'envoi de l'espace : `POST /v1/sends` et `prepare_campaign` |
| `src/inbox/fil.ts` -> `creerControleDuFil` | 🔴 le contrôle du fil : les gestes qui confient, reprennent ou passent une conversation (agent de Meta, scénario, équipe), l'ordre « Meta d'abord, la colonne ensuite », les gardes (agent allumé, `only`, fil de test, parcours en attente, détenteur relu avant Meta, opérateur épargné par un démarrage du client), l'événement `message_sans_suite` et la marque d'escalade. Seul appelant de `setControlOwner`, `demanderReleaseMba`, `consommerReleaseMba` et du `release` de Meta ; `tests/fil.test.ts` exécute sa table |
| `src/inbox/delai-reprise.ts` -> `repriseDue`, `delaiHumainMs` | 🔴 le délai de reprise d'un fil tenu, une seule règle pour le balayage (`runControlSweep`) et la remise « personne ne suit » (`remettreSiPersonneNeSuit`) : escalade sans réponse jamais échue, délai nul ou absent = jamais, fil non daté échu ; le réglage de l'espace prime sur `CONTROL_HUMAN_TIMEOUT_MS`. Sans la fenêtre de service, que seul le balayage lit ; `tests/fil-delai-reprise.test.ts` |
| `src/mba/liste.ts` -> `creerListeDeLAgent` | 🔴 la liste de l'agent de Meta (`mba_liste`, migration 0195) : ajouter (Meta puis la ligne, défait si la ligne échoue), retirer (Meta puis la ligne, un rejeu, un 404 vaut retrait, une panne de la table lève), retirer avant un modèle sous les deux formes du numéro (`formesDuNumero`, `RetraitDeLaListeRefuse`), lire qui y est, faire sortir le moins actif quand la liste du numéro atteint le plafond de Meta (`PLAFOND_LISTE`, 20). Seul appelant des routes `allowlist` de Meta ; `tests/mba-liste.test.ts` |
| `src/socle.ts` -> `construireSocle` | 🔴 ce que l'API et le worker doivent construire À L'IDENTIQUE : les dépôts communs, le dépôt de contacts décoré (un opt-out écrit par l'un ou l'autre processus est annoncé et signalé), la pile d'envoi Meta et ses freins, la clé de modèle par espace (avec son signalement d'échec de déchiffrement), le résolveur e-mail, le numéro de l'espace en cache, le contrôle du fil, le runtime de scénario. Il reçoit le pool, la file et la configuration : chaque processus garde son pool, sa file et ses caches. `tests/socle.test.ts` le construit contre un faux pool et une fausse file |
| `src/stats/cost.ts` -> `chiffrer`, `chiffrerVolume`, `round2` | « chiffrable ou pourquoi pas », pour une catégorie ou un volume ; `round2`, l'arrondi au centime des coûts |
| `src/meta/pubs-creation.ts` -> `lireDepenses` | le suivi d'une publicité en UN appel par paquet de 50 campagnes : le cumul (dépense, clics sur le lien, impressions, couverture) et, sous l'alias `.as(jours)` de la même expansion `insights`, la dépense jour par jour (forme mesurée le 2026-09-30). Les jours sont lus À PART du cumul (une forme inattendue ne le fait pas perdre) ; les comptes passent par `entierOuRien`, une colonne entière refusant `2.5` ferait tomber le balayage de l'espace |
| `src/pubs/publicites.pg.ts` -> `coutParPub` | 🔴 le coût par engagé des publicités sur une PÉRIODE (carte Coûts) : la dépense des jours de la période (`pubs_depense_jour`, 0198) et les PERSONNES arrivées par la campagne dans la période. Un engagé a cliqué PUIS écrit, ce n'est pas un prospect qualifié. Les jours sont ceux du compte publicitaire, les arrivées bornées à l'heure de Paris |
| `src/crm/transition-consentement.ts` | 🔴 LA transition du consentement WhatsApp d'une fiche : qui lève un STOP (`LEVE_UN_STOP`, par autorité typée), ce que deviennent statut, `opt_out_at` et `opt_in_source`, et qui est passé à `opted_out` (à annoncer). Les six écritures de `PgContactStore` la composent (`affectationsDUpsert`, `ecritureDuConsentement`) ; une septième copie divergerait, comme deux l'ont fait (738a7c3d) |
| `src/crm/contact-store.pg.ts` -> `projectionPourTiers` | 🔴 la fiche projetée pour tout ce qui sort vers un tiers (connecteur, opt-out poussé, relais de l'agent de Meta, `mba_lire_contact`) : nom, tags, champs, JAMAIS le numéro, le BSUID ni l'opt-in |
| `src/repondeur/mode.ts` -> `MODES_REPONDEUR`, `modeEffectif`, `leMbaRepond`, `standbyPourNous` | 🔴 la liste des modes (dans `web/lib/partage/repondeur-modes.ts`, partagée avec la console ; miroir du CHECK de 0217) et les trois questions qu'on lui pose : le mode qui s'applique, « le MBA est-il le répondeur ? », « un standby hors liste est-il pour nous ? ». Des `switch` sans `default` |
| `src/repondeur/mode.ts` -> `reglagesSousLOffre` | les réglages d'un espace lus SOUS SON OFFRE (les deux lectures, puis `sousLOffre`) : le point de passage de quiconque confie un contact, pour qu'aucun ne lise un `mbaEnabled` brut |
| `src/repondeur/reglage.ts` -> `choisirRepondeur` | 🔴 le seul geste qui règle qui répond au client, pour la console et le MCP : cible vérifiée (agent actif et modèle, scénario publié, agent de Meta configurable et allumé au besoin), réglage écrit AVANT tout effet, puis, en quittant le mode `mba`, sa liste vidée et ses fils `mba` rendus aux robots, ligne d'historique |
| `src/workflow/lancements.ts` -> `creerLancements`, `POLITIQUE_DE_LANCEMENT` | 🔴 le seul chemin pour démarrer un parcours : un TYPE de lancement (liste fermée) et sa politique (reprise du fil, publication des étiquettes, graphe joué, garde de fenêtre, garde marketing), lue par `WorkflowExecutor.demarrer`. Un câblage choisit un type, jamais un réglage ; `tests/workflow-lancements.test.ts` exécute la table |
| `src/workflow/engine.ts` -> `FENETRE_SERVICE_MS` | la fenêtre de service de Meta (24 h), pour le balayage de contrôle et la fenêtre ouverte de l'Inbox |
| `src/crm/render.ts` -> `escapeHtml` | l'échappement HTML du dépôt (gabarits d'e-mail, pages d'erreur des liens tracés) |
| `src/stats/range.ts` -> `isValidDateStr` | une date `YYYY-MM-DD` qui EXISTE (aller-retour strict), lue aussi par la grille de prix |

### Front

| Module | Ce qu'il porte |
|---|---|
| `web/lib/format.ts`, `web/lib/day.ts` | les seuls porteurs des tags BCP47. ⚠️ Un nombre affiché passe par `fmtNum`, jamais par un `toLocaleString('fr-FR')` écrit sur place : celui-là ignore la langue choisie |
| `web/lib/cout-moyen.ts` -> `coutMoyenParEngagement`, `coutToutConfondu` | 🔴 le chiffre du haut de la carte Coûts : le rapport des TOTAUX, pas la moyenne des ratios. Une campagne sans coût connu sort des deux termes, une campagne sans engagé GARDE sa dépense (Julien, 2026-09-30). Campagnes push et publicités ne se réunissent que dans une même devise connue, sinon le chiffre reste celui du push et `raison` fait dire pourquoi |
| `web/components/EnteteAgent.tsx` | l'en-tête des DEUX écrans de réglage d'agent (l'agent de Meta, la fiche d'un agent IA) : logo, identité, état, ce qui reste à régler, ce qu'on ne sait pas, et le nombre de messages. 🔴 Purement présentationnel, il ne lit rien : les deux écrans le remplissent depuis des sources différentes. Trois de ses props distinguent `null` (« on ne sait pas ») d'une liste vide (« tout est réglé ») ; les confondre fait AFFIRMER à l'écran ce que personne n'a mesuré |
| `web/components/MbaTabs.tsx` | le menu d'onglets de ces deux mêmes écrans, en barre ou en colonne (`orientation`). 🔴 Une SEULE liste est rendue dans les deux cas : un second bloc ferait exister chaque `data-testid` en double et casserait les clics de toutes les suites e2e qui les utilisent |
| `web/components/PastilleNumero.tsx` | l'état d'un numéro WhatsApp (puce colorée + libellé), tel que `getAccountStatus` le rend. Extrait de l'Accueil pour l'en-tête de l'agent de Meta |
| `web/lib/ui.ts` -> `DOT_HEX` | la couleur d'une pastille de statut, en hexadécimal DIRECT : une classe `bg-<couleur>-500` calculée n'est pas vue par le balayage de Tailwind, donc absente du CSS, donc la pastille sort sans couleur |
| `web/lib/couleurs.ts` | la palette : `brand` seul accent, `ink` neutres, une teinte par état (`danger`, `alerte`, `succes`, nuances 50 à 900, `DEFAULT` = la nuance lisible en texte sur blanc). `tailwind.config.ts` la lit ; le canevas, les pastilles et les graphiques l'importent au lieu d'écrire un hexadécimal. Texte gris : 900 courant, 500 secondaire. `ink-400` est réservé aux icônes, aux indications de saisie, aux états désactivés et à « n/d ». Un texte blanc se pose sur `brand-600`, jamais sur `brand-500` |
| `web/tailwind.config.ts` | TROIS rayons (`controle`, `carte`, `full`, plus `none`). Le thème est remplacé, pas étendu : `rounded-lg` ne génère plus rien. DEUX largeurs de contenu : `max-w-liste` (72rem), `max-w-formulaire` (48rem) ; une page qui déplie un scénario (automations Shopify et HubSpot) ôte la première par `AppShell pleineLargeur`, sans troisième classe. Tenu par `tests/web-formes.test.ts` |
| `web/components/ScenarioOuvert.tsx` -> `ScenarioOuvert`, `ScenarioDeLAutomation` | le builder d'un scénario, où qu'il s'ouvre : la page des scénarios, ou déplié sous la liste des automations Shopify et HubSpot (un seul à la fois, « Fermer » le replie). Il lit ce que le builder gouverne (réglages, boîtes d'envoi, agents IA actifs, membres, appels API). Les liens « Ouvrir le scénario » gardent `/workflows?open=<id>` pour un nouvel onglet ; un clic simple déplie sur place (`clicSurPlace`, `web/lib/ouvrir-sur-place.ts`) |
| `web/components/TestDeScenario.tsx` -> `useTestDeScenario` | le lien de test d'un scénario ou d'un bloc, pour la liste comme pour le scénario ouvert. 🔴 Le SEUL endroit qui compose le mot `jeton.<bloc>` : le serveur le relit par égalité, et `tests/web-jeton-test-parite.test.ts` lit CE fichier |
| `web/components/Icone.tsx` | les icônes (Phosphor), par leur nom. Seul importeur de `@phosphor-icons/react`, épaisseur `regular` unique, une taille par contexte (`nav`, `ligne`, `petite`, `mini`, `grande`). `lib/nav.ts`, `nodeMeta.ts` et `rcs-boutons.ts` désignent une icône par son NOM. Tenu par `tests/web-icones.test.ts` |
| `web/components/Modale.tsx` | LA fenêtre modale : dialogue, Échap (fenêtre du dessus seulement), clic sur le voile, focus rendu à la fermeture ; `pied`, `testId`, `fermeture="boutons"` pour une fenêtre dont la fermeture perd un travail. Aucun autre voile `fixed inset-0` que `VoileMenu` (`Flottant.tsx`) et le tiroir d'`AppShell` |
| `web/components/CaptureAuSurvol.tsx` | « Voir l'écran » à côté d'une étape faite chez un tiers : la capture annotée s'ouvre au survol ou au focus (un appui sur téléphone), en CSS seul, sans état ni voile. 🔴 Centrée à l'écran et bornée en hauteur (sous son lien, elle sortait de l'écran) et `pointer-events-none` (ouverte, elle recouvrait le lien suivant et restait ouverte). Les captures vivent dans `web/public/aide/`, réduites et en WebP, données de compte masquées. Premier usage : la carte Shopify de Tools > Intégrations (`ShopifyBrancher.tsx`) |
| `web/components/Confirmation.tsx` | `BoutonConfirme` (sur place, pour un geste de ligne) et `useConfirmation()` (fenêtre, pour un geste lourd : promesse, à la place de `window.confirm`). Le fournisseur est posé une fois dans `app/layout.tsx` ; sans lui la réponse est « non ». Repères e2e : `confirmation-oui`, `confirmation-non` (`e2e/aide/confirmation.ts`) |
| `web/components/Squelette.tsx` | l'attente d'un contenu (`lignes`, `carte`, `fil`), à la place de « Chargement… ». Un état d'attente DANS un contrôle reste un mot |
| `web/components/Nd.tsx` | `Nd` : une valeur absente, « n/d » en gris, jamais un zéro ni un tiret. `ErreursRegroupees` et `useErreurRegroupee` : une seule phrase d'erreur par écran (Performance), les cartes en panne n'affichent plus que « n/d » |
| `web/lib/ui.ts` -> `cadreCls` | la carte sans rembourrage, pour une carte découpée en bandes par des filets |
| `web/components/Bouton.tsx` | le bouton : `principal` / `secondaire` / `discret`, `normale` / `petite`, `enCours`. Aucun `type` par défaut (un `<button>` sans type vaut `submit` dans un formulaire). `classesBouton()` pour un `Link` ou un `label`. Les boutons d'icône restent des `<button>` simples |
| `web/components/TitrePage.tsx` | `TitrePage`, le seul `h1` d'une page (`text-xl`), et `IntroPage`, la phrase sous le titre (`max-w-prose`). Police : Geist et Geist Mono (`next/font/google`, `web/app/layout.tsx`) |
| `web/lib/libelles-mba.ts` -> `LIBELLES` | le seul lien entre une clé de tâche de complétion (serveur) et un onglet de l'écran, plus le libellé de repli quand le serveur ne joint pas de raison |
| `web/lib/logos-llm.ts` | le logo d'un modèle, dérivé du PRÉFIXE de son identifiant, et la pastille de repli. 🔴 L'`alt` est VIDE délibérément : il entrerait dans le nom accessible du bouton qui porte l'image, que deux suites ciblent par ce nom |
| `web/lib/campaign-eligibility.ts` | 🔴 l'éligibilité d'un scénario à une campagne. Le parcours d'ouverture est celui du moteur (`partage/ouverture-scenario`) ; un test de parité garde les deux lectures d'un bloc configuré et des sorties de condition |
| `web/lib/condition-familles.ts` | 🔴 le MIROIR des familles d'un bloc Condition (`sortiesDeCondition`), plus ce que seul l'écran fait : leur nom affiché, la forme écrite (`ecrireFamilles`), un code neuf. Lu par la carte, le panneau, le constructeur, l'éligibilité, les mesures et le canevas d'Analytics ; parité tenue par `tests/web-condition-familles-parity.test.ts` |
| `web/lib/api-exemples.ts` | les exemples (corps et réponses), les codes d'erreur et les bornes des pages de la documentation API (`FICHIERS_DOC`). 🔴 Aucun fichier de la doc n'écrit de JSON à la main : `tests/api-exemples.test.ts` passe chaque corps aux règles de sa route (schéma zod, règles de cible), type chaque réponse par ce que sa route rend, tient la table des codes égale à `CodeApi` (au typecheck), vérifie que les exemples se répondent (l'appel de scénario décrit les variables du template d'ouverture montré) et refuse tout nom d'outil tiers. ⚠️ Aucun import : il est lu par la console ET par la suite racine |
| `web/lib/doc-api-pages.ts` | la carte de la documentation publique : ses pages (adresse, fichier, groupe, titre, ancres) et la liste FERMÉE de ses fichiers (`FICHIERS_DOC`). 🔴 Les gardes de source (`tests/api-exemples.test.ts`, `tests/web-signaux-parite.test.ts`, `tests/web-risque-parite.test.ts`, `web/lib/api-base.test.ts`) lisent cette liste, jamais tout `web/`, et chacune exige d'y trouver ce qu'elle cherche. Une page posée sous `web/app/developers/api/` sans y figurer fait tomber la suite. L'e2e ouvre chaque page (console, sans compte, anglais, mobile) et vérifie chaque ancre. ⚠️ Aucun import de valeur ; plus `ANCRES_DEPLACEES` (anciennes ancres, et la page de départ vers la nouvelle adresse) et `LIENS_NAV` (entrées de navigation qui ne sont pas des pages) ; la liste fermée couvre aussi `web/components/doc-api/` et les modules de texte |
| `web/lib/doc-md.ts` | la documentation en Markdown pour les modèles (lot 17) : chaque page de `PAGES_DOC` rendue côté serveur dans les deux langues, convertie par un convertisseur limité aux balises de nos composants (une balise inconnue le fait échouer), écrite dans `web/public/` (`<page>.md`, `<page>.en.md`, `llms.txt`, `llms-full.txt`, `llms-full.en.txt`, phrase de chaque page dans `RESUMES_PAGES`). 🔴 `web/lib/doc-md.test.ts` refait tout et compare au caractère près : une page changée se livre avec `npm run doc:md` (dans `web/`), sinon la CI de la console est rouge. ⚠️ Le HTML de la doc est vide côté serveur (`CadreDoc` attend la session) : sans ces fichiers, un modèle qui lit une page n'y trouve rien |
| `web/lib/erreurs-gestes.ts`, `web/lib/erreurs-meta.ts` | le catalogue des erreurs (lot 17) : le geste de chaque code de l'API (un `Record` sur tous les codes, un code sans geste ne compile pas) et les erreurs de Meta qui concernent un espace. 🔴 `tests/doc-erreurs-meta.test.ts` exige au catalogue chaque code de Meta que `src/` nomme (six chiffres en 13xxxx, et les ensembles de réessai de `src/meta/errors.ts`) |
| `web/lib/locale.ts` -> `langueDeLAdresse` | la langue portée par l'adresse (`?lang=en` ou `fr`, lot 18) : `LocaleProvider` l'applique au montage AVANT le choix mémorisé, et la mémorise à sa place. La page anglaise de la vitrine la pose sur chacun de ses liens vers la console. Une valeur inconnue ne dit rien |
| `web/lib/locale.ts` -> `langueInitiale`, `langueDuNavigateur` | LA règle de la langue à l'ouverture, pour ses DEUX lecteurs (`LocaleProvider` et `langue()` de `web/lib/http.ts`, qui traduit les messages d'erreur hors du contexte React) : l'adresse, puis le choix mémorisé, puis la langue du navigateur (français s'il est en français, anglais pour toute autre ; rien de dit, français). Celle du navigateur n'est jamais mémorisée. Lue sur `window.navigator`, jamais le `navigator` global, qui dit sous Node la langue de la machine des tests. 🔴 D'où `locale: 'fr-FR'` dans `web/playwright.config.ts` : sans lui, la suite e2e changerait de langue selon le système qui la fait tourner (`e2e/langue-navigateur.spec.ts` dit le reste). Un `?lang=` appliqué et mémorisé quitte l'adresse (`adresseSansLangue`) : resté, il contredirait une bascule ultérieure ; s'il n'a pas pu être mémorisé (stockage bloqué), il reste, seul porteur de la langue. Le premier rendu reste en français (pas d'écart d'hydratation), d'où un bref français avant l'anglais |
| `site/developpeurs/`, `site/en/developers/` | la page développeurs de la vitrine et sa jumelle anglaise (lot 18), HTML statique comme le reste de `site/`. 🔴 `tests/vitrine-developpeurs.test.ts` les tient égales au produit : les chiffres marqués `data-offre` (`DROITS.base`, `DROITS.pro`, `PRIX_PRO_HT_CENTIMES`, `PRIX_NUMERO_HT_CENTIMES`), les commandes du plugin (`COMMANDES_PLUGIN`, `COMMANDE_DEMARRAGE` et `SERVEUR_PLUGIN_MCP`, par `data-commande` et `data-serveur` ; plus aucun `claude mcp add` dans un bloc de code), les outils du terminal (`data-outil`, au catalogue MCP, sous leur nom, dans un ordre que le produit accepte : l'activation après la fiche et l'outil actif), la balise de la bulle (`baliseDuScript`, `CODE_RE`), l'exemple de code (`EXEMPLES_SDK.premierAppel`) et sa ligne d'installation (`VERSION_SDK`). C'est pour lui que `ci.yml` n'ignore plus `site/**` |
| `tests/vitrine-voie-email.test.ts` | la voie e-mail à chaque porte (Julien, 2026-10-27) : la page `/autoriser` offre Google, la création de l'espace par l'adresse e-mail et le mot de passe d'un compte existant, donc sur toute la vitrine et dans `llms.txt`, un bloc qui dit comment on entre (autoriser, continuer, créer son espace ou son compte, s'inscrire, se connecter, « compte Google ») en nommant Google nomme aussi l'autre porte, l'adresse e-mail ou le mot de passe. Les blocs : paragraphes, éléments de liste, titres, liens, boutons, résumés, libellés, étiquettes (`aria-label`, `title`, `alt`), descriptions et toutes les chaînes du JSON-LD, analysé. Les Google qui ne sont pas une façon d'entrer (Play, Analytics, les polices, Chrome, Agenda) sont écartés (`GOOGLE_HORS_SUJET`), et un tableau d'exemples tient ce que le détecteur attrape et ce qu'il laisse passer |
| `scripts/vitrine/boutique.ts`, `boutique-textes.ts` | les pages de nature `boutique` (Boutiques Shopify, `/solutions/shopify/`), écrites par `npm run vitrine:cas` : deux portes (Claude Code, la console), aucune référence client ; le film (`film` des textes, `site/films/<nom>`, `-en` et `-9x16`) dans une section « Le film » après le scénario, avec son `VideoObject`, et son affiche en image de partage (`og:image`) ; les chiffres d'offre lus dans `src/offres/offres.ts` ; puis le tunnel du numéro commun (`tunnel.ts`, ligne suivante), sa demande à coller parlant de la boutique. Le test `tests/vitrine-boutique.test.ts` tient ce que la page promet hors du tunnel |
| `scripts/vitrine/tunnel.ts`, `tunnel-textes.ts` | le tunnel du numéro WhatsApp (l'arbre de Julien du 2026-10-30), écrit une fois et posé sur le guide du centre d'aide en mode `guide` (`arbreDepuis` depuis `paiement`, une fin sans prix), et sur la page « Démarrer » (`/demarrer/`, `/en/get-started/`, générée par `npm run vitrine:cas`, `pagesDemarrer`), sur Boutiques Shopify et sur SaaS et app builders (`sectionTunnel`). Une carte pose les questions sous l'étape et sa jauge, dont le maximum est le plus long parcours de l'arbre (`profondeurTunnel`, `data-max`) ; une question répondue reste affichée, sa réponse en évidence (`.bt-voie-choix:has([aria-pressed="true"])`), la suivante vient dessous, et une autre réponse (ou sa carte entière) change le chemin : l'offre (quatre cartes, `voies`, en carrousel au bureau, la réponse de même rang sous chacune, `data-offre` ; l'essai du Pro en tête de sa carte, `badge`), en Pro le pilotage (`pilote` : « La console » mène à l'issue `console`, l'inscription en Pro et le pas-à-pas de la console, sans demande ; « Claude Code ou Codex » rejoint la suite), qui paie Meta (`paiement` : la carte chez Meta, seule ouverte, mène au compte ; le Crédit WhatsApp grisé, `grisee`, tant qu'il n'est pas en vente en ligne), le compte Meta Business (Oui : numéro API ; Non et « Je ne sais pas » : l'application, une note dit où vérifier), l'application WhatsApp Business (Oui : un numéro y fonctionne-t-il, `numero-application` ? Oui, est-ce celui-là, `meme-numero` ? Oui, l'issue `garder`. Sinon, et sans l'application : comment utiliser WhatsApp, deux cartes d'une ligne et leur bulle « Ce que ça change » (un `Lien` à `bulle`), posée à trois endroits, `deploiement` sans l'application (la choisir, c'est l'installer d'abord, sa `note`), `deploiement-application` sans numéro dedans, `deploiement-second` pour un 2e compte, deux au plus ; révision de Julien du 2026-11-17, lot 4. L'application mène à en fournir un, `fournir` ? Oui, l'issue `fourni-application`, un numéro de chez nous mis dans l'application, son code affiché sur la page de connexion ; Non, l'issue `installer`, un numéro à soi installé dans l'application ; les trois gardent l'application. L'API mène au numéro) : le sien, l'issue `api-mien`, son numéro seul relié en numéro API, sans proposer d'en fournir un, ou gardé dans WhatsApp Business s'il sert dans WhatsApp ; aucun, l'issue `fourni`, un numéro de chez nous relié par la fenêtre de Meta, le compte Meta Business créé en chemin. Avec un compte Meta Business, l'issue `api` garde ses deux choix. Chaque issue porte les boutons des deux offres, `site.js` ne laisse que ceux de l'offre choisie, et une issue qui fournit un numéro en dit le prix sous la formule choisie (`prix`, un paragraphe `data-pour` par formule, que `site/site.css` cache hors de la formule choisie : en Pro, l'essai, 3,50 € déduits de la première facture de formule Pro et non remboursés sans elle ; en Free, 3,50 € par mois, inclus en formule Pro ; en Pro, rien ne parle de la Free, Julien, 2026-11-17) : en Free trois étapes numérotées, presque sans texte (`.bt-etapes-fin`, Julien, 2026-11-09) : à chacune des deux premières, le logo de Claude Code puis celui de Codex (`.bt-assist`, `LOGOS_ASSISTANTS`, les couleurs des tuiles de la page SaaS) et, en face, ce qu'on y tape (`.bt-outil`) ; installer le plugin (`COMMANDES_PLUGIN` puis `COMMANDES_CODEX`, une commande par ligne, son pas-à-pas et `DEPOT_PLUGIN`), le relier à Messaging Me (badge « obligatoire » ; dans Claude Code `/mcp` puis `SERVEUR_PLUGIN_MCP` et Authenticate, deux choix dans ses listes, `.bt-choix` ; dans Codex `AUTORISATION_CODEX` ; puis les trois écrans de `/autoriser` dans un cadre de navigateur, `.bt-ecrans`, `site/img/demarrer/`, cités avec l'empreinte et les dimensions de leur fichier par `scripts/vitrine/images.ts`, qui sert aussi le centre d'aide ; au téléphone ils défilent de côté ; puis, sans Google, la page du lien reçu par e-mail, `relier.detour`, `autoriser-4` ; la ligne de Codex dit que « non vérifié » est normal, `relier.codexNote`), puis lancer la mise en service (`etapesFree.lancer`) : dans Claude Code, `COMMANDE_DEMARRAGE` et la demande à sa suite ; dans Codex, qui n'a pas nos commandes, la demande seule. Chaque commande passe par `commandeHtml` : échappée, et sécable après un `/`, un `@` ou un `:` (`<wbr>`), pour qu'un écran étroit ne la coupe pas au milieu d'un mot ; au téléphone (moins de 520 px), le numéro d'une étape se pose à côté de son titre. En Pro par l'assistant, les mêmes trois étapes, la demande de la formule Pro à l'étape 3 (`etapes(x, offre)`) ; le Pro par la console a son issue (`console`). En fin de tunnel, le focus va au titre de l'issue (`h3 tabindex="-1"`, `premierArret`, `site.js`), quelle que soit l'offre, et `.bt-chemins` n'est pas une région live : un lecteur d'écran annonce le titre et lit l'issue depuis le début, sans qu'une région live la relise en entier par-dessus. La demande se compose (`demandeDe`) du début propre à la page d'origine (`Origine` : générique, Shopify, SaaS) et à l'offre, de la phrase du numéro de l'issue, puis de la fin de la page ; seules les demandes parlent de la page, jamais les questions. Business et Entreprise (`offre` à la première question) mènent à une issue `contact` : la démo (`/contact/#formulaire`) et le contact, sans demande à coller. Les mots du guide se déplient un par un (`.bt-mot`), avec leurs liens (`MAGASINS` : Meta, App Store, Google Play). Un lien d'issue (`data-vers-chemin`) en montre une autre ; `?offre=free` ou `?offre=pro` répond à la première question à l'ouverture (les boutons de la page Tarifs), sans prendre le focus. Sans script, toutes les issues se lisent en liste. 🔴 Aucune voie ne fait seulement répondre (le numéro relié par code est retiré du tunnel) : `tests/vitrine-tunnel.test.ts` refuse « QR », « coexistence », « appareils liés », « boutique » dans les questions, toute mise en garde sur un numéro neuf (il passe en coexistence sans attendre, Julien, 2026-11-11), et exige l'arbre exact, les boutons et la demande de chaque issue, le bouton « Démarrer » de chaque en-tête et les offres de Tarifs. La page « Connecter WhatsApp » de la console en pose la formule dans le tunnel d'un espace neuf en Free (`QUESTION_OFFRE`, `CARTES_OFFRE`, `web/components/ChoixOffre.tsx`), puis les questions du numéro (`web/lib/questions-numero.ts` ; le numéro fourni mis dans l'application, le mode de lien `fourni_application`, retiré le 2026-11-12, est revenu le 2026-11-17 derrière « Souhaitez-vous qu'on vous fournisse un numéro ? », et la console retient alors la voie chez le serveur ; la console ajoute la bulle de « WhatsApp Business » au titre de la question de l'application, avec le logo de la vitrine copié dans `web/public/logos/`, les étapes à venir grisées sous le paiement du numéro fourni (`ETAPES_A_VENIR`), le prix du numéro fourni selon la formule (`PRIX_NUMERO_FOURNI`, égal à celui de la vitrine), et amène chaque nouvelle question à l'écran, le clic sur la carte chez Meta compris), la skill `mise-en-service` toutes : `tests/questions-numero-vitrine.test.ts` les tient égales à la vitrine, au mot près |
| `site/integrations/`, `site/img/logos/` | la page Intégrations (écrite à la main, sa jumelle anglaise générée) et le bandeau « Se branche à vos outils » de l'accueil, qui mène à ses cartes par leur ancre (`#shopify`...). 🔴 Shopify n'y figure qu'en COMPATIBILITÉ (Messaging Me n'est pas Partner) : `tests/vitrine-marque-shopify.test.ts` refuse, dans toute phrase d'un corps de page qui nomme Shopify, « partenaire », « officiel », « certifié » ou « Works with Shopify », et tout logo Shopify autre que `site/img/logos/shopify-noir.svg` (le monochrome du kit officiel) posé à moins de 80 px de large. La section « Messaging Me s'installe dans votre CRM » (`#dans-le-crm`) bascule entre ses onglets Dynamics 365 et Salesforce par des boutons radio (`:has()`, sans script) ; ses écrans (`site/img/integ-*.webp`, et leur `-en`) se rendent dans l'atelier, `~/engageme-motion/engageme-integrations-crm` (`node rendre.cjs <site/img>`), qui refuse une version anglaise gardant du français. L'icône de Dynamics 365 (`site/img/logos/dynamics-365.svg`) est celle que Microsoft Learn publie, à ne pas recadrer ni retoucher (ses conditions). |
| `scripts/vitrine/entete.ts`, `entete.<langue>.html`, `pied.<langue>.html` | l'en-tête et le pied de page de chaque page (`npm run vitrine:entete`, `tests/vitrine-entete.test.ts`), un menu en cascade de `<details>` imbriqués (Solutions : Fonctionnalités, Secteurs, Intégrations ; Ressources : la documentation développeurs, aux cinq adresses du bloc `dev-portes` de la page « Avec votre IA »), dont Secteurs et Intégrations se génèrent depuis le registre (`liensSecteurs`, `liensIntegrations`) et dont le groupe et le sous-groupe du burger qui portent la page active s'ouvrent (`ouvrirGroupesActifs` compte la profondeur des `details` : une recherche non gourmande s'arrêterait au premier sous-groupe), et la ligne « Retour sur messagingme.fr » (`RETOUR`, un repère `nav`, vers `/en/` depuis la vitrine anglaise), posée JUSTE APRÈS la barre collante pour qu'elle parte au défilement : une page dont la barre ne se ferme pas juste après l'en-tête est refusée |
| `src/http/livre-blanc-vitrine.ts` (`POST /vitrine/livre-blanc`) | le formulaire du livre blanc « Recruter sur WhatsApp » (spec `docs/superpowers/specs/2026-10-28-livre-blanc-education-design.md` ; source du PDF `docs/livre-blanc/whatsapp-education/`, `livre-blanc.html` et sa traduction `white-paper.html` (le même gabarit, ses visuels en `-en`), imprimées par `scripts/livre-blanc/imprimer.mjs`, qui ne pose la typographie française que sur une page `lang="fr"` ; chaque page « merci » mène au PDF de sa langue). Formulaire HTML natif et redirection 303, comme `/vitrine/contact` (lecteur partagé `routesDeFormulaire`). Chaque envoi est soumis au formulaire HubSpot de Messaging Me par le point d'envoi public de l'API Forms (`VITRINE_HUBSPOT_PORTAIL`, `VITRINE_HUBSPOT_FORMULAIRE_LIVRE_BLANC`) ; 🔴 ce formulaire porte TOUS les champs de `CHAMPS_HUBSPOT`, un champ absent de sa définition fait refuser la soumission. Le mobile est obligatoire et doit se lire en E.164 (sinon retour au formulaire). Case WhatsApp cochée : la fiche entre dans l'espace `VITRINE_ESPACE_LIVRE_BLANC` (SANDBOX) avec le tag `livre-blanc-education`, puis le consentement par l'écriture dédiée (trace `contact.optin`, source `vitrine:livre-blanc-education`), qui ne lève jamais un STOP ; aucune automation n'est émise. HubSpot en échec ou non configuré : le prospect part par courriel à `SUPPORT_TO`. 🔴 Le visiteur reçoit la page de son PDF dans tous les cas, plafond compris (vingt envois par adresse de Cloudflare en dix minutes, plus un filet global de deux cents) ; seul un formulaire invalide revient au formulaire. 🔴 La suite vit dans HubSpot, hors du dépôt : la propriété `recontact_whatsapp` (« true » ou « false », jamais absente) range le contact dans la liste « Livre blanc éducation : WhatsApp OK » ou « : e-mail seulement », et l'automatisation de la séquence « Livre blanc éducation » l'y inscrit deux jours après la soumission de CE formulaire ; renommer la propriété ou changer de formulaire vide les listes et coupe les relances sans aucune erreur |
| `site/en/` | la vitrine en anglais : une jumelle par page française (l'accueil, les six fonctionnalités, industries, tarifs, intégrations, développeurs, contact et son merci, la page que Shopify ouvre après l’installation de l’app (`shopify/installe/`) ; la 404, seule servie par Vercel pour toutes les adresses, porte les deux langues et `site.js` montre l'anglais sous `/en/`). Une image ou un film qui a sa version anglaise à côté (`<nom>-en.<ext>`, `<nom>-en-9x16.<ext>`) la prend sur les pages anglaises, et un test refuse le français quand l'anglais existe ; les films et les écrans anglais se fabriquent dans l'atelier (`~/engageme-motion`, son `CLAUDE.md`). 🔴 Les jumelles sont GÉNÉRÉES (sauf `en/developers/`) par `scripts/vitrine/anglais.ts` (`npm run vitrine:anglais`) : la page française passée aux dictionnaires de `scripts/vitrine/anglais/` (fragments entiers du plus long au plus court, puis extraits exacts), ses adresses vers leurs jumelles, puis l'en-tête et le pied de `entete.ts` ; la table `JUMELLES` y fait foi pour les paires. `tests/vitrine-anglais.test.ts` exige chaque page égale à sa génération, aucun français resté dans son corps (hors les noms de `FRANCAIS_VOULU`) et aucune entrée morte. Chaque paire se déclare par un bloc hreflang réciproque (`x-default` = le français) et le drapeau de chacune mène à SA jumelle. Les liens d'une page anglaise vers une page française portent `hreflang="fr"`, ceux vers la console `?lang=en`. 🔴 Une page anglaise vit un étage plus bas que sa source : tout chemin y commence par `/`, un chemin relatif viserait un fichier sous `/en/`. Le formulaire anglais poste `langue=en` : `POST /vitrine/contact` choisit alors les pages anglaises (`PAGES`, `src/http/contact-vitrine.ts`), toute autre valeur ou son absence renvoie en français ; `site.js` lit `<html lang>` pour ses messages. `tests/vitrine-langues.test.ts` tient les paires, les liens, les fichiers et le plan du site (exactement les pages sans `noindex`) |
| `site/confiance/` (jumelles `site/en/trust/`, dictionnaire `scripts/vitrine/anglais/confiance.json`) | le Centre de confiance : sécurité, RGPD, AI Act, sous-traitants. 🔴 Il décrit la production : un changement d’hébergement, de sous-traitant, de durée de conservation ou de mention d’IA s’y reporte (page française, dictionnaire, puis `npm run vitrine:anglais`). Il annonce trois choses en avance sur la production, par décision de Julien, tenues en tête de `todo.md`. Son conteneur est `confiance-page`, jamais `confiance` : c’est la classe du bandeau « Ils nous font confiance » de l’accueil, dont il hériterait les titres (préfixe `confiance-` pour tout le reste, bloc en fin de `site/site.css`) |
| `site/site.js`, bloc « Les cookies de la vitrine » | la bannière des cookies et les deux outils qu'elle gouverne, chacun derrière l'accord de SON usage (plan `docs/superpowers/plans/2026-11-06-ga4-vitrine.md`). La **mesure** : Google Analytics 4, propriété `G-F4KVJ1Z8MR`, celle de www.messagingme.fr ; ses cookies `_ga*` vivent sur `messagingme.fr`, donc un même visiteur sur www et app ; aucune fonction publicitaire (`ad_*` refusés, signaux Google coupés) ; trois événements : `clic_console` (paramètre `destination`), `contact_envoye` (page de remerciement), `interet_developpeur` (`geste` : `copie_commande` ou `github`), envoyés en `fetch` keepalive, qui survit au départ vers la console. La **publicité** : le pixel de Meta, `PageView` et `fbc`/`fbp` ajoutés au clic vers la console. « Tout refuser » et « Tout accepter » du même poids, « Personnaliser » une case par usage (décochée sans accord) ; le choix vit six mois dans `localStorage` (`mm-consentement`, `{ mesure, pub, le }`) ; un choix d'avant la mesure (`{ choix, le }`) vaut encore pour le pixel, et la bannière redemande. Retirer un accord donné ici efface les cookies de son usage (`_ga*`, ou `_fbp` et `_fbc`) ; un refus sans accord donné ici n'y touche pas (ils vivent sur messagingme.fr et peuvent venir de l'accord donné sur www). La bannière est bornée à la hauteur de l'écran et défile au-delà. 🔴 `tests/vitrine-cookies.test.ts` exécute le bloc sur un faux document (rien ne se charge sans l'accord de son usage) et refuse toute page qui chargerait Google ou Meta en direct. Les identifiants sont publics, écrits en dur (la vitrine n'a aucune variable) ; une CSP posée un jour sur la vitrine devra autoriser `www.googletagmanager.com`, `*.google-analytics.com`, `connect.facebook.net` et `www.facebook.com` |
| `web/lib/registre-vitrine.ts`, `scripts/vitrine/cas.ts` | le registre de la rubrique Solutions (cas, secteurs, page chapeau, boutiques) et le générateur de leurs pages, dont le GABARIT est la page `/developpeurs/` hors de son `<main>` (tête, jeu d'icônes, en-tête, pied : ce qu'on y ajoute se recopie dans les pages de cas, de solutions et du centre d'aide, qui s'en servent aussi ; une icône propre à la page va dans son `<main>`), dont la page `/solutions/` qui les regroupe toutes (`pagesSolutions` ; l'ancienne `/industries/` y est redirigée en 301 par `site/vercel.json`) (`npm run vitrine:cas`, textes dans `cas-textes.ts` et `secteurs-textes.ts` ; un cas porte les titres de son prix et de sa FAQ dans `titres`, un secteur sa FAQ balisée dans `faq`), de l'en-tête et du pied (`entete.ts`, `pied.*.html`). Le pied porte la phrase de définition de Messaging Me (`pied-definition`), identique au mot près à `Organization.description` de l'accueil et au résumé de tête de `site/llms.txt`, dans chaque langue : `tests/vitrine-seo.test.ts` compare les trois, refuse une description de page indexable au-delà de 160 caractères, exige qu'une FAQ balisée soit celle qui s'affiche, et que les prix du JSON-LD (`SoftwareApplication`, accueil et tarifs) valent `PRIX_PRO_HT_CENTIMES` ; il exige aussi chaque réponse de FAQ affichée égale à sa réponse balisée (toutes les pages sauf les deux pages développeurs, qui affichent une adresse sans `https://`), et, sur l'accueil, chaque chiffre marqué `data-offre` égal au code. `enLigne` passe à `true` dans le commit qui pose les pages, et l'ordre du registre fait celui du menu Solutions ; une entrée `attente` produit une page d'attente en `noindex`, hors du plan du site et de `llms.txt`, jusqu'à son contenu (`TEXTES_ATTENTE`). `tests/vitrine-cas.test.ts` exige chaque page égale à sa génération et chaque nom cité réel (outil MCP, route du contrat, événement). La classe `.bande-claire` (`site/site.css`) pose la section blanche entre deux biais ; le code et le terminal y gardent leurs jetons sombres. La page « Deep HubSpot integration » (`/solutions/deep-hubspot-integration/`) est HORS registre, écrite à la main (film, comparatif du canal natif de HubSpot, vraies captures du portail de démonstration) : le menu Solutions, la page Solutions, `llms.txt` et `tests/registre-vitrine.test.ts` la lisent dans `scripts/vitrine/hubspot-textes.ts`, et `anglais.ts` la traduit malgré la règle des pages `/solutions/` (exception dans `hors`, dictionnaire `anglais/deep-hubspot.json`) |
| `src/aide/structure.ts` | la grammaire d'une fiche d'aide : le chapeau (premier paragraphe), les étapes `**N. Titre.**` (numérotées sans trou, une tête puis un détail), les encadrés `**Bon à savoir.**` (`**Good to know.**`), les intertitres `## ` ; en ligne, seul le gras. `erreursDeStructure` refuse le reste (accent grave, lien, italique, liste numérotée, chapeau et tête trop longs). Le bot (`decouperFiche`) et le centre d'aide lisent la même structure |
| `scripts/vitrine/aide.ts`, `aide-pages.ts`, `aide-claude-textes.ts`, `depannage-textes.ts`, `aide-sources-textes.ts` | le générateur du centre d'aide public (`npm run vitrine:aide`) : l'accueil et une page par fiche publique sous `/aide/` et `/en/help/` (rubrique, rang, une fiche dans deux rubriques par `rubrique: a, b` et `rang: x, y`, la première servant au fil d'Ariane, les rubriques dans `RUBRIQUES` de `src/aide/fiches.ts`, que le bot ne lit pas ; les pages Claude Code de démarrage rangées par `demarrer`, sans copie ; le guide du numéro, le tunnel en mode `guide`, et le dépannage, chaque remède tiré d'une constante du produit, au format `.dev-faq` et filtré par `site.js` ; les pages composées de sources (« Payer Meta », « Les modèles WhatsApp »), chaque section citant la FAQ du plugin ou une constante du produit (un passage seulement par `faqPassage`, et qui paie Meta toujours par `CE_QUI_EST_FACTURE`, jamais par la réponse « que facture Meta » de la FAQ), finie au besoin par un lien vers une fiche, une autre de ces pages ou une adresse ; l'accueil déclare en `hasPart` toutes les pages qu'il range, offre, prérequis, page « Comment faire » d'un écran, film, geste faisable aussi depuis Claude Code par `claude_code: oui`, qui met en premier le bouton du plugin et dit « gratuit depuis Claude Code, Pro dans la console » : l'en-tête de la fiche, lu par `publicationDe` ; le libellé de chaque bouton, `bouton_claude` et `bouton_console`, dans l'en-tête de CHAQUE langue, et `ancre_console` pour mener à une carte de l'écran, lus par `pagesDuCentre` ; `description`, dans l'en-tête de chaque langue, remplace le chapeau comme description de la page quand il dépasse 160 caractères ; le bot ne la lit pas, elle ne demande pas d'`aide:charger`), les pages « Depuis Claude Code » sous `/developpeurs/` (un geste faisable par les deux voies a DEUX pages, la fiche de la console et une page de `aide-claude-textes.ts`, jamais une fiche qui mêle les deux ; outils cités vérifiés contre le catalogue MCP, mention Pro quand un outil est fermé en Free ; ce qu'on tape avec Codex à côté, `codex` ; des questions de la FAQ du plugin reprises telles quelles, `faq`), le plan du site, la section « ## Aide » de `llms.txt`, et `web/lib/aide-pages.ts` (écran de la console vers page). La voie : un lien d'une rubrique « Démarrer » porte `?ou=claude` ou `?ou=console` (`avecVoie`) ; ce qui ne sert qu'une voie porte `data-voie` (les boutons d'une fiche `claude_code: oui`, la fin du guide du numéro dans `tunnel.ts`), `site.js` pose `html[data-ou]` et `site.css` masque l'autre voie ; une page rangée dans les deux « Démarrer » a deux liens de rubrique dans son fil d'Ariane, celui de la voie seul affiché (`filAide`) ; sans voie, tout se lit. Une étape d'une seule voie s'écrit `**N. [console] Titre.**` ou `**N. [claude] Titre.**` dans la fiche (`src/aide/structure.ts`, deux variantes d'une étape portent le même numéro) : la page lui donne `data-voie`, la variante console a son ancre et sa capture `etape-N-console[-en].webp` (`web/e2e/captures/parcours-console.capture.ts`), le HowTo ne garde que la voie Claude, et `video_voie: claude` dans l'en-tête réserve le film à sa voie. Le guide du numéro et le dépannage prennent le gabarit des fiches (`teteAide`, bande claire, menu du centre) ; la barre de l'accueil groupe ses sections (`GROUPES_ACCUEIL`) et chacune déplie ses guides (`site.js`). Une image ou un film y porte un `?v=` égal à l'empreinte de son fichier. Le film d'une page : `video: oui` dans l'en-tête de sa fiche, sa date et la durée de chaque langue dans `aide-films.ts` (le test lit la vraie durée dans le MP4 et refuse une piste son), fabriqué dans l'atelier `~/engageme-motion/engageme-aide` depuis les captures et les boîtes que mesure le scénario de capture. 🔴 `tests/vitrine-aide.test.ts` exige chaque sortie égale à sa génération |
| `web/e2e/captures/`, `scripts/aide/captures-webp.mjs` | les captures des étapes : la vraie console servie comme pour les e2e, des données inventées (`donnees-demo.ts`, l'offre dans `offre-demo.ts`, sans import, que le test de la racine confronte à `src/offres`), FR et EN, converties en `.webp` sous `site/img/aide/`. Lancées à la main par `npm run aide:captures`, jamais en CI (`*.capture.ts`). Un scénario qui ne sert pas une fiche range ses captures ailleurs (`AILLEURS` du script) : `demarrer-autoriser`, les trois écrans de `/autoriser` de l'étape 2 du tunnel « Démarrer », sous `site/img/demarrer/autoriser-<n>[-en].webp`, chacun pris en deçà de la bordure de son encadré. La fenêtre de Meta y est sa forme générique (`fenetre-meta.ts`). ⚠️ Le banc RÉUTILISE tout serveur déjà sur le port 3000 (`reuseExistingServer`) : celui d'une autre session serait capturé sans erreur ; vérifier le port avant, sinon une configuration locale sur un port libre. Une capture d'un écran de Paramètres simule aussi les cartes voisines (sinon l'une affiche « la lecture a échoué »). Les fiches par bloc du constructeur passent `fleche` à `capturer` : un cadre et une flèche posés dans la page APRÈS le défilement, et la photo cadrée en 16:10 autour d'eux (640 x 400 au moins), le scénario capturant en `deviceScaleFactor: 2` ; le `.json` porte alors `cadre`, l'origine de la photo dans la fenêtre. Leur écran est un constructeur simulé, `editeur-demo.ts` (`simulerEditeur` : le graphe posé et les réponses de l'API ; `etapeFlechee` : une étape fléchée), que chaque scénario importe : un scénario de capture n'en importe jamais un autre, Playwright le refuse |
| `web/lib/comment-faire.ts`, `web/components/LienCommentFaire.tsx` | le lien « Comment faire » de la barre du haut : la page du centre d'aide de l'écran courant (clé de `nav.ts`), dans la langue de la console, nouvel onglet ; rien sur un écran sans page |
| `web/lib/exemples-code.ts` | le code que la doc montre et qu'un test compile contre `sdk/src` (`tests/doc-exemples-compiles.test.ts`) : les exemples de la page SDK et la recette Next.js, plus la version du SDK que la doc fait installer (`VERSION_SDK`, tenue égale à `sdk/package.json` par `tests/sdk-contrat.test.ts`) |
| `src/api/refus-meta.ts` -> `classerErreurMeta` | ce qu'une erreur de Meta veut dire pour un appelant de l'API : jeton refusé (409 `meta_auth_failed`), limite ou panne passagère (429 `rate_limited` et son délai), tout autre refus (422 `meta_rejected` et `metaCode`). Lu par le gestionnaire commun de `/v1`, la création et la lecture d'un modèle, l'envoi d'un message : la même cause porte le même code partout |
| `web/lib/api-champs.ts` | les tableaux de champs de chaque corps de requête, les cibles d'un envoi et les sources de `params`. 🔴 `tests/api-champs-parite.test.ts` les tient égaux aux schémas zod des routes, dans les deux sens : clés, obligation dérivée du schéma, type, valeurs d'énumération, clés refusées, et sort d'une clé inconnue. `params` est éprouvé par `validateParamMapping`. ⚠️ Aucun code d'erreur dans ses textes : un code se cite par `<Code>` |
| `web/lib/api-doc-endpoints.ts` | l'index des douze endpoints, source unique de l'index de l'Accueil de la doc, du « Sur cette page », de l'en-tête de chaque route et du tableau des droits. 🔴 `tests/api-doc-endpoints.test.ts` monte l'entrée `v1` du registre du serveur et compare méthodes, chemins et droits dans les deux sens |
| `web/components/doc-api/` | `CadreDoc` : le cadre de chaque page de doc ; il décide console ou public une fois pour toutes, porte la navigation et suit l'ancre après le rendu. `elements.tsx` : titre, route avec badge de méthode, bloc avec Copier, encadrés, lien typé vers une ancre déclarée, et `ADRESSE_API`, dérivée de `BASE`, définie ici seulement ; `Route` prend la clé d'un endpoint ; `Champs`, `Erreurs` et `Refus` lisent le statut d'un code dans la table (`statutDe`), jamais écrit à la main |
| `web/lib/intentions.ts` | 🔴 les libellés des intentions d'une conversation analysée, et leurs comptes dans l'ordre d'affichage (fixe, `autre` en dernier), pour la carte du Performance Lab ET l'Analyse des conversations. La liste est `INTENTS`, partagée avec le serveur (`web/lib/partage/analyse.ts`) ; un libellé par valeur est exigé par `tests/intentions-parite.test.ts` (à la racine : seul `ci.yml` tourne quand `src/` change). Une intention absente d'une API plus ancienne vaut zéro (`comptesParIntention`) |
| `web/lib/erreurs-livraison.ts` | l'ORIGINE d'une ligne du journal des erreurs de livraison, en mots (canal et provenance d'un message libre non délivré), et l'export CSV de ce journal : les mêmes mots à l'écran et dans l'export |
| `web/lib/partage/chemin-json.ts` | la grammaire unique des chemins JSON (webhook entrant et bloc « Extraire du JSON ») ; un index négatif (`[-1]`) compte depuis la fin. La console construit les chemins de l'arbre avec elle, le serveur valide et relit les mêmes chemins. `web/lib/chemin-json.ts` garde l'arbre d'affichage ; `src/webhook-entrant/chemin.ts` garde la conversion en valeur de champ. Une clé inadressable ou un chemin de plus de 300 caractères reste visible, mais ne peut pas être attaché |
| `web/lib/contact-filters.ts` | la reprise des filtres d'un brouillon et leur sérialisation dans l'adresse ; le contrat vit dans `web/lib/partage/contact-filters.ts` |
| `web/lib/selection-contacts.ts` | la sélection de contacts commune au mini-CRM et aux campagnes : lignes choisies, ou tout le résultat filtré moins les exclusions, le comptage et la cible d'une action en masse. 🔴 `basculerLignesAffichees` n'agit que sur les lignes de la PAGE affichée, dans les DEUX modes : en liste elle ajoute ou retire ces ids, en « tout ce qui correspond » elle les ajoute aux exclusions ou les en retire, sans jamais vider le reste. Les deux écrans paginent, et un en-tête qui viderait tout ferait perdre les pages déjà réglées |
| `web/components/Pagination.tsx` | le pied de liste des contacts, UNIQUE dans la console : taille de page (20, 50 ou 100), « 1 à 20 sur 412 », les deux pas. Le mini-CRM et l'audience d'une campagne l'affichent tous les deux ; une seconde pagination recopiée donnerait deux échelles le jour où l'une gagne une taille. ⚠️ Son réglage `nommerLesPages` nomme les pas « Page d'avant » et « Page d'après » dans l'assistant de campagne, qui porte déjà un bouton « Suivant » changeant d'étape : deux commandes voisines dont l'une contient le nom de l'autre sont une erreur de clic, et une ambiguïté stricte pour une recherche par rôle |
| `web/lib/risque.ts` | le risque de désengagement à l'écran : badges des niveaux, libellés des raisons en deux langues, choix du filtre, et `risqueLu`, qui lit le champ venu du réseau et rend `null` (« pas encore calculé ») pour un champ absent, nul ou illisible, jamais un niveau inventé |
| `web/lib/rcs.ts` | déduire le format d'un message RCS de sa saisie, miroir de `rcsOutboundOf` |
| `web/lib/rcs-carrousel.ts` | le carrousel RCS côté écran (brouillon, message envoyable, manques carte par carte) et la relecture STRICTE d'un carrousel copié dans un brouillon de campagne : mal formé, il est jeté. Tenu contre `rcsOutboundSchema` par `tests/web-rcs-carrousel.test.ts` |
| `web/components/Field.tsx` | le libellé de champ des formulaires de contenu (templates, messages RCS). Hors de `TemplateForm` pour ne pas embarquer ce module lourd |
| `web/components/ChampSortie.tsx` | le champ de texte enregistré à la sortie (`onBlur`), seul ou multiligne : les réglages d'un agent IA et ceux d'un outil |
| `web/components/CadreSansCompte.tsx` | le cadre des pages ouvertes sans session (langue, marque, titre et sous-titre) : `etroite` pour un formulaire d'accès, `formulaire` pour un guide pas à pas. Pas celui des documentations publiques (`CadrePublic`) |
| `web/lib/use-chargement.ts` -> `useChargement` | le chargement d'un écran de liste : l'erreur remise à zéro, la phrase de `erreurDeChargement`, l'attente du premier chargement, le chargement au montage. `charger` pose ses données et doit être stable |
| `web/lib/fil-synchro.ts` -> `tourDuFil` | 🔴 la synchronisation du fil de l'Inbox, sans React : l'ajout dédoublonné ou le remplacement, le curseur du delta, le « lu », la reprise du fil entier quand la langue de lecture change ou que la traduction redevient possible. La page garde la requête en vol (la garde qui empêche de payer une traduction en boucle), l'annulation et le minuteur |
| `web/components/RcsPhoneFrame.tsx` | le cadre de téléphone des aperçus RCS, pendant de `PhoneFrame` (nom de marque de l'agent, une requête par espace) |
| `web/lib/flow-mapping.ts` | la cible d'un champ de formulaire, avec la sentinelle `@profile_name` |
| `web/lib/inbox-rangement.ts` | les gestes de rangement de l'Inbox : leurs libellés, les destinations qu'une SÉLECTION peut prendre selon le dossier, et l'état que pose un geste réussi sur la conversation ouverte (`apresRangement`, ses pastilles d'en-tête `pastillesStatut`), qui ne suit pas la liste quand elle en sort |
| `web/lib/partage/rangement-formulaire.ts` | le rangement d'un bloc Formulaire (`rangementDuBloc`, `valeurEnTexte`), lu par le panneau et par le webhook |
| `web/lib/partage/stops-gardes.ts` -> `quiLeveUnStop` | qui lève un STOP, en une phrase : l'avertissement et le compte de l'action en masse de la console (`web/lib/stops-gardes.ts`, qui la réexporte) et la page du oui d'un consentement posé en masse depuis Claude ; partagée, donc copiée dans l'image de l'API, jamais recopiée |
| `web/lib/inbox-detail.ts` | le panneau Détail de l'Inbox : la validation de sa réponse (`lireDetail`, une réponse mal formée replie le panneau), les phrases de la frise, et son repli retenu par navigateur (dans un try/catch) |
| `web/components/VariableBodyEditor.tsx` | l'éditeur à chips, partagé par les variables Meta (positionnelles) et RCS (nommées) |
| `web/lib/session.ts` -> `pageDArrivee` | où atterrit un compte après connexion, selon son rôle |
| `web/lib/session.ts` -> `arriveeDUnNouvelEspace`, `veutLePro` | où arrive un espace qui vient de naître, par `/signup` comme par le bouton Google : le tunnel de la Free, sauf venu du choix du Pro (`?offre=pro`, l'issue « La console » du guide du numéro de la vitrine), qui mène à la souscription du Pro (`/offre?fonction=console&suite=demarrer`), dans le tunnel : la page de l'offre garde la suite dans l'onglet (`CLE_SUITE`), et le retour de Stripe ramène à la connexion du numéro (`suiteApresPro`, `web/lib/demarrer.ts`) ; la formule choisie au premier écran se garde par espace (`CLE_FORMULE`, `<espace>:free` ou `<espace>:pro`) ; une destination fixe, l'adresse ne fait voyager qu'un drapeau ; une demande d'autorisation de Claude (`?demande=`) passe avant |
| `web/lib/http.ts` -> `messageDErreur` | le texte d'une réponse en échec : la raison écrite par le serveur, sinon, pour un 5xx, une phrase traduite qui garde le statut |
| `src/agent/devise.ts` | LES DEUX SENS de la conversion dollars/micro-euros : le coût d'un appel, et le plafond d'une clé du Gateway |
| `src/agent/llm/cles-gateway.ts` | les deux appels Vercel du provisionnement, qui n'ont ni le même hôte ni la même authentification |

⚠️ **Une règle PURE ne se recopie plus de part et d'autre de la frontière : elle va dans `web/lib/partage/`.** Un
miroir front/serveur qui reste (règle liée à `zod` ou à la base, logique qui entraînerait le serveur) n'est pas une
copie tolérée, c'est un contrat gardé par un test de parité, qui compare les DEUX implémentations sur une table de
cas contenant une valeur INCONNUE.

⚠️ **Un DTO recopié de part et d'autre de cette frontière** (`ConsommationAgent`, `ModeleProposable`) est la
convention du dépôt pour une forme simple. Renommer un champ d'un seul côté ne casse aucun compilateur, ça
vide la valeur à l'écran : les deux se relisent ensemble.

---

## 14. Gouvernance documentaire

### Quel document pour quelle information

Une livraison ne « met pas à jour tous les fichiers ». Elle choisit selon la NATURE de l'information :

| Ce qui a changé | Le fichier |
|---|---|
| le comportement vu par l'utilisateur | `features.md` |
| l'architecture, un invariant, le modèle de données, l'exploitation | **ce manuel** |
| la procédure de mise en production | `DEPLOY.md` |
| le travail encore en cours | `wip.md` |
| une limite ou un travail futur confirmé | `todo.md` |
| le récit d'une livraison, une mesure ponctuelle, un incident | `docs/JOURNAL-TECHNIQUE.md` |
| les commandes, les règles de travail | `CLAUDE.md` |
| le vocabulaire du domaine (définitions, sans code ni chemin) | `GLOSSARY.md` |

### 🔴 Ce qui n'entre PAS dans ce manuel

- **Un compteur calculable.** Nombre de files, de tests, de migrations, de routes : tous ont été faux ici.
  Écrire « chaque file de `BASE_QUEUES` et sa DLQ » est plus robuste ET tout aussi compréhensible.
- **Un titre `DÉPLOYÉ`, `LIVRÉ`, `PROCHAINE ÉTAPE`, `EN ATTENTE` ou `RESTE À FAIRE`.** Ces contenus vont au
  journal, au WIP ou au backlog. Un manuel qui date ses sections devient une archive.
- **Le récit d'un bug.** L'INVARIANT durable qu'il a révélé reste ici, en une formulation courte ; sa
  découverte va au journal.
- **Un détail de `DEPLOY.md`.** Le manuel dit ce qui se DÉCIDE, le runbook dit ce qui s'EXÉCUTE.

### Avant de fusionner

1. **Quelle ancienne vérité ce changement invalide-t-il ?** C'est la bonne question, pas « ai-je ajouté une
   note ? ». Le commit qui a précédé l'audit du 2026-09-08 modifiait une phrase sur les compteurs de l'Inbox
   et laissait périmés ceux des files, des migrations et des tests.
2. **Cette affirmation décrit-elle le dépôt, la production, ou un travail non déployé ?** Le dire.
3. **Le « reste à faire » n'existe-t-il qu'une fois, dans `todo.md` ?**
4. **Les liens pointent-ils sur quelque chose ?**

### Le patron d'une section de domaine

Toutes n'ont pas besoin de tous les champs, mais ce patron évite le récit chronologique :

```md
### Nom du domaine
Responsabilité : ce qu'il fait, et ce qu'il ne fait pas.
Points d'entrée : backend, front, worker, tests principaux.
Données et invariants : tables possédées, portée tenant, règles à ne pas casser.
Flux : déroulé nominal et effets externes.
Pannes : retries, idempotence, DLQ, diagnostic.
Limites : liens vers todo.md.
```
