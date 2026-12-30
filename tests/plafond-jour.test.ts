import { describe, it, expect } from 'vitest';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { makeRequireApiKey } from '../src/auth/api-key';
import { RateLimiter } from '../src/auth/rate-limit';
import {
  PlafondEspace, REFUS_RENDUS_PAR_MINUTE, SANS_LIMITE_D_OFFRE, SANS_REGLAGE, limitesApiDesOffres, type LimitesApiOffre, type ReglagePlafondApi,
  type SuiviDuJour,
} from '../src/auth/plafond-espace';
import {
  APPELS_HEURE_AVANT_LA_DATE, APPELS_HEURE_PREMIER_JOUR, GARDER_HEURE_MS, GARDER_JOUR_MS, PLAFOND_JOUR_DES_LE, PREFIXE_APPELS, PREFIXE_HEURES_D_APPELS,
  PREFIXE_JOURS_D_APPELS, PREMIER_JOUR_MS, appelsDuJour, appelsDuJourEnVigueur,
  comptageDuJour, plafondDuJourEnVigueur, plancherDeLHeure, type EtatDuJour,
} from '../src/auth/plafond-jour';
import {
  adresseOffre, corpsRefusPlafondDeLHeure, corpsRefusPlafondDuJour, lignePlafondDuJour, phrasePlafondDeLHeure, phrasePlafondDuJour,
} from '../src/offres/refus';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { APPELS_HEURE_D_AGENCE, DROITS, appelsHorsVente } from '../src/offres/offres';
import { semaineDeParis } from '../src/offres/compteurs';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';
import type { CompteurDebit } from '../src/db/debit';
import type { ApiKeyLookup } from '../src/auth/api-key-store.pg';
import { sha256Hex } from '../src/lib/signature';
import { config } from '../src/config';
import { cleApiDeTest, aucunJetonOauth, aucunClient, aucunNumeroGele } from './aide/cle-api';
import { plafondGlobalEteint } from './aide/plafonds';

/**
 * LE PLAFOND D'APPELS PAR JOUR (décision de Julien du 2026-12-27, plan
 * `docs/superpowers/plans/2026-12-27-plafond-appels-jour.md`) : 1 000 appels par jour civil de Paris en Free, 5 000 en Solo,
 * aucun au-delà.
 *
 * 🔴 CE QUE CE FICHIER TIENT : le 1 001e appel d'une Free est refusé et le refus nomme la formule qui en ouvre plus, avec
 * l'adresse de l'offre, et rien d'autre ; le compte repart à minuit de Paris ; rien n'est compté ni refusé avant la date
 * d'application ; `API_PLAFOND_JOUR=0` ouvre tout ; un Pro n'a pas de fenêtre du jour ; le protocole de `/mcp` a la sienne ;
 * chaque appel dit le plafond dans ses en-têtes ; et un appel d'outil de `/mcp` reçoit son refus là où l'assistant le lit.
 */

/** Minuit de Paris du mardi 29 décembre 2026 (UTC+1) : le premier instant où le plafond s'applique. */
const MINUIT_29 = Date.UTC(2026, 11, 28, 23, 0, 0);
const MINUIT_30 = MINUIT_29 + 86_400_000;
const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const sansReglage = { reglage: async () => SANS_REGLAGE };

function horloge(depart: number) {
  let t = depart;
  return { now: () => t, avancer: (ms: number) => { t += ms; }, aller: (ms: number) => { t = ms; } };
}

function fauxReply() {
  const state: { statusCode: number | null; body: unknown; headers: Record<string, string> } = { statusCode: null, body: undefined, headers: {} };
  const reply = {
    code(c: number) { state.statusCode = c; return reply; },
    header(k: string, v: string) { state.headers[k.toLowerCase()] = v; return reply; },
    async send(b: unknown) { state.body = b; return reply; },
  };
  return { reply: reply as unknown as FastifyReply, state };
}

/** Les limites d'API d'une formule, sans sa minute ni son heure : le cas n'éprouve que le jour. */
const seulementLeJour = (offre: 'base' | 'solo' | 'pro'): LimitesApiOffre => ({ ...SANS_LIMITE_D_OFFRE, appelsJour: DROITS[offre].limites.appelsJour });

function plafond(o: {
  offre?: 'base' | 'solo' | 'pro'; limites?: LimitesApiOffre; depart?: number; minute?: number; jour?: number; compteur?: CompteurDebit;
} = {}) {
  const h = horloge(o.depart ?? MINUIT_29 + 9 * 3_600_000);
  const compteur = o.compteur ?? new CompteurDebitMemoire(h.now);
  const limites = o.limites ?? seulementLeJour(o.offre ?? 'base');
  const p = new PlafondEspace(
    { minute: o.minute ?? 100_000, heure: 1_000_000, ...(o.jour === undefined ? {} : { jour: o.jour }) },
    sansReglage, compteur, plafondGlobalEteint(), { limitesApi: async () => limites }, h.now,
  );
  return { p, h, compteur };
}

async function appel(p: PlafondEspace, famille: 'appel' | 'protocole' = 'appel', suivi?: SuiviDuJour) {
  const { reply, state } = fauxReply();
  const ok = await p.consommer(T, reply, famille, suivi);
  return { ok, ...state };
}

/** Pose d'un coup `n` appels dans le jour de l'espace, sous la clé que le plafond écrit. */
async function dejaFaits(compteur: CompteurDebit, n: number, instant: number, prefixe = PREFIXE_APPELS): Promise<void> {
  await compteur.compter([{ ...comptageDuJour(prefixe, T, instant).comptage, pas: n }]);
}

