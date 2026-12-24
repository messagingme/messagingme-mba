import { describe, it, expect, vi } from 'vitest';
import { OUTILS_WOOCOMMERCE } from '../src/mcp/outils-woocommerce';
import type { DepsMcp, OutilMcp } from '../src/mcp/outils';
import { RefusOutil } from '../src/mcp/saisie';
import type { AttestationWoo, LigneWoo, VueBoutiqueWoo } from '../src/woocommerce/store.pg';
import type { AutomationWoo } from '../web/lib/partage/woocommerce-messages';
import { FauxCreation, FauxMenage, FauxParcours, FauxScenarios } from './shopify-lignes-faux';
import { monterReprise } from './reprise-faux';
import { plateformeWoo } from '../src/woocommerce/reprise';

/**
 * LES QUATRE OUTILS WOOCOMMERCE DE CLAUDE (lot 2, temps 2b), sur les VRAIES fonctions de la gestion et des lignes, devant un
 * magasin en mémoire : aucune clé ne passe par Claude, l'attestation au nom de la personne (origine `claude_code`), les
 * messages standard proposés à l'attestation, l'allumage refusé sans elle. Annotations et parité : `tests/mcp-serveur.test.ts`.
 */
const T = '11111111-1111-4111-8111-111111111111';
const ADRESSE = 'https://boutique.exemple.fr';
const outil = (nom: string): OutilMcp => OUTILS_WOOCOMMERCE.find((o) => o.nom === nom)!;
const personne = { userId: 'u1' } as never;

class FauxMagasinWoo {
  vue: VueBoutiqueWoo | null = null;
  attestations: Array<{ adresse: string; coche: boolean; texte: string; par: string | null; origine: string }> = [];
  ouvertes: Array<{ adresse: string; origine: string; par: string | null }> = [];
  lignesEnBase = new Map<AutomationWoo, LigneWoo>();
  async lire(): Promise<VueBoutiqueWoo | null> { return this.vue; }
  async tenueAilleurs(): Promise<boolean> { return false; }
  async nomEspace(): Promise<string | null> { return 'Démo'; }
  async ouvrirAutorisation(_t: string, a: { adresse: string; origine: string; par: string | null }): Promise<void> { this.ouvertes.push(a); }
  async autorisation() { return null; }
  async acces() { return this.vue === null ? null : { adresse: this.vue.adresse, cles: null, secretWebhooks: 's', reception: 'r'.repeat(32), webhooks: [], etat: this.vue.etat }; }
  async couper(): Promise<boolean> { if (this.vue === null || this.vue.etat === 'coupee') return false; this.vue = { ...this.vue, etat: 'coupee' }; return true; }
  async attester(_t: string, a: { adresse: string; coche: boolean; texte: string; par: string | null; origine: string }): Promise<void> { this.attestations.push(a); }
  async attestation(): Promise<AttestationWoo | null> {
    const d = this.attestations.at(-1);
    return d ? { coche: d.coche, texte: d.texte, email: null, le: '2026-12-06T10:00:00.000Z', adresse: d.adresse } : null;
  }
  async lignes(): Promise<LigneWoo[]> { return [...this.lignesEnBase.values()]; }
  async ligne(_t: string, e: AutomationWoo): Promise<LigneWoo | null> { return this.lignesEnBase.get(e) ?? null; }
  async poserLigne(_t: string, l: { evenement: AutomationWoo; workflowId: string }): Promise<LigneWoo> {
    if (!this.lignesEnBase.has(l.evenement)) this.lignesEnBase.set(l.evenement, { evenement: l.evenement, workflowId: l.workflowId, actif: false, modifieLe: 'x' });
    return this.lignesEnBase.get(l.evenement)!;
  }
  async allumerLigne(_t: string, e: AutomationWoo): Promise<boolean> { const l = this.lignesEnBase.get(e); if (!l || l.actif) return false; l.actif = true; return true; }
  async eteindreLigne(_t: string, e: AutomationWoo): Promise<boolean> { const l = this.lignesEnBase.get(e); if (!l || !l.actif) return false; l.actif = false; return true; }
  async compteurs(): Promise<Record<string, number>> { return { envoye: 2 }; }
}

const BRANCHEE: VueBoutiqueWoo = {
  adresse: ADRESSE, nom: 'Boutique', devise: 'EUR', email: null, etat: 'connectee', motifCoupure: null, coupeeLe: null,
  brancheeLe: '2026-12-06T09:00:00.000Z', origine: 'claude_code', webhooks: [11, 12], avisEnvoyeLe: null, commandesDepuis: '2026-12-06T09:00:00.000Z',
};

