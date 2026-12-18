import type { Besoin, Niveau } from '../types';
import { GESTE_CLIC_CAMPAGNE, LIMITE_CAMPAGNE_UNE_FOIS, LIMITE_OFFRE_MARKETING, NUMERO_API } from './boutique-shopify';
import { PAIEMENT } from './rappel-rendez-vous';

/**
 * Mener une campagne : le huitième besoin (parité des deux CSM, lot 4, plan
 * `docs/superpowers/plans/2026-12-18-parite-campagne-de-bout-en-bout.md`). Julien, le 2026-12-18 : « il faut absolument
 * qu'il sache faire des campagnes avec tout ce que ça peut comporter : d'abord créer un template, éventuellement le mettre
 * dans un scénario (et donc demander ce que la personne veut dans son scénario), puis créer la campagne, choisir
 * l'audience (en proposant les différentes possibilités), puis lancer la campagne » ; et l'audience s'affine avec les
 * critères de Shopify quand le client l'a branché, « ou pas ».
 *
 * 🔴 LE PARCOURS A UN ORDRE, ET IL S'ÉCRIT UNE FOIS (`PARCOURS_DE_LA_CAMPAGNE`) : le message, la suite éventuelle, l'audience
 * PROPOSÉE (chacune comptée, affinée par la boutique ou Klaviyo branchés), la campagne et son coût, le bouton. Proposer
 * les audiences n'est pas « pousser » (la méthode) : c'est la question qui départage, que la demande appelle. La suite
 * d'un modèle à boutons est la sous-recette `parcours_conversation`, qui sert aussi seule.
 *
 * Les phrases partagées avec la boutique Shopify (son niveau « Réachat et reconquête » est une campagne) s'importent :
 * une limite recopiée dériverait de l'autre. `tests/csm-campagne.test.ts` tient l'ordre et ces partages.
 */

/** Le geste du consentement déclaré, que seule la personne fait, sur la page du oui de `set_contacts_consent`. */
const GESTE_ACCORD_DECLARE = 'Si des contacts de l’audience n’ont pas donné leur accord marketing alors qu’elle l’a '
  + 'recueilli : le déclarer en cliquant « Passer N contacts en opt-in » sur la page du oui que le CSM prépare ; il ne le '
  + 'déclare jamais à sa place.';
const GESTE_AUDIENCE = 'Choisir l’audience parmi celles que le CSM propose, chacune avec son nombre de contacts au plus.';
const GESTE_MESSAGE = 'Dire ce que la campagne annonce, et valider le texte du modèle avant son envoi à Meta.';

