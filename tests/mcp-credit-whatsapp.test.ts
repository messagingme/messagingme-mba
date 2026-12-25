import { describe, it, expect } from 'vitest';
import { OUTILS_AGENT } from '../src/mcp/outils-agent';
import type { DepsMcp, PersonneMcp } from '../src/mcp/outils';
import type { ReponseStripe, TransportStripe } from '../src/stripe/client';
import type { GrilleMeta } from '../src/credit-whatsapp/grille';
import { creditWhatsappInerte, mcpAgentInerte } from './routes-inertes';
import { PLACES_OPTION_MAX, PRIX_OPTION_WA_HT_CENTIMES } from '../src/stripe/option-credit-whatsapp';

/**
 * LE CRÉDIT WHATSAPP CÔTÉ CLAUDE (plan du Crédit WhatsApp, tâche 11) : `get_credit` le montre à un espace dont un numéro
 * est sur la ligne, jamais ailleurs ; `buy_credit` ouvre son achat (offres `wa_*`, ou `credit: "whatsapp"`). Les outils
 * appelés directement, sur les MÊMES objets que la console (ici des faux).
 */
const T1 = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';
const PERSONNE = { userId: 'u1' } as PersonneMcp;
const outil = (nom: string) => OUTILS_AGENT.find((o) => o.nom === nom)!;

const GRILLE: GrilleMeta = {
  id: 'g1', enVigueurLe: '2026-10-01',
  tarifs: [
    { marche: 'FR', categorie: 'marketing', palier: 0, prixMicroEur: 71_200 },
    { marche: 'FR', categorie: 'utility', palier: 0, prixMicroEur: 30_000 },
    { marche: 'FR', categorie: 'authentication', palier: 0, prixMicroEur: 30_000 },
    { marche: 'FR', categorie: 'service', palier: 0, prixMicroEur: 24_800 },
  ],
};

class FauxStripe implements TransportStripe {
  readonly sessions: URLSearchParams[] = [];
  async post(url: string, corps: string): Promise<ReponseStripe> {
    if (url.endsWith('/customers')) return { status: 200, json: { id: 'cus_A' } };
    this.sessions.push(new URLSearchParams(corps));
    return { status: 200, json: { id: 'cs_live_1', url: 'https://checkout.stripe.com/c/pay/cs_live_1' } };
  }
  async get(): Promise<ReponseStripe> {
    return { status: 200, json: { id: 'price_wa_100', unit_amount: 10_000, currency: 'eur', tax_behavior: 'exclusive' } };
  }
  async delete(): Promise<ReponseStripe> { throw new Error('non prévu'); }
}

function deps(o: { surLaLigne: boolean; illimite?: boolean; lignes?: Array<{ origine: 'ops' | 'option'; arreteeLe: string | null }> }) {
  const transport = new FauxStripe();
  const d = {
    ...mcpAgentInerte,
    couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) },
    agentIa: {
      ...mcpAgentInerte.agentIa,
      gestion: { ...mcpAgentInerte.agentIa.gestion, credits: { solde: async () => 4_000_000, historique: async () => [] } },
      creditWhatsapp: {
        ...creditWhatsappInerte,
        surLaLigne: async () => o.surLaLigne,
        achat: {
          ...creditWhatsappInerte.achat,
          stripe: {
            cle: 'rk_live_x', livemode: true, transport,
            prix: { wa_50: 'price_wa_50', wa_100: 'price_wa_100', wa_250: 'price_wa_250', wa_500: 'price_wa_500' },
            pageOffre: 'https://console.exemple/offre', pageClaude: 'https://console.exemple/paiement-recu',
          },
          payeurAutorise: async () => true,
          achatPermis: async () => 'ok' as const,
        },
        vue: {
          ...creditWhatsappInerte.vue,
          solde: async () => 12_340_000,
          consommationDuMois: async () => 2_149_520,
          conditions: async () => ({ openBar: o.illimite === true, commissionPct: 5 }),
          grille: async () => GRILLE,
          lignes: async () => o.lignes ?? [{ origine: 'option', arreteeLe: null }],
          historique: async () => [{ id: 'envois:2026-10-31', raison: 'envois', deltaMicroEur: -149_520, jour: '2026-10-31', at: '2026-10-31T10:00:00.000Z', messages: 2, reference: null, facture: false }],
        },
      },
    },
  } as unknown as DepsMcp;
  return { d, transport };
}

