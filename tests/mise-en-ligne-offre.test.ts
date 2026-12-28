import { describe, it, expect } from 'vitest';
import { accepter, proposer, reprendre } from '../src/mise-en-ligne/mise-en-ligne';
import { OUTILS, outilsPour, type DepsMcp } from '../src/mcp/outils';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import type { VueOffre } from '../src/offres/vue';
import { refus, type Issue, type Refus } from '../src/lib/issue';
import { PLACES_OPTION_MAX, PRIX_OPTION_WA_HT_CENTIMES } from '../src/stripe/option-credit-whatsapp';
import { envoisAuOuiInertes } from './routes-inertes';
import { ADMIN, CSM, T, monter } from './mise-en-ligne-fixtures';

/**
 * LES GESTES PAYANTS DE L'OFFRE AU OUI (lot 1 du CSM virtuel, B10, livraison 6a) : un utilisateur, un pack de contacts ou un
 * numéro de la ligne de crédit en plus ou en moins, résilier la formule Pro ou garder une formule résiliée, la démarrer avant
 * la fin de l'essai. Dans la console, chacun débite la carte dès le clic : depuis Claude, l'outil prépare et un administrateur
 * clique. 🔴 Le payeur est TOUJOURS l'administrateur qui clique, jamais la personne qui a préparé ; le clic relit la quantité
 * (changée ailleurs entre-temps, rien n'est facturé) ; une reprise après une coupure ne facture rien deux fois. Les fonctions
 * de la page Offre sont des faux qui appliquent leur règle de reprise (« déjà à la cible » rend la quantité, sans rien écrire).
 */
const MOI = { userId: CSM.userId, autorisationId: CSM.autorisationId };
const ECHEANCE = '2026-12-28T09:00:00.000Z';
const ESSAI_FIN = '2026-12-10T09:00:00.000Z';
const URL_PACK = 'https://checkout.stripe.com/c/pay/cs_pack_1';

interface Abonnement { statut: string; formule?: 'pro' | 'solo'; periodicite: 'mois' | 'an'; prochaineEcheanceLe: string | null; finPrevueLe: string | null; essaiFinLe: string | null }

class FausseOffre {
  readonly lus: string[] = [];
  /** Chaque appel d'une fonction de la page Offre, avec l'espace et le payeur. */
  readonly appels: Array<{ quoi: string; tenant: string; payeur: string }> = [];
  /** Chaque débit réellement posé chez Stripe (une quantité changée, une fin posée ou retirée, un essai arrêté). */
  readonly ecrits: string[] = [];
  offre: 'pro' | 'business' | 'entreprise' = 'pro';
  devise: 'eur' | 'try' = 'eur';
  periodicite: 'mois' | 'an' = 'mois';
  sieges = 1;
  packs = 0;
  places: number | null = 1;
  statutOption: 'actif' | 'en_retard' | 'resilie' = 'actif';
  finOption: Date | null = null;
  suite: { finPrevueLe: string | null; rendreNumero: boolean } | null = null;
  abonnement: Abonnement | null = { statut: 'actif', periodicite: 'mois', prochaineEcheanceLe: ECHEANCE, finPrevueLe: null, essaiFinLe: null };
  /** Une coupure après l'écriture chez Stripe, une fois : la quantité est changée, l'exécution ne le sait pas. */
  panne: string | null = null;
  /** Un refus de la fonction, au clic. */
  refusDe: Record<string, Refus> = {};

  async vue(tenant: string): Promise<VueOffre> {
    this.lus.push(tenant);
    return {
      offre: this.offre,
      sieges: this.offre === 'pro' ? { inclus: 3, achetes: this.sieges, periodicite: this.periodicite } : null,
      prixSiege: this.offre === 'pro' ? { moisCentimes: 1000, anCentimes: 10000 } : null,
      packsContacts: { inclus: 1000, achetes: this.packs, contactsParPack: 1000, periodicite: 'mois' },
      prixPackContacts: { moisCentimes: 1550, anCentimes: 15500 },
      prixPro: { moisCentimes: 4900, anCentimes: 49000 },
      suiteDuNumero: this.suite,
      abonnement: this.abonnement,
      devise: { code: this.devise, figee: true, enVente: ['eur', 'try'] },
    } as unknown as VueOffre;
  }