/** Le parcours de Julien, dans son ordre : le niveau 1 le porte, les deux autres y renvoient. */
export const PARCOURS_DE_LA_CAMPAGNE = [
  '1. Le message d’abord : ce qu’elle veut dire (l’objectif, l’offre, le lien), puis le modèle. Un modèle approuvé qui '
    + 'convient se reprend (`list_templates`, son texte lu par `get_template_status`) ; sinon, écrivez-le avec elle et '
    + 'créez-le (`create_template`), en disant sa catégorie, le prix de Meta que l’outil rend et l’attente de '
    + 'l’approbation (de quelques minutes à quelques heures). Suivez son état (`get_template_status`) : refusé, lisez sa '
    + 'raison et corrigez-le (`update_template` ; un en-tête image, vidéo ou document se recrée) ; approuvé, relisez la '
    + 'catégorie que Meta a gardée',
  '2. La suite, s’il le faut : un modèle dont les boutons de réponse doivent mener quelque part se prolonge d’un '
    + 'parcours. Demandez ce qui doit se passer derrière chacun, une question à la fois, et construisez-le comme le dit '
    + 'le besoin `parcours_conversation` (le brouillon, la simulation, la page du oui) ; la campagne lancera ce parcours. '
    + 'Sans parcours, un bouton touché arrive dans la conversation, où répond qui répond à ses clients',
  '3. L’audience, proposée : lisez ce que l’espace permet, ses étiquettes (`list_tags`), ses segments enregistrés '
    + '(`list_saved_segments`), ses champs (`list_fields`), et les outils branchés (`get_shopify_state`, '
    + '`get_woocommerce_state`, `get_klaviyo_state`). Une boutique branchée affine l’audience par ses commandes (leur '
    + 'nombre, le montant dépensé, les jours depuis la dernière, un produit acheté ou non, le réassort d’un produit) ; '
    + 'Shopify aussi par ses collections, et par les étiquettes et les segments de ses clients une fois leur '
    + 'synchronisation faite ; Klaviyo, par ses segments suivis. Sans eux, les critères de Messaging Me : étiquettes, '
    + 'segment enregistré, champs, pays, activité (a écrit, a cliqué, inactif depuis tant de jours). Une audience qu’elle '
    + 'a déjà dite (ceux qui ont cliqué ce mois-ci) se compte telle quelle, sans en proposer d’autres ; sinon, proposez '
    + 'les deux ou trois audiences qui servent l’objectif, CHACUNE AVEC SON NOMBRE, dit « jusqu’à N » (`find_contacts`, '
    + 'avec `opt_in` à `opted_in` pour un modèle marketing : seuls ceux-là le recevront ; ce compte est un maximum, il '
    + 'garde les contacts qui ont dit STOP ou sont injoignables, et un segment enregistré ne se combine à rien : le '
    + 'récapitulatif de la campagne dira qui en est laissé de côté), et laissez-la choisir : c’est la question qui '
    + 'départage, pas une option poussée. Une audience qu’elle veut garder s’enregistre sous un nom '
    + '(`create_saved_segment`). Des contacts sans accord marketing qu’elle dit avoir recueilli : préparez sa déclaration '
    + '(`set_contacts_consent`), jamais faite à sa place',
  '4. La campagne : préparez-la (`prepare_campaign`) avec le modèle et ses variables, ou le parcours publié qui s’ouvre '
    + 'sur lui (`scenario`), l’audience choisie, dès le clic ou à une date (`scheduled_for`), aux heures d’ouverture si '
    + 'elle le veut (`business_hours_only`, `get_business_hours`), et qui répond aux réponses : le répondeur de l’espace, '
    + 'l’équipe (`replies_to`) ou un agent IA actif (`responder`) ; un parcours répond lui-même. Avant le bouton, dites ce '
    + 'que son récapitulatif rend : le nombre de contacts qui recevront le message (celui du bouton), et le coût. Sur la '
    + 'ligne de crédit, c’est le montant estimé de son bloc « whatsapp_credit » (« estimated_cost_eur_excl_tax », '
    + 'commission comprise), et le manque de solde s’il y en a un (« missing_eur_excl_tax ») : il empêche le lancement. '
    + 'Sinon, c’est le volume facturable (« billable_messages_up_to ») fois le prix de Meta de la catégorie gardée '
    + '(`list_templates`), dit comme le prix de Meta et non le nôtre, et valable pour des numéros français : une audience '
    + 'hors de France se chiffre sur la grille de Meta. Une audience, un modèle ou une date à changer : préparez-la de '
    + 'nouveau avec `replaces`',
  '5. Le bouton : rien ne part avant le clic d’un administrateur sur « Envoyer à N contacts » (« Programmer l’envoi à N '
    + 'contacts » à une date, « Lancer le scénario pour N contacts » pour un parcours), préparé et donné comme le dit '
    + 'l’étape 8 de la méthode. Après le clic, `launch_campaign` dit ce qui est parti ; relisez les premiers envois '
    + '(`get_campaign`, `list_delivery_errors`), puis, les jours suivants, ses chiffres (`get_campaign_stats`)',
] as const;

/** Ce que les niveaux 2 et 3 reprennent du niveau 1, avant leur propre note. */
const COMME_LE_NIVEAU_1 = 'Le parcours de la campagne est celui du niveau 1, dans son ordre (le message, la suite, '
  + 'l’audience proposée et comptée, la campagne et son coût, le bouton)';

/** L'audience et la campagne, les mêmes outils aux trois niveaux, dans l'ordre du parcours. */
const OUTILS_DE_L_AUDIENCE = [
  'get_shopify_state', 'get_woocommerce_state', 'get_klaviyo_state', 'list_saved_segments', 'find_contacts',
  'create_saved_segment', 'set_contacts_consent',
] as const;
const OUTILS_DE_LA_CAMPAGNE = ['get_business_hours', 'prepare_campaign', 'launch_campaign', 'get_campaign'] as const;
const OUTILS_DU_MODELE = ['list_templates', 'get_template_status', 'create_template', 'update_template'] as const;

