<!-- GÉNÉRÉ depuis src/csm/ par scripts/csm/consigne.ts (dépôt messagingme-mba) : ne pas modifier à la main. -->

### Les agendas

#### Calendly : en direct

- Comment il prévient : Quand l’offre de l’espace l’inclut (le niveau qui s’en sert dit laquelle), par notre intégration native (Tools > Intégrations > Calendly, depuis le 2026-12-04 ; un compte Calendly GRATUIT suffit, dites-le d’emblée). La personne crée un jeton personnel dans Calendly (menu de son profil > Developer > onglet Personal access tokens > « Create personal access token » ; à l’étape « Portées du jeton », elle garde cochés Planification, Gestion des utilisateurs et Webhooks) et le colle dans la console, jamais dans la conversation ; les rendez-vous pris par le lien envoyé dans un bouton de Messaging Me remontent sur la fiche (RDV pris, date, conseiller) et déclenchent les automations « RDV pris », « déplacé », « annulé », sans webhook à poser. Sinon, de lui-même, sur toutes les offres de Calendly, Free comprise, depuis le 2026-11-06 : une réservation, une annulation, en JSON avec le détail. Le webhook ne se pose depuis aucun écran : il se crée par l’API de Calendly, avec un jeton personnel du client (ses outils de développeur, onglet « Personal access tokens »). Le plus simple est une passerelle, qui le crée pour lui ; sinon une commande que vous préparez et que la personne lance avec son jeton, qui ne passe jamais par la conversation.
- Le secret d’en-tête : Non : Calendly signe ses appels (« Calendly-Webhook-Signature ») sans poser d’en-tête à soi. En direct, le webhook reste sans secret, et qui connaît son adresse peut faire partir des confirmations : dites-le, et proposez une passerelle à qui veut le secret.
- Le numéro de portable : Avec notre intégration, inutile : le lien envoyé porte le contact. Sinon, pas d’office. Une question d’invité de type « Phone number », ajoutée au formulaire de réservation (toutes les offres), arrive dans « questions_and_answers », repérée par le texte exact de la question. Le numéro des rappels SMS (« text_reminder_number », offres payantes) n’est jamais obligatoire. Rendre la question obligatoire : non vérifié, à constater dans le formulaire.
- L’heure : En heure universelle, à la microseconde (« scheduled_event.start_time ») : 2026-12-07T13:00:00.000000Z.
- Par une passerelle : Make (« Watch events »), n8n (« Calendly Trigger »), Zapier (« Invitee Created or Rescheduled », « Invitee Canceled »).
- Ce qui surprend :
  - Un report arrive en deux appels, une annulation (« rescheduled » vrai) et une réservation, dans un ordre non garanti : rangez « rescheduled », et ne laissez pas cette annulation effacer la date du nouveau rendez-vous.
  - Calendly réessaie pendant 24 h, puis désactive l’abonnement : un webhook arrêté chez nous le coupe pour de bon.
  - L’aide de Make dit encore que l’offre gratuite de Calendly n’a pas de webhooks : elle est périmée.
  - Avec notre intégration, seul un rendez-vous pris par un lien parti d’un bouton de Messaging Me se rattache à un contact : un lien partagé autrement est compté sur la carte, ignoré.
- Vérifié le 2026-12-04 : https://community.calendly.com/developer-faq-62/scheduling-api-post-invitees-and-webhooks-now-available-on-the-free-plan-6162, https://developer.calendly.com/receive-data-from-scheduled-events-in-real-time-with-webhook-subscriptions, https://developer.calendly.com/openapi/calendly-api.yaml, https://developer.calendly.com/docs/api-guides/see-how-webhook-payloads-change-when-invitees-reschedule-events, https://developer.calendly.com/docs/webhooks/overview, https://app.messagingme.fr/aide/brancher-calendly/.

#### Cal.com : en direct

