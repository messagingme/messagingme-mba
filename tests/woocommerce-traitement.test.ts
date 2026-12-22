import { describe, it, expect } from 'vitest';
import { cleDEnvoi, traiterCommandeWoo, FRAICHEUR_MAX_MS, type BoutiqueWoo, type DepsTraitementWoo } from '../src/woocommerce/traitement';
import { lireCommandeWoo, type CommandeWoo } from '../src/woocommerce/commande';
import type { Reservation } from '../src/shopify/store.pg';
import type { Emission } from '../src/emails-produit/emission';
import type { RapportEnvoi, ResultatEnvoiPublic } from '../src/api/envoi-public';
import type { Touche } from '../src/shopify/attribution';
import type { VenteAEnregistrer } from '../src/shopify/ventes.pg';
import type { DetailsCommande } from '../src/shopify/store.pg';
import { MARQUE_PREMIER_BLOC } from '../src/shopify/premier-bloc';
import type { ParamHint } from '../src/crm/template-hints.pg';
import { DROITS } from '../src/offres/offres';
import type { OffreEspace } from '../src/offres/offre.pg';
import type { WorkflowRow } from '../src/workflow/store.pg';
import type { AutomationWoo } from '../web/lib/partage/woocommerce-messages';

/**
 * LE TRAITEMENT D'UNE COMMANDE WOOCOMMERCE (plan 2026-12-06, lot 2, tâche 4) : les cas 1, 2 et 4 de « À surveiller ».
 * Aucun envoi réel : l'envoi public est simulé. Les faux sont des CLASSES dont les méthodes lisent `this`, passées
 * entières, comme les vrais magasins.
 */

const T = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';
const ADRESSE = 'https://boutique.exemple.fr';
const PAYEE = Date.parse('2026-12-06T14:00:00Z');
const MAINTENANT = PAYEE + 10 * 60_000;
const BOUTIQUE: BoutiqueWoo = { tenantId: T, adresse: ADRESSE, etat: 'connectee', commandesDepuis: PAYEE - 86_400_000 };

const corps = (x: Record<string, unknown> = {}): CommandeWoo => lireCommandeWoo({
  id: 57, number: '57', status: 'processing', currency: 'EUR', total: '42.00',
  date_paid_gmt: '2026-12-06T14:00:00', date_completed_gmt: null,
  billing: { first_name: 'Camille', phone: '06 33 92 15 77', country: 'FR' }, shipping: null, line_items: [],
  ...x,
})!;

/** Le magasin WooCommerce, avec ses VRAIES règles de réservation (une clé ne sert qu'une fois). */
class FauxStore {
  readonly issues = new Map<string, string | null>();
  readonly liberes: string[] = [];
  attestee: { coche: boolean; adresse: string } | null = { coche: true, adresse: ADRESSE };
  constructor(private readonly allumees: ReadonlySet<AutomationWoo>, private readonly reservationForcee?: Reservation) {}
  async attestation() {
    return this.attestee === null ? null : { ...this.attestee, texte: 'J’atteste…', email: null, le: '2026-12-06T09:00:00.000Z' };
  }
  async ligne(_t: string, e: AutomationWoo) {
    return { evenement: e, workflowId: `wf-${e}`, actif: this.allumees.has(e), modifieLe: '2026-12-06T00:00:00.000Z' };
  }
  async reserverEvenement(_t: string, cle: string): Promise<Reservation> {
    if (this.reservationForcee) return this.reservationForcee;
    if (!this.issues.has(cle)) { this.issues.set(cle, null); return 'nouveau'; }
    return this.issues.get(cle) === null ? 'en_cours' : 'servi';
  }
  async noterIssue(_t: string, cle: string, issue: string): Promise<void> { this.issues.set(cle, issue); }
  async libererEvenement(_t: string, cle: string): Promise<void> {
    this.liberes.push(cle);
    if (this.issues.get(cle) === null) this.issues.delete(cle);
  }
  async noterDernierEvenement(): Promise<void> { /* rien */ }
}

class FauxCommandes {
  readonly liees: Array<[string, string, string | null, string, DetailsCommande | undefined]> = [];
  async lierCommande(t: string, id: string, client: string | null, contact: string, d?: DetailsCommande): Promise<void> {
    this.liees.push([t, id, client, contact, d]);
  }
}

