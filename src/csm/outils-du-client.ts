/**
 * LES OUTILS QUE LE CLIENT A DÉJÀ (lot 2 du CSM, demande de Julien du 2026-12-04 : « si tu es incapable d'ajuster la
 * réponse aux solutions concrètes que le client utilise déjà, ça ne va pas marcher »). Un besoin qui s'appuie sur un
 * outil du client (son agenda, son formulaire) ne se conseille pas sans savoir lequel : celui-ci prévient-il une
 * adresse, sur quelle offre, posé où, avec le numéro de portable ou non, l'heure ou les réponses sous quelle forme. La
 * consigne du CSM porte cette table, et le CSM la lit avant de proposer un niveau.
 *
 * 🔴 CHAQUE LIGNE EST VÉRIFIÉE À LA SOURCE, ET DATÉE : un éditeur change ses offres (Calendly a ouvert ses webhooks à
 * l'offre gratuite le 2026-11-06, quand sa propre aide et celle de Make disaient encore le contraire). Ce qu'aucune page
 * officielle ne dit est écrit « non vérifié », jamais deviné ; le CSM le constate sur l'appel réel de la réservation
 * d'essai (`get_incoming_webhook`). Les noms d'écrans, d'offres et de déclencheurs sont ceux des éditeurs, tels quels.
 * `tests/csm-catalogue.test.ts` garde la forme de chaque ligne.
 *
 * Notre côté, qui décide de la voie : le webhook entrant reçoit un POST au corps JSON, ne répond à aucune validation, ne
 * relit aucune API, ne lit pas un corps en formulaire, peut exiger un secret dans l'en-tête X-Webhook-Secret, et range le
 * contact par son numéro de portable, un numéro sans indicatif étant lu comme français (`src/http/webhook-entrant.ts`,
 * `normalizePhone(…, 'FR')`).
 */

/** Ce que l'outil tient chez le client. Les agendas et les formulaires ; les devis et les boutiques ensuite. */
export const FAMILLES_OUTIL = ['agenda', 'formulaire'] as const;
export type FamilleOutil = (typeof FAMILLES_OUTIL)[number];

/** Le mot qui nomme la famille dans une phrase (« son agenda »), et son pluriel, le titre de sa section. */
export const MOT_DE_LA_FAMILLE = { agenda: 'agenda', formulaire: 'formulaire' } as const satisfies Record<FamilleOutil, string>;
export const PLURIEL_DE_LA_FAMILLE = {
  agenda: 'agendas', formulaire: 'formulaires',
} as const satisfies Record<FamilleOutil, string>;
/** Ce qui arrive à ranger, selon la famille : le libellé de sa ligne dans la consigne. */
export const LIBELLE_DES_DONNEES = {
  agenda: 'L’heure', formulaire: 'Les réponses',
} as const satisfies Record<FamilleOutil, string>;

/**
 * Comment l'outil prévient notre webhook : `direct`, de lui-même ; `passerelle`, par Make, n8n, Zapier ou Power Automate,
 * que la personne monte ; `aucune`, pas du tout (le lien sous un bouton, ou un formulaire, restent possibles).
 */
export const VOIES = ['direct', 'passerelle', 'aucune'] as const;
export type Voie = (typeof VOIES)[number];

/** Une page officielle, et le jour où elle a été lue (AAAA-MM-JJ). */
export interface Source {
  url: string;
  lue: string;
}

export interface OutilDuClient {
  /** L'identifiant, à la convention de nommage du CSM. */
  id: string;
  nom: string;
  famille: FamilleOutil;
  voie: Voie;
  /** Comment il prévient : sur quelle offre, posé où (l'écran, ou l'API), quels événements, quel corps. */
  prevenir: string;
  /** Le secret d'en-tête de notre webhook : l'outil sait-il le poser ? */
  secret: string;
  /** Le numéro de portable du client : où il arrive, à quelle condition. */
  telephone: string;
  /** Ce qui arrive à ranger : l'heure d'un rendez-vous, les réponses d'un formulaire, et sous quelle forme. */
  donnees: string;
  /** Les passerelles qui le relaient, avec le nom de leurs déclencheurs. */
  passerelles: string;
  /** Ce qui surprend : un report en deux appels, un réessai, une réservation de groupe. */
  pieges: readonly string[];
  sources: readonly [Source, ...Source[]];
}

/** Une passerelle : ce qu'elle demande pour envoyer à notre webhook un POST JSON avec le secret d'en-tête. */
export interface Passerelle {
  id: string;
  nom: string;
  envoyer: string;
  /** Le délai entre la réservation et l'appel, quand il compte. */
  delai: string;
  sources: readonly [Source, ...Source[]];
}

const LU = '2026-12-04';
const lue = (url: string): Source => ({ url, lue: LU });

