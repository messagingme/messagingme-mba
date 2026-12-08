import { describe, it, expect } from 'vitest';
import { OUTILS_HUBSPOT_LIGNES } from '../src/mcp/outils-hubspot';
import type { DepsMcp, OutilMcp } from '../src/mcp/outils';
import type { DepsLignesHubspot } from '../src/hubspot/lignes-gestion';
import type { LigneHubspot, FamilleLigneHubspot, ConfigLigneHubspot } from '../src/hubspot/lignes';
import { MARQUE_PREMIER_BLOC, blocVerrouille } from '../src/shopify/premier-bloc';
import { HubspotServiceError, type HubspotDealPipeline } from '../src/crm/hubspot-service';
import type { WorkflowGraph } from '../src/workflow/graph';
import type { WorkflowRow } from '../src/workflow/store.pg';
import type { Rayon } from '../src/workflow/rayon';
import type { ParamHint } from '../src/crm/template-hints.pg';
import type { TemplateSummary } from '../src/meta/templates';

/**
 * LES AUTOMATIONS HUBSPOT DEPUIS CLAUDE (lot 7 du CSM virtuel, livraison 7.9) : `list_hubspot_lines`,
 * `get_hubspot_deal_stages`, `create_hubspot_line`, `set_hubspot_line` et `delete_hubspot_line`, devant des magasins en
 * mémoire dont les méthodes lisent `this`. Les MÊMES fonctions que l'écran Automation > HubSpot (`creerLigne`,
 * `reglerLigne`, `supprimerLigne`, `etatDesLignes`), plus le premier message (`poserPremierMessage`) et ses trois gardes :
 * un template approuvé et Service pour une étape ou un rendez-vous, une source par variable, la suite du scénario gardée.
 */
const T = 't1';
const MOI = { userId: 'u-admin', autorisationId: 'aut-1' };
const outil = (nom: string): OutilMcp => OUTILS_HUBSPOT_LIGNES.find((o) => o.nom === nom)!;
const refusDe = (p: Promise<unknown>) => p.then(() => { throw new Error('refus attendu'); }, (e: unknown) => e);

const modele = (name: string, o: Partial<TemplateSummary> = {}): TemplateSummary => ({
  id: `id-${name}`, name, status: 'APPROVED', category: 'UTILITY', language: 'fr', body: 'Bonjour {{1}}, votre rendez-vous du {{2}}.',
  headerFormat: null, isCarousel: false, editable: true, buttons: [{ type: 'QUICK_REPLY', text: 'Je confirme' }], ...o,
} as TemplateSummary);
const RAPPEL = modele('rappel_rdv');
const RAPPEL_BIS = modele('rappel_rdv_bis', { buttons: [{ type: 'QUICK_REPLY', text: 'Je décale' }] });
const PROMO = modele('promo', { category: 'MARKETING', body: 'Profitez-en {{1}}' });
const EN_ATTENTE = modele('rappel_attente', { status: 'PENDING' });
const SANS_VARIABLE = modele('merci', { body: 'Merci de votre confiance.', buttons: [] });
const CARROUSEL = modele('vitrine', { isCarousel: true });
const ONZE = modele('onze', { category: 'MARKETING', body: Array.from({ length: 11 }, (_, i) => `{{${i + 1}}}`).join(' '), buttons: [] });
// Un lien devant deux réponses rapides : `btn:1` est « Oui », `btn:2` est « Non » (le rang compte TOUS les boutons).
const LIEN_PUIS_REPONSES = modele('lien_puis_reponses', { body: 'Votre rendez-vous {{1}} le {{2}}', buttons: [{ type: 'URL', text: 'Le site' }, { type: 'QUICK_REPLY', text: 'Oui' }, { type: 'QUICK_REPLY', text: 'Non' }] as TemplateSummary['buttons'] });
const REPONSES_SEULES = modele('reponses_seules', { body: 'Votre rendez-vous {{1}} le {{2}}', buttons: [{ type: 'QUICK_REPLY', text: 'Oui' }, { type: 'QUICK_REPLY', text: 'Non' }] });

