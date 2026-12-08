import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import type { Pool } from 'pg';
import { PgAuditStore } from '../src/audit/store.pg';
import {
  avecContexte, canalDuChemin, contexteDe, contexteRequete, poserContexteRequete, MAX_AGENT_UTILISATEUR,
} from '../src/lib/contexte-requete';

/**
 * D'OÙ ET PAR OÙ VIENT UN GESTE DU JOURNAL (lot J1 du plan 2026-12-07-journal-audit-complet) : le contexte de la
 * requête, posé par un crochet, et lu par le store au moment d'écrire. Les tests lisent ce qui PART vers la base (les
 * paramètres de l'`insert`), pas ce qu'une fonction rend.
 */

function faussePool() {
  const requetes: Array<{ sql: string; params: unknown[] }> = [];
  const pool = {
    query: async (sql: string, params: unknown[] = []) => {
      requetes.push({ sql, params });
      return { rows: [], rowCount: 3 };
    },
  } as unknown as Pool;
  return { pool, requetes };
}

const ORIGINE = { ip: '203.0.113.9', agentUtilisateur: 'Navigateur/1.0', canal: 'console' as const };

describe('le canal se lit sur le chemin, par une liste blanche', () => {
  it('la console, l’API, Claude et l’exploitation : là où agit un utilisateur', () => {
    expect(canalDuChemin('/tenants/t1/audit')).toBe('console');
    expect(canalDuChemin('/auth/login')).toBe('console');
    expect(canalDuChemin('/oauth/authorize?client_id=x')).toBe('console');
    expect(canalDuChemin('/oauth/consentement/autoriser')).toBe('console');
    expect(canalDuChemin('/v1/contacts?limit=2')).toBe('api');
    expect(canalDuChemin('/v1')).toBe('api');
    expect(canalDuChemin('/mcp')).toBe('mcp');
    expect(canalDuChemin('/ops/espaces/x')).toBe('ops');
  });

  it('🔴 tout le reste est le système : les routes publiques reçoivent des machines ou les CONTACTS d’un client', () => {
    for (const chemin of [
      '/vitrine/livre-blanc', '/vitrine/contact', '/w/code-du-webhook', '/f/piece', '/r/lien/jeton', '/m/visuel.jpg',
      '/webhooks/meta', '/shopify/webhooks', '/woocommerce/webhooks/x', '/calendly/webhooks/x', '/hubspot/carte',
      '/rcs/callback/x', '/csp-rapports', '/oauth/token', '/oauth/revoke', '/health', '/',
      // Un préfixe n'est pas un début de mot.
      '/v1x/autre', '/tenantsx', '/mcpx',
    ]) expect(canalDuChemin(chemin), chemin).toBe('systeme');
  });
});

describe('le contexte d’une requête', () => {
  const req = (headers: Record<string, unknown>, url = '/auth/login') => ({ ip: '10.0.0.1', url, headers });

  it('🔴 l’IP vient de Cloudflare, pas du frontal ; le navigateur est gardé', () => {
    expect(contexteDe(req({ 'cf-connecting-ip': '203.0.113.9', 'user-agent': 'Navigateur/1.0' }))).toEqual(ORIGINE);
  });

  it('🔴 une valeur qui n’est pas une IP devient null : en `inet`, elle ferait perdre la ligne entière', () => {
    expect(contexteDe(req({ 'cf-connecting-ip': 'pas-une-ip' })).ip).toBeNull();
  });

  it('le navigateur est borné à la colonne, et absent s’il est vide', () => {
    expect(contexteDe(req({ 'user-agent': 'x'.repeat(5000) })).agentUtilisateur).toHaveLength(MAX_AGENT_UTILISATEUR);
    expect(contexteDe(req({ 'user-agent': '   ' })).agentUtilisateur).toBeNull();
  });

  it('🔴 une route publique ne garde ni l’IP ni le navigateur : le formulaire du livre blanc est posté par un prospect', () => {
    const vide = { ip: null, agentUtilisateur: null, canal: 'systeme' };
    expect(contexteDe(req({ 'cf-connecting-ip': '203.0.113.9', 'user-agent': 'Navigateur/1.0' }, '/vitrine/livre-blanc'))).toEqual(vide);
    expect(contexteDe(req({ 'cf-connecting-ip': '203.0.113.9' }, '/webhooks/meta'))).toEqual(vide);
  });

  it('hors requête (worker, balayage) : le système', () => {
    expect(contexteRequete()).toEqual({ ip: null, agentUtilisateur: null, canal: 'systeme' });
  });

  it('🔴 le crochet pose le contexte pour le handler, et pour ce qu’il lance sans l’attendre', async () => {
    const app = Fastify();
    poserContexteRequete(app);
    let lu: (c: unknown) => void = () => {};
    const differe = new Promise<unknown>((fin) => { lu = fin; });
    app.get('/tenants/t1/audit', async () => {
      // Une écriture « au mieux », lancée SANS être attendue (`void`) : la réponse part avant elle, et elle doit porter
      // la même origine.
      void new Promise<void>((fin) => setTimeout(() => { lu(contexteRequete()); fin(); }, 20));
      return contexteRequete();
    });
    const res = await app.inject({ method: 'GET', url: '/tenants/t1/audit', headers: { 'cf-connecting-ip': '203.0.113.9', 'user-agent': 'Navigateur/1.0' } });
    expect(res.json()).toEqual(ORIGINE);
    expect(await differe).toEqual(ORIGINE);
    await app.close();
  });
});

