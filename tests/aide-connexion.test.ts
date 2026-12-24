import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { espaceAideDe } from '../src/application/aide-connexion';
import type { EmbeddedSignupRouteDeps } from '../src/http/embedded-signup';
import { buildServer } from '../src/server';
import { signSession } from '../src/auth/token';
import type { EmailIdentity, UserAuthStore } from '../src/auth/store';
import { FakeQueue } from './fake-queue';
import { metaInscriptionInerte, signupInerte } from './routes-inertes';

/**
 * L'AIDE WHATSAPP À LA CONNEXION, depuis qu'elle n'écrit plus en premier (Julien, 2026-12-24) : la page montre notre numéro, la
 * personne nous écrit. Ce que la base garde d'avant : `tests/integration/aide-connexion.integration.test.ts`, en CI. Le numéro
 * lui-même (`numeroMontre`) : `tests/application-aide-reponse.test.ts`.
 */
const T = 'aaaaaaaa-0000-4000-8000-000000000001';

describe('GET /tenants/:tenantId/embedded-signup/config : notre numéro', () => {
  const SECRET = 'a'.repeat(32);
  let jeton = '';
  beforeAll(async () => { jeton = await signSession({ userId: 'u1', tenantId: T, role: 'admin' }, SECRET); });
  const leve = async (): Promise<never> => { throw new Error('non attendu dans ce test'); };
  function serveur(numeroAide: EmbeddedSignupRouteDeps['numeroAide'], configId = 'cfg-123') {
    const users: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
    const embeddedSignup: EmbeddedSignupRouteDeps = {
      ...signupInerte, configId, appId: 'app-1', graphVersion: 'v25.0',
      verrous: { prendre: leve, relacher: async () => {} },
      meta: { ...metaInscriptionInerte, exchangeCode: leve, verifyWaba: leve, getPhone: leve, subscribeApp: leve, register: leve },
      inscriptions: { linkTenant: leve, lierCompteSansNumero: leve },
      saveCredentials: leve, fournisseurDeLEspace: async () => null, offrirCredit: leve, numeroDuTenant: leve, etatNumero: leve,
      demanderCode: leve, verifierCode: leve, enregistrerNumero: leve, sauverPin: leve, delierNumero: leve, relierNumero: leve,
      numeroAide,
    };
    const server = buildServer({ queue: new FakeQueue(), auth: { users, secret: SECRET }, embeddedSignup });
    const appeler = (method: 'GET' | 'POST', chemin: string, corps?: object) => server.inject({
      method, url: `/tenants/${T}/embedded-signup/${chemin}`, headers: { authorization: `Bearer ${jeton}` }, ...(corps ? { payload: corps } : {}),
    });
    return { config: async () => (await appeler('GET', 'config')).json() as Record<string, unknown>, appeler };
  }

  it('🔴 la page le reçoit, pour SON espace ; sans numéro relié, rien', async () => {
    const lus: string[] = [];
    const s = serveur(async (t) => { lus.push(t); return '+33 6 12 34 56 78'; });
    expect(await s.config()).toMatchObject({ enabled: true, numeroAide: '+33 6 12 34 56 78' });
    expect(lus).toEqual([T]);
    expect((await serveur(async () => null).config()).numeroAide).toBeNull();
  });

  it('🔴 illisible, la connexion se passe de lui ; fenêtre non configurée, il ne se lit même pas', async () => {
    expect(await serveur(async () => { throw new Error('base indisponible'); }).config()).toMatchObject({ enabled: true, numeroAide: null });
    expect(await serveur(leve, '').config()).toMatchObject({ enabled: false, numeroAide: null });
  });

  it('🔴 plus aucune route ne prend le numéro du client', async () => {
    expect((await serveur(async () => null).appeler('POST', 'aide', { numero: '+33612345678', langue: 'fr' })).statusCode).toBe(404);
  });
});

describe('le câblage', () => {
  const lire = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  it('🔴 rien n’écrit plus en premier : le worker n’appelle pas la porte, et l’aide n’est plus une origine qu’on demande', () => {
    expect(lire('worker.ts')).not.toContain('enfilerPremierMessage(');
    for (const f of ['worker.ts', 'index.ts', 'application/aide-reponse.ts', 'application/aide-connexion.ts']) expect(lire(f), f).not.toMatch(/(origine|mode): 'aide_connexion'/);
  });

  it('l’assistant passe la main : Julien est prévenu sur Telegram, pour ce seul espace ; ses fiches viennent du même magasin partout', () => {
    expect(lire('worker.ts')).toContain('if (bascule && t === espaceAide) alert(');
    // La recherche de l'agent passe par le même magasin en production et au bac à sable (`src/aide/pour-l-agent.ts`).
    expect(lire('worker.ts')).toContain('connaissance: connaissanceDesAgents,');
    expect(lire('index.ts')).toContain('connaissance: connaissanceDesAgents,');
  });

  it('🔴 le panneau d’aide, la page de connexion et l’e-mail d’aide lisent le même numéro', () => {
    expect(lire('worker.ts')).toMatch(/numeroAssistant: \(t\) => numeroMontre\(\{ espaceAide, .*comptes: comptesApplication \}, t\),/);
    expect(lire('index.ts')).toContain('numeroWhatsApp: numeroAide,');
    expect(lire('index.ts').match(/numeroMontre\(/g)).toHaveLength(1);
  });

  it('un espace d’aide vide ou mal formé éteint tout', () => {
    expect([espaceAideDe(''), espaceAideDe('pas-un-uuid'), espaceAideDe(T)]).toEqual([null, null, T]);
  });
});
