import { describe, it, expect, vi } from 'vitest';
import { lienDeSuivi, traiterWebhookShopify, type BoutiqueRecue, type DepsTraitementShopify } from '../src/shopify/traitement';
import { envoyerShopify, noterIssueShopify, pontDuPremierBloc, variablesDuDestinataire, type EnvoyerPublic } from '../src/shopify/envoi';
import type { Reservation } from '../src/shopify/store.pg';
import type { Emission } from '../src/emails-produit/emission';
import { COMPTEUR_ENVOI_REFUSE, type RapportEnvoi, type ResultatEnvoiPublic } from '../src/api/envoi-public';
import { VALEUR_VARIABLE_MAX } from '../src/api/variables';
import type { Filiere } from '../src/application/comptes';
import type { Touche } from '../src/shopify/attribution';
import type { ClassementTelephone, DonneeShopify, EvenementShopify } from '../src/shopify/donnees';
import { MARQUE_PREMIER_BLOC } from '../src/shopify/premier-bloc';
import type { ParamHint } from '../src/crm/template-hints.pg';
import { DROITS } from '../src/offres/offres';
import type { OffreEspace } from '../src/offres/offre.pg';
import { ORIGINE_MAX } from '../src/workflow/evenement';
import type { WorkflowNode } from '../src/workflow/graph';
import type { WorkflowRow } from '../src/workflow/store.pg';
import type { VenteAEnregistrer } from '../src/shopify/ventes.pg';
import { DELAI_PREUVE_MS, type JobPreuve } from '../src/shopify/preuve-utm';

/**
 * LE TRAITEMENT D'UN WEBHOOK SHOPIFY VÉRIFIÉ, ET SON ENVOI (plan 2026-10-21, lot 1).
 *
 * 🔴 Ce qui se joue : un message parti ne se rappelle pas. Un webhook rejoué qui renverrait, un STOP ignoré, une fiche
 * créée pour un événement sans message (elle compterait dans la limite de l'offre) : aucun ne lève d'exception. Aucun
 * envoi réel ici, l'envoi public est simulé (le STOP face au consentement écrit : `tests/v1-sends.test.ts`, par le vrai
 * cycle).
 */

const T = '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01';
const BOUTIQUE: BoutiqueRecue = { tenantId: T, domaine: 'b.myshopify.com', etat: 'connectee', pays: 'FR', devise: 'EUR', origine: 'claude_code', pause: false };

/**
 * Le faux store des ventes (plan 2026-10-28, tâche 4). Une CLASSE dont les méthodes lisent `this` : un câblage qui les
 * détacherait de leur objet échouerait ici comme en production (règle du store injecté, CLAUDE.md).
 */
class FauxVentes {
  enregistrees: VenteAEnregistrer[] = [];
  anonymisees: string[][] = [];
  jetons: string[] = [];
  lectures: Array<{ depuis: Date; jusqua: Date; filiereApplication: boolean }> = [];
  constructor(private readonly o: { touches?: Touche[]; panier?: { relanceLe: Date } | null; leve?: boolean } = {}) {}
  async touches(_t: string, _c: string, depuis: Date, jusqua: Date, filiereApplication: boolean): Promise<Touche[]> {
    if (this.o.leve) throw new Error('base indisponible');
    this.lectures.push({ depuis, jusqua, filiereApplication });
    return this.o.touches ?? [];
  }
  async derniereToucheDuModele(): Promise<Touche | null> { return null; }
  async panierRelance(_t: string, jeton: string): Promise<{ relanceLe: Date } | null> {
    this.jetons.push(jeton);
    return this.o.panier ?? null;
  }
  async enregistrer(_t: string, v: VenteAEnregistrer): Promise<'enregistree' | 'deja'> {
    this.enregistrees.push(v);
    return 'enregistree';
  }
  async anonymiserCommandes(_t: string, ids: readonly string[]): Promise<number> {
    this.anonymisees.push([...ids]);
    return ids.length;
  }
}

/**
 * Le faux store de la joignabilité (segments Shopify enrichis, lot 2b) : une CLASSE dont les méthodes lisent `this`,
 * comme le vrai. `leve` : chaque écriture tombe en panne, comme sur une base où la migration 0310 n'est pas passée.
 */
class FauxJoignabilite {
  commandes: Array<[string, string, ClassementTelephone, boolean]> = [];
  expeditions: Array<[string, string]> = [];
  envois: Array<[string, string, string]> = [];
  effacees: string[][] = [];
  constructor(private readonly leve = false) {}
  private panne(): void {
    if (this.leve) throw new Error('relation "shopify_joignabilite" does not exist');
  }
  async noterCommande(t: string, commande: string, classement: ClassementTelephone, test: boolean): Promise<void> {
    this.panne();
    this.commandes.push([t, commande, classement, test]);
  }
  async noterExpedition(t: string, commande: string): Promise<void> {
    this.panne();
    this.expeditions.push([t, commande]);
  }
  async noterEnvoi(t: string, campagne: string, commande: string): Promise<void> {
    this.panne();
    this.envois.push([t, campagne, commande]);
  }
  async effacerCommandes(_t: string, ids: readonly string[]): Promise<void> {
    this.panne();
    this.effacees.push([...ids]);
  }
}

const commande = (over: Record<string, unknown> = {}) => ({
  id: 1002, name: '#1002', checkout_token: 'ck', customer: { id: 77, phone: null, first_name: 'Julien' },
  order_status_url: 'https://b.myshopify.com/1/orders/x/authenticate?key=k',
  shipping_address: { first_name: 'Julien', phone: '+33633921577', country_code: 'FR' },
  total_price_set: { presentment_money: { amount: '12.00', currency_code: 'EUR' } },
  ...over,
});
const expedition = { id: 5001, order_id: 1002, name: '#1002.1', tracking_company: 'Colissimo', tracking_number: '6A1', tracking_url: 'https://suivi/6A1', destination: { first_name: 'Julien', phone: '+33633921577', country_code: 'FR' } };

/** `commande()` ne porte aucune ligne (segments, lot 3) : le détail en porte une liste vide, sans troncature. */
const SANS_LIGNES = { lignes: [], tronquees: false };
/** Ce que dit le paiement de `commande()` : ni `processed_at` (la réception date), ni montant de boutique lisible. */
const SANS_MONTANT = { payeeLe: new Date('2026-10-21T10:00:00Z'), montant: null, devise: null, test: false, lignes: SANS_LIGNES };

/**
 * Un message branché, au sens de ces tests (lot 5 du menu « Scénario ») : la LIGNE de l'événement, et le PREMIER BLOC de
 * son scénario publié du rayon `shopify`, un template dont les variables sont rangées sur le bloc, position par position.
 * `suite` : une flèche part du bloc (le pont peut alors se poser). `modele: null` : un template pas encore écrit.
 */
interface MessageDeTest {
  evenement: EvenementShopify;
  modele: string | null;
  langue: string;
  variables: DonneeShopify[];
  actif: boolean;
  suite?: boolean;
}

const MESSAGE: MessageDeTest = {
  evenement: 'order_paid', modele: 'commande_payee', langue: 'fr', variables: ['first_name', 'order_number', 'order_status_url'], actif: true,
};

const scenarioDe = (m: MessageDeTest): WorkflowRow => {
  const depart: WorkflowNode = {
    id: 'depart', type: 'template', position: { x: 0, y: 0 },
    data: {
      [MARQUE_PREMIER_BLOC]: true,
      ...(m.modele !== null ? { templateName: m.modele, language: m.langue } : {}),
      templateButtons: m.suite ? [{ type: 'QUICK_REPLY', text: 'Oui' }] : [],
      variables: m.variables.map((key, i) => ({ position: i + 1, source: { type: 'variable', key } })),
    },
  };
  const suite: WorkflowNode = { id: 'suite', type: 'template', position: { x: 0, y: 1 }, data: { templateName: 'merci', language: 'fr' } };
  return {
    id: `wf-${m.evenement}`, tenantId: T, name: m.evenement, rayon: 'shopify', draftGraph: null,
    publishedAt: '2026-11-19T00:00:00.000Z', createdAt: '2026-11-19T00:00:00.000Z', updatedAt: '2026-11-19T00:00:00.000Z',
    graph: m.suite
      ? { nodes: [depart, suite], edges: [{ id: 'e1', source: 'depart', target: 'suite', sourceHandle: 'btn:0' }] }
      : { nodes: [depart], edges: [] },
  };
};

/** Les faux des magasins injectés : des CLASSES dont les méthodes lisent `this`, comme les vrais, passés ENTIERS. */
class FauxScenarios {
  constructor(private readonly parId: ReadonlyMap<string, WorkflowRow>) {}
  async getById(id: string, tenantId: string): Promise<WorkflowRow | null> {
    return tenantId === T ? this.parId.get(id) ?? null : null;
  }
}
class FauxIndices {
  private readonly indices: ParamHint[] = [];
  async get(): Promise<ParamHint[]> { return this.indices; }
}
class FauxOffres {
  lus = 0;
  constructor(private readonly offre: 'base' | 'pro') {}
  async offreDe(): Promise<OffreEspace> {
    this.lus += 1;
    return { offre: this.offre, droits: DROITS[this.offre], retourEnBaseLe: null, agence: null };
  }
}
type CibleArret = { origine: string } | { prefixe: string; waId?: string } | { workflowIds: readonly string[] };
class FauxParcours {
  arrets: CibleArret[] = [];
  constructor(private readonly ordre: string[], private readonly leve: boolean) {}
  async arreterParcours(_t: string, cible: CibleArret, _motif: string): Promise<number> {
    this.ordre.push('arret');
    if (this.leve) throw new Error('base indisponible');
    this.arrets.push(cible);
    return 0;
  }
}

