<!-- GÉNÉRÉ depuis src/csm/ par scripts/csm/consigne.ts (dépôt messagingme-mba) : ne pas modifier à la main. -->

### Les formulaires

#### Typeform : en direct

- Comment il prévient : De lui-même, vers une adresse en https : dans le typeform, « Connecter », onglet « Webhooks », « Ajouter un webhook », l’adresse, « Enregistrer le webhook », puis activer sa bascule (il naît désactivé) ; « Envoyer une requête de test » l’essaie. Offre Basic au moins selon ses tarifs ; l’offre Free n’est pas vérifiée, et plafonne de toute façon à 10 réponses par mois.
- Le secret d’en-tête : Non : aucun en-tête à soi (« Typeform-Signature » n’existe qu’avec son propre secret). En direct, sans secret ; avec le secret, une passerelle.
- Le numéro de portable : La question « Phone Number », qui peut être « Required », avec un indicatif par défaut ; sa forme dans l’appel n’est pas vérifiée : à lire sur la réponse d’essai.
- Les réponses : Une liste « answers », chaque réponse rattachée à sa question par « field.id » ou « field.ref » (le libellé n’est que dans « definition.fields ») : le mapping vise une position de la liste, à relire si le formulaire change.
- Par une passerelle : Make (« Watch Responses (Instant) »), n8n (« Typeform Trigger »), Zapier (« New Entry »).
- Ce qui surprend :
  - Livré « au moins une fois » : une même réponse peut arriver deux fois.
  - Le déclencheur des réponses partielles envoie plusieurs appels par personne : garder la réponse complète.
  - Un 404 ou une rafale d’échecs désactive le webhook : il se réactive dans « Connecter ».
- Vérifié le 2026-12-04 : https://help.typeform.com/hc/fr/articles/360029573471, https://www.typeform.com/developers/webhooks/example-payload/, https://help.typeform.com/hc/en-us/articles/12978390412692, https://www.typeform.com/pricing/.

#### Tally : en direct

- Comment il prévient : De lui-même, gratuitement sur toutes les offres : le formulaire publié, onglet « Integrations », « Connect » à côté de Webhooks, puis « Endpoint URL ». Le corps est du JSON avec les réponses.
- Le secret d’en-tête : Oui : « Add HTTP headers » y pose X-Webhook-Secret.
- Le numéro de portable : Le bloc « Phone Number », à cocher « Required » ; il arrive avec son indicatif (+33…).
- Les réponses : Une liste « fields », chaque réponse avec son libellé (« label ») et sa valeur.
- Par une passerelle : Aucune n’est nécessaire.
- Ce qui surprend :
  - Une question à choix (budget, délai) envoie l’identifiant de l’option, pas son texte (il est dans « options » du même champ) : la condition d’un scénario vise cet identifiant.
  - Tally attend une réponse en 10 secondes, et réessaie à 5 min, 30 min, 1 h, 6 h puis un jour.
- Vérifié le 2026-12-04 : https://tally.so/help/webhooks, https://tally.so/help/phone-number.

#### Google Forms : par une passerelle

- Comment il prévient : Pas de lui-même : aucun webhook dans le formulaire, et ses notifications d’API n’ont pas les réponses. Deux voies : une passerelle, ou un court script Apps Script (déclencheur « Form submit », puis un appel en JSON avec l’en-tête) que vous écrivez et que la personne colle dans l’éditeur de script du formulaire.
- Le secret d’en-tête : Par la passerelle, ou dans le script (ses « headers »).
- Le numéro de portable : Pas de question « téléphone » : une « Réponse courte » avec validation, qui arrive telle que tapée.
- Les réponses : Selon la passerelle ; par le script, les réponses rangées par titre de question.
- Par une passerelle : Make (« Watch Responses »), Zapier (« New Form Response »), n8n (aucun nœud Google Forms : « Google Sheets Trigger », « Row added », sur la feuille des réponses).
- Ce qui surprend :
  - Un script tourne sous le compte de son auteur, et ses échecs se signalent par un e-mail récapitulatif.
- Vérifié le 2026-12-04 : https://developers.google.com/workspace/forms/api/guides/push-notifications, https://developers.google.com/apps-script/guides/triggers/events, https://developers.google.com/apps-script/reference/url-fetch/url-fetch-app, https://support.google.com/docs/answer/3378864?hl=fr.

#### Jotform : par une passerelle

- Comment il prévient : Il prévient une adresse (« Settings », « Integrations », « Webhooks »), mais en multipart, les réponses dans un champ « rawRequest » : notre webhook ne lit pas ce corps. Par une passerelle.
- Le secret d’en-tête : Par la passerelle.
- Le numéro de portable : L’élément « Phone », à cocher « Required », avec un champ d’indicatif à côté ; sa forme dans l’appel n’est pas vérifiée.
- Les réponses : Par la passerelle, à relire sur la réponse d’essai.
- Par une passerelle : Make (« Watch for Submissions »), n8n (« Jotform Trigger »), Zapier (« New Submission »).
- Ce qui surprend :
  - Un formulaire chiffré envoie des réponses chiffrées.
