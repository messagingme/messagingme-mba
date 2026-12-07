import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { mettreEnPause, attesterOuRetirer } from '../src/http/shopify';
import { TEXTE_ATTESTATION_SHOPIFY } from '../web/lib/partage/shopify-messages';
import type { AchatsShopifyVue } from '../web/lib/partage/achats-shopify';
import { DOMAINE, VUE_LIGNES, monterLignes } from './shopify-lignes-faux';
import { reglerLigne } from '../src/shopify/lignes-gestion';

/**
 * LA BOUTIQUE SHOPIFY DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 7f-2) : reprendre une boutique en pause,
 * retirer l'attestation du consentement des clients, lire les achats d'une fiche. Par les MÊMES gestes que la carte Shopify
 * de la console (`mettreEnPause`, `attesterOuRetirer`), sur les faux de la gestion des lignes (des classes qui lisent `this`).
 */
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const T = 't1';
const CSM = { userId: 'u-csm', autorisationId: 'a-1' };
const CONTACT = '0b8b2a3e-1c4d-4e5f-8a9b-0c1d2e3f4a5b';
const ACHATS: AchatsShopifyVue = {
  boutique: { nom: 'Boutique', domaine: DOMAINE, devise: 'EUR', commandesDepuis: '2026-01-01', coupeeLe: null },
  resume: { commandes: 2, commandesTest: 0, depense: '59.80', derniereLe: '2026-11-28T10:00:00.000Z' },
  rapporte: [{ devise: 'EUR', montant: '29.90', prouve: '29.90', commandes: 1 }],
  commandes: [
    {
      commandeId: '1002', payeeLe: '2026-11-28T10:00:00.000Z', montant: '29.90', devise: 'EUR', test: false, expedieeLe: null,
      attribution: { source: 'relance_panier', campagne: null, preuve: 'panier' },
      lignes: [{ titre: 'Sérum', varianteTitre: '30 ml', sku: 'SER-30', quantite: 2, carteCadeau: false }], lignesTronquees: true,
    },
    // Reçue avant le suivi des lignes : l'écran tait ses produits, Claude ne doit pas lire « aucun produit ».
    { commandeId: '1001', payeeLe: '2026-11-20T09:00:00.000Z', montant: '29.90', devise: 'EUR', test: false, attribution: null, lignes: [] },
  ],
  paniers: [{ ouvertLe: '2026-11-29T08:00:00.000Z', relanceLe: '2026-11-29T09:00:00.000Z', fermeLe: null, issue: 'envoye' }],
  etiquettesShopify: { etiquettes: ['VIP'], synchroLe: '2026-11-30T00:00:00.000Z' },
};
/** Ce que Claude reçoit de ACHATS : la projection en clés anglaises (relecture de la 7f-2). */
const PROJETES = {
  // `platform` (lot 3 de WooCommerce) : une vue d'une API plus ancienne, sans plateforme, se lit Shopify.
  store: { platform: 'shopify', name: 'Boutique', domain: DOMAINE, currency: 'EUR', orders_recorded_since: '2026-01-01', disconnected_at: null },
  summary: { orders: 2, test_orders: 0, spent: '59.80', last_order_at: '2026-11-28T10:00:00.000Z' },
  brought_in_by_whatsapp: [{ currency: 'EUR', amount: '29.90', proven: '29.90', orders: 1 }],
  orders: [
    {
      order_id: '1002', paid_at: '2026-11-28T10:00:00.000Z', amount: '29.90', currency: 'EUR', test: false, shipped_at: null,
      attribution: { source: 'relance_panier', campaign: null, proof: 'panier' },
      lines: [{ title: 'Sérum', variant: '30 ml', sku: 'SER-30', quantity: 2, gift_card: false }], lines_incomplete: true,
    },
    { order_id: '1001', paid_at: '2026-11-20T09:00:00.000Z', amount: '29.90', currency: 'EUR', test: false, shipped_at: null, attribution: null, lines: null },
  ],
  checkouts_last_7_days: [{ opened_at: '2026-11-29T08:00:00.000Z', reminded_at: '2026-11-29T09:00:00.000Z', closed_at: null, outcome: 'envoye' }],
  shopify_tags: { tags: ['VIP'], synced_at: '2026-11-30T00:00:00.000Z' },
};

