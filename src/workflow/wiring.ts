import { PgDocumentsContact } from '../documents/store.pg';
import { recopierDocumentDonne, telechargerDocumentProduction } from '../documents/recopie';
import type { Pool } from 'pg';
import { AdressesDesEspaces } from '../agences/adresses';
import { PgEmailAccountStore } from '../email/account-store.pg';
import { envoyerMailDuBloc, type DepsAllerRetour } from '../email/aller-retour';
import { PgFilsEmail } from '../email/fils.pg';
import { config } from '../config';
import type { PgWorkflowRunStore } from './run-store.pg';
import { creerAppelHttpScenario } from './appel-http';
import { executerFonctionJs } from './fonction-js';
import { PgSourceStore } from '../agent/sources.pg';
import { PgRequeteStore } from '../agent/requetes.pg';
import { PgJournalAppels } from '../agent/catalog.pg';
import { creerEcritureSheetsScenario } from '../google/ecriture-scenario';
import { creerNoteurEchecsGmail } from '../email/gmail';
import { PgConnexionsGoogle } from '../google/connexions.pg';
import { FILE_GOOGLE_SHEETS } from '../google/travail';
import { PgWorkflowStore, designationDuScenario } from './store.pg';
import { PgFlowStore } from '../flow/store.pg';
import { idChezMeta } from '../../web/lib/partage/formulaire-chez-meta';
import { PgShopifyStore } from '../shopify/store.pg';
import { parcoursShopifyEncoreVoulu } from '../shopify/parcours-voulu';
import { PgLignesHubspot } from '../hubspot/lignes.pg';
import { PgWooStore } from '../woocommerce/store.pg';
import { parcoursHubspotEncoreVoulu } from '../hubspot/parcours-voulu';
import { parcoursWooEncoreVoulu } from '../woocommerce/parcours-voulu';
import { prefixeHubspot } from '../hubspot/origine';
import { PgWorkflowNodeEventStore } from './node-events.pg';
import { PgTagStore } from '../crm/tag-store.pg';
import { PgTemplateHintStore } from '../crm/template-hints.pg';
import { PgContactStore } from '../crm/contact-store.pg';
import { PgUserFieldStore } from '../crm/field-store.pg';
import type { UserFieldType } from '../crm/types';
import { avecGardeJson } from './garde-json';
import { PgInboxStore } from '../inbox/store.pg';
import { automatique } from '../inbox/evenements';
import { PgTenantSettingsStore } from '../settings/store.pg';
import { PgCampaignRepo } from '../campaign/store.pg';
import { modeleLuDe } from '../api/modele-envoi';
import { MetaMediaClient } from '../meta/media';
import { MetaClientFactory } from '../meta/factory';
import { MetaCredentialsResolver } from '../meta/credentials';
import { TemplateMediaPreparer } from '../meta/template-media';
import { PgMemoireDesMedias } from '../meta/memoire-medias.pg';
import { PgRcsMediaStore } from '../rcs/media-store.pg';
import { telechargerEnteteProduction } from '../api/entete-par-url';
import type { OutboundCarouselCard } from '../meta/template-components';
import { REFUS_MBA_HORS_WHATSAPP, WorkflowExecutor } from './executor';
import { creerLancements } from './lancements';
import { creerEnvoisDeBloc, type DepsEnvoisDeBloc, type TplInfo } from './envois-bloc';
import { creerEcrireAuVisiteur, creerEnvoisDuSite, envoisSelonLAdresse } from '../chat-site/envois';
import { creerMarqueurCalendly } from '../calendly/marque';
import { PgCalendlyStore } from '../calendly/store.pg';
import { creerReveilCourt } from './reveil-court';
import { buildRcsStack } from '../rcs/factory';
import { urlRappelRcs } from '../rcs/callback';
import { adressesPubliques } from '../lib/adresses-publiques';
import { estUuid } from '../http/scope';
import { estAdresseDeVisiteur, waIdOfTarget } from '../crm/identity';
import { PgRcsAgentStore } from '../rcs/store.pg';
import { PgTrackedLinkStore } from '../links/tracked-links.pg';
import { TraceurLiensRcs } from '../links/traceur-rcs';
import { fabriquerJeton } from '../links/jeton-contact';
import { newTrackingCode } from '../ids/code';
import { decryptSecret } from '../crypto/secretbox';
import { enfilerEvenementAutomation, type AutomationEventJob } from '../automation/event-job';
import { AGENT_TURN_QUEUE, type AgentTurnJob } from '../agent/turn-job';
import { PgAgentSessionStore } from '../agent/session-store.pg';
import { PgPiecesQuestion } from './pieces-question.pg';
import { creerPoseEtiquette, normaliserEtiquette } from '../crm/poser-etiquette';
import type { PgEmailTemplateStore } from '../email/template-store.pg';
import type { EmailAccountResolver } from '../email/resolver';
import { renderText, contactVars } from '../crm/render';
import { adressesDestinataires, type SendEmailAction } from './engine';
import type { BesoinsContexte, EvalContext } from './conditions';
import type { ControleDuFil } from '../inbox/fil';
import { leMbaRepond, reglagesSousLOffre } from '../repondeur/mode';
import { creerTransmettreHorsParcours } from '../mba/transmettre-hors-parcours';
import { cacheCourt } from '../lib/cache-court';
import { messageDe } from '../lib/erreur';
import type { MetaClient } from '../meta/client';
import { resolveNode } from '../ids/resolve';
import { PgErreursLivraisonStore } from '../ops/erreurs-livraison.pg';
import type { SourceOffres } from '../offres/offre.pg';
import type { EnvoiApplication } from '../application/envoi';
import { ecrireChampContactHubspot, type ConnectorDeps } from '../crm/hubspot-service';
import { avecRemonteeHubspot } from '../hubspot-workflow/remontee';
import type { MagasinObjets } from '../lib/magasin-objets';

/**
 * Câblage de l'exécuteur de scénarios : ses dépendances IO (contacts, tags, envois Meta, caches de
 * templates, visuels de carousel, publication d'événements d'automation).
 *
 * Deux processus exécutent un scénario : le worker (réponse d'un contact, campagne, réveil) et l'API (un
 * opérateur lance un scénario depuis l'Inbox et doit savoir tout de suite si c'est parti). Un seul câblage
 * pour les deux : un second exemplaire divergerait.
 *
 * Les caches restent par process (templates, WABA, media ids, token), bornés par des TTL courts ; Meta
 * reste la source de vérité.
 */
