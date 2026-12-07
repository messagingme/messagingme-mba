import type { Etape, Recette } from '../../workflow/recette';
import type { Besoin, Niveau } from '../types';

/**
 * Répondre hors horaires (décision 1 du lot 2, livraison 7, premier jet du 2026-12-03) : un contact qui écrit le
 * soir, le week-end ou un jour de fermeture reçoit une réponse utile, puis l'équipe le reprend à l'ouverture, dans
 * « À traiter ».
 *
 * CE QUI DÉCIDE QUI RÉPOND SELON L'HEURE. Le répondeur de l'espace (« Qui répond au client »,
 * `set_default_responder`) ne regarde pas l'heure. Les heures d'ouverture (`get_business_hours`) ne sont lues que par
 * la condition « heures d'ouverture » d'un scénario, qui aiguille quand ce scénario EST le répondeur (niveaux 1 et
 * 3) ; par la promesse d'un agent IA qui passe la main (`set_transfer_mode`, `business_hours`), qui dit quand
 * l'équipe reprend sans changer qui répond (niveaux 2 et 3) ; et par le passage de main de l'agent de Meta, réglé
 * dans la console seule, sans outil.
 */

/**
 * La réouverture, dite au contact, SANS les horaires : écrits dans le texte, ils mentiraient dès que la personne les
 * change dans la console (essai 353, 2026-12-07). Le CSM peut les écrire si la personne le veut, en lui disant de
 * reprendre ce texte à chaque changement d'horaires.
 */
const MESSAGE_D_ABSENCE = 'Bonjour, merci pour votre message. Nous sommes fermés pour le moment : notre équipe '
  + 'vous répondra dès la réouverture.';
const REPRISE_A_L_OUVERTURE = 'Merci pour votre message. Notre équipe prend le relais et vous répondra dès la '
  + 'réouverture.';

/**
 * L'agent IA actif de l'espace (`list_agents`) : le CSM met son identifiant à la place de ce zéro, que
 * `create_scenario` refuse, jamais un agent deviné.
 */
const AGENT_DE_L_ESPACE = '00000000-0000-0000-0000-000000000000';

/** Le message d'attente, puis l'équipe : ce que reçoit le contact que l'agent ne peut pas servir la nuit. */
const VERS_L_EQUIPE: Etape = { message: { texte: REPRISE_A_L_OUVERTURE }, suite: { humain: {} } };

/**
 * Hors des heures d'ouverture, le message puis l'équipe ; aux heures d'ouverture, l'équipe tout de suite.
 * « Fermé » en premier : un contact dont la fiche ne se lit pas part sur « Sinon », l'équipe, jamais sur un « nous
 * sommes fermés » dit en pleine journée.
 */
const RECETTE_ABSENCE: Recette = {
  nom: 'Réponse hors horaires',
  entree: {
    condition: [{
      nom: 'Fermé',
      clauses: [{ heures_ouvrees: 'outside' }],
      suite: { message: { texte: MESSAGE_D_ABSENCE }, suite: { humain: {} } },
    }],
    sinon: { humain: {} },
  },
};

/**
 * Hors des heures d'ouverture, l'agent IA ; aux heures d'ouverture, l'équipe. Ses sorties mènent toutes à
 * l'équipe, pour que chaque conversation de la nuit soit reprise à l'ouverture : la main passée par l'agent (sa
 * dernière phrase dit quand l'équipe reprend), ses règles d'arrêt (non données : l'équipe), le silence du contact,
 * et, après le message d'attente, une question sans source, le crédit ou les plafonds épuisés, une panne.
 */
const RECETTE_AGENT_LA_NUIT: Recette = {
  nom: 'Agent IA hors horaires',
  entree: {
    condition: [{
      nom: 'Fermé',
      clauses: [{ heures_ouvrees: 'outside' }],
      suite: {
        agent: { agent_id: AGENT_DE_L_ESPACE },
        sorties: [],
        sans_reponse: { humain: {} },
        sans_source: VERS_L_EQUIPE,
        si_plafond: VERS_L_EQUIPE,
        si_echec: VERS_L_EQUIPE,
      },
    }],
    sinon: { humain: {} },
  },
};

