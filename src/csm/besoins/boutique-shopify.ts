import type { Besoin, Niveau, Prerequis } from '../types';

/**
 * Démarrer avec sa boutique Shopify : le sixième besoin du lot 2, décidé par Julien le 2026-12-03 au soir. Premier jet
 * du 2026-12-03, à relire. Un marchand Shopify veut tout mettre en place sur WhatsApp : brancher sa boutique, ses
 * messages de commande, un agent IA qui lit les commandes de ses clients, et viser ses clients par leurs achats ou par
 * ce qu'il range lui-même dans Shopify.
 *
 * LA COMPÉTENCE `shopify` DU PLUGIN MÈNE DÉJÀ le branchement, les trois messages, l'import des clients abonnés, le
 * rattrapage des commandes passées, la synchronisation des étiquettes et des segments Shopify, et le chiffre
 * d'affaires : les niveaux 1, 3 et 4 y renvoient (`Niveau.competence`) sans réécrire ce qu'elle dit. Le niveau 2
 * renvoie à `mise-en-service`, qui construit l'agent IA et lui donne « Lire la fiche du contact » (`lire_contact`),
 * l'outil qui lui rend les dernières commandes du client qui écrit et le lien de suivi de son dernier colis.
 *
 * TROIS LISTES QUE LE CSM NE CONFOND JAMAIS : les étiquettes Messaging Me des contacts, les étiquettes que le marchand
 * pose sur ses clients DANS Shopify, et les segments qu'il y construit. Les deux dernières ne se lisent que par la
 * synchronisation (niveau 4), éteinte tant que le marchand ne l'a pas demandée, et aucune ne devient une étiquette
 * Messaging Me sans un geste.
 *
 * CE QU'AUCUN OUTIL N'ÉCRIT, donc hors des niveaux : la suite d'une automation de la boutique (une demande d'avis
 * après l'expédition, un second rappel du panier). Son scénario est du rayon `shopify`, que les outils de scénario
 * ne lisent pas, et une recette ne dit pas une donnée Shopify : elle se construit dans la console, en Pro.
 * L'après-achat du catalogue passe donc par une campagne, sur le clic de la personne (niveau 3), et le niveau 1 dit
 * où est la suite. La relance du panier avec l'agent IA (« Vous avez une question ? ») reste à la compétence
 * `shopify` : en Free, seul son premier message part, aucun parcours ne naît (`pontDuPremierBloc`,
 * `src/shopify/envoi.ts`), et l'offre dérivée du niveau 2 la dirait gratuite.
 */

// Exportés pour la campagne de bout en bout (`campagne.ts`, parité des deux CSM, lot 4) : les mêmes phrases, jamais recopiées.
export const NUMERO_API: Prerequis = {
  quoi: 'Un numéro WhatsApp connecté par l’API officielle, pas relié par QR code',
  verifiePar: 'get_setup_state',
};
const BOUTIQUE: Prerequis = { quoi: 'La boutique Shopify branchée à l’espace', verifiePar: 'get_shopify_state' };

export const GESTE_CLIC_CAMPAGNE = 'Cliquer le bouton de chaque campagne, en administrateur, dans la console : rien ne '
  + 'part avant ce clic.';
export const LIMITE_CAMPAGNE_UNE_FOIS = 'Une campagne part une fois, sur votre clic : rien ne part tout seul ensuite ; la '
  + 'cible gardée sous un nom se relance d’un mot, chaque fois sur votre clic.';
export const LIMITE_OFFRE_MARKETING = 'Une offre est un message Marketing : elle ne part qu’aux clients qui ont accepté vos '
  + 'messages, jamais à qui a dit STOP, et chaque campagne compte dans les modèles du mois de votre offre.';

