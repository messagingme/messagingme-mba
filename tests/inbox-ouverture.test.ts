import { describe, expect, it } from 'vitest';
import {
  creerOuvertureConversationInbox,
  type ContexteConversationInbox,
  type DepsOuvertureConversationInbox,
  type LectureDesVisiteurs,
} from '../src/inbox/ouverture';
import type { ConversationMessage, ControlOwner } from '../src/inbox/store.pg';

const MESSAGE: ConversationMessage = {
  id: 'm1',
  direction: 'in',
  type: 'text',
  body: 'Hola',
  buttonPayload: null,
  createdAt: '2026-10-25T10:00:00.000Z',
};

type ConversationsOuverture = DepsOuvertureConversationInbox['conversations'];

/**
 * Même forme que le store PostgreSQL : chaque méthode lit `this`. Une méthode détachée ferait donc échouer ces tests,
 * comme la connexion Google lors de l'incident du 21 octobre.
 */
class ConversationsClasse implements ConversationsOuverture {
  readonly appels: string[] = [];
  contexte: ContexteConversationInbox | null = {
    waId: '33611',
    lastInboundAt: '2026-10-25T09:00:00.000Z',
    windowOpen: true,
    langueContact: 'es',
  };
  owner: ControlOwner = 'mba';

  async getConversationContext(conversationId: string, tenantId: string) {
    this.appels.push(`contexte:${tenantId}:${conversationId}`);
    return this.contexte;
  }

  /** Ce que le fil rend ; par défaut, un message WhatsApp. */
  fil: ConversationMessage[] = [MESSAGE];
  async getMessages(conversationId: string, apres?: { at: string; id: string }) {
    this.appels.push(`messages:${conversationId}:${apres?.at ?? '-'}:${apres?.id ?? '-'}`);
    return this.fil;
  }

  repris: ConversationMessage[] = [];
  async getDerniersRepris(conversationId: string, n: number) {
    this.appels.push(`repris:${conversationId}:${n}`);
    return this.repris;
  }

  async getControlOwner(tenantId: string, waId: string) {
    this.appels.push(`main:${tenantId}:${waId}`);
    return this.owner;
  }

  async markConversationRead(tenantId: string, conversationId: string) {
    this.appels.push(`lu:${tenantId}:${conversationId}`);
  }
}

/** Comme `PgLectureDuSite`, appelée sur son objet. */
class VisiteursClasse implements LectureDesVisiteurs {
  readonly appels: string[] = [];
  constructor(private readonly vu: { vuIlYaMs: number | null; page: string | null } | null) {}
  async etat(tenantId: string, visiteurId: string) {
    this.appels.push(`${tenantId}:${visiteurId}`);
    return this.vu;
  }
}

function monter(o: {
  conversations?: ConversationsClasse;
  visiteurs?: VisiteursClasse;
  traduireFil?: DepsOuvertureConversationInbox['traduireFil'];
  avecTranscription?: boolean;
} = {}) {
  const conversations = o.conversations ?? new ConversationsClasse();
  const medias: string[] = [];
  const transcriptions: string[] = [];
  const visiteurs = o.visiteurs ?? new VisiteursClasse(null);
  const ouvrir = creerOuvertureConversationInbox({
    conversations,
    visiteurs,
    lireMediaMessage: async (tenant, message, conversation) => {
      medias.push(`${tenant}:${conversation}:${message}`);
      return { bytes: Buffer.from('image'), mime: 'image/jpeg', nom: 'photo.jpg' };
    },
    ...(o.avecTranscription ? {
      transcrireMessage: async (tenant, message, conversation, cible) => {
        transcriptions.push(`${tenant}:${conversation}:${message}:${cible ?? '-'}`);
        return { texte: 'bonjour', deja: false, langue: 'fr', traduction: null };
      },
    } : {}),
    ...(o.traduireFil ? { traduireFil: o.traduireFil } : {}),
  });
  return { ouvrir, conversations, visiteurs, medias, transcriptions };
}

