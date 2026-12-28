import { MAX_FICHES_PAR_CONSENTEMENT } from '../../web/lib/partage/catalogue-mcp';
import type { ResultatAction } from '../../web/lib/partage/mise-en-ligne';
import { quiLeveUnStop } from '../../web/lib/partage/stops-gardes';
import { PREFIXE_ENVOI_API } from '../api/cible-rcs';
import { compteurEnvoiRefuse, type CibleJugee, type RapportEnvoi, type ReponseEnvoi, type ResultatEnvoiPublic } from '../api/envoi-public';
import { DUREE_CLE_IDEMPOTENCE_MS } from '../api/idempotence';
import { makeJournal, type AuditSink } from '../audit/journal';
import { canonique, type EtatConfirme, type ScenarioDeCampagne } from '../campaign/confirmation';
import { ceQuiPart, type DepsCeQuiPart } from './ce-qui-part';
import { envoisDuParcours, type EnvoiDuParcours } from '../workflow/envois-du-parcours';
import { ecartDOuverture, modeleDOuverture } from '../workflow/ouverture-api';
import { scanOpening } from '../workflow/engine';
import type { ParamSource, TemplateParam } from '../crm/template';
import { lancerCampagne, type DepsLancement } from '../campaign/lancement';
import { RETRYABLE_TEMPLATE_VAR_CODES, type EtatRenvoi, type RetryReset } from '../campaign/store.pg';
import { raisonDuRenvoiFerme, renvoiOuvert } from '../campaign/renvoi';
import { enfilerRunDeCampagne, renvoyerDestinataire } from '../http/campaigns';
import { PAUSES_SANS_REPRISE, REFUS_HEURES_SANS_OUVERTURE, messageDePause, type MotifDePause } from '../campaign/pause';
import { RELANCE_131049 } from '../campaign/retry-sweep';
import { horairesExploitables } from '../lib/heures-ouvrees';
import type { PgTenantSettingsStore } from '../settings/store.pg';
import type { CampaignCategory } from '../campaign/types';
import { messageManqueCredit } from '../credit-whatsapp/estimation';
import type { ContactRow, PgContactStore } from '../crm/contact-store.pg';
import { issueDeLaTransition, type StatutConsentement } from '../crm/transition-consentement';
import { basculerConsentementEnMasse, type ConsentementEnMasse } from '../http/contacts';
import { sha256Hex } from '../lib/signature';
import { numeroMasque } from '../emails-produit/alertes';
import { estUuid } from '../http/scope';
import { appelDeLEspace } from '../http/settings';
import type { PgInboxStore } from '../inbox/store.pg';
import { devenirEffectif } from '../inbox/assignation-campagne';
import { refus, type Issue, type Refus, type StatutRefus } from '../lib/issue';
import { journaliser } from '../lib/journal';
import { DROITS, type Fonction, type FormulePayee } from '../offres/offres';
import { LimiteOffreError, STATUT_REFUS_OFFRE, corpsRefusLimite, refusFonction } from '../offres/refus';
import { roleEffectif } from '../offres/membres';
import { deconnecterLeNumero, delierLeNumero, relierLeNumero, type DepsGestesNumero } from '../http/embedded-signup';
import { MESSAGE_COEXISTENCE_COUPEE } from '../meta/numero-delie';
import { ETAPES_CHEZ_META, LIGNES_DELIEMENT } from '../../web/lib/partage/gestes-numero';
import { messageCampagneVivante, modifierWebhook, retirerSecretWebhook, supprimerWebhook, type WebhooksDep } from '../http/webhooks-admin';
import { memeReglage, preparerConfigurationWebhook, reglageAEcrire } from '../webhook-entrant/configuration';
import { CIBLE_TELEPHONE } from '../webhook-entrant/mapping';
import type { WebhookInput } from '../webhook-entrant/modele';
import type { PgWebhookStore } from '../webhook-entrant/store.pg';
import { modifierModeleEmail, supprimerBoite, supprimerModeleEmail, templatePatch, type RevocationGmail } from '../http/email';
import { publierFormulaire, supprimerFormulaire, type FlowRouteDeps, type FlowsDep } from '../http/flows';
import { appelleUnEndpoint, porteUnRefInterne, sortiesDuFlowJson } from '../meta/flow-sorties';
import { supprimerWidget, type DepsGestionWidgets } from '../widgets/gestion';
import { lirePostChaine } from '../http/channels-me';
import type { PublicationChannelsMe, ResultatPublication } from '../channels-me/publication';
import { BAIL_PUBLICATION_MS, CAUSES_DE_PANNE, type PublicationMba } from '../mba/orchestration-publication';
import { NOM_CONNECTEUR_RELAIS, outilsSansRetour, type Geste } from '../mba/publication';
import type { OutilMbaVue } from '../../web/lib/partage/outils-mba';
import { refusDeSuppression, supprimerScenarioDeLaConsole, type WorkflowRouteDeps } from '../http/workflows';
import { ID_FORMULAIRE } from '../workflow/recette';
import { canalDOuverture, type OutilQuiVise, type PgWorkflowStore } from '../workflow/store.pg';
import { ecransLisibles, refusDeMetaFormulaire, type ConditionLisible, type EcranLisible } from '../flow/lecture';
import { WHATSAPP_OPTIN_FIELD_KEY } from '../crm/fields';
import { libelleDEcran, libelleFinal, type FlowFieldType } from '../meta/flow-json';
import { idChezMeta, neSansMeta } from '../../web/lib/partage/formulaire-chez-meta';
import type { FlowRow } from '../flow/store.pg';
import {
  RAYON_DE_L_ECRAN, avertir, jugerModificationAutomation, lireChangementsAutomation, modifierAutomation, type AutomationRouteDeps,
} from '../http/automations';
import {
  changementAuOui, memeReglage as memeReglageAutomation, reglageApres, reglageDe, refusPorteeAttestee, type ReglageAutomation,
} from '../automation/reglage';
import { nomDuBloc } from '../workflow/aller-a';
import { antiRebondParDefaut, type AutomationTriggerKind } from '../automation/match';
import { coerceConfigAvantDate } from '../automation/avant-date';
import { coerceConfigRelance } from '../calendly/relance';
import { champFiche } from '../crm/champs-fiche';
import type { ActionDeLEspace } from '../agent/actions.pg';
import type { ConditionGroup } from '../workflow/conditions';
import type { WorkflowGraph } from '../workflow/graph';
import type { DateDuChamp } from '../automation/echeances';
import type { ComptesRelance, SeuilsRelance } from '../calendly/echeances-relance';
import { createHash } from 'node:crypto';
import { connecteurHttp, modifierSystemeHttp, patchSchema, type AgentSourcesRouteDeps } from '../http/agent-sources';
import { preparerPatchSource, verifierAdresseSource } from '../agent/source-configuration';
import { estOAuth, type AuthSource, type ConfigOAuth, type SourceVue, type StatutSource } from '../agent/sources';
import type { PgEmailAccountStore } from '../email/account-store.pg';
import type { PgEmailTemplateStore } from '../email/template-store.pg';
import type { EmailAccountResolver } from '../email/resolver';
import type { EmailTemplateInput } from '../email/types';
import type { MagasinScenariosApi } from '../workflow/scenarios-api';
import type { OffrePaiementRouteDeps } from '../http/offre-paiement';
import type { VueOffre } from '../offres/vue';
import { PLACES_OPTION_MAX, type DemandePlaces } from '../stripe/option-credit-whatsapp';
import { DEJA_EN_PRO, ISSUES_A_REPRENDRE, NOM_FORMULE, type ChangementJuge, type PeriodicitePro } from '../stripe/pro';
import { prixLisible, TARIFS_HT, type Devise } from '../../web/lib/partage/devises';
import type { StatutOption } from '../credit-whatsapp/options.pg';
import type { ApiKeyRow } from '../auth/api-key-store.pg';
import type { AutorisationListee, CreationsDeLApplication } from '../oauth/store.pg';
import { clientDeLAutorisation } from '../oauth/clients';
import { provenanceClient, type MarqueClient } from '../../web/lib/partage/provenance-client';
import { DROIT_RELAIS } from '../../web/lib/partage/droits-api';
import { recopierDocumentDonne, type DepsRecopie } from '../documents/recopie';
import type { AdresseParEspace } from '../agences/adresses';
import { waIdOfTarget } from '../crm/identity';
import {
  changerEtatMembre, changerRoleMembre, inviterMembre, lireInvitation, retirerMembre, type MembresDep, type UsersRouteDeps,
  REFUS_COMPTE_AGENCE,
} from '../http/users';

/**
 * LES ENVOIS AU OUI (lot 1 du CSM virtuel, B8, plan `docs/superpowers/plans/2026-11-26-csm-lot1-h-envois-au-oui.md`,
 * décisions de Julien du 2026-11-26). Une campagne ne part que sur le clic d'un admin dans la console : le code de
 * confirmation que Claude recopiait a disparu. Ces actions vivent dans le oui de mise en ligne (`mise-en-ligne.ts`), qui
 * garde ce qui a été montré, relit l'état au clic et reprend une exécution coupée ; ce module en porte le métier :
 *  - `campagne` : lancer (ou programmer à sa date) un brouillon, ou reprendre une campagne en pause, par `lancerCampagne`,
 *    le chemin du bouton « Lancer » de la console ;
 *  - `consentement_contacts` (B10, livraison 7g-4) : passer des contacts en opt-in ou en opt-out, par la MÊME écriture que
 *    l'action en masse de la liste des contacts (`basculerConsentementEnMasse`) : un STOP n'y est jamais levé, et chaque
 *    fiche qui passe en opt-out part, comme un STOP, aux outils branchés du client (décision Q2 de la 7g) ;
 *  - `modele` et `envoi_scenario` (livraison 2) : envoyer un modèle, ou faire partir un scénario, vers UNE personne, par le
 *    cycle de `POST /v1/sends`, sous une clé d'idempotence tirée du oui : une reprise ne renvoie rien ;
 *  - `poussee_optout` (B10, livraison 1c) : choisir l'appel de connecteur prévenu à chaque désabonnement, ou n'en prévenir
 *    aucun, par le MÊME réglage que l'écran des paramètres : brancher un appel fait partir des données de contact chez un
 *    tiers (la table de parité le marque « au clic ») ;
 *  - `effacement_messages` (B10, livraison 2b) : effacer les messages d'une conversation, par la MÊME écriture que le
 *    bouton « Effacer le contenu » de l'Inbox (`effacerMessages`) : rien ne les rattrape, et la fenêtre de 24 heures se
 *    ferme avec eux ;
 *  - `suppression_agent` (B10, livraison 3b) : supprimer un agent IA, par la MÊME écriture que le bouton de sa page
 *    (`remove`) : ses conversations, ses outils et sa connaissance partent avec lui ;
 *  - `renvoi_destinataire` (B10, livraison 5a) : renvoyer une campagne à UN destinataire en échec de variable de modèle,
 *    par la MÊME fonction que le bouton « Corriger + renvoyer » de la console (`renvoyerDestinataire`) : un message part.
 * 🔴 Une campagne et un effacement ne gardent aucune donnée de contact (0316) : des identifiants, l'état d'une
 * campagne, des compteurs. Un envoi à une personne garde, le temps du clic seulement, son numéro (ou sa fiche), les
 * valeurs de ses variables et le numéro masqué que le récapitulatif montre : ils s'effacent quand le oui se ferme
 * (`terminer`) et, pour un bouton expiré ou un clic trop ancien pour reprendre, au balayage horaire du worker
 * (`expurgerEchues`).
 */
/**
 * Le dépôt des webhooks entrants tel que le oui et les outils de Claude le lisent (B10, livraison 7a) : celui de l'écran
 * Webhooks, plus la campagne qui se nourrit d'un webhook et le scénario qu'il peut lancer.
 */
export type DepotWebhooksAuOui = WebhooksDep & Pick<PgWebhookStore, 'campagneRattachee' | 'scenarioBranchable'>;

export interface DepsEnvoisAuOui {
  /** Le câblage de la route des campagnes : les MÊMES objets que la console et `prepare_campaign`. */
  campagnes: DepsLancement & {
    repo: DepsLancement['repo'] & {
      /** L'état que montre le récapitulatif, relu en base ; `null` hors de l'espace. */
      etatPourConfirmation(tenantId: string, campaignId: string): Promise<EtatConfirme | null>;
      /** Le motif et l'échéance d'une pause ; `null` hors de l'espace. */
      pauseDe(tenantId: string, campaignId: string): Promise<{ motif: MotifDePause | null; jusqua: Date | null } | null>;
      /** Le renvoi relu (B10, livraison 5a) : la campagne et le destinataire, à la préparation, au clic et à la reprise. */
      lireRenvoi(tenantId: string, campaignId: string, recipientId: string): Promise<EtatRenvoi | null>;
      /** Le renvoi d'un destinataire (B10, livraison 5a), celui du bouton de la console. */
      resetRecipientForRetry(tenantId: string, campaignId: string, recipientId: string): Promise<RetryReset>;
    };
  };
  /**
   * Les heures d'ouverture de l'espace, par la lecture même du moteur (`horairesEffectifs`, celles du serveur quand
   * l'espace n'en a réglé aucune) : un brouillon aux heures ouvrées se refuse au clic quand elles n'ouvrent aucun jour,
   * comme `prepare_campaign` le refuse (relecture de la 9b). Le store entier (`PgTenantSettingsStore`, sa méthode lit `this`).
   */
  horaires: Pick<PgTenantSettingsStore, 'horairesEffectifs'>;
  /**
   * Le consentement en masse (B10, livraison 7g-4) : le MÊME dépôt que l'action en masse de la liste des contacts
   * (`PgContactStore`, passé entier : ses méthodes lisent `this`), pour la MÊME écriture que sa route
   * (`basculerConsentementEnMasse`, autorité `action_en_masse`) et la lecture du consentement des fiches montrées.
   */
  consentement: Pick<PgContactStore, 'applyEditsMany' | 'consentementsDesFiches'>;
  /**
   * La poussée des désabonnements (B10, livraison 1c) : l'appel de connecteur prévenu à chaque refus, que la console règle
   * dans ses paramètres (`GET` et `PATCH .../settings/poussee-optout`).
   */
  pousseeOptout: {
    /** Les appels de connecteur de l'espace, la MÊME liste que l'écran. */
    lister(tenantId: string): Promise<Array<{ id: string; label: string }>>;
    /** L'appel prévenu aujourd'hui, `null` si aucun. */
    actuelle(tenantId: string): Promise<string | null>;
    /** Le MÊME réglage que la route de la console (`setOptoutRequestId`). */
    choisir(tenantId: string, requestId: string | null): Promise<void>;
  };
  /**
   * L'effacement des messages d'une conversation (B10, livraison 2b) : le MÊME dépôt que le bouton « Effacer le contenu »
   * de l'Inbox (`PgInboxStore`, passé entier : ses méthodes lisent `this`).
   */
  effacementMessages: Pick<PgInboxStore, 'etatDesMessages' | 'effacerMessages'>;
  /**
   * La suppression d'un agent IA (B10, livraison 3b) : le MÊME dépôt que le bouton de sa page (`PgAgentStore`, passé
   * entier), et qui répond au client aujourd'hui (`PgSettingsStore`), que le récapitulatif dit.
   */
  suppressionAgent: {
    agents: { complet(tenantId: string, id: string): Promise<{ label: string } | null>; remove(tenantId: string, id: string): Promise<boolean> };
    reglages: { get(tenantId: string): Promise<{ repondeurAgentId: string | null }> };
  };
  /**
   * Les gestes payants de l'offre (B10, livraison 6a) : les MÊMES fonctions que la page Offre (`paiements`) et que l'onglet
   * de la ligne de crédit (`places`), et la vue de l'offre que lit `get_plan`, d'où viennent les quantités et les prix
   * montrés. Le payeur est l'administrateur qui clique, jamais la personne qui a préparé.
   */
  offre: {
    vue(tenantId: string): Promise<VueOffre>;
    /**
     * L'option Ligne de crédit vivante (ses places, son statut, sa fin programmée), `null` sans option : un pas ne se prépare
     * que là où l'onglet affiche ses boutons.
     */
    optionVivante(tenantId: string): Promise<{ places: number; statut: StatutOption; finPrevueLe: Date | null } | null>;
    paiements: Pick<OffrePaiementRouteDeps, 'sieges' | 'packsContacts' | 'resiliation' | 'demarrerPro'>;
    places(tenantId: string, demande: DemandePlaces, payeur: string): Promise<Issue<{ places: number }>>;
    /**
     * Passer d'une formule payée à l'autre (`changer_formule`, préparé par `subscribe_pro`) : `juger` ne fait que lire
     * (`jugerChangementDeFormule`), `changer` débite la carte ou programme la descente, par la porte de la page Offre
     * (`ouvrirPro`), au nom de l'administrateur qui clique.
     */
    formule: {
      juger(tenantId: string, vers: FormulePayee, periodicite: PeriodicitePro): Promise<Issue<ChangementJuge>>;
      changer(tenantId: string, vers: FormulePayee, periodicite: PeriodicitePro, payeur: string): Promise<Issue<{ descenteLe?: string }>>;
    };
  };
  /**
   * L'équipe (B10, livraison 6c) : le MÊME dépôt que Compte & équipe (`PgUserStore`, passé entier : ses méthodes lisent
   * `this`), et le MÊME lien et le MÊME e-mail d'invitation que la route (`invitationDeLaConsole`, `src/index.ts`).
   */
  equipe: {
    users: Pick<MembresDep, 'list' | 'createPending' | 'getById' | 'getTenantName' | 'setRole' | 'setDisabled' | 'deleteUser'> & {
      roleDInvitation(tenantId: string, role: string): Promise<string>;
    };
    invitation: Pick<UsersRouteDeps, 'createInviteToken' | 'sendEmail' | 'consoleDe' | 'signatureDe' | 'placeDuJour'>;
  };
  /**
   * Les gestes du numéro (B10, livraison 6d) : les MÊMES fonctions que l'Accueil (`depsEmbeddedSignup`, `src/index.ts`),
   * le MÊME verrou de la déconnexion, et le numéro de l'espace tel que la console le lit, son état délié compris.
   */
  numero: Omit<DepsGestesNumero, 'audit'> & {
    numeroDeLEspace(tenantId: string): Promise<{ id: string; displayPhoneNumber: string | null; delieLe: string | null; coexistenceCoupeeLe?: string } | null>;
  };
  /**
   * Les webhooks entrants (B10, livraison 7a) : le MÊME dépôt que l'écran Webhooks (`PgWebhookStore`, passé entier : ses
   * méthodes lisent `this`) et la MÊME base des adresses, pour les MÊMES gestes (`modifierWebhook`, `supprimerWebhook`,
   * `retirerSecretWebhook`).
   */
  webhooks: { depot: DepotWebhooksAuOui; baseUrl: AdresseParEspace };
  /**
   * L'e-mail (B10, livraison 7b) : les MÊMES dépôts que les écrans E-mail SMTP et Modèles (passés entiers : leurs méthodes
   * lisent `this`), le MÊME résolveur (son cache s'invalide), pour les MÊMES gestes (`supprimerBoite`,
   * `modifierModeleEmail`, `supprimerModeleEmail`).
   */
  email: {
    comptes: Pick<PgEmailAccountStore, 'getById' | 'getDecrypted' | 'softDelete' | 'scenariosQuiEnvoient'>;
    modeles: Pick<PgEmailTemplateStore, 'getById' | 'update' | 'softDelete' | 'scenariosQuiEnvoient'>;
    resolver: Pick<EmailAccountResolver, 'invalidate'>;
    /** La MÊME révocation que la route : une boîte Gmail supprimée au oui ne coupe pas un compte encore utilisé ailleurs. */
    revocationGmail: RevocationGmail;
  };
  /**
   * Les formulaires WhatsApp (B10, livraison 7c) : le MÊME dépôt que l'écran Formulaires (passé entier : ses méthodes
   * lisent `this`), le MÊME client Meta par espace et la MÊME vérification de l'agent de Meta, pour les MÊMES gestes
   * (`publierFormulaire`, `supprimerFormulaire`).
   */
  formulaires: {
    flows: Pick<FlowsDep, 'getById' | 'belongsTo' | 'markPublished' | 'remove'> & {
      scenariosQuiEnvoient(tenantId: string, flowId: string): Promise<string[]>;
    };
    meta: FlowRouteDeps['meta'];
    messagesInteractifsDuFormulaire: FlowRouteDeps['messagesInteractifsDuFormulaire'];
  };
  /**
   * Les automations (B10, livraison 7d) : les MÊMES dépendances que l'écran Automation (`AutomationRouteDeps`, son dépôt
   * passé entier : ses méthodes lisent `this`), pour les MÊMES contrôles et la MÊME écriture (`jugerModificationAutomation`,
   * `modifierAutomation`) ; le scénario lancé (son nom, son graphe publié, vide s'il ne l'a jamais été) et les champs de
   * l'espace, pour nommer une date, par les MÊMES dépôts que le Builder et la fiche ; les défauts de l'instance que le moteur
   * applique (l'anti-rebond, le plafond horaire).
   */
  automations: {
    route: AutomationRouteDeps;
    scenario(tenantId: string, id: string): Promise<{ nom: string; graphe: WorkflowGraph } | null>;
    champs(tenantId: string): Promise<Array<{ key: string; label: string }>>;
    antiRebondParDefautS: number;
    plafondParHeure: number;
    /**
     * Les dates du champ d'une automation « avant ou après une date » à partir de `borneBasse`, avec ce qui a déjà tiré pour
     * chacune (`PgAutomationStore.contactsDusPourDate`, `ECHEANCES_MAX` au plus) : la page du oui dit les échéances que le
     * clic déplace (pilote Calendly du CSM, lot B).
     */
    datesDuChamp(tenantId: string, automationId: string, fieldKey: string, borneBasse: string): Promise<DateDuChamp[]>;
    /** Le fuseau de l'espace : une date sans fuseau est une heure murale, elle n'est un instant que là-dedans. */
    fuseau(tenantId: string): Promise<string>;
    /** La tolérance des rappels de date (`AUTOMATION_DATE_TOLERANCE_MINUTES`) : celle du balayage. */
    toleranceMinutes: number;
    /**
     * Ce que deviennent les invitations d'un bloc encore sans décision de relance, pour des seuils
     * (`PgRelancesCalendlyStore.compterRelances`, compté en base sans plafond) : la page du oui d'une relance Calendly dit
     * ce que le clic leur fait (pilote Calendly du CSM, lot C).
     */
    compterRelances(
      tenantId: string, automationId: string, bloc: { invitationWorkflowId: string; invitationNodeId: string }, seuils: SeuilsRelance,
    ): Promise<ComptesRelance>;
  };
  /**
   * La suppression d'un scénario fait dans la console (B10, livraison 7g-6) : le MÊME câblage que les routes de l'éditeur
   * (`depsEditeurScenarios`, son dépôt passé entier : ses méthodes lisent `this`), pour les MÊMES refus et la MÊME
   * suppression (`refusDeSuppression`, `supprimerScenarioDeLaConsole`) ; et, par le dépôt du Builder, ce que la suppression
   * coupe sans être refusée (`attaches`), que la page dit et que la garde porte.
   */
  suppressionScenario: {
    route: Pick<WorkflowRouteDeps, 'scenarios' | 'publicites'>;
    attaches: Pick<PgWorkflowStore, 'attaches'>;
  };
  /**
   * La suppression d'une bulle (B10, livraison 7e-2) : la MÊME gestion que l'écran Widgets et ses outils
   * (`gestionDesWidgetsEnBase`), pour la liste relue et la MÊME suppression (`supprimerWidget`).
   */
  widgets: Pick<DepsGestionWidgets, 'widgets'>;
  /**
   * La chaîne WhatsApp (lot 7 du CSM, livraison 7.11) : la MÊME publication que le menu Chaîne et ses outils
   * (`depsChannelsMe`), pour le relevé (`preparer`, le texte final) et la publication (`publier`, avec l'unicité du oui) ;
   * le nom du scénario d'un bouton, que le récapitulatif montre.
   */
  chaine: {
    publication: Pick<PublicationChannelsMe, 'preparer' | 'dejaParu' | 'publier'>;
    nomDuScenario(tenantId: string, workflowId: string): Promise<string | null>;
  };
  /**
   * Les révocations du compte (B10, livraison 6b) : les MÊMES dépôts que les pages Clés d'API et Applications autorisées
   * (`PgApiKeyStore`, `PgOauthStore`, passés entiers : leurs méthodes lisent `this`), et le MÊME journal.
   */
  revocations: {
    cles: { listByTenant(tenantId: string): Promise<ApiKeyRow[]>; revoke(tenantId: string, id: string): Promise<boolean> };
    autorisations: {
      lister(tenantId: string): Promise<AutorisationListee[]>;
      revoquer(tenantId: string, id: string): Promise<CreationsDeLApplication | null>;
    };
  };
  /**
   * La publication de l'agent de Meta (lot 7 du CSM virtuel, livraison 7.5) : la MÊME façade que l'onglet Outils
   * (`publicationMba`, son verrou compris), et les outils de l'onglet tels que la console les liste (`listerOutilsMba`), d'où
   * viennent leur titre et leur risque.
   */
  agentMeta: {
    publication: PublicationMba;
    outils(tenantId: string): Promise<ReadonlyArray<Pick<OutilMbaVue, 'name' | 'title' | 'risque'>>>;
  };
  /**
   * Les systèmes connectés des agents (lot « parité du lot 1 », point 6) : le MÊME magasin que la page Connecteurs API et
   * `update_connector_system` (`PgSourceStore`, passé entier : ses méthodes lisent `this`), pour la MÊME écriture
   * (`modifierSystemeHttp`) ; et les agents qui s'en servent, que la page nomme (`consommateursActifs`).
   */
  connecteurs: {
    sources: AgentSourcesRouteDeps['sources'];
    /** Le nom de chaque consommateur d'un outil ACTIF du système (le prédicat de `outilsActifs`) : un agent IA, ou `mba`. */
    consommateurs(tenantId: string, sourceId: string): Promise<string[]>;
    /**
     * Les appels enregistrés de l'espace, chacun avec les scénarios dont un bloc Appel API le lance (`PgRequeteStore`, passé
     * entier : la MÊME lecture que la ligne d'un système sur la page Connecteurs API, relecture de P3).
     */
    requetes: { lister(tenantId: string): Promise<ReadonlyArray<{ id: string; sourceId: string; scenarios: string[] }>> };
    /** L'appel prévenu à chaque désabonnement (le réglage de la poussée), `null` si aucun. */
    appelOptout(tenantId: string): Promise<string | null>;
  };
  /** Les envois à une personne (livraison 2) : le cycle de `POST /v1/sends`, ses MÊMES dépendances que l'API. */
  individuels: {
    /**
     * La cible jugée sans rien écrire (`jugerCible`) : à la préparation et au clic. `documentHorsCorps` : la personne
     * reçoit un PDF recopié à la préparation (le modèle doit avoir un en-tête Document, et un modèle marqué peut partir).
     * 🔴 Le câblage la TRANSMET (`tests/lib-adresse-privee.test.ts`) : une flèche qui l'oublierait compilerait.
     */
    jugerCible(tenantId: string, corps: unknown, options: { documentHorsCorps: boolean }): Promise<CibleJugee>;
    /**
     * Le cycle de `POST /v1/sends`, sans compteur : un envoi parti sur le clic d'un admin est un envoi de la console.
     * `documentRecopie` : le code `doc_…` du PDF recopié à la préparation (`OptionsEnvoiPublic.documentRecopie`), ou
     * null. 🔴 Transmis par le câblage, comme l'option de `jugerCible`.
     */
    envoyer(tenantId: string, corps: unknown, options: { documentRecopie: string | null }): Promise<ResultatEnvoiPublic>;
    /**
     * Le PDF propre à la personne (`document_url` de `send_template_to_contact`, lot C du plan du 2026-12-18) : la MÊME
     * recopie que `POST /v1/sends` (le téléchargement gardé, 5 Mo au plus, rangé pour ce numéro) et ses places de
     * téléchargement. Faite à la PRÉPARATION, pendant que l'adresse signée vaut encore : le oui ne garde que le code.
     */
    documents: { recopie: DepsRecopie; places: { prendre(): (() => void) | null } };
    /** Les fiches vivantes de l'espace (`PgContactStore`, passé entier : ses méthodes lisent `this`). */
    contacts: Pick<PgContactStore, 'getById' | 'findByPhone'>;
    /** Un scénario du Builder par son identifiant ou son code `scn_` (`PgWorkflowStore`, passé entier). */
    scenarios: Pick<MagasinScenariosApi, 'lireParApi'>;
  };
}

/** La personne d'un envoi, telle que l'outil l'a désignée : son numéro, ou sa fiche. */
export type PersonneDEnvoi = { telephone: string } | { contact: string };

/**
 * Le PDF propre à la personne d'un envoi de modèle (lot C du plan du 2026-12-18). À la préparation, son adresse (`url`,
 * signée et courte) et le nom qu'il porte ; ensuite, et pour toujours, son seul code `doc_…` et son nom : l'adresse ne
 * s'écrit nulle part, et un clic du lendemain ne relit jamais un lien expiré.
 */
export type DocumentDeLaPersonne = { url: string; nom?: string } | DocumentRecopie;
/** Le PDF déjà recopié : ce que le oui garde, et ce que le clic envoie. */
export interface DocumentRecopie { code: string; nom: string }

/**
 * Ce qu'un envoi à une personne demande : `valeurs`, les variables du corps dans l'ordre ; `declarePar`, la personne qui a
 * préparé, au nom de qui l'accord du destinataire est déclaré (décision de Julien du 2026-10-25) ; `document`, le PDF
 * propre à la personne, pour un modèle à en-tête Document.
 */
type DemandeIndividuelle =
  | ({ type: 'modele'; modele: string; langue: string; valeurs: string[]; declarePar: string; document?: DocumentDeLaPersonne } & PersonneDEnvoi)
  | ({ type: 'envoi_scenario'; scenario: string; valeurs: string[]; declarePar: string } & PersonneDEnvoi);

/**
 * Ce qui en est gardé. `scenario` : l'identifiant du scénario, `code` : son code `scn_`, que l'envoi vise. 🔴 `telephone`,
 * `valeurs` et `destinataire` (le numéro masqué montré) s'effacent quand le oui se ferme ou expire : une ligne effacée
 * ne les porte plus (`ACTIONS_SANS_CONTACT`, `store.pg.ts`).
 */
type EnvoiIndividuelGarde =
  | ({
    type: 'modele'; nom: string; modele: string; langue: string; categorie: CampaignCategory; valeurs: string[]; declarePar: string;
    destinataire: string; document?: DocumentRecopie;
  } & PersonneDEnvoi)
  | ({ type: 'envoi_scenario'; nom: string; scenario: string; code: string; categorie: CampaignCategory; valeurs: string[]; declarePar: string; destinataire: string } & PersonneDEnvoi);

/**
 * Ce qu'une exécution sait de son oui : son identifiant, que la trace d'une écriture cite, la clé d'idempotence d'un envoi
 * à une personne, et l'heure du clic.
 */
export interface ContexteExecution {
  miseEnLigne: string;
  /** `oui:<id>:<rang>` : la même à chaque reprise. */
  cle: string;
  /** ISO 8601. */
  accepteeLe: string;
  maintenant: number;
  /**
   * Repousse le bail de l'exécution au milieu d'une action longue (lot 7 du CSM, livraison 7.5 : la publication de l'agent
   * de Meta, geste par geste, pour la durée de son verrou). `bailS` : la durée, celle d'une action par défaut
   * (`BAIL_EXECUTION_S`). `false` : le bail est perdu, une autre exécution a pu reprendre ; l'action s'arrête.
   */
  prolonger(bailS?: number): Promise<boolean>;
}

/**
 * 🔴 La clé d'idempotence d'un envoi vit 24 heures (`DUREE_CLE_IDEMPOTENCE_MS`) : au-delà, une reprise pourrait envoyer une
 * seconde fois. Un envoi à une personne ne se reprend donc plus 23 heures après le clic.
 */
export const DELAI_DE_REPRISE_INDIVIDUELLE_MS = DUREE_CLE_IDEMPOTENCE_MS - 60 * 60 * 1000;

/** Le récapitulatif d'un envoi à une personne une fois effacé : seul le résultat reste. */
export const RECAPITULATIF_EFFACE = 'Le détail de cette action (la personne visée, ses valeurs) a été effacé.';

/** Une action que cette version ne connaît pas (écrite par une image plus récente, relue après un retour arrière). */
export const ACTION_INCONNUE = 'cette action n’est pas connue de cette version du serveur : rien n’a été fait.';

/** Ce que l'outil demande. */
export type DemandeEnvoi =
  | { type: 'campagne'; campagne: string }
  /** Le consentement posé sur des fiches désignées par leur identifiant (B10, livraison 7g-4). */
  | { type: 'consentement_contacts'; contacts: string[]; accord: ConsentementEnMasse }
  /** `requete` : l'appel de connecteur à prévenir, `null` pour n'en prévenir aucun. */
  | { type: 'poussee_optout'; requete: string | null }
  | { type: 'effacement_messages'; conversation: string }
  | { type: 'suppression_agent'; agent: string }
  /** `destinataireId`, pas `destinataire` : la purge des envois à une personne retire cette clé-là de toutes les actions. */
  | { type: 'renvoi_destinataire'; campagne: string; destinataireId: string }
  /** Un pas d'une quantité de l'offre (B10, livraison 6a) : `depuis`, ce que la vue disait à la préparation, `cible` à un près. */
  | { type: 'quantite_offre'; objet: ObjetQuantite; depuis: number; cible: number }
  | { type: 'resiliation_pro'; resilier: boolean }
  | { type: 'demarrer_pro' }
  /** Passer de Solo à Pro (débité au clic) ou de Pro à Solo (à l'échéance) ; `periodicite` : celle de l'abonnement en cours. */
  | { type: 'changer_formule'; vers: FormulePayee; periodicite: PeriodicitePro }
  /** Une clé d'API, ou une application autorisée et ce qu'elle a créé, révoquées (B10, livraison 6b). */
  | { type: 'revocation_cle'; cle: string }
  /** `courante` : c'est la connexion par laquelle Claude prépare le bouton, ce que sait l'outil (la personne connectée). */
  | { type: 'revocation_application'; autorisation: string; courante: boolean }
  /**
   * L'équipe (B10, livraison 6c) : ce qui DONNE accès à l'espace (inviter, nommer administrateur, réactiver un compte) et
   * ce qui ne se défait pas (retirer un membre).
   */
  | { type: 'invitation_membre'; email: string; role: string; nom: string }
  | { type: 'promotion_admin'; membre: string }
  | { type: 'reactivation_membre'; membre: string }
  | { type: 'retrait_membre'; membre: string }
  /** Le numéro de l'espace (B10, livraison 6d) : le délier, le relier, le déconnecter pour de bon. */
  | { type: 'delier_numero' }
  | { type: 'relier_numero' }
  | { type: 'deconnexion_numero' }
  /**
   * Les webhooks entrants (B10, livraison 7a) : un changement d'un webhook qui ENVOIE (`changementAuOui`), sa suppression,
   * le retrait de son secret. `changements` : le corps partiel, tel que l'écran l'envoie à `modifierWebhook`.
   */
  | { type: 'configuration_webhook'; webhook: string; changements: Record<string, unknown> }
  | { type: 'suppression_webhook'; webhook: string }
  | { type: 'retrait_secret_webhook'; webhook: string }
  /**
   * L'e-mail (B10, livraison 7b) : supprimer une boîte d'envoi (son mot de passe est perdu), modifier ou supprimer un modèle
   * qu'un scénario publié envoie. `changements` : le corps partiel, tel que l'écran l'envoie à `modifierModeleEmail`.
   */
  | { type: 'suppression_boite_email'; boite: string }
  | { type: 'modification_modele_email'; modele: string; changements: Record<string, unknown> }
  | { type: 'suppression_modele_email'; modele: string }
  | { type: 'publication_formulaire'; formulaire: string }
  | { type: 'retrait_formulaire'; formulaire: string }
  /**
   * Les automations (B10, livraison 7d) : allumer une automation, ou changer une automation qui reste allumée, son nom mis
   * à part (`changementAuOui`). `changements` : le corps partiel, sous les noms de la route de l'écran.
   */
  | { type: 'configuration_automation'; automation: string; changements: Record<string, unknown> }
  /**
   * L'adresse d'un système connecté qui change, ou celle de son jeton (lot « parité du lot 1 », point 6) : le changement
   * ENTIER, sous les noms de la route (`patchSchema`), que le clic écrit tel quel.
   */
  | { type: 'configuration_connecteur'; systeme: string; changements: Record<string, unknown> }
  /**
   * Supprimer un scénario fait dans la console (B10, livraison 7g-6) : ses parcours en cours s'arrêtent, ses versions et
   * ses statistiques partent avec lui, et ce qui le visait encore ne le lance plus. `scenario` : son identifiant.
   * `enCoursMontre` : le nombre de contacts en cours que la page a montré, que le clic relit (jamais donné par l'outil).
   */
  | { type: 'suppression_scenario'; scenario: string; enCoursMontre?: number }
  /**
   * Supprimer une bulle (B10, livraison 7e-2) : son script, posé sur le site du client, cesse de répondre, et une nouvelle
   * bulle aurait un autre code, à reposer.
   */
  | { type: 'suppression_widget'; widget: string }
  /**
   * Publier un post sur la chaîne WhatsApp (lot 7 du CSM, livraison 7.11, décision de Julien du 2026-12-08) : il part à
   * TOUS les abonnés, sans retour possible. `media` : une image en https publique ; `lien` : le lien de son bouton.
   */
  | { type: 'publication_chaine'; texte: string; media: string | null; lien: string | null }
  /**
   * Envoyer chez Meta les outils de l'agent de Meta (lot 7 du CSM virtuel, livraison 7.5), comme « Envoyer à Meta » de
   * l'onglet Outils : ce qui part est le plan que la page a montré, jamais davantage.
   */
  | { type: 'publication_mba' }
  | DemandeIndividuelle;