const MESSAGES_DE_COMMANDE: Niveau = {
  titre: 'Messages de commande',
  solution: 'Votre boutique branchée, vos clients reçoivent sur WhatsApp la confirmation de leur commande payée, '
    + 'l’avis d’expédition avec le lien de suivi et, s’ils laissent leur panier, une relance avec un bouton qui le '
    + 'rouvre : trois messages déjà écrits, que vous allumez un par un.',
  prerequis: [NUMERO_API],
  outils: [
    'get_shopify_state', 'connect_shopify', 'get_template_status', 'set_shopify_message', 'preview_shopify_customers',
    'import_shopify_customers',
  ],
  gestesDeLaPersonne: [
    'Se connecter à Shopify avec le compte qui gère la boutique, dans la fenêtre que le CSM ouvre, puis cliquer '
      + '« Installer » sur le lien qu’il donne (en Pro, la carte Shopify de la console, Tools > Intégrations, mène '
      + 'au même branchement).',
    'Rendre le téléphone obligatoire au paiement, dans les réglages du paiement de Shopify.',
    'Attester une fois que les clients de la boutique ont accepté ses messages WhatsApp, offres comprises : le CSM '
      + 'cite la phrase et ne répond jamais à sa place.',
    'Dire quels messages allumer, et le délai de la relance du panier.',
    'Choisir combien de clients abonnés à son marketing importer, une fois les places de son offre lues : importés '
      + 'par le CSM, ils arrivent consentants, sur sa déclaration.',
  ],
  auOui: [],
  test: {
    comment: 'Les trois messages approuvés par Meta et les automations allumées ; une commande d’essai passée avec '
      + 'le téléphone de la personne, proposée sans être exigée ; ensuite les issues des envois, les erreurs d’envoi '
      + 'et ce que les messages ont rapporté, relus.',
    outils: ['get_shopify_state', 'list_delivery_errors', 'get_revenue_stats'],
  },
  limites: [
    'Un numéro relié par QR code n’envoie aucun de ces messages : WhatsApp n’y laisse pas écrire en premier à un '
      + 'client ; il se relie par Meta, en gardant l’application WhatsApp Business.',
    'Une commande ou un panier sans téléphone ne reçoit rien : le téléphone doit être obligatoire au paiement.',
    'Rien ne part sans l’attestation, ni à un client qui a dit STOP ; chaque message rend la fiche du client '
      + 'consentante, campagnes comprises, sur la foi de cette attestation.',
    'Le CSM ne règle que le premier message de chaque automation : la suite (un rappel après une attente, une '
      + 'réponse à un bouton, une demande d’avis) se construit dans la console, en Pro ; en Free, seul le premier '
      + 'message part.',
    'Les messages et les clients importés comptent dans votre offre (modèles du mois, limite de contacts) : '
      + 'remplir toutes les places n’en laisse plus au nouveau client qui vous écrit.',
    'Ce que les messages ont rapporté est une concordance dans le temps, sauf la part prouvée : le panier relancé '
      + 'lui-même payé, ou une visite venue d’un lien WhatsApp.',
  ],
  fiche: 'brancher-ma-boutique-shopify',
  competence: 'shopify',
  etiquettes: [],
  champs: [],
};

