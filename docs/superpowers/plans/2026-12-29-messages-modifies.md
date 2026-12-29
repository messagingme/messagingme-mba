# Un message modifié ou supprimé se lit comme sur WhatsApp

Relevé en production le 2026-12-29, sur trente jours : 89 corrections de clients (18 espaces), dont l'Inbox n'affichait que `[edit]` ; 84
suppressions (21 espaces), affichées `[revoke]` ; 97 corrections tapées par des marchands dans leur application, dont l'Inbox gardait l'ancien
texte. Meta n'envoie ces événements qu'aux numéros en coexistence. L'original est retrouvé 89 fois sur 89, dix secondes avant (médiane) ; douze
fois, une réponse était partie entre les deux.

## Ce qui change

1. **Le client corrige** : le message `edit` porte le texte corrigé et l'identifiant de l'original (`button_payload`, comme une réaction).
   L'Inbox montre la correction, « Modifié » ; l'original disparaît, sauf si l'espace a répondu entre les deux ou s'il portait un fichier.
2. **Le client supprime** : `revoke` porte `[supprimé]` et l'identifiant de l'original. Le message reste lisible pour l'équipe, « Supprimé par
   le client ». Une suppression ne retire pas « Traité ».
3. **L'agent IA** lit la correction à la place de l'original, et ne lit plus un message supprimé (`memoireDuFil`). Aucun tour ne part sur une
   correction : elle suit son message de quelques secondes, l'agent répondrait deux fois.
4. **Un message corrigé en STOP désabonne.**
5. **Le marchand corrige depuis son application** : son message change en place, sans nouvelle ligne (les statistiques comptent les lignes).

Une seule règle, `etatsDesMessages` (`web/lib/partage/corrections.ts`), sert l'écran, la mémoire de l'agent et l'analyse des conversations. Aucune migration.

## Hors du lot

La suppression par le marchand (55 en trente jours) reste journalisée. Aucun événement `message.received` sur une correction : un robot branché
sur les webhooks répondrait deux fois.

## Méthode de livraison

Implémenteur seul, puis UNE relecture indépendante du diff : la production emprunte ce chemin (chaque message reçu) et il porte des invariants
invisibles (qui lit `body` et `button_payload`). Essai réel qui clôt le lot : le premier vrai cas chez un client (environ
trois par jour), lu par sonde ; la SANDBOX n'est pas en coexistence, Meta n'y annonce jamais ces gestes.
