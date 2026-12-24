import { describe, it, expect } from 'vitest';
import { relireBoutiques, PAGES_PAR_PASSE, type DepsRelectureWoo } from '../src/woocommerce/relecture';
import { traiterCommandeWoo, FRAICHEUR_MAX_MS, type BoutiqueWoo, type DepsTraitementWoo, type ServiceWoo } from '../src/woocommerce/traitement';
import type { CommandeWoo } from '../src/woocommerce/commande';
import type { BoutiqueARelire } from '../src/woocommerce/store.pg';
import type { Reservation } from '../src/shopify/store.pg';
import type { ClesWoo, RefusWoo, WebhookWoo } from '../src/woocommerce/api';
import type { Emission } from '../src/emails-produit/emission';
import { MARQUE_PREMIER_BLOC } from '../src/shopify/premier-bloc';
import { DROITS } from '../src/offres/offres';
import type { WorkflowRow } from '../src/workflow/store.pg';

/**
 * LA RELECTURE DE SÛRETÉ (plan 2026-12-06, lot 2, tâche 6) : les cas 4 et 5 de « À surveiller », et deux passes qui ne
 * doublent rien. Le traitement est le VRAI (`traiterCommandeWoo`), sur des magasins simulés qui tiennent la réservation
 * comme la base.
 */
const T = 't1';
const ADRESSE = 'https://boutique.exemple.fr';
const BRANCHEE = Date.parse('2026-12-04T09:00:00Z');
const CLES: ClesWoo = { cle: 'ck', secret: 'cs' };
const MAINTENANT = Date.parse('2026-12-06T14:00:00Z');
const RECEPTION = 'r'.repeat(32);

const gmt = (ms: number): string => new Date(ms).toISOString().slice(0, 19);
const commande = (id: number, payee: number, modifiee = payee) => ({
  id, number: String(id), status: 'processing', currency: 'EUR', total: '42.00', date_paid_gmt: gmt(payee),
  date_completed_gmt: null, date_modified_gmt: gmt(modifiee), billing: { first_name: 'Camille', phone: '0633921577', country: 'FR' },
});

class Monde {
  boutique: BoutiqueARelire = {
    tenantId: T, adresse: ADRESSE, cles: CLES, secretWebhooks: 'sec', reception: RECEPTION, webhooks: [11, 12], etat: 'connectee',
    commandesDepuis: BRANCHEE, relueJusqua: null,
  };
  commandes: Array<Record<string, unknown>> = [];
  refusCommandes: RefusWoo | null = null;
  refusWebhooks: RefusWoo | null = null;
  nosWebhooks: WebhookWoo[] = [{ id: 11, topic: 'order.created', status: 'active' }, { id: 12, topic: 'order.updated', status: 'disabled' }];
  reactives: number[] = [];
  crees: string[] = [];
  lectures: Array<{ depuis: string; page: number }> = [];
  issues = new Map<string, string | null>();
  envois: string[] = [];
  emails: Emission[] = [];
  coupures = 0;
  notesWebhooks: number[][] = [];

  async boutiquesBranchees(): Promise<BoutiqueARelire[]> { return this.boutique.etat === 'connectee' ? [{ ...this.boutique }] : []; }
  async noterRelecture(_t: string, jusqua: Date): Promise<void> {
    this.boutique.relueJusqua = Math.max(this.boutique.relueJusqua ?? 0, jusqua.getTime());
  }
  async noterWebhooks(_t: string, ids: readonly number[]): Promise<void> { this.notesWebhooks.push([...ids]); }
  async couper(): Promise<boolean> {
    if (this.boutique.etat === 'coupee') return false;
    this.boutique.etat = 'coupee';
    this.coupures += 1;
    return true;
  }
  // La réservation, comme la base.
  async ligne(_t: string, e: 'commande_payee' | 'commande_expediee') { return { evenement: e, workflowId: `wf-${e}`, actif: true, modifieLe: 'x' }; }
  async reserverEvenement(_t: string, cle: string): Promise<Reservation> {
    if (!this.issues.has(cle)) { this.issues.set(cle, null); return 'nouveau'; }
    return this.issues.get(cle) === null ? 'en_cours' : 'servi';
  }
  async noterIssue(_t: string, cle: string, issue: string): Promise<void> { this.issues.set(cle, issue); }
  async libererEvenement(_t: string, cle: string): Promise<void> { if (this.issues.get(cle) === null) this.issues.delete(cle); }
  async noterDernierEvenement(): Promise<void> { /* rien */ }
  async attestation() { return { coche: true, texte: 'J’atteste…', email: null, le: 'x', adresse: ADRESSE }; }
}