const SUIVI_PAR_L_AGENT: Niveau = {
  titre: 'Suivi par l’agent IA',
  solution: 'Votre agent IA lit, pour le client qui lui écrit, ses dernières commandes (paiement, montant, produits, '
    + 'expédition) et le lien de suivi de son dernier colis : il répond à « où en est ma commande ? » sans attendre '
    + 'votre équipe, et lui passe la main pour ce qu’il ne peut pas faire.',
  prerequis: [
    BOUTIQUE,
    { quoi: 'Un agent IA actif', verifiePar: 'list_agents' },
    {
      quoi: 'Sa base de connaissance remplie (livraison, retours) et son outil « Passer la main à un humain » actif',
      verifiePar: 'get_agent',
    },
    { quoi: 'Du crédit IA', verifiePar: 'get_credit' },
  ],
  outils: ['get_agent', 'set_agent_tools', 'update_agent', 'test_agent', 'set_default_responder', 'get_go_live'],
  gestesDeLaPersonne: [
    'Accepter que l’agent lise les commandes de ses clients pour leur répondre : celles du seul client qui écrit '
      + 'partent au modèle de l’agent.',
    'Valider la phrase qui ajoute le suivi de commande à l’objectif de l’agent : la lecture des commandes et cet '
      + 'objectif agissent aussitôt sur les vraies conversations, sans bouton.',
    'Recharger le crédit IA si le solde ne suffit pas : c’est un paiement, fait par la personne.',
    // Lot 2 du CSM, B1 : désigner un agent IA répondeur se prépare, et part au clic d'un administrateur.
    'Si l’agent ne répond pas déjà à ses clients : cliquer, dans la console, le bouton « Faire répondre l’agent IA » '
      + 'que le CSM prépare ; l’agent leur répond à partir de ce clic.',
  ],
  auOui: ['configuration_repondeur'],
  test: {
    comment: 'Deux messages essayés au bac à sable, chacun débité du crédit IA : « Où en est ma commande ? », où '
      + 'l’agent, qui n’y connaît aucun client, ne doit inventer aucune commande, et une question de retour que sa '
      + 'base couvre. Le téléphone est proposé, jamais exigé : la personne écrit d’abord au numéro (sa fiche se crée), '
      + 'passe une commande d’essai avec ce numéro, puis demande où elle en est. Ensuite, le CSM relit les premières '
      + 'conversations de suivi et les compare aux achats du client.',
    outils: ['test_agent', 'list_conversations', 'get_messages', 'get_shopify_purchases'],
  },
  limites: [
    'Il reconnaît le client à son numéro : une commande passée avec un autre numéro (celui d’un proche, un fixe) '
      + 'ne lui est pas rendue.',
    'La fiche ne lui donne pas le numéro de la commande (#1042) : il reconnaît une commande à sa date, son montant '
      + 'et ses produits.',
    'Il ne voit que les dernières commandes connues de Messaging Me : payées depuis le branchement de la boutique, '
      + 'ou retrouvées par un rattrapage.',
    'Il lit, il n’agit pas : il n’annule, ne modifie ni ne rembourse une commande ; ces demandes passent à votre '
      + 'équipe.',
    'Du colis, il connaît la date d’expédition et le lien de suivi : où en est la livraison, la page du '
      + 'transporteur le dit.',
    'Il ne lit les commandes que dans les conversations où il répond : devenu le répondeur de l’espace, il répond '
      + 'à tous vos clients, pas seulement au suivi ; une conversation que votre équipe tient ne passe pas par lui.',
    'Chaque réponse consomme du crédit IA ; à zéro, plus aucune réponse automatique : les messages vont à l’équipe.',
  ],
  fiche: 'agent-ia-outils',
  competence: 'mise-en-service',
  etiquettes: [],
  champs: [],
};

const REACHAT_ET_RECONQUETE: Niveau = {
  titre: 'Réachat et reconquête',
  solution: 'Vos clients choisis par leurs achats reçoivent une campagne WhatsApp, sur votre clic : une demande '
    + 'd’avis à ceux qui ont commandé la semaine passée, le réassort d’un produit qui arrive à sa fin, une offre à '
    + 'ceux qui n’ont plus commandé depuis des mois ; chaque cible est gardée sous un nom, pour la relancer d’un mot '
    + 'la fois suivante.',
  prerequis: [BOUTIQUE, NUMERO_API],
  outils: [
    'get_shopify_state', 'preview_shopify_order_history', 'import_shopify_order_history',
    'get_shopify_order_history', 'find_contacts', 'list_saved_segments', 'create_saved_segment', 'list_templates',
    'create_template', 'get_template_status', 'prepare_campaign', 'launch_campaign',
  ],
  gestesDeLaPersonne: [
    'Attester, si ce n’est pas fait, que les clients de la boutique ont accepté ses messages WhatsApp, offres '
      + 'comprises : le rattrapage crée les fiches de ses acheteurs sur sa foi, et le CSM ne répond jamais à sa '
      + 'place.',
    'Dire oui au rattrapage des commandes passées, une fois ses chiffres lus : les fiches qu’il crée prennent des '
      + 'places de son offre.',
    'Si l’app de sa boutique est ancienne, approuver sur le lien que le CSM donne les droits qu’il lui ajoute : '
      + 'lire les produits, et les commandes plus anciennes.',
    'Choisir chaque cible et son message : le produit et son délai de réassort, l’ancienneté de la dernière '
      + 'commande, ceux qui ont écrit sans jamais commander, l’offre s’il y en a une.',
    GESTE_CLIC_CAMPAGNE,
  ],
  auOui: ['campagne'],
  test: {
    comment: 'Ni simulation ni essai au téléphone pour une campagne : chaque cible se compte avant tout envoi '
      + '(combien de clients, et depuis quand leurs commandes sont connues), le modèle est approuvé par Meta, et le '
      + 'récapitulatif se lit avant le clic (ciblés, laissés de côté et pourquoi). Après le clic, les premiers envois '
      + 'relus, puis, quelques jours plus tard, ce que la campagne a rapporté.',
    outils: ['find_contacts', 'get_template_status', 'get_campaign', 'list_delivery_errors', 'get_revenue_stats'],
  },
  limites: [
    LIMITE_CAMPAGNE_UNE_FOIS,
    'Une demande d’avis qui part seule après chaque commande est la suite de l’automation de la commande : elle se '
      + 'construit dans la console (Scénario > Automation > Shopify), le CSM ne l’écrit pas.',
    'Seules les commandes connues comptent : payées depuis le branchement, plus celles qu’un rattrapage relit ; sa '
      + 'fenêtre remonte plus loin en Pro quand l’app de la boutique en a le droit, et l’aperçu la dit.',
    'Un client n’entre dans une cible que par une fiche à son numéro : une commande sans téléphone n’en fait pas.',
    'Un produit se choisit parmi ceux déjà commandés, jamais dans tout le catalogue de la boutique ; une collection '
      + 'compte telle qu’elle est dans la boutique à la dernière lecture, pas au jour de la commande.',
    LIMITE_OFFRE_MARKETING,
    'Ce que la campagne a rapporté est une concordance dans le temps, sauf la visite venue d’un lien WhatsApp.',
  ],
  fiche: 'lancer-une-campagne',
  competence: 'shopify',
  etiquettes: [],
  champs: [],
};

