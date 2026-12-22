import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { OUTILS, type DepsMcp, type ProprieteEntree } from '../src/mcp/outils';
import { refusDesClesInconnues } from '../src/mcp/serveur';
import {
  NomOutilDejaPris, OutilNonActivable, type AutonomieTombee, type OptionsDePatch, type OutilComplet, type OutilCorrige, type PatchOutil,
  type Rattachement, type RisqueOutil,
} from '../src/agent/catalog';
import type { AgentComplet, SortieAgent } from '../src/agent/agent-store';
import { ficheVide } from '../src/agent/fiche';
import { cibleOutilAgentSchema, outilMaison, paramsInitiaux, type CibleOutilAgent } from '../src/agent/outils-maison';
import { BORNES_ENCHAINEMENT, CLE_CHAMP_DEMANDE_RE, CLES_RESERVEES, risqueDeLEnchainement } from '../src/agent/enchainement';
import { CIBLE_REQUISE, OUTILS_A_CIBLE } from '../src/agent/reglages';
import { aplatir, ecarts } from './parite/schemas';
import { SANS_MCP } from './outils-mcp';
import { AUCUN_GESTE } from './gestes';
import { DROITS } from '../src/offres/offres';
import { corpsRefusFonction } from '../src/offres/refus';

/**
 * L'AGENT IA ET SES OUTILS DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraisons 7g-2 et 7g-3, plan
 * `docs/superpowers/plans/2026-11-26-csm-lot1-i-reste-du-lot.md`).
 *
 * Ce que ces tests tiennent :
 *  1. `add_agent_tool` pose par la pose de la route (`ajouterOutilDAgent`) : un faux CATALOGUE (le dépôt, dont les méthodes
 *     lisent `this`) note ce qu'il reçoit ; la cible saisie arrive sous les noms de la route, et rien n'est écrit sur un
 *     refus ;
 *  2. `update_agent_tool` juge toute la correction avant d'écrire, corrige par la correction de la route
 *     (`modifierOutilDAgent`), et 🔴 RETIRE l'autonomie d'un outil irréversible qui agit seul quand il le réécrit, chez tous
 *     ses agents, dans l'écriture même de la correction (relecture de la 7g-3 : le faux catalogue joue la CTE `autonomie`) ;
 *  3. `get_agent` résume chaque outil, et rend un outil en entier avec `tool_id`, ce que le modèle en voit compris ;
 *  4. 🔴 la parité des bornes des cibles imbriquées : la route lit la cible sans schéma (`z.unknown()`), sous le handler de
 *     l'outil, donc `tests/parite-champs.test.ts` ne la voit pas ; elle est comparée ici, sorte par sorte, par la même mise à
 *     plat (`tests/parite/schemas.ts`).
 */
const T = 't1';
const AGENT = '00000000-0000-4000-8000-0000000000a1';
const WF = '00000000-0000-4000-8000-0000000000c1';
/** Un scénario d'un autre espace : la garde d'isolation de l'écriture n'écrit rien (`SCENARIOS_DE_L_ESPACE`). */
const WF_AILLEURS = '00000000-0000-4000-8000-0000000000c9';
const CODE = 'nod_t1_01HZX5Y6Z7A8B9C0D1E2F3G4H5';
const MOI = { userId: 'u1', autorisationId: 'aut-1' };
const SORTIES: SortieAgent[] = [{ code: 'rdv_pris', label: 'Rendez-vous pris' }];
const ident = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const outil = (nom: string) => {
  const o = OUTILS.find((x) => x.nom === nom);
  if (!o) throw new Error(`outil absent : ${nom}`);
  return o;
};

/** Un outil posé sur l'agent : maison par défaut, inactif, d'écriture. */
function pose(n: number, binding: Record<string, unknown>, sur: Partial<OutilComplet> = {}): OutilComplet {
  const handler = String(binding.handler ?? '');
  const modele = outilMaison(handler);
  return {
    ...SANS_MCP, ...AUCUN_GESTE(),
    id: ident(n), tenantId: T, origin: 'mba', name: `outil_${n}`, title: modele?.titre.fr ?? `Outil ${n}`,
    description: modele?.description.fr ?? 'Quand le contact le demande.', nePasUtiliser: modele?.nePasUtiliser.fr ?? '',
    params: modele ? paramsInitiaux(modele) : [], binding, sourceId: null, requestId: null, nature: 'integre', outputPaths: [],
    risk: modele?.risk ?? 'write', timeoutMs: 8000, maxBytes: 16384, autonome: false, actif: false, activeLe: null,
    autonomeLe: null, inappelable: null, ...sur,
  };
}

interface Pose { handler: string; name: string; cible: CibleOutilAgent | null; risk: RisqueOutil; title: string }