  /** La règle des fonctions de l'écran : déjà à la cible, rien n'est écrit ; une vue périmée est refusée. */
  private async pas(quoi: string, tenant: string, payeur: string, d: { depuis: number; cible: number }, lire: () => number, poser: (n: number) => void): Promise<Issue<number>> {
    this.appels.push({ quoi, tenant, payeur });
    const r = this.refusDe[quoi];
    if (r) return r;
    if (d.cible === lire()) return { ok: true, valeur: lire() };
    if (d.depuis !== lire()) return refus(409, 'Le nombre a changé entre-temps : rechargez la page, puis recommencez.', { code: `${quoi}_changes` });
    poser(d.cible);
    this.ecrits.push(`${quoi} ${d.depuis}->${d.cible}`);
    if (this.panne === quoi) { this.panne = null; throw new Error('coupure après l’écriture chez Stripe'); }
    return { ok: true, valeur: lire() };
  }

  readonly paiements: DepsEnvoisAuOui['offre']['paiements'] = {
    sieges: async (tenant, d, payeur) => {
      const r = await this.pas('sieges', tenant, payeur, d, () => this.sieges, (n) => { this.sieges = n; });
      return r.ok ? { ok: true, valeur: { sieges: r.valeur } } : r;
    },
    packsContacts: async (tenant, d, payeur) => {
      // Le premier pack d'un Business : une page de paiement, rien n'est écrit tant qu'elle n'est pas réglée.
      if (this.offre === 'business' && this.packs === 0 && d.cible === 1) {
        this.appels.push({ quoi: 'packs', tenant, payeur });
        return { ok: true, valeur: { url: URL_PACK } };
      }
      const r = await this.pas('packs', tenant, payeur, d, () => this.packs, (n) => { this.packs = n; });
      return r.ok ? { ok: true, valeur: { packs: r.valeur } } : r;
    },
    resiliation: async (tenant, resilier, payeur) => {
      this.appels.push({ quoi: 'resiliation', tenant, payeur });
      const r = this.refusDe.resiliation;
      if (r) return r;
      const a = this.abonnement!;
      a.finPrevueLe = resilier ? ECHEANCE : null;
      a.prochaineEcheanceLe = resilier ? null : ECHEANCE;
      this.ecrits.push(resilier ? 'resilie' : 'garde');
      if (this.panne === 'resiliation') { this.panne = null; throw new Error('coupure après l’écriture chez Stripe'); }
      return { ok: true, valeur: { finPrevueLe: a.finPrevueLe } };
    },
    demarrerPro: async (tenant, payeur) => {
      this.appels.push({ quoi: 'demarrer', tenant, payeur });
      const a = this.abonnement!;
      if (a.essaiFinLe === null) return refus(409, 'Votre formule Pro est déjà payée.', { code: 'pas_en_essai' });
      a.essaiFinLe = null;
      a.statut = 'actif';
      this.ecrits.push('demarre');
      if (this.panne === 'demarrer') { this.panne = null; throw new Error('coupure après le prélèvement'); }
      return { ok: true, valeur: { essaiFini: true, paye: true } };
    },
  };

  async placesFn(tenant: string, d: { depuis: number; cible: number }, payeur: string): Promise<Issue<{ places: number }>> {
    const r = await this.pas('places', tenant, payeur, d, () => this.places ?? 0, (n) => { this.places = n; });
    return r.ok ? { ok: true, valeur: { places: r.valeur } } : r;
  }
}

function monterOffre(regler: (f: FausseOffre) => void = () => {}) {
  const f = new FausseOffre();
  regler(f);
  const offre: DepsEnvoisAuOui['offre'] = {
    // Passer d'une formule payée à l'autre a son fichier : `tests/changement-de-formule.test.ts`.
    formule: envoisAuOuiInertes.offre.formule,
    vue: (t) => f.vue(t),
    optionVivante: async () => (f.places === null ? null : { places: f.places, statut: f.statutOption, finPrevueLe: f.finOption }),
    paiements: f.paiements,
    places: (t, d, p) => f.placesFn(t, d, p),
  };
  return { m: monter({ envois: { ...envoisAuOuiInertes, offre }, offre: 'pro' }), f };
}

type Demande = Parameters<typeof proposer>[3][number];
const quantite = (objet: 'sieges' | 'packs' | 'places', depuis: number, cible: number): Demande => ({ type: 'quantite_offre', objet, depuis, cible });

async function clic(m: ReturnType<typeof monter>, demande: Demande) {
  const r = await proposer(m.deps, T, CSM, [demande]);
  if (!r.ok) throw new Error(r.erreur);
  return { proposee: r.valeur, apres: await accepter(m.deps, T, r.valeur.id, ADMIN) };
}