describe('le store écrit l’origine sans que l’appelant la transporte', () => {
  it('🔴 dans une requête : IP, navigateur et canal partent avec la ligne', async () => {
    const { pool, requetes } = faussePool();
    await avecContexte(ORIGINE, () => new PgAuditStore(pool).record('t1', { userId: 'u1', email: 'a@b.co' }, 'connexion.echouee', { kind: 'user', id: 'u1' }));
    expect(requetes[0]!.sql).toMatch(/ip, agent_utilisateur, canal/);
    expect(requetes[0]!.params.slice(7)).toEqual(['203.0.113.9', 'Navigateur/1.0', 'console']);
  });

  it('hors requête : ni IP ni navigateur, canal « systeme »', async () => {
    const { pool, requetes } = faussePool();
    await new PgAuditStore(pool).record('t1', { userId: null, email: null }, 'contact.purged', { kind: 'contact', id: 'c1' });
    expect(requetes[0]!.params.slice(7)).toEqual([null, null, 'systeme']);
  });

  it('🔴 une ligne au nom d’un compte : son espace seul, ou chaque espace de son identité sans les invitations en attente ni les comptes révoqués', async () => {
    const { pool, requetes } = faussePool();
    const store = new PgAuditStore(pool);
    await avecContexte(ORIGINE, async () => {
      await store.recordPourCompte('u1', 'connexion.reussie', { methode: 'mot_de_passe' }, 'compte');
      await store.recordPourCompte('u1', 'mot_de_passe.change', {}, 'identite');
    });
    const [compte, identite] = requetes;
    expect(compte!.sql).not.toMatch(/identity_id/);
    expect(identite!.sql).toMatch(/o\.identity_id = u\.identity_id and not o\.invitation_en_attente and o\.disabled_at is null/);
    expect(compte!.params).toEqual(['u1', 'connexion.reussie', JSON.stringify({ methode: 'mot_de_passe' }), '203.0.113.9', 'Navigateur/1.0', 'console']);
    expect(identite!.params[1]).toBe('mot_de_passe.change');
  });

  it('🔴 une donnée d’un contact ne passe pas plus par une ligne de compte que par une autre', async () => {
    const { pool, requetes } = faussePool();
    await new PgAuditStore(pool).recordPourCompte('u1', 'connexion.reussie', { methode: 'google', email: 'x@y.co' }, 'compte');
    expect(JSON.parse(requetes[0]!.params[2] as string)).toEqual({ methode: 'google', __refuses: ['email'] });
  });

  it('🔴 l’IP et le navigateur s’effacent à l’échéance, la ligne reste ; une échéance à 0 n’efface rien', async () => {
    const { pool, requetes } = faussePool();
    const store = new PgAuditStore(pool);
    // Le journal, puis l'archive d'un espace supprimé (lot J3) : la fausse pool rend 3 à chaque requête.
    expect(await store.effacerOrigine(365)).toBe(6);
    expect(requetes[0]!.sql).toMatch(/update audit_log set ip = null, agent_utilisateur = null/);
    expect(requetes[1]!.sql).toMatch(/update audit_log_archive set ip = null, agent_utilisateur = null/);
    for (const r of requetes) expect(r.sql).not.toMatch(/delete/i);
    expect(requetes[0]!.params[0]).toBe(365);
    expect(await store.effacerOrigine(0)).toBe(0);
    expect(requetes).toHaveLength(2);
  });
});
