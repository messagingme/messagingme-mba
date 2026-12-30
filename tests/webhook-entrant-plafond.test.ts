import { describe, it, expect } from 'vitest';
import type { FastifyReply } from 'fastify';
import { PlafondEspace, SANS_REGLAGE, limitesApiDesOffres, type PlafondsAppelsParDefaut, type ReglagePlafondApi } from '../src/auth/plafond-espace';
import { PREFIXE_HEURES_D_APPELS, PREFIXE_JOURS_D_APPELS } from '../src/auth/plafond-jour';
import { PlafondGlobal } from '../src/auth/plafond-global';
import { RateLimiter } from '../src/auth/rate-limit';
import type { FamilleAppel } from '../src/auth/famille-appel';
import type { CompteurDebit } from '../src/db/debit';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';
import { sha256Hex } from '../src/lib/signature';
import { DROITS, type Offre } from '../src/offres/offres';
import { adresseOffre } from '../src/offres/refus';
import { buildServer } from '../src/server';
import type { WebhookPublic } from '../src/webhook-entrant/modele';
import { FakeQueue } from './fake-queue';
import { plafondGlobalEteint } from './aide/plafonds';

/**
 * UN APPEL DE WEBHOOK ENTRANT COMPTE COMME UN APPEL D'API (décision de Julien du 2026-12-30, plan
 * `docs/superpowers/plans/2026-12-30-webhooks-entrants-limites-de-formule.md`).
 *
 * 🔴 CE QUE CE FICHIER TIENT : l'heure et le jour d'une formule se partagent entre l'API et les webhooks, dans les deux sens ;
 * une Entreprise n'a aucun plafond, et ses webhooks ne prennent rien à l'heure de son API ; la minute et le plafond de la
 * plateforme ne s'y appliquent pas ; et, à la porte, l'appel se compte après le secret et avant toute écriture.
 */

const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
/** Le 30 décembre 2026, 9 h 00 à Paris : les plafonds du jour sont en vigueur. */
const NEUF_HEURES = Date.UTC(2026, 11, 30, 8, 0, 0);

const offresDe = (offre: Offre) => ({ offreDe: async () => ({ offre, droits: DROITS[offre], retourEnBaseLe: null, agence: null }) });

function plafond(offre: Offre, o: { reglage?: Partial<ReglagePlafondApi>; defauts?: PlafondsAppelsParDefaut; global?: PlafondGlobal } = {}) {
  const compteur = new CompteurDebitMemoire(() => NEUF_HEURES);
  const p = new PlafondEspace(
    o.defauts ?? { minute: 60, heure: 1000, jour: 1 },
    { reglage: async () => ({ ...SANS_REGLAGE, ...o.reglage }) },
    compteur, o.global ?? plafondGlobalEteint(), limitesApiDesOffres(offresDe(offre)), () => NEUF_HEURES,
  );
  return { p, compteur };
}

async function appel(p: PlafondEspace, famille: FamilleAppel) {
  const etat: { statut: number | null; corps: unknown; entetes: Record<string, string> } = { statut: null, corps: undefined, entetes: {} };
  const reply = {
    code(c: number) { etat.statut = c; return reply; },
    header(k: string, v: string) { etat.entetes[k.toLowerCase()] = v; return reply; },
    async send(b: unknown) { etat.corps = b; return reply; },
  };
  return { ok: await p.consommer(T, reply as unknown as FastifyReply, famille), ...etat };
}

/** Combien d'appels d'affilée passent avant le premier refus, `max` au plus. */
async function passent(p: PlafondEspace, famille: FamilleAppel, max: number): Promise<number> {
  for (let i = 0; i < max; i += 1) if (!(await appel(p, famille)).ok) return i;
  return max;
}

const compte = async (c: CompteurDebitMemoire, prefixe: string): Promise<number> =>
  (await c.lister(prefixe, 48 * 3_600_000)).reduce((n, l) => n + l.n, 0);