/** Ce qui est gardé, montré, et ce qui partira tel quel. */
export type EnvoiGarde =
  /**
   * `motif` : celui de la pause d'une reprise (`null` pour un brouillon) ; il est montré, gardé, et relu à l'exécution.
   * `jusqua` : son échéance, en ISO (`null` sans échéance, et pour un brouillon), montrée et gardée (relecture de la 9b).
   * `tiers` : ce que le scénario d'une campagne de scénario fait partir hors de WhatsApp (`ceQuiPart`, B10, livraison 9c),
   * vide pour une campagne de modèle ; montré, et relu au clic avec le reste (un appel ou un modèle d'e-mail changé depuis
   * le bouton rend le clic caduc).
   */
  | {
    type: 'campagne'; campagne: string; nom: string; reprise: boolean; etat: EtatConfirme; motif: MotifDePause | null; jusqua: string | null;
    tiers: string[];
  }
  /**
   * Le consentement en masse (B10, livraison 7g-4). `contacts` : les fiches VIVANTES de la cible, figées à la préparation et
   * triées ; `changent`, `stopsGardes` et `deja` : ce que l'écriture fera de chacune, compté par la règle
   * (`issueDeLaTransition`, autorité `action_en_masse`) ; `etat` : l'empreinte du consentement de chacune, qui rend le clic
   * caduc dès que l'une a changé (un STOP, un accord), même à nombres égaux ; `attendu` : l'empreinte de l'état que
   * l'écriture leur laissera, sur laquelle une reprise dit « déjà fait » ; `appelId` et `appel` : l'appel de connecteur
   * prévenu de chaque désabonnement et son libellé, montré (`null` : aucun, ou un accord, que rien n'annonce), comme
   * `poussee_optout` : un autre appel du même libellé rend aussi le clic caduc. 🔴 Aucune donnée de contact (0316) : des
   * identifiants, des nombres, deux empreintes.
   */
  | {
    type: 'consentement_contacts'; contacts: string[]; accord: ConsentementEnMasse; nom: string;
    changent: number; stopsGardes: number; deja: number; etat: string; attendu: string; appelId: string | null; appel: string | null;
  }
  /**
   * `actuelle` : l'appel prévenu au moment de la préparation, et `nomActuel` son libellé ; ils entrent dans l'empreinte, et
   * le clic refuse si le réglage a changé.
   */
  | { type: 'poussee_optout'; requete: string | null; nom: string; actuelle: string | null; nomActuel: string | null }
  /**
   * `messages` (le nombre montré) et `dernier` (l'identifiant du plus récent) : ils entrent dans l'empreinte, et le clic
   * comme une reprise refusent si la conversation a reçu ou perdu un message depuis (l'admin n'efface que ce qu'on lui a
   * annoncé, et le même nombre peut être fait d'autres messages).
   */
  | { type: 'effacement_messages'; conversation: string; messages: number; dernier: string | null; nom: string }
  /**
   * `label` : le nom montré, relu au clic (renommé depuis, le clic est refusé) ; `repondeur` : il répond au client
   * aujourd'hui, ce que le récapitulatif dit (la clé étrangère lui retire ce rôle, ses messages vont à l'équipe).
   */
  | { type: 'suppression_agent'; agent: string; label: string; nom: string; repondeur: boolean }
  /**
   * 🔴 Aucune donnée de contact (0316) : des identifiants, le nom de la campagne, son modèle et l'erreur de Meta montrée. Elle
   * entre dans l'empreinte : un destinataire repris ou à nouveau en échec depuis rend le clic caduc.
   */
  | { type: 'renvoi_destinataire'; campagne: string; destinataireId: string; nom: string; modele: string | null; erreur: string | null }
  /**
   * `prixHtCentimes` et `periodicite` : le prix d'une unité, montré ; `paiementAOuvrir` : le premier pack d'un Business, qui
   * ouvre la page de paiement de Stripe au lieu de débiter une carte. Ils entrent dans l'empreinte : un prix ou une quantité
   * changés depuis rendent le clic caduc. `devise`, comme plus bas : celle de l'espace, dite seulement hors de l'euro (un
   * bouton préparé avant les devises garde ainsi la même empreinte).
   */
  | { type: 'quantite_offre'; objet: ObjetQuantite; depuis: number; cible: number; nom: string; prixHtCentimes: number; periodicite: 'mois' | 'an'; paiementAOuvrir: boolean; devise?: Devise }
  /**
   * `finLe` : la fin que la résiliation pose (celle de l'essai qui court, sinon la prochaine échéance), ou celle que
   * l'annulation retire ; `enEssai` et `numero` (le numéro fourni rendu, ou facturé seul) : ce que la confirmation de la
   * console dit aussi. Ils entrent dans l'empreinte.
   */
  | { type: 'resiliation_pro'; resilier: boolean; nom: string; finLe: string | null; enEssai: boolean; numero: SuiteDuNumero; formule?: 'solo'; devise?: Devise }
  /** `prixHtCentimes` : le prix de la formule pour sa période, dit avant le prélèvement comme dans la console (`null` : inconnu). */
  | { type: 'demarrer_pro'; nom: string; essaiFinLe: string; prixHtCentimes: number | null; periodicite: 'mois' | 'an'; devise?: Devise }
  /**
   * `prixHtCentimes` : le prix de la formule visée, relu chez Stripe ; `finLe` : la fin de la période payée, où s'arrête le
   * prorata de la montée et où la descente se fait ; `reprise` : la résiliation que la montée retire ; `numero` : ce que devient
   * le numéro fourni après une descente. Tout entre dans l'empreinte : un tarif, une échéance ou une résiliation changés depuis
   * rendent le clic caduc.
   */
  | {
    type: 'changer_formule'; vers: FormulePayee; periodicite: PeriodicitePro; nom: string; prixHtCentimes: number; finLe: string | null;
    reprise: boolean; numero: SuiteDuNumero; devise?: Devise;
  }
  /**
   * `cleNom` : le nom de la clé, montré ; `application` : l'application connectée qui l'a créée, s'il y en a une, avec la
   * marque de son nom (un nom déclaré se dit « non vérifié ») ; `aServi` : elle a déjà été appelée ; `relais` : c'est la
   * clé que la publication de l'agent de Meta pose chez Meta. Ils entrent dans l'empreinte, et rien de ce qui bouge tout
   * seul n'y entre : la date du dernier appel, réécrite à chaque appel, rendrait caduc le clic sur toute clé qui sert.
   */
  | {
    type: 'revocation_cle'; cle: string; nom: string; cleNom: string;
    application: { nom: string; marque: MarqueClient; hote: string | null } | null; aServi: boolean; relais: boolean;
  }
  /**
   * `client`, `marque` et `hote` : l'application et la provenance de son nom ; `connectee` : son accès vit encore ;
   * `courante` : c'est la connexion de Claude ; `cles` et `adresses` : ce qu'elle a créé et que la révocation coupe avec
   * elle, NOMMÉ comme dans la boîte de la console (les clés par leur nom, les adresses par leur hôte, jamais l'adresse
   * entière, qui peut porter un secret). Ils entrent dans l'empreinte : une clé révoquée et une autre créée depuis rendent
   * le clic caduc. Ni l'adresse ni le nom de la personne qui l'a autorisée ne sont gardés.
   */
  | {
    type: 'revocation_application'; autorisation: string; nom: string; client: string; marque: MarqueClient; hote: string | null;
    connectee: boolean; courante: boolean; cles: Array<{ id: string; nom: string }>; adresses: Array<{ id: string; hote: string }>;
  }
  /**
   * `destinataire` : l'adresse invitée et le nom saisi, montrés ; une donnée personnelle, effacée de la mise en ligne quand
   * elle se ferme ou expire, comme le destinataire d'un envoi à une personne (`PORTE_UN_CONTACT`). `role` : le rôle demandé ;
   * `roleEffectif` : celui que l'invitation donnera (en formule Pro, tout membre est administrateur).
   */
  | { type: 'invitation_membre'; nom: string; destinataire: { email: string; nom: string }; role: string; roleEffectif: string }
  | ({ type: 'promotion_admin' } & GardeMembre)
  | ({ type: 'reactivation_membre' } & GardeMembre)
  | ({ type: 'retrait_membre' } & GardeMembre)
  /**
   * Le numéro délié ou relié (B10, livraison 6d) : `phoneNumberId`, celui que le geste vise, relu à l'exécution (une
   * reprise ne touche jamais un autre numéro) ; `destinataire`, le numéro affiché, montré, effacé à la fermeture.
   */
  | { type: 'delier_numero'; nom: string; phoneNumberId: string; destinataire: string | null }
  | { type: 'relier_numero'; nom: string; phoneNumberId: string; destinataire: string | null }
  /**
   * Le numéro déconnecté (B10, livraison 6d) : ce que la confirmation de l'Accueil montre (`bilanDeconnexion`).
   * `phoneNumberId` et `rattacheLe` désignent le numéro montré, relus SOUS le verrou à l'exécution. 🔴 Ce qui bouge à
   * chaque contact qui écrit n'entre pas dans
   * l'empreinte (le nombre de conversations, la liste de l'agent de Meta), qui rendrait caduc tout clic sur un espace
   * vivant : seul compte qu'il y ait des conversations, et celles qui arrivent pendant le geste sont effacées avec les
   * autres. Ce qui bouge rarement (les campagnes à arrêter, l'état de l'autorisation chez Meta) y entre : changé, le clic
   * est refusé, le sens sûr.
   */
  | {
    type: 'deconnexion_numero'; nom: string; phoneNumberId: string; rattacheLe: string; destinataire: string | null; partage: boolean;
    jeton: 'propre' | 'global' | 'invalide'; numeroFourni: boolean; desConversations: boolean; campagnesArretees: number; mbaAllume: boolean;
  }
  /**
   * Un webhook entrant changé (B10, livraison 7a). `reglage` : l'état complet que le changement donne, montré et relu à
   * l'exécution ; `scenarioNom` et `publie` (le scénario lancé), `campagne` (celle qui s'en nourrit) et `secret` (un secret
   * le garde) : ce que chaque appel fera, et qui peut le faire ; `branchement` et `allumage` choisissent le bouton.
   * 🔴 Rien de ce qui bouge à chaque appel n'y entre (le dernier contenu reçu, sa date, le compte des fiches créées), qui
   * rendrait caduc tout clic sur un webhook vivant.
   */
  | {
    type: 'configuration_webhook'; nom: string; webhook: string; webhookNom: string; changements: Record<string, unknown>;
    reglage: WebhookInput; scenarioNom: string | null; publie: boolean; campagne: string | null; secret: boolean;
    branchement: boolean; allumage: boolean; change: string[];
  }
  /** Un webhook entrant supprimé : son nom, relu à l'exécution, et le scénario que ses appels lançaient. */
  | { type: 'suppression_webhook'; nom: string; webhook: string; webhookNom: string; scenarioNom: string | null }
  /** Le secret d'un webhook retiré : ce que son adresse, seule, permettra (lancer un scénario, nourrir une campagne). */
  | {
    type: 'retrait_secret_webhook'; nom: string; webhook: string; webhookNom: string; scenarioNom: string | null; campagne: string | null;
    actif: boolean;
  }
  /** Une boîte d'envoi supprimée : son libellé et son adresse, relus à l'exécution, et les scénarios qui l'utilisent. */
  | { type: 'suppression_boite_email'; nom: string; boite: string; boiteNom: string; adresse: string; scenarios: string[] }
  /**
   * Un modèle d'e-mail modifié : `avant` et `apres`, son contenu COMPLET avant et après le changement (la page montre ce qui
   * passe de l'un à l'autre, `apres` s'écrit tel quel) ; les scénarios qui l'envoient. Tout entre dans l'empreinte : un
   * modèle changé depuis dans la console rend le clic caduc.
   */
  | {
    type: 'modification_modele_email'; nom: string; modele: string; changements: Record<string, unknown>;
    avant: EmailTemplateInput; apres: EmailTemplateInput; scenarios: string[];
  }
  | { type: 'suppression_modele_email'; nom: string; modele: string; modeleNom: string; scenarios: string[] }
  /**
   * Un formulaire publié (B10, livraison 7c) : ses écrans tels que le contact les remplira (la lecture de Claude, une image
   * par sa seule présence), son bouton final, l'empreinte de son contenu entier (les images comprises, que la page ne
   * montre pas) et les scénarios qui l'envoient. Tout entre dans l'empreinte : un formulaire changé depuis dans la console
   * rend le clic caduc.
   */
  | {
    type: 'publication_formulaire'; nom: string; formulaire: string; formulaireNom: string; ecrans: EcranLisible[];
    cta: string | null; contenu: string; scenarios: string[];
    /**
     * Un formulaire écrit en JSON ou dans WhatsApp Manager (lot « parité du lot 1 », point 5) : son contenu ne vit que chez
     * Meta, et la page le montre tel qu'elle l'y a lu ; `contenu` est alors l'empreinte de ce JSON et de son rangement.
     */
    json?: FormulaireJsonLu;
  }
  /** Un formulaire publié retiré (Meta le déprécie), et les scénarios qui l'envoient. */
  | {
    type: 'retrait_formulaire'; nom: string; formulaire: string; formulaireNom: string; scenarios: string[];
    /** Né sans WhatsApp puis ajouté : le clic le déprécie aussi chez Meta. Absent pour tout autre. */
    ajouteAWhatsapp?: true;
  }
  /**
   * Une automation allumée, ou changée en restant allumée (B10, livraison 7d) : le réglage JUGÉ entier (`reglage`, ce que le
   * clic écrit) ; ce que la page en dit (le déclencheur en mots, le scénario lancé, l'anti-rebond et le plafond que le
   * moteur appliquera, l'attestation marketing, l'avertissement de fenêtre de l'écran) ; et ce que Claude ne règle pas, relu
   * (le bloc de départ, les conditions). Tout entre dans l'empreinte : une automation changée depuis rend le clic caduc.
   */
  | {
    type: 'configuration_automation'; nom: string; automation: string; automationNom: string; changements: Record<string, unknown>;
    reglage: ReglageAutomation; allumage: boolean; change: string[]; declencheur: string; scenarioNom: string; publie: boolean;
    startNodeId: string | null; depart: string | null; conditionGroup: ConditionGroup | null;
    antiRebond: { secondes: number; parDefaut: boolean } | null;
    plafondParHeure: number; attestation: { email: string | null; le: string } | null; avertissement: string | null;
    /** Le réglage d'où part le changement, sans le nom (pilote Calendly du CSM, lot B) : voir `releverConfigurationAutomation`. */
    reglageDeDepart: Omit<ReglageAutomation, 'name'>;
  }
  /**
   * L'adresse d'un système connecté qui change (lot « parité du lot 1 », point 6) : 🔴 ce que la page montre, et que le clic
   * relit : les deux adresses où partent la clé (ou le jeton, ou le secret) et les données qu'il reçoit, l'ancienne et la
   * nouvelle de chacune ; ce qui change d'autre ; et tout ce qui l'appelle (les agents dont un outil actif l'appelle, les
   * scénarios dont un bloc Appel API lance un de ses appels, la poussée des désabonnements). Un usage ajouté entre la page
   * et le clic rend le clic caduc.
   */
  | {
    type: 'configuration_connecteur'; nom: string; systeme: string; systemeNom: string; changements: Record<string, unknown>;
    cle: boolean; statutAvant: StatutSource; apres: ConfigConnecteurMontree;
    adresse: { avant: string; apres: string }; jeton: { avant: string | null; apres: string | null };
    change: string[]; outilsActifs: number; consommateurs: string[]; scenarios: string[]; pousseeOptout: boolean;
  }
  /**
   * Un scénario supprimé (B10, livraison 7g-6) : son nom et son code `scn_` ; s'il a une version publiée ; et ce que la
   * suppression coupe sans que la console la refuse, tel que la page le montre : les contacts en cours dans son parcours,
   * les outils d'agent qui le visent, son lien d'essai, les brouillons qui le nomment. Tout entre dans l'empreinte : un
   * départ ajouté entre la page et le clic (un outil qui le vise, un lien d'essai, un brouillon, un contact de PLUS en
   * cours) rend le clic caduc ; un contact sorti depuis, non (relecture de la 7g-6 : la page reste juste).
   */
  | {
    type: 'suppression_scenario'; nom: string; scenario: string; scenarioNom: string; code: string; publie: boolean;
    enCours: number; outils: OutilQuiVise[]; lienDEssai: boolean; brouillons: { campagnes: string[]; publicites: string[] };
  }
  /** Une bulle supprimée (B10, livraison 7e-2) : son nom, son code public (celui de la balise posée) et son allumage. */
  | { type: 'suppression_widget'; nom: string; widget: string; widgetNom: string; code: string; actif: boolean }
  /**
   * Un post de la chaîne (lot 7 du CSM, livraison 7.11) : ce qui est demandé, et ce qui partira, relu chez nous
   * (`preparer`) : le texte final (le lien `wa.me` du bouton ajouté), la phrase du bouton et le nom de son scénario.
   */
  | {
    type: 'publication_chaine'; nom: string; texte: string; media: string | null; lien: string | null;
    texteFinal: string; phrase: string | null; scenarioNom: string | null;
  }
  /**
   * La publication de l'agent de Meta (lot 7 du CSM virtuel, livraison 7.5) : le plan montré (les gestes de l'aperçu, dans
   * l'ordre d'exécution), le numéro, et le titre et le nom des outils écrits chez Meta qui agissent sans retour quand l'agent les
   * appelle (`irreversible` : ils envoient au client, ou effacent chez un tiers). Tout entre dans l'empreinte : un plan changé
   * depuis la page fait refuser le clic, et l'exécution ne fait rien qui n'y était pas (`attendu`).
   */
  | { type: 'publication_mba'; nom: string; phoneNumberId: string; gestes: Geste[]; sansRetour: Array<{ titre: string; nom: string }> }
  | EnvoiIndividuelGarde;

/** La configuration d'un système connecté que la page montre et que le clic relit : jamais son secret. */
export interface ConfigConnecteurMontree {
  label: string; baseUrl: string; authKind: AuthSource; authHeaderName: string | null; status: StatutSource; oauth: ConfigOAuth | null;
}

/** Ce que devient le numéro fourni à la fin du Pro : rendu, ou facturé seul (`null` : l'espace n'en a pas). */
type SuiteDuNumero = 'rendu' | 'facture' | null;

/** Les quantités de l'offre qu'un pas change (B10, livraison 6a), chacune par la fonction de son écran. */
export const OBJETS_QUANTITE = ['sieges', 'packs', 'places'] as const;
export type ObjetQuantite = (typeof OBJETS_QUANTITE)[number];
/** Le nom de chaque quantité, montré sur la page, et son unité, dans le bouton et le récapitulatif. */
const QUANTITES: Readonly<Record<ObjetQuantite, { nom: string; une: string; plusieurs: string }>> = {
  sieges: { nom: 'les utilisateurs en plus de la formule Pro', une: 'utilisateur payé en plus', plusieurs: 'utilisateurs payés en plus' },
  packs: { nom: 'les packs de 1 000 contacts', une: 'pack de 1 000 contacts', plusieurs: 'packs de 1 000 contacts' },
  places: { nom: 'les numéros de la ligne de crédit', une: 'numéro sur la ligne de crédit', plusieurs: 'numéros sur la ligne de crédit' },
};
const unites = (n: number, objet: ObjetQuantite): string => `${n} ${n > 1 ? QUANTITES[objet].plusieurs : QUANTITES[objet].une}`;
/** Un prix HT dans la devise de l'espace : « 9 € », « 9,50 € ». */
const prixHt = (centimes: number, devise: Devise = 'eur'): string => `${prixLisible(centimes, devise, 'fr')} HT`;
const horsEuro = (vue: { devise: { code: Devise } }): { devise?: Devise } => (vue.devise.code === 'eur' ? {} : { devise: vue.devise.code });

/**
 * Un membre de l'équipe visé par un geste (B10, livraison 6c) : son identifiant ; `destinataire`, son adresse et son nom,
 * montrés, effacés à la fermeture comme ceux d'une invitation ; son rôle et son état au moment montré, qui entrent dans
 * l'empreinte.
 */
interface GardeMembre {
  nom: string; membre: string; destinataire: { email: string; nom: string | null }; role: string; roleEffectif: string; desactive: boolean;
}

const TYPES_D_ENVOI: ReadonlySet<string> = new Set([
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
]);
/** Les actions qui achètent, ou changent un abonnement payé : aucune dans l'espace d'un marchand (0367, `src/agences/achats.ts`). */
export const ACTIONS_D_ACHAT: ReadonlySet<string> = new Set(['quantite_offre', 'resiliation_pro', 'demarrer_pro', 'changer_formule']);
export const estDemandeEnvoi = (d: { type: string }): d is DemandeEnvoi => TYPES_D_ENVOI.has(d.type);
export const estEnvoiGarde = (g: { type: string }): g is EnvoiGarde => TYPES_D_ENVOI.has(g.type);

const CAMPAGNE_INCONNUE = 'campagne introuvable dans cet espace';
const SCENARIO_INCONNU = 'scénario introuvable dans cet espace (list_scenarios)';
const CONVERSATION_INCONNUE = 'conversation introuvable dans cet espace (list_conversations)';
const pluriel = (n: number, mot: string): string => `${n} ${mot}${n > 1 ? 's' : ''}`;
const dateDeParis = (iso: string): string => new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris', dateStyle: 'full', timeStyle: 'short',
}).format(new Date(iso));

/**
 * Relit ce qu'un envoi ferait, sans rien écrire. La préparation et le clic passent par elle : le clic refuse ce que la
 * préparation aurait refusé, et l'empreinte de ce qui est gardé dit si l'état a bougé depuis. `tiers` : ce qui nomme ce
 * qu'un scénario fait partir hors de WhatsApp (`ceQuiPart`, les MÊMES dépôts que la page d'une publication), pour une
 * campagne de scénario (B10, livraison 9c).
 */
export async function releverEnvoi(
  deps: DepsEnvoisAuOui, tenant: string, fonctions: ReadonlySet<Fonction>, d: DemandeEnvoi, maintenant: number, tiers: DepsCeQuiPart,
): Promise<Issue<EnvoiGarde>> {
  if (d.type === 'modele' || d.type === 'envoi_scenario') return releverIndividuel(deps, tenant, fonctions, d);
  if (d.type === 'consentement_contacts') return releverConsentement(deps, tenant, fonctions, d);
  if (d.type === 'poussee_optout') return releverPoussee(deps, tenant, d.requete);
  if (d.type === 'effacement_messages') return releverEffacement(deps, tenant, fonctions, d.conversation);
  if (d.type === 'suppression_agent') return releverSuppressionAgent(deps, tenant, d.agent);
  if (d.type === 'renvoi_destinataire') return releverRenvoi(deps, tenant, fonctions, d.campagne, d.destinataireId);
  if (d.type === 'quantite_offre') return releverQuantite(deps, tenant, d);
  if (d.type === 'resiliation_pro') return releverResiliation(deps, tenant, d.resilier);
  if (d.type === 'demarrer_pro') return releverDemarrage(deps, tenant);
  if (d.type === 'changer_formule') return releverChangementDeFormule(deps, tenant, d);
  if (d.type === 'revocation_cle') return releverRevocationCle(deps, tenant, d.cle);
  if (d.type === 'revocation_application') return releverRevocationApplication(deps, tenant, d.autorisation, d.courante);
  if (d.type === 'invitation_membre') return releverInvitation(deps, tenant, d);
  if (d.type === 'promotion_admin' || d.type === 'reactivation_membre' || d.type === 'retrait_membre') return releverMembre(deps, tenant, d.type, d.membre);
  if (d.type === 'delier_numero' || d.type === 'relier_numero') return releverLienDuNumero(deps, tenant, d.type);
  if (d.type === 'deconnexion_numero') return releverDeconnexion(deps, tenant);
  if (d.type === 'configuration_webhook' || d.type === 'suppression_webhook' || d.type === 'retrait_secret_webhook') {
    // L'écran Webhooks est un module de la console, fermé en Free : relu au clic aussi (`fonctionDe`).
    if (!fonctions.has('console')) return refusFonction('console');
    return d.type === 'configuration_webhook'
      ? releverConfigurationWebhook(deps, tenant, d.webhook, d.changements)
      : releverWebhook(deps, tenant, d.type, d.webhook);
  }
  if (d.type === 'suppression_boite_email' || d.type === 'modification_modele_email' || d.type === 'suppression_modele_email') {
    // L'e-mail est une fonction de la formule Pro, comme ses écrans : relue au clic aussi (`fonctionDe`).
    if (!fonctions.has('email')) return refusFonction('email');
    return d.type === 'suppression_boite_email'
      ? releverSuppressionBoite(deps, tenant, d.boite)
      : releverModeleEmail(deps, tenant, d.type, d.modele, d.type === 'modification_modele_email' ? d.changements : {});
  }
  if (d.type === 'publication_formulaire' || d.type === 'retrait_formulaire') {
    // L'écran Formulaires est une fonction des scénarios (formule Pro et au-delà) : relue au clic aussi (`fonctionDe`).
    if (!fonctions.has('scenarios')) return refusFonction('scenarios');
    return d.type === 'publication_formulaire'
      ? releverPublicationFormulaire(deps, tenant, d.formulaire)
      : releverRetraitFormulaire(deps, tenant, d.formulaire);
  }
  if (d.type === 'configuration_automation') {
    // L'écran Automation est un module de la console, fermé en Free : relu au clic aussi (`fonctionDe`).
    if (!fonctions.has('console')) return refusFonction('console');
    return releverConfigurationAutomation(deps, tenant, d.automation, d.changements);
  }
  if (d.type === 'suppression_scenario') {
    // Le Builder est une fonction des scénarios (formule Pro et au-delà), comme son bouton « Supprimer » : relue au clic
    // aussi (`fonctionDe`).
    if (!fonctions.has('scenarios')) return refusFonction('scenarios');
    return releverSuppressionScenario(deps, tenant, d.scenario, d.enCoursMontre);
  }
  // Les bulles (B10, livraison 7e-2) : ouvertes à toutes les offres, comme l'écran Widgets et ses outils (`fonctionDe`).
  if (d.type === 'suppression_widget') return releverSuppressionWidget(deps, tenant, d.widget);
  if (d.type === 'publication_chaine') {
    // Le menu Chaîne est une fonction d'offre (`chaines`), comme ses routes et ses outils : relue au clic aussi (`fonctionDe`).
    if (!fonctions.has('chaines')) return refusFonction('chaines');
    return releverPublicationChaine(deps, tenant, d);
  }
  if (d.type === 'configuration_connecteur') {
    // La page Connecteurs API est un module de la console, fermé en Free, comme ses outils : relu au clic aussi (`fonctionDe`).
    if (!fonctions.has('console')) return refusFonction('console');
    return releverConfigurationConnecteur(deps, tenant, d.systeme, d.changements);
  }
  if (d.type === 'publication_mba') {
    // L'agent de Meta est une fonction du Business et de l'Entreprise, comme son onglet Outils : relue au clic aussi
    // (`fonctionDe`).
    if (!fonctions.has('agent_meta')) return refusFonction('agent_meta');
    return releverPublicationMba(deps, tenant);
  }
  if (d.type === 'campagne') {
    // Les campagnes sont une fonction de la console (Pro et au-delà), comme le bouton « Lancer » : relue au clic aussi.
    if (!fonctions.has('console')) return refusFonction('console');
    if (!estUuid(d.campagne)) return refus(404, CAMPAGNE_INCONNUE);
    const etat = await deps.campagnes.repo.etatPourConfirmation(tenant, d.campagne);
    if (!etat) return refus(404, CAMPAGNE_INCONNUE);
    let motif: MotifDePause | null = null;
    let jusqua: string | null = null;
    if (etat.status === 'paused') {
      // Une pause que seul un autre geste lève (le numéro délié, l'abonnement impayé) : reprendre la remettrait en pause.
      const pause = await deps.campagnes.repo.pauseDe(tenant, d.campagne);
      motif = pause?.motif ?? null;
      // Son échéance, que la page dit (relecture de la 9b) : une pause hors des heures d'ouverture reprend d'elle-même.
      jusqua = pause?.jusqua ? pause.jusqua.toISOString() : null;
      if (pause?.motif && PAUSES_SANS_REPRISE.has(pause.motif)) {
        return refus(409, `${messageDePause(pause.motif, null, undefined)} Elle ne se reprend pas par ce geste.`);
      }
    } else if (etat.status !== 'draft') {
      // Lancée, programmée, terminée : elle a écrit, écrit ou écrira à ses destinataires ; rien n'est à envoyer de plus.
      return refus(409, `la campagne n’est plus en brouillon ni en pause (statut ${etat.status}) : il n’y a rien à envoyer`);
    } else if (etat.prevueLe !== null && Date.parse(etat.prevueLe) <= maintenant) {
      return refus(409, 'la date prévue de la campagne est passée : préparez-la à nouveau, avec une nouvelle date');
    }
    if (etat.recipientCount === 0) return refus(409, 'la campagne n’a aucun destinataire en attente : rien à envoyer');
    // 🔴 Un brouillon aux heures ouvrées dans un espace dont les heures réglées n'ouvrent aucun jour ne partirait jamais :
    // refusé au clic comme à la préparation (relecture de la 9b), sur les heures que le moteur lira.
    if (etat.status === 'draft' && etat.heuresOuvrees) {
      const h = await deps.horaires.horairesEffectifs(tenant);
      if (!horairesExploitables(h.timezone, h.businessHours)) return refus(409, REFUS_HEURES_SANS_OUVERTURE);
    }
    // 🔴 Une campagne de scénario (B10, livraison 9c) dont la ligne n'est plus celle que le moteur lancerait (d'un autre
    // espace, système) : rien ne partirait, et la page ne saurait rien en dire. Supprimé, le scénario a vidé la colonne.
    if (etat.workflowId !== null && etat.scenario === null) {
      return refus(409, 'le scénario de cette campagne n’est plus un scénario de cet espace : rien ne partirait. Préparez-la à nouveau.');
    }
    // 🔴 Son scénario supprimé (B10, livraison 9d) : la clé étrangère a vidé la colonne, et elle n'a pas de modèle. Elle ne
    // se propose pas comme une campagne de modèle au nom vide : le moteur refuserait chacun de ses destinataires.
    if (etat.scenarioSupprime) {
      return refus(409, 'le scénario de cette campagne a été supprimé : elle n’a plus rien à envoyer, et rien ne partirait. Préparez une nouvelle campagne.');
    }
    // 🔴 Figée sur son ouverture (B10, livraison 9d) : le scénario republié depuis avec un autre modèle d'ouverture, chaque
    // destinataire serait refusé au départ (`lancements.lancer`), par la même comparaison.
    const ecart = etat.scenario !== null && etat.ouverture !== null ? ecartDOuverture(etat.ouverture, etat.scenario.graphe) : null;
    if (ecart !== null) {
      return refus(409, `le scénario de cette campagne a été republié avec un autre modèle d’ouverture depuis sa création : ${ecart}. Aucun contact ne recevrait rien : republiez son ancienne ouverture, ou préparez une nouvelle campagne.`);
    }
    return {
      ok: true,
      valeur: {
        type: 'campagne', campagne: d.campagne,
        nom: etat.scenario === null ? `la campagne du modèle « ${etat.templateName} »` : `la campagne du scénario « ${etat.scenario.nom} »`,
        reprise: etat.status === 'paused', etat, motif, jusqua,
        // Ce que son scénario fait partir hors de WhatsApp, nommé comme à sa publication (7g-8) : un e-mail, un appel API.
        tiers: etat.scenario === null ? [] : await ceQuiPart(tiers, tenant, etat.scenario.graphe),
      },
    };
  }
  // 🔴 Aucune branche par défaut (relecture de la 7g-4) : un type dont la ligne manquerait plus haut (une fusion qui la
  // perd) ne compile plus, et à l'exécution il est refusé, jamais pris pour un autre dont il partagerait la forme.
  const inconnue: never = d;
  void inconnue;
  return refus(400, ACTION_INCONNUE);
}

/**
 * La poussée relue : l'appel existe DANS l'espace (🔴 jamais accepté sur sa seule forme : un identifiant pris ailleurs
 * ferait partir la poussée chez un autre client, et la clé étrangère ignore l'espace), et le choix change quelque chose.
 */
async function releverPoussee(deps: DepsEnvoisAuOui, tenant: string, requete: string | null): Promise<Issue<EnvoiGarde>> {
  const actuelle = await deps.pousseeOptout.actuelle(tenant);
  // L'appel en place se nomme : l'admin voit ce qu'il coupe ou remplace (il ne peut pas être supprimé tant qu'il est branché).
  const nomActuel = actuelle === null ? null : (await appelDeLEspace(deps.pousseeOptout, tenant, actuelle))?.label ?? actuelle;
  if (requete === null) {
    if (actuelle === null) return refus(409, 'aucun appel n’est prévenu des désabonnements : il n’y a rien à couper');
    return { ok: true, valeur: { type: 'poussee_optout', requete: null, nom: 'la poussée des désabonnements', actuelle, nomActuel } };
  }
  const r = await appelDeLEspace(deps.pousseeOptout, tenant, requete);
  if (!r) return refus(404, 'cet appel de connecteur n’existe pas dans cet espace (get_optout_push)');
  if (actuelle === requete) return refus(409, `l’appel « ${r.label} » est déjà prévenu à chaque désabonnement : rien à changer`);
  return { ok: true, valeur: { type: 'poussee_optout', requete, nom: `l’appel « ${r.label} »`, actuelle, nomActuel } };
}

/**
 * Pose le réglage montré. 🔴 Relu d'abord, comme la branche des campagnes : au premier clic, `accepter` vient de relire,
 * mais une REPRISE (après une coupure) ne repasse pas par le relevé. Déjà posé (l'écriture était passée avant la coupure) :
 * le résultat, sans réécrire ; changé depuis par quelqu'un d'autre : rien n'est écrit ; l'appel supprimé depuis :
 * introuvable, plutôt qu'une clé étrangère qui ferait échouer chaque reprise. La trace dit quel appel, à la place duquel.
 */
