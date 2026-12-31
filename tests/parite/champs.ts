import type { z } from 'zod';
import { ajoutSchema, drapeauSchema, patchSchema } from '../../src/http/agent-tools';
import {
  corpsAttestation, corpsBranchement, corpsPause, corpsEtiquettes, corpsImport, corpsLigne, corpsRattrapage, corpsSegments, corpsSynchroEtiquettes,
} from '../../src/http/shopify';
import { corpsPacksSchema, corpsResiliationSchema, corpsRendreSchema, corpsEssaiSchema, corpsSchema, corpsSiegesSchema } from '../../src/http/offre-paiement';
import { corpsQuiRepond } from '../../src/http/agents';
import { corpsAffectation, corpsEnvoiFichier, corpsEnvoiModele, corpsLancementScenario, corpsMiseEnAttente, corpsReponse, corpsTranscription } from '../../src/http/inbox';
import { CORPS_OPTION, CORPS_PLACES } from '../../src/http/credit-whatsapp';
import { majSchema as majEmailsSchema } from '../../src/http/emails-moi';
import { nomEspaceSchema } from '../../src/http/users';
import {
  corpsAgentsPeuventPrendre, corpsHeuresOuverture, corpsMentionIa, corpsModePassage, corpsPousseeOptout, corpsReprise,
} from '../../src/http/settings';
import { corpsActivation, corpsDemandeCode } from '../../src/http/embedded-signup';
import { corpsSupport } from '../../src/http/support';
import { corpsChampCree, corpsChampModifie } from '../../src/http/fields';
import { corpsEtiquetteCreee, corpsEtiquetteRenommee } from '../../src/http/tags';
import { corpsCreationScenario, corpsModificationScenario } from '../../src/http/corps-scenario';
import { saisieDeCle } from '../../src/auth/creer-cle';
import { accountPatch, templateCreate, templatePatch, testSendBody } from '../../src/http/email';
import { corpsCreationModele, corpsModificationModele } from '../../src/templates/corps';
import { corpsCampagne } from '../../src/http/preparation-campagne';
import { corpsLancementCampagne } from '../../src/http/campaigns';
import { saisieDeCreation as creationAgent, saisieDeModification as modificationAgent } from '../../src/agent/gestion';
import { saisieDEssai } from '../../src/agent/essai';
import { saisieDeDocument, saisieDeFiche, saisieDePatchDeFiche, saisieDeSite, saisieDeSuppression } from '../../src/agent/connaissance';
import { saisieCreation as creationAdresse, saisieModification as modificationAdresse, saisieRejeu } from '../../src/evenements/gestion';
import { saisieDePaiement } from '../../src/stripe/paiement';
import {
  creationSchema as creationSysteme, epreuveSchema as epreuveSysteme, patchSchema as patchSysteme,
} from '../../src/http/agent-sources';
import { corpsRequete as creationAppel, patchSchema as patchAppel, testSchema as essaiAppel } from '../../src/http/agent-requetes';
import { ajoutConnecteurSchema } from '../../src/http/agent-tools';
import { creationSchema as creationServeurMcp, proposeSchema as proposeOutilMcp, reglageSchema as reglageOutilMcp } from '../../src/http/agent-mcp';
import { saisieAchatWhatsapp } from '../../src/stripe/achat-whatsapp';
import { saisieDeCreationAvecChat as creationWidget, saisieDeModificationAvecChat as modificationWidget } from '../../src/widgets/gestion';
import { corpsBlocage, corpsEnMasse, corpsPurge, saisieDeContact } from '../../src/http/contacts';
import { corpsApercuImport, saisieImportCsv } from '../../src/http/import';
import { corpsCleKlaviyo, corpsSegmentsKlaviyo } from '../../src/http/klaviyo';
import { corpsChoixHubspot } from '../../src/http/hubspot-choix';
import { corpsInboxHubspot } from '../../src/http/hubspot-inbox';
import { corpsSynchroHubspot } from '../../src/http/account';
import {
  corpsAttestation as corpsAttestationWoo, corpsDemande as corpsDemandeWoo, corpsLigne as corpsLigneWoo, corpsRattrapageWoo,
} from '../../src/http/woocommerce';
import { saisieFicheOperateur } from '../../src/crm/editer-fiche-operateur';
import { corpsCreation as creationClient, corpsFormule as formuleClient, corpsLigne as ligneClient, ia as iaClient } from '../../src/agences/gestes';
import { corpsInvitation as invitationClient } from '../../src/http/clients-agence';
import type { Correspondance } from './schemas';

/**
 * LA PARITÉ DES CHAMPS : POUR CHAQUE ROUTE D'ÉCRITURE SERVIE PAR UN OUTIL, LE SCHÉMA QUI VALIDE SON CORPS (lot 1 du CSM
 * virtuel, brique B1, plan `docs/superpowers/plans/2026-11-24-csm-lot1-b1-parite.md`).
 *
 * `tests/parite-champs.test.ts` exige une déclaration pour chaque route d'écriture dont la décision, dans
 * `tests/parite/adresses.ts`, est un outil. Puis il compare le schéma à l'entrée des outils de cette décision
 * (`tests/parite/schemas.ts`) et exige que les écarts trouvés soient EXACTEMENT ceux de `ECARTS` : un écart neuf (un champ
 * ajouté à la route sans son outil, une borne changée) casse la CI, un écart comblé aussi, tant qu'on ne le retire pas
 * de la liste. `ECARTS` est la suite de la liste de travail du lot 1.
 *
 * Quatre déclarations :
 * - `sansCorps` : la route ne lit aucun corps (l'adresse dit tout) ;
 * - `parLaPage` : la route sert la page ouverte par le lien de l'outil, où la personne agit elle-même ;
 * - `aLaMain` : la route lit son corps sans schéma exporté que la parité compare, une lecture en place avant la livraison
 *   8c-5 de B10, dont la raison dit ce qu'en fait l'outil ; leur liste est FERMÉE (`tests/parite-champs.test.ts`) : une
 *   route neuve lit son corps par un schéma, qu'elle déclare en `schema` ;
 * - `schema` : le schéma Zod que la route applique (exporté du code, jamais recopié), avec `noms` quand un champ change
 *   de nom dans l'outil et `absents` quand l'outil ne le porte pas exprès.
 */

export type Corps =
  | { readonly sansCorps: true }
  | { readonly parLaPage: true }
  | { readonly aLaMain: string }
  | ({ readonly schema: z.ZodType } & Correspondance);

const SANS_CORPS: Corps = { sansCorps: true };
const MODES_IA_EN_ANGLAIS = { valeurs: ['aucune', 'illimite'], raison: 'l’outil les annonce sous leurs noms anglais, « none » et « unlimited »' };
const PAR_LA_PAGE: Corps = { parLaPage: true };
/**
 * Le graphe d'un scénario de la console (B10, livraison 8c-5) ne se compare pas champ à champ : les outils prennent une
 * recette, qui se compile en ce graphe et s'en relit (`compilerRecette`, `decompilerGraphe`). Ce qu'elle ne dit pas encore
 * est écrit une seule fois, dans la parité des adresses (`RECETTE_RESTE`) ; ce qu'elle dit, ses tests le tiennent.
 */
const GRAPHE_PAR_LA_RECETTE = 'le graphe de la console (ses blocs, leurs positions et leurs flèches) : create_scenario et update_scenario '
  + 'prennent une recette (nom, entree), compilée en ce graphe et relue de lui (src/workflow/recette-graphe.ts) ; ce qu’elle ne '
  + 'dit pas encore est dans la parité des adresses (RECETTE_RESTE, tests/parite/adresses.ts), et chaque bloc qu’elle dit est '
  + 'tenu, dans les deux sens, par les tests de la recette (tests/workflow-recette*.test.ts, tests/mcp-outils-scenarios.test.ts)';