describe('get_credit et le Crédit WhatsApp', () => {
  it('🔴 sans numéro sur la ligne, `get_credit` n’en dit RIEN (pas de clé, pas de solde à zéro)', async () => {
    const r = await outil('get_credit').executer(deps({ surLaLigne: false }).d, T1, {}, PERSONNE) as Record<string, unknown>;
    expect(r).not.toHaveProperty('credit_whatsapp');
    expect(r.solde_eur).toBeDefined();
  });

  it('🔴 avec un numéro sur la ligne : le solde, le prix en France commission comprise (jamais son taux), les envois du jour', async () => {
    const r = await outil('get_credit').executer(deps({ surLaLigne: true }).d, T1, {}, PERSONNE) as { credit_whatsapp: Record<string, unknown> };
    const wa = r.credit_whatsapp;
    expect(wa.solde_eur).toBeDefined();
    expect(Object.keys(wa.prix_france_eur as object)).toEqual(['marketing', 'utility', 'authentication', 'service']);
    expect(JSON.stringify(r)).not.toMatch(/commission/i);
    expect(wa.mouvements).toEqual([expect.objectContaining({ raison: 'envois', messages: 2 })]);
    expect(wa).not.toHaveProperty('illimite');
  });

  it('🔴 toutes les lignes arrêtées (lot C) : envois_arretes, et option_arretee quand l’option en est la cause ; une ligne vivante, ni l’un ni l’autre', async () => {
    const lire = async (lignes: Array<{ origine: 'ops' | 'option'; arreteeLe: string | null }>) =>
      ((await outil('get_credit').executer(deps({ surLaLigne: true, lignes }).d, T1, {}, PERSONNE)) as { credit_whatsapp: Record<string, unknown> }).credit_whatsapp;
    const ARRET = '2026-11-06T09:00:00Z';
    expect(await lire([{ origine: 'option', arreteeLe: ARRET }])).toMatchObject({ envois_arretes: true, option_arretee: true });
    const aLaMain = await lire([{ origine: 'ops', arreteeLe: ARRET }]);
    expect(aLaMain).toMatchObject({ envois_arretes: true });
    expect(aLaMain).not.toHaveProperty('option_arretee');
    const vivante = await lire([{ origine: 'option', arreteeLe: ARRET }, { origine: 'option', arreteeLe: null }]);
    expect(vivante).not.toHaveProperty('envois_arretes');
    expect(vivante).not.toHaveProperty('option_arretee');
    // La description dit ce que Claude en fait : rien à acheter, les deux chemins de l'option arrêtée, le Support sinon.
    const description = outil('get_credit').description;
    for (const mot of ['envois_arretes', 'option_arretee', 'changes nothing', 'card at Meta', 'Support']) expect(description, mot).toContain(mot);
    expect(outil('buy_credit').description).toContain('envois_arretes');
  });

  it('🔴 une Entreprise : « illimité » et la consommation du mois, JAMAIS un solde (il ne bouge pas, il ne dit rien)', async () => {
    const r = await outil('get_credit').executer(deps({ surLaLigne: true, illimite: true }).d, T1, {}, PERSONNE) as { credit_whatsapp: Record<string, unknown> };
    const wa = r.credit_whatsapp;
    expect(wa).toMatchObject({ illimite: true, consommation_du_mois_eur: 2.15 });
    expect(wa).not.toHaveProperty('solde_eur');
    expect(wa.mouvements).toEqual([expect.objectContaining({ raison: 'envois', messages: 2 })]);
  });

  it('🔴 chez le client d’une agence : son solde et l’arrêt des envois, ni prix, ni recharges, ni vente de la ligne', async () => {
    const { d } = deps({ surLaLigne: true, lignes: [{ origine: 'option', arreteeLe: '2026-11-06T09:00:00Z' }] });
    const g = (d.agentIa as unknown as { gestion: Record<string, unknown> }).gestion;
    g.creditIa = { etat: async () => ({ acces: 'ok', illimite: false, soldeMicroEur: 0, consommationDuMoisMicroEur: 0, plafondMicroEur: 0, agence: { nom: 'Agence Paul', mode: 'illimite', pourcentUtilise: null } }) };
    const r = await outil('get_credit').executer(d, T1, {}, PERSONNE) as Record<string, unknown>;
    expect(r.credit_whatsapp).toEqual({ solde_eur: 12.34, envois_arretes: true });
    expect(r).not.toHaveProperty('ligne_de_credit');
  });

  it('la description dit l’illimité de l’Entreprise, et son plafond de sécurité de l’IA', () => {
    expect(outil('get_credit').description).toMatch(/Enterprise plan both credits are unlimited/);
    expect(outil('get_credit').description).toMatch(/plafond_atteint/);
  });

  it('🔴 le Crédit IA d’une Entreprise : « illimité », sa consommation du mois et son plafond, JAMAIS un solde', async () => {
    const { d } = deps({ surLaLigne: false });
    const g = (d.agentIa as unknown as { gestion: Record<string, unknown> }).gestion;
    g.creditIa = { etat: async () => ({ acces: 'plafond', illimite: true, soldeMicroEur: 4_820_000, consommationDuMoisMicroEur: 100_020_000, plafondMicroEur: 100_000_000, agence: null }) };
    const r = await outil('get_credit').executer(d, T1, {}, PERSONNE) as Record<string, unknown>;
    expect(r).toMatchObject({ illimite: true, consommation_du_mois_eur: 100.02, plafond_atteint: true });
    expect(r).not.toHaveProperty('solde_eur');
  });
});