class FauxLignes {
  readonly lignes: LigneHubspot[] = [];
  private suivant = 1;
  async lister(t: string) { return t === T ? this.lignes.map((l) => ({ ...l })) : []; }
  async lire(t: string, id: string) { const l = t === T ? this.lignes.find((x) => x.id === id) : undefined; return l ? { ...l } : null; }
  async creer(_t: string, l: { famille: FamilleLigneHubspot; config: ConfigLigneHubspot; workflowId: string; nom: string }) {
    const id = `00000000-0000-4000-8000-00000000000${this.suivant++}`;
    this.lignes.push({ id, famille: l.famille, config: l.config, actif: false, workflowId: l.workflowId, nom: l.nom });
    return { id };
  }
  async etapeReglee(_t: string, pipelineId: string, stageId: string) {
    return this.lignes.some((l) => l.famille === 'etape' && 'stageId' in l.config && l.config.pipelineId === pipelineId && l.config.stageId === stageId);
  }
  async allumer(_t: string, id: string, actif: boolean) { const l = this.lignes.find((x) => x.id === id); if (l) l.actif = actif; return !!l; }
  async supprimer(_t: string, id: string) { const i = this.lignes.findIndex((x) => x.id === id); if (i >= 0) this.lignes.splice(i, 1); return i >= 0; }
}

/** Le magasin des scénarios, en mémoire : `insert` écrit un brouillon, `publish` le met en ligne, `update` le brouillon. */
class FauxScenarios {
  readonly scenarios = new Map<string, WorkflowRow>();
  readonly programmes = new Set<string>();
  private suivant = 1;
  async insert(t: string, name: string, graph: WorkflowGraph, rayon: Rayon) {
    const id = `wf-${this.suivant++}`;
    this.scenarios.set(id, { id, tenantId: t, name, code: `scn_${id}`, graph: { nodes: [], edges: [] }, draftGraph: graph, publishedAt: null, createdAt: 'x', updatedAt: 'x', rayon });
    return { id };
  }
  async publish(id: string, _t: string, graphe?: WorkflowGraph) {
    const w = this.scenarios.get(id);
    if (!w) return null;
    const publie = { ...w, graph: graphe ?? w.draftGraph ?? w.graph, draftGraph: graphe ? w.draftGraph : null, publishedAt: 'x' };
    this.scenarios.set(id, publie);
    return publie;
  }
  async getById(id: string, t: string) { const w = this.scenarios.get(id); return w && w.tenantId === t ? w : null; }
  async publicationProgrammee(id: string) { return this.programmes.has(id) ? { graphe: { nodes: [], edges: [] }, le: 'x', par: null } : null; }
  async update(id: string, t: string, patch: { name?: string; graph?: WorkflowGraph }) {
    const w = this.scenarios.get(id);
    if (!w || w.tenantId !== t) return { trouve: false, brouillon: false };
    this.scenarios.set(id, { ...w, ...(patch.graph !== undefined ? { draftGraph: patch.graph } : {}) });
    return { trouve: true, brouillon: true };
  }
  /** Le builder relie la réponse rapide n° `i` du premier bloc à un bloc suivant. */
  relierUneReponse(id: string, i: number) {
    const w = this.scenarios.get(id)!;
    const bloc = blocVerrouille(w.graph)!;
    const nodes = [...w.graph.nodes, { id: `suite-${i}`, type: 'inbox' as const, position: { x: 0, y: 200 }, data: {} }];
    this.scenarios.set(id, { ...w, graph: { nodes, edges: [...w.graph.edges, { id: `e-${i}`, source: bloc.id, target: `suite-${i}`, sourceHandle: `btn:${i}` }] } });
  }
  publie(id: string) { return this.scenarios.get(id)!.graph; }
}

