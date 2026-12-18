# Plan : le dossier « Le client a répondu » de l'Inbox

Origine : un client qui envoie des campagnes en masse (retour du 2026-12-17). « Tout » y montre environ 2 000
conversations, dont seulement quelques-unes portent une réponse du client, et il a peur d'en rater. « À traiter » ne
suffit pas : il exclut les conversations où l'agent de Meta (ou un scénario) a répondu en dernier (`A_TRAITER_SQL`).

## Ce que fait le dossier

- **« Le client a répondu »** (anglais : « Customer replied »), juste sous « Tout » : les conversations non archivées
  où le client a écrit AU MOINS UNE FOIS, qu'il réponde à une campagne ou qu'il ait écrit le premier, quel que soit qui
  a parlé en dernier. Une réaction emoji compte (c'est un message du client, comme pour `derniere_reponse_le`).
- Comme les autres dossiers ordinaires : exclut les archivées et les contacts bloqués, suit la visibilité de l'acteur
  (lot 4 des groupes), se combine à la loupe, garde l'ordre et le curseur de « Tout ». Non exclusif : ses conversations
  restent dans « Tout ». Pas de pastille sur la ligne : c'est un filtre, pas un statut qu'on pose ou qu'on retire.
- Son compteur, lu avec les autres (`compterConversations`), toujours affiché, zéro compris.

## Choix techniques

- **Un fragment SQL unique**, `CLIENT_A_REPONDU_SQL` (`src/inbox/store.pg.ts`), lu par la liste et par le compteur :
  `exists (select 1 from conversation_messages m where m.conversation_id = c.id and m.direction = 'in')`.
- **Aucune migration** : l'index partiel `conversation_messages_unread_idx (conversation_id, created_at) where
  direction = 'in'` (0092) sert exactement cette question (son prédicat est impliqué par `m.direction = 'in'`).
  Vérifié par EXPLAIN en lecture seule sur la production (sonde `docs/prive/sondes/`), sur l'espace du client et sur
  le plus gros espace en conversations.
- **Route** : `GET /tenants/:id/conversations?repondues=1` (`opts.repondues`), lue comme les autres dossiers.
- **Console** : `'repondues'` dans `DossierInbox` et `DossierLike` (la garde de compilation de `destinationsEnLot`, qui
  le traite comme un dossier ordinaire), `dossierEnParams`, `listConversations`, le menu et le message de liste vide.
- 🔴 **L'écran ne montre le dossier que si l'API rend son compteur** (`CompteursInbox.repondues` optionnel côté web).
  Vercel publie la console au push, l'API attend son déploiement : sans cette tolérance, le dossier s'afficherait à
  « (0) » en montrant TOUTES les conversations (l'ancienne API ignore `?repondues=1`), c'est-à-dire un mensonge sur la
  question même que le client pose. Avec elle, tout part dans un seul commit.

## Tests

- Intégration (`tests/integration/inbox-compteurs.integration.test.ts`), par le vrai code (`recordInbound`,
  `recordOutboundAuto`) : un fil de campagne sans réponse n'y est pas, un fil où le client a répondu y est et y RESTE
  quand l'agent ou un humain répond après lui, une réaction y fait entrer, archivé il en sort, bloqué il n'y est pas,
  le compteur égale la liste, un autre espace ne voit rien.
- Route (`tests/http-inbox.test.ts`) : `?repondues=1` arrive au magasin.
- Console (`tests/web-inbox-rangement.test.ts`) : les destinations en lot depuis ce dossier sont celles d'un dossier
  ordinaire. E2E (`web/e2e/inbox-dossiers.spec.ts`) : le dossier demande son filtre au serveur, affiche son compteur,
  et reste caché d'une API qui ne rend pas son compteur.

## Ce que la fonction embarque

Fiche d'aide publique `repondre-dans-l-inbox` (une ligne dans « Les dossiers »), `vitrine:aide`, `vitrine:anglais`,
`vitrine:portugais` ; `features.md` (section Inbox) et l'empreinte de la fiche ; journal technique. Le bot d'aide la lit
au déploiement (le workflow charge les fiches de sa version). L'outil MCP `list_conversations` suit l'écran par un
argument `customer_replied` : la table de parité des lectures (`tests/parite/lectures.ts`) exige qu'une clé lue par la
route ait l'argument de son outil, et aucune doc générée ne recopie les arguments (la description de l'outil ne change pas).

## Méthode de livraison

**En direct**, sans agent, parce que le lot est une LECTURE isolée et réversible : aucune écriture, aucune migration,
un paramètre de plus sur une route existante, quelques fichiers. Les quatre questions : la production emprunte la
route de liste, mais le chemin neuf ne part que sur `?repondues=1` ; réversible par un simple retour de code ; critères
vérifiables par des tests d'intégration ; un invariant invisible, le contrat entre le prédicat et l'index partiel 0092,
vérifié par EXPLAIN plutôt que supposé. Une relecture indépendante en fin de lot, puis déploiement de l'API
(`migration=aucune`).

**Essai réel qui clôt la feature** : après le déploiement, sur l'espace du client en production, le dossier « Le
client a répondu » de la console affiche son compteur et sa liste ; une sonde en lecture seule par le vrai code vérifie
que CHAQUE conversation listée porte un message entrant, que le compteur égale la liste, et qu'aucune conversation hors
du dossier n'en porte. Puis le client confirme à l'écran qu'il retrouve ses réponses.
