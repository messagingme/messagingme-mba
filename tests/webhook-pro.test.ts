import { describe, it, expect } from 'vitest';
import { createHmac, randomBytes } from 'node:crypto';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import type { StripeWebhookRouteDeps } from '../src/http/credit-stripe';
import type { AbonnementRelu } from '../src/stripe/gestion-pro';
import type { AbonnementOffre, IssueEnregistrementPro, PeriodiciteOffre, RaisonFinOffre } from '../src/offres/abonnements-offre.pg';
import { stripeNumeroInerte, stripeOptionInerte, stripePacksBusinessInerte } from './routes-inertes';
import type { FinDuPro } from '../src/offres/numero-inclus';

/**
 * LE WEBHOOK STRIPE ET LE PRO (lot 6, livraison B1, tâche 11). Les objets marqués `produit: pro` écrivent
 * `abonnements_offre` ; chaque écriture vide le cache de l'offre de la copie qui reçoit (vigilance 3 : l'espace qui vient
 * de payer est en Pro tout de suite ici, en moins de 30 s ailleurs). Un objet sans notre métadonnée est ignoré, un objet
 * illisible rend 422 (Stripe rejoue). Le numéro n'est jamais touché par un événement du Pro.
 */
const SECRET_WEBHOOK = randomBytes(24).toString('hex');
const T1 = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';
const NOW = 1_790_000_000_000;
const FIN = 1_792_600_000;

function ligne(abonnementId: string, over: Partial<AbonnementOffre> = {}): AbonnementOffre {
  return {
    abonnementId, tenantId: T1, periodicite: 'mois', livemode: true, statut: 'actif', periodeFin: null, finPrevueLe: null, finiLe: null, finRaison: null,
    rendreNumero: false, suiteAnnonceeLe: null, essaiFinLe: null, sieges: 0, packsContacts: 0, formule: 'pro', descenteSolo: false, ...over,
  };
}

function monter(o: {
  connus?: string[]; issue?: IssueEnregistrementPro; panne?: unknown; rendre?: boolean; formule?: 'pro' | 'solo'; descente?: boolean;
  finPrevue?: Date; pannePassage?: unknown; sieges?: number | null | Error; packs?: number | null | Error;
  relu?: AbonnementRelu | Error; panneDevise?: boolean;
} = {}) {
  const cap = {
    enregistres: [] as Array<{ tenantId: string; abonnementId: string; periodicite: PeriodiciteOffre; formule?: string; livemode: boolean; periodeFin: Date | null; essaiFinLe?: Date | null }>,
    statuts: [] as Array<{ abonnementId: string; statut: string; periodeFin: Date | null; finEchouee: Date | null }>,
    modifs: [] as Array<{ abonnementId: string; finPrevueLe: Date | null; periodicite: PeriodiciteOffre | null; essaiFinLe?: Date | null; sieges?: number; packsContacts?: number; formule?: string }>,
    /** Les abonnements relus chez Stripe pour leurs sièges (livraison 7). */
    relus: [] as string[],
    fins: [] as Array<{ abonnementId: string; raison: RaisonFinOffre; finiLe: Date }>,
    invalides: [] as string[],
    alertes: [] as string[],
    credits: 0,
    /** Les passages en Pro : l'espace, et si l'abonnement du numéro seul s'arrête (pas pendant un essai, spec offres v2). */
    passages: [] as Array<{ tenantId: string; arreter: boolean }>,
    /** Les essais sans carte terminés par une formule payée (2026-12-17). */
    essaisTermines: [] as string[],
    /** La facture payée transmise au passage en Pro (lot 3) : la remise de l'essai doit y figurer. */
    facturesDuPassage: [] as string[],
    finsDuPro: [] as FinDuPro[],
    /** Les e-mails de paiement refusé demandés (lot 7). */
    paiementsRefuses: [] as Array<{ tenantId: string; offre: string; factureId: string }>,
    /** Les conversions « Subscribe » de nos publicités (pixel, lot 2). */
    pros: [] as Array<{ tenantId: string; montantCentimes: number; devise: string }>,
    /** Les fins de droit de l'option du Crédit WhatsApp jouées après une fin de Pro (lot 4a). */
    finsDeDroitOption: [] as string[],
    /** Les conversions signalées au client (lot C du Crédit WhatsApp, moment 2). */
    conversions: [] as string[],
    /** Les Solo demandés à la fin d'un Pro descendu (lot 1b). */
    soloApresDescente: [] as unknown[],
    /** Les devises que l'espace prend de l'abonnement confirmé (0392). */
    devises: [] as Array<[string, string]>,
  };
  const connus = new Set(o.connus ?? []);
  const finis = new Set<string>();
  const deps: StripeWebhookRouteDeps = {
    secret: SECRET_WEBHOOK,
    livemode: true,
    paiements: { crediterPaiement: async () => { cap.credits += 1; return 'credite'; }, crediterPaiementWhatsapp: async () => { cap.credits += 1; return 'credite'; } },
    apresCredit: async () => {},
    apresCreditWhatsapp: async () => {},
    paiementRefuse: async (p) => { cap.paiementsRefuses.push({ tenantId: p.tenantId, offre: p.offre, factureId: p.factureId }); },
    signalerPro: async (p) => { cap.pros.push(p); },
    signalerConversion: async (t) => { cap.conversions.push(t); },
    suivreDevise: async (t, devise) => { if (o.panneDevise) throw new Error('base tombée'); cap.devises.push([t, devise]); },
    numero: stripeNumeroInerte,
    option: { ...stripeOptionInerte, finDeDroit: async (t, cas) => { cap.finsDeDroitOption.push(`${t}:${cas}`); return 'sans_option'; } },
    packsBusiness: stripePacksBusinessInerte,
    pro: {
      enregistrer: async (a) => { if (o.panne !== undefined) throw o.panne; cap.enregistres.push(a); const neuf = !connus.has(a.abonnementId); connus.add(a.abonnementId); return o.issue ?? { etat: 'enregistre', tenantId: T1, nouveau: neuf }; },
      majStatut: async (abonnementId, statut, periodeFin, finEchouee = null) => {
        cap.statuts.push({ abonnementId, statut, periodeFin, finEchouee });
        return connus.has(abonnementId) ? ligne(abonnementId, { statut, formule: o.formule ?? 'pro' }) : null;
      },
      modifier: async (abonnementId, m) => {
        cap.modifs.push({ abonnementId, ...m });
        if (!connus.has(abonnementId)) return null;
        // La formule d'avant est celle de la ligne (`o.formule`), la nouvelle celle du prix lu (lot 1b du Solo).
        const avant = o.formule ?? 'pro';
        return { ...ligne(abonnementId, { ...(m.periodicite ? { periodicite: m.periodicite } : {}), formule: m.formule ?? avant }), formuleAvant: avant };
      },
      finir: async (abonnementId, raison, finiLe) => {
        cap.fins.push({ abonnementId, raison, finiLe });
        if (!connus.has(abonnementId)) return null;
        const premiereFin = !finis.has(abonnementId);
        finis.add(abonnementId);
        return { ...ligne(abonnementId, { statut: 'resilie', finiLe, finRaison: raison, rendreNumero: o.rendre ?? false, formule: o.formule ?? 'pro', descenteSolo: o.descente ?? false, finPrevueLe: o.finPrevue ?? null }), premiereFin };
      },
      invalider: (t) => { cap.invalides.push(t); },
      alerter: async (texte) => { cap.alertes.push(texte); },
      surPassageEnPro: async (t, p) => {
        if (o.pannePassage !== undefined) throw o.pannePassage;
        cap.passages.push({ tenantId: t, arreter: p.arreterLeNumeroSeul });
        if (p.factureId) cap.facturesDuPassage.push(p.factureId);
      },
      surFinDuPro: async (f) => { cap.finsDuPro.push(f); },
      terminerEssaiSansCarte: async (t) => { cap.essaisTermines.push(t); },
      vivant: async () => false,
      siegesChezStripe: async (abonnementId) => {
        cap.relus.push(abonnementId);
        if (o.sieges instanceof Error) throw o.sieges;
        return o.sieges ?? null;
      },
      packsContactsChezStripe: async () => {
        if (o.packs instanceof Error) throw o.packs;
        return o.packs ?? null;
      },
      // Sans `relu`, rien n'est relu chez Stripe (`undefined`) : la charge de l'événement sert, comme avant.
      formuleDe: async (abonnementId) => (connus.has(abonnementId) ? (o.formule ?? 'pro') : null),
      formuleDuPrix: (prix) => (prix === 'price_solo_mois' ? 'solo' : prix === 'price_pro_mois' || prix === 'price_pro_an' ? 'pro' : null),
      creerSoloApresDescente: async (f) => { cap.soloApresDescente.push(f); },
      abonnementChezStripe: async () => {
        if (o.relu instanceof Error) throw o.relu;
        return o.relu;
      },
    },
    now: () => NOW,
  };
  return { srv: buildServer({ queue: new FakeQueue(), stripeWebhook: deps }), cap };
}