function monter(m: Monde): DepsRelectureWoo {
  const traitement: DepsTraitementWoo = {
    store: m,
    commandes: { lierCommande: async () => undefined },
    ventes: { touches: async () => [], enregistrer: async () => 'enregistree', derniereToucheDuModele: async () => null, derniereCampagneDuModele: async () => null },
    joignabilite: { noterExpedition: async () => undefined },
    envoyer: async (_t, corps) => {
      m.envois.push(String((corps as { idempotencyKey: string }).idempotencyKey));
      return { statut: 201, corps: { sendId: 's', opening: 'whatsapp_template', recipientCount: 1, created: 1, matched: 0, skipped: [], skippedTotal: 0 } };
    },
    filiere: async () => 'api',
    lectures: {
      workflows: {
        getById: async (id: string): Promise<WorkflowRow> => ({
          id, tenantId: T, name: id, rayon: 'woocommerce', draftGraph: null, publishedAt: 'x', createdAt: 'x', updatedAt: 'x',
          graph: { nodes: [{ id: 'depart', type: 'template', position: { x: 0, y: 0 }, data: { [MARQUE_PREMIER_BLOC]: true, templateName: 'wc', language: 'fr', variables: [] } }], edges: [] },
        }),
      },
      indices: { get: async () => [] },
    },
    offres: { offreDe: async () => ({ offre: 'pro', droits: DROITS.pro, retourEnBaseLe: null, agence: null }) },
    ficheParTelephone: async () => 'fiche-1',
    emails: { emettre: async (e) => { m.emails.push(e); return {}; } },
    pageOffre: 'https://console.test/offre',
  };
  return {
    store: m,
    commandesModifiees: async (_a, _c, depuis, page) => {
      m.lectures.push({ depuis: depuis.toISOString(), page });
      if (m.refusCommandes) return m.refusCommandes;
      const apres = m.commandes.filter((c) => Date.parse(`${String(c.date_modified_gmt)}Z`) > depuis.getTime())
        .sort((a, b) => String(a.date_modified_gmt).localeCompare(String(b.date_modified_gmt)));
      const tranche = apres.slice((page - 1) * 2, page * 2);
      return { ok: true, commandes: tranche, derniere: page * 2 >= apres.length };
    },
    webhooks: {
      listerNosWebhooks: async () => (m.refusWebhooks ?? { ok: true, webhooks: m.nosWebhooks }),
      reactiverWebhook: async (_a, _c, id) => { m.reactives.push(id); return { ok: true }; },
      creerWebhook: async (_a, _c, w) => { m.crees.push(w.topic); return { ok: true, id: 99 }; }, nomDuProduit: async () => 'Messaging Me',
    },
    traiter: (b: BoutiqueWoo, c: CommandeWoo, maintenant: number): Promise<ServiceWoo[]> => traiterCommandeWoo(traitement, b, c, maintenant),
    emails: { emettre: async (e) => { m.emails.push(e); return {}; } },
    baseApi: async () => 'https://api.exemple.fr',
    pageIntegrations: 'https://console.exemple.fr/integrations',
  };
}

describe('🔴 cas 4 : deux jours de panne', () => {
  it('le webhook désactivé est réactivé ; payée il y a plus de 6 h : notée sans message ; moins de 6 h : envoyée', async () => {
    const m = new Monde();
    m.commandes = [
      commande(1, MAINTENANT - 2 * 86_400_000), // pendant la panne, il y a deux jours
      commande(2, MAINTENANT - FRAICHEUR_MAX_MS - 60_000),
      commande(3, MAINTENANT - 30 * 60_000),
    ];
    const bilan = await relireBoutiques(monter(m), MAINTENANT);
    expect(m.reactives).toEqual([12]);
    expect(m.crees).toEqual([]);
    expect(m.envois).toEqual([`woocommerce:${ADRESSE}:commande_payee:3`]);
    expect(Object.fromEntries(m.issues)).toEqual({
      [`woocommerce:${ADRESSE}:commande_payee:1`]: 'trop_ancienne',
      [`woocommerce:${ADRESSE}:commande_payee:2`]: 'trop_ancienne',
      [`woocommerce:${ADRESSE}:commande_payee:3`]: 'envoye',
    });
    expect(bilan).toEqual({ boutiques: 1, commandes: 3, coupees: 0, pannes: 0 });
    // La première passe part du branchement (moins la seconde de recouvrement), sur deux pages.
    expect(m.lectures).toEqual([
      { depuis: new Date(BRANCHEE - 1000).toISOString(), page: 1 }, { depuis: new Date(BRANCHEE - 1000).toISOString(), page: 2 },
    ]);
    expect(m.boutique.relueJusqua).toBe(MAINTENANT - 30 * 60_000);
  });

  it('une commande payée avant le branchement : rien, pas même une réservation', async () => {
    const m = new Monde();
    m.commandes = [commande(4, BRANCHEE - 60_000, MAINTENANT - 60_000)];
    await relireBoutiques(monter(m), MAINTENANT);
    expect([m.envois, m.issues.size]).toEqual([[], 0]);
  });

  it('🔴 deux passes successives ne doublent rien, et la seconde repart de la marque', async () => {
    const m = new Monde();
    m.commandes = [commande(5, MAINTENANT - 10 * 60_000)];
    const deps = monter(m);
    await relireBoutiques(deps, MAINTENANT);
    await relireBoutiques(deps, MAINTENANT + 15 * 60_000);
    expect(m.envois).toEqual([`woocommerce:${ADRESSE}:commande_payee:5`]);
    expect(m.lectures.at(-1)).toEqual({ depuis: new Date(MAINTENANT - 10 * 60_000 - 1000).toISOString(), page: 1 });
  });

  it('au plus PAGES_PAR_PASSE pages par passe : la marque garde le reste pour la suivante', async () => {
    const m = new Monde();
    m.commandes = Array.from({ length: PAGES_PAR_PASSE * 2 + 2 }, (_, i) => commande(100 + i, MAINTENANT - 60 * 60_000, MAINTENANT - 60 * 60_000 + i * 1000));
    const deps = monter(m);
    await relireBoutiques(deps, MAINTENANT);
    expect(m.envois).toHaveLength(PAGES_PAR_PASSE * 2);
    await relireBoutiques(deps, MAINTENANT + 1000);
    expect(m.envois).toHaveLength(PAGES_PAR_PASSE * 2 + 2);
  });
});

