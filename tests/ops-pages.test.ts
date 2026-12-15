import { describe, it, expect, beforeAll, vi, afterEach } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { accesOps, ADRESSE_OPS } from './acces-ops';
import { signSession } from '../src/auth/token';
import { OCTETS_MAX_PAGE, PAGES_OPS, type OpsPagesDeps } from '../src/http/ops-pages';
import type { EtatPageOps } from '../src/ops/pages.pg';

/**
 * LES PAGES INTERNES DE /ops (2026-12-15) : la ville Scaleway et la poste des e-mails, en base parce que le dépôt est
 * public. Montées sur le vrai serveur, derrière la vraie garde d'exploitation.
 */

afterEach(() => { vi.restoreAllMocks(); });

const acces = accesOps();
const ops: Record<string, string> = {};
beforeAll(async () => {
  const s = buildServer({ queue: new FakeQueue(), auth: acces.auth });
  ops.authorization = `Bearer ${await acces.jeton(s)}`;
  await s.close();
});

const PAGE = '<!DOCTYPE html>\n<html lang="fr"><head><title>La poste des e-mails</title></head><body><canvas></canvas></body></html>';

function monter() {
  const pages = new Map<string, { html: string; note: string; par: string; le: Date }>();
  const ecrits: Array<{ cle: string; octets: number; note: string; par: string }> = [];
  const deps: OpsPagesDeps = {
    store: {
      lister: async (): Promise<EtatPageOps[]> => [...pages.entries()].map(([cle, p]) => ({ cle, octets: Buffer.byteLength(p.html), note: p.note, modifiePar: p.par, modifieLe: p.le })),
      lire: async (cle) => pages.get(cle)?.html ?? null,
      ecrire: async (cle, html, note, par) => { ecrits.push({ cle, octets: Buffer.byteLength(html), note, par }); pages.set(cle, { html, note, par, le: new Date('2026-12-15T10:00:00Z') }); },
    },
  };
  const server = buildServer({ queue: new FakeQueue(), auth: acces.auth, opsPages: deps });
  return { server, ecrits, pages };
}

const json = { 'content-type': 'application/json' };

