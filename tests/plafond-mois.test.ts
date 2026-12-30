import { describe, it, expect } from 'vitest';
import type { FastifyReply } from 'fastify';
import {
  PlafondEspace, SANS_LIMITE_D_OFFRE, SANS_REGLAGE, type LimitesApiOffre, type SuiviDuJour,
} from '../src/auth/plafond-espace';
import { PREFIXE_APPELS, PREFIXE_JOURS_D_APPELS, comptageDuJour, type EtatDuJour } from '../src/auth/plafond-jour';
import {
  GARDER_MOIS_MS, PLAFOND_MOIS_DES_LE, PREFIXE_MOIS_D_APPELS, appelsDuMoisEnVigueur, comptageDuMois, lireCleDuMois, plafondDuMoisEnVigueur,
} from '../src/auth/plafond-mois';
import { adresseOffre, corpsRefusPlafondDuJour, corpsRefusPlafondDuMois, phrasePlafondDuMois } from '../src/offres/refus';
import { DROITS, ORDRE_DES_OFFRES, appelsHorsVente } from '../src/offres/offres';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';
import { memoireDesPleines, type CompteurDebit } from '../src/db/debit';
import { plafondGlobalEteint } from './aide/plafonds';

/**
 * LE PLAFOND D'APPELS PAR MOIS (décision de Julien du 2026-12-30, plan
 * `docs/superpowers/plans/2026-12-30-plafond-appels-mois.md`) : 10 000 appels par mois civil de Paris en Free, 50 000 en
 * Solo, aucun au-delà, à partir du 1er janvier 2027.
 *
 * 🔴 CE QUE CE FICHIER TIENT : le 10 001e appel du mois est refusé, avec la formule qui en ouvre plus ; un appel que le jour
 * ou l'heure refuse n'entame PAS le mois ; le compte repart le 1er à minuit de Paris ; rien n'est compté avant la date ;
 * `API_PLAFOND_JOUR=0` l'éteint ; un Pro et une agence n'en ont pas ; et le compteur muet laisse passer.
 */

/** Minuit de Paris du 1er janvier 2027 (UTC+1), le premier instant où il s'applique, et celui du 1er février. */
const JANVIER = Date.UTC(2026, 11, 31, 23, 0, 0);
const FEVRIER = Date.UTC(2027, 0, 31, 23, 0, 0);
const H = 3_600_000;
const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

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
const limitesDe = (offre: 'base' | 'solo' | 'pro'): LimitesApiOffre => ({
  ...SANS_LIMITE_D_OFFRE, appelsJour: DROITS[offre].limites.appelsJour, appelsMois: DROITS[offre].limites.appelsMois,
});

function plafond(o: { limites?: LimitesApiOffre; depart?: number; minute?: number; jour?: number; compteur?: CompteurDebit } = {}) {
  const h = horloge(o.depart ?? JANVIER + 9 * 24 * H + 9 * H);
  const compteur = o.compteur ?? new CompteurDebitMemoire(h.now);
  const p = new PlafondEspace(
    { minute: o.minute ?? 100_000, heure: 1_000_000, ...(o.jour === undefined ? {} : { jour: o.jour }) },
    { reglage: async () => SANS_REGLAGE }, compteur, plafondGlobalEteint(), { limitesApi: async () => o.limites ?? limitesDe('base') }, h.now,
  );
  return { p, h, compteur };
}
async function appel(p: PlafondEspace, famille: 'appel' | 'protocole' = 'appel', suivi?: SuiviDuJour) {
  const { reply, state } = fauxReply();
  return { ok: await p.consommer(T, reply, famille, suivi), ...state };
}
/** Pose d'un coup `n` appels dans le mois du compte, sous la clé que le plafond écrit. */
const dejaFaits = (compteur: CompteurDebit, n: number, instant: number) => compteur.compter([{ ...comptageDuMois(T, instant), pas: n }]);
const compteDuMois = async (compteur: CompteurDebit): Promise<number[]> => (await compteur.lister(PREFIXE_MOIS_D_APPELS, 70 * 24 * H)).map((l) => l.n);

