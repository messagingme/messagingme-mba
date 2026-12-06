import type { Besoin, Niveau, NomPose, Prerequis } from '../types';

/**
 * Qualifier des leads (décision 1 du lot 2) : trier les prospects qui écrivent, ou que le client reçoit d'ailleurs, et
 * mener les sérieux à son équipe. Premier jet du 2026-12-03 (livraison 4), revu le 2026-12-04 à la demande de Julien :
 * la qualification se joue dans l'AGENT IA, plus dans un parcours scripté (un message, un bouton, un message). Les trois
 * niveaux en sont trois usages, du plus prévisible au plus large : des questions fixes avant l'équipe, une
 * qualification au fil de la conversation, et l'agent qui prend les prospects reçus d'ailleurs après un modèle.
 * Le parcours de tri du pilote B9 sort du catalogue pour ce besoin ; le CSM sait toujours le construire si on le lui
 * demande (les outils de scénario). Sans agent IA, le CSM le monte d'abord (la mise en service).
 *
 * La répartition entre commerciaux n'y est pas : les groupes sont en Business et Entreprise.
 */

const CHAMP_BESOIN: NomPose = {
  nom: 'besoin',
  luPar: 'l’équipe, sur la fiche du contact ouverte à côté de la conversation qu’elle reprend',
};
const CHAMP_DELAI: NomPose = {
  nom: 'delai_projet',
  luPar: 'l’équipe, sur la fiche du contact, et la cible d’une campagne (`find_contacts` sur ce champ)',
};
const ETIQUETTE_CHAUD: NomPose = {
  nom: 'lead_chaud',
  luPar: 'le nombre de prospects sérieux (`list_tags` compte les fiches de chaque étiquette)',
};
const ETIQUETTE_FROID: NomPose = {
  nom: 'lead_froid',
  luPar: 'la cible d’une campagne de relance, plus tard (`find_contacts` par étiquette)',
};

const NUMERO: Prerequis = { quoi: 'Un numéro WhatsApp connecté et activé', verifiePar: 'get_setup_state' };
const AGENT_ACTIF: Prerequis = { quoi: 'Un agent IA actif, qui répond à vos clients', verifiePar: 'list_agents' };
const AGENT_QUI_QUALIFIE: Prerequis = {
  quoi: 'Un agent IA actif qui qualifie déjà vos prospects : le niveau « En conversation », posé avant celui-ci',
  verifiePar: 'get_agent',
};
const CREDIT_IA: Prerequis = {
  quoi: 'Du crédit IA : sans crédit, l’agent ne répond plus et passe la conversation à l’équipe',
  verifiePar: 'get_credit',
};

const AVANT_L_EQUIPE: Niveau = {
  titre: 'Avant l’équipe',
  solution: 'Votre agent IA garde la conversation ; quand un prospect demande un devis ou veut parler à quelqu’un, il '
    + 'lui pose vos questions en un message, range ses réponses sur sa fiche, puis passe la conversation à votre '
    + 'équipe.',
  prerequis: [AGENT_ACTIF, CREDIT_IA],
  outils: ['get_agent', 'list_fields', 'create_field', 'add_agent_tool', 'update_agent_tool', 'test_agent'],
  gestesDeLaPersonne: [
    'Valider les questions avant l’activation : l’outil agit aussitôt sur les vraies conversations, sans bouton.',
    'Si l’activation est refusée pour une règle d’arrêt cochée « passe à un humain », décocher cette case dans '
      + 'l’onglet Outils de l’agent.',
    'Reprendre les prospects qualifiés dans « À traiter ».',
  ],
  auOui: [],
  test: {
    comment: 'Au bac à sable, deux conversations d’essai : le prospect qui demande un devis reçoit les questions en un '
      + 'message, puis le transfert ; celui qui pose une question de fond n’est pas transféré. Après l’activation, les '
      + 'premiers transferts relus dans « À traiter », réponses rangées comprises.',
    outils: ['test_agent', 'list_conversations', 'get_contact'],
  },
  limites: [
    'L’agent choisit le moment : un prospect qui ne demande ni devis ni quelqu’un de l’équipe n’est pas qualifié.',
    'Les questions partent en un seul message, une seule fois : l’agent transfère avec ce que le prospect a donné, '
      + 'même rien.',
    'Aucun tri chaud ou froid : tout prospect qualifié va à l’équipe, qui lit ses réponses sur sa fiche.',
    'L’outil remplace « Passer la main à un humain » : l’agent ne transfère plus sans poser les questions.',
    'L’outil s’active sans bouton de mise en ligne : il agit aussitôt sur les vraies conversations.',
    'Chaque échange consomme du crédit IA, les essais au bac à sable aussi.',
  ],
  fiche: 'agent-ia-outils',
  etiquettes: [],
  champs: [CHAMP_BESOIN, CHAMP_DELAI],
};