class FauxIndices {
  readonly indices = new Map<string, ParamHint[]>();
  async get(_t: string, name: string, language: string): Promise<ParamHint[]> { return this.indices.get(`${name}|${language}`) ?? []; }
}

function monter(o: { modeles?: TemplateSummary[] | 'panne'; etapes?: HubspotDealPipeline[] | 'non_relie' | 'sans_connecteur' } = {}) {
  const lignes = new FauxLignes();
  const workflows = new FauxScenarios();
  const indices = new FauxIndices();
  const arrets: Array<{ prefixe: string; motif: string }> = [];
  const remplaces: string[] = [];
  const deps: DepsLignesHubspot = {
    lignes, workflows, indices,
    parcours: { arreterParcours: async (_t, cible, motif) => { if ('prefixe' in cible) arrets.push({ prefixe: cible.prefixe, motif }); return 0; } },
    modeles: async () => { if (o.modeles === 'panne') throw new Error('Meta indisponible'); return o.modeles ?? [RAPPEL, RAPPEL_BIS, PROMO, EN_ATTENTE, SANS_VARIABLE, CARROUSEL, ONZE, LIEN_PUIS_REPONSES, REPONSES_SEULES]; },
    champs: async () => [{ key: 'hs_date_rdv', type: 'datetime' }, { key: 'hs_firstname', type: 'text' }] as never,
    choix: async () => ({ automations: true, workflows: true }),
    ligneHubspot: async () => 'reliee',
    menage: {
      lignes: { desModelesDAutomation: async (_t, m) => { remplaces.push(...m.map((x) => x.modele)); return []; } },
      programmerOubli: async () => {},
    },
  };
  const etapes = o.etapes === 'sans_connecteur' ? null : {
    fetchDealStages: async () => {
      if (o.etapes === 'non_relie') throw new HubspotServiceError(404, 'tenant_not_connected', false);
      return o.etapes ?? [{ id: 'default', label: 'Ventes', stages: [{ id: 'qualifie', label: 'Qualifié', closed: false }, { id: 'closedwon', label: 'Gagné', closed: true }] }];
    },
  };
  return { deps: { hubspot: { lignes: deps, etapes } } as unknown as DepsMcp, lignes, workflows, indices, arrets, remplaces };
}

/** Une ligne de rendez-vous créée par l'outil, et son identifiant. */
async function rendezVous(m: ReturnType<typeof monter>): Promise<string> {
  const r = await outil('create_hubspot_line').executer(m.deps, T, { family: 'meeting', field: 'hs_date_rdv', when: 'before', delay_minutes: 1440 }, MOI) as { line: { id: string } };
  return r.line.id;
}