- Comment il prévient : De lui-même, sur toutes les offres, la gratuite comprise : l’écran des webhooks de ses réglages de développeur (/settings/developer/webhooks), avec « Subscriber URL », « Event triggers » (une réservation, une annulation, un report), « Secret », « Custom headers » et « Custom Payload ». Le corps est du JSON avec tout le détail, tant que « Custom Payload » reste vide ou en JSON valide.
- Le secret d’en-tête : « Custom headers » y pose X-Webhook-Secret, si le formulaire l’affiche (sur l’offre hébergée, non vérifié : à constater dans le formulaire). Sinon sans secret, ou par une passerelle.
- Le numéro de portable : Une question de réservation de type téléphone, cochée obligatoire (elle arrive dans « responses », sous l’identifiant de la question), ou le lieu « Attendee phone number ». À relire sur la réservation d’essai.
- L’heure : En heure universelle (« startTime ») : 2024-01-01T10:00:00Z.
- Par une passerelle : Make (« Watch Booking Created », « Watch Booking Cancelled », « Watch Booking Rescheduled »), n8n (« Cal Trigger »), Zapier (« Booking Created », « Booking Cancelled », « Booking Rescheduled »).
- Ce qui surprend :
  - Un report est un événement à part (« BOOKING_RESCHEDULED »), qui porte aussi l’ancien créneau : il se traite comme une réservation.
  - Deux versions de corps coexistent : les chemins du mapping se lisent sur l’appel réel.
- Vérifié le 2026-12-04 : https://cal.com/pricing, https://cal.com/help/webhooks, https://cal.com/docs/api-reference/v2/webhooks/create-a-webhook, https://cal.com/help/event-types/booking-questions.

#### Google Agenda : par une passerelle

- Comment il prévient : Pas de lui-même : ses notifications n’ont pas de corps (il faut relire son API, par une connexion Google), ce que notre webhook ne fait pas. Par une passerelle qui lit l’agenda (essai réel par Make, le 2026-12-16) : une réservation arrive comme un événement au statut « confirmed », une annulation comme le même événement au statut « cancelled », avec sa date et sa description à l’essai (Google ne garantit que l’identifiant d’un événement supprimé : relire la première vraie annulation).
- Le secret d’en-tête : Par la passerelle, qui pose l’en-tête.
- Le numéro de portable : Ajouter au formulaire de réservation l’élément « Numéro de téléphone » (« Add an item »), obligatoire et en dernier élément. Il n’a pas de champ à lui : c’est la dernière ligne de la description de l’événement (« Réservé par », le nom, l’e-mail, le téléphone) tant qu’aucune question ne le suit, tel que le client l’a tapé. La passerelle le tire par une formule (Make : `{{last(split(1.description; newline))}}`) ; notre webhook le remet au format international, la France par défaut, donc un numéro étranger tapé sans indicatif serait lu comme français.
- L’heure : Par Make : « Start » puis « Date Time », en heure universelle (« Original Start Time » est vide hors des répétitions), « Status » (confirmed ou cancelled) et « Event ID ». Le nom est la deuxième ligne de la description, l’e-mail la troisième ; le premier participant est l’organisateur, pas le client.
- Par une passerelle : Make (« Watch Events », « By Updated Date », « Show deleted events » à Yes : essai réel le 2026-12-16), n8n (« Google Calendar Trigger » : « Event Created », « Event Cancelled »), Zapier (« New Event », « Event Cancelled »), Power Automate (« When an event is added to a calendar »).
- Ce qui surprend :
  - Un report par le client est une nouvelle réservation : son mail n’offre que « Annuler ou réserver un autre rendez-vous », et l’ancien rendez-vous reste dans l’agenda tant qu’il ne l’annule pas.
  - Make lit tout l’agenda : sans filtre, un événement noté à la main dont la description finit par un numéro de portable reçoit la confirmation puis le rappel, et chaque événement coûte un crédit. Poser un filtre entre les deux modules : la description contient « Réservé par ».
  - Une passerelle lit l’agenda à intervalle, et l’appel attend la lecture suivante. Chez Make, chaque lecture coûte un crédit, même à vide : toutes les 15 minutes dépasse les 1 000 crédits du gratuit, toutes les heures tient dedans.
  - Un compte personnel ou Business Starter n’a qu’une page de réservation ; les offres Frontline, Essentials et les anciennes offres de Workspace n’en créent pas.
