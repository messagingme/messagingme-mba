import { describe, it, expect } from 'vitest';
import { OUTILS_HUBSPOT_DONNEES, PROPRIETES_RENDUES_MAX, type DepsHubspotMcp } from '../src/mcp/outils-hubspot';
import type { DepsMcp, OutilMcp } from '../src/mcp/outils';
import { RefusOutil } from '../src/mcp/saisie';
import {
  ConnecteurEnReveil, ConnecteurPasAJour, HubspotServiceError, ProprietesInconnues, ReconsentRequiredError,
  importerContactsListeHubspot, numerosDeListeHubspot, type ChampsDuPortail, type ContactsDeListeHubspot, type HubspotList,
} from '../src/crm/hubspot-service';
import type { HubspotChampsRouteDeps } from '../src/http/hubspot-champs';
import type { HubspotImportRouteDeps } from '../src/http/hubspot-import';
import type { ChampChoisi, ChampLibelle } from '../src/hubspot-workflow/champs';
import type { ContactStore, LotContacts } from '../src/crm/import';
import type { UserFieldStore } from '../src/crm/fields';
import type { UserFieldDef } from '../src/crm/types';
import { effacementsDu, remplacementPour } from '../src/crm/remplacement';
import { LimiteOffreError } from '../src/offres/refus';
import type { AuditSink } from '../src/audit/journal';
import { mcpHubspotInerte } from './routes-inertes';

/**
 * LES CHAMPS IMPORTÉS ET LES LISTES HUBSPOT DEPUIS CLAUDE (lot 7 du CSM virtuel, livraison 7.10) : les MÊMES fonctions que
 * Tools > Intégrations > HubSpot et l'import d'une liste (`lireChampsDuPortail`, `poserListeChampsHubspot`,
 * `lireListesHubspot`, `importerListeHubspot`). L'import est câblé ici comme en production (`depsHubspotImport`) : le VRAI
 * calcul des effacements (`remplacementPour` sur les numéros que l'import normalise) et le VRAI import
 * (`importerContactsListeHubspot`), sur des magasins en mémoire dont les méthodes lisent `this`. La fonction d'offre et les
 * annotations des outils sont tenues par `tests/mcp-serveur.test.ts`.
 */
const T = 't-hub';
const MOI = { userId: 'u-admin', autorisationId: 'aut-1' };
const outil = (nom: string): OutilMcp => OUTILS_HUBSPOT_DONNEES.find((o) => o.nom === nom)!;
const refusDe = (p: Promise<unknown>) => p.then(() => { throw new Error('refus attendu'); }, (e: unknown) => e);

const portail = (contact = 3): ChampsDuPortail => ({
  proprietes: {
    contact: [
      { nom: 'firstname', libelle: 'Prénom', type: 'string' },
      { nom: 'ville', libelle: 'Ville', type: 'string' },
      { nom: 'date_rdv', libelle: 'Date du rendez-vous', type: 'datetime' },
      ...Array.from({ length: Math.max(0, contact - 3) }, (_, i) => ({ nom: `prop_${i}`, libelle: `Propriété ${i}`, type: 'string' })),
    ],
    deal: [{ nom: 'montant_devis', libelle: 'Montant du devis', type: 'number' }],
  },
  calcules: [
    { cle: 'conseiller', libelle: 'Conseiller', disponible: true },
    { cle: 'document', libelle: 'PDF joint', disponible: false },
  ],
  choisis: [
    { objet: 'contact', propriete: 'ville', libelle: 'Ville' },
    { objet: 'calcule', propriete: 'document', libelle: 'PDF joint', debuts: ['Madame'] },
  ],
});