/** Ce que le scénario répondeur change, aux niveaux 1 et 3. */
const LIMITES_DU_SCENARIO_REPONDEUR = [
  'Le scénario devient le répondeur de l’espace : celui d’aujourd’hui (un agent IA, l’agent de Meta) cesse de '
    + 'répondre, et une automation « nouveau contact » ou un mot-clé passent toujours avant lui.',
  'Il part au plus une fois par heure pour un même contact (le délai le plus court, choisi au oui), et une '
    + 'conversation qui attend déjà votre équipe y reste : pas de second message.',
  'Les heures d’ouverture sont une semaine type, une plage par jour : ni pause de midi, ni jour férié ; une '
    + 'fermeture exceptionnelle se règle à la main dans Paramètres > Général, puis se défait.',
] as const;

const GESTE_HEURES = 'Confirmer ses jours et heures d’ouverture : les corriger vaut pour tout l’espace (campagnes '
  + 'limitées aux heures d’ouverture, promesse des agents IA).';
const GESTE_CREDIT = 'Recharger le crédit IA si le solde ne suffit pas : c’est un paiement, fait par la personne.';
const GESTE_ACTIVER = 'Cliquer sur « Activer sur WhatsApp », en administrateur, dans la console.';

const MESSAGE_D_ABSENCE_HORS_HORAIRES: Niveau = {
  titre: 'Message d’absence',
  solution: 'Hors de vos heures d’ouverture, un message dit au contact que vous êtes fermés et que votre équipe lui '
    + 'répondra dès la réouverture, et sa conversation attend votre équipe dans « À traiter » ; aux heures '
    + 'd’ouverture, elle va droit à votre '
    + 'équipe.',
  prerequis: [
    { quoi: 'Le numéro WhatsApp connecté', verifiePar: 'get_setup_state' },
    { quoi: 'Les heures d’ouverture et le fuseau de l’espace', verifiePar: 'get_business_hours' },
  ],
  outils: [
    'get_business_hours', 'set_business_hours', 'list_automations', 'list_scenarios', 'create_scenario',
    'simulate_scenario', 'propose_go_live', 'get_go_live',
  ],
  gestesDeLaPersonne: [
    GESTE_HEURES,
    'Dire ce que le message annonce en plus de la réouverture, s’il le faut : un numéro d’urgence, l’adresse de '
      + 'ses réponses aux questions fréquentes.',
    GESTE_ACTIVER,
  ],
  auOui: ['publier', 'repondeur'],
  test: {
    comment: 'Les deux cas types simulés : la simulation ne connaît pas les heures d’ouverture et joue la branche '
      + '« Fermé », le message puis l’équipe. Le téléphone est proposé, jamais exigé : le lien d’essai joue le '
      + 'brouillon aux vraies heures, et une conversation d’essai passée à l’équipe est rendue au répondeur. Après '
      + 'le clic, le CSM relit les premiers contacts de la nuit.',
    outils: [
      'simulate_scenario', 'get_scenario_test_link', 'control_conversation', 'get_go_live', 'list_delivery_errors',
      'get_contact_journey',
    ],
  },
  limites: [
    'Le message est le même pour tous : il ne répond pas à la question, il dit seulement que l’équipe reprend à '
      + 'la réouverture.',
    'Il ne dit pas vos horaires, pour ne jamais se tromper quand vous les changez dans les Paramètres. Écrits dans '
      + 'le message, à votre demande, ils ne suivraient pas : changer vos heures d’ouverture, c’est alors aussi '
      + 'retoucher le message.',
    ...LIMITES_DU_SCENARIO_REPONDEUR,
  ],
  fiche: 'bloc-condition',
  // Essai 353, et relecture de la livraison 1 (B6, jaune 7) : la consigne vivait dans un commentaire, hors de la compétence.
  construction: [
    'Le message ne recopie pas les horaires : écrits dans le texte, ils mentiraient dès que la personne les change. '
      + 'Si elle les veut, écrivez-les, et dites-lui de reprendre ce texte à chaque changement d’horaires.',
  ],
  recette: RECETTE_ABSENCE,
  etiquettes: [],
  champs: [],
};

