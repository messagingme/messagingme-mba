import { champDEntete, enteteParDestinataire } from '../documents/entete';
import type { WorkflowExecutorDeps } from './executor';
import { LimiteOffreError } from '../offres/refus';
import { problemeLienBouton, type LienAEnvoyer } from './engine';
import { estLienCalendly } from '../calendly/marque';
import { TEXTE_MAX_AVEC_FICHIER_OU_BOUTON } from '../../web/lib/partage/message-rapide';
import { buildWorkflowTemplateComponents, sourcesDuBloc } from './template-send';
import type { MetaClient, EnTeteMedia } from '../meta/client';
import type { FichierPrepare } from '../meta/template-media';
import { messagingTarget, type SendResult, type TemplateSpec } from '../meta/types';
import { carouselSendBlocker, headerMediaSendBlocker } from '../meta/template-components';
import { FLOW_ENTRY_SCREEN } from '../meta/flow-json';
import type { OutboundCarouselCard } from '../meta/template-components';
import type { TemplateSummary } from '../meta/templates';
import type { PgTrackedLinkStore } from '../links/tracked-links.pg';
import type { PgTemplateHintStore } from '../crm/template-hints.pg';
import type { PgContactStore } from '../crm/contact-store.pg';
import { renderText } from '../crm/render';
import { affichageDansLaLangue, contenuDuModeleEnvoye } from '../inbox/contenu-modele';
import { logTemplateSent, type OutboundLogger } from '../inbox/outbound-log';
// La même décision que sur le chemin des campagnes et de l'Inbox : un template tracé exige ses composants de
// bouton, quel que soit le chemin d'envoi. On importe la règle plutôt que d'en écrire une seconde.
import { suffixesPourUnEnvoi } from '../links/suffixes-envoi';
import { messageDe } from '../lib/erreur';
import { neSansMeta } from '../../web/lib/partage/formulaire-chez-meta';
import { jetonDeFormulaire } from '../../web/lib/partage/rangement-formulaire';

/**
 * Les quatre envois WhatsApp d'un bloc de scénario : modèle (`sendTemplate`), message rapide
 * (`sendQuickMessage`), question (`sendQuestion`) et formulaire (`sendFlow`). Ce sont les dépendances que
 * `WorkflowExecutor.apply` appelle, après sa garde d'opt-out, pour faire partir un message.
 *
 * Construit une fois par processus par le câblage (`src/workflow/wiring.ts`), qui lui passe ce qu'il partage
 * avec d'autres chemins : le client Meta de l'espace (la réponse d'un agent IA l'emprunte aussi) et la lecture
 * des templates en cache (les campagnes et l'API publique la lisent aussi). Exécuté contre un faux client Meta
 * par `tests/workflow-envois-bloc.test.ts`.
 *
 * Chaque envoi ne rend rien en DRY_RUN, une chaîne portant la raison quand rien n'est parti (`SendRefusal`), et
 * l'identifiant du message sinon. Le journal dans le fil est best-effort : il ne fait jamais échouer un envoi
 * que Meta a accepté.
 */
export type EnvoisDeBloc = Pick<WorkflowExecutorDeps, 'sendTemplate' | 'sendQuickMessage' | 'sendQuestion' | 'sendFlow' | 'signalerSaisie'>;

/** Ce que le destinataire d'un template lit : le chat du site l'affiche lui-même, là où Meta le garde pour WhatsApp. */
export type AffichageDuModele = Pick<TemplateSummary, 'body' | 'headerText' | 'footer' | 'buttons' | 'boutonsNonRelus' | 'carousel'>;

/**
 * Ce que la lecture d'un template chez Meta rend (`templateVarInfo`, mise en cache dans le câblage et partagée
 * avec les campagnes et l'API publique).
 */
export type TplInfo = {
  count: number;
  /**
   * Statut Meta et langue du template trouvé. L'API publique refuse un template non approuvé, et la langue
   * dit si la lecture est retombée sur le nom seul (`verdictModele`). Seule l'API publique les lit.
   */
  statut: string;
  langue: string;
  carousel?: { cards: OutboundCarouselCard[] };
  headerFormat?: 'IMAGE' | 'VIDEO' | 'DOCUMENT';
  headerMediaUrl?: string;
  /**
   * La catégorie Meta, en minuscules (Meta rend 'MARKETING'/'UTILITY', la base stocke en minuscules : on
   * aligne ici plutôt que dans chaque lecteur). Sans elle, un template envoyé par un scénario n'aurait pas de
   * coût calculable. `tplClient.list` la demande déjà dans ses `fields`.
   */
  category?: string;
  /**
   * Pourquoi aucun envoi de ce template ne peut partir (`raisonNonEnvoyable`), `null` s'il le peut. Seule
   * l'API publique et le chat du site le lisent : le worker juge ses propres visuels à l'envoi.
   */
  nonEnvoyable: string | null;
  /** Le texte du modèle : ce que le chat du site affiche, et ce que le fil garde d'un envoi WhatsApp (`contenuDuModeleEnvoye`). */
  affichage?: AffichageDuModele;
};

