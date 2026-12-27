import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ALERTE_FINI_APRES_MS, alerterFinisSansRetour, FINI_DIT_APRES_MS, FINI_PERIME_MS, marquerFiniChezMeta, type FiniSansRetour,
} from '../src/account/fini-chez-meta';
import { AIDE_EMAIL_PERIMEE_MS } from '../src/emails-produit/aide-connexion';
import type { IssueTelegram } from '../src/ops/telegram';
import { capturerJournal } from './journal';
import { verrousEnMemoire } from './verrous';

/**
 * FINI CHEZ META, SANS RETOUR CHEZ NOUS, sur des faux : l'annonce, sa retenue et l'alerte. Qui attend, et qui est « sans
 * retour », se lit en base : `tests/integration/fini-chez-meta.integration.test.ts`, en CI.
 */
const T = 'aaaaaaaa-0000-4000-8000-000000000001';
const T2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const COMPTE = '980198427658004';

/** Une file d'espaces qui attendent : comme en base, celui qui est marqué n'attend plus. */
function file(...attendent: string[]) {
  const marques: string[] = [];
  return {
    attendent, marques,
    finis: {
      marquer: async () => {
        const n = attendent.length;
        if (n !== 1) return { attendent: n, tenantId: null };
        const t = attendent.pop()!;
        marques.push(t);
        return { attendent: 1, tenantId: t };
      },
    },
  };
}

describe('l’annonce d’un compte partagé', () => {
  it('🔴 redélivrée, elle ne marque pas l’espace suivant, qui attend la sienne', async () => {
    const f = file(T);
    const verrous = verrousEnMemoire();
    await capturerJournal(async () => {
      await marquerFiniChezMeta({ finis: f.finis, verrous }, [COMPTE]);
      f.attendent.push(T2);
      await marquerFiniChezMeta({ finis: f.finis, verrous }, [COMPTE]);
      expect(f.marques).toEqual([T]);
      // L'annonce de SON compte, elle, le marque.
      await marquerFiniChezMeta({ finis: f.finis, verrous }, ['autre-compte']);
    });
    expect(f.marques).toEqual([T, T2]);
  });

  it('🔴 rien de marqué, ou une base en panne : la retenue est rendue, la fenêtre refaite peut encore marquer', async () => {
    const f = file(T, T2);
    const verrous = verrousEnMemoire();
    const { lignes } = await capturerJournal(async () => {
      await marquerFiniChezMeta({ finis: f.finis, verrous }, [COMPTE]);
      await expect(marquerFiniChezMeta({ finis: { marquer: async () => { throw new Error('base en panne'); } }, verrous }, [COMPTE])).rejects.toThrow('base en panne');
      f.attendent.pop();
      await marquerFiniChezMeta({ finis: f.finis, verrous }, [COMPTE]);
    });
    expect(f.marques).toEqual([T]);
    expect(JSON.stringify(lignes)).toContain('fini_chez_meta_non_attribue');
  });

  it('🔴 sans aucun compte : rien de marqué, aucune retenue prise, journalisé', async () => {
    const f = file(T);
    const verrous = verrousEnMemoire();
    const { lignes } = await capturerJournal(() => marquerFiniChezMeta({ finis: f.finis, verrous }, []));
    expect([f.marques, verrous.tenues()]).toEqual([[], []]);
    expect(JSON.stringify(lignes)).toContain('fini_chez_meta_sans_compte');
  });

  it('les délais tiennent ensemble : rien avant deux minutes, l’alerte à dix, le même horizon que l’e-mail', () => {
    // Le code suit l'annonce de 94 secondes au plus : en dessous, on dérangerait quelqu'un pour qui tout va bien.
    expect(FINI_DIT_APRES_MS).toBeGreaterThan(94_000);
    expect(ALERTE_FINI_APRES_MS).toBe(10 * 60_000);
    expect(FINI_PERIME_MS).toBe(AIDE_EMAIL_PERIMEE_MS);
  });
});

describe('l’alerte à Julien', () => {
  const DEPUIS = new Date('2026-12-26T10:00:00Z');
  function monter(finis: FiniSansRetour[], issues: IssueTelegram[] = []) {
    const textes: string[] = [];
    const ages: number[] = [];
    const verrous = verrousEnMemoire(() => DEPUIS.getTime());
    const d = {
      finis: { sansRetour: async (age: number) => { ages.push(age); return finis; } },
      verrous,
      alerter: async (texte: string) => { textes.push(texte); return issues.shift() ?? 'recue' as const; },
      maintenant: () => DEPUIS.getTime() + 11 * 60_000,
    };
    return { d, textes, ages };
  }
  const fini = (o: Partial<FiniSansRetour> = {}): FiniSansRetour => ({ tenantId: T, depuis: DEPUIS, marchand: false, rouverte: false, ...o });

  it('🔴 une par marque, même relue par un worker redémarré ; elle nomme l’espace et dit depuis quand', async () => {
    const m = monter([fini(), fini({ tenantId: T2, marchand: true })]);
    expect(await alerterFinisSansRetour(m.d)).toBe(2);
    expect(await alerterFinisSansRetour({ ...m.d })).toBe(0);
    expect(m.ages).toEqual([10 * 60_000, 10 * 60_000]);
    expect(m.textes).toHaveLength(2);
    expect(m.textes[0]).toContain(`espace ${T}, depuis 11 min`);
    // Une marque de plus, plus tard : une alerte de plus.
    const autre = monter([fini(), fini({ depuis: new Date(DEPUIS.getTime() + 60_000) })]);
    expect(await alerterFinisSansRetour(autre.d)).toBe(2);
  });

  it('🔴 non reçue par Telegram, elle repart à la passe suivante ; peut-être partie, non', async () => {
    const perdue = monter([fini()], ['non_recue']);
    expect(await alerterFinisSansRetour(perdue.d)).toBe(0);
    expect(await alerterFinisSansRetour(perdue.d)).toBe(1);
    const incertaine = monter([fini()], ['incertaine']);
    await alerterFinisSansRetour(incertaine.d);
    await alerterFinisSansRetour(incertaine.d);
    expect(incertaine.textes).toHaveLength(1);
  });

  it('un espace en panne n’arrête pas les autres', async () => {
    const m = monter([fini(), fini({ tenantId: T2 })]);
    const alerter = async (texte: string) => { if (texte.includes(T)) throw new Error('réseau'); return m.d.alerter(texte); };
    await capturerJournal(async () => { expect(await alerterFinisSansRetour({ ...m.d, alerter })).toBe(1); });
  });

  it('🔴 le worker la passe chaque minute, et traite l’annonce', () => {
    const worker = readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8');
    expect(worker).toMatch(/\n {2}taches\.programmer\('fini-chez-meta-alerte', 60_000, \(\) => alerterFinisSansRetour\(/);
    expect(worker).toMatch(/finiChezMeta: \(comptes\) => marquerFiniChezMeta\(/);
  });
});
