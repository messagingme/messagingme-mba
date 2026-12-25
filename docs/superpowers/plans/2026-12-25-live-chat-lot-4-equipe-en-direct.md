# Le Live Chat, lot 4 : l'équipe en direct

> **Pour l'agent qui exécute :** superpowers:executing-plans, tâche par tâche, un test rouge avant chaque code.

**But** : une demande est prise pendant que le visiteur attend ; quand personne ne peut la prendre, il sait quand on lui
répondra. Et la cloche de l'Inbox vaut pour tous les canaux.

**Conception** : [2026-12-24-live-chat-lot-4-equipe-en-direct-design.md](../specs/2026-12-24-live-chat-lot-4-equipe-en-direct-design.md),
approuvée le 2026-12-25. **Une livraison, une relecture. Une migration, 0388, `avant`.**

## Contraintes de ce lot

- 🔴 Les deux colonnes neuves ne sont nommées que dans des requêtes qui lisent le fil d'un VISITEUR (`src/chat-site/lecture.pg.ts`) :
  aucun chemin de WhatsApp ne tombe si ce code part sans la migration, quel que soit le déploiement d'un voisin.
- 🔴 Un panneau fermé ne marque rien « lu », et ne prend ni le clavier ni l'écran de la page du client.
- 🔴 La page du visiteur : le chemin seul, coupé au « ? » et au « # », 200 caractères ; jamais dans une adresse que les journaux gardent.
- Les âges se calculent en base : l'horloge d'un visiteur ou d'un poste ne décide de rien.
- Une bulle ou une page encore en cache ignore les messages qu'elle ne connaît pas, dans les deux sens.
- L'écran tolère l'API d'avant : sans la clé neuve, ni cloche ni présence.

## Tâche 1 : la présence, côté serveur

`db/migrations/0388_visiteur_present.sql`, `src/chat-site/presence.ts`, `lecture.pg.ts`, `src/http/chat-site.ts`, `src/inbox/ouverture.ts`.

