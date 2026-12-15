import { describe, it, expect } from 'vitest';
import { creerAjustementCredit, type DepsAjustementCredit } from '../src/credit-whatsapp/ajustement';
import type { CategorieMeta, GrilleMeta } from '../src/credit-whatsapp/grille';
import type { ReservationLue } from '../src/budget-meta/budget.pg';
import type { TarifMeta } from '../src/webhooks/tarif-meta';
import type { LigneCredit } from '../src/credit-whatsapp/lignes.pg';

/**
 * L'AJUSTEMENT À L'ACCUSÉ DANS LE RÉGIME BUDGET (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md, lot 2) :
 * ce que Meta dit d'un message d'un numéro payé par carte corrige sa réservation sur le budget du mois, comme pour la ligne
 * de crédit, mais SANS commission.
 */
const GRILLE: GrilleMeta = {
  id: 'g', enVigueurLe: '2026-10-01',
  tarifs: [
    { marche: 'DE', categorie: 'marketing', palier: 0, prixMicroEur: 113_100 },
    { marche: 'DE', categorie: 'utility', palier: 0, prixMicroEur: 45_600 },
    { marche: 'other', categorie: 'marketing', palier: 0, prixMicroEur: 55_800 },
  ],
};

/** Une ligne de crédit retirée il y a dix jours : `ligneDesAccuses` la rend encore, `ligneDuNumero` non. */
const LIGNE_RETIREE: LigneCredit = { id: 'l1', tenantId: 't1', phoneNumberId: 'pn1', wabaId: 'w1', origine: 'option', depuis: '2026-10-01T00:00:00Z', arreteeLe: '2026-12-05T00:00:00Z', retireeLe: '2026-12-05T00:00:00Z' };

function monter(o: { espace?: string | null; reservation?: Partial<ReservationLue> | null; ligne?: LigneCredit | null; provisionLigne?: boolean } = {}) {
  const etat = {
    reservation: o.reservation === null ? null : { categorie: 'utility' as CategorieMeta, pays: 'DE', montantMicroEur: 45_600, etat: 'reserve' as const, mois: '2026-12', ...o.reservation },
    rendus: 0,
    corrections: [] as Array<{ categorie: CategorieMeta; montant: number }>,
    livraisons: [] as string[],
    lecturesEspace: 0,
    lecturesReservation: 0,
    rendusLigne: 0,
  };
  const budget: DepsAjustementCredit['budget'] = {
    espaceDuNumero: async () => { etat.lecturesEspace += 1; return o.espace === undefined ? 't1' : o.espace; },
    reservationDuWamid: async () => { etat.lecturesReservation += 1; return etat.reservation; },
    rendreParWamid: async () => { etat.rendus += 1; },
    corrigerParWamid: async (_t, _w, categorie, montant) => { etat.corrections.push({ categorie, montant }); },
    marquerLivre: async (_t, _w, livreLe) => { etat.livraisons.push(livreLe.toISOString()); },
  };
  const ajustement = creerAjustementCredit({
    lignes: { ligneDesAccuses: async () => o.ligne ?? null },
    credit: {
      // Hors de la ligne, la ligne n'est jamais lue ; avec une ligne, sa provision existe ou non (`provisionLigne`).
      provisionDuWamid: async () => {
        if (o.ligne === undefined || o.ligne === null) throw new Error('la ligne ne doit pas être lue');
        return o.provisionLigne ? { categorie: 'utility' as CategorieMeta, pays: 'DE', montantMicroEur: 45_600, etat: 'provisionne' } : null;
      },
      rendreParWamid: async () => { etat.rendusLigne += 1; },
      corrigerParWamid: async () => { throw new Error('la ligne ne doit pas être touchée'); },
      marquerLivre: async () => { throw new Error('la ligne ne doit pas être touchée'); },
    },
    grille: async () => GRILLE,
    // La commission de l'offre n'entre jamais dans le régime budget : elle vaut 20 ici pour le prouver.
    conditions: async () => ({ openBar: false, commissionPct: 20 }),
    budget,
  });
  return { etat, ajustement };
}

