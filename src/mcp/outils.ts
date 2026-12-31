import { ficheOutilMcp, MAX_MESSAGES_MCP as LIMITE_MESSAGES_MCP, type ScopeMcp } from '../../web/lib/partage/catalogue-mcp';
import type { ViaMcp } from './via';
import type { DepsAgenceMcp } from './outils-agence';
import { OUTILS_HORS_OPENAI } from './openai';
import type { ConversationSummary, ConversationMessage, ListConversationsOptions, ControlOwner } from '../inbox/store.pg';
import { RECHERCHE_CONVERSATIONS_MAX } from '../inbox/store.pg';
import type { InboxDep } from '../http/inbox';
import { z } from 'zod';
import type { MessagesTraduits } from '../inbox/ouverture';
import { LOT_CARACTERES_MAX, TRADUCTIONS_MAX_PAR_REQUETE, estLangueConsole } from '../traduction/traduire';
import type { AnalyseEtResume, BulkEdits, BulkTarget, ContactRow, ContactFilters, IssueActionEnMasse } from '../crm/contact-store.pg';
import type { SuiviSegments } from '../crm/segments';
import { LANGUES } from '../../web/lib/partage/langues';
import type { ProduitVuVue } from '../../web/lib/partage/segments';
import {
  repondreAvecUnMessage, repondreDansLaFenetre,
  type ConversationsRepondre, type DepsRepondre, type RefusReponse, type ResultatReponse,
} from '../inbox/repondre';
import { PHRASE_FORMAT_APPLICATION, phraseApplicationIndisponible, phraseMessageEnFile, phrasePremierMessage } from '../application/envoi';
import { PHRASE_FORMAT_DU_SITE } from '../chat-site/contenu';
import { journaliser } from '../lib/journal';
import type { AuditSink } from '../audit/journal';
import { apercuDuMessage, corpsPourMeta, schemaContenuMeta } from '../api/message-meta';
import { messageDeForme } from '../api/forme';
import { MetaApiError } from '../meta/errors';
import { parCause, type AuteurDuChangement } from '../inbox/evenements';
import { NumeroBloqueError } from '../meta/numero-delie';
import { FichierNonPrepare } from '../inbox/fichier-joint';
import { CODE_REFUS_CREDIT, CreditWhatsappRefus, type MotifRefusCredit } from '../credit-whatsapp/refus';
import { e164DepuisSaisie } from '../crm/phone';
import { LONGUEUR_MAX_ETIQUETTE, nettoyerEtiquettes, type PoseEtiquette } from '../crm/poser-etiquette';
import {
  DEBUT_AVATAR, MAX_AVATAR_URL, MAX_LIBELLE_WIDGET, MAX_NOM_WIDGET, MAX_PAR_HEURE_WIDGET, MAX_PHRASE_WIDGET,
  MOTIF_COULEUR, POSITIONS_WIDGET,
  creerWidget, listerEnVue, miseEnVue, modifierWidget, signalerLeChat,
  type ChampWidget, type DepsWidgets,
} from '../widgets/gestion';
import type { WorkflowResumeRow } from '../workflow/store.pg';
import type { PlafondPartage } from '../auth/plafond-partage';
import { RefusOutil, booleen, dateAvecFuseau, entierBorne, texteObligatoire, valeurOuRefus } from './saisie';
import type { DepsGuideMcp } from './guide';
import { decoderCurseur, encoderCurseur, idPublic, type DepotConversationsV1 } from '../api/conversations-v1';
import { AgentDeMetaGardeLeFil, type ControleDuFil, type IssueRendreLaMain } from '../inbox/fil';
import { modeEffectif, reglagesSousLOffre } from '../repondeur/mode';
import { OUTILS_AGENT, personneRequise, signataire, type DepsAgentMcp } from './outils-agent';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import { estUuid } from '../http/scope';
import { ATTENTE_DU_PAIEMENT, OUTILS_OFFRE, vueApresPaiement, type DepsBudgetMessagesMcp, type DepsGestionOffreMcp, type DepsOffreMcp, type DepsOptionMcp } from './outils-offre';
import { OUTILS_COMPTE, type DepsCompteMcp } from './outils-compte';
import { OUTILS_EQUIPE } from './outils-equipe';
import { OUTILS_GROUPES } from './outils-groupes';
import { OUTILS_AGENT_META } from './outils-agent-meta';
import type { MbaRouteDeps } from '../http/mba';
import type { MbaOutilsDeps } from '../http/mba-outils';
import type { PublicationMba } from '../mba/orchestration-publication';
import type { MbaHandoffMode } from '../settings/store.pg';
import { OUTILS_GESTES_NUMERO } from './outils-numero-gestes';
import { roleEffectif } from '../offres/membres';
import type { UserRow } from '../user/store.pg';

/** Ce que `list_members` rend d'un membre (B10, livraison 6c) : ce que Compte & équipe montre, état compris. */
export function membreListe(u: Pick<UserRow, 'id' | 'name' | 'email' | 'role' | 'disabled' | 'pending' | 'agence' | 'lastLoginAt'>) {
  return { id: u.id, name: u.name, email: u.email, role: u.role, disabled: u.disabled, pending: u.pending, agence: u.agence, last_login_at: u.lastLoginAt };
}
import { OUTILS_SCENARIOS, type DepsScenariosMcp } from './outils-scenarios';
import { OUTILS_MISE_EN_LIGNE, boutonDuOui, type DepsMiseEnLigneMcp } from './outils-mise-en-ligne';
import type { DepsCreationCle } from '../auth/creer-cle';
import { OUTILS_EVENEMENTS, type DepsEvenementsMcp } from './outils-evenements';
import { OUTILS_WEBHOOKS_ENTRANTS, type DepsWebhooksEntrantsMcp } from './outils-webhooks-entrants';
import { OUTILS_EMAIL, type DepsEmailMcp } from './outils-email';
import { OUTILS_FORMULAIRES, type DepsFormulairesMcp } from './outils-formulaires';
import { OUTILS_AUTOMATIONS } from './outils-automations';
import { OUTILS_EDITEUR_SCENARIOS } from './outils-editeur-scenarios';
import { OUTILS_MEDIAS, type DepsMediasMcp } from './outils-medias';
import { scenariosDesRayons, type WorkflowRouteDeps } from '../http/workflows';
import type { AutomationRouteDeps } from '../http/automations';
import { OUTILS_CHIFFRES, type DepsChiffresMcp } from './outils-chiffres';
import { OUTILS_NUMERO, type DepsNumeroMcp } from './outils-numero';
import { DELAI_ATTENTE_MESSAGES_MS, MESSAGES_MAX, RAPPEL_SI_PLEIN_S, REPERE_MAX, type AttenteMessagesMcp } from './attente-messages';
import { OUTILS_PREREQUIS, type DepsPrerequisMcp } from './outils-prerequis';
import { OUTILS_MODELES, type DepsModelesMcp } from './outils-modeles';
import { OUTILS_CAMPAGNES, type DepsCampagnesMcp } from './outils-campagnes';
import { OUTILS_GESTION_CAMPAGNES } from './outils-campagnes-gestion';
import { OUTILS_SEGMENTS, type DepsSegmentsMcp } from './outils-segments';
import { OUTILS_CHAMPS, type DepsChampsMcp } from './outils-champs';
import { OUTILS_FICHES, type DepsFichesMcp } from './outils-fiches';
import { OUTILS_INBOX, type DepsInboxMcp } from './outils-inbox';
import { OUTILS_AGENT_REGLAGES, type DepsAgentReglagesMcp } from './outils-agent-reglages';
import { OUTILS_CONNECTEURS, type DepsConnecteursMcp } from './outils-connecteurs';
import { OUTILS_APPELS, type DepsAppelsMcp } from './outils-appels';
import { OUTILS_SERVEURS_MCP, type DepsServeursMcp } from './outils-serveurs-mcp';
import { OUTILS_SUPPRESSION, type DepsSuppressionMcp } from './outils-suppression';
import { OUTILS_SHOPIFY } from './outils-shopify';
import { OUTILS_KLAVIYO } from './outils-klaviyo';
import { OUTILS_RCS, type DepsRcsMcp } from './outils-rcs';
import { OUTILS_HUBSPOT, OUTILS_HUBSPOT_DONNEES, OUTILS_HUBSPOT_LIGNES, type DepsHubspotMcp } from './outils-hubspot';
import { OUTILS_CHAINE, type DepsChaineMcp } from './outils-chaine';
import { OUTILS_PERFORMANCE_LAB, type DepsPerformanceLabMcp } from './outils-performance-lab';
import { OUTILS_PUBLICITES, type DepsPublicitesMcp } from './outils-publicites';
import { OUTILS_WOOCOMMERCE, type DepsWooMcp } from './outils-woocommerce';
import { OUTILS_CALENDLY, type DepsEtatCalendly } from './outils-calendly';
import { OUTILS_GOOGLE_SHEETS, type DepsEtatGoogleSheets } from './outils-google-sheets';
import type { DepsSynchroKlaviyo } from '../klaviyo/synchro';
import type { DepsGestionShopify } from '../shopify/gestion';
import type { AchatsShopifyVue } from '../../web/lib/partage/achats-shopify';
import type { VueOffre } from '../offres/vue';
import type { SourceOffres } from '../offres/offre.pg';
import { DROITS, type Fonction } from '../offres/offres';
import type { Parole } from '../agences/parole';
import { corpsRefusFonction } from '../offres/refus';
import { BOUTONS_EN_ATTENTE_MAX, OUTILS_DE_L_ETAPE, lireMiseEnService, selonCeQuIlVoit, type DepsMiseEnService } from './mise-en-service';
import type { ResumeContact } from '../crm/contact-history.pg';
import { verdictWhatsApp } from '../../web/lib/partage/joignabilite';
import { RAISONS_RISQUE } from '../../web/lib/partage/risque';
import type { Rayon } from '../workflow/rayon';
import { ECRANS, LISTES } from './ecran';
import { lienConversationConsole } from '../lib/lien-conversation';

/**
 * La famille d'un refus du Crédit WhatsApp ou du budget, par motif : recharger la ligne, sinon un état à changer (la ligne
 * inactive, le budget mensuel atteint). Une table exhaustive : un motif ajouté ne compile pas sans sa famille.
 */
const FAMILLE_DU_REFUS_CREDIT: Readonly<Record<MotifRefusCredit, 'credit_required' | 'conflict'>> = {
  solde: 'credit_required',
  ligne_inactive: 'conflict',
  budget: 'conflict',
};

export { RefusOutil } from './saisie';
// Les bornes d'un fichier d'outils que `tests/mcp-serveur.test.ts` relit dans les schémas : exportées d'ici.
export { DECALAGE_MAX_CAMPAGNES } from './outils-campagnes-gestion';
export { MAX_CONTACTS_TROUVES, DECALAGE_MAX_CONTACTS, LONGUEUR_MAX_NOM_MODELE, LONGUEUR_MAX_LANGUE, LONGUEUR_MAX_NOM_CAMPAGNE } from './outils-campagnes';
export { LONGUEUR_MAX_LIBELLE_CHAMP, LONGUEUR_MAX_CLE_CHAMP, LONGUEUR_MAX_VALEUR_CHAMP } from './outils-champs';
export { LONGUEUR_MAX_ETIQUETTE_OUTIL, LONGUEUR_MAX_NOM_CONTACT, LONGUEUR_MAX_CSV_OUTIL, LONGUEUR_MAX_ID_FICHE, LONGUEUR_MAX_ID_REQUETE } from './outils-fiches';
// La fiche d'un contact (B10, livraison 7g-4) : la borne du nom que `update_contact` applique et annonce.
export { LONGUEUR_MAX_NOM_FICHE_OUTIL } from './outils-fiches';
export { MAX_REPRISE_S } from '../http/settings';
export { MESSAGE_SUPPORT_MAX, SUJET_SUPPORT_MAX } from './outils-prerequis';

/**
 * Le catalogue d'outils exposé aux agents tiers par le serveur MCP.
 *
 * 🔴 Un outil n'a jamais de logique métier à lui : il appelle la fonction que la console appelle
 * (`reply_in_open_window` passe par `repondreDansLaFenetre`, les outils des widgets par `src/widgets/gestion.ts`).
 * Une seconde implémentation dériverait, et sur une surface d'écriture ce serait un agent qui écrit avec d'autres
 * garde-fous (fenêtre de 24 h, prise du fil, journal, phrase d'un widget).
 * Lecture d'abord, écriture étroite. Rien ne part vers de vrais contacts hors d'une conversation ouverte sans le clic
 * d'un admin dans la console (le oui, B8) : un modèle ou un scénario vers UNE personne (`send_template_to_contact`,
 * `send_scenario_to_contact`), et une campagne, mégaphone facturé sur un numéro dont Meta note la qualité, préparée en
 * brouillon (`prepare_campaign`), par une personne connectée.
 * 🔴 Aucun outil n'émet d'événement d'automation : un agent qui boucle sur 500 conversations déclencherait 500
 * automations facturées. Un tag posé ici ne réveille rien (la pose est appelée SANS publier), et la description le
 * dit.
 */

/** Le scope de clé d'API qu'un outil exige. Deux seulement : lire, et écrire. */
export type { ScopeMcp } from '../../web/lib/partage/catalogue-mcp';

/** Les actions d'agent IA rendues par `get_conversation` : les plus récentes, la conversation en porte peu. */
export const ACTIONS_DE_LA_CONVERSATION = 10;

