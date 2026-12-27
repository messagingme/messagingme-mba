import type { EtatDuFil } from '../chat-site/lecture.pg';
import { EN_LIGNE_MS } from '../chat-site/presence';
import { estAdresseDeVisiteur } from '../crm/identity';
import type { ConversationMessage, ControlOwner } from './store.pg';
import type { EtatTraduction, FilTraduit } from '../traduction/fil';
import type { CauseSansTraduction, LangueConsole } from '../traduction/traduire';
import type { VocalLu } from './transcrire';

export interface ContexteConversationInbox {
  waId: string;
  lastInboundAt: string | null;
  windowOpen: boolean;
  langueContact?: string | null;
}

export interface LectureConversationInbox {
  waId: string;
  lastInboundAt: string | null;
  windowOpen: boolean;
  langueContact: string | null;
  controlOwner: ControlOwner;
  /** Un visiteur du site : est-il là, depuis combien de secondes on l'a vu, et sur quelle page. Absent pour un numéro, ou jamais vu. */
  visiteur?: { enLigne: boolean; vuIlYaS: number; page: string | null };
  messages: ConversationMessage[];
  /** Les derniers messages d'avant la connexion, repris de WhatsApp ; seulement quand le fil est lu depuis son début. */
  repris?: ConversationMessage[];
  traductionIndisponible?: boolean;
  traductionCause?: CauseSansTraduction | 'instance';
}

/** Combien de messages repris l'écran montre au-dessus du fil : les plus récents. */
const REPRIS_A_L_ECRAN = 200;

/** Des messages de la conversation dans la langue du lecteur, et ce qui l'en a empêché : l'étape de traduction de `lire`. */
export interface MessagesTraduits {
  /** Les messages reçus, dans le même ordre, avec leur état de traduction dès qu'un traducteur a pu les voir. */
  messages: Array<ConversationMessage & Partial<EtatTraduction>>;
  traductionIndisponible: boolean;
  traductionCause?: CauseSansTraduction | 'instance';
}

export interface ConversationInboxOuverte {
  /** Lit le fil et son propriétaire après que la portée de la conversation a été prouvée. */
  lire(
    apres?: { at: string; id: string },
    cible?: LangueConsole | null,
  ): Promise<LectureConversationInbox>;
  /**
   * Traduit des messages de CETTE conversation, par l'étape même de `lire` (le crédit IA de l'espace, débité au prix
   * client, la cause quand la traduction ne se fait pas) : pour qui lit le fil par pages depuis sa fin (`get_messages`,
   * B10, livraison 8b), quand `lire` en rend le début.
   */
  traduire(messages: ConversationMessage[], cible: LangueConsole): Promise<MessagesTraduits>;
  /** Marque cette conversation comme lue ; l'identifiant et l'espace ne ressortent plus chez l'appelant. */
  marquerLue(): Promise<void>;
  /** Lit un média appartenant précisément à cette conversation. */
  lireMedia(messageId: string): Promise<{ bytes: Buffer; mime: string | null; nom?: string | null } | null>;
  /** Absente quand cette instance ne sait pas transcrire. */
  transcrire?(messageId: string, cible?: LangueConsole | null): Promise<VocalLu>;
}

export type OuvertureConversationInbox = (
  tenantId: string,
  conversationId: string,
) => Promise<ConversationInboxOuverte | null>;

/** La présence d'un visiteur du site (`PgLectureDuSite`). */
export interface LectureDesVisiteurs {
  etat(tenantId: string, visiteurId: string): Promise<Pick<EtatDuFil, 'vuIlYaMs' | 'page'> | null>;
}