const evenement = (objet: unknown, type: string) => ({ id: `evt_${randomBytes(4).toString('hex')}`, object: 'event', type, livemode: true, data: { object: objet } });

function envoyer(srv: ReturnType<typeof buildServer>, corps: unknown) {
  const brut = JSON.stringify(corps);
  const t = Math.floor(NOW / 1000);
  const sig = `t=${t},v1=${createHmac('sha256', SECRET_WEBHOOK).update(`${t}.${brut}`).digest('hex')}`;
  return srv.inject({ method: 'POST', url: '/webhooks/stripe', headers: { 'content-type': 'application/json', 'stripe-signature': sig }, payload: brut });
}

const META = { tenant_id: T1, produit: 'pro', periodicite: 'an' };
const sessionPro = (over: Record<string, unknown> = {}) => ({
  id: 'cs_live_pro', object: 'checkout.session', mode: 'subscription', payment_status: 'paid', subscription: 'sub_pro',
  amount_subtotal: 49000, amount_total: 58800, currency: 'eur', client_reference_id: T1, metadata: META, ...over,
});
const facturePro = (over: Record<string, unknown> = {}) => ({
  id: 'in_pro', object: 'invoice',
  parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_pro', metadata: META } },
  lines: { object: 'list', data: [{ id: 'il_1', period: { start: FIN - 31_536_000, end: FIN } }] },
  ...over,
});
const abonnementPro = (over: Record<string, unknown> = {}) => ({
  id: 'sub_pro', object: 'subscription', metadata: META,
  items: { data: [{ current_period_end: FIN, price: { recurring: { interval: 'year', interval_count: 1 } } }] }, ...over,
});

