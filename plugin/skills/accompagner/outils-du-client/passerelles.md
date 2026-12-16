<!-- GÉNÉRÉ depuis src/csm/ par scripts/csm/consigne.ts (dépôt messagingme-mba) : ne pas modifier à la main. -->

### Les passerelles

#### Make

- Pour envoyer à notre webhook : Le module HTTP « Make a request » : « Authentication type » à No authentication, la méthode POST, X-Webhook-Secret dans « Headers », et le corps en application/x-www-form-urlencoded, chaque champ pris dans le panneau du module précédent (essai réel sur l’offre gratuite, le 2026-12-16 ; le JSON se règle au même endroit). Une valeur à tirer d’un texte se calcule dans son champ par une formule.
- Le délai : Un scénario planifié lit l’outil à intervalle, toutes les 15 minutes au mieux en offre gratuite, et chaque lecture coûte un crédit, même à vide : toutes les 15 minutes, environ 2 880 crédits par mois, au-delà des 1 000 du gratuit ; toutes les heures, environ 720. Un déclencheur instantané (par webhook, comme celui de Calendly) part tout de suite.
- Pour répondre à l’agent IA (servir d’API) : Le module « Custom webhook », protégé par sa clé d’API (l’en-tête x-make-apikey : le mode « En-tête nommé » de notre connecteur), puis les modules de l’outil, puis « Webhook response » (« Status », « Body » en JSON, l’en-tête Content-Type à application/json). Make attend 40 secondes, notre connecteur 8 par défaut : le chemin jusqu’à la réponse reste court.
- Vérifié le 2026-12-04, le 2026-12-16 : https://apps.make.com/http, https://make.com/en/help/general/pricing-parameters, https://academy-content.make.com/courses/make-basics-modules/05-scheduling-your-scenario/, https://apps.make.com/gateway, https://help.make.com/webhooks.

#### n8n

- Pour envoyer à notre webhook : Le nœud « HTTP Request », avec « Send Headers » et « Send Body » en JSON, sur toutes les offres, auto-hébergé compris.
- Le délai : Selon le déclencheur de l’outil.
- Pour répondre à l’agent IA (servir d’API) : Le nœud « Webhook », « Authentication » en « Header Auth » (le nom et la valeur de l’en-tête : le mode « En-tête nommé » de notre connecteur) et « Respond » sur « Using 'Respond to Webhook' node », puis les nœuds de l’outil, puis « Respond to Webhook ».
- Vérifié le 2026-12-04 : https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.httprequest/, https://n8n.io/pricing/, https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook, https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.respondtowebhook, https://docs.n8n.io/integrations/builtin/credentials/webhook.

#### Zapier

- Pour envoyer à notre webhook : « Webhooks by Zapier » (POST, « Payload Type » en JSON, « Headers ») : offres Professional, Team et Enterprise, pas Free.
- Le délai : Un déclencheur qui interroge l’outil passe toutes les 15 minutes en Free, toutes les 2 minutes en Professional ; un déclencheur instantané part tout de suite.
- Vérifié le 2026-12-04 : https://help.zapier.com/hc/en-us/articles/8496326446989-Send-webhooks-in-Zaps, https://help.zapier.com/hc/en-us/articles/8496244568589-How-Zap-triggers-work.

#### Power Automate

- Pour envoyer à notre webhook : L’action HTTP, Premium : une licence Microsoft 365 seule ne la couvre pas, il faut Power Automate Premium.
- Le délai : Le connecteur Google Agenda interroge au plus toutes les 90 secondes.
- Vérifié le 2026-12-04 : https://learn.microsoft.com/en-us/power-automate/assign-user-license-service-principal-flow.
