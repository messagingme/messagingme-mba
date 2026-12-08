<!-- GÉNÉRÉ depuis src/csm/ par scripts/csm/consigne.ts (dépôt messagingme-mba) : ne pas modifier à la main. -->

### Les logiciels de devis

#### Axonaut : par une passerelle

- Comment il prévient : Il prévient une adresse (« Settings », « API », « Webhooks », « Add an app », « Callback URL », « Subscribed topics »), à la création d’un devis et à la réponse du client ; l’API est comprise dans les formules TPE et PME. Mais le devis ne porte pas le portable du client : une passerelle relit sa fiche, puis appelle notre webhook.
- Le secret d’en-tête : Non documenté : par la passerelle.
- Le numéro de portable : Sur la fiche de l’employé du client (« cellphone_number »), tel que saisi (0605040302), pas sur le devis.
- Le devis : Son statut (« accepted », « refused », « pending »), sa date d’envoi, ses montants et le lien de son portail client (« customer_portal_url ») se relisent par l’API ; ce que porte l’appel du webhook n’est pas vérifié.
- Par une passerelle : Make (« Watch Created Quotations », instantané, puis la lecture de l’employé), Zapier (« New Quotation »).
- Par notre connecteur d’API, le mode « En-tête nommé » : Compris dans toutes les formules : « la clé à molette en haut à droite », puis « API » ; l’en-tête userApiKey.
- Le retrouver par son numéro : GET /api/v2/employees?phone=<texte>, une recherche par morceau du texte saisi : un numéro noté « 06 12 34 56 78 » ne contient ni 0612345678 ni 33612345678 ; à constater sur un vrai client.
- Ce que l’agent peut y lire : Par société : ses factures, opportunités, événements et devis (GET /api/v2/companies/{companyId}/invoices, /opportunities, /events, /quotations).
- Ce qu’il peut y écrire : Un événement (POST /api/v2/events, nature 1 réunion, 3 appel, 5 SMS, 6 note), une opportunité, une tâche, l’employé (PATCH /api/v2/employees/{employeeId}).
- Ce qui surprend :
  - Modifier un devis remet à zéro son envoi et sa signature : un même devis peut repartir.
  - Accepter un devis crée une commande.
- Vérifié le 2026-12-04 : https://axonaut.com/api/v2/doc.json, https://doc.ibexa.co/projects/connect/en/latest/apps/axonaut/, https://axonaut.com/content/prix, https://support.axonaut.com/connectez-axonaut/axonaut-zapier-connectez-vos-meilleurs-logiciels/.

#### Sellsy : par une passerelle

- Comment il prévient : Il prévient une adresse (« Menu », « Réglages », « Portail développeurs », « Webhooks », administrateurs seulement), sur des événements dont ceux des devis, en formulaire par défaut, que notre webhook lit depuis le 2026-12-04 ; mais le portable du contact n’y est pas vérifié. Par une passerelle, qui relit le contact, tant que l’appel d’essai ne montre pas le portable.
- Le secret d’en-tête : Non : aucun en-tête à soi (il signe par « X-Webhook-Signature »).
- Le numéro de portable : Non vérifié : la passerelle le relit sur la fiche du contact.
- Le devis : Non vérifié, lien public du devis compris : à lire sur l’appel d’essai.
- Par une passerelle : Ni Make ni Zapier n’ont de déclencheur de devis Sellsy : son webhook vers Make (« Custom webhook »), Zapier (« Catch Hook ») ou n8n (« Webhook »), qui relit le contact.
- Par notre connecteur d’API, le mode « Client et secret (OAuth) » : Un client « Personal », créé depuis https://www.sellsy.fr/developer/api-v2 (les clients « Private » et « Public » exigent une redirection, que notre connecteur ne fait pas) ; l’adresse du jeton https://login.sellsy.com/oauth2/access-tokens. Sa doc envoie le secret dans un corps JSON, notre connecteur en en-tête Basic, la norme : à constater sur l’épreuve, sinon une passerelle qui répond.
- Le retrouver par son numéro : POST /v2/contacts/search, filtres « mobile_number » ou « phone_number » (+33…) ; les particuliers, POST /v2/individuals/search : filtres non vérifiés.
- Ce que l’agent peut y lire : Opportunités, factures, commentaires (POST /v2/opportunities/search, POST /v2/invoices/search, GET /v2/comments) ; le filtre par contact : non vérifié.
- Ce qu’il peut y écrire : Un commentaire (POST /v2/comments, « description » et « related »), une opportunité, une tâche, un rendez-vous (POST /v2/calendar-events).
- Ce qui surprend :
  - Sellsy n’attend pas de réponse et ne rejoue pas un appel perdu.