- Vérifié le 2026-12-04, le 2026-12-16 : https://developers.google.com/workspace/calendar/api/guides/push, https://support.google.com/calendar/answer/10729749?hl=en, https://support.google.com/calendar/answer/16287038?hl=en, https://www.make.com/en/pricing.

#### Outlook et l’agenda de Microsoft 365 : par une passerelle

- Comment il prévient : Pas de lui-même : ses notifications (Microsoft Graph) demandent une validation que notre webhook ne fait pas, n’envoient que l’identifiant de l’événement et expirent en sept jours.
- Le secret d’en-tête : Par la passerelle.
- Le numéro de portable : Aucun champ téléphone dans un événement d’agenda : un agenda Outlook seul ne sait pas qui prévenir. Pour des rendez-vous pris par des clients, Microsoft Bookings.
- L’heure : Par Power Automate, prendre « startWithTimeZone », avec son décalage (2017-08-29T04:00:00.0000000+00:00), plutôt que « Start time », sans fuseau.
- Par une passerelle : Power Automate (« When a new event is created (V3) », « When an event is added, updated or deleted (V3) »), Zapier (« New Calendar Event », « Cancelled Calendar Event »), Make (Microsoft 365 Calendar, « Watch Events », l’annulation non vérifiée).
- Ce qui surprend :
  - Par Power Automate, une modification arrive parfois avec une heure de retard, un événement récurrent déclenche une fois par occurrence, et une invitation acceptée redéclenche « When a new event is created (V3) ».
- Vérifié le 2026-12-04 : https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks, https://learn.microsoft.com/en-us/connectors/office365/.

#### Microsoft Bookings : par une passerelle

- Comment il prévient : Pas de lui-même : par Power Automate seulement, avec son connecteur et ses déclencheurs « When a appointment is Created » (sic), « When an appointment is Cancelled », « When an appointment is Updated ». Le flux vise l’adresse de la boîte Bookings (onglet « Integrations », option Power Automate), et seul un administrateur de Bookings le crée.
- Le secret d’en-tête : Oui, dans l’action HTTP de Power Automate (licence Power Automate Premium).
- Le numéro de portable : « CustomerPhone », pour une réservation individuelle, quand la question « phone number » est activée et cochée « Required » (« Services », le service, « Custom fields ») ; une réservation de groupe n’a aucun téléphone.
- L’heure : « StartTime », dans un format que Microsoft ne documente pas, avec « CustomerTimeZone » : à relire sur l’appel réel.
- Par une passerelle : Power Automate seulement : Zapier, Make et n8n n’ont rien pour Bookings.
- Ce qui surprend :
  - Un report arrive comme une mise à jour, sans dire ce qui a changé ; en groupe, le deuxième client déclenche aussi une mise à jour.
  - L’identifiant stable d’un rendez-vous est « SelfServiceAppointmentId » : « Id » change d’un déclencheur à l’autre.
  - Cinq flux au plus par boîte Bookings.
- Vérifié le 2026-12-04 : https://learn.microsoft.com/en-us/connectors/microsoftbookings/, https://learn.microsoft.com/en-us/microsoft-365/bookings/add-questions, https://learn.microsoft.com/en-us/power-automate/assign-user-license-service-principal-flow.

#### Acuity Scheduling : par une passerelle

- Comment il prévient : Il prévient une adresse (« Integrations », réglage Webhook), mais avec des identifiants seulement, à relire par son API, que notre webhook ne relit pas : ni le portable ni l’heure n’y sont. Par une passerelle.
- Le secret d’en-tête : Par la passerelle.
- Le numéro de portable : « phone », quand « Require phone number » est coché (« Scheduling Page », « Settings », « Booking behavior »).
- L’heure : Avec un décalage sans deux-points dans son API (2013-06-17T10:15:00-0700) ; par une passerelle, à relire sur l’appel réel.
- Par une passerelle : Make (« Watch Appointments »), n8n (« Acuity Scheduling Trigger »), Zapier (« New Appointment », « Appointment Canceled », « Appointment Rescheduled »).
- Vérifié le 2026-12-04 : https://developers.acuityscheduling.com/docs/webhooks, https://developers.acuityscheduling.com/reference/get-appointments-id.

