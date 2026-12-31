import { describe, it, expect } from 'vitest';
import { calculerEquipe, lireEquipe, type LectureEquipe, type PriseEnChargeBrute } from '../src/stats/equipe';
import type { Qui } from '../src/stats/performance';
import type { Pool } from 'pg';
import { PgEquipeStore } from '../src/stats/equipe.pg';
import { PgPerformanceStore } from '../src/stats/performance.pg';
import type { BusinessHours } from '../src/workflow/conditions';

/**
 * QUANTITATIF > TEAM PERFORMANCE : le calcul, sans base. Ce que la base rend comme prises en charge :
 * `tests/integration/equipe.integration.test.ts`.
 *
 * 🔴 CE QUE CES CAS PROTÈGENT : un chiffre sur lequel un responsable jugera UNE personne. Une clôture sans réponse
 * comptée dans son temps, une attente du client mise à sa charge, une moyenne de moyennes ou une mesure absente
 * affichée à zéro la jugeraient sur un travail qu'elle n'a pas fait.
 */
const TZ = 'Europe/Paris';
const FERME = { closed: true, open: '09:00', close: '18:00' };
const OUVERT = { closed: false, open: '09:00', close: '18:00' };
const SEMAINE: BusinessHours = { '0': FERME, '1': OUVERT, '2': OUVERT, '3': OUVERT, '4': OUVERT, '5': OUVERT, '6': FERME };

/** Un instant du mardi 8 septembre 2026 (heure d'été de Paris), ou du jour donné : `a('10:05')`, `a('09:30', '09')`. */
const a = (heure: string, jour = '08'): Date => new Date(`2026-09-${jour}T${heure}:00+02:00`);

const MARIE: Qui = { genre: 'collaborateur', userId: 'u-marie', nom: 'Marie' };
const JEAN: Qui = { genre: 'collaborateur', userId: 'u-jean', nom: 'Jean' };
const ANCIEN: Qui = { genre: 'ancien' };

const prise = (o: Partial<PriseEnChargeBrute> = {}): PriseEnChargeBrute => ({
  conversationId: 'cv', personne: MARIE, origine: 'affectee', debutLe: a('10:00'), dansLaPeriode: true,
  reponduLe: null, fin: null, attentes: [], ...o,
});
const traitee = (heure: string, jour?: string) => ({ le: a(heure, jour), genre: 'traitee' as const });

const lecture = (prises: PriseEnChargeBrute[], o: Partial<LectureEquipe> = {}): LectureEquipe => ({
  mesureDepuis: new Date('2026-09-01T00:00:00Z'), prises, affectations: [], enAttente: [], ...o,
});
const BRUT = { fuseau: TZ, horaires: null, maintenant: a('18:00', '30') };
const calculer = (prises: PriseEnChargeBrute[], o: Partial<LectureEquipe> = {}, ctx: Parameters<typeof calculerEquipe>[1] = BRUT) =>
  calculerEquipe(lecture(prises, o), ctx);

const RIEN = { moyenne: null, mediane: null, n: 0 };
const une = (ms: number) => ({ moyenne: ms, mediane: ms, n: 1 });