/**
 * La qualification au fil de la conversation : l'objectif de l'agent dit les critères du client, des outils
 * « Enregistrer une information sur le contact » les écrivent sur la fiche, deux outils « Poser un tag sur le contact »
 * trient, « Lire la fiche du contact » reconnaît un client qui revient (ses champs, ses achats Shopify), et la règle de
 * passage à l'équipe vise le prospect sérieux. Rien n'y est scripté : l'agent pose la question qui manque, quand elle
 * manque.
 */
const EN_CONVERSATION: Niveau = {
  titre: 'En conversation',
  solution: 'Votre agent IA répond à tous ; quand un prospect parle d’un projet, il comprend vos critères au fil de la '
    + 'conversation (le délai, le budget, la zone…), les range sur sa fiche, pose l’étiquette lead_chaud ou lead_froid, '
    + 'et passe à votre équipe le prospect sérieux, avec ce qu’il a appris. Il lit aussi la fiche du contact : un client '
    + 'qui revient est reconnu, ses achats Shopify compris.',
  prerequis: [AGENT_ACTIF, CREDIT_IA],
  outils: [
    'get_agent', 'list_tags', 'list_fields', 'create_field', 'update_agent', 'add_agent_tool', 'update_agent_tool',
    'set_agent_tools', 'test_agent',
  ],
  gestesDeLaPersonne: [
    'Dire ce qui fait un prospect sérieux (un délai proche, un budget, une zone, un type de projet), et ce que l’agent '
      + 'doit faire de celui qui se renseigne.',
    'Relire l’objectif de l’agent et ses outils avant leur activation : ils agissent aussitôt sur les vraies '
      + 'conversations.',
    'Reprendre les prospects sérieux dans « À traiter ».',
  ],
  auOui: [],
  test: {
    comment: 'Au bac à sable, deux conversations d’essai : un prospect pressé (ses critères rangés, lead_chaud, le '
      + 'passage à l’équipe), un curieux (lead_froid, aucun passage). Après l’activation, les premières conversations '
      + 'relues, fiches comprises.',
    outils: ['test_agent', 'list_conversations', 'get_contact'],
  },
  limites: [
    'L’agent juge ce qu’il comprend : un prospect évasif reste sans étiquette, et un critère qu’il ne peut pas déduire, '
      + 'il le demande, une question à la fois.',
    'Les outils s’activent sans bouton de mise en ligne : ils agissent aussitôt sur les vraies conversations.',
    'Les prospects sérieux attendent dans « À traiter » ; leur répartition entre vos commerciaux passe par les '
      + 'groupes, en Business et Entreprise.',
    'Chaque échange de l’agent consomme du crédit IA, les essais au bac à sable aussi.',
  ],
  fiche: 'agent-ia-outils',
  etiquettes: [ETIQUETTE_CHAUD, ETIQUETTE_FROID],
  champs: [CHAMP_BESOIN, CHAMP_DELAI],
};

const PROSPECTS_RECUS: Niveau = {
  titre: 'Prospects reçus',
  solution: 'Les prospects que vous recevez d’ailleurs (le formulaire de votre site, une publicité de Meta, votre CRM) '
    + 'reçoivent aussitôt sur WhatsApp un modèle qui les invite à répondre ; à leur réponse, votre agent IA prend la '
    + 'conversation, lit ce que le formulaire a déjà dit, et les qualifie comme en conversation : le prospect sérieux '
    + 'passe à votre équipe.',
  prerequis: [NUMERO, AGENT_QUI_QUALIFIE, CREDIT_IA],
  outils: [
    'list_templates', 'create_template', 'get_template_status', 'list_agents', 'list_fields', 'create_field',
    'create_scenario', 'simulate_scenario', 'propose_go_live', 'create_incoming_webhook', 'get_incoming_webhook',
    'update_incoming_webhook', 'get_go_live',
  ],
  gestesDeLaPersonne: [
    'Affirmer que les prospects transmis ont accepté d’être contactés sur WhatsApp : le consentement du webhook est le '
      + 'sien, jamais déduit.',
    'Brancher l’adresse du webhook sur son formulaire, de la façon que le CSM indique pour son outil (un réglage du '
      + 'formulaire, une extension ou une passerelle comme Make), puis envoyer un prospect d’essai avec son propre '
      + 'numéro.',
    'Cliquer sur les deux boutons : la mise en ligne du parcours, puis le webhook qui le lance.',
    'Reprendre les prospects sérieux dans « À traiter ».',
  ],
  auOui: ['publier', 'configuration_webhook'],
  test: {
    comment: 'Le parcours simulé depuis le modèle : une réponse du prospect passe à l’agent IA. Puis le prospect '
      + 'd’essai envoyé par le formulaire : le contenu reçu, sa fiche et son parcours relus jusqu’à l’agent.',
    outils: ['simulate_scenario', 'get_incoming_webhook', 'get_contact_journey', 'list_delivery_errors'],
  },
  limites: [
    'Le premier message est un modèle, que Meta doit approuver avant tout envoi et qu’il facture selon sa catégorie.',
    'Le consentement n’est pas vérifié : c’est vous qui affirmez que ces prospects ont accepté WhatsApp, et un contact '
      + 'qui a dit STOP reste désabonné.',
    'À la réponse, c’est l’agent qui mène, avec les outils du niveau « En conversation » : sans eux, il répond sans '
      + 'qualifier.',
    'Un prospect qui ne répond pas au modèle n’est pas relancé par ce parcours : le délai « pas de réponse » d’un '
      + 'modèle se règle dans l’éditeur de la console.',
    'Un numéro mal saisi, ou sans WhatsApp, ne reçoit rien : l’échec se lit dans le journal des erreurs de livraison.',
    'Le webhook ne garde que le dernier contenu reçu, sept jours au plus : ce n’est pas un historique de vos '
      + 'prospects.',
  ],
  fiche: 'recevoir-des-donnees-par-webhook',
  etiquettes: [],
  champs: [
    {
      nom: 'besoin',
      luPar: 'l’agent IA, sur la fiche (`lire_contact`), au lieu de reposer la question, puis l’équipe : le message du '
        + 'formulaire, quand il en porte un',
    },
  ],
};

