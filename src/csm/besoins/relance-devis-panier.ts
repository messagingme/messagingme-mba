import { CHAMP_DERNIER_MESSAGE, type Recette, type SourceRecette } from '../../workflow/recette';
import type { Besoin } from '../types';

/**
 * Relancer un devis ou un panier (décision 1 du lot 2), premier jet du 2026-12-03. La relance de panier SHOPIFY
 * renvoie à la compétence `shopify` du plugin, qui la mène déjà : le niveau 4 n'en écrit que l'aiguillage
 * (`Niveau.competence`), et son essai réel attend un espace qui a une boutique. Le devis s'écrit niveau par niveau ;
 * un panier d'une autre boutique n'a que la relance à la main (niveau 1), sa relance automatique part au Support
 * (décision 6).
 *
 * Les niveaux 2 et 3 partagent leur mécanique : un champ « date et heure » (`devis_envoye_le`) que la personne
 * remplit (niveau 2) ou que son logiciel de devis remplit par un webhook (niveau 3), lu par une automation « après
 * une date » (`avant_date`, sens « après ») qui lance la relance. Pas une étiquette : posée par le CSM, elle ne
 * déclencherait rien (`tag_conversation`, `tag_contacts`), quand une date s'écrit par la fiche, par le CSM ou par un
 * webhook, et qu'une date vidée annule la relance sans laisser d'état à nettoyer au devis suivant.
 *
 * Le PDF du devis part avec la relance quand la personne le veut (plan du 2026-12-25) : donné à chaque envoi au niveau 1,
 * lu sur la fiche (`pdf_du_devis`) au niveau 2. La recette type reste celle SANS PDF : seul le modèle change. 🔴 Pas au
 * niveau 3 : notre webhook n'efface jamais un champ, donc un devis arrivé sans son PDF ferait repartir celui du précédent.
 */

/**
 * Le délai de la relance type, en jours. 🔴 Il est DEUX FOIS dans ce que le CSM construit : le délai de l'automation
 * (« N jours après Devis envoyé le ») et la durée de la condition « a écrit depuis le devis » ci-dessous. Changer
 * l'un sans l'autre relancerait un client qui a répondu, ou laisserait sans relance un client qui n'a rien dit.
 */
const DELAI_JOURS = 3;

/** Ce que la relecture du code a sorti d'un commentaire : le délai, deux fois dans ce que le CSM construit, dit au CSM. */
const CONSTRUCTION_DU_DELAI = [
  `La condition « a écrit depuis le devis » compte ${DELAI_JOURS} jours, le délai de l’automation qui lance la relance (`
    + `« ${DELAI_JOURS} jours après » la date du devis). Un autre délai, celui que la personne a dit, se change aux deux `
    + 'endroits : sinon un client qui a répondu serait relancé, ou un client muet ne le serait pas.',
  'Dites l’heure de la relance : elle part à l’heure notée pour le devis, plus le délai, même le soir ou le week-end '
    + '(un devis noté à 21 h est relancé à 21 h). Une heure notée à la main peut être celle où relancer, 10 h par exemple.',
] as const;

/** Qui essaie vient presque toujours d'écrire au numéro : sa relance ne partait pas, sans que rien l'annonce (essai du 2026-12-27). */
const ESSAI_AU_TELEPHONE = `L’essai sur un téléphone : la relance ne part pas vers quelqu’un qui a écrit à ce numéro depuis moins de `
  + `${DELAI_JOURS} jours. Dites-le avant de proposer l’essai, et prenez un téléphone qui n’a pas écrit (celui d’un collègue). Pour ne `
  + `pas attendre, notez sur sa fiche une date de devis d’il y a ${DELAI_JOURS} jours, un quart d’heure plus tard que l’heure actuelle.`;

/** Le niveau branché seul : c'est un logiciel ou une passerelle qui appelle le webhook (essai 353). */
const DELAI_DANS_L_AUTOMATION = 'Le délai vit dans l’automation de Messaging Me, jamais dans une passerelle : le logiciel '
  + '(ou Make) appelle à chaque devis envoyé, sans attendre ni relire les devis en attente (un Make réglé pour n’envoyer '
  + 'que les devis de trois jours doublerait le délai).';

