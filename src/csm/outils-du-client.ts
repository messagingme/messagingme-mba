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
 * Notre côté, qui décide de la voie : le webhook entrant reçoit un POST au corps JSON ou en formulaire (depuis le
 * 2026-12-04, `lireFormulaire` ; pas un multipart), ne répond à aucune validation, ne relit aucune API, peut exiger un
 * secret dans l'en-tête X-Webhook-Secret, et range le contact par son numéro de portable, un numéro sans indicatif étant
 * lu comme français (`src/http/webhook-entrant.ts`, `normalizePhone(…, 'FR')`).
 *
 * L'autre sens, depuis le 2026-12-04 (demande de Julien : « que le bot soit au courant », son CRM compris) : l'agent IA
 * lit et écrit chez l'outil pendant la conversation, par notre connecteur d'API (Tools > Connecteurs API). Le bloc `api`
 * d'une ligne dit le mode de notre connecteur qui lui convient, ou `aucun` (alors une passerelle qui répond, ou notre
 * intégration native), comment retrouver le client par son numéro, ce qui se lit et ce qui s'écrit. Il est obligatoire
 * pour un CRM, permis ailleurs (un logiciel de devis qui tient aussi les clients).
 */

/** Ce que l'outil tient chez le client : son agenda, ses formulaires, ses devis, sa boutique en ligne, ses clients. */
export const FAMILLES_OUTIL = ['agenda', 'formulaire', 'devis', 'boutique', 'crm'] as const;
export type FamilleOutil = (typeof FAMILLES_OUTIL)[number];

/** La famille dans une phrase, avec son possessif (« son agenda », « sa boutique »), et son pluriel, le titre de sa section. */
export const MOT_DE_LA_FAMILLE = {
  agenda: 'son agenda', formulaire: 'son formulaire', devis: 'son logiciel de devis', boutique: 'sa boutique en ligne',
  crm: 'son CRM',
} as const satisfies Record<FamilleOutil, string>;
export const PLURIEL_DE_LA_FAMILLE = {
  agenda: 'agendas', formulaire: 'formulaires', devis: 'logiciels de devis', boutique: 'boutiques en ligne', crm: 'CRM',
} as const satisfies Record<FamilleOutil, string>;
/** Ce qui arrive à ranger, selon la famille : le libellé de sa ligne dans la consigne. */
export const LIBELLE_DES_DONNEES = {
  agenda: 'L’heure', formulaire: 'Les réponses', devis: 'Le devis', boutique: 'Le panier et la commande',
  crm: 'Ce que son webhook envoie',
} as const satisfies Record<FamilleOutil, string>;

/**
 * Comment l'outil prévient notre webhook : `direct`, de lui-même ; `passerelle`, par Make, n8n, Zapier ou Power Automate,
 * que la personne monte ; `aucune`, pas du tout (le lien sous un bouton, ou un formulaire, restent possibles).
 */
export const VOIES = ['direct', 'passerelle', 'aucune'] as const;
export type Voie = (typeof VOIES)[number];

/**
 * Les modes de notre connecteur d'API (`create_connector_system`), sous leur libellé de la console : « Jeton (Bearer) »,
 * « En-tête nommé », « Identifiant et mot de passe (OAuth) », « Client et secret (OAuth) » (depuis le 2026-12-04, plan
 * `2026-12-04-connecteur-oauth-client.md`). `aucun` : aucun ne convient ; l'agent passe alors par une passerelle qui
 * répond (`Passerelle.repondre`), ou par notre intégration native quand l'offre l'inclut.
 */
export const MODES_API = ['bearer', 'header', 'oauth_password', 'oauth_client', 'aucun'] as const;
export type ModeApi = (typeof MODES_API)[number];

/**
 * Ce que l'agent IA fait chez l'outil pendant une conversation, par notre connecteur d'API : retrouver le client par son
 * numéro, lire ce que l'outil sait de lui, y écrire. Vérifié à la source, comme le reste de la ligne.
 */
export interface ApiDuClient {
  mode: ModeApi;
  /** Sur quelle offre, la clé créée où (l'écran exact), l'en-tête qui la porte, ses plafonds. */
  acces: string;
  /** Retrouver le client par son numéro : la requête, et la forme du numéro qu'elle attend. */
  recherche: string;
  /** Ce que l'agent peut lire de plus : ses affaires, ses notes, ses factures. */
  lecture: string;
  /** Ce qu'il peut écrire : une note de la conversation, une affaire, le contact. */
  ecriture: string;
}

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
  /** Ce que l'agent IA y lit et y écrit par notre connecteur d'API : obligatoire pour un CRM, permis ailleurs. */
  api?: ApiDuClient;
  sources: readonly [Source, ...Source[]];
}