class FauxVentes {
  readonly enregistrees: VenteAEnregistrer[] = [];
  /** Les lectures par modèle demandées (la preuve par UTM) : `[fiche ou null, modèle]`. */
  readonly parModele: Array<[string | null, string]> = [];
  constructor(private readonly t: Touche[] = [], private readonly parModeleRend: Record<string, Touche> = {}) {}
  async touches(): Promise<Touche[]> { return this.t; }
  async enregistrer(_t: string, v: VenteAEnregistrer): Promise<'enregistree' | 'deja'> { this.enregistrees.push(v); return 'enregistree'; }
  async derniereToucheDuModele(_t: string, contactId: string, modele: string): Promise<Touche | null> {
    this.parModele.push([contactId, modele]);
    return this.parModeleRend[`${contactId}:${modele}`] ?? null;
  }
  async derniereCampagneDuModele(_t: string, modele: string): Promise<Touche | null> {
    this.parModele.push([null, modele]);
    return this.parModeleRend[`campagne:${modele}`] ?? null;
  }
}

/** Les métadonnées que WooCommerce note sur une commande venue d'une visite marquée (mesuré le 2026-12-07). */
const utm = (source: string, medium: string, campaign: string) => ({ meta_data: [
  { id: 11, key: '_wc_order_attribution_source_type', value: 'utm' },
  { id: 12, key: '_wc_order_attribution_utm_source', value: source },
  { id: 13, key: '_wc_order_attribution_utm_medium', value: medium },
  { id: 14, key: '_wc_order_attribution_utm_campaign', value: campaign },
] });

const scenario = (e: AutomationWoo, suite: boolean): WorkflowRow => ({
  id: `wf-${e}`, tenantId: T, name: e, rayon: 'woocommerce', draftGraph: null,
  publishedAt: '2026-12-06T00:00:00.000Z', createdAt: '2026-12-06T00:00:00.000Z', updatedAt: '2026-12-06T00:00:00.000Z',
  graph: {
    nodes: [
      {
        id: 'depart', type: 'template', position: { x: 0, y: 0 },
        data: {
          [MARQUE_PREMIER_BLOC]: true, templateName: `wc_${e}`, language: 'fr', templateButtons: suite ? [{ type: 'QUICK_REPLY', text: 'Oui' }] : [],
          variables: ['first_name', 'order_number', 'order_total'].map((key, i) => ({ position: i + 1, source: { type: 'variable', key } })),
        },
      },
      ...(suite ? [{ id: 'suite', type: 'template' as const, position: { x: 0, y: 1 }, data: {} }] : []),
    ],
    edges: suite ? [{ id: 'e1', source: 'depart', target: 'suite', sourceHandle: 'btn:0' }] : [],
  },
});
class FauxScenarios {
  constructor(private readonly suite: boolean, private readonly rayon: WorkflowRow['rayon'] = 'woocommerce') {}
  async getById(id: string, t: string): Promise<WorkflowRow | null> {
    if (t !== T) return null;
    const e = id.replace('wf-', '') as AutomationWoo;
    return { ...scenario(e, this.suite), rayon: this.rayon };
  }
}
class FauxIndices { async get(): Promise<ParamHint[]> { return []; } }
class FauxOffres { async offreDe(): Promise<OffreEspace> { return { offre: 'pro', droits: DROITS.pro, retourEnBaseLe: null, agence: null }; } }

const rapport = (over: Partial<RapportEnvoi> = {}): RapportEnvoi => ({
  sendId: 's1', opening: 'whatsapp_template', recipientCount: 1, created: 1, matched: 0, skipped: [], skippedTotal: 0, ...over,
});

