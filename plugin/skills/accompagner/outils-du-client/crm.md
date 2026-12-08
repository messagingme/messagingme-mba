<!-- GÉNÉRÉ depuis src/csm/ par scripts/csm/consigne.ts (dépôt messagingme-mba) : ne pas modifier à la main. -->

### Les CRM

#### HubSpot : en direct

- Comment il prévient : Par un workflow, action « Send a webhook », sur les offres Data Hub Professional ou Enterprise : un POST au corps JSON, toutes les propriétés de la fiche ou un corps personnalisé ; relances pendant 3 jours, aucune sur un 4XX sauf 429. Notre intégration native existe aussi (Paramètres > Intégrations, volet HubSpot) : son volet dit l’offre qui l’inclut.
- Le secret d’en-tête : Oui : l’authentification « API key » de l’action se place en « Request header », sous le nom choisi, donc X-Webhook-Secret.
- Le numéro de portable : Dans « phone » ou « mobilephone », tel que saisi.
- Ce que son webhook envoie : La fiche en JSON, toutes ses propriétés, ou le corps personnalisé du workflow.
- Par une passerelle : Inutile pour l’API ; pour prévenir sans Data Hub Professional, une passerelle (ses déclencheurs HubSpot : non vérifié).
- Par notre connecteur d’API, le mode « Jeton (Bearer) » : Une clé de service : « Development > Keys > Service keys », « Create service key », puis « Add new scope » (crm.objects.contacts.read, et l’écriture seulement si l’agent écrit) et « Create » ; réservé aux super admins et à qui a « Developer tools access ». Sur l’offre gratuite : non vérifié. 100 appels par 10 secondes en Free et Starter, 190 au-delà.
- Le retrouver par son numéro : POST /crm/objects/2026-09/contacts/search (l’ancien /crm/v3/objects/contacts/search reste servi), sur « phone » ou « mobilephone » ; 5 requêtes par seconde.
- Ce que l’agent peut y lire : La fiche et ses affaires (GET /crm/v3/objects/contacts/{id}?associations=deals), ses objets liés (GET /crm/objects/2026-09/contacts/{id}/associations/{type}), une note (GET /crm/v3/objects/notes/{id}) ; commandes et factures : non vérifié.
- Ce qu’il peut y écrire : Une note (POST /crm/v3/objects/notes, « hs_timestamp » requis, « hs_note_body », associée au contact par le type 202), le contact (PATCH /crm/v3/objects/contacts/{id}).
- Ce qui surprend :
  - Depuis le 2026-10-26, une app privée ne se crée plus : un nouveau client crée une clé de service, et les apps privées qui existent continuent de marcher.
  - La recherche par téléphone ne garde que l’indicatif régional et le numéro local, sans l’indicatif pays : la forme qui retrouve un mobile français est à constater sur un vrai client.
  - Une clé de service ne sert pas aux webhooks.
- Vérifié le 2026-12-04 : https://developers.hubspot.com/docs/apps/legacy-apps/private-apps/overview, https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/account-service-keys, https://developers.hubspot.com/changelog/service-keys, https://developers.hubspot.com/docs/api-reference/search/guide, https://developers.hubspot.com/docs/api-reference/crm-contacts-v3/guide, https://developers.hubspot.com/docs/api-reference/crm-notes-v3/guide, https://developers.hubspot.com/docs/api-reference/crm-associations-v4/guide, https://knowledge.hubspot.com/workflows/how-do-i-use-webhooks-with-hubspot-workflows.

#### Salesforce : en direct