const rapport = (over: Partial<RapportEnvoi> = {}): RapportEnvoi => ({
  sendId: 's1', opening: 'whatsapp_template', recipientCount: 1, created: 1, matched: 0, skipped: [], skippedTotal: 0, ...over,
});

function monter(o: {
  messages?: MessageDeTest[]; reservation?: Reservation; reponse?: ResultatEnvoiPublic; envoyerLeve?: boolean;
  filiere?: Filiere | null; ventes?: FauxVentes; programmerLeve?: boolean;
  /** L'offre de l'espace : `pro` par défaut (la fonction `scenarios`), `base` pour la Free. */
  offre?: 'base' | 'pro';
  /** L'arrêt des parcours en panne. */
  arretLeve?: boolean;
  joignabilite?: FauxJoignabilite;
  /** L'écriture du lien de suivi en panne. */
  lienLeve?: boolean;
  /** Lot 6d : l'écriture des étiquettes d'un webhook en panne. */
  etiquettesLeve?: boolean;
  /** Lot 7d : la fusion de deux clients en panne. */
  fusionLeve?: boolean;
} = {}) {
  const journal = {
    reserve: [] as string[], issues: [] as Array<[string, string]>, liberes: [] as string[], liees: [] as unknown[],
    envois: [] as Array<{ corps: unknown; options: unknown }>, emails: [] as Emission[], effaces: [] as string[][],
    coupees: [] as string[], boutiquesEffacees: [] as string[],
    paniers: [] as unknown[], fermes: [] as string[], fermesExistants: [] as string[], fermesParNumero: [] as string[],
    paniersEffaces: [] as string[],
    /** Les clients Shopify dont `customers/redact` a défait les liens. */
    clientsOublies: [] as string[],
    preuves: [] as Array<{ job: JobPreuve; quand: Date }>,
    /** Les liens de suivi écrits sur une fiche : espace, fiche, lien. */
    liens: [] as Array<[string, string, string]>,
    /** L'ordre des arrêts de parcours et des envois. */
    ordre: [] as string[],
    /** Lot 6d : les webhooks d'étiquettes appliqués (espace, client, étiquettes, sens). */
    etiquettes: [] as Array<[string, string, string[], string]>,
    /** Lot 7d : les fusions appliquées (espace, client gardé, client absorbé). */
    fusions: [] as Array<[string, string, string]>,
  };
  const messages = o.messages ?? [MESSAGE];
  const offres = new FauxOffres(o.offre ?? 'pro');
  const parcours = new FauxParcours(journal.ordre, o.arretLeve === true);
  const joignabilite = o.joignabilite ?? new FauxJoignabilite();
  const deps: DepsTraitementShopify = {
    store: {
      ligne: async (_t, e) => {
        const m = messages.find((x) => x.evenement === e);
        return m ? { evenement: e, workflowId: `wf-${e}`, actif: m.actif, modifieLe: '2026-11-19T00:00:00.000Z' } : null;
      },
      reserverEvenement: async (_t, cle) => { journal.reserve.push(cle); return o.reservation ?? 'nouveau'; },
      noterIssue: async (_t, cle, issue) => { journal.issues.push([cle, issue]); },
      libererEvenement: async (_t, cle) => { journal.liberes.push(cle); },
      noterDernierEvenement: async () => undefined,
      lierCommande: async (...a) => { journal.liees.push(a); },
      couperParDomaine: async (d) => { journal.coupees.push(d); },
      effacerBoutique: async (t) => { journal.boutiquesEffacees.push(t); },
      contactsLies: async (_t, commandes, client) => (commandes.includes('1002') || client === '77' ? ['fiche-1'] : []),
      noterPanier: async (_t, p) => { journal.paniers.push(p); },
      fermerPanier: async (_t, jeton) => { journal.fermes.push(jeton); },
      fermerPanierExistant: async (_t, jeton) => { journal.fermesExistants.push(jeton); },
      fermerPaniersDuTelephone: async (_t, tel) => { journal.fermesParNumero.push(tel); },
      effacerPaniersDuTelephone: async (_t, tel) => { journal.paniersEffaces.push(tel); },
      oublierClientShopify: async (_t, client) => { journal.clientsOublies.push(client); return 0; },
    },
    envoyer: async (_t, corps, compter, options) => {
      journal.ordre.push('envoi');
      journal.envois.push({ corps, options });
      if (o.envoyerLeve) throw new Error('panne');
      expect(await compter(1)).toBe(true);
      return o.reponse ?? { statut: 201, corps: rapport() };
    },
    // La filière API par défaut : le premier bloc est un template.
    filiere: async () => (o.filiere === undefined ? 'api' : o.filiere),
    lectures: { workflows: new FauxScenarios(new Map(messages.map((m) => [`wf-${m.evenement}`, scenarioDe(m)]))), indices: new FauxIndices() },
    offres,
    parcours,
    ficheParTelephone: async (_t, e164) => (e164 === '+33633921577' ? 'fiche-1' : null),
    effacerFiches: async (_t, ids) => { journal.effaces.push([...ids]); },
    emails: { emettre: async (e) => { journal.emails.push(e); return {}; } },
    pageOffre: 'https://console.test/offre',
    maintenant: () => Date.parse('2026-10-21T10:00:00Z'),
    ventes: o.ventes ?? new FauxVentes(),
    programmerPreuve: async (job, quand) => {
      if (o.programmerLeve) throw new Error('file indisponible');
      journal.preuves.push({ job, quand });
    },
    joignabilite,
    ecrireLienDeSuivi: async (t, fiche, lien) => {
      if (o.lienLeve) throw new Error('champ indisponible');
      journal.liens.push([t, fiche, lien]);
    },
    etiquettes: {
      appliquerDuWebhook: async (t, client, etiquettes, sens) => {
        if (o.etiquettesLeve) throw new Error('base indisponible');
        journal.etiquettes.push([t, client, [...etiquettes], sens]);
        return etiquettes.length;
      },
      fusionnerClients: async (t, garde, absorbe) => {
        if (o.fusionLeve) throw new Error('base indisponible');
        journal.fusions.push([t, garde, absorbe]);
        return { liens: 1, etiquettes: 2, commandes: 3 };
      },
    },
  };
  return { deps, journal, offres, parcours, joignabilite };
}

describe('une commande payée', () => {
  it('envoie le modèle branché, avec les données en variables, la clé métier et le nom de la ligne', async () => {
    const { deps, journal } = monter();
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande())).toEqual({ statut: 200 });
    expect(journal.envois).toHaveLength(1);
    const corps = journal.envois[0]!.corps as Record<string, unknown>;
    expect(corps).toMatchObject({
      idempotencyKey: 'shopify:b.myshopify.com:orders/paid:1002',
      target: { template: { name: 'commande_payee', language: 'fr' } },
      params: [
        { position: 1, source: { type: 'variable', key: 'first_name' } },
        { position: 2, source: { type: 'variable', key: 'order_number' } },
        { position: 3, source: { type: 'variable', key: 'order_status_url' } },
      ],
      recipients: [{ phone: '+33633921577', variables: { first_name: 'Julien', order_number: '#1002', order_status_url: 'https://b.myshopify.com/1/orders/x/authenticate?key=k' } }],
    });
    expect(journal.envois[0]!.options).toEqual({ nom: 'Shopify · commande payée · #1002', sansCampagneVide: true, neeDe: 'shopify' });
    expect(journal.issues).toEqual([['shopify:b.myshopify.com:orders/paid:1002', 'envoye']]);
    // Écrite deux fois, au même effet : par l'attribution (fiche connue) puis après la confirmation (segments, 2026-11-03).
    expect(journal.liees).toEqual([[T, '1002', '77', 'fiche-1', SANS_MONTANT], [T, '1002', '77', 'fiche-1', SANS_MONTANT]]);
  });

  it('🔴 la fiche est écrite consentante, source shopify:<boutique>, sans aucune affirmation du marchand (2026-10-26)', async () => {
    const { deps, journal } = monter({ messages: [MESSAGE, { ...MESSAGE, evenement: 'order_fulfilled', modele: 'colis_parti', variables: [] }] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande());
    await traiterWebhookShopify(deps, BOUTIQUE, 'fulfillments/create', expedition);
    const destinataires = journal.envois.map((e) => (e.corps as { recipients: Array<Record<string, unknown>> }).recipients[0]);
    expect(destinataires).toMatchObject([
      { phone: '+33633921577', consent: 'opted_in', consentSource: 'shopify:b.myshopify.com' },
      { phone: '+33633921577', consent: 'opted_in', consentSource: 'shopify:b.myshopify.com' },
    ]);
  });

  it('🔴 aucun message branché (ou éteint) : rien ne se réserve, rien ne part, aucune fiche ne se crée', async () => {
    for (const messages of [[], [{ ...MESSAGE, actif: false }]]) {
      const { deps, journal } = monter({ messages });
      expect(await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande())).toEqual({ statut: 200 });
      expect(journal.reserve).toEqual([]);
      expect(journal.envois).toEqual([]);
    }
  });

  it('🔴 un événement déjà servi ne repart pas ; un événement en cours fait réessayer Shopify', async () => {
    const servi = monter({ reservation: 'servi' });
    expect(await traiterWebhookShopify(servi.deps, BOUTIQUE, 'orders/paid', commande())).toEqual({ statut: 200 });
    expect(servi.journal.envois).toEqual([]);
    const enCours = monter({ reservation: 'en_cours' });
    expect(await traiterWebhookShopify(enCours.deps, BOUTIQUE, 'orders/paid', commande())).toEqual({ statut: 503 });
    expect(enCours.journal.envois).toEqual([]);
  });

  it('🔴 une commande sans prénom (facultatif chez Shopify) part avec son mot de secours, au lieu de ne pas partir', async () => {
    const { deps, journal } = monter();
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande({ customer: { id: 77, phone: null, first_name: null }, shipping_address: { first_name: null, phone: '+33633921577', country_code: 'FR' } }));
    expect(journal.issues).toEqual([['shopify:b.myshopify.com:orders/paid:1002', 'envoye']]);
    expect(journal.envois[0]).toMatchObject({ corps: { recipients: [{ variables: { first_name: 'à vous' } }] } });
  });

  it('🔴 un prénom vide dans l’adresse de livraison ne masque pas le vrai prénom de la facturation ou du client', async () => {
    const { deps, journal } = monter();
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande({ shipping_address: { first_name: '  ', phone: '+33633921577', country_code: 'FR' }, billing_address: { first_name: 'Camille', phone: null, country_code: 'FR' } }));
    expect(journal.envois[0]).toMatchObject({ corps: { recipients: [{ variables: { first_name: 'Camille' } }] } });
  });

  it('sans téléphone ou avec une donnée manquante : l’issue est inscrite, rien ne part', async () => {
    const sansTel = monter();
    await traiterWebhookShopify(sansTel.deps, BOUTIQUE, 'orders/paid', commande({ shipping_address: null, customer: null }));
    expect(sansTel.journal.issues).toEqual([['shopify:b.myshopify.com:orders/paid:1002', 'sans_telephone']]);
    expect(sansTel.journal.envois).toEqual([]);
    const sansLien = monter();
    await traiterWebhookShopify(sansLien.deps, BOUTIQUE, 'orders/paid', commande({ order_status_url: null }));
    expect(sansLien.journal.issues).toEqual([['shopify:b.myshopify.com:orders/paid:1002', 'donnee_manquante']]);
    expect(sansLien.journal.envois).toEqual([]);
  });

  it('🔴 une panne en route libère la réservation et fait réessayer Shopify (la clé d’envoi protège du doublon)', async () => {
    const { deps, journal } = monter({ envoyerLeve: true });
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande())).toEqual({ statut: 503 });
    expect(journal.liberes).toEqual(['shopify:b.myshopify.com:orders/paid:1002']);
    expect(journal.issues).toEqual([]);
  });

  it('la limite de contacts : l’issue est inscrite et UN e-mail du mois part aux admins', async () => {
    const { deps, journal } = monter({ reponse: { statut: 200, corps: rapport({ sendId: '', recipientCount: 0, created: 0, skipped: [{ index: 0, reason: 'plan_limit_reached' }], skippedTotal: 1 }) } });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande());
    expect(journal.issues).toEqual([['shopify:b.myshopify.com:orders/paid:1002', 'limite_contacts']]);
    expect(journal.emails).toEqual([{
      cle: 'shopify_limite_contacts', tenantId: T, a: 'admins', occasion: '2026-10',
      valeurs: { boutique: 'b.myshopify.com', lien_offre: 'https://console.test/offre' },
    }]);
  });
});

