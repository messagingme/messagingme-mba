import type { Etape } from '../../workflow/recette';
import { CODE_DATE_LISIBLE } from '../date-lisible';
import type { Besoin, Niveau, NomPose } from '../types';

/**
 * Rappeler un rendez-vous pris ailleurs (décision 1 du lot 2) : un agenda en ligne ou un logiciel métier tient le
 * rendez-vous, et le client veut que son contact ne l'oublie pas. La source du rendez-vous le sépare de l'agenda,
 * qui le fait prendre. Premier jet de la livraison 6 (2026-12-03).
 *
 * Le cœur des niveaux 1 et 2 est le même : un champ « date et heure » sur la fiche (`date_rdv`), une automation
 * « avant une date » qui lance le scénario de rappel, un modèle Service à deux réponses rapides, dont la durée de
 * validité reste plus courte que le délai du rappel (un rappel jamais livré n'arrive pas après le rendez-vous). Les
 * niveaux diffèrent par ce qui pose la date (un fichier, le webhook de l'outil), puis par ce que devient la réponse
 * (l'outil du client, son application).
 *
 * Ce que le premier jet a trouvé en lisant le code, et que les niveaux disent :
 * - une variable de modèle rend la valeur brute d'un champ (`src/crm/template.ts`) : une date et heure s'y lirait
 *   « 2026-12-04T10:30 ». Le bloc « Fonction JS » du rappel la met en français (`CODE_DATE_LISIBLE`, demande de Julien
 *   du 2026-12-04), et le message dit « vendredi 4 décembre à 10 h 30 » ; un échec du bloc vide son champ, et le
 *   rappel qui ne part pas va à l'équipe (`si_echec`) ;
 * - une fiche ne porte qu'une date : le rendez-vous reçu en dernier remplace le précédent ;
 * - le webhook écrit des valeurs, il n'en efface aucune (`extraireDuPayload`) : un rendez-vous annulé dans l'outil se
 *   reconnaît à son statut, rangé dans un champ et lu par une condition en tête du rappel ;
 * - le bouton qui allume l'automation se prépare APRÈS le clic qui publie le scénario : sa page relève l'état publié
 *   du scénario, et un scénario publié entre-temps ferait refuser son clic.
 */

/** Les noms que les niveaux posent : la date (et sa forme lisible) et le statut du rendez-vous, puis la réponse du client. */
const DATE_RDV: NomPose = { nom: 'date_rdv', luPar: 'le déclencheur « avant une date » de l’automation de rappel' };
const DATE_LISIBLE: NomPose = {
  nom: 'date_rdv_lisible',
  luPar: 'la variable du modèle de rappel, qui dit le jour et l’heure (« vendredi 4 décembre à 10 h 30 »)',
};
const STATUT_RDV: NomPose = {
  nom: 'statut_rdv',
  luPar: 'la condition en tête du scénario de rappel, qui n’écrit pas à un rendez-vous annulé',
};
const CONFIRME: NomPose = {
  nom: 'rdv_confirme',
  luPar: 'le filtre de la liste des contacts où l’équipe voit qui viendra',
};
const ANNULATION: NomPose = {
  nom: 'rdv_annulation_demandee',
  luPar: 'le filtre de la liste des contacts où l’équipe retrouve les créneaux à reproposer',
};

/**
 * Le modèle de rappel et ses deux réponses : une réponse écrite (« je serai en retard ») et un rappel que WhatsApp n'a
 * pas pu livrer vont à l'équipe.
 */
