# Le connecteur d'API par client et secret (OAuth « client credentials »)

Décision de Julien du 2026-12-04 (« Oui, maintenant »), après la table des CRM du CSM : Salesforce, Zoho CRM et Sellsy
n'acceptent qu'OAuth, par un client et son secret, que notre connecteur ne sait pas demander. Il ne connaît que
l'identifiant et le mot de passe (`oauth_password`, plan `2026-11-25-connecteur-oauth-et-piece-en-fichier.md`).

## Le but

Un système connecté se déclare en mode « Client et secret (OAuth) » (`oauth_client`) : l'adresse du jeton, le
`client_id`, un scope facultatif ; le secret du client se colle dans la console comme toute clé. Le jeton se demande en
`grant_type=client_credentials`, se garde en mémoire et se renouvelle seul, comme celui du mode par mot de passe.
Pour Zoho, le mot posé devant le jeton se règle (`Zoho-oauthtoken` au lieu de `Bearer`), et son `soid` part dans
l'adresse du jeton (`…/oauth/v2/token?soid=ZohoCRM.<id>`), que la demande garde telle quelle.

Lu à la source le 2026-12-04 :
- Salesforce : `POST https://<My Domain>.my.salesforce.com/services/oauth2/token`, `grant_type`, `client_id`,
  `client_secret` dans le corps ; aucun scope accepté ; pas d'`expires_in` dans la réponse (notre durée par défaut) ;
  une External Client App avec le flux activé et un utilisateur d'intégration.
- Sellsy : `POST https://login.sellsy.com/oauth2/access-tokens`, client « Personal » seulement ; l'exemple de la doc
  envoie un corps JSON, le corps en formulaire (la norme, RFC 6749) n'y est pas dit : l'essai le tranchera.
- Zoho : `POST {accounts}/oauth/v2/token`, `grant_type`, `client_id`, `client_secret`, `scope` exigé, `soid`
  (`ZohoCRM.<zsoid>`) ; jeton d'une heure ; la doc montre les paramètres dans l'adresse, le corps n'y est pas dit.
  Mesuré à l'essai réel (2026-12-04) : Zoho ne lit PAS le secret dans le corps (`invalid_client_secret`), il l'accepte
  dans l'adresse et en en-tête `Basic` ; il rend ses refus en 200 (`{"error":…}`). Le secret du client part donc en
  `Basic`, la voie que la RFC 6749 (2.3.1) oblige tout serveur à accepter, et que Salesforce accepte aussi.

## Tâches

1. Migration 0341 : les deux CHECK de `agent_tool_sources` (`auth_kind_check`, `auth_chk`) admettent `oauth_client`,
   recréés sous leurs noms (lus en base avant le déploiement), sur-ensembles des anciens.
2. `src/agent/sources.ts`, `source-configuration.ts`, `sources.pg.ts` : le mode neuf, sa configuration (sans
   identifiant), le préfixe facultatif ; changer de rôle du secret (clé, mot de passe, secret client) le fait ressaisir.
3. `src/agent/jeton-oauth.ts` : la demande en `client_credentials`, le préfixe dans l'en-tête, le reste partagé
   (cache, pause après refus, une demande en vol par source).
4. La route (`src/http/agent-sources.ts`), l'outil MCP (`create_connector_system`), l'écran Connecteurs API.
5. La fiche « Brancher un connecteur API » (et sa version anglaise), `features.md`, `documentation.md`, et la table des
   outils du CSM (Salesforce, Zoho CRM, Sellsy en direct).

## Tests

Unitaires : la demande de jeton (corps, préfixe, refus), la validation (champs exigés selon le mode, ressaisie du
secret), l'outil MCP et sa parité de schéma, la table du CSM. Intégration (Postgres de la CI, banc PGlite avant) : une
source `oauth_client` s'écrit, se relit, et la contrainte refuse un mode inconnu. Chaque garde neuve vérifiée dans les
deux sens.

## Déploiement

`migration=avant` : relâcher un CHECK, l'ancien code y survit (il n'écrit ni ne lit jamais `oauth_client`). Retour
arrière : recréer l'ancienne contrainte échoue tant qu'une source `oauth_client` existe (les retirer d'abord). Après le
code, `aide:charger` depuis la tête d'origin (la fiche est publique).

La fenêtre, dite : la console et la vitrine se publient au push, l'API à son déploiement (après la CI et l'approbation
de Julien). Entre les deux, l'option « Client et secret (OAuth) » est refusée par l'API en 400, avec son message, sans
rien écrire ; les autres modes ne changent pas. Le déploiement part dès la CI verte pour la réduire.

## Méthode de livraison

Implémenteur par lot et une relecture indépendante du diff, parce que le chemin est emprunté par la production (chaque
appel d'un agent à un connecteur passe par `jeton-oauth.ts`) et qu'il manie des secrets. Ni feature-loop (l'essai qui
compte n'est pas un test), ni workflow.

L'essai réel qui clôt le lot : sur la SANDBOX, un système Zoho CRM (offre Free, un Self Client) ou Salesforce (Developer
Edition) branché en « Client et secret », le secret collé par Julien dans la console, puis `test_connector_system` et un
appel de recherche de contact qui rend 200 avec le jeton obtenu ; relu dans le journal des erreurs système (vide).