describe('une expédition', () => {
  it('envoie le message d’expédition, téléphone de destination et suivi, sans attendre la commande', async () => {
    const { deps, journal } = monter({ messages: [{ ...MESSAGE, evenement: 'order_fulfilled', modele: 'colis_parti', variables: ['order_number', 'tracking_url'] }] });
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'fulfillments/create', expedition)).toEqual({ statut: 200 });
    expect(journal.envois[0]!.corps).toMatchObject({
      idempotencyKey: 'shopify:b.myshopify.com:fulfillments/create:5001',
      recipients: [{ phone: '+33633921577', variables: { order_number: '#1002', tracking_url: 'https://suivi/6A1' } }],
    });
    expect(journal.envois[0]!.options).toMatchObject({ nom: 'Shopify · commande expédiée · #1002' });
  });
});

describe('les paniers (lot 2) : noter, fermer, sans ordre entre sujets', () => {
  const PANIER: MessageDeTest = { ...MESSAGE, evenement: 'checkout_abandoned', modele: 'relance', variables: ['first_name', 'checkout_url'] };
  const checkout = (over: Record<string, unknown> = {}) => ({
    token: 'jeton-du-checkout', completed_at: null, phone: null, customer: null,
    abandoned_checkout_url: 'https://b.myshopify.com/1/checkouts/ac/x/recover?key=k',
    shipping_address: { first_name: 'Julien', phone: '+33633921577', country_code: 'FR' }, billing_address: null, ...over,
  });

  it('🔴 un checkout avec téléphone note le panier dès que la relance est active, sans aucune affirmation (2026-10-26) : jeton, téléphone, prénom, lien de reprise ; aucune fiche, aucun envoi', async () => {
    const { deps, journal } = monter({ messages: [PANIER] });
    for (const sujet of ['checkouts/create', 'checkouts/update']) {
      expect(await traiterWebhookShopify(deps, BOUTIQUE, sujet, checkout())).toEqual({ statut: 200 });
    }
    expect(journal.paniers).toEqual([
      { jeton: 'jeton-du-checkout', telephone: '+33633921577', nom: 'Julien', lien: 'https://b.myshopify.com/1/checkouts/ac/x/recover?key=k' },
      { jeton: 'jeton-du-checkout', telephone: '+33633921577', nom: 'Julien', lien: 'https://b.myshopify.com/1/checkouts/ac/x/recover?key=k' },
    ]);
    expect(journal.envois).toEqual([]);
  });

  it('🔴 une adresse ou un client qui n’est pas un objet (essai réel du 2026-10-23) : le panier se note quand même, avec le téléphone de l’acheteur, et la FORME reçue se trace sans aucune valeur', async () => {
    const espion = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      for (const forme of [[], ['Paris'], 'rue inconnue', 0]) {
        const { deps, journal } = monter({ messages: [PANIER] });
        const corps = checkout({ phone: '+33612345678', shipping_address: forme, billing_address: forme, customer: forme });
        expect(await traiterWebhookShopify(deps, BOUTIQUE, 'checkouts/create', corps)).toEqual({ statut: 200 });
        expect(journal.paniers, JSON.stringify(forme)).toEqual([{ jeton: 'jeton-du-checkout', telephone: '+33612345678', nom: null, lien: 'https://b.myshopify.com/1/checkouts/ac/x/recover?key=k' }]);
      }
      const traces = espion.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('shopify_forme_inattendue'));
      expect(traces.map((l) => JSON.parse(l) as { champ: string; forme: string }).filter((o) => o.champ === 'shipping_address').map((o) => o.forme))
        .toEqual(['liste(0)', 'liste(1) de string', 'string', 'number']);
      for (const valeur of ['Paris', 'rue inconnue']) expect(traces.join('\n')).not.toContain(valeur);
    } finally {
      espion.mockRestore();
    }
  });

  it('le numéro de l’acheteur passe avant celui de la livraison (un cadeau ne relance pas son destinataire)', async () => {
    const { deps, journal } = monter({ messages: [PANIER] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'checkouts/update', checkout({ billing_address: { first_name: 'Julien', phone: '+33612345678', country_code: 'FR' } }));
    expect(journal.paniers).toMatchObject([{ telephone: '+33612345678' }]);
  });

  it('🔴 sans message de relance actif, rien ne se garde ; une commande ferme quand même le panier qui EXISTE, sans en écrire', async () => {
    for (const messages of [[], [{ ...PANIER, actif: false }]]) {
      const { deps, journal } = monter({ messages });
      await traiterWebhookShopify(deps, BOUTIQUE, 'checkouts/update', checkout());
      await traiterWebhookShopify(deps, BOUTIQUE, 'orders/create', commande({ checkout_token: 'jeton-du-checkout' }));
      expect([journal.paniers, journal.fermes]).toEqual([[], []]);
      // Éteinte puis rallumée, la relance aurait sinon relancé le client qui a commandé pendant la pause.
      expect(journal.fermesExistants).toEqual(['jeton-du-checkout']);
    }
  });

  it('sans téléphone, rien ; payé (completed_at), le panier se ferme, relance éteinte comprise', async () => {
    const { deps, journal } = monter({ messages: [PANIER] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'checkouts/update', checkout({ shipping_address: null }));
    expect(journal.paniers).toEqual([]);
    await traiterWebhookShopify(deps, BOUTIQUE, 'checkouts/update', checkout({ completed_at: '2026-10-22T10:00:00Z' }));
    expect(journal.fermes).toEqual(['jeton-du-checkout']);
    const eteinte = monter({ messages: [] });
    await traiterWebhookShopify(eteinte.deps, BOUTIQUE, 'checkouts/update', checkout({ completed_at: '2026-10-22T10:00:00Z' }));
    expect([eteinte.journal.fermes, eteinte.journal.fermesExistants]).toEqual([[], ['jeton-du-checkout']]);
  });

  it('🔴 une commande, créée OU payée, ferme son panier par son checkout_token ET ceux de son numéro, quel que soit l’ordre', async () => {
    const { deps, journal } = monter({ messages: [PANIER, MESSAGE] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande({ checkout_token: 'jeton-du-checkout' }));
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/create', commande({ checkout_token: 'jeton-du-checkout' }));
    expect(journal.fermes).toEqual(['jeton-du-checkout', 'jeton-du-checkout']);
    // Un achat express passe par un autre checkout : les paniers ouverts du même numéro se ferment aussi.
    expect(journal.fermesParNumero).toEqual(['+33633921577', '+33633921577']);
    // La commande payée est servie comme avant.
    expect(journal.issues).toEqual([['shopify:b.myshopify.com:orders/paid:1002', 'envoye']]);
  });

  it('une boutique coupée ne note aucun panier', async () => {
    const { deps, journal } = monter({ messages: [PANIER] });
    await traiterWebhookShopify(deps, { ...BOUTIQUE, etat: 'coupee' }, 'checkouts/update', checkout());
    expect(journal.paniers).toEqual([]);
  });

  it('customers/redact efface aussi les paniers de son numéro, fiche ou pas', async () => {
    const { deps, journal } = monter();
    await traiterWebhookShopify(deps, BOUTIQUE, 'customers/redact', { customer: { id: 9, email: null, phone: '+33699999999' }, orders_to_redact: [] });
    expect(journal.paniersEffaces).toEqual(['+33699999999']);
    expect(journal.effaces).toEqual([]);
  });
});

describe('une boutique coupée, la désinstallation et les sujets RGPD', () => {
  it('🔴 coupée : aucun message ne part, mais les sujets RGPD se traitent encore', async () => {
    const { deps, journal } = monter();
    const coupee = { ...BOUTIQUE, etat: 'coupee' as const };
    expect(await traiterWebhookShopify(deps, coupee, 'orders/paid', commande())).toEqual({ statut: 200 });
    expect(journal.envois).toEqual([]);
    await traiterWebhookShopify(deps, coupee, 'shop/redact', { shop_id: 1, shop_domain: 'b.myshopify.com' });
    expect(journal.boutiquesEffacees).toEqual([T]);
  });

  it('🔴 shop/redact sur une boutique reconnectée (connectée) : le branchement vivant n’est pas effacé', async () => {
    const { deps, journal } = monter();
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'shop/redact', { shop_id: 1, shop_domain: 'b.myshopify.com' })).toEqual({ statut: 200 });
    expect(journal.boutiquesEffacees).toEqual([]);
  });

  it('la source du consentement reste dans sa borne, même pour un long domaine', async () => {
    const { deps, journal } = monter();
    const long = `${'a'.repeat(90)}.myshopify.com`;
    await traiterWebhookShopify(deps, { ...BOUTIQUE, domaine: long }, 'orders/paid', commande());
    const r = (journal.envois[0]!.corps as { recipients: Array<{ consentSource: string }> }).recipients[0]!;
    expect(r.consentSource.length).toBeLessThanOrEqual(100);
  });

  it('app/uninstalled coupe la boutique par son domaine', async () => {
    const { deps, journal } = monter();
    await traiterWebhookShopify(deps, BOUTIQUE, 'app/uninstalled', { id: 1 });
    expect(journal.coupees).toEqual(['b.myshopify.com']);
    expect(journal.boutiquesEffacees).toEqual([]);
  });

  it('🔴 app/uninstalled d’une boutique de la CONSOLE efface son branchement : shop/redact ne viendra jamais', async () => {
    const { deps, journal } = monter();
    await traiterWebhookShopify(deps, { ...BOUTIQUE, origine: 'console' }, 'app/uninstalled', { id: 1 });
    expect(journal.boutiquesEffacees).toEqual([T]);
    expect(journal.coupees).toEqual([]);
  });

  it('🔴 une boutique de la console COUPÉE, puis désinstallée, perd aussi son branchement ; une boutique de Claude Code coupée, rien', async () => {
    const console_ = monter();
    await traiterWebhookShopify(console_.deps, { ...BOUTIQUE, origine: 'console', etat: 'coupee' }, 'app/uninstalled', { id: 1 });
    expect(console_.journal.boutiquesEffacees).toEqual([T]);
    const cli = monter();
    await traiterWebhookShopify(cli.deps, { ...BOUTIQUE, etat: 'coupee' }, 'app/uninstalled', { id: 1 });
    expect(cli.journal.boutiquesEffacees).toEqual([]);
    expect(cli.journal.coupees).toEqual([]);
  });

  it('customers/redact efface les fiches liées aux commandes, au client et à son numéro, une fois chacune', async () => {
    const { deps, journal } = monter();
    const r = await traiterWebhookShopify(deps, BOUTIQUE, 'customers/redact', {
      shop_id: 1, shop_domain: 'b.myshopify.com', customer: { id: 77, email: 'x@y.z', phone: '+33633921577' }, orders_to_redact: [1002],
    });
    expect(r).toEqual({ statut: 200 });
    expect(journal.effaces).toEqual([['fiche-1']]);
    // 🔴 Ses liens de la synchronisation des étiquettes partent, sans purger la fiche d'un proche (lot 6b bis).
    expect(journal.clientsOublies).toEqual(['77']);
  });

  it('customers/data_request prévient les admins, sans aucune donnée du client dans l’e-mail', async () => {
    const { deps, journal } = monter();
    await traiterWebhookShopify(deps, BOUTIQUE, 'customers/data_request', { customer: { id: 77, email: 'x@y.z', phone: '+33600000000' }, orders_requested: [1002] });
    expect(journal.emails).toHaveLength(1);
    expect(journal.emails[0]).toMatchObject({ cle: 'shopify_demande_donnees', a: 'admins', valeurs: { boutique: 'b.myshopify.com' } });
    expect(JSON.stringify(journal.emails[0]!.valeurs)).not.toContain('x@y.z');
  });

  it('🔴 un corps illisible : le journal nomme les champs refusés et le type attendu, JAMAIS une valeur reçue', async () => {
    const espion = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { deps } = monter();
      const corps = { token: 42, phone: '+33612345678', shipping_address: { first_name: 'Camille', phone: 33612345678 } };
      expect(await traiterWebhookShopify(deps, BOUTIQUE, 'checkouts/update', corps)).toEqual({ statut: 200 });
      const ligne = espion.mock.calls.map((c) => String(c[0])).find((l) => l.includes('shopify_corps_illisible')) ?? '';
      expect(JSON.parse(ligne)).toMatchObject({
        sujet: 'checkouts/update',
        champs: ['token : invalid_type (attendu string)', 'shipping_address.phone : invalid_type (attendu string)'],
      });
      for (const valeur of ['42', '33612345678', 'Camille']) expect(ligne).not.toContain(valeur);
    } finally {
      espion.mockRestore();
    }
  });

  it('un corps bien signé mais illisible rend 200 (Shopify ne doit pas réessayer en boucle) ; un sujet inconnu aussi', async () => {
    const { deps, journal } = monter();
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', { pas: 'une commande' })).toEqual({ statut: 200 });
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'products/update', {})).toEqual({ statut: 200 });
    expect(journal.envois).toEqual([]);
  });
});

