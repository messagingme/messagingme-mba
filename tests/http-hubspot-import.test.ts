import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import { ReconsentRequiredError } from '../src/crm/hubspot-service';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { HubspotImportRouteDeps } from '../src/http/hubspot-import';
import type { HubspotList } from '../src/crm/hubspot-service';

const SECRET = 'test-secret';
let adminTok = '';
let agentTok = '';
let otherTok = '';
beforeAll(async () => {
  adminTok = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
  agentTok = await signSession({ userId: 'u2', tenantId: 't1', role: 'agent' }, SECRET);
  otherTok = await signSession({ userId: 'u3', tenantId: 't2', role: 'admin' }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const h = (t: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` } });
const LIST: HubspotList = { listId: '1', name: 'Chauds', size: 3, processingType: 'DYNAMIC' };

function app(over: Partial<HubspotImportRouteDeps> = {}) {
  const cap = {
    fetchCalls: 0, imports: [] as Array<{ listId: string; listName: string }>, effacementsLus: 0,
    journal: [] as Array<{ tenant: string; userId: string | null; action: string; cible: { kind: string; id: string }; detail: unknown }>,
  };
  const deps: HubspotImportRouteDeps = {
    audit: async (tenant, acteur, action, cible, detail) => { cap.journal.push({ tenant, userId: acteur.userId, action, cible, detail }); },
    listsAccess: async () => ({ enabled: true, paused: false }),
    fetchLists: async () => { cap.fetchCalls += 1; return [LIST]; },
    // Les deux temps de l'import (livraison 7.10) : la liste lue porte son identifiant, l'import le relit.
    lireListe: async (_t, listId) => ({ contacts: [{ phone: `+3361234567${listId.length % 10}`, name: listId }], truncated: false, skippedNoPhone: 1 }),
    effacements: async () => { cap.effacementsLus += 1; return 3; },
    importerListe: async (_t, liste, listName) => {
      cap.imports.push({ listId: liste.contacts[0]!.name ?? '', listName });
      return { report: { created: 2, updated: 0, skipped: 0, errors: [] }, truncated: liste.truncated, skippedNoPhone: liste.skippedNoPhone, tags: [`HubSpot: ${listName}`] };
    },
    ...over,
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, hubspotImport: deps }), cap };
}

describe('GET /tenants/:t/hubspot/lists', () => {
  it('toggle OFF -> {available:false} SANS appeler le connecteur', async () => {
    const { server, cap } = app({ listsAccess: async () => ({ enabled: false, paused: false }) });
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/hubspot/lists', ...h(adminTok) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ available: false });
    expect(cap.fetchCalls).toBe(0); // aucun appel réseau quand OFF
    await server.close();
  });
  it('EN PAUSE (toggle ON mais numéro en pause) -> {available:false, reason:paused} SANS appeler le connecteur (F3-b)', async () => {
    const { server, cap } = app({ listsAccess: async () => ({ enabled: true, paused: true }) });
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/hubspot/lists', ...h(adminTok) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ available: false, reason: 'paused' });
    expect(cap.fetchCalls).toBe(0); // la pause ne sollicite pas le connecteur
    await server.close();
  });
  it('toggle ON -> {available:true, lists}', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/hubspot/lists?query=chaud', ...h(adminTok) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ available: true, lists: [LIST] });
    expect(cap.fetchCalls).toBe(1);
    await server.close();
  });
  it('scope non accordé -> {available:true, reason:reconsent_required, reconsentUrl}', async () => {
    const { server } = app({ fetchLists: async () => { throw new ReconsentRequiredError('https://hub/install?grant=lists'); } });
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/hubspot/lists', ...h(adminTok) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ available: true, reason: 'reconsent_required', reconsentUrl: 'https://hub/install?grant=lists', lists: [] });
    await server.close();
  });
  it('agent -> 403 ; tenant croisé -> 403', async () => {
    const { server } = app();
    expect((await server.inject({ method: 'GET', url: '/tenants/t1/hubspot/lists', ...h(agentTok) })).statusCode).toBe(403);
    expect((await server.inject({ method: 'GET', url: '/tenants/t1/hubspot/lists', ...h(otherTok) })).statusCode).toBe(403);
    await server.close();
  });
});

describe('POST /tenants/:t/hubspot/import', () => {
  it('nominal -> 200 rapport + truncated + skippedNoPhone', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/hubspot/import', ...h(adminTok), payload: { listId: '1', listName: 'Chauds' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ created: 2, truncated: false, skippedNoPhone: 1, tags: ['HubSpot: Chauds'] });
    expect(cap.imports[0]).toEqual({ listId: '1', listName: 'Chauds' });
    await server.close();
  });
  it('listId manquant -> 400 ; toggle OFF -> 409 ; EN PAUSE -> 409 reason:paused ; reconsent -> 409', async () => {
    expect((await app().server.inject({ method: 'POST', url: '/tenants/t1/hubspot/import', ...h(adminTok), payload: {} })).statusCode).toBe(400);
    expect((await app({ listsAccess: async () => ({ enabled: false, paused: false }) }).server.inject({ method: 'POST', url: '/tenants/t1/hubspot/import', ...h(adminTok), payload: { listId: '1' } })).statusCode).toBe(409);
    const pausedRes = await app({ listsAccess: async () => ({ enabled: true, paused: true }) }).server.inject({ method: 'POST', url: '/tenants/t1/hubspot/import', ...h(adminTok), payload: { listId: '1' } });
    expect(pausedRes.statusCode).toBe(409);
    expect(pausedRes.json<{ reason?: string }>().reason).toBe('paused');
    const rec = app({ lireListe: async () => { throw new ReconsentRequiredError('u'); } });
    const res = await rec.server.inject({ method: 'POST', url: '/tenants/t1/hubspot/import', ...h(adminTok), payload: { listId: '1' } });
    expect(res.statusCode).toBe(409);
    expect(res.json<{ error: string }>().error).toBe('reconsent_required');
  });
  it('agent -> 403', async () => {
    const { server } = app();
    expect((await server.inject({ method: 'POST', url: '/tenants/t1/hubspot/import', ...h(agentTok), payload: { listId: '1' } })).statusCode).toBe(403);
    await server.close();
  });
  it('la console n’annonce pas les effacements du « plus ancien laisse sa place » : elle ne les compte pas (jaune au backlog, l’outil import_hubspot_list les exige)', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/hubspot/import', ...h(adminTok), payload: { listId: '1', listName: 'Chauds' } });
    expect(res.statusCode).toBe(200);
    expect(cap.effacementsLus).toBe(0);
    expect(cap.imports).toEqual([{ listId: '1', listName: 'Chauds' }]);
    await server.close();
  });

  it('🔴 journal d’audit (lot J2) : un import réussi laisse sa ligne, signée, sans le nom de la liste ; un refus aucune', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/hubspot/import', ...h(adminTok), payload: { listId: '1', listName: 'Clients de Jean' } });
    expect(res.statusCode).toBe(200);
    expect(cap.journal).toEqual([{
      tenant: 't1', userId: 'u1', action: 'hubspot.import', cible: { kind: 'liste_hubspot', id: '1' },
      detail: { crees: 2, misAJour: 0, ignores: 0, sansTelephone: 1, tronque: false },
    }]);
    expect(JSON.stringify(cap.journal)).not.toContain('Jean');
    await server.close();
    // L'identifiant vient du corps : borné à 64 caractères avant d'entrer dans target_id, jamais purgé.
    const long = app();
    await long.server.inject({ method: 'POST', url: '/tenants/t1/hubspot/import', ...h(adminTok), payload: { listId: '9'.repeat(200) } });
    expect(long.cap.journal.map((l) => l.cible.id)).toEqual(['9'.repeat(64)]);
    await long.server.close();
    const ferme = app({ listsAccess: async () => ({ enabled: false, paused: false }) });
    await ferme.server.inject({ method: 'POST', url: '/tenants/t1/hubspot/import', ...h(adminTok), payload: { listId: '1' } });
    expect(ferme.cap.journal).toEqual([]);
    await ferme.server.close();
  });
});