describe('les gestes payants de l’offre au oui (CSM, B10, livraison 6a)', () => {
  it('🔴 la devise de l’espace : le récapitulatif l’écrit, et un espace en euros garde un bouton sans devise (son empreinte ne bouge pas)', async () => {
    const turc = monterOffre((x) => { x.devise = 'try'; });
    const r = await proposer(turc.m.deps, T, CSM, [quantite('places', 1, 2)]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif[0]).toMatch(/Un numéro de plus coûte 1\s790\s₺ HT par mois/);
    expect(JSON.stringify([...turc.m.store.lignes.values()])).toContain('"devise":"try"');
    const enEuros = monterOffre();
    await proposer(enEuros.m.deps, T, CSM, [quantite('places', 1, 2)]);
    expect(JSON.stringify([...enEuros.m.store.lignes.values()])).toContain('"prixHtCentimes"');
    expect(JSON.stringify([...enEuros.m.store.lignes.values()])).not.toContain('"devise"');
  });

  it('🔴 un utilisateur en plus : rien n’est facturé avant le clic, le récapitulatif dit le prix et la carte ; le clic le paie au nom de l’admin, une fois', async () => {
    const { m, f } = monterOffre();
    const r = await proposer(m.deps, T, CSM, [quantite('sieges', 1, 2)]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Ajouter 1 utilisateur payé en plus');
    expect(r.valeur.recapitulatif).toEqual([
      'Votre formule Pro passe de 1 utilisateur payé en plus à 2 utilisateurs payés en plus. Un utilisateur de plus coûte 10\u00a0€ HT par mois : '
        + 'le prorata jusqu’à la fin de votre période est facturé maintenant, sur la carte de la formule Pro (pendant un essai, rien n’est facturé avant sa fin).',
    ]);
    expect(f.appels).toEqual([]);
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'quantite_changee', quantite: 2 } }] });
    // 🔴 Le payeur est l'administrateur qui clique, jamais la personne qui a préparé dans Claude.
    expect(f.appels).toEqual([{ quoi: 'sieges', tenant: T, payeur: ADMIN.userId }]);
    expect(f.ecrits).toEqual(['sieges 1->2']);
    // Un second clic rend le résultat, sans rien refacturer.
    await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(f.ecrits).toHaveLength(1);
  });

  it('🔴 un retrait dit qu’il ne rembourse rien, et ce qui doit tenir dans ce qui reste ; le refus de la fonction au clic se lit tel quel', async () => {
    const { m, f } = monterOffre((x) => { x.sieges = 2; });
    const r = await proposer(m.deps, T, CSM, [quantite('sieges', 2, 1)]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Retirer 1 utilisateur payé en plus');
    expect(r.valeur.recapitulatif.join(' ')).toMatch(/La période en cours n’est pas remboursée.*les membres actifs, invitations en attente comprises/);
    f.refusDe.sieges = refus(409, 'Votre espace compte 5 membres actifs (invitations en attente comprises) : désactivez-en d’abord, pour tenir dans 4 utilisateurs.', { code: 'membres_en_trop' });
    const v = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'echouee', actions: [{ resultat: { ok: false, code: 'membres_en_trop', message: expect.stringMatching(/5 membres actifs/) } }] });
    expect(f.ecrits).toEqual([]);
  });

  it('🔴 un paiement qui attend au clic garde le lien de sa facture (en https), que la page ouvre au lieu d’inviter à redemander un bouton', async () => {
    const { m, f } = monterOffre();
    f.refusDe.sieges = refus(402, 'Le paiement de l’utilisateur en plus n’a pas abouti : réglez la facture sur sa page, puis invitez de nouveau le membre.',
      { code: 'paiement_siege_incomplet', url: 'https://invoice.stripe.com/i/in_1' });
    const { apres } = await clic(m, quantite('sieges', 1, 2));
    expect(apres.ok && apres.valeur.actions[0]!.resultat).toEqual({
      ok: false, code: 'paiement_siege_incomplet',
      message: 'Le paiement de l’utilisateur en plus n’a pas abouti : réglez la facture sur sa page, puis invitez de nouveau le membre.',
      url: 'https://invoice.stripe.com/i/in_1',
    });
    // Une adresse qui n'est pas en https n'est jamais rendue.
    const autre = monterOffre();
    autre.f.refusDe.sieges = refus(402, 'Le paiement n’a pas abouti.', { code: 'paiement_siege_incomplet', url: 'javascript:alert(1)' });
    const r = await clic(autre.m, quantite('sieges', 1, 2));
    expect(r.apres.ok && r.apres.valeur.actions[0]!.resultat).toEqual({ ok: false, code: 'paiement_siege_incomplet', message: 'Le paiement n’a pas abouti.' });
  });

  it('🔴 le prix montré est celui de la période de la formule : un Pro annuel lit son prix annuel', async () => {
    const { m } = monterOffre((x) => { x.periodicite = 'an'; });
    const r = await proposer(m.deps, T, CSM, [quantite('sieges', 1, 2)]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif[0]).toContain('Un utilisateur de plus coûte 100\u00a0€ HT par an');
  });

  it('🔴 le clic relit la quantité : changée dans la console depuis la préparation, rien n’est facturé', async () => {
    const { m, f } = monterOffre();
    const r = await proposer(m.deps, T, CSM, [quantite('sieges', 1, 2)]);
    if (!r.ok) throw new Error(r.erreur);
    f.sieges = 2;
    expect(await accepter(m.deps, T, r.valeur.id, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(f.appels).toEqual([]);
    // Et préparé sur une vue déjà périmée, le pas est refusé en le disant.
    expect(await proposer(m.deps, T, CSM, [quantite('sieges', 1, 2)])).toMatchObject({ ok: false, statut: 409, details: { code: 'quantite_changee' } });
  });

  it('🔴 une reprise après une coupure, la quantité déjà changée chez Stripe : rien n’est facturé deux fois', async () => {
    for (const objet of ['sieges', 'packs', 'places'] as const) {
      const { m, f } = monterOffre();
      const depuis = objet === 'packs' ? 0 : 1;
      f.panne = objet;
      const r = await proposer(m.deps, T, CSM, [quantite(objet, depuis, depuis + 1)]);
      if (!r.ok) throw new Error(r.erreur);
      const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
      expect(coupee.ok && coupee.valeur.etat, objet).toBe('interrompue');
      const v = await reprendre(m.deps, T, r.valeur.id);
      expect(v.ok && v.valeur, objet).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'quantite_changee', quantite: depuis + 1 } }] });
      expect(f.ecrits, objet).toEqual([`${objet} ${depuis}->${depuis + 1}`]);
    }
  });

  it('🔴 le premier pack d’un Business ouvre la page de paiement de Stripe après le clic, sans rien débiter', async () => {
    const { m, f } = monterOffre((x) => { x.offre = 'business'; });
    const { proposee, apres } = await clic(m, quantite('packs', 0, 1));
    expect(proposee.libelle).toBe('Ouvrir le paiement d’un pack de contacts');
    expect(proposee.recapitulatif).toEqual([
      'Votre clic prépare la page de paiement de Stripe pour un pack de 1 000 contacts, à 15,50\u00a0€ HT par mois, sur un abonnement à part : '
        + 'son lien s’affiche ici, et rien n’est payé avant que vous le régliez sur cette page.',
    ]);
    expect(apres.ok && apres.valeur.actions[0]!.resultat).toEqual({ ok: true, etat: 'paiement_a_regler', url: URL_PACK });
    expect(f.ecrits).toEqual([]);
    // Le pack suivant d'un Business, comme ceux du Pro, débite la carte de son abonnement.
    const pro = monterOffre();
    const suivant = await clic(pro.m, quantite('packs', 0, 1));
    expect(suivant.proposee.libelle).toBe('Ajouter 1 pack de 1 000 contacts');
    expect(suivant.apres.ok && suivant.apres.valeur.actions[0]!.resultat).toEqual({ ok: true, etat: 'quantite_changee', quantite: 1 });
  });

  it('🔴 un numéro de la ligne de crédit : son prix vient de l’option, au moins un numéro reste, et sans option rien ne se prépare', async () => {
    const { m, f } = monterOffre();
    const { proposee, apres } = await clic(m, quantite('places', 1, 2));
    expect(proposee.libelle).toBe('Ajouter 1 numéro sur la ligne de crédit');
    expect(proposee.recapitulatif[0]).toContain(`Un numéro de plus coûte ${PRIX_OPTION_WA_HT_CENTIMES / 100}\u00a0€ HT par mois`);
    expect(apres.ok && apres.valeur.actions[0]!.resultat).toEqual({ ok: true, etat: 'quantite_changee', quantite: 2 });
    expect(f.appels).toEqual([{ quoi: 'places', tenant: T, payeur: ADMIN.userId }]);
    expect(await proposer(m.deps, T, CSM, [quantite('places', 2, 1)])).toMatchObject({ ok: true });
    const seul = monterOffre();
    expect(await proposer(seul.m.deps, T, CSM, [quantite('places', 1, 0)])).toMatchObject({ ok: false, statut: 409, details: { code: 'places_invalides' } });
    const sans = monterOffre((x) => { x.places = null; });
    expect(await proposer(sans.m.deps, T, CSM, [quantite('places', 0, 1)])).toMatchObject({ ok: false, statut: 409, details: { code: 'sans_option' } });
  });

  it('🔴 un numéro de la ligne de crédit ne se prépare que là où l’onglet affiche ses boutons', async () => {
    const cas: Array<[(f: FausseOffre) => void, string]> = [
      [(x) => { x.offre = 'entreprise'; }, 'option_hors_offre'],
      [(x) => { x.statutOption = 'en_retard'; }, 'option_en_retard'],
      [(x) => { x.finOption = new Date(ECHEANCE); }, 'option_finit'],
    ];
    for (const [regler, code] of cas) {
      const { m, f } = monterOffre(regler);
      expect(await proposer(m.deps, T, CSM, [quantite('places', 1, 2)]), code).toMatchObject({ ok: false, statut: 409, details: { code } });
      expect(f.appels).toEqual([]);
    }
    const plein = monterOffre((x) => { x.places = PLACES_OPTION_MAX; });
    expect(await proposer(plein.m.deps, T, CSM, [quantite('places', PLACES_OPTION_MAX, PLACES_OPTION_MAX + 1)])).toMatchObject({ ok: false, statut: 409, details: { code: 'places_max' } });
    expect(await proposer(plein.m.deps, T, CSM, [quantite('places', PLACES_OPTION_MAX, PLACES_OPTION_MAX - 1)])).toMatchObject({ ok: true });
  });

  it('🔴 hors de la formule qui les vend, un pas est refusé ; un pas de plus d’une unité, ou mal formé, aussi', async () => {
    const business = monterOffre((x) => { x.offre = 'business'; });
    expect(await proposer(business.m.deps, T, CSM, [quantite('sieges', 0, 1)])).toMatchObject({ ok: false, statut: 409, details: { code: 'aucun_pro' } });
    const { m, f } = monterOffre();
    for (const [depuis, cible] of [[1, 3], [1, 1], [-1, 0], [1.5, 2.5]]) {
      expect(await proposer(m.deps, T, CSM, [quantite('sieges', depuis!, cible!)]), `${depuis}->${cible}`).toMatchObject({ ok: false, statut: 400 });
    }
    expect(await proposer(m.deps, T, CSM, [{ type: 'quantite_offre', objet: 'remises' as 'sieges', depuis: 1, cible: 2 }])).toMatchObject({ ok: false, statut: 400 });
    expect(f.appels).toEqual([]);
  });

  it('🔴 résilier : la page dit jusqu’à quand elle court et que rien n’est remboursé ; le clic la résilie, au nom de l’admin', async () => {
    const { m, f } = monterOffre();
    const { proposee, apres } = await clic(m, { type: 'resiliation_pro', resilier: true });
    expect(proposee.libelle).toBe('Résilier la formule Pro');
    expect(proposee.recapitulatif).toEqual([
      expect.stringMatching(/^Votre formule Pro reste ouverte jusqu’au .*2026.* : vous gardez tout jusque-là\. Rien n’est remboursé\. Ensuite, votre espace repasse en formule Free\.$/),
      'Vous pourrez annuler cette résiliation jusqu’à cette date.',
    ]);
    expect(apres.ok && apres.valeur.actions[0]!.resultat).toEqual({ ok: true, etat: 'resiliation_programmee', finPrevueLe: ECHEANCE });
    expect(f.appels).toEqual([{ quoi: 'resiliation', tenant: T, payeur: ADMIN.userId }]);
    // Déjà résiliée : rien à refaire. Garder la formule, oui.
    expect(await proposer(m.deps, T, CSM, [{ type: 'resiliation_pro', resilier: true }])).toMatchObject({ ok: false, statut: 409, details: { code: 'deja_resiliee' } });
    const garder = await clic(m, { type: 'resiliation_pro', resilier: false });
    expect(garder.proposee.libelle).toBe('Garder la formule Pro');
    expect(garder.apres.ok && garder.apres.valeur.actions[0]!.resultat).toEqual({ ok: true, etat: 'resiliation_annulee' });
    expect(f.ecrits).toEqual(['resilie', 'garde']);
    expect(await proposer(m.deps, T, CSM, [{ type: 'resiliation_pro', resilier: false }])).toMatchObject({ ok: false, statut: 409, details: { code: 'aucune_resiliation' } });
  });

  it('🔴 un Solo se résilie par le même geste, et la page le nomme (relecture du lot 12 de la parité)', async () => {
    const { m } = monterOffre((x) => { x.abonnement = { statut: 'actif', formule: 'solo', periodicite: 'mois', prochaineEcheanceLe: ECHEANCE, finPrevueLe: null, essaiFinLe: null }; });
    const { proposee } = await clic(m, { type: 'resiliation_pro', resilier: true });
    expect(proposee.libelle).toBe('Résilier la formule Solo');
    expect(proposee.recapitulatif[0]).toMatch(/^Votre formule Solo reste ouverte/);
    const garder = await clic(m, { type: 'resiliation_pro', resilier: false });
    expect(garder.proposee.libelle).toBe('Garder la formule Solo');
    expect(JSON.stringify([proposee, garder.proposee])).not.toContain('formule Pro');
  });

  it('🔴 résilier pendant l’essai : rien n’est prélevé ; avec un numéro fourni, la page dit ce qu’il devient, comme la console', async () => {
    const enEssai = (x: FausseOffre) => { x.abonnement = { statut: 'essai', periodicite: 'mois', prochaineEcheanceLe: ESSAI_FIN, finPrevueLe: null, essaiFinLe: ESSAI_FIN }; };
    const garde = monterOffre((x) => { enEssai(x); x.suite = { finPrevueLe: null, rendreNumero: false }; });
    const r = await proposer(garde.m.deps, T, CSM, [{ type: 'resiliation_pro', resilier: true }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.recapitulatif[0]).toMatch(/vous gardez tout jusque-là\. Vous ne serez pas prélevé\. Ensuite/);
    expect(r.valeur.recapitulatif[1]).toBe('Votre numéro WhatsApp fourni passera alors à 3,50\u00a0€ HT par mois, sur la même carte. Vous pouvez aussi choisir de le rendre, sur la page Offre de la console.');
    const rendu = monterOffre((x) => { x.suite = { finPrevueLe: null, rendreNumero: true }; });
    const s = await proposer(rendu.m.deps, T, CSM, [{ type: 'resiliation_pro', resilier: true }]);
    if (!s.ok) throw new Error(s.erreur);
    expect(s.valeur.recapitulatif[1]).toBe('Votre numéro WhatsApp fourni sera alors rendu : ses envois seront coupés, puis il sera libéré 7 jours après.');
  });

  it('🔴 une reprise de la résiliation, la fin déjà posée chez Stripe : rien n’est réécrit', async () => {
    const { m, f } = monterOffre();
    f.panne = 'resiliation';
    const r = await proposer(m.deps, T, CSM, [{ type: 'resiliation_pro', resilier: true }]);
    if (!r.ok) throw new Error(r.erreur);
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'resiliation_programmee', finPrevueLe: ECHEANCE } }] });
    expect(f.ecrits).toEqual(['resilie']);
    expect(f.appels).toHaveLength(1);
  });

  it('🔴 une résiliation se lit sur la fin posée, pas sur le statut : un Pro en retard de paiement et résilié se garde', async () => {
    const { m } = monterOffre((x) => { x.abonnement = { statut: 'en_retard', periodicite: 'mois', prochaineEcheanceLe: null, finPrevueLe: ECHEANCE, essaiFinLe: null }; });
    expect(await proposer(m.deps, T, CSM, [{ type: 'resiliation_pro', resilier: false }])).toMatchObject({ ok: true });
    expect(await proposer(m.deps, T, CSM, [{ type: 'resiliation_pro', resilier: true }])).toMatchObject({ ok: false, details: { code: 'deja_resiliee' } });
    const sans = monterOffre((x) => { x.abonnement = null; });
    expect(await proposer(sans.m.deps, T, CSM, [{ type: 'resiliation_pro', resilier: true }])).toMatchObject({ ok: false, details: { code: 'aucun_pro' } });
  });

  it('🔴 démarrer pendant l’essai : la page dit que Stripe prélève tout de suite ; une reprise le trouve payé et ne prélève rien de plus', async () => {
    const { m, f } = monterOffre((x) => { x.abonnement = { statut: 'essai', periodicite: 'mois', prochaineEcheanceLe: ESSAI_FIN, finPrevueLe: null, essaiFinLe: ESSAI_FIN }; });
    f.panne = 'demarrer';
    const r = await proposer(m.deps, T, CSM, [{ type: 'demarrer_pro' }]);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.valeur.libelle).toBe('Démarrer la formule Pro maintenant');
    expect(r.valeur.recapitulatif).toEqual([
      expect.stringMatching(/^Votre essai gratuit s’arrête dès votre clic, au lieu du .*2026.* : votre formule Pro \(Mensuel, 49\s€ HT par mois\) est prélevée tout de suite sur la carte enregistrée au début de l’essai\.$/),
      'S’il refuse, rien ne change et l’essai continue.',
    ]);
    const coupee = await accepter(m.deps, T, r.valeur.id, ADMIN);
    expect(coupee.ok && coupee.valeur.etat).toBe('interrompue');
    const v = await reprendre(m.deps, T, r.valeur.id);
    expect(v.ok && v.valeur).toMatchObject({ etat: 'faite', actions: [{ resultat: { ok: true, etat: 'pro_deja_demarre' } }] });
    expect(f.ecrits).toEqual(['demarre']);
    expect(f.appels.every((a) => a.payeur === ADMIN.userId)).toBe(true);
  });

  it('🔴 démarrer : hors essai rien ne se prépare, et une résiliation programmée le refuse (le client a dit ne pas vouloir payer)', async () => {
    const paye = monterOffre();
    expect(await proposer(paye.m.deps, T, CSM, [{ type: 'demarrer_pro' }])).toMatchObject({ ok: false, statut: 409, details: { code: 'pas_en_essai' } });
    const resilie = monterOffre((x) => { x.abonnement = { statut: 'resiliation_programmee', periodicite: 'mois', prochaineEcheanceLe: null, finPrevueLe: ESSAI_FIN, essaiFinLe: ESSAI_FIN }; });
    expect(await proposer(resilie.m.deps, T, CSM, [{ type: 'demarrer_pro' }])).toMatchObject({ ok: false, statut: 409, details: { code: 'resiliation_programmee' } });
    const { m, f } = monterOffre((x) => { x.abonnement = { statut: 'essai', periodicite: 'mois', prochaineEcheanceLe: ESSAI_FIN, finPrevueLe: null, essaiFinLe: ESSAI_FIN }; });
    const { apres } = await clic(m, { type: 'demarrer_pro' });
    expect(apres.ok && apres.valeur.actions[0]!.resultat).toEqual({ ok: true, etat: 'pro_demarre', paye: true });
    expect(f.ecrits).toEqual(['demarre']);
  });

  it('🔴 rien de ce qui est gardé ne nomme une personne : des quantités, un prix, des dates', async () => {
    const { m } = monterOffre();
    const r = await proposer(m.deps, T, CSM, [quantite('sieges', 1, 2)]);
    if (!r.ok) throw new Error(r.erreur);
    const gardee = await m.store.lire(T, r.valeur.id);
    expect(Object.keys(gardee!.actions[0]!).sort()).toEqual(['cible', 'depuis', 'nom', 'objet', 'paiementAOuvrir', 'periodicite', 'prixHtCentimes', 'type']);
  });
});

