import { describe, it, expect } from 'vitest';
import { creerVueOffre, statutDuPro } from '../src/offres/vue';
import type { AgenceDeLEspace } from '../src/offres/offre.pg';
import type { ResumePro } from '../src/offres/abonnements-offre.pg';
import {
  DROITS, FONCTIONS, PRIX_BUSINESS_HT_CENTIMES, PRIX_PRO_HT_CENTIMES, PRIX_SIEGE_BUSINESS_HT_CENTIMES, droitsDe, type Limites, type Offre,
} from '../src/offres/offres';

/**
 * LA VUE DE L'OFFRE (lot 6, tâche 6) : la même pour la console et pour Claude. Les fonctions dans l'ordre de la grille,
 * les limites telles quelles, l'usage, et le lien vers l'offre.
 */

/** Les limites telles que la vue les montre : toutes, sauf la commission, que personne ne voit (spec Business). */
/** Sans la marge, ni les abonnements d'une IA tant que la fonction est fermée, ni les numéros d'un compte tant qu'aucun geste n'en ajoute (`limitesVue`). */
function sansMarge(l: Limites): Omit<Limites, 'commissionPct' | 'abonnementsIa' | 'numeros'> {
  const { commissionPct: _marge, abonnementsIa: _fermes, numeros: _aVenir, ...publiques } = l;
  return publiques;
}
function vue(
  offre: Offre, mois: { max: number; reste: number } | null, proEnVente = true, suite: { finPrevueLe: Date | null; rendreNumero: boolean } | null = null,
  abonnement: ResumePro | null = null, essai: { formule: 'solo' | 'pro'; finLe: Date | null } | null = null, chat = false,
) {
  return creerVueOffre({
    offres: { offreDe: async () => ({ offre, droits: DROITS[offre], retourEnBaseLe: null, agence: null }) },
    usage: async () => ({ contacts: 42, automations: 3, membres: 1 }), appelsDuJour: async () => null, appelsDuMois: async () => null,
    modelesDuMois: { etatDuMois: async () => mois },
    proEnVente,
    soloEnVente: false,
    suiteDuNumero: async () => suite,
    siegesEnVente: true,
    packsContactsEnVente: true,
    abonnement: async () => abonnement,
    ongletCreditWhatsapp: async () => false, devises: { enVente: ['eur'], lire: async () => ({ devise: 'eur', figee: false }) }, essaiSansCarte: async () => essai,
    ...(chat ? { chatDuSite: (t: string) => t === 't1' } : {}),
  });
}

describe('la suite du numéro fourni dans la vue (lot 6, B2b)', () => {
  it('🔴 un Pro qui finit : la date et le choix de rendre, pour la console et pour Claude', async () => {
    const fin = new Date('2026-11-08T10:00:00Z');
    expect((await vue('pro', null, true, { finPrevueLe: fin, rendreNumero: false })('t1')).suiteDuNumero)
      .toEqual({ finPrevueLe: '2026-11-08T10:00:00.000Z', rendreNumero: false });
    expect((await vue('pro', null, true, { finPrevueLe: null, rendreNumero: true })('t1')).suiteDuNumero)
      .toEqual({ finPrevueLe: null, rendreNumero: true });
  });

  it('sans Pro vivant ou sans numéro fourni : rien', async () => {
    expect((await vue('base', null)('t1')).suiteDuNumero).toBeNull();
  });
});

describe('le lien avec une agence dans la vue (0367)', () => {
  const avec = (agence: AgenceDeLEspace, essai: { formule: 'pro'; finLe: Date } | null = null) => creerVueOffre({
    offres: { offreDe: async () => ({ offre: 'base' as const, droits: DROITS.base, retourEnBaseLe: null, agence }) },
    usage: async () => ({ contacts: 0, automations: 0, membres: 1 }), appelsDuJour: async () => null, appelsDuMois: async () => null,
    modelesDuMois: { etatDuMois: async () => null },
    proEnVente: true, soloEnVente: true, suiteDuNumero: async () => null, siegesEnVente: true, packsContactsEnVente: true,
    abonnement: async () => null, ongletCreditWhatsapp: async () => false, devises: { enVente: ['eur'], lire: async () => ({ devise: 'eur', figee: false }) }, essaiSansCarte: async () => essai,
  })('t1');
  const fini = { formule: 'pro' as const, finLe: new Date('2026-01-01T00:00:00Z') };

  it('🔴 la vue le rend tel quel, et ne propose aucun essai à un marchand ni à une agence', async () => {
    for (const agence of [{ role: 'agence', suspendue: false, supportPrioritaire: false }, { role: 'marchand', nom: 'Agence', nomSousLeWidget: null }] as const) {
      const v = await avec(agence);
      expect(v.agence).toEqual(agence);
      expect(v.essai.possible, agence.role).toBe(false);
      expect((await avec(agence, fini)).essai.termine, agence.role).toBeNull();
    }
  });

  it('un client direct garde son essai et l’écran de fin d’essai', async () => {
    expect((await avec(null)).agence).toBeNull();
    expect((await avec(null)).essai.possible).toBe(true);
    expect((await avec(null, fini)).essai.termine).not.toBeNull();
  });
});