export interface DepsMcp extends DepsRepondre, DepsChampsMcp, DepsFichesMcp, DepsInboxMcp, DepsAgentReglagesMcp, DepsConnecteursMcp, DepsAppelsMcp, DepsServeursMcp, DepsScenariosMcp, DepsMiseEnLigneMcp, DepsPrerequisMcp, DepsPerformanceLabMcp {
  /** L'offre de l'espace (`OffresEnCache`, lot 6, B2a) : la fonction de chaque outil s'y vérifie avant de l'exécuter. */
  offres: SourceOffres;
  /**
   * Le journal d'audit de l'espace (lot 1 du CSM virtuel, B0c) : le serveur y écrit chaque écriture réussie par un outil,
   * pour répondre à « qui a changé ça ? ». 🔴 REQUIS : un câblage qui l'oublierait ne tracerait rien, en silence.
   */
  journal: AuditSink;
  inbox: ConversationsRepondre & {
    listConversations(tenantId: string, opts?: ListConversationsOptions): Promise<ConversationSummary[]>;
    /** Les `n` plus récents, dans l'ordre chronologique : le MCP ne lit jamais le DÉBUT d'un fil. */
    getDerniersMessages(conversationId: string, n: number, avant?: { at: string; id: string }, o?: { avecRepris: true }): Promise<ConversationMessage[]>;
    getControlOwner(tenantId: string, waId: string): Promise<ControlOwner>;
    getAssignee(tenantId: string, conversationId: string): Promise<string | null | undefined>;
    setAssignee(tenantId: string, conversationId: string, assignee: string | null, par: AuteurDuChangement): Promise<boolean>;
    /**
     * Les groupes (lot 3 des groupes) : confier à un groupe par le MÊME chemin que la console (`assign_conversation`), et
     * dire quel groupe garde une conversation (`get_conversation`). Le magasin `PgInboxStore`, passé entier.
     */
    envoyerAuGroupe: InboxDep['envoyerAuGroupe'];
    cibleDe: InboxDep['cibleDe'];
    groupesPourAffectation: InboxDep['groupesPourAffectation'];
    /** Les fiches de conversations désignées par l'assistant (`tag_contacts`), dans l'espace seulement. */
    contactIdsDesConversations(tenantId: string, conversationIds: string[]): Promise<string[]>;
  };
  /**
   * L'attente du prochain message entrant (`wait_for_messages`), construite UNE fois par processus (`creerAttenteMessages`) :
   * elle compte les attentes ouvertes sur cette copie de l'API. 🔴 REQUISE : fabriquée à chaque appel, elle n'aurait aucun plafond.
   */
  attente: AttenteMessagesMcp;
  contacts: {
    /** Recherche de contacts (le même moteur de filtres que le mini-CRM). */
    query(tenantId: string, filtres: ContactFilters, limit: number, offset: number): Promise<ContactRow[]>;
    /** Le nombre de contacts d'une cible (`find_contacts`), le même compte que la liste des contacts. */
    count(tenantId: string, filtres: ContactFilters): Promise<number>;
    /** Les identifiants d'une cible dans l'espace (`lireCibleMcp`) : la même résolution que l'action en masse. */
    contactIdsForTarget(tenantId: string, target: BulkTarget, limite?: number): Promise<string[]>;
    /** La boutique et ses dates de suivi : un critère de commande sans boutique est refusé (`lireCibleMcp`). */
    suiviSegments(tenantId: string): Promise<SuiviSegments>;
    /** Les étiquettes d'une exclusion que l'espace ne connaît pas (`lireCibleMcp`) : la MÊME lecture que l'API publique. */
    etiquettesInconnues(tenantId: string, noms: string[]): Promise<string[]>;
    /** Les produits déjà vus dans les commandes de l'espace (`get_shopify_state`, lot 3) : de quoi viser un critère produit. */
    produitsVus(tenantId: string, recherche: string | undefined, limite: number): Promise<ProduitVuVue[]>;
    /** L'action en masse du mini-CRM (`tag_contacts`) : la MÊME écriture que la route, qui n'émet rien. */
    applyEditsMany(tenantId: string, target: BulkTarget, edits: BulkEdits): Promise<IssueActionEnMasse>;
    findByPhone(tenantId: string, phoneE164: string): Promise<ContactRow | null>;
    /**
     * Une fiche par son identifiant (`get_contact`, B10, livraison 7g-1), la MÊME lecture que la fiche de la console :
     * `null` si elle est absente, supprimée ou d'un autre espace.
     */
    getById(tenantId: string, contactId: string): Promise<ContactRow | null>;
    /** Combien de fiches ont chaque champ rempli (`get_field_usage`), la MÊME lecture que la route de la console. */
    fieldUsage(tenantId: string): Promise<{ total: number; parChamp: Record<string, number> }>;
    /**
     * Bloquer ou débloquer (`block_contact`) : le MÊME geste que la fiche du contact (`PATCH .../blocked`), signé de la
     * personne. `false` : aucune fiche vivante de ce nom dans l'espace.
     */
    setBlocked(tenantId: string, contactId: string, bloque: boolean, parUserId: string | null): Promise<boolean>;
    /** Le contact de ce fil est-il bloqué ? `control_conversation` ne rend pas la main sur lui. */
    isBlockedByWaId(tenantId: string, waId: string): Promise<boolean>;
    /** La dernière analyse et son résumé pour une page de fiches, en une requête filtrée sur l'espace. */
    analysesEtResumes(tenantId: string, contactIds: readonly string[]): Promise<Map<string, AnalyseEtResume>>;
    /** Le fil de chaque fiche d'une page (`conversation_url`), en une requête filtrée sur l'espace. */
    filsDesContacts(tenantId: string, contactIds: readonly string[]): Promise<Map<string, string>>;
  };
  /**
   * Les segments enregistrés du mini-CRM (B10, livraison 7g-5) : le MÊME dépôt que leur route, passé entier, pour leurs
   * quatre outils et `saved_segment` de la cible commune.
   */
  segmentsEnregistres: DepsSegmentsMcp['segmentsEnregistres'];
  /**
   * La pose d'étiquettes sur un contact (`src/crm/poser-etiquette.ts`), le MÊME module que la fiche de la console et
   * l'agent : nettoyage, pose, déclaration dans le référentiel de l'espace. Appelée SANS publier (voir l'en-tête).
   */
  etiquettes: Pick<PoseEtiquette, 'poser'>;
  /**
   * La main du fil (`control_conversation`) : les deux boutons du fil de la console, le MÊME contrôle
   * (`src/inbox/fil.ts`). L'outil y ajoute la garde d'espace, des refus lisibles là où la console rend un 409, et la garde
   * du consentement à la remise : il rend la main par `rendreLaMainSousConsentement`, jamais par le geste sans garde.
   */
  fil: Pick<ControleDuFil, 'reprendreLaMain' | 'rendreLaMainSousConsentement'>;
  /** Membres de l'espace, pour qu'un agent puisse confier une conversation à quelqu'un de nommé. */
  listerMembres(tenantId: string): Promise<Array<{
    id: string; name: string | null; email: string; role: string; disabled: boolean; pending: boolean; last_login_at: string | null;
  }>>;
  /**
   * Les widgets WhatsApp : la gestion et la mise en vue de l'écran de la console, le MÊME objet (`src/index.ts`).
   * Les outils n'y ajoutent aucun contrôle : un refus de la gestion devient un `RefusOutil`, avec sa phrase.
   */
  widgets: DepsWidgets;
  /** Les scénarios de l'espace (`PgWorkflowStore.listResume`), pour qu'un assistant sache lequel un widget peut démarrer. */
  scenarios: { listResume(tenantId: string, rayon: Rayon): Promise<Array<Pick<WorkflowResumeRow, 'id' | 'name' | 'nodeCount'>>> };
  /**
   * L'agent IA, sa connaissance, son bac à sable et le crédit (lot 8a) : les MÊMES objets que les routes de la
   * console (`src/index.ts`). Les outils n'y ajoutent aucun contrôle.
   */
  agentIa: DepsAgentMcp;
  /** La connexion du numéro depuis Claude Code (lot 3c) : le lien signé et l'état, la MÊME lecture que la page. */
  numero: DepsNumeroMcp;
  /**
   * La progression « Bien démarrer » (B10, livraison 7g-1), que `get_setup_state` rend : le MÊME dépôt que la checklist
   * de la console (`PgDemarrageStore`, passé entier : sa méthode lit `this.pool`).
   */
  demarrage: DepsMiseEnService['demarrage'];
  /** Les webhooks sortants (lot 12) : la MÊME gestion que la route de la console (`src/index.ts`), et son audit. */
  evenements: DepsEvenementsMcp;
  /** Le savoir-faire du CSM pour toute IA (`get_playbook`, `./guide.ts`) : son interrupteur, espace par espace. */
  guide: DepsGuideMcp;
  /** Les webhooks entrants (B10, livraison 7a) : le MÊME dépôt, la MÊME base des adresses et le MÊME journal que l'écran Webhooks. */
  webhooksEntrants: DepsWebhooksEntrantsMcp;
  /** L'e-mail (B10, livraison 7b) : les MÊMES dépôts, le MÊME résolveur et le MÊME journal que les écrans E-mail SMTP et Modèles. */
  email: DepsEmailMcp;
  /** Les formulaires WhatsApp (B10, livraison 7c) : le câblage de l'écran Formulaires. */
  formulaires: DepsFormulairesMcp;
  /** Les automations (B10, livraison 7d) : le câblage de l'écran Automation. */
  automations: AutomationRouteDeps;
  /** L'éditeur de scénario (B10, livraison 7e-1) : le câblage de ses routes. */
  editeurScenarios: WorkflowRouteDeps;
  /** La médiathèque (B10, livraison 7e-2) : le câblage de l'écran Médias et le téléchargement gardé. */
  medias: DepsMediasMcp;
  /** Les chiffres de l'espace (2026-10-13) : les MÊMES fonctions que la route des statistiques de la console. */
  chiffres: DepsChiffresMcp;
  /**
   * L'offre de l'espace (lot 6) : la MÊME vue que la console (`GET /tenants/:tenantId/offre`), pour `get_plan`, et le MÊME
   * paiement du Pro que `POST /offre/paiement`, pour `subscribe_pro` (spec offres v2).
   */
  /** `gestion` : les factures et le tarif réel (B10, livraison 6a), les MÊMES lectures que l'onglet Facturation. */
  offre: { vue(tenantId: string): Promise<VueOffre>; pro: DepsOffreMcp; option: DepsOptionMcp; gestion: DepsGestionOffreMcp };
  /** Le budget mensuel des messages WhatsApp (lot 4 du budget) : la MÊME fonction que `/v1/message-budget`. */
  budgetMessages: DepsBudgetMessagesMcp;
  /** Le compte (B10, livraison 6b) : clés d'API, applications autorisées, préférences d'e-mails, nom de l'espace. */
  compte: DepsCompteMcp;
  /** La création d'une clé d'API (spec offres v2) : la MÊME fonction que la route de la console, pour `create_api_key`. */
  cles: DepsCreationCle;
  /** Un message par son identifiant public (lot 13) : la MÊME lecture que `GET /v1/messages/{id}`, pour `get_message_status`. */
  messagesApi: Pick<DepotConversationsV1, 'message'>;
  /** L'envoi au format de Meta (lot 13, domaine 2) : le MÊME que `POST /v1/messages`, pour `send_message`. */
  envoyerMessage(tenantId: string, phoneNumberId: string, to: string, corps: Record<string, unknown>): Promise<string>;
  /** Les modèles (lot 13, domaine 3) : la MÊME création et le MÊME suivi que `POST /v1/templates`, et la liste du catalogue. */
  modeles: DepsModelesMcp;
  /** Le connecteur Shopify : la MÊME gestion que la carte de la console. */
  shopify: DepsGestionShopify;
  /**
   * L'agent de Meta (lot 7 du CSM, livraison 7.1) : le câblage de son écran, le MÊME objet que ses routes (`src/index.ts`),
   * passé entier. Ses outils (`src/mcp/outils-agent-meta.ts`) appellent les gestes que `src/http/mba.ts` exporte.
   */
  agentMeta: MbaRouteDeps;
  /**
   * L'onglet Outils de l'agent de Meta (lot 7 du CSM, livraison 7.4) : le MÊME objet que ses routes (`depsMbaOutils`,
   * `src/index.ts`). Ses outils appellent les gestes que `src/http/mba-outils.ts` exporte.
   */
  mbaOutils: MbaOutilsDeps;
  /** Le mode de passage à l'équipe de l'agent de Meta : la MÊME fonction que la route de l'onglet Activation (7.4). */
  reglerMbaHandoff(tenantId: string, mode: MbaHandoffMode): Promise<{ appliqueChezMeta: boolean }>;
  /**
   * La publication de l'agent de Meta (lot 7 du CSM, livraison 7.5) : la MÊME façade que la route de l'onglet Outils
   * (`publicationMba`), pour l'aperçu. La publication elle-même passe par le oui (`misesEnLigne`).
   */
  mbaPublication: PublicationMba;
  /** L'intégration Klaviyo (lot B2) : le MÊME câblage que la carte de la console (`cablerSynchroKlaviyo`). */
  klaviyo: DepsSynchroKlaviyo;
  /**
   * Le RCS (lot 7 du CSM, livraison 7.6) : le canal de l'Accueil et la bibliothèque de la page Messages RCS, les MÊMES
   * objets que leurs routes (`depsCanalRcs`, `PgRcsMessageStore`, passés entiers).
   */
  rcs: DepsRcsMcp;
  /**
   * HubSpot (lot 7 du CSM, livraison 7.8) : le choix des fonctions, l'Inbox, le lien d'installation et les gestes du compte,
   * les MÊMES objets que leurs routes (`depsHubspotConnecteur`, `depsHubspotInstall`, `depsAccount`).
   */
  hubspot: DepsHubspotMcp;
  /** La chaîne WhatsApp (lot 7 du CSM, livraison 7.11) : le MÊME objet que le menu Chaîne (`depsChannelsMe`). */
  chaine: DepsChaineMcp;
  /** Les publicités Click-to-WhatsApp (lot 7 du CSM, livraison 7.14) : le MÊME objet que le menu Publicités (`depsPubs`). */
  publicites: DepsPublicitesMcp;
  /** L'intégration WooCommerce (lot 2, temps 2b) : la MÊME gestion que la carte et l'écran Automation de la console. */
  woocommerce: DepsWooMcp;
  /** L'intégration Calendly (tâche 9 du plan Calendly) : la MÊME lecture que la carte de la console. */
  calendly: DepsEtatCalendly;
  /** L'intégration Google Sheets (tâche 8 du plan Google Sheets) : la MÊME lecture que la carte de la console. */
  googleSheets: DepsEtatGoogleSheets;
  /** Les achats Shopify d'une fiche (B10, livraison 7f-2) : la MÊME lecture que l'onglet Shopify de la fiche de la console. */
  achatsShopify(tenantId: string, contactId: string): Promise<AchatsShopifyVue | null>;
  /**
   * Les campagnes depuis l'assistant (2026-10-20) : le câblage de la route des campagnes, la lecture des modèles de
   * `POST /v1/sends` et les codes de confirmation (`src/mcp/outils-campagnes.ts`).
   */
  campagnes: DepsCampagnesMcp['campagnes'];
  /**
   * La suppression de contacts en masse depuis l'assistant (2026-10-26) : la sélection du magasin des contacts,
   * l'effacement de la purge de la console (`effacerContacts`, les MÊMES objets), son audit, et le secret des codes
   * (`src/mcp/outils-suppression.ts`).
   */
  suppression: DepsSuppressionMcp;
  /**
   * 🔴 Le plafond des opérations coûteuses de la console, la MÊME instance que celle des routes, comptée par espace
   * sous la même clé : sans lui, le serveur MCP serait la porte qui contourne les dix opérations lourdes par minute
   * (un import de site, un essai facturé, un paiement). Posé par `buildServer` au montage, jamais par le câblage
   * (`CablageMcp`), parce que c'est là qu'il est construit.
   */
  couteux: Pick<PlafondPartage, 'consommer'>;
}

/**
 * Ce que le câblage fournit : tout, sauf le plafond coûteux, que `buildServer` ajoute (voir `couteux`). Le quota d'envois
 * du jour de l'API n'y est plus : depuis B8 (lot 1 du CSM virtuel), un modèle part sur le clic d'un admin, un envoi de la
 * console.
 */
export type CablageMcp = Omit<DepsMcp, 'couteux'> & {
  /** Au nom de qui `/mcp` répond à cet espace. `null` : au nôtre. Requis : un oubli montrerait notre nom au client d'une agence. */
  paroleDe: (tenantId: string) => Promise<Parole | null>;
  /** Ce que la personne d'une agence fait de ses clients (`src/mcp/agence.ts`). */
  agence: DepsAgenceMcp;
};

/**
 * Une propriété d'un schéma d'entrée. 🔴 Toute borne que l'outil applique s'y annonce (longueur, motif, énumération,
 * intervalle) : un modèle ne respecte que ce qu'on lui a dit, et une borne tue ne se découvre qu'au refus.
 */
export interface ProprieteEntree {
  type: string | string[];
  description: string;
  /** Les valeurs permises ; `[true]` pour un drapeau qui ne se pose qu'à vrai (un bouton prêt des segments). */
  enum?: Array<string | boolean | null>;
  format?: string;
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  /** Le schéma d'un élément, pour une liste : sans lui, un `array` ne dit pas ce qu'il contient. */
  items?: Omit<ProprieteEntree, 'description'>;
  minItems?: number;
  maxItems?: number;
  /** Les champs d'un objet (un élément de liste qui en est un : une fiche, un message, une règle d'arrêt). */
  properties?: Record<string, ProprieteEntree>;
  /**
   * Les formes d'un élément, dont une seule vaut, chacune nommée par la valeur fixe de son `type` (un `enum` d'une valeur) :
   * les composants et les boutons du format de Meta d'un modèle (`create_template`, `update_template`, B10, livraison 9a).
   */
  oneOf?: Array<Omit<ProprieteEntree, 'description'>>;
  required?: string[];
  /** `false`, ou le schéma de chaque valeur d'un dictionnaire (des valeurs d'essai par nom de variable, B10, livraison 4b). */
  additionalProperties?: false | Omit<ProprieteEntree, 'description'>;
}

/** Un schéma JSON d'entrée, tel que MCP l'attend (sous-ensemble volontairement pauvre : objet et propriétés). */
export interface SchemaEntree {
  type: 'object';
  properties: Record<string, ProprieteEntree>;
  required?: string[];
  /**
   * Sans effet sur ce que reçoit un client : depuis le 2026-11-04, `tools/list` annonce `false` pour TOUT outil, et
   * `tools/call` refuse toute clé hors de `properties` (`refusDesClesInconnues`, `src/mcp/serveur.ts`). Ceux qui le
   * déclarent le gardent pour les tests qui lisent ce schéma ; `true` n'existe pas, aucun outil n'est permissif.
   */
  additionalProperties?: false;
}

/**
 * Les annotations MCP d'un outil (spécification 2025-06-18), rendues par `tools/list` : un client y lit s'il peut
 * appeler sans demander. `readOnlyHint` vaut « le scope est `mcp:read` » (tenu par `tests/mcp-serveur.test.ts`).
 * 🔴 Une ÉCRITURE déclare `destructiveHint: true`, et le type l'exige : c'est la règle du répertoire de Claude
 * (« destructiveHint: true for tools that modify or delete data », décision de Julien du 2026-10-14,
 * `tests/mcp-repertoire.test.ts`), et dans claude.ai chaque écriture demande donc une confirmation, poser un tag
 * compris. `idempotentHint` reste décidé outil par outil. `openWorldHint` : l'outil touche-t-il quelqu'un hors de
 * l'espace (un message part chez une personne) ? Une LECTURE ne déclare pas `destructiveHint` ici : `tools/list` lui
 * ajoute `destructiveHint: false` (`descriptionOutil`), l'annuaire de plugins d'OpenAI exigeant les trois indices.
 */
