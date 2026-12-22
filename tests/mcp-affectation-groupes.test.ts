import { describe, it, expect } from 'vitest';
import { OUTILS, type DepsMcp, type PersonneMcp } from '../src/mcp/outils';
import type { ConversationSummary, ListConversationsOptions } from '../src/inbox/store.pg';
import { DROITS } from '../src/offres/offres';
import { REGLES_PAR_DEFAUT, type ReglesAffectation } from '../src/inbox/assignment';

/**
 * LES OUTILS DE CLAUDE ET LES GROUPES DE L'INBOX (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, lot 3,
 * tâche 3.10) : confier une conversation à un groupe par le MÊME chemin que la console (`envoyerAuGroupe`), la retrouver
 * dans la liste et la lecture, et les deux règles de réaffectation dans les réglages de l'Inbox. Les groupes sont du
 * Business et de l'Entreprise : en Pro, le refus de l'offre, avant toute écriture.
 */
const T = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const CONV = '22222222-2222-4222-8222-222222222222';
const G = '44444444-4444-4444-8444-444444444444';
const MEMBRE = '11111111-1111-4111-8111-111111111111';
const PERSONNE: PersonneMcp = { userId: MEMBRE, autorisationId: 'autorisation-1' };
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const appeler = (deps: DepsMcp, nom: string, args: Record<string, unknown>, personne: PersonneMcp | null = PERSONNE) =>
  outil(nom).executer(deps, T, args, personne) as Promise<Record<string, any>>;

type Envoi = { groupe: { id: string; nom: string }; personne: { id: string; nom: string } | null } | 'groupe_inconnu' | null;

function monter(o: { offre?: 'pro' | 'business'; envoi?: Envoi; groupeDeLaConversation?: string | null } = {}) {
  const appels: unknown[][] = [];
  const listes: ListConversationsOptions[] = [];
  const traces: unknown[][] = [];
  const regles: ReglesAffectation = { ...REGLES_PAR_DEFAUT };
  const offre = o.offre ?? 'business';
  const deps = {
    offres: { offreDe: async () => ({ offre, droits: DROITS[offre], retourEnBaseLe: null, agence: null }) },
    journal: async (...a: unknown[]) => { traces.push(a); },
    inbox: {
      envoyerAuGroupe: async (...a: unknown[]) => {
        appels.push(['envoyerAuGroupe', ...a]);
        return o.envoi === undefined ? { groupe: { id: G, nom: 'Support' }, personne: null } : o.envoi;
      },
      setAssignee: async (...a: unknown[]) => { appels.push(['setAssignee', ...a]); return true; },
      listConversations: async (_t: string, opts: ListConversationsOptions) => {
        listes.push(opts);
        return [{
          id: CONV, contactId: null, profileName: 'Ana', waId: '33600000001', lastMessageAt: '2026-12-01T10:00:00.000Z',
          lastPreview: 'Bonjour', unread: false, controlOwner: 'app_human', assignedTo: null, assignedToName: null,
          assignedGroup: G, assignedGroupName: 'Support',
        }] as unknown as ConversationSummary[];
      },
      getConversationContext: async (id: string) => (id === CONV ? { waId: '33600000001', windowOpen: true, lastInboundAt: null } : null),
      getControlOwner: async () => 'app_human',
      getAssignee: async () => null,
      cibleDe: async () => ({ assignedTo: null, assignedGroup: o.groupeDeLaConversation === undefined ? G : o.groupeDeLaConversation }),
      groupesPourAffectation: async () => [{ id: G, nom: 'Support' }],
    },
    agentIa: { actions: { listerDeLaConversation: async () => [] } },
    application: { filiere: async () => 'api' },
    reglagesInbox: {
      get: async () => ({ agentsPeuventPrendre: false, controlHandbackSeconds: null }),
      setAgentsPeuventPrendre: async (...a: unknown[]) => { appels.push(['setAgentsPeuventPrendre', ...a]); },
      setControlHandbackSeconds: async (...a: unknown[]) => { appels.push(['setControlHandbackSeconds', ...a]); },
    },
    compte: {
      equipe: {
        groupes: {
          reglesAffectation: async () => ({ ...regles }),
          poserReglesAffectation: async (t: string, patch: Partial<ReglesAffectation>) => {
            appels.push(['poserRegles', t, patch]);
            Object.assign(regles, patch);
            return { ...regles };
          },
        },
      },
    },
  } as unknown as DepsMcp;
  return { deps, appels, listes, traces };
}