describe('la devise de l’espace (0392)', () => {
  it('🔴 tous les prix de la vue sont dans sa devise, avec celle-ci, son état et celles en vente', async () => {
    const v = await creerVueOffre({
      offres: { offreDe: async () => ({ offre: 'base', droits: DROITS.base, retourEnBaseLe: null, agence: null }) },
      usage: async () => ({ contacts: 0, automations: 0, membres: 1 }), appelsDuJour: async () => null, appelsDuMois: async () => null, modelesDuMois: { etatDuMois: async () => null },
      proEnVente: true, soloEnVente: true, siegesEnVente: true, packsContactsEnVente: true,
      suiteDuNumero: async () => null, abonnement: async () => null, ongletCreditWhatsapp: async () => false, essaiSansCarte: async () => null,
      devises: { enVente: ['eur', 'try'], lire: async () => ({ devise: 'try', figee: true }) },
    })('t1');
    expect(v.devise).toEqual({ code: 'try', figee: true, enVente: ['eur', 'try'] });
    expect([v.prixSolo, v.prixPro, v.prixSiege, v.prixPackContacts, v.prixBusiness]).toEqual([
      { moisCentimes: 89900, anCentimes: 899000 }, { moisCentimes: 299000, anCentimes: 2990000 }, { moisCentimes: 89900, anCentimes: 899000 },
      { moisCentimes: 119000, anCentimes: 1428000 }, { moisCentimes: 2099000, siegeMoisCentimes: 59900 },
    ]);
  });
});