async function executerPoussee(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'poussee_optout' }>, auteur: { auth: { userId: string } }, audit: AuditSink,
): Promise<ResultatAction> {
  const fait: ResultatAction = { ok: true, etat: g.requete === null ? 'debranche' : 'branche' };
  const actuelle = await deps.pousseeOptout.actuelle(tenant);
  if (actuelle === g.requete) return fait;
  if (actuelle !== g.actuelle) {
    return { ok: false, code: 'modifiee', message: 'le réglage a changé depuis votre clic : ce bouton n’a rien écrit. Demandez à votre IA un nouveau bouton.' };
  }
  if (g.requete !== null && (await appelDeLEspace(deps.pousseeOptout, tenant, g.requete)) === null) {
    return { ok: false, code: 'not_found', message: 'cet appel de connecteur n’existe plus dans cet espace : rien n’a été écrit.' };
  }
  await deps.pousseeOptout.choisir(tenant, g.requete);
  await makeJournal(audit)(tenant, auteur, 'settings.poussee_optout', { kind: 'settings', id: 'poussee_optout' }, { requestId: g.requete, avant: g.actuelle });
  return fait;
}

/** Le statut posé, tel que la liste des contacts le nomme (« Passer en opt-in »). */
const NOM_DU_CONSENTEMENT: Readonly<Record<ConsentementEnMasse, string>> = { opted_in: 'opt-in', opted_out: 'opt-out' };

/** Qui lève un STOP : la phrase de la console, partagée avec elle (`web/lib/partage/stops-gardes.ts`). */
const QUI_LEVE_UN_STOP = quiLeveUnStop((fr) => fr);

/**
 * Ce que le consentement en masse fera de chaque fiche, compté par LA règle (`issueDeLaTransition`, autorité
 * `action_en_masse` : 🔴 un STOP n'y est jamais levé), et deux empreintes : `etat`, le consentement de chacune, que le clic
 * et l'exécution comparent (à nombres égaux, deux fiches peuvent avoir échangé leur consentement) ; `attendu`, celui que
 * l'écriture laissera à chacune (le statut visé, ou le sien quand elle ne change pas).
 */
function compterConsentement(
  fiches: ReadonlyArray<{ id: string; statut: StatutConsentement }>, accord: ConsentementEnMasse,
): { changent: number; stopsGardes: number; deja: number; etat: string; attendu: string } {
  let changent = 0;
  let stopsGardes = 0;
  let deja = 0;
  // Triées ici, quel que soit l'ordre de la base : les mêmes fiches donnent les mêmes empreintes.
  const triees = [...fiches].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const apres: Array<[string, StatutConsentement]> = [];
  for (const f of triees) {
    const issue = issueDeLaTransition(f.statut, accord, 'action_en_masse');
    if (issue === 'ecrit') changent += 1;
    else if (issue === 'stop_garde') stopsGardes += 1;
    else deja += 1;
    apres.push([f.id, issue === 'ecrit' ? accord : f.statut]);
  }
  const etat = sha256Hex(canonique(triees.map((f) => [f.id, f.statut])));
  return { changent, stopsGardes, deja, etat, attendu: sha256Hex(canonique(apres)) };
}

/**
 * Le consentement en masse relu (B10, livraison 7g-4) : un geste de la liste des contacts, donc de la console (fermée en
 * Free), relu au clic aussi (`fonctionDe`) ; les fiches VIVANTES de l'espace parmi celles désignées, figées par leur
 * identifiant comme une suppression (un contact entré depuis dans les critères n'est jamais touché) ; ce que l'écriture en
 * fera, et l'appel prévenu de chaque désabonnement, que la page nomme. Rien ne changerait : refusé, pas de bouton inutile.
 */
async function releverConsentement(
  deps: DepsEnvoisAuOui, tenant: string, fonctions: ReadonlySet<Fonction>, d: Extract<DemandeEnvoi, { type: 'consentement_contacts' }>,
): Promise<Issue<EnvoiGarde>> {
  if (!fonctions.has('console')) return refusFonction('console');
  if (d.accord !== 'opted_in' && d.accord !== 'opted_out') return refus(400, 'le consentement posé en masse est opted_in ou opted_out');
  if (d.contacts.length === 0 || d.contacts.length > MAX_FICHES_PAR_CONSENTEMENT || !d.contacts.every(estUuid)) {
    return refus(400, `un consentement en masse porte de 1 à ${MAX_FICHES_PAR_CONSENTEMENT} contacts, par leur identifiant`);
  }
  const fiches = await deps.consentement.consentementsDesFiches(tenant, [...new Set(d.contacts)]);
  if (fiches.length === 0) return refus(409, 'aucun de ces contacts n’existe plus dans cet espace : rien à changer');
  const compte = compterConsentement(fiches, d.accord);
  if (compte.changent === 0) {
    const raisons = [
      ...(compte.deja === 0 ? [] : [`${pluriel(compte.deja, 'contact')} ${compte.deja > 1 ? 'sont' : 'est'} déjà en ${NOM_DU_CONSENTEMENT[d.accord]}`]),
      ...(compte.stopsGardes === 0 ? [] : [`${gardeSonStop(compte.stopsGardes)}, et un STOP ne se lève pas en masse`]),
    ];
    return refus(409, `aucun de ces contacts ne changerait : ${raisons.join(' ; ')}`);
  }
  // L'appel prévenu de chaque désabonnement, gardé par son identifiant et nommé : la page dit chez qui part chaque fiche qui
  // passe en opt-out. Un accord ne s'annonce à personne (l'action en masse ne lève aucun STOP, donc aucun réabonnement).
  const appelId = d.accord === 'opted_out' ? await deps.pousseeOptout.actuelle(tenant) : null;
  const appel = appelId === null ? null : (await appelDeLEspace(deps.pousseeOptout, tenant, appelId))?.label ?? appelId;
  return {
    ok: true,
    valeur: {
      type: 'consentement_contacts', contacts: fiches.map((f) => f.id).sort(), accord: d.accord,
      nom: pluriel(fiches.length, 'contact'), ...compte, appelId, appel,
    },
  };
}

/**
 * Les fiches déjà en opt-out qu'un accord en masse laisse en opt-out, dans les mots de la console (`avisStopsGardes`,
 * `web/lib/stops-gardes.ts`) : elles GARDENT leur STOP, qu'elles l'aient répondu ou qu'une action en masse les ait
 * désabonnées. « A répondu STOP » serait faux pour les secondes.
 */
function gardeSonStop(n: number): string {
  return `${pluriel(n, 'contact')} ${n > 1 ? 'gardent leur' : 'garde son'} STOP`;
}

/**
 * Pose le consentement montré. 🔴 Relu d'abord : au premier clic, `accepter` vient de relire, mais une REPRISE (après une
 * coupure) ne repasse pas par le relevé. Chaque fiche montrée déjà dans l'état que l'écriture devait lui laisser
 * (l'écriture était passée avant la coupure, ou la console l'a faite depuis) : le résultat, sans réécrire. Décidé sur
 * l'empreinte de cet état attendu, jamais sur des nombres : à nombres égaux, deux fiches peuvent avoir changé chacune dans
 * l'autre sens. Une fiche qui a changé de consentement depuis le clic (un STOP, un accord), qui n'existe plus, ou un autre
 * appel prévenu des désabonnements : rien n'est écrit, l'admin n'écrit que ce qui lui a été montré. Puis la MÊME écriture
 * que l'action en masse de la console, journalisée au nom de l'admin qui a cliqué, marquée du oui qui l'a portée.
 */
async function executerConsentement(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'consentement_contacts' }>, auteur: { auth: { userId: string } },
  audit: AuditSink, ctx: ContexteExecution,
): Promise<ResultatAction> {
  const compte = compterConsentement(await deps.consentement.consentementsDesFiches(tenant, g.contacts), g.accord);
  if (compte.etat === g.attendu) return { ok: true, etat: 'consentement_deja_pose' };
  if (compte.etat !== g.etat) {
    return {
      ok: false, code: 'modifiee',
      message: 'le consentement de ces contacts a changé depuis votre clic (un STOP, un accord, une fiche supprimée) : ce bouton '
        + 'n’a rien écrit de plus. Demandez à votre IA un nouveau bouton.',
    };
  }
  // L'appel montré, relu comme `poussee_optout` le relit : chaque désabonnement part chez celui que la page a nommé.
  if (g.accord === 'opted_out' && (await deps.pousseeOptout.actuelle(tenant)) !== g.appelId) {
    return {
      ok: false, code: 'modifiee',
      message: 'l’appel prévenu de chaque désabonnement a changé depuis votre clic : ce bouton n’a rien écrit. Demandez à votre IA un '
        + 'nouveau bouton.',
    };
  }
  // La trace des écritures du oui : `via: 'mise_en_ligne'` et l'identifiant du oui ; jamais la marque d'une écriture directe
  // de Claude (`via: 'mcp'`), que ce clic d'administrateur n'est pas.
  const r = await basculerConsentementEnMasse(
    { contacts: deps.consentement, audit }, tenant, { ids: g.contacts }, g.accord, auteur,
    { via: 'mise_en_ligne', mise_en_ligne: ctx.miseEnLigne },
  );
  return { ok: true, etat: 'consentement_pose', accord: g.accord, contacts: r.affected, stopsGardes: r.stopsGardes };
}

/** Ce que la page du consentement en masse dit au-dessus du bouton : combien changent, et ce qui ne se rattrape pas. */
function recapitulatifConsentement(g: Extract<EnvoiGarde, { type: 'consentement_contacts' }>): string[] {
  const plusieurs = g.changent > 1;
  const passe = `${pluriel(g.changent, 'contact')} ${plusieurs ? 'passent' : 'passe'} en ${NOM_DU_CONSENTEMENT[g.accord]} dès votre clic`;
  const deja = g.deja === 0
    ? []
    : [`${g.deja} ${g.deja > 1 ? 'autres contacts de la sélection y étaient' : 'autre contact de la sélection y était'} déjà.`];
  const figee = 'La sélection a été figée quand votre IA a préparé ce bouton : un contact entré depuis dans ses critères n’est '
    + 'pas touché, et si l’un de ceux-ci change de consentement avant votre clic, le clic n’écrit rien.';
  if (g.accord === 'opted_out') {
    return [
      `${passe} : ${plusieurs ? 'ils sont exclus' : 'il est exclu'} de toute campagne, y compris de celles déjà programmées. `
        + `${plusieurs ? 'Leur fiche et leur historique restent intacts' : 'Sa fiche et son historique restent intacts'}.`,
      ...deja,
      // Les outils qui suivent un STOP (`em_opted_out`) : les webhooks sortants, Batch et HubSpot.
      g.appel === null
        ? 'Chacun de ces désabonnements part, comme un STOP, aux outils branchés qui les suivent (vos webhooks, Batch, HubSpot) : '
          + 'ce qui leur est parti ne se rattrape pas.'
        : `Chacun de ces désabonnements part, comme un STOP, à l’appel ${nomSur(g.appel)}, prévenu à chaque désabonnement (le `
          + 'numéro de la personne et ce qu’il lit de sa fiche), et aux autres outils branchés qui les suivent (vos webhooks, '
          + 'Batch, HubSpot) : ce qui leur est parti ne se rattrape pas.',
      `Un désabonnement posé en masse ne se lève plus en masse, ni depuis votre IA : il compte comme un STOP, et ${QUI_LEVE_UN_STOP}`,
      figee,
    ];
  }
  return [
    `${passe} : ${plusieurs ? 'ils deviennent destinataires' : 'il devient destinataire'} de vos campagnes marketing.`,
    `Ce clic confirme ${plusieurs ? 'leur' : 'son'} accord, déclaré dans votre IA par celle ou celui qui a préparé ce bouton, sous `
      + 'la responsabilité de l’espace : à n’utiliser que si vous détenez une preuve de ce consentement.',
    ...(g.stopsGardes === 0
      ? []
      : [`${gardeSonStop(g.stopsGardes)} : un STOP ne se lève pas en masse, ni depuis votre IA ; ${QUI_LEVE_UN_STOP}`]),
    ...deja,
    figee,
  ];
}

/**
 * L'effacement relu : l'Inbox est une fonction de l'offre, comme le bouton « Effacer le contenu » (relue au clic aussi) ;
 * la conversation est DANS l'espace, et elle a des messages à effacer. Leur nombre est ce que l'admin lira.
 */
async function releverEffacement(
  deps: DepsEnvoisAuOui, tenant: string, fonctions: ReadonlySet<Fonction>, conversation: string,
): Promise<Issue<EnvoiGarde>> {
  if (!fonctions.has('inbox')) return refusFonction('inbox');
  if (!estUuid(conversation)) return refus(404, CONVERSATION_INCONNUE);
  const etat = await deps.effacementMessages.etatDesMessages(tenant, conversation);
  if (etat === null) return refus(404, CONVERSATION_INCONNUE);
  // Le nombre, pas le dernier : une conversation reprise de WhatsApp n'a que des messages repris, sans « dernier ».
  if (etat.nombre === 0) return refus(409, 'cette conversation n’a aucun message : rien à effacer');
  return { ok: true, valeur: { type: 'effacement_messages', conversation, messages: etat.nombre, dernier: etat.dernier, nom: 'une conversation' } };
}

/**
 * Efface les messages montrés. 🔴 Relu d'abord, comme la poussée : une REPRISE (après une coupure) ne repasse pas par le
 * relevé. Plus aucun message (l'exécution coupée les avait effacés, ou un admin l'a fait depuis l'Inbox) : rien à refaire ;
 * un autre nombre, ou un autre message le plus récent : un message est arrivé (ou parti) depuis le clic, et rien n'est
 * effacé que l'admin n'ait vu annoncé. 🔴 Le nombre seul ne suffit pas : une coupure APRÈS l'effacement, puis autant de
 * messages neufs qu'annoncé, et la reprise les effacerait. La trace est celle de la route de la console, signée de l'admin
 * qui a cliqué.
 */
async function executerEffacement(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'effacement_messages' }>, auteur: { auth: { userId: string } }, audit: AuditSink,
): Promise<ResultatAction> {
  const etat = await deps.effacementMessages.etatDesMessages(tenant, g.conversation);
  if (etat === null) return { ok: false, code: 'not_found', message: CONVERSATION_INCONNUE };
  if (etat.nombre === 0) return { ok: true, etat: 'deja_effacee' };
  if (etat.nombre !== g.messages || etat.dernier !== g.dernier) {
    return {
      ok: false, code: 'modifiee',
      message: 'la conversation a changé depuis votre clic (un message reçu ou envoyé) : ce bouton n’a rien effacé de plus. Demandez à votre IA un nouveau bouton.',
    };
  }
  const effaces = await deps.effacementMessages.effacerMessages(tenant, g.conversation);
  if (effaces === null) return { ok: false, code: 'not_found', message: CONVERSATION_INCONNUE };
  await makeJournal(audit)(tenant, auteur, 'conversation.effacee', { kind: 'conversation', id: g.conversation }, { messages: effaces, via: 'mise_en_ligne' });
  return { ok: true, etat: 'effacee', messages: effaces };
}

const AGENT_INCONNU = 'agent introuvable dans cet espace (list_agents)';

/** La suppression relue : l'agent est DANS l'espace ; son nom et son rôle de répondeur sont ce que l'admin lira. */
async function releverSuppressionAgent(deps: DepsEnvoisAuOui, tenant: string, agent: string): Promise<Issue<EnvoiGarde>> {
  if (!estUuid(agent)) return refus(404, AGENT_INCONNU);
  const a = await deps.suppressionAgent.agents.complet(tenant, agent);
  if (!a) return refus(404, AGENT_INCONNU);
  const repondeur = (await deps.suppressionAgent.reglages.get(tenant)).repondeurAgentId === agent;
  return { ok: true, valeur: { type: 'suppression_agent', agent, label: a.label, nom: `l’agent IA « ${a.label} »`, repondeur } };
}

/**
 * Supprime l'agent montré. 🔴 Relu d'abord (une reprise ne repasse pas par le relevé) : déjà parti (l'exécution coupée l'a
 * supprimé, ou un admin depuis sa page), rien à refaire ; renommé depuis, ou son rôle de répondeur changé (ce que l'admin a
 * lu ne vaut plus), rien n'est supprimé. Puis la MÊME écriture que le bouton de sa page.
 */
async function executerSuppressionAgent(deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'suppression_agent' }>): Promise<ResultatAction> {
  const a = await deps.suppressionAgent.agents.complet(tenant, g.agent);
  if (!a) return { ok: true, etat: 'agent_deja_supprime' };
  const repondeur = (await deps.suppressionAgent.reglages.get(tenant)).repondeurAgentId === g.agent;
  if (a.label !== g.label || repondeur !== g.repondeur) {
    return {
      ok: false, code: 'modifiee',
      message: 'l’agent a changé depuis votre clic (son nom, ou qui répond au client) : ce bouton n’a rien supprimé. Demandez à votre IA un nouveau bouton.',
    };
  }
  return (await deps.suppressionAgent.agents.remove(tenant, g.agent)) ? { ok: true, etat: 'agent_supprime' } : { ok: true, etat: 'agent_deja_supprime' };
}

const DESTINATAIRE_INCONNU = 'destinataire introuvable dans cette campagne (get_campaign)';
/** Une erreur de Meta montrée au récapitulatif, bornée : elle n'est qu'un repère pour l'admin. */
const ERREUR_MONTREE_MAX = 300;

/** Le modèle d'une campagne, tel que le récapitulatif le nomme ; `null` sans modèle (un scénario, un repli RCS sans nom). */
function modeleDe(nom: string | null, langue: string | null): string | null {
  if (nom === null || nom.trim() === '') return null;
  return langue === null || langue.trim() === '' ? `le modèle « ${nom} »` : `le modèle « ${nom} » (${langue})`;
}

/**
 * Le renvoi relu (B10, livraison 5a) : la campagne est DANS l'espace, 🔴 en cours ou terminée (`renvoiOuvert` : ailleurs,
 * son run enverrait toute son attente, ou rien), et le destinataire en est un, en échec d'une variable de modèle (les seuls
 * que le bouton de la console renvoie), pas purgé. La valeur corrigée sur la fiche ne se relit qu'au renvoi : le clic
 * refuse si elle manque toujours, et rien ne part.
 */
async function releverRenvoi(
  deps: DepsEnvoisAuOui, tenant: string, fonctions: ReadonlySet<Fonction>, campagne: string, destinataireId: string,
): Promise<Issue<EnvoiGarde>> {
  // Les campagnes sont une fonction de la console (Pro et au-delà), comme le bouton « Corriger + renvoyer ».
  if (!fonctions.has('console')) return refusFonction('console');
  if (!estUuid(campagne)) return refus(404, CAMPAGNE_INCONNUE);
  if (!estUuid(destinataireId)) return refus(404, DESTINATAIRE_INCONNU);
  const e = await deps.campagnes.repo.lireRenvoi(tenant, campagne, destinataireId);
  if (!e) return refus(404, DESTINATAIRE_INCONNU);
  if (!renvoiOuvert(e.campagne.statut, e.campagne.webhookId)) return refus(409, raisonDuRenvoiFerme(e.campagne.statut, e.campagne.webhookId));
  const d = e.destinataire;
  if (d.statut !== 'failed' || d.code === null || !RETRYABLE_TEMPLATE_VAR_CODES.has(d.code) || d.anonyme) {
    return refus(409, 'destinataire non renvoyable : seul un échec de variable de modèle se renvoie, une fois corrigé (get_campaign, renvoyable)');
  }
  return {
    ok: true,
    valeur: {
      type: 'renvoi_destinataire', campagne, destinataireId, nom: `la campagne « ${e.campagne.nom} »`,
      modele: modeleDe(e.campagne.modele, e.campagne.langue),
      erreur: d.erreur === null ? null : d.erreur.slice(0, ERREUR_MONTREE_MAX),
    },
  };
}

/**
 * Renvoie au destinataire montré, par la MÊME fonction que le bouton de la console. 🔴 Rejouable sans double effet : un
 * destinataire qui n'est plus en échec (repris depuis la console, ou par l'exécution qu'une coupure a interrompue) n'est pas
 * renvoyé une seconde fois ; son run est seulement enfilé de nouveau, qu'une coupure entre la remise en attente et
 * l'enfilement aurait perdu (le verrou d'exécution sérialise les runs d'une campagne, et un run ne prend que l'attente).
 */
async function executerRenvoi(deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'renvoi_destinataire' }>): Promise<ResultatAction> {
  // 🔴 Une reprise ne repasse pas par le relevé : la campagne est relue par le renvoi commun lui-même, qui refuse une
  // campagne ni en cours ni terminée avant de regarder le destinataire (`resetRecipientForRetry`, `renvoi.ts`).
  const r = await renvoyerDestinataire(deps.campagnes, tenant, g.campagne, g.destinataireId);
  if (r.ok) return { ok: true, etat: 'renvoye' };
  if (r.statut === 404) return { ok: false, code: 'not_found', message: DESTINATAIRE_INCONNU };
  if (r.statut === 422) {
    // Les positions des variables du modèle (`{{1}}`), celles que le bouton de la console nomme.
    const manque = Array.isArray(r.details?.missing) ? (r.details.missing as unknown[]).map((n) => `{{${String(n)}}}`).join(', ') : '';
    return {
      ok: false, code: 'missing_var',
      message: `une variable du modèle manque toujours sur la fiche (${manque}) : rien n’est parti. Corrigez la fiche, puis demandez à votre IA un nouveau bouton.`,
    };
  }
  if (r.details?.code === 'campagne_fermee') return { ok: false, code: 'modifiee', message: `${r.erreur} : rien n’est parti.` };
  // Un destinataire qui n'est plus en échec, dans une campagne ouverte (la garde est passée) : son run est enfilé de nouveau.
  await enfilerRunDeCampagne(deps.campagnes, tenant, g.campagne);
  return { ok: true, etat: 'deja_repris' };
}

/**
 * Un pas d'une quantité de l'offre relu (B10, livraison 6a) : la quantité est en vente pour cet espace, elle vaut toujours
 * `depuis` (sinon le clic montrerait un changement qui n'est plus le bon), et son prix vient de la vue, celui que la page
 * Offre affiche. La fonction de l'écran refait ses propres contrôles au clic (les membres, les contacts, les numéros
 * couverts qui doivent tenir dans ce qui reste).
 */
async function releverQuantite(deps: DepsEnvoisAuOui, tenant: string, d: Extract<DemandeEnvoi, { type: 'quantite_offre' }>): Promise<Issue<EnvoiGarde>> {
  const { objet, depuis, cible } = d;
  if (!(OBJETS_QUANTITE as readonly string[]).includes(objet)) return refus(400, 'quantité inconnue : sieges, packs ou places');
  if (!Number.isInteger(depuis) || !Number.isInteger(cible) || depuis < 0 || cible < 0 || cible > 1000 || Math.abs(cible - depuis) !== 1) {
    return refus(400, 'un pas à la fois : une unité de plus ou de moins');
  }
  const vue = await deps.offre.vue(tenant);
  let actuel: number;
  let prixHtCentimes: number;
  let periodicite: 'mois' | 'an';
  let paiementAOuvrir = false;
  if (objet === 'sieges') {
    if (vue.sieges === null || vue.prixSiege === null) {
      return refus(409, 'Votre espace n’a pas de formule Pro en cours : les utilisateurs en plus s’ajoutent à une formule Pro.', { code: 'aucun_pro' });
    }
    actuel = vue.sieges.achetes;
    periodicite = vue.sieges.periodicite;
    prixHtCentimes = periodicite === 'an' ? vue.prixSiege.anCentimes : vue.prixSiege.moisCentimes;
  } else if (objet === 'packs') {
    if (vue.packsContacts === null || vue.prixPackContacts === null) {
      return refus(409, 'Les packs de contacts s’ajoutent à une formule Pro ou Business, quand ils sont en vente.', { code: 'packs_indisponibles' });
    }
    actuel = vue.packsContacts.achetes;
    periodicite = vue.packsContacts.periodicite;
    prixHtCentimes = periodicite === 'an' ? vue.prixPackContacts.anCentimes : vue.prixPackContacts.moisCentimes;
    // Le premier pack d'un Business : un abonnement à part, payé sur la page de Stripe (`changerPacksBusiness`).
    paiementAOuvrir = vue.offre === 'business' && depuis === 0 && cible === 1;
  } else {
    // Là où l'onglet affiche « Ajouter » et « Retirer un numéro », et pas ailleurs : un Pro ou un Business, une option payée
    // à jour et sans fin programmée, sous le plafond de places (relecture de la livraison 6a).
    if (vue.offre !== 'pro' && vue.offre !== 'business') return refus(409, 'L’option Ligne de crédit se règle avec une formule Pro ou Business.', { code: 'option_hors_offre' });
    const option = await deps.offre.optionVivante(tenant);
    if (option === null) return refus(409, 'Votre espace n’a pas l’option Ligne de crédit : take_credit_line la prend.', { code: 'sans_option' });
    if (option.statut !== 'actif') return refus(409, 'Le paiement de votre option Ligne de crédit est en attente : réglez-le, puis changez le nombre de numéros.', { code: 'option_en_retard' });
    if (option.finPrevueLe !== null) {
      return refus(409, `Votre option Ligne de crédit s’arrête le ${dateDeParis(option.finPrevueLe.toISOString())} : son nombre de numéros ne change plus.`, { code: 'option_finit' });
    }
    // Le bouton « Retirer un numéro » de l'onglet ne descend jamais sous un : arrêter l'option, c'est la résilier.
    if (cible < 1) return refus(409, 'La ligne de crédit garde au moins un numéro : pour l’arrêter, résiliez l’option sur la page Offre de la console.', { code: 'places_invalides' });
    if (cible > PLACES_OPTION_MAX) return refus(409, `Au-delà de ${PLACES_OPTION_MAX} numéros, contactez-nous.`, { code: 'places_max' });
    actuel = option.places;
    periodicite = 'mois';
    prixHtCentimes = TARIFS_HT[vue.devise.code].ligneCredit.mois;
  }
  if (actuel !== depuis) {
    return refus(409, `Le nombre a changé entre-temps (${actuel} aujourd’hui) : demandez à votre IA un nouveau bouton.`, { code: 'quantite_changee' });
  }
  return { ok: true, valeur: { type: 'quantite_offre', objet, depuis, cible, nom: QUANTITES[objet].nom, prixHtCentimes, periodicite, paiementAOuvrir, ...horsEuro(vue) } };
}

const suiteDuNumero = (vue: VueOffre): SuiteDuNumero => (vue.suiteDuNumero === null ? null : vue.suiteDuNumero.rendreNumero ? 'rendu' : 'facture');

/** La résiliation relue : un Pro en cours, et rien à refaire (déjà résilié, ou rien à annuler). */
async function releverResiliation(deps: DepsEnvoisAuOui, tenant: string, resilier: unknown): Promise<Issue<EnvoiGarde>> {
  if (typeof resilier !== 'boolean') return refus(400, 'resilier : true ou false');
  const vue = await deps.offre.vue(tenant);
  const a = vue.abonnement;
  if (a === null || a.statut === 'termine') return refus(409, 'Cet espace n’a pas de formule Pro en cours.', { code: 'aucun_pro' });
  const formule = a.formule === 'solo' ? 'Solo' : 'Pro';
  // La fin posée, et non le statut : un Pro en retard de paiement garde son statut même résilié.
  if (resilier && a.finPrevueLe !== null) {
    return refus(409, `La formule ${formule} est déjà résiliée : elle s’arrête le ${dateDeParis(a.finPrevueLe)}.`, { code: 'deja_resiliee' });
  }
  if (!resilier && a.finPrevueLe === null) return refus(409, `La formule ${formule} n’est pas résiliée : il n’y a rien à annuler.`, { code: 'aucune_resiliation' });
  // Ce que la confirmation de la page Offre dit aussi : la fin (celle de l'essai qui court, sinon la prochaine échéance),
  // l'essai (rien n'est prélevé), et ce que devient le numéro fourni.
  return {
    ok: true,
    valeur: {
      // Un Solo se résilie par le même geste (`proVivant`), et la page le nomme. Le Pro ne porte rien de plus : un bouton préparé
      // avant garde le même état relu.
      ...(a.formule === 'solo' ? { formule: 'solo' as const } : {}),
      type: 'resiliation_pro', resilier, nom: `la formule ${formule}`, finLe: resilier ? (a.essaiFinLe ?? a.prochaineEcheanceLe) : a.finPrevueLe,
      enEssai: a.essaiFinLe !== null, numero: suiteDuNumero(vue), ...horsEuro(vue),
    },
  };
}

/** Le démarrage relu : un essai qui court, et pas de résiliation programmée (le client a dit ne pas vouloir payer). */
async function releverDemarrage(deps: DepsEnvoisAuOui, tenant: string): Promise<Issue<EnvoiGarde>> {
  const vue = await deps.offre.vue(tenant);
  const a = vue.abonnement;
  if (a === null || a.statut === 'termine') return refus(409, 'Cet espace n’a pas de formule Pro en cours.', { code: 'aucun_pro' });
  if (a.essaiFinLe === null) return refus(409, 'Votre formule Pro est déjà payée : il n’y a rien à démarrer.', { code: 'pas_en_essai' });
  if (a.finPrevueLe !== null) {
    return refus(409, 'Votre formule Pro est programmée pour s’arrêter à la fin de l’essai : annulez la résiliation (set_pro_cancellation) pour la démarrer maintenant.',
      { code: 'resiliation_programmee' });
  }
  // Le prix de la formule pour sa période, comme la confirmation de la page Offre : jamais le montant du prélèvement, qu'un
  // code promo rendrait faux.
  const prixHtCentimes = vue.prixPro === null ? null : a.periodicite === 'an' ? vue.prixPro.anCentimes : vue.prixPro.moisCentimes;
  return { ok: true, valeur: { type: 'demarrer_pro', nom: 'la formule Pro', essaiFinLe: a.essaiFinLe, prixHtCentimes, periodicite: a.periodicite, ...horsEuro(vue) } };
}

/**
 * La descente vers le Solo est-elle posée ? 🔴 La marque ET la fin du Pro : la marque s'écrit avant la résiliation chez Stripe
 * (`programmerLaDescente`), et une copie arrêtée entre les deux la laisse seule, sur un Pro qui se renouvelle toujours.
 */
const descenteProgrammee = (a: VueOffre['abonnement']): boolean => a !== null && a.descenteSolo && a.finPrevueLe !== null;

/**
 * Le changement de formule relu, à la préparation et au clic : jugé par la porte qui l'exécutera (`jugerChangementDeFormule`,
 * ses refus et le prix relu chez Stripe), et les dates de l'abonnement que la page Offre montre.
 */
async function releverChangementDeFormule(deps: DepsEnvoisAuOui, tenant: string, d: Extract<DemandeEnvoi, { type: 'changer_formule' }>): Promise<Issue<EnvoiGarde>> {
  const { vers, periodicite } = d;
  const vue = await deps.offre.vue(tenant);
  const a = vue.abonnement;
  const finLe = a === null ? null : a.finPrevueLe ?? a.prochaineEcheanceLe;
  if (vers === 'solo' && descenteProgrammee(a)) {
    return refus(409, `Le passage en formule Solo est déjà programmé${finLe === null ? '' : ` pour le ${dateDeParis(finLe)}`}.`, { code: 'descente_deja_programmee' });
  }
  const j = await deps.offre.formule.juger(tenant, vers, periodicite);
  if (!j.ok) return j;
  const { devise, prixHtCentimes, reprise } = j.valeur;
  return {
    ok: true,
    valeur: {
      type: 'changer_formule', vers, periodicite, nom: `la formule ${NOM_FORMULE[vers]}`, prixHtCentimes, finLe, reprise,
      numero: vers === 'solo' ? suiteDuNumero(vue) : null, ...horsEuro({ devise: { code: devise } }),
    },
  };
}

/** Le refus d'une fonction de l'offre, tel quel : sa phrase, son code, et l'adresse d'une facture à régler s'il en donne une. */
function refusDeLOffre(r: Refus): ResultatAction {
  const code = typeof r.details?.code === 'string' ? r.details.code : 'refuse';
  // Une facture à régler (un paiement qui attend, une carte qui demande une authentification) : son lien, que la page ouvre
  // au lieu d'inviter à redemander un bouton, qui facturerait l'ajout une seconde fois.
  const url = typeof r.details?.url === 'string' && r.details.url.startsWith('https://') ? r.details.url : null;
  return url === null ? { ok: false, code, message: r.erreur } : { ok: false, code, message: r.erreur, url };
}

/**
 * Le pas, par la MÊME fonction que l'écran, au nom de l'administrateur qui clique. 🔴 Rejouable sans double effet : une
 * reprise trouve la quantité déjà à `cible` et ne facture rien de plus (`changerSieges`, `changerPacksContacts`,
 * `changerPlaces` : « déjà fait » rend la quantité relue) ; le premier pack d'un Business rend une nouvelle page de
 * paiement, qui ne prélève rien tant qu'elle n'est pas réglée.
 */
async function executerQuantite(deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'quantite_offre' }>, payeur: string): Promise<ResultatAction> {
  const demande = { depuis: g.depuis, cible: g.cible };
  const p = deps.offre.paiements;
  if (g.objet === 'sieges') {
    const r = await p.sieges(tenant, demande, payeur);
    return r.ok ? { ok: true, etat: 'quantite_changee', quantite: r.valeur.sieges } : refusDeLOffre(r);
  }
  if (g.objet === 'packs') {
    const r = await p.packsContacts(tenant, demande, payeur);
    if (!r.ok) return refusDeLOffre(r);
    return 'url' in r.valeur ? { ok: true, etat: 'paiement_a_regler', url: r.valeur.url } : { ok: true, etat: 'quantite_changee', quantite: r.valeur.packs };
  }
  const r = await deps.offre.places(tenant, demande, payeur);
  return r.ok ? { ok: true, etat: 'quantite_changee', quantite: r.valeur.places } : refusDeLOffre(r);
}

/**
 * Résilier ou garder, par la MÊME fonction que la page Offre. Déjà fait (une reprise après l'écriture chez Stripe, ou la
 * console entre-temps), rien n'est réécrit.
 */
async function executerResiliation(deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'resiliation_pro' }>, payeur: string): Promise<ResultatAction> {
  const a = (await deps.offre.vue(tenant)).abonnement;
  if (a !== null && (a.finPrevueLe !== null) === g.resilier) {
    return g.resilier ? { ok: true, etat: 'resiliation_programmee', finPrevueLe: a.finPrevueLe } : { ok: true, etat: 'resiliation_annulee' };
  }
  const r = await deps.offre.paiements.resiliation(tenant, g.resilier, payeur);
  if (!r.ok) return refusDeLOffre(r);
  return g.resilier ? { ok: true, etat: 'resiliation_programmee', finPrevueLe: r.valeur.finPrevueLe } : { ok: true, etat: 'resiliation_annulee' };
}

/**
 * Démarrer, par la MÊME fonction que la page Offre (son verrou garde le double clic). 🔴 Une reprise après une coupure le
 * trouve déjà payé (`pas_en_essai`) : rien n'est prélevé une seconde fois.
 */
async function executerDemarrage(deps: DepsEnvoisAuOui, tenant: string, payeur: string): Promise<ResultatAction> {
  const r = await deps.offre.paiements.demarrerPro(tenant, payeur);
  if (r.ok) return { ok: true, etat: 'pro_demarre', paye: r.valeur.paye };
  if (r.details?.code === 'pas_en_essai') return { ok: true, etat: 'pro_deja_demarre' };
  return refusDeLOffre(r);
}

/**
 * Changer de formule, par la porte de la page Offre (`ouvrirPro`). 🔴 Rejouable sans second débit : une reprise trouve la
 * formule déjà changée (en base, ou chez Stripe avant le webhook) et ne refait rien ; sinon la clé d'idempotence de la montée
 * rejoue la première réponse. Une issue inconnue LÈVE, comme une panne : le oui reste accepté, la page propose de reprendre,
 * au lieu de dire « refusé » d'un débit peut-être fait.
 */
