import { describe, it, expect } from 'vitest';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import type { BilanDeconnexion, IssueDeconnexion } from '../src/account/deconnexion-numero';
import { envoisAuOuiInertes } from './routes-inertes';
import { LIGNES_DELIEMENT } from '../web/lib/partage/gestes-numero';
import { ADMIN, AUTRE, CSM, T, monter } from './mise-en-ligne-fixtures';

/**
 * LES GESTES DU NUMÉRO AU OUI (lot 1 du CSM virtuel, B10, livraison 6d) : délier (les envois coupés, les messages des
 * clients plus enregistrés), relier (les campagnes du déliement repartent), déconnecter (ne se rattrape pas). L'outil
 * prépare, un administrateur clique ; le clic relit le numéro DANS l'espace et passe par les MÊMES fonctions que l'Accueil
 * (des faux dont les méthodes lisent `this`), au nom de l'administrateur qui clique, sous le MÊME verrou pour la
 * déconnexion ; une reprise ne refait rien.
 */
const BILAN: BilanDeconnexion = {
  phoneNumberId: 'pn-1', rattacheLe: '2026-11-01T10:00:00.000Z', affiche: '+33 6 12 34 56 78', wabaId: 'waba-1', partage: false, jeton: 'propre', numeroFourni: null,
  conversations: 12, campagnesArretees: 1, mbaAllume: true, contactsSurLaListe: 3,
};

class FauxNumero {
  readonly appels: string[] = [];
  delieLe: string | null = null;
  present = true;
  fournisseur: string | undefined = undefined;
  bilan: BilanDeconnexion = { ...BILAN };
  verrouPris = false;
  /** La relâche du verrou lève, une fois (une panne de la base). */
  relacheEnPanne = false;
  /** Une coupure juste après le geste, une fois. */
  panne = false;
  echec: IssueDeconnexion | null = null;
  etapes: Array<{ etape: string; etat: string }> = [];
  async numeroDeLEspace(tenant: string) {
    if (tenant !== T || !this.present) return null;
    return { id: this.bilan.phoneNumberId, displayPhoneNumber: '+33 6 12 34 56 78', delieLe: this.delieLe, ...(this.fournisseur ? { fournisseur: this.fournisseur } : {}) };
  }
  async delierNumero(tenant: string) {
    this.appels.push('delier');
    if (tenant !== T || !this.present) return null;
    this.delieLe ??= '2026-11-29T10:00:00.000Z';
    if (this.panne) { this.panne = false; throw new Error('coupure après le déliement'); }
    return { delieLe: this.delieLe, campagnesEnPause: 2 };
  }
  async relierNumero(tenant: string) {
    this.appels.push('relier');
    if (tenant !== T || !this.present) return null;
    this.delieLe = null;
    return { campagnesReprises: 1, campagnesReprogrammees: 1 };
  }
  async bilanDeconnexion(tenant: string) { return tenant === T && this.present ? { ...this.bilan } : null; }
  async deconnecterNumero(tenant: string, b: BilanDeconnexion): Promise<IssueDeconnexion> {
    this.appels.push(`deconnecter ${b.phoneNumberId}`);
    if (this.echec) return this.echec;
    this.present = false;
    if (this.panne) { this.panne = false; throw new Error('coupure après la déconnexion'); }
    return { fait: true, conversations: b.conversations, campagnesArretees: b.campagnesArretees, etapes: this.etapes } as unknown as IssueDeconnexion;
  }
  readonly verrous = {
    prendre: async () => { if (this.verrouPris) return null; this.verrouPris = true; return { cles: [] } as never; },
    relacher: async () => {
      if (this.relacheEnPanne) { this.relacheEnPanne = false; throw new Error('base indisponible'); }
      this.verrouPris = false;
    },
  };
}

function monterNumero() {
  const numero = new FauxNumero();
  const envois: DepsEnvoisAuOui = {
    ...envoisAuOuiInertes,
    numero: {
      delierNumero: (t) => numero.delierNumero(t), relierNumero: (t) => numero.relierNumero(t),
      bilanDeconnexion: (t) => numero.bilanDeconnexion(t), deconnecterNumero: (t, b) => numero.deconnecterNumero(t, b),
      verrous: numero.verrous, numeroDeLEspace: (t) => numero.numeroDeLEspace(t),
    },
  };
  return { m: monter({ envois, offre: 'business' }), numero };
}

