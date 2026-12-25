import { describe, it, expect } from 'vitest';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import type { ApiKeyRow } from '../src/auth/api-key-store.pg';
import type { AutorisationListee, CreationsDeLApplication } from '../src/oauth/store.pg';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, AUTRE, CSM, T, monter } from './mise-en-ligne-fixtures';

/**
 * LES RÉVOCATIONS DU COMPTE AU OUI (lot 1 du CSM virtuel, B10, livraison 6b) : une clé d'API, ou une application autorisée
 * et ce qu'elle a créé. Une intégration s'arrête et rien ne la rattrape : l'outil prépare, un administrateur clique. Le
 * clic relit la clé ou l'application DANS l'espace ; la révocation passe par les MÊMES dépôts que la console (des faux dont
 * les méthodes lisent `this`, comme les vrais) et écrit le MÊME journal, au nom de l'administrateur qui clique ; une
 * reprise ne refait rien. Rien de ce qui est gardé ne nomme la personne qui avait autorisé l'application.
 */
const CLE = '11111111-1111-4111-8111-111111111111';
const APPLI = '22222222-2222-4222-8222-222222222222';
const DERNIER = '2026-11-20T10:00:00.000Z';

class FauxCles {
  readonly revoquees: string[] = [];
  /** Une coupure après l'écriture en base, une fois. */
  panne = false;
  lignes: ApiKeyRow[] = [{
    id: CLE, name: 'Mon application', scopes: ['contacts:read'], createdAt: '2026-11-01T10:00:00.000Z', lastUsedAt: DERNIER,
    revokedAt: null, application: { nom: 'Claude Code', marque: 'epingle', hote: null },
  }];
  async listByTenant(tenant: string): Promise<ApiKeyRow[]> { return tenant === T ? this.lignes.map((l) => ({ ...l })) : []; }
  async revoke(tenant: string, id: string): Promise<boolean> {
    const l = this.lignes.find((x) => x.id === id);
    if (tenant !== T || !l || l.revokedAt !== null) return false;
    l.revokedAt = '2026-11-29T10:00:00.000Z';
    this.revoquees.push(id);
    if (this.panne) { this.panne = false; throw new Error('coupure après la révocation'); }
    return true;
  }
}

class FaussesAutorisations {
  readonly revoquees: string[] = [];
  /** Une coupure après l'écriture en base, une fois. */
  panne = false;
  revoquee = false;
  connectee = true;
  creations: CreationsDeLApplication = { cles: [{ id: CLE, name: 'Mon application' }], adresses: [{ id: 'a1', url: 'https://hooks.client.fr/x' }] };
  async lister(tenant: string): Promise<AutorisationListee[]> {
    if (tenant !== T || (this.revoquee && this.creations.cles.length + this.creations.adresses.length === 0)) return [];
    return [{
      id: APPLI, clientId: 'mcl_client', userId: 'u-admin', email: 'admin@client.fr', nom: 'Léa Admin', scopes: ['mcp:read', 'mcp:write'],
      creeLe: '2026-11-01T10:00:00.000Z', dernierUsageLe: DERNIER, clientNom: 'Zapier', clientMarque: 'declaree', clientHote: 'zapier.com',
      creations: { cles: [...this.creations.cles], adresses: [...this.creations.adresses] }, connectee: this.connectee,
    }];
  }
  async revoquer(tenant: string, id: string): Promise<CreationsDeLApplication | null> {
    if (tenant !== T || id !== APPLI) return null;
    const coupees = this.creations;
    if (this.revoquee && coupees.cles.length + coupees.adresses.length === 0) return null;
    this.revoquee = true;
    this.connectee = false;
    this.creations = { cles: [], adresses: [] };
    this.revoquees.push(id);
    if (this.panne) { this.panne = false; throw new Error('coupure après la révocation'); }
    return coupees;
  }
}

function monterCompte() {
  const cles = new FauxCles();
  const autorisations = new FaussesAutorisations();
  const envois: DepsEnvoisAuOui = { ...envoisAuOuiInertes, revocations: { cles, autorisations } };
  return { m: monter({ envois, offre: 'base' }), cles, autorisations };
}

