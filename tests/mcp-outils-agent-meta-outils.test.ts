import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CompteChez360dialog } from '../src/meta/credentials';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { RefusOutil } from '../src/mcp/saisie';
import { NomOutilDejaPris, OutilNonActivable, type OutilBibliotheque, type OutilComplet } from '../src/agent/catalog';
import { TYPES_SAISISSABLES, type MbaOutilsDeps } from '../src/http/mba-outils';
import { BORNES_OUTIL_MBA } from '../web/lib/partage/outils-mba';
import type { ProprieteEntree } from '../src/mcp/outils';

/**
 * LES OUTILS DE L'AGENT DE META DEPUIS CLAUDE (lot 7 du CSM, livraison 7.4, plan
 * `docs/superpowers/plans/2026-12-04-csm-lot7-agent-meta.md`) : l'onglet Outils par les MÊMES gestes que ses routes
 * (`src/http/mba-outils.ts`, dont `tests/http-mba-outils.test.ts` garde les réponses HTTP), sur le numéro résolu côté
 * serveur, au nom de la personne connectée ; et le mode de passage par la MÊME fonction que l'onglet Activation.
 */

const T = 't-meta';
const PN = 'pn-de-l-espace';
const MOI = '7777bbbb-7777-4777-8777-77777777bbbb';
const PERSONNE = { userId: MOI, autorisationId: 'aut-1' };
const OUTIL = '22222222-2222-4222-8222-222222222222';
const MCP = '44444444-4444-4444-8444-444444444444';
const REQ = '33333333-3333-4333-8333-333333333333';
const WF = '55555555-5555-4555-8555-555555555555';
const CODE = `nod_abc_${'A'.repeat(26)}`;
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const graphe = (quickReplies: string[]) => ({
  nodes: [{ id: 'n1', type: 'quick_message', position: { x: 0, y: 0 }, data: { code: CODE, body: 'x', quickReplies } }], edges: [],
}) as never;

const complet = (over: Partial<OutilComplet>): OutilComplet => ({
  id: OUTIL, tenantId: T, origin: 'mba', name: 'marquer_vip', description: 'Quand le client le demande.', nePasUtiliser: 'Jamais sans demande.',
  gestes: [], params: [], binding: { handler: 'tag_fixe', tag: 'vip' }, sourceId: null, requestId: null, nature: 'integre',
  outputPaths: [], risk: 'write', timeoutMs: 5000, maxBytes: 16384, autonome: false, mcpAnnonce: null, mcpNonActivable: null,
  mcpIndisponibleLe: null, mcpVuLe: null, title: 'Marquer VIP', actif: true, activeLe: null, autonomeLe: null, inappelable: null, ...over,
});

const bibliotheque = (over: Partial<OutilBibliotheque>): OutilBibliotheque => ({
  id: MCP, name: 'chercher_commande', title: 'Chercher une commande', description: 'Retrouve une commande.', nePasUtiliser: '',
  origin: 'mcp', risk: 'read', sourceId: 'src-1', mcpNonActivable: null, mcpIndisponibleLe: null, mcpPropose: true, inappelable: null,
  nomPris: false, consommateurs: [{ cle: 'agent:a1', actif: true, agentId: 'a1', agentLabel: 'Audencia' }], ...over,
});

interface Banc {
  deps: DepsMcp;
  /** Les gestes du catalogue, dans l'ordre, avec leurs arguments. */
  gestes: Array<{ geste: string; args: unknown[] }>;
  outils: OutilComplet[];
  modes: Array<[string, string]>;
}