/** Le schéma l'accepte, le service le refuse (`DEVENIR_AGENT_A_VENIR`, décision de Julien du 2026-10-02). */
const DEVENIR_AGENT = { valeurs: ['agent'], raison: 'refusé par le service tant que le devenir « agent IA » est à venir (décision du 2026-10-02)' };
/** Le chat sur le site (lot 2 de `docs/superpowers/specs/2026-12-23-live-chat-site-design.md`). */
const CHAT_DU_SITE = 'le chat sur le site, ouvert aux seuls espaces de CHAT_SITE_ESPACES : Claude ne le règle ni ne l’annonce avant sa mise en vente (lot 6)';
/** Les contacts (B10, livraison 8c-3). */
const BSUID_ABSENT = '🔴 donné pour un numéro déjà connu, il remplacerait celui de la fiche (l’upsert le pose par-dessus) et y '
  + 'rattacherait les messages d’une autre personne : la console seule le saisit, get_contact le lit (B10, livraison 7g-1)';
const CIBLE_A_PART = 'la cible de la console (ids, ou filters et excludeIds), lue par l’analyseur partagé (parseBulkTarget) : '
  + 'comparée critère par critère à la cible commune des outils par la parité des critères (tests/parite/criteres.ts), les '
  + 'identifiants sous contact_ids, et les fiches décochées de l’écran (excludeIds : tout cocher, puis en décocher quelques-unes) '
  + 'sous exclude_contact_ids (lot « parité du lot 1 », point 1, tests/mcp-cible-exclusions.test.ts)';
/** La purge n'a pas de fiches décochées : sa cible est la sienne (`src/mcp/outils-suppression.ts`), plus étroite que celle des autres outils. */
const CIBLE_DE_LA_PURGE = 'la cible de la console (ids, ou filters et excludeIds), lue par l’analyseur partagé : une suppression désigne ses fiches '
  + 'par étiquettes, consentement ou une à une (contact_ids), jamais par des fiches décochées : en retirer une, c’est la retirer '
  + 'de la liste, que la page du oui montre fiche par fiche';
const ACTION_PAR_L_OUTIL = 'le type d’action choisit l’outil : add_tag et remove_tag tag_contacts, set_field set_contact_field, '
  + 'set_optin set_contacts_consent (au oui)';
const CONFIRMATION_DU_OUI = '🔴 la confirmation explicite de la console : depuis Claude, c’est le clic du oui préparé par '
  + 'prepare_contacts_deletion qui la tient (delete_contacts)';

/** Les noms d'un système connecté dans ses outils (B10, livraison 4a), en snake_case comme les autres arguments. */
const NOMS_SYSTEME = {
  baseUrl: 'base_url', authKind: 'auth', authHeaderName: 'auth_header_name', 'oauth.tokenUrl': 'oauth.token_url', 'oauth.clientId': 'oauth.client_id',
  'oauth.prefixe': 'oauth.prefix',
};
const CLE_ABSENTE = '🔴 la clé ne passe jamais par Claude : la personne la colle sur la page Connecteurs API, puis active le système (0331)';
/** Le mode d'authentification d'un serveur MCP déclaré depuis Claude (B10, livraison 4c). */
const SERVEUR_A_CLE = '🔴 la clé ne passe jamais par Claude, et aucune route n’en ajoute une à un serveur MCP déclaré : un serveur à clé '
  + 'se déclare dans la console, sa clé avec lui ; create_mcp_server pose authKind none';
/** Un pas d'une quantité de l'offre (B10, livraison 6a) : l'outil le calcule depuis ce que la console affiche. */
const PAS_LU = 'l’outil lit la quantité que la console affiche et prépare un pas (change : add ou remove) ; le oui la relit au clic';
/**
 * Les droits d'une clé d'API que seule la console donne (B10, livraison 8c-1) : un droit ajouté à `API_SCOPES` sort ici
 * comme un écart neuf, et attend sa décision.
 */
const DROITS_DE_LA_CONSOLE = ['mcp:read', 'mcp:write', 'webhooks:write', 'contacts:admin', 'scenarios:write', 'clients:manage'];
const DROITS_DE_LA_CONSOLE_RAISON = '🔴 un accès plus large que celui d’une application (MCP, webhooks, administration des contacts, '
  + 'scénarios, clients d’une agence) : une telle clé se crée dans la console (spec offres v2), celle que crée Claude passant par la conversation';
/**
 * Un modèle de la console, comparé au format de Meta que `create_template` et `update_template` annoncent (B10, livraison
 * 9a, décision de Julien du 2026-12-02) : chaque champ à sa place dans le corps de Meta, composant par composant (la
 * mise à plat par formes de l'entrée des outils, `components[]<BODY>`), la durée de validité comprise. Les boutons se
 * comparent à la liste fusionnée de leurs deux formes (réponse rapide et lien), dont le texte a la même borne.
 */
const NOMS_DU_MODELE = {
  language: 'template.language', category: 'template.category', body: 'template.components[]<BODY>.text',
  header: 'template.components[]<HEADER>', footer: 'template.components[]<FOOTER>.text',
  buttons: 'template.components[]<BUTTONS>.buttons', 'buttons[]': 'template.components[]<BUTTONS>.buttons[]',
  example: 'template.components[]<BODY>.example.body_text[]', 'example[]': 'template.components[]<BODY>.example.body_text[][]',
  ttlSecondes: 'template.message_send_ttl_seconds',
};
/** Ce qu'un modèle de la console porte et que le format de Meta ne porte pas, exprès (B10, livraisons 8c-4 et 9a). */
const ABSENTS_DU_MODELE = {
  carousel: 'hors du format de Meta que prend l’outil (lot 13, domaine 3 : le carrousel, le bouton Flow et les variables nommées '
    + 'sont hors lot) : un carrousel se compose dans la console',
  'header.handle': 'le handle d’un fichier déjà déposé chez Meta (l’envoi de l’écran Modèles) : le format de Meta prend l’adresse du '
    + 'fichier (example.header_url), que le serveur télécharge et dépose lui-même ; un handle obtenu ailleurs ne vaudrait rien',
  'buttons[].flowId': 'le bouton Flow, hors du format de Meta que prend l’outil (lot 13, domaine 3) : il se pose dans la console',
  'buttons[]{}': 'les autres clés d’un bouton, que la route laisse passer sans les envoyer à Meta (mapButton) : le format de Meta '
    + 'les refuse',
  paramHints: 'les sources par défaut des variables, que l’écran Modèles règle et que get_template_status lit, restent à la console '
    + '(décision de Julien du 2026-12-02) : Claude donne les valeurs à chaque envoi, par prepare_campaign (variables) et la recette',
  enteteDepuisChamp: 'le document d’un en-tête Document pris dans un champ de la fiche (le PDF recopié de HubSpot) reste à la console '
    + '(décision de Julien du 2026-12-02) : Claude donne les valeurs à chaque envoi, par prepare_campaign et la recette ; '
    + 'create_template dépose l’en-tête depuis l’adresse du fichier, update_template n’en pose aucun',
};
/** Le bouton Flow, une valeur que la route accepte et que le format de Meta ne porte pas (B10, livraison 9a). */
const SANS_FLOW = { 'buttons[].type': { valeurs: ['FLOW'], raison: ABSENTS_DU_MODELE['buttons[].flowId'] } };
/** Une campagne RCS (B10, livraison 8c-4) : prepare_campaign prépare une campagne WhatsApp. */
const RCS_LOT_7 = 'le RCS relève du lot 7 : prepare_campaign prépare une campagne WhatsApp';