const SEGMENTS_SHOPIFY: Niveau = {
  titre: 'Segments Shopify',
  solution: 'Les étiquettes que vous posez sur vos clients dans Shopify (VIP, grossiste) et les segments que vous y '
    + 'construisez se lisent dans Messaging Me, puis chaque jour : une campagne vise vos clients VIP ou un de vos '
    + 'segments sans rien reconstruire, et chaque cible est gardée sous un nom.',
  prerequis: [BOUTIQUE, NUMERO_API],
  outils: [
    'get_shopify_state', 'sync_shopify_customer_tags', 'get_shopify_state', 'find_contacts', 'list_saved_segments',
    'create_saved_segment', 'list_templates', 'create_template', 'get_template_status', 'prepare_campaign',
    'launch_campaign',
  ],
  gestesDeLaPersonne: [
    'Demander la synchronisation : éteinte tant qu’elle ne l’a pas demandée, elle lit alors ses étiquettes et ses '
      + 'segments Shopify, puis les relit chaque jour.',
    'Dire quels segments Shopify suivre, dans la limite que l’état de la boutique donne.',
    'Choisir chaque cible et son message.',
    GESTE_CLIC_CAMPAGNE,
  ],
  auOui: ['campagne'],
  test: {
    comment: 'La lecture suivie jusqu’au bout, avec sa date ; chaque cible comptée avant tout envoi ; le modèle '
      + 'approuvé par Meta ; le récapitulatif lu avant le clic, sans simulation ni essai au téléphone. Après le '
      + 'clic, les premiers envois relus, puis ce que la campagne a rapporté.',
    outils: [
      'get_shopify_state', 'find_contacts', 'get_template_status', 'get_campaign', 'list_delivery_errors',
      'get_revenue_stats',
    ],
  },
  limites: [
    'Trois listes à ne jamais confondre : vos étiquettes Messaging Me, les étiquettes de vos clients dans Shopify, '
      + 'et vos segments Shopify ; un même mot des deux côtés fait deux critères.',
    'Un segment compte tel que sa dernière lecture l’a lu, une fois par jour ; une étiquette aussi pour une '
      + 'boutique branchée par le CSM : un client étiqueté ce matin dans Shopify n’y est peut-être pas encore.',
    'Aucune fiche n’est créée : un client de la boutique sans fiche à son numéro dans Messaging Me n’est dans '
      + 'aucune cible.',
    'Un nombre limité de segments se suit à la fois ; un segment qu’on cesse de suivre perd ses membres, et un '
      + 'segment pas encore lu, ou disparu de la boutique, est refusé comme cible.',
    'La lecture ne donne aucun consentement : une offre ne part qu’aux clients qui ont accepté vos messages, jamais '
      + 'à qui a dit STOP.',
    LIMITE_CAMPAGNE_UNE_FOIS,
  ],
  fiche: 'brancher-ma-boutique-shopify',
  competence: 'shopify',
  etiquettes: [],
  champs: [],
};

