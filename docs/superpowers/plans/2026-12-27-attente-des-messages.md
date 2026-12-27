# Attendre le prochain message, sans relire la liste en boucle

## Le besoin

Une IA branchée sur le serveur MCP sans serveur à elle (un agent dans le nuage, un assistant de conversation) ne peut pas recevoir nos
webhooks. Pour savoir qu'un client a écrit, elle relit `list_conversations` en boucle : un agent mesuré le faisait toutes les sept secondes
et butait sur la limite horaire des appels. Il lui manque un outil qui ATTEND.

## Ce que le lot fait

1. **`wait_for_messages`**, un outil de lecture ouvert à toutes les offres et à une clé d'API. Il rend les messages ENTRANTS arrivés depuis
   un repère (WhatsApp et Live Chat), dès qu'il y en a, sinon au bout de 25 secondes, par pas de 2 secondes, sans connexion tenue entre
   deux pas : le modèle est `watch_whatsapp_connection`.
2. **Entrée**, tout facultatif : `cursor` (rendu par l'appel précédent), `since` (une date avec son fuseau, au premier appel seulement, 24 heures en arrière au plus),
   `conversation_id` (un seul fil), `a_traiter` (les fils qu'aucun scénario ni agent ne tient et qui attendent une réponse, le prédicat de
   la liste). Sans repère : à partir de maintenant.
3. **Sortie** : `messages` (identifiant public, conversation, contact, numéro, canal, type, texte, date, `handled_by`), 50 au plus, le
   `cursor` suivant, et `suite`, la marche à suivre. `handled_by` est toujours rendu : un scénario ou un agent IA répond peut-être déjà,
   l'outil le dit et ne bloque rien.
4. **Le repère ne perd ni ne répète un message.** Une ligne porte l'heure du début de son écriture : une écriture ralentie (un verrou de
   migration) peut devenir visible APRÈS une ligne plus récente déjà rendue. Le repère recule donc toujours de 15 secondes derrière
   l'horloge de la base, et porte le début de l'identifiant de chaque message déjà rendu dans cette marge, que la lecture écarte. En rafale
   (plus de cent messages en quinze secondes), la marge se resserre aux cent derniers pour que le repère reste court. Une somme de contrôle
   refuse un repère mal recopié. Un message déjà rendu reste relu même quand « à traiter » l'écarte ensuite : il ne revient pas deux fois.
5. **Trois plafonds, pour qu'une attente n'occupe pas l'API** : une attente à la fois par accès, 5 par espace, et 20 par copie de l'API, sous
   le seuil de 35 requêtes simultanées qui lance la seconde copie (`ops/scaleway/conteneur-api.json`, tenu par un test). Au-delà, l'outil
   lit une fois et rend tout de suite, avec le délai avant de rappeler.
6. **Faire connaître l'outil** : une phrase dans les instructions du serveur, et une ligne dans le résultat de `list_conversations` appelé
   avec `since` (une IA déjà branchée garde son ancienne liste d'outils). Le CSM de la console ne l'a pas : son attente tiendrait le panneau.

Aucune migration : `conversations` se lit par (espace, dernier message), `conversation_messages` par (conversation, date), deux index déjà là.

Hors du lot : l'abonnement aux événements MCP (le second lot de l'étude), et le nom de l'outil dans le refus de la limite horaire, qui
appartient au comptage des appels.

## Méthode de livraison

En direct, sans agent, puis une relecture indépendante du diff : le serveur MCP est un chemin que la production emprunte, et l'attente
tient une requête ouverte sur l'API. Aucune migration, un outil de lecture, réversible tant qu'aucune IA ne s'y est branchée.

L'essai réel qui clôt le lot : une IA sans plugin, reliée au serveur MCP d'un espace d'essai, appelle `wait_for_messages` ; Julien écrit
depuis son téléphone ; elle reçoit le message dans les secondes qui suivent, sans avoir relu la liste, et y répond.

## Tests

- `tests/mcp-attente-messages.test.ts` : le repère (premier appel à partir de maintenant, `since`, marge de 15 secondes, un message
  devenu visible en retard est rendu une fois et une seule, la rafale, un repère forgé refusé), l'attente (rend dès qu'un message arrive,
  rend vide à 25 secondes), les deux plafonds, libérés même quand la lecture échoue.
- `tests/integration/inbox-entrants.integration.test.ts` : la lecture en base, bornée à l'espace (un message d'un autre espace n'est jamais
  rendu), un seul fil, « à traiter », un contact bloqué, un message sortant.
- `tests/mcp-serveur.test.ts` : l'outil listé pour toutes les offres et pour une clé, absent du CSM de la console.
- La parité avec `ops/scaleway/conteneur-api.json` : le plafond par copie reste sous le seuil de la seconde copie.

## Déploiement

`migration=aucune`. L'API d'abord, puis le plugin, dont la liste des outils nomme `wait_for_messages`. La page Développeurs de la vitrine
et le compte des outils de la page Tarifs changent avec lui.