function monter(o: {
  allumees?: AutomationWoo[]; reponse?: ResultatEnvoiPublic; envoyerLeve?: boolean; suite?: boolean; reservation?: Reservation;
  ventes?: FauxVentes; rayon?: WorkflowRow['rayon'];
} = {}) {
  const store = new FauxStore(new Set(o.allumees ?? ['commande_payee', 'commande_expediee']), o.reservation);
  const commandes = new FauxCommandes();
  const ventes = o.ventes ?? new FauxVentes();
  const envois: Array<{ corps: Record<string, unknown>; options: Record<string, unknown> }> = [];
  const emails: Emission[] = [];
  const expeditions: Array<[string, string, string | undefined]> = [];
  const deps: DepsTraitementWoo = {
    store, commandes, ventes,
    joignabilite: { noterExpedition: async (t, id, le) => { expeditions.push([t, id, le?.toISOString()]); } },
    envoyer: async (_t, c, _compter, options) => {
      envois.push({ corps: c as Record<string, unknown>, options: options as unknown as Record<string, unknown> });
      if (o.envoyerLeve) throw new Error('panne');
      return o.reponse ?? { statut: 201, corps: rapport() };
    },
    filiere: async () => 'api',
    lectures: { workflows: new FauxScenarios(o.suite === true, o.rayon), indices: new FauxIndices() },
    offres: new FauxOffres(),
    ficheParTelephone: async (_t, e164) => (e164 === '+33633921577' ? 'fiche-1' : null),
    emails: { emettre: async (e) => { emails.push(e); return {}; } },
    pageOffre: 'https://console.test/offre',
  };
  return { deps, store, commandes, ventes, envois, emails, expeditions };
}

describe('🔴 cas 1 : la même commande livrée plusieurs fois', () => {
  it('order.created, deux order.updated, puis la relecture : UN seul message', async () => {
    const m = monter({ allumees: ['commande_payee'] });
    const c = corps();
    const issues = [];
    for (let i = 0; i < 4; i += 1) issues.push(await traiterCommandeWoo(m.deps, BOUTIQUE, c, MAINTENANT + i * 1000));
    expect(m.envois).toHaveLength(1);
    expect(issues.map((x) => x[0]?.issue)).toEqual(['envoye', 'deja_servie', 'deja_servie', 'deja_servie']);
  });

  it('un autre traitement tient la réservation : à réessayer, rien ne part', async () => {
    const m = monter({ reservation: 'en_cours' });
    expect(await traiterCommandeWoo(m.deps, BOUTIQUE, corps(), MAINTENANT)).toEqual([{ automation: 'commande_payee', issue: 'a_reessayer' }]);
    expect(m.envois).toEqual([]);
  });
});

describe('🔴 cas 2 : un produit numérique, payé et terminé au même instant', () => {
  const numerique = () => corps({ status: 'completed', date_completed_gmt: '2026-12-06T14:00:00' });

  it('chacune des deux automations part une fois, sous sa propre clé', async () => {
    const m = monter();
    const r = await traiterCommandeWoo(m.deps, BOUTIQUE, numerique(), MAINTENANT);
    expect(r).toEqual([{ automation: 'commande_payee', issue: 'envoye' }, { automation: 'commande_expediee', issue: 'envoye' }]);
    expect(m.envois.map((e) => e.corps.idempotencyKey)).toEqual([
      `woocommerce:${ADRESSE}:commande_payee:57`, `woocommerce:${ADRESSE}:commande_expediee:57`,
    ]);
    await traiterCommandeWoo(m.deps, BOUTIQUE, numerique(), MAINTENANT + 1000);
    expect(m.envois).toHaveLength(2);
  });

  it('chacune selon son interrupteur : l’expédiée éteinte ne part pas et n’écrit rien', async () => {
    const m = monter({ allumees: ['commande_payee'] });
    const r = await traiterCommandeWoo(m.deps, BOUTIQUE, numerique(), MAINTENANT);
    expect(r).toEqual([{ automation: 'commande_payee', issue: 'envoye' }, { automation: 'commande_expediee', issue: 'ligne_eteinte' }]);
    expect([...m.store.issues.keys()]).toEqual([`woocommerce:${ADRESSE}:commande_payee:57`]);
  });
});