export type AnnotationsMcp = { title: string; openWorldHint: boolean } & (
  | { readOnlyHint: true }
  | { readOnlyHint: false; destructiveHint: true; idempotentHint: boolean }
);

/**
 * La personne qui a autorisé un jeton OAuth (migration 0204), et cette autorisation. Une clé d'API n'en a pas.
 * 🔴 `autorisationId` est REQUIS (lot D de l'audit, migration 0282) : la clé d'API et l'adresse de webhook qu'un outil
 * crée s'y rattachent, et meurent quand un admin la révoque dans la console. Facultatif, un câblage qui l'oublierait
 * créerait en silence une clé qui survit à la révocation. `null`, DIT et jamais omis : l'admin de la console derrière
 * son CSM (lot 4 du CSM virtuel), qui n'a pas d'autorisation OAuth ; ce qu'il crée vit comme ce que crée la console
 * (les magasins l'acceptent déjà), et les outils qui créent une clé ou une adresse lui sont de toute façon fermés
 * (`jamaisDansLaConsole`).
 */
export interface PersonneMcp {
  userId: string;
  autorisationId: string | null;
}

export interface OutilMcp {
  nom: string;
  /**
   * La fonction de l'offre que l'outil exige (lot 6, B2a, spec § 4) ; `null` = ouvert à toutes les offres. REQUISE : un
   * outil ajouté demain doit dire s'il est payant. Hors offre, il RESTE listé et refuse avec la phrase et le lien de
   * l'offre (`traiterMessage`) : à la différence d'un droit de clé, l'assistant peut l'expliquer.
   */
  fonction: Fonction | null;
  description: string;
  scope: ScopeMcp;
  annotations: AnnotationsMcp;
  entree: SchemaEntree;
  /**
   * Ce que l'instance change à la description et au schéma rendus par `tools/list` (les offres de `buy_credit` dont le
   * prix est configuré). Absent : l'outil est décrit tel qu'écrit, comme dans la documentation publique et le plugin.
   */
  selonInstance?(deps: DepsMcp): Pick<OutilMcp, 'description' | 'entree'>;
  /**
   * La phrase qui refuse des clés hors schéma à la place du refus générique (`refusDesClesInconnues`), quand l'outil sait
   * où se règle ce qu'un modèle lui demande (l'URL d'un webhook, le plafond d'un agent) ; `undefined` : le refus
   * générique. Les clés restent refusées, seule la phrase change.
   */
  phraseClesInconnues?(inconnues: readonly string[]): string | undefined;
  /**
   * Des paramètres retirés du schéma, encore envoyés par les IA qui gardent l'ancienne liste d'outils (ChatGPT, Muse) :
   * acceptés, jamais annoncés, et sans effet sur ce que l'outil touche. 🔴 Réservé à un paramètre dont l'oubli n'élargit rien :
   * un critère de cible ignoré élargirait l'écriture, et reste refusé (`refusDesClesInconnues`).
   */
  clesHeritees?: readonly string[];
  /**
   * 🔴 L'outil agit au nom d'une personne nommée : il n'est ni listé ni appelable avec une clé d'API (`outilsPour`),
   * seulement avec un jeton OAuth, dont la personne est un admin relu à chaque appel. Une clé `mcp:write` peut être
   * branchée comme connecteur d'un agent qui lit des messages de clients : une injection y pourrait sinon modifier un
   * agent ou ouvrir un paiement (spec du lot 8a, section 2).
   */
  exigePersonne?: true;
  /**
   * L'écran de la console où voir et retoucher ce que l'outil vient de faire (lot 1 du CSM virtuel, B0b) : un chemin
   * (`src/mcp/ecran.ts`), lu dans les arguments ou dans le résultat. 🔴 Tout outil d'écriture le déclare
   * (`tests/mcp-ecran.test.ts`) ; le serveur en fait une adresse et l'ajoute au résultat.
   */
  ecran?(args: Record<string, unknown>, resultat: unknown): string;
  /**
   * Ce que la trace `mcp.ecriture` garde des arguments, quand le parcours en a besoin pour se lire (le mode qu'une
   * IA restée sur l'ancienne liste envoie encore à `start_whatsapp_connection`). 🔴 Seulement des valeurs d'une liste fermée, jamais une donnée de contact :
   * le serveur ne garde par ailleurs aucun argument.
   */
  detailTrace?(args: Record<string, unknown>): Record<string, string>;
  /**
   * Rend l'objet à sérialiser pour l'agent, ou lève `RefusOutil` pour un refus explicable. `personne` : qui signe
   * une écriture faite avec un jeton OAuth, `null` avec une clé. Seuls les outils qui écrivent au nom de quelqu'un
   * la déclarent. `via` : par où l'appel arrive (le serveur le passe toujours) ; seuls les outils qui enregistrent une
   * attestation le lisent (`origineDuVia`). `appelant` : ce que l'accès dit de lui-même (le serveur le passe toujours).
   */
  executer(
    deps: DepsMcp, tenantId: string, args: Record<string, unknown>, personne: PersonneMcp | null, via?: ViaMcp, appelant?: AppelantMcp,
  ): Promise<unknown>;
}

/** Qui appelle, au-delà de la personne. Absent : une IA inconnue, à qui rien n'est retiré. */
export interface AppelantMcp {
  /** Le nom de l'IA (`ContexteMcp.ia`), `null` inconnu. */
  ia: string | null;
  /** Un client d'OpenAI, à qui rien ne se vend (`ContexteMcp.sansVente`). */
  sansVente: boolean;
  /** Cet outil est-il listé pour cet accès (`outilsPour`) ? */
  voit(nom: string): boolean;
  /** L'accès qui appelle (`ContexteMcp.acces`) : la clé d'API, l'autorisation OAuth ou la séance du CSM. */
  acces: string;
}

/**
 * Le curseur de `list_conversations` : celui de l'API (`encoderCurseur`, instant à la microseconde et identifiant),
 * précédé du rang d'urgence, que seul « À traiter » lit (`ListConversationsOptions.before`). Opaque pour l'assistant,
 * qui le renvoie tel quel ; forgé ou abîmé, il est refusé avant toute lecture.
 */
function curseurDeListe(at: string, id: string, urgente: boolean): string {
  return `${urgente ? 'u' : 'n'}.${encoderCurseur({ at, id })}`;
}
function lireCurseurDeListe(brut: unknown): { at: string; id: string; urgente: boolean } {
  const m = typeof brut === 'string' ? /^([un])\.(.+)$/.exec(brut) : null;
  const reprise = m ? decoderCurseur(m[2]!) : null;
  if (!m || !reprise) throw new RefusOutil('paramètre « cursor » illisible : renvoyez le next_cursor de la page précédente tel quel', 'invalid_args');
  return { ...reprise, urgente: m[1] === 'u' };
}

/** Un membre de l'Inbox, tel que `list_conversations` l'annonce : l'identifiant d'un membre, ou « aucune ». */
/**
 * L'identifiant d'un groupe (lot 3 des groupes), tel que la route d'affectation le valide (`corpsAffectation`,
 * `z.string().uuid()`) : son motif est DÉRIVÉ de Zod, jamais recopié, pour que l'outil annonce exactement ce que la route
 * applique (`tests/parite-champs.test.ts`).
 */
const MOTIF_UUID = (z.toJSONSchema(z.string().uuid()) as { pattern?: string }).pattern;
const GROUPE_ID = (description: string) => ({ type: 'string' as const, format: 'uuid', ...(MOTIF_UUID ? { pattern: MOTIF_UUID } : {}), description });

const MOTIF_AFFECTEE = '^(aucune|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$';

/**
 * Les dossiers, le membre et la loupe de l'Inbox (B10, livraison 8b), sous les options mêmes que lit la route
 * (`GET /conversations`) et que le magasin applique (`listConversations`) : un dossier absent ou faux ne filtre pas, comme
 * sur l'écran ; un membre est son identifiant ou « aucune » (le magasin compare un identifiant, un autre texte y lèverait) ;
 * la loupe est refusée au-delà de la borne que le magasin couperait, jamais coupée en silence. Un dossier à `null` est
 * absent, comme les autres arguments de la liste (`booleen` le refuserait, relecture de la 8b).
 */
function dossiersDeLaListe(args: Record<string, unknown>): Pick<ListConversationsOptions, 'urgentes' | 'repondues' | 'signalees' | 'archivees' | 'traitees' | 'enAttente' | 'affectee' | 'groupe' | 'recherche'> {
  const oui = (cle: string): boolean => args[cle] !== null && booleen(args, cle) === true;
  const affectee = args.assigned_to;
  if (affectee !== undefined && affectee !== null && affectee !== 'aucune' && !estUuid(affectee)) {
    throw new RefusOutil('assigned_to : l’identifiant d’un membre (list_members), ou « aucune »', 'invalid_args');
  }
  // Le dossier d'un groupe (lot 3 des groupes) : son identifiant (list_groups), comme le filtre `?groupe=` de la route.
  const groupe = args.group_id;
  if (groupe !== undefined && groupe !== null && !estUuid(groupe)) {
    throw new RefusOutil('group_id : l’identifiant d’un groupe (list_groups)', 'invalid_args');
  }
  const q = args.q;
  if (q !== undefined && q !== null && (typeof q !== 'string' || q.trim().length > RECHERCHE_CONVERSATIONS_MAX)) {
    throw new RefusOutil(`q : un texte de ${RECHERCHE_CONVERSATIONS_MAX} caractères au plus`, 'invalid_args');
  }
  return {
    ...(typeof groupe === 'string' ? { groupe } : {}),
    ...(oui('urgent') ? { urgentes: true } : {}),
    ...(oui('customer_replied') ? { repondues: true } : {}),
    ...(oui('flagged') ? { signalees: true } : {}),
    ...(oui('archived') ? { archivees: true } : {}),
    ...(oui('done') ? { traitees: true } : {}),
    ...(oui('pending') ? { enAttente: true } : {}),
    ...(typeof affectee === 'string' ? { affectee } : {}),
    ...(typeof q === 'string' && q.trim() !== '' ? { recherche: q } : {}),
  };
}

/** 🔴 La conversation, ou un refus : garde d'espace partagée. `getConversationContext` rend `null` pour une
 *  conversation d'un autre espace, donc un identifiant deviné ne dit rien de plus qu'un inexistant. */
async function contexteOuRefus(deps: DepsMcp, tenantId: string, conversationId: string) {
  const ctx = await deps.inbox.getConversationContext(conversationId, tenantId);
  if (ctx === null) throw new RefusOutil('conversation inconnue dans cet espace', 'not_found');
  return ctx;
}

/**
 * Un contact rendu à l'agent : on choisit les champs, jamais tout `ContactRow`. `last_analysis` : la dernière
 * analyse recopiée sur la fiche, `null` si le contact n'a jamais été analysé. Le résumé de la même analyse
 * (décision 15 : il sort par le MCP, pas par l'API publique) ne part qu'avec `get_contact` : vingt résumés de
 * 800 caractères dépasseraient les 16 Ko qu'un outil d'agent rend, et la recherche arriverait tronquée.
 * `analyses` à `null` (lecture ratée) : la clé manque, plutôt qu'un `null` qui dirait « jamais analysé ».
 * `conversation_url` : l'adresse qui ouvre l'Inbox sur le fil du contact, dans CET espace (le CSM y renvoie le client),
 * `null` sans fil ; clé absente si la lecture a raté, même règle.
 */
function contactPublic(
  c: ContactRow, tenantId: string, lus: { analyses: Map<string, AnalyseEtResume> | null; fils: Map<string, string> | null }, avecResume: boolean,
): Record<string, unknown> {
  const { analyses, fils } = lus;
  const fil = fils?.get(c.id);
  return {
    id: c.id,
    phone: c.phoneE164,
    name: c.profileName,
    opt_in: c.optInStatus,
    // Un contact bloqué n'apparaît plus dans la console hors de son écran : c'est ici que Claude le retrouve.
    blocked: Boolean(c.blockedAt),
    tags: c.tags,
    fields: c.fields,
    ...(analyses === null ? {} : { last_analysis: analysePublique(analyses.get(c.id), avecResume) }),
    ...(fils === null ? {} : { conversation_url: fil === undefined ? null : lienConversationConsole(tenantId, fil) }),
    created_at: c.createdAt,
  };
}

function analysePublique(ar: AnalyseEtResume | undefined, avecResume: boolean): Record<string, unknown> | null {
  const a = ar?.analyse ?? null;
  if (a === null) return null;
  return {
    intent: a.intention, sentiment: a.sentiment, satisfaction: a.satisfaction, urgency: a.urgence, resolved: a.resolue,
    topic: a.sujet, handled_by: a.traiteePar, action_suggestion: a.action, analyzed_at: a.analyseLe.toISOString(),
    ...(avecResume ? { summary: ar?.resume ?? null } : {}),
  };
}

/** Le fil de chaque fiche d'une page, en une lecture ; `null` si elle échoue : les fiches partent quand même. */
async function filsOuRien(deps: DepsMcp, tenantId: string, ids: string[]): Promise<Map<string, string> | null> {
  try {
    return await deps.contacts.filsDesContacts(tenantId, ids);
  } catch (e) {
    console.warn('mcp: fil des fiches illisible, fiches rendues sans lui:', e instanceof Error ? e.message : e);
    return null;
  }
}

/** Les deux lectures d'une page de fiches, en parallèle. */
async function lecturesDesFiches(deps: DepsMcp, tenantId: string, ids: string[]) {
  const [analyses, fils] = await Promise.all([analysesOuRien(deps, tenantId, ids), filsOuRien(deps, tenantId, ids)]);
  return { analyses, fils };
}