- Comment il prévient : Par un Flow, action « HTTP Callout », qui appelle une adresse par une Named Credential ; la forme du corps : non vérifié. L’« Outbound Messaging » envoie du SOAP, que notre webhook ne lit pas. Notre intégration native existe aussi (Paramètres > Intégrations, volet Salesforce) : son volet dit l’offre qui l’inclut.
- Le secret d’en-tête : Oui, par la Named Credential (protocole « Custom ») : un en-tête à soi, donc X-Webhook-Secret.
- Le numéro de portable : Dans les champs téléphone du contact ou du prospect (MobilePhone, Phone), tels que saisis.
- Ce que son webhook envoie : Ce que le Flow met dans son appel.
- Par une passerelle : Make, app Salesforce : « Search records (SOQL) », « Search records (SOSL) », « Get a record », « Create a record », « Update a record », « Make an API Call », avec la connexion « Salesforce » ou « Salesforce (client credentials) ».
- Par notre connecteur d’API, le mode « Client et secret (OAuth) » : Une External Client App avec le flux « client credentials » activé et un utilisateur d’intégration (l’app agit en son nom) ; l’adresse du jeton https://<My Domain>.my.salesforce.com/services/oauth2/token (jamais login.salesforce.com) ; aucun scope (Salesforce le refuse : les droits se donnent à l’app). Le jeton ne dit pas sa durée : il se redemande souvent. Ou notre intégration native, sur l’offre qui l’inclut.
- Le retrouver par son numéro : GET /services/data/v68.0/parameterizedSearch/?q=<numéro>&in=PHONE&sobject=Contact&sobject=Lead, ou en SOSL « FIND {…} IN PHONE FIELDS » ; le rapprochement de +33 et de 06 : non vérifié.
- Ce que l’agent peut y lire : Par SOQL (GET /services/data/v68.0/query?q=…), 2 000 lignes par lot ; les requêtes sur Opportunity, Task et Event : non vérifié.
- Ce qu’il peut y écrire : POST /services/data/v68.0/sobjects/<Objet>/, PATCH /services/data/v68.0/sobjects/<Objet>/<id>.
- Ce qui surprend :
  - L’API n’est comprise qu’en Enterprise, Unlimited, Developer et Performance ; en Professional, c’est une option payante (« Web Services API ») ; jamais en Group ni en Essentials. Starter Suite et Pro Suite : non vérifié.
  - Son flux par identifiant et mot de passe exige un client_secret, que ce mode n’envoie pas, et Salesforce le retire le 2027-02-20 : le client et son secret, jamais l’identifiant et le mot de passe.
- Vérifié le 2026-12-04 : https://help.salesforce.com/s/articleView?id=000385436&type=1, https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_username_password_flow.htm&type=5, https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_flows.htm&type=5, https://help.salesforce.com/s/articleView?id=005461287&type=1, https://developer.salesforce.com/docs/platform/api-rest/guide/resources-search-parameterized-get.html, https://developer.salesforce.com/docs/platform/api-rest/guide/resources-query.html, https://developer.salesforce.com/docs/platform/api/guide/sforce-api-om-outboundmessaging-understanding.html, https://help.salesforce.com/s/articleView?id=platform.flow_http_callout_configure.htm&type=5, https://help.salesforce.com/s/articleView?id=xcloud.nc_custom_headers_and_api_keys.htm&type=5, https://apps.make.com/salesforce.

#### Pipedrive : en direct

- Comment il prévient : De lui-même : « Settings > Tools and apps > Webhooks », ou par l’API (POST /v1/webhooks) ; un POST JSON avec « meta », « data » (l’objet après modification) et « previous ». L’offre requise : non vérifié.
- Le secret d’en-tête : Non : seule une authentification HTTP Basic, aucun en-tête à soi. Le webhook reste sans secret, ou passe par une passerelle.
- Le numéro de portable : Dans les téléphones de la personne, tels que saisis.
- Ce que son webhook envoie : L’objet modifié en JSON (« data »), et son état d’avant (« previous »).
- Par une passerelle : Inutile : son API et ses webhooks suffisent.
- Par notre connecteur d’API, le mode « En-tête nommé » : Sur les offres Lite, Growth, Premium et Ultimate (l’offre gratuite : non vérifié) : le jeton personnel, « Paramètres > Préférences personnelles > API », dans l’en-tête x-api-token. Un budget par jour de 30 000 jetons, multiplié selon l’offre (Lite 1, Growth 2, Premium 5, Ultimate 7) et par le nombre de sièges.
- Le retrouver par son numéro : GET /api/v2/persons/search?term=<numéro>&fields=phone&exact_match=true, 20 jetons par recherche, 10 recherches par 2 secondes ; la forme du numéro attendue : non vérifié.
- Ce que l’agent peut y lire : Ses affaires (GET /api/v2/deals?person_id=), ses activités (GET /api/v2/activities?person_id=), ses notes (GET /api/v1/notes?person_id=).
- Ce qu’il peut y écrire : Une note (POST /api/v1/notes, « content » et « person_id »), une affaire (POST /api/v2/deals, « title » et « person_id »), une activité ou un rendez-vous (POST /api/v2/activities), la personne (PATCH /api/v2/persons/{id}).
- Ce qui surprend :
  - Un webhook est supprimé après 3 jours consécutifs sans livraison réussie : un webhook arrêté chez nous le coupe pour de bon.
  - Le jeton n’apparaît pas si l’ensemble d’autorisations de l’utilisateur ne le permet pas.