describe('🔴 la marque ne dépasse jamais une commande à reprendre', () => {
  it('une réservation tenue ailleurs arrête la passe : la marque reste avant elle, la passe suivante la relit', async () => {
    const m = new Monde();
    m.commandes = [commande(7, MAINTENANT - 50 * 60_000), commande(8, MAINTENANT - 40 * 60_000), commande(9, MAINTENANT - 30 * 60_000)];
    m.issues.set(`woocommerce:${ADRESSE}:commande_payee:8`, null); // un webhook la tient
    const deps = monter(m);
    await relireBoutiques(deps, MAINTENANT);
    expect(m.envois).toEqual([`woocommerce:${ADRESSE}:commande_payee:7`]);
    expect(m.boutique.relueJusqua).toBe(MAINTENANT - 50 * 60_000);
    m.issues.set(`woocommerce:${ADRESSE}:commande_payee:8`, 'envoye'); // le webhook a fini
    await relireBoutiques(deps, MAINTENANT + 1000);
    expect(m.envois).toEqual([`woocommerce:${ADRESSE}:commande_payee:7`, `woocommerce:${ADRESSE}:commande_payee:9`]);
    expect(m.boutique.relueJusqua).toBe(MAINTENANT - 30 * 60_000);
  });
});

describe('🔴 cas 5 : des clés révoquées chez le marchand', () => {
  it('un 401 coupe la boutique, prévient les admins UNE fois, et elle n’est plus relue', async () => {
    const m = new Monde();
    m.refusCommandes = { ok: false, cause: 'cles', message: 'refusée' };
    const deps = monter(m);
    expect(await relireBoutiques(deps, MAINTENANT)).toMatchObject({ coupees: 1 });
    await relireBoutiques(deps, MAINTENANT + 15 * 60_000);
    expect(m.coupures).toBe(1);
    expect(m.emails.map((e) => [e.cle, e.a, e.valeurs])).toEqual([
      ['woocommerce_cles_refusees', 'admins', { boutique: ADRESSE, lien_integrations: 'https://console.exemple.fr/integrations' }],
    ]);
    expect(m.lectures).toHaveLength(1);
  });

  it('les webhooks refusés en 401 coupent aussi, avant toute lecture de commandes', async () => {
    const m = new Monde();
    m.refusWebhooks = { ok: false, cause: 'cles', message: 'refusée' };
    await relireBoutiques(monter(m), MAINTENANT);
    expect([m.coupures, m.lectures.length]).toEqual([1, 0]);
  });

  it('🔴 un 403 (un pare-feu, une extension de sécurité) ne coupe jamais un client : une panne, la marque reste', async () => {
    const m = new Monde();
    m.refusCommandes = { ok: false, cause: 'droits', message: 'interdit' };
    expect(await relireBoutiques(monter(m), MAINTENANT)).toMatchObject({ coupees: 0, pannes: 1 });
    expect([m.coupures, m.emails.length, m.boutique.relueJusqua]).toEqual([0, 0, null]);
  });

  it('une panne (la boutique ne répond pas) ne coupe rien et laisse la marque', async () => {
    const m = new Monde();
    m.refusCommandes = { ok: false, cause: 'panne', message: 'délai dépassé' };
    expect(await relireBoutiques(monter(m), MAINTENANT)).toEqual({ boutiques: 1, commandes: 0, coupees: 0, pannes: 1 });
    expect([m.coupures, m.boutique.relueJusqua, m.emails.length]).toEqual([0, null, 0]);
  });
});

describe('nos webhooks', () => {
  it('🔴 une liste illisible (la boutique ne répond pas) ne crée rien : sinon chaque panne doublerait nos webhooks', async () => {
    const m = new Monde();
    m.refusWebhooks = { ok: false, cause: 'panne', message: 'délai dépassé' };
    await relireBoutiques(monter(m), MAINTENANT);
    expect([m.crees, m.reactives, m.notesWebhooks, m.coupures]).toEqual([[], [], [], 0]);
  });

  it('un webhook disparu est recréé, et la liste notée', async () => {
    const m = new Monde();
    m.nosWebhooks = [{ id: 11, topic: 'order.created', status: 'active' }];
    await relireBoutiques(monter(m), MAINTENANT);
    expect(m.crees).toEqual(['order.updated']);
    expect(m.notesWebhooks).toEqual([[11, 99]]);
  });
});