/** Une passerelle : ce qu'elle demande pour envoyer à notre webhook un POST, en JSON ou en formulaire, avec le secret d'en-tête. */
export interface Passerelle {
  id: string;
  nom: string;
  envoyer: string;
  /** Le délai entre la réservation et l'appel, quand il compte. */
  delai: string;
  /**
   * Pour servir d'API à l'agent IA, quand l'outil n'en a pas une que notre connecteur sait appeler : recevoir son appel,
   * interroger l'outil, lui répondre, dans les quelques secondes que notre connecteur attend (`timeout_ms` de l'outil).
   */
  repondre?: string;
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
    prevenir: 'Quand l’offre de l’espace l’inclut (le niveau qui s’en sert dit laquelle), par notre intégration native (Tools > Intégrations > '
      + 'Calendly, depuis le 2026-12-04 ; un compte Calendly GRATUIT suffit, dites-le d’emblée). La personne crée un jeton '
      + 'personnel dans Calendly (menu de son profil > Developer > onglet Personal access tokens > « Create personal '
      + 'access token » ; à l’étape « Portées du jeton », elle garde cochés Planification, Gestion des utilisateurs et '
      + 'Webhooks) et le colle dans la console, jamais dans la conversation ; les rendez-vous pris par le lien '
      + 'envoyé dans un bouton de Messaging Me remontent sur la fiche (RDV pris, date, conseiller) et déclenchent les '
      + 'automations « RDV pris », « déplacé », « annulé », sans webhook à poser. Sinon, de lui-même, sur toutes les '
      + 'offres de Calendly, Free comprise, depuis le 2026-11-06 : une réservation, une annulation, '
      + 'en JSON avec le détail. Le webhook ne se pose depuis aucun écran : il se crée par l’API de Calendly, avec un '
      + 'jeton personnel du client (ses outils de développeur, onglet « Personal access tokens »). Le plus simple est '
      + 'une passerelle, qui le crée pour lui ; sinon une commande que vous préparez et que la personne lance avec son '
      + 'jeton, qui ne passe jamais par la conversation.',
    secret: 'Non : Calendly signe ses appels (« Calendly-Webhook-Signature ») sans poser d’en-tête à soi. En direct, le '
      + 'webhook reste sans secret, et qui connaît son adresse peut faire partir des confirmations : dites-le, et '
      + 'proposez une passerelle à qui veut le secret.',
    telephone: 'Avec notre intégration, inutile : le lien envoyé porte le contact. Sinon, pas d’office. Une question '
      + 'd’invité de type « Phone number », ajoutée au formulaire de réservation (toutes '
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
      'Avec notre intégration, seul un rendez-vous pris par un lien parti d’un bouton de Messaging Me se rattache à un '
        + 'contact : un lien partagé autrement est compté sur la carte, ignoré.',
    ],
    sources: [
      lue('https://community.calendly.com/developer-faq-62/scheduling-api-post-invitees-and-webhooks-now-available-on-the-free-plan-6162'),
      lue('https://developer.calendly.com/receive-data-from-scheduled-events-in-real-time-with-webhook-subscriptions'),
      lue('https://developer.calendly.com/openapi/calendly-api.yaml'),
      lue('https://developer.calendly.com/docs/api-guides/see-how-webhook-payloads-change-when-invitees-reschedule-events'),
      lue('https://developer.calendly.com/docs/webhooks/overview'),
      lue('https://app.messagingme.fr/aide/brancher-calendly/'),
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
      + 'Google), ce que notre webhook ne fait pas. Par une passerelle qui lit l’agenda (essai réel par Make, le '
      + '2026-12-16) : une réservation arrive comme un événement au statut « confirmed », une annulation comme le même '
      + 'événement au statut « cancelled », avec sa date et sa description à l’essai (Google ne garantit que '
      + 'l’identifiant d’un événement supprimé : relire la première vraie annulation).',
    secret: 'Par la passerelle, qui pose l’en-tête.',
    telephone: 'Ajouter au formulaire de réservation l’élément « Numéro de téléphone » (« Add an item »), obligatoire '
      + 'et en dernier élément. Il n’a pas de champ à lui : c’est la dernière ligne de la description de l’événement '
      + '(« Réservé par », le nom, l’e-mail, le téléphone) tant qu’aucune question ne le suit, tel que le client l’a tapé. La passerelle le tire par une formule (Make : '
      + '`{{last(split(1.description; newline))}}`) ; notre webhook le remet au format international, la France par '
      + 'défaut, donc un numéro étranger tapé sans indicatif serait lu comme français.',
    donnees: 'Par Make : « Start » puis « Date Time », en heure universelle (« Original Start Time » est vide hors des '
      + 'répétitions), « Status » (confirmed ou cancelled) et « Event ID ». Le nom est la deuxième ligne de la '
      + 'description, l’e-mail la troisième ; le premier participant est l’organisateur, pas le client.',
    passerelles: 'Make (« Watch Events », « By Updated Date », « Show deleted events » à Yes : essai réel le '
      + '2026-12-16), n8n (« Google Calendar Trigger » : « Event Created », « Event Cancelled »), Zapier (« New Event », '
      + '« Event Cancelled »), Power Automate (« When an event is added to a calendar »).',
    pieges: [
      'Un report par le client est une nouvelle réservation : son mail n’offre que « Annuler ou réserver un autre '
        + 'rendez-vous », et l’ancien rendez-vous reste dans l’agenda tant qu’il ne l’annule pas.',
      'Make lit tout l’agenda : sans filtre, un événement noté à la main dont la description finit par un numéro de '
        + 'portable reçoit la confirmation puis le rappel, et chaque événement coûte un crédit. Poser un filtre entre les '
        + 'deux modules : la description contient « Réservé par ».',
      'Une passerelle lit l’agenda à intervalle, et l’appel attend la lecture suivante. Chez Make, chaque lecture coûte '
        + 'un crédit, même à vide : toutes les 15 minutes dépasse les 1 000 crédits du gratuit, toutes les heures tient '
        + 'dedans.',
      'Un compte personnel ou Business Starter n’a qu’une page de réservation ; les offres Frontline, Essentials et '
        + 'les anciennes offres de Workspace n’en créent pas.',
    ],
    sources: [
      lue('https://developers.google.com/workspace/calendar/api/guides/push'),
      lue('https://support.google.com/calendar/answer/10729749?hl=en'),
      lue('https://support.google.com/calendar/answer/16287038?hl=en'),
      { url: 'https://www.make.com/en/pricing', lue: '2026-12-16' },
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
    prevenir: 'Il prévient une adresse (« Integrations », réglage Webhook), mais avec des identifiants seulement, à '
      + 'relire par son API, que notre webhook ne relit pas : ni le portable ni l’heure n’y sont. Par une passerelle.',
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
    prevenir: 'Quand l’offre de l’espace inclut notre application HubSpot, sans webhook : elle ajoute aux workflows de '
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
    voie: 'direct',
    prevenir: 'De lui-même, par son action « Webhook » (« Actions After Submit » du widget Form, offre Advanced Solo au '
      + 'moins, pas Essential) : un corps qu’aucune page officielle ne décrit, observé en formulaire, que notre webhook '
      + 'lit depuis le 2026-12-04. À constater sur la réponse d’essai.',
    secret: 'Non : aucun en-tête à soi. En direct, sans secret ; avec le secret, une passerelle.',
    telephone: 'Le champ « Tel », à cocher « Required », tel que tapé.',
    donnees: 'Observées rangées par libellé de champ, avec « form_id » et « form_name » : à relire sur la réponse d’essai.',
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
    prevenir: 'Quand l’offre de l’espace inclut notre application HubSpot, sans webhook : un workflow de contacts déclenché par la soumission '
      + 'du formulaire appelle l’action « Lancer un scénario Messaging Me » de notre application HubSpot. Sinon, '
      + 'l’action « Envoyer un webhook » (« Opérations de données ») du workflow, seulement avec Data Hub Pro ou '
      + 'Enterprise ; le corps : les propriétés de la fiche contact, ou « Personnaliser le corps de la demande ».',
    secret: 'Par l’action « Envoyer un webhook » : type d’authentification « clé d’API », placée en « En-tête de '
      + 'demande » ; que le nom X-Webhook-Secret y soit libre n’est pas vérifié, à constater au premier essai.',
    telephone: 'Le champ « Phone number » prend l’indicatif du pays du visiteur ; la validation du format international '
      + '(+33…) se règle sur la propriété.',
    donnees: 'Un objet plat, aux propriétés du contact choisies.',
    passerelles: 'Sans Data Hub Pro ni notre application HubSpot : Make (« Watch Submissions for a Form »), Zapier (« New Form '
      + 'Submission ») ; n8n n’a pas d’événement de formulaire HubSpot.',
    pieges: ['HubSpot réessaie pendant trois jours, jamais sur une erreur 4XX sauf 429.'],
    sources: [
      lue('https://knowledge.hubspot.com/fr/workflows/how-do-i-use-webhooks-with-hubspot-workflows'),
      lue('https://knowledge.hubspot.com/forms/edit-form-fields'),
      lue('https://knowledge.hubspot.com/properties/phone-number-property-validation'),
    ],
  },
  {
    id: 'axonaut',
    nom: 'Axonaut',
    famille: 'devis',
    voie: 'passerelle',
    prevenir: 'Il prévient une adresse (« Settings », « API », « Webhooks », « Add an app », « Callback URL », « Subscribed '
      + 'topics »), à la création d’un devis et à la réponse du client ; l’API est comprise dans les formules TPE et PME. '
      + 'Mais le devis ne porte pas le portable du client : une passerelle relit sa fiche, puis appelle notre webhook.',
    secret: 'Non documenté : par la passerelle.',
    telephone: 'Sur la fiche de l’employé du client (« cellphone_number »), tel que saisi (0605040302), pas sur le devis.',
    donnees: 'Son statut (« accepted », « refused », « pending »), sa date d’envoi, ses montants et le lien de son portail '
      + 'client (« customer_portal_url ») se relisent par l’API ; ce que porte l’appel du webhook n’est pas vérifié.',
    passerelles: 'Make (« Watch Created Quotations », instantané, puis la lecture de l’employé), Zapier (« New '
      + 'Quotation »).',
    pieges: [
      'Modifier un devis remet à zéro son envoi et sa signature : un même devis peut repartir.',
      'Accepter un devis crée une commande.',
    ],
    sources: [
      lue('https://axonaut.com/api/v2/doc.json'),
      lue('https://doc.ibexa.co/projects/connect/en/latest/apps/axonaut/'),
      lue('https://axonaut.com/content/prix'),
      lue('https://support.axonaut.com/connectez-axonaut/axonaut-zapier-connectez-vos-meilleurs-logiciels/'),
    ],
    api: {
      mode: 'header',
      acces: 'Compris dans toutes les formules : « la clé à molette en haut à droite », puis « API » ; l’en-tête '
        + 'userApiKey.',
      recherche: 'GET /api/v2/employees?phone=<texte>, une recherche par morceau du texte saisi : un numéro noté '
        + '« 06 12 34 56 78 » ne contient ni 0612345678 ni 33612345678 ; à constater sur un vrai client.',
      lecture: 'Par société : ses factures, opportunités, événements et devis (GET /api/v2/companies/{companyId}/invoices, '
        + '/opportunities, /events, /quotations).',
      ecriture: 'Un événement (POST /api/v2/events, nature 1 réunion, 3 appel, 5 SMS, 6 note), une opportunité, une '
        + 'tâche, l’employé (PATCH /api/v2/employees/{employeeId}).',
    },
  },
  {
    id: 'sellsy',
    nom: 'Sellsy',
    famille: 'devis',
    voie: 'passerelle',
    prevenir: 'Il prévient une adresse (« Menu », « Réglages », « Portail développeurs », « Webhooks », administrateurs '
      + 'seulement), sur des événements dont ceux des devis, en formulaire par défaut, que notre webhook lit depuis le '
      + '2026-12-04 ; mais le portable du contact n’y est pas vérifié. Par une passerelle, qui relit le contact, tant que '
      + 'l’appel d’essai ne montre pas le portable.',
    secret: 'Non : aucun en-tête à soi (il signe par « X-Webhook-Signature »).',
    telephone: 'Non vérifié : la passerelle le relit sur la fiche du contact.',
    donnees: 'Non vérifié, lien public du devis compris : à lire sur l’appel d’essai.',
    passerelles: 'Ni Make ni Zapier n’ont de déclencheur de devis Sellsy : son webhook vers Make (« Custom webhook »), '
      + 'Zapier (« Catch Hook ») ou n8n (« Webhook »), qui relit le contact.',
    pieges: ['Sellsy n’attend pas de réponse et ne rejoue pas un appel perdu.'],
    sources: [
      lue('https://help.sellsy.com/fr/articles/5876622-webhooks'),
      lue('https://docs.sellsy.com/api/v2/changelog.html'),
      lue('https://apps.make.com/sellsy'),
      lue('https://docs.sellsy.com/api/v2/'),
    ],
    api: {
      mode: 'oauth_client',
      acces: 'Un client « Personal », créé depuis https://www.sellsy.fr/developer/api-v2 (les clients « Private » et '
        + '« Public » exigent une redirection, que notre connecteur ne fait pas) ; l’adresse du jeton '
        + 'https://login.sellsy.com/oauth2/access-tokens. Sa doc envoie le secret dans un corps JSON, notre connecteur en '
        + 'en-tête Basic, la norme : à constater sur l’épreuve, sinon une passerelle qui répond.',
      recherche: 'POST /v2/contacts/search, filtres « mobile_number » ou « phone_number » (+33…) ; les particuliers, POST '
        + '/v2/individuals/search : filtres non vérifiés.',
      lecture: 'Opportunités, factures, commentaires (POST /v2/opportunities/search, POST /v2/invoices/search, GET '
        + '/v2/comments) ; le filtre par contact : non vérifié.',
      ecriture: 'Un commentaire (POST /v2/comments, « description » et « related »), une opportunité, une tâche, un '
        + 'rendez-vous (POST /v2/calendar-events).',
    },
  },
  {
    id: 'pennylane',
    nom: 'Pennylane',
    famille: 'devis',
    voie: 'passerelle',
    prevenir: 'Pas pour un devis : ses webhooks (en bêta, par l’API seulement, abonnement Essentiel ou plus) n’ont aucun '
      + 'événement de devis. Par une passerelle, à la création du devis ; son acceptation ne se lit qu’en le relisant.',
    secret: 'Par la passerelle.',
    telephone: 'Non : le devis ne porte que l’identifiant du client, et la passerelle relit sa fiche.',
    donnees: 'Son statut (« pending », « accepted », « denied », « invoiced », « expired ») se relit par l’API ; le lien de '
      + 'son fichier expire en 30 minutes : il ne part pas dans un message.',
    passerelles: 'Zapier (« New Quote V2 »), n8n (« Schedule Trigger » et « HTTP Request » sur le journal des devis), '
      + 'Make (aucun déclencheur : « List all Quotes », planifié).',
    pieges: [],
    sources: [
      lue('https://pennylane.readme.io/docs/webhooks'),
      lue('https://pennylane.readme.io/reference/getquote'),
      lue('https://zapier.com/apps/pennylane/integrations'),
    ],
  },
  {
    id: 'quickbooks',
    nom: 'QuickBooks Online',
    famille: 'devis',
    voie: 'passerelle',
    prevenir: 'Par une application de développeur Intuit seulement (aucun écran dans QuickBooks), avec un identifiant à '
      + 'relire par l’API : notre webhook ne s’en sert pas. Par une passerelle.',
    secret: 'Par la passerelle.',
    telephone: 'Non relevé sur le devis (le client et son e-mail) : la passerelle relit sa fiche.',
    donnees: 'Le statut du devis (« TxnStatus » : Accepted, Rejected, Pending…), relu par la passerelle.',
    passerelles: 'Zapier (« New Estimate », « Estimate Emailed », « Updated Estimate » filtré sur le statut), n8n (le nœud '
      + 'QuickBooks Online, interrogé).',
    pieges: [],
    sources: [
      lue('https://static.developer.intuit.com/output_html/qbo/docs/develop/webhooks/configure-webhooks.html'),
      lue('https://zapier.com/apps/quickbooks/integrations'),
    ],
  },
  {
    id: 'obat',
    nom: 'Obat',
    famille: 'devis',
    voie: 'aucune',
    prevenir: 'Ni webhook, ni API publique, ni passerelle : la relance se programme à la main, la date du devis notée sur '
      + 'la fiche du client.',
    secret: 'Sans objet.',
    telephone: 'Sans objet.',
    donnees: 'Sans objet.',
    passerelles: 'Aucune.',
    pieges: [],
    sources: [lue('https://www.obat.fr/devis-factures/'), lue('https://www.obat.fr/signature-electronique/')],
  },
  {
    id: 'tolteck',
    nom: 'Tolteck',
    famille: 'devis',
    voie: 'aucune',
    prevenir: 'Ni webhook, ni API, ni passerelle : la relance se programme à la main, la date du devis notée sur la fiche '
      + 'du client.',
    secret: 'Sans objet.',
    telephone: 'Sans objet.',
    donnees: 'Sans objet.',
    passerelles: 'Aucune.',
    pieges: [],
    sources: [lue('https://help.tolteck.com/en/collections/356953-how-to-use-tolteck')],
  },
  {
    id: 'batappli',
    nom: 'Batappli',
    famille: 'devis',
    voie: 'aucune',
    prevenir: 'Ni webhook, ni API, ni passerelle (ses devis se partagent par e-mail ou par lien) : la relance se programme '
      + 'à la main, la date du devis notée sur la fiche du client.',
    secret: 'Sans objet.',
    telephone: 'Sans objet.',
    donnees: 'Sans objet.',
    passerelles: 'Aucune.',
    pieges: [],
    sources: [lue('https://www.batappli.fr/questions-frequentes-faq')],
  },
  {
    id: 'shopify',
    nom: 'Shopify',
    famille: 'boutique',
    voie: 'direct',
    prevenir: 'Branché par Messaging Me lui-même, sans webhook à poser : l’application de la boutique, que la compétence '
      + '`shopify` installe, remonte les paniers abandonnés et les commandes.',
    secret: 'Sans objet : c’est notre propre branchement.',
    telephone: 'Celui que le client a donné à la boutique.',
    donnees: 'La compétence `shopify` règle la relance du panier et les messages de commande.',
    passerelles: 'Aucune.',
    pieges: [],
    sources: [lue('https://app.messagingme.fr/shopify/console/')],
  },
  {
    id: 'woocommerce',
    nom: 'WooCommerce',
    famille: 'boutique',
    voie: 'direct',
    prevenir: 'Branché par Messaging Me lui-même depuis le 2026-12-06 : la compétence `woocommerce`, ou Tools > '
      + 'Intégrations > WooCommerce, ouvre l’écran « Approuver » de WordPress, sans extension ni clé à copier ; « Commande '
      + 'payée » et « Commande expédiée » se règlent dans Scénario > Automation > WooCommerce. Pour un autre usage, ses '
      + 'commandes partent aussi en webhook (« WooCommerce », « Settings », « Advanced », '
      + '« Webhooks » : « Name », « Status », « Topic », « Delivery URL », « Secret »), en JSON complet, et son appel '
      + 'd’essai à l’activation, en formulaire, est lu depuis le 2026-12-04. Le panier abandonné n’a aucun webhook dans '
      + 'WooCommerce : l’extension gratuite « Cart Abandonment Recovery » (CartFlows) en envoie un, en formulaire, avec le '
      + 'téléphone et le lien du panier (« WooCommerce », « Cart Abandonment », « Integrations », « Webhook », « Enable '
      + 'Webhook »).',
    secret: 'Non : ni l’écran de WooCommerce ni CartFlows ne posent d’en-tête à soi. En direct, sans secret ; avec le '
      + 'secret, une passerelle.',
    telephone: '« billing.phone » de la commande, tel que saisi ; chez CartFlows, « phone_number », seulement si le client '
      + 'l’a tapé au paiement.',
    donnees: 'La commande : son statut (« processing » ou « completed » pour une commande payée) et son lien de paiement '
      + '(« payment_url ») ; le panier de CartFlows : son lien de reprise (« checkout_url »), son total, ses produits.',
    passerelles: 'Pour le secret seulement. Commande : Make (« New Event », instantané, ou « Watch Orders »), n8n '
      + '(« WooCommerce Trigger »), Zapier (« Order », avec l’extension payante « WooCommerce Zapier »). Panier : le '
      + 'webhook de CartFlows vers Make (« Custom webhook ») ou n8n (« Webhook »).',
    pieges: [
      'Une commande créée l’est avant le paiement (statut « pending ») : une commande payée se lit à son statut.',
      'CartFlows compte un panier abandonné au bout de 10 minutes au moins, et peut envoyer deux fois la commande finie.',
      'Le webhook de WooCommerce se désactive après cinq échecs de suite.',
    ],
    sources: [
      lue('https://woocommerce.com/document/webhooks/'),
      lue('https://wordpress.org/plugins/woo-cart-abandonment-recovery/'),
      lue('https://cartflows.com/docs/configuring-cart-abandonment-recovery-settings/'),
      lue('https://woocommerce.com/document/automatewoo/abandoned-cart/'),
    ],
  },
  {
    id: 'prestashop',
    nom: 'PrestaShop',
    famille: 'boutique',
    voie: 'passerelle',
    prevenir: 'Aucun webhook dans PrestaShop : les paniers abandonnés ne se voient que dans « Commandes », « Paniers », et '
      + 'le module communautaire « ps_webhooks » poste ses objets sans téléphone ni abandon. Par une passerelle qui '
      + 'interroge la boutique (sa clé de Webservice) et relit l’adresse du client.',
    secret: 'Par la passerelle.',
    telephone: 'Dans l’adresse du client (« phone », « phone_mobile »), tel que saisi, pas dans la commande.',
    donnees: 'Un panier sans commande se juge abandonné dans la passerelle : PrestaShop ne le dit pas.',
    passerelles: 'Make (« Watch Orders », « Watch Carts »), n8n (« Schedule Trigger » et « HTTP Request » sur le '
      + 'Webservice).',
    pieges: ['Chaque modification d’un panier fait un appel : l’abandon se calcule dans la passerelle.'],
    sources: [
      lue('https://docs.prestashop-project.org/1.7-documentation/user-guide/selling/managing-orders/shopping-carts'),
      lue('https://github.com/prestaalba/ps_webhooks'),
      lue('https://apps.make.com/prestashop'),
    ],
  },
  {
    id: 'wix_boutique',
    nom: 'Wix (boutique)',
    famille: 'boutique',
    voie: 'passerelle',
    prevenir: 'Par une automation Wix (« Automations », « + Create Automation », déclencheur « An order is placed » ou « The '
      + 'Checkout page is abandoned », action « Send HTTP request », « Webhook URL ») ; le type du corps n’est pas '
      + 'documenté : à essayer en direct, sinon une passerelle.',
    secret: 'Aucun en-tête décrit : sans secret, ou par une passerelle.',
    telephone: '« contactDetails.phone » dans le panier abandonné, sans forme imposée ; sa présence dans l’automation n’est '
      + 'pas vérifiée.',
    donnees: 'Le lien de reprise du panier (« checkoutUrl ») existe ; sa présence dans l’automation n’est pas vérifiée.',
    passerelles: 'Zapier (« Checkout abandoned », « Order placed »), Make (« Watch Orders »).',
    pieges: [
      'Un panier compte comme abandonné après une heure sans changement, et seulement si Wix a l’e-mail du client : il '
        + 'n’a pas toujours le téléphone.',
    ],
    sources: [
      lue('https://support.wix.com/en/article/wix-stores-managing-abandoned-carts'),
      lue('https://support.wix.com/en/article/the-new-automation-builder-sending-data-via-webhook'),
      lue('https://zapier.com/apps/wix/integrations'),
    ],
  },
  {
    id: 'hubspot_crm',
    nom: 'HubSpot',
    famille: 'crm',
    voie: 'direct',
    prevenir: 'Par un workflow, action « Send a webhook », sur les offres Data Hub Professional ou Enterprise : un POST au '
      + 'corps JSON, toutes les propriétés de la fiche ou un corps personnalisé ; relances pendant 3 jours, aucune sur '
      + 'un 4XX sauf 429. Notre intégration native existe aussi (Paramètres > Intégrations, volet HubSpot) : son volet dit '
      + 'l’offre qui l’inclut.',
    secret: 'Oui : l’authentification « API key » de l’action se place en « Request header », sous le nom choisi, donc '
      + 'X-Webhook-Secret.',
    telephone: 'Dans « phone » ou « mobilephone », tel que saisi.',
    donnees: 'La fiche en JSON, toutes ses propriétés, ou le corps personnalisé du workflow.',
    passerelles: 'Inutile pour l’API ; pour prévenir sans Data Hub Professional, une passerelle (ses déclencheurs '
      + 'HubSpot : non vérifié).',
    pieges: [
      'Depuis le 2026-10-26, une app privée ne se crée plus : un nouveau client crée une clé de service, et les apps '
        + 'privées qui existent continuent de marcher.',
      'La recherche par téléphone ne garde que l’indicatif régional et le numéro local, sans l’indicatif pays : la forme '
        + 'qui retrouve un mobile français est à constater sur un vrai client.',
      'Une clé de service ne sert pas aux webhooks.',
    ],
    api: {
      mode: 'bearer',
      acces: 'Une clé de service : « Development > Keys > Service keys », « Create service key », puis « Add new scope » '
        + '(crm.objects.contacts.read, et l’écriture seulement si l’agent écrit) et « Create » ; réservé aux super admins '
        + 'et à qui a « Developer tools access ». Sur l’offre gratuite : non vérifié. 100 appels par 10 secondes en Free '
        + 'et Starter, 190 au-delà.',
      recherche: 'POST /crm/objects/2026-09/contacts/search (l’ancien /crm/v3/objects/contacts/search reste servi), sur '
        + '« phone » ou « mobilephone » ; 5 requêtes par seconde.',
      lecture: 'La fiche et ses affaires (GET /crm/v3/objects/contacts/{id}?associations=deals), ses objets liés (GET '
        + '/crm/objects/2026-09/contacts/{id}/associations/{type}), une note (GET /crm/v3/objects/notes/{id}) ; '
        + 'commandes et factures : non vérifié.',
      ecriture: 'Une note (POST /crm/v3/objects/notes, « hs_timestamp » requis, « hs_note_body », associée au contact par '
        + 'le type 202), le contact (PATCH /crm/v3/objects/contacts/{id}).',
    },
    sources: [
      lue('https://developers.hubspot.com/docs/apps/legacy-apps/private-apps/overview'),
      lue('https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/account-service-keys'),
      lue('https://developers.hubspot.com/changelog/service-keys'),
      lue('https://developers.hubspot.com/docs/api-reference/search/guide'),
      lue('https://developers.hubspot.com/docs/api-reference/crm-contacts-v3/guide'),
      lue('https://developers.hubspot.com/docs/api-reference/crm-notes-v3/guide'),
      lue('https://developers.hubspot.com/docs/api-reference/crm-associations-v4/guide'),
      lue('https://knowledge.hubspot.com/workflows/how-do-i-use-webhooks-with-hubspot-workflows'),
    ],
  },
  {
    id: 'salesforce',
    nom: 'Salesforce',
    famille: 'crm',
    voie: 'direct',
    prevenir: 'Par un Flow, action « HTTP Callout », qui appelle une adresse par une Named Credential ; la forme du corps : '
      + 'non vérifié. L’« Outbound Messaging » envoie du SOAP, que notre webhook ne lit pas. Notre intégration native '
      + 'existe aussi (Paramètres > Intégrations, volet Salesforce) : son volet dit l’offre qui l’inclut.',
    secret: 'Oui, par la Named Credential (protocole « Custom ») : un en-tête à soi, donc X-Webhook-Secret.',
    telephone: 'Dans les champs téléphone du contact ou du prospect (MobilePhone, Phone), tels que saisis.',
    donnees: 'Ce que le Flow met dans son appel.',
    passerelles: 'Make, app Salesforce : « Search records (SOQL) », « Search records (SOSL) », « Get a record », « Create '
      + 'a record », « Update a record », « Make an API Call », avec la connexion « Salesforce » ou « Salesforce (client '
      + 'credentials) ».',
    pieges: [
      'L’API n’est comprise qu’en Enterprise, Unlimited, Developer et Performance ; en Professional, c’est une option '
        + 'payante (« Web Services API ») ; jamais en Group ni en Essentials. Starter Suite et Pro Suite : non vérifié.',
      'Son flux par identifiant et mot de passe exige un client_secret, que ce mode n’envoie pas, et Salesforce le '
        + 'retire le 2027-02-20 : le client et son secret, jamais l’identifiant et le mot de passe.',
    ],
    api: {
      mode: 'oauth_client',
      acces: 'Une External Client App avec le flux « client credentials » activé et un utilisateur d’intégration (l’app '
        + 'agit en son nom) ; l’adresse du jeton https://<My Domain>.my.salesforce.com/services/oauth2/token (jamais '
        + 'login.salesforce.com) ; aucun scope (Salesforce le refuse : les droits se donnent à l’app). Le jeton ne dit pas '
        + 'sa durée : il se redemande souvent. Ou notre intégration native, sur l’offre qui l’inclut.',
      recherche: 'GET /services/data/v68.0/parameterizedSearch/?q=<numéro>&in=PHONE&sobject=Contact&sobject=Lead, ou en '
        + 'SOSL « FIND {…} IN PHONE FIELDS » ; le rapprochement de +33 et de 06 : non vérifié.',
      lecture: 'Par SOQL (GET /services/data/v68.0/query?q=…), 2 000 lignes par lot ; les requêtes sur Opportunity, Task '
        + 'et Event : non vérifié.',
      ecriture: 'POST /services/data/v68.0/sobjects/<Objet>/, PATCH /services/data/v68.0/sobjects/<Objet>/<id>.',
    },
    sources: [
      lue('https://help.salesforce.com/s/articleView?id=000385436&type=1'),
      lue('https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_username_password_flow.htm&type=5'),
      lue('https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_flows.htm&type=5'),
      lue('https://help.salesforce.com/s/articleView?id=005461287&type=1'),
      lue('https://developer.salesforce.com/docs/platform/api-rest/guide/resources-search-parameterized-get.html'),
      lue('https://developer.salesforce.com/docs/platform/api-rest/guide/resources-query.html'),
      lue('https://developer.salesforce.com/docs/platform/api/guide/sforce-api-om-outboundmessaging-understanding.html'),
      lue('https://help.salesforce.com/s/articleView?id=platform.flow_http_callout_configure.htm&type=5'),
      lue('https://help.salesforce.com/s/articleView?id=xcloud.nc_custom_headers_and_api_keys.htm&type=5'),
      lue('https://apps.make.com/salesforce'),
    ],
  },
  {
    id: 'pipedrive',
    nom: 'Pipedrive',
    famille: 'crm',
    voie: 'direct',
    prevenir: 'De lui-même : « Settings > Tools and apps > Webhooks », ou par l’API (POST /v1/webhooks) ; un POST JSON '
      + 'avec « meta », « data » (l’objet après modification) et « previous ». L’offre requise : non vérifié.',
    secret: 'Non : seule une authentification HTTP Basic, aucun en-tête à soi. Le webhook reste sans secret, ou passe par '
      + 'une passerelle.',
    telephone: 'Dans les téléphones de la personne, tels que saisis.',
    donnees: 'L’objet modifié en JSON (« data »), et son état d’avant (« previous »).',
    passerelles: 'Inutile : son API et ses webhooks suffisent.',
    pieges: [
      'Un webhook est supprimé après 3 jours consécutifs sans livraison réussie : un webhook arrêté chez nous le coupe '
        + 'pour de bon.',
      'Le jeton n’apparaît pas si l’ensemble d’autorisations de l’utilisateur ne le permet pas.',
    ],
    api: {
      mode: 'header',
      acces: 'Sur les offres Lite, Growth, Premium et Ultimate (l’offre gratuite : non vérifié) : le jeton personnel, '
        + '« Paramètres > Préférences personnelles > API », dans l’en-tête x-api-token. Un budget par jour de 30 000 jetons, '
        + 'multiplié selon l’offre (Lite 1, Growth 2, Premium 5, Ultimate 7) et par le nombre de sièges.',
      recherche: 'GET /api/v2/persons/search?term=<numéro>&fields=phone&exact_match=true, 20 jetons par recherche, 10 '
        + 'recherches par 2 secondes ; la forme du numéro attendue : non vérifié.',
      lecture: 'Ses affaires (GET /api/v2/deals?person_id=), ses activités (GET /api/v2/activities?person_id=), ses notes '
        + '(GET /api/v1/notes?person_id=).',
      ecriture: 'Une note (POST /api/v1/notes, « content » et « person_id »), une affaire (POST /api/v2/deals, « title » '
        + 'et « person_id »), une activité ou un rendez-vous (POST /api/v2/activities), la personne (PATCH '
        + '/api/v2/persons/{id}).',
    },
    sources: [
      lue('https://pipedrive.readme.io/docs/core-api-concepts-authentication'),
      lue('https://support.pipedrive.com/fr/article/how-can-i-find-my-personal-api-key'),
      lue('https://pipedrive.readme.io/docs/core-api-concepts-rate-limiting'),
      lue('https://developers.pipedrive.com/docs/api/v1/Persons'),
      lue('https://developers.pipedrive.com/docs/api/v1/Deals'),
      lue('https://developers.pipedrive.com/docs/api/v1/Notes'),
      lue('https://developers.pipedrive.com/docs/api/v1/Activities'),
      lue('https://pipedrive.readme.io/docs/guide-for-webhooks-v2'),
    ],
  },
  {
    id: 'zoho_crm',
    nom: 'Zoho CRM',
    famille: 'crm',
    voie: 'direct',
    prevenir: 'Par une règle de workflow, action webhook, absente de l’offre Free : un corps JSON ou en formulaire, avec '
      + 'les champs choisis ; au plus 25 000 appels par jour en Standard, 50 000 en Professional.',
    secret: 'Oui : des en-têtes à soi en POST, en valeur fixe, donc X-Webhook-Secret.',
    telephone: 'Dans les champs téléphone de la fiche (Phone, Mobile), tels que saisis, à placer dans le corps du '
      + 'webhook.',
    donnees: 'Les champs de la fiche choisis dans le webhook.',
    passerelles: 'Make, app Zoho CRM : « Search Objects », « Get an Object », « Create an Object », « Update an Object », '
      + '« List Related Record », « Make an API Call » (aucun module de note).',
    pieges: [
      'Son jeton vaut une heure, et l’en-tête qui le porte est « Zoho-oauthtoken », pas « Bearer » : le mot devant le '
        + 'jeton se règle sur le système.',
      'L’offre Free n’a que 5 000 crédits d’API par 24 heures.',
    ],
    api: {
      mode: 'oauth_client',
      acces: 'Sur toutes les éditions, Free comprise : un « Self Client » de la console des développeurs de Zoho ; '
        + 'l’adresse du jeton du centre de données du compte, son soid dedans '
        + '(https://accounts.zoho.eu/oauth/v2/token?soid=ZohoCRM.<identifiant de l’organisation>), un scope exigé '
        + '(ZohoCRM.modules.contacts.READ), et « Zoho-oauthtoken » comme mot devant le jeton. Notre connecteur envoie le '
        + 'secret en en-tête Basic, que Zoho accepte (il ne le lit pas dans le corps : mesuré le 2026-12-04). Jeton d’une '
        + 'heure.',
      recherche: 'GET /crm/v8/Contacts/search?phone=<numéro>, sur tous les champs téléphone, ou criteria=(Mobile:equals:…) '
        + '; la forme exacte : non vérifié.',
      lecture: 'Les listes liées d’une fiche : GET /crm/v8/Contacts/{id}/{liste liée}?fields=… ; leurs noms (affaires, '
        + 'factures) : non vérifié.',
      ecriture: 'Une note : POST /crm/v8/Contacts/{id}/Notes (« Note_Title », « Note_Content ») ; le reste : non vérifié.',
    },
    sources: [
      lue('https://www.zoho.com/crm/developer/docs/api/v8/search-records.html'),
      lue('https://www.zoho.com/crm/developer/docs/api/v8/api-limits.html'),
      lue('https://www.zoho.com/crm/developer/docs/api/v8/client-credentials.html'),
      lue('https://www.zoho.com/crm/developer/docs/api/v8/get-related-records.html'),
      lue('https://www.zoho.com/crm/developer/docs/api/v8/create-notes.html'),
      lue('https://www.zoho.com/crm/developer/docs/api/v8/create-webhook.html'),
      lue('https://www.zoho.com/crm/comparison.html'),
      lue('https://apps.make.com/zohocrm'),
    ],
  },
  {
    id: 'dynamics_365',
    nom: 'Microsoft Dynamics 365',
    famille: 'crm',
    voie: 'direct',
    prevenir: 'Ses webhooks s’enregistrent avec l’outil Plugin Registration, un geste de développeur : un POST JSON, 60 '
      + 'secondes de délai, une seule nouvelle tentative (sur 502, 503 ou 504). Notre intégration native existe aussi '
      + '(Paramètres > Intégrations, volet Dynamics 365) : son volet dit l’offre qui l’inclut.',
    secret: 'Oui : l’authentification « HttpHeader » pose des paires clé et valeur à soi, donc X-Webhook-Secret.',
    telephone: 'Dans mobilephone, telephone1 ou telephone2, du texte libre sans normalisation ; dans le webhook, '
      + 'seulement s’il a changé ou si une image de l’entité le déclare.',
    donnees: 'Les attributs en liste de paires clé et valeur : que notre webhook sache les ranger reste à essayer.',
    passerelles: 'Make, app Microsoft Dynamics 365 CRM : « Search Records », « Get a Record », « Create a Record », '
      + '« Update a Record », « Watch Records », « Make an API Call ».',
    pieges: [
      'L’accès par mot de passe échoue sur un compte soumis à la MFA, un compte personnel ou une fédération AD FS, et '
        + 'Microsoft le déconseille : alors une passerelle.',
      'Le compte qui sert à l’agent consomme une licence payante.',
    ],
    api: {
      mode: 'oauth_password',
      acces: 'Avec les licences Sales Professional, Enterprise ou Premium : une application enregistrée dans Entra ID, '
        + 'client public, permission déléguée « Access Dynamics 365 as organization users » ; l’adresse du jeton '
        + 'https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token, le scope <adresse de '
        + 'l’environnement>/user_impersonation, un compte sans MFA. L’adresse de base : <adresse de '
        + 'l’environnement>/api/data/v9.2/.',
      recherche: 'GET …/contacts?$select=fullname,mobilephone&$filter=mobilephone eq \'%2B33612345678\', le « + » encodé '
        + 'en %2B ; contains, startswith et endswith existent.',
      lecture: 'Une table liée, filtrée par sa colonne de recherche (_<colonne>_value eq <id>) ; les colonnes des '
        + 'opportunités, activités et factures : non vérifié.',
      ecriture: 'Une note (POST …/annotations, « subject », « notetext », « objectid_contact@odata.bind » vers '
        + '/contacts(<id>)), le contact (PATCH …/contacts(<id>)).',
    },
    sources: [
      lue('https://learn.microsoft.com/en-us/power-platform/admin/api-request-limits-allocations'),
      lue('https://learn.microsoft.com/en-us/power-apps/developer/data-platform/authenticate-oauth'),
      lue('https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth-ropc'),
      lue('https://learn.microsoft.com/en-us/power-apps/developer/data-platform/webapi/query/filter-rows'),
      lue('https://learn.microsoft.com/en-us/power-apps/developer/data-platform/reference/entities/contact'),
      lue('https://learn.microsoft.com/en-us/power-apps/developer/data-platform/reference/entities/annotation'),
      lue('https://learn.microsoft.com/en-us/power-apps/developer/data-platform/use-webhooks'),
      lue('https://apps.make.com/microsoft-dynamics-365-crm'),
    ],
  },
  {
    id: 'odoo',
    nom: 'Odoo',
    famille: 'crm',
    voie: 'direct',
    prevenir: 'Par Studio, « Automations », action « Send Webhook Notification » : un POST des champs choisis ; ni le '
      + 'format ni une authentification ne sont décrits. Installer Studio fait passer l’abonnement en offre Custom.',
    secret: 'Non décrit : le webhook reste sans secret.',
    telephone: 'Dans « phone » du contact (res.partner), tel que saisi ; sa recherche, elle, le normalise.',
    donnees: 'Les champs choisis dans l’action.',
    passerelles: 'Make ou n8n passent par la même API, donc la même offre : non vérifié passerelle par passerelle.',
    pieges: [
      'L’API externe n’existe que sur l’offre Custom, ni One App Free ni Standard.',
      'Une clé d’API vit 3 mois au plus, et ne s’affiche qu’une fois : à renouveler avant, sinon l’agent ne lit plus '
        + 'rien.',
      'XML-RPC et JSON-RPC sont retirés en Odoo Online 21.1 (hiver 2027) : seule l’API JSON-2 d’Odoo 19 compte.',
    ],
    api: {
      mode: 'bearer',
      acces: 'En offre Custom, Odoo 19 : « Preferences > Account Security > New API Key » (une description et une durée, '
        + '3 mois au plus) ; l’en-tête Authorization: bearer <clé>, et X-Odoo-Database en en-tête de l’appel si le '
        + 'serveur héberge plusieurs bases.',
      recherche: 'POST /json/2/res.partner/search_read, domaine [["phone_mobile_search","=","+33612345678"]] : Odoo '
        + 'retire espaces, points, tirets et parenthèses, et tient +33 et 0033 pour équivalents ; l’opérateur exact '
        + 'accepté : non vérifié.',
      lecture: 'Ses pistes et opportunités : POST /json/2/crm.lead/search_read, domaine [["partner_id","=",<id>]] ; '
        + 'commandes, factures et activités : non vérifié.',
      ecriture: 'Le contact (POST /json/2/res.partner/write), une piste ou une opportunité (POST /json/2/crm.lead/create, '
        + '« type » lead ou opportunity) ; une note : non vérifié.',
    },
    sources: [
      lue('https://www.odoo.com/documentation/19.0/developer/reference/external_api.html'),
      lue('https://www.odoo.com/pricing-plan'),
      lue('https://raw.githubusercontent.com/odoo/odoo/19.0/addons/phone_validation/models/mail_thread_phone.py'),
      lue('https://raw.githubusercontent.com/odoo/odoo/19.0/addons/crm/models/crm_lead.py'),
      lue('https://raw.githubusercontent.com/odoo/odoo/19.0/odoo/addons/base/models/ir_http.py'),
      lue('https://www.odoo.com/documentation/19.0/applications/studio/automated_actions.html'),
    ],
  },
  {
    id: 'brevo',
    nom: 'Brevo',
    famille: 'crm',
    voie: 'direct',
    prevenir: 'Par l’API (POST /v3/webhooks), sur des événements marketing (contactUpdated, contactDeleted, listAddition, '
      + 'unsubscribed…), aucun du CRM (une affaire) ; la forme du corps : non vérifié.',
    secret: 'Oui : des en-têtes à soi (« headers »), donc X-Webhook-Secret.',
    telephone: 'L’attribut SMS du contact, avec l’indicatif.',
    donnees: 'Le contact et son événement ; la forme : non vérifié.',
    passerelles: 'Inutile : son API et ses webhooks suffisent.',
    pieges: [
      'Brevo autorise d’abord les adresses IP qui l’appellent, puis, après 30 jours sans IP nouvelle, bloque toute IP '
        + 'inconnue (« Settings > Security > Authorized IPs ») : un appel refusé du jour au lendemain se règle là.',
      'Hors contacts, 100 appels par heure sur l’offre de base ; les appels du CRM n’y sont pas listés : non vérifié.',
    ],
    api: {
      mode: 'header',
      acces: 'Sur tous les comptes, Free compris : « SMTP & API », onglet « API keys », « Generate a new API key » ; '
        + 'l’en-tête api-key, l’adresse https://api.brevo.com.',
      recherche: 'GET /v3/contacts/<numéro>?identifierType=phone_id, avec l’indicatif (33612345678, +33612345678 ou '
        + '0033612345678).',
      lecture: 'Ses affaires : GET /v3/crm/deals?filters[linkedContactsIds]=<id> ; notes, tâches, commandes : non '
        + 'vérifié.',
      ecriture: 'Une note (POST /v3/crm/notes, « text » et « contactIds »), une affaire (POST /v3/crm/deals, « name » et '
        + '« linkedContactsIds »), le contact (POST /v3/contacts avec updateEnabled).',
    },
    sources: [
      lue('https://developers.brevo.com/docs/api-key-authentication'),
      lue('https://help.brevo.com/hc/en-us/articles/5740111683858'),
      lue('https://developers.brevo.com/reference/getcontactinfo-1'),
      lue('https://developers.brevo.com/reference/createcontact'),
      lue('https://developers.brevo.com/reference/get_crm-deals'),
      lue('https://developers.brevo.com/reference/post_crm-notes'),
      lue('https://developers.brevo.com/reference/createwebhook'),
      lue('https://developers.brevo.com/docs/api-limits'),
    ],
  },
  {
    id: 'nocrm',
    nom: 'noCRM.io',
    famille: 'crm',
    voie: 'direct',
    prevenir: 'De lui-même, sur Expert et Dream : « Admin Panel > Webhooks », ou POST /api/v2/webhooks ; des événements '
      + 'comme lead.creation et lead.status.changed, avec « id », « event », « data » et une signature dans le corps.',
    secret: 'Non : aucun en-tête à soi (la signature est dans le corps).',
    telephone: 'Sur le lead, tel que saisi ; aucune recherche par téléphone ne le retrouve.',
    donnees: 'Le lead en JSON (« data »).',
    passerelles: 'Inutile pour l’accès.',
    pieges: [
      'Aucune recherche de lead par téléphone : l’agent ne le retrouve que par l’identifiant du lead rangé sur la fiche '
        + '(son webhook l’apporte).',
      'L’offre Starter n’a pas d’API.',
    ],
    api: {
      mode: 'header',
      acces: 'Sur Expert (2 000 requêtes par jour) et Dream : « Admin Panel > API Keys », « Create an API Key » ; l’en-tête '
        + 'X-API-KEY, l’adresse https://<sous-domaine>.nocrm.io/api/v2.',
      recherche: 'Aucune par téléphone : GET /api/v2/leads filtre l’e-mail, le statut, les étiquettes.',
      lecture: 'Un lead : GET /api/v2/leads/{id}.',
      ecriture: 'Un lead (POST /api/v2/leads, « title » et « description »), sa mise à jour (PUT /api/v2/leads/{id}), un '
        + 'commentaire (POST /api/v2/leads/{id}/comments).',
    },
    sources: [
      lue('https://www.nocrm.io/api'),
      lue('https://help.nocrm.io/en/articles/40-direct-integrations-with-api'),
      lue('https://www.nocrm.io/en/pricing'),
    ],
  },
  {
    id: 'monday',
    nom: 'monday sales CRM',
    famille: 'crm',
    voie: 'passerelle',
    prevenir: 'Ses webhooks exigent qu’on renvoie un « challenge » à leur création, ce que notre webhook ne fait pas : par '
      + 'une passerelle.',
    secret: 'Par la passerelle.',
    telephone: 'Dans la colonne téléphone, avec l’indicatif (+12025550169) et un code pays.',
    donnees: 'Ce que la passerelle lit de l’élément.',
    passerelles: 'Make, app monday.com : « Watch Board’s Items » (instantané) ou « Watch Board’s Column Values », puis '
      + 'un module HTTP vers notre webhook.',
    pieges: [
      'Son API est en GraphQL : une seule adresse (POST https://api.monday.com/v2), la requête dans le corps.',
      'Un plafond d’appels par jour selon l’offre : 200 en Free, 1 000 en Standard, 10 000 en Pro, 25 000 en Enterprise.',
    ],
    api: {
      mode: 'header',
      acces: 'Sur toutes les offres : le jeton personnel (photo de profil > « Developers » > « API token » > « Show ») ; '
        + 'l’en-tête Authorization, sans « Bearer » : le mode « En-tête nommé », au nom Authorization.',
      recherche: 'Une requête items_page, « query_params » avec l’opérateur contains_text sur la colonne téléphone.',
      lecture: 'Les notes d’un élément (updates), son activité (timeline_item) ; les affaires liées au contact : non '
        + 'vérifié.',
      ecriture: 'create_item, change_multiple_column_values, une note (create_update), une activité '
        + '(create_timeline_item).',
    },
    sources: [
      lue('https://developer.monday.com/api-reference/docs/authentication'),
      lue('https://developer.monday.com/api-reference/docs/rate-limits'),
      lue('https://developer.monday.com/api-reference/reference/phone'),
      lue('https://developer.monday.com/api-reference/reference/items'),
      lue('https://developer.monday.com/api-reference/reference/updates'),
      lue('https://developer.monday.com/api-reference/reference/webhooks'),
      lue('https://apps.make.com/monday'),
    ],
  },
];