function monter(o: { vue?: typeof VUE_LIGNES | null } = {}) {
  const l = monterLignes(o.vue === undefined ? {} : { vue: o.vue });
  const journal: Array<{ userId: string | null; action: string; detail: unknown }> = [];
  const lus: string[] = [];
  const deps = {
    shopify: { lignes: l.deps },
    journal: async (_t: string, qui: { userId: string | null }, action: string, _c: unknown, detail: unknown) => {
      journal.push({ userId: qui.userId, action, detail });
    },
    achatsShopify: async (t: string, c: string) => { lus.push(`${t}:${c}`); return t === T && c === CONTACT ? ACHATS : null; },
  } as unknown as DepsMcp;
  return { deps, l, journal, lus };
}

describe('la boutique Shopify depuis Claude (CSM, B10, livraison 7f-2)', () => {
  it('les trois exigent une personne nommée et sont ouverts à toutes les offres, comme tout le connecteur', () => {
    for (const nom of ['resume_shopify_store', 'withdraw_shopify_consent', 'get_shopify_purchases']) {
      expect(outil(nom).exigePersonne, nom).toBe(true);
      expect(outil(nom).fonction, nom).toBeNull();
    }
  });

  it('🔴 resume_shopify_store : une boutique en pause reprend, journalisée au nom de la personne ; une seule fois', async () => {
    const { deps, l, journal } = monter();
    await l.store.mettreEnPause();
    expect(await outil('resume_shopify_store').executer(deps, T, {}, CSM)).toEqual({ resumed: true });
    expect(journal).toEqual([{ userId: CSM.userId, action: 'shopify.reprise', detail: {} }]);
    // Une boutique qui n'est pas en pause ne change rien, et rien ne se journalise ; aucune ne se met en pause.
    expect(await outil('resume_shopify_store').executer(deps, T, {}, CSM)).toEqual({ resumed: false });
    expect(journal).toHaveLength(1);
    expect(l.parcours.arrets).toEqual([]);
    expect(Object.keys(outil('resume_shopify_store').entree.properties)).toEqual([]);
  });

  it('🔴 resume_shopify_store : sans personne, ou sans boutique branchée, rien ne bouge', async () => {
    const { deps, l, journal } = monter();
    await l.store.mettreEnPause();
    await expect(outil('resume_shopify_store').executer(deps, T, {}, null)).rejects.toMatchObject({ code: 'forbidden' });
    expect((await l.store.lire())?.pauseLe).not.toBeNull();
    const sans = monter({ vue: null });
    await expect(outil('resume_shopify_store').executer(sans.deps, T, {}, CSM)).rejects.toMatchObject({ code: 'conflict' });
    expect([...journal, ...sans.journal]).toEqual([]);
  });

  it('🔴 withdraw_shopify_consent : historisé (claude_code, la personne), les automations allumées s’éteignent, journalisé', async () => {
    const { deps, l, journal } = monter();
    await reglerLigne(l.deps, T, 'order_paid', { actif: true }, 'u1');
    expect(await outil('withdraw_shopify_consent').executer(deps, T, {}, CSM)).toEqual({ customers_consent_attested: false });
    expect(l.store.attestations.at(-1)).toEqual({ domaine: DOMAINE, coche: false, texte: TEXTE_ATTESTATION_SHOPIFY.fr, par: CSM.userId, origine: 'claude_code' });
    expect([...l.store.lignesEnBase.values()].every((x) => !x.actif)).toBe(true);
    expect(l.parcours.arrets.map((a) => a.motif)).toEqual(['attestation retirée']);
    expect(journal).toEqual([{ userId: CSM.userId, action: 'shopify.attestation', detail: { coche: false } }]);
    await expect(outil('withdraw_shopify_consent').executer(deps, T, {}, null)).rejects.toMatchObject({ code: 'forbidden' });
    // Le lien rendu ouvre la case de l'attestation, en tête des messages Shopify (relecture de la 7f-2).
    expect(outil('withdraw_shopify_consent').ecran?.({}, {})).toBe('/automations/shopify');
  });

  it('get_shopify_purchases : la lecture de l’onglet Shopify de la fiche, pour l’espace du jeton ; un contact inconnu n’existe pas ici', async () => {
    const { deps, lus } = monter();
    expect(await outil('get_shopify_purchases').executer(deps, T, { contact_id: CONTACT }, CSM)).toEqual(PROJETES);
    lus.length = 0;
    await expect(outil('get_shopify_purchases').executer(deps, 'autre-espace', { contact_id: CONTACT }, CSM)).rejects.toMatchObject({ code: 'not_found' });
    // Un identifiant qui n'en est pas un n'atteint pas la base.
    await expect(outil('get_shopify_purchases').executer(deps, T, { contact_id: 'pas-un-uuid' }, CSM)).rejects.toMatchObject({ code: 'not_found' });
    expect(lus).toEqual([`autre-espace:${CONTACT}`]);
  });

  it('🔴 get_shopify_purchases est borné (relecture de la 7f-2) : les limit commandes les plus récentes, 20 par défaut, 100 au plus', async () => {
    const { deps } = monter();
    const commandes = async (args: Record<string, unknown>) =>
      ((await outil('get_shopify_purchases').executer(deps, T, { contact_id: CONTACT, ...args }, CSM)) as { orders: Array<{ order_id: string }> }).orders.map((c) => c.order_id);
    expect(await commandes({ limit: 1 })).toEqual(['1002']);
    // Hors bornes : ramené dedans, comme tout entier d'outil ; le résumé compte toujours toutes les commandes.
    expect(await commandes({ limit: 0 })).toEqual(['1002']);
    expect(await commandes({ limit: 500 })).toEqual(['1002', '1001']);
    expect(outil('get_shopify_purchases').entree.properties.limit).toMatchObject({ minimum: 1, maximum: 100 });
    // La vue de l'écran porte 100 commandes au plus : la borne de l'outil ne la dépasse pas.
    const vue = { ...ACHATS, commandes: Array.from({ length: 30 }, (_, i) => ({ ...ACHATS.commandes[0], commandeId: String(i) })) };
    const longue = { ...deps, achatsShopify: async () => vue } as unknown as DepsMcp;
    expect(((await outil('get_shopify_purchases').executer(longue, T, { contact_id: CONTACT }, CSM)) as { orders: unknown[] }).orders).toHaveLength(20);
  });

  it('🔴 Claude lit les achats par le MÊME câblage que l’onglet Shopify de la fiche : la même lecture, l’espace puis le contact', () => {
    // Une flèche qui inverserait les deux chaînes, ou rendrait `null`, compilerait : le câblage se lit dans la source.
    const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(source.match(/achatsShopify: \(tenant, contactId\) => ventesStore\.achatsDuContact\(tenant, contactId\),/g)).toHaveLength(2);
  });

  it('🔴 les routes de la carte Shopify passent par les mêmes gestes : la pause et l’attestation, journalisées au nom de la session', async () => {
    const { l } = monter();
    const traces: Array<{ userId: string | null; action: string }> = [];
    const route = { gestion: { lignes: l.deps }, audit: async (_t: string, qui: { userId: string | null }, action: string) => { traces.push({ userId: qui.userId, action }); } } as never;
    expect(await mettreEnPause(route, T, true, { auth: { userId: 'u-admin' } })).toEqual({ ok: true, valeur: { changee: true } });
    expect(await attesterOuRetirer(route, T, { coche: true, langue: 'en', origine: 'console' }, { auth: { userId: 'u-admin' } })).toMatchObject({ ok: true });
    expect(traces).toEqual([{ userId: 'u-admin', action: 'shopify.pause' }, { userId: 'u-admin', action: 'shopify.attestation' }]);
  });
});
