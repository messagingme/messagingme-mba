import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { WooRouteDeps } from '../src/http/woocommerce';
import type { AccesWoo, AttestationWoo, VueBoutiqueWoo } from '../src/woocommerce/store.pg';

/**
 * Tools > Intégrations > WooCommerce (plan 2026-12-05, lot 1, tâche 5) : réservé aux admins, l'espace de la session,
 * aucune clé dans une réponse ni dans le journal.
 */
const SECRET = 'test-secret';
let admin = '';
let agent = '';
let autreEspace = '';
beforeAll(async () => {
  admin = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
  agent = await signSession({ userId: 'u2', tenantId: 't1', role: 'agent' }, SECRET);
  autreEspace = await signSession({ userId: 'u3', tenantId: 't2', role: 'admin' }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const en = (jeton: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` } });
const URL_T1 = '/tenants/t1/integrations/woocommerce';

const VUE: VueBoutiqueWoo = {
  adresse: 'https://boutique.exemple.fr', nom: 'Boutique', devise: 'EUR', email: 'contact@boutique.exemple.fr', etat: 'connectee',
  motifCoupure: null, coupeeLe: null, brancheeLe: '2026-12-05T09:00:00.000Z', origine: 'console', webhooks: [11, 12], avisEnvoyeLe: null,
  commandesDepuis: '2026-12-05T09:00:00.000Z',
};
const ACCES: AccesWoo = {
  adresse: VUE.adresse, cles: { cle: 'ck_tres_secret', secret: 'cs_tres_secret' }, secretWebhooks: 'secret-webhooks', reception: 'r'.repeat(32),
  webhooks: [11, 12], etat: 'connectee',
};

function monter() {
  const audit: { action: string; detail: unknown }[] = [];
  const espaces: string[] = [];
  let attestation: AttestationWoo | null = null;
  const deps: WooRouteDeps = {
    gestion: {
      store: {
        lire: async (t) => { espaces.push(t); return VUE; },
        tenueAilleurs: async () => false,
        nomEspace: async () => 'Démo',
        ouvrirAutorisation: async () => {},
        autorisation: async () => null,
        acces: async () => ACCES,
        couper: async () => true,
        attester: async (_t, a) => { attestation = { coche: a.coche, texte: a.texte, email: null, le: '2026-12-05T10:00:00.000Z', adresse: a.adresse }; },
        attestation: async () => attestation,
      },
      shopifyPresente: async () => false,
      sonder: async (adresse) => ({ ok: true, adresse, nom: 'Boutique' }),
      supprimerWebhook: async () => ({ ok: true }),
      chiffrementPret: true,
      baseApi: 'https://api.messagingme.app',
      baseConsole: 'https://console.messagingme.app',
    },
    audit: async (_t, _acteur, action, _cible, detail) => { audit.push({ action, detail }); },
  };
  const app = buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, woocommerce: deps });
  return { app, audit, espaces };
}

describe('Tools > Intégrations > WooCommerce', () => {
  it('🔴 réservé aux admins de l’espace, lecture comprise ; aucune clé dans l’état', async () => {
    const { app, espaces } = monter();
    expect((await app.inject({ method: 'GET', url: URL_T1, ...en(agent) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: URL_T1, ...en(autreEspace) })).statusCode).toBe(403);
    const r = await app.inject({ method: 'GET', url: URL_T1, ...en(admin) });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ branchable: true, boutique: { adresse: VUE.adresse, webhooksOk: true }, demande: null, attestation: null });
    expect(r.body).not.toMatch(/ck_tres_secret|cs_tres_secret|secret-webhooks/);
    expect(espaces).toEqual(['t1']);
  });

  it('🔴 demander : le lien de l’écran « Approuver », la porte console, et le journal sans rien de secret', async () => {
    const { app, audit } = monter();
    const r = await app.inject({ method: 'POST', url: URL_T1, ...en(admin), payload: { adresse: 'boutique.exemple.fr' } });
    expect(r.statusCode).toBe(200);
    const lien = new URL(r.json().lien);
    expect(lien.pathname).toBe('/wc-auth/v1/authorize');
    expect(lien.searchParams.get('return_url')).toBe('https://console.messagingme.app/integrations#integration-woocommerce');
    expect(audit).toEqual([{ action: 'integration.modifiee', detail: { quoi: 'branchement_demande' } }]);
    expect(JSON.stringify(audit)).not.toContain(lien.searchParams.get('user_id'));
  });

  it('un corps sans adresse, ou avec une clé de trop : 400 ; une adresse interne : 400', async () => {
    const { app } = monter();
    expect((await app.inject({ method: 'POST', url: URL_T1, ...en(admin), payload: {} })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: URL_T1, ...en(admin), payload: { adresse: 'boutique.exemple.fr', x: 1 } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: URL_T1, ...en(admin), payload: { adresse: 'https://10.0.0.1' } })).statusCode).toBe(400);
  });

  it('débrancher et attester : journalisés, sans clé', async () => {
    const { app, audit } = monter();
    const d = await app.inject({ method: 'DELETE', url: URL_T1, ...en(admin) });
    expect(d.statusCode).toBe(200);
    expect(d.json()).toEqual({ dejaCoupee: false, cleARevoquer: 'Messaging Me, espace « Démo »' });
    const a = await app.inject({ method: 'POST', url: `${URL_T1}/attestation`, ...en(admin), payload: { coche: true } });
    expect(a.statusCode).toBe(200);
    expect(a.json()).toMatchObject({ coche: true, adresse: VUE.adresse });
    expect((await app.inject({ method: 'POST', url: `${URL_T1}/attestation`, ...en(admin), payload: { coche: 'oui' } })).statusCode).toBe(400);
    expect(audit.map((x) => x.action)).toEqual(['integration.debranchee', 'integration.modifiee']);
    expect(JSON.stringify(audit)).not.toMatch(/ck_tres_secret|cs_tres_secret/);
  });
});
