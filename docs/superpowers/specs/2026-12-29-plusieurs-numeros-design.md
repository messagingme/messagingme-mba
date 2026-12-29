# Plusieurs numéros dans un compte (spec du 2026-12-29)

> Une formule couvre plusieurs numéros WhatsApp : 1 en Free, 2 en Solo, 4 en Pro, 10 en Business, au contrat en
> Entreprise, sans prix en plus. Chaque numéro garde son espace ; les espaces d'un même client forment un **compte**, qui
> porte la formule, ses limites, son équipe, la connexion de son IA, sa clé d'API et son adresse de webhook. Le mécanisme
> des offres ne change pas ([spec Solo](2026-12-16-offre-solo-design.md),
> [essai sans carte](2026-12-17-essai-sans-carte-design.md)). Cadrée avec Julien les 28 et 29 décembre 2026.
>
> Dans ce document, **décision** = tranché par Julien ; **choix de Claude** = un défaut proposé, à relire.

## Ce que veut Julien

Ceux qui arrivent aujourd'hui ont codé leur application avec une IA et se servent de nous pour la brancher à WhatsApp.
Ils gardent l'application WhatsApp Business sur leur téléphone (coexistence). Leur autre choix n'est pas un concurrent,
c'est la Cloud API de Meta prise en direct, où une application sert déjà tous ses numéros avec un seul jeton et un seul
webhook. Chez nous, deux numéros veulent dire deux espaces, deux connexions d'IA, deux clés et deux adresses de webhook.

Julien veut que plusieurs numéros se gèrent **du même endroit, au niveau de l'IA et de l'application du client** : une
seule connexion, une seule clé. Et que ce soit une raison de payer : le Solo jusqu'à 2 numéros, le Pro jusqu'à 4.
C'est une offre **distincte de l'offre agence**, qui gère les numéros d'autres entreprises, en prépayé et en marque
blanche. Les signaux de demande relevés en décembre sont dans `docs/prive`.

## Buts, hors périmètre, ce qui serait un échec

**Buts.**
1. Une formule payante couvre plusieurs numéros, sans rien acheter de plus.
2. L'IA du client pilote tous les numéros du compte depuis une seule connexion.
3. L'application du client se sert d'une seule clé et d'une seule adresse de webhook, et chaque événement dit de quel
   numéro il vient.
4. Ajouter un numéro tient en une phrase dite à l'IA, ou en un bouton.

**Hors périmètre de cette version.**
- Un espace à plusieurs numéros (**décision** : un espace par numéro, reliés).
- **Deux numéros d'un même compte WhatsApp chez Meta.** C'est le chantier « un compte WhatsApp partagé par plusieurs
  espaces, un numéro chacun », tranché par Julien le 2026-09-22 et à spécifier à part
  ([plan du 22 septembre](../plans/2026-09-22-embedded-signup-v4.md), point 4). Cette version relie des numéros qui ont
  chacun leur compte WhatsApp, ce qui est le cas de tout numéro en coexistence.
- Une Inbox commune : chaque numéro garde la sienne, on passe de l'une à l'autre.
- Des outils qui répondent pour tous les numéros à la fois (lister les conversations de tout le compte).
- Réunir seul deux comptes déjà séparés (**décision** : on le fait pour le client, depuis `/ops`).
- Reconnaître la même personne d'un numéro à l'autre (**décision** : on additionne les fiches).
- Un porte-monnaie commun : le crédit IA et le crédit des messages restent par numéro (**choix de Claude**).
- Un numéro fourni ou la ligne de crédit pour un numéro ajouté (**choix de Claude**, voir plus bas).
- Les agences : l'espace d'un client d'agence garde un seul numéro, et l'espace d'une agence n'en a pas.

**Ce qui serait un échec, même si tout marche.**
- Un compte qui atteint le numéro d'un autre compte.
- Une connexion, une clé ou une adresse de webhook déjà en service qui change de comportement le jour où le compte prend
  un deuxième numéro : qui cesse de marcher, ou qui reçoit et envoie sur un autre numéro sans que son auteur l'ait voulu.
- L'historique d'un numéro gelé effacé, ou un numéro actif bloqué par ce que compte un numéro gelé.
- Un texte de limite qui nomme autre chose que la formule qui la lève.
- La Free qui gagne quoi que ce soit à cette version.

## Ce que fait le code aujourd'hui (relevé sur `origin/main` le 2026-12-29)