export const PASSERELLES: readonly Passerelle[] = [
  {
    id: 'make',
    nom: 'Make',
    envoyer: 'Le module HTTP « Make a request » : « Authentication type » à No authentication, la méthode POST, '
      + 'X-Webhook-Secret dans « Headers », et le corps en application/x-www-form-urlencoded, chaque champ pris dans le '
      + 'panneau du module précédent (essai réel sur l’offre gratuite, le 2026-12-16 ; le JSON se règle au même endroit). '
      + 'Une valeur à tirer d’un texte se calcule dans son champ par une formule.',
    delai: 'Un scénario planifié lit l’outil à intervalle, toutes les 15 minutes au mieux en offre gratuite, et chaque '
      + 'lecture coûte un crédit, même à vide : toutes les 15 minutes, environ 2 880 crédits par mois, au-delà des 1 000 '
      + 'du gratuit ; toutes les heures, environ 720. Un déclencheur instantané (par webhook, comme celui de Calendly) '
      + 'part tout de suite.',
    repondre: 'Le module « Custom webhook », protégé par sa clé d’API (l’en-tête x-make-apikey : le mode « En-tête '
      + 'nommé » de notre connecteur), puis les modules de l’outil, puis « Webhook response » (« Status », « Body » en '
      + 'JSON, l’en-tête Content-Type à application/json). Make attend 40 secondes, notre connecteur 8 par défaut : le chemin '
      + 'jusqu’à la réponse reste court.',
    sources: [
      lue('https://apps.make.com/http'),
      { url: 'https://make.com/en/help/general/pricing-parameters', lue: '2026-12-16' },
      lue('https://academy-content.make.com/courses/make-basics-modules/05-scheduling-your-scenario/'),
      lue('https://apps.make.com/gateway'),
      lue('https://help.make.com/webhooks'),
    ],
  },
  {
    id: 'n8n',
    nom: 'n8n',
    envoyer: 'Le nœud « HTTP Request », avec « Send Headers » et « Send Body » en JSON, sur toutes les offres, '
      + 'auto-hébergé compris.',
    delai: 'Selon le déclencheur de l’outil.',
    repondre: 'Le nœud « Webhook », « Authentication » en « Header Auth » (le nom et la valeur de l’en-tête : le mode '
      + '« En-tête nommé » de notre connecteur) et « Respond » sur « Using \'Respond to Webhook\' node », puis les nœuds '
      + 'de l’outil, puis « Respond to Webhook ».',
    sources: [
      lue('https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.httprequest/'),
      lue('https://n8n.io/pricing/'),
      lue('https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook'),
      lue('https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.respondtowebhook'),
      lue('https://docs.n8n.io/integrations/builtin/credentials/webhook'),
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