describe('le webhook Stripe et le Pro', () => {
  it('🔴 la session payée : l’espace passe en Pro, sa périodicité lue, le cache vidé, Julien prévenu, rien crédité', async () => {
    const { srv, cap } = monter();
    expect((await envoyer(srv, evenement(sessionPro(), 'checkout.session.completed'))).statusCode).toBe(200);
    expect(cap.enregistres).toEqual([{ tenantId: T1, abonnementId: 'sub_pro', periodicite: 'an', formule: 'pro', livemode: true, periodeFin: null }]);
    expect(cap.invalides).toEqual([T1]);
    expect(cap.alertes).toHaveLength(1);
    expect(cap.credits).toBe(0);
  });

  it('🔴 un code promo à 100 % (« no_payment_required ») fait aussi le Pro : c’est l’essai réel', async () => {
    const { srv, cap } = monter();
    await envoyer(srv, evenement(sessionPro({ payment_status: 'no_payment_required', amount_total: 0 }), 'checkout.session.completed'));
    expect(cap.enregistres).toHaveLength(1);
  });

  it('une session pas encore payée n’écrit rien ; rejouée, la session ne réalerte pas', async () => {
    const { srv, cap } = monter();
    await envoyer(srv, evenement(sessionPro({ payment_status: 'unpaid' }), 'checkout.session.completed'));
    expect(cap.enregistres).toEqual([]);
    await envoyer(srv, evenement(sessionPro(), 'checkout.session.completed'));
    await envoyer(srv, evenement(sessionPro(), 'checkout.session.completed'));
    expect(cap.alertes).toHaveLength(1);
  });

  it('🔴 la facture payée avant la session : le Pro s’enregistre depuis ses métadonnées, avec la fin de période', async () => {
    const { srv, cap } = monter();
    await envoyer(srv, evenement(facturePro(), 'invoice.paid'));
    expect(cap.statuts).toEqual([{ abonnementId: 'sub_pro', statut: 'actif', periodeFin: new Date(FIN * 1000), finEchouee: null }]);
    expect(cap.enregistres).toEqual([{ tenantId: T1, abonnementId: 'sub_pro', periodicite: 'an', formule: 'pro', livemode: true, periodeFin: new Date(FIN * 1000) }]);
    expect(cap.invalides).toEqual([T1]);
  });

  it('🔴 un espace supprimé depuis /ops (RC8, 23503) qui paie encore son Pro : 200 et Julien prévenu avec le lien, jamais une boucle de rejeux', async () => {
    for (const [objet, type] of [[sessionPro(), 'checkout.session.completed'], [facturePro(), 'invoice.paid']] as const) {
      const { srv, cap } = monter({ panne: Object.assign(new Error('violation de clé étrangère'), { code: '23503' }) });
      expect((await envoyer(srv, evenement(objet, type))).statusCode, type).toBe(200);
      expect(cap.alertes, type).toEqual([`L'espace supprimé ${T1} paie encore son Pro sub_pro : à résilier chez Stripe. https://dashboard.stripe.com/subscriptions/sub_pro`]);
      expect(cap.invalides, type).toEqual([]);
    }
  });

  it('une autre panne de base à l’enregistrement du Pro remonte toujours (Stripe rejoue)', async () => {
    const { srv, cap } = monter({ panne: Object.assign(new Error('connexion perdue'), { code: '08006' }) });
    expect((await envoyer(srv, evenement(sessionPro(), 'checkout.session.completed'))).statusCode).toBeGreaterThanOrEqual(500);
    expect(cap.alertes).toEqual([]);
  });

  it('un renouvellement payé d’un Pro connu : la période avance, le cache est vidé', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    await envoyer(srv, evenement(facturePro(), 'invoice.paid'));
    expect(cap.enregistres).toEqual([]);
    expect(cap.invalides).toEqual([T1]);
  });

  it('🔴 un échec : en retard avec la fin de la période facturée (un rejeu après paiement se refuse au magasin), Julien prévenu', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    await envoyer(srv, evenement(facturePro(), 'invoice.payment_failed'));
    expect(cap.statuts).toEqual([{ abonnementId: 'sub_pro', statut: 'en_retard', periodeFin: null, finEchouee: new Date(FIN * 1000) }]);
    expect(cap.alertes).toHaveLength(1);
    // Vraie aussi pour une Entreprise ou un Business qui garde un Pro : ils ne reviennent pas en Free, et leurs admins n'ont
    // pas d'e-mail ; Julien lit qu'il y a un Pro superflu à résilier (relecture du lot V12, jaune 4).
    expect(cap.alertes[0]).toMatch(/sauf s'il est en Entreprise ou en Business \(un Pro superflu, à résilier chez Stripe/);
    // Et les admins de l'espace, par e-mail (lot 7), une fois par facture.
    expect(cap.paiementsRefuses).toEqual([{ tenantId: T1, offre: 'pro', factureId: expect.stringMatching(/^in_/) }]);
  });

  it('🔴 la résiliation programmée et la périodicité changée au portail : notées, sans rien finir', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    await envoyer(srv, evenement(abonnementPro({ cancel_at_period_end: true }), 'customer.subscription.updated'));
    await envoyer(srv, evenement(abonnementPro({ cancel_at_period_end: false, items: { data: [{ current_period_end: FIN, price: { recurring: { interval: 'month', interval_count: 1 } } }] } }), 'customer.subscription.updated'));
    expect(cap.modifs).toEqual([
      { abonnementId: 'sub_pro', finPrevueLe: new Date(FIN * 1000), periodicite: 'an' },
      { abonnementId: 'sub_pro', finPrevueLe: null, periodicite: 'mois' },
    ]);
    expect(cap.fins).toEqual([]);
  });

  it('🔴 un événement en retard ne remet pas une fin retirée depuis : la fin RELUE chez Stripe est écrite, pas celle de la charge', async () => {
    // « Résilier » puis « Annuler la résiliation » dans la console, puis le premier événement rejoué en retard (2026-10-26).
    const { srv, cap } = monter({ connus: ['sub_pro'], relu: { statut: 'active', finPrevueLe: null, lignes: [] } });
    expect((await envoyer(srv, evenement(abonnementPro({ cancel_at_period_end: true }), 'customer.subscription.updated'))).statusCode).toBe(200);
    expect(cap.modifs).toEqual([{ abonnementId: 'sub_pro', finPrevueLe: null, periodicite: 'an' }]);
    // Et dans l'autre sens : la charge ne dit aucune fin, Stripe en a une, c'est la sienne qui compte.
    const autre = monter({ connus: ['sub_pro'], relu: { statut: 'active', finPrevueLe: new Date(FIN * 1000), lignes: [] } });
    await envoyer(autre.srv, evenement(abonnementPro(), 'customer.subscription.updated'));
    expect(autre.cap.modifs[0]).toMatchObject({ finPrevueLe: new Date(FIN * 1000) });
  });

  it('🔴 une relecture de la fin en panne passagère : le webhook échoue (Stripe rejouera), rien n’est écrit', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], relu: new Error('stripe : siege impossible (reseau)') });
    expect((await envoyer(srv, evenement(abonnementPro({ cancel_at_period_end: true }), 'customer.subscription.updated'))).statusCode).toBeGreaterThanOrEqual(500);
    expect(cap.modifs).toEqual([]);
  });

  it('🔴 la fin : résiliation ou impayé selon la raison de Stripe, datée de sa fin, le cache vidé, Julien prévenu', async () => {
    const r1 = monter({ connus: ['sub_pro'] });
    await envoyer(r1.srv, evenement(abonnementPro({ ended_at: FIN, cancellation_details: { reason: 'cancellation_requested' } }), 'customer.subscription.deleted'));
    expect(r1.cap.fins).toEqual([{ abonnementId: 'sub_pro', raison: 'resiliation', finiLe: new Date(FIN * 1000) }]);
    expect(r1.cap.invalides).toEqual([T1]);
    expect(r1.cap.alertes).toHaveLength(1);
    const r2 = monter({ connus: ['sub_pro'] });
    await envoyer(r2.srv, evenement(abonnementPro({ ended_at: FIN, cancellation_details: { reason: 'payment_failed' } }), 'customer.subscription.deleted'));
    expect(r2.cap.fins).toEqual([{ abonnementId: 'sub_pro', raison: 'impaye', finiLe: new Date(FIN * 1000) }]);
    const r3 = monter({ connus: ['sub_pro'] });
    await envoyer(r3.srv, evenement(abonnementPro({ cancellation_details: null }), 'customer.subscription.deleted'));
    expect(r3.cap.fins).toEqual([{ abonnementId: 'sub_pro', raison: 'resiliation', finiLe: new Date(NOW) }]);
  });

  it('🔴 la fin du Pro joue la fin de droit de l’option du Crédit WhatsApp de son espace (lot 4a), à chaque rejeu', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    const fin = evenement(abonnementPro({ ended_at: FIN, cancellation_details: { reason: 'cancellation_requested' } }), 'customer.subscription.deleted');
    await envoyer(srv, fin);
    await envoyer(srv, fin);
    // 🔴 La fin du Pro est une fin de droit ordinaire : le mois entamé n'est pas remboursé, aucun e-mail aux admins.
    expect(cap.finsDeDroitOption).toEqual([`${T1}:fin_de_droit`, `${T1}:fin_de_droit`]);
  });

  it('🟡 un rejeu de la fin ne réalerte pas (Stripe rejoue un événement non acquitté)', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    const fin = evenement(abonnementPro({ ended_at: FIN, cancellation_details: { reason: 'cancellation_requested' } }), 'customer.subscription.deleted');
    await envoyer(srv, fin);
    await envoyer(srv, fin);
    expect(cap.fins).toHaveLength(2);
    expect(cap.alertes).toHaveLength(1);
  });

  it('🔴 un abonnement sans notre métadonnée n’est pas le Pro : il va au chemin du numéro, jamais au Pro', async () => {
    const { srv, cap } = monter({ connus: ['sub_autre'] });
    await envoyer(srv, evenement(abonnementPro({ id: 'sub_autre', metadata: {} }), 'customer.subscription.updated'));
    await envoyer(srv, evenement(facturePro({ parent: { subscription_details: { subscription: 'sub_autre', metadata: { produit: 'autre' } } } }), 'invoice.paid'));
    expect([cap.enregistres, cap.modifs, cap.fins, cap.invalides]).toEqual([[], [], [], []]);
  });

  it('un Pro illisible (métadonnées pro mais forme fausse) : 422, Stripe rejoue', async () => {
    const { srv } = monter();
    const r = await envoyer(srv, evenement(sessionPro({ subscription: 42 }), 'checkout.session.completed'));
    expect(r.statusCode).toBe(422);
  });

  it('un doublon (l’espace a déjà un Pro vivant) : rien d’écrit, Julien prévenu pour annuler chez Stripe', async () => {
    const { srv, cap } = monter({ issue: { etat: 'doublon' } });
    await envoyer(srv, evenement(sessionPro(), 'checkout.session.completed'));
    expect(cap.invalides).toEqual([]);
    expect(cap.alertes.join(' ')).toMatch(/double/i);
    // Un doublon n'ouvre aucun passage en Pro : rien n'arrête le numéro seul de l'espace.
    expect(cap.passages).toEqual([]);
  });
});