describe('créer une automation HubSpot', () => {
  it('🔴 chaque famille naît ÉTEINTE, son scénario publié avec le premier bloc à écrire', async () => {
    const m = monter();
    const etape = await outil('create_hubspot_line').executer(m.deps, T, { family: 'deal_stage', pipeline_id: 'default', stage_id: 'closedwon', stage_label: 'Gagné' }, MOI);
    expect(etape).toMatchObject({ line: { family: 'deal_stage', pipeline_id: 'default', stage_id: 'closedwon', stage_label: 'Gagné', active: false, template: null } });
    const rdv = await outil('create_hubspot_line').executer(m.deps, T, { family: 'meeting', field: 'hs_date_rdv', when: 'after', delay_minutes: 60, name: 'Après le rendez-vous' }, MOI);
    expect(rdv).toMatchObject({ line: { family: 'meeting', field: 'hs_date_rdv', when: 'after', delay_minutes: 60, scenario: 'Après le rendez-vous', active: false } });
    expect(await outil('create_hubspot_line').executer(m.deps, T, { family: 'workflow' }, MOI)).toMatchObject({ line: { family: 'workflow', active: false } });
    expect(m.lignes.lignes.map((l) => l.famille)).toEqual(['etape', 'rdv', 'workflow']);
    const premier = m.workflows.publie(m.lignes.lignes[0]!.workflowId);
    expect(blocVerrouille(premier)).not.toBeNull();
  });

  it('🔴 une étape déjà réglée, un champ qui n’est pas une date importée, un paramètre d’une autre famille : refusés', async () => {
    const m = monter();
    await outil('create_hubspot_line').executer(m.deps, T, { family: 'deal_stage', pipeline_id: 'default', stage_id: 'closedwon' }, MOI);
    expect(await refusDe(outil('create_hubspot_line').executer(m.deps, T, { family: 'deal_stage', pipeline_id: 'default', stage_id: 'closedwon' }, MOI)))
      .toMatchObject({ code: 'conflict', precisions: { cause: 'etape_deja_reglee' } });
    expect(await refusDe(outil('create_hubspot_line').executer(m.deps, T, { family: 'meeting', field: 'hs_firstname', when: 'before', delay_minutes: 60 }, MOI)))
      .toMatchObject({ code: 'invalid_args' });
    expect(await refusDe(outil('create_hubspot_line').executer(m.deps, T, { family: 'meeting', field: 'hs_date_rdv', when: 'during', delay_minutes: 60 }, MOI)))
      .toMatchObject({ code: 'invalid_args' });
    expect(await refusDe(outil('create_hubspot_line').executer(m.deps, T, { family: 'workflow', stage_id: 'closedwon' }, MOI))).toMatchObject({ code: 'invalid_args' });
    expect(await refusDe(outil('create_hubspot_line').executer(m.deps, T, { family: 'sms' }, MOI))).toMatchObject({ code: 'invalid_args' });
    expect(m.lignes.lignes).toHaveLength(1);
  });
});

