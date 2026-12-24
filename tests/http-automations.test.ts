import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { AutomationRouteDeps, AutomationsDep } from '../src/http/automations';
import type { AutomationInput } from '../src/automation/store.pg';
import type { Rayon } from '../src/workflow/rayon';
import { AUTOMATION_TRIGGER_KINDS } from '../src/automation/match';
import type { WorkflowGraph } from '../src/workflow/graph';

/**
 * Routes Automation. Une automation ACTIVE écrit à des clients réels sans qu'un humain relise : ces routes
 * sont donc un pouvoir d'envoi, au même titre qu'une campagne. Ce que ces tests verrouillent :
 *
 *  1. Une automation est créée DÉSACTIVÉE, même si le corps ne le précise pas (jamais d'envoi non voulu).
 *  2. Les écritures sont admin-only, la lecture ouverte aux comptes authentifiés.
 *  3. Isolation tenant : ni lecture croisée, ni ciblage du scénario d'un autre client.
 *  4. Une config qui ne peut PAS déclencher (aucun mot-clé) est refusée : sinon le client croit son automation
 *     active alors qu'elle ne partira jamais.
 */

const SECRET = 'test-secret';
let adminTok = '';
let agentTok = '';
beforeAll(async () => {
  adminTok = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
  agentTok = await signSession({ userId: 'u2', tenantId: 't1', role: 'agent' }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const h = (t: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` } });

const VALID = { name: 'Demande RDV', triggerKind: 'keyword', triggerConfig: { keywords: ['rdv'] }, workflowId: 'wf1' };
/** Une action d'agent IA de t1 (l'outil qui la porte), pour le déclencheur `agent_action`. */
const ACTION_T1 = '0b7e2c1a-4d5e-4f60-8a9b-1c2d3e4f5a6b';
/** Le scénario d'invitation d'une relance Calendly (`calendly_sans_rdv`), de t1. */
const WF_INVIT = '5f0c1d2e-3a4b-4c5d-8e6f-7a8b9c0d1e2f';
const RELANCE = { invitationWorkflowId: WF_INVIT, invitationNodeId: 'invit', delai: 24, unite: 'heures' };

function app(
  over: Partial<AutomationsDep> = {},
  refs: Partial<Pick<AutomationRouteDeps, 'actionsDeLEspace' | 'champsDeLEspace' | 'analyseOuverte' | 'graphesPublies' | 'calendlyBranche' | 'blocDInvitation' | 'scenarioDuRayon'>> = {},
) {
  const cap = {
    created: [] as Array<{ tenant: string; input: AutomationInput }>,
    updated: [] as Array<{ id: string; tenant: string; rayon: Rayon; patch: Partial<AutomationInput> }>,
    removed: [] as Array<{ id: string; tenant: string; rayon: Rayon }>,
  };
  const deps: AutomationRouteDeps = {
    automations: {
      list: async () => [],
      // État courant d'UNE automation : c'est lui que la garde anti-boucle relit sur un PATCH partiel. Comme le vrai magasin
      // (lot 6), une lecture d'un autre rayon que celui de la ligne ne la trouve pas.
      getById: async (id, _tenant, rayon) => (id === 'a1' && rayon === 'general' ? { id: 'a1', tenantId: 't1', name: 'A', enabled: true, triggerKind: 'conversation_analyzed', triggerConfig: {}, conditionGroup: null, workflowId: 'wf1', startNodeId: null, cooldownSeconds: 3600, maxFiresPerHour: null, possedePar: null, accordMarketing: null, rayon: 'general' as const } : null),
      create: async (tenant, input) => { cap.created.push({ tenant, input }); return { id: 'a1' }; },
      update: async (id, tenant, rayon, patch) => { cap.updated.push({ id, tenant, rayon, patch }); return id === 'a1' && rayon === 'general'; },
      remove: async (id, tenant, rayon) => { cap.removed.push({ id, tenant, rayon }); return id === 'a1' && rayon === 'general'; },
      ...over,
    },
    // wf1 est un scénario du Builder de t1, wf-shopify un scénario Shopify de t1 ; tout le reste est refusé (scénario
    // d'un autre client, inexistant, ou d'un autre rayon que celui demandé).
    // Aucun graphe publié : aucune automation n'a d'avertissement de fenêtre, sauf les cas qui en fournissent un.
    graphesPublies: async () => new Map(),
    scenarioDuRayon: async (wfId, tenant, rayon) =>
      tenant === 't1' && ((wfId === 'wf1' && rayon === 'general') || (wfId === 'wf-shopify' && rayon === 'shopify')),
    actionsDeLEspace: async (tenant) => (tenant === 't1' ? [{ id: ACTION_T1, nom: 'résiliation', agentId: 'ag1', agent: 'Accueil' }] : []),
    champsDeLEspace: async (tenant) => (tenant === 't1' ? [{ key: 'rdv', type: 'datetime' }, { key: 'ville', type: 'text' }] : []),
    // Par défaut l'analyse est ouverte (une Entreprise) : les cas qui la ferment le disent.
    analyseOuverte: async () => true,
    // Par défaut Calendly est branché sur t1 : le cas qui le débranche le dit.
    calendlyBranche: async (tenant) => tenant === 't1',
    // Le scénario d'invitation d'une relance Calendly : wf-invit de t1, avec son bloc « invit ».
    blocDInvitation: async (tenant, wf, bloc) => {
      if (tenant !== 't1' || wf !== WF_INVIT) return 'scenario_inconnu';
      return bloc === 'invit' ? 'ok' : 'bloc_inconnu';
    },
    ...refs,
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, automations: deps }), cap };
}

describe('routes automations', () => {
  it('POST -> 201, et l’automation est créée DÉSACTIVÉE par défaut', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: VALID });
    expect(res.statusCode).toBe(201);
    expect(cap.created[0]?.input).toMatchObject({ name: 'Demande RDV', triggerKind: 'keyword', enabled: false, startNodeId: null, cooldownSeconds: null, conditionGroup: null });
    await server.close();
  });

  it('POST enabled:true explicite -> respecté (activation assumée par l’admin)', async () => {
    const { server, cap } = app();
    await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, enabled: true } });
    expect(cap.created[0]?.input.enabled).toBe(true);
    await server.close();
  });

  it('un type inconnu : le refus CITE les types qu’on crée ici, « risque élevé » compris, ni `webhook` ni le changement d’étape', async () => {
    // Lot 6 : le changement d'étape d'un deal ne se crée plus ici (il passe sous Automation > HubSpot) ; ce cas le citait.
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, triggerKind: 'nope' } });
    expect(res.statusCode).toBe(400);
    const { error } = res.json<{ error: string }>();
    for (const k of AUTOMATION_TRIGGER_KINDS.filter((x) => x !== 'webhook' && x !== 'hubspot_deal_stage')) expect(error, k).toContain(`'${k}'`);
    expect(error).not.toContain(`'webhook'`);
    expect(error).not.toContain(`'hubspot_deal_stage'`);
    expect(cap.created).toEqual([]);
    await server.close();
  });

  it('« risque élevé » se crée sans configuration, et SANS anti-rebond écrit : son défaut de 30 jours s’applique au déclenchement', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, triggerKind: 'risque_eleve', triggerConfig: {} } });
    expect(res.statusCode).toBe(201);
    expect(cap.created[0]?.input).toMatchObject({ triggerKind: 'risque_eleve', triggerConfig: {}, cooldownSeconds: null, enabled: false });
    await server.close();
  });

  it('POST refuse un corps invalide SANS jamais écrire', async () => {
    const { server, cap } = app();
    const bad: Array<Record<string, unknown>> = [
      { ...VALID, name: '' },                                        // nom vide
      { ...VALID, triggerKind: 'nawak' },                            // type inconnu
      { ...VALID, triggerKind: 'tag_added', triggerConfig: {} },      // tag manquant -> partirait sur TOUS les tags
      { ...VALID, triggerKind: 'conversation_analyzed', triggerConfig: { sentiment: 'ravi' } }, // hors nomenclature
      { ...VALID, triggerKind: 'conversation_analyzed', triggerConfig: { unresolvedOnly: 'oui' } },
      { ...VALID, triggerConfig: { keywords: [] } },                 // aucun mot-clé -> ne partirait jamais
      { ...VALID, triggerConfig: { keywords: ['  '] } },             // que du vide
      { ...VALID, triggerConfig: { keywords: ['rdv'], mode: 'nawak' } },
      { ...VALID, triggerKind: 'hubspot_deal_stage', triggerConfig: { pipelineId: 'p1' } },            // étape manquante -> partirait sur TOUTES les étapes
      { ...VALID, triggerKind: 'hubspot_deal_stage', triggerConfig: { stageId: 's1' } },                // pipeline manquant
      { ...VALID, triggerKind: 'hubspot_deal_stage', triggerConfig: { pipelineId: 'p1', stageId: 's1', stageLabel: 42 } },
      { ...VALID, workflowId: '' },
      { ...VALID, cooldownSeconds: -1 },
      { ...VALID, cooldownSeconds: 1.5 },
      { ...VALID, cooldownSeconds: 8 * 24 * 3600 },                  // au-delà de la borne de 7 jours
      { ...VALID, conditionGroup: [] },                              // tableau au lieu d'objet
      // Lot 3 de « Tout sur la fiche » : un « devient » ou un filtre qui ne se relit pas ne partirait jamais.
      { ...VALID, triggerKind: 'analyse_devient', triggerConfig: {} },
      { ...VALID, triggerKind: 'analyse_devient', triggerConfig: { cle: 'analyse_sentiment', op: 'in', valeur: 'furieux' } },
      { ...VALID, triggerKind: 'analyse_devient', triggerConfig: { cle: 'analyse_sentiment', op: 'not_empty' } },
      { ...VALID, triggerKind: 'analyse_devient', triggerConfig: { cle: 'analyse_le', op: 'newer_than_days', valeur: '7' } },
      { ...VALID, triggerKind: 'analyse_devient', triggerConfig: { cle: 'ville', op: 'in', valeur: 'Paris' } },
      { ...VALID, triggerKind: 'conversation_analyzed', triggerConfig: { filtres: 'urgence' } },
      { ...VALID, triggerKind: 'conversation_analyzed', triggerConfig: { filtres: [{ cle: 'analyse_urgence', op: 'gte', valeur: '42' }] } },
      { ...VALID, triggerKind: 'conversation_analyzed', triggerConfig: { filtres: [{ cle: 'analyse_le', op: 'newer_than_days', valeur: '3' }] } },
      { ...VALID, triggerKind: 'conversation_analyzed', triggerConfig: { filtres: Array.from({ length: 11 }, () => ({ cle: 'analyse_resolue', op: 'is_false' })) } },
      // Une action de l'agent sans action : partirait sur toutes les actions de l'espace.
      { ...VALID, triggerKind: 'agent_action', triggerConfig: {} },
      { ...VALID, triggerKind: 'agent_action', triggerConfig: { actionId: 'résiliation' } },
    ];
    for (const payload of bad) {
      const res = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
    expect(cap.created).toEqual([]);
    await server.close();
  });

  it('POST accepte les déclencheurs ajoutés par E.2 (tag posé, conversation analysée)', async () => {
    const { server, cap } = app();
    const ok: Array<Record<string, unknown>> = [
      { ...VALID, triggerKind: 'tag_added', triggerConfig: { tag: 'rappeler' } },
      { ...VALID, triggerKind: 'conversation_analyzed', triggerConfig: { sentiment: 'negatif', unresolvedOnly: true } },
      { ...VALID, triggerKind: 'conversation_analyzed', triggerConfig: {} }, // sans filtre : choix explicite
      // L'étape de deal HubSpot n'est plus ici depuis le lot 6 du menu « Scénario » : son refus a son cas, plus bas.
      // Lot 3 de « Tout sur la fiche ».
      { ...VALID, triggerKind: 'analyse_devient', triggerConfig: { cle: 'analyse_sentiment', op: 'in', valeur: 'negatif' } },
      { ...VALID, triggerKind: 'analyse_devient', triggerConfig: { cle: 'analyse_urgence', op: 'gte', valeur: '7' } },
      { ...VALID, triggerKind: 'analyse_devient', triggerConfig: { cle: 'analyse_resolue', op: 'is_false' } },
      { ...VALID, triggerKind: 'conversation_analyzed', triggerConfig: { sentiment: 'negatif', filtres: [{ cle: 'analyse_urgence', op: 'gte', valeur: '7' }, { cle: 'analyse_satisfaction', op: 'empty' }] } },
      // Une action de l'agent IA (2026-10-13), désignée par l'outil qui la porte.
      { ...VALID, triggerKind: 'agent_action', triggerConfig: { actionId: ACTION_T1 } },
      // Les trois déclencheurs Calendly (2026-12-04), t1 ayant un compte branché.
      { ...VALID, triggerKind: 'calendly_rdv_pris', triggerConfig: {} },
      { ...VALID, triggerKind: 'calendly_rdv_deplace', triggerConfig: {} },
      { ...VALID, triggerKind: 'calendly_rdv_annule', triggerConfig: {} },
      // La relance des invités sans RDV (pilote Calendly du CSM, lot A) : son scénario et son bloc d'invitation, un délai.
      { ...VALID, triggerKind: 'calendly_sans_rdv', triggerConfig: RELANCE },
    ];
    for (const payload of ok) {
      const res = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload });
      expect(res.statusCode, JSON.stringify(payload)).toBe(201);
    }
    expect(cap.created).toHaveLength(ok.length); // dérivé de la liste : ajouter un cas ne fait plus mentir le compte
    expect(cap.created.every((c) => c.input.enabled === false)).toBe(true); // toujours créées désactivées
    await server.close();
  });

  it('une date doit désigner un champ date et heure de cet espace, à la création comme en modification', async () => {
    const { server, cap } = app();
    const date = (fieldKey: string) => ({ ...VALID, triggerKind: 'avant_date', triggerConfig: { fieldKey, delai: 2, unite: 'heures' } });
    const inconnue = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: date('absent') });
    const mauvaisType = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: date('ville') });
    const valide = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: date('rdv') });
    const patch = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { triggerKind: 'avant_date', triggerConfig: date('ville').triggerConfig } });
    expect([inconnue.statusCode, mauvaisType.statusCode, valide.statusCode, patch.statusCode]).toEqual([400, 400, 201, 400]);
    expect(inconnue.json().error).toContain('inconnu');
    expect(mauvaisType.json().error).toContain('date et heure');
    expect(cap.created).toHaveLength(1);
    expect(cap.updated).toEqual([]);
    await server.close();
  });

  it('🔴 sans compte Calendly branché, une automation Calendly n’est ni créée ni modifiée : elle ne partirait jamais', async () => {
    const { server, cap } = app({}, { calendlyBranche: async () => false });
    const post = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, triggerKind: 'calendly_rdv_pris', triggerConfig: {} } });
    const patch = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { triggerKind: 'calendly_rdv_annule', triggerConfig: {} } });
    expect([post.statusCode, patch.statusCode]).toEqual([400, 400]);
    expect(post.json().error).toContain('Calendly');
    expect(cap.created).toEqual([]);
    expect(cap.updated).toEqual([]);
    await server.close();
  });

  it('🔴 la relance Calendly : réglage, scénario et bloc d’invitation, compte branché, sinon rien n’est écrit', async () => {
    const { server, cap } = app();
    const relance = (cfg: Record<string, unknown>) => ({ ...VALID, triggerKind: 'calendly_sans_rdv', triggerConfig: cfg });
    const cas: Array<[Record<string, unknown>, string]> = [
      [{ ...RELANCE, invitationNodeId: '' }, 'invitationNodeId requis'],
      [{ ...RELANCE, invitationWorkflowId: 'wf1' }, 'invitationWorkflowId requis'],
      [{ ...RELANCE, delai: 4, unite: 'minutes' }, 'de 5 minutes'],
      [{ ...RELANCE, invitationWorkflowId: '6a1b2c3d-4e5f-4061-8a7b-8c9d0e1f2a3b' }, 'invitationWorkflowId inconnu'],
      [{ ...RELANCE, invitationNodeId: 'autre' }, 'invitationNodeId absent'],
    ];
    for (const [cfg, raison] of cas) {
      const res = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: relance(cfg) });
      expect(res.statusCode, JSON.stringify(cfg)).toBe(400);
      expect(res.json().error).toContain(raison);
    }
    // 🔴 Une configuration VIDE (ce qu'enverrait un écran qui ne connaît pas le type) est refusée : jamais une relance
    // silencieusement cassée en base.
    const vide = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { triggerKind: 'calendly_sans_rdv', triggerConfig: {} } });
    expect(vide.statusCode).toBe(400);
    expect(vide.json().error).toContain('invitationWorkflowId requis');
    // La configuration et le type voyagent ensemble : une modification qui les donne se juge pareil.
    const patch = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { triggerKind: 'calendly_sans_rdv', triggerConfig: { ...RELANCE, invitationNodeId: 'autre' } } });
    expect(patch.statusCode).toBe(400);
    expect(cap.created).toEqual([]);
    expect(cap.updated).toEqual([]);
    await server.close();
    const sansCalendly = app({}, { calendlyBranche: async () => false });
    const refus = await sansCalendly.server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: relance(RELANCE) });
    expect(refus.statusCode).toBe(400);
    expect(refus.json().error).toContain('Calendly');
    await sansCalendly.server.close();
  });

  it('🔴 une relance Calendly ne part jamais par son propre scénario d’invitation : ni à la création, ni en changeant l’un ou l’autre', async () => {
    // WF_REL est le scénario de relance de l'automation existante. Chacun des deux scénarios est du Builder de t1 (donc
    // ciblable par une automation) et porte un bloc « invit » (donc désignable pour invitation).
    const WF_REL = '7b2c3d4e-5f60-4172-8a93-b4c5d6e7f809';
    const ciblable = {
      scenarioDuRayon: async (wf: string, tenant: string) => tenant === 't1' && (wf === 'wf1' || wf === WF_INVIT || wf === WF_REL),
      blocDInvitation: async (tenant: string, wf: string, bloc: string) =>
        (tenant === 't1' && (wf === WF_INVIT || wf === WF_REL) && bloc === 'invit' ? 'ok' as const : 'bloc_inconnu' as const),
    };
    const existante = {
      id: 'a1', tenantId: 't1', name: 'Relance', enabled: false, triggerKind: 'calendly_sans_rdv' as const, triggerConfig: RELANCE,
      conditionGroup: null, workflowId: WF_REL, startNodeId: null, cooldownSeconds: null, maxFiresPerHour: null, possedePar: null,
      accordMarketing: null, rayon: 'general' as const,
    };
    const { server, cap } = app({ getById: async (id, _t, rayon) => (id === 'a1' && rayon === 'general' ? existante : null) }, ciblable);
    const creation = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, workflowId: WF_INVIT, triggerKind: 'calendly_sans_rdv', triggerConfig: RELANCE } });
    // Le scénario seul, sur une relance existante : le type et la configuration relus.
    const scenarioSeul = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { workflowId: WF_INVIT } });
    // Le réglage seul (type et configuration) qui désigne pour invitation le scénario de relance relu.
    const reglageSeul = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { triggerKind: 'calendly_sans_rdv', triggerConfig: { ...RELANCE, invitationWorkflowId: WF_REL } } });
    expect([creation.statusCode, scenarioSeul.statusCode, reglageSeul.statusCode]).toEqual([400, 400, 400]);
    for (const r of [creation, scenarioSeul, reglageSeul]) expect(r.json().error).toContain('différent du scénario d’invitation');
    expect(cap.created).toEqual([]);
    expect(cap.updated).toEqual([]);
    // Un autre scénario de relance passe.
    const ok = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { workflowId: 'wf1', name: 'Relance RDV' } });
    expect(ok.statusCode).toBe(200);
    await server.close();
  });

  it('une action UUID absente de cet espace ne crée ni ne modifie une automation muette', async () => {
    const { server, cap } = app();
    const cfg = { actionId: '77777777-7777-4777-8777-777777777777' };
    const post = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, triggerKind: 'agent_action', triggerConfig: cfg } });
    const patch = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { triggerKind: 'agent_action', triggerConfig: cfg } });
    expect([post.statusCode, patch.statusCode]).toEqual([400, 400]);
    expect(post.json().error).toContain('cet espace');
    expect(cap.created).toEqual([]);
    expect(cap.updated).toEqual([]);
    await server.close();
  });

  it('réactiver une référence supprimée est refusé, mais la désactivation reste possible', async () => {
    const courante = { id: 'a1', tenantId: 't1', name: 'Rappel', enabled: false, triggerKind: 'avant_date' as const,
      triggerConfig: { fieldKey: 'supprime', delai: 2, unite: 'heures' }, conditionGroup: null, workflowId: 'wf1',
      startNodeId: null, cooldownSeconds: null, maxFiresPerHour: null, possedePar: null, accordMarketing: null, rayon: 'general' as const };
    const { server, cap } = app({ getById: async () => courante });
    const activer = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { enabled: true } });
    const desactiver = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { enabled: false } });
    expect([activer.statusCode, desactiver.statusCode]).toEqual([400, 200]);
    expect(cap.updated).toHaveLength(1);
    expect(cap.updated[0]?.patch).toEqual({ enabled: false });
    await server.close();
  });

  it('🔴 « un champ d’analyse devient » : la même garde anti-boucle que « conversation analysée »', async () => {
    // Une analyse qui oscille (négatif, neutre, négatif) rouvrirait la boucle analyse et scénario avec un délai nul.
    const { server, cap } = app();
    const dev = { ...VALID, triggerKind: 'analyse_devient', triggerConfig: { cle: 'analyse_sentiment', op: 'in', valeur: 'negatif' } };
    const zero = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...dev, cooldownSeconds: 0 } });
    const court = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...dev, cooldownSeconds: 600 } });
    const ok = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...dev, cooldownSeconds: 3600 } });
    const defaut = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...dev, cooldownSeconds: null } });
    expect([zero.statusCode, court.statusCode, ok.statusCode, defaut.statusCode]).toEqual([400, 400, 201, 201]);
    expect(zero.json().error).toContain('un champ d’analyse devient');
    expect(cap.created).toHaveLength(2);
    await server.close();
  });

  it('« conversation analysée » : un anti-rebond court est REFUSÉ (il ferait boucler analyse et scénario)', async () => {
    // Le scénario déclenché écrit dans la conversation, ce qui la rouvre à l'analyse (~25 min plus tard).
    // Avec un anti-rebond nul ou court, un message facturé partirait indéfiniment sans action du client.
    const { server, cap } = app();
    const anal = { ...VALID, triggerKind: 'conversation_analyzed', triggerConfig: { sentiment: 'negatif' } };
    const zero = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...anal, cooldownSeconds: 0 } });
    const court = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...anal, cooldownSeconds: 600 } });
    const ok = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...anal, cooldownSeconds: 3600 } });
    const defaut = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...anal, cooldownSeconds: null } });
    expect([zero.statusCode, court.statusCode, ok.statusCode, defaut.statusCode]).toEqual([400, 400, 201, 201]);
    expect(cap.created).toHaveLength(2);
    await server.close();
  });

  describe('garde anti-boucle : les DEUX sens du PATCH', () => {
    // Le trou attrapé en revue : la garde regardait le corps de la requête, pas l'état effectif. Elle ne
    // fermait donc qu'un sens, et il en existe deux pour rouvrir la boucle analyse <-> scénario.
    it('sens 1 : baisser le délai d’une automation DÉJÀ « conversation analysée » -> refusé', async () => {
      const { server, cap } = app(); // getById('a1') = conversation_analyzed, cooldown 3600
      const res = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { cooldownSeconds: 0 } });
      expect(res.statusCode).toBe(400);
      expect(cap.updated).toEqual([]);
      await server.close();
    });

    it('sens 2 : basculer vers « conversation analysée » une automation au délai DÉJÀ court -> refusé', async () => {
      const { server, cap } = app({
        getById: async () => ({ id: 'a1', tenantId: 't1', name: 'A', enabled: true, triggerKind: 'keyword', triggerConfig: { keywords: ['rdv'] }, conditionGroup: null, workflowId: 'wf1', startNodeId: null, cooldownSeconds: 0, maxFiresPerHour: null, possedePar: null, accordMarketing: null, rayon: 'general' as const }),
      });
      const res = await server.inject({
        method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok),
        payload: { triggerKind: 'conversation_analyzed', triggerConfig: {} },
      });
      expect(res.statusCode).toBe(400);
      expect(cap.updated).toEqual([]);
      await server.close();
    });

    it('délai suffisant -> accepté (la garde ne bloque pas un usage légitime)', async () => {
      const { server, cap } = app();
      const res = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { cooldownSeconds: 7200 } });
      expect(res.statusCode).toBe(200);
      expect(cap.updated).toHaveLength(1);
      await server.close();
    });
  });

  it('un anti-rebond nul reste permis pour les AUTRES déclencheurs (le client doit agir pour relancer)', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, cooldownSeconds: 0 } });
    expect(res.statusCode).toBe(201);
    await server.close();
  });

  it('POST ciblant le scénario d’un AUTRE tenant -> 400, rien créé', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, workflowId: 'wf-autre' } });
    expect(res.statusCode).toBe(400);
    expect(cap.created).toEqual([]);
    await server.close();
  });

  it('un agent ne peut PAS créer / modifier / supprimer (pouvoir d’envoi = admin)', async () => {
    const { server, cap } = app();
    const post = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(agentTok), payload: VALID });
    const patch = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(agentTok), payload: { enabled: true } });
    const del = await server.inject({ method: 'DELETE', url: '/tenants/t1/automations/a1', ...h(agentTok) });
    expect([post.statusCode, patch.statusCode, del.statusCode]).toEqual([403, 403, 403]);
    expect([cap.created, cap.updated, cap.removed]).toEqual([[], [], []]);
    await server.close();
  });

  it('🔴 le menu du déclencheur « action de l’agent IA » : les actions de l’espace de l’URL, lisibles par un agent', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/automations/actions-agent', ...h(agentTok) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ actions: [{ id: ACTION_T1, nom: 'résiliation', agentId: 'ag1', agent: 'Accueil' }] });
    const autre = await server.inject({ method: 'GET', url: '/tenants/AUTRE/automations/actions-agent', ...h(adminTok) });
    expect(autre.statusCode).toBe(403);
    await server.close();
  });

  it('un agent PEUT lire la liste', async () => {
    const { server } = app({ list: async () => [] });
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/automations', ...h(agentTok) });
    expect(res.statusCode).toBe(200);
    await server.close();
  });

  it('🔴 l’adresse de l’admin qui a coché l’accord marketing ne sort que pour un admin ; qui et quand restent pour tous', async () => {
    const le = new Date('2026-11-03T10:00:00Z');
    const attestee = {
      id: 'a1', tenantId: 't1', name: 'A', enabled: true, triggerKind: 'keyword' as const, triggerConfig: { keywords: ['rdv'] },
      conditionGroup: null, workflowId: 'wf1', startNodeId: null, cooldownSeconds: null, maxFiresPerHour: null, possedePar: null,
      accordMarketing: { par: 'u1', email: 'admin@exemple.fr', le }, rayon: 'general' as const,
    };
    const { server } = app({ list: async () => [attestee, { ...attestee, id: 'a2', accordMarketing: null }] });
    const lire = async (tok: string) => (await server.inject({ method: 'GET', url: '/tenants/t1/automations', ...h(tok) })).json().automations;
    const admin = await lire(adminTok);
    expect(admin[0].accordMarketing).toEqual({ par: 'u1', email: 'admin@exemple.fr', le: le.toISOString() });
    const agent = await lire(agentTok);
    expect(agent[0].accordMarketing).toEqual({ par: 'u1', email: null, le: le.toISOString() });
    expect(agent[1].accordMarketing).toBeNull();
    expect(JSON.stringify(agent)).not.toContain('admin@exemple.fr');
    await server.close();
  });

  it('tenant de l’URL != tenant du jeton -> 403 sur toutes les routes', async () => {
    const { server } = app();
    const get = await server.inject({ method: 'GET', url: '/tenants/AUTRE/automations', ...h(adminTok) });
    const post = await server.inject({ method: 'POST', url: '/tenants/AUTRE/automations', ...h(adminTok), payload: VALID });
    const patch = await server.inject({ method: 'PATCH', url: '/tenants/AUTRE/automations/a1', ...h(adminTok), payload: { enabled: true } });
    const del = await server.inject({ method: 'DELETE', url: '/tenants/AUTRE/automations/a1', ...h(adminTok) });
    expect([get.statusCode, post.statusCode, patch.statusCode, del.statusCode]).toEqual([403, 403, 403, 403]);
    await server.close();
  });

  it('sans jeton -> 401', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/automations' });
    expect(res.statusCode).toBe(401);
    await server.close();
  });

  it('PATCH enabled seul -> 200 (le cas courant : activer/désactiver depuis la liste)', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { enabled: true } });
    expect(res.statusCode).toBe(200);
    expect(cap.updated[0]).toMatchObject({ id: 'a1', tenant: 't1', patch: { enabled: true } });
    await server.close();
  });

  it('PATCH d’une config SANS son type -> 400 (sinon une config invalide passerait la validation)', async () => {
    // Le trou attrapé en revue : `{triggerConfig:{keywords:[]}}` seul sautait la validation et laissait une
    // automation « active » incapable de déclencher.
    const { server, cap } = app();
    const cfgOnly = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { triggerConfig: { keywords: [] } } });
    const kindOnly = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { triggerKind: 'keyword' } });
    expect([cfgOnly.statusCode, kindOnly.statusCode]).toEqual([400, 400]);
    expect(cap.updated).toEqual([]);
    await server.close();
  });

  it('PATCH type + config ENSEMBLE -> validé comme à la création', async () => {
    const { server, cap } = app();
    const ok = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { triggerKind: 'keyword', triggerConfig: { keywords: ['facture'] } } });
    const ko = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { triggerKind: 'keyword', triggerConfig: { keywords: [] } } });
    expect([ok.statusCode, ko.statusCode]).toEqual([200, 400]);
    expect(cap.updated).toHaveLength(1);
    await server.close();
  });

  it('PATCH vide -> 400 ; automation inconnue -> 404', async () => {
    const { server } = app();
    const empty = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: {} });
    const unknown = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/zzz', ...h(adminTok), payload: { enabled: true } });
    expect([empty.statusCode, unknown.statusCode]).toEqual([400, 404]);
    await server.close();
  });

  it('DELETE -> 204 ; automation inconnue -> 404', async () => {
    const { server, cap } = app();
    const ok = await server.inject({ method: 'DELETE', url: '/tenants/t1/automations/a1', ...h(adminTok) });
    const ko = await server.inject({ method: 'DELETE', url: '/tenants/t1/automations/zzz', ...h(adminTok) });
    expect([ok.statusCode, ko.statusCode]).toEqual([204, 404]);
    expect(cap.removed).toHaveLength(2); // les deux appels sont scopés tenant, seul l'id connu renvoie true
    await server.close();
  });

  it('🔴 le corps ne peut PAS poser `possedePar` ni `maxFiresPerHour`', async () => {
    // `parseBody` recopie une liste FERMEE de champs, et cette garde dit pourquoi il faut qu'elle le reste.
    // Un client qui pourrait poser `possedePar` se fabriquerait une automation que son propre ecran ne
    // liste plus, ne modifie plus et ne supprime plus (le predicat de possession l'exclut des quatre
    // requetes du store). Un client qui pourrait poser `maxFiresPerHour` desserrerait la garde qui borne
    // des envois factures.
    const { server, cap } = app();
    const res = await server.inject({
      method: 'POST', url: '/tenants/t1/automations', ...h(adminTok),
      payload: { ...VALID, possedePar: 'channelsme_link', maxFiresPerHour: 100_000 },
    });
    expect(res.statusCode).toBe(201);
    expect(cap.created[0]!.input).not.toHaveProperty('possedePar');
    expect(cap.created[0]!.input).not.toHaveProperty('maxFiresPerHour');
    await server.close();
  });
});

/**
 * LE PRO RESSERRÉ (spec offres v2, livraison 5) : les déclencheurs nés d'une analyse ne se créent qu'en Entreprise, la
 * seule offre où elle les déclenche. Un Pro ou un Business qui en créerait un aurait une automation qui ne part jamais.
 */
describe('les déclencheurs nés d’une analyse demandent l’offre qui l’ouvre', () => {
  const ANALYSE = [
    { triggerKind: 'conversation_analyzed', triggerConfig: {}, cooldownSeconds: 3600 },
    { triggerKind: 'analyse_devient', triggerConfig: { cle: 'analyse_sentiment', op: 'in', valeur: 'negatif' } },
  ];
  const sansAnalyse = { analyseOuverte: async () => false };

  it('🔴 refusés à la création hors Entreprise, en 402 qui renvoie à l’Entreprise, sans rien écrire', async () => {
    const { server, cap } = app({}, sansAnalyse);
    for (const d of ANALYSE) {
      const res = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, ...d } });
      expect(res.statusCode, d.triggerKind).toBe(402);
      expect(res.json(), d.triggerKind).toMatchObject({ code: 'plan_feature_unavailable', fonction: 'analyse_avancee' });
      expect(res.json<{ error: string }>().error).toMatch(/Passez en Entreprise/);
    }
    expect(cap.created).toEqual([]);
    // Les autres déclencheurs ne demandent rien, « risque élevé » compris : un STOP, un silence ou un numéro injoignable
    // le font monter sans aucune analyse (`src/engagement/risque.ts`).
    const motCle = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: VALID });
    expect(motCle.statusCode).toBe(201);
    const risque = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, triggerKind: 'risque_eleve', triggerConfig: {} } });
    expect(risque.statusCode).toBe(201);
    await server.close();
  });

  it('🔴 changer le déclencheur d’une automation existante en un déclencheur d’analyse est une création : refusé', async () => {
    const motCle = { id: 'a2', tenantId: 't1', name: 'B', enabled: false, triggerKind: 'keyword' as const, triggerConfig: { keywords: ['rdv'] }, conditionGroup: null, workflowId: 'wf1', startNodeId: null, cooldownSeconds: null, maxFiresPerHour: null, possedePar: null, accordMarketing: null, rayon: 'general' as const };
    const { server, cap } = app({ getById: async (id) => (id === 'a2' ? motCle : null), update: async (id, tenant, rayon, patch) => { cap.updated.push({ id, tenant, rayon, patch }); return true; } }, sansAnalyse);
    const res = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a2', ...h(adminTok), payload: { triggerKind: 'analyse_devient', triggerConfig: { cle: 'analyse_sentiment', op: 'in', valeur: 'negatif' } } });
    expect(res.statusCode).toBe(402);
    expect(cap.updated).toEqual([]);
    await server.close();
  });

  it('une automation d’analyse qui existe déjà (un espace descendu de l’Entreprise) reste modifiable sous son déclencheur', async () => {
    const { server, cap } = app({}, sansAnalyse); // getById('a1') = conversation_analyzed
    const res = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { triggerKind: 'conversation_analyzed', triggerConfig: { unresolvedOnly: true } } });
    expect(res.statusCode).toBe(200);
    const nom = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { name: 'Renommée' } });
    expect(nom.statusCode).toBe(200);
    expect(cap.updated).toHaveLength(2);
    await server.close();
  });

  it('en Entreprise, ils se créent', async () => {
    const { server, cap } = app({}, { analyseOuverte: async () => true });
    for (const d of ANALYSE) {
      const res = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, ...d } });
      expect(res.statusCode, d.triggerKind).toBe(201);
    }
    expect(cap.created).toHaveLength(2);
    await server.close();
  });
});

/**
 * LA CASE D'ACCORD MARKETING (lot 3b du plan mm-hubspot du 2026-11-02, décisions 6 et B). Le corps ne porte qu'un booléen ;
 * le tampon (qui, quand) est posé par le SERVEUR depuis la session. Un tampon forgeable par le corps ferait attester l'accord
 * au nom de n'importe qui, à n'importe quelle date : c'est la trace qu'on montrerait à un contrôle.
 */
describe('la case d’accord marketing', () => {
  it('🔴 cochée à la création : le tampon vient du JETON, jamais du corps', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, accordMarketing: true } });
    expect(res.statusCode).toBe(201);
    expect(cap.created[0]!.input.accordMarketing).toEqual({ par: 'u1' });
    // La réponse rend la case, jamais le tampon.
    expect(res.json().accordMarketing).toBe(true);
    await server.close();
  });

  it('🔴 un tampon fourni dans le corps est REFUSÉ, jamais recopié', async () => {
    const { server, cap } = app();
    for (const accordMarketing of [{ par: 'u-autre', email: 'x@y.z', le: '2020-01-01' }, 'true', 1, null]) {
      const res = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, accordMarketing } });
      expect(res.statusCode, JSON.stringify(accordMarketing)).toBe(400);
      const patch = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { accordMarketing } });
      expect(patch.statusCode, JSON.stringify(accordMarketing)).toBe(400);
    }
    expect(cap.created).toEqual([]);
    expect(cap.updated).toEqual([]);
    await server.close();
  });

  it('création sans la case, ou décochée : aucune attestation', async () => {
    const { server, cap } = app();
    await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: VALID });
    await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, accordMarketing: false } });
    expect(cap.created[0]!.input.accordMarketing ?? null).toBeNull();
    expect(cap.created[1]!.input.accordMarketing).toBeNull();
    await server.close();
  });

  it('🔴 PATCH : la case SEULE est acceptée (sans triggerKind) ; cochée = tampon du jeton, décochée = efface', async () => {
    const { server, cap } = app();
    const coche = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { accordMarketing: true } });
    const decoche = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { accordMarketing: false } });
    expect([coche.statusCode, decoche.statusCode]).toEqual([200, 200]);
    expect(cap.updated.map((u) => u.patch)).toEqual([{ accordMarketing: { par: 'u1' } }, { accordMarketing: null }]);
    await server.close();
  });

  it('🔴 PATCH sans la case (une console d’avant restée ouverte) ne touche PAS l’attestation', async () => {
    const { server, cap } = app();
    await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { name: 'Renommée' } });
    expect(cap.updated[0]!.patch).toEqual({ name: 'Renommée' });
    expect(cap.updated[0]!.patch).not.toHaveProperty('accordMarketing');
    await server.close();
  });

  it('🔴 un agent ne peut ni cocher ni décocher', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(agentTok), payload: { accordMarketing: true } });
    expect(res.statusCode).toBe(403);
    expect(cap.updated).toEqual([]);
    await server.close();
  });
});

describe('🔴 le rayon : l’écran Automation ne mène qu’au Builder (menu « Scénario », lot 1)', () => {
  it('POST : l’automation naît dans le rayon général, et un scénario Shopify de l’espace est refusé comme inconnu', async () => {
    const { server, cap } = app();
    const ok = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: VALID });
    expect(ok.statusCode).toBe(201);
    expect(cap.created[0]?.input.rayon).toBe('general');
    const refus = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, workflowId: 'wf-shopify' } });
    expect(refus.statusCode).toBe(400);
    expect(refus.json<{ error: string }>().error).toBe('workflowId inconnu pour ce tenant');
    expect(cap.created).toHaveLength(1);
    await server.close();
  });

  it('POST : un `rayon` dans le corps est ignoré, jamais écrit', async () => {
    const { server, cap } = app();
    await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, rayon: 'shopify' } });
    expect(cap.created[0]?.input.rayon).toBe('general');
    await server.close();
  });

  /**
   * ⚠️ CE CAS DISAIT LE CONTRAIRE JUSQU'AU LOT 6 : une automation d'un autre rayon se modifiait ici, vers un scénario de SON
   * rayon. Les écritures par identifiant ne touchent désormais que le rayon de l'écran (le général) : une ligne HubSpot ne
   * se relit, ne se modifie ni ne se supprime depuis « Autres », pas même par son identifiant. Le faux répond comme le vrai
   * magasin : seule une lecture du rayon de la ligne la trouve.
   */
  it('🔴 lot 6 : une automation d’un autre rayon est INCONNUE de cet écran (404), même par son identifiant', async () => {
    const hubspot = { id: 'a-hub', tenantId: 't1', name: 'Devis envoyé', enabled: true, triggerKind: 'hubspot_deal_stage' as const, triggerConfig: { pipelineId: 'p1', stageId: 's1' }, conditionGroup: null, workflowId: 'wf-hubspot', startNodeId: null, cooldownSeconds: null, maxFiresPerHour: null, possedePar: null, accordMarketing: null, rayon: 'hubspot' as const };
    const demandes: string[] = [];
    const { server } = app({
      getById: async (id, _t, rayon) => { demandes.push(`lire:${rayon}`); return id === hubspot.id && rayon === hubspot.rayon ? hubspot : null; },
      update: async (id, _t, rayon) => { demandes.push(`modifier:${rayon}`); return id === hubspot.id && rayon === hubspot.rayon; },
      remove: async (id, _t, rayon) => { demandes.push(`supprimer:${rayon}`); return id === hubspot.id && rayon === hubspot.rayon; },
    });
    for (const payload of [{ workflowId: 'wf1' }, { name: 'Renommée' }, { enabled: false }, { enabled: true }]) {
      const res = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a-hub', ...h(adminTok), payload });
      expect(res.statusCode, JSON.stringify(payload)).toBe(404);
    }
    expect((await server.inject({ method: 'DELETE', url: '/tenants/t1/automations/a-hub', ...h(adminTok) })).statusCode).toBe(404);
    expect(demandes.length).toBeGreaterThan(0);
    expect(demandes.filter((d) => !d.endsWith(':general')), 'chaque lecture et écriture par identifiant demande le rayon général').toEqual([]);
    await server.close();
  });

  it('PATCH : le rayon ne se modifie pas, même glissé dans le corps', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { name: 'B', rayon: 'hubspot' } });
    expect(res.statusCode).toBe(200);
    expect(cap.updated).toHaveLength(1);
    expect(cap.updated[0]).toMatchObject({ id: 'a1', rayon: 'general' });
    expect(cap.updated[0]?.patch).not.toHaveProperty('rayon');
    await server.close();
  });

  it('PATCH d’une automation du Builder vers un scénario Shopify : refusé comme inconnu', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a1', ...h(adminTok), payload: { workflowId: 'wf-shopify' } });
    expect(res.statusCode).toBe(400);
    expect(cap.updated).toEqual([]);
    await server.close();
  });

  it('GET : la liste demandée au magasin est celle du rayon général', async () => {
    const demandes: string[] = [];
    const { server } = app({ list: async (_t, rayon) => { demandes.push(rayon); return []; } });
    await server.inject({ method: 'GET', url: '/tenants/t1/automations', ...h(adminTok) });
    expect(demandes).toEqual(['general']);
    await server.close();
  });

  it('DELETE : la suppression demandée au magasin est celle du rayon général', async () => {
    const { server, cap } = app();
    expect((await server.inject({ method: 'DELETE', url: '/tenants/t1/automations/a1', ...h(adminTok) })).statusCode).toBe(204);
    expect(cap.removed).toEqual([{ id: 'a1', tenant: 't1', rayon: 'general' }]);
    await server.close();
  });
});

/**
 * 🔴 LOT 6 DU MENU « SCÉNARIO » : LE CHANGEMENT D'ÉTAPE D'UN DEAL NE SE CRÉE PLUS DANS « AUTRES ». Il devient une ligne
 * d'Automation > HubSpot (décision 8, spec § 2.3) : le créer ici, ou y faire passer une automation existante, est refusé
 * proprement, avec un message qui dit où aller. Une automation « changement d'étape » qui existe déjà reste modifiable sous
 * son déclencheur, comme une automation d'analyse d'un espace descendu de l'Entreprise, mais ne se rallume plus (6b).
 */
describe('🔴 lot 6 : le changement d’étape d’un deal ne se crée plus dans « Autres »', () => {
  const ETAPE = { triggerKind: 'hubspot_deal_stage', triggerConfig: { pipelineId: 'p1', stageId: 's-devis', stageLabel: 'Devis envoyé' } };
  const existante = { id: 'a-etape', tenantId: 't1', name: 'Devis', enabled: true, triggerKind: 'hubspot_deal_stage' as const, triggerConfig: { pipelineId: 'p1', stageId: 's1' }, conditionGroup: null, workflowId: 'wf1', startNodeId: null, cooldownSeconds: null, maxFiresPerHour: null, possedePar: null, accordMarketing: null, rayon: 'general' as const };

  it('POST : refusé (400), le message renvoie à Automation > HubSpot ; rien n’est écrit', async () => {
    const { server, cap } = app();
    for (const config of [ETAPE.triggerConfig, { pipelineId: 'p1', stageId: 's-devis' }]) {
      const res = await server.inject({ method: 'POST', url: '/tenants/t1/automations', ...h(adminTok), payload: { ...VALID, ...ETAPE, triggerConfig: config } });
      expect(res.statusCode).toBe(400);
      expect(res.json<{ error: string }>().error).toMatch(/Automation > HubSpot/);
    }
    expect(cap.created).toEqual([]);
    await server.close();
  });

  it('PATCH : faire passer une automation au changement d’étape est une création : refusé, rien n’est écrit', async () => {
    const motCle = { ...existante, id: 'a-mot', triggerKind: 'keyword' as const, triggerConfig: { keywords: ['rdv'] } };
    const { server, cap } = app({ getById: async (id, _t, rayon) => (id === 'a-mot' && rayon === 'general' ? motCle : null) });
    const res = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a-mot', ...h(adminTok), payload: ETAPE });
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: string }>().error).toMatch(/Automation > HubSpot/);
    expect(cap.updated).toEqual([]);
    await server.close();
  });

  it('une automation « changement d’étape » qui existe déjà reste modifiable sous son déclencheur et s’éteint', async () => {
    const { server, cap } = app({
      getById: async (id, _t, rayon) => (id === 'a-etape' && rayon === 'general' ? existante : null),
      update: async (id, tenant, rayon, patch) => { cap.updated.push({ id, tenant, rayon, patch }); return id === 'a-etape' && rayon === 'general'; },
    });
    for (const payload of [ETAPE, { name: 'Devis envoyé' }, { enabled: false }]) {
      const res = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a-etape', ...h(adminTok), payload });
      expect(res.statusCode, JSON.stringify(payload)).toBe(200);
    }
    expect(cap.updated).toHaveLength(3);
    await server.close();
  });

  /**
   * 🔴 LOT 6B (décision 8) : la bascule éteint les automations « changement d'étape » du Builder, et plus rien ne les
   * rallume (épinglé jusque-là « éteinte ou rallumée », changé délibérément) : l'étape se règle sous Automation > HubSpot, où
   * le circuit l'envoie. Rallumée ici, elle ne servirait plus rien (la route ne publie plus pour le runner).
   */
  it('🔴 lot 6b : la rallumer est refusé (400), avec le message qui renvoie à Automation > HubSpot ; rien n’est écrit', async () => {
    const eteinte = { ...existante, enabled: false };
    const { server, cap } = app({
      getById: async (id, _t, rayon) => (id === 'a-etape' && rayon === 'general' ? eteinte : null),
      update: async (id, tenant, rayon, patch) => { cap.updated.push({ id, tenant, rayon, patch }); return true; },
    });
    for (const payload of [{ enabled: true }, { ...ETAPE, enabled: true }, { name: 'Devis', enabled: true }]) {
      const res = await server.inject({ method: 'PATCH', url: '/tenants/t1/automations/a-etape', ...h(adminTok), payload });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      expect(res.json<{ error: string }>().error, JSON.stringify(payload)).toMatch(/Automation > HubSpot/);
    }
    expect(cap.updated).toEqual([]);
    await server.close();
  });
});

describe('🔴 GET /automations : l’avertissement de fenêtre de chaque ligne (décision 17 : prévenir, jamais refuser)', () => {
  const rapide = { nodes: [{ id: 'r', type: 'quick_message' as const, position: { x: 0, y: 0 }, data: { body: 'Bonjour', name: 'Accueil' } }], edges: [] };
  const ligne = (id: string, triggerKind: 'avant_date' | 'keyword') => ({
    id, tenantId: 't1', name: id, enabled: true, triggerKind, triggerConfig: {}, conditionGroup: null, workflowId: 'wf1',
    startNodeId: null, cooldownSeconds: null, maxFiresPerHour: null, possedePar: null, accordMarketing: null, rayon: 'general' as const,
  });

  it('une automation de date vers un scénario qui commence par un message rapide est avertie ; un mot-clé, non', async () => {
    const demandes: string[][] = [];
    const { server } = app(
      { list: async () => [ligne('date', 'avant_date'), ligne('mot', 'keyword')] },
      { graphesPublies: async (_t, ids) => { demandes.push([...ids]); return new Map([['wf1', rapide]]); } },
    );
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/automations', ...h(adminTok) });
    expect(res.statusCode).toBe(200);
    const lignes = res.json<{ automations: Array<{ id: string; avertissementFenetre: string | null }> }>().automations;
    expect(lignes.find((a) => a.id === 'date')?.avertissementFenetre).toContain('« Accueil »');
    expect(lignes.find((a) => a.id === 'mot')?.avertissementFenetre).toBeNull();
    // Une seule lecture des graphes pour toute la liste, chaque scénario une fois.
    expect(demandes).toEqual([['wf1']]);
    await server.close();
  });

  it('un scénario sans graphe publié lisible : aucun avertissement, et la liste répond', async () => {
    const { server } = app({ list: async () => [ligne('date', 'avant_date')] });
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/automations', ...h(adminTok) });
    expect(res.json<{ automations: Array<{ avertissementFenetre: string | null }> }>().automations[0]?.avertissementFenetre).toBeNull();
    await server.close();
  });
});

describe('🔴 GET /automations ne tombe jamais pour un avertissement (relecture de 2b-1)', () => {
  it('une analyse qui jette laisse la ligne sans avertissement, et la liste répond', async () => {
    const ligne = {
      id: 'date', tenantId: 't1', name: 'date', enabled: true, triggerKind: 'avant_date' as const, triggerConfig: {}, conditionGroup: null,
      workflowId: 'wf1', startNodeId: null, cooldownSeconds: null, maxFiresPerHour: null, possedePar: null, accordMarketing: null, rayon: 'general' as const,
    };
    // Un graphe dont la lecture jette : `nodes` n'est pas un tableau.
    const casse = { nodes: null, edges: [] } as unknown as WorkflowGraph;
    const { server } = app({ list: async () => [ligne] }, { graphesPublies: async () => new Map([['wf1', casse]]) });
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/automations', ...h(adminTok) });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ automations: Array<{ avertissementFenetre: string | null }> }>().automations[0]?.avertissementFenetre).toBeNull();
    await server.close();
  });
});
