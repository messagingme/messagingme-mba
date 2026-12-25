import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { OffrePaiementRouteDeps } from '../src/http/offre-paiement';
import type { PeriodicitePro } from '../src/stripe/pro';
import { refus } from '../src/lib/issue';

/**
 * PAYER LE PRO DEPUIS LA CONSOLE (lot 6, livraison B1, tâche 10) : deux routes d'administrateur, sous le plafond des
 * opérations coûteuses (chaque clic crée des objets chez Stripe). Le corps ne porte qu'une périodicité, jamais un prix.
 * Aucune garde d'offre : c'est une Base qui doit pouvoir payer.
 */
const SECRET = 'test-secret';
let admin = '';
let agent = '';
beforeAll(async () => {
  admin = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
  agent = await signSession({ userId: 'u2', tenantId: 't1', role: 'agent' }, SECRET);
});
const personne: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };

function monter(o: {
  ouvrir?: OffrePaiementRouteDeps['ouvrir']; portail?: OffrePaiementRouteDeps['portail']; proVivant?: boolean; sieges?: OffrePaiementRouteDeps['sieges'];
  packsContacts?: OffrePaiementRouteDeps['packsContacts']; resiliation?: OffrePaiementRouteDeps['resiliation']; demarrerPro?: OffrePaiementRouteDeps['demarrerPro'];
  essaiPris?: boolean;
  /** L'essai de l'espace, pour le retour en Free : en attente (abandonnable), lancé, ou aucun. */
  essaiEtat?: 'attente' | 'lance' | 'aucun';
  devises?: OffrePaiementRouteDeps['devises'];
} = {}) {
  const cap = {
    ouvertures: [] as Array<{ tenantId: string; periodicite: PeriodicitePro; payeur: string }>, portails: [] as string[],
    rendus: [] as Array<{ tenantId: string; rendre: boolean }>,
    sieges: [] as Array<{ tenantId: string; depuis: number; cible: number; payeur: string }>,
    packs: [] as Array<{ tenantId: string; depuis: number; cible: number; payeur: string }>,
    resiliations: [] as Array<{ tenantId: string; resilier: boolean; payeur: string }>, factures: [] as Array<{ tenantId: string; payeur: string }>,
    demarrages: [] as Array<{ tenantId: string; payeur: string }>,
    essais: [] as Array<{ tenantId: string; formule: string }>,
    abandons: [] as string[],
    journal: [] as Array<{ tenant: string; userId: string | null; action: string; detail: unknown }>,
  };
  const server = buildServer({
    queue: new FakeQueue(), auth: { users: personne, secret: SECRET },
    offrePaiement: {
      audit: async (tenant, acteur, action, _cible, detail) => { cap.journal.push({ tenant, userId: acteur.userId, action, detail }); },
      ouvrir: o.ouvrir ?? (async (tenantId, periodicite, payeur) => {
        cap.ouvertures.push({ tenantId, periodicite, payeur });
        return { ok: true, valeur: { url: `https://checkout.stripe.com/c/pay/${periodicite}`, portail: false } };
      }),
      portail: o.portail ?? (async (tenantId) => { cap.portails.push(tenantId); return { ok: true, valeur: { url: 'https://billing.stripe.com/p/session/x' } }; }),
      rendreLeNumero: async (tenantId, rendre) => { cap.rendus.push({ tenantId, rendre }); return o.proVivant ?? true; },
      sieges: o.sieges ?? (async (tenantId, demande, payeur) => { cap.sieges.push({ tenantId, ...demande, payeur }); return { ok: true, valeur: { sieges: demande.cible } }; }),
      packsContacts: o.packsContacts ?? (async (tenantId, demande, payeur) => { cap.packs.push({ tenantId, ...demande, payeur }); return { ok: true, valeur: { packs: demande.cible } }; }),
      resiliation: o.resiliation ?? (async (tenantId, resilier, payeur) => {
        cap.resiliations.push({ tenantId, resilier, payeur });
        return { ok: true, valeur: { finPrevueLe: resilier ? '2026-11-12T08:00:00.000Z' : null } };
      }),
      factures: async (tenantId, payeur) => { cap.factures.push({ tenantId, payeur }); return { ok: true, valeur: { factures: [], plusSurStripe: false } }; },
      tarif: async () => ({ ok: true, valeur: { devise: 'eur', proHtCentimes: 3900, siegeHtCentimes: 1200, remise: true } }),
      demarrerPro: o.demarrerPro ?? (async (tenantId, payeur) => { cap.demarrages.push({ tenantId, payeur }); return { ok: true, valeur: { essaiFini: true, paye: true } }; }),
      essai: async (tenantId, formule) => {
        cap.essais.push({ tenantId, formule });
        return formule === 'solo' && o.essaiPris ? { ok: false, statut: 409, erreur: 'déjà pris', details: { code: 'essai_deja_pris' } }
          : { ok: true, valeur: { formule, finLe: '2026-12-31T12:00:00.000Z', nouveau: true } };
      },
      devises: o.devises ?? { enVente: ['eur'], retenir: async () => ({ devise: 'eur', figee: false, changee: false }) },
      abandonnerEssai: async (tenantId) => {
        cap.abandons.push(tenantId);
        const etat = o.essaiEtat ?? 'attente';
        return etat === 'lance' ? { ok: false, statut: 409, erreur: 'démarré', details: { code: 'essai_demarre' } }
          : { ok: true, valeur: { abandonne: etat === 'attente' } };
      },
    },
  });
  return { server, cap };
}
const poster = (server: ReturnType<typeof buildServer>, url: string, jeton: string, payload?: unknown) =>
  server.inject({ method: 'POST', url, headers: { authorization: `Bearer ${jeton}`, 'content-type': 'application/json' }, payload: JSON.stringify(payload ?? {}) });

