import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { CONTENU_RCS, OUTILS_RCS, type DepsRcsMcp } from '../src/mcp/outils-rcs';
import type { DepsMcp, OutilMcp } from '../src/mcp/outils';
import { RefusOutil } from '../src/mcp/saisie';
import type { RcsChannelInfo, RcsChannelCheck } from '../src/rcs/channel-info';
import type { RcsMessage } from '../src/rcs/message-store.pg';
import { rcsOutboundSchema } from '../src/rcs/schema';
import type { RcsOutbound } from '../src/rcs/types';
import { aplatir, ecarts } from './parite/schemas';

/**
 * LES SEPT OUTILS RCS DE CLAUDE (lot 7 du CSM virtuel, livraison 7.6), devant un canal et une bibliothèque en mémoire,
 * rangés par espace comme en base : la clé essayée avant d'être gardée, jamais rendue ; le journal de l'espace tenu comme
 * par l'Accueil ; le contenu jugé par le schéma de la bibliothèque, et annoncé avec chacune de ses bornes. Leur fonction
 * d'offre (`rcs`) et leurs annotations sont tenues par `tests/mcp-serveur.test.ts`.
 */
const T = '11111111-1111-4111-8111-111111111111';
const AUTRE = '22222222-2222-4222-8222-222222222222';
const MOI = { userId: 'u-admin', autorisationId: 'aut-1' };
const CLE = 'cle-rcs-0123456789';
const outil = (nom: string): OutilMcp => OUTILS_RCS.find((o) => o.nom === nom)!;
const CANAL: RcsChannelInfo = {
  channelId: 'ch-1', name: 'CANAL RCS', agentName: 'Messaging Me', flow: 'production',
  dailyLimit: 1000, dailyUsed: 3, monthlyLimit: 20000, monthlyUsed: 40,
};
const TEXTE: RcsOutbound = { kind: 'text', text: 'Bonjour, votre rendez-vous est confirmé.', suggestions: [{ kind: 'reply', text: 'Merci', postbackData: 'merci' }] };

function monter() {
  const canaux = new Map<string, { agentId: string; brandName: string; displayName: string | null; status: string; checkedAt: string | null }>();
  const activations: Array<{ tenant: string; cle: string }> = [];
  const journal: Array<{ tenant: string; userId: string | null; action: string }> = [];
  const verifier = async (cle: string): Promise<RcsChannelCheck> => {
    if (cle === CLE) return { ok: true, channel: CANAL };
    if (cle === 'cle-sms') return { ok: false, reason: 'no_rcs_channel', detail: 'Cette clé ne donne pas accès à un canal RCS.' };
    if (cle === 'cle-panne') return { ok: false, reason: 'unreachable', detail: 'smsmode a répondu 503.' };
    return { ok: false, reason: 'invalid_key', detail: 'Clé refusée par smsmode.' };
  };
  const messages = new Map<string, RcsMessage & { tenant: string }>();
  let n = 0;
  /** L'index unique `rcs_messages_tenant_name` : un nom pris par un autre message de l'espace lève un `23505`, comme Postgres. */
  const unique = (t: string, name: string, sauf?: string) => {
    if ([...messages.values()].some((m) => m.tenant === t && m.name === name && m.id !== sauf)) {
      throw Object.assign(new Error('duplicate key value violates unique constraint "rcs_messages_tenant_name"'), { code: '23505' });
    }
  };
  const rcs: DepsRcsMcp = {
    canal: {
      agents: {
        etatPour: async (t) => canaux.get(t) ?? null,
        desactiver: async (t) => canaux.delete(t),
      },
      verifier,
      activer: async (t, c, cle) => {
        activations.push({ tenant: t, cle });
        canaux.set(t, { agentId: c.channelId, brandName: c.agentName, displayName: c.name, status: 'active', checkedAt: '2026-12-08T10:00:00.000Z' });
      },
      audit: async (t, acteur, action) => { journal.push({ tenant: t, userId: acteur.userId, action }); },
    },
    messages: {
      list: async (t) => [...messages.values()].filter((m) => m.tenant === t).map(({ tenant: _t, ...m }) => m),
      create: async (t, name, content) => {
        unique(t, name);
        n += 1;
        const id = `00000000-0000-4000-8000-00000000000${n}`;
        const m = { id, name, content, createdAt: '2026-12-08T10:00:00.000Z', updatedAt: '2026-12-08T10:00:00.000Z', tenant: t };
        messages.set(id, m);
        return { id, name, content, createdAt: m.createdAt, updatedAt: m.updatedAt };
      },
      update: async (t, id, name, content) => {
        const m = messages.get(id);
        if (!m || m.tenant !== t) return false;
        unique(t, name, id);
        messages.set(id, { ...m, name, content });
        return true;
      },
      remove: async (t, id) => {
        const m = messages.get(id);
        if (!m || m.tenant !== t) return false;
        return messages.delete(id);
      },
    },
  };
  return { deps: { rcs } as unknown as DepsMcp, canaux, activations, journal, messages };
}

