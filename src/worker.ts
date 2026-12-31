import { enteteParDestinataire } from './documents/entete';
import { documentDuDestinataire } from './workflow/envois-bloc';
import { config } from './config';
import { PgBossQueue } from './queue/pgboss';
import { pool, mesureAttentePool } from './db/pool';
import { PgSeanceCsmStore } from './csm/console/seance-store.pg';
import { runSuiviSweep, SUIVI_INTERVALLE_MS } from './csm/suivi/controle';
import { PgSuivisCsm } from './csm/suivi/suivis.pg';
import { PgAudiencesPubStore } from './pubs/audiences.pg';
import { creerTravailAudience } from './pubs/audience-poussee';
import { creerEntretienAudiences } from './pubs/audience-entretien';
import { FILE_AUDIENCE_PUSH } from './pubs/audience-liste';
import { construireSocle } from './socle';
import { fabriquerJeton } from './links/jeton-contact';
import { RETENTION_ESSAIS_JOURS } from './agent/test-runs';
import { PgNumerosFournisStore, RETENTION_CODES_VERIFICATION_JOURS } from './otp/store.pg';
import { PgRcsMediaStore, GRACE_SUPPRESSION_JOURS } from './rcs/media-store.pg';
import { PgDocumentsContact, CONSERVATION_DOCUMENTS_JOURS } from './documents/store.pg';
import { RETENTION_LATENCES_JOURS } from './ops/latence-http';
import { RETENTION_HTTP_ESPACES_JOURS } from './ops/http-espaces';
import { RETENTION_NUMEROS_EFFACES_JOURS, RETENTION_REFUS_ANS } from './crm/refus-effaces';
import { MesureTaches, RETENTION_TACHES_JOURS } from './ops/mesure-taches';
import { RETENTION_FILES_HEURES_JOURS } from './ops/mesures-files.pg';
import { RETENTION_MEMOIRE_WORKERS_JOURS } from './ops/memoire-workers.pg';
import { RETENTION_ALERTES_JOURS } from './ops/seuils.pg';
import { lireMemoireConteneur } from './ops/memoire-worker';
import { viderMesuresTachesVersLaBase } from './ops/mesure-taches.pg';
import { PgConversationStatsStore } from './stats/conversation-stats.pg';
import { todayParis, addDays } from './stats/range';
import { handleWebhookJob, type FlowMappingDeps } from './webhooks/handler';
import { creerRangementParLesParcours } from './webhooks/rangement-par-le-parcours';
import { creerApresLAgent } from './mba/lien-de-test';
import { PgEventStore } from './webhooks/store';
import { PgCampaignStore, PgQualityProvider } from './campaign/store.pg';
import { PgShopifyStore } from './shopify/store.pg';
import { PgJoignabiliteStore } from './shopify/joignabilite.pg';
import { journaliser } from './lib/journal';
import { PgVentesStore } from './shopify/ventes.pg';
import { FILE_PREUVE_UTM, traiterPreuveUtm, type DepsPreuveUtm } from './shopify/preuve-utm';
import { FILE_SANS_WHATSAPP, traiterSansWhatsapp, type DepsSansWhatsapp } from './shopify/sans-whatsapp';
import { FILE_REPRISE, cablerReprise, traiterReprise } from './shopify/reprise';
import { PgReprisesStore } from './shopify/reprises.pg';
import { FILE_COLLECTIONS, cablerCollections, traiterCollections } from './shopify/collections';
import { PgCollectionsStore } from './shopify/collections.pg';
import { FILE_ETIQUETTES, cablerEtiquettes, relancerEtiquettesDues, traiterEtiquettes } from './shopify/etiquettes';
import { PgEtiquettesStore } from './shopify/etiquettes.pg';
import { FILE_KLAVIYO, cablerSynchroKlaviyo, relancerKlaviyoDues, traiterKlaviyo } from './klaviyo/synchro';
import { cablerTravailSheets, traiterTravailSheets } from './google/cablage-travail';
import { FILE_GOOGLE_SHEETS } from './google/travail';
import { PgWooStore } from './woocommerce/store.pg';
import { FILE_REPRISE_WOO, cablerRepriseWoo, traiterRepriseWoo } from './woocommerce/reprise';
import { FILE_WOO_BRANCHEMENT, finaliserBranchement, jobBranchementWoo } from './woocommerce/finalisation';
import { creerWebhook, lireReglages, listerNosWebhooks, reactiverWebhook, sonderBoutique } from './woocommerce/api';
import { PgKlaviyoStore } from './klaviyo/klaviyo.pg';
import type { SansWhatsappSink } from './webhooks/delivery';
import { FILE_ISSUE_EVENEMENT, traiterIssueEvenement } from './mba/issue-evenement';
import { FILE_RETRAIT_STOP, creerOptOutEntrant, traiterRetraitStop } from './mba/retrait-stop';
import { FILE_OUBLI_MODELE, suppressionDesModeles, traiterOubli, type DepsOubli, type ProgrammerOubli } from './shopify/preparation';
import { PgModelesDeBloc } from './workflow/modeles-de-bloc.pg';
import { surStatutDesModeles, trancherModeleDeBloc, type DepsMiseEnLigne } from './workflow/modeles-de-bloc';
import { PgTemplateHintStore } from './crm/template-hints.pg';
import { campaignRunJob, type CapacitesMoteur } from './campaign/run-job';
import { PgCampaignRunLock } from './campaign/run-lock';
import { runCampaignScheduleSweep } from './campaign/schedule-sweep';
import { runCampaignRepriseSweep } from './campaign/reprise-sweep';
import { runWorkflowWakeSweep } from './workflow/wake-sweep';
import { ATTENTE_REVEIL_COURT_A_L_ARRET_MS } from './workflow/reveil-court';
import { creerSortiesMuettes } from './workflow/branche-humain';
import { creerLivraisonTemplates } from './workflow/livraison-template';
import { creerBoutonApresParcours } from './workflow/bouton-apres-parcours';
import { PgBoutonApresParcours } from './workflow/bouton-apres-parcours.pg';
import { runTourBloqueSweep } from './agent/tour-bloque-sweep';
import { SORTIE_ECHEC } from '../web/lib/partage/sorties-agent';
import { matinDansLeFuseau, runRetrySweep } from './campaign/retry-sweep';
import { fenetreDeRattrapageOuverte } from './lib/heures-ouvrees';
import { creerNoteurJoignabilite } from './contacts/joignabilite.pg';
import { creerNoteurEnvois } from './campaign/envois.pg';
import { alimenterCampagnesWebhook, type WebhookFeedDeps } from './campaign/webhook-feed';
import { assignerReponse } from './inbox/assignation-campagne';
import { arriveeParWidget } from './widgets/arrivee';
import { canalDuFil } from './crm/identity';
import { FILE_ENTRANT_SITE, depsEntrantDuSite, lireJobEntrantDuSite, traiterEntrantDuSite } from './chat-site/entrant';
import { relanceurDeCampagnes } from './campaign/enqueue';
import { plafondDuCanal, plafondLePlusBas } from './campaign/pacing';
import { flagContactUnreachable, flagSelonLeChoix, pousserHandoff, cloreHandoff, pousserMessagesInbox, affecterInbox, etatsInbox, poserStopHubspot } from './crm/hubspot-service';
import { creerTravailHubspotStop, FILE_HUBSPOT_STOP, stopPourAnalyse } from './crm/hubspot-stop';
import { balayerInbox, PgInboxHubspotStore } from './hubspot/inbox';
import { DUREE_CLE_IDEMPOTENCE_MS } from './api/idempotence';
import { PgMisesEnLigne } from './mise-en-ligne/store.pg';
import { PgArriveesPubStore } from './pubs/arrivees.pg';
import { PgTarifsMetaStore } from './pubs/tarifs-meta.pg';
import { PgOauthStore } from './oauth/store.pg';
import { PgOauthClientsStore } from './oauth/clients.pg';
import { balayerLesPubs } from './pubs/suivi';
import { estJetonRefuse } from './meta/graph';
import { runControlSweep } from './inbox/control-sweep';
import { reconcilierHandoffSurHoraires } from './mba/handoff';
import { SOURCE_STOP_WHATSAPP } from './crm/consentement';
import {
  ensureFieldByKey,
  CTWA_AD_ID_FIELD_KEY, CTWA_AD_ID_FIELD_LABEL, CTWA_AD_TITLE_FIELD_KEY, CTWA_AD_TITLE_FIELD_LABEL,
} from './crm/fields';
import type { DemandeAutomatisme } from './workflow/lancements';
import { runAutomations, ecrivainDAccord } from './automation/runner';
import { depsConsentementDe } from './api/consentement';
import { numeroConnecteDe } from './otp/etat-connexion';
import { runDateSweep } from './automation/date-sweep';
import { balayerRisque, jourABalayer } from './engagement/balayage';
import { depsBalayageRisque } from './engagement/cablage';
import { AUTOMATION_EVENT_QUEUE, enfilerEvenementAutomation, parseAutomationEventJob, type AutomationEventJob } from './automation/event-job';
import { AGENT_TURN_QUEUE, parseAgentTurnJob } from './agent/turn-job';
import { creerRelaisDuTour } from './agent/relais';
import { creerEcritParNosMachines } from './agent/nos-machines.pg';

/** Messages de conversation donnés au cerveau à chaque tour. Borné : le contexte se paie à chaque appel de
 *  modèle, et un fil bavard ferait payer au client une conversation qu'il a déjà réglée. */
const MESSAGES_DE_CONTEXTE = 30;
import { runTurn, type RunTurnDeps } from './agent/run-turn';
import { memoireDuFil } from './agent/memoire';
import { balayerVectorisation, balayerVectorisationPayee } from './agent/recherche';
import { balayerPlafondsIa } from './agent/plafond-ia';
import { remonterPlafondCle } from './agent/provisionner-cle';
import { creerRegularisationCreditWhatsapp } from './credit-whatsapp/regularisation';
import { PgRegularisationStore } from './credit-whatsapp/regularisation.pg';
import { GatewayChatClient } from './agent/llm/chat-client';
import { creerCerveauGateway } from './agent/brain.gateway';
import { lireContexteAvecReglages } from './agent/contexte';
import { creerTravailPousseeOptOut, FILE_POUSSEE_OPTOUT } from './crm/poussee-optout';
import { cacheCourt } from './lib/cache-court';
import { PgSignauxStore } from './signaux/store.pg';
import { TOUTES_POUSSABLES, completerSignal } from './signaux/completer';
import { creerPuitsSignauxMeta, signalAnalyse } from './signaux/emetteur';
import { FILE_SIGNAUX_BATCH, POUSSABLE_BATCH, pousserVersBatch } from './signaux/batch';
import { creerEnvoiReponseTelephone } from './evenements/reponse-telephone';
import { FILE_EVENEMENTS_DISTRIBUTION, creerTravailDistribution, distribuerEvenementEspace, type DepsDistributionEspace } from './evenements/distribution';
import { FILE_EVENEMENTS_ENVOI, appelProduction, creerTravailEnvoi } from './evenements/envoi';
import { PgAbonnementsIaStore } from './evenements/abonnements-ia.pg';
import { creerTravailSignauxBatch } from './signaux/travail-batch';
import { FILE_SIGNAUX_KLAVIYO, pousserEvenementKlaviyo } from './signaux/klaviyo';
import { creerTravailSignauxKlaviyo } from './signaux/travail-klaviyo';
import { creerResolveurHttp } from './agent/resolvers/http';
import { creerResolveurMcp } from './agent/resolvers/mcp';
import { creerResolveurMba } from './agent/resolvers/mba';
import { declencherAction } from './agent/actions';
import { PgActionsAgent } from './agent/actions.pg';
import { contactPublic } from './evenements/types';
import { creerGestesEnvoiAgent } from './agent/gestes-envoi';
import { creerEscaladeVersHumain } from './agent/escalade';
import { automatique } from './inbox/evenements';
import { modeEffectif, reglagesSousLOffre, standbyPourNous } from './repondeur/mode';
import { PgConversationAnalysisStore } from './analysis/store.pg';
import { analyzeConversationJob } from './analysis/job';
import { analyseDeLaConversation } from './analysis/fiche';
import type { OnConversationAnalyzed } from './analysis/events';
import { runAnalysisSweep } from './analysis/sweep';
import { estNuitAnalyse, groupeAnalyse, NUIT_ANALYSE } from './analysis/nuit';
import { AnthropicClient } from './analysis/llm-client';
import { getEnrichment, getEtatPassage } from './analysis/enrichment';
import { pushAnalysisJob } from './analysis/push-job';
import { pushHandoffJob } from './analysis/push-handoff';
import { PgPassagesHubspot, balayerPassages } from './analysis/passages-hubspot';
import { hubspotCatchupJob } from './analysis/catchup-job';
import { makeOnAnalyzed, postAnalysis } from './analysis/connector-push';
import { pullFromInfo, pullFromError } from './account/pull';
import { creerNoteDeQualite } from './campaign/note-qualite';
import { runPhoneStatusSweep, type PhoneProblem } from './account/status-sweep';
import { viderVersLaBase } from './ops/pool-attentes.pg';
import { creerDlqSweep } from './ops/dlq-sweep';
import { creerWebhooksMuetsSweep } from './ops/webhooks-muets-sweep';
import { creerVeilleCharge } from './ops/veille-charge';
import { creerCapture } from './ops/incidents';
import { creerDeclencheur } from './ops/incidents-declencheur';
import { PgIncidentsStore } from './ops/incidents.pg';
import { lireConsommationEquipe, creerVeilleVercel } from './agent/llm/consommation-equipe';
import { fetchGet } from './lib/http-get';
import { CLE_REFUS_GLOBAL } from './auth/plafond-global';
import { decryptSecret, encryptSecret } from './crypto/secretbox';
import { PgCalendlyStore } from './calendly/store.pg';
import { fetchCalendly, lireAbonnement as lireAbonnementCalendly } from './calendly/api';
import { surveillerComptes } from './calendly/surveillance';
import { fiabiliteDeLAgenda, lancerRelance, lectureDAbonnement, runRelanceSweep } from './calendly/relance';
import { PgRelancesCalendlyStore } from './calendly/relances.pg';
import { DryRunSender } from './campaign/dry-run-sender';
import type { MessageSender } from './campaign/engine';
import type { Campaign } from './campaign/types';
import { envoyerTelegram, sendTelegram, brancherLibelleur } from './ops/telegram';
import { creerLibelleurEspaces } from './ops/libelle-espaces';
import { installGracefulShutdown } from './shutdown';
import { registreDeTaches } from './worker/taches';
import { ecouteLesFiles, fileDuRole, minuterieDuRole, nomDuProcessus, superviseLesFiles, tachesDuRole } from './worker/roles';
import { tenter } from './lib/tenter';
import { messageDe, texteDe } from './lib/erreur';
import { balayerAbonnements } from './numero/balayage-abonnements';
import { creerEspaceFerme, leverLesPausesDuGel } from './comptes/gel';
import { pourLeCompte, sansLesNumerosAjoutes } from './comptes/compte';
import { reprendreLesNumerosInutilises } from './numero/reprise-inutilises';
import { servirLAttente } from './numero/reserve';
import { PgAbonnementsNumeroStore } from './stripe/abonnements.pg';
import { PgEssaisStore } from './offres/essai.pg';
import { balayerEssais } from './offres/fin-essai';
import { passerHistoriques } from './historique-whatsapp/passe';
import { PgHistoriqueWhatsAppStore } from './historique-whatsapp/store.pg';
import { MetaEmbeddedSignupClient } from './meta/embedded-signup';
import { JOURS_D_ESSAI } from './offres/essai';
import { PgOptionsCreditStore } from './credit-whatsapp/options.pg';
import { PgLiberationStore } from './numero/liberation.pg';
import { creerAvisAbonnement } from './numero/avis-abonnement';
import { creerClientDidww } from './didww/client';
import { creerTravailEmail, reprendreLesEnvois } from './emails-produit/envoi';
import { balayerLimites, creerAlerteEspacePlein, limitesAlertables } from './emails-produit/alertes';
import { packsContactsEnVente } from './offres/refus';
import { PgDevisesStore } from './offres/devise.pg';
import { creerRefusDesEntrants, type EspacesPleins } from './webhooks/espace-plein';
import { balayerAccompagnement, balayerRecap } from './emails-produit/accompagnement';
import { PgOffresStore } from './offres/offre.pg';
import { creerRealignementDesAudiences } from './mba/audience';
import { moisDeParis } from './offres/compteurs';
import { PERIODE_BALAYAGE_APPELS_MS, balayerAppels } from './emails-produit/appels';
import { balayerEffacements } from './emails-produit/effacement';
import { PgPlafondEspaceStore } from './auth/plafond-espace.pg';
import { FILE_EMAILS_PRODUIT } from './emails-produit/emission';
import { FILE_CONVERSIONS_META } from './pub/conversions-meta';
import { creerClientConversions, creerTravailConversion, reprendreLesConversions } from './pub/envoi';
import { adressesPubliques } from './lib/adresses-publiques';
import { AdressesDesEspaces } from './agences/adresses';
import { PgComptesAgenceStore } from './agences/mois.pg';
import { passerLesAgences } from './agences/passe';
import { estCleLive, FetchTransportStripe } from './stripe/client';
import { PgStripeStore } from './stripe/store.pg';
import { poserConsoleDesEspaces } from './lib/lien-conversation';
import { creerPierreTombale } from './ops/espaces-supprimes.pg';
import { PgAbonnementsOffreStore } from './offres/abonnements-offre.pg';
import { commissionPour } from './offres/commission';
import { creerGelMembres } from './offres/membres';
import { PgUserStore } from './user/store.pg';
import { transcrireMessage } from './inbox/transcrire';
import { affichageDansLaLangue } from './inbox/contenu-modele';
import { mediasRecusParEspace } from './inbox/media-entrant';
import { DELAI_TRANSCRIPTION_AGENT_MS, deuxEssaisParVocal, transcrireVocauxPourAgent } from './agent/vocaux';
import { FetchTransport } from './meta/http';
import { MetaMediaClient } from './meta/media';
import { DROITS } from './offres/offres';
import { purgerJusquAEpuisement } from './lib/purge-par-lots';
import { PURGE_CONVERSATIONS_PAR_LOT, BUDGET_PURGE_CONVERSATIONS_MS } from './inbox/store.pg';
import { BUDGET_PURGE_CONTACTS_INACTIFS_MS, PURGE_CONTACTS_INACTIFS_PAR_LOT, purgerLesContactsInactifs } from './crm/contacts-inactifs';
import { lireJobEntrant, traiterEntrantApplication } from './application/entrant';
import { avanceDuParcours, type WorkflowAdvanceDeps } from './webhooks/workflow-advance';
import { creerDejaRecu } from './application/entrant.pg';
import { endormirLesComptes } from './application/sommeil';
import {
  FILE_PREMIER_MESSAGE, enfileurPremier, jobPremierSchema, traiterPremierMessage,
} from './application/premier-message';
import { PgPremiersMessages } from './application/premier-message.pg';
import { espaceAideDe } from './application/aide-connexion';
import { creerAideEnReponse, numeroMontre } from './application/aide-reponse';
import { lireCapture, telechargerCapture } from './application/capture';
import { alerterFinisSansRetour, marquerFiniChezMeta, PgFinisChezMeta } from './account/fini-chez-meta';
import { balayerAideParEmail, PgEchecsConnexion } from './emails-produit/aide-connexion';
import { balayerCoupures, direLaCoupure, PgCoupuresADire, type AvisDeCoupure } from './emails-produit/coupure-coexistence';
import { relancerInscriptions } from './auth/relance-inscription';
import { PgInscriptionsSansSuite, RETENTION_INSCRIPTIONS_ANS } from './user/inscriptions-sans-suite.pg';
import { PgAidesConnexion } from './application/aide-connexion.pg';
import { avisDeGel } from './application/avis';
import { noterIssueShopify } from './shopify/envoi';

/**
 * Démarre l’orchestration du worker. L’appelant garde la responsabilité du chargement d’environnement
 * et des erreurs de démarrage.
 */