- Vérifié le 2026-12-04 : https://help.sellsy.com/fr/articles/5876622-webhooks, https://docs.sellsy.com/api/v2/changelog.html, https://apps.make.com/sellsy, https://docs.sellsy.com/api/v2/.

#### Pennylane : par une passerelle

- Comment il prévient : Pas pour un devis : ses webhooks (en bêta, par l’API seulement, abonnement Essentiel ou plus) n’ont aucun événement de devis. Par une passerelle, à la création du devis ; son acceptation ne se lit qu’en le relisant.
- Le secret d’en-tête : Par la passerelle.
- Le numéro de portable : Non : le devis ne porte que l’identifiant du client, et la passerelle relit sa fiche.
- Le devis : Son statut (« pending », « accepted », « denied », « invoiced », « expired ») se relit par l’API ; le lien de son fichier expire en 30 minutes : il ne part pas dans un message.
- Par une passerelle : Zapier (« New Quote V2 »), n8n (« Schedule Trigger » et « HTTP Request » sur le journal des devis), Make (aucun déclencheur : « List all Quotes », planifié).
- Vérifié le 2026-12-04 : https://pennylane.readme.io/docs/webhooks, https://pennylane.readme.io/reference/getquote, https://zapier.com/apps/pennylane/integrations.

#### QuickBooks Online : par une passerelle

- Comment il prévient : Par une application de développeur Intuit seulement (aucun écran dans QuickBooks), avec un identifiant à relire par l’API : notre webhook ne s’en sert pas. Par une passerelle.
- Le secret d’en-tête : Par la passerelle.
- Le numéro de portable : Non relevé sur le devis (le client et son e-mail) : la passerelle relit sa fiche.
- Le devis : Le statut du devis (« TxnStatus » : Accepted, Rejected, Pending…), relu par la passerelle.
- Par une passerelle : Zapier (« New Estimate », « Estimate Emailed », « Updated Estimate » filtré sur le statut), n8n (le nœud QuickBooks Online, interrogé).
- Vérifié le 2026-12-04 : https://static.developer.intuit.com/output_html/qbo/docs/develop/webhooks/configure-webhooks.html, https://zapier.com/apps/quickbooks/integrations.

#### Obat : aucune voie

- Comment il prévient : Ni webhook, ni API publique, ni passerelle : la relance se programme à la main, la date du devis notée sur la fiche du client.
- Le secret d’en-tête : Sans objet.
- Le numéro de portable : Sans objet.
- Le devis : Sans objet.
- Par une passerelle : Aucune.
- Vérifié le 2026-12-04 : https://www.obat.fr/devis-factures/, https://www.obat.fr/signature-electronique/.

#### Tolteck : aucune voie

- Comment il prévient : Ni webhook, ni API, ni passerelle : la relance se programme à la main, la date du devis notée sur la fiche du client.
- Le secret d’en-tête : Sans objet.
- Le numéro de portable : Sans objet.
- Le devis : Sans objet.
- Par une passerelle : Aucune.
- Vérifié le 2026-12-04 : https://help.tolteck.com/en/collections/356953-how-to-use-tolteck.

#### Batappli : aucune voie

- Comment il prévient : Ni webhook, ni API, ni passerelle (ses devis se partagent par e-mail ou par lien) : la relance se programme à la main, la date du devis notée sur la fiche du client.
- Le secret d’en-tête : Sans objet.
- Le numéro de portable : Sans objet.
- Le devis : Sans objet.
- Par une passerelle : Aucune.
- Vérifié le 2026-12-04 : https://www.batappli.fr/questions-frequentes-faq.