describe('🔴 cas 4 : le temps', () => {
  it('payée il y a plus de 6 heures (une panne de deux jours) : notée sans message, et jamais envoyée ensuite', async () => {
    const m = monter();
    const tard = PAYEE + FRAICHEUR_MAX_MS + 60_000;
    expect(await traiterCommandeWoo(m.deps, BOUTIQUE, corps(), tard)).toEqual([{ automation: 'commande_payee', issue: 'trop_ancienne' }]);
    expect(m.envois).toEqual([]);
    expect(m.ventes.enregistrees).toEqual([]);
    expect(await traiterCommandeWoo(m.deps, BOUTIQUE, corps(), MAINTENANT)).toEqual([{ automation: 'commande_payee', issue: 'deja_servie' }]);
  });

  it('payée il y a moins de 6 heures : elle part', async () => {
    const m = monter();
    expect(await traiterCommandeWoo(m.deps, BOUTIQUE, corps(), PAYEE + FRAICHEUR_MAX_MS - 60_000)).toEqual([{ automation: 'commande_payee', issue: 'envoye' }]);
  });

  it('payée avant le branchement : rien, pas même une réservation ; son expédition non plus', async () => {
    const m = monter();
    const b = { ...BOUTIQUE, commandesDepuis: PAYEE + 1 };
    const r = await traiterCommandeWoo(m.deps, b, corps({ status: 'completed', date_completed_gmt: '2026-12-06T18:00:00' }), PAYEE + 5 * 3_600_000);
    expect(r).toEqual([{ automation: 'commande_payee', issue: 'avant_branchement' }, { automation: 'commande_expediee', issue: 'avant_branchement' }]);
    expect([m.envois, [...m.store.issues.keys()], m.commandes.liees]).toEqual([[], [], []]);
  });
});

describe('les garde-fous', () => {
  it('une boutique débranchée : rien du tout', async () => {
    const m = monter();
    expect(await traiterCommandeWoo(m.deps, { ...BOUTIQUE, etat: 'coupee' }, corps(), MAINTENANT)).toEqual([]);
    expect([m.envois, m.commandes.liees, m.ventes.enregistrees]).toEqual([[], [], []]);
  });

  it('🔴 une ligne allumée sans attestation pour CETTE adresse (une autre boutique de l’espace, une attestation retirée) : rien', async () => {
    for (const attestee of [null, { coche: true, adresse: 'https://ancienne.exemple.fr' }, { coche: false, adresse: ADRESSE }]) {
      const m = monter();
      m.store.attestee = attestee;
      expect(await traiterCommandeWoo(m.deps, BOUTIQUE, corps(), MAINTENANT), JSON.stringify(attestee)).toEqual([{ automation: 'commande_payee', issue: 'sans_attestation' }]);
      expect([m.envois, [...m.store.issues.keys()]]).toEqual([[], []]);
    }
  });

  it('une ligne éteinte : rien ne s’écrit pour elle', async () => {
    const m = monter({ allumees: [] });
    expect(await traiterCommandeWoo(m.deps, BOUTIQUE, corps(), MAINTENANT)).toEqual([{ automation: 'commande_payee', issue: 'ligne_eteinte' }]);
    expect([m.envois, [...m.store.issues.keys()]]).toEqual([[], []]);
  });

  it('🔴 une panne de l’envoi libère la réservation : la livraison suivante repart', async () => {
    const m = monter({ envoyerLeve: true });
    expect(await traiterCommandeWoo(m.deps, BOUTIQUE, corps(), MAINTENANT)).toEqual([{ automation: 'commande_payee', issue: 'a_reessayer' }]);
    expect(m.store.liberes).toEqual([`woocommerce:${ADRESSE}:commande_payee:57`]);
    expect(m.store.issues.size).toBe(0);
  });

  it('sans téléphone : l’issue est notée, rien ne part', async () => {
    const m = monter();
    const r = await traiterCommandeWoo(m.deps, BOUTIQUE, corps({ billing: { first_name: 'A', country: 'FR' } }), MAINTENANT);
    expect(r).toEqual([{ automation: 'commande_payee', issue: 'sans_telephone' }]);
    expect(m.envois).toEqual([]);
  });

  it('🔴 un scénario d’un autre rayon sous cet identifiant n’est pas celui de la ligne : rien ne part', async () => {
    const m = monter({ rayon: 'shopify' });
    expect(await traiterCommandeWoo(m.deps, BOUTIQUE, corps(), MAINTENANT)).toEqual([{ automation: 'commande_payee', issue: 'premier_message_absent' }]);
    expect(m.envois).toEqual([]);
  });

  it('la limite de contacts prévient les admins, sous la clé WooCommerce', async () => {
    const m = monter({ reponse: { statut: 201, corps: rapport({ recipientCount: 0, skipped: [{ index: 0, reason: 'plan_limit_reached' }], skippedTotal: 1 }) } });
    expect(await traiterCommandeWoo(m.deps, BOUTIQUE, corps(), MAINTENANT)).toEqual([{ automation: 'commande_payee', issue: 'limite_contacts' }]);
    expect(m.emails.map((e) => [e.cle, e.valeurs.boutique])).toEqual([['woocommerce_limite_contacts', ADRESSE]]);
  });
});