describe('creerVueOffre', () => {
  it('🔴 une Base : aucune fonction gardée, ses limites, et les modèles CONSOMMÉS ce mois-ci', async () => {
    const v = await vue('base', { max: 1000, reste: 750 })('t1');
    // Le nom PUBLIC (décision du 2026-10-08) : « Free », la base et le code serveur gardant `base`.
    expect(v.offre).toBe('free');
    expect(v.fonctions).toEqual([]);
    expect(v.limites).toEqual(sansMarge(DROITS.base.limites));
    expect(v.usage).toEqual({ envoisModelesMois: 250, contacts: 42, automations: 3, membres: 1, appelsJour: null, appelsMois: null });
    expect(v.upgradeUrl).toMatch(/\/offre$/);
  });

  it('🔴 la vue dit ce que compte la limite de contacts : tous, dans toutes les offres, Entreprise comprise (2026-11-25)', async () => {
    // Gardé pour qui le lit déjà (`get_plan`, une console plus ancienne) : toujours vrai.
    for (const offre of ['base', 'pro', 'business', 'entreprise'] as const) {
      expect((await vue(offre, null)('t1')).contactsToutesOrigines, offre).toBe(true);
    }
  });

  it('🔴 la vue dit combien de contacts dépassent la limite (2026-10-26) : 0 sous elle et pile à elle, 0 sans limite', async () => {
    const avecContacts = (offre: Offre, contacts: number) => creerVueOffre({
      offres: { offreDe: async () => ({ offre, droits: DROITS[offre], retourEnBaseLe: null, agence: null }) },
      usage: async () => ({ contacts, automations: 0, membres: 1 }), appelsDuJour: async () => null, appelsDuMois: async () => null,
      modelesDuMois: { etatDuMois: async () => null },
      proEnVente: true, soloEnVente: false, suiteDuNumero: async () => null, siegesEnVente: true, packsContactsEnVente: true,
      abonnement: async () => null,
      ongletCreditWhatsapp: async () => false, devises: { enVente: ['eur'], lire: async () => ({ devise: 'eur', figee: false }) }, essaiSansCarte: async () => null,
    })('t1');
    expect((await avecContacts('base', 3000)).contactsEnTrop).toBe(2900);
    expect((await avecContacts('base', 101)).contactsEnTrop).toBe(1);
    expect((await avecContacts('base', 100)).contactsEnTrop).toBe(0);
    expect((await avecContacts('base', 42)).contactsEnTrop).toBe(0);
    expect((await avecContacts('pro', 1200)).contactsEnTrop).toBe(200);
    expect((await avecContacts('entreprise', 1_000_000)).contactsEnTrop).toBe(0);
  });

  it('un Pro : ses fonctions dans l’ordre de la grille, et les modèles du mois non comptés (sans limite)', async () => {
    const v = await vue('pro', null)('t1');
    expect(v.fonctions).toEqual(['inbox', 'scenarios', 'statistiques', 'assistants', 'email', 'console']);
    expect(v.usage.envoisModelesMois).toBeNull();
  });

  it('🔴 la vue porte la GRILLE des quatre offres, lue dans la seule définition : la console ne la recopie jamais', async () => {
    const v = await vue('base', null)('t1');
    expect(Object.keys(v.grille)).toEqual(['free', 'pro', 'business', 'entreprise']);
    for (const [publique, o] of [['free', 'base'], ['pro', 'pro'], ['business', 'business'], ['entreprise', 'entreprise']] as const) {
      expect(v.grille[publique].limites).toEqual(sansMarge(DROITS[o].limites));
      expect(v.grille[publique].fonctions).toEqual(FONCTIONS.filter((f) => DROITS[o].fonctions.has(f)));
    }
    expect(v.grille.entreprise.fonctions).toEqual([...FONCTIONS]);
    v.grille.pro.limites.utilisateurs = 9999;
    expect(DROITS.pro.limites.utilisateurs).toBe(3);
  });

  it('🔴 la marge IA n’apparaît nulle part dans la vue : ni dans les limites de l’espace, ni dans la grille (spec Business)', async () => {
    for (const o of ['base', 'pro', 'business', 'entreprise'] as const) {
      const v = await vue(o, null)('t1');
      expect('commissionPct' in v.limites).toBe(false);
      for (const ligne of Object.values(v.grille)) expect('commissionPct' in ligne.limites).toBe(false);
    }
  });

  it('🔴 un Business : son nom public, ses prix HT (349 € par mois, 10 € l’utilisateur en plus), ni essai ni siège Stripe', async () => {
    const v = await vue('business', null)('t1');
    expect(v.offre).toBe('business');
    expect(v.prixBusiness).toEqual({ moisCentimes: 34900, siegeMoisCentimes: 1000 });
    expect(v.prixBusiness).toEqual({ moisCentimes: PRIX_BUSINESS_HT_CENTIMES.mois, siegeMoisCentimes: PRIX_SIEGE_BUSINESS_HT_CENTIMES.mois });
    expect(v.essai.possible).toBe(false);
    expect(v.sieges).toBeNull();
    // Le prix se dit même quand le Pro n'est pas en vente : le Business ne s'achète pas en ligne, il se pose dans /ops.
    expect((await vue('base', null, false)('t1')).prixBusiness).toEqual({ moisCentimes: 34900, siegeMoisCentimes: 1000 });
  });

  it('🔴 la vue porte les prix HT du Pro, lus dans la grille : 49 € par mois, 490 € par an (lot 6, B1)', async () => {
    const v = await vue('base', null)('t1');
    expect(v.prixPro).toEqual({ moisCentimes: 4900, anCentimes: 49000 });
    expect(v.prixPro).toEqual({ moisCentimes: PRIX_PRO_HT_CENTIMES.mois, anCentimes: PRIX_PRO_HT_CENTIMES.an });
  });

  it('🟡 le Pro pas encore en vente (prix Stripe pas posés) : aucun prix, la console renvoie au Support sans faire cliquer', async () => {
    expect((await vue('base', null, false)('t1')).prixPro).toBeNull();
  });

  it('les limites rendues sont une copie : la modifier ne touche pas la grille', async () => {
    const v = await vue('base', null)('t1');
    v.limites.contacts = 9999;
    expect(DROITS.base.limites.contacts).toBe(100);
  });
});

