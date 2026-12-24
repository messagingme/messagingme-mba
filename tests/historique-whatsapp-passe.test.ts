import { describe, it, expect, vi } from 'vitest';
import { schema } from '../src/config';
import { ErreurGraph } from '../src/meta/graph';
import { noteurDHistorique, passerHistoriques, type DepsPasseHistorique } from '../src/historique-whatsapp/passe';

/**
 * LE PASSAGE DE L'IMPORT (plan `2026-12-22-import-historique-whatsapp-lot-1.md`, tâche 5) : l'ordre des appels à Meta et
 * ce que devient chaque réponse. Les délais (23 h, 10 min, 6 h, 48 h) vivent dans les requêtes, tenus par le test
 * d'intégration. 🔴 Meta n'accepte qu'UNE demande par connexion : une issue inconnue ne se redemande jamais.
 */
const BILAN = { conversations: 3, messages: 40, horsPeriode: 1, horsPlace: 2, sansNumero: 0, effacees: 0 };
type Demande = { phoneNumberId: string; tenantId: string; wabaId: string };
const demande = (n: string): Demande => ({ phoneNumberId: n, tenantId: `t-${n}`, wabaId: `w-${n}` });

function monter(o: {
  demandes?: Demande[]; ecritures?: Array<{ phoneNumberId: string; tenantId: string }>;
  abandons?: Array<{ phoneNumberId: string; tenantId: string; etat: 'refusee' | 'echouee'; code: string | null }>;
  meta?: (type: string) => Promise<void>; jeton?: () => Promise<string>; finaliser?: (n: string) => Promise<typeof BILAN>;
} = {}) {
  const appels: string[] = [];
  const alertes: string[] = [];
  const demandes = [...(o.demandes ?? [])];
  const ecritures = [...(o.ecritures ?? [])];
  const d: DepsPasseHistorique = {
    store: {
      expirer: async () => { appels.push('expirer'); return 0; },
      abandonner: async () => { appels.push('abandonner'); return o.abandons ?? []; },
      reclamerUneDemande: async (sauf) => {
        const i = demandes.findIndex((x) => !sauf.includes(x.phoneNumberId));
        return i < 0 ? null : demandes.splice(i, 1)[0]!;
      },
      relacher: async (n) => { appels.push(`relacher:${n}`); demandes.push(demande(n)); },
      clore: async (n, etat, code) => { appels.push(`clore:${n}:${etat}:${code}`); },
      reclamerUneEcriture: async () => ecritures.shift() ?? null,
      finaliser: async (n) => { appels.push(`finaliser:${n}`); return o.finaliser ? o.finaliser(n) : BILAN; },
    },
    jeton: async (w) => { appels.push(`jeton:${w}`); return o.jeton ? o.jeton() : 'jeton'; },
    demander: async (n, _j, type) => { appels.push(`meta:${n}:${type}`); await o.meta?.(type); },
    alerter: (cle, texte) => { alertes.push(`${cle} ${texte}`); },
  };
  return { d, appels, alertes };
}
const meta = (appels: string[]) => appels.filter((a) => a.startsWith('meta:') || a.startsWith('clore:') || a.startsWith('relacher:'));

