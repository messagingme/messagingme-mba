import { describe, it, expect } from 'vitest';
import { avanceDuParcours } from '../src/webhooks/workflow-advance';
import { aucunAncienBouton } from './banc-du-fil';

/**
 * UN PARCOURS GELÉ N'AVALE PLUS LE MESSAGE (relecture des correctifs de la filière application, 2026-10-22). Après une
 * prise de main, le parcours du répondeur reste en attente ; l'avance, gelée faute que le fil soit à nous, disait quand
 * même « un parcours attendait », la remise sautait, et la demande de réouverture d'une conversation « Traité » ne
 * s'ouvrait jamais. Elle ne prend désormais le message que si le fil est à nous.
 */
const ENTRANT = { reaction: false, formulaire: false };

function banc(o: { enAttente: boolean; aNous: boolean }) {
  const avances: string[] = [];
  const lus: string[] = [];
  const avance = avanceDuParcours({
    trouverEnAttente: async () => (o.enAttente ? { id: 'run-1' } : null),
    peutAgir: async () => { lus.push('peutAgir'); return o.aNous; },
    avancer: async (_t, _w, m) => { avances.push(m); },
    boutonApresParcours: aucunAncienBouton,
  });
  return { avance, avances, lus };
}

describe('l’avance du parcours en attente', () => {
  it('🔴 un parcours en attente sur un fil à nous reçoit le message : la remise le laisse', async () => {
    const b = banc({ enAttente: true, aNous: true });
    expect(await b.avance('t1', '33612345678', 'M1', null, ENTRANT)).toBe(true);
    expect(b.avances).toEqual(['M1']);
  });

  it('🔴 un parcours gelé (le fil tenu par l’équipe) ne prend pas le message : la remise décide', async () => {
    const b = banc({ enAttente: true, aNous: false });
    expect(await b.avance('t1', '33612345678', 'M1', null, ENTRANT)).toBe(false);
    // L'avance est tentée quand même : l'exécuteur journalise le gel, comme avant.
    expect(b.avances).toEqual(['M1']);
  });

  it('🔴 lot 4 : un parcours d’événement reprend PENDANT l’avance le fil de l’agent de Meta : le message est à lui (pas deux voix)', async () => {
    let repris = false;
    const avance = avanceDuParcours({
      trouverEnAttente: async () => ({ id: 'run-evt' }),
      peutAgir: async () => repris,
      avancer: async () => { repris = true; },
      boutonApresParcours: aucunAncienBouton,
    });
    expect(await avance('t1', '33612345678', 'M1', 'btn:0', ENTRANT)).toBe(true);
  });

  it('🔴 lot 5 : le parcours d’événement refuse un clic qui n’est pas pour lui : la remise décide, même sur un fil à nous', async () => {
    const avance = avanceDuParcours({
      trouverEnAttente: async () => ({ id: 'run-evt' }),
      peutAgir: async () => true,
      avancer: async () => false,
      boutonApresParcours: aucunAncienBouton,
    });
    expect(await avance('t1', '33612345678', 'M1', 'btn:0', ENTRANT)).toBe(false);
  });

  it('🔴 lot 5 (jaune de 4a) : un parcours qui a PRIS le message le garde, même si le fil est revenu à l’agent de Meta pendant l’avance', async () => {
    const avance = avanceDuParcours({
      trouverEnAttente: async () => ({ id: 'run-evt' }),
      peutAgir: async () => false,
      avancer: async () => true,
      boutonApresParcours: aucunAncienBouton,
    });
    expect(await avance('t1', '33612345678', 'M1', 'btn:0', ENTRANT)).toBe(true);
  });

  describe('🔴 l’ancien bouton d’un modèle dont le parcours est fini (MUTAC, 2026-12-17)', () => {
    function avecBouton(o: { enAttente: boolean; verdict: boolean | void; relance: boolean }) {
      const relances: string[] = [];
      const avance = avanceDuParcours({
        trouverEnAttente: async () => (o.enAttente ? { id: 'run-1' } : null),
        peutAgir: async () => true,
        avancer: async () => o.verdict,
        boutonApresParcours: async (_t, _w, m) => { relances.push(m); return o.relance; },
      });
      return { avance, relances };
    }

    it('aucun parcours n’attendait, l’exécuteur n’a rien décidé : la relance est tentée, et partie, le message est pris', async () => {
      const b = avecBouton({ enAttente: false, verdict: undefined, relance: true });
      expect(await b.avance('t1', '33612345678', 'M1', 'btn:0', ENTRANT)).toBe(true);
      expect(b.relances).toEqual(['M1']);
    });

    it('la relance n’est pas partie : faux, la remise décide comme avant', async () => {
      const b = avecBouton({ enAttente: false, verdict: undefined, relance: false });
      expect(await b.avance('t1', '33612345678', 'M1', 'btn:0', ENTRANT)).toBe(false);
      expect(b.relances).toEqual(['M1']);
    });

    it('un parcours attendait le contact : jamais de relance, il garde le clic (décision de Julien)', async () => {
      const b = avecBouton({ enAttente: true, verdict: undefined, relance: true });
      await b.avance('t1', '33612345678', 'M1', 'btn:0', ENTRANT);
      expect(b.relances).toEqual([]);
    });

    it('l’exécuteur a tranché (un parcours d’événement endormi a pris ou rendu le message) : jamais de relance', async () => {
      for (const verdict of [true, false]) {
        const b = avecBouton({ enAttente: false, verdict, relance: true });
        expect(await b.avance('t1', '33612345678', 'M1', 'btn:0', ENTRANT)).toBe(verdict);
        expect(b.relances).toEqual([]);
      }
    });
  });

  it('sans parcours en attente : faux, et le détenteur du fil n’est pas lu', async () => {
    const b = banc({ enAttente: false, aNous: true });
    expect(await b.avance('t1', '33612345678', 'M1', null, ENTRANT)).toBe(false);
    expect(b.lus).toEqual([]);
  });
});