async function executerChangementDeFormule(deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'changer_formule' }>, payeur: string, ctx: Pick<ContexteExecution, 'maintenant' | 'accepteeLe'>): Promise<ResultatAction> {
  const a = (await deps.offre.vue(tenant)).abonnement;
  if (a !== null && a.statut !== 'termine' && (a.formule === g.vers || (g.vers === 'solo' && descenteProgrammee(a)))) return { ok: true, etat: 'formule_deja_changee' };
  if (ctx.maintenant - Date.parse(ctx.accepteeLe) > DELAI_DE_REPRISE_INDIVIDUELLE_MS) {
    return {
      ok: false, code: 'trop_tard',
      message: `ce clic, du ${dateDeParis(ctx.accepteeLe)}, date de plus de 23 heures : il ne change plus votre formule, dont le prix et l’échéance ont `
        + 'pu bouger depuis. Regardez votre formule sur la page Offre, puis demandez à votre IA un nouveau bouton si elle n’a pas changé.',
    };
  }
  // Une reprise ne repasse pas par le relevé : un tarif changé depuis le clic ne se débite pas.
  if (TARIFS_HT[g.devise ?? 'eur'][g.vers][g.periodicite] !== g.prixHtCentimes) {
    return { ok: false, code: 'modifiee', message: `le prix de la formule ${NOM_FORMULE[g.vers]} a changé depuis votre clic : rien n’est débité. Demandez à votre IA un nouveau bouton.` };
  }
  const r = await deps.offre.formule.changer(tenant, g.vers, g.periodicite, payeur);
  if (r.ok) return g.vers === 'solo' ? { ok: true, etat: 'descente_programmee', finPrevueLe: r.valeur.descenteLe ?? g.finLe } : { ok: true, etat: 'formule_changee' };
  const code = typeof r.details?.code === 'string' ? r.details.code : '';
  if (code === DEJA_EN_PRO) return { ok: true, etat: 'formule_deja_changee' };
  if (ISSUES_A_REPRENDRE.has(code)) throw new Error(`changement de formule sans réponse de Stripe (${code})`);
  return refusDeLOffre(r);
}

const CLE_INCONNUE = 'clé d’API inconnue ou déjà révoquée dans cet espace (list_api_keys)';
/** La provenance d'un client, entre parenthèses après son nom, avec les mots de la console (`provenanceClient`). */
function provenanceEnFrancais(marque: MarqueClient, hote: string | null): string {
  const p = provenanceClient(marque, hote, (fr) => fr);
  return p === null ? '' : ` (${p})`;
}
const APPLICATION_INCONNUE = 'application inconnue ou déjà révoquée dans cet espace (list_authorized_apps)';

/**
 * La clé relue (B10, livraison 6b) : DANS l'espace, pas encore révoquée ; ce qui en est montré. Elle se cherche dans la
 * liste de l'espace : un identifiant d'ailleurs, ou mal formé, ne s'y trouve pas.
 */
async function releverRevocationCle(deps: DepsEnvoisAuOui, tenant: string, cle: string): Promise<Issue<EnvoiGarde>> {
  const k = (await deps.revocations.cles.listByTenant(tenant)).find((x) => x.id === cle);
  if (!k || k.revokedAt !== null) return refus(404, CLE_INCONNUE);
  const a = k.application;
  return {
    ok: true,
    valeur: {
      type: 'revocation_cle', cle, nom: `la clé d’API « ${k.name} »`, cleNom: k.name,
      application: a ? { nom: a.nom, marque: a.marque, hote: a.hote } : null,
      aServi: k.lastUsedAt !== null, relais: k.scopes.includes(DROIT_RELAIS),
    },
  };
}

const MEMBRE_INCONNU = 'membre introuvable dans cet espace (list_members)';

/** Un refus d'une limite de l'offre (un administrateur de trop, plus de siège), avec le siège qui la lèverait s'il suffit. */
function refusDeLimite(e: LimiteOffreError): Refus {
  const l = corpsRefusLimite(e);
  return refus(STATUT_REFUS_OFFRE, l.error, { code: l.code, limite: l.limite, max: l.max, upgradeUrl: l.upgradeUrl, ...(l.siege ? { siege: l.siege } : {}) });
}

/**
 * L'invitation relue (B10, livraison 6c), par la saisie de Compte & équipe (`lireInvitation`) : une adresse qui n'a pas
 * déjà un compte dans l'espace, et une place pour elle (sinon le refus de l'offre, avec le siège qui la lèverait) ; le rôle
 * qu'elle donnera, relu au clic.
 */
async function releverInvitation(
  deps: DepsEnvoisAuOui, tenant: string, d: Extract<DemandeEnvoi, { type: 'invitation_membre' }>,
): Promise<Issue<EnvoiGarde>> {
  const lu = lireInvitation({ email: d.email, role: d.role, name: d.nom });
  if (!lu.ok) return lu;
  const { email, role, nom } = lu.valeur;
  if ((await deps.equipe.users.list(tenant)).some((u) => u.email.toLowerCase() === email)) {
    return refus(409, 'cette adresse a déjà un compte dans l’espace, invitation en attente comprise (list_members)');
  }
  let roleEffectif: string;
  try {
    roleEffectif = await deps.equipe.users.roleDInvitation(tenant, role);
  } catch (err) {
    if (err instanceof LimiteOffreError) return refusDeLimite(err);
    throw err;
  }
  return { ok: true, valeur: { type: 'invitation_membre', nom: 'une invitation à rejoindre l’équipe', destinataire: { email, nom }, role, roleEffectif } };
}

/**
 * Le membre relu (B10, livraison 6c), DANS l'espace : pour être nommé administrateur, il ne l'est pas déjà ; pour être
 * réactivé, son compte est désactivé.
 */
async function releverMembre(
  deps: DepsEnvoisAuOui, tenant: string, type: 'promotion_admin' | 'reactivation_membre' | 'retrait_membre', membre: string,
): Promise<Issue<EnvoiGarde>> {
  const u = (await deps.equipe.users.list(tenant)).find((x) => x.id === membre);
  if (!u) return refus(404, MEMBRE_INCONNU);
  if (u.agence) return REFUS_COMPTE_AGENCE;
  // Le rôle que le membre a VRAIMENT : en formule Pro, tout membre est administrateur (`roleEffectif`), et les rôles se
  // règlent en Business, comme la console le refuse.
  // La vue dit l'offre sous son nom public (« free » pour la `base`), que `roleEffectif` prend sous son nom interne.
  const publique = (await deps.offre.vue(tenant)).offre;
  const offre = publique === 'free' ? 'base' : publique;
  if (type === 'promotion_admin' && offre === 'pro') {
    return refus(409, 'En Pro, tous les membres sont administrateurs : les rôles se règlent en Business.', { code: 'roles_en_business' });
  }
  if (type === 'promotion_admin' && u.role === 'admin') return refus(409, 'ce membre est déjà administrateur (list_members)');
  if (type === 'reactivation_membre' && !u.disabled) return refus(409, 'ce compte est actif : rien à réactiver (list_members)');
  const nom = type === 'promotion_admin' ? 'un membre nommé administrateur' : type === 'reactivation_membre' ? 'un compte réactivé' : 'un membre retiré';
  return {
    ok: true,
    valeur: { type, nom, membre, destinataire: { email: u.email, nom: u.name }, role: u.role, roleEffectif: roleEffectif(offre, u.role), desactive: u.disabled },
  };
}

/** Ce que Compte & équipe dit d'un rôle. */
const ROLE_LU: Readonly<Record<string, string>> = { admin: 'administrateur', manager: 'manager', agent: 'agent' };
const roleLu = (role: string): string => ROLE_LU[role] ?? role;
/**
 * La personne visée, par son ADRESSE d'abord (le nom se change sans le oui, `rename_member`), puis le nom affiché, sans
 * guillemets, sauts de ligne ni caractères de direction qui le feraient passer pour une autre adresse.
 */
const NOM_DEGUISE = /[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069«»"“”„‹›]/g;
const quiEst = (p: { email: string; nom: string | null }): string => {
  const nom = (p.nom ?? '').replace(NOM_DEGUISE, '').trim();
  return nom === '' ? `« ${p.email} »` : `« ${p.email} » (${nom})`;
};
const ACCES_ADMIN = 'Un administrateur a accès à tout : l’offre et sa facturation, les clés d’API, l’équipe.';

/** Une reprise qui ne trouve plus le destinataire : la mise en ligne, trop ancienne, en a été effacée. */
const EFFACE_EQUIPE: ResultatAction = { ok: false, code: 'efface', message: 'le détail de cette action a été effacé : préparez-la à nouveau' };

/**
 * L'invitation, par la MÊME fonction que Compte & équipe, au nom de l'administrateur qui clique (celui que l'e-mail et la
 * page de l'invitation nomment). 🔴 Rejouable sans double effet : une reprise trouve le compte en attente déjà créé et
 * n'envoie pas un second e-mail.
 */
async function executerInvitation(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'invitation_membre' }>, auteur: { auth: { userId: string } }, audit: AuditSink,
): Promise<ResultatAction> {
  if (!g.destinataire) return EFFACE_EQUIPE;
  const email = g.destinataire.email;
  try {
    const r = await inviterMembre({ ...deps.equipe.invitation, users: deps.equipe.users, audit }, tenant, { email, role: g.role, nom: g.destinataire.nom }, auteur);
    if (r.ok) return { ok: true, etat: 'invite', emailEnvoye: r.valeur.emailSent };
    // 409 : le compte existe déjà. 429 : le plafond du jour de l'agence, qui se lit avant lui ; une reprise le trouve plein et
    // doit pourtant dire « déjà invité », pas « refusé ».
    if ((r.statut === 409 || r.statut === 429) && (await deps.equipe.users.list(tenant)).some((u) => u.email.toLowerCase() === email)) {
      return { ok: true, etat: 'deja_invite' };
    }
    return { ok: false, code: 'refuse', message: r.erreur };
  } catch (err) {
    if (err instanceof LimiteOffreError) {
      const l = corpsRefusLimite(err);
      return { ok: false, code: l.code, message: l.error };
    }
    throw err;
  }
}

/**
 * Nommer administrateur, réactiver ou retirer, par les MÊMES fonctions que Compte & équipe, au nom de l'administrateur qui
 * clique (pas sur lui-même, un administrateur actif au moins). 🔴 Rejouable sans double effet : une reprise qui trouve le
 * geste déjà fait le dit, sans rien refaire ni journaliser.
 */
async function executerMembre(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'promotion_admin' | 'reactivation_membre' | 'retrait_membre' }>,
  auteur: { auth: { userId: string } }, audit: AuditSink,
): Promise<ResultatAction> {
  if (!g.destinataire) return EFFACE_EQUIPE;
  const d = { users: deps.equipe.users, audit };
  const refuse = (r: Refus): ResultatAction => ({ ok: false, code: typeof r.details?.code === 'string' ? r.details.code : 'refuse', message: r.erreur });
  try {
    if (g.type === 'retrait_membre') {
      const r = await retirerMembre(d, tenant, g.membre, auteur);
      if (r.ok) return { ok: true, etat: 'membre_retire' };
      // Parti depuis le relevé du clic : par l'exécution qu'une coupure a interrompue, ou par la console.
      return r.statut === 404 ? { ok: true, etat: 'deja_retire' } : refuse(r);
    }
    const u = (await deps.equipe.users.list(tenant)).find((x) => x.id === g.membre);
    if (!u) return { ok: false, code: 'not_found', message: MEMBRE_INCONNU };
    if (g.type === 'promotion_admin') {
      if (u.role === 'admin') return { ok: true, etat: 'deja_admin' };
      const r = await changerRoleMembre(d, tenant, g.membre, { role: 'admin' }, auteur);
      return r.ok ? { ok: true, etat: 'admin_nomme' } : refuse(r);
    }
    if (!u.disabled) return { ok: true, etat: 'deja_actif' };
    const r = await changerEtatMembre(d, tenant, g.membre, { disabled: false }, auteur);
    return r.ok ? { ok: true, etat: 'membre_reactive' } : refuse(r);
  } catch (err) {
    if (err instanceof LimiteOffreError) {
      const l = corpsRefusLimite(err);
      return { ok: false, code: l.code, message: l.error };
    }
    throw err;
  }
}

const AUCUN_NUMERO = 'aucun numéro rattaché à cet espace';
const NOM_DU_NUMERO = 'le numéro de l’espace';

/** Le numéro relu (B10, livraison 6d) : il existe, et il n'est pas déjà dans l'état demandé. */
async function releverLienDuNumero(deps: DepsEnvoisAuOui, tenant: string, type: 'delier_numero' | 'relier_numero'): Promise<Issue<EnvoiGarde>> {
  const n = await deps.numero.numeroDeLEspace(tenant);
  if (n === null) return refus(404, AUCUN_NUMERO);
  if (type === 'delier_numero' && n.delieLe !== null) return refus(409, 'le numéro est déjà délié : rien ne part, rien ne s’enregistre');
  if (type === 'relier_numero' && n.delieLe === null) return refus(409, 'le numéro est relié : rien à relier');
  // Une coexistence coupée par Meta ne se relie pas d'un clic (tâche 6) : Claude ne prépare pas un oui qui échouerait.
  if (type === 'relier_numero' && n.coexistenceCoupeeLe !== undefined) return refus(409, MESSAGE_COEXISTENCE_COUPEE, { cause: 'coexistence_coupee' });
  return {
    ok: true,
    valeur: type === 'delier_numero'
      ? { type: 'delier_numero', nom: NOM_DU_NUMERO, phoneNumberId: n.id, destinataire: n.displayPhoneNumber }
      : { type: 'relier_numero', nom: NOM_DU_NUMERO, phoneNumberId: n.id, destinataire: n.displayPhoneNumber },
  };
}

/** La déconnexion relue (B10, livraison 6d) : le bilan de la confirmation de l'Accueil. */
async function releverDeconnexion(deps: DepsEnvoisAuOui, tenant: string): Promise<Issue<EnvoiGarde>> {
  const b = await deps.numero.bilanDeconnexion(tenant);
  if (b === null) return refus(404, AUCUN_NUMERO);
  return {
    ok: true,
    valeur: {
      type: 'deconnexion_numero', nom: NOM_DU_NUMERO, phoneNumberId: b.phoneNumberId, rattacheLe: b.rattacheLe, destinataire: b.affiche,
      partage: b.partage, jeton: b.jeton,
      numeroFourni: b.numeroFourni !== null, desConversations: b.conversations > 0, campagnesArretees: b.campagnesArretees,
      mbaAllume: b.mbaAllume,
    },
  };
}

/**
 * Délier, relier ou déconnecter, par les MÊMES fonctions que l'Accueil, au nom de l'administrateur qui clique, et la
 * déconnexion sous le MÊME verrou. 🔴 Rejouable sans double effet : une reprise qui trouve le geste fait (par l'exécution
 * qu'une coupure a interrompue, ou par l'Accueil) le dit, sans rien refaire ni journaliser.
 */
async function executerNumero(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'delier_numero' | 'relier_numero' | 'deconnexion_numero' }>,
  auteur: { auth: { userId: string } }, audit: AuditSink,
): Promise<ResultatAction> {
  const d = { ...deps.numero, audit };
  if (g.type === 'deconnexion_numero') {
    // 🔴 Le numéro MONTRÉ, relu sous le verrou : un autre rattaché depuis (une reprise après une coupure) n'est pas touché.
    const r = await deconnecterLeNumero(d, tenant, auteur, { phoneNumberId: g.phoneNumberId, rattacheLe: g.rattacheLe });
    if (r.ok) {
      // Les étapes chez Meta qui ont échoué se disent, comme sur l'Accueil : plus aucun écran ne montre ce numéro.
      const echecsMeta = r.valeur.etapes.filter((e) => e.etat === 'echec' && ETAPES_CHEZ_META.includes(e.etape)).length;
      return { ok: true, etat: 'deconnecte', conversations: r.valeur.conversations, campagnesArretees: r.valeur.campagnesArretees, echecsMeta };
    }
    if (r.statut === 404 || r.details?.cause === 'deja_detache') return { ok: true, etat: 'deja_deconnecte' };
    return { ok: false, code: typeof r.details?.cause === 'string' ? r.details.cause : 'refuse', message: r.erreur };
  }
  const n = await deps.numero.numeroDeLEspace(tenant);
  if (n === null) return { ok: false, code: 'not_found', message: AUCUN_NUMERO };
  // 🔴 Un autre numéro rattaché depuis (une reprise après une coupure) : jamais celui qui n'a pas été montré.
  if (n.id !== g.phoneNumberId) {
    return { ok: false, code: 'numero_change', message: 'le numéro de l’espace a changé depuis le clic : rien n’a été fait, préparez le geste à nouveau' };
  }
  if (g.type === 'delier_numero') {
    if (n.delieLe !== null) return { ok: true, etat: 'deja_delie' };
    const r = await delierLeNumero(d, tenant, auteur);
    return r.ok ? { ok: true, etat: 'delie', campagnesEnPause: r.valeur.campagnesEnPause } : { ok: false, code: 'not_found', message: r.erreur };
  }
  if (n.delieLe === null) return { ok: true, etat: 'deja_relie' };
  const r = await relierLeNumero(d, tenant, auteur);
  return r.ok
    ? { ok: true, etat: 'relie', campagnesReprises: r.valeur.campagnesReprises, campagnesReprogrammees: r.valeur.campagnesReprogrammees }
    // La coupure arrivée entre le oui et le clic se dit par sa cause, pas comme un numéro introuvable.
    : { ok: false, code: typeof r.details?.cause === 'string' ? r.details.cause : 'not_found', message: r.erreur };
}

/** L'hôte d'une adresse de webhook, ce que la page en montre : l'adresse entière peut porter un secret. */
const WEBHOOK_INTROUVABLE = 'webhook introuvable dans cet espace (list_incoming_webhooks)';
/** Ce que la page nomme d'un réglage qui change, dans l'ordre où elle le dit. */
const CHAMPS_DU_REGLAGE: ReadonlyArray<readonly [keyof WebhookInput, string]> = [
  ['name', 'son nom'], ['enabled', 'son allumage'], ['workflowId', 'le scénario lancé'], ['startNodeId', 'le bloc de départ'],
  ['cooldownSeconds', 'l’anti-rebond'], ['mapping', 'ce qu’il range'], ['createContact', 'la création des numéros inconnus'],
  ['optIn', 'le consentement déclaré'],
];

/**
 * Le changement relu (B10, livraison 7a) : le webhook existe DANS l'espace, le corps donne un réglage valide (les MÊMES
 * contrôles que l'écran, `preparerConfigurationWebhook`), et le scénario qu'il lance existe, par le MÊME filtre que le
 * dépôt (le Builder).
 */
async function releverConfigurationWebhook(
  deps: DepsEnvoisAuOui, tenant: string, webhook: string, changements: Record<string, unknown>,
): Promise<Issue<EnvoiGarde>> {
  const actuel = estUuid(webhook) ? await deps.webhooks.depot.get(tenant, webhook) : null;
  if (!actuel) return refus(404, WEBHOOK_INTROUVABLE);
  const p = preparerConfigurationWebhook({ saisie: changements, actuel });
  if (!p.ok) return refus(400, p.error);
  const vise = p.input.workflowId;
  const scenario = vise === null ? null : estUuid(vise) ? await deps.webhooks.depot.scenarioBranchable(tenant, vise) : null;
  if (vise !== null && scenario === null) return refus(400, SCENARIO_INCONNU);
  return {
    ok: true,
    valeur: {
      type: 'configuration_webhook', nom: 'un webhook entrant modifié', webhook, webhookNom: actuel.name, changements, reglage: p.input,
      scenarioNom: scenario?.nom ?? null, publie: scenario?.publie ?? false,
      campagne: await deps.webhooks.depot.campagneRattachee(tenant, webhook), secret: actuel.hasSecret,
      branchement: vise !== null && vise !== actuel.workflowId, allumage: p.input.enabled && !actuel.enabled,
      change: CHAMPS_DU_REGLAGE.filter(([k]) => canonique(p.input[k]) !== canonique(actuel[k])).map(([, nom]) => nom),
    },
  };
}

/**
 * La suppression ou le retrait du secret, relus : le webhook existe DANS l'espace ; aucune campagne vivante ne s'en
 * nourrit (la règle du dépôt, dite avant le clic, qu'il redit sous verrou) ; il a un secret à retirer.
 */
async function releverWebhook(
  deps: DepsEnvoisAuOui, tenant: string, type: 'suppression_webhook' | 'retrait_secret_webhook', webhook: string,
): Promise<Issue<EnvoiGarde>> {
  const actuel = estUuid(webhook) ? await deps.webhooks.depot.get(tenant, webhook) : null;
  if (!actuel) return refus(404, WEBHOOK_INTROUVABLE);
  const campagne = await deps.webhooks.depot.campagneRattachee(tenant, webhook);
  const scenarioNom = actuel.workflowId === null ? null : (await deps.webhooks.depot.scenarioBranchable(tenant, actuel.workflowId))?.nom ?? null;
  if (type === 'suppression_webhook') {
    if (campagne !== null) return refus(409, messageCampagneVivante(campagne));
    return { ok: true, valeur: { type, nom: 'un webhook entrant supprimé', webhook, webhookNom: actuel.name, scenarioNom } };
  }
  if (!actuel.hasSecret) return refus(409, 'ce webhook n’a pas de secret : rien à retirer');
  return {
    ok: true,
    valeur: { type, nom: 'le secret d’un webhook entrant retiré', webhook, webhookNom: actuel.name, scenarioNom, campagne, actif: actuel.enabled },
  };
}

/**
 * Changer, supprimer ou retirer le secret d'un webhook, par les MÊMES fonctions que l'écran Webhooks, au nom de
 * l'administrateur qui clique. Un geste déjà fait (par l'exécution qu'une coupure a interrompue, ou par l'écran) le dit,
 * sans rien refaire ni journaliser. 🔴 Puis le relevé REJOUÉ (une reprise ne repasse pas par celui du clic) : tout ce que
 * la page a montré (le réglage, le scénario, la campagne, le secret, le nom, l'allumage) doit être encore vrai, sinon rien
 * n'est fait. Et le réglage écrit est celui MONTRÉ (`reglageAEcrire`), jamais le corps partiel refusionné sur un état relu.
 */
async function executerWebhook(
  deps: DepsEnvoisAuOui, tenant: string,
  g: Extract<EnvoiGarde, { type: 'configuration_webhook' | 'suppression_webhook' | 'retrait_secret_webhook' }>,
  auteur: { auth: { userId: string } }, audit: AuditSink,
): Promise<ResultatAction> {
  const d = { webhooks: deps.webhooks.depot, baseUrl: deps.webhooks.baseUrl, audit };
  const actuel = await deps.webhooks.depot.get(tenant, g.webhook);
  if (!actuel) {
    return g.type === 'suppression_webhook'
      ? { ok: true, etat: 'webhook_deja_supprime' }
      : { ok: false, code: 'not_found', message: 'le webhook n’existe plus : ce bouton n’a rien fait' };
  }
  if (g.type === 'retrait_secret_webhook' && !actuel.hasSecret) return { ok: true, etat: 'secret_deja_retire' };
  // Le nom à part : écrit par l'exécution coupée puis renommé depuis, le réglage montré est bien celui en place.
  if (g.type === 'configuration_webhook' && memeReglage(actuel, g.reglage)) return { ok: true, etat: 'webhook_deja_modifie' };
  const releve = g.type === 'configuration_webhook'
    ? await releverConfigurationWebhook(deps, tenant, g.webhook, g.changements)
    : await releverWebhook(deps, tenant, g.type, g.webhook);
  if (!releve.ok || canonique(releve.valeur) !== canonique(g)) {
    return { ok: false, code: 'modifiee', message: 'le webhook a changé depuis votre clic : ce bouton n’a rien fait. Demandez à votre IA un nouveau bouton.' };
  }
  if (g.type === 'suppression_webhook') {
    const r = await supprimerWebhook(d, tenant, g.webhook, auteur);
    if (r.ok) return { ok: true, etat: 'webhook_supprime' };
    return r.statut === 404 ? { ok: true, etat: 'webhook_deja_supprime' } : { ok: false, code: 'refuse', message: r.erreur };
  }
  if (g.type === 'retrait_secret_webhook') {
    const r = await retirerSecretWebhook(d, tenant, g.webhook, auteur);
    return r.ok ? { ok: true, etat: 'secret_retire' } : { ok: false, code: 'not_found', message: r.erreur };
  }
  try {
    const r = await modifierWebhook(d, tenant, g.webhook, reglageAEcrire(g.reglage, g.changements.mapping !== undefined), auteur);
    return r.ok ? { ok: true, etat: 'webhook_modifie' } : { ok: false, code: r.statut === 404 ? 'not_found' : 'refuse', message: r.erreur };
  } catch (err) {
    // Allumé avec un scénario, il compte dans la limite d'automations de l'offre (`verifierPlaceAutomation`).
    if (err instanceof LimiteOffreError) {
      const l = corpsRefusLimite(err);
      return { ok: false, code: l.code, message: l.error };
    }
    throw err;
  }
}

const BOITE_INTROUVABLE = 'boîte d’envoi introuvable dans cet espace (list_email_accounts)';
const MODELE_EMAIL_INTROUVABLE = 'modèle d’e-mail introuvable dans cet espace (list_email_templates)';
/** Ce que la page nomme d'un modèle d'e-mail qui change. */
const CHAMPS_DU_MODELE: ReadonlyArray<readonly [keyof EmailTemplateInput, string]> = [
  ['name', 'son nom'], ['format', 'son format'], ['subject', 'le sujet'], ['body', 'le corps'],
];
/**
 * Le plus long passage changé du sujet ou du corps d'un modèle que la page du oui montre. 🔴 Elle le montre EN ENTIER ou ne
 * se prépare pas : un corps coupé à 1 500 caractères cachait ce qui partirait au-delà (relecture de la livraison 7b).
 */
const PASSAGE_MONTRE_MAX = 3000;
/** Le texte inchangé montré de part et d'autre d'un passage changé, pour le situer. */
const CONTEXTE_MONTRE = 60;

/** La boîte relue (B10, livraison 7b) : elle existe DANS l'espace, avec les scénarios qui l'utilisent. */
async function releverSuppressionBoite(deps: DepsEnvoisAuOui, tenant: string, boite: string): Promise<Issue<EnvoiGarde>> {
  const b = estUuid(boite) ? await deps.email.comptes.getById(tenant, boite) : null;
  if (!b) return refus(404, BOITE_INTROUVABLE);
  return {
    ok: true,
    valeur: {
      type: 'suppression_boite_email', nom: 'une boîte d’envoi supprimée', boite, boiteNom: b.label, adresse: b.fromAddress,
      scenarios: await deps.email.comptes.scenariosQuiEnvoient(tenant, boite),
    },
  };
}

/**
 * Le modèle relu (B10, livraison 7b) : il existe DANS l'espace ; une modification donne un contenu valide (les MÊMES
 * contrôles que l'écran, `templatePatch`), relu en entier avant et après, avec les scénarios qui l'envoient. Un passage
 * changé que la page ne saurait montrer en entier ne se prépare pas.
 */
async function releverModeleEmail(
  deps: DepsEnvoisAuOui, tenant: string, type: 'modification_modele_email' | 'suppression_modele_email', modele: string,
  changements: Record<string, unknown>,
): Promise<Issue<EnvoiGarde>> {
  const m = estUuid(modele) ? await deps.email.modeles.getById(tenant, modele) : null;
  if (!m) return refus(404, MODELE_EMAIL_INTROUVABLE);
  const scenarios = await deps.email.modeles.scenariosQuiEnvoient(tenant, modele);
  if (type === 'suppression_modele_email') {
    return { ok: true, valeur: { type, nom: 'un modèle d’e-mail supprimé', modele, modeleNom: m.name, scenarios } };
  }
  const p = templatePatch.safeParse(changements);
  if (!p.success) return refus(400, 'modèle invalide');
  const avant: EmailTemplateInput = { name: m.name, format: m.format, subject: m.subject, body: m.body };
  const apres: EmailTemplateInput = {
    name: p.data.name ?? m.name, format: p.data.format ?? m.format, subject: p.data.subject ?? m.subject, body: p.data.body ?? m.body,
  };
  const tropLong = changementTropLong(avant, apres);
  if (tropLong !== null) return refus(409, tropLong);
  return { ok: true, valeur: { type, nom: 'un modèle d’e-mail modifié', modele, changements, avant, apres, scenarios } };
}

/**
 * Supprimer une boîte, modifier ou supprimer un modèle d'e-mail, par les MÊMES fonctions que les écrans, au nom de
 * l'administrateur qui clique. Un geste déjà fait le dit, sans rien refaire. 🔴 Puis le relevé REJOUÉ : ce que la page a
 * montré (le nom, l'adresse, le contenu, les scénarios touchés) doit être encore vrai, sinon rien n'est fait. Et le contenu
 * écrit est celui MONTRÉ, entier, jamais le corps partiel refusionné sur un modèle relu (la leçon de la livraison 7a).
 */
async function executerEmail(
  deps: DepsEnvoisAuOui, tenant: string,
  g: Extract<EnvoiGarde, { type: 'suppression_boite_email' | 'modification_modele_email' | 'suppression_modele_email' }>,
  auteur: { auth: { userId: string } }, audit: AuditSink,
): Promise<ResultatAction> {
  const change: ResultatAction = {
    ok: false, code: 'modifiee', message: 'ce que la page montrait a changé depuis votre clic : ce bouton n’a rien fait. Demandez à votre IA un nouveau bouton.',
  };
  if (g.type === 'suppression_boite_email') {
    if (!(await deps.email.comptes.getById(tenant, g.boite))) return { ok: true, etat: 'boite_deja_supprimee' };
    const releve = await releverSuppressionBoite(deps, tenant, g.boite);
    if (!releve.ok || canonique(releve.valeur) !== canonique(g)) return change;
    const r = await supprimerBoite({ accounts: deps.email.comptes, resolver: deps.email.resolver, audit, revocationGmail: deps.email.revocationGmail }, tenant, g.boite, auteur);
    return r.ok ? { ok: true, etat: 'boite_supprimee' } : { ok: true, etat: 'boite_deja_supprimee' };
  }
  const m = await deps.email.modeles.getById(tenant, g.modele);
  if (!m) {
    return g.type === 'suppression_modele_email'
      ? { ok: true, etat: 'modele_email_deja_supprime' }
      : { ok: false, code: 'not_found', message: 'le modèle n’existe plus : ce bouton n’a rien fait' };
  }
  if (g.type === 'modification_modele_email' && CHAMPS_DU_MODELE.every(([k]) => m[k] === g.apres[k])) {
    return { ok: true, etat: 'modele_email_deja_modifie' };
  }
  const releve = await releverModeleEmail(deps, tenant, g.type, g.modele, g.type === 'modification_modele_email' ? g.changements : {});
  if (!releve.ok || canonique(releve.valeur) !== canonique(g)) return change;
  if (g.type === 'suppression_modele_email') {
    const r = await supprimerModeleEmail({ templates: deps.email.modeles }, tenant, g.modele);
    return r.ok ? { ok: true, etat: 'modele_email_supprime' } : { ok: true, etat: 'modele_email_deja_supprime' };
  }
  const r = await modifierModeleEmail({ templates: deps.email.modeles }, tenant, g.modele, g.apres);
  if (r.ok) return { ok: true, etat: 'modele_email_modifie' };
  // Un nom pris entre-temps par un autre modèle (409) n'est pas un modèle disparu.
  return { ok: false, code: r.statut === 409 ? 'conflict' : 'not_found', message: `${r.erreur} : ce bouton n’a rien écrit` };
}

/** Ce que la page d'un formulaire JSON en montre, lu chez Meta (lot « parité du lot 1 », point 5). */
export interface FormulaireJsonLu {
  /** Ses écrans, dans l'ordre, par leur titre (ou leur identifiant). */
  ecrans: string[];
  /** Ce qu'il renvoie, et le champ où chaque réponse s'enregistre ; `null` : là où le bloc Formulaire d'un scénario la range. */
  sorties: Array<{ cle: string; libelle: string; champ: string | null }>;
  /** Il appelle un serveur (`data_exchange`) : un formulaire fait dans WhatsApp Manager peut le faire, Messaging Me n'en sert pas. */
  appelleUnServeur: boolean;
}

const FORMULAIRE_INTROUVABLE = 'formulaire introuvable dans cet espace (list_whatsapp_forms)';
/** L'identifiant d'un formulaire : celui de Meta (des chiffres), ou le nôtre pour un formulaire né sans WhatsApp. */
const estIdFormulaire = (s: string): boolean => ID_FORMULAIRE.test(s);
/** L'empreinte du contenu entier d'un formulaire : ses écrans (les images comprises), son rangement, son bouton final. */
const empreinteDuContenu = (f: FlowRow): string =>
  createHash('sha256').update(canonique({ screens: f.screens, mapping: f.mapping, cta: f.cta })).digest('hex');

/**
 * La publication relevée (B10, livraison 7c) : un brouillon de l'espace dont nous connaissons le contenu (un formulaire
 * construit dans WhatsApp Manager ne se montrerait pas), lu comme Claude le lit, avec l'empreinte de son contenu entier
 * et les scénarios qui l'envoient.
 */
async function releverPublicationFormulaire(
  deps: DepsEnvoisAuOui, tenant: string, formulaire: string, auClic = false,
): Promise<Issue<EnvoiGarde>> {
  const f = estIdFormulaire(formulaire) ? await deps.formulaires.flows.getById(formulaire, tenant) : null;
  if (!f) return refus(404, FORMULAIRE_INTROUVABLE);
  if (f.status === 'PUBLISHED') return refus(409, 'ce formulaire est déjà publié');
  if (!f.screens || !f.ref) return releverFormulaireJson(deps, tenant, f, auClic);
  return {
    ok: true,
    valeur: {
      type: 'publication_formulaire', nom: 'un formulaire publié', formulaire, formulaireNom: f.name,
      ecrans: ecransLisibles(f.screens, f.mapping ?? {}), cta: f.cta,
      contenu: empreinteDuContenu(f),
      scenarios: await deps.formulaires.flows.scenariosQuiEnvoient(tenant, formulaire),
    },
  };
}

/**
 * LA PUBLICATION D'UN FORMULAIRE ÉCRIT EN JSON (lot « parité du lot 1 », point 5) : la console le publie sans le montrer ;
 * le oui le relit CHEZ META, seul endroit où vit son contenu, UNE fois par relevé (`flowJson`, le JSON brut), en montre
 * les écrans, ce qu'il renvoie, s'il appelle un serveur, et en garde l'empreinte : le clic relit Meta, et un JSON changé
 * depuis rend le clic caduc. 🔴 Au clic, une lecture ratée chez Meta est une PANNE : elle lève, et le oui reste reprenable
 * (leçon de la 7.5) ; à la préparation, un refus 503, que l'acceptation dit de recliquer. 🔴 Un JSON qui porte la clé
 * interne `_ref` est refusé (relecture de P2) : c'est elle qui décide où vont ses réponses (`findByRef`), celles d'un
 * autre formulaire, comme sa création le refuse depuis le 2026-12-04 (`porteUnRefInterne`).
 */