describe('révoquer une clé d’API au oui (CSM, B10, livraison 6b)', () => {
  it('🔴 préparée sans rien révoquer, la page dit ce qui s’arrête ; le clic révoque, une fois, et le journal nomme l’admin', async () => {
    const { m, cles } = monterCompte();
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_cle', cle: CLE }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Révoquer la clé d’API');
    expect(r.valeur.recapitulatif).toEqual([
      'La clé d’API « Mon application » est révoquée dès votre clic : l’application qui s’en sert ne peut plus appeler l’API.',
      'Elle a été créée par l’application « Claude Code ».',
      'Une clé révoquée ne se rétablit pas : il faudra en créer une autre et la poser dans cette application.',
    ]);
    expect(cles.revoquees).toEqual([]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'revoquee' } }] });
    expect(cles.revoquees).toEqual([CLE]);
    expect(m.audit.filter((a) => a.action === 'cle_api.revoquee')).toEqual([{ action: 'cle_api.revoquee', userId: ADMIN.userId, detail: {} }]);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(cles.revoquees).toHaveLength(1);
  });

  it('🔴 une reprise après une coupure, la clé déjà révoquée : rien n’est refait', async () => {
    const { m, cles } = monterCompte();
    cles.panne = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_cle', cle: CLE }]);
    if (!r.ok) throw new Error(r.erreur);
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deja_revoquee' } }] });
    expect(cles.revoquees).toEqual([CLE]);
  });

  it('🔴 une clé d’un autre espace, inconnue, mal formée ou déjà révoquée ne se prépare pas ; révoquée depuis, le clic est refusé', async () => {
    const { m, cles } = monterCompte();
    for (const [tenant, cle] of [[AUTRE, CLE], [T, '33333333-3333-4333-8333-333333333333'], [T, 'cle-1']] as const) {
      expect(await proposer(m.deps, tenant, CSM, [{ type: 'revocation_cle', cle }]), `${tenant} ${cle}`).toMatchObject({ ok: false, statut: 404 });
    }
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_cle', cle: CLE }]);
    if (!r.ok) throw new Error(r.erreur);
    cles.lignes[0]!.revokedAt = '2026-11-29T09:00:00.000Z';
    // Au clic, un relevé refusé rend le bouton caduc (409), comme pour un renvoi repris depuis la préparation.
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(await proposer(m.deps, T, CSM, [{ type: 'revocation_cle', cle: CLE }])).toMatchObject({ ok: false, statut: 404 });
    expect(cles.revoquees).toEqual([]);
  });

  it('une clé jamais utilisée, sans application : la page le dit, sans ligne vide', async () => {
    const { m, cles } = monterCompte();
    cles.lignes[0] = { ...cles.lignes[0]!, lastUsedAt: null, application: null };
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_cle', cle: CLE }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toHaveLength(2);
    expect(r.valeur.recapitulatif[0]).toMatch(/Elle n’a encore jamais servi\.$/);
  });

  it('🔴 une clé qui sert se révoque : un appel entre la préparation et le clic ne rend pas le bouton caduc', async () => {
    const { m, cles } = monterCompte();
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_cle', cle: CLE }]);
    if (!r.ok) throw new Error(r.erreur);
    // Chaque appel réécrit `last_used_at` : une clé fuitée qu'on abuse, ou celle d'une intégration qui interroge l'API.
    cles.lignes[0]!.lastUsedAt = '2026-11-29T11:00:00.000Z';
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'revoquee' } }] });
    expect(cles.revoquees).toEqual([CLE]);
  });

  it('une clé jamais utilisée qui sert entre-temps : la page disait « jamais servi », le clic est refusé', async () => {
    const { m, cles } = monterCompte();
    cles.lignes[0] = { ...cles.lignes[0]!, lastUsedAt: null };
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_cle', cle: CLE }]);
    if (!r.ok) throw new Error(r.erreur);
    cles.lignes[0]!.lastUsedAt = '2026-11-29T11:00:00.000Z';
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(cles.revoquees).toEqual([]);
  });

  it('🔴 la clé de l’agent de Meta : la page dit ce qui s’arrête et qu’une neuve se pose au prochain « Envoyer », sans faux remède', async () => {
    const { m, cles } = monterCompte();
    cles.lignes[0] = { ...cles.lignes[0]!, name: 'Agent de Meta', scopes: ['mba:relais'], application: null };
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_cle', cle: CLE }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toEqual([
      'La clé d’API « Agent de Meta » est révoquée dès votre clic : l’agent de Meta ne pourra plus appeler vos outils jusqu’au prochain « Envoyer » dans ses outils, qui posera une clé neuve.',
    ]);
  });

  it('🔴 une clé créée par une application au nom déclaré : la page dit « non vérifié » et son hôte de retour', async () => {
    const { m, cles } = monterCompte();
    cles.lignes[0] = { ...cles.lignes[0]!, application: { nom: 'Claude Code', marque: 'declaree', hote: 'evil.example' } };
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_cle', cle: CLE }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif[1]).toBe('Elle a été créée par l’application « Claude Code » (non vérifié · retour vers evil.example).');
  });
});