/** Le même modèle, que son PDF vienne de l'envoi ou de la fiche : son fichier d'exemple part en validation chez Meta. */
const EXEMPLE_TEMOIN = 'l’adresse d’un devis témoin sans nom de client (celle que donne un dépôt dans la médiathèque suffit), '
  + 'que personne ne reçoit';

/** Le PDF lu sur la fiche, quand la relance part seule. */
const PDF_SUR_LA_FICHE = 'Avec le PDF du devis : créez le champ pdf_du_devis, de type lien, puis le modèle avec un en-tête '
  + `DOCUMENT, header_url étant ${EXEMPLE_TEMOIN}, et document_from_field à « pdf_du_devis » ; la recette ne change que par le `
  + 'nom du modèle. La simulation ne montre pas le PDF : l’essai sur le téléphone de la personne, si.';

const PDF_ENSEMBLE = 'À chaque devis dont la personne vous parle, écrivez son nom, la date et l’adresse du PDF en une fois '
  + '(create_contact, qui met à jour la fiche déjà là). Un devis sans PDF pour un client déjà relancé : videz d’abord '
  + 'pdf_du_devis (update_contact, clear_fields), sinon celui du devis précédent repartirait.';

const LIMITES_DU_PDF = [
  'Avec le PDF : une nouvelle date notée sans changer le PDF ferait repartir celui du devis précédent. Changez les deux, ou videz '
    + '« PDF du devis » ; un client dont la fiche n’a pas de PDF ne reçoit rien, et le Journal des erreurs le signale.',
  'Le PDF, 5 Mo au plus, reste dans la médiathèque, que votre équipe voit : gardez-le jusqu’à la relance, puis supprimez-le.',
] as const;

/**
 * La relance type : lancée par l'automation à l'échéance, elle ne part pas si le client a écrit depuis le devis, puis
 * envoie le modèle à trois réponses en un clic. 🔴 Sans attente des heures d'ouverture devant le modèle : une RECETTE
 * dont une attente précède le premier envoi est refusée (`ouvertureApi`), et celle d'avant l'a été à l'essai 353 ; la
 * console, elle, publie un tel scénario pour une automation, mais le CSM écrit par la recette. La relance part donc à
 * l'heure de la date du devis, plus le délai.
 */
const relanceDeDevis = (nom: string, modele: string, variables: Record<string, SourceRecette>): Recette => ({
  nom,
  entree: {
    condition: [{
      nom: 'A écrit depuis le devis',
      clauses: [{
        champ: CHAMP_DERNIER_MESSAGE, operateur: 'newer_than', duree: { valeur: DELAI_JOURS, unite: 'days' },
      }],
    }],
    sinon: {
      template: { nom: modele, langue: 'fr', variables },
      boutons: [
        {
          texte: 'Je valide le devis',
          suite: {
            action: [{ etiquette: 'devis_accepte' }],
            suite: {
              message: { texte: 'Merci ! Nous revenons vers vous très vite pour la suite.' },
              suite: { humain: {} },
            },
          },
        },
        { texte: 'J’ai une question', suite: { humain: {} } },
        {
          texte: 'Pas pour le moment',
          suite: { message: { texte: 'C’est noté, merci de votre réponse. Nous restons à votre disposition.' } },
        },
      ],
      autre_reponse: { humain: {} },
    },
  },
});

const DEVIS_ACCEPTE = {
  nom: 'devis_accepte',
  luPar: 'le bilan de la relance (`list_tags` compte les clients qui ont validé en un clic), et l’équipe, '
    + 'sur la conversation',
} as const;
const DEVIS_ENVOYE_LE = {
  nom: 'devis_envoye_le',
  luPar: 'l’automation « après une date » qui lance la relance (un champ « date et heure », seul type '
    + 'qu’elle lit)',
} as const;