const MODELE_DE_RAPPEL: Etape = {
  template: {
    nom: 'rappel_rendez_vous',
    langue: 'fr',
    variables: { 1: { attribut: 'name' }, 2: { champ: DATE_LISIBLE.nom } },
  },
  boutons: [
    {
      texte: 'Je confirme',
      suite: {
        action: [{ etiquette: CONFIRME.nom }],
        suite: { message: { texte: 'Merci, c’est noté. À bientôt !' } },
      },
    },
    {
      texte: 'Je dois annuler',
      suite: {
        action: [{ etiquette: ANNULATION.nom }],
        suite: {
          message: {
            texte: 'C’est noté, merci de nous avoir prévenus. Nous revenons vers vous pour un autre créneau.',
          },
          suite: { humain: {} },
        },
      },
    },
  ],
  autre_reponse: { humain: {} },
  si_echec: { humain: {} },
};

/**
 * Le rappel, commun aux niveaux 1 et 2. Les étiquettes d'un rendez-vous précédent tombent d'abord : elles ne disent
 * rien de celui-ci. Puis la date se met en français dans le champ que le modèle lit.
 */
const RAPPEL: Etape = {
  action: [{ retirer_etiquettes: [CONFIRME.nom, ANNULATION.nom] }],
  suite: {
    fonction_js: { code: CODE_DATE_LISIBLE, source: DATE_RDV.nom, champ: DATE_LISIBLE.nom },
    suite: MODELE_DE_RAPPEL,
  },
};

/**
 * Le niveau 2 : un rendez-vous annulé dans l'outil garde sa date sur la fiche (le webhook n'efface rien), son statut
 * l'écarte. La famille n'a pas de suite : le parcours s'arrête sans rien envoyer. `contains` ignore la casse.
 */
const RAPPEL_BRANCHE: Etape = {
  condition: [{
    nom: 'Annulé dans votre outil',
    combiner: 'any',
    clauses: [
      { champ: STATUT_RDV.nom, operateur: 'contains', valeur: 'annul' },
      { champ: STATUT_RDV.nom, operateur: 'contains', valeur: 'cancel' },
    ],
  }],
  sinon: RAPPEL,
};

const NUMERO = { quoi: 'Un numéro WhatsApp connecté et activé', verifiePar: 'get_setup_state' } as const;
// Exporté pour la campagne de bout en bout (`campagne.ts`, parité des deux CSM, lot 4) : le même prérequis, jamais recopié.
export const PAIEMENT = {
  quoi: 'Des modèles qui peuvent partir : un moyen de paiement chez Meta, ou la ligne de crédit et son crédit '
    + 'WhatsApp',
  verifiePar: 'get_setup_state',
} as const;
const FUSEAU = {
  quoi: 'Le fuseau horaire de l’espace, celui de vos rendez-vous : une heure sans fuseau s’y lit',
  verifiePar: 'get_business_hours',
} as const;

/** Ce que le rappel de date ne fait pas, quel que soit ce qui pose la date. */
const LIMITES_DU_RAPPEL = [
  'Une seule date par client : celui qui a deux rendez-vous à venir n’est rappelé que pour le dernier reçu.',
  'Une échéance déjà passée n’envoie rien : un rendez-vous connu après l’heure de son rappel n’en reçoit pas.',
  'Un client qui a répondu STOP ne reçoit plus aucun rappel, et un rappel ne part pas tant que l’équipe tient la '
    + 'conversation du client : il y renonce après un court délai.',
  'Chaque client compte dans la limite de contacts de l’offre : un fichier qui la dépasserait n’entre pas, et un '
    + 'client reçu au-delà n’a ni fiche ni rappel.',
  // Parité des deux CSM, lot 2 : une limite qui ne se dit qu'à l'espace qu'elle concerne (ne rien pousser, décision du
  // 2026-12-16) ; le budget lui-même se répond par la FAQ. Les champs nommés sont ceux que rend `get_message_budget`
  // (`vueBudgetMcp`, `src/mcp/outils-offre.ts`) : `tests/csm-methode.test.ts` les relit sur le vrai outil.
  'À dire seulement si `get_message_budget` montre un budget posé qui s’applique (amount_eur renseigné, et '
    + 'number_billing à card : le numéro payé par carte chez Meta) : un rappel facturé qui dépasserait le budget mensuel '
    + 'des messages WhatsApp ne part pas, jusqu’au 1er du mois suivant ou à un budget relevé.',
] as const;

