import { z } from 'zod';
import { LANGUES } from '../../web/lib/partage/langues';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Guard, PreHandler } from '../auth/middleware';
import type { SourceOffres } from '../offres/offre.pg';
import { STATUT_REFUS_OFFRE, corpsRefusFonction } from '../offres/refus';
import type { ConversationSummary, ListConversationsOptions, CompteursInbox } from '../inbox/store.pg';
import type { OutboundCarouselCard } from '../meta/template-components';
import { espaceVerifie, nonEmpty, estUuid } from './scope';
import { objetOuNull } from '../webhooks/json';
import { RCS_TEXTE_MAX } from '../../web/lib/partage/rcs';
import {
  cibleAutorisee, peutEcrire, peutPrendre, peutReaffecter, voit,
  type ActeurConversation, type CibleAffectation, type CibleConversation, type PorteeActeur,
} from '../inbox/assignment';
import { gardeEtendue } from '../auth/middleware';
import { cacheCourt } from '../lib/cache-court';
import { journaliser } from '../lib/journal';
import { poserEnAttente } from '../inbox/en-attente';
import type { RefusEnAttente } from '../inbox/store.pg';
import { horodatageIso } from '../lib/horodatage-iso';
import { CreditEpuise, IaFermeeParAgence, PlafondIaAtteint, RienATranscrire } from '../inbox/transcrire';
import { MediaTropGros } from '../meta/media';
import { MediaExpire, enTetesMedia } from '../inbox/media-entrant';
import { makeJournal, type AuditSink } from '../audit/journal';
import { repondreAvecUnMessage, repondreDansLaFenetre, type ConversationsRepondre, type DepsRepondre, type ResultatReponse } from '../inbox/repondre';
import { FichierNonPrepare, LEGENDE_MAX, messageDePieceJointe, type PreparerFichier } from '../inbox/fichier-joint';
import { PHRASE_FORMAT_APPLICATION, phraseApplicationIndisponible, phrasePremierMessage } from '../application/envoi';
import { PHRASE_FORMAT_DU_SITE } from '../chat-site/contenu';
import { estAdresseDeVisiteur } from '../crm/identity';
import type { PgFilsEmail } from '../email/fils.pg';
import { envoyerEmailDansLeFil, envoyerModeleDansLeFil, envoyerRcsDansLeFil, type DepsReponseEmail, type IssueEnvoiOperateur } from '../inbox/envoi-operateur';
import {
  estCodeLangue, estLangueConsole, TEXTE_MAX_CARACTERES, type CauseSansTraduction, type Traduction,
} from '../traduction/traduire';
import { messageDe } from '../lib/erreur';
import type { AuteurDuChangement, DetailConversation } from '../inbox/evenements';
import { AgentDeMetaGardeLeFil } from '../inbox/fil';
import type { AttenteRecente, PgGuetInbox } from '../inbox/guet.pg';
import type { OuvertureConversationInbox } from '../inbox/ouverture';
import type { AffichageDuModele } from '../workflow/envois-bloc';

/**
 * Durée de vie du micro-cache des compteurs de l'Inbox : 5 secondes, ce qui mutualise les utilisateurs d'un même
 * client sur une requête sans qu'un compteur devienne visiblement faux. Les écritures de l'Inbox invalident la clé
 * de l'espace ; seul un message entrant (traité par le worker, autre cache) peut retarder un compteur de 5 s.
 */
const COMPTEURS_TTL_MS = 5_000;

/** Template à envoyer dans une conversation (hors fenêtre 24 h). */
export interface OutboundTemplate {
  name: string;
  language: string;
  /** Valeurs des variables du corps {{1}}, {{2}}... dans l'ordre. */
  bodyParams: string[];
  /** URL publique du média de header (image/vidéo/document), si le template en a un. */
  headerMediaUrl?: string;
  /**
   * `media id` du média de header, re-téléversé sur le numéro d'envoi (invariant 9 : l'URL du CDN de Meta est acceptée
   * puis refusée en 131053). Prioritaire sur `headerMediaUrl`. Posé par la carte HubSpot (sous-lot « relancer »).
   */
  headerMediaId?: string;
  /** Format du header média, pour construire le bon type de paramètre côté Meta. */
  headerFormat?: 'IMAGE' | 'VIDEO' | 'DOCUMENT';
  /** Cartes d'un template carousel, visuels déjà re-téléversés (`mediaId`). Absent = template classique. */
  carousel?: { cards: OutboundCarouselCard[] };
  /**
   * La catégorie déclarée par l'écran. `marketing` fait partir le modèle par la Marketing Messages API quand
   * `META_MM_LITE` est allumé (plan du 2026-10-14) ; absente ou `utility`, il part par `/messages`. Déclarée et non
   * relue : une déclaration fausse ne fait pas pire qu'un refus de Meta (134100), ou qu'un envoi par la Cloud API.
   */
  templateCategory?: 'marketing' | 'utility';
}

/** Ce que les routes lisent et écrivent des conversations. */
export interface InboxDep extends ConversationsRepondre {
  /**
   * Efface le contenu d'une conversation. Rend le nombre de messages effacés, `null` si elle n'est pas de cet
   * espace. 🔴 Réservé aux administrateurs par la garde de `server.ts`, et tracé au Journal des actions sans le
   * numéro ni le texte (y écrire ce qu'on efface annulerait l'effacement).
   */
  effacerMessages(tenantId: string, conversationId: string): Promise<number | null>;
  listConversations(tenantId: string, opts?: ListConversationsOptions): Promise<ConversationSummary[]>;
  /**
   * Trouve ou crée la conversation d'un contact, et rend son identifiant (`null` = contact inconnu de cet
   * espace, supprimé, ou sans aucune identité joignable).
   */
  ouvrirConversationDuContact(tenantId: string, contactId: string): Promise<string | null>;
  /** Nombre de conversations non lues (pastille du menu). 0 -> la pastille ne s'affiche pas. */
  countUnread(tenantId: string, portee: PorteeActeur): Promise<number>;
  /** Les compteurs du menu de dossiers, plus la charge par membre. */
  compterConversations(tenantId: string, portee: PorteeActeur): Promise<CompteursInbox>;
  /**
   * Range une conversation dans Archivé, ou l'en sort. `false` = inconnue dans cet espace -> 404. `par` : qui le
   * fait, pour le journal du panneau Détail (les écritures de l'Inbox disent toutes qui les demande).
   */
  archiverConversation(tenantId: string, conversationId: string, archive: boolean, par: AuteurDuChangement): Promise<boolean>;
  /**
   * Signale une conversation à la main, ou retire ce signalement. N'écrit pas le constat de l'analyse : le
   * dossier « Signalé » réunit les deux sources.
   */
  signalerConversation(tenantId: string, conversationId: string, signale: boolean, par: AuteurDuChangement): Promise<boolean>;
  /**
   * Marque une conversation urgente, ou retire l'urgence (migration 0216). `false` = inconnue dans cet espace -> 404.
   * Une décision, pas un constat : la note d'urgence de l'analyse n'y entre pour rien.
   */
  marquerUrgente(tenantId: string, conversationId: string, urgente: boolean, par: AuteurDuChangement): Promise<boolean>;
  /**
   * Marque une conversation « Traité », ou retire ce statut. `false` = inconnue dans cet espace -> 404.
   */
  marquerTraitee(tenantId: string, conversationId: string, traitee: boolean, par: AuteurDuChangement): Promise<boolean>;
  /**
   * Pose ou retire « En attente » (0398), rien d'autre : pour POSER, passer par `poserEnAttente`, qui prend d'abord le fil.
   */
  mettreEnAttente(
    tenantId: string, conversationId: string, enAttente: boolean, par: AuteurDuChangement, vuJusqua?: string,
  ): Promise<'fait' | 'inconnue' | 'pas_a_l_equipe' | RefusEnAttente>;
  /** Ce que `poserEnAttente` lit avant de prendre le fil. */
  avantMiseEnAttente(tenantId: string, conversationId: string, vuJusqua?: string): Promise<{ waId: string; refus: RefusEnAttente | null } | null>;
  /**
   * À qui la conversation est confiée. `undefined` = conversation inconnue, `null` = confiée à personne.
   */
  getAssignee(tenantId: string, conversationId: string): Promise<string | null | undefined>;
  /** Affecte (ou libère avec `null`). `false` = conversation inconnue, ou membre étranger au tenant. */
  setAssignee(tenantId: string, conversationId: string, assignee: string | null, par: AuteurDuChangement): Promise<boolean>;
  /**
   * Prend une conversation du pot commun pour `userId`, seulement si elle est à personne. `false` = inconnue ou
   * déjà prise : la route relit l'affectation pour dire lequel.
   */
  prendreSiLibre(tenantId: string, conversationId: string, userId: string, groupesPermis?: readonly string[] | null): Promise<boolean>;
  /** À qui est la conversation : la personne et le groupe (0334). `undefined` = inconnue dans cet espace. */
  cibleDe(tenantId: string, conversationId: string): Promise<CibleConversation | undefined>;
  /** Ce que les règles savent de l'acteur : les règles de l'espace, ses groupes, ses collègues (`src/inbox/assignment.ts`). */
  porteeDe(tenantId: string, acteur: ActeurConversation): Promise<PorteeActeur>;
  /** Les groupes de l'espace, cibles du menu d'affectation (filtrées ensuite par les règles). */
  groupesPourAffectation(tenantId: string): Promise<Array<{ id: string; nom: string }>>;
  /** Envoie la conversation au groupe, qui la distribue selon sa règle (spec § 7.3). */
  envoyerAuGroupe(
    tenantId: string, ref: { conversationId: string }, groupeId: string, par: AuteurDuChangement,
  ): Promise<{ groupe: { id: string; nom: string }; personne: { id: string; nom: string } | null } | 'groupe_inconnu' | null>;
  /**
   * Les membres à qui l'encadrement peut confier une conversation (id + nom affichable). Une liste vide : le
   * sélecteur ne propose que « Non affectée ».
   */
  membresPourAffectation(tenantId: string): Promise<Array<{ id: string; nom: string }>>;
  /**
   * Le panneau Détail : identité, résumé de l'analyse, assignation, et les 50 derniers événements. `null` =
   * inconnue dans cet espace OU invisible de cet acteur (la règle de `src/inbox/assignment.ts`) : les deux
   * rendent 404, un agent n'apprend pas qu'une conversation existe chez un collègue.
   */
  detailConversation(tenantId: string, conversationId: string, portee: PorteeActeur): Promise<DetailConversation | null>;
}