describe('le premier message d’une automation', () => {
  it('🔴 posé dans le bloc verrouillé, avec ses sources dans l’ordre, et relu par list_hubspot_lines', async () => {
    const m = monter();
    const id = await rendezVous(m);
    const r = await outil('set_hubspot_line').executer(m.deps, T, {
      line_id: id, template: 'rappel_rdv', language: 'fr', variables: [{ field: 'hs_firstname' }, { now: true }],
    }, MOI);
    expect(r).toMatchObject({ line: { template: 'rappel_rdv', language: 'fr', template_status: 'APPROVED', active: false } });
    expect(r).not.toHaveProperty('scheduled_version_cancelled');
    const bloc = blocVerrouille(m.workflows.publie(m.lignes.lignes[0]!.workflowId))!;
    expect(bloc.data).toMatchObject({
      templateName: 'rappel_rdv', language: 'fr', templateButtons: [{ type: 'QUICK_REPLY', text: 'Je confirme' }],
      variables: [{ position: 1, source: { type: 'field', key: 'hs_firstname' } }, { position: 2, source: { type: 'now' } }],
      [MARQUE_PREMIER_BLOC]: true,
    });
    const liste = await outil('list_hubspot_lines').executer(m.deps, T, {}, MOI);
    expect(liste).toMatchObject({ connected: true, automations_off: false, workflows_off: false, lines: [{ id, template: 'rappel_rdv', family: 'meeting' }] });
  });

  it('🔴 un template non approuvé, inconnu, ou Marketing sur un rendez-vous : refusé, rien d’écrit', async () => {
    const m = monter();
    const id = await rendezVous(m);
    const avant = JSON.stringify(m.workflows.publie(m.lignes.lignes[0]!.workflowId));
    expect(await refusDe(outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'rappel_attente', language: 'fr', variables: [{ field: 'hs_firstname' }, { now: true }] }, MOI)))
      .toMatchObject({ code: 'conflict' });
    expect(await refusDe(outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'inconnu', language: 'fr' }, MOI))).toMatchObject({ code: 'invalid_args' });
    expect(await refusDe(outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'promo', language: 'fr', variables: [{ text: 'Julie' }] }, MOI)))
      .toMatchObject({ code: 'invalid_args', message: expect.stringContaining('Service') });
    expect(JSON.stringify(m.workflows.publie(m.lignes.lignes[0]!.workflowId))).toBe(avant);
  });

  it('🔴 une source par variable : le compte, un champ inconnu, un texte que Meta refuserait ; sans variables, les associations doivent tout couvrir', async () => {
    const m = monter();
    const id = await rendezVous(m);
    const essai = (variables: unknown) => refusDe(outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'rappel_rdv', language: 'fr', ...(variables === undefined ? {} : { variables }) }, MOI));
    expect(await essai([{ field: 'hs_firstname' }])).toMatchObject({ code: 'invalid_args', message: expect.stringContaining('2 variable') });
    expect(await essai([{ field: 'hs_inconnu' }, { now: true }])).toMatchObject({ code: 'invalid_args', message: expect.stringContaining('hs_inconnu') });
    expect(await essai([{ text: 'deux\nlignes' }, { now: true }])).toMatchObject({ code: 'invalid_args' });
    expect(await essai([{ field: 'hs_firstname', text: 'x' }, { now: true }])).toMatchObject({ code: 'invalid_args' });
    expect(await essai(undefined)).toMatchObject({ code: 'invalid_args', message: expect.stringContaining('{{1}}') });
    m.indices.indices.set('rappel_rdv|fr', [{ position: 1, source: { type: 'field', key: 'hs_firstname' } }, { position: 2, source: { type: 'now' } }]);
    expect(await outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'rappel_rdv', language: 'fr' }, MOI)).toMatchObject({ line: { template: 'rappel_rdv' } });
  });

  it('🔴 la suite du scénario est gardée : des réponses rapides qui ne mènent plus aux mêmes branches sont refusées', async () => {
    const m = monter();
    const id = await rendezVous(m);
    await outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'rappel_rdv', language: 'fr', variables: [{ field: 'hs_firstname' }, { now: true }] }, MOI);
    m.workflows.relierUneReponse(m.lignes.lignes[0]!.workflowId, 0);
    expect(await refusDe(outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'rappel_rdv_bis', language: 'fr', variables: [{ field: 'hs_firstname' }, { now: true }] }, MOI)))
      .toMatchObject({ code: 'conflict', message: expect.stringContaining('builder') });
    // Le même template se repose : ses réponses n'ont pas bougé.
    expect(await outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'rappel_rdv', language: 'fr', variables: [{ text: 'Bonjour' }, { now: true }] }, MOI)).toMatchObject({ line: { template: 'rappel_rdv' } });
  });

  it('le ménage du template remplacé, la version programmée annulée et dite, le brouillon qui suit', async () => {
    const m = monter();
    const id = await rendezVous(m);
    const wf = m.lignes.lignes[0]!.workflowId;
    await outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'rappel_rdv', language: 'fr', variables: [{ field: 'hs_firstname' }, { now: true }] }, MOI);
    m.workflows.programmes.add(wf);
    await m.workflows.update(wf, T, { graph: m.workflows.publie(wf) });
    const r = await outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'merci', language: 'fr', variables: [] }, MOI);
    expect(r).toHaveProperty('scheduled_version_cancelled');
    expect(m.remplaces).toEqual(['rappel_rdv']);
    expect(blocVerrouille(m.workflows.scenarios.get(wf)!.draftGraph!)!.data).toMatchObject({ templateName: 'merci', variables: [] });
  });

  it('🔴 une ligne de workflow : le template qui ouvre son scénario, sans marque, et un Marketing y est permis', async () => {
    const m = monter();
    const c = await outil('create_hubspot_line').executer(m.deps, T, { family: 'workflow' }, MOI) as { line: { id: string } };
    await outil('set_hubspot_line').executer(m.deps, T, { line_id: c.line.id, template: 'promo', language: 'fr', variables: [{ attribute: 'name' }] }, MOI);
    const g = m.workflows.publie(m.lignes.lignes[0]!.workflowId);
    expect(g.nodes[0]!.data).toMatchObject({ templateName: 'promo', variables: [{ position: 1, source: { type: 'attribute', key: 'name' } }] });
    expect(g.nodes[0]!.data).not.toHaveProperty(MARQUE_PREMIER_BLOC);
  });

  it('🔴 les champs de base de la fiche sont des champs (relecture de la 7.9) : { field: "prenom" } passe', async () => {
    const m = monter();
    const id = await rendezVous(m);
    expect(await outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'rappel_rdv', language: 'fr', variables: [{ field: 'prenom' }, { now: true }] }, MOI))
      .toMatchObject({ line: { template: 'rappel_rdv' } });
  });

  it('🔴 un carrousel, ou plus de dix variables sur une ligne de workflow, est refusé (relecture de la 7.9)', async () => {
    const m = monter();
    const id = await rendezVous(m);
    expect(await refusDe(outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'vitrine', language: 'fr', variables: [{ text: 'a' }, { now: true }] }, MOI)))
      .toMatchObject({ code: 'invalid_args', message: expect.stringContaining('carrousel') });
    const w = await outil('create_hubspot_line').executer(m.deps, T, { family: 'workflow' }, MOI) as { line: { id: string } };
    expect(await refusDe(outil('set_hubspot_line').executer(m.deps, T, { line_id: w.line.id, template: 'onze', language: 'fr', variables: Array.from({ length: 11 }, () => ({ now: true })) }, MOI)))
      .toMatchObject({ code: 'invalid_args', message: expect.stringContaining('11 variables') });
  });

  it('🔴 la garde des branches compte TOUS les boutons : un lien retiré devant les réponses est refusé (relecture de la 7.9)', async () => {
    const m = monter();
    const id = await rendezVous(m);
    const wf = m.lignes.lignes[0]!.workflowId;
    await outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'lien_puis_reponses', language: 'fr', variables: [{ field: 'hs_firstname' }, { now: true }] }, MOI);
    m.workflows.relierUneReponse(wf, 1);
    m.workflows.relierUneReponse(wf, 2);
    // Les mêmes réponses, mais à d'autres rangs : un clic sur « Oui » porterait `btn:0`, que plus aucune flèche ne suit.
    expect(await refusDe(outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'reponses_seules', language: 'fr', variables: [{ field: 'hs_firstname' }, { now: true }] }, MOI)))
      .toMatchObject({ code: 'conflict' });
  });

  it('🔴 le brouillon restructuré d’une ligne de workflow reste tel quel (relecture de la 7.9)', async () => {
    const m = monter();
    const c = await outil('create_hubspot_line').executer(m.deps, T, { family: 'workflow' }, MOI) as { line: { id: string } };
    const wf = m.lignes.lignes[0]!.workflowId;
    await outil('set_hubspot_line').executer(m.deps, T, { line_id: c.line.id, template: 'promo', language: 'fr', variables: [{ attribute: 'name' }] }, MOI);
    const restructure: WorkflowGraph = {
      nodes: [{ id: 'nouvelle_entree', type: 'template', position: { x: 0, y: 0 }, data: { templateName: 'rappel_rdv', language: 'fr' } }], edges: [],
    };
    await m.workflows.update(wf, T, { graph: restructure });
    await outil('set_hubspot_line').executer(m.deps, T, { line_id: c.line.id, template: 'merci', language: 'fr', variables: [] }, MOI);
    expect(m.workflows.scenarios.get(wf)!.draftGraph).toEqual(restructure);
    expect(m.workflows.publie(wf).nodes[0]!.data).toMatchObject({ templateName: 'merci' });
  });

  it('🔴 la liste de Meta illisible : refus passager, rien d’écrit', async () => {
    const m = monter({ modeles: 'panne' });
    const id = await rendezVous(m);
    expect(await refusDe(outil('set_hubspot_line').executer(m.deps, T, { line_id: id, template: 'rappel_rdv', language: 'fr' }, MOI))).toMatchObject({ code: 'unavailable' });
  });
});