/** La fin du test des niveaux 1 et 2 : le scénario publié, l'automation allumée, les premiers rappels relus. */
const RELIRE_LES_RAPPELS = ['get_go_live', 'list_automations', 'get_contact_journey', 'list_delivery_errors'] as const;

const SIMPLE: Niveau = {
  titre: 'Simple',
  solution: 'Vous importez le fichier de vos rendez-vous à venir, exporté de votre outil ; avant chacun (la veille, '
    + 'par exemple), le client reçoit un rappel WhatsApp avec deux boutons, « Je confirme » et « Je dois annuler », '
    + 'et une annulation arrive à votre équipe.',
  prerequis: [
    NUMERO, PAIEMENT, FUSEAU,
    {
      quoi: 'Un fichier de votre outil qui porte, pour chaque rendez-vous, le portable du client avec son indicatif, '
        + 'son nom, la date et l’heure',
      verifiePar: 'preview_contacts_import',
    },
  ],
  outils: [
    'list_fields', 'create_field', 'list_templates', 'create_template', 'get_template_status', 'list_tags',
    'create_scenario', 'simulate_scenario', 'preview_contacts_import', 'import_contacts', 'propose_go_live',
    'get_go_live', 'create_automation', 'update_automation',
  ],
  gestesDeLaPersonne: [
    'Exporter de son outil les rendez-vous à venir en fichier CSV (le portable avec son indicatif, le nom, la date '
      + 'et l’heure), le donner au CSM la première fois, puis l’importer chaque semaine dans Contacts, « Rajouter '
      + 'des contacts », ou le redonner au CSM.',
    'Dire si ces clients ont donné leur accord pour des messages marketing : sans cette parole, l’import ne déclare '
      + 'rien, et le rappel, un modèle Service, part quand même.',
    'Cliquer dans la console « Publier les modifications » (le scénario), puis « Allumer l’automation », que le CSM '
      + 'prépare après le premier clic.',
  ],
  auOui: ['publier', 'configuration_automation'],
  test: {
    comment: 'Le modèle approuvé, et en catégorie Service (rangé en Marketing, il ne partirait qu’aux clients '
      + 'd’accord) ; les deux cas types simulés sans rien envoyer, « Je confirme » puis « Je dois annuler ». Si la '
      + 'personne le veut, un rendez-vous d’essai à son propre numéro, fixé quelques minutes au-delà du délai du '
      + 'rappel, le lui fait recevoir peu après l’allumage ; puis les premiers rappels relus.',
    outils: ['list_templates', 'simulate_scenario', 'create_contact', ...RELIRE_LES_RAPPELS],
  },
  limites: [
    'Rien ne bouge entre deux imports : un rendez-vous pris depuis n’a pas de rappel, un rendez-vous déplacé garde '
      + 'l’ancienne date, et un rendez-vous annulé reçoit quand même le sien, sauf si l’on vide sa date sur la '
      + 'fiche du client.',
    'La date s’écrit au format international dans le fichier (2026-12-04 10:30) : 04/12/2026 est refusé, faute de '
      + 'savoir si c’est le 4 décembre ou le 12 avril. Le message la dit en toutes lettres (« vendredi 4 décembre à '
      + '10 h 30 »).',
    ...LIMITES_DU_RAPPEL,
  ],
  fiche: 'declencher-un-scenario-automatiquement',
  recette: { nom: 'Rappel de rendez-vous', entree: RAPPEL },
  etiquettes: [CONFIRME, ANNULATION],
  champs: [DATE_RDV, DATE_LISIBLE],
};

