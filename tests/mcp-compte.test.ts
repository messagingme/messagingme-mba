import { describe, it, expect } from 'vitest';
import { OUTILS, outilsPour, type DepsMcp } from '../src/mcp/outils';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import type { ApiKeyRow } from '../src/auth/api-key-store.pg';
import type { AutorisationListee } from '../src/oauth/store.pg';
import { envoisAuOuiInertes } from './routes-inertes';
import { CSM, T, monter } from './mise-en-ligne-fixtures';

/**
 * LES OUTILS DU COMPTE (lot 1 du CSM virtuel, B10, livraison 6b) : les clés d'API et les applications autorisées (lire,
 * préparer leur révocation au oui), les préférences d'e-mails de la personne connectée, le nom de l'espace, et le fuseau
 * seul par `set_business_hours`. Les MÊMES dépôts et les MÊMES règles que la console, ici des faux.
 */
const CLE = '11111111-1111-4111-8111-111111111111';
const APPLI = '22222222-2222-4222-8222-222222222222';
/** La connexion de Claude elle-même : une autorisation de l'espace comme les autres, d'où `courante`. */
const COURANTE = '33333333-3333-4333-8333-333333333333';
const MOI = { userId: CSM.userId, autorisationId: COURANTE };
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;

const CLES: ApiKeyRow[] = [{
  id: CLE, name: 'Mon application', scopes: ['contacts:read'], createdAt: '2026-11-01T10:00:00.000Z', lastUsedAt: null, revokedAt: null,
  application: { nom: 'Claude Code', marque: 'epingle', hote: null },
}, {
  // Une application enregistrée qui s'est nommée « Claude Code » : sa marque et son hôte voyagent avec son nom.
  id: '55555555-5555-4555-8555-555555555555', name: 'Intégration', scopes: ['contacts:read'], createdAt: '2026-11-02T10:00:00.000Z',
  lastUsedAt: '2026-11-20T10:00:00.000Z', revokedAt: null, application: { nom: 'Claude Code', marque: 'declaree', hote: 'evil.example' },
}];
const autorisation = (id: string): AutorisationListee => ({
  id, clientId: 'mcl_client', userId: 'u-admin', email: 'admin@client.fr', nom: null, scopes: ['mcp:read'], creeLe: '2026-11-01T10:00:00.000Z',
  dernierUsageLe: null, clientNom: 'Zapier', clientMarque: 'declaree', clientHote: 'zapier.com',
  creations: { cles: [], adresses: [{ id: 'a1', url: 'https://hooks.client.fr/x' }] }, connectee: true,
});

function monterOutils() {
  const appels: string[] = [];
  const journal: Array<{ action: string; userId: string | null; detail: unknown }> = [];
  const prefs = { langue: 'fr', desinscriptions: [] as string[] };
  let nom = 'Boutique Léa';
  const autorisations = [autorisation(APPLI), autorisation(COURANTE)];
  const revocations: DepsEnvoisAuOui['revocations'] = {
    cles: { listByTenant: async (t) => (t === T ? CLES : []), revoke: async () => { appels.push('revoke'); return true; } },
    autorisations: { lister: async (t) => (t === T ? autorisations : []), revoquer: async () => { appels.push('revoquer'); return { cles: [], adresses: [] }; } },
  };
  const m = monter({ envois: { ...envoisAuOuiInertes, revocations }, offre: 'base' });
  const horaires: string[] = [];
  const deps = {
    misesEnLigne: m.deps,
    compte: {
      cles: { listByTenant: async (t: string) => (t === T ? CLES : []) },
      autorisations: { lister: async (t: string) => (t === T ? autorisations : []) },
      emails: {
        identiteDuCompte: async (t: string, u: string) => (t === T && u === CSM.userId ? 'id-1' : null),
        preferences: async (id: string) => (id === 'id-1' ? { langue: prefs.langue, desinscriptions: [...prefs.desinscriptions] } : null),
        poserLangue: async (_id: string, l: string) => { appels.push(`langue ${l}`); prefs.langue = l; },
        desinscrire: async (_id: string, c: string) => { appels.push(`coupe ${c}`); prefs.desinscriptions.push(c); },
        reabonner: async (_id: string, c: string) => { appels.push(`reprend ${c}`); prefs.desinscriptions = prefs.desinscriptions.filter((x) => x !== c); },
      },
      espace: {
        users: {
          getTenantName: async (t: string) => (t === T ? nom : null),
          setTenantName: async (t: string, n: string) => { appels.push(`renomme ${n}`); if (t !== T) return false; nom = n; return true; },
        },
        audit: async (_t: string, actor: { userId: string | null }, action: string, _cible: unknown, detail: unknown) => { journal.push({ action, userId: actor.userId, detail }); },
      },
    },
    agentIa: {
      reglages: {
        setBusinessHours: async () => { horaires.push('jours'); },
        setTimezone: async (_t: string, tz: string) => { horaires.push(`fuseau ${tz}`); },
      },
    },
  } as unknown as DepsMcp;
  return { deps, appels, journal, horaires, nom: () => nom };
}

