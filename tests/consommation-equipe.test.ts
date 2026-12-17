import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { TACHES_PAR_ROLE } from '../src/worker/roles';
import { lireConsommationEquipe, creerVeilleVercel, ConsommationIllisible, SEUILS_POURCENT, type ConsommationEquipe } from '../src/agent/llm/consommation-equipe';
import { SEUIL_VERCEL_ORANGE_POURCENT, SEUIL_VERCEL_ROUGE_POURCENT, teinteVercel, fmtDollars } from '../web/lib/ops-mesures';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';
import type { CompteurDebit } from '../src/db/debit';
import type { HttpGet } from '../src/lib/http-get';

/**
 * 🔴 LE PLAFOND D'ÉQUIPE DE VERCEL (lot 14, A) : 100 $ par mois sur la passerelle d'IA, et à 100 % chaque bot de chaque
 * client se tait d'un coup. On lit la consommation chaque heure et on prévient à 80 % puis à 95 %, une fois par seuil et
 * par mois, même à travers les redémarrages (le « une fois » est tenu en base, `compteurs_debit`).
 *
 * La forme de la réponse de `GET /ai-gateway/budgets/list` n'est pas dans la documentation de Vercel : elle a été
 * MESURÉE en lecture seule le 2026-10-12. Ce jour-là, le compteur de l'équipe disait 0 $ quand les clés mensuelles en
 * disaient 7,96 : la jauge retient le plus grand des deux, ce qui est juste si le compteur de l'équipe l'est (une clé
 * compte aussi pour l'équipe, la somme des clés ne le dépasse pas) et prudent s'il est en retard.
 */

const reponse = (budgets: unknown[]) => ({ budgets });
const equipe = (limitAmount: number, currentSpend: number, o: Record<string, unknown> = {}) => ({
  quotaEntityId: 'team_id_t', scopeType: 'team', scopeId: 'team_id_t', limitAmount, currentSpend, currentByokSpend: 0,
  includeByokInQuota: false, refreshPeriod: 'monthly', active: true, archived: false, createdAt: 1, updatedAt: 2, ...o,
});
const cle = (currentSpend: number, refreshPeriod = 'monthly', o: Record<string, unknown> = {}) => ({
  quotaEntityId: 'api_key_id_k', scopeType: 'api-key', scopeId: 'k', limitAmount: 15, currentSpend, currentByokSpend: 0,
  includeByokInQuota: false, refreshPeriod, active: true, archived: false, createdAt: 1, updatedAt: 2, ...o,
});

function http(status: number, json: unknown) {
  const appels: Array<{ url: string; headers: Record<string, string> }> = [];
  const h: HttpGet = { get: async (url, headers) => { appels.push({ url, headers }); return { status, json }; } };
  return { h, appels };
}

