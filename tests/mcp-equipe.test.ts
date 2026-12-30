import { describe, it, expect } from 'vitest';
import { OUTILS, membreListe, outilsPour, type DepsMcp } from '../src/mcp/outils';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import type { VueOffre } from '../src/offres/vue';
import type { UserMutation, UserRow } from '../src/user/store.pg';
import { envoisAuOuiInertes } from './routes-inertes';
import { CSM, T, monter } from './mise-en-ligne-fixtures';

/**
 * LES OUTILS DE L'ÉQUIPE (lot 1 du CSM virtuel, B10, livraison 6c) : ce qui DONNE accès à l'espace (inviter, nommer
 * administrateur, réactiver) et le retrait se PRÉPARENT, sans rien écrire ; renommer, rétrograder et désactiver sont
 * directs, au nom de la personne, par les MÊMES fonctions que Compte & équipe (pas sur soi-même).
 */
// Des lettres dans les identifiants : un uuid fait de chiffres seuls est le même en majuscules, un test de casse n'y verrait rien.
const LEA = '4444aaaa-4444-4444-8444-44444444aaaa';
const MOI = '7777bbbb-7777-4777-8777-77777777bbbb';
const PERSONNE = { userId: MOI, autorisationId: CSM.autorisationId };
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;

class FauxMembres {
  readonly appels: string[] = [];
  lignes: UserRow[] = [
    { id: LEA, email: 'lea@client.fr', name: 'Léa Martin', role: 'manager', disabled: false, pending: false, agence: false, createdAt: '2026-11-01T10:00:00.000Z', lastLoginAt: null },
  ];
  async list(tenant: string): Promise<UserRow[]> { return tenant === T ? this.lignes.map((l) => ({ ...l })) : []; }
  async setName(tenant: string, id: string, name: string): Promise<UserMutation> {
    this.appels.push(`nom ${id} ${name}`);
    return tenant === T && this.lignes.some((l) => l.id === id) ? 'ok' : 'not_found';
  }
  async getById(id: string): Promise<{ email: string; name: string | null; role: string } | null> {
    const u = this.lignes.find((l) => l.id === id);
    return u ? { email: u.email, name: u.name, role: u.role } : null;
  }
  async setRole(tenant: string, id: string, role: string): Promise<UserMutation> {
    this.appels.push(`role ${id} ${role}`);
    return tenant === T && this.lignes.some((l) => l.id === id) ? 'ok' : 'not_found';
  }
  async setDisabled(tenant: string, id: string, disabled: boolean): Promise<UserMutation> {
    this.appels.push(`etat ${id} ${disabled}`);
    return tenant === T && this.lignes.some((l) => l.id === id) ? 'ok' : 'not_found';
  }
}

function monterOutils() {
  const membres = new FauxMembres();
  const journal: Array<{ action: string; userId: string | null; detail: unknown }> = [];
  const envois: DepsEnvoisAuOui = {
    ...envoisAuOuiInertes,
    offre: { ...envoisAuOuiInertes.offre, vue: async () => ({ offre: 'business' }) as unknown as VueOffre },
    equipe: {
      ...envoisAuOuiInertes.equipe,
      users: { ...envoisAuOuiInertes.equipe.users, list: (t) => membres.list(t), roleDInvitation: async (_t, role) => role },
    },
  };
  const m = monter({ envois, offre: 'business' });
  const deps = {
    misesEnLigne: m.deps,
    compte: {
      equipe: {
        users: membres,
        audit: async (_t: string, actor: { userId: string | null }, action: string, _cible: unknown, detail: unknown) => { journal.push({ action, userId: actor.userId, detail }); },
      },
    },
  } as unknown as DepsMcp;
  return { deps, membres, journal };
}