/** Le dépôt des outils d'un agent (`PgToolCatalog`), réduit à ce que les outils de 7g-2 et 7g-3 lui demandent. */
class FauxCatalogue {
  readonly appels: string[] = [];
  readonly poses: Pose[] = [];
  readonly corrections: PatchOutil[] = [];
  /** Une cible qui ferait entrer un outil ACTIF dans le camp opposé à un autre : la base la refuse (`src/agent/camp.ts`). */
  campRefuse: string | null = null;
  /** Une activation que le camp refuse (« Qualifier et transférer » à côté de « Passer la main »). */
  activationRefusee: string | null = null;
  constructor(readonly outils: OutilComplet[]) {}
  /** Les outils des AUTRES agents de l'espace : un connecteur partagé y a sa propre autonomie, cochée agent par agent. */
  readonly autresAgents = new Map<string, OutilComplet[]>();
  private noter(...parts: unknown[]) { this.appels.push(parts.map(String).join(':')); }
  /** Comme Postgres : un identifiant qui n'est pas un uuid fait lever la requête (22P02), jamais un « introuvable ». */
  private delAgent(tenant: string, agentId: string): boolean {
    if (!/^[0-9a-f-]{36}$/.test(agentId)) throw new Error('22P02 : invalid input syntax for type uuid');
    return tenant === T && agentId === AGENT;
  }
  /** Les outils d'un agent de l'espace, celui de l'appel ou un autre ; `null` hors de l'espace. */
  private outilsDe(tenant: string, agentId: string): OutilComplet[] | null {
    if (this.delAgent(tenant, agentId)) return this.outils;
    return tenant === T ? this.autresAgents.get(agentId) ?? null : null;
  }
  async listToutes(tenant: string, agentId: string): Promise<OutilComplet[]> {
    this.noter('lister', tenant);
    return this.outilsDe(tenant, agentId) ?? [];
  }
  async ajouter(tenant: string, agentId: string, o: Pose & { description: string; nePasUtiliser: string; params: unknown }): Promise<OutilComplet | null> {
    this.noter('ajouter', tenant, o.handler);
    // Comme la garde d'isolation : l'agent ET le scénario de la cible sont de l'espace, sinon aucune ligne.
    const deLEspace = this.delAgent(tenant, agentId);
    // Comme l'index : un nom déjà porté par un outil de cet agent est refusé.
    if (this.outils.some((x) => x.name === o.name)) throw new NomOutilDejaPris('agent');
    if (!deLEspace || JSON.stringify(o.cible ?? {}).includes(WF_AILLEURS)) return null;
    this.poses.push({ handler: o.handler, name: o.name, cible: o.cible, risk: o.risk, title: o.title });
    const neuf = pose(100 + this.outils.length, { ...(o.cible ?? { handler: o.handler }) }, {
      name: o.name, title: o.title, description: o.description, nePasUtiliser: o.nePasUtiliser, params: o.params, risk: o.risk,
    });
    this.outils.push(neuf);
    return neuf;
  }
  /** Les options de chaque correction : `retirerAutonomie` quand Claude réécrit l'outil (relecture de la 7g-3). */
  readonly optionsDesCorrections: OptionsDePatch[] = [];
  /** Le libellé de chaque agent, que le `returning` de la CTE rend avec l'autonomie tombée. */
  readonly labels = new Map<string, string | null>([[AGENT, 'Conseiller']]);
  async patch(tenant: string, agentId: string, outilId: string, patch: PatchOutil, options: OptionsDePatch = {}): Promise<OutilCorrige | null> {
    this.noter('corriger', tenant, outilId);
    this.corrections.push(patch);
    this.optionsDesCorrections.push(options);
    if (this.campRefuse !== null) throw new OutilNonActivable(this.campRefuse);
    if (patch.name !== undefined && this.outils.some((x) => x.name === patch.name && x.id !== outilId)) throw new NomOutilDejaPris('consommateur');
    const i = this.outils.findIndex((x) => x.id === outilId);
    if (!this.delAgent(tenant, agentId) || i < 0 || JSON.stringify(patch.cible ?? {}).includes(WF_AILLEURS)) return null;
    const avant = this.outils[i]!;
    const { cible, enums: _enums, ...reste } = patch;
    const apres: OutilComplet = { ...avant, ...reste, ...(cible ? { binding: { ...cible } } : {}) };
    // Comme la base : le risque d'un enchaînement suit ses étapes.
    if (cible?.handler === 'enchainer') apres.risk = risqueDeLEnchainement(cible.etapes);
    // Comme la CTE `autonomie` de `patchConsommateur` : sur un outil irréversible après l'écriture, l'autonomie TOMBE quand
    // le risque vient de monter, ou quand l'appelant réécrit l'outil, chez TOUS ses agents, et le `returning` les nomme.
    const tombee: AutonomieTombee[] = [];
    if (apres.risk === 'irreversible' && (avant.risk !== 'irreversible' || options.retirerAutonomie === true)) {
      if (apres.autonome) {
        apres.autonome = false;
        tombee.push({ agentId: AGENT, label: this.labels.get(AGENT) ?? null, outil: apres.name });
      }
      for (const [autre, outils] of this.autresAgents) {
        const j = outils.findIndex((x) => x.id === outilId);
        if (j < 0 || !outils[j]!.autonome) continue;
        outils[j] = { ...outils[j]!, autonome: false };
        tombee.push({ agentId: autre, label: this.labels.get(autre) ?? null, outil: apres.name });
      }
    }
    this.outils[i] = apres;
    return { ...apres, autonomieTombee: tombee };
  }
  async activer(tenant: string, agentId: string, outilId: string, actif: boolean, par: string): Promise<OutilComplet | null> {
    this.noter('activer', tenant, outilId, actif, par);
    if (actif && this.activationRefusee !== null) throw new OutilNonActivable(this.activationRefusee);
    const i = this.outils.findIndex((x) => x.id === outilId);
    if (!this.delAgent(tenant, agentId) || i < 0) return null;
    this.outils[i] = { ...this.outils[i]!, actif, activeLe: actif ? '2026-12-01T10:00:00.000Z' : null };
    return this.outils[i]!;
  }
  async autonomie(tenant: string, agentId: string, outilId: string, autonome: boolean, par: string): Promise<OutilComplet | null> {
    this.noter('autonomie', tenant, outilId, autonome, par, ...(agentId === AGENT ? [] : ['chez', agentId]));
    const outils = this.outilsDe(tenant, agentId);
    const i = outils?.findIndex((x) => x.id === outilId) ?? -1;
    if (outils === null || i < 0) return null;
    outils[i] = { ...outils[i]!, autonome };
    return outils[i]!;
  }
  /** La bibliothèque de l'espace : ses définitions partagées (connecteurs, outils MCP) et les agents qui s'en servent. */
  readonly bibliotheque: Array<{ id: string; consommateurs: Array<{ agentId: string | null; agentLabel: string | null }> }> = [];
  async listCatalogue(tenant: string) { this.noter('catalogue', tenant); return tenant === T ? this.bibliotheque : []; }
  async offrablesPour() { return []; }
  async rattacher(tenant: string, _agentId: string, outilId: string): Promise<Rattachement> {
    this.noter('rattacher', tenant, outilId);
    return { ok: true };
  }
  async detacher(): Promise<boolean> { throw new Error('detacher ne devrait pas être appelée'); }
}

function monter(outils: OutilComplet[] = [], sorties: SortieAgent[] = SORTIES) {
  const catalogue = new FauxCatalogue(outils);
  const agent: AgentComplet = {
    id: AGENT, label: 'Conseiller', status: 'draft', mentionIa: 'Vous échangez avec un assistant automatique.', modele: 'modele',
    maxTours: 8, maxAppelsOutils: 12, budgetMicroEur: 30_000, inactiviteMinutes: 30, contactInconnu: 'lecture_seule',
    transfertMode: null, contenu: { ...ficheVide(), objectif: 'Aider.', sorties }, ficheVersion: 2,
  };
  const deps = {
    // Le câblage de l'onglet Outils (`depsOutilsAgent`) : le dépôt, et les règles d'arrêt de la fiche.
    branchementAppels: {
      outils: catalogue, requetes: { parId: async () => null },
      sortiesDeLAgent: async (t: string, a: string) => (t === T && a === AGENT ? sorties : null),
    },
    bibliothequeOutils: catalogue,
    // L'offre de l'espace : la console y est ouverte (un refus renvoie vers elle) ; un test de la formule Free la remplace.
    offres: { offreDe: async () => ({ offre: 'entreprise', droits: DROITS.entreprise, retourEnBaseLe: null, agence: null }) },
    // Les scénarios de l'espace, tels que l'API les lit : la version PUBLIÉE de WF porte le bloc CODE (relecture de la 7g-3).
    scenariosApi: {
      scenarios: {
        lireParApi: async (t: string, ref: string) => (t === T && ref === WF
          ? { id: WF, code: 'scn_t1_relance', name: 'Relance', origine: 'api', graph: { nodes: [{ id: 'n1', type: 'message', position: { x: 0, y: 0 }, data: { code: CODE } }], edges: [] }, draftGraph: null }
          : null),
      },
    },
    agentIa: {
      gestion: {
        agents: { complet: async (t: string, id: string) => (t === T && id === AGENT ? agent : null) },
        etatPourLint: async () => ({ fiche: agent.contenu, fichesConnaissance: 3, outilsActifs: 1, handlersActifs: [], outilsMcpDebranches: [] }),
        modelesProposes: async () => [],
      },
      outils: catalogue,
      reglages: { get: async () => ({ agentTransfertMode: null, businessHours: {}, timezone: 'Europe/Paris' }) },
    },
  } as unknown as DepsMcp;
  return { deps, catalogue };
}

const refusDe = (p: Promise<unknown>) => p.then(() => { throw new Error('refus attendu'); }, (e: unknown) => e as { code: string; message: string });

