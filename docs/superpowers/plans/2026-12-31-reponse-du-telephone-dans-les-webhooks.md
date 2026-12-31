# La réponse tapée sur le téléphone, envoyée à l'application du client

## Le besoin

Un espace en coexistence garde son application WhatsApp Business. Quand la personne répond depuis son téléphone, son outil (CRM, IA) n'en sait
rien : il interroge l'API en boucle, ou répond une deuxième fois. Meta nous envoie déjà cette réponse (`smb_message_echoes`), et nous l'écrivons
dans la conversation. Décision de Julien du 2026-12-31 : on l'envoie à l'application, à partir du Solo, jamais en Free.

## Ce que le lot fait

1. Un type d'événement, `message.sent_from_phone` : `contact`, `conversation_id`, `channel`, `message_id`, `message_type`, `text`. Décoché par
   défaut, comme `agent.action` : une application qui ne l'attend pas ne doit pas le recevoir.
2. Il part de l'écho (`src/webhooks/echos-coexistence.ts`), après l'écriture du message et la remise du fil à l'équipe, par la distribution
   d'espace (`distribuerEvenementEspace`). Son identifiant vient de celui de Meta : un écho redélivré ne part pas deux fois. Un échec est
   journalisé, il ne retient ni le message ni la remise du fil. Sans fiche, rien ne part : l'effacement ne retrouverait pas la ligne d'envoi.
3. La porte est la fonction `console` de la grille (Solo et au-delà), posée deux fois : à l'abonnement (création, ajout du type à une adresse),
   un 402 qui nomme la formule et donne son lien ; à la distribution, pour un espace revenu en Free. Les trois portes (console, `/v1`, MCP)
   passent par `src/evenements/gestion.ts`, donc par la même garde.
4. La console : la page des webhooks n'existe qu'à partir du Solo, la case y est donc toujours ouverte. Une adresse existante peut enfin changer
   ses événements depuis sa carte : un Solo n'a qu'une adresse, il devrait sinon la supprimer et changer de secret pour cocher ce type.
5. Le contrat OpenAPI, le SDK, la doc publique, les fiches d'aide et leurs traductions, la page des tarifs, les outils MCP et le manuel le disent.

Ce qui ne change pas : les abonnements d'une IA (`message.received` seul), `conversation.needs_reply`, une modification ou une suppression faite
sur le téléphone (non signalée), un média (son type part, pas le fichier).

Aucune migration, aucun réglage. La console part au push, l'API à l'approbation : entre les deux, le type n'est pas dans la liste que l'API rend,
donc sa case n'apparaît pas encore. Rien ne casse.

## Méthode de livraison

En direct, sans agent, puis une relecture indépendante du diff : chaque réponse tapée sur un téléphone emprunte ce chemin, le même que la remise
du fil à l'équipe. Réversible : rien ne change de forme en base.

**L'essai réel qui clôt le lot** : un espace Solo en coexistence, une adresse abonnée, une réponse tapée sur le téléphone, et l'événement livré
dans le journal de l'adresse. La SANDBOX n'est pas en coexistence : l'essai se fait sur un vrai téléphone relié, ou se lit sur le premier cas.