function monter(o: { shopify?: boolean; plafond?: boolean } = {}) {
  const store = new FauxMagasinWoo();
  const moteur = monterReprise({});
  const creation = new FauxCreation();
  const consommer = vi.fn(async () => (o.plafond === true ? { accepte: false, attenteMs: 30_000 } : { accepte: true, attenteMs: 0 }));
  const woocommerce = {
    gestion: {
      store, shopifyPresente: async () => o.shopify === true, sonder: async (adresse: string) => ({ ok: true as const, adresse, nom: 'Boutique' }),
      supprimerWebhook: async () => ({ ok: true as const }), chiffrementPret: true, baseApi: async () => 'https://api.exemple.fr', nomDuProduit: async () => 'Messaging Me', baseConsole: async () => 'https://console.exemple.fr',
      now: () => Date.parse('2026-12-06T10:00:00Z'),
    },
    lignes: {
      store, workflows: new FauxScenarios(T), parcours: new FauxParcours(), modeles: async () => [], menage: new FauxMenage(),
      creerModele: creation.creer, filiere: async () => 'api' as const,
    },
    store,
    // Le rattrapage (lot 3) : le moteur des faux du rattrapage, l'adaptateur sur ce magasin (des clés lisibles), une
    // boutique sans commande.
    reprise: {
      moteur: moteur.deps,
      plateforme: plateformeWoo({
        store: {
          acces: async () => (store.vue === null ? null : { ...(await store.acces())!, cles: { cle: 'ck', secret: 'cs' } }),
          lire: async () => store.vue, attestation: () => store.attestation(),
        },
        api: { commandesPayeesDepuis: async () => ({ ok: true as const, commandes: [], derniere: true }) },
      }),
    },
  };
  const deps = { woocommerce, couteux: { consommer } } as unknown as DepsMcp;
  return { deps, store, creation, consommer, moteur };
}

