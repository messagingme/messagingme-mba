import { describe, it, expect } from 'vitest';
import { creerGardeCreditWhatsapp, FRANCHISE_SERVICE_PAR_NUMERO, type DepsGardeCredit } from '../src/credit-whatsapp/garde';
import { CreditWhatsappRefus, MESSAGE_GRILLE_ABSENTE } from '../src/credit-whatsapp/refus';
import type { CategorieMeta, GrilleMeta } from '../src/credit-whatsapp/grille';
import type { LigneCredit } from '../src/credit-whatsapp/lignes.pg';
import type { BudgetMeta } from '../src/budget-meta/budget';
import type { IssueReservationBudget, ReservationBudget } from '../src/budget-meta/budget.pg';

/**
 * LE RÉGIME BUDGET DE LA GARDE (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md, lot 2) : un numéro qui
 * n'est pas sur la ligne de crédit, dans un espace qui a un budget mensuel, réserve chaque message au prix de la grille de
 * Meta SANS commission, et rien de facturé ne part au-delà. Plus la fenêtre gratuite des utilitaires, dans les deux
 * régimes.
 */
const GRILLE: GrilleMeta = {
  id: 'g', enVigueurLe: '2026-10-01',
  tarifs: [
    { marche: 'DE', categorie: 'marketing', palier: 0, prixMicroEur: 113_100 },
    { marche: 'DE', categorie: 'utility', palier: 0, prixMicroEur: 45_600 },
    { marche: 'DE', categorie: 'service', palier: 0, prixMicroEur: 20_000 },
    { marche: 'FR', categorie: 'utility', palier: 0, prixMicroEur: 24_800 },
    { marche: 'FR', categorie: 'service', palier: 0, prixMicroEur: 24_800 },
    { marche: 'other', categorie: 'marketing', palier: 0, prixMicroEur: 55_800 },
    { marche: 'other', categorie: 'service', palier: 0, prixMicroEur: 7_100 },
  ],
};
const MAINTENANT = new Date('2026-12-15T12:00:00Z');
const ALLEMAND = '+4915112345678';
const LIGNE: LigneCredit = { id: 'l1', tenantId: 't1', phoneNumberId: 'pn1', wabaId: 'w1', origine: 'ops', depuis: '2026-10-30T00:00:00Z', arreteeLe: null, retireeLe: null };

/** Un magasin du budget en mémoire, aux mêmes règles que `PgBudgetMetaStore.reserver` (montant nul toujours permis). */
function budgetEnMemoire(montant: number | null, consomme = 0) {
  const etat = { budget: montant === null ? null : { montant, consomme, mois: '2026-12' }, reservations: new Map<string, ReservationBudget & { wamid: string | null; rendue: boolean }>(), services: 0 };
  let n = 0;
  const budget: DepsGardeCredit['budget'] = {
    lire: async (tenantId): Promise<BudgetMeta | null> => (etat.budget === null ? null : {
      tenantId, montantMicroEur: etat.budget.montant, poseLe: new Date('2026-12-01T00:00:00Z'), mois: etat.budget.mois, consommeMicroEur: etat.budget.consomme,
    }),
    reserver: async (r): Promise<IssueReservationBudget> => {
      const b = etat.budget;
      if (b === null) return { ok: false, sansBudget: true };
      const vu = b.mois >= r.mois ? b.consomme : 0;
      if (r.montantMicroEur !== 0 && b.montant - vu - r.montantMicroEur < 0) return { ok: false, restantMicroEur: b.montant - vu };
      b.consomme = vu + r.montantMicroEur;
      const id = `r${++n}`;
      etat.reservations.set(id, { ...r, wamid: null, rendue: false });
      return { ok: true, reservationId: id, avantMicroEur: vu, apresMicroEur: b.consomme, montantBudgetMicroEur: b.montant };
    },
    rattacher: async (id, wamid) => { const r = etat.reservations.get(id); if (r && r.wamid === null) r.wamid = wamid; },
    rendre: async (id) => {
      const r = etat.reservations.get(id);
      if (r && !r.rendue && etat.budget) { r.rendue = true; etat.budget.consomme -= r.montantMicroEur; }
    },
    serviceDuMois: async (_pn, _mois, plafond) => Math.min(etat.services, plafond),
  };
  return { etat, budget };
}