describe('les appels d’un webhook entrant, formule par formule', () => {
  it.each([['solo', 250], ['pro', 1000], ['business', 3000]] as const)('🔴 %s : %i par heure, le suivant refusé', async (offre, heure) => {
    const { p } = plafond(offre);
    // Aucune fenêtre à la minute : tous ces appels partent dans la même minute.
    expect(await passent(p, 'webhook', heure + 1)).toBe(heure);
    const refus = await appel(p, 'webhook');
    expect(refus).toMatchObject({ ok: false, statut: 429, corps: { code: 'rate_limited' } });
    expect(refus.entetes['retry-after']).toBe('3600');
  });

  it('🔴 le refus de l’heure d’un Solo nomme la formule suivante et son adresse', async () => {
    const { p } = plafond('solo');
    await passent(p, 'webhook', 250);
    expect((await appel(p, 'webhook')).corps).toMatchObject({ limite: 'appelsHeure', max: 250, upgradeUrl: adresseOffre() });
  });

  it('🔴 l’API et les webhooks se partagent l’heure, dans les deux sens', async () => {
    const parLApi = plafond('solo', { defauts: { minute: 0, heure: 1000, jour: 1 } });
    await passent(parLApi.p, 'appel', 250);
    expect((await appel(parLApi.p, 'webhook')).ok).toBe(false);
    const parLeWebhook = plafond('solo', { defauts: { minute: 0, heure: 1000, jour: 1 } });
    await passent(parLeWebhook.p, 'webhook', 250);
    expect((await appel(parLeWebhook.p, 'appel')).ok).toBe(false);
  });

  it('🔴 le jour aussi : une Free redescendue garde ses webhooks sous ses 1 000 appels', async () => {
    // Un réglage de `/ops` ouvre l'heure, pour n'éprouver que le jour.
    const { p } = plafond('base', { reglage: { heure: 100_000 } });
    expect(await passent(p, 'webhook', 1001)).toBe(1000);
    expect((await appel(p, 'webhook'))).toMatchObject({ statut: 429, corps: { code: 'quota_exceeded', limite: 'appelsJour' } });
  });

  it('🔴 une Entreprise n’a aucun plafond, même là où son API retombe sur la configuration, et même réglée dans /ops', async () => {
    for (const reglage of [{}, { heure: 50, minute: 5 }]) {
      const { p } = plafond('entreprise', { reglage });
      expect(await passent(p, 'webhook', 1500)).toBe(1500);
    }
  });

  it('🔴 les webhooks d’une Entreprise ne prennent rien à l’heure de son API, et restent comptés au jour', async () => {
    const { p, compteur } = plafond('entreprise');
    await passent(p, 'webhook', 1200);
    expect((await appel(p, 'appel')).ok).toBe(true);
    expect(await compte(compteur, PREFIXE_HEURES_D_APPELS)).toBe(1);
    expect(await compte(compteur, PREFIXE_JOURS_D_APPELS)).toBe(1201);
  });

  it('🔴 le plafond de la plateforme, saturé, refuse l’API et laisse passer un webhook', async () => {
    const global = new PlafondGlobal({ parFenetre: 1, partFreePct: 50 }, offresDe('base'), new CompteurDebitMemoire());
    const { p } = plafond('pro', { global });
    expect((await appel(p, 'appel')).ok).toBe(false);
    expect((await appel(p, 'webhook')).ok).toBe(true);
  });

  it('le levier d’urgence (l’heure de la configuration à 0) ouvre aussi les webhooks', async () => {
    const { p } = plafond('pro', { defauts: { minute: 0, heure: 0, jour: 1 } });
    expect(await passent(p, 'webhook', 1100)).toBe(1100);
  });
});

const CODE = 'ab12cd34ef56gh78jk90mn12pq';
const SECRET = 'whk_secret_du_client';
const HOOK: WebhookPublic = {
  id: 'wh1', tenantId: T, name: 'CRM', enabled: true, optIn: false, secretHash: null,
  mapping: [{ chemin: 'tel', cible: 'sys:phone' }], createContact: true, automationId: 'a1',
};

function serveur(offre: Offre, hook: WebhookPublic = HOOK, debit?: CompteurDebit) {
  const fait = { ecrits: 0, gardes: 0, publies: 0 };
  const server = buildServer({
    queue: new FakeQueue(),
    offres: offresDe(offre) as never,
    ...(debit ? { debit } : {}),
    webhookEntrant: {
      webhooks: { getByCode: async () => hook, recordCall: async () => { fait.gardes += 1; } },
      trouverWaId: async () => null,
      ecrireContact: async () => { fait.ecrits += 1; return { statut: 'created' }; },
      publish: async () => { fait.publies += 1; },
      limiter: new RateLimiter(100_000, 60_000),
      budgetInconnus: new RateLimiter(100_000, 60_000),
    },
  });
  const poster = (entetes: Record<string, string> = {}) => server.inject({
    method: 'POST', url: `/w/${CODE}`, headers: { 'content-type': 'application/json', ...entetes }, payload: JSON.stringify({ tel: '0612345678' }),
  });
  return { server, poster, fait };
}

describe('la porte des webhooks entrants', () => {
  it('🔴 un compteur en panne laisse passer l’appel : le contact est écrit, le scénario part', async () => {
    const compter = async () => { throw new Error('base indisponible'); };
    const { server, poster, fait } = serveur('solo', HOOK, { compter } as never);
    expect((await poster()).statusCode).toBe(200);
    expect(fait).toEqual({ ecrits: 1, gardes: 1, publies: 1 });
    await server.close();
  });

  it('🔴 au-delà de la formule : 429, rien n’est écrit, gardé ni publié', async () => {
    const { server, poster, fait } = serveur('solo');
    for (let i = 0; i < 250; i += 1) expect((await poster()).statusCode, `appel ${i + 1}`).toBe(200);
    const refus = await poster();
    expect(refus.statusCode).toBe(429);
    expect(Number(refus.headers['retry-after'])).toBeGreaterThan(0);
    expect(fait).toEqual({ ecrits: 250, gardes: 250, publies: 250 });
    await server.close();
  });

  it('🔴 un appel au mauvais secret ne prend rien à l’espace', async () => {
    const { server, poster } = serveur('solo', { ...HOOK, secretHash: sha256Hex(SECRET) });
    for (let i = 0; i < 300; i += 1) expect((await poster({ 'x-webhook-secret': 'faux' })).statusCode).toBe(401);
    expect((await poster({ 'x-webhook-secret': SECRET })).statusCode).toBe(200);
    await server.close();
  });

  it('une Entreprise passe au-delà de toutes les limites des autres formules', async () => {
    const { server, poster, fait } = serveur('entreprise');
    for (let i = 0; i < 1100; i += 1) await poster();
    expect(fait.publies).toBe(1100);
    await server.close();
  });
});