/** Le nom sous lequel un PDF arrive chez le contact : le sien, avec l'extension que WhatsApp lit pour l'icône. */
export function nomDuDocument(nom: string | null): string {
  const n = (nom ?? '').trim() || 'document';
  return /\.pdf$/i.test(n) ? n : `${n}.pdf`;
}

/**
 * Le PDF que porte un destinataire de campagne (`campaign_recipients.document_code`), prêt pour l'en-tête : une adresse, celle
 * d'un PDF choisi dans le premier bloc d'une automation (`OptionsEnvoiPublic.documentDuBloc`), se prépare comme le fichier
 * d'un bloc ; tout le reste est le code d'un document recopié pour CE numéro. 🔴 Pour le moteur de campagne seulement : une
 * adresse lue sur la fiche par un bloc de scénario est propre au contact, elle passe par `recopierDocument`. null = non préparé,
 * rien ne part.
 */
export function documentDuDestinataire(
  deps: Pick<DepsEnvoisDeBloc, 'prepareFichierDuBloc' | 'preparerDocumentDuContact'>,
): DepsEnvoisDeBloc['preparerDocumentDuContact'] {
  return async (tenant, waId, code) => {
    if (!/^https?:/i.test(code)) return deps.preparerDocumentDuContact(tenant, waId, code);
    const pdf = await deps.prepareFichierDuBloc(tenant, code);
    return pdf?.type === 'document' ? { mediaId: pdf.mediaId, nom: nomDuDocument(pdf.nom) } : null;
  };
}

/** Les méthodes du client Meta que ces envois appellent, et elles seules. */
export type ClientDesEnvois = Pick<MetaClient, 'sendTemplate' | 'sendMarketing' | 'sendCtaUrl' | 'sendInteractive' | 'sendMedia' | 'sendText' | 'sendList' | 'sendFlowMessage' | 'signalerSaisie'>;

/** Ce dont les envois ont besoin, tout requis : un oubli ne compile pas. */
export interface DepsEnvoisDeBloc {
  /** DRY_RUN : aucun appel Meta. À passer explicitement : l'oublier ferait envoyer pour de vrai. */
  dryRun: boolean;
  /**
   * Le client Meta de l'espace pour un envoi WhatsApp, ou le refus (une chaîne, comme tout `SendRefusal`)
   * quand aucun numéro n'est rattaché. `dryRun` reste chez l'appelant : certains envois refusent un bloc vide
   * avant de chercher le numéro.
   */
  clientWhatsApp(tenant: string, qui: string, quoiNonEnvoye: string): Promise<ClientDesEnvois | string>;
  /**
   * La lecture du template chez Meta (`null` = introuvable ou espace sans WABA), en cache court. `frais` saute le cache
   * et le rafraîchit : la garde de statut relit ainsi un template que le cache dit encore en validation.
   */
  templateVarInfo(tenant: string, name: string, language: string, opts?: { frais?: boolean }): Promise<TplInfo | null>;
  /** Les visuels d'un template re-téléversés sur le numéro d'envoi (`meta/template-media.ts`). */
  prepareCarouselMedia(tenant: string, cards: OutboundCarouselCard[]): Promise<OutboundCarouselCard[]>;
  prepareHeaderMedia(tenant: string, mediaUrl: string): Promise<string | null>;
  /**
   * Le fichier du bloc « message rapide » (image, vidéo ou PDF), ou le PDF d'en-tête choisi dans un bloc « Envoi template »,
   * prêt pour l'envoi (`prepareFichier`, `meta/template-media.ts`) :
   * une adresse de la médiathèque se lit par (espace, code), sans HTTP. null = non préparé, le bloc refuse.
   */
  prepareFichierDuBloc(tenant: string, url: string): Promise<FichierPrepare | null>;
  /**
   * Le PDF propre au contact (code `doc_…` lu sur sa fiche) déposé chez Meta pour l'en-tête d'un modèle (plan du
   * 2026-11-12, lot B2) : seulement un document de CET espace et de CE numéro. null = introuvable, effacé ou non déposé.
   */
  preparerDocumentDuContact(tenant: string, waId: string, code: string): Promise<{ mediaId: string; nom: string } | null>;
  /**
   * L'ADRESSE d'un PDF lue sur la fiche (la médiathèque de l'espace, ou une adresse publique), recopiée pour CE contact par la
   * recopie de l'API (`recopierDocumentDonne`, 5 Mo au plus) : le code que `preparerDocumentDuContact` lit ensuite, ou le motif.
   */
  recopierDocument(tenant: string, waId: string, url: string): Promise<{ code: string } | { refus: string }>;
  /** Les liens tracés d'un template, et le jeton public du contact écrit dans leur suffixe. */
  trackedLinks: Pick<PgTrackedLinkStore, 'listByTemplates' | 'jetonPourE164'>;
  /** Les indications « variable {{n}} -> champ » d'un template. */
  hintStore: Pick<PgTemplateHintStore, 'get'>;
  /** La fiche du contact, pour résoudre les variables d'un template par ses indications. */
  contactStore: Pick<PgContactStore, 'getResolvableByPhone'>;
  /** Les variables `{{champ}}` d'un contact désigné par son wa_id (`contactVars`). */
  varsDuContact(tenant: string, waId: string): Promise<Record<string, string | null>>;
  /** Le fil de conversation, où chaque envoi parti est journalisé avec l'origine `scenario`. */
  inboxStore: OutboundLogger;
  /**
   * L'écran d'ouverture d'un formulaire (`MetaFlowClient.ecranDEntree`), en cache au câblage. Lève quand il est
   * illisible : l'envoi retombe alors sur `FORM`, l'écran de nos flows.
   */
  ecranDEntree(tenant: string, flowId: string): Promise<string>;
  /** Un formulaire né sans WhatsApp, tel que Meta le connaît ; ou pourquoi il ne peut pas partir (`chezMetaOuRefus`). Demandé pour ceux-là seulement. */
  formulaireChezMeta(tenant: string, flowId: string): Promise<{ id: string } | { refus: string }>;
  /**
   * L'adresse du bouton de lien d'un message rapide, marquée pour l'intégration Calendly (`src/calendly/marque.ts`) :
   * l'identifiant de la fiche du contact en `utm_content` quand l'espace a branché Calendly ; toute autre adresse telle
   * quelle. Requise : c'est le chemin des boutons de lien des scénarios ; l'API publique et Claude passent par
   * `envoyerMessage` (`marquerCorpsDeMessage`). L'inventaire : `tests/calendly-marque-chemins.test.ts`.
   */
  marquerLienDeBouton(tenant: string, waId: string, url: string): Promise<string>;
  /**
   * L'adresse du bouton de lien d'un message rapide passée par notre redirection de suivi (`/r/<code>/<jeton>`), pour
   * que Mes tableaux compte ses clics : même code que la même adresse en RCS (`TraceurLiensRcs.tracerAdresse`). Rend
   * l'adresse telle quelle quand elle ne se trace pas ou que le traçage échoue. N'est appelée que pour une adresse
   * saisie SANS variable, et jamais pour une page Calendly, qui garde la marque de sa fiche.
   */
  tracerLienDeBouton(tenant: string, waId: string, url: string): Promise<string>;
}

