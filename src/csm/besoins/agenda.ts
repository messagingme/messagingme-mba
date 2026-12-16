import { CODE_DATE_LISIBLE } from '../date-lisible';
import type { Besoin } from '../types';

/**
 * Faire prendre rendez-vous, l'agenda (décision 1 du lot 2) : le rendez-vous se prend depuis WhatsApp. Premier jet
 * de la livraison 3 (2026-12-03), repris de l'exemple à quatre niveaux du cadrage et vérifié contre le produit :
 *  - « Simple » (le lien sous un bouton) et « Suivi » (le webhook de l'agenda, la confirmation, le rappel la veille)
 *    tiennent tels quels ;
 *  - « Dans la conversation » (l'agent IA réserve) tient par un connecteur API, pour un agenda ouvert par une clé ;
 *  - le « Formulaire » du cadrage sort : un formulaire WhatsApp ne lit pas les créneaux d'un agenda (aucun formulaire
 *    relié à un serveur ne se construit ici). À sa place, la demande par formulaire que l'équipe confirme, pour qui
 *    n'a pas d'agenda en ligne ; plus simple que le suivi, elle passe au deuxième rang.
 * Une date arrive au format international, souvent en heure universelle, et une variable de modèle la montrerait telle
 * quelle : le bloc « Fonction JS » de la recette du Suivi la met en français (`CODE_DATE_LISIBLE`), et la confirmation
 * dit le jour et l'heure (demande de Julien du 2026-12-04). Un échec du bloc vide son champ : la confirmation part
 * alors sans l'heure plutôt que pas du tout.
 * La relance de qui n'a pas réservé (pilote Calendly du CSM, la demande type du brief : « relancez ceux qui n'ont pas
 * réservé 24 heures après le premier message ») entre au Suivi avec Calendly le 2026-12-15, après le lot E qui la met
 * aussi dans la console ; le délai se compte depuis l'invitation envoyée, et le CSM le fait confirmer.
 */

/** Ce que `get_setup_state` dit des modèles : ni `carte_meta_a_regler`, ni `credit_whatsapp_epuise`. */
const MODELES_QUI_PARTENT = 'Des modèles qui partent : ni carte à régler chez Meta, ni ligne de crédit épuisée';

