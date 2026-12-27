import { describe, it, expect } from 'vitest';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import { RECAPITULATIF_EFFACE, executerEnvoi, type DepsEnvoisAuOui, type EnvoiGarde } from '../src/mise-en-ligne/envois';
import type { VueOffre } from '../src/offres/vue';
import { DuplicateEmailError, type UserMutation, type UserRow } from '../src/user/store.pg';
import { LimiteOffreError } from '../src/offres/refus';
import { envoisAuOuiInertes } from './routes-inertes';
import { plafondDuJourPlein, sansPlafondDuJour } from './invitations';
import { ADMIN, AUTRE, CSM, T, monter } from './mise-en-ligne-fixtures';

/**
 * L'ÉQUIPE AU OUI (lot 1 du CSM virtuel, B10, livraison 6c) : ce qui DONNE accès à l'espace (inviter, nommer
 * administrateur, réactiver un compte) et le retrait, qui ne se défait pas. L'outil prépare, un administrateur clique ; le
 * clic relit le membre DANS l'espace et passe par les MÊMES fonctions que Compte & équipe (des faux dont les méthodes
 * lisent `this`, comme le vrai dépôt), au nom de l'administrateur qui clique, et une reprise ne refait rien. L'adresse et
 * le nom de la personne visée ne se gardent que sous `destinataire`, que la fermeture efface.
 */
const LEA = '44444444-4444-4444-8444-444444444444';
const MARC = '55555555-5555-4555-8555-555555555555';
const NOUVEAU = '66666666-6666-4666-8666-666666666666';

class FauxMembres {
  lignes: UserRow[] = [
    { id: LEA, email: 'lea@client.fr', name: 'Léa Martin', role: 'agent', disabled: false, pending: false, agence: false, createdAt: '2026-11-01T10:00:00.000Z', lastLoginAt: '2026-11-20T10:00:00.000Z' },
    { id: MARC, email: 'marc@client.fr', name: null, role: 'manager', disabled: true, pending: false, agence: false, createdAt: '2026-11-02T10:00:00.000Z', lastLoginAt: null },
  ];
  readonly crees: Array<{ email: string; role: string; nom: string | undefined }> = [];
  readonly appels: string[] = [];
  /** Plus de siège libre : la limite de l'offre, levée à la préparation comme à la création. */
  complet = false;
  /** Une formule Pro : tout membre y est administrateur. */
  pro = false;
  /** Une coupure juste après la création du compte en attente, une fois. */
  panne = false;
  dernierAdmin = false;
  /** Plus de place pour un compte de plus : la limite que la réactivation lève au clic. */
  limiteAuClic = false;
  async list(tenant: string): Promise<UserRow[]> { return tenant === T ? this.lignes.map((l) => ({ ...l })) : []; }
  async roleDInvitation(tenant: string, role: string): Promise<string> {
    if (this.complet) throw new LimiteOffreError(tenant, 'utilisateurs', 3, { siege: { cible: 4, periodicite: 'mois', prixHtCentimes: 900, devise: 'eur' } });
    return this.pro ? 'admin' : role;
  }
  async createPending(tenant: string, email: string, role: string, name?: string): Promise<UserRow> {
    if (this.lignes.some((l) => l.email === email)) throw new DuplicateEmailError();
    const u: UserRow = { id: NOUVEAU, email, name: name ? name : null, role: await this.roleDInvitation(tenant, role), disabled: false, pending: true, agence: false, createdAt: '2026-11-29T10:00:00.000Z', lastLoginAt: null };
    this.lignes.push(u);
    this.crees.push({ email, role: u.role, nom: name });
    if (this.panne) { this.panne = false; throw new Error('coupure après la création'); }
    return { ...u };
  }
  async getById(id: string): Promise<{ email: string; name: string | null; role: string } | null> {
    if (id === ADMIN.userId) return { email: 'admin@client.fr', name: 'Alex Admin', role: 'admin' };
    const u = this.lignes.find((l) => l.id === id);
    return u ? { email: u.email, name: u.name, role: u.role } : null;
  }
  async getTenantName(tenant: string): Promise<string | null> { return tenant === T ? 'Boutique Léa' : null; }
  async setRole(tenant: string, id: string, role: string): Promise<UserMutation> {
    this.appels.push(`role ${id} ${role}`);
    const u = this.lignes.find((l) => l.id === id);
    if (tenant !== T || !u) return 'not_found';
    u.role = role;
    if (this.panne) { this.panne = false; throw new Error('coupure après le rôle'); }
    return 'ok';
  }
  async setDisabled(tenant: string, id: string, disabled: boolean): Promise<UserMutation> {
    if (this.limiteAuClic && !disabled) throw new LimiteOffreError(tenant, 'utilisateurs', 3);
    this.appels.push(`etat ${id} ${disabled}`);
    const u = this.lignes.find((l) => l.id === id);
    if (tenant !== T || !u) return 'not_found';
    u.disabled = disabled;
    if (this.panne) { this.panne = false; throw new Error('coupure après l’état'); }
    return 'ok';
  }
  async deleteUser(tenant: string, id: string): Promise<UserMutation> {
    this.appels.push(`retrait ${id}`);
    if (this.dernierAdmin) return 'last_admin';
    const i = this.lignes.findIndex((l) => l.id === id);
    if (tenant !== T || i < 0) return 'not_found';
    this.lignes.splice(i, 1);
    if (this.panne) { this.panne = false; throw new Error('coupure après le retrait'); }
    return 'ok';
  }
}

