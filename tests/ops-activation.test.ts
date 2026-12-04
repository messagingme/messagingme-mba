import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { accesOps } from './acces-ops';
import { FakeQueue } from './fake-queue';
import type { OpsActivationDeps } from '../src/http/ops-activation';
import { PgActivationStore } from '../src/ops/activation.pg';
import {
  aPaye, bilanDesEssais, entonnoir, etatDeLEssai, joursEntre,
  type AbonnementLu, type CohorteJours, type LigneActivation, type VueActivation,
} from '../web/lib/partage/activation';

/**
 * L'ONGLET « ACTIVATION » DE /ops (lot 0 du CSM virtuel) : l'état de l'essai Pro et l'entonnoir (fonctions pures,
 * partagées avec la console), la limite de la lecture, puis la route, sous la garde d'exploitation. La requête
 * elle-même se joue sur Postgres (`tests/integration/ops-activation.integration.test.ts`).
 */

const MAINTENANT = new Date('2026-12-04T12:00:00.000Z');
const ilYa = (jours: number): string => new Date(MAINTENANT.getTime() - jours * 86_400_000).toISOString();
const dans = (jours: number): string => new Date(MAINTENANT.getTime() + jours * 86_400_000).toISOString();
/** Un abonnement ; par défaut un Pro payé dès le départ, vivant, sa période payée courant un mois après sa création. */
const abo = (o: Partial<AbonnementLu>): AbonnementLu => ({
  creeLe: ilYa(20), essaiFinLe: null, periodeFin: dans(10), finPrevueLe: null, finiLe: null, statut: 'actif', ...o,
});
/** Un essai de 14 jours ouvert il y a `ilYaJours`, rien de payé : sa période payée s'arrête à la fin de l'essai. */
const essai = (ilYaJours: number, o: Partial<AbonnementLu> = {}): AbonnementLu => {
  const fin = new Date(MAINTENANT.getTime() + (14 - ilYaJours) * 86_400_000).toISOString();
  return abo({ creeLe: ilYa(ilYaJours), essaiFinLe: fin, periodeFin: fin, ...o });
};
const plusUnMois = (iso: string): string => new Date(Date.parse(iso) + 30 * 86_400_000).toISOString();

describe('l’état de l’essai Pro', () => {
  it('aucun Pro : `aucun`', () => {
    expect(etatDeLEssai([], MAINTENANT)).toEqual({ etat: 'aucun', finLe: null });
  });

  it('un essai dont la fin est à venir : `en_cours`, avec sa fin', () => {
    const e = essai(3);
    expect(etatDeLEssai([e], MAINTENANT)).toEqual({ etat: 'en_cours', finLe: e.essaiFinLe });
  });

  it('un essai fini dont la première facture a été payée (la période repoussée d’un mois) : `converti`', () => {
    const e = essai(20);
    expect(etatDeLEssai([{ ...e, periodeFin: plusUnMois(e.essaiFinLe!) }], MAINTENANT).etat).toBe('converti');
  });

  it('un essai écourté pour payer tout de suite (sa fin ramenée au paiement, la période d’un mois) : `converti`', () => {
    expect(etatDeLEssai([abo({ creeLe: ilYa(2), essaiFinLe: ilYa(1), periodeFin: dans(29) })], MAINTENANT).etat).toBe('converti');
  });

  it('un essai fini, vivant, sa première facture pas encore tranchée ou en retard : `impaye`', () => {
    expect(etatDeLEssai([essai(15)], MAINTENANT).etat).toBe('impaye');
    expect(etatDeLEssai([essai(18, { statut: 'en_retard' })], MAINTENANT).etat).toBe('impaye');
  });

  it('🔴 un essai dont la première facture a échoué, fini des jours plus tard par Stripe : `perdu`, jamais `converti`', () => {
    const e = essai(30, { statut: 'resilie' });
    const finiApresRelances = new Date(Date.parse(e.essaiFinLe!) + 9 * 86_400_000).toISOString();
    expect(etatDeLEssai([{ ...e, finiLe: finiApresRelances }], MAINTENANT).etat).toBe('perdu');
  });

  it('un essai résilié pendant l’essai, fini à sa fin : `perdu` ; résilié et le webhook de fin pas encore arrivé : `perdu`', () => {
    const e = essai(20, { statut: 'resilie' });
    expect(etatDeLEssai([{ ...e, finiLe: e.essaiFinLe, finPrevueLe: e.essaiFinLe }], MAINTENANT).etat).toBe('perdu');
    expect(etatDeLEssai([{ ...essai(15), finPrevueLe: essai(15).essaiFinLe }], MAINTENANT).etat).toBe('perdu');
  });

  it('un renouvellement en retard après un mois payé : il a payé, `converti`', () => {
    const e = essai(50, { statut: 'en_retard' });
    expect(etatDeLEssai([{ ...e, periodeFin: plusUnMois(e.essaiFinLe!) }], MAINTENANT).etat).toBe('converti');
  });

  it('🔴 la borne d’un jour est stricte : une période qui dépasse l’essai d’un jour pile n’est pas payée', () => {
    const e = essai(20);
    const unJourApres = Date.parse(e.essaiFinLe!) + 86_400_000;
    expect(aPaye({ ...e, periodeFin: new Date(unJourApres).toISOString() })).toBe(false);
    expect(aPaye({ ...e, periodeFin: new Date(unJourApres + 1).toISOString() })).toBe(true);
    expect(aPaye({ ...e, periodeFin: null })).toBe(false);
  });

  it('un Pro payé dès le départ : `paye_sans_essai` ; sans période payée (résilié aussitôt) : `aucun`', () => {
    expect(etatDeLEssai([abo({})], MAINTENANT).etat).toBe('paye_sans_essai');
    expect(etatDeLEssai([abo({ creeLe: ilYa(5), periodeFin: null, finiLe: ilYa(5), statut: 'resilie' })], MAINTENANT).etat).toBe('aucun');
  });

  it('un essai perdu, puis un Pro payé plus tard : l’espace est `converti`, la fin d’essai reste celle du premier', () => {
    const perdu = essai(60, { finiLe: ilYa(46), statut: 'resilie' });
    expect(etatDeLEssai([perdu, abo({ creeLe: ilYa(10), periodeFin: dans(20) })], MAINTENANT))
      .toEqual({ etat: 'converti', finLe: perdu.essaiFinLe });
  });
});

