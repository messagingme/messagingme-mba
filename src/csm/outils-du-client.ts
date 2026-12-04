/**
 * LES OUTILS QUE LE CLIENT A DÉJÀ (lot 2 du CSM, demande de Julien du 2026-12-04 : « si tu es incapable d'ajuster la
 * réponse aux solutions concrètes que le client utilise déjà, ça ne va pas marcher »). Un besoin qui s'appuie sur un
 * outil du client (son agenda) ne se conseille pas sans savoir lequel : celui-ci prévient-il une adresse, sur quelle
 * offre, posé où, avec le numéro de portable ou non, l'heure sous quelle forme. La consigne du CSM porte cette table, et
 * le CSM la lit avant de proposer un niveau.
 *
 * 🔴 CHAQUE LIGNE EST VÉRIFIÉE À LA SOURCE, ET DATÉE : un éditeur change ses offres (Calendly a ouvert ses webhooks à
 * l'offre gratuite le 2026-11-06, quand sa propre aide et celle de Make disaient encore le contraire). Ce qu'aucune page
 * officielle ne dit est écrit « non vérifié », jamais deviné ; le CSM le constate sur l'appel réel de la réservation
 * d'essai (`get_incoming_webhook`). Les noms d'écrans, d'offres et de déclencheurs sont ceux des éditeurs, tels quels.
 * `tests/csm-catalogue.test.ts` garde la forme de chaque ligne.
 *
 * Notre côté, qui décide de la voie : le webhook entrant reçoit un POST au corps JSON, ne répond à aucune validation, ne
 * relit aucune API, ne lit pas un corps en formulaire, peut exiger un secret dans l'en-tête X-Webhook-Secret, et range le
 * contact par son numéro de portable (`src/http/webhook-entrant.ts`).
 */

/** Ce que l'outil tient chez le client. Les agendas d'abord ; les formulaires, les CRM et les boutiques ensuite. */
export const FAMILLES_OUTIL = ['agenda'] as const;
export type FamilleOutil = (typeof FAMILLES_OUTIL)[number];

/** Le mot qui nomme la famille dans une phrase (« demandez quel agenda… »), et son pluriel, le titre de sa section. */
export const MOT_DE_LA_FAMILLE = { agenda: 'agenda' } as const satisfies Record<FamilleOutil, string>;
export const PLURIEL_DE_LA_FAMILLE = { agenda: 'agendas' } as const satisfies Record<FamilleOutil, string>;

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
  /** L'heure du rendez-vous, telle qu'elle arrive. */
  heure: string;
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
    heure: 'En heure universelle, à la microseconde (« scheduled_event.start_time ») : 2026-12-07T13:00:00.000000Z.',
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
    heure: 'En heure universelle (« startTime ») : 2024-01-01T10:00:00Z.',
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
    heure: 'Selon la passerelle : à relire sur l’appel réel.',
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
    heure: 'Par Power Automate, prendre « startWithTimeZone », avec son décalage (2017-08-29T04:00:00.0000000+00:00), '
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
    heure: '« StartTime », dans un format que Microsoft ne documente pas, avec « CustomerTimeZone » : à relire sur '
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
    heure: 'Avec un décalage sans deux-points dans son API (2013-06-17T10:15:00-0700) ; par une passerelle, à relire sur '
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
    prevenir: 'Par un workflow de contacts déclenché par « Meeting booked », avec l’action « Send a webhook » (« Data '
      + 'ops ») : seulement avec Data Hub Professional ou Enterprise. Le corps : les propriétés du contact, ou un corps '
      + 'choisi (« Customize request body »).',
    secret: 'Oui : « Authentication type » « API key », posée en « Request header » sous le nom X-Webhook-Secret.',
    telephone: 'La propriété « Phone number », ajoutée au formulaire de la page de réservation (« + Contact property »), '
      + 'cochée « Required ».',
    heure: 'L’heure de la réunion n’est pas une propriété du contact : qu’elle arrive dans le corps n’est pas vérifié. '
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
    heure: '« start_time », dans le fuseau du client, format non vérifié, avec « customer_booking_time_zone ».',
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
    heure: 'Sans objet.',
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
    heure: 'Sans objet.',
    passerelles: 'Aucune.',
    pieges: [],
    sources: [lue('https://info.planity.com/tarifs')],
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