async function releverFormulaireJson(deps: DepsEnvoisAuOui, tenant: string, f: FlowRow, auClic: boolean): Promise<Issue<EnvoiGarde>> {
  let json: unknown;
  try {
    json = await (await deps.formulaires.meta.flowClientForTenant(tenant)).flowJson(f.id);
  } catch (err) {
    if (auClic) throw err;
    journaliser('warn', 'mise_en_ligne_formulaire_json_illisible', { tenantId: tenant, flowId: f.id, err });
    return refus(503, 'Meta ne rend pas ce formulaire pour l’instant');
  }
  if (porteUnRefInterne(json)) {
    return refus(409, 'ce formulaire porte la clé interne « _ref » d’un formulaire du constructeur (une copie faite dans WhatsApp Manager ?) : ses réponses iraient au rangement d’un autre formulaire. Retirez-la dans l’éditeur JSON de la console, puis publiez');
  }
  const brut = json !== null && typeof json === 'object' ? (json as Record<string, unknown>).screens : undefined;
  const ecrans = (Array.isArray(brut) ? brut : []).map((s: unknown, i) => {
    const e = s !== null && typeof s === 'object' ? (s as Record<string, unknown>) : {};
    return typeof e.title === 'string' && e.title.trim() !== '' ? e.title : typeof e.id === 'string' ? e.id : `écran ${i + 1}`;
  });
  return {
    ok: true,
    valeur: {
      type: 'publication_formulaire', nom: 'un formulaire publié', formulaire: f.id, formulaireNom: f.name,
      ecrans: [], cta: null,
      contenu: createHash('sha256').update(canonique({ json, mapping: f.mapping })).digest('hex'),
      scenarios: await deps.formulaires.flows.scenariosQuiEnvoient(tenant, f.id),
      json: {
        ecrans,
        // Sans `_ref`, aucune réponse n'a de champ ici : le bloc Formulaire d'un scénario les range (`lireSortiesDuFormulaire`).
        sorties: sortiesDuFlowJson(json).map((s) => ({ cle: s.cle, libelle: s.libelle, champ: null })),
        appelleUnServeur: appelleUnEndpoint(json),
      },
    },
  };
}

/** Le retrait relevé (B10, livraison 7c) : un formulaire PUBLIÉ de l'espace (un brouillon se supprime directement). */
async function releverRetraitFormulaire(deps: DepsEnvoisAuOui, tenant: string, formulaire: string): Promise<Issue<EnvoiGarde>> {
  const f = estIdFormulaire(formulaire) ? await deps.formulaires.flows.getById(formulaire, tenant) : null;
  if (!f) return refus(404, FORMULAIRE_INTROUVABLE);
  if (f.status !== 'PUBLISHED') return refus(409, 'un brouillon se supprime directement (delete_whatsapp_form), sans le oui');
  return {
    ok: true,
    valeur: {
      // Sous notre identifiant, le seul que les scénarios connaissent : Claude a pu donner celui de Meta.
      type: 'retrait_formulaire', nom: 'un formulaire retiré', formulaire: f.id, formulaireNom: f.name,
      scenarios: await deps.formulaires.flows.scenariosQuiEnvoient(tenant, f.id),
      ...(neSansMeta(f.id) && idChezMeta(f) !== null ? { ajouteAWhatsapp: true as const } : {}),
    },
  };
}

/**
 * Publier ou retirer un formulaire, par les MÊMES fonctions que l'écran Formulaires. Un geste déjà fait le dit, sans rien
 * refaire. 🔴 Puis le relevé REJOUÉ : ce que la page a montré (les écrans, le rangement, l'empreinte du contenu, les
 * scénarios touchés) doit être encore vrai, sinon rien n'est fait. Un refus de Meta se dit, jamais en panne muette.
 */
async function executerFormulaire(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'publication_formulaire' | 'retrait_formulaire' }>,
): Promise<ResultatAction> {
  const publier = g.type === 'publication_formulaire';
  const rien = publier ? 'ce bouton n’a rien publié' : 'ce bouton n’a rien retiré';
  const modifiee: ResultatAction = {
    ok: false, code: 'modifiee', message: 'ce que la page montrait a changé depuis votre clic : ce bouton n’a rien fait. Demandez à votre IA un nouveau bouton.',
  };
  const f = await deps.formulaires.flows.getById(g.formulaire, tenant);
  if (!f) return publier ? { ok: false, code: 'not_found', message: `le formulaire n’existe plus : ${rien}` } : { ok: true, etat: 'formulaire_deja_retire' };
  if (publier && f.status === 'PUBLISHED') return { ok: true, etat: 'formulaire_deja_publie' };
  const releve = publier ? await releverPublicationFormulaire(deps, tenant, g.formulaire, true) : await releverRetraitFormulaire(deps, tenant, g.formulaire);
  if (!releve.ok || canonique(releve.valeur) !== canonique(g)) return modifiee;
  try {
    if (publier && g.json !== undefined) {
      // Un formulaire JSON (lot « parité du lot 1 », point 5) : son contenu vit chez Meta, relu à l'instant par le relevé
      // rejoué, et d'empreinte égale à celle de la page. Rien à réécrire : il se publie tel qu'il est là-bas.
      const r = await publierFormulaire(deps.formulaires, tenant, g.formulaire);
      return r.ok ? { ok: true, etat: 'formulaire_publie' } : { ok: false, code: 'not_found', message: `${r.erreur} : ${rien}` };
    }
    if (publier) {
      // 🔴 Ce qui part est ce que la page a montré (relecture de la livraison 7c) : le brouillon de Meta est réécrit depuis
      // la ligne d'ici, celle dont l'empreinte est celle de la page (une ligne revenue à l'identique entre deux lectures ne
      // passe pas), puis publié. Un brouillon retouché dans WhatsApp Manager, ou une mise à jour arrivée chez Meta sans sa
      // copie ici, ne part donc jamais sans avoir été vu.
      if (!f.screens || !f.ref || f.name !== g.formulaireNom || empreinteDuContenu(f) !== g.contenu) return modifiee;
      // Né sans WhatsApp, il n'a pas de brouillon là-bas : sa ligne est tout ce qui se publie.
      if (!neSansMeta(f.id)) {
        await (await deps.formulaires.meta.flowClientForTenant(tenant)).updateDraft(g.formulaire, {
          name: f.name, screens: f.screens, ref: f.ref, ...(f.cta ? { cta: f.cta } : {}),
        });
      }
      const r = await publierFormulaire(deps.formulaires, tenant, g.formulaire);
      return r.ok ? { ok: true, etat: 'formulaire_publie' } : { ok: false, code: 'not_found', message: `${r.erreur} : ${rien}` };
    }
    const r = await supprimerFormulaire(deps.formulaires, tenant, g.formulaire);
    if (r.ok) return { ok: true, etat: 'formulaire_retire' };
    if (r.statut === 404) return { ok: true, etat: 'formulaire_deja_retire' };
    // La vérification de l'agent de Meta n'a pas abouti (422) : une panne passagère, le geste se reprend au clic suivant.
    if (r.statut === 422) throw new Error(r.erreur);
    // L'agent de Meta l'ouvre encore (409) : le dire, sans rien retirer.
    return { ok: false, code: 'conflict', message: `${r.erreur} (${rien})` };
  } catch (err) {
    const refusMeta = refusDeMetaFormulaire(err);
    if (refusMeta !== null) return { ok: false, code: refusMeta.code, message: `${refusMeta.message} (${rien})` };
    throw err;
  }
}

const AUTOMATION_INTROUVABLE = 'automation introuvable dans cet espace (list_automations)';
/** Ce que la page nomme d'un réglage d'automation qui change, dans l'ordre où elle le dit (l'allumage a sa propre phrase). */
const CHAMPS_DE_L_AUTOMATION: ReadonlyArray<readonly [keyof ReglageAutomation, string]> = [
  ['name', 'son nom'], ['triggerKind', 'son déclencheur'], ['triggerConfig', 'le réglage de son déclencheur'],
  ['workflowId', 'le scénario lancé'], ['cooldownSeconds', 'l’anti-rebond'],
];
/**
 * Une valeur telle qu'elle reviendra de la base : un membre `undefined` n'y survit pas, et l'empreinte rejouée au clic ne
 * reconnaîtrait plus ce qui a été montré.
 */
const commeEnBase = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * Le changement relu (B10, livraison 7d) : l'automation existe DANS l'espace et dans le rayon de l'écran, le changement la
 * laisse allumée (sinon il se fait directement) et le réglage ENTIER qu'il donne passe les MÊMES contrôles que l'écran
 * (`jugerModificationAutomation`). Puis ce que la page en dira, relu au même moment.
 */
async function releverConfigurationAutomation(
  deps: DepsEnvoisAuOui, tenant: string, automation: string, changements: Record<string, unknown>,
): Promise<Issue<EnvoiGarde>> {
  const d = deps.automations;
  const actuel = estUuid(automation) ? await d.route.automations.getById(automation, tenant, RAYON_DE_L_ECRAN) : null;
  if (!actuel) return refus(404, AUTOMATION_INTROUVABLE);
  const lus = lireChangementsAutomation(changements);
  if (!lus.ok) return lus;
  const reglage = reglageApres(actuel, lus.valeur);
  if (!changementAuOui(actuel, reglage)) return refus(409, 'ce changement ne fait rien partir : il se fait directement (update_automation)');
  const attestee = refusPorteeAttestee(actuel, reglage);
  if (attestee !== null) return refus(409, attestee);
  if (!estUuid(reglage.workflowId)) return refus(400, SCENARIO_INCONNU);
  // 🔴 Les MÊMES contrôles que l'écran, sur le réglage ENTIER que le clic écrira.
  const juge = await jugerModificationAutomation(d.route, tenant, automation, reglage);
  if (!juge.ok) return juge;
  const scenario = await d.scenario(tenant, reglage.workflowId);
  if (!scenario) return refus(400, SCENARIO_INCONNU);
  const cfg = reglage.triggerConfig;
  const action = reglage.triggerKind === 'agent_action'
    ? (await d.route.actionsDeLEspace(tenant)).find((a) => a.id === cfg.actionId) ?? null
    : null;
  const champ = reglage.triggerKind === 'avant_date' ? (await d.champs(tenant)).find((c) => c.key === cfg.fieldKey)?.label ?? null : null;
  // La relance Calendly cite son invitation par les noms de l'écran : le scénario, et le bloc dans sa version publiée.
  const relance = reglage.triggerKind === 'calendly_sans_rdv' ? coerceConfigRelance(cfg) : null;
  const sInvitation = relance ? await d.scenario(tenant, relance.invitationWorkflowId) : null;
  const invitation = relance
    ? { scenario: sInvitation?.nom ?? null, bloc: sInvitation ? departNomme(sInvitation.graphe, relance.invitationNodeId) : null }
    : null;
  const avant = reglageDe(actuel);
  return {
    ok: true,
    valeur: {
      type: 'configuration_automation', nom: actuel.enabled ? 'une automation modifiée' : 'une automation allumée', automation,
      automationNom: actuel.name, changements, reglage, allumage: !actuel.enabled,
      change: CHAMPS_DE_L_AUTOMATION.filter(([k]) => canonique(reglage[k]) !== canonique(avant[k])).map(([, n]) => n),
      declencheur: declencheurEnMots(reglage.triggerKind, cfg, { action, champ, invitation }),
      scenarioNom: scenario.nom, publie: scenario.graphe.nodes.length > 0,
      startNodeId: actuel.startNodeId, conditionGroup: commeEnBase(actuel.conditionGroup),
      // Le bloc de départ par son nom, dans la version publiée : celle que l'automation lance.
      depart: departNomme(scenario.graphe, actuel.startNodeId),
      // Le moteur n'applique pas d'anti-rebond à un rappel de date (une fois par date et par réglage) ni à une relance
      // Calendly (une fois par invitation) : `runAutomations`.
      antiRebond: reglage.triggerKind === 'avant_date' || reglage.triggerKind === 'calendly_sans_rdv'
        ? null
        : reglage.cooldownSeconds !== null
          ? { secondes: reglage.cooldownSeconds, parDefaut: false }
          : { secondes: antiRebondParDefaut(reglage.triggerKind, d.antiRebondParDefautS), parDefaut: true },
      plafondParHeure: actuel.maxFiresPerHour ?? d.plafondParHeure,
      attestation: actuel.accordMarketing ? { email: actuel.accordMarketing.email, le: actuel.accordMarketing.le.toISOString() } : null,
      avertissement: avertir(reglage.triggerKind, actuel.startNodeId, scenario.graphe),
      // 🔴 Le réglage d'où part le changement (sans le nom : un renommage ne change rien de ce qui part). Gardé, il entre dans
      // l'empreinte et dans le relevé rejoué : un bouton préparé avant un autre changement de l'automation (une correction
      // cliquée entre-temps) est refusé, au clic comme à la reprise d'une exécution coupée, au lieu de rejouer l'ancien réglage.
      reglageDeDepart: (({ name: _nom, ...r }) => r)(avant),
    },
  };
}

/**
 * Allumer ou changer une automation, par la MÊME fonction que l'écran (`modifierAutomation`, qui rejuge le réglage). Un
 * réglage déjà en place le dit, sans rien réécrire. 🔴 Puis le relevé REJOUÉ (une reprise ne repasse pas par celui du
 * clic) : tout ce que la page a montré doit être encore vrai, sinon rien n'est fait ; et le réglage écrit est celui MONTRÉ,
 * entier, jamais le corps partiel refusionné sur un état relu (la leçon de 7a).
 */
async function executerAutomation(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'configuration_automation' }>,
): Promise<ResultatAction> {
  const actuel = await deps.automations.route.automations.getById(g.automation, tenant, RAYON_DE_L_ECRAN);
  if (!actuel) return { ok: false, code: 'not_found', message: 'l’automation n’existe plus : ce bouton n’a rien fait' };
  // Le nom à part : écrit par l'exécution coupée puis renommé depuis, le réglage montré est bien celui en place.
  if (memeReglageAutomation(reglageDe(actuel), g.reglage)) return { ok: true, etat: 'automation_deja_modifiee' };
  const releve = await releverConfigurationAutomation(deps, tenant, g.automation, g.changements);
  if (!releve.ok || canonique(releve.valeur) !== canonique(g)) {
    return { ok: false, code: 'modifiee', message: 'l’automation a changé depuis votre clic : ce bouton n’a rien fait. Demandez à votre IA un nouveau bouton.' };
  }
  try {
    const r = await modifierAutomation(deps.automations.route, tenant, g.automation, g.reglage, undefined);
    return r.ok ? { ok: true, etat: 'automation_modifiee' } : { ok: false, code: r.statut === 404 ? 'not_found' : 'refuse', message: r.erreur };
  } catch (err) {
    // Allumée, elle compte dans la limite d'automations de l'offre (`verifierPlaceAutomation`, posée par le dépôt).
    if (err instanceof LimiteOffreError) {
      const l = corpsRefusLimite(err);
      return { ok: false, code: l.code, message: l.error };
    }
    throw err;
  }
}

const SYSTEME_INTROUVABLE = 'système connecté introuvable dans cet espace (list_connector_systems)';
/** Ce que la page nomme d'un système qui change, hors de ses adresses, dans l'ordre où elle le dit. */
const CHAMPS_DU_SYSTEME: ReadonlyArray<readonly [string, string, (c: ConfigConnecteurMontree) => unknown]> = [
  ['label', 'son nom', (c) => c.label], ['authKind', 'son mode d’authentification', (c) => c.authKind],
  ['authHeaderName', 'l’en-tête de sa clé', (c) => c.authHeaderName], ['status', 'son statut', (c) => c.status],
  // Un identifiant, un scope ou un préfixe vide vaut l'absence : passer en OAuth ne « change » pas un scope qu'on ne pose pas.
  ['clientId', 'son client_id', (c) => c.oauth?.clientId || null], ['username', 'son identifiant', (c) => c.oauth?.username || null],
  ['scope', 'son scope', (c) => c.oauth?.scope || null], ['prefixe', 'le mot devant son jeton', (c) => c.oauth?.prefixe || null],
];

/** La configuration d'un système telle que la page la montre, sans son secret. */
const configDe = (s: SourceVue): ConfigConnecteurMontree => ({
  label: s.label, baseUrl: s.baseUrl, authKind: s.authKind, authHeaderName: s.authHeaderName, status: s.status, oauth: s.oauth,
});

/**
 * Le changement relu (lot « parité du lot 1 », point 6) : le système existe DANS l'espace, le changement passe les MÊMES
 * contrôles que la page Connecteurs API (`patchSchema`, `verifierAdresseSource`, `preparerPatchSource`), et 🔴 il change
 * une adresse : la sienne ou celle de son jeton (sinon il se fait directement, `update_connector_system`). Une clé ne
 * passe jamais par ce bouton, et une clé enregistrée ne se retire pas par lui (elle serait détruite, comme depuis Claude).
 */
async function releverConfigurationConnecteur(
  deps: DepsEnvoisAuOui, tenant: string, systeme: string, changements: Record<string, unknown>,
): Promise<Issue<EnvoiGarde>> {
  const actuel = estUuid(systeme) ? await connecteurHttp(deps.connecteurs, tenant, systeme) : null;
  if (!actuel) return refus(404, SYSTEME_INTROUVABLE);
  const lu = patchSchema.safeParse(changements);
  if (!lu.success) return refus(400, 'changement de système invalide');
  const p = lu.data;
  if (p.authSecret !== undefined) return refus(400, 'une clé ne passe jamais par ce bouton : elle se colle sur la page Connecteurs API');
  if (p.baseUrl !== undefined) {
    const v = verifierAdresseSource(p.baseUrl);
    if (!v.ok) return refus(400, v.erreur);
  }
  if (actuel.aAuthentification && p.authKind === 'none') {
    return refus(409, 'ce système porte une clé : la retirer la détruirait sans retour ; ce geste se fait dans la console (page Connecteurs API)');
  }
  const prep = preparerPatchSource(actuel, p);
  if (!prep.ok) return refus(400, prep.erreur);
  if (!prep.adresseChangee && !prep.adresseDuJetonChangee) {
    return refus(409, 'ce changement ne touche aucune adresse : il se fait directement (update_connector_system)');
  }
  const apres: ConfigConnecteurMontree = {
    label: p.label ?? actuel.label,
    baseUrl: p.baseUrl ?? actuel.baseUrl,
    authKind: prep.authKind,
    authHeaderName: p.authHeaderName !== undefined ? p.authHeaderName : actuel.authHeaderName,
    status: p.status ?? actuel.status,
    oauth: estOAuth(prep.authKind) ? (p.oauth !== undefined ? p.oauth : prep.authKind === actuel.authKind ? actuel.oauth : null) : null,
  };
  const avant = configDe(actuel);
  // Ce qui l'appelle hors des agents (relecture de P3) : un bloc Appel API d'un scénario, la poussée des désabonnements.
  const appels = (await deps.connecteurs.requetes.lister(tenant)).filter((r) => r.sourceId === systeme);
  const optout = await deps.connecteurs.appelOptout(tenant);
  return {
    ok: true,
    valeur: {
      type: 'configuration_connecteur', nom: 'l’adresse d’un système connecté changée', systeme, systemeNom: actuel.label, changements,
      cle: actuel.aAuthentification, statutAvant: actuel.status, apres,
      adresse: { avant: avant.baseUrl, apres: apres.baseUrl },
      jeton: { avant: estOAuth(avant.authKind) ? avant.oauth?.tokenUrl ?? null : null, apres: apres.oauth?.tokenUrl ?? null },
      change: CHAMPS_DU_SYSTEME.filter(([, , lire]) => canonique(lire(apres)) !== canonique(lire(avant))).map(([, nom]) => nom),
      outilsActifs: actuel.outilsActifs,
      consommateurs: (await deps.connecteurs.consommateurs(tenant, systeme)).map((n) => (n === 'mba' ? 'l’agent de Meta' : n)),
      scenarios: [...new Set(appels.flatMap((r) => r.scenarios))].sort(),
      pousseeOptout: optout !== null && appels.some((r) => r.id === optout),
    },
  };
}

/**
 * Changer l'adresse d'un système, par la MÊME fonction que la page Connecteurs API (`modifierSystemeHttp`, qui rejuge le
 * changement et le journalise au nom de l'administrateur qui clique). Un système déjà dans la configuration montrée le dit,
 * sans rien réécrire. 🔴 Puis le relevé REJOUÉ (une reprise ne repasse pas par celui du clic) : tout ce que la page a montré
 * doit être encore vrai, sinon rien n'est fait.
 */
async function executerConnecteur(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'configuration_connecteur' }>,
  auteur: { auth: { userId: string } }, audit: AuditSink,
): Promise<ResultatAction> {
  const actuel = await connecteurHttp(deps.connecteurs, tenant, g.systeme);
  if (!actuel) return { ok: false, code: 'not_found', message: 'le système n’existe plus : ce bouton n’a rien fait' };
  if (canonique(configDe(actuel)) === canonique(g.apres)) return { ok: true, etat: 'connecteur_deja_modifie' };
  const releve = await releverConfigurationConnecteur(deps, tenant, g.systeme, g.changements);
  if (!releve.ok || canonique(releve.valeur) !== canonique(g)) {
    return { ok: false, code: 'modifiee', message: 'le système a changé depuis votre clic : ce bouton n’a rien fait. Demandez à votre IA un nouveau bouton.' };
  }
  const r = await modifierSystemeHttp({ sources: deps.connecteurs.sources, audit }, tenant, g.systeme, g.changements, auteur, { cleGardee: true });
  return r.ok ? { ok: true, etat: 'connecteur_modifie' } : { ok: false, code: r.statut === 404 ? 'not_found' : 'refuse', message: r.erreur };
}

/** Le bloc de départ d'une automation, nommé comme l'écran le montre ; `null` s'il manque à la version publiée. */
function departNomme(graphe: WorkflowGraph, id: string | null): string | null {
  const bloc = id === null ? undefined : graphe.nodes.find((n) => n.id === id);
  return bloc ? nomDuBloc(bloc) : null;
}

const RESSENTI: Readonly<Record<string, string>> = { negatif: 'négatif', neutre: 'neutre', positif: 'positif' };

/** Un filtre de la dernière analyse, en mots : le libellé du champ, puis ce qu'il doit dire. */
function filtreDAnalyseEnMots(f: unknown): string {
  const o = (f !== null && typeof f === 'object' ? f : {}) as Record<string, unknown>;
  const cle = typeof o.cle === 'string' ? o.cle : '';
  const champ = nomSur(champFiche(cle)?.libelle[0] ?? cle);
  const v = typeof o.valeur === 'string' ? o.valeur : '';
  switch (o.op) {
    case 'in': return `${champ} est ${v.split(',').map((s) => nomSur(s.trim())).join(' ou ')}`;
    case 'gte': return `${champ} vaut au moins ${v}`;
    case 'lte': return `${champ} vaut au plus ${v}`;
    case 'is_true': return `${champ} est oui`;
    case 'is_false': return `${champ} est non`;
    case 'empty': return `${champ} est vide`;
    case 'not_empty': return `${champ} est renseigné`;
    default: return `${champ} (${String(o.op)})`;
  }
}

/**
 * Ce qui déclenche une automation, en mots (B10, livraison 7d), avec le vocabulaire de l'écran Automation. Chaque nom saisi
 * passe par `nomSur` : un mot-clé, une étiquette ou un nom d'action ne ferment pas la citation.
 */
function declencheurEnMots(
  kind: AutomationTriggerKind, cfg: Record<string, unknown>,
  noms: { action: ActionDeLEspace | null; champ: string | null; invitation: { scenario: string | null; bloc: string | null } | null },
): string {
  switch (kind) {
    case 'keyword': {
      const mots = (Array.isArray(cfg.keywords) ? cfg.keywords : []).map((k) => String(k ?? '').trim()).filter((k) => k !== '');
      const debut = cfg.mode === 'equals' ? 'un message du contact exactement égal à' : 'un message du contact qui contient';
      return `${debut} ${mots.map(nomSur).join(' ou ')} (majuscules et accents ignorés)`;
    }
    case 'new_contact': return 'le premier message d’un nouveau contact';
    case 'tag_added': return `l’étiquette ${nomSur(String(cfg.tag ?? ''))} posée sur un contact`;
    case 'conversation_analyzed': {
      const ressenti = typeof cfg.sentiment === 'string' && cfg.sentiment !== '' ? `, avec un ressenti ${RESSENTI[cfg.sentiment] ?? cfg.sentiment}` : '';
      const resolue = cfg.unresolvedOnly === true ? ', quand la demande n’est pas résolue' : '';
      const filtres = Array.isArray(cfg.filtres) && cfg.filtres.length > 0 ? `, si l’analyse dit aussi : ${cfg.filtres.map(filtreDAnalyseEnMots).join(' ; ')}` : '';
      return `l’analyse d’une conversation${ressenti}${resolue}${filtres}`;
    }
    case 'analyse_devient': return `la dernière analyse d’un contact qui devient : ${filtreDAnalyseEnMots(cfg)}`;
    case 'avant_date': {
      const c = coerceConfigAvantDate(cfg);
      const champ = nomSur(noms.champ ?? String(cfg.fieldKey ?? ''));
      if (c === null) return `une date du champ ${champ}`;
      return `${pluriel(c.delai, c.unite.replace(/s$/, ''))} ${c.sens === 'apres' ? 'après' : 'avant'} la date du champ ${champ} d’un contact`;
    }
    case 'ctwa_ad':
      return typeof cfg.adId === 'string' && cfg.adId.trim() !== ''
        ? `l’arrivée d’un contact par la publicité WhatsApp ${nomSur(cfg.adId)}`
        : 'l’arrivée d’un contact par une publicité WhatsApp, quelle qu’elle soit';
    case 'risque_eleve': return 'le passage d’un contact en risque élevé de désengagement';
    case 'agent_action':
      return noms.action ? `l’action ${nomSur(noms.action.nom)} de l’agent IA ${nomSur(noms.action.agent)}` : 'une action d’agent IA supprimée';
    case 'hubspot_deal_stage':
      return typeof cfg.stageLabel === 'string' && cfg.stageLabel.trim() !== ''
        ? `un deal HubSpot qui atteint l’étape ${nomSur(cfg.stageLabel)}`
        : 'un deal HubSpot qui atteint l’étape choisie';
    case 'webhook': return 'un appel de son webhook entrant';
    case 'calendly_rdv_pris': return 'un rendez-vous Calendly pris par un contact';
    case 'calendly_rdv_annule': return 'le rendez-vous Calendly d’un contact annulé';
    case 'calendly_rdv_deplace': return 'le rendez-vous Calendly d’un contact déplacé';
    case 'calendly_sans_rdv': {
      const c = coerceConfigRelance(cfg);
      if (c === null) return 'une invitation Calendly restée sans rendez-vous';
      const bloc = nomSur(noms.invitation?.bloc ?? c.invitationNodeId);
      const scenario = noms.invitation?.scenario ? nomSur(noms.invitation.scenario) : 'supprimé';
      return `aucun rendez-vous Calendly pris ${pluriel(c.delai, c.unite.replace(/s$/, ''))} après l’envoi du bloc ${bloc} du `
        + `scénario ${scenario} : l’agenda est relu juste avant, et un état inconnu suspend la relance`;
    }
  }
}

const BULLE_INTROUVABLE = 'bulle introuvable dans cet espace (list_widgets)';

/** La suppression d'une bulle (B10, livraison 7e-2), relue : la bulle existe DANS l'espace, dans la liste de l'écran Widgets. */
async function releverSuppressionWidget(deps: DepsEnvoisAuOui, tenant: string, widget: string): Promise<Issue<EnvoiGarde>> {
  const w = estUuid(widget) ? (await deps.widgets.widgets.lister(tenant)).find((x) => x.id === widget) : undefined;
  if (w === undefined) return refus(404, BULLE_INTROUVABLE);
  return { ok: true, valeur: { type: 'suppression_widget', nom: 'une bulle supprimée', widget, widgetNom: w.nom, code: w.code, actif: w.actif } };
}

/**
 * Supprimer une bulle par la MÊME fonction que l'écran Widgets (`supprimerWidget`). Une bulle déjà supprimée (par
 * l'exécution qu'une coupure a interrompue, ou par l'écran) le dit, sans rien refaire. 🔴 Le relevé est REJOUÉ (une reprise
 * ne repasse pas par celui du clic) : la bulle montrée (son nom, son code, son allumage) doit être encore celle-là.
 */
async function executerSuppressionWidget(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'suppression_widget' }>,
): Promise<ResultatAction> {
  const releve = await releverSuppressionWidget(deps, tenant, g.widget);
  if (!releve.ok) return { ok: true, etat: 'bulle_deja_supprimee' };
  if (canonique(releve.valeur) !== canonique(g)) {
    return { ok: false, code: 'modifiee', message: 'la bulle a changé depuis votre clic : ce bouton n’a rien fait. Demandez à votre IA un nouveau bouton.' };
  }
  const r = await supprimerWidget(deps.widgets, tenant, g.widget);
  if (r.ok) return { ok: true, etat: 'bulle_supprimee' };
  return r.statut === 404 ? { ok: true, etat: 'bulle_deja_supprimee' } : { ok: false, code: 'refuse', message: r.erreur };
}

/**
 * Un post de la chaîne (lot 7 du CSM, livraison 7.11), relevé : le corps jugé comme l'écran le juge (`lirePostChaine`),
 * puis les gardes de la publication et le texte final, SANS publier (`preparer`) : la connexion, le lien du bouton et son
 * scénario publié, le numéro. Le récapitulatif montre ce texte final, celui qui partira.
 */
async function releverPublicationChaine(
  deps: DepsEnvoisAuOui, tenant: string, d: Extract<DemandeEnvoi, { type: 'publication_chaine' }>,
): Promise<Issue<EnvoiGarde>> {
  const lu = lirePostChaine({ text: d.texte, ...(d.media !== null ? { mediaUrl: d.media } : {}), ...(d.lien !== null ? { linkId: d.lien } : {}) });
  if (!lu.ok) return refus(400, 'Le post : un texte de 1 à 4096 caractères, une image à une adresse https publique, et le lien d’une chaîne (list_channel_links).');
  const { text, mediaUrl, linkId } = lu.post;
  const p = await deps.chaine.publication.preparer({ tenantId: tenant, text, linkId });
  if (p.kind !== 'pret') return refus(p.kind === 'lien_inconnu' ? 400 : 409, REFUS_DU_POST_AU_OUI[p.kind]);
  return {
    ok: true,
    valeur: {
      type: 'publication_chaine', nom: 'un post sur la chaîne', texte: text, media: mediaUrl ?? null, lien: linkId ?? null,
      texteFinal: p.texte, phrase: p.lien?.phrase ?? null,
      scenarioNom: p.lien === null ? null : await deps.chaine.nomDuScenario(tenant, p.lien.workflowId),
    },
  };
}

/**
 * Les refus d'un post au oui, dans les mots de la page du oui (qui vouvoie) : ceux du relevé et ceux de la publication.
 * 🔴 Une réponse perdue renvoie vers la chaîne ELLE-MÊME : l'onglet Publications ne montre pas un post dont la trace n'a
 * pas été écrite.
 */
const REFUS_DU_POST_AU_OUI: Readonly<Record<Exclude<ResultatPublication['kind'], 'publie'>, string>> = {
  connexion_absente: 'La chaîne n’a pas de connexion enregistrée : reliez-la (connect_channel) avant de publier.',
  lien_inconnu: 'Le lien du bouton est introuvable dans cet espace (list_channel_links).',
  scenario_inconnu: 'Le scénario du lien n’existe plus.',
  scenario_vide: 'Le scénario du lien n’a aucune version publiée : publiez-le avant le post.',
  numero_absent: 'Aucun numéro WhatsApp n’est connecté : le lien du bouton ne peut pas être fabriqué.',
  delivrance_ambigue: 'Channels Me n’a pas répondu à temps : impossible de savoir si le post est parti. Regardez la chaîne elle-même (dans WhatsApp, ou chez Channels Me) avant de demander un nouveau bouton : l’onglet Publications ne le montre pas.',
  identifiants_refuses: 'Channels Me a refusé les identifiants de la chaîne : rien n’a été publié. Reliez-la de nouveau (connect_channel).',
  publication_refusee: 'Channels Me a refusé la publication : rien n’a été publié. Vérifiez le texte et l’image, puis demandez un nouveau bouton.',
};

/** Publié, ou déjà paru : un bouton resté éteint se dit (il ne lance rien, `set_channel_link` le rallume), le reste se journalise. */
function etatDuPost(etat: 'post_publie' | 'post_deja_publie', tenant: string, avertissements: readonly string[]): ResultatAction {
  if (avertissements.length > 0) journaliser('warn', 'mise_en_ligne_chaine_avertissements', { tenantId: tenant, avertissements });
  return avertissements.includes('automation_non_allumee') ? { ok: true, etat: 'post_publie_bouton_eteint' } : { ok: true, etat };
}

/**
 * Publier un post par la MÊME fonction que le menu Chaîne (`publier`). 🔴 JAMAIS DEUX FOIS : Channels Me n'a pas de clé
 * d'idempotence, et une exécution coupée après la publication et avant que son résultat soit noté se reprend. Dans cet
 * ordre :
 *   1. le post montré est-il DÉJÀ PARU depuis le clic (`dejaParu`) ? Cherché AVANT de rejouer le relevé : une reprise ne
 *      doit jamais dire « rien n'a été publié » d'un post parti, ni pousser à redemander un bouton qui le republierait. Le
 *      bouton et la trace d'un post trouvé sont réparés. Une chaîne illisible LÈVE (une panne : rien ne part, la mise en
 *      ligne reste acceptée, un administrateur la reprend) ;
 *   2. le relevé REJOUÉ : le post, son lien et son scénario montrés doivent être encore ceux-là ;
 *   3. la publication. Le bail de l'exécution tient entre la recherche et la publication : aucune autre exécution du
 *      MÊME oui ne peut publier dans l'intervalle.
 */
async function executerPublicationChaine(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'publication_chaine' }>, ctx: ContexteExecution,
): Promise<ResultatAction> {
  const deja = await deps.chaine.publication.dejaParu({ tenantId: tenant, texte: g.texteFinal, depuis: ctx.accepteeLe, linkId: g.lien });
  if (deja.paru) return etatDuPost('post_deja_publie', tenant, deja.avertissements);
  const releve = await releverPublicationChaine(deps, tenant, { type: 'publication_chaine', texte: g.texte, media: g.media, lien: g.lien });
  if (!releve.ok) return { ok: false, code: 'refuse', message: releve.erreur };
  if (canonique(releve.valeur) !== canonique(g)) {
    return { ok: false, code: 'modifiee', message: 'Le post, le lien de son bouton ou son scénario ont changé depuis votre clic : rien n’a été publié. Demandez à votre IA un nouveau bouton.' };
  }
  const r = await deps.chaine.publication.publier({ tenantId: tenant, text: g.texte, mediaUrl: g.media ?? undefined, linkId: g.lien ?? undefined });
  if (r.kind === 'publie') return etatDuPost('post_publie', tenant, r.avertissements);
  return { ok: false, code: r.kind === 'delivrance_ambigue' ? 'ambigu' : 'refuse', message: REFUS_DU_POST_AU_OUI[r.kind] };
}

/**
 * La suppression d'un scénario (B10, livraison 7g-6), relue : un scénario du Builder DANS l'espace ; ce que la console
 * refuserait (`refusDeSuppression`), refusé avec sa phrase ; puis ce que la suppression coupe sans être refusée.
 * `enCoursMontre` : le nombre de contacts en cours que la page a montré, au clic et à l'exécution (absent à la préparation).
 */
async function releverSuppressionScenario(
  deps: DepsEnvoisAuOui, tenant: string, scenario: string, enCoursMontre?: number,
): Promise<Issue<EnvoiGarde>> {
  if (!estUuid(scenario)) return refus(404, SCENARIO_INCONNU);
  const wf = await deps.suppressionScenario.route.scenarios.getById(scenario, tenant);
  // Le Builder seul, comme les autres outils de scénario : un scénario d'automation (Shopify, HubSpot) se gère dans son écran.
  if (!wf || wf.rayon !== 'general') return refus(404, SCENARIO_INCONNU);
  const retenue = await refusDeSuppression(deps.suppressionScenario.route, tenant, scenario);
  if (retenue !== null) return retenue;
  const a = await deps.suppressionScenario.attaches.attaches(tenant, scenario);
  // 🔴 Seule une HAUSSE des contacts en cours rend la page fausse dans le sens dangereux (plus de parcours coupés que
  // montrés) : le compte montré tient tant que le compte réel ne le dépasse pas (relecture de la 7g-6 : un goutte-à-goutte
  // finissant sans cesse des parcours rendait sinon chaque clic caduc, sans fin).
  const enCours = enCoursMontre !== undefined && a.parcoursEnCours <= enCoursMontre ? enCoursMontre : a.parcoursEnCours;
  return {
    ok: true,
    valeur: {
      type: 'suppression_scenario', nom: `le scénario « ${wf.name} »`, scenario, scenarioNom: wf.name, code: wf.code ?? '',
      publie: wf.graph.nodes.length > 0, enCours, outils: a.outilsDAgent, lienDEssai: a.lienDEssai, brouillons: a.brouillons,
    },
  };
}

