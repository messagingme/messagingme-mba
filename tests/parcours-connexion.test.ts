import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { accesOps } from './acces-ops';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { OpsParcoursDeps } from '../src/http/ops-parcours';
import { corpsEtape, journaliserEtape, type EmbeddedSignupRouteDeps } from '../src/http/embedded-signup';
import { ACTIONS_JOURNAL } from '../web/lib/partage/actions-journal';
import {
  ACTIONS_PARCOURS, ETAPES_PAGE, passageDe, regrouper, type EspaceParcours, type EtapeParcours, type JoursParcours,
} from '../web/lib/partage/parcours-connexion';
import { lireEcranDeFermetureEs } from '../web/lib/message-es';
import { verrousEnMemoire } from './verrous';

/**
 * LE PARCOURS DE CONNEXION DISSÉQUÉ (lot 2 du plan `docs/superpowers/plans/2026-12-15-parcours-connexion-disseque.md`) :
 * les étapes que la page signale (liste fermée, journal de l'espace), le passage de chaque ligne, le regroupement des
 * attentes de Claude, et les routes de l'onglet « Connexions » de `/ops`. Les requêtes elles-mêmes se jouent sur Postgres
 * (`tests/integration/parcours-connexion.integration.test.ts`).
 */

const T = 'aaaaaaaa-0000-4000-8000-000000000001';

describe('les étapes de la page', () => {
  it('🔴 chaque étape a son libellé au journal, et chaque action du parcours aussi', () => {
    for (const e of ETAPES_PAGE) expect(ACTIONS_JOURNAL[`numero.${e}`], e).toBeDefined();
    for (const a of ACTIONS_PARCOURS) expect(ACTIONS_JOURNAL[a], a).toBeDefined();
  });

  it('🔴 la liste est fermée : une étape inconnue, un champ de trop ou un écran mal formé sont refusés', () => {
    expect(corpsEtape.safeParse({ etape: 'fenetre_ouverte', reprise: false, coexistence: true, parLaLigne: false }).success).toBe(true);
    expect(corpsEtape.safeParse({ etape: 'page_ouverte' }).success).toBe(true);
    expect(corpsEtape.safeParse({ etape: 'fenetre_annulee', ecran: 'PHONE_NUMBER_SETUP' }).success).toBe(true);
    expect(corpsEtape.safeParse({ etape: 'fenetre_annulee' }).success).toBe(true);
    expect(corpsEtape.safeParse({ etape: 'fenetre_erreur', code: '2388386' }).success).toBe(true);
    expect(corpsEtape.safeParse({ etape: 'fenetre_quittee' }).success).toBe(true);
    for (const refus of [
      { etape: 'inconnue' }, {}, null, 'fenetre_bloquee',
      { etape: 'page_ouverte', telephone: '+33600000000' },
      { etape: 'fenetre_bloquee' },
      { etape: 'fenetre_annulee', ecran: 'écran libre' },
      { etape: 'fenetre_erreur', code: 'abc' },
      { etape: 'fenetre_quittee', depuis: 12 },
      { etape: 'fenetre_ouverte', reprise: 'oui', coexistence: false, parLaLigne: false },
    ]) expect(corpsEtape.safeParse(refus).success, JSON.stringify(refus)).toBe(false);
  });

  it('chaque étape s’écrit au journal de l’espace, avec son détail et la marque du lien de Claude Code', async () => {
    const lignes: Array<{ action: string; detail: unknown }> = [];
    const alertes: string[] = [];
    const d: Pick<EmbeddedSignupRouteDeps, 'audit' | 'verrous' | 'alerter' | 'aideApresContactsPerdus'> = {
      audit: async (_t, _a, action, _c, detail) => { lignes.push({ action, detail }); },
      verrous: verrousEnMemoire(),
      alerter: async (texte) => { alertes.push(texte); return 'recue'; },
      aideApresContactsPerdus: async () => {},
    };
    await journaliserEtape(d, T, { auth: { userId: 'u1' } }, { etape: 'fenetre_erreur', code: '2388386' });
    await journaliserEtape(d, T, { auth: { userId: 'u1', viaLien: true } }, { etape: 'fenetre_annulee', ecran: 'PHONE_NUMBER_SETUP' });
    expect(lignes).toEqual([
      { action: 'numero.fenetre_erreur', detail: { code: '2388386' } },
      { action: 'numero.fenetre_annulee', detail: { ecran: 'PHONE_NUMBER_SETUP', via: 'lien_claude_code' } },
    ]);
    // Ni l'erreur nommée par Meta ni l'annulation ne sont une fenêtre sans retour : aucune alerte.
    expect(alertes).toEqual([]);
  });

  it('l’écran de la fermeture se lit sur l’annonce de Meta, et seulement là', () => {
    const FB = 'https://www.facebook.com';
    const annonce = (data: unknown) => JSON.stringify({ type: 'WA_EMBEDDED_SIGNUP', event: 'CANCEL', data });
    expect(lireEcranDeFermetureEs(FB, annonce({ current_step: 'PHONE_NUMBER_SETUP' }))).toBe('PHONE_NUMBER_SETUP');
    expect(lireEcranDeFermetureEs(FB, annonce({ error_id: '2388386' }))).toBeNull();
    expect(lireEcranDeFermetureEs(FB, annonce({ current_step: '<script>' }))).toBeNull();
    expect(lireEcranDeFermetureEs('https://evilfacebook.com', annonce({ current_step: 'PHONE_NUMBER_SETUP' }))).toBeNull();
    expect(lireEcranDeFermetureEs(FB, 'pas du json')).toBeNull();
  });
});