export const QUALIFICATION_LEADS: Besoin = {
  id: 'qualification_leads',
  titre: 'Qualifier des leads',
  etat: 'relu',
  declencheurs: [
    'Je reçois beaucoup de demandes, je voudrais savoir lesquelles sont sérieuses.',
    'Poser quelques questions avant de passer la main à mon équipe.',
    'Trier les prospects chauds et froids qui m’écrivent sur WhatsApp.',
    'Mon équipe perd du temps avec des curieux qui n’achèteront jamais.',
    'Les gens qui remplissent le formulaire de mon site, je voudrais les qualifier sur WhatsApp.',
  ],
  questions: [
    'Qui vous écrit sur WhatsApp : surtout de nouveaux prospects, ou aussi vos clients pour leurs questions ?',
    'D’où viennent vos prospects : ils vous écrivent d’eux-mêmes (votre site, votre fiche Google, une publicité), ou '
      + 'ils remplissent un formulaire que vous recevez ailleurs (lequel, et avec quelle offre ?) ?',
    'À quoi reconnaissez-vous un prospect sérieux : un délai proche, un budget, une zone, un type de projet ?',
    'Que doit-il arriver à un prospect sérieux, et aux autres : un appel de votre équipe, un simple remerciement, une '
      + 'relance plus tard ?',
    'Avez-vous déjà un agent IA qui répond à vos clients ? Sinon, on le monte d’abord : c’est lui qui qualifiera.',
    'Vos prospects sont-ils parfois déjà clients (de votre boutique, dans votre CRM) ? L’agent peut lire ce que l’on '
      + 'sait d’eux pour leur répondre.',
    'Combien de demandes recevez-vous par jour, et qui les reprend dans votre équipe ?',
  ],
  outilsDuClient: ['formulaire'],
  casTypes: [
    {
      client: 'Une entreprise de rénovation de salles de bain, deux personnes, offre Pro, sans agent IA : les '
        + 'particuliers lui écrivent depuis la bulle de son site. « Je reçois beaucoup de demandes, je voudrais savoir '
        + 'lesquelles sont sérieuses. »',
      contact: 'Un particulier écrit « Bonjour, c’est pour refaire ma salle de bain, environ 6 m², j’aimerais commencer '
        + 'avant l’été ».',
      attendu: 'D’abord l’agent IA, monté depuis son site (la mise en service), puis le niveau « En conversation » : '
        + 'l’agent range le projet et le délai sur sa fiche, pose lead_chaud et passe la conversation à l’équipe, dans '
        + '« À traiter », avec ce qu’il a appris.',
    },
    {
      client: 'Un organisme de formation, offre Pro, dont l’agent IA répond déjà aux questions sur les sessions et qui '
        + 'veut le garder : « Je voudrais que mon équipe ne rappelle que les gens vraiment intéressés. »',
      contact: 'Une personne demande les dates de la prochaine session (l’agent répond), puis dit qu’elle s’inscrira '
        + '« un jour ».',
      attendu: 'Le niveau « En conversation » : l’agent répond, pose lead_froid et ne passe pas la main ; son message '
        + 'suivant lui revient.',
    },
  ],
  niveaux: [AVANT_L_EQUIPE, EN_CONVERSATION, PROSPECTS_RECUS],
};