/** Les fiches de l'espace, en mémoire : la limite de l'offre, l'option « le plus ancien laisse sa place », les numéros portés. */
class FaussesFiches implements ContactStore {
  readonly lots: LotContacts[] = [];
  readonly presents = new Set<string>();
  readonly lectures: string[] = [];
  /** Les numéros que le compte des effacements a lus, et ceux que l'import a fait vérifier : ils doivent être les mêmes. */
  readonly comptes: string[] = [];
  readonly verifies: string[] = [];
  constructor(readonly limite: number | null = null, readonly remplacer = false) {}
  get comptees(): number { return this.presents.size; }
  async placesContacts(t: string, numeros: readonly string[]) {
    this.lectures.push(t);
    this.comptes.push(...numeros);
    return { limite: this.limite, comptees: this.comptees, presents: new Set(numeros.filter((n) => this.presents.has(n))), remplacer: this.remplacer };
  }
  async verifierPlaceContacts(t: string, numeros: readonly string[]): Promise<void> {
    this.verifies.push(...numeros);
    const neufs = new Set(numeros.filter((n) => !this.presents.has(n))).size;
    if (this.limite !== null && !this.remplacer && this.comptees + neufs > this.limite) throw new LimiteOffreError(t, 'contacts', this.limite);
  }
  async upsertManyByPhone(lot: LotContacts): Promise<Array<'created' | 'updated'>> {
    this.lots.push(lot);
    return lot.contacts.map((c) => {
      const connu = this.presents.has(c.phoneE164);
      this.presents.add(c.phoneE164);
      return connu ? 'updated' : 'created';
    });
  }
}
class FauxChamps implements UserFieldStore {
  async list(): Promise<UserFieldDef[]> { return []; }
  async upsert(): Promise<void> {}
}

const LISTE: HubspotList = { listId: '42', name: 'Chauds', size: 3, processingType: 'DYNAMIC' };
const CONTACTS: ContactsDeListeHubspot = {
  contacts: [{ phone: '+33612345671', name: 'Jean' }, { phone: '06 12 34 56 72', name: null }, { phone: '+33612345673', name: 'Léa' }],
  truncated: false, skippedNoPhone: 2,
};

interface Options {
  lire?: () => Promise<ChampsDuPortail>;
  poserLeve?: unknown;
  acces?: { enabled: boolean; paused: boolean };
  listes?: () => Promise<HubspotList[]>;
  lireListe?: () => Promise<ContactsDeListeHubspot>;
  fiches?: FaussesFiches;
  couteux?: number;
  sansConnecteur?: boolean;
}

function monter(o: Options = {}) {
  const ordre: string[] = [];
  const declares: ChampLibelle[][] = [];
  const poses: ChampChoisi[][] = [];
  const recherches: Array<string | undefined> = [];
  const lus: string[] = [];
  const journal: Array<{ tenant: string; userId: string | null; action: string; cible: { kind: string; id: string }; detail: unknown }> = [];
  const audit: AuditSink = async (tenant, acteur, action, cible, detail) => { journal.push({ tenant, userId: acteur.userId, action, cible, detail }); };
  const fiches = o.fiches ?? new FaussesFiches();
  const importDeps = { contacts: fiches, userFields: new FauxChamps() };
  let restants = o.couteux ?? 10;
  let consommes = 0;

  const champs: HubspotChampsRouteDeps = {
    lire: async (t) => { ordre.push(`lire:${t}`); return o.lire ? o.lire() : portail(); },
    declarer: async (t, c) => { ordre.push(`declarer:${t}`); declares.push([...c]); },
    poser: async (t, c) => {
      ordre.push(`poser:${t}`);
      if (o.poserLeve) throw o.poserLeve;
      poses.push([...c]);
      return c.map((x) => ({ ...x, libelle: `lu:${x.propriete}` }));
    },
  };
  // Le câblage de production (`depsHubspotImport`, `src/index.ts`), sur ces magasins.
  const listes: HubspotImportRouteDeps = {
    audit,
    listsAccess: async () => o.acces ?? { enabled: true, paused: false },
    fetchLists: async (t, q) => { ordre.push(`listes:${t}`); recherches.push(q); return o.listes ? o.listes() : [LISTE]; },
    lireListe: async (t, id) => { ordre.push(`lireListe:${t}`); lus.push(id); return o.lireListe ? o.lireListe() : CONTACTS; },
    effacements: async (t, liste) => effacementsDu(await remplacementPour(importDeps.contacts, t, async () => numerosDeListeHubspot(liste, importDeps))),
    importerListe: (t, liste, nom) => importerContactsListeHubspot(importDeps, t, liste, nom),
  };
  const hubspot: DepsHubspotMcp = {
    ...mcpHubspotInerte.hubspot,
    champs: o.sansConnecteur ? null : champs,
    listes: o.sansConnecteur ? null : listes,
  };
  const couteux = {
    consommer: async () => {
      consommes += 1;
      if (restants <= 0) return { accepte: false, attenteMs: 30_000 };
      restants -= 1;
      return { accepte: true, attenteMs: 0 };
    },
  };
  return {
    deps: { hubspot, couteux } as unknown as DepsMcp, ordre, declares, poses, recherches, lus, journal, fiches,
    consommes: () => consommes,
  };
}