interface Options {
  ligne?: LigneCredit | null;
  budget?: number | null;
  consomme?: number;
  solde?: number;
  openBar?: boolean;
  categorie?: CategorieMeta | null;
  dernierEntrant?: Date | null;
  services?: number;
  grille?: GrilleMeta | null;
}

function garde(o: Options = {}) {
  const b = budgetEnMemoire(o.budget === undefined ? 5_000_000 : o.budget, o.consomme ?? 0);
  b.etat.services = o.services ?? 0;
  const solde = { valeur: o.solde ?? 0 };
  const provisions: number[] = [];
  const lectures = { grille: 0, fenetre: 0 };
  const alertes: string[] = [];
  const argumentsAlertes: Array<[string, string, string, number]> = [];
  const g = creerGardeCreditWhatsapp({
    lignes: { ligneDuNumero: async () => (o.ligne === undefined ? null : o.ligne) },
    places: { couvre: async () => true },
    grille: async () => { lectures.grille += 1; return o.grille === undefined ? GRILLE : o.grille; },
    // La commission de l'offre n'entre JAMAIS dans le régime budget : elle vaut 20 ici pour le prouver.
    conditions: async () => ({ openBar: o.openBar ?? false, commissionPct: 20 }),
    categorieDuModele: async () => (o.categorie === undefined ? 'marketing' : o.categorie),
    credit: {
      provisionner: async (p) => {
        if (solde.valeur <= 0 || solde.valeur - p.montantMicroEur < 0) return { ok: false, soldeMicroEur: solde.valeur };
        solde.valeur -= p.montantMicroEur;
        provisions.push(p.montantMicroEur);
        return { ok: true, provisionId: `p${provisions.length}`, soldeApresMicroEur: solde.valeur };
      },
      rattacher: async () => {},
      rendre: async () => {},
      serviceDuMois: async (_pn, _mois, plafond) => Math.min(o.services ?? 0, plafond),
      solde: async () => solde.valeur,
    },
    alertes: { surDebit: async () => {}, surEpuise: async (t) => { alertes.push(`epuise:${t}`); } },
    budget: b.budget,
    dernierEntrant: async () => { lectures.fenetre += 1; return o.dernierEntrant ?? null; },
    alertesBudget: {
      surSeuil: async (t, mois, montant) => { alertes.push(`seuil:${t}`); argumentsAlertes.push(['seuil', t, mois, montant]); },
      surAtteint: async (t, mois, montant) => { alertes.push(`atteint:${t}`); argumentsAlertes.push(['atteint', t, mois, montant]); },
    },
    maintenant: () => MAINTENANT,
  });
  return { g, b, provisions, lectures, alertes, argumentsAlertes };
}

const modele = (destinataire = ALLEMAND) => ({
  tenantId: 't1', phoneNumberId: 'pn1', destinataire, nature: { type: 'modele' as const, name: 'rappel', language: 'de' },
});
const ilYa = (ms: number) => new Date(MAINTENANT.getTime() - ms);
const H = 3_600_000;
const MIN = 60_000;