const AGENT_A_TOUTE_HEURE: Niveau = {
  titre: 'Agent à toute heure',
  solution: 'Votre agent IA répond à toute heure d’après sa base de connaissance ; quand il passe la main, il '
    + 'promet un conseiller tout de suite aux heures d’ouverture, et dit sinon quand votre équipe reprend.',
  prerequis: [
    { quoi: 'Un agent IA actif', verifiePar: 'list_agents' },
    {
      quoi: 'Sa base de connaissance remplie et son outil « Passer la main à un humain » actif',
      verifiePar: 'get_agent',
    },
    { quoi: 'Du crédit IA', verifiePar: 'get_credit' },
    { quoi: 'Les heures d’ouverture et le fuseau de l’espace', verifiePar: 'get_business_hours' },
  ],
  outils: ['get_business_hours', 'set_business_hours', 'set_transfer_mode', 'test_agent', 'set_default_responder', 'get_go_live'],
  gestesDeLaPersonne: [
    GESTE_HEURES,
    GESTE_CREDIT,
    // Lot 2 du CSM, B1 : désigner un agent IA répondeur se prépare, et part au clic d'un administrateur.
    'Cliquer, dans la console, le bouton « Faire répondre l’agent IA » que le CSM prépare : l’agent répond à ses '
      + 'clients à partir de ce clic.',
  ],
  auOui: ['configuration_repondeur'],
  test: {
    comment: 'Trois messages essayés au bac à sable, chacun débité du crédit IA : une question que sa base couvre, '
      + 'une qu’elle ne couvre pas, une demande de parler à quelqu’un ; l’essai dit la promesse de l’heure où il '
      + 'tourne. Le téléphone est proposé, jamais exigé, et une conversation d’essai passée à l’équipe est rendue au '
      + 'répondeur. Le lendemain, le CSM relit les conversations de la nuit.',
    outils: ['test_agent', 'list_conversations', 'get_messages', 'control_conversation', 'list_delivery_errors'],
  },
  limites: [
    'L’agent répond aussi en journée : votre équipe ne prend que ce qu’il lui passe.',
    'Une question que sa base ne couvre pas passe à l’équipe : la nuit, le contact attend l’ouverture pour sa '
      + 'réponse.',
    'À l’ouverture, l’équipe ne trouve que ce que l’agent lui a passé : une conversation qu’il a close ne remonte '
      + 'pas.',
    'Chaque réponse consomme du crédit IA ; à zéro, plus aucune réponse automatique : les messages vont à '
      + 'l’équipe.',
    'Sa promesse suit les heures d’ouverture : une semaine type, une plage par jour, aucun jour férié.',
  ],
  fiche: 'agent-ia-outils',
  competence: 'mise-en-service',
  etiquettes: [],
  champs: [],
};

const AGENT_LA_NUIT: Niveau = {
  titre: 'Agent la nuit',
  solution: 'Hors de vos heures d’ouverture, votre agent IA répond d’après sa base de connaissance, puis passe la '
    + 'main en disant quand votre équipe reprend ; aux heures d’ouverture, la conversation va droit à votre équipe.',
  prerequis: [
    { quoi: 'Le numéro WhatsApp connecté', verifiePar: 'get_setup_state' },
    { quoi: 'Un agent IA actif', verifiePar: 'list_agents' },
    {
      quoi: 'Sa base de connaissance remplie et son outil « Passer la main à un humain » actif',
      verifiePar: 'get_agent',
    },
    { quoi: 'Du crédit IA', verifiePar: 'get_credit' },
    { quoi: 'Les heures d’ouverture et le fuseau de l’espace', verifiePar: 'get_business_hours' },
  ],
  outils: [
    'get_business_hours', 'set_business_hours', 'set_transfer_mode', 'test_agent', 'list_automations',
    'list_scenarios', 'create_scenario', 'simulate_scenario', 'propose_go_live', 'get_go_live',
  ],
  gestesDeLaPersonne: [GESTE_HEURES, GESTE_CREDIT, GESTE_ACTIVER],
  auOui: ['publier', 'repondeur'],
  test: {
    comment: 'Les deux cas types simulés : la simulation joue la branche « Fermé » et nomme l’agent sans le jouer ; '
      + 'ses sorties (la main passée, aucune source, le silence du contact) mènent à l’équipe. Ses réponses '
      + 's’essaient au bac à sable, débitées du crédit IA, avec la promesse de l’heure où l’essai tourne. Le '
      + 'téléphone est proposé, jamais exigé ; après le clic, le CSM relit les premiers contacts de la nuit.',
    outils: [
      'simulate_scenario', 'test_agent', 'get_scenario_test_link', 'control_conversation', 'get_go_live',
      'list_delivery_errors', 'get_contact_journey',
    ],
  },
  limites: [
    'L’agent ne répond que d’après sa base : une question qu’elle ne couvre pas reçoit le message d’attente, puis '
      + 'passe à l’équipe.',
    'Toute conversation de la nuit finit dans « À traiter », même celles que l’agent a réglées : l’équipe les '
      + 'relit à l’ouverture.',
    'Chaque réponse consomme du crédit IA ; à court, l’agent se tait : le contact reçoit le message d’attente, puis '
      + 'passe à l’équipe.',
    'Sa promesse vaut partout où cet agent sert : réglée sur les heures d’ouverture, elle l’est aussi dans ses '
      + 'autres scénarios et campagnes.',
    ...LIMITES_DU_SCENARIO_REPONDEUR,
  ],
  fiche: 'bloc-agent-ia',
  recette: RECETTE_AGENT_LA_NUIT,
  etiquettes: [],
  champs: [],
};