describe('poser un outil à cible depuis Claude (B10, livraison 7g-3, add_agent_tool)', () => {
  const CAS: Array<[handler: (typeof OUTILS_A_CIBLE)[number], saisie: Record<string, unknown>, route: Record<string, unknown>, risque: RisqueOutil]> = [
    ['poser_tag', { tag: 'vip' }, { handler: 'poser_tag', tag: 'vip' }, 'write'],
    // Une liste de valeurs omise : toute valeur, comme la liste vide de l'écran.
    ['ecrire_variable', { champ: 'ville' }, { handler: 'ecrire_variable', champ: 'ville', valeurs: [] }, 'write'],
    ['envoyer_bloc', { scenario_id: WF, code: CODE }, { handler: 'envoyer_bloc', workflowId: WF, code: CODE }, 'irreversible'],
    ['lancer_scenario', { scenario_id: WF }, { handler: 'lancer_scenario', workflowId: WF }, 'irreversible'],
    ['enchainer', { etapes: [{ type: 'demander', champ: 'prenom', question: 'Ton prénom' }, { type: 'scenario', scenario_id: WF }] }, {
      handler: 'enchainer', etapes: [{ type: 'demander', champ: 'prenom', question: 'Ton prénom', valeurs: [] }, { type: 'scenario', workflowId: WF }],
    }, 'irreversible'],
    ['qualifier_transferer', { questions: [{ champ: 'campus', question: 'Ton campus', valeurs: ['Lyon', 'Paris'] }] }, {
      handler: 'qualifier_transferer', questions: [{ champ: 'campus', question: 'Ton campus', valeurs: ['Lyon', 'Paris'] }],
    }, 'write'],
  ];

  it('🔴 les six outils à cible : posés INACTIFS par la pose de la route, le modèle du catalogue, la cible sous les noms de la route', async () => {
    expect(CAS.map(([h]) => h).sort()).toEqual([...OUTILS_A_CIBLE].sort());
    for (const [handler, saisie, route, risque] of CAS) {
      const { deps, catalogue } = monter();
      const r = await outil('add_agent_tool').executer(deps, T, { agent_id: AGENT, outil: handler, cible: saisie }, MOI) as Record<string, any>;
      const modele = outilMaison(handler)!;
      expect(catalogue.poses, handler).toEqual([{ handler, name: modele.nomDefaut, cible: route, risk: risque, title: modele.titre.fr }]);
      // Rien n'est activé : un second geste, au nom de la personne.
      expect(catalogue.appels.filter((a) => a.startsWith('activer') || a.startsWith('autonomie')), handler).toEqual([]);
      expect(r.outil, handler).toMatchObject({ code: handler, nom: modele.nomDefaut, actif: false, risque, autonome: false, description: modele.description.fr });
      // La cible rendue sous les noms de la saisie : elle se renvoie telle quelle à update_agent_tool.
      expect(JSON.stringify(r.outil.cible), handler).not.toMatch(/workflowId|handler/);
      expect(r.a_savoir, handler).toMatch(/INACTIF : update_agent_tool avec enabled true/);
      expect(/irréversible/.test(r.a_savoir), handler).toBe(risque === 'irreversible');
    }
  });

  it('la bibliothèque dit où se posent les outils maison : set_agent_tools et add_agent_tool (relecture de la 7g-3)', () => {
    expect(outil('list_agent_tool_library').description).toMatch(/built-in tools are given by set_agent_tools and add_agent_tool/);
  });

  it('🔴 hors des six, rien n’est posé : les outils sûrs, l’action (son plafond de dix est à set_agent_action), « marquer urgent » (RC2)', async () => {
    const { deps, catalogue } = monter();
    for (const autre of ['terminer', 'escalader', 'declencher_action', 'marquer_urgent', 'invente', undefined]) {
      const e = await refusDe(outil('add_agent_tool').executer(deps, T, { agent_id: AGENT, outil: autre, cible: { tag: 'vip' } }, MOI));
      expect(e.code, String(autre)).toBe('invalid_args');
      expect(e.message, String(autre)).toMatch(/set_agent_tools[\s\S]*set_agent_action/);
    }
    expect(catalogue.appels).toEqual([]);
  });

  it('🔴 la cible est lue par le schéma de la route : un refus dit quoi corriger, et rien n’est écrit', async () => {
    const { deps, catalogue } = monter();
    const cas: Array<[string, unknown, RegExp]> = [
      ['poser_tag', undefined, /^cible requise : le tag à poser \(cible : un objet\)/],
      ['poser_tag', {}, /^cible requise : le tag à poser \(cible\.tag/],
      // Une clé d'une autre sorte d'outil : refusée, jamais ignorée.
      ['lancer_scenario', { scenario_id: WF, tag: 'vip' }, /tag/],
      ['envoyer_bloc', { scenario_id: 'pas-un-uuid', code: CODE }, /cible\.scenario_id/],
      ['envoyer_bloc', { scenario_id: WF, code: 'nod_x' }, /cible\.code/],
      // 🔴 Les clés réservées : ce sont déjà des paramètres de l'outil.
      ...CLES_RESERVEES.map((cle): [string, unknown, RegExp] => ['qualifier_transferer', { questions: [{ champ: cle, question: 'Q' }] }, /clé réservée/]),
      ['qualifier_transferer', { questions: [{ champ: '1er_contact', question: 'Q' }] }, /cible\.questions\.0\.champ/],
      ['qualifier_transferer', { questions: [{ champ: 'ville', question: 'Q1' }, { champ: 'ville', question: 'Q2' }] }, /deux questions remplissent le même champ/],
      ['enchainer', { etapes: [{ type: 'bloc', scenario_id: WF, code: CODE }, { type: 'demander', champ: 'prenom', question: 'Q' }] }, /les questions passent toujours en premier/],
      ['enchainer', { etapes: Array.from({ length: BORNES_ENCHAINEMENT.etapes + 1 }, () => ({ type: 'urgent' })) }, /cible\.etapes/],
      ['enchainer', { etapes: [{ type: 'scenario', scenario_id: WF }, { type: 'transferer' }] }, /un seul scénario ou transfert/],
    ];
    for (const [handler, cible, motif] of cas) {
      const e = await refusDe(outil('add_agent_tool').executer(deps, T, { agent_id: AGENT, outil: handler, cible }, MOI));
      expect(e.code, JSON.stringify(cible)).toBe('invalid_args');
      expect(e.message.startsWith(CIBLE_REQUISE[handler as keyof typeof CIBLE_REQUISE]), JSON.stringify(cible)).toBe(true);
      expect(e.message, JSON.stringify(cible)).toMatch(motif);
      expect(e.message, 'les noms de la saisie, jamais ceux de la route').not.toMatch(/workflowId/);
    }
    expect(catalogue.appels).toEqual([]);
  });

  it('🔴 l’agent et le scénario d’une cible sont cherchés dans l’espace ; un nom déjà pris est un conflit, un nom hors alphabet refusé', async () => {
    const { deps, catalogue } = monter([pose(1, { handler: 'poser_tag', tag: 'vip' }, { name: 'mba_poser_tag' })]);
    const ailleurs = await refusDe(outil('add_agent_tool').executer(deps, T, { agent_id: AGENT, outil: 'lancer_scenario', cible: { scenario_id: WF_AILLEURS } }, MOI));
    expect(ailleurs).toMatchObject({ code: 'not_found', message: 'agent ou scénario introuvable' });
    const autreEspace = await refusDe(outil('add_agent_tool').executer(deps, 't2', { agent_id: AGENT, outil: 'poser_tag', cible: { tag: 'b2b' }, name: 'tag_b2b' }, MOI));
    expect(autreEspace).toMatchObject({ code: 'not_found', message: 'agent introuvable' });
    // Le nom par défaut est déjà porté : un second outil de la même sorte prend un nom à lui.
    const pris = await refusDe(outil('add_agent_tool').executer(deps, T, { agent_id: AGENT, outil: 'poser_tag', cible: { tag: 'b2b' } }, MOI));
    expect(pris.code).toBe('conflict');
    expect((await refusDe(outil('add_agent_tool').executer(deps, T, { agent_id: AGENT, outil: 'poser_tag', cible: { tag: 'b2b' }, name: 'Tag B2B' }, MOI))).code).toBe('invalid_args');
    expect((await refusDe(outil('add_agent_tool').executer(deps, T, { agent_id: 'agent-1', outil: 'poser_tag', cible: { tag: 'b2b' } }, MOI))).code).toBe('not_found');
    expect(catalogue.poses).toEqual([]);
    await outil('add_agent_tool').executer(deps, T, { agent_id: AGENT, outil: 'poser_tag', cible: { tag: 'b2b' }, name: 'tag_b2b' }, MOI);
    expect(catalogue.poses.map((p) => p.name)).toEqual(['tag_b2b']);
  });
});

describe('corriger un outil depuis Claude (B10, livraison 7g-3, update_agent_tool)', () => {
  it('🔴 les mots et les gestes par la correction de la route : seuls les champs donnés, et l’outil rendu avec ce que voit le modèle', async () => {
    const { deps, catalogue } = monter([pose(1, { handler: 'poser_tag', tag: 'vip' }, { actif: true })]);
    const gestes = [{ type: 'variable', champ: 'statut', valeur: 'vip' }];
    const r = await outil('update_agent_tool').executer(deps, T, {
      agent_id: AGENT, tool_id: ident(1), title: 'Étiqueter VIP', description: '  Quand il devient VIP.  ', ne_pas_utiliser: '', gestes,
    }, MOI) as Record<string, any>;
    // Le schéma de la route a lu la saisie (le texte ramené) ; rien de ce qui n'est pas donné.
    expect(catalogue.corrections).toEqual([{ title: 'Étiqueter VIP', description: 'Quand il devient VIP.', nePasUtiliser: '', gestes }]);
    expect(catalogue.appels).toEqual([`lister:${T}`, `corriger:${T}:${ident(1)}`]);
    expect(r).toMatchObject({ agent_id: AGENT, tool_id: ident(1) });
    expect(r.outil).toMatchObject({ id: ident(1), titre: 'Étiqueter VIP', description: 'Quand il devient VIP.', ne_pas_utiliser: '', gestes, actif: true });
    // Ce que voit le modèle : la description seule, la clause « NE PAS » vide n'est pas écrite.
    expect(r.outil.vu_par_le_modele).toEqual({ description: 'Quand il devient VIP.', parametres: { type: 'object', properties: {}, required: [], additionalProperties: false } });
    expect(r).not.toHaveProperty('autonomie_retiree');
  });

  it('une variable vidée par un geste : la route l’accepte, le schéma annoncé aussi (aucun minimum sur la valeur, dit en mots) ; un tag vide, non', async () => {
    const { deps, catalogue } = monter([pose(1, { handler: 'poser_tag', tag: 'vip' })]);
    const valeur = (outil('update_agent_tool').entree.properties.gestes as unknown as { items: { properties: Record<string, Record<string, unknown>> } }).items.properties.valeur!;
    expect(valeur).not.toHaveProperty('minLength');
    expect(valeur.description).toMatch(/tag: the tag, 1 to 60 characters; variable: the value written, empty to clear the field/);
    await outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: ident(1), gestes: [{ type: 'variable', champ: 'statut', valeur: '' }] }, MOI);
    expect(catalogue.corrections).toEqual([{ gestes: [{ type: 'variable', champ: 'statut', valeur: '' }] }]);
    const e = await refusDe(outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: ident(1), gestes: [{ type: 'tag', valeur: '' }] }, MOI));
    expect(e.message).toMatch(/champs invalides : gestes/);
  });

  it('🔴 la cible se corrige sous la sorte de l’outil posé et se REMPLACE ; un outil sans cible et une action refusent, sans rien écrire', async () => {
    const etapes = [{ type: 'demander', champ: 'prenom', question: 'Ton prénom', valeurs: [] }, { type: 'transferer' }];
    const { deps, catalogue } = monter([
      pose(1, { handler: 'poser_tag', tag: 'vip' }),
      pose(2, { handler: 'terminer' }),
      pose(3, { handler: 'declencher_action', nom: 'Rappel', consigne: '', champs: [] }),
      pose(4, { handler: 'enchainer', etapes }),
    ]);
    const r = await outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: ident(1), cible: { tag: 'client_vip' } }, MOI) as Record<string, any>;
    // Le handler vient de l'outil posé, jamais de la saisie.
    expect(catalogue.corrections).toEqual([{ cible: { handler: 'poser_tag', tag: 'client_vip' } }]);
    expect(r.outil.cible).toEqual({ tag: 'client_vip' });
    // Une étape ajoutée : la liste donnée remplace l'ancienne, scenario_id sous son nom de route.
    await outil('update_agent_tool').executer(deps, T, {
      agent_id: AGENT, tool_id: ident(4), cible: { etapes: [{ type: 'tag', tag: 'qualifie' }, ...etapes] },
    }, MOI);
    expect(catalogue.corrections.at(-1)).toEqual({ cible: { handler: 'enchainer', etapes: [{ type: 'tag', tag: 'qualifie' }, ...etapes] } });
    const avant = catalogue.corrections.length;
    for (const [id, motif] of [[ident(2), /n’a pas de cible/], [ident(3), /set_agent_action/]] as const) {
      const e = await refusDe(outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: id, cible: { tag: 'x' } }, MOI));
      expect(e).toMatchObject({ code: 'invalid_args' });
      expect(e.message).toMatch(motif);
    }
    // Une cible illisible sous la sorte de l'outil : le détail du schéma de la route, rien d'écrit.
    const illisible = await refusDe(outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: ident(1), cible: { scenario_id: WF } }, MOI));
    expect(illisible.message).toMatch(/^cible requise : le tag à poser/);
    expect(catalogue.corrections).toHaveLength(avant);
  });

  it('la nature et les champs lus d’un connecteur API : par la route, avec ses refus (la paire voyage ensemble, un outil maison n’a rien à lire)', async () => {
    const http = pose(1, {}, { origin: 'http', name: 'lire_commande', title: 'Lire une commande', outputPaths: ['statut'], risk: 'read' });
    const { deps, catalogue } = monter([http, pose(2, { handler: 'poser_tag', tag: 'vip' })]);
    await outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: ident(1), nature: 'integre', output_paths: ['statut', 'livraison.date'] }, MOI);
    expect(catalogue.corrections).toEqual([{ nature: 'integre', outputPaths: ['statut', 'livraison.date'] }]);
    for (const [args, motif] of [
      [{ tool_id: ident(1), output_paths: ['statut'] }, /les champs lus vont avec sa nature/],
      [{ tool_id: ident(1), nature: 'integre', output_paths: [] }, /choisissez au moins une information/],
      [{ tool_id: ident(2), nature: 'pousse' }, /seule la nature d’un appel de connecteur API/],
    ] as const) {
      const e = await refusDe(outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, ...args }, MOI));
      expect(e, JSON.stringify(args)).toMatchObject({ code: 'invalid_args' });
      expect(e.message).toMatch(motif);
    }
    expect(catalogue.corrections).toHaveLength(1);
  });

  it('🔴 réécrire un outil irréversible qui agit seul lui RETIRE son autonomie, dans l’écriture même de la correction', async () => {
    const bloc = { handler: 'envoyer_bloc', workflowId: WF, code: CODE };
    const { deps, catalogue } = monter([pose(1, bloc, { risk: 'irreversible', autonome: true, actif: true })]);
    const r = await outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: ident(1), description: 'Quand il demande le catalogue.' }, MOI) as Record<string, any>;
    // Aucune écriture d'autonomie à part : le retrait est demandé à la correction (la CTE `autonomie` de `patchConsommateur`).
    expect(catalogue.appels).toEqual([`lister:${T}`, `corriger:${T}:${ident(1)}`]);
    expect(catalogue.optionsDesCorrections).toEqual([{ retirerAutonomie: true }]);
    expect(r).toMatchObject({ autonomie_retiree: true, outil: { autonome: false, description: 'Quand il demande le catalogue.' } });
    expect(r.a_savoir).toMatch(/Son autonomie est retirée[\s\S]*console/);
    // Chaque champ qui change ce que fait l'outil, ou ce que le modèle en lit, la retire ; le titre, que le modèle ne voit pas, non.
    for (const [champ, valeur] of [
      ['name', 'envoyer_catalogue'], ['ne_pas_utiliser', 'Pas sans demande.'], ['gestes', [{ type: 'tag', valeur: 'catalogue' }]],
      ['cible', { scenario_id: WF, code: CODE }],
    ] as const) {
      const m = monter([pose(1, bloc, { risk: 'irreversible', autonome: true })]);
      const rr = await outil('update_agent_tool').executer(m.deps, T, { agent_id: AGENT, tool_id: ident(1), [champ]: valeur }, MOI) as Record<string, any>;
      expect(m.catalogue.optionsDesCorrections, champ).toEqual([{ retirerAutonomie: true }]);
      expect(rr.outil.autonome, champ).toBe(false);
    }
    const titre = monter([pose(1, bloc, { risk: 'irreversible', autonome: true })]);
    const t = await outil('update_agent_tool').executer(titre.deps, T, { agent_id: AGENT, tool_id: ident(1), title: 'Catalogue' }, MOI) as Record<string, any>;
    expect(titre.catalogue.optionsDesCorrections).toEqual([{ retirerAutonomie: false }]);
    expect(t.outil.autonome).toBe(true);
    expect(t).not.toHaveProperty('autonomie_retiree');
    // Un outil irréversible sans autonomie, ou un outil d'écriture : rien ne tombe, rien n'est dit.
    for (const sur of [{ risk: 'irreversible' as const, autonome: false }, { risk: 'write' as const, autonome: true }]) {
      const m = monter([pose(1, { handler: 'poser_tag', tag: 'vip' }, sur)]);
      const rr = await outil('update_agent_tool').executer(m.deps, T, { agent_id: AGENT, tool_id: ident(1), description: 'Autre chose.' }, MOI);
      expect(rr, JSON.stringify(sur)).not.toHaveProperty('autonomie_retiree');
    }
    // Retirée sur demande en même temps : l'écriture demandée d'abord, et le résultat le dit par autonomous.
    const demande = monter([pose(1, bloc, { risk: 'irreversible', autonome: true })]);
    const d = await outil('update_agent_tool').executer(demande.deps, T, { agent_id: AGENT, tool_id: ident(1), autonomous: false, description: 'Autre.' }, MOI) as Record<string, any>;
    expect(demande.catalogue.appels).toEqual([`lister:${T}`, `autonomie:${T}:${ident(1)}:false:u1`, `corriger:${T}:${ident(1)}`]);
    expect(d).toMatchObject({ autonomous: false });
    expect(d).not.toHaveProperty('autonomie_retiree');
  });

  it('🔴 une saisie refusée ne retire RIEN ; la reprise corrigée retire l’autonomie et le dit (relecture de la 7g-3)', async () => {
    const bloc = { handler: 'envoyer_bloc', workflowId: WF, code: CODE };
    for (const [libelle, saisie, motif] of [
      ['nom hors alphabet', { name: 'Envoi-Lien' }, /champs invalides : name/],
      ['gestes illisibles', { gestes: [{ type: 'tag' }] }, /champs invalides : gestes/],
      ['description vide', { description: '   ' }, /champs invalides : description/],
      ['nature sur un outil maison', { nature: 'pousse' }, /seule la nature d’un appel de connecteur API/],
    ] as const) {
      const { deps, catalogue } = monter([pose(1, bloc, { risk: 'irreversible', autonome: true, actif: true })]);
      const e = await refusDe(outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: ident(1), ...saisie }, MOI));
      expect(e.code, libelle).toBe('invalid_args');
      expect(e.message, libelle).toMatch(motif);
      // Le refus ne tait rien : il n'y a rien à taire, aucune écriture n'est partie.
      expect(catalogue.appels.filter((a) => !a.startsWith('lister')), libelle).toEqual([]);
      expect(catalogue.outils[0]!.autonome, libelle).toBe(true);
      // La reprise corrigée : l'autonomie tombe dans l'écriture, et le résultat le dit.
      const ok = await outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: ident(1), name: 'envoi_lien' }, MOI) as Record<string, any>;
      expect(ok, libelle).toMatchObject({ autonomie_retiree: true, outil: { autonome: false } });
    }
  });

  it('🔴 attached donné avec une cible : refusé AVANT le rattachement, rien n’est écrit (relecture de la 7g-3)', async () => {
    const http = pose(1, {}, { origin: 'http', name: 'annuler_commande', risk: 'irreversible' });
    const { deps, catalogue } = monter([]);
    catalogue.bibliotheque.push({ id: http.id, consommateurs: [] });
    const e = await refusDe(outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: http.id, attached: true, cible: { tag: 'x' } }, MOI));
    expect(e).toMatchObject({ code: 'invalid_args', message: expect.stringMatching(/n’a pas de cible à fixer ; rien n’a été fait/) });
    // Une correction illisible avec le rattachement : jugée avant lui, rien n'est écrit non plus.
    const nom = await refusDe(outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: http.id, attached: true, name: 'Annuler-Commande' }, MOI));
    expect(nom).toMatchObject({ code: 'invalid_args', message: expect.stringMatching(/^champs invalides : name/) });
    expect(catalogue.appels).toEqual([]);
    // Un refus APRÈS le rattachement dit le rattachement fait (ici l'outil rattaché n'est pas relu sur l'agent).
    const apres = await refusDe(outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: http.id, attached: true, description: 'Quand il annule.' }, MOI));
    expect(apres).toMatchObject({ code: 'not_found', message: 'outil rattaché à l’agent, inactif ; outil introuvable sur cet agent (get_agent)' });
  });

  it('🔴 un connecteur partagé, réécrit depuis un agent : son autonomie tombe chez CHAQUE agent qui la lui avait donnée, dans l’écriture', async () => {
    // Une seule définition, que trois agents partagent ; l'autonomie est cochée agent par agent (`agent_tool_consommateurs`).
    const AGENT_SAV = '00000000-0000-4000-8000-0000000000a2';
    const AGENT_VENTE = '00000000-0000-4000-8000-0000000000a3';
    const annuler = (autonome: boolean) => pose(1, {}, { origin: 'http', name: 'annuler_commande', title: 'Annuler', risk: 'irreversible', autonome });
    const { deps, catalogue } = monter([annuler(false)]);
    catalogue.autresAgents.set(AGENT_SAV, [annuler(true)]);
    catalogue.autresAgents.set(AGENT_VENTE, [annuler(false)]);
    catalogue.labels.set(AGENT_SAV, 'SAV');
    catalogue.labels.set(AGENT_VENTE, 'Vente');
    const r = await outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: ident(1), description: 'Quand il veut annuler.' }, MOI) as Record<string, any>;
    // Une seule écriture : ni relecture de la bibliothèque, ni retrait agent par agent (la CTE les fait tous).
    expect(catalogue.appels).toEqual([`lister:${T}`, `corriger:${T}:${ident(1)}`]);
    expect(catalogue.autresAgents.get(AGENT_SAV)![0]!.autonome).toBe(false);
    expect(r.autonomie_retiree_ailleurs).toEqual([{ agent_id: AGENT_SAV, label: 'SAV' }]);
    expect(r).not.toHaveProperty('autonomie_retiree');
    // Rien n'a été retiré chez l'agent de l'appel : la phrase ne le dit pas.
    expect(r.a_savoir).toMatch(/^Ses mots sont ceux de chaque agent qui s’en sert : son autonomie est retirée chez SAV, où/);
    expect(r.a_savoir).not.toMatch(/aussi/);
    // Autonome chez l'agent de l'appel ET chez SAV : la phrase dit les deux.
    const ici = monter([annuler(true)]);
    ici.catalogue.autresAgents.set(AGENT_SAV, [annuler(true)]);
    ici.catalogue.labels.set(AGENT_SAV, 'SAV');
    const r2 = await outil('update_agent_tool').executer(ici.deps, T, { agent_id: AGENT, tool_id: ident(1), name: 'annuler' }, MOI) as Record<string, any>;
    expect(ici.catalogue.appels.filter((a) => a.startsWith('autonomie'))).toEqual([]);
    expect(r2).toMatchObject({ autonomie_retiree: true, autonomie_retiree_ailleurs: [{ agent_id: AGENT_SAV, label: 'SAV' }] });
    expect(r2.a_savoir).toMatch(/^Son autonomie est retirée : [\s\S]* elle est retirée aussi chez SAV\.$/);
    // Un outil partagé qui n'est pas irréversible : rien ne tombe.
    const lecture = monter([pose(1, {}, { origin: 'http', name: 'lire_commande', risk: 'read' })]);
    const r3 = await outil('update_agent_tool').executer(lecture.deps, T, { agent_id: AGENT, tool_id: ident(1), description: 'Autre.' }, MOI);
    expect(lecture.catalogue.appels).toEqual([`lister:${T}`, `corriger:${T}:${ident(1)}`]);
    expect(r3).not.toHaveProperty('autonomie_retiree_ailleurs');
  });

  it('🔴 une cible qui rend l’outil irréversible fait tomber son autonomie en base ; sans autonomie, le résultat dit qu’il est refusé', async () => {
    // Un enchaînement d'écriture, coché autonome : une étape de scénario ajoutée le rend irréversible (`catalog.pg.ts`).
    const etapes = [{ type: 'tag', tag: 'qualifie' }];
    const { deps, catalogue } = monter([pose(1, { handler: 'enchainer', etapes }, { risk: 'write', autonome: true })]);
    const cible = { etapes: [...etapes, { type: 'scenario', scenario_id: WF }] };
    const r = await outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: ident(1), cible }, MOI) as Record<string, any>;
    expect(catalogue.appels.filter((a) => a.startsWith('autonomie')), 'la base l’a fait tomber, pas l’outil').toEqual([]);
    expect(r).toMatchObject({ autonomie_retiree: true, outil: { risque: 'irreversible', autonome: false } });
    // Sans autonomie : rien ne tombe, mais l'outil devenu irréversible est refusé à chaque appel, et le résultat le dit.
    const sans = monter([pose(1, { handler: 'enchainer', etapes }, { risk: 'write', autonome: false })]);
    const s = await outil('update_agent_tool').executer(sans.deps, T, { agent_id: AGENT, tool_id: ident(1), cible }, MOI) as Record<string, any>;
    expect(s).not.toHaveProperty('autonomie_retiree');
    expect(s.a_savoir).toMatch(/^Il est irréversible : tant que son autonomie n’est pas cochée/);
  });

  it('🔴 un bloc de cible se cherche dans la version publiée de son scénario : un code absent est introuvable, rien n’est écrit', async () => {
    const AUTRE = 'nod_t1_01HZX5Y6Z7A8B9C0D1E2F3G4ZZ';
    const { deps, catalogue } = monter([pose(1, { handler: 'envoyer_bloc', workflowId: WF, code: CODE }, { risk: 'irreversible' })]);
    const pose1 = await refusDe(outil('add_agent_tool').executer(deps, T, { agent_id: AGENT, outil: 'envoyer_bloc', cible: { scenario_id: WF, code: AUTRE } }, MOI));
    expect(pose1).toMatchObject({ code: 'not_found', message: expect.stringMatching(/bloc introuvable : nod_[\s\S]*« Relance »/) });
    const etape = await refusDe(outil('add_agent_tool').executer(deps, T, {
      agent_id: AGENT, outil: 'enchainer', cible: { etapes: [{ type: 'bloc', scenario_id: WF, code: AUTRE }] },
    }, MOI));
    expect(etape.code).toBe('not_found');
    const corr = await refusDe(outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: ident(1), cible: { scenario_id: WF, code: AUTRE } }, MOI));
    expect(corr.code).toBe('not_found');
    expect(catalogue.poses).toEqual([]);
    expect(catalogue.corrections).toEqual([]);
  });

  it('🔴 un refus de la correction après un retrait demandé dit ce que l’appel a déjà écrit ; le camp refuse une cible (409)', async () => {
    const bloc = { handler: 'envoyer_bloc', workflowId: WF, code: CODE };
    const { deps, catalogue } = monter([pose(1, bloc, { risk: 'irreversible', autonome: true }), pose(2, { handler: 'terminer' }, { name: 'pris' })]);
    // Un nom pris : refusé par l'écriture elle-même, avant que l'autonomie ne tombe (la CTE ne court pas).
    const e = await refusDe(outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: ident(1), name: 'pris' }, MOI));
    expect(e).toMatchObject({ code: 'conflict', message: 'deux outils d’un même agent porteraient ce nom' });
    expect(catalogue.outils[0]!.autonome).toBe(true);
    // Le retrait demandé (autonomous false) est une écriture : le refus de la correction qui suit le dit.
    const d = await refusDe(outil('update_agent_tool').executer(deps, T, { agent_id: AGENT, tool_id: ident(1), autonomous: false, name: 'pris' }, MOI));
    expect(d).toMatchObject({ code: 'conflict', message: 'autonomie retirée ; sa modification est refusée : deux outils d’un même agent porteraient ce nom' });
    // Le camp : « Qualifier et transférer » ne s'écrit pas à côté de « Passer la main » actif (refus de la base, rendu en 409).
    const camp = monter([pose(1, { handler: 'enchainer', etapes: [{ type: 'tag', tag: 'x' }] }, { actif: true })]);
    camp.catalogue.campRefuse = 'Choisissez un camp : cet outil qualifie le contact avant de le passer à l’équipe.';
    const c = await refusDe(outil('update_agent_tool').executer(camp.deps, T, {
      agent_id: AGENT, tool_id: ident(1), cible: { etapes: [{ type: 'transferer' }] },
    }, MOI));
    expect(c).toMatchObject({ code: 'conflict', message: camp.catalogue.campRefuse });
    expect(catalogue.outils[0]!.description).toBe(outilMaison('envoyer_bloc')!.description.fr);
  });

  it('l’ordre des écritures d’un même appel : rattacher, retirer l’autonomie, corriger, activer ; l’activation refusée le dit', async () => {
    const http = pose(1, {}, { origin: 'http', name: 'annuler_commande', title: 'Annuler', risk: 'irreversible', autonome: true });
    const { deps, catalogue } = monter([http]);
    catalogue.bibliotheque.push({ id: ident(1), consommateurs: [{ agentId: AGENT, agentLabel: 'Conseiller' }] });
    const r = await outil('update_agent_tool').executer(deps, T, {
      agent_id: AGENT, tool_id: ident(1), attached: true, autonomous: false, description: 'Quand il annule.', enabled: true,
    }, MOI) as Record<string, any>;
    // La correction jugée d'abord, puis : rattacher, retirer l'autonomie demandée, corriger, activer.
    expect(catalogue.appels).toEqual([
      `catalogue:${T}`, `rattacher:${T}:${ident(1)}`, `lister:${T}`, `autonomie:${T}:${ident(1)}:false:u1`,
      `corriger:${T}:${ident(1)}`, `activer:${T}:${ident(1)}:true:u1`,
    ]);
    expect(r).toMatchObject({ attached: true, autonomous: false, enabled: true, outil: { actif: true, origine: 'http', nature: 'integre' } });
    const refus = monter([pose(1, { handler: 'qualifier_transferer', questions: [{ champ: 'campus', question: 'Q', valeurs: [] }] })]);
    refus.catalogue.activationRefusee = 'Choisissez un camp : désactivez d’abord « Passer la main à un humain ».';
    const e = await refusDe(outil('update_agent_tool').executer(refus.deps, T, { agent_id: AGENT, tool_id: ident(1), title: 'Qualifier', enabled: true }, MOI));
    expect(e).toMatchObject({ code: 'conflict', message: `outil modifié ; son activation est refusée : ${refus.catalogue.activationRefusee}` });
  });

  it('`enums` n’est pas un paramètre de l’outil (RC4) : le refus des clés inconnues dit où sont les valeurs permises', () => {
    const o = outil('update_agent_tool');
    const phrase = refusDesClesInconnues(o, o.entree, { agent_id: AGENT, tool_id: ident(1), enums: { valeur: ['a'] } });
    expect(phrase).toMatch(/^paramètre inconnu : enums ; rien n’a été fait\. [\s\S]*cible\.valeurs/);
    // Une autre clé inconnue garde le refus générique, qui liste ce que l'outil accepte.
    expect(refusDesClesInconnues(o, o.entree, { agent_id: AGENT, tool_id: ident(1), couleur: 'bleu' })).toMatch(/update_agent_tool accepte/);
  });

  it('un outil qui n’est pas sur cet agent, ou un agent d’un autre espace : introuvable, rien n’est écrit', async () => {
    const { deps, catalogue } = monter([pose(1, { handler: 'poser_tag', tag: 'vip' })]);
    for (const [tenant, outilId] of [[T, ident(9)], ['t2', ident(1)]] as const) {
      const e = await refusDe(outil('update_agent_tool').executer(deps, tenant, { agent_id: AGENT, tool_id: outilId, title: 'X' }, MOI));
      expect(e.code, `${tenant} ${outilId}`).toBe('not_found');
    }
    expect(catalogue.corrections).toEqual([]);
    expect(catalogue.appels.every((a) => a.startsWith('lister'))).toBe(true);
  });
});