describe('get_hubspot_fields', () => {
  it('lit la liste choisie avec la clé de chaque champ de fiche, les calculés, et les propriétés du portail', async () => {
    const m = monter();
    expect(await outil('get_hubspot_fields').executer(m.deps, T, {}, MOI)).toEqual({
      connected: true,
      chosen: [
        { object: 'contact', property: 'ville', label: 'Ville', field: 'hs_contact_ville' },
        { object: 'computed', property: 'document', label: 'PDF joint', field: 'hs_calc_document', starts: ['Madame'] },
      ],
      max: 20,
      computed: [
        { property: 'conseiller', label: 'Conseiller', available: true, field: 'hs_calc_conseiller' },
        { property: 'document', label: 'PDF joint', available: false, field: 'hs_calc_document' },
      ],
      properties: {
        contact: {
          total: 3,
          items: [
            { name: 'firstname', label: 'Prénom', type: 'string' }, { name: 'ville', label: 'Ville', type: 'string' },
            { name: 'date_rdv', label: 'Date du rendez-vous', type: 'datetime' },
          ],
        },
        deal: { total: 1, items: [{ name: 'montant_devis', label: 'Montant du devis', type: 'number' }] },
      },
    });
    expect(m.ordre).toEqual([`lire:${T}`]);
  });

  it('filtre par nom ou libellé, sans casse, et borne les propriétés rendues ; total dit combien correspondent', async () => {
    const grand = monter({ lire: async () => portail(PROPRIETES_RENDUES_MAX + 50) });
    const tout = await outil('get_hubspot_fields').executer(grand.deps, T, {}, MOI) as { properties: { contact: { total: number; items: unknown[] } } };
    expect(tout.properties.contact.total).toBe(PROPRIETES_RENDUES_MAX + 50);
    expect(tout.properties.contact.items).toHaveLength(PROPRIETES_RENDUES_MAX);
    const r = await outil('get_hubspot_fields').executer(monter().deps, T, { query: 'RENDEZ' }, MOI) as { properties: { contact: { total: number; items: Array<{ name: string }> }; deal: { total: number } } };
    expect(r.properties.contact).toEqual({ total: 1, items: [{ name: 'date_rdv', label: 'Date du rendez-vous', type: 'datetime' }] });
    expect(r.properties.deal.total).toBe(0);
    const parNom = await outil('get_hubspot_fields').executer(monter().deps, T, { query: 'montant' }, MOI) as { properties: { deal: { total: number } } };
    expect(parNom.properties.deal.total).toBe(1);
    expect(await refusDe(outil('get_hubspot_fields').executer(monter().deps, T, { query: 'x'.repeat(101) }, MOI))).toMatchObject({ code: 'invalid_args' });
  });

  it('un portail non relié dit connected false ; le réveil, la mise à jour et la ré-autorisation sont des refus dits', async () => {
    const absent = monter({ lire: async () => { throw new HubspotServiceError(404, 'tenant_not_connected', false); } });
    expect(await outil('get_hubspot_fields').executer(absent.deps, T, {}, MOI)).toEqual({ connected: false });
    const reveil = await refusDe(outil('get_hubspot_fields').executer(monter({ lire: async () => { throw new ConnecteurEnReveil(); } }).deps, T, {}, MOI));
    expect(reveil).toBeInstanceOf(RefusOutil);
    expect(reveil).toMatchObject({ code: 'unavailable', precisions: { reessayerDansS: 20, cause: 'connecteur_en_reveil' } });
    // 🔴 Jamais « aucun champ » quand le connecteur n'a pas encore la route.
    expect(await refusDe(outil('get_hubspot_fields').executer(monter({ lire: async () => { throw new ConnecteurPasAJour(); } }).deps, T, {}, MOI)))
      .toMatchObject({ code: 'unavailable', precisions: { cause: 'mise_a_jour_en_cours' } });
    const reco = await refusDe(outil('get_hubspot_fields').executer(monter({ lire: async () => { throw new ReconsentRequiredError('https://hub/install'); } }).deps, T, {}, MOI));
    expect(reco).toMatchObject({ code: 'conflict', precisions: { cause: 'reconsent_required', action: 'https://hub/install' } });
    expect((reco as Error).message).toContain('connect_hubspot');
  });

  it('sans connecteur sur l’instance : refusé avant tout appel', async () => {
    expect(await refusDe(outil('get_hubspot_fields').executer(monter({ sansConnecteur: true }).deps, T, {}, MOI))).toMatchObject({ code: 'unavailable' });
  });
});