export async function demarrerWorker(): Promise<void> {
  // Le worker est la seule instance qui dépile, et son rôle principal la seule qui supervise : c'est lui qui récupère les
  // jobs expirés et qui écoute les notifications (sans réveil, une rafale d'entrants se viderait à la cadence
  // de l'horloge). L'API ne fait qu'empiler. `flowIntervalSeconds: 60` espace la maintenance « flow » (défaut
  // 5 s), inutile ici (aucun job bloquant ou parent) : ~16 000 requêtes/jour de moins sur une base facturée à
  // l'egress.
  const queue = new PgBossQueue(config.DATABASE_URL, config.PGBOSS_SCHEMA, {
    max: config.PGBOSS_MAX,
    connectionTimeoutMillis: config.DB_CONN_TIMEOUT_MS,
    flowIntervalSeconds: 60,
    // N'écoute que le rôle qui consomme une file notifiée : pas l'analyse (`src/worker/roles.ts`).
    ecouteNotifications: ecouteLesFiles(config.WORKER_ROLE),
    // Un seul worker supervise : le principal (`src/worker/roles.ts`).
    supervise: superviseLesFiles(config.WORKER_ROLE),
  });
  // Le role de ce processus decide des files qu il consomme et des minuteries qu il programme
  // (`src/worker/roles.ts`). `WORKER_ROLE` absent = `all` = exactement le comportement d avant.
  queue.neTravailleQue((nom) => fileDuRole(nom, config.WORKER_ROLE));
  // Un job d'un espace supprimé depuis /ops (RC8) qui échoue se termine en silence au lieu de finir dans la file des
  // morts : la pierre tombale (`espaces_supprimes`, migration 0219) le reconnaît.
  queue.abandonnerSi(creerPierreTombale(pool));
  // L'enfilement d'un run de campagne au débit résolu, partagé par les relances du worker qui ne résolvent pas
  // le débit elles-mêmes.
  const relancerCampagne = relanceurDeCampagnes(queue, config);

  // Alerte Telegram throttlée (mémoire process) sur les erreurs d'un worker vivant. Un worker mort (crash-loop
  // au boot) n'est pas auto-alerté : sa map en mémoire est perdue à chaque restart et il spammerait le chat.
  // Ce cas est couvert par le battement : /ops le montre, et l'API alerte quand un rôle se tait ou redémarre en
  // boucle (src/ops/surveillance-workers.ts), une fois par épisode pour tout le service.
  const ALERT_THROTTLE_MS = 5 * 60_000;
  const lastAlertAt = new Map<string, number>();
  const alert = (key: string, text: string): void => {
    const now = Date.now();
    const prev = lastAlertAt.get(key);
    if (prev !== undefined && now - prev < ALERT_THROTTLE_MS) return;
    lastAlertAt.set(key, now);
    // Le nom du processus, pas `mba-worker` : avec deux rôles, une alerte doit dire de quel conteneur elle vient.
    void sendTelegram(`[mba-${nomDuProcessus(config.WORKER_ROLE)}] ${text}`); // no-op si TELEGRAM_* absent, ne throw jamais
  };

  // Le worker est le seul composant qui envoie les messages : un event `error` non capté le tuerait pendant
  // que l'API répond 200 sur /health.
  queue.onError((err) => {
    const msg = texteDe(err);
    // eslint-disable-next-line no-console
    console.error('[pg-boss:worker]', msg);
    alert('pgboss', `erreur pg-boss : ${msg}`);
  });

  // L'écouteur de notifications peut ne pas s'établir (connexion coupée, pooler en mode transaction) :
  // pg-boss avertit et retombe sur le sondage seul, correct mais plus lent. On alerte : un repli muet ferait
  // croire l'écouteur actif.
  queue.onWarning((avertissement) => {
    const msg = avertissement instanceof Error ? avertissement.message : JSON.stringify(avertissement);
    // eslint-disable-next-line no-console
    console.warn('[pg-boss:worker] avertissement', msg);
    alert('pgboss-avertissement', `avertissement pg-boss : ${msg}`);
  });
  // Avant toute file : un lien de conversation part d'ici (HubSpot, webhooks sortants, e-mails).
  const adresses = new AdressesDesEspaces(pool, config);
  await adresses.suivre(poserConsoleDesEspaces);
  await queue.start();

  /**
   * Le socle commun avec l'API (`src/socle.ts`) : les dépôts, le dépôt de contacts qui annonce chaque opt-out (le
   * STOP d'un message entrant est écrit ici), l'émetteur de signaux, la pile d'envoi Meta et ses freins, le
   * résolveur e-mail et le runtime de scénario. Appelé une fois : ses caches sont ceux de ce processus. Tout ce
   * qui suit ne vit que dans le worker : ses files, ses balayages et ce qu'ils sont seuls à lire.
   */
  const {
    dryRun, transport, repo, recipientStore, integrationBatch, espacesBatch, signauxKlaviyo, espacesKlaviyo, emetteur, contactStore, fieldStore,
    adressesEvenements, envoisEvenements,
    inboxStore, settingsStore, flowStore, idempotencyStore, auditStore, erreursLivraison, echecsMessages,
    poolAttentesStore, httpLatencesStore, httpEspacesStore, mesuresTachesStore, mesuresFilesStore, memoireWorkersStore, seuilsStore, nodeEventStore, trackedLinkStore, webhookStore, verrousCourts, compteurDebit, phoneStatusStore, numeroDelieStore, gelNumeros, gelNumerosALaSource, opsStore,
    heartbeatStore, workflowStore, automationStore, agentStore, knowledgeStore, connaissanceDesAgents, rechercheSemantique, toolCatalog,
    journalAppels, credits, agentSources, agentRequetes, essaisStore, essaisMbaStore, depotAide, metaFactory, connexionsPub, connexionPub,
    publicites, clientPubs, clientCreationPubs, workflowRuntime, suitesDuSite, clesGateway, provisionCle, accesCreditIa, fil, listeDeLAgent, alerteCredit, numeroBloqueDeLEspace, creditWhatsappBloque, ajustementCreditWhatsapp, estimerCreditCampagne, offres,
    reglagesCreditWhatsapp, conditionsCreditWhatsapp, alertesCreditWhatsapp,
    emailsProduit, emetteurEmails, envoisResend, alertesAgence, prevenirEquipe, lienConversation, quotaModeles, comptesApplication, clientApplication,
    magasinObjets, conversionsMeta, issueEvenement, metaCredentials,
  } = construireSocle({ pool, queue, config });
  // Chaque alerte Telegram qui cite un espace par son uuid le cite aussi par « Nom » (code) (2026-11-19).
  brancherLibelleur(creerLibelleurEspaces(pool));
  const finisChezMeta = new PgFinisChezMeta(pool);
  // La commission sur le crédit IA, celle de l'offre de l'espace (lot 6, C) : le cerveau des tours d'agent la lit.
  const commissionDeLEspace = commissionPour(offres);
  /**
   * Ce que la distribution des événements sortants lit et écrit, partagé par la file `evenements-distribution` (les
   * signaux de contact) et l'étape des statuts de modèles du webhook (lot 13, domaine 3, livraison C) : les MÊMES
   * adresses, le MÊME gel par l'offre, les MÊMES lignes d'envoi. Déclaré ici, avant toute file qui le lit.
   */
  const limiteAdressesEvenements = async (t: string) => (await offres.offreDe(t)).droits.limites.adressesWebhook;
  // Les abonnements d'une IA connectée aux messages reçus (0395) : la même table, leur propre limite.
  const limiteAbonnementsIa = async (t: string) => (await offres.offreDe(t)).droits.limites.abonnementsIa;
  const abonnementsIa = new PgAbonnementsIaStore(pool);
  // La même question que la garde de `/mcp` (`src/index.ts`) : un membre en trop au retour en Pro n'a plus d'accès, son IA non plus.
  const membres = new PgUserStore(pool);
  const gelMembres = creerGelMembres({ offres, rang: (t, u) => membres.rangMembre(t, u) });
  const membreGele = async (t: string, u: string) => (await gelMembres.horsOffre(t, u)) !== null;
  const depsDistributionEspace: DepsDistributionEspace = {
    adresses: (t) => adressesEvenements.activesPourDistribution(t),
    limiteAdresses: limiteAdressesEvenements,
    // Un espace gelé (comptes) est fermé comme un espace suspendu : aucune ligne n'est écrite, rien à rejouer au dégel.
    espaceVerrouille: creerEspaceFerme({ verrouille: (t) => envoisEvenements.espaceVerrouille(t), gel: gelNumeros }),
    creerEnvois: (lignes) => envoisEvenements.creer(lignes),
    enfiler: (job, priority) => queue.enqueue(FILE_EVENEMENTS_ENVOI, job, { groupId: job.tenantId, priority }),
  };
  // Ce que les webhooks ouvrent au Solo (la publicité d'un message, la réponse tapée sur le téléphone) suit la console, qui s'y
  // ouvre aussi : pas de fonction à elles, comme Klaviyo et Calendly.
  const webhooksDuSolo = async (t: string) => (await offres.offreDe(t)).droits.fonctions.has('console');
  const signauxStore = new PgSignauxStore(pool);
  // La réponse que la personne tape sur son téléphone (coexistence), vers l'application du client : `message.sent_from_phone`.
  const envoyerReponseTelephone = creerEnvoiReponseTelephone({
    distribution: depsDistributionEspace,
    ouverte: webhooksDuSolo,
    fiche: async (t, waId) => {
      const f = await signauxStore.ficheParWaId(t, waId);
      return f === null ? null : contactPublic(f);
    },
    conversationId: (t, waId) => envoisEvenements.conversationDuContact(t, waId),
  });
  // Les appels captés par le pont du code (lot 3a) : le worker ne fait que les purger (balayage de rétention).
  const numerosFournisStore = new PgNumerosFournisStore(pool);
  // La médiathèque : le worker n'en fait que purger les fichiers supprimés (rétention générale), objet au bucket compris.
  const mediatheque = new PgRcsMediaStore(pool, magasinObjets);
  const PURGE_MEDIAS_PAR_LOT = 50;
  // Les PDF recopiés de HubSpot (0291) : le worker n'en fait que la fin de vie (rétention générale), objet au bucket compris.
  const documentsContact = new PgDocumentsContact(pool, magasinObjets);
  // Les sources des modèles (`template_param_hints`) : la suppression d'un modèle les retire, et la campagne y lit si
  // l'en-tête vient de la fiche (plan du 2026-11-12, lot B2).
  const indicesDesModeles = new PgTemplateHintStore(pool);

  // Heartbeat : le worker écrit un signal de vie best-effort, dont /ops/overview lit l'âge. Il prouve que le
  // process tourne (event loop non bloquée), pas que pg-boss dépile : pour des files gelées, c'est le backlog
  // de /ops qui sert.
  const instanceId = `${process.env.HOSTNAME ?? 'host'}:${process.pid}`;
  const beat = async (boot: boolean): Promise<void> => {
    try {
      await heartbeatStore.beat(config.WORKER_ROLE, instanceId, boot);
    } catch (err) {
      // Best-effort : une écriture heartbeat qui throw tuerait le worker.
      // eslint-disable-next-line no-console
      console.error('heartbeat erreur (best-effort):', messageDe(err));
    }
  };
  await beat(true);
  // Registre des tâches périodiques : programmer et arrêter sont le même geste (voir `worker/taches.ts`). Il mesure
  // chaque passe (durée, lignes rendues), vidée chaque minute avec les attentes du pool, plus bas.
  const mesureTaches = new MesureTaches();
  const taches = tachesDuRole(registreDeTaches({
    passe: (tache, dureeMs, lignes, ok) => mesureTaches.noter(tache, dureeMs, lignes, ok),
    saut: (tache) => mesureTaches.noterSaut(tache),
  }), config.WORKER_ROLE);
  taches.programmer('heartbeat', config.HEARTBEAT_INTERVAL_MS, () => beat(false));
  /**
   * L'échec d'un balayage, au format commun : `<journal> erreur: <message>` dans les journaux, puis l'alerte
   * throttlée `<texte> en échec : <message>` sous sa clé. Passé à `programmer` (`enEchec`).
   */
  const echecDeBalayage = (journal: string, cle: string, texte = journal) => (err: unknown): void => {
    // eslint-disable-next-line no-console
    console.error(`${journal} erreur:`, messageDe(err));
    alert(cle, `${texte} en échec : ${messageDe(err)}`);
  };

  /**
   * L'attente du pool, versée en base une fois par minute. C'est le seul canal par lequel ce process se
   * montre : `/ops` est servi par l'API, qui ne voit que son propre pool. Best-effort : une mesure ne doit
   * jamais faire tomber ce qu'elle mesure.
   */
  taches.programmer('pool-attentes', 60_000, async () => {
    // Un nom par rôle : sinon les attentes des deux workers fusionnent dans la même courbe de `/ops`.
    await viderVersLaBase(poolAttentesStore, mesureAttentePool, nomDuProcessus(config.WORKER_ROLE), new Date(), (err) => {
      // eslint-disable-next-line no-console
      console.error('pool-attentes: écriture impossible:', messageDe(err));
    });
    // Les mesures des tâches, dans la même passe : elle tourne sur les deux rôles (`tous`), et chaque worker vide
    // les siennes, sous son nom.
    await viderMesuresTachesVersLaBase(mesuresTachesStore, mesureTaches, nomDuProcessus(config.WORKER_ROLE), new Date(), (err) => {
      // eslint-disable-next-line no-console
      console.error('mesures-taches: écriture impossible:', messageDe(err));
    });
  });

  // La latence des files heure par heure, pour les trente jours de l'onglet Capacité de `/ops` (refonte, lot 1) :
  // pg-boss efface ses tâches terminées bien avant. Chaque passage recalcule l'heure en cours et la précédente.
  // Un relevé en échec LÈVE : le registre le compte, et la carte « Tâches de fond » le montre.
  taches.programmer('mesures-files', 15 * 60_000, () => mesuresFilesStore.relever(new Date(Date.now() - 60 * 60_000)), {
    immediat: true,
    // eslint-disable-next-line no-console
    enEchec: (err) => console.error('mesures-files: relevé impossible:', messageDe(err)),
  });

  // La mémoire de CE worker (lot 2), lue dans son groupe de contrôle chaque minute : la courbe par rôle de l'onglet
  // Capacité et la pastille de Santé. À part du battement, que son échec ne doit jamais toucher. Un relevé en échec
  // lève : le registre le compte.
  taches.programmer('memoire-workers', 60_000, async () => {
    await memoireWorkersStore.noter(config.WORKER_ROLE, await lireMemoireConteneur());
  }, {
    immediat: true,
    // eslint-disable-next-line no-console
    enEchec: (err) => console.error('memoire-workers: relevé impossible:', messageDe(err)),
  });

  // File webhook : le PgRecipientStore applique les statuts de livraison, le PgInboxStore enregistre les
  // entrants en conversations ; le report Flow -> champs du contact est isolé dans handleWebhookJob (il ne
  // fait jamais échouer le job partagé avec les statuts).
  const eventStore = new PgEventStore(pool);
  // Publicités Click-to-WhatsApp : ce qui se perd si on ne le garde pas à la réception.
  const arriveesPubStore = new PgArriveesPubStore(pool);
  const tarifsMetaStore = new PgTarifsMetaStore(pool);
  /**
   * La cadence du suivi des publicités : quinze minutes, la cadence à laquelle Meta rafraîchit lui-même la
   * dépense d'une campagne. Interroger plus souvent relirait le même chiffre en consommant du quota sur un
   * compte en niveau « Limited ». Pas de variable d'environnement : elle décrit le comportement d'un tiers.
   */
  const SUIVI_PUBS_INTERVALLE_MS = 15 * 60 * 1000;
  /**
   * Le numéro Meta -> son espace, pour les accusés, qui ne portent que le numéro. Consulté seulement quand un
   * espace au moins a branché un outil. Seules les réponses positives restent en cache : une réponse nulle
   * deviendrait fausse dès qu'un client branche son premier numéro (voir `src/meta/numero-espace.ts`).
   */
  const espaceDuNumero = cacheCourt<string | null>(5 * 60_000);
  const puitsSignaux = creerPuitsSignauxMeta({
    emetteur,
    tenantDuNumero: async (pnid) => {
      const t = await espaceDuNumero.lire(pnid, () => inboxStore.phoneNumberTenant(pnid));
      if (t === null) espaceDuNumero.invalider(pnid);
      return t;
    },
  });
  const qualiteStore = new PgQualityProvider(pool);
  const noteDeQualite = creerNoteDeQualite((pn) => qualiteStore.getRating(pn));

  // Exécuteur de scénarios et ce qui l'accompagne, construit par le socle : l'API lance un scénario depuis
  // l'Inbox avec la même sémantique. Tout lancement passe par `lancements` (`src/workflow/lancements.ts`) : un
  // câblage choisit un TYPE, jamais un réglage de démarrage.
  const {
    executor: workflowExecutor, reveilCourt, lancements, runStore, templateVarInfo, prepareCarouselMedia, prepareHeaderMedia, prepareFichierDuBloc, preparerDocumentDuContact, buildEvalContext, rcsStack, ecrituresDeFiche,
    agentSessions, envoyerTexteAgent, poserTagDepuisAgent, etiquettes,
  } = workflowRuntime;

  /**
   * La sortie « En cas d'échec » des templates de scénario (2026-11-20), servie aux deux files qui traitent des accusés
   * (`webhook` et `webhook-status`). Le magasin et l'exécuteur ENTIERS : leurs méthodes lisent `this`.
   */
  const livraisonTemplates = creerLivraisonTemplates({
    envoiDuMessage: (wamid) => nodeEventStore.envoiDuMessage(wamid),
    parcours: workflowExecutor,
    cederAuScenario: (wamid) => repo.cederAuScenario(wamid),
  });

  /**
   * La mémoire de joignabilité WhatsApp d'un contact, écrite par ses deux sources avec un seul noteur : le
   * moteur de campagne pose le « oui » sur un envoi accepté, le balayage de relance le « non » au second
   * échec 131026. La péremption suppose une date posée de la même façon des deux côtés.
   */
  const noterJoignabiliteContact = creerNoteurJoignabilite(pool);
  const noterEnvoiCampagne = creerNoteurEnvois(pool);

  /**
   * Campagnes au fil de l'eau : un contact arrive par un webhook entrant et devient destinataire des
   * campagnes vivantes qui s'en nourrissent. Aucun chemin d'envoi propre : on inscrit, puis `runCampaign` fait
   * le reste avec sa cadence et ses garde-fous.
   */
  const webhookFeedDeps: WebhookFeedDeps = {
    repo,
    // Un seul arrivant : `pendingCount` à 1 dimensionne l'expiration du job, et le débit est le même que celui
    // du run réel (sinon pg-boss rejouerait le job en parallèle).
    enqueueRun: (c) => relancerCampagne({ campaignId: c.id, tenantId: c.tenantId, pendingCount: 1, ratePerMinute: c.ratePerMinute }),
  };

  // Automations : un événement (message entrant) démarre un scénario, via l'exécuteur ci-dessus, dont il
  // hérite des gardes (fil détenu par un humain/MBA, ouverture hors fenêtre 24 h).
  const automationRunnerDeps = {
    // Contact bloqué : son message est enregistré et lisible, mais il ne déclenche plus aucun scénario.
    contacts: contactStore,
    automations: automationStore,
    // L'offre de l'espace (le cache du socle) : le gel des automations au retour en Base (lot 6, B2a).
    offres,
    maxFiresPerHour: config.AUTOMATION_MAX_FIRES_PER_HOUR,
    evalContext: buildEvalContext,
    // La demande arrive du runner TELLE QUELLE, type de lancement compris (`typeDeLancementDe` : seuls le bouton de
    // chaîne, la publicité et le widget reprennent le fil, et les deux derniers jamais à un opérateur). Démarrage
    // unitaire : les étiquettes posées publient à leur tour, l'anti-rebond du runner borne l'enchaînement. Ici on ne
    // choisit rien : reprise, publication et fenêtre sont dans la table des lancements, exécutée par
    // `tests/workflow-lancements.test.ts`. Un scénario inconnu (supprimé) rend `false`, comme avant.
    startWorkflow: async (demande: DemandeAutomatisme) => (await lancements.lancer(demande)) ?? false,
    // L'accord d'une automation attestée (décision 6 du 2026-11-02) : le consentement partagé, construit par
    // `depsConsentementDe` comme pour l'API, jamais à la main. L'acteur du journal est vide (une machine écrit) : le
    // journal du worker écrit donc sans résoudre d'adresse.
    ecrireAccord: ecrivainDAccord(contactStore, depsConsentementDe(
      contactStore,
      (tenant, actor, action, target, detail) => auditStore.record(tenant, actor, action, target, detail),
    )),
    // Les automations non parties (plan `2026-12-16-automations-non-parties.md`) : au journal des échecs de scénario.
    journaliserRefusDeDepart: (e: { tenantId: string; waId: string; workflowId: string; erreur: string }) => erreursLivraison.enregistrerRefusDeDepart(e),
    defaultCooldownSeconds: config.AUTOMATION_COOLDOWN_SECONDS,
  };

  // File `automation-event` : les événements qui ne viennent pas du webhook (tag posé depuis l'API, analyse
  // terminée). L'API publie, le worker exécute. Un payload inexploitable est ignoré plutôt que de faire
  // boucler la file jusqu'à la DLQ. Un seul job en vol, donc des événements ordonnés : lui donner de la
  // concurrence exigera une clé de groupe `tenant:waId` à l'enfilement, sur tous les sites qui publient,
  // sinon deux événements du même contact démarreraient deux scénarios en parallèle.
  // Les relances Calendly (pilote Calendly du CSM, lot A) : leur balayage (plus bas) et l'issue de leur lancement (ici).
  const relancesCalendly = new PgRelancesCalendlyStore(pool);
  await queue.work(AUTOMATION_EVENT_QUEUE, async (data) => {
    const job = parseAutomationEventJob(data);
    if (!job) {
      // eslint-disable-next-line no-console
      console.error('automation-event: payload inexploitable, ignoré');
      return;
    }
    // Une relance Calendly relit la fiche juste avant (une réservation faite depuis la décision la retient), ne repart pas
    // une fois traitée, et écrit sur sa ligne ce que le lancement commun en a fait (`lancerRelance`).
    const ev = job.event;
    if (ev.kind === 'calendly_sans_rdv') {
      await lancerRelance({
        relance: (t, a, i) => relancesCalendly.relance(t, a, i),
        faitsDuContact: (t, w, le) => relancesCalendly.faitsDuContact(t, w, le),
        ecarter: (t, a, i, m) => relancesCalendly.ecarter(t, a, i, m),
        noterIssue: (t, a, i, issue) => relancesCalendly.noterIssue(t, a, i, issue),
        // eslint-disable-next-line no-console
        log: (m) => console.error(m),
      }, job.tenantId, ev, () => runAutomations(job.tenantId, ev, automationRunnerDeps));
    } else {
      await runAutomations(job.tenantId, ev, automationRunnerDeps);
    }

    // Les campagnes au fil de l'eau (plus bas) sont un autre consommateur du même événement, indépendant du
    // scénario, d'où un appel séparé plutôt qu'une branche dans `runAutomations`. Isolé dans son propre try :
    // un souci de campagne ne doit pas faire rejouer le scénario déjà démarré (une campagne se rattrape au
    // balayage, un scénario démarré deux fois non).
    /**
     * Autre consommateur du même événement : la qualification d'un lead publicitaire. Hors de
     * `runAutomations`, qui ne sait rien des publicités. Isolée dans son propre `try` : un compteur d'entonnoir
     * en retard se rattrape, un scénario parti deux fois non. Ne voit que les chemins unitaires : les chemins de
     * masse (action en masse, import CSV, MCP) n'émettent jamais `tag_added`, donc ne qualifient personne.
     */
    if (job.event.kind === 'tag_added') {
      try {
        const campagne = await arriveesPubStore.qualifier(job.tenantId, job.event.waId, job.event.tag);
        // eslint-disable-next-line no-console
        if (campagne !== null) console.log(`qualification pub : lead qualifié sur la campagne ${campagne}`);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('qualification pub : échec', messageDe(err));
      }
    }

    if (job.event.kind === 'webhook') {
      try {
        const r = await alimenterCampagnesWebhook(job.tenantId, job.event.webhookId, job.event.waId, webhookFeedDeps);
        // eslint-disable-next-line no-console
        if (r.inscrits > 0 || r.ecartes > 0) console.log(`webhook-feed: ${r.inscrits} inscrit(s), ${r.ecartes} écarté(s), ${r.deja} déjà destinataire(s)`);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('webhook-feed: échec', messageDe(err));
        alert('webhook-feed', `alimentation d'une campagne au fil de l'eau en échec : ${messageDe(err)}`);
      }
    }
    // Groupe = l'espace : une rafale d'automations d'un client ne gèle pas les autres. Les deux options vont
    // ensemble (`groupConcurrency` est un no-op tant que `concurrency` vaut 1).
  }, { concurrency: config.AUTOMATION_EVENT_CONCURRENCY, groupConcurrency: 1 });

  /**
   * L'avance du parcours en attente d'un contact, la même pour la réception de Meta et pour celle de la filière
   * application (un agent IA qui converse est un parcours en attente : essai réel du 2026-10-22).
   */
  const boutonApresParcoursStore = new PgBoutonApresParcours(pool);
  const avanceDesParcours: WorkflowAdvanceDeps = {
    // `true` si un parcours attendait ce contact ET que le fil est à nous (`avanceDuParcours`) : la remise, dans le
    // même job, laisse alors ce message au parcours. `entrant` dit si c'est une réaction : un agent IA en pleine
    // conversation ne répond pas à un emoji (lot 5, J1).
    advance: avanceDuParcours({
      trouverEnAttente: (t, w) => runStore.findWaitingByWaId(t, w),
      peutAgir: (t, w) => fil.peutAgir(t, w),
      // 🔴 Le canal se lit sur l'adresse : « whatsapp » en dur, l'exécuteur écarterait chaque réponse d'un visiteur du site.
      avancer: (t, w, m, bp, entrant) => workflowExecutor.advance(t, w, m, bp, canalDuFil(w), entrant),
      // L'ancien bouton d'un modèle dont le parcours est fini rejoue sa branche (MUTAC, 2026-12-17), par l'entrée des
      // lancements : le gel hors offre et le rayon s'y appliquent comme à tout démarrage.
      boutonApresParcours: creerBoutonApresParcours({
        contexteDuClic: (t, w, cite, bouton, doubleAppuiMs) => boutonApresParcoursStore.contexteDuClic(t, w, cite, bouton, doubleAppuiMs),
        graphePublie: async (t, id) => (await workflowStore.getById(id, t))?.graph ?? null,
        lancer: (demande) => lancements.lancer(demande),
        mesurer: (e) => nodeEventStore.record(e),
        now: () => new Date(),
      }),
    }),
    // Une avance qui échoue atterrit dans le journal des erreurs que l'écran montre : sinon le job finirait en
    // succès, sans rejeu ni trace, et le contact resterait bloqué sur son bloc.
    journaliserEchec: (e) => erreursLivraison.enregistrerEchecAvance(e),
  };

  /**
   * Le ménage des templates de bloc remplacés dans un scénario d'automation (menu « Scénario », lot 5) : un quart d'heure
   * après la mise en ligne, relire, puis supprimer chez Meta par la suppression de l'écran Modèles (garde des campagnes
   * actives), si plus rien ne s'en sert. Construit AVANT l'abonnement à la file : un job peut arriver dès que le worker
   * l'écoute.
   */
  const programmerOubliShopify: ProgrammerOubli = (job, quand) => queue.enqueue(FILE_OUBLI_MODELE, job, { groupId: job.tenantId, startAfter: quand });
  // Les templates écrits depuis un bloc (lot 3) : leur marque, que le ménage relit (lot 5), et leur mise en ligne.
  const modelesDeBlocStore = new PgModelesDeBloc(pool);
  const oubliShopify: DepsOubli = {
    // La marque d'un template de bloc, et « un graphe le nomme-t-il encore ? ».
    blocs: modelesDeBlocStore,
    scenarios: workflowStore,
    supprimerModele: suppressionDesModeles({ meta: metaFactory, repo, indices: indicesDesModeles }),
    programmerOubli: programmerOubliShopify,
  };
  await queue.work(FILE_OUBLI_MODELE, async (data) => { await traiterOubli(oubliShopify, data); });

  /**
   * Les templates écrits depuis un bloc du constructeur (menu « Scénario », lot 3) : au statut que Meta tranche, la ligne
   * se tranche une fois, puis les versions programmées qui nomment ce template tentent leur mise en ligne. Le worker
   * reçoit le statut : il ne relit rien chez Meta (le filet de l'API le fait).
   */
  const miseEnLigneDesScenarios: DepsMiseEnLigne = {
    lignes: modelesDeBlocStore,
    scenarios: workflowStore,
    emails: { emettre: (e) => emetteurEmails.emettre(e) },
    audit: (tenant, actor, action, target, detail) => auditStore.record(tenant, actor, action, target, detail),
    lienScenario: (id) => `${config.APP_URL.trim().replace(/\/+$/, '')}/workflows?open=${id}`,
    // Une version programmée d'une automation qui part : le ménage des templates qu'elle remplace (spec § 5.1).
    menage: { lignes: modelesDeBlocStore, programmerOubli: programmerOubliShopify },
  };

  /**
   * La preuve par UTM d'une vente (plan 2026-10-28, tâche 6b) : 30 minutes après la commande, le parcours client relu chez
   * Shopify ; si sa dernière visite vient de nos liens, la vente devient prouvée. Seule une panne de notre base lève.
   */
  const preuveUtm: DepsPreuveUtm = {
    store: new PgShopifyStore(pool, config.ENCRYPTION_KEY),
    ventes: new PgVentesStore(pool),
    filiere: (t) => comptesApplication.filiereDe(t),
    programmer: (job, quand) => queue.enqueue(FILE_PREUVE_UTM, job, { groupId: job.tenantId, startAfter: quand }),
  };
  await queue.work(FILE_PREUVE_UTM, async (data) => { await traiterPreuveUtm(preuveUtm, data); });

  /**
   * Segments Shopify enrichis, lot 2a : au premier 131026, la suppression d'une fiche née d'un envoi Shopify et jamais
   * écrite (`src/shopify/sans-whatsapp.ts`). Enfilée par les DEUX files qui traitent des accusés (`webhook` et
   * `webhook-status`), faite par la sienne. Les magasins ENTIERS ou par une flèche : leurs méthodes lisent `this`.
   */
  const sansWhatsapp: SansWhatsappSink = { surEchec: (messageId) => queue.enqueue(FILE_SANS_WHATSAPP, { messageId }) };
  const depsSansWhatsapp: DepsSansWhatsapp = {
    ficheASupprimer: (messageId) => recipientStore.ficheNeeDeShopifySansWhatsapp(messageId),
    contacts: contactStore,
    listeDeLAgent,
    audit: (tenant, actor, action, target, detail) => auditStore.record(tenant, actor, action, target, detail),
  };
  await queue.work(FILE_SANS_WHATSAPP, async (data) => { await traiterSansWhatsapp(depsSansWhatsapp, data); });

  /**
   * Le rattrapage des commandes Shopify passées (segments Shopify enrichis, lot 5 ; 24 mois en Pro, lot 7a) : le MÊME câblage que
   * l'API (`cablerReprise`). Le job tient la reprise par un bail et se réenfile à son curseur après deux minutes. Le pool
   * tient la transaction d'une page : les fiches des acheteurs créées, puis leurs commandes rattachées (lot 5b).
   */
  const depsReprise = cablerReprise({
    pool,
    reprises: new PgReprisesStore(pool),
    boutiques: new PgShopifyStore(pool, config.ENCRYPTION_KEY),
    contacts: contactStore,
    enfiler: async (job, quand) => { await queue.enqueue(FILE_REPRISE, job, { groupId: job.tenantId, ...(quand ? { startAfter: quand } : {}) }); },
    // La fenêtre de 24 mois (lot 7a) : le job relit celle de la reprise, l'offre ne sert qu'à l'aperçu et au lancement.
    offre: async (t) => (await offres.offreDe(t)).offre,
  });
  await queue.work(FILE_REPRISE, async (data) => { await traiterReprise(depsReprise, data); });

  /**
   * La lecture des collections des produits achetés (segments Shopify enrichis, lot 6a) : le MÊME câblage que l'API
   * (`cablerCollections`), qui l'enfile à l'ouverture du volet Shopify. Les produits se réservent par lots (bail), le job
   * se réenfile après deux minutes ; les magasins ENTIERS, leurs méthodes lisent `this`.
   */
  const depsCollections = cablerCollections({
    magasin: new PgCollectionsStore(pool),
    boutiques: new PgShopifyStore(pool, config.ENCRYPTION_KEY),
    enfiler: async (job, quand) => { await queue.enqueue(FILE_COLLECTIONS, job, { groupId: job.tenantId, ...(quand ? { startAfter: quand } : {}) }); },
  });
  await queue.work(FILE_COLLECTIONS, async (data) => { await traiterCollections(depsCollections, data); });

  /**
   * La synchronisation des étiquettes des clients Shopify (segments Shopify enrichis, lot 6b) : le MÊME câblage que l'API
   * (`cablerEtiquettes`), qui l'allume et la lance depuis la carte et l'outil. Le job tient la synchronisation par un bail,
   * se réenfile après deux minutes ; la relecture quotidienne part du balayage horaire de Shopify, plus bas. Les magasins
   * ENTIERS, leurs méthodes lisent `this`.
   */
  const depsEtiquettes = cablerEtiquettes({
    magasin: new PgEtiquettesStore(pool),
    boutiques: new PgShopifyStore(pool, config.ENCRYPTION_KEY),
    offre: async (t) => (await offres.offreDe(t)).offre,
    enfiler: async (job, quand) => { await queue.enqueue(FILE_ETIQUETTES, job, { groupId: job.tenantId, ...(quand ? { startAfter: quand } : {}) }); },
  });
  await queue.work(FILE_ETIQUETTES, async (data) => { await traiterEtiquettes(depsEtiquettes, data); });

  /**
   * La synchronisation des segments Klaviyo (intégration Klaviyo, lot B) : le MÊME câblage que l'API
   * (`cablerSynchroKlaviyo`), qui la lance au branchement, au choix des segments et sur « Synchroniser maintenant ». Le
   * job tient la synchronisation par un bail, se réenfile après deux minutes ; la relecture quotidienne part de son
   * balayage horaire, plus bas. Les magasins ENTIERS, leurs méthodes lisent `this`.
   */
  const depsKlaviyo = cablerSynchroKlaviyo({
    pool,
    magasin: new PgKlaviyoStore(pool, contactStore),
    contacts: contactStore,
    http: fetchGet,
    chiffrer: (cle) => encryptSecret(cle, config.ENCRYPTION_KEY),
    dechiffrer: (cleChiffree) => decryptSecret(cleChiffree, config.ENCRYPTION_KEY),
    enfiler: async (job, quand) => { await queue.enqueue(FILE_KLAVIYO, job, { groupId: job.tenantId, ...(quand ? { startAfter: quand } : {}) }); },
  });
  await queue.work(FILE_KLAVIYO, async (data) => { await traiterKlaviyo(depsKlaviyo, data); });

  /**
   * Les écritures dans Google Sheets (intégration Google Sheets) : enfilées au passage d'un parcours (le câblage de
   * l'exécuteur, `src/workflow/wiring.ts`), écrites ici, une Sheet à la fois ; un report se réenfile à son heure.
   */
  const depsSheets = cablerTravailSheets({
    pool, offres, config,
    reenfiler: async (travail, quand) => { await queue.enqueue(FILE_GOOGLE_SHEETS, travail, { groupId: travail.tenantId, startAfter: quand }); },
  });
  await queue.work(FILE_GOOGLE_SHEETS, async (data) => { await traiterTravailSheets(depsSheets, data); });

  /**
   * La finalisation d'un branchement WooCommerce (lot 1, 2026-12-05), enfilée par le retour de WooCommerce
   * (`POST /woocommerce/autorisation`) : les clés éprouvées contre l'adresse du jeton, la boutique branchée, nos webhooks,
   * l'e-mail de sécurité. Une panne de la boutique lève : pg-boss rejoue le job. Le magasin passe ENTIER (ses méthodes
   * lisent `this`).
   */
  const wooStore = new PgWooStore(pool, config.ENCRYPTION_KEY);
  await queue.work(FILE_WOO_BRANCHEMENT, async (data) => {
    const job = jobBranchementWoo.safeParse(data);
    if (!job.success) {
      journaliser('warn', 'woocommerce_job_illisible', {});
      return;
    }
    await finaliserBranchement({
      store: wooStore,
      sonder: (adresse) => sonderBoutique(adresse),
      lireReglages: (adresse, cles) => lireReglages(adresse, cles),
      listerNosWebhooks: (adresse, cles, url) => listerNosWebhooks(adresse, cles, url),
      creerWebhook: (adresse, cles, w) => creerWebhook(adresse, cles, w),
      reactiverWebhook: (adresse, cles, id) => reactiverWebhook(adresse, cles, id),
      envoyerEmail: envoisResend ? async (tenantId, message) => envoisResend.produit(message, await adresses.signature(tenantId)) : null,
      baseApi: adresses.racinePublique,
      nomDuProduit: adresses.nomDuProduit,
    }, job.data);
  });

  /**
   * Le rattrapage des commandes WooCommerce passées (lot 3) : le MÊME câblage que l'API (`cablerRepriseWoo`), le moteur du
   * rattrapage Shopify par l'adaptateur WooCommerce. Le job tient la reprise par un bail et se réenfile à son curseur.
   */
  const depsRepriseWoo = cablerRepriseWoo({
    pool,
    reprises: new PgReprisesStore(pool),
    boutiques: new PgShopifyStore(pool, config.ENCRYPTION_KEY),
    contacts: contactStore,
    woo: wooStore,
    enfiler: async (job, quand) => { await queue.enqueue(FILE_REPRISE_WOO, job, { groupId: job.tenantId, ...(quand ? { startAfter: quand } : {}) }); },
    offre: async (t) => (await offres.offreDe(t)).offre,
  });
  await queue.work(FILE_REPRISE_WOO, async (data) => { await traiterRepriseWoo(depsRepriseWoo, data); });

  /**
   * L'issue d'un événement envoyé à l'agent de Meta, relue 20 s après, et une relance sur une panne passagère de Meta
   * (`src/mba/issue-evenement.ts`). Le socle programme la lecture ; seule une panne de notre base AVANT le renvoi lève.
   */
  await queue.work(FILE_ISSUE_EVENEMENT, async (data) => { await traiterIssueEvenement(issueEvenement, data); });

  /**
   * 🔴 Le STOP reçu (`src/mba/retrait-stop.ts`), le même sur les deux files de réception : la fiche passe `opted_out`
   * (la source `whatsapp_stop` le distingue d’un refus posé à la main ; le wamid suit jusqu’au signal, un STOP
   * redélivré garde le même `em_event_id`), puis le contact sort de la liste de l’agent de Meta 2 minutes après, le temps
   * que l’agent confirme. Sans lui, un contact qui répond STOP resterait `opted_in` et recevrait la campagne suivante.
   */
  const optOutEntrant = creerOptOutEntrant({
    desabonner: (tenant, waId, messageId) => contactStore.setOptInByWaId(tenant, waId, 'opted_out', 'personne', SOURCE_STOP_WHATSAPP, messageId),
    liste: listeDeLAgent,
    programmer: (job, quand) => queue.enqueue(FILE_RETRAIT_STOP, job, { groupId: job.tenantId, startAfter: quand }),
    now: () => Date.now(),
  });
  await queue.work(FILE_RETRAIT_STOP, async (data) => { await traiterRetraitStop(listeDeLAgent, data); });

  /**
   * LA POUSSEE D'UN SEGMENT EN AUDIENCE PERSONNALISEE META (lot 1 du plan des audiences depuis un segment) : un job
   * pousse un paquet de 10 000 empreintes et se reenfile tant que le segment n'est pas epuise.
   *
   * Monte INCONDITIONNELLEMENT, meme sans `META_ADS_CONFIG_ID` : un job sans travailleur resterait en attente sans que
   * rien ne le dise, alors qu'ici il se termine proprement (sans connexion publicitaire, le refus est definitif et
   * l'audience porte sa cause).
   */
  const audiencesPub = new PgAudiencesPubStore(pool);
  await queue.work(FILE_AUDIENCE_PUSH, creerTravailAudience({
    lire: (id) => audiencesPub.lire(id),
    numerosApres: (tenant, filtres, curseur, limite) => audiencesPub.numerosApres(tenant, filtres, curseur, limite),
    avancer: (id, v) => audiencesPub.avancer(id, v),
    terminer: (id) => audiencesPub.terminer(id),
    noterEchec: (id, raison) => audiencesPub.noterEchec(id, raison),
    pousser: (tenant, audienceId, empreintes) => connexionPub.avecJeton(tenant, (appelerMeta) =>
      appelerMeta((jeton) => clientCreationPubs.ajouterEmpreintes(audienceId, jeton, empreintes))),
    enfiler: (job) => queue.enqueue(FILE_AUDIENCE_PUSH, job),
  }));

  /**
   * L'ENTRETIEN DES AUDIENCES META (lot 2) : toutes les heures, le passage retire les desabonnes des audiences dues,
   * les rouvre et reenfile leur poussee ; il reprend aussi les passages restes en route. La CADENCE du balayage n'est
   * pas la frequence d'entretien d'une audience : celle-ci est bornee par `AGE_ENTRETIEN_MINUTES` (20 h), parce que
   * Meta annonce jusqu'a 24 h pour appliquer un changement de membres.
   */
  const entretenirAudiences = creerEntretienAudiences({
    aEntretenir: (age, limite) => audiencesPub.aEntretenir(age, limite),
    aReprendre: (age, limite) => audiencesPub.aReprendre(age, limite),
    sortantsDuSegment: (tenant, limite) => audiencesPub.sortantsDuSegment(tenant, limite),
    rouvrir: (id) => audiencesPub.rouvrir(id),
    noterErreurEntretien: (id, raison) => audiencesPub.noterErreurEntretien(id, raison),
    retirer: (tenant, audienceId, empreintes) => connexionPub.avecJeton(tenant, (appelerMeta) =>
      appelerMeta((jeton) => clientCreationPubs.retirerEmpreintes(audienceId, jeton, empreintes))),
    enfiler: (job) => queue.enqueue(FILE_AUDIENCE_PUSH, job),
  });
  taches.programmer('audiences-entretien', 60 * 60_000, async () => {
    const bilan = await entretenirAudiences();
    // eslint-disable-next-line no-console
    if (bilan.entretenues + bilan.reprises + bilan.echecs > 0) {
      console.log(`audiences-entretien: ${bilan.entretenues} entretenue(s), ${bilan.reprises} reprise(s), ${bilan.retires} retrait(s), ${bilan.echecs} echec(s)`);
    }
    return bilan.entretenues + bilan.reprises;
  }, { enEchec: echecDeBalayage('audiences-entretien', 'sweeper:audiences-entretien') });

  /**
   * 🔴 LA PORTE D'UNE FREE PLEINE (décision de Julien du 2026-10-25, `src/webhooks/espace-plein.ts`), sur les deux files
   * qui enregistrent des entrants : `webhook` (Meta) et `application-entrant`. Le compte est celui du magasin des contacts
   * (la limite de l'offre, toutes les fiches actives) ; l'alerte part par les e-mails du produit, une par jour.
   */
  const espacesPleins: EspacesPleins = {
    // Le gel d'abord (comptes à plusieurs numéros) : un espace gelé ne prend aucun inconnu, et n'efface aucun ancien contact.
    refuses: creerRefusDesEntrants({
      gel: gelNumeros,
      sansFiche: (t, waIds) => contactStore.sansFicheActive(t, waIds),
      plein: (t, waIds) => contactStore.inconnusRefuses(t, waIds),
    }),
    // Au principal du compte : la limite de contacts est la sienne, et l'alerte ne part qu'une fois par jour pour le compte.
    prevenir: pourLeCompte(offres, creerAlerteEspacePlein({
      emettre: (e) => emetteurEmails.emettre(e),
      fuseau: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
      offre: async (t) => (await offres.offreDe(t)).offre,
      pageOffre: `${config.APP_URL.trim().replace(/\/+$/, '')}/offre`,
      pageSupport: `${config.APP_URL.trim().replace(/\/+$/, '')}/support`,
      alerterEquipe: async (texte) => { alert(`contacts-entreprise:${texte}`, texte); },
      // Un Business plein se voit proposer le pack de contacts, quand il est en vente (2026-11-26).
      packsEnVente: packsContactsEnVente(),
    })),
  };

  // Un message déjà dans une conversation de l'espace : la filière application et les échos de la coexistence.
  const dejaRecuDansLEspace = creerDejaRecu(pool);

  /**
   * Où se range un formulaire rempli, pour les deux réceptions (WhatsApp et le chat du site). Acteur `null` du journal : c'est le
   * contact lui-même qui a coché. Aucun humain de l'équipe n'a agi, et le journal doit le dire plutôt que d'attribuer le geste à
   * personne en silence.
   */
  const formulairesRemplis: FlowMappingDeps = {
    lookup: flowStore, writer: contactStore, audit: (tenant, actor, action, target, detail) => auditStore.record(tenant, actor, action, target, detail),
    // Le bloc Formulaire en attente range ce qu'il cite (2026-11-10) : le même graphe que l'exécuteur, la même écriture.
    parcours: creerRangementParLesParcours({
      trouverEnAttente: (t, w) => runStore.findWaitingByWaId(t, w),
      graphe: async (t, id) => (await workflowStore.getById(id, t))?.graph ?? null,
      ecrire: (t, w, cle, valeur) => ecrituresDeFiche.setField(t, w, cle, valeur),
    }),
  };

  // L'e-mail d'une coexistence coupée par Meta : l'étape `coupuresCoexistence` et le balayage `coexistence-coupee-email`.
  const avisDeCoupure: AvisDeCoupure = {
    emettre: (e) => emetteurEmails.emettre(e), pageNumero: `${config.APP_URL.trim().replace(/\/+$/, '')}/connecter-whatsapp`,
  };

  await queue.work('webhook', async (data) => {
    await handleWebhookJob(data, {
      store: eventStore,
      delivery: recipientStore,
      /**
       * Le statut d'un modèle tranché par Meta (lot 13, domaine 3, livraison C) : `template.status_changed`, par la MÊME
       * distribution que les signaux (`depsDistributionEspace`), vers l'espace qui porte le compte WhatsApp.
       */
      statutsModeles: {
        espaceDuCompte: (waba) => repo.espaceDuCompteWhatsapp(waba),
        distribuer: async (t, ev) => { await distribuerEvenementEspace(depsDistributionEspace, t, ev); },
        // Les templates de bloc du constructeur (lot 3), dans leur capture. L'assistant Shopify, retiré par le lot 5 du
        // menu « Scénario », n'y est plus.
        surStatut: surStatutDesModeles([
          { nom: 'bloc', traiter: (t, s) => trancherModeleDeBloc(miseEnLigneDesScenarios, t, s) },
        ]),
      },
      /**
       * Les deux files qui voient des statuts reçoivent la remise du fil, celle-ci et `webhook-status` : un
       * accusé arrive par l'une ou l'autre selon le découpage des lots par Meta, qui ne nous appartient pas.
       */
      remiseMba: fil.remettreSurAccuse,
      // Sur les deux files qui voient des accusés, même raison : le tarif est la seule source de « Meta ne
      // facture pas ce message ».
      tarifsMeta: tarifsMetaStore,
      // Sur les deux files qui voient des accusés, comme le tarif : un échec arrive par l'une ou par l'autre.
      echecsLibres: echecsMessages,
      // Le Crédit WhatsApp sur les deux files aussi : la gratuité et l'échec d'un message arrivent par l'une ou l'autre.
      ajustementCredit: ajustementCreditWhatsapp,
      // Les signaux d'accusé sur les deux files aussi ; la réponse, elle, n'arrive que par celle-ci.
      signauxAccuse: puitsSignaux.accuse,
      signalReponse: puitsSignaux.reponse,
      /**
       * Sur cette file seulement : un message entrant n'arrive jamais par `webhook-status`, où le receveur ne
       * route que les lots d'accusés purs.
       */
      remiseMbaEntrant: {
        remettre: fil.remettreSiPersonneNeSuit,
      },
      inbox: inboxStore,
      // Les entrants d'un numéro délié sont écartés avant tout, sur cette file seulement (celle des accusés n'en
      // reçoit jamais, et les accusés sont gardés). Sans cache : une lecture par clé primaire par lot, et
      // « Relier » prend effet au message suivant.
      numerosDelies: (ids) => numeroDelieStore.numerosDelies(ids),
      // Juste après : le message d'un inconnu à une Free pleine, écarté de la même façon, son STOP seul retenu.
      espacesPleins,
      // L'arrivée publicitaire (`ctwa_clid` compris) : un message entrant n'arrive que par cette file.
      arriveesPub: {
        enregistrer: (t, w, a) => arriveesPubStore.enregistrer(t, w, a),
      },
      /**
       * Où va ce lead, sur cette file seulement (comme l'arrivée qu'il annote). Les deux moitiés vont ensemble,
       * et le type l'impose (`WebhookJobDeps`) : écrire l'arrivée sans router le lead enverrait chaque lead dans
       * les automations ordinaires, y compris ceux d'une pub qui les confie à l'agent de Meta.
       */
      routagePub: {
        campagneConnue: (t, adId) => publicites.campagneConnue(t, adId),
        resoudreChezMeta: async (t, adId) => {
          // Sans connexion publicitaire, rien à demander (pas de jeton, un appel anonyme serait refusé) : la
          // campagne reste inconnue, donc le chemin ordinaire.
          const resultat = await connexionPub.siConnecte(t, (appelerMeta) =>
            appelerMeta((jeton) => clientPubs.campagneDeLaPub(adId, jeton)));
          if (!resultat.connecte) return null;
          const campagneId = resultat.valeur;
          // On ne mémorise que les succès : écrire un échec figerait une panne réseau en verdict permanent pour tous
          // les leads suivants de la même publicité.
          if (campagneId !== null) await publicites.memoriserPub(t, adId, campagneId);
          return campagneId;
        },
        publiciteDeLaCampagne: (t, campagneId) => publicites.pubDeLaCampagne(t, campagneId),
        offres,
        contactBloque: (t, waId) => contactStore.isBlockedByWaId(t, waId),
        // La même lecture que l'exécuteur de scénario et que l'agent, sur le même dépôt.
        estDesabonne: (t, waId) => contactStore.estDesabonneParWaId(t, waId),
        // Le contact quitte la liste de l'agent (un seul rejeu), puis `app_workflow` ; jamais sur un fil qu'un
        // opérateur tient : c'est le client qui déclenche, pas l'équipe (`saufOperateur`).
        reprendreLeFil: (t, waId) => fil.reprendrePourLApp(t, waId, { saufOperateur: true }),
        // Filet du fil pris pour rien : on prend le fil avant de savoir si l'automation démarre ; si elle ne démarre
        // pas, ce geste le rend, avec ses gardes (agent éteint, parcours en attente, opérateur). `rouverte: false` :
        // le routage vient de reprendre le fil pour le scénario, l'équipe ne le tient donc pas, aucune demande à ouvrir.
        // Le dernier lead : le parcours du répondeur IA, s'il démarre ici, naît en l'ayant reçu (l'avance du même job
        // ne le lui renvoie pas). Jamais redélivré : le routage écarte déjà ce que Meta redélivre.
        rendreLeFil: (t, waId, contenu, dernierLead) => fil.remettreSiPersonneNeSuit(t, waId, contenu, { rouverte: false, messageDeclencheur: dernierLead }),
        noterIssue: (t, messageId, v) => arriveesPubStore.noterIssue(t, messageId, v),
      },
      flowMapping: formulairesRemplis,
      workflowAdvance: avanceDesParcours,
      // Auto-création de fiche depuis l'inbound (par numéro ou BSUID) : les clients qui écrivent sans partager
      // leur numéro atterrissent dans le CRM. Le résultat ('created') signale le 1er message d'un contact inconnu,
      // pour le déclencheur `new_contact` : ne pas le jeter.
      inboundContactUpsert: async (tenant, m) => {
        const issue = await contactStore.upsertFromInbound(tenant, m.waId, m.profileName);
        // L'origine publicitaire, posée sur la fiche au passage : Meta ne l'envoie que sur le premier message après
        // le clic. Isolé dans son propre try : une fiche créée vaut mieux qu'une fiche perdue pour un champ.
        if (m.referral) {
          try {
            await ensureFieldByKey(fieldStore, tenant, CTWA_AD_ID_FIELD_KEY, CTWA_AD_ID_FIELD_LABEL, 'text');
            await ensureFieldByKey(fieldStore, tenant, CTWA_AD_TITLE_FIELD_KEY, CTWA_AD_TITLE_FIELD_LABEL, 'text');
            await contactStore.mergeFieldsByPhone(tenant, m.waId, {
              [CTWA_AD_ID_FIELD_KEY]: m.referral.adId,
              ...(m.referral.titre ? { [CTWA_AD_TITLE_FIELD_KEY]: m.referral.titre } : {}),
            });
          } catch (err) {
            // eslint-disable-next-line no-console
            console.error('origine publicitaire non posée sur la fiche:', messageDe(err));
          }
        }
        return issue;
      },
      // Ce que Meta dit du détenteur à travers le `field` d'un entrant : un `standby` rend le fil à l'agent de Meta.
      detenteur: fil,
      /**
       * Un `standby` d'un contact absent de la liste de l'agent de Meta est pour nous : réécrit en `messages` avant
       * tout le reste (`src/webhooks/standby-hors-liste.ts`). La liste, et les réglages de l'espace sans cache.
       */
      listeALArrivee: {
        // Le mode de l'espace dit si un `standby` d'un contact hors liste est pour nous (RC6, `standbyPourNous`) : dans
        // les quatre modes, oui, et c'est la remise qui le donne ensuite au répondeur du mode.
        standbyPourNous: async (t) => standbyPourNous(modeEffectif(await settingsStore.get(t))),
        presents: (t, waIds) => listeDeLAgent.presents(t, waIds),
      },
      /**
       * Ce que le marchand tape dans son application WhatsApp Business (coexistence, `src/webhooks/echos-coexistence.ts`) :
       * un message sortant `humain`, puis le fil à l'équipe. La porte d'un espace plein et la fiche sont celles des entrants.
       */
      echosCoexistence: {
        dejaRecu: dejaRecuDansLEspace,
        espacesPleins,
        ficheDuDestinataire: (t, w) => contactStore.upsertFromInbound(t, w, null),
        inbox: inboxStore,
        reprendreLaMain: (t, w, par) => fil.reprendreLaMain(t, w, par),
        prevenirApplication: envoyerReponseTelephone,
      },
      /**
       * Meta coupe la coexistence d'un numéro (`account_update`, `src/webhooks/coupures-coexistence.ts`) : le numéro délié et
       * marqué coupé, ses campagnes en pause, les administrateurs prévenus une fois par coupure (`direLaCoupure`). Le compte
       * nomme l'espace, comme pour les statuts de modèles.
       */
      coupuresCoexistence: {
        espaceDuCompte: (waba) => repo.espaceDuCompteWhatsapp(waba),
        couperCoexistence: (t, raison) => numeroDelieStore.couperCoexistence(t, raison),
        leverCoupure: (t) => numeroDelieStore.leverCoupure(t),
        prevenir: async (t, coupure, raison) => { await direLaCoupure(avisDeCoupure, t, coupure, raison); },
        finiChezMeta: (comptes) => marquerFiniChezMeta({ finis: finisChezMeta, verrous: verrousCourts }, comptes),
      },
      // Bascules de contrôle et messages de l'agent de Meta.
      handover: {
        // Une passation NEUVE de l'agent de Meta prévient aussi les admins par e-mail (lot 7) ; un `control_passed`
        // redélivré, non.
        marquerEscalade: async (t, w) => {
          if (await fil.agentDeMetaPasseLaMain(t, w)) await prevenirEquipe(t, w);
        },
        // `origine: 'mba'` et pas `'ia'` : les deux valeurs restent distinctes en base pour dire laquelle a parlé ;
        // le regroupement en un thème « IA » se fait à l'affichage (`THEME_DE_ORIGINE`).
        recordAgentMessage: (t, w, body, messageId) =>
          inboxStore.recordOutboundByWaId(t, w, { body, messageId, type: 'mba', origine: 'mba' }),
      },
      // Automations : un message entrant peut démarrer un scénario (mot-clé, 1er message d'un nouveau contact).
      // `isNewContact` est injecté par le handler. La garde de contrôle du fil est celle de l'executor.
      triggers: {
        // `opts` vient de l'appelant, jamais d'un littéral posé ici : c'est le routage publicitaire qui décide
        // « seule celle-là ». En dur, un lead de publicité redeviendrait ramassable par n'importe quel mot-clé, sans
        // qu'aucun type ne bouge.
        run: (tenant, ev, opts) => runAutomations(tenant, ev, automationRunnerDeps, opts),
      },
      // Jetons de test d'un scénario : le testeur envoie le mot de son lien wa.me / QR depuis son téléphone, et
      // ouvre ainsi lui-même la fenêtre 24 h.
      testTokens: {
        findByTestToken: async (token) => {
          const wf = await workflowStore.findByTestToken(token);
          return wf ? { workflowId: wf.id, tenantId: wf.tenantId } : null;
        },
        // Un testeur qui relance son lien repart du début : le parcours resté en attente est clos, sinon il resterait
        // orphelin (l'avance ne retrouve qu'un run à la fois par contact). Le type `lien_de_test` joue le BROUILLON
        // et le fige (seul type à le faire), reprend le fil quel que soit son détenteur (sinon l'agent de Meta
        // répondrait au testeur à la place du scénario), et démarre au bloc que le jeton désigne, casse tolérée : tout
        // est dans la table des lancements. Un scénario inconnu rend `false`, comme avant.
        startTestRun: async (tenant, workflowId, waId, nodeId) =>
          (await lancements.lancer({ type: 'lien_de_test', tenantId: tenant, workflowId, waId, blocDuJeton: nodeId })) ?? false,
        // Le jeton arrivé à l'agent de Meta : sa phrase prévue, son tour fini, puis le test (`src/mba/lien-de-test.ts`).
        apresLAgent: creerApresLAgent({
          numero: (t) => repo.getTenantPhoneNumberId(t),
          envoyer: async (t, pn, to, event) => (await metaFactory.mbaClientForTenant(t)).agentEvent(pn, to, event, AbortSignal.timeout(10_000)),
          dernierMessageDeLAgent: (t, w) => inboxStore.dernierMessageDeLAgent(t, w),
          attendre: (ms) => new Promise((r) => setTimeout(r, ms)),
          maintenant: () => Date.now(),
          // eslint-disable-next-line no-console
          journal: (ligne) => console.log(ligne),
        }),
      },
      // Le visiteur du Live Chat qui continue ici : réuni à son numéro, puis la question du scénario reposée.
      suitesDuSite: {
        suites: suitesDuSite, fil, runs: runStore,
        graphePublie: async (t, id) => (await workflowStore.getById(id, t))?.graph ?? null,
        lancer: (d) => lancements.lancer(d),
      },
      // Mesure par bloc : les accusés Meta (délivré / lu / échec) retrouvent ici le bloc qui a envoyé le message.
      // Un identifiant hors scénario ne crée rien.
      nodeEvents: nodeEventStore,
      // Lot 5 : un accusé d’échec du premier message d’un parcours d’événement clôt ce parcours (le magasin entier).
      parcoursSurEchec: runStore,
      // La sortie « En cas d'échec » des templates de scénario : l'accusé fait repartir le parcours qui l'attend.
      livraisonTemplates,
      // Segments Shopify, lot 2a : un 131026 enfile la suppression d'une fiche née d'un envoi Shopify, jamais écrite.
      sansWhatsapp,
      // 🔴 Opt-out par mot-clé sur WhatsApp (STOP, désabonner...) : `optOutEntrant`, plus haut.
      inboundOptOut: optOutEntrant,
      /**
       * Répartition d'une réponse de campagne (`campaigns.assignation`). Le tour de rôle se joue à l'arrivée de
       * la réponse, pas au lancement : répartir d'avance attribuerait des conversations qui n'existeront jamais.
       * La règle vit dans `src/inbox/assignation-campagne.ts`, éprouvée sans base.
       */
      inboundAssignation: (tenant, waId) => assignerReponse(tenant, waId, {
        campagneDeLaReponse: (t, w) => repo.campagneAssignanteDuContact(t, w),
        membres: (t) => inboxStore.membresAffectables(t),
        prendreUnRang: (t, campaignId) => repo.prendreUnRangDeTourDeRole(t, campaignId),
        assigner: (t, w, userId, cause) => inboxStore.assignerSiLibre(t, w, userId, cause),
        /**
         * Ce qui rend « la conversation arrive dans l'Inbox » vrai : l'agent de Meta, répondeur primaire du
         * numéro, répondrait sinon avant que l'équipe ne voie quoi que ce soit. Le fil va à l'équipe (`app_human`) :
         * ni l'agent, ni une automation ne répondent, et la remise « personne ne suit » du même job le respecte.
         */
        prendreLeFil: fil.prendrePourLEquipe,
      }),
      /**
       * L'arrivée par un widget WhatsApp : l'étiquette de source, puis le devenir du widget, dont seul 'scenario'
       * agit (`src/widgets/arrivee.ts`). 🔴 `automationRunnerDeps`, l'objet MÊME des automations ci-dessus et pas une
       * copie : le scénario d'un widget démarre avec leurs gardes (contact bloqué, anti-rebond et plafond de
       * l'instance, garde du fil) et leur `startWorkflow` de démarrage unitaire. L'étiquette de source passe par la pose
       * du socle (`etiquettes`), la même que l'agent et le bloc de scénario. Lu par `tests/widget-devenir.test.ts`.
       */
      inboundWidget: arriveeParWidget(pool, { etiquettes, runner: automationRunnerDeps }),
    });
    // Concurrence des entrants : les deux options vont ensemble. `concurrency` seul remettrait le désordre entre
    // deux messages d'un même contact ; `groupConcurrency` seul serait un no-op. Le groupe est le couple numéro +
    // contact, posé à l'enfilement par le receveur (`cleDeContact`). Garantie locale au process : avec un second
    // worker, deux jobs du même contact pourraient repartir en parallèle.
  }, { concurrency: config.WEBHOOK_CONCURRENCY, groupConcurrency: 1 });

  // 🔴 Même résolveur de clé par espace que dans l'API (`clesGateway`, construit par le socle) : les tours des
  // vrais clients (l'essentiel de la dépense) passent ici, et le câbler d'un seul côté laisserait la production
  // dans le pot commun.
  const gatewayAgent = config.AI_GATEWAY_API_KEY
    ? new GatewayChatClient(config.AI_GATEWAY_API_KEY, undefined, async (tenant) => (await clesGateway.lire(tenant))?.cle ?? null)
    : null;

  const aidesConnexion = new PgAidesConnexion(pool);
  const espaceAide = espaceAideDe(config.ESPACE_AIDE_WHATSAPP);
  // Par Meta, ou par l'application WhatsApp Business : relu juste avant chaque envoi d'aide.
  const numeroRelie = async (t: string) => numeroConnecteDe(await phoneStatusStore.getPhoneNumber(t)) !== null
    || (await comptesApplication.parEspace(t))?.statut === 'relie';
  // Ce que l'espace d'aide fait d'une réponse avant son agent (2026-12-23, `src/application/aide-reponse.ts`).
  const aideEnReponse = espaceAide === null ? null : creerAideEnReponse({
    espace: espaceAide,
    aides: aidesConnexion,
    numeroRelie,
    finiChezMeta: (t) => finisChezMeta.depuis(t),
    ecrireChamps: (t, waId, champs) => contactStore.mergeFieldsByPhone(t, waId, champs),
    lireCapture: gatewayAgent === null || config.AGENT_VISION_MODEL === '' ? null : (t, m) => lireCapture({
      telecharger: telechargerCapture,
      completer: (p) => gatewayAgent.completer(p),
      modele: config.AGENT_VISION_MODEL,
      ranger: (t2, id, texte, modele) => inboxStore.ecrireLectureImage(t2, id, texte, modele),
      facturation: {
        acces: (t2) => accesCreditIa.acces(t2),
        commissionPour: commissionDeLEspace,
        tauxEurParDollar: config.EUR_PER_USD,
        debiter: async (t2, montant, note) => { await credits.debiter(t2, montant, { note }); },
      },
    }, t, m),
  });

  /**
   * Les messages de la filière application (2026-10-22), versés par le service de connexions : la même ingestion que
   * les entrants de Meta (fiche, STOP, écriture, détenteur), la même avance du parcours en attente, puis la même remise
   * à l'agent IA. Ni publicités, ni Flows, ni déclencheurs d'automations, ni agent de Meta (`src/application/entrant.ts`). Groupe = l'espace, posé à
   * l'enfilement : un seul job à la fois par espace, donc « déjà reçu » ne se dispute pas entre deux jobs.
   */
  await queue.work('application-entrant', async (data) => {
    const job = lireJobEntrant(data);
    if (!job) {
      // eslint-disable-next-line no-console
      console.error('application-entrant: payload inexploitable, ignoré');
      return;
    }
    await traiterEntrantApplication(job, {
      dejaRecu: dejaRecuDansLEspace,
      // La même porte que la file `webhook` : l'inconnu d'une Free pleine n'entre pas, son STOP seul est retenu.
      espacesPleins,
      inbox: inboxStore,
      entrants: {
        upsertContact: (tenant, m) => contactStore.upsertFromInbound(tenant, m.waId, m.profileName),
        // 🔴 Le STOP, comme sur la file `webhook` : la même fonction (`optOutEntrant`).
        optOut: optOutEntrant,
        signalReponse: puitsSignaux.reponse,
        detenteur: fil,
      },
      remise: { remettre: fil.remettreSiPersonneNeSuit },
      avance: avanceDesParcours,
      filiere: (t) => comptesApplication.filiereDe(t),
      aide: aideEnReponse,
      priseDeMain: fil.prisEnEcrivant,
    });
  }, { concurrency: config.WEBHOOK_CONCURRENCY, groupConcurrency: 1 });

  /**
   * Les messages écrits sur un site, dans le panneau du chat (`src/chat-site/entrant.ts`) : la même porte d'un espace plein, la
   * même ingestion, les mêmes automations, la même avance et la même remise que WhatsApp. Groupe = le visiteur.
   */
  const entrantsDuSite = depsEntrantDuSite(pool, {
    dejaRecu: dejaRecuDansLEspace,
    espacesPleins,
    suivie: (t, v) => suitesDuSite.suivie(t, v),
    inbox: inboxStore,
    entrants: {
      upsertContact: (tenant, m) => contactStore.upsertFromInbound(tenant, m.waId, m.profileName),
      optOut: optOutEntrant,
      detenteur: fil,
    },
    parcoursEnAttente: async (t, w) => (await runStore.findWaitingByWaId(t, w)) !== null,
    formulaires: formulairesRemplis,
    avance: avanceDesParcours,
    remise: { remettre: (...entrant) => fil.remettreSiPersonneNeSuit(...entrant) },
    etiquettes,
    runner: automationRunnerDeps,
  });
  await queue.work(FILE_ENTRANT_SITE, async (data) => {
    const job = lireJobEntrantDuSite(data);
    if (!job) { journaliser('error', 'chat_site_entrant_illisible', {}); return; }
    await traiterEntrantDuSite(job, entrantsDuSite);
  }, { concurrency: config.CHAT_SITE_CONCURRENCY, groupConcurrency: 1 });

  /**
   * Les premiers messages de la filière application (plan 2026-10-23, tâche 2) : chacun part à son créneau, réclamé avant
   * d'être envoyé, STOP, blocage, compte et gel relus (`src/application/premier-message.ts`). Groupe = l'espace : un seul
   * envoi à la fois par numéro, deux espaces en parallèle.
   */
  const premiersMessages = new PgPremiersMessages(pool);
  // Les demandes d'inscription par e-mail (lot identité B, migration 0279) : gardées, relancées, puis effacées par la rétention.
  const inscriptionsSansSuite = new PgInscriptionsSansSuite(pool);
  // L'issue finale d'un message Shopify (tâche 5) : sur l'événement ou le panier qui l'a mis en file.
  const issuesShopify = noterIssueShopify(new PgShopifyStore(pool, config.ENCRYPTION_KEY));
  await queue.work(FILE_PREMIER_MESSAGE, async (data) => {
    const job = jobPremierSchema.safeParse(data);
    if (!job.success) {
      // eslint-disable-next-line no-console
      console.error('application-premier-message: payload inexploitable, ignoré');
      return;
    }
    await traiterPremierMessage({
      premiers: premiersMessages,
      comptes: comptesApplication,
      client: clientApplication,
      contacts: contactStore,
      inbox: inboxStore,
      prevenirDuGel: avisDeGel((e) => emetteurEmails.emettre(e)),
      enfiler: enfileurPremier(queue),
      // Shopify inscrit l'issue de ses messages ; Claude, l'API et la réponse n'en gardent aucune.
      noterIssue: issuesShopify,
    }, job.data);
  }, { concurrency: 2, groupConcurrency: 1 });

  /**
   * File des accusés de livraison : le receveur y aiguille tout payload qui ne contient que des `statuses`.
   * Une campagne en produit trois par destinataire : sur une file unique, cette rafale passerait devant la
   * réponse d'un vrai client. Même fonction de traitement, avec les seules dépendances de livraison.
   *
   * L'ordre relatif entre un accusé et un entrant n'est plus garanti : ils touchent des lignes différentes,
   * aucun invariant n'en dépend. Deux accusés d'un même contact ne tournent jamais ensemble : la concurrence est
   * plafonnée à un job par GROUPE, et le groupe est le contact (`cleDeContact`, posé par les deux receveurs). Ce
   * n'est PAS une garantie d'ordre : un accusé rejoué après un échec, ou un paquet sans groupe (plusieurs contacts),
   * passe après ses suivants. Ce qui rend l'ordre indifférent, c'est que les statuts ne reculent pas (le `where` par
   * rang de `updateDeliveryByMessageId`).
   */
  await queue.work('webhook-status', async (data) => {
    // Trois dépendances nommées : ce qui est absent l'est volontairement (aucune conversation, aucune
    // automation, aucun scénario ne se déclenche sur un accusé).
    await handleWebhookJob(data, { store: eventStore, delivery: recipientStore, nodeEvents: nodeEventStore, parcoursSurEchec: runStore, livraisonTemplates, sansWhatsapp, remiseMba: fil.remettreSurAccuse, tarifsMeta: tarifsMetaStore, echecsLibres: echecsMessages, signauxAccuse: puitsSignaux.accuse, ajustementCredit: ajustementCreditWhatsapp });
  }, { concurrency: config.WEBHOOK_STATUS_CONCURRENCY, groupConcurrency: 1 });

  // File campaign-run. DRY_RUN=true : sender de démo (aucun appel Meta). Sinon : token résolu par tenant,
  // avec intercepteur d'auth (un token révoqué invalide le WABA au lieu de brûler des appels).
  const dryRunSender = new DryRunSender();
  // Le numéro est celui que le run a résolu, pas `campaign.phoneNumberId` : une campagne RCS a la colonne
  // vide, et son repli WhatsApp part du numéro de l'espace.
  const senderFor = async (campaign: Campaign, phoneNumberId: string): Promise<MessageSender> =>
    dryRun ? dryRunSender : metaFactory.senderForTenant(campaign.tenantId, phoneNumberId);

  // Drapeau d'arrêt, levé par SIGTERM et lu par le moteur à chaque destinataire : le run s'arrête entre deux
  // envois, rend son verrou et laisse la campagne `running` ; le balayage de reprise la relance au redémarrage.
  let arretDemande = false;

  // Concurrence de la file de campagnes : plusieurs runs en parallèle, mais un seul par espace
  // (`localGroupConcurrency: 1`, groupe = tenant posé à l'enfilement). Deux campagnes d'un même client
  // restent sérialisées : elles partagent un seul numéro, donc un seul budget d'envoi. Sûr seulement grâce au
  // frein par numéro : sans lui, deux runs doubleraient le débit réel du numéro, que Meta observe et sanctionne.
  await queue.work('campaign-run', async (data) => {
    await campaignRunJob(data, {
      // Le dépôt porte aussi deux gardes que les tests laissent absentes : 🔴 la revalidation de l'appartenance
      // du numéro juste avant d'envoyer (défense contre une réaffectation), et le numéro de l'espace pour un étage
      // WhatsApp de repli sur une campagne qui n'en porte pas (RCS), le premier par `created_at`.
      repo,
      senderFor,
      recipients: recipientStore,
      campaigns: new PgCampaignStore(pool),
      // La note de qualité du numéro, lue une fois par process et non par destinataire (elle commande une mise
      // en pause ; la colonne n'est rafraîchie que toutes les 20 minutes par le balayage `statut-numeros`).
      quality: { getRating: noteDeQualite },
      // Frein par défaut des campagnes sans ratePerMinute (0 = opt-out). Injecté ici seulement : les tests de
      // câblage de run-job ne le passent pas, une campagne à rate null y reste sans frein.
      defaultRatePerMinute: config.CAMPAIGN_DEFAULT_RATE_PER_MINUTE,
      // Le plafond du canal : le seul câblage qui bride vraiment un envoi (les enfileurs n'estiment qu'une durée).
      // `plafondDuCanal` lit le canal de la campagne, donc une campagne RCS n'hérite pas du plafond WhatsApp.
      plafondDeDebit: (canal) => plafondDuCanal(canal, config),
      // Canal RCS : sender construit à partir de l'agent et du message figés sur la campagne. null -> campagne
      // mise en pause avec sa raison, jamais repartie sur le chemin WhatsApp.
      rcs: rcsStack,
      // Le store, pas la garde : la pause `numero_delie` relit la base, parce que la garde met sa réponse en cache
      // 5 s et peut dire « délié » juste après « Relier » (cf. `RunJobDeps.numerosDelies`).
      numerosDelies: numeroDelieStore,
      // Sérialisation des runs : un seul run vivant par campagne. Injectée ici seulement, comme les gardes
      // voisines : absente en test/e2e.
      serialisation: {
        verrou: new PgCampaignRunLock(pool),
        enAttente: async (id) => (await repo.getRunSizing(id))?.pendingCount ?? 0,
        // On ne relance que s'il reste du travail : un doublon d'enfilement (double clic sur « Lancer ») ferait
        // sinon clignoter le statut de la campagne (completed -> running -> completed).
        relancer: async (id) => {
          const sizing = await repo.getRunSizing(id);
          if (!sizing || sizing.pendingCount === 0) return;
          await relancerCampagne({ campaignId: id, ...sizing });
        },
      },
      /**
       * Les capacités du moteur, en un seul bloc transmis d'un geste : deux listes à tenir alignées à la main
       * finissent par diverger sans erreur (toutes les campagnes à lien tracé ont échoué en 131008 ainsi).
       *
       * Le contrôle des propriétés en trop ne traverse pas un spread : une propriété en trop écrite directement
       * dans ce littéral est refusée (TS2353), la même introduite par un spread passe, et un `satisfies` sur le
       * littéral extérieur n'y change rien. D'où le `satisfies` sur l'objet intérieur du bloc
       * `...(dryRun ? {} : (...))` ci-dessous.
       */
      moteur: {
      arretDemande: () => arretDemande,
      // Horaires d'ouverture de l'espace, pour une campagne « uniquement pendant les heures ouvrées ». Demandés
      // seulement si la campagne porte le drapeau, une fois par run.
      horairesOuvres: async (tenant: string) => {
        const s = await settingsStore.horairesEffectifs(tenant);
        return { timeZone: s.timezone, businessHours: s.businessHours };
      },
      // Le run rend la main au bout de ce délai et se réenfile : la file reste équitable entre clients.
      dureeMaxMs: config.CAMPAIGN_RUN_MAX_MS,
      // Campagne workflow : démarre le workflow pour chaque destinataire, avec les variables du 1er template déjà
      // résolues (paramMapping). Un démarrage refusé (scénario supprimé, fil tenu, graphe non lançable) marque le
      // destinataire en échec au lieu de le compter envoyé. Le type `campagne_scenario` : envoi voulu par un
      // opérateur, il reprend la conduite du fil (l'opérateur est celui qui a la main), ne publie AUCUNE étiquette
      // (chemin de masse) et garde la fenêtre (il écrit à froid). La ligne d'un workflow HubSpot démarre en
      // `workflow_hubspot` (le moteur passe le type que son nom donne, `lancementDeCampagne`) : jamais par-dessus un
      // opérateur. L'ouverture figée de la campagne (B10, livraison 9d) passe telle quelle : le lanceur la compare au graphe
      // qu'il va jouer. Tenu par `tests/campagne-cablage.test.ts`.
      startWorkflow: async (tenant, workflowId, waId, contactId, firstTemplateParams, lancement, ouvertureFigee) =>
        (await lancements.lancer({ type: lancement, tenantId: tenant, workflowId, waId, contactId, firstTemplateParams, ouvertureFigee })) ?? false,
      // Campagne node (/v1/sends) : démarre au bloc ciblé, sans garde de fenêtre dans l'executor (`campagne_bloc`). La
      // fenêtre a été vérifiée destinataire par destinataire à la création de l'envoi quand le bloc ouvre par un
      // message de session (`ouvertureApi`).
      startWorkflowFromNode: async (tenant, workflowId, startNodeId, waId, contactId) =>
        (await lancements.lancer({ type: 'campagne_bloc', tenantId: tenant, workflowId, waId, contactId, noeudId: startNodeId })) ?? false,
      // Cartes du carousel du template, relues une fois par run via le même cache court que les variables. null =
      // pas de carousel. Absente en DRY_RUN : ce mode ne doit déclencher aucun appel Meta.
      ...(dryRun ? {} : ({
        // Le pont du parcours d'événement (menu « Scénario », lot 4, décision 28), allumé par le circuit Shopify (lot 5). La
        // mesure « envoyé » du premier bloc porte l'identifiant de Meta : c'est elle que lit la protection du clic tardif.
        // Le parcours naît sur ce bloc déjà envoyé (`deja_envoye`), du type que porte le pont (Shopify ou HubSpot, lot 6) ; un
        // scénario introuvable ou d'un autre rayon rend une raison, jamais un échec de campagne. Dans le bloc non-DRY_RUN (lot
        // 5, relecture de 4b) : le faux sender réussit toujours, et une mesure « envoyé » inventée ferait naître un parcours
        // sur un message jamais parti.
        mesurerEnvoiDuBloc: (tenant: string, e: { workflowId: string; nodeId: string; waId: string; messageId: string }) =>
          nodeEventStore.record({ tenantId: tenant, workflowId: e.workflowId, nodeId: e.nodeId, waId: e.waId, kind: 'sent', metaMessageId: e.messageId }),
        naitreParcoursEvenement: async (tenant: string, d: Parameters<NonNullable<CapacitesMoteur['naitreParcoursEvenement']>>[1]) =>
          (await lancements.lancer({
            type: d.type, tenantId: tenant, workflowId: d.workflowId, waId: d.waId, contactId: d.contactId,
            noeudId: d.noeudId, modele: d.modele, evenement: d.evenement,
          })) ?? 'ce scénario n’existe pas, ou n’est pas un scénario de cette automation',
        getTemplateCarousel: async (tenant: string, name: string, language: string) => {
          const lu = (await templateVarInfo(tenant, name, language))?.carousel;
          // Visuels préparés une fois par run : identiques pour tous les destinataires.
          return lu ? { cards: await prepareCarouselMedia(tenant, lu.cards) } : null;
        },
        // `getTemplateHeaderMedia` (plus bas) : Meta exige l'en-tête média à chaque envoi. Même cache, préparation
        // une fois par run. `mediaId: null` = préparation échouée -> le moteur refuse la campagne entière avec une
        // raison lisible, plutôt que des 132012 un par un.
        /**
         * Attribution des clics : quels boutons de ce template portent un suffixe variable. Seuls les liens
         * confirmés et marqués `avec_jeton` comptent : un lien refusé par Meta ou sans variable dans son URL ferait
         * échouer l'appel en 132000.
         */
        boutonsTraces: async (tenant: string, name: string, _language: string) => {
          const liens = await trackedLinkStore.listByTemplates(tenant, [name]);
          return liens.filter((l) => l.avecJeton && l.cardIndex === null).map((l) => l.buttonIndex);
        },
        jetonsPourContacts: (tenant: string, ids: readonly string[]) =>
          trackedLinkStore.jetonsPourContacts(tenant, ids, fabriquerJeton),
        getTemplateHeaderMedia: async (tenant: string, name: string, language: string) => {
          const info = await templateVarInfo(tenant, name, language);
          if (!info?.headerFormat) return null;
          // 🔴 Un en-tête DOCUMENT propre à chaque destinataire (plans du 2026-11-12 et du 2026-12-18) : le fichier du modèle
          // n'est JAMAIS préparé (`mediaId: null`). La campagne directe est refusée pour tout destinataire qui ne porte pas
          // son document ; celui d'un envoi de l'API qui le porte part avec (`preparerDocumentDuContact`, ci-dessous).
          if (enteteParDestinataire(await indicesDesModeles.get(tenant, name, language))) return { headerFormat: info.headerFormat, mediaId: null };
          const mediaId = info.headerMediaUrl ? await prepareHeaderMedia(tenant, info.headerMediaUrl) : null;
          return { headerFormat: info.headerFormat, mediaId };
        },
        // Le PDF qu'un appel de l'API publique donne à un destinataire (`campaign_recipients.document_code`) : la lecture du
        // bloc de scénario, bornée à CET espace et à CE numéro, puis le dépôt chez Meta. Dans le bloc non-DRY_RUN : elle
        // appelle Meta ; en DRY_RUN un tel destinataire échoue avec sa raison plutôt que de partir sans son document.
        // Ou le PDF choisi dans le premier bloc d'une automation, dont l'adresse voyage à la même place.
        preparerDocumentDuContact: documentDuDestinataire({ prepareFichierDuBloc, preparerDocumentDuContact }),
        // La catégorie du template chez Meta, par le même cache : elle choisit `sendMarketing` (plan du 2026-10-14).
        categorieDuModele: async (tenant: string, name: string, language: string) =>
          (await templateVarInfo(tenant, name, language))?.category ?? null,
        affichageDuModele: async (tenant: string, name: string, language: string) =>
          affichageDansLaLangue(await templateVarInfo(tenant, name, language), language),
        /**
         * Ce contact est joignable en WhatsApp. Dans le bloc non-DRY_RUN exprès : en DRY_RUN le faux sender réussit
         * toujours, et on écrirait « joignable » sur des numéros jamais sollicités (une mesure inventée est pire
         * qu'une mesure absente).
         */
        noterJoignabilite: noterJoignabiliteContact,
      } satisfies Partial<CapacitesMoteur>)),
      // Journalise le template envoyé (campagne directe) dans le fil de conversation.
      inbox: inboxStore,
      /**
       * Journalise chaque tentative d'envoi, hors du bloc `dryRun` (à l'inverse de `noterJoignabilite`) : ce
       * journal enregistre ce que le produit a fait, et en DRY_RUN les destinataires sont réellement résolus
       * (`campaign_recipients` est écrite). Le couper ferait diverger les deux tables.
       */
      noterEnvoi: noterEnvoiCampagne,
      },
    });
  }, { concurrency: config.CAMPAIGN_RUN_CONCURRENCY, groupConcurrency: 1 });

  /**
   * File optout-poussee : prévenir le système du client qu'une personne a refusé. Consommée sans condition :
   * l'API et le worker l'enfilent dès qu'un opt-out est écrit, et c'est le handler qui relit le branchement.
   * Ne pas consommer quand personne n'est branché laisserait s'empiler des jobs jamais dépilés. Concurrence
   * 1 : un client peut désabonner des milliers de personnes d'un geste, sans frapper son système en parallèle.
   */
  await queue.work(FILE_POUSSEE_OPTOUT, creerTravailPousseeOptOut({
    sources: agentSources,
    requetes: agentRequetes,
    requeteConfiguree: async (tenant) => (await settingsStore.get(tenant)).optoutRequestId,
    /**
     * 🔴 Le journal : un refus non poussé est invisible du client, qui croit son CRM prévenu. Les réessais de
     * pg-boss puis la DLQ sont notre filet, pas le sien.
     */
    journalAppels,
    libelleRequete: async (t, id) => (await agentRequetes.parId(t, id))?.label ?? null,
    inbox: inboxStore,
    fiche: contactStore,
    fuseau: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
    // Relue à chaque appel : la fiche a pu bouger entre le refus et la reprise du job.
    contacts: contactStore,
    // eslint-disable-next-line no-console
    log: (m) => console.warn(m),
  }));

  /**
   * File signaux-batch : pousser les signaux vers Batch, un job (1 à `SIGNAUX_PAR_JOB` signaux d'un même
   * espace) à la fois par espace. Consommée sans condition, comme `optout-poussee` : le travail relit le
   * réglage. Groupée par espace (`groupId` posé par l'émetteur) ; dans un espace, la priorité
   * (`PRIORITE_SIGNAL`) fait passer réponses, clics, désabonnements et analyses devant un arriéré d'accusés.
   * Les deux options de concurrence vont ensemble ; deux en vol restent loin des 300 mises à jour par seconde
   * que Batch accepte.
   */
  await queue.work(FILE_SIGNAUX_BATCH, creerTravailSignauxBatch({
    reglage: async (t) => {
      const s = await integrationBatch.secrets(t);
      if (s === null) return null;
      return {
        cles: {
          cleRest: decryptSecret(s.cleRestChiffree, config.ENCRYPTION_KEY),
          cleProjet: decryptSecret(s.cleProjetChiffree, config.ENCRYPTION_KEY),
        },
        envoyerResume: s.envoyerResume,
        suspendu: s.refusClesLe !== null,
      };
    },
    completer: (t, s) => completerSignal(signauxStore, t, s, POUSSABLE_BATCH),
    pousser: (requete, cles) => pousserVersBatch(requete, cles, transport),
    batch: integrationBatch,
    suspendre: async (t) => {
      await integrationBatch.suspendre(t);
      espacesBatch.invalider('actifs');
    },
    journal: journalAppels,
    // eslint-disable-next-line no-console
    log: (m) => console.warn(m),
  }), { concurrency: 2, groupConcurrency: 1 });

  /**
   * File signaux-klaviyo (intégration Klaviyo, lot C) : le second adaptateur, sur le modèle de `signaux-batch` (un job à la
   * fois par espace, la priorité des réponses devant l'arriéré d'accusés). Un événement par appel, sur le profil Klaviyo
   * CONNU de la fiche (`klaviyo_profils`), jamais un profil créé. Consommée sans condition : le travail relit le réglage. La
   * clé est déchiffrée à chaque job, et gardée chiffrée pour ne suspendre que CELLE que Klaviyo a refusée. Le magasin passe
   * ENTIER (ses méthodes lisent `this`).
   */
  await queue.work(FILE_SIGNAUX_KLAVIYO, creerTravailSignauxKlaviyo({
    reglage: async (t) => {
      const r = await signauxKlaviyo.reglage(t);
      if (r === null) return null;
      return { ...r, cle: decryptSecret(r.cleChiffree, config.ENCRYPTION_KEY) };
    },
    completer: (t, s, poussable) => completerSignal(signauxStore, t, s, poussable),
    profilDeLaFiche: (t, contactId) => signauxKlaviyo.profilDeLaFiche(t, contactId),
    pousser: (corps, cle) => pousserEvenementKlaviyo(transport, cle, corps),
    suspendre: async (t, cause, cleChiffree) => {
      await signauxKlaviyo.suspendre(t, cause, cleChiffree);
      espacesKlaviyo.invalider('actifs');
    },
    noter: (t, n) => signauxKlaviyo.noter(t, n),
    journal: journalAppels,
    // eslint-disable-next-line no-console
    log: (m) => console.warn(m),
  }), { concurrency: 2, groupConcurrency: 1 });

  /**
   * Les webhooks sortants (lot 12, livraison A), en deux étages. `evenements-distribution` reçoit les signaux d'un
   * espace (l'émetteur n'enfile que ceux qu'une adresse a cochés), fige chaque événement et écrit une ligne d'envoi par
   * adresse ; `evenements-envoi` fait UNE tentative par job, et reprogramme la suivante par un job différé tant que
   * l'adresse ne répond pas 2xx (24 h). Groupées par espace : la campagne d'un client ne retarde pas les événements des
   * autres. Plusieurs envois en vol par espace : une adresse lente (10 s au plus) n'arrête pas tout l'espace.
   */
  await queue.work(FILE_EVENEMENTS_DISTRIBUTION, creerTravailDistribution({
    ...depsDistributionEspace,
    // La relecture complète : un webhook désigne la fiche par notre identifiant, pas par celui d'un outil.
    completer: (t, s) => completerSignal(signauxStore, t, s, TOUTES_POUSSABLES),
    messageRecu: (t, m) => envoisEvenements.messageRecu(t, m),
    // La console s'ouvre au Solo : la publicité d'un message n'a pas de fonction à elle, comme Klaviyo et Calendly.
    pubOuverte: webhooksDuSolo,
    limiteAbonnementsIa,
    membreGele,
    messagePourIa: (t, m) => envoisEvenements.messagePourIa(t, m),
  }), { concurrency: 2, groupConcurrency: 1 });
  await queue.work(FILE_EVENEMENTS_ENVOI, creerTravailEnvoi({
    lire: async (t, envoiId) => {
      const e = await envoisEvenements.pourEnvoi(t, envoiId);
      if (e === null) return null;
      const a = await adressesEvenements.pourEnvoi(t, e.adresseId);
      if (a === null) return null;
      return {
        id: e.id, tenantId: t, statut: e.statut, tentatives: e.tentatives, essaisDepuis: e.essaisDepuis, evenementId: e.evenementId,
        type: e.type, corps: e.corps,
        adresse: {
          id: e.adresseId, url: a.url, active: a.active, ia: a.ia, rang: a.rang,
          secret: decryptSecret(a.secretChiffre, config.ENCRYPTION_KEY),
          secretPrecedent: a.secretPrecedentChiffre === null ? null : decryptSecret(a.secretPrecedentChiffre, config.ENCRYPTION_KEY),
          secretPrecedentJusqua: a.secretPrecedentJusqua,
        },
      };
    },
    noter: (t, envoiId, tentative, maj) => envoisEvenements.noter(t, envoiId, tentative, maj),
    enfiler: (job, startAfter, priorite) => queue.enqueue(FILE_EVENEMENTS_ENVOI, job, {
      groupId: job.tenantId, startAfter, ...(priorite === null ? {} : { priority: priorite }),
    }),
    espaceVerrouille: (t) => envoisEvenements.espaceVerrouille(t),
    limiteAdresses: limiteAdressesEvenements,
    limiteAbonnementsIa,
    membreGele,
    appeler: appelProduction,
    // eslint-disable-next-line no-console
    log: (m) => console.warn(m),
  }), { concurrency: 8, groupConcurrency: 4 });

  /**
   * Les e-mails du produit (lot 7, `src/emails-produit/`) : un job = une tentative d'un envoi du journal, qui relit
   * l'interrupteur, la désinscription, la langue et le texte de `/ops` au moment d'envoyer. Groupés par espace. La
   * reprise, toutes les cinq minutes, remet en file les envois jamais enfilés et ceux dont l'heure du prochain essai
   * est passée : c'est le seul moteur des réessais (pas de job différé).
   */
  const enfilerEmail = (job: { envoiId: string; tenantId: string; tentative: number }) =>
    queue.enqueue(FILE_EMAILS_PRODUIT, job, { groupId: job.tenantId });
  const devises = new PgDevisesStore(pool, config.DEVISES_EN_VENTE);
  await queue.work(FILE_EMAILS_PRODUIT, creerTravailEmail({
    pourEnvoi: (t, id) => emailsProduit.pourEnvoi(t, id),
    prendre: (t, id, tentative) => emailsProduit.prendre(t, id, tentative),
    noterEnvoye: (t, id, resendId) => emailsProduit.noterEnvoye(t, id, resendId),
    noterEchec: (t, id, raison, le) => emailsProduit.noterEchec(t, id, raison, le),
    noterIgnore: (t, id, raison) => emailsProduit.noterIgnore(t, id, raison),
    actif: (cle) => emailsProduit.actif(cle),
    texteModifie: (cle, langue) => emailsProduit.texteModifie(cle, langue),
    // La même lecture que la console : une devise retirée de la vente ne reste que chez ses abonnés.
    deviseDe: async (t) => (await devises.lire(t)).devise,
    envoyer: envoisResend ? (message) => envoisResend.produit(message) : null,
    secretDesinscription: config.AUTH_SECRET,
    baseApi: adressesPubliques(config.APP_URL, config.PUBLIC_API_URL).avecPrefixe,
  }), { concurrency: 2, groupConcurrency: 1 });
  taches.programmer('emails-produit-reprise', 5 * 60_000, async () => {
    const n = await reprendreLesEnvois({ aReprendre: (l) => emailsProduit.aReprendre(l), enfiler: enfilerEmail });
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`emails-produit-reprise: ${n} envoi(s) remis en file`);
    return n;
  }, { immediat: true, enEchec: echecDeBalayage('emails-produit-reprise', 'sweeper:emails-produit-reprise') });
  /**
   * Les conversions de nos publicités (pixel, lot 2, `src/pub/`) : un job = une tentative d'une conversion du journal,
   * qui relit l'accord de la personne au moment d'envoyer. Même moteur de réessai que les e-mails : la reprise, toutes
   * les cinq minutes. Le worker est SEUL à envoyer, donc seul à lire `META_PIXEL_ID` et `META_CAPI_TOKEN` : sans la
   * paire, chaque conversion est notée `ignore` (`eteint`), et la paire incomplète le dit au démarrage, sans refus.
   */
  const conversionsActives = config.META_PIXEL_ID !== '' && config.META_CAPI_TOKEN !== '';
  if (!conversionsActives && (config.META_PIXEL_ID !== '' || config.META_CAPI_TOKEN !== '')) {
    // eslint-disable-next-line no-console
    console.warn('conversions-meta: éteintes, META_PIXEL_ID et META_CAPI_TOKEN se posent ensemble');
  }
  const enfilerConversion = (job: { conversionId: string; tentative: number }) => queue.enqueue(FILE_CONVERSIONS_META, job);
  await queue.work(FILE_CONVERSIONS_META, creerTravailConversion({
    pourEnvoi: (id) => conversionsMeta.pourEnvoi(id),
    prendre: (id, tentative) => conversionsMeta.prendre(id, tentative),
    noterEnvoye: (id) => conversionsMeta.noterEnvoye(id),
    noterEchec: (id, raison, le) => conversionsMeta.noterEchec(id, raison, le),
    noterIgnore: (id, raison) => conversionsMeta.noterIgnore(id, raison),
    envoyer: conversionsActives ? creerClientConversions({ pixelId: config.META_PIXEL_ID, jeton: config.META_CAPI_TOKEN, version: config.META_GRAPH_VERSION }) : null,
    urlConsole: config.APP_URL,
  }));
  taches.programmer('conversions-meta-reprise', 5 * 60_000, async () => {
    const n = await reprendreLesConversions({ aReprendre: (l) => conversionsMeta.aReprendre(l), enfiler: enfilerConversion });
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`conversions-meta-reprise: ${n} conversion(s) remise(s) en file`);
    return n;
  }, { immediat: true, enEchec: echecDeBalayage('conversions-meta-reprise', 'sweeper:conversions-meta-reprise') });
  /**
   * Les limites de la Free, du Pro, du Business et de l'Entreprise limitée (lot 7, livraison B ; spec offres v2 ; 2026-11-26) : à 80 % puis à 100 % des
   * modèles du mois (une fois par mois, la Free seule) et des contacts (une fois par franchissement, migration 0235), un
   * e-mail aux admins, avec les textes de l'offre (`limitesAlertables`).
   * Les offres sans limite sont passées sans rien lire de plus.
   */
  const usageDesOffres = new PgOffresStore(pool);
  // 🔴 Un e-mail par COMPTE, au principal (lot 2 des comptes) : l'usage lu est celui du compte, le même pour chaque numéro.
  taches.programmer('emails-produit-limites', 30 * 60_000, () => balayerLimites({
    espaces: async () => sansLesNumerosAjoutes(offres, await emailsProduit.espaces()),
    limites: async (t) => {
      const o = await offres.offreDe(t);
      return limitesAlertables(o.offre, o.droits.limites);
    },
    modelesDuMois: async (t) => {
      const e = await quotaModeles.etatDuMois(t);
      return e === null ? null : e.max - e.reste;
    },
    contactsCrees: async (t) => (await usageDesOffres.usage(t)).contacts,
    franchir: (t, seuil, atteint) => emailsProduit.franchir(t, seuil, atteint),
    emettre: (e) => emetteurEmails.emettre(e),
    pageOffre: `${config.APP_URL.trim().replace(/\/+$/, '')}/offre`,
    pageSupport: `${config.APP_URL.trim().replace(/\/+$/, '')}/support`,
    remplacerAnciens: (t) => settingsStore.contactsRemplacerAnciens(t),
    alerterEquipe: async (texte) => { alert(`contacts-entreprise:${texte}`, texte); },
    // Les alertes du Business proposent le pack de contacts, quand il est en vente (2026-11-26).
    packsEnVente: packsContactsEnVente(),
    moisDeParis: () => moisDeParis(Date.now()),
  }), { enEchec: echecDeBalayage('emails-produit-limites', 'sweeper:emails-produit-limites') });
  /**
   * Les plafonds d'appels (décisions de Julien du 2026-12-27) : dès qu'un espace Free ou Solo atteint son plafond du jour
   * ou de l'heure, un e-mail avec la formule suivante, et à 80 % du jour une fois par mois. Un balayage à part, toutes les
   * cinq minutes, qui lit le compteur en deux lectures pour tous les espaces (`src/emails-produit/appels.ts`). Le
   * levier d'urgence (`API_PLAFOND_JOUR=0`) l'éteint avec le comptage.
   */
  // Le réglage de l'heure posé par /ops, lu seul : le worker ne règle aucun plafond, son audit lève s'il y était appelé.
  const reglagesPlafondApi = new PgPlafondEspaceStore(pool, { record: async () => { throw new Error('le worker ne règle aucun plafond d’API'); } });
  taches.programmer('emails-produit-appels', PERIODE_BALAYAGE_APPELS_MS, () => balayerAppels({
    compteur: compteurDebit,
    offres,
    reglage: async (t) => (await reglagesPlafondApi.lire(t)) ?? { heure: null },
    defauts: { minute: config.API_PLAFOND_MINUTE, heure: config.API_PLAFOND_HEURE, jour: config.API_PLAFOND_JOUR },
    emettre: (e) => emetteurEmails.emettre(e),
    alerterEquipe: async (texte) => { alert(`appels:${texte}`, texte); },
    pageOffre: `${config.APP_URL.trim().replace(/\/+$/, '')}/offre`,
  }), { enEchec: echecDeBalayage('emails-produit-appels', 'sweeper:emails-produit-appels') });
  /**
   * Des conversations d'un espace Free s'effacent dans la semaine (2026-12-29) : l'e-mail part avant, avec la formule qui les
   * garde. Toutes les heures, comme la purge dont il lit la règle et le défaut de l'instance (`src/emails-produit/effacement.ts`).
   */
  taches.programmer('emails-produit-effacement', 60 * 60_000, () => balayerEffacements({
    proches: (p) => emailsProduit.effacementsProches(p),
    instance: config.CONVERSATION_RETENTION_DAYS,
    emettre: (e) => emetteurEmails.emettre(e),
    pageOffre: `${config.APP_URL.trim().replace(/\/+$/, '')}/offre`,
  }), { enEchec: echecDeBalayage('emails-produit-effacement', 'sweeper:emails-produit-effacement') });
  /**
   * L'accompagnement (lot 7, livraison C) : la bienvenue, les trois relances et le récapitulatif de la semaine du Free.
   * Des e-mails `commercial`, que la désinscription coupe. Toutes les trente minutes ; chacun a son occasion en base.
   */
  const consoleEmails = config.APP_URL.trim().replace(/\/+$/, '');
  taches.programmer('emails-produit-accompagnement', 30 * 60_000, async () => {
    const accompagnes = await balayerAccompagnement({
      espacesRecents: () => emailsProduit.espacesRecents(),
      // Sous l'offre, comme la console et `get_setup_state` : un Pro repassé en Free n'a plus son scénario.
      modeRepondeur: async (t) => modeEffectif(await reglagesSousLOffre({ reglages: settingsStore, offres }, t)),
      aDesMessages: (t) => emailsProduit.aDesMessages(t),
      emettre: (e) => emetteurEmails.emettre(e),
      pages: {
        console: `${consoleEmails}/accueil`, numero: `${consoleEmails}/connecter-whatsapp`, agents: `${consoleEmails}/agents`,
        widgets: `${consoleEmails}/widgets`, offre: `${consoleEmails}/offre`,
      },
    });
    const recaps = await balayerRecap({
      espaces: () => emailsProduit.espacesOuverts(),
      estFree: async (t) => (await offres.offreDe(t)).offre === 'base',
      dejaEnvoye: (t, occasion) => emailsProduit.occasionReservee(t, 'recap_semaine', occasion),
      recap: (t, du, au) => emailsProduit.recapDeLaSemaine(t, du, au),
      emettre: (e) => emetteurEmails.emettre(e),
      pageOffre: `${consoleEmails}/offre`,
    });
    return accompagnes + recaps;
  }, { enEchec: echecDeBalayage('emails-produit-accompagnement', 'sweeper:emails-produit-accompagnement') });

  /**
   * Le passage à l'équipe poussé au connecteur HubSpot (`push-handoff`, lot 1 de la reprise humaine, 2026-10-23) :
   * `prevenirEquipe` (le socle) l'enfile seulement avec un connecteur configuré, et la file n'est travaillée qu'alors.
   * Le job relit l'escalade et la porte HubSpot du numéro, puis appelle `POST /service/handoff`.
   */
  if (config.HUBSPOT_SERVICE_URL) {
    const connecteurHubspot = { baseUrl: config.HUBSPOT_SERVICE_URL, secret: config.HUBSPOT_SERVICE_SECRET, transport };
    const passagesHubspot = new PgPassagesHubspot(pool);
    await queue.work('push-handoff', (data) =>
      pushHandoffJob(data, {
        passageBranche: async (t) => (await settingsStore.lireChoixHubspot(t)).passage,
        lireEtat: (t, w) => getEtatPassage(pool, t, w),
        numeros: phoneStatusStore,
        lienConversation,
        pousser: (corps) => pousserHandoff(connecteurHubspot, corps),
        // STOP ou bloqué : la machine se tait, et aucune tâche ne demande à un conseiller d'écrire (relecture du lot 2b).
        estDesabonne: (t, waId) => contactStore.machineSeTaitParWaId(t, waId),
        passages: passagesHubspot,
      }),
    );
    /**
     * Le désabonnement WhatsApp vers HubSpot (plan `2026-11-12-stop-vers-hubspot.md`) : le socle enfile chaque passage du
     * consentement, le job relit l'état et le pose sur les fiches HubSpot du numéro. 🔴 Concurrence 1 (le défaut de
     * `work`), et la file n'a qu'un rôle (`principal`) : deux jobs d'une même fiche ne s'écrivent jamais en même temps, donc
     * le dernier exécuté pose l'état du moment. Un seul appel à la fois aussi pour la limite de recherche de HubSpot.
     */
    await queue.work(FILE_HUBSPOT_STOP, creerTravailHubspotStop({
      actif: async (t) => (await settingsStore.lireChoixHubspot(t)).stop,
      consentement: (t, waId) => contactStore.consentementParWaId(t, waId),
      poser: (t, e164, valeur, date) => poserStopHubspot(connecteurHubspot, t, e164, valeur, date),
      // eslint-disable-next-line no-console
      log: (m) => console.warn(m),
    }));
    /**
     * Lot 2b de la reprise humaine : chaque minute, la tâche d'un passage clos se coche chez le connecteur, et une relance
     * part pour le client qui attend l'équipe depuis `HUBSPOT_RELANCE_EQUIPE_MINUTES`. Deux copies qui balaient ensemble
     * ne doublent rien : la clôture est idempotente des deux côtés, l'inscription d'une relance aussi.
     */
    taches.programmer('hubspot-clotures', 60_000, () => balayerPassages({
      passages: passagesHubspot,
      clore: (corps) => cloreHandoff(connecteurHubspot, corps),
      enfilerRelance: (job) => queue.enqueue('push-handoff', job),
      relanceMinutes: config.HUBSPOT_RELANCE_EQUIPE_MINUTES,
    }), { enEchec: echecDeBalayage('hubspot-clotures', 'sweeper:hubspot-clotures') });
    /**
     * L'Inbox HubSpot (lot 1 de l'Inbox, 2026-11-06) : toutes les 15 s, les messages WhatsApp des espaces qui ont branché
     * une boîte partent au connecteur, qui les publie dans le fil de leur conversation. Le connecteur n'est appelé que s'il
     * y a des messages : un espace silencieux ne le réveille pas. Deux copies qui balaient ensemble publieraient le même
     * lot deux fois, ce que HubSpot déduplique par l'identifiant du message.
     */
    taches.programmer('hubspot-inbox', 15_000, () => balayerInbox({
      store: new PgInboxHubspotStore(pool),
      pousser: (corps) => pousserMessagesInbox(connecteurHubspot, corps),
      affecter: (corps) => affecterInbox(connecteurHubspot, corps),
      // Lot 4 : un fil fermé dans l'Inbox HubSpot rend la main au répondeur et range la conversation en « Traité », par les
      // deux gestes de la console (le contrôle du fil et le store de l'Inbox, appelés sur leur objet).
      etats: (corps) => etatsInbox(connecteurHubspot, corps),
      rendreLaMain: (t, waId, par) => fil.rendreLaMainSousConsentement(t, waId, par),
      marquerTraitee: (t, conversationId, traitee, par) => inboxStore.marquerTraitee(t, conversationId, traitee, par),
    }), { enEchec: echecDeBalayage('hubspot-inbox', 'sweeper:hubspot-inbox') });
  }

  // File analyze-conversation : inerte tant que CONVERSATION_ANALYSIS_ENABLED != 'true' (aucun worker, aucun
  // balayage, aucun appel LLM).
  if (config.CONVERSATION_ANALYSIS_ENABLED === 'true') {
    const analysisStore = new PgConversationAnalysisStore(pool);
    const llmClient = new AnthropicClient(config.LLM_API_KEY, config.LLM_MODEL, config.LLM_MAX_TOKENS, transport);
    // Point de sortie : pousser l'analyse au connecteur mm-hubspot via un job séparé `push-analysis` (durable +
    // DLQ). Inerte si CONNECTOR_PUSH_URL est vide.
    const pushEnabled = config.CONNECTOR_PUSH_URL !== '';
    if (pushEnabled) {
      await queue.work('push-analysis', (data) =>
        pushAnalysisJob(data, {
          // Relecture fraîche : le payload ne porte qu'une référence, on relit l'analyse courante ici. Skip en pause
          // -> marque à rattraper (décision prise par le job sur le snapshot) ; post réussi -> efface la marque.
          analyses: analysisStore,
          analyseBranchee: async (t) => (await settingsStore.lireChoixHubspot(t)).analyse,
          getEnrichment: (id) => getEnrichment(pool, id),
          // Porte + décision de rattrapage en un seul snapshot : connected (pousse ou non) + pausedAt (marque ou non).
          numeros: phoneStatusStore,
          post: (event) => postAnalysis(event, { url: config.CONNECTOR_PUSH_URL, secret: config.CONNECTOR_PUSH_SECRET, transport }),
          // Le lien de la conversation dans l'événement : la fonction du socle, celle de l'e-mail et de la tâche HubSpot.
          lienConversation,
          // La case du désabonnement que porte l'analyse (décision de Julien du 2026-11-12) : « désabonné » seulement,
          // et seulement quand l'espace a allumé « Désabonnement WhatsApp ».
          stop: stopPourAnalyse({
            actif: async (t) => (await settingsStore.lireChoixHubspot(t)).stop,
            consentement: (t, waId) => contactStore.consentementParWaId(t, waId),
          }),
          // eslint-disable-next-line no-console
          log: (m) => console.log(m),
        }),
      );
      // Rattrapage : à la reprise après pause, ré-enfile un push (référence seule) par conversation marquée. Même
      // inertie que push-analysis : push off, catch-up non consommé.
      await queue.work('hubspot-catchup', (data) =>
        hubspotCatchupJob(data, {
          analyses: analysisStore,
          enqueuePush: (ref) => queue.enqueue('push-analysis', ref),
          // eslint-disable-next-line no-console
          log: (m) => console.log(m),
        }),
      );
      // Filet : relance périodiquement le rattrapage pour tout tenant dont un numéro est reconnecté mais garde
      // des marques pending_catchup (enfilement de reprise raté, ou marque posée juste après le listage), sans
      // dépendre d'un futur clic de reprise.
      const catchupSweep = async (): Promise<void> => {
        const tenants = await analysisStore.listTenantsReadyForCatchup();
        // Aucune dédup de file (cf. `Queue.enqueue`) : un tenant peut recevoir un second rattrapage en vol. Sans
        // dommage (le job relit l'état et re-pousse ce qui reste marqué), mais pas gratuit (appels redondants).
        for (const tenantId of tenants) await queue.enqueue('hubspot-catchup', { tenantId });
        // eslint-disable-next-line no-console
        if (tenants.length > 0) console.log(`hubspot-catchup-sweep: ${tenants.length} tenant(s) relancé(s)`);
      };
      taches.programmer('hubspot-rattrapage', config.HUBSPOT_CATCHUP_SWEEP_INTERVAL_MS, catchupSweep, { immediat: true, enEchec: echecDeBalayage('hubspot-catchup-sweep', 'sweeper:hubspot-catchup') });
    }
    const pushAnalyzed = makeOnAnalyzed({
      enabled: pushEnabled,
      // Enfile une référence (pas le snapshot) : le handler push-analysis relit l'état frais.
      enqueue: (stored) => queue.enqueue('push-analysis', { conversationId: stored.conversationId, tenantId: stored.tenantId }),
      // eslint-disable-next-line no-console
      onError: (err) => console.error('push-analysis enqueue échoué (best-effort):', messageDe(err)),
    });

    // Trois consommateurs du même point de sortie : le push connecteur, les signaux et les automations
    // « conversation analysée ». Chacun est isolé : un échec de l'un ne prive pas les autres, et aucun ne fait
    // échouer le job d'analyse.
    const onAnalyzed: OnConversationAnalyzed = async (stored) => {
      // Chaque consommateur a son try/catch ici : l'isolation est une propriété de cette composition, pas un pari
      // sur l'appelé. Sinon un push qui lève sauterait l'automation et ferait rejouer le job d'analyse, donc
      // re-facturer l'appel LLM.
      await tenter('push connecteur ignoré (best-effort):', () => pushAnalyzed(stored));
      try {
        // Avant l'automation, qui sort de la fonction (`if (!ctx) return;`) sans contexte : placé après, le signal
        // disparaîtrait dans ce cas. La fiche et l'analyse se relisent au moment de pousser.
        await emetteur.emettreSignal(stored.tenantId, signalAnalyse(stored.conversationId));
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('signal « conversation analysée » ignoré (best-effort):', messageDe(err));
      }
      try {
        // Le Business analyse mais n'en déclenche rien : une automation restée d'une Entreprise redescendue ne part pas.
        if (!(await offres.offreDe(stored.tenantId)).droits.fonctions.has('analyse_avancee')) return;
        // L'analyse identifie une conversation ; le moteur de scénario raisonne par wa_id.
        const ctx = await inboxStore.getConversationContext(stored.conversationId, stored.tenantId);
        if (!ctx) return;
        // L'événement porte toutes les valeurs (filtres de « conversation analysée ») et la copie faite sur la fiche
        // (« un champ devient »). Le scénario part sur le fil analysé (`ctx.waId`), comme avant ce lot.
        const copie = stored.copieFiche;
        await runAutomations(
          stored.tenantId,
          {
            kind: 'analysis', waId: ctx.waId, sentiment: stored.sentiment, resolved: stored.resolved,
            valeurs: analyseDeLaConversation(stored, stored.conversationId, new Date()),
            copie: copie ? { avant: copie.avant, apres: copie.apres } : null,
          },
          automationRunnerDeps,
        );
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('automation « conversation analysée » ignorée (best-effort):', messageDe(err));
      }
    };

    // Groupe = l'espace, le jour : sur cette file, l'équité compte plus que le débit. Un client qui importe dix mille
    // contacts déclenche dix mille analyses, qui sinon passeraient avant celles de tous les autres. La nuit (22 h à 7 h,
    // `src/analysis/nuit.ts`), personne n'attend derrière : l'espace se répartit sur trois groupes.
    const onConversationReady = (conversationId: string, tenantId: string): Promise<void> =>
      queue.enqueue('analyze-conversation', { conversationId, tenantId }, { groupId: groupeAnalyse(tenantId, conversationId, estNuitAnalyse(new Date())) });
    await queue.work('analyze-conversation', (data) =>
      analyzeConversationJob(data, {
        store: analysisStore,
        llm: llmClient,
        onAnalyzed, // push connecteur, signaux et automations (voir ci-dessus)
        model: { provider: 'anthropic', model: config.LLM_MODEL },
        facturation: {
          comprise: async (t) => (await offres.offreDe(t)).droits.fonctions.has('analyse'),
          surSonCredit: async (t) => (await offres.offreDe(t)).offre !== 'entreprise',
          acces: (t) => accesCreditIa.acces(t),
          commissionPour: commissionDeLEspace,
          tauxEurParDollar: config.EUR_PER_USD,
          debiter: async (t, montant, note) => { await credits.debiter(t, montant, { note }); },
        },
      }),
      // Les deux options vont ensemble : `groupConcurrency` seul est un no-op tant que `concurrency` vaut 1.
      { concurrency: config.ANALYZE_CONVERSATION_CONCURRENCY, groupConcurrency: 1 },
    );
    const analysisSweep = (): Promise<void> =>
      runAnalysisSweep({
        store: analysisStore,
        enqueue: onConversationReady,
        staleMs: config.CONVERSATION_ANALYSIS_STALE_MS,
        inactivityMs: config.CONVERSATION_INACTIVITY_MS,
        batch: estNuitAnalyse(new Date()) ? NUIT_ANALYSE.lot : config.CONVERSATION_ANALYSIS_BATCH,
        // eslint-disable-next-line no-console
        log: (m) => console.log(m),
        onError: (m, err) => {
          // eslint-disable-next-line no-console
          console.error(`${m}:`, messageDe(err));
          // Comme tous les balayages : un échec qui ne vit que dans les logs, personne ne le lit. L'alerte est
          // throttlée à cinq minutes par clé.
          alert('sweeper:analyse-conversations', `analyse de conversations en echec : ${messageDe(err)}`);
        },
      });
    taches.programmer('analyse-conversations', config.CONVERSATION_ANALYSIS_SWEEP_INTERVAL_MS, analysisSweep, { immediat: true });
  }

  // Sweeper : récupère périodiquement les destinataires bloqués en 'sending'.
  const sweep = async (): Promise<void> => {
    const n = await recipientStore.reclaimStale(config.STALE_SENDING_MS);
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`sweeper: ${n} destinataire(s) 'sending' bloqué(s) -> 'pending'`);
  };
  taches.programmer('reclaim', config.RECLAIM_INTERVAL_MS, sweep, { immediat: true, enEchec: echecDeBalayage('sweeper', 'sweeper:reclaim', 'sweeper reclaim') });

  // Balayage de planification : enfile les campagnes programmées dues (scheduled_at <= maintenant), toutes
  // les 60 s. Seul `markRunning` (garde sur le statut) empêche de re-lister la campagne au tour suivant :
  // l'enfilement ne déduplique rien (cf. `Queue.enqueue`), donc une seconde instance worker enfilerait un
  // second run entre les deux. Sans objet tant que le compose fige une seule instance.
  const scheduleSweep = async (): Promise<void> => {
    const n = await runCampaignScheduleSweep({
      repo,
      enqueueRun: (id, tenantId, expireInSeconds) => queue.enqueue('campaign-run', { campaignId: id }, { expireInSeconds, groupId: tenantId }),
      // Le Crédit WhatsApp au départ (tâche 6) : l'estimation du lancement immédiat, et la pause du refus d'un envoi.
      creditAuDepart: {
        estimer: estimerCreditCampagne,
        pauser: (campagne, tenant, montant) => numeroDelieStore.pauserCampagneCredit(campagne, tenant, 'credit_whatsapp_epuise', montant),
      },
      defaultRatePerMinute: config.CAMPAIGN_DEFAULT_RATE_PER_MINUTE,
      plafondLePlusBas: plafondLePlusBas(config),
      onError: (m, err) => {
        // eslint-disable-next-line no-console
        console.error(`${m}:`, messageDe(err));
        // Même clé que l'échec global : le throttle de 5 min est partagé, dix campagnes en échec font une alerte.
        // Le détail par campagne reste au log.
        alert('sweeper:schedule', `${m} : ${messageDe(err)}`);
      },
    });
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`schedule-sweep: ${n} campagne(s) programmée(s) lancée(s)`);
  };
  taches.programmer('campagnes-programmees', 60_000, scheduleSweep, { immediat: true, enEchec: echecDeBalayage('schedule-sweep', 'sweeper:schedule') });

  /**
   * Balayage de reprise après un plafond de débit : une campagne qui touche un plafond de cadence Meta se
   * met en pause sans perdre personne, et repart ici automatiquement, comme l'annonce l'écran.
   *
   * Seulement les pauses de débit : une pause de qualité n'a pas d'échéance et n'est jamais reprise par une
   * machine (Meta juge alors le numéro, et relancer sans rien changer peut coûter le numéro).
   */
  const plafondSweep = async (): Promise<void> => {
    const n = await runCampaignRepriseSweep({
      repo,
      enqueueRun: (id, tenantId, expireInSeconds) => queue.enqueue('campaign-run', { campaignId: id }, { expireInSeconds, groupId: tenantId }),
      defaultRatePerMinute: config.CAMPAIGN_DEFAULT_RATE_PER_MINUTE,
      plafondLePlusBas: plafondLePlusBas(config),
      onError: (m, err) => {
        // eslint-disable-next-line no-console
        console.error(`${m}:`, messageDe(err));
        alert('sweeper:reprise', `${m} : ${messageDe(err)}`);
      },
    });
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`reprise-sweep: ${n} campagne(s) reprise(s) apres un plafond de debit`);
  };
  taches.programmer('campagnes-reprise-plafond', 60_000, plafondSweep, { immediat: true, enEchec: echecDeBalayage('reprise-sweep', 'sweeper:reprise') });

  /**
   * Le filet de la reprise du Crédit WhatsApp (plan du Crédit WhatsApp, tâche 11) : les campagnes en pause
   * `credit_whatsapp_epuise` d'un espace dont le solde est redevenu positif (ou passé en Entreprise) repartent, si la reprise
   * lancée par le crédit a raté (le webhook ne l'attend pas). Une lecture par heure, puis une écriture conditionnelle par
   * espace concerné (`leverPausesCreditWhatsapp` relit le solde et le numéro dans sa propre instruction).
   */
  taches.programmer('credit-whatsapp-reprise', 60 * 60_000, async () => {
    for (const tenant of await numeroDelieStore.espacesEnPauseCredit()) {
      await numeroDelieStore.leverPausesCreditWhatsapp(tenant);
    }
  }, { enEchec: echecDeBalayage('credit-whatsapp-reprise', 'sweeper:credit-whatsapp') });

  /**
   * La régularisation du Crédit WhatsApp sur les volumes de Meta (lot E du plan `2026-11-03-credit-whatsapp-fiabilite.md`) :
   * chaque heure, la veille et l'avant-veille de Paris de chaque espace couvert par une ligne sont recalculées et
   * remplacées (`src/credit-whatsapp/regularisation.ts`). Un compte illisible chez Meta n'écrit rien et prévient Julien.
   */
  const regularisationCreditWhatsapp = creerRegularisationCreditWhatsapp({
    store: new PgRegularisationStore(pool),
    grilleAu: (jour) => reglagesCreditWhatsapp.grilleAu(jour),
    conditions: (tenant) => conditionsCreditWhatsapp.conditions(tenant),
    alertes: alertesCreditWhatsapp,
    volumes: async (tenant, wabaId, debutS, finS) => {
      try {
        return await (await metaFactory.pricingClientForTenant(tenant)).volumesDemiHeure(wabaId, debutS, finS);
      } catch {
        // Un jeton illisible ou invalide : la passe le traite comme des volumes illisibles (rien n'est écrit).
        return null;
      }
    },
    alerter: (cle, texte) => alert(cle, texte),
  });
  // `immediat` : après un redémarrage (chaque déploiement), la passe n'attend pas une heure.
  taches.programmer('credit-whatsapp-regularisation', 60 * 60_000, () => regularisationCreditWhatsapp.passe(), {
    immediat: true,
    enEchec: echecDeBalayage('credit-whatsapp-regularisation', 'sweeper:credit-whatsapp-regularisation'),
  });

  /**
   * Le plafond de sécurité de l'IA des Entreprises (Entreprise illimitée, lot B) : chaque heure, et une fois au
   * démarrage (la clé d'une Entreprise doit avoir son mois d'avance dès le déploiement), la clé Vercel de chacune
   * remontée, et Julien prévenu à 80 % puis à 100 % (`src/agent/plafond-ia.ts`).
   */
  taches.programmer('plafond-ia-entreprises', 60 * 60_000, async () => {
    await balayerPlafondsIa({
      acces: accesCreditIa,
      remonterPlafond: provisionCle ? (t) => remonterPlafondCle(provisionCle, t) : null,
      // Pas `alert`, limitée à une par clé et par cinq minutes : deux Entreprises au même seuil en perdraient une. Le
      // dédoublonnage est la table des marques, retirée si Telegram n'a pas pris le message.
      alerter: (texte) => sendTelegram(`[mba-${nomDuProcessus(config.WORKER_ROLE)}] ${texte}`),
    });
  }, { immediat: true, enEchec: echecDeBalayage('plafond-ia-entreprises', 'sweeper:plafond-ia') });

  /**
   * Balayage de reprise des campagnes gelées : `running`, des destinataires en attente, et aucun run qui
   * tourne. C'est ce qui arrive à chaque déploiement (worker tué en plein envoi) ; sans reprise, les rejeux
   * pg-boss s'épuisent et la campagne se fige pour toujours, sans erreur visible.
   *
   * « Aucun run ne tourne » se lit sur le verrou d'exécution, dont le bail court expire en deux minutes après
   * la mort d'un process. Il couvre aussi les campagnes au fil de l'eau, et ne relance que ce qui est
   * réellement à l'arrêt. Coût : une requête indexée par minute.
   */
  const repriseSweep = async (): Promise<void> => {
    const gelees = await repo.listCampagnesGelees();
    for (const c of gelees) {
      try {
        await relancerCampagne({ campaignId: c.id, tenantId: c.tenantId, pendingCount: c.pendingCount, ratePerMinute: c.ratePerMinute });
      } catch (err) {
        // Par campagne : une file qui refuse un job ne doit pas empêcher les autres de repartir.
        // eslint-disable-next-line no-console
        console.error(`reprise: enfilement impossible pour ${c.id}`, messageDe(err));
      }
    }
    // eslint-disable-next-line no-console
    if (gelees.length > 0) console.log(`reprise: ${gelees.length} campagne(s) relancée(s) après interruption`);
  };
  taches.programmer('campagnes-gelees', 60_000, repriseSweep, { immediat: true, enEchec: echecDeBalayage('reprise', 'sweeper:reprise', 'balayage de reprise des campagnes') });

  /**
   * Les abonnements du numéro fourni (lot 4) : à la suspension, l'alerte à Julien et l'e-mail aux admins ; 2 jours
   * avant la libération, le rappel ; à J+7, la libération (délié, résilié chez DIDWW) et ses avis ; et la levée des
   * pauses `numero_suspendu` d'un espace payé entre-temps. L'état se calcule sur des dates : ce balayage ne fait que les
   * gestes (`src/numero/balayage-abonnements.ts`).
   */
  const abonnementsDuNumero = new PgAbonnementsNumeroStore(pool);
  // Le Pro (lot 6, B2b) : l'annonce de la suite du numéro à sa fin prévue part de ce balayage.
  const abonnementsPro = new PgAbonnementsOffreStore(pool);
  const liberations = new PgLiberationStore(pool);
  // La clé DIDWW du worker (livraison B) : la même que l'API, limitée à l'adresse du VPS. Absente, une libération qui
  // doit résilier échoue, se signale, et se rejoue.
  const clientDidww = config.DIDWW_API_KEY ? creerClientDidww({ cle: config.DIDWW_API_KEY, url: config.DIDWW_API_URL }) : null;
  // Les avis passent par les e-mails du produit (lot 7) : réservés au journal, envoyés par la file `emails-produit`.
  const mailsAbonnement = creerAvisAbonnement({
    emettre: (e) => emetteurEmails.emettre(e),
    pageNumero: `${config.APP_URL.trim().replace(/\/+$/, '')}/connecter-whatsapp`,
    pageOffre: `${config.APP_URL.trim().replace(/\/+$/, '')}/offre`,
    avisDejaParti: (abonnementId, avis) => abonnementsDuNumero.avisDejaParti(abonnementId, avis),
    noterAvis: (abonnementId, avis) => abonnementsDuNumero.noterAvis(abonnementId, avis),
  });
  /**
   * La mise en sommeil des comptes de l'application WhatsApp Business (2026-10-22, `src/application/sommeil.ts`) : une
   * fois par heure, les comptes reliés sans message depuis `APPLICATION_SOMMEIL_JOURS` jours voient leur session fermée
   * par le service de connexions, et les admins sont prévenus. 0 l'éteint.
   */
  if (config.APPLICATION_SOMMEIL_JOURS > 0) {
    taches.programmer('application-sommeil', 60 * 60_000, async () => {
      const n = await endormirLesComptes({
        comptes: comptesApplication, client: clientApplication, emettre: (e) => emetteurEmails.emettre(e),
      }, config.APPLICATION_SOMMEIL_JOURS, new Date());
      // eslint-disable-next-line no-console
      if (n > 0) console.log(`application-sommeil : ${n} compte(s) mis en sommeil`);
    });
  }

  // L'e-mail d'aide à la connexion, au texte de l'échec (2026-12-22, `src/emails-produit/aide-connexion.ts`).
  const echecsConnexion = new PgEchecsConnexion(pool);
  taches.programmer('aide-connexion-email', 60_000, () => balayerAideParEmail({
    echecs: echecsConnexion,
    finis: finisChezMeta,
    emettre: (e) => emetteurEmails.emettre(e),
    pages: { numero: `${consoleEmails}/connecter-whatsapp`, support: `${consoleEmails}/support` },
    numeroRelie,
    numeroAssistant: (t) => numeroMontre({ espaceAide, agence: async (u) => (await offres.offreDe(u)).agence, comptes: comptesApplication }, t),
  }), { enEchec: echecDeBalayage('aide-connexion-email', 'sweeper:aide-connexion-email', 'balayage de l’e-mail d’aide à la connexion') });
  // Fini chez Meta, rien de relié dix minutes après : Julien est prévenu, une fois par marque (`src/account/fini-chez-meta.ts`).
  taches.programmer('fini-chez-meta-alerte', 60_000, () => alerterFinisSansRetour({
    finis: finisChezMeta,
    verrous: verrousCourts,
    alerter: (texte) => envoyerTelegram(`[mba-${nomDuProcessus(config.WORKER_ROLE)}] ${texte}`),
  }), { enEchec: echecDeBalayage('fini-chez-meta-alerte', 'sweeper:fini-chez-meta-alerte', 'alerte des connexions finies chez Meta sans retour') });
  // Une coexistence coupée par Meta qui tient encore trente minutes après, et que personne n'a dite (`src/emails-produit/coupure-coexistence.ts`).
  const coupuresADire = new PgCoupuresADire(pool);
  taches.programmer('coexistence-coupee-email', 60_000, () => balayerCoupures({
    ...avisDeCoupure,
    coupures: coupuresADire,
    adminsConnectes: (t) => emailsProduit.adminsConnectes(t),
  }), { enEchec: echecDeBalayage('coexistence-coupee-email', 'sweeper:coexistence-coupee-email', 'balayage de l’e-mail d’une coexistence coupée') });
  // Les relances d'une inscription sans suite (2026-12-23, `src/auth/relance-inscription.ts`) : trois heures, puis trois jours après.
  if (envoisResend !== null && consoleEmails !== '' && config.INSCRIPTION_RELANCES_PAR_JOUR > 0) {
    const { produit } = envoisResend;
    taches.programmer('inscription-relance', 10 * 60_000, () => relancerInscriptions({
      demandes: inscriptionsSansSuite,
      envoyer: (m) => produit(m),
      parJour: config.INSCRIPTION_RELANCES_PAR_JOUR,
      console: consoleEmails,
      baseApi: adressesPubliques(config.APP_URL, config.PUBLIC_API_URL).avecPrefixe,
      secret: config.AUTH_SECRET,
    }), { enEchec: echecDeBalayage('inscription-relance', 'sweeper:inscription-relance', 'relance des inscriptions sans suite') });
  }
  /**
   * L'essai gratuit sans carte (2026-12-17, `src/offres/fin-essai.ts`) : chaque minute, les essais échus (l'e-mail du retour
   * en Free, l'alerte) et ceux qui finissent dans deux jours (le rappel). L'offre elle-même suit la fin sans personne
   * (`offre_de_l_espace`) : ce balayage ne fait que prévenir.
   */
  const essaisSansCarte = new PgEssaisStore(pool);
  const optionsDeLaLigne = new PgOptionsCreditStore(pool);
  taches.programmer('essais-sans-carte', 60_000, async () => {
    const r = await balayerEssais({
      // L'essai en attente démarre à la connexion du numéro (2026-12-18), quel que soit le chemin qui l'a connecté.
      lancerEnAttente: () => essaisSansCarte.lancerEnAttente(JOURS_D_ESSAI),
      reclamerUneFin: () => essaisSansCarte.reclamerUneFin(),
      reclamerUnRappel: () => essaisSansCarte.reclamerUnRappel(),
      offreDe: async (t) => (await usageDesOffres.offreDe(t)).offre,
      optionVivante: async (t) => (await optionsDeLaLigne.vivante(t)) !== null,
      emettre: (e) => emetteurEmails.emettre(e),
      // Une clé par espace : la limite par clé ne fait taire que le rejeu du même espace, jamais un autre.
      alerter: async (texte, tenantId) => { alert(`essai-fini:${tenantId}`, texte); },
      lienOffre: `${config.APP_URL.trim().replace(/\/+$/, '')}/offre`,
    });
    // eslint-disable-next-line no-console
    if (r.lances + r.fins + r.rappels > 0) console.log(`essais-sans-carte : ${r.lances} lancé(s), ${r.fins} fin(s), ${r.rappels} rappel(s)`);
  }, { enEchec: echecDeBalayage('essais-sans-carte', 'sweeper:essais-sans-carte', 'balayage des essais sans carte') });

  /**
   * L'import de l'historique WhatsApp (2026-12-22, `src/historique-whatsapp/passe.ts`) : chaque minute, demander à Meta les
   * conversations des numéros qui y ont droit, puis écrire celles qui sont arrivées. Absent en DRY_RUN : il appelle Meta.
   */
  if (!dryRun) {
    const historiques = new PgHistoriqueWhatsAppStore(pool, {
      contacts: contactStore,
      conservationJours: (t) => inboxStore.conservationJours(t, config.CONVERSATION_RETENTION_DAYS),
    });
    const inscriptionMeta = new MetaEmbeddedSignupClient(config.META_APP_ID, config.META_APP_SECRET, config.META_GRAPH_VERSION);
    taches.programmer('historique-whatsapp', 60_000, async () => {
      const r = await passerHistoriques({
        store: historiques,
        jeton: async (waba) => (await metaCredentials.resolveForWaba(waba)).token,
        demander: (numero, jeton, type) => inscriptionMeta.demanderSynchronisation(numero, jeton, type),
        alerter: alert,
      });
      return r.demandees + r.finies + r.closes;
    }, { enEchec: echecDeBalayage('historique-whatsapp', 'sweeper:historique-whatsapp', 'import de l’historique WhatsApp') });
  }

  /**
   * Le crédit des agences (0389, `src/agences/passe.ts`) : chaque minute, les mois commencés se débitent et ceux qui ne se renouvellent
   * pas finissent. Une fois par heure, ce qui approche se dit aussi, à toutes.
   */
  const comptesAgence = new PgComptesAgenceStore(pool);
  let minutesDesAgences = 0;
  taches.programmer('mois-agence', 60_000, () => passerLesAgences({ comptes: comptesAgence, alertes: alertesAgence }, minutesDesAgences++ % 60 === 0),
    { immediat: true, enEchec: echecDeBalayage('mois-agence', 'sweeper:mois-agence', 'débit du crédit des agences') });

  // Le dégel des campagnes (comptes, 0397) suit le même tour : aucune écriture ne dit qu'une formule couvre de nouveau un numéro.
  // L'offre s'y lit à la source (`gelNumerosALaSource`) : une lecture en échec garde la pause, elle ne la lève pas.
  taches.programmer('abonnements-numero', 15 * 60_000, async () => (await balayerAbonnements({
    aSurveiller: () => abonnementsDuNumero.aSurveiller(),
    etat: (t) => abonnementsDuNumero.etatDeLEspace(t),
    avisDejaParti: (abonnementId, avis) => abonnementsDuNumero.avisDejaParti(abonnementId, avis),
    noterAvis: (abonnementId, avis) => abonnementsDuNumero.noterAvis(abonnementId, avis),
    // Pas `alert`, limitée à une par clé et par cinq minutes : deux suspensions rapprochées en perdraient une. Le
    // dédoublonnage est la table des avis, notée seulement si Telegram a pris le message.
    alerter: (texte) => sendTelegram(`[mba-${nomDuProcessus(config.WORKER_ROLE)}] ${texte}`),
    mails: mailsAbonnement,
    liberer: (t, abonnementId) => liberations.liberer(t, abonnementId, {
      resilier: clientDidww ? (didId) => clientDidww.resilier(didId) : null,
      // La filière application : notre appareil lié se retire du téléphone avant la résiliation (2026-10-22).
      retirerApplication: async (compteId) => {
        const r = clientApplication ? await clientApplication.retirer(compteId) : { ok: false as const, raison: 'service_injoignable' as const };
        if (!r.ok) throw new Error(`retrait de l’appareil lié refusé (${r.raison}) : la libération se rejouera`);
      },
    }),
    // Un numéro rendu à la réserve va d'abord à l'abonné qui attend le sien, comme une déclaration dans /ops. Au mieux :
    // `servirLAttente` ne lève pas, la libération et les alertes de l'espace ne dépendent pas de lui.
    servirAbonneEnAttente: async (sauf) => {
      await servirLAttente({ numeros: numerosFournisStore, abonnements: abonnementsDuNumero }, sauf, 'liberation');
    },
    espacesEnPauseSuspension: () => numeroDelieStore.espacesEnPauseSuspension(),
    leverPausesSuspension: (t) => numeroDelieStore.leverPausesSuspension(t),
    prosAAnnoncer: () => abonnementsPro.aAnnoncer(),
    noterAnnonce: (abonnementId) => abonnementsPro.noterAnnonce(abonnementId),
  })) + await leverLesPausesDuGel({
    espacesEnPause: () => numeroDelieStore.espacesEnPauseGel(),
    gel: gelNumerosALaSource,
    leverPauses: (t) => numeroDelieStore.leverPausesGel(t),
  }), { immediat: true, enEchec: echecDeBalayage('abonnements-numero', 'sweeper:abonnements-numero', 'balayage des abonnements du numéro') });

  /**
   * L'intégration Calendly (plan 2026-12-04-integration-calendly.md, tâche 7) : la surveillance des abonnements et le
   * rattrapage, toutes les 15 minutes, UNE copie à la fois (verrou du magasin). Le traitement d'un invité est celui de
   * l'API (`src/calendly/traitement.ts`), câblé ici avec les mêmes sources. Le magasin entier : ses méthodes lisent
   * `this.pool`.
   */
  const calendlyStore = new PgCalendlyStore(pool);
  taches.programmer('calendly-surveillance', 15 * 60_000, async () => {
    await calendlyStore.avecVerrouSurveillance(() => surveillerComptes({
      magasin: calendlyStore,
      http: fetchCalendly,
      chiffrer: (clair) => encryptSecret(clair, config.ENCRYPTION_KEY),
      dechiffrer: (chiffre) => decryptSecret(chiffre, config.ENCRYPTION_KEY),
      baseApi: config.PUBLIC_API_URL,
      traitement: {
        magasin: calendlyStore,
        consoleOuverte: async (t) => (await offres.offreDe(t)).droits.fonctions.has('console'),
        fuseauDe: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
        // L'événement part DANS la transaction de la fiche, par le numéro qu'elle y a lu (`traiterInvite`, `waIdOf`).
        enfilerEvenement: (tenantId, waId, declencheur, dansLaTransaction) => enfilerEvenementAutomation(
          queue, { tenantId, event: { kind: 'calendly', waId, declencheur } } satisfies AutomationEventJob, undefined, dansLaTransaction,
        ),
      },
      journal: journalAppels,
      // eslint-disable-next-line no-console
      log: (m) => console.warn(m),
    }, new Date()));
  }, { enEchec: echecDeBalayage('calendly-surveillance', 'sweeper:calendly', 'surveillance des abonnements Calendly') });

  /**
   * La reprise des numéros fournis qui n'ont jamais servi (plan du 2026-11-18, `src/numero/reprise-inutilises.ts`) : toutes
   * les heures, un numéro attribué depuis 24 h sans avoir servi revient au stock, va d'abord à l'abonné qui attend le
   * sien, et Julien le lit sur Telegram. Le magasin entier, jamais une méthode détachée (elles lisent `this.pool`).
   */
  taches.programmer('numeros-inutilises', 60 * 60_000, () => reprendreLesNumerosInutilises({
    numeros: numerosFournisStore,
    servirLAttente: (sauf) => servirLAttente({ numeros: numerosFournisStore, abonnements: abonnementsDuNumero }, sauf, 'inutilise'),
    alerter: (texte) => sendTelegram(`[mba-${nomDuProcessus(config.WORKER_ROLE)}] ${texte}`),
  }), { immediat: true, enEchec: echecDeBalayage('numeros-inutilises', 'sweeper:numeros-inutilises', 'reprise des numéros inutilisés') });

  // Balayage de réveil des parcours endormis sur un bloc Attente arrivé à échéance. La granularité du délai
  // vaut cet intervalle (une attente de 5 min repart entre 5 et 6 min, ce que l'UI annonce comme « environ »).
  // La garde de ré-entrance du registre évite qu'une passe lente voie la suivante re-réclamer des runs dont
  // le bail a expiré.
  const wakeSweep = async (): Promise<void> => {
    const n = await runWorkflowWakeSweep({
      // Le dépôt porte aussi les blocs Question restés sans réponse, dont l'échéance vit sur un run `waiting`,
      // invisible du claim des dormants : sans eux, la sortie « pas de réponse » ne partirait jamais.
      runs: runStore,
      executor: workflowExecutor,
    });
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`wake-sweep: ${n} parcours repris après attente`);
  };
  taches.programmer('reveil-parcours', config.WORKFLOW_WAKE_SWEEP_INTERVAL_MS, wakeSweep, { immediat: true, enEchec: echecDeBalayage('wake-sweep', 'sweeper:wake') });

  /**
   * Balayage des tours d'agent morts en vol. Monté hors du bloc `if (gatewayAgent)` exprès : il nettoie quand
   * le chemin de l'agent est cassé, et le suspendre à la clé de Gateway éteindrait le filet le jour d'une
   * rotation de clé ratée. Inerte sans agent (aucune session ne porte de tour en vol).
   */
  const toursBloquesSweep = async (): Promise<void> => {
    await runTourBloqueSweep({
      reclamer: (age, limite) => agentSessions.reclamerToursBloques(age, limite, SORTIE_ECHEC),
      // Le parcours reprend par la branche réellement due, portée par la ligne réclamée : `sortie:echec` pour
      // une session encore `en_cours`, la sortie déjà décidée pour une session close dont l'application a échoué.
      // La session est déjà close : `sortirDuBlocAgent` ne fait qu'avancer le run, et rien s'il a déjà avancé.
      sortir: (t) => workflowExecutor.sortirDuBlocAgent(t.tenantId, t.waId, t.sessionId, t.sortie).then(() => {}),
      // La sortie est passée : la marque tombe et la ligne cesse d'être réclamable. Sinon la même session
      // reviendrait à chaque passage, et le compte annoncerait des parcours remis en route qui l'étaient déjà.
      sortieAppliquee: (t) => agentSessions.sortieAppliquee(t.tenantId, t.sessionId),
      // eslint-disable-next-line no-console
      log: (m) => console.warn(m),
    });
  };
  taches.programmer('tours-agent-bloques', 60_000, toursBloquesSweep, { immediat: true, enEchec: echecDeBalayage('tours-bloques-sweep', 'sweeper:tours-bloques') });

  // Auto-relance des échecs : 131049 (le matin à l'heure de l'espace, au plus 72 h après l'échec, 1 relance) +
  // 131026 (1 relance puis injoignable au 2e échec). Ne touche que ce que la campagne autorise (sa case « Réessayer »),
  // ou, pour une campagne ancienne, le réglage d'espace `auto_retry_enabled` (`listAutoRetry`, `src/campaign/store.pg.ts`).
  // Monté sans condition : ces relances n'ont rien à voir avec un CRM, seul l'appel HubSpot est conditionnel.
  {
    // L'ordre « flag puis clôture » de `runRetrySweep` suppose un flag qui peut échouer. Sans HubSpot, il
    // devient un no-op qui réussit (rien à flaguer), jamais un no-op qui lève, qui bloquerait la clôture des
    // injoignables de tous les espaces sans CRM.
    const flagUnreachable = config.HUBSPOT_SERVICE_URL
      // Lot 1bis : le client a pu éteindre ce signal (`flagSelonLeChoix`).
      ? flagSelonLeChoix(
          async (tenantId) => (await settingsStore.lireChoixHubspot(tenantId)).injoignable,
          (tenantId, e164) => flagContactUnreachable({ baseUrl: config.HUBSPOT_SERVICE_URL, secret: config.HUBSPOT_SERVICE_SECRET, transport }, tenantId, e164),
        )
      : async (): Promise<void> => {};
    const retrySweep = async (): Promise<void> => {
      const res = await runRetrySweep({
        // Le matin de chaque espace, dans SON fuseau, le même que ses heures d'ouverture ci-dessous.
        isMorningWindow: async (tenant: string) => matinDansLeFuseau(new Date(), (await settingsStore.horairesEffectifs(tenant)).timezone),
        list131049: () => repo.listRetry131049(Date.now()),
        // La bascule d'étage y passe aussi : seules les campagnes à repli sont candidates.
        repo,
        // L'expiration est dimensionnée, comme pour les autres enfileurs de cette file : au défaut de 15 min, une
        // relance de plus de ~450 destinataires (à 30/min) expirerait en plein envoi, pg-boss la rejouerait, et le
        // run parallèle doublerait le débit réel.
        enqueueRun: async (id) => {
          const sizing = await repo.getRunSizing(id);
          // Campagne introuvable (supprimée entre la liste et la relance) : rien à réenfiler.
          if (!sizing) return;
          await relancerCampagne({ campaignId: id, ...sizing });
        },
        flagUnreachable,
        noterJoignabilite: noterJoignabiliteContact,
        // L'horaire du rattrapage, distinct de celui de l'envoi initial (`business_hours_only`, lu par le moteur) :
        // ici c'est l'espace qui parle ; la campagne dit seulement si elle s'en affranchit
        // (`rattrapage_hors_horaires`), réponse qui voyage avec le destinataire.
        fenetreOuverte: async (tenant: string) => {
          const s = await settingsStore.horairesEffectifs(tenant);
          return fenetreDeRattrapageOuverte(new Date(), s.timezone, s.businessHours);
        },
      });
      // eslint-disable-next-line no-console
      if (res.retried > 0 || res.flagged > 0 || res.bascules > 0) console.log(`retry-sweep: ${res.retried} relancé(s), ${res.flagged} injoignable(s), ${res.bascules} bascule(s) d'étage`);
    };
    taches.programmer('auto-relance-echecs', config.AUTO_RETRY_SWEEP_INTERVAL_MS, retrySweep, { immediat: true, enEchec: echecDeBalayage('retry-sweep', 'sweeper:retry') });
  }

  // Balayage de contrôle : rend la main quand plus personne ne s'occupe d'une conversation. Meta n'a aucun
  // release automatique : sans lui, un opérateur qui ferme son onglet (ou un worker qui meurt) gèlerait la
  // conversation indéfiniment.
  const controlSweep = async (): Promise<void> => {
    const rendues = await runControlSweep({
      inbox: inboxStore,
      // Défauts du serveur, appliqués aux clients qui n'ont rien réglé.
      timeouts: { app_human: config.CONTROL_HUMAN_TIMEOUT_MS, mba: config.CONTROL_MBA_TIMEOUT_MS, app_workflow: config.CONTROL_WORKFLOW_TIMEOUT_MS },
      // Le réglage par client du gel humain (combien de temps on laisse un opérateur travailler tranquille), et
      // la destination : l'agent de Meta chez les clients dont il est le répondeur (mode `mba`), le scénario ailleurs.
      reglages: settingsStore,
      // Le geste qui rend le fil : Meta d'abord, et un refus, une absence de numéro ou un fil de test n'écrivent
      // rien (la conversation reste visible dans « À traiter », et le balayage repasse).
      fil,
    });
    // eslint-disable-next-line no-console
    if (rendues > 0) console.log(`control-sweep: ${rendues} conversation(s) rendue(s) au scénario`);
  };
  taches.programmer('reprise-controle', config.CONTROL_SWEEP_INTERVAL_MS, controlSweep, { immediat: true, enEchec: echecDeBalayage('control-sweep', 'sweeper:control') });

  // Passage de main de l'agent selon les heures d'ouverture. Meta n'a aucune notion d'horaires : sans ce
  // balayage, un agent qui passe la main la passe aussi à 3 h du matin (« un conseiller arrive » quand
  // personne n'est là). Ne concerne que les tenants ayant choisi ce mode.
  const handoffSweep = async (): Promise<void> => {
    const bascules = await reconcilierHandoffSurHoraires({ reglages: settingsStore, numeros: repo, meta: metaFactory });
    // eslint-disable-next-line no-console
    if (bascules > 0) console.log(`handoff-sweep: ${bascules} tenant(s) basculé(s) sur les heures d'ouverture`);
  };
  taches.programmer('handoff-mba', config.CONTROL_SWEEP_INTERVAL_MS, handoffSweep, { immediat: true, enEchec: echecDeBalayage('handoff-sweep', 'sweeper:handoff') });

  // L'audience de l'agent de Meta suit le répondeur de chaque espace (`src/mba/audience.ts`, 2026-11-20) : le filet de
  // l'alignement au geste, au démarrage puis toutes les 15 min. Une lecture des réglages chez Meta par espace relié.
  // UNE instance pour la vie du processus : elle se souvient des espaces mis de côté après un refus de Meta (403).
  const realignerLesAudiences = creerRealignementDesAudiences({
    reglages: settingsStore,
    offres: usageDesOffres,
    numero: (t) => repo.getTenantPhoneNumberId(t),
    client: (t) => metaFactory.mbaClientForTenant(t),
  });
  const audienceSweep = async (): Promise<void> => {
    const ecrites = await realignerLesAudiences();
    // eslint-disable-next-line no-console
    if (ecrites > 0) console.log(`audience-sweep: ${ecrites} audience(s) réalignée(s)`);
  };
  taches.programmer('audience-mba', 15 * 60 * 1000, audienceSweep, { immediat: true, enEchec: echecDeBalayage('audience-sweep', 'sweeper:audience') });

  // Purge des clés d'idempotence API plus vieilles que leur durée de vie (`DUREE_CLE_IDEMPOTENCE_MS`), la
  // même que celle du claim : une purge plus courte ferait envoyer deux fois.
  const idempotencySweep = async (): Promise<number> => {
    const n = await idempotencyStore.sweepOlderThan(DUREE_CLE_IDEMPOTENCE_MS);
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`idempotency-sweep: ${n} clé(s) d'idempotence purgée(s)`);
    return n;
  };
  taches.programmer('idempotence-api', 60 * 60 * 1000, idempotencySweep, { immediat: true, enEchec: echecDeBalayage('idempotency-sweep', 'sweeper:idempotency') });

  // Le oui d'un envoi à une personne (lot 1 du CSM virtuel, B8) garde son numéro et ses valeurs le temps du clic : un oui
  // fermé les perd en se fermant (`terminer`), un bouton expiré ou un clic trop ancien pour reprendre les perd ici.
  const misesEnLigne = new PgMisesEnLigne(pool);
  const misesEnLigneSweep = async (): Promise<number> => {
    const n = await misesEnLigne.expurgerEchues();
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`mises-en-ligne-sweep: ${n} envoi(s) effacé(s) de leur destinataire`);
    return n;
  };
  taches.programmer('mises-en-ligne-expurgees', 60 * 60 * 1000, misesEnLigneSweep, { immediat: true, enEchec: echecDeBalayage('mises-en-ligne-sweep', 'sweeper:mises-en-ligne') });

  // Les événements Shopify (0246) : le dédoublonnage et les chiffres de la carte portent sur 30 jours, et Shopify ne
  // réessaie pas un webhook au-delà de 48 h.
  const evenementsShopify = new PgShopifyStore(pool, config.ENCRYPTION_KEY);
  const joignabiliteShopify = new PgJoignabiliteStore(pool);
  const shopifySweep = async (): Promise<number> => {
    const n = await evenementsShopify.purgerEvenements(30);
    // Les paniers (lot 2) portent le téléphone d'un client qui n'a peut-être rien commandé : une semaine, pas plus.
    const p = await evenementsShopify.purgerPaniers(7);
    // La joignabilité des commandes (0310, segments Shopify, lot 2b) : jamais expédiée à 60 jours, toute ligne à 400.
    // Au mieux et APRÈS les paniers : sa table absente (migration non bloquante) n'arrête pas leur purge.
    const j = await joignabiliteShopify.purger().catch((err: unknown) => {
      journaliser('warn', 'shopify_joignabilite_en_echec', { quoi: 'purge', erreur: messageDe(err) });
      return { commandes: 0, envois: 0 };
    });
    // La relecture quotidienne des étiquettes Shopify (segments Shopify enrichis, lot 6b) : les espaces dont le marchand a
    // ALLUMÉ la synchronisation, en Pro et au-dessus, jamais toutes les boutiques. Au mieux et APRÈS les purges : une panne
    // de la relecture n'arrête pas leur purge.
    const e = await relancerEtiquettesDues(depsEtiquettes).catch((err: unknown) => {
      journaliser('warn', 'shopify_etiquettes_en_echec', { quoi: 'relecture', erreur: messageDe(err) });
      return 0;
    });
    // eslint-disable-next-line no-console
    if (n + p + e > 0) console.log(`shopify-sweep: ${n} événement(s) et ${p} panier(s) Shopify purgé(s), ${e} synchronisation(s) des étiquettes relancée(s)`);
    return n + p + j.commandes + j.envois + e;
  };
  taches.programmer('shopify-evenements', 60 * 60 * 1000, shopifySweep, { immediat: true, enEchec: echecDeBalayage('shopify-sweep', 'sweeper:shopify') });

  // La relecture quotidienne des segments Klaviyo (intégration Klaviyo, lot B) : les espaces branchés hors Free qui suivent
  // un segment, une synchronisation au plus toutes les 24 h. Une passe par heure ; jamais tous les espaces d'un coup.
  const klaviyoSweep = async (): Promise<number> => {
    const n = await relancerKlaviyoDues(depsKlaviyo);
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`klaviyo-relecture: ${n} synchronisation(s) des segments Klaviyo relancée(s)`);
    return n;
  };
  taches.programmer('klaviyo-relecture', 60 * 60 * 1000, klaviyoSweep, { immediat: true, enEchec: echecDeBalayage('klaviyo-relecture', 'sweeper:klaviyo') });

  // RGPD : le dernier payload d'un webhook entrant est du JSON tiers, potentiellement personnel. Il ne sert
  // qu'au mapping dans l'écran et au débogage ; après une semaine sans appel, il est effacé.
  const webhookPayloadSweep = async (): Promise<number> => {
    const n = await webhookStore.purgeStalePayloads(config.WEBHOOK_PAYLOAD_RETENTION_DAYS);
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`webhook-payload-sweep: ${n} payload(s) dormant(s) effacé(s)`);
    return n;
  };
  taches.programmer('retention-payloads-webhooks', 6 * 60 * 60 * 1000, webhookPayloadSweep, { immediat: true, enEchec: echecDeBalayage('webhook-payload-sweep', 'sweeper:webhook-payload') });

  // RGPD et croissance : `webhook_events` garde le payload complet de chaque événement Meta (texte des
  // messages, numéros). Elle ne sert qu'à l'idempotence (quelques minutes) et au débogage ; passé la
  // rétention, elle ne garde plus que des données personnelles. Toutes les heures : la purge est bornée par
  // passage (ni verrou long ni WAL gonflé), une première purge s'étale donc sur plusieurs passages.
  const webhookEventsSweep = async (): Promise<number> => {
    const n = await eventStore.purgeOlderThan(config.WEBHOOK_EVENTS_RETENTION_DAYS);
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`webhook-events-sweep: ${n} événement(s) Meta effacé(s) (rétention ${config.WEBHOOK_EVENTS_RETENTION_DAYS} j)`);
    return n;
  };
  taches.programmer('retention-evenements-meta', 60 * 60 * 1000, webhookEventsSweep, { immediat: true, enEchec: echecDeBalayage('webhook-events-sweep', 'sweeper:webhook-events') });

  /**
   * Les agrégats journaliers, écrits avant que la purge n'efface ce qui les produit.
   *
   * 🔴 L'ordre est mécanique : supprimer une conversation supprime son analyse en cascade, et une analyse non
   * agrégée est perdue pour toujours. Le balayage est donc attendu ici, et la purge ne part pas s'il a
   * échoué. Un seul passage recalcule chaque journée encore présente, de tous les espaces, en
   * `on conflict do update` : idempotent et rejouable.
   *
   * Une tâche programmée, pas une file pg-boss (l'inscrire dans `BASE_QUEUES` ferait chercher à `/ops` une
   * file inexistante). Fenêtre : 400 jours au minimum (au-delà de la plage maximale d'un écran, 366), et
   * jusqu'au plus ancien jour encore présent s'il est plus vieux (rétention réglée jusqu'à 3650 jours, ou
   * purge suspendue) : sinon ces analyses seraient effacées sans avoir été agrégées. Le coût ne grandit que
   * quand le risque existe.
   */
  const conversationStatsStore = new PgConversationStatsStore(pool, true, config.CONVERSATION_RETENTION_DAYS);
  const agregatsSweep = async (): Promise<number> => {
    const jusqua = todayParis();
    const plancher = addDays(jusqua, -400);
    // `null` = aucune analyse en base, rien à agréger plus loin que le plancher.
    const plusAncien = await conversationStatsStore.plusAncienJourAnalyse();
    const depuis = plusAncien !== null && plusAncien < plancher ? plusAncien : plancher;
    return conversationStatsStore.ecrireAgregats({ from: depuis, to: jusqua });
  };

  /**
   * Ce drapeau est la garde : l'échec du balayage empêche réellement la purge (un `catch` qui l'affirmerait
   * en commentaire la laisserait partir). Le worker démarre quand même : seule l'opération irréversible est
   * suspendue.
   *
   * ⚠️ Ce balayage du démarrage tourne HORS du registre, donc le filtre de `tachesDuRole` ne l'atteint pas :
   * il se garde par le nom de la minuterie qu'il précède. Sans ça, le rôle `analyse` le jouait à chaque
   * démarrage (une écriture en base pour rien, et une alerte « purge suspendue » sur un rôle qui ne purge pas).
   */
  let agregatsAJour = false;
  if (minuterieDuRole('agregats-analyse', config.WORKER_ROLE)) {
    // Mesurée à la main, sous le nom de la minuterie : hors du registre, et la périodique ne tombe que six heures après
    // le démarrage, donc sans ceci la carte de `/ops` ne verrait ce balayage que les jours sans déploiement.
    const debut = performance.now();
    try {
      const n = await agregatsSweep();
      agregatsAJour = true;
      mesureTaches.noter('agregats-analyse', performance.now() - debut, n, true);
      // eslint-disable-next-line no-console
      if (n > 0) console.log(`agregats-analyse: ${n} journee(s) ecrite(s) ou mise(s) a jour`);
    } catch (err) {
      mesureTaches.noter('agregats-analyse', performance.now() - debut, null, false);
      // eslint-disable-next-line no-console
      console.error('agregats-analyse erreur:', messageDe(err));
      alert('sweeper:agregats-analyse', `agregats-analyse en echec, la purge des conversations est SUSPENDUE pour ce demarrage : ${messageDe(err)}`);
    }
  }
  taches.programmer('agregats-analyse', 6 * 60 * 60 * 1000, async () => {
    try {
      const n = await agregatsSweep();
      agregatsAJour = true;
      // eslint-disable-next-line no-console
      if (n > 0) console.log(`agregats-analyse: ${n} journee(s) ecrite(s) ou mise(s) a jour`);
      return n;
    } catch (err) {
      // Le drapeau retombe : un balayage en échec suspend la purge à tout moment, pas seulement au démarrage.
      agregatsAJour = false;
      // eslint-disable-next-line no-console
      console.error('agregats-analyse erreur:', messageDe(err));
      alert('sweeper:agregats-analyse', `agregats-analyse en echec, la purge des conversations est SUSPENDUE : ${messageDe(err)}`);
      // Relancée pour que la mesure la compte en échec ; journal et alerte sont déjà faits.
      throw err;
    }
  }, { enEchec: () => {} });
  // RGPD : les conversations et, par cascade, leurs messages et leur analyse. La rétention la plus lourde de
  // conséquence du dépôt (elle efface du contenu que le client voit dans son inbox) : d'où une durée quatre
  // fois supérieure au plancher demandé, et un journal du nombre effacé à chaque passage. Toutes les heures, par
  // lots enchaînés jusqu'à épuisement ou au budget de la passe (lot 14) : un lot par passage toutes les 6 heures
  // plafonnait l'effacement à 2 000 conversations par jour, et au-delà la conservation n'était plus tenue.
  const conversationSweep = async (): Promise<number | undefined> => {
    /**
     * La seule opération irréversible du dépôt ne part pas sans sa contrepartie : si les agrégats n'ont pas été
     * écrits, effacer une conversation détruirait son analyse en cascade, sans trace. On saute ce passage : une
     * heure de retard ne coûte rien, un effacement ne se rattrape pas.
     */
    if (!agregatsAJour) {
      // eslint-disable-next-line no-console
      console.warn('conversation-retention-sweep: SAUTE, les agregats journaliers ne sont pas a jour.');
      return undefined;
    }
    const n = await purgerJusquAEpuisement(
      () => inboxStore.purgeConversationsOlderThan(config.CONVERSATION_RETENTION_DAYS),
      { taille: PURGE_CONVERSATIONS_PAR_LOT, budgetMs: BUDGET_PURGE_CONVERSATIONS_MS },
    );
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`conversation-retention-sweep: ${n} conversation(s) effacée(s) (rétention ${config.CONVERSATION_RETENTION_DAYS} j)`);
    return n;
  };
  taches.programmer('retention-conversations', 60 * 60 * 1000, conversationSweep, { immediat: true, enEchec: echecDeBalayage('conversation-retention-sweep', 'sweeper:conversation-retention') });

  /**
   * 🔴 LES CONTACTS SANS MESSAGE DEPUIS X JOURS (décision de Julien du 2026-12-07, `src/crm/contacts-inactifs.ts`) : en
   * Business et en Entreprise, un espace qui a réglé X voit effacer chaque contact dont aucune conversation n'a de message
   * depuis X jours, avec sa conversation, ses messages et son analyse. Suspendue comme la purge des conversations tant que
   * les agrégats ne sont pas à jour (`agregatsAJour`), pour la même raison : l'analyse part avec la conversation. Même
   * rôle, donc (`TACHES_PAR_ROLE`). Après chaque lot, le retrait chez Meta et la trace de l'espace, chacun isolé.
   */
  const contactsInactifsSweep = async (): Promise<number | undefined> => {
    // Le levier d'urgence de la purge des conversations (`CONVERSATION_RETENTION_DAYS` à 0) arrête aussi celle-ci : les deux
    // effacent sans retour, un seul geste les suspend (relecture du lot).
    if (!(config.CONVERSATION_RETENTION_DAYS > 0)) {
      // eslint-disable-next-line no-console
      console.warn('contacts-inactifs-sweep: SAUTE, la purge des conversations est arretee (CONVERSATION_RETENTION_DAYS).');
      return undefined;
    }
    if (!agregatsAJour) {
      // eslint-disable-next-line no-console
      console.warn('contacts-inactifs-sweep: SAUTE, les agregats journaliers ne sont pas a jour.');
      return undefined;
    }
    const n = await purgerLesContactsInactifs({
      espaces: () => contactStore.espacesAContactsInactifs(),
      // La conservation de l'espace, relue à chaque lot : un X qui la dépasse ne purge rien (`purgerInactifs`).
      purger: async (tenant, max) => contactStore.purgerInactifs(tenant, max, await inboxStore.conservationJours(tenant, config.CONVERSATION_RETENTION_DAYS)),
      apres: async (tenant, fait) => {
        if (fait.listeAgent.length > 0) {
          await tenter('contacts sans message : retrait chez Meta en échec', () => listeDeLAgent.oublierChezMeta(tenant, fait.listeAgent));
        }
        await tenter('contacts sans message : trace ignorée', () => auditStore.record(
          tenant, { userId: null, email: null }, 'contacts.inactifs_effaces', { kind: 'tenant', id: tenant },
          { nombre: fait.ids.length, contactIds: fait.ids, jours: fait.jours, effacement: fait.effacement },
        ));
      },
    }, { taille: PURGE_CONTACTS_INACTIFS_PAR_LOT, budgetMs: BUDGET_PURGE_CONTACTS_INACTIFS_MS });
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`contacts-inactifs-sweep: ${n} contact(s) sans message effacé(s)`);
    return n;
  };
  taches.programmer('retention-contacts-inactifs', 60 * 60 * 1000, contactsInactifsSweep, { immediat: true, enEchec: echecDeBalayage('contacts-inactifs-sweep', 'sweeper:contacts-inactifs') });

  /**
   * Les dernières tables qui grossissaient sans fin, en un balayage à étapes indépendantes (chacune son
   * `try` : une purge refusée n'empêche pas les autres). Les événements de blocs sont anonymisés, jamais
   * supprimés (ils sont la mesure des tableaux, sans statistique rétroactive) ; les parcours terminés, les
   * clics et le journal sont supprimés, personne ne les relit.
   */
  const retentionSweep = async (): Promise<number> => {
    // La somme des lignes de toutes les étapes, rendue au registre qui la mesure (une étape en échec compte zéro).
    let total = 0;
    const enEchec: string[] = [];
    const etape = async (nom: string, quoi: string, faire: () => Promise<number>): Promise<void> => {
      try {
        const n = await faire();
        total += n;
        // eslint-disable-next-line no-console
        if (n > 0) console.log(`retention-sweep: ${n} ${quoi}`);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`retention-sweep (${nom}) erreur:`, messageDe(err));
        enEchec.push(nom);
        alert(`sweeper:retention:${nom}`, `retention-sweep ${nom} en échec : ${messageDe(err)}`);
      }
    };
    await etape('blocs', `événement(s) de bloc anonymisé(s) (au-delà de ${config.NODE_EVENTS_ANONYMISATION_DAYS} j)`,
      () => nodeEventStore.anonymiserAnciens(config.NODE_EVENTS_ANONYMISATION_DAYS));
    await etape('parcours', `parcours terminé(s) effacé(s) (au-delà de ${config.WORKFLOW_RUNS_RETENTION_DAYS} j)`,
      () => runStore.purgeTerminesOlderThan(config.WORKFLOW_RUNS_RETENTION_DAYS));
    await etape('clics', `clic(s) tracé(s) effacé(s) (au-delà de ${config.TRACKED_CLICKS_RETENTION_DAYS} j)`,
      () => trackedLinkStore.purgeClicsOlderThan(config.TRACKED_CLICKS_RETENTION_DAYS));
    await etape('audit', `entrée(s) de journal effacée(s) (au-delà de ${config.AUDIT_LOG_RETENTION_DAYS} j)`,
      () => auditStore.purgeOlderThan(config.AUDIT_LOG_RETENTION_DAYS));
    await etape('audit-origine', `IP et navigateur vidés du journal (au-delà de ${config.AUDIT_ORIGINE_RETENTION_DAYS} j)`,
      () => auditStore.effacerOrigine(config.AUDIT_ORIGINE_RETENTION_DAYS));
    await etape('audit-archive', `ligne(s) du journal d’un espace supprimé effacée(s) (au-delà de ${config.AUDIT_ARCHIVE_RETENTION_DAYS} j après l’archivage)`,
      () => auditStore.purgerArchive(config.AUDIT_ARCHIVE_RETENTION_DAYS));
    // Les échecs d'avance sont de l'exploitation, pas une preuve : ils se purgent sur leur propre rétention.
    await etape('avances', `échec(s) d’avance effacé(s) (au-delà de ${config.AVANCE_ECHECS_RETENTION_DAYS} j)`,
      () => erreursLivraison.purgeEchecsAvanceOlderThan(config.AVANCE_ECHECS_RETENTION_DAYS));
    // Les échecs de messages libres : même nature, même rétention que les échecs d'avance.
    await etape('messages', `échec(s) de message libre effacé(s) (au-delà de ${config.AVANCE_ECHECS_RETENTION_DAYS} j)`,
      () => echecsMessages.purgerAvant(config.AVANCE_ECHECS_RETENTION_DAYS));
    await etape('pool', `minute(s) d’attente du pool effacée(s) (au-delà de ${config.POOL_ATTENTES_RETENTION_DAYS} j)`,
      () => poolAttentesStore.purgeOlderThan(config.POOL_ATTENTES_RETENTION_DAYS));
    // Les séances du CSM de la console (lot 4) : leur fil peut porter ce que les outils ont lu d'un contact.
    await etape('csm', `séance(s) du CSM de la console effacée(s) (sans activité depuis ${config.CSM_SEANCES_RETENTION_DAYS} j)`,
      () => new PgSeanceCsmStore(pool).purgerInactives(config.CSM_SEANCES_RETENTION_DAYS));
    await etape('latences', `fenêtre(s) de latence HTTP effacée(s) (au-delà de ${RETENTION_LATENCES_JOURS} j)`,
      () => httpLatencesStore.purgeOlderThan(RETENTION_LATENCES_JOURS));
    await etape('http-espaces', `fenêtre(s) de charge par espace effacée(s) (au-delà de ${RETENTION_HTTP_ESPACES_JOURS} j)`,
      () => httpEspacesStore.purgeOlderThan(RETENTION_HTTP_ESPACES_JOURS));
    await etape('taches', `heure(s) de mesure des tâches effacée(s) (au-delà de ${RETENTION_TACHES_JOURS} j)`,
      () => mesuresTachesStore.purgeOlderThan(RETENTION_TACHES_JOURS));
    await etape('files', `heure(s) de latence des files effacée(s) (au-delà de ${RETENTION_FILES_HEURES_JOURS} j)`,
      () => mesuresFilesStore.purgeOlderThan(RETENTION_FILES_HEURES_JOURS));
    await etape('memoire', `heure(s) de mémoire des workers effacée(s) (au-delà de ${RETENTION_MEMOIRE_WORKERS_JOURS} j)`,
      () => memoireWorkersStore.purgeOlderThan(RETENTION_MEMOIRE_WORKERS_JOURS));
    await etape('alertes-capacite', `alerte(s) de Santé effacée(s) (au-delà de ${RETENTION_ALERTES_JOURS} j)`,
      () => seuilsStore.purgeAlertes(RETENTION_ALERTES_JOURS));
    // Les essais du bac à sable : rétention courte et en dur (14 j), ce ne sont pas des conversations de
    // clients (ni contact ni `wa_id`, seulement ce que l'administrateur a tapé).
    await etape('essais', `essai(s) d’agent effacé(s) (au-delà de ${RETENTION_ESSAIS_JOURS} j)`,
      () => essaisStore.purger(RETENTION_ESSAIS_JOURS));
    // Ceux de l'onglet « Tester » de l'agent de Meta, mêmes règles. Une étape à part : son échec n'arrête pas l'autre.
    await etape('essais-mba', `essai(s) de l’agent de Meta effacé(s) (au-delà de ${RETENTION_ESSAIS_JOURS} j)`,
      () => essaisMbaStore.purger(RETENTION_ESSAIS_JOURS));
    // Les appels captés par le pont du code (lot 3a) : un code ne vaut que dix minutes, la transcription ne sert plus
    // qu'au dépannage. Rétention courte et en dur, comme les essais.
    await etape('codes', `appel(s) capté(s) effacé(s) (au-delà de ${RETENTION_CODES_VERIFICATION_JOURS} j)`,
      () => numerosFournisStore.purgerAvant(RETENTION_CODES_VERIFICATION_JOURS));
    // Les verrous courts échus : ils ne tiennent plus rien, la prise suivante les reprendrait. Sans cette étape, la
    // table garderait une ligne par message de client ayant déclenché un envoi de l'agent de Meta.
    await etape('verrous', 'verrou(s) court(s) échu(s) effacé(s)', () => verrousCourts.purgerEchues());
    // La liste de refus des fiches effacées : trois ans depuis le STOP, le minimum que la CNIL recommande pour respecter
    // une opposition (`src/crm/refus-effaces.ts`).
    await etape('refus', `refus de fiche effacée échu(s) (au-delà de ${RETENTION_REFUS_ANS} ans)`,
      () => contactStore.purgerRefusEffaces(RETENTION_REFUS_ANS));
    // La trace des numéros effacés (lot 5b des segments Shopify, migration 0317) : la fenêtre du rattrapage des commandes
    // plus une marge, au-delà de laquelle elle ne protège plus aucune commande (`src/crm/refus-effaces.ts`).
    await etape('numeros-effaces', `trace(s) de numéro effacé échue(s) (au-delà de ${RETENTION_NUMEROS_EFFACES_JOURS} j)`,
      () => contactStore.purgerNumerosEffaces(RETENTION_NUMEROS_EFFACES_JOURS));
    // Le journal des webhooks sortants (lot 12) : la durée de l'offre de chaque espace (3 jours en Base, 30 sinon), lue
    // dans la grille et jamais écrite ici. Une durée sans limite garde un siècle, c'est-à-dire tout.
    const joursJournal = (o: keyof typeof DROITS): number => DROITS[o].limites.journalWebhooksJours ?? 36_500;
    await etape('webhooks-sortants', 'envoi(s) de webhook sortant effacé(s) (durée de l’offre)',
      () => envoisEvenements.purger({ base: joursJournal('base'), solo: joursJournal('solo'), pro: joursJournal('pro'), entreprise: joursJournal('entreprise') }));
    // Les abonnements d'IA que personne n'a renouvelés depuis une semaine, ou dont l'autorisation est partie : leur journal suit.
    await etape('abonnements-ia', 'abonnement(s) d’IA échu(s) effacé(s)', () => abonnementsIa.purger());
    // Le journal des e-mails du produit (lot 7) : treize mois, pour comparer un mois à celui de l'an passé.
    await etape('emails-produit', 'envoi(s) d’e-mail du produit effacé(s) (au-delà de 13 mois)', () => emailsProduit.purgerAnciens());
    // Les premiers messages de la filière application (0252) : le numéro et le texte d'un client, trente jours une fois finis.
    await etape('premiers-messages', 'premier(s) message(s) de l’application fini(s) effacé(s) (au-delà de 30 j)',
      () => premiersMessages.purgerTermines(30));
    // Les numéros laissés pour l'aide à la connexion (0370) : trente jours. La ligne reste, elle dit que l'espace a été aidé.
    await etape('aides-connexion', 'numéro(s) laissé(s) pour l’aide à la connexion effacé(s) (au-delà de 30 j)', () => aidesConnexion.effacerNumeros(30));
    // Les adresses laissées à l'inscription (2026-12-23) : la durée annoncée pour un prospect, ou jusqu'à ce qu'elles aient un compte.
    await etape('inscriptions', `demande(s) d’inscription effacée(s) (au-delà de ${RETENTION_INSCRIPTIONS_ANS} ans, ou l’adresse a un compte)`,
      () => inscriptionsSansSuite.purger());
    // Les fichiers supprimés de la médiathèque, au-delà de leur grâce (spec médias, § 2.4) : `/m/` les sert jusque-là, pour un
    // visuel RCS que l'opérateur télécharge tard. Par petits lots : une ligne peut porter une vidéo de 16 Mo.
    await etape('medias', `fichier(s) supprimé(s) de la médiathèque effacé(s) (au-delà de ${GRACE_SUPPRESSION_JOURS} j)`,
      () => purgerJusquAEpuisement(() => mediatheque.purgerSupprimes(PURGE_MEDIAS_PAR_LOT), { taille: PURGE_MEDIAS_PAR_LOT, budgetMs: 60_000 }));
    // Les PDF recopiés de HubSpot (0291) : au-delà de leur conservation, ou marqués par la purge RGPD d'un contact.
    await etape('documents', `document(s) de contact effacé(s) (au-delà de ${CONSERVATION_DOCUMENTS_JOURS} j, ou purgé(s))`,
      () => purgerJusquAEpuisement(() => documentsContact.purgerEchus(PURGE_MEDIAS_PAR_LOT), { taille: PURGE_MEDIAS_PAR_LOT, budgetMs: 60_000 }));
    // Les étapes sont indépendantes et chacune a déjà journalisé et alerté ; la passe lève à la fin pour que la
    // mesure de `/ops` la compte en échec au lieu d'afficher « succès, 0 ligne ».
    if (enEchec.length > 0) throw new Error(`étape(s) en échec : ${enEchec.join(', ')}`);
    return total;
  };
  taches.programmer('retention-generale', 6 * 60 * 60 * 1000, retentionSweep, { immediat: true, enEchec: () => {} });

  /**
   * Les fenêtres échues des plafonds de débit partagés (`compteurs_debit`, migration 0186), toutes les cinq minutes
   * et non avec la rétention générale : un robot qui invente une adresse par tentative de connexion écrit une ligne
   * par tentative, et six heures d'une telle rafale rempliraient la table de millions de lignes que plus rien ne lit.
   * Une ligne échue ne décide plus rien : l'effacer est sans effet sur aucun plafond. Idempotente, donc sans danger le
   * jour où ce rôle aura deux exemplaires.
   */
  taches.programmer('compteurs-debit', 5 * 60_000, async () => {
    const n = await compteurDebit.purgerEchues();
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`compteurs-debit: ${n} fenêtre(s) échue(s) effacée(s)`);
    return n;
  }, { immediat: true, enEchec: echecDeBalayage('compteurs-debit', 'sweeper:compteurs-debit') });

  /**
   * L'OAuth devant `/mcp` (migration 0204) : les codes échus depuis une heure (un code ne s'échange qu'une minute),
   * et les autorisations révoquées ou expirées depuis 30 jours, avec leurs codes. Par paquets bornés
   * (`PgOauthStore.purger`), idempotente : sans danger le jour où ce rôle aura deux exemplaires.
   */
  const oauthStore = new PgOauthStore(pool);
  const oauthClientsStore = new PgOauthClientsStore(pool);
  taches.programmer('retention-oauth', 6 * 60 * 60 * 1000, async () => {
    // Les autorisations d'abord : un client enregistré n'est purgé que si plus aucune autorisation vivante ne l'utilise
    // (lot 15, `PgOauthClientsStore.purger`).
    const n = (await oauthStore.purger()) + (await oauthClientsStore.purger());
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`retention-oauth: ${n} code(s) ou autorisation(s) OAuth effacé(s)`);
    return n;
  }, { immediat: true, enEchec: echecDeBalayage('retention-oauth', 'sweeper:retention-oauth') });

  // Déclencheur « X avant la date d'un champ », le seul qui répond à l'écoulement du temps. Il publie dans la
  // file sans rien démarrer : le scénario part par le chemin commun, avec les mêmes garde-fous.
  const dateSweep = async (): Promise<void> => {
    const n = await runDateSweep({
      declencheurs: automationStore,
      automations: (tenant) => automationStore.listEnabled(tenant, ['avant_date']),
      timeZone: async (tenant) => (await settingsStore.horairesEffectifs(tenant)).timezone,
      publish: async (tenantId, event) => { await enfilerEvenementAutomation(queue, { tenantId, event } satisfies AutomationEventJob); },
      toleranceMinutes: config.AUTOMATION_DATE_TOLERANCE_MINUTES,
      // eslint-disable-next-line no-console
      log: (m) => console.log(m),
    });
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`date-sweep: ${n} échéance(s) publiée(s)`);
  };
  taches.programmer('automations-avant-date', config.AUTOMATION_DATE_SWEEP_INTERVAL_MS, dateSweep, { immediat: true, enEchec: echecDeBalayage('date-sweep', 'sweeper:date') });

  /**
   * La relance des invités Calendly qui n'ont pas réservé (pilote Calendly du CSM, lot A, `src/calendly/relance.ts`) : au
   * même pas que le rappel de date, et comme lui elle publie sans rien démarrer. 🔴 L'agenda de l'espace est relu chez
   * Calendly JUSTE AVANT, avec le jeton de l'espace ; un état inconnu suspend la relance, avec sa cause. Les magasins entiers
   * (leurs méthodes lisent `this.pool`).
   */
  const relanceSweep = async (): Promise<void> => {
    const b = await runRelanceSweep({
      magasin: relancesCalendly,
      automations: (tenant) => automationStore.listEnabled(tenant, ['calendly_sans_rdv']),
      fiabilite: (tenant) => fiabiliteDeLAgenda({
        consoleOuverte: async (t) => (await offres.offreDe(t)).droits.fonctions.has('console'),
        comptes: (t) => relancesCalendly.comptesAFiabiliser(t),
        lireAbonnement: async (_t, c) => (c.abonnementUri === null
          ? { ok: true, etat: 'absent', retryStartedAt: null }
          : lectureDAbonnement(await lireAbonnementCalendly(fetchCalendly, decryptSecret(c.jetonChiffre, config.ENCRYPTION_KEY), c.abonnementUri))),
      }, tenant),
      // DANS la transaction de la décision (`ecrireDecision`) : une relance décidée est enfilée, ou rien ne l'est.
      publier: (tenantId, event, transaction) => enfilerEvenementAutomation(queue, { tenantId, event } satisfies AutomationEventJob, undefined, transaction),
      toleranceMinutes: config.AUTOMATION_DATE_TOLERANCE_MINUTES,
      // eslint-disable-next-line no-console
      log: (m) => console.warn(m),
    });
    // eslint-disable-next-line no-console
    if (b.publiees + b.ignorees + b.suspendues + b.abandonnees > 0) console.log(`calendly-relance : ${b.publiees} publiée(s), ${b.ignorees} écartée(s), ${b.suspendues} suspendue(s), ${b.abandonnees} abandonnée(s)`);
  };
  taches.programmer('calendly-relances', config.AUTOMATION_DATE_SWEEP_INTERVAL_MS, relanceSweep, { immediat: true, enEchec: echecDeBalayage('calendly-relances', 'sweeper:calendly-relances') });

  /**
   * Le suivi après séance (CSM virtuel, lot 6, livraison 6.1, `src/csm/suivi/controle.ts`) : à J+1 puis à J+7 d'une mise en
   * ligne faite par la page du oui, le contrôle sans IA de ce qu'elle a mis en ligne, écrit dans `csm_suivis`. Rien n'est
   * envoyé ni proposé ici. Les magasins entiers (leurs méthodes lisent `this.pool`).
   */
  const suivisCsm = new PgSuivisCsm(pool);
  const suiviSweep = async (): Promise<void> => {
    const b = await runSuiviSweep({
      magasin: suivisCsm,
      miseEnLigne: (tenantId, id) => misesEnLigne.lire(tenantId, id),
      // eslint-disable-next-line no-console
      log: (m) => console.warn(m),
    });
    // eslint-disable-next-line no-console
    if (b.controles > 0) console.log(`csm-suivis : ${b.controles} contrôle(s), ${b.aCorriger} à corriger`);
  };
  taches.programmer('csm-suivis', SUIVI_INTERVALLE_MS, suiviSweep, { enEchec: echecDeBalayage('csm-suivis', 'sweeper:csm-suivis') });

  /**
   * Le risque de désengagement, une fois par nuit et par espace : la tâche passe tous les quarts d'heure et
   * ne balaye qu'entre 3 h et 6 h (Paris), une fois par jour (`jourABalayer`). Chaque espace est isolé
   * (`balayerRisque`). Câblage partagé avec `/ops` (`src/engagement/cablage.ts`).
   *
   * 🔴 Seul chemin de masse qui émet un événement d'automation (`risque_eleve`), par exception : ses trois
   * bornes sont écrites au point d'émission (`src/engagement/balayage.ts`).
   */
  const depsRisque = depsBalayageRisque({
    pool,
    file: queue,
    emetteur,
    automations: automationStore,
    // eslint-disable-next-line no-console
    journal: (m) => console.warn(m),
  });
  let dernierJourRisque: string | null = null;
  const risqueSweep = async (): Promise<number | undefined> => {
    const jour = jourABalayer(new Date(), dernierJourRisque);
    if (jour === null) return undefined;
    const bilans = await balayerRisque(depsRisque);
    // Après le tour des espaces : une liste d'espaces illisible sera retentée au quart d'heure suivant, tant
    // que la fenêtre de nuit est ouverte.
    dernierJourRisque = jour;
    const enEchec = bilans.filter((b) => b.erreur !== undefined);
    const total = bilans.reduce((s, b) => ({
      evalues: s.evalues + b.evalues, transitions: s.transitions + b.transitions,
      declenches: s.declenches + b.declenches, auDelaDuPlafond: s.auDelaDuPlafond + b.auDelaDuPlafond,
    }), { evalues: 0, transitions: 0, declenches: 0, auDelaDuPlafond: 0 });
    // eslint-disable-next-line no-console
    console.log(`risque-sweep ${jour}: ${bilans.length} espace(s), ${total.evalues} fiche(s), ${total.transitions} changement(s) de niveau, ${total.declenches} automation(s) « risque élevé », ${total.auDelaDuPlafond} au-delà du plafond, ${enEchec.length} espace(s) en échec`);
    for (const b of bilans) {
      // eslint-disable-next-line no-console
      if (b.transitions > 0 || b.erreur !== undefined) console.log(`risque-sweep ${jour}: ${JSON.stringify(b)}`);
    }
    if (enEchec.length > 0) alert('sweeper:risque', `risque-sweep : ${enEchec.length} espace(s) en échec, dont ${enEchec[0]!.tenantId} : ${enEchec[0]!.erreur}`);
    // Les fiches évaluées : c'est ce nombre qui grossit avec les espaces, et que le seuil de l'audit regarde.
    return total.evalues;
  };
  taches.programmer('risque-desengagement', 15 * 60_000, risqueSweep, { enEchec: echecDeBalayage('risque-sweep', 'sweeper:risque') });

  // Les deux sondes qui suivent restent hors de la garde META_ACCESS_TOKEN ci-dessous : la surveillance des
  // files ne touche pas Meta, et un déploiement sans token Meta ne doit pas devenir aveugle aux messages perdus.

  // Surveillance des dead letter queues : un job qui épuise ses rejeux y atterrit et rien ne les consomme,
  // donc sans alerte la perte est silencieuse. Cadence 5 min, alignée sur le throttle ; alerte seulement sur
  // une hausse (cf. `dlq-sweep.ts`), sinon une condition permanente alerterait toutes les 5 minutes.
  const dlqSweep = creerDlqSweep({
    ops: opsStore,
    // Clé d'alerte par file : deux DLQ qui se remplissent ensemble produisent deux messages (le throttle en
    // masquerait une). La dédup sur la répétition est faite par le balayage.
    alert: (queue, m) => alert(`dlq:${queue}`, m),
  });
  // `creerDlqSweep` porte aussi sa propre garde de ré-entrance, indissociable du compteur qu'elle protège
  // et testable là-bas.
  const dlqSweepGarde = async (): Promise<void> => {
    const n = await dlqSweep();
    // Une alerte qui part sans trace est indiagnosticable (si le Telegram n'arrive pas, rien ne dit qu'elle a
    // été émise) : on logue l'effet.
    // eslint-disable-next-line no-console
    if (n > 0) console.log(`dlq-sweep: ${n} file(s) d'échec en hausse, alerte émise`);
  };
  taches.programmer('files-echec', 5 * 60_000, dlqSweepGarde, { immediat: true, enEchec: echecDeBalayage('dlq-sweep', 'sweeper:dlq') });

  /**
   * « Les webhooks arrivent, mais plus rien ne s'écrit. » La seule sonde qui vérifie un effet et pas une
   * réponse : l'agent de Meta peut répondre aux clients sans que rien ne s'enregistre, avec `/health` à 200
   * et des jobs « terminés avec succès » (un extracteur qui ne trouve rien rend un tableau vide, pas une
   * erreur). Raisonnement dans `ops/webhooks-muets-sweep.ts`. Cadence 5 min sur une fenêtre de 60 min : le
   * silence se constate sur la durée.
   */
  const webhooksMuets = creerWebhooksMuetsSweep({
    ops: opsStore,
    alert: (msg) => alert('webhooks-muets', msg),
  });
  taches.programmer('webhooks-muets', 5 * 60_000, async () => { await webhooksMuets(); }, {
    immediat: true,
    // eslint-disable-next-line no-console
    enEchec: (err) => console.error('webhooks-muets-sweep erreur:', messageDe(err)),
  });

  /**
   * La veille de charge (lot 14, `ops/veille-charge.ts`) : une file en retard, la réception de Meta lente, la base
   * saturée, le plafond global atteint, lus chaque minute sur les mesures déjà en base, une alerte par clé au plus
   * toutes les 30 minutes.
   */
  const veilleCharge = creerVeilleCharge({
    lire: {
      agesDAttente: () => opsStore.agesDAttente(),
      latencesReceptionMeta: (fenetre) => httpLatencesStore.lireFenetre('POST', '/webhooks/meta', fenetre),
      attentesPool: () => poolAttentesStore.lireDernieresMinutes(3),
      refusPlafondGlobal: () => compteurDebit.lister(CLE_REFUS_GLOBAL, 2 * 60_000),
    },
    alerter: (cle, texte) => alert(cle, texte),
    // Chaque alerte partie fige l'état du système (plan 2026-11-21, lot 1), sans être attendue.
    incidents: (() => {
      const store = new PgIncidentsStore(pool, config.PGBOSS_SCHEMA);
      return creerCapture({
        store,
        // `en_vol_worker` : les jobs en vol vus de l'INTÉRIEUR de ce processus, que la base ne montre pas (incident 8).
        // La veille de charge tourne dans le worker principal, celui qui consomme les files qu'elle surveille.
        lire: async () => ({ ...(await store.lireInstantane()), en_vol_worker: queue.enVol() }),
        declencher: creerDeclencheur({ url: config.INCIDENTS_DECLENCHEUR_URL, token: config.INCIDENTS_DECLENCHEUR_TOKEN }),
      });
    })(),
  });
  taches.programmer('veille-charge', 60_000, veilleCharge, {
    // eslint-disable-next-line no-console
    enEchec: (err) => console.error('veille-charge erreur:', messageDe(err)),
  });

  /**
   * Le budget d'équipe de la passerelle d'IA chez Vercel (lot 14, `agent/llm/consommation-equipe.ts`) : lu toutes les
   * heures, une alerte à 80 % puis à 95 %, une fois par seuil et par mois. Sans jeton de compte, rien à lire. Une
   * lecture en échec alerte : cette veille est le seul avertissement avant que tous les bots ne se taisent.
   */
  if (config.VERCEL_API_TOKEN !== '' && config.VERCEL_TEAM_ID !== '') {
    const veilleVercel = creerVeilleVercel({
      lire: () => lireConsommationEquipe(fetchGet, { jeton: config.VERCEL_API_TOKEN, teamId: config.VERCEL_TEAM_ID, signal: AbortSignal.timeout(15_000) }),
      compteur: compteurDebit,
      alerter: (cle, texte) => alert(cle, texte),
      // Au prix client converti en dollars au taux du jour : une borne haute de ce que Vercel compterait.
      plafondsEntreprisesDollars: async () => (await accesCreditIa.entreprises())
        .filter((e) => e.cle)
        .reduce((s, e) => s + e.plafondMicroEur, 0) / 1_000_000 / config.EUR_PER_USD,
    });
    taches.programmer('consommation-vercel', 60 * 60_000, veilleVercel, {
      immediat: true,
      enEchec: (err) => alert('vercel:lecture', `lecture du budget Vercel impossible : ${messageDe(err)}`),
    });
  }

  // Balayage du statut et de la qualité des numéros : les rafraîchit tous (cross-tenant, lecture Graph
  // seule) et alerte sur jeton invalide, numéro non connecté ou qualité rouge. Palliatif par polling (le
  // webhook quality n'est pas câblé). Sans token Meta global, aucun pull possible (mêmes conditions que la
  // route) : pas de balayage. `alertedPhones` déduplique par transition (perdu au restart).
  if (config.META_ACCESS_TOKEN) {
    const alertedPhones = new Map<string, PhoneProblem>();
    const statusSweep = async (): Promise<void> => {
      const n = await runPhoneStatusSweep({
        ops: opsStore,
        // Pull par tenant + waba_id de la ligne (bon WABA en multi-WABA). Un échec devient un PullResult
        // (pullFromError -> authError), jamais un throw.
        pull: async (num) => {
          try {
            const client = await metaFactory.phoneClientForTenant(num.tenantId);
            const info = await client.get(num.id);
            const waba = num.wabaId ? await client.getWabaHealth(num.wabaId).catch(() => undefined) : undefined;
            return pullFromInfo(info, waba);
          } catch (err) {
            return pullFromError(err);
          }
        },
        statuts: phoneStatusStore,
        alert: (msg) => { void sendTelegram(`[mba-${nomDuProcessus(config.WORKER_ROLE)}] ${msg}`); },
        alertedState: alertedPhones,
      });
      // eslint-disable-next-line no-console
      if (n > 0) console.log(`phone-status-sweep: ${n} alerte(s) de statut numéro`);
    };
    taches.programmer('statut-numeros', config.PHONE_STATUS_SWEEP_INTERVAL_MS, statusSweep, { immediat: true, enEchec: echecDeBalayage('phone-status-sweep', 'sweeper:phone-status') });
  }

  /**
   * Le suivi des publicités : deux appels par compte connecté, tous les quarts d'heure (cadence de Meta, voir
   * `SUIVI_PUBS_INTERVALLE_MS`), pour relire statuts, motifs de refus, dépense et clics. Monté seulement si
   * les publicités sont configurées (`META_ADS_CONFIG_ID`) : sinon aucun espace ne peut être connecté.
   */
  if (config.META_ADS_CONFIG_ID) {
    const suivrePubs = async (): Promise<void> => {
      const bilan = await balayerLesPubs({
        publicites,
        acces: connexionPub,
        meta: clientCreationPubs,
        noterSuivi: async (t, campagneId, v) => {
          await publicites.noterSuivi(t, campagneId, {
          statutMeta: v.etat?.statut ?? null,
          motifRefus: v.etat?.motifRefus ?? null,
          debut: v.etat?.debut ?? null,
          fin: v.etat?.fin ?? null,
          budgetTotal: v.etat?.budgetTotal ?? null,
          depense: v.depense?.depense ?? null,
          clics: v.depense?.clics ?? null,
          impressions: v.depense?.impressions ?? null,
          couverture: v.depense?.couverture ?? null,
          });
          // La dépense jour par jour, lue dans le même appel : c'est elle que Performance lab chiffre sur une période.
          // Son échec est journalisé et n'arrête pas le balayage : sinon les campagnes suivantes de l'espace
          // perdraient statut et cumul à ce passage, pour une donnée secondaire (relecture du 2026-09-30).
          try {
            await publicites.noterDepensesJour(t, campagneId, v.depense?.jours ?? []);
          } catch (err) {
            // eslint-disable-next-line no-console
            console.error(`suivi des publicités : jours de dépense non écrits pour la campagne ${campagneId} :`, err instanceof Error ? err.message : err);
          }
        },
        // Sur le code de Meta, jamais sur la phrase : une garde qui lit une phrase casse en silence le jour où
        // Meta la réécrit.
        estJetonRefuse,
        alerter: (sujet, message) => { alert(sujet, message); },
      });
      if (bilan.campagnes > 0 || bilan.jetonsRejetes > 0) {
        // eslint-disable-next-line no-console
        console.log(`suivi-pubs: ${bilan.campagnes} campagne(s) relue(s) sur ${bilan.espaces} espace(s), ${bilan.jetonsRejetes} jeton(s) rejeté(s)`);
      }
    };
    taches.programmer('suivi-pubs', SUIVI_PUBS_INTERVALLE_MS, suivrePubs, { immediat: true });
  }


  // ---------- File `agent-turn` : le tour d'agent ----------
  //
  // Les résolveurs réels sont câblés ici (pas ceux du bac à sable) : poser un tag écrit vraiment, envoyer un
  // bloc part vraiment chez le contact. Sans clé de Gateway, la file n'est pas consommée : un consommateur qui
  // échouerait enverrait les tours en DLQ, alors qu'un job qui attend repart dès que la clé est posée.
  if (gatewayAgent) {
    /**
     * Le balayage qui vectorise, seul endroit du dépôt qui calcule un vecteur de fiche : fiches neuves, texte
     * modifié (vecteur effacé à l'édition), ancien modèle. Cadence courte : une fiche créée est trouvable par
     * les mots tout de suite, par le sens au passage suivant. Il vectorise aussi les fiches du mode d'emploi de
     * la console (`depotAide`).
     */
    if (rechercheSemantique) {
      const vectoriser = async (): Promise<void> => {
        try {
          // Les fiches des agents, sur le crédit de leur espace et au tarif de son offre (lot 6, C) ; celles d'un
          // espace sans crédit attendent.
          const n = await balayerVectorisationPayee(knowledgeStore, rechercheSemantique, config.AGENT_EMBED_MODEL, {
            commissionPour: commissionDeLEspace,
            tauxEurParDollar: config.EUR_PER_USD,
            debiter: async (tenant, montant, note) => { await credits.debiter(tenant, montant, { note }); },
          });
          // eslint-disable-next-line no-console
          if (n > 0) console.log(`vectorisation: ${n} fiche(s) vectorisee(s)`);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error('vectorisation: lot ignore :', messageDe(err));
          // Alerte, comme les autres balayages : un échec veut dire que la base de connaissance cesse d'être
          // vectorisée, et l'agent retombe sur la recherche par mots en silence. Throttlée à cinq minutes.
          alert('sweeper:vectorisation', `vectorisation en echec : ${messageDe(err)}`);
        }
        // Dans son propre essai (J2 de la relecture de C) : un espace en échec ne prive plus le bot d'aide de ses vecteurs.
        try {
          /**
           * Les fiches du mode d'emploi aussi : sinon `aide_fiches.embedding` resterait nul, et le bot d'aide perdrait
           * sa moitié sémantique en continuant de répondre (le client qui ne dit pas « campagne » mais « envoyer un
           * message à toute ma liste »). Même modèle (`AGENT_EMBED_MODEL`) que la connaissance des agents : un autre
           * rendrait les deux bases incomparables sans erreur.
           */
          const na = await balayerVectorisation(depotAide, rechercheSemantique, config.AGENT_EMBED_MODEL);
          // eslint-disable-next-line no-console
          if (na > 0) console.log(`vectorisation: ${na} fiche(s) d aide vectorisee(s)`);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error('vectorisation: fiches d aide ignorees :', messageDe(err));
          alert('sweeper:vectorisation-aide', `vectorisation des fiches d aide en echec : ${messageDe(err)}`);
        }
      };
      taches.programmer('vectorisation', 60_000, vectoriser, { immediat: true });
    }

    /**
     * Ce que la frise du panneau Détail dit d'un geste d'un agent IA, qui n'est pas un collaborateur : son libellé, lu
     * seulement au moment du geste ; un agent introuvable est dit par son identifiant plutôt que de retarder le geste
     * d'une erreur. Partagée par l'escalade et l'urgence, pour que la frise nomme l'agent de la même façon.
     */
    const causeAgentIa = async (t: string, agentId: string): Promise<string> =>
      automatique(`agent IA ${(await agentStore.complet(t, agentId).catch(() => null))?.label ?? agentId}`);

    // L'escalade vers un humain : trois effets dans un ordre contre-intuitif, que `escalade.ts` explique.
    const escaladerVersHumain = creerEscaladeVersHumain({
      sessions: agentSessions,
      parcours: workflowExecutor,
      // Escalade de l'agent IA (`src/agent/escalade.ts`) : aucun affectataire, personne n'a désigné de membre
      // (le bloc « passer à un humain » d'un scénario, lui, affecte via `src/workflow/wiring.ts`).
      // Le booléen de la bascule est rendu, pas avalé : `true` seulement si le fil a vraiment basculé de
      // `app_workflow` à `app_human`, ce qui dit au tour que sa garde de détenteur est fausse à cause de lui
      // (sinon la dernière phrase de l'agent serait muette quand l'équipe est fermée). `escalade: true` : un agent
      // IA qui passe la main promet une réponse, la conversation entre dans « À traiter » tout de suite.
      // La cause nomme l'agent (l'événement `escaladee`, migration 0194, ouvre une demande du Quantitatif >
      // Performance et la frise du panneau Détail le raconte), par `causeAgentIa`.
      escalateToHuman: async (t, waId, agentId) => fil.passerAUnHumain(t, waId, {
        escalade: true,
        cause: await causeAgentIa(t, agentId),
      }).then(async (bascule) => {
        // L'agent IA qui passe la main prévient les admins par e-mail (lot 7), seulement si le fil a vraiment basculé.
        // Sans accolades autour de la flèche : le verdict de la bascule est RENDU (`tests/agent-disponibilite-cablage.test.ts`).
        if (bascule) await prevenirEquipe(t, waId);
        // L'espace d'aide à la connexion : l'assistant n'y arrive pas, Julien est prévenu tout de suite (plan du 2026-12-22).
        if (bascule && t === espaceAide) alert(`aide-connexion:${waId}`, `aide WhatsApp : l’assistant passe la main, une personne attend une réponse. ${consoleEmails}/inbox`);
        return bascule;
      }),
    });

    /**
     * Les deux outils qui envoient sur une cible fixée (RC4, `src/agent/gestes-envoi.ts`) : le bloc seul d'un scénario
     * PUBLIÉ, sans faire bouger le parcours de l'agent ; le scénario lancé par le type `agent_ia_scenario`, puis la
     * session et le parcours de l'agent clos sans qu'aucune sortie du bloc ne reparte derrière.
     */
    const gestesEnvoiAgent = creerGestesEnvoiAgent({
      // Le Builder seul (menu « Scénario », décision 1) : l'outil « Envoyer un bloc » d'un agent IA passe par
      // `envoyerBlocDepuisAgent`, jamais par `lancer`, donc sans autre garde de rayon que celle-ci.
      graphePublie: async (t, workflowId) => { const w = await workflowStore.getById(workflowId, t); return w?.rayon === 'general' ? w.graph : null; },
      envoyerDepuisAgent: (t, waId, input) => workflowExecutor.envoyerBlocDepuisAgent(t, waId, input),
      lancer: (demande) => lancements.lancer(demande),
      fenetreOuverte: async (t, waId) => (await inboxStore.getWindowOpenByWaIds(t, [waId])).get(waId) === true,
      // STOP ou bloqué : la même lecture que la réponse de l'agent et les envois d'un parcours (`machineSeTaitParWaId`).
      estDesabonne: (t, waId) => contactStore.machineSeTaitParWaId(t, waId),
      offres,
      sessions: agentSessions,
      parcours: { clore: (t, runId) => runStore.setStateSiVivant(t, runId, { currentNode: null, status: 'done' }) },
      // L'anti-rejeu d'un bloc : les verrous courts de toutes les copies, et le message du client qui départage.
      antiRejeu: verrousCourts,
      dernierMessageDuClient: (t, waId) => inboxStore.dernierMessageDuClient(t, waId),
    });

    // Les vrais outils maison, à comparer à `resolvers/simulation.ts` (bac à sable) : ici chaque dépendance
    // touche le monde réel.
    const actionsAgent = new PgActionsAgent(pool);
    // La lecture de l'onglet Shopify de la fiche, que `mba_lire_contact` rend aussi à l'agent (2026-11-23).
    const ventesDeLaFiche = new PgVentesStore(pool);
    const resolveurMba = creerResolveurMba({
      // Les actions de l'agent (plan du 2026-10-13) : une fois par jour, par contact et par action, puis le webhook
      // `agent.action` (la distribution d'espace, comme `template.status_changed`), la frise et l'automation
      // `agent_action`, un démarrage unitaire comme la pose d'un tag.
      declencherAction: (input) => declencherAction({
        conversationId: (t, waId) => envoisEvenements.conversationDuContact(t, waId),
        fuseau: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
        reserver: (l) => actionsAgent.reserver(l),
        annuler: (t, id) => actionsAgent.annuler(t, id),
        fiche: async (t, waId) => {
          const f = await signauxStore.ficheParWaId(t, waId);
          return f === null ? null : contactPublic(f);
        },
        distribuer: (t, ev) => distribuerEvenementEspace(depsDistributionEspace, t, ev),
        // La cause nomme l'agent et l'action, comme celle d'une escalade (`causeAgentIa`).
        noterFrise: async (t, conversationId, a) => inboxStore.noterActionAgent(
          t, conversationId, `${await causeAgentIa(t, a.agentId)}, action « ${a.nom} »`,
        ),
        publierAutomation: async (ev) => {
          await enfilerEvenementAutomation(queue, {
            tenantId: ev.tenantId, event: { kind: 'agent_action', waId: ev.waId, actionId: ev.actionId },
          } satisfies AutomationEventJob);
        },
      }, input),
      envoyerBloc: gestesEnvoiAgent.envoyerBloc,
      lancerScenario: gestesEnvoiAgent.lancerScenario,
      escaladerVersHumain,
      // `mba_marquer_urgent` (migration 0216) : la conversation du contact du tour, jamais une autre, et l'agent nommé
      // dans la cause (`urgente_par` reste nul, il n'est pas un collaborateur). Aucun effet sur le fil : il continue.
      marquerUrgente: async ({ tenantId, waId, agentId }) =>
        inboxStore.marquerUrgenteParWaId(tenantId, waId, { cause: await causeAgentIa(tenantId, agentId) }),
      // Trois effets, pas un : le contact, le référentiel Tags et la file d'automations. L'outil promet de
      // pouvoir « déclencher une automation », un appel direct au store le ferait mentir.
      poserTag: poserTagDepuisAgent,
      // 🔴 Le champ est fixé par l'administrateur (RC4, `binding.champ`), jamais par le modèle : portée bornée aux
      // champs libres du contact courant (jamais l'opt-in, jamais un autre contact).
      ecrireChamp: async (t, waId, cle, valeur) => { await contactStore.mergeFieldsByPhone(t, waId, { [cle]: valeur }); },
      // `mba_lire_contact` : la dernière analyse et son résumé, lus pour le contact du tour seulement.
      lireAnalyse: (t, waId) => contactStore.analyseEtResumeParWaId(t, waId),
      // `mba_lire_contact` (2026-11-23) : les achats Shopify de la MÊME lecture que l'onglet de la fiche, pour le contact
      // du tour seulement. Le store est appelé sur son objet (ses méthodes lisent `this.pool`).
      lireAchatsShopify: async (t, waId) => {
        const fiche = await contactStore.findIdByWaId(t, waId);
        return fiche === null ? null : ventesDeLaFiche.achatsDuContact(t, fiche);
      },
      connaissance: connaissanceDesAgents,
      // Le rappel vectoriel et le verdict du reranker. `null` sans clé du Gateway : la recherche retombe sur le
      // plein texte.
      ...(rechercheSemantique ? { recherche: rechercheSemantique } : {}),
    });

    // UN seul cerveau pour toutes les conversations de tous les clients : le contexte du tour est passé à
    // l'appel, jamais figé ici (`creerCerveauGateway`).
    const cerveau = creerCerveauGateway({
      client: gatewayAgent,
      // Point de lecture partagé avec le bac à sable de la console : un champ ajouté d'un seul côté ferait
      // diverger ce que le modèle voit selon qu'on teste ou qu'on est en production.
      contexte: (t, agentId) => lireContexteAvecReglages({ agents: agentStore, outils: toolCatalog, reglages: settingsStore }, t, agentId),
      // Le Gateway facture en dollars, nos compteurs sont en micro-euros : conversion à l'entrée, une seule fois,
      // au taux commercial de la configuration, majorée de la commission que la liste des modèles annonce.
      tauxEurParDollar: config.EUR_PER_USD,
      commissionPour: commissionDeLEspace,
      outils: {
        catalogue: toolCatalog,
        /**
         * Les gestes du moment, exécutés par nous et pas par le modèle, avec les mêmes implémentations que les
         * actions `poser_tag` et `ecrire_variable` : deux chemins d'écriture vers `contacts` finiraient par
         * diverger sur la borne, la normalisation ou l'isolation.
         */
        executerGeste: async (t, waId, geste) => {
          if (geste.type === 'tag') await poserTagDepuisAgent(t, waId, geste.valeur);
          else await contactStore.mergeFieldsByPhone(t, waId, { [geste.champ]: geste.valeur });
        },
        // Le vrai journal, contrairement au bac à sable : cette table est le grand livre de facturation autant que
        // la trace d'audit.
        journal: journalAppels,
        // Un résolveur par origine d'outil. Celui de `http` relit sa source à chaque appel : une source désactivée
        // cesse d'être appelée tout de suite.
        resolveurs: {
          mba: resolveurMba,
          http: creerResolveurHttp({
            sources: agentSources,
            requetes: agentRequetes,
            // Chargées paresseusement : appelées seulement si la requête déclare une variable qui les réclame.
            inbox: inboxStore,
            fiche: contactStore,
            fuseau: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
          }),
          /**
           * Sans cette ligne, un outil `origin = 'mcp'` arrête le tour : l'exécuteur dispatche sur
           * `resolveurs[outil.origin]` et rend `erreur_protocole` fatal quand il n'en trouve pas. Chaque origine de
           * `OrigineOutil` doit avoir son résolveur.
           */
          mcp: creerResolveurMcp({ sources: agentSources }),
        },
        sessions: agentSessions,
      },
      // 🔴 Projection, jamais la ligne brute : `mba_lire_contact` la rend telle quelle au modèle, donc au
      // fournisseur (`projectionPourTiers`, seule méthode de la tranche).
      contacts: contactStore,
      alerter: (m) => { alert('agent', m); },
    });

    /** Les vocaux REÇUS se téléchargent comme dans l'API (`mediasRecus`, `src/index.ts`). */
    const mediasRecusAgent = mediasRecusParEspace({
      global: new MetaMediaClient(config.META_ACCESS_TOKEN, config.META_APP_ID, config.META_GRAPH_VERSION),
      pieces: documentsContact,
    });

    const agentTurnDeps: RunTurnDeps = {
      sessions: agentSessions,
      brain: cerveau,
      // 🔴 L'accès de l'espace au Crédit IA : lu avec les autres plafonds (avant l'appel au modèle) ; le solde est débité
      // de ce que le tour a réellement coûté (une Entreprise, illimitée, inscrit son débit sans bouger son solde).
      acces: accesCreditIa,
      debiterTenant: async (t, montant, sessionId) => { await credits.debiter(t, montant, { sessionId }); },
      // L'alerte aux admins quand le tour sort faute de crédit : une par jour et par espace, tenue en base (socle).
      alerterCreditEpuise: (t) => alerteCredit.alerter(t),
      // La clé d'une Entreprise à son plafond chez Vercel avant son plafond du mois : à nous de la remonter (lot B).
      alerterExploitation: (cle, texte) => alert(cle, texte),
      lireRun: async (t, runId) => {
        const run = await runStore.byId(t, runId);
        return run ? { status: run.status, currentNode: run.currentNode } : null;
      },
      agents: agentStore,
      // La mémoire de l'agent : les derniers messages du contact sur la borne que le tour pose (`MEMOIRE_JOURS`), le
      // message qui l'a déclenché compris. Lue et non reçue : `advance` ne porte pas le texte du message. `at` dit au
      // cerveau ce qui précède sa session (l'annonce d'IA ne compte qu'elle). Un modèle envoyé y entre par une
      // mention, jamais par son libellé d'aperçu, que l'agent recopiait (`entreeDeMemoire`, B10, livraison 9f).
      lireConversation: async (t, waId, depuis) => {
        const messages = await inboxStore.messagesDepuis(t, waId, depuis, MESSAGES_DE_CONTEXTE);
        return memoireDuFil(messages);
      },
      // Les vocaux transcrits avant le tour (2026-12-10), par le module du bouton de l'Inbox : même crédit, même débit,
      // même idempotence. Sans clé du Gateway ou sans modèle de transcription, rien : les vocaux restent `[audio]`.
      ...(config.AI_GATEWAY_API_KEY && config.TRANSCRIPTION_MODELE ? {
        transcrireVocaux: (t: string, waId: string, maintenant: number) => transcrireVocauxPourAgent({
          vocauxSansTranscription: (t2, w, depuis, limite) => inboxStore.vocauxSansTranscription(t2, w, depuis, limite),
          transcrire: deuxEssaisParVocal(compteurDebit, (t2, messageId) => transcrireMessage({
            messages: inboxStore,
            media: mediasRecusAgent,
            // 25 s et non les 120 s de l'Inbox : la passe précède la réponse de l'agent (`BUDGET_VOCAUX_MS`).
            transport: new FetchTransport(DELAI_TRANSCRIPTION_AGENT_MS),
            cle: config.AI_GATEWAY_API_KEY,
            modele: config.TRANSCRIPTION_MODELE,
            tailleMaxOctets: config.TRANSCRIPTION_TAILLE_MAX_KO * 1024,
            facturation: {
              acces: (t3) => accesCreditIa.acces(t3),
              commissionPour: commissionDeLEspace,
              tauxEurParDollar: config.EUR_PER_USD,
              debiter: async (t3, montant, note) => { await credits.debiter(t3, montant, { note }); },
            },
          }, t2, messageId)),
        }, t, waId, maintenant),
        // Le contrôle des propriétés en trop ne traverse pas un spread : posé sur l'objet intérieur (CLAUDE.md du dépôt).
      } satisfies Partial<RunTurnDeps> : {}),
      // Écriture conditionnelle de l'échéance d'inactivité : un run tué en cours de tour ressusciterait sinon
      // avec une échéance, et le balayeur déclencherait la branche « pas de réponse » d'un parcours fermé exprès.
      majRun: async (t, runId, nodeId, state) => { await runStore.setStateSiEncoreSur(t, runId, nodeId, state); },
      // Le fil est-il encore à nous ? Relu par le tour juste avant l'envoi, pas seulement à son entrée.
      mayAct: fil.peutAgir,
      // Le répondeur de l'espace, ou un parcours dont la sortie de ce bloc finit muette : une à trois lectures par clé
      // primaire par tour.
      sortiesMuettes: creerSortiesMuettes({ workflows: workflowStore, runs: runStore }),
      /**
       * 🔴 La garde d'opt-out de l'agent IA : sa réponse part par `envoyerTexteAgent`, qui appelle
       * `client.sendText` directement, sans passer par `WorkflowExecutor.apply`. Même lecture que l'exécuteur
       * de scénario, sur le même dépôt : deux lectures du même fait finiraient par diverger. Elle lit le STOP ET le
       * blocage (`machineSeTaitParWaId`) : un contact bloqué pendant une session recevait encore les réponses de
       * l'agent jusqu'à sa fin (essai réel du 2026-10-23).
       */
      estDesabonne: (t, waId) => contactStore.machineSeTaitParWaId(t, waId),
      // 🔴 Lot 4 : un numéro délié ou suspendu ne paie pas un tour dont la réponse ne partirait pas. Le Crédit WhatsApp à
      // sec non plus : même issue, la session reste ouverte et le prochain message relance l'agent.
      numeroBloque: async (t) => (await numeroBloqueDeLEspace(t)) || (await creditWhatsappBloque(t)),
      // 🔴 Deux agents de Messaging Me ne se répondent pas en boucle (2026-10-30).
      ecritParNosMachines: creerEcritParNosMachines(pool),
      // 🔴 Le message arrivé pendant un tour : le tour suivant, ou la remise « personne ne suit » quand la session est close.
      relais: creerRelaisDuTour({ inbox: inboxStore, queue, remettre: (...message) => fil.remettreSiPersonneNeSuit(...message) }),
      envoyer: (t, waId, texte) => envoyerTexteAgent(t, waId, texte),
      mesures: nodeEventStore,
      sortir: async ({ tenantId, waId, sessionId, sortie }) => {
        await workflowExecutor.sortirDuBlocAgent(tenantId, waId, sessionId, sortie);
      },
    };

    await queue.work(AGENT_TURN_QUEUE, async (data) => {
      const job = parseAgentTurnJob(data);
      if (!job) {
        // Un payload inexploitable est ignoré plutôt que de faire boucler la file jusqu'à la DLQ.
        // eslint-disable-next-line no-console
        console.error('agent-turn: payload inexploitable, ignoré');
        return;
      }
      // `runTurn` ne lève jamais sur un cas métier : une exception ici est une panne d'infrastructure, seul cas
      // où pg-boss doit rejouer le job.
      const res = await runTurn(job, agentTurnDeps);
      if (res.fait === 'erreur') {
        alert('agent-turn', `tour d'agent en échec (session ${job.sessionId}, sortie ${res.sortie ?? '?'})`);
      }
      // Groupe = l'espace, avec un plafond par espace : un client bavard n'occupe pas toutes les places de la
      // file (un tour peut attendre le modèle jusqu'à 120 s, plus la transcription de ses vocaux, `BUDGET_VOCAUX_MS`).
    }, { concurrency: config.AGENT_TURN_CONCURRENCY, groupConcurrency: config.AGENT_TURN_GROUP_CONCURRENCY });
  } else {
    // eslint-disable-next-line no-console
    console.warn('agent-turn: file NON consommée (AI_GATEWAY_API_KEY absente). Les blocs agent resteront muets.');
  }

  installGracefulShutdown(async () => {
    // Une ligne pour toutes les tâches : c'est ce qui rend l'oubli impossible.
    taches.arreterTout();
    // Le réveil des pauses en secondes, avant la file et le pool dont ses reprises ont besoin : plus aucune réclamation,
    // puis l'attente des reprises en vol. Ce qu'il laisse, le balayage du worker suivant le reprend.
    const coupees = await reveilCourt.arreter(ATTENTE_REVEIL_COURT_A_L_ARRET_MS);
    // eslint-disable-next-line no-console
    if (coupees > 0) console.warn(`arret: ${coupees} reprise(s) de pause en secondes encore en cours, coupee(s)`);
    await queue.stop();
    await pool.end();
  }, undefined, () => {
    // Levé avant toute fermeture : le run en cours a le temps de sortir proprement pendant qu'on ferme le
    // reste.
    arretDemande = true;
  });

  // Dérivé des files réellement consommées, jamais recopié : une liste écrite à la main serait une seconde
  // vérité à tenir alignée avec les `queue.work`.
  const files = queue.filesTravaillees();
  // eslint-disable-next-line no-console
  console.log(`messagingme-mba worker démarré (files: ${files.join(', ')})${dryRun ? ' [DRY_RUN]' : ''}`);
}