export interface WorkflowRuntimeDeps {
  pool: Pool;
  /**
   * File pg-boss : publie « tag ajouté » pour les automations, et les tours d'agent (aucun `work` ici). Les
   * options sont déclarées : sans elles, une clé de groupe passée par un appelant disparaîtrait en silence, et
   * son job échapperait au plafond par espace.
   */
  queue: { enqueue(name: string, data: unknown, opts?: { groupId?: string; expireInSeconds?: number }): Promise<void> };
  /** DRY_RUN : aucun appel Meta. À passer explicitement : l'oublier ferait envoyer pour de vrai. */
  dryRun: boolean;
  repo: PgCampaignRepo;
  contactStore: PgContactStore;
  inboxStore: PgInboxStore;
  settingsStore: PgTenantSettingsStore;
  workflowStore: PgWorkflowStore;
  /** Résolveur de token par tenant, reçu plutôt que reconstruit pour ne pas dupliquer son cache. */
  metaCredentials: MetaCredentialsResolver;
  metaFactory: MetaClientFactory;
  /** Provider du canal RCS (`config.RCS_PROVIDER`). Passé explicitement, comme `dryRun` : ce module ne lit pas
   *  la config, ses appelants la lui donnent. */
  rcsProvider: 'fake' | 'smsmode';
  /** Modèles d'email, chargés par id à l'envoi du bloc « Envoi de mail » (sujet + corps rendus avec les
   *  variables du contact). */
  emailTemplates: PgEmailTemplateStore;
  /** Résolveur de transport SMTP par boîte. Reçu (comme `metaCredentials`) : les routes email l'invalident à
   *  chaque écriture d'un compte, l'exécuteur doit voir la même instance. */
  emailResolver: EmailAccountResolver;
  /**
   * Le numéro de l'espace, mis en cache pour le processus par le socle, qui le partage avec le contrôle du fil :
   * sinon une campagne de 5 000 destinataires ferait 5 000 requêtes sur le pool partagé. Pourquoi ce cache est
   * sûr : `src/meta/numero-espace.ts`.
   */
  numeroDeLEspace(tenantId: string): Promise<string | null>;
  /** Les parcours, construits par le socle : le contrôle du fil lit aussi « un parcours attend-il ce contact ? ». */
  runStore: PgWorkflowRunStore;
  /**
   * Le contrôle du fil (`src/inbox/fil.ts`) : l'exécuteur y prend le fil, le rend, le passe à l'équipe et lit s'il
   * a le droit d'écrire. Aucune de ces transitions ne s'écrit ici.
   */
  fil: ControleDuFil;
  /** L'offre de l'espace (`OffresEnCache` du socle) : le gel des démarrages au retour en Base (lot 6, B2a). */
  offres: SourceOffres;
  /**
   * Prévenir les admins qu'une conversation attend l'équipe (lot 7, `creerPrevenirEquipe`). Requise : un câblage qui
   * l'oublierait ne préviendrait jamais personne, en silence. Elle n'écrit que si le contact vient d'écrire.
   */
  prevenirEquipe(tenantId: string, waId: string): Promise<void>;
  /**
   * 🔴 La filière application (2026-10-22) : la réponse de l'agent IA d'un espace sans compte Meta Business part par le
   * service de connexions. Requise : sans elle, l'agent d'un tel espace se tairait faute de numéro de Meta.
   */
  application: Pick<EnvoiApplication, 'filiere' | 'envoyer'>;
  /**
   * Le bucket de la médiathèque (lot A des médias), `null` sans les variables `OBJETS_*` : une vidéo ou un PDF du bloc
   * « message rapide » s'y lit avant de partir chez Meta. Requis, `null` compris, comme pour la médiathèque elle-même.
   */
  magasinObjets: MagasinObjets | null;
  /**
   * Le canal service vers le connecteur HubSpot, `null` sans `HUBSPOT_SERVICE_URL`. Requis, `null` compris : un parcours
   * qui écrit un champ HubSpot du contact l'écrit D'ABORD dans HubSpot (`avecRemonteeHubspot`, cadrage
   * `~/mm-hubspot/docs/2026-11-06-remontee-champs-cadrage.md`).
   */
  connecteurHubspot: ConnectorDeps | null;
}

