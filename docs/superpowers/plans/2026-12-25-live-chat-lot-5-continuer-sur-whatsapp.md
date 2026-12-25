# Le Live Chat, lot 5 : continuer sur WhatsApp

> **Pour l'agent qui exécute :** superpowers:executing-plans, tâche par tâche, un test rouge avant chaque code.

**But** : une conversation commencée sur le site se finit au téléphone, sans rien répéter, avec une seule fiche et une seule conversation.

**Conception** : [2026-12-24-live-chat-lot-5-continuer-sur-whatsapp-design.md](../specs/2026-12-24-live-chat-lot-5-continuer-sur-whatsapp-design.md),
approuvée le 2026-12-25. **Une livraison, une relecture. Une migration, `avant`.**

## Contraintes de ce lot

- 🔴 Un message WhatsApp ordinaire ne paie rien : une expression régulière sur son texte, et aucune lecture en base.
- 🔴 Une fois relié, le site ne montre plus rien et n'écrit plus rien : ni la porte, ni un message en retard, ni un tour d'agent en vol.
- 🔴 La réunion est UNE transaction, dont toutes les requêtes passent par son client. En échec, le message vit sa vie ordinaire et le code
  reste valable : jamais un message perdu.
- Un STOP dit d'un côté ou de l'autre tient ; aucun accord marketing ne naît de la réunion.
- Le code ne s'écrit jamais en clair dans un journal.
- Rien d'annoncé en public (vitrine, aide, `features.md`) avant « La mise en vente ».

## Tâche 1 : le code et le message prêt

Migration `chat_site_suites`, `src/chat-site/suite.ts`, `src/chat-site/suite.pg.ts`.

- La table : espace, visiteur, code, échéance, usage (quand, par quel message), et la conversation (`not null`, `on delete cascade`). Clé
  `(tenant_id, visiteur_id)`, unique `(tenant_id, code)`. La ligne vit autant que sa conversation : ni balayage, ni ligne dans la purge.
- `messageDeSuite(code, langue)` et `lireCodeDeSuite(texte)` : le lecteur ne juge que la forme `(XXXX-XXXX)`, dans toutes les langues.
- `PgSuites.codeDe(tenantId, visiteurId)` : le même code tant qu'il lui reste douze heures, un neuf sinon ; `suivie(tenantId, visiteurId)`.

**Tests** : la forme écrite se relit ; un message ordinaire, un code incomplet, un média ne lisent rien ; un autre espace ; un code renouvelé.

## Tâche 2 : la réunion

`PgSuites.relier(tenantId, code, entrant)`, `PgContactStore.recevoirLeVisiteur` (la fiche), `src/chat-site/suite.pg.ts` (le fil, les parcours).

- Rendu : `null` (code inconnu, périmé, déjà servi à un autre message) ou `{ visiteurId, runId, equipe }`, le même au rejeu du même message.
- **La fiche** : numéro inconnu, celle du visiteur le reçoit et perd son identifiant de visiteur (la liste de refus est lue et consommée) ;
  numéro connu, sa fiche gagne, reçoit étiquettes et champs vides, celle du visiteur disparaît.
- **Le fil** : pas de conversation WhatsApp, celle du visiteur change d'adresse ; sinon ses messages, évènements et actions passent dans
  l'autre, et la sienne disparaît. Affectation, « À traiter », « Urgent » et « Signalé » suivent. L'équipe garde ce qu'elle tenait.
- **Les parcours** du visiteur passent à la nouvelle adresse, sur WhatsApp, avec leurs sessions d'agent. S'il en a un en cours, les parcours
  ordinaires qui attendaient sur WhatsApp se ferment ; celui d'un événement (commande, rendez-vous) reste.

**Tests** (intégration) : les deux cas de fiche, les deux cas de fil, BSUID, champs et étiquettes, STOP des deux côtés, contact bloqué, fil de
l'équipe, rejeu, second message avec le même code, autre espace. Un test DÉRIVE du schéma chaque table qui porte `contact_id`,
`conversation_id` ou `wa_id`, et exige qu'elle soit déplacée ou écartée avec sa raison.

## Tâche 3 : la réception

`src/chat-site/arrivee-whatsapp.ts`, `src/webhooks/handler.ts`, `src/worker.ts`, `src/workflow/lancements.ts`.

- `relierLesSuites` : après l'écart des numéros déliés, AVANT la porte d'un espace plein (il est déjà compté) ; donc ni refus, ni seconde
  fiche, ni automation « nouveau contact ». Un message relié ne déclenche ni widget ni automation : son texte est le nôtre.
