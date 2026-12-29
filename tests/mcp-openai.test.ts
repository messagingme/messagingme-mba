import { describe, it, expect } from 'vitest';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { traiterMessage, type ContexteMcp } from '../src/mcp/serveur';
import { ARGUMENTS_HORS_OPENAI, DESCRIPTIONS_OPENAI, INDICES_OPENAI, OUTILS_HORS_OPENAI, PHRASES_OPENAI, REPONSES_OPENAI, reponseOpenai } from '../src/mcp/openai';
import { INSTRUCTIONS_MCP } from '../src/mcp/serveur';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * CE QUE CHATGPT ET CODEX LISENT, passé au crible des lignes directrices d'OpenAI (premier scan du portail, 2026-12-27) : un
 * outil visible qui nommait un achat masqué y était signalé, à chaque fois. Lu par le VRAI `tools/list`.
 */
const bouchon = (): unknown => new Proxy(function () {} as never, {
  // Les événements MCP fermés, le cas général : ouverts, `wait_for_messages` dit d'abord l'abonnement (`tests/evenements-ia.test.ts`).
  get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : p === 'ouvertA' ? () => false : bouchon()),
  apply: () => bouchon(),
});
const tout = { tenantId: 't', scopes: ['mcp:read', 'mcp:write'], personne: { userId: 'u', autorisationId: 'a' }, acces: 'oauth:a' };
interface Vu { name: string; description: string; inputSchema: { properties?: Record<string, unknown> }; annotations: Record<string, unknown> }
const lister = async (ctx: ContexteMcp): Promise<Vu[]> => {
  const rep = await traiterMessage(bouchon() as DepsMcp, ctx, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
  return (rep as { result: { tools: Vu[] } }).result.tools;
};
const texteDe = (t: Vu): string => [t.description, ...chaines(t.inputSchema)].join('\n');
const chaines = (v: unknown): string[] => (typeof v === 'string' ? [v]
  : v !== null && typeof v === 'object' ? Object.values(v).flatMap(chaines) : []);

describe('le catalogue de ChatGPT et Codex, aux règles de l’annuaire d’OpenAI', () => {
  it('🔴 aucun outil visible ne nomme un outil masqué, ni un achat, ni une page de paiement', async () => {
    const vus = await lister({ ...tout, sansVente: true });
    expect(vus.length).toBe(OUTILS.length - OUTILS_HORS_OPENAI.size);
    for (const t of vus) {
      const texte = texteDe(t);
      for (const n of OUTILS_HORS_OPENAI) expect(new RegExp(`\\b${n}\\b`).test(texte), `${t.name} nomme ${n}`).toBe(false);
      expect(texte, t.name).not.toMatch(/€|Stripe|top-up|free trial|plan link|link to the \w+ plan|\brecharg|shopify skill|attendre_formule/i);
    }
    const init = await traiterMessage(bouchon() as DepsMcp, { ...tout, sansVente: true }, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    expect((init as { result: { instructions: string } }).result.instructions).not.toMatch(/plan link/);
  });

  it('les phrases des réponses existent encore dans le code, et partent sans clé, sans code et sans achat', () => {
    // Le texte des sources, ses morceaux concaténés recollés : une consigne retouchée rend ce test rouge.
    const lire = (d: string): string[] => readdirSync(resolve(__dirname, '..', d)).filter((f) => f.endsWith('.ts') && f !== 'openai.ts')
      .map((f) => readFileSync(resolve(__dirname, '..', d, f), 'utf8'));
    const sources = [...lire('src/mcp'), ...lire('src/agent')].join('\n').replace(/['`]\s*\n\s*\+ ['`]/g, '').replaceAll("\\'", "'");
    for (const [avant, apres] of REPONSES_OPENAI) {
      expect(sources.includes(avant), avant).toBe(true);
      const r = reponseOpenai({ content: [{ type: 'text', text: JSON.stringify({ suite: avant, donnee: 'connect_shopify' }) }] });
      expect(JSON.parse(r.content[0]!.text)).toEqual({ suite: apres, donnee: 'connect_shopify' });
      for (const n of OUTILS_HORS_OPENAI) expect(apres, n).not.toContain(n);
    }
  });

  it('chaque nom, chaque phrase et chaque argument de ce fichier existe encore dans le catalogue', async () => {
    const noms = new Set(OUTILS.map((o) => o.nom));
    for (const n of [...OUTILS_HORS_OPENAI, ...Object.keys(INDICES_OPENAI), ...Object.keys(DESCRIPTIONS_OPENAI)]) expect(noms.has(n), n).toBe(true);
    const textes = (await lister(tout)).filter((t) => !OUTILS_HORS_OPENAI.has(t.name) && DESCRIPTIONS_OPENAI[t.name] === undefined || t.name === 'update_agent_tool').map(texteDe).join('\n');
    for (const [avant] of PHRASES_OPENAI) expect(textes.includes(avant) || INSTRUCTIONS_MCP.includes(avant), avant).toBe(true);
    for (const [n, args] of Object.entries(ARGUMENTS_HORS_OPENAI)) {
      for (const a of args) expect(Object.keys(OUTILS.find((o) => o.nom === n)!.entree.properties ?? {}), `${n}.${a}`).toContain(a);
    }
  });

  it('les indices corrigés sont annoncés à OpenAI, et à lui seul', async () => {
    const chatgpt = new Map((await lister({ ...tout, sansVente: true })).map((t) => [t.name, t.annotations]));
    const claude = new Map((await lister(tout)).map((t) => [t.name, t.annotations]));
    for (const [n, indices] of Object.entries(INDICES_OPENAI)) {
      expect(chatgpt.get(n), n).toMatchObject(indices);
      expect(claude.get(n), n).not.toMatchObject(indices);
    }
    for (const [n, a] of chatgpt) for (const i of ['readOnlyHint', 'destructiveHint', 'openWorldHint']) expect(typeof a[i], `${n}.${i}`).toBe('boolean');
  });

  it('🔴 Claude lit les descriptions et les schémas de la source, sans une retouche', async () => {
    for (const t of await lister(tout)) {
      const o = OUTILS.find((x) => x.nom === t.name)!;
      if (o.selonInstance !== undefined) continue;
      expect(t.description.startsWith(o.description), t.name).toBe(true);
      expect(t.inputSchema.properties, t.name).toEqual(o.entree.properties);
    }
  });

  it('🔴 une réponse d’outil ne demande jamais une clé à ChatGPT, sur le vrai chemin de l’appel ; Claude garde sa consigne', async () => {
    const outil = OUTILS.find((o) => o.nom === 'get_klaviyo_state')!;
    const executer = outil.executer;
    const deps = {
      numero: { abonnement: async () => null, suiteDuPro: async () => null }, application: { filiere: async () => 'api' },
      offres: { offreDe: async () => ({ droits: { fonctions: new Set(outil.fonction === null ? [] : [outil.fonction]) }, agence: null }) },
    } as unknown as DepsMcp;
    const appel = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_klaviyo_state', arguments: {} } };
    // L'état lu importe peu : la suite est celle d'un compte pas encore branché.
    outil.executer = async () => ({ next_step: REPONSES_OPENAI[0]![0] });
    try {
      expect(JSON.stringify(await traiterMessage(deps, { ...tout, sansVente: true }, appel))).not.toMatch(/connect_klaviyo|private key/);
      expect(JSON.stringify(await traiterMessage(deps, tout, appel))).toMatch(/connect_klaviyo/);
    } finally {
      outil.executer = executer;
    }
  });

  it('un argument retiré n’est ni annoncé ni accepté : l’appel est refusé avant l’outil', async () => {
    const t = (await lister({ ...tout, sansVente: true })).find((x) => x.name === 'update_agent_tool')!;
    for (const a of ARGUMENTS_HORS_OPENAI.update_agent_tool!) expect(Object.keys(t.inputSchema.properties ?? {})).not.toContain(a);
    const deps = {
      numero: { abonnement: async () => null, suiteDuPro: async () => null }, application: { filiere: async () => 'api' },
      offres: { offreDe: async () => ({ droits: { fonctions: new Set() }, agence: null }) },
    } as unknown as DepsMcp;
    const rep = await traiterMessage(deps, { ...tout, sansVente: true }, {
      jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'update_agent_tool', arguments: { agent_id: 'a', tool_id: 'b', attached: true } },
    });
    const r = (rep as { result: { isError: boolean; content: Array<{ text: string }> } }).result;
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toContain('attached');
  });
});