describe('DELETE /tenants/:tenantId/offre/essai : le retour en Free dans le tunnel (2026-12-18)', () => {
  const effacer = (server: ReturnType<typeof buildServer>, jeton: string) =>
    server.inject({ method: 'DELETE', url: '/tenants/t1/offre/essai', headers: { authorization: `Bearer ${jeton}` } });

  it('🔴 l’essai en attente s’efface et se journalise ; lancé, 409 ; sans essai, rien au journal ; un agent, 403', async () => {
    const attente = monter();
    const r = await effacer(attente.server, admin);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ abandonne: true });
    expect(attente.cap.journal).toEqual([expect.objectContaining({ tenant: 't1', action: 'offre.essai_abandonne' })]);
    expect((await effacer(attente.server, agent)).statusCode).toBe(403);
    await attente.server.close();
    const lance = monter({ essaiEtat: 'lance' });
    const r2 = await effacer(lance.server, admin);
    expect(r2.statusCode).toBe(409);
    expect(r2.json()).toMatchObject({ code: 'essai_demarre' });
    expect(lance.cap.journal).toEqual([]);
    await lance.server.close();
    const aucun = monter({ essaiEtat: 'aucun' });
    expect((await effacer(aucun.server, admin)).json()).toEqual({ abandonne: false });
    expect(aucun.cap.journal).toEqual([]);
    await aucun.server.close();
  });
});

describe('POST /tenants/:tenantId/offre/essai (2026-12-17)', () => {
  it('🔴 l’essai d’une formule, sans Stripe : sa fin, et la ligne du journal', async () => {
    const { server, cap } = monter();
    const r = await poster(server, '/tenants/t1/offre/essai', admin, { formule: 'pro' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ formule: 'pro', finLe: '2026-12-31T12:00:00.000Z', nouveau: true });
    expect(cap.essais).toEqual([{ tenantId: 't1', formule: 'pro' }]);
    expect(cap.journal).toEqual([expect.objectContaining({ tenant: 't1', userId: 'u1', action: 'offre.essai_ouvert', detail: { formule: 'pro', finLe: '2026-12-31T12:00:00.000Z' } })]);
    expect(cap.ouvertures).toEqual([]);
    await server.close();
  });

  it('🔴 un membre non administrateur : 403 ; un corps qui porte une durée ou une formule inconnue : 400 ; un refus : son code, rien au journal', async () => {
    const { server, cap } = monter({ essaiPris: true });
    expect((await poster(server, '/tenants/t1/offre/essai', agent, { formule: 'pro' })).statusCode).toBe(403);
    for (const payload of [{}, { formule: 'business' }, { formule: 'pro', jours: 90 }]) {
      expect((await poster(server, '/tenants/t1/offre/essai', admin, payload)).statusCode).toBe(400);
    }
    const r = await poster(server, '/tenants/t1/offre/essai', admin, { formule: 'solo' });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ code: 'essai_deja_pris' });
    expect(cap.journal).toEqual([]);
    await server.close();
  });
});

