# Le Live Chat : le widget qui continue sur WhatsApp

Conception approuvée par Julien le 25 décembre 2026 (« Oui, construis »), reprise le même jour sur sa demande : « un 3e sorte de widget : quand le client a aussi whatsapp
connecté, je voudrais un widget qui ouvre du live chat et ou on laisserait la possibilité au client de continuer la conversation sur whatsapp
à l'intérieur du widget avec une petite icone whatsapp ». Elle prolonge [la conception du canal](2026-12-23-live-chat-site-design.md), dont les
décisions valent ici, et passe devant [la mise en vente](2026-12-24-live-chat-lot-6-mise-en-vente-design.md).

## Pourquoi

Un visiteur du site est anonyme : une fois parti, il ne se rejoint plus. S'il continue sur WhatsApp, il devient un contact comme les autres :
son numéro est prouvé, l'équipe peut lui répondre après son départ, et une campagne pourra l'atteindre s'il l'accepte.

Le lot réussit si une conversation commencée sur le site se finit au téléphone sans que le visiteur répète quoi que ce soit, avec une seule
fiche et une seule conversation dans l'Inbox. Il est raté si quelqu'un lit, depuis le site, un message WhatsApp d'une autre personne.

## Ce que règle le client

« Quand on clique sur la bulle » propose trois choix au lieu de deux :

1. Ouvrir WhatsApp
2. Ouvrir le Live Chat
3. **Ouvrir le Live Chat, avec une icône WhatsApp** : « Le visiteur commence sur votre site et continue sur WhatsApp quand il veut. »

Le troisième ne s'affiche que si un numéro WhatsApp est relié. La case « Proposer aussi WhatsApp » disparaît : c'est ce choix.

## Ce que voit le visiteur

```
  Dans le chat                               Il touche l'icône, sur un ordinateur
 +------------------------------------+     +------------------------------------+
 | Maison Lin             (WA)  ...  x|     | <  Continuer sur WhatsApp          |
 |------------------------------------|     |------------------------------------|
 | Quel tissu vous plaît ?            |     |            [ QR code ]             |
 |  [ Le lin ]  [ Le velours ]        |     |  Scannez avec votre téléphone,     |
 |                                    |     |  puis envoyez le message déjà      |
 |------------------------------------|     |  écrit.                            |
 | Écrire un message        [Envoyer] |     |  Ouvrir WhatsApp sur cet ordinateur|
 +------------------------------------+     +------------------------------------+
```

1. **L'icône est toujours là**, en haut du chat : le logo WhatsApp dans un rond blanc, lisible quelle que soit la couleur choisie. Elle remplace le
   lien « Vous préférez WhatsApp ? » du bas, qui ouvrait une conversation neuve.
2. **Il la touche.** Au téléphone, WhatsApp s'ouvre avec un message prêt : « Je continue ici ma conversation (K7P2-QX9M) ». Sur un ordinateur, le
   QR code s'affiche dans le chat. Il envoie le message.
3. **La dernière question lui est reposée sur WhatsApp**, avec ses boutons ; si un agent IA lui parlait, l'agent reprend en sachant ce qui
   s'est dit ; si l'équipe le suivait, elle garde la conversation.
4. Le chat du site dit « Cette conversation continue sur WhatsApp ». Il ne montre plus rien de la suite ; son icône y ramène, sans message déjà écrit.

Il n'a encore rien écrit : l'icône ouvre WhatsApp avec le message pré-rempli du widget, comme la bulle WhatsApp d'aujourd'hui. Quand l'équipe est
fermée, ou ne répond pas depuis deux minutes, le chat le propose de lui-même : « Recevoir la réponse sur WhatsApp ».

## Ce que voit l'équipe

Une seule conversation, celle de WhatsApp. Les messages du site y sont remontés, à leur date, avec la mention « Live Chat ». La fiche garde les
réponses, les étiquettes et les champs remplis sur le site.

## Les approches

**L'endroit de l'icône.** (A) En haut, à côté de la croix : toujours visible, même pendant qu'il écrit. (B) À côté du champ : la ligne porte déjà le
trombone et « Envoyer », le champ deviendrait trop court au téléphone. **Proposé : A.**

**Réunir les deux conversations.** (A) Une fiche, deux conversations : peu de travail, mais l'équipe doit ouvrir la seconde pour savoir de quoi on
parle, et l'agent IA ne sait rien de la première. (B) Les messages du site passent dans la conversation WhatsApp. **Proposé : B.** Un message porte
déjà son canal : rien ne change dans leur affichage.

**Prouver le numéro.** (A) Il tape son numéro dans le chat : il peut taper celui d'un autre. (B) On lui envoie un code par WhatsApp : un modèle à
faire valider chez Meta, et un message payant. (C) C'est lui qui écrit, avec un code affiché sur le site. **Proposé : C**, gratuit, sans modèle, et
sa fenêtre de 24 heures s'ouvre.

## Les règles

- **Le code** : huit caractères au hasard, valable 24 heures et une seule fois, lié à ce visiteur et à cet espace. Reconnu à la réception, comme le
  mot de test d'un scénario (`src/workflow/test-token.ts`).
- 🔴 **Relier ferme le fil du site.** Le jeton du navigateur ne vaut plus rien, « Nouvelle conversation » repart de zéro. Sans quoi celui qui a commencé
  sur le site pourrait envoyer son lien à quelqu'un d'autre, puis écrire au nom de cette personne.
- **Un numéro déjà connu** : la fiche existante gagne. On lui ajoute les étiquettes du visiteur et les champs qu'elle n'a pas ; aucun champ rempli
  n'est écrasé. La fiche du visiteur disparaît, et ne compte plus dans la limite.