const PDF_DU_DEVIS = {
  nom: 'pdf_du_devis',
  luPar: 'l’en-tête du modèle de relance (un champ « lien », l’adresse du PDF), seulement si le devis part en pièce jointe',
} as const;

export const RELANCE_DEVIS_PANIER: Besoin = {
  id: 'relance_devis_panier',
  titre: 'Relancer un devis ou un panier',
  etat: 'relu',
  declencheurs: [
    'Mes clients ne répondent pas à mes devis.',
    'Je n’ai pas le temps de relancer mes devis un par un.',
    'Je voudrais que mes devis sans réponse soient relancés automatiquement.',
    'Relancer les paniers abandonnés de ma boutique.',
    'Beaucoup de clients remplissent leur panier sans commander.',
  ],
  questions: [
    'Que voulez-vous relancer : des devis envoyés, ou des paniers abandonnés de votre boutique en ligne ?',
    'Pour un panier : votre boutique est-elle sur Shopify, ou sur une autre plateforme (laquelle ?) ?',
    'Pour un devis : avec quel logiciel le faites-vous, et avec quelle offre ?',
    'Le devis est-il un PDF, et voulez-vous qu’il parte avec la relance ?',
    'Combien de devis envoyez-vous par semaine, et au bout de combien de jours les relancez-vous aujourd’hui ?',
    'Avez-vous le mobile de vos clients, et ont-ils accepté de recevoir vos messages sur WhatsApp ?',
    'Quand un client répond à la relance, qui lui répond : vous, votre équipe, ou votre agent IA ?',
  ],
  outilsDuClient: ['devis', 'boutique'],
  casTypes: [
    {
      client: 'Un menuisier-agenceur en offre Pro : il fait ses devis dans son logiciel de facturation et les '
        + 'envoie en PDF par e-mail, avec le mobile de chaque client. « Mes clients ne répondent pas à mes '
        + 'devis, et je n’ai pas le temps de les relancer. »',
      contact: 'Une cliente reçoit la relance trois jours après le devis de sa cuisine, sans avoir écrit '
        + 'entre-temps, et touche « J’ai une question ».',
      attendu: 'Le niveau 2, la date notée sur la fiche à chaque devis, avec le PDF du devis si le client le veut (le niveau 3 '
        + 'si son logiciel sait appeler un webhook, avec le lien du devis) ; le parcours passe la conversation à l’équipe.',
    },
    {
      client: 'Une marque de cosmétiques en offre Pro, qui vend sur sa boutique Shopify et voit beaucoup de '
        + 'paniers sans commande. « Je voudrais relancer les paniers abandonnés de ma boutique. »',
      contact: 'Un client laisse son panier après avoir saisi son téléphone au paiement ; la relance arrive '
        + 'après le délai réglé, il touche le bouton qui rouvre son panier et commande.',
      attendu: 'Le niveau 4 : le CSM suit la compétence shopify, qui branche la boutique et allume la relance '
        + 'après l’attestation du marchand ; le panier relancé puis payé compte parmi les paniers récupérés.',
    },
  ],
  niveaux: [
    {
      titre: 'Simple',
      solution: 'Un modèle de relance approuvé par Meta, avec des réponses en un clic, que vous envoyez '
        + 'vous-même au client dont le devis (ou le panier) attend, depuis sa conversation dans l’Inbox ; '
        + 'le CSM peut aussi préparer chaque envoi, avec le PDF du devis si vous voulez, que vous validez d’un clic.',
      prerequis: [{ quoi: 'Un numéro WhatsApp connecté', verifiePar: 'get_setup_state' }],
      outils: ['list_templates', 'create_template', 'get_template_status', 'send_template_to_contact'],
      gestesDeLaPersonne: [
        'Au moment de relancer, envoyer le modèle depuis la conversation du client dans l’Inbox de la console (ou '
          + 'depuis sa fiche, « Ouvrir la conversation »).',
        'Ou demander au CSM de préparer l’envoi, puis cliquer son bouton : ce clic déclare que le client a '
          + 'accepté vos messages.',
        'Pour joindre le PDF du devis : l’ajouter à la médiathèque (à partir de l’offre Solo), ou en donner une adresse publique, '
          + 'puis dire au CSM à quel client l’envoyer.',
      ],
      auOui: ['modele'],
      test: {
        comment: 'Le modèle approuvé par Meta ; un premier envoi au téléphone de la personne, proposé sans être '
          + 'exigé ; après les premières vraies relances, le journal des envois relu.',
        outils: ['get_template_status', 'list_delivery_errors'],
      },
      limites: [
        'Rien ne part tout seul : chaque relance est un geste, et un devis oublié n’est pas relancé.',
        'Sans la console (depuis Claude ou Codex), chaque relance passe par le CSM et le bouton de son envoi.',
        'Les réponses en un clic n’ont pas de suite : elles arrivent dans la conversation, où l’équipe ou le '
          + 'répondeur les prend.',
        'Pour un panier, c’est à vous de repérer dans votre boutique les paniers abandonnés et le téléphone du '
          + 'client.',
        'Meta décide de la catégorie du modèle : une relance de panier est Marketing, et ne s’envoie qu’à un '
          + 'client qui a accepté vos messages.',
        'Avec le PDF du devis, 5 Mo au plus, la relance ne part que par le CSM : l’Inbox refuse ce modèle.',
      ],
      fiche: 'faire-approuver-un-modele',
      construction: [
        'Si la personne y passe en cours de route (« je relancerai moi-même »), dites-le avant de continuer : plus aucune relance '
          + 'ne part seule, et le PDF se donne à chaque envoi au lieu d’être lu sur la fiche. Elle choisit en le sachant.',
        `Avec le PDF du devis : un modèle à en-tête DOCUMENT, header_url étant ${EXEMPLE_TEMOIN}, et per_recipient_document à `
          + 'true ; puis, à chaque relance, l’adresse du PDF du client dans document_url et un nom lisible dans '
          + 'document_filename.',
      ],
      etiquettes: [],
      champs: [],
    },
    {
      titre: 'Programmée',
      solution: 'Vous notez la date d’envoi du devis sur la fiche du client, ou vous la dites au CSM, et '
        + 'Messaging Me le relance tout seul quelques jours après, sauf s’il vous a écrit entre-temps ; ses '
        + 'réponses en un clic passent à votre équipe.',
      prerequis: [{ quoi: 'Un numéro WhatsApp connecté', verifiePar: 'get_setup_state' }],
      outils: [
        'list_fields', 'create_field', 'create_contact', 'update_contact', 'list_templates', 'create_template', 'get_template_status',
        'list_tags', 'create_scenario', 'simulate_scenario', 'propose_go_live', 'list_automations', 'create_automation',
        'update_automation',
      ],
      gestesDeLaPersonne: [
        'Après chaque devis envoyé, remplir « Devis envoyé le » sur la fiche du client, son nom compris, dans la '
          + 'console, ou le dire au CSM.',
        'Pour joindre le PDF : à chaque devis, l’ajouter à la médiathèque et dire au CSM à quel client il est, au lieu de noter '
          + 'la date seule.',
        'Si le devis est signé avant la relance, vider ce champ : rien ne part.',
        'Si Meta classe le modèle en Marketing : cocher, dans la console, la case d’accord marketing de '
          + 'l’automation, seulement si ses clients ont accepté ses messages (le CSM ne la coche jamais).',
      ],
      auOui: ['publier', 'configuration_automation'],
      test: {
        comment: 'Les deux cas types simulés : un client qui valide en un clic, un autre qui pose une question ; '
          + 'le téléphone proposé, jamais exigé (une date d’essai sur la fiche de la personne) ; après le clic, '
          + 'les premières relances relues.',
        outils: ['simulate_scenario', 'get_contact_journey', 'list_system_errors', 'list_delivery_errors'],
      },
      limites: [
        'Une relance par devis : une autre se programme en notant une nouvelle date.',
        'Un devis signé par un autre canal est relancé quand même tant que la date reste sur la fiche : la '
          + 'vider l’arrête.',
        'Elle ne part pas si le client vous a écrit pendant le délai, ni si quelqu’un de l’équipe tient sa '
          + 'conversation au moment prévu.',
        'Elle part à l’heure notée pour le devis, plus le délai, même le soir ou le week-end : un devis noté à 21 h '
          + 'est relancé à 21 h. Attendre l’ouverture n’est pas possible ici, une recette ne commençant pas par une '
          + 'attente.',
        'Une date déjà dépassée du délai ne relance rien : les devis anciens ne sont pas rattrapés.',
        'Un client sans nom sur sa fiche ne la reçoit pas : la variable du nom resterait vide.',
        'Meta décide de la catégorie du modèle : classé Marketing, il ne part qu’aux clients qui ont donné '
          + 'leur accord.',
        ...LIMITES_DU_PDF,
      ],
      fiche: 'declencher-un-scenario-automatiquement',
      construction: [...CONSTRUCTION_DU_DELAI, ESSAI_AU_TELEPHONE, PDF_SUR_LA_FICHE, PDF_ENSEMBLE],
      recette: relanceDeDevis('Relance de devis', 'relance_devis', { 1: { attribut: 'name' } }),
      etiquettes: [DEVIS_ACCEPTE],
      champs: [DEVIS_ENVOYE_LE, PDF_DU_DEVIS],
    },
    {
      titre: 'Branchée',
      solution: 'Votre logiciel de devis prévient Messaging Me à chaque devis envoyé : la fiche du client se '
        + 'crée ou se remplit toute seule (date, numéro et lien du devis), et la relance part quelques jours '
        + 'après, avec le numéro et le lien.',
      prerequis: [{ quoi: 'Un numéro WhatsApp connecté', verifiePar: 'get_setup_state' }],
      outils: [
        'list_fields', 'create_field', 'list_incoming_webhooks', 'create_incoming_webhook',
        'get_incoming_webhook', 'update_incoming_webhook', 'list_templates',
        'create_template', 'get_template_status', 'list_tags', 'create_scenario', 'simulate_scenario',
        'propose_go_live', 'list_automations', 'create_automation', 'update_automation',
      ],
      gestesDeLaPersonne: [
        'Brancher l’adresse du webhook sur son logiciel de devis, de la façon que le CSM indique pour son outil (le '
          + 'plus souvent une passerelle comme Make, qui relit aussi le portable du client), pour qu’il l’appelle à '
          + 'chaque devis envoyé : le téléphone du client, son nom, la date et l’heure d’envoi, le numéro et le lien du '
          + 'devis.',
        'Générer le secret du webhook dans la console (page Webhooks, le webhook, « Générer un secret », sous '
          + '« Secret (facultatif) » ; il ne s’affiche qu’une fois) et le faire envoyer par la passerelle dans l’en-tête '
          + 'X-Webhook-Secret : sans lui, qui connaît l’adresse fait partir des relances.',
        'Envoyer un devis d’essai : le CSM lit ce que le logiciel a envoyé, puis range chaque valeur à sa place.',
        'Dire si les clients de ce logiciel ont accepté ses messages WhatsApp : le webhook le déclare en son nom.',
        'Si un devis est signé avant la relance, vider « Devis envoyé le » sur la fiche du client.',
      ],
      auOui: ['publier', 'configuration_automation'],
      test: {
        comment: 'Un devis d’essai envoyé par le logiciel : l’appel est arrivé et la fiche porte la date, le '
          + 'numéro et le lien ; puis les deux cas types simulés ; après le clic, les premières relances relues.',
        outils: [
          'get_incoming_webhook', 'get_contact', 'simulate_scenario', 'get_contact_journey', 'list_system_errors',
        ],
      },
      limites: [
        'Il faut un logiciel de devis qui sait appeler une adresse web à chaque devis envoyé, directement ou '
          + 'par un outil qui le relie ; sinon, le niveau 2.',
        'La date doit arriver avec son heure : une date seule, ou écrite 03/12/2026, est refusée, et ce devis '
          + 'n’est pas relancé ; l’essai le montre.',
        'Le webhook ne sait pas effacer une date : un devis signé n’arrête la relance que si vous videz la date '
          + 'sur la fiche, ou si le client vous a écrit.',
        'Le lien du devis part dans le message : quiconque le reçoit voit le devis.',
        'Le PDF du devis ne se joint pas ici, le message en porte le lien : un devis arrivé sans son PDF ferait repartir celui du '
          + 'précédent. Pour le joindre, le niveau 2.',
        'Pour le reste, celles du niveau 2 : une relance par devis, l’heure de l’échéance, et la catégorie que Meta '
          + 'donne au modèle.',
      ],
      fiche: 'recevoir-des-donnees-par-webhook',
      construction: [...CONSTRUCTION_DU_DELAI, ESSAI_AU_TELEPHONE, DELAI_DANS_L_AUTOMATION],
      recette: relanceDeDevis('Relance de devis avec son lien', 'relance_devis_lien', {
        1: { attribut: 'name' }, 2: { champ: 'numero_du_devis' }, 3: { champ: 'lien_du_devis' },
      }),
      etiquettes: [DEVIS_ACCEPTE],
      champs: [
        DEVIS_ENVOYE_LE,
        { nom: 'numero_du_devis', luPar: 'la variable {{2}} du modèle de relance' },
        { nom: 'lien_du_devis', luPar: 'la variable {{3}} du modèle de relance (un champ « lien », https seulement)' },
      ],
    },
    {
      titre: 'Panier Shopify',
      solution: 'Votre boutique Shopify prévient Messaging Me de chaque panier abandonné, et une relance '
        + 'WhatsApp part au client après le délai que vous réglez, avec un bouton qui rouvre son panier ; '
        + 'le CSM suit sa compétence shopify, qui branche la boutique et règle la relance.',
      prerequis: [{
        quoi: 'Un numéro WhatsApp connecté par l’API officielle, pas relié par QR code',
        verifiePar: 'get_setup_state',
      }],
      outils: ['get_shopify_state', 'connect_shopify', 'get_template_status', 'set_shopify_message'],
      gestesDeLaPersonne: [
        'Se connecter à Shopify avec le compte qui gère la boutique, dans la fenêtre que le CSM ouvre, puis '
          + 'cliquer « Installer » sur le lien qu’il donne.',
        'Rendre le téléphone obligatoire au paiement, dans les réglages du paiement de Shopify.',
        'Attester une fois que les clients de la boutique ont accepté ses messages WhatsApp, offres comprises : '
          + 'le CSM ne répond jamais à sa place.',
      ],
      auOui: [],
      test: {
        comment: 'Le message de relance approuvé par Meta et l’automation allumée ; un panier d’essai laissé '
          + 'avec le téléphone de la personne, proposé sans être exigé ; ensuite les relances envoyées, les '
          + 'erreurs d’envoi et les paniers récupérés relus.',
        outils: ['get_shopify_state', 'list_delivery_errors', 'get_revenue_stats'],
      },
      limites: [
        'Shopify seulement : une boutique sur une autre plateforme n’a pas de relance de panier automatique au '
          + 'catalogue ; en attendant, la relance à la main du niveau 1, et le besoin part au Support.',
        'Un panier sans téléphone n’est jamais relancé : le téléphone doit être obligatoire au paiement.',
        'Une relance par panier, après le délai réglé, et aucune si une commande en est sortie entre-temps.',
        'Une relance de panier est un message Marketing : rien ne part sans l’attestation du marchand, et un '
          + 'client qui a dit STOP ne reçoit rien.',
      ],
      fiche: 'brancher-ma-boutique-shopify',
      competence: 'shopify',
      etiquettes: [],
      champs: [],
    },
  ],
};
