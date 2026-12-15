import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { IntegrationCalendlyRouteDeps } from '../src/http/integration-calendly';
import { BASE, MAINTENANT, fauxCalendly, magasinEnMemoire } from './calendly-faux';
import { FENETRE_RESUME_MS, type ResumeRelances } from '../src/calendly/relances.pg';

/**
 * Les routes de Tools > Intégrations > Calendly (tâche 3 du plan `2026-12-04-integration-calendly.md`), montées par le
 * VRAI serveur : gardes, étape d'espace, rôle admin.
 */
const SECRET = 'test-secret';
let admin = '';
let agent = '';
beforeAll(async () => {
  admin = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
  agent = await signSession({ userId: 'u2', tenantId: 't1', role: 'agent' }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const en = (jeton: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` } });
const URL_T1 = '/tenants/t1/integrations/calendly';
const AUTRE_COMPTE = '0f9a1c2e-0000-4000-8000-000000000001';
/** Le résumé que rend le faux magasin des relances : la route le recopie tel quel. */
const RESUME: ResumeRelances = {
  parEtat: [{ etat: 'relancee', motif: null, nombre: 2 }, { etat: 'suspendue', motif: 'jeton_refuse', nombre: 1 }],
  aRegarder: [],
};

function monter(chiffrementPret = true, resumeEnPanne = false) {
  const cal = fauxCalendly();
  const mem = magasinEnMemoire();
  const audit: { action: string; cible: unknown; detail: unknown }[] = [];
  const resumes: { tenant: string; depuis: Date }[] = [];
  const deps: IntegrationCalendlyRouteDeps = {
    chiffrementPret,
    branchement: {
      magasin: mem.magasin,
      champs: { list: async () => [], upsert: async () => {} },
      http: cal.http,
      chiffrer: (c) => `chiffre:${c}`,
      dechiffrer: (c) => c.replace(/^chiffre:/, ''),
      baseApi: BASE,
      maintenant: () => MAINTENANT,
    },
    audit: async (_t, _acteur, action, cible, detail) => { audit.push({ action, cible, detail }); },
    relances: {
      resume: async (tenant, depuis) => {
        resumes.push({ tenant, depuis });
        if (resumeEnPanne) throw new Error('base lente');
        return RESUME;
      },
    },
  };
  const app = buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, integrationCalendly: deps });
  return { app, audit, cal, mem, resumes };
}

describe('Tools > Intégrations > Calendly', () => {
  it('🔴 réservé aux admins, lecture comprise', async () => {
    const { app } = monter();
    expect((await app.inject({ method: 'GET', url: URL_T1, ...en(agent) })).statusCode).toBe(403);
    const r = await app.inject({ method: 'GET', url: URL_T1, ...en(admin) });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ disponible: true, comptes: [], relances: RESUME });
  });

  it('le résumé des relances est celui de l’espace de la session, sur sept jours, et un geste le rend aussi', async () => {
    const { app, resumes } = monter();
    await app.inject({ method: 'GET', url: URL_T1, ...en(admin) });
    expect(resumes).toEqual([{ tenant: 't1', depuis: new Date(MAINTENANT.getTime() - FENETRE_RESUME_MS) }]);
    const branche = await app.inject({ method: 'POST', url: URL_T1, ...en(admin), payload: { jeton: 'jeton' } });
    expect(branche.statusCode).toBe(200);
    expect(branche.json().relances).toEqual(RESUME);
    // Relire et débrancher répondent par le même `repondre` : le faux magasin ne fabrique pas d'identifiant au format
    // que leurs routes exigent (`c1`, gardé par `calendly-branchement.test.ts`), le branchement les représente.
  });

  it('🔴 un résumé illisible ne fait tomber ni la carte, ni un branchement réussi : la réponse dit seulement « rien »', async () => {
    const { app, audit } = monter(true, true);
    const lu = await app.inject({ method: 'GET', url: URL_T1, ...en(admin) });
    expect(lu.statusCode).toBe(200);
    expect(lu.json()).toEqual({ disponible: true, comptes: [], relances: null });
    const branche = await app.inject({ method: 'POST', url: URL_T1, ...en(admin), payload: { jeton: 'jeton' } });
    expect(branche.statusCode).toBe(200);
    expect(branche.json().comptes).toHaveLength(1);
    expect(branche.json().relances).toBeNull();
    expect(audit.map((a) => a.action)).toEqual(['integration.modifiee']);
  });

  it('🔴 brancher : le compte apparaît, le jeton ne revient jamais, l’audit ne le porte pas', async () => {
    const { app, audit } = monter();
    const r = await app.inject({ method: 'POST', url: URL_T1, ...en(admin), payload: { jeton: 'jeton-tres-secret' } });
    expect(r.statusCode).toBe(200);
    expect(r.json().comptes.map((c: { portee: string }) => c.portee)).toEqual(['organization']);
    expect(r.body).not.toContain('jeton-tres-secret');
    const lu = await app.inject({ method: 'GET', url: URL_T1, ...en(admin) });
    expect(lu.body).not.toContain('jeton-tres-secret');
    expect(audit).toEqual([{ action: 'integration.modifiee', cible: { kind: 'integration', id: 'calendly' }, detail: { quoi: 'compte_branche' } }]);
    expect(JSON.stringify(audit)).not.toContain('jeton-tres-secret');
  });

  it('un corps sans jeton, ou avec une clé de trop : 400 ; sans chiffrement : 503, et Calendly n’est pas appelé', async () => {
    const a = monter();
    expect((await a.app.inject({ method: 'POST', url: URL_T1, ...en(admin), payload: {} })).statusCode).toBe(400);
    expect((await a.app.inject({ method: 'POST', url: URL_T1, ...en(admin), payload: { jeton: 'x', autre: 1 } })).statusCode).toBe(400);
    const b = monter(false);
    const r = await b.app.inject({ method: 'POST', url: URL_T1, ...en(admin), payload: { jeton: 'x' } });
    expect(r.statusCode).toBe(503);
    expect(b.cal.appels).toHaveLength(0);
  });

  it('débrancher ou relire un compte d’ailleurs, ou un identifiant mal formé : 404', async () => {
    const { app } = monter();
    expect((await app.inject({ method: 'DELETE', url: `${URL_T1}/pas-un-uuid`, ...en(admin) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `${URL_T1}/${AUTRE_COMPTE}`, ...en(admin) })).statusCode).toBe(404);
    const relire = await app.inject({ method: 'POST', url: `${URL_T1}/${AUTRE_COMPTE}/rattrapage`, ...en(admin), payload: { depuis: '2026-11-01' } });
    expect(relire.statusCode).toBe(404);
  });
});