/** `buildWorkflowRuntime` construit l'exécuteur et ce qui l'accompagne, une fois par process (les caches vivent dedans). */
export function buildWorkflowRuntime(deps: WorkflowRuntimeDeps) {
  const { pool, queue, dryRun, repo, contactStore, inboxStore, settingsStore, workflowStore, metaCredentials, metaFactory, rcsProvider, emailTemplates, emailResolver, numeroDeLEspace, runStore, fil, offres, application, connecteurHubspot } = deps;
  // Lot 5 : la boutique que lit la règle « le parcours est-il encore voulu ? » (`../shopify/parcours-voulu.ts`), passée ENTIÈRE.
  const shopifyPourParcours = new PgShopifyStore(deps.pool, config.ENCRYPTION_KEY);
  // Lot 6b : les lignes HubSpot que relit la même règle pour une origine `hubspot:` (`../hubspot/parcours-voulu.ts`).
  const lignesHubspotPourParcours = new PgLignesHubspot(deps.pool);
  const wooPourParcours = new PgWooStore(deps.pool, config.ENCRYPTION_KEY);
  /**
   * Le client Meta de l'espace pour un envoi WhatsApp, ou le refus (une chaîne, comme tout `SendRefusal`)
   * quand aucun numéro n'est rattaché. `dryRun` reste chez l'appelant : certains envois refusent un bloc vide
   * avant de chercher le numéro.
   */
  const clientWhatsApp = async (tenant: string, qui: string, quoiNonEnvoye: string): Promise<MetaClient | string> => {
    const pn = await numeroDeLEspace(tenant);
    if (!pn) {
      // eslint-disable-next-line no-console
      console.error(`${qui}: aucun numéro pour le tenant ${tenant}, ${quoiNonEnvoye}`);
      return 'aucun numéro WhatsApp rattaché à ce workspace';
    }
    return metaFactory.clientForTenant(tenant, pn); // token par tenant, repli global en sommeil
  };
  /** Les variables `{{champ}}` d'un contact désigné par son wa_id (RCS d'un scénario, message rapide, question). */
  const varsDuContact = async (tenant: string, waId: string) => contactVars((await contactStore.getResolvableByPhone(tenant, waId)) ?? {});

  const nodeEvents = new PgWorkflowNodeEventStore(pool);
  // Pile RCS montée ici, une seule fois : l'exécuteur et le worker (campagnes) partagent le même sender, donc
  // le même cache de joignabilité et le même provider.
  const agentsRcs = new PgRcsAgentStore(pool);
  const trackedLinks = new PgTrackedLinkStore(pool);
  /**
   * Les adresses que le RCS distribue (rappel smsmode, liens tracés des boutons) sont des adresses de l'API :
   * le front (Vercel) ne relaie pas ces chemins. Même point de passage que les liens WhatsApp et les visuels
   * RCS de `src/index.ts`, gardé par `tests/rcs-adresses-cablage.test.ts`.
   */
  const adressesApi = adressesPubliques(config.APP_URL, config.PUBLIC_API_URL);
  // Ce que le contact d'un marchand reçoit (liens tracés, lien d'une pièce) suit l'adresse de son espace. Le rappel smsmode,
  // qu'aucun client ne voit, garde la nôtre.
  const adresses = new AdressesDesEspaces(pool, config);
  // Le traceur des liens par adresse : les boutons RCS (au point d'envoi de `rcsStack`) et le bouton de lien d'un message
  // rapide WhatsApp (`envois`, plus bas). Une seule instance, donc un seul cache, et la même adresse sous le même code.
  const traceurLiens = new TraceurLiensRcs(trackedLinks, adresses, newTrackingCode);
  const rcsStack = buildRcsStack(pool, rcsProvider, dryRun, {
    apiKey: config.SMSMODE_RCS_API_KEY,
    // Clé propre au workspace, déchiffrée à la volée ; la clé d'environnement n'est qu'un repli pour le
    // workspace historique.
    apiKeyFor: (tenant) => agentsRcs.apiKeyFor(tenant, (enc) => decryptSecret(enc, config.ENCRYPTION_KEY)),
    ...(config.SMSMODE_CALLBACK_STATUS_URL ? { callbackUrlStatus: config.SMSMODE_CALLBACK_STATUS_URL } : {}),
    ...(config.SMSMODE_CALLBACK_MO_URL ? { callbackUrlMo: config.SMSMODE_CALLBACK_MO_URL } : {}),
    // Adresse de rappel propre au workspace, posée sur chaque envoi : sans elle, pas de rapports de livraison
    // (donc pas de sortie « non joignable ») ni de réponses aux boutons.
    callbackUrlFor: async (tenant) => {
      const code = await agentsRcs.webhookCodePour(tenant);
      return code ? urlRappelRcs(adressesApi.avecPrefixe, code) : null;
    },
  },
  // Variables `{{champ}}` d'une campagne RCS. `waIdOfTarget` et pas le E.164 brut : un contact se résout sur
  // son wa_id (chiffres nus), et un « + » en tête ne trouverait personne.
  async (tenant, e164) => contactVars(await contactStore.getResolvableByPhone(tenant, waIdOfTarget(e164)) ?? {}),
  // Traçage des liens RCS, monté une seule fois (`traceurLiens`) : son cache adresse -> code est partagé par
  // campagnes et scénarios. Branché au point d'envoi unique, il couvre tous les chemins.
  traceurLiens,
  );
  const tagStore = new PgTagStore(pool);
  const hintStore = new PgTemplateHintStore(pool);

  /**
   * Poser une étiquette sur UN contact (`src/crm/poser-etiquette.ts`), construit ICI une seule fois : le bloc de
   * scénario et l'agent ci-dessous, l'API (outil MCP, fiche contact) et le worker (widget) reçoivent le même. Ici on
   * ne branche que les dépôts et la file ; la règle vit dans le module, et la décision de publier chez ses appelants.
   */
  const etiquettes = creerPoseEtiquette({
    ajouterAuContact: (tenant, waId, tags) => contactStore.addTagsByPhoneReturningNew(tenant, waId, tags),
    waIdDeLaFiche: (tenant, contactId) => contactStore.waIdOfContact(tenant, contactId),
    declarer: async (tenant, tag) => { await tagStore.create(tenant, tag); },
    emettre: async (tenant, waId, tag) => {
      await enfilerEvenementAutomation(queue, { tenantId: tenant, event: { kind: 'tag_added', waId, tag } } satisfies AutomationEventJob);
    },
  });

  // Cache court du corps live d'un template (nb de variables + exemples) par WABA|nom|langue : évite un appel
  // Meta list() par destinataire d'une campagne workflow. Il porte aussi les cartes du carousel et l'en-tête
  // média, que Meta exige à chaque envoi et dont les URL expirent : TTL court, jamais figées. Ce qu'il porte :
  // `TplInfo` (`src/workflow/envois-bloc.ts`).
  const tplVarCache = new Map<string, { at: number } & TplInfo>();
  const TPL_CACHE_MS = 5 * 60_000;
  /**
   * Ce que vaut une lecture « fraîche » (la garde de statut à l'envoi, lot 3) : trente secondes. Sans borne, chaque envoi
   * d'un template non approuvé relisait toute la liste chez Meta (cinquante envois, cinquante lectures, sur le budget de
   * l'espace que partagent l'écran Templates et chaque lecture de template) ; avec elle, une rafale n'en coûte qu'une.
   */
  const FRAIS_MS = 30_000;
  // `count` = max des positions {{n}} (« {{1}} ... {{3}} » attend 3 params pour Meta, pas 2) ; null =
  // indéterminable -> l'appelant n'envoie pas. WABA du tenant mémoïsé au même TTL : `templateVarInfo` est
  // appelé par destinataire sur une campagne scénario.
  const wabaCache = cacheCourt<string | null>(TPL_CACHE_MS);
  const tenantWabaId = (tenant: string): Promise<string | null> => wabaCache.lire(tenant, () => repo.getTenantWabaId(tenant));
  /**
   * Préparation des visuels d'un template (re-téléversement -> `media id`), cartes de carousel et en-tête
   * média. Une seule implémentation (`meta/template-media.ts`), partagée avec l'API ; l'instance porte son
   * cache, créée une fois.
   */
  // La médiathèque, lue par (espace, code) : c'est par là qu'une vidéo ou un PDF du bloc « message rapide » partent, sans
  // adresse publique (spec médias, § 3.2).
  const mediatheque = new PgRcsMediaStore(pool, deps.magasinObjets);
  const mediaClientFor = async (tenant: string) => {
    const { token } = await metaCredentials.resolveForTenant(tenant);
    return new MetaMediaClient(token, config.META_APP_ID, config.META_GRAPH_VERSION);
  };
  const templateMedia = new TemplateMediaPreparer({
    getPhoneNumberId: (tenant) => numeroDeLEspace(tenant),
    lireFichier: (tenant, code) => mediatheque.lireDeLEspace(tenant, code),
    // 🔴 Une adresse saisie par le client : le téléchargement gardé des en-têtes de modèle, jamais un fetch nu.
    telecharger: (format, url) => telechargerEnteteProduction(format, url),
    mediaClientFor,
    // Les dépôts survivent aux redémarrages (migration 0288).
    memoire: new PgMemoireDesMedias(pool),
  });
  const prepareCarouselMedia = (tenant: string, cards: OutboundCarouselCard[]): Promise<OutboundCarouselCard[]> =>
    templateMedia.prepare(tenant, cards);
  const prepareHeaderMedia = (tenant: string, mediaUrl: string): Promise<string | null> =>
    templateMedia.prepareOne(tenant, mediaUrl);
  const prepareFichierDuBloc = (tenant: string, url: string) => templateMedia.prepareFichier(tenant, url);
  // Le PDF propre au contact (plan du 2026-11-12, lot B2) : lu dans la copie de CET espace et de CE numéro, puis déposé
  // chez Meta pour l'en-tête. Un dépôt par envoi : le document est propre au contact, rien à mettre en commun. Ne lève
  // jamais : null fait refuser le bloc en le nommant. Le moteur de campagne l'emprunte pour le PDF qu'un appel de l'API
  // publique donne à un destinataire (plan du 2026-12-18) : la même lecture, donc la même garde d'espace et de numéro.
  const documentsContact = new PgDocumentsContact(pool, deps.magasinObjets);
  const preparerDocumentDuContact = async (tenant: string, waId: string, code: string): Promise<{ mediaId: string; nom: string } | null> => {
    try {
      const doc = await documentsContact.lire(tenant, waId, code);
      const pn = doc ? await numeroDeLEspace(tenant) : null;
      if (!doc || !pn) return null;
      const mediaId = await (await mediaClientFor(tenant)).uploadForSend(pn, doc.octets, 'application/pdf');
      return { mediaId, nom: doc.nom };
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('document du contact : non déposé pour l’envoi:', messageDe(err));
      return null;
    }
  };
  // L'adresse d'un PDF que porte la fiche (plan du 2026-12-25) : la MÊME recopie que l'API, ses gardes et sa borne comprises.
  // Ne lève jamais : une panne du rangement devient un refus, que le bloc nomme. L'adresse ne se journalise pas.
  const recopierDocument = async (tenant: string, waId: string, url: string): Promise<{ code: string } | { refus: string }> => {
    try {
      return await recopierDocumentDonne({
        telecharger: telechargerDocumentProduction,
        lireFichier: (t, code) => mediatheque.lireDeLEspace(t, code),
        deposer: (e) => documentsContact.deposer(e),
      }, { tenantId: tenant, waId, url });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('document du contact : non recopié pour l’envoi:', messageDe(err));
      return { refus: 'notre stockage n’a pas répondu' };
    }
  };

  const templateVarInfo = async (tenant: string, name: string, language: string, opts?: { frais?: boolean }): Promise<TplInfo | null> => {
    const waba = await tenantWabaId(tenant);
    if (!waba) return null;
    const key = `${waba}|${name}|${language}`;
    const cached = tplVarCache.get(key);
    // `frais` (la garde de statut, lot 3) ne croit qu'une lecture de moins de trente secondes ; sinon il relit, et la
    // lecture ci-dessous réécrit le cache.
    if (cached && Date.now() - cached.at < (opts?.frais ? FRAIS_MS : TPL_CACHE_MS)) {
      const { at: _at, ...info } = cached;
      return info;
    }
    const tplClient = await metaFactory.templateClientForTenant(tenant); // token par tenant, repli global en sommeil
    const list = await tplClient.list(waba);
    // Exact (nom + langue), sinon repli sur le nom seul (langue par défaut d'un template mono-langue).
    const tpl = list.find((t) => t.name === name && t.language === language) ?? list.find((t) => t.name === name);
    if (!tpl) return null;
    const media = tpl.headerFormat === 'IMAGE' || tpl.headerFormat === 'VIDEO' || tpl.headerFormat === 'DOCUMENT'
      ? tpl.headerFormat
      : undefined;
    // Nombre de variables, statut, langue, catégorie, et ce qui empêcherait tout envoi : même construction que
    // le catalogue de l'API (`modeleLuDe`), sinon l'un annoncerait ce que l'autre refuse.
    const info: TplInfo = {
      ...modeleLuDe(tpl),
      ...(tpl.carousel ? { carousel: tpl.carousel } : {}),
      ...(media ? { headerFormat: media } : {}),
      ...(tpl.headerMediaUrl ? { headerMediaUrl: tpl.headerMediaUrl } : {}),
      affichage: tpl,
    };
    tplVarCache.set(key, { at: Date.now(), ...info });
    return info;
  };

  /**
   * L'écran d'ouverture d'un formulaire, lu au plus toutes les cinq minutes par flow : deux appels à Meta qu'une
   * campagne ne doit pas refaire par destinataire. Un flow publié est immuable chez Meta : la durée, celle des
   * templates, borne le brouillon dont le premier écran change avant sa publication, que l'API ne peut pas invalider
   * dans le cache du worker. Clé = l'espace ET le flow : la lecture se fait avec le jeton de
   * l'espace, un autre espace ne réutilise pas ce qu'elle a rendu. Un échec n'est pas mis en cache (`cacheCourt`), le
   * prochain envoi relit.
   */
  const ecransDEntree = cacheCourt<string>(TPL_CACHE_MS);
  const ecranDEntree = (tenant: string, flowId: string): Promise<string> =>
    ecransDEntree.lire(`${tenant}|${flowId}`, async () => (await metaFactory.flowClientForTenant(tenant)).ecranDEntree(flowId));

  // Les quatre envois WhatsApp d'un bloc (modèle, message rapide, question, formulaire) vivent dans leur module,
  // exécuté par ses tests. Il reçoit d'ici ce qui est partagé : le client de l'espace (la réponse d'un agent IA
  // l'emprunte) et le cache des templates (les campagnes et l'API le lisent).
  // L'intégration Calendly : le bouton d'un message rapide vers une page de réservation porte la fiche du contact, quand
  // l'espace a branché Calendly (`src/calendly/marque.ts`). Le MAGASIN entier, ses méthodes lisent `this.pool`.
  const calendlyPourMarque = new PgCalendlyStore(pool);
  const marqueurCalendly = creerMarqueurCalendly({
    espaceABranchement: (tenant) => calendlyPourMarque.espaceABranchement(tenant),
    ficheDuWaId: (tenant, waId) => contactStore.findIdByWaId(tenant, waId),
  });
  const formulaires = new PgFlowStore(pool);
  const depsEnvois: DepsEnvoisDeBloc = {
    dryRun, clientWhatsApp, templateVarInfo, prepareCarouselMedia, prepareHeaderMedia, prepareFichierDuBloc, preparerDocumentDuContact, recopierDocument,
    trackedLinks, hintStore, contactStore, varsDuContact, inboxStore, ecranDEntree,
    formulaireChezMeta: async (tenant, flowId) => {
      const f = await formulaires.getById(flowId, tenant);
      if (f === null) return { refus: 'ce formulaire n’existe plus' };
      const id = idChezMeta(f);
      return id === null ? { refus: `le formulaire « ${f.name} » n’est pas sur WhatsApp : ajoutez-le depuis la page Formulaires` } : { id };
    },
    marquerLienDeBouton: (tenant, waId, url) => marqueurCalendly.parWaId(tenant, waId, url),
    // Le jeton du contact attribue le clic ; sa lecture en échec rend un lien anonyme, jamais un envoi raté.
    tracerLienDeBouton: async (tenant, waId, url) =>
      traceurLiens.tracerAdresse(tenant, url, (await trackedLinks.jetonPourE164(tenant, waId, fabriquerJeton).catch(() => null)) ?? undefined),
  };
  // Les mêmes envois vers un visiteur du site : ils écrivent dans son fil, rien ne part chez Meta (`src/chat-site/envois.ts`).
  const ecrireAuVisiteur = creerEcrireAuVisiteur(inboxStore);
  const envois = envoisSelonLAdresse(creerEnvoisDeBloc(depsEnvois), creerEnvoisDuSite(depsEnvois, {
    ecrire: ecrireAuVisiteur,
    ficheDuFichier: (tenant, code) => mediatheque.ficheServie(tenant, code),
    formulaire: (tenant, flowId) => formulaires.getById(flowId, tenant),
  }));

  // Contexte d'évaluation du contact (état CRM + fuseau/horaires du tenant). Partagé par les blocs `condition`
  // d'un scénario et le filtre `conditionGroup` d'une automation : une seule définition, même sémantique.
  const buildEvalContext = async (tenant: string, waId: string, besoins?: BesoinsContexte): Promise<EvalContext | null> => {
    const state = await contactStore.getContactStateByWaId(tenant, waId);
    if (!state) return null;
    const horaires = await settingsStore.horairesEffectifs(tenant);
    // Chacune lue seulement si un bloc la réclame. Un échec ne coule pas le contexte : le bloc pose une valeur vide,
    // et une condition lit un champ vide, jamais une valeur inventée.
    const derniereSaisie = besoins?.derniereSaisie
      ? await inboxStore.derniereSaisieDuContact(tenant, waId).catch(() => null)
      : null;
    const dernierRecu = besoins?.dernierMessageRecu
      ? await inboxStore.dateDernierMessageRecu(tenant, waId).catch(() => null)
      : null;
    const langueDetectee = besoins?.langueDetectee
      ? await contactStore.langueDetecteeParWaId(tenant, waId).catch(() => null)
      : null;
    // Sans conversation (`null` du magasin), aucun statut : une liste vide. `null` ici ne dit que la lecture en échec.
    const statutsConversation = besoins?.statutsConversation
      ? await inboxStore.statutsDeLaConversation(tenant, waId).then((s) => s ?? []).catch(() => null)
      : null;
    return {
      ...state, now: new Date(), timeZone: horaires.timezone, businessHours: horaires.businessHours, derniereSaisie,
      dernierMessageRecu: dernierRecu ? dernierRecu.toISOString() : null, langueDetectee, statutsConversation,
    };
  };

  /**
   * Envoi réel du bloc « Envoi de mail » : modèle, boîte SMTP, destinataires, variables `{{champ}}` (sujet en
   * texte, corps en HTML seulement si le modèle est 'html'). `apply` garantit le best-effort : ici on rend la
   * raison sans lever sur un cas attendu (modèle ou boîte supprimé depuis, destinataire vide).
   */
  /** Un accès Gmail retiré ou un plafond atteint, au journal des erreurs système (plan 2026-12-06-gmail-smtp-email.md). */
  const noterEchecsGmail = creerNoteurEchecsGmail(new PgJournalAppels(pool));
  const boitesEmail = new PgEmailAccountStore(pool);
  const allerRetourEmail: DepsAllerRetour = {
    // Le réglage se lit à chaque envoi, hors du cache du résolveur : l'éteindre vaut tout de suite dans les workers aussi.
    rangeLesReponses: async (tenant, id) => (await boitesEmail.getById(tenant, id))?.reponsesDansInbox === true
      && (await offres.offreDe(tenant)).droits.fonctions.has('email_aller_retour'),
    domaine: (tenant) => adresses.domaineReponses(tenant, config.EMAIL_REPONSES_DOMAINE),
    fils: new PgFilsEmail(pool),
  };
  const sendEmail = async (tenant: string, waId: string, action: SendEmailAction): Promise<string | void> => {
    const template = await emailTemplates.getById(tenant, action.templateId);
    if (!template) {
      // eslint-disable-next-line no-console
      console.error(`workflow sendEmail: modèle ${action.templateId} introuvable pour ${tenant}, envoi ignoré`);
      return 'le modèle de mail de ce bloc n’existe plus';
    }
    const send = await emailResolver.prepareSend(tenant, action.emailAccountId);
    if (!send) {
      // eslint-disable-next-line no-console
      console.error(`workflow sendEmail: boîte ${action.emailAccountId} introuvable pour ${tenant}, envoi ignoré`);
      return 'la boîte d’envoi de ce bloc n’existe plus, ou n’est pas choisie';
    }
    // Contact résolu ici, comme `sendTemplate` le fait pour ses variables : `apply` ne porte qu'un waId. Hors
    // base -> objet vide (variables système à null).
    const contact = await contactStore.getResolvableByPhone(tenant, waId);
    const vars = contactVars(contact ?? {});
    const destinataires = adressesDestinataires(action.to, vars);
    if (destinataires.length === 0) {
      // eslint-disable-next-line no-console
      console.error(`workflow sendEmail: aucun destinataire résolu pour ${waId} (${tenant}), envoi ignoré`);
      // Typiquement : le bloc vise le champ « mail », vide, alors que le contact a « email ».
      return 'aucune adresse : le champ choisi est vide sur cette fiche contact';
    }
    const html = template.format === 'html';
    try {
      await envoyerMailDuBloc(allerRetourEmail, send, {
        tenantId: tenant, waId, emailAccountId: action.emailAccountId, adresses: destinataires, emailDuContact: vars.email,
        message: {
          subject: renderText(template.subject, vars, { html: false }),
          ...(html
            ? { html: renderText(template.body, vars, { html: true }) }
            : { text: renderText(template.body, vars, { html: false }) }),
        },
      });
    } catch (err) {
      // L'échec remonte toujours à l'exécuteur (best-effort, compté) ; Gmail y ajoute sa ligne nommée au journal des erreurs.
      await noterEchecsGmail(tenant, action.emailAccountId, err);
      throw err;
    }
  };

  // Les sessions d'agent : partagées avec le worker, qui les reçoit d'ici plutôt que d'en construire un
  // second exemplaire (deux points de construction finissent par diverger sur une option).
  const agentSessions = new PgAgentSessionStore(pool);
  // Les pièces reçues par un bloc Question (migration 0269) : écrites par l'avance, lues par l'Appel API du scénario.
  const piecesQuestion = new PgPiecesQuestion(pool);

  // Le journal des échecs de scénario, où un « Aller à » qui n'a pas eu lieu est écrit (RC5), comme un champ HubSpot
  // que HubSpot a refusé (`ecrituresDeFiche`, juste en dessous).
  const echecsDeScenario = new PgErreursLivraisonStore(pool);
  /**
   * Les écritures de fiche d'un parcours (`setField`, `clearField`). Un champ HubSpot du contact (`hs_contact_<p>`) remonte
   * D'ABORD dans HubSpot ; un refus laisse la fiche telle quelle et va au journal des échecs de scénario. Le store passé
   * entier dans une flèche : ses méthodes lisent `this`. Par-dessus, la garde d'un champ `json` (`garde-json.ts`) : il
   * ne reçoit qu'un JSON valide, sinon il est vidé.
   */
  const champsDeLEspace = new PgUserFieldStore(pool);
  const typeDuChamp = async (tenant: string, cle: string): Promise<UserFieldType | null> =>
    (await champsDeLEspace.list(tenant)).find((f) => f.key === cle)?.type ?? null;
  const ecrituresDeFiche = avecGardeJson(avecRemonteeHubspot({
    setField: async (tenant, waId, key, value) => { await contactStore.mergeFieldsByPhone(tenant, waId, { [key]: value }); },
    clearField: async (tenant, waId, key) => { await contactStore.clearFieldsByPhone(tenant, waId, [key]); },
  }, connecteurHubspot === null ? null : {
    ecrire: (corps) => ecrireChampContactHubspot(connecteurHubspot, corps),
    journaliser: (e) => echecsDeScenario.enregistrerEchecAvance({ ...e, workflowId: null, runId: null, messageId: null, canal: null }),
  }), typeDuChamp);

  // La réponse « à côté » : les gardes vivent dans le module, testé.
  const transmettreHorsParcours = creerTransmettreHorsParcours({
    detenteur: (t, w) => inboxStore.getControlOwner(t, w),
    numero: (t) => numeroDeLEspace(t),
    corpsDuMessage: (t, id) => inboxStore.corpsDuMessage(t, id),
    envoyer: async (t, pn, to, event) => (await metaFactory.mbaClientForTenant(t)).agentEvent(pn, to, event, AbortSignal.timeout(10_000)),
    // eslint-disable-next-line no-console
    journal: (ligne) => console.log(ligne),
  });

  // Le réveil des pauses en secondes : à l'échéance, il réclame CE parcours sous le bail du balayage, puis le reprend
  // comme lui. Liaison tardive vers l'exécuteur, construit juste après : la minuterie ne part qu'après sa construction.
  const reveilCourt = creerReveilCourt({
    reclamer: (tenant, id) => runStore.claimSleepingById(tenant, id),
    reprendre: (run) => workflowExecutor.resume(run),
    concurrence: config.WORKFLOW_REVEIL_COURT_CONCURRENCY,
  });

  const workflowExecutor = new WorkflowExecutor({
    runs: runStore,
    reveilCourt,
    // Canal RCS du bloc `rcs_message`. 🔴 `agentIdFor` est scopé tenant : c'est lui qui empêche un scénario
    // d'envoyer sous la marque d'un autre client. Aucun agent -> le bloc part sur sa sortie « non joignable ».
    rcs: {
      sender: rcsStack.sender,
      agentIdFor: (tenant) => rcsStack.agents.agentIdForTenant(tenant),
      // Variables `{{champ}}` d'un message RCS : même table que les modèles d'email. Hors base -> table vide,
      // les variables rendent du vide au lieu de bloquer.
      varsFor: varsDuContact,
      // Le message RCS d'un scénario apparaît dans le fil, comme un template ou un message rapide ; sa bulle
      // porte son canal (`channel: 'rcs'`).
      recordOutbound: (tenant, waId, msg) =>
        inboxStore.recordOutboundByWaId(tenant, waId, { ...msg, type: 'rcs', channel: 'rcs', origine: 'scenario' }),
      // Qui a cliqué : le jeton public du contact, écrit dans les liens tracés. Lecture unitaire (un scénario
      // écrit à une personne à la fois), seulement si le message porte un lien (cf. `jetonRcs`).
      jetonPour: (tenant, waId) => trackedLinks.jetonPourE164(tenant, waId, fabriquerJeton),
    },
    // Un scénario n'écrit jamais dans un fil détenu par un opérateur ou par MBA. Vaut pour l'avance
    // (réponse du contact) comme pour le démarrage (campagne workflow, cible node).
    mayAct: fil.peutAgir,
    // Un run qui atteint un bloc `inbox` remonte la conversation à un humain, seulement si le fil était encore aux
    // robots, puis pose l'affectataire désigné par le bloc. `escalade` est relayé, jamais décidé ici : c'est
    // l'exécuteur qui sait si quelqu'un attend une réponse.
    escalateToHuman: async (tenant, waId, assigneA, escalade, workflowId, prevenir, groupeA) => {
      // La cause que la frise du panneau Détail affiche à la place d'un auteur : le NOM du scénario, pour le passage
      // à l'équipe (l'événement `escaladee`, migration 0194, qui ouvre une demande du Quantitatif > Performance) et
      // pour l'affectation. Lu à CHAQUE passage : depuis le 2026-09-29, tout passage d'un robot à l'équipe écrit
      // l'événement, drapeau d'escalade ou non (`ouvreUneDemande`, `src/inbox/fil.ts`). Un scénario introuvable ne
      // bloque rien, il est dit par son identifiant. Tenu par un test qui monte ce câblage
      // (`tests/controle-du-fil-cablage.test.ts`).
      // `designation` et pas `getById` : le magasin cache le scénario système du répondeur à toutes ses lectures
      // publiques, et c'est lui qui passe la main quand son agent sort par une sortie non câblée autre que `humain`
      // (« Répondeur automatique »).
      const designe = await workflowStore.designation(workflowId, tenant).catch(() => null);
      const cause = automatique(designationDuScenario(designe, workflowId));
      const bascule = await fil.passerAUnHumain(tenant, waId, { escalade, cause });
      /**
       * Le groupe (lot 3 des groupes) : sa règle choisit la personne, ou il garde la conversation, par le même chemin que
       * la console (`envoyerAuGroupe`). Supprimé depuis : la conversation reste au pot commun, comme pour un membre retiré.
       */
      // Un identifiant qui n'est pas un uuid (graphe retouché à la main) ferait lever la requête APRÈS la clôture du
      // parcours (relecture du lot 3) : il vaut un groupe inconnu, la conversation reste au pot commun.
      if (groupeA) { if (estUuid(groupeA)) await inboxStore.envoyerAuGroupe(tenant, { waId }, groupeA, { cause }); }
      else if (assigneA) await inboxStore.setAssigneeByWaId(tenant, waId, assigneA, cause);
      // L'e-mail aux admins (lot 7) : seulement si le fil a vraiment basculé, que quelqu'un attend (`escalade`), et que
      // l'exécuteur l'autorise (`prevenir` : jamais d'un démarrage de masse, d'un réveil ni d'un saut). `prevenirEquipe`
      // vérifie en plus que le contact vient d'écrire.
      if (bascule && escalade && prevenir) await deps.prevenirEquipe(tenant, waId);
    },
    // Le bloc agent : sans ces deux dépendances, il est traversé comme un passe-plat, sans que l'agent parle.
    // Elles vont par paire : une session sans tour resterait vivante et muette, un tour sans session
    // échouerait sur un verrou inexistant.
    agentSessions,
    // Le groupe est l'espace : sans lui, un client bavard occupe toutes les places de la file et les
    // conversations des autres attendent derrière les siennes.
    enqueueAgentTurn: (job: AgentTurnJob) => queue.enqueue(AGENT_TURN_QUEUE, job, { groupId: job.tenantId }),
    /**
     * Reprise de main par l'app quand un parcours est lancé délibérément, empruntée par tous les types de lancement
     * dont la politique reprend le fil (campagne, Inbox, automation qui reprend la main, `/v1/sends`, lien de test,
     * agent de Meta ; `src/workflow/lancements.ts`). Meta d'abord, notre colonne ensuite, un rejeu : le geste est
     * `ControleDuFil.reprendrePourLApp`.
     */
    reclaimControl: fil.reprendrePourLApp,
    // L'agent de Meta est-il le RÉPONDEUR de ce client (mode `mba`, RC6) ? Décide qu'une étape sans choix cesse de
    // bloquer le parcours, et qu'on rende le fil à Meta en fin de chaîne. Allumé en veille : non.
    // Sous l'offre (lot 6, B2a) : en Base, l'agent de Meta n'est jamais le répondeur.
    mbaActifPour: async (tenant) => leMbaRepond(await reglagesSousLOffre({ reglages: settingsStore, offres }, tenant)),
    /**
     * Le bloc « Envoyer au MBA » (RC6) : le contrôle du fil confie le contact à l'agent de Meta, avec son dernier
     * message s'il attend encore une réponse (`saisieSansReponse` : rien si le scénario a parlé après lui), ou le passe à l'équipe quand l'agent
     * est éteint. La frise et le journal des échecs nomment le scénario, comme pour une escalade
     * (`designation`, qui lit aussi le scénario système). Un contact qui n'a pas été confié laisse sa ligne dans le
     * journal des échecs de scénario : un bloc qui ne fait pas ce qu'il annonce doit se voir.
     */
    confierAuMbaParLeBloc: async (tenant, waId, workflowId) => {
      const designe = await workflowStore.designation(workflowId, tenant).catch(() => null);
      const nom = designationDuScenario(designe, workflowId);
      // Seulement un message du client resté SANS réponse : si le scénario a parlé après lui (« posez-nous votre
      // question »), rien n'est transmis et l'agent répond à la question suivante, qui lui arrive directement.
      const contenu = (await inboxStore.saisieSansReponse(tenant, waId).catch(() => null)) ?? '';
      const issue = await fil.envoyerAuMba(tenant, waId, { contenu, cause: automatique(`bloc « Envoyer au MBA », ${nom}`) });
      if (issue === 'confie') return;
      await echecsDeScenario.enregistrerEchecAvance({
        tenantId: tenant, waId, workflowId, runId: null, messageId: null, canal: null,
        erreur: issue === 'mba_eteint'
          ? 'bloc « Envoyer au MBA » : l’agent de Meta est éteint, la conversation est passée à l’équipe'
          : issue === 'hors_whatsapp'
          ? REFUS_MBA_HORS_WHATSAPP
          : 'bloc « Envoyer au MBA » : le contact n’a pas pu être confié à l’agent de Meta (contact désabonné ou bloqué, aucun numéro, ou refus de Meta), la conversation est passée à l’équipe',
      }).catch(() => {});
    },
    /**
     * Fin de parcours : le fil est rendu à l'agent de Meta à l'accusé de notre dernier envoi (envoyer prend le fil
     * chez Meta, un release émis juste après serait annulé), ou tout de suite si rien n'est en vol.
     */
    releaseToMba: fil.rendreApresParcours,
    transmettreHorsParcours,
    // L'agent de Meta n'est pas le répondeur : le message « à côté » va au répondeur du mode (agent IA, scénario, équipe),
    // par la remise et ses gardes (lot 5, RC6). Le dernier message nommé : son parcours naît en l'ayant reçu.
    confierAuRepondeur: (tenant, waId, messageId) => fil.remettreSiPersonneNeSuit(tenant, waId, '', { rouverte: false, messageDeclencheur: messageId }),
    // Décisions 34 et 35 : le clic qu'un parcours d'événement rend, ou le message reçu pendant son Attente, va à la voie de
    // son message si elle coexiste avec lui, avec son entrée réelle (réouverture, redélivrance).
    remettreLeClicHorsParcours: (tenant, waId, messageId, entree) => fil.remettreLeClicHorsParcours(tenant, waId, messageId, entree),
    // Contexte d'évaluation des conditions et des valeurs dynamiques. Contact introuvable -> null -> le
    // moteur prend la branche 'false'.
    evalContext: buildEvalContext,
    // Fenêtre de service 24 h, relue à la reprise d'un parcours endormi : elle court depuis le dernier message
    // du contact, on la lit au lieu de la déduire de la durée d'attente. Même calcul que l'inbox.
    isWindowOpen: async (tenant, waId) => (await inboxStore.getWindowOpenByWaIds(tenant, [waId])).get(waId) === true,
    getGraph: async (id, tenant) => (await workflowStore.getById(id, tenant))?.graph ?? null,
    // Pose l'étiquette sur le contact et la déclare dans le référentiel (une étiquette posée au runtime atterrit
    // dans Contenu > Bibliothèque > Étiquettes), SANS publier : la publication est `emitTagAdded`, que l'exécuteur
    // décide. Dit si l'étiquette était réellement nouvelle : sinon un scénario qui repasse sur le même bloc
    // relancerait une automation pour un non-événement.
    applyTag: async (tenant, waId, tag) => (await etiquettes.poser(tenant, waId, [tag], { publier: false })).nouvelles.length > 0,
    // 🔴 Publication « tag ajouté », séparée de `applyTag` et appelée seulement sur un démarrage unitaire : sur
    // une campagne, 5 000 destinataires enfileraient 5 000 événements (et autant d'envois facturés). Passe par
    // la file pour qu'un scénario qui pose son propre tag déclencheur ne boucle pas en synchrone.
    emitTagAdded: (tenant, waId, tag) => etiquettes.publierEnDiffere(tenant, waId, [tag]),
    // La règle d'arrêt d'un agent IA, dans la frise du panneau Détail (`sortie_agent`, migration 0209).
    noterSortieAgent: (tenant, waId, sortie) => inboxStore.noterSortieAgent(tenant, waId, sortie),
    /**
     * La cible d'un « Aller à » dans un autre scénario (RC5) : la même résolution que la cible `node` de `/v1/sends`
     * (`resolveNode`), sur les graphes PUBLIÉS des scénarios de CET espace (`PgWorkflowStore.list`, scopé, système
     * exclus). Un code d'un autre espace n'y est donc jamais trouvé.
     */
    resoudreBloc: async (tenant, code, depuisWorkflowId) => {
      // Le rayon de l'origine, relu par identifiant (tous rayons) : un saut ne traverse jamais un rayon.
      const origine = await workflowStore.getById(depuisWorkflowId, tenant);
      if (!origine) return null;
      const r = await resolveNode(tenant, code, workflowStore, origine.rayon);
      return r.ok ? r.value : null;
    },
    // Un saut qui n'a pas lieu et un envoi refusé en cours de parcours atterrissent dans le journal des échecs de scénario,
    // celui des avances qui échouent.
    journaliserEchec: (e) => echecsDeScenario.enregistrerEchecAvance({ ...e, canal: null }),
    // Un champ HubSpot du contact s'écrit D'ABORD dans HubSpot, la fiche ensuite (`avecRemonteeHubspot`).
    setField: ecrituresDeFiche.setField,
    // La pièce d'un bloc Question (spec du 2026-11-02) : le store entier, pour que `noter` garde son `this`. La mention
    // se date dans le fuseau de l'espace, le même que celui des conditions horaires.
    piecesQuestion,
    fuseau: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
    /**
     * `appelHttp` (plus bas) : joue un appel de la bibliothèque et rend ce qu'il faut ranger dans un champ.
     * Mêmes gardes que l'agent IA, parce que c'est le même code (`creerAppelConnecteur`). Les deux valeurs
     * système (dernière saisie, fuseau) sont câblées comme pour l'agent : sans elles, une requête partirait
     * avec `null` et `UTC`, des valeurs fausses mais plausibles.
     */
    // Fonction JS : le module porte les plafonds et ne lève jamais (une faute du client ressort en
    // `{ok: false}`, champ vidé). Le champ source donne son nom au paramètre, en plus de `valeur`, qui reste
    // valide pour les blocs existants.
    executerJs: (code, valeur, champSource) => executerFonctionJs(code, valeur, champSource ? { nomParametre: champSource } : {}),
    // Le bloc « Extraire du JSON » : les types des champs de l'espace, une lecture pour toutes les lignes du bloc.
    typesDesChamps: async (t) => Object.fromEntries((await champsDeLEspace.list(t)).map((f) => [f.key, f.type])),
    /** Les variables `{{champ}}` d'un message rapide ou d'une question : même table que le RCS et les modèles
     *  d'e-mail (`contactVars`). */
    varsFor: varsDuContact,
    appelHttp: creerAppelHttpScenario({
      sources: new PgSourceStore(pool),
      requetes: new PgRequeteStore(pool),
      /** Le journal, où le client voit qu'un connecteur a refusé l'appel d'un bloc de scénario. */
      journalAppels: new PgJournalAppels(pool),
      libelleRequete: async (t, id) => (await new PgRequeteStore(pool).parId(t, id))?.label ?? null,
      inbox: inboxStore,
      // Les champs fixes de la fiche (origine `fiche` : dernière analyse, identifiant externe...).
      fiche: contactStore,
      fuseau: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
      // Relue à chaque appel, pas portée par le contexte du parcours : le bloc peut suivre un bloc qui vient
      // d'écrire un champ.
      projectionContact: (t, waId) => contactStore.projectionPourTiers(t, waId),
      // Le type du champ cible décide de la lecture : un champ `json` reçoit la réponse entière.
      typeDuChamp,
      // 🔴 La pièce d'un bloc Question (spec du 2026-11-02) : SEUL ce câblage fabrique un lien vers le fichier. Le store
      // entier, pour que `liensPossibles` garde son `this` ; le lien vit sous l'API, comme celui de désinscription.
      pieces: piecesQuestion,
      secretPiece: config.AUTH_SECRET,
      baseApi: adresses.api,
    }),
    /**
     * L'écriture dans Google Sheets (plan 2026-12-04-integration-google-sheets.md) : l'offre et la Sheet de l'espace
     * vérifiées, les valeurs FIGÉES au passage (champs, dernier résumé, téléphone, nom de l'espace), le travail enfilé ; le
     * worker écrit (`src/google/travail-ecriture.ts`). Groupé par espace : un espace qui écrit beaucoup ne retient pas les autres.
     */
    ecrireDansSheets: creerEcritureSheetsScenario({
      aLaConsole: async (t) => (await deps.offres.offreDe(t)).droits.fonctions.has('console'),
      sheetChoisie: async (t, id) => (await new PgConnexionsGoogle(pool).sheet(t, id)) !== null,
      contact: async (t, waId) => {
        const etat = await contactStore.getContactStateByWaId(t, waId);
        return etat ? { telephone: etat.phone, champs: etat.fields } : null;
      },
      resume: async (t, waId) => (await contactStore.analyseEtResumeParWaId(t, waId))?.resume ?? null,
      nomEspace: async (t) => (await pool.query<{ name: string }>('select name from tenants where id = $1', [t])).rows[0]?.name ?? '',
      fuseau: async (t) => (await settingsStore.horairesEffectifs(t)).timezone,
      enfiler: async (travail) => { await deps.queue.enqueue(FILE_GOOGLE_SHEETS, travail, { groupId: travail.tenantId }); },
      journal: new PgJournalAppels(pool),
    }),
    // Retrait : même normalisation que l'ajout (`normaliserEtiquette`). Le référentiel n'est pas touché (retirer
    // une étiquette d'un contact ne la dé-déclare pas).
    removeTag: async (tenant, waId, tag) => {
      const clean = normaliserEtiquette(tag);
      if (clean === '') return;
      await contactStore.removeTagsByPhone(tenant, waId, [clean]);
    },
    clearField: ecrituresDeFiche.clearField,
    // Autorité `scenario` (elle lève un STOP, `LEVE_UN_STOP`), et source `scenario` : distingue un consentement posé
    // par un parcours de celui saisi à la main (`crm`) ou coché dans un Flow (`flow`).
    setOptIn: async (tenant, waId, value) => { await contactStore.setOptInByWaId(tenant, waId, value, 'scenario', 'scenario'); },
    /**
     * 🔴 La garde d'opt-out des envois d'un parcours (scénario, automation, outils d'agent qui passent par
     * `apply`) : sans elle, un contact qui a écrit STOP recevrait encore leurs messages. Elle lit aussi le blocage
     * (`machineSeTaitParWaId`) : un parcours en cours écrivait encore à un contact bloqué après son entrée. La réponse
     * d'un agent IA ne passe pas par ici (`envoyerTexteAgent`) : elle a sa propre garde dans `src/agent/run-turn.ts`,
     * branchée sur la même lecture depuis `src/worker.ts`.
     */
    estDesabonne: (tenant, waId) => contactStore.machineSeTaitParWaId(tenant, waId),
    /**
     * 🔴 La garde marketing d'un parcours d'automation ou de campagne à scénario (`PolitiqueDeLancement.marketing`, décision A du cadrage mm-hubspot
     * du 2026-11-02). La catégorie se lit sur le MÊME cache que l'envoi (`templateVarInfo`) : aucun appel à Meta de plus,
     * et la garde juge le modèle que `sendTemplate` enverra. Une lecture en échec rend `null` (illisible), que la garde
     * traite comme Marketing, avec sa propre raison. Sans compte WhatsApp relié, rien ne part de toute façon : `marketing`,
     * par la même prudence, rend le refus normal (sans accord) au lieu d'accuser un modèle (plan
     * `2026-12-16-modele-illisible-sa-raison.md`). L'accord : une lecture étroite d'`opt_in_status`, sur le store (méthode
     * jamais détachée).
     */
    categorieDuModele: async (tenant, nom, langue) => {
      try {
        if (!(await tenantWabaId(tenant))) return 'marketing';
        return (await templateVarInfo(tenant, nom, langue))?.category ?? null;
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`workflow: catégorie de « ${nom} » illisible, traitée comme Marketing par la garde:`, messageDe(err));
        return null;
      }
    },
    aAccordMarketing: (tenant, waId) => contactStore.aAccordMarketingParWaId(tenant, waId),
    // Le numéro délié et le Crédit WhatsApp à sec, vérifiés avant les effets d'un parcours qui enverra par WhatsApp
    // (cf. `runFrom`) : mêmes gardes que le point de passage des envois, sur le même numéro. DRY_RUN : rien ne part,
    // rien à refuser.
    verifierNumeroWhatsApp: async (tenant) => {
      if (dryRun) return;
      const pn = await numeroDeLEspace(tenant);
      if (pn) await metaFactory.verifierAvantEffets(tenant, pn);
    },
    // Mesure par bloc. L'exécuteur l'appelle en best-effort : une panne ici n'arrête jamais un parcours.
    recordNodeEvent: (e) => nodeEvents.record(e),
    // Le bloc qui a envoyé un message cité par un clic : un clic sur un ancien message se lit comme une réponse écrite.
    blocDuMessage: (tenant, wamid) => nodeEvents.blocDuMessage(tenant, wamid),
    // Lot 5 (décisions 4 et 15) : la boutique coupée, absente ou en pause, la ligne de l'événement éteinte, ou le panier qui
    // n'est plus ouvert (une commande est née de lui) : le parcours d'événement se clôt. Un parcours ordinaire ne la lit pas.
    // Lot 6b : une origine HubSpot relit sa ligne (éteinte, supprimée : le parcours se clôt). WooCommerce (lot 2) : sa
    // boutique (débranchée, rebranchée ailleurs) et sa ligne. 🔴 Chaque source a SA branche : la règle de Shopify tient
    // toute origine qu'elle ne connaît pas pour voulue, donc un parcours WooCommerce y survivrait à sa ligne éteinte.
    parcoursEncoreVoulu: (tenant, run) =>
      run.evenement === null ? Promise.resolve(true)
        : run.evenement.origine.startsWith(prefixeHubspot()) ? parcoursHubspotEncoreVoulu(lignesHubspotPourParcours, tenant, run.evenement.origine)
          : run.evenement.origine.startsWith('woocommerce:') ? parcoursWooEncoreVoulu(wooPourParcours, tenant, run.evenement.origine)
            : parcoursShopifyEncoreVoulu(shopifyPourParcours, tenant, run.evenement.origine),
    // Modèle, message rapide, question et formulaire : `src/workflow/envois-bloc.ts` et `src/chat-site/envois.ts`, étalés tels
    // quels. Leur contrat est tenu par le type de retour (`EnvoisDeBloc`) ; une clé réécrite APRÈS cet étalement le
    // remplacerait sans erreur de compilation, seuls les tests du vrai câblage le voient.
    ...envois,
    // Node « Envoi de mail » : `apply` enveloppe cet appel d'un try/catch best-effort, rien ici ne doit faire
    // échouer le parcours.
    sendEmail,
  });

  /**
   * L'envoi d'un message d'agent : un texte, rien de plus. Il vit ici, où les autres envois sont construits, pour
   * hériter de trois choses : `dryRun` (sinon envoi réel depuis un poste de test), 🔴 le token par tenant (sinon envoi
   * sous la marque d'un autre client), et la journalisation dans le fil (sinon l'opérateur qui reprend la
   * main ne voit pas ce que l'agent a dit). Rend une chaîne non vide en cas de refus (`SendRefusal`) : le
   * tour sort alors par la branche d'échec.
   */
  const envoyerTexteAgent = async (tenant: string, waId: string, texte: string): Promise<string | void> => {
    if (dryRun) return; // DRY_RUN : aucun appel Meta
    // Un visiteur du site, quelle que soit la filière de l'espace : ni numéro ni application, le message s'écrit dans son fil.
    if (estAdresseDeVisiteur(waId)) { await ecrireAuVisiteur(tenant, waId, { texte }, 'ia'); return; }
    let messageId: string;
    // La filière application : par le service de connexions, sans numéro de Meta.
    if ((await application.filiere(tenant)) === 'application') {
      const r = await application.envoyer(tenant, waId, texte);
      if (!r.ok) return `réponse non envoyée par l'application WhatsApp Business (${r.raison})`;
      messageId = r.messageId;
    } else {
      const client = await clientWhatsApp(tenant, 'agent', `réponse non envoyée à ${waId}`);
      if (typeof client === 'string') return client;
      messageId = (await client.sendText(waId, texte)).messageId;
    }
    try { await inboxStore.recordOutboundByWaId(tenant, waId, { body: texte, messageId, type: 'text', origine: 'ia' }); } catch { /* best-effort */ }
  };

  /**
   * Poser une étiquette depuis un agent (IA ou de Meta) : le geste du module, qui PUBLIE. Un tour d'agent est un
   * démarrage unitaire (une session, un contact), et l'outil promet de pouvoir « déclencher une automation ».
   */
  const poserTagDepuisAgent = async (tenant: string, waId: string, tag: string): Promise<void> => {
    await etiquettes.poser(tenant, waId, [tag], { publier: true });
  };

  /**
   * Les lancements de scénario (`src/workflow/lancements.ts`), construits ICI sur l'exécuteur ci-dessus : l'API
   * (Inbox, relais de l'agent de Meta) et le worker (automations, lien de test, campagnes) reçoivent le même, et
   * aucun câblage ne pose plus de réglage de démarrage. Tenu par `tests/workflow-lancements.test.ts`, qui monte ce
   * câblage.
   */
  const lancements = creerLancements({ executor: workflowExecutor, scenarios: workflowStore, contacts: contactStore, offres });

  // `ecrituresDeFiche` : le rangement d'un formulaire par le bloc qui l'a envoyé écrit comme l'exécuteur, HubSpot compris.
  return { executor: workflowExecutor, reveilCourt, lancements, runStore, templateVarInfo, prepareCarouselMedia, prepareHeaderMedia, prepareFichierDuBloc, preparerDocumentDuContact, buildEvalContext, rcsStack, agentSessions, envoyerTexteAgent, poserTagDepuisAgent, etiquettes, ecrituresDeFiche };
}