describe('les outils de l’équipe (CSM, B10, livraison 6c)', () => {
  it('🔴 invite_member prépare son bouton, sans rien créer ; un nom qui n’est pas un texte est refusé', async () => {
    const { deps, membres } = monterOutils();
    const r = await outil('invite_member').executer(deps, T, { email: 'paul@client.fr', role: 'agent', name: 'Paul' }, PERSONNE) as { recapitulatif: string[]; go_live: { bouton: string } };
    expect(r.go_live.bouton).toBe('Inviter le membre');
    expect(r.recapitulatif[0]).toContain('« paul@client.fr » (Paul)');
    expect(membres.appels).toEqual([]);
    await expect(outil('invite_member').executer(deps, T, { email: 'paul@client.fr', role: 'agent', name: 42 }, PERSONNE)).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(outil('invite_member').executer(deps, T, { email: 'pas-une-adresse', role: 'agent' }, PERSONNE)).rejects.toMatchObject({ code: 'invalid_args' });
  });

  it('🔴 set_member_role : nommer administrateur se PRÉPARE ; un autre rôle change tout de suite, au nom de la personne, jamais le sien', async () => {
    const { deps, membres, journal } = monterOutils();
    const prepare = await outil('set_member_role').executer(deps, T, { member_id: LEA, role: 'admin' }, PERSONNE) as { go_live: { bouton: string } };
    expect(prepare.go_live.bouton).toBe('Nommer administrateur');
    expect(membres.appels).toEqual([]);
    expect(await outil('set_member_role').executer(deps, T, { member_id: LEA, role: 'agent' }, PERSONNE)).toEqual({ id: LEA, role: 'agent' });
    expect(membres.appels).toEqual([`role ${LEA} agent`]);
    expect(journal).toEqual([{ action: 'utilisateur.role_change', userId: MOI, detail: { role: 'agent', roleAvant: 'manager' } }]);
    await expect(outil('set_member_role').executer(deps, T, { member_id: MOI, role: 'agent' }, PERSONNE)).rejects.toMatchObject({ code: 'invalid_args' });
    expect(membres.appels).toHaveLength(1);
  });

  it('🔴 set_member_disabled : désactiver est direct, jamais son propre compte ; réactiver se PRÉPARE', async () => {
    const { deps, membres, journal } = monterOutils();
    expect(await outil('set_member_disabled').executer(deps, T, { member_id: LEA, disabled: true }, PERSONNE)).toEqual({ id: LEA, disabled: true });
    expect(journal).toEqual([{ action: 'utilisateur.desactive', userId: MOI, detail: { disabled: true } }]);
    await expect(outil('set_member_disabled').executer(deps, T, { member_id: MOI, disabled: true }, PERSONNE)).rejects.toMatchObject({ code: 'invalid_args' });
    membres.lignes[0]!.disabled = true;
    const r = await outil('set_member_disabled').executer(deps, T, { member_id: LEA, disabled: false }, PERSONNE) as { go_live: { bouton: string } };
    expect(r.go_live.bouton).toBe('Réactiver le compte');
    expect(membres.appels).toEqual([`etat ${LEA} true`]);
    await expect(outil('set_member_disabled').executer(deps, T, { member_id: LEA }, PERSONNE)).rejects.toMatchObject({ code: 'invalid_args' });
  });

  it('🔴 remove_member prépare son bouton, sans rien supprimer ; rename_member renomme tout de suite', async () => {
    const { deps, membres } = monterOutils();
    const r = await outil('remove_member').executer(deps, T, { member_id: LEA }, PERSONNE) as { go_live: { bouton: string } };
    expect(r.go_live.bouton).toBe('Supprimer le compte');
    expect(membres.appels).toEqual([]);
    expect(await outil('rename_member').executer(deps, T, { member_id: LEA, name: ' Léa M. ' }, PERSONNE)).toEqual({ id: LEA, name: 'Léa M.' });
    expect(await outil('rename_member').executer(deps, T, { member_id: LEA, name: '' }, PERSONNE)).toEqual({ id: LEA, name: null });
    await expect(outil('rename_member').executer(deps, T, { member_id: LEA, name: 'x'.repeat(61) }, PERSONNE)).rejects.toMatchObject({ code: 'invalid_args' });
    // Un identifiant en majuscules part en minuscules, la forme que rend la base.
    await outil('rename_member').executer(deps, T, { member_id: LEA.toUpperCase(), name: 'Léa' }, PERSONNE);
    expect(membres.appels.at(-1)).toBe(`nom ${LEA} Léa`);
  });

  it('🔴 « jamais soi-même » ne se contourne pas par la casse de l’identifiant', async () => {
    const { deps, membres } = monterOutils();
    for (const [n, args] of [['set_member_disabled', { disabled: true }], ['set_member_role', { role: 'agent' }]] as const) {
      await expect(outil(n).executer(deps, T, { member_id: MOI.toUpperCase(), ...args }, PERSONNE), n).rejects.toMatchObject({ code: 'invalid_args' });
    }
    expect(membres.appels).toEqual([]);
  });

  it('🔴 un identifiant mal formé ou inconnu est refusé avant toute écriture', async () => {
    const { deps, membres } = monterOutils();
    for (const n of ['rename_member', 'set_member_role', 'set_member_disabled', 'remove_member']) {
      await expect(outil(n).executer(deps, T, { member_id: 'lea', name: 'X', role: 'agent', disabled: true }, PERSONNE), n).rejects.toMatchObject({ code: 'invalid_args' });
    }
    await expect(outil('set_member_role').executer(deps, T, { member_id: '88888888-8888-4888-8888-888888888888', role: 'agent' }, PERSONNE)).rejects.toMatchObject({ code: 'not_found' });
    expect(membres.appels).toEqual([`role 88888888-8888-4888-8888-888888888888 agent`]);
  });

  it('🔴 chacun est réservé à une personne : une clé d’API ne les voit pas, et sans personne ils refusent', async () => {
    const noms = ['invite_member', 'rename_member', 'set_member_role', 'set_member_disabled', 'remove_member'];
    const cle = outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null }).map((o) => o.nom);
    for (const n of noms) expect(cle, n).not.toContain(n);
    const { deps } = monterOutils();
    for (const n of noms) {
      await expect(outil(n).executer(deps, T, { member_id: LEA, email: 'paul@client.fr', role: 'agent', name: 'X', disabled: true }, null), n).rejects.toMatchObject({ code: 'forbidden' });
    }
  });

  it('🔴 0367 : aucun outil ne touche à un compte tenu par l’agence, ni ne prépare un oui qui échouerait', async () => {
    const { deps, membres, journal } = monterOutils();
    membres.lignes[0]!.agence = true;
    membres.lignes[0]!.disabled = true;
    const tenu = async (): Promise<UserMutation> => 'compte_agence';
    membres.setName = tenu;
    membres.setRole = tenu;
    membres.setDisabled = tenu;
    for (const [nom, args] of [
      ['rename_member', { name: 'X' }], ['set_member_role', { role: 'agent' }], ['set_member_role', { role: 'admin' }],
      ['set_member_disabled', { disabled: true }], ['set_member_disabled', { disabled: false }], ['remove_member', {}],
    ] as const) {
      await expect(outil(nom).executer(deps, T, { member_id: LEA, ...args }, PERSONNE), `${nom} ${JSON.stringify(args)}`)
        .rejects.toMatchObject({ message: expect.stringMatching(/agence/) });
    }
    expect(journal).toEqual([]);
  });

  it('🔴 comptes : aucun outil ne touche à un accès tenu par le compte, et le refus dit où le faire', async () => {
    const { deps, membres, journal } = monterOutils();
    membres.lignes[0]!.duCompte = true;
    membres.lignes[0]!.disabled = true;
    const tenu = async (): Promise<UserMutation> => 'acces_du_compte';
    membres.setName = tenu;
    membres.setRole = tenu;
    membres.setDisabled = tenu;
    for (const [nom, args] of [
      ['rename_member', { name: 'X' }], ['set_member_role', { role: 'agent' }], ['set_member_role', { role: 'admin' }],
      ['set_member_disabled', { disabled: true }], ['set_member_disabled', { disabled: false }], ['remove_member', {}],
    ] as const) {
      await expect(outil(nom).executer(deps, T, { member_id: LEA, ...args }, PERSONNE), `${nom} ${JSON.stringify(args)}`)
        .rejects.toMatchObject({ message: expect.stringMatching(/premier numéro/) });
    }
    expect(journal).toEqual([]);
  });

  it('🔴 list_members dit l’état de chaque membre et le rôle qu’il a VRAIMENT (en formule Pro, administrateur), comme Compte & équipe', async () => {
    const ligne = { id: LEA, name: 'Léa Martin', email: 'lea@client.fr', role: 'manager', disabled: true, pending: false, agence: false, lastLoginAt: '2026-11-20T10:00:00.000Z' };
    const attendu = { id: LEA, name: 'Léa Martin', email: 'lea@client.fr', disabled: true, pending: false, agence: false, last_login_at: '2026-11-20T10:00:00.000Z' };
    // Le câblage passe chaque ligne du dépôt par `membreListe` : son état y est.
    expect(membreListe(ligne)).toEqual({ ...attendu, role: 'manager' });
    for (const [offre, role] of [['business', 'manager'], ['pro', 'admin']] as const) {
      const deps = { listerMembres: async () => [membreListe(ligne)], offres: { offreDe: async () => ({ offre }) } } as unknown as DepsMcp;
      expect(await outil('list_members').executer(deps, T, {}, PERSONNE), offre).toEqual({ members: [{ ...attendu, role }], tronque: false });
    }
  });
});