const ligne = (o: Partial<LigneActivation> & { id: string }): LigneActivation => ({
  code: o.id.toUpperCase(), nom: o.id, creeLe: ilYa(30), offre: 'base', notre: false, numeroStatut: null,
  essai: { etat: 'aucun', finLe: null },
  etapes: { numero: null, agent: null, scenario: null, automation: null, bulle: null, modele: null, conversation: null },
  ...o,
});

describe('l’entonnoir et le bilan des essais', () => {
  const lignes = [
    ligne({ id: 'a', etapes: { numero: ilYa(29), agent: ilYa(28), scenario: null, automation: null, bulle: null, modele: ilYa(20), conversation: ilYa(19) }, essai: { etat: 'converti', finLe: ilYa(16) } }),
    ligne({ id: 'b', etapes: { numero: ilYa(10), agent: null, scenario: null, automation: null, bulle: null, modele: null, conversation: null }, essai: { etat: 'perdu', finLe: ilYa(2) } }),
    ligne({ id: 'c', essai: { etat: 'en_cours', finLe: dans(4) } }),
  ];

  it('l’inscription compte tout le monde, chaque étape ceux qui l’ont atteinte, dans l’ordre du parcours', () => {
    expect(entonnoir(lignes)).toEqual([
      { cle: 'inscription', nombre: 3 }, { cle: 'numero', nombre: 2 }, { cle: 'agent', nombre: 1 }, { cle: 'scenario', nombre: 0 },
      { cle: 'automation', nombre: 0 }, { cle: 'bulle', nombre: 0 }, { cle: 'modele', nombre: 1 }, { cle: 'conversation', nombre: 1 },
    ]);
  });

  it('le taux de passage : convertis sur essais tranchés ; `null` tant qu’aucun n’est tranché', () => {
    const b = bilanDesEssais(lignes);
    expect(b.parEtat).toMatchObject({ converti: 1, perdu: 1, en_cours: 1, impaye: 0 });
    expect(b.taux).toBe(0.5);
    expect(bilanDesEssais([lignes[2]!]).taux).toBeNull();
  });

  it('J+n : les jours entiers depuis l’inscription, jamais négatifs', () => {
    expect(joursEntre(ilYa(30), ilYa(27))).toBe(3);
    expect(joursEntre(ilYa(1), ilYa(1))).toBe(0);
    expect(joursEntre(ilYa(1), ilYa(2))).toBe(0);
  });
});