describe('POST /tenants/:tenantId/offre/devise (0392)', () => {
  /** Un vrai objet à `this`, comme le magasin : une méthode détachée au câblage y échouerait. */
  class Devises {
    readonly demandes: unknown[] = [];
    readonly enVente = ['eur', 'usd', 'try'] as const;
    constructor(private readonly rendue: { devise: 'eur' | 'usd' | 'try'; figee: boolean; changee: boolean }) {}
    async retenir(tenantId: string, devise: string, choisie: boolean) { this.demandes.push([tenantId, devise, choisie]); return this.rendue; }
  }
  const URL = '/tenants/t1/offre/devise';

  it('🔴 un choix retenu : la devise rendue, et une ligne au journal', async () => {
    const devises = new Devises({ devise: 'usd', figee: false, changee: true });
    const { server, cap } = monter({ devises });
    const r = await poster(server, URL, admin, { devise: 'usd', choisie: true });
    expect([r.statusCode, r.json()]).toEqual([200, { devise: 'usd', figee: false }]);
    expect(devises.demandes).toEqual([['t1', 'usd', true]]);
    expect(cap.journal).toEqual([{ tenant: 't1', userId: 'u1', action: 'offre.devise', detail: { devise: 'usd', choisie: true } }]);
  });

  it('🔴 un choix sur une devise figée : 409, rien au journal ; une proposition refusée n’est pas une erreur', async () => {
    const fige = () => monter({ devises: new Devises({ devise: 'try', figee: true, changee: false }) });
    const choix = fige();
    const r = await poster(choix.server, URL, admin, { devise: 'usd', choisie: true });
    expect([r.statusCode, r.json<{ code: string }>().code]).toEqual([409, 'devise_figee']);
    const propose = fige();
    const p = await poster(propose.server, URL, admin, { devise: 'usd', choisie: false });
    expect([p.statusCode, p.json()]).toEqual([200, { devise: 'try', figee: true }]);
    expect([...choix.cap.journal, ...propose.cap.journal]).toEqual([]);
  });

  it('🔴 hors des devises en vente : 422, rien n’est écrit ; un corps d’une autre forme : 400 ; un agent : 403', async () => {
    const devises = new Devises({ devise: 'eur', figee: false, changee: true });
    const { server } = monter({ devises });
    const hors = await poster(server, URL, admin, { devise: 'gbp', choisie: true });
    expect([hors.statusCode, hors.json<{ code: string }>().code]).toEqual([422, 'devise_indisponible']);
    for (const corps of [{}, { devise: 'usd' }, { devise: 'chf', choisie: true }, { devise: 'usd', choisie: true, prix: 1 }]) {
      expect((await poster(server, URL, admin, corps)).statusCode, JSON.stringify(corps)).toBe(400);
    }
    expect((await poster(server, URL, agent, { devise: 'usd', choisie: true })).statusCode).toBe(403);
    expect(devises.demandes).toEqual([]);
  });
});