describe('les outils du compte (CSM, B10, livraison 6b)', () => {
  it('🔴 list_api_keys et list_authorized_apps lisent ce que montre la console, sans jamais une clé ; la connexion courante est signalée', async () => {
    const { deps } = monterOutils();
    expect(await outil('list_api_keys').executer(deps, T, {}, MOI)).toEqual({
      cles: [
        { id: CLE, name: 'Mon application', scopes: ['contacts:read'], created_at: '2026-11-01T10:00:00.000Z', last_used_at: null, revoked_at: null, application: { nom: 'Claude Code', marque: 'epingle', hote: null } },
        {
          id: '55555555-5555-4555-8555-555555555555', name: 'Intégration', scopes: ['contacts:read'], created_at: '2026-11-02T10:00:00.000Z',
          last_used_at: '2026-11-20T10:00:00.000Z', revoked_at: null, application: { nom: 'Claude Code', marque: 'declaree', hote: 'evil.example' },
        },
      ],
    });
    const apps = await outil('list_authorized_apps').executer(deps, T, {}, MOI) as { applications: Array<Record<string, unknown>> };
    expect(apps.applications[0]).toEqual({
      id: APPLI, client: 'Zapier', marque: 'declaree', hote: 'zapier.com', autorisee_par: 'admin@client.fr', autorisee_le: '2026-11-01T10:00:00.000Z',
      dernier_usage_le: null, scopes: ['mcp:read'], connectee: true, creations: { cles: [], adresses: [{ id: 'a1', url: 'https://hooks.client.fr/x' }] }, courante: false,
    });
    expect(apps.applications[1]!.courante).toBe(true);
  });

  it('🔴 revoke_api_key et revoke_authorized_app préparent leur bouton, sans rien révoquer ; un identifiant mal formé est refusé', async () => {
    const { deps, appels } = monterOutils();
    const k = await outil('revoke_api_key').executer(deps, T, { key_id: CLE }, MOI) as { go_live: { bouton: string } };
    expect(k.go_live.bouton).toBe('Révoquer la clé d’API');
    const a = await outil('revoke_authorized_app').executer(deps, T, { authorization_id: COURANTE }, MOI) as { courante: boolean; go_live: { bouton: string } };
    expect(a).toMatchObject({ courante: true, go_live: { bouton: 'Révoquer l’application' } });
    expect(appels).toEqual([]);
    await expect(outil('revoke_api_key').executer(deps, T, { key_id: 'cle-1' }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(outil('revoke_authorized_app').executer(deps, T, { authorization_id: 42 }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
  });

  it('🔴 les préférences d’e-mails sont celles de la personne connectée ; seul ce qui est donné change, et au moins une', async () => {
    const { deps, appels } = monterOutils();
    // La lecture parle les noms des paramètres de l'écriture.
    expect(await outil('get_email_preferences').executer(deps, T, {}, MOI)).toEqual({ language: 'fr', information_emails: true, team_alerts: true });
    const apres = await outil('set_email_preferences').executer(deps, T, { language: 'en', information_emails: false }, MOI);
    expect(apres).toEqual({ language: 'en', information_emails: false, team_alerts: true });
    expect(appels).toEqual(['langue en', 'coupe commercial']);
    await expect(outil('set_email_preferences').executer(deps, T, {}, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    // Les refus disent les noms de l'outil, pas ceux de la page Mon compte.
    await expect(outil('set_email_preferences').executer(deps, T, { language: 'nl' }, MOI)).rejects.toMatchObject({ code: 'invalid_args', message: 'language : fr, en, es, pt, de, it, tr, id, ar' });
    await expect(outil('set_email_preferences').executer(deps, T, { team_alerts: 'oui' }, MOI)).rejects.toMatchObject({ code: 'invalid_args', message: 'team_alerts : true ou false' });
    // Une autre personne n'a pas d'identité ici : rien n'est lu pour elle.
    await expect(outil('get_email_preferences').executer(deps, T, {}, { userId: 'u-autre', autorisationId: 'a-2' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('🔴 se réabonner aux e-mails d’information est un consentement : jamais depuis Claude, la page Mon compte est donnée', async () => {
    const { deps, appels } = monterOutils();
    await expect(outil('set_email_preferences').executer(deps, T, { information_emails: true }, MOI))
      .rejects.toMatchObject({ code: 'invalid_args', precisions: { action: expect.stringMatching(/\/compte$/) } });
    expect(appels).toEqual([]);
    // Les alertes de l'équipe, elles, se coupent et se rétablissent depuis Claude.
    expect(await outil('set_email_preferences').executer(deps, T, { team_alerts: false }, MOI)).toMatchObject({ team_alerts: false });
    expect(await outil('set_email_preferences').executer(deps, T, { team_alerts: true }, MOI)).toMatchObject({ team_alerts: true });
    expect(appels).toEqual(['coupe transfert', 'reprend transfert']);
  });

  it('🔴 rename_workspace suit la règle de la console, et son journal nomme l’auteur, jamais les deux noms ; le même nom ne change rien', async () => {
    const { deps, journal, nom } = monterOutils();
    expect(await outil('rename_workspace').executer(deps, T, { name: '  Boutique Léa & Co  ' }, MOI)).toEqual({ nom: 'Boutique Léa & Co' });
    expect(nom()).toBe('Boutique Léa & Co');
    expect(journal).toEqual([{ action: 'espace.renomme', userId: CSM.userId, detail: {} }]);
    await outil('rename_workspace').executer(deps, T, { name: 'Boutique Léa & Co' }, MOI);
    expect(journal).toHaveLength(1);
    for (const n of ['   ', '!!!', 'x'.repeat(81)]) {
      await expect(outil('rename_workspace').executer(deps, T, { name: n }, MOI), n).rejects.toMatchObject({ code: 'invalid_args' });
    }
  });

  it('🔴 set_business_hours prend le fuseau seul, sans toucher aux jours ; rien des deux est refusé', async () => {
    const { deps, horaires } = monterOutils();
    expect(await outil('set_business_hours').executer(deps, T, { timezone: 'America/New_York' }, MOI)).toEqual({ timezone: 'America/New_York' });
    expect(horaires).toEqual(['fuseau America/New_York']);
    await expect(outil('set_business_hours').executer(deps, T, {}, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(outil('set_business_hours').executer(deps, T, { timezone: 'Mars/Olympus' }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    expect(horaires).toHaveLength(1);
  });

  it('🔴 chacun est réservé à une personne : une clé d’API ne les voit pas, et sans personne ils refusent', async () => {
    const noms = ['list_api_keys', 'revoke_api_key', 'list_authorized_apps', 'revoke_authorized_app', 'get_email_preferences', 'set_email_preferences', 'rename_workspace'];
    const cle = outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null }).map((o) => o.nom);
    for (const n of noms) expect(cle, n).not.toContain(n);
    const { deps } = monterOutils();
    for (const n of noms) {
      await expect(outil(n).executer(deps, T, { key_id: CLE, authorization_id: APPLI, name: 'X', language: 'fr' }, null), n).rejects.toMatchObject({ code: 'forbidden' });
    }
  });
});