describe('lireConsommationEquipe', () => {
  it('lit le budget de l’équipe et la somme des clés mensuelles actives, avec le jeton de compte', async () => {
    const { h, appels } = http(200, reponse([equipe(100, 12), cle(3), cle(4.5), cle(9, 'none'), cle(50, 'monthly', { archived: true })]));
    const c = await lireConsommationEquipe(h, { jeton: 'jt', teamId: 'team_1' });
    expect(appels[0]!.url).toBe('https://api.vercel.com/ai-gateway/budgets/list?teamId=team_1');
    expect(appels[0]!.headers.authorization).toBe('Bearer jt');
    expect(c).toMatchObject({ limiteDollars: 100, depenseEquipeDollars: 12, depenseClesMensuellesDollars: 7.5, depenseRetenueDollars: 12, part: 0.12 });
  });

  it('🔴 rend aussi chaque budget de clé actif à période (pas `none`) : son plafond, sa dépense, son identifiant s’il est rendu', async () => {
    const { h } = http(200, reponse([
      equipe(100, 12),
      cle(24, 'monthly', { scopeId: 'cle_maison', limitAmount: 30 }),
      cle(2, 'weekly', { scopeId: undefined, limitAmount: 5 }),
      cle(9, 'none', { scopeId: 'cle_espace' }),
      cle(50, 'monthly', { scopeId: 'archivee', archived: true }),
      cle(50, 'monthly', { scopeId: 'eteinte', active: false }),
    ]));
    const c = await lireConsommationEquipe(h, { jeton: 'jt', teamId: 't' });
    expect(c.clesAPeriode).toEqual([
      { id: 'cle_maison', plafondDollars: 30, depenseDollars: 24 },
      { id: null, plafondDollars: 5, depenseDollars: 2 },
    ]);
    // Le reste de la lecture ne bouge pas : seule la clé mensuelle compte dans la somme du mois.
    expect(c).toMatchObject({ limiteDollars: 100, depenseEquipeDollars: 12, depenseClesMensuellesDollars: 24, part: 0.24 });
  });

  it('🔴 un identifiant de clé qui n’est pas du texte ne rend jamais la lecture illisible : il devient `null`', async () => {
    for (const scopeId of [42, { id: 'k' }, true, null]) {
      const { h } = http(200, reponse([equipe(100, 12), cle(24, 'monthly', { scopeId, limitAmount: 30 })]));
      const c = await lireConsommationEquipe(h, { jeton: 'jt', teamId: 't' });
      expect(c.clesAPeriode, JSON.stringify(scopeId)).toEqual([{ id: null, plafondDollars: 30, depenseDollars: 24 }]);
      expect(c.limiteDollars, JSON.stringify(scopeId)).toBe(100);
    }
  });

  it('🔴 le compteur de l’équipe en retard (mesuré) : la jauge retient la somme des clés', async () => {
    const { h } = http(200, reponse([equipe(100, 0), cle(3.8), cle(4.16)]));
    const c = await lireConsommationEquipe(h, { jeton: 'jt', teamId: 't' });
    expect(c.depenseRetenueDollars).toBeCloseTo(7.96, 6);
    expect(c.part).toBeCloseTo(0.0796, 6);
  });

  it('aucun budget d’équipe actif : limite nulle, part nulle', async () => {
    const { h } = http(200, reponse([equipe(100, 5, { active: false }), cle(2)]));
    const c = await lireConsommationEquipe(h, { jeton: 'jt', teamId: 't' });
    expect(c.limiteDollars).toBeNull();
    expect(c.part).toBeNull();
  });

  it('🔴 un statut en échec ou une réponse d’une autre forme lève, sans jamais deviner', async () => {
    await expect(lireConsommationEquipe(http(403, { error: {} }).h, { jeton: 'jt', teamId: 't' })).rejects.toBeInstanceOf(ConsommationIllisible);
    await expect(lireConsommationEquipe(http(200, { items: [] }).h, { jeton: 'jt', teamId: 't' })).rejects.toBeInstanceOf(ConsommationIllisible);
    await expect(lireConsommationEquipe(http(200, reponse([{ scopeType: 'team', limitAmount: '100' }])).h, { jeton: 'jt', teamId: 't' })).rejects.toBeInstanceOf(ConsommationIllisible);
  });
});