/**
 * Supprimer un scénario par la MÊME suppression que la console (`supprimerScenarioDeLaConsole`). 🔴 Le relevé est REJOUÉ (une
 * reprise ne repasse pas par celui du clic) : déjà parti (l'exécution qu'une coupure a interrompue, ou la console), rien à
 * refaire ; retenu depuis par ce que la console refuse, rien n'est supprimé, avec sa phrase ; changé depuis ce qui a été
 * montré (un outil qui le vise, un brouillon, un contact de plus en cours, une publication), rien n'est supprimé.
 */
async function executerSuppressionScenario(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'suppression_scenario' }>,
): Promise<ResultatAction> {
  const releve = await releverSuppressionScenario(deps, tenant, g.scenario, g.enCours);
  if (!releve.ok) {
    if (releve.statut === 404) return { ok: true, etat: 'scenario_deja_supprime' };
    return { ok: false, code: typeof releve.details?.code === 'string' ? releve.details.code : 'refuse', message: releve.erreur };
  }
  if (canonique(releve.valeur) !== canonique(g)) {
    return {
      ok: false, code: 'modifiee',
      message: 'le scénario a changé depuis votre clic (ce qui le lance, ses contacts en cours, sa publication) : ce bouton n’a rien supprimé. Demandez à votre IA un nouveau bouton.',
    };
  }
  const r = await supprimerScenarioDeLaConsole(deps.suppressionScenario.route, tenant, g.scenario);
  if (r.ok) return { ok: true, etat: 'scenario_supprime' };
  if (r.statut === 404) return { ok: true, etat: 'scenario_deja_supprime' };
  return { ok: false, code: typeof r.details?.code === 'string' ? r.details.code : 'refuse', message: r.erreur };
}

/** Ce que la suppression d'un scénario coupe (B10, livraison 7g-6) : la page le dit, tout ce qui le visait compris. */
function recapitulatifSuppressionScenario(g: Extract<EnvoiGarde, { type: 'suppression_scenario' }>): string[] {
  const plusieurs = g.enCours > 1;
  const porteur = (o: OutilQuiVise): string =>
    `${nomSur(o.outil)}${o.agent !== null ? ` de l’agent IA ${nomSur(o.agent)}` : o.meta ? ' de l’agent de Meta' : ''}`;
  // Les brouillons que la suppression vide, nommés en information : la console ne les retient pas (relecture de la 7g-6).
  const brouillons = [
    ...g.brouillons.campagnes.map((n) => `la campagne en brouillon ${nomSur(n)}`),
    ...g.brouillons.publicites.map((n) => (n.trim() === '' ? 'un brouillon de publicité sans nom' : `le brouillon de publicité ${nomSur(n)}`)),
  ];
  return [
    `Le scénario ${nomSur(g.scenarioNom)} est supprimé pour de bon dès votre clic, avec ses versions publiées, son brouillon, ses statistiques par bloc et ses tableaux.`,
    // Un contact sorti entre la page et le clic ne rend pas le clic caduc : la page dit ce qui est vrai au clic, au plus.
    g.enCours === 0
      ? 'Aucun contact n’est en cours dans ce scénario.'
      : plusieurs
        ? `${pluriel(g.enCours, 'contact')} sont en cours dans ce scénario (en attente d’une réponse ou d’un réveil) : ceux qui le sont encore à votre clic en sortent, et la suite de leur parcours ne part pas.`
        : '1 contact est en cours dans ce scénario (en attente d’une réponse ou d’un réveil) : s’il l’est encore à votre clic, il en sort, et la suite de son parcours ne part pas.',
    'Aucune automation, campagne programmée, bulle, publicité, lien de chaîne, aucun « Aller à » d’un autre scénario ni le répondeur ne le lance : la console refuse de supprimer un scénario qu’ils visent.',
    ...(brouillons.length > 0 ? [`Des brouillons le nomment et le perdent, la console ne les retenant pas : ${brouillons.join(', ')}.`] : []),
    ...(g.outils.length > 0 ? [`Les outils d’agent qui le visent ne pourront plus le lancer, chaque appel sera refusé : ${g.outils.map(porteur).join(', ')}.`] : []),
    ...(g.lienDEssai ? ['Son lien d’essai ne lance plus rien.'] : []),
    ...(g.publie ? [`Une application qui le lance par son code (${g.code}) ou par son nom, par l’API, Make ou Zapier, reçoit une erreur.`] : []),
    'La suppression ne se rattrape pas : un scénario refait aurait un autre code, et ses blocs d’autres codes. Votre IA vous a montré lequel dans la conversation, avant de vous envoyer ici.',
  ];
}

/** Ce que la clé d'un système devient selon son mode, nommé comme la page Connecteurs API. */
const SECRET_DU_MODE: Readonly<Record<AuthSource, string>> = {
  none: '', bearer: 'sa clé', header: 'sa clé', oauth_password: 'son identifiant et son mot de passe', oauth_client: 'son client_id et son secret',
};

/**
 * Ce que le changement d'adresse d'un système fait partir, dès le clic (lot « parité du lot 1 », point 6) : 🔴 les deux
 * adresses, l'ancienne et la nouvelle, entières, puis ce qui y partira et qui s'en sert.
 */
function recapitulatifConnecteur(g: Extract<EnvoiGarde, { type: 'configuration_connecteur' }>): string[] {
  const nom = nomSur(g.systemeNom);
  const lignes: string[] = [];
  if (g.adresse.avant !== g.adresse.apres) {
    const avant = adresseMontree(g.adresse.avant);
    const apres = adresseMontree(g.adresse.apres);
    lignes.push((avant.hote === apres.hote
      ? `Le système ${nom} appellera désormais ${apres.href}, au lieu de ${avant.href}, sur le même serveur ${apres.hote}.`
      : `Le système ${nom} appellera désormais le serveur ${apres.hote} (${apres.href}), au lieu du serveur ${avant.hote} (${avant.href}).`)
      + ' Chaque appel enregistré y ajoute son chemin, et y envoie ce qu’il transmet (les données des contacts comprises).');
    if (g.apres.authKind === 'bearer' || g.apres.authKind === 'header') {
      lignes.push(g.cle ? 'Sa clé, déjà enregistrée, partira avec chaque appel vers cette nouvelle adresse.' : 'Sa clé, une fois collée, partira avec chaque appel vers cette nouvelle adresse.');
    }
    if (estOAuth(g.apres.authKind)) lignes.push('Son jeton partira avec chaque appel vers cette nouvelle adresse.');
  }
  if (g.jeton.avant !== g.jeton.apres && g.jeton.apres !== null) {
    const apres = adresseMontree(g.jeton.apres);
    const avant = g.jeton.avant === null ? null : adresseMontree(g.jeton.avant);
    lignes.push(avant === null
      ? `Son jeton se demandera désormais au serveur ${apres.hote} (${apres.href}).`
      : avant.hote === apres.hote
        ? `Son jeton se demandera désormais à ${apres.href}, au lieu de ${avant.href}, sur le même serveur ${apres.hote}.`
        : `Son jeton se demandera désormais au serveur ${apres.hote} (${apres.href}), au lieu du serveur ${avant.hote} (${avant.href}).`);
    lignes.push(`${SECRET_DU_MODE[g.apres.authKind].replace(/^./, (c) => c.toUpperCase())} y partiront à chaque demande de jeton${g.cle ? '' : ', une fois le secret collé'}.`);
  }
  if (g.change.length > 0) lignes.push(`Ce qui change aussi : ${g.change.join(', ')}.`);
  if (g.outilsActifs > 0) {
    lignes.push(`${pluriel(g.outilsActifs, 'outil')} actif${g.outilsActifs > 1 ? 's' : ''} d’agent l’appelle${g.outilsActifs > 1 ? 'nt' : ''}${g.consommateurs.length > 0 ? `, pour ${g.consommateurs.map(nomSur).join(', ')}` : ''} : dès le clic, ${g.outilsActifs > 1 ? 'ils appellent' : 'il appelle'} la nouvelle adresse.`);
  }
  if (g.scenarios.length > 0) {
    lignes.push(`${g.scenarios.length > 1 ? 'Les scénarios' : 'Le scénario'} ${g.scenarios.map(nomSur).join(', ')} l’appelle${g.scenarios.length > 1 ? 'nt' : ''} par un bloc Appel API : dès le clic, ${g.scenarios.length > 1 ? 'ils appellent' : 'il appelle'} la nouvelle adresse.`);
  }
  if (g.pousseeOptout) lignes.push('La poussée des désabonnements l’appelle à chaque STOP : dès le clic, elle part vers la nouvelle adresse.');
  if (g.outilsActifs === 0 && g.scenarios.length === 0 && !g.pousseeOptout) {
    lignes.push('Rien ne l’appelle aujourd’hui : ni un outil d’agent actif, ni un scénario, ni la poussée des désabonnements.');
  }
  if (g.apres.status === 'active') {
    lignes.push(g.statutAvant === 'active' ? 'Le système reste actif : rien ne s’interrompt.' : 'Le système s’active dès le clic : ce qui l’appelle part aussitôt vers la nouvelle adresse.');
  }
  lignes.push('Vérifiez que ce sont bien les adresses que vous ou votre prestataire avez données : le nom de chaque serveur y est '
    + 'écrit comme le réseau le lit (une lettre d’un autre alphabet y apparaît en « xn-- »). Votre IA vous a montré ce changement '
    + 'dans la conversation, avant de vous envoyer ici.');
  return lignes;
}

/**
 * 🔴 Une adresse telle que la page la montre, et son serveur (relecture de P3) : relue par l'analyseur d'URL, comme l'appel
 * la lira. L'hôte y est en punycode (une lettre d'un autre alphabet, qui imite une adresse connue, devient `xn--`) et un
 * caractère invisible ou de direction y est encodé. Une adresse vérifiée à l'écriture se lit toujours ; à défaut, encodée.
 */
function adresseMontree(url: string): { href: string; hote: string } {
  try {
    const u = new URL(url);
    return { href: u.href, hote: u.host };
  } catch {
    return { href: encodeURI(url), hote: 'illisible' };
  }
}

/** Ce que l'automation fera dès le clic (B10, livraison 7d) : ce qui la déclenche, ce qu'elle lance, ce qui la borne. */
function recapitulatifAutomation(g: Extract<EnvoiGarde, { type: 'configuration_automation' }>): string[] {
  const nom = nomSur(g.reglage.name);
  const lignes = [
    g.allumage
      ? `L’automation ${nom} s’allume dès votre clic : elle lancera son scénario toute seule, sans autre relecture.`
      : `L’automation ${nom} reste allumée, et change dès votre clic : ${g.change.join(', ')}.`,
    `Ce qui la déclenche : ${g.declencheur}.`,
    `Le scénario qu’elle lance, pour le contact concerné : ${nomSur(g.scenarioNom)}.`,
  ];
  // Allumée en changeant son réglage : la page dit aussi ce qui n'est plus comme avant, pas seulement l'état d'arrivée.
  if (g.allumage && g.change.length > 0) lignes.splice(1, 0, `Ce qui change aussi : ${g.change.join(', ')}.`);
  if (!g.publie) lignes.push('Ce scénario n’est pas publié : elle ne lance rien tant qu’il ne l’est pas.');
  if (g.startNodeId !== null) {
    lignes.push(g.depart !== null ? `Le scénario démarre au bloc ${nomSur(g.depart)}, pas à son début.` : 'Le scénario démarre à un bloc précis, pas à son début.');
  }
  if (g.conditionGroup !== null) {
    const n = g.conditionGroup.clauses.length;
    lignes.push(n === 1
      ? 'Elle ne part que pour les contacts qui remplissent sa condition, posée hors de l’écran Automation.'
      : g.conditionGroup.match === 'all'
        ? `Elle ne part que pour les contacts qui remplissent ses ${n} conditions, posées hors de l’écran Automation.`
        : `Elle ne part que pour les contacts qui remplissent au moins une de ses ${n} conditions, posées hors de l’écran Automation.`);
  }
  if (g.avertissement !== null) lignes.push(g.avertissement);
  // Sans anti-rebond : un rappel de date part une fois par date et par réglage (lot D, `marqueurDuRappel`), une relance
  // Calendly une fois par contact (tant qu'il n'a pas réservé depuis, `dejaRelance`).
  lignes.push(g.antiRebond === null
    ? g.reglage.triggerKind === 'calendly_sans_rdv'
      ? 'Pour un même contact, elle ne relance qu’une fois, tant qu’il n’a pas réservé depuis.'
      : 'Pour un même contact, elle part une fois par date enregistrée et par réglage : un autre délai, sens ou champ le rappelle de nouveau.'
    : g.antiRebond.secondes === 0
      ? 'Aucun anti-rebond : chaque déclenchement relance le scénario, même pour un contact qui vient de le recevoir.'
      : `Un même contact ne relance pas le scénario avant ${duree(g.antiRebond.secondes)}${g.antiRebond.parDefaut ? ' (le délai par défaut)' : ''}.`);
  lignes.push(g.plafondParHeure > 0
    ? `Au plus ${pluriel(g.plafondParHeure, 'déclenchement')} par heure : au-delà, les suivants de l’heure sont ignorés.`
    : 'Aucun plafond horaire : rien ne borne le nombre de contacts qu’elle touche en une heure.');
  if (g.attestation !== null) {
    lignes.push(`Accord marketing attesté par ${g.attestation.email ?? 'un compte supprimé'} le ${dateDeParis(g.attestation.le)} : `
      + 'chaque contact qu’elle touche est inscrit comme ayant donné son accord.');
  }
  return lignes;
}

/** Un texte saisi tel que la page le montre : sans saut de ligne, caractère invisible ni guillemet qui fermerait la citation. */
const texteMontre = (t: string): string => t.replace(NOM_DEGUISE, ' ').replace(/\s{2,}/g, ' ').trim();
const estDemiHaut = (c: number): boolean => c >= 0xd800 && c <= 0xdbff;
const estDemiBas = (c: number): boolean => c >= 0xdc00 && c <= 0xdfff;

/**
 * Ce qui change d'un texte à l'autre : le passage entre la première et la dernière différence, avant et après, et le texte
 * inchangé qui l'entoure (au plus `CONTEXTE_MONTRE` caractères de chaque côté). 🔴 Les bords de ce texte ne coupent jamais un
 * caractère en deux : la page s'enregistre en JSON, et Postgres refuse une moitié de caractère (le passage, lui, se recolle
 * à son entourage).
 */
function passageChange(a: string, b: string): { avant: string; apres: string; debut: string; fin: string; coupeAuDebut: boolean; coupeALaFin: boolean } | null {
  if (a === b) return null;
  const n = Math.min(a.length, b.length);
  let p = 0;
  while (p < n && a.charCodeAt(p) === b.charCodeAt(p)) p++;
  let s = 0;
  while (s < n - p && a.charCodeAt(a.length - 1 - s) === b.charCodeAt(b.length - 1 - s)) s++;
  let d = Math.max(0, p - CONTEXTE_MONTRE);
  if (d > 0 && estDemiBas(a.charCodeAt(d))) d++;
  let f = Math.min(a.length, a.length - s + CONTEXTE_MONTRE);
  if (f < a.length && estDemiHaut(a.charCodeAt(f - 1))) f--;
  return {
    avant: a.slice(p, a.length - s), apres: b.slice(p, b.length - s),
    debut: a.slice(d, p), fin: a.slice(a.length - s, f), coupeAuDebut: d > 0, coupeALaFin: f < a.length,
  };
}

/**
 * 🔴 Ce que la page du oui ne saurait montrer en entier ne s'y prépare pas : un passage changé du sujet ou du corps plus
 * long que `PASSAGE_MONTRE_MAX` se change dans la console, où le modèle se lit en entier.
 */
function changementTropLong(avant: EmailTemplateInput, apres: EmailTemplateInput): string | null {
  for (const [k, champ] of [['subject', 'du sujet'], ['body', 'du corps']] as const) {
    const c = passageChange(avant[k], apres[k]);
    if (c !== null && Math.max(c.avant.length, c.apres.length) > PASSAGE_MONTRE_MAX) {
      return `ce changement ${champ} porte sur plus de ${PASSAGE_MONTRE_MAX.toLocaleString('fr-FR')} caractères d’un seul tenant : la page du oui `
        + 'ne saurait le montrer en entier. Il se fait dans la console (Modèles d’e-mail), où le modèle se lit en entier';
    }
  }
  return null;
}

/** Ce qui change d'un texte du modèle, tel que la page le montre : le passage avant, puis après, dans le texte qui l'entoure. */
function lignesDuChangement(champ: 'Le sujet' | 'Le corps', a: string, b: string): string[] {
  const c = passageChange(a, b);
  if (c === null) return [];
  const autour = (passage: string) => `${c.coupeAuDebut ? '…' : ''}${texteMontre(c.debut + passage + c.fin)}${c.coupeALaFin ? '…' : ''}`;
  const [x, y] = [autour(c.avant), autour(c.apres)];
  if (x === y) return [`${champ} ne change que par des caractères que cette page ne montre pas (espaces, sauts de ligne, guillemets, caractères invisibles).`];
  return [`${champ}, avant : « ${x} »`, `${champ}, après : « ${y} »`];
}
/** Les scénarios touchés, nommés. */
const scenariosNommes = (s: readonly string[]): string => s.map(nomSur).join(', ');

/**
 * Un nom saisi (un webhook, un scénario, une campagne, un agent IA), entre guillemets, sans ce qui le ferait passer pour
 * autre chose. Le répondeur préparé par `set_default_responder` (B1) nomme sa cible par lui.
 */
export const nomSur = (s: string): string => `« ${s.replace(NOM_DEGUISE, '').replace(/\s{2,}/g, ' ').trim()} »`;
/** Une durée en secondes, dite en jours, heures, minutes ou secondes entiers. */
function duree(s: number): string {
  if (s % 86400 === 0) return pluriel(s / 86400, 'jour');
  if (s % 3600 === 0) return pluriel(s / 3600, 'heure');
  if (s % 60 === 0) return pluriel(s / 60, 'minute');
  return pluriel(s, 'seconde');
}

/** Le type d'un champ de formulaire, dit en mots (B10, livraison 7c). */
const TYPE_DE_CHAMP: Readonly<Record<FlowFieldType, string>> = {
  text: 'texte', email: 'e-mail', phone: 'téléphone', number: 'nombre', passcode: 'code', textarea: 'texte long', date: 'date',
  dropdown: 'liste', radio: 'choix unique', checkbox: 'cases à cocher', optin: 'case de consentement',
};
const TEXTE_D_ECRAN = { heading: 'le titre', subheading: 'le sous-titre', body: 'le texte', caption: 'la légende' } as const;

/** Quand un élément s'affiche : son champ source et la valeur attendue. */
function phraseDeCondition(c: ConditionLisible): string {
  if (typeof c.value === 'boolean') return `seulement si la case ${nomSur(c.field)} ${c.value === (c.op === 'eq') ? 'est cochée' : 'n’est pas cochée'}`;
  return `seulement si ${nomSur(c.field)} ${c.op === 'eq' ? 'vaut' : 'ne vaut pas'} ${nomSur(c.value)}`;
}

/**
 * Un écran tel que le contact le remplira : ses éléments dans l'ordre, chaque question avec ce qu'elle range et où, puis
 * son bouton tel que Meta l'affiche (le dernier écran porte le bouton final, dit à part). 🔴 Toute case de consentement
 * cochée inscrit le contact aux envois marketing, quel que soit son rangement (`src/webhooks/flow-mapping.ts`) : la page le
 * dit pour chacune.
 */
function ligneDEcran(e: EcranLisible, i: number, dernier: boolean): string {
  const elements = e.elements.map((el) => {
    const si = el.visible_if ? `, ${phraseDeCondition(el.visible_if)}` : '';
    if (el.kind === 'image') return `une image${si}`;
    if (el.kind === 'field') {
      const choix = el.options ? `, choix ${el.options.map(nomSur).join(', ')}` : '';
      const champ = `rangée dans le champ ${nomSur(el.save_to)} de la fiche`;
      const rangement = el.type !== 'optin'
        ? `, ${champ}`
        : el.save_to === WHATSAPP_OPTIN_FIELD_KEY
          ? ', cochée, elle donne le consentement WhatsApp du contact (envois marketing)'
          : `, ${champ} ; cochée, elle donne aussi le consentement WhatsApp du contact (envois marketing)`;
      return `la question ${nomSur(el.label)} (${TYPE_DE_CHAMP[el.type] ?? el.type}, ${el.required ? 'obligatoire' : 'facultative'}${choix})${rangement}${si}`;
    }
    return `${TEXTE_D_ECRAN[el.kind]} ${nomSur(el.text)}${si}`;
  });
  return `Écran ${i + 1}${e.title ? ` ${nomSur(e.title)}` : ''} : ${elements.join(' ; ')}${dernier ? '' : ` ; son bouton ${nomSur(libelleDEcran(e.cta))}`}.`;
}

/** Ce que chaque appel du webhook fera une fois le changement fait, et qui peut l'appeler (B10, livraison 7a). */
function recapitulatifReglageWebhook(g: Extract<EnvoiGarde, { type: 'configuration_webhook' }>): string[] {
  const r = g.reglage;
  const nom = nomSur(g.webhookNom);
  const lignes: string[] = g.change.length > 0 ? [`Ce qui change : ${g.change.join(', ')}.`] : [];
  if (!r.enabled) lignes.push(`Le webhook ${nom} reste éteint : ses appels sont refusés, rien ne part.`);
  if (r.workflowId !== null && g.scenarioNom !== null) {
    lignes.push(`Dès votre clic, chaque appel du webhook ${nom} lance le scénario ${nomSur(g.scenarioNom)} : le contact que l’appel désigne reçoit ses messages.`);
    if (!g.publie) lignes.push('Ce scénario n’est pas publié : il ne fait rien tant qu’il ne l’est pas.');
    lignes.push('Le contact n’a pas forcément écrit récemment : le scénario doit commencer par un modèle approuvé, sinon il est refusé au démarrage.');
    if (r.startNodeId !== null) lignes.push('Le scénario démarre à un bloc précis, pas à son début.');
    lignes.push(r.cooldownSeconds === null
      ? 'Un même contact ne relance pas le scénario avant l’anti-rebond par défaut des automations.'
      : r.cooldownSeconds === 0
        ? 'Aucun anti-rebond : chaque appel relance le scénario, même pour un contact qui vient de le recevoir.'
        : `Un même contact ne relance pas le scénario avant ${duree(r.cooldownSeconds)}.`);
  } else if (g.campagne === null) {
    lignes.push(`Dès votre clic, le webhook ${nom} range ce que chaque appel lui envoie.`);
  }
  if (g.campagne !== null) {
    lignes.push(`La campagne ${nomSur(g.campagne)} se nourrit de ce webhook : chaque contact qu’il fait entrer la reçoit, tant qu’elle tourne.`);
  }
  lignes.push(r.mapping.some((m) => m.cible === CIBLE_TELEPHONE)
    ? `Il range ${pluriel(r.mapping.length, 'valeur')} du contenu reçu, dont le téléphone, qui désigne le contact.`
    : 'Aucune valeur ne désigne le téléphone : ses appels ne touchent aucun contact.');
  lignes.push(r.createContact ? 'Un numéro inconnu crée une fiche de contact.' : 'Un numéro inconnu ne crée rien : seuls les contacts déjà connus sont touchés.');
  lignes.push(r.optIn
    ? 'Les contacts qu’il touche sont déclarés consentants au marketing, sur votre attestation.'
    : 'Il ne déclare aucun consentement : les fiches qu’il crée sont écartées des campagnes marketing.');
  lignes.push(g.secret ? 'Seul un appel qui porte son secret (en-tête X-Webhook-Secret) est accepté.' : 'Sans secret, quiconque connaît son adresse peut l’appeler.');
  return lignes;
}

function hoteDeLAdresse(url: string): string {
  try { return new URL(url).host; } catch { return 'adresse illisible'; }
}

/**
 * L'application relue (B10, livraison 6b) : une autorisation DE l'espace (cherchée dans sa liste, comme une clé), vivante,
 * ou finie mais dont une création vit encore (la liste de la console la garde pour qu'un admin la coupe) ; ce qu'elle a
 * créé, nommé.
 */
async function releverRevocationApplication(
  deps: DepsEnvoisAuOui, tenant: string, autorisation: string, courante: boolean,
): Promise<Issue<EnvoiGarde>> {
  const a = (await deps.revocations.autorisations.lister(tenant)).find((x) => x.id === autorisation);
  if (!a) return refus(404, APPLICATION_INCONNUE);
  const c = clientDeLAutorisation(a);
  return {
    ok: true,
    valeur: {
      type: 'revocation_application', autorisation, nom: `l’application « ${c.nom} »`, client: c.nom, marque: c.marque, hote: c.hote,
      connectee: a.connectee, courante,
      cles: a.creations.cles.map((k) => ({ id: k.id, nom: k.name })),
      adresses: a.creations.adresses.map((w) => ({ id: w.id, hote: hoteDeLAdresse(w.url) })),
    },
  };
}

/** Révoquer la clé, par le MÊME dépôt que la page Clés d'API, et le MÊME journal. Déjà révoquée (une reprise, la console) : rien. */
async function executerRevocationCle(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'revocation_cle' }>, auteur: { auth: { userId: string } }, audit: AuditSink,
): Promise<ResultatAction> {
  if (!(await deps.revocations.cles.revoke(tenant, g.cle))) return { ok: true, etat: 'deja_revoquee' };
  await makeJournal(audit)(tenant, auteur, 'cle_api.revoquee', { kind: 'api_key', id: g.cle });
  return { ok: true, etat: 'revoquee' };
}

/**
 * Révoquer l'application, par le MÊME dépôt que la page Applications autorisées : son accès, et dans la même transaction
 * ce qu'elle a créé (lot D de l'audit) ; le journal en garde les identifiants, comme la route. Rien à couper (une reprise,
 * la console) : rien n'est journalisé.
 */
async function executerRevocationApplication(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'revocation_application' }>, auteur: { auth: { userId: string } }, audit: AuditSink,
): Promise<ResultatAction> {
  const coupees = await deps.revocations.autorisations.revoquer(tenant, g.autorisation);
  if (coupees === null) return { ok: true, etat: 'deja_revoquee' };
  await makeJournal(audit)(tenant, auteur, 'oauth.revoque', { kind: 'oauth_autorisation', id: g.autorisation }, {
    cles: coupees.cles.map((c) => c.id), adresses: coupees.adresses.map((a) => a.id),
  });
  return { ok: true, etat: 'revoquee' };
}

/** Ce que la page dit d'un pas, avec les mots de la page Offre et de l'onglet de la ligne de crédit. */
function recapitulatifQuantite(g: Extract<EnvoiGarde, { type: 'quantite_offre' }>): string[] {
  const prix = `${prixHt(g.prixHtCentimes, g.devise)} par ${g.periodicite === 'an' ? 'an' : 'mois'}`;
  const passe = `de ${unites(g.depuis, g.objet)} à ${unites(g.cible, g.objet)}`;
  const ajout = g.cible > g.depuis;
  if (g.objet === 'sieges') {
    return ajout
      ? [`Votre formule Pro passe ${passe}. Un utilisateur de plus coûte ${prix} : le prorata jusqu’à la fin de votre période est facturé maintenant, sur la carte de la formule Pro (pendant un essai, rien n’est facturé avant sa fin).`]
      : [`Votre formule Pro passe ${passe}. La période en cours n’est pas remboursée, et reprendre cet utilisateur plus tard facturera de nouveau un prorata.`,
        'Le retrait est refusé tant que les membres actifs, invitations en attente comprises, ne tiennent pas dans les utilisateurs qui restent.'];
  }
  if (g.objet === 'packs') {
    if (g.paiementAOuvrir) {
      return [`Votre clic prépare la page de paiement de Stripe pour un pack de 1 000 contacts, à ${prix}, sur un abonnement à part : son lien s’affiche ici, et rien n’est payé avant que vous le régliez sur cette page.`];
    }
    return ajout
      ? [`Votre espace passe ${passe}. Un pack de plus coûte ${prix} : le prorata jusqu’à la fin de la période en cours est facturé maintenant, sur la carte de l’abonnement qui paie vos contacts (pendant l’essai d’une formule Pro, rien n’est facturé avant sa fin).`]
      : [`Votre espace passe ${passe}. La période en cours n’est pas remboursée. Vos contacts doivent tenir dans la limite qui reste : aucun n’est effacé pour faire de la place.`];
  }
  return ajout
    ? [`La ligne de crédit passe ${passe}. Un numéro de plus coûte ${prix} : le prorata jusqu’à la fin de votre période est facturé maintenant, sur la carte de l’option. Il ne compte qu’une fois ce paiement fait.`]
    : [`La ligne de crédit passe ${passe}. Le retrait ne passe pas sous les numéros qu’elle paie déjà.`];
}

/** Le numéro fourni à la fin du Pro, avec les mots de la confirmation de la page Offre. */
const lignesDuNumero = (numero: SuiteDuNumero, devise: Devise | undefined): string[] => (numero === 'rendu'
  ? ['Votre numéro WhatsApp fourni sera alors rendu : ses envois seront coupés, puis il sera libéré 7 jours après.']
  : numero === 'facture'
    ? [`Votre numéro WhatsApp fourni passera alors à ${prixHt(TARIFS_HT[devise ?? 'eur'].numero.mois, devise)} par mois, sur la même carte. Vous pouvez aussi choisir de le rendre, sur la page Offre de la console.`]
    : []);

/**
 * Ce que la page dit d'un changement de formule. 🔴 La montée dit la différence de la grille et son prorata, jamais un montant
 * exact : Stripe le calcule au clic, à la seconde, et un code promo le change.
 */
function recapitulatifChangementDeFormule(g: Extract<EnvoiGarde, { type: 'changer_formule' }>): string[] {
  const an = g.periodicite === 'an';
  const periode = an ? 'an' : 'mois';
  const prix = `${prixHt(g.prixHtCentimes, g.devise)} par ${periode}`;
  if (g.vers === 'pro') {
    const solo = TARIFS_HT[g.devise ?? 'eur'].solo[g.periodicite];
    return [
      `Votre espace passe de la formule Solo à la formule Pro dès votre clic : ${prix}, au lieu de ${prixHt(solo, g.devise)}, sur la carte de votre abonnement.`,
      `La différence est débitée tout de suite : ${prixHt(g.prixHtCentimes - solo, g.devise)} pour ${an ? 'une année entière' : 'un mois entier'}, hors code promo, au prorata du temps qui reste jusqu’${g.finLe === null ? 'à la fin de la période en cours' : `au ${dateDeParis(g.finLe)}`}.`,
      ...(g.reprise ? ['Votre résiliation programmée est annulée : l’abonnement continue.'] : []),
      'Si le paiement n’aboutit pas, rien ne change : votre espace reste en formule Solo.',
    ];
  }
  const { contacts, conservationJours } = DROITS.solo.limites;
  return [
    `Votre formule Pro reste ouverte ${g.finLe === null ? 'jusqu’à la fin de la période en cours' : `jusqu’au ${dateDeParis(g.finLe)}`} : vous gardez tout jusque-là. Rien n’est débité à votre clic, et rien n’est remboursé.`,
    `Ensuite, votre espace passe en formule Solo, à ${prix}, débités sur la même carte.`,
    `En Solo : un seul utilisateur (les autres seront suspendus), ${contacts} contacts et ${conservationJours} jours d’historique.`,
    ...lignesDuNumero(g.numero, g.devise),
    'Vous pourrez annuler ce passage jusqu’à cette date.',
  ];
}

/** La personne seule, sans le reste de l'action : un numéro, ou une fiche. */
export const personneDe = (p: PersonneDEnvoi): PersonneDEnvoi => ('telephone' in p ? { telephone: p.telephone } : { contact: p.contact });

type CibleIndividuelle = { type: 'modele'; modele: string; langue: string } | { type: 'envoi_scenario'; code: string };

/**
 * Le corps de `POST /v1/sends` d'un envoi à une personne : le MÊME à la préparation, au clic et à chaque reprise, donc la
 * même empreinte sous la même clé. L'accord de la personne est déclaré au nom de celle qui a préparé (décision de Julien du
 * 2026-10-25) ; le chemin partagé l'écrit sur la fiche et refuse d'y lever un STOP (`appliquerConsentement`).
 */
function corpsIndividuel(
  c: CibleIndividuelle, personne: PersonneDEnvoi, valeurs: readonly string[], declarePar: string, cle?: string,
): Record<string, unknown> {
  return {
    ...(cle === undefined ? {} : { idempotencyKey: cle }),
    // `category: utility` ne déclare rien pour un scénario : l'envoi prend la plus stricte de celle-ci et de celle que Meta
    // donne à son template d'ouverture (`categoriePlusStricte`), donc celle de Meta.
    ...(c.type === 'modele' ? { target: { template: { name: c.modele, language: c.langue } } } : { target: { scenario: c.code }, category: 'utility' }),
    ...(valeurs.length > 0 ? { params: valeurs.map((v, i) => ({ position: i + 1, source: { type: 'literal', value: v } })) } : {}),
    recipients: [{
      ...('telephone' in personne ? { phone: personne.telephone } : { contactId: personne.contact }),
      // 🔴 Cette phrase ne se réécrit PAS avec les autres (« votre IA », 2026-12-25) : elle entre dans l'empreinte de la clé
      // d'idempotence. Changée, un envoi déjà parti puis repris de part et d'autre d'un déploiement serait refusé en 422,
      // la page dirait de redemander un bouton, et ce second bouton, d'une autre clé, ferait partir le message deux fois.
      consent: 'opted_in', consentSource: `déclaré dans Claude par ${declarePar}`,
    }],
  };
}

const STATUTS_DE_REFUS: ReadonlySet<number> = new Set([400, 402, 403, 404, 409, 413, 415, 422, 503]);

/**
 * Le refus que l'envoi rendrait (`{ error, code, upgradeUrl }`), avec sa phrase, son code et l'adresse de l'offre.
 * `reformuler` : la phrase dite avec les mots de l'outil qui prépare.
 */
function refusDeLEnvoi(r: ReponseEnvoi, reformuler: (phrase: string) => string = (p) => p): Issue<never> {
  const c = r.corps as { error?: unknown; code?: unknown; upgradeUrl?: unknown } | null;
  const statut = (STATUTS_DE_REFUS.has(r.statut) ? r.statut : 422) as StatutRefus;
  const phrase = typeof c?.error === 'string' ? reformuler(c.error) : `refus ${r.statut}`;
  const details = {
    ...(typeof c?.code === 'string' ? { code: c.code } : {}),
    ...(typeof c?.upgradeUrl === 'string' ? { upgradeUrl: c.upgradeUrl } : {}),
  };
  return Object.keys(details).length > 0 ? refus(statut, phrase, details) : refus(statut, phrase);
}

/**
 * 🔴 LE PDF DE LA PERSONNE, RECOPIÉ À LA PRÉPARATION (lot C du plan du 2026-12-18). Son adresse est signée et courte : le
 * clic d'un admin, des heures plus tard, tomberait sur un lien expiré. Elle est donc lue ICI, une fois, après que la cible
 * a été jugée (un modèle sans en-tête Document ne télécharge rien), par la MÊME recopie que `POST /v1/sends` (le
 * téléchargement gardé, 5 Mo au plus), rangée sous le numéro que l'envoi visera (`waIdOfTarget`, le numéro de la fiche
 * sinon son BSUID, comme `buildRecipients`) ; le oui ne garde que son code et son nom. Au clic, le document arrive déjà
 * recopié (`{ code, nom }`) : rien n'est relu. L'adresse ne s'écrit ni ne se journalise nulle part.
 */