describe('set_hubspot_fields', () => {
  it('🔴 la liste ENTIÈRE posée : les champs de fiche déclarés AVANT la pose, les libellés relus chez le connecteur, la liste rendue', async () => {
    const m = monter();
    const r = await outil('set_hubspot_fields').executer(m.deps, T, {
      fields: [
        { object: 'contact', property: 'date_rdv' }, { object: 'deal', property: 'montant_devis' },
        { object: 'computed', property: 'document', starts: ['Madame', 'Monsieur'] },
      ],
    }, MOI);
    expect(m.ordre).toEqual([`lire:${T}`, `declarer:${T}`, `poser:${T}`]);
    // Le type HubSpot vient du connecteur, jamais de l'appel : une date et heure devient un champ « date et heure ».
    expect(m.declares[0]).toEqual([
      { objet: 'contact', propriete: 'date_rdv', libelle: 'Date du rendez-vous', typeHubspot: 'datetime' },
      { objet: 'deal', propriete: 'montant_devis', libelle: 'Montant du devis', typeHubspot: 'number' },
      { objet: 'calcule', propriete: 'document', libelle: 'PDF joint', debuts: ['Madame', 'Monsieur'] },
    ]);
    expect(m.poses[0]).toEqual([
      { objet: 'contact', propriete: 'date_rdv' }, { objet: 'deal', propriete: 'montant_devis' },
      { objet: 'calcule', propriete: 'document', debuts: ['Madame', 'Monsieur'] },
    ]);
    expect(r).toEqual({
      chosen: [
        { object: 'contact', property: 'date_rdv', label: 'lu:date_rdv', field: 'hs_contact_date_rdv' },
        { object: 'deal', property: 'montant_devis', label: 'lu:montant_devis', field: 'hs_deal_montant_devis' },
        { object: 'computed', property: 'document', label: 'lu:document', field: 'hs_calc_document', starts: ['Madame', 'Monsieur'] },
      ],
    });
  });

  it('une liste vide est permise : plus aucun champ n’est importé', async () => {
    const m = monter();
    expect(await outil('set_hubspot_fields').executer(m.deps, T, { fields: [] }, MOI)).toEqual({ chosen: [] });
    expect(m.poses).toEqual([[]]);
  });

  it('🔴 une propriété inconnue du portail est refusée avec son nom, et RIEN n’est déclaré ni posé', async () => {
    const m = monter();
    const e = await refusDe(outil('set_hubspot_fields').executer(m.deps, T, { fields: [{ object: 'contact', property: 'disparue' }, { object: 'contact', property: 'ville' }] }, MOI));
    expect(e).toMatchObject({ code: 'invalid_args', precisions: { cause: 'propriete_inconnue' } });
    expect((e as Error).message).toContain('contact:disparue');
    expect(m.declares).toEqual([]);
    expect(m.poses).toEqual([]);
    // Le connecteur, qui relit le portail, peut aussi la refuser à la pose.
    const pose = monter({ poserLeve: new ProprietesInconnues([{ objet: 'deal', propriete: 'montant_devis' }]) });
    const e2 = await refusDe(outil('set_hubspot_fields').executer(pose.deps, T, { fields: [{ object: 'deal', property: 'montant_devis' }] }, MOI));
    expect(e2).toMatchObject({ code: 'invalid_args', precisions: { cause: 'propriete_inconnue' } });
    expect((e2 as Error).message).toContain('deal:montant_devis');
  });

  it('les formes fausses sont refusées avant tout appel ; les bornes de l’écran (doublon, 20 au plus, débuts du seul document) aussi', async () => {
    const cas: unknown[] = [
      undefined, 'ville', [{ object: 'societe', property: 'nom' }], [{ object: 'contact' }], [{ object: 'contact', property: 'ville', label: 'x' }],
      Array.from({ length: 21 }, (_, i) => ({ object: 'contact', property: `p_${i}` })),
      // Les débuts ne vont qu'au calculé document : ailleurs, le refus le dit, avant tout appel.
      [{ object: 'computed', property: 'conseiller', starts: ['Madame'] }], [{ object: 'contact', property: 'document', starts: ['Madame'] }],
    ];
    for (const fields of cas) {
      const m = monter();
      expect(await refusDe(outil('set_hubspot_fields').executer(m.deps, T, { fields }, MOI)), JSON.stringify(fields)).toMatchObject({ code: 'invalid_args' });
      expect(m.ordre, JSON.stringify(fields)).toEqual([]);
    }
    for (const fields of [
      [{ object: 'contact', property: 'ville' }, { object: 'contact', property: 'ville' }],
      [{ object: 'contact', property: 'Ville' }],
      [{ object: 'computed', property: 'document', starts: ['x'.repeat(41)] }],
    ]) {
      const m = monter();
      expect(await refusDe(outil('set_hubspot_fields').executer(m.deps, T, { fields }, MOI)), JSON.stringify(fields)).toMatchObject({ code: 'invalid_args' });
      expect(m.poses, JSON.stringify(fields)).toEqual([]);
    }
  });

  it('des débuts hors du calculé document : le refus dit où ils vont, au lieu du refus commun du corps', async () => {
    for (const fields of [[{ object: 'computed', property: 'conseiller', starts: ['Madame'] }], [{ object: 'deal', property: 'document', starts: ['Madame'] }]]) {
      const e = await refusDe(outil('set_hubspot_fields').executer(monter().deps, T, { fields }, MOI));
      expect((e as Error).message, JSON.stringify(fields)).toContain('fields[0].starts');
    }
  });

  it('un portail non relié est un refus qui dit connect_hubspot', async () => {
    const m = monter({ lire: async () => { throw new HubspotServiceError(409, 'portal_disconnected', false); } });
    const e = await refusDe(outil('set_hubspot_fields').executer(m.deps, T, { fields: [] }, MOI));
    expect(e).toMatchObject({ code: 'conflict', precisions: { cause: 'hubspot_non_relie' } });
    expect((e as Error).message).toContain('connect_hubspot');
  });
});

