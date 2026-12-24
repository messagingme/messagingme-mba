import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import {
  BUDGET_VOCAUX_MS, deuxEssaisParVocal, FENETRE_VOCAUX_MS, MAX_VOCAUX_PAR_TOUR, transcrireVocauxPourAgent, type DepsVocauxAgent,
} from '../src/agent/vocaux';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';

/**
 * La passe qui transcrit les vocaux d'un contact AVANT un tour d'agent (2026-12-10) : bornée (chaque transcription se
 * paie sur le crédit IA du client) et sans jamais faire échouer le tour.
 */

const MAINTENANT = Date.parse('2026-12-10T12:00:00.000Z');

function deps(ids: string[], echecs: string[] = []): { d: DepsVocauxAgent; lus: unknown[][]; transcrits: string[] } {
  const lus: unknown[][] = [];
  const transcrits: string[] = [];
  return {
    lus,
    transcrits,
    d: {
      vocauxSansTranscription: async (...a) => { lus.push(a); return ids; },
      transcrire: async (_t, id) => { transcrits.push(id); if (echecs.includes(id)) throw new Error('crédit IA épuisé'); },
    },
  };
}

describe('transcrireVocauxPourAgent', () => {
  it('🔴 lit les vocaux des 24 dernières heures, trois au plus, et transcrit chacun', async () => {
    const { d, lus, transcrits } = deps(['m3', 'm2']);
    await transcrireVocauxPourAgent(d, 't1', '33600000000', MAINTENANT);
    expect(FENETRE_VOCAUX_MS).toBe(24 * 3_600_000);
    expect(MAX_VOCAUX_PAR_TOUR).toBe(3);
    expect(lus).toEqual([['t1', '33600000000', '2026-12-09T12:00:00.000Z', 3]]);
    expect(transcrits).toEqual(['m3', 'm2']);
  });

  it('aucun vocal à transcrire : aucun appel payé', async () => {
    const { d, transcrits } = deps([]);
    await transcrireVocauxPourAgent(d, 't1', '33600000000', MAINTENANT);
    expect(transcrits).toEqual([]);
  });

  it('🔴 un vocal qui échoue (crédit épuisé, média expiré) ne lève pas, et les suivants passent', async () => {
    const { d, transcrits } = deps(['m3', 'm2'], ['m3']);
    await expect(transcrireVocauxPourAgent(d, 't1', '33600000000', MAINTENANT)).resolves.toBeUndefined();
    expect(transcrits).toEqual(['m3', 'm2']);
  });

  it('🔴 aucune transcription ne commence au-delà du budget de la passe (relecture du 2026-12-10)', async () => {
    // Trois vocaux longs ne retardent pas la réponse : le premier dure 26 s, les suivants ne partent pas.
    let t = 0;
    const transcrits: string[] = [];
    const d: DepsVocauxAgent = {
      vocauxSansTranscription: async () => ['m3', 'm2', 'm1'],
      transcrire: async (_t, id) => { transcrits.push(id); t += 26_000; },
    };
    await transcrireVocauxPourAgent(d, 't1', '33600000000', MAINTENANT, () => t);
    expect(BUDGET_VOCAUX_MS).toBe(25_000);
    expect(transcrits).toEqual(['m3']);
  });

  it('une lecture en échec ne lève pas et ne transcrit rien', async () => {
    const transcrits: string[] = [];
    const d: DepsVocauxAgent = {
      vocauxSansTranscription: async () => { throw new Error('pooler injoignable'); },
      transcrire: async (_t, id) => { transcrits.push(id); },
    };
    await expect(transcrireVocauxPourAgent(d, 't1', '33600000000', MAINTENANT)).resolves.toBeUndefined();
    expect(transcrits).toEqual([]);
  });
});

describe('deuxEssaisParVocal', () => {
  it('🔴 un vocal qui n’aboutit jamais se tente deux fois, et non à chaque message : un essai coupé se paie sur notre clé', async () => {
    const essais: string[] = [];
    const d: DepsVocauxAgent = {
      vocauxSansTranscription: async () => ['m2', 'm1'],
      transcrire: deuxEssaisParVocal(new CompteurDebitMemoire(() => MAINTENANT), async (_t, id) => { essais.push(id); throw new Error('25 s dépassées'); }),
    };
    for (let message = 0; message < 5; message += 1) await transcrireVocauxPourAgent(d, 't1', '33600000000', MAINTENANT);
    expect(essais).toEqual(['m2', 'm1', 'm2', 'm1']);
  });

  it('un essai qui ne se compte pas ne part pas, et l’agent répond quand même', async () => {
    const essais: string[] = [];
    const muet = { compter: async () => { throw new Error('pooler injoignable'); } };
    const d: DepsVocauxAgent = { vocauxSansTranscription: async () => ['m1'], transcrire: deuxEssaisParVocal(muet, async (_t, id) => { essais.push(id); }) };
    await expect(transcrireVocauxPourAgent(d, 't1', '33600000000', MAINTENANT)).resolves.toBeUndefined();
    expect(essais).toEqual([]);
  });

  it('🔴 le worker y passe, sur le compteur commun aux copies', () => {
    expect(readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8')).toMatch(/transcrire: deuxEssaisParVocal\(compteurDebit, /);
  });
});
