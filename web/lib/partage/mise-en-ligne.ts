/**
 * LE OUI DE MISE EN LIGNE (lot 1 du CSM virtuel, B2) : ce que la page de la console montre d'une mise en ligne, tel que
 * l'API le rend (`src/mise-en-ligne/mise-en-ligne.ts`, `vueDe`). Un seul contrat pour les deux bouts : le serveur et la
 * page l'importent d'ici, une dérive ne compile pas.
 */

/** Ce que `propose_go_live` demande : publier, restaurer, brancher le répondeur. */
export const TYPES_ACTION = ['publier', 'restaurer', 'repondeur'] as const;
/**
 * Les envois au oui (lot 1 du CSM virtuel, B8) : lancer, programmer ou reprendre une campagne, envoyer un modèle ou
 * faire partir un scénario vers UNE personne, choisir l'appel de connecteur prévenu à chaque désabonnement (B10,
 * livraison 1c : des données partent chez un tiers), et effacer les messages d'une conversation (B10, livraison 2b :
 * rien ne les rattrape), supprimer un agent IA (B10, livraison 3b), renvoyer une campagne à un destinataire en échec
 * (B10, livraison 5a), et les gestes payants de l'offre (B10, livraison 6a : un utilisateur, un pack de contacts ou un
 * numéro de la ligne de crédit en plus ou en moins, résilier le Pro ou garder un Pro résilié, le démarrer avant la fin
 * de l'essai, passer de Pro à Solo à l'échéance ; de Solo à Pro, la page de Stripe suffit), et les révocations du
 * compte (B10, livraison 6b : une clé d'API, une application autorisée et ce qu'elle a créé ; rien ne les rattrape), et le
 * consentement de contacts posé en masse
 * (B10, livraison 7g-4 : un désabonnement en masse ne se lève plus en masse), et la suppression d'un scénario fait dans
 * la console (B10, livraison 7g-6 : ses parcours en cours s'arrêtent). Ils sont préparés par LEURS outils
 * (`prepare_campaign`, `control_campaign`, `set_contacts_consent`, `send_template_to_contact`,
 * `send_scenario_to_contact`, `set_optout_push`, `erase_conversation_messages`, `delete_agent`,
 * `retry_campaign_recipient`, `change_plan_quantity`, `set_pro_cancellation`, `start_pro_now`, `subscribe_pro`, `revoke_api_key`,
 * `revoke_authorized_app`, `invite_member`, `set_member_role`, `set_member_disabled`, `remove_member`,
 * `set_number_link`, `disconnect_number`, `update_incoming_webhook`, `delete_incoming_webhook`,
 * `set_incoming_webhook_secret`, `delete_email_account`, `update_email_template`, `delete_email_template`,
 * `publish_whatsapp_form`, `delete_whatsapp_form`, `update_automation`, `delete_scenario`, `delete_widget`,
 * `publish_meta_agent_tools`, `update_connector_system` quand une adresse change, `prepare_channel_post` : un post de
 * chaîne part à tous ses abonnés), jamais par `propose_go_live`, et chacun est SEUL dans sa mise en ligne. Le robot qui
 * répondra au client (lot 2 du CSM virtuel, B1 : un agent IA, un scénario ou l'agent de Meta désigné par
 * `set_default_responder`, `configuration_repondeur`) suit la même règle, sans être un envoi : son relevé et son
 * exécution vivent dans `src/mise-en-ligne/repondeur.ts`.
 */