/** L'ESSAI DE 14 JOURS DANS LA VUE (spec offres v2, livraison 6) : la console et Claude le proposent, puis en disent la fin. */
describe('l’essai du Pro dans la vue', () => {
  it('🔴 une Free qui n’a jamais eu de Pro, le Pro en vente : l’essai de 14 jours est possible', async () => {
    expect((await vue('base', null)('t1')).essai).toEqual({ jours: 14, possible: true, finLe: null, joursSolo: 7, formule: null, termine: null });
  });

  it('🔴 pas d’essai pour un espace qui a déjà eu un Pro, pour un Pro, une Entreprise, ou tant que le Pro n’est pas en vente', async () => {
    // Un Pro, même fini, a consommé l'essai : il se lit sur l'abonnement, la seule lecture de la table (2026-10-26).
    const fini: ResumePro = {
      statut: 'resilie', periodicite: 'mois', creeLe: new Date('2026-01-01T00:00:00Z'), periodeFin: null, finPrevueLe: null,
      essaiFinLe: null, finiLe: new Date('2026-02-01T00:00:00Z'), finRaison: 'resiliation', formule: 'pro', descenteSolo: false,
    };
    expect((await vue('base', null, true, null, fini)('t1')).essai.possible).toBe(false);
    expect((await vue('pro', null)('t1')).essai.possible).toBe(false);
    expect((await vue('entreprise', null)('t1')).essai.possible).toBe(false);
    expect((await vue('base', null, false)('t1')).essai.possible).toBe(false);
  });

  it('un Pro en essai : la date de fin, pour « votre essai se termine le … »', async () => {
    const fin = new Date('2099-11-02T09:00:00Z');
    const enEssai: ResumePro = {
      statut: 'actif', periodicite: 'mois', creeLe: new Date('2026-10-20T00:00:00Z'), periodeFin: fin, finPrevueLe: null,
      essaiFinLe: fin, finiLe: null, finRaison: null, formule: 'pro', descenteSolo: false,
    };
    expect((await vue('pro', null, true, null, enEssai)('t1')).essai)
      .toEqual({ jours: 14, possible: false, finLe: '2099-11-02T09:00:00.000Z', joursSolo: 7, formule: null, termine: null });
  });

  it('🔴 2026-12-18 : l’essai EN ATTENTE du numéro court, sans fin, et sa formule se change encore (possible)', async () => {
    expect((await vue('pro', null, true, null, null, { formule: 'pro', finLe: null })('t1')).essai)
      .toEqual({ jours: 14, possible: true, finLe: null, joursSolo: 7, formule: 'pro', enAttente: true, termine: null });
    // Lancé, il ne se change plus.
    expect((await vue('pro', null, true, null, null, { formule: 'pro', finLe: new Date('2099-01-01T00:00:00Z') })('t1')).essai.possible).toBe(false);
  });

  it('🔴 2026-12-24 : la vue dit que le chat du site est permis à l’espace, là seulement où il l’est', async () => {
    expect((await vue('pro', null, true, null, null, null, true)('t1')).chatDuSite).toBe(true);
    expect(await vue('pro', null, true, null, null, null, true)('t2')).not.toHaveProperty('chatDuSite');
    expect(await vue('pro', null)('t1')).not.toHaveProperty('chatDuSite');
  });

  it('🔴 2026-12-17 : l’essai sans carte qui court dit sa formule et sa fin ; pris, même fini, plus aucun essai possible', async () => {
    const fin = new Date('2099-12-31T12:00:00.000Z');
    expect((await vue('solo', null, true, null, null, { formule: 'solo', finLe: fin })('t1')).essai)
      .toEqual({ jours: 14, possible: false, finLe: fin.toISOString(), joursSolo: 7, formule: 'solo', termine: null });
    // Fini : l'espace est revenu en Free, l'essai ne se reprend pas, et rien ne « court ».
    const fini = (await vue('base', null, true, null, null, { formule: 'pro', finLe: new Date('2026-01-01T00:00:00Z') })('t1')).essai;
    expect(fini).toEqual({ jours: 14, possible: false, finLe: null, joursSolo: 7, formule: null, termine: { formule: 'pro', finLe: '2026-01-01T00:00:00.000Z' } });
  });

  it('🔴 l’essai sans carte TERMINÉ sans paiement : sa formule et sa fin, pour l’écran qui invite à payer ; jamais pendant l’essai, ni après une formule payée, ni sous une autre offre', async () => {
    const fin = new Date('2026-01-01T00:00:00Z');
    const termine = async (offre: Offre, abonnement: ResumePro | null, essai: { formule: 'solo' | 'pro'; finLe: Date } | null) =>
      (await vue(offre, null, true, null, abonnement, essai)('t1')).essai.termine;
    expect(await termine('base', null, { formule: 'solo', finLe: fin })).toEqual({ formule: 'solo', finLe: fin.toISOString() });
    // Pendant l'essai, ou sans essai : rien de terminé.
    expect(await termine('pro', null, { formule: 'pro', finLe: new Date('2099-12-31T12:00:00Z') })).toBeNull();
    expect(await termine('base', null, null)).toBeNull();
    // Une formule payée depuis, même finie : c'est un ancien abonné, la carte de son abonnement le dit déjà.
    const ancien: ResumePro = {
      statut: 'resilie', periodicite: 'mois', creeLe: new Date('2026-01-01T00:00:00Z'), periodeFin: null, finPrevueLe: null,
      essaiFinLe: null, finiLe: new Date('2026-02-01T00:00:00Z'), finRaison: 'resiliation', formule: 'pro', descenteSolo: false,
    };
    expect(await termine('base', ancien, { formule: 'pro', finLe: fin })).toBeNull();
    // Un Business ou une Entreprise posés par notre équipe après l'essai : rien à payer d'ici.
    expect(await termine('business', null, { formule: 'pro', finLe: fin })).toBeNull();
    expect(await termine('entreprise', null, { formule: 'pro', finLe: fin })).toBeNull();
  });
});