describe('buy_credit et le Crédit WhatsApp', () => {
  it('🔴 une offre `wa_*` ouvre l’achat du Crédit WhatsApp (produit et codes promo fermés), retour par la page publique', async () => {
    const { d, transport } = deps({ surLaLigne: true });
    const r = await outil('buy_credit').executer(d, T1, { offre: 'wa_100' }, PERSONNE) as Record<string, unknown>;
    expect(r).toMatchObject({ url: 'https://checkout.stripe.com/c/pay/cs_live_1', offre: 'wa_100', credit: 'whatsapp', montant_ht_eur: 100 });
    const session = transport.sessions[0]!;
    expect(session.get('metadata[produit]')).toBe('credit_whatsapp');
    expect(session.get('allow_promotion_codes')).toBe('false');
    expect(session.get('success_url')).toBe('https://console.exemple/paiement-recu?produit=credit_whatsapp');
  });

  it('`credit: "whatsapp"` avec une offre du crédit IA est refusé ; sans `credit`, une offre `refill_*` reste au crédit IA', async () => {
    const { d, transport } = deps({ surLaLigne: true });
    await expect(outil('buy_credit').executer(d, T1, { offre: 'refill_50', credit: 'whatsapp' }, PERSONNE)).rejects.toThrow(/offre inconnue/);
    expect(transport.sessions).toEqual([]);
  });

  it('la description annonce les deux familles d’offres, et le schéma les accepte', () => {
    const b = outil('buy_credit');
    expect(b.description).toMatch(/wa_50/);
    expect(b.description).toMatch(/refill_5/);
    expect((b.entree as unknown as { properties: { credit: { enum: string[] } } }).properties.credit.enum).toEqual(['ia', 'whatsapp']);
  });
});

/**
 * LA LIGNE DE CRÉDIT D'UN PRO OU D'UN BUSINESS DANS `get_credit` (lot 1 du CSM virtuel, B10, livraison 6a) : l'état des cartes
 * « Qui règle Meta ? » et l'option de l'onglet, par les MÊMES lectures que la console (`lireEtatLigne`, `vueDeLOption`).
 * Hors de ces deux offres, `get_credit` n'en dit rien ; une lecture en panne est dite, et les soldes restent lus.
 */