const tarif = (t: Partial<TarifMeta>): TarifMeta => ({ messageId: 'wamid.1', facturable: true, type: 'regular', categorie: 'utility', ...t } as TarifMeta);

describe('l’ajustement à l’accusé, régime budget', () => {
  it('🔴 un numéro sorti de la ligne depuis dix jours : l’accusé d’échec rend sa réservation du BUDGET', async () => {
    const { etat, ajustement } = monter({ ligne: LIGNE_RETIREE, provisionLigne: false });
    await ajustement.ajuster('pn1', { wamid: 'wamid.1', tarif: null, statut: 'failed', livreLe: null });
    expect(etat.rendus).toBe(1);
    expect(etat.rendusLigne).toBe(0);
  });

  it('🔴 un numéro entré sur la ligne : un message réservé sur le budget juste avant s’ajuste encore sur le budget', async () => {
    const { etat, ajustement } = monter({ ligne: { ...LIGNE_RETIREE, arreteeLe: null, retireeLe: null }, provisionLigne: false });
    await ajustement.ajuster('pn1', { wamid: 'wamid.1', tarif: tarif({ categorie: 'marketing' }), statut: 'sent', livreLe: null });
    expect(etat.corrections).toEqual([{ categorie: 'marketing', montant: 113_100 }]);
  });

  it('une provision de la ligne trouvée : le budget n’est jamais lu', async () => {
    const { etat, ajustement } = monter({ ligne: LIGNE_RETIREE, provisionLigne: true });
    await ajustement.ajuster('pn1', { wamid: 'wamid.1', tarif: null, statut: 'failed', livreLe: null });
    expect(etat.rendusLigne).toBe(1);
    expect(etat.lecturesEspace).toBe(0);
  });

  it('un accusé failed rend la réservation', async () => {
    const { etat, ajustement } = monter();
    await ajustement.ajuster('pn1', { wamid: 'wamid.1', tarif: null, statut: 'failed', livreLe: null });
    expect(etat.rendus).toBe(1);
  });

  it('🔴 un utilitaire reclassé en marketing est corrigé au tarif exact de la grille, SANS commission', async () => {
    const { etat, ajustement } = monter();
    await ajustement.ajuster('pn1', { wamid: 'wamid.1', tarif: tarif({ categorie: 'marketing' }), statut: 'sent', livreLe: null });
    expect(etat.corrections).toEqual([{ categorie: 'marketing', montant: 113_100 }]);
  });

  it('un message gratuit pour Meta (fenêtre de service) rend une réservation qui avait un prix', async () => {
    const { etat, ajustement } = monter();
    await ajustement.ajuster('pn1', { wamid: 'wamid.1', tarif: tarif({ facturable: false, type: 'free_customer_service' }), statut: 'sent', livreLe: null });
    expect(etat.rendus).toBe(1);
  });

  it('la livraison date la réservation', async () => {
    const { etat, ajustement } = monter();
    await ajustement.ajuster('pn1', { wamid: 'wamid.1', tarif: null, statut: 'delivered', livreLe: '2026-12-15T10:00:00.000Z' });
    expect(etat.livraisons).toEqual(['2026-12-15T10:00:00.000Z']);
  });

  it('un numéro sans budget ne coûte que la lecture de son espace : aucune réservation lue', async () => {
    const { etat, ajustement } = monter({ espace: null });
    await ajustement.ajuster('pn1', { wamid: 'wamid.1', tarif: tarif({ categorie: 'marketing' }), statut: 'failed', livreLe: null });
    expect(etat.lecturesEspace).toBe(1);
    expect(etat.lecturesReservation).toBe(0);
    expect(etat.rendus).toBe(0);
  });

  it('un message qui n’a rien réservé (parti avant la pose du budget) n’est pas touché', async () => {
    const { etat, ajustement } = monter({ reservation: null });
    await ajustement.ajuster('pn1', { wamid: 'wamid.1', tarif: null, statut: 'failed', livreLe: null });
    expect(etat.rendus).toBe(0);
  });
});