/**
 * UN NUMÉRO RELIÉ PAR QR CODE (plan 2026-10-23, tâche 5). Le premier bloc d'une ligne est un template (lot 5) : il ne part
 * pas d'un tel numéro. Le texte simple qui partait par la porte « écrire en premier » n'existe plus ; le job de cette file
 * inscrit encore l'issue finale d'un message déjà en file (`noterIssueShopify`).
 */
describe('une commande sur un numéro relié par QR code', () => {
  const CLE = 'shopify:b.myshopify.com:orders/paid:1002';

  it('🔴 le premier bloc, un template, ne part pas d’un numéro relié par QR code : filiere_differente, rien n’est envoyé', async () => {
    const modeleSurQr = monter({ filiere: 'application' });
    await traiterWebhookShopify(modeleSurQr.deps, BOUTIQUE, 'orders/paid', commande());
    expect([modeleSurQr.journal.envois, modeleSurQr.journal.issues]).toEqual([[], [[CLE, 'filiere_differente']]]);
    // Un modèle sans filière (le numéro retiré) suit sa voie d'avant : l'envoi public, qui le dit.
    const sansFiliere = monter({ filiere: null });
    await traiterWebhookShopify(sansFiliere.deps, BOUTIQUE, 'orders/paid', commande());
    expect(sansFiliere.journal.envois).toHaveLength(1);
  });

  it('🔴 l’issue finale du job par noterIssueShopify, sur le même événement de l’espace (le panier par son jeton)', async () => {
    const { deps, journal } = monter();
    const paniers: Array<[string, string, string]> = [];
    const noter = noterIssueShopify({ noterIssue: deps.store.noterIssue, noterIssuePanier: async (t, jeton, issue) => { paniers.push([t, jeton, issue]); } });
    await noter('shopify_commande', T, CLE, 'envoye');
    expect(journal.issues).toEqual([[CLE, 'envoye']]);
    await noter('shopify_commande', T, CLE, 'filiere_api');
    expect(journal.issues.at(-1)).toEqual([CLE, 'filiere_differente']);
    await noter('shopify_panier', T, 'jeton-1', 'pas_sur_whatsapp');
    expect(paniers).toEqual([[T, 'jeton-1', 'pas_sur_whatsapp']]);
    // Claude, l'API, une réponse, ou une ligne sans référence : rien.
    for (const origine of ['mcp', 'api', 'reponse'] as const) await noter(origine, T, CLE, 'envoye');
    await noter('shopify_commande', T, null, 'envoye');
    expect([journal.issues.length, paniers.length]).toEqual([2, 1]);
  });
});

/**
 * LE CIRCUIT DU LOT 5 DU MENU « SCÉNARIO » : la ligne, son premier bloc, la pause, le pont et l'arrêt des parcours d'un
 * panier devenu commande (décisions 2, 4, 15 et 33 ; appels A2 et A6 du plan).
 */