describe('le canal RCS depuis Claude', () => {
  it('get_rcs_channel : rien de connecté, puis le canal tel que l’Accueil le montre, jamais la clé', async () => {
    const m = monter();
    expect(await outil('get_rcs_channel').executer(m.deps, T, {}, MOI)).toEqual({ connected: false, channel: null });
    await outil('connect_rcs_channel').executer(m.deps, T, { api_key: CLE }, MOI);
    const lu = await outil('get_rcs_channel').executer(m.deps, T, {}, MOI);
    expect(lu).toMatchObject({ connected: true, channel: { agent_id: 'ch-1', brand_name: 'Messaging Me', status: 'active' } });
    expect(JSON.stringify(lu)).not.toContain(CLE);
  });

  it('🔴 connect_rcs_channel : la clé essayée puis gardée (rognée), jamais rendue, et le journal dit qui l’a fait', async () => {
    const m = monter();
    const r = await outil('connect_rcs_channel').executer(m.deps, T, { api_key: `  ${CLE}  ` }, MOI);
    expect(m.activations).toEqual([{ tenant: T, cle: CLE }]);
    expect(r).toMatchObject({ connected: true, channel: { name: 'CANAL RCS', agent_name: 'Messaging Me', daily_limit: 1000 } });
    expect(JSON.stringify(r)).not.toContain(CLE);
    expect(m.journal).toEqual([{ tenant: T, userId: MOI.userId, action: 'rcs.canal_active' }]);
  });

  it('🔴 une clé refusée ne touche à rien et dit pourquoi ; le fournisseur injoignable est une panne passagère', async () => {
    const m = monter();
    for (const [cle, code, cause] of [['cle-sms', 'invalid_args', 'no_rcs_channel'], ['fausse', 'invalid_args', 'invalid_key'], ['cle-panne', 'unavailable', 'unreachable']] as const) {
      const refus = await outil('connect_rcs_channel').executer(m.deps, T, { api_key: cle }, MOI).catch((e: unknown) => e);
      expect(refus, cle).toBeInstanceOf(RefusOutil);
      expect(refus, cle).toMatchObject({ code, precisions: { cause } });
      expect(String((refus as Error).message), cle).not.toContain(cle);
    }
    expect(m.activations).toEqual([]);
    expect(m.journal).toEqual([]);
    expect(m.canaux.size).toBe(0);
  });

  it('une clé vide ou démesurée est refusée avant tout appel', async () => {
    const m = monter();
    for (const api_key of ['', '   ', 'x'.repeat(501), 42]) {
      await expect(outil('connect_rcs_channel').executer(m.deps, T, { api_key }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    }
    expect(m.activations).toEqual([]);
  });

  it('disconnect_rcs_channel : coupe le canal de l’espace seul, une fois au journal ; rejouée, elle ne change rien', async () => {
    const m = monter();
    await outil('connect_rcs_channel').executer(m.deps, T, { api_key: CLE }, MOI);
    await outil('connect_rcs_channel').executer(m.deps, AUTRE, { api_key: CLE }, MOI);
    expect(await outil('disconnect_rcs_channel').executer(m.deps, T, {}, MOI)).toEqual({ disconnected: true, was_connected: true });
    expect(await outil('disconnect_rcs_channel').executer(m.deps, T, {}, MOI)).toEqual({ disconnected: true, was_connected: false });
    expect(m.journal.filter((j) => j.action === 'rcs.canal_desactive')).toEqual([{ tenant: T, userId: MOI.userId, action: 'rcs.canal_desactive' }]);
    expect(m.canaux.has(AUTRE)).toBe(true);
  });
});

describe('la bibliothèque de messages RCS depuis Claude', () => {
  it('créer, lister, remplacer puis supprimer, comme la page Messages RCS', async () => {
    const m = monter();
    const cree = await outil('create_rcs_message').executer(m.deps, T, { name: '  Confirmation  ', content: TEXTE }, MOI) as { message: { id: string } };
    expect(cree.message).toMatchObject({ name: 'Confirmation', content: TEXTE });
    const id = cree.message.id;
    expect(await outil('list_rcs_messages').executer(m.deps, T, {}, MOI)).toMatchObject({ messages: [{ id, name: 'Confirmation' }] });
    const carte: RcsOutbound = { kind: 'card', card: { title: 'Votre visite', mediaUrl: 'https://exemple.fr/visite.jpg', mediaHeight: 'TALL' } };
    expect(await outil('update_rcs_message').executer(m.deps, T, { id, name: 'Visite', content: carte }, MOI)).toEqual({ updated: true, id });
    expect(m.messages.get(id)).toMatchObject({ name: 'Visite', content: carte });
    expect(await outil('delete_rcs_message').executer(m.deps, T, { id }, MOI)).toEqual({ deleted: true, id });
    await expect(outil('delete_rcs_message').executer(m.deps, T, { id }, MOI)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('🔴 un message d’un autre espace est introuvable : ni lu, ni remplacé, ni supprimé', async () => {
    const m = monter();
    const cree = await outil('create_rcs_message').executer(m.deps, AUTRE, { name: 'Ailleurs', content: TEXTE }, MOI) as { message: { id: string } };
    const id = cree.message.id;
    expect(await outil('list_rcs_messages').executer(m.deps, T, {}, MOI)).toEqual({ messages: [] });
    await expect(outil('update_rcs_message').executer(m.deps, T, { id, name: 'Pris', content: TEXTE }, MOI)).rejects.toMatchObject({ code: 'not_found' });
    await expect(outil('delete_rcs_message').executer(m.deps, T, { id }, MOI)).rejects.toMatchObject({ code: 'not_found' });
    expect(m.messages.get(id)).toMatchObject({ name: 'Ailleurs' });
  });

  it('🔴 un contenu que la bibliothèque refuse l’est ici, avec son chemin ; rien n’est écrit', async () => {
    const m = monter();
    const refuses: Array<[unknown, string]> = [
      [{ kind: 'card', card: { description: 'Ni titre ni image' } }, 'content.card'],
      [{ kind: 'text', text: 'x'.repeat(3073) }, 'content.text'],
      [{ kind: 'carousel', cards: [{ title: 'Une seule' }] }, 'content.cards'],
      [{ kind: 'text', text: 'Boutons', suggestions: [{ kind: 'reply', text: 'Un libellé beaucoup trop long pour RCS', postbackData: 'p' }] }, 'content.suggestions.0.text'],
      [{ kind: 'video', text: 'inconnu' }, 'content.kind'],
    ];
    for (const [content, chemin] of refuses) {
      const refus = await outil('create_rcs_message').executer(m.deps, T, { name: 'Essai', content }, MOI).catch((e: unknown) => e);
      expect(refus, chemin).toMatchObject({ code: 'invalid_args' });
      expect(String((refus as Error).message), chemin).toContain(`« ${chemin}`);
    }
    expect(m.messages.size).toBe(0);
  });

  it('🔴 un nom déjà pris dans l’espace : un refus qui le dit, jamais une panne (relecture de la 7.6) ; ailleurs, il est libre', async () => {
    const m = monter();
    await outil('create_rcs_message').executer(m.deps, T, { name: 'Confirmation', content: TEXTE }, MOI);
    const autre = await outil('create_rcs_message').executer(m.deps, T, { name: 'Relance', content: TEXTE }, MOI) as { message: { id: string } };
    for (const appel of [
      () => outil('create_rcs_message').executer(m.deps, T, { name: 'Confirmation', content: TEXTE }, MOI),
      () => outil('update_rcs_message').executer(m.deps, T, { id: autre.message.id, name: 'Confirmation', content: TEXTE }, MOI),
    ]) {
      const refus = await appel().catch((e: unknown) => e);
      expect(refus).toBeInstanceOf(RefusOutil);
      expect(refus).toMatchObject({ code: 'conflict', message: expect.stringContaining('« Confirmation »') });
    }
    expect((await outil('create_rcs_message').executer(m.deps, AUTRE, { name: 'Confirmation', content: TEXTE }, MOI) as { message: object }).message).toBeDefined();
  });

  it('un contenu stocké que le schéma ne reconnaît plus le dit, au lieu de passer pour un message valide', async () => {
    const m = monter();
    const ancien = '00000000-0000-4000-8000-0000000000aa';
    m.messages.set(ancien, { id: ancien, name: 'Ancien', content: null, createdAt: '2026-09-01T10:00:00.000Z', updatedAt: '2026-09-01T10:00:00.000Z', tenant: T });
    expect(await outil('list_rcs_messages').executer(m.deps, T, {}, MOI)).toEqual({
      messages: [{ id: ancien, name: 'Ancien', content: null, content_unreadable: true, created_at: '2026-09-01T10:00:00.000Z', updated_at: '2026-09-01T10:00:00.000Z' }],
    });
  });

  it('un nom vide ou démesuré, un identifiant qui n’en est pas un : refusés avant tout appel', async () => {
    const m = monter();
    for (const name of ['', '   ', 'x'.repeat(121)]) {
      await expect(outil('create_rcs_message').executer(m.deps, T, { name, content: TEXTE }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    }
    await expect(outil('delete_rcs_message').executer(m.deps, T, { id: 'pas-un-id' }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    expect(m.messages.size).toBe(0);
  });
});

describe('🔴 le contenu annoncé à Claude porte chaque borne de la bibliothèque', () => {
  it('la mise à plat de `rcsOutboundSchema` et celle du schéma annoncé ne diffèrent en rien', () => {
    const zod = aplatir(z.toJSONSchema(rcsOutboundSchema, { io: 'input', unrepresentable: 'any' }), { formes: true });
    const annonce = aplatir(CONTENU_RCS, { formes: true });
    expect(zod.size).toBeGreaterThan(20);
    expect(ecarts(zod, annonce)).toEqual([]);
  });

  it('les deux outils qui le prennent annoncent le même', () => {
    for (const nom of ['create_rcs_message', 'update_rcs_message']) {
      expect(outil(nom).entree.properties.content, nom).toBe(CONTENU_RCS);
    }
  });
});
