import type { AutomationRouteDeps } from '../src/http/automations';
import type { AutomationRow } from '../src/automation/match';
import type { AutomationInput } from '../src/automation/store.pg';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import type { WorkflowGraph } from '../src/workflow/graph';
import type { Rayon } from '../src/workflow/rayon';
import { LimiteOffreError } from '../src/offres/refus';
import { compterEnMemoire } from '../src/calendly/echeances-relance';
import { AUTRE, T, WF, WF2, graphe } from './mise-en-ligne-fixtures';

/**
 * LE FAUX DE L'ÉCRAN AUTOMATION (lot 1 du CSM virtuel, B10, livraison 7d), pour les outils et le oui. Son dépôt se comporte
 * comme `PgAutomationStore` : il ne voit que le rayon demandé, sa modification est partielle, l'attestation garde son
 * tampon d'origine, et l'allumage compte dans la limite de l'offre quand elle est posée.
 */
export const A_ETEINTE = 'aaaaaaaa-1111-4111-8111-111111111111';
export const A_ALLUMEE = 'bbbbbbbb-2222-4222-8222-222222222222';
export const A_AUTRE = 'cccccccc-3333-4333-8333-333333333333';
export const ACTION = '0b7e2c1a-4d5e-4f60-8a9b-1c2d3e4f5a6b';
export const ATTESTEE_LE = new Date('2026-11-02T09:30:00.000Z');

export function automation(o: Partial<AutomationRow> & { id: string }): AutomationRow {
  return {
    tenantId: T, name: 'Automation', enabled: false, triggerKind: 'keyword', triggerConfig: { keywords: ['rdv'] }, conditionGroup: null,
    workflowId: WF, startNodeId: null, cooldownSeconds: null, maxFiresPerHour: null, possedePar: null, accordMarketing: null,
    rayon: 'general', ...o,
  };
}

export class FauxAutomations {
  lignes = new Map<string, AutomationRow>();
  /** La limite d'automations allumées de l'offre (`null` : sans limite), comme `verifierPlaceAutomation`. */
  limite: number | null = null;
  ecritures: Array<{ id: string; patch: Partial<Omit<AutomationInput, 'rayon'>> }> = [];
  private n = 0;

  private allumeesSauf(tenant: string, id: string | null): number {
    return [...this.lignes.values()].filter((a) => a.tenantId === tenant && a.enabled && a.rayon === 'general' && a.id !== id).length;
  }

  async list(tenant: string, rayon: Rayon): Promise<AutomationRow[]> {
    return [...this.lignes.values()].filter((a) => a.tenantId === tenant && a.rayon === rayon).map((a) => structuredClone(a));
  }

  async getById(id: string, tenant: string, rayon: Rayon): Promise<AutomationRow | null> {
    const a = this.lignes.get(id);
    return a && a.tenantId === tenant && a.rayon === rayon ? structuredClone(a) : null;
  }

  async create(tenant: string, input: AutomationInput): Promise<{ id: string }> {
    if (input.enabled && this.limite !== null && this.allumeesSauf(tenant, null) >= this.limite) {
      throw new LimiteOffreError(tenant, 'automations', this.limite);
    }
    const id = `dddddddd-0000-4000-8000-${String(++this.n).padStart(12, '0')}`;
    const { accordMarketing, conditionGroup, ...reste } = input;
    this.lignes.set(id, automation({
      ...reste, id, tenantId: tenant, conditionGroup: (conditionGroup ?? null) as AutomationRow['conditionGroup'],
      accordMarketing: accordMarketing ? { par: accordMarketing.par, email: 'admin@exemple.fr', le: ATTESTEE_LE } : null,
    }));
    return { id };
  }

  async update(id: string, tenant: string, rayon: Rayon, patch: Partial<Omit<AutomationInput, 'rayon'>>): Promise<boolean> {
    const a = this.lignes.get(id);
    if (!a || a.tenantId !== tenant || a.rayon !== rayon) return false;
    if (patch.enabled === true && this.limite !== null && this.allumeesSauf(tenant, id) >= this.limite) {
      throw new LimiteOffreError(tenant, 'automations', this.limite);
    }
    this.ecritures.push({ id, patch: structuredClone(patch) });
    const { accordMarketing, ...reste } = patch;
    const suite: AutomationRow = { ...a, ...(reste as Partial<AutomationRow>) };
    if (accordMarketing === null) suite.accordMarketing = null;
    else if (accordMarketing !== undefined && a.accordMarketing === null) {
      suite.accordMarketing = { par: accordMarketing.par, email: 'admin@exemple.fr', le: ATTESTEE_LE };
    }
    this.lignes.set(id, suite);
    return true;
  }