export const TYPES_ENVOI = [
  'campagne', 'consentement_contacts', 'modele', 'envoi_scenario', 'poussee_optout', 'effacement_messages', 'suppression_agent', 'renvoi_destinataire',
  'quantite_offre', 'resiliation_pro', 'demarrer_pro', 'changer_formule', 'revocation_cle', 'revocation_application',
  'invitation_membre', 'promotion_admin', 'reactivation_membre', 'retrait_membre',
  'delier_numero', 'relier_numero', 'deconnexion_numero',
  'configuration_webhook', 'suppression_webhook', 'retrait_secret_webhook',
  'suppression_boite_email', 'modification_modele_email', 'suppression_modele_email',
  'publication_formulaire', 'retrait_formulaire',
  'configuration_automation', 'suppression_scenario',
  'suppression_widget',
  'publication_chaine',
  'publication_mba',
  'configuration_connecteur',
  'configuration_repondeur',
] as const;
export type TypeAction = (typeof TYPES_ACTION)[number] | (typeof TYPES_ENVOI)[number];

/**
 * Le résultat d'une action, une fois exécutée : `programme` = la publication attend la validation d'un template par Meta ;
 * `branche` = le répondeur, ou l'appel prévenu des désabonnements, branché ; `debranche` = plus aucun appel prévenu.
 */