describe('get_agent : chaque outil résumé, et un outil en entier avec tool_id (B10, livraison 7g-2)', () => {
  const OUTILS_POSES = (): OutilComplet[] => [
    pose(1, { handler: 'poser_tag', tag: 'vip' }, { actif: true, gestes: [{ type: 'tag', valeur: 'vu' }] }),
    pose(2, { handler: 'enchainer', etapes: [{ type: 'demander', champ: 'prenom', question: 'Ton prénom', valeurs: [] }, { type: 'bloc', workflowId: WF, code: CODE }] }, { risk: 'irreversible', autonome: true }),
    pose(3, { handler: 'terminer' }),
    pose(4, { handler: 'declencher_action', nom: 'Rappel', consigne: 'Dis que l’équipe rappelle.', champs: [{ code: 'motif', libelle: 'Motif', type: 'texte' }] }),
    pose(5, {}, {
      origin: 'http', name: 'lire_commande', title: 'Lire une commande', risk: 'read', outputPaths: ['statut'],
      params: [{ name: 'ref', type: 'string', source: 'modele', required: true, description: 'La référence.' }],
      inappelable: { cause: 'source_inactive' },
    }),
    pose(6, { tool: 'search' }, { origin: 'mcp', name: 'notion_search', title: 'Chercher dans Notion', risk: 'read' }),
  ];

  it('la liste : de chaque outil son identité et son état, jamais ses mots, sa cible ni ce que le modèle en voit (le volume)', async () => {
    const { deps } = monter(OUTILS_POSES());
    const r = await outil('get_agent').executer(deps, T, { agent_id: AGENT }, null) as Record<string, any>;
    const cles = ['actif', 'autonome', 'id', 'inappelable', 'nom', 'risque', 'titre'];
    for (const o of r.outils) expect(Object.keys(o).sort(), o.nom).toEqual([...cles, 'code'].sort());
    for (const o of r.outils_connecteurs) expect(Object.keys(o).sort(), o.nom).toEqual([...cles, 'origine'].sort());
    expect(r.outils.map((o: any) => o.code)).toEqual(['poser_tag', 'enchainer', 'terminer']);
    expect(r.outils[1]).toMatchObject({ risque: 'irreversible', autonome: true });
    expect(r.outils_connecteurs).toEqual([
      expect.objectContaining({ origine: 'http', inappelable: 'le connecteur de cet outil n’est pas actif : activez-le dans Tools > Connecteurs API' }),
      expect.objectContaining({ origine: 'mcp', inappelable: null }),
    ]);
    // Les actions gardent leur cible (set_agent_action la modifie), et prennent leur état.
    expect(r.actions).toEqual([expect.objectContaining({ action_id: ident(4), nom: 'Rappel', risque: 'write', autonome: false, inappelable: null })]);
  });

  it('🔴 tool_id : l’outil en entier, sa cible sous les noms de la saisie, ses mots, ses gestes, ce que lit un connecteur, ce que voit le modèle', async () => {
    const { deps } = monter(OUTILS_POSES());
    const lire = async (id: string) => (await outil('get_agent').executer(deps, T, { agent_id: AGENT, tool_id: id }, null) as Record<string, any>).outil;
    const tag = await lire(ident(1));
    expect(tag).toMatchObject({
      id: ident(1), code: 'poser_tag', actif: true, cible: { tag: 'vip' }, risque: 'write', autonome: false, inappelable: null,
      gestes: [{ type: 'tag', valeur: 'vu' }], ne_pas_utiliser: outilMaison('poser_tag')!.nePasUtiliser.fr,
    });
    expect(tag.vu_par_le_modele.description).toMatch(/NE PAS l’appeler : /);
    const enchaine = await lire(ident(2));
    expect(enchaine.cible).toEqual({
      etapes: [{ type: 'demander', champ: 'prenom', question: 'Ton prénom', valeurs: [] }, { type: 'bloc', scenario_id: WF, code: CODE }],
    });
    expect(Object.keys(enchaine.vu_par_le_modele.parametres.properties)).toEqual(['prenom', 'deja_demande']);
    expect(enchaine.vu_par_le_modele.description).toMatch(/Cet outil fait, dans l’ordre/);
    // « Terminer » : son énumération vient des règles d'arrêt de la fiche de l'agent, comme dans l'onglet Outils.
    expect((await lire(ident(3))).vu_par_le_modele.parametres.properties.sortie.enum).toEqual(['rdv_pris']);
    expect((await lire(ident(4))).cible).toEqual({ nom: 'Rappel', consigne: 'Dis que l’équipe rappelle.', champs: [{ code: 'motif', libelle: 'Motif', type: 'texte' }] });
    const connecteur = await lire(ident(5));
    expect(connecteur).toMatchObject({ origine: 'http', nature: 'integre', champs_lus: ['statut'], inappelable: expect.stringMatching(/pas actif/) });
    expect(connecteur).not.toHaveProperty('cible');
    expect(Object.keys(connecteur.vu_par_le_modele.parametres.properties)).toEqual(['ref']);
    const mcp = await lire(ident(6));
    expect(mcp).toMatchObject({ origine: 'mcp' });
    expect(mcp).not.toHaveProperty('nature');
    // Les clés en français ; aucune mécanique interne (le jsonb de liaison, l'annonce d'un outil MCP, les noms de la route).
    for (const id of [1, 2, 4, 5, 6]) expect(JSON.stringify(await lire(ident(id)))).not.toMatch(/workflowId|nePasUtiliser|outputPaths|mcpAnnonce|"binding"|"params"|"handler"/);
  });

  it('🔴 ce que voit le modèle ne répète pas les valeurs de la cible : les paramètres qu’elles énumèrent sont nommés (relecture de la 7g-3)', async () => {
    const valeurs = Array.from({ length: 50 }, (_, i) => `Valeur ${i}`);
    const { deps } = monter([
      pose(1, { handler: 'ecrire_variable', champ: 'ville', valeurs }),
      pose(2, { handler: 'qualifier_transferer', questions: [{ champ: 'campus', question: 'Ton campus', valeurs }] }),
    ]);
    const lire = async (id: string) => (await outil('get_agent').executer(deps, T, { agent_id: AGENT, tool_id: id }, null) as Record<string, any>).outil;
    for (const [id, cle] of [[ident(1), 'valeur'], [ident(2), 'campus']] as const) {
      const o = await lire(id);
      // Les valeurs sont dans la cible, une fois.
      expect(JSON.stringify(o).split('Valeur 49').length - 1, id).toBe(1);
      expect(o.vu_par_le_modele.parametres.properties[cle], id).not.toHaveProperty('enum');
      expect(o.vu_par_le_modele.enumeres_par_la_cible, id).toEqual([cle]);
    }
  });

  it('🔴 un outil dont le scénario visé est supprimé ou vide : get_agent le dit inappelable, avec la phrase de la cause (B10, livraison 9f)', async () => {
    // Relevé à l'essai réel 324 : `inappelable` était nul pour un outil qui lançait un scénario supprimé. La cause vient du
    // catalogue (`CAUSE_INAPPELABLE`, prouvée au banc) ; get_agent la dit dans la liste comme pour l'outil seul.
    const { deps } = monter([
      pose(1, { handler: 'lancer_scenario', workflowId: WF }, { risk: 'irreversible', inappelable: { cause: 'scenario_supprime' } }),
      pose(2, { handler: 'envoyer_bloc', workflowId: WF, code: CODE }, { risk: 'irreversible', inappelable: { cause: 'scenario_non_publie' } }),
      pose(3, { handler: 'lancer_scenario', workflowId: WF }, { risk: 'irreversible', name: 'outil_vivant' }),
    ]);
    const SUPPRIME = 'le scénario que vise cet outil n’existe plus dans les scénarios de cet espace : choisissez-en un autre, ou retirez l’outil';
    const VIDE = 'le scénario que vise cet outil est vide ou n’est pas publié : publiez-le, ou choisissez-en un autre';
    const r = await outil('get_agent').executer(deps, T, { agent_id: AGENT }, null) as Record<string, any>;
    expect(r.outils.map((o: any) => [o.code, o.inappelable])).toEqual([['lancer_scenario', SUPPRIME], ['envoyer_bloc', VIDE], ['lancer_scenario', null]]);
    const lire = async (id: string) => (await outil('get_agent').executer(deps, T, { agent_id: AGENT, tool_id: id }, null) as Record<string, any>).outil;
    expect((await lire(ident(1))).inappelable).toBe(SUPPRIME);
    expect((await lire(ident(2))).inappelable).toBe(VIDE);
    expect((await lire(ident(3))).inappelable).toBeNull();
  });

  it('🔴 « terminer » sans règle d’arrêt : le modèle n’en voit rien (null) ; une cible illisible, le modèle ne voit pas l’outil', async () => {
    const { deps } = monter([pose(3, { handler: 'terminer' }), pose(7, { handler: 'poser_tag' })], []);
    const lire = async (id: string) => (await outil('get_agent').executer(deps, T, { agent_id: AGENT, tool_id: id }, null) as Record<string, any>).outil;
    expect((await lire(ident(3))).vu_par_le_modele).toBeNull();
    expect(await lire(ident(7))).toMatchObject({ cible: null, vu_par_le_modele: null });
  });

  it('tool_id d’un autre agent, ou un agent d’ailleurs : introuvable', async () => {
    const { deps } = monter(OUTILS_POSES());
    for (const [tenant, id] of [[T, ident(9)], ['t2', ident(1)]] as const) {
      const e = await refusDe(outil('get_agent').executer(deps, tenant, { agent_id: AGENT, tool_id: id }, null));
      expect(e.code, `${tenant} ${id}`).toBe('not_found');
    }
  });
});