function banc(o: { numero?: string | null; appliqueChezMeta?: boolean; dialog360?: boolean; over?: Partial<MbaOutilsDeps> } = {}): Banc {
  const gestes: Banc['gestes'] = [];
  const outils: OutilComplet[] = [complet({})];
  const modes: Banc['modes'] = [];
  const numero = o.numero === undefined ? PN : o.numero;
  const mbaOutils: MbaOutilsDeps = {
    repo: { getTenantPhoneNumberId: async (t) => (t === T ? numero : null) },
    lister: async (t, pn) => {
      expect([t, pn]).toEqual([T, PN]);
      return structuredClone(outils);
    },
    contexte: async () => ({
      requetes: new Map([[REQ, { label: 'Annuler la commande' }]]), champs: new Set(['ville']), bibliotheque: new Map(),
      workflows: new Map([[WF, { name: 'Accueil', graph: graphe([]) }]]), serveurs: new Map([['src-1', { label: 'Boutique' }]]),
    }),
    requetes: { parId: async (_t, id) => (id === REQ ? { id: REQ, sourceId: 's1', methode: 'DELETE', variables: [] } : null) },
    champs: async () => ['ville'],
    outils: {
      ajouterMaisonPourMba: async (...args) => {
        gestes.push({ geste: 'creerMaison', args });
        const def = args[2] as { name: string; title: string; description: string; nePasUtiliser: string; cible: Record<string, unknown> };
        const id = '66666666-6666-4666-8666-666666666666';
        outils.push(complet({ id, name: def.name, title: def.title, description: def.description, nePasUtiliser: def.nePasUtiliser, binding: def.cible }));
        return { id };
      },
      patchMaisonPourMba: async (...args) => { gestes.push({ geste: 'modifierMaison', args }); return { id: args[2] as string }; },
      retirerDeMba: async (...args) => { gestes.push({ geste: 'retirer', args }); return args[2] === OUTIL ? 'supprime' : 'introuvable'; },
    },
    creerConnecteur: async (...args) => {
      gestes.push({ geste: 'creerConnecteur', args });
      const id = '77777777-7777-4777-8777-777777777777';
      outils.push(complet({ id, origin: 'http', name: 'annuler_commande', binding: undefined, sourceId: 's1', requestId: REQ, risk: 'irreversible' }));
      return { id };
    },
    modifierConnecteur: async (...args) => { gestes.push({ geste: 'modifierConnecteur', args }); return { id: args[2] as string }; },
    reactiver: async (...args) => { gestes.push({ geste: 'reactiver', args }); return args[2] === OUTIL; },
    workflow: async (_t, id) => (id === WF ? { name: 'Accueil', graph: graphe([]) } : null),
    blocs: async (_t, id) => (id === WF ? [{ workflowId: WF, scenario: 'Accueil', code: CODE, nom: 'Brochure', type: 'quick_message', envoyable: true, raison: null }] : []),
    bibliotheque: async () => [bibliotheque({}), bibliotheque({ id: OUTIL, origin: 'mba' })],
    offrables: async () => [bibliotheque({})],
    serveurs: async () => new Map([['src-1', { label: 'Boutique' }]]),
    proposerMcp: async (...args) => { gestes.push({ geste: 'proposerMcp', args }); return { ok: true }; },
    ...o.over,
  };
  const deps = {
    mbaOutils,
    agentMeta: {
      repo: { getTenantPhoneNumberId: async (t: string) => (t === T ? numero : null) },
      meta: { mbaClientForTenant: async () => { if (o.dialog360) throw new CompteChez360dialog('waba-1'); return {}; } },
    },
    reglerMbaHandoff: async (t: string, mode: string) => { modes.push([t, mode]); return { appliqueChezMeta: o.appliqueChezMeta ?? true }; },
  } as unknown as DepsMcp;
  return { deps, gestes, outils, modes };
}

async function refus(promesse: Promise<unknown>): Promise<RefusOutil> {
  const err = await promesse.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(RefusOutil);
  return err as RefusOutil;
}

const TEXTES = { name: 'marquer_vip', title: 'Marquer VIP', description: 'Quand le client le demande.', do_not_use: 'Jamais sans demande.' };
const MOTS = { name: 'marquer_vip', title: 'Marquer VIP', description: 'Quand le client le demande.', nePasUtiliser: 'Jamais sans demande.' };