describe('le numéro inclus dans le Pro (lot 6, B2b)', () => {
  it('🔴 le Pro enregistré déclenche le passage en Pro de son espace, à chaque enregistrement (rejouable, donc rejoué)', async () => {
    const { srv, cap } = monter();
    await envoyer(srv, evenement(sessionPro(), 'checkout.session.completed'));
    await envoyer(srv, evenement(sessionPro(), 'checkout.session.completed'));
    // Une panne au premier passage (5xx, Stripe rejoue) ne doit pas le perdre : le rejeu, non nouveau, le refait.
    // Hors essai, le numéro seul s'arrête dès le passage, comme avant la spec offres v2.
    expect(cap.passages).toEqual([{ tenantId: T1, arreter: true }, { tenantId: T1, arreter: true }]);
  });

  it('🔴 2026-12-17 : la session payée transmet SA facture au passage en Pro (la remise du numéro s’y lit) et termine l’essai sans carte', async () => {
    const { srv, cap } = monter();
    await envoyer(srv, evenement(sessionPro({ invoice: 'in_session' }), 'checkout.session.completed'));
    expect(cap.passages).toEqual([{ tenantId: T1, arreter: true }]);
    expect(cap.facturesDuPassage).toEqual(['in_session']);
    expect(cap.essaisTermines).toEqual([T1]);
    // Le Solo aussi termine l'essai, sans passage en Pro.
    const solo = monter({ formule: 'solo' });
    await envoyer(solo.srv, evenement(sessionPro({ invoice: 'in_solo', metadata: { ...META, formule: 'solo' } }), 'checkout.session.completed'));
    expect(solo.cap.passages).toEqual([]);
    expect(solo.cap.essaisTermines).toEqual([T1]);
  });

  it('🔴 la fin du Pro transmet la raison, la date, le choix de rendre, le client et la carte du Pro', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], rendre: true });
    await envoyer(srv, evenement(abonnementPro({
      ended_at: FIN, currency: 'eur', cancellation_details: { reason: 'cancellation_requested' }, customer: 'cus_P', default_payment_method: 'pm_P',
    }), 'customer.subscription.deleted'));
    expect(cap.finsDuPro).toEqual([{
      tenantId: T1, abonnementPro: 'sub_pro', livemode: true, raison: 'resiliation', finiLe: new Date(FIN * 1000),
      // La fin prévue gardée sur la ligne du Pro (R1 de la relecture) : sans elle, une fin immédiate recréerait le numéro.
      finPrevueLe: null, rendreNumero: true, customerId: 'cus_P', carte: 'pm_P', devise: 'eur',
    }]);
  });

  it('une carte dépliée par Stripe se lit sur son identifiant ; sans carte ni client : null, jamais une valeur inventée', async () => {
    const a = monter({ connus: ['sub_pro'] });
    await envoyer(a.srv, evenement(abonnementPro({ ended_at: FIN, customer: 'cus_P', default_payment_method: { id: 'pm_DEPLIE', object: 'payment_method' } }), 'customer.subscription.deleted'));
    expect(a.cap.finsDuPro[0]).toMatchObject({ customerId: 'cus_P', carte: 'pm_DEPLIE' });
    const b = monter({ connus: ['sub_pro'] });
    await envoyer(b.srv, evenement(abonnementPro({ ended_at: FIN, default_payment_method: null }), 'customer.subscription.deleted'));
    expect(b.cap.finsDuPro[0]).toMatchObject({ customerId: null, carte: null });
  });

  it('la fin d’un Pro inconnu ne déclenche rien', async () => {
    const { srv, cap } = monter();
    await envoyer(srv, evenement(abonnementPro({ ended_at: FIN }), 'customer.subscription.deleted'));
    expect(cap.finsDuPro).toEqual([]);
  });
});

/**
 * L'ESSAI DE 14 JOURS (spec offres v2, livraison 6). Le paiement du Pro marque l'essai (`essai: '14'`) sur la session et
 * sur l'abonnement : chaque événement le porte, quel que soit l'ordre où Stripe les livre. Le Pro est ouvert pendant
 * l'essai ; 🔴 l'abonnement du numéro payé à part ne s'arrête qu'à la PREMIÈRE facture payée non nulle, sinon un essai
 * abandonné ferait perdre son numéro à un client qui le payait.
 */
const META_ESSAI = { ...META, periodicite: 'mois', essai: '14' };
const FIN_ESSAI = 1_791_209_600;