- Vérifié le 2026-12-04 : https://pipedrive.readme.io/docs/core-api-concepts-authentication, https://support.pipedrive.com/fr/article/how-can-i-find-my-personal-api-key, https://pipedrive.readme.io/docs/core-api-concepts-rate-limiting, https://developers.pipedrive.com/docs/api/v1/Persons, https://developers.pipedrive.com/docs/api/v1/Deals, https://developers.pipedrive.com/docs/api/v1/Notes, https://developers.pipedrive.com/docs/api/v1/Activities, https://pipedrive.readme.io/docs/guide-for-webhooks-v2.

#### Zoho CRM : en direct

- Comment il prévient : Par une règle de workflow, action webhook, absente de l’offre Free : un corps JSON ou en formulaire, avec les champs choisis ; au plus 25 000 appels par jour en Standard, 50 000 en Professional.
- Le secret d’en-tête : Oui : des en-têtes à soi en POST, en valeur fixe, donc X-Webhook-Secret.
- Le numéro de portable : Dans les champs téléphone de la fiche (Phone, Mobile), tels que saisis, à placer dans le corps du webhook.
- Ce que son webhook envoie : Les champs de la fiche choisis dans le webhook.
- Par une passerelle : Make, app Zoho CRM : « Search Objects », « Get an Object », « Create an Object », « Update an Object », « List Related Record », « Make an API Call » (aucun module de note).
- Par notre connecteur d’API, le mode « Client et secret (OAuth) » : Sur toutes les éditions, Free comprise : un « Self Client » de la console des développeurs de Zoho ; l’adresse du jeton du centre de données du compte, son soid dedans (https://accounts.zoho.eu/oauth/v2/token?soid=ZohoCRM.<identifiant de l’organisation>), un scope exigé (ZohoCRM.modules.contacts.READ), et « Zoho-oauthtoken » comme mot devant le jeton. Notre connecteur envoie le secret en en-tête Basic, que Zoho accepte (il ne le lit pas dans le corps : mesuré le 2026-12-04). Jeton d’une heure.
- Le retrouver par son numéro : GET /crm/v8/Contacts/search?phone=<numéro>, sur tous les champs téléphone, ou criteria=(Mobile:equals:…) ; la forme exacte : non vérifié.
- Ce que l’agent peut y lire : Les listes liées d’une fiche : GET /crm/v8/Contacts/{id}/{liste liée}?fields=… ; leurs noms (affaires, factures) : non vérifié.
- Ce qu’il peut y écrire : Une note : POST /crm/v8/Contacts/{id}/Notes (« Note_Title », « Note_Content ») ; le reste : non vérifié.
- Ce qui surprend :
  - Son jeton vaut une heure, et l’en-tête qui le porte est « Zoho-oauthtoken », pas « Bearer » : le mot devant le jeton se règle sur le système.
  - L’offre Free n’a que 5 000 crédits d’API par 24 heures.
- Vérifié le 2026-12-04 : https://www.zoho.com/crm/developer/docs/api/v8/search-records.html, https://www.zoho.com/crm/developer/docs/api/v8/api-limits.html, https://www.zoho.com/crm/developer/docs/api/v8/client-credentials.html, https://www.zoho.com/crm/developer/docs/api/v8/get-related-records.html, https://www.zoho.com/crm/developer/docs/api/v8/create-notes.html, https://www.zoho.com/crm/developer/docs/api/v8/create-webhook.html, https://www.zoho.com/crm/comparison.html, https://apps.make.com/zohocrm.

#### Microsoft Dynamics 365 : en direct

- Comment il prévient : Ses webhooks s’enregistrent avec l’outil Plugin Registration, un geste de développeur : un POST JSON, 60 secondes de délai, une seule nouvelle tentative (sur 502, 503 ou 504). Notre intégration native existe aussi (Paramètres > Intégrations, volet Dynamics 365) : son volet dit l’offre qui l’inclut.
- Le secret d’en-tête : Oui : l’authentification « HttpHeader » pose des paires clé et valeur à soi, donc X-Webhook-Secret.
- Le numéro de portable : Dans mobilephone, telephone1 ou telephone2, du texte libre sans normalisation ; dans le webhook, seulement s’il a changé ou si une image de l’entité le déclare.
- Ce que son webhook envoie : Les attributs en liste de paires clé et valeur : que notre webhook sache les ranger reste à essayer.
- Par une passerelle : Make, app Microsoft Dynamics 365 CRM : « Search Records », « Get a Record », « Create a Record », « Update a Record », « Watch Records », « Make an API Call ».
- Par notre connecteur d’API, le mode « Identifiant et mot de passe (OAuth) » : Avec les licences Sales Professional, Enterprise ou Premium : une application enregistrée dans Entra ID, client public, permission déléguée « Access Dynamics 365 as organization users » ; l’adresse du jeton https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token, le scope <adresse de l’environnement>/user_impersonation, un compte sans MFA. L’adresse de base : <adresse de l’environnement>/api/data/v9.2/.
- Le retrouver par son numéro : GET …/contacts?$select=fullname,mobilephone&$filter=mobilephone eq '%2B33612345678', le « + » encodé en %2B ; contains, startswith et endswith existent.
- Ce que l’agent peut y lire : Une table liée, filtrée par sa colonne de recherche (_<colonne>_value eq <id>) ; les colonnes des opportunités, activités et factures : non vérifié.
- Ce qu’il peut y écrire : Une note (POST …/annotations, « subject », « notetext », « objectid_contact@odata.bind » vers /contacts(<id>)), le contact (PATCH …/contacts(<id>)).
- Ce qui surprend :
  - L’accès par mot de passe échoue sur un compte soumis à la MFA, un compte personnel ou une fédération AD FS, et Microsoft le déconseille : alors une passerelle.
  - Le compte qui sert à l’agent consomme une licence payante.
- Vérifié le 2026-12-04 : https://learn.microsoft.com/en-us/power-platform/admin/api-request-limits-allocations, https://learn.microsoft.com/en-us/power-apps/developer/data-platform/authenticate-oauth, https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth-ropc, https://learn.microsoft.com/en-us/power-apps/developer/data-platform/webapi/query/filter-rows, https://learn.microsoft.com/en-us/power-apps/developer/data-platform/reference/entities/contact, https://learn.microsoft.com/en-us/power-apps/developer/data-platform/reference/entities/annotation, https://learn.microsoft.com/en-us/power-apps/developer/data-platform/use-webhooks, https://apps.make.com/microsoft-dynamics-365-crm.

#### Odoo : en direct

- Comment il prévient : Par Studio, « Automations », action « Send Webhook Notification » : un POST des champs choisis ; ni le format ni une authentification ne sont décrits. Installer Studio fait passer l’abonnement en offre Custom.
- Le secret d’en-tête : Non décrit : le webhook reste sans secret.
- Le numéro de portable : Dans « phone » du contact (res.partner), tel que saisi ; sa recherche, elle, le normalise.
- Ce que son webhook envoie : Les champs choisis dans l’action.
- Par une passerelle : Make ou n8n passent par la même API, donc la même offre : non vérifié passerelle par passerelle.
- Par notre connecteur d’API, le mode « Jeton (Bearer) » : En offre Custom, Odoo 19 : « Preferences > Account Security > New API Key » (une description et une durée, 3 mois au plus) ; l’en-tête Authorization: bearer <clé>, et X-Odoo-Database en en-tête de l’appel si le serveur héberge plusieurs bases.
- Le retrouver par son numéro : POST /json/2/res.partner/search_read, domaine [["phone_mobile_search","=","+33612345678"]] : Odoo retire espaces, points, tirets et parenthèses, et tient +33 et 0033 pour équivalents ; l’opérateur exact accepté : non vérifié.
- Ce que l’agent peut y lire : Ses pistes et opportunités : POST /json/2/crm.lead/search_read, domaine [["partner_id","=",<id>]] ; commandes, factures et activités : non vérifié.
- Ce qu’il peut y écrire : Le contact (POST /json/2/res.partner/write), une piste ou une opportunité (POST /json/2/crm.lead/create, « type » lead ou opportunity) ; une note : non vérifié.
- Ce qui surprend :
  - L’API externe n’existe que sur l’offre Custom, ni One App Free ni Standard.
  - Une clé d’API vit 3 mois au plus, et ne s’affiche qu’une fois : à renouveler avant, sinon l’agent ne lit plus rien.
  - XML-RPC et JSON-RPC sont retirés en Odoo Online 21.1 (hiver 2027) : seule l’API JSON-2 d’Odoo 19 compte.
- Vérifié le 2026-12-04 : https://www.odoo.com/documentation/19.0/developer/reference/external_api.html, https://www.odoo.com/pricing-plan, https://raw.githubusercontent.com/odoo/odoo/19.0/addons/phone_validation/models/mail_thread_phone.py, https://raw.githubusercontent.com/odoo/odoo/19.0/addons/crm/models/crm_lead.py, https://raw.githubusercontent.com/odoo/odoo/19.0/odoo/addons/base/models/ir_http.py, https://www.odoo.com/documentation/19.0/applications/studio/automated_actions.html.

#### Brevo : en direct

- Comment il prévient : Par l’API (POST /v3/webhooks), sur des événements marketing (contactUpdated, contactDeleted, listAddition, unsubscribed…), aucun du CRM (une affaire) ; la forme du corps : non vérifié.
- Le secret d’en-tête : Oui : des en-têtes à soi (« headers »), donc X-Webhook-Secret.
- Le numéro de portable : L’attribut SMS du contact, avec l’indicatif.
- Ce que son webhook envoie : Le contact et son événement ; la forme : non vérifié.
- Par une passerelle : Inutile : son API et ses webhooks suffisent.
- Par notre connecteur d’API, le mode « En-tête nommé » : Sur tous les comptes, Free compris : « SMTP & API », onglet « API keys », « Generate a new API key » ; l’en-tête api-key, l’adresse https://api.brevo.com.
- Le retrouver par son numéro : GET /v3/contacts/<numéro>?identifierType=phone_id, avec l’indicatif (33612345678, +33612345678 ou 0033612345678).
- Ce que l’agent peut y lire : Ses affaires : GET /v3/crm/deals?filters[linkedContactsIds]=<id> ; notes, tâches, commandes : non vérifié.
- Ce qu’il peut y écrire : Une note (POST /v3/crm/notes, « text » et « contactIds »), une affaire (POST /v3/crm/deals, « name » et « linkedContactsIds »), le contact (POST /v3/contacts avec updateEnabled).
- Ce qui surprend :
  - Brevo autorise d’abord les adresses IP qui l’appellent, puis, après 30 jours sans IP nouvelle, bloque toute IP inconnue (« Settings > Security > Authorized IPs ») : un appel refusé du jour au lendemain se règle là.
  - Hors contacts, 100 appels par heure sur l’offre de base ; les appels du CRM n’y sont pas listés : non vérifié.
- Vérifié le 2026-12-04 : https://developers.brevo.com/docs/api-key-authentication, https://help.brevo.com/hc/en-us/articles/5740111683858, https://developers.brevo.com/reference/getcontactinfo-1, https://developers.brevo.com/reference/createcontact, https://developers.brevo.com/reference/get_crm-deals, https://developers.brevo.com/reference/post_crm-notes, https://developers.brevo.com/reference/createwebhook, https://developers.brevo.com/docs/api-limits.

#### noCRM.io : en direct

- Comment il prévient : De lui-même, sur Expert et Dream : « Admin Panel > Webhooks », ou POST /api/v2/webhooks ; des événements comme lead.creation et lead.status.changed, avec « id », « event », « data » et une signature dans le corps.
- Le secret d’en-tête : Non : aucun en-tête à soi (la signature est dans le corps).
- Le numéro de portable : Sur le lead, tel que saisi ; aucune recherche par téléphone ne le retrouve.
- Ce que son webhook envoie : Le lead en JSON (« data »).
- Par une passerelle : Inutile pour l’accès.
- Par notre connecteur d’API, le mode « En-tête nommé » : Sur Expert (2 000 requêtes par jour) et Dream : « Admin Panel > API Keys », « Create an API Key » ; l’en-tête X-API-KEY, l’adresse https://<sous-domaine>.nocrm.io/api/v2.
- Le retrouver par son numéro : Aucune par téléphone : GET /api/v2/leads filtre l’e-mail, le statut, les étiquettes.
- Ce que l’agent peut y lire : Un lead : GET /api/v2/leads/{id}.
- Ce qu’il peut y écrire : Un lead (POST /api/v2/leads, « title » et « description »), sa mise à jour (PUT /api/v2/leads/{id}), un commentaire (POST /api/v2/leads/{id}/comments).
- Ce qui surprend :
  - Aucune recherche de lead par téléphone : l’agent ne le retrouve que par l’identifiant du lead rangé sur la fiche (son webhook l’apporte).
  - L’offre Starter n’a pas d’API.
- Vérifié le 2026-12-04 : https://www.nocrm.io/api, https://help.nocrm.io/en/articles/40-direct-integrations-with-api, https://www.nocrm.io/en/pricing.

#### monday sales CRM : par une passerelle

- Comment il prévient : Ses webhooks exigent qu’on renvoie un « challenge » à leur création, ce que notre webhook ne fait pas : par une passerelle.
- Le secret d’en-tête : Par la passerelle.
- Le numéro de portable : Dans la colonne téléphone, avec l’indicatif (+12025550169) et un code pays.
- Ce que son webhook envoie : Ce que la passerelle lit de l’élément.
- Par une passerelle : Make, app monday.com : « Watch Board’s Items » (instantané) ou « Watch Board’s Column Values », puis un module HTTP vers notre webhook.
- Par notre connecteur d’API, le mode « En-tête nommé » : Sur toutes les offres : le jeton personnel (photo de profil > « Developers » > « API token » > « Show ») ; l’en-tête Authorization, sans « Bearer » : le mode « En-tête nommé », au nom Authorization.
- Le retrouver par son numéro : Une requête items_page, « query_params » avec l’opérateur contains_text sur la colonne téléphone.
- Ce que l’agent peut y lire : Les notes d’un élément (updates), son activité (timeline_item) ; les affaires liées au contact : non vérifié.
- Ce qu’il peut y écrire : create_item, change_multiple_column_values, une note (create_update), une activité (create_timeline_item).
- Ce qui surprend :
  - Son API est en GraphQL : une seule adresse (POST https://api.monday.com/v2), la requête dans le corps.
  - Un plafond d’appels par jour selon l’offre : 200 en Free, 1 000 en Standard, 10 000 en Pro, 25 000 en Enterprise.
- Vérifié le 2026-12-04 : https://developer.monday.com/api-reference/docs/authentication, https://developer.monday.com/api-reference/docs/rate-limits, https://developer.monday.com/api-reference/reference/phone, https://developer.monday.com/api-reference/reference/items, https://developer.monday.com/api-reference/reference/updates, https://developer.monday.com/api-reference/reference/webhooks, https://apps.make.com/monday.
