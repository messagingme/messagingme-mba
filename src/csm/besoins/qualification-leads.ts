import type { EtapeQuestion, Recette } from '../../workflow/recette';
import type { Besoin, Niveau, NomPose, Prerequis } from '../types';

/**
 * Qualifier des leads (décision 1 du lot 2) : trier les prospects qui écrivent, ou que le client reçoit d'ailleurs, et
 * mener les sérieux à son équipe. Premier jet du 2026-12-03 (livraison 4), à relire par Julien.
 *
 * Le niveau 1 est le parcours du pilote B9 (essai 290), à deux écarts près : ses étiquettes suivent la convention
 * (`lead_chaud`, `lead_froid`, plus de tiret), et la recette type trie sur le délai, pas sur le budget : un montant
 * écrit ici tomberait sous la garde des prix, et le CSM écrit les tranches de budget du client quand c'est son critère.
 * La répartition entre commerciaux n'y est pas : les groupes sont en Business ; depuis le 2026-12-04 la recette sait
 * viser un groupe ou un membre au passage à l'équipe (`{ humain: { groupe } }`), à poser quand l'espace en a un.
 */

const CHAMP_BESOIN: NomPose = {
  nom: 'besoin',
  luPar: 'l’équipe, sur la fiche du contact ouverte à côté de la conversation qu’elle reprend',
};
const CHAMP_DELAI: NomPose = {
  nom: 'delai_projet',
  luPar: 'l’équipe, sur la fiche du contact, et la cible d’une campagne (find_contacts sur ce champ)',
};
const ETIQUETTE_CHAUD: NomPose = {
  nom: 'lead_chaud',
  luPar: 'le nombre de prospects sérieux (list_tags compte les fiches de chaque étiquette)',
};
const ETIQUETTE_FROID: NomPose = {
  nom: 'lead_froid',
  luPar: 'la cible d’une campagne de relance, plus tard (find_contacts par étiquette)',
};

const NUMERO: Prerequis = { quoi: 'Un numéro WhatsApp connecté et activé', verifiePar: 'get_setup_state' };
const AGENT_ACTIF: Prerequis = { quoi: 'Un agent IA actif, qui répond à vos clients', verifiePar: 'list_agents' };
const CREDIT_IA: Prerequis = {
  quoi: 'Du crédit IA : sans crédit, l’agent ne répond plus et passe la conversation à l’équipe',
  verifiePar: 'get_credit',
};

/**
 * La question du tri, commune au parcours du niveau 1 et à celui que l'agent IA lance (niveau 3). Chaque branche retire
 * l'étiquette de l'autre : un prospect qui se renseignait et revient avec un projet proche ne garde pas les deux.
 */
const TRI: EtapeQuestion = {
  question: {
    texte: 'Merci ! Quand souhaitez-vous démarrer votre projet ?',
    champ: 'delai_projet',
    bouton: 'Choisir',
    ranger_choix: true,
    sans_reponse_apres: { valeur: 2, unite: 'hours' },
  },
  menu: [
    {
      titre: 'Dans les 3 mois',
      description: 'Mon projet est prêt à démarrer',
      suite: { action: [{ etiquette: 'lead_chaud' }, { retirer_etiquettes: ['lead_froid'] }], suite: { humain: {} } },
    },
    {
      titre: 'Je me renseigne',
      description: 'Pas de date pour l’instant',
      suite: {
        action: [{ etiquette: 'lead_froid' }, { retirer_etiquettes: ['lead_chaud'] }],
        suite: {
          message: {
            texte: 'Merci, nous avons bien noté votre projet. Écrivez-nous ici quand vous voudrez le lancer.',
          },
        },
      },
    },
  ],
  autre_reponse: { humain: {} },
  sans_reponse: {
    message: { texte: 'Je reste à votre disposition : un conseiller reprend votre demande dès que possible.' },
    suite: { humain: {} },
  },
};

/** Le parcours du pilote B9 : le projet écrit librement, puis le tri, la relance à deux heures, l'équipe. */
const PARCOURS: Recette = {
  nom: 'Qualification des leads',
  entree: {
    question: {
      texte: 'Bonjour, merci de votre message ! Pour bien vous orienter, quel est votre projet, en quelques mots ?',
      champ: 'besoin',
      sans_reponse_apres: { valeur: 2, unite: 'hours' },
    },
    suite: TRI,
    sans_reponse: { humain: {} },
  },
};