describe('passerHistoriques', () => {
  it('les contacts, puis l’historique, une fois chacun', async () => {
    const m = monter({ demandes: [demande('p1')] });
    expect(await passerHistoriques(m.d)).toEqual({ demandees: 1, finies: 0, closes: 0 });
    expect(m.appels.slice(0, 2)).toEqual(['expirer', 'abandonner']);
    expect(meta(m.appels)).toEqual(['meta:p1:smb_app_state_sync', 'meta:p1:history']);
    expect(m.alertes).toEqual([]);
  });

  it('les contacts refusés : l’historique est demandé quand même', async () => {
    const m = monter({ demandes: [demande('p1')], meta: async (t) => { if (t !== 'history') throw new ErreurGraph(400, 100, 'non'); } });
    expect(await passerHistoriques(m.d)).toMatchObject({ demandees: 1, closes: 0 });
    expect(meta(m.appels)).toEqual(['meta:p1:smb_app_state_sync', 'meta:p1:history']);
  });

  it('l’historique refusé par Meta : échouée avec son code, et l’exploitation le sait', async () => {
    const m = monter({ demandes: [demande('p1')], meta: async (t) => { if (t === 'history') throw new ErreurGraph(400, 131000, 'trop tard'); } });
    expect(await passerHistoriques(m.d)).toEqual({ demandees: 0, finies: 0, closes: 1 });
    expect(m.appels).toContain('clore:p1:echouee:131000');
    expect(m.alertes).toHaveLength(1);
    expect(m.alertes[0]).toContain('t-p1');
  });

  it.each([
    ['jeton refusé', new ErreurGraph(400, 190, 'expired')], ['401', new ErreurGraph(401, null, 'non')],
    ['débit HTTP', new ErreurGraph(429, null, 'trop')], ['débit du compte', new ErreurGraph(400, 80007, 'trop')],
  ])('🔴 %s sur l’historique : rien n’est consommé, la demande repartira au passage suivant', async (_nom, err) => {
    const m = monter({ demandes: [demande('p1')], meta: async (t) => { if (t === 'history') throw err; } });
    expect(await passerHistoriques(m.d)).toEqual({ demandees: 0, finies: 0, closes: 0 });
    expect(meta(m.appels)).toEqual(['meta:p1:smb_app_state_sync', 'meta:p1:history', 'relacher:p1']);
    expect(m.alertes).toEqual([]);
  });

  it.each([['réseau coupé', new Error('fetch failed')], ['5xx', new ErreurGraph(503, null, 'panne')]])(
    '🔴 %s : issue inconnue, l’état reste et aucun second appel ne part', async (_nom, err) => {
      const m = monter({ demandes: [demande('p1')], meta: async (t) => { if (t === 'history') throw err; } });
      expect(await passerHistoriques(m.d)).toEqual({ demandees: 1, finies: 0, closes: 0 });
      expect(meta(m.appels)).toEqual(['meta:p1:smb_app_state_sync', 'meta:p1:history']);
    });

  it('un jeton illisible n’a rien demandé : la demande est relâchée, une fois par passage, et la suivante passe', async () => {
    let n = 0;
    const m = monter({ demandes: [demande('p1'), demande('p2')], jeton: async () => { n += 1; if (n === 1) throw new Error('base coupée'); return 'jeton'; } });
    expect(await passerHistoriques(m.d)).toMatchObject({ demandees: 1 });
    expect(meta(m.appels)).toEqual(['relacher:p1', 'meta:p2:smb_app_state_sync', 'meta:p2:history']);
  });

  it('une écriture qui échoue n’empêche pas la suivante ; la réussie est annoncée en nombres', async () => {
    const m = monter({
      ecritures: [{ phoneNumberId: 'p1', tenantId: 't1' }, { phoneNumberId: 'p2', tenantId: 't2' }],
      finaliser: async (n) => { if (n === 'p1') throw new Error('coupure'); return BILAN; },
    });
    expect(await passerHistoriques(m.d)).toEqual({ demandees: 0, finies: 1, closes: 0 });
    expect(m.appels.filter((a) => a.startsWith('finaliser'))).toEqual(['finaliser:p1', 'finaliser:p2']);
    expect(m.alertes).toHaveLength(1);
    expect(m.alertes[0]).toMatch(/3 conversation.*40 message.*espace t2/);
  });

  it('refus du client et abandons : une alerte chacun', async () => {
    const m = monter({ abandons: [
      { phoneNumberId: 'p1', tenantId: 't1', etat: 'refusee', code: '2593109' }, { phoneNumberId: 'p2', tenantId: 't2', etat: 'echouee', code: null },
    ] });
    expect(await passerHistoriques(m.d)).toEqual({ demandees: 0, finies: 0, closes: 2 });
    expect(m.alertes).toHaveLength(2);
    expect(m.alertes[0]).toContain('refusé');
  });
});

describe('noteurDHistorique', () => {
  it('🔴 import coupé (`HISTORIQUE_WHATSAPP=ferme`) : rien n’est noté', async () => {
    const noter = vi.fn(async () => {});
    await noteurDHistorique({ noter }, false)('t1', 'p1');
    expect(noter).not.toHaveBeenCalled();
    await noteurDHistorique({ noter }, true)('t1', 'p1');
    expect(noter).toHaveBeenCalledWith('t1', 'p1');
  });
});

describe('HISTORIQUE_WHATSAPP, au chargement de la configuration', () => {
  it.each([[undefined, 'ouvert'], ['ouvert', 'ouvert'], ['ferme', 'ferme'], ['non', null]])('« %s » : %s', (valeur, attendu) => {
    const r = schema.safeParse({ HISTORIQUE_WHATSAPP: valeur });
    expect(r.success ? r.data.HISTORIQUE_WHATSAPP : null).toBe(attendu);
  });
});