async function documentDeLaPersonne(
  deps: DepsEnvoisAuOui, tenant: string, personne: PersonneDEnvoi, fiche: ContactRow | null, d: DocumentDeLaPersonne,
): Promise<DocumentRecopie | { refus: Issue<never> }> {
  if ('code' in d) return { code: d.code, nom: d.nom };
  const cible = 'telephone' in personne ? personne.telephone : fiche?.phoneE164 ?? fiche?.bsuid ?? null;
  if (cible === null) return { refus: refus(422, 'cette fiche n’a ni numéro ni identifiant WhatsApp : rien ne peut lui partir', { code: 'no_phone' }) };
  const rendre = deps.individuels.documents.places.prendre();
  if (rendre === null) return { refus: refus(503, 'trop de documents en cours de téléchargement : réessayez dans un instant', { code: 'rate_limited' }) };
  let copie: DocumentRecopie | { refus: string };
  try {
    copie = await recopierDocumentDonne(deps.individuels.documents.recopie, {
      tenantId: tenant, waId: waIdOfTarget(cible), url: d.url, ...(d.nom !== undefined ? { nom: d.nom } : {}),
    });
  } finally {
    rendre();
  }
  if ('refus' in copie) return { refus: refus(422, `document_url : ${copie.refus}`, { code: 'invalid_header_media' }) };
  return copie;
}

/**
 * Relit un envoi à une personne : la fiche (une personne qui a dit STOP, ou bloquée, est refusée dès la préparation), puis
 * la cible, jugée par les pièces de l'envoi (`jugerCible`) : le modèle approuvé chez Meta et ses variables, le scénario
 * qui peut partir, la catégorie de Meta, qui entre dans ce qui a été montré.
 */
async function releverIndividuel(
  deps: DepsEnvoisAuOui, tenant: string, fonctions: ReadonlySet<Fonction>, d: DemandeIndividuelle,
): Promise<Issue<EnvoiGarde>> {
  // Faire partir un scénario est une fonction des scénarios, relue au clic aussi (`fonctionDe`) ; un modèle part dans
  // toutes les offres, comme depuis l'écran Modèles.
  if (d.type === 'envoi_scenario' && !fonctions.has('scenarios')) return refusFonction('scenarios');
  const personne = personneDe(d);
  const fiche = 'contact' in personne
    ? (estUuid(personne.contact) ? await deps.individuels.contacts.getById(tenant, personne.contact) : null)
    : await deps.individuels.contacts.findByPhone(tenant, personne.telephone);
  if ('contact' in personne && fiche === null) return refus(404, 'contact introuvable dans cet espace', { code: 'contact_not_found' });
  if (fiche?.optInStatus === 'opted_out') return refus(409, 'cette personne a répondu STOP : rien ne lui est écrit', { code: 'opted_out' });
  if (fiche?.blockedAt) return refus(409, 'ce contact est bloqué : rien ne lui est écrit', { code: 'blocked_contact' });
  // Le numéro masqué que le récapitulatif montre, jamais le numéro entier ni le nom.
  const destinataire = numeroMasque('telephone' in personne ? personne.telephone : fiche?.phoneE164 ?? fiche?.bsuid ?? '');
  const commun = { valeurs: [...d.valeurs], declarePar: d.declarePar, destinataire, ...personne };
  if (d.type === 'modele') {
    const cible = { type: 'modele' as const, modele: d.modele, langue: d.langue };
    const avecDocument = d.document !== undefined;
    const j = await deps.individuels.jugerCible(tenant, corpsIndividuel(cible, personne, d.valeurs, d.declarePar), { documentHorsCorps: avecDocument });
    // Les mots de l'API (`recipients.0.document`) deviennent ceux de Claude, qui donne `document_url`.
    if (!j.ok) return refusDeLEnvoi(j.reponse, (m) => m.replaceAll('recipients.0.document', 'document_url'));
    const document = d.document === undefined ? null : await documentDeLaPersonne(deps, tenant, personne, fiche, d.document);
    if (document !== null && 'refus' in document) return document.refus;
    return {
      ok: true,
      valeur: { ...cible, nom: `le modèle « ${d.modele} » (${d.langue})`, categorie: j.categorie, ...commun, ...(document === null ? {} : { document }) },
    };
  }
  // Le scénario par son identifiant ou son code ; un nom, l'envoi le résout. Puis son code, que l'envoi vise : une reprise
  // part vers le MÊME scénario (son nom, lui, entre dans l'empreinte : renommé avant le clic, le clic est refusé).
  const ref = estUuid(d.scenario) ? (await deps.individuels.scenarios.lireParApi(tenant, d.scenario))?.code ?? null : d.scenario;
  if (ref === null) return refus(404, SCENARIO_INCONNU, { code: 'scenario_not_found' });
  const j = await deps.individuels.jugerCible(tenant, corpsIndividuel({ type: 'envoi_scenario', code: ref }, personne, d.valeurs, d.declarePar), { documentHorsCorps: false });
  if (!j.ok) return refusDeLEnvoi(j.reponse);
  const ligne = j.workflowId === null ? null : await deps.individuels.scenarios.lireParApi(tenant, j.workflowId);
  if (!ligne?.code) return refus(404, SCENARIO_INCONNU, { code: 'scenario_not_found' });
  return {
    ok: true,
    valeur: { type: 'envoi_scenario', nom: `le scénario « ${ligne.name} »`, scenario: ligne.id, code: ligne.code, categorie: j.categorie, ...commun },
  };
}

/** Le bouton nomme l'effet (décision du 24 novembre) : ce qui part, et à combien. */
export function libelleEnvoi(g: EnvoiGarde): string {
  // Les mots de l'action en masse de la liste des contacts (« Passer en opt-in »), et le nombre de fiches qui changent.
  if (g.type === 'consentement_contacts') return `Passer ${pluriel(g.changent, 'contact')} en ${NOM_DU_CONSENTEMENT[g.accord]}`;
  if (g.type === 'modele') return 'Envoyer à 1 contact';
  if (g.type === 'envoi_scenario') return 'Lancer le scénario pour 1 contact';
  if (g.type === 'poussee_optout') return g.requete === null ? 'Couper la poussée des désabonnements' : 'Prévenir cet appel à chaque désabonnement';
  if (g.type === 'effacement_messages') return `Effacer ${pluriel(g.messages, 'message')}`;
  // Le bouton nomme l'effet, pas l'agent : un nom (jusqu'à 120 caractères) dépasserait la borne du libellé (80, 0316), et
  // le récapitulatif le nomme en entier.
  if (g.type === 'suppression_agent') return 'Supprimer l’agent';
  if (g.type === 'renvoi_destinataire') return 'Renvoyer à 1 destinataire';
  if (g.type === 'quantite_offre') {
    if (g.paiementAOuvrir) return 'Ouvrir le paiement d’un pack de contacts';
    return `${g.cible > g.depuis ? 'Ajouter' : 'Retirer'} 1 ${QUANTITES[g.objet].une}`;
  }
  if (g.type === 'resiliation_pro') return `${g.resilier ? 'Résilier' : 'Garder'} la formule ${g.formule === 'solo' ? 'Solo' : 'Pro'}`;
  if (g.type === 'demarrer_pro') return 'Démarrer la formule Pro maintenant';
  if (g.type === 'changer_formule') return g.vers === 'pro' ? 'Passer en formule Pro maintenant' : 'Passer en formule Solo à l’échéance';
  // Le bouton nomme l'effet, pas la clé ni l'application (leurs noms dépasseraient la borne du libellé) : le récapitulatif
  // les nomme en entier.
  if (g.type === 'revocation_cle') return 'Révoquer la clé d’API';
  if (g.type === 'revocation_application') return 'Révoquer l’application';
  // L'équipe (B10, livraison 6c) : le bouton nomme le geste, le récapitulatif la personne.
  if (g.type === 'invitation_membre') return 'Inviter le membre';
  if (g.type === 'promotion_admin') return 'Nommer administrateur';
  if (g.type === 'reactivation_membre') return 'Réactiver le compte';
  if (g.type === 'retrait_membre') return 'Supprimer le compte';
  if (g.type === 'delier_numero') return 'Délier le numéro';
  if (g.type === 'relier_numero') return 'Relier le numéro';
  if (g.type === 'deconnexion_numero') return 'Déconnecter le numéro';
  // Les webhooks entrants (B10, livraison 7a) : le bouton nomme le geste, le récapitulatif le webhook.
  if (g.type === 'configuration_webhook') return g.branchement ? 'Brancher le scénario' : g.allumage ? 'Allumer le webhook' : 'Modifier le webhook';
  if (g.type === 'suppression_webhook') return 'Supprimer le webhook';
  if (g.type === 'retrait_secret_webhook') return 'Retirer le secret';
  // L'e-mail (B10, livraison 7b).
  if (g.type === 'suppression_boite_email') return 'Supprimer la boîte';
  if (g.type === 'modification_modele_email') return 'Modifier le modèle';
  if (g.type === 'suppression_modele_email') return 'Supprimer le modèle';
  if (g.type === 'publication_formulaire') return 'Publier le formulaire';
  if (g.type === 'retrait_formulaire') return 'Retirer le formulaire';
  if (g.type === 'configuration_automation') return g.allumage ? 'Allumer l’automation' : 'Modifier l’automation';
  // Le bouton nomme le geste, le récapitulatif le scénario (un nom dépasserait la borne du libellé, 80, 0316).
  if (g.type === 'suppression_scenario') return 'Supprimer le scénario';
  if (g.type === 'suppression_widget') return 'Supprimer la bulle';
  if (g.type === 'publication_chaine') return 'Publier sur la chaîne';
  if (g.type === 'publication_mba') return 'Envoyer les outils chez Meta';
  if (g.type === 'configuration_connecteur') return 'Changer l’adresse du système';
  const n = pluriel(g.etat.recipientCount, 'contact');
  // Une campagne de scénario (B10, livraison 9c) : le clic démarre le scénario pour chacun, comme le bouton d'un scénario
  // envoyé à une personne. Aux heures ouvrées, « pendant les heures d’ouverture », sans « de l’espace » : 70 caractères au
  // plus pour 20 000 contacts, sous la borne du libellé (80, 0316).
  if (g.etat.scenario !== null) {
    if (g.reprise) return `Reprendre le scénario pour ${n}`;
    if (g.etat.prevueLe !== null) return `Programmer le scénario pour ${n}`;
    return g.etat.heuresOuvrees ? `Lancer le scénario pour ${n}, pendant les heures d’ouverture` : `Lancer le scénario pour ${n}`;
  }
  if (g.reprise) return `Reprendre l’envoi à ${n}`;
  if (g.etat.prevueLe !== null) return `Programmer l’envoi à ${n}`;
  // Aux heures ouvrées, le clic ne fait partir qu'à l'ouverture (relecture de la 9b) : le bouton le dit (68 caractères au
  // plus pour 10 000 contacts, sous la borne du libellé, 80).
  return g.etat.heuresOuvrees ? `Envoyer à ${n}, ${PENDANT_LES_HEURES}` : `Envoyer à ${n}`;
}

/** Ce que la page et le bouton disent d'une campagne aux heures ouvrées (relecture de la 9b). */
const PENDANT_LES_HEURES = 'pendant les heures d’ouverture de l’espace';

/**
 * La phrase de la reprise du fil d'un scénario qui part (la politique `campagne_scenario`, qu'un envoi à une personne et
 * une campagne de scénario partagent : `reprise: 'oui'`, `sessionRemplacee`, `devantUnEvenement: 'remplace'`), une fois
 * écrite pour leurs deux pages.
 */
const REPRISE_DU_FIL = 'Il reprend la conversation à l’équipe ou à l’agent IA qui la tenait, et remplace un scénario en cours.';

/** Ce que la page montre au-dessus du bouton, écrit ici (le CSM ne choisit pas les mots de ce qui vaut accord). */
export function recapitulatifEnvoi(g: EnvoiGarde): string[] {
  if (g.type === 'modele' || g.type === 'envoi_scenario') {
    const avec = g.valeurs.length > 0 ? `, avec : ${g.valeurs.map((v) => `« ${v} »`).join(', ')}` : '';
    // Le clic confirme l'accord que la personne qui a préparé a déclaré dans Claude (la fiche le trace à son nom) : l'admin
    // qui clique le lit ici.
    const accord = 'Ce clic confirme l’accord de cette personne pour recevoir vos messages, déclaré dans votre IA par celle ou '
      + 'celui qui a préparé cet envoi, sous la responsabilité de l’espace : sa fiche passe en « accepte » (marketing '
      + 'compris). Une personne qui a répondu STOP ne reçoit rien.';
    if (g.type === 'modele') {
      // Le PDF propre à la personne, nommé : l'admin qui clique sait quel document part (lot C du plan du 2026-12-18).
      const piece = g.document === undefined ? '' : `, avec le document « ${g.document.nom} » en en-tête`;
      return [`Le modèle « ${g.modele} » (${g.langue}, ${g.categorie}) part vers le ${g.destinataire}${avec}${piece}, dès votre clic. Un message parti ne se rattrape pas.`, accord];
    }
    return [
      `Le ${g.nom.replace(/^le /, '')} démarre pour le ${g.destinataire}${avec}, dès votre clic : son premier message part (${g.categorie}), et les réponses suivent le scénario.`,
      REPRISE_DU_FIL,
      accord,
    ];
  }
  if (g.type === 'consentement_contacts') return recapitulatifConsentement(g);
  if (g.type === 'poussee_optout') {
    if (g.requete === null) {
      return [`L’appel « ${g.nomActuel ?? ''} » n’est plus prévenu des désabonnements. Les refus restent respectés ici : seul votre autre système n’en est plus informé.`];
    }
    return [
      `À chaque désabonnement, ${g.nom} reçoit le numéro de la personne et ce qu’il lit de sa fiche (son nom, ses étiquettes, ses champs) : ces données partent chez ce tiers, dès votre clic.`,
      ...(g.nomActuel === null ? [] : [`Il remplace l’appel « ${g.nomActuel} », prévenu jusqu’ici.`]),
    ];
  }
  if (g.type === 'effacement_messages') {
    // Les mots du bouton de l'Inbox : irréversible, et la fenêtre fermée, qui ne se devine pas.
    const ceux = g.messages === 1
      ? 'Le seul message de cette conversation est effacé pour de bon.'
      : `Les ${g.messages} messages de cette conversation sont effacés pour de bon, reçus comme envoyés.`;
    return [
      `${ceux} La conversation reste dans l’Inbox, vide.`,
      'La fenêtre de 24 heures se calcule sur le dernier message reçu : après l’effacement, elle est fermée, et vous ne '
        + 'pourrez plus répondre librement à ce contact tant qu’il ne vous aura pas réécrit.',
      'Votre IA vous a montré laquelle dans la conversation, avant de vous envoyer ici. L’effacement ne se rattrape pas.',
    ];
  }
  if (g.type === 'suppression_agent') {
    // Les mots de la confirmation de sa page (`web/app/agents/page.tsx`), rôle de répondeur compris.
    return [
      `L’agent IA « ${g.label} » est supprimé pour de bon : ses conversations, ses outils et sa base de connaissance partent `
        + 'avec lui, et les blocs de scénario qui l’utilisent cesseront de répondre.',
      ...(g.repondeur ? ['C’est lui qui répond au client : les messages que personne ne tient iront à l’équipe.'] : []),
      'Votre IA vous a montré lequel dans la conversation, avant de vous envoyer ici. La suppression ne se rattrape pas.',
    ];
  }
  if (g.type === 'renvoi_destinataire') {
    return [
      `Le destinataire en échec de ${g.nom} reçoit à nouveau ${g.modele ?? 'son premier message'}, avec ses variables relues sur sa fiche, dès votre clic.`,
      ...(g.erreur === null ? [] : [`Son échec : ${g.erreur}`]),
      'Si une variable manque toujours sur sa fiche, rien ne part, et le clic le dit. Votre IA vous a montré lequel dans la '
        + 'conversation, avant de vous envoyer ici. Un message parti ne se rattrape pas.',
    ];
  }
  if (g.type === 'quantite_offre') return recapitulatifQuantite(g);
  if (g.type === 'resiliation_pro') {
    const formule = g.formule === 'solo' ? 'Solo' : 'Pro';
    if (!g.resilier) return [`La résiliation de la formule ${formule} est annulée : elle continue, et se renouvelle à son échéance, sur la même carte.`];
    // Les mots de la confirmation de la page Offre (`AbonnementPro.tsx`), l'essai et le numéro fourni compris.
    const quand = g.finLe === null ? 'jusqu’à la fin de la période en cours' : `jusqu’au ${dateDeParis(g.finLe)}`;
    return [
      `Votre formule ${formule} reste ouverte ${quand} : vous gardez tout jusque-là.${g.enEssai ? ' Vous ne serez pas prélevé.' : ' Rien n’est remboursé.'} Ensuite, votre espace repasse en formule Free.`,
      ...lignesDuNumero(g.numero, g.devise),
      'Vous pourrez annuler cette résiliation jusqu’à cette date.',
    ];
  }
  if (g.type === 'changer_formule') return recapitulatifChangementDeFormule(g);
  if (g.type === 'demarrer_pro') {
    // Les mots de la confirmation de la page Offre (`DemarrerPro.tsx`) : l'essai qui s'arrête, et le prix de la formule.
    const an = g.periodicite === 'an';
    const formule = g.prixHtCentimes === null ? '' : ` (${an ? 'Annuel' : 'Mensuel'}, ${prixHt(g.prixHtCentimes, g.devise)} par ${an ? 'an' : 'mois'})`;
    return [
      `Votre essai gratuit s’arrête dès votre clic, au lieu du ${dateDeParis(g.essaiFinLe)} : votre formule Pro${formule} est prélevée tout de suite sur la carte enregistrée au début de l’essai.`,
      'S’il refuse, rien ne change et l’essai continue.',
    ];
  }
  if (g.type === 'revocation_cle') {
    const usage = g.aServi ? '' : ' Elle n’a encore jamais servi.';
    // La clé que la publication de l'agent de Meta pose chez Meta : la phrase de la console, une neuve s'y pose seule.
    if (g.relais) {
      return [`La clé d’API « ${g.cleNom} » est révoquée dès votre clic : l’agent de Meta ne pourra plus appeler vos outils jusqu’au prochain « Envoyer » dans ses outils, qui posera une clé neuve.${usage}`];
    }
    return [
      `La clé d’API « ${g.cleNom} » est révoquée dès votre clic : l’application qui s’en sert ne peut plus appeler l’API.${usage}`,
      ...(g.application === null ? [] : [`Elle a été créée par l’application « ${g.application.nom} »${provenanceEnFrancais(g.application.marque, g.application.hote)}.`]),
      'Une clé révoquée ne se rétablit pas : il faudra en créer une autre et la poser dans cette application.',
    ];
  }
  if (g.type === 'revocation_application') {
    // Ce qu'elle a créé, NOMMÉ comme dans la boîte de la console : les clés par leur nom, les webhooks par leur hôte.
    const noms = g.cles.map((k) => `« ${k.nom} »`).join(', ');
    const hotes = g.adresses.map((w) => w.hote).join(', ');
    return [
      `L’application « ${g.client} »${provenanceEnFrancais(g.marque, g.hote)} perd son accès à l’espace dès votre clic${g.connectee ? '' : ' (elle était déjà déconnectée)'} : son prochain appel est refusé, et elle devra demander une nouvelle autorisation.`,
      ...(g.cles.length === 0 ? [] : [g.cles.length === 1 ? `La clé d’API ${noms}, qu’elle a créée, est révoquée avec elle.` : `Les clés d’API ${noms}, qu’elle a créées, sont révoquées avec elle.`]),
      ...(g.adresses.length === 0 ? [] : [g.adresses.length === 1 ? `Le webhook vers ${hotes}, qu’elle a créé, est mis en pause.` : `Les webhooks vers ${hotes}, qu’elle a créés, sont mis en pause.`]),
      ...(g.courante ? ['C’est la connexion par laquelle votre IA a préparé ce bouton : elle devra être reconnectée, et les autres boutons qu’elle a préparés et que personne n’a encore cliqués ne serviront plus.'] : []),
      'Une révocation ne se rattrape pas.',
    ];
  }
  if (g.type === 'invitation_membre') {
    const qui = quiEst({ email: g.destinataire.email, nom: g.destinataire.nom === '' ? null : g.destinataire.nom });
    return [
      `${qui} reçoit dès votre clic un e-mail pour rejoindre l’espace, avec le rôle ${roleLu(g.roleEffectif)}.`
        + (g.roleEffectif !== g.role ? ' En formule Pro, tout membre est administrateur.' : ''),
      ...(g.roleEffectif === 'admin' ? [ACCES_ADMIN] : []),
      'Le lien de l’e-mail vaut 7 jours ; tant qu’il n’est pas accepté, le compte n’ouvre rien.',
    ];
  }
  if (g.type === 'promotion_admin') {
    return [`${quiEst(g.destinataire)} reçoit le rôle d’administrateur dès votre clic, à la place du rôle ${roleLu(g.roleEffectif)}.`, ACCES_ADMIN];
  }
  if (g.type === 'reactivation_membre') {
    return [
      `Le compte de ${quiEst(g.destinataire)} est réactivé dès votre clic : la personne peut de nouveau se connecter, avec le rôle ${roleLu(g.roleEffectif)}.`
        + (g.roleEffectif !== g.role ? ' En formule Pro, tout membre est administrateur.' : ''),
      ...(g.roleEffectif === 'admin' ? [ACCES_ADMIN] : []),
    ];
  }
  if (g.type === 'retrait_membre') {
    return [
      `Le compte de ${quiEst(g.destinataire)}, ${roleLu(g.roleEffectif)}, est supprimé dès votre clic.`,
      'C’est irréversible : pour que la personne revienne, il faudra l’inviter de nouveau.',
    ];
  }
  // Le numéro (B10, livraison 6d), avec les mots de l'Accueil.
  if (g.type === 'delier_numero') {
    // Les phrases de la confirmation de l'Accueil, une seule fois écrites (`web/lib/partage/gestes-numero.ts`).
    return [`${g.destinataire ? `Le numéro ${g.destinataire}` : 'Le numéro de l’espace'} est délié dès votre clic.`, ...LIGNES_DELIEMENT.map(([fr]) => fr)];
  }
  if (g.type === 'relier_numero') {
    return [
      `${g.destinataire ? `Le numéro ${g.destinataire}` : 'Le numéro de l’espace'} est relié dès votre clic : les messages WhatsApp repartent, et ceux de vos clients s’enregistrent de nouveau.`,
      'Les campagnes mises en pause par le déliement repartent : celles qui tournaient reprennent, les programmées partent à leur heure, ou dans la minute si elle est passée.',
    ];
  }
  if (g.type === 'deconnexion_numero') {
    return [
      `Le numéro ${g.destinataire ?? ''} quitte cet espace dès votre clic : Messaging Me oublie le numéro, son compte WhatsApp et son autorisation. L’espace pourra ensuite connecter un autre numéro.`,
      ...(g.desConversations ? ['Toutes les conversations de l’espace sont effacées définitivement, avec leurs messages (RCS compris) et leur analyse ; les fiches des contacts restent.'] : []),
      ...(g.campagnesArretees > 0
        ? [`${pluriel(g.campagnesArretees, 'campagne')} WhatsApp en cours, programmée${g.campagnesArretees > 1 ? 's' : ''} ou en pause s’arrête${g.campagnesArretees > 1 ? 'nt' : ''} définitivement ; une campagne RCS continue, sans son repli WhatsApp.`]
        : []),
      ...(g.mbaAllume ? ['L’agent de Meta est éteint, et l’équipe redevient celle qui répond.'] : []),
      g.partage
        ? 'Ce compte WhatsApp sert aussi un autre espace : rien n’est changé chez Meta.'
        : g.jeton !== 'propre'
          ? 'Messaging Me ne peut pas se retirer de votre compte chez Meta (autorisation absente ou expirée) : vous pouvez retirer l’app dans le Business Manager de Meta.'
          : 'Chez Meta, Messaging Me se retire de votre compte WhatsApp. Le numéro reste à vous : vous pouvez le connecter ailleurs.',
      ...(g.numeroFourni ? ['Ce numéro vous a été fourni par Messaging Me : il est perdu, il ne pourra plus être connecté nulle part. Son abonnement s’arrête à la fin de la période payée, sans remboursement.'] : []),
      'La déconnexion ne se rattrape pas.',
    ];
  }
  if (g.type === 'configuration_webhook') return recapitulatifReglageWebhook(g);
  if (g.type === 'suppression_webhook') {
    return [
      `L’adresse du webhook ${nomSur(g.webhookNom)} cesse de répondre dès votre clic, et tout outil qui l’appelle encore reçoit une erreur.`,
      ...(g.scenarioNom === null ? [] : [`Ses appels ne lancent plus le scénario ${nomSur(g.scenarioNom)}.`]),
      'Les fiches de contact qu’il a déjà créées restent.',
      'La suppression ne se rattrape pas : un nouveau webhook aurait une autre adresse, à redonner à l’outil.',
    ];
  }
  if (g.type === 'retrait_secret_webhook') {
    const envoie = g.actif && (g.scenarioNom !== null || g.campagne !== null);
    return [
      `Le webhook ${nomSur(g.webhookNom)} accepte dès votre clic tout appel à son adresse, sans secret : quiconque la connaît peut ${envoie ? 'faire partir des messages vers les contacts que ses appels désignent' : 'créer ou modifier des fiches de contact'}.`,
      ...(!g.actif ? ['Il est éteint : ses appels sont refusés tant qu’il le reste.'] : []),
      ...(g.actif && g.scenarioNom !== null ? [`Chaque appel lance le scénario ${nomSur(g.scenarioNom)}.`] : []),
      ...(g.campagne === null ? [] : [`La campagne ${nomSur(g.campagne)} se nourrit de ce webhook.`]),
      'Un secret se repose depuis la page du webhook.',
    ];
  }
  if (g.type === 'suppression_boite_email') {
    return [
      `La boîte d’envoi ${nomSur(g.boiteNom)} (${g.adresse}) est supprimée dès votre clic : plus aucun e-mail ne part par elle passé cinq minutes.`,
      ...(g.scenarios.length > 0
        ? [`Les scénarios ${scenariosNommes(g.scenarios)} l’utilisent : ils resteront enregistrés mais n’enverront plus d’e-mail tant qu’une autre boîte n’est pas choisie.`]
        : []),
      'La suppression ne se rattrape pas : la boîte se reconnecte depuis la console, avec son mot de passe.',
    ];
  }
  if (g.type === 'modification_modele_email') {
    const { avant: a, apres: b } = g;
    const change = CHAMPS_DU_MODELE.filter(([k]) => a[k] !== b[k]).map(([, nom]) => nom);
    const format = (f: string) => (f === 'html' ? 'HTML' : 'texte');
    return [
      ...(change.length > 0 ? [`Ce qui change : ${change.join(', ')}.`] : []),
      `Le modèle d’e-mail ${nomSur(a.name)} change dès votre clic${b.name !== a.name ? ` et prend le nom ${nomSur(b.name)}` : ''}.`,
      ...(g.scenarios.length > 0
        ? [`Les scénarios ${scenariosNommes(g.scenarios)} l’envoient : leurs prochains e-mails partent avec ce contenu, que rien ne relit avant l’envoi.`]
        : []),
      ...(b.format !== a.format ? [`Le format : ${format(a.format)} devient ${format(b.format)}.`] : []),
      ...lignesDuChangement('Le sujet', a.subject, b.subject),
      ...lignesDuChangement('Le corps', a.body, b.body),
    ];
  }
  if (g.type === 'suppression_modele_email') {
    return [
      `Le modèle d’e-mail ${nomSur(g.modeleNom)} est supprimé dès votre clic.`,
      ...(g.scenarios.length > 0
        ? [`Les scénarios ${scenariosNommes(g.scenarios)} l’envoient : leur bloc « Envoi de mail » s’arrêtera sur une erreur, sans rien envoyer, tant qu’un autre modèle n’est pas choisi.`]
        : []),
      'La suppression ne se rattrape pas.',
    ];
  }
  if (g.type === 'publication_formulaire' && g.json !== undefined) {
    const j = g.json;
    const sansChamp = j.sorties.filter((s) => s.champ === null);
    return [
      `Le formulaire ${nomSur(g.formulaireNom)} est publié chez Meta dès votre clic : il pourra partir vers vos contacts, et il ne se modifiera plus (pour le changer, on le duplique).`,
      'Il a été écrit en JSON (ou dans WhatsApp Manager) : en voici le résumé, lu chez Meta à l’instant ; s’il change d’ici votre clic, le clic ne publie rien.',
      ...(g.scenarios.length > 0
        ? [`Les scénarios ${scenariosNommes(g.scenarios)} l’envoient : chaque contact qu’ils atteignent le recevra tel que décrit ici.`]
        : []),
      `Ses écrans, dans l’ordre : ${j.ecrans.map(nomSur).join(', ')}.`,
      j.sorties.length === 0
        ? 'Il ne renvoie aucune réponse.'
        : `Ce qu’il renvoie : ${j.sorties.map((s) => (s.champ === null ? nomSur(s.libelle) : `${nomSur(s.libelle)}, enregistré dans le champ ${nomSur(s.champ)}`)).join(' ; ')}.`,
      ...(sansChamp.length > 0 ? ['Ses réponses sans champ s’enregistrent là où le bloc « Formulaire » de chaque scénario qui l’envoie les range.'] : []),
      ...(j.appelleUnServeur ? ['Il appelle un serveur (data_exchange) : celui que son auteur a déclaré chez Meta, que Messaging Me ne fournit pas.'] : []),
      'La publication ne se rattrape pas : un formulaire publié se retire, il ne revient pas en brouillon.',
    ];
  }
  if (g.type === 'publication_formulaire') {
    return [
      neSansMeta(g.formulaire)
        ? `Le formulaire ${nomSur(g.formulaireNom)} est publié dès votre clic : il pourra s’afficher dans votre Live Chat, et il ne se modifiera plus (pour le changer, on le duplique).`
        : `Le formulaire ${nomSur(g.formulaireNom)} est publié chez Meta dès votre clic : il pourra partir vers vos contacts, et il ne se modifiera plus (pour le changer, on le duplique).`,
      ...(g.scenarios.length > 0
        ? [`Les scénarios ${scenariosNommes(g.scenarios)} l’envoient : chaque contact qu’ils atteignent le recevra tel que décrit ici.`]
        : []),
      ...g.ecrans.map((e, i) => ligneDEcran(e, i, i === g.ecrans.length - 1)),
      `Le bouton final : ${nomSur(libelleFinal(g.cta))}.`,
      'La publication ne se rattrape pas : un formulaire publié se retire, il ne revient pas en brouillon.',
    ];
  }
  if (g.type === 'retrait_formulaire') {
    return [
      neSansMeta(g.formulaire) && !g.ajouteAWhatsapp
        ? `Le formulaire ${nomSur(g.formulaireNom)} est retiré dès votre clic : il ne s’envoie plus.`
        : `Le formulaire ${nomSur(g.formulaireNom)} est retiré chez Meta dès votre clic : il ne s’envoie plus, et une application qui l’envoie par l’API reçoit une erreur.`,
      ...(g.scenarios.length > 0
        ? [`Les scénarios ${scenariosNommes(g.scenarios)} l’envoient : leur bloc « Formulaire » échouera, sans rien envoyer, tant qu’un autre formulaire n’est pas choisi.`]
        : []),
      'Le retrait ne se rattrape pas : un formulaire retiré ne revient pas.',
    ];
  }
  if (g.type === 'configuration_automation') return recapitulatifAutomation(g);
  if (g.type === 'configuration_connecteur') return recapitulatifConnecteur(g);
  if (g.type === 'suppression_scenario') return recapitulatifSuppressionScenario(g);
  if (g.type === 'publication_mba') return recapitulatifPublicationMba(g);
  if (g.type === 'suppression_widget') {
    return [
      `La bulle ${nomSur(g.widgetNom)} est supprimée dès votre clic : là où sa balise est posée, le script ne montre plus rien${g.actif ? '' : ' (elle était déjà éteinte)'}.`,
      'Les conversations déjà arrivées par elle restent, avec leur étiquette.',
      `La suppression ne se rattrape pas : une nouvelle bulle aurait un autre code que celui-ci (${g.code}), et sa balise serait à reposer sur le site.`,
    ];
  }
  if (g.type === 'publication_chaine') {
    return [
      'Ce post part à TOUS les abonnés de la chaîne dès votre clic, et ne se reprend pas.',
      `Le texte, tel qu’il partira : « ${g.texteFinal} »`,
      ...(g.media !== null ? [`Avec l’image : ${g.media}`] : []),
      ...(g.phrase !== null
        ? [`Son bouton « Discuter » envoie « ${g.phrase} » et lance le scénario ${g.scenarioNom === null ? '(sans nom)' : nomSur(g.scenarioNom)} ; il s’allume avec le post.`]
        : ['Sans bouton : le post ne démarre aucune conversation.']),
    ];
  }
  const e = g.etat;
  const n = pluriel(e.recipientCount, 'contact');
  // Une campagne de scénario (B10, livraison 9c) : le scénario et sa version, son ouverture et ses variables, puis tout ce
  // que son parcours peut faire partir, à la reprise d'une pause aussi (republié depuis la préparation, c'est la version en
  // ligne qui joue).
  if (e.scenario !== null) {
    const s = e.scenario;
    const parcours = lignesDuParcours(s, e, g.tiers);
    if (g.reprise) {
      const jusqua = g.jusqua === null ? null : new Date(g.jusqua);
      return [
        `La campagne du scénario ${nomSur(s.nom)} (${versionEnMots(s)}), en pause, reprend : ${n} en attente le démarrent ${e.heuresOuvrees ? PENDANT_LES_HEURES : 'maintenant'}.`,
        ...(g.motif === null ? [] : [`Elle s’était arrêtée : ${messageDePause(g.motif, jusqua, undefined)}`]),
        ...parcours,
      ];
    }
    const scenario = `le scénario ${nomSur(s.nom)} (${versionEnMots(s)}) pour ${n}`;
    const debut = e.prevueLe !== null
      ? `La campagne démarre ${scenario}, le ${dateDeParis(e.prevueLe)}.`
      : `La campagne démarre ${scenario}, ${e.heuresOuvrees ? `dès votre clic, ${PENDANT_LES_HEURES}` : 'dès votre clic'}. Un message parti ne se rattrape pas.`;
    return [debut, ...parcours, ...cadenceDe(e), reponsesDe(e)];
  }
  const modele = `le modèle « ${e.templateName} » (${e.templateLanguage}, ${e.category})`;
  if (g.reprise) {
    // Pourquoi elle s'est arrêtée : une pause pour la qualité du numéro demande de le vérifier avant de reprendre. Avec son
    // échéance (relecture de la 9b) : sans elle, une pause hors des heures d'ouverture se dirait sans reprise possible. Aux
    // heures ouvrées, ce qui attend ne part qu'à l'ouverture, pas maintenant.
    const jusqua = g.jusqua === null ? null : new Date(g.jusqua);
    return [
      `La campagne du modèle « ${e.templateName} » (${e.templateLanguage}, ${e.category}), en pause, reprend : ${n} en attente le reçoivent ${e.heuresOuvrees ? PENDANT_LES_HEURES : 'maintenant'}.`,
      ...(g.motif === null ? [] : [`Elle s’était arrêtée : ${messageDePause(g.motif, jusqua, undefined)}`]),
    ];
  }
  if (e.prevueLe !== null) return [`La campagne envoie ${modele} à ${n}, le ${dateDeParis(e.prevueLe)}.`, ...cadenceDe(e), reponsesDe(e)];
  // Aux heures ouvrées, le clic ne fait partir qu'à l'ouverture (relecture de la 9b).
  const quand = e.heuresOuvrees ? `dès votre clic, ${PENDANT_LES_HEURES}` : 'dès votre clic';
  return [`La campagne envoie ${modele} à ${n}, ${quand}. Un message parti ne se rattrape pas.`, ...cadenceDe(e), reponsesDe(e)];
}