function monterEquipe() {
  const membres = new FauxMembres();
  const envoyes: Array<{ to: string; subject: string; text: string }> = [];
  /** L'offre de l'espace, sous son nom public, que les relevés lisent pour le rôle effectif. */
  const vue = { offre: 'business' as VueOffre['offre'] };
  const envois: DepsEnvoisAuOui = {
    ...envoisAuOuiInertes,
    offre: { ...envoisAuOuiInertes.offre, vue: async () => ({ offre: vue.offre }) as unknown as VueOffre },
    equipe: {
      users: membres,
      invitation: {
        createInviteToken: async () => 'jeton-brut',
        sendEmail: async (m) => { envoyes.push({ to: m.to, subject: m.subject, text: m.text }); },
        consoleDe: async () => 'https://console.example', signatureDe: async () => null,
        placeDuJour: sansPlafondDuJour,
      },
    },
  };
  return { m: monter({ envois, offre: 'business' }), membres, envoyes, vue, envois };
}

describe('inviter un membre au oui (CSM, B10, livraison 6c)', () => {
  it('🔴 préparée sans rien créer ni envoyer ; au clic, l’invitation de Compte & équipe, au nom de l’admin qui clique, une fois', async () => {
    const { m, membres, envoyes } = monterEquipe();
    const r = await proposer(m.deps, T, CSM, [{ type: 'invitation_membre', email: ' Paul@Client.fr ', role: 'agent', nom: 'Paul' }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Inviter le membre');
    expect(r.valeur.recapitulatif).toEqual([
      '« paul@client.fr » (Paul) reçoit dès votre clic un e-mail pour rejoindre l’espace, avec le rôle agent.',
      'Le lien de l’e-mail vaut 7 jours ; tant qu’il n’est pas accepté, le compte n’ouvre rien.',
    ]);
    expect(membres.crees).toEqual([]);
    expect(envoyes).toEqual([]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'invite', emailEnvoye: true } }] });
    expect(membres.crees).toEqual([{ email: 'paul@client.fr', role: 'agent', nom: 'Paul' }]);
    // L'e-mail nomme l'admin qui a cliqué, pas la personne qui a préparé dans Claude.
    expect(envoyes).toEqual([expect.objectContaining({ to: 'paul@client.fr', subject: 'Rejoignez Boutique Léa sur Messaging Me' })]);
    expect(envoyes[0]!.text).toContain('Alex Admin (admin@client.fr) vous invite');
    expect(envoyes[0]!.text).toContain('https://console.example/invite/jeton-brut');
    expect(m.audit.filter((a) => a.action === 'utilisateur.invite')).toEqual([
      { action: 'utilisateur.invite', userId: ADMIN.userId, detail: { role: 'agent', emailSent: true } },
    ]);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(envoyes).toHaveLength(1);
    // Fermée, la mise en ligne ne garde plus rien de la personne invitée.
    const fermee = await m.store.lire(T, r.valeur.id);
    expect(fermee).toMatchObject({ recapitulatif: [RECAPITULATIF_EFFACE], empreinte: 'expurgee' });
    expect(JSON.stringify(fermee)).not.toMatch(/paul@|Paul/);
  });

  it('🔴 en formule Pro, la page dit que la personne sera administrateur, et ce que ce rôle ouvre', async () => {
    const { m, membres } = monterEquipe();
    membres.pro = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'invitation_membre', email: 'paul@client.fr', role: 'agent', nom: '' }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toEqual([
      '« paul@client.fr » reçoit dès votre clic un e-mail pour rejoindre l’espace, avec le rôle administrateur. En formule Pro, tout membre est administrateur.',
      'Un administrateur a accès à tout : l’offre et sa facturation, les clés d’API, l’équipe.',
      'Le lien de l’e-mail vaut 7 jours ; tant qu’il n’est pas accepté, le compte n’ouvre rien.',
    ]);
  });

  it('🔴 refusée à la préparation comme Compte & équipe la refuse : l’adresse, le rôle, un compte déjà là, plus de siège', async () => {
    const { m, membres } = monterEquipe();
    const essai = (email: string, role: string, nom = '') => proposer(m.deps, T, CSM, [{ type: 'invitation_membre', email, role, nom }]);
    expect(await essai('pas-une-adresse', 'agent')).toMatchObject({ ok: false, statut: 400, erreur: 'email invalide' });
    expect(await essai('paul@client.fr', 'proprietaire')).toMatchObject({ ok: false, statut: 400 });
    expect(await essai('paul@client.fr', 'agent', 'x'.repeat(61))).toMatchObject({ ok: false, statut: 400 });
    // Une adresse déjà là, invitation en attente comprise, sans égard pour la casse.
    expect(await essai('LEA@client.fr', 'agent')).toMatchObject({ ok: false, statut: 409 });
    membres.complet = true;
    expect(await essai('paul@client.fr', 'agent')).toMatchObject({
      ok: false, statut: 402, details: { code: 'plan_limit_reached', siege: { cible: 4, periodicite: 'mois', prixHtCentimes: 900, devise: 'eur' } },
    });
    expect(membres.crees).toEqual([]);
  });

  it('🔴 une reprise après une coupure, le compte déjà créé : « déjà invité », aucun second e-mail', async () => {
    const { m, membres, envoyes } = monterEquipe();
    membres.panne = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'invitation_membre', email: 'paul@client.fr', role: 'agent', nom: 'Paul' }]);
    if (!r.ok) throw new Error(r.erreur);
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    // L'invitation acceptée entre-temps : elle est faite, la reprise le dit aussi.
    membres.lignes.find((l) => l.email === 'paul@client.fr')!.pending = false;
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deja_invite' } }] });
    expect(membres.crees).toHaveLength(1);
    expect(envoyes).toEqual([]);
  });

  it('🔴 le plafond du jour des invitations au nom d’une agence vaut aussi au oui : refusée avec sa phrase, rien n’est créé ni envoyé', async () => {
    const { m, membres, envoyes, envois } = monterEquipe();
    envois.equipe.invitation.placeDuJour = plafondDuJourPlein;
    const r = await proposer(m.deps, T, CSM, [{ type: 'invitation_membre', email: 'paul@client.fr', role: 'agent', nom: 'Paul' }]);
    if (!r.ok) throw new Error(r.erreur);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur.actions[0]!.resultat).toEqual({
      ok: false, code: 'refuse', message: 'Le plafond d’invitations du jour est atteint. Réessayez demain : il repart à minuit, heure de Paris.',
    });
    expect(membres.crees).toEqual([]);
    expect(envoyes).toEqual([]);
  });

  it('🔴 une reprise qui trouve le plafond plein, le compte déjà créé : « déjà invité », pas un refus', async () => {
    const { m, membres, envoyes, envois } = monterEquipe();
    membres.panne = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'invitation_membre', email: 'paul@client.fr', role: 'agent', nom: 'Paul' }]);
    if (!r.ok) throw new Error(r.erreur);
    expect((await accepter(m.deps, T, r.valeur.id, ADMIN)).ok).toBe(true);
    // Entre la coupure et la reprise, l'agence a dépensé le reste de son jour.
    envois.equipe.invitation.placeDuJour = plafondDuJourPlein;
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deja_invite' } }] });
    expect(membres.crees).toHaveLength(1);
    expect(envoyes).toEqual([]);
  });

  it('🔴 l’adresse et le nom de la personne invitée ne se gardent que sous `destinataire`, ce que la fermeture efface', async () => {
    const { m } = monterEquipe();
    const r = await proposer(m.deps, T, CSM, [{ type: 'invitation_membre', email: 'paul@client.fr', role: 'agent', nom: 'Paul Durand' }]);
    if (!r.ok) throw new Error(r.erreur);
    const action = { ...(await m.store.lire(T, r.valeur.id))!.actions[0]! } as Record<string, unknown>;
    expect(action.destinataire).toEqual({ email: 'paul@client.fr', nom: 'Paul Durand' });
    delete action.destinataire;
    expect(JSON.stringify(action)).not.toMatch(/paul|Durand/i);
  });
});