const BRANCHE: Niveau = {
  titre: 'Branché',
  solution: 'Votre agenda en ligne ou votre logiciel prévient Messaging Me de chaque rendez-vous pris, déplacé ou '
    + 'annulé, lui-même ou par Make, n8n ou Zapier : la date arrive seule sur la fiche du client, le même rappel '
    + 'part sans fichier à importer, et un rendez-vous annulé dans l’outil n’en reçoit pas.',
  prerequis: [NUMERO, PAIEMENT, FUSEAU],
  outils: [
    'list_fields', 'create_field', 'list_templates', 'create_template', 'get_template_status', 'list_tags',
    'create_scenario', 'simulate_scenario', 'list_incoming_webhooks', 'create_incoming_webhook',
    'get_incoming_webhook', 'update_incoming_webhook', 'propose_go_live',
    'get_go_live', 'create_automation', 'update_automation',
  ],
  gestesDeLaPersonne: [
    'Coller l’adresse du webhook dans son outil, ou dans Make, n8n ou Zapier entre les deux, pour chaque '
      + 'rendez-vous pris, déplacé ou annulé (méthode POST, corps JSON avec le portable, le nom, la date, l’heure et '
      + 'le statut).',
    'Générer le secret du webhook dans la console (page Webhooks, le webhook, « Générer un secret », sous « Secret '
      + '(facultatif) » ; il ne s’affiche qu’une fois) et le coller dans son outil, dans l’en-tête X-Webhook-Secret, '
      + 'quand l’outil sait en poser un (Make, n8n et Zapier le savent).',
    'Prendre, puis annuler, un rendez-vous d’essai dans son outil : le CSM lit ce que l’outil envoie et range chaque '
      + 'valeur.',
    'Dire si l’outil recueille l’accord marketing de ces clients : le webhook ne le déclare que sur sa parole, et le '
      + 'rappel, un modèle Service, part sans lui.',
    'Cliquer dans la console « Publier les modifications », puis « Allumer l’automation ».',
  ],
  auOui: ['publier', 'configuration_automation'],
  test: {
    comment: 'Les deux cas types simulés, puis un rendez-vous annulé (un statut « annulé » sur la fiche fictive : '
      + 'rien ne part) ; le rendez-vous d’essai relu tel que l’outil l’a envoyé, statut compris ; après les clics, '
      + 'les premiers rappels relus.',
    outils: ['simulate_scenario', 'get_incoming_webhook', ...RELIRE_LES_RAPPELS],
  },
  limites: [
    'Il faut un outil qui prévient une autre application à chaque rendez-vous, lui-même ou par Make, n8n ou '
      + 'Zapier : sinon, c’est le niveau 1.',
    'Un rendez-vous annulé n’est écarté que si l’outil prévient aussi des annulations et dit le statut du '
      + 'rendez-vous à chaque envoi, réservation comprise : le webhook écrit des valeurs sans jamais en effacer, et '
      + 'un statut « annulé » resté sur la fiche bloquerait les rappels suivants de ce client.',
    ...LIMITES_DU_RAPPEL,
  ],
  fiche: 'recevoir-des-donnees-par-webhook',
  recette: { nom: 'Rappel de rendez-vous', entree: RAPPEL_BRANCHE },
  etiquettes: [CONFIRME, ANNULATION],
  champs: [DATE_RDV, DATE_LISIBLE, STATUT_RDV],
};