describe('calculerEquipe : les temps d’une prise en charge', () => {
  it('🔴 début 10:00, réponse 10:05, « Traité » 10:30 : cinq minutes et trente minutes', () => {
    const p = calculer([prise({ reponduLe: a('10:05'), fin: traitee('10:30') })]);
    expect(p.total.reponse).toEqual(une(300_000));
    expect(p.total.clotureBrute).toEqual(une(1_800_000));
    expect(p.total.clotureHorsAttente).toEqual(une(1_800_000));
    expect(p.total).toMatchObject({ prises: 1, closes: 1, closesSansReponse: 0, sansCloture: 0, enCoursDeLaPeriode: 0, enCours: 0 });
    expect(p).toMatchObject({ mode: 'brut', fuseau: TZ, mesureDepuis: '2026-09-01T00:00:00.000Z' });
  });

  it('🔴 une attente de 10:10 à 10:20 se déduit du second temps de clôture, jamais du premier', () => {
    const p = calculer([prise({ reponduLe: a('10:05'), fin: traitee('10:30'), attentes: [{ du: a('10:10'), au: a('10:20') }] })]);
    expect(p.total.clotureHorsAttente).toEqual(une(1_200_000));
    expect(p.total.clotureBrute).toEqual(une(1_800_000));
  });

  it('🔴 deux attentes s’additionnent, et seule leur part DANS la prise en charge se déduit', () => {
    const p = calculer([prise({
      reponduLe: a('10:05'), fin: traitee('10:30'),
      // La première a commencé avant la prise en charge, la dernière dure encore à la clôture : 4 min et 5 min.
      attentes: [{ du: a('09:00'), au: a('10:04') }, { du: a('10:25'), au: null }],
    })]);
    expect(p.total.clotureHorsAttente.moyenne).toBe(21 * 60_000);
    expect(p.total.clotureBrute.moyenne).toBe(30 * 60_000);
  });

  it('🔴 close sans réponse de la personne : comptée à part, hors des deux temps de clôture', () => {
    const p = calculer([prise({ fin: { le: a('10:30'), genre: 'archivee' } })]);
    expect(p.total).toMatchObject({ prises: 1, closes: 0, closesSansReponse: 1, sansCloture: 0 });
    expect(p.total.clotureBrute).toEqual(RIEN);
    expect(p.total.clotureHorsAttente).toEqual(RIEN);
  });

  it.each(['reaffectee', 'liberee', 'groupe', 'rendue'] as const)('🔴 finie par « %s » : sans clôture, hors des temps de clôture, sa réponse comptée', (genre) => {
    const p = calculer([prise({ reponduLe: a('10:05'), fin: { le: a('10:30'), genre } })]);
    expect(p.total).toMatchObject({ prises: 1, closes: 0, closesSansReponse: 0, sansCloture: 1, enCours: 0, enCoursDeLaPeriode: 0 });
    expect(p.total.clotureBrute).toEqual(RIEN);
    expect(p.total.clotureHorsAttente).toEqual(RIEN);
    expect(p.total.reponse).toEqual(une(300_000));
  });

  it('🔴 en heures d’ouverture, la nuit entre le début et la réponse ne compte pas, ni celle d’une attente', () => {
    const p = calculer([prise({
      debutLe: a('17:30'), reponduLe: a('09:15', '09'), fin: traitee('11:00', '09'),
      // De 10:00 le mercredi à la clôture : une heure ouvrée.
      attentes: [{ du: a('10:00', '09'), au: null }],
    }), prise({
      debutLe: a('17:00'), reponduLe: a('17:10'), fin: traitee('10:00', '09'),
      // En attente toute la nuit : une demi-heure mardi soir, une demi-heure mercredi matin.
      attentes: [{ du: a('17:30'), au: a('09:30', '09') }],
    })], {}, { ...BRUT, horaires: SEMAINE });
    expect(p.mode).toBe('ouvre');
    // 45 min et 10 min.
    expect(p.total.reponse).toEqual({ moyenne: 27.5 * 60_000, mediane: 27.5 * 60_000, n: 2 });
    // 2 h 30 et 2 h ; attente déduite, 1 h 30 et 1 h.
    expect(p.total.clotureBrute.moyenne).toBe(135 * 60_000);
    expect(p.total.clotureHorsAttente.moyenne).toBe(75 * 60_000);
  });

  it('🔴 réaffectée après la réponse d’un collègue : le chrono suit le début que la base rend, le message suivant du client', () => {
    // Marie a répondu à 10:05 et passe à Jean à 10:10 ; le client ne réécrit qu'à 14:00, Jean répond à 14:03.
    const p = calculer([
      prise({ reponduLe: a('10:05'), fin: { le: a('10:10'), genre: 'reaffectee' } }),
      prise({ personne: JEAN, debutLe: a('14:00'), reponduLe: a('14:03'), fin: traitee('14:10') }),
    ]);
    const jean = p.parPersonne.find((l) => l.qui.genre === 'collaborateur' && l.qui.nom === 'Jean')!;
    expect(jean.reponse).toEqual(une(180_000));
    expect(jean.clotureBrute).toEqual(une(600_000));
  });
});