describe('nommer administrateur, réactiver, retirer un membre au oui (CSM, B10, livraison 6c)', () => {
  it('🔴 nommer administrateur : préparé sans rien changer, la page dit ce que ce rôle ouvre ; le clic le fait au nom de l’admin', async () => {
    const { m, membres } = monterEquipe();
    const r = await proposer(m.deps, T, CSM, [{ type: 'promotion_admin', membre: LEA }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Nommer administrateur');
    expect(r.valeur.recapitulatif).toEqual([
      '« lea@client.fr » (Léa Martin) reçoit le rôle d’administrateur dès votre clic, à la place du rôle agent.',
      'Un administrateur a accès à tout : l’offre et sa facturation, les clés d’API, l’équipe.',
    ]);
    expect(membres.appels).toEqual([]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'admin_nomme' } }] });
    expect(membres.appels).toEqual([`role ${LEA} admin`]);
    expect(m.audit.filter((a) => a.action === 'utilisateur.role_change')).toEqual([
      { action: 'utilisateur.role_change', userId: ADMIN.userId, detail: { role: 'admin', roleAvant: 'agent' } },
    ]);
  });

  it('🔴 un membre déjà administrateur, ou devenu administrateur depuis la préparation : refusé, rien n’est refait', async () => {
    const { m, membres } = monterEquipe();
    membres.lignes[0]!.role = 'admin';
    expect(await proposer(m.deps, T, CSM, [{ type: 'promotion_admin', membre: LEA }])).toMatchObject({ ok: false, statut: 409 });
    membres.lignes[0]!.role = 'agent';
    const r = await proposer(m.deps, T, CSM, [{ type: 'promotion_admin', membre: LEA }]);
    if (!r.ok) throw new Error(r.erreur);
    membres.lignes[0]!.role = 'admin';
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(membres.appels).toEqual([]);
  });

  it('🔴 une reprise après une coupure, le geste déjà fait : « déjà administrateur », « déjà actif », rien n’est refait ni journalisé', async () => {
    const { m, membres } = monterEquipe();
    for (const [demande, etat] of [[{ type: 'promotion_admin', membre: LEA }, 'deja_admin'], [{ type: 'reactivation_membre', membre: MARC }, 'deja_actif']] as const) {
      membres.panne = true;
      const r = await proposer(m.deps, T, CSM, [demande]);
      if (!r.ok) throw new Error(r.erreur);
      const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
      expect(coupee.ok && coupee.valeur.etat, demande.type).toBe('interrompue');
      const v = await reprendre(m.deps, T, r.valeur.id);
      expect(v.ok && v.valeur, demande.type).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat } }] });
    }
    expect(membres.appels).toEqual([`role ${LEA} admin`, `etat ${MARC} false`]);
    expect(m.audit.filter((a) => a.action === 'utilisateur.role_change' || a.action === 'utilisateur.desactive')).toEqual([]);
  });

  it('🔴 réactiver un compte désactivé : la page le dit, le clic le fait ; un compte actif ne se prépare pas', async () => {
    const { m, membres } = monterEquipe();
    expect(await proposer(m.deps, T, CSM, [{ type: 'reactivation_membre', membre: LEA }])).toMatchObject({ ok: false, statut: 409 });
    const r = await proposer(m.deps, T, CSM, [{ type: 'reactivation_membre', membre: MARC }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Réactiver le compte');
    expect(r.valeur.recapitulatif).toEqual([
      'Le compte de « marc@client.fr » est réactivé dès votre clic : la personne peut de nouveau se connecter, avec le rôle manager.',
    ]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'membre_reactive' } }] });
    expect(membres.appels).toEqual([`etat ${MARC} false`]);
    expect(m.audit.filter((a) => a.action === 'utilisateur.desactive')).toEqual([
      { action: 'utilisateur.desactive', userId: ADMIN.userId, detail: { disabled: false } },
    ]);
  });

  it('🔴 retirer : la page dit que c’est irréversible ; le clic supprime le compte, une fois ; une reprise le dit « déjà supprimé »', async () => {
    const { m, membres } = monterEquipe();
    const r = await proposer(m.deps, T, CSM, [{ type: 'retrait_membre', membre: LEA }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Supprimer le compte');
    expect(r.valeur.recapitulatif).toEqual([
      'Le compte de « lea@client.fr » (Léa Martin), agent, est supprimé dès votre clic.',
      'C’est irréversible : pour que la personne revienne, il faudra l’inviter de nouveau.',
    ]);
    expect(membres.appels).toEqual([]);
    membres.panne = true;
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deja_retire' } }] });
    expect(membres.lignes.map((l) => l.id)).toEqual([MARC]);
  });

  it('🔴 le clic garde les règles de la console : pas sur soi-même, un administrateur actif au moins', async () => {
    const { m, membres } = monterEquipe();
    // L'admin qui clique est la personne visée : refusé, rien n'est supprimé.
    membres.lignes.push({ id: ADMIN.userId, email: 'admin@client.fr', name: 'Alex Admin', role: 'admin', disabled: false, pending: false, agence: false, createdAt: '2026-11-01T10:00:00.000Z', lastLoginAt: null });
    const r = await proposer(m.deps, T, CSM, [{ type: 'retrait_membre', membre: ADMIN.userId }]);
    if (!r.ok) throw new Error(r.erreur);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, message: 'vous ne pouvez pas supprimer votre propre compte' } }] });
    expect(membres.appels).toEqual([]);
    membres.dernierAdmin = true;
    const r2 = await proposer(m.deps, T, CSM, [{ type: 'retrait_membre', membre: LEA }]);
    if (!r2.ok) throw new Error(r2.erreur);
    const v2 = await accepter(m.deps, T, r2.valeur.id, ADMIN);
    expect(v2.ok && v2.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, message: 'au moins un administrateur actif est requis' } }] });
  });

  it('🔴 en formule Pro, tout membre est administrateur : nommer administrateur est refusé, la réactivation le dit', async () => {
    const { m, vue } = monterEquipe();
    vue.offre = 'pro';
    expect(await proposer(m.deps, T, CSM, [{ type: 'promotion_admin', membre: LEA }])).toMatchObject({
      ok: false, statut: 409, details: { code: 'roles_en_business' },
    });
    const r = await proposer(m.deps, T, CSM, [{ type: 'reactivation_membre', membre: MARC }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toEqual([
      'Le compte de « marc@client.fr » est réactivé dès votre clic : la personne peut de nouveau se connecter, avec le rôle administrateur. En formule Pro, tout membre est administrateur.',
      'Un administrateur a accès à tout : l’offre et sa facturation, les clés d’API, l’équipe.',
    ]);
  });

  it('🔴 un nom affiché ne se fait pas passer pour une autre adresse : l’adresse d’abord, le nom sans guillemets ni caractères de direction', async () => {
    const { m, membres } = monterEquipe();
    membres.lignes[0]!.name = '\u202eLéa » (boss@client.fr) «';
    const r = await proposer(m.deps, T, CSM, [{ type: 'retrait_membre', membre: LEA }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif[0]).toBe('Le compte de « lea@client.fr » (Léa  (boss@client.fr)), agent, est supprimé dès votre clic.');
  });

  it('🔴 une limite de l’offre levée au clic (plus de place pour un compte réactivé) : refusée, avec la phrase de l’offre', async () => {
    const { m, membres } = monterEquipe();
    const r = await proposer(m.deps, T, CSM, [{ type: 'reactivation_membre', membre: MARC }]);
    if (!r.ok) throw new Error(r.erreur);
    membres.limiteAuClic = true;
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'plan_limit_reached' } }] });
    expect(membres.appels).toEqual([]);
  });

  it('🔴 une reprise qui ne trouve plus la personne visée (effacée, trop ancienne) ne s’exécute pas à l’aveugle', async () => {
    const { m, membres, envois } = monterEquipe();
    const auteur = { auth: { userId: ADMIN.userId } };
    for (const type of ['promotion_admin', 'reactivation_membre', 'retrait_membre', 'invitation_membre'] as const) {
      const g = { type, nom: 'x', membre: LEA, role: 'agent', roleEffectif: 'agent', desactive: false } as unknown as EnvoiGarde;
      expect(await executerEnvoi(envois, T, g, auteur, m.deps.audit, {} as never), type).toMatchObject({ ok: false, code: 'efface' });
    }
    expect(membres.appels).toEqual([]);
    expect(membres.crees).toEqual([]);
  });

  it('🔴 un membre d’un autre espace, ou inconnu, ne se prépare pas ; son nom et son adresse ne se gardent que sous `destinataire`', async () => {
    const { m } = monterEquipe();
    for (const type of ['promotion_admin', 'reactivation_membre', 'retrait_membre'] as const) {
      expect(await proposer(m.deps, AUTRE, CSM, [{ type, membre: LEA }]), type).toMatchObject({ ok: false, statut: 404 });
      expect(await proposer(m.deps, T, CSM, [{ type, membre: NOUVEAU }]), type).toMatchObject({ ok: false, statut: 404 });
    }
    const r = await proposer(m.deps, T, CSM, [{ type: 'retrait_membre', membre: LEA }]);
    if (!r.ok) throw new Error(r.erreur);
    const action = { ...(await m.store.lire(T, r.valeur.id))!.actions[0]! } as Record<string, unknown>;
    expect(action.destinataire).toEqual({ email: 'lea@client.fr', nom: 'Léa Martin' });
    delete action.destinataire;
    expect(JSON.stringify(action)).not.toMatch(/lea@|Léa/);
  });
});