describe('la limite de la lecture', () => {
  /** Un faux pool : la transaction passe, la requête rend `n` espaces nus. */
  const pool = (n: number, requetes: string[]) => ({
    connect: async () => ({
      query: async (sql: string, params?: unknown[]) => {
        requetes.push(params ? `${sql.trim().slice(0, 12)} ${JSON.stringify(params)}` : sql);
        if (!params) return { rows: [] };
        return {
          rows: Array.from({ length: n }, (_, i) => ({
            id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, name: `e${i}`, public_code: null,
            created_at: new Date(MAINTENANT.getTime() - i * 60_000), offre: 'base', notre: false, numero_statut: null,
            abonnements: [], numero_le: null, agent_le: null, scenario_le: null, automation_le: null, bulle_le: null,
            modele_le: null, conversation_le: null,
          })),
        };
      },
      release: () => {},
    }),
  });

  it('🔴 une de plus que la limite est lue : elle dit `tronquee`, et seule la limite est rendue', async () => {
    const requetes: string[] = [];
    const vue = await new PgActivationStore(pool(4, requetes) as never).lire(90, { maintenant: MAINTENANT, limite: 3 });
    expect(vue.tronquee).toBe(true);
    expect(vue.espaces).toHaveLength(3);
    // La transaction en lecture seule, le délai en `set local`, puis la requête avec la limite plus un et notre domaine.
    expect(requetes).toEqual([
      'begin', 'set transaction read only', `set local statement_timeout = '20s'`,
      `select\n    t ${JSON.stringify([90, 4, '%@messagingme.fr'])}`, 'commit',
    ]);
  });

  it('exactement la limite : rien n’est tronqué', async () => {
    const vue = await new PgActivationStore(pool(3, []) as never).lire(30, { maintenant: MAINTENANT, limite: 3 });
    expect(vue).toMatchObject({ jours: 30, tronquee: false, genereLe: MAINTENANT.toISOString() });
    expect(vue.espaces).toHaveLength(3);
  });
});

describe('GET /ops/activation', () => {
  const acces = accesOps();
  const ops: Record<string, string> = {};
  beforeAll(async () => {
    const s = buildServer({ queue: new FakeQueue(), auth: acces.auth });
    ops.authorization = `Bearer ${await acces.jeton(s)}`;
    await s.close();
  });

  function monter(lire: (jours: CohorteJours) => Promise<VueActivation>) {
    const demandes: CohorteJours[] = [];
    const deps: OpsActivationDeps = { lecteur: { lire: async (jours) => { demandes.push(jours); return lire(jours); } } };
    return { server: buildServer({ queue: new FakeQueue(), auth: acces.auth, opsActivation: deps }), demandes };
  }
  const vue = (jours: CohorteJours): VueActivation => ({ jours, genereLe: MAINTENANT.toISOString(), tronquee: false, espaces: [ligne({ id: 'a' })] });

  it('🔴 sans session d’exploitation : refusée, le lecteur n’est pas appelé', async () => {
    const { server, demandes } = monter(async (j) => vue(j));
    const r = await server.inject({ method: 'GET', url: '/ops/activation' });
    expect(r.statusCode).toBe(401);
    expect(demandes).toEqual([]);
    await server.close();
  });

  it('sans paramètre, la fenêtre de 90 jours ; avec, celle demandée ; la vue passe telle quelle', async () => {
    const { server, demandes } = monter(async (j) => vue(j));
    const r1 = await server.inject({ method: 'GET', url: '/ops/activation', headers: ops });
    expect(r1.statusCode).toBe(200);
    expect(r1.json()).toEqual(vue(90));
    const r2 = await server.inject({ method: 'GET', url: '/ops/activation?jours=30', headers: ops });
    expect(r2.json().jours).toBe(30);
    expect(demandes).toEqual([90, 30]);
    await server.close();
  });

  it('une fenêtre hors des trois permises est refusée en 400, sans lecture', async () => {
    const { server, demandes } = monter(async (j) => vue(j));
    for (const q of ['jours=7', 'jours=abc', 'jours=90&jours=30', 'jours=']) {
      expect((await server.inject({ method: 'GET', url: `/ops/activation?${q}`, headers: ops })).statusCode, q).toBe(400);
    }
    expect(demandes).toEqual([]);
    await server.close();
  });

  it('une lecture en échec (délai, base) : 503 sans détail de la requête', async () => {
    const { server } = monter(async () => { throw new Error('canceling statement due to statement timeout'); });
    const r = await server.inject({ method: 'GET', url: '/ops/activation', headers: ops });
    expect(r.statusCode).toBe(503);
    expect(r.body).not.toContain('statement');
    await server.close();
  });

  it('sans lecteur, la route n’existe pas (l’écran le dit, comme les autres onglets)', async () => {
    const server = buildServer({ queue: new FakeQueue(), auth: acces.auth });
    expect((await server.inject({ method: 'GET', url: '/ops/activation', headers: ops })).statusCode).toBe(404);
    await server.close();
  });
});
