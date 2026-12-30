import type { ClasseDAcces } from '../../src/server';

/**
 * LES ROUTES HORS ESPACE, ET POURQUOI AUCUN OUTIL NE LES SERT (lot 1 du CSM virtuel, B10, livraison 8a).
 *
 * L'inventaire de la console ne monte que les modules d'espace (`tenant`) : les autres routes du serveur n'étaient dans
 * aucune table. Elles n'appartiennent à aucun espace (se connecter, prouver son second facteur, autoriser une
 * application, recevoir un webhook signé, suivre un lien distribué, exploiter la plateforme), et aucune n'a d'outil MCP :
 * cette table dit pourquoi, route par route. `tests/parite-hors-espace.test.ts` relève ces routes sur le registre et sur
 * le serveur construit (`routesHorsEspace`, `tests/parite/inventaire.ts`) et exige une entrée pour chacune, et aucune
 * autre : avec `ADRESSES` et `OFFRES_SUPERIEURES`, chaque route de l'API (`buildServer`) a sa ligne quelque part. Les deux
 * autres processus ne sont pas l'API et n'entrent pas ici : le service de la filière application (`npm run application`,
 * ses routes internes signées) et le worker (`npm run worker`).
 *
 * Les raisons forment une liste fermée, et chacune va avec les classes d'accès qui la permettent (`CLASSES`) :
 * - les gestes HUMAINS, ceux de la personne elle-même : `identite` (se connecter, créer son compte, entrer dans un
 *   espace), `secret` (un mot de passe, qui ne passe jamais par la conversation), `second-facteur`, `consentement`
 *   (une application qu'elle autorise, ici Claude lui-même) ;
 * - ce qu'aucune personne ne fait dans la console : `tiers` (un programme qui nous appelle, que sa signature ou son code
 *   autorise), `adresse-publique` (une adresse partie chez des contacts ou des visiteurs), `exploitation` (`/ops`, la
 *   plateforme entière), `api` (l'API publique et le serveur MCP : la porte par laquelle Claude entre), `sonde` (la
 *   santé du serveur).
 */

export type Pourquoi =
  | 'identite' | 'secret' | 'second-facteur' | 'consentement'
  | 'tiers' | 'adresse-publique' | 'exploitation' | 'api' | 'sonde';

export interface HorsEspace {
  readonly pourquoi: Pourquoi;
  readonly raison: string;
}

/** Les classes d'accès que chaque raison permet : `null` pour une route posée hors du registre. */
export const CLASSES: Readonly<Record<Pourquoi, readonly (ClasseDAcces | null)[]>> = {
  identite: ['anonyme'],
  secret: ['anonyme'],
  'second-facteur': ['anonyme'],
  consentement: ['anonyme'],
  tiers: ['anonyme', 'code-url', 'signature-meta', 'signature-service'],
  'adresse-publique': ['anonyme', 'code-url'],
  exploitation: ['session-ops'],
  api: ['anonyme', 'cle-api'],
  sonde: [null],
};

const raison = (pourquoi: Pourquoi) => (texte: string): HorsEspace => ({ pourquoi, raison: texte });
const identite = raison('identite');
const secret = raison('secret');
const secondFacteur = raison('second-facteur');
const consentement = raison('consentement');
const tiers = raison('tiers');
const adressePublique = raison('adresse-publique');

const OPS = raison('exploitation')('la console d’exploitation de la plateforme : une session nominative à second facteur, entre les espaces');
const V1 = raison('api')('l’API publique : la clé d’un client et ses propres droits, une autre porte vers les mêmes services');
const HUBSPOT = tiers('le connecteur HubSpot, signé de notre secret partagé');

