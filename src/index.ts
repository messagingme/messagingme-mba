import { enteteParDestinataire } from './documents/entete';
import './charger-env';
import { PgActionsAgent } from './agent/actions.pg';
import { messagesInteractifsDuFormulaire } from './mba/messages-interactifs';
import { buildServer } from './server';
import { config, espacesDe } from './config';
import { adressesPubliques } from './lib/adresses-publiques';
import { lireJetonDesinscription } from './emails-produit/desinscription';
import { lireJetonPiece } from './workflow/piece-lien';
import type { DepsPubInscription } from './pub/inscription';
import { puisSignaler } from './pub/declencheurs';
import { surveillerOps } from './ops/tentatives';
import { PgActivationStore } from './ops/activation.pg';
import { PgEspacesDesAppels } from './ops/appels.pg';
import { PgPaysDesClients } from './account/pays-des-clients.pg';
import { PgParcoursConnexionStore } from './ops/parcours-connexion.pg';
import { PgOpsPagesStore } from './ops/pages.pg';
import { FichiersDesPages } from './propositions/fichiers';
import { DevisDesPages } from './propositions/generation';
import { Pennylane } from './propositions/pennylane';
import { Propositions } from './propositions/service';
import { PgPropositionsStore } from './propositions/store.pg';
import { envoyerTelegram, envoyerTelegramDetaille, sendTelegram, brancherLibelleur, repondreClic } from './ops/telegram';
import { creerLibelleurEspaces } from './ops/libelle-espaces';
import { creerVerificateurTurnstile } from './auth/turnstile';
import { creerSuiviRetoursInscription } from './auth/retours-inscription';
import { creerAlertesReserve } from './http/numero-fourni';
import { PgBossQueue } from './queue/pgboss';
import { pool, mesureAttentePool, creerPoolReception, mesureAttenteReception } from './db/pool';
import { PgCspRapportsStore } from './csp/store.pg';
import { construireSocle } from './socle';
import { creerPlaceDuVisiteur } from './comptes/gel';
import { PgGestionDesComptes } from './comptes/gestion.pg';
import { fixerBudget, lireBudget } from './budget-meta/reglage';
import { PgContactHistoryStore } from './crm/contact-history.pg';
import { PgTagStore } from './crm/tag-store.pg';
import { PgSegmentsEnregistresStore } from './crm/segments-enregistres.pg';
import { PgDossierStore } from './dossiers/store.pg';
import { ensureFieldByKey } from './crm/fields';
import { PgPersistanceFormulaire } from './flow/persistence.pg';
import type { DepsFormulairesMcp } from './mcp/outils-formulaires';
import type { DepsSuppressionMcp } from './mcp/outils-suppression';
import type { AutomationRouteDeps } from './http/automations';
import type { WorkflowRouteDeps } from './http/workflows';
import { PgCampaignDraftStore } from './campaign/draft-store.pg';
import { PgConfirmations } from './campaign/confirmation.pg';
import type { CampaignRouteDeps } from './http/campaigns';
import type { OffrePaiementRouteDeps } from './http/offre-paiement';
import type { UsersRouteDeps } from './http/users';
import type { ConversationMessage } from './inbox/store.pg';
import { PgStatsStore } from './stats/store.pg';
import { PgConversationStatsStore } from './stats/conversation-stats.pg';
import { PgPerformanceStore } from './stats/performance.pg';
import { lirePerformance } from './stats/performance';
import { PgEquipeStore } from './stats/equipe.pg';
import { lireEquipe } from './stats/equipe';
import { creerChiffrage } from './stats/chiffrage';

import { cacheCourt } from './lib/cache-court';
import { journaliser } from './lib/journal';
import { PgEnveloppeCsmStore, PgSeanceCsmStore } from './csm/console/seance-store.pg';
import type { ExecuteurOutilsCsm } from './csm/console/executeur';
import { runCorrectionSweep, type DepsCorrection } from './csm/suivi/correction';
import { PgCorrectionsSuivi } from './csm/suivi/corrections.pg';
import { creerPrevenirDuSuivi } from './csm/suivi/email';
import type { CsmRouteDeps } from './http/csm';
import { PgUserAuthStore } from './auth/store';
import { PgMfaStore } from './auth/mfa-store.pg';
import { estAdresseOps, sessionAnterieure } from './auth/middleware';
import type { ActionMfa } from './auth/mfa';
import { PgUserStore, type EspaceNe } from './user/store.pg';
import { PgInscriptionsSansSuite } from './user/inscriptions-sans-suite.pg';
import { PgGroupesStore } from './inbox/groupes.pg';
import { PgDemarrageStore } from './demarrage/store.pg';
import { PgAuthTokenStore } from './auth/token-store.pg';
import { verifyGoogleIdToken } from './auth/google';
import { PgApiKeyStore } from './auth/api-key-store.pg';
import { PgOauthStore } from './oauth/store.pg';
import { PgOauthClientsStore } from './oauth/clients.pg';
import { lecteurDeFichesProduction } from './oauth/fiche-client';
import { PgPlafondEspaceStore } from './auth/plafond-espace.pg';
import { QuotaSuppressions, creerModelesDuLancement } from './offres/compteurs';
import { PgOffresStore } from './offres/offre.pg';
import { PgAbonnementsOffreStore } from './offres/abonnements-offre.pg';
import { PgEssaisStore } from './offres/essai.pg';
import { auNomDe, type Signature } from './agences/signature';
import { poserConsoleDesEspaces } from './lib/lien-conversation';
import { AdressesDesEspaces, originesDesAgences } from './agences/adresses';
import { PgMarquesStore } from './agences/marque.pg';
import { fermerAdresse, ouvrirAdresse, renvoyerAdresse } from './agences/vercel';
import { PgAgencesStore } from './agences/store.pg';
import { plafondDesInvitations } from './agences/plafond-invitations';
import { PgDevisesStore } from './offres/devise.pg';
import { deviseDuPays, type Devise } from '../web/lib/partage/devises';
import { alignerLesLignes } from './agences/ligne';
import { PgComptesAgenceStore } from './agences/mois.pg';
import { coutsDeLAgence } from './agences/couts.pg';
import { historiqueDeLAgence } from './agences/historique.pg';
import { vueDeLAgence, type AgenceRouteDeps } from './http/agence';
import type { ClientsAgenceRouteDeps } from './http/clients-agence';
import type { DepsAgenceMcp } from './mcp/outils-agence';
import { refusDevenirAgence, type DepsDevenirAgence } from './agences/ouverture';
import { abandonnerEssai, ouvrirEssai, type DepsEssai as DepsEssaiOffre } from './offres/essai';
import { finirLesOptionsDesEssais } from './offres/fin-essai-option';
import { etatPourLeSupport } from './http/support-connexion';
import { jugerDescente, ouvrirPro, ouvrirPortailPro, type DepsPro } from './stripe/pro';
import { creerSoloApresDescente } from './stripe/descente-solo';
import { changerSieges, siegesChezStripe, type DepsSieges } from './stripe/sieges';
import { packsContactsChezStripe, type DepsPacksContacts } from './stripe/packs-contacts';
import {
  changerPacksContactsDeLOffre, finDeDroitPacks, packsBusinessChezStripe, resilierPacksChezStripe, type DepsFinDeDroitPacks,
  type DepsPacksBusiness,
} from './stripe/packs-business';
import { PgPacksBusinessStore } from './offres/packs-business.pg';
import { formuleEnRetard, formuleEtPrise, optionPrenable, repriseOuverte } from './offres/formule-payee';
import { connexionParLaLigne, fenetreRefuseeParLaLigne, numeroAvecCarte, solutionDuPartenaire, type DepsFenetrePartenaire } from './credit-whatsapp/fenetre-partenaire';
import { poserLaLigne, type DepsPose } from './credit-whatsapp/pose';
import {
  arreterLesLignesEtLeursAttaches, creerAttacheLigne, relancerLesLignesEtLeursAttaches, type DepsCycleAttache,
} from './credit-whatsapp/attache';
import { brancherFinDeDroit, changerPlaces, finDeDroitOption, optionChezStripe, optionEnVente, ouvrirOption, resilierOptionChezStripe, type DepsFinDeDroitOption, type DepsOptionCredit } from './stripe/option-credit-whatsapp';
import { signalerConversion, signalerConversionDuPro, type DepsConversion } from './credit-whatsapp/conversion';
import { lireEtatLigne } from './credit-whatsapp/etat-ligne';
import { changerResiliationPro, demarrerProMaintenant, type DepsDemarrerPro, facturesDeLEspace, abonnementChezStripe, tarifDuPro, type DepsGestionPro } from './stripe/gestion-pro';
import { creerVueOffre } from './offres/vue';
import { appelsDuJourEnVigueur } from './auth/plafond-jour';
import { appelsDuMoisEnVigueur } from './auth/plafond-mois';
import { upsertContactsFromApi } from './api/contacts-upsert';
import { creerServiceContactsV1 } from './api/contacts-v1';
import { PgReachabilityStore } from './rcs/reachability.pg';
import { joignabiliteRcsToutesFormes } from './rcs/reachability';
import { verdictModele } from './api/modele-envoi';
import { resoudreFiche } from './api/fiche';
import { appliquerConsentement, depsConsentementDe } from './api/consentement';
import { enfilerPremierMessage, enfileurPremier, type DepsPremierMessage } from './application/premier-message';
import { PgPremiersMessages } from './application/premier-message.pg';
import { espaceAideDe } from './application/aide-connexion';
import { numeroMontre } from './application/aide-reponse';
import { traiterRapportRcs } from './rcs/rapport-livraison';
import { traiterMessageEntrantRcs } from './rcs/message-entrant';
import { envoyerRcsLibre, phraseOperateur, type DepsRcsLibre } from './rcs/envoyer-libre';
import { PLAFOND_CONTACTS_ERREUR, type StatsRouteDeps } from './http/stats';
import { viderVersLaBase } from './ops/pool-attentes.pg';
import { viderLatencesVersLaBase } from './ops/latence-http.pg';
import { nomDeCopie } from './ops/nom-copie';
import { hostname } from 'node:os';
import { PgStockageStore } from './ops/stockage.pg';
import { PgCreditsOpsStore } from './ops/credits.pg';
import { creerSurveillanceWorkers } from './ops/surveillance-workers';
import { MesureLatenceHttp } from './ops/latence-http';
import { MesureHttpEspaces } from './ops/http-espaces';
import { viderEspacesVersLaBase } from './ops/http-espaces.pg';
import { PgWorkflowReportStore } from './workflow/reports.pg';
import type { DepsScenariosApi } from './workflow/scenarios-api';
import { lireFichierDuBloc } from './meta/template-media';
import { lienDe, lienTraceAvecJeton } from './links/rewrite';
import { fabriquerJeton } from './links/jeton-contact';
import { newTrackingCode } from './ids/code';
import type { AuditSink } from './audit/journal';
import { resolveScenario, resolveNode } from './ids/resolve';
import { relanceurDeCampagnes } from './campaign/enqueue';
import { PgSalesforceStore } from './salesforce/store.pg';
import { creerClientSalesforce } from './salesforce/client';
import { connecter as connecterSalesforce, deconnecter as deconnecterSalesforce } from './salesforce/connexion';
import type { SalesforceRouteDeps } from './http/salesforce';
import type { ShopifyRouteDeps } from './http/shopify';
import type { ContactVitrineDeps } from './http/contact-vitrine';
import { depotSandbox, soumissionHubspot } from './http/livre-blanc-vitrine';
import type { ShopifyWebhooksRouteDeps } from './http/shopify-webhooks';
import { PgShopifyStore } from './shopify/store.pg';
import { PgWooStore } from './woocommerce/store.pg';
import { FILE_REPRISE_WOO, cablerRepriseWoo } from './woocommerce/reprise';
import type { DepsGestionWoo } from './woocommerce/gestion';
import {
  commandesModifiees, creerWebhook as creerWebhookWoo, listerNosWebhooks, reactiverWebhook as reactiverWebhookWoo, sonderBoutique,
  supprimerWebhook as supprimerWebhookWoo,
} from './woocommerce/api';
import { relireBoutiques, type DepsRelectureWoo } from './woocommerce/relecture';
import { FILE_WOO_BRANCHEMENT } from './woocommerce/finalisation';
import type { WooRouteDeps } from './http/woocommerce';
import type { WooPubliquesRouteDeps } from './http/woocommerce-publiques';
import type { WooWebhooksRouteDeps } from './http/woocommerce-webhooks';
import { PgVentesStore } from './shopify/ventes.pg';
import { PgJoignabiliteStore } from './shopify/joignabilite.pg';
import { chiffreVentes } from './shopify/chiffre';
import { PgCoutLeviersStore } from './shopify/cout-leviers.pg';
import { roiVentes } from './shopify/roi';
import type { DateRange } from './stats/range';
import { FILE_PREUVE_UTM } from './shopify/preuve-utm';
import { demanderJeton, verifierBoutique } from './shopify/connexion';
import { lireClientsAbonnes } from './shopify/clients';
import { abonnerWebhooks } from './shopify/abonnements';
import { PgModelesDeBloc } from './workflow/modeles-de-bloc.pg';
import { creerModeleDuBloc, relireModelesDeBloc, type DepsMenage, type DepsPublication } from './workflow/modeles-de-bloc';
import type { ModelesDeBlocDep } from './http/workflows';
import { importContacts } from './crm/import';
import type { DepsGestionShopify } from './shopify/gestion';
import { FILE_REPRISE, cablerReprise } from './shopify/reprise';
import { PgReprisesStore } from './shopify/reprises.pg';
import { FILE_COLLECTIONS, cablerCollections } from './shopify/collections';
import { PgCollectionsStore } from './shopify/collections.pg';
import { FILE_ETIQUETTES, cablerEtiquettes } from './shopify/etiquettes';
import { PgEtiquettesStore } from './shopify/etiquettes.pg';
import { FILE_OUBLI_MODELE } from './shopify/preparation';
import { CHAMP_LIEN_SUIVI, traiterWebhookShopify, type DepsTraitementShopify } from './shopify/traitement';
import { traiterCommandeWoo, type DepsTraitementWoo } from './woocommerce/traitement';
import type { DepsLignesWoo } from './woocommerce/lignes-gestion';
import { relancerPaniers, type DepsRelance } from './shopify/relance';
import { effacerContacts } from './crm/effacement';
import { signalDeLAccuse, signalDuClic } from './signaux/emetteur';
import { plafondLePlusBas } from './campaign/pacing';
import {
  fetchHubspotLists, disconnectHubspot, fetchHubspotDealStages, lireHubspotPortal, poserModeTaches, lireChampsHubspot, poserChampsHubspot,
  lireContactsListeHubspot, importerContactsListeHubspot, numerosDeListeHubspot,
} from './crm/hubspot-service';
import { effacementsDu, remplacementPour } from './crm/remplacement';
import type { HubspotImportRouteDeps } from './http/hubspot-import';
import { lireBoitesInbox, brancherInbox, debrancherInbox } from './crm/hubspot-service';
import { PgInboxHubspotStore } from './hubspot/inbox';
import { PgLignesHubspot } from './hubspot/lignes.pg';
import { scenariosLancesParWorkflow } from './hubspot/lignes';
import { servirLigneHubspot, type DepsCircuitHubspot, type EvenementDeLigne } from './hubspot/circuit';
import { balayerRendezVous, type DepsRendezVous } from './hubspot/rendez-vous';
import type { HubspotInboxRouteDeps } from './http/hubspot-inbox';
import type { HubspotChoixRouteDeps } from './http/hubspot-choix';
import type { HubspotInstallRouteDeps } from './http/hubspot-install';
import type { DepsLignesHubspot } from './hubspot/lignes-gestion';
import type { HubspotChampsRouteDeps } from './http/hubspot-champs';
import type { HubspotEventRouteDeps } from './http/hubspot-events';
import { etatLigneHubspot, type HubspotConversationDeps } from './http/hubspot-conversation';
import type { HubspotWorkflowDeps } from './http/hubspot-workflow';
import { plafondsDesWorkflows } from './hubspot-workflow/plafonds';
import { declarerChampsHubspot, type ChampChoisi, type ChampLibelle } from './hubspot-workflow/champs';
import { PgATraiterHubspot } from './inbox/a-traiter-hubspot.pg';
import { PlafondPartage } from './auth/plafond-partage';
import { getEtatPassage } from './analysis/enrichment';
import type { ChoixHubspotEcrit } from './settings/store.pg';
import type { ModeTaches } from './account/types';
import { PgTemplateHintStore } from './crm/template-hints.pg';
import { MetaMediaClient } from './meta/media';
import { pullFromInfo, pullFromError } from './account/pull';
import { makeDbReadinessCheck } from './db/readiness';
import { lanceurBalayageRisque } from './engagement/cablage';
import { PgChannelsMeConnectionStore } from './channels-me/connection-store.pg';
import { PgChannelsMeLinkStore } from './channels-me/link-store.pg';
import { PgChannelsMePostStore } from './channels-me/post-store.pg';
import { ChannelsMeClient } from './channels-me/client';
import { creerPublicationChannelsMe, type PublicationChannelsMeDeps } from './channels-me/publication';
import type { ChannelsMeRouteDeps } from './http/channels-me';
import type { PubsRouteDeps } from './http/pubs';
import { PgWidgetStore, type WidgetRow } from './widgets/store.pg';
import { qrSvg } from './widgets/qr';
import { NOTRE_BADGE } from './widgets/script';
import type { DepsPresentation } from './widgets/presentation';
import { adresseDuPanneau } from './widgets/adresses';
import { cleDeStockage } from './chat-site/jeton';
import { PgLectureDuSite } from './chat-site/lecture.pg';
import { creerRepriseDeLEquipe } from './chat-site/reprise';
import { retirerLeCompteApplication, servirLeCreditSiRelie, type DepsConnexionApplication } from './application/connexion';
import { conflitDansLEspace } from './widgets/phrases';
import { gestionDesWidgetsEnBase, type DepsWidgets } from './widgets/gestion';
import { etatDuScenario } from './workflow/store.pg';
import { ATTENTE_REVEIL_COURT_A_L_ARRET_MS } from './workflow/reveil-court';
import { enfilerEvenementAutomation, type AutomationEventJob } from './automation/event-job';
import { BORNE_HAUTE_DES_DATES, ECHEANCES_MAX } from './automation/echeances';
import type { ChampsFiche } from './campaign/build';
import { RateLimiter } from './auth/rate-limit';
import { resolveTenantCode } from './ids/tenant-code';
import { MetaEmbeddedSignupClient } from './meta/embedded-signup';
import { noteurDHistorique } from './historique-whatsapp/passe';
import { PgHistoriqueWhatsAppStore } from './historique-whatsapp/store.pg';
import {
  ACTIONS_SANS_RETOUR, annuleeParRedirection, connecterParRedirection, FENETRE_AIDE_CONNEXION_MS, journaliserEtape,
} from './http/embedded-signup';
import { adresseDeMeta, signerEtat } from './http/embedded-signup-retour';
import { ETAPES_FENETRE } from '../web/lib/partage/parcours-connexion';
import { setTimeout as dormir } from 'node:timers/promises';
import { activationPour, type MbaRouteDeps } from './http/mba';
import { listerOutilsMba, type MbaOutilsDeps } from './http/mba-outils';
import type { MbaHandoffMode } from './settings/store.pg';
import type { DepsReglageRepondeur } from './repondeur/reglage';
import { PgVersionsScenario } from './workflow/versions.pg';
import { PgDeroule } from './workflow/deroule.pg';
import { PgMisesEnLigne } from './mise-en-ligne/store.pg';
import type { DepsMisesEnLigne } from './mise-en-ligne/mise-en-ligne';
import { depsCeQuiPart } from './mise-en-ligne/ce-qui-part';
import { randomBytes, randomUUID } from 'node:crypto';
import { fetchUrlBorne } from './lib/page-distante';
import { signSession, signLienNumero } from './auth/token';
import { PgFinisChezMeta } from './account/fini-chez-meta';
import { CODES_NUMERO_DE_L_APPLICATION, FENETRE_SANS_RETOUR_DITE_MS, lireEtatConnexion, numeroActifPourLeLien, numeroConnecteDe } from './otp/etat-connexion';
import { PgAbonnementsNumeroStore } from './stripe/abonnements.pg';
import { ouvrirAbonnement, ouvrirPortail, programmerFinDuNumero, type DepsAbonnement } from './stripe/abonnement';
import { reglerModeHandoff } from './mba/handoff';
import { carouselSendBlocker } from './meta/template-components';
import { creerEnvoiModeleInbox } from './inbox/envoi-modele';
import { affichageDansLaLangue } from './inbox/contenu-modele';
import type { DepsEnvoiModeleDansLeFil } from './inbox/envoi-operateur';
import { PgRcsMessageStore } from './rcs/message-store.pg';
import { PgDocumentsContact } from './documents/store.pg';
import { telechargerDocumentProduction } from './documents/recopie';
import { PgRcsMediaStore } from './rcs/media-store.pg';
import { prefixeEspace } from './lib/magasin-objets';
import { urlFichier } from './medias/fichier';
import { newMediaCode } from './ids/code';
import { verifierCleRcs } from './rcs/channel-info';
import type { RcsChannelRouteDeps } from './http/rcs-channel';
import { fetchGet } from './lib/http-get';
import { lireConsommationEquipe } from './agent/llm/consommation-equipe';
import { creerLecteurCockpit } from './ops/cockpit';
import { creerLecteurFacture } from './ops/facture-scaleway';
import { creerVeilleSante, INTERVALLE_VEILLE_SANTE_MS } from './ops/veille-sante';
import { creerCapture } from './ops/incidents';
import { creerDeclencheur } from './ops/incidents-declencheur';
import { PgIncidentsStore } from './ops/incidents.pg';
import { lireEntreesSante, sourcesSante } from './ops/sante-lecture';
import { evaluerSante } from './ops/sante';
import { lireCatalogueGateway } from './agent/llm/modeles-gateway';
import { modelesProposables, type ModeleGateway } from './agent/modeles';
import { contactVars } from './crm/render';
import { resolveHintParams } from './crm/template';
import { FetchTransport, HTTP_TIMEOUT_MODELE_MS } from './meta/http';
import { creerRechercheSemantique } from './agent/recherche';
import { creerRepondeur } from './aide/repondre';
import { creerRecap } from './aide/recap.pg';
import { creerRecapRedige, creerRedacteurRecap, gabarit } from './aide/recap-rendu';
import { creerTraducteur, type LangueConsole } from './traduction/traduire';
import { PgTraductionStore } from './traduction/traduire.pg';
import { traduireFil } from './traduction/fil';
import { creerAppelConnecteur, creerResolveurHttp } from './agent/resolvers/http';
import { creerResolveurMcp } from './agent/resolvers/mcp';
import { lireContexteAvecReglages } from './agent/contexte';
import { transcrireMessage } from './inbox/transcrire';
import { transcrire } from './agent/llm/transcription';
import { PgNumerosFournisStore } from './otp/store.pg';
import { creerClientDidww } from './didww/client';
import { PgLiberationStore } from './numero/liberation.pg';
import { PgSuppressionEspaceStore } from './ops/suppression-espace.pg';
import { PgDeconnexionNumeroStore } from './account/deconnexion-numero.pg';
import { deconnecterNumero } from './account/deconnexion-numero';
import { programmerLaFinDuNumero } from './numero/fin-abonnement';
import { servirLAttente } from './numero/reserve';
import type { ContexteTiers } from './ops/suppression-espace';
import type { OpsSuppressionDeps } from './http/ops-suppression';
import { creerDuplicationScenario } from './ops/duplication/service';
import { PgDuplicationStore } from './ops/duplication/store.pg';
import { TokenInvalidError } from './meta/credentials';
import { lireMediaRecu, mediasRecusParEspace } from './inbox/media-entrant';
import { TAILLE_MAX_IMAGE_MCP } from './mcp/outils-inbox';
import { membreListe } from './mcp/outils';
import { ETAPES_CHEZ_META } from '../web/lib/partage/gestes-numero';
import { pageDeRendezVous } from '../web/lib/partage/rendez-vous';
import { PgGuetInbox } from './inbox/guet.pg';
import { creerOuvertureConversationInbox } from './inbox/ouverture';
import { PgConversationsV1 } from './api/conversations-v1.pg';
import type { DepsRepondre } from './inbox/repondre';
import { assurerCleGateway, creerAssureurDeCle, remonterPlafondApresRecharge, remonterPlafondCle, revoquerCleGateway, type DepsProvisionCle } from './agent/provisionner-cle';
import { decryptSecret, encryptSecret } from './crypto/secretbox';
import { FILE_KLAVIYO, cablerSynchroKlaviyo } from './klaviyo/synchro';
import { PgKlaviyoStore } from './klaviyo/klaviyo.pg';
import { PgCalendlyStore } from './calendly/store.pg';
import { PgRelancesCalendlyStore } from './calendly/relances.pg';
import { blocDansLeScenario } from './calendly/relance';
import { fetchCalendly } from './calendly/api';
import { calendlyBranchable } from './calendly/branchement';
import { googleSheetsDisponible } from './google/lecture';
import { PgConnexionsGoogle } from './google/connexions.pg';
import { fetchGoogle } from './google/http';
import { creerJetonsGoogle, revoquerGoogle, type ConfigOauthGoogle } from './google/oauth';
import type { ReponsesEmailDep, RevocationGmail } from './http/email';
import { PgFilsEmail } from './email/fils.pg';
import { langueDeLaPersonne } from './email/langue-personne.pg';
import { codeDePiece } from './chat-site/pieces';
import { SOURCE_STOP_EMAIL } from './crm/consentement';
import { FILE_RETRAIT_STOP, creerOptOutEntrant } from './mba/retrait-stop';
import { traiterInvite, type DepsTraitementCalendly } from './calendly/traitement';
import { creerMarqueurCalendly, marquerCorpsDeMessage } from './calendly/marque';
import { mediaDeLaMediatheque } from './inbox/fichier-joint';
import { resolutionPublique } from './lib/adresse-privee';
import { FILE_EVENEMENTS_ENVOI, appelProduction } from './evenements/envoi';
import type { DepsGestionEvenements } from './evenements/gestion';
import { PgAbonnementsIaStore } from './evenements/abonnements-ia.pg';
import type { DepsAbonnementsIa } from './mcp/evenements';
import { PgBrouillonsPubStore } from './pubs/brouillons.pg';
import type { DemandeCreation } from './pubs/creation';
import { creerAccesPublicitaire } from './pubs/acces-publicitaire';
import { PgAudiencesPubStore } from './pubs/audiences.pg';
import { creerAudienceDepuisSegment } from './pubs/audience-creation';
import { FILE_AUDIENCE_PUSH } from './pubs/audience-liste';
import { PgAgentSessionStore } from './agent/session-store.pg';
import { PgMcpStore } from './agent/mcp/store.pg';
import { creerRafraichissementMcp } from './agent/mcp/rafraichissement';
import { PgEntretienStore } from './agent/setup/entretien-store.pg';
import { PgEntretienMbaStore } from './mba/assistant/entretien-store';
import { lireInventaireMba } from './mba/assistant/inventaire';
import { PgDepenseStore } from './assistant/budget';
import type { AgentSimpleRouteDeps } from './http/agent-simple';
import { boutiqueDeLEspace } from './agent/simple-boutique';
import { lireDomainePublic } from './shopify/domaine-public';
import type { IntegrationsFiche } from './agent/setup/couverture';
import { PgHistoriqueStore } from './reglages/historique.pg';
import { jetonsOAuth } from './agent/jeton-oauth';
import { creerEprouverSource } from './agent/eprouver-source';
import type { AgentToolsRouteDeps } from './http/agent-tools';
import type { AgentRequetesRouteDeps } from './http/agent-requetes';
import type { AgentMcpRouteDeps } from './http/agent-mcp';
import { GatewayChatClient } from './agent/llm/chat-client';
import { alerterAuPlafondDeLaCleMaison } from './agent/llm/alerte-cle-maison';
import { consommateurAgent, consommateurMba } from './agent/consommateur';
import { type OutilAPublier } from './mba/publication';
import { outilsAPublier } from './mba/outils-a-publier';
import { blocsProposables } from './mba/outils-maison';
import { creerGestesEnvoi } from './mba/gestes-envoi';
import { creerSignalerEchecTardif } from './mba/signaler-echec-tardif';
import { creerAttendreFinDuTour } from './mba/fin-de-tour';
import { cleAJour, depsCleRelaisDepuis } from './mba/cle-relais';
import { creerAppliquerGeste } from './mba/appliquer-publication';
import { creerPublicationMba } from './mba/orchestration-publication';
import { baseDuRelais } from './mba/relais';
import { resolveursSimulation } from './agent/resolvers/simulation';
import { JOURNAL_MUET } from './agent/journal-muet';
import { installGracefulShutdown, arreterApi } from './shutdown';
import { creerTravauxEnVol } from './lib/en-vol';
import { ATTENTE_GESTES_A_L_ARRET_MS } from './http/mba-relais';
import { catalogueBranchable } from './http/agent-setup';
import type { CountryCode } from 'libphonenumber-js';
import { handlerMaison } from './agent/outils-maison';
import type { TemplateSummary } from './meta/templates';
import { listerModeles as listerModelesRehabilites, type DepsGestionModeles } from './templates/gestion';
import { executerChezMeta } from './ops/duplication/meta-execution';
import { statutsDuModele, type DepsCreationModele } from './api/creer-modele';
import { lireFichierDonne, placesDeTelechargement, telechargerEnteteProduction, telechargerFichierProduction } from './api/entete-par-url';
import type { RcsMediaRouteDeps } from './http/rcs-media';
import { jugerCible, lancerEnvoiPublic, type DepsEnvoiPublic } from './api/envoi-public';
import type { ContactsRouteDeps } from './http/contacts';
import { tenter } from './lib/tenter';
import { messageDe, texteDe } from './lib/erreur';
import { PgStripeStore } from './stripe/store.pg';
import { estCleLive, FetchTransportStripe } from './stripe/client';
import { creerPayeurAutorise, type CreditPaiementRouteDeps } from './http/credit-stripe';
import { ouvrirAchatCreditWhatsapp, type DepsAchatWhatsapp } from './stripe/achat-whatsapp';
import type { CreditWhatsappRouteDeps } from './http/credit-whatsapp';
import { achatPermis, ongletCreditWhatsapp, surLaLigne, type DepsAchatPermis } from './credit-whatsapp/achat-permis';
import type { AgentsRouteDeps } from './http/agents';
import type { AgentTestRouteDeps } from './http/agent-test';
import type { AgentKnowledgeRouteDeps } from './http/agent-knowledge';
import { importerLeSiteDeLEntretien, type DepsConnaissance } from './agent/connaissance';
import type { Origine } from './reglages/historique';
import { creerOffreDeBienvenue } from './account/offre-bienvenue';
import { creerGelMembres, roleEffectif } from './offres/membres';
import { commissionPour } from './offres/commission';
import { inclutLeNumero, surFinDeLOffreManuelle, surFinDuPro, surNumeroPayePendantLEssai, surPassageEnPro, type DepsNumeroInclus } from './offres/numero-inclus';
import { contratOpenapi } from './api/openapi';
import { creerAccompagnementConnexionNumeroMcp } from './mcp/connexion-numero';
import { creerAttenteMessages } from './mcp/attente-messages';
import { lireEtatDuCompte } from './http/account';
import { activerNumero, demanderCodeNumero } from './account/connexion-numero';

/**
 * Le nom de cette copie de l'API dans `/ops` et dans ses alertes : `api` seule, `api-<copie>` à plusieurs, et
 * `API_COPIE=auto` le tire du nom d'hôte, distinct pour chaque copie d'un autoscaling (`src/ops/nom-copie.ts`).
 */
const NOM_API = nomDeCopie(config.API_COPIE, hostname());

async function main(): Promise<void> {
  /**
   * Les deux bases d'adresses publiques, résolues une fois. `PUBLIC_API_URL` vide rend exactement ce que
   * `APP_URL` rendait : la règle et son cas particulier vivent dans `src/lib/adresses-publiques.ts`.
   */
  const adressesApi = adressesPubliques(config.APP_URL, config.PUBLIC_API_URL);
  // Et celles d'un espace : le domaine neutre pour le marchand d'une agence, les nôtres pour tous les autres.
  const adresses = new AdressesDesEspaces(pool, config);
  const agences = originesDesAgences(config.DOMAINE_AGENCES);
  // Chaque alerte Telegram qui cite un espace par son uuid le cite aussi par « Nom » (code) (2026-11-19).
  brancherLibelleur(creerLibelleurEspaces(pool));

  // L'API ne fait qu'EMPILER : elle PRÊTE son pool applicatif à pg-boss, qui n'en ouvre aucun à lui. Une copie de
  // l'API ne retient donc plus aucune connexion de session, et N copies ne multiplient plus `PGBOSS_MAX` (lu par le
  // seul worker). Prêter éteint aussi la migration, la supervision et l'écoute : c'est le worker qui les fait
  // (`PgBossQueue`). Contrepartie : un enfilement attend sur le MÊME pool que les requêtes de la console, ce que
  // mesure `mesureAttentePool` ; celui de la réception de Meta a son propre pool (plus bas).
  const queue = new PgBossQueue(pool, config.PGBOSS_SCHEMA);
  // Un event `error` de pg-boss non capté est une exception non gérée qui tue l'API. On le journalise
  // et on laisse tourner : une saturation ponctuelle du pooler ne doit pas coûter un redémarrage.
  // eslint-disable-next-line no-console
  queue.onError((err) => console.error('[pg-boss:api]', messageDe(err)));
  await queue.start();
  /**
   * La réception de Meta empile par SA file, sur SON pool (lot 14, `creerPoolReception`) : une rafale sur `/v1`, `/mcp`
   * ou la console ne fait plus attendre l'accusé d'un webhook. `buildServer` ne se sert de sa `queue` que pour le
   * récepteur ; tout ce qui empile ailleurs dans l'API garde `queue`.
   */
  const poolReception = creerPoolReception();
  const queueReception = new PgBossQueue(poolReception, config.PGBOSS_SCHEMA);
  // eslint-disable-next-line no-console
  queueReception.onError((err) => console.error('[pg-boss:reception]', messageDe(err)));
  await queueReception.start();

  /**
   * Le socle commun avec le worker (`src/socle.ts`) : les dépôts, le dépôt de contacts qui annonce chaque opt-out
   * (au connecteur du client et aux signaux), l'émetteur de signaux, la pile d'envoi Meta et ses freins, le
   * résolveur e-mail et le runtime de scénario. Appelé une fois : ses caches sont ceux de ce processus, et les
   * routes qui les invalident (numéro délié, comptes e-mail, réglage des signaux) visent ces instances-là.
   * Tout ce qui suit ne vit que dans l'API.
   */
  const {
    transport, repo, recipientStore, integrationBatch, espacesBatch, signauxKlaviyo, espacesKlaviyo, emetteur, contactStore, fieldStore, inboxStore,
    adressesEvenements, envoisEvenements, espacesEvenements,
    settingsStore, flowStore, idempotencyStore, auditStore, erreursLivraison, echecsMessages, poolAttentesStore,
    httpLatencesStore, httpEspacesStore, mesuresTachesStore, mesuresFilesStore, santeStore, memoireWorkersStore, seuilsStore, nodeEventStore, trackedLinkStore, webhookStore, verrousCourts, compteurDebit, phoneStatusStore, opsStore, heartbeatStore, workflowStore,
    automationStore, agentStore, knowledgeStore, connaissanceDesAgents, rechercheSemantique, toolCatalog, journalAppels, credits, reglagesCreditWhatsapp,
    reglageBudgetMeta, lignesCreditWhatsapp, optionsCreditWhatsapp, estimerCreditCampagne, creditWhatsapp, conditionsCreditWhatsapp, agentSources, agentRequetes, essaisStore, essaisMbaStore, depotAide, emailAccounts, emailTemplates, emailResolver, wabaDeLEspace,
    numeroDelieStore, gardeNumeroDelie, gardeNumeroSuspendu, gardeNumeroGele, gelNumeros, gardeCreditWhatsapp, esCredentialsStore, metaCredentials, metaFactory, connexionsPub, connexionPub, publicites,
    clientPubs, clientCreationPubs, workflowRuntime, suitesDuSite, clesGateway, provisionCle, accesCreditIa, fil, listeDeLAgent, offres, quotaModeles,
    emailsProduit, envoisResend, paiementRefuse, optionSansDroit, optionArretee, emetteurEmails, envoiApplication, comptesApplication, clientApplication,
    lienConversation,
    magasinObjets, conversionsMeta, emetteurConversions,
  } = construireSocle({ pool, queue, config });

  /**
   * L'accord publicitaire coché à la création d'un compte, et les conversions de nos publicités (pixel, lot 2,
   * `src/pub/`) : les trois routes de création (`/auth/signup`, `/auth/google`, `/oauth/consentement/google`)
   * partagent ces dépendances. Fonction éteinte : l'accord s'enregistre quand même (il vaut pour plus tard), mais
   * l'émetteur ne réserve rien.
   */
  const pubInscription: DepsPubInscription = {
    enregistrerConsentement: (adresse, pub, navigateur) => conversionsMeta.enregistrerConsentement(adresse, pub, navigateur),
    marquerAdresseProuvee: (adresse) => conversionsMeta.marquerAdresseProuvee(adresse),
    signaler: (f) => emetteurConversions.signaler(f),
  };
  /**
   * L'activation d'un espace, la graine de nos look-alike : son premier numéro vérifié, par l'une des deux filières
   * (Cloud, application). Signalé APRÈS le geste qui existe (`puisSignaler`), qu'une offre ait été servie ou non ; la
   * réservation fait d'un geste répété un seul fait.
   */
  const signalerNumero = (tenantId: string): Promise<void> => emetteurConversions.signaler({ evenement: 'NumeroConnecte', tenantId });

  /**
   * La clé de chiffrement est-elle utilisable ? Mesuré UNE fois, avec la vraie fonction de chiffrement et non une copie
   * de sa règle : c'est exactement ce que les enregistrements de secrets appelleront, et `config.ENCRYPTION_KEY` ne
   * change pas pendant la vie du process. Lu par les webhooks sortants, Shopify, l'intégration par lot et Salesforce.
   */
  const chiffrementPret = (() => {
    try {
      encryptSecret('sonde', config.ENCRYPTION_KEY);
      return true;
    } catch {
      return false;
    }
  })();

  /**
   * Les webhooks sortants (lot 12) : UNE gestion, partagée par la route de la console et les outils MCP. Le secret est
   * chiffré ici (jamais stocké en clair), l'essai part par les mêmes gardes que le worker (`fetchPublic`), et chaque
   * écriture d'une adresse invalide le cache de l'émetteur de l'API : elle reçoit aussitôt ce que l'API émet.
   */
  const gestionEvenements: DepsGestionEvenements = {
    adresses: adressesEvenements,
    envois: envoisEvenements,
    limiteAdresses: async (tenant) => (await offres.offreDe(tenant)).droits.limites.adressesWebhook,
    typesDuSoloOuverts: async (tenant) => (await offres.offreDe(tenant)).droits.fonctions.has('console'),
    chiffrementPret,
    chiffrer: (clair) => encryptSecret(clair, config.ENCRYPTION_KEY),
    dechiffrer: (chiffre) => decryptSecret(chiffre, config.ENCRYPTION_KEY),
    verifierAdresse: (url) => resolutionPublique(url),
    appeler: appelProduction,
    enfiler: (job) => queue.enqueue(FILE_EVENEMENTS_ENVOI, job, { groupId: job.tenantId, priority: 1 }),
    invaliderCache: () => espacesEvenements.invalider('actifs'),
  };
  // Une IA connectée s'abonne aux messages reçus (événements MCP) : le même chiffrement, le même appel gardé, son interrupteur.
  const espacesDesAbonnementsIa = espacesDe(config.MCP_EVENEMENTS_ESPACES);
  const abonnementsIa: DepsAbonnementsIa = {
    ouvertA: (tenant) => espacesDesAbonnementsIa.has(tenant.toLowerCase()),
    abonnements: new PgAbonnementsIaStore(pool),
    chiffrementPret,
    chiffrer: (clair) => gestionEvenements.chiffrer(clair),
    dechiffrer: (chiffre) => gestionEvenements.dechiffrer(chiffre),
    appeler: (o) => gestionEvenements.appeler(o),
    invaliderCache: () => gestionEvenements.invaliderCache(),
  };

  const campaignDraftStore = new PgCampaignDraftStore(pool);
  const contactHistoryStore = new PgContactHistoryStore(pool);
  const templateHintStore = new PgTemplateHintStore(pool);
  const tagStore = new PgTagStore(pool);
  // Les segments enregistrés, pour leurs deux portes (B10, livraison 7g-5) : leur route et le serveur MCP (leurs outils et
  // `saved_segment` de la cible commune). Un seul dépôt, passé entier : ses méthodes lisent `this.pool`.
  const segmentsEnregistresStore = new PgSegmentsEnregistresStore(pool);
  /**
   * La création d'un contact à la main, pour ses DEUX appelants : la route de la console (`POST /contacts`) et l'outil
   * `create_contact` (lot 1 du CSM virtuel, B10). Même upsert que le webhook entrant, avec le pays par défaut du tenant.
   */
  const creerUnContactALaMain: ContactsRouteDeps['createOneContact'] = async (tenant, input) => {
    const [r] = await upsertContactsFromApi(tenant, [input], {
      contacts: contactStore, fields: fieldStore, defaultCountry: config.DEFAULT_COUNTRY as CountryCode, chemin: 'console',
    });
    return r
      ? { status: r.status, ...(r.contactId ? { contactId: r.contactId } : {}), ...(r.reason ? { reason: r.reason } : {}), ...(r.limite !== undefined ? { limite: r.limite } : {}) }
      : { status: 'error', reason: 'aucun résultat' };
  };
  const statsStore = new PgStatsStore(pool);
  const performanceStore = new PgPerformanceStore(pool);
  const equipeStore = new PgEquipeStore(pool);
  // Agrégats d'analyse de conversation. `enabled` = état de la feature côté serveur (empty-state différencié).
  // La rétention vient de la même variable que la purge du worker (`CONVERSATION_RETENTION_DAYS`) : l'écran
  // annonce le nombre réellement appliqué. Hors du socle : le worker construit le sien pour écrire les agrégats,
  // avec `enabled` à `true`, que seul l'affichage lit.
  const conversationStatsStore = new PgConversationStatsStore(pool, config.CONVERSATION_ANALYSIS_ENABLED === 'true', config.CONVERSATION_RETENTION_DAYS);
  // Les sièges du Pro (spec offres v2, livraison 7) : en vente quand Stripe est câblé et leurs deux prix posés.
  const siegesEnVente = config.STRIPE_SECRET_KEY !== '' && config.STRIPE_PRIX_SIEGE_MOIS !== '' && config.STRIPE_PRIX_SIEGE_AN !== '';
  // Les limites de membres de l'offre (lot 6) : à l'invitation, au passage en administrateur, à la réactivation. L'offre et
  // le siège suivant du Pro (livraison 7) : le refus d'une invitation dit alors le prix du siège qui la lève.
  // 🔴 SANS le cache de l'offre (Y3 de la relecture) : l'invitation qui suit l'achat d'un siège peut tomber sur une autre
  // copie de l'API, dont le cache (30 s) date du refus d'avant ; une requête par invitation, rien à côté. Le gel, lui,
  // garde le cache : un membre payé sur une autre copie peut y être refusé 30 s au plus.
  const offresSansCache = new PgOffresStore(pool);
  /**
   * L'offre de l'espace inclut-elle le numéro fourni (`inclutLeNumero` : la grille, sauf un Pro en essai, lot 2 du
   * 2026-11-17) ? Lue sans cache : un Business que Julien vient de poser dans /ops couvre le numéro tout de suite (spec du
   * 2026-10-27).
   */
  /**
   * Le Pro de l'espace est-il en essai : chez Stripe (les essais ouverts avant le 2026-12-17) ou sans carte, chez nous
   * (0363) ? Pendant l'un comme l'autre, le numéro fourni se paie 3,50 €, déduits du premier paiement du Pro.
   */
  const essaiProSansCarteEnCours = async (tenant: string): Promise<boolean> => {
    const e = await essais.essaiDe(tenant);
    // En attente du numéro (fin nulle, 2026-12-18), l'essai court : le numéro fourni s'y paie 3,50 € comme pendant l'essai.
    return e !== null && e.formule === 'pro' && (e.finLe === null || e.finLe.getTime() > Date.now());
  };
  const essaiProEnCours = async (tenant: string): Promise<boolean> =>
    (await abonnementsOffre.enEssai(tenant)) !== null || essaiProSansCarteEnCours(tenant);
  const offreQuiInclutLeNumero = {
    numeroInclus: async (tenant: string): Promise<boolean> =>
      inclutLeNumero(await offresSansCache.offreDe(tenant), () => essaiProEnCours(tenant)),
    /** Le Pro de l'espace est-il en essai ? La page et Claude disent alors que les 3,50 € se déduisent du premier mois. */
    essaiPro: essaiProEnCours,
  };
  // Chaque espace qui naît, quel que soit son chemin (Google, e-mail, lien, Claude Code), annoncé à Julien sur Telegram.
  const annoncerEspace = (e: EspaceNe): Promise<boolean> => sendTelegram(
    `[mba-${NOM_API}] Nouvel espace « ${e.nom} » : ${e.email}, par ${e.parGoogle ? 'Google' : 'e-mail'}`
    + `${e.origine === 'claude_code' ? ', depuis Claude Code' : e.origine === 'client_mcp' ? ', depuis un client MCP' : ''} (${e.tenantId})`
    + (e.provenance === null ? '' : `\nVenu de : ${e.provenance}`)
    + (e.relance === undefined ? '' : `\nRevenu par la relance n° ${e.relance}`),
  );
  // Les adresses laissées à l'inscription sans suite (2026-12-23) : `/ops` les liste, un rebond ou un arrêt les efface.
  const inscriptionsSansSuite = new PgInscriptionsSansSuite(pool);
  /** Les espaces où le chat du site est ouvert : son réglage dans la console, sa bulle et sa porte. */
  const espacesDuChat = espacesDe(config.CHAT_SITE_ESPACES);
  const demarrageStore = new PgDemarrageStore(pool, (tenant) => espacesDuChat.has(tenant));
  // Les agences et leurs espaces marchands (0367) : l'onglet « Clients » et `/ops` lisent le MÊME magasin.
  const agencesStore = new PgAgencesStore(pool);
  /** La devise où chaque espace lit et paie ses abonnements (0392). */
  const devises = new PgDevisesStore(pool, config.DEVISES_EN_VENTE);
  const deviseDe = async (tenant: string): Promise<Devise> => (await devises.lire(tenant)).devise;
  const proposerDevise = async (tenant: string, pays: string): Promise<void> => {
    const devise = deviseDuPays(pays);
    if (config.DEVISES_EN_VENTE.includes(devise)) await devises.retenir(tenant, devise, false);
  };
  // Leur marque (0377) : proposée dans « Clients », validée dans `/ops`, servie à la page de connexion.
  const marquesStore = new PgMarquesStore(pool);
  // Les groupes de l'Inbox (lot 2, migration 0334) : Compte & équipe et les outils de Claude lisent le MÊME magasin.
  const groupesStore = new PgGroupesStore(pool);
  const userStore = new PgUserStore(pool, async (tenant) => {
    const o = await offresSansCache.offreDe(tenant);
    const { limites } = o.droits;
    return {
      utilisateurs: limites.utilisateurs, admins: limites.admins, offre: o.offre, agence: o.agence?.role === 'agence',
      siege: siegesEnVente && o.pro ? { achetes: o.pro.sieges, periodicite: o.pro.periodicite, devise: await deviseDe(tenant) } : null,
    };
  }, annoncerEspace);
  /**
   * Le gel des membres en trop (lot 6, B2a, spec § 7) : la même question pour la garde des sessions de la console et pour
   * celle des jetons de Claude, qui portent une personne. Le rang n'est lu que pour un espace limité.
   */
  const gelMembres = creerGelMembres({ offres, rang: (tenant, user) => userStore.rangMembre(tenant, user) });
  // La commission sur le crédit IA, celle de l'offre de l'espace (lot 6, C) : la traduction, l'essai et le tarif affiché.
  const commissionDeLEspace = commissionPour(offres);
  const authTokenStore = new PgAuthTokenStore(pool);
  const apiKeyStore = new PgApiKeyStore(pool);
  const oauthStore = new PgOauthStore(pool);
  const reportStore = new PgWorkflowReportStore(pool, offresSansCache);
  const cspRapports = new PgCspRapportsStore(pool);
  // L'email de l'acteur est résolu ICI, une fois, et écrit en clair dans le journal : une jointure sur `users`
  // rendrait l'historique illisible au premier départ d'un collaborateur.
  const auditSink: AuditSink = async (tenant, actor, action, target, detail) => {
    // Une adresse fournie d'office prime : c'est celle de l'exploitant pour un geste de `/ops` (`makeTraceOps`).
    const email = actor.email ?? (actor.userId ? (await userStore.getSessionUser(actor.userId))?.email ?? null : null);
    await auditStore.record(tenant, { userId: actor.userId, email }, action, target, detail);
  };
  /**
   * Le second facteur des administrateurs. Ses secrets sont chiffrés avec `ENCRYPTION_KEY`, comme les jetons
   * Meta que cette API chiffre déjà.
   */
  const mfaStore = new PgMfaStore(pool, config.ENCRYPTION_KEY);
  /**
   * Les adresses de l'exploitation : elles seules ouvrent `/ops`, avec leur second facteur. Vide = fermé. Une
   * seule liste pour la connexion, la garde de `/ops` (toutes deux par `auth`) et le lien du menu (`me`).
   */
  const opsEmails = config.OPS_EMAILS.split(',').map((a) => a.trim()).filter((a) => a !== '');
  /**
   * Une ligne d'audit par espace de l'identité : le facteur est celui de la personne, et chacun de ses espaces
   * doit pouvoir lire qu'il a été posé, utilisé ou retiré. L'acteur est son compte dans cet espace, ou, quand
   * c'est l'exploitation qui agit, l'adresse de l'exploitant (`exploitant`), qui n'a pas de compte ici.
   */
  const auditParIdentite = async (
    identityId: string,
    action: ActionMfa | 'mfa.reinitialise',
    detail: Record<string, unknown> = {},
    exploitant?: string,
  ): Promise<void> => {
    for (const c of await mfaStore.comptes(identityId)) {
      await auditStore.record(
        c.tenantId,
        exploitant === undefined ? { userId: c.userId, email: c.email } : { userId: null, email: exploitant },
        action,
        { kind: 'user', id: c.userId },
        detail,
      );
    }
  };
  // Lecture seule, pour le suivi de consommation d'un agent. Le store d'écriture des sessions vit dans le
  // câblage du worker (`src/workflow/wiring.ts`) : l'API ne fait qu'agréger.
  const agentSessions = new PgAgentSessionStore(pool);
  const mcpStore = new PgMcpStore(pool);

  /**
   * Le relais du Meta Business Agent. `adresseDuRelais` est `null` quand `PUBLIC_API_URL` est vide : la
   * publication refuse alors en le disant plutôt que de poser chez Meta un connecteur qui n'appelle rien.
   */
  const adresseDuRelais = (): string | null => baseDuRelais(config.PUBLIC_API_URL);
  /**
   * Les outils exposés à l'agent de Meta, tels qu'ils partent chez Meta : appels de connecteur, gestes maison et
   * outils MCP. Le tri vit dans `src/mba/outils-a-publier.ts`, testé.
   */
  const outilsPourMeta = async (tenant: string, pn: string): Promise<OutilAPublier[]> =>
    outilsAPublier(
      // Les lignes d'écran, qui portent la cause d'inappelabilité du catalogue : un outil mort ne part pas.
      (await toolCatalog.listToutesConsommateur(tenant, consommateurMba(pn))).filter((o) => o.actif),
      (id) => agentRequetes.parId(tenant, id),
    );
  /** La clé « Agent de Meta », par acteur : la fabrique et son audit vivent dans `src/mba/cle-relais.ts`. */
  const depsCleRelaisPour = depsCleRelaisDepuis({ cles: apiKeyStore, reglages: settingsStore, audit: auditSink });
  const publicationMba = creerPublicationMba({
    numeroWhatsapp: (tenant) => repo.getTenantPhoneNumberId(tenant),
    relais: async (tenant) => {
      const base = adresseDuRelais();
      if (base === null) return null;
      return { baseUrl: base, cleAJour: await cleAJour(depsCleRelaisPour(null), tenant) };
    },
    outilsExposes: (tenant, pn) => outilsPourMeta(tenant, pn),
    etatMeta: async (tenant, pn) => {
      const client = await metaFactory.mbaClientForTenant(tenant);
      const connecteurs = await client.listConnectors(pn);
      /** Le type vient du client : le plan compare aussi `request_definition`, qu'une copie pourrait omettre. */
      const outilsParConnecteur: Record<string, Awaited<ReturnType<typeof client.listConnectorTools>>> = {};
      for (const c of connecteurs) outilsParConnecteur[c.id] = await client.listConnectorTools(pn, c.id);
      return { connecteurs, outilsParConnecteur };
    },
    appliquer: creerAppliquerGeste({
      meta: metaFactory,
      adresseDuRelais,
      cle: depsCleRelaisPour,
    }),
    verrous: verrousCourts,
  });
  // Vide -> la conversation de construction répond 503, aucun crash au boot.
  // 🔴 Le 3e argument est le résolveur de clé par espace : sans lui, tous les appels partiraient sur la clé
  // maison et aucune dépense ne serait attribuée au client. Seul `gatewayAide`, juste en dessous, s'en passe.
  const gateway = config.AI_GATEWAY_API_KEY
    ? new GatewayChatClient(config.AI_GATEWAY_API_KEY, undefined, async (tenant) => (await clesGateway.lire(tenant))?.cle ?? null)
    : null;
  /**
   * Le client du bot d'aide, construit sans résolveur de clé par espace.
   * 🔴 C'est ce qui fait que nous payons : `cleDe` rend la clé maison quand le résolveur est absent
   * (`src/agent/llm/chat-client.ts`). Lui passer le résolveur facturerait l'aide au crédit prépayé du client.
   * La dépense est bornée par le plafond d'équipe posé chez Vercel et par le plafond de débit par espace de
   * la route (`src/http/aide.ts`).
   * 🔴 Enveloppé par l'alerte de son plafond (lot 6 du CSM, 6.3) : la clé maison a son propre budget chez Vercel, et à sec
   * le CSM, l'aide et les assistants de tous les clients se taisent. Au premier refus, Telegram, une fois par demi-heure pour
   * toutes les copies (le compteur partagé), puis l'erreur repart telle quelle. L'enveloppe ne choisit aucune clé.
   */
  const gatewayAide = config.AI_GATEWAY_API_KEY
    ? alerterAuPlafondDeLaCleMaison(new GatewayChatClient(config.AI_GATEWAY_API_KEY), {
      compteur: compteurDebit,
      alerter: (texte) => { void sendTelegram(`[mba-${NOM_API}] ${texte}`); },
    })
    : null;

  /**
   * L'historique des réglages, partagé par les deux assistants et par les formulaires : un historique qui
   * ignorerait les gestes d'écran mentirait par omission.
   */
  const historiqueStore = new PgHistoriqueStore(pool);
  /** Il n'y a aucun espace pour le compte de qui l'aide est appelée : la dépense est la nôtre. */
  const AUCUN_ESPACE_PAYEUR = '';
  /**
   * Le traducteur des conversations.
   * 🔴 Il prend `gateway`, jamais `gatewayAide` : la traduction sert les conversations du client, donc elle
   * tombe sur son crédit prépayé, quand l'aide de la console est à notre charge. Les deux clients se
   * ressemblent à une lettre près et n'ont pas le même payeur.
   * Chaque traduction est DÉBITÉE du solde au prix client, comme un tour d'agent (même taux, même commission). Un
   * solde vide ne traduit pas. `assurerCle` ouvre la clé de l'espace à sa première traduction s'il a du crédit : un
   * espace sans clé ne retombe jamais en silence sur la clé maison comme `cleDe` (nous paierions alors les
   * traductions de tous les espaces sans clé).
   * `TRADUCTION_MODELE` vide -> traduction éteinte : le fil sort en VO, le bouton sortant refuse en 422.
   */
  const traductionStore = new PgTraductionStore(pool);
  /** Les clients Stripe des espaces et les paiements déjà crédités (migration 0191). L'API seule s'en sert. */
  const stripeStore = new PgStripeStore(pool);
  /**
   * Les travaux qu'une réponse laisse en route : les gestes du relais de l'agent de Meta (un envoi attend la fin du
   * tour de l'agent, une quinzaine de secondes), le signal d'un clic sur un lien suivi, l'ouverture d'une clé de
   * modèle pour une première traduction, et la remontée d'un plafond après un crédit. L'arrêt de cette copie les
   * attend avant de fermer la file et le pool. ⚠️ Déclaré ICI, avant le traducteur qui en a besoin.
   */
  const travauxEnVol = creerTravauxEnVol();
  const traducteur = gateway && config.TRADUCTION_MODELE
    ? creerTraducteur({
      client: gateway,
      modele: config.TRADUCTION_MODELE,
      // L'accès lu avant l'appel (un solde prépayé, ou une Entreprise sous son plafond), le débit sur le solde après.
      credit: { acces: (t) => accesCreditIa.acces(t), debiterTraduction: (t, montant) => credits.debiterTraduction(t, montant) },
      assurerCle: creerAssureurDeCle({
        cles: clesGateway,
        provision: provisionCle,
        journal: (msg, err, tenantId) => { journaliser('error', msg, { err, tenantId, pour: 'traduction' }); },
        travaux: travauxEnVol,
      }),
      tauxEurParDollar: config.EUR_PER_USD,
      commissionPour: commissionDeLEspace,
    })
    : null;
  // Chaîne WhatsApp (Channels Me). La clé de chiffrement est injectée au store (contrat du sous-système), pas
  // relue depuis la config à l'intérieur : les deux secrets sont chiffrés là, jamais plus haut.
  const channelsMeConnections = new PgChannelsMeConnectionStore(pool, config.ENCRYPTION_KEY);
  const channelsMeLinks = new PgChannelsMeLinkStore(pool);
  const channelsMePosts = new PgChannelsMePostStore(pool);
  // Les widgets WhatsApp : le script public les lit par leur code, le contrôle des liens de chaîne par leur phrase.
  const widgetStore = new PgWidgetStore(pool);
  // Hôte fixe et de confiance : aucune vérification d'adresse privée, même traitement que Meta et Zadarma.
  const channelsMeClient = new ChannelsMeClient();
  const rcsMessageStore = new PgRcsMessageStore(pool);
  const rcsMediaStore = new PgRcsMediaStore(pool, magasinObjets);
  // Les PDF propres à un contact, recopiés de HubSpot (0291, plan du 2026-11-12) : la recopie à la réception des champs.
  const documentsContact = new PgDocumentsContact(pool, magasinObjets);
  const recopieDocuments = {
    telecharger: telechargerDocumentProduction,
    lireFichier: (tenant: string, code: string) => rcsMediaStore.lireDeLEspace(tenant, code),
    deposer: (e: { tenantId: string; waId: string; nom: string; octets: Buffer }) => documentsContact.deposer(e),
  };
  // Le cache de joignabilité RCS : lu par la fiche de l'API publique, écrit par le rapport de livraison
  // smsmode (`traiterRapportRcs`). L'envoi a le sien dans `rcsStack`.
  const rcsJoignabilite = new PgReachabilityStore(pool);
  // Clients Meta phone/pricing/templates/flows : résolus par tenant via metaFactory. `media` reste global :
  // endpoint /{appId}/uploads app-scoped.
  const mediaClient = new MetaMediaClient(config.META_ACCESS_TOKEN, config.META_APP_ID, config.META_GRAPH_VERSION);
  // Les médias REÇUS : chez Meta avec le jeton global, ou les pièces d'un visiteur du site, dans l'espace de son message.
  const mediasRecus = mediasRecusParEspace({ global: mediaClient, pieces: documentsContact });
  // Les réponses aux e-mails des scénarios (0394) : les fils, et ce qui permet d'allumer le réglage d'une boîte.
  const filsEmail = new PgFilsEmail(pool);
  const reponsesEmail: ReponsesEmailDep = {
    pretes: config.EMAIL_ENTRANT_SECRET !== '' && config.EMAIL_REPONSES_DOMAINE !== '',
    comprises: async (tenant) => (await offres.offreDe(tenant)).droits.fonctions.has('email_aller_retour'),
  };
  // La lecture des fils par l'API et par Claude (lot 13) : un magasin en lecture seule, filtré sur l'espace.
  const conversationsV1 = new PgConversationsV1(pool);
  /**
   * Lire une pièce jointe reçue (`lireMediaRecu`, `src/inbox/media-entrant.ts`) : UNE définition, pour l'Inbox et pour
   * l'API (lot 13), et hors du bloc de la transcription (`tests/media-cablage.test.ts`) : lire un fichier n'a besoin que
   * du jeton Meta. Son plafond est le sien (`MEDIA_ENTRANT_TAILLE_MAX_KO`), pas les 2 Mo de la transcription.
   */
  const lireMediaMessage = (tenant: string, messageId: string, conversationId?: string) => lireMediaRecu({
    messages: inboxStore,
    media: mediasRecus,
    tailleMaxOctets: config.MEDIA_ENTRANT_TAILLE_MAX_KO * 1024,
  }, tenant, messageId, conversationId);
  /**
   * La même lecture pour Claude (`get_message_media`, B10 livraison 2c), plafonnée à ce qu'un client MCP accepte : une
   * image plus lourde est refusée sur la taille que Meta annonce, avant le téléchargement. Hors du bloc de la
   * transcription, comme la lecture de l'Inbox (`tests/media-cablage.test.ts`).
   */
  const lireImageRecue = (tenant: string, messageId: string, conversationId?: string) => lireMediaRecu({
    messages: inboxStore,
    media: mediasRecus,
    tailleMaxOctets: TAILLE_MAX_IMAGE_MCP,
  }, tenant, messageId, conversationId);

  const brouillonsPub = new PgBrouillonsPubStore(pool);
  const accesPublicitaire = creerAccesPublicitaire({
    connexion: connexionPub,
    meta: clientCreationPubs,
    publicites,
    numeroWhatsApp: async (tenantId) => (await phoneStatusStore.getPhoneNumber(tenantId))?.displayPhoneNumber ?? null,
  });

  // Les audiences personnalisees construites depuis un segment (lot 1 du plan des audiences depuis un segment) : la
  // creation chez Meta, l'inscription et l'enfilement du premier paquet, assembles par `creerAudienceDepuisSegment`.
  const audiencesPub = new PgAudiencesPubStore(pool);
  const creerAudienceSegment = creerAudienceDepuisSegment({
    creerChezMeta: (tenantId, nom, description) => accesPublicitaire.creerAudience(tenantId, nom, description),
    inscrire: (tenantId, v) => audiencesPub.creer(tenantId, v),
    enfiler: (job) => queue.enqueue(FILE_AUDIENCE_PUSH, job),
  });

  // Envoi d'email auth (liens reset/invitation) : seulement si Resend est configuré, sinon undefined.
  const sendAuthEmail = envoisResend
    ? async ({ to, subject, text, html, tags, signature }: { to: string; subject: string; text: string; html?: string; tags?: Array<{ name: string; value: string }>; signature?: Signature | null }) => {
        await envoisResend.produit({ to, subject, text, ...(html ? { html } : {}), ...(tags && tags.length > 0 ? { tags } : {}) }, signature);
      }
    : undefined;
  // L'invitation d'un membre (B10, livraison 6c) : le MÊME lien et le MÊME e-mail pour Compte & équipe et pour le oui
  // d'une invitation préparée par Claude.
  const invitationDeLaConsole = {
    createInviteToken: (userId: string) => authTokenStore.create('invite', userId, config.INVITE_TOKEN_TTL_MS),
    consoleDe: adresses.console,
    signatureDe: adresses.signature,
    // Le plafond par jour des invitations au nom d'une agence : la MÊME place pour les trois portes du geste.
    placeDuJour: plafondDesInvitations({ agences: agencesStore, compteur: compteurDebit, parJour: config.AGENCE_INVITATIONS_PAR_JOUR }),
    ...(sendAuthEmail ? { sendEmail: sendAuthEmail } : {}),
  } satisfies Pick<UsersRouteDeps, 'createInviteToken' | 'sendEmail' | 'consoleDe' | 'signatureDe' | 'placeDuJour'>;
  // Le défi anti-robot : la demande d'un lien d'inscription (lot identité B) et le filet plein d'un essai de mot de passe
  // (lot E de l'audit). Sans clé secrète, aucun défi, et un filet plein REFUSE la connexion du titulaire.
  const turnstile = config.TURNSTILE_SECRET_KEY ? creerVerificateurTurnstile(config.TURNSTILE_SECRET_KEY) : undefined;
  if (!turnstile) journaliser('warn', 'turnstile_inactif', { raison: 'TURNSTILE_SECRET_KEY vide : ni la demande d’un lien d’inscription ni la connexion n’ont de défi ; une adresse dont le filet est plein ne se connecte plus par mot de passe avant la fin de sa fenêtre' });
  // La page de réservation de l'équipe (4.6 a) : posée mais pas en https, elle est ignorée (aucun bouton), jamais un refus
  // de démarrer pour un bouton ; le journal le dit.
  const lienRendezVousCsm = pageDeRendezVous(config.CSM_LIEN_RENDEZ_VOUS);
  if (config.CSM_LIEN_RENDEZ_VOUS !== '' && lienRendezVousCsm === null) {
    journaliser('warn', 'csm_lien_rendez_vous_ignore', { raison: 'CSM_LIEN_RENDEZ_VOUS n’est pas une adresse https complète (500 caractères au plus) : aucun bouton de rendez-vous' });
  }
  /**
   * Le chiffrage : toutes les lectures de coût (statistiques, fiche contact, `/ops`), leur tarif Meta sous
   * micro-cache et la marge. Construit une fois, donc un cache de tarifs par process ; le worker, qui
   * n'affiche aucun tarif, ne le construit pas. Tout vit dans `src/stats/chiffrage.ts`, exécuté par ses tests.
   */
  const chiffrage = creerChiffrage({
    stats: statsStore,
    waba: repo,
    meta: metaFactory,
    grilleMeta: () => reglagesCreditWhatsapp.grilleEnVigueur(),
    historique: contactHistoryStore,
    scenarios: workflowStore,
    liens: trackedLinkStore,
    evenements: nodeEventStore,
    retentionJours: config.CONVERSATION_RETENTION_DAYS,
    tauxEurParDollar: config.EUR_PER_USD,
  });

  /** Micro-cache de la pastille du numéro : dix minutes, très en deçà de la durée de vie de l'URL signée. */
  const photoNumeroCache = cacheCourt<string | null>(10 * 60_000);

  /**
   * Micro-cache du catalogue de modèles du Gateway : une heure. Il ne bouge pas d'une minute à l'autre et
   * sert un menu déroulant ; sans cache, chaque ouverture de l'onglet Modèle referait un aller-retour de
   * plusieurs centaines de millisecondes vers Vercel.
   */
  const catalogueModelesCache = cacheCourt<ModeleGateway[]>(60 * 60_000);

  /**
   * Micro-cache du catalogue des templates de `GET /v1/templates` : une minute, par espace et par WABA.
   * Route publique, donc appelable en boucle : sans cache, chaque appel relirait la liste complète du WABA
   * chez Meta (jusqu'à vingt pages) et épuiserait le quota de gestion du WABA.
   * Un échec de Meta n'est pas gardé (`list` lève, `cacheCourt` ne garde pas un rejet). Un espace sans WABA
   * n'y entre pas (la clé porte le WABA).
   */
  const catalogueTemplatesCache = cacheCourt<TemplateSummary[]>(60_000);

  // Les dépendances du consentement posé par l'API : la même construction que `/v1/contacts`
  // (`depsConsentementDe`, que `creerServiceContactsV1` appelle aussi), jamais une seconde écrite à la main.
  const depsConsentement = depsConsentementDe(contactStore, auditSink);

  /**
   * L'envoi RCS libre, partagé par le bouton RCS de l'Inbox et par `POST /v1/messages/rcs`. Les gardes
   * vivent dans `envoyerRcsLibre`, testée ; ce bloc ne fait que brancher.
   */
  const depsRcsLibre: DepsRcsLibre = {
    agents: workflowRuntime.rcsStack.agents,
    estDesabonne: (t, waId) => contactStore.estDesabonneParWaId(t, waId),
    estDesabonneRcs: (t, e164) => workflowRuntime.rcsStack.optout.isOptedOut(t, e164),
    aConsentiOuEcrit: (t, waId) => contactStore.aConsentiOuEcritParWaId(t, waId),
    joignabilite: rcsJoignabilite,
    messages: rcsMessageStore,
    variablesDeLaFiche: async (t, waId) => contactVars(await contactStore.getResolvableByPhone(t, waId) ?? {}),
    jetonDuContact: async (t, waId) => (await trackedLinkStore.jetonPourE164(t, waId, fabriquerJeton).catch(() => null)) ?? undefined,
    sender: workflowRuntime.rcsStack.sender,
    nouvelId: () => randomUUID(),
    maintenant: () => Date.now(),
  };

  /**
   * L'envoi d'un message au format de Meta (lot 13, domaine 2), le contenu déjà validé : le client de l'espace, comme
   * `sendReply` (donc ses gardes : numéro délié ou suspendu, jeton). Partagé par `POST /v1/messages` et `send_message`.
   */
  const envoyerMessage = async (tenant: string, phoneNumberId: string, to: string, brut: Record<string, unknown>) => {
    const client = await metaFactory.clientForTenant(tenant, phoneNumberId);
    // 🔴 Un fichier de la médiathèque part déposé chez Meta, jamais par son adresse : une vidéo ou un PDF n'en ont pas de
    // publique, et Meta accepterait le lien sans jamais livrer le message (`mediaDeLaMediatheque`).
    const corps = await mediaDeLaMediatheque(workflowRuntime.prepareFichierDuBloc, tenant, brut);
    // Un bouton de lien Calendly part marqué pour le contact (`to`, son numéro), comme celui d'un scénario.
    const marque = await marquerCorpsDeMessage(corps, (url) => marqueurCalendly.parWaId(tenant, to, url));
    return (await client.sendMessage(to, marque)).messageId;
  };

  /**
   * Les dépendances de `repondreDansLaFenetre`, branchées une fois pour ses trois appelants (réponse de
   * l'Inbox, `POST /v1/messages/whatsapp`, serveur MCP) : une garde qui change (fenêtre de 24 h,
   * désabonnement, prise du fil) change pour les trois. `satisfies` porte ici le contrôle des clés en trop,
   * parce qu'il ne traverse pas les spreads qui suivent.
   */
  const depsRepondre = {
    inbox: inboxStore,
    repo,
    sendReply: async (tenant: string, phoneNumberId: string, to: string, text: string) => {
      const client = await metaFactory.clientForTenant(tenant, phoneNumberId); // token par tenant, repli global
      return (await client.sendText(to, text)).messageId;
    },
    /**
     * 🔴 L'opérateur est exempté par la condition dans `repondreDansLaFenetre` (la garde ne se pose que sur
     * une origine machine), pas par l'absence de cette dépendance, que le type exige partout.
     */
    estDesabonne: (tenant: string, waId: string) => contactStore.estDesabonneParWaId(tenant, waId),
    /**
     * Qui écrit prend le fil : le scénario cesse d'avancer tout seul et l'agent de Meta cesse de répondre.
     * Écrire suffit côté Meta (« Sending a message to a conversation takes control implicitly », et mesuré) :
     * retirer le contact de la liste de l'agent sur un chemin d'envoi serait une redondance payante ; c'est le
     * geste de « Reprendre la main » (`reprendreLaMain`). Une campagne part quand même : un opérateur l'a déclenchée, et elle reprend la
     * conduite du fil (la politique de `campagne_scenario`, `src/workflow/lancements.ts`, tenue par
     * `tests/workflow-lancements.test.ts`).
     * `app_human` aussi pour une machine (API publique, agent tiers par MCP) : `ControlOwner` n'a que trois
     * valeurs et celle-ci produit l'effet voulu. Qui a parlé est porté par l'origine du message (`api`, `mcp`).
     */
    takeControl: fil.prisEnEcrivant,
    // « Mon application répond » (lot 12, B) : sa réponse par l'API ne prend pas un fil qu'elle tient.
    filTenuParLApplication: fil.tenuParLApplication,
    // La filière application WhatsApp Business : pas de fenêtre, l'envoi par le service de connexions.
    application: envoiApplication,
    // Hors des 24 heures, la réponse d'une machine sur cette filière passe par la porte « écrire en premier ».
    // `depsPremier` est déclaré plus bas, et lu au moment de l'appel : toute requête arrive après le démarrage.
    ecrirePremier: (demande) => enfilerPremierMessage(depsPremier, demande),
  } satisfies DepsRepondre;

  /**
   * Le crédit de bienvenue à l'ouverture du chat du site (2026-12-24), pour qui n'a pas de numéro : l'offre en base, bornée par jour
   * pour toute la plateforme, puis la remontée du plafond en arrière-plan. L'alerte part avec la dernière offre du jour.
   */
  const offrirCreditDuChat = creerOffreDeBienvenue({
    offrir: async (tenant) => {
      const { offert, dernierDuJour } = await esCredentialsStore.offrirCreditDuChat(tenant, config.CREDIT_OFFERT_CHAT_PAR_JOUR);
      if (dernierDuJour) {
        void sendTelegram(`[mba-${NOM_API}] Crédit de bienvenue du Live Chat : ${config.CREDIT_OFFERT_CHAT_PAR_JOUR} espaces servis aujourd’hui, `
          + 'la borne du jour est atteinte (CREDIT_OFFERT_CHAT_PAR_JOUR). Si ce ne sont pas de vrais clients, 0 l’éteint.');
      }
      return offert;
    },
    remonterPlafond: provisionCle ? (tenant: string) => remonterPlafondApresRecharge(provisionCle, tenant) : null,
    travaux: travauxEnVol,
    journal: (msg, err, tenant) => { journaliser('error', msg, { err, tenantId: tenant, pour: 'credit_offert_chat' }); },
  });
  /**
   * Les widgets WhatsApp, pour leurs DEUX portes : l'écran de la console et les outils MCP (lot 5 du widget). Un seul
   * objet, donc un seul numéro (celui du script public : le lien `wa.me` montré est celui que la bulle ouvrira) et une
   * seule adresse de script (sur l'API, comme celle d'un webhook entrant).
   */
  const widgetsDeLaConsole: DepsWidgets = {
    gestion: gestionDesWidgetsEnBase(pool, offres),
    numero: (tenant) => phoneStatusStore.getPhoneNumber(tenant),
    baseApi: adresses.api,
    chatDuSite: (tenant) => espacesDuChat.has(tenant),
    chatOuvert: (tenant) => offrirCreditDuChat(tenant, ''),
  };

  /**
   * Les numéros fournis (lot 3a) : la réserve, lue et écrite par `/ops`, et le pont du code, que l'Asterisk appelle.
   * La transcription d'un appel de Meta part sur NOTRE clé, comme celle des vocaux : ce n'est la dépense d'aucun client.
   */
  const numerosFournis = new PgNumerosFournisStore(pool);

  /**
   * Relier un compte de l'application WhatsApp Business par QR code (filière application, 2026-10-22), depuis la page du
   * lien. Le crédit offert suit le chemin de celui de Meta : l'offre en base, puis la remontée du plafond en arrière-plan.
   */
  const offrirCreditApplication = creerOffreDeBienvenue({
    offrir: (tenant) => esCredentialsStore.offrirCreditApplication(tenant),
    remonterPlafond: provisionCle ? (tenant: string) => remonterPlafondApresRecharge(provisionCle, tenant) : null,
    travaux: travauxEnVol,
    journal: (msg, err, tenant) => { journaliser('error', msg, { err, tenantId: tenant, pour: 'credit_offert_application' }); },
  });
  const connexionApplication: DepsConnexionApplication = {
    comptes: comptesApplication,
    client: clientApplication,
    numeroFourni: async (tenant) => {
      const n = await numerosFournis.numeroDeLEspace(tenant);
      return n ? { id: n.id, numero: n.numero } : null;
    },
    // Une panne n'empêche jamais la page de dire « relié » : l'offre encore due se sert à la lecture suivante.
    offrirCredit: puisSignaler(async (tenant: string) => {
      try { await offrirCreditApplication(tenant, ''); } catch (err) {
        journaliser('error', 'credit_offert_application_non_ecrit', { err: texteDe(err), tenantId: tenant });
      }
    }, signalerNumero),
    qrEnImage: async (texte) => `data:image/svg+xml;base64,${Buffer.from(await qrSvg(texte)).toString('base64')}`,
  };
  /** L'abonnement du numéro fourni (lot 3c, livraison B, migration 0214) : écrit par le webhook, lu par la page et Claude. */
  const abonnementsNumero = new PgAbonnementsNumeroStore(pool);
  /**
   * Le numéro WhatsApp connecté à un espace, en chiffres (`''` si son affichage est inconnu). Le MÊME pour la page du
   * numéro fourni, la garde du lien de Claude Code (qui meurt à la connexion) et son outil d'attente (lot 3c). « À
   * activer », la carte bloquée chez Meta (dite par get_setup_state) et la coexistence : `numeroConnecteDe`.
   */
  const numeroConnecte = async (tenant: string) => numeroConnecteDe(await phoneStatusStore.getPhoneNumber(tenant));
  // La fenêtre de Meta revenue sans retour (2026-12-15), ou la page quittée pendant qu'elle était ouverte (2026-12-17), lue
  // au journal : la page de connexion et l'attente de Claude.
  const fenetreSansRetour = (tenant: string) => auditStore.derniere(tenant, ACTIONS_SANS_RETOUR, FENETRE_SANS_RETOUR_DITE_MS);
  // La fenêtre ouverte en API sur un numéro de l'application (#3441072, 2026-12-17) : Claude relance en coexistence.
  const erreurNumeroDeLApplication = (tenant: string) => auditStore.derniereErreurFenetre(tenant, CODES_NUMERO_DE_L_APPLICATION, FENETRE_SANS_RETOUR_DITE_MS);
  // Tout est fait chez Meta et rien n'est relié chez nous : la page de connexion et l'attente de l'IA le disent.
  const finisChezMeta = new PgFinisChezMeta(pool);
  const finiChezMeta = (tenant: string) => finisChezMeta.depuis(tenant);
  const transcrireAppelOtp = async (audio: Buffer): Promise<string> => {
    if (!config.AI_GATEWAY_API_KEY || !config.TRANSCRIPTION_MODELE) throw new Error('transcription non configurée');
    const r = await transcrire(new FetchTransport(HTTP_TIMEOUT_MODELE_MS), {
      cle: config.AI_GATEWAY_API_KEY, modele: config.TRANSCRIPTION_MODELE, bytes: audio, mime: 'audio/wav',
    });
    return r.texte;
  };

  /**
   * « Qui répond au client » (lot 5, RC6, `src/repondeur/reglage.ts`), pour ses DEUX portes : la carte de l'Accueil et
   * l'outil MCP `set_default_responder`. Il allume l'agent de Meta par le chemin de l'Accueil (`activationPour`, la
   * même construction que `PUT .../mba-activation`) et retire ses contacts de sa liste par le seul module qui la touche.
   * Le modèle est disponible quand la clé du Gateway est posée : la condition à laquelle le worker consomme les tours.
   */
  const repondeurDeLaConsole: DepsReglageRepondeur = {
    agents: agentStore,
    scenarios: workflowStore,
    reglages: settingsStore,
    gatewayDisponible: config.AI_GATEWAY_API_KEY !== '',
    activation: activationPour({ repo, meta: metaFactory, reglages: settingsStore, attendre: (ms) => dormir(ms) }),
    liste: listeDeLAgent,
    historique: historiqueStore,
    fils: fil,
    offres,
    // La cible du mode « mon application répond » (lot 12, B) : les adresses de webhooks sortants de l'espace.
    adresses: adressesEvenements,
  };

  /**
   * L'agent IA, sa connaissance, son bac à sable et le paiement du crédit, pour leurs DEUX portes : les routes de la
   * console et les outils MCP de l'agent (lot 8a). Un seul objet chacun, comme les widgets : un outil MCP n'est
   * qu'un second appelant des fonctions de la console, avec les mêmes dépôts et la même clé de modèle.
   */
  const agentsDeLaConsole: AgentsRouteDeps = {
    agents: agentStore,
    // Le modèle d'un agent neuf vient de la configuration serveur ; le client choisira ensuite dans l'écran
    // de réglage. `AGENT_MODEL` d'abord, `LLM_MODEL` en repli seulement (raison dans `src/config.ts`).
    modeleParDefaut: config.AGENT_MODEL || config.LLM_MODEL,
    // Lecture seule : le client voit ce qui lui reste, il ne se recharge pas lui-même (cf. /ops).
    credits,
    // Une Entreprise (illimitée) : « illimité » et sa consommation du mois à la place du solde (Entreprise illimitée, lot B).
    creditIa: accesCreditIa,
    // Absente quand le provisionnement est éteint : la création d'agent se passe alors de clé propre.
    ...(provisionCle ? { assurerCleModele: (tenant: string) => assurerCleGateway(provisionCle, tenant) } : {}),
    // Chaque modification de la fiche y laisse sa ligne `fiche_agent`, avec son auteur et sa porte.
    historique: historiqueStore,
    // Le modèle et la phrase de mention changés laissent aussi leur ligne au journal des actions (lot 5).
    audit: auditSink,
    // Un agent qui quitte le statut actif cesse d'être le répondeur de l'espace (lot 5).
    oublierRepondeur: (tenant, agentId) => settingsStore.oublierRepondeurSi(tenant, agentId),
    langueDeLaPersonne: (tenant, userId) => langueDeLaPersonne(pool, tenant, userId),
    repondeur: repondeurDeLaConsole,
    sessions: agentSessions,
    // Le blocage dur avant activation (un agent activé finira par écrire à de vrais clients) : il lit la
    // fiche, la connaissance, et les outils actifs avec leurs handlers, parce que le compte seul ne dit pas
    // quel outil précis manque.
    etatPourLint: async (tenant, agentId) => {
      const fiche = await agentStore.complet(tenant, agentId);
      if (!fiche) return null;
      // Le troisième est un avertissement, pas un manque : un serveur tiers qui change son schéma éteint le
      // consentement d'un outil, mais ne doit pas empêcher le client d'activer son agent.
      const [fiches, outils, debranches] = await Promise.all([
        knowledgeStore.lister(tenant, agentId),
        toolCatalog.listActifs(tenant, agentId),
        mcpStore.debranchesParRafraichissement(tenant, consommateurAgent(agentId)),
      ]);
      return {
        fiche: fiche.contenu,
        fichesConnaissance: fiches.length,
        outilsActifs: outils.length,
        handlersActifs: outils.map(handlerMaison).filter((h) => h !== ''),
        outilsMcpDebranches: debranches,
      };
    },
    /**
     * Les modèles proposables et leur tarif. La liste est la nôtre (`MODELES_CHOISIS`), les prix viennent du
     * Gateway en direct : figés dans le code, ils seraient faux au premier changement de tarif.
     * 🔴 La clé du Gateway ne quitte jamais le serveur : la console reçoit des identifiants et des euros.
     */
    modelesProposes: async (tenantId) => {
      const catalogue = await catalogueModelesCache.lire('catalogue', () => lireCatalogueGateway(fetchGet, config.AI_GATEWAY_API_KEY));
      // Le tarif de l'offre de CET espace : le prix affiché est celui que son crédit paiera.
      return modelesProposables(catalogue, config.EUR_PER_USD, await commissionDeLEspace(tenantId));
    },
  };

  /**
   * 🔴 Pas de corbeille : une fiche de connaissance supprimée disparaît de `agent_knowledge`, et cette ligne est le
   * seul exemplaire de ce que le robot savait dire, et la seule réponse à « qui l'a retirée ? ». Une par porte :
   * la console signe `formulaire`, le serveur MCP `mcp` (l'historique dit alors « par Claude »).
   */
  const journaliserSuppressionDe = (origine: Exclude<Origine, 'assistant'>): DepsConnaissance['journaliserSuppression'] =>
    (tenant, agentId, l) => historiqueStore.ecrire(tenant, {
      surface: 'agent', surfaceId: agentId, element: 'connaissance', operation: 'suppression',
      cible: l.cible, libelle: l.libelle, avant: l.avant, apres: null,
      origine, acteurEmail: null, acteurId: l.acteurId,
    });
  const connaissanceDeLaConsole: AgentKnowledgeRouteDeps = {
    connaissance: knowledgeStore,
    // Les suppressions d'abord, comme pour le MBA : une création ratée se refait, une suppression non.
    journaliserSuppression: journaliserSuppressionDe('formulaire'),
    fetchUrl: fetchUrlBorne(),
  };

  const essaiDeLaConsole: AgentTestRouteDeps = {
    // L'historique des essais (14 j). Il ne conditionne rien : sans lui, l'essai marche et l'écran
    // n'affiche aucune trace.
    essais: essaisStore,
    // Le modèle du bac à sable est celui de la fiche de l'agent : le seul prérequis est la clé du Gateway,
    // sans lien avec LLM_MODEL (désactiver l'analyse de conversation ne doit pas couper /test).
    disponible: gateway !== null,
    // 🔴 Un essai consomme pour de vrai : les outils à effet sont simulés, l'appel de modèle ne l'est pas.
    // Même accès et même garde qu'en production, sinon la console offrirait une porte gratuite sur un
    // compte prépayé. Le mouvement n'a pas de session : la note l'explique dans le journal.
    acces: accesCreditIa,
    debiter: async (tenant, montant, note) => { await credits.debiter(tenant, montant, { note }); },
    ...(gateway ? {
      cerveau: {
        client: gateway,
        // Point de lecture partagé avec le tour de production : le bac à sable montre exactement ce que la
        // production ferait, modèle et politiques compris.
        contexte: (tenant, agentId) => lireContexteAvecReglages({ agents: agentStore, outils: toolCatalog, reglages: settingsStore }, tenant, agentId),
        // Même taux et même commission qu'en production : un essai annonce, et débite, ce que la conversation
        // coûterait vraiment.
        tauxEurParDollar: config.EUR_PER_USD,
        commissionPour: commissionDeLEspace,
        outils: {
          catalogue: toolCatalog,
          // Muet : les essais n'ont pas à apparaître comme des pannes dans le journal que le client consulte.
          journal: JOURNAL_MUET,
          // Le bac à sable reçoit la même recherche que la production : il n'a de valeur que s'il rend
          // exactement ce qu'elle rendrait. Les trois origines ont leur résolveur (le type impose la liste
          // complète) : une origine non traitée arrêterait net un essai. Un connecteur qui lit part pour de vrai,
          // par le même résolveur que la production (`creerResolveurHttp`, comme `src/worker.ts`) ; le reste est simulé.
          resolveurs: resolveursSimulation({
            connaissance: connaissanceDesAgents,
            ...(rechercheSemantique ? { recherche: rechercheSemantique } : {}),
            connecteurs: {
              requetes: agentRequetes,
              reel: creerResolveurHttp({
                // Muette elle aussi : un essai ne note pas la santé de la source. Réussi, il effacerait la dernière
                // erreur réelle de production ; raté faute de contact, il afficherait une panne qui n'en est pas une.
                sources: { pourAppel: (t, id) => agentSources.pourAppel(t, id), marquerEpreuve: async () => {} },
                requetes: agentRequetes,
                inbox: inboxStore,
                fiche: contactStore,
                fuseau: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
              }),
            },
          }),
          // Rien à compter : sans session, pas de compteur. Le plafond d'appels du tour est tenu en mémoire
          // par la boucle du cerveau.
          sessions: { compterAppel: async () => {} },
          /**
           * 🔴 Le bac à sable n'exécute aucun geste, même doctrine que `connecteurSimule` : un essai ne doit
           * pas toucher les données réelles d'un client (vrai tag, vraie fiche).
           * Dette assumée : il ne montre pas non plus les gestes qu'un moment déclencherait, alors qu'il
           * promet « exactement ce que l'agent fera ». Suivi dans
           * `docs/superpowers/plans/2026-09-18-moments-agent-ia.md`, section « État d'exécution ».
           */
          executerGeste: async () => {},
        },
        alerter: (m: string) => console.error(`[agent] ${m}`),
      },
    } : {}),
  };

  const paiementDeLaConsole: CreditPaiementRouteDeps = {
    audit: auditSink,
    stripe: config.STRIPE_SECRET_KEY !== ''
      ? {
        cle: config.STRIPE_SECRET_KEY,
        livemode: estCleLive(config.STRIPE_SECRET_KEY),
        prix: {
          refill_5: config.STRIPE_PRIX_REFILL_5, refill_10: config.STRIPE_PRIX_REFILL_10,
          refill_50: config.STRIPE_PRIX_REFILL_50, refill_100: config.STRIPE_PRIX_REFILL_100,
        },
        transport: new FetchTransportStripe(),
        pageCredit: `${config.APP_URL.trim().replace(/\/+$/, '')}/parametres/credit`,
        pageAgence: `${config.APP_URL.trim().replace(/\/+$/, '')}/agence`,
        // Un paiement ouvert par Claude (`buy_credit`) revient sur la page publique : la Free n'a plus la page Crédit IA.
        pageClaude: `${config.APP_URL.trim().replace(/\/+$/, '')}/paiement-recu`,
      }
      : null,
    clients: stripeStore,
    // 🔴 En mode test, seul un exploitant (`OPS_EMAILS`) paie : sinon, le temps des essais, n'importe quel admin
    // client recevrait de vrais euros de modèle contre une carte de test. La règle et son test :
    // `creerPayeurAutorise`, `tests/http-credit-stripe.test.ts`.
    payeurAutorise: creerPayeurAutorise({
      livemode: estCleLive(config.STRIPE_SECRET_KEY),
      adresseDe: async (userId: string) => (await userStore.getById(userId))?.email ?? null,
      estExploitant: (adresse: string) => estAdresseOps(opsEmails, adresse),
    }),
    // La facture d'un achat, relue dans les paiements de l'espace (lien « Facture » de la page Crédit IA).
    factures: stripeStore,
    // Une Entreprise n'achète pas de Crédit IA : illimité, facturé au contrat (Entreprise illimitée, lot B).
    creditIllimite: (t) => accesCreditIa.illimite(t),
    estAgence: async (t) => (await agencesStore.contexte(t, null)) !== null,
  };

  /** Les portes du Crédit WhatsApp (l'offre, l'illimité de l'Entreprise, les lignes), lues par l'achat et par l'onglet de la page Offre. */
  const portesCreditWhatsapp: DepsAchatPermis = {
    offre: async (t) => (await offres.offreDe(t)).offre,
    conditions: (t) => conditionsCreditWhatsapp.conditions(t),
    lignes: (t) => lignesCreditWhatsapp.lignesDeLEspace(t),
    // La règle unique de la vente (`optionEnVente`, jaune 13 de la relecture du lot C) : la carte, l'e-mail et l'onglet.
    optionEnVente: optionEnVente({ stripe: paiementDeLaConsole.stripe, prixOption: config.STRIPE_PRIX_OPTION_WA }),
  };

  /**
   * L'achat du Crédit WhatsApp (plan du Crédit WhatsApp, tâche 10) : le MÊME Stripe, les MÊMES clients et la MÊME règle
   * du mode test que la recharge du crédit IA, ses quatre prix (tous ou aucun, garde de la configuration), et ce que
   * l'espace a le droit d'acheter (`achatPermis`). La console et `buy_credit` reçoivent ces mêmes objets.
   */
  const achatCreditWhatsapp: DepsAchatWhatsapp = {
    stripe: paiementDeLaConsole.stripe === null ? null : {
      cle: paiementDeLaConsole.stripe.cle,
      livemode: paiementDeLaConsole.stripe.livemode,
      prix: {
        wa_50: config.STRIPE_PRIX_WA_50, wa_100: config.STRIPE_PRIX_WA_100,
        wa_250: config.STRIPE_PRIX_WA_250, wa_500: config.STRIPE_PRIX_WA_500,
      },
      transport: paiementDeLaConsole.stripe.transport,
      pageOffre: `${config.APP_URL.trim().replace(/\/+$/, '')}/offre`,
      pageClaude: paiementDeLaConsole.stripe.pageClaude,
      pageClients: `${config.APP_URL.trim().replace(/\/+$/, '')}/clients`,
    },
    clients: paiementDeLaConsole.clients,
    payeurAutorise: (userId) => paiementDeLaConsole.payeurAutorise(userId),
    achatPermis: (tenant) => achatPermis(portesCreditWhatsapp, tenant),
  };

  /**
   * Ce que lisent la règle de la prise de l'option (`optionPrenable`), celle de sa reprise (`repriseOuverte`) et ce que
   * l'onglet dit de la formule (`formuleEtPrise`) : l'offre et le Business relus sans cache, l'abonnement Pro en base (sa fin
   * d'essai, son statut, sa fin programmée). Les MÊMES lectures, pour que l'e-mail de l'arrêt ne propose jamais une prise
   * que la console refuserait.
   */
  const formuleDe = async (tenant: string) => ({
    offre: (await offresSansCache.offreDe(tenant)).offre,
    pro: await abonnementsOffre.resume(tenant),
    businessEssaiFinLe: (await offresSansCache.lireEntreprise(tenant))?.businessEssaiFinLe ?? null,
    // La ligne de crédit se prend pendant l'essai Pro sans carte (2026-12-17, décision de Julien).
    essaiProSansCarte: await essaiProSansCarteEnCours(tenant),
  });
  /**
   * L'option du Crédit WhatsApp (lot 4a, `src/stripe/option-credit-whatsapp.ts`) : le MÊME Stripe, les MÊMES clients et la
   * MÊME règle du mode test que le Pro. Son magasin est écrit par le seul webhook ; les places suivent ce que Stripe rend.
   */
  const optionDeLaConsole: DepsOptionCredit = {
    stripe: paiementDeLaConsole.stripe,
    clients: paiementDeLaConsole.clients,
    payeurAutorise: (payeur) => paiementDeLaConsole.payeurAutorise(payeur),
    urlConsole: config.APP_URL,
    deviseDe,
    prixOption: config.STRIPE_PRIX_OPTION_WA,
    options: optionsCreditWhatsapp,
    offre: async (tenant) => (await offresSansCache.offreDe(tenant)).offre,
    // Ce que l'onglet dit de la formule, en UNE lecture (relecture de V1, jaune 5) ; l'option, elle, se prend dès le début
    // de l'essai Pro (V1 du plan du 2026-11-10). Un Pro en retard lit la vraie raison du refus (relecture du lot C5, jaune 7).
    formuleEtPrise: async (tenant) => formuleEtPrise(await formuleDe(tenant), Date.now()),
    optionPrenable: async (tenant) => optionPrenable(await formuleDe(tenant), Date.now()),
    formuleEnRetard: async (tenant) => formuleEnRetard(await formuleDe(tenant)),
    // Un numéro connecté avec sa carte : l'option ne s'y vend plus (décision de Julien du 2026-11-13). Les lectures de la
    // fenêtre du partenaire, déclarée plus bas : appelée à chaque requête, jamais pendant l'initialisation.
    numeroAvecCarte: (tenant) => numeroAvecCarte(fenetreDuPartenaire, tenant),
    numerosCouverts: async (tenant) => (await lignesCreditWhatsapp.numerosCouvertsParOption(tenant)).length,
    reprendreCampagnes: (tenant) => numeroDelieStore.leverPausesLigneCredit(tenant),
    alerter: async (texte) => { await sendTelegram(`[mba-${NOM_API}] ${texte}`); },
    // Une prise à la fois par espace (jaune 7 de la relecture du lot C).
    verrous: verrousCourts,
  };
  /**
   * Ce que lit la pose d'un numéro sur la ligne du Crédit WhatsApp (`poserLaLigne`, V3) : UN objet pour la pose de /ops et
   * pour celle de la connexion par la fenêtre du partenaire, qui ne peuvent donc pas diverger. Les magasins passés
   * entiers (leurs méthodes lisent `this.pool`), les autres méthodes appelées sur leur magasin.
   */
  /**
   * L'API de la ligne du partenaire (plan `2026-11-12-credit-whatsapp-attache-par-l-api.md`) : sa ligne s'attache au compte
   * WhatsApp, se vérifie et se retire à NOTRE demande. `null` tant que ses trois variables ne sont pas posées (contrôlées
   * ensemble au démarrage, `src/config.ts`) : la pose de /ops ne la touche pas, et la pose automatique est éteinte.
   */
  const attacheLigne = config.LIGNE_PARTENAIRE_URL !== ''
    ? creerAttacheLigne({ url: config.LIGNE_PARTENAIRE_URL, emetteur: config.LIGNE_PARTENAIRE_EMETTEUR, secret: config.LIGNE_PARTENAIRE_SECRET })
    : null;
  const alerterDeLAttache = async (texte: string): Promise<void> => { await sendTelegram(`[mba-${NOM_API}] ${texte}`); };
  const depsPoseDeLaLigne: DepsPose = {
    lignes: lignesCreditWhatsapp,
    grilleEnVigueur: () => reglagesCreditWhatsapp.grilleEnVigueur(),
    // Les places de l'option (lot 4a) : une pose pour un Pro ou un Business en consomme ; une Entreprise, illimitée, non.
    option: {
      entreprise: async (tenant) => (await conditionsCreditWhatsapp.conditions(tenant)).openBar,
      placesPayees: (tenant) => optionsCreditWhatsapp.placesPayees(tenant),
      reprendreCampagnes: (tenant) => numeroDelieStore.leverPausesLigneCredit(tenant),
    },
    // La ligne du partenaire attachée PUIS vérifiée avant la nôtre, la même pour /ops et pour la connexion.
    attache: attacheLigne,
    alerter: alerterDeLAttache,
  };
  /**
   * Le cycle de l'attache (même plan) : la fin de l'option (fin de droit, webhook de Stripe) retire l'attache de chaque
   * compte arrêté, la reprise la rattache. Le magasin passé entier (ses méthodes lisent `this.pool`).
   */
  const cycleDeLAttache: DepsCycleAttache = { lignes: lignesCreditWhatsapp, attache: attacheLigne, alerter: alerterDeLAttache };
  /**
   * La fenêtre du partenaire (lot E du Crédit WhatsApp, `src/credit-whatsapp/fenetre-partenaire.ts`) : l'offre relue sans
   * cache, l'option, les numéros que ses lignes couvrent et les numéros rattachés à l'espace, déliés compris. La carte et
   * la connexion lisent la MÊME règle. L'inscription non configurée la ferme aussi : la configuration de la connexion ne
   * rendrait pas l'identifiant, et la carte se dirait ouverte sur un bouton grisé.
   */
  const fenetreDuPartenaire: DepsFenetrePartenaire = {
    solutionId: config.META_ES_CONFIG_ID !== '' && config.META_APP_ID !== '' ? config.META_SOLUTION_ID : '',
    offre: async (tenant) => (await offresSansCache.offreDe(tenant)).offre,
    option: (tenant) => optionsCreditWhatsapp.enCours(tenant),
    numerosCouverts: (tenant) => lignesCreditWhatsapp.numerosCouvertsParOption(tenant),
    numerosRattaches: (tenant) => lignesCreditWhatsapp.numerosDeLEspace(tenant),
    // « Déjà couvert » toute origine, comme la pose de `/ops` (relecture du lot E5, jaune 5).
    ligneDuNumero: (phoneNumberId) => lignesCreditWhatsapp.ligneDuNumero(phoneNumberId),
    // Une alerte de refus, et une d'interruption, par espace et par demi-heure, pour toutes les copies (relecture du lot E5,
    // jaune 2 ; du lot E6, jaune 1).
    verrous: verrousCourts,
    // L'autre espace dont la ligne couvre encore le compte, nommé dans l'alerte (relecture du lot E6, jaune 4).
    nomDeLEspace: (tenant) => opsStore.getTenantName(tenant),
    marquer: (tenant, phoneNumberId) => lignesCreditWhatsapp.marquerParLaLigne(tenant, phoneNumberId),
    // L'issue chez Telegram remonte : une alerte perdue se journalise (relecture du lot E, jaune 3 ; essai 236), une alerte
    // incertaine garde sa retenue (relecture du lot E7, jaune 7).
    alerter: (texte) => envoyerTelegram(`[mba-${NOM_API}] ${texte}`),
    // V3 : la ligne posée à la connexion, par la MÊME pose que /ops (ses contrôles, ses places, l'attache du partenaire
    // vérifiée), jamais forcée ; 'false' coupe (levier d'urgence, `CREDIT_WA_POSE_AUTOMATIQUE`), et sans l'API du
    // partenaire elle est éteinte : jamais notre ligne sur un compte sans la sienne (plan du 2026-11-12).
    poseAutomatique: config.CREDIT_WA_POSE_AUTOMATIQUE !== 'false' && attacheLigne !== null,
    attacheParApi: attacheLigne !== null,
    poserLaLigne: (tenant, phoneNumberId) => poserLaLigne(depsPoseDeLaLigne, tenant, phoneNumberId, {
      forcer: false, note: 'Posée à la connexion par la fenêtre du partenaire (pose automatique)',
    }),
  };
  /** L'onglet Crédit WhatsApp de la console et ses outils côté Claude : les MÊMES objets. */
  const creditWhatsappDeLaConsole: CreditWhatsappRouteDeps = {
    achat: achatCreditWhatsapp,
    fenetrePartenaire: async (tenant) => (await solutionDuPartenaire(fenetreDuPartenaire, tenant)) !== null,
    chezUneAgence: async (tenant) => (await offresSansCache.offreDe(tenant)).agence?.role === 'marchand',
    vue: {
      solde: (t) => creditWhatsapp.solde(t),
      consommationDuMois: (t) => creditWhatsapp.consommationDuMois(t),
      historique: (t) => creditWhatsapp.historique(t),
      serie: (t) => creditWhatsapp.serie(t),
      grille: () => reglagesCreditWhatsapp.grilleEnVigueur(),
      conditions: (t) => conditionsCreditWhatsapp.conditions(t),
      lignes: (t) => lignesCreditWhatsapp.lignesDeLEspace(t),
      // Les numéros de l'espace, pour dire au paiement de l'option s'ils gardent tous l'application (lot B, décision 8).
      numeros: (t) => lignesCreditWhatsapp.numerosDeLEspace(t),
    },
    // L'option (lot 4a) : la prendre et changer ses places depuis l'onglet.
    option: optionDeLaConsole,
  };
  /**
   * La conversion dite au client (lot C du Crédit WhatsApp, `signalerConversion`) : le webhook (une facture de période
   * payée du Pro), le démarrage de la formule Pro et `/ops` (un Business confirmé) l'appellent. L'état se lit comme sur
   * les cartes de la console, la vente comme leur bouton.
   */
  const conversionDeLaConsole: DepsConversion = {
    offre: async (tenant) => (await offresSansCache.offreDe(tenant)).offre,
    etat: (tenant) => lireEtatLigne(creditWhatsappDeLaConsole, tenant),
    numeroAvecCarte: (tenant) => numeroAvecCarte(fenetreDuPartenaire, tenant),
    enVente: optionEnVente(optionDeLaConsole),
    emettre: (e) => emetteurEmails.emettre(e),
    pageNumero: `${config.APP_URL.trim().replace(/\/+$/, '')}/connecter-whatsapp`,
    pageSupport: `${config.APP_URL.trim().replace(/\/+$/, '')}/support`,
    // Le moment de la conversion par le webhook : la fin de l'essai du Pro, sinon sa souscription (jaune 1 du lot C).
    proPayeDepuis: async (tenant) => {
      const r = await abonnementsOffre.resume(tenant);
      return r === null ? null : (r.essaiFinLe ?? r.creeLe);
    },
  };

  /**
   * L'abonnement du numéro fourni (lot 3c) : le MÊME Stripe, les MÊMES clients et la MÊME règle du mode test que la
   * recharge, plus le prix mensuel du numéro et l'adresse de la console où Stripe renvoie.
   */
  const abonnementDuNumero: DepsAbonnement = {
    stripe: paiementDeLaConsole.stripe,
    clients: paiementDeLaConsole.clients,
    payeurAutorise: paiementDeLaConsole.payeurAutorise,
    prixNumero: config.STRIPE_PRIX_NUMERO,
    urlConsole: config.APP_URL,
    deviseDe,
  };

  /**
   * Le numéro fourni inclus dans le Pro (lot 6, B2b, `src/offres/numero-inclus.ts`), appelé par le webhook du Pro : le
   * MÊME Stripe que la recharge et le numéro (la clé doit pouvoir ÉCRIRE les abonnements), le magasin du numéro, et
   * Julien prévenu sur Telegram.
   */
  const numeroInclus: DepsNumeroInclus = {
    stripe: paiementDeLaConsole.stripe,
    prixNumero: config.STRIPE_PRIX_NUMERO,
    couponNumeroEssai: config.STRIPE_COUPON_NUMERO_ESSAI,
    numero: {
      deLEspace: (tenant) => abonnementsNumero.deLEspace(tenant),
      numeroAttribue: async (tenant) => (await numerosFournis.numeroDeLEspace(tenant)) !== null,
      numeroApporte: (tenant) => abonnementsNumero.numeroApporte(tenant),
      enregistrer: (a) => abonnementsNumero.enregistrer(a),
      oublierAvisDeSuspension: (tenant) => abonnementsNumero.oublierAvisDeSuspension(tenant),
      porterLaFinParLePro: (a) => abonnementsNumero.porterLaFinParLePro(a),
      porterLaFinParLOps: (a) => abonnementsNumero.porterLaFinParLOps(a),
      payePendantLEssai: (tenant, abonnementId) => abonnementsNumero.payePendantLEssai(tenant, abonnementId),
    },
    reprendreCampagnes: async (tenant) => { await numeroDelieStore.leverPausesSuspension(tenant); },
    // Un PRO vivant, jamais un Solo (spec du 2026-12-16) : le Solo n'inclut pas le numéro, il ne le couvre pas à la fin
    // d'un Pro ni au retrait d'une offre posée dans /ops (jaune 2 de la relecture du lot 1a).
    proVivant: async (tenant) => (await abonnementsOffre.formuleVivante(tenant)) === 'pro',
    proEnEssai: (tenant) => abonnementsOffre.enEssai(tenant),
    deviseDe,
    offreManuelleCouvre: async (tenant) => {
      const o = await offresSansCache.offreDe(tenant);
      return (o.offre === 'business' || o.offre === 'entreprise') && o.droits.limites.numeroInclus;
    },
    alerter: async (texte) => { await sendTelegram(`[mba-${NOM_API}] ${texte}`); },
  };

  // La durée de chaque requête, par route normalisée : mesurée par le serveur, vidée en base avec l'attente du pool.
  const mesureLatence = new MesureLatenceHttp();
  // Et par espace authentifié (incident 12) : qui appelait, vidé au même rythme.
  const mesureEspaces = new MesureHttpEspaces();

  // L'offre (lot 6) : la vue que lisent la console et l'outil MCP `get_plan`, et le magasin des réglages de `/ops`.
  const offresStore = new PgOffresStore(pool);
  // Le Pro (lot 6, livraison B1) : son abonnement chez Stripe, écrit par le seul webhook, et l'ouverture de son paiement,
  // avec le MÊME Stripe, les MÊMES clients et la MÊME règle du mode test que la recharge et le numéro.
  const abonnementsOffre = new PgAbonnementsOffreStore(pool);
  // L'essai gratuit sans carte (2026-12-17, migration 0363) : la formule tout de suite, une fois par espace.
  const essais = new PgEssaisStore(pool);
  const essaiOffreDeLaConsole: DepsEssaiOffre = {
    // Les mêmes conditions que la vue de l'offre (`proEnVente`, `soloEnVente`), lues sur le même Stripe à chaque appel.
    enVente: (formule) => proDeLaConsole.stripe !== null && (formule === 'solo'
      ? proDeLaConsole.prixSoloMois !== '' && proDeLaConsole.prixSoloAn !== ''
      : proDeLaConsole.prixProMois !== '' && proDeLaConsole.prixProAn !== ''),
    offreDe: async (tenant) => (await offresSansCache.offreDe(tenant)).offre,
    // Sur le COMPTE : l'essai se donne une fois, l'abonnement passé d'un numéro rattaché vaut pour tous.
    dejaEuUnAbonnement: (tenant) => abonnementsOffre.dejaDansLeCompte(tenant),
    filiereDe: (tenant) => comptesApplication.filiereDe(tenant),
    demarrer: (tenant, formule, jours) => essais.demarrer(tenant, formule, jours),
    abandonner: (tenant) => essais.abandonner(tenant),
    invalider: (tenant) => offres.invalider(tenant),
    alerter: async (texte) => { await sendTelegram(`[mba-${NOM_API}] ${texte}`); },
    maintenant: () => Date.now(),
    chatDuSite: (tenant) => espacesDuChat.has(tenant),
  };
  const proDeLaConsole: DepsPro = {
    stripe: paiementDeLaConsole.stripe,
    clients: paiementDeLaConsole.clients,
    payeurAutorise: paiementDeLaConsole.payeurAutorise,
    urlConsole: config.APP_URL,
    deviseDe,
    prixProMois: config.STRIPE_PRIX_PRO_MOIS,
    prixProAn: config.STRIPE_PRIX_PRO_AN,
    prixSoloMois: config.STRIPE_PRIX_SOLO_MOIS,
    prixSoloAn: config.STRIPE_PRIX_SOLO_AN,
    formuleVivante: (tenant) => abonnementsOffre.formuleVivante(tenant),
    // La montée et la descente (lot 1b du Solo) : l'abonnement vivant, et la descente notée sur lui.
    abonnementVivant: async (tenant) => {
      const a = await abonnementsOffre.deLEspace(tenant);
      return a !== null && a.finiLe === null ? { abonnementId: a.abonnementId, periodicite: a.periodicite, essaiFinLe: a.essaiFinLe } : null;
    },
    noterDescenteSolo: async (tenant, descente) => {
      const r = await abonnementsOffre.noterDescenteSolo(tenant, descente);
      offres.invalider(tenant);
      return r;
    },
    offreDe: async (tenant) => (await offres.offreDe(tenant)).offre,
    essai: (tenant, formule) => ouvrirEssai(essaiOffreDeLaConsole, tenant, formule),
    // La remise du numéro fourni né pendant l'essai Pro sans carte (2026-12-17) : déduite du premier paiement du Pro.
    remiseNumero: async (tenant) => {
      if (config.STRIPE_COUPON_NUMERO_ESSAI === '') return null;
      const n = await abonnementsNumero.deLEspace(tenant);
      if (n === null || n.statut === 'resilie') return null;
      return (await abonnementsNumero.payePendantLEssaiSansCarte(tenant, n.abonnementId)) ? config.STRIPE_COUPON_NUMERO_ESSAI : null;
    },
    // La filière application (2026-10-22) : le Pro y est refusé, et le refus renvoie vers la coexistence (plan 2026-10-24).
    filiereDe: (tenant) => comptesApplication.filiereDe(tenant),
  };
  /** Le crédit d'une agence (0389), et ce qui empêche un espace d'en devenir une. */
  const comptesAgence = new PgComptesAgenceStore(pool);
  const devenirAgence: DepsDevenirAgence = {
    offreDe: (tenant) => offresSansCache.offreDe(tenant),
    aUnNumero: async (tenant) => (await comptesApplication.filiereDe(tenant)) !== null,
    suspendue: async (tenant) => (await agencesStore.contexte(tenant, null))?.agence.suspendueLe != null,
  };
  /**
   * Les sièges du Pro (spec offres v2, livraison 7, `src/stripe/sieges.ts`) : le MÊME Stripe et la MÊME règle du mode test
   * que le Pro. La limite suit ce que Stripe a rendu, l'offre en cache de CETTE copie est vidée pour l'invitation qui suit.
   */
  const siegesDeLaConsole: DepsSieges = {
    stripe: paiementDeLaConsole.stripe,
    prixSiegeMois: config.STRIPE_PRIX_SIEGE_MOIS,
    prixSiegeAn: config.STRIPE_PRIX_SIEGE_AN,
    payeurAutorise: paiementDeLaConsole.payeurAutorise,
    // Le Pro vivant d'un espace EN PRO : une Entreprise qui garde un Pro vivant n'achète pas de sièges, que ses limites
    // ignorent (Y16 de la relecture).
    proVivant: async (tenant) => {
      if ((await offresSansCache.offreDe(tenant)).offre !== 'pro') return null;
      const a = await abonnementsOffre.deLEspace(tenant);
      return a !== null && a.finiLe === null ? { abonnementId: a.abonnementId, periodicite: a.periodicite } : null;
    },
    membres: async (tenant) => (await offresStore.usage(tenant)).membres,
    noterSieges: (abonnementId, sieges) => abonnementsOffre.noterSieges(abonnementId, sieges),
    invalider: (tenant) => offres.invalider(tenant),
    alerter: async (texte) => { await sendTelegram(`[mba-${NOM_API}] ${texte}`); },
  };
  /**
   * Les packs de contacts du Pro (2026-11-24, `src/stripe/packs-contacts.ts`) : le MÊME Stripe, le MÊME Pro vivant (un
   * espace EN PRO) et la même conduite que les sièges. Un retrait se mesure aux contacts que la limite compte.
   */
  const packsContactsDeLaConsole: DepsPacksContacts = {
    stripe: paiementDeLaConsole.stripe,
    prixPackMois: config.STRIPE_PRIX_PACK_CONTACTS_MOIS,
    prixPackAn: config.STRIPE_PRIX_PACK_CONTACTS_AN,
    payeurAutorise: (payeur) => paiementDeLaConsole.payeurAutorise(payeur),
    proVivant: (tenant) => siegesDeLaConsole.proVivant(tenant),
    contacts: async (tenant) => (await offresStore.usage(tenant)).contacts,
    noterPacks: (abonnementId, packs) => abonnementsOffre.noterPacksContacts(abonnementId, packs),
    invalider: (tenant) => offres.invalider(tenant),
    alerter: (texte) => siegesDeLaConsole.alerter(texte),
  };
  /**
   * Les packs de contacts du Business (2026-11-26, `src/stripe/packs-business.ts`) : un abonnement à part, au prix MENSUEL
   * du pack, avec le MÊME Stripe, les MÊMES clients et la MÊME règle du mode test que le Pro et l'option. Le magasin passé
   * entier (ses méthodes lisent `this.pool`).
   */
  const packsBusiness = new PgPacksBusinessStore(pool);
  const packsBusinessDeLaConsole: DepsPacksBusiness = {
    stripe: paiementDeLaConsole.stripe,
    clients: paiementDeLaConsole.clients,
    payeurAutorise: (payeur) => paiementDeLaConsole.payeurAutorise(payeur),
    urlConsole: config.APP_URL,
    deviseDe,
    prixPackMois: config.STRIPE_PRIX_PACK_CONTACTS_MOIS,
    packs: packsBusiness,
    contacts: async (tenant) => (await offresStore.usage(tenant)).contacts,
    invalider: (tenant) => offres.invalider(tenant),
    alerter: (texte) => siegesDeLaConsole.alerter(texte),
    verrous: verrousCourts,
  };
  /**
   * 🔴 Leur fin de droit : au retrait du Business dans `/ops`, et quand des packs sont payés alors que l'espace n'est plus en
   * Business (le webhook). L'offre est relue SANS cache : elle vient de changer.
   */
  const finDeDroitDesPacks: DepsFinDeDroitPacks = {
    stripe: paiementDeLaConsole.stripe,
    packs: packsBusiness,
    enBusiness: async (tenant) => (await offresSansCache.offreDe(tenant)).offre === 'business',
    invalider: (tenant) => offres.invalider(tenant),
    alerter: (texte) => siegesDeLaConsole.alerter(texte),
  };
  /**
   * Sa fin de droit (spec du 2026-10-30, « Fin ») : après la fin d'un Pro (le webhook) et le retrait d'une offre posée à
   * la main (`/ops`). L'offre est relue SANS cache : elle vient de changer.
   */
  const finDeDroitDeLOption: DepsFinDeDroitOption = {
    stripe: paiementDeLaConsole.stripe,
    options: optionsCreditWhatsapp,
    aDroit: async (tenant) => {
      const o = (await offresSansCache.offreDe(tenant)).offre;
      return o === 'pro' || o === 'business' || o === 'entreprise';
    },
    // L'arrêt retire aussi l'attache du partenaire de chaque compte arrêté (plan du 2026-11-12).
    arreterLesLignes: (tenant) => arreterLesLignesEtLeursAttaches(cycleDeLAttache, tenant),
    // L'e-mail aux admins d'une option payée sans droit, une fois par abonnement, sans promesse de remboursement.
    prevenirSansDroit: optionSansDroit,
    alerter: async (texte) => { await sendTelegram(`[mba-${NOM_API}] ${texte}`); },
    // Une fin de droit à la fois par espace : la consigne de remboursement ne part qu'une fois.
    verrous: verrousCourts,
  };
  /**
   * La résiliation du Pro et les factures de l'espace, depuis la console (2026-10-26, `src/stripe/gestion-pro.ts`) : le
   * MÊME Stripe, les MÊMES clients et la MÊME règle du mode test que le Pro. La fin relue chez Stripe s'écrit comme le
   * webhook l'écrirait, et l'offre en cache de CETTE copie est vidée.
   */
  const gestionProDeLaConsole: DepsGestionPro = {
    stripe: paiementDeLaConsole.stripe,
    clients: paiementDeLaConsole.clients,
    payeurAutorise: (payeur) => paiementDeLaConsole.payeurAutorise(payeur),
    proVivant: async (tenant) => {
      const a = await abonnementsOffre.deLEspace(tenant);
      return a !== null && a.finiLe === null ? { abonnementId: a.abonnementId } : null;
    },
    noterFinPrevue: async (abonnementId, finPrevueLe) => {
      const a = await abonnementsOffre.modifier(abonnementId, { finPrevueLe, periodicite: null });
      if (a) offres.invalider(a.tenantId);
    },
    // Les prix d'un siège, pour séparer le Pro de ses sièges dans son tarif réel.
    prixSiege: [config.STRIPE_PRIX_SIEGE_MOIS, config.STRIPE_PRIX_SIEGE_AN].filter((p) => p !== ''),
    prixPacksContacts: [config.STRIPE_PRIX_PACK_CONTACTS_MOIS, config.STRIPE_PRIX_PACK_CONTACTS_AN].filter((p) => p !== ''),
    // Les prix des achats ponctuels, pour nommer leurs factures (onglet Facturation, 2026-11-16).
    prixAchats: {
      creditIa: [config.STRIPE_PRIX_REFILL_5, config.STRIPE_PRIX_REFILL_10, config.STRIPE_PRIX_REFILL_50, config.STRIPE_PRIX_REFILL_100]
        .filter((p) => p !== ''),
      ligneCredit: [config.STRIPE_PRIX_WA_50, config.STRIPE_PRIX_WA_100, config.STRIPE_PRIX_WA_250, config.STRIPE_PRIX_WA_500]
        .filter((p) => p !== ''),
    },
  };
  /**
   * Démarrer la formule Pro avant la fin de l'essai (révision du Crédit WhatsApp, 2026-11-04, décision 6) : la gestion du
   * Pro, plus la fin d'essai en base, son écriture immédiate (le cache de l'offre vidé) et le verrou du double clic.
   */
  const demarrageProDeLaConsole: DepsDemarrerPro = {
    ...gestionProDeLaConsole,
    resumeDuPro: async (tenant) => {
      const r = await abonnementsOffre.resume(tenant);
      return r === null ? null : { essaiFinLe: r.essaiFinLe, finPrevueLe: r.finPrevueLe };
    },
    noterFinEssai: async (abonnementId, finLe) => {
      const a = await abonnementsOffre.noterFinEssai(abonnementId, finLe);
      if (a) offres.invalider(a.tenantId);
      return a !== null;
    },
    signalerConversion: (tenant) => signalerConversion(conversionDeLaConsole, tenant),
    verrous: verrousCourts,
  };
  // Le plafond de clés actives de l'offre (spec offres v2), lu par la route de la console et par l'outil `create_api_key`.
  const limiteClesDeLOffre = async (tenant: string): Promise<number | null> => (await offres.offreDe(tenant)).droits.limites.clesApi;
  const vueOffre = creerVueOffre({
    offres, usage: (tenant) => offresStore.usage(tenant), modelesDuMois: quotaModeles,
    // Les appels du jour et du mois (plafonds de la Free et du Solo), lus sous la clé que le plafond écrit.
    appelsDuJour: (tenant) => appelsDuJourEnVigueur(compteurDebit, tenant, Date.now()),
    appelsDuMois: (tenant) => appelsDuMoisEnVigueur(compteurDebit, tenant, Date.now()),
    proEnVente: proDeLaConsole.stripe !== null && proDeLaConsole.prixProMois !== '' && proDeLaConsole.prixProAn !== '',
    soloEnVente: proDeLaConsole.stripe !== null && proDeLaConsole.prixSoloMois !== '' && proDeLaConsole.prixSoloAn !== '',
    // La suite du numéro fourni que le Pro annonce (lot 6, B2b).
    suiteDuNumero: (tenant) => abonnementsOffre.suiteDuNumero(tenant),
    siegesEnVente,
    packsContactsEnVente: packsContactsDeLaConsole.stripe !== null && packsContactsDeLaConsole.prixPackMois !== ''
      && packsContactsDeLaConsole.prixPackAn !== '',
    // L'abonnement Pro dit en clair (2026-10-26) : statut, souscription, renouvellement ou fin. L'essai s'en déduit (déjà
    // consommé par un Pro, même fini ; la fin de celui qui court) : une seule lecture de la table.
    abonnement: (tenant) => abonnementsOffre.resume(tenant),
    // L'onglet Crédit WhatsApp : hors Free et un numéro sur la ligne (les mêmes portes que l'achat) ; une Entreprise y
    // voit « Illimité », l'achat lui restant refusé.
    ongletCreditWhatsapp: (tenant) => ongletCreditWhatsapp(portesCreditWhatsapp, tenant),
    // L'essai sans carte (2026-12-17) : la console et Claude disent sa formule et sa fin.
    essaiSansCarte: (tenant) => essais.essaiDe(tenant),
    chatDuSite: (tenant) => espacesDuChat.has(tenant),
    devises,
  });

  /**
   * LA SUPPRESSION D'UN ESPACE DEPUIS /ops (RC8, `src/ops/suppression-espace.ts`). Chaque geste chez un tiers reprend le
   * chemin de production du même geste : la révocation de `/ops/cle-modele`, l'extinction de l'Accueil
   * (`activationPour`, celle du répondeur), le retrait de toute la liste de l'agent de Meta (`toutRetirer`), les
   * déconnexions Salesforce et HubSpot des Paramètres, et la décision de la libération du numéro fourni.
   */
  // Le magasin Salesforce, construit même sans l'app : une org peut rester d'une instance où elle était configurée.
  const orgsSuppression = new PgSalesforceStore(pool, config.ENCRYPTION_KEY);
  const magasinSuppression = new PgSuppressionEspaceStore(pool, opsEmails, orgsSuppression);
  const liberationsApi = new PgLiberationStore(pool);
  const deconnexionNumero = new PgDeconnexionNumeroStore(pool);
  const didwwApi = config.DIDWW_API_KEY ? creerClientDidww({ cle: config.DIDWW_API_KEY, url: config.DIDWW_API_URL }) : null;
  const esClientSuppression = new MetaEmbeddedSignupClient(config.META_APP_ID, config.META_APP_SECRET, config.META_GRAPH_VERSION);
  const salesforceSuppression = config.SALESFORCE_CLIENT_ID !== ''
    ? {
      client: creerClientSalesforce({ clientId: config.SALESFORCE_CLIENT_ID, clientSecret: config.SALESFORCE_CLIENT_SECRET }),
      store: orgsSuppression,
      genererSecret: () => randomBytes(32).toString('hex'),
    }
    : null;
  const hubspotSuppression = config.HUBSPOT_SERVICE_URL
    ? { baseUrl: config.HUBSPOT_SERVICE_URL, secret: config.HUBSPOT_SERVICE_SECRET, transport }
    : null;
  /**
   * Le portail HubSpot relié à un espace, lu PAR LE CONNECTEUR (lot 1 de la bascule Scaleway) : plus de lecture
   * cross-schéma de `mmhs`, qui aurait rendu `42P01` une fois ce schéma sur sa propre base. Sans connecteur
   * configuré : « pas relié ». Toute panne du connecteur LÈVE ; chaque consommateur ci-dessous décide. Elle laisse une
   * trace : l'écran l'avale en « non connecté », et un secret tourné d'un seul côté le dirait sinon à tous les espaces
   * reliés, en silence.
   */
  const lirePortailHubspot = (tenant: string) => lireHubspotPortal(hubspotSuppression, tenant).catch((err: unknown) => {
    journaliser('warn', 'hubspot_portail_illisible', { err, tenantId: tenant });
    throw err;
  });
  /**
   * 🔴 Le jeton que les appels chez Meta prendraient pour cet espace, relu par le MÊME résolveur qu'eux : sans jeton
   * propre, ils partiraient avec le nôtre, et les gestes qui désabonnent ou éteignent sont sautés. Lu par la suppression
   * d'un espace et par « Déconnecter le numéro ».
   */
  const jetonMetaDeLEspace = async (tenant: string): Promise<ContexteTiers['meta']> => {
    try {
      const r = await metaCredentials.resolveForTenant(tenant);
      return r.chiffre !== null ? { jeton: 'propre', wabaId: r.wabaId } : { jeton: 'global', wabaId: null };
    } catch (err) {
      if (!(err instanceof TokenInvalidError)) throw err;
      return { jeton: 'invalide', wabaId: null };
    }
  };
  const suppressionEspace: OpsSuppressionDeps = {
    bilan: (tenant) => magasinSuppression.bilan(tenant),
    contexte: async (tenant) => {
      const { jeton, wabaId } = await jetonMetaDeLEspace(tenant);
      // Connecteur injoignable : « on ne sait pas » (null), jamais « pas relié ».
      const hubspot = await lirePortailHubspot(tenant).then((p) => p.connected).catch(() => null);
      return {
        meta: { jeton, wabaId },
        hubspot,
        configures: { vercel: provisionCle !== null, salesforce: salesforceSuppression !== null, hubspot: hubspotSuppression !== null, objets: magasinObjets !== null },
      };
    },
    gestes: {
      verrouiller: (tenant) => opsStore.verrouillerEspace(tenant, true),
      revoquerCleVercel: provisionCle ? (tenant) => revoquerCleGateway(provisionCle, tenant) : null,
      eteindreMba: (tenant, phoneNumberId) => repondeurDeLaConsole.activation.ecrireChezMeta(tenant, phoneNumberId, false),
      viderListeMba: (tenant) => listeDeLAgent.toutRetirer(tenant),
      desabonnerWaba: async (tenant, waba) => {
        // 🔴 Relu au moment du geste, et jamais avec le jeton global : sur notre propre compte, il couperait les
        // webhooks des autres espaces.
        const r = await metaCredentials.resolveForWaba(waba);
        if (r.chiffre === null) throw new Error('jeton global : désabonnement refusé');
        await esClientSuppression.unsubscribeApp(waba, r.token);
      },
      // Sans l'app sur cette instance, l'org ne peut pas être appelée : la ligne seule est oubliée.
      deconnecterSalesforce: async (tenant) => {
        if (salesforceSuppression === null) return (await orgsSuppression.supprimer(tenant)) ? 'oublie' : 'non_relie';
        const r = await deconnecterSalesforce(salesforceSuppression, tenant);
        return !r.ok ? 'non_relie' : r.effaceDansOrg ? 'efface' : 'non_efface';
      },
      deconnecterHubspot: hubspotSuppression ? async (tenant) => { await disconnectHubspot(hubspotSuppression, tenant); } : null,
      sortirNumeroFourni: async (tenant) => {
        const r = await liberationsApi.sortirDeLEspaceSupprime(tenant, didwwApi ? (didId) => didwwApi.resilier(didId) : null);
        // Rendu à la réserve : il va d'abord à l'abonné qui attend le sien, comme une libération. Au mieux.
        if (r.fait === 'libre') await servirLAttente({ numeros: numerosFournis, abonnements: abonnementsNumero }, tenant, 'suppression_espace');
        return r;
      },
      effacerFichiers: magasinObjets ? (tenant) => magasinObjets.effacerPrefixe(prefixeEspace(tenant)) : null,
      purger: (tenant, trace) => magasinSuppression.purger(tenant, trace),
    },
    verrous: verrousCourts,
  };

  /**
   * La duplication d'un scénario d'un espace à l'autre, depuis /ops (lot 1). Les templates se lisent chez Meta SANS le
   * cache du catalogue : l'aperçu doit voir un template qui vient d'apparaître, et « pas de WABA » (null) n'est pas
   * « aucun template ».
   */
  const duplicationScenario = creerDuplicationScenario({
    store: new PgDuplicationStore(pool),
    templatesDe: async (tenant) => {
      const waba = await repo.getTenantWabaId(tenant);
      if (!waba) return null;
      const modeles = await (await metaFactory.templateClientForTenant(tenant)).list(waba);
      return modeles.map((t) => ({
        nom: t.name, langue: t.language, statut: t.status, boutons: (t.buttons ?? []).map((b) => ({ type: b.type, texte: b.text })),
      }));
    },
    // Lot 3 : la source se lit EN ENTIER, adresses d'origine des boutons remises (jamais nos liens tracés), sans cache.
    modelesDe: async (tenant) => ((await repo.getTenantWabaId(tenant)) ? listerModelesRehabilites(depsModeles, tenant) : null),
    indicesDe: async (tenant, modeles) => Promise.all(modeles.map(async (m) => ({
      nom: m.nom, langue: m.langue, indices: await templateHintStore.get(tenant, m.nom, m.langue),
    }))),
    // La création chez Meta passe par les chemins de la console : `depsModeles` (liens tracés, indications) et
    // `creationModeles` (en-têtes), déclarés plus bas et lus à l'appel.
    executerChezMeta: (destination, entree) => executerChezMeta({
      modeles: depsModeles,
      medias: creationModeles,
      flows: {
        client: (tenant) => metaFactory.flowClientForTenant(tenant),
        persistance: new PgPersistanceFormulaire(pool),
        marquerPublie: (flowId, tenant) => flowStore.markPublished(flowId, tenant),
      },
      creerChamp: (tenant, def) => fieldStore.create(tenant, def),
    }, destination, entree),
    offreOuvreScenarios: async (tenant) => (await offres.offreDe(tenant)).droits.fonctions.has('scenarios'),
    creditIaOuvert: async (tenant) => (await accesCreditIa.acces(tenant)) === 'ok',
    declareTags: async (tenant, tags) => { for (const t of tags) await tagStore.create(tenant, t); },
    verrous: verrousCourts,
    audit: auditSink,
  });

  /**
   * Les dépendances de l'écran Modèles, partagées avec `POST /v1/templates` et l'outil `create_template` (lot 13,
   * domaine 3) : la création passe par `creerUnModele`, avec ces gardes et ce traçage des liens, quel que soit l'appelant.
   */
  const depsModeles: DepsGestionModeles = {
    meta: metaFactory, // token par tenant, repli global
    repo,
    getPublishedFlow: (tenant, flowId) => flowStore.isPublished(flowId, tenant),
    indices: templateHintStore,
    // Les champs qu'un bouton « Lien » peut porter dans son adresse (`{numero_commande}`), avec les champs de base.
    champsDeclares: async (tenant) => (await fieldStore.list(tenant)).map((f) => f.key),
    // Traçage des liens : l'adresse publique est celle qui part dans les messages, donc elle suit l'API
    // (`adressesPubliques`), pas la console.
    tracking: {
      allocate: (tenant, cible, destination, avecJeton) => trackedLinkStore.allocate(tenant, newTrackingCode(), cible, destination, avecJeton),
      liens: trackedLinkStore,
      // Le lien soumis porte un suffixe variable, qui fera voyager le jeton du destinataire (qui a cliqué).
      // Les templates déjà approuvés gardent l'ancienne forme, leur URL étant figée chez Meta.
      lienDe: async (tenant, code, avecJeton) => (avecJeton ? lienTraceAvecJeton : lienDe)(await adresses.racine(tenant), code),
      // `adresse de redirection -> destination d'origine`, pour remontrer le lien saisi partout où la
      // console liste des templates. Les deux formes sont dans la map : les anciens templates portent
      // l'adresse nue, les récents le suffixe variable ; n'en mettre qu'une ferait réapparaître notre URL
      // de redirection à la place du lien saisi.
      destinations: async (tenant, noms) => new Map(
        // Toutes nos racines : un modèle garde l'adresse de sa soumission, quoi que devienne l'espace.
        (await trackedLinkStore.listByTemplates(tenant, noms)).flatMap((l) => adresses.racines.flatMap((racine) => [
          [lienDe(racine, l.code), l.destination] as [string, string],
          [lienTraceAvecJeton(racine, l.code), l.destination] as [string, string],
        ])),
      ),
    },
  };

  /**
   * Les modèles de l'espace tels que Meta les rend, en cache une minute : le catalogue `GET /v1/templates` et l'outil
   * `list_templates` lisent la MÊME liste.
   */
  const listerModeles = async (tenant: string): Promise<TemplateSummary[]> => {
    const waba = await repo.getTenantWabaId(tenant);
    if (!waba) return [];
    return catalogueTemplatesCache.lire(`${tenant}:${waba}`, async () => (await metaFactory.templateClientForTenant(tenant)).list(waba));
  };
  /** Oublie cette liste pour un espace : un changement fait par Claude s'y voit tout de suite (`DepsModelesMcp.oublier`). */
  const oublierModeles = async (tenant: string): Promise<void> => {
    const waba = await repo.getTenantWabaId(tenant);
    if (waba) catalogueTemplatesCache.invalider(`${tenant}:${waba}`);
  };

  /**
   * Les scénarios écrits par l'API et le MCP (spec 2026-11-02-scenarios-api) : un seul service, `src/workflow/scenarios-api.ts`.
   * Les templates sont la MÊME liste que le catalogue (une minute de cache) ; le fichier d'un message se vérifie par le
   * chemin de l'envoi (`lireFichierDuBloc`, médiathèque de l'espace puis téléchargement gardé).
   */
  const depsScenariosApi: DepsScenariosApi = {
    scenarios: workflowStore,
    offres,
    templates: listerModeles,
    indices: templateHintStore,
    agents: async (tenant) => (await agentStore.listToutes(tenant))
      .map((a) => ({ id: a.id, label: a.label, actif: a.status === 'active', sorties: a.sorties })),
    champs: async (tenant) => (await fieldStore.list(tenant)).map((f) => ({ key: f.key, type: f.type })),
    // Les seuls formulaires publiés, sans leur contenu (7g-7) : seul un formulaire publié se choisit dans le bloc.
    formulaires: (tenant) => flowStore.listPublies(tenant),
    fuseau: async (tenant) => (await settingsStore.horairesEffectifs(tenant)).timezone,
    // Les MÊMES dépôts que les écrans SMTP email, Modèles d'email et Connecteurs API, que le panneau de chaque bloc liste (7g-8).
    boitesEmail: (tenant) => emailAccounts.list(tenant),
    modelesEmail: (tenant) => emailTemplates.list(tenant),
    appels: (tenant) => agentRequetes.libelles(tenant),
    // Les MÊMES listes que le menu d'affectation de l'Inbox : un membre actif, un groupe de l'espace.
    membres: (tenant) => inboxStore.membresPourAffectation(tenant),
    groupes: (tenant) => inboxStore.groupesPourAffectation(tenant),
    // Les Sheets choisies dans l'espace (intégration Google Sheets) : la MÊME lecture que la carte ; une flèche, la méthode lit `this`.
    sheetsGoogle: (tenant) => googleConnexions.sheets(tenant),
    verifierFichier: (tenant, url) => lireFichierDuBloc(
      { lireFichier: (t, code) => rcsMediaStore.lireDeLEspace(t, code), telecharger: telechargerEnteteProduction }, tenant, url),
    places: placesDeTelechargement,
    tenantCode: (tenant) => resolveTenantCode(pool, tenant),
    journal: (tenant, action, id, details, auteur) => auditSink(
      tenant, { userId: auteur.userId, email: null }, action, { kind: 'workflow', id }, { ...details, ...(auteur.acces ? { acces: auteur.acces } : {}) },
    ),
  };

  /**
   * La création d'un modèle au format de Meta (lot 13, domaine 3) : l'en-tête lu dans la médiathèque de l'espace, ou téléchargé
   * par la voie gardée (`telechargerEnteteProduction`), déposé chez Meta comme celui de l'écran Modèles (`uploadImage`).
   */
  const creationModeles: DepsCreationModele = {
    modeles: depsModeles,
    telechargerEntete: (format, url, tenant) => lireFichierDonne(
      { lireFichier: (t, code) => rcsMediaStore.lireDeLEspace(t, code), telecharger: telechargerEnteteProduction }, tenant, format, url),
    deposerEntete: (octets, mime) => mediaClient.uploadImage(octets, mime),
    placesEntete: placesDeTelechargement,
  };

  /**
   * Seules les suppressions de l'agent de Meta sont journalisées : chez Meta une suppression est définitive et cette ligne
   * en est le seul exemplaire, alors qu'une création ratée se refait. Une par porte, comme pour la connaissance de l'agent
   * IA : la console signe `formulaire`, le serveur MCP `mcp` (l'historique dit alors « par Claude »).
   */
  const journaliserSuppressionMba = (origine: Exclude<Origine, 'assistant'>): MbaRouteDeps['journaliserSuppression'] =>
    (tenant, l) => historiqueStore.ecrire(tenant, {
      surface: 'mba', surfaceId: null, element: l.element, operation: 'suppression',
      cible: l.cible, libelle: l.libelle, avant: l.avant, apres: null,
      origine, acteurEmail: null, acteurId: l.acteurId,
    });
  /**
   * Le câblage de l'agent de Meta : ses routes (`registerMba`) et ses outils (`agentMeta` du serveur MCP, lot 7 du CSM,
   * livraison 7.1) reçoivent le MÊME objet, au journal des suppressions près. Une seconde construction ferait un jour
   * écrire un outil autrement que l'écran.
   */
  const depsMba: MbaRouteDeps = {
    journaliserSuppression: journaliserSuppressionMba('formulaire'),
    meta: metaFactory,
    // Le numéro se résout ici, côté serveur : c'est ce qui rend la route d'activation possible (côté
    // navigateur, l'état du compte n'est pas toujours arrivé au moment du clic).
    repo,
    fetchUrl: fetchUrlBorne(),
    reglages: settingsStore,
    // 🔴 Filtré sur l'espace en base : un message interactif ne peut ouvrir que les formulaires publiés de SON espace.
    formulaires: { estPublie: (tenant, flowId) => flowStore.isPublished(flowId, tenant) },
    stats: statsStore,
    // Les essais de l'onglet « Tester » : écrits après chaque réponse du bac à sable, relus au retour sur l'onglet.
    essais: essaisMbaStore,
    attendre: (ms) => dormir(ms),
  };

  /**
   * Le mode de passage à l'équipe de l'agent de Meta : la route des réglages (onglet Activation) et son outil de Claude
   * (`set_meta_agent_hand_off_mode`, lot 7 du CSM, livraison 7.4) appellent la MÊME fonction. Le module possède
   * persistance, calcul instantané et application chez Meta : aucune des deux portes ne peut en oublier une moitié.
   */
  const reglerMbaHandoff = (tenant: string, mode: MbaHandoffMode): Promise<{ appliqueChezMeta: boolean }> =>
    reglerModeHandoff({ reglages: settingsStore, numeros: repo, meta: metaFactory }, tenant, mode);

  /**
   * L'onglet « Outils » de l'agent de Meta : ses routes (`registerMbaOutils`) et ses outils de Claude (`mbaOutils` du
   * serveur MCP, lot 7 du CSM, livraison 7.4) reçoivent le MÊME objet. Le numéro est résolu ici, côté serveur, jamais
   * porté par le navigateur ; la requête d'un connecteur est lue, pas crue sur parole : le risque et la source en dérivent.
   */
  const depsMbaOutils: MbaOutilsDeps = {
    repo,
    lister: (tenant, pn) => toolCatalog.listToutesConsommateur(tenant, consommateurMba(pn)),
    contexte: async (tenant, outils) => {
      // Les scénarios ne se lisent que si une ligne en désigne un : la liste porte les graphes complets.
      const veutScenarios = outils.some((o) => {
        const h = (o.binding as { handler?: unknown } | null)?.handler;
        return h === 'bloc_fixe' || h === 'scenario_fixe';
      });
      const [requetes, champs, bibliotheque, workflows, sources] = await Promise.all([
        agentRequetes.lister(tenant), fieldStore.list(tenant), toolCatalog.listCatalogue(tenant),
        veutScenarios ? workflowStore.list(tenant, 'general') : Promise.resolve([]),
        outils.some((o) => o.origin === 'mcp') ? agentSources.lister(tenant) : Promise.resolve([]),
      ]);
      return {
        requetes: new Map(requetes.map((r) => [r.id, { label: r.label }])),
        champs: new Set(champs.map((f) => f.key)),
        bibliotheque: new Map(bibliotheque.map((o) => [o.id, o])),
        workflows: new Map(workflows.map((w) => [w.id, { name: w.name, graph: w.graph }])),
        serveurs: new Map(sources.map((s) => [s.id, { label: s.label }])),
      };
    },
    // Le graphe publié, celui que le relais joue : jamais le brouillon. L'agent de Meta ne vise que le Builder (menu
    // « Scénario », décision 1) : un scénario d'un autre rayon est un inconnu, sa cible est refusée et sans bloc.
    workflow: async (tenant, id) => {
      const w = await workflowStore.getById(id, tenant);
      return w?.rayon === 'general' ? { name: w.name, graph: w.graph } : null;
    },
    blocs: async (tenant, id) => {
      const w = await workflowStore.getById(id, tenant);
      return w?.rayon === 'general' ? blocsProposables([{ id: w.id, name: w.name, graph: w.graph }]) : [];
    },
    requetes: agentRequetes,
    champs: async (tenant) => (await fieldStore.list(tenant)).map((f) => f.key),
    outils: toolCatalog,
    // Deux gestes, comme l'ancienne route : créer, puis activer pour l'agent de Meta au nom de l'administrateur.
    creerConnecteur: async (tenant, pn, outil, par) => {
      const cree = await toolCatalog.ajouterConnecteurPourMba(tenant, pn, outil);
      if (!cree) return null;
      await toolCatalog.activerConsommateur(tenant, consommateurMba(pn), cree.id, true, par);
      return { id: cree.id };
    },
    // `consommateurMba(pn)` et pas un agent : c'est lui qui borne la correction à un outil de ce consommateur.
    modifierConnecteur: (tenant, pn, id, patch) => toolCatalog.patchConsommateur(tenant, consommateurMba(pn), id, patch),
    reactiver: async (tenant, pn, id, par) =>
      (await toolCatalog.activerConsommateur(tenant, consommateurMba(pn), id, true, par)) !== null,
    bibliotheque: (tenant) => toolCatalog.listCatalogue(tenant),
    offrables: (tenant, pn) => toolCatalog.offrablesPour(tenant, consommateurMba(pn)),
    serveurs: async (tenant) => new Map((await agentSources.lister(tenant))
      .filter((s) => s.kind === 'mcp').map((s) => [s.id, { label: s.label }])),
    // Deux gestes, comme `creerConnecteur` : rattacher (inactif), puis activer au nom de l'administrateur. Le refus
    // de la porte remonte avec sa raison.
    proposerMcp: async (tenant, pn, id, par) => {
      const r = await toolCatalog.rattacherConsommateur(tenant, consommateurMba(pn), id);
      if (!r.ok) return r;
      return (await toolCatalog.activerConsommateur(tenant, consommateurMba(pn), id, true, par)) !== null
        ? r : { ok: false, refus: 'introuvable' };
    },
  };

  /**
   * Les dépendances du cycle d'envoi public, partagées par `POST /v1/sends` et le clic d'un envoi au oui
   * (`send_template_to_contact`, `send_scenario_to_contact`, B8) : un modèle envoyé par Claude passe par les MÊMES gardes
   * que l'API.
   */
  const depsEnvois: DepsEnvoiPublic = {
    resolveScenario: (tenant, ref, rayon) => resolveScenario(tenant, ref, workflowStore, rayon),
    /**
     * Cible node : le code `nod_` vit dans le graphe publié, d'où le scan des scénarios de l'espace. Le
     * graphe est rendu avec le bloc : c'est depuis lui que `ouvertureApi` juge ce qui part en premier.
     * Le libellé du bloc (ou son code à défaut) nomme la campagne dans la console.
     */
    resolveNode: async (tenant, code) => {
      // La cible `node` de l'API publique : le Builder seul (menu « Scénario », décision 1).
      const r = await resolveNode(tenant, code, workflowStore, 'general');
      // Un code `nod_` est unique : resolveNode ne produit jamais 'ambiguous', seulement not_found.
      if (!r.ok) return { ok: false, reason: 'not_found' };
      const node = r.value.graph.nodes.find((n) => n.id === r.value.nodeId);
      const label = String(node?.data.label ?? '').trim() || code;
      return { ok: true, value: { workflowId: r.value.workflowId, nodeId: r.value.nodeId, label, graph: r.value.graph } };
    },
    /**
     * 🔴 La catégorie d'un template est lue chez Meta, comme dans l'Inbox (`categorieDuModele`) : déclarée
     * par l'appelant, un template marketing annoncé « utility » partirait aux contacts sans consentement.
     * Même lecture et même cache court que le worker. Une panne de lecture est « illisible », jamais
     * « utility » par défaut.
     */
    lireModele: async (tenant, name, language) => {
      try {
        return verdictModele(await workflowRuntime.templateVarInfo(tenant, name, language), language);
      } catch (err) {
        // Journalisée : une panne durable (jeton révoqué, compte déconnecté) rendrait sinon 422 pour
        // toujours sans aucune trace chez nous.
        console.error('v1/sends: lecture du template chez Meta échouée:', messageDe(err));
        return { statut: 'illisible' };
      }
    },
    inbox: inboxStore,
    // Bloqués compris à la lecture des fiches : l'API les écarte avec un motif au lieu de les perdre.
    repo,
    // La garde de ce process, celle dont « Délier » et « Relier » vident le cache.
    numerosDelies: gardeNumeroDelie,
    numerosSuspendus: gardeNumeroSuspendu,
    numerosGeles: gardeNumeroGele,
    // Le Crédit WhatsApp (lot 2) : épuisé ou inactif sur le numéro, refusé avant toute campagne. La garde de la fabrique.
    creditWhatsapp: gardeCreditWhatsapp,
    // Les modèles du mois (lot 6) : un envoi qui ouvre par un modèle et ne tient pas dans ce qu'il reste est refusé.
    modelesDuMois: quotaModeles,
    // L'offre (lot 6, B2a) : hors `scenarios`, une cible scénario ou bloc est refusée tout de suite.
    offres,
    // La résolution de fiche et l'écriture du consentement, sur les mêmes dépendances que `/v1/contacts`
    // (le dépôt des contacts et `depsConsentementDe`). Les quatre paramètres de chaque flèche sont gardés
    // par `tests/v1-cablage.test.ts`.
    resoudreFiche: (tenant, cles, o) => resoudreFiche(contactStore, tenant, cles, o),
    appliquerConsentement: (tenant, contactId, consent, source) => appliquerConsentement(depsConsentement, tenant, contactId, consent, source),
    enqueue: (campaignId, tenantId, count, rate) =>
      relanceurDeCampagnes(queue, config)({ campaignId, tenantId, pendingCount: count, ratePerMinute: rate }),
    idempotence: idempotencyStore,
    // La cible `rcsMessage` : la bibliothèque par son nom, et l'agent RCS de l'espace.
    rcs: { messages: rcsMessageStore, agents: workflowRuntime.rcsStack.agents },
    /**
     * Le PDF propre à un destinataire (plan du 2026-12-18). L'en-tête se lit par la lecture partagée et son cache, la
     * marque dans les indices du modèle (`enteteParDestinataire`), sans `try` : illisible, l'envoi échoue. La recopie est
     * celle des PDF de HubSpot (`recopieDocuments`) : 🔴 le MÊME téléchargement gardé (`telechargerDocumentProduction`,
     * inventorié par `tests/lib-adresse-privee.test.ts`), borné à 5 Mo par `recopierDocumentDonne`.
     */
    documents: {
      enteteDocument: async (tenant, name, language) => {
        const info = await workflowRuntime.templateVarInfo(tenant, name, language);
        if (info?.headerFormat !== 'DOCUMENT' || info.carousel) return null;
        return { parDestinataire: enteteParDestinataire(await templateHintStore.get(tenant, name, language)) };
      },
      recopie: recopieDocuments,
      places: placesDeTelechargement,
    },
  };

  /**
   * LA PORTE « ÉCRIRE EN PREMIER » DE LA FILIÈRE APPLICATION (plan 2026-10-23, Shopify sur un numéro relié par QR code) :
   * UN objet, partagé par Shopify, les réponses hors des 24 heures, Claude et l'API. La fiche et le consentement sont ceux
   * de l'envoi public (`depsEnvois`) ; l'enfilement porte le groupe de l'espace (`enfileurPremier`).
   */
  const depsPremier = {
    premiers: new PgPremiersMessages(pool),
    comptes: comptesApplication,
    fiches: {
      resoudreFiche: (tenant, cles, o) => depsEnvois.resoudreFiche(tenant, cles, o),
      listContactsPourEnvoiApi: repo.listContactsPourEnvoiApi.bind(repo),
    },
    contacts: contactStore,
    quota: quotaModeles,
    enfiler: enfileurPremier(queue),
  } satisfies DepsPremierMessage;

  /** L'espace de notre assistant WhatsApp : son numéro se montre dans le panneau d'aide et sur la page de connexion ; le worker le met dans l'e-mail d'aide. */
  const espaceAide = espaceAideDe(config.ESPACE_AIDE_WHATSAPP);
  const numeroAide = (tenant: string) => numeroMontre({ espaceAide, agence: async (t) => (await offres.offreDe(t)).agence, comptes: comptesApplication }, tenant);

  /**
   * Les suppressions de contacts du jour de l'offre (lot 6), sur le compteur partagé des copies : le MÊME objet pour la
   * purge du mini-CRM, `DELETE /v1/contacts/{id}` (lot 13, domaine 5) et `delete_contacts` (2026-10-26), qui comptent
   * donc dans la même limite. Le magasin des contacts dit si l'espace dépasse sa limite : il n'a alors plus de plafond.
   */
  const quotaSuppressions = new QuotaSuppressions({ offres, compteur: compteurDebit, contacts: contactStore });

  /**
   * Le connecteur Shopify (plan 2026-10-21, lot 1) : UNE gestion pour la carte de la console et les outils MCP, et le
   * traitement des webhooks DANS l'API, parce que l'envoi public n'existe qu'ici (`depsEnvois`) : le recopier dans le
   * worker serait une liste tenue à la main. Shopify réessaie ce qui n'a pas reçu de 2xx, il tient lieu de file.
   */
  const shopifyStore = new PgShopifyStore(pool, config.ENCRYPTION_KEY);
  // L'intégration WooCommerce (lot 1, 2026-12-05) : le magasin ENTIER (ses méthodes lisent `this`) ; la boutique est
  // appelée par `fetchPublic`, le défaut des fonctions de `src/woocommerce/api.ts`.
  const wooStore = new PgWooStore(pool, config.ENCRYPTION_KEY);
  const gestionWoo: DepsGestionWoo = {
    store: wooStore,
    shopifyPresente: async (tenantId) => (await shopifyStore.lire(tenantId)) !== null,
    sonder: (adresse) => sonderBoutique(adresse),
    supprimerWebhook: (adresse, cles, id) => supprimerWebhookWoo(adresse, cles, id),
    chiffrementPret,
    baseApi: adresses.racinePublique,
    nomDuProduit: adresses.nomDuProduit,
    baseConsole: adresses.console,
  };
  /**
   * Le rattrapage des commandes WooCommerce passées (lot 3) : le moteur du rattrapage Shopify, par l'adaptateur WooCommerce ;
   * l'aperçu et le lancement ici, le job dans le worker, par le MÊME câblage (`cablerRepriseWoo`). Les magasins ENTIERS.
   */
  const repriseWoo = cablerRepriseWoo({
    pool,
    reprises: new PgReprisesStore(pool),
    boutiques: shopifyStore,
    contacts: contactStore,
    woo: wooStore,
    enfiler: async (job, quand) => { await queue.enqueue(FILE_REPRISE_WOO, job, { groupId: job.tenantId, ...(quand ? { startAfter: quand } : {}) }); },
    offre: async (t) => (await offres.offreDe(t)).offre,
  });
  /**
   * Les lignes d'Automation > HubSpot (menu « Scénario », lot 6b) : l'écran, l'action des workflows, le circuit d'étape et
   * le balayage des rendez-vous lisent le MÊME magasin, passé entier (ses méthodes lisent `this.pool`).
   */
  const lignesHubspot = new PgLignesHubspot(pool);
  /**
   * Le chiffre d'affaires attribué (plans 2026-10-28 et 2026-10-30) : UN store, que la réception écrit, et UNE lecture
   * (`chiffreVentes`) que la route de Quantitatif, l'état de la boutique et l'outil MCP partagent. Le store entier : ses
   * méthodes lisent `this.pool`.
   */
  const ventesStore = new PgVentesStore(pool);
  /**
   * La joignabilité WhatsApp des commandes (segments Shopify enrichis, lot 2b) : la réception de Shopify l'écrit au mieux,
   * la route de Quantitatif la lit. Le store entier : ses méthodes lisent `this.pool`.
   */
  const joignabiliteStore = new PgJoignabiliteStore(pool);
  const lireChiffreVentes = (tenant: string, range: DateRange) => chiffreVentes(ventesStore, tenant, range);
  /**
   * Le ROI des messages (Quantitatif > Shopify, plan 2026-11-06) : le même chiffre que la route voisine, sa série par jour,
   * les volumes des leviers, l'IA par jour et les prix du chiffrage commun. Les stores entiers, jamais une méthode détachée.
   */
  const coutLeviersStore = new PgCoutLeviersStore(pool);
  const lireRoiVentes = (tenant: string, range: DateRange) => roiVentes({
    chiffre: lireChiffreVentes,
    serie: (t, r) => ventesStore.lireSerieChiffre(t, r),
    volumes: (t, r) => coutLeviersStore.lireVolumes(t, r),
    ia: (t, r) => coutLeviersStore.lireIaParJour(t, r),
    prix: (t, r) => chiffrage.getPrixLeviers(t, r),
  }, tenant, range);
  /**
   * Les templates écrits depuis un bloc (lot 3) et le MÉNAGE de ceux qu'une mise en ligne remplace dans un scénario
   * d'automation (lot 5, spec § 5.1) : l'API ne fait que PROGRAMMER l'oubli, le worker le traite un quart d'heure plus tard
   * (`traiterOubli`, qui relit tout avant de supprimer).
   */
  const modelesDeBlocStore = new PgModelesDeBloc(pool);
  const menageDesModeles: DepsMenage = {
    lignes: modelesDeBlocStore,
    programmerOubli: (job, quand) => queue.enqueue(FILE_OUBLI_MODELE, job, { groupId: job.tenantId, startAfter: quand }),
  };
  /**
   * L'intégration Klaviyo (lot B) : UN câblage (`cablerSynchroKlaviyo`, le même que le worker), partagé par la carte de
   * Tools > Intégrations, le volet des filtres et les outils de Claude. Les magasins ENTIERS, leurs méthodes lisent `this`.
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
  const gestionShopify: DepsGestionShopify = {
    store: shopifyStore,
    verifier: (domaine, clientId, secret) => verifierBoutique(domaine, clientId, secret),
    // La MÊME lecture du modèle chez Meta que l'envoi qui le fera partir.
    lireModele: (tenant, nom, langue) => depsEnvois.lireModele(tenant, nom, langue),
    chiffrementPret,
    // L'import des clients (lot 3) : le MÊME import que celui d'une liste HubSpot, et les places comptées par le
    // magasin qui refusera, pour que l'annonce et le refus comptent pareil.
    jeton: (domaine, clientId, secret) => demanderJeton(domaine, clientId, secret),
    lireClients: (acces, plafond) => lireClientsAbonnes(acces, plafond),
    places: (tenant, numeros) => contactStore.placesContacts(tenant, numeros),
    importer: (input) => importContacts(input, { contacts: contactStore, userFields: fieldStore }),
    // Le branchement par la console : les webhooks de la boutique, abonnés par l'API avec le jeton de l'app.
    abonner: (acces) => abonnerWebhooks(acces),
    // Un modèle sur l'API, un texte sur un numéro relié par QR code (plan 2026-10-23, tâche 5).
    filiere: (tenant) => comptesApplication.filiereDe(tenant),
    chiffreVentes: lireChiffreVentes,
    // Les lignes et leurs scénarios (menu « Scénario », lot 5) : les magasins et l'exécuteur ENTIERS (leurs méthodes lisent
    // `this`) ; les templates, la MÊME liste que le catalogue (une minute de cache).
    lignes: {
      store: shopifyStore, workflows: workflowStore, parcours: workflowRuntime.executor, modeles: listerModeles, menage: menageDesModeles,
      // Le message standard (2026-11-20) : la porte du builder, `creerModeleDuBloc` avec ses magasins ENTIERS.
      creerModele: (tenant, e) => creerModeleDuBloc({ gestion: depsModeles, scenarios: workflowStore, lignes: modelesDeBlocStore, maintenant: () => new Date() }, tenant, e),
      filiere: (tenant) => comptesApplication.filiereDe(tenant),
      // La relance avec agent IA (2026-11-20) : l'agent choisi, lu dans la liste de l'espace (le magasin ENTIER).
      agents: agentStore,
    },
    // Le rattrapage des commandes passées (segments Shopify enrichis, lot 5 ; 24 mois en Pro, lot 7a) : l'aperçu et le lancement ici,
    // le job dans le worker, par le MÊME câblage (`cablerReprise`) ; les magasins ENTIERS, leurs méthodes lisent `this`. Le
    // pool tient la transaction d'une page, qui crée les fiches des acheteurs puis y rattache leurs commandes (lot 5b).
    reprise: cablerReprise({
      pool,
      reprises: new PgReprisesStore(pool),
      boutiques: shopifyStore,
      contacts: contactStore,
      enfiler: async (job, quand) => { await queue.enqueue(FILE_REPRISE, job, { groupId: job.tenantId, ...(quand ? { startAfter: quand } : {}) }); },
      // La fenêtre de 24 mois (lot 7a) : hors Free seulement.
      offre: async (t) => (await offres.offreDe(t)).offre,
    }),
    // La lecture des collections des produits achetés (segments Shopify enrichis, lot 6a) : la liste ici (volet Shopify des
    // filtres, `get_shopify_state`), qui enfile la lecture ; le job dans le worker, par le MÊME câblage (`cablerCollections`).
    collections: cablerCollections({
      magasin: new PgCollectionsStore(pool),
      boutiques: shopifyStore,
      enfiler: async (job, quand) => { await queue.enqueue(FILE_COLLECTIONS, job, { groupId: job.tenantId, ...(quand ? { startAfter: quand } : {}) }); },
    }),
    // La synchronisation des étiquettes des clients Shopify (segments Shopify enrichis, lot 6b) : la carte et l'outil
    // l'allument et la lancent ici ; le job et la relecture quotidienne dans le worker, par le MÊME câblage
    // (`cablerEtiquettes`). L'offre en cache court : la Free synchronise au plus une fois par 24 h.
    etiquettes: cablerEtiquettes({
      magasin: new PgEtiquettesStore(pool),
      boutiques: shopifyStore,
      offre: async (t) => (await offres.offreDe(t)).offre,
      enfiler: async (job, quand) => { await queue.enqueue(FILE_ETIQUETTES, job, { groupId: job.tenantId, ...(quand ? { startAfter: quand } : {}) }); },
    }),
  };
  const traitementShopify: DepsTraitementShopify = {
    store: shopifyStore,
    envoyer: (tenant, corps, compter, options) => lancerEnvoiPublic(depsEnvois, tenant, corps, undefined, compter, options),
    // Le premier bloc est un template : il ne part pas d'un numéro relié par QR code.
    filiere: (tenant) => comptesApplication.filiereDe(tenant),
    // Le premier bloc d'une ligne (lot 5 du menu « Scénario ») : les magasins passés ENTIERS (leurs méthodes lisent `this`).
    lectures: { workflows: workflowStore, indices: templateHintStore },
    // L'offre en cache court : le pont ne se pose qu'avec la fonction `scenarios`.
    offres,
    // L'exécuteur ENTIER : la fermeture d'un panier arrête son parcours, la relance laisse la place au panier le plus récent.
    parcours: workflowRuntime.executor,
    ficheParTelephone: async (tenant, e164) => (await contactStore.findByPhone(tenant, e164))?.id ?? null,
    // Le lien de suivi du dernier colis (agent IA, 2026-11-23) : le champ se déclare au premier lien de l'espace, puis
    // s'écrit par `ecrireChampsFiche`, qui n'émet aucun événement d'automation.
    ecrireLienDeSuivi: async (tenant, contactId, lien) => {
      await ensureFieldByKey(fieldStore, tenant, CHAMP_LIEN_SUIVI, 'Lien de suivi (Shopify)', 'url');
      await contactStore.ecrireChampsFiche(tenant, contactId, { poser: { [CHAMP_LIEN_SUIVI]: lien }, retirer: [] });
    },
    // Le chiffre d'affaires attribué (plan 2026-10-28) : le store partagé avec sa lecture.
    ventes: ventesStore,
    // Sa preuve par UTM, relue par le worker 30 minutes après la commande (tâche 6b).
    programmerPreuve: (job, quand) => queue.enqueue(FILE_PREUVE_UTM, job, { groupId: job.tenantId, startAfter: quand }),
    // La joignabilité des commandes (segments Shopify, lot 2b) : le store ENTIER, partagé avec la carte qui le lit.
    joignabilite: joignabiliteStore,
    /**
     * L'effacement de la purge du mini-CRM (même retrait chez l'agent de Meta, même suivi en fond), HORS limite du jour :
     * une demande d'effacement transmise par Shopify est une obligation légale, pas un geste qu'une offre limite.
     */
    effacerFiches: async (tenant, ids) => {
      const e = await effacerContacts(
        { contacts: contactStore, suppressionsDuJour: { consommer: async () => ({ ok: true }) }, listeDeLAgent, enVol: travauxEnVol },
        tenant, ids,
      );
      if (!e.ok) return;
      // La ligne du journal de l'espace (certificat d'effacement, 2026-12-09) : une demande transmise par Shopify, sans
      // membre de l'équipe pour la signer. Au mieux : la fiche est déjà effacée.
      for (const id of ids) {
        await tenter('effacement Shopify : trace ignorée', () => auditSink(
          tenant, { userId: null, email: null }, 'contact.purged', { kind: 'contact', id },
          { lot: ids.length, via: 'shopify_redact', effacement: e.bilan.effacement },
        ));
      }
      e.retirerChezMeta();
    },
    emails: emetteurEmails,
    pageOffre: `${config.APP_URL.trim().replace(/\/+$/, '')}/offre`,
    // Les étiquettes en direct (segments Shopify enrichis, lot 6d) : le magasin de la synchronisation des étiquettes.
    etiquettes: new PgEtiquettesStore(pool),
  };
  /**
   * Les commandes WooCommerce (intégration WooCommerce, lot 2) : le MÊME envoi, les mêmes lectures du premier bloc et les
   * mêmes ventes que Shopify ; leurs commandes dans les tables communes, par le magasin Shopify ENTIER.
   */
  const traitementWoo: DepsTraitementWoo = {
    store: wooStore, commandes: shopifyStore, ventes: ventesStore, joignabilite: joignabiliteStore, offres, emails: emetteurEmails,
    envoyer: traitementShopify.envoyer, filiere: traitementShopify.filiere, lectures: traitementShopify.lectures,
    ficheParTelephone: (tenant, e164) => traitementShopify.ficheParTelephone(tenant, e164), pageOffre: traitementShopify.pageOffre,
  };
  /** Les lignes WooCommerce : les magasins et l'exécuteur ENTIERS ; les templates, la même liste que le catalogue. */
  const lignesWoo: DepsLignesWoo = {
    store: wooStore, workflows: workflowStore, parcours: workflowRuntime.executor, modeles: listerModeles, menage: menageDesModeles,
    creerModele: (tenant, e) => creerModeleDuBloc({ gestion: depsModeles, scenarios: workflowStore, lignes: modelesDeBlocStore, maintenant: () => new Date() }, tenant, e),
    filiere: (tenant) => comptesApplication.filiereDe(tenant),
  };
  /** La relance des paniers abandonnés (lot 2), par le MÊME envoi que les messages de commande. */
  const relancePaniers: DepsRelance = {
    store: shopifyStore, envoyer: traitementShopify.envoyer, emails: emetteurEmails, pageOffre: traitementShopify.pageOffre,
    filiere: traitementShopify.filiere, lectures: traitementShopify.lectures, offres, parcours: workflowRuntime.executor,
  };
  let relancePaniersEnCours = false;
  /**
   * Le circuit des lignes HubSpot d'étape et de rendez-vous (menu « Scénario », lot 6b) : le MÊME envoi public que Shopify
   * (options transmises), le premier bloc lu par les magasins ENTIERS, et le plafond par ligne sur les tirs des automations
   * (le magasin entier : ses méthodes lisent `this.pool`). La route d'étape et le balayage des rendez-vous le partagent.
   */
  const circuitHubspot: DepsCircuitHubspot = {
    envoyer: (tenant, corps, compter, options) => lancerEnvoiPublic(depsEnvois, tenant, corps, undefined, compter, options),
    filiere: (tenant) => comptesApplication.filiereDe(tenant),
    lectures: { workflows: workflowStore, indices: templateHintStore },
    offres,
    tirs: automationStore,
    plafondParHeure: config.AUTOMATION_MAX_FIRES_PER_HOUR,
  };
  /**
   * Le balayage des rendez-vous HubSpot (lot 6b, tâche 2) : les lignes et les automations ENTIÈRES, les interrupteurs, l'offre
   * et le fuseau relus à chaque passage, le même circuit que la route d'étape et la tolérance du déclencheur de date.
   */
  const rendezVousHubspot: DepsRendezVous = {
    lignes: lignesHubspot,
    declencheurs: automationStore,
    automationsBranchees: async (t) => (await settingsStore.lireChoixHubspot(t)).automations,
    fonctions: async (t) => (await offres.offreDe(t)).droits.fonctions,
    timeZone: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
    servir: (t, e) => servirLigneHubspot(circuitHubspot, t, e),
    toleranceMinutes: config.AUTOMATION_DATE_TOLERANCE_MINUTES,
  };
  let rendezVousHubspotEnCours = false;
  /**
   * La relecture de sûreté des boutiques WooCommerce (lot 2, tâche 6) : dans l'API, là où vit l'envoi public, toutes les
   * 15 minutes, une copie à la fois (verrou consultatif) ; les appels à la boutique par `fetchPublic`.
   */
  const relectureWoo: DepsRelectureWoo = {
    store: wooStore,
    commandesModifiees: (adresse, cles, depuis, page) => commandesModifiees(adresse, cles, depuis, page),
    webhooks: {
      listerNosWebhooks: (adresse, cles, url) => listerNosWebhooks(adresse, cles, url),
      creerWebhook: (adresse, cles, w) => creerWebhookWoo(adresse, cles, w),
      reactiverWebhook: (adresse, cles, id) => reactiverWebhookWoo(adresse, cles, id),
      nomDuProduit: adresses.nomDuProduit,
    },
    traiter: (b, c, maintenant) => traiterCommandeWoo(traitementWoo, b, c, maintenant),
    emails: emetteurEmails,
    baseApi: adresses.racinePublique,
    pageIntegrations: `${config.APP_URL.trim().replace(/\/+$/, '')}/integrations`,
  };
  let relectureWooEnCours = false;
  let toursRelectureWoo = 0;

  /**
   * Le statut d'un template relu chez Meta, hors de tout cache : le filet des templates de bloc (lot 3) le lit. Un template
   * que Meta ne connaît plus rend `inconnu` (il se tranche refusé) ; toute autre panne, null (on réessaie).
   */
  const statutModeleChezMeta = async (tenant: string, modele: string, langue: string) => {
    const r = await statutsDuModele({ modeles: depsModeles }, tenant, modele, langue);
    if ('refus' in r) return r.refus.code === 'template_not_found' ? 'inconnu' as const : null;
    const s = r.languages[0];
    return s ? { statut: s.status, raison: s.rejectedReason } : null;
  };
  let toursFiletAttentes = 0;

  /**
   * Les templates écrits depuis un bloc du constructeur et la publication programmée (menu « Scénario », lot 3) : la même
   * relecture de statut chez Meta que le filet Shopify (hors de tout cache), les e-mails aux administrateurs, et un filet
   * qui tourne au même tour que celui de Shopify.
   */
  const publicationDesScenarios: DepsPublication = {
    lignes: modelesDeBlocStore,
    scenarios: workflowStore,
    statutModele: statutModeleChezMeta,
    emails: emetteurEmails,
    audit: auditSink,
    lienScenario: (id) => `${config.APP_URL.trim().replace(/\/+$/, '')}/workflows?open=${id}`,
    menage: menageDesModeles,
  };
  const modelesDeBloc: ModelesDeBlocDep = {
    creation: { gestion: depsModeles, scenarios: workflowStore, lignes: modelesDeBlocStore, maintenant: () => new Date() },
    publication: publicationDesScenarios,
  };

  let filetModelesDeBlocEnCours = false;

  /**
   * La correction du suivi après séance (CSM virtuel, lot 6, livraison 6.2) : dans l'API, là où vivent `gatewayAide` et le
   * câblage MCP. Chaque copie balaie ; la réclamation en base (une mise à jour conditionnelle, un index unique par espace)
   * empêche deux corrections du même constat ou du même espace, et cette garde, deux passes qui se chevauchent ici.
   * L'offre se lit par la MÊME source que l'étape d'offre de la route du CSM (`assistants`).
   */
  const correctionsSuivi = new PgCorrectionsSuivi(pool);
  let correctionSuiviEnCours = false;
  /**
   * L'e-mail du suivi (6.3), à la conclusion de chaque constat : la décision pure et ses lectures (`src/csm/suivi/email.ts`),
   * puis l'émetteur des e-mails du produit, qui réserve l'occasion (`csm_suivi:<constat>`). Les magasins passent entiers :
   * leurs méthodes lisent `this`. Les pages : celles des autres e-mails, sur la base des liens d'e-mail (`APP_URL`).
   */
  const consoleDuSuivi = config.APP_URL.trim().replace(/\/+$/, '');
  const prevenirDuSuivi = creerPrevenirDuSuivi({
    magasin: correctionsSuivi,
    misesEnLigne: new PgMisesEnLigne(pool),
    identites: emailsProduit,
    emails: emetteurEmails,
    adresses: { appUrl: config.APP_URL, pageCredit: `${consoleDuSuivi}/parametres/credit`, pageAccueil: `${consoleDuSuivi}/accueil` },
  });
  const depsCorrection = (outils: ExecuteurOutilsCsm, csm: Omit<CsmRouteDeps, 'outils' | 'agence'>): DepsCorrection => {
    // Ni la séance en base ni la politique de la console : le suivi pose les siennes.
    const { seances: _seances, politique: _politique, ...pas } = csm;
    return {
      magasin: correctionsSuivi,
      pas,
      outils,
      assistantsOuverts: async (t) => (await offres.offreDe(t)).droits.fonctions.has('assistants'),
      dureeMs: config.CSM_SUIVI_DUREE_MINUTES * 60_000,
      prevenir: prevenirDuSuivi,
    };
  };

  /**
   * Les campagnes : la route de la console ET les outils de campagne de l'assistant (`prepare_campaign`,
   * `launch_campaign`) lisent ce MÊME objet. Un second câblage dériverait, et l'assistant préparerait ou lancerait
   * avec d'autres garde-fous (plafond de destinataires, modèles du mois, groupe de l'espace).
   */
  const depsCampagnes = {
    audit: auditSink,
    repo,
    queue,
    drafts: campaignDraftStore,
    // Les modèles du mois (lot 6) : une campagne qui ne tient pas dans ce qu'il reste est refusée au lancement.
    modelesDuLancement: creerModelesDuLancement(quotaModeles, (campagne, tenant) => repo.modelesEnAttente(campagne, tenant)),
    // Le Crédit WhatsApp (tâche 6) : une campagne d'un espace sur la ligne qui manquerait de crédit est refusée au lancement.
    creditDuLancement: estimerCreditCampagne,
    // L'offre (lot 6, B2a) : hors `scenarios`, une campagne ou un étage à scénario est refusé à la création.
    offres,
    // Palier d'envoi du numéro, pour avertir avant un lancement plus gros que ce que Meta laissera passer
    // en 24 h. Lecture du relevé déjà persisté, aucun appel Graph sur ce chemin.
    getMessagingLimitTier: async (tenant) => (await phoneStatusStore.getPhoneNumber(tenant))?.messagingLimitTier ?? null,
    // La même résolution de cible que les actions en masse du mini-CRM : par l'intention, pas par une liste
    // d'identifiants qui ne tiendrait pas dans le corps de la requête.
    contacts: contactStore,
    // Le plafond de taille sur le chemin « tous les contacts », borné à `limite` : il fige son jeu
    // d'identifiants. `{ filters: {} }` sélectionne l'espace entier, et les contacts bloqués sont écartés au
    // chargement (`listContactsForBuildByIds`).
    identifiantsDeTousLesContacts: (tenant: string, limite: number) => contactStore.contactIdsForTarget(tenant, { filters: {} }, limite),
    plafondDestinataires: config.CAMPAIGN_MAX_RECIPIENTS,
    // 🔴 Garde d'isolation du canal RCS, symétrique de celle du numéro Meta : le partenaire RBM est global,
    // donc c'est ce contrôle qui empêche un tenant de créer une campagne sous la marque d'un autre.
    rcs: workflowRuntime.rcsStack.agents,
    // Garde d'un étage e-mail de la chaîne : `getById` est scopée tenant ET écarte les modèles supprimés
    // (suppression douce), donc elle rend null dans les deux cas où la clé étrangère aurait rendu une 5xx.
    emailTemplateBelongsToTenant: async (id, tenant) => (await emailTemplates.getById(tenant, id)) !== null,
    // Campagne au fil de l'eau : le webhook doit appartenir à l'espace et être actif. Même garde que pour le
    // numéro Meta et l'agent RCS, sur la troisième porte d'entrée des destinataires.
    webhookUsableByTenant: (id, tenant) => webhookStore.usableByTenant(tenant, id),
    // Les trois rayons (Julien, 2026-11-26, exception à la décision 1 du menu « Scénario ») : une campagne lance aussi un
    // scénario Shopify ou HubSpot, comme `POLITIQUE_DE_LANCEMENT.campagne_scenario`. `getById` est scopée à l'espace.
    getWorkflowGraph: async (wfId, tenant) => (await workflowStore.getById(wfId, tenant))?.graph ?? null,
    // L'agent qu'un étage désigne comme répondeur (0263) : le magasin lui-même, dont `byId` est scopée à l'espace. Pas de
    // flèche : l'ordre (espace, agent) est celui du magasin, et une méthode détachée perdrait son `this`.
    agents: agentStore,
    defaultRatePerMinute: config.CAMPAIGN_DEFAULT_RATE_PER_MINUTE,
    // Borne sûre pour l'estimation de durée : ces deux routes enfilent sans savoir le canal, et une
    // estimation trop optimiste fait expirer le job en plein envoi (pg-boss le rejoue, le débit double).
    plafondLePlusBas: plafondLePlusBas(config),
  } satisfies CampaignRouteDeps;

  /**
   * Les dépendances coûteuses de l'ouverture Inbox restent optionnelles, mais leur absence est enfermée dans la
   * conversation ouverte : les routes n'ont plus à recâbler séparément contexte, fil, média et transcription.
   */
  const transcrireMessageInbox = config.AI_GATEWAY_API_KEY && config.TRANSCRIPTION_MODELE
    ? (tenant: string, messageId: string, conversationId?: string, cible?: LangueConsole | null) => transcrireMessage({
      messages: inboxStore,
      // La traduction d'un vocal est sur le crédit du client, comme sa transcription depuis le lot 6.
      ...(traducteur ? {
        traducteur,
        rangerTraduction: (t, m2, texte, langue) => traductionStore.ranger(t, null, [{ messageId: m2, texte, langue }]),
      } : {}),
      media: mediasRecus,
      // Le transport du modèle (120 s), pas le transport général (30 s) : un fichier de 2 Mo part en base64.
      transport: new FetchTransport(HTTP_TIMEOUT_MODELE_MS),
      cle: config.AI_GATEWAY_API_KEY,
      modele: config.TRANSCRIPTION_MODELE,
      tailleMaxOctets: config.TRANSCRIPTION_TAILLE_MAX_KO * 1024,
      facturation: {
        acces: (t) => accesCreditIa.acces(t),
        commissionPour: commissionDeLEspace,
        tauxEurParDollar: config.EUR_PER_USD,
        debiter: async (t, montant, note) => { await credits.debiter(t, montant, { note }); },
      },
    }, tenant, messageId, conversationId, cible)
    : undefined;
  const traduireFilInbox = traducteur
    ? (tenant: string, conversationId: string, messages: ConversationMessage[], cible: LangueConsole) => traduireFil({
      traducteur,
      traductions: traductionStore,
      // Une écriture d'appoint qui échoue ne prive personne de sa lecture, mais ferait repayer au prochain tour.
      onErreur: (err, quoi) => { journaliser('error', 'traduction_ecriture_impossible', { err, quoi, tenantId: tenant }); },
    }, { tenantId: tenant, conversationId, messages, cible })
    : undefined;
  const ouvrirConversationInbox = creerOuvertureConversationInbox({
    conversations: inboxStore,
    visiteurs: new PgLectureDuSite(pool),
    lireMediaMessage,
    ...(transcrireMessageInbox ? { transcrireMessage: transcrireMessageInbox } : {}),
    ...(traduireFilInbox ? { traduireFil: traduireFilInbox } : {}),
  });

  /**
   * L'envoi d'un modèle par une PERSONNE (`envoyerModeleDansLeFil`), branché une fois pour ses deux appelants : l'Inbox
   * (`POST .../send-template`) et la carte HubSpot (sous-lot « relancer »). Une garde qui change ici change pour les deux.
   * `satisfies` porte le contrôle des clés en trop, qui ne traverse pas le spread de l'Inbox.
   */
  const envoiModeleOperateur = {
    // Avec les suffixes des boutons tracés (`src/inbox/envoi-modele.ts`) : sans eux, un template à lien tracé
    // partait sans son `{{1}}` et Meta le refusait (131008).
    sendTemplateMessage: creerEnvoiModeleInbox({
      client: (tenant, phoneNumberId) => metaFactory.clientForTenant(tenant, phoneNumberId), // token par tenant, repli global
      trackedLinks: trackedLinkStore,
      // Le visuel d'en-tête du modèle, lu par la lecture partagée et re-téléversé (invariant 9) : la même préparation que
      // le bloc de scénario. La carte HubSpot passe déjà le sien (`headerMediaId`), préparé et borné par sa route.
      mediaDuModele: async (tenant, name, language) => {
        const url = (await workflowRuntime.templateVarInfo(tenant, name, language))?.headerMediaUrl;
        return url ? workflowRuntime.prepareHeaderMedia(tenant, url) : null;
      },
      // 🔴 Un en-tête DOCUMENT propre à chaque destinataire (tiré de la fiche, plan du 2026-11-12, ou donné par l'API,
      // plan du 2026-12-18) : l'envoi à la main n'a pas ce document, il refuse plutôt que d'envoyer le fichier d'exemple.
      enteteParDestinataire: async (tenant, name, language) => enteteParDestinataire(await templateHintStore.get(tenant, name, language)),
    }),
    /**
     * 🔴 La garde d'opt-out de l'envoi de modèle depuis l'Inbox, en deux morceaux : le statut du contact
     * (`estDesabonne`, branché par `depsRepondre`) et la catégorie réelle du modèle. Le `templateCategory` du
     * corps vient du navigateur et ne sert qu'aux statistiques et au choix de l'envoi : s'en servir laisserait n'importe qui se
     * déclarer « utility ». `templateVarInfo` est la lecture du worker, avec son cache court.
     */
    categorieDuModele: async (tenant: string, name: string, language: string) => {
      const cat = (await workflowRuntime.templateVarInfo(tenant, name, language))?.category;
      return cat === 'utility' ? 'utility' : cat === 'marketing' ? 'marketing' : null;
    },
    affichageDuModele: async (tenant: string, name: string, language: string) =>
      affichageDansLaLangue(await workflowRuntime.templateVarInfo(tenant, name, language), language),
    /**
     * Cartes d'un template carousel, relues chez Meta et visuels re-téléversés pour l'envoi. `null` si le
     * template n'est pas un carousel : l'envoi classique reste inchangé.
     */
    prepareCarousel: async (tenant: string, name: string, language: string) => {
      // Même lecture que le worker (`templateVarInfo` de la fabrique partagée : nom+langue, repli sur le nom
      // seul, cache court).
      const lu = (await workflowRuntime.templateVarInfo(tenant, name, language))?.carousel;
      if (!lu) return null;
      const cards = await workflowRuntime.prepareCarouselMedia(tenant, lu.cards);
      const refus = carouselSendBlocker(cards);
      return refus === null ? { cards } : { refus: `Carousel non envoyable : ${refus}` };
    },
  } satisfies Pick<DepsEnvoiModeleDansLeFil, 'sendTemplateMessage' | 'categorieDuModele' | 'affichageDuModele' | 'prepareCarousel'>;

  // Cycle de publication Channels Me : les routes HTTP ne portent plus les gardes, l'ordre des écritures ni le
  // rattrapage. Les stores restent passés comme objets entiers : aucune méthode de classe n'est détachée de `this`.
  const depsPublicationChannelsMe = {
    connexions: channelsMeConnections,
    client: channelsMeClient,
    liens: channelsMeLinks,
    posts: channelsMePosts,
    automations: automationStore,
    // La comparaison est la même que pour les widgets : inclusion dans les deux sens après normalisation.
    phraseEnConflit: conflitDansLEspace({
      phrasesDesLiens: (tenant) => channelsMeLinks.phrasesDesLiens(tenant),
      phrasesDesWidgets: (tenant) => widgetStore.phrasesDesWidgets(tenant),
    }),
    scenarioEtat: async (tenant, wfId) => etatDuScenario(await workflowStore.getById(wfId, tenant)),
    getDisplayPhoneNumber: async (tenant) =>
      (await phoneStatusStore.getPhoneNumber(tenant))?.displayPhoneNumber ?? null,
  } satisfies PublicationChannelsMeDeps;
  const publicationChannelsMe = creerPublicationChannelsMe(depsPublicationChannelsMe);
  /**
   * Chaîne WhatsApp (Channels Me) : le MÊME objet pour les routes du menu Chaîne, les outils de Claude et le geste
   * « Publier sur la chaîne » de la page du oui (lot 7 du CSM, livraison 7.11). Le limiteur de la demande d'activation en
   * fait partie : un seul plafond, la route et l'outil compris.
   */
  const depsChannelsMe: ChannelsMeRouteDeps = {
    connexions: channelsMeConnections,
    client: channelsMeClient,
    liens: channelsMeLinks,
    posts: channelsMePosts,
    publication: publicationChannelsMe,
    getDisplayPhoneNumber: (tenant) => depsPublicationChannelsMe.getDisplayPhoneNumber(tenant),
    // Notification best-effort : `sendTelegram` ne lève jamais et est un no-op sans Telegram. Le jeton d'un
    // lien n'apparaît nulle part dans ce message.
    demanderActivation: async ({ tenantId, userId, message }) => {
      await sendTelegram(`[engage-me] demande d’activation Channels Me\nespace ${tenantId}\nutilisateur ${userId ?? 'inconnu'}\n${message.slice(0, 500)}`);
    },
    limiteurActivation: new RateLimiter(3, 60_000),
  };

  // Le courriel des formulaires de la vitrine à l'équipe : même envoi et même destinataire que le support. Le formulaire
  // de contact l'emploie, et le livre blanc en secours, quand HubSpot n'a pas reçu le prospect.
  const courrielVitrine: ContactVitrineDeps = {
    enabled: envoisResend !== null && !!config.SUPPORT_TO,
    envoyer: async ({ sujet, texte, repondreA }) => {
      if (envoisResend === null) throw new Error('Resend non configuré');
      await envoisResend.support({
        to: config.SUPPORT_TO,
        subject: sujet,
        text: texte,
        replyTo: repondreA,
      });
    },
  };

  /**
   * La suppression de contacts en masse depuis Claude (2026-10-26) : la sélection du magasin, et l'effacement de la purge
   * de la console (la MÊME limite du jour, levée au-delà de la limite de contacts, le MÊME retrait chez l'agent de Meta).
   */
  const depsSuppression: DepsSuppressionMcp = {
    selection: (tenant, cible, limite) => contactStore.selectionAEffacer(tenant, cible, limite),
    effacement: { contacts: contactStore, suppressionsDuJour: quotaSuppressions, listeDeLAgent, enVol: travauxEnVol },
  };

  /**
   * Le oui de mise en ligne (lot 1 du CSM virtuel, B2) et les versions de scénario (B3), pour leurs DEUX portes : la page
   * de la console (le clic d'un admin) et les outils MCP (la proposition, sa lecture, les versions). La publication y
   * passe par les MÊMES dépendances que « Publier » de la console, le répondeur par le MÊME réglage que l'Accueil, et les
   * envois au oui (B8) par le MÊME câblage que les campagnes et la suppression de la console, et pour un envoi à une
   * personne par le MÊME cycle que `POST /v1/sends`, sans compteur : un envoi parti sur le clic est un envoi de la
   * console, hors du quota du jour de l'API. Les magasins ENTIERS : leurs méthodes lisent `this`.
   */
  /** Les appels de connecteur de l'espace, la MÊME liste pour l'écran des paramètres et le oui de `set_optout_push`. */
  const listerRequetesConnecteur = async (tenant: string): Promise<Array<{ id: string; label: string }>> =>
    (await agentRequetes.lister(tenant)).map((r) => ({ id: r.id, label: r.label }));
  /**
   * Les gestes payants de la page Offre et ses lectures chez Stripe : les MÊMES fonctions pour la console
   * (`offrePaiement`), pour le oui de Claude et pour `get_billing` (B10, livraison 6a). Le `satisfies` est posé ICI, sur
   * l'objet étalé : le contrôle des propriétés en trop ne traverse pas un spread.
   */
  const offreDeLaConsole = {
    // Les utilisateurs en plus du Pro (livraison 7).
    sieges: (tenant, demande, payeur) => changerSieges(siegesDeLaConsole, tenant, demande, payeur),
    // Les packs de 1 000 contacts du Pro (2026-11-24) et du Business (2026-11-26, son abonnement à part). Le Business se lit
    // SANS cache : un espace qui vient de passer en Business ne doit pas prendre le chemin du Pro, qui le refuserait.
    packsContacts: (tenant, demande, payeur) => changerPacksContactsDeLOffre({
      pro: packsContactsDeLaConsole,
      business: packsBusinessDeLaConsole,
      businessDe: async (t) => (await offresSansCache.offreDe(t)).business ?? null,
    }, tenant, demande, payeur),
    // Résilier le Pro, annuler la résiliation, et les factures de l'espace (2026-10-26).
    // Résilier SANS descente (lot 1b) : un client qui a programmé la descente puis choisit de partir ne doit pas se voir
    // créer un Solo à la fin. Annuler la résiliation retire aussi la descente (le magasin l'efface avec la fin prévue).
    resiliation: async (tenant, resilier, payeur) => {
      const r = await changerResiliationPro(gestionProDeLaConsole, tenant, resilier, payeur);
      if (r.ok && resilier) await abonnementsOffre.noterDescenteSolo(tenant, false);
      return r;
    },
    // Démarrer la formule Pro avant la fin de l'essai (révision du Crédit WhatsApp, 2026-11-04).
    demarrerPro: (tenant, payeur) => demarrerProMaintenant(demarrageProDeLaConsole, tenant, payeur),
    factures: (tenant, payeur) => facturesDeLEspace(gestionProDeLaConsole, tenant, payeur),
    tarif: (tenant, payeur) => tarifDuPro(gestionProDeLaConsole, tenant, payeur),
  } satisfies Pick<OffrePaiementRouteDeps, 'sieges' | 'packsContacts' | 'resiliation' | 'demarrerPro' | 'factures' | 'tarif'>;

  /**
   * L'écran Formulaires (lot 1 du CSM virtuel, B10, livraison 7c) : UN câblage pour ses routes, les outils de Claude et le
   * oui de mise en ligne, le dépôt passé entier (ses méthodes lisent `this`).
   */
  const depsFormulaires = {
    meta: metaFactory, // token par tenant, repli global
    repo,
    flows: flowStore,
    persistance: new PgPersistanceFormulaire(pool),
    champs: fieldStore,
    insertExternalFlow: (tenant, f) => flowStore.insertExternal({ ...f, tenantId: tenant }),
    // Supprimer un formulaire qu'un message interactif de l'agent de Meta ouvre encore est refusé (lot messages interactifs).
    messagesInteractifsDuFormulaire: (tenant, flowId) => messagesInteractifsDuFormulaire(
      { numero: (x) => repo.getTenantPhoneNumberId(x), client: (x) => metaFactory.mbaClientForTenant(x) }, tenant, flowId),
    chatDuSite: (tenant) => espacesDuChat.has(tenant),
  } satisfies DepsFormulairesMcp;

  /**
   * L'écran Automation (lot 1 du CSM virtuel, B10, livraison 7d) : UN câblage pour ses routes, les outils de Claude et le
   * oui de mise en ligne, le dépôt passé entier (ses méthodes lisent `this`).
   */
  const depsAutomations = {
    automations: automationStore,
    // 🔴 Un tenant ne peut cibler que ses propres scénarios (même garde que la campagne workflow).
    // Lecture par identifiant (tous rayons), puis comparaison : un scénario d'un autre rayon se refuse comme un inconnu.
    scenarioDuRayon: async (wfId, tenant, rayon) => (await workflowStore.getById(wfId, tenant))?.rayon === rayon,
    graphesPublies: (t, ids) => workflowStore.graphesPublies(t, ids),
    // Le menu du déclencheur « action de l'agent IA » (plan du 2026-10-13).
    actionsDeLEspace: (tenant) => new PgActionsAgent(pool).listerDeLEspace(tenant),
    champsDeLEspace: (tenant) => fieldStore.list(tenant),
    // Les déclencheurs nés d'une analyse sont à l'Entreprise seule, même si le Business analyse (spec Business, lot 2).
    analyseOuverte: async (tenant) => (await offres.offreDe(tenant)).droits.fonctions.has('analyse_avancee'),
    // Les trois déclencheurs Calendly, seulement là où un compte est branché (plan du 2026-12-04). Le magasin entier.
    calendlyBranche: (tenant) => calendlyStore.espaceABranchement(tenant),
    // La relance Calendly (spec du 2026-12-06) : le bloc d'invitation, dans le publié ou le brouillon d'un scénario du Builder
    // de l'espace (celui que la console et la page du oui savent nommer).
    blocDInvitation: async (tenant, wfId, nodeId) => {
      const wf = await workflowStore.getById(wfId, tenant);
      return blocDansLeScenario(wf?.rayon === 'general' ? wf : null, nodeId);
    },
  } satisfies AutomationRouteDeps;

  /**
   * L'éditeur de scénario (lot 1 du CSM virtuel, B10, livraison 7e-1) : UN câblage pour ses routes et les outils de
   * Claude, le dépôt passé entier (ses méthodes lisent `this`).
   */
  const depsEditeurScenarios = {
    scenarios: workflowStore,
    tenantCode: (tenant) => resolveTenantCode(pool, tenant),
    audit: auditSink,
    // La garde du 409 : une publicité vivante retient son scénario. Requise par le type : un câblage qui
    // l'oublierait laisserait supprimer le scénario d'une pub qui diffuse, en silence.
    publicites,
    // Déclare les tags des blocs « ajout de tag » dans le référentiel (Contenus > Tags) à la sauvegarde.
    declareTags: async (tenant, tags) => { for (const t of tags) await tagStore.create(tenant, t); },
    // Le numéro affiché, pour construire le lien wa.me du lien de test.
    getDisplayPhoneNumber: async (tenant) => (await phoneStatusStore.getPhoneNumber(tenant))?.displayPhoneNumber ?? null,
    // Écrire un template depuis un bloc, et la publication programmée pendant sa validation (lot 3).
    modelesDeBloc,
  } satisfies WorkflowRouteDeps;

  /**
   * La médiathèque (visuels RCS et fichiers du bloc « message rapide »), pour ses DEUX portes : l'écran Paramètres > Médias
   * et les outils de Claude (B10, livraison 7e-2). Le téléversement rend directement l'URL publique : l'opérateur télécom
   * va chercher l'image lui-même. Le quota est celui de l'offre de l'espace (spec médias).
   */
  const depsMediatheque = {
    medias: rcsMediaStore,
    create: async (tenant, input) => {
      const quota = (await offres.offreDe(tenant)).droits.limites.stockageOctets;
      const { media, existant } = await rcsMediaStore.deposer(tenant, { ...input, code: newMediaCode() }, quota);
      return { media, existant, url: urlFichier(await adresses.racine(tenant), media.code, media.mime) };
    },
    lister: async (tenant) => {
      const [fichiers, occupation, offre, racine] = await Promise.all([
        rcsMediaStore.lister(tenant), rcsMediaStore.occupation(tenant), offres.offreDe(tenant), adresses.racine(tenant),
      ]);
      return {
        fichiers: fichiers.map((f) => ({ ...f, url: urlFichier(racine, f.code, f.mime) })),
        occupation,
        quota: offre.droits.limites.stockageOctets,
      };
    },
    supprimer: (tenant, code) => rcsMediaStore.supprimer(tenant, code),
    lire: (tenant, code) => rcsMediaStore.lireDeLEspace(tenant, code),
  } satisfies RcsMediaRouteDeps;

  /**
   * Les statistiques de la console (lot 1 du CSM virtuel, B10, livraison 7f-1) : UN câblage pour ses routes et les outils de
   * chiffres de Claude (`chiffres.route`), les dépôts passés entiers (leurs méthodes lisent `this`).
   */
  const depsStatistiques = {
    stats: statsStore,
    conversationStats: conversationStatsStore,
    // Les lectures de coût : `src/stats/chiffrage.ts`. `margeTemplate` ne lit pas l'espace (une seule grille
    // pour tous), le contrat de la route le garde.
    margeTemplate: chiffrage.margeTemplate,
    getPricing: chiffrage.getPricing,
    getCostSeries: chiffrage.getCostSeries,
    getCoutParCampagne: chiffrage.getCoutParCampagne,
    // Les publicités Click-to-WhatsApp, à côté des campagnes push : la devise est celle du compte publicitaire.
    getCoutParPub: async (tenant, range, o) => {
      const [lignes, connexion] = await Promise.all([publicites.coutParPub(tenant, range, o), connexionsPub.lire(tenant)]);
      return { currency: connexion?.devise ?? null, lignes };
    },
    getCoutMessages: chiffrage.getCoutMessages,
    getCoutIa: chiffrage.getCoutIa,
    getDetailCoutCampagne: chiffrage.getDetailCoutCampagne,
    getWorkflowNodeCounts: chiffrage.getWorkflowNodeCounts,
    // Quantitatif > Performance : les demandes de la base, les durées en heures d'ouverture de L'ESPACE (ses
    // réglages, défauts du serveur compris, ceux que l'écran Paramètres lui montre).
    getPerformance: (tenant, range) => lirePerformance(
      { demandes: (t, r) => performanceStore.lire(t, r), reglages: (t) => settingsStore.horairesEffectifs(t) },
      tenant, range,
    ),
    // Quantitatif > Team performance : les mêmes demandes, découpées par personne affectée, aux mêmes horaires.
    getEquipe: (tenant, range) => lireEquipe(
      { prises: (t, r) => equipeStore.lire(t, r), reglages: (t) => settingsStore.horairesEffectifs(t) },
      tenant, range,
    ),
    // Quantitatif > Shopify : la lecture partagée avec l'outil MCP et la page Shopify (plan 2026-10-30).
    getVentes: lireChiffreVentes,
    getRoiVentes: lireRoiVentes,
    getJoignabilite: (tenant, range) => joignabiliteStore.lire(tenant, range),
    // Le même journal que l'écran d'exploitation (`/parametres`), avec le code et la plage en filtre : deux
    // requêtes sur des populations voisines feraient se contredire deux écrans de même titre.
    getErrorContacts: (tenant, range, code, filter) => erreursLivraison.lister(tenant, {
      code,
      from: range.from,
      to: range.to,
      ...filter,
      // Les seules campagnes : le compteur cliqué (`getErrorBreakdown`) ne compte qu'elles. Sans ce filtre,
      // un « 12 » ouvrirait aussi les messages libres du même code.
      campagnesSeulement: true,
      // Une ligne de plus que le plafond : c'est ainsi que la route sait qu'elle tronque, et le dit.
      limit: PLAFOND_CONTACTS_ERREUR + 1,
    }),
  } satisfies StatsRouteDeps;

  /**
   * Les pages de la console (`CORS_ORIGINS` et `APP_URL`) : la même liste que les rapports CSP. Seule base d'une adresse de
   * retour de Google (Google Sheets, boîtes Gmail).
   */
  const originesConsole: readonly string[] = [...new Set([
    ...config.CORS_ORIGINS.split(',').map((o) => o.trim()).filter((o) => o !== ''),
    ...(URL.canParse(config.APP_URL) ? [new URL(config.APP_URL).origin] : []),
  ])];
  /**
   * Les boîtes Gmail de Tools > SMTP email (plan 2026-12-06-gmail-smtp-email.md) : la révocation chez Google retire à
   * l'application TOUS les droits du compte, donc elle n'a lieu que si plus rien ne s'en sert (une boîte Gmail ou une connexion
   * Google Sheets, tous espaces). Des fonctions, pas des valeurs : le client OAuth et le magasin de Sheets se construisent plus
   * bas, et ne sont lus qu'à l'appel.
   */
  const revocationGmail: RevocationGmail = {
    revoquer: (jeton) => revoquerGoogle(oauthGoogle, jeton),
    usages: async (email) => (await emailAccounts.boitesGmailDuCompte(email)) + (await googleConnexions.connexionsDuCompte(email)),
  };
  /** Les relances des invités sans RDV : la page du oui les compte (lot C), la lecture de Claude les résume (lot A). */
  const relancesCalendly = new PgRelancesCalendlyStore(pool);
  const misesEnLigne: DepsMisesEnLigne = {
    store: new PgMisesEnLigne(pool),
    scenarios: workflowStore,
    versions: new PgVersionsScenario(pool),
    publication: publicationDesScenarios,
    repondeur: repondeurDeLaConsole,
    envois: {
      campagnes: depsCampagnes,
      // Les heures de l'espace, lues comme le moteur les lit (B10, relecture de la 9b) : le MÊME store, passé entier (sa
      // méthode lit `this`).
      horaires: settingsStore,
      // Le consentement en masse (B10, livraison 7g-4) : le MÊME dépôt que l'action en masse de la liste des contacts, passé
      // entier (ses méthodes lisent `this`).
      consentement: contactStore,
      individuels: {
        // Le PDF d'un envoi de Claude (lot C du plan du 2026-12-18) : recopié à la préparation, il voyage par son code. Les
        // deux options sont TRANSMISES (une flèche qui les oublierait compilerait), tenu par `tests/lib-adresse-privee.test.ts`.
        jugerCible: (tenant, corps, options) => jugerCible(depsEnvois, tenant, corps, options),
        envoyer: (tenant, corps, options) => lancerEnvoiPublic(depsEnvois, tenant, corps, undefined, async () => true,
          options.documentRecopie === null ? {} : { documentRecopie: options.documentRecopie }),
        // La MÊME recopie et les MÊMES places que `POST /v1/sends` (le téléchargement gardé de production).
        documents: { recopie: recopieDocuments, places: placesDeTelechargement },
        contacts: contactStore,
        scenarios: workflowStore,
      },
      // La poussée des désabonnements (B10, livraison 1c) : la MÊME liste d'appels et le MÊME réglage que l'écran des
      // paramètres (`listerRequetesConnecteur`, `setOptoutRequestId`).
      pousseeOptout: {
        lister: listerRequetesConnecteur,
        actuelle: async (tenant) => (await settingsStore.get(tenant)).optoutRequestId,
        choisir: (tenant, requestId) => settingsStore.setOptoutRequestId(tenant, requestId),
      },
      // L'effacement des messages d'une conversation (B10, livraison 2b) : le MÊME dépôt que le bouton « Effacer le
      // contenu » de l'Inbox, passé entier (ses méthodes lisent `this`).
      effacementMessages: inboxStore,
      // La suppression d'un agent IA (B10, livraison 3b) : le MÊME dépôt que le bouton de sa page, passé entier, et le
      // répondeur de l'espace, que le récapitulatif nomme.
      suppressionAgent: { agents: agentStore, reglages: settingsStore },
      // Les gestes payants de l'offre (B10, livraison 6a) : les MÊMES fonctions que la page Offre et l'onglet de la ligne de
      // crédit, et la vue de l'offre que lit `get_plan`, d'où viennent les quantités et les prix montrés.
      offre: {
        vue: vueOffre,
        optionVivante: (tenant) => creditWhatsappDeLaConsole.option.options.vivante(tenant),
        paiements: offreDeLaConsole,
        places: (tenant, demande, payeur) => changerPlaces(creditWhatsappDeLaConsole.option, tenant, demande, payeur),
        // Passer de Pro à Solo, préparé par une IA : la MÊME porte que la page Offre, ouverte par le clic (`oui`).
        descente: {
          juger: (tenant, periodicite) => jugerDescente(proDeLaConsole, tenant, periodicite),
          programmer: (tenant, periodicite, payeur) => ouvrirPro(proDeLaConsole, tenant, periodicite, payeur, 'oui', 'solo'),
        },
      },
      // Les révocations du compte (B10, livraison 6b) : les MÊMES dépôts que les pages Clés d'API et Applications
      // autorisées, passés entiers (leurs méthodes lisent `this`).
      revocations: { cles: apiKeyStore, autorisations: oauthStore },
      // Les gestes du numéro (B10, livraison 6d) : les MÊMES fonctions que l'Accueil, celles de l'inscription, appelées
      // à la demande (`depsEmbeddedSignup` naît plus bas), le MÊME verrou partagé, et le numéro tel que la console le lit.
      numero: {
        delierNumero: (t) => depsEmbeddedSignup.delierNumero(t),
        relierNumero: (t) => depsEmbeddedSignup.relierNumero(t),
        bilanDeconnexion: (t) => depsEmbeddedSignup.bilanDeconnexion(t),
        deconnecterNumero: (t, b) => depsEmbeddedSignup.deconnecterNumero(t, b),
        verrous: verrousCourts,
        numeroDeLEspace: (t) => phoneStatusStore.getPhoneNumber(t),
      },
      // L'équipe (B10, livraison 6c) : le MÊME dépôt que Compte & équipe, passé entier, et la MÊME invitation.
      equipe: { users: userStore, invitation: invitationDeLaConsole },
      // Les webhooks entrants (B10, livraison 7a) : le MÊME dépôt que l'écran Webhooks, passé entier, et la MÊME base des adresses.
      webhooks: { depot: webhookStore, baseUrl: adresses.api },
      // L'e-mail (B10, livraison 7b) : les MÊMES dépôts que les écrans E-mail SMTP et Modèles, passés entiers, et le MÊME résolveur.
      email: { comptes: emailAccounts, modeles: emailTemplates, resolver: emailResolver, revocationGmail },
      // Les formulaires WhatsApp (B10, livraison 7c) : le MÊME câblage que l'écran Formulaires.
      formulaires: depsFormulaires,
      // Les automations (B10, livraison 7d) : le MÊME câblage que l'écran Automation ; le scénario lancé, par le dépôt du
      // Builder (son graphe publié) ; les champs, par celui de la fiche ; les défauts que le moteur applique.
      automations: {
        route: depsAutomations,
        scenario: async (t, id) => {
          const w = await workflowStore.getById(id, t);
          return w && w.rayon === 'general' ? { nom: w.name, graphe: w.graph } : null;
        },
        champs: (t) => fieldStore.list(t),
        antiRebondParDefautS: config.AUTOMATION_COOLDOWN_SECONDS,
        plafondParHeure: config.AUTOMATION_MAX_FIRES_PER_HOUR,
        // Les échéances que le oui déplace (pilote Calendly du CSM, lot B) : les dates du champ et ce qui a déjà tiré, la
        // MÊME lecture que le balayage des rappels de date (son magasin entier : ses méthodes lisent `this`).
        datesDuChamp: async (t, automationId, fieldKey, borneBasse) => (await automationStore.contactsDusPourDate(
          t, automationId, fieldKey, borneBasse, BORNE_HAUTE_DES_DATES, ECHEANCES_MAX,
        )).map((c) => ({ valeur: c.valeur, dejaTirePour: c.dejaTirePour })),
        fuseau: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
        toleranceMinutes: config.AUTOMATION_DATE_TOLERANCE_MINUTES,
        // Les invitations en attente d'une relance Calendly (lot C) : les conditions du balayage, sur le magasin entier.
        compterRelances: (t, automationId, bloc, seuils) => relancesCalendly.compterRelances(t, automationId, bloc, seuils),
      },
      // La suppression d'un scénario de la console (B10, livraison 7g-6) : le MÊME câblage que les routes de l'éditeur, et
      // le dépôt du Builder, passé entier, pour ce qu'elle coupe.
      suppressionScenario: { route: depsEditeurScenarios, attaches: workflowStore },
      // La suppression d'une bulle (B10, livraison 7e-2) : la MÊME gestion que l'écran Widgets et ses outils.
      widgets: widgetsDeLaConsole.gestion,
      // Un post de la chaîne (lot 7 du CSM, livraison 7.11) : la MÊME publication que le menu Chaîne et ses outils.
      chaine: {
        publication: depsChannelsMe.publication,
        nomDuScenario: async (tenant, workflowId) => (await workflowStore.getById(workflowId, tenant))?.name ?? null,
      },
      // La publication de l'agent de Meta (lot 7 du CSM, livraison 7.5) : la MÊME façade que l'onglet Outils (son verrou
      // compris), et ses outils tels que la console les liste, d'où viennent leur titre et leur risque.
      agentMeta: {
        publication: publicationMba,
        outils: async (tenant) => (await listerOutilsMba(depsMbaOutils, tenant)).outils,
      },
      // Les systèmes connectés (lot « parité du lot 1 », point 6) : le MÊME magasin que la page Connecteurs API, passé entier
      // (ses méthodes lisent `this`), et les agents qui s'en servent, que la page du oui nomme.
      connecteurs: {
        sources: agentSources,
        consommateurs: (tenant, id) => agentSources.consommateursActifs(tenant, id),
        requetes: agentRequetes,
        appelOptout: async (tenant) => (await settingsStore.get(tenant)).optoutRequestId,
      },
    },
    audit: auditSink,
    maintenant: () => Date.now(),
    // Ce que les blocs d'un scénario font partir hors de WhatsApp, nommé avant le clic (7g-8) : les MÊMES dépôts que
    // Connecteurs API et SMTP email, passés entiers.
    tiers: depsCeQuiPart({ requetes: agentRequetes, sources: agentSources, boites: emailAccounts, modeles: emailTemplates }),
  };

  // Cockpit (lot 2) : UN lecteur, partagé par l'écran et la veille de Santé (lot 4), donc un seul cache. Sans jeton,
  // ses mesures sont absentes de `/ops`. Le jeton sans espace autour : un retour à la ligne collé avec lui dans la
  // console rendrait l'en-tête invalide. Un refus se journalise par son statut seul.
  const lecteurCockpit = config.COCKPIT_URL !== '' && config.COCKPIT_TOKEN.trim() !== ''
    ? creerLecteurCockpit({
      url: config.COCKPIT_URL,
      jeton: config.COCKPIT_TOKEN.trim(),
      http: fetchGet,
      signaler: (detail) => { journaliser('warn', 'cockpit_illisible', detail); },
    })
    : null;

  /** L'état de la connexion du numéro : la lecture de `get_setup_state`, et, SANS son effet (le crédit servi), celle du support. */
  const depsEtatConnexion = {
    numeros: numerosFournis, numeroConnecte, abonnements: abonnementsNumero,
    offre: offreQuiInclutLeNumero, application: connexionApplication, fenetreSansRetour, erreurNumeroDeLApplication, finiChezMeta, deviseDe,
  };
  const lireEtatNumeroMcp = async (tenant: string) => servirLeCreditSiRelie(
    await lireEtatConnexion(depsEtatConnexion, tenant),
    tenant, (t) => connexionApplication.offrirCredit(t),
  );
  // L'attente du prochain message entrant (`wait_for_messages`) : UNE pour le processus, elle compte ses attentes ouvertes.
  const attenteMessagesMcp = creerAttenteMessages({
    // Le magasin appelé sur son objet : il lit `this.pool`.
    entrantsDepuis: (tenant, o) => inboxStore.entrantsDepuis(tenant, o),
    attendre: (ms) => dormir(ms),
    maintenant: () => Date.now(),
  });
  const connexionNumeroMcp = creerAccompagnementConnexionNumeroMcp({
    signerLien: (lien) => signLienNumero(lien, config.AUTH_SECRET),
    etat: lireEtatNumeroMcp,
    urlConsole: config.APP_URL,
    attendre: (ms) => new Promise((resoudre) => { setTimeout(resoudre, ms); }),
    maintenant: () => Date.now(),
    numeroAide,
    creditWhatsapp: creditWhatsappDeLaConsole,
  });

  // Les dépendances de trois routes, sorties de l'appel à `buildServer` pour que le MCP reçoive les MÊMES objets
  // (lot 1 du CSM virtuel, B7) : jamais une recopie.
  type DepsServeur = Parameters<typeof buildServer>[0];
  /**
   * Les publicités Click-to-WhatsApp : le MÊME objet pour leurs routes et pour les outils de Claude (lot 7 du CSM,
   * livraison 7.14). Le jeton reste dans `src/pubs/connexion.ts`, chiffré : ni la route ni l'outil ne le voient.
   */
  const depsPubs: PubsRouteDeps = {
    audit: auditSink,
    configId: config.META_ADS_CONFIG_ID,
    appId: config.META_APP_ID,
    graphVersion: config.META_GRAPH_VERSION,
    connexions: connexionsPub,
    // La connexion, du code échangé à la révocation : `src/pubs/connexion.ts`.
    etatCompte: connexionPub.etatCompte,
    connecter: connexionPub.connecter,
    actifsAccordes: connexionPub.actifsAccordes,
    choisir: connexionPub.choisir,
    deconnecter: connexionPub.deconnecter,

    publicites,
    brouillons: brouillonsPub,
    // Le scénario d'une publicité : l'espace, le Builder et une version publiée, lus comme ceux d'une chaîne et d'un widget.
    scenarioEtat: async (tenant, wfId) => etatDuScenario(await workflowStore.getById(wfId, tenant)),
    audiencesSegment: {
      creer: (tenantId, v) => creerAudienceSegment(tenantId, v),
      lister: (tenantId) => audiencesPub.lister(tenantId),
    },
    // Ces cas d'usage et l'accès au compte Meta sont possédés par `src/pubs/acces-publicitaire.ts`.
    ...accesPublicitaire,
  };
  // Ce qu'un widget montre, sa bulle comme le panneau de son chat. Le badge et l'apparence suivent l'offre : le badge en Base
  // (lot 6) ; l'apparence personnalisée en Business et en Entreprise (spec Business, `widget_personnalise`).
  const presentationDesWidgets: DepsPresentation = {
    numero: (tenant) => phoneStatusStore.getPhoneNumber(tenant),
    qrSvg,
    presentationDeLOffre: async (tenant) => {
      const { droits, agence } = await offres.offreDe(tenant);
      // Notre nom jamais chez le client d'une agence, dont les visiteurs ne le connaissent pas : le sien, si elle en a pris l'option.
      const badge = agence?.role === 'marchand' ? agence.nomSousLeWidget : droits.limites.badge ? NOTRE_BADGE : null;
      return { badge, apparencePersonnalisee: droits.fonctions.has('widget_personnalise') };
    },
  };
  // Une seule règle pour la bulle, qui mène au chat, et pour sa porte.
  const ouvreLeChat = (w: WidgetRow): boolean => w.actif && w.ouvre === 'site' && espacesDuChat.has(w.tenantId);
  if (espacesDuChat.size > 0 && !(turnstile && config.TURNSTILE_SITE_KEY)) {
    journaliser('warn', 'chat_site_sans_defi', { raison: 'TURNSTILE_SECRET_KEY ou TURNSTILE_SITE_KEY vide : le premier message d’un visiteur n’a pas de défi, les plafonds seuls le tiennent' });
  }
  // La connexion par redirection, sur téléphone (2026-12-21) : l'adresse où Meta renvoie l'onglet, déclarée dans l'app Meta
  // (« Valid OAuth Redirect URIs ») et redonnée telle quelle à l'échange du code.
  const adresseRetourEs = `${adressesApi.avecPrefixe}/embedded-signup/retour`;
  // L'import de l'historique WhatsApp (2026-12-22) : l'API note la demande à la connexion et range ce que Meta envoie ; le
  // worker demande et écrit (`historique-whatsapp`).
  const historiques = new PgHistoriqueWhatsAppStore(pool, {
    contacts: contactStore,
    conservationJours: (tenant) => inboxStore.conservationJours(tenant, config.CONVERSATION_RETENTION_DAYS),
  });
  const historiqueOuvert = config.HISTORIQUE_WHATSAPP === 'ouvert';
  /** L'adresse de Meta d'un départ par redirection : le premier (`lienRedirection`) et sa reprise. */
  const versMeta = (etat: string, coexistence: boolean): string => adresseDeMeta({
    appId: config.META_APP_ID, configId: config.META_ES_CONFIG_ID, graphVersion: config.META_GRAPH_VERSION, adresseRetour: adresseRetourEs, etat, coexistence,
  });
  const depsEmbeddedSignup: NonNullable<DepsServeur['embeddedSignup']> = (() => {
    const esClient = new MetaEmbeddedSignupClient(
      config.META_APP_ID, config.META_APP_SECRET, config.META_GRAPH_VERSION, config.META_STOCKAGE_LOCAL,
    );
    return {
      audit: auditSink,
      configId: config.META_ES_CONFIG_ID,
      appId: config.META_APP_ID,
      graphVersion: config.META_GRAPH_VERSION,
      lienRedirection: async (e: { tenantId: string; userId: string; viaLien: boolean; coexistence: boolean; historique: boolean; origine?: string }) => {
        if (config.META_ES_CONFIG_ID === '' || config.AUTH_SECRET === '') return null;
        // 🔴 L'origine est écrite par l'appelant : `consoleDeLaPage` n'en tire que notre console ou une adresse ouverte des agences.
        const page = e.viaLien ? await adresses.consoleDeLaPage(e.origine) : undefined;
        return versMeta(signerEtat(config.AUTH_SECRET, { ...e, ...(page === undefined ? {} : { page }) }), e.coexistence);
      },
      // La fenêtre du partenaire (lot E du Crédit WhatsApp) : l'identifiant de la solution, seulement à l'espace que sa
      // règle désigne, la connexion faite par elle signalée à Julien, et refusée chez nous aussi (relecture, jaune 1).
      solutionDuPartenaire: (tenant: string) => solutionDuPartenaire(fenetreDuPartenaire, tenant),
      connexionParLaLigne: (tenant: string, n: { wabaId: string; phoneNumberId: string | null; numero: string | null; coexistence: boolean }) =>
        connexionParLaLigne(fenetreDuPartenaire, tenant, n),
      fenetreRefusee: (tenant: string, i: { statut: number; wabaId: string | null; phoneNumberId: string | null }) =>
        fenetreRefuseeParLaLigne(fenetreDuPartenaire, tenant, i),
      // La fenêtre de Meta rendue sans code et sans annonce (`signalerContactPerdu`, 2026-12-15) : Julien est alerté.
      alerter: (texte: string) => envoyerTelegram(`[mba-${NOM_API}] ${texte}`),
      // La fenêtre restée sans issue (2026-12-21) : à chaque ouverture, la dernière étape de fenêtre de l'espace.
      derniereEtapeFenetre: (tenant: string) => auditStore.derniereParmi(tenant, ETAPES_FENETRE, FENETRE_AIDE_CONNEXION_MS),
      numeroAide,
      meta: esClient,
      inscriptions: {
        linkTenant: (input) => esCredentialsStore.linkTenant(input),
        lierCompteSansNumero: (input) => esCredentialsStore.lierCompteSansNumero(input),
      },
      /**
       * Le crédit de bienvenue, que le protocole n'appelle que pour un numéro que Meta dit vérifié. 🔴 Un espace qui a
       * déjà une clé de modèle voit son plafond remonter, comme après une recharge (sinon Vercel le couperait avant
       * qu'il ait consommé ce crédit), EN ARRIÈRE-PLAN et suivi par l'arrêt propre : Vercel peut prendre 30 s, que
       * l'inscription n'a pas à attendre (`creerOffreDeBienvenue`).
       */
      offrirCredit: puisSignaler(creerOffreDeBienvenue({
        offrir: (tenant: string, phoneNumberId: string) => esCredentialsStore.offrirCredit(tenant, phoneNumberId),
        remonterPlafond: provisionCle ? (tenant: string) => remonterPlafondApresRecharge(provisionCle, tenant) : null,
        travaux: travauxEnVol,
        journal: (msg, err, tenant) => { journaliser('error', msg, { err, tenantId: tenant, pour: 'credit_offert' }); },
      }), (tenant: string) => signalerNumero(tenant)),
      // 🔴 Chiffrement au repos ici (la route ne voit jamais le stockage) : AES-GCM avec ENCRYPTION_KEY,
      // pour le token et le PIN 2FA du numéro (un secret Meta).
      saveCredentials: (waba: string, tenant: string, token: string, pin: string | null) =>
        esCredentialsStore.saveCredentials(waba, tenant, encryptSecret(token, config.ENCRYPTION_KEY), pin === null ? null : encryptSecret(pin, config.ENCRYPTION_KEY)),
      numeroCoupe: async (tenant: string) => {
        const n = await phoneStatusStore.getPhoneNumber(tenant);
        return n?.coexistenceCoupeeLe ? { id: n.id, affiche: n.displayPhoneNumber } : null;
      },
      // Le passage en coexistence d'un espace relié par QR code (plan 2026-10-24) : son appareil lié se retire par le
      // client du service de connexions, celui de la page du lien (`connexionApplication`).
      retirerCompteApplication: (tenant: string) => retirerLeCompteApplication(connexionApplication, tenant),
      // Les comptes d'un autre espace, écartés quand le client en a plusieurs et que rien n'annonce le bon (2026-12-22).
      comptesDAutresEspaces: (tenant: string, comptes: readonly string[]) => esCredentialsStore.comptesDAutresEspaces(tenant, comptes),
      // Une coexistence coupée par Meta, refaite (tâche 6 du plan de la coexistence) : la garde des envois de CETTE copie
      // est vidée, comme après « Relier » ; les autres copies gardent au plus `NUMERO_DELIE_TTL_MS` de retard.
      leverCoupure: async (tenant: string) => {
        const leve = await numeroDelieStore.leverCoupure(tenant);
        if (leve) gardeNumeroDelie.invaliderTout();
        return leve;
      },
      noterHistorique: noteurDHistorique(historiques, historiqueOuvert),
      propositionHistorique: async (tenant: string) => (historiqueOuvert ? historiques.proposition(tenant) : null),

      // ----- « Activer le numéro » -----
      // 🔴 Le jeton ne sort pas d'ici : ces fonctions ne prennent qu'un `tenantId`, la route ne voit jamais
      // un secret.
      numeroDuTenant: async (tenant: string) => (await phoneStatusStore.getPhoneNumber(tenant))?.id ?? null,
      // Un numéro relié en coexistence (migration 0253) n'a rien à activer : les deux gestes le refusent avant Meta.
      enCoexistence: async (tenant: string) => (await phoneStatusStore.getPhoneNumber(tenant))?.coexistence === true,
      // Relu chez Meta à chaque geste, jamais dans notre base : notre copie date du dernier pull, et c'est
      // Meta qui décide si un code est encore nécessaire.
      etatNumero: async (tenant: string, phoneNumberId: string) => {
        const client = await metaFactory.phoneClientForTenant(tenant);
        const info = await client.get(phoneNumberId);
        return { status: info.status ?? null, codeVerificationStatus: info.codeVerificationStatus ?? null };
      },
      demanderCode: async (tenant: string, phoneNumberId: string, methode: 'VOICE' | 'SMS') => {
        const client = await metaFactory.phoneRegisterClientForTenant(tenant);
        await client.requestCode(phoneNumberId, { methode });
      },
      verifierCode: async (tenant: string, phoneNumberId: string, code: string) => {
        const client = await metaFactory.phoneRegisterClientForTenant(tenant);
        await client.verifyCode(phoneNumberId, code);
      },
      // Le register reste celui de l'inscription : `MetaPhoneRegisterClient` dit pourquoi il ne le porte pas
      // (deux copies du même appel Graph divergeraient), d'où le jeton résolu à la main ici. Pas
      // d'interception d'erreur d'auth : ce client lève des `Error` ordinaires, que `isMetaAuthError` ne
      // reconnaît pas.
      enregistrerNumero: async (tenant: string, phoneNumberId: string, pin: string) => {
        const { token } = await metaCredentials.resolveForTenant(tenant);
        await esClient.register(phoneNumberId, token, pin);
      },
      sauverPin: async (tenant: string, pin: string) => {
        const waba = await wabaDeLEspace(tenant);
        if (waba === null) {
          // Numéro branché à la main, hors Embedded Signup : aucune ligne où conserver le PIN. L'activation
          // a réussi, on le dit plutôt que de laisser croire que le PIN est gardé quelque part.
          // eslint-disable-next-line no-console
          console.warn(`numero/activer: PIN non conservé (espace ${tenant} sans compte WhatsApp rattaché)`);
          return;
        }
        await esCredentialsStore.enregistrerPin(waba, tenant, encryptSecret(pin, config.ENCRYPTION_KEY));
      },

      // ----- « Délier » et « Relier » : aucun appel à Meta -----
      // La garde de CETTE copie est vidée après chaque geste. Les autres copies de l'API et le worker gardent au
      // plus `NUMERO_DELIE_TTL_MS` de retard (fenêtre acceptée, `src/meta/numero-delie.ts`).
      delierNumero: async (tenant: string) => {
        const r = await numeroDelieStore.delier(tenant);
        gardeNumeroDelie.invaliderTout();
        return r;
      },
      relierNumero: async (tenant: string) => {
        const r = await numeroDelieStore.relier(tenant);
        gardeNumeroDelie.invaliderTout();
        return r;
      },
      // ----- « Déconnecter le numéro » -----
      // Les gestes chez Meta et la sortie du numéro fourni sont ceux de la suppression d'un espace (/ops) : une seule
      // façon d'éteindre l'agent, de vider sa liste, de désabonner le compte et de rendre un numéro.
      bilanDeconnexion: async (tenant: string) => {
        const b = await deconnexionNumero.bilan(tenant);
        if (b === null) return null;
        // Un jeton illisible (déchiffrement, base) ne doit pas interdire de déconnecter : les étapes chez Meta sont
        // sautées, comme pour un jeton refusé, au lieu d'un 500 que Cloudflare remplacerait par sa page.
        const jeton = await jetonMetaDeLEspace(tenant).then((j) => j.jeton).catch((err: unknown) => {
          journaliser('error', 'deconnexion_jeton_illisible', { tenantId: tenant, err: texteDe(err) });
          return 'invalide' as const;
        });
        return { ...b, jeton };
      },
      deconnecterNumero: async (tenant: string, b) => {
        const r = await deconnecterNumero(tenant, b, {
          purgerConversations: (t) => deconnexionNumero.purgerConversations(t),
          eteindreMba: suppressionEspace.gestes.eteindreMba,
          viderListeMba: suppressionEspace.gestes.viderListeMba,
          desabonnerWaba: suppressionEspace.gestes.desabonnerWaba,
          sortirNumeroFourni: async (t) => {
            const s = await suppressionEspace.gestes.sortirNumeroFourni(t);
            // Le client ne lit pas /ops : Julien est prévenu d'un numéro sorti sans être résilié.
            if (s.fait === 'bloque') {
              await sendTelegram(`[mba-${NOM_API}] Numéro fourni déconnecté par le client, NON résilié chez DIDWW : +${s.numero} (espace ${t}, ${s.cause}). À résilier à la main.`);
            }
            return s;
          },
          programmerFinDuNumero: (t) => programmerLaFinDuNumero({
            abonnements: abonnementsNumero,
            programmerFin: (id) => programmerFinDuNumero(abonnementDuNumero, id),
            finNonProgrammee: async (id, tt) => {
              await sendTelegram(`[mba-${NOM_API}] Numéro déconnecté sans résiliation chez Stripe : abonnement ${id} (espace ${tt}). À résilier à la main en fin de période.`);
            },
          }, t),
          detacher: (t) => deconnexionNumero.detacher(t),
        });
        // La garde de CETTE copie : les autres copies et le worker ont au plus `NUMERO_DELIE_TTL_MS` de retard.
        gardeNumeroDelie.invaliderTout();
        gardeNumeroSuspendu.invaliderTout();
        // 🔴 Un échec chez Meta laisse l'agent de Meta répondre, ou nos webhooks arriver, pour un numéro que la
        // console ne montre plus : plus aucun écran pour le rattraper, donc Julien est prévenu.
        const ratees = r.etapes.filter((e) => e.etat === 'echec' && ETAPES_CHEZ_META.includes(e.etape));
        if (ratees.length > 0) {
          await sendTelegram(`[mba-${NOM_API}] Numéro ${b.phoneNumberId} déconnecté (espace ${tenant}, compte ${b.wabaId ?? '?'}) avec des étapes chez Meta en échec : ${ratees.map((e) => `${e.etape} (${e.detail ?? ''})`).join(' ; ')}. À finir à la main chez Meta.`);
        }
        return r;
      },

      // La minute entre deux demandes de code d'un numéro, commune à toutes les copies (le quota de Meta).
      verrous: verrousCourts,
    };
  })();

  const depsAccount: NonNullable<DepsServeur['account']> = {
    audit: auditSink,
    numeros: phoneStatusStore,
    hubspotPortal: lirePortailHubspot,
    etatHistorique: (tenant) => historiques.etatDe(tenant),
    /**
     * La pastille du numéro, relue et jamais stockée : l'URL que Meta rend est signée et expire. Derrière
     * un micro-cache de dix minutes, très en deçà de sa durée de vie : l'Accueil est la page la plus
     * ouverte de la console.
     */
    photoNumero: (tenant, phoneNumberId) => photoNumeroCache.lire(`${tenant}:${phoneNumberId}`, async () => {
      if (!config.META_ACCESS_TOKEN) return null;
      const client = await metaFactory.phoneClientForTenant(tenant);
      return client.photoDeProfil(phoneNumberId);
    }),
    pullStatus: async (phoneNumberId, tenant) => {
      if (!config.META_ACCESS_TOKEN) return null; // pas de token global -> pas de pull live (statut sur le dernier connu)
      try {
        const phoneClientT = await metaFactory.phoneClientForTenant(tenant); // token par tenant, repli global
        const info = await phoneClientT.get(phoneNumberId);
        // Santé WABA : 2e appel Graph, best-effort. Un échec (droits/état) ne casse pas le pull du numéro :
        // on retombe sur le statut du numéro seul (les champs WABA restent sur leur dernier connu via coalesce).
        const wabaId = await repo.getTenantWabaId(tenant);
        const waba = wabaId ? await phoneClientT.getWabaHealth(wabaId).catch(() => undefined) : undefined;
        return pullFromInfo(info, waba);
      } catch (err) {
        return pullFromError(err);
      }
    },
    // Rattrapage HubSpot : enfile un seul job hubspot-catchup (le worker liste les marques et re-pousse).
    // No-op si le pipeline analyse/push est inerte (mêmes conditions que le worker qui consomme la file).
    enqueueHubspotCatchup: async (tenant) => {
      if (!(config.CONVERSATION_ANALYSIS_ENABLED === 'true' && config.CONNECTOR_PUSH_URL !== '')) return;
      await queue.enqueue('hubspot-catchup', { tenantId: tenant });
    },
    // Déconnexion complète : appel service signé vers mm-hubspot (unlink + révocation du token). Monté
    // seulement si le canal service est configuré (sinon la route répond 503).
    ...(config.HUBSPOT_SERVICE_URL
      ? { disconnectHubspot: (tenant: string) => disconnectHubspot({ baseUrl: config.HUBSPOT_SERVICE_URL, secret: config.HUBSPOT_SERVICE_SECRET, transport }, tenant) }
      : {}),
  };

  /** La frise du parcours de connexion : l'onglet Connexions de `/ops`, et l'historique joint à une demande de support. */
  const lecteurParcours = new PgParcoursConnexionStore(pool);
  const propositionsStore = new PgPropositionsStore(pool);
  const propositions = new Propositions({
    store: propositionsStore,
    devis: new DevisDesPages({
      store: propositionsStore, verrous: verrousCourts,
      comptabilite: config.PENNYLANE_TOKEN && config.PROPOSITIONS_CODE_EQUIPE
        ? { api: new Pennylane(config.PENNYLANE_TOKEN), codeEquipe: config.PROPOSITIONS_CODE_EQUIPE } : null,
    }),
    fichiers: new FichiersDesPages({ store: propositionsStore, objets: magasinObjets }),
    chiffrer: (clair) => encryptSecret(clair, config.ENCRYPTION_KEY),
    dechiffrer: (chiffre) => decryptSecret(chiffre, config.ENCRYPTION_KEY),
  });
  const depsSupport: NonNullable<DepsServeur['support']> = {
    enabled: envoisResend !== null && !!config.SUPPORT_TO,
    getUserEmail: async (userId) => (await userStore.getById(userId))?.email ?? null,
    // « Écrivez-nous » pendant la connexion du numéro (lot 4 du tunnel) : ce que le SERVEUR lit pour l'équipe.
    nomDeLEspace: (tenant) => opsStore.getTenantName(tenant),
    // L'offre relue sans cache et l'état de la connexion, sans l'effet de la lecture de Claude (aucun crédit servi d'ici),
    // et sans le code de vérification du numéro (`etatPourLeSupport`).
    etatDeLEspace: (tenant) => etatPourLeSupport({
      offre: async () => (await offresSansCache.offreDe(tenant)).offre,
      numero: () => lireEtatConnexion(depsEtatConnexion, tenant),
    }),
    historiqueDeConnexion: async (tenant) => (await lecteurParcours.frise(tenant)).etapes.map((e) => {
      const detail = Object.keys(e.detail).length > 0 ? ` ${JSON.stringify(e.detail)}` : '';
      return `${e.at} ${e.action} (${e.passage})${e.repetitions ? ` x${e.repetitions}` : ''}${detail}`;
    }),
    audit: auditSink,
    numeroWhatsApp: numeroAide,
    // Le support d'un Business est prioritaire (spec Business), celui d'une agence aussi quand elle en a pris l'option : le sujet le dit.
    prioritaire: async (tenant) => {
      const { offre, agence } = await offres.offreDe(tenant);
      return offre === 'business' ? 'Business' : agence?.role === 'agence' && agence.supportPrioritaire ? 'Agence' : null;
    },
    sendSupport: async ({ tenantId, userId, email, subject, message, piecesJointes }) => {
      const text = [
        'Nouveau message de support (console MBA)',
        '',
        `Tenant : ${tenantId}`,
        `User : ${userId ?? 'inconnu'}`,
        `Email : ${email ?? 'non fourni'}`,
        '',
        `Sujet : ${subject}`,
        '',
        message,
      ].join('\n');
      if (envoisResend === null) throw new Error('Resend non configuré');
      const jointes = piecesJointes && piecesJointes.length > 0 ? { piecesJointes } : {};
      // Le client d'une agence écrit à SON agence (marque blanche, lot 2). Sans marque servie, donc sans adresse d'elle, nous
      // recevons sa demande. Une lecture en panne lève : l'écran le dit, rien ne part au mauvais endroit.
      const signature = await adresses.signature(tenantId);
      if (signature?.support) {
        const espace = await opsStore.getTenantName(tenantId).catch(() => null);
        await envoisResend.produit({
          to: signature.support, subject: auNomDe(`[Support] ${espace ?? tenantId} : ${subject}`, signature),
          text: auNomDe(`Espace : ${espace ?? tenantId}\nDe : ${email ?? 'adresse inconnue'}\n\n${message}`, signature),
          ...(email ? { replyTo: email } : {}), ...jointes,
        }, signature);
        return;
      }
      await envoisResend.support({
        to: config.SUPPORT_TO,
        subject: `[Support MBA] ${signature === null ? '' : `[client d’agence, ${signature.nom}] `}${subject}`,
        text,
        ...(email ? { replyTo: email } : {}),
        // Les captures de « Écrivez-nous » : Resend refuse-t-il une pièce jointe, tout l'envoi échoue, et l'écran le dit.
        ...jointes,
      });
    },
  };

  /**
   * Les systèmes connectés des agents : les MÊMES dépendances pour leurs routes et pour leurs outils MCP (B10, livraison
   * 4a). Éprouver une source : un appel réel, le résultat écrit sur la ligne. Ses gardes (nature de la source, adresse
   * vérifiée avant l'appel et à la connexion, redirection refusée) vivent dans `src/agent/eprouver-source.ts`, testé à part.
   */
  const depsSystemesApi = { audit: auditSink, sources: agentSources, eprouver: creerEprouverSource({ sources: agentSources }) };
  /** Les outils d'un agent et le branchement d'un appel : les MÊMES dépendances pour la route et l'outil MCP (B10, livraison 4b). */
  const depsOutilsAgent: AgentToolsRouteDeps = {
    outils: toolCatalog,
    requetes: agentRequetes,
    // Les règles d'arrêt viennent de la fiche : c'est d'elles que dérive l'énumération de « terminer ».
    sortiesDeLAgent: async (tenant, agentId) => {
      const fiche = await agentStore.complet(tenant, agentId);
      return fiche ? fiche.contenu.sorties : null;
    },
  };
  /**
   * Les intégrations qui écrivent sur les fiches clients (point `donnees_client`, 2026-11-23) : la boutique Shopify, et les
   * champs HubSpot importés (leur clé commence par `hs_`, `cleChampHubspot`). AU MIEUX : une donnée annexe illisible retire
   * la question, elle ne coûte rien. Partagée par l'entretien (« Construire en parlant ») et le mode Simple.
   */
  const integrationsFiche = async (tenant: string): Promise<IntegrationsFiche> => {
    const [boutique, champsDeclares] = await Promise.all([
      shopifyStore.lire(tenant).catch(() => null),
      fieldStore.list(tenant).catch(() => []),
    ]);
    return {
      shopify: boutique !== null && boutique.etat !== 'coupee',
      hubspot: champsDeclares
        .filter((c) => /^hs_(contact|deal|calc)_/.test(c.key))
        .map((c) => ({ cle: c.key, libelle: c.label.replace(/\s*\(HubSpot\)\s*$/, '') })),
    };
  };
  /**
   * Le mode Simple de l'agent IA (plan `2026-12-21-agent-ia-mode-simple.md`) : la gestion de la console, la boutique
   * proposée d'office, les outils et la connaissance de l'agent, et la rédaction de l'objectif.
   * 🔴 La rédaction passe par `gatewayAide`, NOTRE clé (décision du grill du 2026-12-21, comme les assistants de
   * configuration), d'où la réservation sur l'enveloppe `ASSISTANT_PLAFOND_EUROS_MOIS` de l'espace. Sans clé : gabarit.
   */
  const depsAgentSimple: AgentSimpleRouteDeps = {
    ...agentsDeLaConsole,
    nomDeLEspace: async (tenant) => (await opsStore.getTenantName(tenant)) ?? '',
    boutique: (tenant) => boutiqueDeLEspace({
      shopify: shopifyStore,
      jeton: (domaine, clientId, secret) => demanderJeton(domaine, clientId, secret),
      domainePublic: (acces) => lireDomainePublic(acces),
      woo: wooStore,
    }, tenant),
    integrations: integrationsFiche,
    outils: toolCatalog,
    sortiesDeLAgent: (tenant, agentId) => depsOutilsAgent.sortiesDeLAgent(tenant, agentId),
    connaissance: connaissanceDeLaConsole.connaissance,
    redaction: gatewayAide ? {
      completer: (i) => gatewayAide.completer({ ...i, tenantId: AUCUN_ESPACE_PAYEUR }),
      modele: config.AGENT_SETUP_MODEL || config.LLM_MODEL,
      budget: { depenses: new PgDepenseStore(pool), plafondEuros: config.ASSISTANT_PLAFOND_EUROS_MOIS, tauxEurParDollar: config.EUR_PER_USD },
    } : null,
  };
  /**
   * Les connecteurs MCP : les MÊMES dépendances pour leurs routes et leurs outils MCP (B10, livraison 4c). La route reste
   * un adaptateur HTTP ; le rafraîchissement possède la lecture sécurisée de la source, la session distante, le plan et
   * l'écriture transactionnelle.
   */
  const depsServeursMcp: AgentMcpRouteDeps = {
    audit: auditSink,
    // 🔴 La suppression d'un serveur passe par `PgMcpStore`, jamais par `agentSources.supprimer`, un `delete` nu
    // qui emporterait les outils et les consentements par cascade en rendant `true`.
    mcp: mcpStore,
    rafraichissement: creerRafraichissementMcp({ mcp: mcpStore, sources: agentSources }),
    // Le même store que les connecteurs API : même table, secret chiffré au même endroit.
    creerServeur: (tenant, input) => agentSources.creer(tenant, { kind: 'mcp', ...input }),
    // La même lecture que pour les variables de requête : deux définitions de « ce champ existe »
    // finiraient par diverger.
    clesDeChamps: async (tenant) => (await fieldStore.list(tenant)).map((f) => f.key),
  };
  /**
   * Les requêtes de connecteur (les appels des systèmes) : les MÊMES dépendances pour leurs routes et leurs outils MCP
   * (B10, livraison 4b).
   */
  const depsAppelsApi: AgentRequetesRouteDeps = {
    requetes: agentRequetes,
    /**
     * Ce qu'il faut pour éprouver une requête : l'adresse de base et les en-têtes d'authentification, par
     * le même point de passage que l'appel réel (`jetonsOAuth`, jeton OAuth compris), sinon le test dirait « ça répond »
     * d'une source que les appels ne savent pas authentifier.
     */
    sourcePourTest: async (tenant, sourceId) => {
      const src = await agentSources.pourAppel(tenant, sourceId);
      // Sans sa clé (un brouillon déclaré depuis Claude, B10, livraison 4a), l'essai le dit au lieu de partir sans
      // authentification, ou de prendre le mot de passe absent pour un refus du serveur d'autorisation.
      if (src && src.kind === 'http' && src.authKind !== 'none' && !src.authSecret) {
        return { baseUrl: src.baseUrl, entetes: {}, status: src.status, erreurAuth: 'aucun secret enregistré sur ce connecteur : collez-le sur la page Connecteurs API' };
      }
      /**
       * 🔴 `kind === 'http'` : la route de test prend `sourceId` dans le corps, et sans ce filtre un
       * administrateur pourrait y passer l'identifiant d'un serveur MCP et faire partir une requête de sa
       * composition sur le point MCP du client, avec son secret déchiffré dans l'en-tête. Le repli sur
       * `null` rend déjà un 400 lisible.
       */
      if (!src || src.kind !== 'http') return null;
      // Le jeton OAuth se demande comme pour un appel réel (même fournisseur, même cache).
      const auth = await jetonsOAuth.entetes(src);
      return auth.ok
        ? { baseUrl: src.baseUrl, entetes: auth.entetes, status: src.status }
        : {
          baseUrl: src.baseUrl, entetes: {}, status: src.status,
          erreurAuth: auth.erreur === 'auth'
            ? 'le serveur d’autorisation a refusé l’identifiant ou le mot de passe de ce connecteur'
            : 'le jeton de ce connecteur n’a pas pu être obtenu',
        };
    },
    // Les clés des champs déclarés : une variable `champ` doit en désigner une, sinon la faute de frappe ne
    // se verrait qu'à l'appel, en pleine conversation.
    clesDeChamps: async (tenant) => (await fieldStore.list(tenant)).map((f) => f.key),
    // Le second usage d'une requête, que le compteur `outils` ne voit pas : la poussée d'opt-out.
    brancheeSurConsentement: async (tenant, requestId) => (await settingsStore.get(tenant)).optoutRequestId === requestId,
  };

  // L'intégration Calendly (plan 2026-12-04-integration-calendly.md) : UN magasin pour la carte et la réception, et le
  // traitement d'un invité, celui du webhook comme du rattrapage (le worker câble le sien pour la surveillance).
  const calendlyStore = new PgCalendlyStore(pool);
  // Google Sheets (plan 2026-12-04-integration-google-sheets.md) : la connexion de chaque espace, l'OAuth du MÊME client
  // que la connexion à la console, et les jetons d'accès de CE processus (le worker a les siens).
  const googleConnexions = new PgConnexionsGoogle(pool);
  const oauthGoogle: ConfigOauthGoogle = { clientId: config.GOOGLE_CLIENT_ID, clientSecret: config.GOOGLE_CLIENT_SECRET, http: fetchGoogle };
  const jetonsGoogle = creerJetonsGoogle(oauthGoogle);
  // Le marquage des liens de réservation (tâche 5) : la redirection des boutons de modèle connaît la fiche qui clique.
  const marqueurCalendly = creerMarqueurCalendly({
    espaceABranchement: (tenant) => calendlyStore.espaceABranchement(tenant),
    ficheDuWaId: (tenant, waId) => contactStore.findIdByWaId(tenant, waId),
  });
  const traitementCalendly: DepsTraitementCalendly = {
    magasin: calendlyStore,
    consoleOuverte: async (tenant) => (await offres.offreDe(tenant)).droits.fonctions.has('console'),
    fuseauDe: async (tenant) => (await settingsStore.horairesEffectifs(tenant)).timezone,
    // L'événement part DANS la transaction de la fiche, par le numéro qu'elle y a lu (`traiterInvite`, `waIdOf`).
    enfilerEvenement: (tenantId, waId, declencheur, dansLaTransaction) => enfilerEvenementAutomation(
      queue, { tenantId, event: { kind: 'calendly', waId, declencheur } } satisfies AutomationEventJob, undefined, dansLaTransaction,
    ),
  };

  /**
   * Le canal RCS de l'Accueil : le MÊME câblage pour sa route et pour Claude (`connect_rcs_channel`, lot 7 du CSM,
   * livraison 7.6), passé entier aux deux.
   */
  const depsCanalRcs: RcsChannelRouteDeps = {
    audit: auditSink,
    agents: workflowRuntime.rcsStack.agents,
    verifier: (apiKey) => verifierCleRcs(fetchGet, apiKey),
    activer: async (tenant, canal, apiKey) => {
      // La clé est chiffrée ici, jamais stockée en clair. `client_token_enc` reste réservé au jour où un
      // fournisseur signera ses rappels (Google le fait) ; smsmode ne signe pas.
      // 🔴 Le `webhook_code` est le secret de l'adresse de rappel : lui seul dit à quel workspace appartient
      // un appel non signé. Donc 128 bits, comme le code des webhooks entrants, jamais une valeur courte.
      await workflowRuntime.rcsStack.agents.activer(
        tenant,
        canal,
        encryptSecret(apiKey, config.ENCRYPTION_KEY),
        encryptSecret(randomBytes(24).toString('hex'), config.ENCRYPTION_KEY),
        `rcs-${randomBytes(16).toString('hex')}`,
      );
    },
  };

  /**
   * HUBSPOT, LES MÊMES DÉPENDANCES POUR LES ROUTES ET POUR CLAUDE (lot 7 du CSM, livraison 7.8) : le choix des fonctions et
   * l'Inbox (montés seulement avec un connecteur, qui lit le portail et pose le mode des tâches ; sans lui, leurs routes
   * n'existent pas et leurs outils refusent), et le lien d'installation (toujours monté, 503 sans configuration).
   */
  const depsHubspotConnecteur = hubspotSuppression
    ? {
        choix: {
          poserChoix: (t: string, c: ChoixHubspotEcrit) => settingsStore.poserChoixHubspot(t, c),
          fonctions: async (t: string) => (await offres.offreDe(t)).droits.fonctions,
          // `passage` et `injoignable` aussi : l'outil garde la valeur en vigueur d'un champ qu'il ne reçoit pas.
          choixEnVigueur: async (t: string) => {
            const [c, s] = await Promise.all([settingsStore.lireChoixHubspot(t), settingsStore.get(t)]);
            return {
              analyse: c.analyse, passage: c.passage, injoignable: c.injoignable, reponse: c.reponse, modeles: c.modeles,
              workflows: c.workflows, automations: c.automations, stop: c.stop, listes: s.hubspotListsEnabled, valideLe: c.valideLe,
            };
          },
          portail: lirePortailHubspot,
          numeroPrincipal: (t: string) => phoneStatusStore.getPhoneNumber(t),
          allumerSynchro: async (phoneNumberId: string, t: string) => { await phoneStatusStore.setHubspotConnected(phoneNumberId, t, true); },
          poserModeTaches: (t: string, mode: ModeTaches) => poserModeTaches(hubspotSuppression, t, mode),
        } satisfies HubspotChoixRouteDeps,
        // Les conversations dans l'Inbox HubSpot (lot 1 de l'Inbox) : choisir la boîte où la ligne WhatsApp est branchée.
        inbox: {
          store: new PgInboxHubspotStore(pool),
          fonctions: async (t: string) => (await offres.offreDe(t)).droits.fonctions,
          connecteur: {
            boites: (t: string) => lireBoitesInbox(hubspotSuppression, t),
            brancher: (c: { tenantId: string; ligne: string; inboxId: string; nom: string }) => brancherInbox(hubspotSuppression, c),
            debrancher: (c: { tenantId: string; ligne: string }) => debrancherInbox(hubspotSuppression, c),
          },
        } satisfies HubspotInboxRouteDeps,
      }
    : null;
  /**
   * Automation > HubSpot (menu « Scénario », lot 6b) : les lignes d'étape, de rendez-vous et de scénarios lancés par un
   * workflow. Les magasins et l'exécuteur ENTIERS (leurs méthodes lisent `this`) ; les templates, la MÊME liste que le
   * catalogue (une minute de cache) ; les interrupteurs de Tools > Intégrations et la ligne, relus à chaque lecture. Le MÊME
   * objet pour les routes et pour Claude (lot 7 du CSM, livraison 7.9), avec le ménage des templates remplacés au premier
   * message d'une ligne, le MÊME que Shopify.
   */
  const depsLignesHubspot: DepsLignesHubspot = {
    lignes: lignesHubspot,
    workflows: workflowStore,
    indices: templateHintStore,
    parcours: workflowRuntime.executor,
    modeles: listerModeles,
    champs: (t) => fieldStore.list(t),
    choix: (t) => settingsStore.lireChoixHubspot(t),
    ligneHubspot: async (t) => etatLigneHubspot(await phoneStatusStore.getPhoneNumber(t)),
    menage: menageDesModeles,
  };
  // Les étapes de vente du portail (même canal service que l'import) : la MÊME lecture pour la route et pour Claude.
  const depsHubspotPipelines = config.HUBSPOT_SERVICE_URL
    ? {
        fetchDealStages: (tenant: string) =>
          fetchHubspotDealStages({ baseUrl: config.HUBSPOT_SERVICE_URL, secret: config.HUBSPOT_SERVICE_SECRET, transport }, tenant),
      }
    : null;
  /**
   * Les champs HubSpot à importer (lot 2 du 2026-11-02) : la liste vit chez le connecteur, les champs de fiche sont déclarés
   * ici AVANT qu'elle y soit posée. Tenu par `tests/hubspot-workflow-cablage.test.ts`. Le MÊME objet pour la route et pour
   * Claude (lot 7 du CSM, livraison 7.10).
   */
  const depsHubspotChamps = hubspotSuppression
    ? {
        lire: (t: string) => lireChampsHubspot(hubspotSuppression, t),
        declarer: (t: string, champs: readonly ChampLibelle[]) => declarerChampsHubspot(fieldStore, t, champs),
        poser: (t: string, champs: readonly ChampChoisi[]) => poserChampsHubspot(hubspotSuppression, t, champs),
      } satisfies HubspotChampsRouteDeps
    : null;
  /**
   * L'import des listes HubSpot (3e source de campagne) : le MÊME objet pour la route et pour Claude (livraison 7.10). Deux
   * temps, les contacts de la liste lus puis importés ; entre les deux, l'outil compte les effacements du « plus ancien laisse
   * sa place » (`remplacementPour`, le calcul de l'import d'un CSV) sur les numéros que l'import normalise, avec les MÊMES
   * dépendances d'import (`importDepsHubspot`, son pays par défaut compris). Le magasin des contacts ENTIER : ses méthodes
   * lisent `this`.
   */
  const importDepsHubspot = { contacts: contactStore, userFields: fieldStore };
  const depsHubspotImport: HubspotImportRouteDeps | null = hubspotSuppression
    ? {
        audit: auditSink,
        // Accès listes = réglage utilisateur + pause. La pause du toggle Synchronisation pose campaigns_paused sans écraser
        // hubspot_lists_enabled ; la route compose les deux.
        listsAccess: async (tenant: string) => {
          const s = await settingsStore.get(tenant);
          return { enabled: s.hubspotListsEnabled, paused: s.campaignsPaused };
        },
        fetchLists: (tenant: string, query?: string) => fetchHubspotLists(hubspotSuppression, tenant, query),
        lireListe: (tenant, listId) => lireContactsListeHubspot(hubspotSuppression, tenant, listId),
        effacements: async (tenant, liste) =>
          effacementsDu(await remplacementPour(importDepsHubspot.contacts, tenant, async () => numerosDeListeHubspot(liste, importDepsHubspot))),
        importerListe: (tenant, liste, listName) => importerContactsListeHubspot(importDepsHubspot, tenant, liste, listName),
      }
    : null;
  // Émission du lien d'install/re-consentement HubSpot signé (admin-only). Vide si l'origine publique du connecteur
  // ou le secret ne sont pas configurés -> la route répond 503, le front garde son bouton.
  const depsHubspotInstall: HubspotInstallRouteDeps = {
    audit: auditSink,
    connectorPublicUrl: config.HUBSPOT_CONNECTOR_PUBLIC_URL,
    serviceSecret: config.HUBSPOT_SERVICE_SECRET,
  };

  /**
   * Le CSM de la console (lot 4 du CSM virtuel). 🔴 Il passe par `gatewayAide`, notre clé : l'enveloppe offerte par espace
   * (`CSM_ENVELOPPE_EUROS`) s'y paie, puis le crédit IA de l'espace paie au prix client, débité après l'appel (la MÊME
   * facturation que la transcription). Ses outils se branchent au montage sur le câblage MCP (`buildServer`). Absent sans
   * clé de modèle ou avec un modèle vide : les routes n'existent pas, et le suivi ne corrige rien. La correction du suivi
   * (6.2) paie par ce MÊME budget et ce MÊME modèle, avec sa propre séance et sa propre politique (`runCorrectionSweep`).
   */
  const depsCsm: Omit<CsmRouteDeps, 'outils' | 'agence'> | null = gatewayAide && config.CSM_MODELE !== '' ? {
    seances: new PgSeanceCsmStore(pool),
    budget: {
      enveloppes: new PgEnveloppeCsmStore(pool),
      plafondEuros: config.CSM_ENVELOPPE_EUROS,
      facturation: {
        acces: (t: string) => accesCreditIa.acces(t),
        commissionPour: commissionDeLEspace,
        tauxEurParDollar: config.EUR_PER_USD,
        debiter: async (t: string, montant: number, note: string) => { await credits.debiter(t, montant, { note }); },
      },
    },
    // Le client entier : `completer` lit `this` (CLAUDE.md, une méthode s'appelle sur son objet).
    modele: gatewayAide,
    nomDuModele: config.CSM_MODELE,
    appUrl: config.APP_URL,
    // La page de réservation de l'équipe, sous une demande au Support (4.6 a) ; vide ou invalide : aucun bouton.
    lienRendezVous: lienRendezVousCsm,
    paroleDe: adresses.parole,
    deviseDe,
    // La personne est là : toute écriture qui a son écran passe (parité des deux CSM, lot 1, `PolitiqueCsm`).
    politique: { mode: 'console' },
    journaliser: (message: string, detail: Record<string, unknown>) => journaliser('error', message, detail),
  } : null;
  /** L'exécuteur des outils du CSM que `buildServer` remet au suivi (6.2), sur le câblage MCP de la séance de la console. */
  let outilsDuSuivi: ExecuteurOutilsCsm | null = null;

  // Devenir une agence, sans payer (0384), puis ce que son crédit paie (0389).
  const depsAgence: AgenceRouteDeps = {
    enVente: async (payeur) => config.AGENCES_EN_VENTE && paiementDeLaConsole.stripe !== null && await paiementDeLaConsole.payeurAutorise(payeur),
    agence: async (tenant) => {
      const c = await agencesStore.contexte(tenant, null);
      return c && { nom: c.agence.nom, suspendue: c.agence.suspendueLe !== null, options: c.agence.options };
    },
    choisirOption: (tenant, option, prise) => comptesAgence.choisirOption(tenant, option, prise),
    ouvrir: (tenant) => comptesAgence.ouvrir(tenant),
    prevenir: (texte) => { void sendTelegram(`[mba-${NOM_API}] ${texte}`); },
    compte: (tenant) => comptesAgence.compte(tenant),
    historique: (tenant, periode) => historiqueDeLAgence(pool, tenant, periode),
    couts: (tenant, periode) => coutsDeLAgence(pool, tenant, periode),
    refus: (tenant) => refusDevenirAgence(devenirAgence, tenant),
    invaliderOffre: (tenant) => offres.invalider(tenant),
    audit: auditSink,
  };
  // Les espaces marchands d'une agence (0367) : la MÊME invitation que Compte & équipe.
  const depsClientsAgence: ClientsAgenceRouteDeps & DepsAgenceMcp['gestes'] = {
    agences: agencesStore, marques: marquesStore, domaineAgences: config.DOMAINE_AGENCES,
    ouvrirAdresse: (nom) => ouvrirAdresse({ jeton: config.VERCEL_JETON, projet: config.VERCEL_PROJET, equipe: config.VERCEL_EQUIPE }, nom),
    renvoyerAdresse: (nom, vers) => renvoyerAdresse({ jeton: config.VERCEL_JETON, projet: config.VERCEL_PROJET, equipe: config.VERCEL_EQUIPE }, nom, vers),
    fermerAdresse: (nom) => fermerAdresse({ jeton: config.VERCEL_JETON, projet: config.VERCEL_PROJET, equipe: config.VERCEL_EQUIPE }, nom),
    prevenir: (texte) => { void sendTelegram(`[mba-${NOM_API}] ${texte}`); }, invitation: { users: userStore, ...invitationDeLaConsole }, audit: auditSink,
    invaliderOffre: (tenant) => offres.invalider(tenant),
    remonterCle: (tenant) => {
      if (provisionCle) void travauxEnVol.suivre(remonterPlafondApresRecharge(provisionCle, tenant));
    },
    ligne: {
      enVente: fenetreDuPartenaire.solutionId !== '',
      numeroAvecCarte: (client) => numeroAvecCarte(fenetreDuPartenaire, client),
      recharger: (tenant, client, corps, payeur) => ouvrirAchatCreditWhatsapp(achatCreditWhatsapp, client, corps, payeur, 'console', tenant),
    },
  };

  const app = buildServer({
    /**
     * 🔴 Le compteur des plafonds de débit, PARTAGÉ par toutes les copies de l'API (migration 0186). Oublié,
     * `buildServer` retomberait sur un compteur en mémoire : chaque copie servirait alors chaque plafond pour elle
     * seule, sans erreur. `tests/debit-cablage.test.ts` tient cette ligne.
     */
    debit: compteurDebit,
    /** L'offre de chaque espace (lot 6) : l'étape d'offre des modules gardés. Absente, tout serait ouvert. */
    offres,
    // La vue de l'offre pour la console, et l'Entreprise posée par l'exploitation (lot 6).
    offre: { vue: vueOffre },
    opsOffre: {
      store: offresStore, invalider: (tenant) => offres.invalider(tenant), audit: auditSink,
      // Les gestes après la pose ou le retrait d'une offre à la main (spec Business) : aucun n'écrit chez Stripe.
      gestes: {
        passageBusiness: (tenant) => surPassageEnPro(numeroInclus, tenant, { arreterLeNumeroSeul: false }),
        // L'entrée en Entreprise (illimitée, son Crédit WhatsApp ne refuse plus rien) : les campagnes en pause faute de
        // crédit repartent.
        reprendreCreditWhatsapp: (tenant) => numeroDelieStore.leverPausesCreditWhatsapp(tenant),
        // Le complément d'abord, puis le plafond de la clé de l'espace en arrière-plan, comme le crédit offert au premier
        // numéro (`creerOffreDeBienvenue`) : Vercel peut prendre 30 s, l'écran de /ops ne l'attend pas.
        completerCredit: async (tenant) => {
          const offert = await esCredentialsStore.completerCreditBusiness(tenant);
          if (offert > 0 && provisionCle) {
            void travauxEnVol.suivre(remonterPlafondApresRecharge(provisionCle, tenant)).catch((err: unknown) => {
              journaliser('error', 'plafond gateway non remonte apres le complement du Business', { err, tenantId: tenant });
            });
          }
          return offert;
        },
        finOffreManuelle: (tenant, finiLe) => surFinDeLOffreManuelle(numeroInclus, { tenantId: tenant, finiLe }),
        // L'option du Crédit WhatsApp sans offre qui y donne droit (lot 4a) : résiliée, ses lignes arrêtées.
        finDeDroitOption: (tenant) => finDeDroitOption(finDeDroitDeLOption, tenant, 'fin_de_droit'),
        // Les packs de contacts du Business, à sa sortie (2026-11-26) : leur abonnement résilié, sans remboursement.
        finDeDroitPacks: (tenant) => finDeDroitPacks(finDeDroitDesPacks, tenant, 'fin_de_droit'),
        // La conversion dite au client (lot C du Crédit WhatsApp) : un Business confirmé.
        signalerConversion: (tenant) => signalerConversion(conversionDeLaConsole, tenant),
        // L'IA d'une Entreprise réglée : les alertes du mois réarmées tout de suite ; la clé remontée en arrière-plan, comme
        // le complément du Business (Vercel peut prendre 30 s). Un échec se journalise, et le balayage horaire la reprend
        // et alerte s'il échoue aussi.
        reglerIaEntreprise: async (tenant) => {
          await accesCreditIa.oublierAlertesDuMois(tenant);
          if (provisionCle) {
            void travauxEnVol.suivre(remonterPlafondCle(provisionCle, tenant)).catch((err: unknown) => {
              journaliser('error', 'plafond gateway non remonte au reglage de l IA d une Entreprise', { err, tenantId: tenant });
            });
          }
        },
      },
    },
    offrePaiement: {
      audit: auditSink,
      ouvrir: (tenant, periodicite, payeur, formule) => ouvrirPro(proDeLaConsole, tenant, periodicite, payeur, 'offre', formule),
      portail: (tenant, payeur) => ouvrirPortailPro(proDeLaConsole, tenant, payeur),
      essai: (tenant, formule) => ouvrirEssai(essaiOffreDeLaConsole, tenant, formule),
      abandonnerEssai: (tenant) => abandonnerEssai(essaiOffreDeLaConsole, tenant),
      devises,
      // Rendre le numéro fourni à la fin du Pro (lot 6, B2b).
      rendreLeNumero: (tenant, rendre) => abonnementsOffre.rendreLeNumero(tenant, rendre),
      // Sièges, packs, résiliation, démarrage, factures et tarif : les MÊMES fonctions que le oui de Claude (B10, livraison 6a).
      ...offreDeLaConsole,
    },
    // La suppression définitive d'un espace (RC8).
    opsSuppression: suppressionEspace,
    // Les agences (0367) : ouvrir, régler, suspendre, retirer une marque.
    opsAgences: {
      agences: agencesStore, marques: marquesStore, domaineAgences: config.DOMAINE_AGENCES,
      invaliderOffre: (tenant) => offres.invalider(tenant), audit: auditSink },
    // Les comptes à plusieurs numéros (lot 2) : réunir deux espaces sous une formule, détacher un numéro.
    opsComptes: { comptes: new PgGestionDesComptes(pool, offresSansCache), invaliderOffre: (tenant) => offres.invalider(tenant), audit: auditSink },
    // La duplication d'un scénario entre espaces (lot 1).
    opsDuplication: duplicationScenario,
    /**
     * L'alerte d'exploitation : les quotas quotidiens de l'API publique la lèvent quand leur compteur ne répond pas (les
     * appels passent alors, les quotas ne sont plus tenus). Absente, elle partirait seulement dans le journal.
     */
    alerter: (texte) => { void sendTelegram(`[mba-${NOM_API}] ${texte}`); },
    mesureLatence,
    ...(config.DOMAINE_AGENCES === '' ? {} : { consoleDuMarchand: adresses.consoleDuMarchand }),
    mesureEspaces,
    /**
     * 🔴 Surveillance de `/ops`, qui ouvre la lecture de toutes les conversations de tous les clients alors
     * que Fastify tourne sans journal d'accès. L'accès est nominatif et exige le second facteur ; ses refus
     * restent rendus visibles. `sendTelegram` est un no-op sans Telegram : la surveillance journalise alors,
     * sans alerter. Compte et repos partagés par les copies : une alerte pour toutes, au seuil de toutes.
     */
    surveillanceOps: surveillerOps({
      alerter: (m) => { void sendTelegram(`[mba-${NOM_API}] ${m}`); },
      // eslint-disable-next-line no-console
      journaliser: (m) => { console.warn(m); },
      compteur: compteurDebit,
      verrous: verrousCourts,
    }),
    // Origines autorisées à appeler l'API depuis un navigateur. Vide -> aucun en-tête CORS. Les deux règles
    // qui la rendent sûre : `src/server.ts`.
    corsOrigins: config.CORS_ORIGINS.split(',').map((o) => o.trim()).filter((o) => o !== ''),
    queue: queueReception,
    rangerHistorique: async (m) => {
      const range = await historiques.ranger(m);
      // Le carnet d'adresses arrive à chaque contact modifié sur le téléphone, longtemps après l'import : seul l'historique
      // écarté se dit.
      if (!range && m.champ === 'history') journaliser('info', 'historique_whatsapp_ecarte', { phoneNumberId: m.phoneNumberId });
    },
    // Readiness : `select 1` (timeout court 2 s) -> /health 503 si la DB est injoignable. /live reste trivial.
    checkReadiness: makeDbReadinessCheck(pool, 2000),
    auth: {
      /**
       * L'acteur est le compte visé, pas l'auteur : personne n'est authentifié sur une connexion échouée.
       * L'email est donc résolu depuis ce compte, comme le fait `auditSink` pour un acteur ordinaire.
       */
      auditConnexion: async (tenant, userId, cause) => {
        const email = (await userStore.getSessionUser(userId))?.email ?? null;
        await auditStore.record(tenant, { userId, email }, 'connexion.echouee', { kind: 'user', id: userId }, { cause });
      },
      // Connexions réussies et gestes sur le mot de passe (lot J1 du plan 2026-12-07). Une flèche : le store est une
      // classe, une méthode détachée perdrait son `this`.
      journalCompte: (userId, action, detail, portee) => auditStore.recordPourCompte(userId, action, detail, portee),
      users: new PgUserAuthStore(pool),
      secret: config.AUTH_SECRET,
      // Re-vérif par requête : compte révoqué/supprimé -> 401 immédiat, rôle frais depuis la base.
      // Un rappel et non une tranche : c'est `makeRequireAuth` (`src/server.ts`) qui le consomme.
      // 🔴 Le gel des membres en trop (lot 6, B2a) : la garde refuse en 402 un membre au-delà des limites de l'offre.
      // Les deux lectures en parallèle : la base est loin, et l'Inbox relit toutes les 4 s.
      getUserState: async (userId, tenant) => {
        // Le rôle EFFECTIF (spec du 2026-10-27) : en Pro, tout membre est administrateur ; l'offre en cache, déjà lue par le gel.
        const [s, horsOffre, o] = await Promise.all([
          userStore.getAuthState(userId), gelMembres.horsOffre(tenant, userId), offres.offreDe(tenant),
        ]);
        return s && { ...s, role: roleEffectif(o.offre, s.role), horsOffre };
      },
      // Inscription libre, reset et changement de mot de passe, liaison Google par adresse.
      comptes: userStore,
      tokens: authTokenStore,
      appUrl: config.APP_URL,
      consoleDuCompte: (origine, espaces) => adresses.consoleDuCompte(origine, espaces),
      signatureDeLaConsole: (laConsole) => adresses.signatureDeLaConsole(laConsole),
      espacesDeLaPage: (origine, espaces) => adresses.espacesDeLaPage(origine, espaces),
      resetTtlMs: config.RESET_TOKEN_TTL_MS,
      // Se connecter avec Google : client public (bouton front) + vérif serveur du jeton ID + liaison par email.
      googleClientId: config.GOOGLE_CLIENT_ID,
      verifyGoogle: (idToken) => verifyGoogleIdToken(idToken, config.GOOGLE_CLIENT_ID),
      ...(sendAuthEmail ? { sendEmail: sendAuthEmail } : {}),
      pub: pubInscription,
      // Le défi Turnstile si sa clé secrète est posée (la demande d'un lien d'inscription, lot identité B, et le filet
      // plein d'un essai de mot de passe, lot E de l'audit), l'alerte du total horaire des liens, et ce total (0 : aucun
      // refus).
      ...(turnstile ? { turnstile } : {}),
      alerter: async (texte) => { await sendTelegram(`[mba-${NOM_API}] ${texte}`); },
      inscriptionPlafondHeure: config.INSCRIPTION_PLAFOND_HEURE,
      // Le second facteur : exigé des admins d'un espace qui l'exige (`facteurExigeSql`), à la connexion, à l'inscription
      // et à l'invitation ; toujours exigé de l'exploitation.
      mfa: mfaStore,
      opsEmails,
      auditMfa: async (identityId, action, detail) => { await auditParIdentite(identityId, action, detail); },
    },
    import: {
      contacts: contactStore,
      userFields: fieldStore,
      defaultCountry: config.DEFAULT_COUNTRY as CountryCode,
      audit: auditSink,
      // Les collections lues du volet Shopify (segments Shopify enrichis, lot 6a) : le MÊME objet que `get_shopify_state`.
      collections: gestionShopify.collections,
      // Les étiquettes Shopify lues (lot 6b) : le MÊME objet que la carte et `get_shopify_state`.
      etiquettesShopify: gestionShopify.etiquettes,
      // Les segments Klaviyo lus (lot B2) : le MÊME câblage que la carte Klaviyo et `get_klaviyo_state`.
      klaviyo: depsKlaviyo,
      // L'annonce du critère « commande et dernière analyse » (lot 7b) : seulement à l'offre qui a l'analyse.
      fonctions: async (t) => (await offres.offreDe(t)).droits.fonctions,
    },
    // Le MÊME objet que les campagnes de l'assistant (`mcp.campagnes`, plus bas) : un seul câblage, une seule vérité.
    campaigns: depsCampagnes,
    // Redirection publique des liens tracés. Le tenant vient du code retrouvé en base, jamais de l'URL.
    links: {
      liens: trackedLinkStore,
      // Le clic attribué devient un signal. L'espace vient du lien, comme pour le clic.
      signalerClic: (tenant, contactId, code) => emetteur.emettreSignal(tenant, signalDuClic(contactId, code)),
      marquerLienCalendly: (tenant, contactId, url) => marqueurCalendly.parFiche(tenant, contactId, url),
      /**
       * La sortie « A clique sur le lien » d'un bloc de scenario (2026-11-30) : le clic fait repartir le parcours qui
       * attend sur le bloc. Le numero WhatsApp vient de la fiche (`waIdOfContact`, la regle de routage de reference) :
       * la redirection ne connait que l'identifiant du contact, porte par le jeton de l'adresse. Fiche masquee ou sans
       * numero -> rien a reveiller, et `advance` n'est pas appele.
       */
      reveillerSurClic: async (tenant, contactId, code, cible) => {
        const waId = await contactStore.waIdOfContact(tenant, contactId);
        return waId === null ? false : workflowRuntime.executor.lienTraceClique(tenant, waId, code, cible);
      },
      // Le signal part après le 302 : l'arrêt de cette copie l'attend avant de fermer la file.
      enVol: travauxEnVol,
    },
    // Le script public de la bulle WhatsApp. L'espace vient du widget retrouvé par son code ; le numéro est celui
    // que l'écran Accueil affiche, et son état (délié ou non) décide de la bulle grisée.
    widgetPublic: {
      widgets: widgetStore,
      ...presentationDesWidgets,
      budgetInconnus: new RateLimiter(config.CODES_INCONNUS_PAR_MINUTE, 60_000),
      chat: async (w) => (ouvreLeChat(w)
        ? { page: adresseDuPanneau(await adresses.api(w.tenantId), w.code), cle: cleDeStockage(w.tenantId, config.AUTH_SECRET) }
        : null),
    },
    // Le chat du site (lot 2), que cette bulle ouvre quand le widget le demande. Un message du visiteur part au worker
    // (`chat-site-entrant`) ; la porte ne lit que son fil.
    chatSite: {
      widgets: widgetStore,
      ...presentationDesWidgets,
      ouvre: ouvreLeChat,
      // 🔴 Celui que le widget peut lancer, et lui seul : montrer le premier message d'un autre promettrait une suite qui ne part pas.
      scenario: async (tenant, id) => {
        const wf = await workflowStore.getById(id, tenant);
        return etatDuScenario(wf) === 'ok' ? wf!.graph : null;
      },
      lecture: new PgLectureDuSite(pool),
      reprise: creerRepriseDeLEquipe(settingsStore),
      formulaire: (tenant, flowId) => flowStore.getById(flowId, tenant),
      // La place d'un visiteur connaît le gel d'un numéro (`creerPlaceDuVisiteur`) ; le magasin, appelé sur son objet.
      contacts: { aUnePlace: creerPlaceDuVisiteur({ gel: gelNumeros, contacts: contactStore }), findIdByWaId: (tenant, waId) => contactStore.findIdByWaId(tenant, waId) },
      suites: suitesDuSite,
      rangerPiece: magasinObjets !== null && config.CHAT_SITE_FICHIERS_MO > 0
        ? (piece) => documentsContact.deposerPiece(piece, config.CHAT_SITE_FICHIERS_MO * 1024 * 1024)
        : null,
      queue,
      secret: config.AUTH_SECRET,
      defi: turnstile && config.TURNSTILE_SITE_KEY ? { cleDuSite: config.TURNSTILE_SITE_KEY, verificateur: turnstile } : null,
      plafonds: {
        messagesParMinute: config.CHAT_SITE_MESSAGES_PAR_MINUTE,
        messagesParJour: config.CHAT_SITE_MESSAGES_PAR_JOUR,
        fichiersParJour: config.CHAT_SITE_FICHIERS_PAR_JOUR,
        nouveauxParReseau: config.CHAT_SITE_NOUVEAUX_PAR_RESEAU,
        nouveauxParEspace: config.CHAT_SITE_NOUVEAUX_PAR_ESPACE,
      },
      budgetInconnus: new RateLimiter(config.CODES_INCONNUS_PAR_MINUTE, 60_000),
      lectures: new RateLimiter(180, 60_000),
      mediatheque: rcsMediaStore,
      telecharger: telechargerEnteteProduction,
    },
    // Les mêmes widgets, côté console : l'objet que les outils MCP reçoivent aussi (`v1.mcp`).
    widgets: widgetsDeLaConsole,
    // Réception publique des webhooks entrants. L'appelant est un outil tiers : le tenant vient du code, et
    // l'écriture du contact passe par `upsertContactsFromApi`, le chemin partagé avec la console.
    webhookEntrant: {
      limiter: new RateLimiter(config.WEBHOOK_IN_RATE_LIMIT_MAX, config.WEBHOOK_IN_RATE_LIMIT_WINDOW_MS),
      budgetInconnus: new RateLimiter(config.CODES_INCONNUS_PAR_MINUTE, 60_000),
      webhooks: webhookStore,
      trouverWaId: async (tenant, waId) => ((await contactStore.findIdByWaId(tenant, waId)) ? waId : null),
      ecrireContact: async (tenant, entree) => {
        const [res] = await upsertContactsFromApi(
          tenant,
          [{
            phone: entree.phone,
            fields: entree.fields,
            ...(entree.name ? { name: entree.name } : {}),
            ...(entree.optIn ? { optIn: true, optInSource: entree.optInSource } : {}),
          }],
          // Un champ invalide ne fait plus perdre le contact (décision de Julien du 2026-10-14) : il est laissé de côté et nommé.
          { contacts: contactStore, fields: fieldStore, champsInvalides: 'ignorer' },
        );
        // Un seul item entré, donc un seul résultat. L'absence de résultat serait un bug d'`upsertContactsFromApi`,
        // pas un cas métier : on le traite comme un refus plutôt que de laisser passer un succès imaginaire.
        if (!res) return { statut: 'error' as const, raison: 'contact non écrit' };
        return res.status === 'error'
          ? { statut: 'error' as const, ...(res.reason ? { raison: res.reason } : {}) }
          : { statut: res.status, ...(res.champsRefuses ? { champsRefuses: res.champsRefuses } : {}) };
      },
      publish: async (tenantId, event) => {
        await enfilerEvenementAutomation(queue, { tenantId, event } satisfies AutomationEventJob);
      },
    },
    webhooksAdmin: {
      audit: auditSink,
      webhooks: webhookStore,
      baseUrl: adresses.api,
    },
    templates: depsModeles,
    inbox: {
      // Les dépendances de la réponse (fenêtre, désabonnement, envoi, trace, prise du fil) : `depsRepondre`, dont
      // `inbox`, le dépôt des conversations que les routes lisent aussi.
      ...depsRepondre,
      // La pièce jointe de l'Inbox (2026-12-09) : l'envoi de `send_message`, et le dépôt d'un fichier de la médiathèque.
      envoyerMessage,
      emails: {
        fils: filsEmail,
        preparer: (tenant, boite) => emailResolver.prepareSend(tenant, boite),
        domaine: (tenant) => adresses.domaineReponses(tenant, config.EMAIL_REPONSES_DOMAINE),
        lirePiece: async (tenant, media) => {
          const code = codeDePiece(media);
          return code === null ? null : documentsContact.lirePiece(tenant, code, config.MEDIA_ENTRANT_TAILLE_MAX_KO * 1024);
        },
      },
      preparerFichier: workflowRuntime.prepareFichierDuBloc,
      audit: auditSink,
      ouvrirConversation: ouvrirConversationInbox,
      guet: new PgGuetInbox(pool),
      // La prise d'une conversation du pot commun par un agent : le réglage de l'espace qui l'autorise.
      agentsPeuventPrendre: async (tenant) => (await settingsStore.get(tenant)).agentsPeuventPrendre,
      /**
       * La traduction des conversations. Les deux membres sont montés ensemble ou pas du tout : sinon la
       * console proposerait un bouton qui rendrait 503, ou croirait la traduction branchée.
       */
      ...(traducteur ? {
        traducteur,
      } : {}),
      /**
       * Variables d'un template résolues sur la fiche du contact ouvert, avec le libellé du champ qui les
       * alimente. Même résolution que l'envoi réel (`resolveHintParams` + les indices posés à la création du
       * template) : l'écran montre exactement ce qui partira.
       */
      resolveTemplateParams: async (tenant, waId, tpl) => {
        const hints = await templateHintStore.get(tenant, tpl.name, tpl.language);
        const contact = await contactStore.getResolvableByPhone(tenant, waId);
        const { values } = resolveHintParams(hints, tpl.count, contact ?? {}, { now: new Date() });
        // Le libellé dit d'où vient la valeur : sans lui, une variable pré-remplie « Julien » ne se distingue
        // pas d'une valeur tapée à la main, et l'opérateur ne sait pas ce qui changera pour le contact suivant.
        const parPosition = new Map(hints.map((h) => [h.position, h.source]));
        const labels = Array.from({ length: tpl.count }, (_, i) => {
          const src = parPosition.get(i + 1);
          if (!src) return '';
          if (src.type === 'now') return 'date du jour';
          if (src.type === 'literal') return 'texte fixe';
          return src.key ?? '';
        });
        return { values, labels };
      },
      /**
       * Envoi d'un message RCS depuis l'inbox, par le même chemin que `POST /v1/messages/rcs`
       * (`envoyerRcsLibre`), origine `humain`. Chaque refus porte sa raison, destinée à l'opérateur.
       * 🔴 Le STOP RCS s'applique, par le point de passage unique de l'envoi ; la garde de consentement,
       * celle du désabonnement général et le cache de joignabilité ne s'appliquent pas à un opérateur.
       */
      sendRcsFromInbox: async (tenant, waId, contenu) => {
        const issue = await envoyerRcsLibre(depsRcsLibre, tenant, waId, contenu, 'humain');
        return 'refus' in issue ? { refus: phraseOperateur(issue.refus) } : issue;
      },
      /**
       * Les deux boutons de contrôle du fil de l'Inbox, « Reprendre la main » (le contact quitte la liste de l'agent
       * de Meta) et « Rendre la main » (il y entre, puis `release`) : Meta d'abord, notre état ensuite, dans le module
       * (`src/inbox/fil.ts`). Un refus de Meta devient un 409 lisible dans la route (Cloudflare mange le corps des 5xx).
       */
      reprendreLaMain: fil.reprendreLaMain,
      releaseControl: fil.rendreLaMain,
      /**
       * Lancement d'un scénario depuis l'Inbox (type `inbox`, `src/workflow/lancements.ts`) : la fenêtre ouverte
       * laisse le scénario ouvrir par un message rapide ou un formulaire, fermée elle garde ce que Meta refuserait
       * (131047) ; geste délibéré, il reprend le fil (l'opérateur le détient presque toujours) et ses étiquettes
       * publient. La fermeture du parcours en cours et les gardes vivent dans `runFrom`. `null` = scénario inconnu.
       */
      startWorkflow: (tenant, workflowId, waId, fenetreOuverte) =>
        workflowRuntime.lancements.lancer({ type: 'inbox', tenantId: tenant, workflowId, waId, fenetreOuverte }),
      // L'envoi d'un modèle par une personne : les mêmes instances que la carte HubSpot (`envoiModeleOperateur`).
      ...envoiModeleOperateur,
    },
    // Canal entrant depuis le connecteur HubSpot. Même secret partagé que le canal sortant (SERVICE_SECRET
    // côté connecteur) et même format de signature : pas de troisième schéma.
    ...(config.HUBSPOT_SERVICE_SECRET ? {
      hubspotEvents: {
        secret: config.HUBSPOT_SERVICE_SECRET,
        // Lot 3a du 2026-11-02 : la ligne « Automations HubSpot », puis la fiche d'un lead inconnu et les champs importés.
        // Lot 6b : seulement quand une LIGNE d'étape allumée du rayon `hubspot` correspond, sous l'offre qui relie HubSpot ;
        // chaque ligne est servie par son circuit (plus aucun événement pour le runner du Builder).
        automationsBranchees: async (t: string) => (await settingsStore.lireChoixHubspot(t)).automations,
        fonctions: async (t: string) => (await offres.offreDe(t)).droits.fonctions,
        etapesAllumees: (t: string, pipelineId: string, stageId: string) => lignesHubspot.etapesAllumees(t, pipelineId, stageId),
        estBloque: (t: string, waId: string) => contactStore.isBlockedByWaId(t, waId),
        resoudreFiche: (t: string, e164: string) => resoudreFiche(contactStore, t, { phone: e164 }, { creer: 'phone' }),
        champsDeclares: (t: string) => fieldStore.list(t),
        documents: recopieDocuments,
        ecrireChamps: (t: string, contactId: string, champs: ChampsFiche) => contactStore.ecrireChampsFiche(t, contactId, champs),
        servir: (t: string, e: EvenementDeLigne) => servirLigneHubspot(circuitHubspot, t, e),
      } satisfies HubspotEventRouteDeps,
      // La carte HubSpot lit, répond et rend la main (lot 2 de la reprise humaine) : le chemin d'envoi de la console,
      // tel quel (`depsRepondre`), et l'idempotence de `/v1/sends`.
      hubspotConversation: {
        secret: config.HUBSPOT_SERVICE_SECRET,
        fonctions: async (t: string) => (await offres.offreDe(t)).droits.fonctions,
        reponseBranchee: async (t: string) => (await settingsStore.lireChoixHubspot(t)).reponse,
        inbox: inboxStore,
        escaladeeLe: async (t: string, waId: string) => (await getEtatPassage(pool, t, waId))?.escaladeeLe ?? null,
        membres: (t: string) => userStore.list(t),
        repondre: depsRepondre,
        estBloque: (t: string, waId: string) => contactStore.isBlockedByWaId(t, waId),
        // Sous-lot « relancer » : un modèle quand la fenêtre est fermée, par le chemin de l'Inbox (`envoiModeleOperateur`).
        modeles: {
          branches: async (t: string) => (await settingsStore.lireChoixHubspot(t)).modeles,
          catalogue: listerModeles,
          indices: (t: string) => templateHintStore.listerParEspace(t),
          fiche: async (t: string, waId: string) => {
            const e = await contactStore.getContactStateByWaId(t, waId);
            return e ? { optIn: e.optIn, fiche: { phone_e164: e.phone, bsuid: e.bsuid, profile_name: e.name, fields: e.fields } } : null;
          },
          lire: async (t: string, name: string, language: string) => {
            try {
              const info = await workflowRuntime.templateVarInfo(t, name, language);
              return {
                verdict: verdictModele(info, language),
                carrousel: !!info?.carousel,
                entete: info?.headerMediaUrl && info.headerFormat ? { url: info.headerMediaUrl, format: info.headerFormat } : null,
              };
            } catch (err) {
              // Comme `/v1/sends` : une panne de lecture est « illisible », jamais « utility », et elle se trace.
              journaliser('error', 'hubspot_modele_illisible', { err, tenantId: t });
              return { verdict: { statut: 'illisible' as const }, carrousel: false, entete: null };
            }
          },
          preparerEntete: (t: string, url: string) => workflowRuntime.prepareHeaderMedia(t, url),
          // `prisEnEcrivant` appelé sur son objet (la règle `unbound-method`, `eslint.config.mjs`).
          envoi: {
            ...envoiModeleOperateur, repo, estDesabonne: depsRepondre.estDesabonne,
            takeControl: (t, waId, par) => fil.prisEnEcrivant(t, waId, par), inbox: inboxStore,
          },
          // Plus bas que les réponses : un modèle est facturé par Meta (décision D). Base muette : laisse passer.
          plafond: new PlafondPartage(compteurDebit, {
            nom: 'hubspot.modeles', max: config.HUBSPOT_MODELES_PAR_MINUTE, dureeMs: 60_000, siLaBaseEchoue: 'laisser-passer',
          }),
        },
        idempotence: idempotencyStore,
        fil,
        // Lot 3 : les réponses par personne et par espace, au total des copies. Base muette : laisse passer (la réponse
        // elle-même a besoin de la base ; le plafond borne une rafale, il ne garde pas une porte d'attaque).
        plafondReponses: new PlafondPartage(compteurDebit, {
          nom: 'hubspot.reponses', max: config.HUBSPOT_REPONSES_PAR_MINUTE, dureeMs: 60_000, siLaBaseEchoue: 'laisser-passer',
        }),
        lienConversation,
        // Lot 4 : la page « Messaging Me » de HubSpot. La ligne est le numéro principal de l'espace (`etatLigneHubspot`).
        ligneHubspot: async (t: string) => etatLigneHubspot(await phoneStatusStore.getPhoneNumber(t)),
        aTraiter: new PgATraiterHubspot(pool),
        // Lot 2 de l'Inbox HubSpot : une réponse tapée dans l'Inbox, marquée, n'est pas republiée par le balayage.
        inboxHubspot: new PgInboxHubspotStore(pool),
      } satisfies HubspotConversationDeps,
      // L'action de workflow « Envoyer un modèle WhatsApp » (cadrage du 2026-10-27, lot 1) : le cœur d'envoi public, câblé
      // comme pour Shopify (`options` transmises : Service seulement, sans campagne vide), et ses propres plafonds,
      // minute et jour de Paris comptés ensemble (décision 9). Base muette : laisse passer (l'envoi lui-même a besoin de
      // la base, la clé d'idempotence n'est jamais prise sans elle). Tenu par `tests/hubspot-workflow-cablage.test.ts`.
      hubspotWorkflow: {
        secret: config.HUBSPOT_SERVICE_SECRET,
        fonctions: async (t: string) => (await offres.offreDe(t)).droits.fonctions,
        workflowsBranches: async (t: string) => (await settingsStore.lireChoixHubspot(t)).workflows,
        ligneHubspot: async (t: string) => etatLigneHubspot(await phoneStatusStore.getPhoneNumber(t)),
        filiere: (t: string) => comptesApplication.filiereDe(t),
        envoyer: (tenant, corps, compter, options) => lancerEnvoiPublic(depsEnvois, tenant, corps, undefined, compter, options),
        plafonds: plafondsDesWorkflows(compteurDebit, { parMinute: config.HUBSPOT_WORKFLOWS_PAR_MINUTE, parJour: config.HUBSPOT_WORKFLOWS_PAR_JOUR }),
        catalogue: listerModeles,
        nomEspace: (t: string) => opsStore.getTenantName(t),
        // L'action « Lancer un scénario » (cadrage du 2026-10-29) : les scénarios en ligne, et la conversation tenue par
        // un opérateur (décision 3), relue comme le fait la reprise `saufOperateur` (`src/inbox/fil.ts`).
        // Lot 6b (décision 41) : seulement les scénarios en ligne du rayon HubSpot qu'une ligne « lancés par un workflow »
        // allumée vise ; un scénario du Builder choisi dans un ancien workflow ressort en `scenario_refuse`.
        scenariosPublies: (t: string) => scenariosLancesParWorkflow(workflowStore, lignesHubspot, t),
        conseillerEnMain: async (t: string, waId: string) => (await inboxStore.getControlOwner(t, waId)) === 'app_human',
        // L'action « Lancer un scénario (transaction) » (cadrage du 2026-10-29, décision 8) : le modèle d'ouverture rempli
        // dans la route, par les sources posées sur le modèle, sur la fiche lue comme le fait le scénario (`varsDuContact`).
        sourcesDuModele: (t: string, name: string, language: string) => templateHintStore.get(t, name, language),
        ficheParNumero: (t: string, waId: string) => contactStore.getResolvableByPhone(t, waId),
        // Les champs HubSpot choisis (lot 2 du 2026-11-02) : seule une clé déclarée dans l'espace s'écrit sur la fiche.
        champsDeclares: (t: string) => fieldStore.list(t),
        documents: recopieDocuments,
      } satisfies HubspotWorkflowDeps,
    } : {}),
    /**
     * La recharge du crédit IA par Stripe (`src/http/credit-stripe.ts`). Toujours montée : sans clé, elle rend 503,
     * que la console lit comme « recharge pas encore disponible ». Le retour de Stripe se fait sur la page Crédit IA
     * de la console (ou sur la page publique « paiement reçu » pour un paiement ouvert par Claude, `buy_credit`), jamais
     * sur l'API : il ne crédite rien, il fait relire le solde.
     */
    creditPaiement: paiementDeLaConsole,
    creditWhatsapp: creditWhatsappDeLaConsole,
    // Le rapport de la tâche cloud sur un incident (plan 2026-11-21, lot 3), monté seulement avec son jeton.
    ...(config.INCIDENTS_RAPPORT_TOKEN ? {
      incidentsRapport: {
        token: config.INCIDENTS_RAPPORT_TOKEN,
        incidents: new PgIncidentsStore(pool, config.PGBOSS_SCHEMA),
        envoyer: async (texte: string, boutons?: ReadonlyArray<{ texte: string; donnee: string }>) => {
          const r = await envoyerTelegramDetaille(texte, { boutons });
          return { parti: r.issue === 'recue', ...(r.detail ? { detail: r.detail } : {}) };
        },
      },
    } : {}),
    // La décision prise dans Telegram (plan 2026-11-21, lot 4), montée seulement avec le jeton du webhook du bot.
    ...(config.TELEGRAM_WEBHOOK_SECRET && config.TELEGRAM_CHAT_ID ? {
      incidentsDecision: {
        secret: config.TELEGRAM_WEBHOOK_SECRET,
        auteur: config.TELEGRAM_CHAT_ID,
        incidents: new PgIncidentsStore(pool, config.PGBOSS_SCHEMA),
        declencher: creerDeclencheur({ url: config.INCIDENTS_DECLENCHEUR_URL, token: config.INCIDENTS_DECLENCHEUR_TOKEN }),
        accuser: repondreClic,
      },
    } : {}),
    // Le pont du code (lot 3a), monté seulement avec son secret : une signature sans secret ne prouverait rien.
    ...(config.OTP_PONT_SECRET ? {
      otpPont: { secret: config.OTP_PONT_SECRET, numeros: numerosFournis, transcrire: transcrireAppelOtp },
    } : {}),
    // Le webhook de Stripe, monté seulement avec son secret (une signature sans secret ne prouverait rien). La
    // configuration refuse de démarrer avec le secret sans la clé, ou l'inverse : monté, il connaît donc le mode.
    ...(config.STRIPE_WEBHOOK_SECRET ? {
      stripeWebhook: {
        secret: config.STRIPE_WEBHOOK_SECRET,
        livemode: estCleLive(config.STRIPE_SECRET_KEY),
        paiements: stripeStore,
        // L'e-mail aux admins d'un renouvellement refusé (lot 7), une fois par facture.
        paiementRefuse,
        suivreDevise: (tenantId: string, devise: Devise) => devises.suivre(tenantId, devise),
        // La conversion de nos publicités (pixel, lot 2) : le premier paiement réel de l'offre, une fois par espace.
        signalerPro: (p: { tenantId: string; montantCentimes: number; devise: string }) =>
          emetteurConversions.signaler({ evenement: 'Subscribe', tenantId: p.tenantId, valeurCentimes: p.montantCentimes, devise: p.devise }),
        // La conversion dite au client (lot C du Crédit WhatsApp) : chaque facture de période payée du Pro, une fois par espace.
        signalerConversion: (tenantId: string) => signalerConversionDuPro(conversionDeLaConsole, tenantId),
        // 🔴 Le plafond de la clé de modèle suit l'achat, exactement comme après une recharge par `/ops` : sinon le
        // client paie et Vercel le coupe au plafond d'avant. La route répond sans l'attendre : l'arrêt du processus,
        // lui, l'attend (`travauxEnVol`), pour ne pas couper l'appel à Vercel en route.
        apresCredit: (tenantId: string) => travauxEnVol.suivre((async () => {
          if (!provisionCle) return;
          await remonterPlafondApresRecharge(provisionCle, tenantId);
        })()),
        // Après un achat du Crédit WhatsApp : les campagnes en pause faute de crédit repartent (jamais le plafond du
        // crédit IA). Le balayage horaire du worker rattrape un échec.
        apresCreditWhatsapp: (tenantId: string) => travauxEnVol.suivre((async () => {
          await numeroDelieStore.leverPausesCreditWhatsapp(tenantId);
        })()),
        // L'abonnement du numéro fourni (lot 3c, livraison B) : le magasin, et Julien prévenu sur Telegram (ne lève jamais).
        numero: {
          enregistrer: (a) => abonnementsNumero.enregistrer(a),
          // Les QUATRE paramètres : le dernier dit si l'échec porte sur une période déjà payée (lot 4).
          majStatut: (abonnementId, statut, periodeFin, finFactureEchouee) => abonnementsNumero.majStatut(abonnementId, statut, periodeFin, finFactureEchouee),
          // Lot 4 : la résiliation programmée, et les campagnes en pause sur la suspension reprises au paiement.
          noterFinPrevue: (abonnementId, fin) => abonnementsNumero.noterFinPrevue(abonnementId, fin),
          reprendreCampagnes: async (tenant) => { await numeroDelieStore.leverPausesSuspension(tenant); },
          // 🔴 La GRILLE, essai compris, et non `offreQuiInclutLeNumero` (lot 3, jaune 3 de la relecture du lot 2) : l'alerte
          // dit ce que fera la suspension, et la couverture SQL (`OFFRES_NUMERO_INCLUS`) couvre un Pro en essai. Un numéro
          // payé pendant l'essai et arrêté avant sa fin n'est pas coupé : l'alerte ne doit pas annoncer l'inverse.
          inclusDansLOffre: async (tenant) => (await offresSansCache.offreDe(tenant)).droits.limites.numeroInclus,
          // Lot 2 du 2026-11-17 : payé pendant l'essai du Pro, le numéro se déduit de sa première facture.
          deduireDeLEssai: (tenant, abonnementId) => surNumeroPayePendantLEssai(numeroInclus, tenant, abonnementId),
          alerter: async (texte) => { await sendTelegram(`[mba-${NOM_API}] ${texte}`); },
        },
        // Le Pro (lot 6, livraison B1) : son magasin, le cache de l'offre de CETTE copie vidé à chaque écriture (les autres
        // copies et le worker le relisent en moins de 30 s), Julien prévenu sur Telegram.
        pro: {
          enregistrer: (a) => abonnementsOffre.enregistrer(a),
          majStatut: (abonnementId, statut, periodeFin, finFactureEchouee) => abonnementsOffre.majStatut(abonnementId, statut, periodeFin, finFactureEchouee),
          modifier: (abonnementId, m) => abonnementsOffre.modifier(abonnementId, m),
          finir: (abonnementId, raison, finiLe) => abonnementsOffre.finir(abonnementId, raison, finiLe),
          vivant: (tenant) => abonnementsOffre.vivant(tenant),
          invalider: (tenant) => offres.invalider(tenant),
          alerter: async (texte) => { await sendTelegram(`[mba-${NOM_API}] ${texte}`); },
          // Le numéro inclus (B2b) : au passage en Pro et à la fin du Pro.
          surPassageEnPro: (tenant, o) => surPassageEnPro(numeroInclus, tenant, o),
          terminerEssaiSansCarte: async (tenant) => { if (await essais.terminer(tenant)) offres.invalider(tenant); },
          surFinDuPro: (f) => surFinDuPro(numeroInclus, f),
          // La formule lue sur le prix (lot 1b du Solo) : les quatre prix de l'abonnement d'offre, jamais un siège ni un pack.
          formuleDe: (abonnementId) => abonnementsOffre.formuleDe(abonnementId),
          formuleDuPrix: (prix) => {
            if (prix === '') return null;
            if (prix === config.STRIPE_PRIX_SOLO_MOIS || prix === config.STRIPE_PRIX_SOLO_AN) return 'solo';
            if (prix === config.STRIPE_PRIX_PRO_MOIS || prix === config.STRIPE_PRIX_PRO_AN) return 'pro';
            return null;
          },
          // La descente en Solo (lot 1b) : le Solo créé sur la carte du Pro fini, enregistré comme le webhook le ferait.
          creerSoloApresDescente: (f) => creerSoloApresDescente({
            stripe: paiementDeLaConsole.stripe, prixSoloMois: config.STRIPE_PRIX_SOLO_MOIS, prixSoloAn: config.STRIPE_PRIX_SOLO_AN,
            enregistrer: (a) => abonnementsOffre.enregistrer(a),
            abonnementVivant: (tenant) => abonnementsOffre.vivant(tenant),
            invalider: (tenant) => offres.invalider(tenant),
            alerter: async (texte) => { await sendTelegram(`[mba-${NOM_API}] ${texte}`); },
          }, f),
          // Les sièges (livraison 7) : relus chez Stripe à chaque modification ; `null` tant qu'ils ne sont pas en vente.
          siegesChezStripe: (abonnementId) => siegesChezStripe(siegesDeLaConsole, abonnementId),
          // Les packs de contacts (2026-11-24), relus de même.
          packsContactsChezStripe: (abonnementId) => packsContactsChezStripe(packsContactsDeLaConsole, abonnementId),
          // L'abonnement relu chez Stripe : un événement en retard ne remet pas une fin retirée, ni n'ouvre un Pro impayé.
          abonnementChezStripe: (abonnementId) => abonnementChezStripe(gestionProDeLaConsole, abonnementId),
        },
        // L'option du Crédit WhatsApp (lot 4a) : ses places relues chez Stripe à chaque événement, ses lignes arrêtées à sa
        // fin, et sa fin de droit après celle du Pro.
        option: {
          enregistrer: (a) => optionsCreditWhatsapp.enregistrer(a),
          majStatut: (abonnementId, statut, periodeFin, finFactureEchouee) => optionsCreditWhatsapp.majStatut(abonnementId, statut, periodeFin, finFactureEchouee),
          noterPlaces: (abonnementId, places, finPrevueLe) => optionsCreditWhatsapp.noterPlaces(abonnementId, places, finPrevueLe),
          finir: (abonnementId, raison, finiLe) => optionsCreditWhatsapp.finir(abonnementId, raison, finiLe),
          vivante: (tenant) => optionsCreditWhatsapp.vivante(tenant),
          chezStripe: (abonnementId) => optionChezStripe(optionDeLaConsole, abonnementId),
          // L'arrêt retire l'attache du partenaire, la reprise la rattache (plan du 2026-11-12) : le même cycle partout.
          arreterLesLignes: (tenant) => arreterLesLignesEtLeursAttaches(cycleDeLAttache, tenant),
          illimite: async (tenant) => (await offresSansCache.offreDe(tenant)).offre === 'entreprise',
          relancerLesLignes: (tenant) => relancerLesLignesEtLeursAttaches(cycleDeLAttache, tenant),
          reprendreCampagnes: (tenant) => numeroDelieStore.leverPausesLigneCredit(tenant),
          resilier: (abonnementId) => resilierOptionChezStripe(optionDeLaConsole, abonnementId),
          // 🔴 Le cas voyage tel quel (`brancherFinDeDroit`) : une flèche à un paramètre l'avalerait, « sans remboursement »
          // au mauvais cas.
          finDeDroit: brancherFinDeDroit(finDeDroitDeLOption),
          finieLe: (abonnementId) => optionsCreditWhatsapp.finieLe(abonnementId),
          alerter: async (texte) => { await sendTelegram(`[mba-${NOM_API}] ${texte}`); },
          // L'arrêt dit au client (lot C, moment 3) : l'état des lignes après l'arrêt (la règle de l'onglet), la reprise
          // jugée par les MÊMES lectures que la prise, la vente par sa règle unique, l'e-mail une fois par abonnement.
          lignes: (tenant) => lignesCreditWhatsapp.lignesDeLEspace(tenant),
          repriseOuverte: async (tenant) => repriseOuverte(await formuleDe(tenant), Date.now()),
          enVente: () => optionEnVente(optionDeLaConsole),
          prevenirArret: optionArretee,
        },
        // Les packs de contacts du Business (2026-11-26) : relus chez Stripe à chaque événement, le cache de l'offre vidé à
        // chaque écriture, et résiliés s'ils sont payés sans Business.
        packsBusiness: {
          enregistrer: (a) => packsBusiness.enregistrer(a),
          majStatut: (abonnementId, statut, periodeFin, finFactureEchouee) => packsBusiness.majStatut(abonnementId, statut, periodeFin, finFactureEchouee),
          noterPacks: (abonnementId, packs) => packsBusiness.noterPacks(abonnementId, packs),
          finir: (abonnementId, raison, finiLe) => packsBusiness.finir(abonnementId, raison, finiLe),
          chezStripe: (abonnementId) => packsBusinessChezStripe(packsBusinessDeLaConsole, abonnementId),
          resilier: (abonnementId) => resilierPacksChezStripe(packsBusinessDeLaConsole, abonnementId),
          // 🔴 Le cas voyage tel quel : une flèche à un paramètre l'avalerait, « sans remboursement » au mauvais cas.
          finDeDroit: (tenant, cas) => finDeDroitPacks(finDeDroitDesPacks, tenant, cas),
          invalider: (tenant) => offres.invalider(tenant),
          alerter: async (texte) => { await sendTelegram(`[mba-${NOM_API}] ${texte}`); },
        },
      },
    } : {}),
    stats: depsStatistiques,
    workflowReports: reportStore,
    settings: {
      audit: auditSink,
      reglages: settingsStore,
      // Canal RCS allumé dès qu'un agent est rattaché au tenant : l'interface suit l'état réel du dépôt.
      rcs: workflowRuntime.rcsStack.agents,
      /**
       * Un portail HubSpot est-il lié à cet espace ? Lu par le connecteur (`lirePortailHubspot`). Sans connecteur
       * configuré, « pas relié » : aucun portail ne peut l'être. 🔴 Toute panne du connecteur REMONTE : l'affichage
       * la lit « pas relié », l'extinction de l'interrupteur la refuse en 503, pour ne pas éteindre HubSpot
       * par-dessus un portail relié.
       */
      hubspotPortalConnecte: (tenant) => lirePortailHubspot(tenant).then((p) => p.connected),
      // Lot 1bis : le choix des fonctions HubSpot, rendu par `GET /settings` pour l'écran et son étape de choix.
      choixHubspot: (tenant) => settingsStore.lireChoixHubspot(tenant),
      // Le module possède persistance, calcul instantané et application Meta : cette route ne peut plus en
      // oublier une moitié quand la règle évolue.
      reglerMbaHandoff,
      /**
       * Le connecteur prévenu à chaque désabonnement : on ne rend que l'identifiant et le libellé, l'écran du
       * Consentement a besoin de nommer un appel, pas de connaître son adresse, ses en-têtes ni ce qu'il envoie.
       */
      listerRequetesConnecteur,
      // Le plus ancien laisse sa place (lot 2 du 2026-11-24) : l'offre relue SANS cache, un Business tout juste posé coche.
      remplacement: {
        lire: (tenant) => settingsStore.contactsRemplacerAnciens(tenant),
        ecrire: (tenant, actif) => settingsStore.setContactsRemplacerAnciens(tenant, actif),
        offreDe: async (tenant) => (await offresSansCache.offreDe(tenant)).offre,
      },
      // Les contacts sans message depuis X jours (2026-12-07), bornés par la conservation que la purge applique.
      inactifs: {
        lire: (tenant) => settingsStore.contactsInactifsJours(tenant),
        ecrire: (tenant, jours) => settingsStore.setContactsInactifsJours(tenant, jours),
        conservation: (tenant) => inboxStore.conservationJours(tenant, config.CONVERSATION_RETENTION_DAYS),
        compter: (tenant, jours) => contactStore.compterInactifs(tenant, jours),
      },
      agents: agentStore,
    },
    // Import de listes HubSpot (3e source de campagne) : monté seulement si le canal service est configuré ; le MÊME objet
    // que l'outil `import_hubspot_list` (`depsHubspotImport`, plus haut).
    ...(depsHubspotImport ? { hubspotImport: depsHubspotImport } : {}),
    // Étapes de deal : même canal service, mais aucun rapport avec le réglage « listes » (cf. la route) ; le MÊME objet que
    // l'outil `get_hubspot_deal_stages` (`depsHubspotPipelines`, plus haut).
    ...(depsHubspotPipelines ? { hubspotPipelines: depsHubspotPipelines } : {}),
    // Le lien d'installation HubSpot : le MÊME objet que l'outil `connect_hubspot` (`depsHubspotInstall`, plus haut).
    hubspotInstall: depsHubspotInstall,
    // Le choix des fonctions HubSpot (lot 1bis) et l'Inbox : montés seulement avec un connecteur, les MÊMES objets que
    // leurs outils (`depsHubspotConnecteur`, plus haut). Sans lui, les routes n'existent pas (404) et l'écran garde
    // « Connecter HubSpot ».
    ...(hubspotSuppression && depsHubspotConnecteur
      ? {
          hubspotChoix: depsHubspotConnecteur.choix,
          hubspotInbox: depsHubspotConnecteur.inbox,
        }
      : {}),
    // Les champs HubSpot à importer : le MÊME objet que les outils `get_hubspot_fields` et `set_hubspot_fields`
    // (`depsHubspotChamps`, plus haut), monté avec le connecteur.
    ...(depsHubspotChamps ? { hubspotChamps: depsHubspotChamps } : {}),
    admin: {
      audit: auditSink,
      users: userStore,
      // L'invitation : le MÊME lien et le MÊME e-mail que le oui d'une invitation préparée par Claude (B10, livraison 6c).
      ...invitationDeLaConsole,
      lienInvitation: (tenantId, userId) => authTokenStore.remplacerInvitation(tenantId, userId, config.INVITE_TOKEN_TTL_MS),
      mfa: mfaStore,
      // Un admin d'espace ne réinitialise jamais le facteur d'une adresse d'exploitation (audit du 2026-11-04).
      opsEmails,
    },
    agence: depsAgence,
    clientsAgence: depsClientsAgence,
    // Les groupes de l'Inbox : le magasin passé entier, ses méthodes lisent `this`.
    groupes: { groupes: groupesStore, audit: auditSink },
    // Le CSM de la console (lot 4 du CSM virtuel) : `depsCsm`, plus haut ; absent, les routes n'existent pas.
    ...(depsCsm !== null ? { csm: depsCsm } : {}),
    // La correction du suivi (6.2) reçoit ici son exécuteur des outils du CSM : sa minuterie, plus bas.
    recevoirOutilsDuSuivi: (outils) => { outilsDuSuivi = outils; },
    /**
     * L'assistant du Meta Business Agent.
     * 🔴 Il passe par `gatewayAide`, donc par notre clé (facturer l'apprentissage du produit se retourne
     * contre nous), d'où le plafond `ASSISTANT_PLAFOND_EUROS_MOIS` : sur notre clé, rien d'autre ne borne un
     * bavardage. Absent sans clé de modèle : la route n'est pas montée (un 404 lisible plutôt qu'un 503 à
     * chaque tour).
     */
    ...(gatewayAide ? {
      mbaAssistant: {
        inventaire: async (tenant: string) => {
          const phoneNumberId = await repo.getTenantPhoneNumberId(tenant);
          if (!phoneNumberId) return null;
          return lireInventaireMba(await metaFactory.mbaClientForTenant(tenant), phoneNumberId,
            () => flowStore.listPubliesChezMeta(tenant));
        },
        entretiens: new PgEntretienMbaStore(pool),
        depenses: new PgDepenseStore(pool),
        plafondEuros: config.ASSISTANT_PLAFOND_EUROS_MOIS,
        modele: config.AGENT_SETUP_MODEL || config.LLM_MODEL,
        tauxEurParDollar: config.EUR_PER_USD,
        numeros: repo,
        completer: (i: Parameters<GatewayChatClient['completer']>[0]) =>
          gatewayAide.completer({ ...i, tenantId: AUCUN_ESPACE_PAYEUR }),
        application: (_tenant: string, acteur: { id: string | null; email: string | null }) => ({
          numeros: repo,
          meta: metaFactory,
          historique: historiqueStore,
          acteur,
          drapeau: settingsStore,
          attendre: (ms: number) => dormir(ms),
          // 🔴 Filtré sur l'espace en base, comme la route de l'onglet.
          formulaires: { estPublie: (t: string, flowId: string) => flowStore.isPublished(flowId, t) },
        }),
      },
    } : {}),
    historique: { historique: historiqueStore },
    // 🔴 Configuration de l'agent MBA (admin-only) : `phoneNumberBelongsToTenant` est le contrôle d'isolation
    // de la plupart de ces routes, la surface MBA étant indexée par numéro chez Meta, pas par tenant.
    // `PUT /tenants/:id/mba-activation` fait exception : elle résout le numéro elle-même et s'isole par
    // `scopeTenant`.
    mba: depsMba,
    // Agents IA, en lecture : la palette du builder a besoin de la liste pour proposer le bloc.
    agents: agentsDeLaConsole,
    /**
     * Le bot d'aide de la console. Il explique et il emmène, il n'écrit jamais rien.
     * 🔴 `gatewayAide` et non `gateway` : construit sans résolveur de clé par espace, il paie sur la nôtre. Les
     * intervertir facturerait l'aide au crédit du client, en silence (gardé par `tests/aide-cablage.test.ts`).
     */
    aide: {
      paroleDe: adresses.parole,
      /**
       * 🔴 L'enveloppe mensuelle des deux assistants : chaque question y entre (décision de Julien du 2026-11-17),
       * même compteur et même plafond, puisque c'est notre clé qui paie.
       */
      budget: {
        depenses: new PgDepenseStore(pool),
        plafondEuros: config.ASSISTANT_PLAFOND_EUROS_MOIS,
        tauxEurParDollar: config.EUR_PER_USD,
      },
      /**
       * Le récap de la veille, branché même sans modèle : tout ce qui est chiffré sort du SQL, et le gabarit
       * le dit en trois phrases. Le modèle n'ajoute que le remarquable, les jours où il y en a un.
       */
      recap: {
        calculer: creerRecapRedige({
          recap: creerRecap(pool),
          rediger: gatewayAide && config.AGENT_AIDE_MODEL
            ? creerRedacteurRecap({
              // Même clé que la question, et pour la même raison : c'est nous qui payons.
              completer: (i) => gatewayAide.completer({ ...i, tenantId: AUCUN_ESPACE_PAYEUR }),
              modele: config.AGENT_AIDE_MODEL,
            })
            : async (r, langue) => ({ texte: gabarit(r, langue), redigeParModele: false }),
        }),
      },
      ...(gatewayAide && config.AGENT_AIDE_MODEL ? {
        repondre: creerRepondeur({
          depot: depotAide,
          recherche: creerRechercheSemantique(),
          // Aucun espace ne paie cet appel : `gatewayAide` n'a pas de résolveur de clé par espace, donc cette
          // valeur n'est jamais lue. La nommer évite qu'on y mette le tenant, ce qui facturerait le client.
          completer: (i) => gatewayAide.completer({ ...i, tenantId: AUCUN_ESPACE_PAYEUR }),
          modele: config.AGENT_AIDE_MODEL,
        }),
      } : {}),
    },
    // L'assistant de construction. Il ne peut écrire ni la mention légale d'IA, ni les plafonds, ni le
    // modèle, ni le risque ou l'activation d'un outil : il rend une proposition, le client l'applique.
    agentSetup: {
      etatCourant: async (tenant, agentId) => {
        const fiche = await agentStore.complet(tenant, agentId);
        if (!fiche) return null;
        const [outils, fiches, sources, catalogue, offrables, integrations] = await Promise.all([
          toolCatalog.listToutes(tenant, agentId),
          knowledgeStore.lister(tenant, agentId),
          // Les sources déclarées de l'espace, branchées sur cet agent ou non, pour répondre « vous avez
          // déclaré votre ERP, il reste à y brancher l'appel » plutôt que « rien n'existe ».
          agentSources.lister(tenant),
          // La bibliothèque de l'espace, pas les outils de cet agent : elle borne ce que l'assistant peut
          // brancher. La définition appartient à l'espace, le consentement au couple (outil, consommateur) ;
          // l'assistant n'agit que sur le second et ne crée jamais rien.
          toolCatalog.listCatalogue(tenant),
          // Ce que le catalogue permet de lui offrir : la règle unique, que l'assistant ne recalcule pas. Il écarte
          // seulement ce que le catalogue marque `nomPris` (0211).
          toolCatalog.offrablesPour(tenant, consommateurAgent(agentId)),
          // Les intégrations qui écrivent sur les fiches (point `donnees_client`, 2026-11-23) : la boutique Shopify, et
          // les champs HubSpot importés (leur clé commence par `hs_`, `cleChampHubspot`). AU MIEUX : une donnée annexe
          // illisible retire la question, elle ne coûte pas le tour d'entretien.
          integrationsFiche(tenant),
        ]);
        return {
          label: fiche.label,
          integrations,
          // Nommé dans le bloc « Pour finir » de l'entretien (`blocDeFin`) : le modèle est posé à la création.
          modele: fiche.modele,
          // Le régime d'annonce d'IA, que l'entretien pose : il vient de l'espace, pas de la fiche (la
          // question règle la politique de la marque, pas celle de ce robot-là).
          mentionIaFrequence: (await settingsStore.get(tenant)).mentionIaFrequence ?? 'session',
          // Idem pour le délai d'inactivité, depuis que l'entretien demande quand l'agent lâche un contact muet.
          inactiviteMinutes: fiche.inactiviteMinutes,
          // Ce que l'agent promet en passant la main (0330) : la ligne de diff de l'entretien se compare à lui.
          transfertMode: fiche.transfertMode,
          fiche: fiche.contenu,
          // Les outils maison, par leur handler : c'est par lui que l'assistant les désigne.
          outils: outils.filter((o) => o.origin === 'mba')
            .map((o) => ({
              handler: String(o.binding.handler ?? ''), description: o.description, nePasUtiliser: o.nePasUtiliser,
              // Actif ou non : une activation demandée par le serveur (lecture de la fiche) ne se propose que s'il ne l'est pas.
              actif: o.actif,
              // Le scénario visé (RC4) : l'entretien ne repropose pas un outil pour un scénario que l'agent lance déjà.
              ...(typeof o.binding.workflowId === 'string' ? { workflowId: o.binding.workflowId } : {}),
            })),
          // Les connecteurs déjà déclarés, par leur nom exposé. L'assistant peut en réécrire les mots, jamais
          // en créer (déclarer une source, c'est écrire une adresse réseau et un secret). L'origine part avec,
          // sinon un outil MCP serait annoncé comme un connecteur API.
          connecteurs: outils.filter((o) => o.origin !== 'mba')
            .map((o) => ({
              nom: o.name, titre: o.title, description: o.description, nePasUtiliser: o.nePasUtiliser,
              origine: o.origin === 'mcp' ? 'mcp' as const : 'http' as const,
              sourceId: o.sourceId,
            })),
          titresConnaissance: fiches.map((f) => f.titre),
          // `id` part avec : c'est lui qui apparie un outil à son serveur, pas le préfixe de son nom, que le
          // client peut réécrire.
          sources: sources.map((s) => ({ id: s.id, label: s.label, kind: s.kind, status: s.status })),
          // `branche` se lit sur les consommateurs de la définition : seul le catalogue connaît les outils
          // non branchés, justement ceux que l'assistant peut proposer de brancher, s'ils sont offrables.
          catalogue: catalogueBranchable(catalogue, offrables, agentId),
        };
      },
      /**
       * Les adresses des membres, par identifiant, pour afficher qui a écrit chaque tour du fil : `list` rend
       * les membres de l'espace, et un tour ne peut avoir été écrit que par l'un d'eux.
       */
      emailsDesMembres: async (tenant: string) =>
        Object.fromEntries((await userStore.list(tenant)).map((u) => [u.id, u.email])),
      // Les pièces jointes écrivent des fiches de connaissance par le même store que l'onglet Connaissance :
      // ce que le client joint y reste relisible et modifiable.
      // Le site donné pendant l'entretien s'importe tout seul (Julien, 2026-10-12), par le MÊME objet que l'onglet Base
      // de connaissance : mêmes gardes d'adresse, même découpage, même journal.
      importerSiteDeLEntretien: (tenant, agentId, url) =>
        importerLeSiteDeLEntretien(connaissanceDeLaConsole, tenant, agentId, url),
      // Les scénarios que l'entretien liste et que l'outil « Lancer un scénario » qu'il propose peut viser : ceux EN
      // LIGNE, la règle du sélecteur de l'onglet Outils (`estEnLigne`, un graphe publié non vide). Lus au seul tour POST.
      scenariosEnLigne: async (tenant) =>
        (await workflowStore.listResume(tenant, 'general')).filter((w) => w.nodeCount > 0).map((w) => ({ id: w.id, nom: w.name })),
      ecrireFichesDocument: (tenant, agentId, nom, fiches) =>
        knowledgeStore.remplacerSource(tenant, agentId, { type: 'document', nom }, fiches),
      // L'entretien est tenu par le serveur : conversation persistante entre deux visites, et séquence des
      // questions déterministe (la couverture devient un fait, plus une déclaration du modèle).
      entretiens: new PgEntretienStore(pool),
      /**
       * 🔴 `gatewayAide` et pas `gateway` : configurer son robot ne se facture pas au client, l'assistant
       * passe sur notre clé maison. `AUCUN_ESPACE_PAYEUR` n'est jamais lu pour choisir une clé ; le nommer
       * évite qu'on y remette le tenant, ce qui refacturerait le client sans rien signaler.
       */
      ...(gatewayAide ? {
        completer: (i: Parameters<GatewayChatClient['completer']>[0]) =>
          gatewayAide.completer({ ...i, tenantId: AUCUN_ESPACE_PAYEUR }),
      } : {}),
      modele: config.AGENT_SETUP_MODEL || config.LLM_MODEL,
      /**
       * 🔴 Le même compteur et le même plafond que l'assistant du MBA : sur notre clé, rien d'autre ne borne
       * un bavardage. Le compteur est par espace, donc les deux assistants d'un client partagent la même
       * enveloppe mensuelle.
       */
      depenses: new PgDepenseStore(pool),
      plafondEuros: config.ASSISTANT_PLAFOND_EUROS_MOIS,
      tauxEurParDollar: config.EUR_PER_USD,
      // Le modèle de vision est distinct : `zai/glm-4.7`, le modèle d'entretien, refuse une part image en 400.
      // Vide -> les images sont refusées explicitement, les documents passent.
      modeleVision: config.AGENT_VISION_MODEL,
    },
    // Le bac à sable : parler à son agent depuis la console avant de l'activer. Il fait tourner le vrai
    // cerveau (prompt, outils exposés, recherche de connaissance), mais les outils à effet sont simulés : il
    // n'y a ni contact, ni conversation, ni parcours, et poser un tag écrirait sur une vraie fiche.
    agentTest: essaiDeLaConsole,
    // Base de connaissance d'un agent : la seule source que l'agent a le droit d'utiliser. `fetchUrl` porte
    // la garde SSRF (le serveur vit dans le réseau Docker du VPS) et le plafond de taille.
    agentKnowledge: connaissanceDeLaConsole,
    // Outils d'un agent. L'activation et l'autonomie portent le nom de qui les a posées (exigé en base) :
    // c'est ce qui rend un incident instruisable.
    agentTools: depsOutilsAgent,
    agentSimple: depsAgentSimple,
    // La bibliothèque d'outils de l'espace : les définitions, et qui s'en sert. Isolée par `scopeTenant` et
    // non par un agent dans l'URL, parce qu'une définition appartient à l'espace. Elle ne porte que la
    // lecture (la route n'appelle que `listCatalogue`) ; les routes de l'agent de Meta sont dans `mbaOutils`.
    agentCatalogue: toolCatalog,
    mbaOutils: depsMbaOutils,
    /**
     * Publication du catalogue chez Meta, sous forme de relais.
     * Le plan est recalculé au moment d'appliquer, jamais transmis par le navigateur : Meta a pu changer
     * entre l'aperçu et le clic.
     * 🔴 Ce qui part chez Meta est le relais : un connecteur `EngageMe` par espace, dont l'adresse est notre
     * API et la clé une clé d'API de l'espace (`src/mba/cle-relais.ts`). Le secret du client ne quitte pas
     * notre serveur ; les valeurs du mini-CRM sont remplies par le relais (`src/http/mba-relais.ts`).
     */
    mbaPublication: publicationMba,
    // Les connecteurs MCP : les MÊMES dépendances que leurs outils MCP (B10, livraison 4c).
    agentMcp: depsServeursMcp,
    // Les sources externes d'outils : l'adresse de base du système du client, son mode d'authentification et
    // son secret. Le secret est chiffré par le store, et aucune route ne le rend.
    agentSources: depsSystemesApi,
    // Les requêtes de connecteur : un appel mis au point une fois dans la bibliothèque, que l'outil d'un
    // agent désigne au lieu de le redécrire.
    agentRequetes: depsAppelsApi,
    // L'écran Formulaires : le câblage qu'il partage avec les outils de Claude et le oui (B10, livraison 7c).
    flows: depsFormulaires,
    // L'en-tête d'un modèle choisi dans la médiathèque (2026-11-13) : lu dans l'espace, jamais téléchargé par son adresse.
    media: { uploadImage: (octets, mime) => mediaClient.uploadImage(octets, mime), lireMediatheque: (t, code) => rcsMediaStore.lireDeLEspace(t, code) },
    tags: tagStore,
    dossiers: new PgDossierStore(pool),
    segmentsEnregistres: { store: segmentsEnregistresStore },
    fields: {
      fields: fieldStore,
      tenantCode: (tenant) => resolveTenantCode(pool, tenant),
      contacts: contactStore,
      visiteursDuSite: (tenant) => espacesDuChat.has(tenant),
      analyseCiblable: async (tenant) => (await offres.offreDe(tenant)).droits.fonctions.has('analyse_avancee'),
    },
    contacts: {
      contacts: contactStore,
      audit: auditSink,
      journal: auditStore,
      erreurs: erreursLivraison,
      champs: fieldStore,
      // Champ socle absent -> créé au premier usage (idempotent) : sans ça, un espace neuf refuserait
      // « Prénom » alors que l'écran le propose.
      ensureSocleField: async (tenant, key, label, type) => { await ensureFieldByKey(fieldStore, tenant, key, label, type); },
      // Création à la main : même upsert que le webhook entrant, avec le pays par défaut du tenant.
      // Les suppressions de contacts du jour de l'offre (lot 6), sur le compteur partagé des copies.
      suppressionsDuJour: quotaSuppressions,
      createOneContact: creerUnContactALaMain,
      contactHistory: contactHistoryStore,
      // Le coût d'un contact, aux mêmes tarifs que la fiche de campagne : `src/stats/chiffrage.ts`.
      getBilanContact: chiffrage.getBilanContact,
      // L'onglet « Shopify » de la fiche : une lecture du store des ventes, appelée sur son objet (il lit `this.pool`).
      achatsShopify: (tenant, contactId) => ventesStore.achatsDuContact(tenant, contactId),
      // La pose d'étiquettes sur UNE fiche, le MÊME module que l'agent, le scénario, le widget et l'outil MCP : la
      // déclaration dans le référentiel, et « tag ajouté » pour les nouvelles. L'API ne démarre pas de scénario (le
      // worker tient l'exécuteur), elle publie un événement par étiquette nouvelle. Un contact sans identité joignable
      // (ni numéro ni BSUID) n'a rien à déclencher.
      etiquettes: workflowRuntime.etiquettes,
      // Les contacts purgés sortent de la liste de l'agent de Meta, après la purge (`src/mba/liste.ts`).
      listeDeLAgent,
      // Ce retrait part après la réponse : l'arrêt de cette copie l'attend avant de fermer le pool.
      enVol: travauxEnVol,
    },
    embeddedSignup: depsEmbeddedSignup,
    // Le retour de Meta après un départ par redirection (téléphone, 2026-12-21) : l'état signé autorise, la connexion est
    // celle de la fenêtre.
    embeddedSignupRetour: {
      secret: config.AUTH_SECRET,
      adresseRetour: adresseRetourEs,
      adresseConsole: config.APP_URL,
      consoleDe: adresses.console,
      terminer: (tenant, auteur, code, adresse, depart) => connecterParRedirection(depsEmbeddedSignup, tenant, auteur, code, adresse, depart),
      // La même relecture que la garde d'une session ou du lien de Claude Code : membre actif de CET espace, espace non
      // suspendu, dans l'offre, admin effectif (en Pro, tout membre l'est), départ d'après l'époque de ses sessions.
      autorise: async (tenant, userId, departLe) => {
        const [s, membre, horsOffre, o] = await Promise.all([
          userStore.getAuthState(userId), userStore.getSessionUser(userId), gelMembres.horsOffre(tenant, userId), offres.offreDe(tenant),
        ]);
        return s !== null && !s.disabled && s.tenantStatus !== 'locked' && membre?.tenantId === tenant && !horsOffre
          && roleEffectif(o.offre, s.role) === 'admin' && !sessionAnterieure(departLe, s.sessionsDepuis);
      },
      numeroActif: async (tenant) => numeroActifPourLeLien(await numeroConnecte(tenant)),
      annulee: (tenant, auteur, raison) => annuleeParRedirection(depsEmbeddedSignup, tenant, auteur, raison),
      versMeta,
      reprise: (tenant, auteur, { coexistence }) => journaliserEtape(depsEmbeddedSignup, tenant, auteur, {
        etape: 'fenetre_ouverte', reprise: true, coexistence, parLaLigne: false, redirection: true,
      }),
    },
    /**
     * Les publicités Click-to-WhatsApp.
     * 🔴 Le jeton est chiffré et déchiffré dans `src/pubs/connexion.ts`. La racine ne reçoit qu'une capacité
     * éphémère pour appeler Meta : le jeton ne peut fuiter ni dans un journal, ni dans une réponse.
     * `META_ADS_CONFIG_ID` vide : routes montées, l'échange répond 503 et l'écran l'annonce. La configuration
     * refuse de démarrer si cette variable est posée sans `ENCRYPTION_KEY`.
     */
    pubs: depsPubs,
    account: depsAccount,
    demarrage: { etat: (tenant) => demarrageStore.etat(tenant) },
    me: {
      getById: (userId) => userStore.getById(userId),
      estExploitant: (email) => estAdresseOps(opsEmails, email),
      accueilAFaire: (userId, tenant) => userStore.accueilAFaire(userId, tenant),
      marquerAccueil: (userId, tenant) => userStore.marquerAccueil(userId, tenant),
    },
    // Le oui de mise en ligne (CSM, B2) : la page du clic, le même objet que les outils MCP.
    misesEnLigne,
    // L'éditeur de scénario : le MÊME câblage que les outils de Claude (B10, livraison 7e-1).
    workflows: depsEditeurScenarios,
    // Node « Envoi de mail » : boîtes SMTP + modèles (Contenu), et le résolveur qu'invalident les routes
    // d'écriture pour ne jamais garder un transport périmé (hôte/mot de passe changés).
    email: {
      accounts: emailAccounts, templates: emailTemplates, resolver: emailResolver, audit: auditSink, reponses: reponsesEmail,
      // « Connecter Gmail » : le client OAuth de Google Sheets, l'état signé d'une clé dérivée de AUTH_SECRET.
      gmail: {
        oauth: oauthGoogle, secretEtat: config.AUTH_SECRET, originesConsole, revocation: revocationGmail,
        disponible: chiffrementPret && config.GOOGLE_CLIENT_ID !== '' && config.GOOGLE_CLIENT_SECRET !== '',
      },
    },
    // 🔴 Tools > Intégrations > Batch : les clés sont chiffrées ici, jamais stockées en clair. Le cache
    // de l'émetteur de l'API est invalidé à chaque changement : brancher ou débrancher prend effet aussitôt.
    // Développeurs > Webhooks sortants (lot 12) : la gestion partagée avec les outils MCP.
    evenements: { gestion: gestionEvenements, audit: auditSink },
    integrationBatch: {
      batch: integrationBatch,
      chiffrementPret,
      enregistrer: async (tenant, r) => {
        const fait = await integrationBatch.enregistrer(tenant, {
          cleRestChiffree: r.cleRest === undefined ? null : encryptSecret(r.cleRest, config.ENCRYPTION_KEY),
          cleProjetChiffree: r.cleProjet === undefined ? null : encryptSecret(r.cleProjet, config.ENCRYPTION_KEY),
          envoyerResume: r.envoyerResume,
        });
        espacesBatch.invalider('actifs');
        return fait;
      },
      supprimer: async (tenant) => {
        const fait = await integrationBatch.supprimer(tenant);
        espacesBatch.invalider('actifs');
        return fait;
      },
      audit: auditSink,
    },
    // Tools > Intégrations > Calendly : le jeton lu chez Calendly puis chiffré ici, l'abonnement partagé par compte.
    // L'adresse du webhook se dérive de PUBLIC_API_URL (vide : la carte dit que l'instance ne le permet pas).
    // Tools > Intégrations > Google Sheets : le compte Google de l'espace (flux « code »), ses Sheets. Le jeton de
    // rafraîchissement chiffré ici ; la clé d'API et le numéro du projet du sélecteur sont publics, servis par la route.
    integrationGoogleSheets: {
      magasin: googleConnexions,
      oauth: oauthGoogle,
      jetons: jetonsGoogle,
      http: fetchGoogle,
      chiffrer: (clair) => encryptSecret(clair, config.ENCRYPTION_KEY),
      dechiffrer: (chiffre) => decryptSecret(chiffre, config.ENCRYPTION_KEY),
      chiffrementPret,
      selecteur: { cleApi: config.GOOGLE_PICKER_API_KEY, numeroProjet: config.GOOGLE_PROJECT_NUMBER },
      // Les pages de la console, d'où part la fenêtre de connexion de Google.
      originesConsole,
      // Débrancher ne révoque pas un compte qui envoie encore les mails d'une boîte Gmail.
      boitesGmailDuCompte: (email) => emailAccounts.boitesGmailDuCompte(email),
      audit: auditSink,
    },
    integrationCalendly: {
      branchement: {
        magasin: calendlyStore,
        champs: fieldStore,
        http: fetchCalendly,
        chiffrer: (clair) => encryptSecret(clair, config.ENCRYPTION_KEY),
        dechiffrer: (chiffre) => decryptSecret(chiffre, config.ENCRYPTION_KEY),
        baseApi: config.PUBLIC_API_URL,
      },
      // La carte montre ce que les relances ont décidé (lot E du pilote) : le magasin ENTIER, ses méthodes lisent `this`.
      relances: relancesCalendly,
      chiffrementPret,
      audit: auditSink,
    },
    // Les webhooks de Calendly : la clé de l'abonnement du compte, le traitement dans la requête.
    calendlyWebhooks: {
      compte: (id) => calendlyStore.compteDuWebhook(id),
      dechiffrer: (chiffre) => decryptSecret(chiffre, config.ENCRYPTION_KEY),
      traiter: (compteId, evenement, invite) => traiterInvite(traitementCalendly, compteId, evenement, invite, 'webhook', new Date()),
      noterReception: (id) => calendlyStore.noterReception(id),
    },
    // Tools > Intégrations > Klaviyo (lot B) : la clé essayée puis chiffrée, l'attestation, les segments suivis. Le MÊME
    // câblage que le worker (`cablerSynchroKlaviyo`), qui lit Klaviyo ; les magasins ENTIERS, leurs méthodes lisent `this`.
    // La remontée des signaux (lot C) : le réglage sur la même ligne, et le cache de l'émetteur de CE processus à invalider.
    klaviyo: {
      synchro: depsKlaviyo,
      audit: auditSink,
      signaux: { regler: (t, r) => signauxKlaviyo.regler(t, r), invalider: () => espacesKlaviyo.invalider('actifs') },
    },
    // Tools > Intégrations > Salesforce, monté seulement quand la clé d'app est posée (sinon 404, et la
    // carte de la console ne s'affiche pas).
    // 🔴 Le secret de chaque org est tiré par la connexion, chiffré dans le store et posé dans l'org : aucune
    // route n'en voit la couleur. `satisfies` sur l'objet intérieur : le contrôle des propriétés ne traverse
    // pas un spread.
    ...(config.SALESFORCE_CLIENT_ID !== '' ? { salesforce: (() => {
      const store = new PgSalesforceStore(pool, config.ENCRYPTION_KEY);
      const client = creerClientSalesforce({ clientId: config.SALESFORCE_CLIENT_ID, clientSecret: config.SALESFORCE_CLIENT_SECRET });
      const depsConnexion = { client, store, genererSecret: () => randomBytes(32).toString('hex') };
      const version = config.SALESFORCE_PACKAGE_VERSION;
      return {
        orgs: store,
        reglages: settingsStore,
        connecter: (tenant: string, adresse: string, auteur: string | null) => connecterSalesforce(depsConnexion, tenant, adresse, auteur),
        deconnecter: (tenant: string) => deconnecterSalesforce(depsConnexion, tenant),
        cleAppPosee: true,
        chiffrementPret,
        liensInstallation: version === '' ? null : {
          production: `https://login.salesforce.com/packaging/installPackage.apexp?p0=${version}`,
          sandbox: `https://test.salesforce.com/packaging/installPackage.apexp?p0=${version}`,
        },
        audit: auditSink,
      } satisfies SalesforceRouteDeps;
    })() } : {}),
    // Tools > Intégrations > Shopify : la carte en lecture et « Couper », par la gestion des outils MCP.
    shopify: { gestion: gestionShopify, audit: auditSink } satisfies ShopifyRouteDeps,
    // Les webhooks des boutiques : la boutique se reconnaît à son domaine, son secret vérifie la signature.
    shopifyWebhooks: {
      boutiques: shopifyStore,
      traiter: (b, sujet, corps) => traiterWebhookShopify(traitementShopify, b, sujet, corps),
    } satisfies ShopifyWebhooksRouteDeps,
    // Tools > Intégrations > WooCommerce (lot 1) : l'état, la demande de branchement, le débranchement, l'attestation.
    woocommerce: { gestion: gestionWoo, lignes: lignesWoo, reprise: repriseWoo, audit: auditSink } satisfies WooRouteDeps,
    // Le retour de WooCommerce : le jeton à usage unique fait garder les clés, la finalisation part en file (worker).
    woocommercePubliques: {
      retour: { store: wooStore, enfiler: async (job) => { await queue.enqueue(FILE_WOO_BRANCHEMENT, job, { groupId: job.tenantId }); } },
    } satisfies WooPubliquesRouteDeps,
    // Les webhooks des boutiques WooCommerce : le chemin opaque donne la boutique, son secret vérifie la signature.
    woocommerceWebhooks: {
      boutiques: wooStore,
      traiter: (b, commande) => traiterCommandeWoo(traitementWoo, b, commande, Date.now()),
    } satisfies WooWebhooksRouteDeps,
    rcsChannel: depsCanalRcs,
    /**
     * Rappels smsmode : rapports de livraison et réponses des contacts.
     * 🔴 Le tenant vient du code de l'URL (`parWebhookCode`), jamais du corps : smsmode ne signe pas ses
     * rappels.
     */
    rcsCallback: {
      agents: workflowRuntime.rcsStack.agents,
      /**
       * Le rapport de livraison : destinataire de campagne, mesure par bloc, échec d'un message libre,
       * joignabilité RCS, sorties du bloc. La logique et ses raisons vivent dans `traiterRapportRcs`, testée ;
       * ce câblage ne fait que brancher.
       */
      onDlr: async (tenant, dlr) => {
        await traiterRapportRcs({
        majLivraison: (id, statut, detail) => recipientStore.updateDeliveryByMessageId(id, statut, detail, null, null),
        mesures: nodeEventStore,
        echecs: echecsMessages,
        joignabilite: rcsJoignabilite,
        parcours: workflowRuntime.executor,
        maintenant: () => Date.now(),
        }, tenant, dlr);
        // Les signaux, après le rapport (livraison, échec d'un message libre, joignabilité, sorties du bloc) :
        // l'état que l'outil relira est alors écrit. L'émetteur ne lève jamais : un rapport de livraison ne
        // doit pas échouer pour lui.
        if (dlr.status !== null && dlr.to !== '') {
          const signal = signalDeLAccuse({ messageId: dlr.messageId, status: dlr.status, waId: dlr.to, motif: dlr.detail, codeMeta: null, le: null }, 'rcs');
          if (signal !== null) await emetteur.emettreSignal(tenant, signal);
        }
      },
      onMo: (tenant, mo) => traiterMessageEntrantRcs({
        optout: workflowRuntime.rcsStack.optout,
        inbox: inboxStore,
        contacts: contactStore,
        automations: queue,
        signaux: emetteur,
        parcours: workflowRuntime.executor,
      }, tenant, mo),
    },
    // La médiathèque : le MÊME câblage que les outils de Claude (`depsMediatheque`, B10, livraison 7e-2).
    rcsMedia: depsMediatheque,
    // Le dépôt lui-même : la route n'en appelle que `list`, `create`, `update` et `remove`, en méthodes.
    rcsMessages: rcsMessageStore,
    // Automations : déclencher un scénario sur un événement (mot-clé, nouveau contact, tag ajouté). Le MÊME câblage que
    // les outils de Claude et le oui (B10, livraison 7d).
    automations: depsAutomations,
    // Automation > HubSpot (menu « Scénario », lot 6b) : le MÊME objet que les outils de Claude (`depsLignesHubspot`, plus haut).
    hubspotLignes: { gestion: depsLignesHubspot },
    // Chaîne WhatsApp (Channels Me) : publier un post dont le bouton démarre un scénario. Le MÊME objet que les outils de
    // Claude et le geste de la page du oui (`depsChannelsMe`, plus haut).
    channelsMe: depsChannelsMe,
    ops: {
      // Les gestes sur un espace laissent leur ligne dans SON journal des actions (lot 5).
      audit: auditSink,
      /**
       * Déposer un jeton publicitaire créé à la main (notre propre portefeuille, que la fenêtre Meta ne peut pas
       * servir). Il remplace une connexion existante, là où l'écran la refuse. Vérification chez Meta,
       * chiffrement et sort de l'ancien jeton : `src/pubs/connexion.ts`.
       */
      deposerJetonPub: connexionPub.deposerJeton,
      /**
       * 🔴 L'arrêt d'urgence d'un espace : il ferme la console et l'API publique (`/v1`, `/mcp`), il n'arrête
       * pas les campagnes déjà enfilées (runbook de `DEPLOY.md`). La note est journalisée une fois, par la
       * route (`ops_verrou_espace`) : c'est la seule trace durable du pourquoi.
       */
      verrouillerEspace: (tenantId, verrouille, _note) => opsStore.verrouillerEspace(tenantId, verrouille),
      exploitation: opsStore,
      /**
       * 🔴 La grille de prix, une pour tous les espaces, ici et pas dans les réglages du client : un client n'a
       * ni à fixer ni à voir ce qu'on lui facture, et le geste ne doit jamais être atteignable depuis la
       * console. La même lecture que celle qui marge les prix affichés (`src/stats/chiffrage.ts`).
       */
      lireGrillePrix: chiffrage.grille,
      reglages: settingsStore,
      // La grille de Meta et la commission des messages du Crédit WhatsApp, et les numéros sur la ligne : les magasins du
      // socle, ceux que lit la garde (une pose s'y voit en moins de 5 s, le cache de la ligne).
      creditWhatsapp: {
        reglages: reglagesCreditWhatsapp, lignes: lignesCreditWhatsapp, audit: auditSink, credit: creditWhatsapp,
        // Les places de l'option, les MÊMES que la pose à la connexion (V3) : un seul objet pour les deux poses.
        option: depsPoseDeLaLigne.option,
        // « Ne pas poser » nomme l'espace dont la ligne bloque encore le compte (relecture du lot V5, jaune 2).
        nomDeLEspace: (tenant) => opsStore.getTenantName(tenant),
        // L'API du partenaire, la MÊME que la pose à la connexion : la pose l'attache, le retrait la retire.
        attache: depsPoseDeLaLigne.attache,
        alerter: depsPoseDeLaLigne.alerter,
      },
      // Les jobs morts et leur rejeu : un geste d'exploitation cross-espace, qui suppose qu'on ait corrigé la
      // cause de l'échec.
      file: queue,
      heartbeat: heartbeatStore,
      /**
       * L'attente du pool. L'état instantané ne peut être que celui de ce process (l'API voit son propre pool
       * en mémoire) ; la courbe vient de la base, seul canal par lequel le worker se montre. Le vrai signal
       * est un `waitingCount` non nul : quelqu'un attend.
       */
      etatPoolInstantane: () => ({
        process: NOM_API,
        total: pool.totalCount,
        libres: pool.idleCount,
        enAttente: pool.waitingCount,
        max: config.DB_POOL_MAX,
        maxMsDepuisDemarrage: Math.round(mesureAttentePool.maxDepuisDemarrage),
      }),
      attentesPool: poolAttentesStore,
      latencesHttp: httpLatencesStore,
      mesuresTaches: mesuresTachesStore,
      // Les onglets Santé et Capacité : chaque méthode est appelée sur son store, jamais détachée (elle lit `this.pool`).
      sante: {
        connexionsBase: () => santeStore.connexionsBase(),
        signauxMeta: () => santeStore.signauxMeta(),
        memoires: () => memoireWorkersStore.actuelles(),
      },
      capacite: {
        parHeure: (jours) => poolAttentesStore.lireParHeure(jours),
        files: (jours) => mesuresFilesStore.lire(jours),
        memoires: (jours) => memoireWorkersStore.parHeure(jours),
      },
      cockpit: lecteurCockpit,
      // Les seuils réglables et l'historique des alertes de Santé (lot 4) : chaque méthode appelée sur son store.
      seuils: {
        lire: () => seuilsStore.lire(),
        ecrire: (seuils, par) => seuilsStore.ecrire(seuils, par),
        alertesDepuis: (heures) => seuilsStore.alertesDepuis(heures),
      },
      // Le coût Scaleway (lot 3) : la clé dédiée, sans espace autour ; un échec se journalise par son statut seul.
      facture: config.SCW_FACTURATION_CLE.trim() !== ''
        ? creerLecteurFacture({
          cle: config.SCW_FACTURATION_CLE.trim(),
          organisationId: config.SCW_ORGANISATION_ID,
          http: fetchGet,
          signaler: (detail) => { journaliser('warn', 'facture_scaleway_illisible', detail); },
        })
        : null,
      stockage: new PgStockageStore(pool),
      vercel: {
        lire: () => (config.VERCEL_API_TOKEN !== '' && config.VERCEL_TEAM_ID !== ''
          ? lireConsommationEquipe(fetchGet, { jeton: config.VERCEL_API_TOKEN, teamId: config.VERCEL_TEAM_ID, signal: AbortSignal.timeout(10_000) })
          : Promise.resolve(null)),
      },
      // La vue « Crédits » (lot C) : le même plafond par défaut que l'accès au Crédit IA (`ENTREPRISE_PLAFOND_IA_EUROS_MOIS`).
      credits: new PgCreditsOpsStore(pool, config.ENTREPRISE_PLAFOND_IA_EUROS_MOIS * 1_000_000, config.EUR_PER_USD),
      // 🔴 Le solde prépayé d'un espace pour l'agent IA. La recharge est ici parce qu'un client ne doit
      // jamais pouvoir créditer son propre compte. L'espace est résolu d'abord : en lecture, un espace inconnu
      // rendrait un solde de zéro qu'on rechargerait ; en écriture, la clé étrangère lèverait un 500 masqué
      // par Cloudflare. `getTenantName` est le même point de résolution que `/ops/observe`.
      soldeAgent: async (tenantId) => {
        if ((await opsStore.getTenantName(tenantId)) === null) return null;
        return {
          soldeMicroEur: (await accesCreditIa.etat(tenantId)).soldeMicroEur,
          mouvements: await credits.mouvements(tenantId, 50),
        };
      },
      // 🔴 Le jour où un espace se supprimera, ceci passe avant : sinon le `on delete cascade` emporte notre
      // ligne et la clé survit chez Vercel, identifiant perdu, donc facturable et irrévocable.
      ...(provisionCle ? { revoquerCleModele: (tenantId: string) => revoquerCleGateway(provisionCle, tenantId) } : {}),
      rechargerAgent: async (tenantId, montant, note) => {
        if ((await opsStore.getTenantName(tenantId)) === null) return null;
        const { agence } = await accesCreditIa.etat(tenantId);
        if (agence !== null) return { gereParAgence: agence.nom };
        const solde = await credits.crediter(tenantId, montant, note);
        // 🔴 Le plafond de la clé suit le rechargement, sinon le client paie et reste bloqué au plafond
        // d'avant. Les deux autres crédits (achat Stripe, crédit de bienvenue) le remontent aussi, par la même
        // fonction. Ne lève pas et n'annule rien : le rechargement est écrit, et le plafond rattrapera à la
        // remontée suivante, qui recalcule depuis le solde.
        if (provisionCle) await remonterPlafondApresRecharge(provisionCle, tenantId);
        return solde;
      },
      /**
       * Session d'observation d'un espace client : un jeton de session en lecture seule. `userId` porte une
       * valeur parlante, pas un identifiant (le porteur n'a pas de compte ici) : dans une trace, elle se lit
       * pour ce qu'elle est. Le jeton porte l'adresse de l'exploitant qui observe. Durée courte (1 h).
       */
      observerTenant: async (tenantId, observateur) => {
        const nom = await opsStore.getTenantName(tenantId);
        if (nom === null) return null;
        const token = await signSession(
          { userId: 'ops-observation', tenantId, role: 'admin', impersonated: true, observateur },
          config.AUTH_SECRET,
          '1h',
        );
        return { token, tenantName: nom };
      },
      /**
       * Le balayage du risque d'un espace, à la demande, par le câblage du worker
       * (`src/engagement/cablage.ts`) : même plafond, même émetteur, même file d'automations.
       */
      balayerRisque: lanceurBalayageRisque({
        pool,
        file: queue,
        emetteur,
        automations: automationStore,
        // eslint-disable-next-line no-console
        journal: (m) => console.warn(m),
      }),
      /**
       * Le second facteur d'une personne, depuis l'exploitation (le cas multi-espace, que l'admin d'un espace ne
       * peut pas trancher). Journalisé dans chacun de ses espaces, avec l'adresse de l'exploitant pour acteur.
       */
      reinitialiserMfa: async (email, par) => {
        const identityId = await mfaStore.reinitialiserParEmail(email);
        if (identityId === null) return null;
        const espaces = new Set((await mfaStore.comptes(identityId)).map((c) => c.tenantId)).size;
        // Le facteur est déjà retiré : un journal en échec ne doit pas faire croire que rien n'a eu lieu.
        await tenter('audit ignoré:', () => auditParIdentite(identityId, 'mfa.reinitialise', { par: 'exploitation' }, par));
        return { identityId, espaces };
      },
    },
    // Le réglage du plafond de l'API par espace : lu par le limiteur de `/v1` et `/mcp`, écrit par `/ops`.
    plafondApi: new PgPlafondEspaceStore(pool, auditStore),
    // Le numéro fourni côté client (lot 3b) : la page « Connecter WhatsApp » obtient un numéro de la réserve et lit le
    // code capté par l'Asterisk. Julien est prévenu sous le seuil, au plus une fois par jour : le verrou court n'est
    // jamais relâché, son échéance EST le silence, commun à toutes les copies de l'API.
    numeroFourni: {
      numeros: numerosFournis,
      numeroConnecte,
      fenetreSansRetour,
      erreurNumeroDeLApplication,
      finiChezMeta,
      deviseDe,
      verrous: verrousCourts,
      alertes: creerAlertesReserve({ verrous: verrousCourts, envoyer: (texte) => sendTelegram(`[mba-${NOM_API}] ${texte}`) }),
      seuilReserve: config.ALERTE_RESERVE_SEUIL,
      abonnements: abonnementsNumero,
      abonnement: {
        ouvrir: (tenant, retour, payeur) => ouvrirAbonnement(abonnementDuNumero, tenant, retour, payeur),
        portail: (tenant, payeur) => ouvrirPortail(abonnementDuNumero, tenant, 'console', payeur),
        // « Abandonner » d'un abonné (lot 4, B) : la clé restreinte doit pouvoir écrire les abonnements.
        programmerFin: (abonnementId) => programmerFinDuNumero(abonnementDuNumero, abonnementId),
      },
      // Le numéro inclus dans le Pro (lot 6, B2b) : un Pro vivant l'attribue sans paiement.
      offre: offreQuiInclutLeNumero,
      // La filière application : le QR code de la page, et l'état qui dit « relié ».
      application: connexionApplication,
    },
    // L'état de l'abonnement du numéro (lot 4), pour le bandeau de la console : la seule lecture.
    abonnementNumero: { etat: (tenant) => abonnementsNumero.etatDeLEspace(tenant) },
    /**
     * Les e-mails du produit (lot 7) : la section « E-mails » de `/ops`, le webhook signé de Resend (sans secret, il
     * refuse tout), le lien de désinscription (signé par `AUTH_SECRET`, pour ce seul usage) et les préférences de la
     * personne connectée.
     */
    opsEmails: {
      store: emailsProduit,
      envoyer: envoisResend ? (message) => envoisResend.produit(message) : null,
    },
    // Les pages internes de `/ops` (2026-12-15) : la ville Scaleway et la poste des e-mails, en base.
    opsPages: { store: new PgOpsPagesStore(pool) },
    // Les pages de proposition (2026-12-22) : `/ops` les écrit, la page privée de la vitrine les lit avec son mot de passe.
    opsPropositions: propositions,
    marquePublique: { marques: marquesStore, domaineAgences: config.DOMAINE_AGENCES },
    propositionsPubliques: { propositions, secret: config.AUTH_SECRET, alerter: (texte) => { void sendTelegram(`[mba-${NOM_API}] ${texte}`); } },
    emailEntrant: {
      secret: config.EMAIL_ENTRANT_SECRET,
      fils: filsEmail,
      compteur: compteurDebit,
      rangerPiece: magasinObjets !== null && config.CHAT_SITE_FICHIERS_MO > 0
        ? (piece) => documentsContact.deposerPiece(piece, config.CHAT_SITE_FICHIERS_MO * 1024 * 1024)
        : null,
      optOut: creerOptOutEntrant({
        desabonner: (tenant, waId, messageId) => contactStore.setOptInByWaId(tenant, waId, 'opted_out', 'personne', SOURCE_STOP_EMAIL, messageId),
        liste: listeDeLAgent,
        programmer: (job, quand) => queue.enqueue(FILE_RETRAIT_STOP, job, { groupId: job.tenantId, startAfter: quand }),
        now: () => Date.now(),
      }),
    },
    resendWebhook: {
      secret: config.RESEND_WEBHOOK_SECRET,
      noterEvenement: (resendId, ev, le) => emailsProduit.noterEvenementResend(resendId, ev, le),
      desinscrireDesCommerciaux: (identityId) => emailsProduit.desinscrire(identityId, 'commercial'),
      // Les rebonds et plaintes des liens d'inscription (lot identité B) : comptés par jour, une alerte au seuil.
      noterRetourInscription: creerSuiviRetoursInscription(compteurDebit, async (texte) => { await sendTelegram(`[mba-${NOM_API}] ${texte}`); }, (email) => inscriptionsSansSuite.oublierAdresse(email)),
    },
    desinscriptionEmails: {
      lire: (jeton) => lireJetonDesinscription(jeton, config.AUTH_SECRET),
      desinscrire: (identityId, categorie) => emailsProduit.desinscrire(identityId, categorie),
      oublierInscription: (demandeId) => inscriptionsSansSuite.oublierParDemande(demandeId),
    },
    // La pièce reçue par un bloc Question (2026-11-02) : le lien d'un Appel API de scénario, quinze minutes. Le fichier
    // se relit par la MÊME lecture que l'Inbox et l'API ; chaque téléchargement laisse sa trace à l'admin de l'espace.
    pieceQuestion: {
      lire: (jeton) => lireJetonPiece(jeton, config.AUTH_SECRET, new Date()),
      conversations: conversationsV1,
      lireMediaMessage,
      tracer: (tenant, idInterne) => auditStore.record(tenant, { userId: null, email: null }, 'piece.telechargee', { kind: 'message', id: idInterne }),
      limiteur: new RateLimiter(30, 60_000),
    },
    // Les préférences d'e-mails et l'accord publicitaire (pixel, lot 2) de la personne connectée.
    emailsMoi: { store: emailsProduit, partage: conversionsMeta },
    // La réserve de numéros fournis (lot 3a). Sans clé DIDWW ou sans trunk, la déclaration rend 503 et la lecture marche.
    opsNumeros: {
      numeros: numerosFournis,
      abonnes: abonnementsNumero,
      didww: config.DIDWW_API_KEY && config.DIDWW_TRUNK_OTP_ID
        ? { client: creerClientDidww({ cle: config.DIDWW_API_KEY, url: config.DIDWW_API_URL }), trunkId: config.DIDWW_TRUNK_OTP_ID }
        : null,
    },
    // L'activation des espaces dans `/ops` (lot 0 du CSM virtuel) : une lecture seule, bornée et sous délai.
    opsActivation: { lecteur: new PgActivationStore(pool), inscriptions: inscriptionsSansSuite },
    // L'onglet « Appels » de /ops : les noms et les codes des espaces ; le compteur et les offres sont ceux du limiteur.
    opsAppels: new PgEspacesDesAppels(pool),
    opsParcours: { lecteur: lecteurParcours },
    support: depsSupport,
    // Le contrat OpenAPI (lot 16) : il ne dépend que du code, `GET /openapi.json` le sert tel quel.
    openapi: { contrat: contratOpenapi },
    // Le texte du courriel se construit dans la route (testée).
    contactVitrine: courrielVitrine,
    paysVitrine: new PgPaysDesClients(pool),
    // Le livre blanc : HubSpot par le point d'envoi public de l'API Forms, SANDBOX quand le visiteur a coché WhatsApp,
    // et le courriel de l'équipe en secours. Chaque moitié se coupe par sa variable vide (`src/config.ts`).
    livreBlancVitrine: {
      hubspot: config.VITRINE_HUBSPOT_PORTAIL !== '' && config.VITRINE_HUBSPOT_FORMULAIRE_LIVRE_BLANC !== ''
        ? soumissionHubspot({ portail: config.VITRINE_HUBSPOT_PORTAIL, formulaire: config.VITRINE_HUBSPOT_FORMULAIRE_LIVRE_BLANC })
        : null,
      sandbox: config.VITRINE_ESPACE_LIVRE_BLANC !== ''
        ? depotSandbox(contactStore, auditSink, config.VITRINE_ESPACE_LIVRE_BLANC)
        : null,
      secours: courrielVitrine,
    },
    // Les rapports CSP ne comptent que venant d'une page de la console : celles de `CORS_ORIGINS` et d'`APP_URL` (la
    // console du VPS, `mba.messagingme.app`, n'existe plus depuis le 2026-10-26).
    // `URL.canParse` : une `APP_URL` mal formée ne doit pas empêcher l'API de démarrer pour un collecteur.
    cspRapports: {
      origines: [...new Set([
        ...config.CORS_ORIGINS.split(',').map((o) => o.trim()).filter((o) => o !== ''),
        ...(URL.canParse(config.APP_URL) ? [new URL(config.APP_URL).origin] : []),
      ]), ...(agences === null ? [] : [agences])],
      noter: (r) => cspRapports.noter(r),
    },
    apiKeys: {
      audit: auditSink,
      cles: apiKeyStore,
      // Le plafond de clés actives vient de l'offre (spec offres v2), lue par la source en cache.
      limiteCles: limiteClesDeLOffre,
    },
    /**
     * L'OAuth devant `/mcp` (migration 0204) : les routes publiques et celles de la console partagent le même
     * magasin, les mêmes comptes et le même secret. Ne monte rien sans `PUBLIC_API_URL`.
     */
    oauth: {
      store: oauthStore,
      comptes: userStore,
      // En Pro, tout membre est administrateur, donc peut autoriser Claude (spec du 2026-10-27) : l'offre sans cache.
      offreDe: async (tenant) => (await offresSansCache.offreDe(tenant)).offre,
      proposerDevise,
      verifyGoogle: (idToken) => verifyGoogleIdToken(idToken, config.GOOGLE_CLIENT_ID),
      secret: config.AUTH_SECRET,
      audit: auditSink,
      // Lot 15 : les autres clients MCP, par leur fiche d'identité (requête sortante gardée) ou par l'enregistrement.
      clients: { fiches: lecteurDeFichesProduction(), enregistres: new PgOauthClientsStore(pool) },
      pub: pubInscription,
    },
    oauthConsentement: {
      store: oauthStore, comptes: userStore, secret: config.AUTH_SECRET, audit: auditSink,
      offreDe: async (tenant) => (await offresSansCache.offreDe(tenant)).offre,
      proposerDevise,
    },
    v1: {
      apiKeys: apiKeyStore,
      gelNumeros,
      /**
       * Le jeton de Claude, résolu par le magasin puis gelé si sa personne dépasse les limites de l'offre (lot 6, B2a) :
       * la garde refuse alors en 402. Le rang n'est lu que pour un accès valide d'un espace limité.
       */
      oauth: {
        resoudreAcces: async (empreinte) => {
          const a = await oauthStore.resoudreAcces(empreinte);
          return a && { ...a, horsOffre: a.valide ? await gelMembres.horsOffre(a.tenantId, a.userId) : null };
        },
      },
      /**
       * Les catalogues de l'API publique. Ce bloc ne fait que brancher : le tri vit dans
       * `src/http/v1-catalogues.ts`, testé. `templates` passe par `catalogueTemplatesCache` (une minute) : un
       * template tout juste approuvé y paraît au plus une minute plus tard, en deçà de ce que l'envoi tolère
       * déjà (`templateVarInfo` garde cinq minutes).
       */
      catalogues: {
        templates: listerModeles,
        indices: templateHintStore,
        scenarios: workflowStore,
        messagesRcs: rcsMessageStore,
      },
      // Le budget mensuel des messages WhatsApp (lot 4 du budget) : au nom d'une CLÉ, jamais d'un administrateur, donc
      // poser ou baisser seulement (`src/budget-meta/reglage.ts`).
      // La clé d'une agence : ses clients nommés par `X-Client-Id`, et les MÊMES gestes que son onglet « Clients ».
      clients: agencesStore, agence: { gestes: depsClientsAgence },
      budget: {
        lire: (t) => lireBudget(reglageBudgetMeta, t),
        fixer: (t, montant) => fixerBudget(reglageBudgetMeta, t, montant, { userId: null, email: null, admin: false }),
      },
      /**
       * Le relais du Meta Business Agent : le même point de passage que l'agent IA (`creerAppelConnecteur`),
       * donc les mêmes gardes, journalisé sous l'appelant `mba`.
       */
      mbaRelais: {
        numeros: repo,
        catalogue: toolCatalog,
        // Le même résolveur que les agents IA du worker (`src/worker.ts`) : un outil MCP proposé à l'agent de Meta passe
        // par notre relais, puis par lui, avec ses gardes (source active, adresse publique, transport borné).
        resolveurMcp: creerResolveurMcp({ sources: agentSources }),
        requetes: agentRequetes,
        // 🔴 Projection, jamais la ligne brute (même règle que `lireContact` du worker) : le numéro, le BSUID
        // et le statut d'opt-in n'ont rien à faire dans ce qui part vers le système du client.
        contacts: contactStore,
        appeler: creerAppelConnecteur({
          sources: agentSources,
          requetes: agentRequetes,
          inbox: inboxStore,
          fiche: contactStore,
          fuseau: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
        }),
        journal: journalAppels,
        // La forme de l'en-tête du numéro, jamais sa valeur : sans ce journal, une macro que Meta cesserait de
        // remplir serait invisible.
        // eslint-disable-next-line no-console
        journaliserForme: (f) => console.info(`mba-relais: en-tete du numero ${f}`),
        // Borne l'attente d'un envoi avant de répondre à Meta, qui coupe un outil vers trois secondes
        // (`DELAI_REPONSE_ENVOI_MS`, `src/http/mba-relais.ts`).
        attendre: (ms) => dormir(ms),
        // Un envoi qui échoue après « C'est parti » est dit à l'agent de Meta par un événement (gardes dans le
        // module, testé).
        signalerEchecTardif: creerSignalerEchecTardif({
          inbox: inboxStore,
          numeros: repo,
          envoyer: async (t, pn, to, event) => (await metaFactory.mbaClientForTenant(t)).agentEvent(pn, to, event, AbortSignal.timeout(10_000)),
          // eslint-disable-next-line no-console
          journal: (ligne) => console.log(ligne),
        }),
        enVol: travauxEnVol,
        // Les gestes maison : les mêmes fonctions que les agents IA et le mini-CRM, aucune réécrite ici.
        maison: {
          poserTag: workflowRuntime.poserTagDepuisAgent,
          ecrireChamp: async (t, waId, champ, valeur) => { await contactStore.mergeFieldsByPhone(t, waId, { [champ]: valeur }); },
          // La même liste que la ligne rouge de l'onglet Outils (`mbaOutils.champs`), sinon l'écran et le relais
          // ne seraient pas d'accord sur ce qui existe.
          champExiste: async (t, champ) => (await fieldStore.list(t)).some((f) => f.key === champ),
          contacts: contactStore,
          // En base, partagé par les copies de l'API : un rappel servi par une autre copie ne renvoie rien.
          antiRejeu: verrousCourts,
          inbox: inboxStore,
          // Les deux gestes qui envoient : ils rendent le fil sur toute issue ratée, exception comprise
          // (`src/mba/gestes-envoi.ts`, testé).
          ...creerGestesEnvoi({
            // Le Builder seul : la cible d'un outil de l'agent de Meta hors du Builder n'envoie rien (relu à chaque appel).
            graphePublie: async (t, id) => { const w = await workflowStore.getById(id, t); return w?.rayon === 'general' ? w.graph : null; },
            fenetreOuverte: async (t, waId) => (await inboxStore.getWindowOpenByWaIds(t, [waId])).get(waId) === true,
            contacts: contactStore,
            // Les deux types de l'agent de Meta (`src/workflow/lancements.ts`) : le bloc part du graphe réduit, sans
            // garde de fenêtre (vérifiée juste avant) ni publication ; le scénario suit la règle du bouton de l'Inbox.
            envoyerDepuisBloc: (t, workflowId, graphe, contact, noeudId) =>
              workflowRuntime.lancements.lancer({ type: 'agent_meta_bloc', tenantId: t, workflowId, graphe, contact, noeudId }),
            lancerScenario: (t, workflowId, waId, ouverte) =>
              workflowRuntime.lancements.lancer({ type: 'agent_meta_scenario', tenantId: t, workflowId, waId, fenetreOuverte: ouverte }),
            fil,
            // On ne prend le fil qu'une fois le tour de l'agent de Meta fini.
            attendreFinDuTour: creerAttendreFinDuTour({
              inbox: inboxStore,
              attendre: (ms) => dormir(ms),
              maintenant: () => Date.now(),
              // eslint-disable-next-line no-console
              journal: (ligne) => console.log(ligne),
            }),
            inbox: inboxStore,
            offres,
          }),
        },
      },
      // Les fiches de l'API publique : identité multi-clés, consentement journalisé, lecture.
      contacts: creerServiceContactsV1({
        contacts: contactStore,
        fields: fieldStore,
        audit: auditSink,
        joignabiliteRcs: async (tenant, e164) => {
          const agentId = await workflowRuntime.rcsStack.agents.agentIdForTenant(tenant);
          if (!agentId) return null;
          // Les deux formes de clé du cache (`+33…` des campagnes, chiffres seuls des scénarios et de l'Inbox).
          return joignabiliteRcsToutesFormes(rcsJoignabilite, agentId, e164, Date.now());
        },
      }),
      sends: depsEnvois,
      /**
       * `POST /v1/messages/whatsapp` : un simple texte dans la fenêtre de 24 h. Ce bloc ne fait que brancher :
       * les quatre gestes (fenêtre, désabonnement, envoi, trace) vivent dans `repondreDansLaFenetre`, partagé
       * avec la console et le serveur MCP.
       * 🔴 `estDesabonne` y est branchée, requise par le type : une machine ne parle pas à quelqu'un qui a dit
       * STOP, et la règle vise tout ce qui n'est pas un opérateur humain, pas une liste d'appelants.
       */
      messages: {
        repondre: depsRepondre,
        // La même résolution de fiche, sur le même dépôt, que `/v1/contacts` et `/v1/sends`. La route demande
        // `jamais` : un message simple ne crée pas de fiche.
        resoudreFiche: (tenant, cles, o) => resoudreFiche(contactStore, tenant, cles, o),
        // Le fil cherché, jamais créé : un refus ne laisse pas de fil vide dans l'Inbox. Même fragment que le
        // bouton « Ouvrir la conversation » du mini-CRM, qui refuse un contact supprimé comme un contact
        // bloqué : c'est la garde de blocage de cette route.
        inbox: inboxStore,
        // « Mon application répond » (lot 12, B) : ses réponses sortent du quota du jour.
        enModeApplication: fil.enModeApplication,
        // Le corps de Meta tel quel (`POST /v1/messages`, lot 13, domaine 2).
        envoyerMessage,
      },
      /**
       * `POST /v1/messages/rcs`. Ce bloc ne fait que brancher : les gardes du RCS vivent dans
       * `envoyerRcsLibre`, la même fonction que le bouton RCS de l'Inbox (`depsRcsLibre`).
       */
      messagesRcs: {
        // La même résolution de fiche que `sends` et `messages`, sur le même dépôt que `/v1/contacts` : sinon
        // une personne serait trouvée par une route et pas par l'autre. Ses quatre paramètres passent.
        resoudreFiche: (tenant, cles, o) => resoudreFiche(contactStore, tenant, cles, o),
        contacts: contactStore,
        rcs: depsRcsLibre,
        inbox: inboxStore,
        // `app_human`, comme les autres machines : le scénario cesse d'avancer seul. Qui a parlé est porté par
        // l'origine du message (`api`).
        takeControl: fil.prisEnEcrivant,
      },
      /**
       * La lecture des fils (lot 13, domaine 1) : un magasin à part, en lecture seule, et la MÊME lecture d'un fichier
       * reçu que l'Inbox (`lireMediaRecu`, ses plafonds et son délai de Meta).
       */
      conversations: {
        conversations: conversationsV1,
        lireMediaMessage,
      },
      // Les modèles (lot 13, domaine 3) : la création de l'écran Modèles, au format de Meta.
      templates: creationModeles,
      // Les scénarios (spec 2026-11-02) : le MÊME service que les outils MCP.
      scenarios: depsScenariosApi,
      // Les webhooks sortants par une clé (lot 13, domaine 4) : la MÊME gestion que la console et les outils MCP.
      webhooks: { gestion: gestionEvenements, audit: auditSink },
      /**
       * Les contacts complets (lot 13, domaine 5) : le MÊME référentiel des champs que l'écran Contenu, et l'effacement
       * de la purge du mini-CRM (même limite du jour, même retrait chez l'agent de Meta, même suivi en fond).
       */
      contactsAdmin: {
        champs: fieldStore,
        contacts: contactStore,
        suppressionsDuJour: quotaSuppressions,
        listeDeLAgent,
        enVol: travauxEnVol,
        audit: auditSink,
      },
      /**
       * Serveur MCP (`POST /mcp`) : les mêmes fonctions que la console, jamais des variantes. Un outil MCP
       * n'est qu'un second appelant : une garde qui change (fenêtre de 24 h, prise de fil, scope tenant) change
       * pour les deux d'un coup.
       */
      mcp: {
        // La carte des marchands d'abord : nos propres clients ne coûtent aucune lecture de plus.
        paroleDe: async (tenant) => ((await adresses.consoleDuMarchand(tenant)) === null ? null : adresses.parole(tenant)),
        // Une agence gère ses clients par Claude : les MÊMES gestes et la MÊME facture que ses pages « Clients » et « Facturation ».
        agence: {
          gestes: depsClientsAgence, historique: (tenant, periode) => historiqueDeLAgence(pool, tenant, periode),
          facturation: (tenant, payeur) => vueDeLAgence(depsAgence, tenant, payeur), couts: (tenant, periode) => coutsDeLAgence(pool, tenant, periode),
        },
        // L'offre de l'espace (lot 6) : la même vue que la console, pour l'outil `get_plan`, et le MÊME paiement du Pro que
        // la page de l'offre, pour `subscribe_pro` (spec offres v2), qui revient sur la page publique « paiement reçu ».
        offre: {
          vue: vueOffre,
          pro: {
            ouvrir: (tenant, periodicite, payeur, retour, formule) => ouvrirPro(proDeLaConsole, tenant, periodicite, payeur, retour, formule),
            // La base, jamais `offres` (son cache) : c'est elle que le webhook de Stripe écrit.
            attente: {
              formuleVivante: (tenant) => abonnementsOffre.formuleVivante(tenant),
              invalider: (tenant) => offres.invalider(tenant),
              attendre: (ms) => dormir(ms),
              maintenant: () => Date.now(),
            },
          },
          // Les factures et le tarif réel (`get_billing`, B10, livraison 6a) : les MÊMES lectures que l'onglet Facturation.
          gestion: offreDeLaConsole,
          // L'option ligne de crédit prise depuis Claude (`take_credit_line`, plan 2026-11-13) : la MÊME prise que l'onglet,
          // retour sur « paiement reçu » ; son état, l'option vivante (le magasin appelé sur son objet, il lit `this.pool`).
          option: {
            ouvrir: (tenant, places, payeur) => ouvrirOption(optionDeLaConsole, tenant, places, payeur, 'claude'),
            etat: (tenant) => optionsCreditWhatsapp.vivante(tenant),
          },
        },
        // Le budget mensuel des messages WhatsApp (lot 4 du budget) : la MÊME fonction que `/v1/message-budget`.
        budgetMessages: {
          lire: (t) => lireBudget(reglageBudgetMeta, t),
          fixer: (t, montant, auteur) => fixerBudget(reglageBudgetMeta, t, montant, auteur),
        },
        // Le compte (B10, livraison 6b) : les MÊMES dépôts que les pages Clés d'API, Applications autorisées, Mon compte et
        // Compte & équipe, passés entiers (leurs méthodes lisent `this`), et le MÊME journal.
        compte: {
          cles: apiKeyStore, autorisations: oauthStore, emails: emailsProduit, espace: { users: userStore, audit: auditSink },
          // L'équipe (B10, livraison 6c) : ses écritures directes, par le MÊME dépôt et le MÊME journal que Compte & équipe.
          equipe: { users: userStore, audit: auditSink, groupes: groupesStore },
          // Le numéro (B10, livraison 6d) : la MÊME lecture que la confirmation de l'Accueil, appelée à la demande.
          numero: { bilanDeconnexion: (t: string) => depsEmbeddedSignup.bilanDeconnexion(t) },
          // Le journal d'audit (B10, livraison 7f-1) : le MÊME dépôt que la route de Sécurité > Audit trails, passé entier.
          journal: auditStore,
        },
        // La création d'une clé d'API (spec offres v2) : la MÊME fonction que la route de la console, pour `create_api_key`.
        cles: { cles: apiKeyStore, limiteCles: limiteClesDeLOffre, audit: auditSink },
        // Les webhooks entrants (B10, livraison 7a) : le MÊME dépôt (passé entier), la MÊME base et le MÊME journal que l'écran Webhooks.
        webhooksEntrants: { depot: webhookStore, baseUrl: adresses.api, audit: auditSink },
        // L'e-mail (B10, livraison 7b) : les MÊMES dépôts (passés entiers), le MÊME résolveur et le MÊME journal que ses écrans.
        email: { comptes: emailAccounts, modeles: emailTemplates, resolver: emailResolver, audit: auditSink, reponses: reponsesEmail },
        // Les formulaires WhatsApp (B10, livraison 7c) : le MÊME câblage que l'écran Formulaires et le oui.
        formulaires: depsFormulaires,
        // Les automations (B10, livraison 7d) : le MÊME câblage que l'écran Automation et le oui.
        automations: depsAutomations,
        // L'éditeur de scénario (B10, livraison 7e-1) : le MÊME câblage que ses routes.
        editeurScenarios: depsEditeurScenarios,
        // La médiathèque (B10, livraison 7e-2) : le MÊME câblage que l'écran Médias, et le MÊME téléchargement gardé que
        // l'en-tête d'un modèle, sous les MÊMES places de la copie.
        medias: { depot: depsMediatheque, telecharger: telechargerFichierProduction, places: placesDeTelechargement },
        // Le journal d'audit de l'espace (lot 1 du CSM virtuel, B0c) : le serveur MCP y trace chaque écriture réussie.
        journal: auditSink,
        attente: attenteMessagesMcp,
        // Les modèles (lot 13, domaine 3) : la MÊME création que `POST /v1/templates`, la MÊME liste que le catalogue. La
        // grille de Meta du Crédit WhatsApp donne à Claude le prix d'un message (plan 2026-11-06).
        modeles: { ...creationModeles, lister: listerModeles, oublier: oublierModeles, grilleMeta: () => reglagesCreditWhatsapp.grilleEnVigueur() },
        // Le connecteur Shopify (2026-10-21) : la MÊME gestion que la carte de la console.
        shopify: gestionShopify,
        // L'intégration Klaviyo (lot B2) : le MÊME câblage que la carte de la console.
        klaviyo: depsKlaviyo,
        // Le RCS (lot 7 du CSM, livraison 7.6) : le MÊME câblage que l'Accueil et la page Messages RCS.
        rcs: { canal: depsCanalRcs, messages: rcsMessageStore },
        // HubSpot (lot 7 du CSM, livraison 7.8) : les MÊMES objets que Tools > Intégrations > HubSpot et l'Accueil.
        hubspot: {
          connecteur: depsHubspotConnecteur, installation: depsHubspotInstall, compte: depsAccount,
          // Les automations HubSpot et les étapes de vente (livraison 7.9) : les MÊMES objets que leurs routes.
          lignes: depsLignesHubspot, etapes: depsHubspotPipelines,
          // Les champs importés et les listes (livraison 7.10) : les MÊMES objets que leurs routes.
          champs: depsHubspotChamps, listes: depsHubspotImport,
        },
        // La chaîne WhatsApp (lot 7 du CSM, livraison 7.11) : le MÊME objet que le menu Chaîne (`depsChannelsMe`).
        chaine: depsChannelsMe,
        // Mes tableaux (lot 7 du CSM, livraison 7.12) : le MÊME magasin que leur route (`workflowReports`), passé entier.
        tableaux: reportStore,
        // Les publicités (lot 7 du CSM, livraison 7.14) : le MÊME objet que leurs routes (`depsPubs`).
        publicites: depsPubs,
        // L'intégration WooCommerce (lot 2, temps 2b) : la MÊME gestion que la carte et l'écran Automation ; le magasin ENTIER.
        woocommerce: { gestion: gestionWoo, lignes: lignesWoo, store: wooStore, reprise: repriseWoo },
        // L'intégration Calendly (tâche 9) : la MÊME lecture que la carte, le magasin ENTIER (ses méthodes lisent `this`).
        // Et le résumé des relances des invités sans RDV (pilote Calendly du CSM, lot A), le magasin ENTIER lui aussi.
        calendly: {
          magasin: calendlyStore,
          relances: relancesCalendly,
          disponible: calendlyBranchable(chiffrementPret, config.PUBLIC_API_URL),
        },
        // L'intégration Google Sheets (tâche 8) : la MÊME lecture que la carte (`src/google/lecture.ts`), le magasin ENTIER et
        // le MÊME cache de jetons d'accès que ses routes.
        googleSheets: {
          magasin: googleConnexions, jetons: jetonsGoogle, http: fetchGoogle, retry: oauthGoogle.retry,
          dechiffrer: (chiffre) => decryptSecret(chiffre, config.ENCRYPTION_KEY),
          disponible: googleSheetsDisponible({ chiffrementPret, clientId: oauthGoogle.clientId, clientSecret: oauthGoogle.clientSecret, cleApi: config.GOOGLE_PICKER_API_KEY, numeroProjet: config.GOOGLE_PROJECT_NUMBER }),
        },
        // L'agent de Meta (lot 7 du CSM, livraison 7.1) : le MÊME câblage que ses routes ; ses suppressions signées `mcp`.
        agentMeta: { ...depsMba, journaliserSuppression: journaliserSuppressionMba('mcp') },
        mbaOutils: depsMbaOutils,
        reglerMbaHandoff,
        // La publication de l'agent de Meta (livraison 7.5) : la MÊME façade que la route de l'onglet Outils, pour l'aperçu.
        mbaPublication: publicationMba,
        // Les achats Shopify d'une fiche (B10, livraison 7f-2) : la MÊME lecture que l'onglet Shopify de la fiche.
        achatsShopify: (tenant, contactId) => ventesStore.achatsDuContact(tenant, contactId),
        // Le statut d'un message (lot 13) : la MÊME lecture que `GET /v1/messages/{id}`.
        messagesApi: conversationsV1,
        // L'envoi au format de Meta (lot 13, domaine 2) : le MÊME que `POST /v1/messages`.
        envoyerMessage,
        // La fonction de chaque outil se vérifie sur la même offre en cache (lot 6, B2a).
        offres,
        ...depsRepondre,
        contacts: contactStore,
        // Les segments enregistrés (B10, livraison 7g-5) : le MÊME dépôt que leur route, passé entier.
        segmentsEnregistres: segmentsEnregistresStore,
        // Les campagnes depuis l'assistant (2026-10-20) : le câblage de la route des campagnes, la lecture des modèles de
        // `POST /v1/sends` (catégorie lue chez Meta, numéro de l'espace) et les codes de confirmation (migration 0245).
        campagnes: { route: depsCampagnes, modeles: depsEnvois, confirmations: new PgConfirmations(pool) },
        // La suppression de contacts en masse depuis l'assistant (2026-10-26) : la sélection et l'effacement, que l'outil
        // emploie lui-même.
        suppression: depsSuppression,
        // Les champs depuis l'assistant (2026-10-20) : le MÊME référentiel que l'écran et `/v1/fields`, et le champ de base
        // créé à la volée comme l'action en masse de la console.
        champs: fieldStore,
        ensureSocleField: async (tenant, key, label, type) => { await ensureFieldByKey(fieldStore, tenant, key, label, type); },
        // La pose d'étiquettes de `tag_conversation` : le MÊME module que la fiche et l'agent, appelé SANS publier.
        etiquettes: workflowRuntime.etiquettes,
        // Les étiquettes du menu Contenu et la création d'un contact (lot 1 du CSM virtuel, B10) : le MÊME magasin et la
        // MÊME création que les routes de la console.
        referentielEtiquettes: tagStore,
        createOneContact: creerUnContactALaMain,
        // L'import d'un CSV, les listes de conformité, l'historique, le bilan et l'export d'une fiche (B10, livraison 1b) :
        // les MÊMES magasins que les routes de la console, passés entiers.
        importCsv: { contacts: contactStore, userFields: fieldStore, defaultCountry: config.DEFAULT_COUNTRY as CountryCode },
        listesContacts: contactStore,
        historiqueContacts: contactHistoryStore,
        bilanContact: chiffrage,
        // La fiche d'un contact (B10, livraison 7g-4) : le MÊME dépôt que la fiche de la console, passé entier.
        editionFiche: contactStore,
        // Les marques, la transcription et les réglages de prise et de reprise de l'Inbox (B10, livraison 2a) : les MÊMES
        // objets que les routes de l'Inbox et des paramètres.
        marquesConversation: inboxStore,
        ouvrirConversation: ouvrirConversationInbox,
        reglagesInbox: settingsStore,
        // Le fichier d'un message (B10, livraison 2c) : la MÊME lecture que l'Inbox et l'API, plafonnée pour Claude.
        lireImageRecue,
        // Les réglages de l'agent IA (B10, livraison 3a) : les MÊMES objets que ses onglets, Sécurité > IA et sa page.
        bibliothequeOutils: toolCatalog,
        historiqueReglages: historiqueStore,
        mentionIa: settingsStore,
        agentsConformite: agentStore,
        sessionsAgents: agentSessions,
        // Les systèmes connectés des agents (B10, livraison 4a) : les MÊMES dépendances que leurs routes.
        systemesApi: depsSystemesApi,
        // Les appels des systèmes et leur branchement sur un agent (B10, livraison 4b) : les MÊMES dépendances que leurs routes.
        appelsApi: depsAppelsApi,
        branchementAppels: depsOutilsAgent,
        // Les serveurs MCP des agents et leurs outils importés (B10, livraison 4c) : les MÊMES dépendances que leurs routes.
        serveursMcpApi: depsServeursMcp,
        // La main du fil de `control_conversation` : le MÊME contrôle que les boutons « Prendre » et « Rendre la main ».
        fil,
        // Ce que montre Compte & équipe, état compris (B10, livraison 6c).
        listerMembres: async (tenant) => (await userStore.list(tenant)).map(membreListe),
        // Les scénarios par leur recette (spec 2026-11-02) : le MÊME service que `/v1/scenarios`.
        scenariosApi: depsScenariosApi,
        // Le déroulé d'un contact, les deux journaux d'erreurs et le lien de test (lot 1 du CSM virtuel, B6b) : les
        // magasins de la console, jamais des variantes.
        deroule: new PgDeroule(pool),
        erreurs: erreursLivraison,
        liensDeTest: workflowStore,
        // Ce qui tient encore à un scénario, que `get_scenario` rend avec ses départs (B10, livraison 7g-6) : le MÊME dépôt.
        attachesDesScenarios: workflowStore,
        // Le numéro de Meta, comme le lien de test de la console (jamais celui de la seule application).
        numeroAffiche: async (tenant) => (await phoneStatusStore.getPhoneNumber(tenant))?.displayPhoneNumber ?? null,
        // Les prérequis d'une mise en service (lot 1 du CSM virtuel, B7) : les services et les dépendances de la console.
        prerequis: {
          etatDuCompte: (tenant) => lireEtatDuCompte(depsAccount, tenant),
          demanderCode: (tenant, methode) => demanderCodeNumero(depsEmbeddedSignup, { tenantId: tenant, methode }),
          activer: (tenant, code, tracer) => activerNumero(depsEmbeddedSignup, { tenantId: tenant, ...(code === undefined ? {} : { code }) }, tracer),
          support: depsSupport,
        },
        // Le oui de mise en ligne et les versions (CSM, B2 et B3) : le MÊME objet que la page de la console.
        misesEnLigne,
        // Les widgets de l'écran, le MÊME objet : un outil MCP n'est qu'un second appelant de leur gestion.
        widgets: widgetsDeLaConsole,
        scenarios: workflowStore,
        // La checklist « Bien démarrer » (B10, livraison 7g-1), pour `get_setup_state` : le MÊME dépôt que sa route, passé entier.
        demarrage: demarrageStore,
        // Les webhooks sortants : la MÊME gestion que la route, et le même audit. À côté, les abonnements d'une IA (`events/*`).
        evenements: { gestion: gestionEvenements, audit: auditSink, abonnementsIa },
        // Le savoir-faire du CSM pour toute IA (`get_playbook`) : fermé à tous, sauf les espaces d'essai des fonctions MCP
        // pas encore ouvertes, le MÊME interrupteur que les événements (`MCP_EVENEMENTS_ESPACES`).
        guide: { ouvertA: (tenant) => espacesDesAbonnementsIa.has(tenant.toLowerCase()) },
        // Les chiffres de l'espace (2026-10-13) : les MÊMES fonctions que la route des statistiques de la console.
        chiffres: {
          stats: statsStore, conversationStats: conversationStatsStore,
          getCostSeries: chiffrage.getCostSeries, getCoutMessages: chiffrage.getCoutMessages,
          getCoutParCampagne: chiffrage.getCoutParCampagne, getCoutIa: chiffrage.getCoutIa,
          // Le chiffre d'affaires attribué : la lecture de Quantitatif > Shopify (plan 2026-10-30).
          chiffreVentes: lireChiffreVentes,
          // Le reste des chiffres de la console (B10, livraison 7f-1) : le MÊME câblage que la route des statistiques.
          route: depsStatistiques,
        },
        // L'agent IA et le crédit : les MÊMES objets que leurs routes. Seul le journal des suppressions de
        // connaissance change, pour signer l'origine `mcp`.
        agentIa: {
          gestion: agentsDeLaConsole,
          connaissance: { ...connaissanceDeLaConsole, journaliserSuppression: journaliserSuppressionDe('mcp') },
          essai: essaiDeLaConsole,
          paiement: paiementDeLaConsole,
          outils: toolCatalog,
          // Les actions parties dans une conversation, pour `get_conversation` (actions de l'agent IA, livraison C).
          actions: new PgActionsAgent(pool),
          reglages: settingsStore,
          repondeur: repondeurDeLaConsole,
          // Le Crédit WhatsApp de la console, plus un numéro sur la ligne ou non (`get_credit` n'en parle que là ; l'onglet
          // paraît aussi pour l'option, lot 4a).
          creditWhatsapp: { ...creditWhatsappDeLaConsole, surLaLigne: (t) => surLaLigne(portesCreditWhatsapp, t) },
        },
        // La connexion du numéro depuis Claude Code (lot 3c) : le lien signé avec le secret des sessions, vers la page
        // `/brancher` de la console, et la MÊME lecture de l'état que cette page.
        numero: {
          connexion: connexionNumeroMcp,
          etat: lireEtatNumeroMcp,
          ouvrirPortail: (tenant, payeur) => ouvrirPortail(abonnementDuNumero, tenant, 'console', payeur),
          // Lot 4 : la seule lecture de l'état, et le réabonnement du même numéro (retour sur `/paiement-recu`).
          abonnement: (tenant) => abonnementsNumero.etatDeLEspace(tenant),
          ouvrirAbonnement: (tenant, payeur) => ouvrirAbonnement(abonnementDuNumero, tenant, 'claude', payeur),
          // Lot 6, B2b : la suite du numéro que le Pro annonce (le rappel), et le choix de le rendre à la fin du Pro.
          suiteDuPro: async (tenant) => {
            const s = await abonnementsOffre.suiteDuNumero(tenant);
            return s === null || s.finPrevueLe === null ? s : { ...s, devise: await deviseDe(tenant) };
          },
          rendreLeNumero: (tenant, rendre) => abonnementsOffre.rendreLeNumero(tenant, rendre),
        },
      },
    },
  });

  /**
   * L'attente du pool, versée en base une fois par minute. Chaque processus a son propre pool : une ligne par
   * processus et par minute, sous son nom (`NOM_API` ici), jamais agrégées, pour savoir lequel souffre. Une seule
   * minuterie, posée à la main, `unref` (elle ne retient pas le process) et arrêtée dans l'arrêt propre.
   */
  /**
   * La latence HTTP, sous le même nom de copie. ⚠️ PAS dans `sansSeMesurer` : la suspension vaut pour tout le
   * processus, et sur un pool saturé ce vidage attendrait jusqu'au délai de connexion, rendant la saturation
   * invisible au moment exact où elle a lieu. Il compte donc pour une acquisition par minute, ce qui est vrai.
   */
  const viderLatences = async (): Promise<boolean> => {
    const [latences] = await Promise.all([
      viderLatencesVersLaBase(httpLatencesStore, mesureLatence, NOM_API, new Date(), (err) => {
        // eslint-disable-next-line no-console
        console.error('latences-http: écriture impossible:', messageDe(err));
      }),
      // La charge par espace (incident 12), même rythme, même règle : une écriture en échec reprend ses lignes.
      viderEspacesVersLaBase(httpEspacesStore, mesureEspaces, NOM_API, new Date(), (err) => {
        // eslint-disable-next-line no-console
        console.error('http-espaces: écriture impossible:', messageDe(err));
      }),
    ]);
    return latences;
  };
  /**
   * La surveillance des workers (`src/ops/surveillance-workers.ts`) : l'API est le seul processus qui ne dépend pas
   * d'eux, c'est donc elle qui prévient quand l'un se tait. Une alerte par épisode pour tout le service, même avec
   * plusieurs copies : un verrou court en base décide qui envoie.
   */
  const surveillerWorkers = creerSurveillanceWorkers({
    lister: () => heartbeatStore.lister(),
    verrous: verrousCourts,
    envoyer: (texte) => sendTelegram(`[mba-${NOM_API}] ${texte}`),
  });
  /**
   * La veille de Santé (lot 4, `src/ops/veille-sante.ts`) : toutes les cinq minutes, une seule copie de l'API (un
   * verrou court en base) juge les signaux avec les MÊMES lectures que l'écran et les seuils réglés, et alerte sur
   * Telegram à chaque changement d'état, au plus une fois par signal et par demi-heure. Dans l'API, parce que le
   * processeur de la base et de la machine viennent de Cockpit, dont le jeton n'est qu'ici.
   */
  const sourcesVeilleSante = sourcesSante({
    heartbeat: heartbeatStore,
    files: opsStore,
    latencesHttp: httpLatencesStore,
    connexions: () => santeStore.connexionsBase(),
    memoires: () => memoireWorkersStore.actuelles(),
    cockpit: lecteurCockpit,
  });
  const veilleSante = creerVeilleSante({
    evaluer: async () => {
      // Pas de repli sur les défauts : des seuils illisibles font sauter le passage, au lieu d'alerter sur d'autres.
      const [entrees, lus] = await Promise.all([lireEntreesSante(sourcesVeilleSante), seuilsStore.lire()]);
      return { bilan: evaluerSante(entrees, Date.now(), lus.seuils), seuils: lus.seuils, workers: entrees.workers };
    },
    alertes: {
      dernieres: () => seuilsStore.dernieresAlertes(),
      noter: (signal, etat, mesure) => seuilsStore.noterAlerte(signal, etat, mesure),
    },
    verrous: verrousCourts,
    envoyer: (texte) => sendTelegram(`[mba-${NOM_API}] ${texte}`),
    // Chaque alerte partie fige l'état du système (plan 2026-11-21, lot 1), sans être attendue.
    incidents: (() => {
      const store = new PgIncidentsStore(pool, config.PGBOSS_SCHEMA);
      return creerCapture({
        store,
        lire: () => store.lireInstantane(),
        declencher: creerDeclencheur({ url: config.INCIDENTS_DECLENCHEUR_URL, token: config.INCIDENTS_DECLENCHEUR_TOKEN }),
      });
    })(),
  });
  const minuterieVeilleSante = setInterval(() => {
    void veilleSante().catch((err: unknown) => {
      // eslint-disable-next-line no-console
      console.error('veille-sante: passage en échec:', messageDe(err));
    });
  }, INTERVALLE_VEILLE_SANTE_MS);
  minuterieVeilleSante.unref?.();
  // La ligne de crédit d'un essai Pro terminé sans paiement (2026-12-18) : aucun événement de Stripe ne dit cette fin de
  // droit, l'API la cherche donc elle-même, toutes les dix minutes, et lui applique la fin de droit ordinaire. Deux copies
  // peuvent passer ensemble : la fin de droit a son verrou par espace, la seconde lit « en cours ».
  const minuterieOptionsDesEssais = setInterval(() => {
    void finirLesOptionsDesEssais({
      lister: (max) => essais.finisAvecOption(max),
      finDeDroit: (tenant) => finDeDroitOption(finDeDroitDeLOption, tenant, 'fin_de_droit'),
    }).catch((err: unknown) => {
      // eslint-disable-next-line no-console
      console.error('options-des-essais: passage en échec:', messageDe(err));
    });
  }, 10 * 60_000);
  minuterieOptionsDesEssais.unref?.();
  // La ligne de crédit des clients d'agence (0386) : arrêtée quand l'agence ne la paie plus, relancée quand elle la reprend. Aucun
  // événement ne dit la fin d'un mois payé. Deux copies peuvent passer ensemble : chaque geste relit ses lignes, le second n'en trouve pas.
  const minuterieLignesDesAgences = setInterval(() => {
    void alignerLesLignes({
      lister: (max) => agencesStore.lignesAAligner(max),
      arreter: (tenant) => arreterLesLignesEtLeursAttaches(cycleDeLAttache, tenant),
      relancer: async (tenant) => {
        await relancerLesLignesEtLeursAttaches(cycleDeLAttache, tenant);
        await numeroDelieStore.leverPausesLigneCredit(tenant);
      },
    }).catch((err: unknown) => {
      // eslint-disable-next-line no-console
      console.error('lignes-des-agences: passage en échec:', messageDe(err));
    });
  }, 10 * 60_000);
  minuterieLignesDesAgences.unref?.();
  const minuteriePoolAttentes = setInterval(() => {
    void viderVersLaBase(poolAttentesStore, mesureAttentePool, NOM_API, new Date(), (err) => {
      // eslint-disable-next-line no-console
      console.error('pool-attentes: écriture impossible:', messageDe(err));
    });
    // Le pool de la réception de Meta (lot 14), sous son propre nom.
    void viderVersLaBase(poolAttentesStore, mesureAttenteReception, `${NOM_API}-reception`, new Date(), (err) => {
      // eslint-disable-next-line no-console
      console.error('pool-attentes (reception): écriture impossible:', messageDe(err));
    });
    void viderLatences();
    void surveillerWorkers().catch((err: unknown) => {
      // eslint-disable-next-line no-console
      console.error('surveillance-workers: lecture impossible:', messageDe(err));
    });
    // La relance des paniers Shopify (lot 2) : dans l'API, là où vit l'envoi public. Chaque copie balaie ; la réclamation
    // en base empêche deux relances du même panier, et cette garde, deux passages qui se chevauchent dans une copie.
    if (!relancePaniersEnCours) {
      relancePaniersEnCours = true;
      void travauxEnVol.suivre(relancerPaniers(relancePaniers)
        .catch((err: unknown) => {
          // eslint-disable-next-line no-console
          console.error('shopify-relance: passage en échec:', messageDe(err));
        })
        .finally(() => { relancePaniersEnCours = false; }));
    }
    // Les rendez-vous HubSpot (menu « Scénario », lot 6b) : dans l'API aussi, pour la même raison. Le claim du tir et la clé
    // d'idempotence (l'origine) empêchent deux rappels entre copies ; cette garde, deux passages qui se chevauchent ici.
    if (!rendezVousHubspotEnCours) {
      rendezVousHubspotEnCours = true;
      void travauxEnVol.suivre(balayerRendezVous(rendezVousHubspot)
        .then((n) => {
          // eslint-disable-next-line no-console
          if (n > 0) console.log(`hubspot-rdv: ${n} rappel(s) parti(s)`);
        })
        .catch((err: unknown) => {
          // eslint-disable-next-line no-console
          console.error('hubspot-rdv: passage en échec:', messageDe(err));
        })
        .finally(() => { rendezVousHubspotEnCours = false; }));
    }
    // La relecture des boutiques WooCommerce : un tour sur quinze (quinze minutes), une copie à la fois (son verrou), et
    // jamais deux passages qui se chevauchent dans une copie (cette garde).
    toursRelectureWoo = (toursRelectureWoo + 1) % 15;
    if (toursRelectureWoo === 0 && !relectureWooEnCours) {
      relectureWooEnCours = true;
      void travauxEnVol.suivre(wooStore.avecVerrouRelecture(() => relireBoutiques(relectureWoo, Date.now()))
        .then((bilan) => {
          if (bilan !== null && (bilan.commandes > 0 || bilan.coupees > 0 || bilan.pannes > 0)) {
            journaliser('info', 'woocommerce_relecture', { ...bilan });
          }
        })
        .catch((err: unknown) => {
          // eslint-disable-next-line no-console
          console.error('woocommerce-relecture: passage en échec:', messageDe(err));
        })
        .finally(() => { relectureWooEnCours = false; }));
    }
    // Un tour sur dix (dix minutes) : le filet ci-dessous.
    toursFiletAttentes = (toursFiletAttentes + 1) % 10;
    // Le filet des templates de bloc et des mises en ligne programmées (lot 3) : au même tour, vingt au plus.
    if (toursFiletAttentes === 0 && !filetModelesDeBlocEnCours) {
      filetModelesDeBlocEnCours = true;
      void travauxEnVol.suivre(relireModelesDeBloc(publicationDesScenarios, 10, 20)
        .catch((err: unknown) => {
          // eslint-disable-next-line no-console
          console.error('modeles-de-bloc: passage en échec:', messageDe(err));
        })
        .finally(() => { filetModelesDeBlocEnCours = false; }));
    }
    // La correction du suivi après séance (6.2) : une passe à la fois par copie, une séance au plus par passe.
    const outils = outilsDuSuivi;
    if (depsCsm !== null && outils !== null && !correctionSuiviEnCours) {
      correctionSuiviEnCours = true;
      void travauxEnVol.suivre(runCorrectionSweep(depsCorrection(outils, depsCsm))
        .then((bilan) => {
          if (bilan.reprises + bilan.corriges + bilan.sansCorrection > 0) journaliser('info', 'csm_suivi_corrections', { ...bilan });
        })
        .catch((err: unknown) => {
          // eslint-disable-next-line no-console
          console.error('csm-suivi-correction: passage en échec:', messageDe(err));
        })
        .finally(() => { correctionSuiviEnCours = false; }));
    }
  }, 60_000);
  minuteriePoolAttentes.unref?.();

  installGracefulShutdown(async () => {
    clearInterval(minuteriePoolAttentes);
    clearInterval(minuterieVeilleSante);
    clearInterval(minuterieOptionsDesEssais);
    clearInterval(minuterieLignesDesAgences);
    await arreterApi({
      // Le réveil des pauses en secondes (un scénario lancé depuis l'Inbox s'endort ici) s'arrête une fois le serveur
      // fermé, avant la file et le pool dont ses reprises ont besoin.
      fermerServeur: async () => { await app.close(); await workflowRuntime.reveilCourt.arreter(ATTENTE_REVEIL_COURT_A_L_ARRET_MS); },
      travaux: travauxEnVol,
      borneMs: ATTENTE_GESTES_A_L_ARRET_MS,
      fermerFile: async () => { await queueReception.stop(); await queue.stop(); },
      // Le dernier vidage, une fois le serveur fermé et les requêtes en vol finies : sinon chaque déploiement perd sa
      // dernière minute, celle du redémarrage.
      fermerPool: async () => { await viderLatences(); await poolReception.end(); await pool.end(); },
      // eslint-disable-next-line no-console
      journal: (ligne) => console.warn(ligne),
    });
  });
  await adresses.suivre(poserConsoleDesEspaces);
  await app.listen({ port: config.PORT, host: '0.0.0.0' });
  // eslint-disable-next-line no-console
  console.log(`messagingme-mba api en écoute sur :${config.PORT}`);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