export const OUTILS_DU_CLIENT: readonly OutilDuClient[] = [
  {
    id: 'calendly',
    nom: 'Calendly',
    famille: 'agenda',
    voie: 'direct',
    prevenir: 'De lui-même, sur toutes les offres, Free comprise, depuis le 2026-11-06 : une réservation, une annulation, '
      + 'en JSON avec le détail. Le webhook ne se pose depuis aucun écran : il se crée par l’API de Calendly, avec un '
      + 'jeton personnel du client (ses outils de développeur, onglet « Personal access tokens »). Le plus simple est '
      + 'une passerelle, qui le crée pour lui ; sinon une commande que vous préparez et que la personne lance avec son '
      + 'jeton, qui ne passe jamais par la conversation.',
    secret: 'Non : Calendly signe ses appels (« Calendly-Webhook-Signature ») sans poser d’en-tête à soi. En direct, le '
      + 'webhook reste sans secret, et qui connaît son adresse peut faire partir des confirmations : dites-le, et '
      + 'proposez une passerelle à qui veut le secret.',
    telephone: 'Pas d’office. Une question d’invité de type « Phone number », ajoutée au formulaire de réservation (toutes '
      + 'les offres), arrive dans « questions_and_answers », repérée par le texte exact de la question. Le numéro des '
      + 'rappels SMS (« text_reminder_number », offres payantes) n’est jamais obligatoire. Rendre la question '
      + 'obligatoire : non vérifié, à constater dans le formulaire.',
    donnees: 'En heure universelle, à la microseconde (« scheduled_event.start_time ») : 2026-12-07T13:00:00.000000Z.',
    passerelles: 'Make (« Watch events »), n8n (« Calendly Trigger »), Zapier (« Invitee Created or Rescheduled », '
      + '« Invitee Canceled »).',
    pieges: [
      'Un report arrive en deux appels, une annulation (« rescheduled » vrai) et une réservation, dans un ordre non '
        + 'garanti : rangez « rescheduled », et ne laissez pas cette annulation effacer la date du nouveau rendez-vous.',
      'Calendly réessaie pendant 24 h, puis désactive l’abonnement : un webhook arrêté chez nous le coupe pour de bon.',
      'L’aide de Make dit encore que l’offre gratuite de Calendly n’a pas de webhooks : elle est périmée.',
    ],
    sources: [
      lue('https://community.calendly.com/developer-faq-62/scheduling-api-post-invitees-and-webhooks-now-available-on-the-free-plan-6162'),
      lue('https://developer.calendly.com/receive-data-from-scheduled-events-in-real-time-with-webhook-subscriptions'),
      lue('https://developer.calendly.com/openapi/calendly-api.yaml'),
      lue('https://developer.calendly.com/docs/api-guides/see-how-webhook-payloads-change-when-invitees-reschedule-events'),
      lue('https://developer.calendly.com/docs/webhooks/overview'),
    ],
  },
  {
    id: 'cal_com',
    nom: 'Cal.com',
    famille: 'agenda',
    voie: 'direct',
    prevenir: 'De lui-même, sur toutes les offres, la gratuite comprise : l’écran des webhooks de ses réglages de '
      + 'développeur (/settings/developer/webhooks), avec « Subscriber URL », « Event triggers » (une réservation, une '
      + 'annulation, un report), « Secret », « Custom headers » et « Custom Payload ». Le corps est du JSON avec tout '
      + 'le détail, tant que « Custom Payload » reste vide ou en JSON valide.',
    secret: '« Custom headers » y pose X-Webhook-Secret, si le formulaire l’affiche (sur l’offre hébergée, non vérifié : '
      + 'à constater dans le formulaire). Sinon sans secret, ou par une passerelle.',
    telephone: 'Une question de réservation de type téléphone, cochée obligatoire (elle arrive dans « responses », sous '
      + 'l’identifiant de la question), ou le lieu « Attendee phone number ». À relire sur la réservation d’essai.',
    donnees: 'En heure universelle (« startTime ») : 2024-01-01T10:00:00Z.',
    passerelles: 'Make (« Watch Booking Created », « Watch Booking Cancelled », « Watch Booking Rescheduled »), n8n '
      + '(« Cal Trigger »), Zapier (« Booking Created », « Booking Cancelled », « Booking Rescheduled »).',
    pieges: [
      'Un report est un événement à part (« BOOKING_RESCHEDULED »), qui porte aussi l’ancien créneau : il se traite '
        + 'comme une réservation.',
      'Deux versions de corps coexistent : les chemins du mapping se lisent sur l’appel réel.',
    ],
    sources: [
      lue('https://cal.com/pricing'),
      lue('https://cal.com/help/webhooks'),
      lue('https://cal.com/docs/api-reference/v2/webhooks/create-a-webhook'),
      lue('https://cal.com/help/event-types/booking-questions'),
    ],
  },
  {
    id: 'google_agenda',
    nom: 'Google Agenda',
    famille: 'agenda',
    voie: 'passerelle',
    prevenir: 'Pas de lui-même : ses notifications n’ont pas de corps (il faut relire son API, par une connexion '
      + 'Google), ce que notre webhook ne fait pas. Une réservation n’y est qu’un événement ajouté à l’agenda, une '
      + 'annulation un événement supprimé.',
    secret: 'Par la passerelle, qui pose l’en-tête.',
    telephone: 'Le formulaire de réservation demande le prénom, le nom et l’e-mail ; un champ de plus s’y ajoute (« Add '
      + 'an item »), mais qu’il arrive dans l’événement n’est pas vérifié : relisez la réservation d’essai avant de '
      + 'promettre une confirmation.',
    donnees: 'Selon la passerelle : à relire sur l’appel réel.',
    passerelles: 'n8n (« Google Calendar Trigger » : « Event Created », « Event Cancelled »), Make (« Watch Events »), '
      + 'Zapier (« New Event », « Event Cancelled »), Power Automate (« When an event is added to a calendar »).',
    pieges: [
      'Un compte personnel ou Business Starter n’a qu’une page de réservation ; les offres Frontline, Essentials et '
        + 'les anciennes offres de Workspace n’en créent pas.',
    ],
    sources: [
      lue('https://developers.google.com/workspace/calendar/api/guides/push'),
      lue('https://support.google.com/calendar/answer/10729749?hl=en'),
      lue('https://support.google.com/calendar/answer/16287038?hl=en'),
    ],
  },
  {
    id: 'outlook',
    nom: 'Outlook et l’agenda de Microsoft 365',
    famille: 'agenda',
    voie: 'passerelle',
    prevenir: 'Pas de lui-même : ses notifications (Microsoft Graph) demandent une validation que notre webhook ne fait '
      + 'pas, n’envoient que l’identifiant de l’événement et expirent en sept jours.',
    secret: 'Par la passerelle.',
    telephone: 'Aucun champ téléphone dans un événement d’agenda : un agenda Outlook seul ne sait pas qui prévenir. Pour '
      + 'des rendez-vous pris par des clients, Microsoft Bookings.',
    donnees: 'Par Power Automate, prendre « startWithTimeZone », avec son décalage (2017-08-29T04:00:00.0000000+00:00), '
      + 'plutôt que « Start time », sans fuseau.',
    passerelles: 'Power Automate (« When a new event is created (V3) », « When an event is added, updated or deleted '
      + '(V3) »), Zapier (« New Calendar Event », « Cancelled Calendar Event »), Make (Microsoft 365 Calendar, « Watch '
      + 'Events », l’annulation non vérifiée).',
    pieges: [
      'Par Power Automate, une modification arrive parfois avec une heure de retard, un événement récurrent déclenche '
        + 'une fois par occurrence, et une invitation acceptée redéclenche « When a new event is created (V3) ».',
    ],
    sources: [
      lue('https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks'),
      lue('https://learn.microsoft.com/en-us/connectors/office365/'),
    ],
  },
  {
    id: 'microsoft_bookings',
    nom: 'Microsoft Bookings',
    famille: 'agenda',
    voie: 'passerelle',
    prevenir: 'Pas de lui-même : par Power Automate seulement, avec son connecteur et ses déclencheurs « When a '
      + 'appointment is Created » (sic), « When an appointment is Cancelled », « When an appointment is Updated ». Le '
      + 'flux vise l’adresse de la boîte Bookings (onglet « Integrations », option Power Automate), et seul un '
      + 'administrateur de Bookings le crée.',
    secret: 'Oui, dans l’action HTTP de Power Automate (licence Power Automate Premium).',
    telephone: '« CustomerPhone », pour une réservation individuelle, quand la question « phone number » est activée et '
      + 'cochée « Required » (« Services », le service, « Custom fields ») ; une réservation de groupe n’a aucun '
      + 'téléphone.',
    donnees: '« StartTime », dans un format que Microsoft ne documente pas, avec « CustomerTimeZone » : à relire sur '
      + 'l’appel réel.',
    passerelles: 'Power Automate seulement : Zapier, Make et n8n n’ont rien pour Bookings.',
    pieges: [
      'Un report arrive comme une mise à jour, sans dire ce qui a changé ; en groupe, le deuxième client déclenche aussi '
        + 'une mise à jour.',
      'L’identifiant stable d’un rendez-vous est « SelfServiceAppointmentId » : « Id » change d’un déclencheur à '
        + 'l’autre.',
      'Cinq flux au plus par boîte Bookings.',
    ],
    sources: [
      lue('https://learn.microsoft.com/en-us/connectors/microsoftbookings/'),
      lue('https://learn.microsoft.com/en-us/microsoft-365/bookings/add-questions'),
      lue('https://learn.microsoft.com/en-us/power-automate/assign-user-license-service-principal-flow'),
    ],
  },
  {
    id: 'acuity',
    nom: 'Acuity Scheduling',
    famille: 'agenda',
    voie: 'passerelle',
    prevenir: 'Il prévient une adresse (« Integrations », réglage Webhook), mais en formulaire et avec des identifiants '
      + 'seulement, à relire par son API : notre webhook ne lit pas ce corps. Par une passerelle.',
    secret: 'Par la passerelle.',
    telephone: '« phone », quand « Require phone number » est coché (« Scheduling Page », « Settings », « Booking '
      + 'behavior »).',
    donnees: 'Avec un décalage sans deux-points dans son API (2013-06-17T10:15:00-0700) ; par une passerelle, à relire sur '
      + 'l’appel réel.',
    passerelles: 'Make (« Watch Appointments »), n8n (« Acuity Scheduling Trigger »), Zapier (« New Appointment », '
      + '« Appointment Canceled », « Appointment Rescheduled »).',
    pieges: [],
    sources: [
      lue('https://developers.acuityscheduling.com/docs/webhooks'),
      lue('https://developers.acuityscheduling.com/reference/get-appointments-id'),
    ],
  },
  {
    id: 'hubspot_meetings',
    nom: 'HubSpot (réunions)',
    famille: 'agenda',
    voie: 'direct',
    prevenir: 'Sur l’offre Entreprise de Messaging Me, sans webhook : son application HubSpot ajoute aux workflows de '
      + 'contacts l’action « Lancer un scénario Messaging Me » (ligne « Workflows HubSpot : envoyer des modèles et '
      + 'lancer des scénarios » allumée), qu’un workflow déclenché par « Meeting booked » appelle. Sinon, l’action « Send '
      + 'a webhook » (« Data ops ») du même workflow, seulement avec Data Hub Professional ou Enterprise ; le corps : '
      + 'les propriétés du contact, ou un corps choisi (« Customize request body »).',
    secret: 'Oui : « Authentication type » « API key », posée en « Request header » sous le nom X-Webhook-Secret.',
    telephone: 'La propriété « Phone number », ajoutée au formulaire de la page de réservation (« + Contact property »), '
      + 'cochée « Required ».',
    donnees: 'L’heure de la réunion n’est pas une propriété du contact : qu’elle arrive dans le corps n’est pas vérifié. '
      + 'Sans elle, la confirmation part sans l’heure.',
    passerelles: 'Sans Data Hub Professional, rien de vérifié : que Zapier (« New Engagement ») ou Make (« Watch '
      + 'Engagements ») isolent les réunions ne l’est pas.',
    pieges: [
      'Une annulation passe le résultat de la réunion à « Canceled » ; qu’elle relance un workflow n’est pas vérifié.',
      'HubSpot réessaie pendant trois jours, jamais sur une erreur 4XX sauf 429.',
    ],
    sources: [
      lue('https://knowledge.hubspot.com/workflows/how-do-i-use-webhooks-with-hubspot-workflows'),
      lue('https://knowledge.hubspot.com/workflows/set-event-enrollment-triggers'),
      lue('https://knowledge.hubspot.com/meetings-tool/create-and-edit-scheduling-pages'),
    ],
  },
  {
    id: 'zoho_bookings',
    nom: 'Zoho Bookings',
    famille: 'agenda',
    voie: 'passerelle',
    prevenir: 'Pas de webhook : une fonction Deluge (« Custom Functions », offre Premium), lancée par un workflow '
      + '(« Booked », « Rescheduled », « Canceled »), peut appeler notre adresse en POST JSON ; sinon Zapier.',
    secret: 'Oui, dans la fonction (« invokeurl » et ses en-têtes), ou par Zapier.',
    telephone: '« customer_contact_no » ; le rendre obligatoire : non vérifié.',
    donnees: '« start_time », dans le fuseau du client, format non vérifié, avec « customer_booking_time_zone ».',
    passerelles: 'Zapier (« Appointment Booked », « Appointment Canceled », « Appointment Rescheduled »).',
    pieges: [],
    sources: [
      lue('https://help.zoho.com/portal/en/kb/bookings-2-0/workflows/articles/workflows-bookings'),
      lue('https://help.zoho.com/portal/en/kb/bookings/workspace/articles/bookings-custom-functions'),
    ],
  },
  {
    id: 'doctolib',
    nom: 'Doctolib',
    famille: 'agenda',
    voie: 'aucune',
    prevenir: 'Ni webhook ni API publique : son API est réservée à des partenaires approuvés, et aucune passerelle ne le '
      + 'connaît. Le lien de la page de réservation sous un bouton, rien de plus ; ne promettez ni confirmation ni '
      + 'rappel.',
    secret: 'Sans objet.',
    telephone: 'Sans objet.',
    donnees: 'Sans objet.',
    passerelles: 'Aucune.',
    pieges: [],
    sources: [lue('https://partner-api.doctolib.com/documentation/guide/introduction')],
  },
  {
    id: 'planity',
    nom: 'Planity',
    famille: 'agenda',
    voie: 'aucune',
    prevenir: 'Ni webhook, ni API, ni passerelle : ses offres ne citent qu’un export des données comptables. Le lien de '
      + 'la page de réservation sous un bouton, rien de plus.',
    secret: 'Sans objet.',
    telephone: 'Sans objet.',
    donnees: 'Sans objet.',
    passerelles: 'Aucune.',
    pieges: [],
    sources: [lue('https://info.planity.com/tarifs')],
  },
  {
    id: 'typeform',
    nom: 'Typeform',
    famille: 'formulaire',
    voie: 'direct',
    prevenir: 'De lui-même, vers une adresse en https : dans le typeform, « Connecter », onglet « Webhooks », « Ajouter un '
      + 'webhook », l’adresse, « Enregistrer le webhook », puis activer sa bascule (il naît désactivé) ; « Envoyer une '
      + 'requête de test » l’essaie. Offre Basic au moins selon ses tarifs ; l’offre Free n’est pas vérifiée, et plafonne '
      + 'de toute façon à 10 réponses par mois.',
    secret: 'Non : aucun en-tête à soi (« Typeform-Signature » n’existe qu’avec son propre secret). En direct, sans '
      + 'secret ; avec le secret, une passerelle.',
    telephone: 'La question « Phone Number », qui peut être « Required », avec un indicatif par défaut ; sa forme dans '
      + 'l’appel n’est pas vérifiée : à lire sur la réponse d’essai.',
    donnees: 'Une liste « answers », chaque réponse rattachée à sa question par « field.id » ou « field.ref » (le '
      + 'libellé n’est que dans « definition.fields ») : le mapping vise une position de la liste, à relire si le '
      + 'formulaire change.',
    passerelles: 'Make (« Watch Responses (Instant) »), n8n (« Typeform Trigger »), Zapier (« New Entry »).',
    pieges: [
      'Livré « au moins une fois » : une même réponse peut arriver deux fois.',
      'Le déclencheur des réponses partielles envoie plusieurs appels par personne : garder la réponse complète.',
      'Un 404 ou une rafale d’échecs désactive le webhook : il se réactive dans « Connecter ».',
    ],
    sources: [
      lue('https://help.typeform.com/hc/fr/articles/360029573471'),
      lue('https://www.typeform.com/developers/webhooks/example-payload/'),
      lue('https://help.typeform.com/hc/en-us/articles/12978390412692'),
      lue('https://www.typeform.com/pricing/'),
    ],
  },
  {
    id: 'tally',
    nom: 'Tally',
    famille: 'formulaire',
    voie: 'direct',
    prevenir: 'De lui-même, gratuitement sur toutes les offres : le formulaire publié, onglet « Integrations », « Connect » '
      + 'à côté de Webhooks, puis « Endpoint URL ». Le corps est du JSON avec les réponses.',
    secret: 'Oui : « Add HTTP headers » y pose X-Webhook-Secret.',
    telephone: 'Le bloc « Phone Number », à cocher « Required » ; il arrive avec son indicatif (+33…).',
    donnees: 'Une liste « fields », chaque réponse avec son libellé (« label ») et sa valeur.',
    passerelles: 'Aucune n’est nécessaire.',
    pieges: [
      'Une question à choix (budget, délai) envoie l’identifiant de l’option, pas son texte (il est dans « options » du '
        + 'même champ) : la condition d’un scénario vise cet identifiant.',
      'Tally attend une réponse en 10 secondes, et réessaie à 5 min, 30 min, 1 h, 6 h puis un jour.',
    ],
    sources: [lue('https://tally.so/help/webhooks'), lue('https://tally.so/help/phone-number')],
  },
  {
    id: 'google_forms',
    nom: 'Google Forms',
    famille: 'formulaire',
    voie: 'passerelle',
    prevenir: 'Pas de lui-même : aucun webhook dans le formulaire, et ses notifications d’API n’ont pas les réponses. '
      + 'Deux voies : une passerelle, ou un court script Apps Script (déclencheur « Form submit », puis un appel en JSON '
      + 'avec l’en-tête) que vous écrivez et que la personne colle dans l’éditeur de script du formulaire.',
    secret: 'Par la passerelle, ou dans le script (ses « headers »).',
    telephone: 'Pas de question « téléphone » : une « Réponse courte » avec validation, qui arrive telle que tapée.',
    donnees: 'Selon la passerelle ; par le script, les réponses rangées par titre de question.',
    passerelles: 'Make (« Watch Responses »), Zapier (« New Form Response »), n8n (aucun nœud Google Forms : « Google '
      + 'Sheets Trigger », « Row added », sur la feuille des réponses).',
    pieges: ['Un script tourne sous le compte de son auteur, et ses échecs se signalent par un e-mail récapitulatif.'],
    sources: [
      lue('https://developers.google.com/workspace/forms/api/guides/push-notifications'),
      lue('https://developers.google.com/apps-script/guides/triggers/events'),
      lue('https://developers.google.com/apps-script/reference/url-fetch/url-fetch-app'),
      lue('https://support.google.com/docs/answer/3378864?hl=fr'),
    ],
  },
  {
    id: 'jotform',
    nom: 'Jotform',
    famille: 'formulaire',
    voie: 'passerelle',
    prevenir: 'Il prévient une adresse (« Settings », « Integrations », « Webhooks »), mais en multipart, les réponses dans '
      + 'un champ « rawRequest » : notre webhook ne lit pas ce corps. Par une passerelle.',
    secret: 'Par la passerelle.',
    telephone: 'L’élément « Phone », à cocher « Required », avec un champ d’indicatif à côté ; sa forme dans l’appel '
      + 'n’est pas vérifiée.',
    donnees: 'Par la passerelle, à relire sur la réponse d’essai.',
    passerelles: 'Make (« Watch for Submissions »), n8n (« Jotform Trigger »), Zapier (« New Submission »).',
    pieges: ['Un formulaire chiffré envoie des réponses chiffrées.'],
    sources: [
      lue('https://www.jotform.com/help/245-how-to-setup-a-webhook-with-jotform/'),
      lue('https://www.jotform.com/answers/38854511'),
      lue('https://www.jotform.com/help/how-to-add-and-set-up-the-phone-element-on-your-form/'),
    ],
  },
  {
    id: 'contact_form_7',
    nom: 'Contact Form 7 (WordPress)',
    famille: 'formulaire',
    voie: 'direct',
    prevenir: 'Pas de lui-même ; l’extension gratuite « CF7 to Webhook » (tierce, plus de 30 000 installations) ajoute un '
      + 'onglet « Webhook » à l’éditeur du formulaire, qui envoie un POST en JSON.',
    secret: 'Oui, avec l’extension : son « Custom Header » pose X-Webhook-Secret.',
    telephone: 'La balise « tel » (« tel* » pour la rendre obligatoire), telle que tapée, sans indicatif imposé.',
    donnees: 'Un objet plat, aux noms des champs du formulaire (renommables dans l’extension) : à relire sur la réponse '
      + 'd’essai.',
    passerelles: 'L’extension suffit ; sinon Make (« Watch New Form Submission »).',
    pieges: [
      'L’extension est tierce : ses réessais ne sont pas documentés.',
      'L’aide de Make décrit un réglage « Integrations » de Contact Form 7 que sa documentation n’a pas : passer par '
        + 'l’extension.',
    ],
    sources: [
      lue('https://contactform7.com/integration-with-external-apis/'),
      lue('https://wordpress.org/plugins/cf7-to-zapier/'),
      lue('https://contactform7.com/text-fields/'),
    ],
  },
  {
    id: 'wpforms',
    nom: 'WPForms (WordPress)',
    famille: 'formulaire',
    voie: 'direct',
    prevenir: 'Avec l’addon Webhooks, licence Elite : dans le formulaire, « Settings », « Webhooks », « Enable Webhooks », '
      + '« Add New Webhook », « Request URL », et « Request Format » sur « JSON » (pas « FORM »).',
    secret: 'Oui : « Request Headers » pose X-Webhook-Secret.',
    telephone: 'Le champ téléphone (« Smart Phone », avec détection du pays, en licence Pro) ; sa forme dans l’appel '
      + 'n’est pas vérifiée.',
    donnees: 'Les clés que vous définissez dans « Request Body », chacune reliée à un champ : rien ne part sans y être '
      + 'mis ; des valeurs multiples arrivent séparées par « || ».',
    passerelles: 'Sans la licence Elite : Make (« Watch New Form Entries », avec un compte WPForms payant), Zapier (« New '
      + 'Form Entry », licence Pro au moins).',
    pieges: [],
    sources: [
      lue('https://wpforms.com/docs/how-to-install-and-use-the-webhooks-addon-with-wpforms/'),
      lue('https://wpforms.com/wpforms-lite-vs-pro/'),
      lue('https://apps.make.com/wpforms'),
    ],
  },
  {
    id: 'gravity_forms',
    nom: 'Gravity Forms (WordPress)',
    famille: 'formulaire',
    voie: 'direct',
    prevenir: 'Avec la « Webhooks Add-On », licence Elite ou Nonprofit : « Form Settings », « Webhooks », « Add New », '
      + '« Request URL », « Request Format » sur « JSON », et « Request Body » sur « Select Fields ».',
    secret: 'Oui : « Request Headers » pose X-Webhook-Secret.',
    telephone: 'Le champ « Phone » au format « International » ; la balise « :e164 » le donne avec son indicatif (+33…), '
      + 'mais sa combinaison avec « Field Values » n’est pas vérifiée : à lire sur la réponse d’essai.',
    donnees: '« Select Fields » envoie vos propres clés ; « All Fields » envoie les identifiants de champ (« 1 », '
      + '« 2.3 »), sans libellés.',
    passerelles: 'Sans la licence : Make (« Watch Entries »), Zapier (« Form Submission »).',
    pieges: [],
    sources: [
      lue('https://www.gravityforms.com/add-ons/webhooks/'),
      lue('https://docs.gravityforms.com/triggering-webhooks-form-submissions/'),
      lue('https://docs.gravityforms.com/phone/'),
    ],
  },
  {
    id: 'elementor',
    nom: 'Elementor (WordPress)',
    famille: 'formulaire',
    voie: 'passerelle',
    prevenir: 'Son action « Webhook » (« Actions After Submit » du widget Form, offre Advanced Solo au moins, pas '
      + 'Essential) envoie un corps qu’aucune page officielle ne décrit, observé en formulaire : notre webhook ne le '
      + 'lit pas. Par une passerelle.',
    secret: 'Par la passerelle.',
    telephone: 'Le champ « Tel », à cocher « Required », tel que tapé.',
    donnees: 'Par la passerelle, à relire sur la réponse d’essai.',
    passerelles: 'Make (« Watch Forms »), Zapier (« Webhooks by Zapier », « Catch Hook »), n8n (nœud « Webhook » ; sa '
      + 'lecture d’un corps en formulaire n’est pas vérifiée).',
    pieges: [],
    sources: [
      lue('https://elementor.com/help/actions-after-submit/'),
      lue('https://elementor.com/help/zapier-elementor-integration/'),
      lue('https://apps.make.com/elementor'),
    ],
  },
  {
    id: 'webflow',
    nom: 'Webflow',
    famille: 'formulaire',
    voie: 'direct',
    prevenir: 'De lui-même, en JSON : le formulaire sélectionné, « Settings », « Send to », « Webhook », l’adresse, '
      + '« Save » ; ou « Site settings », « Apps & integrations », « Webhooks », type « Form submission ». L’offre '
      + 'gratuite Starter plafonne à 50 réponses en tout.',
    secret: 'Non : aucun en-tête à soi (il signe par « x-webflow-signature »). En direct, sans secret ; avec le secret, '
      + 'une passerelle.',
    telephone: 'Le champ de type « Phone », tel que tapé (l’exemple de Webflow, 15550000000, n’a pas de +).',
    donnees: '« payload.data », les réponses rangées par nom de champ.',
    passerelles: 'n8n (« Webflow Trigger », « Form Submission »), Zapier (« New Form Submission »), Make (« Watch '
      + 'Events », l’événement formulaire n’y est pas vérifié).',
    pieges: ['Trois essais espacés de 10 minutes, puis le webhook est désactivé : il se réactive par le support de Webflow.'],
    sources: [
      lue('https://help.webflow.com/hc/en-us/articles/33961347548563'),
      lue('https://developers.webflow.com/data/reference/webhooks/events/form-submission'),
      lue('https://developers.webflow.com/data/docs/working-with-webhooks'),
    ],
  },
  {
    id: 'wix_forms',
    nom: 'Wix Forms',
    famille: 'formulaire',
    voie: 'passerelle',
    prevenir: 'Par une automation Wix, pas par le formulaire : « Automations », « + Créer une automation », le formulaire '
      + 'en déclencheur, « Action », « Envoyer une requête HTTP », avec « URL du webhook » et « Corps de la requête » '
      + '(« Choisir les champs »). Le type du corps n’est pas documenté : à essayer en direct, sinon une passerelle.',
    secret: 'Aucun en-tête décrit : sans secret, ou par une passerelle.',
    telephone: 'Le champ « Phone », locaux et internationaux acceptés ; sa forme dans l’appel n’est pas vérifiée.',
    donnees: 'Avec « Choisir les champs », un objet plat à vos clés, sous « data » selon la bascule « Ignorer le corps de '
      + 'la requête sous Données ».',
    passerelles: 'Make (« Watch Form Submissions »), Zapier (« Forms »).',
    pieges: ['Les webhooks d’application de Wix arrivent signés en JWT : ce n’est pas cette voie.'],
    sources: [
      lue('https://support.wix.com/fr/article/wix-automations-envoyer-une-requete-http'),
      lue('https://support.wix.com/en/article/wix-forms-managing-your-form-fields'),
    ],
  },
  {
    id: 'meta_lead_ads',
    nom: 'Formulaires de publicité de Meta (Facebook et Instagram)',
    famille: 'formulaire',
    voie: 'passerelle',
    prevenir: 'Pas en direct : le webhook de Meta demande une validation (« hub.challenge ») et n’envoie qu’un '
      + 'identifiant de prospect, à relire par l’API de Meta. Par une passerelle seulement.',
    secret: 'Par la passerelle.',
    telephone: 'La question téléphone du formulaire instantané, préremplie depuis le profil ; sa forme dans l’appel n’est '
      + 'pas vérifiée.',
    donnees: 'Par la passerelle, à relire sur le prospect d’essai.',
    passerelles: 'Make (« New Lead », « Watch Leads »), Zapier (« New Lead », offre Professional au moins, accès '
      + 'administrateur de la Page), n8n (« Facebook Lead Ads Trigger », « New lead »).',
    pieges: [
      'Sans l’accès aux prospects donné à la passerelle dans le Business Manager (« Leads Access »), rien n’arrive.',
      'Les prospects arrivent avec jusqu’à quelques minutes de retard.',
    ],
    sources: [
      lue('https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving/'),
      lue('https://developers.facebook.com/docs/graph-api/webhooks/getting-started'),
      lue('https://apps.make.com/facebook-lead-ads'),
    ],
  },
  {
    id: 'hubspot_forms',
    nom: 'HubSpot (formulaires)',
    famille: 'formulaire',
    voie: 'direct',
    prevenir: 'Sur l’offre Entreprise de Messaging Me, sans webhook : un workflow de contacts déclenché par la soumission '
      + 'du formulaire appelle l’action « Lancer un scénario Messaging Me » de notre application HubSpot. Sinon, '
      + 'l’action « Envoyer un webhook » (« Opérations de données ») du workflow, seulement avec Data Hub Pro ou '
      + 'Enterprise ; le corps : les propriétés de la fiche contact, ou « Personnaliser le corps de la demande ».',
    secret: 'Par l’action « Envoyer un webhook » : type d’authentification « clé d’API », placée en « En-tête de '
      + 'demande » ; que le nom X-Webhook-Secret y soit libre n’est pas vérifié, à constater au premier essai.',
    telephone: 'Le champ « Phone number » prend l’indicatif du pays du visiteur ; la validation du format international '
      + '(+33…) se règle sur la propriété.',
    donnees: 'Un objet plat, aux propriétés du contact choisies.',
    passerelles: 'Sans Data Hub Pro ni l’offre Entreprise : Make (« Watch Submissions for a Form »), Zapier (« New Form '
      + 'Submission ») ; n8n n’a pas d’événement de formulaire HubSpot.',
    pieges: ['HubSpot réessaie pendant trois jours, jamais sur une erreur 4XX sauf 429.'],
    sources: [
      lue('https://knowledge.hubspot.com/fr/workflows/how-do-i-use-webhooks-with-hubspot-workflows'),
      lue('https://knowledge.hubspot.com/forms/edit-form-fields'),
      lue('https://knowledge.hubspot.com/properties/phone-number-property-validation'),
    ],
  },
];