describe('/ops/pages', () => {
  it('🔴 sans session d’exploitation : 401 sur les trois routes, rien n’est lu ni écrit', async () => {
    const { server, ecrits } = monter();
    expect((await server.inject({ method: 'GET', url: '/ops/pages' })).statusCode).toBe(401);
    expect((await server.inject({ method: 'GET', url: '/ops/pages/poste-des-emails' })).statusCode).toBe(401);
    expect((await server.inject({ method: 'PUT', url: '/ops/pages/poste-des-emails', headers: json, payload: { html: PAGE, note: 'version du jour' } })).statusCode).toBe(401);
    expect(ecrits).toEqual([]);
    await server.close();
  });

  it('🔴 la garde passe AVANT la lecture du corps : un appel anonyme de 6 Mo reçoit 401, pas 413', async () => {
    // Relecture du lot : en preHandler, un inconnu ferait d'abord lire et analyser jusqu'à 5 Mo de JSON. Un corps plus gros
    // que la limite de la route le prouve : lu avant la garde, il rendrait 413 ; refusé avant toute lecture, il rend 401.
    const { server, ecrits } = monter();
    const res = await server.inject({ method: 'PUT', url: '/ops/pages/poste-des-emails', headers: json, payload: JSON.stringify({ html: 'x'.repeat(6 * 1024 * 1024), note: 'anonyme' }) });
    expect(res.statusCode).toBe(401);
    expect(ecrits).toEqual([]);
    await server.close();
  });

  it('un caractère nul dans la page : 400, jamais une erreur de la base', async () => {
    const { server, ecrits } = monter();
    const res = await server.inject({ method: 'PUT', url: '/ops/pages/poste-des-emails', headers: { ...ops, ...json }, payload: { html: '<!DOCTYPE html><html>\u0000</html>', note: 'caractère nul' } });
    expect(res.statusCode).toBe(400);
    expect(ecrits).toEqual([]);
    await server.close();
  });

  it('🔴 une session d’ESPACE, même admin, n’ouvre pas les pages', async () => {
    const { server } = monter();
    const jeton = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, acces.auth.secret);
    expect((await server.inject({ method: 'GET', url: '/ops/pages', headers: { authorization: `Bearer ${jeton}` } })).statusCode).toBe(401);
    await server.close();
  });

  it('la liste : les deux pages connues, chargées ou non, sans leur HTML', async () => {
    const { server } = monter();
    await server.inject({ method: 'PUT', url: '/ops/pages/poste-des-emails', headers: { ...ops, ...json }, payload: { html: PAGE, note: 'version du jour' } });
    const res = await server.inject({ method: 'GET', url: '/ops/pages', headers: ops });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const corps = res.json() as { pages: Array<Record<string, unknown>>; octetsMax: number };
    expect(corps.octetsMax).toBe(OCTETS_MAX_PAGE);
    expect(corps.pages.map((p) => p.cle)).toEqual(PAGES_OPS.map((p) => p.cle));
    expect(corps.pages.find((p) => p.cle === 'ville-scaleway')).toMatchObject({ chargee: false });
    expect(corps.pages.find((p) => p.cle === 'poste-des-emails')).toMatchObject({ chargee: true, octets: Buffer.byteLength(PAGE), par: ADRESSE_OPS, note: 'version du jour' });
    expect(JSON.stringify(corps)).not.toContain('<canvas>');
    await server.close();
  });

  it('une page chargée se lit, sans cache ; jamais chargée ou inconnue : 404', async () => {
    const { server } = monter();
    expect((await server.inject({ method: 'GET', url: '/ops/pages/ville-scaleway', headers: ops })).statusCode).toBe(404);
    expect((await server.inject({ method: 'GET', url: '/ops/pages/inconnue', headers: ops })).statusCode).toBe(404);
    await server.inject({ method: 'PUT', url: '/ops/pages/ville-scaleway', headers: { ...ops, ...json }, payload: { html: PAGE, note: 'premier chargement' } });
    const res = await server.inject({ method: 'GET', url: '/ops/pages/ville-scaleway', headers: ops });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toEqual({ cle: 'ville-scaleway', html: PAGE });
    await server.close();
  });

  it('🔴 un chargement est signé de l’adresse de l’exploitant et journalisé avec sa note', async () => {
    const lignes: string[] = [];
    vi.spyOn(console, 'warn').mockImplementation((l: unknown) => { lignes.push(String(l)); });
    const { server, ecrits } = monter();
    const res = await server.inject({ method: 'PUT', url: '/ops/pages/poste-des-emails', headers: { ...ops, ...json }, payload: { html: PAGE, note: '  avec l’alarme  ' } });
    expect(res.statusCode).toBe(200);
    expect(ecrits).toEqual([{ cle: 'poste-des-emails', octets: Buffer.byteLength(PAGE), note: 'avec l’alarme', par: ADRESSE_OPS }]);
    const ligne = lignes.map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l.msg === 'ops_page_chargee');
    expect(ligne).toMatchObject({ cle: 'poste-des-emails', par: ADRESSE_OPS, note: 'avec l’alarme' });
    await server.close();
  });

  it('les refus : clé hors liste, note absente, pas un document HTML, trop lourd', async () => {
    const { server, ecrits } = monter();
    const charger = (cle: string, payload: unknown) => server.inject({ method: 'PUT', url: `/ops/pages/${cle}`, headers: { ...ops, ...json }, payload: payload as Record<string, unknown> });
    expect((await charger('autre-page', { html: PAGE, note: 'une page de plus' })).statusCode).toBe(404);
    expect((await charger('poste-des-emails', { html: PAGE, note: ' ' })).statusCode).toBe(400);
    expect((await charger('poste-des-emails', { html: PAGE })).statusCode).toBe(400);
    expect((await charger('poste-des-emails', { html: '<div>un morceau</div>', note: 'un morceau' })).statusCode).toBe(400);
    const lourd = `<!DOCTYPE html><html><body>${'é'.repeat(OCTETS_MAX_PAGE / 2)}</body></html>`;
    expect(lourd.length).toBeLessThan(OCTETS_MAX_PAGE);
    expect((await charger('poste-des-emails', { html: lourd, note: 'trop lourd en octets' })).statusCode).toBe(413);
    expect(ecrits).toEqual([]);
    await server.close();
  });

  it('🔴 une page de 1,5 Mo passe : la limite du corps de la route dépasse le 1 Mo par défaut de Fastify', async () => {
    const { server, ecrits } = monter();
    const page = `<!DOCTYPE html><html><body><script>${'const x = "ville";\n'.repeat(80000)}</script></body></html>`;
    expect(Buffer.byteLength(page)).toBeGreaterThan(1_500_000);
    const res = await server.inject({ method: 'PUT', url: '/ops/pages/ville-scaleway', headers: { ...ops, ...json }, payload: { html: page, note: 'la ville entière' } });
    expect(res.statusCode).toBe(200);
    expect(ecrits).toHaveLength(1);
    await server.close();
  });
});