describe('l’essai de 14 jours du Pro', () => {
  it('🔴 la conversion (lot C du Crédit WhatsApp) : une facture de période payée la signale, la facture à 0 € d’un essai ni le prorata d’un siège jamais', async () => {
    // Le moment (la fin de l'essai passée), l'état des cartes et l'occasion unique sont relus par la conversion
    // (tests/credit-whatsapp-conversion.test.ts).
    const essai = { type: 'subscription_details', subscription_details: { subscription: 'sub_pro', metadata: META_ESSAI } };
    const payee = monter({ connus: ['sub_pro'] });
    await envoyer(payee.srv, evenement(facturePro({ amount_paid: 4900, billing_reason: 'subscription_cycle', parent: essai }), 'invoice.paid'));
    expect(payee.cap.conversions).toEqual([T1]);
    const ouverture = monter();
    await envoyer(ouverture.srv, evenement(facturePro({ amount_paid: 0, billing_reason: 'subscription_create', parent: essai }), 'invoice.paid'));
    expect(ouverture.cap.conversions).toEqual([]);
    const prorata = monter({ connus: ['sub_pro'] });
    await envoyer(prorata.srv, evenement(facturePro({
      amount_paid: 900, billing_reason: 'subscription_update', parent: essai,
      lines: { object: 'list', data: [{ id: 'il_1', period: { start: FIN - 1000, end: FIN }, parent: { subscription_item_details: { proration: true } } }] },
    }), 'invoice.paid'));
    expect(prorata.cap.conversions).toEqual([]);
  });

  it('🔴 la session d’un essai (rien à payer) fait le Pro, sans arrêter le numéro payé à part ; Julien est prévenu de l’essai', async () => {
    const { srv, cap } = monter();
    await envoyer(srv, evenement(sessionPro({ payment_status: 'no_payment_required', amount_total: 0, metadata: META_ESSAI }), 'checkout.session.completed'));
    expect(cap.enregistres).toHaveLength(1);
    expect(cap.passages).toEqual([{ tenantId: T1, arreter: false }]);
    expect(cap.alertes).toEqual([expect.stringMatching(/Nouveau Pro en essai/)]);
  });

  it('🔴 la création de l’abonnement en essai enregistre le Pro avec la fin de l’essai, quel que soit l’ordre des événements', async () => {
    const { srv, cap } = monter();
    await envoyer(srv, evenement(abonnementPro({ status: 'trialing', trial_end: FIN_ESSAI, metadata: META_ESSAI }), 'customer.subscription.created'));
    expect(cap.enregistres).toEqual([expect.objectContaining({ tenantId: T1, abonnementId: 'sub_pro', essaiFinLe: new Date(FIN_ESSAI * 1000) })]);
    expect(cap.passages).toEqual([{ tenantId: T1, arreter: false }]);
  });

  it('🟡 la session et la facture à 0 € d’un essai, arrivées avant la création, portent une fin PROVISOIRE : l’essai n’est pas lu payé (jaune 3 du lot A)', async () => {
    // La fin exacte vient de la création de l'abonnement ; la provisoire ne remplit qu'un vide (`enregistrer`, en base).
    const session = monter();
    await envoyer(session.srv, evenement(sessionPro({ payment_status: 'no_payment_required', amount_total: 0, metadata: META_ESSAI }), 'checkout.session.completed'));
    expect(session.cap.enregistres).toEqual([expect.objectContaining({ essaiFinProvisoire: new Date(NOW + 14 * 86_400_000) })]);
    expect(session.cap.enregistres[0]).not.toHaveProperty('essaiFinLe');
    const facture = monter();
    const essai = { type: 'subscription_details', subscription_details: { subscription: 'sub_pro', metadata: META_ESSAI } };
    await envoyer(facture.srv, evenement(facturePro({ amount_paid: 0, billing_reason: 'subscription_create', parent: essai }), 'invoice.paid'));
    expect(facture.cap.enregistres).toEqual([expect.objectContaining({ essaiFinProvisoire: new Date(FIN * 1000) })]);
    // La première facture PAYÉE d'un essai (il est fini) n'en porte aucune.
    const payee = monter();
    await envoyer(payee.srv, evenement(facturePro({ amount_paid: 4900, billing_reason: 'subscription_cycle', parent: essai }), 'invoice.paid'));
    expect(payee.cap.enregistres).toHaveLength(1);
    expect(payee.cap.enregistres[0]).not.toHaveProperty('essaiFinProvisoire');
  });

  it('🔴 seule la création d’un ESSAI fait le Pro : un abonnement incomplet, ou actif avant encaissement (un prélèvement SEPA en cours), attend sa facture payée', async () => {
    const { srv, cap } = monter();
    for (const status of ['incomplete', 'active']) {
      expect((await envoyer(srv, evenement(abonnementPro({ status, metadata: META }), 'customer.subscription.created'))).statusCode, status).toBe(200);
    }
    expect([cap.enregistres, cap.passages]).toEqual([[], []]);
  });

  it('🔴 la facture à 0 € du début de l’essai n’arrête rien ; la première facture payée NON NULLE arrête le numéro seul', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    const essai = { type: 'subscription_details', subscription_details: { subscription: 'sub_pro', metadata: META_ESSAI } };
    await envoyer(srv, evenement(facturePro({ amount_paid: 0, parent: essai }), 'invoice.paid'));
    expect(cap.passages).toEqual([]);
    await envoyer(srv, evenement(facturePro({ id: 'in_pro_2', amount_paid: 4900, parent: essai }), 'invoice.paid'));
    expect(cap.passages).toEqual([{ tenantId: T1, arreter: true }]);
    // Lot 3 : la facture payée part avec le passage, pour y lire la remise de l'essai.
    expect(cap.facturesDuPassage).toEqual(['in_pro_2']);
  });

  it('🔴 la fin de l’essai d’un SOLO (2026-12-17) n’arrête jamais le numéro seul : le Solo n’inclut pas le numéro', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], formule: 'solo' });
    const essai = { type: 'subscription_details', subscription_details: { subscription: 'sub_pro', metadata: { ...META_ESSAI, formule: 'solo' } } };
    await envoyer(srv, evenement(facturePro({ id: 'in_solo_2', amount_paid: 1500, parent: essai }), 'invoice.paid'));
    // Payé : le statut suit, mais aucun passage en Pro, donc l'abonnement du numéro seul continue.
    expect(cap.statuts).toEqual([expect.objectContaining({ abonnementId: 'sub_pro', statut: 'actif' })]);
    expect(cap.passages).toEqual([]);
    expect(cap.facturesDuPassage).toEqual([]);
  });

  it('🔴 la conversion de nos publicités (pixel, lot 2) : un paiement réel seulement, jamais 0 € ni le prorata d’un siège', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    const essai = { type: 'subscription_details', subscription_details: { subscription: 'sub_pro', metadata: META_ESSAI } };
    await envoyer(srv, evenement(facturePro({ amount_paid: 0, parent: essai }), 'invoice.paid'));
    await envoyer(srv, evenement(facturePro({ id: 'in_pro_3', amount_paid: 1200, billing_reason: 'subscription_update', parent: essai }), 'invoice.paid'));
    expect(cap.pros).toEqual([]);
    await envoyer(srv, evenement(facturePro({ id: 'in_pro_2', amount_paid: 4900, parent: essai }), 'invoice.paid'));
    expect(cap.pros).toEqual([{ tenantId: T1, montantCentimes: 4900, devise: 'EUR' }]);
  });

  it('🔴 un code promo à 100 % après l’essai : la facture de CYCLE à 0 € payée arrête aussi le numéro seul ; celle de la création, non', async () => {
    // Le rouge 1 de la relecture de la livraison 6 : sans cela, le Pro gratuit laissait le numéro seul prélevé, en silence.
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    const essai = { type: 'subscription_details', subscription_details: { subscription: 'sub_pro', metadata: META_ESSAI } };
    await envoyer(srv, evenement(facturePro({ amount_paid: 0, billing_reason: 'subscription_create', parent: essai }), 'invoice.paid'));
    expect(cap.passages).toEqual([]);
    await envoyer(srv, evenement(facturePro({ id: 'in_pro_cycle', amount_paid: 0, billing_reason: 'subscription_cycle', parent: essai }), 'invoice.paid'));
    expect(cap.passages).toEqual([{ tenantId: T1, arreter: true }]);
  });

  it('🔴 la mise à jour d’un Pro ACTIF rattrape la conversion (jaune 6 du lot C : un essai écourté au tableau de bord, une fin d’essai non écrite) ; en essai, non', async () => {
    const actif = monter({ connus: ['sub_pro'] });
    await envoyer(actif.srv, evenement(abonnementPro({ status: 'active', trial_end: FIN_ESSAI, metadata: META_ESSAI }), 'customer.subscription.updated'));
    expect(actif.cap.conversions).toEqual([T1]);
    const enEssai = monter({ connus: ['sub_pro'] });
    await envoyer(enEssai.srv, evenement(abonnementPro({ status: 'trialing', trial_end: FIN_ESSAI, metadata: META_ESSAI }), 'customer.subscription.updated'));
    expect(enEssai.cap.conversions).toEqual([]);
  });

  it('la modification de l’abonnement relit la fin de l’essai', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    await envoyer(srv, evenement(abonnementPro({ status: 'trialing', trial_end: FIN_ESSAI, metadata: META_ESSAI }), 'customer.subscription.updated'));
    expect(cap.modifs).toEqual([expect.objectContaining({ abonnementId: 'sub_pro', essaiFinLe: new Date(FIN_ESSAI * 1000) })]);
  });

  it('🔴 un essai écourté (par la console ou au tableau de bord) : l’abonnement actif porte sa fin d’essai, réécrite', async () => {
    // Révision du Crédit WhatsApp (2026-11-04, décision 6) : le webhook n'écrivait la fin d'essai que pendant `trialing` ;
    // un essai écourté restait « en essai » jusqu'à sa date prévue, et l'option refusée.
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    const ecourte = FIN_ESSAI - 5 * 86_400;
    await envoyer(srv, evenement(abonnementPro({ status: 'active', trial_end: ecourte, metadata: META_ESSAI }), 'customer.subscription.updated'));
    expect(cap.modifs).toEqual([expect.objectContaining({ abonnementId: 'sub_pro', essaiFinLe: new Date(ecourte * 1000) })]);
  });

  // Les lignes d'une facture telles que Stripe les écrit depuis la version « basil » : le prorata se lit sur leur parent.
  const ligneAbonnement = (proration: boolean) => ({
    id: `il_${proration ? 'prorata' : 'periode'}`, period: { start: FIN - 2_592_000, end: FIN },
    parent: { type: 'subscription_item_details', subscription_item_details: { invoice_item: null, proration, subscription: 'sub_pro', subscription_item: 'si_pro' } },
  });
  const ligneElement = { id: 'il_element', period: { start: FIN - 2_592_000, end: FIN }, parent: { type: 'invoice_item_details', invoice_item_details: { invoice_item: 'ii_1', proration: true, subscription: 'sub_pro' } } };
  const essaiPro = { type: 'subscription_details', subscription_details: { subscription: 'sub_pro', metadata: META_ESSAI } };
  const factureMiseAJour = (id: string, lignes: unknown[]) =>
    facturePro({ id, amount_paid: 4900, billing_reason: 'subscription_update', parent: essaiPro, lines: { object: 'list', data: lignes } });

  it('🔴 la facture d’un essai écourté (`subscription_update` du plein prix, sans prorata) arrête le numéro seul et compte pour nos publicités', async () => {
    // Le rouge de la relecture du lot A (révision du 2026-11-04) : `trial_end=now` facture la première période en
    // `subscription_update`, que la règle du prorata de siège excluait. Le numéro payé à part restait prélevé, en silence.
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    await envoyer(srv, evenement(factureMiseAJour('in_ecourte', [ligneAbonnement(false)]), 'invoice.paid'));
    expect(cap.passages).toEqual([{ tenantId: T1, arreter: true }]);
    expect(cap.pros).toEqual([{ tenantId: T1, montantCentimes: 4900, devise: 'EUR' }]);
  });

  it('🔴 une `subscription_update` dont une ligne est un prorata, ou dont les lignes ne disent rien, reste exclue des deux', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    // Le prorata d'un siège, sous ses deux formes de parent, seul ou mêlé à une ligne de période.
    await envoyer(srv, evenement(factureMiseAJour('in_siege', [ligneAbonnement(true), ligneAbonnement(true)]), 'invoice.paid'));
    await envoyer(srv, evenement(factureMiseAJour('in_mele', [ligneAbonnement(false), ligneAbonnement(true)]), 'invoice.paid'));
    await envoyer(srv, evenement(factureMiseAJour('in_element', [ligneAbonnement(false), ligneElement]), 'invoice.paid'));
    // Aucune ligne lue : on ne sait pas, donc rien ne s'arrête.
    await envoyer(srv, evenement(factureMiseAJour('in_vide', []), 'invoice.paid'));
    expect([cap.passages, cap.pros]).toEqual([[], []]);
  });

  it('hors essai, une facture payée d’un Pro connu n’arrête rien de plus : le numéro seul l’a été au passage', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    await envoyer(srv, evenement(facturePro({ amount_paid: 4900 }), 'invoice.paid'));
    expect(cap.passages).toEqual([]);
  });

  it('🔴 la création d’un abonnement du NUMÉRO (sans notre marque Pro) ne touche ni au Pro ni au numéro', async () => {
    const { srv, cap } = monter();
    const numero = { id: 'sub_num', object: 'subscription', status: 'active', metadata: { tenant_id: T1, produit: 'numero' } };
    expect((await envoyer(srv, evenement(numero, 'customer.subscription.created'))).statusCode).toBe(200);
    expect([cap.enregistres, cap.passages]).toEqual([[], []]);
  });
});

