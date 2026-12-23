import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import {
  RETENUE_ALERTE_CONTACT_PERDU_MS, signalerContactPerdu, type EmbeddedSignupRouteDeps,
} from '../src/http/embedded-signup';
import type { IssueTelegram } from '../src/ops/telegram';
import { metaInscriptionInerte, signupInerte } from './routes-inertes';
import { verrousEnMemoire } from './verrous';
import { capturerJournal } from './journal';

/**
 * LA FENÊTRE DE META RENDUE SANS CODE ET SANS ANNONCE, SIGNALÉE (2026-12-15, plan
 * `docs/superpowers/plans/2026-12-15-fenetre-meta-contact-perdu-signale.md`). La console dit au client de reprendre ; le
 * serveur, lui, n'en savait rien. Désormais : une trace d'audit à chaque fois, une alerte à Julien une fois par espace et
 * par demi-heure, la retenue rendue si Telegram n'a pas reçu, et rien ne lève.
 */

const T = 'aaaaaaaa-0000-4000-8000-000000000001';

interface Cap { audits: Array<{ action: string; detail: unknown }>; alertes: string[] }

function deps(issues: IssueTelegram[] = [], maintenant: () => number = Date.now) {
  const cap: Cap = { audits: [], alertes: [] };
  const d: Pick<EmbeddedSignupRouteDeps, 'audit' | 'verrous' | 'alerter'> = {
    audit: async (_t, _acteur, action, _cible, detail) => { cap.audits.push({ action, detail }); },
    verrous: verrousEnMemoire(maintenant),
    alerter: async (texte) => { cap.alertes.push(texte); return issues.shift() ?? 'recue'; },
  };
  return { d, cap };
}

const console_ = { auth: { userId: 'u1' } };
const lien = { auth: { userId: 'u1', viaLien: true as const } };

describe('signalerContactPerdu', () => {
  it('🔴 une trace d’audit à chaque signalement, une alerte par espace et par demi-heure, puis de nouveau', async () => {
    let t = 1_000_000;
    const { d, cap } = deps([], () => t);
    await signalerContactPerdu(d, T, console_);
    await signalerContactPerdu(d, T, console_);
    expect(cap.audits.map((a) => a.action)).toEqual(['numero.contact_perdu', 'numero.contact_perdu']);
    expect(cap.alertes).toHaveLength(1);
    expect(cap.alertes[0]).toContain(T);
    expect(cap.alertes[0]).toContain('dans la console');
    t += RETENUE_ALERTE_CONTACT_PERDU_MS;
    await signalerContactPerdu(d, T, console_);
    expect(cap.alertes).toHaveLength(2);
  });

  it('la retenue est par espace : un autre espace alerte aussitôt', async () => {
    const { d, cap } = deps();
    await signalerContactPerdu(d, T, console_);
    await signalerContactPerdu(d, 'bbbbbbbb-0000-4000-8000-000000000002', console_);
    expect(cap.alertes).toHaveLength(2);
  });

  it('par le lien de Claude Code : l’alerte et la trace le disent', async () => {
    const { d, cap } = deps();
    await signalerContactPerdu(d, T, lien);
    expect(cap.alertes[0]).toContain('lien de Claude Code');
    expect(cap.audits[0]?.detail).toEqual({ via: 'lien_claude_code' });
  });

  it('🔴 une alerte que Telegram n’a pas reçue rend sa retenue ; une alerte incertaine la garde', async () => {
    const nonRecue = deps(['non_recue']);
    await signalerContactPerdu(nonRecue.d, T, console_);
    await signalerContactPerdu(nonRecue.d, T, console_);
    expect(nonRecue.cap.alertes).toHaveLength(2);
    const incertaine = deps(['incertaine']);
    await signalerContactPerdu(incertaine.d, T, console_);
    await signalerContactPerdu(incertaine.d, T, console_);
    expect(incertaine.cap.alertes).toHaveLength(1);
  });

  it('🔴 ne lève jamais : une alerte qui lève est journalisée, une retenue illisible n’éteint pas l’alerte', async () => {
    const { d, cap } = deps();
    const leve: typeof d = { ...d, alerter: async () => { throw new Error('telegram en panne'); } };
    const { lignes } = await capturerJournal(() => signalerContactPerdu(leve, T, console_));
    expect(lignes.some((l) => l.msg === 'alerte_contact_perdu_impossible')).toBe(true);
    const illisible: typeof d = { ...d, verrous: { prendre: async () => { throw new Error('base'); }, relacher: async () => {} } };
    await signalerContactPerdu(illisible, T, console_);
    expect(cap.alertes).toHaveLength(1);
  });
});