describe('ce que l’envoi porte', () => {
  it('🔴 la fiche née de WooCommerce, consentante sur la foi de l’attestation, une ligne de Campagnes nommée, toutes les données', async () => {
    const m = monter({ allumees: ['commande_payee'] });
    await traiterCommandeWoo(m.deps, BOUTIQUE, corps(), MAINTENANT);
    const e = m.envois[0]!;
    expect(e.options).toMatchObject({ neeDe: 'woocommerce', nom: 'WooCommerce · commande payée · #57', sansCampagneVide: true });
    expect(e.options.parcoursEvenement).toBeUndefined();
    expect(e.corps).toMatchObject({
      target: { template: { name: 'wc_commande_payee', language: 'fr' } },
      recipients: [{ phone: '+33633921577', consent: 'opted_in', consentSource: `woocommerce:${ADRESSE}`,
        variables: { first_name: 'Camille', order_number: '#57', order_total: '42,00 €' } }],
    });
  });

  it('un prénom absent prend son mot de secours', async () => {
    const m = monter({ allumees: ['commande_payee'] });
    await traiterCommandeWoo(m.deps, BOUTIQUE, corps({ billing: { phone: '0633921577', country: 'FR' } }), MAINTENANT);
    expect((m.envois[0]!.corps.recipients as Array<{ variables: Record<string, string> }>)[0]!.variables.first_name).toBe('à vous');
  });

  it('un bloc avec une suite pose le pont d’un parcours WooCommerce, sur l’origine de la commande', async () => {
    const m = monter({ allumees: ['commande_payee'], suite: true });
    await traiterCommandeWoo(m.deps, BOUTIQUE, corps(), MAINTENANT);
    expect(m.envois[0]!.options.parcoursEvenement).toMatchObject({
      type: 'evenement_woocommerce', workflowId: 'wf-commande_payee', noeudId: 'depart', origine: `woocommerce:${ADRESSE}:commande_payee:57`,
    });
  });

  it('une adresse très longue : la clé d’envoi devient une empreinte de 255 caractères au plus', () => {
    const longue = `woocommerce:https://${'a'.repeat(280)}.fr:commande_payee:57`;
    expect(cleDEnvoi(longue).length).toBeLessThanOrEqual(255);
    expect(cleDEnvoi(longue)).toMatch(/^woocommerce:[a-f0-9]{64}$/);
    expect(cleDEnvoi('woocommerce:https://b.fr:commande_payee:57')).toBe('woocommerce:https://b.fr:commande_payee:57');
  });
});