describe('set_agent_limits : le contact inconnu renvoie à l’onglet où il s’ouvre (B10, livraison 7g-2)', () => {
  it('🔴 « tous » : refusé avant toute lecture et toute écriture, avec l’adresse de l’onglet Périmètre et garde-fous de l’agent', async () => {
    const { deps } = monter();
    const e = await outil('set_agent_limits').executer(deps, T, { agent_id: AGENT, unknown_contact: 'tous' }, MOI).catch((x: unknown) => x);
    expect(e).toMatchObject({ code: 'invalid_args' });
    expect((e as { precisions: { action: string } }).precisions.action).toMatch(new RegExp(`/agents\\?id=${AGENT}&tab=perimetre$`));
  });

  it('🔴 en formule Free, la console est fermée : le refus ne renvoie pas vers elle, il dit la formule qui l’ouvre (relecture de la 7g-2)', async () => {
    const { deps } = monter();
    (deps as { offres: unknown }).offres = { offreDe: async () => ({ offre: 'base', droits: DROITS.base, retourEnBaseLe: null, agence: null }) };
    for (const unknown_contact of ['tous', 'lecture_seule']) {
      // L'agent du montage est à « lecture_seule » : « tous » est hors liste, « lecture_seule » ne resserre pas un agent fermé.
      const m = unknown_contact === 'tous' ? deps : (() => {
        const ferme = monter();
        (ferme.deps as { offres: unknown }).offres = (deps as { offres: unknown }).offres;
        (ferme.deps as any).agentIa.gestion.agents.complet = async () => ({ id: AGENT, contactInconnu: 'aucun_outil' });
        return ferme.deps;
      })();
      const e = await outil('set_agent_limits').executer(m, T, { agent_id: AGENT, unknown_contact }, MOI).catch((x: unknown) => x) as { message: string; precisions: { action: string; cause?: string } };
      expect(e.message, unknown_contact).toMatch(/que la formule Free n’ouvre pas : la formule Pro l’ouvre/);
      expect(e.message, unknown_contact).not.toMatch(/onglet Périmètre/);
      expect(e.precisions, unknown_contact).toEqual({ cause: 'plan_feature_unavailable', action: corpsRefusFonction('console').upgradeUrl });
    }
  });
});