const RETOUR: Niveau = {
  titre: 'Retour dans l’outil',
  solution: 'Le rappel du niveau 1 ou 2, et la réponse du client repart vers votre outil : quand il confirme ou '
    + 'annule, Messaging Me appelle l’API de votre agenda, ou Make, n8n ou Zapier qui la relaie, et le rendez-vous '
    + 'y est marqué confirmé ou libéré, sans ressaisie.',
  prerequis: [{
    quoi: 'Le rappel déjà en ligne : le scénario de rappel publié et son automation allumée',
    verifiePar: 'list_automations',
  }],
  outils: [
    'list_connector_systems', 'create_connector_system', 'update_connector_system', 'list_connector_calls', 'create_connector_call',
    'get_scenario', 'update_scenario', 'simulate_scenario', 'propose_go_live', 'get_go_live',
  ],
  gestesDeLaPersonne: [
    'Avec l’API de son outil : y créer une clé, la coller dans la console (Tools > Connecteurs API), jamais dans '
      + 'la conversation, et l’enregistrer (le CSM active ensuite le système). Avec Make, n8n ou Zapier : y monter le scénario qui reçoit la '
      + 'réponse et met le rendez-vous à jour, puis donner son adresse de réception au CSM.',
    'Essayer chaque appel dans la console, sur un rendez-vous d’essai : un appel qui écrit modifie l’outil pour de '
      + 'vrai, il ne s’essaie pas depuis le CSM.',
    'Cliquer « Publier les modifications » pour le scénario complété.',
  ],
  auOui: ['publier'],
  test: {
    comment: 'Les deux cas types simulés (l’appel y est nommé, jamais joué) ; chaque appel essayé dans la console '
      + 'sur un rendez-vous d’essai ; après le clic, le premier vrai rappel suivi jusqu’à l’outil, et un appel '
      + 'refusé relu au journal des erreurs.',
    outils: ['simulate_scenario', 'get_go_live', 'get_contact_journey', 'list_system_errors'],
  },
  limites: [
    'Il faut un outil dont l’API sait marquer ou annuler un rendez-vous, ou qui passe par Make, n8n ou Zapier : '
      + 'sinon ce niveau ne se construit pas, et l’annulation se reporte à la main depuis l’Inbox.',
    'L’appel désigne le rendez-vous par le portable du client et sa date : une API qui exige son propre identifiant '
      + 'de rendez-vous demande que le webhook l’apporte aussi, dans un champ de plus.',
    'Si l’outil ne répond pas (clé expirée, panne), le client reçoit quand même sa réponse et l’annulation arrive à '
      + 'l’équipe, mais l’outil n’est pas mis à jour : l’échec se lit dans le journal des erreurs.',
  ],
  fiche: 'brancher-un-connecteur-api',
  etiquettes: [],
  champs: [],
};

/** Le niveau du développeur : la compétence `rappels` du plugin le mène, le catalogue n'en écrit que l'aiguillage. */
const APPLICATION: Niveau = {
  titre: 'Par votre application',
  solution: 'Votre application, qui tient vos rendez-vous, envoie elle-même le rappel la veille par notre API, avec '
    + 'deux boutons, « Confirmer » et « Reporter » ; « Reporter » passe la main à votre agent IA, qui propose des '
    + 'créneaux libres, et votre application déplace le rendez-vous.',
  prerequis: [
    NUMERO,
    {
      quoi: 'Un agent IA actif, qui répond aux clients : c’est lui qui propose les créneaux',
      verifiePar: 'get_setup_state',
    },
  ],
  outils: [
    'get_setup_state', 'create_template', 'get_template_status', 'set_agent_action', 'create_api_key',
    'create_webhook_endpoint', 'send_test_event',
  ],
  gestesDeLaPersonne: [
    'Lancer /messagingme:rappels dans Claude Code, ouvert dans le projet de son application : la compétence lit le '
      + 'projet et y adapte son code.',
    'Ranger la clé d’API et le secret du webhook dans les variables d’environnement de l’hébergeur, jamais dans le '
      + 'code.',
    'Programmer la tâche du soir chez l’hébergeur, déployer, puis prendre pour le lendemain un rendez-vous d’essai à '
      + 'son propre numéro.',
  ],
  auOui: [],
  test: {
    comment: 'Aucun scénario à simuler : l’essai du webhook (la route de l’application doit répondre), puis, '
      + 'proposé, le rendez-vous d’essai du lendemain sur le téléphone de la personne ; les premiers envois relus.',
    outils: ['send_test_event', 'get_webhook_deliveries', 'list_delivery_errors'],
  },
  limites: [
    'Il faut une application à vous, dont vous (ou votre développeur) modifiez le code et que vous hébergez : le '
      + 'code fourni est en Next.js, à adapter à un autre cadre.',
    'Une réponse se rattache au dernier rappel envoyé à ce numéro : deux rendez-vous rappelés le même soir au même '
      + 'numéro se confondent.',
    'Le report passe par l’agent IA, qui consomme du Crédit IA ; et le rappel vit dans le code de l’application : '
      + 'il se retouche là, la console ne réglant que le modèle et l’agent.',
  ],
  fiche: 'envoyer-les-evenements-a-votre-outil',
  competence: 'rappels',
  etiquettes: [],
  champs: [],
};