describe('les outils WooCommerce de Claude', () => {
  it('get_woocommerce_state : rien de branché, la suite à faire, les deux automations éteintes', async () => {
    const m = monter();
    const r = await outil('get_woocommerce_state').executer(m.deps, T, {}, personne) as Record<string, unknown>;
    expect(r).toMatchObject({ can_connect: true, store: null, consent_attested: null, outcomes_last_7_days: { sent: 2 } });
    expect((r.automations as Array<{ automation: string; active: boolean }>).map((a) => [a.automation, a.active])).toEqual([['order_paid', false], ['order_completed', false]]);
    expect(r.next_step).toMatch(/^connect_woocommerce/);
  });

  it('🔴 connect_woocommerce : le lien de l’écran « Approuver » (origine claude_code), jamais une clé ; le plafond consommé', async () => {
    const m = monter();
    const r = await outil('connect_woocommerce').executer(m.deps, T, { store_url: 'boutique.exemple.fr' }, personne) as { approval_link: string; store_url: string };
    expect(m.consommer).toHaveBeenCalledTimes(1);
    const lien = new URL(r.approval_link);
    expect([lien.origin, lien.pathname, lien.searchParams.get('scope')]).toEqual([ADRESSE, '/wc-auth/v1/authorize', 'read_write']);
    expect(r.store_url).toBe(ADRESSE);
    expect(m.store.ouvertes).toEqual([expect.objectContaining({ adresse: ADRESSE, origine: 'claude_code', par: 'u1' })]);
  });

  it('connect_woocommerce : une boutique Shopify dans l’espace refuse ; le plafond atteint refuse avant tout', async () => {
    await expect(outil('connect_woocommerce').executer(monter({ shopify: true }).deps, T, { store_url: ADRESSE }, personne)).rejects.toThrow(RefusOutil);
    const p = monter({ plafond: true });
    await expect(outil('connect_woocommerce').executer(p.deps, T, { store_url: ADRESSE }, personne)).rejects.toThrow(RefusOutil);
    expect(p.store.ouvertes).toEqual([]);
  });

  it('🔴 set_woocommerce_automation : allumer sans l’attestation est refusé ; l’attestation au nom de la personne propose les deux messages', async () => {
    const m = monter();
    m.store.vue = BRANCHEE;
    await expect(outil('set_woocommerce_automation').executer(m.deps, T, { automation: 'order_paid', active: true }, personne)).rejects.toThrow(/atteste/);
    const r = await outil('set_woocommerce_automation').executer(m.deps, T, { automation: 'order_paid', customers_consent_attested: true, active: true }, personne) as Record<string, unknown>;
    expect(m.store.attestations).toEqual([expect.objectContaining({ adresse: ADRESSE, coche: true, origine: 'claude_code', par: 'u1' })]);
    expect(m.creation.appels).toHaveLength(2);
    expect((r.automations as Array<{ automation: string; active: boolean }>).map((a) => [a.automation, a.active])).toEqual([['order_paid', true], ['order_completed', false]]);
  });

  it('set_woocommerce_automation : une automation inconnue ou un drapeau faux est refusé sans rien écrire', async () => {
    const m = monter();
    m.store.vue = BRANCHEE;
    await expect(outil('set_woocommerce_automation').executer(m.deps, T, { automation: 'commande_payee' }, personne)).rejects.toThrow(/automation/);
    await expect(outil('set_woocommerce_automation').executer(m.deps, T, { automation: 'order_paid', active: 'oui' }, personne)).rejects.toThrow(/active/);
    expect([m.store.attestations, [...m.store.lignesEnBase.keys()]]).toEqual([[], []]);
  });

  it('🔴 disconnect_woocommerce : débranchée, et le nom de la clé que le marchand supprime lui-même', async () => {
    const m = monter();
    m.store.vue = BRANCHEE;
    expect(await outil('disconnect_woocommerce').executer(m.deps, T, {}, personne)).toEqual({
      disconnected: true, was_connected: true, key_to_revoke: 'Messaging Me, espace « Démo »',
    });
    expect(m.store.vue?.etat).toBe('coupee');
  });

  it('🔴 lot 3 : le rattrapage refusé sans l’attestation, dans la voix de Claude ; attesté par la personne, lancé ; son état se relit', async () => {
    const m = monter();
    m.store.vue = BRANCHEE;
    expect(await outil('get_woocommerce_order_history').executer(m.deps, T, {}, personne)).toMatchObject({ started: false });
    const refus = outil('import_woocommerce_order_history').executer(m.deps, T, {}, personne);
    await expect(refus).rejects.toBeInstanceOf(RefusOutil);
    await expect(refus).rejects.toThrow(/Posez-lui la question.*import_woocommerce_order_history.*customers_consent_attested/);
    await expect(outil('preview_woocommerce_order_history').executer(m.deps, T, {}, personne)).rejects.toThrow(/Posez-lui la question/);
    const lance = await outil('import_woocommerce_order_history').executer(m.deps, T, { customers_consent_attested: true }, personne);
    expect(m.store.attestations).toEqual([expect.objectContaining({ adresse: ADRESSE, coche: true, par: 'u1', origine: 'claude_code' })]);
    expect(lance).toMatchObject({ status: 'en_attente', next_step: expect.stringContaining('get_woocommerce_order_history') });
    expect(m.moteur.trace.jobs).toHaveLength(1);
    expect(await outil('get_woocommerce_order_history').executer(m.deps, T, {}, personne)).toMatchObject({ started: true, status: 'en_attente' });
    expect(await outil('preview_woocommerce_order_history').executer(m.deps, T, {}, personne)).toMatchObject({
      window: '24 months', longer_window: null, paid_orders_read: 0, complete: true,
    });
  });

  it('🔴 parité, lot 5 : l’attestation d’un rattrapage ne s’enregistre qu’à true ; son origine dérive de via (la console pour son CSM)', async () => {
    const csm = monter();
    csm.store.vue = BRANCHEE;
    await outil('import_woocommerce_order_history').executer(csm.deps, T, { customers_consent_attested: true }, personne, 'csm');
    expect(csm.store.attestations).toEqual([expect.objectContaining({ coche: true, origine: 'console' })]);
    // Omise : rien n'est attesté ; nulle ou vide : refusée avant tout.
    const omise = monter();
    omise.store.vue = BRANCHEE;
    await outil('import_woocommerce_order_history').executer(omise.deps, T, {}, personne, 'csm').catch(() => undefined);
    expect(omise.store.attestations).toEqual([]);
    for (const v of [null, '']) {
      const m = monter();
      m.store.vue = BRANCHEE;
      await expect(outil('import_woocommerce_order_history').executer(m.deps, T, { customers_consent_attested: v }, personne, 'csm'), String(v)).rejects.toThrow(/true ou false/);
      expect(m.store.attestations, String(v)).toEqual([]);
    }
  });

  it('lot 3 : le plafond des opérations lourdes refuse l’aperçu et l’import avant tout ; un drapeau faux refuse sans rien écrire', async () => {
    const m = monter({ plafond: true });
    m.store.vue = BRANCHEE;
    await expect(outil('preview_woocommerce_order_history').executer(m.deps, T, {}, personne)).rejects.toBeInstanceOf(RefusOutil);
    await expect(outil('import_woocommerce_order_history').executer(m.deps, T, { customers_consent_attested: true }, personne)).rejects.toBeInstanceOf(RefusOutil);
    await expect(outil('import_woocommerce_order_history').executer(monter().deps, T, { customers_consent_attested: 'oui' }, personne)).rejects.toThrow(/true ou false/);
    expect(m.store.attestations).toEqual([]);
  });
});
