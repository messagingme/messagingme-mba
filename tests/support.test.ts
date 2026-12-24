import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import { creerEnvoisResend, ResendClient } from '../src/support/resend';
import type { FetchLike } from '../src/support/resend';
import type { CompteursResend, RefusResend, VeilleResend } from '../src/support/resend-veille';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { SupportRouteDeps } from '../src/http/support';
import { supportInerte } from './routes-inertes';

const SECRET = 'test-secret';
let token = '';
beforeAll(async () => {
  token = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const h = (t: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` } });

function app(over: Partial<SupportRouteDeps> = {}) {
  const deps: SupportRouteDeps = {
    ...supportInerte,
    enabled: true,
    sendSupport: async () => {},
    ...over,
  };
  return buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, support: deps });
}

describe('ResendClient.send', () => {
  function makeFetch(res: { ok: boolean; status: number; json: unknown }) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fn: FetchLike = async (url, init) => {
      calls.push({ url, init });
      return { ok: res.ok, status: res.status, json: async () => res.json } as Response;
    };
    return { fn, calls };
  }

  it('POST /emails : to en tableau + reply_to', async () => {
    const { fn, calls } = makeFetch({ ok: true, status: 200, json: { id: 'em1' } });
    const client = new ResendClient('key', fn);
    const r = await client.send({ from: 'a@x.fr', to: 'b@y.fr', subject: 'Hi', text: 'body', replyTo: 'reply@z.fr' });
    expect(r).toEqual({ id: 'em1' });
    expect(calls[0]!.url).toContain('/emails');
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body.to).toEqual(['b@y.fr']);
    expect(body.reply_to).toBe('reply@z.fr');
  });

  it('HTTP non-ok -> ResendError', async () => {
    const { fn } = makeFetch({ ok: false, status: 403, json: { message: 'domaine non vérifié' } });
    const client = new ResendClient('key', fn);
    await expect(client.send({ from: 'a@x.fr', to: 'b@y.fr', subject: 'Hi', text: 'body' })).rejects.toMatchObject({ name: 'ResendError', status: 403 });
  });

  it('inclut `html` dans le body POST quand fourni', async () => {
    const { fn, calls } = makeFetch({ ok: true, status: 200, json: { id: 'em2' } });
    const client = new ResendClient('key', fn);
    await client.send({ from: 'a@x.fr', to: 'b@y.fr', subject: 'Hi', text: 'body', html: '<h1>Coucou</h1>' });
    const body = JSON.parse(calls[0]!.init.body as string);
    expect(body.html).toBe('<h1>Coucou</h1>');
    expect(body.text).toBe('body');
  });

  it('omet `html` quand non fourni', async () => {
    const { fn, calls } = makeFetch({ ok: true, status: 200, json: { id: 'em3' } });
    const client = new ResendClient('key', fn);
    await client.send({ from: 'a@x.fr', to: 'b@y.fr', subject: 'Hi', text: 'body' });
    const body = JSON.parse(calls[0]!.init.body as string);
    expect('html' in body).toBe(false);
  });
});

describe('porte de sortie Resend', () => {
  class FauxHttp {
    readonly appels: Array<{ url: string; init: RequestInit }> = [];

    async appeler(url: string, init: RequestInit): Promise<Response> {
      this.appels.push({ url, init });
      return { ok: true, status: 200, json: async () => ({ id: `em${this.appels.length}` }) } as Response;
    }
  }

  it('partage clé et délai, tout en conservant les deux identités d’expéditeur', async () => {
    const http = new FauxHttp();
    const resend = creerEnvoisResend('cle-secrete', 'support@messagingme.app', (url, init) => http.appeler(url, init));

    // Les propriétés sont volontairement des fermetures détachables : aucun `this` de ResendClient ne peut être perdu.
    const envoyerProduit = resend.produit;
    const envoyerSupport = resend.support;
    await envoyerProduit({
      to: 'client@example.com', subject: 'Produit', text: 'Corps',
      headers: { 'List-Unsubscribe': '<https://example.com/non>' },
      tags: [{ name: 'modele', value: 'bienvenue' }],
      cleIdempotence: 'emails-produit/1',
    });
    await envoyerSupport({ to: 'equipe@example.com', subject: 'Support', text: 'Besoin', replyTo: 'client@example.com' });

    expect(http.appels).toHaveLength(2);
    const [produit, support] = http.appels.map((appel) => ({
      corps: JSON.parse(appel.init.body as string) as Record<string, unknown>,
      headers: appel.init.headers as Record<string, string>,
      signal: appel.init.signal,
    }));
    expect(produit?.corps).toMatchObject({
      from: 'Messaging Me <support@messagingme.app>',
      headers: { 'List-Unsubscribe': '<https://example.com/non>' },
      tags: [{ name: 'modele', value: 'bienvenue' }],
    });
    expect(produit?.headers).toMatchObject({ authorization: 'Bearer cle-secrete', 'idempotency-key': 'emails-produit/1' });
    expect(support?.corps).toMatchObject({ from: 'support@messagingme.app', reply_to: 'client@example.com' });
    expect(produit?.signal).toBeInstanceOf(AbortSignal);
    expect(support?.signal).toBeInstanceOf(AbortSignal);
  });

  it('impose ses expéditeurs même face à une propriété runtime étrangère au contrat', async () => {
    const http = new FauxHttp();
    const resend = creerEnvoisResend('cle-secrete', 'support@messagingme.app', (url, init) => http.appeler(url, init));
    const messageInjecte = { to: 'client@example.com', subject: 'Sujet', text: 'Corps', from: 'intrus@example.com' };

    await resend.produit(messageInjecte);
    await resend.support(messageInjecte);

    const expediteurs = http.appels.map((appel) => (JSON.parse(appel.init.body as string) as { from: string }).from);
    expect(expediteurs).toEqual(['Messaging Me <support@messagingme.app>', 'support@messagingme.app']);
  });

  it('interdit un second client Resend dans le code de production', () => {
    const racine = fileURLToPath(new URL('../src', import.meta.url));
    const fichiers = (dossier: string): string[] => readdirSync(dossier, { withFileTypes: true }).flatMap((entree) => {
      const chemin = join(dossier, entree.name);
      return entree.isDirectory() ? fichiers(chemin) : chemin.endsWith('.ts') ? [chemin] : [];
    });
    const horsModule = fichiers(racine)
      .filter((chemin) => !chemin.endsWith(join('support', 'resend.ts')))
      .filter((chemin) => /\bResendClient\b|api\.resend\.com/.test(readFileSync(chemin, 'utf8')))
      .map((chemin) => relative(racine, chemin));
    expect(horsModule).toEqual([]);
  });
});

describe('la veille de la porte de sortie (2026-12-15)', () => {
  /** Une veille qui note ce qu'on lui passe, comme un vrai objet : ses méthodes lisent `this`. */
  class VeilleNotee implements VeilleResend {
    readonly envois: CompteursResend[] = [];
    readonly refus: RefusResend[] = [];
    apresEnvoi(c: CompteursResend): void { this.envois.push(c); }
    apresRefus(r: RefusResend): void { this.refus.push(r); }
  }
  const reponse = (status: number, json: unknown, entetes: Record<string, string> = {}): Response =>
    ({ ok: status >= 200 && status < 300, status, json: async () => json, headers: new Headers(entetes) }) as Response;
  const message = { from: 'a@x.fr', to: 'b@y.fr', subject: 'Sujet', text: 'Corps' };

  it('un envoi réussi passe les compteurs de Resend à la veille', async () => {
    const veille = new VeilleNotee();
    const client = new ResendClient('key', async () => reponse(200, { id: 'em1' }, { 'x-resend-daily-quota': '12', 'x-resend-monthly-quota': '345' }), undefined, veille);
    await expect(client.send(message)).resolves.toEqual({ id: 'em1' });
    expect(veille.envois).toEqual([{ jour: 12, mois: 345 }]);
    expect(veille.refus).toEqual([]);
  });

  it('🔴 un refus passe son statut et le `name` de Resend, et l’appelant reçoit la même erreur qu’avant', async () => {
    const veille = new VeilleNotee();
    const client = new ResendClient('key', async () => reponse(429, { statusCode: 429, name: 'daily_quota_exceeded', message: 'You have exceeded your daily email sending quota.' }, { 'x-resend-daily-quota': '100' }), undefined, veille);
    await expect(client.send(message)).rejects.toMatchObject({ name: 'ResendError', status: 429, message: 'You have exceeded your daily email sending quota.' });
    expect(veille.refus).toEqual([{ statut: 429, nom: 'daily_quota_exceeded', message: 'You have exceeded your daily email sending quota.', compteurs: { jour: 100, mois: null } }]);
    expect(veille.envois).toEqual([]);
  });

  it('une panne réseau passe en statut 0, et l’erreur remonte telle quelle', async () => {
    const veille = new VeilleNotee();
    const panne = new TypeError('fetch failed');
    const client = new ResendClient('key', async () => { throw panne; }, undefined, veille);
    await expect(client.send(message)).rejects.toBe(panne);
    expect(veille.refus).toEqual([{ statut: 0, nom: null, message: 'fetch failed', compteurs: { jour: null, mois: null } }]);
  });

  it('une réponse sans en-têtes est servie, ses compteurs à null', async () => {
    const veille = new VeilleNotee();
    const client = new ResendClient('key', async () => ({ ok: true, status: 200, json: async () => ({ id: 'em2' }) }) as Response, undefined, veille);
    await expect(client.send(message)).resolves.toEqual({ id: 'em2' });
    expect(veille.envois).toEqual([{ jour: null, mois: null }]);
  });

  it('🔴 une veille qui lève ne fait jamais échouer un envoi', async () => {
    const casse: VeilleResend = { apresEnvoi: () => { throw new Error('veille cassée'); }, apresRefus: () => { throw new Error('veille cassée'); } };
    const ok = new ResendClient('key', async () => reponse(200, { id: 'em3' }), undefined, casse);
    await expect(ok.send(message)).resolves.toEqual({ id: 'em3' });
    const refuse = new ResendClient('key', async () => reponse(403, { name: 'validation_error', message: 'domaine non vérifié' }), undefined, casse);
    await expect(refuse.send(message)).rejects.toMatchObject({ name: 'ResendError', status: 403 });
  });

  it('creerEnvoisResend passe la veille qu’on lui donne aux deux expéditeurs', async () => {
    const veille = new VeilleNotee();
    const resend = creerEnvoisResend('cle', 'support@messagingme.app', async () => reponse(200, { id: 'em' }, { 'x-resend-monthly-quota': '7' }), veille);
    await resend.produit({ to: 'c@x.fr', subject: 'S', text: 'T' });
    await resend.support({ to: 'e@x.fr', subject: 'S', text: 'T' });
    expect(veille.envois).toEqual([{ jour: null, mois: 7 }, { jour: null, mois: 7 }]);
  });
});

describe('routes support', () => {
  it('🔴 spec Business : la demande d’un espace Business, ou d’une agence au support prioritaire, part marquée ; ailleurs, ou si l’offre est illisible, telle quelle', async () => {
    const captures: Array<{ subject: string }> = [];
    for (const [prioritaire, attendu] of [[async () => 'Business', '[Prioritaire, Business] Bug'], [async () => 'Agence', '[Prioritaire, Agence] Bug'], [async () => null, 'Bug'],
      [async () => { throw new Error('offre illisible'); }, 'Bug']] as Array<[SupportRouteDeps['prioritaire'], string]>) {
      const a = app({ sendSupport: async (i) => { captures.push(i); }, prioritaire });
      const res = await a.inject({ method: 'POST', url: '/tenants/t1/support', ...h(token), payload: { subject: 'Bug', message: 'ça casse' } });
      expect(res.statusCode).toBe(200);
      expect(captures.at(-1)!.subject).toBe(attendu);
      await a.close();
    }
  });

  it('POST valide -> 200, reply-to résolu EN BASE depuis le compte authentifié', async () => {
    let captured: unknown = null;
    const a = app({
      sendSupport: async (i) => { captured = i; },
      getUserEmail: async (id) => (id === 'u1' ? 'julien@x.fr' : null),
    });
    const res = await a.inject({ method: 'POST', url: '/tenants/t1/support', ...h(token), payload: { subject: 'Bug', message: 'ça casse' } });
    expect(res.statusCode).toBe(200);
    expect(captured).toMatchObject({ tenantId: 't1', userId: 'u1', email: 'julien@x.fr', subject: 'Bug', message: 'ça casse' });
    await a.close();
  });

  it('un email GLISSÉ DANS LE CORPS est ignoré : le reply-to reste celui du compte', async () => {
    // C'est l'invariant du durcissement : avant, n'importe quel compte authentifié pouvait faire répondre
    // l'équipe à l'adresse de son choix, en la posant simplement dans le corps de la requête.
    let captured: { email?: string | null } = {};
    const a = app({
      sendSupport: async (i) => { captured = i; },
      getUserEmail: async () => 'vrai@compte.fr',
    });
    const res = await a.inject({
      method: 'POST', url: '/tenants/t1/support', ...h(token),
      payload: { subject: 'X', message: 'Y', email: 'attaquant@ailleurs.fr' },
    });
    expect(res.statusCode).toBe(200);
    expect(captured.email).toBe('vrai@compte.fr');
    await a.close();
  });

  it('lookup d’email en panne -> envoi quand même, sans reply-to', async () => {
    let captured: { email?: string | null } = {};
    const a = app({
      sendSupport: async (i) => { captured = i; },
      getUserEmail: async () => { throw new Error('pool saturé'); },
    });
    const res = await a.inject({ method: 'POST', url: '/tenants/t1/support', ...h(token), payload: { subject: 'X', message: 'Y' } });
    expect(res.statusCode).toBe(200);
    expect(captured.email).toBeNull();
    await a.close();
  });

  it('dep getUserEmail ABSENT -> pas de reply-to, jamais de TypeError', async () => {
    let captured: { email?: string | null } = {};
    const a = app({ sendSupport: async (i) => { captured = i; } });
    const res = await a.inject({ method: 'POST', url: '/tenants/t1/support', ...h(token), payload: { subject: 'X', message: 'Y' } });
    expect(res.statusCode).toBe(200);
    expect(captured.email).toBeNull();
    await a.close();
  });

  it('POST sujet vide -> 400', async () => {
    const a = app();
    const res = await a.inject({ method: 'POST', url: '/tenants/t1/support', ...h(token), payload: { subject: '  ', message: 'Y' } });
    expect(res.statusCode).toBe(400);
    await a.close();
  });

  it('POST message vide -> 400', async () => {
    const a = app();
    const res = await a.inject({ method: 'POST', url: '/tenants/t1/support', ...h(token), payload: { subject: 'X', message: '' } });
    expect(res.statusCode).toBe(400);
    await a.close();
  });

  it('support non configuré -> 503', async () => {
    const a = app({ enabled: false });
    const res = await a.inject({ method: 'POST', url: '/tenants/t1/support', ...h(token), payload: { subject: 'X', message: 'Y' } });
    expect(res.statusCode).toBe(503);
    await a.close();
  });

  it('erreur d envoi (Resend down) -> 422 LISIBLE, jamais un 5xx dont Cloudflare détruirait le corps', async () => {
    // L'écran de support affiche ce message tel quel. En 502, Cloudflare le remplaçait par sa page, et la
    // personne lisait « Erreur 502 » sur la page même où l'on vient quand quelque chose ne marche pas.
    const spy = console.error;
    console.error = () => {};
    try {
      const a = app({ sendSupport: async () => { throw new Error('resend 403'); } });
      const res = await a.inject({ method: 'POST', url: '/tenants/t1/support', ...h(token), payload: { subject: 'X', message: 'Y' } });
      expect(res.statusCode).toBe(422);
      expect(res.json().error).toContain('réessaie plus tard');
      expect(res.json().error).not.toContain('resend'); // la cause interne reste dans le log
      await a.close();
    } finally {
      console.error = spy;
    }
  });

  it('tenant != token -> 403', async () => {
    const a = app();
    const res = await a.inject({ method: 'POST', url: '/tenants/AUTRE/support', ...h(token), payload: { subject: 'X', message: 'Y' } });
    expect(res.statusCode).toBe(403);
    await a.close();
  });

  it('sans token -> 401', async () => {
    const a = app();
    const res = await a.inject({ method: 'POST', url: '/tenants/t1/support', headers: { 'content-type': 'application/json' }, payload: { subject: 'X', message: 'Y' } });
    expect(res.statusCode).toBe(401);
    await a.close();
  });

  it('6e envoi dans la minute -> 429, et le message n’est PAS envoyé', async () => {
    let sends = 0;
    const a = app({ sendSupport: async () => { sends += 1; } });
    const post = () => a.inject({ method: 'POST', url: '/tenants/t1/support', ...h(token), payload: { subject: 'X', message: 'Y' } });
    for (let i = 0; i < 5; i += 1) expect((await post()).statusCode).toBe(200);
    const blocked = await post();
    expect(blocked.statusCode).toBe(429);
    expect(sends).toBe(5); // le 6e n'a pas atteint Resend : c'est tout l'intérêt du plafond
    await a.close();
  });

  it('un tenant interdit ne consomme PAS de quota', async () => {
    // Le 403 est rendu avant le limiteur : sinon un tiers pourrait épuiser le quota d'un compte en tapant
    // des URL d'autres tenants, et l'utilisateur légitime se verrait refuser son propre message.
    const a = app();
    for (let i = 0; i < 8; i += 1) {
      const res = await a.inject({ method: 'POST', url: '/tenants/AUTRE/support', ...h(token), payload: { subject: 'X', message: 'Y' } });
      expect(res.statusCode).toBe(403);
    }
    const mine = await a.inject({ method: 'POST', url: '/tenants/t1/support', ...h(token), payload: { subject: 'X', message: 'Y' } });
    expect(mine.statusCode).toBe(200);
    await a.close();
  });

  it('l’échec d’envoi laisse une TRACE serveur (ne pas masquer sans journaliser)', async () => {
    // Le `catch` nu d'avant rendait indiscernables une panne Resend et un bug de programmation : les deux
    // donnaient « réessaie plus tard », et il n'en restait RIEN nulle part.
    const logged: string[] = [];
    const spy = console.error;
    console.error = (...args: unknown[]) => { logged.push(String(args[0])); };
    try {
      const a = app({ sendSupport: async () => { throw new Error('resend 403 domaine non vérifié'); } });
      const res = await a.inject({ method: 'POST', url: '/tenants/t1/support', ...h(token), payload: { subject: 'X', message: 'Y' } });
      expect(res.statusCode).toBe(422);
      await a.close();
    } finally {
      console.error = spy;
    }
    const line = logged.find((l) => l.includes('support_send_failed'));
    expect(line).toBeTruthy();
    const parsed = JSON.parse(line as string) as { tenant: string; userId: string; err: string };
    expect(parsed).toMatchObject({ tenant: 't1', userId: 'u1' });
    expect(parsed.err).toContain('domaine non vérifié'); // la cause réelle, pas le message client
  });
});

describe('GET /tenants/:tenantId/support/whatsapp', () => {
  it('rend le numéro de l’assistant pour l’espace de la session, ou rien', async () => {
    const lus: string[] = [];
    const r = await app({ numeroWhatsApp: async (t) => { lus.push(t); return '+33 6 12 34 56 78'; } }).inject({ method: 'GET', url: '/tenants/t1/support/whatsapp', ...h(token) });
    expect([r.statusCode, r.json(), lus]).toEqual([200, { numero: '+33 6 12 34 56 78' }, ['t1']]);
    const sans = await app().inject({ method: 'GET', url: '/tenants/t1/support/whatsapp', ...h(token) });
    expect(sans.json()).toEqual({ numero: null });
  });

  it('🔴 pas sans session, ni pour l’espace d’un autre', async () => {
    const numeroWhatsApp = async (): Promise<string> => { throw new Error('ne devrait pas être lu'); };
    expect((await app({ numeroWhatsApp }).inject({ method: 'GET', url: '/tenants/t1/support/whatsapp' })).statusCode).toBe(401);
    expect((await app({ numeroWhatsApp }).inject({ method: 'GET', url: '/tenants/t2/support/whatsapp', ...h(token) })).statusCode).toBe(403);
  });
});