- **Un numéro inconnu** : la fiche du visiteur reçoit le numéro, sans autre changement. Un client qui cache son numéro sur WhatsApp est relié par
  l'identifiant que WhatsApp donne à la place, comme aujourd'hui.
- **Deux scénarios en cours, un de chaque côté** : celui du site continue, celui qui attendait sur WhatsApp se ferme. C'est ce que fait déjà un widget
  WhatsApp, et l'inverse romprait la promesse : un client qui n'a jamais répondu à une campagne a toujours un scénario en attente, et la question du
  site ne lui serait jamais reposée. Un scénario né d'une commande ou d'un rendez-vous reste à côté, comme partout. (Règle inversée en écrivant le plan.)
- **La question en attente est un template** : elle repart en vrai template, payé selon sa catégorie ; un Utility n'y coûte rien, la fenêtre vient de
  s'ouvrir. Un Marketing repart même sans accord : le visiteur l'avait sous les yeux et demande à continuer. Les Marketing suivants du scénario
  gardent la règle d'un widget WhatsApp, l'accord de la fiche. (Précisé à la relecture du 25 décembre.)
- **Contact bloqué, STOP, mode « Votre application », agent de Meta** : exactement ce que fait aujourd'hui un message WhatsApp.
- **Le numéro est délié plus tard** : le chat reste ouvert, l'icône disparaît.
- **Aucun accord marketing** n'en découle : écrire sur WhatsApp ouvre une conversation, rien d'autre.

## Comment

Le troisième choix ne demande aucune colonne : c'est un widget qui ouvre le chat (`ouvre = 'site'`) et dont le réglage `chat.whatsapp`, qui existe,
est vrai. Aucun widget de production n'ouvre encore le chat (relevé le 25 décembre) : ce réglage change de sens sans rien casser.

Une table des codes (code, espace, visiteur, échéance), une migration, `avant`. Le code est préparé dès le premier message, pour que l'icône reste un
simple lien : une fenêtre ouverte après une attente du réseau est bloquée par Safari.

La réunion se fait dans une seule transaction, les deux fiches verrouillées : fiche, messages, analyse, étiquettes, affectation, parcours. Ce verrou
est nécessaire : un message WhatsApp et un message du site passent par deux files différentes, qui peuvent traiter la même personne au même instant.

Le parcours du site est déplacé dans cette transaction, puis le scénario repart de son bloc en attente par le départ « à ce bloc » qui existe
(`runFrom`), qui ferme le parcours déplacé : un arrêt entre les deux laisse un parcours qui attend, jamais un parcours perdu. Les réponses déjà
données sont sur la fiche. Rien de tout cela ne touche un message WhatsApp ordinaire : sans code dans le texte, la réception ne change pas.

## Ce que ça ne fait pas

Réunir deux fiches à la main dans la console. Revenir de WhatsApp vers le site. Continuer en RCS. Montrer la suite de la conversation WhatsApp dans
le chat du site : quelqu'un d'autre pourrait être devant l'ordinateur.

## Livraison

Un implémenteur, une relecture du diff. Les scénarios de démonstration rejoués avec un passage sur WhatsApp à chaque étape, et comparés au même
chemin commencé sur WhatsApp. Fermé à tous, sauf la SANDBOX. Essai réel : commencer un scénario sur le site depuis un ordinateur, scanner le QR code,
finir au téléphone ; une seule fiche, une seule conversation, et le site ne montre plus rien. Le refaire avec un numéro déjà client, puis entièrement
depuis un téléphone.

## Annexe : où toucher

- **Le panneau** : l'en-tête et `bas` de `src/chat-site/panneau.client.js` ; `whatsapp` de la page (`src/chat-site/page.ts`, `rendre` de
  `src/http/chat-site.ts`).
- **La console** : `web/components/WidgetFormulaire.tsx` (les choix), `web/components/WidgetChat.tsx` (la case retirée, l'aperçu),
  `web/app/widgets/page.tsx` (ce que dit la carte).
- **La réception** : `processTestTokens` (`src/webhooks/test-token.ts`, appelé par `src/webhooks/handler.ts`) est le précédent, un code lu dans le
  texte avant les automations, et le message consommé.
- **Ce qui désigne une conversation** : `conversation_messages`, `conversation_analysis` (sa clé), `conversation_evenements`, les actions de l'agent
  (`agent_actions`). **Par l'adresse** : `workflow_runs`, `agent_sessions`, `agent_actions`, `workflow_node_events`, `automation_fires`,
  `widget_tirs`, `echecs_messages`, `documents_contact` (les fichiers du visiteur, sept jours). **Une fiche** : `conversations`, `workflow_runs`,
  `envois_evenements`, `ventes_attribuees`, `tracked_link_clicks`, `pieces_question`.
- **L'état du fil à reprendre** : affectation (personne ou groupe), `control_owner`, `escaladee_le`, `urgente_le`, `last_message_at`,
  `last_direction`, `last_read_at`, la présence du visiteur (`visiteur_vu_le`, `visiteur_page`), qui s'efface.
- **Le départ à un bloc** : `runFrom` (`src/workflow/executor.ts`), avec la politique d'un lancement par le contact lui-même
  (`src/workflow/lancements.ts`) : il reprend le fil à l'agent de Meta, jamais à un opérateur. 🔴 Il repart de la version du scénario que le visiteur
  suivait (`workflow_runs.graphe_fige`) et de l'événement qui l'a fait naître (`evenement`) : sur la version publiée depuis, son bloc peut ne
  plus exister.