export interface InboxRouteDeps extends DepsRepondre {
  inbox: InboxDep;
  /** Ce qui fait sonner la console. */
  guet: Pick<PgGuetInbox, 'derniereAttente'>;
  /** Les e-mails d'une conversation (0394) : y répondre, et servir leurs pièces. */
  emails: DepsReponseEmail & {
    fils: Pick<PgFilsEmail, 'piece'>;
    /** Le fichier d'une pièce de cet espace ; `null` : effacé, au bout de sept jours comme un média de WhatsApp. */
    lirePiece(tenantId: string, media: string): Promise<Buffer | null>;
  };
  /** L'envoi d'un message au format de Meta (`envoyerMessage` du câblage, celui de `send_message`) : la pièce jointe. */
  envoyerMessage: (tenantId: string, phoneNumberId: string, to: string, corps: Record<string, unknown>) => Promise<string>;
  /** Le dépôt chez Meta d'un fichier de la médiathèque (`prepareFichier`, le chemin du bloc « message rapide »). */
  preparerFichier: PreparerFichier;
  /**
   * Prouve une fois la portée de la conversation et rend les seules lectures permises sur ce fil. Les routes de
   * lecture ne manipulent plus un identifiant nu après une garde séparée.
   */
  ouvrirConversation: OuvertureConversationInbox;
  /**
   * Journal d'audit (les fixtures qui ne l'observent pas passent `journalMuet`). Au mieux à l'appel : une action
   * bloquée par une écriture de log serait un incident.
   */
  audit: AuditSink;
  /**
   * L'espace autorise-t-il ses agents à prendre une conversation du pot commun ? `false` par défaut.
   */
  agentsPeuventPrendre(tenantId: string): Promise<boolean>;
  /** Le traducteur des messages sortants. Absent : la route rend 503. */
  traducteur?: {
    /**
     * Traduit un texte que l'opérateur s'apprête à envoyer ; `null` = échec. Jamais automatique : c'est un bouton,
     * avant l'envoi, car une traduction ratée en sortie serait partie chez un client sans rappel possible.
     */
    traduire(tenantId: string, texte: string, cible: string): Promise<Traduction | null>;
    /**
     * Cet espace peut-il traduire ? `null` = oui ; sinon la cause, que la route dit en clair. Requise : sans elle,
     * un crédit épuisé se lirait « la traduction a échoué, réessayez », et l'opérateur réessaierait pour rien.
     */
    empechement(tenantId: string): Promise<CauseSansTraduction | null>;
  };
  /**
   * Un opérateur vient d'écrire : il prend le fil. Posé depuis la route, seule à savoir qu'un humain authentifié
   * envoie. Sans condition : un humain prend toujours la main, y compris sur MBA (chez Meta, envoyer suffit).
   */
  takeControl(tenantId: string, waId: string, par: AuteurDuChangement): Promise<void>;
  /**
   * « Reprendre la main » sans écrire au client : retire le contact de la liste de l'agent de Meta s'il y est (seul
   * moyen de faire taire l'agent, `ControleDuFil.reprendreLaMain`), puis écrit notre état. Distincte de
   * `takeControl`, qui n'écrit que notre état local (sur un envoi, le message prend déjà le fil chez Meta) : ici il
   * n'y a pas de message, il faut le dire à Meta. `'refuse'` : Meta a refusé le retrait, rien n'est écrit, la route
   * en fait un 409 lisible.
   */
  reprendreLaMain(tenantId: string, waId: string, par: AuteurDuChangement): Promise<'pris' | 'refuse'>;
  /**
   * L'opérateur rend la main : la conversation repart en automatique ; rend qui la détient désormais. Elle appelle
   * Meta (le contact sur la liste de l'agent, puis `release`) pour que l'agent de Meta redevienne le répondeur
   * principal, au prochain message du client. Un ajout à la liste refusé remonte (409 lisible) et notre état local
   * ne bouge pas : il ne doit pas annoncer ce que Meta n'a pas fait. Un `release` refusé n'en est pas un : l'agent
   * tenait déjà le fil (`ControleDuFil.rendreLaMain`). Sur un fil que l'agent tient alors qu'il n'est pas le
   * répondeur (en veille), le geste le lui REPREND (retrait de la liste) pour le rendre à nos robots ; un retrait
   * refusé lève `AgentDeMetaGardeLeFil` (409 lisible), rien n'est écrit.
   * `'aucun_numero'` : l'agent de Meta est allumé mais aucun numéro n'est connecté, il ne peut rien reprendre, et
   * rien n'est écrit.
   */
  releaseControl(tenantId: string, waId: string, par: AuteurDuChangement): Promise<'app_workflow' | 'mba' | 'aucun_numero'>;
  /**
   * Variables d'un template déjà résolues sur la fiche de ce contact, avec le libellé du champ qui les
   * alimente. C'est ce que l'écran d'envoi affiche : l'opérateur voit les vraies valeurs, pas `{{1}}`.
   */
  resolveTemplateParams(
    tenantId: string,
    waId: string,
    template: { name: string; language: string; count: number },
  ): Promise<{ values: string[]; labels: string[] }>;
  /**
   * Envoie un message de la bibliothèque RCS à ce contact, variables résolues sur sa fiche. Rend
   * `{ messageId, apercu }` quand c'est parti, ou `{ refus }` avec une raison destinée à l'opérateur (canal éteint,
   * message supprimé depuis, contact désabonné du RCS).
   */
  sendRcsFromInbox(
    tenantId: string,
    waId: string,
    contenu: { rcsMessageId: string } | { text: string },
  ): Promise<{ messageId: string; apercu: string } | { refus: string }>;
  /** Envoie une réponse texte (fenêtre de service 24 h), avec le token Meta de l'espace. Retourne le message_id. */
  sendReply(tenantId: string, phoneNumberId: string, to: string, text: string): Promise<string>;
  /** Envoie un template (autorisé hors fenêtre), avec le token Meta de l'espace. Retourne le message_id. */
  sendTemplateMessage(tenantId: string, phoneNumberId: string, to: string, tpl: OutboundTemplate): Promise<string>;
  /**
   * Ce contact a-t-il demandé à ne plus être contacté ? Requise. Elle ne sert pas à la réponse texte de cette
   * route, qui reste exemptée : seul l'envoi d'un modèle la consulte, parce qu'un modèle rouvre une conversation
   * au lieu d'y répondre.
   */
  estDesabonne(tenantId: string, waId: string): Promise<boolean>;
  /**
   * La catégorie réelle d'un modèle, telle que Meta la connaît ; `null` = indéterminable. 🔴 Jamais lue dans le
   * corps : `templateCategory` vient du navigateur et ne sert qu'aux statistiques et au choix de l'envoi (la
   * Marketing Messages API, plan du 2026-10-14), s'en servir comme garde laisserait se déclarer « utility » pour écrire
   * à un désabonné. Appelée seulement sur un contact désabonné.
   */
  categorieDuModele(tenantId: string, name: string, language: string): Promise<'marketing' | 'utility' | null>;
  /** Le texte d'un modèle dans cette langue, pour garder dans le fil ce que le contact a lu ; `null` : illisible. */
  affichageDuModele(tenantId: string, name: string, language: string): Promise<AffichageDuModele | null>;
  /**
   * Template carousel : relit ses cartes chez Meta et prépare leurs visuels (re-téléversement). `null` = pas un
   * carousel ; `{ refus }` = carousel non envoyable, raison destinée à l'opérateur. Sans re-téléversement, Meta
   * accepte l'envoi puis ne le livre jamais (131053).
   */
  prepareCarousel(
    tenantId: string,
    name: string,
    language: string,
  ): Promise<{ cards: OutboundCarouselCard[] } | { refus: string } | null>;
  /**
   * Démarre un scénario sur cette conversation, depuis l'Inbox. `windowOpen` décide : fenêtre ouverte, le
   * scénario peut ouvrir par un message rapide ou un formulaire ; fermée, seul un scénario qui ouvre par un
   * template peut partir (sinon 131047). `true` = parti ; une chaîne = la raison du refus ; `null` = inconnu.
   */
  startWorkflow(tenantId: string, workflowId: string, waId: string, windowOpen: boolean): Promise<true | string | null>;
}

/**
 * L'issue d'une transcription : le résultat, ou le statut et le corps que la route rend. `famille` : la cause dans le
 * vocabulaire fermé des refus d'outil (`CODES_REFUS`), que l'outil lit et que la route n'envoie pas.
 */
export type IssueTranscription =
  | { ok: true; valeur: unknown }
  | {
    ok: false; statut: 402 | 404 | 410 | 422 | 503; corps: Record<string, unknown>;
    famille: 'not_found' | 'credit_required' | 'quota_exceeded' | 'unsupported' | 'too_large' | 'unavailable';
  };

/**
 * Transcrit le vocal d'un message, à la demande : un bouton, pas un automatisme (un opérateur écoute le plus souvent, tout
 * transcrire ferait payer un service non demandé). Idempotente : deux demandes ne paient pas deux fois, et la réponse dit
 * `deja`. Partagée par `POST .../transcrire` et l'outil `transcribe_message` (lot 1 du CSM virtuel, B10, livraison 2a).
 * `traduire` : une langue de la console, sinon on transcrit sans traduire. (Le cœur, sous la conversation ouverte, est
 * `transcrireMessage` de `src/inbox/transcrire.ts`.)
 */
export async function transcrireVocal(
  deps: Pick<InboxRouteDeps, 'ouvrirConversation'>, tenant: string, conversationId: string, messageId: string, traduire: unknown,
): Promise<IssueTranscription> {
  if (!estUuid(messageId)) return { ok: false, statut: 404, corps: { error: 'message inconnu' }, famille: 'not_found' };
  // 🔴 La conversation est relue dans l'espace : c'est elle qui porte l'isolation, un identifiant de message
  // seul ne dit pas à qui il appartient.
  const conversation = await deps.ouvrirConversation(tenant, conversationId);
  if (!conversation) return { ok: false, statut: 404, corps: { error: 'conversation inconnue' }, famille: 'not_found' };
  if (!conversation.transcrire) return { ok: false, statut: 503, corps: { error: 'transcription indisponible sur cette instance' }, famille: 'unavailable' };
  const cible = estLangueConsole(traduire) ? traduire : null;
  try {
    return { ok: true, valeur: await conversation.transcrire(messageId, cible) };
  } catch (err) {
    // 4xx, jamais 5xx (Cloudflare remplacerait le corps), et trois causes, trois actions : rien à transcrire,
    // fichier trop lourd, panne du fournisseur (réessayer).
    if (err instanceof RienATranscrire) return { ok: false, statut: 422, corps: { error: 'ce message ne porte aucun vocal à transcrire' }, famille: 'unsupported' };
    // Le crédit IA paie la transcription (lot 6, C) : épuisé, recharger règle le problème, « réessayez » serait faux.
    if (err instanceof CreditEpuise) {
      return { ok: false, statut: 402, corps: { error: 'Le crédit IA de l’espace est épuisé : rechargez-le pour transcrire ce vocal.', cause: 'credit' }, famille: 'credit_required' };
    }
    if (err instanceof IaFermeeParAgence) {
      return { ok: false, statut: 402, corps: { error: 'L’IA de cet espace est gérée par votre agence, et elle est arrêtée : voyez avec elle pour transcrire ce vocal.', cause: 'agence' }, famille: 'quota_exceeded' };
    }
    // Une Entreprise à son plafond de sécurité du mois : rien à recharger, c'est nous qui le relevons.
    if (err instanceof PlafondIaAtteint) {
      return { ok: false, statut: 402, corps: { error: 'Le plafond de sécurité de l’IA de l’espace est atteint ce mois-ci : contactez-nous pour le relever.', cause: 'plafond' }, famille: 'quota_exceeded' };
    }
    // Le vocal a disparu chez Meta (sept jours) : rien ne le fera revenir, « réessayez » serait faux.
    if (err instanceof MediaExpire) return { ok: false, statut: 410, corps: { error: err.message, code: 'media_expire' }, famille: 'not_found' };
    if (err instanceof MediaTropGros) {
      return { ok: false, statut: 422, corps: { error: `vocal trop long pour être transcrit (${Math.round(err.octets / 1024)} Ko, maximum ${Math.round(err.plafond / 1024)} Ko)` }, famille: 'too_large' };
    }
    // Journalisé ici, sous les trois cas métier : un vocal expiré n'est pas une erreur, et chaque clic sur
    // l'un d'eux écrirait une ligne `error`. Même place que `media_illisible`.
    journaliser('error', 'transcription_impossible', { err, tenantId: tenant, messageId });
    return { ok: false, statut: 422, corps: { error: 'la transcription a échoué, réessayez dans un instant' }, famille: 'unavailable' };
  }
}