  async remove(id: string, tenant: string, rayon: Rayon): Promise<boolean> {
    const a = this.lignes.get(id);
    if (!a || a.tenantId !== tenant || a.rayon !== rayon) return false;
    this.lignes.delete(id);
    return true;
  }
}

/**
 * Deux automations de l'espace : une éteinte sur un mot-clé (scénario WF, « Qualification », publié, qui commence par le
 * message rapide « Accueil ») et une allumée sur une date (le champ « Rendez-vous »), plus une d'un autre espace. WF2 (« Relance ») n'a
 * jamais été publié.
 */
export function monterAutomations() {
  const store = new FauxAutomations();
  /** Les dates du champ « rdv » et ce qui a déjà tiré, que la page du oui compte (pilote Calendly du CSM, lot B). */
  const dates: Array<{ valeur: string; dejaTirePour: string | null }> = [];
  /** Les invitations encore sans décision de relance, que la page du oui d'une relance compte (pilote Calendly, lot C). */
  const invitations: Array<{ workflowId: string; nodeId: string; at: Date }> = [];
  store.lignes.set(A_ETEINTE, automation({
    id: A_ETEINTE, name: 'Demande RDV', triggerKind: 'keyword', triggerConfig: { keywords: ['rdv', 'Rendez-vous'], mode: 'contains' },
  }));
  store.lignes.set(A_ALLUMEE, automation({
    id: A_ALLUMEE, name: 'Rappel', enabled: true, triggerKind: 'avant_date',
    triggerConfig: { fieldKey: 'rdv', delai: 2, unite: 'jours', sens: 'avant' },
  }));
  store.lignes.set(A_AUTRE, automation({ id: A_AUTRE, tenantId: AUTRE, name: 'Ailleurs' }));
  const rapide: WorkflowGraph = { nodes: [{ id: 'r', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Bonjour', name: 'Accueil' } }], edges: [] };
  const graphes = new Map<string, WorkflowGraph>([[WF, rapide], [WF2, graphe()]]);
  const noms = new Map([[WF, 'Qualification'], [WF2, 'Relance']]);
  const route: AutomationRouteDeps = {
    automations: store,
    scenarioDuRayon: async (id, tenant, rayon) => tenant === T && rayon === 'general' && noms.has(id),
    graphesPublies: async (tenant, ids) => new Map(tenant === T ? ids.flatMap((id) => (graphes.has(id) ? [[id, graphes.get(id)!] as const] : [])) : []),
    actionsDeLEspace: async (tenant) => (tenant === T ? [{ id: ACTION, nom: 'résiliation', agentId: 'ag1', agent: 'Accueil' }] : []),
    champsDeLEspace: async (tenant) => (tenant === T ? [{ key: 'rdv', type: 'datetime' }, { key: 'ville', type: 'text' }, { key: 'relance_le', type: 'datetime' }] : []),
    analyseOuverte: async () => true,
    calendlyBranche: async (tenant) => tenant === T,
    blocDInvitation: async (tenant, wf, bloc) => {
      if (tenant !== T || !graphes.has(wf)) return 'scenario_inconnu';
      return graphes.get(wf)!.nodes.some((n) => n.id === bloc) ? 'ok' : 'bloc_inconnu';
    },
  };
  const oui: DepsEnvoisAuOui['automations'] = {
    route,
    scenario: async (tenant, id) => (tenant === T && noms.has(id) ? { nom: noms.get(id)!, graphe: graphes.get(id)! } : null),
    champs: async (tenant) => (tenant === T ? [{ key: 'rdv', label: 'Rendez-vous' }, { key: 'ville', label: 'Ville' }, { key: 'relance_le', label: 'Relance le' }] : []),
    antiRebondParDefautS: 3600,
    plafondParHeure: 200,
    // Les dates du champ « rdv » et ce qui a déjà tiré : réglables par le test (`dates`), vides par défaut.
    datesDuChamp: async (tenant, _a, fieldKey, borneBasse) => (tenant === T && fieldKey === 'rdv'
      ? dates.filter((d) => d.valeur >= borneBasse) : []),
    fuseau: async () => 'Europe/Paris',
    toleranceMinutes: 60,
    // Le modèle de la requête (`compterEnMemoire`), sur les invitations du bloc.
    compterRelances: async (tenant, _a, bloc, seuils) => compterEnMemoire(tenant === T
      ? invitations.filter((i) => i.workflowId === bloc.invitationWorkflowId && i.nodeId === bloc.invitationNodeId).map((i) => i.at)
      : [], seuils),
  };
  return { store, route, oui, graphes, dates, invitations };
}
