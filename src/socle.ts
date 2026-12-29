import { setTimeout as dormir } from 'node:timers/promises';
import type { Pool } from 'pg';
import type { Config } from './config';
import type { Queue } from './queue/queue';
import { cacheCourt } from './lib/cache-court';
import { FetchTransport } from './meta/http';
import { PgCampaignRepo, PgRecipientStore } from './campaign/store.pg';
import { PgSuites } from './chat-site/suite.pg';
import { PgIntegrationBatchStore } from './signaux/integration-batch.pg';
import { creerEmetteur, annoncerAussiAuxSignaux, DUREE_CACHE_ESPACES_ACTIFS_MS } from './signaux/emetteur';
import { FILE_SIGNAUX_BATCH } from './signaux/batch';
import { PgSignauxKlaviyoStore } from './signaux/integration-klaviyo.pg';
import { FILE_SIGNAUX_KLAVIYO } from './signaux/klaviyo';
import { PgAdressesEvenementsStore, PgEnvoisEvenementsStore } from './evenements/store.pg';
import { FILE_EVENEMENTS_DISTRIBUTION } from './evenements/distribution';
import { TYPE_DU_SIGNAL } from './evenements/types';
import { creerDemandeALApplication } from './evenements/besoin-reponse';
import { FILE_EVENEMENTS_ENVOI } from './evenements/envoi';
import { PgSignauxStore } from './signaux/store.pg';
import { creerAnnonceOptOut, FILE_POUSSEE_OPTOUT } from './crm/poussee-optout';
import { annoncerAussiAHubspot, creerAnnonceHubspotStop, FILE_HUBSPOT_STOP } from './crm/hubspot-stop';
import { PgContactStore } from './crm/contact-store.pg';
import { PgUserFieldStore } from './crm/field-store.pg';
import { PgInboxStore } from './inbox/store.pg';
import { PgTenantSettingsStore } from './settings/store.pg';
import { PgFlowStore } from './flow/store.pg';
import { PgApiIdempotencyStore } from './api/idempotency-store.pg';
import { PgAuditStore } from './audit/store.pg';
import { PgErreursLivraisonStore } from './ops/erreurs-livraison.pg';
import { PgEchecsMessagesStore } from './delivery/echecs-messages.pg';
import { PgPoolAttentesStore } from './ops/pool-attentes.pg';
import { PgHttpEspacesStore } from './ops/http-espaces.pg';
import { PgHttpLatencesStore } from './ops/latence-http.pg';
import { PgMesuresFilesStore } from './ops/mesures-files.pg';
import { PgSanteStore } from './ops/sante.pg';
import { PgMemoireWorkersStore } from './ops/memoire-workers.pg';
import { PgSeuilsStore } from './ops/seuils.pg';
import { PgMesuresTachesStore } from './ops/mesure-taches.pg';
import { PgWorkflowNodeEventStore } from './workflow/node-events.pg';
import { PgTrackedLinkStore } from './links/tracked-links.pg';
import { PgWebhookStore } from './webhook-entrant/store.pg';
import { PgPhoneStatusStore } from './account/store.pg';
import { PgNumeroDelieStore } from './account/numero-delie.pg';
import { creerGardeNumeroDelie, creerGardeNumeroGele, creerGardeNumeroSuspendu } from './meta/numero-delie';
import { creerLectureSuspension, creerNumeroBloqueDeLEspace } from './numero/suspension';
import { creerGelNumeros, creerLectureGel } from './comptes/gel';
import { PgComptesStore } from './comptes/store.pg';
import { PgAbonnementsNumeroStore } from './stripe/abonnements.pg';
import { PgNumerosFournisStore } from './otp/store.pg';
import { PgOpsStore } from './ops/store.pg';
import { PgWorkerHeartbeatStore } from './ops/heartbeat-store.pg';
import { PgWorkflowStore } from './workflow/store.pg';
import { PgAutomationStore } from './automation/store.pg';
import { PgAgentStore } from './agent/agent-store.pg';
import { PgKnowledgeStore } from './agent/knowledge.pg';
import { creerRechercheSemantique } from './agent/recherche';
import { PgToolCatalog, PgJournalAppels } from './agent/catalog.pg';
import { PgCreditStore } from './agent/credits.pg';
import { PgAccesCreditIaStore } from './agent/acces-credit';
import type { DepsProvisionCle } from './agent/provisionner-cle';
import { PgCreditWhatsappReglagesStore } from './credit-whatsapp/reglages.pg';
import { PgCreditWhatsappStore } from './credit-whatsapp/credit.pg';
import { PgLignesCreditStore } from './credit-whatsapp/lignes.pg';
import { PgOptionsCreditStore } from './credit-whatsapp/options.pg';
import { creerPlacesOption } from './credit-whatsapp/places';
import { creerGardeCreditWhatsapp, creerLecteurCategorie } from './credit-whatsapp/garde';
import { creerAjustementCredit } from './credit-whatsapp/ajustement';
import { PgConditionsCreditStore } from './credit-whatsapp/conditions.pg';
import { creerEstimationCampagne } from './credit-whatsapp/estimation';
import { modeleDOuverture } from './workflow/ouverture-api';
import { PgSourceStore } from './agent/sources.pg';
import { PgRequeteStore } from './agent/requetes.pg';
import { PgTestRunStore } from './agent/test-runs.pg';
import { PgEssaisMbaStore } from './mba/essais.pg';
import { PgDepotAide } from './aide/fiches.pg';
import { avecFichesDAide } from './aide/pour-l-agent';
import { espaceAideDe } from './application/aide-connexion';
import { PgEmailAccountStore } from './email/account-store.pg';
import { PgEmailTemplateStore } from './email/template-store.pg';
import { EmailAccountResolver } from './email/resolver';
import { buildTransport as buildEmailTransport } from './email/smtp';
import { creerNumeroDeLEspace } from './meta/numero-espace';
import { PgEmbeddedSignupStore } from './account/es-store.pg';
import { MetaCredentialsResolver } from './meta/credentials';
import { MetaClientFactory } from './meta/factory';
import { arbitreDeDebit } from './meta/arbitre-debit';
import { arbitreDeDebitPartage, depsPorteDebitPg } from './meta/arbitre-debit-partage';
import { decryptSecret, encryptSecret } from './crypto/secretbox';
import { PgCleGatewayStore } from './agent/cles-gateway.pg';
import { journaliser } from './lib/journal';
import { PgPubConnexionStore } from './pubs/connexion.pg';
import { creerConnexionPub, creerEntitesProtegees } from './pubs/connexion';
import { PgPublicitesStore } from './pubs/publicites.pg';
import { MetaPubsClient } from './meta/pubs';
import { MetaPubsCreationClient } from './meta/pubs-creation';
import { buildWorkflowRuntime } from './workflow/wiring';
import { PgWorkflowRunStore } from './workflow/run-store.pg';
import { creerControleDuFil } from './inbox/fil';
import { creerListeDeLAgent } from './mba/liste';
import { tenter } from './lib/tenter';
import { creerAlerteRemplacements } from './crm/alerte-remplacements';
import { sendTelegram } from './ops/telegram';
import { PgListeStore } from './mba/liste.pg';
import { PgVerrousCourts } from './db/verrous-courts.pg';
import { PgCompteurDebit } from './db/debit.pg';
import { creerDemarreurRepondeur, type DemarreurRepondeur } from './repondeur/demarrer';
import { creerDemarreurScenario, type DemarreurScenario } from './repondeur/scenario';
import { creerAlerteCreditEpuise } from './repondeur/alerte-credit';
import { creerEnvoisResend } from './support/resend';
import { PgEmailsProduitStore } from './emails-produit/store.pg';
import { creerEmetteurEmails, FILE_EMAILS_PRODUIT } from './emails-produit/emission';
import { PgConversionsMetaStore } from './pub/conversions-meta.pg';
import { FILE_CONVERSIONS_META } from './pub/conversions-meta';
import { creerEmetteurConversions } from './pub/emission';
import { creerAlerteCreditBas, creerAlertesAgence, creerAlertesCreditWhatsapp, creerOptionArretee, creerOptionSansDroit, creerPaiementRefuse, creerPrevenirEquipe } from './emails-produit/alertes';
import { PgAgencesStore } from './agences/store.pg';
import { PgBudgetMetaStore } from './budget-meta/budget.pg';
import { creerAlertesBudgetMeta } from './budget-meta/alertes';
import { creerDernierEntrant } from './budget-meta/fenetre';
import type { DepsReglageBudget } from './budget-meta/reglage';
import { composerPassageEquipe } from './analysis/push-handoff';
import { PgOffresStore } from './offres/offre.pg';
import { OffresEnCache } from './offres/cache';
import { limiteContactsDe } from './offres/offres';
import { QuotaModeles } from './offres/compteurs';
import { adresseOffre } from './offres/refus';
import { PgComptesApplication } from './application/comptes.pg';
import { creerClientApplication } from './application/client';
import { creerEnvoiApplication } from './application/envoi';
import { creerMagasinObjets, configObjets } from './lib/magasin-objets';
import { FILE_ISSUE_EVENEMENT, programmerLecture, type DepsIssueEvenement } from './mba/issue-evenement';
import { destinataireAgentEvent } from './mba/evenement';
import { lienConversationConsole } from './lib/lien-conversation';
import { creerJetonsGoogle } from './google/oauth';
import { fetchGoogle } from './google/http';