export const RAPPEL_RENDEZ_VOUS: Besoin = {
  id: 'rappel_rendez_vous',
  titre: 'Rappeler un rendez-vous pris ailleurs',
  etat: 'relu',
  declencheurs: [
    'Mes clients oublient leurs rendez-vous.',
    'Envoyer un rappel la veille du rendez-vous.',
    'Trop de rendez-vous non honorés : je voudrais un rappel sur WhatsApp.',
    'Mes rendez-vous sont dans mon logiciel ; je voudrais que mes clients confirment ou annulent sur WhatsApp.',
  ],
  questions: [
    'Où vos rendez-vous sont-ils pris et notés : un agenda en ligne (lequel, et avec quelle offre ?), un logiciel de '
      + 'votre métier, un tableur ?',
    'Cet outil sait-il prévenir une autre application à chaque rendez-vous (un webhook, ou Make, n8n, Zapier), ou '
      + 'seulement exporter un fichier ?',
    'Le portable de chaque client y est-il noté, avec son indicatif ?',
    'Combien de temps avant le rendez-vous le rappel doit-il partir : la veille, quelques heures avant ?',
    'Un même client a-t-il souvent plusieurs rendez-vous à venir en même temps ?',
    'Quand un client annule, qui reprend la main : quelqu’un de l’équipe le rappelle, ou il reprend rendez-vous '
      + 'seul ?',
    'La réponse du client doit-elle revenir dans votre outil (rendez-vous confirmé ou libéré), ou vous suffit-il de '
      + 'la lire dans Messaging Me ?',
    'Avez-vous votre propre application, qui tient vos rendez-vous, avec quelqu’un qui en modifie le code ?',
  ],
  outilsDuClient: ['agenda'],
  casTypes: [
    {
      client: 'Une kinésithérapeute installée seule, une soixantaine de séances par semaine dans son logiciel de '
        + 'cabinet, qui sait exporter un fichier mais ne prévient aucune autre application : « Mes patients '
        + 'oublient leurs séances, je perds des créneaux. »',
      contact: 'Un patient reçoit le rappel la veille de sa séance et appuie sur « Je confirme ».',
      attendu: 'Le niveau 1 (le fichier de la semaine suivante, importé chaque vendredi, avant les premiers rappels), '
        + 'le niveau 2 écarté faute d’outil qui prévient. Le patient reçoit le remerciement, porte l’étiquette '
        + 'rdv_confirme, et le parcours se termine.',
    },
    {
      client: 'Un salon de coiffure à deux fauteuils, qui prend ses rendez-vous sur un agenda en ligne déjà relié '
        + 'à Zapier : « Je veux que mes clientes confirment la veille, et savoir tout de suite quand une place se '
        + 'libère. »',
      contact: 'Une cliente reçoit le rappel et appuie sur « Je dois annuler ».',
      attendu: 'Le niveau 2 (l’agenda prévient Messaging Me par Zapier), le niveau 3 proposé pour que l’annulation '
        + 'libère aussi le créneau dans l’agenda. La cliente reçoit la réponse d’annulation, porte l’étiquette '
        + 'rdv_annulation_demandee, et la conversation passe à l’équipe, dans l’Inbox.',
    },
  ],
  niveaux: [SIMPLE, BRANCHE, RETOUR, APPLICATION],
};