- `reposerLesQuestions`, après l'enregistrement : un parcours qui attend une réponse repart de son bloc par un type de lancement neuf,
  `suite_du_site`. Parti, le message est consommé ; refusé, il suit le chemin ordinaire, jamais le silence.
- Un bloc agent IA : le message est une réponse ordinaire, dans la même session. Un parcours endormi : il dort, comme aujourd'hui. Aucun
  parcours : « Qui répond » décide.
- L'agent de Meta : l'équipe ou le scénario qui tenait la conversation sur le site reprend le fil avant la lecture de sa liste. Il n'est pas
  attendu : s'il tenait déjà ce numéro, il peut encore répondre à ce message-là, comme aujourd'hui avec un widget WhatsApp.

**Tests** : chacun de ces cas, le rejeu, l'espace plein, et la table des lancements exécutée ligne à ligne.

## Tâche 4 : le site se tait

`src/http/chat-site.ts`, `src/chat-site/entrant.ts`, `envois.ts`, `src/worker.ts`.

- `GET /chat/:code/whatsapp?langue=` rend `{ lien, qr }` au visiteur qui a écrit, si le widget le propose et qu'un numéro répond.
- Conversation reliée : 410 `sur_whatsapp` sur chaque route, quel que soit l'âge du jeton.
- Un message du site traité après la réunion entre dans la conversation WhatsApp, sans rien faire avancer.
- Plus de conversation de visiteur, plus d'écriture vers le panneau : `creerEcrireAuVisiteur`, le seul écrivain d'un robot.

**Tests** : jeton neuf, jeton ancien, conversation effacée (réponse d'avant), message en retard, tour d'agent en vol.

## Tâche 5 : le panneau

`src/chat-site/panneau.client.js`, `panneau.css`, `page.ts`.

- L'icône dans l'en-tête, en lien simple ; au téléphone elle ouvre WhatsApp, sur un ordinateur la vue du QR code. Avant le premier message,
  elle ouvre le message pré-rempli du widget ; une fois la conversation partie, elle y ramène sans rien écrire. Le lien du bas disparaît.
- « Recevoir la réponse sur WhatsApp », sous le dernier message, quand l'équipe est fermée ou muette depuis deux minutes.
- `sur_whatsapp` : « Cette conversation continue sur WhatsApp », et « Nouvelle conversation ».

**Tests** (le vrai fichier, exécuté) : les deux appareils, avant et après le premier message, sans numéro, la fin.

## Tâche 6 : la console

`web/components/WidgetFormulaire.tsx`, `WidgetChat.tsx`, `web/app/widgets/page.tsx`, `web/app/inbox/page.tsx`.

- Trois choix ; le troisième quand la liste des widgets dit `whatsapp: true`, donc jamais sur l'API d'avant.
- Un message du site dans une conversation WhatsApp porte la mention « Live Chat ».
- Une conversation ouverte à l'écran et réunie ailleurs : l'écran le dit, jamais une page vide.

## Tâche 7 : les pages

`documentation.md`, journal, `wip.md`, `todo.md`, le nouvel ordre des lots. Pas `features.md`.

## Ce que les tests ne disent pas, et qui mordrait

1. **Safari** bloque une fenêtre ouverte après une attente : l'icône est un lien, prêt d'avance. Seul un iPhone le dit.
2. **Un appareil photo** devant un QR code sombre sur fond sombre : il se dessine sur un carré blanc.
3. **Un visiteur qui efface une partie du message** : sans code, c'est un message ordinaire, et une seconde fiche.
4. **Deux téléphones scannent le même code** : le premier message gagne, le second est une conversation neuve.

## Méthode de livraison

**Un implémenteur, puis UNE relecture indépendante du diff** : la réception des messages WhatsApp est le chemin le plus emprunté du produit,
la réunion déplace des données de clients sans retour, et ses invariants (contrats d'index, inventaires d'adresses) ne se voient pas à la
lecture d'un seul fichier. 🔴 **L'essai réel qui clôt le lot**, dans la SANDBOX : commencer un scénario sur le site depuis un ordinateur, scanner,
finir au téléphone ; une fiche, une conversation, et le site ne montre plus rien. Le refaire avec un numéro déjà client, puis depuis un téléphone.

## Déploiement

`migration=avant` (une table neuve). La console part au push, avant l'API : son troisième choix n'apparaît qu'une fois l'API déployée, et le
chat reste réservé à `CHAT_SITE_ESPACES`. Retour arrière : l'image précédente ignore la table ; les conversations déjà réunies le restent.
