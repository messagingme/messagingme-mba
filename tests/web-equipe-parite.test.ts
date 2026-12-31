import { describe, it, expect } from 'vitest';
import { calculerEquipe, type PerformanceEquipe as EquipeServeur, type PriseEnChargeBrute } from '../src/stats/equipe';
import type { Qui } from '../src/stats/performance';
import { lireEquipe, type PerformanceEquipe as EquipeEcran } from '../web/lib/equipe';

/**
 * Quantitatif > Team performance : la console lit `GET /tenants/:tenantId/stats/equipe` avec SA copie du type
 * (`web/lib/equipe.ts`, qui ne peut pas importer `src/`) et une validation qui écarte ce qu'elle ne reconnaît pas. Même
 * parité que Performance (`web-performance-parite.test.ts`), sur une VRAIE réponse du calcul du serveur passée par JSON.
 *
 * Chaque compteur du total y porte une valeur DIFFÉRENTE : deux champs intervertis d'un côté se verraient.
 */
const a = (heure: string): Date => new Date(`2026-09-08T${heure}:00+02:00`);
const MARIE: Qui = { genre: 'collaborateur', userId: 'u-marie', nom: 'Marie' };
const ANCIEN: Qui = { genre: 'ancien' };

let n = 0;
const prise = (o: Partial<PriseEnChargeBrute>): PriseEnChargeBrute => ({
  conversationId: `cv-${++n}`, personne: MARIE, origine: 'affectee', debutLe: a('10:00'), dansLaPeriode: true,
  reponduLe: null, fin: null, attentes: [], ...o,
});
const fois = (combien: number, o: Partial<PriseEnChargeBrute>): PriseEnChargeBrute[] => Array.from({ length: combien }, () => prise(o));

const serveur: EquipeServeur = calculerEquipe({
  mesureDepuis: new Date('2026-09-01T00:00:00Z'),
  prises: [
    // Une close avec dix minutes d'attente, une sans : les deux temps de clôture diffèrent, moyenne et médiane aussi.
    prise({ origine: 'revenue', reponduLe: a('10:05'), fin: { le: a('10:30'), genre: 'traitee' }, attentes: [{ du: a('10:10'), au: a('10:20') }] }),
    prise({ personne: ANCIEN, reponduLe: a('10:20'), fin: { le: a('12:00'), genre: 'archivee' } }),
    prise({ reponduLe: a('10:06'), fin: { le: a('10:50'), genre: 'traitee' } }),
    ...fois(4, { fin: { le: a('11:00'), genre: 'traitee' } }),
    ...fois(5, { fin: { le: a('11:00'), genre: 'reaffectee' } }),
    ...fois(6, {}),
    ...fois(2, { dansLaPeriode: false }),
  ],
  affectations: [{ personne: MARIE, n: 20 }, { personne: ANCIEN, n: 1 }],
  enAttente: [{ personne: MARIE, n: 2 }],
}, { fuseau: 'Europe/Paris', horaires: null, maintenant: a('18:00') });

describe('Quantitatif > Team performance : l’écran relit exactement ce que le serveur rend', () => {
  it('le jeu d’essai distingue chaque champ : sinon la parité ne prouverait rien', () => {
    const { reponse, clotureBrute, clotureHorsAttente, ...comptes } = serveur.total;
    expect(new Set(Object.values(comptes)).size).toBe(Object.keys(comptes).length);
    const durees = [reponse, clotureBrute, clotureHorsAttente].flatMap((m) => [m.moyenne, m.mediane]);
    expect(durees).not.toContain(null);
    expect(clotureHorsAttente.moyenne).not.toBe(clotureBrute.moyenne);
    expect(reponse.moyenne).not.toBe(reponse.mediane);
    expect(serveur.parPersonne.map((l) => l.qui.genre).sort()).toEqual(['ancien', 'collaborateur']);
  });

  it('🔴 aller-retour par JSON : ni champ perdu, ni champ renommé, ni champ ajouté d’un seul côté', () => {
    expect(lireEquipe(JSON.parse(JSON.stringify(serveur)))).toEqual(serveur);
  });

  it('les deux types s’assignent l’un à l’autre, à la compilation (`npm run typecheck` couvre `tests/`)', () => {
    const ecran: EquipeEcran = serveur;
    const retour: EquipeServeur = ecran;
    expect(retour).toBe(serveur);
  });
});