describe('le régime budget de la garde', () => {
  it('un numéro à carte sans budget ne réserve rien et ne lit pas la grille (comportement d’avant)', async () => {
    const x = garde({ budget: null });
    expect(await x.g.avant(modele())).toEqual({ provisionId: null });
    expect(x.lectures.grille).toBe(0);
  });

  it('avec un budget qui couvre, un marketing allemand est réservé au tarif DE de la grille, SANS la commission de l’offre', async () => {
    const x = garde();
    const { provisionId } = await x.g.avant(modele());
    expect(provisionId).toMatch(/^b:/);
    expect([...x.b.etat.reservations.values()][0]).toMatchObject({ pays: 'DE', categorie: 'marketing', montantMicroEur: 113_100, mois: '2026-12' });
  });

  it('un budget insuffisant refuse : motif budget, code whatsapp_budget_reached, statut 402, rien de réservé, alerte', async () => {
    const x = garde({ budget: 100_000 });
    const err = await x.g.avant(modele()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CreditWhatsappRefus);
    expect(err).toMatchObject({ motif: 'budget', code: 'whatsapp_budget_reached', statusCode: 402, prixMicroEur: 113_100 });
    expect((err as Error).message).toContain('Budget mensuel des messages WhatsApp atteint');
    expect(x.b.etat.reservations.size).toBe(0);
    await Promise.resolve();
    expect(x.alertes).toContain('atteint:t1');
  });

  it('un utilitaire à un contact entré il y a 23 h 49 passe à 0, budget atteint ; à 23 h 51 il est refusé', async () => {
    const ouvert = garde({ budget: 100_000, consomme: 100_000, categorie: 'utility', dernierEntrant: ilYa(23 * H + 49 * MIN) });
    expect((await ouvert.g.avant(modele())).provisionId).toMatch(/^b:/);
    expect([...ouvert.b.etat.reservations.values()][0]!.montantMicroEur).toBe(0);
    const ferme = garde({ budget: 100_000, consomme: 100_000, categorie: 'utility', dernierEntrant: ilYa(23 * H + 51 * MIN) });
    await expect(ferme.g.avant(modele())).rejects.toMatchObject({ motif: 'budget' });
  });

  it('la fenêtre n’est lue que pour un utilitaire', async () => {
    const x = garde({ categorie: 'marketing', dernierEntrant: ilYa(H) });
    await x.g.avant(modele());
    expect(x.lectures.fenetre).toBe(0);
    expect([...x.b.etat.reservations.values()][0]!.montantMicroEur).toBe(113_100);
  });

  it('une catégorie illisible est réservée au plus cher des modèles, enregistrée en marketing', async () => {
    const x = garde({ categorie: null });
    await x.g.avant(modele());
    expect([...x.b.etat.reservations.values()][0]).toMatchObject({ categorie: 'marketing', montantMicroEur: 113_100 });
  });

  it('une réponse libre dans la franchise de service vaut 0 ; au-delà, le tarif de service du pays', async () => {
    const libre = { tenantId: 't1', phoneNumberId: 'pn1', destinataire: ALLEMAND, nature: { type: 'libre' as const } };
    const dans = garde({ budget: 1, consomme: 1 });
    expect((await dans.g.avant(libre)).provisionId).toMatch(/^b:/);
    const au = garde({ services: FRANCHISE_SERVICE_PAR_NUMERO });
    await au.g.avant(libre);
    expect([...au.b.etat.reservations.values()][0]).toMatchObject({ categorie: 'service', montantMicroEur: 20_000 });
  });

  it('🔴 une Entreprise à carte (illimitée sur la ligne) est plafonnée par son budget', async () => {
    const x = garde({ openBar: true, budget: 100_000 });
    await expect(x.g.avant(modele())).rejects.toMatchObject({ motif: 'budget' });
  });

  it('budget atteint : bloque rend faux et refusAvantEffets rend null (les réponses gratuites restent possibles)', async () => {
    const x = garde({ budget: 100_000, consomme: 100_000 });
    expect(await x.g.bloque('t1', 'pn1')).toBe(false);
    expect(await x.g.refusAvantEffets('t1', 'pn1')).toBeNull();
  });

  it('refusPourMessage refuse quand le restant du mois ne couvre pas le premier message', async () => {
    const x = garde({ budget: 200_000, consomme: 100_000 });
    expect(await x.g.refusPourMessage('t1', 'pn1', ALLEMAND, 'marketing')).toMatchObject({ motif: 'budget', manqueMicroEur: 13_100 });
    expect(await x.g.refusPourMessage('t1', 'pn1', ALLEMAND, 'utility')).toBeNull();
    expect(await garde({ budget: null }).g.refusPourMessage('t1', 'pn1', ALLEMAND, 'marketing')).toBeNull();
  });

  it('un budget retiré entre la lecture et la réservation laisse partir, sans réservation', async () => {
    const x = garde();
    x.b.budget.reserver = async () => ({ ok: false, sansBudget: true });
    expect(await x.g.avant(modele())).toEqual({ provisionId: null });
  });

  it('le jeton b: se rattache à son wamid, et se rend sur un refus net de Meta', async () => {
    const x = garde();
    const { provisionId } = await x.g.avant(modele());
    await x.g.apres(provisionId!, 'wamid.1');
    expect([...x.b.etat.reservations.values()][0]!.wamid).toBe('wamid.1');
    const y = garde();
    const second = await y.g.avant(modele());
    await y.g.surEchec(second.provisionId!, true);
    expect(y.b.etat.budget!.consomme).toBe(0);
  });

  it('passer 80 % du budget envoie l’alerte du seuil, une réservation sous le seuil non', async () => {
    const x = garde({ budget: 1_000_000, consomme: 700_000 });
    await x.g.avant(modele());
    await Promise.resolve();
    expect(x.alertes).toEqual(['seuil:t1']);
    const y = garde({ budget: 1_000_000, consomme: 0 });
    await y.g.avant(modele());
    await Promise.resolve();
    expect(y.alertes).toEqual([]);
  });
});