describe('🔴 la veille du plafond Vercel', () => {
  const lecture = (part: number | null): ConsommationEquipe => ({
    limiteDollars: part === null ? null : 100,
    depenseEquipeDollars: (part ?? 0) * 100,
    depenseClesMensuellesDollars: 0,
    depenseRetenueDollars: (part ?? 0) * 100,
    part,
    clesAPeriode: [],
  });
  function monter(t0 = Date.UTC(2026, 9, 12, 10)) {
    let t = t0;
    let part: number | null = 0.1;
    const alertes: Array<{ cle: string; texte: string }> = [];
    const compteur = new CompteurDebitMemoire(() => t);
    const veille = creerVeilleVercel({ lire: async () => lecture(part), compteur, alerter: (cle, texte) => alertes.push({ cle, texte }), maintenant: () => t });
    return { veille, alertes, poser: (p: number | null) => { part = p; }, aller: (ms: number) => { t = ms; } };
  }

  it('sous 80 %, rien ; à 80 %, une alerte ; relue toutes les heures, toujours une seule', async () => {
    const m = monter();
    await m.veille();
    expect(m.alertes).toEqual([]);
    m.poser(0.81);
    await m.veille();
    await m.veille();
    expect(m.alertes.map((a) => a.cle)).toEqual(['vercel:80']);
    expect(m.alertes[0]!.texte).toMatch(/81 %.*81 \$.*100 \$/);
  });

  it('🔴 puis 95 %, une seconde ; un saut direct à 95 % ne fait qu’une alerte, et 80 % ne revient pas ensuite', async () => {
    const m = monter();
    m.poser(0.96);
    await m.veille();
    m.poser(0.85);
    await m.veille();
    expect(m.alertes.map((a) => a.cle)).toEqual(['vercel:95']);
  });

  it('🔴 une fois par MOIS : le mois suivant, les seuils se réarment', async () => {
    const m = monter();
    m.poser(0.9);
    await m.veille();
    m.aller(Date.UTC(2026, 10, 1, 0, 30));
    await m.veille();
    expect(m.alertes.map((a) => a.cle)).toEqual(['vercel:80', 'vercel:80']);
  });

  it('🔴 Julien relève le budget : les seuils se réarment sur le NOUVEAU plafond dans le même mois', async () => {
    let lu: ConsommationEquipe = { limiteDollars: 100, depenseEquipeDollars: 96, depenseClesMensuellesDollars: 0, depenseRetenueDollars: 96, part: 0.96, clesAPeriode: [] };
    const alertes: string[] = [];
    const t = Date.UTC(2026, 9, 20, 10);
    const veille = creerVeilleVercel({ lire: async () => lu, compteur: new CompteurDebitMemoire(() => t), alerter: (cle) => alertes.push(cle), maintenant: () => t });
    await veille();
    lu = { limiteDollars: 150, depenseEquipeDollars: 125, depenseClesMensuellesDollars: 0, depenseRetenueDollars: 125, part: 125 / 150, clesAPeriode: [] };
    await veille();
    expect(alertes, '80 % des 150 $ se dit, comme 95 % des 100 $ s’était dit').toEqual(['vercel:95', 'vercel:80']);
  });

  it('🔴 la somme des plafonds IA des Entreprises à clé au-delà du budget : une alerte par mois et par budget', async () => {
    let somme = 99;
    let lu: ConsommationEquipe = { limiteDollars: 100, depenseEquipeDollars: 1, depenseClesMensuellesDollars: 0, depenseRetenueDollars: 1, part: 0.01, clesAPeriode: [] };
    const alertes: Array<{ cle: string; texte: string }> = [];
    let t = Date.UTC(2026, 10, 2, 16);
    const veille = creerVeilleVercel({
      lire: async () => lu, compteur: new CompteurDebitMemoire(() => t), alerter: (cle, texte) => alertes.push({ cle, texte }),
      plafondsEntreprisesDollars: async () => somme, maintenant: () => t,
    });
    await veille();
    expect(alertes, 'sous le budget, rien').toEqual([]);
    somme = 326.09;
    await veille();
    await veille();
    expect(alertes.map((a) => a.cle)).toEqual(['vercel:plafonds-entreprises']);
    expect(alertes[0]!.texte).toMatch(/totalisent 326 \$ par mois au plus, au-delà du budget d’équipe Vercel \(100 \$\)/);
    // Julien relève le budget à 300 $, encore sous la somme : l'alerte se redit sur le nouveau budget.
    lu = { ...lu, limiteDollars: 300, part: 1 / 300 };
    await veille();
    expect(alertes).toHaveLength(2);
    // Le mois suivant, toujours au-dessus : elle se redit une fois.
    t = Date.UTC(2026, 11, 1, 1);
    await veille();
    expect(alertes).toHaveLength(3);
    // Relevé au-dessus de la somme : plus rien.
    lu = { ...lu, limiteDollars: 400, part: 1 / 400 };
    await veille();
    expect(alertes).toHaveLength(3);
  });

  it('aucun plafond d’équipe : une alerte par mois, car rien ne borne alors la dépense', async () => {
    const m = monter();
    m.poser(null);
    await m.veille();
    await m.veille();
    expect(m.alertes.map((a) => a.cle)).toEqual(['vercel:sans-plafond']);
  });
});

/**
 * 🔴 LE PLAFOND DE LA CLÉ MAISON (CSM virtuel, lot 6, livraison 6.3 ; décision de Julien du 2026-12-17) : la clé de
 * `AI_GATEWAY_API_KEY` porte son propre budget chez Vercel (30 $ par mois), sous celui de l'équipe. À 100 %, le CSM, l'aide
 * et les assistants de tous les clients se taisent, alors que le budget d'équipe est loin. La veille juge donc chaque clé à
 * période contre SON plafond, aux mêmes seuils ; les clés `none` (celles des espaces, prépayées) jamais.
 */