/*
 * LES CORPS DE L'INBOX, LUS PAR LEUR SCHÉMA (B10, livraison 8c-2). Cinq routes de la console lisaient leur corps sans
 * schéma (`req.body as`) : affecter, répondre, envoyer un modèle, lancer un scénario, transcrire un vocal. Chacune
 * applique désormais le sien, exporté pour la parité des champs (`tests/parite/champs.ts`), qui le compare à l'outil MCP
 * qui la sert. 🔴 Ce sont des chemins d'envoi que la console emprunte à chaque réponse d'un agent : chaque schéma accepte
 * ce que la lecture d'avant acceptait, avec le même effet, et rien d'autre. Un corps qui n'est pas un objet se lit comme
 * un objet vide (`objetOuNull`), une clé inconnue est ignorée, un refus garde son statut, sa phrase et son ordre, et les
 * tolérances restent : l'en-tête d'un modèle, son format, sa catégorie et la langue d'une transcription sont ignorés
 * plutôt que refusés quand ils n'ont pas la forme attendue (`.catch`).
 */

/**
 * Un texte qui porte au moins un caractère visible (`nonEmpty`), gardé TEL QUEL : ces routes passent le texte ou
 * l'identifiant sans le rogner, et le rogner ici changerait ce qui part ou ce qu'on cherche. `min(1)` le dit au schéma
 * JSON que la parité compare à l'outil ; le refus d'un texte fait de blancs, que JSON Schema ne sait pas dire, reste au
 * `refine`.
 */
const texteNonBlanc = z.string().min(1).refine(nonEmpty);

/**
 * `PATCH .../assignee` : un membre, ou `null` explicite qui libère (`assign_conversation`, `member_id`). Toute autre
 * forme est refusée, l'absence comprise : une valeur bancale ne doit pas devenir une libération silencieuse. Une clé
 * inconnue reste ignorée (le contrat d'avant), SAUF l'autre cible : un corps qui porte `assignee` ET `groupe` est
 * ambigu, et refusé plutôt que lu comme une libération (relecture du lot 3 des groupes).
 */
export const corpsAffectation = z.union([
  // `.optional()` : en Zod 4, une clé `z.undefined()` seule reste exigée ; absente elle passe, présente elle refuse.
  z.object({ assignee: texteNonBlanc.nullable(), groupe: z.undefined().optional() }),
  // Un groupe (lot 3 des groupes) : sa règle décide de la personne, ou le groupe garde la conversation.
  z.object({ groupe: z.string().uuid(), assignee: z.undefined().optional() }),
]);

/**
 * `POST .../reply` : le texte qui part (`reply_in_open_window`, `send_message`), et ce que l'opérateur avait écrit avant
 * de le faire traduire : absent ou `null` sans traduction, sinon un texte non blanc d'au plus `TEXTE_MAX_CARACTERES`
 * unités UTF-16 (`length`, le compte de `POST .../traduire`), comptées AVANT d'être rogné (l'ordre des vérifications de
 * zod), gardé sans ses blancs. 🔴 Le `refine` tient la borne : `max` ne la dit qu'au schéma JSON, zod y comptant les
 * points de code, et un emoji vaut deux unités pour un point.
 */
export const corpsReponse = z.object({
  text: texteNonBlanc,
  redactionOrigine: z.string().max(TEXTE_MAX_CARACTERES).refine((s) => s.length <= TEXTE_MAX_CARACTERES).trim().min(1).nullish(),
});

/** `POST .../reply-email` : le même corps, avec la place d'un e-mail. */
export const REPONSE_EMAIL_MAX = 20_000;
export const corpsReponseEmail = corpsReponse.extend({ text: texteNonBlanc.pipe(z.string().max(REPONSE_EMAIL_MAX)) });

/**
 * `POST .../send-file` : l'adresse d'un fichier de la médiathèque de l'espace (celle que rend son dépôt ou sa liste), et la
 * légende qui l'accompagne, 1 024 caractères au plus (la borne de Meta), rognée ; vide ou absente, pas de légende.
 */
export const corpsEnvoiFichier = z.object({
  fichier: z.string().trim().min(1).max(2000),
  legende: z.string().trim().max(LEGENDE_MAX).transform((s) => (s === '' ? null : s)).nullish(),
});

/**
 * `POST .../send-template` : le modèle, sa langue et les valeurs de ses variables (`send_template_to_contact`). L'adresse
 * et le format du média d'en-tête, et la catégorie, en minuscules, `marketing` ou `utility` seulement, sont lus au mieux :
 * une autre forme est ignorée, jamais refusée.
 */
export const corpsEnvoiModele = z.object({
  templateName: texteNonBlanc,
  language: texteNonBlanc,
  bodyParams: z.array(z.string()).optional(),
  headerMediaUrl: texteNonBlanc.optional().catch(undefined),
  headerFormat: z.enum(['IMAGE', 'VIDEO', 'DOCUMENT']).optional().catch(undefined),
  templateCategory: z.string().transform((c) => c.toLowerCase()).pipe(z.enum(['marketing', 'utility'])).optional().catch(undefined),
});

/** `POST .../workflow` : le scénario à lancer (`send_scenario_to_contact`, `scenario`). */
export const corpsLancementScenario = z.object({ workflowId: texteNonBlanc });

/**
 * `POST .../mettre-en-attente` : `vuJusqua`, facultatif, dit jusqu'où la conversation a été lue (`seen_until`). Sans corps,
 * aucune précondition ; illisible, 400 : ignoré, l'appelant croirait la précondition tenue.
 */
export const corpsMiseEnAttente = z.object({ vuJusqua: horodatageIso().optional() });

/** Ce que la route `mettre-en-attente` dit d'un refus : 409, et un `code` que l'écran distingue. */
const REFUS_EN_ATTENTE: Record<'prise_refusee' | RefusEnAttente, string> = {
  prise_refusee: 'La conversation n’a pas pu être mise en attente : un robot la tient encore et peut répondre au contact. Réessayez dans un instant.',
  archivee: 'Cette conversation est archivée : sortez-la des archives avant de la mettre en attente.',
  client_a_ecrit: 'Le contact vient d’écrire : relisez la conversation avant de la mettre en attente.',
};

/**
 * `POST .../transcrire` : la langue de lecture du navigateur, l'une de celles de la console (`transcribe_message`, `translate_to`). Une autre valeur,
 * ou pas de corps du tout (la console n'en envoie aucun sans traduction), transcrit sans traduire : ignorée, jamais
 * refusée.
 */
export const corpsTranscription = z.object({ traduire: z.enum(LANGUES).optional().catch(undefined) });

/**
 * Boîte de réception : lister/lire une conversation, répondre (texte dans la fenêtre 24 h,
 * template hors fenêtre). Lectures + réponse ouvertes à tout compte authentifié.
 */
