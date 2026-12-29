# La publicité d'un message, dans le webhook « message reçu »

## Le besoin

Une application branchée sur nos webhooks ne sait pas quelle publicité Click-to-WhatsApp amène un client : Meta le dit au premier message après le
clic, on le garde (`arrivees_pub`), on ne le rend pas. Décision de Julien du 2026-12-29 : on le rend, à partir du Solo, jamais en Free.

## Ce que le lot fait

1. `message.received` gagne `referral` : `source_id`, `source_type`, `source_url`, `headline`, `ctwa_clid`, les noms de Meta. `null` sur un message
   qui ne vient pas d'une publicité, et toujours en Free.
2. L'arrivée publicitaire s'écrit AVANT le signal de la réponse : la file des webhooks part dès ce signal et relit la ligne.
3. La porte est la fonction `console` de la grille (Solo et au-delà), comme Klaviyo et Calendly : aucune fonction neuve.
4. Le contrat OpenAPI, le SDK, la doc publique, la fiche d'aide, la page des tarifs et le manuel le disent.

Ce qui ne change pas : `conversation.needs_reply`, les abonnements d'une IA, et les champs `pub_id` et `pub_titre` de la fiche, lisibles partout.

Aucune migration, aucun réglage. La console et la vitrine partent au push, l'API à l'approbation du déploiement : entre les deux, la doc décrit un
champ que l'API n'envoie pas encore. Aucun écran ne l'appelle, rien ne casse ; le déploiement suit la CI.

## Méthode de livraison

En direct, sans agent, puis une relecture indépendante du diff : chaque message reçu emprunte ce chemin, et l'ordre des étapes du webhook porte un
invariant que le compilateur ne voit pas. Réversible : rien ne change de forme en base.

**L'essai réel qui clôt le lot** : un clic sur une vraie publicité Click-to-WhatsApp, un message envoyé, et `referral` rempli dans le journal d'une
adresse de webhook d'un espace Solo.