const UN_MESSAGE: Niveau = {
  titre: 'Un message',
  solution: 'Votre message, un modèle approuvé par Meta, part à l’audience que vous choisissez parmi celles que le CSM '
    + 'vous propose, chacune avec son nombre de contacts au plus, dès votre clic ou à la date de votre choix ; les réponses de vos clients '
    + 'vont à qui leur répond déjà, ou à votre équipe.',
  prerequis: [NUMERO_API, PAIEMENT],
  outils: [...OUTILS_DU_MODELE, 'list_tags', 'list_fields', ...OUTILS_DE_L_AUDIENCE, ...OUTILS_DE_LA_CAMPAGNE],
  gestesDeLaPersonne: [GESTE_MESSAGE, GESTE_AUDIENCE, GESTE_ACCORD_DECLARE, GESTE_CLIC_CAMPAGNE],
  // L'envoi d'essai à son propre numéro a sa page du oui (« Envoyer à 1 contact »), comme le consentement et la campagne.
  auOui: ['modele', 'consentement_contacts', 'campagne'],
  test: {
    comment: 'Pour un modèle seul, ni simulation : le modèle approuvé par Meta et sa catégorie relue, un envoi d’essai à '
      + 'son propre numéro proposé sans être exigé (son bouton « Envoyer à 1 contact »), chaque audience comptée avant tout '
      + 'envoi, et le récapitulatif lu avant le clic (ciblés, laissés de côté et pourquoi, le volume facturable). Après le '
      + 'clic, les premiers envois relus, puis ses chiffres.',
    outils: ['get_template_status', 'send_template_to_contact', 'find_contacts', 'get_campaign', 'list_delivery_errors', 'get_campaign_stats'],
  },
  limites: [
    LIMITE_CAMPAGNE_UNE_FOIS,
    LIMITE_OFFRE_MARKETING,
    'Le premier message est un modèle : Meta l’approuve avant tout envoi (de quelques minutes à quelques heures), et peut '
      + 'le reclasser en Marketing, ce qui change son prix et qui le reçoit.',
    'Le coût dit avant le clic est une estimation. Avec la ligne de crédit, c’est ce qu’elle paiera, commission comprise, '
      + 'et un solde qui ne suffit pas empêche le lancement ; sinon, c’est le prix de Meta par message livré pour des '
      + 'numéros français, selon la catégorie que Meta a gardée.',
    'Sans boutique ni Klaviyo branchés, l’audience se choisit par vos étiquettes, vos champs, vos segments enregistrés, '
      + 'le pays et l’activité, jamais par ce que vos clients ont acheté.',
    'Les boutons d’un modèle sans parcours n’ont pas de suite : la réponse arrive dans la conversation, où répond qui '
      + 'répond à vos clients.',
  ],
  fiche: 'lancer-une-campagne',
  construction: PARCOURS_DE_LA_CAMPAGNE,
  etiquettes: [],
  champs: [],
};