- Vérifié le 2026-12-04 : https://www.jotform.com/help/245-how-to-setup-a-webhook-with-jotform/, https://www.jotform.com/answers/38854511, https://www.jotform.com/help/how-to-add-and-set-up-the-phone-element-on-your-form/.

#### Contact Form 7 (WordPress) : en direct

- Comment il prévient : Pas de lui-même ; l’extension gratuite « CF7 to Webhook » (tierce, plus de 30 000 installations) ajoute un onglet « Webhook » à l’éditeur du formulaire, qui envoie un POST en JSON.
- Le secret d’en-tête : Oui, avec l’extension : son « Custom Header » pose X-Webhook-Secret.
- Le numéro de portable : La balise « tel » (« tel* » pour la rendre obligatoire), telle que tapée, sans indicatif imposé.
- Les réponses : Un objet plat, aux noms des champs du formulaire (renommables dans l’extension) : à relire sur la réponse d’essai.
- Par une passerelle : L’extension suffit ; sinon Make (« Watch New Form Submission »).
- Ce qui surprend :
  - L’extension est tierce : ses réessais ne sont pas documentés.
  - L’aide de Make décrit un réglage « Integrations » de Contact Form 7 que sa documentation n’a pas : passer par l’extension.
- Vérifié le 2026-12-04 : https://contactform7.com/integration-with-external-apis/, https://wordpress.org/plugins/cf7-to-zapier/, https://contactform7.com/text-fields/.

#### WPForms (WordPress) : en direct

- Comment il prévient : Avec l’addon Webhooks, licence Elite : dans le formulaire, « Settings », « Webhooks », « Enable Webhooks », « Add New Webhook », « Request URL », et « Request Format » sur « JSON » (pas « FORM »).
- Le secret d’en-tête : Oui : « Request Headers » pose X-Webhook-Secret.
- Le numéro de portable : Le champ téléphone (« Smart Phone », avec détection du pays, en licence Pro) ; sa forme dans l’appel n’est pas vérifiée.
- Les réponses : Les clés que vous définissez dans « Request Body », chacune reliée à un champ : rien ne part sans y être mis ; des valeurs multiples arrivent séparées par « || ».
- Par une passerelle : Sans la licence Elite : Make (« Watch New Form Entries », avec un compte WPForms payant), Zapier (« New Form Entry », licence Pro au moins).
- Vérifié le 2026-12-04 : https://wpforms.com/docs/how-to-install-and-use-the-webhooks-addon-with-wpforms/, https://wpforms.com/wpforms-lite-vs-pro/, https://apps.make.com/wpforms.

#### Gravity Forms (WordPress) : en direct

- Comment il prévient : Avec la « Webhooks Add-On », licence Elite ou Nonprofit : « Form Settings », « Webhooks », « Add New », « Request URL », « Request Format » sur « JSON », et « Request Body » sur « Select Fields ».
- Le secret d’en-tête : Oui : « Request Headers » pose X-Webhook-Secret.
- Le numéro de portable : Le champ « Phone » au format « International » ; la balise « :e164 » le donne avec son indicatif (+33…), mais sa combinaison avec « Field Values » n’est pas vérifiée : à lire sur la réponse d’essai.
- Les réponses : « Select Fields » envoie vos propres clés ; « All Fields » envoie les identifiants de champ (« 1 », « 2.3 »), sans libellés.
- Par une passerelle : Sans la licence : Make (« Watch Entries »), Zapier (« Form Submission »).
- Vérifié le 2026-12-04 : https://www.gravityforms.com/add-ons/webhooks/, https://docs.gravityforms.com/triggering-webhooks-form-submissions/, https://docs.gravityforms.com/phone/.

#### Elementor (WordPress) : en direct

- Comment il prévient : De lui-même, par son action « Webhook » (« Actions After Submit » du widget Form, offre Advanced Solo au moins, pas Essential) : un corps qu’aucune page officielle ne décrit, observé en formulaire, que notre webhook lit depuis le 2026-12-04. À constater sur la réponse d’essai.
- Le secret d’en-tête : Non : aucun en-tête à soi. En direct, sans secret ; avec le secret, une passerelle.
- Le numéro de portable : Le champ « Tel », à cocher « Required », tel que tapé.
- Les réponses : Observées rangées par libellé de champ, avec « form_id » et « form_name » : à relire sur la réponse d’essai.
- Par une passerelle : Make (« Watch Forms »), Zapier (« Webhooks by Zapier », « Catch Hook »), n8n (nœud « Webhook » ; sa lecture d’un corps en formulaire n’est pas vérifiée).
- Vérifié le 2026-12-04 : https://elementor.com/help/actions-after-submit/, https://elementor.com/help/zapier-elementor-integration/, https://apps.make.com/elementor.

#### Webflow : en direct