describe('les sièges du Pro dans la vue (spec offres v2, livraison 7)', () => {
  const avecSieges = (
    offre: Offre, pro: { sieges: number; packsContacts?: number; periodicite: 'mois' | 'an' } | null, siegesEnVente = true, packsContactsEnVente = true,
  ) => creerVueOffre({
    offres: {
      offreDe: async () => ({
        offre, droits: droitsDe(offre, null, pro?.sieges ?? 0, pro?.packsContacts ?? 0), retourEnBaseLe: null, agence: null,
        pro: pro && { ...pro, packsContacts: pro.packsContacts ?? 0 },
      }),
    },
    usage: async () => ({ contacts: 0, automations: 0, membres: 4 }), appelsDuJour: async () => null, appelsDuMois: async () => null,
    modelesDuMois: { etatDuMois: async () => null },
    proEnVente: true,
    soloEnVente: false,
    suiteDuNumero: async () => null,
    siegesEnVente,
    packsContactsEnVente,
    abonnement: async () => null,
    ongletCreditWhatsapp: async () => false, devises: { enVente: ['eur'], lire: async () => ({ devise: 'eur', figee: false }) }, essaiSansCarte: async () => null,
  });

  it('🔴 un Pro annuel avec deux sièges : 3 inclus, 2 achetés, la limite à 5, le prix de sa formule lisible', async () => {
    const v = await avecSieges('pro', { sieges: 2, periodicite: 'an' })('t1');
    expect(v.sieges).toEqual({ inclus: 3, achetes: 2, periodicite: 'an' });
    expect(v.limites.utilisateurs).toBe(5);
    expect(v.prixSiege).toEqual({ moisCentimes: 1500, anCentimes: 15000 });
  });

  it('une Free : aucun siège, mais le prix pour la carte du Pro ; sièges pas en vente : aucun prix', async () => {
    const free = await avecSieges('base', null)('t1');
    expect(free.sieges).toBeNull();
    expect(free.prixSiege).toEqual({ moisCentimes: 1500, anCentimes: 15000 });
    expect((await avecSieges('pro', { sieges: 0, periodicite: 'mois' }, false)('t1')).prixSiege).toBeNull();
  });

  it('🔴 les packs de contacts (2026-11-24) : un Pro mensuel avec deux packs compte 3 000 contacts, le prix de sa formule lisible', async () => {
    const v = await avecSieges('pro', { sieges: 0, packsContacts: 2, periodicite: 'mois' })('t1');
    expect(v.packsContacts).toEqual({ inclus: 1000, achetes: 2, contactsParPack: 1000, periodicite: 'mois' });
    expect(v.limites.contacts).toBe(3000);
    expect(v.prixPackContacts).toEqual({ moisCentimes: 2000, anCentimes: 24000 });
  });

  it('🔴 les packs du Business (2026-11-26) : la limite de /ops comprise, ses packs en plus, au mois seulement', async () => {
    const v = await creerVueOffre({
      offres: {
        offreDe: async () => ({
          offre: 'business' as const, retourEnBaseLe: null, agence: null, business: { contactsInclus: 8000, packsContacts: 2 },
          droits: droitsDe('business', { utilisateurs: null, conservationJours: null, contacts: 8000 }, 0, 2),
        }),
      },
      usage: async () => ({ contacts: 0, automations: 0, membres: 1 }), appelsDuJour: async () => null, appelsDuMois: async () => null, modelesDuMois: { etatDuMois: async () => null }, proEnVente: true, soloEnVente: false,
      suiteDuNumero: async () => null, siegesEnVente: true, packsContactsEnVente: true, abonnement: async () => null,
      ongletCreditWhatsapp: async () => false, devises: { enVente: ['eur'], lire: async () => ({ devise: 'eur', figee: false }) }, essaiSansCarte: async () => null,
    })('t1');
    expect(v.packsContacts).toEqual({ inclus: 8000, achetes: 2, contactsParPack: 1000, periodicite: 'mois' });
    expect(v.limites.contacts).toBe(10_000);
    expect(v.prixPackContacts).toEqual({ moisCentimes: 2000, anCentimes: 24000 });
  });

  it('hors Pro et Business : aucun pack ; un Business lu sans ses packs (une source plus ancienne) non plus ; packs pas en vente : aucun prix', async () => {
    expect((await avecSieges('business', null)('t1')).packsContacts).toBeNull();
    expect((await avecSieges('entreprise', null)('t1')).packsContacts).toBeNull();
    expect((await avecSieges('base', null)('t1')).packsContacts).toBeNull();
    expect((await avecSieges('pro', { sieges: 0, periodicite: 'an' }, true, false)('t1')).prixPackContacts).toBeNull();
  });
});