describe('délier et relier le numéro au oui (CSM, B10, livraison 6d)', () => {
  it('🔴 délier : préparé sans rien couper, la page dit ce qui s’arrête ; le clic délie, au nom de l’admin, une fois', async () => {
    const { m, numero } = monterNumero();
    const r = await proposer(m.deps, T, CSM, [{ type: 'delier_numero' }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Délier le numéro');
    // Les phrases mêmes de la confirmation de l'Accueil, dont l'agent de Meta qui continue de répondre.
    expect(r.valeur.recapitulatif).toEqual([
      'Le numéro +33 6 12 34 56 78 est délié dès votre clic.',
      ...LIGNES_DELIEMENT.map(([fr]) => fr),
    ]);
    expect(r.valeur.recapitulatif.join(' ')).toMatch(/si l’agent de Meta est allumé, il continue de répondre/);
    expect(numero.appels).toEqual([]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'delie', campagnesEnPause: 2 } }] });
    expect(m.audit.filter((a) => a.action === 'numero.delie')).toEqual([{ action: 'numero.delie', userId: ADMIN.userId, detail: { campagnesEnPause: 2 } }]);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(numero.appels).toEqual(['delier']);
  });

  it('🔴 un numéro déjà délié ne se délie pas, un numéro relié ne se relie pas ; sans numéro, ou d’un autre espace, rien ne se prépare', async () => {
    const { m, numero } = monterNumero();
    expect(await proposer(m.deps, T, CSM, [{ type: 'relier_numero' }])).toMatchObject({ ok: false, statut: 409 });
    numero.delieLe = '2026-11-28T10:00:00.000Z';
    expect(await proposer(m.deps, T, CSM, [{ type: 'delier_numero' }])).toMatchObject({ ok: false, statut: 409 });
    expect(await proposer(m.deps, AUTRE, CSM, [{ type: 'relier_numero' }])).toMatchObject({ ok: false, statut: 404 });
    numero.present = false;
    expect(await proposer(m.deps, T, CSM, [{ type: 'relier_numero' }])).toMatchObject({ ok: false, statut: 404 });
    expect(numero.appels).toEqual([]);
  });

  it('🔴 relier : la page dit que les campagnes du déliement repartent ; le clic relie ; délié entre-temps par l’Accueil, le bouton de déliement est caduc', async () => {
    const { m, numero } = monterNumero();
    numero.delieLe = '2026-11-28T10:00:00.000Z';
    const r = await proposer(m.deps, T, CSM, [{ type: 'relier_numero' }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Relier le numéro');
    expect(r.valeur.recapitulatif[1]).toBe('Les campagnes mises en pause par le déliement repartent : celles qui tournaient reprennent, les programmées partent à leur heure, ou dans la minute si elle est passée.');
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'relie', campagnesReprises: 1, campagnesReprogrammees: 1 } }] });
    expect(m.audit.filter((a) => a.action === 'numero.relie')).toEqual([
      { action: 'numero.relie', userId: ADMIN.userId, detail: { campagnesReprises: 1, campagnesReprogrammees: 1 } },
    ]);
    const d = await proposer(m.deps, T, CSM, [{ type: 'delier_numero' }]);
    if (!d.ok) throw new Error(d.erreur);
    numero.delieLe = '2026-11-29T11:00:00.000Z';
    expect(await accepter(m.deps, T, d.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
  });

  it('🔴 une reprise après une coupure, le numéro déjà délié : « déjà délié », rien n’est refait ni journalisé', async () => {
    const { m, numero } = monterNumero();
    numero.panne = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'delier_numero' }]);
    if (!r.ok) throw new Error(r.erreur);
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deja_delie' } }] });
    expect(numero.appels).toEqual(['delier']);
  });

  it('🔴 une reprise qui trouve un AUTRE numéro rattaché depuis ne le touche pas : rien n’est fait, le geste se prépare à nouveau', async () => {
    const { m, numero } = monterNumero();
    numero.panne = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'delier_numero' }]);
    if (!r.ok) throw new Error(r.erreur);
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    // L'espace a remplacé son numéro entre-temps, relié.
    numero.bilan.phoneNumberId = 'pn-nouveau';
    numero.delieLe = null;
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'numero_change' } }] });
    expect(numero.appels).toEqual(['delier']);
  });
});