describe('la liste de l’onglet et ce qu’on peut y ajouter', () => {
  it('list_meta_agent_tools rend chaque outil dans les mots de Claude, avec sa cible et son risque', async () => {
    const b = banc();
    expect(await outil('list_meta_agent_tools').executer(b.deps, T, {}, null)).toEqual({
      tools: [{
        tool_id: OUTIL, name: 'marquer_vip', title: 'Marquer VIP', description: 'Quand le client le demande.', do_not_use: 'Jamais sans demande.',
        active: true, type: 'tag', target: { type: 'tag', tag: 'vip' }, risk: 'write', target_missing: null, also_used_by: [], publishable: true,
      }],
    });
  });

  it('sans numéro, chaque outil de l’onglet refuse en le disant, sans rien lire ni écrire', async () => {
    const b = banc({ numero: null });
    for (const [nom, args] of [
      ['list_meta_agent_tools', {}], ['list_meta_agent_mcp_tools', {}], ['add_meta_agent_mcp_tool', { tool_id: MCP }],
      ['add_meta_agent_tool', { ...TEXTES, target: { type: 'tag', tag: 'vip' } }], ['update_meta_agent_tool', { tool_id: OUTIL, title: 'x' }],
      ['delete_meta_agent_tool', { tool_id: OUTIL }], ['reactivate_meta_agent_tool', { tool_id: OUTIL }],
    ] as const) {
      const r = await refus(outil(nom).executer(b.deps, T, args, PERSONNE));
      expect([r.code, r.message.includes('start_whatsapp_connection')], nom).toEqual(['conflict', true]);
    }
    expect(b.gestes).toEqual([]);
  });

  it('les blocs envoyables d’un scénario, et le refus d’un identifiant qui n’en est pas un', async () => {
    const b = banc();
    expect(await outil('list_meta_agent_tool_blocks').executer(b.deps, T, { workflow_id: WF }, null)).toEqual({
      blocks: [{ workflow_id: WF, scenario: 'Accueil', block_code: CODE, name: 'Brochure', type: 'quick_message', sendable: true, reason: null }],
    });
    const r = await refus(outil('list_meta_agent_tool_blocks').executer(b.deps, T, { workflow_id: 'accueil' }, null));
    expect([r.code, r.message]).toEqual(['invalid_args', 'choisissez d’abord un scénario']);
  });

  it('les outils MCP proposables, avec leur serveur et les agents IA qui s’en servent déjà', async () => {
    const b = banc();
    expect(await outil('list_meta_agent_mcp_tools').executer(b.deps, T, {}, null)).toEqual({
      tools: [{ tool_id: MCP, name: 'chercher_commande', title: 'Chercher une commande', description: 'Retrouve une commande.', server: 'Boutique', risk: 'read', also_used_by: ['Audencia'] }],
    });
  });
});