describe('🔴 la veille juge aussi chaque clé à période contre son plafond', () => {
  const lecture = (cles: ConsommationEquipe['clesAPeriode'], limite: number | null = 100): ConsommationEquipe => ({
    limiteDollars: limite, depenseEquipeDollars: 1, depenseClesMensuellesDollars: 0, depenseRetenueDollars: 1,
    part: limite === null ? null : 1 / limite, clesAPeriode: cles,
  });
  function monter(t0 = Date.UTC(2026, 11, 17, 10)) {
    let t = t0;
    let lu = lecture([]);
    const alertes: Array<{ cle: string; texte: string }> = [];
    const veille = creerVeilleVercel({ lire: async () => lu, compteur: new CompteurDebitMemoire(() => t), alerter: (cle, texte) => alertes.push({ cle, texte }), maintenant: () => t });
    return { veille, alertes, poser: (l: ConsommationEquipe) => { lu = l; }, aller: (ms: number) => { t = ms; } };
  }
  const maison = (depense: number, plafond = 30) => ({ id: 'cle_maison', plafondDollars: plafond, depenseDollars: depense });

  it('sous 80 %, rien ; à 80 %, une alerte qui dit de relever le budget de la clé ; relue, toujours une seule', async () => {
    const m = monter();
    m.poser(lecture([maison(20)]));
    await m.veille();
    expect(m.alertes).toEqual([]);
    m.poser(lecture([maison(24.5)]));
    await m.veille();
    await m.veille();
    expect(m.alertes.map((a) => a.cle)).toEqual(['vercel:cle:cle_maison:80']);
    expect(m.alertes[0]!.texte).toMatch(/cle_maison.*82 %.*25 \$.*30 \$/);
    expect(m.alertes[0]!.texte).toContain('relever le budget de la clé chez Vercel (AI Gateway, Budgets & Spend)');
    expect(m.alertes[0]!.texte).not.toMatch(/[\u2013\u2014]/);
  });

  it('🔴 puis 95 % ; un saut direct à 95 % ne dit que lui, et 80 % ne revient pas ensuite', async () => {
    const m = monter();
    m.poser(lecture([maison(29)]));
    await m.veille();
    m.poser(lecture([maison(25)]));
    await m.veille();
    expect(m.alertes.map((a) => a.cle)).toEqual(['vercel:cle:cle_maison:95']);
  });

  it('🔴 une fois par mois et par plafond : le mois suivant se réarme, un plafond relevé aussi', async () => {
    const m = monter();
    m.poser(lecture([maison(25)]));
    await m.veille();
    m.poser(lecture([maison(33, 40)]));
    await m.veille();
    m.aller(Date.UTC(2027, 0, 1, 0, 30));
    m.poser(lecture([maison(33, 40)]));
    await m.veille();
    expect(m.alertes.map((a) => a.cle)).toEqual(['vercel:cle:cle_maison:80', 'vercel:cle:cle_maison:80', 'vercel:cle:cle_maison:80']);
  });

  it('chaque clé a sa propre alerte, une clé sans identifiant comprise ; un plafond nul ne se juge pas', async () => {
    const m = monter();
    m.poser(lecture([maison(29), { id: null, plafondDollars: 5, depenseDollars: 4.1 }, { id: 'vide', plafondDollars: 0, depenseDollars: 3 }]));
    await m.veille();
    expect(m.alertes.map((a) => a.cle)).toEqual(['vercel:cle:cle_maison:95', 'vercel:cle:?:80']);
  });

  it('🔴 sans budget d’équipe, les clés sont quand même jugées', async () => {
    const m = monter();
    m.poser(lecture([maison(29)], null));
    await m.veille();
    expect(m.alertes.map((a) => a.cle)).toEqual(['vercel:sans-plafond', 'vercel:cle:cle_maison:95']);
  });

  it('🔴 une clé `none` (celle d’un espace, prépayée) n’alerte jamais, même au-delà de son plafond', async () => {
    const t = Date.UTC(2026, 11, 17, 10);
    const alertes: string[] = [];
    const veille = creerVeilleVercel({
      lire: () => lireConsommationEquipe(http(200, reponse([equipe(100, 1), cle(14.9, 'none', { scopeId: 'espace', limitAmount: 15 })])).h, { jeton: 'jt', teamId: 't' }),
      compteur: new CompteurDebitMemoire(() => t), alerter: (c) => alertes.push(c), maintenant: () => t,
    });
    await veille();
    expect(alertes).toEqual([]);
  });

  it('le budget d’équipe garde son comportement à côté des clés', async () => {
    const m = monter();
    m.poser({ ...lecture([maison(1)]), depenseEquipeDollars: 96, depenseRetenueDollars: 96, part: 0.96 });
    await m.veille();
    expect(m.alertes.map((a) => a.cle)).toEqual(['vercel:95']);
  });

  it('🔴 l’équipe et les clés se jugent l’une sans l’autre : celle qui lève ne tait pas l’autre, et son erreur repart à la fin', async () => {
    const t = Date.UTC(2026, 11, 17, 10);
    // L'équipe lève (la somme des plafonds des Entreprises est illisible) : la clé maison se dit quand même.
    const alertes: string[] = [];
    const panneEquipe = new Error('plafonds des Entreprises illisibles');
    const veille = creerVeilleVercel({
      lire: async () => lecture([maison(29)]), compteur: new CompteurDebitMemoire(() => t), alerter: (c) => alertes.push(c),
      plafondsEntreprisesDollars: async () => { throw panneEquipe; }, maintenant: () => t,
    });
    await expect(veille()).rejects.toBe(panneEquipe);
    expect(alertes).toEqual(['vercel:cle:cle_maison:95']);

    // Les clés lèvent (leur « une fois » ne se compte pas) : l'équipe se dit quand même.
    const deux: string[] = [];
    const memoire = new CompteurDebitMemoire(() => t);
    const panneCles = new Error('compteur des clés muet');
    const compteur: CompteurDebit = {
      compter: async (comptages) => {
        if (comptages.some((x) => x.cle.includes('|cle|'))) throw panneCles;
        return memoire.compter(comptages);
      },
      lister: (p, d) => memoire.lister(p, d),
    };
    const autre = creerVeilleVercel({
      lire: async () => ({ ...lecture([maison(29)]), depenseEquipeDollars: 96, depenseRetenueDollars: 96, part: 0.96 }),
      compteur, alerter: (c) => deux.push(c), maintenant: () => t,
    });
    await expect(autre()).rejects.toBe(panneCles);
    expect(deux).toEqual(['vercel:95']);

    // Les deux lèvent : la première erreur repart, celle de l'équipe.
    const les2 = creerVeilleVercel({
      lire: async () => lecture([maison(29)]), compteur, alerter: () => {}, maintenant: () => t,
      plafondsEntreprisesDollars: async () => { throw panneEquipe; },
    });
    await expect(les2()).rejects.toBe(panneEquipe);
  });
});