describe('la ligne Shopify et son premier bloc (lot 5)', () => {
  const CLE = 'shopify:b.myshopify.com:orders/paid:1002';
  const PANIER: MessageDeTest = { ...MESSAGE, evenement: 'checkout_abandoned', modele: 'relance', variables: ['checkout_url'] };

  it('🔴 en pause : rien ne se réserve ni ne part (perdu, jamais rejoué), aucun panier ne se note ; l’attribution et la fermeture des paniers continuent', async () => {
    const ventes = new FauxVentes();
    const { deps, journal } = monter({ messages: [MESSAGE, PANIER], ventes });
    const enPause = { ...BOUTIQUE, pause: true };
    // Un montant de boutique lisible : sans lui, l'attribution ne lit aucune touche.
    const payee = commande({ total_price_set: { shop_money: { amount: '49.90', currency_code: 'EUR' } } });
    expect(await traiterWebhookShopify(deps, enPause, 'orders/paid', payee)).toEqual({ statut: 200 });
    expect([journal.reserve, journal.envois]).toEqual([[], []]);
    expect(ventes.lectures).toHaveLength(1);
    expect(journal.fermesParNumero).toEqual(['+33633921577']);
    await traiterWebhookShopify(deps, enPause, 'checkouts/update', {
      token: 'j', completed_at: null, phone: '+33612345678', customer: null, abandoned_checkout_url: 'https://l', shipping_address: null, billing_address: null,
    });
    expect(journal.paniers).toEqual([]);
  });

  it('🔴 une ligne allumée dont le scénario n’a pas de premier bloc prêt : l’issue premier_message_absent, rien ne part', async () => {
    const { deps, journal } = monter({ messages: [{ ...MESSAGE, modele: null }] });
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande())).toEqual({ statut: 200 });
    expect([journal.envois, journal.issues]).toEqual([[], [[CLE, 'premier_message_absent']]]);
  });

  it('🔴 TOUTES les données de l’événement partent en variables, même celles que le premier message n’affiche pas', async () => {
    const { deps, journal } = monter({ messages: [{ ...MESSAGE, variables: ['first_name'] }] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande());
    expect((journal.envois[0]!.corps as { recipients: Array<{ variables: unknown }> }).recipients[0]!.variables).toEqual({
      first_name: 'Julien', order_number: '#1002', order_total: '12,00 €', order_status_url: 'https://b.myshopify.com/1/orders/x/authenticate?key=k',
    });
  });

  it('🔴 le pont : posé quand le bloc a une suite et que l’offre a `scenarios`, l’origine étant la clé ; jamais en Free ; sans suite, l’offre n’est pas lue', async () => {
    const pro = monter({ messages: [{ ...MESSAGE, suite: true }] });
    await traiterWebhookShopify(pro.deps, BOUTIQUE, 'orders/paid', commande());
    expect(pro.journal.envois[0]!.options).toEqual({
      nom: 'Shopify · commande payée · #1002', sansCampagneVide: true, neeDe: 'shopify',
      parcoursEvenement: { workflowId: 'wf-order_paid', noeudId: 'depart', type: 'evenement_shopify', origine: CLE, boutons: [{ type: 'QUICK_REPLY', text: 'Oui' }] },
    });
    const free = monter({ messages: [{ ...MESSAGE, suite: true }], offre: 'base' });
    await traiterWebhookShopify(free.deps, BOUTIQUE, 'orders/paid', commande());
    expect(free.journal.envois[0]!.options).toEqual({ nom: 'Shopify · commande payée · #1002', sansCampagneVide: true, neeDe: 'shopify' });
    expect(free.journal.issues).toEqual([[CLE, 'envoye']]);
    const seul = monter();
    await traiterWebhookShopify(seul.deps, BOUTIQUE, 'orders/paid', commande());
    expect(seul.journal.envois[0]!.options).toEqual({ nom: 'Shopify · commande payée · #1002', sansCampagneVide: true, neeDe: 'shopify' });
    expect(seul.offres.lus).toBe(0);
  });

  it('🔴 un panier devenu commande : son parcours et ceux des paniers du même numéro s’arrêtent AVANT la confirmation', async () => {
    const { deps, journal, parcours } = monter({ messages: [MESSAGE, PANIER] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande({ checkout_token: 'jeton-du-checkout' }));
    expect(parcours.arrets).toEqual([
      { origine: 'shopify:b.myshopify.com:checkouts/abandoned:jeton-du-checkout' },
      { prefixe: 'shopify:b.myshopify.com:checkouts/abandoned:', waId: '33633921577' },
    ]);
    expect(journal.ordre).toEqual(['arret', 'arret', 'envoi']);
  });

  it('🔴 un arrêt en panne n’empêche ni la confirmation ni la réponse à Shopify', async () => {
    const { deps, journal } = monter({ messages: [MESSAGE, PANIER], arretLeve: true });
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande({ checkout_token: 'jeton-du-checkout' }))).toEqual({ statut: 200 });
    expect(journal.issues).toEqual([[CLE, 'envoye']]);
  });

  it('un parcours de commande n’est jamais arrêté par un panier : seul le préfixe des paniers est nommé', async () => {
    const { deps, parcours } = monter({ messages: [MESSAGE, PANIER] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/create', commande({ checkout_token: 'jeton-du-checkout' }));
    for (const a of parcours.arrets) expect(JSON.stringify(a)).toContain('checkouts/abandoned');
  });
});

describe('l’adaptateur de l’envoi public : l’issue de chaque réponse', () => {
  const envoi = { tenantId: T, cle: 'k', nomLigne: 'n', modele: 'm', langue: 'fr', params: [], valeurs: {}, telephone: '+33600000000', sourceConsentement: 'shopify:b.myshopify.com' };
  const rendant = (r: ResultatEnvoiPublic): EnvoyerPublic => async () => r;
  const ecarte = (reason: RapportEnvoi['skipped'][number]['reason']) => rendant({ statut: 200, corps: rapport({ sendId: '', recipientCount: 0, skipped: [{ index: 0, reason }] }) });

  it('chaque motif devient son issue', async () => {
    expect(await envoyerShopify(rendant({ statut: 201, corps: rapport() }), envoi)).toBe('envoye');
    expect(await envoyerShopify(ecarte('opted_out'), envoi)).toBe('desabonne');
    expect(await envoyerShopify(ecarte('no_consent'), envoi)).toBe('sans_consentement');
    expect(await envoyerShopify(ecarte('blocked_contact'), envoi)).toBe('bloque');
    expect(await envoyerShopify(ecarte('plan_limit_reached'), envoi)).toBe('limite_contacts');
    expect(await envoyerShopify(ecarte('invalid_phone'), envoi)).toBe('sans_telephone');
    expect(await envoyerShopify(rendant({ statut: 402, corps: { code: 'plan_limit_reached', limite: 'envoisModelesMois' } }), envoi)).toBe('limite_modeles');
    expect(await envoyerShopify(rendant({ statut: 409, corps: { code: 'idempotency_in_progress' } }), envoi)).toBe('en_cours');
    expect(await envoyerShopify(rendant({ statut: 409, corps: { code: 'number_unlinked' } }), envoi)).toBe('numero_indisponible');
    expect(await envoyerShopify(rendant({ statut: 422, corps: { code: 'template_not_approved' } }), envoi)).toBe('modele_refuse');
  });

  it('un modèle sans variable ne porte ni params ni variables ; le destinataire porte toujours son consentement', async () => {
    let corps: unknown;
    await envoyerShopify(async (_t, c) => { corps = c; return { statut: 201, corps: rapport() }; }, envoi);
    expect(corps).toMatchObject({ params: [] });
    expect((corps as { recipients: Array<Record<string, unknown>> }).recipients).toEqual([
      { phone: '+33600000000', consent: 'opted_in', consentSource: 'shopify:b.myshopify.com' },
    ]);
  });

  it('🔴 lot 5 : les sources du premier bloc partent telles quelles ; le pont ne part en option que s’il est posé', async () => {
    const appels: Array<{ corps: unknown; options: unknown }> = [];
    const capture: EnvoyerPublic = async (_t, corps, _c, options) => { appels.push({ corps, options }); return { statut: 201, corps: rapport() }; };
    const params = [{ position: 1, source: { type: 'field' as const, key: 'prenom' } }, { position: 2, source: { type: 'variable' as const, key: 'order_number' } }];
    await envoyerShopify(capture, { ...envoi, params, valeurs: { order_number: '#1002' } });
    expect(appels[0]!.corps).toMatchObject({ params });
    expect(appels[0]!.options).toEqual({ nom: 'n', sansCampagneVide: true, neeDe: 'shopify' });
    const pont = { workflowId: 'w', noeudId: 'd', type: 'evenement_shopify' as const, origine: 'shopify:b:orders/paid:1', boutons: [] };
    await envoyerShopify(capture, { ...envoi, params, valeurs: { order_number: '#1002' }, parcoursEvenement: pont });
    expect(appels[1]!.options).toEqual({ nom: 'n', sansCampagneVide: true, neeDe: 'shopify', parcoursEvenement: pont });
  });

  it('🔴 lot 2b : la campagne née de l’envoi est rendue, rejeu compris ; aucune sans campagne ; un rappel en panne ne change pas l’issue', async () => {
    const reliees: string[] = [];
    const surCampagne = async (id: string) => { reliees.push(id); };
    expect(await envoyerShopify(rendant({ statut: 201, corps: rapport({ sendId: 'c-1' }) }), { ...envoi, surCampagne })).toBe('envoye');
    // Le rejeu d'une clé déjà servie rend le même rapport : la même campagne, que le store ne relie qu'une fois.
    expect(await envoyerShopify(rendant({ statut: 200, corps: rapport({ sendId: 'c-1' }) }), { ...envoi, surCampagne })).toBe('envoye');
    expect(await envoyerShopify(ecarte('opted_out'), { ...envoi, surCampagne })).toBe('desabonne');
    expect(await envoyerShopify(rendant({ statut: 409, corps: { code: 'number_unlinked' } }), { ...envoi, surCampagne })).toBe('numero_indisponible');
    expect(await envoyerShopify(rendant(COMPTEUR_ENVOI_REFUSE), { ...envoi, surCampagne })).toBe('refuse');
    expect(reliees).toEqual(['c-1', 'c-1']);
    const enPanne = async () => { throw new Error('base indisponible'); };
    expect(await envoyerShopify(rendant({ statut: 201, corps: rapport({ sendId: 'c-2' }) }), { ...envoi, surCampagne: enPanne })).toBe('envoye');
  });
});