/**
 * L'envoi d'un modèle, ou le refus de la limite des modèles du mois (lot 6) : la fabrique lève `LimiteOffreError` avant
 * tout appel à Meta, et le bloc s'arrête alors avant effet, avec la raison, comme pour un template introuvable. Toute
 * autre erreur remonte telle quelle.
 */
async function modeleOuLimite<T>(name: string, waId: string, envoyer: () => Promise<T>): Promise<T | string> {
  try {
    return await envoyer();
  } catch (err) {
    if (!(err instanceof LimiteOffreError)) throw err;
    // eslint-disable-next-line no-console
    console.error(`workflow sendTemplate: « ${name} » non envoyé à ${waId} : ${err.message}`);
    return `template « ${name} » : ${err.message}`;
  }
}

/**
 * Un modèle dont la catégorie lue chez Meta est marketing part par `sendMarketing` : c'est lui qui prend la Marketing
 * Messages API quand `META_MM_LITE` est allumé (plan du 2026-10-14), comme le marketing d'une campagne. Catégorie
 * absente ou autre : `sendTemplate`, toujours sur `/messages`, que la MM API refuserait (134100).
 */
function envoyerModele(client: ClientDesEnvois, waId: string, spec: TemplateSpec, categorie: string | undefined): Promise<SendResult> {
  return categorie === 'marketing'
    ? client.sendMarketing({ ...messagingTarget(waId), template: spec })
    : client.sendTemplate(waId, spec);
}

/**
 * Ce qu'un statut de Meta dit d'un template qui ne peut pas partir, ou null s'il peut partir. Comparé sans casse : la
 * lecture d'un compte 360dialog le met déjà en majuscules, mais une casse imprévue ne doit jamais bloquer un envoi
 * approuvé. Un statut ABSENT ne bloque pas non plus : on ne sait rien, Meta tranche, comme avant la garde.
 */
function statutQuiBloque(statut: string | undefined): string | null {
  const s = (statut ?? '').trim().toUpperCase();
  if (s === 'APPROVED' || s === '') return null;
  if (s === 'PENDING' || s === 'IN_APPEAL') return 'en validation chez Meta : il partira une fois approuvé';
  if (s === 'REJECTED') return 'refusé par Meta : choisissez ou écrivez-en un autre dans le bloc';
  if (s === 'PAUSED') return 'mis en pause par Meta (qualité)';
  if (s === 'DISABLED') return 'désactivé par Meta';
  return `non envoyable chez Meta (statut ${s})`;
}