describe('la grille', () => {
  it('🔴 10 000 en Free, 50 000 en Solo, aucun au-delà ; une formule qui a un plafond du mois en a un du jour, et le mois vaut plus que le jour', () => {
    expect(ORDRE_DES_OFFRES.map((o) => DROITS[o].limites.appelsMois)).toEqual([10_000, 50_000, null, null, null]);
    for (const o of ORDRE_DES_OFFRES) {
      const { appelsJour, appelsMois } = DROITS[o].limites;
      if (appelsMois !== null) expect(appelsJour, o).not.toBeNull();
      if (appelsMois !== null) expect(appelsMois, o).toBeGreaterThan(appelsJour!);
    }
    expect(appelsHorsVente(DROITS.base.limites).appelsMois).toBeNull();
  });
});

describe('le plafond du mois d’une Free', () => {
  it('🔴 le 10 000e appel passe, le 10 001e est refusé : 429 `quota_exceeded`, la phrase, l’adresse de l’offre, `retry-after` jusqu’au 1er', async () => {
    const { p, h, compteur } = plafond();
    await dejaFaits(compteur, 9_999, h.now());
    expect((await appel(p)).ok).toBe(true);
    const refus = await appel(p);
    expect(refus.ok).toBe(false);
    expect(refus.statusCode).toBe(429);
    expect(refus.body).toEqual(corpsRefusPlafondDuMois(10_000));
    expect(refus.body).toMatchObject({ code: 'quota_exceeded', limite: 'appelsMois', max: 10_000, upgradeUrl: adresseOffre() });
    expect(refus.headers).toMatchObject({
      'retry-after': String((FEVRIER - h.now()) / 1000), 'x-monthly-limit': '10000', 'x-monthly-remaining': '0', 'x-monthly-reset': String(FEVRIER / 1000),
      'x-ratelimit-limit': '10000', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(FEVRIER / 1000),
    });
  });

  it('🔴 la phrase : la limite, quand elle repart, une formule et une adresse ; sans offre, aucune formule nommée ; un nombre qui n’est celui d’aucune formule ne propose rien', () => {
    expect(phrasePlafondDuMois(10_000)).toMatch(/^Limite du mois atteinte : 10.000 appels par mois en offre Free, remise à zéro le 1er du mois prochain \(heure de Paris\)\. (La formule Solo|L’offre Pro) .* : https?:\/\/.*\/offre$/);
    expect(phrasePlafondDuMois(50_000)).toMatch(/50.000 appels par mois en formule Solo, .*\. L’offre Pro n’a pas de plafond par mois : https?:\/\/.*\/offre$/);
    expect(phrasePlafondDuMois(10_000, { sansOffre: true })).toMatch(/Une autre formule relève cette limite : /);
    expect(phrasePlafondDuMois(10_000, { sansOffre: true })).not.toMatch(/Solo|Pro\b/);
    expect(phrasePlafondDuMois(77)).toBe('Limite du mois atteinte : 77 appels par mois, remise à zéro le 1er du mois prochain (heure de Paris).');
  });

  it('chaque appel accepté dit le mois, à côté du jour', async () => {
    const { p } = plafond();
    expect((await appel(p)).headers).toMatchObject({ 'x-monthly-limit': '10000', 'x-monthly-remaining': '9999', 'x-monthly-reset': String(FEVRIER / 1000), 'x-daily-remaining': '999' });
  });

  it('🔴 un appel que le JOUR refuse n’entame pas le mois : une boucle bloquée chaque jour ne vide pas son mois', async () => {
    const { p, h, compteur } = plafond();
    await compteur.compter([{ ...comptageDuJour(PREFIXE_APPELS, T, h.now()).comptage, pas: 999 }]);
    expect((await appel(p)).ok).toBe(true);
    for (let i = 0; i < 25; i += 1) expect((await appel(p)).body).toEqual(corpsRefusPlafondDuJour(1000));
    expect(await compteDuMois(compteur)).toEqual([1]);
    expect((await compteur.lister(PREFIXE_JOURS_D_APPELS, 24 * H)).map((l) => l.n)).toEqual([1025]);
  });

  it('un appel que la MINUTE refuse n’entame pas le mois ; un refus du mois, lui, compte dans la minute : une boucle retombe sous elle', async () => {
    const { p, h, compteur } = plafond({ minute: 2 });
    await dejaFaits(compteur, 10_000, h.now());
    for (let i = 0; i < 2; i += 1) expect((await appel(p)).body).toMatchObject({ limite: 'appelsMois' });
    expect((await appel(p)).body).toEqual({ error: 'trop de requêtes : plafond de l’espace atteint, 2 appels par minute', code: 'rate_limited' });
    expect(await compteDuMois(compteur)).toEqual([10_000]);
  });

  it('🔴 une Free bloquée qui passe en Solo ne paie pas ses refus : le Solo repart des appels SERVIS', async () => {
    const h = horloge(JANVIER + 20 * 24 * H);
    const compteur = memoireDesPleines(new CompteurDebitMemoire(h.now), h.now);
    await dejaFaits(compteur, 10_000, h.now());
    const free = new PlafondEspace(
      { minute: 100_000, heure: 1_000_000 }, { reglage: async () => SANS_REGLAGE }, compteur, plafondGlobalEteint(), { limitesApi: async () => limitesDe('base') }, h.now,
    );
    for (let i = 0; i < 500; i += 1) expect((await appel(free)).ok).toBe(false);
    // La même copie, dont la mémoire retient le mois plein de la Free : le plafond plus haut du Solo repasse par le compteur.
    const solo = new PlafondEspace(
      { minute: 100_000, heure: 1_000_000 }, { reglage: async () => SANS_REGLAGE }, compteur, plafondGlobalEteint(), { limitesApi: async () => limitesDe('solo') }, h.now,
    );
    expect((await appel(solo)).headers).toMatchObject({ 'x-monthly-limit': '50000', 'x-monthly-remaining': '39999' });
  });

  it('🔴 le compte repart le 1er à MINUIT DE PARIS, et la ligne du mois clos reste lisible 35 jours', async () => {
    const { p, h, compteur } = plafond({ depart: FEVRIER - 1000 });
    await dejaFaits(compteur, 10_000, h.now());
    expect((await appel(p)).ok).toBe(false);
    h.aller(FEVRIER);
    expect((await appel(p)).headers).toMatchObject({ 'x-monthly-remaining': '9999', 'x-monthly-reset': String(Date.UTC(2027, 1, 28, 23, 0, 0) / 1000) });
    expect(await compteDuMois(compteur)).toHaveLength(2);
    h.aller(FEVRIER + GARDER_MOIS_MS);
    expect(await compteDuMois(compteur)).toEqual([1]);
  });
});