/** Le câblage, lu dans le worker. */
describe('la veille Vercel est câblée dans le worker principal', () => {
  const worker = readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8');

  it('🔴 toutes les heures, avec le jeton de compte, son « une fois » dans le compteur partagé, et un échec de lecture alerte', () => {
    expect(worker).toMatch(/if \(config\.VERCEL_API_TOKEN !== '' && config\.VERCEL_TEAM_ID !== ''\) \{/);
    expect(worker).toMatch(/lire: \(\) => lireConsommationEquipe\(fetchGet, \{ jeton: config\.VERCEL_API_TOKEN, teamId: config\.VERCEL_TEAM_ID, signal: AbortSignal\.timeout\(15_000\) \}\),/);
    expect(worker).toMatch(/compteur: compteurDebit,\s*alerter: \(cle, texte\) => alert\(cle, texte\),/);
    expect(worker).toMatch(/taches\.programmer\('consommation-vercel', 60 \* 60_000, veilleVercel, \{[\s\S]{0,200}?enEchec: \(err\) => alert\('vercel:lecture', /);
  });

  it('elle appartient au rôle principal', () => {
    expect(TACHES_PAR_ROLE['consommation-vercel']).toBe('principal');
  });
});

describe('la carte de /ops change de couleur aux seuils des alertes', () => {
  it('🔴 orange et rouge = les deux seuils du worker, et sans budget d’équipe, rouge', () => {
    expect([SEUIL_VERCEL_ROUGE_POURCENT, SEUIL_VERCEL_ORANGE_POURCENT]).toEqual([...SEUILS_POURCENT]);
    expect(teinteVercel(0.79)).toBeNull();
    expect(teinteVercel(0.8)).toBe('alerte');
    expect(teinteVercel(0.95)).toBe('danger');
    expect(teinteVercel(null)).toBe('danger');
    expect(fmtDollars(7.96, 'fr')).toBe('7,96 $');
  });
});