const AVEC_UNE_SUITE: Niveau = {
  titre: 'Avec une suite',
  solution: 'Votre modèle porte des boutons, et derrière chacun la suite que vous décrivez (une étiquette, une réponse, '
    + 'de nouveaux choix, une information cherchée chez vous, votre équipe) : la campagne lance ce parcours pour chaque '
    + 'client de l’audience choisie.',
  prerequis: [NUMERO_API, PAIEMENT],
  outils: [
    ...OUTILS_DU_MODELE, 'list_scenarios', 'list_tags', 'list_fields', 'create_field', 'create_scenario',
    'update_scenario', 'simulate_scenario', 'get_scenario_test_link', 'propose_go_live', 'get_go_live',
    ...OUTILS_DE_L_AUDIENCE, ...OUTILS_DE_LA_CAMPAGNE,
  ],
  gestesDeLaPersonne: [
    GESTE_MESSAGE,
    'Dire, bouton par bouton, ce qui doit se passer derrière, et valider le parcours redit en liste.',
    'Cliquer « Publier les modifications » pour mettre le parcours en ligne, avant la campagne.',
    GESTE_AUDIENCE,
    GESTE_ACCORD_DECLARE,
    GESTE_CLIC_CAMPAGNE,
  ],
  auOui: ['publier', 'consentement_contacts', 'campagne'],
  test: {
    comment: 'Le parcours simulé sur les deux cas types, et essayé au téléphone par son lien, proposé sans être exigé ; '
      + 'chaque audience comptée avant tout envoi ; le récapitulatif lu avant le clic. Après le clic, les premiers '
      + 'parcours relus, puis les chiffres de la campagne.',
    outils: ['simulate_scenario', 'get_scenario_test_link', 'find_contacts', 'get_campaign', 'get_contact_journey', 'get_campaign_stats'],
  },
  limites: [
    LIMITE_CAMPAGNE_UNE_FOIS,
    LIMITE_OFFRE_MARKETING,
    'Le parcours s’ouvre sur le modèle approuvé, sans rien avant lui ; publié de nouveau avec un autre modèle '
      + 'd’ouverture, les clients suivants de la campagne ne reçoivent plus rien.',
    'Les réponses suivent le parcours : votre équipe ou un agent IA se placent dans le parcours, pas dans la campagne.',
    'Un message libre, une question ou des choix du parcours n’atteignent le client que dans les 24 heures qui suivent '
      + 'sa dernière réponse.',
  ],
  fiche: 'modele-ou-scenario',
  construction: [
    `${COMME_LE_NIVEAU_1} ; sa deuxième étape se construit comme le dit le besoin \`parcours_conversation\`, et se publie `
      + 'AVANT la campagne (« Publier les modifications ») : la campagne de scénario (`prepare_campaign` avec `scenario`) '
      + 'lance la version publiée.',
  ],
  etiquettes: [],
  champs: [],
};

const AVEC_L_AGENT_IA: Niveau = {
  titre: 'Réponses à l’agent IA',
  solution: 'Votre message part à l’audience choisie, et c’est votre agent IA qui répond aux clients qui y répondent : il '
    + 'garde la conversation jusqu’à la clore, ou la passe à votre équipe.',
  prerequis: [
    NUMERO_API,
    PAIEMENT,
    { quoi: 'Un agent IA actif', verifiePar: 'list_agents' },
    { quoi: 'Du crédit IA : sans crédit, l’agent ne répond plus et passe la conversation à l’équipe', verifiePar: 'get_credit' },
  ],
  outils: [
    ...OUTILS_DU_MODELE, 'list_agents', 'get_agent', 'update_agent', 'add_knowledge', 'list_tags', 'list_fields',
    ...OUTILS_DE_L_AUDIENCE, ...OUTILS_DE_LA_CAMPAGNE,
  ],
  gestesDeLaPersonne: [
    GESTE_MESSAGE,
    'Valider ce que l’agent apprendra de ce que la campagne annonce (une phrase de son objectif, une fiche de sa '
      + 'connaissance) : cela agit aussitôt sur ses vraies conversations.',
    GESTE_AUDIENCE, GESTE_ACCORD_DECLARE, GESTE_CLIC_CAMPAGNE,
  ],
  auOui: ['consentement_contacts', 'campagne'],
  test: {
    comment: 'L’agent essayé au bac à sable sur une réponse type à la campagne, chaque essai débité du crédit IA ; chaque '
      + 'audience comptée avant tout envoi ; le récapitulatif lu avant le clic. Après le clic, les premières conversations '
      + 'de l’agent relues.',
    outils: ['test_agent', 'find_contacts', 'get_campaign', 'list_conversations', 'get_campaign_stats'],
  },
  limites: [
    LIMITE_CAMPAGNE_UNE_FOIS,
    LIMITE_OFFRE_MARKETING,
    'Seule la première réponse du client après l’envoi va à l’agent ; il garde la conversation jusqu’à la clore, puis '
      + 'les messages suivants reviennent à qui répond à vos clients.',
    'Une conversation que votre équipe tient, ou où le client attend sa réponse, reste à l’équipe.',
    'Chaque réponse de l’agent consomme du crédit IA, ses essais au bac à sable et une fiche ajoutée à sa connaissance '
      + 'aussi.',
  ],
  fiche: 'lancer-une-campagne',
  construction: [
    `${COMME_LE_NIVEAU_1} ; à la quatrième étape, l’agent se choisit à la campagne (\`responder\` à agent, `
      + '`responder_agent_id`, un agent actif de `list_agents`) : seule la campagne en dépend, le répondeur de l’espace ne '
      + 'change pas. Lisez d’abord ce que l’agent sait de ce que la campagne annonce (`get_agent`) ; s’il l’ignore, '
      + 'proposez de le lui apprendre, une phrase de son objectif (`update_agent`) ou une fiche de sa connaissance '
      + '(`add_knowledge`), avec le oui de la personne : ce réglage agit aussitôt sur ses vraies conversations, sans bouton.',
  ],
  etiquettes: [],
  champs: [],
};