describe('le passage et le regroupement', () => {
  it('🔴 le passage : Claude par le MCP, le lien par sa marque, la console par sa session, le reste au serveur', () => {
    expect(passageDe('mcp', { via: 'mcp' })).toBe('claude');
    expect(passageDe('console', { via: 'lien_claude_code' })).toBe('lien');
    expect(passageDe('console', {})).toBe('console');
    expect(passageDe('systeme', {})).toBe('autre');
    expect(passageDe(null, {})).toBe('autre');
  });

  it('🔴 les attentes de Claude qui se suivent sont regroupées, jamais par-dessus une autre étape', () => {
    const e = (at: string, action: string): EtapeParcours => ({ at, action, passage: 'claude', detail: {} });
    const frise = regrouper([
      e('1', 'mcp.start_whatsapp_connection'),
      e('2', 'mcp.watch_whatsapp_connection'), e('3', 'mcp.watch_whatsapp_connection'), e('4', 'mcp.watch_whatsapp_connection'),
      e('5', 'numero.contact_perdu'),
      e('6', 'mcp.watch_whatsapp_connection'),
      e('7', 'numero.connecte'),
    ]);
    // Les ouvertures de la page qui se suivent aussi (dix visites de l'Accueil sans ouvrir la fenêtre, l'espace AITZKA).
    expect(regrouper([e('1', 'numero.page_ouverte'), e('2', 'numero.page_ouverte'), e('3', 'numero.fenetre_ouverte')])
      .map((x) => [x.action, x.repetitions ?? 1])).toEqual([['numero.page_ouverte', 2], ['numero.fenetre_ouverte', 1]]);
    expect(frise.map((x) => [x.action, x.repetitions ?? 1, x.jusqua ?? null])).toEqual([
      ['mcp.start_whatsapp_connection', 1, null],
      ['mcp.watch_whatsapp_connection', 3, '4'],
      ['numero.contact_perdu', 1, null],
      ['mcp.watch_whatsapp_connection', 1, null],
      ['numero.connecte', 1, null],
    ]);
  });
});

describe('GET /ops/parcours-connexion', () => {
  const acces = accesOps();
  const ops: Record<string, string> = {};
  beforeAll(async () => {
    const s = buildServer({ queue: new FakeQueue(), auth: acces.auth });
    ops.authorization = `Bearer ${await acces.jeton(s)}`;
    await s.close();
  });
  const ESPACE: EspaceParcours = {
    tenantId: T, nom: 'p1xel', debutLe: '2026-12-15T18:08:10.000Z', dernierLe: '2026-12-15T18:22:49.000Z',
    derniere: 'numero.connecte', connecteLe: '2026-12-15T18:22:49.000Z', echecs: 1, passages: ['console'],
  };
  function monter() {
    const demandes: Array<JoursParcours | string> = [];
    const deps: OpsParcoursDeps = {
      lecteur: {
        espaces: async (jours) => { demandes.push(jours); return { espaces: [ESPACE], tronquee: false }; },
        frise: async (tenantId) => { demandes.push(tenantId); return { etapes: [], tronquee: false }; },
      },
    };
    return { server: buildServer({ queue: new FakeQueue(), auth: acces.auth, opsParcours: deps }), demandes };
  }

  it('🔴 sans session d’exploitation, ni la liste ni la frise ; le lecteur n’est pas appelé', async () => {
    const { server, demandes } = monter();
    expect((await server.inject({ method: 'GET', url: '/ops/parcours-connexion' })).statusCode).toBe(401);
    expect((await server.inject({ method: 'GET', url: `/ops/parcours-connexion/${T}` })).statusCode).toBe(401);
    // Une session d'espace n'ouvre pas /ops.
    const espace = await signSession({ userId: 'u1', tenantId: T, role: 'admin' }, acces.auth.secret);
    expect((await server.inject({ method: 'GET', url: '/ops/parcours-connexion', headers: { authorization: `Bearer ${espace}` } })).statusCode).toBe(401);
    expect(demandes).toEqual([]);
    await server.close();
  });

  it('la liste sur 7 jours par défaut, la fenêtre demandée sinon ; une fenêtre hors liste en 400', async () => {
    const { server, demandes } = monter();
    const r = await server.inject({ method: 'GET', url: '/ops/parcours-connexion', headers: ops });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ espaces: [ESPACE], tronquee: false });
    expect((await server.inject({ method: 'GET', url: '/ops/parcours-connexion?jours=30', headers: ops })).statusCode).toBe(200);
    for (const q of ['jours=90', 'jours=abc', 'jours=']) {
      expect((await server.inject({ method: 'GET', url: `/ops/parcours-connexion?${q}`, headers: ops })).statusCode, q).toBe(400);
    }
    expect(demandes).toEqual([7, 30]);
    await server.close();
  });

  it('la frise d’un espace ; un identifiant qui n’en est pas un en 400, sans lecture', async () => {
    const { server, demandes } = monter();
    expect((await server.inject({ method: 'GET', url: `/ops/parcours-connexion/${T}`, headers: ops })).statusCode).toBe(200);
    expect((await server.inject({ method: 'GET', url: '/ops/parcours-connexion/pas-un-uuid', headers: ops })).statusCode).toBe(400);
    expect(demandes).toEqual([T]);
    await server.close();
  });

  it('sans lecteur, les routes n’existent pas', async () => {
    const server = buildServer({ queue: new FakeQueue(), auth: acces.auth });
    expect((await server.inject({ method: 'GET', url: '/ops/parcours-connexion', headers: ops })).statusCode).toBe(404);
    await server.close();
  });
});