describe('les sièges payants (spec offres v2, livraison 7)', () => {
  it('🔴 une modification de l’abonnement relit les sièges CHEZ STRIPE, jamais dans la charge de l’événement', async () => {
    // La charge porte 5 sièges : un événement plus ancien, livré en retard. Stripe dit 2, c'est 2 qui est noté.
    const { srv, cap } = monter({ connus: ['sub_pro'], sieges: 2 });
    const charge = abonnementPro({ items: { data: [{ current_period_end: FIN, quantity: 5, price: { id: 'price_siege_an', recurring: { interval: 'year', interval_count: 1 } } }] } });
    expect((await envoyer(srv, evenement(charge, 'customer.subscription.updated'))).statusCode).toBe(200);
    expect(cap.relus).toEqual(['sub_pro']);
    expect(cap.modifs).toEqual([expect.objectContaining({ abonnementId: 'sub_pro', sieges: 2 })]);
    expect(cap.invalides).toEqual([T1]);
  });

  it('Stripe pas câblé pour les sièges : la modification garde ceux déjà notés (aucune clé `sieges`)', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], sieges: null });
    await envoyer(srv, evenement(abonnementPro(), 'customer.subscription.updated'));
    expect(cap.modifs[0]).not.toHaveProperty('sieges');
  });

  it('Stripe ne répond pas à la relecture : le webhook échoue, Stripe rejouera ; rien n’est écrit', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], sieges: new Error('stripe : siege impossible (reseau)') });
    expect((await envoyer(srv, evenement(abonnementPro(), 'customer.subscription.updated'))).statusCode).toBeGreaterThanOrEqual(500);
    expect(cap.modifs).toEqual([]);
  });

  it('🔴 les packs de contacts (2026-11-24) aussi : relus CHEZ STRIPE ; pas en vente, ceux notés restent ; Stripe en panne, rien n’est écrit', async () => {
    const lus = monter({ connus: ['sub_pro'], sieges: 1, packs: 3 });
    expect((await envoyer(lus.srv, evenement(abonnementPro(), 'customer.subscription.updated'))).statusCode).toBe(200);
    expect(lus.cap.modifs).toEqual([expect.objectContaining({ abonnementId: 'sub_pro', sieges: 1, packsContacts: 3 })]);
    const absents = monter({ connus: ['sub_pro'], packs: null });
    await envoyer(absents.srv, evenement(abonnementPro(), 'customer.subscription.updated'));
    expect(absents.cap.modifs[0]).not.toHaveProperty('packsContacts');
    const panne = monter({ connus: ['sub_pro'], packs: new Error('stripe : packs impossibles (reseau)') });
    expect((await envoyer(panne.srv, evenement(abonnementPro(), 'customer.subscription.updated'))).statusCode).toBeGreaterThanOrEqual(500);
    expect(panne.cap.modifs).toEqual([]);
  });

  it('🔴 le prorata PAYÉ d’un siège sur un abonnement marqué essai n’arrête jamais le numéro payé à part, même non nul', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    const essai = { type: 'subscription_details', subscription_details: { subscription: 'sub_pro', metadata: { ...META, essai: '14' } } };
    await envoyer(srv, evenement(facturePro({ amount_paid: 1500, billing_reason: 'subscription_update', parent: essai }), 'invoice.paid'));
    expect(cap.passages).toEqual([]);
  });

  it('🔴 un prorata de siège impayé ne met PAS le Pro en retard, et ne prévient personne : le siège n’a juste pas été ajouté', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    expect((await envoyer(srv, evenement(facturePro({ billing_reason: 'subscription_update' }), 'invoice.payment_failed'))).statusCode).toBe(200);
    expect([cap.statuts, cap.paiementsRefuses, cap.alertes]).toEqual([[], [], []]);
    // Un renouvellement refusé, lui, le met toujours en retard.
    await envoyer(srv, evenement(facturePro({ id: 'in_cycle', billing_reason: 'subscription_cycle' }), 'invoice.payment_failed'));
    expect(cap.statuts).toEqual([expect.objectContaining({ statut: 'en_retard' })]);
  });
});

