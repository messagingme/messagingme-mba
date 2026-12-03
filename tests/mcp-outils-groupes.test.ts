import { describe, it, expect } from 'vitest';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import type { Groupe, RegleGroupe } from '../src/inbox/groupes.pg';
import type { GroupesMcpDep } from '../src/mcp/outils-groupes';
import { REGLES_PAR_DEFAUT, type ReglesAffectation } from '../src/inbox/assignment';

/**
 * LES GROUPES DE L'INBOX DEPUIS CLAUDE (plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`, lot 2) : les
 * mêmes gestes que la carte de Compte & équipe, au nom de la personne, au journal. La fonction d'offre (refus en Pro,
 * avec le lien de l'offre) est celle de chaque outil, tenue par `FONCTION_DES_OUTILS` (`tests/mcp-serveur.test.ts`).
 */

const T = 't-groupes';
const MOI = '7777bbbb-7777-4777-8777-77777777bbbb';
const ALICE = '1111aaaa-1111-4111-8111-11111111aaaa';
const MARC = '2222aaaa-2222-4222-8222-22222222aaaa';
const ETRANGER = '3333aaaa-3333-4333-8333-33333333aaaa';
const G = '9999cccc-9999-4999-8999-99999999cccc';
const PERSONNE = { userId: MOI, autorisationId: 'aut-1' };
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;

class FauxGroupes implements GroupesMcpDep {
  readonly appels: string[] = [];
  groupes: Groupe[] = [];
  async lister(tenant: string): Promise<Groupe[]> { return tenant === T ? structuredClone(this.groupes) : []; }
  async creer(tenant: string, nom: string): Promise<Groupe | 'nom_pris'> {
    this.appels.push(`creer ${nom}`);
    if (this.groupes.some((g) => g.nom.toLowerCase() === nom.toLowerCase())) return 'nom_pris';
    const g: Groupe = { id: G, nom, regle: 'aucune', conversations: 0, membres: [] };
    if (tenant === T) this.groupes.push(g);
    return structuredClone(g);
  }
  async modifier(tenant: string, id: string, patch: { nom?: string; regle?: RegleGroupe }): Promise<Groupe | 'nom_pris' | null> {
    this.appels.push(`modifier ${JSON.stringify(patch)}`);
    const g = tenant === T ? this.groupes.find((x) => x.id === id) : undefined;
    if (!g) return null;
    Object.assign(g, patch);
    return structuredClone(g);
  }
  async supprimer(tenant: string, id: string): Promise<{ rendues: number } | null> {
    this.appels.push(`supprimer ${id}`);
    const g = tenant === T ? this.groupes.find((x) => x.id === id) : undefined;
    if (!g) return null;
    this.groupes = this.groupes.filter((x) => x !== g);
    return { rendues: g.conversations };
  }
  async poserMembre(tenant: string, id: string, userId: string, poids?: number): Promise<boolean> {
    this.appels.push(`poser ${userId} ${poids}`);
    const g = this.groupes.find((x) => x.id === id);
    if (tenant !== T || !g || userId === ETRANGER) return false;
    const m = g.membres.find((x) => x.userId === userId);
    if (m) m.poids = poids ?? m.poids; else g.membres.push({ userId, nom: userId === ALICE ? 'Alice' : 'Marc', role: 'agent', poids: poids ?? 100, desactive: false });
    return true;
  }
  /** Les deux règles de réaffectation (lot 3) : `get_inbox_settings` et `update_inbox_settings`, `tests/mcp-affectation-groupes.test.ts`. */
  regles: ReglesAffectation = { ...REGLES_PAR_DEFAUT };
  async reglesAffectation(tenant: string): Promise<ReglesAffectation> { return tenant === T ? { ...this.regles } : { ...REGLES_PAR_DEFAUT }; }
  async poserReglesAffectation(tenant: string, patch: Partial<ReglesAffectation>): Promise<ReglesAffectation> {
    this.appels.push(`regles ${JSON.stringify(patch)}`);
    if (tenant === T) Object.assign(this.regles, patch);
    return this.reglesAffectation(tenant);
  }
  async retirerMembre(tenant: string, id: string, userId: string): Promise<boolean> {
    this.appels.push(`retirer ${userId}`);
    const g = this.groupes.find((x) => x.id === id);
    if (tenant !== T || !g) return false;
    const avant = g.membres.length;
    g.membres = g.membres.filter((m) => m.userId !== userId);
    return g.membres.length < avant;
  }
}

function monter() {
  const groupes = new FauxGroupes();
  const journal: Array<{ action: string; userId: string | null; cible: unknown; detail: unknown }> = [];
  const deps = {
    compte: {
      equipe: {
        groupes,
        // Les membres de l'espace : Moi, Alice et Marc ; l'étranger n'en est pas.
        users: { list: async (t: string) => (t === T ? [MOI, ALICE, MARC] : []).map((id) => ({ id })) },
        audit: async (_t: string, actor: { userId: string | null }, action: string, cible: unknown, detail: unknown) => {
          journal.push({ action, userId: actor.userId, cible, detail });
        },
      },
    },
  } as unknown as DepsMcp;
  return { deps, groupes, journal };
}