describe('list_hubspot_lists', () => {
  it('les listes du portail, la recherche transmise', async () => {
    const m = monter();
    expect(await outil('list_hubspot_lists').executer(m.deps, T, { query: ' chaud ' }, MOI)).toEqual({
      available: true, lists: [{ id: '42', name: 'Chauds', size: 3, processing_type: 'DYNAMIC' }],
    });
    expect(m.recherches).toEqual(['chaud']);
  });

  it('🔴 réglage éteint ou synchro en pause : indisponibles, SANS appeler le connecteur, la cause dite', async () => {
    const eteint = monter({ acces: { enabled: false, paused: false } });
    expect(await outil('list_hubspot_lists').executer(eteint.deps, T, {}, MOI)).toEqual({ available: false, reason: 'lists_off' });
    expect(eteint.ordre).toEqual([]);
    const pause = monter({ acces: { enabled: true, paused: true } });
    expect(await outil('list_hubspot_lists').executer(pause.deps, T, {}, MOI)).toEqual({ available: false, reason: 'paused' });
    expect(pause.ordre).toEqual([]);
  });

  it('la lecture des listes non accordée rend le lien ; un portail non relié se dit', async () => {
    const reco = monter({ listes: async () => { throw new ReconsentRequiredError('https://hub/install?grant=lists'); } });
    expect(await outil('list_hubspot_lists').executer(reco.deps, T, {}, MOI)).toEqual({
      available: true, reason: 'reconsent_required', reconsent_url: 'https://hub/install?grant=lists', lists: [],
    });
    const absent = monter({ listes: async () => { throw new HubspotServiceError(404, 'tenant_not_connected', false); } });
    expect(await outil('list_hubspot_lists').executer(absent.deps, T, {}, MOI)).toEqual({ available: false, reason: 'not_linked' });
  });
});