describe('l’abonnement Pro dit en clair (2026-10-26)', () => {
  const MAINTENANT = Date.parse('2026-10-26T12:00:00Z');
  const pro = (p: Partial<ResumePro> = {}): ResumePro => ({
    statut: 'actif', periodicite: 'mois', creeLe: new Date('2026-09-12T08:00:00Z'), periodeFin: new Date('2099-11-12T08:00:00Z'),
    finPrevueLe: null, essaiFinLe: null, finiLe: null, finRaison: null, formule: 'pro', descenteSolo: false, ...p,
  });

  it('🔴 le statut, du plus fort au plus faible : fini, retard, résiliation programmée, essai, actif', () => {
    const futur = new Date('2026-11-01T00:00:00Z');
    expect(statutDuPro(pro(), MAINTENANT)).toBe('actif');
    expect(statutDuPro(pro({ essaiFinLe: futur }), MAINTENANT)).toBe('essai');
    // Un essai déjà passé n'est plus un essai : le Pro a été payé ensuite.
    expect(statutDuPro(pro({ essaiFinLe: new Date('2026-10-01T00:00:00Z') }), MAINTENANT)).toBe('actif');
    // Une fin posée pendant l'essai : il ne sera suivi d'aucun paiement, c'est ce qui compte.
    expect(statutDuPro(pro({ essaiFinLe: futur, finPrevueLe: futur }), MAINTENANT)).toBe('resiliation_programmee');
    // Un retard prime une fin posée : c'est lui qu'il faut régler.
    expect(statutDuPro(pro({ statut: 'en_retard', finPrevueLe: futur }), MAINTENANT)).toBe('en_retard');
    expect(statutDuPro(pro({ statut: 'resilie', finiLe: new Date('2026-10-20T00:00:00Z'), finRaison: 'impaye' }), MAINTENANT)).toBe('termine');
    // Une ligne finie sans date (ancienne) reste finie.
    expect(statutDuPro(pro({ statut: 'resilie' }), MAINTENANT)).toBe('termine');
  });

  it('🔴 un Pro qui court : sa souscription et son prochain renouvellement, aucune fin', async () => {
    const v = await vue('pro', null, true, null, pro())('t1');
    expect(v.abonnement).toEqual({
      statut: 'actif', formule: 'pro', descenteSolo: false, periodicite: 'mois', debutLe: '2026-09-12T08:00:00.000Z', prochaineEcheanceLe: '2099-11-12T08:00:00.000Z',
      finPrevueLe: null, essaiFinLe: null, finiLe: null, finRaison: null,
    });
  });

  it('🔴 un Solo qui court se dit Solo (spec du 2026-12-16)', async () => {
    const v = await vue('solo', null, true, null, pro({ formule: 'solo' }))('t1');
    expect(v.offre).toBe('solo');
    expect(v.abonnement?.formule).toBe('solo');
    // Ni sièges ni packs en Solo, et aucun essai du Pro à proposer à un espace qui paie déjà.
    expect(v.sieges).toBeNull();
    expect(v.packsContacts).toBeNull();
    expect(v.essai.possible).toBe(false);
  });

  it('🔴 une résiliation programmée : la fin, et plus de renouvellement annoncé', async () => {
    const v = await vue('pro', null, true, null, pro({ finPrevueLe: new Date('2026-11-12T08:00:00Z') }))('t1');
    expect(v.abonnement).toMatchObject({ statut: 'resiliation_programmee', prochaineEcheanceLe: null, finPrevueLe: '2026-11-12T08:00:00.000Z' });
  });

  it('🔴 aucun « prochain renouvellement » en retard de paiement, ni déjà passé : la date serait fausse', async () => {
    const retard = await vue('pro', null, true, null, pro({ statut: 'en_retard' }))('t1');
    expect(retard.abonnement).toMatchObject({ statut: 'en_retard', prochaineEcheanceLe: null });
    const passe = await vue('pro', null, true, null, pro({ periodeFin: new Date('2026-01-01T00:00:00Z') }))('t1');
    expect(passe.abonnement).toMatchObject({ statut: 'actif', prochaineEcheanceLe: null });
  });

  it('un essai qui court : sa fin ; un essai passé : aucune', async () => {
    const enEssai = await vue('pro', null, true, null, pro({ essaiFinLe: new Date('2099-01-01T00:00:00Z') }))('t1');
    expect(enEssai.abonnement).toMatchObject({ statut: 'essai', essaiFinLe: '2099-01-01T00:00:00.000Z' });
    const paye = await vue('pro', null, true, null, pro({ essaiFinLe: new Date('2026-01-01T00:00:00Z') }))('t1');
    expect(paye.abonnement).toMatchObject({ statut: 'actif', essaiFinLe: null });
  });

  it('🔴 une Free revenue d’un Pro : « terminé le … », sa raison, et ni renouvellement ni fin à venir', async () => {
    const fini = pro({ statut: 'resilie', finiLe: new Date('2026-10-20T00:00:00Z'), finRaison: 'resiliation', finPrevueLe: new Date('2026-10-20T00:00:00Z') });
    const v = await vue('base', null, true, null, fini)('t1');
    expect(v.abonnement).toMatchObject({
      statut: 'termine', prochaineEcheanceLe: null, finPrevueLe: null, finiLe: '2026-10-20T00:00:00.000Z', finRaison: 'resiliation',
    });
  });

  it('un espace qui n’a jamais eu de Pro : aucun abonnement', async () => {
    expect((await vue('base', null)('t1')).abonnement).toBeNull();
  });
});