export const CHAMPS: Readonly<Record<string, Corps>> = {
  // Les outils de l'agent IA. La pose d'un outil à cible (B10, livraison 7g-3) : le handler sous le nom `outil`, la cible
  // comparée à part, sorte par sorte, au schéma de la route (`tests/mcp-agent-outils.test.ts`), puisque la route la lit
  // sans schéma ici (`z.unknown()`) et sous le handler de l'outil.
  'POST /agents/:agentId/tools': { schema: ajoutSchema, noms: { handler: 'outil' } },
  // Les réglages de l'agent IA (B10, livraison 3a) : un même drapeau, deux noms dans l'outil.
  'PUT /agents/:agentId/tools/:outilId/activation': { schema: drapeauSchema, noms: { valeur: 'enabled' } },
  // `autonomous` n'accepte que false : la donner reste un clic dans la console (B10, livraison 3b).
  'PUT /agents/:agentId/tools/:outilId/autonomie': { schema: drapeauSchema, noms: { valeur: 'autonomous' } },
  // `attached` n'accepte que true : détacher détruit une action et son historique, ou un appel de connecteur sans autre
  // agent ; depuis Claude on désactive (enabled false), la console fait confirmer le détachement.
  'PUT /agents/:agentId/tools/:outilId/rattachement': { schema: drapeauSchema, noms: { valeur: 'attached' } },
  'PATCH /agents/:agentId/knowledge/:ficheId': { schema: saisieDePatchDeFiche },
  // La fréquence de la mention d'IA (B10, livraison 8c-1), sa seule valeur : le texte que dit chaque agent se règle sur
  // sa fiche, et le texte libre reste à la console.
  'PATCH /settings/mention-ia': { schema: corpsMentionIa, noms: { frequence: 'frequency' } },
  // La correction d'un outil (B10, livraison 7g-3), sa cible comparée à part comme à la pose.
  'PATCH /agents/:agentId/tools/:outilId': {
    schema: patchSchema,
    absents: {
      enums: 'aucun paramètre du catalogue ne s’ouvre plus à une liste de valeurs depuis RC4 (les cibles sont fixes) : la route refuse toute liste, la cible porte les valeurs permises',
      donneesLues: 'ce que l’agent lit d’un client se coche à l’écran (mode Simple, onglet Outils) ; Claude le lit dans get_agent, il ne l’élargit pas (2026-12-22)',
    },
  },
  'DELETE /agents/:agentId/tools/:outilId': SANS_CORPS,
  // Supprimer un agent (B10, livraison 3b) : au oui d'un admin, préparé par `delete_agent`.
  'DELETE /agents/:agentId': SANS_CORPS,

  // Les systèmes connectés des agents (B10, livraison 4a) : 🔴 la clé ne passe jamais par Claude.
  'POST /agent-sources': { schema: creationSysteme, noms: NOMS_SYSTEME, absents: { authSecret: CLE_ABSENTE } },
  'PATCH /agent-sources/:id': {
    schema: patchSysteme, noms: NOMS_SYSTEME,
    // L'adresse et celle du jeton (lot « parité du lot 1 », point 6) : portées par l'outil, au oui d'un administrateur.
    absents: { authSecret: CLE_ABSENTE },
  },
  'DELETE /agent-sources/:id': SANS_CORPS,
  'POST /agent-sources/:id/epreuve': { schema: epreuveSysteme, noms: { chemin: 'path' } },

  // Les appels des systèmes et leur branchement sur un agent (B10, livraison 4b).
  'POST /agent-requetes': { schema: creationAppel, noms: { sourceId: 'system_id' } },
  'PATCH /agent-requetes/:id': {
    schema: patchAppel,
    absents: { sourceId: '🔴 un appel enregistré ne change pas de système depuis Claude : son adresse se pose avec le système' },
  },
  'DELETE /agent-requetes/:id': SANS_CORPS,
  'POST /agent-requetes/:id/test': { schema: essaiAppel },
  'POST /agents/:agentId/tools/connecteur': { schema: ajoutConnecteurSchema, noms: { requeteId: 'call_id' } },

  // Les serveurs MCP des agents (B10, livraison 4c) : 🔴 Claude ne déclare qu'un serveur sans clé.
  'POST /mcp': { schema: creationServeurMcp, absents: { authKind: SERVEUR_A_CLE, authHeaderName: SERVEUR_A_CLE, authSecret: SERVEUR_A_CLE } },
  'DELETE /mcp/:sourceId': SANS_CORPS,
  'POST /mcp/:sourceId/apercu': SANS_CORPS,
  'POST /mcp/:sourceId/importer': SANS_CORPS,
  'PATCH /mcp/outils/:outilId': { schema: reglageOutilMcp },
  'PUT /mcp/outils/:outilId/propose': { schema: proposeOutilMcp },

  // Shopify
  'DELETE /integrations/shopify': SANS_CORPS,
  'POST /integrations/shopify': { schema: corpsBranchement, noms: { boutique: 'store', secret: 'client_secret' } },
  // La reprise de la boutique (B10, livraison 7f-2).
  'PATCH /integrations/shopify': {
    schema: corpsPause,
    absents: { pause: 'la pause ne se pose plus nulle part depuis la carte refaite du 2026-11-26 : l’outil ne fait que reprendre' },
  },
  'POST /integrations/shopify/clients/import': { schema: corpsImport, noms: { maximum: 'max_contacts' } },
  'POST /integrations/shopify/commandes/rattrapage': { schema: corpsRattrapage },
  'PUT /integrations/shopify/etiquettes': { schema: corpsEtiquettes, noms: { allumee: 'enabled' } },
  'POST /integrations/shopify/etiquettes/synchro': { schema: corpsSynchroEtiquettes },
  'PUT /integrations/shopify/segments': { schema: corpsSegments },
  // Klaviyo (lot B2) : la clé et l'attestation, les segments suivis ; débrancher et synchroniser n'ont pas de corps.
  'PUT /integrations/klaviyo/cle': {
    schema: corpsCleKlaviyo, noms: { cle: 'private_key', attestation: 'profiles_consent_attested' },
    absents: { langue: 'la langue de la phrase historisée : la console envoie la sienne, Claude atteste dans la phrase française' },
  },
  'DELETE /integrations/klaviyo': SANS_CORPS,
  'PUT /integrations/klaviyo/segments': { schema: corpsSegmentsKlaviyo, noms: { suivis: 'segments', 'suivis[]': 'segments[]' } },
  'POST /integrations/klaviyo/synchroniser': SANS_CORPS,
  // HubSpot (lot 7, livraison 7.8) : le choix des fonctions et l'Inbox par leurs schémas, la synchro d'un numéro et la
  // déconnexion. Un champ du choix omis par l'outil garde sa valeur en vigueur (`set_hubspot_features`).
  'PUT /hubspot/choix': {
    schema: corpsChoixHubspot,
    noms: { analyse: 'analysis', passage: 'handover', injoignable: 'unreachable', reponse: 'reply', listes: 'lists', taches: 'create_tasks', modeles: 'templates' },
  },
  'PUT /hubspot/inbox': { schema: corpsInboxHubspot },
  'POST /hubspot/deconnexion': SANS_CORPS,
  'PATCH /phone-numbers/:phoneNumberId/hubspot': {
    schema: corpsSynchroHubspot, noms: { connected: 'active' },
    absents: { action: 'disconnect est l’outil disconnect_hubspot, et pause n’a pas d’effet propre (active: false met en pause)' },
  },
  // WooCommerce (lot 2b) : l'adresse de la boutique, l'attestation et l'interrupteur d'une automation ; débrancher n'a pas
  // de corps. L'attestation et l'interrupteur passent par le même outil, `set_woocommerce_automation`.
  'POST /integrations/woocommerce': { schema: corpsDemandeWoo, noms: { adresse: 'store_url' } },
  'DELETE /integrations/woocommerce': SANS_CORPS,
  'POST /integrations/woocommerce/attestation': {
    schema: corpsAttestationWoo, noms: { coche: 'customers_consent_attested' },
    absents: { langue: 'la langue de la phrase historisée : la console envoie la sienne, Claude atteste dans la phrase française' },
  },
  'PUT /integrations/woocommerce/lignes/:evenement': { schema: corpsLigneWoo, noms: { actif: 'active' } },
  // Le rattrapage (lot 3) : un corps vide ; l'attestation de l'outil passe par la route d'attestation.
  'POST /integrations/woocommerce/commandes/rattrapage': { schema: corpsRattrapageWoo },
  // Le chantier Shopify à part est fini le 2026-11-26 : l'interrupteur d'une automation, son délai, et l'attestation.
  'PUT /integrations/shopify/lignes/:evenement': { schema: corpsLigne, noms: { actif: 'active', delaiMinutes: 'delay_minutes', agentId: 'agent_id' } },
  'POST /integrations/shopify/attestation': {
    schema: corpsAttestation, noms: { coche: 'customers_consent_attested' },
    absents: { langue: 'l’outil enregistre la phrase en français, la langue de la console d’origine' },
  },

  // Le numéro : la page du lien de `start_whatsapp_connection`, et le portail de l'abonnement
  'POST /numero-fourni': PAR_LA_PAGE,
  'POST /numero-fourni/destination': PAR_LA_PAGE,
  'POST /numero-fourni/abonnement': PAR_LA_PAGE,
  // Remplacer et abandonner le numéro fourni : des boutons du même parcours (B10, livraison 6d).
  'POST /numero-fourni/remplacer': PAR_LA_PAGE,
  'POST /numero-fourni/abandonner': PAR_LA_PAGE,
  'POST /numero-fourni/portail': SANS_CORPS,
  // Le lien de test d'un scénario (CSM, B6b) : l'adresse dit le scénario, le jeton se pose au premier appel.
  'POST /workflows/:id/test-link': SANS_CORPS,
  // Les prérequis (CSM, B7), lus par leur schéma depuis la livraison 8c-1 de B10.
  'POST /numero/code': { schema: corpsDemandeCode },
  'POST /numero/activer': { schema: corpsActivation },
  // Le numéro (B10, livraison 6d) : délier et relier n'ont pas de corps ; la confirmation de la déconnexion est le clic du oui.
  'POST /numero/delier': SANS_CORPS,
  'POST /numero/relier': SANS_CORPS,
  'POST /numero/deconnecter': { aLaMain: 'la confirmation explicite de la console ({ confirme: true }) : depuis Claude, c’est le clic du oui qui la tient' },
  'POST /support': { schema: corpsSupport, noms: { subject: 'sujet' } },
  'POST /application/relier': PAR_LA_PAGE,

  // Les champs, les étiquettes, les clés (lus par leur schéma depuis la livraison 8c-1 de B10)
  'POST /user-fields': { schema: corpsChampCree },
  'PATCH /user-fields/:key': { schema: corpsChampModifie },
  'DELETE /user-fields/:key': SANS_CORPS,
  'POST /tags': { schema: corpsEtiquetteCreee },
  'PATCH /tags': { schema: corpsEtiquetteRenommee },
  // L'étiquette passe dans l'adresse (`?tag=`), pas dans un corps.
  'DELETE /tags': SANS_CORPS,
  // 🔴 Une clé créée depuis Claude ne porte que les droits d'une application (spec offres v2) : elle passe par la
  // conversation, et une consigne glissée dans un message lu par Claude ne doit pas pouvoir en tirer un accès plus large.
  'POST /api-keys': { schema: saisieDeCle, valeursAbsentes: { 'scopes[]': { valeurs: DROITS_DE_LA_CONSOLE, raison: DROITS_DE_LA_CONSOLE_RAISON } } },

  // Le bac à sable et la connaissance de l'agent IA
  'POST /agents/:agentId/test': { schema: saisieDEssai },
  'POST /agents/:agentId/knowledge': { schema: saisieDeFiche, noms: { titre: 'fiches[].titre', corps: 'fiches[].corps' } },
  'DELETE /agents/:agentId/knowledge/:ficheId': SANS_CORPS,
  'POST /agents/:agentId/knowledge/supprimer': { schema: saisieDeSuppression },
  'POST /agents/:agentId/knowledge/document': {
    schema: saisieDeDocument,
    absents: { dataUrl: 'le fichier lui-même : l’outil en reçoit le texte, extrait sur le poste de la personne' },
  },
  'POST /agents/:agentId/knowledge/apercu': { schema: saisieDeSite, absents: { pages: 'lues par l’import seulement, jamais par l’aperçu' } },
  'POST /agents/:agentId/knowledge/import': { schema: saisieDeSite, absents: { portee: 'lue par l’aperçu seulement, l’import prend ses pages' } },

  // L'offre et ses paiements
  'POST /credit/paiement': { schema: saisieDePaiement },
  'POST /offre/paiement': { schema: corpsSchema },
  // L'essai sans carte (2026-12-17) : `subscribe_pro` l'ouvre de lui-même, sous le même nom de formule que le paiement.
  'POST /offre/essai': { schema: corpsEssaiSchema },
  'PUT /offre/numero': { schema: corpsRendreSchema },
  'POST /credit-whatsapp/option': {
    schema: CORPS_OPTION,
    absents: { origine: 'la page où Stripe ramène la personne dans la console ; l’outil rend sa propre adresse' },
  },
  'POST /credit-whatsapp/achat': { schema: saisieAchatWhatsapp },
  // Les gestes payants de l'offre (B10, livraison 6a), au oui d'un admin : la console envoie l'état qu'elle a lu (`depuis`)
  // et le pas (`cible`) ; l'outil lit la quantité affichée et prépare le pas (`change` : add ou remove), le oui la relit au clic.
  'POST /offre/sieges': { schema: corpsSiegesSchema, absents: { depuis: PAS_LU, cible: PAS_LU } },
  'POST /offre/packs-contacts': { schema: corpsPacksSchema, absents: { depuis: PAS_LU, cible: PAS_LU } },
  'PATCH /credit-whatsapp/option': { schema: CORPS_PLACES, absents: { depuis: PAS_LU, cible: PAS_LU } },
  'POST /offre/resiliation': { schema: corpsResiliationSchema, noms: { resilier: 'cancel' } },
  'POST /offre/pro/demarrer': SANS_CORPS,
  'POST /offre/portail': SANS_CORPS,
  // Le compte (B10, livraison 6b).
  'DELETE /oauth/autorisations/:id': SANS_CORPS,
  'DELETE /api-keys/:id': SANS_CORPS,
  'PUT /moi/emails': { schema: majEmailsSchema, noms: { langue: 'language', commerciaux: 'information_emails', transferts: 'team_alerts' } },
  'PATCH /nom': { schema: nomEspaceSchema, noms: { nom: 'name' } },
  'PATCH /settings/timezone': { aLaMain: 'le fuseau seul (timezone), lu sans schéma par la route : set_business_hours le prend sans les jours' },
  // L'équipe (B10, livraison 6c) : des corps lus sans schéma par les fonctions de Compte & équipe, que les outils
  // appellent sous les mêmes noms.
  'POST /invitations': { aLaMain: 'l’adresse, le rôle et le nom, lus sans schéma par `lireInvitation` : invite_member les prend sous les mêmes noms (email, role, name)' },
  'PATCH /users/:userId/name': { aLaMain: 'le nom (name), lu sans schéma par `renommerMembre` : rename_member le prend sous le même nom' },
  'PATCH /users/:userId/role': { aLaMain: 'le rôle (role), lu sans schéma par `changerRoleMembre` : set_member_role le prend sous le même nom' },
  'PATCH /users/:userId/disabled': { aLaMain: 'l’état (disabled), lu sans schéma par `changerEtatMembre` : set_member_disabled le prend sous le même nom' },
  'DELETE /users/:userId': SANS_CORPS,
  // Les webhooks entrants (B10, livraison 7a).
  'POST /webhooks': {
    aLaMain: 'le réglage, lu sans schéma par `preparerConfigurationWebhook` : create_incoming_webhook le prend en snake_case '
      + '(creates_contacts, opt_in, requis), ses règles en { path, target }, et sans scénario, que update_incoming_webhook branche au clic d’un admin',
  },
  'PATCH /webhooks/:id': {
    aLaMain: 'le réglage partiel, lu sans schéma par `preparerConfigurationWebhook` : update_incoming_webhook le prend en snake_case '
      + '(creates_contacts, opt_in, scenario_id, start_node_id, cooldown_seconds), ses règles en { path, target }',
  },
  'DELETE /webhooks/:id': SANS_CORPS,
  'POST /webhooks/:id/secret': SANS_CORPS,
  'DELETE /webhooks/:id/secret': SANS_CORPS,
  'DELETE /webhooks/:id/payload': SANS_CORPS,
  // L'e-mail (B10, livraison 7b).
  'PATCH /email/accounts/:id': {
    schema: accountPatch,
    noms: { fromName: 'from_name', fromAddress: 'from_address', replyTo: 'reply_to', reponsesDansInbox: 'replies_in_inbox' },
    absents: {
      host: 'le serveur d’une boîte se règle dans la console : le mot de passe stocké partirait vers le nouveau serveur',
      port: 'idem', secure: 'idem', username: 'idem',
      password: 'le mot de passe SMTP se tape dans la console, il ne passe jamais par Claude',
    },
  },
  'DELETE /email/accounts/:id': SANS_CORPS,
  'POST /email/accounts/:id/test': { schema: testSendBody },
  'POST /email/templates': { schema: templateCreate },
  'PATCH /email/templates/:id': { schema: templatePatch },
  'DELETE /email/templates/:id': SANS_CORPS,
  // Les automations (B10, livraison 7d).
  'POST /automations': {
    aLaMain: 'le réglage, lu sans schéma par `parseBody` (`creerAutomation`) : create_automation le prend en snake_case (trigger_kind, '
      + 'trigger_config, scenario_id, cooldown_seconds), toujours éteint (update_automation l’allume au clic d’un admin) ; ni '
      + 'conditionGroup ni startNodeId, que l’écran ne règle pas, ni accordMarketing, la case qui atteste au nom de l’admin qui la coche dans la console',
  },
  'PATCH /automations/:id': {
    aLaMain: 'le réglage partiel, lu sans schéma par `parseBody` (`modifierAutomation`) : update_automation le prend en snake_case '
      + '(enabled, trigger_kind, trigger_config, scenario_id, cooldown_seconds), l’allumage et tout changement d’une automation allumée '
      + 'au clic d’un admin ; ni conditionGroup, ni startNodeId, ni accordMarketing, comme create_automation',
  },
  'DELETE /automations/:id': SANS_CORPS,
  // L'éditeur de scénario (B10, livraison 7e-1).
  'POST /workflows/:id/duplicate': SANS_CORPS,
  'POST /workflows/js-test': {
    aLaMain: 'le code, la valeur et le champ source, lus sans schéma : test_js_function les prend sous code, value et source_field',
  },
  'POST /workflows/:id/blocs/:nodeId/modele': {
    aLaMain: 'le corps de `POST /templates` sans le nom : create_template prend le modèle entier, son nom compris, que la recette '
      + 'nomme une fois approuvé (update_scenario) ; l’éditeur le crée depuis le bloc ouvert, dont aucun outil ne voit l’identifiant',
  },
  'DELETE /workflows/:id/programmation': SANS_CORPS,

  // Les widgets
  'POST /widgets': { schema: creationWidget, absents: { ouvre: CHAT_DU_SITE, chat: CHAT_DU_SITE }, valeursAbsentes: { devenir: DEVENIR_AGENT } },
  'PATCH /widgets/:id': { schema: modificationWidget, absents: { ouvre: CHAT_DU_SITE, chat: CHAT_DU_SITE }, valeursAbsentes: { devenir: DEVENIR_AGENT } },
  // Supprimer une bulle (B10, livraison 7e-2).
  'DELETE /widgets/:id': SANS_CORPS,

  // La médiathèque (B10, livraison 7e-2).
  'POST /rcs/media': {
    aLaMain: 'le fichier, lu sans schéma en data URL depuis l’ordinateur, et son nom : add_media prend le fichier par son adresse '
      + 'publique (url), téléchargé sous les gardes de l’en-tête d’un modèle puis jugé par les mêmes contrôles (`jugerFichier`), '
      + 'et son nom sous name',
  },
  'DELETE /rcs/media/:code': SANS_CORPS,

  // L'Inbox. Affecter, répondre, envoyer un modèle, lancer un scénario et transcrire lisent leur corps par un schéma (B10,
  // livraison 8c-2). Les deux envois au oui (un modèle, un scénario) désignent la personne par phone ou contact_id, la
  // route par la conversation de son adresse.
  'POST /conversations/:conversationId/prendre': SANS_CORPS,
  'POST /conversations/:conversationId/assignee/moi': SANS_CORPS,
  'PATCH /conversations/:conversationId/assignee': { schema: corpsAffectation, noms: { assignee: 'member_id', groupe: 'group_id' } },
  'POST /conversations/:conversationId/reply': {
    schema: corpsReponse,
    absents: {
      redactionOrigine: 'ce que l’opérateur avait écrit avant de faire traduire à l’écran (POST .../traduire, exclue : le modèle qui '
        + 'pilote écrit lui-même dans la langue du contact) : une réponse de Claude n’a pas de brouillon d’origine à garder',
    },
  },
  'POST /conversations/:conversationId/send-file': {
    schema: corpsEnvoiFichier,
    absents: {
      fichier: 'l’adresse du fichier de la médiathèque, que send_message prend dans le message au format de Meta (message.<type>.link) : '
        + 'une adresse de la médiathèque de l’espace y part déposée chez Meta comme ici (mediaDeLaMediatheque, src/inbox/fichier-joint.ts)',
      legende: 'la légende du média, que send_message prend dans le message au format de Meta (message.<type>.caption, 1 024 caractères)',
    },
  },
  'POST /conversations/:conversationId/send-template': {
    schema: corpsEnvoiModele,
    noms: { templateName: 'name', bodyParams: 'values', 'bodyParams[]': 'values[]' },
    absents: {
      headerMediaUrl: 'l’en-tête d’un envoi de Claude est celui du modèle, déposé à sa création (create_template, example.header_url) '
        + 'et repris au clic du oui par le chemin de POST /v1/sends (getTemplateHeaderMedia) : une adresse tapée à la main n’est que le '
        + 'secours de la console pour un vieux modèle sans média, que ce chemin refuse (raisonNonEnvoyable)',
      headerFormat: 'le format de l’en-tête vient avec son média, celui du modèle (voir headerMediaUrl)',
      templateCategory: 'lue chez Meta au clic du oui par le chemin de POST /v1/sends (modeleEnvoyable), jamais prise dans la requête : '
        + 'la console la déclare d’après sa liste de modèles',
    },
  },
  'POST /conversations/:conversationId/workflow': { schema: corpsLancementScenario, noms: { workflowId: 'scenario' } },
  'POST /conversations/:conversationId/release': SANS_CORPS,
  // L'Inbox depuis Claude (B10, livraison 2a) : les marques n'ont pas de corps, `update_conversation` les porte.
  'POST /conversations/:conversationId/archive': SANS_CORPS,
  'DELETE /conversations/:conversationId/messages': SANS_CORPS,
  'POST /conversations/:conversationId/unarchive': SANS_CORPS,
  'POST /conversations/:conversationId/signaler': SANS_CORPS,
  'POST /conversations/:conversationId/ne-plus-signaler': SANS_CORPS,
  'POST /conversations/:conversationId/urgent': SANS_CORPS,
  'POST /conversations/:conversationId/ne-plus-urgent': SANS_CORPS,
  'POST /conversations/:conversationId/traiter': SANS_CORPS,
  'POST /conversations/:conversationId/ne-plus-traiter': SANS_CORPS,
  'POST /conversations/:conversationId/mettre-en-attente': { schema: corpsMiseEnAttente, noms: { vuJusqua: 'seen_until' } },
  'POST /conversations/:conversationId/ne-plus-attendre': SANS_CORPS,
  'POST /conversations/:conversationId/read': SANS_CORPS,
  'POST /conversations/:conversationId/messages/:messageId/transcrire': { schema: corpsTranscription, noms: { traduire: 'translate_to' } },

  // Les contacts
  // Lus par leur schéma depuis la livraison 8c-3 de B10.
  'PATCH /contacts/:contactId/blocked': { schema: corpsBlocage },
  // La fiche (B10, livraison 7g-4) : le nom et les champs à vider par update_contact ; une valeur par set_contact_field
  // (sous value, sa clé sous key) ; les étiquettes par tag_contacts, qui ne publie pas « tag ajouté » (🔴 aucune automation
  // sur étiquette sans clic) ; le consentement par set_contacts_consent, au oui, qui ne lève jamais un STOP (lever un STOP
  // reste à l'opérateur devant la fiche, autorité `fiche`).
  'PATCH /contacts/:contactId': {
    schema: saisieFicheOperateur,
    noms: {
      fields: '', 'fields{}': 'value', profileName: 'name', removeFields: 'clear_fields', 'removeFields[]': 'clear_fields[]',
      optInStatus: 'consent',
    },
  },
  // 🔴 Le BSUID reste absent de create_contact, exprès (B10, livraison 7g-1). Un champ par entrée de la liste de l'outil :
  // la clé de l'objet sous fields[].key, sa valeur sous fields[].value.
  'POST /contacts': {
    schema: saisieDeContact, noms: { fields: '', 'fields{}': 'fields[].value' },
    absents: { bsuid: BSUID_ABSENT },
  },
  'POST /contacts/import/preview': { schema: corpsApercuImport },
  // Une colonne par entrée de la liste de l'outil : l'en-tête, clé de l'objet columns, sous mapping[].header, sa cible
  // sous mapping[].target ; la route ne juge pas la colonne, l'import le fait.
  'POST /contacts/import': { schema: saisieImportCsv, noms: { mapping: '', 'mapping.columns': '', 'mapping.columns{}': 'mapping[]' } },
  // L'action en masse (B10, livraison 7g-4) : poser ou retirer des étiquettes par tag_contacts (add_tags, remove_tags, la
  // même forme), un champ par set_contact_field (key ; sa valeur, sans type ni borne à la route, sous value), le
  // consentement par set_contacts_consent (consent), au oui dans les deux sens.
  'POST /contacts/bulk': {
    schema: corpsEnMasse,
    noms: { action: '', 'action.tags': 'add_tags', 'action.tags[]': 'add_tags[]', 'action.value': 'consent' },
    absents: { target: CIBLE_A_PART, 'action.type': ACTION_PAR_L_OUTIL },
  },
  'POST /contacts/purge': { schema: corpsPurge, absents: { confirm: CONFIRMATION_DU_OUI, target: CIBLE_DE_LA_PURGE } },
  // Les segments enregistrés (B10, livraison 7g-5) : le corps se lit sans schéma (`nomValide`, `filtresValides`), et ses
  // filtres sont ceux de la console ; l'outil prend name et les critères de find_contacts, que la cible commune traduit en
  // ces filtres avant les MÊMES contrôles (`creerSegment`, `modifierSegment`).
  'POST /contacts/segments-enregistres': {
    aLaMain: 'le nom et les filtres, lus sans schéma par creerSegment : create_saved_segment prend name et les critères de find_contacts, lus par la cible commune',
  },
  'PATCH /contacts/segments-enregistres/:id': {
    aLaMain: 'le nom et les filtres, lus sans schéma par modifierSegment : update_saved_segment prend name et les critères de find_contacts, lus par la cible commune',
  },
  'DELETE /contacts/segments-enregistres/:id': SANS_CORPS,

  // Les réglages, lus par leur schéma depuis la livraison 8c-1 de B10. Le débranchement de la poussée se dit « none »
  // dans l'outil (voir ECARTS) ; les jours des heures d'ouverture s'y appellent `hours`, à côté du fuseau (6b).
  'PATCH /settings/poussee-optout': { schema: corpsPousseeOptout },
  // Le mode de passage de l'agent de Meta (lot 7 du CSM, livraison 7.4).
  'PATCH /settings/mba-handoff': { schema: corpsModePassage },
  'PATCH /settings/agents-peuvent-prendre': { schema: corpsAgentsPeuventPrendre, noms: { actif: 'agents_can_take' } },
  'PATCH /settings/control-handback': { schema: corpsReprise, noms: { seconds: 'handback_seconds' } },
  'PATCH /settings/business-hours': { schema: corpsHeuresOuverture, noms: { businessHours: 'hours' } },

  // Les modèles WhatsApp, lus par leur schéma depuis la livraison 8c-4 de B10. Les outils prennent le modèle entier au
  // format de Meta (`template`, jugé par `schemaModeleMeta` puis traduit vers ce corps par `versModeleConsole`), et
  // l'annoncent depuis la livraison 9a (décision de Julien du 2026-12-02), durée de validité comprise. Une correction ne
  // pose qu'un en-tête texte : update_template refuse un en-tête image, vidéo ou document, et l'annonce.
  'POST /templates': {
    schema: corpsCreationModele, noms: { name: 'template.name', ...NOMS_DU_MODELE }, absents: ABSENTS_DU_MODELE, valeursAbsentes: SANS_FLOW,
  },
  'PATCH /templates/:templateName': {
    schema: corpsModificationModele, noms: NOMS_DU_MODELE, absents: ABSENTS_DU_MODELE,
    valeursAbsentes: {
      ...SANS_FLOW,
      'header.format': {
        valeurs: ['IMAGE', 'VIDEO', 'DOCUMENT'],
        raison: 'update_template ne pose qu’un en-tête texte (son refus « unsupported ») : un en-tête image, vidéo ou document se '
          + 'redéposerait chez Meta, ce que la correction ne fait pas ; create_template le prend sur un nouveau modèle',
      },
    },
  },
  'DELETE /templates/:templateName': SANS_CORPS,
  // L'en-tête d'un modèle (B10, livraison 7e-2).
  'POST /media': {
    aLaMain: 'le fichier d’en-tête, lu sans schéma en data URL, que la console dépose avant de créer le modèle : create_template '
      + 'le prend par son adresse publique dans le composant HEADER, puis le dépose chez Meta lui-même',
  },

  // Les webhooks sortants
  'POST /evenements/adresses': { schema: creationAdresse },
  'PATCH /evenements/adresses/:adresseId': { schema: modificationAdresse },
  'POST /evenements/adresses/:adresseId/rotation': SANS_CORPS,
  'DELETE /evenements/adresses/:adresseId': SANS_CORPS,
  'POST /evenements/adresses/:adresseId/essai': SANS_CORPS,
  'POST /evenements/envois/:envoiId/rejeu': SANS_CORPS,
  // Le rejeu des échecs (B10, livraison 7e-2) : la date sous le nom de l'API publique (`corpsRejeu`).
  'POST /evenements/adresses/:adresseId/rejeu-echecs': { schema: saisieRejeu, noms: { depuis: 'since' } },

  // Les agents IA et le répondeur
  'PUT /repondeur': { schema: corpsQuiRepond },
  'POST /agents': { schema: creationAgent },
  // Le libellé et le nom donné au contact par update_agent, l'inactivité et le contact inconnu par set_agent_limits (B10,
  // livraison 7g-2).
  'PATCH /agents/:agentId': {
    schema: modificationAgent,
    noms: {
      contenu: '', maxTours: 'max_turns', maxAppelsOutils: 'max_tool_calls', ficheVersionAttendue: 'fiche_version',
      inactiviteMinutes: 'inactivity_minutes', contactInconnu: 'unknown_contact',
    },
    absents: {
      budgetMicroEur: 'converti : set_agent_limits le prend en euros (budget_eur)',
      status: 'posé par activate_agent (active : vrai ou faux)',
      transfertMode: 'posé par set_transfer_mode (agent_id, mode)',
      mentionIa: 'une IA ne réécrit pas la phrase qui annonce qu’elle en est une (spec du lot 8a) : mention_ia_langue choisit l’une des phrases relues, un texte libre se tape dans la console',
    },
    valeursAbsentes: {
      contactInconnu: {
        valeurs: ['tous'],
        raison: '🔴 « tous » ouvre les outils d’écriture d’un agent à une personne qu’il ne connaît pas : set_agent_limits ne fait que resserrer, l’ouvrir se règle dans la console (décision Q3 de la 7g)',
      },
    },
  },

  // Les campagnes, lues par leur schéma depuis la livraison 8c-4 de B10. prepare_campaign prépare une campagne de modèle
  // WhatsApp, qui ne part qu'au clic d'un admin sur une page qui dit tout ce qui partira : un réglage de la console qu'il ne
  // porte pas est absent, avec sa raison. La cible se compare critère par critère (`tests/parite/criteres.ts`) : l'outil
  // prend ceux de find_contacts à plat, que la cible commune (`lireCibleMcp`) traduit en ce `contactTarget`. Le débit et le
  // réessai des échecs, décidés le 2026-12-02 (B10, livraison 8d) : rate_per_minute et retry_failures, aux défauts de la
  // console (60 par minute, réessai coché), que la page du oui montre. Les heures ouvrées, les réponses à l'équipe et leur
  // répartition, décidées le même jour (B10, livraison 9b) : business_hours_only, replies_to, assignment et
  // assignment_member_id, sous les valeurs de la route, que la page du oui montre aussi. La campagne de scénario, décidée
  // le même soir (B10, livraison 9c) : scenario, un scénario du Builder (son identifiant ou son code, résolu dans l'espace),
  // dont la page du oui dit la version, l'ouverture et chaque envoi du parcours.
  'POST /campaigns': {
    schema: corpsCampagne,
    noms: {
      paramMapping: 'variables', 'paramMapping[]': 'variables[]', repondeur: 'responder', repondeurAgentId: 'responder_agent_id', contactTarget: '',
      ratePerMinute: 'rate_per_minute', reessayer: 'retry_failures',
      businessHoursOnly: 'business_hours_only', devenir: 'replies_to', assignation: 'assignment', assignationUserId: 'assignment_member_id',
      workflowId: 'scenario',
    },
    absents: {
      category: 'la catégorie est celle du modèle chez Meta (spec de prepare_campaign, choix 4) : l’outil la lit, il ne la choisit pas',
      channel: RCS_LOT_7,
      rcsAgentId: RCS_LOT_7,
      rcsMessage: RCS_LOT_7,
      webhookId: 'une campagne au fil de l’eau, que les arrivées d’un webhook entrant alimentent : elle reste à la console, décision de '
        + 'Julien du 2026-12-02 (B10, livraison 9b) : rare, et longue à dire sur une page de oui (une campagne sans fin, qui écrit à '
        + 'chaque contact qui arrive)',
      chaine: 'la chaîne de repli (un étage RCS ou e-mail après le premier) : elle reste à la console, décision de Julien du '
        + '2026-12-02 (B10, livraison 9b) : rare, et longue à dire sur une page de oui (un canal, un contenu et un devenir par étage) ; '
        + 'le RCS relève en outre du lot 7',
      rattrapageHorsHoraires: 'la console le dérive des heures ouvrées (son contraire, `entreeDeCreation`) ; prepare_campaign aussi, de '
        + 'business_hours_only, sans paramètre à prendre : jamais un couple que la console n’écrit pas (relecture de la 8d, livraison 9b)',
    },
  },
  // La date d'une campagne programmée se pose à sa préparation (prepare_campaign scheduled_for), que la page du oui montre :
  // le clic de l'admin la programme.
  'POST /campaigns/:campaignId/run': {
    schema: corpsLancementCampagne,
    absents: { scheduledAt: 'posée à la préparation (prepare_campaign scheduled_for) et montrée par la page du oui, dont le clic la programme' },
  },
  'POST /campaigns/:campaignId/pause': SANS_CORPS,
  'POST /campaigns/:campaignId/cancel-schedule': SANS_CORPS,
  // La gestion des campagnes (B10, livraison 5a) : l'adresse dit tout.
  'POST /campaigns/:campaignId/recipients/:recipientId/retry': SANS_CORPS,
  'POST /campaigns/:campaignId/stop': SANS_CORPS,
  'POST /campaigns/:campaignId/archive': SANS_CORPS,
  'POST /campaigns/:campaignId/unarchive': SANS_CORPS,
  'DELETE /campaigns/:campaignId': SANS_CORPS,

  // Les scénarios, lus par leur schéma depuis la livraison 8c-5 de B10. Le nom sous `nom` : create_scenario le veut unique
  // dans l'espace (à la casse et aux espaces près), la console non. update_scenario le pose avec la recette entière : en
  // brouillon, jamais sur un scénario publié (Q7 de la 7g ; un envoi le vise par son nom), sans brouillon, sur un scénario de
  // l'API ou de Claude seulement, qu'il publie ; le nom seul, de tout scénario (celui de la console compris), se change par
  // rename_scenario (lot « parité du lot 1 », point 4).
  // Le brouillon de la console (un graphe) et celui de l'outil (une recette, `brouillon: true`) n'ont pas la même forme.
  'POST /workflows': { schema: corpsCreationScenario, noms: { name: 'nom' }, absents: { graph: GRAPHE_PAR_LA_RECETTE } },
  'PATCH /workflows/:id': { schema: corpsModificationScenario, noms: { name: 'nom' }, absents: { graph: GRAPHE_PAR_LA_RECETTE } },
  'DELETE /workflows/:id': SANS_CORPS,

  // Les clients d'une agence (`src/mcp/outils-agence.ts`) : les mêmes gestes, sous leurs noms anglais.
  'POST /clients': {
    schema: creationClient, noms: { nom: 'name', ia: '', 'ia.mode': 'ai_mode', 'ia.euros': 'ai_budget_eur' },
    absents: { formule: 'Claude crée toujours en Free : une formule payante passe par set_client_plan, où la personne lit le prix et confirme' },
    valeursAbsentes: { 'ia.mode': MODES_IA_EN_ANGLAIS },
  },
  'PATCH /clients/:clientId': {
    schema: formuleClient, noms: { formule: 'plan' }, valeursAbsentes: { formule: { valeurs: ['base'], raison: 'l’outil l’annonce sous son nom public, « free »' } },
  },
  'PUT /clients/:clientId/ia': { schema: iaClient, noms: { mode: 'ai_mode', euros: 'ai_budget_eur' }, valeursAbsentes: { mode: MODES_IA_EN_ANGLAIS } },
  'PUT /clients/:clientId/ligne': { schema: ligneClient, noms: { prise: 'active' } },
  'POST /clients/:clientId/ligne/recharge': { schema: saisieAchatWhatsapp, noms: { offre: 'amount' } },
  'POST /clients/:clientId/invitations': { schema: invitationClient, noms: { nom: 'name' } },
  // Publier : rien dans le corps ; le brouillon publié est celui que montre la mise en ligne (`propose_go_live`).
  'POST /workflows/:id/publish': SANS_CORPS,

  // Les formulaires WhatsApp (B10, livraison 7c) : la route lit son corps à la main (`parseFlowBody`, `src/http/flows.ts`) ;
  // l'outil annonce les mêmes clés, `save_to` et `visible_if` dans les éléments, refuse toute autre clé et une image
  // (elle se pose dans la console), puis passe par la MÊME lecture.
  // Un corps qui porte `flow_json` prend l'autre lecture (`lireFlowJsonSaisi`, 2026-12-04), que les outils annoncent aussi.
  'POST /flows': { aLaMain: 'corps lu par parseFlowBody, ou par lireFlowJsonSaisi avec flow_json, sans schéma Zod : create_whatsapp_form en annonce les clés et refuse les autres' },
  'PATCH /flows/:flowId': { aLaMain: 'corps lu par parseFlowBody, ou par lireFlowJsonSaisi avec flow_json, sans schéma Zod : update_whatsapp_form en annonce les clés et refuse les autres' },
  'POST /flows/:flowId/duplicate': SANS_CORPS,
  'POST /flows/refresh': SANS_CORPS,
  // Publier : rien dans le corps ; le formulaire publié est celui que montre la page du oui (`publish_whatsapp_form`).
  'POST /flows/:flowId/publish': SANS_CORPS,
  'DELETE /flows/:flowId': SANS_CORPS,
};