/**
 * LE SOLO (spec du 2026-12-16) : il n'inclut PAS le numéro fourni. Son passage n'arrête jamais l'abonnement du numéro payé
 * à part (le couper le laisserait sans personne pour le payer), et sa fin n'a rien à recréer ni à porter.
 */
describe('le webhook Stripe et le Solo', () => {
  const META_SOLO = { tenant_id: T1, produit: 'pro', periodicite: 'mois', formule: 'solo' };

  it('🔴 la session payée d’un Solo : enregistré en Solo, Julien prévenu d’un « Nouveau Solo », AUCUN passage en Pro', async () => {
    const { srv, cap } = monter();
    await envoyer(srv, evenement(sessionPro({ metadata: META_SOLO }), 'checkout.session.completed'));
    expect(cap.enregistres).toEqual([{ tenantId: T1, abonnementId: 'sub_pro', periodicite: 'mois', formule: 'solo', livemode: true, periodeFin: null }]);
    expect(cap.alertes).toEqual([`Nouveau Solo : espace ${T1} (sub_pro, mensuel).`]);
    expect(cap.passages).toEqual([]);
  });

  it('🔴 la facture d’un Solo arrivée avant sa session : Solo aussi, et aucun passage en Pro', async () => {
    const { srv, cap } = monter();
    await envoyer(srv, evenement(facturePro({
      parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_pro', metadata: META_SOLO } },
      amount_paid: 1800, billing_reason: 'subscription_create',
    }), 'invoice.paid'));
    expect(cap.enregistres.map((e) => e.formule)).toEqual(['solo']);
    expect(cap.passages).toEqual([]);
  });

  it('🔴 la fin d’un Solo : l’espace revient en Free, sans rien recréer pour le numéro', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], formule: 'solo' });
    await envoyer(srv, evenement(abonnementPro({ metadata: META_SOLO, ended_at: FIN, cancellation_details: { reason: 'cancellation_requested' } }), 'customer.subscription.deleted'));
    expect(cap.finsDuPro).toEqual([]);
    expect(cap.alertes).toEqual([`Solo terminé (résiliation) : espace ${T1} (sub_pro). L'espace revient en Free.`]);
  });

  it('🔴 une formule inconnue dans la marque : illisible, jamais un Solo lu comme un Pro', async () => {
    const { srv, cap } = monter();
    const r = await envoyer(srv, evenement(sessionPro({ metadata: { ...META_SOLO, formule: 'starter' } }), 'checkout.session.completed'));
    expect(r.statusCode).toBe(422);
    expect(cap.enregistres).toEqual([]);
  });
});

/**
 * LA MONTÉE ET LA DESCENTE (lot 1b du Solo, décision de Julien du 2026-12-16). Monter change le PRIX du même abonnement : la
 * formule se lit sur le prix, et le passage en Pro (le numéro fourni inclus) ne part qu'au changement réel. Descendre résilie
 * le Pro : à sa fin, et seulement pour une résiliation, le Solo est demandé sur sa carte.
 */
