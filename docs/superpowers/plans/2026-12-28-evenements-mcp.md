# ChatGPT prévenu quand un client écrit (événements MCP)

## Ce que ça change pour un client

« Préviens-moi quand un client m'écrit », dit une fois à ChatGPT : chaque message WhatsApp ou RCS reçu réveille une tâche, sans personne devant l'écran. ChatGPT lit,
prévient, ou prépare une réponse. Aujourd'hui, il ne le sait que pendant qu'on lui parle (`wait_for_messages`, 25 secondes par appel).

**Réservé à partir de la formule Pro** (décision de Julien, 2026-12-28) : ces réveils remplacent des appels répétés, donc retireraient à la Free
et au Solo la limite qui les fait changer de formule. Ailleurs, la fonction n'est pas annoncée : ChatGPT ne la voit pas.

## Ce qui ne dépend pas de nous

Lu chez OpenAI le 2026-12-28 : les tâches par événement demandent un ChatGPT payant (ni gratuit, ni Go) ; elles partent 30 fois par heure et 720 fois par
jour au plus ; un envoi peut y attendre un accord. L'aide d'OpenAI ne dit pas si un serveur ajouté à la main suffit, ou s'il faut le plugin de
l'annuaire. L'essai réel le dira.

## Le périmètre

1. **Trois méthodes sur `/mcp`** : `events/list`, `events/subscribe`, `events/unsubscribe`, et `events` annoncé dans `initialize`, pour les seuls espaces
   ouverts. La forme est celle de la page d'OpenAI (`developers.openai.com/plugins/build/mcp-events`). La norme finale (SEP-3415) demande la révision
   2026-07-28 du protocole, que ce serveur ne parle pas : hors de ce lot.
2. **Un événement**, `message.received` : le message, sa conversation, le contact, qui tient déjà la conversation. Mêmes champs que `wait_for_messages`. Un
   filtre facultatif : `conversation_id`. Un contact bloqué ne réveille personne, comme dans la liste.
3. **L'abonnement est une ligne d'`adresses_evenements`** (0395), donc le même secret chiffré, le même journal, les mêmes gardes d'adresse, le même effacement
   d'un contact. Il ne compte pas dans les adresses de webhook du client et n'apparaît pas parmi elles : l'admin le voit et le coupe dans « Applications autorisées ».
4. **Il s'arrête tout seul** : à son échéance (7 jours, renouvelés par ChatGPT), à la fin de la connexion, quand la personne n'est plus administratrice, quand
   l'espace quitte le Pro. Relu à la distribution ET à l'envoi.
5. **L'adresse prouve qu'elle attend nos messages** avant le premier : un défi signé, auquel elle répond. Quatre tentatives en un quart d'heure ensuite, pas
   vingt-quatre heures : un message vieux d'une journée ne réveille plus personne.
6. **Limites** : 5 abonnements actifs en Pro, 10 en Business, aucune limite en Entreprise. Un `events/subscribe` compte comme un appel d'outil.

Un interrupteur, `MCP_EVENEMENTS_ESPACES` (conteneur de l'API seulement, vide : fermé à tous) : la SANDBOX d'abord. Il tient aussi la relecture du plugin par OpenAI, en
cours : pour tout autre espace, `/mcp` répond exactement comme avant.

## Méthode de livraison

En direct, sans agent, puis une relecture indépendante du diff : la distribution est le chemin de chaque message reçu, et l'abonnement porte des
invariants que le compilateur ne voit pas (il ne doit entrer ni dans la limite, ni dans le gel, ni dans la liste des adresses d'un client). Réversible :
interrupteur vide, plus rien ne s'annonce ni ne s'abonne.

**L'essai réel qui clôt le lot** : un compte ChatGPT payant relié à la SANDBOX, une tâche « préviens-moi quand un client écrit », un message envoyé d'un téléphone. On
relève : la tâche se réveille-t-elle, en combien de temps, et l'envoi d'une réponse attend-il un accord ? Rien ne s'ouvre aux clients avant.

## Tests

- Protocole : fermé, rien n'est annoncé et les méthodes sont inconnues ; une clé d'API refusée ; la forme exacte de chaque réponse ; secret, adresse, mode et arguments
  refusés un par un ; défi raté, délai ; l'abonnement rejoué garde son identifiant et tourne le secret.
- Distribution : le corps de l'abonnement et celui du webhook du même message, chacun le sien ; le filtre ; le contact bloqué ; les deux limites séparées.
- Envoi : les quatre en-têtes, la fenêtre d'un quart d'heure, 410 et 413 sans réessai.
- Base : jamais dans la liste ni le compte des adresses ; éteint par la révocation, la déconnexion, la rétrogradation, l'échéance ; purgé ; un espace ne touche jamais l'autre.
- Un inventaire dérivé du code : chaque requête sur `adresses_evenements` dit ce qu'elle fait des abonnements.

## Déploiement

La migration 0395 seule, appliquée avant que son code n'arrive sur `main`. Puis le code (`migration=aucune`), l'interrupteur vide. Puis l'interrupteur à la SANDBOX.

**À faire à l'ouverture, pas avant** (une fonction fermée ne se promet pas) : la fiche d'aide « Brancher Messaging Me dans ChatGPT », les tarifs du site, la FAQ du
plugin, la recette de l'IA, et la fiche de l'annuaire d'OpenAI une fois sa relecture finie.