describe('la fenêtre gratuite sur la ligne de crédit', () => {
  it('🔴 à solde nul, un utilitaire à un contact dont la fenêtre est ouverte passe, sans provision', async () => {
    const x = garde({ ligne: LIGNE, solde: 0, categorie: 'utility', dernierEntrant: ilYa(2 * H) });
    expect(await x.g.avant(modele('+33612345678'))).toEqual({ provisionId: null });
    expect(x.provisions).toEqual([]);
  });

  it('🔴 à solde nul, une réponse dans la franchise de service reste refusée (décision du 2026-10-30)', async () => {
    const x = garde({ ligne: LIGNE, solde: 0, dernierEntrant: ilYa(2 * H) });
    const libre = { tenantId: 't1', phoneNumberId: 'pn1', destinataire: '+33612345678', nature: { type: 'libre' as const } };
    await expect(x.g.avant(libre)).rejects.toMatchObject({ motif: 'solde' });
  });

  it('fenêtre fermée, l’utilitaire de la ligne est provisionné comme avant, commission comprise', async () => {
    const x = garde({ ligne: LIGNE, solde: 1_000_000, categorie: 'utility', dernierEntrant: null });
    await x.g.avant(modele('+33612345678'));
    expect(x.provisions).toEqual([29_760]);
  });
});

describe('relecture du lot 2 du budget', () => {
  it('les alertes reçoivent le mois de Paris et le montant du budget (l’occasion qui réarme l’alerte)', async () => {
    const seuil = garde({ budget: 1_000_000, consomme: 700_000 });
    await seuil.g.avant(modele());
    await Promise.resolve();
    expect(seuil.argumentsAlertes).toEqual([['seuil', 't1', '2026-12', 1_000_000]]);
    const atteint = garde({ budget: 100_000 });
    await atteint.g.avant(modele()).catch(() => undefined);
    await Promise.resolve();
    expect(atteint.argumentsAlertes).toEqual([['atteint', 't1', '2026-12', 100_000]]);
  });

  it('🔴 sans grille de tarifs, un message facturé est refusé (grille_absente), un message gratuit part', async () => {
    const facture = garde({ grille: null });
    const err = await facture.g.avant(modele()).catch((e: unknown) => e);
    expect(err).toMatchObject({ motif: 'budget', detail: 'grille_absente', message: MESSAGE_GRILLE_ABSENTE });
    const gratuit = garde({ grille: null, categorie: 'utility', dernierEntrant: ilYa(H) });
    expect((await gratuit.g.avant(modele())).provisionId).toMatch(/^b:/);
    expect([...gratuit.b.etat.reservations.values()][0]!.montantMicroEur).toBe(0);
  });

  it('sur la ligne à solde nul, refusPourMessage laisse passer un utilitaire en fenêtre ouverte', async () => {
    const x = garde({ ligne: LIGNE, solde: 0, dernierEntrant: ilYa(H) });
    expect(await x.g.refusPourMessage('t1', 'pn1', '+33612345678', 'utility')).toBeNull();
    expect(await x.g.refusPourMessage('t1', 'pn1', '+33612345678', 'marketing')).toMatchObject({ motif: 'solde' });
  });

  it('🔴 sur la ligne à solde nul, refusAvantEffets refuse toujours (décision : elle juge le numéro, pas un message)', async () => {
    const x = garde({ ligne: LIGNE, solde: 0, dernierEntrant: ilYa(H) });
    expect(await x.g.refusAvantEffets('t1', 'pn1')).toMatchObject({ motif: 'solde' });
    expect(await x.g.bloque('t1', 'pn1')).toBe(true);
  });
});