describe('le webhook Stripe, la montée et la descente du Solo', () => {
  const META_SOLO_VIVANT = { tenant_id: T1, produit: 'pro', periodicite: 'mois', formule: 'solo' };
  const avecPrix = (prix: string, status = 'active') => abonnementPro({ status, items: { data: [{ current_period_end: FIN, price: { id: prix, recurring: { interval: 'month', interval_count: 1 } } }] } });

  it('🔴 un Solo dont le prix passe au Pro : la formule notée Pro, et le passage en Pro arrête le numéro seul', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], formule: 'solo' });
    await envoyer(srv, evenement(avecPrix('price_pro_mois'), 'customer.subscription.updated'));
    expect(cap.modifs.at(-1)).toMatchObject({ formule: 'pro' });
    expect(cap.passages).toEqual([{ tenantId: T1, arreter: true }]);
    expect(cap.alertes).toEqual([`Solo passé en Pro : espace ${T1} (sub_pro).`]);
  });

  it('🔴 le prix du Pro sur un abonnement impayé (la page de Stripe l’a posé, la facture attend) : le Pro ne s’ouvre pas ; payée, il s’ouvre', async () => {
    // Ses métadonnées disent encore `solo`, le portail de Stripe ne les réécrit pas : c'est le prix qui fait foi.
    const payeurSolo = (status: string) => ({ ...avecPrix('price_pro_mois', status), metadata: META_SOLO_VIVANT });
    for (const status of ['past_due', 'incomplete', 'unpaid']) {
      const { srv, cap } = monter({ connus: ['sub_pro'], formule: 'solo' });
      await envoyer(srv, evenement(payeurSolo(status), 'customer.subscription.updated'));
      expect(cap.modifs.at(-1)?.formule, status).toBeUndefined();
      expect([cap.passages, cap.alertes], status).toEqual([[], []]);
      await envoyer(srv, evenement(payeurSolo('active'), 'customer.subscription.updated'));
      expect(cap.modifs.at(-1), status).toMatchObject({ formule: 'pro' });
      expect(cap.passages, status).toEqual([{ tenantId: T1, arreter: true }]);
    }
  });

  it('🔴 le statut et le prix qui ouvrent le Pro sont ceux de MAINTENANT : un « active » émis juste avant l’échec de la carte ne l’ouvre pas', async () => {
    const charge = (status = 'active') => evenement({ ...avecPrix('price_pro_mois', status), metadata: META_SOLO_VIVANT }, 'customer.subscription.updated');
    const etat = (statut: string, prix = 'price_pro_mois'): AbonnementRelu => ({ statut, finPrevueLe: null, lignes: [{ prix }] });
    // La carte a échoué depuis ; ou Stripe a déjà remis le prix du Solo ; ou il rejoue un vieil avis d'impayé sur ce Solo remis.
    for (const [relu, status] of [[etat('past_due'), 'active'], [etat('active', 'price_solo_mois'), 'active'], [etat('active', 'price_solo_mois'), 'past_due']] as const) {
      const { srv, cap } = monter({ connus: ['sub_pro'], formule: 'solo', relu });
      await envoyer(srv, charge(status));
      expect(cap.modifs.at(-1)?.formule, JSON.stringify(relu)).toBeUndefined();
      expect([cap.passages, cap.alertes]).toEqual([[], []]);
    }
    // Payé : ouvert, même par un avis d'impayé rejoué en retard.
    for (const status of ['active', 'past_due']) {
      const { srv, cap } = monter({ connus: ['sub_pro'], formule: 'solo', relu: etat('active') });
      await envoyer(srv, charge(status));
      expect(cap.modifs.at(-1), status).toMatchObject({ formule: 'pro' });
      expect(cap.passages, status).toEqual([{ tenantId: T1, arreter: true }]);
    }
  });

  it('🔴 un Pro monté par la page de Stripe garde la marque `solo` : ses factures suivantes ne le font pas redescendre', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], formule: 'pro' });
    const details = { type: 'subscription_details', subscription_details: { subscription: 'sub_pro', metadata: META_SOLO_VIVANT } };
    await envoyer(srv, evenement(facturePro({ parent: details, billing_reason: 'subscription_cycle' }), 'invoice.paid'));
    await envoyer(srv, evenement({ ...avecPrix('price_pro_mois'), metadata: META_SOLO_VIVANT }, 'customer.subscription.updated'));
    expect(cap.enregistres.concat(cap.modifs as never[]).filter((x) => x.formule === 'solo')).toEqual([]);
    expect(cap.finsDuPro).toEqual([]);
  });

  it('🔴 un Pro dont le prix reste le Pro (rejeu, renouvellement) : aucun passage de plus', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], formule: 'pro' });
    await envoyer(srv, evenement(avecPrix('price_pro_mois'), 'customer.subscription.updated'));
    expect(cap.passages).toEqual([]);
  });

  it('un prix inconnu (un siège, un prix retiré) ne change pas la formule', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], formule: 'solo' });
    await envoyer(srv, evenement(avecPrix('price_inconnu'), 'customer.subscription.updated'));
    expect(cap.modifs.at(-1)?.formule).toBeUndefined();
    expect(cap.passages).toEqual([]);
  });

  it('🔴 la fin d’un Pro descendu, par résiliation : le Solo est demandé sur sa carte, après le numéro', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], descente: true, finPrevue: new Date(FIN * 1000) });
    await envoyer(srv, evenement(abonnementPro({
      ended_at: FIN, currency: 'eur', cancellation_details: { reason: 'cancellation_requested' }, customer: 'cus_A', default_payment_method: 'pm_A',
    }), 'customer.subscription.deleted'));
    expect(cap.finsDuPro).toHaveLength(1);
    expect(cap.soloApresDescente).toEqual([{ tenantId: T1, abonnementPro: 'sub_pro', livemode: true, periodicite: 'mois', customerId: 'cus_A', carte: 'pm_A', devise: 'eur' }]);
  });

  it('🔴 la fin d’un Pro descendu pour IMPAYÉ : aucun Solo (la carte vient d’être refusée)', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], descente: true, finPrevue: new Date(FIN * 1000) });
    await envoyer(srv, evenement(abonnementPro({ ended_at: FIN, cancellation_details: { reason: 'payment_failed' } }), 'customer.subscription.deleted'));
    expect(cap.soloApresDescente).toEqual([]);
  });

  it('🔴 un Pro marqué mais arrêté TOUT DE SUITE (bien avant sa fin prévue) : aucun Solo, ce n’est pas une descente annoncée', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], descente: true, finPrevue: new Date((FIN + 30 * 86_400) * 1000) });
    await envoyer(srv, evenement(abonnementPro({ ended_at: FIN, cancellation_details: { reason: 'cancellation_requested' } }), 'customer.subscription.deleted'));
    expect(cap.soloApresDescente).toEqual([]);
  });

  it('🔴 le passage en Pro de la montée échoue : rien n’est écrit, le rejeu le refera (rouge 3 de la relecture)', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], formule: 'solo', pannePassage: new Error('panne') });
    const r = await envoyer(srv, evenement(avecPrix('price_pro_mois'), 'customer.subscription.updated'));
    expect(r.statusCode).toBe(500);
    expect(cap.modifs).toEqual([]);
  });

  it('🔴 un événement ancien au prix du Solo sur un Pro monté : la formule n’est pas transmise, rien ne redescend', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], formule: 'pro' });
    await envoyer(srv, evenement(avecPrix('price_solo_mois'), 'customer.subscription.updated'));
    expect(cap.modifs.at(-1)?.formule).toBeUndefined();
    expect(cap.passages).toEqual([]);
  });

  it('🔴 la devise de l’abonnement confirmé devient celle de l’espace ; un doublon ou une devise inconnue n’y touche pas (0392)', async () => {
    const { srv, cap } = monter();
    await envoyer(srv, evenement(sessionPro({ currency: 'try' }), 'checkout.session.completed'));
    expect(cap.devises).toEqual([[T1, 'try']]);
    // Une facture la dit aussi : la session ouverte peut arriver après elle, ou jamais.
    const facture = monter();
    await envoyer(facture.srv, evenement(facturePro({ currency: 'brl' }), 'invoice.paid'));
    expect(facture.cap.devises).toEqual([[T1, 'brl']]);
    const doublon = monter({ issue: { etat: 'doublon' } });
    await envoyer(doublon.srv, evenement(sessionPro({ currency: 'try' }), 'checkout.session.completed'));
    const inconnue = monter();
    expect((await envoyer(inconnue.srv, evenement(sessionPro({ currency: 'chf' }), 'checkout.session.completed'))).statusCode).toBe(200);
    expect(inconnue.cap.enregistres).toHaveLength(1);
    expect([...doublon.cap.devises, ...inconnue.cap.devises]).toEqual([]);
  });

  it('🔴 une panne sur la devise rejoue l’événement, et le nouveau Pro est déjà annoncé : au rejeu il n’est plus neuf', async () => {
    const { srv, cap } = monter({ panneDevise: true });
    expect((await envoyer(srv, evenement(sessionPro(), 'checkout.session.completed'))).statusCode).toBeGreaterThanOrEqual(500);
    expect(cap.alertes.join(' ')).toContain('Nouveau Pro');
  });

  it('🔴 la fin d’un Pro en livres : le numéro recréé et le Solo de la descente reçoivent sa devise', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'], descente: true, finPrevue: new Date(FIN * 1000) });
    await envoyer(srv, evenement(abonnementPro({ currency: 'gbp', ended_at: FIN, cancellation_details: { reason: 'cancellation_requested' } }), 'customer.subscription.deleted'));
    expect(cap.finsDuPro).toMatchObject([{ devise: 'gbp' }]);
    expect(cap.soloApresDescente).toMatchObject([{ devise: 'gbp' }]);
    // La fin d'un abonnement ne change pas la devise de l'espace.
    expect(cap.devises).toEqual([]);
  });

  it('la fin d’un Pro sans descente : aucun Solo', async () => {
    const { srv, cap } = monter({ connus: ['sub_pro'] });
    await envoyer(srv, evenement(abonnementPro({ ended_at: FIN, cancellation_details: { reason: 'cancellation_requested' } }), 'customer.subscription.deleted'));
    expect(cap.soloApresDescente).toEqual([]);
  });
});