describe('assign_conversation vers un groupe', () => {
  it('🔴 confié par le MÊME chemin que la console, signé de la personne ; le groupe garde la conversation', async () => {
    const { deps, appels } = monter();
    const r = await appeler(deps, 'assign_conversation', { conversation_id: CONV, group_id: G });
    expect(appels).toEqual([['envoyerAuGroupe', T, { conversationId: CONV }, G, { collaborateur: MEMBRE }]]);
    expect(r).toEqual({ conversation_id: CONV, assigned_to: null, assigned_group: { id: G, name: 'Support' } });
  });

  it('la règle du groupe a choisi quelqu’un : l’état final dit la personne, plus le groupe', async () => {
    const { deps } = monter({ envoi: { groupe: { id: G, nom: 'Support' }, personne: { id: MEMBRE, nom: 'Léa' } } });
    expect(await appeler(deps, 'assign_conversation', { conversation_id: CONV, group_id: G }, null))
      .toEqual({ conversation_id: CONV, assigned_to: MEMBRE, assigned_group: null });
  });

  it('🔴 une seule cible : membre ET groupe, ni l’un ni l’autre, ou un groupe mal formé sont refusés sans rien écrire', async () => {
    const { deps, appels } = monter();
    for (const args of [
      { conversation_id: CONV, member_id: MEMBRE, group_id: G }, { conversation_id: CONV },
      { conversation_id: CONV, group_id: 'support' }, { conversation_id: CONV, member_id: null, group_id: G },
    ]) {
      await expect(appeler(deps, 'assign_conversation', args), JSON.stringify(args)).rejects.toMatchObject({ code: 'invalid_args' });
    }
    expect(appels).toEqual([]);
  });

  it('🔴 en Pro : le refus de l’offre, rien n’est écrit', async () => {
    const { deps, appels } = monter({ offre: 'pro' });
    await expect(appeler(deps, 'assign_conversation', { conversation_id: CONV, group_id: G })).rejects.toMatchObject({ code: 'plan_required' });
    expect(appels).toEqual([]);
  });

  it('un groupe d’un autre espace, ou une conversation inconnue : introuvable', async () => {
    await expect(appeler(monter({ envoi: 'groupe_inconnu' }).deps, 'assign_conversation', { conversation_id: CONV, group_id: G })).rejects.toMatchObject({ code: 'not_found' });
    await expect(appeler(monter({ envoi: null }).deps, 'assign_conversation', { conversation_id: CONV, group_id: G })).rejects.toMatchObject({ code: 'not_found' });
    await expect(appeler(monter().deps, 'assign_conversation', { conversation_id: 'cv-1', group_id: G })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('un membre : l’affectation d’avant, et l’état final dit qu’aucun groupe ne la garde', async () => {
    const { deps, appels } = monter();
    expect(await appeler(deps, 'assign_conversation', { conversation_id: CONV, member_id: MEMBRE }))
      .toEqual({ conversation_id: CONV, assigned_to: MEMBRE, assigned_group: null });
    expect(appels).toEqual([['setAssignee', T, CONV, MEMBRE, { collaborateur: MEMBRE }]]);
  });
});

describe('list_conversations et get_conversation : le groupe qui garde la conversation', () => {
  it('🔴 le filtre `group_id` arrive au magasin comme `?groupe=` ; chaque conversation dit son groupe et son identifiant', async () => {
    const { deps, listes } = monter();
    const r = await appeler(deps, 'list_conversations', { group_id: G });
    expect(listes).toEqual([{ limit: 50, groupe: G }]);
    expect(r.conversations[0]).toMatchObject({ assigned_to: null, assigned_to_id: null, assigned_group: 'Support', assigned_group_id: G });
  });

  it('un groupe mal formé est refusé sans rien lire', async () => {
    const { deps, listes } = monter();
    await expect(appeler(deps, 'list_conversations', { group_id: 'support' })).rejects.toMatchObject({ code: 'invalid_args' });
    expect(listes).toEqual([]);
  });

  it('get_conversation nomme le groupe qui la garde, et `null` sans groupe', async () => {
    expect((await appeler(monter().deps, 'get_conversation', { conversation_id: CONV })).assigned_group).toEqual({ id: G, name: 'Support' });
    expect((await appeler(monter({ groupeDeLaConversation: null }).deps, 'get_conversation', { conversation_id: CONV })).assigned_group).toBeNull();
  });
});

describe('les deux règles de réaffectation dans les réglages de l’Inbox', () => {
  it('get_inbox_settings les rend avec les autres réglages', async () => {
    expect(await appeler(monter().deps, 'get_inbox_settings', {})).toEqual({
      agents_can_take: false, handback_seconds: null, agents_can_reassign: false, managers_outside_groups: true,
      agents_see: 'company', agents_see_unassigned: true, managers_see: 'company', managers_see_unassigned: true,
    });
  });

  it('🔴 update_inbox_settings en Business : seule la règle donnée change, et toutes sont rendues', async () => {
    const { deps, appels } = monter();
    expect(await appeler(deps, 'update_inbox_settings', { agents_can_reassign: true })).toEqual({
      agents_can_take: false, handback_seconds: null, agents_can_reassign: true, managers_outside_groups: true,
      agents_see: 'company', agents_see_unassigned: true, managers_see: 'company', managers_see_unassigned: true,
    });
    expect(appels).toEqual([['poserRegles', T, { agentsPeuventReaffecter: true }]]);
  });

  it('🔴 une règle changée par Claude laisse la même trace que la console, avec l’état avant et après ; sans changement, aucune', async () => {
    const { deps, traces } = monter();
    await appeler(deps, 'update_inbox_settings', { managers_outside_groups: false });
    expect(traces).toEqual([[T, { userId: MEMBRE, email: null }, 'settings.regles_affectation', { kind: 'tenant', id: T }, {
      avant: REGLES_PAR_DEFAUT, apres: { ...REGLES_PAR_DEFAUT, managersHorsGroupes: false }, via: 'mcp',
    }]]);
    await appeler(deps, 'update_inbox_settings', { managers_outside_groups: false });
    expect(traces).toHaveLength(1);
  });

  it('🔴 en Pro : le refus de l’offre AVANT toute écriture, même avec un réglage permis à côté', async () => {
    const { deps, appels } = monter({ offre: 'pro' });
    await expect(appeler(deps, 'update_inbox_settings', { agents_can_take: true, managers_outside_groups: false }))
      .rejects.toMatchObject({ code: 'plan_required' });
    expect(appels).toEqual([]);
    // Sans les règles des groupes, la prise reste réglable en Pro.
    await appeler(deps, 'update_inbox_settings', { agents_can_take: true });
    expect(appels).toEqual([['setAgentsPeuventPrendre', T, true]]);
  });

  it('une règle qui n’est pas un booléen est refusée', async () => {
    await expect(appeler(monter().deps, 'update_inbox_settings', { agents_can_reassign: 'oui' })).rejects.toMatchObject({ code: 'invalid_args' });
  });
});

describe('la visibilité réglée depuis Claude (lot 4)', () => {
  it('🔴 les vues se donnent en anglais et se posent traduites ; rendues telles qu’on les a données', async () => {
    const { deps, appels } = monter();
    const r = await appeler(deps, 'update_inbox_settings', { agents_see: 'own', agents_see_unassigned: false, managers_see: 'groups' });
    expect(appels).toEqual([['poserRegles', T, { visibiliteAgents: 'siennes', visibiliteAgentsNonAffectees: false, visibiliteManagers: 'groupes' }]]);
    expect(r).toMatchObject({ agents_see: 'own', agents_see_unassigned: false, managers_see: 'groups', managers_see_unassigned: true });
  });

  it('une vue hors de sa liste est refusée ; en Pro, la vue est refusée par l’offre avant toute écriture', async () => {
    await expect(appeler(monter().deps, 'update_inbox_settings', { agents_see: 'everything' })).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(appeler(monter().deps, 'update_inbox_settings', { managers_see: 'own' })).rejects.toMatchObject({ code: 'invalid_args' });
    const pro = monter({ offre: 'pro' });
    await expect(appeler(pro.deps, 'update_inbox_settings', { agents_see: 'own' })).rejects.toMatchObject({ code: 'plan_required' });
    expect(pro.appels).toEqual([]);
  });
});