export const PASSERELLES: readonly Passerelle[] = [
  {
    id: 'make',
    nom: 'Make',
    envoyer: 'Le module HTTP « Make a request », avec « Headers » (X-Webhook-Secret) et « Body content type » en '
      + 'application/JSON ; sur l’offre gratuite, non vérifié au sens strict.',
    delai: 'En offre gratuite, un scénario planifié tourne toutes les 15 minutes au mieux ; un déclencheur instantané '
      + '(par webhook, comme celui de Calendly) part tout de suite.',
    sources: [
      lue('https://apps.make.com/http'),
      lue('https://academy-content.make.com/courses/make-basics-modules/05-scheduling-your-scenario/'),
    ],
  },
  {
    id: 'n8n',
    nom: 'n8n',
    envoyer: 'Le nœud « HTTP Request », avec « Send Headers » et « Send Body » en JSON, sur toutes les offres, '
      + 'auto-hébergé compris.',
    delai: 'Selon le déclencheur de l’outil.',
    sources: [
      lue('https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.httprequest/'),
      lue('https://n8n.io/pricing/'),
    ],
  },
  {
    id: 'zapier',
    nom: 'Zapier',
    envoyer: '« Webhooks by Zapier » (POST, « Payload Type » en JSON, « Headers ») : offres Professional, Team et '
      + 'Enterprise, pas Free.',
    delai: 'Un déclencheur qui interroge l’outil passe toutes les 15 minutes en Free, toutes les 2 minutes en '
      + 'Professional ; un déclencheur instantané part tout de suite.',
    sources: [
      lue('https://help.zapier.com/hc/en-us/articles/8496326446989-Send-webhooks-in-Zaps'),
      lue('https://help.zapier.com/hc/en-us/articles/8496244568589-How-Zap-triggers-work'),
    ],
  },
  {
    id: 'power_automate',
    nom: 'Power Automate',
    envoyer: 'L’action HTTP, Premium : une licence Microsoft 365 seule ne la couvre pas, il faut Power Automate Premium.',
    delai: 'Le connecteur Google Agenda interroge au plus toutes les 90 secondes.',
    sources: [lue('https://learn.microsoft.com/en-us/power-automate/assign-user-license-service-principal-flow')],
  },
];