describe('allumer, éteindre et supprimer une automation', () => {
  it('🔴 allumer est refusé tant que le premier message manque, puis accepté ; éteindre arrête ses parcours', async () => {
    const m = monter();
    const id = await rendezVous(m);
    expect(await refusDe(outil('set_hubspot_line').executer(m.deps, T, { line_id: id, active: true }, MOI)))
      .toMatchObject({ code: 'conflict', precisions: { cause: 'a_completer' } });
    expect(await outil('set_hubspot_line').executer(m.deps, T, {
      line_id: id, template: 'rappel_rdv', language: 'fr', variables: [{ field: 'hs_firstname' }, { now: true }], active: true,
    }, MOI)).toMatchObject({ line: { active: true, template: 'rappel_rdv' } });
    expect(await outil('set_hubspot_line').executer(m.deps, T, { line_id: id, active: false }, MOI)).toMatchObject({ line: { active: false } });
    expect(m.arrets).toHaveLength(1);
  });

  it('supprimer : la ligne part et ses parcours s’arrêtent ; une seconde fois, inconnue', async () => {
    const m = monter();
    const id = await rendezVous(m);
    expect(await outil('delete_hubspot_line').executer(m.deps, T, { line_id: id }, MOI)).toEqual({ deleted: true });
    expect(m.lignes.lignes).toEqual([]);
    expect(m.arrets).toHaveLength(1);
    expect(await refusDe(outil('delete_hubspot_line').executer(m.deps, T, { line_id: id }, MOI))).toMatchObject({ code: 'not_found' });
  });

  it('🔴 la ligne d’un autre espace est inconnue ; un identifiant mal formé ou rien à régler, refusé avant tout appel', async () => {
    const m = monter();
    const id = await rendezVous(m);
    for (const nom of ['set_hubspot_line', 'delete_hubspot_line']) {
      expect(await refusDe(outil(nom).executer(m.deps, 'autre', { line_id: id, active: false }, MOI)), nom).toMatchObject({ code: 'not_found' });
    }
    expect(m.lignes.lignes).toHaveLength(1);
    expect(await refusDe(outil('set_hubspot_line').executer(m.deps, T, { line_id: 'pas-un-uuid', active: true }, MOI))).toMatchObject({ code: 'invalid_args' });
    expect(await refusDe(outil('set_hubspot_line').executer(m.deps, T, { line_id: id }, MOI))).toMatchObject({ code: 'invalid_args' });
    expect(await refusDe(outil('set_hubspot_line').executer(m.deps, T, { line_id: id, language: 'fr' }, MOI))).toMatchObject({ code: 'invalid_args' });
  });
});

describe('get_hubspot_deal_stages', () => {
  it('les pipelines et leurs étapes ; un portail non relié dit connected false ; une instance sans connecteur refuse', async () => {
    expect(await outil('get_hubspot_deal_stages').executer(monter().deps, T, {}, MOI)).toEqual({
      connected: true,
      pipelines: [{ id: 'default', label: 'Ventes', stages: [{ id: 'qualifie', label: 'Qualifié', closed: false }, { id: 'closedwon', label: 'Gagné', closed: true }] }],
    });
    expect(await outil('get_hubspot_deal_stages').executer(monter({ etapes: 'non_relie' }).deps, T, {}, MOI)).toEqual({ connected: false, pipelines: [] });
    expect(await refusDe(outil('get_hubspot_deal_stages').executer(monter({ etapes: 'sans_connecteur' }).deps, T, {}, MOI))).toMatchObject({ code: 'unavailable' });
  });
});
