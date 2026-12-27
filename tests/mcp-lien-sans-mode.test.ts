import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Fastify, { type FastifyRequest } from 'fastify';
import { verifyLienNumero } from '../src/auth/token';
import { registerMcp } from '../src/http/mcp';
import type { DepsMcp } from '../src/mcp/outils';
import { traiterMessage, type ContexteMcp } from '../src/mcp/serveur';
import { adresseEcran } from '../src/mcp/ecran';
import type { EtatConnexion } from '../src/otp/etat-connexion';
import { connexionNumeroPourTest } from './aide/connexion-numero';
import { GardeUsageMemoire } from './aide/usage';
import { mcpAgenceInerte } from './routes-inertes';

/**
 * LE LIEN SANS MODE, PAR LE CHEMIN DE LA PRODUCTION (plan `2026-12-25-tunnel-numero-tous-assistants.md`) : l'IA donne un lien,
 * elle ne choisit rien. Tout passe ici par `traiterMessage` ou par la route `/mcp`, jamais par l'outil appelé à la main : c'est
 * le serveur qui laisse passer les paramètres d'une ancienne liste, et lui qui transmet le nom de l'IA.
 */
const SECRET = randomBytes(32).toString('hex');
const VIDE: EtatConnexion = { fourni: null, code: null, connecte: null, abonnement: null, inclusDansLePro: false };
const PERSONNE: ContexteMcp = { tenantId: 't1', scopes: ['mcp:read', 'mcp:write'], personne: { userId: 'u1', autorisationId: 'a1' }, acces: 'oauth:a1' };
const CLE: ContexteMcp = { ...PERSONNE, personne: null, acces: 'cle:k1' };
const LES_DEUX = ['start_whatsapp_connection', 'watch_whatsapp_connection'] as const;

const bouchon = (): unknown => new Proxy(function () {} as never, {
  get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
  apply: () => bouchon(),
});
/** Une dépendance dont chaque lecture échoue : `get_setup_state` les dit manquées, et garde l'étape du numéro. */
const enPanne = (): unknown => new Proxy(function () {} as never, {
  get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : enPanne()),
  apply: () => Promise.reject(new Error('lecture absente de ce test')),
});
function deps(etat: EtatConnexion = VIDE, agence: 'agence' | 'marchand' | null = null, traces: unknown[] = []): DepsMcp {
  const reels: Record<string, unknown> = {
    offres: { offreDe: async () => ({ agence: agence === null ? null : { role: agence, nom: 'Agence Paul' }, droits: { fonctions: new Set() } }) },
    numero: {
      connexion: connexionNumeroPourTest({ secret: SECRET, etat: async () => etat }),
      etat: async () => etat, abonnement: async () => null, suiteDuPro: async () => null,
    },
    application: { filiere: async () => 'api' },
    ...Object.fromEntries(['compte', 'demarrage', 'misesEnLigne', 'offre', 'agentIa'].map((cle) => [cle, enPanne()])),
    widgets: { gestion: enPanne(), chatDuSite: () => false },
    journal: async (...a: unknown[]) => { traces.push(a[4]); },
  };
  return new Proxy({}, { get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : reels[p] ?? bouchon()) }) as DepsMcp;
}

type Resultat = { isError: boolean; content: Array<{ text: string }> };
const appeler = async (d: DepsMcp, ctx: ContexteMcp, name: string, args: Record<string, unknown> = {}): Promise<Resultat> =>
  (await traiterMessage(d, ctx, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) as unknown as { result: Resultat }).result;
/** Le contenu vérifié du lien d'une réponse : `url` de start, `lien` de watch. */
async function lienDe(r: Resultat): Promise<Record<string, unknown>> {
  expect(r.isError, r.content[0]!.text).toBe(false);
  const lu = JSON.parse(r.content[0]!.text) as { url?: string; lien?: string };
  const { emisLe: _emisLe, ...jeton } = (await verifyLienNumero((lu.url ?? lu.lien!).split('#')[1]!, SECRET))!;
  return jeton;
}

describe('une IA restée sur l’ancienne liste d’outils', () => {
  it('🔴 mode, filiere et numero : le même lien, sans mode et sans refus, pour les deux outils', async () => {
    for (const nom of LES_DEUX) {
      for (const args of [{}, { mode: 'fourni' }, { mode: 'coexistence', filiere: 'api' }, { mode: 'apporte', filiere: 'application', numero: '+33600000000' }]) {
        for (const ctx of [PERSONNE, { ...PERSONNE, sansVente: true }]) {
          expect(await lienDe(await appeler(deps(), ctx, nom, args)), `${nom} ${JSON.stringify(args)}`)
            .toEqual({ tenantId: 't1', userId: 'u1', ...(ctx.sansVente ? { sansVente: true } : {}) });
        }
      }
    }
  });

  it('🔴 toute autre clé inconnue reste refusée, même à côté d’une clé héritée, et par les autres outils', async () => {
    for (const nom of LES_DEUX) {
      for (const args of [{ modes: 'fourni' }, { mode: 'fourni', pays: 'FR' }, { toString: 'x' }]) {
        const r = await appeler(deps(), PERSONNE, nom, args);
        expect(r.isError, nom).toBe(true);
        expect(r.content[0]!.text, nom).toMatch(/^paramètre inconnu : (modes|pays|toString) /);
      }
    }
    expect((await appeler(deps(), PERSONNE, 'get_number_subscription', { mode: 'fourni' })).content[0]!.text).toMatch(/^paramètre inconnu : mode /);
  });

  it('le journal du parcours compte le mode hérité, et ne dit rien sans lui', async () => {
    const traces: Array<Record<string, unknown>> = [];
    await appeler(deps(VIDE, null, traces), PERSONNE, 'start_whatsapp_connection', { mode: 'fourni' });
    await appeler(deps(VIDE, null, traces), PERSONNE, 'start_whatsapp_connection');
    expect(traces.map((t) => t.mode_herite)).toEqual(['fourni', undefined]);
  });
});

