import { aucunMessageArrive } from './relais-du-tour';
import { describe, it, expect } from 'vitest';
import { creerAppelConnecteur, type AppelConnecteur } from '../src/agent/resolvers/http';
import { creerTransportConnecteurHttp } from '../src/agent/transport-connecteur-http';
import { executeTool, type ContexteAppel, type ToolExecutorDeps } from '../src/agent/executor';
import { creerCerveauGateway } from '../src/agent/brain.gateway';
import { runTurn, type RunTurnDeps } from '../src/agent/run-turn';
import { JOURNAL_MUET } from '../src/agent/journal-muet';
import { ficheVide } from '../src/agent/fiche';
import type { OutilDefini } from '../src/agent/catalog';
import type { RequeteConnecteur, VariableDeclaree } from '../src/agent/requetes';
import type { AgentTurnJob } from '../src/agent/turn-job';
import { FakeAgentBrain } from './fake-agent-brain';
import { jamaisDesabonne, jamaisNosMachines } from './consentement';
import { SANS_MCP } from './outils-mcp';
import { AUCUN_GESTE, GESTE_MUET } from './gestes';

/**
 * 🔴 SUR LE SITE, PERSONNE N'EST IDENTIFIÉ (conception du 2026-12-23). Sur WhatsApp, le numéro prouve qui écrit : un appel
 * cherche « les commandes de ce contact » avec lui. Un visiteur n'en a pas, et l'appel partirait sans clé, au risque de
 * rendre celles de tout le monde : il est refusé, que la donnée soit cochée « requise » ou non. Chaque cas porte son témoin
 * WhatsApp.
 */

const W = '33611223344';
const V = 'site_0123456789abcdef0123456789abcdef';

const NUMERO: VariableDeclaree = { nom: 'tel', type: 'string', origine: { type: 'fiche', cle: 'wa_id' } };
const NOM: VariableDeclaree = { nom: 'nom', type: 'string', origine: { type: 'fiche', cle: 'nom' } };
const EMAIL: VariableDeclaree = { nom: 'email', type: 'string', origine: { type: 'champ', cle: 'email' } };
const REFERENCE: VariableDeclaree = { nom: 'ref', type: 'string', origine: { type: 'fiche', cle: 'external_id' } };

function appelHttp(variables: VariableDeclaree[]) {
  const partis: string[] = [];
  const requete: RequeteConnecteur = {
    id: 'rq1', tenantId: 't1', sourceId: 'src1', label: 'Commandes', methode: 'GET', chemin: '/commandes',
    parametres: variables.map((v) => ({ cle: v.nom, valeur: `{{${v.nom}}}` })), entetes: [], corps: { mode: 'aucun' }, variables,
    outputPaths: ['total'], valeursTest: {}, outils: 1, updatedAt: '2026-12-23T00:00:00.000Z',
  };
  const appel = creerAppelConnecteur({
    sources: {
      pourAppel: async () => ({
        id: 'src1', kind: 'http' as const, baseUrl: 'https://api.client.fr/v1',
        authKind: 'none' as const, authHeaderName: null, oauth: null, authSecret: null, status: 'active' as const,
      }),
      marquerEpreuve: async () => {},
    },
    requetes: { parId: async () => requete },
    fiche: { ficheDuContact: async () => ({ nom: 'Camille', external_id: null }) },
    transportHttp: creerTransportConnecteurHttp({
      fetch: (async (url: string) => {
        partis.push(String(url));
        return new Response(JSON.stringify({ total: 3 }), { status: 200, headers: { 'content-type': 'application/json' } });
      }) as unknown as typeof fetch,
      verifierResolution: async () => ({ ok: true }),
    }),
  });
  const pour = (waId: string, champs: Record<string, unknown> = {}): Promise<Awaited<ReturnType<typeof appel>>> => {
    const p: AppelConnecteur = {
      tenantId: 't1', waId, contact: { nom: 'Camille', tags: [], champs }, requestId: 'rq1', maxBytes: 16_384, args: {}, signal: AbortSignal.timeout(5_000),
      fichiers: null, journal: null, lecture: { nature: 'integre', champs: null },
    };
    return appel(p);
  };
  return { pour, partis };
}