/**
 * Ce que le socle lit de la configuration qu'on lui passe. Les autres réglages restent aux racines qui les consomment ;
 * `buildWorkflowRuntime` et la recherche sémantique lisent en plus la configuration globale du processus.
 */
export type ConfigSocle = Pick<Config,
  | 'DRY_RUN' | 'PGBOSS_SCHEMA' | 'ENCRYPTION_KEY' | 'META_ACCESS_TOKEN' | 'META_APP_ID' | 'META_APP_SECRET'
  | 'META_GRAPH_VERSION' | 'META_MM_LITE' | 'PHONE_RATE_PER_MINUTE_MAX' | 'RCS_PROVIDER' | 'CREDIT_OFFERT_MICRO_EUR' | 'CREDIT_OFFERT_BUSINESS_MICRO_EUR'
  | 'CONTROL_HUMAN_TIMEOUT_MS' | 'AI_GATEWAY_API_KEY' | 'RESEND_API_KEY' | 'SUPPORT_FROM' | 'APP_URL'
  | 'APPLICATION_SERVICE_URL' | 'APPLICATION_SERVICE_SECRET' | 'HUBSPOT_SERVICE_URL' | 'HUBSPOT_SERVICE_SECRET'
  | 'OBJETS_POINT_ACCES' | 'OBJETS_REGION' | 'OBJETS_BUCKET' | 'OBJETS_CLE' | 'OBJETS_SECRET'
  | 'ENTREPRISE_PLAFOND_IA_EUROS_MOIS' | 'VERCEL_API_TOKEN' | 'VERCEL_TEAM_ID' | 'EUR_PER_USD' | 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET'
  | 'ESPACE_AIDE_WHATSAPP'
>;

export interface DepsSocle {
  /**
   * Le pool applicatif du processus. Reçu, jamais importé : chaque processus a le sien, dimensionné pour lui
   * (`src/db/pool.ts`, `DB_POOL_MAX` est compté par processus).
   */
  pool: Pool;
  /**
   * La file du processus, déjà construite : l'API empile sans superviser, le worker supervise et écoute les
   * notifications. Le socle ne fait qu'y enfiler.
   */
  queue: Pick<Queue, 'enqueue'>;
  config: ConfigSocle;
}

/**
 * Le socle commun aux deux processus : ce que l'API (`src/index.ts`) et le worker (`src/worker.ts`) doivent
 * construire à l'identique, écrit une fois. Un second exemplaire divergerait sans erreur, et le jour où il
 * diverge c'est un invariant qui tombe d'un seul côté (un opt-out écrit par le worker qui ne serait plus annoncé,
 * un envoi de l'API qui échapperait au frein du numéro).
 *
 * 🔴 Appelé UNE fois par racine. Chaque cache qu'il porte (WABA et numéro de l'espace, garde du numéro délié, jetons
 * Meta, transports SMTP, espaces branchés sur un outil, caches du runtime de scénario) est donc PAR PROCESSUS, jamais
 * partagé entre l'API et le worker, et borné par un délai court. L'appeler deux fois dans un processus doublerait
 * ces caches et rendrait leurs invalidations inopérantes pour l'autre exemplaire (« Délier » ne viderait pas la
 * garde qui refuse les envois).
 *
 * Ce qui n'existe que dans un processus reste dans sa racine, et ce qui s'y construit différemment aussi : la file
 * elle-même, le dépôt des statistiques de conversation (l'affichage de l'API lit l'état de la fonction, le worker
 * n'écrit que des agrégats) et le client de modèle (`GatewayChatClient`), qui lit la clé par espace du socle. Rien ici ne fait d'entrée-sortie à la construction :
 * l'ordre d'appel dans une racine ne change donc que l'ordre des déclarations.
 */