describe('le nom de l’IA et notre numéro payant, de l’autorisation jusqu’au lien', () => {
  /** Un appel par la vraie route `/mcp`, avec le client que la garde a lu. */
  async function parLaRoute(client: FastifyRequest['apiClientOauth'], nom: string, agence: 'marchand' | null = null): Promise<Record<string, unknown>> {
    const app = Fastify();
    const garde = async (req: FastifyRequest): Promise<void> => {
      Object.assign(req, {
        auth: { tenantId: 't1' }, apiScopes: ['mcp:read', 'mcp:write'], apiPersonne: { userId: 'u1', autorisationId: 'a1' },
        apiAcces: { type: 'oauth', id: 'a1' }, apiClientOauth: client,
      });
    };
    registerMcp(app, deps(VIDE, agence), [garde], new GardeUsageMemoire(), null, async () => null, mcpAgenceInerte);
    const r = await app.inject({ method: 'POST', url: '/mcp', payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: nom, arguments: {} } } });
    await app.close();
    return lienDe((r.json() as { result: Resultat }).result);
  }
  const ENREGISTRE = `mcl_${'a'.repeat(32)}`;
  const QUI = { tenantId: 't1', userId: 'u1' };

  it('🔴 un épinglé, un nom déclaré, une fiche publique : son nom ; aucun, trop long, une adresse : rien', async () => {
    const cas: Array<[FastifyRequest['apiClientOauth'], string | undefined]> = [
      [{ id: 'https://claude.ai/oauth/claude-code-client-metadata', hote: null, nom: null }, 'Claude Code'],
      [{ id: 'https://claude.ai/oauth/mcp-oauth-client-metadata', hote: null, nom: null }, 'Claude'],
      [{ id: ENREGISTRE, hote: 'muse.exemple', nom: 'Muse' }, 'Muse'],
      [{ id: 'https://hermes.exemple/client.json', hote: 'localhost', nom: 'Hermes Agent' }, 'Hermes Agent'],
      // Une fiche sans nom : l'autorisation a scellé son domaine, qui se lit comme une adresse.
      [{ id: 'https://hermes.exemple/client.json', hote: 'localhost', nom: 'hermes.exemple' }, undefined],
      [{ id: ENREGISTRE, hote: null, nom: 'a'.repeat(41) }, undefined],
      [{ id: ENREGISTRE, hote: null, nom: 'Cliquez sur evil.com' }, undefined],
      [{ id: ENREGISTRE, hote: null, nom: null }, undefined],
      [null, undefined],
    ];
    for (const [client, ia] of cas) {
      for (const nom of LES_DEUX) expect(await parLaRoute(client, nom), `${client?.nom} ${nom}`).toEqual({ ...QUI, ...(ia ? { ia } : {}) });
    }
  });

  it('🔴 un client d’OpenAI et l’espace d’une agence : le lien tait notre numéro payant, celui de l’attente aussi', async () => {
    for (const nom of LES_DEUX) {
      expect(await parLaRoute({ id: 'https://chatgpt.com/oauth/fiche', hote: 'chatgpt.com', nom: 'ChatGPT' }, nom), nom).toEqual({ ...QUI, ia: 'ChatGPT', sansVente: true });
      expect(await parLaRoute({ id: ENREGISTRE, hote: null, nom: 'Muse' }, nom, 'marchand'), nom).toEqual({ ...QUI, ia: 'Muse', sansVente: true });
    }
  });
});

describe('get_setup_state ne suggère que ce que l’appelant voit', () => {
  const etat = async (ctx: ContexteMcp) => JSON.parse((await appeler(deps(), ctx, 'get_setup_state')).content[0]!.text) as Record<string, unknown>;

  it('🔴 une clé d’API à l’étape du numéro : aucun outil qu’elle ne voit pas, et la page de la console', async () => {
    const liste = await traiterMessage(deps(), CLE, { jsonrpc: '2.0', id: 1, method: 'tools/list' }) as unknown as { result: { tools: Array<{ name: string }> } };
    expect(liste.result.tools.map((t) => t.name)).not.toContain('start_whatsapp_connection');
    const e = await etat(CLE);
    expect(e).toMatchObject({ etape_suivante: 'connecter_numero', outils_suggeres: [], page_console: adresseEcran('/connecter-whatsapp') });
    expect(e.consigne).toContain('page_console');
  });

  it('une personne : les deux outils, sans page', async () => {
    const e = await etat(PERSONNE);
    expect(e.outils_suggeres).toEqual(LES_DEUX);
    expect(e).not.toHaveProperty('page_console');
  });
});