describe('le plafond du jour d’une Free', () => {
  it('🔴 les 1 000 premiers appels passent, le 1 001e est refusé : 429 `quota_exceeded`, la phrase, l’adresse de l’offre, `retry-after` jusqu’à minuit de Paris', async () => {
    const { p, h } = plafond();
    for (let i = 1; i <= 1000; i += 1) {
      const r = await appel(p);
      if (!r.ok) throw new Error(`appel ${i} refusé`);
    }
    const refus = await appel(p);
    expect(refus.ok).toBe(false);
    expect(refus.statusCode).toBe(429);
    expect(refus.body).toEqual(corpsRefusPlafondDuJour(1000));
    expect(refus.body).toMatchObject({ code: 'quota_exceeded', limite: 'appelsJour', max: 1000, upgradeUrl: adresseOffre() });
    // 9 h du matin à Paris : il reste 15 heures avant la remise à zéro.
    expect(refus.headers['retry-after']).toBe(String(15 * 3600));
    expect(h.now()).toBe(MINUIT_29 + 9 * 3_600_000);
  });

  it('🔴 chaque appel accepté DIT le plafond : `x-daily-limit`, `x-daily-remaining`, `x-daily-reset`, à côté des `x-ratelimit-*` de la minute', async () => {
    const { p } = plafond({ minute: 30 });
    const un = await appel(p);
    expect(un.headers).toMatchObject({ 'x-daily-limit': '1000', 'x-daily-remaining': '999', 'x-daily-reset': String(MINUIT_30 / 1000) });
    // Les `x-ratelimit-*` gardent leur sens : la fenêtre de minute ou d'heure la plus proche de son plafond.
    expect(un.headers).toMatchObject({ 'x-ratelimit-limit': '30', 'x-ratelimit-remaining': '29' });
    expect((await appel(p)).headers['x-daily-remaining']).toBe('998');
  });

  it('🔴 le refus du jour porte aussi les en-têtes du jour, à zéro, et les `x-ratelimit-*` décrivent la fenêtre qui refuse', async () => {
    const { p, h, compteur } = plafond({ minute: 30 });
    await dejaFaits(compteur, 1000, h.now());
    const refus = await appel(p);
    expect(refus.statusCode).toBe(429);
    expect(refus.headers).toMatchObject({
      'x-daily-limit': '1000', 'x-daily-remaining': '0', 'x-daily-reset': String(MINUIT_30 / 1000),
      'x-ratelimit-limit': '1000', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(MINUIT_30 / 1000),
    });
  });

  it('🔴 le compte repart à MINUIT DE PARIS, pas à minuit UTC', async () => {
    const { p, h, compteur } = plafond();
    await dejaFaits(compteur, 1000, h.now());
    expect((await appel(p)).ok).toBe(false);
    // 23 h 59 min 59 à Paris : toujours le même jour, toujours refusé (minuit UTC est déjà passé d'une heure moins une seconde).
    h.aller(MINUIT_30 - 1000);
    expect((await appel(p)).ok).toBe(false);
    h.aller(MINUIT_30);
    const lendemain = await appel(p);
    expect(lendemain.ok).toBe(true);
    expect(lendemain.headers['x-daily-remaining']).toBe('999');
  });

  it('🔴 un appel refusé par le jour reste compté dans la MINUTE : une boucle qui bute retombe sous le plafond par minute', async () => {
    const { p, h, compteur } = plafond({ minute: 2 });
    await dejaFaits(compteur, 1000, h.now());
    expect(((await appel(p)).body as { code: string }).code).toBe('quota_exceeded');
    expect(((await appel(p)).body as { code: string }).code).toBe('quota_exceeded');
    // La minute est pleine de ces deux refus : le troisième est refusé par elle, sans la base (mémoire des pleines).
    const troisieme = await appel(p);
    expect(troisieme.statusCode).toBe(429);
    expect(troisieme.body).toEqual({ error: 'trop de requêtes : plafond de l’espace atteint, 2 appels par minute', code: 'rate_limited' });
  });
});

describe('ce que le plafond du jour ne touche pas', () => {
  it('🔴 AVANT sa date d’application, rien n’est refusé ni annoncé : le jour n’est compté que pour le suivi, sans plafond', async () => {
    // 23 h 59 min 59 à Paris, le 28 décembre 2026.
    const { p, h, compteur } = plafond({ depart: MINUIT_29 - 1000 });
    expect(plafondDuJourEnVigueur(h.now())).toBe(false);
    for (let i = 0; i < 1100; i += 1) {
      const r = await appel(p);
      if (!r.ok) throw new Error(`appel ${i} refusé avant la date`);
      if (i === 0) expect(Object.keys(r.headers).filter((k) => k.startsWith('x-daily'))).toEqual([]);
    }
    // Compté pour le suivi (1 100 appels, au-delà du plafond à venir), mais ni la vue ni les e-mails ne le lisent encore.
    expect((await compteur.lister(PREFIXE_JOURS_D_APPELS, 10 * 86_400_000)).map((l) => l.n)).toEqual([1100]);
    expect(await appelsDuJourEnVigueur(compteur, T, h.now())).toBeNull();
    // Une seconde plus tard, c'est le 29 à Paris : le jour se compte, à partir de zéro.
    h.avancer(1000);
    expect(plafondDuJourEnVigueur(h.now())).toBe(true);
    expect((await appel(p)).headers['x-daily-remaining']).toBe('999');
    expect(await appelsDuJourEnVigueur(compteur, T, h.now())).toBe(1);
    expect(PLAFOND_JOUR_DES_LE).toBe('2026-12-29');
  });

  it('🔴 `API_PLAFOND_JOUR=0` éteint le jour pour tous : ni compté, ni refusé, ni annoncé', async () => {
    const { p, h, compteur } = plafond({ jour: 0 });
    await dejaFaits(compteur, 5000, h.now());
    const r = await appel(p);
    expect(r.ok).toBe(true);
    expect(Object.keys(r.headers).filter((k) => k.startsWith('x-daily'))).toEqual([]);
    expect(await appelsDuJour(compteur, T, h.now())).toBe(5000);
  });

  it('🔴 un Pro n’a pas de PLAFOND du jour : compté pour le suivi, jamais refusé, sans en-tête du jour, et son suivi n’est jamais appelé', async () => {
    const { p, h, compteur } = plafond({ offre: 'pro' });
    const notes: EtatDuJour[] = [];
    const r = await appel(p, 'appel', { noter: (e) => { notes.push(e); }, rendLeRefus: true });
    expect(r.ok).toBe(true);
    expect(Object.keys(r.headers).filter((k) => k.startsWith('x-daily'))).toEqual([]);
    expect(await appelsDuJour(compteur, T, h.now())).toBe(1);
    // Bien au-delà de tout plafond du jour de la grille : toujours accepté, toujours sans en-tête du jour.
    await dejaFaits(compteur, 50_000, h.now());
    const loin = await appel(p, 'appel', { noter: (e) => { notes.push(e); }, rendLeRefus: true });
    expect(loin.ok).toBe(true);
    expect(loin.statusCode).toBeNull();
    expect(Object.keys(loin.headers).filter((k) => k.startsWith('x-daily'))).toEqual([]);
    expect(await appelsDuJour(compteur, T, h.now())).toBe(50_002);
    expect(notes).toEqual([]);
  });

  it('🔴 un message de protocole de `/mcp` ne consomme pas les appels du jour, n’annonce rien, et a sa propre fenêtre, trois fois plus large', async () => {
    const { p, h, compteur } = plafond();
    const proto = await appel(p, 'protocole');
    expect(proto.ok).toBe(true);
    expect(proto.headers).toEqual({});
    expect(await appelsDuJour(compteur, T, h.now())).toBe(0);
    // 3 000 messages de protocole déjà comptés : le suivant est refusé, comme un message de protocole (pas d'offre à vendre).
    await dejaFaits(compteur, 2999, h.now(), 'api.protocole.');
    const refus = await appel(p, 'protocole');
    expect(refus.statusCode).toBe(429);
    expect(refus.body).toEqual({
      error: 'trop de messages de protocole MCP, 3000 par jour au plus : gardez la session ouverte entre deux appels d’outils', code: 'rate_limited',
    });
    expect(Object.keys(refus.headers)).toEqual(['retry-after']);
    // Les appels, eux, ne sont pas touchés par le protocole plein.
    expect((await appel(p)).ok).toBe(true);
  });

  it('un compteur muet laisse passer, sans en-têtes : le plafond ne devient pas la panne', async () => {
    const muet: CompteurDebit = { compter: async () => { throw new Error('base indisponible'); }, lister: async () => [] };
    const { p } = plafond({ compteur: muet });
    const r = await appel(p);
    expect(r.ok).toBe(true);
    expect(r.headers).toEqual({});
  });

  it('le Solo a le sien, à 5 000, et propose le Pro', async () => {
    const { p, h, compteur } = plafond({ offre: 'solo' });
    await dejaFaits(compteur, 5000, h.now());
    const refus = await appel(p);
    expect(refus.statusCode).toBe(429);
    expect(refus.body).toEqual(corpsRefusPlafondDuJour(5000));
    expect((refus.body as { error: string }).error).toMatch(/5.000 appels par jour en formule Solo.*L’offre Pro n’a pas de plafond par jour : https?:\/\/.*\/offre$/);
  });
});

