# Le même tunnel du numéro, quelle que soit l'IA qui l'ouvre

Statut : proposé le 2026-12-25, revérifié deux fois le même jour (plusieurs agents, puis la porte d'entrée et le
téléphone), puis réparti par Julien (ci-dessous). Fait le 2026-12-25, chaque lot relu par une relecture indépendante
(aucun rouge, les jaunes dans `todo.md`) : le lot 1 est en production (la page puis l'API, `d17322a11`) ; le lot 3 est
publié (plugin 0.3.153, `52b471b1e`) ; le quota, la porte d'entrée et le lot 2 sont en production le même jour.
Restent : les essais réels (le lien sans mode depuis une IA qui n'est pas Claude, le plugin, la liste des outils chez
une IA installée sur l'ordinateur), la décision sur la liste des outils, le lot 4 et le téléphone (pas commencés ici).
« Quand Meta a fini et que notre page ne le sait pas » est en production le 2026-12-27 (`3e19f6761`, une relecture indépendante,
aucun rouge, les jaunes dans `todo.md`) : reste son essai réel (452).
« Décidé le 28 décembre » (points 1 à 4) est en production (`872a3d809`, run 52320774380) : restent les essais réels 456 et 457.
Son point 6, le changement de formule au clic, l'est aussi (`60884c372`, run 52336065973, plugin 0.3.166) : reste l'essai réel 458.

## Qui fait quoi (décision de Julien, 2026-12-25)

| Partie | Où elle se traite |
|---|---|
| Relier le numéro (lots 1 à 3), comprendre quoi faire (la porte, la liste des outils), limites d'appels (le quota) | la conversation « Agents IA : numéro, outils et limites », qui part de ce plan |
| Nous trouver (lot 4, `llms.txt`, annuaires d'agents) | la conversation « Installation OpenSEO sur VPS » |
| Travailler au quotidien (savoir qu'un message est arrivé sans redemander en boucle) | la conversation « Reprise CSM virtuel » |
| Le téléphone | la même conversation, depuis la décision de Julien du 2026-12-28 (« Décidé le 28 décembre ») |

Le lot 4 ne publie rien qui promette la nouvelle page avant que le lot 1 soit en ligne.

## Le besoin

Une personne relie son numéro depuis la console, ou depuis son IA (Claude Code, Codex, ChatGPT, Claude, Muse, Hermes, ou
une autre que nous ne connaissons pas encore). Elle doit voir les mêmes questions, dans le même ordre, avec la même aide,
et le nom de SON IA, jamais « Claude Code » quand elle ne s'en sert pas.

Trois écarts aujourd'hui, lus dans le code :

1. **Les questions.** La console les pose. Par une IA, `start_whatsapp_connection` exige un `mode` : avec le plugin, la
   skill pose les questions ; sans plugin, l'IA choisit seule, et la page s'ouvre après les questions.
2. **Les mots.** La page du lien, les e-mails, la console et les textes rendus à l'IA disent « Claude » à tout le monde.
   Or la plupart des clients venus par une IA n'utilisent pas Claude (relevé dans `docs/prive/`).
3. **Le téléphone.** La console envoie l'onglet chez Meta et le récupère ; la page du lien garde l'ancienne fenêtre et
   conseille un ordinateur. Cet écart-là reste, à dessein : voir « Le téléphone, à part ».

## Le principe

**L'IA donne un lien, elle ne choisit rien. La page pose les questions, toujours.** `/brancher` (le lien) et
`/connecter-whatsapp` (la console) montent déjà le même composant, `ParcoursNumero`, qui pose les questions quand
`choixInitial` vaut `null`. Aucune entrée ne saute les questions ; seul un état lu au serveur (un numéro déjà attribué,
une coexistence coupée par Meta) reprend où il en était.

**Rien ne dépend de l'IA qui appelle** : ni liste d'agents à tenir, ni réglage par agent. Une seule exception, déjà
décidée, les clients d'OpenAI, à qui l'on ne vend rien (point 7).

Quatre sortes d'IA arrivent, et le plan les sert sans les connaître : dans le nuage avec une connexion (Muse, ChatGPT),
sur l'ordinateur (Hermes, Codex, Claude Code), par une clé d'API (point 8), ou sans notre serveur du tout, en pilotant
un navigateur : celle-là passe par la console, donc par les mêmes questions.

## Lot 1 : la page et l'outil

1. `start_whatsapp_connection` n'annonce plus de `mode`. Le lien ouvre les questions, sauf une reprise que le serveur
   connaît (`modeDeReprise`, coexistence coupée, compte relié par QR code) : il signe alors lui-même le mode. La consigne
   tient en trois phrases : donner le lien, dire que la page pose quelques questions, suivre avec `watch_whatsapp_connection`.
2. 🔴 **`mode`, `filiere` et `numero` restent acceptés, et ignorés**, par les deux outils. ChatGPT et Muse gardent la liste
   des outils qu'ils ont lue : un `mode` refusé bloquerait la connexion chaque fois, jusqu'à ce que la personne débranche et
   rebranche. L'outil les déclare (`clesHeritees`), et `refusDesClesInconnues` les laisse passer. C'est une exception à la
   règle « une clé inconnue est refusée » : ici, l'ignorer n'élargit rien, le lien est le même. Seule `filiere: application`
   reste lue, pour une connexion déjà commencée par QR code.
3. Le jeton du lien (`src/auth/token.ts`) et sa lecture (`web/lib/lien-numero.ts`) acceptent l'absence de mode. Les jetons
   déjà donnés, avec un mode, restent lus. Dans `web/app/brancher/page.tsx`, la relecture de l'état ne s'arrête plus quand
   le mode manque : sinon la page ne dirait jamais « connecté », ni « lien expiré ».
4. `watch_whatsapp_connection` suit l'état du serveur, sans mode, et rend un lien neuf quand l'heure est passée.
5. `/numero-fourni/destination` s'ouvre au lien, et `apiDuLien` l'appelle : `retenirDestination` y manque, et son absence
   se tait (mesuré : la console retient la voie, le lien rien). Sans elle, le code d'un numéro mis dans l'application
   resterait caché, numéro payé. `tests/scope-tenant.test.ts` tient la liste des routes du lien.
6. La page dit le nom de l'IA : voir « Le bon nom ».
7. **Un lien demandé par ChatGPT ou Codex ne propose pas notre numéro payant** (règle du 2026-12-15, `src/mcp/vente.ts`).
   Jusqu'ici, c'est `mode` qui portait ce refus. Le lien porte donc `sansVente`, et la page passe `sansNumeroFourni` à
   `ParcoursNumero`, qui sait déjà ne pas poser la question. Essayé : la page demande directement où sert le numéro.
8. **Une IA branchée par une clé d'API** ne voit pas `start_whatsapp_connection` (il faut une personne), et
   `get_setup_state` l'y envoie quand même : une impasse. `outils_suggeres` ne liste plus que ce que l'appelant voit, et la
   réponse donne alors la page de la console à ouvrir.
9. Notre numéro WhatsApp entre dans l'encadré « Reprendre la connexion » (`ContactPerdu`), donc dans la console aussi, et
   dans ce que `watch_whatsapp_connection` fait dire après une fenêtre revenue sans réponse. Pas de compteur d'échecs.

Restent hors de la page du lien : le choix de la formule et l'achat de la ligne de crédit (la console, `subscribe_pro`,
`take_credit_line`). Une ligne déjà payée, elle, change ce que la page demande : voir « La bonne fenêtre de Meta ».

## Le bon nom

**D'où il vient.** À l'autorisation, la personne a lu « Muse demande l'accès à votre espace ». Ce nom est enregistré avec
l'autorisation, et `/mcp` le lit déjà à chaque appel (`req.apiClientOauth` ; `clientDeLAutorisation` rend aussi celui de
Claude et de Claude Code). `start_whatsapp_connection` le met dans le lien signé. Une IA inconnue s'affiche donc seule.

**Où on l'écrit.** Là où l'on sait qui a ouvert la page : les quatre phrases de `/brancher`, le conseil de l'ordinateur
(`ConseilOrdinateur`), le numéro rendu (`ParcoursNumero`). Tous les chemins parcourus sur ordinateur, iPhone et Android :
il ne reste alors qu'une phrase qui dise « Claude », celle de la ligne de crédit (« la console ou Claude »), à passer au
neutre.

**Quand on ne le connaît pas : « votre IA »**, le mot du menu de la vitrine (« Avec votre IA », « your AI », « sua IA »).
Ni « votre agent IA », qui est chez nous le robot qui répond aux clients, ni « l'assistant », celui de la console. Cas : une
clé d'API, aucun nom déclaré, un nom de plus de 40 caractères ou qui contient une adresse, un lien expiré.

🔴 **Le nom est déclaré par l'IA, donc non vérifié.** La page ne l'affiche qu'une fois le lien accepté par le serveur :
sinon un lien fabriqué écrirait ce qu'il veut sur notre page. Lettres, chiffres (quatre au plus : pas un numéro de
téléphone), espaces et ponctuation simple seulement. « Messaging Me » rejoint les noms qu'un client ne peut pas porter.

Chaque phrase existe en deux versions, avec le nom et sans : « votre IA » ne se décline pas comme un nom dans les sept
langues. En turc, le suffixe se pose sur un mot à nous (« l'application Muse »), jamais sur le nom.

Essayé dans une copie jetable : Muse, Hermes Agent, ChatGPT, un nom chinois, un nom de 40 caractères, un trop long, un
nom piégé, aucun nom, un lien refusé. Hermes entre avec sa vraie fiche publique, lue par notre code.

## La bonne fenêtre de Meta

Un seul lien, le même pour tous, sans choix dedans : il ouvre les questions, jamais la fenêtre de Meta. La fenêtre suit la
dernière réponse donnée sur la page. Mesuré dans une copie jetable, un faux Meta notant la fenêtre demandée : la bonne sur
chacun des 39 chemins de l'arbre, page du lien et console, avec les mêmes questions et la même demande à Meta. Le compte
Meta Business (oui, non, je ne sais pas) ne change pas la fenêtre.

Les cas où les réponses ne suffisent pas, à traiter dans le lot 1 :

1. **La ligne de crédit déjà payée** (`solutionId` dans la configuration). Avec les questions générales, 9 suites sur 13
   ouvrent la fenêtre de la carte, et Meta refuse ensuite ce numéro sur la ligne (#2494156). La page pose alors la seule
   question de la console pour cette ligne (`QUESTION_LIGNE_NUMERO`), n'affiche rien avant d'avoir lu la configuration, et
   oublie un choix gardé dans l'onglet d'avant le paiement. Garder l'application malgré la ligne reste un geste de la
   console, où l'avertissement est écrit.
2. **Un numéro déjà attribué, rouvert sur un autre appareil.** La page lit la mémoire du navigateur, et propose la fenêtre
   de l'API pour un numéro destiné à l'application. Elle lira la destination retenue par le serveur (`etat.destination`,
   que `GET /connexion-numero` rend déjà). La console a ce défaut aujourd'hui : le même correctif le ferme.
3. **L'espace d'une agence ou de son marchand** : le serveur lui refuse un numéro fourni (`agenceRefuse`, tenu). L'état
   rendu au lien doit le dire, pour que la question ne se pose pas (`sansNumeroFourni`), comme dans la console.

Les protections 1 et 2, essayées dans la copie : plus aucune mauvaise fenêtre, et les 39 chemins restent bons. Le lien que
la console d'une agence fabrique (`lienDePage`) garde son mode : les questions y ont déjà été posées. Filet déjà en place :
si la personne se trompe et que Meta refuse un numéro de l'application (#3441072), « Garder mon application » ouvre la
bonne fenêtre.

Chaque phrase qui dit à l'IA de rappeler `start_whatsapp_connection` avec un `mode` change dans le même lot
(`connexion-numero.ts`, `outils-numero.ts`, `mise-en-service.ts`, `outils.ts`, `vente.ts` sous `src/mcp/`, la FAQ, et tout
texte qui cite l'outil).

## Le téléphone, à part

Jusqu'au 28 décembre (« Décidé le 28 décembre »), le lien gardait l'ancienne fenêtre de Meta et le conseil de l'ordinateur, à
dessein. Mesuré le 2026-12-25 (relevé dans
`docs/prive/`) :

- **Notre retour n'est pas en cause.** Depuis l'essai du 22, Meta n'a renvoyé aucun des clients partis par redirection,
  ni avec un code ni avec un abandon, et ne nous a annoncé aucun compte partagé pour eux : ils se sont arrêtés au milieu
  de ses écrans. Un autre était bloqué par une erreur de Meta, la même sur ordinateur.
- **Le signal.** Avec l'ancienne fenêtre, depuis que tout se trace (18 décembre), chaque client parti d'un téléphone a
  relié son numéro. Avec la redirection, aucun. Sur ordinateur, aucun client n'abandonne après un seul essai.
  Si peu de cas ne prouvent rien, mais rien ne dit non plus que la redirection aide.
- **Ce qu'on perd avec elle.** Notre page quitte l'écran : plus d'aide, plus de « Reprendre », plus de trace de l'écran
  où la personne s'arrête.

Proposé à Julien, hors de ce plan : les téléphones de la console reviennent à l'ancienne fenêtre, la redirection repasse
sous sa marque d'essai, jusqu'à l'essai 391 sur un vrai iPhone. Le lien ne la reçoit pas avant. Ce jour-là, il manquera
quatre gestes : ouvrir `GET /embedded-signup/lien` au lien, l'appeler depuis `apiDuLien`, revenir sur `/brancher` quand
le départ venait du lien (l'état signé le porte déjà), et lever l'exception dans `ConseilOrdinateur` et `ParcoursNumero`.

## Quand Meta a fini et que notre page ne le sait pas

Meta nous annonce chaque compte qu'un client vient de nous partager (`account_update`, `PARTNER_ADDED`), une vingtaine
de secondes avant que notre page reçoive le code. Cette annonce était ignorée jusqu'au 2026-12-27
(`src/webhooks/coupures-coexistence.ts`). Depuis le 18 décembre, une part notable des clients (chiffres dans le relevé
privé) avait fini chez Meta sans que notre page le sache : ils sont revenus refaire la fenêtre, de quelques minutes à
plusieurs heures plus tard.
Tous y sont arrivés, aucun n'a été prévenu.

À part, parce que cela touche le traitement des webhooks : quand l'annonce arrive et qu'un seul espace attend (une
fenêtre ouverte dans l'heure, aucun numéro relié), le marquer « fini chez Meta ». La page, l'e-mail d'aide et
`watch_whatsapp_connection` disent alors « tout est fait chez Meta : rouvrez le lien et touchez Reprendre », et Julien est
alerté si rien n'est relié dix minutes plus tard. Relier sans que la personne revienne demande d'abord une mesure chez
Meta (notre propre jeton atteint-il un compte partagé ?) : pas dans ce plan.

## Décidé le 28 décembre

Cinq réponses de Julien, dont quatre à construire. Mesure du matin, en lecture seule (détail dans `docs/prive/`) : depuis le
25, les trois clients partis d'un téléphone par redirection, dans la console, ont relié leur numéro.

1. **Le téléphone s'aligne sur la console** : les quatre gestes de « Le téléphone, à part » se font, pour l'application gardée
   seulement. Au retour de Meta, la page relit son jeton dans l'onglet ; sans lui (autre onglet, lien échu), elle dit l'issue
   seule et n'annonce jamais « lien expiré » à qui vient de relier son numéro. Aucun jeton n'est redonné au retour.
2. **La page d'autorisation dit vrai** : un texte court, et la liste complète des outils, repliée, rangée par famille et tirée du
   catalogue. Lecture seule et clients d'OpenAI (sans vente) compris.
3. **L'e-mail « coexistence coupée » attend trente minutes** quand Meta annonce `ACCOUNT_OFFBOARDED`, que
   `ACCOUNT_RECONNECTED` a toujours suivi dans ce qui a été mesuré ; `PARTNER_REMOVED` prévient tout de suite. La coupure
   elle-même ne change pas.
4. **Les outils du démarrage en tête de `tools/list`**, tirés des étapes de la mise en service (`OUTILS_DE_L_ETAPE`). Rien n'est
   retiré ni renommé, et il n'y aura pas de seconde adresse à liste courte. Même geste dans les instructions du serveur : le
   démarrage passe devant, dans les 512 premiers caractères qu'OpenAI demande de rendre autonomes.
5. **La clé d'API qu'une IA se crée** : on laisse tel quel, ne pas rouvrir.

6. **Changer de formule depuis une IA attend le clic d'un administrateur** (« Au clic »), dans les deux sens, Solo vers Pro et Pro
   vers Solo : aucun achat depuis une IA sans ce clic ou le paiement de la personne. `subscribe_pro` prépare un oui
   (`changer_formule`), la page Offre ne change pas. Lot à part, avec sa relecture et son essai réel.
   **Simplifié le soir même par Julien** : « l'agent IA doit donner le lien pour aller sur Stripe, le mec paye et c'est tout ». De Solo à
   Pro, `subscribe_pro` rend une page de Stripe qui montre la différence et l'encaisse, plus de page à nous ; `get_plan` avec
   `attendre_formule` attend le paiement, pour que l'IA l'annonce d'elle-même. De Pro à Solo, rien à payer : le clic reste. En production
   le 28 décembre au soir (`25fe40d63`, run 52386215071) ; reste l'essai 458, le premier vrai paiement.

Et, le même jour : « tout est fait chez Meta » ne part pas en second e-mail. **Un seul e-mail d'aide à la connexion par
espace, en tout** ; ne pas le reproposer.

Méthode : implémenteur par lot et revue humaine du diff pour 1, 2 et 3 (une garde de route, un consentement, un e-mail que la
production envoie) ; 4 en direct (un tri, réversible, tenu par un test). Une relecture indépendante, un seul déploiement, la
console publiée avant l'API. Les essais réels qui closent : un vrai téléphone parti du lien d'une IA, et la page d'autorisation
lue depuis ChatGPT.

## Lot 2 : les mots, hors de la page du lien

| Où | Aujourd'hui | Après |
|---|---|---|
| E-mails (`src/emails-produit/`, sept langues), dont la bienvenue | « demandez-le à Claude » | « demandez-le à votre IA » |
| Console : historique, offre, fin d'essai, accueil, erreurs d'un bouton | « par Claude », « demandez à Claude » | « par votre IA », « demandez à votre IA » |
| Refus du lien et pages de retour (`src/auth/`, `src/http/`, `src/application/`) | « redemandez-en un à Claude » | « à votre IA » |
| Descriptions et refus rendus à l'IA (`src/mcp/`) | « Claude cannot click it », « depuis Claude » | « the person clicks it, never you », « depuis une IA connectée » |

« Never you », et non « cannot » : une IA qui pilote un navigateur pourrait cliquer, et ce clic est l'accord de la personne.

Pas de vrai nom ici : un espace peut avoir deux IA, et un e-mail part des jours après. Gardent « Claude » : l'installation du
plugin, les onglets de `UtiliserAvecIA`, le modèle Claude d'un agent IA. Un test tient la liste de ces exceptions et refuse
toute autre phrase nouvelle. Ce lot ne dépend pas du premier : les e-mails peuvent partir tout de suite.

## Lot 3 : le plugin (Claude Code et Codex)

La skill `mise-en-service` perd ses questions sur le numéro : elle donne le lien, comme toute IA. Restent la formule, la
ligne de crédit, l'attente, l'activation et la suite (agent, bulle). Montée de version dans `plugin.json`, publication juste
après l'API : entre les deux, un plugin ancien pose ses questions, puis la page les repose.

## Lot 4 : la doc et le site

Le plugin reste présenté dans Claude Code et Codex. On ajoute partout où l'on relie un numéro un second chemin :
« Votre IA : ajoutez le connecteur `https://api.messagingme.app/mcp`, autorisez, dites Connecte mon numéro WhatsApp ».
Le bloc existe déjà sur `/buildwithyourai/`, on le reprend.

| Où | Ce qui change |
|---|---|
| `/demarrer/` | Une réponse « Une autre IA » à côté de « Claude Code ou Codex », et ses étapes |
| `/developpeurs/connecter-son-numero/`, `/mcp-whatsapp/` | Le second chemin, et les questions posées par la page |
| Accueil, `/tarifs/`, `/developpeurs/` | Une phrase là où seuls Claude Code et Codex sont nommés pour la Free |
| Aide : connecter, dépanner, garder mon application, guide du numéro | « votre IA » là où l'étape vaut pour toutes |
| Console, accueil Free et `/demarrer` | Les onglets de `UtiliserAvecIA`, et un quatrième, « Une autre IA » : l'adresse seule |
| Doc MCP, `features.md`, `documentation.md` | Le lien sans mode |

Ne changent pas : les cas d'usage de code, l'installation du plugin, Shopify. Ils parlent vraiment de Claude Code.
Les étapes propres à Muse ou à Hermes ne s'écrivent qu'après un essai réel dans chacun.

Générations, dans cet ordre : `plugin:generer`, `doc:md`, `vitrine:cas`, `vitrine:aide`, `vitrine:anglais`,
`vitrine:portugais`, `console:langues`, puis `aide:charger` après le push.

## Le quota, à part

Muse rouvre une session à chaque appel : `initialize`, sa notification, puis l'outil, soit trois requêtes comptées pour une
action. En Free (500 par heure), une heure d'attente de la connexion en prend déjà 432. Correctif proposé, séparé parce qu'il
touche la garde commune à `/v1` : les messages du protocole se comptent dans un compteur à eux, les appels d'outils gardent
le leur. Test : une IA qui rouvre une session à chaque appel garde ses 500 appels d'outils par heure.

## Travailler au quotidien, ailleurs

Un agent sans serveur à lui (Muse, ChatGPT) ne peut pas être prévenu d'un message : il relit `list_conversations` en
boucle et touche la limite. Seul `watch_whatsapp_connection` sait attendre (25 secondes). À traiter dans « Reprise CSM
virtuel » ; le comptage des appels, lui, reste ici (le quota).

## La porte d'entrée, à part

Mesuré sur trente jours (chiffres dans le relevé privé) : bien plus d'inscriptions d'IA refusées qu'acceptées, et aucune trace des refus (`/oauth/register` ne
journalise que les réussites). Rejoué sur le vrai code : une IA dans le nuage passe (https, avec ou sans nom, avec un
secret), une IA sur l'ordinateur aussi (`localhost`, `127.0.0.1`). Sont refusées : la boucle locale en IPv6 (`[::1]`),
une application de bureau ou de téléphone qui n'a que son propre schéma, une IA installée chez soi sans https, un
retour qui porte un paramètre.

1. Chaque refus laisse une trace : le nom déclaré (nettoyé), le schéma et l'hôte des adresses de retour, la raison. Même
   chose pour la page d'autorisation, dont une part notable des lectures a échoué (demande échue après dix minutes, ou robot).
2. `http://[::1]` est accepté comme `127.0.0.1` : la norme les met sur le même plan (RFC 8252, 7.3).
3. Les schémas d'application et les retours à paramètre restent refusés (décision du 2026-10-09) tant que les traces ne
   disent pas qui frappe.
4. La liste des outils d'une connexion compte 346 outils et pèse environ 700 Ko, plus que beaucoup d'IA ne peuvent en
   lire d'un coup. ChatGPT, Codex, Claude et Muse s'en servent ; à mesurer avec Hermes à l'essai réel. Si elle bloque,
   une seconde adresse avec la liste courte du démarrage ; pas avant de l'avoir vu.

## Écarté, et pourquoi

- **Le vrai nom partout, e-mails compris** : il faut choisir quand un espace a deux IA, et accorder un nom libre dans sept
  langues, sur plus de 250 lignes.
- **« Votre IA » partout, même sur la page du lien** : plus simple, mais la personne vient d'autoriser « Muse » et ne
  retrouverait pas ce nom.
- **Remplacer « Claude » automatiquement dans les réponses** : Claude est aussi un prénom, on renommerait des contacts.
- **Une liste d'IA connues, avec leur logo** : à tenir à la main, et fausse à la première nouvelle venue.
- **Un `mode` facultatif** : une IA remplit volontiers un champ facultatif, donc elle continuerait à choisir.
- **Donner l'arbre de questions à chaque IA par le MCP** : un troisième exemplaire à tenir, que rien ne force à suivre.
- **Répéter l'échec dans `get_setup_state`** : `watch_whatsapp_connection` le dit déjà.
- **Un second e-mail d'aide** : l'encadré WhatsApp de l'e-mail date du 24 décembre, on mesure d'abord son effet.

## Limite connue

Qui a déjà répondu au tunnel de `/demarrer/`, puis colle sa demande dans Claude Code, répondra une seconde fois sur la
page (trois questions). À revoir seulement si ce chemin sert.

## Tests

- Chaque chemin de l'arbre ouvre la fenêtre attendue, la même sur la page du lien et dans la console (un tableau, un faux
  Meta qui note la demande).
- Ligne payée : aucune réponse n'ouvre la fenêtre de la carte, un choix gardé d'avant le paiement non plus.
- Numéro attribué et destiné à l'application, navigateur neuf : la fenêtre qui garde l'application, sur les deux pages.
- Espace d'agence, et lien demandé par ChatGPT ou Codex : la question du numéro fourni ne se pose pas.
- `mode`, `filiere` et `numero` envoyés par une IA qui a gardé l'ancienne liste : le même lien, sans refus. Toute autre clé
  inconnue reste refusée.
- Aucune phrase rendue à l'IA ne lui demande un `mode`.
- Le nom : un épinglé, un nom déclaré, une fiche publique, aucun, trop long, une adresse dedans ; un lien refusé par le
  serveur n'affiche jamais le nom qu'il porte.
- Aucune phrase de la page du lien ne dit « Claude » quand l'IA est une autre, sur chaque chemin.
- Clé d'API : `outils_suggeres` ne nomme aucun outil que l'appelant ne voit pas.
- Un jeton d'avant, avec mode, ouvre son étape. Une coexistence coupée et un numéro fourni déjà attribué reprennent sans
  question.
- Le lien ouvre la route de la destination pour son espace, jamais pour un autre.
- L'encadré de reprise porte notre numéro, et ne montre rien quand il n'y en a pas.
- La skill ne contient plus de question sur le numéro ; aucune description d'outil ne cite « setup skill ».
- Une inscription refusée laisse sa trace (nom nettoyé, schéma, hôte, raison, rien d'autre) ; `http://[::1]` passe.
- L'annonce d'un compte partagé marque le seul espace qui attend, et aucun quand ils sont deux.

## Déploiement

Aucune migration. La page d'abord : elle doit lire un lien sans mode, avec un nom, avant que l'API n'en donne. Puis l'API,
puis le plugin, puis le site et l'aide. Retour arrière de l'API seule possible : un lien avec mode reste lu par la page.

## Méthode de livraison

**Implémenteur par lot, avec revue humaine du diff** pour les lots 1 et 3, le quota, la porte et l'annonce de
Meta : la production emprunte ces
chemins et ils portent des invariants invisibles (destination retenue, code du numéro fourni, route ouverte au lien, garde
commune à `/v1`). Les lots 2 et 4 se font **en direct** : des textes réversibles, tenus par les tests. Une relecture
indépendante par lot.

**L'essai réel qui clôt**, sur un espace d'essai, sans plugin, sur un ordinateur : « Connecte mon numéro WhatsApp » depuis
ChatGPT, puis depuis Hermes, qui s'installe librement. Son nom s'affiche, les questions se posent, on quitte Meta en route,
on reprend, et le numéro se relie en gardant l'application. Avec Hermes, on note aussi si la liste des outils se charge.
Muse ensuite, dès que Julien y a accès.