describe('🔴 aucune phrase rendue à l’IA ne lui demande un mode', () => {
  /** « avec mode », « en mode « », « mode égal », « (…, mode « », « le même mode », et leurs formes anglaises. */
  const DEMANDE = /avec (le )?mode\b|avec le\s+même mode|en mode «|mode égal|\bmode «|with (the )?mode\b|\bmode `|of mode |mode (fourni|apporte|coexistence)|setup skill/i;

  it('les descriptions et schémas de tools/list : une personne, une clé, un client sans vente', async () => {
    for (const ctx of [PERSONNE, CLE, { ...PERSONNE, sansVente: true }]) {
      const rep = await traiterMessage(deps(), ctx, { jsonrpc: '2.0', id: 1, method: 'tools/list' }) as unknown as { result: { tools: Array<{ name: string; description: string }> } };
      for (const t of rep.result.tools) {
        expect(t.description, t.name).not.toMatch(/setup skill/i);
        // Le mot `mode` seul est aussi un paramètre d'autres outils (le répondeur, le transfert) : ici, les voies du numéro.
        expect(t.description, t.name).not.toMatch(/\bfourni_application\b|\bapporte\b|mode fourni|numero\.reprise/);
        if ((LES_DEUX as readonly string[]).includes(t.name)) expect(JSON.stringify(t), t.name).not.toMatch(/\bmode\b|filiere/);
      }
    }
  });

  it('les consignes de start et les suites de watch, sur une matrice d’états', async () => {
    const application = (statut: 'en_attente' | 'relie' | 'sommeil' | 'deconnecte' | 'banni') => ({ application: { statut, numero: '33600000000' } });
    const etats: EtatConnexion[] = [
      VIDE, ...(['en_attente', 'relie', 'sommeil', 'deconnecte', 'banni'] as const).map((s) => ({ ...VIDE, ...application(s) })),
      { ...VIDE, connecte: { chiffres: '33600000000', aActiver: false, coexistence: true, coupee: true } },
      { ...VIDE, connecte: { chiffres: '33600000000', aActiver: false } }, { ...VIDE, connecte: { chiffres: '33600000000', aActiver: true } },
      { ...VIDE, abonnement: { statut: 'actif', periodeFin: null } },
      { ...VIDE, fenetreSansRetour: '2026-12-15T18:19:28.000Z' }, { ...VIDE, numeroDeLApplication: '2026-12-17T00:05:44.000Z' },
      { ...VIDE, finiChezMeta: '2026-12-15T18:19:28.000Z' },
      ...([undefined, 'api', 'application'] as const).flatMap((destination) => {
        const f: EtatConnexion = { ...VIDE, fourni: '+441235619343', ...(destination ? { destination } : {}) };
        return [f, { ...f, codeDejaCapte: true as const }, { ...f, appelApplication: true as const }, { ...f, code: { code: '123456', recuLe: '2026-10-06T08:53:01.000Z' } }];
      }),
    ];
    for (const etat of etats) {
      for (const nom of LES_DEUX) {
        const r = await appeler(deps(etat), PERSONNE, nom);
        for (const b of r.content) expect(b.text, `${nom} ${JSON.stringify(etat)}`).not.toMatch(DEMANDE);
      }
    }
  });

  it('les sources de src/mcp, src/application, src/csm et src/otp, hors commentaires', () => {
    const fautes: string[] = [];
    for (const dossier of ['src/mcp', 'src/application', 'src/csm', 'src/otp']) {
      for (const f of readdirSync(dossier, { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.ts'))) {
        const code = readFileSync(join(dossier, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
          // Une phrase coupée par une concaténation se relit d'un seul tenant.
          .replace(/['`]\s*\+\s*['`]/g, '');
        for (const m of code.matchAll(/(?:start|watch)_whatsapp_connection[^\n]{0,80}/g)) {
          if (/\bmode\b|filiere/.test(m[0])) fautes.push(`${dossier}/${f} : ${m[0]}`);
        }
        if (dossier === 'src/mcp' && /avec (le )?mode «|en mode «|mode égal|avec le même mode|setup skill/.test(code)) {
          // `set_default_responder` a ses modes à lui : seules les voies du numéro comptent.
          for (const m of code.matchAll(/(?:avec (?:le )?mode «|en mode «|mode égal|avec le même mode|setup skill)[^\n]{0,40}/g)) {
            if (/fourni|apporte|coexistence|même mode|égal|setup skill/.test(m[0])) fautes.push(`${dossier}/${f} : ${m[0]}`);
          }
        }
      }
    }
    expect(fautes).toEqual([]);
  });
});