describe('ce que le plafond du mois ne touche pas', () => {
  it('🔴 AVANT le 1er janvier 2027 : ni compté, ni annoncé, ni refusé, et la vue de l’offre dit « inconnu »', async () => {
    const { p, h, compteur } = plafond({ depart: JANVIER - 1000 });
    expect(PLAFOND_MOIS_DES_LE).toBe('2027-01-01');
    expect(plafondDuMoisEnVigueur(h.now())).toBe(false);
    const avant = await appel(p);
    expect(avant.ok).toBe(true);
    expect(Object.keys(avant.headers).filter((k) => k.startsWith('x-monthly'))).toEqual([]);
    expect(await compteDuMois(compteur)).toEqual([]);
    expect(await appelsDuMoisEnVigueur(compteur, T, h.now())).toBeNull();
    h.avancer(1000);
    expect((await appel(p)).headers['x-monthly-remaining']).toBe('9999');
    expect(await appelsDuMoisEnVigueur(compteur, T, h.now())).toBe(1);
  });

  it('🔴 `API_PLAFOND_JOUR=0` l’éteint avec le jour : ni compté, ni refusé', async () => {
    const { p, h, compteur } = plafond({ jour: 0 });
    await dejaFaits(compteur, 20_000, h.now());
    const r = await appel(p);
    expect(r.ok).toBe(true);
    expect(Object.keys(r.headers).filter((k) => k.startsWith('x-monthly'))).toEqual([]);
    expect(await compteDuMois(compteur)).toEqual([20_000]);
  });

  it('🔴 un Pro et l’espace d’une agence : rien n’est écrit pour le mois, une seule instruction du compteur par appel', async () => {
    for (const limites of [limitesDe('pro'), { ...limitesDe('base'), ...appelsHorsVente(DROITS.base.limites) }]) {
      let instructions = 0;
      const memoire = new CompteurDebitMemoire(() => JANVIER + H);
      const { p } = plafond({ depart: JANVIER + H, limites, compteur: { compter: (c) => { instructions += 1; return memoire.compter(c); }, lister: (a, b) => memoire.lister(a, b) } });
      expect(Object.keys((await appel(p)).headers).filter((k) => k.startsWith('x-monthly'))).toEqual([]);
      expect(instructions).toBe(1);
      expect(await compteDuMois(memoire)).toEqual([]);
    }
  });

  it('🔴 un message de protocole de `/mcp` n’entre pas dans le mois, et passe quand le mois est plein', async () => {
    const { p, h, compteur } = plafond();
    await dejaFaits(compteur, 10_000, h.now());
    expect((await appel(p, 'protocole')).ok).toBe(true);
    expect(await compteDuMois(compteur)).toEqual([10_000]);
  });

  it('🔴 le compteur du mois muet laisse passer, le jour restant dit : le plafond ne devient pas la panne', async () => {
    const memoire = new CompteurDebitMemoire(() => JANVIER + H);
    const { p } = plafond({
      depart: JANVIER + H,
      compteur: { compter: async (c) => { if (c[0]!.cle.startsWith(PREFIXE_MOIS_D_APPELS)) throw new Error('base indisponible'); return memoire.compter(c); }, lister: (a, b) => memoire.lister(a, b) },
    });
    const notes: EtatDuJour[] = [];
    const r = await appel(p, 'appel', { noter: (e) => { notes.push(e); }, rendLeRefus: true });
    expect(r.ok).toBe(true);
    expect(r.headers['x-daily-remaining']).toBe('999');
    expect(r.headers['x-monthly-limit']).toBeUndefined();
    expect(notes[0]).toMatchObject({ refuse: null, consomme: 1 });
    expect(notes[0]!.consommeMois).toBeUndefined();
  });
});