export const HORS_ESPACE: Readonly<Record<string, HorsEspace>> = {
  // La connexion (auth) : la personne elle-même, avant toute session d'espace.
  'GET /auth/config': identite('la page de connexion : ce qu’elle propose avant toute session (Google, l’inscription)'),
  'POST /auth/login': identite('se connecter, son adresse et son mot de passe'),
  'POST /auth/google': identite('se connecter avec Google'),
  'POST /auth/choose-workspace': identite('choisir l’espace où entrer, après la connexion'),
  'POST /auth/signup': identite('créer son compte'),
  'POST /auth/signup/confirm': identite('confirmer son adresse à l’inscription'),
  'POST /auth/invitations/apercu': identite('lire l’invitation reçue, avant de l’accepter'),
  'POST /auth/invitations/accept': identite('accepter une invitation : la personne invitée crée son accès'),
  'POST /auth/invitations/google': identite('accepter une invitation avec Google'),
  'POST /auth/forgot-password': secret('demander le lien qui réinitialise son mot de passe, reçu par e-mail'),
  'POST /auth/reset-password': secret('poser un nouveau mot de passe, par le lien reçu'),
  'POST /auth/change-password': secret('changer son mot de passe, connectée'),
  'POST /auth/mfa/enroler': secondFacteur('enrôler son second facteur, quand la connexion l’exige'),
  'POST /auth/mfa/activer': secondFacteur('activer son second facteur, quand la connexion l’exige'),
  'POST /auth/mfa/verifier': secondFacteur('prouver son second facteur pour se connecter'),
  'GET /auth/mfa/moi': secondFacteur('l’état de son second facteur, sur sa page Mon compte'),
  'POST /auth/mfa/moi/enroler': secondFacteur('enrôler son second facteur, depuis sa page Mon compte'),
  'POST /auth/mfa/moi/activer': secondFacteur('activer son second facteur, depuis sa page Mon compte'),
  'POST /auth/mfa/moi/codes': secondFacteur('refaire ses codes de secours'),
  'POST /auth/mfa/moi/desactiver': secondFacteur('retirer son second facteur'),

  // L'OAuth devant `/mcp` : une application (Claude) que la personne autorise elle-même.
  'GET /.well-known/oauth-authorization-server': consentement('ce que le serveur d’autorisation propose, que l’application lit avant de demander l’accord'),
  'GET /.well-known/oauth-protected-resource': consentement('ce que protège le serveur MCP, que l’application lit avant de demander l’accord'),
  'GET /.well-known/oauth-protected-resource/mcp': consentement('ce que protège le serveur MCP, sous son adresse'),
  'POST /oauth/register': consentement('l’application s’enregistre, avant de demander l’accord'),
  'GET /oauth/authorize': consentement('la demande d’accès d’une application, qui mène la personne à sa page de consentement'),
  'POST /oauth/consentement/demande': consentement('ce que la page de consentement montre à la personne'),
  'POST /oauth/consentement/google': consentement('la personne se connecte avec Google sur la page de consentement'),
  'POST /oauth/consentement/autoriser': consentement('la personne autorise l’application, et choisit l’espace'),
  'POST /oauth/token': consentement('l’application échange l’accord contre un jeton, puis le renouvelle'),
  'POST /oauth/revoke': consentement('l’application rend son jeton'),

  // Les formulaires et documents publics
  'POST /vitrine/contact': adressePublique('le formulaire de contact de la vitrine, rempli par un visiteur'),
  'GET /marque': adressePublique('la marque d’une adresse d’agence, lue par sa page de connexion avant toute session'),
  'GET /marque/logo/:fichier': adressePublique('le logo validé d’une agence, affiché par sa console et ses e-mails'),
  'POST /vitrine/livre-blanc': adressePublique('le formulaire du livre blanc de la vitrine, rempli par un visiteur'),
  'GET /vitrine/pays': adressePublique('les pays allumés sur le globe de la vitrine, regardé par un visiteur'),
  'POST /propositions/:nom/ouvrir': adressePublique('une page de proposition, ouverte par un prospect avec son mot de passe'),
  'GET /propositions/:nom': adressePublique('une page de proposition, relue avec le jeton qu’elle a donné'),
  'POST /propositions/:nom/devis': adressePublique('le devis d’une page de proposition, généré avec le code de l’équipe'),
  'GET /propositions/:nom/devis.pdf': adressePublique('le devis d’une page de proposition, téléchargé avec le jeton qu’elle a donné'),
  'GET /propositions/:nom/logo': adressePublique('le logo d’une page de proposition, lu avec le jeton qu’elle a donné'),
  'GET /propositions/:nom/documents/:id': adressePublique('un document RSSI d’une page de proposition, téléchargé avec le jeton qu’elle a donné'),
  'POST /csp-rapports': tiers('les rapports de sécurité (CSP) que les navigateurs envoient d’eux-mêmes'),
  'GET /openapi.json': raison('api')('le contrat de l’API publique, un document public'),

  // Les adresses à code : le code (ou le jeton signé) de l'adresse autorise l'appel.
  'GET /r/:code': adressePublique('un lien tracé, que suit un contact'),
  'GET /r/:code/:jeton': adressePublique('un lien tracé personnel, que suit un contact'),
  'GET /e/desinscription/:code': adressePublique('le lien de désinscription d’un e-mail, que suit son destinataire'),
  'POST /e/desinscription/:code': adressePublique('le lien de désinscription d’un e-mail, en un clic de messagerie'),
  'GET /f/:code': tiers('le fichier d’une pièce reçue par un bloc Question, par le lien signé de quinze minutes qu’un bloc Appel API donne au système du client'),
  'GET /embedded-signup/retour': tiers('le retour de Meta après la connexion du numéro par redirection, sur téléphone : Meta y renvoie l’onglet, l’espace est dans un état signé'),
  'GET /embedded-signup/reprendre': tiers('repartir chez Meta depuis la page du lien revenue sans son jeton, avec ce même état signé'),
  'GET /widget/:code.js': adressePublique('le script de la bulle WhatsApp, chargé par les visiteurs du site du client'),
  'GET /chat/:code': adressePublique('le panneau du chat du site, que le site du client affiche dans un cadre'),
  'GET /chat/:code/essai': adressePublique('la page où essayer ce chat avant de le poser, ouverte depuis la console'),
  'GET /chat/:code/messages': adressePublique('le panneau relit la conversation du visiteur, son jeton l’y autorise'),
  'POST /chat/:code/messages': adressePublique('ce que le visiteur écrit ou touche dans le panneau'),
  'GET /chat/:code/whatsapp': adressePublique('l’icône WhatsApp du panneau : le message, avec son code, qui fait continuer là-bas la conversation du visiteur'),
  'GET /chat/:code/formulaires/:formulaire': adressePublique('le formulaire qu’un message propose au visiteur, à remplir dans le panneau'),
  'POST /chat/:code/fichiers': adressePublique('la photo ou le document que le visiteur joint à sa conversation'),
  'GET /chat/:code/fichiers/:fichier': adressePublique('une image ou un document de la conversation, à son adresse signée'),
  'POST /w/:code': tiers('un webhook entrant : le système du client y pousse ses données, son code l’autorise'),
  'POST /rcs/callback/:code': tiers('le rappel du fournisseur RCS'),

  // Les webhooks reçus, que leur signature autorise.
  'GET /webhooks/meta': tiers('la vérification de l’abonnement aux webhooks de Meta'),
  'POST /webhooks/meta': tiers('les webhooks de Meta, signés du secret de l’application'),
  'POST /webhooks/stripe': tiers('les webhooks de paiement de Stripe, signés'),
  'POST /webhooks/resend': tiers('les retours d’envoi des e-mails, de Resend, signés'),
  'POST /webhooks/email-entrant': tiers('les réponses des contacts aux e-mails des scénarios, postées par notre Worker de réception, signées'),
  'POST /shopify/webhooks': tiers('les webhooks de Shopify, signés'),
  'POST /calendly/webhooks/:compteId': tiers('les webhooks de Calendly, signés par la clé de l’abonnement du compte'),
  'POST /woocommerce/webhooks/:reception': tiers('les webhooks des boutiques WooCommerce, signés, par leur chemin de réception opaque'),
  'POST /woocommerce/autorisation': tiers('le retour de WooCommerce après « Approuver » : les clés, autorisées par un jeton à usage unique'),
  'GET /woocommerce/retour': adressePublique('la page statique où WordPress ramène le marchand venu de Claude Code'),
  'POST /hubspot/deal-stage': HUBSPOT,
  'POST /hubspot/conversation/a-traiter': HUBSPOT,
  'POST /hubspot/conversation/fil': HUBSPOT,
  'POST /hubspot/conversation/modele': HUBSPOT,
  'POST /hubspot/conversation/modeles': HUBSPOT,
  'POST /hubspot/conversation/rendre': HUBSPOT,
  'POST /hubspot/conversation/repondre': HUBSPOT,
  'POST /hubspot/workflow/modele': HUBSPOT,
  'POST /hubspot/workflow/modeles': HUBSPOT,
  'POST /hubspot/workflow/scenario': HUBSPOT,
  'POST /hubspot/workflow/scenarios': HUBSPOT,
  'POST /hubspot/workflow/transaction': HUBSPOT,
  'POST /internes/incidents/:id/rapport': tiers('le rapport d’un incident, par le service qui l’a relevé'),
  'POST /internes/telegram/webhook': tiers('la décision prise sur une alerte d’incident, depuis Telegram'),
  'POST /internes/otp/appels/:numero/:appel': tiers('le pont qui transcrit les codes de vérification reçus par appel'),

  // L'API publique et le serveur MCP : la porte d'entrée de Claude elle-même, et celle des intégrateurs.
  'GET /mcp': raison('api')('le serveur MCP lui-même : la porte par laquelle Claude appelle ces outils'),
  'POST /mcp': raison('api')('le serveur MCP lui-même : la porte par laquelle Claude appelle ces outils'),
  'POST /mba/relais/outils/:outilId': raison('api')('le relais des outils de l’agent de Meta, que Meta appelle avec la clé de l’espace'),
  'GET /v1/contacts/:contactId': V1,
  'POST /v1/contacts': V1,
  'PATCH /v1/contacts/:contactId': V1,
  'DELETE /v1/contacts/:contactId': V1,
  'POST /v1/contacts/batch': V1,
  'POST /v1/contacts/search': V1,
  'GET /v1/conversations': V1,
  'GET /v1/conversations/:conversationId': V1,
  'GET /v1/conversations/:conversationId/messages': V1,
  'GET /v1/fields': V1,
  'POST /v1/fields': V1,
  'POST /v1/messages': V1,
  'POST /v1/messages/whatsapp': V1,
  'POST /v1/messages/rcs': V1,
  'POST /v1/messages/site': V1,
  'GET /v1/messages/:messageId': V1,
  'GET /v1/messages/:messageId/media': V1,
  'GET /v1/rcs-messages': V1,
  'GET /v1/scenarios': V1,
  'POST /v1/scenarios': V1,
  'GET /v1/scenarios/:scenarioId': V1,
  'PUT /v1/scenarios/:scenarioId': V1,
  'DELETE /v1/scenarios/:scenarioId': V1,
  'POST /v1/sends': V1,
  'GET /v1/sends/:sendId': V1,
  'GET /v1/templates': V1,
  'POST /v1/templates': V1,
  'GET /v1/templates/:name': V1,
  'PATCH /v1/templates/:name': V1,
  'GET /v1/webhooks': V1,
  'POST /v1/webhooks': V1,
  'GET /v1/webhooks/:webhookId': V1,
  'PATCH /v1/webhooks/:webhookId': V1,
  'DELETE /v1/webhooks/:webhookId': V1,
  'GET /v1/webhooks/:webhookId/deliveries': V1,
  'POST /v1/webhooks/:webhookId/replay-failures': V1,
  'POST /v1/webhooks/:webhookId/rotate-secret': V1,
  'POST /v1/webhooks/:webhookId/test': V1,
  'POST /v1/webhooks/deliveries/:deliveryId/replay': V1,
  'GET /v1/message-budget': V1,
  'PATCH /v1/message-budget': V1,
  'GET /v1/clients': V1,
  'POST /v1/clients': V1,

  // L'exploitation (`/ops`) : la plateforme entière, jamais un espace.
  'GET /ops/overview': OPS,
  'GET /ops/sante': OPS,
  'GET /ops/capacite': OPS,
  'GET /ops/stockage': OPS,
  'GET /ops/usage': OPS,
  'GET /ops/vercel': OPS,
  'POST /ops/observe': OPS,
  'GET /ops/dlq': OPS,
  'POST /ops/dlq/replay': OPS,
  'GET /ops/cout': OPS,
  'GET /ops/prix': OPS,
  'PATCH /ops/prix': OPS,
  'GET /ops/seuils': OPS,
  'PATCH /ops/seuils': OPS,
  'GET /ops/credits': OPS,
  'GET /ops/credits/:tenantId': OPS,
  'POST /ops/credits/:tenantId': OPS,
  'DELETE /ops/cle-modele/:tenantId': OPS,
  'POST /ops/risque/:tenantId': OPS,
  'POST /ops/verrou/:tenantId': OPS,
  'POST /ops/mfa/reinitialiser': OPS,
  'POST /ops/pubs/connexion/:tenantId': OPS,
  'GET /ops/credit-whatsapp/reglages': OPS,
  'GET /ops/credit-whatsapp/grille': OPS,
  'PUT /ops/credit-whatsapp/grille': OPS,
  'PUT /ops/credit-whatsapp/commission': OPS,
  'GET /ops/credit-whatsapp/en-attente': OPS,
  'POST /ops/credit-whatsapp/en-attente/:tenantId': OPS,
  'GET /ops/credit-whatsapp/ligne/:tenantId': OPS,
  'POST /ops/credit-whatsapp/ligne/:tenantId': OPS,
  'GET /ops/credit-whatsapp/envois/:tenantId': OPS,
  'GET /ops/plafond-api/:tenantId': OPS,
  'PUT /ops/plafond-api/:tenantId': OPS,
  'GET /ops/offre/:tenantId': OPS,
  'PUT /ops/offre/:tenantId': OPS,
  'GET /ops/numeros-fournis': OPS,
  'POST /ops/numeros-fournis': OPS,
  'POST /ops/numeros-fournis/:id/sortir': OPS,
  // L'activation des espaces (lot 0 du CSM virtuel), en lecture seule.
  'GET /ops/activation': OPS,
  // Les espaces de l'exploitant connecté, que trois onglets distinguent des autres.
  'GET /ops/mes-espaces': OPS,
  // Les adresses laissées à l'inscription sans suite (2026-12-23), en lecture seule.
  'GET /ops/inscriptions-sans-suite': OPS,
  // Le fil d'un espace (plan 2026-12-18) : ses actions et ses e-mails, en lecture seule.
  'GET /ops/activation/:code/fil': OPS,
  // L'onglet « Appels » (2026-12-27) : les appels à l'API et au MCP par espace, leur moyenne et leur pic, en lecture seule.
  'GET /ops/appels': OPS,
  // L'onglet « Connexions » (le parcours disséqué) : la liste des parcours et la frise d'un espace.
  'GET /ops/parcours-connexion': OPS,
  'GET /ops/parcours-connexion/:tenantId': OPS,
  'GET /ops/emails': OPS,
  'PUT /ops/emails/:cle/actif': OPS,
  'PUT /ops/emails/:cle/:langue': OPS,
  'POST /ops/emails/:cle/:langue/retablir': OPS,
  'POST /ops/emails/:cle/apercu': OPS,
  'POST /ops/emails/:cle/essai': OPS,
  // Les pages internes de /ops (2026-12-15) : la ville Scaleway et la poste des e-mails, en base.
  'GET /ops/pages': OPS,
  'GET /ops/pages/:cle': OPS,
  'PUT /ops/pages/:cle': OPS,
  'GET /ops/propositions': OPS,
  'POST /ops/propositions': OPS,
  'GET /ops/propositions/:id': OPS,
  'PUT /ops/propositions/:id': OPS,
  'POST /ops/propositions/:id/mise-en-ligne': OPS,
  'POST /ops/propositions/:id/archive': OPS,
  'GET /ops/propositions/:id/mot-de-passe': OPS,
  'POST /ops/propositions/:id/mot-de-passe': OPS,
  'POST /ops/propositions/:id/devis': OPS,
  'GET /ops/propositions/:id/logo': OPS,
  'POST /ops/propositions/:id/logo': OPS,
  'PUT /ops/propositions/:id/logo': OPS,
  'DELETE /ops/propositions/:id/logo': OPS,
  'GET /ops/propositions/documents': OPS,
  'POST /ops/propositions/documents': OPS,
  'PUT /ops/propositions/documents/:id': OPS,
  'DELETE /ops/propositions/documents/:id': OPS,
  'GET /ops/propositions/documents/:id/pdf': OPS,
  'GET /ops/espaces/:tenantId/suppression': OPS,
  'DELETE /ops/espaces/:tenantId': OPS,
  // Les agences et leurs espaces marchands (0367).
  'GET /ops/agences': OPS,
  'PUT /ops/agences/:tenantId': OPS,
  'POST /ops/agences/:tenantId/marque/retrait': OPS,
  // Les comptes à plusieurs numéros (lot 2 des comptes).
  'GET /ops/comptes': OPS,
  'GET /ops/comptes/:tenantId/rattachement': OPS,
  'PUT /ops/comptes/:tenantId/espaces/:espaceId': OPS,
  'DELETE /ops/comptes/:tenantId/espaces/:espaceId': OPS,
  'GET /ops/duplication/espaces': OPS,
  'GET /ops/duplication/espaces/:tenantId/scenarios': OPS,
  'POST /ops/duplication/apercu': OPS,
  'POST /ops/duplication': OPS,

  // Hors du registre : ce que `buildServer` pose lui-même.
  'GET /live': raison('sonde')('le processus répond : la cible d’une sonde de vivacité'),
  'GET /health': raison('sonde')('la base répond : la cible d’une sonde de disponibilité'),
};
