import { describe, it, expect, beforeAll } from 'vitest';
import { remplacementInerte, sansPortailHubspot } from './hubspot';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { SettingsRouteDeps } from '../src/http/settings';
import type { AuditSink } from '../src/audit/journal';
import type { Offre } from '../src/offres/offres';
import { reglagesDepInertes, reglagesInertes } from './routes-inertes';
import { joursInactifsMax } from '../src/crm/contacts-inactifs';

/**
 * « EFFACER LES CONTACTS SANS MESSAGE DEPUIS X JOURS » DANS PARAMÈTRES (décision de Julien du 2026-12-07) : un
 * administrateur règle X en Business et en Entreprise, de 1 à la conservation des conversations de l'espace ; ailleurs le
 * réglage est refusé, et l'éteindre passe toujours. `?jours=N` annonce combien de contacts partiraient. Un changement entre
 * au journal de l'espace.
 */
const SECRET = 'test-secret';
const tok = { admin: '', manager: '' };
beforeAll(async () => {
  tok.admin = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
  tok.manager = await signSession({ userId: 'u2', tenantId: 't1', role: 'manager' }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const h = (t: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` } });
const URL = '/tenants/t1/settings/contacts-inactifs';

function app(offre: Offre, o: { initial?: number | null; conservation?: number } = {}) {
  let courant = o.initial ?? null;
  const ecrits: Array<number | null> = [];
  const comptes: Array<{ tenant: string; jours: number }> = [];
  const audits: Array<{ action: string; detail: Record<string, unknown> | undefined }> = [];
  const audit: AuditSink = async (_t, _a, action, _c, detail) => { audits.push({ action, detail }); };
  const settings: SettingsRouteDeps = {
    ...reglagesInertes,
    audit,
    hubspotPortalConnecte: sansPortailHubspot,
    reglages: {
      ...reglagesDepInertes,
      get: async () => { throw new Error('get : hors de ce test'); },
      setMbaEnabled: async () => {}, setHubspotListsEnabled: async () => {}, setControlHandbackSeconds: async () => {},
      setTimezone: async () => {}, setBusinessHours: async () => {},
    },
    choixHubspot: async () => ({ analyse: true, passage: true, injoignable: true, reponse: false, modeles: false, workflows: false, automations: false, stop: true, valideLe: null }),
    remplacement: { ...remplacementInerte, offreDe: async () => offre },
    inactifs: {
      lire: async () => courant,
      ecrire: async (_t, jours) => { ecrits.push(jours); courant = jours; },
      conservation: async () => o.conservation ?? 90,
      compter: async (tenant, jours) => { comptes.push({ tenant, jours }); return 42; },
    },
  };
  return { ecrits, comptes, audits, srv: buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, settings }) };
}

describe('la règle des contacts sans message dans Paramètres', () => {
  it('🔴 un Business la règle : écrite, au journal avec la valeur d’avant ; la lecture dit qu’elle est possible et sa borne', async () => {
    const { srv, ecrits, audits } = app('business');
    expect((await srv.inject({ method: 'GET', url: URL, ...h(tok.admin) })).json()).toEqual({ jours: null, possible: true, max: 90 });
    const r = await srv.inject({ method: 'PATCH', url: URL, ...h(tok.admin), payload: { jours: 30 } });
    expect([r.statusCode, r.json()]).toEqual([200, { jours: 30 }]);
    expect(ecrits).toEqual([30]);
    expect(audits).toEqual([{ action: 'settings.contacts_inactifs', detail: { jours: 30, joursAvant: null } }]);
    // La même valeur une seconde fois : rien de plus au journal.
    await srv.inject({ method: 'PATCH', url: URL, ...h(tok.admin), payload: { jours: 30 } });
    expect(audits).toHaveLength(1);
    // L'éteindre : `null`, au journal.
    expect((await srv.inject({ method: 'PATCH', url: URL, ...h(tok.admin), payload: { jours: null } })).statusCode).toBe(200);
    expect(audits.at(-1)).toEqual({ action: 'settings.contacts_inactifs', detail: { jours: null, joursAvant: 30 } });
    await srv.close();
  });

  it('🔴 X va de 1 à la conservation de l’espace : 0 et 91 refusés (400, rien d’écrit), 1 et 90 acceptés', async () => {
    const { srv, ecrits } = app('entreprise');
    for (const jours of [0, 91, -3]) {
      const r = await srv.inject({ method: 'PATCH', url: URL, ...h(tok.admin), payload: { jours } });
      expect([r.statusCode, r.json<{ code: string; max: number }>()]).toMatchObject([400, { code: 'jours_hors_bornes', max: 90 }]);
    }
    expect(ecrits).toEqual([]);
    expect((await srv.inject({ method: 'PATCH', url: URL, ...h(tok.admin), payload: { jours: 1 } })).statusCode).toBe(200);
    expect((await srv.inject({ method: 'PATCH', url: URL, ...h(tok.admin), payload: { jours: 90 } })).statusCode).toBe(200);
    expect(ecrits).toEqual([1, 90]);
    await srv.close();
  });

  it('une conservation « jamais » (0) borne X à 3 650 jours ; une conservation posée dans /ops, à elle', async () => {
    expect(joursInactifsMax(0)).toBe(3650);
    expect(joursInactifsMax(365)).toBe(365);
    expect(joursInactifsMax(9999)).toBe(3650);
    const { srv } = app('entreprise', { conservation: 0 });
    expect((await srv.inject({ method: 'GET', url: URL, ...h(tok.admin) })).json()).toMatchObject({ max: 3650 });
    expect((await srv.inject({ method: 'PATCH', url: URL, ...h(tok.admin), payload: { jours: 3650 } })).statusCode).toBe(200);
    await srv.close();
  });

  it('🔴 `?jours=N` annonce combien de contacts partiraient, sans rien écrire ; un N hors bornes : 400', async () => {
    const { srv, ecrits, comptes } = app('business');
    const r = await srv.inject({ method: 'GET', url: `${URL}?jours=7`, ...h(tok.admin) });
    expect([r.statusCode, r.json()]).toEqual([200, { jours: null, possible: true, max: 90, aEffacer: 42 }]);
    expect(comptes).toEqual([{ tenant: 't1', jours: 7 }]);
    for (const q of ['0', '91', 'abc', '7.5', '']) {
      expect((await srv.inject({ method: 'GET', url: `${URL}?jours=${q}`, ...h(tok.admin) })).statusCode).toBe(400);
    }
    expect(comptes).toHaveLength(1);
    expect(ecrits).toEqual([]);
    await srv.close();
  });

  it('🔴 un Pro ou une Free ne la règlent pas (409, rien d’écrit) ; l’éteindre passe toujours (un espace redescendu)', async () => {
    for (const offre of ['pro', 'base'] as const) {
      const { srv, ecrits } = app(offre, { initial: 30 });
      expect((await srv.inject({ method: 'GET', url: URL, ...h(tok.admin) })).json()).toMatchObject({ jours: 30, possible: false });
      const r = await srv.inject({ method: 'PATCH', url: URL, ...h(tok.admin), payload: { jours: 10 } });
      expect([r.statusCode, r.json<{ code: string }>().code]).toEqual([409, 'offre_business_requise']);
      expect(ecrits).toEqual([]);
      expect((await srv.inject({ method: 'PATCH', url: URL, ...h(tok.admin), payload: { jours: null } })).statusCode).toBe(200);
      expect(ecrits).toEqual([null]);
      await srv.close();
    }
  });

  it('🔴 un manager ne la lit ni ne la règle (403) ; un corps qui n’est pas un entier ou null : 400', async () => {
    const { srv, ecrits } = app('business');
    expect((await srv.inject({ method: 'PATCH', url: URL, ...h(tok.manager), payload: { jours: 30 } })).statusCode).toBe(403);
    expect((await srv.inject({ method: 'GET', url: URL, ...h(tok.manager) })).statusCode).toBe(403);
    for (const payload of [{ jours: '30' }, { jours: 2.5 }, {}, { jours: true }]) {
      expect((await srv.inject({ method: 'PATCH', url: URL, ...h(tok.admin), payload })).statusCode).toBe(400);
    }
    expect(ecrits).toEqual([]);
    await srv.close();
  });
});