describe('le suivi (un appel d’outil de `/mcp`)', () => {
  it('🔴 accepté : l’état porte le mois ; refusé : `refuse: mois`, sans 429, avec l’attente jusqu’au 1er', async () => {
    const { p, h, compteur } = plafond();
    const notes: EtatDuJour[] = [];
    const suivi: SuiviDuJour = { noter: (e) => { notes.push(e); }, rendLeRefus: true };
    await appel(p, 'appel', suivi);
    expect(notes[0]).toMatchObject({ max: 1000, consomme: 1, maxMois: 10_000, consommeMois: 1, refuse: null });
    await dejaFaits(compteur, 9_999, h.now());
    const r = await appel(p, 'appel', suivi);
    expect(r.ok).toBe(true);
    expect(r.statusCode).toBeNull();
    expect(notes[1]).toMatchObject({ max: 1000, maxMois: 10_000, consommeMois: 10_000, refuse: 'mois', attenteS: (FEVRIER - h.now()) / 1000 });
  });

  it('un suivi qui ne rend pas le refus le laisse à `consommer`', async () => {
    const { p, h, compteur } = plafond();
    await dejaFaits(compteur, 10_000, h.now());
    expect((await appel(p, 'appel', { noter: () => {}, rendLeRefus: false })).statusCode).toBe(429);
  });
});

describe('les lignes du compteur', () => {
  it('la clé se relit, et le préfixe du mois ne prend ni le jour ni le protocole', () => {
    const c = comptageDuMois(T, JANVIER);
    expect(c).toMatchObject({ cle: `api.mois|${T}|2027-01`, max: null, origineMs: JANVIER, dureeMs: FEVRIER - JANVIER });
    expect(lireCleDuMois({ cle: c.cle, n: 12 })).toEqual({ tenantId: T, mois: '2027-01', n: 12 });
    for (const cle of [`api.jour|${T}|2027-01-01`, `api.mois|pas-un-uuid|2027-01`, `api.mois|${T}`]) expect(lireCleDuMois({ cle, n: 1 }), cle).toBeNull();
  });

  it('la lecture d’un compte ne prend que sa ligne ; un compteur muet LÈVE', async () => {
    const compteur = new CompteurDebitMemoire(() => JANVIER + H);
    await compteur.compter([{ ...comptageDuMois(T, JANVIER + H), pas: 5 }]);
    await compteur.compter([{ ...comptageDuMois('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', JANVIER + H), pas: 9 }]);
    expect(await appelsDuMoisEnVigueur(compteur, T, JANVIER + H)).toBe(5);
    await expect(appelsDuMoisEnVigueur({ lister: async () => { throw new Error('muet'); } }, T, JANVIER + H)).rejects.toThrow('muet');
  });
});