describe('les variables du destinataire et le pont d’un premier bloc (lot 5)', () => {
  const variable = (position: number, key: string) => ({ position, source: { type: 'variable' as const, key } });
  const long = 'x'.repeat(VALEUR_VARIABLE_MAX + 1);

  it('toutes les données reçues partent ; une valeur trop longue que le premier message ne demande pas est écartée, pas une demandée', () => {
    expect(variablesDuDestinataire({ first_name: 'Julien', order_status_url: 'https://s' }, [])).toEqual({ first_name: 'Julien', order_status_url: 'https://s' });
    // Écartée : sinon le destinataire serait refusé, donc la confirmation (anti-objectif 1).
    expect(variablesDuDestinataire({ first_name: 'Julien', tracking_url: long }, [variable(1, 'first_name')])).toEqual({ first_name: 'Julien' });
    // Demandée : elle part, et l'envoi public dira le refus, comme avant le lot 5.
    expect(variablesDuDestinataire({ tracking_url: long }, [variable(1, 'tracking_url')])).toEqual({ tracking_url: long });
  });

  const pret = (aUneSuite: boolean) => ({
    etat: 'pret' as const, workflowId: 'w', noeudId: 'depart', modele: 'm', langue: 'fr',
    boutons: [{ type: 'QUICK_REPLY', text: 'Oui' }], params: [], aUneSuite,
  });

  it('🔴 le pont ne se pose qu’avec une suite, la fonction `scenarios` et une origine qui tient', () => {
    const origine = 'shopify:b.myshopify.com:orders/paid:1002';
    expect(pontDuPremierBloc(pret(true), origine, true, 'evenement_shopify')).toEqual({
      workflowId: 'w', noeudId: 'depart', type: 'evenement_shopify', origine, boutons: [{ type: 'QUICK_REPLY', text: 'Oui' }],
    });
    expect(pontDuPremierBloc(pret(false), origine, true, 'evenement_shopify')).toBeUndefined();
    expect(pontDuPremierBloc(pret(true), origine, false, 'evenement_shopify')).toBeUndefined();
    expect(pontDuPremierBloc(pret(true), 'x'.repeat(ORIGINE_MAX), true, 'evenement_shopify')).toBeDefined();
    expect(pontDuPremierBloc(pret(true), 'x'.repeat(ORIGINE_MAX + 1), true, 'evenement_shopify')).toBeUndefined();
  });
});

/** L'attribution d'une commande payée (plan 2026-10-28, tâche 4) : figée à la réception, jamais un frein à la confirmation. */
describe('l’attribution d’une commande payée', () => {
  const payee = { processed_at: '2026-10-21T09:30:00+02:00', total_price_set: { shop_money: { amount: '49.90', currency_code: 'EUR' } } };

  it('la vente porte le montant de la boutique, la date de paiement de Shopify et la source choisie', async () => {
    const ventes = new FauxVentes({ touches: [{ source: 'agent', le: new Date('2026-10-20T08:00:00Z'), campaignId: null, modele: null, lanceScenario: false }] });
    const { deps } = monter({ ventes });
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande(payee))).toEqual({ statut: 200 });
    expect(ventes.enregistrees).toEqual([{
      commandeId: '1002', contactId: 'fiche-1', montant: '49.90', devise: 'EUR', payeeLe: new Date('2026-10-21T07:30:00Z'), test: false,
      source: 'agent', campaignId: null, preuve: null, relanceLe: null,
    }]);
    // La fenêtre se lit sur 5 jours avant le paiement, filière de l'espace comprise.
    expect(ventes.lectures).toEqual([{ depuis: new Date('2026-10-16T07:30:00Z'), jusqua: new Date('2026-10-21T07:30:00Z'), filiereApplication: false }]);
  });

  it('le panier payé se cherche par le jeton du checkout : relancé, il revient à la relance', async () => {
    const ventes = new FauxVentes({ panier: { relanceLe: new Date('2026-10-21T06:00:00Z') } });
    const { deps } = monter({ ventes });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande(payee));
    expect(ventes.jetons).toEqual(['ck']);
    expect(ventes.enregistrees[0]).toMatchObject({ source: 'relance_panier', preuve: 'panier', relanceLe: new Date('2026-10-21T06:00:00Z') });
  });

  it('🔴 une panne de l’attribution n’empêche pas la confirmation : 200 et envoi servi', async () => {
    const { deps, journal } = monter({ ventes: new FauxVentes({ leve: true }) });
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande(payee))).toEqual({ statut: 200 });
    expect(journal.envois).toHaveLength(1);
    expect(journal.issues).toEqual([['shopify:b.myshopify.com:orders/paid:1002', 'envoye']]);
  });

  it('🔴 une attribution trop lente n’est pas attendue : la confirmation part dans le budget, et 200', async () => {
    class VentesBloquees extends FauxVentes {
      override async touches(): Promise<Touche[]> { return new Promise<Touche[]>(() => undefined); }
    }
    const { deps, journal } = monter({ ventes: new VentesBloquees() });
    deps.budgetAttributionMs = 20;
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande(payee))).toEqual({ statut: 200 });
    expect(journal.envois).toHaveLength(1);
  });

  it('une commande d’un numéro inconnu n’écrit rien et ne crée aucune fiche', async () => {
    const ventes = new FauxVentes({ touches: [{ source: 'agent', le: new Date('2026-10-21T07:00:00Z'), campaignId: null, modele: null, lanceScenario: false }] });
    const { deps } = monter({ ventes, messages: [] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande({ ...payee, shipping_address: { first_name: 'X', phone: '+33611110000', country_code: 'FR' } }));
    expect([ventes.enregistrees, ventes.lectures]).toEqual([[], []]);
  });

  it('une commande sans téléphone n’écrit rien', async () => {
    const ventes = new FauxVentes();
    const { deps } = monter({ ventes });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande({ ...payee, shipping_address: null }));
    expect(ventes.enregistrees).toEqual([]);
  });

  it('🔴 sans téléphone ou d’un numéro inconnu, la relecture de la preuve est programmée SANS contact (Julien, 2026-10-30)', async () => {
    for (const adresse of [null, { first_name: 'X', phone: '+33611110000', country_code: 'FR' }]) {
      const { deps, journal } = monter();
      await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande({ ...payee, shipping_address: adresse }));
      expect(journal.preuves).toEqual([{
        job: { tenantId: T, commandeId: '1002', contactId: null, montant: '49.90', devise: 'EUR', payeeLe: '2026-10-21T07:30:00.000Z', test: false, essai: 0 },
        quand: new Date(Date.parse('2026-10-21T10:00:00Z') + DELAI_PREUVE_MS),
      }]);
    }
  });

  it('🔴 l’attribution se fait même quand la confirmation est éteinte', async () => {
    const ventes = new FauxVentes({ touches: [{ source: 'campagne', le: new Date('2026-10-20T08:00:00Z'), campaignId: 'k1', modele: 'soldes', lanceScenario: false }] });
    const { deps, journal } = monter({ ventes, messages: [] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande(payee));
    expect(journal.envois).toEqual([]);
    expect(ventes.enregistrees).toHaveLength(1);
    expect(ventes.enregistrees[0]).toMatchObject({ source: 'campagne', campaignId: 'k1' });
  });

  it('une commande de test s’enregistre avec test = true', async () => {
    const ventes = new FauxVentes({ touches: [{ source: 'agent', le: new Date('2026-10-20T08:00:00Z'), campaignId: null, modele: null, lanceScenario: false }] });
    const { deps } = monter({ ventes });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande({ ...payee, test: true }));
    expect(ventes.enregistrees[0]).toMatchObject({ test: true });
  });

  it('sans touche dans la fenêtre, rien ne s’enregistre ; un montant illisible non plus', async () => {
    const sansTouche = new FauxVentes();
    await traiterWebhookShopify(monter({ ventes: sansTouche }).deps, BOUTIQUE, 'orders/paid', commande(payee));
    expect(sansTouche.enregistrees).toEqual([]);
    const illisible = new FauxVentes({ touches: [{ source: 'agent', le: new Date('2026-10-20T08:00:00Z'), campaignId: null, modele: null, lanceScenario: false }] });
    await traiterWebhookShopify(monter({ ventes: illisible }).deps, { ...BOUTIQUE, devise: null }, 'orders/paid', commande({ processed_at: payee.processed_at, total_price: '12.00' }));
    expect(illisible.enregistrees).toEqual([]);
  });

  it('une date de paiement absente ou illisible prend l’heure de réception', async () => {
    const ventes = new FauxVentes({ touches: [{ source: 'agent', le: new Date('2026-10-20T08:00:00Z'), campaignId: null, modele: null, lanceScenario: false }] });
    const { deps } = monter({ ventes });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande({ ...payee, processed_at: 'demain' }));
    expect(ventes.enregistrees[0]!.payeeLe).toEqual(new Date('2026-10-21T10:00:00Z'));
  });

  it('🔴 une commande d’une fiche connue programme la relecture de sa preuve à 30 min, même sans touche dans la fenêtre', async () => {
    for (const ventes of [new FauxVentes(), new FauxVentes({ touches: [{ source: 'agent', le: new Date('2026-10-20T08:00:00Z'), campaignId: null, modele: null, lanceScenario: false }] })]) {
      const { deps, journal } = monter({ ventes });
      await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande(payee));
      expect(journal.preuves).toEqual([{
        job: { tenantId: T, commandeId: '1002', contactId: 'fiche-1', montant: '49.90', devise: 'EUR', payeeLe: '2026-10-21T07:30:00.000Z', test: false, essai: 0 },
        quand: new Date(Date.parse('2026-10-21T10:00:00Z') + DELAI_PREUVE_MS),
      }]);
    }
  });

  it('le panier relancé payé ou un montant illisible ne programment rien', async () => {
    const panier = monter({ ventes: new FauxVentes({ panier: { relanceLe: new Date('2026-10-21T06:00:00Z') } }) });
    await traiterWebhookShopify(panier.deps, BOUTIQUE, 'orders/paid', commande(payee));
    expect(panier.journal.preuves).toEqual([]);
    const illisible = monter();
    await traiterWebhookShopify(illisible.deps, { ...BOUTIQUE, devise: null }, 'orders/paid', commande({ processed_at: payee.processed_at, total_price: '12.00' }));
    expect(illisible.journal.preuves).toEqual([]);
  });

  it('🔴 un échec de programmation ne change rien à la vente ni à la confirmation', async () => {
    const ventes = new FauxVentes({ touches: [{ source: 'agent', le: new Date('2026-10-20T08:00:00Z'), campaignId: null, modele: null, lanceScenario: false }] });
    const { deps, journal } = monter({ ventes, programmerLeve: true });
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande(payee))).toEqual({ statut: 200 });
    expect(ventes.enregistrees).toHaveLength(1);
    expect(journal.envois).toHaveLength(1);
  });

  it('customers/redact anonymise les commandes nommées', async () => {
    const ventes = new FauxVentes();
    const { deps } = monter({ ventes });
    await traiterWebhookShopify(deps, BOUTIQUE, 'customers/redact', { customer: { id: 9, email: null, phone: null }, orders_to_redact: [1002, 1003] });
    expect(ventes.anonymisees).toEqual([['1002', '1003']]);
  });
});