export function registerInbox(
  app: FastifyInstance, deps: InboxRouteDeps, garde: PreHandler, gardeAdmin: Guard,
  /**
   * L'offre de l'espace (lot 3 des groupes) : les groupes sont du Business et de l'Entreprise. Le module reste ouvert dès
   * le Pro (l'affectation à un membre en est), donc l'envoi à un groupe et la liste des groupes s'y vérifient route par route.
   */
  offres: SourceOffres,
  limiteCouteuse?: PreHandler,
): void {
  /** L'espace a-t-il les groupes ? Sinon, ni proposés ni acceptés, comme les refuse `assign_conversation`. */
  const groupesOuverts = async (tenant: string): Promise<boolean> => (await offres.offreDe(tenant)).droits.fonctions.has('groupes');
  const opts = { preHandler: garde };
  /**
   * 🔴 La garde des gestes qui coûtent de l'argent réel : la transcription appelle un modèle payé sur notre clé.
   * Sous le seul plafond général (300 par minute et par utilisateur), un script transcrirait trois cents vocaux la
   * minute à nos frais ; l'idempotence ne protège que du re-clic sur le même message.
   */
  const couteux = gardeEtendue(garde, limiteCouteuse);
  /**
   * La garde des gestes réservés aux administrateurs de cet écran : il n'y en a qu'un, effacer le contenu d'une
   * conversation. Un opérateur répond aux clients, il n'efface pas des traces.
   */
  const optsAdmin = { preHandler: gardeAdmin };
  const journal = makeJournal(deps.audit);
  /**
   * L'auteur d'un geste de la console, pour le journal du panneau Détail : toujours la SESSION, jamais le corps
   * de la requête, sinon on écrirait un geste au nom d'un collègue.
   */
  const parLaSession = (req: FastifyRequest): AuteurDuChangement => ({ collaborateur: req.auth?.userId ?? null });
  /**
   * L'issue d'un envoi d'opérateur (`src/inbox/envoi-operateur.ts`) en réponse HTTP. Un envoi parti fait passer le fil côté
   * humain : il entre dans « À traiter ».
   */
  const envoiOperateur = (reply: FastifyReply, tenant: string, issue: IssueEnvoiOperateur) => {
    if (!issue.ok) return reply.code(issue.statut).send({ error: issue.error, ...(issue.code ? { code: issue.code } : {}) });
    invaliderCompteurs(tenant);
    return reply.code(200).send({ messageId: issue.messageId, journal: issue.journal });
  };
  // Micro-cache des compteurs, un par serveur construit (deux instances de test ne partagent rien). Deux
  // compteurs (non-lus, menu de dossiers), d'où la seconde instance juste en dessous.
  const compteurs = cacheCourt<number>(COMPTEURS_TTL_MS);
  /**
   * 🔴 Depuis le lot 4 des groupes, CHAQUE compteur est celui d'un acteur (ce qu'il voit) : sa clé porte le rôle et
   * l'utilisateur, et une clé sur le seul espace servirait au second le chiffre du premier.
   */
  const cleActeur = (req: FastifyRequest): string => `${req.auth?.role ?? '-'}:${req.auth?.userId ?? '-'}`;
  /**
   * Sauf pour les admins : ils voient tout, et leurs compteurs ne dépendent que de l'espace (`visibiliteSql` rend `true`,
   * `lignesVisibles` toutes les lignes), donc ils partagent une entrée, comme avant le lot 4. En Pro, c'est toute
   * l'équipe. ⚠️ Jamais pour la PORTÉE (`porteeDeLaRequete`) : elle porte l'identité de l'acteur (« à moi »).
   */
  const cleCompteurs = (req: FastifyRequest): string => (req.auth?.role === 'admin' ? 'admin' : cleActeur(req));
  const cleUnread = (tenant: string, req: FastifyRequest): string => `unread:${tenant}:${cleCompteurs(req)}`;
  /**
   * Le même mécanisme, une seconde instance : le menu de dossiers rend un objet, pas un nombre, et le cache est
   * typé. Ce qui compte est qu'il n'y ait qu'un endroit où l'on invalide, juste en dessous.
   */
  const compteursMenu = cacheCourt<CompteursInbox>(COMPTEURS_TTL_MS);
  const cleMenu = (tenant: string, req: FastifyRequest): string => `menu:${tenant}:${cleCompteurs(req)}`;
  const attentes = cacheCourt<AttenteRecente | null>(COMPTEURS_TTL_MS);
  const cleAttente = (tenant: string, req: FastifyRequest): string => `attente:${tenant}:${cleCompteurs(req)}`;
  /** Une écriture vient de changer ce que les compteurs disent : tous repartent en base au prochain appel.
  *  Un compteur oublié ici resterait juste assez longtemps pour qu'on le croie. */
  const invaliderCompteurs = (tenant: string): void => {
    // Par préfixe : chaque clé porte l'acteur, donc invalider `unread:<espace>` tout court ne toucherait aucune entrée.
    compteurs.invaliderPrefixe(`unread:${tenant}:`);
    compteursMenu.invaliderPrefixe(`menu:${tenant}:`);
    attentes.invaliderPrefixe(`attente:${tenant}:`);
  };
  /**
   * LA PORTÉE DE L'ACTEUR (lot 4) : ses groupes, ses collègues et les règles de l'espace, gardés cinq secondes par acteur
   * (la liste se relit toutes les quinze secondes, chaque route d'une conversation la lit). ⚠️ C'est l'EXCEPTION à la
   * règle de `cacheCourt` (« jamais une décision ») : la portée décide des 404, de la prise et de la réaffectation, et
   * c'est voulu, avec sa borne. Retirer quelqu'un d'un groupe ou resserrer une règle mord en cinq secondes au plus sur
   * chaque copie de l'API (aucune invalidation ne traverserait les copies), dix sur les compteurs, calculés avec une
   * portée qui a jusqu'à cinq secondes puis gardés cinq secondes.
   */
  const portees = cacheCourt<PorteeActeur>(COMPTEURS_TTL_MS);
  const porteeDeLaRequete = (req: FastifyRequest, tenant: string): Promise<PorteeActeur> => {
    const acteur = { userId: req.auth?.userId ?? null, role: req.auth?.role ?? null };
    return portees.lire(`${tenant}:${cleActeur(req)}`, () => deps.inbox.porteeDe(tenant, acteur));
  };
  /**
   * 🔴 UNE CONVERSATION INVISIBLE EST UNE CONVERSATION INCONNUE (lot 4, spec § 7.5). Chaque route de ce module qui prend
   * une conversation (`:conversationId`) passe par cette étape, posée APRÈS la garde, `etapeEspace` et l'étape d'offre
   * (un crochet `onRoute` enregistré après le leur), et répond 404 comme pour une conversation d'un autre espace. Une
   * conversation inconnue passe : la route répond comme avant. Un admin voit tout.
   * 🔴 Un identifiant que `estUuid` refuse est INCONNU, jamais ignoré (relecture du lot 4) : Postgres lit aussi comme
   * uuid la forme sans tirets et la forme entre accolades (`uuid_in`), et une route qui cherche `where id = $2`
   * trouverait la vraie conversation sans que cette étape l'ait jugée.
   * `tests/inbox-visibilite-routes.test.ts` appelle chaque route du module : une route ajoutée demain y entre seule.
   */
  const etapeVisibilite = async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (reply.sent) return;
    const { conversationId } = (req.params ?? {}) as { conversationId?: string };
    if (conversationId === undefined || req.auth?.role === 'admin') return;
    if (!estUuid(conversationId)) { await reply.code(404).send({ error: 'conversation inconnue' }); return; }
    const tenant = espaceVerifie(req);
    const cible = await deps.inbox.cibleDe(tenant, conversationId);
    if (cible === undefined) return;
    if (!voit(await porteeDeLaRequete(req, tenant), cible)) await reply.code(404).send({ error: 'conversation inconnue' });
  };
  let poserVisibilite = true;
  app.addHook('onRoute', (r) => {
    if (!poserVisibilite || !r.path.includes(':conversationId')) return;
    const chaine = r.preHandler === undefined ? [] : Array.isArray(r.preHandler) ? r.preHandler : [r.preHandler];
    r.preHandler = [...chaine, etapeVisibilite];
  });

  /**
   * Le réglage « les agents peuvent prendre », lu seulement quand il décide de quelque chose. La liste ne tombe
   * pas pour un réglage : un échec rend `null` (« illisible ») et il est journalisé ; la liste le lit comme
   * « non », la route qui écrit refuse en disant la vraie raison. L'encadrement n'en a pas besoin (`peutPrendre`).
   */
  async function reglagePrise(
    tenant: string,
    acteur: { userId: string | null; role: string | null },
  ): Promise<boolean | null> {
    if (acteur.role === 'admin' || acteur.role === 'manager') return false;
    try {
      return await deps.agentsPeuventPrendre(tenant);
    } catch (err) {
      // `journaliser`, pas le journal de Fastify, qui est muet (`logger: false`).
      journaliser('warn', 'reglage_prise_illisible', { err, tenantId: tenant });
      return null;
    }
  }

  app.get('/tenants/:tenantId/conversations', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    // Query string = entrée non fiable. Chaque paramètre est lu dans sa forme attendue et ignoré sinon : un
    // filtre mal formé doit rendre la page normale, jamais une page vide qui se lirait « aucune conversation ».
    const q = (req.query ?? {}) as {
      limit?: unknown; beforeAt?: unknown; beforeId?: unknown; beforeUrgente?: unknown; id?: unknown;
      aTraiter?: unknown; urgentes?: unknown; repondues?: unknown; signalees?: unknown; archivees?: unknown; traitees?: unknown; enAttente?: unknown; affectee?: unknown;
      q?: unknown; groupe?: unknown;
    };
    const opts: ListConversationsOptions = {};
    /**
     * Une conversation précise, pour le lien « Ouvrir la conversation » du mini-CRM (un vieux fil, hors de la
     * première page). `estUuid` : un identifiant mal formé ferait lever Postgres ; on l'ignore, comme les autres
     * filtres mal formés.
     */
    if (typeof q.id === 'string' && estUuid(q.id)) opts.id = q.id;
    const limit = Number(q.limit);
    if (Number.isInteger(limit) && limit > 0) opts.limit = limit;
    if (q.aTraiter === '1' || q.aTraiter === 'true') opts.aTraiter = true;
    // Le dossier « Urgent » (migration 0216).
    if (q.urgentes === '1' || q.urgentes === 'true') opts.urgentes = true;
    // Le dossier « Le client a répondu » (`CLIENT_A_REPONDU_SQL`).
    if (q.repondues === '1' || q.repondues === 'true') opts.repondues = true;
    if (q.signalees === '1' || q.signalees === 'true') opts.signalees = true;
    // Le dossier archivé. Absent = les dossiers ordinaires, qui excluent les archivées : c'est le défaut,
    // et c'est celui qu'un appelant qui ne connaît pas ce paramètre doit obtenir.
    if (q.archivees === '1' || q.archivees === 'true') opts.archivees = true;
    // Le dossier « Traité ». Lu ici, sur la route : c'est la ligne qu'on oublie entre le magasin et l'écran.
    if (q.traitees === '1' || q.traitees === 'true') opts.traitees = true;
    // Le dossier « En attente » (0398).
    if (q.enAttente === '1' || q.enAttente === 'true') opts.enAttente = true;
    /**
     * Le filtre par membre (`?affectee=<id>`), supporté par le magasin et envoyé par l'écran : la route doit le
     * lire. `'aucune'` est une valeur, le dossier « Non affectées », pas une absence.
     */
    if (typeof q.affectee === 'string' && q.affectee !== '') opts.affectee = q.affectee;
    // Le dossier d'un groupe (`?groupe=<id>`, lot 3 des groupes). `estUuid` : mal formé, il est ignoré.
    if (typeof q.groupe === 'string' && estUuid(q.groupe)) opts.groupe = q.groupe;
    // La loupe de l'Inbox (`?q=`). Bornée et nettoyée par le magasin ; la route ne lit que sa forme.
    if (typeof q.q === 'string' && q.q.trim() !== '') opts.recherche = q.q;
    // Le curseur n'a de sens qu'entier : une moitié rendrait une page arbitraire, donc on exige les deux.
    if (typeof q.beforeAt === 'string' && q.beforeAt !== '' && typeof q.beforeId === 'string' && q.beforeId !== '') {
      // Le rang d'urgence du point de reprise, que seul « À traiter » lit (`ListConversationsOptions.before`). Absent
      // ou mal formé = non urgent, le rang de toute conversation pour une console d'avant 0216.
      opts.before = { at: q.beforeAt, id: q.beforeId, urgente: q.beforeUrgente === '1' || q.beforeUrgente === 'true' };
    }
    // 🔴 Ce que voit l'acteur (lot 4 des groupes) : la liste ne rend que cela, quel que soit le dossier demandé.
    const portee = await porteeDeLaRequete(req, tenant);
    opts.visibilite = portee;
    const conversations = await deps.inbox.listConversations(tenant, opts);
    // `assignedToMe` est calculé ici plutôt que déduit à l'écran : la session du navigateur ne porte pas
    // d'identifiant d'utilisateur, et le serveur sait déjà qui appelle.
    const moi = req.auth?.userId ?? null;
    const acteur = { userId: moi, role: req.auth?.role ?? null };
    /**
     * Peut-il prendre une conversation du pot commun ? Calculé par la même règle que la route qui écrit
     * (`peutPrendre`), sur une conversation à personne : sinon l'écran proposerait un geste que le serveur refuse.
     */
    const reglage = await reglagePrise(tenant, acteur);
    /**
     * Ce que l'acteur peut faire de CHAQUE conversation, calculé par les règles qui gardent les routes d'écriture
     * (`src/inbox/assignment.ts`) : affecter (le menu), prendre (« Je m'en occupe »). Le drapeau global `peutPrendre`
     * reste, pour le pot commun, lu par une console publiée avant ce lot.
     */
    const cible = (c: { assignedTo: string | null; assignedGroup?: string | null }): CibleConversation =>
      ({ assignedTo: c.assignedTo, assignedGroup: c.assignedGroup ?? null });
    return reply.code(200).send({
      conversations: conversations.map((c) => ({
        ...c,
        assignedToMe: moi !== null && c.assignedTo === moi,
        peutAffecter: peutReaffecter(portee, cible(c)),
        peutPrendre: peutPrendre(portee, cible(c), reglage === true),
        // La barre de réponse : ouverte si le serveur acceptera la réponse (une conversation de mon groupe, par exemple).
        peutEcrire: peutEcrire(portee, cible(c)),
      })),
      peutPrendre: peutPrendre(portee, { assignedTo: null, assignedGroup: null }, reglage === true),
    });
  });

  /**
   * Compteur « À traiter », route dédiée : calculé à l'écran sur les conversations chargées, il plafonnait à la
   * taille de la page. Déclarée avant `/conversations/:conversationId` : `counts` n'est pas un identifiant.
   */
  app.get('/tenants/:tenantId/conversations/counts', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    // `deps.inbox.compterConversations(...)` dans la fermeture, jamais une référence détachée : un store de
    // production y perdrait son `this`.
    const portee = await porteeDeLaRequete(req, tenant);
    const compte = await compteursMenu.lire(cleMenu(tenant, req), () => deps.inbox.compterConversations(tenant, portee));
    return reply.code(200).send(compte);
  });

  /**
   * Archiver / désarchiver une conversation. Deux routes et non un PATCH à drapeau : l'intention se lit dans
   * l'adresse. Ouvert aux opérateurs (`garde`, pas `gardeAdmin`) : ranger sa boîte est le geste de celui qui la
   * traite.
   */
  for (const [chemin, archive] of [['archive', true], ['unarchive', false]] as const) {
    app.post(`/tenants/:tenantId/conversations/:conversationId/${chemin}`, opts, async (req, reply) => {
      const tenant = espaceVerifie(req);
      const { conversationId } = req.params as { conversationId: string };
      // 404 et non 200 : une conversation inconnue (ou d'un autre espace) doit se voir, sinon l'écran
      // annoncerait un rangement qui n'a pas eu lieu.
      if (!(await deps.inbox.archiverConversation(tenant, conversationId, archive, parLaSession(req)))) {
        return reply.code(404).send({ error: 'conversation inconnue' });
      }
      invaliderCompteurs(tenant); // deux dossiers viennent de changer de contenu.
      return reply.code(200).send({ archived: archive });
    });
  }

  /**
   * Signaler / ne plus signaler une conversation, à la main. Même forme que l'archivage, ouvert aux opérateurs.
   * 🔴 L'auteur est pris dans la session, jamais dans le corps : sinon on signalerait au nom d'un collègue.
   */
  for (const [chemin, signale] of [['signaler', true], ['ne-plus-signaler', false]] as const) {
    app.post(`/tenants/:tenantId/conversations/:conversationId/${chemin}`, opts, async (req, reply) => {
      const tenant = espaceVerifie(req);
      const { conversationId } = req.params as { conversationId: string };
      if (!(await deps.inbox.signalerConversation(tenant, conversationId, signale, parLaSession(req)))) {
        return reply.code(404).send({ error: 'conversation inconnue' });
      }
      invaliderCompteurs(tenant); // le dossier « Signalé » vient de changer de contenu.
      return reply.code(200).send({ signalee: signale });
    });
  }

  /**
   * Marquer urgent / ne plus marquer urgent (migration 0216). Même forme que le signalement, ouvert à tout rôle : un
   * agent peut alerter sur la conversation d'un collègue, comme il peut la signaler. 🔴 L'auteur est pris dans la
   * session, jamais dans le corps. `estUuid` avant la base : un identifiant mal formé ferait lever Postgres.
   */
  for (const [chemin, urgente] of [['urgent', true], ['ne-plus-urgent', false]] as const) {
    app.post(`/tenants/:tenantId/conversations/:conversationId/${chemin}`, opts, async (req, reply) => {
      const tenant = espaceVerifie(req);
      const { conversationId } = req.params as { conversationId: string };
      if (!estUuid(conversationId) || !(await deps.inbox.marquerUrgente(tenant, conversationId, urgente, parLaSession(req)))) {
        return reply.code(404).send({ error: 'conversation inconnue' });
      }
      invaliderCompteurs(tenant); // « Urgent » et l'ordre de « À traiter » viennent de changer.
      return reply.code(200).send({ urgente });
    });
  }

  /**
   * Marquer « Traité » / ne plus marquer traité. Même forme que l'archivage, ouvert aux opérateurs. Aucun retrait
   * automatique ici : c'est le prochain message du contact qui retire le statut (`upsertConversationByWaId`), sauf
   * une réaction emoji. `estUuid` avant la base ; une conversation inexistante rend 404.
   */
  for (const [chemin, traitee] of [['traiter', true], ['ne-plus-traiter', false]] as const) {
    app.post(`/tenants/:tenantId/conversations/:conversationId/${chemin}`, opts, async (req, reply) => {
      const tenant = espaceVerifie(req);
      const { conversationId } = req.params as { conversationId: string };
      if (!estUuid(conversationId) || !(await deps.inbox.marquerTraitee(tenant, conversationId, traitee, parLaSession(req)))) {
        return reply.code(404).send({ error: 'conversation inconnue' });
      }
      invaliderCompteurs(tenant); // « À traiter » et « Traité » viennent de changer de contenu.
      return reply.code(200).send({ traitee });
    });
  }

  /**
   * Mettre « En attente » / ne plus mettre en attente (0398), ouvert à tout rôle comme « Traité ». Poser prend le fil pour
   * l'équipe d'abord (`poserEnAttente`) : un refus sort en 409 avec son `code`, et rien n'est posé. Retirer n'écrit que le statut.
   */
  app.post('/tenants/:tenantId/conversations/:conversationId/mettre-en-attente', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    const lu = corpsMiseEnAttente.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) return reply.code(400).send({ error: 'vuJusqua : une date ISO 8601 avec son fuseau est attendue' });
    const issue = estUuid(conversationId)
      ? await poserEnAttente({ conversations: deps.inbox, fil: deps }, tenant, conversationId, parLaSession(req), lu.data.vuJusqua) : 'inconnue';
    if (issue === 'inconnue') return reply.code(404).send({ error: 'conversation inconnue' });
    if (issue !== 'fait') {
      journaliser('warn', 'mise_en_attente_refusee', { tenantId: tenant, conversationId, raison: issue });
      return reply.code(409).send({ error: REFUS_EN_ATTENTE[issue], code: issue });
    }
    invaliderCompteurs(tenant); // « À traiter », « Traité » et « En attente » viennent de changer de contenu.
    return reply.code(200).send({ enAttente: true });
  });

  app.post('/tenants/:tenantId/conversations/:conversationId/ne-plus-attendre', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    if (!estUuid(conversationId) || (await deps.inbox.mettreEnAttente(tenant, conversationId, false, parLaSession(req))) === 'inconnue') {
      return reply.code(404).send({ error: 'conversation inconnue' });
    }
    invaliderCompteurs(tenant);
    return reply.code(200).send({ enAttente: false });
  });

  /**
   * Ouvrir la conversation d'un contact depuis le mini-CRM. `POST` car elle écrit (un contact qui n'a jamais parlé
   * n'a pas de fil) : un `GET` qui crée une ligne serait déclenché par un préchargement. Idempotente (clé
   * `(tenant_id, wa_id)`, `on conflict`). 404 quand le contact est inconnu, supprimé ou sans identité joignable.
   */
  app.post('/tenants/:tenantId/contacts/:contactId/conversation', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { contactId } = req.params as { contactId: string };
    // `estUuid` avant la base, même raison qu'ailleurs dans ce fichier : un identifiant mal formé ferait
    // lever Postgres, donc un 500 illisible, là où « ce contact n'existe pas » est la réponse juste.
    if (!estUuid(contactId)) return reply.code(404).send({ error: 'contact introuvable, supprime, bloque, ou sans numero' });
    const id = await deps.inbox.ouvrirConversationDuContact(tenant, contactId);
    if (id === null) return reply.code(404).send({ error: 'contact introuvable, supprime, bloque, ou sans numero' });
    return reply.code(200).send({ conversationId: id });
  });

  app.post('/tenants/:tenantId/conversations/:conversationId/prendre', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    const ctx = await deps.inbox.getConversationContext(conversationId, tenant);
    if (!ctx) return reply.code(404).send({ error: 'conversation inconnue' });
    /**
     * Prendre le fil sans rien écrire au client (le miroir de `release`) : la bascule est le geste, son échec doit se
     * voir (une panne de base sort en erreur, jamais en 200). Un refus de Meta de retirer le contact de la liste de
     * son agent, après un rejeu, sort en 409, et l'écran rappelle qu'écrire prend le fil à coup sûr.
     */
    if ((await deps.reprendreLaMain(tenant, ctx.waId, parLaSession(req))) === 'refuse') {
      // eslint-disable-next-line no-console
      console.error(`prendre: Meta a refusé de céder le fil (${tenant}/${ctx.waId})`);
      return reply.code(409).send({ error: 'Meta n’a pas cédé la conversation, son agent peut encore répondre. Envoyez un message : écrire prend le fil à coup sûr.' });
    }
    invaliderCompteurs(tenant); // le fil entre dans « À traiter ».
    return reply.code(200).send({ controlOwner: 'app_human' });
  });

  /**
   * Servir le fichier d'un message média au navigateur. L'URL de Meta vit quelques minutes et exige notre jeton
   * en en-tête : une balise `<audio src>` ne peut ni l'un ni l'autre, donc on sert les octets sous la garde
   * d'espace. Pas de plafond coûteux ici : écouter ne coûte qu'un peu de bande passante.
   */
  app.get('/tenants/:tenantId/conversations/:conversationId/messages/:messageId/media', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId, messageId } = req.params as { conversationId: string; messageId: string };
    if (!estUuid(messageId)) return reply.code(404).send({ error: 'message inconnu' });
    const conversation = await deps.ouvrirConversation(tenant, conversationId);
    if (!conversation) return reply.code(404).send({ error: 'conversation inconnue' });
    try {
      const f = await conversation.lireMedia(messageId);
      if (!f) return reply.code(404).send({ error: 'ce message ne porte aucun média' });
      /**
       * 🔴 `inline` pour une image affichable, `attachment` pour le reste, et `nosniff` partout (`enTetesMedia`) : un
       * document reçu porte le type que son expéditeur annonce, et un `text/html` ou un SVG s'exécuterait dans
       * l'origine de la console. `no-store` : ces octets sont ceux d'un client.
       */
      return reply.headers(enTetesMedia(f.mime, f.nom ?? null, `piece-jointe-${messageId.slice(0, 8)}`)).send(f.bytes);
    } catch (err) {
      // 4xx, jamais 5xx : Cloudflare remplacerait le corps, et l'écran a besoin de savoir quoi dire. Et les
      // trois causes ne se disent pas pareil : trop tard (410, rien à faire), trop lourd (422 avec la taille),
      // panne (422, réessayer).
      if (err instanceof MediaExpire) return reply.code(410).send({ error: err.message, code: 'media_expire' });
      if (err instanceof MediaTropGros) {
        return reply.code(422).send({
          error: `fichier trop lourd pour être ouvert depuis la console (${Math.round(err.octets / 1024 / 1024)} Mo, maximum ${Math.round(err.plafond / 1024 / 1024)} Mo)`,
          code: 'media_trop_gros',
        });
      }
      journaliser('error', 'media_illisible', { err, tenantId: tenant, messageId });
      return reply.code(422).send({ error: 'ce média n’a pas pu être récupéré' });
    }
  });

  /** Le fichier joint à un e-mail, par son rang : les mêmes en-têtes que le média d'un message, pour la même raison. */
  app.get('/tenants/:tenantId/conversations/:conversationId/emails/:emailId/pieces/:rang', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId, emailId, rang } = req.params as { conversationId: string; emailId: string; rang: string };
    if (!estUuid(emailId) || !/^\d{1,2}$/.test(rang)) return reply.code(404).send({ error: 'pièce inconnue' });
    if (!(await deps.ouvrirConversation(tenant, conversationId))) return reply.code(404).send({ error: 'conversation inconnue' });
    const piece = await deps.emails.fils.piece(tenant, conversationId, emailId, Number(rang));
    if (piece === null) return reply.code(404).send({ error: 'pièce inconnue' });
    try {
      const octets = await deps.emails.lirePiece(tenant, piece.media);
      if (octets === null) return reply.code(410).send({ error: 'ce fichier n’est plus disponible (conservation de 7 jours)', code: 'media_expire' });
      return reply.headers(enTetesMedia(piece.mime, piece.nom, `piece-jointe-${emailId.slice(0, 8)}`)).send(octets);
    } catch (err) {
      journaliser('error', 'piece_email_illisible', { err, tenantId: tenant, emailId });
      return reply.code(422).send({ error: 'ce fichier n’a pas pu être récupéré' });
    }
  });

  /** Transcrire le vocal d'un message, à la demande (`transcrireVocal`, que l'outil appelle aussi). */
  app.post('/tenants/:tenantId/conversations/:conversationId/messages/:messageId/transcrire', couteux, async (req, reply) => {
    const { conversationId, messageId } = req.params as { conversationId: string; messageId: string };
    // `traduire` dans le corps : la langue de lecture vient du navigateur (`corpsTranscription`, qui ne refuse rien).
    const lu = corpsTranscription.safeParse(objetOuNull(req.body) ?? {});
    const r = await transcrireVocal(deps, espaceVerifie(req), conversationId, messageId, lu.data?.traduire);
    return r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send(r.corps);
  });

  /**
   * Traduire ce que l'opérateur s'apprête à envoyer : elle ne fait que traduire, elle n'envoie rien (le texte
   * traduit revient dans la zone de saisie avant Envoyer). La cible est la langue du contact, que l'écran nomme
   * dans le bouton. Pas de plafond coûteux : la traduction est payée sur le crédit prépayé du client, sa propre
   * borne, et un plafond par espace à 10 par minute gênerait une équipe.
   */
  app.post('/tenants/:tenantId/conversations/:conversationId/traduire', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    const b = (req.body ?? {}) as { texte?: unknown; cible?: unknown };
    if (!nonEmpty(b.texte)) return reply.code(400).send({ error: 'texte requis' });
    if (b.texte.length > TEXTE_MAX_CARACTERES) {
      // 4xx et jamais 5xx, et surtout jamais une troncature : une traduction coupée en deux
      // s'afficherait comme un message entier.
      return reply.code(422).send({ error: `texte trop long pour être traduit (maximum ${TEXTE_MAX_CARACTERES} caractères)` });
    }
    if (!estCodeLangue(b.cible)) return reply.code(400).send({ error: 'cible requise (code de langue)' });
    // La conversation est relue dans l'espace : elle porte l'isolation.
    const ctx = await deps.inbox.getConversationContext(conversationId, tenant);
    if (!ctx) return reply.code(404).send({ error: 'conversation inconnue' });
    if (!deps.traducteur) return reply.code(503).send({ error: 'traduction indisponible sur cette instance' });
    const empechement = await deps.traducteur.empechement(tenant);
    if (empechement !== null) {
      // 422 et non 503 : ce n'est pas une panne de l'instance, c'est l'état de cet espace. L'écran affiche le
      // message tel quel : il dit la cause, et seul le crédit épuisé envoie recharger.
      return reply.code(422).send({
        error: empechement === 'credit' || empechement === 'credit_insuffisant'
          ? 'Le crédit de cet espace est épuisé ou insuffisant : la traduction est indisponible. Un administrateur peut le recharger.'
          // Une Entreprise à son plafond de sécurité du mois : rien à recharger, et « réessayez » mentirait jusqu'au mois suivant.
          : empechement === 'agence'
            ? 'L’IA de cet espace est gérée par votre agence, et elle est arrêtée : la traduction est indisponible. Voyez avec elle.'
          : empechement === 'plafond'
            ? 'Le plafond de sécurité de l’IA de cet espace est atteint ce mois-ci : la traduction est indisponible. Contactez-nous pour le relever.'
          : empechement === 'cle_en_preparation'
            ? 'La traduction se prépare pour cet espace : réessayez dans un instant.'
            : 'La traduction est momentanément indisponible pour cet espace. Réessayez dans un instant.',
        code: 'traduction_indisponible',
        cause: empechement,
      });
    }
    const r = await deps.traducteur.traduire(tenant, b.texte.trim(), b.cible.trim().toLowerCase());
    if (r === null) return reply.code(422).send({ error: 'la traduction a échoué, réessayez dans un instant' });
    return reply.code(200).send({ texte: r.texte, langueSource: r.langueSource, cible: b.cible.trim().toLowerCase() });
  });

  /**
   * Compteur de non-lus, pour la pastille du menu. Route dédiée et non un champ de la liste : le menu est
   * monté sur toutes les pages et la rafraîchit régulièrement, il ne doit pas rapatrier 100 conversations.
   * Déclarée avant `/conversations/:conversationId/...` : `unread-count` n'est pas un identifiant.
   *
   * `?attente=1` : ce navigateur a sa cloche allumée, et veut savoir quelle conversation vient d'entrer dans « À traiter ».
   */
  app.get<{ Querystring: { attente?: unknown } }>('/tenants/:tenantId/conversations/unread-count', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const portee = await porteeDeLaRequete(req, tenant);
    const [count, attente] = await Promise.all([
      compteurs.lire(cleUnread(tenant, req), () => deps.inbox.countUnread(tenant, portee)),
      req.query.attente === undefined
        ? undefined
        : attentes.lire(cleAttente(tenant, req), () => deps.guet.derniereAttente(tenant, portee)).catch((err: unknown) => {
          // La pastille vit sans la cloche : la réponse est alors celle d'une API qui n'en a pas.
          // eslint-disable-next-line no-console
          console.error(`cloche de l'Inbox illisible (${tenant}):`, messageDe(err));
          return undefined;
        }),
    ]);
    return reply.code(200).send({ count, ...(attente === undefined ? {} : { attente }) });
  });

  /** Un opérateur vient d'ouvrir le fil : il est lu. C'est le seul événement qui éteint la pastille. */
  app.post('/tenants/:tenantId/conversations/:conversationId/read', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    const conversation = await deps.ouvrirConversation(tenant, conversationId);
    if (conversation === null) return reply.code(404).send({ error: 'conversation inconnue' });
    await conversation.marquerLue();
    // C'est le geste que la pastille doit refléter tout de suite : l'écran relit le compteur dans la foulée,
    // et sans cette invalidation il retomberait sur la valeur d'avant pendant toute la durée de vie du cache.
    invaliderCompteurs(tenant);
    return reply.code(200).send({ ok: true });
  });

  /**
   * 🔴 Effacer le contenu d'une conversation : irréversible (aucune corbeille), réservé aux administrateurs. Cela
   * ferme la fenêtre de service (plus d'entrant, donc plus de réponse libre jusqu'à ce que le contact réécrive),
   * et l'écran doit l'avoir dit avant le clic. La trace part au journal sans le numéro ni le texte.
   */
  app.delete('/tenants/:tenantId/conversations/:conversationId/messages', optsAdmin, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    if (!estUuid(conversationId)) return reply.code(404).send({ error: 'conversation inconnue' });
    const effaces = await deps.inbox.effacerMessages(tenant, conversationId);
    if (effaces === null) return reply.code(404).send({ error: 'conversation inconnue' });
    await journal(tenant, req, 'conversation.effacee', { kind: 'conversation', id: conversationId }, { messages: effaces });
    // La pastille des non-lus se calcule sur les messages entrants : elle vient de changer.
    invaliderCompteurs(tenant);
    return reply.code(200).send({ effaces });
  });

  app.get('/tenants/:tenantId/conversations/:conversationId/messages', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    const conversation = await deps.ouvrirConversation(tenant, conversationId);
    if (conversation === null) return reply.code(404).send({ error: 'conversation inconnue' });
    // Delta : `afterAt` + `afterId` = le dernier message que l'écran a déjà (le fil se rafraîchit toutes les 4 s).
    // Les deux ou aucun, et `afterId` doit être un uuid : sinon on rend le fil entier. Le repli sûr montre trop de
    // messages, jamais trop peu.
    const q = (req.query ?? {}) as { afterAt?: unknown; afterId?: unknown; traduire?: unknown };
    const afterAt = typeof q.afterAt === 'string' && !Number.isNaN(Date.parse(q.afterAt)) ? q.afterAt : undefined;
    const apres = afterAt !== undefined && estUuid(q.afterId) ? { at: afterAt, id: q.afterId } : undefined;
    /**
     * `?traduire=fr` : la langue du lecteur, que seul le navigateur connaît (deux collègues peuvent lire le même
     * fil dans deux langues), donc impossible à décider à l'arrivée du message. Une valeur hors des
     * langues de la console est ignorée et le fil sort en VO.
     */
    const cible = estLangueConsole(q.traduire) ? q.traduire : null;
    /**
     * Pas de plafond coûteux sur cette route : le fil se rafraîchit toutes les 4 secondes. La dépense est bornée
     * ailleurs : une traduction rangée n'est jamais recalculée, le lot est plafonné (40 messages, 20 000 caractères),
     * la facture tombe sur le crédit prépayé du client. 🔴 Et une borne vit dans le navigateur : dans
     * `web/app/inbox/page.tsx`, un tour qui tombe pendant une requête en vol passe son tour (`enCoursRef`) ; sans
     * elle, chaque tour relancerait une traduction complète du fil. Gardée par
     * `web/e2e/inbox-traduction-polling.spec.ts`.
     */
    return reply.code(200).send(await conversation.lire(apres, cible));
  });

  /**
   * Le panneau Détail d'une conversation (cadrage du 2026-09-28) : identité (champs système, tags, désabonné,
   * bloqué), résumé de l'analyse, assignation, et les 50 derniers événements du journal (migration 0192). Lecture
   * seule : les gestes restent dans l'en-tête du fil.
   *
   * 🔴 404 et non 403 pour une conversation qu'un agent ne voit pas : c'est la réponse d'une conversation qui
   * n'existe pas, et elle ne lui apprend rien. La règle de visibilité vit dans le dépôt (`visibiliteSql`,
   * `src/inbox/assignment.ts`), pas ici. `estUuid` avant la base : un identifiant mal formé ferait lever Postgres.
   */
  app.get('/tenants/:tenantId/conversations/:conversationId/detail', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    if (!estUuid(conversationId)) return reply.code(404).send({ error: 'conversation inconnue' });
    const detail = await deps.inbox.detailConversation(tenant, conversationId, await porteeDeLaRequete(req, tenant));
    if (!detail) return reply.code(404).send({ error: 'conversation inconnue' });
    return reply.code(200).send(detail);
  });

  /**
   * Cet acteur a-t-il le droit d'écrire dans cette conversation ? Rend un message d'erreur, ou `null` si c'est
   * permis. Appelé par chaque route qui écrit vers le client : l'écran grise un bouton, mais seule cette
   * barrière empêche d'appeler l'API directement.
   */
  async function refusAffectation(req: FastifyRequest, tenant: string, conversationId: string): Promise<string | null> {
    const cible = await deps.inbox.cibleDe(tenant, conversationId);
    // `undefined` (conversation inconnue) est laissé aux gardes existantes des routes, qui rendent un 404
    // plus précis. On ne se prononce que sur une conversation qui existe.
    if (cible === undefined) return null;
    const portee = await porteeDeLaRequete(req, tenant);
    if (peutEcrire(portee, cible)) return null;
    return cible.assignedGroup !== null
      ? 'Cette conversation est confiée à un groupe dont vous n’êtes pas membre.'
      : 'Cette conversation est affectée à un autre membre de l’équipe.';
  }

  /**
   * Les membres qu'on peut affecter, pour le sélecteur de l'encadrement. Même règle que l'affectation
   * (`peutAffecter`), donc voir la liste et pouvoir s'en servir vont ensemble (`GET /users` est réservé aux
   * admins). Segment fixe, servi par Fastify avant `:conversationId`.
   */
  app.get('/tenants/:tenantId/conversations/membres-affectables', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const portee = await porteeDeLaRequete(req, tenant);
    const role = portee.acteur.role;
    // L'encadrement distribue ; un agent seulement si l'espace l'autorise à réaffecter les siennes (lot 3 des groupes).
    if (role !== 'admin' && role !== 'manager' && !portee.regles.agentsPeuventReaffecter) {
      return reply.code(403).send({ error: 'réservé aux managers et aux admins' });
    }
    // Hors Business et Entreprise, aucun groupe n'est proposé (un espace repassé en Pro garde les siens en base).
    const [membres, groupes] = await Promise.all([
      deps.inbox.membresPourAffectation(tenant),
      groupesOuverts(tenant).then((ouverts) => (ouverts ? deps.inbox.groupesPourAffectation(tenant) : [])),
    ]);
    return reply.code(200).send({
      membres: membres.filter((m) => cibleAutorisee(portee, { membre: m.id })),
      groupes: groupes.filter((g) => cibleAutorisee(portee, { groupe: g.id })),
    });
  });

  /**
   * Prendre une conversation du pot commun, se l'affecter à soi. 🔴 L'affectataire est pris dans la session,
   * jamais dans le corps : sinon la prise deviendrait « donner à un collègue », ce que le réglage n'autorise pas.
   * 409 si un collègue l'a prise entre-temps : l'écriture est conditionnelle (`assigned_to is null`).
   */
  app.post('/tenants/:tenantId/conversations/:conversationId/assignee/moi', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    if (!estUuid(conversationId)) return reply.code(404).send({ error: 'conversation inconnue' });
    const acteur = { userId: req.auth?.userId ?? null, role: req.auth?.role ?? null };
    const actuel = await deps.inbox.cibleDe(tenant, conversationId);
    if (actuel === undefined) return reply.code(404).send({ error: 'conversation inconnue' });
    const portee = await porteeDeLaRequete(req, tenant);
    if (!voit(portee, actuel)) return reply.code(404).send({ error: 'conversation inconnue' });
    if (actuel.assignedTo !== null) return reply.code(409).send({ error: 'Un collègue s’occupe déjà de cette conversation.', code: 'deja_prise' });
    const reglage = await reglagePrise(tenant, acteur);
    // Illisible : on refuse sans affirmer que l'espace l'interdit, ce qui serait peut-être faux. 409, pas 5xx.
    if (reglage === null) {
      return reply.code(409).send({ error: 'Le réglage de votre espace est momentanément illisible, réessayez dans un instant.', code: 'reglage_illisible' });
    }
    if (!peutPrendre(portee, actuel, reglage)) {
      // La vraie raison (relecture du lot 3) : l'espace permet aux agents de prendre, mais la conversation est gardée par
      // un groupe dont l'agent n'est pas membre ; sinon, c'est le réglage de l'espace.
      return reply.code(403).send({ error: reglage
        ? 'Cette conversation est confiée à un groupe dont vous n’êtes pas membre. Un manager peut vous l’affecter.'
        : 'Votre espace ne permet pas aux agents de prendre une conversation. Un manager peut vous l’affecter.' });
    }
    // `acteur.userId` est non nul ici : `peutPrendre` l'exige.
    // L'encadrement prend la conversation d'un groupe quelconque ; un agent, celle d'un de ses groupes seulement.
    const encadrement = acteur.role === 'admin' || acteur.role === 'manager';
    if (!(await deps.inbox.prendreSiLibre(tenant, conversationId, acteur.userId!, encadrement ? null : [...portee.mesGroupes]))) {
      // Changée entre notre lecture et notre écriture : un collègue l'a prise, ou elle est partie à un autre groupe.
      const apres = await deps.inbox.cibleDe(tenant, conversationId);
      if (apres !== undefined && apres.assignedTo === null && apres.assignedGroup !== actuel.assignedGroup) {
        return reply.code(409).send({ error: 'Cette conversation vient d’être confiée à un autre groupe.', code: 'autre_groupe' });
      }
      return reply.code(409).send({ error: 'Un collègue s’occupe déjà de cette conversation.', code: 'deja_prise' });
    }
    invaliderCompteurs(tenant); // « Non affectées » et la charge de l'agent viennent de changer.
    // Le nom de qui l'a prise (lot 4) : la conversation ouverte le montre aussitôt, même si elle quitte le dossier affiché
    // (« Non affecté »), comme après une affectation par le menu. Introuvable : `null`, la liste rechargée le dira.
    const nom = (await deps.inbox.membresPourAffectation(tenant)).find((m) => m.id === acteur.userId)?.nom ?? null;
    return reply.code(200).send({ conversationId, assignee: acteur.userId, assigneeNom: nom });
  });

  /**
   * Affecter une conversation à un membre, ou la libérer. Réservé aux managers et aux admins.
   */
  app.patch('/tenants/:tenantId/conversations/:conversationId/assignee', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    // Un identifiant mal formé est une conversation inconnue, jamais le pot commun : sous sa forme sans tirets ou entre
    // accolades, l'écriture trouverait la vraie conversation (relecture du lot 4). L'étape de visibilité le dit déjà à qui
    // n'est pas admin ; ici, pour tous.
    if (!estUuid(conversationId)) return reply.code(404).send({ error: 'conversation inconnue' });
    const portee = await porteeDeLaRequete(req, tenant);
    /**
     * L'ORDRE DES REFUS D'AVANT : les droits, puis le corps, puis la conversation inconnue (l'écriture rend le 404). Une
     * conversation inconnue se juge donc comme une conversation à personne ; une conversation qui existe mais que
     * l'acteur ne voit pas rend le même 404 qu'une inconnue.
     */
    const cibleActuelle = (await deps.inbox.cibleDe(tenant, conversationId)) ?? { assignedTo: null, assignedGroup: null };
    if (!voit(portee, cibleActuelle)) return reply.code(404).send({ error: 'conversation inconnue' });
    if (!peutReaffecter(portee, cibleActuelle)) {
      const encadrement = portee.acteur.role === 'admin' || portee.acteur.role === 'manager';
      return reply.code(403).send({ error: !encadrement && !portee.regles.agentsPeuventReaffecter
        ? 'réservé aux managers et aux admins'
        : 'Vous ne pouvez réaffecter que les conversations qui vous sont confiées.' });
    }
    // `null` explicite = libérer. Toute autre forme qu'une chaîne non vide est refusée (`corpsAffectation`) : une valeur
    // bancale ne doit pas se traduire par une libération silencieuse, qui rouvrirait la conversation à tous.
    const lu = corpsAffectation.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) {
      return reply.code(400).send({ error: 'assignee requis (identifiant de membre, ou null pour libérer), ou groupe (identifiant d’un groupe), pas les deux' });
    }
    const vers: CibleAffectation = typeof lu.data.groupe === 'string' ? { groupe: lu.data.groupe }
      : typeof lu.data.assignee === 'string' ? { membre: lu.data.assignee } : null;
    // Les groupes sont du Business et de l'Entreprise : en Pro, le refus de l'offre, comme `assign_conversation`.
    if (vers !== null && 'groupe' in vers && !(await groupesOuverts(tenant))) {
      return reply.code(STATUT_REFUS_OFFRE).send(corpsRefusFonction('groupes'));
    }
    if (!cibleAutorisee(portee, vers)) {
      return reply.code(403).send({ error: 'Vous ne pouvez confier cette conversation qu’aux membres et aux groupes de vos groupes.' });
    }
    if (vers !== null && 'groupe' in vers) {
      const r = await deps.inbox.envoyerAuGroupe(tenant, { conversationId }, vers.groupe, parLaSession(req));
      if (r === null) return reply.code(404).send({ error: 'conversation inconnue' });
      if (r === 'groupe_inconnu') return reply.code(404).send({ error: 'groupe inconnu dans cet espace' });
      invaliderCompteurs(tenant);
      // L'état final : la personne que la règle du groupe a choisie, ou le groupe qui garde la conversation.
      return reply.code(200).send({
        conversationId, assignee: r.personne?.id ?? null, assigneeNom: r.personne?.nom ?? null,
        groupe: r.personne === null ? r.groupe : null,
      });
    }
    const assignee = vers === null ? null : vers.membre;
    const ok = await deps.inbox.setAssignee(tenant, conversationId, assignee, parLaSession(req));
    if (!ok) return reply.code(404).send({ error: 'conversation inconnue, ou membre étranger à cet espace' });
    invaliderCompteurs(tenant); // « Non affectées » et la charge par membre viennent de changer.
    // La réponse d'avant, au champ près : une console publiée avant ce lot la lit telle quelle.
    return reply.code(200).send({ conversationId, assignee });
  });

  /**
   * La réponse d'un envoi de l'opérateur dans la fenêtre de 24 h, texte (`.../reply`) ou pièce jointe (`.../send-file`) :
   * mêmes codes et mêmes phrases pour les deux, l'écran s'en sert.
   */
  const repondreAuResultat = (reply: FastifyReply, tenant: string, res: ResultatReponse): FastifyReply => {
    if ('refus' in res) {
      if (res.refus.motif === 'conversation_inconnue') return reply.code(404).send({ error: 'conversation inconnue' });
      if (res.refus.motif === 'aucun_numero') return reply.code(400).send({ error: 'aucun numéro pour ce tenant' });
      /**
       * Inatteignable depuis ces routes (le refus d'opt-out ne vise que l'origine machine), et écrit quand même :
       * sans branche explicite, un motif futur sortirait sous le message « fenêtre fermée », une raison fausse.
       */
      if (res.refus.motif === 'contact_desabonne') {
        return reply.code(409).send({ error: 'ce contact a demandé à ne plus recevoir de messages', code: 'contact_desabonne' });
      }
      // La filière application : le compte n'est pas relié, ou le service ne répond pas.
      if (res.refus.motif === 'application_indisponible') {
        return reply.code(409).send({ error: phraseApplicationIndisponible(res.refus.raison), code: 'whatsapp_app_unavailable' });
      }
      // Une pièce jointe (`.../send-file`) sur la filière application, qui n'envoie que du texte.
      if (res.refus.motif === 'format_non_pris_en_charge') {
        return reply.code(422).send({ error: PHRASE_FORMAT_APPLICATION, code: 'unsupported_on_whatsapp_app' });
      }
      if (res.refus.motif === 'format_du_site') return reply.code(422).send({ error: PHRASE_FORMAT_DU_SITE, code: 'unsupported_on_site_chat' });
      // Inatteignable (un opérateur répond toujours directement, la porte « écrire en premier » ne sert que les machines),
      // écrit pour la même raison que le refus d'opt-out.
      if (res.refus.motif === 'premier_message') {
        return reply.code(409).send({ error: phrasePremierMessage(res.refus.refus, 'api'), code: 'first_message_refused' });
      }
      // Hors fenêtre 24 h : Meta refuse le texte libre. Le message dit les deux chemins qui restent (template, ou
      // RCS si le contact y est joignable). Le code `window_closed` ne bouge pas, l'écran s'en sert.
      return reply.code(422).send({ error: 'Fenêtre de 24 h fermée : envoie un template, ou un message RCS si le contact y est joignable.', code: 'window_closed' });
    }
    // Inatteignable pour la même raison : un message en file, que le job enverra sans prendre le fil.
    if ('differe' in res) return reply.code(202).send({ queuedId: res.differe.id, scheduledAt: res.differe.prevuLe });
    invaliderCompteurs(tenant); // le fil passe cote humain : il entre dans « A traiter ».
    return reply.code(200).send({ messageId: res.messageId, journal: res.journal });
  };

  app.post('/tenants/:tenantId/conversations/:conversationId/reply', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    /**
     * Le corps par `corpsReponse`, le texte refusé avant la rédaction d'origine. `redactionOrigine` : ce que l'opérateur a
     * écrit avant de faire traduire. `text` est ce qui part (le texte traduit, trace fidèle en cas de litige) ; ce champ
     * garde l'original pour que l'opérateur se relise. Mal formé, il est refusé en 400 : rien n'est encore parti, alors
     * que l'ignorer ferait partir le message en perdant sa trace.
     */
    const lu = corpsReponse.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) {
      return reply.code(400).send({ error: lu.error.issues.some((i) => i.path[0] === 'text') ? 'text requis' : 'redactionOrigine invalide' });
    }
    // Absente, la rédaction d'origine vaut `null` chez `repondreDansLaFenetre` (son défaut) : un envoi non traduit.
    const { text, redactionOrigine } = lu.data;

    // L'affectation est une règle de la console (qui, parmi les opérateurs, a la charge du fil) : elle est
    // vérifiée ici et pas dans `repondreDansLaFenetre`, qui sert aussi un appelant sans opérateur.
    const refus = await refusAffectation(req, tenant, conversationId);
    if (refus) return reply.code(403).send({ error: refus, code: 'assigned_to_other' });

    // « humain » : cette route n'est atteignable qu'avec un JWT de console, donc c'est toujours un opérateur
    // qui écrit. L'origine est posée et non déduite, cf. le commentaire de `repondreDansLaFenetre`.
    return repondreAuResultat(reply, tenant, await repondreDansLaFenetre(deps, tenant, conversationId, text, req.auth?.userId ?? null, 'humain', redactionOrigine));
  });

  /** Répondre à l'e-mail reçu dans cette conversation : même corps que `.../reply`, sans fenêtre de 24 h ni prise du fil. */
  app.post('/tenants/:tenantId/conversations/:conversationId/reply-email', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    const lu = corpsReponseEmail.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) {
      return reply.code(400).send({ error: lu.error.issues.some((i) => i.path[0] === 'text') ? `text requis (${REPONSE_EMAIL_MAX} caractères au plus)` : 'redactionOrigine invalide' });
    }
    if ((await deps.inbox.getConversationContext(conversationId, tenant)) === null) return reply.code(404).send({ error: 'conversation inconnue' });
    const refus = await refusAffectation(req, tenant, conversationId);
    if (refus) return reply.code(403).send({ error: refus, code: 'assigned_to_other' });
    return envoiOperateur(reply, tenant, await envoyerEmailDansLeFil(deps.emails, tenant, conversationId, lu.data, req.auth?.userId ?? null));
  });

  /**
   * UNE PIÈCE JOINTE DANS LA FENÊTRE DE 24 H (2026-12-09) : un fichier de la médiathèque de l'espace (image, vidéo MP4 ou
   * PDF), déposé depuis le poste ou choisi dans la médiathèque par l'écran, avec sa légende. Les gardes de la réponse
   * texte, par le chemin de `send_message` (`repondreAvecUnMessage`) : fenêtre, filière, prise du fil, trace.
   * 🔴 Le fichier se dépose chez Meta APRÈS les refus qu'on sait lire d'avance (conversation, filière, fenêtre) : un envoi
   * refusé ne doit pas laisser un dépôt pour rien.
   */
  app.post('/tenants/:tenantId/conversations/:conversationId/send-file', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    const lu = corpsEnvoiFichier.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) {
      return reply.code(400).send({ error: lu.error.issues.some((i) => i.path[0] === 'fichier') ? 'fichier requis' : `legende invalide (${LEGENDE_MAX} caractères au plus)` });
    }
    const { fichier, legende } = lu.data;

    const refus = await refusAffectation(req, tenant, conversationId);
    if (refus) return reply.code(403).send({ error: refus, code: 'assigned_to_other' });

    const ctx = await deps.inbox.getConversationContext(conversationId, tenant);
    if (ctx === null) return repondreAuResultat(reply, tenant, { refus: { motif: 'conversation_inconnue' } });
    if (estAdresseDeVisiteur(ctx.waId)) return repondreAuResultat(reply, tenant, { refus: { motif: 'format_du_site' } });
    if ((await deps.application.filiere(tenant)) === 'application') return repondreAuResultat(reply, tenant, { refus: { motif: 'format_non_pris_en_charge' } });
    if (!ctx.windowOpen) return repondreAuResultat(reply, tenant, { refus: { motif: 'fenetre_fermee' } });

    let message;
    try {
      message = await messageDePieceJointe(deps.preparerFichier, tenant, fichier, legende ?? null);
    } catch (err) {
      if (err instanceof FichierNonPrepare) return reply.code(422).send({ error: err.message, code: 'fichier_illisible' });
      throw err;
    }
    // « humain » : comme `.../reply`, seul un opérateur de la console atteint cette route.
    return repondreAuResultat(reply, tenant,
      await repondreAvecUnMessage(deps, deps.envoyerMessage, tenant, conversationId, message, req.auth?.userId ?? null, 'humain'));
  });

  /**
   * Envoi d'un message RCS depuis une conversation, sans garde de fenêtre 24 h (c'est une règle de WhatsApp, le
   * RCS n'en a pas : c'est le moyen de reprendre contact fenêtre fermée). Le message vient de la bibliothèque,
   * variables résolues sur la fiche du contact comme dans une campagne.
   */
  app.post('/tenants/:tenantId/conversations/:conversationId/send-rcs', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    // Deux formes, exclusives : un message de la bibliothèque, ou une réponse écrite à la main, pour qu'un contact
    // joignable seulement en RCS puisse recevoir une phrase sur le canal où il vient de parler.
    const corps = (req.body ?? {}) as { rcsMessageId?: unknown; text?: unknown };
    const aId = nonEmpty(corps.rcsMessageId);
    const aTexte = nonEmpty(corps.text);
    if (aId === aTexte) return reply.code(400).send({ error: 'rcsMessageId OU text requis, pas les deux' });
    // Même borne que le schéma RCS : refuser ici plutôt que d'aller se faire refuser par le fournisseur.
    if (aTexte && (corps.text as string).trim().length > RCS_TEXTE_MAX) {
      return reply.code(400).send({ error: `texte trop long (${RCS_TEXTE_MAX} caractères maximum)` });
    }
    const contenu = aId ? { rcsMessageId: (corps.rcsMessageId as string).trim() } : { text: (corps.text as string).trim() };

    const ctx = await deps.inbox.getConversationContext(conversationId, tenant);
    if (ctx === null) return reply.code(404).send({ error: 'conversation inconnue' });
    const refusAff = await refusAffectation(req, tenant, conversationId);
    if (refusAff) return reply.code(403).send({ error: refusAff, code: 'assigned_to_other' });

    // L'envoi, la prise du fil et la trace : `src/inbox/envoi-operateur.ts`. Un refus (canal éteint, contact désabonné)
    // est une situation à corriger par l'opérateur : 422 et non 5xx.
    return envoiOperateur(reply, tenant, await envoyerRcsDansLeFil(deps, tenant, { conversationId, waId: ctx.waId }, contenu, req.auth?.userId ?? null));
  });

  /**
   * Variables d'un template, résolues pour ce contact : l'écran d'envoi affiche les valeurs déjà remplies depuis
   * la fiche, avec le libellé du champ (`template_param_hints`), modifiables, au lieu de faire retaper `{{1}}`.
   */
  app.get('/tenants/:tenantId/conversations/:conversationId/template-params', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    const q = req.query as { name?: string; language?: string; count?: string };
    if (!nonEmpty(q.name) || !nonEmpty(q.language)) return reply.code(400).send({ error: 'name et language requis' });
    const count = Number(q.count ?? 0);
    if (!Number.isInteger(count) || count < 0 || count > 20) return reply.code(400).send({ error: 'count invalide' });

    const ctx = await deps.inbox.getConversationContext(conversationId, tenant);
    if (ctx === null) return reply.code(404).send({ error: 'conversation inconnue' });
    if (count === 0) return reply.code(200).send({ values: [], labels: [] });

    const r = await deps.resolveTemplateParams(tenant, ctx.waId, { name: q.name as string, language: q.language as string, count });
    return reply.code(200).send(r);
  });

  // Envoi d'un template dans une conversation (le seul moyen de ré-engager hors fenêtre 24 h).
  app.post('/tenants/:tenantId/conversations/:conversationId/send-template', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    // Le corps par `corpsEnvoiModele`, ses refus dans l'ordre d'avant : le nom du modèle, puis sa langue, puis ses variables.
    const lu = corpsEnvoiModele.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) {
      const refuse = (champ: string): boolean => lu.error.issues.some((i) => i.path[0] === champ);
      return reply.code(400).send({
        error: refuse('templateName') ? 'templateName requis' : refuse('language') ? 'language requis' : 'bodyParams invalide (tableau de chaînes)',
      });
    }
    // Catégorie du template, normalisée en minuscules marketing|utility : elle sert aux statistiques et choisit l'envoi
    // (`marketing` -> Marketing Messages API quand l'interrupteur est allumé), JAMAIS le consentement.
    const { templateName, language, bodyParams = [], headerMediaUrl, headerFormat, templateCategory } = lu.data;

    const ctx = await deps.inbox.getConversationContext(conversationId, tenant);
    if (ctx === null) return reply.code(404).send({ error: 'conversation inconnue' });
    const refusTpl = await refusAffectation(req, tenant, conversationId);
    if (refusTpl) return reply.code(403).send({ error: refusTpl, code: 'assigned_to_other' });

    // Le désabonnement et la catégorie lue chez Meta, le carousel, l'envoi, la prise du fil et la trace :
    // `src/inbox/envoi-operateur.ts`.
    return envoiOperateur(reply, tenant, await envoyerModeleDansLeFil(deps, tenant, { conversationId, waId: ctx.waId }, {
      name: templateName,
      language,
      bodyParams,
      ...(headerMediaUrl ? { headerMediaUrl } : {}),
      ...(headerFormat ? { headerFormat } : {}),
      ...(templateCategory ? { templateCategory } : {}),
    }, req.auth?.userId ?? null));
  });

  /**
   * Lance un scénario sur cette conversation. La raison d'un refus est rendue telle quelle en 422, jamais un 200
   * muet. L'état réel de la fenêtre au clic décide, pas ce que l'écran affichait : le serveur reste le juge.
   */
  app.post('/tenants/:tenantId/conversations/:conversationId/workflow', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    const lu = corpsLancementScenario.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) return reply.code(400).send({ error: 'workflowId requis' });
    const { workflowId } = lu.data;

    const ctx = await deps.inbox.getConversationContext(conversationId, tenant);
    if (ctx === null) return reply.code(404).send({ error: 'conversation inconnue' });
    // Lancer un scénario écrit au client : même règle que répondre à la main.
    const refusWf = await refusAffectation(req, tenant, conversationId);
    if (refusWf) return reply.code(403).send({ error: refusWf, code: 'assigned_to_other' });

    const issue = await deps.startWorkflow(tenant, workflowId, ctx.waId, ctx.windowOpen);
    if (issue === null) return reply.code(404).send({ error: 'scénario inconnu' });
    // Une chaîne porte la raison exacte du refus (ouverture par un message de session hors fenêtre, scénario
    // vide, bloc de départ supprimé, template introuvable chez Meta...). On l'affiche telle quelle.
    if (typeof issue === 'string') return reply.code(422).send({ error: issue });
    return reply.code(200).send({ ok: true });
  });

  /**
   * L'opérateur rend la main : le scénario ou l'agent de Meta reprend la conversation, sans attendre le
   * garde-fou d'inactivité.
   */
  app.post('/tenants/:tenantId/conversations/:conversationId/release', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { conversationId } = req.params as { conversationId: string };
    const ctx = await deps.inbox.getConversationContext(conversationId, tenant);
    if (!ctx) return reply.code(404).send({ error: 'conversation inconnue' });
    /**
     * Un échec chez Meta sort en 4xx, pas en 500 : rendre la main met le contact sur la liste de l'agent (ou l'en
     * retire, quand l'agent est en veille) avant d'écrire notre état, et l'opérateur doit le savoir. Notre état local n'a alors pas bougé (`releaseControl`
     * écrit après Meta) : l'écran continue d'annoncer que l'opérateur tient le fil, ce qui est vrai.
     */
    let owner: 'app_workflow' | 'mba' | 'aucun_numero';
    try {
      owner = await deps.releaseControl(tenant, ctx.waId, parLaSession(req));
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`release: Meta a refusé le changement de main (${tenant}/${ctx.waId}):`, messageDe(err));
      // Un fil que l'agent de Meta tient en veille : Meta a refusé de le lui reprendre (`rendreLaMain`), il le garde.
      if (err instanceof AgentDeMetaGardeLeFil) {
        return reply.code(409).send({ error: 'L’agent de Meta garde la conversation : Meta a refusé de la lui reprendre. Réessayez dans un instant.' });
      }
      return reply.code(409).send({ error: 'Meta n’a pas repris la conversation. Elle reste de votre côté, réessayez dans un instant.' });
    }
    // Même règle que le balayage : un agent qui ne peut pas répondre ne s'annonce pas, et « Automatique » sortirait
    // la conversation d'« À traiter ». Rien n'a été écrit.
    if (owner === 'aucun_numero') {
      return reply.code(409).send({ error: 'Aucun numéro WhatsApp n’est connecté : l’agent de Meta ne peut pas reprendre la conversation. Elle reste de votre côté.' });
    }
    invaliderCompteurs(tenant); // le fil repart en automatique : il sort de « À traiter ».
    return reply.code(200).send({ controlOwner: owner });
  });

  // Les routes du module sont posées : l'étape de visibilité ne s'ajoute à aucune route d'un module monté après lui.
  poserVisibilite = false;
}
