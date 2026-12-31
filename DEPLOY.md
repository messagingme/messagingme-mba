# Déploiement : la production chez Scaleway (depuis le 2026-10-26), et l'ancien VPS

🔴 **LA PRODUCTION TOURNE CHEZ SCALEWAY DEPUIS LE 2026-10-26 À 19 H 08** (Amsterdam, `nl-ams`) : le conteneur
serverless `mba-api` derrière Cloudflare (`api.messagingme.app` en CNAME vers lui, la règle « Jeton d'origine api »
pose son jeton d'accès), les workers et `mba-application` sur la machine `mm-workers`, la base `mm-prod-db` (base
`rdb`, adresse privée seule). On déploie par le workflow (section « Scaleway », plus bas), et les gestes d'après sont
la fumée et les fiches OAuth ; depuis le 2026-11-24, le workflow charge lui-même les fiches d'aide de la version
déployée (étape « Charger les fiches d'aide de cette version »).
- **Lire la production** : jamais d'un poste, dont le `DATABASE_URL` est l'ANCIENNE base (Supabase). Par la machine,
  avec l'image en service : `ssh -J bastion@<ip de la passerelle>:61000 root@<ip privée> "docker run --rm --env-file
  /opt/messagingme/.env.prod rg.nl-ams.scw.cloud/messagingme/mba:<sha> npm run migrations"`. Les journaux des workers
  se lisent sur la machine (`docker logs`), ceux de l'API dans Cockpit, la console de Scaleway.
- **Changer un secret** : Julien, dans le conteneur (variables secrètes, console de Scaleway) ET dans
  `/opt/messagingme/.env.prod` de la machine, puis les workers redémarrés : les deux partagent `ENCRYPTION_KEY` et
  `AUTH_SECRET`, et une différence casse le déchiffrement ou les sessions.
- **La page de réservation de l'équipe** (`CSM_LIEN_RENDEZ_VOUS`, CSM de la console, 4.6 a) : une adresse https
  (`https://hote/chemin`, ou la racine d'un domaine), 500 caractères au plus, posée par
  Julien sur le conteneur `mba-api` SEULEMENT (seule l'API la lit ; jamais dans le dépôt, qui est public). Vide, le
  panneau ne montre pas le bouton de rendez-vous sous une demande au Support, et l'équipe en propose un en réponse.
  Une adresse qui n'est pas en https est ignorée (aucun bouton) et le journal de l'API le dit au démarrage
  (`csm_lien_rendez_vous_ignore`) ; elle ne bloque jamais le démarrage. Changée ou retirée, les boutons déjà montrés
  suivent : le panneau relit l'adresse du moment.
- **Les devis des pages de proposition** (`/ops`, onglet « Pages devis ») : `PENNYLANE_TOKEN`, le jeton de l'API de notre
  comptabilité, et `PROPOSITIONS_CODE_EQUIPE`, le code que l'équipe tape sur la page d'un client pour générer un devis. Posés
  par Julien sur le conteneur `mba-api` SEULEMENT, en variables secrètes (seule l'API les lit). Il faut les deux : sinon les
  pages marchent, et disent que les devis ne sont pas encore configurés. 🔴 Le jeton lit et écrit tous nos devis et nos
  clients : révoqué ou changé chez Pennylane, il se change ici dans le même geste, sinon aucun devis ne suit plus sa page.
- **La preuve du domaine pour l'annuaire de plugins d'OpenAI** (`OPENAI_APPS_CHALLENGE`) : le jeton que donne le portail
  `platform.openai.com/plugins` (MCPs, Connect), posé par Julien sur le conteneur `mba-api` SEULEMENT, en clair (il est
  public : `GET /.well-known/openai-apps-challenge` le rend seul, en texte brut). Vide, la route n'existe pas (404).
  Le dossier : `docs/OPENAI-ANNUAIRE-PLUGINS-2026-12-15.md`.
- **Le savoir-faire du CSM pour toute IA** (`get_playbook` sur `/mcp`, `src/mcp/guide.ts`) : ouvert aux espaces de `MCP_EVENEMENTS_ESPACES`
  (ci-dessous), et à eux seuls. Aucune variable de plus : son ouverture à tous sera un changement de code, pas de réglage.
- **Une IA prévenue à chaque message reçu** (`events/*` sur `/mcp`, `src/mcp/evenements.ts`) : `MCP_EVENEMENTS_ESPACES`, les identifiants des
  espaces ouverts, séparés par des virgules, posé par Julien sur le conteneur `mba-api` SEULEMENT. Vide : fermé à tous, et `/mcp` n'en dit
  rien. Un identifiant illisible empêche l'API de démarrer. L'espace doit aussi avoir une offre qui l'inclut (`limites.abonnementsIa`, à partir
  du Pro). **Refermer** : retirer l'espace empêche de s'abonner, de renouveler et de résilier ; ses abonnements en place s'éteignent à leur
  échéance (une semaine par défaut, trente jours au plus). 🔴 **Tout couper tout de suite, et AVANT de revenir à une image d'avant** (elle ne
  connaît pas la colonne, et servirait ces lignes comme des adresses de webhook) : vider la variable D'ABORD, sinon le prochain renouvellement
  les remet, puis `delete from adresses_evenements where ia_evenement is not null`.
- **Le Live Chat** (`src/chat-site/`) : trois réglages, posés par Julien sur le conteneur `mba-api` SEULEMENT (l'API seule
  les lit), dans cet ordre :
  1. chez Cloudflare (Turnstile, le widget qui sert déjà l'inscription, « Settings », « Hostname Management »), l'adresse de l'API
     (`api.messagingme.app`) ajoutée. Rien à faire si `messagingme.app` y est : un domaine couvre ses sous-domaines. L'espace d'une
     agence sert son panneau sur l'API au nom neutre : ce domaine-là s'y ajoute avant de lui ouvrir le Live Chat ;
  2. `TURNSTILE_SITE_KEY`, la clé PUBLIQUE de ce widget (la même que `NEXT_PUBLIC_TURNSTILE_SITE_KEY` dans Vercel). 🔴 Posée avant
     le premier geste, le défi échoue chez chaque visiteur : personne n'écrit. Absente alors qu'un espace est ouvert, le démarrage
     écrit `chat_site_sans_defi` et seuls les plafonds tiennent ;
  3. `CHAT_SITE_ESPACES`, les identifiants des espaces ouverts, séparés par des virgules. Vide : fermé à tous. Un identifiant illisible
     empêche l'API de démarrer. C'est aussi par là, et par là seulement, qu'un espace SANS numéro WhatsApp a le Live Chat : il s'ajoute
     au nôtre à la demande, jamais par l'inscription (Julien, 2026-12-24).
  **Refermer** : retirer l'espace de la liste. Sa bulle repasse sur WhatsApp en deux minutes, ses panneaux ouverts disent « indisponible »,
  ses conversations restent dans l'Inbox. **Revenir à une image d'avant** : la même chose pour les bulles ; les messages déjà en file
  attendent (`chat-site-entrant`), le worker d'avant ne les lit pas.
  **Les fichiers des visiteurs** n'ont rien à poser : ils vivent dans le bucket privé des PDF de HubSpot, sept jours, 500 Mo par espace.
  `CHAT_SITE_FICHIERS_MO=0` retire le trombone sans fermer le chat.
  **L'euro offert à son ouverture** n'a rien à poser non plus : vingt espaces par jour au plus, et une alerte Telegram à la vingtième offre.
  `CREDIT_OFFERT_CHAT_PAR_JOUR=0` (conteneur) l'éteint sans toucher au crédit du numéro.
  **Une image d'avant la 0381** enverrait à Meta notre identifiant d'un formulaire né sans WhatsApp : Meta le refuse, celui-là et lui seul.
- **Les conversions de nos publicités** (pixel, lot 2, `src/pub/`), allumées : `META_PIXEL_ID` (public,
  `430064039366684`) et `META_CAPI_TOKEN` vivent dans `/opt/messagingme/.env.prod` SEULEMENT (seuls les workers
  envoient ; l'API réserve sans elles). Un seul des deux : éteint, sans refus au démarrage. 🔴 `META_CAPI_TOKEN` est une
  COPIE de `META_ACCESS_TOKEN` (l'utilisateur système, mesuré avec `ads_management` et l'accès au pixel) : qui change
  l'un change l'autre dans le même geste, sinon les conversions partent avec un jeton mort et finissent en échec.
- **Revenir au VPS n'est plus possible depuis le 2026-11-03** : ses conteneurs, ses images et son dossier y sont effacés
  (`todo.md`, « Après la bascule Scaleway »). Revenir en arrière, c'est redéployer un commit d'avant par le workflow
  (« Déployer, et revenir en arrière », plus bas).

Tout ce qui suit sur le VPS décrit l'ANCIEN hébergement, pour l'histoire. Ses fichiers (`docker-compose.yml` à la racine,
les scripts de sauvegarde et de restauration) ont quitté le dépôt le 2026-12-25 : ils se relisent dans git, au commit
`908ca4098`.

Quatre conteneurs sur le réseau `mcp-robot_default` : `mba-api` (Fastify :8095), DEUX workers pg-boss
(`mba-worker` au rôle `principal`, `mba-worker-analyse` au rôle `analyse`, depuis le 2026-10-03) et `mba-web`
(Next.js :3000, l'ANCIENNE console). NPM sert l'API sous `api.messagingme.app` (CORS en liste blanche, `CORS_ORIGINS`),
et `mba.messagingme.app` par un routage par CHEMIN : `/api/backend/*` vers `mba-api` (préfixe retiré), `/r/`, `/m/`
et `/mcp` vers `mba-api`, le reste vers `mba-web` ; c'est ce qui garde vivantes les adresses déjà distribuées et le
webhook de Meta. La console (`console.messagingme.app`) et la vitrine (`app.messagingme.fr`) sont sur Vercel et
se déploient au `git push` : ce document ne les concerne pas (`CLAUDE.md`, section Déploiement).

🔴 **`$VPS` N'EST PAS UNE VARIABLE D'ENVIRONNEMENT, C'EST UNE CAVITÉ VOLONTAIRE.** L'adresse IP du VPS ne
figure plus dans ce dépôt : elle vit dans le `CLAUDE.md` global du poste, hors dépôt. Raison, et elle est
concrète : les noms qui mènent à ce serveur (`api.` et `mba.messagingme.app`) sont **proxifiés par
Cloudflare** (la console `console.` ne l'est pas, elle est servie en direct par Vercel), ce qui masque l'adresse
d'ORIGINE. La publier annulerait ce masquage, et permettrait de frapper le serveur en direct, donc de
contourner d'un coup le WAF, la protection anti-déni de service et les règles de Cloudflare. Un dépôt privé
peut redevenir public (c'est arrivé le 2026-09-15) ; une adresse d'origine publiée, elle, ne se reprend pas.

⚠️ **ELLE RESTE DANS L'HISTORIQUE GIT**, ce nettoyage ne porte que sur l'état courant. La parade DURABLE
n'est pas documentaire, elle est côté serveur, et elle est posée depuis le 2026-09-21 :

🔴 **`api.` ET `mba.messagingme.app` N'ACCEPTENT QUE CE QUI ARRIVE PAR CLOUDFLARE.** Deux fichiers
personnalisés de NPM, que NPM ne réécrit jamais : `/data/nginx/custom/http_top.conf` (la liste des plages
de Cloudflare, et la table des hôtes visés) et `/data/nginx/custom/server_proxy.conf` (la ligne de refus).
Un appel direct sur l'IP est fermé sans réponse (`444`). Posé pour ces deux hôtes le 2026-09-21, le filtre
couvre depuis le 2026-10-10 tous les hôtes du VPS qui passent par Cloudflare ; la liste vit dans le fichier,
pas ici (dépôt public).
- 🔴 **Le filtre lit `$realip_remote_addr`, JAMAIS `$remote_addr`.** NPM réécrit `$remote_addr` avec
  l'en-tête `X-Real-IP` (`nginx.conf`), que n'importe qui peut envoyer à travers Cloudflare : un filtre
  posé dessus bloquerait de vrais utilisateurs et se laisserait tromper. Vérifié : un appel direct portant
  un `X-Real-IP` d'une plage Cloudflare est bien refusé.
- ⚠️ **`server_proxy.conf` est inclus dans TOUS les hôtes du VPS**, d'où la table qui restreint l'effet aux
  hôtes listés. Un nouvel hôte derrière Cloudflare s'y ajoute, sinon il reste joignable en direct. Y ajouter quelque chose pour un autre projet se fait À LA SUITE, jamais en écrasant le fichier.
- ⚠️ **En HTTP simple (port 80), l'appel direct reçoit encore un `301` vers l'adresse HTTPS**, parce que la
  redirection de NPM passe avant notre ligne. Rien n'atteint l'application par là, et la redirection renvoie
  vers Cloudflare.
- ⚠️ **Diagnostic d'un 502 inchangé** : l'appel INTERNE se fait sur `mba-api:8095` dans le réseau Docker,
  sans passer par NPM. Un appel direct sur l'IP publique rend désormais une connexion fermée, ce qui est le
  comportement voulu et pas une panne.
- **Les plages de Cloudflare** (`https://www.cloudflare.com/ips-v4` et `/ips-v6`) changent rarement ; les
  relire si Cloudflare annonce un changement.
- **Retour arrière** : supprimer les deux fichiers, puis `nginx -s reload` dans le conteneur NPM.
- **Éprouvé à la pose, pas seulement écrit** : quatre semaines de journaux relues AVANT (aucun appelant
  légitime hors Cloudflare), accès direct refusé sur les deux hôtes, service inchangé via Cloudflare, un autre
  client du VPS intact, un vrai message WhatsApp reçu de bout en bout, et le renouvellement Let's Encrypt
  simulé à travers le filtre (`certbot renew --dry-run`, validation `webroot`, qui arrive par Cloudflare).

## 0. Déjà fait (pré-staging sur le VPS)

- Repo cloné dans `/home/ubuntu/mba`, les 3 images Docker **buildées et validées** sur le VPS.
- `/home/ubuntu/mba/.env.prod` **créé et rempli** : `AUTH_SECRET` généré (openssl), `DATABASE_URL`
  = pooler Supabase **session mode** `aws-1-eu-west-2` (IPv4, joignable des conteneurs ;
  le host direct `db.<ref>.supabase.co` est IPv6-only et injoignable), `DRY_RUN=true`.
- Migrations déjà appliquées (base partagée). Le pg-boss du WORKER créera son schéma au 1er démarrage ; l'API
  ne le crée jamais (elle refuse de démarrer tant qu'il n'existe pas, cf. « Montée de version de pg-boss »).

## 1. La SEULE entrée humaine restante : DNS

Créer dans Cloudflare `mba.messagingme.app` -> A `$VPS`, **Proxied** (orange).

## 2. Démarrer (une commande)

> ⚠️ **Le dépôt est PUBLIC depuis le 2026-09-15** (repassé en public pour que GitHub Actions reste gratuit ; il
> avait été privé du 2026-08-25 au 2026-09-15). Donc rien de sensible ne s'y écrit PLUS : les audits, les plans
> RSSI et tout ce qui décrit une faiblesse ouverte vont désormais dans `docs/prive/`, non versionné (`.gitignore`).
> ⚠️ Les audits committés AVANT cette règle restent suivis, donc publics (`AUDIT-*.md` à la racine, les rapports
> de contradiction de `docs/`) : `.gitignore` le dit, c'était un choix. Le VPS pull
> toujours via une **deploy key dédiée en lecture seule** (`~/.ssh/mba_deploy_key`) et l'alias `github.com-mba`
> de `~/.ssh/config`, avec le remote `git@github.com-mba:julienmessagingme/messagingme-mba.git`.
> Un `git pull` qui redemande un nom d'utilisateur GitHub signifie que le remote est repassé en HTTPS.
> **Ordre à respecter si un autre dépôt bascule un jour** : installer et VÉRIFIER l'accès pendant que le
> dépôt est encore public, et seulement ensuite le passer en privé. L'inverse coupe le déploiement.

```bash
ssh -i ~/.ssh/id_ed25519 ubuntu@$VPS
cd /home/ubuntu/mba
git pull            # si nouveau code
sudo REVISION=$(git rev-parse --short HEAD) docker compose up -d --build
sudo docker compose ps                    # mba-api, mba-worker, mba-web up
sudo docker compose logs --tail=20 mba-api mba-worker mba-web
# attendu : api "en écoute :8095", worker "démarré ... [DRY_RUN]", web "Ready"
```

## 2bis. Seed d'un compte admin (choisir un vrai mot de passe)

```bash
sudo docker compose run --rm --env-file .env.prod \
  -e SEED_EMAIL=julien@messagingme.fr -e SEED_PASSWORD='<motdepasse>' \
  -e SEED_PHONE_NUMBER_ID=demo-pn mba-api npx tsx db/seed.ts
```

## 4. NPM (proxy host + HTTPS)

Via l'UI http://$VPS:81 ou l'API (cf CLAUDE.md) :
- Domain `mba.messagingme.app`, Forward `http` -> host `mba-web`, port `3000`.
- Block exploits ON, Websocket ON.
- SSL : Let's Encrypt (`certificate_id="new"`, `ssl_forced=true`, `letsencrypt_agree=true`)
  — Cloudflare en Full exige un cert cote NPM (sinon HTTP 525).

## 5. Vérifier

- https://mba.messagingme.app -> page de login.
- Login avec le compte seedé -> Contacts / Campagnes.
- Importer un CSV, créer + lancer une campagne. En `DRY_RUN=true`, le worker fait passer les
  destinataires `pending -> sent` (message-id synthétique), sans rien envoyer chez Meta.

## 6. Passer au LIVE (quand le vrai numéro est prêt)

1. Provisionner le numéro Meta dans la base (`phone_numbers`, avec le bon `tenant_id`) et le
   `waba` associé. Le `phone_number_id` doit correspondre à celui choisi dans la campagne.
2. Dans `.env.prod` : `DRY_RUN=false`, `META_ACCESS_TOKEN=<token>` (System User / Cloud API),
   `META_GRAPH_VERSION=v25.0`.
3. `docker compose up -d` (recrée les conteneurs avec les nouvelles env vars).
4. Les templates utilisés doivent exister et être approuvés côté Meta (nom + langue exacts).
5. Lancer une petite campagne test : les statuts passent `sent` avec de vrais `message_id` Meta.

## Redéploiement

⚠️ **Migrations d'abord.** `mba-api`/`mba-worker` écrivent des colonnes ajoutées par migration : si le nouveau
code est déployé AVANT que sa migration ait tourné, le chemin LIVE (webhook inbound, envois) plante en boucle
(`column ... does not exist`). Les migrations ne sont PAS auto-appliquées. Avant `up --build`, appliquer les
migrations en attente sur la base partagée :

```bash
cd /home/ubuntu/mba && git pull
export REVISION=$(git rev-parse --short HEAD)                     # 0) la révision que /ops affichera
sudo REVISION="$REVISION" docker compose build mba-api         # 1) OBLIGATOIRE avant de migrer, cf. ci-dessous
sudo docker compose run --rm --no-deps mba-api npm run migrate   # 2) applique les migrations (idempotent)
sudo REVISION="$REVISION" docker compose up -d --build         # 3) bascule les services
```

⚠️ **`REVISION` passe à CHAQUE `build` et `up --build`**, nommée après `sudo` (qui ne transmet pas l'environnement ;
`sudo -E` le transmettrait TOUT, `HOME` compris) : une reconstruction sans elle
repose « inconnue », que `/ops` affiche sous son titre. Ce n'est qu'un affichage, rien d'autre ne la lit.

⚠️ **Avec une seule copie de l'API, le trou du `up` peut s'allonger jusqu'à ~20 s** si un envoi du relais de l'agent de Meta (ou le signal d'un clic) est en vol : l'arrêt de l'ancien conteneur l'attend (`ATTENTE_GESTES_A_L_ARRET_MS`) avant de rendre la place. Rien n'est perdu : les webhooks de Meta non acquittés sont rejoués par Meta.

⚠️ **`mba-api` et `mba-worker` sont DEUX images distinctes** (même Dockerfile, `image:` implicite `mba-mba-api` / `mba-mba-worker`). `docker compose build mba-api` ne rebuild PAS le worker : un `up --force-recreate` ensuite relance le worker sur son ANCIENNE image (constaté 4.11 : nouvel env `DB_SSL_CA_FILE` + ancienne image sans la CA -> ENOENT crash-loop worker pendant que l'api tournait). Pour un changement de code/fichier baké : `docker compose up -d --build` (rebuild les DEUX), ou builder explicitement `mba-api` ET `mba-worker`.

🔴 **DEUX WORKERS DEPUIS LE 2026-10-03, ET QUATRE RÈGLES QUI EN DÉCOULENT** (`WORKER_ROLE`, `src/worker/roles.ts`).
- **Les déployer en DEUX TEMPS** : `up -d mba-api mba-worker mba-web`, attendre dans les journaux la ligne « démarré » du principal, PUIS `up -d mba-worker-analyse`. Le pooler en mode session est plafonné à « Pool Size » sessions (15 jusqu'au 2026-10-03, 30 depuis) et seuls les workers en tiennent (pg-boss plus l'écoute) : les relancer d'un coup pendant que le pooler retient encore les sessions des conteneurs tués frôle ce plafond, et `EMAXCONNSESSION` fait redémarrer en boucle. Fait ainsi le 2026-10-03, sans un refus.
- **Un `--force-recreate` après un changement de `.env.prod` doit NOMMER `mba-worker-analyse`** : sinon il garde l'ancien environnement, en silence.
- **Une migration qui doit passer APRÈS le `up` casse la routine build, migrate, up**, puisque `migrate` applique tout ce que l'image porte. Cas de 0202 (elle efface une ligne que l'ancien worker réécrivait toutes les 20 s) : build, `up`, PUIS `migrate`.
- **Retirer ou renommer un rôle de worker, c'est aussi effacer sa ligne de `worker_heartbeat`** (comme 0202) : sinon l'API, qui surveille chaque ligne (`src/ops/surveillance-workers.ts`), alerte toutes les heures pour un rôle qui n'existe plus. Contrôle avant le `up` : `select id, now() - beat_at from worker_heartbeat` ne doit rendre que des lignes vivantes.
- **Chaque rôle en UN SEUL exemplaire** : `groupConcurrency` est local au processus pg-boss, deux copies d'un rôle doubleraient le plafond par espace et dédoubleraient les minuteries.

🔴 **Le `build` de l'étape 1 n'est pas optionnel, et son oubli est SILENCIEUX.** `docker compose run mba-api`
démarre un conteneur depuis l'IMAGE, pas depuis le répertoire du VPS. Les migrations sont copiées dans l'image
au build : après un simple `git pull`, les nouveaux `.sql` sont sur le disque de l'hôte mais **absents de
l'image**, donc `npm run migrate` répond fièrement **« à jour, rien à appliquer »** alors que rien n'a été
appliqué. Si on croit ce message et qu'on enchaîne le deploy, on met en production du code qui lit une colonne
inexistante. Constaté le 2026-07-18 sur les migrations 0037-0039.

Vérification en une commande quand il y a un doute :
```bash
sudo docker compose run --rm --no-deps --entrypoint sh mba-api -c 'ls db/migrations | tail -4'
```
La dernière migration du repo doit y figurer. Sinon, l'image est périmée : rebuild avant de migrer.

(En dev, `npm run migrate` local pointe la même base prod via `.env` ; là, « à jour, rien à appliquer » est
fiable, puisqu'il lit le répertoire réel et non une image.)

🔴 **UNE FICHE DU BOT D'AIDE QUI A CHANGÉ DOIT ÊTRE CHARGÉE, ET RIEN NE LE RAPPELLE.** Le dépôt est la
SOURCE des fiches (`docs/aide/fiches/*.md`), la table `aide_fiches` n'en est que l'INDEX : un `git pull` +
`up --build` ne la met pas à jour, et le bot continue de répondre aux clients avec le texte d'avant, sans
qu'aucune erreur ne le signale. À faire après le déploiement, dès qu'un `.md` de ce dossier a bougé, OU que le
découpage a changé (`src/aide/fiches.ts`, `src/aide/structure.ts` : une fiche longue est chargée en morceaux, et
leur texte en dépend) :

```bash
sudo docker compose run --rm --no-deps mba-api npm run aide:charger
```

⚠️ **Idempotent par la clé** (le nom du fichier, ou `<nom>#<n>` pour un morceau) : relancer met à jour, ça ne duplique pas, donc le lancer « au cas
où » ne coûte rien. Il RETIRE aussi les lignes dont le fichier a disparu, sinon le bot répondrait avec une
page effacée du produit. Il ne vectorise rien : la fiche est trouvable par les MOTS tout de suite, par le
SENS au passage suivant du balayage.

⚠️ **Le déclencheur n'est pas seulement « j'ai écrit une fiche ».** Modifier une section de `features.md`
PÉRIME l'empreinte des fiches qui la citent, et `tests/aide-proposer.test.ts` rend la CI rouge tant qu'elles
n'ont pas été relues. Une fiche relue est une fiche à recharger.

⚠️ **Les fiches vivent DANS L'IMAGE** (`COPY docs/aide`) : une fiche poussée sans déploiement de l'API n'y est pas.
Pour la charger SANS déployer le code d'autres lots, monter le `docs/aide` du commit voulu dans l'image en service,
à une condition : `git diff --stat <révision en service> <sha> -- docs/aide src/aide db/charger-aide.ts` ne montre que
des fiches (si le chargeur ou `src/aide` ont bougé, on déploie ; et si une fiche d'un autre lot y décrit un code pas
encore déployé, le bot en parlerait trop tôt). La machine n'a pas le dépôt, mais il est PUBLIC : elle tire l'archive du commit chez GitHub (`codeload`),
en extrait `docs/aide` et le monte dans l'image EN SERVICE (son SHA complet). Rien ne passe par l'entrée standard,
donc la commande part telle quelle du PowerShell 5.1 de Julien (fait le 2026-11-11 : 206 lignes, 0 retirée) :

```bash
ssh -o BatchMode=yes -J bastion@<ip de la passerelle>:61000 root@<ip privée> 'set -eo pipefail; S=<sha complet du commit des fiches>; D=/tmp/aide-$S; rm -rf $D; mkdir -p $D; U=https://codeload.github.com/messagingme/messagingme-mba/tar.gz/$S; (curl -fsSL $U || wget -qO- $U) | tar -xz -C $D messagingme-mba-$S/docs/aide; A=$D/messagingme-mba-$S/docs/aide; chmod -R a+rX $D; docker run --rm --env-file /opt/messagingme/.env.prod -v $A:/app/docs/aide:ro rg.nl-ams.scw.cloud/messagingme/mba:<sha complet en service> npm run aide:charger; rm -rf $D'
```

⚠️ Sans `--strip-components` : avec lui, le `tar` de la machine échoue sur ce membre (« Cannot change mode … No such
file », mesuré le 2026-11-20). L'image en service se lit sur la machine (`docker inspect -f '{{.Config.Image}}'
mba-worker`), jamais dans le `headSha` d'un run.

⚠️ Si le dépôt redevient privé, l'archive se fabrique sur le poste (`git archive --format=tar.gz -o aide-<sha>.tar.gz
<sha> docs/aide`) et voyage par l'entrée standard du `ssh` (`... < aide-<sha>.tar.gz`, `tar -xz -C /tmp/aide-x` sur
la machine) ; le PowerShell 5.1 refuse alors le `<` (« réservé à une utilisation future ») : la commande s'enveloppe
dans `cmd /c '...'`, guillemets doubles autour de la commande distante (vécu le 2026-11-03).

⚠️ **Exception — migration qui DROP (ou renomme) une colonne encore lue par l'ANCIEN code** (ex. `0030_drop_workflow_status.sql`) : **ordre INVERSÉ**, deploy le code D'ABORD, migrate ENSUITE. Sinon la colonne disparaît pendant que l'ancien conteneur (qui la lit encore) tourne toujours -> 500 « column … does not exist » le temps du rebuild. Règle générale : une migration qui AJOUTE une colonne se fait avant le deploy (le code neuf en a besoin) ; une migration qui RETIRE une colonne se fait après (le code neuf a cessé de la lire, l'ancien en a encore besoin).

```bash
cd /home/ubuntu/mba && git pull
sudo REVISION=$(git rev-parse --short HEAD) docker compose up -d --build   # 1) deploy le code qui ne lit plus la colonne
sudo docker compose run --rm --no-deps mba-api npm run migrate   # 2) PUIS drop la colonne
```

## 🔴 Montée de version de pg-boss : le WORKER d'abord, l'API ensuite

Depuis le 2026-09-28 (lot C de `docs/superpowers/plans/2026-09-28-api-multi-instances.md`), l'API empile par son
pool applicatif prêté à pg-boss, avec `migrate: false` : elle ne crée ni ne migre JAMAIS le schéma `pgboss`, c'est
le worker. Et pg-boss VÉRIFIE au démarrage de l'API que le schéma est à la version EXACTE de son code (égalité
stricte, donc dans les deux sens). Les déploiements ordinaires ne sont pas concernés. Une version de pg-boss qui
change son schéma impose en revanche deux règles :

- **le worker d'abord** : `sudo REVISION=$(git rev-parse --short HEAD) docker compose up -d --build mba-worker`, attendre dans ses journaux sa ligne
  « démarré » (sa migration est faite), PUIS la même commande pour `mba-api`. Un `up -d --build` des deux
  à la fois marche aussi, en plus bruyant : l'API refuse de démarrer (« c'est le WORKER qui le fait ») et Docker la
  relance (`restart: unless-stopped`) jusqu'à la fin de la migration, pendant quoi Meta reçoit des erreurs et rejoue.
- **un retour arrière de l'image APRÈS cette migration ne redémarre plus l'API** (schéma plus récent que son code) :
  revenir sur une version de pg-boss, c'est revenir aussi sur son schéma.

Le savoir avant de déployer : la version du code
(`sudo docker compose run --rm --no-deps mba-api node -p "require('./node_modules/pg-boss/package.json').pgboss.schema"`)
contre celle de la base (`select version from pgboss.version`). Égales : rien à faire.

## 🔴 Retour arrière d'une image d'avant les devises (migration 0392, plan 2026-12-25-prix-par-devise)

Tant que nos prix Stripe ne portent que l'euro, rien de particulier : l'image d'avant ignore `tenants.devise`. 🔴 Une fois les autres
montants posés sur ces prix, JAMAIS une image d'avant ce lot : elle ne dit pas sa devise à Stripe, et Checkout choisirait seul celle du pays
du visiteur, pour un écran qui annonce des euros. Pour fermer une devise, voir la section suivante.

## Ouvrir ou fermer une devise de vente (plan 2026-12-25-prix-par-devise)

1. **Les montants d'abord, chez Stripe** : `npx tsx scripts/stripe/poser-devises.ts` (geste de Julien, dans son terminal). Il demande une clé
   RESTREINTE temporaire (Prix et Bons de réduction en écriture, Produits en lecture), montre ce qui manque, attend un OUI, pose, relit et
   conclut « PRÊT ». Le compte Stripe sert aussi à d'autres activités : un prix au même montant qu'un des nôtres est annoncé « EN TROP », et
   se laisse de côté par son numéro. Relancé ensuite, il vérifie sans rien écrire. La clé se révoque après. 🔴 Un montant posé ne se change plus.
2. **La vente ensuite** : `DEVISES_EN_VENTE` dans `ops/scaleway/conteneur-api.json` ET dans les trois services de
   `ops/scaleway/docker-compose.workers.yml` (un test les tient égaux), puis un déploiement ordinaire, `migration=aucune`. Rien à poser à la
   main : ces fichiers l'emportent sur le `.env.prod` et sur les variables du conteneur à chaque déploiement.

Pour fermer : retirer la devise de ces fichiers et déployer. Plus personne n'y entre, les abonnés en place la gardent.

🔴 **Changer un prix d'abonnement n'est PAS remplacer sa variable.** Une révision crée un nouveau prix chez Stripe, et un abonné garde
l'ancien. Le webhook reconnaît la formule en comparant le prix de l'abonnement à `STRIPE_PRIX_SOLO_*` et `STRIPE_PRIX_PRO_*`
(`formuleDuPrix`, `src/index.ts`), une seule valeur par variable : la remplacer rend l'abonné en place inconnu. Les utilisateurs et les
packs de contacts payés en plus se reconnaissent de la même façon. D'abord le code qui accepte plusieurs prix (`todo.md`, « Avant la
première révision d'un prix d'abonnement »), ensuite la variable.

## 🔴 Retour arrière d'une image d'avant « En attente » (migrations 0398 à 0400, plan 2026-12-31-team-performance-en-attente)

Une image d'avant ce lot ignore `conversations.en_attente_le` : elle ne lève plus le statut quand le client écrit, et ne le
montre pas. Revenu ensuite à l'image neuve, le message d'un client resterait caché dans « En attente », hors d'« À traiter ». Vider
la colonne AVANT de redéployer l'ancienne image : `update conversations set en_attente_le = null where en_attente_le is not null`.
La rejouer une fois l'ancienne image en place, pour les statuts posés entre-temps. Les migrations elles-mêmes n'ont rien à défaire.

## ⚠️ Retour arrière d'une image d'avant « écrire en premier » (migration 0252, lot B de 2026-10-23-shopify-numero-qr)

Une fois des messages Shopify réglés en TEXTE (`shopify_messages.texte`, filière application), une image d'avant ce lot
lit `modele` sans savoir qu'il peut être nul : son `brancher` écrirait un modèle à côté du texte resté en place (23514,
contrainte `shopify_messages_modele_ou_texte`) et son `servir` enverrait un modèle nul. Avant de revenir en arrière,
lire `select count(*) from shopify_messages where texte is not null` ; s'il y en a, les éteindre d'abord
(`update shopify_messages set actif = false where texte is not null`, puis le dire aux espaces concernés). La file
`application_premiers_messages` n'a pas besoin d'être vidée : une image ancienne ne la lit pas, ses lignes attendent.

## 🔴 Retour arrière d'une image d'avant le 2026-12-24 (l'aide WhatsApp qui écrivait en premier)

Le worker d'alors se remet à écrire en premier aux numéros laissés, et WhatsApp retire l'appareil. Vider `ESPACE_AIDE_WHATSAPP` sur la
machine des workers AVANT de la relancer : tout s'éteint, l'e-mail d'aide reste.

## ⚠️ Retour arrière d'une image d'avant l'essai au numéro (`dbc202f22`, 2026-12-18, sans migration)

Un essai sans carte qui attend la connexion du numéro a pour fin `'infinity'` ; une image d'avant la lit en nombre et
lève sur chaque espace concerné (son offre en 500). Avant de la redéployer, dater ces essais (ils deviennent lancés) :
`update tenants set essai_fin_le = essai_debut_le + case when essai_formule = 'solo' then interval '7 days' else
interval '14 days' end where essai_fin_le = 'infinity'`.

## ⚠️ Retour arrière d'une image d'avant le Business (migration 0257, `b10f981c`, spec 2026-10-27-offre-business)

Une image d'avant le sous-lot A ne connaît pas l'offre `business` : elle la lit comme la Free (`OFFRES`, `estOffre`),
donc un espace en Business y perd la console, prend les quotas de la Free et refuse les contacts inconnus au-delà de
100 (des messages entrants perdus). Avant de revenir en arrière, lire `select id from tenants where offre_business` ;
s'il y en a, les sortir d'abord du Business (une Entreprise provisoire posée dans `/ops`, qui garde la console et les
contacts), puis le dire aux espaces concernés. La migration elle-même n'a rien à défaire : elle n'ajoute que des
colonnes et relâche un CHECK, l'ancien code y survit.

## ⚠️ Retour arrière d'une image d'avant l'Entreprise illimitée (migration 0266, plan 2026-11-02-entreprise-illimitee)

Une image d'avant le lot A ne rend une Entreprise illimitée que par son interrupteur, `tenants.entreprise_open_bar_whatsapp`,
que plus rien n'écrit : elle traiterait une Entreprise dont un numéro est sur la ligne en prépayé, solde nul, donc TOUT
refusé, réponses comprises. Et ses accusés (`rendre`, `rendreParWamid`, `corrigerParWamid`) ignorent `illimite` : chaque
message illimité rendu créditerait un solde qu'il n'a jamais débité. Avant de revenir en arrière, s'il y a une ligne en
cours (`select count(*) from lignes_credit_whatsapp where retiree_le is null`), poser l'interrupteur des Entreprises :
`update tenants set entreprise_open_bar_whatsapp = true where offre_entreprise`. ⚠️ Ce retour arrière n'existe que tant
que la colonne existe : la migration `apres` qui la retirera (`todo.md`) le ferme, une image ancienne lèverait alors 42703
à chaque envoi d'un numéro sur la ligne et sur `/ops/offre`.

## ⚠️ Retour arrière d'une image d'avant le Crédit IA illimité (migration 0268, lot B du plan 2026-11-02-entreprise-illimitee)

Une image d'avant le lot B décide de l'IA d'une Entreprise sur son SOLDE, comme un prépayé : une Entreprise à solde nul
perdrait ses agents, sa traduction et ses transcriptions, et le solde figé des autres recommencerait à baisser. Avant de
revenir en arrière, lister les Entreprises qui consomment de l'IA et leur solde (`select t.name, c.solde_micro_eur from
tenants t left join agent_credits c on c.tenant_id = t.id where offre_de_l_espace(t.id) = 'entreprise'`) et recharger
dans `/ops` celles qui doivent continuer. Les débits illimités déjà écrits restent marqués et ne comptent pas dans le
solde. La migration n'a rien à défaire : deux colonnes à défaut constant, une table et deux fonctions, que l'ancien code
ne nomme pas.

## ⚠️ Retour arrière d'une image d'avant le refus des arguments MCP inconnus (2026-11-04)

Un client MCP garde la liste d'outils lue à sa connexion (Claude Code jusqu'au redémarrage de la session). Revenu à une
image plus ancienne, il envoie encore les paramètres neufs, et une image d'avant ce refus les IGNORE sans rien dire :
avec les critères des segments (`countries`, `orders`, `spent`, `days_since_last_order`, `active_within_days`,
`inactive_for_days`, `4bb9d3dc`), `tag_contacts`, `set_contact_field` et `prepare_campaign` viseraient toute la cible
restante. Savoir si l'image visée a le refus : `git grep -q refusDesClesInconnues <sha> -- src/mcp/serveur.ts`. Avec lui,
rien à faire : un paramètre qu'elle ne connaît pas est refusé, nommé, et rien ne part. Sans lui, lire ce que les outils
ont gagné depuis (`git diff <sha> <en service> -- src/mcp`) : un paramètre ajouté à un outil qui écrit rend ce retour
arrière dangereux tant que des clients restent connectés ; revenir plutôt à une image qui a le refus, ou faire
reconnecter les clients MCP des espaces juste après le retour.

## ⚠️ Le lien d'inscription (migration 0279, lot identité B, 2026-11-05) : les clés Turnstile, et le retour arrière

**Les clés Turnstile se posent dans CET ordre**, sinon chaque demande de lien arrive sans jeton et elle est refusée :
1. le widget chez Cloudflare (Turnstile, nom d'hôte `console.messagingme.app`, mode « Managed ») ;
2. sa clé de SITE dans Vercel (`NEXT_PUBLIC_TURNSTILE_SITE_KEY`, projet `messagingme-mba`, Production), puis un
   redéploiement de la console : une variable `NEXT_PUBLIC_*` est figée au build, la poser ne suffit pas ;
3. vérifier que le défi s'affiche sur `/signup` ;
4. sa clé SECRÈTE sur le conteneur `mba-api` seulement (`TURNSTILE_SECRET_KEY`, en variable secrète ; le worker ne
   sert aucune inscription). Sans elle, l'API écrit `turnstile_inactif` au démarrage et n'exige aucun défi, ni à
   l'inscription ni à la connexion (voir le paragraphe suivant).

🔴 **Depuis le lot E de l'audit (2026-11-16), ces clés servent aussi la CONNEXION** : quand le filet d'une adresse est
plein (trente essais de mot de passe en dix minutes, tous réseaux confondus), la connexion, celle de `/ops` et l'ajout
d'un espace par une adresse connue exigent ce défi. Une console construite SANS la clé du site face à une API qui a la
clé secrète rend ce défi impossible à passer : l'écran le dit et renvoie vers Google, mais la connexion par mot de passe
de l'adresse visée reste fermée jusqu'à la fin de la fenêtre. Après tout changement du projet Vercel ou de ses
variables, vérifier que le défi s'affiche sur `/signup`. 🔴 Et RETIRER la clé secrète de `mba-api` rouvre le constat du
lot E : sans défi, un filet plein refuse le titulaire, et un seul réseau peut le remplir à chaque fenêtre de dix minutes.

**Le levier d'urgence** : `INSCRIPTION_PLAFOND_HEURE` (défaut 200 demandes de lien par heure, au total ; 0 = aucun
refus global, les trois liens par adresse et par jour et la fenêtre par réseau restent). Les relances des inscriptions sans suite
ont le leur, sur le WORKER : `INSCRIPTION_RELANCES_PAR_JOUR` (défaut 20 par vingt-quatre heures ; 0 les éteint).

🔴 **Retour arrière d'une image d'avant les relances (migration 0378, 2026-12-23)** : son worker efface toute demande échue dès
son démarrage, donc les adresses gardées. Les copier d'abord, ou éteindre les relances par la variable plutôt que revenir.

**Retour arrière d'une image d'avant l'inscription par lien** : l'inscription immédiate revient, et les liens déjà envoyés
deviennent morts (`/auth/signup/confirm` répond 404, la page du lien affiche une erreur). La table `inscriptions_attente` reste,
l'ancien code l'ignore et ne la purge pas : ses adresses y attendent, ce qui est voulu depuis les relances (trois ans).

## ⚠️ Une invitation ne s'ouvre que par son lien (migration 0281, lot identité C, 2026-11-06) : l'ordre, le secours

**L'ordre** : la console d'abord (sa page `/invite` tolère l'API d'avant : sans aperçu, l'ancien formulaire, sans
Google), puis l'API avec `migration=avant` (deux colonnes sur `users`, que l'ancien code ignore). Entre la migration et
la bascule du code (une minute du même run), une invitation créée par l'ancien code n'a pas son drapeau.

**Le geste de secours** : un compte légitime pris pour une invitation (ce qui ne peut arriver qu'à un compte d'avant le
lot qui avait reçu un jeton d'invitation, sans s'être jamais connecté ni avoir posé de mot de passe sur le compte) n'ouvre
plus rien. Son admin le supprime et le réinvite depuis l'écran Équipe ; la suppression éteint les outils d'agent qu'il avait
activés depuis Claude, à rallumer depuis l'onglet Outils. S'il est le SEUL admin de son espace, personne ne peut le
réinviter : après vérification hors bande que la
personne est bien le titulaire, lever son drapeau en production (une écriture : un script pour Julien), compte et espace
désignés tous les deux : `update users set invitation_en_attente = false where id = '<compte>' and tenant_id = '<espace>'`.

**Retour arrière d'une image d'avant le lot** : l'ancien code ignore les deux colonnes et rouvre en silence les
invitations en attente (le comportement d'avant). Rien à défaire en base : les drapeaux levés par une acceptation le
restent, à bon droit.

## ⚠️ Ce qu'une application crée meurt avec sa révocation (migration 0282, lot D de l'audit de sécurité, 2026-11-06) : l'ordre, le secours

**L'ordre** : 0282 SEULE d'abord, avec `migration=avant` (deux colonnes nullables et deux index partiels, que l'ancien code
ignore). Le code neuf les nomme sur des chemins chauds (l'insertion de toute clé, relais compris, les listes des clés et
des webhooks, `/v1/webhooks`, les outils MCP, la liste des applications) : une image qui arriverait avant les colonnes
tomberait en 42703. Puis la console (sans `creations` ni `application`, l'ancien affichage), puis l'API avec
`migration=aucune`.

**Le geste de secours** : une adresse mise en pause par une révocation se réactive dans Developers > Webhooks sortants (la
console ne prend aucun verrou d'autorisation : c'est le geste d'un humain) ; en Free, qui n'a pas cet écran, depuis une
autre connexion de Claude (`update_webhook_endpoint`). Une clé révoquée ne revient pas : on en crée une neuve et on la
met dans l'application.

**Retour arrière de la console seule** (un build Vercel d'avant le lot, l'API neuve en place) : la révocation coupe les
créations derrière une boîte qui ne les nomme plus. Ramener aussi l'API, ou garder la console du lot.

**Retour arrière d'une image d'avant le lot** : l'ancien code ignore les colonnes, ne coupe plus les créations à la
révocation, ne liste plus les applications déconnectées et purge leurs autorisations (le comportement d'avant ; le lien de
ce qu'elles ont créé passe alors à vide). Rien à défaire en base.

## ⚠️ La connexion compte ses essais par réseau du client (lot E de l'audit de sécurité, 2026-11-16) : l'ordre, le retour

**L'ordre** : aucune migration. La console d'abord (Vercel, au push) : face à l'ancienne API, elle ne reçoit jamais de
refus `defi` et ne joint de jeton qu'après lui. Puis l'API, `migration=aucune`. L'inverse laisserait, le temps de la
console, un titulaire dont l'adresse a un filet plein devant un message sans défi à résoudre. Les clés Turnstile sont
celles du lot identité B (section précédente), déjà posées. Après le push, `aide:charger` en production : la fiche
« Inviter mon équipe, et gérer les accès » a changé (le défi, les cinq liens par jour).

**Retour arrière d'une image d'avant le lot** : l'ancienne clé revient (`req.ip::adresse`, le constat de l'audit), le
jeton du défi est ignoré et le mot de passe oublié repasse à cinq par minute. Rien à défaire en base : les lignes des
nouvelles clés (`connexion.adresse`, `connexion.oubli`, `connexion.forgot` du jour) s'effacent avec leur fenêtre. La
console du lot reste compatible.

## ⚠️ Les templates écrits depuis un bloc et la publication programmée (migration 0296, menu « Scénario », lot 3) : l'ordre, le retour

**L'ordre** : la migration seule (`migration=avant`, faite le 2026-11-18), puis le serveur (3a, `migration=aucune`), puis la
console (3b, Vercel au push) : sans le serveur, les boutons du bloc appelleraient des routes absentes.

**Retour arrière d'une image d'avant le serveur (3a), une fois la console (3b) en service** : l'ancien `publish` n'efface
pas les versions programmées, et l'image suivante les mettrait en ligne au filet, par-dessus une publication faite pendant le
retour arrière. Avant de revenir en arrière, vider les programmations (commande pour Julien, depuis la machine des
workers) : `update workflows set programmed_graph = null, programmed_at = null, programmed_by = null where programmed_graph
is not null`. La table `modeles_de_bloc` et les colonnes restent : l'ancien code ne les lit pas.

## ⚠️ Retour arrière d'une image d'avant les envois à une personne au oui (CSM, lot H, B8 livraison 2, 2026-11-26)

Une image d'avant ce lot ne connaît pas les actions `modele` et `envoi_scenario` du oui de mise en ligne : un tel oui
accepté puis coupé, repris par un clic, y serait pris pour une PUBLICATION, et le brouillon de son scénario partirait en
ligne sans aucun contrôle ; elle n'efface plus non plus le numéro ni les valeurs d'un oui fermé (ni balayage). Avant d'y
revenir, clore ces oui et les effacer (commande pour Julien, depuis la machine des workers) :
`update mises_en_ligne set etat = 'echouee', terminee_le = now(), execution_jeton = null, execution_bail = null where etat =
'acceptee' and (actions @> '[{"type": "modele"}]' or actions @> '[{"type": "envoi_scenario"}]')`, puis `update mises_en_ligne
set expire_le = now() where etat = 'proposee' and (actions @> '[{"type": "modele"}]' or actions @> '[{"type":
"envoi_scenario"}]')`, puis `update mises_en_ligne set actions = (select jsonb_agg(a - 'telephone' - 'valeurs' -
'destinataire' order by n) from jsonb_array_elements(actions) with ordinality as t(a, n)), recapitulatif =
jsonb_build_array('Le détail de cet envoi (son destinataire, ses valeurs) a été effacé.'), empreinte = 'expurgee' where
(actions @> '[{"type": "modele"}]' or actions @> '[{"type": "envoi_scenario"}]') and empreinte <> 'expurgee'`. Depuis ce
lot, une action inconnue échoue fermée (`action_inconnue`) : un retour arrière ultérieur vers une image qui l'a est sûr.

## ⚠️ Retour arrière d'une image d'avant l'envoi à un groupe (groupes de l'Inbox, lot 3, 2026-12-02)

Une fois ce lot en production, des conversations sont gardées par un groupe (`conversations.assigned_group`). Une image
d'avant (lot 2 ou plus ancienne) pose `assigned_to` sans vider le groupe (`setAssigneeByWaId`, `assignerSiLibre`,
`setAssignee`, `prendreSiLibre`) : la contrainte `conversations_cible_unique_check` (0334) refuserait en 23514 chaque
affectation d'une conversation gardée par un groupe (bloc de scénario, réponse de campagne dans le worker, menu de la
console, prise). Avant d'y revenir, rendre ces conversations au pot commun, par lots (commande pour Julien, depuis la
machine des workers) : `update conversations set assigned_group = null where id in (select id from conversations where
assigned_group is not null limit 5000)`, à répéter jusqu'à `UPDATE 0`. Aucune donnée perdue : la frise garde l'événement
`affectee_groupe`.

## ⚠️ Retour arrière d'une image d'avant la visibilité par rôle (groupes de l'Inbox, lot 4, 2026-12-03)

Une image d'avant ce lot ne lit pas les quatre règles de visibilité (`visibilite_agents`, `visibilite_managers` et leurs
cases « non affectées ») : elles restent en base, mais la liste, le fil, le détail et les compteurs ne filtrent plus, et
un agent réglé sur « les siennes » revoit toute l'entreprise jusqu'au redéploiement. Remettre les règles sur « toute
l'entreprise » n'y change rien : c'est l'image qui ne filtre pas. Avant un tel retour arrière, prévenir les
administrateurs des espaces qui ont restreint la visibilité (`select tenant_id from tenant_settings where
visibilite_agents <> 'entreprise' or visibilite_managers <> 'entreprise' or not visibilite_agents_non_affectees or not
visibilite_managers_non_affectees`, en lecture, depuis la machine des workers). Rien à migrer : ce lot n'ajoute aucune
colonne, et la console de ce lot, face à une API d'avant, cache les choix de visibilité et garde l'écran d'avant.

## ⚠️ Retour arrière d'une image d'avant le rappel par réglage (pilote Calendly du CSM, lot D, 2026-12-07)

Depuis ce lot, le marqueur d'un rappel de date porte sa date et son réglage (`automation_fires.fired_for` vaut
`<date>|<réglage>`, `src/automation/avant-date.ts`). Une image d'avant ne le reconnaît pas : son balayage le lit comme
« pas tiré », son claim le laisse passer, et chaque rappel parti dans l'heure qui précède le retour arrière (la tolérance
du balayage) repartirait une fois. Avant d'y revenir, ramener ces marqueurs à leur date (commande pour Julien, depuis la
machine des workers) : `update automation_fires set fired_for = split_part(fired_for, '|', 1) where strpos(fired_for,
'|') > 0`. L'ancien code les lit alors comme tirés, et le nouveau, s'il revient, comme valant pour tout réglage : aucun
double, dans un sens comme dans l'autre. Rien d'autre à migrer : ce lot n'ajoute aucune colonne.

## ⚠️ Retour arrière d'une image d'avant l'essai transmis au CSM (lot 4 du CSM, livraison 4.4 f, 2026-12-10)

Depuis cette livraison, le fil d'une séance du CSM de la console peut porter une entrée de rôle `essai` (le clic de la
personne sur « Essayer », `src/csm/console/fil.ts`). Une image d'avant ne la relit pas : `filSchema` refuse le rôle, et
`seance-store.pg.ts` lève une erreur, donc 500 à l'ouverture du panneau pour chaque admin dont la séance ouverte en porte
une (et quelques 500 passagers pendant le déploiement lui-même, tant que d'anciennes copies tournent). Depuis la 4.5, le
fil porte aussi le rôle `tunnel` (l'étape de la page « Connecter WhatsApp » transmise au CSM), et depuis le lot 6 de la
parité des deux CSM (2026-12-21) le rôle `oui` (le clic de la personne sur un bouton que le CSM a préparé, transmis à la
séance) : une image d'avant chacun les refuse de la même façon.

Avant un retour arrière à une image d'avant l'un d'eux, fermer les séances qui en portent un (commande pour Julien, depuis
la machine des workers ; la même pour un retour à n'importe laquelle de ces images, fermer une séance de trop ne coûte
qu'une séance neuve) :

```sql
update csm_seances set ouverte = false where ouverte and (fil @> '[{"role":"essai"}]' or fil @> '[{"role":"tunnel"}]' or fil @> '[{"role":"oui"}]');
```

🔴 `fil` est en `jsonb` : on le lit par `@>`, jamais en cherchant un motif dans son texte (`like`), qui ne trouve RIEN : le
texte d'un `jsonb` s'écrit `"role": "oui"`, avec une espace après les deux-points (`tests/deploy-doc-csm.test.ts`).
Le panneau ouvre une séance neuve à la visite suivante ; rien d'autre à migrer, aucune de ces livraisons n'ajoute de
colonne. La clé `go_live` que le lot 6 pose sur la ligne d'un outil est ignorée par une image d'avant (le schéma d'un outil
n'est pas strict) : rien à faire pour elle.

## ⚠️ Le rechargement nginx n'est plus nécessaire depuis le 2026-10-03, mais s'il sert, il vient APRÈS le `healthy`

Les routes de `mba.` et d'`api.` nomment `mba-api` par une variable, que nginx relit seul (résolveur de Docker,
10 s) : un `up` ne laisse plus de 502 durable (mesuré : 4 à 5 s pendant le redémarrage, puis 200, sans recharger).
Le récit ci-dessous reste vrai pour un amont écrit EN DUR, par exemple une route ajoutée sans variable.

Vécu le 2026-09-08 : `up -d --build && nginx -s reload` enchaînés dans la même commande ont laissé les quatre
chemins d'API en 502, alors que le conteneur était `healthy` et répondait 200 en interne. La raison est le
timing : `up -d` REND LA MAIN avant que la recréation soit finie, donc le reload a résolu l'amont trop tôt,
sur l'ancienne adresse. Un second reload, quelques secondes plus tard, a tout remis d'aplomb.

```bash
sudo REVISION=$(git rev-parse --short HEAD) docker compose up -d --build
until [ "$(sudo docker inspect -f '{{.State.Health.Status}}' mba-api)" = healthy ]; do sleep 2; done
sudo docker exec mcp-robot_nginx-proxy-manager_1 nginx -s reload
```

C'est aussi pourquoi le contrôle ci-dessous n'est pas facultatif : il a attrapé ce cas exact, du premier coup.

⚠️ **La connexion SSH peut couper pendant le build** (vécu le 2026-09-26, « Connection reset by peer »). Ne rien
relancer à l'aveugle : lire `sudo docker inspect -f '{{.Created}}' mba-api mba-worker mba-web` (recréés après le
`pull` ?), puis un `grep` du changement DANS le conteneur, et refaire le `nginx -s reload`, que la coupure a
empêché. Ce jour-là, les trois conteneurs avaient été recréés sur le bon code malgré la coupure.

## 🔴 Une migration poussée seule se joue seule avant de partir

Une migration qu'un chemin chaud nomme part seule sur `main`, avant son code. Elle doit donc passer la CI SANS lui, et un
test d'intégration dérive un inventaire du schéma : `tests/integration/chat-site-suites.integration.test.ts` refuse toute
table neuve portant `contact_id`, `conversation_id` ou `wa_id` qui n'est déclarée ni dans ce qui suit la personne, ni dans
`HORS_DE_LA_REUNION` (`src/chat-site/suite.pg.ts`). Avant de la pousser : jouer ce test sur le banc depuis une copie qui n'a
QUE la migration, et déclarer ses tables dans le même commit, dans `HORS_DE_LA_REUNION`, avec leur raison (une constante que
seul ce test lit) ; le commit de code les fait ensuite passer dans la bonne liste.

## La réception des e-mails (Cloudflare Email Routing, migration 0394)

Les réponses des contacts aux e-mails des scénarios arrivent par Cloudflare : Email Routing remet chaque message adressé
à `reponse+<jeton>@reponses.<domaine>` au Worker `reception-email` (`ops/cloudflare/reception-email/`), qui le signe et
le poste à `https://api.messagingme.app/webhooks/email-entrant`. Offre gratuite de Cloudflare ; un message de plus de
15 Mo est refusé à son expéditeur.

### Les gestes uniques de Julien, dans cet ordre

1. **Sur chaque zone** (la nôtre, et celle des agences) : Cloudflare > Compute > Email Service > Email Routing, « Onboard
   Domain », puis le domaine > Settings > Subdomains, ajouter `reponses`. Cloudflare pose lui-même les MX et le SPF.
2. **Déposer le Worker** : `npx --yes wrangler@4 login`, puis
   `powershell -NoProfile -ExecutionPolicy Bypass -File ops/cloudflare/reception-email/deposer.ps1` (le poste refuse sinon
   un script). Il dépose le Worker, tire un secret, le lui donne, et le laisse dans le presse-papiers, sans l'afficher.
3. **Sur chaque zone** : Routing rules > « Create routing rule », `reponse` sur `reponses.<domaine>`, action « Send to a
   Worker », `reception-email` ; puis, dans Settings, activer « Subaddressing » (les adresses « + »).
4. **Vérifier que les deux domaines reçoivent** : `Resolve-DnsName -Type MX reponses.<domaine>` rend les serveurs de
   Cloudflare, pour les deux zones.
5. **Coller le secret** dans `EMAIL_ENTRANT_SECRET`, sur le conteneur de l'API seulement, comme ses autres secrets.
6. **Prouver la chaîne** : un e-mail à `reponse+essai@reponses.<domaine>`, une fois par zone. L'adresse n'existe pas : l'avis
   de non-remise « This address no longer accepts replies » prouve d'un coup les MX, la règle, le Worker, le secret et l'API.

🔴 **Le secret en DERNIER.** Tant qu'il est vide, aucune boîte ne peut allumer « Recevoir les réponses dans l'Inbox »,
donc aucun e-mail ne part avec une adresse de réponse. Posé avant que les deux domaines reçoivent, il laisserait partir
des e-mails dont la réponse serait refusée.

⚠️ Relancer `deposer.ps1` change le secret du Worker : celui du conteneur se recolle aussitôt, sinon chaque réponse
est refusée (401). Pour redéposer le code SEUL, le secret gardé : `npx --yes wrangler@4 deploy --config <wrangler.toml>`.

🔴 **Quand l'API refuse le Worker, l'expéditeur n'en sait rien sur le moment** : aucun avis un quart d'heure après (2026-12-28).
Pour lire ce que l'API répond : `npx --yes wrangler@4 tail reception-email --format json` (`CLOUDFLARE_ACCOUNT_ID` posé si
le compte en a plusieurs), puis renvoyer un message ; `statut 401` dit le secret, `statut 403` le jeton d'origine.

🔴 **`global_fetch_strictly_public` (`wrangler.toml`) ne se retire pas.** L'API est dans la zone d'où viennent les e-mails : sans
ce réglage, Cloudflare envoie l'appel du Worker droit à l'origine, sans la règle « Jeton d'origine api », et le conteneur
privé le refuse.

### Couper

`EMAIL_REPONSES_DOMAINE=` (vide), sur le conteneur de l'API ET dans le `.env.prod` de la machine des workers : plus aucun
e-mail ne part avec une adresse de réponse à nous, et l'interrupteur ne s'allume plus. Les réponses aux e-mails déjà
partis continuent d'arriver. Retirer la variable ensuite, sinon son défaut ne s'applique jamais.

### Retour arrière d'une image d'avant la 0394

Rien à défaire en base : l'ancien code ignore les colonnes et les tables. Les e-mails déjà partis gardent leur adresse
de réponse, que l'ancienne image ne sait pas recevoir : la porte rend 404, le Worker échoue, et l'expéditeur reçoit un
avis de non-remise. Éteindre d'abord les boîtes (`update email_accounts set reponses_dans_inbox = false`).

## 🔴 Dernière étape OBLIGATOIRE : le contrôle de fumée public

À lancer depuis un checkout qui possède Node et ses dépendances (par exemple le poste de développement) : le VPS
n'installe volontairement ni `node` ni `npm` sur l'hôte, ils vivent seulement dans les images Docker.

```bash
node scripts/fumee.mjs
```

Depuis le poste, PAS depuis le VPS : ce qu'on veut savoir, c'est ce que voit un client, à travers Cloudflare
et NPM. Il vérifie les trois adresses qui portent vraiment quelque chose, dont **le webhook Meta à l'adresse que
Meta appelle réellement** : `api.messagingme.app/webhooks/meta` depuis le 2026-10-15. `mba.messagingme.app` n'y
est plus sondé depuis le 2026-10-26 (lot 7 de la bascule) : plus rien ne l'appelait.

⚠️ **Ce n'est pas une formalité.** Le 502 par IP périmée est INTERMITTENT : absent au premier déploiement de
la journée, présent au second, sur exactement la même commande. Un conteneur `healthy` et un appel interne en
200 ne disent RIEN de ce que voit un client. Le script sort en code non nul et rappelle le remède
(`nginx -s reload`), qui n'est pas `docker network connect`.

⚠️ **À chaque déploiement de l'API, relire les fiches des clients OAuth** (Claude Code et claude.ai), depuis le
poste : `npm run oauth:fiches`. `src/oauth/clients.ts` les RECOPIE ; si Anthropic change une adresse de retour,
les connexions de Claude échouent sans rien dire. Code 1 : mettre à jour `CLIENTS_OAUTH` (et le CHECK de 0204 si
un identifiant change). Code 2 : claude.ai injoignable, à relancer.

## 🔴 Le SDK se publie APRÈS le déploiement de l'API, à la main

Le SDK (`sdk/`) embarque le contrat de l'API. Le publier avant le `up` de l'API qui porte ce contrat donnerait aux
intégrateurs des types pour des routes encore en 404. Donc, quand un lot change le contrat :

1. `npm run sdk:contrat` dans le commit qui change le contrat (sinon la CI est rouge), et monter la version de
   `sdk/package.json` si l'on veut la publier ;
2. déployer l'API comme d'habitude, contrôle de fumée compris ;
3. seulement ensuite : `gh workflow run sdk.yml --ref main`, puis lire le run.

Une version déjà publiée ne bouge plus : si son contenu change sans montée de version, le run échoue sans rien pousser.
Le run n'a d'effet que si le secret `SDK_DEPLOY_KEY` existe (commande de création dans `wip.md`, lot 16).

## 🔴 Le plugin Claude Code se publie APRÈS le déploiement de l'API, à la main

⚠️ La compétence `accompagner` nomme le Solo quel que soit le poste qui la génère (`dossierDuCsm`, `soloEnVente: true`,
lot 3 de la parité) : retirer le Solo de la vente, c'est aussi y poser `false` et republier le plugin.

Ses skills nomment des outils du serveur MCP : publié avant le `up` de l'API qui les porte, le plugin les appellerait
en vain. Donc, quand `plugin/` change :

1. monter la version de `plugin/.claude-plugin/plugin.json` (Claude Code fige une installation sur elle : sans montée,
   personne ne reçoit le changement), et relancer `npm run plugin:generer` si la FAQ a bougé ;
2. déployer l'API comme d'habitude si un outil a changé ;
3. seulement ensuite : `gh workflow run plugin.yml --ref main`, puis lire le run.

Une version déjà publiée ne bouge plus, comme pour le SDK. Le run n'a d'effet que si le secret `PLUGIN_DEPLOY_KEY`
existe : le dépôt `messagingme/messagingme-plugin` et sa clé de déploiement en écriture se créent une fois, par
Julien (commandes dans le journal, lot 10).

⚠️ **Les deux clés (`PLUGIN_DEPLOY_KEY`, `SDK_DEPLOY_KEY`) ne servent que si l'organisation `messagingme` autorise les
clés de déploiement** (réglages de l'organisation, page « Deploy keys »). Créée le 2026-10-31 avec ce réglage éteint,
elle a fait échouer la publication en « Permission … denied to deploy key » alors que la clé était la bonne :
`gh api orgs/messagingme --jq .deploy_keys_enabled_for_repositories` doit rendre `true`.

## ⚠️ Deux gestes qu'on oublie, et leur symptôme

**`up -d --build` OBLIGATOIRE dès que `web/next.config.mjs` bouge.** Les `rewrites` sont **gelés au build** de
l'image web : un simple `up -d` laisserait le proxy dans son état d'avant, et le chemin public `/r/:code`
rendrait un 404 Next, donc des liens de templates MORTS chez des destinataires réels.

**`users.password_hash` est un MIROIR transitoire** de `identities.password_hash` (migration 0072), gardé comme
chemin de retour. Ne pas le retirer tant que la confiance sur le multi-espaces n'est pas acquise, et ne jamais
l'utiliser comme source : `findIdentity` lit l'identité, pas le compte.

## 🔴 502 public juste après un `up --build`, alors que le conteneur est sain : NPM tient l'ANCIENNE IP

⚠️ **Corrigé à la source le 2026-10-03** : les quatre routes de `mba.` (`/api/backend/`, `/r/`, `/m/`, `/mcp`)
passent par une variable (`set $mba_api mba-api`), comme l'hôte `api.`. Si un 502 dure encore après un `up`,
chercher une route écrite EN DUR dans un `advanced_config`. La configuration d'avant est sauvegardée sur le VPS
(`/home/ubuntu/npm-backup-21-20261003T173529.json`).

Constaté le 2026-09-03. Après `up -d --build`, `mba-api` est `healthy`, mais `https://api.messagingme.app/health`
rend **502**. Ce n'est pas l'application, c'est nginx : recréer un conteneur lui donne une **nouvelle IP** sur
`mcp-robot_default`, et NPM a résolu son amont **au chargement de sa configuration**. Il tape donc une adresse
qui n'existe plus.

⚠️ **Le réflexe documenté ailleurs (`docker network connect`) ne suffit PAS ici**, et c'est ce qui fait perdre
du temps : le conteneur est DÉJÀ sur le bon réseau (`docker inspect` le montre), la commande ne fait rien, et
on cherche du côté de l'application. Ce qu'il faut, c'est recharger nginx :

```bash
sudo docker exec mcp-robot_nginx-proxy-manager_1 nginx -s reload
```

**Le diagnostic en deux commandes**, et c'est le geste à retenir bien au-delà de ce cas : comparer l'appel
INTERNE et l'appel PUBLIC isole la couche coupable d'un coup.

```bash
sudo docker run --rm --network mcp-robot_default curlimages/curl -s -o /dev/null -w '%{http_code}\n' http://mba-api:8095/health
curl -s -o /dev/null -w '%{http_code}\n' https://api.messagingme.app/health
```

Interne 200 + public 502 = le proxy. Interne 502 = l'application. (Rappel : Cloudflare remplace le corps de
toute réponse 5xx par sa page d'erreur, donc le corps public n'apprend rien.)

## 🔴 Ajouter une copie d'API ou un worker : le budget de la base AVANT le conteneur

Chaque processus ouvre son propre pool, et leur SOMME doit tenir dans les connexions de la base de production, DEUX
versions de l'API comptées pendant un déploiement. Dans cet ordre :
1. Une copie d'API de plus : `max_scale` dans `ops/scaleway/conteneur-api.json`. Un worker de plus est un RÔLE de plus
   (`src/worker/roles.ts`), jamais une seconde copie d'un rôle : son service dans
   `ops/scaleway/docker-compose.workers.yml`, avec son `WORKER_ROLE` (absent, il les prend TOUS), son `DB_POOL_MAX`,
   son `PGBOSS_MAX` et ses limites.
2. `npx vitest run tests/deploy-scaleway.test.ts` : il refuse un réglage qui dépasse la base, ou une copie d'API trop
   petite pour ses opérations lourdes.
3. S'il refuse : réduire les pools, ou changer la gamme de la base (Scaleway en tire `max_connections`). La valeur se
   RELIT en base avant de changer la constante du test : un réglage enregistré n'est pas un réglage appliqué.

## Restauration / reprise après sinistre (DR)

L'app est sans état hors de la base et du bucket des médias : la reprise = restaurer la base, puis repointer l'app.

### Ce qu'il faut sauvegarder (deux choses distinctes)
1. **La base** : `mm-prod-db` porte `public` (tables mba + `schema_migrations`), `pgboss` (files) et `salesforce` (l'app
   Salesforce, sans clé étrangère vers `public`) ; le connecteur HubSpot a la sienne, `mm-hubspot-db`.
2. **Les secrets, HORS base et HORS git** : les variables secrètes du conteneur et `/opt/messagingme/.env.prod` de la
   machine des workers (`AUTH_SECRET`, `META_ACCESS_TOKEN`, `ENCRYPTION_KEY`…), plus ceux du connecteur. 🔴 **Sans
   `ENCRYPTION_KEY`, tous les secrets chiffrés en base sont INDÉCHIFFRABLES même après une restauration parfaite** :
   jetons et PIN des numéros (`waba_credentials`), mots de passe SMTP, seconds facteurs, jetons RCS, Channels Me et
   publicité, clés d'IA par espace, secrets Salesforce. `AUTH_SECRET` perdu = toutes les sessions invalidées
   (reconnexion). 🔴 **La copie de la clé hors de la production se PROUVE par son empreinte** (les 16 premiers
   caractères du SHA-256 de la valeur, calculés de chaque côté) : une copie « au coffre » déclarée le 2026-09-23 s'est
   révélée introuvable le 2026-10-14 ; recopiée par Julien dans son gestionnaire de mots de passe le même jour,
   empreinte identique à celle de la production.

### Restaurer
- **Un sinistre** : un instantané restauré en une nouvelle instance, puis l'app remise en service dessus (« Chez
  Scaleway », ci-dessous, les étapes DANS L'ORDRE).
- **Un dégât localisé** : la même restauration, vers une base JETABLE, puis une recopie ciblée. JAMAIS de restauration en
  place sur la production.
- **Changer d'hébergeur**, par `pg_dump` : `vector`, `pg_trgm` et `unaccent` se créent AVANT `pg_restore`, car un dump par
  schémas ne porte pas les extensions. Puis `pg_restore --no-owner --no-privileges` ; la seule erreur attendue est
  `schema "public" already exists`.
- ⚠️ **Migrations FORWARD-ONLY** (`db/migrate.ts`, aucun `*.down.sql`) : une migration destructrice ne se défait pas
  par le code, seulement par une restauration de données ou une migration compensatoire écrite à la main.
- ⚠️ **Un essai sur une copie** : l'API n'y démarre que si `pgboss` est à sa version, et un worker n'y tourne qu'en
  `DRY_RUN=true` (sinon il reprend les campagnes et ENVOIE).

### L'exercice (non destructif, cible JETABLE, jamais la prod)
`docs/prive/conformite/outils/exercice-restauration.sh` (hors dépôt) restaure l'instantané le plus récent en une instance
temporaire, la compare à la production en lecture seule, puis la supprime. **Dernier exercice : 2026-12-08, réussi**, base
prête en 3 min 44 s, données complètes jusqu'à l'heure de la sauvegarde. ⚠️ Il prouve les DONNÉES, pas la reprise : il
compte les lignes sans déchiffrer un seul secret, et joint la base sans contrôler l'adresse de son certificat. Restent à
exercer le renouvellement de ce certificat, le déchiffrement, puis la bascule de l'app. À refaire après chaque changement
d'hébergement de la base, et au moins une fois par trimestre.

### Chez Scaleway (le connecteur depuis le 2026-10-15, Messaging Me depuis le 2026-10-26)

La base managée porte ses propres sauvegardes. 🔴 **Les AUTOMATIQUES sont des INSTANTANÉS du volume** (disque SBS),
nommés `<instance>_autobackup` : un par jour à l'heure de création de l'instance (12 h 40 UTC pour `mm-prod-db`, 20 h UTC
pour `mm-hubspot-db`, `backup_schedule`), gardés 3 jours depuis le 2026-10-27 (7 avant, décision de Julien pour le
coût), dans la région. Ils se lisent par `scaleway-cli rdb snapshot
list instance-id=<base> region=nl-ams` : **`rdb backup list` ne les montre PAS** (lue seule, elle a fait croire le
2026-10-26 que les deux bases n'avaient aucune sauvegarde). Un instantané se restaure en une NOUVELLE instance.
Les sauvegardes LOGIQUES sont manuelles (`scaleway-cli rdb backup create
instance-id=<base> database-name=rdb name=<nom> expires-at=<date> region=nl-ams`, expiration à 7 jours au plus, § 7.2
de l'architecture cible) et se restaurent dans une base existante. Une procédure pour chacun, ci-dessous. ⚠️ Après une
bascule ou une restauration vers une nouvelle instance, en faire une dans la foulée : le prochain instantané part à
l'heure de l'instance, pas à celle de la mise en service.

**Restaurer un instantané**, le chemin d'un sinistre (étapes 1 et 2 jouées à l'exercice du 2026-12-08, 3 JAMAIS) :
1. `scaleway-cli rdb snapshot restore <instantané> instance-name=<nom> node-type=db-dev-m region=nl-ams` : une nouvelle
   instance, avec les comptes et les mots de passe de la source, prête en quelques minutes.
2. 🔴 **Ses accès** : elle naît avec un accès PUBLIC, ouvert à toutes les adresses, et sans accès privé. Supprimer le
   premier dès qu'elle est prête (`rdb endpoint delete`), créer le second dans `mm-prive` (`rdb endpoint create
   <instance> private-network.private-network-id=<mm-prive> private-network.enable-ipam=true region=nl-ams --wait`), puis
   relire `rdb instance get` : aucun accès public ne doit rester.
3. 🔴 **Son certificat ne couvre que ses adresses publiques** (constaté à l'exercice), or l'API et les workers contrôlent
   l'adresse (`src/db/ssl.ts`) : tel quel, ils refusent la base. Le RENOUVELER une fois l'accès privé créé (`rdb instance
   renew-certificate`, que Scaleway conseille quand on ajoute un accès), le lire (`rdb instance get-certificate`), et
   vérifier que l'adresse privée y est : `openssl x509 -noout -ext subjectAltName`. Si elle n'y est pas : une sauvegarde
   logique de cette instance, restaurée dans une instance née privée, par la procédure suivante.
4. Vérifier, puis remettre en service : les étapes 4 et 5 de la procédure suivante.

**Restaurer une sauvegarde logique**, la procédure éprouvée le 2026-10-15 sur la base du connecteur :
1. Une instance de même moteur dans `mm-prive` (adresse privée seule), qui porte les MÊMES UTILISATEURS que la
   source (`mmhs_admin` pour le connecteur), puisque la sauvegarde leur attribue chaque objet.
2. La base cible CRÉÉE d'abord (`rdb database create`), puis les droits de l'utilisateur dessus (`rdb privilege set
   ... permission=all`) : la restauration écrit DANS une base existante.
3. `scaleway-cli rdb backup restore <sauvegarde> instance-id=<cible> database-name=<base> region=nl-ams --wait`.
4. 🔴 **Vérifier par le catalogue** (`pg_namespace`, `pg_class`) que les schémas sont là : sans la base cible ou sans
   le propriétaire d'origine, Scaleway déclare la restauration `ready` SANS RIEN AVOIR ÉCRIT (vécu deux fois le
   2026-10-15). Puis compter table par table contre la source, et déchiffrer les secrets avec la même
   `ENCRYPTION_KEY` (pour le connecteur, ses jetons HubSpot ; pour Messaging Me,
   `docs/prive/bascule/verifier-dechiffrement.mts`, hors dépôt : sa garde n'accepte que l'adresse de `mm-prod-db`, y
   mettre celle de la base restaurée).
5. Remettre en service : une nouvelle instance a une NOUVELLE ADRESSE et un NOUVEAU CERTIFICAT. Le certificat vit dans
   l'image : le committer dans `certs/`, sous un nouveau nom. L'adresse (`DATABASE_URL`) et le chemin du certificat
   (`DB_SSL_CA_FILE`) se changent dans les variables du conteneur ET dans le `.env.prod` de la machine. 🔴 **L'ordre
   dépend de l'ancienne base** :
   - **elle ne répond plus** (un sinistre) : les variables D'ABORD, puis le workflow, sans migration. Il relance les
     workers avant l'API et s'arrête s'ils ne démarrent pas : lancé le premier, il resterait sur des workers qui visent
     la base morte, et l'API ne recevrait jamais le certificat ;
   - **elle répond encore** (un changement voulu) : le workflow d'abord, puis les variables, et recréer les workers.

⚠️ **Une copie par `pg_restore` dans `rdb`** (celle du jour J) rend une erreur de plus que dans une base créée par
`mba_admin` : `must be owner of schema public` sur `COMMENT ON SCHEMA public`, `rdb` appartenant au superadministrateur
de Scaleway. Elle est sans effet, `pg_restore` restaure tout le reste ; un script qui n'attend que « schema public
already exists » doit l'accepter aussi, sinon il s'arrête avant ses vérifications (vécu le 2026-10-26).

**Dernière vérif DR chez Scaleway : 2026-10-15, réussie, sur la base du connecteur** (63 Ko). Sauvegarde manuelle
14 s ; instance jetable prête en 250 s ; restauration 28 s ; vérification 3 s : 20 tables et 247 lignes identiques à
la source, **2 jetons HubSpot sur 2** déchiffrés avec la clé du connecteur, **0 sur 2** avec une clé fausse. Le
chemin des données tient en cinq minutes à cette taille ; le redéploiement pour le nouveau certificat s'y ajoute.

**Puis le même jour, sur les VRAIES données de Messaging Me** : copiées de Supabase dans une base `repetition` de
l'instance de production (`mm-prod-db`), sauvegardées par Scaleway (15 s, 24,7 Mo), restaurées dans une base jetable
créée AVEC l'utilisateur `mba_admin` (propriétaire de chaque objet de la copie) et une base cible créée d'abord :
base jetable prête en 192 s, restauration 16 s, vérification 6 s. Le catalogue porte les 124 tables et les
extensions (`vector`, `pg_trgm`, `unaccent` : la sauvegarde logique de Scaleway les recrée), les comptes sont
identiques table par table (55 089 lignes), **30 secrets sur 30** se déchiffrent avec la vraie clé, **0 sur 30**
avec une fausse. ⚠️ Ce contrôle tourne dans l'image de l'API, sous un utilisateur non root : un certificat monté en 600 y
rend EACCES.

## Scaleway : le socle et le bouton de déploiement

La cible et ses raisons : `docs/ARCHITECTURE-CIBLE.md` (§7, §10, §10 bis). Le plan : lot 3 de
`docs/superpowers/plans/2026-10-14-avant-bascule-scaleway.md`. Ici, la seule procédure.

🔴 **TOUT EST À AMSTERDAM (`nl-ams`), PAS À PARIS** (décision de Julien du 2026-10-14). Paris refusait toute nouvelle
machine à un compte neuf (quotas à 0, puis rupture de stock confirmée par le support) ; ce qui y avait été créé le
matin est supprimé. Le réseau privé et la base sont RÉGIONAUX : une ressource créée hors de `nl-ams` ne les verrait pas.

### Ce qui existe (créé le 2026-10-14, projet « Messaging Me App », région `nl-ams`)

| Ressource | Nom | Zone | Note |
|---|---|---|---|
| VPC et réseau privé | `mm-vpc`, `mm-prive` | `nl-ams` | 172.16.0.0/22, adresses attribuées par l'IPAM |
| Registre privé | `rg.nl-ams.scw.cloud/messagingme` | `nl-ams` | image `mba:<sha complet>` |
| Bucket des médias | `mm-medias-prod` (Object Storage, créé le 2026-10-27) | `nl-ams` | privé (seul le propriétaire en ACL, lecture anonyme en 403), sans versions : un fichier effacé l'est vraiment ; lot A des médias, plus bas |
| Espace de conteneurs | `messagingme` | `nl-ams` | le conteneur de l'API `mba-api` y est créé : privé, rattaché à `mm-prive` ; sa TAILLE se déclare dans `ops/scaleway/conteneur-api.json` (de 1 à 2 copies avec un pool de 20 depuis le 2026-12-09, décision de Julien après les incidents 20 et 21 : la 3e copie ne s'était jamais ouverte ; de 1 à 3 avec un pool de 12 avant ; sonde HTTP sur `/live` ; pools et plafond), que le workflow applique à chaque déploiement en complétant les variables du script sans les remplacer. ⚠️ Le minimum à 1 garde aussi le conteneur d'ESSAI allumé (environ 40 € par mois) dès le prochain déploiement |
| Passerelle | `mm-passerelle` (VPC-GW-S) | `nl-ams-2` | bastion SSH sur le port 61000, NAT et route par défaut vers `mm-prive` |
| Base JETABLE | `mm-banc` (PostgreSQL 17, DB-DEV-M) | `nl-ams` | adresse privée seule, disque chiffré, sauvegardes en région ; mot de passe dans Secret Manager `mm-banc-db-admin` ; à supprimer après les lots 3 et 4 |
| Base de PRODUCTION | `mm-prod-db` (PostgreSQL 17, DB-DEV-M depuis le 2026-10-27, DB-PRO2-XXS avant ; créée le 2026-10-15) | `nl-ams` | adresse privée seule (172.16.0.8), disque bloc chiffré de 20 Go (`sbs_15k` depuis le 2026-10-27 : les accusés d'une campagne y sont bornés par l'écriture du journal de la base, banc du même jour), sauvegardes quotidiennes en région gardées 3 jours (7 jusqu'au 2026-10-27) ; 150 connexions dont 3 réservées (200 en DB-PRO2-XXS : Scaleway règle `max_connections` selon la gamme, à relire et à reporter dans `tests/deploy-scaleway.test.ts` à chaque changement) ; mot de passe de `mba_admin` dans Secret Manager `mm-prod-db-admin` ; VIDE jusqu'au jour J, les données arrivent dans `rdb` |
| Machine des workers | `mm-workers` (DEV1-M depuis le 2026-10-27, PRO2-XXS avant ; Ubuntu 24.04) | `nl-ams-2` | sans adresse publique, disque de 20 Go ; Docker et Compose posés au premier démarrage (cloud-init) ; un changement de gamme se fait machine arrêtée (`instance server stop`, `update commercial-type=`, `start`), conteneurs repartis seuls (`unless-stopped`) : 52 s de coupure le 2026-10-15, environ une minute le 2026-10-27 |

Les identifiants se lisent par `scaleway-cli <produit> ... list` dans la région ou la zone ci-dessus, et les adresses
privées par `scaleway-cli ipam ip list private-network-id=<mm-prive> region=nl-ams`.

### Les gestes uniques de Julien (aucun secret ne passe par Claude ni par GitHub)

1. ✅ Une application IAM `github-deploy` : `ContainerRegistryFullAccess` et `ContainersFullAccess` sur le projet,
   plus `VPCGatewayFullAccess` (ouvrir et refermer le bastion à l'adresse du runner, 2026-10-26 ; aucun droit plus
   fin n'existe), RIEN sur Secret Manager ni sur IAM. La même clé sert au workflow du connecteur HubSpot. Sa clé secrète est le secret `SCW_SECRET_KEY` de l'environnement GitHub
   `scaleway` : `gh secret set SCW_SECRET_KEY --env scaleway --body (Get-Clipboard)`.
2. ✅ Une paire de clés SSH dédiée au déploiement (`github-deploy-scaleway`) : la PUBLIQUE dans les clés SSH du projet
   AVANT la création de la machine (Scaleway ne les injecte qu'au premier démarrage), la PRIVÉE en secret
   `DEPLOY_SSH_KEY` de `scaleway`, puis effacée du poste. ⚠️ Le bastion ne connaît une clé ajoutée au projet qu'après
   `scaleway-cli vpc-gw gateway refresh-ssh-keys <passerelle> zone=nl-ams-2`.
3. ✅ L'environnement GitHub `scaleway` (jamais `production`, piège plus bas), avec Julien en relecteur obligatoire,
   limité à la branche `main`, et ses variables `SCALEWAY_BASTION` (`<ip de la passerelle>:61000`),
   `SCALEWAY_WORKERS_IP` (l'adresse PRIVÉE de la machine), `SCALEWAY_KNOWN_HOSTS`, une fois le conteneur créé,
   `SCALEWAY_CONTAINER_ID`, et `SCALEWAY_GATEWAY_ID` (l'identifiant de la passerelle : c'est elle qui fait gérer la
   liste du bastion par le workflow, voir plus bas). `SCALEWAY_KNOWN_HOSTS` porte une ligne par hôte, au format de `known_hosts` :
   `[<ip de la passerelle>]:61000 ssh-ed25519 …` pour le bastion, `<ip privée> ssh-ed25519 …` pour la machine,
   relevées à la première connexion depuis le poste et comparées aux empreintes annoncées.
4. Sur la machine : une clé de LECTURE du registre (application IAM `workers-registre`, `ContainerRegistryReadOnly`
   sur le projet), posée par `docker login rg.nl-ams.scw.cloud -u nologin` (la clé du workflow ne quitte jamais
   GitHub) ; puis `/opt/messagingme/.env.prod` (propriétaire root, droits 600), ses valeurs SANS guillemets : la
   migration le lit par `docker run --env-file`, qui les garde, quand compose les retire. Le workflow refuse le
   fichier sinon.
5. Les variables secrètes du conteneur de l'API.

🔴 **Le script des secrets ne pose JAMAIS `DB_POOL_MAX`, `DB_POOL_RECEPTION_MAX`, `API_COPIE` ni
`API_PLAFOND_GLOBAL_PAR_10S`**, ni en clair ni en secret : ils viennent de `ops/scaleway/conteneur-api.json`, que le
workflow applique à chaque déploiement, et le jour J se termine donc par un lancement du workflow. La même clé posée
des deux côtés n'a pas de comportement documenté. ⚠️ La fusion est ADDITIVE : retirer une clé du fichier ne la retire
pas du conteneur, il faut l'y effacer à la main.

⚠️ **Les gestes 4 et 5 portent la configuration de PRODUCTION depuis le 2026-10-26**, posée par le script de Julien
(`docs/prive/bascule/poser-production.cjs`, hors dépôt), qui la construit depuis le `.env.prod` du VPS : la base neuve
et son certificat, sans pooler (`APP_DATABASE_URL` retirée), `PORT` hors du conteneur (Scaleway le réserve), et
`mba-application` jointe depuis le conteneur par l'adresse privée de la machine (`http://172.16.0.4:8090`). Trois
variables en clair dans le conteneur (`NODE_ENV`, `DRY_RUN`, `DB_SSL_CA_FILE`), toutes les autres en secret ; l'API v1
prend les secrets en OBJET (nom vers valeur), la liste de paires était la forme de la v1beta1. La configuration d'essai
du 2026-10-14 reste sur la machine en `.env.prod.essai`. Le conteneur et la machine partagent `ENCRYPTION_KEY` et
`AUTH_SECRET` : une différence entre eux casse le déchiffrement ou les sessions.
6. Une application IAM `cloudflare-origine`, avec `ContainersPrivateAccess` pour seul droit : sa clé secrète va dans
   la règle Cloudflare qui écrase `X-Auth-Token` (`docs/ARCHITECTURE-CIBLE.md` §7.3).
7. ✅ (2026-10-27) Une application IAM `mm-medias`, avec pour seuls droits, sur le projet « Messaging Me App », ceux des
   OBJETS : `ObjectStorageBucketsRead` (le listage : sans lui, la suppression d'un espace ne retrouve pas ses fichiers),
   `ObjectStorageObjectsRead`, `ObjectStorageObjectsWrite`, `ObjectStorageObjectsDelete` ; jamais créer, supprimer ni
   régler un bucket. Sa clé est rattachée au projet « Messaging Me App » pour Object Storage (la question posée à sa
   création) : rattachée ailleurs, elle ne verrait pas le bucket. Chez Scaleway, une politique de bucket ne remplace pas ces droits, elle s'y ajoute, et
   elle coupe l'accès à tout principal qu'elle ne nomme pas : elle n'est pas utilisée. Ce qui borne la clé, c'est que
   `mm-medias-prod` est le SEUL bucket du projet ; un autre bucket dans ce projet remettrait ce choix en cause. Sa clé et
   les quatre autres variables `OBJETS_*` (`https://s3.nl-ams.scw.cloud`, `nl-ams`, `mm-medias-prod`) partent ENSEMBLE
   dans les secrets du conteneur et dans le `.env.prod` de la machine : le démarrage refuse un réglage partiel. La
   suite : « Les médias au bucket », plus bas.

⚠️ **Chaque clé d'API Scaleway a une date d'expiration** (`github-deploy`, `workers-registre`, `cloudflare-origine`),
lisible dans IAM, onglet API keys : la renouveler AVANT, sinon le déploiement, la mise à jour des workers ou l'accès de
Cloudflare s'arrêtent ce jour-là.

### Déployer, et revenir en arrière

`gh workflow run deploy-scaleway.yml --ref main -f migration=aucune`, puis l'approbation dans GitHub. La migration se
choisit à chaque fois (`aucune`, `avant`, `apres`), selon la règle « l'ancien code survit-il ? » de `CLAUDE.md` : le
menu s'ouvre sur `choisir`, que le workflow refuse avant toute construction (décision de Julien du 2026-10-14). Un
retour arrière : le même workflow avec `-f commit=<sha plus ancien>`, après la vérification contre ce que les
migrations appliquées depuis ont resserré. Le workflow refuse un commit hors de l'histoire de `main`, une
configuration incomplète et un `.env.prod` absent ou à guillemets ; l'ordre est la migration « avant », les workers,
l'API, la migration « après ». L'API ne change d'image que si chaque worker a annoncé son démarrage puis n'a pas
redémarré pendant 30 secondes. Elle reçoit dans le MÊME appel sa taille déclarée (`ops/scaleway/conteneur-api.json` :
copies, processeur, mémoire, sonde HTTP sur `/live`, pools, nom des copies, plafond global), ses variables COMPLÉTANT
celles du script, et le workflow la RELIT une fois prête : un écart avec le fichier le fait échouer.
`tests/deploy-scaleway.test.ts` le tient, budget de connexions compris. ⚠️ Un retour arrière réapplique le fichier DE
CE COMMIT ; un commit antérieur au 2026-10-15 n'a pas ce fichier, et la construction échoue franchement sur sa copie,
avant de toucher à quoi que ce soit.

⚠️ **La machine des workers purge ses images à la fin d'un déploiement RÉUSSI** (2026-11-06, les deux workflows, mba
et le connecteur) : `docker image prune -af`, après les workers, l'API et la migration « après », jamais avant. Tant
que le nouveau n'est pas prouvé, l'image précédente reste sur la machine pour revenir en arrière ; un déploiement en
échec ne purge donc rien. `prune -a` ne retire que les images sans conteneur, celles en service de l'autre dépôt
restent ; le registre garde toutes les versions. Une purge en échec ne fait qu'un avertissement dans le run. Pourquoi :
56 images jamais purgées ont rempli le disque de 17 Go et fait échouer le `pull` du connecteur (l'ancien filtre
`until=168h` de mba gardait toute image construite dans la semaine). Disque plein quand même : `df -h /` et
`docker system df` sur la machine, puis la même commande à la main.

⚠️ **Épingler le commit, et regarder ce qui attend déjà** (2026-10-26). Sans `-f commit=<sha complet>`, le workflow
prend la tête de `main` au moment où il part : le lot d'une autre session poussé entre-temps part avec lui, sous un
accord qui n'était pas le sien. Et un déploiement en attente d'approbation TIENT le groupe de concurrence
`deploiement-scaleway` (`cancel-in-progress: false`) : le suivant reste `pending` derrière lui, sans rien signaler,
tant que Julien ne l'a pas approuvé ou rejeté. Avant d'en lancer un, `gh run list --workflow deploy-scaleway.yml` : un
run `waiting` se règle d'abord, et Julien reçoit les deux liens.
⚠️ **Un run figé `queued` SANS AUCUN JOB n'est pas un run en attente** (2026-12-07, run 47899901279, figé deux heures par
GitHub). Ni « Cancel workflow » (« failed to cancel ») ni Claude (garde-fou) ne l'annulent, et il ne bloque pas un
nouveau lancement, qui part aussitôt. Mais s'il se réveille, il redéploie SON commit, plus ancien : ne jamais
l'approuver. Il se supprime par `gh api -X POST repos/messagingme/messagingme-mba/actions/runs/<id>/force-cancel`,
lancé par Julien. Avant de lui demander un clic sur un run, lire ses jobs (`gh run view <id> --json status,jobs`).

**Après un déploiement, les gestes qui restent à la main** (les mêmes qu'au temps du VPS) :
- le contrôle de fumée public, `node scripts/fumee.mjs`, depuis le poste ;
- `npm run oauth:fiches`, depuis le poste ;
- les fiches d'aide : le workflow les charge lui-même depuis le 2026-11-24 (étape « Charger les fiches d'aide de
  cette version », après l'API ; un échec y est un avertissement, journal sur la machine dans `/root/aide-<sha>.log`).
  À la main, seulement pour relancer après cet avertissement, avec l'image déployée, étiquetée au SHA COMPLET du
  commit :
  `ssh -J bastion@<ip de la passerelle>:61000 root@<ip privée> "docker run --rm --env-file /opt/messagingme/.env.prod rg.nl-ams.scw.cloud/messagingme/mba:<sha complet> npm run aide:charger"`.
  Sa relecture en lecture seule passe par un script envoyé sur la machine et monté dans le conteneur
  (`-v /root/<script>:/app/<script>:ro`, puis `npx tsx <script>`) : l'utilisateur du conteneur n'est pas root, et un
  fichier écrit sous `umask 077` lui rend `EACCES` (`chmod 644`, il ne porte aucun secret) ; il s'efface après.

### Les médias au bucket (lot A des médias)

L'ordre, et ce que chaque pas laisse si on s'arrête là :
1. Déployer le code avec `migration=avant` (0256 : `bytes` nullable, `cle_objet`, le CHECK « l'un ou l'autre »). Sans
   les variables `OBJETS_*`, il fait exactement comme avant : tout reste en base.
2. Poser les cinq variables (geste 7, `node docs/prive/medias/poser-objets.cjs`, hors dépôt, qui demande les deux clés
   puis prouve par leurs empreintes argon2id que les secrets renvoyés sont ceux du conteneur) : les
   WORKERS d'abord (le `.env.prod` de la machine, puis leur recréation), le conteneur de l'API ENSUITE. Un worker qui a
   le magasin lit la base comme avant ; une API qui déposerait au bucket avant eux laisserait un worker incapable de
   lire un fichier neuf, et un bloc « message rapide » qui le porte refuserait l'envoi. Dès lors, tout fichier NEUF va
   au bucket, et la lecture sait faire les deux.
3. Sonder le bucket depuis la machine, avec la vraie clé : déposer, lire, lister, effacer sous `essais/`, et le refus
   de créer un bucket. Puis prouver que l'API lit et écrit le bucket : une image NEUVE déposée par la console, donc
   jamais vue de Cloudflare, ouverte par son adresse `/m/` : 200 et `cf-cache-status` à `MISS`, et sa fiche porte une
   `cle_objet`. Une image déjà vue répond depuis le cache de Cloudflare sans toucher l'origine, et ne prouve rien.
4. Recopier l'existant, sur la machine. L'image ne porte pas `scripts/` : y copier le script de la révision déployée,
   puis le monter : `docker run --rm --env-file /opt/messagingme/.env.prod -v
   /opt/messagingme/sondes/medias-vers-objets.mts:/app/scripts/medias-vers-objets.mts:ro <image> npx tsx
   scripts/medias-vers-objets.mts` (`--espaces=<id>` pour un premier espace seul). Rejouable ; chaque objet est relu,
   octet par octet, avant que la base ne soit vidée ; la sortie dit « encore en base 0 », sinon on relance et on lit
   ses échecs. Le 2026-10-27, `node docs/prive/medias/recopier.cjs` (hors dépôt, lancé par Julien) a tout enchaîné : un
   canari d'une image, cette image ouverte par son adresse publique (servie par l'origine), puis le reste.
5. Rejouer l'épreuve de la médiathèque froide (`docs/ARCHITECTURE-CIBLE.md` § 11) : aucune attente du pool de l'API.
6. Plus tard, dans un déploiement à part : la migration A2 retire `bytes`, et les variables deviennent obligatoires.

🔴 **Le retour arrière par l'image s'arrête au pas 2.** Dès qu'une fiche porte une `cle_objet` (le premier dépôt après
la pose des variables), une image d'avant 0256 servirait ces fichiers en 200 VIDES, que Cloudflare garderait un jour,
et sa purge effacerait leurs fiches sans leurs objets. Après le pas 2, on avance. Retirer les variables ne ramène pas
non plus les fichiers en base : ceux du bucket ne se lisent plus (erreur à chaque lecture, jamais un 404 muet).

### Le connecteur HubSpot chez Scaleway (lot 5, 2026-10-15)

| Ressource | Nom | Note |
|---|---|---|
| Base | `mm-hubspot-db` (PostgreSQL 17, DB-DEV-S) | adresse privée seule (172.16.0.7), disque chiffré, sauvegardes en région ; mot de passe de `mmhs_admin` dans Secret Manager `mm-hubspot-db-admin` ; certificat dans `certs/` du dépôt du connecteur |
| Conteneur de l'API | `mm-hubspot-api` | privé, 1 Go et 560 mvCPU, toujours une copie (min 1, max 1), port 8096 ; domaine `mm-hubspot.messagingme.app` |
| Worker | `mm-hubspot-worker` sur `mm-workers` | `/opt/mm-hubspot` : le compose du dépôt du connecteur, `.env.prod` (root, 600) |
| Cloudflare | `mm-hubspot` en CNAME vers le conteneur, nuage orange | règle « Jeton d'origine mm-hubspot » : `X-Auth-Token` = clé `cloudflare-origine`, posée en Set static (elle écrase celle d'un client) |

- **Déployer** : `gh workflow run deploy-scaleway.yml -R julienmessagingme/mm-hubspot --ref main -f migration=aucune`,
  après l'accord de Julien. Pas de bouton d'approbation : GitHub la réserve aux offres payantes sur un dépôt privé.
- **Ses secrets** (base, `INGEST_SECRET`, `SERVICE_SECRET`, OAuth HubSpot, `ENCRYPTION_KEY`) ont été posés par un
  script lancé par Julien, qui les lit sur le VPS et au coffre sans les afficher. Messaging Me l'appelle par son nom
  public : `HUBSPOT_SERVICE_URL=https://mm-hubspot.messagingme.app`, `CONNECTOR_PUSH_URL=.../ingest` ; il rappelle
  Messaging Me par `MBA_BASE_URL=https://api.messagingme.app`.
- **Retour arrière, tant que le VPS le garde** : l'enregistrement `mm-hubspot` repasse en A vers l'adresse du VPS
  (nuage orange), `sudo docker compose start` dans `/home/ubuntu/mm-hubspot`, et les deux adresses de Messaging Me
  reprennent leur valeur interne (copie `.env.prod.avant-lot5-20261015`) avant un `--force-recreate`. Les données
  écrites chez Scaleway entre-temps seraient perdues : les recopier d'abord.
- **Les pièges du jour** : le domaine d'un conteneur se déclare APRÈS que le nom pointe vers lui ET que le
  conteneur est prêt (déclaré avant, il passe en erreur, et il faut le supprimer puis le recréer) ; depuis Git Bash,
  une valeur `/app/...` passée à `scaleway-cli` arrive en `C:/Program Files/Git/app/...` (`MSYS_NO_PATHCONV=1`) ; un
  workflow d'un dépôt PRIVÉ ne peut pas `git fetch` après un checkout sans identifiants ; `container update` rend
  les variables secrètes sous forme d'objet, et refuse toute modification tant que le conteneur redémarre.

### Les pièges relevés le 2026-10-14

- 🔴 **L'environnement GitHub du déploiement s'appelle `scaleway`, JAMAIS `production`.** GitHub ne distingue pas
  la casse des noms d'environnement, et `Production` existe déjà dans ce dépôt : Vercel l'a créé le 2026-09-03, sans
  aucune règle de protection (l'API le rend quand on lui demande `production`, mesuré le 2026-10-14). Un job qui
  s'y réfère part sans l'approbation de Julien, et un `--env production` y rangerait les secrets, sans erreur.
- 🔴 **Les journaux des workers ne s'impriment jamais dans le workflow** : ils portent des données de clients, et le
  journal d'un dépôt public est lisible par tous. Ils se lisent sur la machine, par le bastion (`docker logs
  mba-worker`).
- **La CLI de Scaleway rend le code 0 même en ERREUR avec `-o json`** (rupture de stock, quota) : tester le
  contenu de la réponse (`"error"`, absence d'`"id"`), jamais le seul code de sortie. Et une suppression RÉUSSIE
  répond `"message": "... successfully deleted"` : un contrôle sur `"message"` seul la prend pour une erreur (vécu).
  `instance private-nic create` range l'identifiant sous `private_nic.id`, pas à la racine.
- **L'API des conteneurs est en `v1`** : la `v1beta1` n'a pas de `/redeploy` (mesuré sans clé le 2026-10-14 : 404 en
  `v1beta1`, 401 en `v1`). Le workflow ne s'en sert plus : un PATCH redéploie même à valeurs identiques (mesuré le
  2026-10-15), donc l'image et la taille partent en un seul PATCH. Un objet `liveness_probe` envoyé REMPLACE l'ancien
  (la sonde TCP par défaut est devenue HTTP, mesuré le même jour sur le conteneur d'essai).
- **Un compte neuf avait ses quotas d'Instances à 0 dans les trois zones de Paris**, ouverts ailleurs, et le support
  a répondu rupture de stock à Paris : c'est ce qui a envoyé la cible à Amsterdam. L'onglet Quotas de l'Organization
  Dashboard les montre (décocher « Show used quotas only », sinon la liste est vide).
- 🔴 **LE BASTION N'EST OUVERT QU'AUX ADRESSES DE SA LISTE** (décision de Julien du 2026-10-26) : le poste de Julien
  en permanence, et l'exécuteur GitHub le temps d'un déploiement. En place depuis le 2026-10-26 au soir, prouvé par un
  déploiement du connecteur liste fermée. Les deux workflows (celui-ci et celui du connecteur) ajoutent l'adresse de
  leur exécuteur avant le premier SSH et la retirent à la fin, même sur un échec ou une annulation (étapes « Ouvrir le
  bastion » et « Refermer le bastion »), sans jamais remplacer la liste : un PUT effacerait l'adresse permanente.
  `SCALEWAY_GATEWAY_ID` est exigée. Les clés SSH du projet restent exigées en plus. Mesuré : une adresse hors liste
  n'obtient même pas de connexion (le délai expire, les paquets sont jetés) ; un ajout ou un retrait passe la
  passerelle en `configuring` environ 5 secondes ; l'adresse est stockée telle qu'envoyée (`x.x.x.x/32`), et le
  retrait prend la barre encodée (`%2F`). Trois gestes, dans la console Scaleway (Network, Public Gateways, zone
  AMS 2, `mm-passerelle`, section SSH bastion, « Allowed IPs ») ou par l'API
  (`/vpc-gw/v2/zones/nl-ams-2/gateways/<id>/bastion-allowed-ips`) :
  - **l'adresse du poste a changé** (le bastion refuse depuis chez Julien) : y ajouter la nouvelle, retirer l'ancienne.
    La production n'en souffre pas, et les déploiements GitHub continuent ;
  - **« Refermer le bastion » a échoué** (l'erreur du journal nomme l'adresse) : retirer cette adresse à la main ;
  - **retour arrière** : remettre `0.0.0.0/0` dans la liste.
- `vpc-gw` n'a pas de sous-commande `wait` (relire par `get`), et `rdb instance get` répond « transient state »
  tant que la base se crée.
- **Le certificat de la base se met dans l'image**, comme celui de Supabase (`certs/`, `DB_SSL_CA_FILE`) : c'est un
  certificat public, PROPRE À CHAQUE BASE (auto-signé, valable dix ans), lu par `scaleway-cli rdb instance
  get-certificate`. Celui de la base jetable (`certs/scaleway-mm-banc.crt`) couvre son adresse PRIVÉE, vérifié le
  2026-10-14 ; il cite aussi une adresse publique sur laquelle rien ne répond (la base n'a aucune entrée publique).
  Celui de la production (`certs/scaleway-mm-prod.crt`, 172.16.0.8) y est depuis le 2026-10-15, ouvert par
  `tests/deploy-scaleway.test.ts`. Jamais `DB_SSL_INSECURE`.
- **Le conteneur de l'API ne se crée que sur une image qui EXISTE** : le registre étant vide avant le premier
  déploiement, `mba-api` a été créé le 2026-10-14 sur une image publique provisoire (`nginx:alpine`), que le premier
  lancement du workflow remplace ; le workflow ignore l'erreur de l'image qu'il remplace. `PORT` est réservé (Scaleway
  le pose, égal au port déclaré), la mémoire s'écrit en Go (`memory-limit-bytes=2GB`), et une sonde de santé
  déclarée exige tous ses réglages (seuil, intervalle, délai) : sans eux, la sonde par défaut, en TCP sur le port.

## ⚠️ Retour arrière d'une image d'avant l'écran lu par le CSM (`5f66fab46`, corrections de l'essai 372, 2026-12-15)

La console envoie, avec chaque étape de la page « Connecter WhatsApp », ce qui se clique à l'écran (`ecran`). Une image de
l'API d'avant `5f66fab46` le refuse (le corps de la route est un objet strict) : chaque étape repart en 400 et le CSM
n'accompagne plus la page, sans aucun signe à l'écran (le panneau ne note que l'essai perdu). Revenir à une telle image impose donc de revenir
D'ABORD à une console d'avant le commit qui l'envoie (Vercel, « Instant Rollback ») ; l'inverse, une console plus ancienne
devant cette API, passe. Depuis la livraison suivante, la route écarte une zone d'`ecran` qu'elle ne connaît pas au lieu de
refuser l'étape entière.