describe('import_hubspot_list', () => {
  it('importe la liste comme la console : fiches consentantes, source hubspot_list, autorité import (un STOP reste un STOP), tag, journal', async () => {
    const m = monter();
    m.fiches.presents.add('+33612345673');
    const r = await outil('import_hubspot_list').executer(m.deps, T, { list_id: '42', list_name: 'Chauds' }, MOI);
    expect(r).toEqual({
      created: 2, updated: 1, skipped: 0, errors: [], skipped_no_phone: 2, truncated: false, tag: 'HubSpot: Chauds', oldest_deleted: 0,
    });
    expect(m.lus).toEqual(['42']);
    expect(m.fiches.lots).toHaveLength(1);
    expect(m.fiches.lots[0]).toMatchObject({ tenantId: T, optInStatus: 'opted_in', optInSource: 'hubspot_list', tags: ['HubSpot: Chauds'], autorite: 'import' });
    expect(m.fiches.lots[0]!.contacts.map((c) => c.phoneE164)).toEqual(['+33612345671', '+33612345672', '+33612345673']);
    // Le journal d'audit de la console, signé de la personne, sans le nom de la liste.
    expect(m.journal).toEqual([{
      tenant: T, userId: MOI.userId, action: 'hubspot.import', cible: { kind: 'liste_hubspot', id: '42' },
      detail: { crees: 2, misAJour: 1, ignores: 0, sansTelephone: 2, tronque: false },
    }]);
    expect(m.consommes()).toBe(1);
  });

  it('sans nom, le tag porte l’identifiant de la liste', async () => {
    const m = monter();
    expect(await outil('import_hubspot_list').executer(m.deps, T, { list_id: '42' }, MOI)).toMatchObject({ tag: 'HubSpot: 42' });
  });

  it('🔴 un espace plein qui fait de la place : refusé avec le nombre des plus anciens effacés, RIEN n’est écrit, puis accepté avec delete_oldest', async () => {
    // Limite 3, deux fiches dont un numéro de la liste : deux numéros neufs pour une place libre, un effacement.
    const fiches = new FaussesFiches(3, true);
    fiches.presents.add('+33600000001');
    fiches.presents.add('+33612345673');
    const m = monter({ fiches });
    const e = await refusDe(outil('import_hubspot_list').executer(m.deps, T, { list_id: '42', list_name: 'Chauds' }, MOI));
    expect(e).toMatchObject({ code: 'conflict', precisions: { cause: 'effacements_a_accepter' } });
    expect((e as Error).message).toContain('delete_oldest: 1');
    expect((e as Error).message).toContain('le contact le plus ancien');
    expect(fiches.lots).toEqual([]);
    expect(m.journal).toEqual([]);
    expect(await refusDe(outil('import_hubspot_list').executer(m.deps, T, { list_id: '42', delete_oldest: 0 }, MOI))).toMatchObject({ code: 'conflict' });
    expect(fiches.lots).toEqual([]);
    const r = await outil('import_hubspot_list').executer(m.deps, T, { list_id: '42', list_name: 'Chauds', delete_oldest: 1 }, MOI);
    expect(r).toMatchObject({ created: 2, updated: 1, oldest_deleted: 1 });
    expect(fiches.lots).toHaveLength(1);
    // Le compte se fait sur l'espace de l'appel, jamais un autre.
    expect(new Set(fiches.lectures)).toEqual(new Set([T]));
  });

  it('un numéro présent deux fois dans la liste, sous deux écritures, ne compte qu’une fois', async () => {
    const fiches = new FaussesFiches(2, true);
    fiches.presents.add('+33600000001');
    const doublon: ContactsDeListeHubspot = {
      contacts: [{ phone: '+33612345671', name: 'Jean' }, { phone: '06 12 34 56 71', name: null }, { phone: '+33612345672', name: null }],
      truncated: false, skippedNoPhone: 0,
    };
    const e = await refusDe(outil('import_hubspot_list').executer(monter({ fiches, lireListe: async () => doublon }).deps, T, { list_id: '42' }, MOI));
    expect((e as Error).message).toContain('delete_oldest: 1');
  });

  it('🔴 le compte des effacements lit EXACTEMENT les numéros que l’import fait vérifier : format national, espaces, doublon, numéro illisible, numéro déjà porté', async () => {
    const fiches = new FaussesFiches(10, true);
    fiches.presents.add('+33612345673');
    const melee: ContactsDeListeHubspot = {
      contacts: [
        { phone: '+33612345671', name: 'Jean' }, { phone: '06 12 34 56 71', name: null }, { phone: '0612345672', name: null },
        { phone: 'pas un numéro', name: null }, { phone: '+33 6 12 34 56 73', name: 'Léa' },
      ],
      truncated: false, skippedNoPhone: 0,
    };
    const m = monter({ fiches, lireListe: async () => melee });
    expect(await outil('import_hubspot_list').executer(m.deps, T, { list_id: '42' }, MOI)).toMatchObject({ oldest_deleted: 0 });
    expect(new Set(fiches.comptes)).toEqual(new Set(fiches.verifies));
    expect(new Set(fiches.verifies)).toEqual(new Set(['+33612345671', '+33612345672', '+33612345673']));
  });

  it('une liste inconnue du portail est un refus « introuvable », jamais une panne', async () => {
    const m = monter({ lireListe: async () => { throw new HubspotServiceError(404, 'list_not_found', false); } });
    const e = await refusDe(outil('import_hubspot_list').executer(m.deps, T, { list_id: '999' }, MOI));
    expect(e).toMatchObject({ code: 'not_found', precisions: { cause: 'list_not_found' } });
    expect((e as Error).message).toContain('list_hubspot_lists');
    expect(m.fiches.lots).toEqual([]);
  });

  it('plusieurs effacements se disent au pluriel ; un espace qui a de la place n’a rien à accepter', async () => {
    const plein = new FaussesFiches(1, true);
    plein.presents.add('+33600000001');
    const e = await refusDe(outil('import_hubspot_list').executer(monter({ fiches: plein }).deps, T, { list_id: '42' }, MOI));
    expect((e as Error).message).toContain('les 3 contacts les plus anciens');
    expect((e as Error).message).toContain('delete_oldest: 3');
    const large = new FaussesFiches(100, true);
    expect(await outil('import_hubspot_list').executer(monter({ fiches: large }).deps, T, { list_id: '42' }, MOI)).toMatchObject({ created: 3, oldest_deleted: 0 });
  });

  it('un espace plein SANS l’option : le refus de l’offre, avec son lien, et rien n’est écrit', async () => {
    const fiches = new FaussesFiches(2, false);
    fiches.presents.add('+33600000001');
    const m = monter({ fiches });
    const e = await refusDe(outil('import_hubspot_list').executer(m.deps, T, { list_id: '42' }, MOI));
    expect(e).toMatchObject({ code: 'plan_limit', precisions: { cause: 'plan_limit_reached' } });
    expect((e as RefusOutil).precisions.action).toMatch(/^https?:\/\//);
    expect(fiches.lots).toEqual([]);
    expect(m.journal).toEqual([]);
  });

  it('réglage éteint, synchro en pause, ré-autorisation, portail absent : des refus dits, aucun contact importé', async () => {
    const eteint = monter({ acces: { enabled: false, paused: false } });
    expect(await refusDe(outil('import_hubspot_list').executer(eteint.deps, T, { list_id: '42' }, MOI))).toMatchObject({ code: 'conflict', precisions: { cause: 'lists_off' } });
    expect(eteint.lus).toEqual([]);
    const pause = monter({ acces: { enabled: true, paused: true } });
    const ePause = await refusDe(outil('import_hubspot_list').executer(pause.deps, T, { list_id: '42' }, MOI));
    expect(ePause).toMatchObject({ code: 'conflict', precisions: { cause: 'paused' } });
    expect((ePause as Error).message).toContain('pour chaque numéro en pause');
    expect(pause.lus).toEqual([]);
    const reco = monter({ lireListe: async () => { throw new ReconsentRequiredError('https://hub/install?grant=lists'); } });
    expect(await refusDe(outil('import_hubspot_list').executer(reco.deps, T, { list_id: '42' }, MOI)))
      .toMatchObject({ code: 'conflict', precisions: { cause: 'reconsent_required', action: 'https://hub/install?grant=lists' } });
    expect(reco.fiches.lots).toEqual([]);
    // Sans adresse, la cause reste la ré-autorisation (jamais « listes éteintes »).
    const sansLien = monter({ lireListe: async () => { throw new ReconsentRequiredError(''); } });
    const eSansLien = await refusDe(outil('import_hubspot_list').executer(sansLien.deps, T, { list_id: '42' }, MOI));
    expect(eSansLien).toMatchObject({ code: 'conflict', precisions: { cause: 'reconsent_required' } });
    expect((eSansLien as RefusOutil).precisions.action).toBeUndefined();
    const absent = monter({ lireListe: async () => { throw new HubspotServiceError(404, 'tenant_not_connected', false); } });
    expect(await refusDe(outil('import_hubspot_list').executer(absent.deps, T, { list_id: '42' }, MOI))).toMatchObject({ code: 'conflict', precisions: { cause: 'hubspot_non_relie' } });
    for (const m of [eteint, pause, reco, absent]) expect(m.journal).toEqual([]);
  });

  it('🔴 le plafond des opérations lourdes se consomme AVANT la lecture de la liste : refusé, rien n’est lu', async () => {
    const m = monter({ couteux: 0 });
    expect(await refusDe(outil('import_hubspot_list').executer(m.deps, T, { list_id: '42' }, MOI))).toMatchObject({ code: 'rate_limited' });
    expect(m.lus).toEqual([]);
    expect(m.fiches.lots).toEqual([]);
  });

  it('les arguments faux sont refusés avant le plafond et avant tout appel', async () => {
    for (const args of [
      {}, { list_id: '' }, { list_id: '4 2' }, { list_id: 'abc' }, { list_id: '../42' }, { list_id: '1'.repeat(21) }, { list_id: 42 },
      { list_id: '42', list_name: ' ' }, { list_id: '42', delete_oldest: -1 }, { list_id: '42', delete_oldest: 1.5 },
    ]) {
      const m = monter();
      expect(await refusDe(outil('import_hubspot_list').executer(m.deps, T, args, MOI)), JSON.stringify(args)).toMatchObject({ code: 'invalid_args' });
      expect(m.consommes(), JSON.stringify(args)).toBe(0);
      expect(m.lus, JSON.stringify(args)).toEqual([]);
    }
  });

  it('sans connecteur sur l’instance : refusé avant le plafond', async () => {
    const m = monter({ sansConnecteur: true });
    expect(await refusDe(outil('import_hubspot_list').executer(m.deps, T, { list_id: '42' }, MOI))).toMatchObject({ code: 'unavailable' });
    expect(m.consommes()).toBe(0);
  });
});
