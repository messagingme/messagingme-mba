import Fastify, { type FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import { registerAgence, type AgenceRouteDeps } from '../src/http/agence';
import { monterAvecEtapeEspace } from '../src/http/scope';
import { refus } from '../src/lib/issue';
import { ESPACE_MARCHAND } from '../src/stripe/agence';

/** DEVENIR UNE AGENCE SANS PAYER (0384) : un clic, une seule agence, aucune carte. */
const T1 = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';

async function monter(o: { enVente?: boolean; refus?: AgenceRouteDeps['refus']; ouvrir?: 'ouverte' | 'existante' | 'marchand' } = {}) {
  const gestes: string[] = [];
  const deps: AgenceRouteDeps = {
    enVente: async () => o.enVente ?? true,
    agence: async () => null,
    abonnement: async () => null,
    clientsFactures: async () => [],
    historique: async () => { throw new Error('ouvrir une agence ne lit pas son historique'); },
    refus: o.refus ?? (async () => null),
    ouvrir: async (t) => { gestes.push(`ouvrir ${t}`); return o.ouvrir ?? 'ouverte'; },
    prevenir: () => { gestes.push('prevenir'); },
    payer: async () => { throw new Error('ouvrir une agence ne demande aucune carte'); },
    portail: async () => { throw new Error('ouvrir une agence ne demande aucune carte'); },
    invaliderOffre: () => { gestes.push('invalider'); },
    audit: async (_t, _a, action) => { gestes.push(action); },
  };
  const app = Fastify({ logger: false });
  const session = async (req: FastifyRequest): Promise<void> => { (req as { auth?: unknown }).auth = { tenantId: T1, userId: 'u1', role: 'admin' }; };
  monterAvecEtapeEspace(app, () => registerAgence(app, deps, session));
  await app.ready();
  const res = await app.inject({ method: 'POST', url: `/tenants/${T1}/agence/ouvrir`, payload: {} });
  await app.close();
  return { statut: res.statusCode, corps: res.json<{ code?: string }>(), gestes };
}

describe('ouvrir son agence', () => {
  it('🔴 gratuite et sans carte : ouverte, tracée, l’équipe prévenue, et la console la voit tout de suite', async () => {
    expect(await monter()).toEqual({ statut: 200, corps: { ouverte: true }, gestes: [`ouvrir ${T1}`, 'invalider', 'agence.ouverte', 'prevenir'] });
  });

  it('un second clic ne trace et ne prévient de rien', async () => {
    expect(await monter({ ouvrir: 'existante' })).toEqual({ statut: 200, corps: { ouverte: true }, gestes: [`ouvrir ${T1}`, 'invalider'] });
  });

  it('🔴 l’offre pas en vente, un refus ou l’espace d’un client d’agence : rien ne s’ouvre', async () => {
    const ferme = await monter({ enVente: false });
    expect([ferme.statut >= 400, ferme.gestes]).toEqual([true, []]);
    const refuse = await monter({ refus: async () => refus(409, 'non', { code: 'offre_manuelle' }) });
    expect([refuse.statut, refuse.corps.code, refuse.gestes]).toEqual([409, 'offre_manuelle', []]);
    const pris = await monter({ ouvrir: 'marchand' });
    expect([pris.statut, pris.corps.code]).toEqual([ESPACE_MARCHAND.statut, 'espace_marchand']);
    expect(pris.gestes).not.toContain('agence.ouverte');
  });
});

describe('la facturation d’une agence', () => {
  const lire = async (chemin: string, o: Partial<AgenceRouteDeps>) => {
    const app = Fastify({ logger: false });
    const session = async (req: FastifyRequest): Promise<void> => { (req as { auth?: unknown }).auth = { tenantId: T1, userId: 'u1', role: 'admin' }; };
    monterAvecEtapeEspace(app, () => registerAgence(app, { ...inerte, ...o }, session));
    await app.ready();
    const res = await app.inject({ method: 'GET', url: `/tenants/${T1}/agence${chemin}` });
    await app.close();
    return { statut: res.statusCode, corps: res.json<Record<string, unknown>>() };
  };
  const inerte: AgenceRouteDeps = {
    enVente: async () => true, agence: async () => null, abonnement: async () => null, refus: async () => null, clientsFactures: async () => [],
    historique: async () => ({ entries: [], suite: null }), ouvrir: async () => 'ouverte', prevenir: () => {}, invaliderOffre: () => {}, audit: async () => {},
    payer: async () => refus(503, 'non'), portail: async () => refus(503, 'non'),
  };

  it('🔴 chaque client payé, avec SON prix : le premier au prix normal, les suivants au tarif agence', async () => {
    const depuis = new Date('2026-12-02T10:00:00Z');
    const r = await lire('', { clientsFactures: async () => [
      { id: 'a', nom: 'Marie', formule: 'pro', premier: true, depuis }, { id: 'b', nom: 'Zoé', formule: 'pro', premier: false, depuis }, { id: 'c', nom: 'Léa', formule: 'solo', premier: false, depuis },
    ] });
    expect((r.corps.clients as Array<{ centimes: number }>).map((c) => c.centimes)).toEqual([4_900, 3_000, 1_000]);
  });

  it('🔴 l’historique est celui de l’espace de la session, sur la période demandée ; une date illisible est refusée', async () => {
    const demandes: unknown[] = [];
    const historique: AgenceRouteDeps['historique'] = async (t, p) => { demandes.push([t, p]); return { entries: [], suite: null }; };
    expect((await lire('/historique?depuis=2026-12-01T00:00:00.000Z', { historique })).statut).toBe(200);
    expect(demandes).toEqual([[T1, { depuis: new Date('2026-12-01T00:00:00Z') }]]);
    expect((await lire('/historique?depuis=hier', { historique })).statut).toBe(400);
    expect(demandes).toHaveLength(1);
  });
});