/**
 * 🔴 LA PARITÉ DES BORNES DES CIBLES IMBRIQUÉES : la route lit la cible sans schéma (`ajoutSchema.cible`, `patchSchema.cible`
 * en `z.unknown()`) puis sous le handler de l'outil (`lireCibleSaisie`), si bien que `tests/parite-champs.test.ts` ne la voit
 * pas. Elle est comparée ici, sorte par sorte, au schéma de `add_agent_tool`, par la même mise à plat et la même règle (un
 * outil au moins aussi strict) ; seuls les écarts écrits sont permis, chacun avec sa raison.
 */
describe('la parité des bornes des cibles imbriquées (BORNES_ENCHAINEMENT, CLE_CHAMP_DEMANDE_RE, les clés réservées)', () => {
  const cibleDe = (nom: string): ProprieteEntree => outil(nom).entree.properties.cible!;
  /** Un uuid s'annonce `format: uuid` (le motif de zod n'apprend rien au modèle, comme `agent_id`) ; le motif d'une clé de
   *  question ne lie que l'étape « demander », une étape « valeur » écrit tout champ : il est dit en mots. */
  const VOULUS: Readonly<Record<(typeof OUTILS_A_CIBLE)[number], readonly string[]>> = {
    poser_tag: [],
    ecrire_variable: [],
    envoyer_bloc: ['workflowId : motif non annoncé'],
    lancer_scenario: ['workflowId : motif non annoncé'],
    enchainer: ['etapes[].champ : motif non annoncé', 'etapes[].workflowId : motif non annoncé'],
    qualifier_transferer: [],
  };

  it('🔴 chaque sorte de cible : ses bornes dans le schéma de l’outil, et les écarts voulus seuls', () => {
    for (const handler of OUTILS_A_CIBLE) {
      const option = cibleOutilAgentSchema.options.find((o) => o.shape.handler.value === handler)!;
      const route = aplatir(z.toJSONSchema(option, { io: 'input', unrepresentable: 'any' }));
      expect(route.size, `${handler} : la mise à plat ne lit plus la cible`).toBeGreaterThan(1);
      const trouves = ecarts(route, aplatir(cibleDe('add_agent_tool')), {
        noms: { workflowId: 'scenario_id', 'etapes[].workflowId': 'etapes[].scenario_id' },
        absents: { handler: 'donné par outil (add_agent_tool) ou par l’outil posé (update_agent_tool)' },
      });
      expect(trouves, handler).toEqual(VOULUS[handler]);
    }
  });

  it('🔴 la règle d’une clé de question et les clés réservées sont dites ; les plafonds des étapes et des questions annoncés', () => {
    const cible = cibleDe('add_agent_tool');
    const question = cible.properties!.questions!.items!.properties!.champ!;
    const etape = cible.properties!.etapes!.items!.properties!.champ!;
    expect(question.pattern).toBe(CLE_CHAMP_DEMANDE_RE.source);
    for (const p of [question, etape]) {
      expect(p.description).toContain(CLE_CHAMP_DEMANDE_RE.source);
      for (const cle of CLES_RESERVEES) expect(p.description, cle).toContain(cle);
    }
    expect(cible.properties!.etapes!.maxItems).toBe(BORNES_ENCHAINEMENT.etapes);
    expect(cible.properties!.questions!.maxItems).toBe(BORNES_ENCHAINEMENT.etapes);
  });

  it('update_agent_tool annonce la MÊME cible que add_agent_tool', () => {
    expect(cibleDe('update_agent_tool').properties).toEqual(cibleDe('add_agent_tool').properties);
    expect(cibleDe('update_agent_tool').additionalProperties).toBe(false);
  });
});