export const REPONDEUR_HORS_HORAIRES: Besoin = {
  id: 'repondeur_hors_horaires',
  titre: 'Répondre hors horaires',
  etat: 'relu',
  declencheurs: [
    'Répondre aux clients quand nous sommes fermés.',
    'Un message automatique le soir et le week-end.',
    'Mes clients écrivent la nuit et n’ont aucune réponse avant le lendemain.',
    'Je voudrais que l’agent IA réponde quand l’équipe n’est pas là.',
    'Dire à mes clients quand nous rouvrons.',
  ],
  questions: [
    'Quels sont vos jours et heures d’ouverture ? Avez-vous une pause à midi, ou des jours de fermeture dans '
      + 'l’année ?',
    'Que doit savoir un client qui écrit quand vous êtes fermés : quand vous rouvrez, un numéro d’urgence, '
      + 'l’adresse de vos réponses aux questions fréquentes ?',
    'Un agent IA peut-il répondre à leurs questions la nuit, d’après votre site ou vos documents ?',
    'En journée, qui doit répondre : votre équipe, ou l’agent d’abord, votre équipe ne prenant que ce qu’il lui '
      + 'passe ?',
    'À l’ouverture, votre équipe veut-elle relire toutes les conversations de la nuit, ou seulement celles qu’on '
      + 'lui passe ?',
  ],
  casTypes: [
    {
      client: 'Un garage automobile en Pro, deux mécaniciens et un accueil, sans agent IA : l’équipe répond seule, '
        + 'du lundi au vendredi de 8 h à 18 h et le samedi de 8 h à 12 h. Il dit : « Le soir et le week-end, les '
        + 'clients écrivent et attendent sans rien savoir ; je voudrais au moins leur dire qu’on a bien reçu, et '
        + 'quand on rouvre. »',
      contact: 'Un client écrit le samedi à 15 h : « Ma voiture fait un bruit au freinage, vous pouvez la voir '
        + 'lundi ? »',
      attendu: 'Le niveau 1 : il reçoit le message d’absence, qui lui dit qu’on lui répondra dès la réouverture, et sa conversation '
        + 'attend l’équipe dans « À traiter », reprise lundi à 8 h. Les niveaux 2 et 3 attendraient d’abord un '
        + 'agent IA.',
    },
    {
      client: 'Une boutique en ligne de cosmétiques en Pro, un agent IA actif nourri de son site, mais l’équipe '
        + 'répond seule en journée, du lundi au vendredi de 9 h à 18 h. Elle dit : « La nuit, les clientes '
        + 'demandent les délais de livraison et les retours ; je voudrais que l’agent leur réponde, et que '
        + 'l’équipe reprenne le matin. »',
      contact: 'Une cliente écrit un mardi à 23 h : « Je peux retourner un produit ouvert ? », puis : « Je '
        + 'préfère parler à quelqu’un. »',
      attendu: 'Le niveau 3 : l’agent répond d’après sa base, puis passe la main en disant que l’équipe reprend '
        + 'mercredi à 9 h ; la conversation attend dans « À traiter ». En simulation, la sortie « humain » de '
        + 'l’agent mène à l’équipe. Le niveau 2 ferait aussi répondre l’agent en journée, ce qu’elle ne veut pas.',
    },
  ],
  niveaux: [MESSAGE_D_ABSENCE_HORS_HORAIRES, AGENT_A_TOUTE_HEURE, AGENT_LA_NUIT],
};