describe('le suivi du jour (un appel d’outil de `/mcp`)', () => {
  it('🔴 un appel accepté remet l’état : le plafond, le compte du jour, l’attente jusqu’à minuit', async () => {
    const { p } = plafond();
    const notes: EtatDuJour[] = [];
    const suivi: SuiviDuJour = { noter: (e) => { notes.push(e); }, rendLeRefus: true };
    expect((await appel(p, 'appel', suivi)).ok).toBe(true);
    expect((await appel(p, 'appel', suivi)).ok).toBe(true);
    expect(notes).toEqual([
      { max: 1000, consomme: 1, desLe: null, maxHeure: null, consommeHeure: null, refuse: null, attenteS: 15 * 3600 },
      { max: 1000, consomme: 2, desLe: null, maxHeure: null, consommeHeure: null, refuse: null, attenteS: 15 * 3600 },
    ]);
  });

  it('🔴 au refus du jour, `consommer` n’envoie RIEN et rend `true` : l’état dit `refuse`, et c’est la route qui répond', async () => {
    const { p, h, compteur } = plafond();
    await dejaFaits(compteur, 1000, h.now());
    const notes: EtatDuJour[] = [];
    const r = await appel(p, 'appel', { noter: (e) => { notes.push(e); }, rendLeRefus: true });
    expect(r.ok).toBe(true);
    expect(r.statusCode).toBeNull();
    expect(r.body).toBeUndefined();
    expect(notes).toEqual([{ max: 1000, consomme: 1001, desLe: null, maxHeure: null, consommeHeure: null, refuse: 'jour', attenteS: 15 * 3600 }]);
    expect(r.headers).toMatchObject({ 'x-daily-limit': '1000', 'x-daily-remaining': '0' });
    expect(r.headers['retry-after']).toBeUndefined();
  });

  it('🔴 un suivi qui ne rend pas le refus le laisse à `consommer` : le 429 part', async () => {
    const { p, h, compteur } = plafond();
    await dejaFaits(compteur, 1000, h.now());
    const r = await appel(p, 'appel', { noter: () => {}, rendLeRefus: false });
    expect(r.ok).toBe(false);
    expect(r.statusCode).toBe(429);
  });

  it('🔴 avant la date, le suivi apprend que le plafond ARRIVE, et à partir de quand', async () => {
    const { p } = plafond({ depart: MINUIT_29 - 3 * 86_400_000 });
    const notes: EtatDuJour[] = [];
    expect((await appel(p, 'appel', { noter: (e) => { notes.push(e); }, rendLeRefus: true })).ok).toBe(true);
    expect(notes).toEqual([{ max: 1000, consomme: null, desLe: '2026-12-29', maxHeure: null, consommeHeure: null, refuse: null, attenteS: null }]);
  });

  it('🔴 quand la MINUTE refuse, le suivi n’est pas appelé et le 429 part : le jour ne masque pas un autre refus', async () => {
    const { p } = plafond({ minute: 1 });
    const notes: EtatDuJour[] = [];
    const suivi: SuiviDuJour = { noter: (e) => { notes.push(e); }, rendLeRefus: true };
    expect((await appel(p, 'appel', suivi)).ok).toBe(true);
    const refus = await appel(p, 'appel', suivi);
    expect(refus.ok).toBe(false);
    expect(refus.statusCode).toBe(429);
    expect(notes).toHaveLength(1);
  });
});

describe('la garde de clé remet le plafond du jour à la route `/mcp`, et à elle seule', () => {
  const CLE = cleApiDeTest('jour');
  class FauxCles implements ApiKeyLookup {
    async findActiveByHash(hash: string) {
      return hash === sha256Hex(CLE) ? { id: 'cle-1', tenantId: T, tenantStatus: 'active', scopes: ['mcp:read'] } : null;
    }
    async touchLastUsed(): Promise<void> { /* rien */ }
  }
  const requete = (route: string, corps: unknown): FastifyRequest => ({
    headers: { authorization: `Bearer ${CLE}` }, method: 'POST', body: corps, routeOptions: { url: route },
  } as unknown as FastifyRequest);

  function garde() {
    const { p, h, compteur } = plafond();
    const g = makeRequireApiKey(new FauxCles(), { espace: p, relais: new RateLimiter(1000, 60_000, h.now) }, new RateLimiter(1000, 60_000, h.now), aucunJetonOauth, aucunClient, aucunNumeroGele);
    return { g, h, compteur };
  }

  it('🔴 un `tools/call` au plafond du jour TRAVERSE la garde avec `plafondDuJour.refuse`, sans 429 : la route le rendra en résultat d’outil', async () => {
    const { g, h, compteur } = garde();
    await dejaFaits(compteur, 1000, h.now());
    const req = requete('/mcp', { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'get_plan' } });
    const { reply, state } = fauxReply();
    await g(req, reply);
    expect(state.statusCode).toBeNull();
    expect(req.auth?.tenantId).toBe(T);
    expect(req.plafondDuJour).toMatchObject({ max: 1000, refuse: 'jour', consomme: 1001 });
  });

  it('🔴 un appel de `/v1` au plafond du jour reçoit le 429, et n’est PAS authentifié', async () => {
    const { g, h, compteur } = garde();
    // Une première résolution, pour que le plafond se prenne avant la base au second appel, comme en production.
    await g(requete('/v1/conversations', undefined), fauxReply().reply);
    await dejaFaits(compteur, 1000, h.now());
    const req = requete('/v1/conversations', undefined);
    const { reply, state } = fauxReply();
    await g(req, reply);
    expect(state.statusCode).toBe(429);
    expect(state.body).toMatchObject({ code: 'quota_exceeded', upgradeUrl: adresseOffre() });
    expect(req.auth).toBeUndefined();
    expect(req.plafondDuJour).toBeUndefined();
  });

  it('un `tools/call` accepté porte l’état du jour ; un message de protocole n’en porte aucun', async () => {
    const { g } = garde();
    const outil = requete('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_plan' } });
    await g(outil, fauxReply().reply);
    expect(outil.plafondDuJour).toMatchObject({ max: 1000, consomme: 1, refuse: null });
    const proto = requete('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    await g(proto, fauxReply().reply);
    expect(proto.plafondDuJour).toBeUndefined();
  });
});