#### HubSpot (réunions) : en direct

- Comment il prévient : Quand l’offre de l’espace inclut notre application HubSpot, sans webhook : elle ajoute aux workflows de contacts l’action « Lancer un scénario Messaging Me » (ligne « Workflows HubSpot : envoyer des modèles et lancer des scénarios » allumée), qu’un workflow déclenché par « Meeting booked » appelle. Sinon, l’action « Send a webhook » (« Data ops ») du même workflow, seulement avec Data Hub Professional ou Enterprise ; le corps : les propriétés du contact, ou un corps choisi (« Customize request body »).
- Le secret d’en-tête : Oui : « Authentication type » « API key », posée en « Request header » sous le nom X-Webhook-Secret.
- Le numéro de portable : La propriété « Phone number », ajoutée au formulaire de la page de réservation (« + Contact property »), cochée « Required ».
- L’heure : L’heure de la réunion n’est pas une propriété du contact : qu’elle arrive dans le corps n’est pas vérifié. Sans elle, la confirmation part sans l’heure.
- Par une passerelle : Sans Data Hub Professional, rien de vérifié : que Zapier (« New Engagement ») ou Make (« Watch Engagements ») isolent les réunions ne l’est pas.
- Ce qui surprend :
  - Une annulation passe le résultat de la réunion à « Canceled » ; qu’elle relance un workflow n’est pas vérifié.
  - HubSpot réessaie pendant trois jours, jamais sur une erreur 4XX sauf 429.
- Vérifié le 2026-12-04 : https://knowledge.hubspot.com/workflows/how-do-i-use-webhooks-with-hubspot-workflows, https://knowledge.hubspot.com/workflows/set-event-enrollment-triggers, https://knowledge.hubspot.com/meetings-tool/create-and-edit-scheduling-pages.

#### Zoho Bookings : par une passerelle

- Comment il prévient : Pas de webhook : une fonction Deluge (« Custom Functions », offre Premium), lancée par un workflow (« Booked », « Rescheduled », « Canceled »), peut appeler notre adresse en POST JSON ; sinon Zapier.
- Le secret d’en-tête : Oui, dans la fonction (« invokeurl » et ses en-têtes), ou par Zapier.
- Le numéro de portable : « customer_contact_no » ; le rendre obligatoire : non vérifié.
- L’heure : « start_time », dans le fuseau du client, format non vérifié, avec « customer_booking_time_zone ».
- Par une passerelle : Zapier (« Appointment Booked », « Appointment Canceled », « Appointment Rescheduled »).
- Vérifié le 2026-12-04 : https://help.zoho.com/portal/en/kb/bookings-2-0/workflows/articles/workflows-bookings, https://help.zoho.com/portal/en/kb/bookings/workspace/articles/bookings-custom-functions.

#### Doctolib : aucune voie

- Comment il prévient : Ni webhook ni API publique : son API est réservée à des partenaires approuvés, et aucune passerelle ne le connaît. Le lien de la page de réservation sous un bouton, rien de plus ; ne promettez ni confirmation ni rappel.
- Le secret d’en-tête : Sans objet.
- Le numéro de portable : Sans objet.
- L’heure : Sans objet.
- Par une passerelle : Aucune.
- Vérifié le 2026-12-04 : https://partner-api.doctolib.com/documentation/guide/introduction.

#### Planity : aucune voie

- Comment il prévient : Ni webhook, ni API, ni passerelle : ses offres ne citent qu’un export des données comptables. Le lien de la page de réservation sous un bouton, rien de plus.
- Le secret d’en-tête : Sans objet.
- Le numéro de portable : Sans objet.
- L’heure : Sans objet.
- Par une passerelle : Aucune.
- Vérifié le 2026-12-04 : https://info.planity.com/tarifs.
