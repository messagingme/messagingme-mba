import { describe, it, expect } from 'vitest';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { makeRequireApiKey } from '../src/auth/api-key';
import { RateLimiter } from '../src/auth/rate-limit';
import { PlafondEspace, SANS_LIMITE_D_OFFRE, SANS_REGLAGE, type LimitesApiOffre, type SuiviDuJour } from '../src/auth/plafond-espace';
import {
  PLAFOND_JOUR_DES_LE, PREFIXE_APPELS, appelsDuJour, appelsDuJourEnVigueur, comptageDuJour, plafondDuJourEnVigueur, type EtatDuJour,
} from '../src/auth/plafond-jour';
import { adresseOffre, corpsRefusPlafondDuJour, lignePlafondDuJour, phrasePlafondDuJour } from '../src/offres/refus';
import { DROITS } from '../src/offres/offres';
import { semaineDeParis } from '../src/offres/compteurs';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';
import type { CompteurDebit } from '../src/db/debit';
import type { ApiKeyLookup } from '../src/auth/api-key-store.pg';
import { sha256Hex } from '../src/lib/signature';
import { config } from '../src/config';
import { cleApiDeTest, aucunJetonOauth } from './aide/cle-api';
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
  it('🔴 AVANT sa date d’application, rien n’est compté ni refusé, et aucun en-tête du jour n’est posé', async () => {
    // 23 h 59 min 59 à Paris, le 28 décembre 2026.
    const { p, h, compteur } = plafond({ depart: MINUIT_29 - 1000 });
    expect(plafondDuJourEnVigueur(h.now())).toBe(false);
    for (let i = 0; i < 1100; i += 1) {
      const r = await appel(p);
      if (!r.ok) throw new Error(`appel ${i} refusé avant la date`);
      if (i === 0) expect(Object.keys(r.headers).filter((k) => k.startsWith('x-daily'))).toEqual([]);
    }
    expect(await compteur.lister(`${PREFIXE_APPELS}jour|`, 10 * 86_400_000)).toEqual([]);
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

  it('🔴 un Pro n’a pas de fenêtre du jour : rien de compté, aucun en-tête, et son suivi n’est jamais appelé', async () => {
    const { p, h, compteur } = plafond({ offre: 'pro' });
    const notes: EtatDuJour[] = [];
    const r = await appel(p, 'appel', { noter: (e) => { notes.push(e); }, rendLeRefus: true });
    expect(r.ok).toBe(true);
    expect(Object.keys(r.headers).filter((k) => k.startsWith('x-daily'))).toEqual([]);
    expect(await appelsDuJour(compteur, T, h.now())).toBe(0);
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
      { max: 1000, consomme: 1, desLe: null, refuse: false, attenteS: 15 * 3600 },
      { max: 1000, consomme: 2, desLe: null, refuse: false, attenteS: 15 * 3600 },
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
    expect(notes).toEqual([{ max: 1000, consomme: 1001, desLe: null, refuse: true, attenteS: 15 * 3600 }]);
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
    expect(notes).toEqual([{ max: 1000, consomme: null, desLe: '2026-12-29', refuse: false, attenteS: null }]);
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
    const g = makeRequireApiKey(new FauxCles(), { espace: p, relais: new RateLimiter(1000, 60_000, h.now) }, new RateLimiter(1000, 60_000, h.now), aucunJetonOauth);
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
    expect(req.plafondDuJour).toMatchObject({ max: 1000, refuse: true, consomme: 1001 });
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
    expect(outil.plafondDuJour).toMatchObject({ max: 1000, consomme: 1, refuse: false });
    const proto = requete('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    await g(proto, fauxReply().reply);
    expect(proto.plafondDuJour).toBeUndefined();
  });
});

describe('ce que le plafond du jour DIT', () => {
  const avecSolo = async (enVente: boolean, f: () => void | Promise<void>): Promise<void> => {
    const avant = { cle: config.STRIPE_SECRET_KEY, mois: config.STRIPE_PRIX_SOLO_MOIS, an: config.STRIPE_PRIX_SOLO_AN, devises: config.DEVISES_EN_VENTE };
    try {
      Object.assign(config, enVente
        ? { STRIPE_SECRET_KEY: 'rk_test_x', STRIPE_PRIX_SOLO_MOIS: 'price_solo_mois', STRIPE_PRIX_SOLO_AN: 'price_solo_an', DEVISES_EN_VENTE: ['eur'] }
        : { STRIPE_SECRET_KEY: '', STRIPE_PRIX_SOLO_MOIS: '', STRIPE_PRIX_SOLO_AN: '' });
      await f();
    } finally {
      Object.assign(config, { STRIPE_SECRET_KEY: avant.cle, STRIPE_PRIX_SOLO_MOIS: avant.mois, STRIPE_PRIX_SOLO_AN: avant.an, DEVISES_EN_VENTE: avant.devises });
    }
  };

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
        /^Plafond du jour : 1.000 appels à l’API et au MCP par jour en offre Free, 812 utilisés aujourd’hui, remise à zéro à minuit \(heure de Paris\)\. Seule la formule Solo \(15 € HT par mois\) en ouvre 5.000 : https?:\/\/.*\/offre$/,
      );
      expect(lignePlafondDuJour({ max: 5000, consomme: 4999, desLe: null })).toMatch(
        /^Plafond du jour : 5.000 appels à l’API et au MCP par jour en formule Solo, 4.999 utilisés aujourd’hui, remise à zéro à minuit \(heure de Paris\)\. Seule l’offre Pro n’a pas de plafond par jour : https?:\/\/.*\/offre$/,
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