export interface DepsOuvertureConversationInbox {
  conversations: {
    getConversationContext(conversationId: string, tenantId: string): Promise<ContexteConversationInbox | null>;
    getMessages(conversationId: string, apres?: { at: string; id: string }): Promise<ConversationMessage[]>;
    getDerniersRepris(conversationId: string, n: number): Promise<ConversationMessage[]>;
    getControlOwner(tenantId: string, waId: string): Promise<ControlOwner>;
    markConversationRead(tenantId: string, conversationId: string): Promise<void>;
  };
  visiteurs: LectureDesVisiteurs;
  lireMediaMessage(
    tenantId: string,
    messageId: string,
    conversationId?: string,
  ): Promise<{ bytes: Buffer; mime: string | null; nom?: string | null } | null>;
  transcrireMessage?(
    tenantId: string,
    messageId: string,
    conversationId?: string,
    cible?: LangueConsole | null,
  ): Promise<VocalLu>;
  traduireFil?(
    tenantId: string,
    conversationId: string,
    messages: ConversationMessage[],
    cible: LangueConsole,
  ): Promise<FilTraduit<ConversationMessage>>;
}

/**
 * Ouvre une conversation dans un espace puis enferme cette preuve de portée dans une capacité étroite.
 *
 * Le store garde ses lectures spécialisées, mais les adapters HTTP n'enchaînent plus eux-mêmes « vérifier le
 * contexte puis lire par un identifiant nu ». Toutes les méthodes restent appelées sur leur objet : une classe
 * PostgreSQL qui lit `this.pool` ne perd jamais son receveur.
 */
export function creerOuvertureConversationInbox(deps: DepsOuvertureConversationInbox): OuvertureConversationInbox {
  return async (tenantId, conversationId) => {
    const contexte = await deps.conversations.getConversationContext(conversationId, tenantId);
    if (contexte === null) return null;

    // Sans traducteur sur l'instance, la cause est `instance` : rien à faire côté client.
    const traduire = async (messages: ConversationMessage[], cible: LangueConsole): Promise<MessagesTraduits> => {
      // 🔴 Un e-mail ne se traduit pas : la traduction se range sur `conversation_messages`, où il n'est pas, donc elle serait repayée
      // à chaque lecture du fil.
      const traduit = deps.traduireFil ? await deps.traduireFil(tenantId, conversationId, messages.filter((m) => m.channel !== 'email'), cible) : null;
      const traductionCause = traduit === null ? 'instance' : traduit.indisponible ?? undefined;
      const parId = new Map((traduit?.messages ?? []).map((m) => [m.id, m] as const));
      return {
        messages: messages.map((m) => parId.get(m.id) ?? m),
        traductionIndisponible: traductionCause !== undefined,
        ...(traductionCause !== undefined ? { traductionCause } : {}),
      };
    };

    return {
      async lire(apres, cible = null) {
        const [messages, repris, visiteur] = await Promise.all([
          deps.conversations.getMessages(conversationId, apres),
          apres === undefined ? deps.conversations.getDerniersRepris(conversationId, REPRIS_A_L_ECRAN) : [],
          estAdresseDeVisiteur(contexte.waId) ? deps.visiteurs.etat(tenantId, contexte.waId) : null,
        ]);
        const vu = visiteur?.vuIlYaMs ?? null;
        const traduction = cible !== null ? await traduire(messages, cible) : null;

        return {
          waId: contexte.waId,
          windowOpen: contexte.windowOpen,
          lastInboundAt: contexte.lastInboundAt,
          langueContact: contexte.langueContact ?? null,
          controlOwner: await deps.conversations.getControlOwner(tenantId, contexte.waId),
          ...(vu !== null ? { visiteur: { enLigne: vu < EN_LIGNE_MS, vuIlYaS: Math.round(vu / 1000), page: visiteur!.page } } : {}),
          messages: traduction?.messages ?? messages,
          ...(repris.length > 0 ? { repris } : {}),
          ...(traduction !== null ? { traductionIndisponible: traduction.traductionIndisponible } : {}),
          ...(traduction?.traductionCause !== undefined ? { traductionCause: traduction.traductionCause } : {}),
        };
      },
      traduire,
      marquerLue: () => deps.conversations.markConversationRead(tenantId, conversationId),
      lireMedia: (messageId) => deps.lireMediaMessage(tenantId, messageId, conversationId),
      ...(deps.transcrireMessage
        ? { transcrire: (messageId: string, cible?: LangueConsole | null) => deps.transcrireMessage!(tenantId, messageId, conversationId, cible) }
        : {}),
    };
  };
}
