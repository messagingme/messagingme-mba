import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  balayerCoupures, COUPURE_DITE_APRES_MS, COUPURE_PERIMEE_MS, direLaCoupure, type CoupureEnPlace,
} from '../src/emails-produit/coupure-coexistence';
import type { Emission } from '../src/emails-produit/emission';
import { capturerJournal } from './journal';

/**
 * L'E-MAIL D'UNE COEXISTENCE COUPÉE PAR META, sur des faux : ce qu'il dit, et la passe qui le dit trente minutes après. Quelle
 * coupure est à dire se lit en base : `tests/integration/coupure-coexistence-email.integration.test.ts`, en CI.
 */
const T = 'aaaaaaaa-0000-4000-8000-000000000001';
const T2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const PAGE = 'https://console.test/connecter-whatsapp';
const coupure = (o: Partial<CoupureEnPlace> = {}): CoupureEnPlace => ({
  tenantId: T, phoneNumberId: 'pn1', numero: '+33 6 12 34 56 78', coupeeLe: new Date('2026-12-28T08:00:00.123Z'), raison: 'PRIMARY_INACTIVITY', ...o,
});

function monter(coupures: CoupureEnPlace[], o: { sansAdmin?: string; enPanne?: string } = {}) {
  const emis: Emission[] = [];
  const bornes: number[][] = [];
  return {
    emis, bornes,
    d: {
      pageNumero: PAGE,
      coupures: { aDire: async (apres: number, perimee: number) => { bornes.push([apres, perimee]); return coupures; } },
      adminsConnectes: async (t: string) => (t === o.sansAdmin ? [] : ['i1']),
      emettre: async (e: Emission) => {
        if (e.tenantId === o.enPanne) throw new Error('base indisponible');
        emis.push(e);
        return { destinataires: 1, reserves: 1 };
      },
    },
  };
}

describe('l’e-mail d’une coexistence coupée', () => {
  it('🔴 trente minutes après, le même e-mail que tout de suite : la même occasion, la raison de Meta, la page', async () => {
    const m = monter([coupure()]);
    expect(await balayerCoupures(m.d)).toBe(1);
    await direLaCoupure(m.d, T, coupure(), 'PRIMARY_INACTIVITY');
    expect(m.emis[0]).toEqual({
      cle: 'coexistence_coupee', tenantId: T, a: 'admins', occasion: 'coupure:pn1:2026-12-28T08:00:00.123Z',
      valeurs: { numero: '+33 6 12 34 56 78', cause: 'PRIMARY_INACTIVITY', lien_numero: PAGE },
    });
    expect(m.emis[1]).toEqual(m.emis[0]);
  });

  it('sans raison de Meta, INCONNUE', async () => {
    const m = monter([coupure({ raison: null })]);
    await balayerCoupures(m.d);
    expect(m.emis[0]!.valeurs.cause).toBe('INCONNUE');
  });

  it('🔴 la passe demande les coupures de plus de trente minutes et de moins de vingt-quatre heures', async () => {
    const m = monter([]);
    expect(await balayerCoupures(m.d)).toBe(0);
    expect(m.bornes).toEqual([[COUPURE_DITE_APRES_MS, COUPURE_PERIMEE_MS]]);
    expect([COUPURE_DITE_APRES_MS, COUPURE_PERIMEE_MS]).toEqual([30 * 60_000, 24 * 60 * 60_000]);
  });

  it('🔴 personne à prévenir : rien d’émis, donc rien de journalisé à chaque minute ; les autres le sont', async () => {
    const m = monter([coupure(), coupure({ tenantId: T2 })], { sansAdmin: T });
    expect(await balayerCoupures(m.d)).toBe(1);
    expect(m.emis.map((e) => e.tenantId)).toEqual([T2]);
  });

  it('🔴 un espace en échec est journalisé et n’arrête pas les autres', async () => {
    const m = monter([coupure(), coupure({ tenantId: T2 })], { enPanne: T });
    const { lignes } = await capturerJournal(async () => { expect(await balayerCoupures(m.d)).toBe(1); });
    expect(m.emis.map((e) => e.tenantId)).toEqual([T2]);
    expect(JSON.stringify(lignes)).toContain('coexistence_coupee_email_impossible');
  });

  it('🔴 le worker passe chaque minute, et prévient tout de suite par la même fonction', () => {
    const worker = readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8');
    expect(worker).toMatch(/\n {2}taches\.programmer\('coexistence-coupee-email', 60_000, \(\) => balayerCoupures\(/);
    expect(worker).toMatch(/prevenir: async \(t, coupure, raison\) => \{ await direLaCoupure\(avisDeCoupure, t, coupure, raison\); \}/);
  });
});