- Un espace pilote un seul numéro (décision du 2026-08-31) : `linkTenant` refuse le second (`SecondNumeroRefuseError`,
  `src/account/es-store.pg.ts`), et le message du refus (`messageSecondNumero`, `src/account/connexion-numero.ts`)
  propose de créer un second espace.
- Un compte WhatsApp de Meta appartient à un seul espace : le relier à un deuxième lève `TenantConflictError`, rendu
  en 409 `rattache_ailleurs`.
- L'offre d'un espace se calcule en SQL (`offre_de_l_espace`, dernière définition dans la migration 0389), appelée
  depuis une trentaine de fichiers, dont des chemins chauds (`roleAdminEffectifSql`, la validité d'un jeton). Elle a déjà
  une branche où l'espace tient sa formule d'ailleurs : le client d'une agence.
- La grille vit dans `DROITS` (`src/offres/offres.ts`). Chaque limite se compte **par espace** : les stocks par un
  `count(*) ... where tenant_id = $1` (contacts, automations et membres dans `PgOffresStore.usage` et leurs gardes ;
  widgets, tableaux, adresses de webhook, abonnements d'IA, clés, médiathèque), les flux par un compteur dont la clé
  porte l'espace (`offre.modeles|<espace>|<mois>`, `offre.suppressions|<espace>|<jour>`, `quota.<famille>|<espace>|<jour>`,
  les fenêtres d'appels de `src/auth/plafond-espace.ts`).
- Un espace dont les fiches remplissent la limite de contacts n'enregistre plus rien d'un inconnu, son STOP excepté
  (`src/webhooks/espace-plein.ts`, décisions d'octobre et de novembre).
- Quand une formule baisse, les membres en trop sont gelés par ancienneté, jamais supprimés (`limiteDepassee`,
  `creerGelMembres`, `src/offres/membres.ts`), et jamais en Business ni en Entreprise. Les adresses de webhook au-delà
  de l'offre sont gelées de la même façon, à la distribution (`src/evenements/distribution.ts`).
- L'espace servi par `/mcp` et `/v1` vient de la clé ou du jeton. Seule exception, l'agence : `src/mcp/agence.ts` ajoute
  un argument `client` à chaque outil et fait entrer la personne chez son client par une porte relue en base à chaque
  appel (`entrer`) ; `/v1` fait de même par l'en-tête `X-Client-Id` (`src/auth/api-key.ts`).
- L'équipe d'une agence a un compte dans l'espace de chaque client (`alignerMembres`, `users.membre_agence`), qui
  n'occupe aucune place de l'offre (`OCCUPE_UNE_PLACE_SQL`).
- Une autorisation OAuth vaut pour un espace, choisi sur la page `/autoriser` (un bouton par espace).
- Un événement sortant porte `workspace_id` et rien du numéro ; une adresse de webhook appartient à un espace
  (`adresses_evenements.tenant_id`).
- Tout envoi construit son client par la fabrique (`src/meta/factory.ts`), qui porte déjà les gardes par numéro (délié,
  suspendu).
- L'essai sans carte vit sur l'espace (`tenants.essai_*`), un par espace. Le crédit offert se donne à la connexion du
  premier numéro d'un espace.
- Une personne entrée par Google ne peut pas ouvrir un second espace avec la même adresse (`/auth/signup` n'étend
  qu'une identité qui a un mot de passe).
- Un client d'OpenAI (ChatGPT, Codex) ne voit aucun outil de vente (`src/mcp/vente.ts`).

## Les mots

Un **compte** est un espace principal et les espaces qu'on lui a ajoutés. L'espace principal est celui du premier
numéro : il porte l'abonnement. Un espace seul est un compte d'un numéro, et rien ne change pour lui. Devant le client
on dit « compte » et « numéros », jamais « espace relié ».

## La grille (décision)

| | Free | Solo | Pro | Business | Entreprise |
|---|---|---|---|---|---|
| Numéros du compte | 1 | **2** | **4** | **10** | au contrat, réglé dans `/ops` comme ses utilisateurs |

Une limite de plus dans `Limites`. Rien ne se vend à l'unité : pour aller au-delà, on prend la formule suivante.
**Choix de Claude** : la limite compte les espaces du compte, le principal compris ; un espace ajouté dont le numéro
n'a encore jamais été relié se réutilise au lieu d'en créer un autre, donc un compte n'en a jamais plus d'un en attente.

## Le compte

- Chaque numéro a son espace : ses contacts, ses conversations, ses modèles, ses agents, ses scénarios, sa liste de
  STOP. Aucune donnée de conversation n'est mise en commun.
- Un espace ajouté dépend d'un seul espace principal, et un espace principal ne dépend de personne (un seul étage).
  Ni l'espace d'une agence ni celui d'un de ses clients n'entre dans un compte, comme principal ou comme ajouté.
- **La formule est celle du compte.** Un espace ajouté a l'offre de son principal : la formule, l'essai en cours, le
  Business ou l'Entreprise posés dans `/ops`, les utilisateurs et les contacts achetés en plus. Il n'a ni abonnement
  ni essai à lui, et tout achat de formule tenté depuis lui se fait sur le compte.
- **L'équipe est celle du compte** (**choix de Claude**) : chaque membre du principal a son accès dans chaque espace
  ajouté, avec le même rôle, par le mécanisme qui sert déjà aux agences. Une personne compte une fois. On invite et on
  retire depuis le compte.
- **Un porte-monnaie reste au numéro** (**choix de Claude**) : le crédit IA et le crédit des messages s'achètent et se
  dépensent dans l'espace du numéro. La règle qui sépare les deux : une limite de la formule est au compte, de l'argent
  chargé d'avance reste au numéro.
- Le crédit offert ne se donne qu'une fois par compte (**choix de Claude**) : un numéro ajouté n'en ouvre pas un autre.

## Les limites sont celles du compte (décision)

| Limite | Sorte | Dans un compte |
|---|---|---|
| `numeros` | neuve | ses espaces |
| `utilisateurs`, `admins` | stock | ses personnes, chacune comptée une fois |
| `contacts` | stock | la somme des fiches comptées de tous ses numéros, contacts achetés en plus compris. **Décision** : une personne connue de deux numéros compte deux fois |
| `automations`, `widgets`, `tableaux`, `adressesWebhook`, `abonnementsIa`, `clesApi`, `stockageOctets` | stock | la somme sur ses numéros |
| `envoisModelesMois`, `suppressionsJour`, `modelesJour`, `reponsesJour`, les fiches du jour, `appelsMinute`, `appelsHeure`, `appelsJour` | flux | un seul compteur pour le compte |
| `conservationJours`, `journalWebhooksJours`, `commissionPct`, `badge` | réglage | hérité, rien à compter |
| `numeroInclus` | réglage | le numéro fourni reste celui du premier numéro (voir plus bas) |

- Le mur des contacts devient celui du compte : quand ses fiches comptées remplissent la limite, un inconnu n'entre
  dans aucun de ses numéros, son STOP excepté.
- Les règles déjà en place quand un stock dépasse (membres gelés, automations les plus anciennes gardées, adresses de
  webhook) s'appliquent au compte entier, dans le même ordre d'ancienneté.
- **Un numéro gelé sort des comptes tant qu'il est gelé** (**choix de Claude**) : ses fiches, ses automations et ses
  adresses ne prennent la place d'aucun numéro actif. Au dégel elles recomptent, et les règles de dépassement
  s'appliquent.
- « Le plus ancien laisse sa place » (Business, Entreprise) joue dans le numéro qui reçoit le contact (**choix de Claude**).
- Pour le constructeur : **une seule définition** de « le compte de cet espace » et de « les espaces de ce compte », en
  SQL et en TypeScript, lue par tous les comptages ; et un test d'inventaire qui refuse une limite de la grille comptée
  par espace, à la manière des inventaires que le dépôt tient déjà.

## Ajouter un numéro

- **Par l'IA** : un outil (`add_number`, nom au choix de Claude) reçoit le nom du numéro (« Lyon »), crée l'espace
  ajouté avec l'équipe du compte, et rend le lien de connexion habituel (celui de `start_whatsapp_connection`, dans
  cet espace). La personne relie alors son téléphone dans la fenêtre de Meta, comme pour le premier.
- **Par la console** : « Ajouter un numéro » dans le menu du compte, et la ligne « Numéros : 1 sur 2 » sur la page Offre.
- **Au plafond**, le refus nomme la formule qui couvre plus de numéros, son prix et son lien (en Free : le Solo, avec
  son essai de 7 jours sans carte), et rien d'autre. Pour un client d'OpenAI, le lien est celui de la page publique
  des tarifs, comme pour les autres refus d'offre.
- Le message donné à qui choisit un second numéro dans la fenêtre de Meta pour un espace qui en a déjà un est réécrit :
  il renvoie vers « ajouter un numéro », ou vers la formule si le compte est plein.
- Un numéro choisi dans un compte WhatsApp déjà relié à un autre numéro du même compte est refusé (hors périmètre,
  plus haut) : le refus le dit, et dit de choisir ou de créer un autre compte WhatsApp dans la fenêtre de Meta
  (**choix de Claude**).
- Un numéro déjà relié à un autre compte chez nous (le cas de qui a ouvert un compte par numéro) est refusé comme
  aujourd'hui, et le refus nomme les deux sorties de qui tient les deux comptes (**choix de Claude**) : nous demander
  de les réunir, ce que son IA peut écrire pour lui (`contact_support`) et qui garde tout l'historique ; ou déconnecter
  le numéro de l'ancien compte puis l'ajouter ici, ce qui efface les conversations de l'ancien compte.
- **Choix de Claude** : un numéro ajouté est un numéro que le client possède déjà (coexistence, ou son numéro par la
  fenêtre de Meta). Le numéro fourni et la ligne de crédit restent ceux du premier numéro dans cette version.
- **Choix de Claude** : retirer un numéro d'un compte passe par `/ops` dans cette version (déconnecter le numéro, puis
  supprimer son espace, geste qui existe).

## Les numéros en trop (décision : gelés, les plus anciens gardés)

Quand la formule couvre moins de numéros que le compte n'en a (retour en Free, du Pro au Solo, un réglage baissé) :

- le rang est celui de l'ancienneté dans le compte, le principal en premier ; les numéros au-delà de la limite sont gelés ;
- depuis un numéro gelé, rien ne part (une garde de plus dans la fabrique d'envoi, à côté de « délié » et « suspendu ») ;
  l'IA et l'API refusent d'y agir, avec le refus d'offre habituel ; ses événements ne sont plus livrés à l'application,
  et ne sont pas rejoués au dégel (**choix de Claude**) ;
- rien n'est effacé, et il continue d'enregistrer les messages des contacts qu'il connaît déjà ; un inconnu n'y entre
  pas, comme dans un espace plein, son STOP excepté (**choix de Claude**) ; la conservation habituelle s'applique ;
- deux gestes restent possibles sur un numéro gelé : prendre la formule qui le couvre, ou le déconnecter
  (**choix de Claude**) ;
- le gel se lève seul dès que la formule couvre de nouveau le numéro ;
- jamais en Business ni en Entreprise, comme pour les membres : la limite n'y bloque que les ajouts ;
- le client est prévenu : l'écran de la descente dit quels numéros seront gelés, un e-mail part au gel, et la console
  d'un numéro gelé le dit avec le lien de la formule (**choix de Claude**, textes à montrer à Julien).

Le téléphone du client continue de marcher : en coexistence, l'application WhatsApp Business ne dépend pas de nous.
Seul ce qui passe par nous s'arrête.

## Une seule connexion pour l'IA

- Une connexion ouverte dans n'importe quel espace du compte, par une personne de son équipe, atteint tous les numéros
  du compte qui ne sont pas gelés.
- Les outils reçoivent un argument `number` (**choix de Claude**), ajouté par le mécanisme qui ajoute `client` pour les
  agences. Il est **facultatif** : sans lui, l'outil agit dans l'espace où la connexion a été ouverte, comme
  aujourd'hui. Raison : ChatGPT et d'autres gardent longtemps leur ancienne liste d'outils, et un argument obligatoire
  refuserait chacun de leurs appels le jour où le compte prend un deuxième numéro. En contrepartie, dans un compte à
  plusieurs numéros, chaque résultat dit sur quel numéro il a agi.
- `list_numbers` rend les numéros du compte : nom, numéro, état, gelé ou non. Les consignes du serveur gagnent une
  phrase pour un compte à plusieurs numéros.
- **La porte** tient les garanties de celle des agences : l'espace visé est relu en base à chaque appel parmi les
  espaces du compte de la connexion ; la personne y agit avec son propre accès dans cet espace, administrateur ; rien
  n'est retenu d'un appel à l'autre ; un numéro gelé ou un espace suspendu refuse.
- Les outils de vente agissent toujours sur le compte.
- Un abonnement d'IA (être prévenu d'un message) écoute un numéro : celui de l'argument `number`, ou celui de la
  connexion (**choix de Claude**).
- `/autoriser` montre un compte une seule fois, avec ses numéros, et non une ligne par espace (**choix de Claude**).
- Un compte d'un seul numéro ne voit aucun changement dans ses outils, sauf les deux nouveaux.

## Une seule clé et une seule adresse pour l'application

- Une clé du compte vaut pour chacun de ses numéros (**choix de Claude** : sans droit particulier, à la différence
  des agences). Un en-tête nomme le numéro (**choix de Claude** : `X-Workspace-Id`, l'identifiant que les événements
  portent déjà). Sans en-tête, l'appel se fait dans l'espace de la clé, comme aujourd'hui.
- `GET /v1/numbers` rend les numéros du compte (**choix de Claude**).
- L'enveloppe d'un événement gagne le numéro de son espace, au format international, et son nom (**choix de Claude**).
- **Rien ne bascule seul** (**choix de Claude**). Une adresse de webhook écoute le numéro de l'espace où elle a été
  créée, comme aujourd'hui ; un réglage de l'adresse la fait écouter tous les numéros du compte. Une application écrite
  pour un numéro ne reçoit donc pas les messages d'un autre tant que son auteur ne l'a pas demandé. La limite étant
  partagée (une adresse en Solo), c'est ce réglage qui sert le deuxième numéro : le résultat de `add_number` le dit,
  avec le geste à faire.
- Les appels se comptent sur le compte.
- La référence de l'API, l'exemple du SDK et les pages développeurs suivent.

## Réunir des comptes déjà séparés (décision : par nous)

Un geste de `/ops`, avec la note obligatoire et la trace signée des autres écritures d'exploitation : rattacher un
espace à un compte, et l'en détacher. **Choix de Claude** : le geste refuse un espace qui a un abonnement vivant, quel
qu'il soit (formule, numéro fourni, ligne de crédit), un essai en cours, ou qui est une agence ou le client d'une
agence : l'exploitant les termine d'abord avec le client. L'espace rattaché garde son numéro, ses conversations, ses
clés et ses adresses ; ses membres restent et comptent dans les utilisateurs du compte. Si le compte dépasse alors une
limite, les règles de dépassement s'appliquent, et l'exploitant le lit avant de confirmer.

## Ce qui est livré avec

Une fonction livrée embarque tout : la grille des tarifs de la vitrine dans ses trois langues, les fiches d'aide (et
leurs pages publiques), le plugin (sa skill de mise en service, sa FAQ), `get_plan`, la référence de l'API et du MCP,
le bot d'aide rechargé.

## Ordre de construction proposé

1. **Le compte en base** : le lien entre espaces, la formule héritée, l'équipe, la limite `numeros`, le gel. Rien ne
   change pour un client ([plan](../plans/2026-12-29-plusieurs-numeros-lot-1.md)).
2. **Les limites du compte** : les stocks et les flux comptés par compte, puis le geste de `/ops`, qui crée le premier
   compte à plusieurs numéros une fois ses limites justes.
3. **L'IA** : `add_number`, `list_numbers`, l'argument `number`, la porte, `/autoriser`.
4. **L'application** : la clé pour tous les numéros, l'en-tête, les événements, `GET /v1/numbers`.
5. **La console et les textes** : ajouter un numéro, la page Offre, les refus, l'écran et l'e-mail du gel.
6. **Ce qui est livré avec**, puis l'essai réel.

## Contraintes pour le plan

- La migration qui redéfinit `offre_de_l_espace` touche un chemin chaud : poussée seule, appliquée avant le code qui
  la lit, relue en base, et servie par un index.
- La séparation entre comptes se prouve par les essais qui la tiennent déjà (`tests/scope-tenant.test.ts`,
  l'auto-attaque) : un numéro d'un autre compte rend la même réponse qu'un numéro inconnu.
- L'écran qui appelle une route neuve part après le déploiement de l'API.
- Un écran ou une question de plus se montre à Julien en image avant d'être construit.
- Un outil ajouté au catalogue du MCP touche ses listes dérivées (doc, plugin, vitrine).
- Le plan dit sa méthode de livraison et l'essai réel qui clôt la fonction.

## Ce qui reste au constructeur

Les noms des tables, des colonnes et des fonctions ; l'écriture de chaque comptage ; l'ordre exact des migrations ;
la forme de l'argument `number` (identifiant ou numéro de téléphone) ; l'équipe d'un espace rattaché ou détaché par
`/ops` ; le détail des écrans et des textes, à montrer à Julien avant de les construire.