describe('add_meta_agent_tool : la cible fixée par l’administrateur, validée par l’onglet', () => {
  it('🔴 un tag devient un geste maison au nom de la personne connectée, et l’outil créé se relit', async () => {
    const b = banc();
    const r = await outil('add_meta_agent_tool').executer(b.deps, T, { ...TEXTES, target: { type: 'tag', tag: 'vip' } }, PERSONNE) as { tool: Record<string, unknown> };
    expect(b.gestes).toEqual([{ geste: 'creerMaison', args: [T, PN, { ...MOTS, cible: { handler: 'tag_fixe', tag: 'vip' } }, MOI] }]);
    expect(r.tool).toMatchObject({ tool_id: '66666666-6666-4666-8666-666666666666', type: 'tag', target: { type: 'tag', tag: 'vip' }, active: true });
  });

  it('un champ avec ses valeurs, un bloc envoyable, un scénario publié : chacun devient sa cible', async () => {
    const b = banc();
    const a = outil('add_meta_agent_tool');
    await a.executer(b.deps, T, { ...TEXTES, name: 'ville', target: { type: 'champ', field: 'ville', values: ['Paris', 'Lyon'] } }, PERSONNE);
    await a.executer(b.deps, T, { ...TEXTES, name: 'brochure', target: { type: 'bloc', workflow_id: WF, block_code: CODE } }, PERSONNE);
    await a.executer(b.deps, T, { ...TEXTES, name: 'accueil', target: { type: 'scenario', workflow_id: WF } }, PERSONNE);
    expect(b.gestes.map((g) => (g.args[2] as { cible: unknown }).cible)).toEqual([
      { handler: 'champ_fixe', champ: 'ville', valeurs: ['Paris', 'Lyon'] },
      { handler: 'bloc_fixe', workflowId: WF, code: CODE },
      { handler: 'scenario_fixe', workflowId: WF },
    ]);
  });

  it('🔴 un connecteur tient son risque de la méthode de sa requête, jamais de l’appelant', async () => {
    const b = banc();
    await outil('add_meta_agent_tool').executer(b.deps, T, { ...TEXTES, name: 'annuler', target: { type: 'connecteur', request_id: REQ } }, PERSONNE);
    expect(b.gestes).toEqual([{
      geste: 'creerConnecteur',
      args: [T, PN, { name: 'annuler', title: 'Marquer VIP', description: 'Quand le client le demande.', nePasUtiliser: 'Jamais sans demande.', sourceId: 's1', requestId: REQ, risk: 'irreversible' }, MOI],
    }]);
    const r = await refus(outil('add_meta_agent_tool').executer(b.deps, T, { ...TEXTES, target: { type: 'connecteur', request_id: '99999999-9999-4999-8999-999999999999' } }, PERSONNE));
    expect([r.code, r.message]).toEqual(['not_found', 'requête introuvable']);
  });

  it('les refus de l’onglet, aux mots de l’écran : champ inconnu, bloc qui attend une réponse, scénario absent, nom pris, source éteinte', async () => {
    const a = outil('add_meta_agent_tool');
    const champ = await refus(a.executer(banc().deps, T, { ...TEXTES, target: { type: 'champ', field: 'pointure' } }, PERSONNE));
    expect([champ.code, champ.message]).toEqual(['invalid_args', 'le champ « pointure » n’existe pas dans le mini-CRM']);
    const reponse = banc({ over: { workflow: async () => ({ name: 'Accueil', graph: graphe(['Oui']) }) } });
    expect((await refus(a.executer(reponse.deps, T, { ...TEXTES, target: { type: 'bloc', workflow_id: WF, block_code: CODE } }, PERSONNE))).message).toContain('Lancer un scénario');
    const absent = await refus(a.executer(banc().deps, T, { ...TEXTES, target: { type: 'scenario', workflow_id: '99999999-9999-4999-8999-999999999999' } }, PERSONNE));
    expect(absent.message).toBe('ce scénario n’existe pas');
    const pris = banc({ over: { outils: { ajouterMaisonPourMba: async () => { throw new NomOutilDejaPris('consommateur'); }, patchMaisonPourMba: async () => null, retirerDeMba: async () => 'introuvable' } } });
    expect((await refus(a.executer(pris.deps, T, { ...TEXTES, target: { type: 'tag', tag: 'vip' } }, PERSONNE))).code).toBe('conflict');
    const eteinte = banc({ over: { creerConnecteur: async () => { throw new OutilNonActivable('la source de ce connecteur est désactivée'); } } });
    const r = await refus(a.executer(eteinte.deps, T, { ...TEXTES, target: { type: 'connecteur', request_id: REQ } }, PERSONNE));
    expect([r.code, r.message]).toEqual(['conflict', 'la source de ce connecteur est désactivée']);
  });

  it('la cible se lit forme par forme : une clé d’une autre forme est refusée, jamais ignorée', async () => {
    const b = banc();
    const a = outil('add_meta_agent_tool');
    const cas: Array<[unknown, string]> = [
      [{ type: 'tag' }, 'target.tag requis avec le type tag'],
      [{ type: 'tag', tag: 'vip', values: ['a'] }, 'target.values : sans objet avec le type tag'],
      [{ type: 'bloc', workflow_id: WF }, 'target.block_code requis avec le type bloc'],
      [{ type: 'mcp' }, `target.type : ${TYPES_SAISISSABLES.join(', ')}`],
      ['vip', 'paramètre « target » : un objet { type, … }'],
      [{ type: 'tag', tag: 5 }, 'target.tag : un texte'],
      [{ type: 'champ', field: 'ville', values: null }, 'target.values : une liste de textes'],
    ];
    for (const [target, message] of cas) {
      const r = await refus(a.executer(b.deps, T, { ...TEXTES, target }, PERSONNE));
      expect([r.code, r.message], JSON.stringify(target)).toEqual(['invalid_args', message]);
    }
    expect(b.gestes).toEqual([]);
  });

  it('les mots, à leurs bornes ; un nom hors du format est refusé par le schéma de l’onglet ; sans personne, rien', async () => {
    const b = banc();
    const a = outil('add_meta_agent_tool');
    const tag = { type: 'tag', tag: 'vip' };
    expect((await refus(a.executer(b.deps, T, { ...TEXTES, name: 'x'.repeat(65), target: tag }, PERSONNE))).message).toContain('64 caractères au plus');
    expect((await refus(a.executer(b.deps, T, { ...TEXTES, title: ' ', target: tag }, PERSONNE))).message).toContain('« title » requis');
    expect((await refus(a.executer(b.deps, T, { ...TEXTES, do_not_use: 'é'.repeat(2001), target: tag }, PERSONNE))).message).toContain('2000 caractères au plus');
    expect((await refus(a.executer(b.deps, T, { ...TEXTES, name: 'Marquer VIP', target: tag }, PERSONNE))).message).toContain('nom technique au format');
    expect((await refus(a.executer(b.deps, T, { ...TEXTES, target: tag }, null))).code).toBe('forbidden');
    expect(b.gestes).toEqual([]);
  });

  it('🔴 une relecture en panne après l’écriture ne la fait pas passer pour ratée : l’outil créé, rendu à null', async () => {
    const b = banc({ over: { lister: async () => { throw new Error('base indisponible'); } } });
    expect(await outil('add_meta_agent_tool').executer(b.deps, T, { ...TEXTES, target: { type: 'tag', tag: 'vip' } }, PERSONNE)).toEqual({ tool: null });
    expect(b.gestes.map((g) => g.geste)).toEqual(['creerMaison']);
  });

  it('🔴 le schéma annoncé porte les bornes de l’onglet, et une forme par type que la route accepte', () => {
    const e = outil('add_meta_agent_tool').entree.properties;
    expect(e.name).toMatchObject({ minLength: 1, maxLength: 64, pattern: '^[a-z0-9_]{1,64}$' });
    expect(e.title).toMatchObject({ minLength: 1, maxLength: BORNES_OUTIL_MBA.titre });
    expect([e.description?.maxLength, e.do_not_use?.maxLength]).toEqual([BORNES_OUTIL_MBA.texte, BORNES_OUTIL_MBA.texte]);
    const formes = e.target!.oneOf!;
    const typeDe = (f: Omit<ProprieteEntree, 'description'>) => f.properties!.type!.enum![0];
    expect(formes.map(typeDe)).toEqual([...TYPES_SAISISSABLES]);
    const forme = (t: string) => formes.find((f) => typeDe(f) === t)!.properties!;
    expect(forme('tag').tag).toMatchObject({ maxLength: BORNES_OUTIL_MBA.tag });
    expect(forme('champ').field).toMatchObject({ maxLength: BORNES_OUTIL_MBA.champ });
    expect(forme('champ').values).toMatchObject({ maxItems: BORNES_OUTIL_MBA.valeurs, items: { maxLength: BORNES_OUTIL_MBA.valeur } });
    expect(outil('add_meta_agent_tool').description).toContain('a message sent cannot be recalled');
    expect(outil('add_meta_agent_tool').description).toContain('"To send"');
  });
});