describe('get_credit et la ligne de crédit (CSM, B10, livraison 6a)', () => {
  function avecOption(o: { offre?: string; option?: { places: number; statut: string; finPrevueLe: Date | null } | null; panne?: boolean; carte?: boolean; enVente?: boolean } = {}) {
    const { d } = deps({ surLaLigne: true });
    const wa = (d as unknown as { agentIa: { creditWhatsapp: DepsMcp['agentIa']['creditWhatsapp'] } }).agentIa.creditWhatsapp;
    wa.option = {
      ...wa.option,
      // En vente : Stripe câblé et le prix de l'option posé (`optionEnVente`).
      stripe: o.enVente ? ({} as never) : null,
      prixOption: o.enVente ? 'price_option' : '',
      offre: async () => (o.offre ?? 'pro') as 'pro',
      options: { ...wa.option.options, vivante: async () => (o.option === undefined ? { places: 2, statut: 'actif', finPrevueLe: null } : o.option) },
      numerosCouverts: async () => 1,
      formuleEtPrise: async () => ({ formulePayee: true, prisePossible: true }),
      numeroAvecCarte: async () => { if (o.panne) throw new Error('Meta ne répond pas'); return o.carte === true; },
      optionPrenable: async () => true,
      deviseDe: async () => 'eur',
    } as typeof wa.option;
    return d;
  }

  it('🔴 un Pro : l’état de la ligne, l’option (ses places, les numéros couverts) et qui peut recharger, comme l’onglet', async () => {
    const r = await outil('get_credit').executer(avecOption(), T1, {}, PERSONNE) as Record<string, unknown>;
    expect(r.ligne_de_credit).toEqual({
      etat: 'active', fenetre_partenaire: false, en_vente: false, prise_possible: false, numero_avec_carte: false, avec_application: false, recharge: 'ok',
      prix_ht_eur_par_numero_par_mois: PRIX_OPTION_WA_HT_CENTIMES / 100, places_max: PLACES_OPTION_MAX,
      option: { statut: 'actif', places: 2, couverts: 1, fin_prevue_le: null },
    });
    // Le reste de l'outil ne bouge pas.
    expect(r.solde_eur).toBeDefined();
    expect(r.credit_whatsapp).toBeDefined();
    const sans = await outil('get_credit').executer(avecOption({ option: null }), T1, {}, PERSONNE) as { ligne_de_credit: { option: unknown } };
    expect(sans.ligne_de_credit.option).toBeNull();
  });

  it('🔴 l’option se dit prenable comme l’onglet la propose : en vente, aucune option vivante, la formule qui la permet', async () => {
    const prenable = await outil('get_credit').executer(avecOption({ option: null, enVente: true }), T1, {}, PERSONNE) as { ligne_de_credit: Record<string, unknown> };
    expect(prenable.ligne_de_credit).toMatchObject({ en_vente: true, prise_possible: true, option: null });
    // Déjà prise, ou pas en vente : jamais « prenable », même si la formule la permet.
    for (const o of [{ enVente: true }, { option: null }]) {
      const r = await outil('get_credit').executer(avecOption(o), T1, {}, PERSONNE) as { ligne_de_credit: Record<string, unknown> };
      expect(r.ligne_de_credit.prise_possible, JSON.stringify(o)).toBe(false);
    }
  });

  it('🔴 un numéro connecté avec sa carte chez Meta : l’option ne s’y prend plus, même quand la formule la permet', async () => {
    const r = await outil('get_credit').executer(avecOption({ option: null, carte: true, enVente: true }), T1, {}, PERSONNE) as { ligne_de_credit: Record<string, unknown> };
    expect(r.ligne_de_credit).toMatchObject({ numero_avec_carte: true, prise_possible: false });
  });

  it('🔴 une Free n’a pas de ligne de crédit ; une Entreprise a son état, sans option à prendre', async () => {
    const free = await outil('get_credit').executer(avecOption({ offre: 'base' }), T1, {}, PERSONNE) as Record<string, unknown>;
    expect(free).not.toHaveProperty('ligne_de_credit');
    const entreprise = await outil('get_credit').executer(avecOption({ offre: 'entreprise', option: null, enVente: true }), T1, {}, PERSONNE) as { ligne_de_credit: Record<string, unknown> };
    expect(entreprise.ligne_de_credit).toMatchObject({ etat: 'active', en_vente: false, prise_possible: false, option: null });
  });

  it('🔴 une lecture en panne (le numéro chez Meta) est dite, jamais tue, et les soldes restent lus', async () => {
    const r = await outil('get_credit').executer(avecOption({ panne: true }), T1, {}, PERSONNE) as Record<string, unknown>;
    expect(r.ligne_de_credit).toEqual({ lecture_manquee: true });
    expect(r.solde_eur).toBeDefined();
    expect(r.credit_whatsapp).toBeDefined();
  });

  it('la description dit la ligne de crédit et l’outil qui change ses places', () => {
    expect(outil('get_credit').description).toMatch(/ligne_de_credit/);
    expect(outil('get_credit').description).toMatch(/change_plan_quantity/);
  });
});