/**
 * Le débit, les heures et le réessai des échecs d'une campagne qu'on lance (B10, livraisons 8d et 9b, décisions de Julien
 * du 2026-12-02) : ce que la page montre, et que le clic relit (`EtatConfirme`). Pas à la reprise d'une campagne en pause :
 * ce sont ceux de sa préparation, et une campagne de la console peut porter une chaîne de repli, que la phrase du réessai
 * trahirait. Un débit `null` est celui du serveur, qu'une campagne préparée par Claude ne laisse plus.
 */
function cadenceDe(e: EtatConfirme): string[] {
  return [
    e.ratePerMinute === null ? 'Elle part au débit par défaut des campagnes.' : `Elle part à ${pluriel(e.ratePerMinute, 'message')} par minute au plus.`,
    // Les heures ouvrées (9b), ce que le moteur en fait : hors des heures, une pause jusqu'à l'ouverture suivante, que le
    // balayage de reprise lève seul (`withinBusinessHours`, `prochaineOuverture`).
    // Une campagne de scénario (relecture de la 9c) : seuls les départs passent par le moteur des campagnes, qui attend
    // l'ouverture ; la suite du parcours part à son heure (une réponse, un réveil), sauf une Attente réglée sur les heures
    // ouvrées (`waitMode` `heures_ouvrees`).
    e.heuresOuvrees
      ? (e.scenario !== null
        ? 'Elle ne fait démarrer les contacts que pendant les heures d’ouverture de l’espace (Paramètres) : lancée hors de ces '
          + 'heures, ou interrompue par la fermeture, elle attend l’ouverture suivante et reprend seule. Seuls les départs '
          + 'attendent : les étapes suivantes du parcours partent à leur heure, sauf une Attente réglée sur les heures ouvrées.'
        : 'Elle n’envoie que pendant les heures d’ouverture de l’espace (Paramètres) : lancée hors de ces heures, ou interrompue par la fermeture, elle attend l’ouverture suivante et reprend seule.')
      : 'Elle envoie à toute heure, sans attendre les heures d’ouverture de l’espace.',
    // 🔴 Ne dit que ce qui se fait (relecture de la 8d, livraison 9e de B10) : les échecs que le balayage reprend
    // (`runRetrySweep`, `reessaiDesEchecs`).
    // 🔴 Une campagne de scénario (B10, livraison 9c) : son destinataire porte un identifiant de démarrage (`wf-…`, le moteur),
    // jamais celui du message que le scénario envoie, et l'accusé d'échec de Meta (131026) ne la retrouve pas
    // (`updateDeliveryByMessageId`) : le balayage ne voit rien à réessayer, sa case cochée ou non, comme dans la console.
    e.scenario !== null
      ? 'Un message du scénario que Meta n’arrive pas à livrer n’est pas réessayé : son échec arrive au fil de la conversation, pas à la campagne.'
      : e.reessayer
        ? reessaiDesEchecs(e)
        : 'Un envoi qui échoue n’est pas réessayé.',
  ];
}

/**
 * Le réessai des échecs que la page promet, les deux que le balayage reprend (`runRetrySweep`) : le numéro non délivrable
 * (131026), et ce qu'il fait d'un second échec (`listRetry131026SecondFail` : la fiche, et HubSpot s'il est relié) ; la
 * limite de Meta (131049), remise en attente le matin à l'heure de l'espace (son fuseau, `matinDansLeFuseau`) et dans la
 * borne d'âge de `listRetry131049`, par les nombres mêmes que le balayage applique (`RELANCE_131049`), puis envoyée au
 * débit de la campagne. La relecture de la 8d l'avait retirée : la fenêtre du matin ne s'ouvrait jamais (l'heure lue
 * `NaN`), réparée par la livraison 9e de B10. Sans le rattrapage à toute heure (9b, une campagne aux heures ouvrées), le
 * balayage attend l'ouverture de l'espace (`fenetreOuverte`), pour l'un comme pour l'autre : la phrase le dit.
 */
function reessaiDesEchecs(e: EtatConfirme): string {
  const horaires = e.rattrapageHorsHoraires ? '' : ', pendant les heures d’ouverture de l’espace';
  const { matinDebut, matinFin, delaiMinHeures, ageMaxHeures } = RELANCE_131049;
  return `Un envoi vers un numéro non délivrable est réessayé une fois${horaires} ; s’il échoue encore, le numéro est marqué injoignable. `
    + `Un envoi bloqué par une limite de Meta est remis en attente une fois, un matin entre ${matinDebut} h et ${matinFin} h (heure de l’espace)${horaires}, `
    + `au moins ${delaiMinHeures} heures et au plus ${ageMaxHeures} heures après son échec, puis repart au débit de la campagne.`;
}

/** Le plus long texte d'un message que la page cite en entier : au-delà, il est coupé, et la page le dit. */
const TEXTE_CITE_MAX = 1024;

/** Un texte de message cité : sans caractère qui déguise, sur une ligne, coupé au-delà de `TEXTE_CITE_MAX`, la coupure dite. */
function cite(t: string): string {
  const propre = texteMontre(t);
  if (propre.length <= TEXTE_CITE_MAX) return `« ${propre} »`;
  const fin = estDemiHaut(propre.charCodeAt(TEXTE_CITE_MAX - 1)) ? TEXTE_CITE_MAX - 1 : TEXTE_CITE_MAX;
  return `« ${propre.slice(0, fin)}… » (coupé ici : ${propre.length} caractères en tout, que le scénario montre dans la console)`;
}

/** « 1 décembre 2026 » : le jour de Paris, comme le récapitulatif d'une restauration le dit. */
const jourDeParis = (iso: string): string => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));

/** « sa version 3, publiée le 1 décembre 2026 » : celle que le moteur lit aujourd'hui. */
const versionEnMots = (s: ScenarioDeCampagne): string =>
  (s.version === null ? 'sa version en ligne' : `sa version ${s.version}${s.publieeLe === null ? '' : `, publiée le ${jourDeParis(s.publieeLe)}`}`);

/** D'où une variable du modèle d'ouverture tire sa valeur, pour chaque contact (`resolveTemplateParams`). */
function sourceEnMots(s: ParamSource): string {
  switch (s.type) {
    case 'attribute': return s.key === 'name' ? 'le nom du contact' : s.key === 'phone' ? 'le numéro du contact' : 'l’identifiant WhatsApp du contact';
    case 'field': return `le champ ${nomSur(s.key)} de sa fiche`;
    case 'literal': return nomSur(s.value);
    case 'now': return 'la date du jour';
    case 'variable': return `la variable ${nomSur(s.key)}`;
  }
}

/** Les variables du modèle d'ouverture, dans l'ordre de leurs positions, avec leur repli. */
const variablesEnMots = (p: readonly TemplateParam[]): string => (p.length === 0 ? 'sans variable' : `avec ${[...p]
  .sort((a, b) => a.position - b.position)
  .map((x) => `{{${x.position}}} = ${sourceEnMots(x.source)}${x.fallback ? ` (sinon ${nomSur(x.fallback)})` : ''}`)
  .join(', ')}`);

/** Un envoi vers le contact, en mots ; `null` pour ce qui n'en est pas un (dit à part). */
function envoiEnMots(x: EnvoiDuParcours): string | null {
  switch (x.quoi) {
    case 'modele': return `le modèle ${nomSur(x.nom)} (${texteMontre(x.langue)})`;
    case 'message': {
      const avec = [...(x.visuel ? ['un visuel'] : []), ...(x.lien ? ['un bouton de lien'] : []), ...(x.choix > 0 ? [x.choix > 1 ? `${x.choix} réponses rapides` : '1 réponse rapide'] : [])];
      return `le message ${cite(x.texte)}${avec.length > 0 ? `, avec ${avec.join(' et ')}` : ''}`;
    }
    case 'question': return `la question ${cite(x.texte)}${x.choix > 0 ? ` (${x.choix} choix)` : ''}`;
    case 'formulaire': return `le formulaire ${nomSur(x.nom)}`;
    case 'rcs': return `un message RCS ${cite(x.texte)}, si le contact est joignable en RCS`;
    case 'agent_ia': return `une conversation avec l’agent IA ${nomSur(x.nom)}, qui lui écrit lui-même`;
    case 'equipe':
    case 'agent_meta':
    case 'accord':
    case 'autre_scenario':
    case 'inconnu':
      return null;
  }
}

/**
 * Ce que la page dit du scénario d'une campagne (B10, livraison 9c, décision de Julien du 2026-12-02) : à quel moment le
 * moteur le lit, son modèle d'ouverture et ses variables, puis TOUT ce que son parcours peut faire partir, lu dans son
 * graphe publié (`envoisDuParcours`, la lecture du moteur, bloc par bloc), hors de WhatsApp compris (`tiers`, `ceQuiPart`).
 * 🔴 Jamais un silence : un bloc qu'elle ne sait pas décrire, ou un « Aller à » vers un autre scénario, se dit, avec le geste
 * à faire avant de cliquer.
 */
function lignesDuParcours(s: ScenarioDeCampagne, e: EtatConfirme, tiers: readonly string[]): string[] {
  // Ce que le moteur lit, et quand (`lancements.lancer`, puis `grapheDuRun` à chaque reprise) : rien ne fige la version
  // d'une campagne ; la garde du clic porte celle qu'elle montre.
  const lignes = ['Le scénario est lu au départ de chaque contact, puis à chacune de ses étapes : republié après votre clic, c’est sa nouvelle version qui joue pour la suite.'];
  const canal = canalDOuverture(s.graphe);
  const ouverture = canal === 'whatsapp' ? modeleDOuverture(s.graphe) : null;
  lignes.push(ouverture !== null
    ? `Il ouvre par le modèle ${nomSur(ouverture.templateName)} (${texteMontre(ouverture.language)}, ${e.category}), ${variablesEnMots(e.paramMapping)}.`
    : canal === 'rcs'
      ? 'Il ouvre par un message RCS.'
      : 'Son ouverture ne se lit pas dans la version en ligne : ouvrez le scénario dans la console avant de cliquer.');
  // 🔴 Ce que la campagne fige (B10, livraison 9d, décision de Julien du 2026-12-03) : son ouverture, posée à sa création
  // (`ouverture_figee`), que le moteur compare au départ de chaque contact ; la préparation de ce oui a refusé une ouverture
  // qui en diffère déjà. Une campagne créée avant la colonne n'est pas comparée : la page dit ce qui vaut pour elle.
  if (e.ouverture !== null) {
    lignes.push('La campagne est figée sur cette ouverture, ses variables et sa catégorie : si le scénario est republié avec un '
      + 'autre modèle d’ouverture (ou s’il n’ouvre plus ainsi), les contacts suivants ne reçoivent rien, et la campagne dit '
      + 'pourquoi pour chacun.');
  } else if (ouverture !== null) {
    lignes.push('Cette campagne a été préparée avant que les campagnes de scénario ne soient figées sur leur '
      + 'modèle d’ouverture : ses variables et sa catégorie sont fixées sur ce modèle, et si le scénario est republié '
      + 'avec un autre modèle d’ouverture, c’est ce nouveau modèle qui partira, avec ces variables et sans nouvelle '
      + 'vérification de l’accord.');
  }
  // 🔴 Le bloc que la page vient de nommer À PART, et lui seul (relecture de la 9c) : le modèle d'une ouverture WhatsApp
  // lisible. Ouverte en RCS ou illisible, rien n'est exclu : le modèle qui part à la place d'un RCS non joignable se dit.
  const envois = envoisDuParcours(s.graphe, ouverture !== null ? scanOpening(s.graphe).firstTemplate?.id ?? null : null);
  const versLeContact = envois.flatMap((x) => { const m = envoiEnMots(x); return m === null ? [] : [m]; });
  lignes.push(versLeContact.length > 0
    ? `Selon chaque contact et ses réponses, son parcours peut ensuite lui envoyer : ${versLeContact.join(' ; ')}.`
    : 'Son parcours ne lui envoie rien d’autre par WhatsApp.');
  // La garde marketing d'une campagne de scénario (`accord_fiche_sauf_ouverture`) : exigée, sauf pour le PREMIER modèle
  // qu'envoie le départ (`apply`, `sauf_ouverture`), le modèle d'ouverture d'une ouverture WhatsApp ; après une ouverture
  // RCS, c'est le premier modèle que sa marche atteint (à la place du RCS non joignable, ou après lui).
  if (envois.some((x) => x.quoi === 'modele')) {
    lignes.push(ouverture !== null
      ? 'Plus loin dans le parcours, un modèle marketing ne part qu’à un contact qui a donné son accord.'
      : 'Le premier modèle que son départ envoie part comme une ouverture, sans vérifier l’accord du contact'
        + `${canal === 'rcs' ? ' (après le message RCS, ou à sa place quand le RCS ne joint pas le contact)' : ''} ; un modèle `
        + 'marketing envoyé plus loin ne part qu’à un contact qui a donné son accord.');
  }
  if (tiers.length > 0) lignes.push(`Hors de WhatsApp, il fait partir ${tiers.join(' ; ')}.`);
  const passages = [
    ...(envois.some((x) => x.quoi === 'equipe') ? ['à l’équipe (« Assigner à un agent »)'] : []),
    ...(envois.some((x) => x.quoi === 'agent_meta') ? ['à l’agent de Meta (« Envoyer au MBA »), qui répond aussitôt s’il est allumé, sinon l’équipe'] : []),
  ];
  if (passages.length > 0) lignes.push(`Il peut passer la conversation ${passages.join(', ou ')}.`);
  // Les outils d'un agent, que cette page ne décrit pas (relecture de la 9c) : un agent IA de chaque bloc, l'agent de Meta
  // une fois. Ce qu'ils lancent n'est pas lu ici, comme un « Aller à » vers un autre scénario.
  const OUTILS = '(lancer un scénario, envoyer un bloc, appeler une API), que cette page ne décrit pas';
  for (const x of envois) {
    if (x.quoi === 'agent_ia') lignes.push(`L’agent IA ${nomSur(x.nom)} peut aussi se servir de ses outils ${OUTILS} : ouvrez-le dans la console avant de cliquer.`);
  }
  if (envois.some((x) => x.quoi === 'agent_meta')) {
    lignes.push(`L’agent de Meta peut aussi se servir de ses outils ${OUTILS} : ouvrez ses réglages dans la console avant de cliquer.`);
  }
  for (const x of envois) {
    if (x.quoi === 'accord') lignes.push(`Il peut changer l’accord de la fiche : la passer en ${x.valeur === 'opted_in' ? 'opt-in' : 'opt-out'} (bloc Action).`);
    if (x.quoi === 'autre_scenario') {
      lignes.push(`Il peut continuer dans un autre scénario (« Aller à » vers ${nomSur(x.cible)}), dont les envois ne sont pas décrits ici : ouvrez-le dans la console avant de cliquer.`);
    }
    if (x.quoi === 'inconnu') {
      lignes.push(`Un bloc de type ${nomSur(x.type)} ne se décrit pas ici : il peut envoyer un message. Ouvrez le scénario dans la console avant de cliquer.`);
    }
  }
  lignes.push(REPRISE_DU_FIL);
  return lignes;
}

/**
 * Ce que devient la réponse d'un contact (B10, livraison 9b, décision de Julien du 2026-12-02) : dit par la règle même de
 * la réponse, `devenirEffectif` (l'équipe, ou le répondeur automatique), puis la répartition qu'`assignerReponse` applique,
 * ou le répondeur que désigne le premier étage, comme la remise le lit (`repondeurDeLaReponse` : un agent IA supprimé
 * depuis ne désigne plus rien). La relecture de la 9b : la personne dite par son adresse et son nom (`quiEst`, deux
 * homonymes se distinguent) ; une conversation déjà assignée ne passe pas par la campagne (`campagneAssignanteDuContact`
 * ne la retient pas) ; l'agent de Meta éteint et l'agent IA inactif laissent la conversation à l'équipe (la remise).
 */
function reponsesDe(e: EtatConfirme): string {
  // Une campagne de scénario (B10, livraison 9c) ne porte ni devenir, ni répartition, ni répondeur (la console ne les pose
  // pas, `prepare_campaign` les refuse) : le parcours tient le fil tant qu'il attend (`parcours-tient-le-fil.ts`), puis la
  // conversation revient à la règle de toute conversation.
  if (e.scenario !== null) {
    return 'Quand un contact répond, le scénario lui répond tant que son parcours attend une réponse ; ensuite, le répondeur de l’espace (Accueil) prend la main, comme pour toute conversation.';
  }
  const { devenir, prendreLeFil } = devenirEffectif(e);
  if (devenir === 'inbox') {
    const ou = e.assignation === 'personne'
      ? (e.assignationEmail === null
        ? 'assignée à une personne qui ne reçoit plus de conversation de cet espace : elle reste sans assignation, dans « À traiter »'
        : `assignée à ${quiEst({ email: e.assignationEmail, nom: e.assignationNom })}`)
      : e.assignation === 'tour_de_role'
        ? 'répartie à tour de rôle : chacune va au membre suivant de l’équipe, au moment où elle arrive'
        : 'sans assignation, dans « À traiter »';
    const dejaAssignee = 'une conversation déjà assignée reste à qui la tient';
    // `prendreLeFil` faux : une campagne d'avant le devenir, qui ne prend pas le fil au répondeur automatique.
    return prendreLeFil
      ? `Quand un contact répond, la conversation passe à l’équipe : aucun répondeur automatique ne lui répond, et elle arrive dans l’Inbox, ${ou} ; ${dejaAssignee}.`
      : `Quand un contact répond, la conversation arrive dans l’Inbox, ${ou} ; ${dejaAssignee}.`;
  }
  if (e.repondeur === 'mba') return 'Quand un contact répond, l’agent de Meta prend la main s’il est allumé, sinon l’équipe.';
  if (e.repondeur === 'agent' && e.repondeurAgentId !== null) {
    return e.repondeurAgentNom === null
      ? 'Quand un contact répond, l’agent IA que la campagne désigne n’est plus un agent actif de cet espace : la conversation va à l’équipe.'
      : `Quand un contact répond, l’agent IA ${nomSur(e.repondeurAgentNom)} prend la main.`;
  }
  return 'Quand un contact répond, le répondeur de l’espace (Accueil) prend la main, comme pour toute conversation.';
}

// ---------- La publication de l'agent de Meta (lot 7 du CSM virtuel, livraison 7.5) ----------

const RIEN_A_PUBLIER = 'rien à envoyer chez Meta : les outils de l’agent de Meta y sont déjà tels qu’ils sont ici';

/**
 * La publication relevée : l'aperçu de l'onglet Outils (`publicationMba.apercevoir`), refusé vide, et les outils écrits chez
 * Meta qui agissent sans retour. Meta qui ne répond pas est une panne, pas un refus (`src/lib/issue.ts`) : le clic échoue,
 * le oui reste à cliquer.
 */
async function releverPublicationMba(deps: DepsEnvoisAuOui, tenant: string): Promise<Issue<EnvoiGarde>> {
  const apercu = await deps.agentMeta.publication.apercevoir(tenant);
  if (!apercu.ok) return apercu;
  const { gestes, phoneNumberId } = apercu.valeur;
  if (phoneNumberId === null) return refus(409, 'aucun numéro WhatsApp connecté : il n’y a pas d’agent de Meta où publier');
  if (gestes.length === 0) return refus(409, RIEN_A_PUBLIER);
  const sansRetour = outilsSansRetour(gestes, await deps.agentMeta.outils(tenant));
  return { ok: true, valeur: { type: 'publication_mba', nom: 'l’agent de Meta', phoneNumberId, gestes, sansRetour } };
}

/** Un geste de la publication, dit en mots : ce que Meta aura après le clic. */
function ligneDeGestePublication(g: Geste): string {
  switch (g.type) {
    case 'connecteur_creer': return `Le connecteur ${nomSur(g.nom)} est créé chez Meta : l’agent de Meta y appelle Messaging Me, qui fait chaque appel avec la fiche du contact.`;
    case 'connecteur_modifier': return `Le connecteur ${nomSur(g.nom)} est mis à jour chez Meta (son adresse, ou sa clé).`;
    case 'connecteur_supprimer': return g.oublierCle
      ? `Le connecteur ${nomSur(g.nom)} est supprimé chez Meta, et sa clé révoquée : plus aucun outil n’y est exposé.`
      : `Le connecteur ${nomSur(g.nom)} est supprimé chez Meta, avec ses outils.`;
    case 'outil_creer': return `L’outil ${nomSur(g.nom)} est créé chez Meta.`;
    case 'outil_modifier': return `L’outil ${nomSur(g.nom)} est mis à jour chez Meta.`;
    case 'outil_supprimer': return `L’outil ${nomSur(g.nom)} est retiré chez Meta.`;
  }
}

function recapitulatifPublicationMba(g: Extract<EnvoiGarde, { type: 'publication_mba' }>): string[] {
  const autres = g.gestes.filter((x) => x.type === 'connecteur_supprimer' && x.nom !== NOM_CONNECTEUR_RELAIS).map((x) => x.nom);
  const cle = g.gestes.some((x) => x.type === 'connecteur_creer' || x.type === 'connecteur_modifier');
  return [
    'Les outils de l’agent de Meta partent chez Meta dès votre clic, tels qu’ils sont dans l’onglet Outils de la console :',
    ...g.gestes.map(ligneDeGestePublication),
    ...(cle
      ? [`Une clé d’API « Agent de Meta » est posée sur le connecteur ${nomSur(NOM_CONNECTEUR_RELAIS)} : l’agent de Meta s’en sert pour appeler ces outils au nom de n’importe quel contact qui lui écrit.`]
      : []),
    ...(autres.length === 1
      ? [`Le connecteur ${nomSur(autres[0]!)} n’a pas été créé par Messaging Me (un ancien branchement, ou un ajout à la main chez Meta) : ce qu’il portait (une adresse, un secret) disparaît avec lui.`]
      : autres.length > 1
        ? [`Les connecteurs ${autres.map(nomSur).join(', ')} n’ont pas été créés par Messaging Me (un ancien branchement, ou des ajouts à la main chez Meta) : ce qu’ils portaient (une adresse, un secret) disparaît avec eux.`]
        : []),
    ...(g.sansRetour.length > 0
      ? [`${g.sansRetour.map((o) => `${nomSur(o.titre)} (${o.nom})`).join(', ')} ${g.sansRetour.length > 1 ? 'agissent sans retour dès que l’agent de Meta les appelle' : 'agit sans retour dès que l’agent de Meta l’appelle'}, dans les vraies conversations : ce qu’il fait (un message au client, un effacement chez un tiers) ne se rattrape pas.`]
      : []),
    'La publication ne se rattrape pas d’un clic : ce qui est supprimé chez Meta n’y revient pas.',
  ];
}

/**
 * Publier par la façade de l'onglet Outils, sous son verrou, le plan montré et rien de plus (`attendu`), le bail du oui
 * gardé geste par geste, pour la durée du verrou : une reprise ne démarre pas pendant un geste lent. Un plan devenu vide
 * est une reprise : tout était déjà parti. 🔴 Une PANNE (verrou tenu par une autre publication ou perdu, bail perdu, Meta
 * injoignable) LÈVE : le oui reste accepté, et la page propose de reprendre ; seul un refus (un plan qui n'est plus celui
 * montré, un refus de Meta qui ne se réessaie pas) clôt le oui en échec.
 */
async function executerPublicationMba(
  deps: DepsEnvoisAuOui, tenant: string, g: Extract<EnvoiGarde, { type: 'publication_mba' }>, auteur: { auth: { userId: string } }, ctx: ContexteExecution,
): Promise<ResultatAction> {
  const r = await deps.agentMeta.publication.publier(tenant, auteur.auth.userId, {
    attendu: g.gestes,
    avantChaqueGeste: () => ctx.prolonger(BAIL_PUBLICATION_MS / 1000),
  });
  if (r.ok) return r.valeur.faits.length === 0 ? { ok: true, etat: 'mba_deja_publie' } : { ok: true, etat: 'mba_publie', gestes: r.valeur.faits.length };
  const cause = typeof r.details?.cause === 'string' ? r.details.cause : null;
  if (cause !== null && CAUSES_DE_PANNE.has(cause)) throw new Error(`publication de l’agent de Meta interrompue (${cause}) : ${r.erreur}`);
  return { ok: false, code: cause ?? `refus_${r.statut}`, message: r.erreur };
}

/**
 * Exécute un envoi accepté. 🔴 Rejouable sans double effet, pour la reprise d'une exécution coupée : une campagne qui
 * n'est plus en brouillon ni en pause est déjà partie (par l'exécution interrompue, ou depuis la console) et n'est pas
 * relancée ; un brouillon en pause est parti puis a été arrêté ; et rien n'est lancé sur un état qui n'est plus celui du
 * clic.
 */
export async function executerEnvoi(
  deps: DepsEnvoisAuOui, tenant: string, g: EnvoiGarde, auteur: { auth: { userId: string } }, audit: AuditSink, ctx: ContexteExecution,
): Promise<ResultatAction> {
  if (g.type === 'modele' || g.type === 'envoi_scenario') return executerIndividuel(deps, tenant, g, ctx);
  // Le consentement en masse (B10, livraison 7g-4), au nom de l'administrateur qui clique.
  if (g.type === 'consentement_contacts') return executerConsentement(deps, tenant, g, auteur, audit, ctx);
  if (g.type === 'poussee_optout') return executerPoussee(deps, tenant, g, auteur, audit);
  if (g.type === 'effacement_messages') return executerEffacement(deps, tenant, g, auteur, audit);
  if (g.type === 'suppression_agent') return executerSuppressionAgent(deps, tenant, g);
  if (g.type === 'renvoi_destinataire') return executerRenvoi(deps, tenant, g);
  // Les gestes payants de l'offre (B10, livraison 6a) : au nom de l'administrateur qui clique.
  if (g.type === 'quantite_offre') return executerQuantite(deps, tenant, g, auteur.auth.userId);
  if (g.type === 'resiliation_pro') return executerResiliation(deps, tenant, g, auteur.auth.userId);
  if (g.type === 'demarrer_pro') return executerDemarrage(deps, tenant, auteur.auth.userId);
  if (g.type === 'changer_formule') return executerChangementDeFormule(deps, tenant, g, auteur.auth.userId, ctx);
  // Les révocations du compte (B10, livraison 6b), journalisées au nom de l'administrateur qui clique.
  if (g.type === 'revocation_cle') return executerRevocationCle(deps, tenant, g, auteur, audit);
  if (g.type === 'revocation_application') return executerRevocationApplication(deps, tenant, g, auteur, audit);
  // L'équipe (B10, livraison 6c), au nom de l'administrateur qui clique.
  if (g.type === 'invitation_membre') return executerInvitation(deps, tenant, g, auteur, audit);
  if (g.type === 'promotion_admin' || g.type === 'reactivation_membre' || g.type === 'retrait_membre') return executerMembre(deps, tenant, g, auteur, audit);
  // Le numéro (B10, livraison 6d), au nom de l'administrateur qui clique.
  if (g.type === 'delier_numero' || g.type === 'relier_numero' || g.type === 'deconnexion_numero') return executerNumero(deps, tenant, g, auteur, audit);
  // Les webhooks entrants (B10, livraison 7a), au nom de l'administrateur qui clique.
  if (g.type === 'configuration_webhook' || g.type === 'suppression_webhook' || g.type === 'retrait_secret_webhook') {
    return executerWebhook(deps, tenant, g, auteur, audit);
  }
  // L'e-mail (B10, livraison 7b), au nom de l'administrateur qui clique.
  if (g.type === 'suppression_boite_email' || g.type === 'modification_modele_email' || g.type === 'suppression_modele_email') {
    return executerEmail(deps, tenant, g, auteur, audit);
  }
  // Les formulaires WhatsApp (B10, livraison 7c), par les gestes de l'écran Formulaires.
  if (g.type === 'publication_formulaire' || g.type === 'retrait_formulaire') {
    return executerFormulaire(deps, tenant, g);
  }
  // Les automations (B10, livraison 7d), par les gestes de l'écran Automation.
  if (g.type === 'configuration_automation') return executerAutomation(deps, tenant, g);
  // Les scénarios faits dans la console (B10, livraison 7g-6), par la suppression de la console.
  if (g.type === 'suppression_scenario') return executerSuppressionScenario(deps, tenant, g);
  // Les bulles (B10, livraison 7e-2), par la suppression de l'écran Widgets.
  if (g.type === 'suppression_widget') return executerSuppressionWidget(deps, tenant, g);
  // La chaîne WhatsApp (lot 7 du CSM, livraison 7.11), par la publication du menu Chaîne, jamais deux fois.
  if (g.type === 'publication_chaine') return executerPublicationChaine(deps, tenant, g, ctx);
  // L'agent de Meta (lot 7 du CSM virtuel, livraison 7.5), par la publication de l'onglet Outils, au nom de l'admin qui clique.
  if (g.type === 'publication_mba') return executerPublicationMba(deps, tenant, g, auteur, ctx);
  // Les systèmes connectés (lot « parité du lot 1 », point 6), par l'écriture de la page Connecteurs API, au nom de l'admin qui clique.
  if (g.type === 'configuration_connecteur') return executerConnecteur(deps, tenant, g, auteur, audit);
  if (g.type === 'campagne') {
    const destinataires = g.etat.recipientCount;
    const etat = await deps.campagnes.repo.etatPourConfirmation(tenant, g.campagne);
    if (!etat) return { ok: false, code: 'not_found', message: CAMPAGNE_INCONNUE };
    if (etat.status !== 'draft' && etat.status !== 'paused') return { ok: true, etat: 'deja_partie', destinataires };
    // Un brouillon lancé ne redevient jamais brouillon : en pause, il est parti, puis a été arrêté.
    if (!g.reprise && etat.status === 'paused') return { ok: true, etat: 'deja_partie', destinataires };
    // 🔴 Rien n'est lancé sur un état qui n'est plus celui du clic. Une exécution coupée APRÈS le lancement, avant d'avoir
    // noté son résultat, se rejoue : elle trouverait sinon une pause posée depuis (par l'admin, ou pour la qualité du
    // numéro) et la lèverait sans clic. Les destinataires en attente et le motif de la pause le disent.
    const pause = etat.status === 'paused' ? await deps.campagnes.repo.pauseDe(tenant, g.campagne) : null;
    if (canonique(etat) !== canonique(g.etat) || (pause?.motif ?? null) !== g.motif) {
      return {
        ok: false, code: 'modifiee',
        message: 'la campagne a changé depuis votre clic (un envoi, une pause) : ce bouton n’a rien relancé. Demandez à votre IA un nouveau bouton.',
      };
    }
    const quand = g.reprise || g.etat.prevueLe === null ? null : new Date(g.etat.prevueLe);
    const issue = await lancerCampagne(deps.campagnes, tenant, g.campagne, quand);
    if (issue.ok) return { ok: true, etat: 'programmee' in issue ? 'programmee' : g.reprise ? 'reprise' : 'envoyee', destinataires };
    switch (issue.raison) {
      case 'limite': {
        const l = corpsRefusLimite(new LimiteOffreError(tenant, 'envoisModelesMois', issue.max));
        return { ok: false, code: l.code, message: l.error };
      }
      // La cause du vocabulaire de l'API publique pour un Crédit WhatsApp qui manque.
      case 'credit_whatsapp': return { ok: false, code: 'whatsapp_credit_exhausted', message: messageManqueCredit(issue.manqueMicroEur) };
      case 'inconnue': return { ok: false, code: 'not_found', message: CAMPAGNE_INCONNUE };
      case 'date_passee': return { ok: false, code: 'date_passee', message: 'la date prévue de la campagne est passée : préparez-la à nouveau, avec une nouvelle date' };
      // Déjà en cours ou terminée entre la relecture et le lancement : elle est partie, rien n'est relancé.
      case 'non_programmable': return { ok: true, etat: 'deja_partie', destinataires };
    }
  }
  // 🔴 Aucune branche par défaut, comme au relevé : une garde dont le type n'a pas sa ligne plus haut n'exécute jamais rien.
  const inconnue: never = g;
  void inconnue;
  return { ok: false, code: 'action_inconnue', message: ACTION_INCONNUE };
}

/**
 * Envoie à une personne, par le cycle de `POST /v1/sends`, sous la clé du oui (`ctx.cle`). 🔴 Rejouable sans double envoi :
 * une exécution coupée après l'envoi retrouve, sous la même clé, le rapport de l'envoi fait (pendant 24 heures, d'où le
 * délai de reprise).
 */
async function executerIndividuel(deps: DepsEnvoisAuOui, tenant: string, g: EnvoiIndividuelGarde, ctx: ContexteExecution): Promise<ResultatAction> {
  if (ctx.maintenant - Date.parse(ctx.accepteeLe) > DELAI_DE_REPRISE_INDIVIDUELLE_MS) {
    // Où chercher : l'envoi, s'il est parti, porte le nom que lui donne le cycle de l'API (`PREFIXE_ENVOI_API`).
    const ligne = g.type === 'modele' ? `« ${PREFIXE_ENVOI_API}${g.modele} »` : `de ${g.nom}`;
    return {
      ok: false, code: 'trop_tard',
      message: `ce clic, du ${dateDeParis(ctx.accepteeLe)}, date de plus de 23 heures : l’envoi ne repart plus d’ici, pour ne `
        + `jamais partir deux fois. Regardez d’abord dans Campagnes si l’envoi ${ligne} de ce jour-là est parti, avant de `
        + 'demander à votre IA un nouveau bouton.',
    };
  }
  // Une ligne effacée ne porte plus de quoi envoyer : rien ne part.
  if (!Array.isArray(g.valeurs) || !('telephone' in g || 'contact' in g)) return { ok: false, code: 'efface', message: RECAPITULATIF_EFFACE };
  const cible: CibleIndividuelle = g.type === 'modele' ? { type: 'modele', modele: g.modele, langue: g.langue } : { type: 'envoi_scenario', code: g.code };
  // Le PDF recopié à la préparation part par son seul code (`documentRecopie`) : l'envoi ne relit aucune adresse.
  const documentRecopie = g.type === 'modele' && g.document !== undefined ? g.document.code : null;
  const r = await deps.individuels.envoyer(tenant, corpsIndividuel(cible, personneDe(g), g.valeurs, g.declarePar, ctx.cle), { documentRecopie });
  // L'envoi du oui ne compte rien : un refus du compteur serait une erreur de câblage, pas un refus à montrer.
  if (compteurEnvoiRefuse(r)) throw new Error('compteur inattendu sur un envoi du oui');
  if (r.statut >= 400) {
    const c = r.corps as { error?: unknown; code?: unknown } | null;
    // 🔴 Une clé encore « en cours » (posée par l'exécution coupée, il y a moins de cinq minutes) n'est pas un refus : c'est
    // une panne, qui se reprend au prochain clic ; la clé rend alors l'envoi fait, ou s'est libérée.
    if (c?.code === 'idempotency_in_progress') throw new Error('un envoi est en cours sous la clé de ce oui : à reprendre');
    return { ok: false, code: typeof c?.code === 'string' ? c.code : `refus_${r.statut}`, message: typeof c?.error === 'string' ? c.error : `refus ${r.statut}` };
  }
  // 201 : l'envoi fait, ou celui qu'une exécution coupée avait fait sous la même clé (le même rapport).
  const rapport = r.corps as RapportEnvoi;
  if (rapport.recipientCount === 0) {
    const motif = rapport.skipped[0]?.reason;
    return { ok: false, code: motif ?? 'ecarte', message: `rien n’est parti : la personne est écartée (${motif ?? 'motif inconnu'})` };
  }
  journaliser('info', 'mise_en_ligne_envoi_individuel', { tenantId: tenant, type: g.type, sendId: rapport.sendId });
  return { ok: true, etat: 'envoye', envoi: rapport.sendId };
}