describe('le plafond d’appels du jour dans la vue (plan du 2026-12-27)', () => {
  const avecAppels = (offre: Offre, appelsDuJour: () => Promise<number | null>, appelsDuMois: () => Promise<number | null> = async () => null) => creerVueOffre({
    offres: { offreDe: async () => ({ offre, droits: DROITS[offre], retourEnBaseLe: null, agence: null }) },
    usage: async () => ({ contacts: 1, automations: 0, membres: 1 }), appelsDuJour, appelsDuMois,
    modelesDuMois: { etatDuMois: async () => null }, proEnVente: true, soloEnVente: true, suiteDuNumero: async () => null,
    siegesEnVente: true, packsContactsEnVente: true, abonnement: async () => null, ongletCreditWhatsapp: async () => false,
    devises: { enVente: ['eur'], lire: async () => ({ devise: 'eur', figee: false }) }, essaiSansCarte: async () => null,
  });

  it('🔴 la console et `get_plan` lisent le plafond de l’espace et celui de chaque formule : 1 000 en Free, 5 000 en Solo, aucun au-delà', async () => {
    const v = await avecAppels('base', async () => 812)('t1');
    expect(v.limites.appelsJour).toBe(1000);
    expect(v.usage.appelsJour).toBe(812);
    expect([v.grille.free.limites.appelsJour, v.grille.solo?.limites.appelsJour, v.grille.pro.limites.appelsJour, v.grille.business.limites.appelsJour, v.grille.entreprise.limites.appelsJour])
      .toEqual([1000, 5000, null, null, null]);
  });

  it('🔴 le compte du jour ne dépasse jamais le plafond : le compteur compte aussi les appels refusés', async () => {
    expect((await avecAppels('base', async () => 1375)('t1')).usage.appelsJour).toBe(1000);
    expect((await avecAppels('solo', async () => 5001)('t1')).usage.appelsJour).toBe(5000);
  });

  it('avant la date d’application ou compteur muet : « inconnu », jamais zéro, et la vue reste lisible', async () => {
    expect((await avecAppels('base', async () => null)('t1')).usage.appelsJour).toBeNull();
    const muet = await avecAppels('base', async () => { throw new Error('base indisponible'); })('t1');
    expect(muet.usage.appelsJour).toBeNull();
    expect(muet.offre).toBe('free');
  });

  it('🔴 un Pro n’a pas de plafond du jour : son compte n’est même pas lu', async () => {
    let lus = 0;
    const v = await avecAppels('pro', async () => { lus += 1; return 99; })('t1');
    expect([v.limites.appelsJour, v.usage.appelsJour, lus]).toEqual([null, null, 0]);
  });

  it('🔴 le MOIS, mêmes règles (2026-12-30) : 10 000 en Free, 50 000 en Solo, aucun au-delà ; borné au plafond, « inconnu » si le compteur est muet', async () => {
    const v = await avecAppels('base', async () => 12, async () => 4321)('t1');
    expect([v.limites.appelsMois, v.usage.appelsMois]).toEqual([10_000, 4321]);
    expect([v.grille.free.limites.appelsMois, v.grille.solo?.limites.appelsMois, v.grille.pro.limites.appelsMois, v.grille.business.limites.appelsMois, v.grille.entreprise.limites.appelsMois])
      .toEqual([10_000, 50_000, null, null, null]);
    expect((await avecAppels('base', async () => 12, async () => 10_777)('t1')).usage.appelsMois).toBe(10_000);
    const muet = await avecAppels('base', async () => 12, async () => { throw new Error('base indisponible'); })('t1');
    expect([muet.usage.appelsJour, muet.usage.appelsMois]).toEqual([12, null]);
    let lus = 0;
    expect((await avecAppels('pro', async () => 1, async () => { lus += 1; return 99; })('t1')).usage.appelsMois).toBeNull();
    expect(lus).toBe(0);
  });

});