describe('les outils de l’offre (CSM, B10, livraison 6a)', () => {
  const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
  const depsDe = (f: FausseOffre, m: ReturnType<typeof monter>, gestion?: Partial<DepsMcp['offre']['gestion']>) => ({
    misesEnLigne: m.deps,
    offre: {
      vue: (t: string) => f.vue(t),
      option: { etat: async () => (f.places === null ? null : { statut: 'actif', places: f.places }) },
      gestion,
    },
  }) as unknown as DepsMcp;

  it('🔴 change_plan_quantity part de ce que la console affiche et prépare un pas, sans rien facturer', async () => {
    const { m, f } = monterOffre();
    const r = await outil('change_plan_quantity').executer(depsDe(f, m), T, { item: 'seats', change: 'add' }, MOI) as { depuis: number; cible: number; go_live: { bouton: string } };
    expect(r).toMatchObject({ depuis: 1, cible: 2, go_live: { bouton: 'Ajouter 1 utilisateur payé en plus' } });
    // Le dernier numéro de la ligne de crédit ne se retire pas (l'option se résilie) ; le deuxième, si.
    await expect(outil('change_plan_quantity').executer(depsDe(f, m), T, { item: 'credit_line_places', change: 'remove' }, MOI))
      .rejects.toMatchObject({ code: 'conflict', precisions: { cause: 'places_invalides' } });
    f.places = 2;
    const p = await outil('change_plan_quantity').executer(depsDe(f, m), T, { item: 'credit_line_places', change: 'remove' }, MOI);
    expect(p).toMatchObject({ depuis: 2, cible: 1 });
    expect(f.appels).toEqual([]);
  });

  it('change_plan_quantity refuse un retrait de rien, un article ou un pas inconnus, et une clé sans personne', async () => {
    const { m, f } = monterOffre();
    await expect(outil('change_plan_quantity').executer(depsDe(f, m), T, { item: 'contact_packs', change: 'remove' }, MOI)).rejects.toMatchObject({ code: 'conflict' });
    await expect(outil('change_plan_quantity').executer(depsDe(f, m), T, { item: 'users', change: 'add' }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(outil('change_plan_quantity').executer(depsDe(f, m), T, { item: 'seats', change: 'double' }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(outil('change_plan_quantity').executer(depsDe(f, m), T, { item: 'seats', change: 'add' }, null)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('set_pro_cancellation et start_pro_now préparent leur bouton, rien ne change avant le clic', async () => {
    const { m, f } = monterOffre();
    const r = await outil('set_pro_cancellation').executer(depsDe(f, m), T, { cancel: true }, MOI) as { go_live: { bouton: string } };
    expect(r.go_live.bouton).toBe('Résilier la formule Pro');
    await expect(outil('set_pro_cancellation').executer(depsDe(f, m), T, { cancel: 'oui' }, MOI)).rejects.toMatchObject({ code: 'invalid_args' });
    const essai = monterOffre((x) => { x.abonnement = { statut: 'essai', periodicite: 'mois', prochaineEcheanceLe: ESSAI_FIN, finPrevueLe: null, essaiFinLe: ESSAI_FIN }; });
    const d = await outil('start_pro_now').executer(depsDe(essai.f, essai.m), T, {}, MOI) as { go_live: { bouton: string } };
    expect(d.go_live.bouton).toBe('Démarrer la formule Pro maintenant');
    expect(f.appels).toEqual([]);
    expect(essai.f.appels).toEqual([]);
  });

  it('🔴 get_billing : les factures et le tarif réel, lus au nom de la personne ; sans Pro en cours, aucun tarif, sans refus', async () => {
    const { m, f } = monterOffre();
    const payeurs: string[] = [];
    const factures: DepsMcp['offre']['gestion']['factures'] = async (_t, payeur) => {
      payeurs.push(payeur);
      return {
        ok: true,
        valeur: {
          factures: [{
            id: 'in_1', numero: 'MM-0001', le: '2026-11-01T10:00:00.000Z', objet: 'pro', vente: null, libelle: null, totalCentimes: 5880, totalHtCentimes: 4900,
            devise: 'eur', statut: 'payee', urlPage: 'https://invoice.stripe.com/i/in_1', urlPdf: 'https://pay.stripe.com/invoice/in_1/pdf',
          }],
          plusSurStripe: true,
        },
      };
    };
    const sansPro = await outil('get_billing').executer(depsDe(f, m, {
      factures, tarif: async () => refus(409, 'Cet espace n’a pas de Pro en cours.', { code: 'aucun_pro' }),
    }), T, {}, MOI);
    expect(sansPro).toEqual({
      factures: [{
        id: 'in_1', numero: 'MM-0001', le: '2026-11-01T10:00:00.000Z', objet: 'pro', libelle: null, total_ttc_eur: 58.8, devise: 'eur',
        statut: 'payee', url_page: 'https://invoice.stripe.com/i/in_1', url_pdf: 'https://pay.stripe.com/invoice/in_1/pdf',
      }],
      plus_sur_stripe: true,
      tarif: null,
    });
    expect(payeurs).toEqual([CSM.userId]);
    const avecPro = await outil('get_billing').executer(depsDe(f, m, {
      factures, tarif: async () => ({ ok: true, valeur: { devise: 'eur', proHtCentimes: 4900, siegeHtCentimes: null, remise: true } }),
    }), T, {}, MOI) as { tarif: unknown };
    expect(avecPro.tarif).toEqual({ pro_ht_eur: 49, siege_ht_eur: null, remise: true });
    // Un tarif illisible chez Stripe ne cache pas les factures : il est dit.
    const illisible = await outil('get_billing').executer(depsDe(f, m, {
      factures, tarif: async () => refus(422, 'Le tarif de votre abonnement n’a pas pu être lu chez Stripe.', { code: 'tarif_impossible' }),
    }), T, {}, MOI) as { tarif: unknown; tarif_illisible?: boolean; factures: unknown[] };
    expect(illisible).toMatchObject({ tarif: null, tarif_illisible: true });
    expect(illisible.factures).toHaveLength(1);
    // Un autre refus de la lecture (Stripe pas câblé) est dit, jamais tu.
    await expect(outil('get_billing').executer(depsDe(f, m, {
      factures, tarif: async () => refus(503, 'la gestion de l’abonnement n’est pas encore disponible', { code: 'gestion_indisponible' }),
    }), T, {}, MOI)).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('🔴 ces outils sont réservés à une personne : une clé d’API ne les voit pas', () => {
    const cle = outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null }).map((o) => o.nom);
    for (const nom of ['get_billing', 'change_plan_quantity', 'set_pro_cancellation', 'start_pro_now']) expect(cle, nom).not.toContain(nom);
  });
});