/** Le Solo en vente, ou non, le temps d'un cas : la formule que proposent les refus en dépend (`soloEnVente`). */
async function avecSolo(enVente: boolean, f: () => void | Promise<void>): Promise<void> {
  const avant = { cle: config.STRIPE_SECRET_KEY, mois: config.STRIPE_PRIX_SOLO_MOIS, an: config.STRIPE_PRIX_SOLO_AN, devises: config.DEVISES_EN_VENTE };
  try {
    Object.assign(config, enVente
      ? { STRIPE_SECRET_KEY: 'rk_test_x', STRIPE_PRIX_SOLO_MOIS: 'price_solo_mois', STRIPE_PRIX_SOLO_AN: 'price_solo_an', DEVISES_EN_VENTE: ['eur'] }
      : { STRIPE_SECRET_KEY: '', STRIPE_PRIX_SOLO_MOIS: '', STRIPE_PRIX_SOLO_AN: '' });
    await f();
  } finally {
    Object.assign(config, { STRIPE_SECRET_KEY: avant.cle, STRIPE_PRIX_SOLO_MOIS: avant.mois, STRIPE_PRIX_SOLO_AN: avant.an, DEVISES_EN_VENTE: avant.devises });
  }
}

describe('le suivi des appels : l’heure et le jour de CHAQUE espace sont comptés, et gardés', () => {
  /** Un espace que rien ne plafonne (ni offre, ni configuration), sur un compteur qui retient ce qu'on lui demande. */
  function sansPlafond(o: { minute?: number; jour?: number } = {}) {
    const h = horloge(MINUIT_29 + 9 * 3_600_000);
    const memoire = new CompteurDebitMemoire(h.now);
    const demandes: Array<Parameters<CompteurDebit['compter']>[0]> = [];
    const compteur: CompteurDebit = { compter: (c) => { demandes.push(c); return memoire.compter(c); }, lister: (pre, d) => memoire.lister(pre, d) };
    const p = new PlafondEspace(
      { minute: o.minute ?? 0, heure: 0, ...(o.jour === undefined ? {} : { jour: o.jour }) }, sansReglage, compteur, plafondGlobalEteint(),
      { limitesApi: async () => SANS_LIMITE_D_OFFRE }, h.now,
    );
    return { p, h, compteur, demandes };
  }

  it('🔴 un espace sans aucun plafond : chaque appel est compté dans SON heure et SON jour, sans plafond, sous les clés que l’exploitation lit, et rien n’est annoncé', async () => {
    const { p, compteur, demandes } = sansPlafond();
    for (let i = 0; i < 5; i += 1) {
      const r = await appel(p);
      expect(r.ok).toBe(true);
      // Ni `x-ratelimit-*` (aucune fenêtre plafonnée), ni `x-daily-*` (aucun plafond du jour).
      expect(r.headers).toEqual({});
    }
    expect(demandes[0]!.map((c) => ({ cle: c.cle, max: c.max, garderMs: c.garderMs }))).toEqual([
      { cle: `${PREFIXE_HEURES_D_APPELS}${T}`, max: null, garderMs: GARDER_HEURE_MS },
      { cle: `${PREFIXE_JOURS_D_APPELS}${T}|2026-12-29`, max: null, garderMs: GARDER_JOUR_MS },
    ]);
    expect((await compteur.lister(PREFIXE_HEURES_D_APPELS, 86_400_000)).map((l) => [l.cle, l.n])).toEqual([[`${PREFIXE_HEURES_D_APPELS}${T}`, 5]]);
    expect((await compteur.lister(PREFIXE_JOURS_D_APPELS, 86_400_000)).map((l) => [l.cle, l.n])).toEqual([[`${PREFIXE_JOURS_D_APPELS}${T}|2026-12-29`, 5]]);
    expect([GARDER_JOUR_MS, GARDER_HEURE_MS]).toEqual([35 * 86_400_000, 8 * 86_400_000]);
  });

  it('🔴 une heure PLAFONNÉE se garde aussi, et un appel refusé par la minute n’entre ni dans l’heure ni dans le jour ; son refus ne parle que de la minute', async () => {
    const { p, compteur, demandes } = sansPlafond({ minute: 2 });
    expect((await appel(p)).ok).toBe(true);
    expect((await appel(p)).headers).toMatchObject({ 'x-ratelimit-limit': '2', 'x-ratelimit-remaining': '0' });
    const refus = await appel(p);
    expect(refus.statusCode).toBe(429);
    expect(refus.headers).toEqual({ 'retry-after': '60', 'x-ratelimit-limit': '2', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': expect.any(String) });
    expect(refus.body).toEqual({ error: 'trop de requêtes : plafond de l’espace atteint, 2 appels par minute', code: 'rate_limited' });
    expect((await compteur.lister(PREFIXE_HEURES_D_APPELS, 86_400_000)).map((l) => l.n)).toEqual([2]);
    expect((await compteur.lister(PREFIXE_JOURS_D_APPELS, 86_400_000)).map((l) => l.n)).toEqual([2]);
    // La minute ne se garde pas ; l'heure d'une Free, plafonnée, porte la même conservation.
    expect(demandes[0]!.find((c) => c.cle.startsWith(`${PREFIXE_APPELS}minute|`))!.garderMs).toBeUndefined();
    const hf = horloge(MINUIT_29 + 9 * 3_600_000);
    const mem = new CompteurDebitMemoire(hf.now);
    const vues: Array<Parameters<CompteurDebit['compter']>[0]> = [];
    const espion = new PlafondEspace({ minute: 0, heure: 1000 }, sansReglage, {
      compter: (c) => { vues.push(c); return mem.compter(c); }, lister: (pre, d) => mem.lister(pre, d),
    }, plafondGlobalEteint(), { limitesApi: async () => ({ ...SANS_LIMITE_D_OFFRE, appelsHeure: 100, appelsJour: 1000 }) }, hf.now);
    await appel(espion);
    expect(vues[0]!.map((c) => [c.cle.split('|')[0], c.max, c.garderMs])).toEqual([['api.heure', 100, GARDER_HEURE_MS], ['api.jour', null, GARDER_JOUR_MS]]);
  });

  it('🔴 la conservation : la ligne de l’heure se lit encore 8 jours après la fin de son heure, celle du jour 35 jours après minuit, pas une milliseconde de plus', async () => {
    const { p, h, compteur } = sansPlafond();
    const depart = h.now();
    await appel(p);
    // L'heure du compteur de test part de sa création ; le jour finit au minuit de Paris suivant.
    h.avancer(3_600_000 + GARDER_HEURE_MS - 1);
    expect((await compteur.lister(PREFIXE_HEURES_D_APPELS, 40 * 86_400_000)).length).toBe(1);
    h.avancer(1);
    expect(await compteur.lister(PREFIXE_HEURES_D_APPELS, 40 * 86_400_000)).toEqual([]);
    h.avancer(MINUIT_30 + GARDER_JOUR_MS - 1 - h.now());
    expect((await compteur.lister(PREFIXE_JOURS_D_APPELS, 40 * 86_400_000)).length).toBe(1);
    h.avancer(1);
    expect(await compteur.lister(PREFIXE_JOURS_D_APPELS, 40 * 86_400_000)).toEqual([]);
    expect(depart).toBe(MINUIT_29 + 9 * 3_600_000);
  });

  it('🔴 le levier d’urgence éteint aussi le suivi, et le protocole n’y entre jamais : rien n’est écrit', async () => {
    const eteint = sansPlafond({ jour: 0 });
    for (let i = 0; i < 3; i += 1) expect((await appel(eteint.p)).ok).toBe(true);
    expect(eteint.demandes).toEqual([]);
    const proto = sansPlafond();
    for (let i = 0; i < 3; i += 1) expect((await appel(proto.p, 'protocole')).ok).toBe(true);
    expect(proto.demandes).toEqual([]);
    expect(await proto.compteur.lister(PREFIXE_APPELS, 86_400_000)).toEqual([]);
  });
});

describe('le plafond par HEURE qui se vend avec le jour : 100 en Free, 250 en Solo', () => {
  /** Les appels vendus d'une formule (son heure et son jour), sans sa minute, pour un espace créé à `creeLe`. */
  function plafondHeure(o: {
    offre?: 'base' | 'solo' | 'pro'; creeLe?: Date | null; depart?: number; reglage?: Partial<ReglagePlafondApi>;
  } = {}) {
    const offre = o.offre ?? 'base';
    const h = horloge(o.depart ?? MINUIT_29 + 9 * 3_600_000);
    const compteur = new CompteurDebitMemoire(h.now);
    const limites: LimitesApiOffre = {
      ...SANS_LIMITE_D_OFFRE, appelsHeure: DROITS[offre].limites.appelsHeure, appelsJour: DROITS[offre].limites.appelsJour,
      ...(o.creeLe === undefined ? {} : { creeLe: o.creeLe }),
    };
    const p = new PlafondEspace(
      { minute: 100_000, heure: 1000 }, { reglage: async () => ({ ...SANS_REGLAGE, ...o.reglage }) }, compteur, plafondGlobalEteint(),
      { limitesApi: async () => limites }, h.now,
    );
    return { p, h, compteur };
  }
  /** `n` appels acceptés d'affilée ; lève au premier refus. */
  async function passer(p: PlafondEspace, n: number): Promise<void> {
    for (let i = 1; i <= n; i += 1) if (!(await appel(p)).ok) throw new Error(`appel ${i} refusé`);
  }

  it('la grille : 100 appels par heure en Free, 250 en Solo, 1 000 en Pro comme avant', () => {
    expect([DROITS.base.limites.appelsHeure, DROITS.solo.limites.appelsHeure, DROITS.pro.limites.appelsHeure]).toEqual([100, 250, 1000]);
  });

  it('🔴 une Free : 100 appels passent, le 101e est refusé avec la formule suivante, sous le code du débit, jusqu’à la fin de l’heure', async () => {
    const { p } = plafondHeure();
    await passer(p, 100);
    const refus = await appel(p);
    expect(refus.ok).toBe(false);
    expect(refus.statusCode).toBe(429);
    expect(refus.body).toEqual(corpsRefusPlafondDeLHeure(100));
    expect(refus.body).toMatchObject({ code: 'rate_limited', limite: 'appelsHeure', max: 100, upgradeUrl: adresseOffre() });
    expect(refus.headers).toMatchObject({ 'retry-after': '3600', 'x-ratelimit-limit': '100', 'x-ratelimit-remaining': '0' });
    // Un refus de l'heure ne compte nulle part : le jour n'a que les 100 appels acceptés.
    expect(refus.headers['x-daily-limit']).toBeUndefined();
  });

  it('🔴 un Solo : 250, et le refus propose le Pro et ses 1 000 par heure', async () => {
    const { p } = plafondHeure({ offre: 'solo' });
    await passer(p, 250);
    const refus = await appel(p);
    expect(refus.body).toEqual(corpsRefusPlafondDeLHeure(250));
    expect((refus.body as { error: string }).error).toMatch(/^Limite de l’heure atteinte : 250 appels par heure en formule Solo\. L’offre Pro en permet 1.000 : https?:\/\/.*\/offre$/);
  });

  it('🔴 un Pro garde son heure et son texte : aucune formule à lui vendre', async () => {
    const { p } = plafondHeure({ offre: 'pro' });
    await passer(p, 1000);
    const refus = await appel(p);
    expect(refus.body).toEqual({ error: 'trop de requêtes : plafond de l’espace atteint, 1000 appels par heure', code: 'rate_limited' });
  });

  it('🔴 TRANSITION : avant la date d’application, la Free garde ses 500 appels par heure, et son refus son texte d’avant', async () => {
    const { p } = plafondHeure({ depart: MINUIT_29 - 3 * 3_600_000 });
    await passer(p, APPELS_HEURE_AVANT_LA_DATE);
    const refus = await appel(p);
    expect(refus.body).toEqual({ error: 'trop de requêtes : plafond de l’espace atteint, 500 appels par heure', code: 'rate_limited' });
    expect(APPELS_HEURE_AVANT_LA_DATE).toBe(500);
  });

  it('🔴 un espace de MOINS DE 24 HEURES garde 500 appels par heure ; à 24 heures pile, la grille', async () => {
    const depart = MINUIT_29 + 9 * 3_600_000;
    // Créé il y a 24 heures moins une milliseconde.
    const { p, h } = plafondHeure({ depart, creeLe: new Date(depart - PREMIER_JOUR_MS + 1) });
    expect((await appel(p)).headers).toMatchObject({ 'x-ratelimit-limit': '500', 'x-ratelimit-remaining': '499' });
    h.avancer(1);
    expect((await appel(p)).headers).toMatchObject({ 'x-ratelimit-limit': '100', 'x-ratelimit-remaining': '98' });
    expect([APPELS_HEURE_PREMIER_JOUR, PREMIER_JOUR_MS]).toEqual([500, 86_400_000]);
  });

  it('🔴 pendant ses 24 premières heures : 500 par heure, un refus au texte d’avant, mais le plafond du JOUR dès la première minute', async () => {
    const depart = MINUIT_29 + 9 * 3_600_000;
    const neuf = plafondHeure({ depart, creeLe: new Date(depart - 60_000) });
    await passer(neuf.p, 500);
    expect((await appel(neuf.p)).body).toEqual({ error: 'trop de requêtes : plafond de l’espace atteint, 500 appels par heure', code: 'rate_limited' });
    // Le jour : 1 000 appels, quel que soit l'âge de l'espace.
    const plein = plafondHeure({ depart, creeLe: new Date(depart - 60_000) });
    await dejaFaits(plein.compteur, 1000, depart);
    expect((await appel(plein.p)).body).toEqual(corpsRefusPlafondDuJour(1000));
    // Le Solo a la même marge, sans la dépasser : 500 aussi, pas 250 + 500.
    const solo = plafondHeure({ offre: 'solo', depart, creeLe: new Date(depart - 60_000) });
    expect((await appel(solo.p)).headers['x-ratelimit-limit']).toBe('500');
  });

  it('🔴 le levier d’urgence (`API_PLAFOND_JOUR=0`) rend AUSSI l’heure d’avant : 500 par heure en Free, avec le texte d’avant, et aucun jour', async () => {
    const h = horloge(MINUIT_29 + 9 * 3_600_000);
    const compteur = new CompteurDebitMemoire(h.now);
    const p = new PlafondEspace(
      { minute: 100_000, heure: 1000, jour: 0 }, { reglage: async () => SANS_REGLAGE }, compteur, plafondGlobalEteint(),
      { limitesApi: async () => ({ ...SANS_LIMITE_D_OFFRE, appelsHeure: DROITS.base.limites.appelsHeure, appelsJour: DROITS.base.limites.appelsJour }) }, h.now,
    );
    await passer(p, 500);
    const refus = await appel(p);
    expect(refus.body).toEqual({ error: 'trop de requêtes : plafond de l’espace atteint, 500 appels par heure', code: 'rate_limited' });
    expect(refus.headers['x-daily-limit']).toBeUndefined();
    expect(plancherDeLHeure(MINUIT_29 + 3_600_000, null, true)).toBe(500);
  });

  it('le plancher de l’heure : 500 avant la date, 500 le premier jour, aucun ensuite ni sans date de création', () => {
    const apres = MINUIT_29 + 3_600_000;
    expect(plancherDeLHeure(MINUIT_29 - 1, null)).toBe(500);
    expect(plancherDeLHeure(apres, new Date(apres - 1000))).toBe(500);
    expect(plancherDeLHeure(apres, new Date(apres - PREMIER_JOUR_MS))).toBe(0);
    expect([plancherDeLHeure(apres, null), plancherDeLHeure(apres, undefined)]).toEqual([0, 0]);
  });

  it('🔴 la date de création voyage avec les limites de l’offre : aucune lecture de plus par appel', async () => {
    const creeLe = new Date('2026-12-30T10:00:00Z');
    const source = limitesApiDesOffres({ offreDe: async () => ({ droits: { limites: DROITS.base.limites }, creeLe }) });
    expect(await source.limitesApi('t')).toMatchObject({ appelsHeure: 100, appelsJour: 1000, creeLe });
    const sans = limitesApiDesOffres({ offreDe: async () => ({ droits: { limites: DROITS.base.limites } }) });
    expect((await sans.limitesApi('t')).creeLe).toBeNull();
  });

  it('🔴 un espace réglé à la main dans /ops garde le texte d’avant, même à 100 par heure : ce n’est pas la grille qui le borne', async () => {
    const { p } = plafondHeure({ reglage: { heure: 100 } });
    await passer(p, 100);
    expect((await appel(p)).body).toEqual({ error: 'trop de requêtes : plafond de l’espace atteint, 100 appels par heure', code: 'rate_limited' });
  });

  it('🔴 le protocole de `/mcp` a son heure, trois fois celle des appels, et son propre message', async () => {
    const { p } = plafondHeure();
    for (let i = 1; i <= 300; i += 1) if (!(await appel(p, 'protocole')).ok) throw new Error(`message ${i} refusé`);
    expect((await appel(p, 'protocole')).body).toEqual({
      error: 'trop de messages de protocole MCP, 300 par heure au plus : gardez la session ouverte entre deux appels d’outils', code: 'rate_limited',
    });
  });

  it('🔴 un appel d’outil de `/mcp` : le refus de l’heure est REMIS à la route (rien n’est envoyé), avec le plafond et l’attente', async () => {
    const { p } = plafondHeure();
    const notes: EtatDuJour[] = [];
    const suivi: SuiviDuJour = { noter: (e) => { notes.push(e); }, rendLeRefus: true };
    await passer(p, 100);
    const r = await appel(p, 'appel', suivi);
    expect(r.ok).toBe(true);
    expect(r.statusCode).toBeNull();
    expect(notes).toEqual([{ max: 1000, consomme: null, desLe: null, maxHeure: 100, consommeHeure: null, refuse: 'heure', attenteS: 3600 }]);
    // Un appel accepté dit l'heure de la formule avec le jour.
    const autre = plafondHeure();
    const vues: EtatDuJour[] = [];
    await appel(autre.p, 'appel', { noter: (e) => { vues.push(e); }, rendLeRefus: true });
    expect(vues).toEqual([{ max: 1000, consomme: 1, desLe: null, maxHeure: 100, consommeHeure: 1, refuse: null, attenteS: 15 * 3600 }]);
  });

  it('🔴 le compte de l’heure n’est remis que si c’est la grille qui borne l’heure : ni un réglage de /ops, ni les 24 premières heures', async () => {
    const compteApres = async (p: PlafondEspace, n: number): Promise<number | null> => {
      await passer(p, n - 1);
      const vues: EtatDuJour[] = [];
      await appel(p, 'appel', { noter: (e) => { vues.push(e); }, rendLeRefus: true });
      return vues[0]!.consommeHeure;
    };
    expect(await compteApres(plafondHeure().p, 80)).toBe(80);
    // Leur heure n'est pas celle de la formule : la comparer à 100 annoncerait un refus qui ne viendra pas.
    expect(await compteApres(plafondHeure({ reglage: { heure: 400 } }).p, 80)).toBeNull();
    expect(await compteApres(plafondHeure({ creeLe: new Date(MINUIT_29) }).p, 80)).toBeNull();
  });

  it('🔴 les refus de l’heure RENDUS sont bornés par minute : au-delà, le 429 d’avant, sans traverser la garde', async () => {
    const { p, h } = plafondHeure();
    const suivi: SuiviDuJour = { noter: () => {}, rendLeRefus: true };
    await passer(p, 100);
    for (let i = 1; i <= REFUS_RENDUS_PAR_MINUTE; i += 1) expect((await appel(p, 'appel', suivi)).ok, `refus rendu ${i}`).toBe(true);
    // Au-delà de la borne : le 429 de DÉBIT d'avant, sans formule. La garde ne sait pas si son client est de ceux à qui
    // aucune offre ne se dit, et les refus rendus juste avant ont déjà dit la formule à qui pouvait la lire.
    const au_dela = await appel(p, 'appel', suivi);
    expect(au_dela.ok).toBe(false);
    expect(au_dela.statusCode).toBe(429);
    expect(au_dela.body).toEqual({ error: 'trop de requêtes : plafond de l’espace atteint, 100 appels par heure', code: 'rate_limited' });
    expect(JSON.stringify(au_dela.body)).not.toMatch(/Solo|Pro\b|offre|upgradeUrl/);
    // Sans personne pour rendre le refus (`/v1`), le même plafond garde son 429 qui nomme la formule.
    expect((await appel(p)).body).toEqual(corpsRefusPlafondDeLHeure(100));
    // La minute suivante en rend de nouveau.
    h.avancer(60_000);
    expect((await appel(p, 'appel', suivi)).ok).toBe(true);
    expect(REFUS_RENDUS_PAR_MINUTE).toBe(30);
  });

  it('🔴 la phrase du refus de l’heure : la limite, la formule suivante avec son prix, l’adresse de l’offre, et rien d’autre', async () => {
    await avecSolo(true, () => {
      expect(phrasePlafondDeLHeure(100)).toMatch(/^Limite de l’heure atteinte : 100 appels par heure en offre Free\. La formule Solo \(15 € HT par mois\) en permet 250 : https?:\/\/.*\/offre$/);
      expect(phrasePlafondDeLHeure(250)).toMatch(/^Limite de l’heure atteinte : 250 appels par heure en formule Solo\. L’offre Pro en permet 1.000 : https?:\/\/.*\/offre$/);
      // Ni un Pro, ni un plancher, ni une valeur hors grille : aucune formule à proposer, le texte d'avant reste.
      for (const max of [500, 1000, 3000, 42]) expect(phrasePlafondDeLHeure(max), String(max)).toBeNull();
      expect(corpsRefusPlafondDeLHeure(1000)).toBeNull();
    });
    await avecSolo(false, () => {
      expect(phrasePlafondDeLHeure(100)).toMatch(/en offre Free\. L’offre Pro en permet 1.000 : /);
    });
  });
});

describe('ce que le plafond du jour DIT', () => {

  it('🔴 le refus d’une Free : la limite, quand elle repart, la formule Solo avec son prix et l’adresse de l’offre', async () => {
    await avecSolo(true, () => {
      expect(phrasePlafondDuJour(1000)).toMatch(
        /^Limite du jour atteinte : 1.000 appels par jour en offre Free, remise à zéro à minuit \(heure de Paris\)\. La formule Solo \(15 € HT par mois\) en permet 5.000 : https?:\/\/.*\/offre$/,
      );
    });
  });

  it('🔴 le Solo n’est pas proposé quand il n’est pas en vente : la Free est renvoyée au Pro', async () => {
    await avecSolo(false, () => {
      const p = phrasePlafondDuJour(1000);
      expect(p).not.toMatch(/Solo/);
      expect(p).toMatch(/L’offre Pro n’a pas de plafond par jour : https?:\/\/.*\/offre$/);
    });
  });

  it('🔴 AUCUN de ces textes ne dit comment rester sous le plafond sans payer', async () => {
    await avecSolo(true, () => {
      const textes = [
        phrasePlafondDuJour(1000), phrasePlafondDuJour(5000),
        lignePlafondDuJour({ max: 1000, consomme: 812, desLe: null }), lignePlafondDuJour({ max: 5000, consomme: 10, desLe: null }),
        lignePlafondDuJour({ max: 1000, consomme: null, desLe: PLAFOND_JOUR_DES_LE }),
        phrasePlafondDeLHeure(100)!, phrasePlafondDeLHeure(250)!,
        lignePlafondDuJour({ max: 1000, consomme: 812, desLe: null, maxHeure: 100 }), lignePlafondDuJour({ max: 5000, consomme: 10, desLe: null, maxHeure: 250 }),
        lignePlafondDuJour({ max: 1000, consomme: 90, desLe: null, maxHeure: 100, consommeHeure: 85 }),
        lignePlafondDuJour({ max: 1000, consomme: null, desLe: PLAFOND_JOUR_DES_LE, maxHeure: 100 }),
      ];
      for (const t of textes) {
        expect(t).not.toMatch(/webhook|relis|relire|moins souvent|écrivez-nous|contactez|support|continu/i);
        expect(t).toContain(adresseOffre());
      }
    });
  });

  it('🔴 la ligne des outils : le plafond, le consommé du jour, la remise à zéro, et la SEULE formule qui en ouvre plus', async () => {
    await avecSolo(true, () => {
      expect(lignePlafondDuJour({ max: 1000, consomme: 812, desLe: null })).toMatch(
        /^Plafond du jour : 1.000 appels à l’API et au MCP par jour en offre Free, 812 utilisés aujourd’hui, remise à zéro à minuit \(heure de Paris\)\. Dis-le à la personne si ce n’est pas déjà fait : à 1.000 appels dans la journée, les suivants sont refusés jusqu’à minuit \(heure de Paris\)\. Seule la formule Solo \(15 € HT par mois\) en ouvre 5.000 : https?:\/\/.*\/offre$/,
      );
      expect(lignePlafondDuJour({ max: 5000, consomme: 4999, desLe: null })).toMatch(
        /^Plafond du jour : 5.000 appels à l’API et au MCP par jour en formule Solo, 4.999 utilisés aujourd’hui, remise à zéro à minuit \(heure de Paris\)\. Dis-le à la personne [^.]*\. Seule l’offre Pro n’a pas de plafond par jour : https?:\/\/.*\/offre$/,
      );
      // Le compteur compte aussi les appels refusés : la ligne ne dit jamais plus que le plafond.
      expect(lignePlafondDuJour({ max: 1000, consomme: 1375, desLe: null })).toMatch(/, 1.000 utilisés aujourd’hui,/);
    });
  });

  it('🔴 avant le 29 décembre 2026, la ligne dit à partir de QUAND la limite s’applique', async () => {
    await avecSolo(true, () => {
      expect(lignePlafondDuJour({ max: 1000, consomme: null, desLe: PLAFOND_JOUR_DES_LE })).toMatch(
        /^À partir du 29 décembre 2026 : 1.000 appels à l’API et au MCP par jour en offre Free, remise à zéro à minuit \(heure de Paris\)\. Seule la formule Solo \(15 € HT par mois\) en ouvre 5.000 : /,
      );
    });
  });

  it('🔴 la ligne des outils dit les DEUX limites de la formule, et la seule qui en ouvre plus', async () => {
    await avecSolo(true, () => {
      expect(lignePlafondDuJour({ max: 1000, consomme: 812, desLe: null, maxHeure: 100 })).toMatch(
        /^Plafonds : 100 appels à l’API et au MCP par heure et 1.000 par jour en offre Free, 812 utilisés aujourd’hui, remise à zéro du jour à minuit \(heure de Paris\)\. Dis-le à la personne [^.]*\. Seule la formule Solo \(15 € HT par mois\) en ouvre 250 et 5.000 : https?:\/\/.*\/offre$/,
      );
      expect(lignePlafondDuJour({ max: 5000, consomme: 40, desLe: null, maxHeure: 250 })).toMatch(
        /^Plafonds : 250 appels à l’API et au MCP par heure et 5.000 par jour en formule Solo, 40 utilisés aujourd’hui, remise à zéro du jour à minuit \(heure de Paris\)\. Seule l’offre Pro en ouvre 1.000 par heure, sans plafond par jour : https?:\/\/.*\/offre$/,
      );
      expect(lignePlafondDuJour({ max: 1000, consomme: null, desLe: PLAFOND_JOUR_DES_LE, maxHeure: 100 })).toMatch(
        /^À partir du 29 décembre 2026 : 100 appels à l’API et au MCP par heure et 1.000 par jour en offre Free, remise à zéro du jour à minuit \(heure de Paris\)\. Seule la formule Solo \(15 € HT par mois\) en ouvre 250 et 5.000 : /,
      );
    });
  });

  it('un plafond qui n’est celui d’aucune formule ne propose rien', () => {
    expect(phrasePlafondDuJour(1234)).toMatch(/^Limite du jour atteinte : 1.234 appels par jour, remise à zéro à minuit \(heure de Paris\)\.$/);
  });
});

describe('la semaine de Paris, l’occasion de l’e-mail du plafond atteint', () => {
  it('une semaine ISO, lue sur le jour civil de Paris', () => {
    // Jeudi 29 décembre 2026 à minuit de Paris : la 53e semaine de 2026, qui court jusqu'au dimanche 3 janvier 2027.
    expect(semaineDeParis(Date.UTC(2026, 11, 30, 23, 0, 0))).toBe('2026-S53');
    // Le premier jour du plafond, un mardi, est dans la même semaine.
    expect(semaineDeParis(MINUIT_29)).toBe('2026-S53');
    expect(semaineDeParis(Date.UTC(2027, 0, 3, 22, 59, 59))).toBe('2026-S53');
    // Lundi 4 janvier 2027 à minuit de Paris (23 h UTC la veille) : la première semaine de 2027.
    expect(semaineDeParis(Date.UTC(2027, 0, 3, 23, 0, 0))).toBe('2027-S01');
    expect(semaineDeParis(Date.UTC(2027, 5, 15, 12, 0, 0))).toBe('2027-S24');
  });
});

/**
 * DANS UNE RELATION D'AGENCE (relecture du lot, 2026-12-27) : ni une agence ni son marchand ne peut acheter la formule qu'un
 * refus nommerait, et l'équipe d'une agence compte sur SON espace les appels faits chez tous ses clients. Ces espaces gardent
 * les appels d'avant, et la règle se pose sur les droits de l'espace, d'où tout le reste la lit.
 */
describe('dans une relation d’agence, les plafonds vendus ne valent pas', () => {
  it('🔴 la règle : aucun plafond du jour, 500 appels par heure au moins, quelle que soit la formule', () => {
    expect(APPELS_HEURE_D_AGENCE).toBe(500);
    expect(appelsHorsVente(DROITS.base.limites)).toEqual({ appelsMois: null, appelsJour: null, appelsHeure: 500 });
    expect(appelsHorsVente(DROITS.solo.limites)).toEqual({ appelsMois: null, appelsJour: null, appelsHeure: 500 });
    // Une formule plus large garde son heure ; « sans plafond » reste sans plafond.
    expect(appelsHorsVente(DROITS.pro.limites)).toEqual({ appelsMois: null, appelsJour: null, appelsHeure: DROITS.pro.limites.appelsHeure });
    expect(appelsHorsVente({ appelsHeure: null })).toEqual({ appelsMois: null, appelsJour: null, appelsHeure: null });
  });

  it('🔴 elle se pose sur les DROITS de l’espace, pour l’agence (suspendue ou non) comme pour son marchand', () => {
    const src = readFileSync(resolve(__dirname, '../src/offres/offre.pg.ts'), 'utf8');
    expect(src).toContain('if (agence !== null) Object.assign(droits.limites, appelsHorsVente(droits.limites));');
  });

  it('🔴 avec ces droits, une Free d’agence passe le 101e appel de l’heure et le 1 001e du jour ; sa 501e est un refus de débit, sans formule', async () => {
    const limites: LimitesApiOffre = { ...SANS_LIMITE_D_OFFRE, ...appelsHorsVente(DROITS.base.limites) };
    const { p, compteur, h } = plafond({ limites });
    // Le jour est déjà au-delà de ce qu'une Free aurait : rien ne le plafonne ici.
    await dejaFaits(compteur, 1000, h.now());
    for (let i = 1; i <= 500; i += 1) {
      const r = await appel(p);
      if (!r.ok) throw new Error(`appel ${i} refusé`);
      if (r.headers['x-daily-limit'] !== undefined) throw new Error(`appel ${i} : un en-tête du jour sans plafond du jour`);
    }
    const refus = await appel(p);
    expect(refus.ok).toBe(false);
    expect(refus.statusCode).toBe(429);
    expect(refus.body).toMatchObject({ code: 'rate_limited' });
    expect(JSON.stringify(refus.body)).not.toMatch(/Solo|Pro|upgradeUrl/);
  });
});