/**
 * Les écarts connus, route par route : la suite de la liste de travail du lot 1 (B0 pour les bornes, B10 pour les
 * champs). Une ligne se retire le jour où l'outil la comble ; le test refuse une ligne qui ne se vérifie plus.
 */
export const ECARTS: Readonly<Record<string, readonly string[]>> = {
  // B10, Shopify (livraison 7f-2), voulu comme en 4b : l'agent qui relance un panier est annoncé `format: uuid`, le motif
  // de zod n'apprend rien au modèle, et la route refuse le reste.
  // `preparer` (2026-12-31), voulu : un geste d'ÉCRAN. La fenêtre « Votre agent IA » de la console fait naître la relance
  // éteinte pour montrer son scénario sous le dialogue ; depuis un outil, `set_shopify_message` pose déjà le message et
  // l'agent d'une ligne sans l'allumer (`active: false`), et n'a aucun scénario à montrer.
  'PUT /integrations/shopify/lignes/:evenement': ['agentId : motif non annoncé', 'preparer : absent de l’outil'],
  // La plage de l'agent répondeur (0401, 2026-12-31), REPORTÉE (`todo.md`) : `set_default_responder` prépare un bouton du
  // oui dont le choix entre dans une empreinte, et sa description régénère la doc, la vitrine et le plugin. D'ici là, un
  // agent désigné depuis un outil garde la plage en vigueur (`plageEcrite`), et elle se règle dans la console.
  'PUT /repondeur': ['plage : absent de l’outil'],
  // B10, livraison 4b, voulus. Un identifiant annoncé `format: uuid` (le motif de zod n'apprend rien au modèle) ; la clé
  // d'une variable, fermée pour `fiche` et `systeme`, libre pour `champ` (un champ de l'espace) : un schéma d'outil ne
  // sait pas dire « fermée ou libre », sa description renvoie aux listes de `list_connector_calls`, la route refuse le reste.
  'POST /agent-requetes': ['sourceId : motif non annoncé', 'variables[].origine.cle : valeurs permises non annoncées'],
  'PATCH /agent-requetes/:id': ['variables[].origine.cle : valeurs permises non annoncées'],
  'POST /agents/:agentId/tools/connecteur': ['requeteId : motif non annoncé'],
  // B10, livraison 9a, voulus : `null` vaut « sans en-tête » et « sans pied de page » dans la console ; le format de Meta
  // le dit en omettant le composant HEADER ou FOOTER, qui n'a pas de forme nulle.
  'POST /templates': ['footer : type null non annoncé', 'header : type null non annoncé'],
  'PATCH /templates/:templateName': ['footer : type null non annoncé', 'header : type null non annoncé'],
  // B10, livraison 8c-4, voulus : un identifiant de contact est annoncé `format: uuid` (jamais vide), et `null` vaut « aucune
  // variable » dans la console, que l'outil dit en omettant `variables`.
  'POST /campaigns': ['contactIds[] : minLength 1 non annoncé', 'paramMapping : type null non annoncé'],
  // B10, livraison 8c-1, voulu : l'appel prévenu à chaque désabonnement se débranche par « none » dans `set_optout_push`
  // (1c), jamais par null, qu'un modèle envoie volontiers pour « rien » ; et le oui d'un admin montre la coupure avant tout effet.
  'PATCH /settings/poussee-optout': ['requestId : type null non annoncé'],
  // B10, livraison 7g-3, relecture, voulu : le minimum de la valeur d'un geste dépend de sa sorte (un tag, un caractère ;
  // une variable, vide permise : elle vide le champ). Un schéma d'outil ne dit pas une borne qui dépend du type : elle est
  // dite en mots, et l'annoncer à 1 refusait une variable vidée que la route accepte.
  'PATCH /agents/:agentId/tools/:outilId': ['gestes[].valeur : minLength 1 non annoncé'],
  // B10, livraison 7e-2, voulu : la date annoncée `format: date-time`, l'exemple avec son fuseau dans la description. Les deux
  // motifs de zod (avec et sans secondes) n'apprennent rien de plus au modèle, et la fonction partagée refuse le reste en le
  // disant (« date ISO 8601 attendue, avec son fuseau »).
  'POST /evenements/adresses/:adresseId/rejeu-echecs': ['depuis : motif non annoncé'],
  // « En attente » (0398), voulu pour la même raison : `seen_until` est annoncé `format: date-time`.
  'POST /conversations/:conversationId/mettre-en-attente': ['vuJusqua : motif non annoncé'],
  // B10, livraison 8c-3, voulus. Le numéro d'un contact : la route refuse un texte vide, l'outil annonce le motif E.164
  // (`+` et de 8 à 15 chiffres), qui en exige déjà neuf caractères ; une longueur de plus n'apprendrait rien au modèle, et la
  // comparaison ne lit pas les longueurs d'un motif. Les étiquettes d'un import : la route coupe aussi un texte « a, b » aux
  // virgules, une tolérance qu'aucun appelant n'emploie (la console envoie une liste) ; import_contacts ne prend que la
  // liste, où une étiquette qui porte une virgule reste entière.
  'POST /contacts': ['phone : minLength 1 non annoncé'],
  'POST /contacts/import': ['tags : type string non annoncé'],
  // B0, bornes annoncées : l'identifiant d'un scénario est un uuid, que l'outil ne dit pas
  'POST /widgets': ['workflowId : motif non annoncé'],
  'PATCH /widgets/:id': ['workflowId : motif non annoncé'],
};