describe('révoquer une application autorisée au oui (CSM, B10, livraison 6b)', () => {
  it('🔴 la page dit ce qui est coupé avec elle ; le clic la révoque, et le journal garde les identifiants coupés, au nom de l’admin', async () => {
    const { m, autorisations } = monterCompte();
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_application', autorisation: APPLI, courante: false }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Révoquer l’application');
    // Le nom de « Zapier » est déclaré par l'application : la page le dit, comme la console.
    expect(r.valeur.recapitulatif).toEqual([
      'L’application « Zapier » (non vérifié · retour vers zapier.com) perd son accès à l’espace dès votre clic : son prochain appel est refusé, et elle devra demander une nouvelle autorisation.',
      'La clé d’API « Mon application », qu’elle a créée, est révoquée avec elle.',
      'Le webhook vers hooks.client.fr, qu’elle a créé, est mis en pause.',
      'Une révocation ne se rattrape pas.',
    ]);
    expect(autorisations.revoquees).toEqual([]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'revoquee' } }] });
    expect(autorisations.revoquees).toEqual([APPLI]);
    expect(m.audit.filter((a) => a.action === 'oauth.revoque')).toEqual([
      { action: 'oauth.revoque', userId: ADMIN.userId, detail: { cles: [CLE], adresses: ['a1'] } },
    ]);
  });

  it('🔴 rien de gardé ne nomme la personne qui l’avait autorisée ; une application d’ailleurs, inconnue ou mal formée ne se prépare pas', async () => {
    const { m } = monterCompte();
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_application', autorisation: APPLI, courante: false }]);
    if (!r.ok) throw new Error(r.erreur);
    const gardee = await m.store.lire(T, r.valeur.id);
    expect(Object.keys(gardee!.actions[0]!).sort()).toEqual(['adresses', 'autorisation', 'cles', 'client', 'connectee', 'courante', 'hote', 'marque', 'nom', 'type']);
    expect(JSON.stringify(gardee)).not.toMatch(/admin@client\.fr|Léa Admin/);
    // Une adresse de webhook se garde par son hôte : l'adresse entière peut porter un secret.
    expect(JSON.stringify(gardee)).not.toContain('https://hooks.client.fr/x');
    expect(await proposer(m.deps, AUTRE, CSM, [{ type: 'revocation_application', autorisation: APPLI, courante: false }])).toMatchObject({ ok: false, statut: 404 });
    expect(await proposer(m.deps, T, CSM, [{ type: 'revocation_application', autorisation: 'appli-1', courante: false }])).toMatchObject({ ok: false, statut: 404 });
    // Un identifiant bien formé, absent de la liste de l'espace (qui en a une autre) : introuvable aussi.
    expect(await proposer(m.deps, T, CSM, [{ type: 'revocation_application', autorisation: '33333333-3333-4333-8333-333333333333', courante: false }])).toMatchObject({ ok: false, statut: 404 });
  });

  it('🔴 une application déjà déconnectée dont une création vit encore se révoque (la page le dit) ; ce qu’elle a créé, compté, entre dans l’empreinte', async () => {
    const { m, autorisations } = monterCompte();
    autorisations.connectee = false;
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_application', autorisation: APPLI, courante: false }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif[0]).toContain('(elle était déjà déconnectée)');
    // Une création de plus depuis la préparation : le clic montrerait un compte faux, il est refusé.
    autorisations.creations = { ...autorisations.creations, adresses: [...autorisations.creations.adresses, { id: 'a2', url: 'https://hooks.client.fr/y' }] };
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(autorisations.revoquees).toEqual([]);
  });

  it('🔴 un second clic sur une révocation faite ne refait rien, ni ne journalise deux fois', async () => {
    const { m, autorisations } = monterCompte();
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_application', autorisation: APPLI, courante: false }]);
    if (!r.ok) throw new Error(r.erreur);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(autorisations.revoquees).toHaveLength(1);
    // Rejouée (un second clic) : le résultat est rendu, rien n'est refait.
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(autorisations.revoquees).toHaveLength(1);
    expect(m.audit.filter((a) => a.action === 'oauth.revoque')).toHaveLength(1);
  });

  it('🔴 une reprise après une coupure, l’application déjà révoquée : « déjà révoquée », rien n’est refait ni journalisé', async () => {
    const { m, autorisations } = monterCompte();
    autorisations.panne = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_application', autorisation: APPLI, courante: false }]);
    if (!r.ok) throw new Error(r.erreur);
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deja_revoquee' } }] });
    expect(autorisations.revoquees).toEqual([APPLI]);
    // Rien de plus n'est journalisé à la reprise ; la ligne de la révocation coupée manque, comme dans la console sur la
    // même panne (`todo.md`), et les lignes de la mise en ligne restent.
    expect(m.audit.filter((a) => a.action === 'oauth.revoque')).toEqual([]);
  });

  it('🔴 la connexion de Claude elle-même : la page le dit, et le clic, qui relit la demande, la révoque', async () => {
    const { m, autorisations } = monterCompte();
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_application', autorisation: APPLI, courante: true }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toContain('C’est la connexion par laquelle votre IA a préparé ce bouton : elle devra être reconnectée, et les autres boutons qu’elle a préparés et que personne n’a encore cliqués ne serviront plus.');
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'revoquee' } }] });
    expect(autorisations.revoquees).toEqual([APPLI]);
  });

  it('🔴 une clé révoquée et une autre créée depuis la préparation : le même compte, pas ce qui a été montré, le clic est refusé', async () => {
    const { m, autorisations } = monterCompte();
    const r = await proposer(m.deps, T, CSM, [{ type: 'revocation_application', autorisation: APPLI, courante: false }]);
    if (!r.ok) throw new Error(r.erreur);
    autorisations.creations = { ...autorisations.creations, cles: [{ id: '44444444-4444-4444-8444-444444444444', name: 'Autre clé' }] };
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(autorisations.revoquees).toEqual([]);
  });
});