describe('corriger, retirer, rallumer, donner un outil MCP', () => {
  it('update_meta_agent_tool ne change que les champs donnés ; une cible donnée remplace la cible entière', async () => {
    const b = banc();
    const u = outil('update_meta_agent_tool');
    await u.executer(b.deps, T, { tool_id: OUTIL, title: 'Client VIP' }, PERSONNE);
    await u.executer(b.deps, T, { tool_id: OUTIL, target: { type: 'champ', field: 'ville' } }, PERSONNE);
    expect(b.gestes).toEqual([
      { geste: 'modifierMaison', args: [T, PN, OUTIL, { title: 'Client VIP' }] },
      { geste: 'modifierMaison', args: [T, PN, OUTIL, { cible: { handler: 'champ_fixe', champ: 'ville', valeurs: [] } }] },
    ]);
    expect((await refus(u.executer(b.deps, T, { tool_id: OUTIL }, PERSONNE))).message).toBe('rien à corriger');
  });

  it('les aiguillages de l’onglet : un outil MCP se règle ailleurs, un connecteur garde son appel, un maison ne devient pas un connecteur', async () => {
    const u = outil('update_meta_agent_tool');
    const mcp = banc({ over: { lister: async () => [complet({ origin: 'mcp' })] } });
    expect((await refus(u.executer(mcp.deps, T, { tool_id: OUTIL, title: 'x' }, PERSONNE))).message).toBe('un outil MCP se règle dans Connecteurs MCP');
    const connecteur = banc({ over: { lister: async () => [complet({ origin: 'http', binding: undefined, requestId: REQ })] } });
    expect((await refus(u.executer(connecteur.deps, T, { tool_id: OUTIL, target: { type: 'tag', tag: 'vip' } }, PERSONNE))).message)
      .toBe('pour changer d’appel, créez un autre outil');
    await u.executer(connecteur.deps, T, { tool_id: OUTIL, description: 'Annule une commande.' }, PERSONNE);
    expect(connecteur.gestes).toEqual([{ geste: 'modifierConnecteur', args: [T, PN, OUTIL, { description: 'Annule une commande.' }] }]);
    const b = banc();
    expect((await refus(u.executer(b.deps, T, { tool_id: OUTIL, target: { type: 'connecteur', request_id: REQ } }, PERSONNE))).message)
      .toBe('un outil maison ne devient pas un connecteur');
    const inconnu = await refus(u.executer(b.deps, T, { tool_id: '99999999-9999-4999-8999-999999999999', title: 'x' }, PERSONNE));
    expect([inconnu.code, inconnu.message]).toEqual(['not_found', 'outil introuvable']);
  });

  it('🔴 depuis Claude, un outil qui envoie au client ne change pas de cible, et aucun outil ne le devient', async () => {
    const u = outil('update_meta_agent_tool');
    const reciblage = 'depuis une IA connectée, un outil qui envoie au client (bloc ou scénario) ne change pas de cible, et un outil ne devient pas un tel outil : déjà envoyé chez Meta, il agirait aussitôt dans les conversations. Créez un autre outil (add_meta_agent_tool), qui attend l’envoi, ou changez la cible dans l’onglet Outils de la console';
    const b = banc();
    for (const target of [{ type: 'scenario', workflow_id: WF }, { type: 'bloc', workflow_id: WF, block_code: CODE }]) {
      const r = await refus(u.executer(b.deps, T, { tool_id: OUTIL, target }, PERSONNE));
      expect([r.code, r.message], target.type).toEqual(['conflict', reciblage]);
    }
    const scenario = banc({ over: { lister: async () => [complet({ binding: { handler: 'scenario_fixe', workflowId: WF } })] } });
    expect((await refus(u.executer(scenario.deps, T, { tool_id: OUTIL, target: { type: 'tag', tag: 'vip' } }, PERSONNE))).message).toBe(reciblage);
    // Ses mots, eux, se corrigent : ils n'atteignent Meta qu'à l'envoi.
    await u.executer(scenario.deps, T, { tool_id: OUTIL, title: 'Accueil' }, PERSONNE);
    expect([...b.gestes, ...scenario.gestes]).toEqual([{ geste: 'modifierMaison', args: [T, PN, OUTIL, { title: 'Accueil' }] }]);
  });

  it('🔴 depuis Claude, un outil bloc ou scénario ne se rallume pas', async () => {
    const bloc = banc({ over: { lister: async () => [complet({ binding: { handler: 'bloc_fixe', workflowId: WF, code: CODE } })] } });
    const r = await refus(outil('reactivate_meta_agent_tool').executer(bloc.deps, T, { tool_id: OUTIL }, PERSONNE));
    expect([r.code, r.message]).toEqual(['conflict', 'depuis une IA connectée, un outil qui envoie au client (bloc ou scénario) ne se rallume pas : déjà envoyé chez Meta, il enverrait aussitôt. Rallumez-le dans l’onglet Outils de la console']);
    expect(bloc.gestes).toEqual([]);
  });

  it('delete_meta_agent_tool dit si la définition est partie avec, et refuse un outil inconnu', async () => {
    const b = banc();
    expect(await outil('delete_meta_agent_tool').executer(b.deps, T, { tool_id: OUTIL }, PERSONNE)).toEqual({ deleted: OUTIL, definition_deleted: true });
    const partage = banc({ over: { outils: { ajouterMaisonPourMba: async () => null, patchMaisonPourMba: async () => null, retirerDeMba: async () => 'detache' } } });
    expect(await outil('delete_meta_agent_tool').executer(partage.deps, T, { tool_id: OUTIL }, PERSONNE)).toEqual({ deleted: OUTIL, definition_deleted: false });
    expect((await refus(outil('delete_meta_agent_tool').executer(b.deps, T, { tool_id: '99999999-9999-4999-8999-999999999999' }, PERSONNE))).code).toBe('not_found');
  });

  it('reactivate_meta_agent_tool rallume au nom de la personne ; un outil non activable dit pourquoi', async () => {
    const b = banc();
    await outil('reactivate_meta_agent_tool').executer(b.deps, T, { tool_id: OUTIL }, PERSONNE);
    expect(b.gestes).toEqual([{ geste: 'reactiver', args: [T, PN, OUTIL, MOI] }]);
    const mort = banc({ over: { reactiver: async () => { throw new OutilNonActivable('le serveur MCP de cet outil ne répond plus'); } } });
    expect((await refus(outil('reactivate_meta_agent_tool').executer(mort.deps, T, { tool_id: OUTIL }, PERSONNE))).message).toBe('le serveur MCP de cet outil ne répond plus');
  });

  it('add_meta_agent_mcp_tool donne un outil de la bibliothèque, et la porte du catalogue dit ses refus', async () => {
    const b = banc();
    await outil('add_meta_agent_mcp_tool').executer(b.deps, T, { tool_id: MCP }, PERSONNE);
    expect(b.gestes).toEqual([{ geste: 'proposerMcp', args: [T, PN, MCP, MOI] }]);
    // Un outil maison de la bibliothèque ne passe pas par ici.
    expect((await refus(outil('add_meta_agent_mcp_tool').executer(b.deps, T, { tool_id: OUTIL }, PERSONNE))).message).toBe('outil MCP introuvable');
    const deja = banc({ over: { proposerMcp: async () => ({ ok: false, refus: 'deja_rattache' }) } });
    const r = await refus(outil('add_meta_agent_mcp_tool').executer(deja.deps, T, { tool_id: MCP }, PERSONNE));
    expect([r.code, r.message]).toEqual(['conflict', 'cet outil est déjà donné à cet agent']);
  });
});