/** La dernière analyse d'une page de fiches, en une lecture ; `null` si elle échoue : les fiches partent quand même. */
async function analysesOuRien(deps: DepsMcp, tenantId: string, ids: string[]): Promise<Map<string, AnalyseEtResume> | null> {
  try {
    return await deps.contacts.analysesEtResumes(tenantId, ids);
  } catch (e) {
    console.warn('mcp: dernière analyse illisible, fiches rendues sans elle:', e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Le résumé de la fiche, par la lecture de sa route (`GET .../contacts/:contactId/resume`, `resumeContact`), appelée sur
 * son dépôt. `null` si elle échoue : la fiche part sans sa péremption, comme la console l'ouvre sans son bloc de résumé.
 */
async function resumeOuRien(deps: DepsMcp, tenantId: string, contactId: string): Promise<ResumeContact | null> {
  try {
    return await deps.historiqueContacts.resumeContact(tenantId, contactId);
  } catch (e) {
    console.warn('mcp: résumé de la fiche illisible, fiche rendue sans lui:', e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * La fiche entière, telle que `get_contact` la rend (B10, livraison 7g-1) : la vue de la recherche (`contactPublic`, avec le
 * résumé), plus ce que montre la fiche de la console, sous des clés anglaises comme le reste de la fiche et comme la cible
 * (`risk` dans `find_contacts`) : des contrats dès le déploiement. Le risque tel que le balayage de nuit l'a écrit ; 🔴 la
 * joignabilité par le verdict du module partagé (`verdictWhatsApp`), JAMAIS recalculée ici, sinon la fiche, le filtre
 * d'audience et Claude diraient trois choses (une mesure de plus de 90 jours se lit « inconnu ») ; le BSUID.
 * 🔴 La péremption se range DANS `last_analysis`, et seulement quand elle existe (relecture) : `stale`, la
 * `derniereAnalyse.perimee` de la route du résumé (« Nouveaux messages depuis l'analyse » de la console), et
 * `summary_stale`, son `perime` (le fil d'où vient le résumé a reçu un message depuis). Une fiche analysée sans copie de
 * l'analyse (`last_analysis` à `null`) n'en porte donc aucune, et une route illisible n'en écrit aucune.
 * La recherche n'en porte rien : elle renvoie vers cette lecture-ci, par l'identifiant qu'elle rend.
 */
function fichePublique(
  c: ContactRow, tenantId: string, lus: Parameters<typeof contactPublic>[2], resume: ResumeContact | null, maintenant: Date,
): Record<string, unknown> {
  const vue = contactPublic(c, tenantId, lus, true);
  const analyse = vue.last_analysis;
  const analyseDatee = resume !== null && typeof analyse === 'object' && analyse !== null ? {
    ...analyse,
    ...(resume.derniereAnalyse === null ? {} : { stale: resume.derniereAnalyse.perimee }),
    summary_stale: resume.perime,
  } : null;
  // Les `??` et la date lue comme la fiche la lit (`ContactDetail`) : une fiche sans ces clés dit « jamais mesuré », jamais
  // une date invalide qu'aucune péremption n'atteindrait.
  return {
    ...vue,
    ...(analyseDatee === null ? {} : { last_analysis: analyseDatee }),
    bsuid: c.bsuid ?? null,
    risk: c.risque ? { level: c.risque.niveau, score: c.risque.score, reasons: c.risque.raisons, since: c.risque.calculeLe } : null,
    whatsapp_reachable: verdictWhatsApp(c.whatsappJoignable ?? null, c.whatsappJoignableLe ? new Date(c.whatsappJoignableLe) : null, maintenant),
  };
}

/**
 * L'apparence d'une bulle suit l'offre (spec Business, `widget_personnalise`) : dite au modèle sur chacun des quatre champs,
 * pour qu'il ne propose pas une couleur que le serveur refuserait en Free ou en Pro.
 */
const APPARENCE_BUSINESS = 'Customisable on the Business and Enterprise plans; on Free and Pro, only the default is '
  + 'accepted and the bubble keeps the standard look.';

/**
 * Les champs d'un widget, tels que `create_widget` et `update_widget` les annoncent. Les mêmes NOMS que la route de
 * la console, parce que la saisie passe telle quelle à la gestion, qui refuse une clé qu'elle ne connaît pas ; et les
 * mêmes BORNES, lues dans `src/widgets/gestion.ts`, jamais recopiées. `satisfies` sur `ChampWidget` : un champ ajouté
 * à la saisie sans être annoncé ici ne compile pas, et `tests/mcp-widgets.test.ts` vérifie que chaque borne de Zod y
 * figure avec la même valeur.
 */
const CHAMPS_WIDGET = {
  nom: {
    type: 'string', minLength: 1, maxLength: MAX_NOM_WIDGET,
    description: 'The widget name, to find it in the console. Visitors never see it.',
  },
  phrase: {
    type: 'string', minLength: 1, maxLength: MAX_PHRASE_WIDGET,
    description: 'The prefilled message the VISITOR sends themselves by clicking the bubble (example: "Hello, I come '
      + 'from the pricing page"). It is what identifies the widget\'s conversations, so it is unique to it: refused if '
      + 'it contains, or is contained in, the phrase of another widget or of a WhatsApp Channel link, or if it already '
      + 'appears in ordinary conversations. Case, accents and final punctuation do not distinguish two phrases.',
  },
  devenir: {
    type: ['string', 'null'], enum: ['mba', 'scenario', null],
    description: 'Who answers the widget\'s conversations. null (default): as for other conversations, the workspace '
      + 'setting decides. "mba": the workspace\'s automatic responder, the one set_default_responder chose (Meta '
      + 'Business Agent, AI agent, scenario or team). "scenario": a scenario starts when the message arrives; it '
      + 'requires workflowId. An AI agent answers a widget\'s conversations by being the workspace\'s responder, not '
      + 'through this field.',
  },
  workflowId: {
    type: ['string', 'null'], format: 'uuid',
    description: 'With devenir "scenario" only: the id of a workspace scenario that has a PUBLISHED version '
      + '(list_scenarios, publie = true).',
  },
  couleur: {
    type: 'string', pattern: MOTIF_COULEUR,
    description: `The bubble color, six hexadecimal digits (default #25d366, the WhatsApp green). ${APPARENCE_BUSINESS}`,
  },
  position: {
    type: 'string', enum: [...POSITIONS_WIDGET],
    description: `The screen corner where the bubble sits (default bas_droite). ${APPARENCE_BUSINESS}`,
  },
  libelle: {
    type: ['string', 'null'], maxLength: MAX_LIBELLE_WIDGET,
    description: `A short text shown next to the bubble, or null for none. ${APPARENCE_BUSINESS}`,
  },
  avatarUrl: {
    type: ['string', 'null'], maxLength: MAX_AVATAR_URL, pattern: `^${DEBUT_AVATAR}`,
    description: `The https:// address of an image shown in the bubble, or null for none. ${APPARENCE_BUSINESS}`,
  },
  actif: {
    type: 'boolean',
    description: 'false turns the bubble off without removing the tag from the site; true turns it back on (default true).',
  },
  maxParHeure: {
    type: ['integer', 'null'], minimum: 1, maximum: MAX_PAR_HEURE_WIDGET,
    description: 'How many scenarios this widget can start per hour (the phrase is public, anyone can send it in '
      + 'bursts), or null for the instance cap.',
  },
} satisfies Record<ChampWidget, ProprieteEntree>;

/** L'identifiant de conversation, tel que les outils de conversation le lisent (`texteObligatoire(args, 'conversation_id', 100)`). */
const CONVERSATION_ID: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: 100, description: 'The id returned by list_conversations.',
};

/**
 * Le nombre de messages que `get_messages` rend, au plus et par défaut : les plus RÉCENTS. Décision de Julien du
 * 2026-10-03, « c'est déjà bien assez ». La borne vient du catalogue partagé.
 */
export const MAX_MESSAGES_MCP = LIMITE_MESSAGES_MCP;

/**
 * Les réponses différées d'un mois sur un numéro relié par QR code, comptées comme les messages écrits en premier de la
 * Free, la seule offre de la filière application : lues dans la grille.
 */
const MESSAGES_DU_MOIS = (DROITS.base.limites.envoisModelesMois ?? 0).toLocaleString('en-US');
/** La limite de widgets de chaque offre, dite aux modèles telle que la grille la pose (null = sans limite). */
const LIMITE_WIDGETS = (['base', 'pro', 'business', 'entreprise'] as const)
  .map((o) => `${({ base: 'Free', pro: 'Pro', business: 'Business', entreprise: 'Enterprise' })[o]} ${DROITS[o].limites.widgets ?? 'unlimited'}`)
  .join(', ');

/** Les annotations d'une lecture : rien n'est touché, ni dans l'espace ni au-dehors. */
const lecture = (title: string): AnnotationsMcp => ({ title, readOnlyHint: true, openWorldHint: false });

/** Ce que `list_conversations` dit à qui guette avec `since` : une IA déjà branchée ne relit pas la liste des outils. */
const CONSEIL_ATTENTE = 'To be told of the next incoming message, do not call this list in a loop: wait_for_messages waits '
  + 'for it. If your tool list does not have it, reconnect to this server to refresh the list.';

export const OUTILS: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_conversations'),
    // Lire les fils est ouvert dans toutes les offres (décision de Julien du 2026-10-08, lot 13) : seul l'écran Inbox,
    // et les outils qui ÉCRIVENT dans un fil, restent dans l'offre de l'Inbox.
    fonction: null,
    /**
     * Les conversations archivées sont exclues, comme dans l'Inbox, hors du dossier archivé, et la description le dit :
     * sinon un agent conclurait qu'une conversation rangée n'existe pas.
     */
    description:
      'Lists the workspace\'s WhatsApp conversations, most recently active first. `a_traiter` keeps only those the '
      + 'scenario no longer handles and that await a human reply (a conversation an operator marked "Done" or "Pending" leaves '
      + 'this list until the contact\'s next message; those the team marked urgent come first). '
      + 'The folders of the Inbox narrow the list as its tabs do: `urgent`, `flagged` (by hand, or found abusive by the '
      + 'analysis), `done`, `pending` (the team waits for the contact), and `archived`: without it, conversations ARCHIVED from the Inbox are left out (they still '
      + 'exist, only filed away, and a message from the contact brings them back). `assigned_to` keeps those of one '
      + 'member (an id from list_members), or with aucune those assigned to nobody; `group_id` keeps those a group keeps '
      + '(an id from list_groups: no one in it took them yet); `q` searches the contact\'s name, the '
      + 'number and the last message. All of them combine. `since` and `until` keep the conversations whose LAST message '
      + 'falls in that period; to go through a whole period, pass `next_cursor` back as `cursor` until it is absent. '
      + 'Each conversation gives its `contact_id`, which `tag_contacts` accepts, and the member it is assigned to: '
      + '`assigned_to` (their name) and `assigned_to_id` (their id, the one the `assigned_to` filter takes); or the group '
      + 'that keeps it: `assigned_group` (its name) and `assigned_group_id`; and `pending`, true when the team waits for '
      + 'the contact.',
    annotations: lecture('List conversations'),
    entree: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Number of conversations (1 to 200, default 50).' },
        a_traiter: { type: 'boolean', description: 'true keeps only the conversations to handle.' },
        urgent: { type: 'boolean', description: 'true keeps only the conversations marked urgent (the Urgent folder).' },
        customer_replied: { type: 'boolean', description: 'true keeps only the conversations where the customer has written at least once, whoever wrote last (the Customer replied folder).' },
        flagged: { type: 'boolean', description: 'true keeps only the flagged conversations (the Flagged folder): flagged by hand, or found abusive by the analysis.' },
        done: { type: 'boolean', description: 'true keeps only the conversations marked done (the Done folder).' },
        pending: { type: 'boolean', description: 'true keeps only the conversations where the team waits for the contact (the Pending folder).' },
        archived: { type: 'boolean', description: 'true lists the ARCHIVED conversations instead of the others (the Archived folder).' },
        assigned_to: {
          type: 'string', pattern: MOTIF_AFFECTEE,
          description: 'A member id (list_members): only the conversations assigned to them; aucune: those assigned to nobody.',
        },
        group_id: GROUPE_ID('A group id (list_groups): only the conversations that group keeps (Business and Enterprise).'),
        q: {
          type: 'string', maxLength: RECHERCHE_CONVERSATIONS_MAX,
          description: `Text searched in the contact's name, the number (its digits) and the preview of the last message, ${RECHERCHE_CONVERSATIONS_MAX} characters at most.`,
        },
        since: { type: 'string', description: 'ISO 8601 date WITH its time zone (e.g. 2026-10-13T00:00:00+02:00): last message at or after it.' },
        until: { type: 'string', description: 'ISO 8601 date WITH its time zone: last message strictly before it.' },
        cursor: { type: 'string', description: 'The `next_cursor` of the previous page, unchanged.' },
      },
    },
    async executer(deps, tenantId, args, _personne, via) {
      const limit = entierBorne(args, 'limit', 50, 1, 200);
      const depuis = dateAvecFuseau(args, 'since');
      const jusqua = dateAvecFuseau(args, 'until');
      const before = args.cursor === undefined || args.cursor === null ? undefined : lireCurseurDeListe(args.cursor);
      const dossiers = dossiersDeLaListe(args);
      const conversations = await deps.inbox.listConversations(tenantId, {
        limit,
        ...(args.a_traiter === true ? { aTraiter: true } : {}),
        ...dossiers,
        ...(depuis ? { depuis: depuis.toISOString() } : {}),
        ...(jusqua ? { jusqua: jusqua.toISOString() } : {}),
        ...(before ? { before } : {}),
      });
      // Une page pleine peut avoir une suite ; une page incomplète est la dernière, et l'absence de curseur le dit.
      const dernier = conversations.length === limit ? conversations[conversations.length - 1] : undefined;
      return {
        conversations: conversations.map((c) => ({
          conversation_id: c.id,
          contact_id: c.contactId ?? null,
          contact: c.profileName ?? c.waId,
          phone: c.waId,
          last_message_at: c.lastMessageAt,
          last_preview: c.lastPreview,
          unread: c.unread,
          handled_by: c.controlOwner,
          // « En attente » (0398) : l'équipe attend le contact, il n'y a rien à lui répondre.
          pending: c.enAttente,
          assigned_to: c.assignedToName ?? c.assignedTo,
          // L'identifiant du membre, celui que le filtre `assigned_to` prend (relecture de la 8b) : le nom ne s'y repasse pas.
          assigned_to_id: c.assignedTo,
          // Le groupe qui la garde, exclusif avec le membre (0334) : son nom, et l'identifiant que le filtre `group_id` prend.
          assigned_group: c.assignedGroupName ?? c.assignedGroup ?? null,
          assigned_group_id: c.assignedGroup ?? null,
        })),
        ...(dernier?.curseur ? { next_cursor: curseurDeListe(dernier.curseur, dernier.id, dernier.urgente === true) } : {}),
        // Dit dans le RÉSULTAT : une IA déjà branchée garde son ancienne liste d'outils, et c'est avec `since` qu'elle guette.
        // Pas au CSM de la console, qui n'aura jamais l'outil (`NOMS_JAMAIS`).
        ...(depuis && via !== 'csm' ? { tip: CONSEIL_ATTENTE } : {}),
      };
    },
  },
  {
    ...ficheOutilMcp('get_conversation'),
    fonction: null,
    description:
      'Details of a conversation: the contact, who handles it, who it is assigned to (a member, or the group that keeps '
      + 'it: assigned_group), and above all whether the '
      + '24-hour customer service window is OPEN. Outside this window, WhatsApp forbids any free-form message: this '
      + 'tool tells whether a reply can go out, before one is attempted. agent_actions: the latest actions an AI agent '
      + `triggered in it (${ACTIONS_DE_LA_CONVERSATION} at most, most recent first), with the collected fields.`,
    annotations: lecture('Read a conversation'),
    entree: {
      type: 'object',
      properties: { conversation_id: CONVERSATION_ID },
      required: ['conversation_id'],
    },
    async executer(deps, tenantId, args) {
      const id = texteObligatoire(args, 'conversation_id', 100);
      const ctx = await contexteOuRefus(deps, tenantId, id);
      const [owner, assignee, actions, filiere, cible] = await Promise.all([
        deps.inbox.getControlOwner(tenantId, ctx.waId),
        deps.inbox.getAssignee(tenantId, id),
        deps.agentIa.actions.listerDeLaConversation(tenantId, id, ACTIONS_DE_LA_CONVERSATION),
        deps.application.filiere(tenantId),
        deps.inbox.cibleDe(tenantId, id),
      ]);
      // Le groupe qui garde la conversation (lot 3 des groupes), nommé : une lecture de plus, seulement s'il y en a un.
      const idGroupe = cible?.assignedGroup ?? null;
      const groupe = idGroupe === null ? null
        : { id: idGroupe, name: (await deps.inbox.groupesPourAffectation(tenantId)).find((g) => g.id === idGroupe)?.nom ?? null };
      return {
        conversation_id: id,
        phone: ctx.waId,
        // Sur l'application WhatsApp Business, une réponse part toujours, mais la fenêtre de 24 h y décide de COMMENT
        // (plan 2026-10-23, tâche 3) : dans la fenêtre, tout de suite ; hors d'elle, par la porte, et seulement à qui a écrit.
        window_open: ctx.windowOpen,
        ...(filiere === 'application'
          ? {
            note: 'WhatsApp Business app number: a reply to a contact who wrote always goes out. Within the 24-hour window '
              + `it leaves right away; outside it, it is queued, spaced out, counted in the ${MESSAGES_DU_MOIS} messages of `
              + 'the month. This number never writes first to someone who did not write to it.',
          }
          : {}),
        last_inbound_at: ctx.lastInboundAt,
        handled_by: owner ?? null,
        assigned_to: assignee ?? null,
        assigned_group: groupe,
        agent_actions: actions.map((a) => ({ action_id: a.actionId, name: a.nom, at: a.at, fields: a.champs })),
      };
    },
  },
  {
    ...ficheOutilMcp('get_messages'),
    fonction: null,
    description:
      `The MOST RECENT messages of a conversation, ${MAX_MESSAGES_MCP} at most, returned from oldest to newest, each with `
      + 'its message_id (the one get_message_status reads). A template we sent also gives template: its name, and what the '
      + 'contact read (texte with its values, titre the text header, fichier the kind and name of the header file, pied the footer, '
      + 'boutons, cartes); absent when that text was not kept (an older template, or unreadable when it was sent): body then only gives the name. '
      + 'imported = true: a message from before the number was connected, brought over from the WhatsApp Business app: read here '
      + 'only, never translated. type "email": an email of the conversation (the contact\'s answer to an email a scenario sent, or the '
      + 'team\'s reply by email from the Inbox), with email: its subject, who wrote it (from, null for ours) and the names of its '
      + 'attachments; never translated, and get_message_status does not know it. tronque = true: the thread has messages older than those '
      + 'returned, and before reads them (the returned before value, passed back, goes up one page). translate_to also '
      + 'gives the received messages of the page in one of the console languages, as the conversation screen does: it SPENDS the '
      + 'workspace AI credit like in the console, so it needs a signed-in person (OAuth, never an API key) and the '
      + 'plan\'s Inbox, and is refused otherwise (with the plan link), whereas reading the messages needs neither. When it '
      + 'cannot be done, the messages come back as they are and '
      + 'translation_unavailable says why: instance (translation is off on this platform), credit (the AI credit is '
      + 'used up: recharge it, buy_credit), plafond (the monthly safety ceiling of the AI credit is reached), '
      + 'credit_insuffisant (the credit is positive but below what opens the workspace key: recharging solves it), '
      + 'cle_en_preparation (the key is opening: call again in a few seconds), cle (the key could not open: nothing to '
      + 'do on the workspace side).',
    annotations: lecture('Read the latest messages'),
    entree: {
      type: 'object',
      properties: {
        conversation_id: CONVERSATION_ID,
        limit: {
          type: 'integer', minimum: 1, maximum: MAX_MESSAGES_MCP,
          description: `Number of most recent messages to return (1 to ${MAX_MESSAGES_MCP}, default ${MAX_MESSAGES_MCP}).`,
        },
        before: {
          type: 'string', minLength: 1, maxLength: 200,
          description: 'The before returned by the previous call, unchanged: the messages EARLIER than that page.',
        },
        translate_to: {
          type: 'string', enum: [...LANGUES],
          description: 'Translate the received messages of the page into this language: each translated one gets its '
            + 'translation. Spends the workspace AI credit: needs a signed-in person (not an API key) and the plan\'s Inbox. '
            + 'A message is paid once per language, then read again in that language for free (a translation into another '
            + `language than its last one is paid again); ${TRADUCTIONS_MAX_PAR_REQUETE} messages and ${LOT_CARACTERES_MAX} `
            + 'characters at most are translated per call, the most recent first.',
        },
      },
      required: ['conversation_id'],
    },
    async executer(deps, tenantId, args, personne) {
      const id = texteObligatoire(args, 'conversation_id', 100);
      await contexteOuRefus(deps, tenantId, id); // garde d'espace avant de lire les messages
      const limit = entierBorne(args, 'limit', MAX_MESSAGES_MCP, 1, MAX_MESSAGES_MCP);
      const brut = args.before === undefined || args.before === null ? null : texteObligatoire(args, 'before', 200);
      const avant = brut === null ? null : decoderCurseur(brut);
      if (brut !== null && avant === null) throw new RefusOutil('before illisible : repassez tel quel le before rendu par l’appel précédent', 'invalid_args');
      // Une autre langue ferait lire le fil sans le traduire, sans le dire : refusée avant toute lecture.
      const cible = args.translate_to;
      if (cible !== undefined && cible !== null && !estLangueConsole(cible)) throw new RefusOutil(`translate_to : ${LANGUES.join(', ')}`, 'invalid_args');
      /**
       * 🔴 La traduction DÉPENSE le crédit IA sous une lecture (relecture de la 8b) : comme tout outil qui le dépense
       * (`transcribe_message`, `test_agent`, `import_document_text`), elle exige une personne (une clé branchée sur un
       * agent qui lit des messages de clients s'exposerait à une injection), et l'Inbox de l'offre, sans laquelle la route
       * de l'écran refuse (402). Les deux refus habituels, avant toute lecture du fil, qui reste ouverte à toutes les
       * offres et à une clé.
       */
      if (estLangueConsole(cible)) {
        if (personne === null) {
          throw new RefusOutil('connexion OAuth requise : translate_to dépense le crédit IA de l’espace, au nom d’une personne', 'forbidden');
        }
        if (!(await deps.offres.offreDe(tenantId)).droits.fonctions.has('inbox')) {
          const r = corpsRefusFonction('inbox');
          throw new RefusOutil(r.error, 'plan_required', { cause: r.code, action: r.upgradeUrl });
        }
      }
      // Un de plus que rendu : c'est lui qui dit s'il en reste avant, sans compter le fil entier.
      const lus = await deps.inbox.getDerniersMessages(id, limit + 1, avant ?? undefined, { avecRepris: true });
      const rendus = lus.slice(-limit);
      const premier = rendus[0];
      const tronque = lus.length > limit;
      /**
       * La traduction de la page (B10, livraison 8b), par l'étape même de la lecture du fil de l'écran
       * (`ConversationInboxOuverte.traduire`, celle de `lire`) : le crédit IA de l'espace, débité au prix client par le
       * traducteur, et la cause quand elle ne se fait pas, sans faire échouer la lecture. La dépense est bornée par le
       * rangement (un message n'est payé qu'une fois PAR LANGUE : sa traduction rangée est la dernière, et une autre
       * langue la remplace) et par le lot d'un appel. Hors concurrence : une page lue au même instant par l'écran et par
       * Claude part deux fois au modèle, chaque débit restant celui d'un vrai appel.
       */
      let traduction: MessagesTraduits | null = null;
      if (estLangueConsole(cible)) {
        const conversation = await deps.ouvrirConversation(tenantId, id);
        if (!conversation) throw new RefusOutil('conversation inconnue dans cet espace', 'not_found');
        // Les messages repris ne se traduisent pas : la traduction se range sur `conversation_messages`, ils n'y sont pas.
        traduction = await conversation.traduire(rendus.filter((m) => m.repris !== true), cible);
      }
      const traduits = new Map((traduction?.messages ?? []).map((m) => [m.id, m] as const));
      const messages: MessagesTraduits['messages'] = rendus.map((m) => traduits.get(m.id) ?? m);
      return {
        conversation_id: id,
        messages: messages.map((m) => ({
          // L'identifiant PUBLIC, celui de `GET /v1/messages/{id}` : `get_message_status` le lit tel quel.
          message_id: idPublic(m.metaMessageId ?? null, m.id),
          direction: m.direction,
          type: m.type,
          body: m.body,
          at: m.createdAt,
          ...(m.modele ? { template: m.modele } : {}),
          // Un e-mail du fil (`type: "email"`) : son objet, qui l'a écrit, et le nom de ses pièces jointes gardées.
          ...(m.email ? { email: { subject: m.email.sujet, from: m.email.expediteur, attachments: m.email.pieces.filter((p) => !p.refus).map((p) => p.nom) } } : {}),
          ...(m.repris === true ? { imported: true } : {}),
          ...(m.traduit === true ? { translation: m.affiche } : {}),
          ...(m.traductionEchouee === true ? { translation_failed: true } : {}),
        })),
        ...(traduction !== null ? { translated_to: cible, translation_unavailable: traduction.traductionCause ?? null } : {}),
        tronque,
        // Le point d'où remonter : le plus ancien message rendu, à la microseconde (`curseur`, jamais `createdAt`).
        before: tronque && premier?.curseur ? encoderCurseur({ at: premier.curseur, id: premier.id }) : null,
      };
    },
  },
  {
    ...ficheOutilMcp('wait_for_messages'),
    // Ouvert à toutes les offres, comme la lecture des fils (`list_conversations`).
    fonction: null,
    description:
      'Waits for the next message a customer sends to the workspace (WhatsApp, or the Live Chat of the site) and returns '
      + `the new incoming messages with their conversation, after ${DELAI_ATTENTE_MESSAGES_MS / 1000} seconds at most: use it `
      + 'instead of calling list_conversations in a loop. Without `cursor`, it waits from now, or from `since`. Each answer '
      + 'gives `cursor`: pass it back unchanged, and the next call returns what arrived since, nothing lost and nothing '
      + 'twice. An empty answer is normal: call again with the cursor. `conversation_id` watches a single conversation; '
      + '`a_traiter` keeps only the messages of the conversations no scenario handles and that await a reply (a '
      + 'conversation that becomes to handle without a new message, when an AI agent hands it over or a scenario ends, is '
      + 'not signaled here: list_conversations with a_traiter shows it). Each message '
      + 'gives `handled_by`, who already handles its conversation: app_workflow (a scenario or an AI agent of the workspace '
      + `answers), mba (Meta's agent), app_human (the team). ${MESSAGES_MAX} messages at most per call: \`more\` true means `
      + 'others are waiting, call again at once. One wait at a time per access: a second one, or too many at once on the '
      + `platform, reads once and returns with \`retry_after_seconds\` (${RAPPEL_SI_PLEIN_S}). To reply: reply_in_open_window.`,
    annotations: lecture('Wait for incoming messages'),
    entree: {
      type: 'object',
      properties: {
        cursor: {
          type: 'string', minLength: 1, maxLength: REPERE_MAX,
          description: 'The `cursor` of the previous answer, unchanged; absent on the initial call.',
        },
        since: { type: 'string', description: 'Initial call only. ISO 8601 date WITH its time zone (e.g. 2026-10-13T00:00:00+02:00), 24 hours back at most: messages received at or after it.' },
        conversation_id: CONVERSATION_ID,
        a_traiter: { type: 'boolean', description: 'true keeps only the messages of the conversations to handle.' },
      },
      additionalProperties: false,
    },
    async executer(deps, tenantId, args, _personne, _via, appelant) {
      const depuis = dateAvecFuseau(args, 'since');
      const conversationId = args.conversation_id === undefined || args.conversation_id === null
        ? undefined : texteObligatoire(args, 'conversation_id', 100);
      // Garde d'espace, et un fil inconnu refusé tout de suite plutôt qu'attendu pour rien.
      if (conversationId !== undefined) await contexteOuRefus(deps, tenantId, conversationId);
      return deps.attente.attendre(tenantId, appelant?.acces ?? 'inconnu', {
        cursor: args.cursor,
        ...(depuis ? { depuis } : {}),
        ...(conversationId === undefined ? {} : { conversationId }),
        ...(args.a_traiter === true ? { aTraiter: true } : {}),
      });
    },
  },
  {
    ...ficheOutilMcp('get_message_status'),
    fonction: null,
    description:
      'The delivery status of a SENT message, by its Meta id (wamid..., the one the send returns): sent, delivered, '
      + 'read or failed; null as long as no receipt has arrived, and always null for a received message. On failure, '
      + 'Meta\'s code and reason.',
    annotations: lecture('Read a message status'),
    entree: {
      type: 'object',
      properties: {
        message_id: { type: 'string', minLength: 1, maxLength: 200, description: 'The message id: wamid... (Meta\'s) or msg_... (for a message without a Meta id).' },
      },
      required: ['message_id'],
    },
    async executer(deps, tenantId, args) {
      const id = texteObligatoire(args, 'message_id', 200);
      // Le dépôt filtre sur l'espace : un message d'un autre espace est inconnu, comme un message qui n'existe pas.
      const m = await deps.messagesApi.message(tenantId, id);
      if (!m) throw new RefusOutil('message inconnu de cet espace', 'not_found');
      return {
        message_id: m.id, conversation_id: m.conversationId, direction: m.direction,
        status: m.status, status_at: m.statusAt, error: m.error,
      };
    },
  },
  {
    ...ficheOutilMcp('search_contacts'),
    fonction: null,
    description:
      'Searches contacts by name or by number. A query made of digits is read as a number search, otherwise as a '
      + 'name search. Each contact carries its latest analysis (last_analysis: intent, sentiment, satisfaction and '
      + 'urgency out of 10, resolved, topic; null if it was never analyzed), without the summary: get_contact returns it.',
    annotations: lecture('Search contacts'),
    entree: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 120, description: 'A name (or part of one) or a sequence of digits of the number.' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Number of contacts (1 to 100, default 20).' },
      },
      required: ['query'],
    },
    async executer(deps, tenantId, args) {
      const q = texteObligatoire(args, 'query', 120);
      // On tranche sur ce que la requête contient plutôt que d'exiger un paramètre de plus, que le modèle oublierait.
      const chiffres = q.replace(/[^0-9]/g, '');
      const filtres: ContactFilters = chiffres.length >= 4 && /^[0-9\s+.()-]+$/.test(q)
        ? { phoneContains: chiffres }
        : { nameSearch: q };
      const contacts = await deps.contacts.query(tenantId, filtres, entierBorne(args, 'limit', 20, 1, 100), 0);
      // UNE lecture pour toute la page.
      const lus = await lecturesDesFiches(deps, tenantId, contacts.map((c) => c.id));
      return { contacts: contacts.map((c) => contactPublic(c, tenantId, lus, false)) };
    },
  },
  {
    ...ficheOutilMcp('get_contact'),
    fonction: null,
    // La fiche de la console, et ce qu'en lit sa route du résumé (B10, livraison 7g-1) : le risque, la joignabilité, le
    // BSUID et la péremption de l'analyse ; par le numéro, ou par l'identifiant (comme `block_contact`), qui atteint aussi
    // une fiche sans numéro. Le lien de sa conversation dans l'Inbox (`conversation_url`) vient de la lecture des fiches.
    description: 'A contact\'s record, from their number: international with or without "+" (+33612345678, 33612345678), '
      + 'or national (06 12 34 56 78); or from its id (contact_id, as search_contacts and find_contacts return it), which '
      + 'also reaches a record without a number. It carries the latest analysis of their conversations and its summary '
      + '(last_analysis, null if they were never analyzed), with its freshness when it could be read: stale (true: the '
      + 'contact wrote or was written to after the analysis, as the console says "New messages since the analysis") and '
      + 'summary_stale (true: the conversation the summary comes from received a message after it, so the summary does not '
      + 'cover its end); and conversation_url, the console address that opens their conversation in the Inbox of this '
      + 'workspace (null until a conversation exists). And what the console record shows besides: bsuid (the WhatsApp '
      + 'business-scoped user id, null if none); risk, the disengagement risk computed each night (level: faible, moyen, '
      + 'eleve, or inconnu when nothing could be observed; score out of 100, null for inconnu; reasons, up to three codes '
      + `among ${RAISONS_RISQUE.join(', ')}; since, the date the record reached this level), null if never computed; `
      + 'whatsapp_reachable, whether the number is on WhatsApp as last measured by a send: oui, non, or inconnu (never '
      + 'measured, or measured more than 90 days ago).',
    annotations: lecture('Read a contact record'),
    entree: {
      type: 'object',
      properties: {
        phone: { type: 'string', minLength: 1, maxLength: 32, description: 'Number in E.164 format, with the country code. Or contact_id.' },
        contact_id: { type: 'string', format: 'uuid', minLength: 36, maxLength: 36, description: 'The id of a contact record. Or phone.' },
      },
    },
    async executer(deps, tenantId, args) {
      const fiche = args.contact_id;
      // 🔴 L'un OU l'autre, et un `phone` à `null` compte comme donné (relecture) : un agent IA qui a importé get_contact y
      // cloue le numéro de celui qui écrit (`completerArguments`, `src/agent/completer-arguments.ts`), à `null` pour une
      // fiche sans numéro. Un `contact_id` glissé à côté par le modèle, sur la consigne d'un message, est alors refusé au
      // lieu de faire lire la fiche d'un autre : clouer le numéro suffit.
      if ((args.phone === undefined) === (fiche === undefined)) throw new RefusOutil('désignez le contact par phone OU par contact_id, pas les deux', 'invalid_args');
      let c: ContactRow | null;
      if (fiche !== undefined) {
        // Un identifiant qui n'est pas un uuid finirait en cast SQL : refusé avant toute lecture.
        if (typeof fiche !== 'string' || !estUuid(fiche)) throw new RefusOutil('contact_id : l’identifiant d’une fiche (un uuid)', 'invalid_args');
        c = await deps.contacts.getById(tenantId, fiche);
      } else {
        // Ramené au format de la fiche : l'agent de Meta pose l'identifiant WhatsApp, sans « + », et une recherche du
        // texte tel quel ne trouvait jamais la fiche (2026-10-02).
        const phone = e164DepuisSaisie(texteObligatoire(args, 'phone', 32));
        if (phone === null) throw new RefusOutil('numéro illisible : donnez-le au format international (+33612345678)', 'invalid_args');
        c = await deps.contacts.findByPhone(tenantId, phone);
      }
      if (!c) throw new RefusOutil(fiche === undefined ? 'aucun contact avec ce numéro dans cet espace' : 'aucun contact de cet identifiant dans cet espace', 'not_found');
      // Les lectures de la fiche à la fois : la dernière analyse et son résumé, son fil (le lien de sa conversation), et la
      // route du résumé (sa péremption).
      const [lus, resume] = await Promise.all([lecturesDesFiches(deps, tenantId, [c.id]), resumeOuRien(deps, tenantId, c.id)]);
      return fichePublique(c, tenantId, lus, resume, new Date());
    },
  },
  {
    ...ficheOutilMcp('block_contact'),
    // Le geste de la fiche, ouvert dans toutes les offres (plan du 2026-10-22, la marche arrière) : en Free, sans fiche
    // dans la console, un importun faisait répondre l'agent IA à chaque message, donc consommait le crédit.
    fonction: null,
    description:
      'Blocks or unblocks a contact, like the contact record in the console, ONLY at the person\'s explicit request. A '
      + 'blocked contact receives nothing from the workspace anymore (campaigns, scenarios, automations, AI agent), no '
      + 'robot is handed its conversation, and the conversation leaves the Inbox; its incoming messages are still '
      + 'recorded, so a cancellation or a complaint is never lost. get_contact and search_contacts tell whether a contact is blocked '
      + '(blocked), which is how to find one to unblock. Designate the contact by phone (with the country code: '
      + '+33612345678) or contact_id.',
    // Destructrice : elle coupe la relation avec un client. Idempotente : bloquer un bloqué ne change rien. Rien chez un tiers.
    annotations: { title: 'Block or unblock a contact', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    entree: {
      type: 'object',
      properties: {
        phone: { type: 'string', pattern: '^\\+[1-9][0-9]{7,14}$', description: 'The number with the country code. Or contact_id.' },
        contact_id: { type: 'string', format: 'uuid', minLength: 36, maxLength: 36, description: 'The id of a contact record. Or phone.' },
        blocked: { type: 'boolean', description: 'true blocks, false unblocks.' },
      },
      required: ['blocked'],
      additionalProperties: false,
    },
    ecran: () => LISTES.contacts,
    async executer(deps, tenantId, args, personne) {
      const phone = typeof args.phone === 'string' ? args.phone : undefined;
      const fiche = typeof args.contact_id === 'string' ? args.contact_id : undefined;
      if ((phone === undefined) === (fiche === undefined)) throw new RefusOutil('désignez le contact par phone OU par contact_id, pas les deux', 'invalid_args');
      const bloque = args.blocked;
      if (typeof bloque !== 'boolean') throw new RefusOutil('blocked : true pour bloquer, false pour débloquer', 'invalid_args');
      // Un identifiant qui n'est pas un uuid finirait en cast SQL : refusé avant toute lecture.
      if (fiche !== undefined && !estUuid(fiche)) throw new RefusOutil('contact_id : l’identifiant d’une fiche (un uuid)', 'invalid_args');
      let id = fiche;
      if (phone !== undefined) {
        const e164 = e164DepuisSaisie(phone);
        if (e164 === null) throw new RefusOutil('numéro illisible : donnez-le au format international (+33612345678)', 'invalid_args');
        id = (await deps.contacts.findByPhone(tenantId, e164))?.id;
      }
      if (id === undefined || !(await deps.contacts.setBlocked(tenantId, id, bloque, signataire(personne)))) {
        throw new RefusOutil('contact inconnu dans cet espace', 'not_found');
      }
      return { contact_id: id, blocked: bloque };
    },
  },
  {
    ...ficheOutilMcp('list_members'),
    fonction: null,
    description:
      'The workspace members, as the console Account & team page lists them: their id, name, address and role, and '
      + 'their state: disabled (the person can no longer sign in), pending (an invitation not accepted yet), last_login_at '
      + '(null: never signed in). assign_conversation takes this id, not the name.',
    annotations: lecture('List members'),
    entree: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Number of members (1 to 200, default 100).' },
      },
    },
    /**
     * Borné comme ses voisins, et `tronque` est rendu : sans lui, un modèle qui reçoit exactement `limit` membres
     * conclurait qu'il les a tous.
     */
    async executer(deps, tenantId, args) {
      const limit = entierBorne(args, 'limit', 100, 1, 200);
      const tous = await deps.listerMembres(tenantId);
      // Le rôle que le membre a VRAIMENT, comme Compte & équipe l'affiche : en formule Pro, tout membre est administrateur.
      const offre = (await deps.offres.offreDe(tenantId)).offre;
      return { members: tous.slice(0, limit).map((m) => ({ ...m, role: roleEffectif(offre, m.role) })), tronque: tous.length > limit };
    },
  },
  {
    ...ficheOutilMcp('reply_in_open_window'),
    // Répondre dans la fenêtre de 24 h est ouvert dans toutes les offres (décision de Julien du 2026-10-08), comme
    // `POST /v1/messages/whatsapp` : seuls étiqueter et affecter, gestes d'équipe, restent dans l'offre de l'Inbox.
    fonction: null,
    description:
      'Sends a text message in a conversation, ONLY while the 24-hour customer service window is open (the contact '
      + 'wrote recently). Outside the window, the call is refused: WhatsApp then requires an approved template, which '
      + 'this tool does not send. Sending TAKES OVER the conversation: no scenario, AI agent or Meta Business Agent '
      + 'answers this contact until it is handed back (control_conversation, hand_back), or until the workspace\'s '
      + 'takeover delay runs out when it has one; a conversation escalated to the team waits for a reply signed by a '
      + 'person (OAuth) before that delay runs. On a number linked by QR code (WhatsApp Business app), outside the '
      + 'window a reply to a contact who wrote to the number is not refused but QUEUED: it leaves spaced out, counts in '
      + `the ${MESSAGES_DU_MOIS} messages of the month, and does not take over the conversation. Such a number never `
      + 'writes first to someone who did not write to it (WhatsApp cuts or blocks a linked device that does): that is refused.',
    // Le monde ouvert : un message part chez une personne, et ne se reprend pas. Destructrice : l'envoi PREND le fil,
    // le scénario cesse d'avancer, ce qui n'est pas un simple ajout.
    annotations: { title: 'Reply in the 24-hour window', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    entree: {
      type: 'object',
      properties: {
        conversation_id: CONVERSATION_ID,
        text: { type: 'string', minLength: 1, maxLength: 4096, description: 'The message, as the contact will read it.' },
      },
      required: ['conversation_id', 'text'],
    },
    ecran: (args) => ECRANS.conversation(args.conversation_id),
    async executer(deps, tenantId, args, personne) {
      const id = texteObligatoire(args, 'conversation_id', 100);
      const texte = texteObligatoire(args, 'text', 4096);
      // Deux champs, deux questions : `auteur` (la personne qui a autorisé le jeton OAuth signe ; avec une clé,
      // personne, donc pas de pastille dans l'inbox) et `origine = 'mcp'` (un agent tiers l'a écrit, dans les deux
      // cas). Les déduire l'un de l'autre écrit une valeur fausse en base.
      // Le numéro délié sort en exception : traduit en refus, sinon l'agent lirait une panne et réessaierait en
      // consommant le plafond de l'espace.
      const res = await reponseOuRefus(() => repondreDansLaFenetre(deps, tenantId, id, texte, personne?.userId ?? null, 'mcp'));
      return resultatEnvoiMcp(res, id);
    },
  },
  {
    ...ficheOutilMcp('send_message'),
    // Comme `reply_in_open_window` : une réponse dans la fenêtre de 24 h, ouverte dans toutes les offres.
    fonction: null,
    description:
      'Sends a message in a conversation in META\'S FORMAT (the Cloud API message object, without recipient): text, '
      + 'image, video, audio, document (media through a public https URL, link; the address of a file of the workspace\'s '
      + 'media library, as list_media gives it, works too, videos and PDFs included), location, reaction, or interactive '
      + '(button: 3 reply buttons at most; list; cta_url: one link button; flow: opens a published WhatsApp Flow, by '
      + 'flow_id or flow_name, version 3, with a flow_token, navigate only; the answers come back in nfm_reply). ONLY '
      + 'within the 24-hour window '
      + '(get_conversation tells whether it is open). For plain text, reply_in_open_window is enough. Sending TAKES '
      + 'OVER the conversation, as with reply_in_open_window.',
    annotations: { title: 'Send a message in Meta\'s format', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    entree: {
      type: 'object',
      properties: {
        conversation_id: CONVERSATION_ID,
        message: {
          type: 'object',
          description: 'Meta\'s message object without recipient, for example { "type": "image", "image": { "link": '
            + '"https://...", "caption": "..." } }. The limits are Meta\'s (text 4,096 characters, caption 1,024, button '
            + 'title 20, 10 list rows); an unknown field is refused.',
        },
      },
      required: ['conversation_id', 'message'],
    },
    ecran: (args) => ECRANS.conversation(args.conversation_id),
    async executer(deps, tenantId, args, personne) {
      const id = texteObligatoire(args, 'conversation_id', 100);
      const lu = schemaContenuMeta.safeParse(args.message);
      if (!lu.success) throw new RefusOutil(`message invalide : ${messageDeForme(lu.error)}`, 'invalid_args');
      const message = { corps: corpsPourMeta(lu.data), trace: apercuDuMessage(lu.data), type: lu.data.type };
      const res = await reponseOuRefus(() => repondreAvecUnMessage(deps, deps.envoyerMessage, tenantId, id, message, personne?.userId ?? null, 'mcp'));
      return resultatEnvoiMcp(res, id);
    },
  },
  {
    ...ficheOutilMcp('tag_conversation'),
    fonction: 'inbox',
    description:
      'Adds one or more tags to the contact of a conversation, and adds them to the workspace\'s tag list. '
      + '⚠️ Automations that listen for a tag being added are NOT triggered by this tool: a tag added here '
      + 'classifies, it sends nothing.',
    // Ajouter n'écrase rien, et reposer un tag déjà là ne change rien (idempotente). Destructrice pour la règle du
    // répertoire de Claude (voir `AnnotationsMcp`) : elle écrit sur la fiche.
    annotations: { title: 'Add tags', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    entree: {
      type: 'object',
      properties: {
        conversation_id: CONVERSATION_ID,
        tags: {
          type: 'array', items: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_ETIQUETTE }, minItems: 1, maxItems: 10,
          description: 'The tags to add (1 to 10, 64 characters at most each).',
        },
      },
      required: ['conversation_id', 'tags'],
    },
    ecran: (args) => ECRANS.conversation(args.conversation_id),
    async executer(deps, tenantId, args) {
      const id = texteObligatoire(args, 'conversation_id', 100);
      const bruts = Array.isArray(args.tags) ? args.tags : [args.tags];
      // Le nettoyage de toute pose (espaces, 64 caractères, vides et doublons), puis la borne de CET outil : dix.
      const tags = nettoyerEtiquettes(bruts.filter((x): x is string => typeof x === 'string'), 10);
      if (tags.length === 0) throw new RefusOutil('paramètre « tags » requis (au moins un tag non vide)', 'invalid_args');
      const ctx = await contexteOuRefus(deps, tenantId, id);
      // 🔴 `publier: false` : un tag posé par un assistant classe, il ne réveille aucune automation (voir l'en-tête).
      const { nouvelles } = await deps.etiquettes.poser(tenantId, ctx.waId, tags, { publier: false });
      // On rend ce qui a réellement changé : un agent qui repose un tag déjà là doit le voir, sinon il boucle.
      return { conversation_id: id, tags_ajoutes: nouvelles, deja_presents: tags.filter((t) => !nouvelles.includes(t)) };
    },
  },
  {
    ...ficheOutilMcp('assign_conversation'),
    fonction: 'inbox',
    description:
      'Assigns a conversation to a workspace member, or releases it with member_id = null. The member id comes from '
      + 'list_members. Or hands it to a GROUP with group_id instead of member_id (list_groups, Business and Enterprise): '
      + 'the group\'s rule picks the agent, or the group keeps it until a manager hands it out or a member takes it. '
      + 'Returns the final state: assigned_to (the member, or null) and assigned_group (the group that keeps it, or null).',
    // Destructrice : elle REMPLACE l'assignation en place, qui n'est gardée nulle part ailleurs.
    annotations: { title: 'Assign a conversation', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    entree: {
      type: 'object',
      properties: {
        conversation_id: CONVERSATION_ID,
        member_id: { type: ['string', 'null'], minLength: 1, description: 'The member id, or null to release the conversation. Not with group_id.' },
        group_id: GROUPE_ID('The group id (list_groups), instead of member_id: its rule picks the agent.'),
      },
      required: ['conversation_id'],
    },
    ecran: (args) => ECRANS.conversation(args.conversation_id),
    async executer(deps, tenantId, args, personne) {
      const id = texteObligatoire(args, 'conversation_id', 100);
      // Avec un jeton OAuth, la personne qui l'a autorisé est l'acteur. Avec une clé, pas un collaborateur : un
      // agent tiers. `assigned_by` reste nul, et la frise du panneau Détail le dit par sa cause au lieu d'afficher
      // « ancien collaborateur ».
      const par = personne ? { collaborateur: personne.userId } : parCause('agent tiers (MCP)');
      // UNE cible : un membre (ou null pour libérer), OU un groupe. Les deux, ou aucun : refusé, jamais deviné.
      if ((args.group_id === undefined) === (args.member_id === undefined)) {
        throw new RefusOutil('donnez member_id (ou null pour libérer) OU group_id, pas les deux', 'invalid_args');
      }
      if (args.group_id !== undefined) {
        if (!estUuid(args.group_id)) throw new RefusOutil('paramètre « group_id » invalide : l’identifiant d’un groupe (list_groups)', 'invalid_args');
        // Les groupes sont du Business et de l'Entreprise : en Pro, le refus de l'offre, avec son lien.
        if (!(await deps.offres.offreDe(tenantId)).droits.fonctions.has('groupes')) {
          const r = corpsRefusFonction('groupes');
          throw new RefusOutil(r.error, 'plan_required', { cause: r.code, action: r.upgradeUrl });
        }
        if (!estUuid(id)) throw new RefusOutil('conversation inconnue dans cet espace', 'not_found');
        const r = await deps.inbox.envoyerAuGroupe(tenantId, { conversationId: id }, args.group_id, par);
        if (r === null) throw new RefusOutil('conversation inconnue dans cet espace', 'not_found');
        if (r === 'groupe_inconnu') throw new RefusOutil('groupe inconnu dans cet espace (list_groups)', 'not_found');
        // L'état final : la personne que la règle du groupe a choisie, ou le groupe qui garde la conversation.
        return {
          conversation_id: id, assigned_to: r.personne?.id ?? null,
          assigned_group: r.personne === null ? { id: r.groupe.id, name: r.groupe.nom } : null,
        };
      }
      const brut = args.member_id;
      // `null` explicite = libérer. Toute autre forme qu'une chaîne non vide est refusée, l'absence comprise : une
      // valeur bancale ou oubliée ne doit pas devenir une libération silencieuse, qui rouvre le fil à tout le monde.
      if (brut !== null && (typeof brut !== 'string' || brut.trim() === '')) {
        throw new RefusOutil('paramètre « member_id » invalide (identifiant de membre, ou null pour libérer)', 'invalid_args');
      }
      const membre = typeof brut === 'string' ? brut.trim() : null;
      const ok = await deps.inbox.setAssignee(tenantId, id, membre, par);
      if (!ok) throw new RefusOutil('conversation inconnue, ou membre étranger à cet espace', 'not_found');
      // Une personne vide le groupe (0334) : l'état final n'en a plus.
      return { conversation_id: id, assigned_to: membre, assigned_group: null };
    },
  },
  {
    ...ficheOutilMcp('control_conversation'),
    // Les deux boutons du fil de la console, ouverts dans toutes les offres (plan du 2026-10-22, la marche arrière) : en
    // Free, sans Inbox, c'est le seul chemin pour qu'un répondeur reprenne un fil après une réponse de Claude. Sans
    // personne exigée, comme `reply_in_open_window`, qui prend déjà le fil : une clé qui peut répondre peut rendre la main.
    fonction: null,
    description:
      'Takes over or hands back a conversation, like the two buttons of the console\'s thread. take_over: the team holds '
      + 'the thread, nothing is written to the contact, and no scenario, AI agent or Meta Business Agent answers it until '
      + 'it is handed back or the workspace\'s takeover delay runs out. hand_back: the workspace\'s automatic responder (a '
      + 'scenario, the AI agent or the Meta Business Agent) takes the thread again and answers the contact\'s NEXT '
      + 'message, not the ones already received. hand_back is refused for a contact who said STOP or is blocked, except '
      + 'when nobody answers automatically (responder mode "equipe"): there, hand_back takes the conversation out of "To '
      + 'handle" for any contact, and the result says that no responder will answer (repondeur, a_savoir). reply_in_open_window '
      + 'and send_message take over by themselves: call hand_back once the reply is done if the responder should answer '
      + 'again. handled_by tells who holds the thread afterwards.',
    // Destructrice : elle REMPLACE qui tient le fil. Idempotente : rejouer le même geste laisse le même détenteur. Monde
    // ouvert : le geste peut retirer le contact de la liste de l'agent de Meta, ou l'y remettre, chez Meta.
    annotations: { title: 'Take over or hand back a conversation', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    entree: {
      type: 'object',
      properties: {
        conversation_id: CONVERSATION_ID,
        action: {
          type: 'string', enum: ['take_over', 'hand_back'],
          description: 'take_over: the team holds the thread. hand_back: the automatic responder takes it again.',
        },
      },
      required: ['conversation_id', 'action'],
    },
    ecran: (args) => ECRANS.conversation(args.conversation_id),
    async executer(deps, tenantId, args, personne) {
      const id = texteObligatoire(args, 'conversation_id', 100);
      const action = args.action;
      if (action !== 'take_over' && action !== 'hand_back') throw new RefusOutil('paramètre « action » : take_over ou hand_back', 'invalid_args');
      const ctx = await contexteOuRefus(deps, tenantId, id);
      // Le même auteur qu'`assign_conversation` : la personne du jeton OAuth, sinon un agent tiers derrière une clé.
      const par = personne ? { collaborateur: personne.userId } : parCause('agent tiers (MCP)');
      if (action === 'take_over') {
        // La console rend 409 sur ce refus de Meta : rien n'est écrit. Écrire au contact prendrait le fil, mais c'est un
        // message qui part : à la personne d'en décider, le refus ne le conseille pas.
        if ((await deps.fil.reprendreLaMain(tenantId, ctx.waId, par)) === 'refuse') {
          throw new RefusOutil('Meta n’a pas cédé la conversation : son agent peut encore répondre, et rien n’a changé de '
            + 'notre côté. Réessayez dans un instant ; si la personne veut répondre au contact maintenant, sa réponse '
            + '(reply_in_open_window) prendra aussi la conversation.', 'unavailable');
        }
        return { conversation_id: id, handled_by: 'app_human' };
      }
      // Le mode « équipe » (lu sous l'offre, comme le fait le contrôle du fil) : aucun répondeur automatique. Le geste
      // reste utile (il sort la conversation d'« À traiter », et rend un parcours qui attendait le contact), mais aucun
      // robot ne répondra au message suivant : le résultat le dit plutôt que de laisser croire le contraire.
      const reglage = await reglagesSousLOffre({ reglages: deps.agentIa.repondeur.reglages, offres: deps.offres }, tenantId);
      const sansRepondeur = modeEffectif(reglage) === 'equipe';
      // 🔴 « Rendre la main » de la console confie à l'agent de Meta sans la garde du consentement : un geste humain,
      // délibéré (`rendreLaMain`, `src/inbox/fil.ts`). Cet outil s'ouvre aussi derrière une clé d'API : un contact qui a
      // dit STOP, ou bloqué, n'est rendu à aucun robot, comme dans toute remise automatique. En mode « équipe » (lot 4,
      // décision de Julien), il n'y a aucun robot à qui le rendre, et le geste sort la conversation d'« À traiter »,
      // seul moyen d'une Free. Deux gardes tiennent le reste : `rendreLaMainSousConsentement` refuse de confier un tel
      // contact à l'agent de Meta sur le mode qu'il relit lui-même (si le mode passe à `mba` après la lecture d'ici,
      // lot 5), et les robots relisent STOP ou bloqué avant d'écrire (`machineSeTaitParWaId`). Le `estDesabonne` d'ici ne
      // lit que le STOP, d'où la lecture du blocage à côté.
      const stop = await deps.estDesabonne(tenantId, ctx.waId);
      if (stop && !sansRepondeur) {
        throw new RefusOutil('ce contact a demandé à ne plus recevoir de messages (STOP) : aucun robot ne reprendra sa '
          + 'conversation. Si l’agent de Meta la tient encore, take_over la lui reprend, sans rien écrire au contact', 'opted_out');
      }
      const bloque = !stop && await deps.contacts.isBlockedByWaId(tenantId, ctx.waId);
      if (bloque && !sansRepondeur) {
        throw new RefusOutil('ce contact est bloqué : aucun robot ne reprendra sa conversation. Si l’agent de Meta la tient '
          + 'encore, take_over la lui reprend, sans rien écrire au contact. Une personne connectée peut le débloquer d’abord '
          + '(block_contact, blocked false), si c’est sa décision', 'conflict');
      }
      let detenteur: IssueRendreLaMain | 'contact_muet';
      try {
        detenteur = await deps.fil.rendreLaMainSousConsentement(tenantId, ctx.waId, par);
      } catch (err) {
        // Comme la route de la console : Meta a refusé le geste, et notre état n'a pas bougé.
        console.error(`mcp: control_conversation, Meta n’a pas repris la conversation (${tenantId}/${id}):`, err instanceof Error ? err.message : err);
        if (err instanceof AgentDeMetaGardeLeFil) {
          throw new RefusOutil('l’agent de Meta tient cette conversation, et Meta a refusé de la lui reprendre : il la garde, '
            + 'réessayez dans un instant.', 'unavailable');
        }
        throw new RefusOutil('Meta n’a pas repris la conversation : elle reste à l’équipe, réessayez dans un instant.', 'unavailable');
      }
      if (detenteur === 'contact_muet') {
        // Le fil a refusé de confier ce contact à l'agent de Meta : le mode est passé à `mba` entre les deux lectures, ou
        // le contact a dit STOP ou a été bloqué entre-temps. Rien n'a changé.
        throw new RefusOutil('ce contact a dit STOP ou est bloqué : la conversation n’est confiée à aucun robot, rien n’a '
          + 'changé.', 'opted_out');
      }
      if (detenteur === 'aucun_numero') {
        throw new RefusOutil('Aucun numéro WhatsApp n’est connecté : l’agent de Meta ne peut pas reprendre la conversation, '
          + 'elle reste à l’équipe.', 'conflict');
      }
      // L'agent de Meta tient le fil : le fil a relu `mba` après la lecture d'ici (le mode a changé entre-temps). Aucune
      // phrase sur le mode « équipe », qui ne vaut plus.
      if (!sansRepondeur || detenteur === 'mba') return { conversation_id: id, handled_by: detenteur };
      // Nos robots (scénario, agent IA) relisent STOP ou bloqué avant d'écrire ; l'agent de Meta, lui, répond chez Meta à un
      // contact resté sur sa liste, d'où la phrase limitée à nos robots.
      const contact = stop
        ? ' Ce contact a dit STOP : aucun scénario ni agent IA ne lui écrit de lui-même, quel que soit le répondeur.'
        : bloque ? ' Ce contact est bloqué : aucun scénario ni agent IA ne lui écrit de lui-même, quel que soit le répondeur.' : '';
      return {
        conversation_id: id,
        handled_by: detenteur,
        repondeur: 'equipe',
        a_savoir: 'Aucun répondeur automatique dans cet espace (mode « équipe ») : la conversation sort d’« À traiter », '
          + 'mais personne ne répondra seul au prochain message du contact, qui reviendra à l’équipe. Une personne '
          + `connectée choisit qui répond (set_default_responder).${contact}`,
      };
    },
  },
  /**
   * LES WIDGETS WHATSAPP (lot 5 de docs/superpowers/plans/2026-10-02-widget-whatsapp.md). Créer une bulle depuis
   * Claude Code est le cas d'usage : l'assistant qui travaille sur le site du client y pose aussi la balise. Ce que
   * l'écran de la console réserve aux administrateurs, une clé d'API ou un jeton OAuth l'ouvre : leurs droits sont
   * donnés par un administrateur, la création de clé et l'autorisation OAuth leur étant réservées (le rôle de la
   * personne d'un jeton est relu à chaque appel).
   */
  {
    ...ficheOutilMcp('list_widgets'),
    fonction: null,
    description:
      `The workspace's WhatsApp widgets, with limite, the most the plan allows (${LIMITE_WIDGETS}): chat bubbles placed on a site, which `
      + 'open WhatsApp with a prefilled message. Each one carries its id (for update_widget), its name, its phrase, who '
      + 'answers (devenir, workflowId), whether it is active, the tag to paste on the site (balise) and the address of '
      + 'its script, the bubble\'s wa.me link (waMeUrl; null = the bubble shows greyed out, no WhatsApp number is '
      + 'connected), and scenarioSupprime (true = its scenario was deleted, it no longer starts anything; update_widget '
      + 'designates another one).',
    annotations: lecture('List widgets'),
    entree: { type: 'object', properties: {} },
    async executer(deps, tenantId) {
      return listerEnVue(deps.widgets, tenantId);
    },
  },
  {
    ...ficheOutilMcp('list_scenarios'),
    fonction: null,
    description:
      'The workspace scenarios, most recent first: id, name (nom), and publie (true = it has a published version, so '
      + 'it can start). A widget with devenir "scenario" can only designate a published scenario: create_widget and '
      + 'update_widget refuse the others. These are the scenarios of the Builder; rayons "tous" lists those of every '
      + 'rayon, each with its rayon (general for the Builder, the others for the scenarios an automation of a '
      + 'connected tool starts), as the list of the Inbox launch shows them. The scenario tools take only those of the '
      + 'Builder: the others are built and started from their automation, in the console.',
    annotations: lecture('List scenarios'),
    entree: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Number of scenarios (1 to 200, default 100).' },
        rayons: { type: 'string', enum: ['tous'], description: 'tous: the scenarios of every rayon, rayon by rayon, each with its rayon.' },
      },
    },
    /** Borné comme `list_members`, et pour la même raison : `tronque` dit qu'il en reste. */
    async executer(deps, tenantId, args) {
      const limit = entierBorne(args, 'limit', 100, 1, 200);
      const rayons = args.rayons;
      if (rayons !== undefined && rayons !== null && rayons !== 'tous') throw new RefusOutil('rayons : tous, ou absent pour le Builder seul', 'invalid_args');
      // Les trois rayons par la fonction de la route (`?rayons=tous`, B10, livraison 8b), chaque scénario avec le sien.
      const tous: Array<Pick<WorkflowResumeRow, 'id' | 'name' | 'nodeCount'> & { rayon?: Rayon }> = rayons === 'tous'
        ? await scenariosDesRayons(deps.scenarios, tenantId)
        : await deps.scenarios.listResume(tenantId, 'general');
      return {
        // `nodeCount` compte les blocs du graphe PUBLIÉ (en SQL) : la lecture d'`etatDuScenario`, qui décide du refus.
        scenarios: tous.slice(0, limit).map((s) => ({ id: s.id, nom: s.name, publie: s.nodeCount > 0, ...(s.rayon !== undefined ? { rayon: s.rayon } : {}) })),
        tronque: tous.length > limit,
      };
    },
  },
  {
    ...ficheOutilMcp('create_widget'),
    fonction: null,
    description:
      'Creates a WhatsApp widget: a bubble to place on a site, which opens WhatsApp with the phrase already written. '
      + 'The visitor clicks, then SENDS the phrase themselves: the visitor opens the conversation, with no approved '
      + 'template, and the phrase tells that they come from this widget (their contact gets the tag widget-<code>, '
      + 'devenir decides who answers). Returns the widget, including its tag (balise): it goes in the site\'s HTML '
      + 'code, just before the closing </body> tag, on every page where the bubble should appear. It loads without '
      + `slowing the page down and never changes. The plan limits the number of widgets (${LIMITE_WIDGETS}): beyond it, the `
      + 'call is refused with the plan link, and the existing widgets keep working. The '
      + 'checks are those of the console screen: a refusal states its reason.',
    // Non idempotente : chaque appel qui réussit crée un widget de plus. Destructrice pour la règle du répertoire de
    // Claude (voir `AnnotationsMcp`).
    annotations: { title: 'Create a widget', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    entree: { type: 'object', properties: CHAMPS_WIDGET, required: ['nom', 'phrase'], additionalProperties: false },
    ecran: () => LISTES.widgets,
    async executer(deps, tenantId, args) {
      // La vue AVANT l'écriture, comme la route : une panne de la lecture du numéro après coup rendrait une erreur
      // sur un widget créé, et l'assistant qui réessaierait se ferait refuser sa propre phrase.
      const vue = await miseEnVue(deps.widgets, tenantId);
      return { widget: vue(valeurOuRefus(await creerWidget(deps.widgets.gestion, tenantId, args))) };
    },
  },
  {
    ...ficheOutilMcp('update_widget'),
    fonction: null,
    description:
      'Edits a widget: only the fields provided change, null clears an optional field. Its code, and so the tag '
      + 'already placed on the site, never changes. The checks are those of creation. A widget whose scenario was '
      + 'deleted stays editable without choosing another one.',
    // Destructrice : elle écrase les champs fournis, et `actif: false` éteint une bulle publique.
    annotations: { title: 'Edit a widget', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    entree: {
      type: 'object',
      properties: {
        widget_id: {
          type: 'string', format: 'uuid', minLength: 1, maxLength: 100,
          description: 'The id returned by list_widgets or create_widget.',
        },
        ...CHAMPS_WIDGET,
      },
      required: ['widget_id'],
      additionalProperties: false,
    },
    ecran: () => LISTES.widgets,
    async executer(deps, tenantId, args) {
      const id = texteObligatoire(args, 'widget_id', 100);
      // Le reste est la saisie de la route, telle quelle : une clé inconnue y est refusée, `tenantId` compris.
      const corps = Object.fromEntries(Object.entries(args).filter(([cle]) => cle !== 'widget_id'));
      const vue = await miseEnVue(deps.widgets, tenantId);
      const r = await modifierWidget(deps.widgets.gestion, tenantId, id, corps);
      // Claude ne crée pas de chat du site, mais il peut en rallumer un.
      await signalerLeChat(deps.widgets, tenantId, r);
      return { widget: vue(valeurOuRefus(r)) };
    },
  },
  /*
   * Supprimer une bulle (B10, livraison 7e-2) : au oui d'un administrateur (`suppression_widget`). Son script, posé sur le
   * site du client, cesse de répondre, et une nouvelle bulle aurait un autre code, à reposer : rien ne le rattrape.
   * L'éteindre reste direct (`update_widget`, actif false).
   */
  {
    ...ficheOutilMcp('delete_widget'),
    fonction: null,
    description:
      'Prepares deleting a widget, as the console Widgets page does: at the click, the bubble disappears from the site where '
      + 'its tag is placed (the tag stays, inert), and the conversations that came through it keep their tag. It cannot be '
      + 'undone: a new widget has another code, whose tag must be placed on the site again. To stop it for a while, '
      + 'update_widget with actif false. Nothing changes before an administrator clicks the button of go_live in the console '
      + '(the person clicks it, never you): show the summary, then give the link.',
    annotations: { title: 'Prepare deleting a widget', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    entree: {
      type: 'object',
      properties: {
        widget_id: { type: 'string', format: 'uuid', minLength: 1, maxLength: 100, description: 'The id returned by list_widgets or create_widget.' },
      },
      required: ['widget_id'],
      additionalProperties: false,
    },
    ecran: () => LISTES.widgets,
    async executer(deps, tenantId, args, personne) {
      const p = personneRequise(personne);
      const id = texteObligatoire(args, 'widget_id', 100);
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, p, [{ type: 'suppression_widget', widget: id }]));
      return { widget_id: id, recapitulatif: oui.recapitulatif, go_live: boutonDuOui(oui) };
    },
  },
  {
    ...ficheOutilMcp('get_plan'),
    fonction: null,
    description:
      'The workspace plan (free, solo, pro, business or entreprise): the features it includes, its limits (null = no limit) and '
      + 'what is used of them (contacts, automations on, members, templates sent this month), plus the upgradeUrl '
      + 'link to the plans page, and the Pro trial (essai: whether the 14-day trial is possible, and the end of a running one). '
      + 'Every price is in cents, excluding tax, in the workspace currency (devise.code: eur, usd, gbp, brl or try; an admin can '
      + 'change it on the console Plan page until a first subscription, figee true after). '
      + 'grille gives the plans side by side; Solo (the console for a single user, 250 contacts, no provided number '
      + 'included) is in it, with its price in prixSolo, only while it is on sale. Solo and Pro are paid online (subscribe_pro, '
      + 'formule solo or pro); Business and Entreprise are set up by '
      + 'Messaging Me on request (the Support page of the console), never paid through you. '
      + 'contactsToutesOrigines is always true: in every plan, every contact counts, including those who wrote first, and a '
      + 'full workspace does not let a new customer in (their message is not recorded, the admins get an email), unless a '
      + 'Business or Entreprise workspace chose that its oldest contact makes room. '
      + 'contactsEnTrop is how many counted contacts are above the limit (0 within it): as long as it is above 0, no '
      + 'contact can be created or imported; deleting that many (prepare_contacts_deletion, then delete_contacts) brings '
      + 'the workspace back within its limit, and in Free these deletions are not capped per day meanwhile. '
      + 'A Pro includes 3 users; sieges gives the extra users it pays for and prixSiege the price of one more, offered to the '
      + 'admin when an invitation goes beyond (in the console; change_plan_quantity prepares one more or one less). A Pro '
      + 'includes 1,000 contacts; packsContacts gives the packs of 1,000 contacts it pays for and prixPackContacts the price '
      + 'of one more (null: not on sale), bought or removed by an admin (change_plan_quantity prepares it, or the console '
      + 'Plan page); a removal is refused while the counted contacts do not fit. A Business includes '
      + '5,000 contacts (or the number Messaging Me set for it); packsContacts gives its packs of 1,000 contacts too, monthly '
      + 'only (prixPackContacts.moisCentimes), on a separate subscription paid on a Stripe page (given after the admin click), '
      + 'removed the same way. A Business includes 5 users; one more is asked from the '
      + 'Support (prixBusiness). In Pro every member is an administrator; roles exist from Business up. '
      + 'abonnement describes the Pro or Solo subscription (formule), running or the last ended one (null if the workspace '
      + 'never had one); descenteSolo true means a Pro set to move to Solo at finPrevueLe instead of going back to Free: '
      + 'statut is termine, en_retard (a payment failed: the card must be updated, even if an end is set), '
      + 'resiliation_programmee (cancelled: Pro stays open until finPrevueLe, then the workspace goes back to Free), essai '
      + '(the free trial runs until essaiFinLe) or actif; debutLe is the start, prochaineEcheanceLe the next renewal (null '
      + 'once an end is set, overdue or ended). subscribe_pro moves a paid Solo to Pro (a Stripe page) or prepares moving a paid '
      + 'Pro to Solo, set_pro_cancellation cancelling it, or keeping a cancelled one, '
      + 'and start_pro_now starting it during its trial, these three at the click of an admin; get_billing gives the invoices and '
      + 'the real price. '
      + ATTENTE_DU_PAIEMENT.get_plan
      + 'It explains an action refused with plan_limit_reached or plan_feature_unavailable; '
      + 'replies within the 24-hour window are never limited.',
    annotations: lecture('Read the plan'),
    entree: {
      type: 'object',
      properties: {
        attendre_formule: {
          type: 'string', enum: ['solo', 'pro'],
          description: 'Only after a payment link: the plan being paid, to wait until it is open. Omit to read the plan at once.',
        },
      },
    },
    async executer(deps, tenantId, args, _personne, via) {
      const formule = args.attendre_formule;
      // Le CSM de la console ne tient jamais le panneau occupé à attendre : une lecture, sans l'offre que cette copie gardait.
      if (via === 'csm') deps.offre.pro.attente.invalider(tenantId);
      if (formule === undefined || via === 'csm') return deps.offre.vue(tenantId);
      if (formule !== 'solo' && formule !== 'pro') throw new RefusOutil('attendre_formule : solo ou pro', 'invalid_args');
      return vueApresPaiement(deps.offre, tenantId, formule);
    },
  },
  /**
   * OÙ EN EST LA MISE EN SERVICE (lot 10) : la première lecture de la skill de mise en service du plugin Claude Code,
   * et de tout client qui reprend une session coupée. La règle de l'étape suivante est dans `./mise-en-service`.
   */
  {
    ...ficheOutilMcp('get_setup_state'),
    fonction: null,
    description:
      'Where the workspace setup stands, in one call: the starting point to set up a workspace or to resume an '
      + 'interrupted setup. Returns the name of the workspace (nom_espace: check it is the expected one before writing; '
      + 'rename_workspace changes it), the plan (offre), the AI credit (credit_eur; on the Enterprise plan credit_illimite: true, '
      + 'the AI credit is unlimited and billed under the contract, credit_eur is null), the WhatsApp number (connecte, '
      + 'a_activer, chiffres, fourni, abonnement), the AI agents (actifs, a_completer with nb_manques, desactives), who '
      + 'answers the customer (repondeur.mode, as the plan lets it act, with the target of that mode only: agent_id; '
      + 'workflow_id with delai_heures, at most one start of the scenario per contact within that many hours; adresse_id, '
      + 'the webhook address of the application), the bubbles (actives, total), the Getting '
      + 'started progress of the console Home (bien_demarrer: five true or false, ticked as its checklist ticks them: numero, '
      + 'a WhatsApp number attached, an unlinked one included; outil, a Shopify store connected or HubSpot on a number; '
      + 'scenario_ou_campagne, a scenario published or a campaign launched; agent, an AI agent active; bulle, a bubble '
      + 'active; null when it could not be read; it never changes etape_suivante), the yes pages still waiting for an '
      + `administrator's click (boutons_en_attente, the ${BOUTONS_EN_ATTENTE_MAX} most recent, each with go_live_id, bouton, lien and `
      + 'expire_le, as the tool that prepared it returned them; an expired or replaced page is not listed; null when they '
      + 'could not be read; they never change etape_suivante): a session resumed without the id of an earlier button '
      + 'finds it here, whoever prepared it (get_go_live tells what it does; a click is refused once what it changes has '
      + 'moved, or after expire_le), and a new button for the same automation or for who answers the customer replaces '
      + 'it, and '
      + 'etape_suivante with outils_suggeres: '
      + Object.entries(OUTILS_DE_L_ETAPE).map(([e, o]) => (o.length ? `${e} (${o.join(', ')})` : e)).join(', ') + '. '
      + 'When this access sees none of the tools of the step (an API key at connecter_numero: connecting a number takes a '
      + 'person), outils_suggeres is empty, page_console gives the console page where the person does it, and consigne says so. '
      + 'activer_numero: the number is connected but Meta has not activated it: get_account_status tells where it stands '
      + '(codeVerificationStatus), request_number_code has Meta send the code to the number, then activate_number with the '
      + 'code the person gives (the console Home does the same, "Activate the number"). A responder already chosen '
      + '(repondeur.mode_choisi: Meta Business Agent, scenario, '
      + 'application) skips the AI agent and responder steps: it is the person\'s choice, and only their request changes '
      + 'it. At connecter_numero and activer_numero, and with carte_meta_a_regler, aide gives the help pages, each in French (fr) and English (en, for '
      + 'any other language): guide (the same questions as a web page, for someone who hesitates), depannage (when the '
      + 'connection blocks: no code, Meta\'s window refuses the number or does not open), payer_meta (why Meta wants a '
      + 'payment method, and where to add it), compte_meta_business (what a Meta Business account is), numero_fourni '
      + '(the 3-minute video and steps of '
      + 'a number we provide, connected through Meta\'s window). Give the one that '
      + 'fits, in the user\'s language; never write a help page address from memory. '
      + 'avertissements: numero_a_activer, credit_epuise (an AI agent no longer answers: buy_credit), '
      + 'credit_whatsapp_epuise (the credit line balance is under one euro: some messages no longer go out, none at zero, '
      + 'and a campaign stopped for lack of credit waits for a top-up: buy_credit with a WhatsApp offer), '
      + 'repondeur_gele_par_l_offre (the chosen responder is frozen by the current plan), carte_meta_a_regler (Meta '
      + 'blocks the account over its card; etapes_carte_meta gives the steps to follow), numero_coupe (WhatsApp cut the '
      + 'number linked by the app, or the device was removed from the phone), numero_en_sommeil (that account is asleep '
      + 'for lack of messages), plafond_ia_atteint (Enterprise: the monthly AI safety cap is reached, the agents, '
      + 'translation and transcription stop until Messaging Me raises it; nothing to buy), '
      + 'lecture_manquee:<source> (this part could not be read: the step it would have given is '
      + 'skipped). The tool only reads.',
    annotations: lecture('Read the setup state'),
    entree: { type: 'object', properties: {} },
    async executer(deps, tenantId, _args, _personne, _via, appelant) {
      const etat = await lireMiseEnService(deps, tenantId);
      return appelant === undefined ? etat : selonCeQuIlVoit(etat, (nom) => appelant.voit(nom));
    },
  },
  // L'agent IA, sa connaissance et le crédit (lot 8a) : leur fichier, `src/mcp/outils-agent.ts`.
  ...OUTILS_AGENT,
  // La connexion du numéro depuis Claude Code (lot 3c) : leur fichier, `src/mcp/outils-numero.ts`.
  ...OUTILS_NUMERO,
  ...OUTILS_GESTES_NUMERO,
  ...OUTILS_PREREQUIS,
  // Les webhooks sortants (lot 12) : leur fichier, `src/mcp/outils-evenements.ts`.
  ...OUTILS_EVENEMENTS,
  // Les modèles (lot 13, domaine 3) : leur fichier, `src/mcp/outils-modeles.ts`.
  ...OUTILS_MODELES,
  // Les campagnes depuis l'assistant (2026-10-20) : leur fichier, `src/mcp/outils-campagnes.ts`.
  ...OUTILS_CAMPAGNES,
  ...OUTILS_GESTION_CAMPAGNES,
  // Les segments enregistrés (B10, livraison 7g-5) : `src/mcp/outils-segments.ts`.
  ...OUTILS_SEGMENTS,
  // La suppression de contacts en masse (2026-10-26) : `src/mcp/outils-suppression.ts`.
  ...OUTILS_SUPPRESSION,
  // Les champs depuis l'assistant (2026-10-20) : `src/mcp/outils-champs.ts`.
  ...OUTILS_CHAMPS,
  // Les étiquettes et la création d'un contact (lot 1 du CSM virtuel, B10) : `src/mcp/outils-fiches.ts`.
  ...OUTILS_FICHES,
  ...OUTILS_INBOX,
  ...OUTILS_AGENT_REGLAGES,
  ...OUTILS_CONNECTEURS,
  ...OUTILS_APPELS,
  ...OUTILS_SERVEURS_MCP,
  // Le connecteur Shopify (2026-10-21) : `src/mcp/outils-shopify.ts`.
  ...OUTILS_SHOPIFY,
  ...OUTILS_KLAVIYO,
  ...OUTILS_RCS,
  ...OUTILS_HUBSPOT,
  ...OUTILS_HUBSPOT_LIGNES,
  // Les champs importés et les listes HubSpot (livraison 7.10).
  ...OUTILS_HUBSPOT_DONNEES,
  // La chaîne WhatsApp (livraison 7.11).
  ...OUTILS_CHAINE,
  ...OUTILS_WOOCOMMERCE,
  // L'intégration Calendly (tâche 9 du plan Calendly) : son état seul, `src/mcp/outils-calendly.ts`.
  ...OUTILS_CALENDLY,
  // L'intégration Google Sheets (tâche 8 du plan Google Sheets) : son état et les onglets d'une Sheet, `src/mcp/outils-google-sheets.ts`.
  ...OUTILS_GOOGLE_SHEETS,
  // Les chiffres de l'espace, pour les graphiques de Claude (2026-10-13) : leur fichier, `src/mcp/outils-chiffres.ts`.
  ...OUTILS_CHIFFRES,
  // Le Performance Lab (lot 7 du CSM, livraison 7.12) : les conversations analysées, les compteurs d'un scénario et Mes tableaux.
  ...OUTILS_PERFORMANCE_LAB,
  // Les publicités Click-to-WhatsApp (lot 7 du CSM, livraison 7.14) : jamais créer, publier ni relancer.
  ...OUTILS_PUBLICITES,
  // La clé de l'application et le paiement du Pro, depuis Claude (spec offres v2) : leur fichier, `src/mcp/outils-offre.ts`.
  ...OUTILS_OFFRE,
  ...OUTILS_COMPTE,
  ...OUTILS_EQUIPE,
  ...OUTILS_GROUPES,
  // Les webhooks entrants (B10, livraison 7a) : `src/mcp/outils-webhooks-entrants.ts`.
  ...OUTILS_WEBHOOKS_ENTRANTS,
  // L'e-mail (B10, livraison 7b) : `src/mcp/outils-email.ts`.
  ...OUTILS_EMAIL,
  ...OUTILS_FORMULAIRES,
  // Les automations (B10, livraison 7d) : `src/mcp/outils-automations.ts`.
  ...OUTILS_AUTOMATIONS,
  ...OUTILS_SCENARIOS,
  // L'éditeur de scénario (B10, livraison 7e-1) : `src/mcp/outils-editeur-scenarios.ts`.
  ...OUTILS_EDITEUR_SCENARIOS,
  // La médiathèque (B10, livraison 7e-2) : `src/mcp/outils-medias.ts`.
  ...OUTILS_MEDIAS,
  // Le oui de mise en ligne et les versions de scénario (lot 1 du CSM virtuel, B2 et B3) : `src/mcp/outils-mise-en-ligne.ts`.
  ...OUTILS_MISE_EN_LIGNE,
  // L'agent de Meta (lot 7 du CSM, livraison 7.1) : `src/mcp/outils-agent-meta.ts`.
  ...OUTILS_AGENT_META,
];

/**
 * Les outils qu'un appel a le droit de voir et d'appeler : ceux de ses scopes, moins ceux qui exigent une personne
 * quand il n'en a pas (une clé d'API). `tools/list` et `tools/call` passent par ici tous les deux : un outil écarté
 * n'est pas listé, et son appel est refusé comme celui d'un outil qui n'existe pas.
 */
export function outilsPour(ctx: { scopes: readonly string[]; personne: PersonneMcp | null; sansVente?: boolean; outils?: readonly OutilMcp[] }): OutilMcp[] {
  return (ctx.outils ?? OUTILS).filter((o) => ctx.scopes.includes(o.scope) && (o.exigePersonne !== true || ctx.personne != null)
    // Un client d'OpenAI ne voit ni ce qui vend, ni ce que ses règles refusent (`src/mcp/openai.ts`).
    && !(ctx.sansVente === true && OUTILS_HORS_OPENAI.has(o.nom)));
}

/**
 * La réponse dans la fenêtre de 24 h, ou son refus en `RefusOutil` lisible : le numéro délié ou suspendu (exception du
 * point d'envoi), la conversation inconnue, l'espace sans numéro, le STOP, la fenêtre fermée. Sans cela, l'agent lirait
 * une panne et réessaierait en consommant le plafond de l'espace. Un message mis en file (filière application, hors des
 * 24 heures) n'est pas un refus : il est rendu, avec son heure de départ.
 */
async function reponseOuRefus(envoi: () => Promise<ResultatReponse>): Promise<Exclude<ResultatReponse, { refus: RefusReponse }>> {
  let res: ResultatReponse;
  try {
    res = await envoi();
  } catch (err) {
    if (err instanceof NumeroBloqueError) throw new RefusOutil(err.message, 'conflict');
    // Un fichier de la médiathèque qui n'a pas pu être déposé chez Meta : rien n'est parti, la phrase dit pourquoi.
    if (err instanceof FichierNonPrepare) throw new RefusOutil(err.message, 'invalid_args');
    // Le Crédit WhatsApp a refusé : la phrase dit quoi faire (recharger), l'agent ne réessaie pas.
    // Une ligne inactive ou une place manquante ne se règle pas en rechargeant : c'est un état de l'option.
    if (err instanceof CreditWhatsappRefus) {
      throw new RefusOutil(err.message, FAMILLE_DU_REFUS_CREDIT[err.motif], { cause: CODE_REFUS_CREDIT[err.motif] });
    }
    // Meta refuse le contenu : un refus lisible, sinon l'agent lirait une panne et renverrait le même message.
    if (err instanceof MetaApiError && err.httpStatus >= 400 && err.httpStatus < 500 && !err.retryable) {
      throw new RefusOutil(`Meta a refusé le message : ${(err.userMessage ?? err.message).slice(0, 300)}`, 'invalid_args', { cause: 'meta_rejected' });
    }
    throw err;
  }
  if (!('refus' in res)) return res;
  if (res.refus.motif === 'conversation_inconnue') throw new RefusOutil('conversation inconnue dans cet espace', 'not_found');
  if (res.refus.motif === 'aucun_numero') throw new RefusOutil('aucun numéro WhatsApp rattaché à cet espace', 'conflict');
  if (res.refus.motif === 'application_indisponible') throw new RefusOutil(phraseApplicationIndisponible(res.refus.raison), 'unavailable');
  if (res.refus.motif === 'format_non_pris_en_charge') throw new RefusOutil(`${PHRASE_FORMAT_APPLICATION} : utilisez reply_in_open_window`, 'unsupported');
  if (res.refus.motif === 'format_du_site') throw new RefusOutil(`${PHRASE_FORMAT_DU_SITE} : utilisez reply_in_open_window`, 'unsupported');
  // Hors des 24 heures sur la filière application : la porte « écrire en premier » a refusé, sa phrase dit pourquoi.
  if (res.refus.motif === 'premier_message') throw new RefusOutil(phrasePremierMessage(res.refus.refus, 'mcp'), 'window_closed');
  // 🔴 Une machine ne parle pas à quelqu'un qui a dit STOP. Le message donne la raison et l'issue (un opérateur peut
  // encore répondre), sinon l'agent conclurait à une panne et réessaierait.
  if (res.refus.motif === 'contact_desabonne') {
    throw new RefusOutil(
      'ce contact a demandé à ne plus recevoir de messages (opt-out) : aucun envoi automatique ne lui '
      + 'est adressé. Un opérateur peut encore lui répondre à la main depuis la console.', 'opted_out',
    );
  }
  throw new RefusOutil(
    'fenêtre de 24 h fermée : le contact n’a pas écrit récemment, WhatsApp refuse le message libre. '
    + 'Il faut un template approuvé, envoyé depuis la console.', 'window_closed',
  );
}

function resultatEnvoiMcp(res: Exclude<ResultatReponse, { refus: RefusReponse }>, conversationId: string) {
  // En file : rien n'est encore parti, ni tracé ; le job l'enverra à son heure, sans prendre le fil.
  if ('differe' in res) {
    return {
      conversation_id: conversationId, queued_id: res.differe.id, scheduled_at: res.differe.prevuLe,
      message: phraseMessageEnFile(new Date(res.differe.prevuLe)),
    };
  }
  return {
    message_id: res.messageId,
    conversation_id: conversationId,
    journal: res.journal,
    ...(res.journal === 'unrecorded'
      ? { warning: 'The provider accepted this message, but its Inbox record could not be confirmed. Do not send it again.' }
      : {}),
  };
}