describe('un appel API pour un visiteur (agent IA et bloc « Appel HTTP » d’un scénario)', () => {
  it('🔴 un appel qui utilise le numéro ne part pas, requis ou non', async () => {
    for (const requis of [true, false]) {
      const b = appelHttp([{ ...NUMERO, requis }]);
      const r = await b.pour(V);
      expect(r.ok).toBe(false);
      expect(JSON.stringify(r.contenu)).toContain('numéro WhatsApp');
      expect(b.partis).toEqual([]);
      expect((await b.pour(W)).contenu).toEqual({ total: 3 });
      expect(b.partis).toEqual([`https://api.client.fr/v1/commandes?tel=${W}`]);
    }
  });

  it('🔴 l’e-mail ou la référence du client, VIDES, arrêtent l’appel ; donnés par le visiteur, ils partent', async () => {
    for (const v of [EMAIL, REFERENCE]) {
      const b = appelHttp([{ ...v, requis: false }]);
      const r = await b.pour(V);
      expect(r).toMatchObject({ ok: false, contenu: { erreur: expect.stringContaining(v.nom) } });
      expect(b.partis).toEqual([]);
      // Sur WhatsApp, c'est la case « requise » qui décide, comme avant.
      expect((await b.pour(W)).contenu).toEqual({ total: 3 });
    }
    const b = appelHttp([EMAIL]);
    await b.pour(V, { email: 'camille@exemple.fr' });
    expect(b.partis).toEqual(['https://api.client.fr/v1/commandes?email=camille%40exemple.fr']);
  });

  it('un appel qui ne l’utilise pas part, comme sur WhatsApp', async () => {
    const b = appelHttp([NOM]);
    expect((await b.pour(V)).contenu).toEqual({ total: 3 });
    expect(b.partis).toEqual(['https://api.client.fr/v1/commandes?nom=Camille']);
  });
});

describe('un outil d’un serveur MCP pour un visiteur', () => {
  const outil = (param: OutilDefini['params']): OutilDefini => ({
    ...SANS_MCP, ...AUCUN_GESTE(), id: 'to1', tenantId: 't1', origin: 'mcp', nePasUtiliser: '', name: 'commandes', description: 'd',
    params: param, binding: {}, sourceId: 'src1', requestId: null,
    nature: 'integre', outputPaths: [], risk: 'read', timeoutMs: 5_000, maxBytes: 16_384, autonome: false,
  });
  const jouer = async (contactPath: string, waId: string, o: { champ?: string; champs?: Record<string, unknown> } = {}) => {
    const recus: unknown[] = [];
    const deps: ToolExecutorDeps = {
      catalogue: {
        byName: async () => outil([{ name: 'client', type: 'string', ...(o.champ ? { source: 'champ', cle: o.champ } : { source: 'contact', contactPath }) }]),
        listActifs: async () => [],
      },
      journal: JOURNAL_MUET, sessions: { compterAppel: async () => {} }, executerGeste: GESTE_MUET,
      resolveurs: { mcp: async ({ args }) => { recus.push(args); return { contenu: { ok: true } }; } },
    };
    const ctx: ContexteAppel = {
      tenantId: 't1', agentId: 'ag1', sessionId: 's1', runId: 'r1', workflowId: 'wf1', waId, contact: { nom: 'Camille', tags: [], champs: o.champs ?? {} },
      contactInconnu: 'tous', appelsRestants: 5, budgetRestantMicroEur: 10_000, deadline: Date.now() + 30_000,
    };
    return { r: await executeTool({ name: 'commandes', argumentsJson: '{}' }, ctx, deps), recus };
  };

  it('🔴 un outil cloué au numéro est refusé sans appel, avec une raison que le modèle peut dire', async () => {
    const visiteur = await jouer('wa_id', V);
    expect(visiteur.r.status).toBe('refuse');
    expect(JSON.stringify(visiteur.r.contenu)).toContain('numéro WhatsApp');
    expect(visiteur.recus).toEqual([]);
    expect((await jouer('wa_id', W)).recus).toEqual([{ client: W }]);
  });

  it('🔴 cloué à l’e-mail que le visiteur n’a pas donné, il est refusé ; donné, il part ; un autre champ vide ne l’arrête pas', async () => {
    const vide = await jouer('', V, { champ: 'email' });
    expect([vide.r.status, vide.recus]).toEqual(['refuse', []]);
    expect((await jouer('', V, { champ: 'email', champs: { email: 'c@exemple.fr' } })).recus).toEqual([{ client: 'c@exemple.fr' }]);
    expect((await jouer('', W, { champ: 'email' })).recus).toEqual([{ client: null }]);
    expect((await jouer('', V, { champ: 'ville' })).recus).toEqual([{ client: null }]);
  });

  it('un outil cloué au nom part', async () => {
    expect((await jouer('nom', V)).recus).toEqual([{ client: 'Camille' }]);
  });
});