describe('POST /tenants/:tenantId/offre/paiement', () => {
  it('🔴 chaque périodicité ouvre son paiement, payé par l’utilisateur de la session', async () => {
    const { server, cap } = monter();
    for (const periodicite of ['mois', 'an'] as const) {
      const r = await poster(server, '/tenants/t1/offre/paiement', admin, { periodicite });
      expect(r.statusCode).toBe(200);
      expect(r.json()).toEqual({ url: `https://checkout.stripe.com/c/pay/${periodicite}`, portail: false });
    }
    expect(cap.ouvertures).toEqual([{ tenantId: 't1', periodicite: 'mois', payeur: 'u1' }, { tenantId: 't1', periodicite: 'an', payeur: 'u1' }]);
    await server.close();
  });

  it('🔴 2026-12-17 : le paiement qui ouvre l’essai sans carte (une console d’avant) le dit au journal, pas « paiement ouvert »', async () => {
    const { server, cap } = monter({ ouvrir: async () => ({ ok: true, valeur: { url: 'https://console.test/offre?pro=recu', portail: false, essai: { finLe: '2026-12-31T12:00:00.000Z' } } }) });
    const r = await poster(server, '/tenants/t1/offre/paiement', admin, { periodicite: 'mois' });
    expect(r.json()).toEqual({ url: 'https://console.test/offre?pro=recu', portail: false, essai: { finLe: '2026-12-31T12:00:00.000Z' } });
    expect(cap.journal.map((j) => j.action)).toEqual(['offre.essai_ouvert']);
    await server.close();
  });

  it('🔴 un membre non administrateur : 403, rien n’est ouvert', async () => {
    const { server, cap } = monter();
    expect((await poster(server, '/tenants/t1/offre/paiement', agent, { periodicite: 'mois' })).statusCode).toBe(403);
    expect(cap.ouvertures).toEqual([]);
    await server.close();
  });

  it('un corps sans périodicité valide, ou qui porte un prix : 400', async () => {
    const { server, cap } = monter();
    for (const payload of [{}, { periodicite: 'semaine' }, { periodicite: 'mois', prix: 'price_x' }]) {
      expect((await poster(server, '/tenants/t1/offre/paiement', admin, payload)).statusCode).toBe(400);
    }
    expect(cap.ouvertures).toEqual([]);
    await server.close();
  });

  it('le refus de l’ouverture garde son statut et son code (prix absent : 503 pro_indisponible)', async () => {
    const { server } = monter({ ouvrir: async () => refus(503, 'le Pro n’est pas encore en vente', { code: 'pro_indisponible' }) });
    const r = await poster(server, '/tenants/t1/offre/paiement', admin, { periodicite: 'mois' });
    expect(r.statusCode).toBe(503);
    expect(r.json()).toMatchObject({ code: 'pro_indisponible' });
    await server.close();
  });
});

describe('POST /tenants/:tenantId/offre/portail', () => {
  it('l’administrateur reçoit l’adresse du portail ; un agent est refusé', async () => {
    const { server, cap } = monter();
    const r = await poster(server, '/tenants/t1/offre/portail', admin);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ url: 'https://billing.stripe.com/p/session/x' });
    expect((await poster(server, '/tenants/t1/offre/portail', agent)).statusCode).toBe(403);
    expect(cap.portails).toEqual(['t1']);
    await server.close();
  });
});

/** Rendre le numéro fourni à la fin du Pro (lot 6, B2b) : un choix de l'administrateur, réversible tant que le Pro court. */
describe('PUT /tenants/:tenantId/offre/numero', () => {
  const mettre = (server: ReturnType<typeof buildServer>, jeton: string, payload: unknown) =>
    server.inject({ method: 'PUT', url: '/tenants/t1/offre/numero', headers: { authorization: `Bearer ${jeton}`, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });

  it('🔴 l’administrateur pose puis retire « rendre le numéro » sur le Pro de SON espace', async () => {
    const { server, cap } = monter();
    expect((await mettre(server, admin, { rendre: true })).json()).toEqual({ rendreNumero: true });
    expect((await mettre(server, admin, { rendre: false })).json()).toEqual({ rendreNumero: false });
    expect(cap.rendus).toEqual([{ tenantId: 't1', rendre: true }, { tenantId: 't1', rendre: false }]);
    await server.close();
  });

  it('sans Pro vivant : 409, il n’y a pas de « fin du Pro » où rendre le numéro', async () => {
    const { server } = monter({ proVivant: false });
    const r = await mettre(server, admin, { rendre: true });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ cause: 'aucun_pro' });
    await server.close();
  });

  it('un agent : 403 ; un corps qui n’est pas un booléen, ou porte autre chose : 400 ; rien n’est écrit', async () => {
    const { server, cap } = monter();
    expect((await mettre(server, agent, { rendre: true })).statusCode).toBe(403);
    expect((await mettre(server, admin, { rendre: 'oui' })).statusCode).toBe(400);
    expect((await mettre(server, admin, { rendre: true, tenantId: 't2' })).statusCode).toBe(400);
    expect(cap.rendus).toEqual([]);
    await server.close();
  });
});