describe('calculerEquipe : ce qui est compté, et où', () => {
  it('🔴 hors période et ouverte : seulement dans « en cours »', () => {
    const p = calculer([prise({ dansLaPeriode: false, origine: 'revenue', reponduLe: a('10:05') })]);
    expect(p.total).toEqual({
      affectees: 0, prises: 0, revenues: 0, closes: 0, closesSansReponse: 0, sansCloture: 0, enCoursDeLaPeriode: 0,
      enCours: 1, enAttente: 0, reponse: RIEN, clotureBrute: RIEN, clotureHorsAttente: RIEN,
    });
  });

  it('🔴 ouverte dont l’attente court : pas « en cours », mais toujours de la période ; l’attente finie, si', () => {
    const court = calculer([prise({ attentes: [{ du: a('10:10'), au: null }] })]);
    expect(court.total).toMatchObject({ prises: 1, enCours: 0, enCoursDeLaPeriode: 1 });
    const finie = calculer([prise({ attentes: [{ du: a('10:10'), au: a('10:20') }] })]);
    expect(finie.total).toMatchObject({ prises: 1, enCours: 1, enCoursDeLaPeriode: 1 });
  });

  it('🔴 les prises en charge de la période se partagent entre leurs quatre issues, dont les revenues', () => {
    const { total } = calculer([
      prise({ reponduLe: a('10:05'), fin: traitee('10:30') }),
      prise({ origine: 'revenue', fin: traitee('10:30') }),
      prise({ origine: 'revenue', fin: { le: a('10:30'), genre: 'liberee' } }),
      prise(),
      prise({ dansLaPeriode: false }),
    ]);
    expect(total).toMatchObject({ prises: 4, revenues: 2, closes: 1, closesSansReponse: 1, sansCloture: 1, enCoursDeLaPeriode: 1, enCours: 2 });
    expect(total.closes + total.closesSansReponse + total.sansCloture + total.enCoursDeLaPeriode).toBe(total.prises);
  });

  it('la moyenne et la médiane : 60 000 et 180 000 font 120 000 ; aucune mesure, null et jamais 0', () => {
    const p = calculer([prise({ reponduLe: a('10:01') }), prise({ reponduLe: a('10:03') })]);
    expect(p.total.reponse).toEqual({ moyenne: 120_000, mediane: 120_000, n: 2 });
    expect(p.total.clotureBrute).toEqual(RIEN);
    expect(calculer([]).total.reponse).toEqual(RIEN);
    expect(calculer([]).parPersonne).toEqual([]);
  });

  it('🔴 le total se calcule sur toutes les prises en charge, pas sur les moyennes des personnes', () => {
    const p = calculer([
      prise({ personne: MARIE, reponduLe: a('10:01') }),
      prise({ personne: JEAN, reponduLe: a('10:01') }),
      prise({ personne: JEAN, reponduLe: a('10:04') }),
    ]);
    // La moyenne des moyennes ferait 105 000.
    expect(p.total.reponse.moyenne).toBe(120_000);
    expect(p.parPersonne.map((l) => l.reponse.moyenne)).toEqual([150_000, 60_000]);
  });

  it('les affectations et les conversations en attente rejoignent la ligne de leur personne, même sans prise en charge', () => {
    const p = calculer([prise({ personne: MARIE })], {
      affectations: [{ personne: ANCIEN, n: 4 }, { personne: MARIE, n: 3 }, { personne: JEAN, n: 2 }],
      enAttente: [{ personne: JEAN, n: 1 }],
    });
    // Les membres par nom, puis les anciens.
    expect(p.parPersonne.map((l) => [l.qui, l.affectees, l.prises, l.enAttente])).toEqual([[JEAN, 2, 0, 1], [MARIE, 3, 1, 0], [ANCIEN, 4, 0, 0]]);
    expect(p.total).toMatchObject({ affectees: 9, prises: 1, enAttente: 1 });
  });
});

describe('lireEquipe', () => {
  it('passe l’espace et la période à la base, et les horaires de CET espace au calcul', async () => {
    const vus: unknown[] = [];
    const p = await lireEquipe({
      prises: async (t, r) => { vus.push(['prises', t, r]); return lecture([prise({ debutLe: a('17:30'), reponduLe: a('09:15', '09') })], { mesureDepuis: null }); },
      reglages: async (t) => { vus.push(['reglages', t]); return { timezone: TZ, businessHours: SEMAINE }; },
    }, 't1', { from: '2026-09-01', to: '2026-09-30' });
    expect(vus).toEqual([['prises', 't1', { from: '2026-09-01', to: '2026-09-30' }], ['reglages', 't1']]);
    expect(p).toMatchObject({ mode: 'ouvre', mesureDepuis: null });
    expect(p.total.reponse.moyenne).toBe(45 * 60_000);
  });
});

describe('la demande de Team performance est celle de Performance', () => {
  it('🔴 les deux lectures définissent une ouverture mot pour mot pareil', async () => {
    // Deux requêtes voisines, non partagées : si l'une change ce qui ouvre une demande, les deux écrans se contrediraient.
    const requeteDe = async (Store: typeof PgEquipeStore | typeof PgPerformanceStore) => {
      const vues: string[] = [];
      const pool = { query: async (sql: string) => { vues.push(sql); return { rows: [] }; } } as unknown as Pool;
      await new Store(pool).lire('t1', { from: '2026-09-01', to: '2026-09-30' });
      return vues.find((q) => q.includes('demandes as ('))!;
    };
    const [equipe, performance] = [await requeteDe(PgEquipeStore), await requeteDe(PgPerformanceStore)];
    const ev = (q: string) => q.slice(q.indexOf('ev as ('), q.indexOf('demandes as ('));
    const ouverture = (q: string) => /where o\.type = [\s\S]*?b\.end_ts\)\)/.exec(q)?.[0];
    expect(ev(performance)).toContain('lag(e.type)');
    expect(ev(equipe)).toBe(ev(performance));
    expect(ouverture(performance)).toContain('o.precedent is null');
    expect(ouverture(equipe)).toBe(ouverture(performance));
  });
});