describe('set_meta_agent_hand_off_mode : la fonction de l’onglet Activation', () => {
  it('enregistre le mode puis l’applique chez Meta, et dit ce qui s’est passé chez Meta', async () => {
    const b = banc();
    const s = outil('set_meta_agent_hand_off_mode');
    expect(await s.executer(b.deps, T, { mode: 'business_hours' }, PERSONNE)).toEqual({ mode: 'business_hours', at_meta: 'applied' });
    expect(b.modes).toEqual([[T, 'business_hours']]);
    expect(await s.executer(banc({ appliqueChezMeta: false }).deps, T, { mode: 'never' }, PERSONNE)).toEqual({ mode: 'never', at_meta: 'not_applied' });
    // Sans numéro, la fonction rend « appliqué » faute d'agent à régler : l'outil dit la vraie raison.
    expect(await s.executer(banc({ numero: null }).deps, T, { mode: 'always' }, PERSONNE)).toEqual({ mode: 'always', at_meta: 'no_number' });
  });

  it('un numéro relié par 360dialog : la phrase des autres outils, et rien d’enregistré', async () => {
    const b = banc({ dialog360: true });
    const r = await refus(outil('set_meta_agent_hand_off_mode').executer(b.deps, T, { mode: 'never' }, PERSONNE));
    expect([r.code, r.message]).toEqual(['conflict', 'Cette fonction n’est pas disponible pour un numéro relié par 360dialog.']);
    expect(b.modes).toEqual([]);
  });

  it('refuse un mode inconnu et sans personne, sans rien enregistrer', async () => {
    const b = banc();
    const s = outil('set_meta_agent_hand_off_mode');
    expect((await refus(s.executer(b.deps, T, { mode: 'parfois' }, PERSONNE))).code).toBe('invalid_args');
    expect((await refus(s.executer(b.deps, T, { mode: 'never' }, null))).code).toBe('forbidden');
    expect(b.modes).toEqual([]);
  });
});

describe('🔴 le câblage : les outils de Claude reçoivent les MÊMES objets que les routes', () => {
  it('l’onglet Outils et le mode de passage, chacun nommé une fois et donné aux deux portes', () => {
    const index = readFileSync(resolve(__dirname, '../src/index.ts'), 'utf8');
    expect(index.split('const depsMbaOutils: MbaOutilsDeps = {').length - 1, 'une seule construction de l’onglet').toBe(1);
    expect(index.split('mbaOutils: depsMbaOutils,').length - 1, 'les routes et le serveur MCP').toBe(2);
    expect(index.split('const reglerMbaHandoff = ').length - 1, 'une seule fonction du mode de passage').toBe(1);
    expect(index.split(/\n\s+reglerMbaHandoff,\n/).length - 1, 'la route des réglages et le serveur MCP').toBe(2);
  });
});