- Comment il prévient : De lui-même, en JSON : le formulaire sélectionné, « Settings », « Send to », « Webhook », l’adresse, « Save » ; ou « Site settings », « Apps & integrations », « Webhooks », type « Form submission ». L’offre gratuite Starter plafonne à 50 réponses en tout.
- Le secret d’en-tête : Non : aucun en-tête à soi (il signe par « x-webflow-signature »). En direct, sans secret ; avec le secret, une passerelle.
- Le numéro de portable : Le champ de type « Phone », tel que tapé (l’exemple de Webflow, 15550000000, n’a pas de +).
- Les réponses : « payload.data », les réponses rangées par nom de champ.
- Par une passerelle : n8n (« Webflow Trigger », « Form Submission »), Zapier (« New Form Submission »), Make (« Watch Events », l’événement formulaire n’y est pas vérifié).
- Ce qui surprend :
  - Trois essais espacés de 10 minutes, puis le webhook est désactivé : il se réactive par le support de Webflow.
- Vérifié le 2026-12-04 : https://help.webflow.com/hc/en-us/articles/33961347548563, https://developers.webflow.com/data/reference/webhooks/events/form-submission, https://developers.webflow.com/data/docs/working-with-webhooks.

#### Wix Forms : par une passerelle

- Comment il prévient : Par une automation Wix, pas par le formulaire : « Automations », « + Créer une automation », le formulaire en déclencheur, « Action », « Envoyer une requête HTTP », avec « URL du webhook » et « Corps de la requête » (« Choisir les champs »). Le type du corps n’est pas documenté : à essayer en direct, sinon une passerelle.
- Le secret d’en-tête : Aucun en-tête décrit : sans secret, ou par une passerelle.
- Le numéro de portable : Le champ « Phone », locaux et internationaux acceptés ; sa forme dans l’appel n’est pas vérifiée.
- Les réponses : Avec « Choisir les champs », un objet plat à vos clés, sous « data » selon la bascule « Ignorer le corps de la requête sous Données ».
- Par une passerelle : Make (« Watch Form Submissions »), Zapier (« Forms »).
- Ce qui surprend :
  - Les webhooks d’application de Wix arrivent signés en JWT : ce n’est pas cette voie.
- Vérifié le 2026-12-04 : https://support.wix.com/fr/article/wix-automations-envoyer-une-requete-http, https://support.wix.com/en/article/wix-forms-managing-your-form-fields.

#### Formulaires de publicité de Meta (Facebook et Instagram) : par une passerelle

- Comment il prévient : Pas en direct : le webhook de Meta demande une validation (« hub.challenge ») et n’envoie qu’un identifiant de prospect, à relire par l’API de Meta. Par une passerelle seulement.
- Le secret d’en-tête : Par la passerelle.
- Le numéro de portable : La question téléphone du formulaire instantané, préremplie depuis le profil ; sa forme dans l’appel n’est pas vérifiée.
- Les réponses : Par la passerelle, à relire sur le prospect d’essai.
- Par une passerelle : Make (« New Lead », « Watch Leads »), Zapier (« New Lead », offre Professional au moins, accès administrateur de la Page), n8n (« Facebook Lead Ads Trigger », « New lead »).
- Ce qui surprend :
  - Sans l’accès aux prospects donné à la passerelle dans le Business Manager (« Leads Access »), rien n’arrive.
  - Les prospects arrivent avec jusqu’à quelques minutes de retard.
- Vérifié le 2026-12-04 : https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving/, https://developers.facebook.com/docs/graph-api/webhooks/getting-started, https://apps.make.com/facebook-lead-ads.

#### HubSpot (formulaires) : en direct

- Comment il prévient : Quand l’offre de l’espace inclut notre application HubSpot, sans webhook : un workflow de contacts déclenché par la soumission du formulaire appelle l’action « Lancer un scénario Messaging Me » de notre application HubSpot. Sinon, l’action « Envoyer un webhook » (« Opérations de données ») du workflow, seulement avec Data Hub Pro ou Enterprise ; le corps : les propriétés de la fiche contact, ou « Personnaliser le corps de la demande ».
- Le secret d’en-tête : Par l’action « Envoyer un webhook » : type d’authentification « clé d’API », placée en « En-tête de demande » ; que le nom X-Webhook-Secret y soit libre n’est pas vérifié, à constater au premier essai.
- Le numéro de portable : Le champ « Phone number » prend l’indicatif du pays du visiteur ; la validation du format international (+33…) se règle sur la propriété.
- Les réponses : Un objet plat, aux propriétés du contact choisies.
- Par une passerelle : Sans Data Hub Pro ni notre application HubSpot : Make (« Watch Submissions for a Form »), Zapier (« New Form Submission ») ; n8n n’a pas d’événement de formulaire HubSpot.
- Ce qui surprend :
  - HubSpot réessaie pendant trois jours, jamais sur une erreur 4XX sauf 429.
- Vérifié le 2026-12-04 : https://knowledge.hubspot.com/fr/workflows/how-do-i-use-webhooks-with-hubspot-workflows, https://knowledge.hubspot.com/forms/edit-form-fields, https://knowledge.hubspot.com/properties/phone-number-property-validation.