describe('POST /tenants/:tenantId/offre/sieges (spec offres v2, livraison 7)', () => {
  it('🔴 un administrateur porte les sièges d’un état de départ à la cible ; le payeur est l’utilisateur de la session', async () => {
    const { server, cap } = monter();
    const r = await poster(server, '/tenants/t1/offre/sieges', admin, { depuis: 1, cible: 2 });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ sieges: 2 });
    expect(cap.sieges).toEqual([{ tenantId: 't1', depuis: 1, cible: 2, payeur: 'u1' }]);
    await server.close();
  });

  it('🔴 un membre non administrateur : 403, rien n’est acheté', async () => {
    const { server, cap } = monter();
    expect((await poster(server, '/tenants/t1/offre/sieges', agent, { depuis: 0, cible: 1 })).statusCode).toBe(403);
    expect(cap.sieges).toEqual([]);
    await server.close();
  });

  it('🔴 un siège à la fois, depuis un état de départ, jamais un prix : tout le reste en 400 (une requête ne charge pas mille sièges)', async () => {
    // Un serveur par cas : le plafond des opérations coûteuses (10 par minute et par espace) compterait les refus.
    for (const corps of [
      {}, { cible: 1 }, { depuis: 0 }, { depuis: 0, cible: 1000 }, { depuis: 0, cible: 2 }, { depuis: 2, cible: 0 }, { depuis: 1, cible: 1 },
      { depuis: -1, cible: 0 }, { depuis: 0, cible: 1.5 }, { depuis: 0, cible: '1' }, { depuis: 0, cible: 1, prix: 'price_x' },
    ]) {
      const { server, cap } = monter();
      expect((await poster(server, '/tenants/t1/offre/sieges', admin, corps)).statusCode, JSON.stringify(corps)).toBe(400);
      expect(cap.sieges).toEqual([]);
      await server.close();
    }
  });

  it('un refus garde son statut, sa phrase et ses détails (la facture à régler)', async () => {
    const { server } = monter({
      sieges: async () => refus(402, 'Le paiement de l’utilisateur en plus n’a pas abouti.', { code: 'paiement_siege_incomplet', url: 'https://invoice.stripe.com/i/x' }),
    });
    const r = await poster(server, '/tenants/t1/offre/sieges', admin, { depuis: 0, cible: 1 });
    expect(r.statusCode).toBe(402);
    expect(r.json()).toEqual({ error: 'Le paiement de l’utilisateur en plus n’a pas abouti.', code: 'paiement_siege_incomplet', url: 'https://invoice.stripe.com/i/x' });
    await server.close();
  });
});

/** Résilier le Pro ou annuler la résiliation, depuis la console (2026-10-26) : un administrateur, un booléen. */
describe('POST /tenants/:tenantId/offre/resiliation', () => {
  it('🔴 l’administrateur résilie puis annule ; la fin prévue revient, le payeur est l’utilisateur de la session', async () => {
    const { server, cap } = monter();
    const r = await poster(server, '/tenants/t1/offre/resiliation', admin, { resilier: true });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ finPrevueLe: '2026-11-12T08:00:00.000Z' });
    expect((await poster(server, '/tenants/t1/offre/resiliation', admin, { resilier: false })).json()).toEqual({ finPrevueLe: null });
    expect(cap.resiliations).toEqual([{ tenantId: 't1', resilier: true, payeur: 'u1' }, { tenantId: 't1', resilier: false, payeur: 'u1' }]);
    await server.close();
  });

  it('🔴 un agent : 403 ; un corps qui n’est pas un booléen, ou qui porte un abonnement ou une date : 400 ; rien ne part', async () => {
    const { server, cap } = monter();
    expect((await poster(server, '/tenants/t1/offre/resiliation', agent, { resilier: true })).statusCode).toBe(403);
    for (const payload of [{}, { resilier: 'oui' }, { resilier: true, abonnement: 'sub_x' }, { resilier: true, finLe: '2026-12-01' }]) {
      expect((await poster(server, '/tenants/t1/offre/resiliation', admin, payload)).statusCode).toBe(400);
    }
    expect(cap.resiliations).toEqual([]);
    await server.close();
  });

  it('le refus garde son statut et son code (sans Pro en cours : 409 aucun_pro)', async () => {
    const { server } = monter({ resiliation: async () => refus(409, 'Cet espace n’a pas de Pro en cours à résilier.', { code: 'aucun_pro' }) });
    const r = await poster(server, '/tenants/t1/offre/resiliation', admin, { resilier: true });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ code: 'aucun_pro' });
    await server.close();
  });
});

describe('GET /tenants/:tenantId/offre/factures', () => {
  const lire = (server: ReturnType<typeof buildServer>, jeton: string) =>
    server.inject({ method: 'GET', url: '/tenants/t1/offre/factures', headers: { authorization: `Bearer ${jeton}` } });

  it('🔴 l’administrateur lit les factures de SON espace ; un agent est refusé', async () => {
    const { server, cap } = monter();
    const r = await lire(server, admin);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ factures: [], plusSurStripe: false });
    expect((await lire(server, agent)).statusCode).toBe(403);
    expect(cap.factures).toEqual([{ tenantId: 't1', payeur: 'u1' }]);
    await server.close();
  });
});