/**
 * CHAQUE COMMANDE PAYÉE D'UNE FICHE CONNUE EST ÉCRITE (segments, spec du 2026-10-31) : message branché ou non, source ou
 * non, pour que « deux commandes en 90 jours » compte toutes les commandes. Jamais une fiche créée pour ça.
 */
describe('les commandes notées pour les segments', () => {
  const payee = { processed_at: '2026-10-21T09:30:00+02:00', total_price_set: { shop_money: { amount: '49.90', currency_code: 'EUR' } } };
  const DETAILS = { payeeLe: new Date('2026-10-21T07:30:00Z'), montant: '49.90', devise: 'EUR', test: false, lignes: SANS_LIGNES };

  it('🔴 sans aucun message branché, la commande d’une fiche connue est écrite avec sa date et son montant', async () => {
    const { deps, journal } = monter({ messages: [] });
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande(payee))).toEqual({ statut: 200 });
    expect(journal.envois).toEqual([]);
    expect(journal.liees).toEqual([[T, '1002', '77', 'fiche-1', DETAILS]]);
  });

  it('un numéro sans fiche n’écrit rien, et ne crée aucune fiche', async () => {
    const { deps, journal } = monter({ messages: [] });
    const inconnu = { shipping_address: { first_name: 'Ana', phone: '+33600000099', country_code: 'FR' } };
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande({ ...payee, ...inconnu }));
    expect(journal.liees).toEqual([]);
  });

  it('une commande de test est écrite, drapeau compris : elle compte dans les segments', async () => {
    const { deps, journal } = monter({ messages: [] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande({ ...payee, test: true }));
    expect(journal.liees).toEqual([[T, '1002', '77', 'fiche-1', { ...DETAILS, test: true }]]);
  });

  it('🔴 la fiche née de la confirmation reçoit aussi la date et le montant', async () => {
    const { deps, journal } = monter();
    let appels = 0;
    // Inconnue à l'attribution, la fiche existe une fois la confirmation partie (l'envoi l'a créée).
    deps.ficheParTelephone = async () => (appels++ === 0 ? null : 'fiche-1');
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande(payee));
    expect(journal.liees).toEqual([[T, '1002', '77', 'fiche-1', DETAILS]]);
  });

  it('une panne de l’écriture ne coûte ni l’attribution ni la réponse à Shopify', async () => {
    const ventes = new FauxVentes({ touches: [{ source: 'agent', le: new Date('2026-10-20T08:00:00Z'), campaignId: null, modele: null, lanceScenario: false }] });
    const { deps } = monter({ messages: [], ventes });
    deps.store.lierCommande = async () => { throw new Error('base indisponible'); };
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande(payee))).toEqual({ statut: 200 });
    expect(ventes.enregistrees).toHaveLength(1);
  });

  it('une expédition n’apporte aucun détail : rien de connu n’est écrasé', async () => {
    const { deps, journal } = monter({ messages: [{ ...MESSAGE, evenement: 'order_fulfilled', modele: 'colis_parti', variables: [] }] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'fulfillments/create', expedition);
    expect(journal.liees).toEqual([[T, '1002', null, 'fiche-1', undefined]]);
  });
});

/**
 * LA JOIGNABILITÉ WHATSAPP DES COMMANDES (segments Shopify enrichis, lot 2b) : le classement à la commande payée, la
 * première expédition, la campagne d'un message vers sa commande, l'effacement d'une commande citée. 🔴 Tout au mieux :
 * une panne ne coûte jamais la confirmation, son issue, la réponse à Shopify ni l'effacement des fiches.
 */
describe('la joignabilité des commandes (lot 2b)', () => {
  const EXPEDIEE: MessageDeTest = { ...MESSAGE, evenement: 'order_fulfilled', modele: 'colis_parti', variables: [] };

  it('🔴 une commande payée est classée, ligne éteinte et pause comprises, sans aucun téléphone ; jamais pour une boutique coupée', async () => {
    const { deps, joignabilite } = monter({ messages: [] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande());
    await traiterWebhookShopify(deps, { ...BOUTIQUE, pause: true }, 'orders/paid', commande({ id: 1003, test: true }));
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande({ id: 1004, customer: null, shipping_address: null }));
    // Un fixe seul : du texte, mais rien que WhatsApp porte.
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande({ id: 1005, shipping_address: { first_name: 'Ana', phone: '01 45 67 89 01', country_code: 'FR' } }));
    await traiterWebhookShopify(deps, { ...BOUTIQUE, etat: 'coupee' }, 'orders/paid', commande({ id: 1006 }));
    expect(joignabilite.commandes).toEqual([
      [T, '1002', 'utilisable', false], [T, '1003', 'utilisable', true], [T, '1004', 'sans_numero', false], [T, '1005', 'invalide', false],
    ]);
  });

  it('🔴 une expédition est notée par l’identifiant de sa COMMANDE, ligne éteinte comprise, sans classement (seul le paiement en pose un)', async () => {
    const { deps, joignabilite } = monter({ messages: [] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'fulfillments/create', expedition);
    await traiterWebhookShopify(deps, BOUTIQUE, 'fulfillments/create', { ...expedition, id: 5002, name: '#1002.2', destination: null });
    expect(joignabilite.expeditions).toEqual([[T, '1002'], [T, '1002']]);
    expect(joignabilite.commandes).toEqual([]);
  });

  it('🔴 la campagne de la confirmation et celle de l’avis d’expédition sont reliées à leur commande ; rien sans campagne', async () => {
    const { deps, joignabilite } = monter({ messages: [MESSAGE, EXPEDIEE] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande());
    await traiterWebhookShopify(deps, BOUTIQUE, 'fulfillments/create', expedition);
    expect(joignabilite.envois).toEqual([[T, 's1', '1002'], [T, 's1', '1002']]);
    const vide = monter({ reponse: { statut: 200, corps: rapport({ sendId: '', recipientCount: 0, skipped: [{ index: 0, reason: 'opted_out' }] }) } });
    await traiterWebhookShopify(vide.deps, BOUTIQUE, 'orders/paid', commande());
    const refuse = monter({ reponse: { statut: 422, corps: { code: 'template_not_approved' } } });
    await traiterWebhookShopify(refuse.deps, BOUTIQUE, 'orders/paid', commande());
    expect([vide.joignabilite.envois, refuse.joignabilite.envois]).toEqual([[], []]);
  });

  it('🔴 une joignabilité en panne ne coûte ni la confirmation, ni son issue, ni la réponse à Shopify, ni l’effacement des fiches', async () => {
    const { deps, journal } = monter({ messages: [MESSAGE, EXPEDIEE], joignabilite: new FauxJoignabilite(true) });
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'orders/paid', commande())).toEqual({ statut: 200 });
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'fulfillments/create', expedition)).toEqual({ statut: 200 });
    expect(journal.envois).toHaveLength(2);
    expect(journal.issues.map(([, issue]) => issue)).toEqual(['envoye', 'envoye']);
    expect(journal.liberes).toEqual([]);
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'customers/redact', { customer: { id: 77 }, orders_to_redact: [1002] })).toEqual({ statut: 200 });
    expect(journal.effaces).toEqual([['fiche-1']]);
  });

  it('customers/redact efface les lignes des commandes citées, et seulement elles', async () => {
    const { deps, joignabilite } = monter();
    await traiterWebhookShopify(deps, BOUTIQUE, 'customers/redact', { customer: { id: 77 }, orders_to_redact: [1002, 1003] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'customers/redact', { customer: { id: 78 } });
    expect(joignabilite.effacees).toEqual([['1002', '1003'], []]);
  });
});