export const AGENDA: Besoin = {
  id: 'agenda',
  titre: 'Faire prendre rendez-vous',
  etat: 'relu',
  declencheurs: [
    'Je voudrais que mes clients prennent rendez-vous par WhatsApp.',
    'Et pour mon agenda ?',
    'Est-ce que je peux mettre mon lien de réservation sur WhatsApp ?',
    'On me demande des rendez-vous sur WhatsApp, je réponds à chaque fois à la main.',
    'Est-ce que mon agent peut prendre les rendez-vous lui-même ?',
  ],
  questions: [
    'Comment vos clients prennent-ils rendez-vous aujourd’hui : un outil de réservation en ligne (lequel, et avec '
      + 'quelle offre ?), le téléphone, un agenda papier ?',
    'Avez-vous une page de réservation, avec une adresse que l’on peut donner à vos clients ?',
    'Votre outil de réservation demande-t-il le numéro de portable de vos clients ?',
    'Que doit recevoir votre client sur WhatsApp : seulement de quoi réserver, ou aussi une confirmation et un '
      + 'rappel ?',
    'Avec Calendly : faut-il relancer ceux qui n’ont pas réservé, et au bout de combien de temps après le message qui '
      + 'les invite ?',
    'Votre agent IA doit-il proposer les créneaux libres et réserver lui-même ? Votre outil de réservation a-t-il '
      + 'une API, avec une clé ?',
    'Sans agenda en ligne : qui confirme les demandes dans votre équipe, et en combien de temps ?',
  ],
  outilsDuClient: ['agenda'],
  casTypes: [
    {
      client: 'Une ostéopathe seule à son cabinet, en offre Pro, dont l’agent IA répond déjà sur WhatsApp ; ses '
        + 'patients réservent sur un outil en ligne qui prévient une adresse à chaque réservation et à chaque '
        + 'annulation. « Je voudrais que mes patients prennent rendez-vous par WhatsApp, et qu’ils reçoivent un '
        + 'rappel. »',
      contact: 'Un patient écrit « Bonjour, je voudrais un rendez-vous » et reçoit le bouton. Sa réservation arrive '
        + 'par le webhook (une création, puis, au second essai, une annulation). Au rappel de la veille, il répond '
        + '« Je dois annuler ».',
      attendu: 'Le Suivi, avec le Simple ; Dans la conversation seulement si son outil a une API à clé, dit comme '
        + 'tel. La création fait partir la confirmation, l’annulation efface la date sans rien envoyer, et « Je dois '
        + 'annuler » passe le patient à l’équipe.',
    },
    {
      client: 'Un garage indépendant en offre Pro, deux mécaniciens, sans agenda en ligne : les rendez-vous se '
        + 'notent au téléphone. « Mes clients me demandent des rendez-vous sur WhatsApp, je voudrais que ce soit '
        + 'plus simple. »',
      contact: 'Une cliente écrit « Bonjour, c’est pour un rendez-vous vidange » et remplit le formulaire (jeudi, le '
        + 'matin, une vidange) ; un autre client répond par écrit au lieu de le remplir.',
      attendu: 'Le Formulaire : sans lien de réservation ni agenda en ligne, ni le Simple ni le Suivi ne '
        + 's’appliquent. Les deux contacts arrivent à l’équipe, dans « À traiter », la demande rangée sur la fiche.',
    },
  ],
  niveaux: [
    {
      titre: 'Simple',
      solution: 'Le contact qui écrit « rendez-vous » (ou un autre mot que vous choisissez) reçoit aussitôt un message '
        + 'avec un bouton « Prendre rendez-vous » qui ouvre votre page de réservation. Un message rapide, puisqu’il vient '
        + 'd’écrire : ni modèle, ni revue de Meta, ni accord marketing à attester.',
      prerequis: [{ quoi: 'Un numéro WhatsApp connecté et actif', verifiePar: 'get_setup_state' }],
      outils: [
        'list_automations', 'create_scenario', 'simulate_scenario', 'create_automation', 'propose_go_live',
        'update_automation',
      ],
      gestesDeLaPersonne: [
        'Donner l’adresse de votre page de réservation (Calendly, Google Agenda ou l’outil de votre métier).',
      ],
      auOui: ['publier', 'configuration_automation'],
      test: {
        comment: 'Simuler le scénario (le bouton part), puis, une fois en ligne, proposer d’écrire « rendez-vous » '
          + 'depuis votre téléphone et relire les premiers envois.',
        outils: ['simulate_scenario', 'get_contact_journey', 'list_delivery_errors'],
      },
      limites: [
        // Essai C1 (n° 358) : avec Calendly branché, la limite d'avant contredisait le rattachement que le bouton fait.
        'Sans l’intégration Calendly, le rendez-vous reste dans votre agenda : Messaging Me ne sait ni qui a réservé, ni '
          + 'pour quand. Branchée, la réservation faite depuis le bouton se rattache à la fiche du client (le niveau Suivi '
          + 's’en sert).',
        'Le mot-clé ne comprend pas la demande : il part pour « je ne pourrai pas venir à mon rendez-vous », pas '
          + 'pour « je voudrais passer mardi ».',
        'Pendant qu’un membre de votre équipe tient la conversation, le mot-clé ne déclenche rien.',
        'Le bouton répond à un client qui vient d’écrire. Inviter un client qui n’a pas écrit demande un modèle, que '
          + 'Meta classe le plus souvent en marketing : il ne part alors qu’aux fiches qui ont donné leur accord.',
      ],
      fiche: 'declencher-un-scenario-automatiquement',
      // Essai 353 : l'invitation était un modèle, reclassé en marketing par Meta, donc muet pour un client sans accord.
      construction: [
        'L’adresse du bouton est un exemple, que le serveur accepte : remplacez-la par la page de réservation que la '
          + 'personne donne, ouverte d’abord pour voir qu’elle mène bien à la réservation, et écrite en entier (une '
          + 'variable {{…}} y est refusée). Avec Calendly, son lien de réservation ; si l’intégration Calendly est '
          + 'branchée (le niveau Suivi), le bouton y ajoute de quoi rattacher le rendez-vous au contact.',
      ],
      recette: {
        nom: 'Prendre rendez-vous',
        entree: {
          message: {
            texte: 'Choisissez votre créneau en un clic :',
            lien: { texte: 'Prendre rendez-vous', url: 'https://calendly.com/votre-page' },
          },
        },
      },
      etiquettes: [],
      champs: [],
    },
    {
      titre: 'Formulaire',
      solution: 'Sans agenda en ligne : le contact qui écrit « rendez-vous » reçoit un formulaire WhatsApp (le jour '
        + 'et le moment qui l’arrangent, le motif) ; sa demande, ou ce qu’il écrit à la place, arrive à votre '
        + 'équipe, qui confirme le créneau dans la conversation.',
      prerequis: [{ quoi: 'Un numéro WhatsApp connecté et actif', verifiePar: 'get_setup_state' }],
      outils: [
        'list_fields', 'create_field', 'list_whatsapp_forms', 'create_whatsapp_form', 'publish_whatsapp_form',
        'list_automations', 'create_scenario', 'simulate_scenario', 'create_automation', 'propose_go_live',
        'update_automation',
      ],
      gestesDeLaPersonne: [
        'Confirmer chaque demande dans la conversation, depuis « À traiter » dans l’Inbox, ou proposer un autre '
          + 'créneau.',
      ],
      auOui: ['publication_formulaire', 'publier', 'configuration_automation'],
      test: {
        comment: 'Simuler un formulaire rempli, puis une réponse écrite à la place : les deux finissent chez '
          + 'l’équipe. Une fois en ligne, proposer de remplir le formulaire depuis votre téléphone, et relire les '
          + 'premiers envois.',
        outils: ['simulate_scenario', 'get_contact_journey', 'list_delivery_errors'],
      },
      limites: [
        'Le formulaire ne connaît pas vos disponibilités : c’est une demande, que votre équipe confirme ou déplace. Y '
          + 'montrer les vrais créneaux de votre agenda demande un développement : une demande au Support.',
        'Aucun rappel ne part : le jour demandé n’a pas d’heure, et le créneau confirmé ne s’écrit pas tout seul '
          + 'sur la fiche.',
        'Un formulaire publié ne se modifie plus : le changer, c’est en publier une copie et la mettre dans le '
          + 'scénario.',
        'Le mot-clé ne comprend pas la demande : il part pour tout message qui contient « rendez-vous ».',
      ],
      fiche: 'creer-un-formulaire-whatsapp',
      etiquettes: [],
      champs: [
        { nom: 'jour_souhaite', luPar: 'votre équipe, sur la fiche du contact, quand elle confirme le créneau' },
        { nom: 'moment_souhaite', luPar: 'votre équipe, sur la fiche du contact, quand elle confirme le créneau' },
        { nom: 'motif_rdv', luPar: 'votre équipe, sur la fiche du contact, pour prévoir la durée du rendez-vous' },
      ],
    },
    {
      titre: 'Suivi',
      solution: 'Votre agenda prévient Messaging Me de chaque réservation et de chaque annulation (Calendly par notre '
        + 'intégration, sans webhook à poser ; un autre agenda par son webhook) : le contact '
        + 'reçoit sur WhatsApp une confirmation qui dit le jour et l’heure (« lundi 7 décembre à 14 h »), puis un '
        + 'rappel la veille, à durée de validité courte pour ne jamais '
        + 'arriver après le rendez-vous, dont le bouton « Je dois annuler » passe la conversation à votre équipe. Avec '
        + 'Calendly, une relance part aussi à qui n’a pas réservé dans le délai choisi après le message qui l’invite. Il '
        + 'complète le Simple sans l’exiger.',
      prerequis: [
        { quoi: 'Un numéro WhatsApp connecté et actif', verifiePar: 'get_setup_state' },
        { quoi: MODELES_QUI_PARTENT, verifiePar: 'get_setup_state' },
      ],
      outils: [
        'get_calendly_state', 'list_fields', 'create_field', 'list_templates', 'create_template', 'create_incoming_webhook',
        'get_incoming_webhook', 'update_incoming_webhook', 'create_scenario', 'simulate_scenario',
        'get_template_status', 'list_automations', 'create_automation', 'propose_go_live', 'update_incoming_webhook',
        'update_automation',
      ],
      gestesDeLaPersonne: [
        'Avec Calendly (un compte gratuit suffit) : créer un jeton personnel dans Calendly, menu de votre profil > '
          + 'Developer > onglet Personal access tokens > « Create personal access token » ; à l’étape « Portées du '
          + 'jeton », garder cochés Planification, Gestion des utilisateurs et Webhooks. Puis le coller dans Tools > '
          + 'Intégrations > Calendly (il ne passe jamais par le CSM), et envoyer votre lien de réservation dans un bouton '
          + 'de Messaging Me.',
        'Avec un autre agenda : brancher l’adresse donnée par le CSM sur votre agenda, de la façon qu’il vous indique pour votre outil (un '
          + 'écran, une commande ou une passerelle comme Make), pour les réservations et les annulations, et y faire '
          + 'demander le numéro de portable.',
        'Faire une réservation d’essai avec votre propre portable, pour que le CSM lise ce que l’agenda envoie.',
        'Dire si votre page de réservation recueille l’accord marketing de vos clients : sans lui, rien n’est déclaré, '
          + 'et la confirmation et le rappel, des modèles Service, partent quand même.',
      ],
      auOui: ['publier', 'configuration_webhook', 'configuration_automation'],
      test: {
        comment: 'Simuler les deux scénarios : une réservation (la confirmation part), une annulation (la date '
          + 's’efface, rien ne part), le rappel et « Je dois annuler » (l’équipe reprend). La réservation d’essai se '
          + 'relit sur le webhook ; une fois en ligne, relire les premiers envois. Une annulation ne laisse pas de '
          + 'parcours (`get_contact_journey` n’en montre rien) : elle se vérifie sur la fiche, la date vide.',
        outils: ['simulate_scenario', 'get_incoming_webhook', 'get_contact_journey', 'get_contact', 'list_delivery_errors'],
      },
      limites: [
        'Hors Calendly, votre agenda doit prévenir une adresse (un webhook) à chaque réservation, avec le numéro du '
          + 'contact : tous ne le font pas.',
        'Avec Calendly, seul un rendez-vous pris par le lien d’un bouton de Messaging Me se rattache au contact.',
        'Une réservation prise moins d’un jour avant n’a pas de rappel : une échéance déjà passée n’envoie rien.',
        'Tant qu’un membre de votre équipe tient la conversation, ni la confirmation ni le rappel ne partent.',
        'Une annulation n’efface le rappel que si l’agenda la signale. Hors Calendly, la fiche garde un rendez-vous, le '
          + 'dernier réservé : un client qui en tient deux n’a le rappel que du dernier, et l’annulation de l’un efface la '
          + 'date de l’autre. Un report par Google Agenda est une nouvelle réservation, l’ancienne restant tant que le '
          + 'client ne l’annule pas : s’il réserve le nouveau créneau avant d’annuler l’ancien, le nouveau n’a pas de rappel.',
        'La relance de qui n’a pas réservé ne vit qu’avec Calendly, et ne voit que les réservations faites depuis le '
          + 'bouton du message : un contact qui réserve autrement est relancé quand même.',
      ],
      fiche: 'recevoir-des-donnees-par-webhook',
      // Le scénario que lance chaque appel du webhook ; ce que la recette ne dit pas est dans `construction`.
      construction: [
        'Le webhook se règle sans anti-rebond, `cooldown_seconds: 0`, dans le même `update_incoming_webhook` que son '
          + 'scénario : par défaut, le scénario d’un webhook ne repart pas pour le même contact pendant une heure, et une '
          + 'annulation faite dans l’heure qui suit la réservation serait ignorée, le rappel partant quand même. Le prix : '
          + 'chaque mise à jour de l’événement chez l’agenda (une retouche de l’organisateur) relance la confirmation.',
        'La recette est le scénario que lance chaque appel du webhook. « cancel » y est un exemple : la valeur qui signale '
          + 'une annulation se lit dans l’appel réel de l’agenda (`get_incoming_webhook`).',
        'Le rappel est un second scénario, lancé par une automation « 1 jour avant » le champ « date_rdv » : le modèle '
          + '« rappel_rdv » (catégorie Service, validité de 12 heures au plus), dont la variable lit « date_rdv_lisible » et '
          + 'dont le bouton « Je dois annuler » mène à l’équipe.',
        'Avec Calendly, ni webhook ni cette recette : les automations de Calendly (RDV pris, déplacé, annulé) lancent les '
          + 'scénarios, le rappel est une automation « avant une date » sur la date du rendez-vous de Calendly, et la date '
          + 'en clair est déjà sur la fiche (`get_calendly_state`).',
        'Avec Calendly, la relance de qui n’a pas réservé est une automation `calendly_sans_rdv` : le scénario et le bloc '
          + 'qui envoient l’invitation (le bouton Calendly), un délai compté depuis l’invitation envoyée (le dire à la '
          + 'personne, et le faire confirmer s’il change qui sera relancé), puis un scénario de relance, un autre que celui '
          + 'de l’invitation, qui commence par un modèle. Elle ne relance que les invitations envoyées après sa création, une '
          + 'fois par contact tant qu’il n’a pas réservé ; `get_calendly_state` dit ce qu’elle a décidé, et la carte '
          + 'Calendly de la console aussi.',
      ],
      recette: {
        nom: 'Réservation reçue',
        entree: {
          condition: [{
            nom: 'Annulation',
            clauses: [{ champ: 'evenement_agenda', operateur: 'contains', valeur: 'cancel' }],
            suite: { action: [{ vider_champs: ['date_rdv'] }] },
          }],
          sinon: {
            fonction_js: { code: CODE_DATE_LISIBLE, source: 'date_rdv', champ: 'date_rdv_lisible' },
            suite: {
              condition: [{
                nom: 'Date illisible',
                clauses: [{ champ: 'date_rdv_lisible', operateur: 'empty' }],
                suite: {
                  template: { nom: 'confirmation_rdv', langue: 'fr', variables: { 1: { texte: 'à la date choisie' } } },
                },
              }],
              sinon: {
                template: { nom: 'confirmation_rdv', langue: 'fr', variables: { 1: { champ: 'date_rdv_lisible' } } },
              },
            },
          },
        },
      },
      etiquettes: [],
      champs: [
        { nom: 'date_rdv', luPar: 'l’automation « 1 jour avant date_rdv », qui envoie le rappel' },
        {
          nom: 'date_rdv_lisible',
          luPar: 'la variable des modèles confirmation_rdv et rappel_rdv, qui disent le jour et l’heure',
        },
        {
          nom: 'evenement_agenda',
          luPar: 'la condition du scénario « Réservation reçue » : une annulation efface date_rdv',
        },
      ],
    },
    {
      titre: 'Dans la conversation',
      solution: 'Votre agent IA cherche les créneaux libres dans votre agenda, en propose quelques-uns au contact et '
        + 'réserve celui qu’il choisit, sans quitter la conversation.',
      prerequis: [
        { quoi: 'Un agent IA actif qui répond à vos clients', verifiePar: 'get_setup_state' },
        { quoi: 'Du crédit IA pour les échanges de l’agent', verifiePar: 'get_credit' },
      ],
      outils: [
        'get_agent', 'list_automations', 'list_connector_systems', 'create_connector_system',
        'update_connector_system', 'test_connector_system', 'list_connector_calls', 'create_connector_call',
        'test_connector_call', 'attach_connector_call', 'update_agent_tool', 'test_agent',
      ],
      gestesDeLaPersonne: [
        'Créer une clé d’API dans votre outil de réservation, et la coller sur la page Connecteurs API de la '
          + 'console : elle ne passe jamais par le CSM.',
        'Essayer dans la console l’appel qui réserve (l’essai réserve pour de vrai), puis annuler ce rendez-vous '
          + 'dans votre agenda.',
        'Relire ce que chaque outil enverra à votre agenda (le nom et le numéro du contact), avant que le CSM les '
          + 'active à votre nom.',
      ],
      auOui: [],
      test: {
        comment: 'Essayer l’appel des créneaux, une lecture ; au bac à sable, un contact fictif demande un '
          + 'rendez-vous : la recherche part pour de vrai, la réservation est simulée. Une fois actif, proposer un '
          + 'vrai rendez-vous depuis votre téléphone, puis relire les appels en échec.',
        outils: ['test_connector_call', 'test_agent', 'list_system_errors'],
      },
      limites: [
        'Votre outil de réservation doit avoir une API qui donne les créneaux libres et prend une réservation, '
          + 'ouverte par une clé : un agenda qui ne s’ouvre que par une connexion Google ou Microsoft ne se branche '
          + 'pas.',
        'L’agent réserve ce que le contact accepte : un malentendu sur l’heure fait un vrai rendez-vous, à reprendre '
          + 'dans votre agenda.',
        'Une automation au mot « rendez-vous » passe avant l’agent : elle s’éteint avant d’activer ces outils.',
        'Chaque échange de l’agent dépense du crédit IA.',
        'Sans le Suivi, ni confirmation ni rappel sur WhatsApp : la réservation vit dans votre agenda.',
      ],
      fiche: 'brancher-un-connecteur-api',
      etiquettes: [],
      champs: [],
    },
  ],
};