export function construireSocle({ pool, queue, config }: DepsSocle) {
  /**
   * DRY_RUN : aucun appel Meta. Il gouverne le runtime de scénario, donc l'Inbox de l'API autant que le worker :
   * sans lui, un déploiement déclaré DRY_RUN enverrait pour de vrai depuis l'Inbox.
   */
  const dryRun = config.DRY_RUN === 'true';
  const transport = new FetchTransport();

  const repo = new PgCampaignRepo(pool);
  // Les statuts de livraison : le worker applique ceux de Meta, l'API les rappels du fournisseur RCS (le worker
  // n'expose aucune route publique).
  const recipientStore = new PgRecipientStore(pool);

  /**
   * Les signaux : ce que la console remonte vers l'outil d'un client. Les deux processus en émettent (le worker :
   * accusés, réponses, STOP, analyses ; l'API : rappels RCS, clics sur un lien suivi, désabonnements écrits depuis
   * la console ou l'API publique). L'émetteur ne connaît aucun outil : chaque adaptateur est une destination, sa
   * file et ses espaces actifs lus à travers un cache court. L'API invalide ce cache à l'enregistrement du réglage
   * (d'où `espacesBatch` rendu) ; le worker rattrape un branchement en une minute au plus.
   */
  const integrationBatch = new PgIntegrationBatchStore(pool);
  const espacesBatch = cacheCourt<ReadonlySet<string>>(DUREE_CACHE_ESPACES_ACTIFS_MS);
  /**
   * Klaviyo (lot C) : le second adaptateur, sur la ligne du branchement Klaviyo du lot B. Même cache court ; l'API l'invalide
   * à chaque geste de la carte (interrupteur, clé, débranchement), d'où `espacesKlaviyo` rendu.
   */
  const signauxKlaviyo = new PgSignauxKlaviyoStore(pool);
  const espacesKlaviyo = cacheCourt<ReadonlySet<string>>(DUREE_CACHE_ESPACES_ACTIFS_MS);
  /**
   * Les webhooks sortants (lot 12) : une destination de plus, qui ne reçoit que les signaux qu'une adresse ACTIVE de
   * l'espace a cochés (les accusés d'une campagne, décochés par défaut, n'entrent pas dans sa file). Même cache court ;
   * l'API l'invalide à chaque écriture d'une adresse (d'où `espacesEvenements` rendu).
   */
  const adressesEvenements = new PgAdressesEvenementsStore(pool);
  const envoisEvenements = new PgEnvoisEvenementsStore(pool);
  const espacesEvenements = cacheCourt<Map<string, Set<string>>>(DUREE_CACHE_ESPACES_ACTIFS_MS);
  // La fiche d'un contact, relue par la demande de réponse à l'application (mode `application`, lot 12, B).
  const fichesDesEvenements = new PgSignauxStore(pool);
  const typesEcoutes = () => espacesEvenements.lire('actifs', () => adressesEvenements.espacesEtTypes());
  const emetteur = creerEmetteur({
    destinations: [
      { file: FILE_SIGNAUX_BATCH, espacesActifs: () => espacesBatch.lire('actifs', () => integrationBatch.espacesActifs()) },
      { file: FILE_SIGNAUX_KLAVIYO, espacesActifs: () => espacesKlaviyo.lire('actifs', () => signauxKlaviyo.espacesActifs()) },
      {
        file: FILE_EVENEMENTS_DISTRIBUTION,
        espacesActifs: async () => new Set((await typesEcoutes()).keys()),
        accepte: async (tenantId, nom) => (await typesEcoutes()).get(tenantId)?.has(TYPE_DU_SIGNAL[nom]) ?? false,
      },
    ],
    queue,
    // eslint-disable-next-line no-console
    log: (m) => console.warn(m),
  });
  /**
   * 🔴 L'annonce d'un opt-out, posée sur le dépôt lui-même : elle couvre par construction toutes ses méthodes
   * capables d'écrire `opted_out` (liste dérivée par `tests/optout-poussee.test.ts`), au lieu d'être recopiée sur
   * chaque appelant. Et elle est posée ICI, pour les deux processus : le STOP d'un message entrant est écrit par le
   * worker, la fiche, l'action en masse et l'API publique par l'API. Sans elle d'un côté, le chemin le plus
   * important, celui où la personne elle-même refuse, serait muet. Elle n'appelle rien, elle enfile ; l'appel au
   * connecteur vit dans le worker. Gardé par `tests/socle.test.ts`, qui écrit un opt-out par ce dépôt.
   */
  /**
   * L'offre de chaque espace (lot 6) : la seule définition (`offre_de_l_espace`, migration 0218), en cache court par
   * processus. L'API la passe au serveur (l'étape d'offre des modules gardés) ; la fabrique y lit la limite des modèles
   * du mois, le magasin des contacts celle des fiches créées. Le webhook du Pro et l'exploitation invalident CETTE instance.
   */
  const offres = new OffresEnCache(new PgOffresStore(pool));
  const annonceOptOut = annoncerAussiAuxSignaux(
    creerAnnonceOptOut({
      enfiler: (job, opts) => queue.enqueue(FILE_POUSSEE_OPTOUT, job, opts),
      // eslint-disable-next-line no-console
      log: (m) => console.warn(m),
    }),
    emetteur,
  );
  /**
   * Le désabonnement WhatsApp vers HubSpot (plan `2026-11-12-stop-vers-hubspot.md`) : chaque passage du consentement, dans
   * les deux sens, s'enfile dans `hubspot-stop`, seulement avec un connecteur configuré (comme `push-handoff`) : sans lui,
   * le worker ne consomme pas la file, et des jobs s'y empileraient.
   */
  const annonceHubspotStop = config.HUBSPOT_SERVICE_URL
    ? creerAnnonceHubspotStop({
      enfiler: (job, opts) => queue.enqueue(FILE_HUBSPOT_STOP, job, opts),
      // eslint-disable-next-line no-console
      log: (m) => console.warn(m),
    })
    : null;
  const contactStore = new PgContactStore(
    pool,
    annonceHubspotStop ? annoncerAussiAHubspot(annonceOptOut, annonceHubspotStop) : annonceOptOut,
    // La limite de contacts de l'offre (lot 6), sur les fiches actives de toute origine (2026-11-25) : vérifiée
    // par les trois chemins de création, et lue par la porte d'un espace plein (`inconnusRefuses`), jamais par l'entrant.
    async (tenant) => limiteContactsDe(await offres.offreDe(tenant)),
    annonceHubspotStop ?? undefined,
    // Le plus ancien laisse sa place (lot 2 du 2026-11-24), après le `commit` de sa purge : le retrait chez Meta des lignes
    // de la liste de l'agent, la trace de l'espace, puis l'alerte à l'équipe quand ce sont des entrants qui purgent
    // (`alerteRemplacements`), chacun isolé. `listeDeLAgent`, `auditStore` et `alerteRemplacements` naissent plus bas,
    // cette fonction ne s'appelle qu'en service.
    async (r) => {
      if (r.listeAgent.length > 0) await tenter('remplacement : retrait chez Meta en échec', () => listeDeLAgent.oublierChezMeta(r.tenantId, r.listeAgent));
      await tenter('remplacement : trace ignorée', () => auditStore.record(
        r.tenantId, { userId: null, email: null }, 'contacts.remplaces', { kind: 'tenant', id: r.tenantId },
        { nombre: r.contactIds.length, contactIds: r.contactIds, chemin: r.chemin, effacement: r.effacement },
      ));
      await tenter('remplacement : alerte ignorée', () => alerteRemplacements(r));
    },
  );
  // Les définitions de champs : l'API les écrit (import, API publique), le worker déclare les champs « Pub » la
  // première fois qu'un contact arrive par une publicité (sans définition, la valeur serait invisible du CRM).
  const fieldStore = new PgUserFieldStore(pool);
  const inboxStore = new PgInboxStore(pool);
  const settingsStore = new PgTenantSettingsStore(pool);
  const flowStore = new PgFlowStore(pool);
  const idempotencyStore = new PgApiIdempotencyStore(pool);
  const auditStore = new PgAuditStore(pool);
  // Le journal des erreurs : l'API le lit (exploitation, statistiques), le worker y écrit les échecs d'avance de
  // scénario, qui sinon disparaîtraient dans un `console.error`.
  const erreursLivraison = new PgErreursLivraisonStore(pool);
  // Les échecs des messages libres : écrits par les deux files d'accusés du worker et par le rapport de smsmode
  // reçu par l'API, purgés par le balayage de rétention.
  const echecsMessages = new PgEchecsMessagesStore(pool);
  const poolAttentesStore = new PgPoolAttentesStore(pool);
  // La latence HTTP : l'API l'écrit et la lit dans `/ops`, le worker la purge.
  const httpLatencesStore = new PgHttpLatencesStore(pool);
  const httpEspacesStore = new PgHttpEspacesStore(pool);
  // La durée et les lignes des tâches de fond : les workers l'écrivent et la purgent, l'API la lit dans `/ops`.
  const mesuresTachesStore = new PgMesuresTachesStore(pool);
  // La latence des files heure par heure (refonte de /ops, lot 1) : le worker principal la relève et la purge, l'API la
  // lit dans l'onglet Capacité ; et les lectures propres à l'onglet Santé.
  const mesuresFilesStore = new PgMesuresFilesStore(pool, config.PGBOSS_SCHEMA);
  const santeStore = new PgSanteStore(pool);
  const memoireWorkersStore = new PgMemoireWorkersStore(pool);
  const seuilsStore = new PgSeuilsStore(pool);
  const nodeEventStore = new PgWorkflowNodeEventStore(pool);
  const trackedLinkStore = new PgTrackedLinkStore(pool);
  const webhookStore = new PgWebhookStore(pool, async (tenant) => (await offres.offreDe(tenant)).droits.limites.automations);
  /**
   * Les verrous courts (`src/db/verrous-courts.ts`) : ce qui ne doit arriver qu'une fois pour toutes les copies de
   * l'API (anti-rejeu des envois de l'agent de Meta, publication du relais). L'API les prend, le worker purge les
   * clés échues : aucun cache, donc rien qui diffère d'un processus à l'autre.
   */
  const verrousCourts = new PgVerrousCourts(pool);
  /**
   * Le compteur des plafonds de débit (`src/db/debit.ts`, migration 0186) : ce qui doit être tenu au TOTAL de toutes
   * les copies de l'API (l'API publique par espace, les opérations coûteuses, la connexion, l'usage de `/ops`). L'API
   * compte, le worker efface les fenêtres échues ; il y compte aussi les contacts remplacés par des entrants (`alerteRemplacements`). Aucun cache ici : la mémoire des fenêtres pleines, propre à une
   * copie, est posée par `buildServer`.
   */
  const compteurDebit = new PgCompteurDebit(pool);
  const phoneStatusStore = new PgPhoneStatusStore(pool);
  const opsStore = new PgOpsStore(pool, config.PGBOSS_SCHEMA);
  // Les contacts remplacés par des entrants (WhatsApp ou Live Chat), comptés par espace et par jour dans le compteur
  // partagé : l'équipe est prévenue au franchissement du seuil. Appelée par la suite d'un remplacement, plus haut.
  const alerteRemplacements = creerAlerteRemplacements({
    compteur: compteurDebit,
    alerter: (texte) => { void sendTelegram(`[mba] ${texte}`); },
    nomDeLEspace: (tenant) => opsStore.getTenantName(tenant),
  });
  const heartbeatStore = new PgWorkerHeartbeatStore(pool);
  const workflowStore = new PgWorkflowStore(pool);
  const automationStore = new PgAutomationStore(pool, async (tenant) => (await offres.offreDe(tenant)).droits.limites.automations);

  // Les dépôts des agents. Le worker ne s'en sert que si la clé du Gateway est posée, l'API sans condition : ce ne
  // sont que des enveloppes autour du pool, les construire ne coûte rien.
  const agentStore = new PgAgentStore(pool);
  /**
   * Le plafond de sécurité de l'IA d'une Entreprise par défaut (Entreprise illimitée, lot B), en micro-euros : lu par
   * l'accès au Crédit IA et par la requête de la vectorisation, la même valeur.
   */
  const plafondIaParDefautMicroEur = config.ENTREPRISE_PLAFOND_IA_EUROS_MOIS * 1_000_000;
  const knowledgeStore = new PgKnowledgeStore(pool, plafondIaParDefautMicroEur);
  /**
   * Une seule fabrique pour l'agent, le bac à sable et le balayage qui vectorise : plusieurs constructions seraient
   * autant d'occasions de câbler un modèle ou un seuil différent. `null` sans clé du Gateway.
   */
  const rechercheSemantique = creerRechercheSemantique();
  const toolCatalog = new PgToolCatalog(pool);
  const journalAppels = new PgJournalAppels(pool);
  /**
   * LES E-MAILS DU PRODUIT (lot 7, `src/emails-produit/`) : l'émetteur réserve une ligne du journal par destinataire
   * (le dédoublonnage, en base) puis enfile un job `emails-produit` ; le worker envoie par l'expéditeur unique, borné.
   * L'API et le worker émettent tous deux (une alerte de crédit part du démarreur du répondeur comme du tour d'un
   * agent) : c'est pourquoi ils vivent dans le socle. Sans Resend, l'expéditeur vaut `null` et la file note `ignore`.
   */
  const emailsProduit = new PgEmailsProduitStore(pool);
  const emetteurEmails = creerEmetteurEmails({
    adminsConnectes: (t) => emailsProduit.adminsConnectes(t),
    reserver: (e) => emailsProduit.reserver(e),
    fuseau: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
    enfiler: (job) => queue.enqueue(FILE_EMAILS_PRODUIT, job, { groupId: job.tenantId }),
  });
  const envoisResend = config.RESEND_API_KEY ? creerEnvoisResend(config.RESEND_API_KEY, config.SUPPORT_FROM) : null;
  /**
   * LES CONVERSIONS DE NOS PUBLICITÉS (pixel, lot 2, `src/pub/`) : l'API réserve le fait (inscription, numéro connecté,
   * Pro payé) et enfile un job `conversions-meta`, que le worker envoie à Meta s'il a ses variables. La réservation ne
   * dépend d'aucune configuration : le journal note chaque fait à son heure (`creerEmetteurConversions`).
   */
  const conversionsMeta = new PgConversionsMetaStore(pool);
  const emetteurConversions = creerEmetteurConversions({
    reserver: (f) => conversionsMeta.reserver(f),
    enfiler: (job) => queue.enqueue(FILE_CONVERSIONS_META, job),
  });
  /** Les pages de la console vers lesquelles les e-mails du produit renvoient. */
  const console_ = config.APP_URL.trim().replace(/\/+$/, '');
  const pageCredit = `${console_}/parametres/credit`;
  /**
   * L'adresse d'une conversation dans l'Inbox : celle de l'e-mail de passage à l'équipe, de la tâche HubSpot
   * (`push-handoff`) et de l'analyse poussée au connecteur (`lienConversation` de l'événement). Une seule fonction.
   */
  const lienConversation = (tenantId: string, id: string): string => lienConversationConsole(tenantId, id);
  /**
   * Le crédit IA, et l'alerte du crédit BAS (lot 7, livraison B) sur chaque débit qui passe sous 0,50 € : tous les
   * débits passent par ce magasin (agent, traduction, essais, recherche, transcription), donc l'alerte ne peut en manquer
   * aucun. Son occasion est le dernier crédit reçu : une recharge la réarme.
   */
  const alerteCreditBas = creerAlerteCreditBas({
    emettre: (e) => emetteurEmails.emettre(e),
    dernierCreditRecu: (t) => emailsProduit.dernierCreditRecu(t),
    pageCredit,
  });
  const credits = new PgCreditStore(pool, (t, avant, apres) => alerteCreditBas.surDebit(t, avant, apres));
  /**
   * L'accès au Crédit IA (Entreprise illimitée, lot B) : le point de passage unique de « cet espace peut-il consommer de
   * l'IA ? », pour le tour d'un agent (worker), le répondeur, le bac à sable, la traduction et la transcription (API).
   */
  const accesCreditIa = new PgAccesCreditIaStore(pool, plafondIaParDefautMicroEur);
  /**
   * Les réglages du Crédit WhatsApp (la grille de Meta, la commission des messages), lus avant chaque envoi sur la
   * ligne de crédit : un seul magasin par processus, dont le cache d'une minute est celui de ce processus.
   */
  const reglagesCreditWhatsapp = new PgCreditWhatsappReglagesStore(pool);
  /** Le solde prépayé des numéros sur la ligne : l'API (Inbox, /v1, MCP) et le worker (campagnes, agent, accusés) l'écrivent. */
  const creditWhatsapp = new PgCreditWhatsappStore(pool);
  /**
   * Le paiement refusé du Pro ou du numéro fourni (lot 7, livraison B), une fois par facture : le webhook de Stripe le
   * déclenche, dans l'API.
   */
  const paiementRefuse = creerPaiementRefuse({
    emettre: (e) => emetteurEmails.emettre(e),
    pageNumero: `${console_}/connecter-whatsapp`,
    pageOffre: `${console_}/offre`,
    // Lu à l'appel (le magasin des abonnements est construit plus bas) : la coupure que montre aussi le bandeau.
    coupureDuNumero: async (t) => (await abonnementsDuNumero.etatDeLEspace(t))?.coupureLe ?? null,
    // Lu à l'appel aussi (le magasin des options est construit plus bas) : l'option vivante, en cours ou en retard.
    optionVivante: async (t) => (await optionsCreditWhatsapp.vivante(t)) !== null,
    dejaPrevenu: (t, cle, occasion) => emailsProduit.occasionReservee(t, cle, occasion),
    // L'offre effective (une Entreprise ou un Business priment sur un Pro vivant), lue SANS le cache, comme les autres
    // décisions d'un webhook : le cache ne lève jamais et rend l'Entreprise sur une lecture en panne, ce qui tairait
    // l'e-mail (relecture du lot V12, jaune 1). Sans cache, la panne lève, et l'e-mail part.
    offreEffective: async (t) => (await new PgOffresStore(pool).offreDe(t)).offre,
  });
  /**
   * L'option du Crédit WhatsApp payée sans offre qui y donne droit, résiliée aussitôt : l'e-mail aux admins, une fois par
   * abonnement, sans promesse de remboursement (décision de Julien du 2026-11-04). La fin de droit l'envoie, dans l'API.
   */
  const optionSansDroit = creerOptionSansDroit({ emettre: (e) => emetteurEmails.emettre(e), pageOffre: `${console_}/offre` });
  /**
   * L'option du Crédit WhatsApp arrêtée alors que la formule permet de la reprendre (une résiliation, un impayé ; lot C,
   * moment 3) : l'e-mail aux admins, une fois par abonnement, vers Connecter WhatsApp (reprendre l'option, ou sa carte
   * chez Meta). Le webhook l'envoie, dans l'API.
   */
  const optionArretee = creerOptionArretee({ emettre: (e) => emetteurEmails.emettre(e), pageNumero: `${console_}/connecter-whatsapp` });
  /** Le crédit d'une agence (0389), bientôt trop court puis épuisé : la passe des agences les envoie, dans le worker. */
  const alertesAgence = creerAlertesAgence({
    emettre: (e) => emetteurEmails.emettre(e), dernierCreditRecu: (t) => emailsProduit.dernierCreditRecu(t), pageAgence: `${console_}/agence`,
    creditBas: alerteCreditBas,
  });
  /**
   * La conversation passée à l'équipe (lot 7, livraison B) : appelée par les TROIS chemins d'un robot qui passe la main
   * (agent IA et passation de l'agent de Meta dans le worker, bloc d'un scénario dans l'exécuteur), seulement quand la
   * bascule a eu lieu ; elle-même n'écrit que si le contact vient d'écrire (`ATTENTE_RECENTE_MS`), ce qui écarte le
   * démarrage d'une campagne et les réveils en masse.
   * Avec un connecteur HubSpot configuré, le même appel enfile aussi `push-handoff` (la tâche HubSpot, lot 1 de la
   * reprise humaine) : l'enfilement ne filtre rien, le job relit l'escalade, rejoue le filtre du quart d'heure (sans
   * lui, une automation en rafale créerait une tâche par contact silencieux) et lit la porte HubSpot du numéro.
   */
  const prevenirEquipe = composerPassageEquipe(
    creerPrevenirEquipe({
      contexte: (t, w) => inboxStore.contexteDuPassage(t, w),
      transfertsDuJour: (t) => emailsProduit.transfertsDuJour(t),
      emettre: (e) => emetteurEmails.emettre(e),
      lienConversation,
      // Un espace dont l'offre n'ouvre pas l'Inbox (la Free) reçoit la version qui dit de répondre depuis Claude (2026-10-22).
      inboxOuverte: async (t) => (await offres.offreDe(t)).droits.fonctions.has('inbox'),
      lienOffre: adresseOffre(),
    }),
    config.HUBSPOT_SERVICE_URL ? (job) => queue.enqueue('push-handoff', job) : null,
  );
  const agentSources = new PgSourceStore(pool);
  // Les requêtes de connecteur : un appel mis au point une fois dans la bibliothèque de l'espace, que l'outil d'un
  // agent, un bloc de scénario ou la poussée d'un opt-out désigne au lieu de le redécrire.
  const agentRequetes = new PgRequeteStore(pool);
  const essaisStore = new PgTestRunStore(pool);
  // Les essais de l'onglet « Tester » de l'agent de Meta : l'API les écrit et les relit, le worker les purge.
  const essaisMbaStore = new PgEssaisMbaStore(pool);
  // Les fiches du mode d'emploi de la console : l'API y cherche, le worker les vectorise.
  const depotAide = new PgDepotAide(pool);
  // Ce que cherche un agent IA, en production comme au bac à sable : ses fiches, plus celles du bot d'aide pour le seul
  // espace d'aide (2026-12-23, `src/aide/pour-l-agent.ts`).
  const connaissanceDesAgents = avecFichesDAide(knowledgeStore, depotAide, espaceAideDe(config.ESPACE_AIDE_WHATSAPP));

  /**
   * Node « Envoi de mail » : boîtes SMTP et modèles (scopés tenant), envoi préparé avec cache par
   * tenant+compte. Les routes e-mail de l'API l'invalident à chaque écriture d'un compte, et le runtime de scénario
   * reçoit la MÊME instance, pour que l'invalidation vaille aussi pour lui. Elle ne traverse pas jusqu'au worker :
   * un compte modifié y garde son ancien transport jusqu'à l'expiration du cache (cinq minutes).
   */
  const emailAccounts = new PgEmailAccountStore(pool);
  const emailTemplates = new PgEmailTemplateStore(pool);
  const emailResolver = new EmailAccountResolver({
    comptes: emailAccounts,
    buildTransport: buildEmailTransport,
    // Les boîtes Gmail (plan 2026-12-06-gmail-smtp-email.md) : le client OAuth de Google Sheets et de la connexion à la
    // console, ses jetons d'accès gardés par CE processus (l'API pour « Tester », le worker pour les scénarios).
    gmail: {
      jetons: creerJetonsGoogle({ clientId: config.GOOGLE_CLIENT_ID, clientSecret: config.GOOGLE_CLIENT_SECRET, http: fetchGoogle }),
      http: fetchGoogle,
      // Des reprises courtes : l'envoi se fait dans le job du scénario, que de longs `Retry-After` retiendraient.
      retry: { maxRetries: 2, maxDelayMs: 5_000 },
      marquerAccesRetire: (tenantId, id) => emailAccounts.marquerAccesRetire(tenantId, id),
    },
  });

  /**
   * La pile d'envoi Meta et ses freins. Résolution du jeton par espace, avec repli sur `META_ACCESS_TOKEN` tant
   * qu'un WABA n'a pas d'identifiants propres. Le WABA de l'espace est lu une fois par processus (le cache de jeton
   * est indexé par WABA, cette requête passait avant lui à chaque construction de client) ; seules les réponses
   * positives entrent en cache.
   */
  const wabaDeLEspace = creerNumeroDeLEspace((t) => repo.getTenantWabaId(t));
  /**
   * Le numéro délié : une garde par processus, en cache court (`NUMERO_DELIE_TTL_MS`), qui fait refuser les envois
   * par la fabrique. Les routes Délier et Relier de l'API vident CETTE instance, celle de la copie qui sert la
   * requête : les autres copies de l'API, comme le worker, gardent leur réponse jusqu'à 5 s. Le worker lit les
   * entrants et la pause de campagne sur le dépôt, sans cache.
   */
  const numeroDelieStore = new PgNumeroDelieStore(pool);
  const gardeNumeroDelie = creerGardeNumeroDelie((pn) => numeroDelieStore.estDelie(pn));
  /**
   * Le numéro suspendu (lot 4) : le numéro FOURNI de l'espace dont l'abonnement est impayé depuis 7 jours, ou fini.
   * Même garde en cache court que le délié ; l'état vient de la seule lecture qui fait foi (`etatDeLEspace`).
   */
  const abonnementsDuNumero = new PgAbonnementsNumeroStore(pool);
  const numerosFournisDuSocle = new PgNumerosFournisStore(pool);
  const gardeNumeroSuspendu = creerGardeNumeroSuspendu(creerLectureSuspension({
    telephone: (pn) => numeroDelieStore.telephone(pn),
    numeroFourni: async (tenant) => (await numerosFournisDuSocle.numeroDeLEspace(tenant))?.numero ?? null,
    etat: (tenant) => abonnementsDuNumero.etatDeLEspace(tenant),
  }));
  /**
   * Le numéro gelé (comptes à plusieurs numéros, 0396) : celui d'un espace ajouté que la formule de son compte ne couvre
   * plus. UNE règle (`gelNumeros`, calculée, jamais écrite), lue par la fabrique d'envoi derrière le même cache court que
   * les deux autres gardes, par la garde des clés d'API et par la réception.
   */
  const comptesNumeros = new PgComptesStore(pool);
  const gelNumeros = creerGelNumeros({ offres, rang: (tenant) => comptesNumeros.rang(tenant) });
  /**
   * La même règle, l'offre lue À LA SOURCE, pour le dégel des campagnes (`leverLesPausesDuGel`). Le cache rend « tout ouvert »
   * quand l'offre ne se lit pas : voulu pour un envoi (une panne ne gèle rien), mais le balayage y lirait « plus gelé » et
   * lèverait la pause ÉCRITE d'un numéro qui l'est encore. À la source la lecture lève, et la pause attend le tour suivant.
   */
  const gelNumerosALaSource = creerGelNumeros({ offres: new PgOffresStore(pool), rang: (tenant) => comptesNumeros.rang(tenant) });
  const gardeNumeroGele = creerGardeNumeroGele(creerLectureGel({
    espaceDuNumero: async (pn) => (await numeroDelieStore.telephone(pn))?.tenantId ?? null,
    gel: gelNumeros,
  }));
  // Le crédit offert au premier numéro que Meta dit vérifié (`CREDIT_OFFERT_MICRO_EUR`, cf. `src/config.ts`) : seules
  // les routes de l'inscription et de l'activation le demandent (`offrirCredit`), jamais la liaison elle-même.
  const esCredentialsStore = new PgEmbeddedSignupStore(pool, {
    creditOffertMicroEur: config.CREDIT_OFFERT_MICRO_EUR,
    creditOffertBusinessMicroEur: config.CREDIT_OFFERT_BUSINESS_MICRO_EUR,
  });
  const metaCredentials = new MetaCredentialsResolver({
    getWabaIdForTenant: wabaDeLEspace,
    credentials: esCredentialsStore,
    decrypt: (enc) => decryptSecret(enc, config.ENCRYPTION_KEY),
    fallbackToken: config.META_ACCESS_TOKEN,
  });
  /**
   * La liste de l'agent de Meta (`src/mba/liste.ts`, migration 0195) : la fabrique y retire le destinataire avant
   * chaque modèle, le contrôle du fil y ajoute et en retire les contacts, la réception la lit. Elle reçoit le client
   * MBA par une fonction qui interroge la fabrique au moment du geste : la fabrique, construite juste après, dépend
   * d'elle.
   */
  const listeDeLAgent = creerListeDeLAgent({
    store: new PgListeStore(pool),
    clientMba: (t) => metaFactory.mbaClientForTenant(t),
    attendre: (ms) => dormir(ms),
  });
  /** Les modèles du mois de l'offre (lot 6), sur le compteur partagé des copies : la fabrique les consomme avant chaque modèle. */
  const quotaModeles = new QuotaModeles({ offres, compteur: compteurDebit });
  /**
   * La garde du Crédit WhatsApp (plan du Crédit WhatsApp, tâche 4), posée par la fabrique autour de chaque envoi : les
   * numéros sur la ligne de crédit, la grille et la commission (`reglagesCreditWhatsapp`), le solde (`creditWhatsapp`).
   * La catégorie d'un modèle se lit chez Meta par la fabrique elle-même, au moment du geste (elle est construite juste
   * après, comme pour la liste de l'agent).
   */
  const lignesCreditWhatsapp = new PgLignesCreditStore(pool);
  /**
   * Les conditions d'un espace sur la ligne (tâche 8), communes à la garde, à l'ajustement et aux écrans : l'illimité
   * (`openBar`, toute Entreprise depuis le 2026-11-02) et la commission négociée d'une Entreprise, sinon la commission globale.
   */
  const conditionsCreditWhatsapp = new PgConditionsCreditStore(pool, reglagesCreditWhatsapp);
  /** La catégorie d'un modèle lue chez Meta, un cache pour la garde et l'estimation du lancement. */
  const categorieDuModeleWa = creerLecteurCategorie({ wabaDeLEspace, modeles: (t) => metaFactory.templateClientForTenant(t) });
  /**
   * Les e-mails du Crédit WhatsApp (tâche 11) : le solde passé sous 10 € (une fois par crédit reçu) et un refus faute de
   * solde (une fois par jour, dans le fuseau de l'espace). La garde les lance sans les attendre.
   */
  const agencesStore = new PgAgencesStore(pool);
  const alertesCreditWhatsapp = creerAlertesCreditWhatsapp({
    emettre: (e) => emetteurEmails.emettre(e),
    agence: (t) => agencesStore.agenceDuClient(t),
    pageClients: `${console_}/clients`,
    dernierCreditRecu: (t) => creditWhatsapp.dernierCreditRecu(t),
    fuseau: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
    pageOnglet: `${console_}/offre?tab=whatsapp`,
  });
  /** L'option du Crédit WhatsApp (lot 4a) : son abonnement, écrit par le webhook, et les places que la garde compte. */
  const optionsCreditWhatsapp = new PgOptionsCreditStore(pool);
  const placesOptionWa = creerPlacesOption({
    placesPayees: (t) => optionsCreditWhatsapp.placesPayees(t),
    numerosCouvertsParOption: (t) => lignesCreditWhatsapp.numerosCouvertsParOption(t),
  });
  /**
   * Le budget mensuel des messages WhatsApp (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md, lot 2) : son
   * magasin, ses deux e-mails aux admins, et le dernier message entrant d'un contact, d'où la garde tire la fenêtre gratuite
   * d'un utilitaire (`creerDernierEntrant` : le wa_id de la conversation, un seul numéro dans l'espace, panne = fermée).
   */
  const budgetsMeta = new PgBudgetMetaStore(pool);
  const alertesBudgetMeta = creerAlertesBudgetMeta({ emettre: (e) => emetteurEmails.emettre(e) });
  const dernierEntrantDuContact = creerDernierEntrant({
    numerosDeLEspace: (t) => repo.listPhoneNumbers(t),
    dernierEntrantWhatsapp: (t, waId) => inboxStore.dernierEntrantWhatsapp(t, waId),
  });
  /**
   * L'espace d'un numéro qui a un budget, gardé 60 s par processus : l'ajustement le lit à CHAQUE accusé de chaque numéro
   * hors de la ligne. Ce n'est pas une décision d'envoi (la garde relit le budget à chaque envoi) : un budget posé dans la
   * minute laisse au pire un accusé de cette minute non ajusté : sa réservation reste comptée à son prix de départ (jusqu'à
   * la régularisation des envois du budget, lot 6 du plan).
   */
  const espacesABudget = cacheCourt<string | null>(60_000);
  const gardeCreditWhatsapp = creerGardeCreditWhatsapp({
    lignes: lignesCreditWhatsapp,
    places: placesOptionWa,
    grille: () => reglagesCreditWhatsapp.grilleEnVigueur(),
    conditions: (tenant) => conditionsCreditWhatsapp.conditions(tenant),
    categorieDuModele: (t, nom, langue) => categorieDuModeleWa(t, nom, langue),
    credit: creditWhatsapp,
    alertes: alertesCreditWhatsapp,
    budget: budgetsMeta,
    dernierEntrant: dernierEntrantDuContact,
    alertesBudget: alertesBudgetMeta,
  });
  /** L'ajustement à l'accusé (tâche 7), branché par le worker sur les deux files qui voient des accusés. */
  const ajustementCreditWhatsapp = creerAjustementCredit({
    lignes: lignesCreditWhatsapp,
    credit: creditWhatsapp,
    grille: () => reglagesCreditWhatsapp.grilleEnVigueur(),
    conditions: (tenant) => conditionsCreditWhatsapp.conditions(tenant),
    // Des flèches qui appellent le magasin sur son objet (jamais une méthode détachée, CLAUDE.md du dépôt).
    budget: {
      espaceDuNumero: (pn) => espacesABudget.lire(pn, () => budgetsMeta.espaceDuNumero(pn)),
      reservationDuWamid: (t, w) => budgetsMeta.reservationDuWamid(t, w),
      rendreParWamid: (t, w) => budgetsMeta.rendreParWamid(t, w),
      corrigerParWamid: (t, w, c, m) => budgetsMeta.corrigerParWamid(t, w, c, m),
      marquerLivre: (t, w, l) => budgetsMeta.marquerLivre(t, w, l),
    },
  });
  const metaFactory = new MetaClientFactory({
    resolver: metaCredentials,
    transport,
    version: config.META_GRAPH_VERSION,
    marketingViaLite: config.META_MM_LITE === 'true',
    // Frein par numéro, partagé par tout ce qui envoie depuis lui. Le budget du numéro est partagé en base entre
    // l'API et le worker ; l'arbitre local reste dessous comme repli si la base de débit ne répond pas, donc le
    // pire cas est un frein local, jamais une absence de frein.
    arbitreDebit: arbitreDeDebitPartage(
      arbitreDeDebit(config.PHONE_RATE_PER_MINUTE_MAX),
      config.PHONE_RATE_PER_MINUTE_MAX,
      depsPorteDebitPg(pool),
    ),
    numerosDelies: gardeNumeroDelie,
    numerosSuspendus: gardeNumeroSuspendu,
    numerosGeles: gardeNumeroGele,
    listeDeLAgent,
    quotaModeles,
    creditWhatsapp: gardeCreditWhatsapp,
  });

  /**
   * Les publicités Click-to-WhatsApp. Le dépôt de connexion et celui des publicités servent l'écran et `/ops` dans
   * l'API, le routage d'un lead entrant et le suivi dans le worker. Le module de connexion centralise la lecture
   * atomique de la configuration, le déchiffrement du jeton et le rejet par Meta pour les deux processus.
   * Deux clients Graph distincts : `clientPubs` lit (actifs accordés, campagne d'une publicité jamais vue, que le
   * worker mémorise ensuite) ; 🔴 `clientCreationPubs` crée une publicité sur le compte du client, donc dépense son
   * argent, et relit statuts et dépense pour le suivi. Une route de lecture ne doit pas avoir de quoi créer une
   * campagne.
   */
  const connexionsPub = new PgPubConnexionStore(pool);
  const publicites = new PgPublicitesStore(pool);
  const clientPubs = new MetaPubsClient(config.META_APP_ID, config.META_APP_SECRET, config.META_GRAPH_VERSION);
  const clientCreationPubs = new MetaPubsCreationClient(config.META_APP_ID, config.META_APP_SECRET, config.META_GRAPH_VERSION);
  const connexionPub = creerConnexionPub({
    client: clientPubs,
    connexions: connexionsPub,
    // 🔴 Nos propres utilisateurs système ne se révoquent jamais (incident du 2026-11-16, `DepsConnexionPub`).
    // `META_CAPI_TOKEN` n'est pas listé : c'est une copie du même utilisateur système, et l'API ne l'a pas.
    entitesProtegees: creerEntitesProtegees(clientPubs, [config.META_ACCESS_TOKEN]),
    cleChiffrement: config.ENCRYPTION_KEY,
  });

  /**
   * Le numéro Meta de l'espace, mis en cache pour le processus : le runtime de scénario le demande à chaque envoi,
   * le contrôle du fil à chaque geste chez Meta. Une instance, un cache.
   */
  const numeroDeLEspace = creerNumeroDeLEspace((t) => repo.getTenantPhoneNumberId(t));
  /**
   * Le réglage du budget mensuel des messages WhatsApp (lot 4 du budget) : la même fonction pour Claude et pour l'API
   * publique (`src/budget-meta/reglage.ts`). Ce qui paie les messages du numéro de l'espace : la ligne de crédit, ou la
   * carte chez Meta (le budget s'y applique). Chaque changement va au journal d'audit.
   */
  const reglageBudgetMeta: DepsReglageBudget = {
    budgets: budgetsMeta,
    regimeDuNumero: async (t) => {
      const numero = await numeroDeLEspace(t);
      if (numero === null) return 'aucun';
      return (await lignesCreditWhatsapp.ligneDuNumero(numero)) === null ? 'carte' : 'ligne';
    },
    journaliser: (t, e) => auditStore.record(
      t, { userId: e.auteur.userId, email: e.auteur.email }, 'settings.budget_messages', { kind: 'budget_messages', id: t },
      { avant_micro_eur: e.avantMicroEur, apres_micro_eur: e.apresMicroEur, par_cle: !e.auteur.admin },
    ),
  };
  const runStore = new PgWorkflowRunStore(pool);
  /** Le visiteur du site qui continue sur WhatsApp : la porte du panneau lui donne son code, la réception le relie à son numéro. */
  const suitesDuSite = new PgSuites(pool, { contacts: contactStore, inbox: inboxStore, runs: runStore });

  /**
   * La filière application (2026-10-22) : les comptes de l'application WhatsApp Business et l'envoi par le service de
   * connexions. Sans `APPLICATION_SERVICE_URL`, aucun client : la filière est fermée, chaque envoi le dit.
   */
  const comptesApplication = new PgComptesApplication(pool);
  const clientApplication = config.APPLICATION_SERVICE_URL
    ? creerClientApplication({ url: config.APPLICATION_SERVICE_URL, secret: config.APPLICATION_SERVICE_SECRET })
    : null;
  const envoiApplication = creerEnvoiApplication({ comptes: comptesApplication, client: clientApplication });
  // Le numéro de l'espace est-il bloqué (délié, ou suspendu faute de paiement, lot 4) ? La fabrique le dit : le fil et
  // le tour d'un agent le demandent avant de confier un message à un robot ou d'appeler un modèle. Un espace passé à la
  // filière application n'est pas bloqué par son ancien numéro de Meta, délié (`filiereDe`).
  const numeroBloqueDeLEspace = creerNumeroBloqueDeLEspace({
    numeroDeLEspace, verifierNumero: (pn) => metaFactory.verifierNumero(pn), filiereDe: (t) => comptesApplication.filiereDe(t),
  });
  /**
   * Le Crédit WhatsApp bloque-t-il le numéro de l'espace (ligne arrêtée, aucune grille, solde nul hors Entreprise) ? Le
   * démarreur du répondeur et le tour d'un agent le demandent avant d'appeler un modèle, à côté du numéro bloqué. Le fil
   * ne le lit pas : l'agent de Meta n'y est pas soumis.
   */
  const creditWhatsappBloque = async (tenantId: string): Promise<boolean> => {
    const numero = await numeroDeLEspace(tenantId);
    return numero !== null && await gardeCreditWhatsapp.bloque(tenantId, numero);
  };
  /**
   * L'estimation d'une campagne au lancement (tâche 6), sur les magasins de la garde : la route et les outils de campagne
   * la lisent au lancement immédiat, le balayage des campagnes programmées à leur départ.
   */
  const estimerCreditCampagne = creerEstimationCampagne({
    numeroDeLEspace,
    lignes: lignesCreditWhatsapp,
    conditions: (tenant) => conditionsCreditWhatsapp.conditions(tenant),
    grille: () => reglagesCreditWhatsapp.grilleEnVigueur(),
    categorieDuModele: (t, nom, langue) => categorieDuModeleWa(t, nom, langue),
    modeleDuScenario: async (tenant, workflowId) => {
      const graphe = (await workflowStore.getById(workflowId, tenant))?.graph;
      const m = graphe ? modeleDOuverture(graphe) : null;
      return m === null ? null : { name: m.templateName, language: m.language };
    },
    groupes: (campagne, tenant) => repo.groupesACreditWhatsapp(campagne, tenant),
    solde: (tenant) => creditWhatsapp.solde(tenant),
  });

  /**
   * L'alerte de crédit épuisé (`src/repondeur/alerte-credit.ts`) : une par jour et par admin, tenue par le journal des
   * e-mails du produit. Le démarreur du répondeur la déclenche, le tour d'un agent aussi (worker).
   */
  const alerteCredit = creerAlerteCreditEpuise({
    fuseau: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
    emettre: (e) => emetteurEmails.emettre(e),
    pageCredit,
  });

  /**
   * 🔴 LA LIAISON TARDIVE DU RÉPONDEUR. Le contrôle du fil se construit AVANT l'exécuteur (qui le reçoit), et le
   * démarreur du répondeur a besoin des lancements que l'exécuteur porte : le fil reçoit donc une fonction qui délègue
   * à un démarreur branché plus bas, et qui LÈVE tant qu'il ne l'est pas. Une liaison oubliée ne laisse pas chaque
   * contact d'un espace à répondeur IA sans réponse en silence : elle fait échouer la remise, journalisée, au premier
   * message, et `tests/socle.test.ts` vérifie que le socle la branche.
   */
  let demarreurRepondeur: DemarreurRepondeur | null = null;
  let demarreurScenario: DemarreurScenario | null = null;

  /**
   * L'issue d'un événement envoyé à l'agent de Meta, relue 20 s après (`src/mba/issue-evenement.ts`, plan
   * `2026-11-10-relance-evenement-agent.md`) : Meta peut accepter un événement puis le mettre en échec, et le client
   * n'a alors aucune réponse. La lecture part dans la file `agent-evenement-issue`, que le worker consomme ; le magasin
   * de l'Inbox est passé entier (ses méthodes lisent `this.pool`).
   */
  const issueEvenement: DepsIssueEvenement = {
    programmer: (job, quand) => queue.enqueue(FILE_ISSUE_EVENEMENT, job, { groupId: job.tenantId, startAfter: quand }),
    lireStatut: async (t, pn, id) => (await metaFactory.mbaClientForTenant(t)).agentEventStatut(pn, id, AbortSignal.timeout(10_000)),
    envoyer: async (t, pn, waId, ev) =>
      (await metaFactory.mbaClientForTenant(t)).agentEvent(pn, destinataireAgentEvent(waId), ev, AbortSignal.timeout(10_000)),
    // Le filet d'un échec définitif : « À traiter ». Liaison tardive vers le fil, construit juste après ; elle ne sert
    // qu'au job de la file, jamais pendant la construction.
    passerALEquipe: (t, waId, cause) => fil.prendrePourLEquipe(t, waId, cause),
    inbox: inboxStore,
  };

  /**
   * Le contrôle du fil (`src/inbox/fil.ts`) : le seul endroit qui confie une conversation à l'agent de Meta ou la
   * lui reprend (sa liste, `thread_control`) et écrit qui détient une conversation. Ici parce que les deux processus
   * s'en servent : l'Inbox de l'API (« Reprendre la main », « Rendre la main », un opérateur qui écrit), le worker
   * (réception, accusés, balayage) et le runtime de scénario, dans l'un comme dans l'autre.
   */
  const fil = creerControleDuFil({
    depot: inboxStore,
    reglages: settingsStore,
    // Les réglages s'y lisent sous l'offre (lot 6, B2a) : le gel de l'agent de Meta et du scénario répondeur.
    offres,
    // Le délai de reprise de l'équipe quand l'espace n'en a pas réglé : le même que celui du balayage (`src/worker.ts`).
    delaiRepriseParDefautMs: config.CONTROL_HUMAN_TIMEOUT_MS,
    numeros: { getTenantPhoneNumberId: numeroDeLEspace, numeroBloque: numeroBloqueDeLEspace, applicationReliee: (t) => envoiApplication.relie(t) },
    liste: listeDeLAgent,
    consentement: {
      estDesabonne: (t, waId) => contactStore.estDesabonneParWaId(t, waId),
      estBloque: (t, waId) => contactStore.isBlockedByWaId(t, waId),
    },
    meta: metaFactory,
    // L'événement que le fil envoie à l'agent (`prevenir`) fait programmer la lecture de son issue.
    suiviDesEvenements: { apresEnvoi: (t, pn, waId, ev, reponse) => programmerLecture(issueEvenement, t, pn, waId, ev, reponse) },
    repondeur: {
      demarrer: (t, waId, o) => {
        if (!demarreurRepondeur) throw new Error('répondeur : le démarreur n’est pas branché (src/socle.ts)');
        return demarreurRepondeur.demarrer(t, waId, o);
      },
      // Le scénario répondeur (RC6), même liaison tardive : il lance par les lancements de l'exécuteur.
      reclamerScenario: (t, waId, o) => {
        if (!demarreurScenario) throw new Error('répondeur : le démarreur du scénario n’est pas branché (src/socle.ts)');
        return demarreurScenario.reclamerScenario(t, waId, o);
      },
      lancerScenario: (t, waId, o) => {
        if (!demarreurScenario) throw new Error('répondeur : le démarreur du scénario n’est pas branché (src/socle.ts)');
        return demarreurScenario.lancerScenario(t, waId, o);
      },
    },
    // « Mon application répond » (lot 12, B) : la demande de réponse, écrite et enfilée devant le reste de la file d'envoi.
    application: creerDemandeALApplication({
      adresse: async (t, id) => {
        const a = await adressesEvenements.pourEnvoi(t, id);
        return a === null ? null : { active: a.active, rang: a.rang };
      },
      limiteAdresses: async (t) => (await offres.offreDe(t)).droits.limites.adressesWebhook,
      fiche: (t, waId) => fichesDesEvenements.ficheParWaId(t, waId),
      conversationId: (t, waId) => envoisEvenements.conversationDuContact(t, waId),
      messageRecu: (t, m) => envoisEvenements.messageRecu(t, m),
      creerEnvoiNeuf: (ligne) => envoisEvenements.creerNeuf(ligne),
      enfiler: (job, priority) => queue.enqueue(FILE_EVENEMENTS_ENVOI, job, { groupId: job.tenantId, priority }),
    }),
    // Le répondeur qu'une campagne désigne pour sa première réponse (0263) : le magasin lui-même, jamais une méthode
    // détachée, qui perdrait son `this.pool` (`tests/socle.test.ts` passe par le vrai magasin sur un faux pool).
    campagnes: repo,
  });

  /**
   * Le bucket des fichiers de la médiathèque (lot A des médias), ou null sans les variables `OBJETS_*`. Un seul par
   * processus : le runtime de scénario y lit une vidéo ou un PDF à envoyer, l'API et le worker le donnent à leur
   * médiathèque (`PgRcsMediaStore`).
   */
  const magasinObjets = creerMagasinObjets(configObjets(config));

  /**
   * Exécuteur de scénarios et ce qui l'accompagne (`workflow/wiring.ts`) : le worker le fait avancer (réponse d'un
   * contact, campagne, réveil), l'API le lance depuis l'Inbox et doit savoir tout de suite si c'est parti.
   */
  const workflowRuntime = buildWorkflowRuntime({
    pool, queue, dryRun, repo, contactStore, inboxStore, settingsStore, workflowStore, metaCredentials, metaFactory,
    rcsProvider: config.RCS_PROVIDER,
    emailTemplates, emailResolver, numeroDeLEspace, runStore, fil, offres, prevenirEquipe,
    application: envoiApplication,
    magasinObjets,
    // Un parcours qui écrit un champ HubSpot du contact l'écrit d'abord dans HubSpot (cadrage mm-hubspot du 2026-11-06).
    connecteurHubspot: config.HUBSPOT_SERVICE_URL
      ? { baseUrl: config.HUBSPOT_SERVICE_URL, secret: config.HUBSPOT_SERVICE_SECRET, transport }
      : null,
  });

  /**
   * Le démarreur du répondeur, branché sur les lancements de CET exécuteur, juste après sa construction (voir la
   * liaison plus haut). Le modèle est disponible quand la clé du Gateway est posée : c'est la condition à laquelle le
   * worker consomme la file des tours (`src/worker.ts`).
   */
  demarreurRepondeur = creerDemarreurRepondeur({
    agents: agentStore,
    acces: accesCreditIa,
    scenarios: workflowStore,
    lancements: workflowRuntime.lancements,
    gatewayDisponible: config.AI_GATEWAY_API_KEY !== '',
    alerteCredit,
    creditWhatsapp: { bloque: creditWhatsappBloque },
  });
  demarreurScenario = creerDemarreurScenario({
    scenarios: workflowStore,
    contacts: contactStore,
    lancements: workflowRuntime.lancements,
  });

  /**
   * La clé de modèle propre à chaque espace, lue par les tours d'agent du worker (l'essentiel de la dépense) comme
   * par l'API. Le repli sur la clé maison est silencieux par nature (les agents répondent, mais la dépense de cet
   * espace cesse d'être attribuée) : sans le signalement, personne ne l'apprend.
   */
  const clesGateway = new PgCleGatewayStore(
    pool,
    (clair) => encryptSecret(clair, config.ENCRYPTION_KEY),
    (chiffre) => decryptSecret(chiffre, config.ENCRYPTION_KEY),
    (tenantId, err) => { journaliser('error', 'cle_gateway_indechiffrable', { err, tenantId }); },
  );
  /**
   * Ouvrir la clé de modèle d'un espace et remonter son plafond chez Vercel. Dans le socle depuis l'Entreprise illimitée
   * (lot B) : l'API ouvre les clés et les remonte après un crédit, le worker remonte chaque heure celles des Entreprises.
   * `null` quand le jeton Vercel n'est pas configuré : le provisionnement est éteint et la création d'agent se passe de
   * clé propre.
   */
  const provisionCle: DepsProvisionCle | null = config.VERCEL_API_TOKEN !== '' && config.VERCEL_TEAM_ID !== ''
    ? {
      cles: clesGateway,
      credits,
      margeDeCle: (tenant) => accesCreditIa.margeDeCle(tenant),
      marchandsACle: (tenant) => accesCreditIa.marchandsACle(tenant),
      nomEspace: async (tenant) => {
        const r = await pool.query<{ name: string }>('select name from tenants where id = $1', [tenant]);
        return r.rows[0]?.name ?? null;
      },
      // Un espace verrouillé (suspendu, ou qu'on supprime depuis /ops) n'ouvre aucune clé ; un espace disparu non plus.
      espaceVerrouille: async (tenant) => {
        const r = await pool.query<{ status: string }>('select status from tenants where id = $1', [tenant]);
        return (r.rows[0]?.status ?? 'locked') === 'locked';
      },
      transport: new FetchTransport(),
      jetonCompte: config.VERCEL_API_TOKEN,
      teamId: config.VERCEL_TEAM_ID,
      cleGatewayMaison: config.AI_GATEWAY_API_KEY,
      tauxEurParDollar: config.EUR_PER_USD,
      journal: (msg, err, tenant) => { journaliser('error', msg, { err, tenantId: tenant, pour: 'cle_modele' }); },
    }
    : null;

  return {
    reglageBudgetMeta,
    clesGateway, provisionCle, accesCreditIa, dryRun, transport, repo, recipientStore, integrationBatch, espacesBatch, signauxKlaviyo, espacesKlaviyo, emetteur, contactStore, fieldStore,
    adressesEvenements, envoisEvenements, espacesEvenements,
    inboxStore, settingsStore, flowStore, idempotencyStore, auditStore, erreursLivraison, echecsMessages,
    poolAttentesStore, httpLatencesStore, httpEspacesStore, mesuresTachesStore, mesuresFilesStore, santeStore, memoireWorkersStore, seuilsStore, nodeEventStore, trackedLinkStore, webhookStore, verrousCourts, compteurDebit, phoneStatusStore, opsStore, heartbeatStore,
    workflowStore, automationStore, agentStore, knowledgeStore, connaissanceDesAgents, rechercheSemantique, toolCatalog, journalAppels,
    credits, reglagesCreditWhatsapp, creditWhatsapp, lignesCreditWhatsapp, optionsCreditWhatsapp, agentSources, agentRequetes, essaisStore, essaisMbaStore, depotAide, emailAccounts, emailTemplates, emailResolver,
    wabaDeLEspace, numeroDelieStore, gardeNumeroDelie, gardeNumeroSuspendu, gardeNumeroGele, gelNumeros, gelNumerosALaSource, numeroBloqueDeLEspace, gardeCreditWhatsapp, creditWhatsappBloque, ajustementCreditWhatsapp, conditionsCreditWhatsapp, alertesCreditWhatsapp, estimerCreditCampagne, esCredentialsStore, metaCredentials, metaFactory, listeDeLAgent,
    connexionsPub, connexionPub, publicites, clientPubs, clientCreationPubs, workflowRuntime, suitesDuSite, fil, alerteCredit, offres, quotaModeles,
    emailsProduit, emetteurEmails, envoisResend, paiementRefuse, optionSansDroit, optionArretee, alertesAgence, prevenirEquipe, lienConversation,
    conversionsMeta, emetteurConversions,
    comptesApplication, clientApplication, envoiApplication,
    magasinObjets, issueEvenement,
  };
}

export type Socle = ReturnType<typeof construireSocle>;