describe('la vue de l’offre d’un numéro ajouté à un compte (lot 2 des comptes)', () => {
  it('🔴 les appels du jour sont ceux du COMPTE : le compteur se lit sur le principal', async () => {
    const lus: string[] = [];
    const mois: string[] = [];
    const de = (compte?: { principalId: string; ajoute: boolean }) => creerVueOffre({
      offres: { offreDe: async () => ({ offre: 'base', droits: DROITS.base, retourEnBaseLe: null, agence: null, ...(compte ? { compte } : {}) }) },
      usage: async () => ({ contacts: 0, automations: 0, membres: 1 }), appelsDuJour: async (t) => { lus.push(t); return 7; },
      appelsDuMois: async (t) => { mois.push(t); return 8; },
      modelesDuMois: { etatDuMois: async () => null }, proEnVente: true, soloEnVente: false, suiteDuNumero: async () => null, siegesEnVente: true,
      packsContactsEnVente: true, abonnement: async () => null, ongletCreditWhatsapp: async () => false,
      devises: { enVente: ['eur'], lire: async () => ({ devise: 'eur', figee: false }) }, essaiSansCarte: async () => null,
    });
    expect((await de({ principalId: 'P', ajoute: true })('B')).usage.appelsJour).toBe(7);
    // Un espace seul, ou une offre sans compte : son propre compteur, comme avant.
    await de({ principalId: 'S', ajoute: false })('S');
    await de()('X');
    expect(lus).toEqual(['P', 'S', 'X']);
    expect(mois).toEqual(['P', 'S', 'X']);
  });
});