describe('le tour de l’agent', () => {
  const JOB: AgentTurnJob = { tenantId: 't1', runId: 'r1', sessionId: 's1', workflowId: 'wf1', nodeId: 'a', waId: W, raison: 'message', tours: 0 };
  const tour = async (waId: string) => {
    const envois: string[] = [];
    const deps: RunTurnDeps = {
      estDesabonne: jamaisDesabonne, sortiesMuettes: async () => ({ humain: false, sansSource: false }),
      relais: aucunMessageArrive,
      numeroBloque: async () => true, ecritParNosMachines: jamaisNosMachines,
      sessions: {
        prendreLeTour: async () => ({
          id: 's1', tenantId: 't1', runId: 'r1', agentId: 'ag1', nodeId: 'a', waId, tours: 1, appelsOutils: 0, coutMicroEur: 0,
          status: 'en_cours', ouvertLe: '2026-12-23T10:00:00.000Z',
        }),
        clore: async () => {}, ajouterAuTranscript: async () => {}, ajouterCout: async () => {}, byRun: async () => null,
      } as unknown as RunTurnDeps['sessions'],
      brain: new FakeAgentBrain({ texte: 'Bonjour', sortie: null }),
      lireRun: async () => ({ status: 'waiting', currentNode: 'a' }),
      agents: {
        byId: async () => ({
          id: 'ag1', tenantId: 't1', mentionIa: 'IA.', mentionIaFrequence: 'session' as const, modele: 'm', status: 'active' as const,
          plafonds: { maxTours: 8, maxAppelsOutils: 12, budgetMicroEur: 30_000 }, inactiviteMinutes: 30, contactInconnu: 'tous' as const,
        }),
      },
      envoyer: async (_t, _w, texte) => { envois.push(texte); },
    };
    return { fait: (await runTurn({ ...JOB, waId }, deps)).fait, envois };
  };

  it('🔴 un numéro suspendu fait taire l’agent sur WhatsApp, pas sur le site', async () => {
    expect(await tour(W)).toEqual({ fait: 'numero_bloque', envois: [] });
    expect(await tour(V)).toEqual({ fait: 'repondu', envois: ['Bonjour'] });
  });
});

describe('la consigne de l’agent', () => {
  const LIRE_LA_FICHE: OutilDefini = {
    ...SANS_MCP, ...AUCUN_GESTE(), id: 'o1', tenantId: 't1', origin: 'mba', name: 'fiche_client', description: 'Lit la fiche.', params: [],
    binding: { handler: 'lire_contact' }, sourceId: null, requestId: null, nePasUtiliser: '', nature: 'integre' as const, outputPaths: [], risk: 'read',
    timeoutMs: 8000, maxBytes: 16384, autonome: false,
  };
  const consigne = async (waId: string, outilsActifs: OutilDefini[] = [LIRE_LA_FICHE]): Promise<string> => {
    let systeme = '';
    const cerveau = creerCerveauGateway({
      client: {
        completer: async (d: { messages: Array<{ role: string; content: string | null }> }) => {
          systeme = String(d.messages[0]?.content);
          return { texte: 'ok', appelsOutils: [], usage: { tokensIn: 1, tokensOut: 1, tokensCaches: 0, coutDollars: 0 } };
        },
      },
      contexte: async () => ({
        mentionIa: 'IA.', mentionIaFrequence: 'jamais', modele: 'm', contenu: { ...ficheVide(), objectif: 'Répondre aux questions.' },
        plafonds: { maxTours: 8, maxAppelsOutils: 12, budgetMicroEur: 30_000 }, contactInconnu: 'tous', outilsActifs, sorties: [],
      }),
      commissionPour: async () => 0,
      contacts: { projectionPourTiers: async () => ({ nom: 'Camille', tags: [], champs: {} }) },
      outils: { catalogue: { byName: async () => null, listActifs: async () => [] }, journal: JOURNAL_MUET, resolveurs: {}, sessions: { compterAppel: async () => {} }, executerGeste: GESTE_MUET },
    } as unknown as Parameters<typeof creerCerveauGateway>[0]);
    await cerveau.penser({
      agentId: 'ag1', tenantId: 't1', transcript: [{ role: 'contact', texte: 'Bonjour' }], deadline: Date.now() + 5_000,
      tour: { waId, sessionId: 's1', runId: 'r1', workflowId: 'wf1', coutDejaMicroEur: 0, appelsDejaFaits: 0 },
    } as unknown as Parameters<typeof cerveau.penser>[0]);
    return systeme;
  };

  it('🔴 pour un visiteur : il écrit depuis le site, il n’est pas identifié, et ce qu’il tape ne prouve rien', async () => {
    const s = await consigne(V);
    expect(s).toContain('un site internet');
    expect(s).toContain('n’est pas identifiée');
    expect(s).toContain('ne prouve pas qui elle est');
    // Ni un canal qui n'est pas le sien, ni « tu sais à qui tu parles », que sa fiche ferait dire.
    expect(s).not.toContain('WhatsApp');
    expect(s).not.toContain('Tu sais à qui tu parles');
    expect(s).toContain('Répondre aux questions.');
  });

  it('sur WhatsApp, elle ne change pas d’un mot', async () => {
    const s = await consigne(W);
    expect(s).toContain('Tu es un assistant automatique qui répond sur WhatsApp.');
    expect(s).toContain('- Réponds court. Un message WhatsApp se lit sur un téléphone.');
    expect(s).toContain('- Écris du texte WhatsApp, pas du Markdown');
    expect(s).toContain('- Tu sais à qui tu parles : sa fiche est lisible par un outil.');
    expect(s).not.toContain('site internet');
  });

  it('🔴 sur WhatsApp, un agent sans l’outil qui lit la fiche n’entend pas parler d’elle', async () => {
    const s = await consigne(W, []);
    expect(s).toContain('Répondre aux questions.');
    expect(s).not.toContain('fiche');
  });
});