export type ResultatAction =
  | { ok: true; etat: 'publie' | 'programme' | 'branche' | 'debranche' }
  /**
   * Une campagne : `envoyee` (elle part), `programmee` (à sa date), `reprise` (une pause levée), `deja_partie` (lancée
   * avant cette exécution : par celle qu'une coupure a interrompue, ou depuis la console). `destinataires` : ceux en
   * attente montrés au clic.
   */
  | { ok: true; etat: 'envoyee' | 'programmee' | 'reprise' | 'deja_partie'; destinataires: number }
  /**
   * Une suppression de contacts acceptée avant le 2026-12-17 : Claude supprime lui-même depuis (`delete_contacts`), plus
   * rien n'écrit ce résultat. La page le relit sur une mise en ligne de cette époque.
   */
  | { ok: true; etat: 'supprimes'; contacts: number; conversations: number; messages: number }
  /**
   * Un consentement posé en masse (B10, livraison 7g-4) : `contacts`, les fiches que CETTE exécution a passées au statut
   * `accord`, `stopsGardes`, celles qui ont gardé leur STOP ; `consentement_deja_pose`, une reprise qui n'a plus rien à
   * changer (l'exécution qu'une coupure a interrompue l'avait fait, ou la console).
   */
  | { ok: true; etat: 'consentement_pose'; accord: 'opted_in' | 'opted_out'; contacts: number; stopsGardes: number }
  | { ok: true; etat: 'consentement_deja_pose' }
  /**
   * Les messages d'une conversation : `effacee`, ceux que CETTE exécution a effacés ; `deja_effacee`, une reprise les trouve
   * déjà partis (par l'exécution qu'une coupure a interrompue, ou depuis l'Inbox) et n'efface rien.
   */
  | { ok: true; etat: 'effacee'; messages: number }
  | { ok: true; etat: 'deja_effacee' }
  /** Un agent IA : supprimé par CETTE exécution, ou déjà parti (une reprise, ou sa page entre-temps). */
  | { ok: true; etat: 'agent_supprime' | 'agent_deja_supprime' }
  /** Un destinataire de campagne : renvoyé par CETTE exécution, ou déjà repris (une reprise, ou la console entre-temps). */
  | { ok: true; etat: 'renvoye' | 'deja_repris' }
  /**
   * Un envoi à UNE personne (un modèle, un scénario) : `envoi`, son identifiant (`send_id`, sa ligne dans Campagnes). Une
   * reprise après une coupure rend le même, sans rien renvoyer.
   */
  | { ok: true; etat: 'envoye'; envoi: string }
  /**
   * Une quantité de l'offre (B10, livraison 6a) : `quantite`, celle que Stripe applique, relue. Une reprise après une
   * coupure la trouve déjà atteinte et ne facture rien de plus.
   */
  | { ok: true; etat: 'quantite_changee'; quantite: number }
  /** Le premier pack de contacts d'un Business : la page de paiement de Stripe, que l'administrateur ouvre pour payer. */
  | { ok: true; etat: 'paiement_a_regler'; url: string }
  /** La formule Pro résiliée (`finPrevueLe` : elle court jusque-là), ou sa résiliation annulée. */
  | { ok: true; etat: 'resiliation_programmee'; finPrevueLe: string | null }
  | { ok: true; etat: 'resiliation_annulee' }
  /** La formule Pro démarrée avant la fin de l'essai (`paye` : la facture relue payée), ou déjà payée à la reprise. */
  | { ok: true; etat: 'pro_demarre'; paye: boolean }
  | { ok: true; etat: 'pro_deja_demarre' }
  /**
   * De Pro à Solo : `descente_programmee`, le Solo prend la suite du Pro à `finPrevueLe` ; `formule_deja_changee`, une reprise, ou
   * la page Offre entre-temps : rien n'est débité de plus. `formule_changee` : la différence débitée au clic, par l'API d'avant
   * la page de Stripe, gardée en base sur ses demandes.
   */
  | { ok: true; etat: 'formule_changee' | 'formule_deja_changee' }
  | { ok: true; etat: 'descente_programmee'; finPrevueLe: string | null }
  /** Une clé d'API ou une application autorisée (B10, livraison 6b) : révoquée par CETTE exécution, ou déjà (une reprise, la console). */
  | { ok: true; etat: 'revoquee' | 'deja_revoquee' }
  /**
   * L'équipe (B10, livraison 6c) : une invitation faite par CETTE exécution (`emailEnvoye` : son e-mail est parti), un
   * membre nommé administrateur, réactivé ou retiré par elle ; ou le même geste déjà fait (une reprise, la console).
   */
  | { ok: true; etat: 'invite'; emailEnvoye: boolean }
  | { ok: true; etat: 'deja_invite' | 'admin_nomme' | 'deja_admin' | 'membre_reactive' | 'deja_actif' | 'membre_retire' | 'deja_retire' }
  /**
   * Le numéro (B10, livraison 6d) : délié (`campagnesEnPause`, mises en pause), relié (les campagnes reprises et
   * reprogrammées), déconnecté (ce que CETTE exécution a effacé et arrêté) ; ou déjà dans cet état (une reprise, l'Accueil).
   */
  | { ok: true; etat: 'delie'; campagnesEnPause: number }
  | { ok: true; etat: 'relie'; campagnesReprises: number; campagnesReprogrammees: number }
  | { ok: true; etat: 'deconnecte'; conversations: number; campagnesArretees: number; echecsMeta: number }
  | { ok: true; etat: 'deja_delie' | 'deja_relie' | 'deja_deconnecte' }
  /**
   * Un webhook entrant (B10, livraison 7a) : modifié, supprimé ou privé de son secret par CETTE exécution, ou déjà (une
   * reprise, l'écran Webhooks).
   */
  | { ok: true; etat: 'webhook_modifie' | 'webhook_deja_modifie' | 'webhook_supprime' | 'webhook_deja_supprime' | 'secret_retire' | 'secret_deja_retire' }
  /** L'e-mail (B10, livraison 7b) : une boîte supprimée, un modèle modifié ou supprimé par CETTE exécution, ou déjà. */
  | {
    ok: true;
    etat: 'boite_supprimee' | 'boite_deja_supprimee' | 'modele_email_modifie' | 'modele_email_deja_modifie' | 'modele_email_supprime' | 'modele_email_deja_supprime';
  }
  /** Les formulaires WhatsApp (B10, livraison 7c) : un formulaire publié ou retiré par CETTE exécution, ou déjà. */
  | { ok: true; etat: 'formulaire_publie' | 'formulaire_deja_publie' | 'formulaire_retire' | 'formulaire_deja_retire' }
  /** Une automation allumée ou changée (B10, livraison 7d) par CETTE exécution, ou déjà dans le réglage montré. */
  | { ok: true; etat: 'automation_modifiee' | 'automation_deja_modifiee' }
  /** L'adresse d'un système connecté changée (lot « parité du lot 1 », point 6) par CETTE exécution, ou déjà. */
  | { ok: true; etat: 'connecteur_modifie' | 'connecteur_deja_modifie' }
  /** Un scénario de la console supprimé (B10, livraison 7g-6) par CETTE exécution, ou déjà (une reprise, la console). */
  | { ok: true; etat: 'scenario_supprime' | 'scenario_deja_supprime' }
  /**
   * Les outils de l'agent de Meta envoyés chez Meta (lot 7 du CSM virtuel, livraison 7.5) : `gestes`, ceux que CETTE
   * exécution a faits ; `mba_deja_publie`, une reprise qui n'a plus rien à envoyer.
   */
  | { ok: true; etat: 'mba_publie'; gestes: number }
  | { ok: true; etat: 'mba_deja_publie' }
  /** Une bulle supprimée (B10, livraison 7e-2) par CETTE exécution, ou déjà (une reprise, l'écran Widgets). */
  | { ok: true; etat: 'bulle_supprimee' | 'bulle_deja_supprimee' }
  /** Un post de la chaîne (lot 7 du CSM, livraison 7.11) publié par CETTE exécution, ou déjà paru (une reprise). */
  | { ok: true; etat: 'post_publie' | 'post_deja_publie' }
  /** Publié ou déjà paru, mais son bouton est resté éteint : il ne lance rien tant que `set_channel_link` ne le rallume pas. */
  | { ok: true; etat: 'post_publie_bouton_eteint' }
  /**
   * Un refus. `url` : la facture d'un paiement qui attend (une carte qui demande une authentification), en https, que
   * l'administrateur règle sur sa page ; redemander un bouton facturerait l'ajout une seconde fois.
   */
  | { ok: false; code: string; message: string; url?: string };