describe('la commande et la vente', () => {
  it('la commande rejoint la fiche (identifiant préfixé), et la vente prend la dernière touche de la fenêtre', async () => {
    const touche: Touche = { source: 'campagne', le: new Date(PAYEE - 3_600_000), campaignId: 'k1', modele: 'promo', lanceScenario: false };
    const m = monter({ allumees: [], ventes: new FauxVentes([touche]) });
    await traiterCommandeWoo(m.deps, BOUTIQUE, corps(), MAINTENANT);
    expect(m.commandes.liees.map((l) => [l[1], l[2], l[3]])).toEqual([['wc:57', null, 'fiche-1']]);
    expect(m.ventes.enregistrees).toEqual([expect.objectContaining({
      commandeId: 'wc:57', contactId: 'fiche-1', montant: '42.00', devise: 'EUR', source: 'campagne', campaignId: 'k1', preuve: null,
    })]);
  });

  it('un numéro sans fiche : ni commande écrite ni vente (aucune fiche n’est créée pour elles)', async () => {
    const m = monter({ allumees: [] });
    await traiterCommandeWoo(m.deps, BOUTIQUE, corps({ billing: { first_name: 'A', phone: '0712345678', country: 'FR' } }), MAINTENANT);
    expect([m.commandes.liees, m.ventes.enregistrees]).toEqual([[], []]);
  });

  it('🔴 lot 3 : nos UTM sur la commande PROUVENT la vente, au modèle qu’ils nomment, même hors de la fenêtre', async () => {
    const recente: Touche = { source: 'campagne', le: new Date(PAYEE - 3_600_000), campaignId: 'k1', modele: 'promo', lanceScenario: false };
    const prouvee: Touche = { source: 'campagne', le: new Date(PAYEE - 20 * 86_400_000), campaignId: 'k-noel', modele: 'noel', lanceScenario: false };
    const m = monter({ allumees: [], ventes: new FauxVentes([recente], { 'fiche-1:noel': prouvee }) });
    await traiterCommandeWoo(m.deps, BOUTIQUE, corps(utm('whatsapp', 'messagingme', 'noel')), MAINTENANT);
    expect(m.ventes.parModele).toEqual([['fiche-1', 'noel']]);
    expect(m.ventes.enregistrees).toEqual([expect.objectContaining({ commandeId: 'wc:57', contactId: 'fiche-1', campaignId: 'k-noel', preuve: 'utm' })]);
  });

  it('🔴 lot 3 : les UTM d’un autre outil ne prouvent rien ; la vente reste à la dernière touche de la fenêtre', async () => {
    const recente: Touche = { source: 'campagne', le: new Date(PAYEE - 3_600_000), campaignId: 'k1', modele: 'promo', lanceScenario: false };
    const m = monter({ allumees: [], ventes: new FauxVentes([recente]) });
    await traiterCommandeWoo(m.deps, BOUTIQUE, corps(utm('facebook', 'cpc', 'noel')), MAINTENANT);
    expect(m.ventes.parModele).toEqual([]);
    expect(m.ventes.enregistrees).toEqual([expect.objectContaining({ campaignId: 'k1', preuve: null })]);
  });

  it('🔴 lot 3 : sans fiche, nos UTM prouvent la dernière CAMPAGNE du modèle, la vente sans contact ; sans campagne, rien', async () => {
    const campagne: Touche = { source: 'campagne', le: new Date(PAYEE - 86_400_000), campaignId: 'k-noel', modele: 'noel', lanceScenario: false };
    const sansFiche = corps({ billing: { first_name: 'A', phone: '0712345678', country: 'FR' }, ...utm('whatsapp', 'messagingme', 'noel') });
    const m = monter({ allumees: [], ventes: new FauxVentes([], { 'campagne:noel': campagne }) });
    await traiterCommandeWoo(m.deps, BOUTIQUE, sansFiche, MAINTENANT);
    expect(m.commandes.liees).toEqual([]);
    expect(m.ventes.enregistrees).toEqual([expect.objectContaining({ commandeId: 'wc:57', contactId: null, campaignId: 'k-noel', preuve: 'utm' })]);
    const rien = monter({ allumees: [], ventes: new FauxVentes() });
    await traiterCommandeWoo(rien.deps, BOUTIQUE, sansFiche, MAINTENANT);
    expect(rien.ventes.enregistrees).toEqual([]);
  });

  it('lot 3 : une commande « Terminée » note son expédition à sa date de fin, interrupteurs éteints compris ; payée seulement, non', async () => {
    const m = monter({ allumees: [] });
    await traiterCommandeWoo(m.deps, BOUTIQUE, corps({ status: 'completed', date_completed_gmt: '2026-12-06T15:30:00' }), MAINTENANT);
    expect(m.expeditions).toEqual([[T, 'wc:57', '2026-12-06T15:30:00.000Z']]);
    const payee = monter({ allumees: [] });
    await traiterCommandeWoo(payee.deps, BOUTIQUE, corps(), MAINTENANT);
    expect(payee.expeditions).toEqual([]);
  });

  it('🔴 essai réel du lot 3 : une commande au paiement à la livraison reçoit sa confirmation ; créée avant le branchement, rien', async () => {
    const cod = { status: 'processing', date_paid_gmt: null, date_created_gmt: '2026-12-06T14:00:00' };
    const m = monter({ allumees: ['commande_payee'] });
    expect(await traiterCommandeWoo(m.deps, BOUTIQUE, corps(cod), MAINTENANT)).toEqual([{ automation: 'commande_payee', issue: 'envoye' }]);
    const avant = monter({ allumees: ['commande_payee'] });
    expect(await traiterCommandeWoo(avant.deps, { ...BOUTIQUE, commandesDepuis: PAYEE + 1 }, corps(cod), MAINTENANT))
      .toEqual([{ automation: 'commande_payee', issue: 'avant_branchement' }]);
    expect(avant.envois).toEqual([]);
  });
});