describe('déconnecter le numéro au oui (CSM, B10, livraison 6d)', () => {
  it('🔴 préparée sans rien couper, la page dit tout ce qui est perdu, avec les mots de l’Accueil ; le clic déconnecte, sous le verrou, une fois', async () => {
    const { m, numero } = monterNumero();
    const r = await proposer(m.deps, T, CSM, [{ type: 'deconnexion_numero' }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Déconnecter le numéro');
    expect(r.valeur.recapitulatif).toEqual([
      'Le numéro +33 6 12 34 56 78 quitte cet espace dès votre clic : Messaging Me oublie le numéro, son compte WhatsApp et son autorisation. L’espace pourra ensuite connecter un autre numéro.',
      'Toutes les conversations de l’espace sont effacées définitivement, avec leurs messages (RCS compris) et leur analyse ; les fiches des contacts restent.',
      '1 campagne WhatsApp en cours, programmée ou en pause s’arrête définitivement ; une campagne RCS continue, sans son repli WhatsApp.',
      'L’agent de Meta est éteint, et l’équipe redevient celle qui répond.',
      'Chez Meta, Messaging Me se retire de votre compte WhatsApp. Le numéro reste à vous : vous pouvez le connecter ailleurs.',
      'La déconnexion ne se rattrape pas.',
    ]);
    expect(numero.appels).toEqual([]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deconnecte', conversations: 12, campagnesArretees: 1 } }] });
    expect(numero.appels).toEqual(['deconnecter pn-1']);
    expect(numero.verrouPris).toBe(false);
    expect(m.audit.filter((a) => a.action === 'numero.deconnecte')).toEqual([
      expect.objectContaining({ userId: ADMIN.userId, detail: expect.objectContaining({ phoneNumberId: 'pn-1', fait: true }) }),
    ]);
  });

  it('🔴 des conversations arrivées depuis la préparation ne rendent pas le clic caduc ; l’agent de Meta allumé ou éteint depuis, si', async () => {
    const { m, numero } = monterNumero();
    const r = await proposer(m.deps, T, CSM, [{ type: 'deconnexion_numero' }]);
    if (!r.ok) throw new Error(r.erreur);
    numero.bilan.conversations = 15;
    numero.bilan.contactsSurLaListe = 4;
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deconnecte', conversations: 15 } }] });
    const { m: m2, numero: n2 } = monterNumero();
    const r2 = await proposer(m2.deps, T, CSM, [{ type: 'deconnexion_numero' }]);
    if (!r2.ok) throw new Error(r2.erreur);
    n2.bilan.mbaAllume = false;
    expect(await accepter(m2.deps, T, r2.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(n2.appels).toEqual([]);
    // Un AUTRE numéro connecté entre-temps (le premier déconnecté depuis l'Accueil) : jamais celui qui n'a pas été montré.
    const { m: m3, numero: n3 } = monterNumero();
    const r3 = await proposer(m3.deps, T, CSM, [{ type: 'deconnexion_numero' }]);
    if (!r3.ok) throw new Error(r3.erreur);
    n3.bilan.phoneNumberId = 'pn-2';
    expect(await accepter(m3.deps, T, r3.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(n3.appels).toEqual([]);
  });

  it('🔴 la page dit ce qui reste chez 360dialog, et qu’un numéro fourni est perdu', async () => {
    const { m, numero } = monterNumero();
    numero.fournisseur = '360dialog';
    numero.bilan = { ...BILAN, numeroFourni: { numero: '33612345678', vuDeMeta: true }, conversations: 0, campagnesArretees: 0, mbaAllume: false };
    const r = await proposer(m.deps, T, CSM, [{ type: 'deconnexion_numero' }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif).toEqual([
      'Le numéro +33 6 12 34 56 78 quitte cet espace dès votre clic : Messaging Me oublie le numéro, son compte WhatsApp et son autorisation. L’espace pourra ensuite connecter un autre numéro.',
      'Le numéro reste à votre compte 360dialog, et sa clé y reste valable : vous pourrez le relier de nouveau, ici ou ailleurs.',
      'Ce numéro vous a été fourni par Messaging Me : il est perdu, il ne pourra plus être connecté nulle part. Son abonnement s’arrête à la fin de la période payée, sans remboursement.',
      'La déconnexion ne se rattrape pas.',
    ]);
  });

  it('🔴 un échec du détachement se dit avec sa phrase, rien n’est caché ; une déconnexion déjà en cours refuse ; une reprise qui ne trouve plus de numéro dit « déjà déconnecté »', async () => {
    const { m, numero } = monterNumero();
    numero.echec = { fait: false, raison: 'detachement', etapes: [] } as unknown as IssueDeconnexion;
    const r = await proposer(m.deps, T, CSM, [{ type: 'deconnexion_numero' }]);
    if (!r.ok) throw new Error(r.erreur);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'detachement', message: expect.stringMatching(/n’a pas pu être détaché/) } }] });
    const { m: m2, numero: n2 } = monterNumero();
    const r2 = await proposer(m2.deps, T, CSM, [{ type: 'deconnexion_numero' }]);
    if (!r2.ok) throw new Error(r2.erreur);
    n2.verrouPris = true;
    const v2 = await accepter(m2.deps, T, r2.valeur.id, ADMIN);
    expect(v2.ok && v2.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'en_cours' } }] });
    const { m: m3, numero: n3 } = monterNumero();
    n3.panne = true;
    const r3 = await proposer(m3.deps, T, CSM, [{ type: 'deconnexion_numero' }]);
    if (!r3.ok) throw new Error(r3.erreur);
    const coupee = await accepter(m3.deps, T, r3.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    const v3 = await reprendre(m3.deps, T, r3.valeur.id);
    expect(v3.ok && v3.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deja_deconnecte' } }] });
    expect(n3.appels).toEqual(['deconnecter pn-1']);
  });

  it('🔴 une reprise après une coupure, un AUTRE numéro connecté depuis : il n’est JAMAIS déconnecté (le rouge de la relecture)', async () => {
    const { m, numero } = monterNumero();
    numero.panne = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'deconnexion_numero' }]);
    if (!r.ok) throw new Error(r.erreur);
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    // L'espace connecte un nouveau numéro, ce que la déconnexion annonçait.
    numero.present = true;
    numero.bilan = { ...BILAN, phoneNumberId: 'pn-nouveau', rattacheLe: '2026-11-29T12:00:00.000Z' };
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deja_deconnecte' } }] });
    expect(numero.appels).toEqual(['deconnecter pn-1']);
    // Le MÊME numéro reconnecté depuis (une ligne neuve) : pas plus touché.
    const { m: m2, numero: n2 } = monterNumero();
    n2.panne = true;
    const r2 = await proposer(m2.deps, T, CSM, [{ type: 'deconnexion_numero' }]);
    if (!r2.ok) throw new Error(r2.erreur);
    await accepter(m2.deps, T, r2.valeur.id, ADMIN);
    n2.present = true;
    n2.bilan = { ...BILAN, rattacheLe: '2026-11-29T12:00:00.000Z' };
    const v2 = await reprendre(m2.deps, T, r2.valeur.id);
    expect(v2.ok && v2.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deja_deconnecte' } }] });
    expect(n2.appels).toEqual(['deconnecter pn-1']);
  });

  it('🔴 un verrou qui ne se relâche pas ne fait pas revenir en panne une déconnexion FAITE', async () => {
    const { m, numero } = monterNumero();
    numero.relacheEnPanne = true;
    const r = await proposer(m.deps, T, CSM, [{ type: 'deconnexion_numero' }]);
    if (!r.ok) throw new Error(r.erreur);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deconnecte' } }] });
  });

  it('🔴 une étape chez Meta en échec se dit dans le résultat, comme sur l’Accueil', async () => {
    const { m, numero } = monterNumero();
    numero.etapes = [{ etape: 'mba_eteint', etat: 'echec' }, { etape: 'purge', etat: 'fait' }];
    const r = await proposer(m.deps, T, CSM, [{ type: 'deconnexion_numero' }]);
    if (!r.ok) throw new Error(r.erreur);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'deconnecte', echecsMeta: 1 } }] });
  });
});