/**
 * `proposee` : le bouton attend le clic ; `expiree` : 24 heures sont passées ; `remplacee` : une demande plus récente règle
 * la même automation (pilote Calendly du CSM, lot B : une correction rend la proposition précédente caduque), ou qui répond
 * au client (lot 2 du CSM virtuel, B1 : l'espace n'a qu'un répondeur) ; `en_cours` ;
 * `interrompue` : une panne l'a arrêtée, un nouveau clic la reprend après la dernière action faite ; `faite` ; `echouee` :
 * une action a été refusée, la suite n'est pas partie.
 */
export type EtatVue = 'proposee' | 'expiree' | 'remplacee' | 'en_cours' | 'interrompue' | 'faite' | 'echouee';

/** Jamais les graphes : ce qui sera publié est résumé par le récapitulatif, écrit par le serveur. */
export interface VueMiseEnLigne {
  id: string;
  libelle: string;
  recapitulatif: string[];
  etat: EtatVue;
  expireLe: string;
  accepteeLe: string | null;
  termineeLe: string | null;
  /**
   * `scenario` pour une publication, le répondeur ou un scénario envoyé à une personne, `campagne` pour une campagne,
   * `conversation` pour l'effacement de ses messages (la page la lie : l'admin la voit avant de cliquer) ; une suppression
   * et un modèle envoyé n'ont que leur nom.
   */
  actions: Array<{ type: TypeAction; nom: string; scenario?: string; campagne?: string; conversation?: string; version?: number; resultat: ResultatAction | null }>;
  /**
   * À la préparation seulement : les propositions encore ouvertes que celle-ci a rendues caduques (la même automation, ou
   * le répondeur de l'espace), et ce que chacune changeait.
   */
  remplacees?: Array<{ id: string; libelle: string; change: string[] }>;
  /**
   * À la préparation seulement (parité des deux CSM, lot 6) : la publication d'UN scénario qui ne fait rien partir hors de
   * WhatsApp et ne perd aucun contact en cours. Seule celle-là s'ouvre dans l'éditeur du scénario pour son « Publier » ;
   * toute autre reste sur la page du oui, qui dit le reste avant le clic.
   */
  publicationSimple?: true;
}