describe('GET /tenants/:tenantId/offre/tarif', () => {
  it('🔴 l’administrateur lit le tarif réel de SON Pro ; un agent est refusé', async () => {
    const { server } = monter();
    const lire = (jeton: string) => server.inject({ method: 'GET', url: '/tenants/t1/offre/tarif', headers: { authorization: `Bearer ${jeton}` } });
    const r = await lire(admin);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ devise: 'eur', proHtCentimes: 3900, siegeHtCentimes: 1200, remise: true });
    expect((await lire(agent)).statusCode).toBe(403);
    await server.close();
  });
});

describe('POST /tenants/:tenantId/offre/pro/demarrer', () => {
  // Révision du Crédit WhatsApp (2026-11-04, décision 6) : un client en essai démarre sa formule Pro tout de suite.
  it('🔴 un administrateur démarre sa formule, payée par l’utilisateur de la session ; un agent, 403, rien ne part', async () => {
    const { server, cap } = monter();
    const r = await poster(server, '/tenants/t1/offre/pro/demarrer', admin);
    expect([r.statusCode, r.json()]).toEqual([200, { essaiFini: true, paye: true }]);
    expect(cap.demarrages).toEqual([{ tenantId: 't1', payeur: 'u1' }]);
    expect((await poster(server, '/tenants/t1/offre/pro/demarrer', agent)).statusCode).toBe(403);
    expect(cap.demarrages).toHaveLength(1);
    await server.close();
    // Un paiement pas encore encaissé passe tel quel : la console ne l'annonce pas comme fait (jaune 2 du lot A5).
    const enCours = monter({ demarrerPro: async () => ({ ok: true, valeur: { essaiFini: true, paye: false } }) });
    expect((await poster(enCours.server, '/tenants/t1/offre/pro/demarrer', admin)).json()).toEqual({ essaiFini: true, paye: false });
    await enCours.server.close();
  });

  it('🔴 un refus garde son statut et son code : carte refusée 402, déjà payée 409', async () => {
    for (const [statut, code] of [[402, 'paiement_refuse'], [409, 'pas_en_essai']] as const) {
      const { server } = monter({ demarrerPro: async () => refus(statut, 'refusé', { code }) });
      const r = await poster(server, '/tenants/t1/offre/pro/demarrer', admin);
      expect([r.statusCode, r.json()], code).toMatchObject([statut, { code }]);
      await server.close();
    }
  });
});

describe('POST /tenants/:tenantId/offre/packs-contacts (2026-11-24)', () => {
  it('🔴 un administrateur porte les packs d’un état de départ à la cible ; le payeur est l’utilisateur de la session', async () => {
    const { server, cap } = monter();
    const r = await poster(server, '/tenants/t1/offre/packs-contacts', admin, { depuis: 0, cible: 1 });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ packs: 1 });
    expect(cap.packs).toEqual([{ tenantId: 't1', depuis: 0, cible: 1, payeur: 'u1' }]);
    await server.close();
  });

  it('🔴 un membre non administrateur : 403 ; un saut, un prix, un corps vide : 400 ; rien n’est acheté', async () => {
    const refuse = monter();
    expect((await poster(refuse.server, '/tenants/t1/offre/packs-contacts', agent, { depuis: 0, cible: 1 })).statusCode).toBe(403);
    expect(refuse.cap.packs).toEqual([]);
    await refuse.server.close();
    // Un serveur par cas : le plafond des opérations coûteuses compterait les refus.
    for (const corps of [{}, { depuis: 0, cible: 2 }, { depuis: 1, cible: 1 }, { depuis: 0, cible: 1, prix: 'price_x' }, { depuis: 0, cible: 1001 }]) {
      const { server, cap } = monter();
      expect((await poster(server, '/tenants/t1/offre/packs-contacts', admin, corps)).statusCode, JSON.stringify(corps)).toBe(400);
      expect(cap.packs).toEqual([]);
      await server.close();
    }
  });

  it('le premier pack d’un Business (2026-11-26) : la route rend l’adresse de la page de paiement de Stripe, telle quelle', async () => {
    const { server } = monter({ packsContacts: async () => ({ ok: true, valeur: { url: 'https://checkout.stripe.com/c/1' } }) });
    const r = await poster(server, '/tenants/t1/offre/packs-contacts', admin, { depuis: 0, cible: 1 });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ url: 'https://checkout.stripe.com/c/1' });
    await server.close();
  });

  it('un refus garde son statut, sa phrase et sa cause (les contacts en trop pour un retrait)', async () => {
    const { server } = monter({
      packsContacts: async () => refus(409, 'Votre espace compte 1 500 contacts : supprimez-en d’abord 500, pour tenir dans 1 000 contacts.', { code: 'contacts_en_trop' }),
    });
    const r = await poster(server, '/tenants/t1/offre/packs-contacts', admin, { depuis: 1, cible: 0 });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ code: 'contacts_en_trop' });
    await server.close();
  });
});