describe('ouverture d’une conversation Inbox', () => {
  it('une conversation inconnue de cet espace ne rend aucune capacité', async () => {
    const conversations = new ConversationsClasse();
    conversations.contexte = null;
    const { ouvrir } = monter({ conversations });

    expect(await ouvrir('t-autre', 'c1')).toBeNull();
    expect(conversations.appels).toEqual(['contexte:t-autre:c1']);
  });

  it('🔴 un e-mail du fil ne part jamais au traducteur (sa traduction ne se rangerait nulle part) et garde sa place', async () => {
    const conversations = new ConversationsClasse();
    const email: ConversationMessage = {
      ...MESSAGE, id: 'e1', type: 'email', channel: 'email', body: 'Hola, gracias por el presupuesto.',
      email: { sujet: 'Re: Presupuesto', expediteur: 'cliente@exemple.es', texteEntier: null, pieces: [] },
    };
    conversations.fil = [email, MESSAGE];
    const envoyes: string[][] = [];
    const { ouvrir } = monter({
      conversations,
      traduireFil: async (_t, _c, messages) => {
        envoyes.push(messages.map((m) => m.id));
        return { indisponible: null, messages: messages.map((m) => ({ ...m, affiche: 'Bonjour', traduit: true, traductionEchouee: false })) };
      },
    });
    const lu = await (await ouvrir('t1', 'c1'))?.lire(undefined, 'fr');
    expect(envoyes).toEqual([[MESSAGE.id]]);
    expect(lu?.messages).toEqual([email, { ...MESSAGE, affiche: 'Bonjour', traduit: true, traductionEchouee: false }]);
  });

  it('lit le contexte, le curseur exact, le propriétaire et la traduction derrière une seule capacité', async () => {
    const traductions: string[] = [];
    const { ouvrir, conversations } = monter({
      traduireFil: async (tenant, conversation, messages, cible) => {
        traductions.push(`${tenant}:${conversation}:${cible}:${messages[0]?.id}`);
        return {
          indisponible: null,
          messages: messages.map((m) => ({ ...m, affiche: 'Bonjour', traduit: true, traductionEchouee: false })),
        };
      },
    });
    const conversation = await ouvrir('t1', 'c1');
    const apres = { at: '2026-10-25T10:00:00.123456Z', id: 'm0' };

    expect(await conversation?.lire(apres, 'fr')).toEqual({
      waId: '33611',
      lastInboundAt: '2026-10-25T09:00:00.000Z',
      windowOpen: true,
      langueContact: 'es',
      controlOwner: 'mba',
      messages: [{ ...MESSAGE, affiche: 'Bonjour', traduit: true, traductionEchouee: false }],
      traductionIndisponible: false,
    });
    expect(conversations.appels).toEqual([
      'contexte:t1:c1',
      `messages:c1:${apres.at}:${apres.id}`,
      'main:t1:33611',
    ]);
    expect(traductions).toEqual(['t1:c1:fr:m1']);
  });

  it('un visiteur du site : s’il est là, depuis quand il ne l’est plus, et sur quelle page ; jamais lu pour un numéro', async () => {
    const VISITEUR = `site_${'a1'.repeat(16)}`;
    const lire = async (waId: string, vu: { vuIlYaMs: number | null; page: string | null } | null) => {
      const conversations = new ConversationsClasse();
      conversations.contexte = { waId, lastInboundAt: null, windowOpen: true };
      const { ouvrir, visiteurs } = monter({ conversations, visiteurs: new VisiteursClasse(vu) });
      return { visiteur: (await (await ouvrir('t1', 'c1'))!.lire()).visiteur, appels: visiteurs.appels };
    };
    expect(await lire(VISITEUR, { vuIlYaMs: 20_400, page: '/canapes/lin' })).toEqual({ visiteur: { enLigne: true, vuIlYaS: 20, page: '/canapes/lin' }, appels: [`t1:${VISITEUR}`] });
    expect((await lire(VISITEUR, { vuIlYaMs: 240_000, page: null })).visiteur).toEqual({ enLigne: false, vuIlYaS: 240, page: null });
    // Jamais vu (il a écrit avant cette mesure) : on n'en dit rien, plutôt que « parti ».
    expect((await lire(VISITEUR, { vuIlYaMs: null, page: null })).visiteur).toBeUndefined();
    expect(await lire('33611', { vuIlYaMs: 1_000, page: '/' })).toEqual({ visiteur: undefined, appels: [] });
  });

  it('🔴 les messages repris de WhatsApp : avec le fil entier, à part et sans traduction payée ; jamais sur un delta', async () => {
    const traduits: string[] = [];
    const { ouvrir, conversations } = monter({
      traduireFil: async (_tenant, _conversation, messages) => {
        traduits.push(...messages.map((m) => m.id));
        return { indisponible: null, messages: messages.map((m) => ({ ...m, affiche: m.body ?? '', traduit: false, traductionEchouee: false })) };
      },
    });
    const ANCIEN: ConversationMessage = { ...MESSAGE, id: 'r1', body: 'Il y a trois semaines', createdAt: '2026-10-01T10:00:00.000Z', repris: true };
    conversations.repris = [ANCIEN];
    const conversation = await ouvrir('t1', 'c1');

    const entier = await conversation?.lire(undefined, 'fr');
    expect(entier?.repris).toEqual([ANCIEN]);
    expect(entier?.messages.map((m) => m.id)).toEqual(['m1']);
    expect(traduits).toEqual(['m1']);
    expect(await conversation?.lire({ at: '2026-10-25T10:00:00.123456Z', id: 'm1' })).not.toHaveProperty('repris');
    conversations.repris = [];
    expect(await conversation?.lire()).not.toHaveProperty('repris');
  });

  it('sans traducteur, rend le fil original avec la dégradation explicite', async () => {
    const { ouvrir } = monter();
    const conversation = await ouvrir('t1', 'c1');

    expect(await conversation?.lire(undefined, 'en')).toMatchObject({
      messages: [MESSAGE],
      traductionIndisponible: true,
      traductionCause: 'instance',
    });
    expect(await conversation?.lire()).not.toHaveProperty('traductionIndisponible');
  });

  it('enferme espace et conversation pour le marquage, le média et la transcription', async () => {
    const { ouvrir, conversations, medias, transcriptions } = monter({ avecTranscription: true });
    const conversation = await ouvrir('t1', 'c1');

    await conversation?.marquerLue();
    expect((await conversation?.lireMedia('m-media'))?.nom).toBe('photo.jpg');
    expect(await conversation?.transcrire?.('m-vocal', 'fr')).toMatchObject({ texte: 'bonjour' });
    expect(conversations.appels).toContain('lu:t1:c1');
    expect(medias).toEqual(['t1:c1:m-media']);
    expect(transcriptions).toEqual(['t1:c1:m-vocal:fr']);
  });

  it('n’expose aucune transcription quand elle n’est pas configurée', async () => {
    const conversation = await monter().ouvrir('t1', 'c1');
    expect(conversation?.transcrire).toBeUndefined();
  });
});
