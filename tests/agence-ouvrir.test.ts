import Fastify, { type FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import { ESPACE_MARCHAND } from '../src/agences/ouverture';
import { microEurDe, type EtatDuCompte, type MoisPaye } from '../src/agences/prix';
import { registerAgence, type AgenceRouteDeps } from '../src/http/agence';
import { monterAvecEtapeEspace } from '../src/http/scope';
import { refus } from '../src/lib/issue';

/** DEVENIR UNE AGENCE SANS PAYER (0384) : un clic, une seule agence. */
const T1 = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';

async function monter(o: { enVente?: boolean; refus?: AgenceRouteDeps['refus']; ouvrir?: 'ouverte' | 'existante' | 'marchand' } = {}) {
  const gestes: string[] = [];
  const deps: AgenceRouteDeps = {
    enVente: async () => o.enVente ?? true,
    agence: async () => null,
    choisirOption: async () => { throw new Error('ouvrir une agence ne prend aucune option'); },
    compte: async () => null,
    historique: async () => { throw new Error('ouvrir une agence ne lit pas son historique'); },
    couts: async () => { throw new Error('ouvrir une agence ne lit pas ses coûts'); },
    refus: o.refus ?? (async () => null),
    ouvrir: async (t) => { gestes.push(`ouvrir ${t}`); return o.ouvrir ?? 'ouverte'; },
    prevenir: () => { gestes.push('prevenir'); },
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
  it('🔴 gratuite : ouverte, tracée, l’équipe prévenue, et la console la voit tout de suite', async () => {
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
  const lire = async (chemin: string, o: Partial<AgenceRouteDeps>, corps?: object) => {
    const app = Fastify({ logger: false });
    const session = async (req: FastifyRequest): Promise<void> => { (req as { auth?: unknown }).auth = { tenantId: T1, userId: 'u1', role: 'admin' }; };
    monterAvecEtapeEspace(app, () => registerAgence(app, { ...inerte, ...o }, session));
    await app.ready();
    const url = `/tenants/${T1}/agence${chemin}`;
    const res = await app.inject(corps === undefined ? { method: 'GET', url } : { method: 'POST', url, payload: corps });
    await app.close();
    return { statut: res.statusCode, corps: res.json<Record<string, unknown>>() };
  };
  const inerte: AgenceRouteDeps = {
    enVente: async () => true, agence: async () => null, refus: async () => null, compte: async () => null,
    historique: async () => ({ entries: [], suite: null }), ouvrir: async () => 'ouverte', prevenir: () => {}, invaliderOffre: () => {}, audit: async () => {},
    choisirOption: async () => true, couts: async () => [],
  };

  const FIN = new Date('2027-05-10T10:00:00Z');
  const paye = (vendu: MoisPaye['vendu'], nom: string | null = null): MoisPaye => ({ id: JSON.stringify(vendu), vendu, nom, depuis: new Date('2027-04-10T10:00:00Z'), payeJusquAu: FIN });
  const compte = (o: Partial<EtatDuCompte> = {}) => async (): Promise<EtatDuCompte> => ({
    tenantId: T1, suspendue: false, soldeMicroEur: microEurDe(5_000), options: [], clients: [], vivants: [], iaOuverte: false, ...o,
  });

  it('🔴 le crédit, chaque client avec SON prix et sa date, celui que le crédit ne paie plus, et ce qui manque', async () => {
    const depuis = new Date('2027-04-10T10:00:00Z');
    const [a, b] = ['a', 'b'].map((l) => `${l.repeat(8)}-0000-4000-8000-000000000000`) as [string, string];
    const base = { depuis, ligne: false, ligneSansCredit: false };
    const r = await lire('', { compte: compte({
      soldeMicroEur: microEurDe(800) + 9_999,
      clients: [{ id: a, nom: 'Marie', formule: 'pro', sansCredit: false, ...base }, { id: b, nom: 'Zoé', formule: 'solo', sansCredit: true, ...base }],
      vivants: [paye({ objet: 'client', clientId: a, formule: 'pro', premier: true }, 'Marie')],
    }) });
    expect(r.corps.compte).toEqual({ soldeCentimes: 800, totalCentimes: 5_900, manque: { le: FIN.toISOString(), centimes: 4_100 }, lignes: [
      { objet: 'client', clientId: b, nom: 'Zoé', formule: 'solo', premier: false, centimes: 1_000, payeJusquAu: null, arretee: false, sansCredit: true },
      { objet: 'client', clientId: a, nom: 'Marie', formule: 'pro', premier: true, centimes: 4_900, payeJusquAu: FIN.toISOString(), arretee: false, sansCredit: false },
    ] });
  });

  it('🔴 l’historique est celui de l’espace de la session, sur la période demandée ; une date illisible est refusée', async () => {
    const demandes: unknown[] = [];
    const historique: AgenceRouteDeps['historique'] = async (t, p) => { demandes.push([t, p]); return { entries: [], suite: null }; };
    expect((await lire('/historique?depuis=2026-12-01T00:00:00.000Z', { historique })).statut).toBe(200);
    expect(demandes).toEqual([[T1, { depuis: new Date('2026-12-01T00:00:00Z') }]]);
    expect((await lire('/historique?depuis=hier', { historique })).statut).toBe(400);
    expect(demandes).toHaveLength(1);
  });

  it('🔴 ses coûts sont ceux de l’espace de la session, sur la période demandée ; une date illisible est refusée', async () => {
    const demandes: unknown[] = [];
    const ligne = { client: null, famille: 'mois' as const, poste: 'support', microEur: 100_000_000 };
    const couts: AgenceRouteDeps['couts'] = async (t, p) => { demandes.push([t, p]); return [ligne]; };
    expect(await lire('/couts?depuis=2026-12-01T00:00:00.000Z&jusqua=2027-01-01T00:00:00.000Z', { couts })).toEqual({ statut: 200, corps: { couts: [ligne] } });
    expect(demandes).toEqual([[T1, { depuis: new Date('2026-12-01T00:00:00Z'), jusqua: new Date('2027-01-01T00:00:00Z') }]]);
    expect((await lire('/couts?jusqua=demain', { couts })).statut).toBe(400);
    expect(demandes).toHaveLength(1);
  });

  const AGENCE = { nom: 'Paul', suspendue: false, options: [] };

  it('🔴 ses options : toutes proposées, et une arrêtée se lit encore, avec sa date, tant que son mois est payé', async () => {
    expect((await lire('', { agence: async () => ({ ...AGENCE, options: ['support'] }), compte: compte({ options: ['support'], vivants: [paye({ objet: 'widget' })] }) })).corps.options).toEqual([
      { option: 'support', centimes: 10_000, prise: true, payee: false, payeJusquAu: null },
      { option: 'widget', centimes: 900, prise: false, payee: true, payeJusquAu: FIN.toISOString() },
    ]);
  });

  it('🔴 une option ne se prend que dans une agence ouverte, avec le crédit de son mois ; chaque geste se trace une fois', async () => {
    const gestes: unknown[] = [];
    const base: Partial<AgenceRouteDeps> = {
      agence: async () => AGENCE,
      choisirOption: async (t, option, prise) => { gestes.push([t, option, prise]); return gestes.length < 3; },
      audit: async (_t, _a, action, _c, detail) => { gestes.push([action, detail]); },
    };
    const code = async (corps: object, o: Partial<AgenceRouteDeps> = {}) => { const r = await lire('/options', { ...base, ...o }, corps); return [r.statut, r.corps.code]; };
    const PRISE = { option: 'support', prise: true };
    expect(await code(PRISE, { agence: async () => null })).toEqual([409, 'agence_fermee']);
    expect(await code(PRISE, { agence: async () => ({ ...AGENCE, suspendue: true }) })).toEqual([409, 'agence_fermee']);
    expect((await code({ option: 'tout', prise: true }))[0]).toBe(400);
    const court = await lire('/options', { ...base, choisirOption: async () => ({ manque: 9_150 }) }, PRISE);
    expect(court).toMatchObject({ statut: 409, corps: { code: 'credit_insuffisant', manque_centimes: 9_150 } });
    expect(String(court.corps.error)).toContain('91,50 €');
    expect(gestes).toEqual([]);
    expect((await code(PRISE))[0]).toBe(200);
    expect(gestes).toEqual([[T1, 'support', true], ['agence.option_prise', { option: 'support' }]]);
    // Un second clic ne change rien, donc ne trace rien.
    expect((await code({ option: 'widget', prise: false }))[0]).toBe(200);
    expect(gestes.slice(2)).toEqual([[T1, 'widget', false]]);
  });
});