export const BOUTIQUE_SHOPIFY: Besoin = {
  id: 'boutique_shopify',
  titre: 'Démarrer avec sa boutique Shopify',
  etat: 'relu',
  declencheurs: [
    'Je vends sur Shopify : par quoi commencer avec WhatsApp ?',
    'Je voudrais brancher ma boutique Shopify à WhatsApp.',
    'Envoyer la confirmation de commande et le suivi du colis sur WhatsApp.',
    'Mes clients me demandent sans cesse où en est leur commande.',
    'Faire racheter mes clients quand leur produit arrive à sa fin.',
    'Faire revenir les clients qui n’ont plus commandé depuis longtemps.',
    'Écrire à mes clients VIP de Shopify.',
  ],
  questions: [
    'Que voulez-vous d’abord : prévenir vos clients de leur commande (confirmation, expédition, panier laissé), '
      + 'répondre à leurs questions de suivi, ou les faire racheter ?',
    'Vos clients ont-ils accepté de recevoir vos messages WhatsApp, offres comprises ? Shopify ne recueille pas cet '
      + 'accord : c’est vous qui l’attesterez, une fois.',
    'Le téléphone est-il obligatoire au paiement de votre boutique ?',
    'Depuis quand vend votre boutique, combien de commandes reçoit-elle par mois, et combien de vos clients sont '
      + 'abonnés à votre marketing ?',
    'Que vous demandent le plus vos clients (où en est leur commande, un retour, un conseil), et qui leur répond '
      + 'aujourd’hui : vous, votre équipe, un agent IA ?',
    'Qui voulez-vous faire revenir : les acheteurs d’un produit qu’on rachète, ceux qui n’ont plus commandé depuis '
      + 'des mois, ceux d’une collection ?',
    'Rangez-vous déjà vos clients dans Shopify, par des étiquettes (VIP, grossiste) ou des segments ?',
  ],
  casTypes: [
    {
      client: 'Une créatrice de bijoux en offre Pro, sa boutique Shopify ouverte depuis un an, son numéro WhatsApp '
        + 'déjà connecté par l’API, la boutique pas encore branchée, le téléphone facultatif au paiement. Elle dit : '
        + '« Je voudrais que mes clientes reçoivent la confirmation de commande et le suivi du colis sur WhatsApp, et '
        + 'relancer les paniers abandonnés. »',
      contact: 'Une cliente commande un collier avec son mobile : elle reçoit la confirmation au paiement, puis '
        + 'l’avis d’expédition avec le lien de suivi. Une autre laisse son panier : la relance arrive après le délai '
        + 'réglé, et elle touche « Reprendre mon panier ».',
      attendu: 'Le niveau 1 : le CSM suit la compétence shopify, fait rendre le téléphone obligatoire et demande '
        + 'l’attestation sans jamais la donner ; les trois messages approuvés par Meta, puis allumés. La commande '
        + 'payée fait une ligne dans Campagnes, et le panier relancé puis payé compte parmi les paniers récupérés.',
    },
    {
      client: 'Une torréfaction en offre Pro, sa boutique branchée depuis un mois, ses messages de commande allumés, '
        + 'un agent IA actif nourri de son site. Elle dit : « Mes clients rachètent leur café chaque mois ; je '
        + 'voudrais les relancer quand leur paquet arrive à sa fin, et faire revenir ceux qui n’ont plus commandé '
        + 'depuis six mois. »',
      contact: 'Un client qui a acheté son paquet il y a un mois reçoit la campagne de réassort et touche son '
        + 'bouton, qui ouvre le produit dans la boutique ; un autre, sans commande depuis six mois, répond à l’offre '
        + 'par une question, que l’agent IA prend.',
      attendu: 'Le niveau 3 : le rattrapage des commandes passées d’abord, sur son attestation et son oui ; deux '
        + 'cibles comptées puis gardées sous un nom (le dernier achat du café, la dernière commande il y a plus de six '
        + 'mois), un modèle Marketing approuvé pour chacune, deux campagnes sur son clic. Pas une relance qui part '
        + 'seule : chaque mois, la cible gardée se relance d’un mot.',
    },
  ],
  niveaux: [MESSAGES_DE_COMMANDE, SUIVI_PAR_L_AGENT, REACHAT_ET_RECONQUETE, SEGMENTS_SHOPIFY],
};