describe('POST /tenants/:tenantId/embedded-signup/contact-perdu', () => {
  const SECRET = 'test-secret';
  let admin = '';
  let agent = '';
  beforeAll(async () => {
    admin = await signSession({ userId: 'u1', tenantId: T, role: 'admin' }, SECRET);
    agent = await signSession({ userId: 'u2', tenantId: T, role: 'agent' }, SECRET);
  });
  const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
  const leve = async (): Promise<never> => { throw new Error('non attendu dans ce test'); };

  function serveur() {
    const { d, cap } = deps();
    const embeddedSignup: EmbeddedSignupRouteDeps = {
      ...signupInerte,
      ...d,
      configId: 'cfg-123',
      appId: 'app-1',
      graphVersion: 'v25.0',
      meta: { ...metaInscriptionInerte, exchangeCode: leve, verifyWaba: leve, getPhone: leve, subscribeApp: leve, register: leve },
      inscriptions: { linkTenant: leve, lierCompteSansNumero: leve },
      saveCredentials: leve,
      fournisseurDeLEspace: async () => null,
      offrirCredit: leve,
      numeroDuTenant: leve,
      etatNumero: leve,
      demanderCode: leve,
      verifierCode: leve,
      enregistrerNumero: leve,
      sauverPin: leve,
      delierNumero: leve,
      relierNumero: leve,
    };
    return { server: buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, embeddedSignup }), cap };
  }

  it('🔴 un admin : 204, sans corps, la trace et l’alerte posées', async () => {
    const { server, cap } = serveur();
    const res = await server.inject({ method: 'POST', url: `/tenants/${T}/embedded-signup/contact-perdu`, headers: { authorization: `Bearer ${admin}` } });
    expect(res.statusCode).toBe(204);
    expect(cap.audits.map((a) => a.action)).toEqual(['numero.contact_perdu']);
    expect(cap.alertes).toHaveLength(1);
  });

  it('un agent : refusé par la garde de la connexion, rien d’écrit ni d’alerté', async () => {
    const { server, cap } = serveur();
    const res = await server.inject({ method: 'POST', url: `/tenants/${T}/embedded-signup/contact-perdu`, headers: { authorization: `Bearer ${agent}` } });
    expect(res.statusCode).toBe(403);
    expect(cap.audits).toEqual([]);
    expect(cap.alertes).toEqual([]);
  });
});

describe('POST /tenants/:tenantId/embedded-signup/etape (le parcours disséqué)', () => {
  const SECRET = 'test-secret';
  let admin = '';
  let agent = '';
  beforeAll(async () => {
    admin = await signSession({ userId: 'u1', tenantId: T, role: 'admin' }, SECRET);
    agent = await signSession({ userId: 'u2', tenantId: T, role: 'agent' }, SECRET);
  });
  const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
  const leve = async (): Promise<never> => { throw new Error('non attendu dans ce test'); };
  function serveur() {
    const { d, cap } = deps();
    const embeddedSignup: EmbeddedSignupRouteDeps = {
      ...signupInerte, ...d, configId: 'cfg-123', appId: 'app-1', graphVersion: 'v25.0',
      meta: { ...metaInscriptionInerte, exchangeCode: leve, verifyWaba: leve, getPhone: leve, subscribeApp: leve, register: leve },
      inscriptions: { linkTenant: leve, lierCompteSansNumero: leve },
      saveCredentials: leve, fournisseurDeLEspace: async () => null, offrirCredit: leve, numeroDuTenant: leve, etatNumero: leve,
      demanderCode: leve, verifierCode: leve, enregistrerNumero: leve, sauverPin: leve, delierNumero: leve, relierNumero: leve,
    };
    return { server: buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, embeddedSignup }), cap };
  }
  const poster = (server: ReturnType<typeof serveur>['server'], jeton: string, corps: unknown, espace = T) => server.inject({
    method: 'POST', url: `/tenants/${espace}/embedded-signup/etape`,
    headers: { authorization: `Bearer ${jeton}`, 'content-type': 'application/json' }, payload: JSON.stringify(corps),
  });

  it('🔴 un admin : 204 et la trace de l’étape, sans alerte ; une étape inconnue en 400, rien d’écrit', async () => {
    const { server, cap } = serveur();
    expect((await poster(server, admin, { etape: 'fenetre_ouverte', reprise: true, coexistence: true, parLaLigne: false })).statusCode).toBe(204);
    expect((await poster(server, admin, { etape: 'fenetre_inventee' })).statusCode).toBe(400);
    expect(cap.audits).toEqual([{ action: 'numero.fenetre_ouverte', detail: { reprise: true, coexistence: true, parLaLigne: false } }]);
    expect(cap.alertes).toEqual([]);
  });

  it('🔴 la page quittée pendant la fenêtre : une fenêtre sans retour, et l’alerte, retenue avec le contact perdu', async () => {
    const { server, cap } = serveur();
    expect((await poster(server, admin, { etape: 'fenetre_quittee' })).statusCode).toBe(204);
    expect(cap.audits).toEqual([{ action: 'numero.fenetre_quittee', detail: {} }]);
    expect(cap.alertes).toHaveLength(1);
    expect(cap.alertes[0]).toContain('Page de connexion quittée');
    expect(cap.alertes[0]).toContain(T);
    // La même retenue que le contact perdu : une alerte par espace et par demi-heure, quelle que soit la cause.
    const res = await server.inject({ method: 'POST', url: `/tenants/${T}/embedded-signup/contact-perdu`, headers: { authorization: `Bearer ${admin}` } });
    expect(res.statusCode).toBe(204);
    expect((await poster(server, admin, { etape: 'fenetre_quittee' })).statusCode).toBe(204);
    expect(cap.alertes).toHaveLength(1);
  });

  it('les autres étapes n’alertent pas, la fenêtre fermée au code QR comprise (2026-12-21, azw1y0)', async () => {
    const { server, cap } = serveur();
    for (const corps of [{ etape: 'page_ouverte' }, { etape: 'fenetre_erreur', code: '2388386' }]) {
      expect((await poster(server, admin, corps)).statusCode).toBe(204);
    }
    expect((await poster(server, admin, { etape: 'fenetre_annulee', ecran: 'WHATSAPP_BUSINESS_APP_ONBOARDING_QR_CODE' })).statusCode).toBe(204);
    expect(cap.alertes).toEqual([]);
  });

  it('🔴 un agent, ou un autre espace : refusés par la garde de la connexion, rien d’écrit', async () => {
    const { server, cap } = serveur();
    expect((await poster(server, agent, { etape: 'page_ouverte' })).statusCode).toBe(403);
    expect((await poster(server, admin, { etape: 'page_ouverte' }, 'bbbbbbbb-0000-4000-8000-000000000002')).statusCode).toBe(403);
    expect(cap.audits).toEqual([]);
  });
});