- `conversations.visiteur_vu_le timestamptz`, `visiteur_page text`, nulles pour WhatsApp.
- `pageDuVisiteur(entete: unknown): string | null` ; `EN_LIGNE_MS` 75 s (deux relectures d'un panneau fermé), `PRESENCE_MS` 20 s.
- `PgLectureDuSite.etat(tenantId, visiteurId): Promise<{ robot; attendEquipe; vuIlYaMs: number | null; page: string | null } | null>`, que
  `fil` appelle aussi ; `noterPresence(tenantId, visiteurId, page)`.
- La porte écrit la présence à la relecture, si la dernière a plus de 20 s ou si la page a changé (en-tête `x-chat-page`).
- `GET /conversations/:id/messages` rend `visiteur: { enLigne, vuIlYaS, page }`, pour un visiteur déjà vu seulement.
- « Effacer le contenu » vide aussi sa page.

**Tests** : la page hostile, trop longue, illisible ; deux relectures rapprochées n'écrivent qu'une fois ; le visiteur d'un autre espace ;
WhatsApp ne lit ni n'écrit ces colonnes.

## Tâche 2 : ce qu'on lui a répondu, et quand l'équipe reprend

`lecture.pg.ts`, `src/http/chat-site.ts`, `src/index.ts`.

- `GET /chat/:code/messages?ferme=1` rend `{ nonVus: { combien, texte } }`, sans le fil et sans rien marquer ; `nonVus(tenantId, visiteurId)`.
- `reprise` (un instant) dans la relecture ouverte, quand le fil attend l'équipe (`A_TRAITER_SQL`, tenu par elle) et qu'elle est fermée
  avec une réouverture connue : `disponibiliteEquipe` sur le mode et les horaires de l'espace, gardés trente secondes.

**Tests** : fermé, rien ne passe « lu » ; ouvert ensuite, tout y passe ; équipe ouverte, mode « toujours », semaine fermée, robot qui tient
le fil, équipe qui vient de répondre : aucune heure annoncée.

## Tâche 3 : le panneau et la bulle

`src/chat-site/panneau.client.js`, `panneau.css`, `bulle.ts`.

- La bulle d'un visiteur qui a déjà parlé charge le panneau caché, une fois la page du client chargée, et lui dit `veiller`.
- Fermé, le panneau relit au bout de 5 s puis toutes les 30 s, onglet visible seulement, et dit `nonvus` à la bulle : un point avec le
  nombre, et le début du message sous le nom du client. Ouvrir l'éteint.
- À chaque relecture, il demande sa page à la bulle, qui rend `location.pathname` : un site sans rechargement reste juste.
- Sous le dernier message : « Notre équipe reprend lundi à 9 h. », à l'heure du visiteur ; « à 14 h » le jour même, « demain à 9 h ».

**Tests** (le vrai fichier, exécuté) : un visiteur qui n'a jamais parlé ne charge rien ; un texte hostile reste du texte ; la bulle
n'écoute toujours que nous ; un ancien panneau avec une bulle neuve, et l'inverse.

## Tâche 4 : l'attente, côté serveur

`src/inbox/guet.pg.ts`, `src/http/inbox.ts`.

- `derniereAttente(tenantId, portee): Promise<{ id; nom; waId; apercu; depuis } | null>` : la conversation entrée le plus récemment, depuis
  moins de cinq minutes et plus de six secondes (un fil ouvert à l'écran passe « lu » en quatre), parmi celles qui attendent un HUMAIN (la règle de la page HubSpot, `a-traiter-hubspot.pg.ts` : l'agent de Meta qui
  va répondre ne sonne pas) et qui concernent cette personne (`ecritureSql`, comme la pastille). L'entrée est l'escalade, sinon le premier
  message sans réponse : qui insiste ne sonne pas deux fois.
- `GET /conversations/unread-count?attente=1` rend aussi `attente` ; sans le paramètre, la réponse d'avant.

**Tests** (intégration) : les droits de chaque rôle, un autre espace, STOP, bloqué, archivé, traité, déjà lu, escaladé après lecture.

## Tâche 5 : la cloche

`web/lib/guet.ts`, `web/public/guet.js`, `web/components/ClocheInbox.tsx`, `AppShell.tsx`, `web/lib/marque-contexte.tsx`.

- La cloche, dans l'en-tête de la liste : un clic l'allume pour ce navigateur, fait entendre le son et demande l'autorisation ; un refus se
  dit. Elle ne se montre que si l'API rend `attente`.
- Allumée, la pastille se relit toutes les dix secondes par un minuteur hors de la page. Une attente plus récente que la dernière signalée à
  ce navigateur (retenue par espace, donc une fois pour tous ses onglets) sonne et notifie, sauf la conversation affichée à l'écran. Un clic
  sur la notification ouvre la conversation.
- Le titre de l'onglet : « (2) Inbox » tant que quelque chose attend, cloche allumée ou non.

**Tests** : `web/lib/guet.test.ts`, puis un e2e qui fait entrer une conversation, page Contacts ouverte.

## Tâche 6 : le visiteur, dans le fil

`web/components/PresenceVisiteur.tsx`, `web/app/inbox/page.tsx`, `web/lib/api/inbox.ts`. « En ligne » ou « Parti il y a 4 min », et sa page,
dans l'en-tête (dans le menu au téléphone) ; au-dessus de la réponse, « Parti il y a 12 min : il lira votre réponse à son retour. »

## Tâche 7 : les pages

Avec le code : `documentation.md`, journal, `wip.md`, `todo.md`. Une fois l'API en ligne, dans un second push : la cloche, qui sert à tous
les canaux, dans `features.md`, la fiche d'aide de l'Inbox et ses pages. Le reste du Live Chat attend « La mise en vente ».

## Ce que les tests ne disent pas, et qui mordrait

1. **Un onglet caché depuis dix minutes** : le navigateur le ralentit. Le minuteur hors page est fait pour ça, seul un vrai Chrome le dit.
2. **Le son après un rechargement** : un navigateur l'interdit avant le premier clic. La notification sonne alors elle-même.
3. **L'économiseur d'un ordinateur portable** gèle les onglets : le titre et l'e-mail restent.
4. **Une bulle encore en cache** sur le site du client, avec le panneau neuf : ni point ni page, rien d'autre.

## Méthode de livraison

**Un implémenteur, puis UNE relecture indépendante du diff** : la pastille est lue par tous les onglets de tous les espaces, la porte du
chat est publique, et une partie des règles ne se voit que dans un navigateur. 🔴 **L'essai réel qui clôt le lot**, dans la SANDBOX : un
visiteur écrit depuis un téléphone pendant que la console est derrière un autre onglet, la demande est prise dans la minute ; il ferme le
panneau, l'équipe lui répond, le point s'allume ; équipe fermée, le panneau dit l'heure de reprise.

## Déploiement

`migration=avant` (deux colonnes nulles, instantané). La console part au push, avant l'API : elle ne montre rien de neuf tant que l'API ne
le rend pas, sauf le titre de l'onglet. Le chat reste réservé à `CHAT_SITE_ESPACES`. Retour arrière : l'image précédente ignore les colonnes.