const SIMPLE: Niveau = {
  titre: 'Simple',
  solution: 'Un parcours de deux questions répond à qui vous écrit, son projet puis quand il veut démarrer : un projet '
    + 'proche passe à votre équipe, une prise d’information reçoit un remerciement, et chaque réponse est rangée sur '
    + 'sa fiche.',
  prerequis: [NUMERO],
  outils: [
    'list_tags', 'list_fields', 'create_field', 'create_scenario', 'simulate_scenario', 'get_scenario_test_link',
    'propose_go_live', 'get_go_live',
  ],
  gestesDeLaPersonne: [
    'Essayer le parcours depuis son téléphone par le lien de test, si elle le souhaite : jamais exigé.',
    'Cliquer sur « Activer sur WhatsApp » : le parcours est publié et répond à la place du répondeur d’aujourd’hui.',
    'Reprendre les prospects sérieux dans « À traiter ».',
  ],
  auOui: ['publier', 'repondeur'],
  test: {
    comment: 'Les deux cas types simulés (un projet proche mené à l’équipe, une prise d’information remerciée), '
      + 'puis « sans réponse » ; le lien de test proposé pour le téléphone. Après le clic, les premières vraies '
      + 'conversations relues, et la conversation d’essai passée à l’équipe rendue au répondeur avant qu’un message du '
      + 'même numéro ne relance le parcours.',
    outils: [
      'simulate_scenario', 'get_scenario_test_link', 'get_go_live', 'get_contact_journey', 'list_delivery_errors',
      'control_conversation',
    ],
  },
  limites: [
    'Il répond à tout message que personne ne tient : un client qui écrit pour une simple question reçoit aussi les '
      + 'questions.',
    'Il prend la place du répondeur d’aujourd’hui (votre agent IA, ou l’équipe) : le remettre se fait sur l’Accueil, '
      + 'dans « Qui répond au client ».',
    'Un même contact ne le refait qu’une fois par 24 heures (réglable d’une heure à 30 jours) : entre-temps, ses '
      + 'messages vont à l’équipe.',
    'Seul le choix du menu fait le tri : le projet écrit librement est rangé tel quel, sans être jugé.',
    'Les prospects sérieux attendent dans « À traiter », sans répartition entre vos commerciaux ; vos administrateurs '
      + 'en sont prévenus par e-mail quand le prospect vient d’écrire, dix fois par jour au plus.',
    'Un prospect qui se renseigne n’est pas relancé : son étiquette sert à le retrouver pour une campagne, plus tard, '
      + 'par un modèle approuvé.',
  ],
  fiche: 'bloc-question',
  recette: PARCOURS,
  etiquettes: [ETIQUETTE_CHAUD, ETIQUETTE_FROID],
  champs: [CHAMP_BESOIN, CHAMP_DELAI],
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

const DANS_LA_CONVERSATION: Niveau = {
  titre: 'Dans la conversation',
  solution: 'Votre agent IA continue de répondre à tous ; quand un prospect décrit un projet, il lance le parcours de '
    + 'tri : un projet proche passe à votre équipe, une prise d’information reçoit un remerciement.',
  prerequis: [AGENT_ACTIF, CREDIT_IA],
  outils: [
    'get_agent', 'list_tags', 'list_fields', 'create_field', 'create_scenario', 'simulate_scenario', 'propose_go_live',
    'get_go_live', 'add_agent_tool', 'update_agent_tool', 'test_agent',
  ],
  gestesDeLaPersonne: [
    'Cliquer sur le bouton de mise en ligne : le parcours de tri est publié, et n’écrit à personne tant que l’agent ne '
      + 'le lance pas.',
    'Cocher « Autoriser l’agent à faire ça seul » sur l’outil « Lancer un scénario », dans l’onglet Outils de '
      + 'l’agent : sans cette case, chaque lancement est refusé.',
    'Reprendre les prospects sérieux dans « À traiter ».',
  ],
  auOui: ['publier'],
  test: {
    comment: 'Le parcours de tri simulé pour les deux cas types ; au bac à sable, un prospect qui décrit son projet '
      + '(l’agent lance le tri) et une simple question (il répond sans lancer). Après l’autonomie cochée, les premiers '
      + 'lancements suivis.',
    outils: ['simulate_scenario', 'test_agent', 'get_contact_journey', 'list_delivery_errors'],
  },
  limites: [
    'L’agent choisit le moment : un projet qu’il ne reconnaît pas n’est pas trié, une simple question qu’il prend pour '
      + 'un projet reçoit le tri.',
    'Le parcours prend la conversation et l’agent se retire : il ne répond plus dans ce fil avant la fin du parcours.',
    'Republier le parcours retire l’autonomie de l’outil : la case est à recocher dans la console.',
    'Les prospects sérieux attendent dans « À traiter », sans répartition entre vos commerciaux.',
    'Chaque échange de l’agent consomme du crédit IA, les essais au bac à sable aussi.',
  ],
  fiche: 'agent-ia-outils',
  recette: { nom: 'Tri des leads', entree: TRI },
  etiquettes: [ETIQUETTE_CHAUD, ETIQUETTE_FROID],
  champs: [CHAMP_DELAI],
};

const PROSPECTS_RECUS: Niveau = {
  titre: 'Prospects reçus',
  solution: 'Les prospects que vous recevez d’ailleurs (le formulaire de votre site, votre outil ou votre CRM) '
    + 'reçoivent aussitôt sur WhatsApp un modèle qui les invite à répondre, puis la question du tri : un projet proche '
    + 'passe à votre équipe.',
  prerequis: [NUMERO],
  outils: [
    'list_templates', 'create_template', 'get_template_status', 'list_tags', 'list_fields', 'create_field',
    'create_scenario', 'simulate_scenario', 'propose_go_live', 'create_incoming_webhook', 'get_incoming_webhook',
    'update_incoming_webhook', 'get_go_live',
  ],
  gestesDeLaPersonne: [
    'Affirmer que les prospects transmis ont accepté d’être contactés sur WhatsApp : le consentement du webhook est le '
      + 'sien, jamais déduit.',
    'Brancher l’adresse du webhook sur son formulaire, de la façon que Claude indique pour son outil (un réglage du '
      + 'formulaire, une extension ou une passerelle comme Make), puis envoyer un prospect d’essai avec son propre '
      + 'numéro.',
    'Cliquer sur les deux boutons : la mise en ligne du parcours, puis le webhook qui le lance.',
    'Reprendre les prospects sérieux dans « À traiter ».',
  ],
  auOui: ['publier', 'configuration_webhook'],
  test: {
    comment: 'Les deux cas types simulés depuis le modèle (un prospect qui répond et choisit un projet proche, un '
      + 'autre qui se renseigne) ; puis le prospect d’essai envoyé par le formulaire : le contenu reçu, sa fiche et '
      + 'son parcours relus jusqu’au bout.',
    outils: ['simulate_scenario', 'get_incoming_webhook', 'get_contact_journey', 'list_delivery_errors'],
  },
  limites: [
    'Le premier message est un modèle, que Meta doit approuver avant tout envoi et qu’il facture selon sa catégorie.',
    'Le consentement n’est pas vérifié : c’est vous qui affirmez que ces prospects ont accepté WhatsApp, et un contact '
      + 'qui a dit STOP reste désabonné.',
    'Un prospect qui ne répond pas au modèle n’est pas relancé par ce parcours : le délai « pas de réponse » d’un '
      + 'modèle se règle dans l’éditeur de la console.',
    'Un numéro mal saisi, ou sans WhatsApp, ne reçoit rien : l’échec se lit dans le journal des erreurs de livraison.',
    'Le webhook ne garde que le dernier contenu reçu, sept jours au plus : ce n’est pas un historique de vos '
      + 'prospects.',
  ],
  fiche: 'recevoir-des-donnees-par-webhook',
  etiquettes: [ETIQUETTE_CHAUD, ETIQUETTE_FROID],
  champs: [
    { nom: 'besoin', luPar: 'l’équipe, sur la fiche du contact : le message du formulaire, quand il en porte un' },
    CHAMP_DELAI,
  ],
};

export const QUALIFICATION_LEADS: Besoin = {
  id: 'qualification_leads',
  titre: 'Qualifier des leads',
  etat: 'premier_jet',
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
    'Si votre agent IA répond déjà : doit-il rester le premier à répondre, ou un parcours de questions peut-il passer '
      + 'avant lui ?',
    'Combien de demandes recevez-vous par jour, et qui les reprend dans votre équipe ?',
  ],
  outilsDuClient: ['formulaire'],
  casTypes: [
    {
      client: 'Une entreprise de rénovation de salles de bain, deux personnes, offre Pro, sans agent IA : les '
        + 'particuliers lui écrivent depuis la bulle de son site. « Je reçois beaucoup de demandes, je voudrais savoir '
        + 'lesquelles sont sérieuses. »',
      contact: 'Un particulier écrit « Bonjour, c’est pour un devis », répond « Refaire ma salle de bain, environ '
        + '6 m² » à la question du projet, puis choisit « Dans les 3 mois ».',
      attendu: 'Le niveau 1 : le projet et le délai rangés sur sa fiche, l’étiquette lead_chaud posée, la conversation '
        + 'passée à l’équipe dans « À traiter ».',
    },
    {
      client: 'Un organisme de formation, offre Pro, dont l’agent IA répond déjà aux questions sur les sessions et qui '
        + 'veut le garder : « Je voudrais que mon équipe ne rappelle que les gens vraiment intéressés. »',
      contact: 'Une personne demande les dates de la prochaine session (l’agent répond), puis dit qu’elle s’inscrira '
        + '« un jour » ; l’agent lance le tri, et elle choisit « Je me renseigne ».',
      attendu: 'Le niveau 3 (le niveau 2 s’il ne veut pas de tri) : l’étiquette lead_froid posée, le remerciement '
        + 'envoyé, le parcours terminé ; son message suivant revient à l’agent IA.',
    },
  ],
  niveaux: [SIMPLE, AVANT_L_EQUIPE, DANS_LA_CONVERSATION, PROSPECTS_RECUS],
};