describe('🔴 le journal d’audit de la page Offre (lot J2)', () => {
  it('chaque geste réussi laisse sa ligne, signée de l’administrateur, sans montant saisi ni carte', async () => {
    const { server, cap } = monter();
    for (const [url, corps] of [
      ['/tenants/t1/offre/paiement', { periodicite: 'an' }],
      ['/tenants/t1/offre/portail', {}],
      ['/tenants/t1/offre/sieges', { depuis: 1, cible: 2 }],
      ['/tenants/t1/offre/packs-contacts', { depuis: 0, cible: 1 }],
      ['/tenants/t1/offre/resiliation', { resilier: true }],
      ['/tenants/t1/offre/pro/demarrer', {}],
    ] as const) expect((await poster(server, url, admin, corps)).statusCode).toBe(200);
    const rendre = await server.inject({
      method: 'PUT', url: '/tenants/t1/offre/numero', headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' }, payload: JSON.stringify({ rendre: true }),
    });
    expect(rendre.statusCode).toBe(200);
    expect(cap.journal).toEqual([
      { tenant: 't1', userId: 'u1', action: 'offre.paiement_ouvert', detail: { periodicite: 'an', formule: 'pro' } },
      { tenant: 't1', userId: 'u1', action: 'offre.portail_ouvert', detail: {} },
      { tenant: 't1', userId: 'u1', action: 'offre.sieges', detail: { depuis: 1, sieges: 2 } },
      { tenant: 't1', userId: 'u1', action: 'offre.packs_contacts', detail: { depuis: 0, packs: 1 } },
      { tenant: 't1', userId: 'u1', action: 'offre.resiliation', detail: { resilier: true, finPrevueLe: '2026-11-12T08:00:00.000Z' } },
      { tenant: 't1', userId: 'u1', action: 'offre.pro_demarre', detail: { paye: true } },
      { tenant: 't1', userId: 'u1', action: 'offre.numero_rendu', detail: { rendre: true } },
    ]);
    await server.close();
  });

  it('un espace déjà Pro reçoit le portail : la ligne dit « portail », pas « paiement » ; le premier pack d’un Business dit la page ouverte', async () => {
    const { server, cap } = monter({
      ouvrir: async () => ({ ok: true, valeur: { url: 'https://billing.stripe.com/p/session/x', portail: true } }),
      packsContacts: async () => ({ ok: true, valeur: { url: 'https://checkout.stripe.com/c/1' } }),
    });
    await poster(server, '/tenants/t1/offre/paiement', admin, { periodicite: 'mois' });
    await poster(server, '/tenants/t1/offre/packs-contacts', admin, { depuis: 0, cible: 1 });
    expect(cap.journal.map((l) => [l.action, l.detail])).toEqual([
      ['offre.portail_ouvert', { periodicite: 'mois', formule: 'pro' }],
      ['offre.packs_contacts', { depuis: 0, cible: 1, paiementOuvert: true }],
    ]);
    await server.close();
  });

  it('un refus, ou un membre qui n’est pas administrateur : aucune ligne', async () => {
    const { server, cap } = monter({ resiliation: async () => refus(409, 'Aucun Pro en cours.', { code: 'aucun_pro' }) });
    expect((await poster(server, '/tenants/t1/offre/resiliation', admin, { resilier: true })).statusCode).toBe(409);
    expect((await poster(server, '/tenants/t1/offre/paiement', agent, { periodicite: 'mois' })).statusCode).toBe(403);
    expect(cap.journal).toEqual([]);
    await server.close();
  });
});