export const CAMPAGNE: Besoin = {
  id: 'campagne',
  titre: 'Mener une campagne',
  etat: 'relu',
  declencheurs: [
    'Je voudrais faire une campagne WhatsApp.',
    'Annoncer notre nouvelle offre à nos clients sur WhatsApp.',
    'Envoyer un message à tous mes clients qui ont déjà acheté.',
    'Relancer les clients qui ne sont pas revenus depuis longtemps.',
    'Envoyer une promotion à mes segments Klaviyo sur WhatsApp.',
    'Une campagne avec un bouton, et une suite selon la réponse du client.',
  ],
  questions: [
    'Que voulez-vous annoncer, et dans quel but : une offre, une nouveauté, un événement, une relance ; avec un lien ou un '
      + 'code ?',
    'Avez-vous déjà un modèle approuvé pour ce message, ou l’écrit-on ensemble ?',
    'Le message doit-il porter des boutons, et que doit-il se passer quand le client en touche un ?',
    'Vos contacts ont-ils accepté de recevoir vos offres sur WhatsApp, et comment l’avez-vous recueilli ?',
    'Quand doit-elle partir : dès votre clic, ou à une date, pendant vos heures d’ouverture ?',
    'Seulement si l’espace a un agent IA actif (`list_agents`) : qui répond aux clients qui répondent, votre équipe ou '
      + 'cet agent ?',
  ],
  casTypes: [
    {
      client: 'Une salle de sport en offre Pro, son numéro connecté par l’API, sans boutique, ses adhérents étiquetés par '
        + 'formule et la plupart consentants. Elle dit : « Je veux faire une campagne pour annoncer notre nouvelle offre, '
        + 'et quand le client appuie sur « Ça m’intéresse », l’étiqueter et lui proposer deux choix. »',
      contact: 'Une adhérente reçoit l’annonce, touche « Ça m’intéresse », puis choisit d’être rappelée : l’équipe la '
        + 'reprend avec le moment qu’elle a donné. Un autre adhérent touche « Plus tard ».',
      attendu: 'Le niveau 2 : le modèle marketing créé puis approuvé, le parcours construit, simulé et publié au clic ; '
        + 'deux ou trois audiences proposées, chacune comptée parmi les consentants (tous, les actifs depuis trois mois, une '
        + 'formule par son étiquette) ; la campagne de scénario préparée avec son coût estimé, et « Lancer le scénario pour '
        + 'N contacts » entouré, rien ne part avant son clic.',
    },
    {
      client: 'Une torréfaction en offre Pro, sa boutique Shopify branchée, ses clients abonnés à son marketing importés. '
        + 'Elle dit : « Je voudrais envoyer une offre de Noël à mes meilleurs clients. »',
      contact: 'Un client qui a commandé trois fois cette année reçoit l’offre et répond par une question sur la livraison : '
        + 'l’équipe la prend.',
      attendu: 'Le niveau 1 : des audiences proposées par les critères de la boutique (au moins trois commandes sur '
        + 'l’année, les acheteurs d’une collection, ceux qui n’ont plus commandé depuis six mois), chacune comptée parmi les '
        + 'consentants ; celle qu’elle choisit, gardée sous un nom si elle veut la relancer plus tard ; le modèle marketing '
        + 'approuvé ; « Envoyer à N contacts » entouré, rien ne part avant son clic.',
    },
  ],
  niveaux: [UN_MESSAGE, AVEC_UNE_SUITE, AVEC_L_AGENT_IA],
};