export function creerEnvoisDeBloc(deps: DepsEnvoisDeBloc): EnvoisDeBloc {
  const { dryRun, clientWhatsApp, templateVarInfo, prepareCarouselMedia, prepareHeaderMedia, prepareFichierDuBloc, trackedLinks, hintStore, contactStore, varsDuContact, inboxStore, ecranDEntree } = deps;

  /**
   * Visuels d'un template prêts pour l'envoi (cartes de carousel et en-tête média), ou la raison du refus.
   * Les deux branches de `sendTemplate` (variables déjà résolues, ou résolution par hints) passent par ici
   * pour se comporter à l'identique. `info` null (lecture en échec) -> ni visuel ni refus : un template sans
   * visuel n'est jamais bloqué par une panne de lecture.
   */
  type VisuelsEnvoi = { carousel?: { cards: OutboundCarouselCard[] }; headerMediaId?: string; headerFormat?: 'IMAGE' | 'VIDEO' | 'DOCUMENT'; headerFilename?: string };
  /**
   * L'en-tête DOCUMENT tiré de la fiche (lot B2) : null quand le modèle n'en a pas (son fichier part, comme avant), sinon
   * le document de CE contact, ou le refus. Le champ porte le code d'une copie, ou l'adresse d'un PDF (plan du 2026-12-25). 🔴 Jamais le fichier d'exemple du modèle à la place : un devis témoin
   * partirait au client. Un modèle marqué « document par destinataire » par l'API publique (plan du 2026-12-18) est
   * REFUSÉ ici : son document vient de l'appel de l'API, la fiche n'en a pas à lui donner.
   */
  const enteteDeLaFiche = async (tenant: string, waId: string, name: string, language: string, info: TplInfo | null): Promise<{ refus: string } | VisuelsEnvoi | null> => {
    if (info?.headerFormat !== 'DOCUMENT' || info.carousel) return null;
    const indices = await hintStore.get(tenant, name, language);
    const champ = champDEntete(indices);
    if (champ === null) {
      return enteteParDestinataire(indices)
        ? { refus: 'ce modèle attend un document propre à chaque destinataire, donné par l’API (recipients[0].document) : un scénario n’en a pas à lui donner' }
        : null;
    }
    const fiche = await contactStore.getResolvableByPhone(tenant, waId);
    const valeur = fiche?.fields?.[champ];
    if (typeof valeur !== 'string' || valeur.trim() === '') return { refus: `ce contact n'a pas de document pour l'en-tête (champ « ${champ} »)` };
    // Une adresse se recopie à l'envoi, jamais par le cache des fichiers d'un bloc : un devis refait sous la même adresse
    // repartirait dans son ancienne version pendant sept jours. Le reste est le code d'une copie (HubSpot).
    const copie = /^https?:/i.test(valeur.trim()) ? await deps.recopierDocument(tenant, waId, valeur.trim()) : { code: valeur };
    if ('refus' in copie) return { refus: `le document de ce contact (champ « ${champ} ») n’a pas pu être lu : ${copie.refus}` };
    const doc = await deps.preparerDocumentDuContact(tenant, waId, copie.code);
    if (doc === null) return { refus: `le document de ce contact (champ « ${champ} ») est introuvable ou effacé` };
    return { headerMediaId: doc.mediaId, headerFormat: 'DOCUMENT', headerFilename: doc.nom };
  };
  /**
   * L'en-tête DOCUMENT choisi dans le bloc (`documentUrl`, une adresse de la médiathèque) : null quand le bloc n'en a pas
   * ou que le modèle n'a pas d'en-tête Document (son fichier part, comme avant), sinon ce PDF, ou le refus. Meta ne se
   * sert du fichier d'exemple que pour valider le modèle : à l'envoi, le document est un paramètre. 🔴 Jamais le fichier
   * d'exemple à la place d'un PDF choisi qui n'a pas pu être préparé : le client en a choisi un autre.
   */
  const enteteDuBloc = async (tenant: string, info: TplInfo | null, documentDuBloc: string | undefined): Promise<{ refus: string } | VisuelsEnvoi | null> => {
    const url = (documentDuBloc ?? '').trim();
    if (url === '' || info?.headerFormat !== 'DOCUMENT' || info.carousel) return null;
    const prepare = await prepareFichierDuBloc(tenant, url);
    if (prepare === null) return { refus: 'le PDF choisi dans le bloc n’a pas pu être préparé pour l’envoi (introuvable dans la médiathèque, ou illisible)' };
    if (prepare.type !== 'document') return { refus: 'le fichier choisi dans le bloc n’est pas un PDF : l’en-tête de ce template attend un document' };
    return { headerMediaId: prepare.mediaId, headerFormat: 'DOCUMENT', headerFilename: nomDuDocument(prepare.nom) };
  };
  /**
   * Ordre de l'en-tête Document : le PDF de la fiche (ou le refus d'un modèle marqué par l'API) prime, parce que le
   * modèle dit alors que chaque destinataire a le sien ; puis le PDF du bloc ; puis le fichier du modèle.
   */
  const visuelsPourEnvoi = async (tenant: string, waId: string, name: string, language: string, info: TplInfo | null, documentDuBloc: string | undefined): Promise<{ refus: string } | VisuelsEnvoi> => {
    const deLaFiche = await enteteDeLaFiche(tenant, waId, name, language, info);
    if (deLaFiche !== null) return deLaFiche;
    const duBloc = await enteteDuBloc(tenant, info, documentDuBloc);
    if (duBloc !== null) return duBloc;
    const carousel = info?.carousel ? { cards: await prepareCarouselMedia(tenant, info.carousel.cards) } : undefined;
    const refusCarousel = carousel ? carouselSendBlocker(carousel.cards) : null;
    if (refusCarousel !== null) return { refus: refusCarousel };
    // Un carousel porte ses visuels par carte : pas d'en-tête top-level à préparer ni à exiger.
    if (carousel) return { carousel };
    const headerMediaId = info?.headerMediaUrl ? await prepareHeaderMedia(tenant, info.headerMediaUrl) : null;
    const refusHeader = headerMediaSendBlocker(info?.headerFormat, headerMediaId ?? undefined);
    if (refusHeader !== null) return { refus: refusHeader };
    return headerMediaId ? { headerMediaId, ...(info?.headerFormat ? { headerFormat: info.headerFormat } : {}) } : {};
  };

  /**
   * L'adresse que porte le bouton de lien d'un message rapide, une fois la marque Calendly posée (`marquee`). Seule une
   * adresse restée telle quelle passe par notre redirection de suivi. Une page Calendly n'est jamais tracée : la marque
   * ferait une adresse par contact, et la page la garde au prix de la mesure. Une adresse remplie par une variable non
   * plus (`sansVariable`, redirecteur ouvert). Un traçage qui lève laisse l'adresse d'origine.
   */
  const adresseSuivie = async (tenant: string, waId: string, lien: LienAEnvoyer, marquee: string): Promise<string> => {
    if (marquee !== lien.url || lien.sansVariable !== true || estLienCalendly(lien.url.trim())) return marquee;
    try {
      return await deps.tracerLienDeBouton(tenant, waId, lien.url);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`workflow sendQuickMessage: lien non tracé pour ${waId}:`, messageDe(err));
      return lien.url;
    }
  };

  return {
    sendTemplate: async (tenant, waId, name, language, buttons, explicitParams, sources, variables, documentDuBloc) => {
      if (dryRun) return; // DRY_RUN : aucun appel Meta
      const client = await clientWhatsApp(tenant, 'workflow sendTemplate', `template « ${name} » non envoyé`);
      if (typeof client === 'string') return client;

      /**
       * Attribution des clics. Un scénario envoie les mêmes templates qu'une campagne directe : un bouton soumis
       * à Meta sous la forme `/r/<code>/{{1}}` exige ce `{{1}}` à chaque envoi, sinon Meta refuse tout le
       * message en 131008.
       */
      const suffixes = await (async (): Promise<{ suffixesBoutons?: Record<number, string> }> => {
        try {
          return await suffixesPourUnEnvoi(trackedLinks, tenant, name, waId);
        } catch (err) {
          // Illisible : on ne sait pas si ce template porte des variables de bouton. On part sans, et on le dit,
          // sinon un 131008 resterait inexpliqué.
          // eslint-disable-next-line no-console
          console.error(`workflow sendTemplate: liens tracés de « ${name} » illisibles:`, messageDe(err));
          return {};
        }
      })();

      // Campagne workflow : les variables du 1er template sont déjà résolues par contact (paramMapping, via
      // buildRecipients), utilisées sans relire le corps live ni les hints. `explicitParams` défini (même `[]`)
      // -> ce chemin ; `undefined` = envoi via `advance` -> hints stockés ci-dessous. Une valeur vide fait sauter
      // l'envoi (jamais `text:''`).
      if (explicitParams !== undefined) {
        // Visuels (cartes de carousel et en-tête média) : Meta les exige à chaque envoi. Lecture best-effort :
        // illisible -> on part sans, un template sans visuel n'est pas affecté. Même traitement que la branche hints.
        let luCampagne: TplInfo | null = null;
        try {
          luCampagne = await templateVarInfo(tenant, name, language);
        } catch { /* best-effort */ }
        const visuels = await visuelsPourEnvoi(tenant, waId, name, language, luCampagne, documentDuBloc);
        if ('refus' in visuels) {
          // eslint-disable-next-line no-console
          console.error(`workflow sendTemplate: « ${name} » non envoyé à ${waId} : ${visuels.refus}`);
          return `template « ${name} » : ${visuels.refus}`;
        }
        const { components, missing } = buildWorkflowTemplateComponents({ hints: [], varCount: explicitParams.length, contact: {}, buttons, explicitParams, flowToken: `${waId}-${Date.now()}`, ...visuels, ...suffixes });
        if (missing.length > 0) {
          // eslint-disable-next-line no-console
          console.error(`workflow sendTemplate: « ${name} » non envoyé à ${waId} : variable(s) manquante(s) position(s) ${missing.join(',')}`);
          return `template « ${name} » : valeur manquante pour la ou les variables ${missing.map((p) => `{{${p}}}`).join(', ')}`;
        }
        const res = await modeleOuLimite(name, waId, () => envoyerModele(client, waId, { name, language, ...(components.length > 0 ? { components } : {}) }, luCampagne?.category));
        if (typeof res === 'string') return res;
        // 🔴 La catégorie vient de `luCampagne`, la lecture de cette branche : les deux branches doivent journaliser
        // la même chose. `luCampagne` null -> pas de catégorie, jamais une catégorie inventée, qui se facturerait au
        // mauvais tarif.
        await logTemplateSent(inboxStore, tenant, waId, name, res.messageId, {
          templateCategory: luCampagne?.category ?? null, contenu: contenuDuModeleEnvoye(affichageDansLaLangue(luCampagne, language), components),
        });
        // Remonté pour la mesure par bloc : c'est cet identifiant qui permettra à un accusé de lecture de
        // retrouver le bloc qui a envoyé ce message.
        return { messageId: res.messageId };
      }

      // Variables du corps résolues avec les attributs du contact (template_param_hints -> champ, ex.
      // {{1}}=prenom). On ne devine pas : variables indéterminables ou valeur manquante -> pas d'envoi (évite
      // 132000 et 132012).
      let info: TplInfo | null = null;
      try {
        info = await templateVarInfo(tenant, name, language);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`workflow sendTemplate: variables de « ${name} » indéterminables:`, messageDe(err));
      }
      if (info === null) {
        // eslint-disable-next-line no-console
        console.error(`workflow sendTemplate: variables de « ${name} » indéterminables (WABA/template/réseau) -> non envoyé à ${waId}`);
        return `template « ${name} » introuvable chez Meta (nom, langue, ou WhatsApp momentanément injoignable)`;
      }
      /**
       * 🔴 UN TEMPLATE NON APPROUVÉ NE PART PAS CHEZ META (menu « Scénario », lot 3, décision 27) : un refus nommé au lieu
       * d'une erreur de Meta inexpliquée. Relu HORS du cache de cinq minutes avant de refuser, sinon un template tout juste
       * approuvé serait refusé jusqu'à cinq minutes ; une relecture qui échoue garde la première lecture. Sur la langue du
       * bloc seulement : un repli sur le nom seul (`templateVarInfo`) laisse Meta trancher, comme avant.
       */
      if (info.langue === language && statutQuiBloque(info.statut) !== null) {
        info = (await templateVarInfo(tenant, name, language, { frais: true }).catch(() => null)) ?? info;
        const bloque = info.langue === language ? statutQuiBloque(info.statut) : null;
        if (bloque !== null) {
          // eslint-disable-next-line no-console
          console.error(`workflow sendTemplate: « ${name} » non envoyé à ${waId} : ${bloque}`);
          return `template « ${name} » ${bloque}`;
        }
      }
      let hints: Awaited<ReturnType<typeof hintStore.get>> = [];
      let contact = null as Awaited<ReturnType<typeof contactStore.getResolvableByPhone>>;
      if (info.count > 0) {
        [hints, contact] = await Promise.all([
          hintStore.get(tenant, name, language),
          contactStore.getResolvableByPhone(tenant, waId),
        ]);
        // Le champ choisi dans le bloc prime sur celui du template, position par position.
        hints = sourcesDuBloc(hints, sources);
      }
      // Payload contrôlé sur chaque bouton quick-reply (`btn:<index>`) : au tap, il sélectionne la branche.
      // Carousel non envoyable (carte sans image, variable de carte) : on ne laisse pas partir un payload que Meta
      // rejettera.
      const visuels = await visuelsPourEnvoi(tenant, waId, name, language, info, documentDuBloc);
      if ('refus' in visuels) {
        // eslint-disable-next-line no-console
        console.error(`workflow sendTemplate: « ${name} » non envoyé à ${waId} : ${visuels.refus}`);
        return `template « ${name} » : ${visuels.refus}`;
      }
      const { components, missing } = buildWorkflowTemplateComponents({
        hints, varCount: info.count, contact: contact ?? {}, buttons, flowToken: `${waId}-${Date.now()}`, now: new Date(),
        ...(variables ? { variables } : {}),
        ...visuels,
        ...suffixes,
      });
      if (missing.length > 0) {
        // eslint-disable-next-line no-console
        console.error(`workflow sendTemplate: « ${name} » non envoyé à ${waId} : variable(s) manquante(s) position(s) ${missing.join(',')}`);
        // Une source `variable` qui manque se nomme (lot 4) : c'est une donnée de l'événement, pas un champ de la fiche.
        const duParcours = missing.flatMap((p) => { const h = hints.find((x) => x.position === p); return h?.source.type === 'variable' ? [h.source.key] : []; });
        if (duParcours.length > 0) return `template « ${name} » : la variable du parcours ${duParcours.map((k) => `« ${k} »`).join(', ')} manque`;
        return `template « ${name} » : ce contact n'a pas de valeur pour la ou les variables ${missing.map((p) => `{{${p}}}`).join(', ')}`;
      }
      const res = await modeleOuLimite(name, waId, () => envoyerModele(client, waId, { name, language, ...(components.length > 0 ? { components } : {}) }, info.category));
      if (typeof res === 'string') return res;
      // Journalise le template dans le fil (best-effort), avec sa catégorie lue dans `info` : sans elle, l'envoi
      // compterait en volume mais pas dans le coût.
      await logTemplateSent(inboxStore, tenant, waId, name, res.messageId, {
        templateCategory: info.category ?? null, contenu: contenuDuModeleEnvoye(affichageDansLaLangue(info, language), components),
      });
      return { messageId: res.messageId };
    },
    // « En train d'écrire… » d'une pause en secondes, sur le message reçu du contact. Best-effort : l'indicateur est un
    // agrément, un espace sans numéro ou un refus de Meta ne doit jamais arrêter le parcours.
    signalerSaisie: async (tenant, messageId) => {
      if (dryRun) return; // DRY_RUN : aucun appel Meta
      const client = await clientWhatsApp(tenant, 'workflow signalerSaisie', `« en train d'écrire » non affiché sur ${messageId}`);
      if (typeof client === 'string') return;
      try {
        await client.signalerSaisie(messageId);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`workflow signalerSaisie: « en train d'écrire » refusé sur ${messageId} : ${messageDe(err)}`);
      }
    },
    // Message rapide (node quick_message), hors template, toujours en fenêtre 24 h : `advance` (le contact
    // vient de répondre) ou un démarrage dont la garde de fenêtre est levée (`fenetreLevee`, `workflow/lancements.ts`).
    sendQuickMessage: async (tenant, waId, body, buttons, mediaUrl, lien) => {
      if (dryRun) return; // DRY_RUN : aucun appel Meta
      if (body.trim() === '') return 'le bloc « message rapide » n\'a pas de texte';
      // Bouton de lien incomplet -> refus, jamais un message nu alors que le client a coché la case. La règle
      // vit dans le moteur (`problemeLienBouton`), et l'écran la répète à la saisie.
      const problemeLien = lien ? problemeLienBouton(lien) : null;
      if (problemeLien) return problemeLien;
      const url = mediaUrl ? mediaUrl.trim() : '';
      const utilisables = buttons.some((b) => b.text.trim() !== '');
      // Meta borne à 1 024 caractères la légende d'un fichier ET le corps d'un message interactif (boutons, lien) : au-delà,
      // il rejette le message entier. Un bloc déjà enregistré échappe à la borne de l'éditeur, d'où ce refus nommé ici.
      if ((url !== '' || utilisables || lien) && body.length > TEXTE_MAX_AVEC_FICHIER_OU_BOUTON) {
        return 'le texte du bloc « message rapide » dépasse 1 024 caractères : avec un fichier ou des boutons, WhatsApp n’en accepte pas plus';
      }
      const client = await clientWhatsApp(tenant, 'workflow sendQuickMessage', `message rapide non envoyé à ${waId}`);
      if (typeof client === 'string') return client;
      // `buttons` part entier : `sendInteractive` écarte les titres vides en préservant l'index d'origine dans
      // `btn:<i>`. Filtrer ici renumérotait, et une réponse placée après une case vide ne correspondait plus à
      // aucune branche.
      //
      // Fichier (image, vidéo ou PDF) : téléversé chez Meta et posé en en-tête (cache par numéro et adresse). Préparation
      // ratée -> refus explicite, jamais un envoi sans le fichier demandé. Un document garde son nom.
      let enTete: EnTeteMedia | undefined;
      if (url !== '') {
        const prepare = await prepareFichierDuBloc(tenant, url);
        if (!prepare) return 'le fichier du bloc « message rapide » n’a pas pu être préparé pour l’envoi';
        enTete = { type: prepare.type, id: prepare.mediaId, ...(prepare.type === 'document' ? { filename: nomDuDocument(prepare.nom) } : {}) };
      }
      // Le bouton de lien passe en premier et ne cohabite pas avec des réponses rapides (`button` et `cta_url`
      // sont deux types de messages chez Meta ; le moteur vide déjà `buttons`). Un interactif exige un bouton :
      // fichier sans bouton = média légendé ; ni fichier ni bouton = texte simple.
      // Une page de réservation Calendly porte la marque de la fiche (intégration Calendly, tâche 5). Toute autre
      // adresse saisie sans variable passe par notre redirection de suivi : ses clics se comptent dans Mes tableaux.
      const urlMarquee = lien ? await deps.marquerLienDeBouton(tenant, waId, lien.url) : '';
      const lienEnvoye = lien ? { texte: lien.texte, url: await adresseSuivie(tenant, waId, lien, urlMarquee) } : null;
      const res = lienEnvoye
        ? await client.sendCtaUrl(waId, body, lienEnvoye, enTete)
        : utilisables
          ? await client.sendInteractive(waId, body, buttons, enTete)
          : enTete
            ? await client.sendMedia(waId, enTete, body)
            : await client.sendText(waId, body);
      // Journalise le message rapide dans le fil de conversation (best-effort, ne casse jamais l'envoi Meta réussi).
      try { await inboxStore.recordOutboundByWaId(tenant, waId, { body, messageId: res.messageId, type: 'text', origine: 'scenario' }); } catch { /* best-effort */ }
      return { messageId: res.messageId };
    },
    /**
     * Bloc Question : une liste interactive dès qu'une ligne porte un libellé, un simple texte sinon (Meta
     * refuse une liste vide). Le contact répond en choisissant une ligne, ou en écrivant.
     *
     * `rows` part entier : `sendList` écarte les lignes vides après numérotation, pour que `row:<i>` reste
     * aligné sur la ligne de l'éditeur. Filtrer ici décalerait les numéros vers une mauvaise branche.
     */
    sendQuestion: async (tenant, waId, body, buttonLabel, rows) => {
      if (dryRun) return; // DRY_RUN : aucun appel Meta
      if (body.trim() === '') return 'le bloc « question » n\'a pas de texte'; // défense, actionOf filtre déjà
      const client = await clientWhatsApp(tenant, 'workflow sendQuestion', `question non envoyée à ${waId}`);
      if (typeof client === 'string') return client;
      /**
       * Variables `{{prenom}}` du contact, résolues ici : le panneau du bloc offre « + Variable », et sans cette
       * résolution le contact lirait `{{prenom}}` en toutes lettres. La fiche n'est lue que si le texte en porte.
       */
      const aVariable = /\{\{\s*[\w.-]+\s*\}\}/.test(body) || rows.some((r) => /\{\{\s*[\w.-]+\s*\}\}/.test(r.title) || /\{\{\s*[\w.-]+\s*\}\}/.test(r.description ?? ''));
      let corps = body;
      let lignes = rows;
      if (aVariable) {
        const vars = await varsDuContact(tenant, waId);
        corps = renderText(body, vars, { html: false });
        lignes = rows.map((r) => ({
          title: renderText(r.title, vars, { html: false }),
          ...(r.description ? { description: renderText(r.description, vars, { html: false }) } : {}),
        }));
      }
      const avecMenu = lignes.some((r) => r.title.trim() !== '');
      const res = avecMenu
        ? await client.sendList(waId, corps, buttonLabel, lignes)
        : await client.sendText(waId, corps);
      // Journalise la question dans le fil (best-effort), avec le corps reçu par le contact, variables résolues.
      try { await inboxStore.recordOutboundByWaId(tenant, waId, { body: corps, messageId: res.messageId, type: 'text', origine: 'scenario' }); } catch { /* best-effort */ }
      return { messageId: res.messageId };
    },
    // Formulaire (node flow), hors template, toujours en fenêtre 24 h (`advance`, ou un démarrage dont la garde de
    // fenêtre est levée). La complétion revient en nfm_reply, mappée par _ref, indépendamment du canal d'envoi.
    sendFlow: async (tenant, waId, flowId, body, cta) => {
      if (dryRun) return; // DRY_RUN : aucun appel Meta
      if (flowId.trim() === '') return 'le bloc « formulaire » ne désigne aucun formulaire'; // défense, actionOf filtre déjà
      const client = await clientWhatsApp(tenant, 'workflow sendFlow', `formulaire non envoyé à ${waId}`);
      if (typeof client === 'string') return client;
      const chezMeta = neSansMeta(flowId) ? await deps.formulaireChezMeta(tenant, flowId) : { id: flowId };
      if ('refus' in chezMeta) return chezMeta.refus;
      // 🔴 Le message ouvre le formulaire sur un écran qu'il NOMME, et Meta refuse tout le message (131009) si le flow
      // n'en a pas de ce nom. Un flow construit dans WhatsApp Manager n'ouvre pas sur `FORM` : SMATIS, le 2026-10-12,
      // n'est jamais parti. Illisible -> `FORM`, l'écran de nos flows, qui partent comme avant.
      let screen = FLOW_ENTRY_SCREEN;
      try {
        screen = await ecranDEntree(tenant, chezMeta.id);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`workflow sendFlow: écran d'ouverture du formulaire ${flowId} illisible, envoi sur « ${FLOW_ENTRY_SCREEN} » :`, messageDe(err));
      }
      // flow_token jamais vide (exigence Meta #131009). Le rangement du formulaire passe par le _ref du flow_json ; le
      // jeton, que Meta renvoie avec la réponse, nomme le formulaire envoyé : le bloc ne range que la réponse à CELUI-LÀ
      // (`jetonDeFormulaire`, 2026-11-10).
      const res = await client.sendFlowMessage(waId, { body, flowId: chezMeta.id, cta, flowToken: jetonDeFormulaire(waId, flowId, Date.now()), screen });
      // Journalise l'envoi dans le fil (best-effort). Le corps = l'accroche visible par le contact.
      try { await inboxStore.recordOutboundByWaId(tenant, waId, { body, messageId: res.messageId, type: 'text', origine: 'scenario' }); } catch { /* best-effort */ }
      return { messageId: res.messageId };
    },
  };
}