/**
 * 🔴 LE LIEN DE SUIVI SUR LA FICHE (agent IA, 2026-11-23). L'agent le lit avec la fiche pour répondre « où en est ma
 * commande ? ». Écrit à chaque expédition, ligne éteinte et pause comprises (une donnée, pas un envoi), jamais sur une
 * fiche créée pour l'occasion, et jamais au prix du message d'expédition.
 */
describe('le lien de suivi sur la fiche (agent IA)', () => {
  const EXPEDIEE: MessageDeTest = { ...MESSAGE, evenement: 'order_fulfilled', modele: 'colis_parti', variables: [] };

  it('🔴 il s’écrit sur la fiche du numéro de l’expédition, ligne éteinte et pause comprises', async () => {
    const { deps, journal } = monter({ messages: [] });
    await traiterWebhookShopify(deps, BOUTIQUE, 'fulfillments/create', expedition);
    await traiterWebhookShopify(deps, { ...BOUTIQUE, pause: true }, 'fulfillments/create', { ...expedition, id: 5002, tracking_url: 'https://suivi/6A2' });
    expect(journal.liens).toEqual([[T, 'fiche-1', 'https://suivi/6A1'], [T, 'fiche-1', 'https://suivi/6A2']]);
    expect(journal.envois).toEqual([]);
  });

  it('rien sans fiche, sans lien, ou avec un lien qui n’est pas une adresse http(s) entière ; rien pour une boutique coupée', async () => {
    const { deps, journal } = monter({ messages: [] });
    const autre = { ...expedition.destination, phone: '+33611111111' };
    await traiterWebhookShopify(deps, BOUTIQUE, 'fulfillments/create', { ...expedition, destination: autre });
    await traiterWebhookShopify(deps, BOUTIQUE, 'fulfillments/create', { ...expedition, tracking_url: null });
    await traiterWebhookShopify(deps, BOUTIQUE, 'fulfillments/create', { ...expedition, tracking_url: 'javascript:alert(1)' });
    await traiterWebhookShopify(deps, BOUTIQUE, 'fulfillments/create', { ...expedition, tracking_url: 'https://suivi/6A1 et la suite' });
    await traiterWebhookShopify(deps, BOUTIQUE, 'fulfillments/create', { ...expedition, tracking_url: `https://suivi/${'x'.repeat(1000)}` });
    await traiterWebhookShopify(deps, { ...BOUTIQUE, etat: 'coupee' }, 'fulfillments/create', expedition);
    expect(journal.liens).toEqual([]);
  });

  it('🔴 une écriture en panne ne coûte ni le message d’expédition, ni son issue, ni la réponse à Shopify', async () => {
    const { deps, journal } = monter({ messages: [EXPEDIEE], lienLeve: true });
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'fulfillments/create', expedition)).toEqual({ statut: 200 });
    expect(journal.envois).toHaveLength(1);
    expect(journal.issues.map(([, issue]) => issue)).toEqual(['envoye']);
    expect(journal.liberes).toEqual([]);
  });

  it('le lien se lit entier, jamais coupé à la borne d’une variable de message', () => {
    const long = `https://suivi.example/${'a'.repeat(400)}`;
    expect(lienDeSuivi({ ...expedition, tracking_url: long })).toBe(long);
    expect(lienDeSuivi({ ...expedition, tracking_url: '  http://suivi/6A1  ' })).toBe('http://suivi/6A1');
  });
});

/**
 * LES ÉTIQUETTES EN DIRECT (segments Shopify enrichis, lot 6d) : `customer.tags_added` et `customer.tags_removed`
 * s'appliquent tels quels, toujours en 200 ; l'écriture en base est éprouvée sur PGlite
 * (`tests/integration/shopify-etiquettes-webhook.integration.test.ts`).
 */
describe('les webhooks d’étiquettes (lot 6d)', () => {
  const corps = (tags: unknown[], customerId = 'gid://shopify/Customer/5001') => ({ customerId, tags, occurredAt: '2026-11-26T10:00:00.000Z' });

  it('🔴 ajoutées ou retirées : le client du GID, les étiquettes utiles (sans espaces de bord, dédupliquées), toujours 200', async () => {
    const { deps, journal } = monter();
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'customer.tags_added', corps([' VIP ', 'VIP', 'Fidèle']))).toEqual({ statut: 200 });
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'customer.tags_removed', corps(['VIP']))).toEqual({ statut: 200 });
    expect(journal.etiquettes).toEqual([
      [BOUTIQUE.tenantId, '5001', ['VIP', 'Fidèle'], 'ajout'],
      [BOUTIQUE.tenantId, '5001', ['VIP'], 'retrait'],
    ]);
    expect(journal.envois).toEqual([]);
  });

  it('les deux écritures du sujet sont acceptées', async () => {
    const { deps, journal } = monter();
    await traiterWebhookShopify(deps, BOUTIQUE, 'customers/tags_added', corps(['A']));
    await traiterWebhookShopify(deps, BOUTIQUE, 'customers/tags_removed', corps(['A']));
    expect(journal.etiquettes.map((e) => e[3])).toEqual(['ajout', 'retrait']);
  });

  it('🔴 un corps illisible, un GID qui n’est pas celui d’un client, ou une écriture en panne : 200, rien d’écrit ou rien de levé', async () => {
    const { deps, journal } = monter();
    for (const c of [{ tags: ['A'] }, corps(['A'], 'gid://shopify/Order/5001'), corps(['A'], '5001'), { customerId: 'gid://shopify/Customer/1', tags: 'A' }]) {
      expect(await traiterWebhookShopify(deps, BOUTIQUE, 'customer.tags_added', c), JSON.stringify(c)).toEqual({ statut: 200 });
    }
    expect(journal.etiquettes).toEqual([]);
    const panne = monter({ etiquettesLeve: true });
    expect(await traiterWebhookShopify(panne.deps, BOUTIQUE, 'customer.tags_added', corps(['A']))).toEqual({ statut: 200 });
  });

  it('🔴 une boutique débranchée n’écrit rien', async () => {
    const { deps, journal } = monter();
    expect(await traiterWebhookShopify(deps, { ...BOUTIQUE, etat: 'coupee' }, 'customer.tags_added', corps(['A']))).toEqual({ statut: 200 });
    expect(journal.etiquettes).toEqual([]);
  });
});

/**
 * LA FUSION DE DEUX CLIENTS (segments Shopify enrichis, lot 7d) : `customers/merge`, d'après le corps d'exemple de la doc.
 * 🔴 Seul un statut `completed` agit, toujours 200 ; l'écriture en base est éprouvée sur PGlite.
 */
describe('la fusion de deux clients Shopify (lot 7d)', () => {
  const fusion = (status: string, garde = 'gid://shopify/Customer/5001', absorbe = 'gid://shopify/Customer/5002') => ({
    admin_graphql_api_customer_kept_id: garde, admin_graphql_api_customer_deleted_id: absorbe, admin_graphql_api_job_id: null, status, errors: [],
  });

  it('🔴 terminée : tout ce qui portait l’absorbé passe au gardé, dans l’espace de la boutique, et 200', async () => {
    const { deps, journal } = monter();
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'customers/merge', fusion('completed'))).toEqual({ statut: 200 });
    expect(await traiterWebhookShopify(deps, BOUTIQUE, 'customers/merge', fusion('COMPLETED', 'gid://shopify/Customer/7', 'gid://shopify/Customer/8'))).toEqual({ statut: 200 });
    expect(journal.fusions).toEqual([[BOUTIQUE.tenantId, '5001', '5002'], [BOUTIQUE.tenantId, '7', '8']]);
    expect(journal.envois).toEqual([]);
  });

  it('🔴 demandée, en cours ou échouée : rien ne bouge, et 200', async () => {
    const { deps, journal } = monter();
    for (const s of ['failed', 'requested', 'in_progress', 'FAILED', '']) {
      expect(await traiterWebhookShopify(deps, BOUTIQUE, 'customers/merge', fusion(s)), s).toEqual({ statut: 200 });
    }
    expect(journal.fusions).toEqual([]);
  });

  it('🔴 un corps illisible ou un GID qui n’est pas celui d’un client : rien ne bouge, et 200', async () => {
    const { deps, journal } = monter();
    for (const c of [
      {}, { status: 'completed' }, fusion('completed', '5001'), fusion('completed', 'gid://shopify/Order/5001'),
      fusion('completed', 'gid://shopify/Customer/5001', 'gid://shopify/Customer/x'), { ...fusion('completed'), status: 1 }, null, 'completed',
    ]) {
      expect(await traiterWebhookShopify(deps, BOUTIQUE, 'customers/merge', c), JSON.stringify(c)).toEqual({ statut: 200 });
    }
    expect(journal.fusions).toEqual([]);
  });

  it('une écriture en panne : 200, rien de levé ; une boutique débranchée ne fusionne rien', async () => {
    const panne = monter({ fusionLeve: true });
    expect(await traiterWebhookShopify(panne.deps, BOUTIQUE, 'customers/merge', fusion('completed'))).toEqual({ statut: 200 });
    const { deps, journal } = monter();
    expect(await traiterWebhookShopify(deps, { ...BOUTIQUE, etat: 'coupee' }, 'customers/merge', fusion('completed'))).toEqual({ statut: 200 });
    expect(journal.fusions).toEqual([]);
  });
});
