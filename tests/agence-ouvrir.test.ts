import Fastify, { type FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import type { AbonnementAgence, AbonnementVendu, EtatDuCompte } from '../src/agences/abonnement.pg';
import { registerAgence, type AgenceRouteDeps } from '../src/http/agence';
import { monterAvecEtapeEspace } from '../src/http/scope';
import { refus } from '../src/lib/issue';
import { ESPACE_MARCHAND } from '../src/stripe/agence';
import type { OptionAgence } from '../web/lib/partage/options-agence';

/** DEVENIR UNE AGENCE SANS PAYER (0384) : un clic, une seule agence, aucune carte. */
const T1 = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';

async function monter(o: { enVente?: boolean; refus?: AgenceRouteDeps['refus']; ouvrir?: 'ouverte' | 'existante' | 'marchand' } = {}) {
  const gestes: string[] = [];
  const deps: AgenceRouteDeps = {
    enVente: async () => o.enVente ?? true,
    agence: async () => null,
    optionsEnVente: [],
    choisirOption: async () => { throw new Error('ouvrir une agence ne prend aucune option'); },
    abonnement: async () => null,
    compte: async () => null,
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
    enVente: async () => true, agence: async () => null, abonnement: async () => null, refus: async () => null, compte: async () => null,
    historique: async () => ({ entries: [], suite: null }), ouvrir: async () => 'ouverte', prevenir: () => {}, invaliderOffre: () => {}, audit: async () => {},
    payer: async () => refus(503, 'non'), portail: async () => refus(503, 'non'), optionsEnVente: ['support'], choisirOption: async () => true,
  };

  const FIN = new Date('2027-05-10T10:00:00Z');
  const option = (objet: OptionAgence): AbonnementVendu => ({ abonnementId: `sub_${objet}`, livemode: true, vendu: { objet }, nom: null, periodeFin: FIN, finPrevueLe: null });
  const compte = (o: Partial<EtatDuCompte> = {}) => async (): Promise<EtatDuCompte> => ({
    tenantId: T1, suspendue: false, options: [], clients: [], maitre: null, vivants: [], aRelire: false, carteNeuve: false, ...o,
  });

  it('🔴 chaque client payé, avec SON prix et la date jusqu’à laquelle il est payé', async () => {
    const depuis = new Date('2027-04-10T10:00:00Z');
    const [a, b] = ['a', 'b'].map((l) => `${l.repeat(8)}-0000-4000-8000-000000000000`) as [string, string];
    const r = await lire('', { abonnement: async () => abonnement(), compte: compte({
      clients: [{ id: a, nom: 'Marie', formule: 'pro', depuis, ligne: false }, { id: b, nom: 'Zoé', formule: 'solo', depuis, ligne: false }],
      maitre: abonnement(), vivants: [{ abonnementId: 'sub_m', livemode: true, vendu: { objet: 'client', clientId: a, formule: 'pro', premier: true }, nom: 'Marie', periodeFin: FIN, finPrevueLe: null }],
    }) });
    expect(r.corps.abonnement).toEqual({ statut: 'actif', finPrevueLe: null, coupureLe: null, totalCentimes: 5_900, lignes: [
      { objet: 'client', clientId: a, nom: 'Marie', formule: 'pro', premier: true, centimes: 4_900, payeJusquAu: FIN.toISOString(), arretee: false },
      { objet: 'client', clientId: b, nom: 'Zoé', formule: 'solo', premier: false, centimes: 1_000, payeJusquAu: null, arretee: false },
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

  const AGENCE = { nom: 'Paul', suspendue: false, parNous: false, carteRequise: false, options: [] };
  const abonnement = (o: Partial<AbonnementAgence> = {}): AbonnementAgence => ({
    abonnementId: 'sub_a', tenantId: T1, livemode: true, statut: 'actif', vendu: null,
    enRetardLe: null, periodeFin: null, finPrevueLe: null, finiLe: null, finRaison: null, ...o,
  });

  it('🔴 ses options : celles en vente, et une arrêtée se lit encore, avec sa date, tant que son mois est payé', async () => {
    const options = async (o: Partial<AgenceRouteDeps>) => (await lire('', { agence: async () => AGENCE, ...o })).corps.options;
    expect(await options({})).toEqual([{ option: 'support', centimes: 10_000, enVente: true, prise: false, payee: false, payeJusquAu: null }]);
    expect(await options({ optionsEnVente: [], compte: compte({ vivants: [option('widget')] }) }))
      .toEqual([{ option: 'widget', centimes: 900, enVente: false, prise: false, payee: true, payeJusquAu: FIN.toISOString() }]);
    expect(await options({ optionsEnVente: [], compte: compte() })).toEqual([]);
  });

  it('🔴 une option ne se prend qu’en vente, avec une carte, dans une agence ouverte ; elle s’arrête toujours, et chaque geste se trace une fois', async () => {
    const gestes: unknown[] = [];
    const base: Partial<AgenceRouteDeps> = {
      agence: async () => AGENCE, abonnement: async () => abonnement(),
      choisirOption: async (t, option, prise) => { gestes.push([t, option, prise]); return gestes.length < 3; },
      audit: async (_t, _a, action, _c, detail) => { gestes.push([action, detail]); },
    };
    const code = async (corps: object, o: Partial<AgenceRouteDeps> = {}) => { const r = await lire('/options', { ...base, ...o }, corps); return [r.statut, r.corps.code]; };
    const PRISE = { option: 'support', prise: true };
    expect(await code({ option: 'widget', prise: true })).toEqual([503, 'option_indisponible']);
    expect(await code(PRISE, { abonnement: async () => null })).toEqual([409, 'carte_requise']);
    expect(await code(PRISE, { abonnement: async () => abonnement({ finiLe: new Date() }) })).toEqual([409, 'carte_requise']);
    expect(await code(PRISE, { abonnement: async () => abonnement({ statut: 'en_retard' }) })).toEqual([409, 'paiement_en_retard']);
    expect(await code(PRISE, { agence: async () => null })).toEqual([409, 'agence_fermee']);
    expect(await code(PRISE, { agence: async () => ({ ...AGENCE, suspendue: true }) })).toEqual([409, 'agence_fermee']);
    expect((await code({ option: 'tout', prise: true }))[0]).toBe(400);
    expect(gestes).toEqual([]);
    expect((await code(PRISE))[0]).toBe(200);
    expect(gestes).toEqual([[T1, 'support', true], ['agence.option_prise', { option: 'support' }]]);
    // Un second clic ne change rien, donc ne trace rien ; arrêter n'attend ni la vente ni la carte.
    expect((await code({ option: 'widget', prise: false }, { abonnement: async () => null }))[0]).toBe(200);
    expect(gestes.slice(2)).toEqual([[T1, 'widget', false]]);
  });
});