describe('les outils des groupes', () => {
  it('🔴 chacun exige une personne : une clé d’API n’agit pas sur les groupes', async () => {
    const { deps, groupes } = monter();
    for (const nom of ['list_groups', 'create_group', 'update_group', 'delete_group']) {
      await expect(outil(nom).executer(deps, T, { name: 'X', group_id: G }, null)).rejects.toMatchObject({ code: 'forbidden' });
    }
    expect(groupes.appels).toEqual([]);
  });

  it('create_group : le nom ramené à ses bords, la règle traduite, au journal au nom de la personne', async () => {
    const { deps, groupes, journal } = monter();
    const r = await outil('create_group').executer(deps, T, { name: '  Sinistres ', rule: 'round_robin' }, PERSONNE) as { id: string; name: string; rule: string };
    expect(r).toMatchObject({ id: G, name: 'Sinistres', rule: 'round_robin' });
    expect(groupes.appels).toEqual(['creer Sinistres', 'modifier {"regle":"tour_de_role"}']);
    expect(journal).toEqual([{ action: 'groupe.cree', userId: MOI, cible: { kind: 'groupe', id: G }, detail: {} }]);
  });

  it('create_group refuse une règle inconnue, un nom vide ou trop long, et dit un nom déjà pris', async () => {
    const { deps } = monter();
    await expect(outil('create_group').executer(deps, T, { name: 'X', rule: 'fifo' }, PERSONNE)).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(outil('create_group').executer(deps, T, { name: '  ' }, PERSONNE)).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(outil('create_group').executer(deps, T, { name: 'x'.repeat(61) }, PERSONNE)).rejects.toMatchObject({ code: 'invalid_args' });
    await outil('create_group').executer(deps, T, { name: 'Sinistres' }, PERSONNE);
    await expect(outil('create_group').executer(deps, T, { name: 'sinistres' }, PERSONNE)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('🔴 update_group : members est la liste COMPLÈTE, les absents sortent, les autres prennent leur poids', async () => {
    const { deps, groupes, journal } = monter();
    await outil('create_group').executer(deps, T, { name: 'Sinistres' }, PERSONNE);
    await outil('update_group').executer(deps, T, { group_id: G, members: [{ member_id: ALICE }, { member_id: MARC, weight: 50 }] }, PERSONNE);
    const r = await outil('update_group').executer(deps, T, { group_id: G, members: [{ member_id: MARC, weight: 20 }] }, PERSONNE) as { members: Array<{ member_id: string; weight: number }> };
    expect(r.members).toEqual([{ member_id: MARC, name: 'Marc', role: 'agent', weight: 20, disabled: false }]);
    expect(groupes.appels.slice(-2)).toEqual([`retirer ${ALICE}`, `poser ${MARC} 20`]);
    expect(journal.slice(-2).map((j) => j.action)).toEqual(['groupe.membre_retire', 'groupe.membre_pose']);
  });

  it('update_group refuse rien à changer, un doublon, un poids hors bornes, et dit un membre d’un autre espace', async () => {
    const { deps } = monter();
    await outil('create_group').executer(deps, T, { name: 'Sinistres' }, PERSONNE);
    const maj = (args: Record<string, unknown>) => outil('update_group').executer(deps, T, { group_id: G, ...args }, PERSONNE);
    await expect(maj({})).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(maj({ members: [{ member_id: ALICE }, { member_id: ALICE.toUpperCase() }] })).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(maj({ members: [{ member_id: ALICE, weight: 101 }] })).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(maj({ members: [{ member_id: ETRANGER }] })).rejects.toMatchObject({ code: 'not_found' });
    await expect(outil('update_group').executer(deps, T, { group_id: 'pas-un-uuid', name: 'Y' }, PERSONNE)).rejects.toMatchObject({ code: 'invalid_args' });
  });

  it('🔴 un membre d’un autre espace dans la liste : RIEN n’a changé, ni le nom ni les membres (relecture du lot 2)', async () => {
    const { deps, groupes } = monter();
    await outil('create_group').executer(deps, T, { name: 'Sinistres' }, PERSONNE);
    await outil('update_group').executer(deps, T, { group_id: G, members: [{ member_id: ALICE }] }, PERSONNE);
    const avant = groupes.appels.length;
    await expect(outil('update_group').executer(deps, T, { group_id: G, name: 'Nouveau', members: [{ member_id: MARC }, { member_id: ETRANGER }] }, PERSONNE))
      .rejects.toMatchObject({ code: 'not_found', message: expect.stringContaining('rien n’a changé') });
    expect(groupes.appels.slice(avant)).toEqual([]);
    expect(groupes.groupes[0]).toMatchObject({ nom: 'Sinistres', membres: [expect.objectContaining({ userId: ALICE })] });
  });

  it('delete_group : rend le nombre de conversations revenues au pot commun ; un groupe inconnu est refusé', async () => {
    const { deps, groupes, journal } = monter();
    await outil('create_group').executer(deps, T, { name: 'Sinistres' }, PERSONNE);
    groupes.groupes[0]!.conversations = 4;
    const r = await outil('delete_group').executer(deps, T, { group_id: G }, PERSONNE);
    expect(r).toEqual({ group_id: G, conversations_returned_to_unassigned: 4 });
    expect(journal.at(-1)).toMatchObject({ action: 'groupe.supprime', detail: { conversations_rendues: 4 } });
    await expect(outil('delete_group').executer(deps, T, { group_id: G }, PERSONNE)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('list_groups rend la vue de chaque groupe, règle traduite', async () => {
    const { deps } = monter();
    await outil('create_group').executer(deps, T, { name: 'Sinistres', rule: 'random' }, PERSONNE);
    const r = await outil('list_groups').executer(deps, T, {}, PERSONNE) as { groups: Array<{ name: string; rule: string }> };
    expect(r.groups).toEqual([{ id: G, name: 'Sinistres', rule: 'random', conversations_at_group_level: 0, members: [] }]);
  });
});
