import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { BulkEdits, BulkTarget, ContactRow } from '../src/crm/contact-store.pg';
import type { LotContacts } from '../src/crm/import';
import type { UserFieldDef } from '../src/crm/types';
import { normalizeContactFilters, parseBulkTarget, type ContactsRouteDeps } from '../src/http/contacts';
import type { ImportRouteDeps } from '../src/http/import';
import { nettoyerEtiquettes } from '../src/crm/poser-etiquette';
import { nonEmpty } from '../src/http/scope';
import { refusSaisieJson } from '../src/crm/fields';
import { CORPS_OPAQUE_5XX } from '../web/lib/partage/textes-serveur';
import { DROITS } from '../src/offres/offres';
import { CLES_SEGMENT, filtreSegment } from '../web/lib/partage/segments';
import { collectionsInertes, contactsDepInerte, contactsInertes, etiquettesInertes, historiqueContactInerte, journalMuet, klaviyoInerte } from './routes-inertes';
// Les schémas de la livraison 8c-3 : les parties (1) et (3) seulement (la partie (2) se joue aussi sur le code d'avant).
import { corpsBlocage, corpsEnMasse, corpsPurge, saisieDeContact } from '../src/http/contacts';
import { corpsApercuImport, saisieImportCsv } from '../src/http/import';
import { saisieFicheOperateur } from '../src/crm/editer-fiche-operateur';
import { CHAMPS } from './parite/champs';

/**
 * LES SEPT ROUTES DES CONTACTS QUI LISAIENT LEUR CORPS SANS SCHÉMA (CSM, B10, livraison 8c-3, plan
 * `docs/superpowers/plans/2026-11-26-csm-lot1-i-reste-du-lot.md`, livraison 8).
 *
 * 🔴 CE QUE CE FICHIER TIENT, sur des chemins de MASSE et de consentement que la console emprunte (l'action en masse de la
 * liste, l'import CSV, la purge, la fiche) : (1) chaque route lit son corps par le schéma exporté que la parité des champs
 * compare à l'outil, et son effet suit ce que le schéma rend ; (2) rien ne change dans ce qu'elle répond, sur les corps
 * réels de la console et sur les corps limites (statut, phrase, ordre des refus, tolérances, et la place d'une conversion
 * qui lève), ces tests passant aussi sur le code d'avant la livraison ; (3) chaque schéma, seul, accepte ce que la lecture
 * d'avant acceptait et rend ce qu'elle lisait, valeur par valeur sur un corpus large. Une exception voulue depuis, la
 * livraison 8d (décision de Julien du 2026-12-02) : l'accord d'un import est un booléen, son bloc à la fin du fichier.
 */

const SECRET = 'test-secret';
let adminTok = '';
beforeAll(async () => {
  adminTok = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
});
afterEach(() => { vi.restoreAllMocks(); });
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const authentification = () => ({ users: noUsers, secret: SECRET });
/** Les plafonds de débit à 0 : ces routes coûteuses sont appelées des dizaines de fois par test. */
const SANS_PLAFOND = { utilisateurParMinute: 0, couteuxParMinute: 0 };

/** Un appel de l'admin de t1 ; le corps part tel quel en JSON, une chaîne, un tableau ou `null` compris. */
async function appel(server: FastifyInstance, methode: 'POST' | 'PATCH', chemin: string, corps: unknown) {
  const res = await server.inject({
    method: methode,
    url: `/tenants/t1${chemin}`,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
    payload: JSON.stringify(corps),
  });
  return { statut: res.statusCode, corps: res.json<Record<string, unknown>>() };
}

/** Une valeur dont la forme texte lève (`String`) : elle situe une conversion dans l'ordre des refus. */
const QUI_LEVE = { toString: 1 };
const OPAQUE = { statut: 500, corps: { error: CORPS_OPAQUE_5XX } };
/** La phrase d'un champ JSON saisi à la main (`refusSaisieJson`, partagée par la fiche, la création et la masse). */
const JSON_REFUSE = refusSaisieJson('json', 'Réponse')!;

// ----- Les montages : chaque module sur ses faux, et ce qu'il écrit relevé. -----

const CONTACT: ContactRow = {
  id: 'c1', phoneE164: '+33611111111', bsuid: null, externalId: null, profileName: 'Marc', optInStatus: 'opted_in',
  fields: { prenom: 'Marc' }, tags: ['vip'], createdAt: '2026-07-10T00:00:00.000Z', blockedAt: null,
  whatsappJoignable: null, whatsappJoignableLe: null, risque: null,
};
const CHAMPS_DE_L_ESPACE: UserFieldDef[] = [
  { key: 'prenom', label: 'Prénom', type: 'text' },
  { key: 'ville', label: 'Ville', type: 'text' },
  { key: 'age', label: 'Âge', type: 'number' },
  { key: 'reponse', label: 'Réponse', type: 'json' },
];

function contacts() {
  const releve = {
    bloques: [] as Array<[string, boolean]>,
    fiches: [] as Array<{ contactId: string; edits: unknown }>,
    masse: [] as Array<{ target: BulkTarget; edits: BulkEdits }>,
    crees: [] as Array<Record<string, unknown>>,
    cibles: [] as BulkTarget[],
    purges: [] as string[][],
    traces: [] as Array<{ action: string; detail: unknown }>,
  };
  const defs = [...CHAMPS_DE_L_ESPACE];
  const deps: ContactsRouteDeps = {
    ...contactsInertes,
    audit: async (_t, _acteur, action, _cible, detail) => { releve.traces.push({ action, detail }); },
    createOneContact: async (_t, entree) => { releve.crees.push(entree); return { status: 'created', contactId: 'c-neuf' }; },
    contacts: {
      ...contactsDepInerte,
      setBlocked: async (_t, id, bloque) => { releve.bloques.push([id, bloque]); return id === 'c1'; },
      applyEdits: async (_t, id, edits) => {
        releve.fiches.push({ contactId: id, edits });
        return id === 'c1' ? { contact: CONTACT, addedTags: [], consentementChange: edits.optInStatus !== undefined } : null;
      },
      applyEditsMany: async (_t, target, edits) => { releve.masse.push({ target, edits }); return { affected: 2, stopsGardes: 1 }; },
      contactIdsForTarget: async (_t, target) => { releve.cibles.push(target); return ['c1', 'c2']; },
      purgeMany: async (_t, ids) => { releve.purges.push([...ids]); return { purges: ids.length, conversations: 3, messages: 9, analyses: 1, listeAgent: [], effacement: 'eff-1' }; },
    },
    // Un champ socle absent se matérialise à la première écriture, comme en production (`defPourEcriture`).
    ensureSocleField: async (_t, key, label, type) => { if (!defs.some((d) => d.key === key)) defs.push({ key, label, type }); },
    champs: { list: async () => defs },
    contactHistory: { ...historiqueContactInerte, getContactHistory: async () => null, listSendsForExport: async () => null },
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: authentification(), plafonds: SANS_PLAFOND, contacts: deps }), releve };
}

function importation() {
  const releve = {
    lots: [] as Array<{ autorite: string; optInStatus: string; tags: string[]; telephones: string[]; noms: Array<string | null>; champs: unknown[] }>,
  };
  const champs: UserFieldDef[] = [];
  const deps: ImportRouteDeps = {
    contacts: {
      verifierPlaceContacts: async () => {},
      upsertManyByPhone: async (lot: LotContacts) => {
        releve.lots.push({
          autorite: lot.autorite, optInStatus: lot.optInStatus, tags: lot.tags ?? [],
          telephones: lot.contacts.map((c) => c.phoneE164), noms: lot.contacts.map((c) => c.profileName), champs: lot.contacts.map((c) => c.fields),
        });
        return lot.contacts.map(() => 'created' as const);
      },
      list: async () => [],
      query: async () => [],
      count: async () => 0,
      idsForFilters: async () => [],
      suiviSegments: async () => ({ boutique: null }),
      produitsVus: async () => [],
      placesContacts: async () => ({ limite: null, comptees: 0, presents: new Set<string>(), remplacer: false }),
    },
    userFields: { list: async () => champs, upsert: async (_t, def) => { champs.push(def); } },
    audit: journalMuet,
    collections: collectionsInertes,
    etiquettesShopify: etiquettesInertes,
    klaviyo: klaviyoInerte,
    fonctions: async () => DROITS.entreprise.fonctions,
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: authentification(), plafonds: SANS_PLAFOND, import: deps }), releve };
}

/** Le CSV de l'écran d'import, et le mapping qu'il renvoie après l'aperçu (`CsvImport`). */
const CSV = 'Nom,Téléphone,Ville\nJulie,+33611111111,Lyon\nMarc,0622222222,Paris';
const MAPPING = { columns: { Nom: { target: 'name' }, Téléphone: { target: 'phone' }, Ville: { target: 'custom', key: 'ville' } } };

// ----- (1) Chaque route lit son corps par le schéma exporté que la parité compare, et son effet suit ce qu'il rend. -----

describe('🔴 chaque route lit son corps par le schéma que la parité des champs compare à l’outil', { timeout: 60_000 }, () => {
  it('la parité déclare, pour chacune des sept routes, le schéma même que la route applique', () => {
    const declares: Array<[string, unknown]> = [
      ['PATCH /contacts/:contactId/blocked', corpsBlocage], ['PATCH /contacts/:contactId', saisieFicheOperateur],
      ['POST /contacts', saisieDeContact], ['POST /contacts/import/preview', corpsApercuImport], ['POST /contacts/import', saisieImportCsv],
      ['POST /contacts/bulk', corpsEnMasse], ['POST /contacts/purge', corpsPurge],
    ];
    for (const [cle, schema] of declares) expect((CHAMPS[cle] as { schema?: unknown } | undefined)?.schema, cle).toBe(schema);
    // La cible de la masse et celle de la purge : un seul schéma, l'analyseur partagé.
    expect(corpsEnMasse.shape.target).toBe(corpsPurge.shape.target);
  });

  /*
   * L'espion ne fait pas que compter : il fait rendre au schéma une AUTRE valeur valide que celle du corps, et l'effet doit
   * la suivre (une route qui appellerait le schéma puis lirait le corps à côté resterait sinon verte). Un schéma lu entier
   * reçoit le corps entier, clé de trop comprise ; un schéma lu champ par champ (pour tenir l'ordre des refus) reçoit son champ.
   */
  type Espionnable = { safeParse: (v: unknown) => unknown };

  it('le blocage, la création d’un contact et l’aperçu d’un import : le schéma reçoit le corps entier, l’effet suit ce qu’il rend', async () => {
    const m = contacts();
    let espion = vi.spyOn(corpsBlocage as Espionnable, 'safeParse').mockReturnValueOnce({ success: true, data: { blocked: false } });
    const blocage = { blocked: true, en_trop: 1 };
    expect(await appel(m.server, 'PATCH', '/contacts/c1/blocked', blocage)).toEqual({ statut: 200, corps: { contactId: 'c1', blocked: false } });
    expect(espion).toHaveBeenCalledWith(blocage);
    expect(m.releve.bloques).toEqual([['c1', false]]);
    espion.mockRestore();

    const saisie = { phone: '+33611111111', name: 'Julie', optIn: true, en_trop: 1 };
    espion = vi.spyOn(saisieDeContact as Espionnable, 'safeParse')
      .mockReturnValueOnce({ success: true, data: { phone: '+33622222222', name: 'Autre', fields: {}, tags: ['salon'], optIn: false, bsuid: 'FR.9' } });
    expect((await appel(m.server, 'POST', '/contacts', saisie)).statut).toBe(201);
    expect(espion).toHaveBeenCalledWith(saisie);
    expect(m.releve.crees).toEqual([{ phone: '+33622222222', name: 'Autre', tags: ['salon'], optIn: false, bsuid: 'FR.9' }]);
    espion.mockRestore();
    await m.server.close();

    const i = importation();
    const apercu = { csv: 'Autre\nx', en_trop: 1 };
    espion = vi.spyOn(corpsApercuImport as Espionnable, 'safeParse').mockReturnValueOnce({ success: true, data: { csv: CSV } });
    const r = await appel(i.server, 'POST', '/contacts/import/preview', apercu);
    expect(espion).toHaveBeenCalledWith(apercu);
    expect(r.corps.headers).toEqual(['Nom', 'Téléphone', 'Ville']);
    await i.server.close();
  });

  it('la fiche : chaque champ lu par sa part du schéma, dans l’ordre de ses refus, et l’écriture suit ce qu’elle rend', async () => {
    const { server, releve } = contacts();
    const s = saisieFicheOperateur.shape;
    const cas: Array<[Espionnable, string, unknown, unknown, Record<string, unknown>]> = [
      [s.fields, 'fields', { ville: 'Lyon' }, { ville: 'Paris' }, { fields: { ville: 'Paris' } }],
      [s.addTags, 'addTags', ['vip'], ['salon'], { addTags: ['salon'] }],
      [s.removeTags, 'removeTags', ['vip'], ['salon'], { removeTags: ['salon'] }],
      [s.removeFields, 'removeFields', ['ville'], ['age'], { removeFields: ['age'] }],
      [s.profileName, 'profileName', 'Marc', 'Paul', { profileName: 'Paul' }],
      [s.optInStatus, 'optInStatus', 'opted_in', 'opted_out', { optInStatus: 'opted_out' }],
    ];
    for (const [schema, cle, lu, rendu, ecrit] of cas) {
      const espion = vi.spyOn(schema, 'safeParse').mockReturnValueOnce({ success: true, data: rendu });
      expect((await appel(server, 'PATCH', '/contacts/c1', { [cle]: lu, en_trop: 1 })).statut, cle).toBe(200);
      expect(espion, cle).toHaveBeenCalledWith(lu);
      expect(releve.fiches.at(-1)?.edits, cle).toMatchObject(ecrit);
      espion.mockRestore();
    }
    await server.close();
  });

  it('la masse et la purge : la cible puis l’action, ou la confirmation puis la cible, et l’effet suit ce qu’elles rendent', async () => {
    const { server, releve } = contacts();
    const action = { type: 'add_tag', tags: ['vip'] };
    let espion = vi.spyOn(corpsEnMasse.shape.target as Espionnable, 'safeParse').mockReturnValueOnce({ success: true, data: { ids: ['c9'] } });
    expect((await appel(server, 'POST', '/contacts/bulk', { target: { ids: ['c1'] }, action, en_trop: 1 })).statut).toBe(200);
    expect(espion).toHaveBeenCalledWith({ ids: ['c1'] });
    expect(releve.masse.at(-1)).toEqual({ target: { ids: ['c9'] }, edits: { addTags: ['vip'] } });
    espion.mockRestore();
    espion = vi.spyOn(corpsEnMasse.shape.action as Espionnable, 'safeParse').mockReturnValueOnce({ success: true, data: { type: 'remove_tag', tags: ['salon'] } });
    expect((await appel(server, 'POST', '/contacts/bulk', { target: { ids: ['c1'] }, action })).statut).toBe(200);
    expect(espion).toHaveBeenCalledWith(action);
    expect(releve.masse.at(-1)).toEqual({ target: { ids: ['c1'] }, edits: { removeTags: ['salon'] } });
    espion.mockRestore();

    // La confirmation n'a qu'une valeur valide : la route suit le VERDICT du schéma, dans les deux sens.
    espion = vi.spyOn(corpsPurge.shape.confirm as Espionnable, 'safeParse').mockReturnValueOnce({ success: true, data: 'SUPPRIMER' });
    expect((await appel(server, 'POST', '/contacts/purge', { target: { ids: ['c1'] }, confirm: 'oui' })).statut).toBe(200);
    expect(espion).toHaveBeenCalledWith('oui');
    espion.mockRestore();
    espion = vi.spyOn(corpsPurge.shape.confirm as Espionnable, 'safeParse').mockReturnValueOnce({ success: false, error: new Error('non') });
    expect((await appel(server, 'POST', '/contacts/purge', { target: { ids: ['c1'] }, confirm: 'SUPPRIMER' })).statut).toBe(400);
    espion.mockRestore();
    espion = vi.spyOn(corpsPurge.shape.target as Espionnable, 'safeParse').mockReturnValueOnce({ success: true, data: { ids: ['c7'] } });
    expect((await appel(server, 'POST', '/contacts/purge', { target: { ids: ['c1'] }, confirm: 'SUPPRIMER', en_trop: 1 })).statut).toBe(200);
    expect(espion).toHaveBeenCalledWith({ ids: ['c1'] });
    expect(releve.cibles.at(-1)).toEqual({ ids: ['c7'] });
    espion.mockRestore();
    await server.close();
  });

  it('l’import : le corps entier part à importerCsv, qui lit chaque champ par sa part du schéma ; l’effet suit ce qu’elle rend', async () => {
    const s = saisieImportCsv.shape;
    const cas: Array<{ schema: Espionnable; cle: string; lu: unknown; rendu: unknown; effet: (l: { autorite: string; optInStatus: string; tags: string[]; telephones: string[] }) => unknown; attendu: unknown; partout?: boolean }> = [
      { schema: s.csv, cle: 'csv', lu: CSV, rendu: 'Téléphone\n+33633333333', effet: (l) => l.telephones, attendu: ['+33633333333'] },
      { schema: s.tags, cle: 'tags', lu: ['vip'], rendu: ['salon'], effet: (l) => l.tags, attendu: ['salon'] },
      { schema: s.mapping, cle: 'mapping', lu: MAPPING, rendu: { columns: { Ville: { target: 'phone' } } }, effet: (l) => l.telephones, attendu: [] },
      // L'accord, lu par la route (pour l'autorité) ET par `importerCsv` (pour l'import) : le même schéma, les deux fois.
      { schema: s.optIn, cle: 'optIn', lu: true, rendu: false, effet: (l) => [l.autorite, l.optInStatus], attendu: ['import', 'unknown'], partout: true },
    ];
    for (const c of cas) {
      const { server, releve } = importation();
      const espion = vi.spyOn(c.schema, 'safeParse');
      if (c.partout) espion.mockReturnValue({ success: true, data: c.rendu });
      else espion.mockReturnValueOnce({ success: true, data: c.rendu });
      const corps = { csv: CSV, mapping: MAPPING, tags: ['vip'], optIn: true, en_trop: 1 };
      expect((await appel(server, 'POST', '/contacts/import', corps)).statut, c.cle).toBe(200);
      expect(espion, c.cle).toHaveBeenCalledWith(c.lu);
      // Une ligne sans numéro lisible est écartée sans lot : seul le premier lot compte ici.
      expect(releve.lots[0] === undefined ? [] : c.effet(releve.lots[0]), c.cle).toEqual(c.attendu);
      espion.mockRestore();
      await server.close();
    }
  });
});

// ----- (2) Rien ne change dans ce que la route répond (ces tests passent aussi sur le code d'avant la livraison). -----

describe('le blocage répond comme avant', () => {
  it('un booléen, rien d’autre ; une clé inconnue est ignorée ; un contact inconnu, 404', async () => {
    const { server, releve } = contacts();
    const REQUIS = { statut: 400, corps: { error: 'blocked (booléen) requis' } };
    // Les corps de la console : la fiche (`basculerBlocage`) et les contacts bloqués (`BlockedContacts`).
    expect(await appel(server, 'PATCH', '/contacts/c1/blocked', { blocked: true })).toEqual({ statut: 200, corps: { contactId: 'c1', blocked: true } });
    expect(await appel(server, 'PATCH', '/contacts/c1/blocked', { blocked: false, inconnue: 1 })).toEqual({ statut: 200, corps: { contactId: 'c1', blocked: false } });
    for (const corps of [{ blocked: 'true' }, { blocked: 1 }, { blocked: null }, {}, [true], 'true', null]) {
      expect(await appel(server, 'PATCH', '/contacts/c1/blocked', corps), JSON.stringify(corps)).toEqual(REQUIS);
    }
    expect(await appel(server, 'PATCH', '/contacts/c-inconnu/blocked', { blocked: true })).toEqual({ statut: 404, corps: { error: 'contact inconnu' } });
    expect(releve.bloques).toEqual([['c1', true], ['c1', false], ['c-inconnu', true]]);
    await server.close();
  });
});

describe('🔴 le blocage entre au journal d’audit (lot J2)', () => {
  it('bloquer puis débloquer : une ligne chacun, la fiche pour cible, aucun détail ; un contact inconnu, aucune', async () => {
    const { server, releve } = contacts();
    await appel(server, 'PATCH', '/contacts/c1/blocked', { blocked: true });
    await appel(server, 'PATCH', '/contacts/c1/blocked', { blocked: false });
    await appel(server, 'PATCH', '/contacts/c-inconnu/blocked', { blocked: true });
    expect(releve.traces).toEqual([{ action: 'contact.bloque', detail: {} }, { action: 'contact.debloque', detail: {} }]);
    await server.close();
  });
});

describe('la fiche répond comme avant', () => {
  it('les corps de la console : une valeur, un champ vidé, une étiquette posée ou retirée, le nom, le consentement', async () => {
    const { server, releve } = contacts();
    const corps: Array<Record<string, unknown>> = [
      { fields: { ville: 'Lyon' } }, { removeFields: ['ville'] }, { addTags: ['salon'] }, { removeTags: ['vip'] },
      { profileName: 'Julie Martin' }, { profileName: null }, { optInStatus: 'opted_in' }, { optInStatus: 'opted_out' },
    ];
    for (const c of corps) expect(await appel(server, 'PATCH', '/contacts/c1', c), JSON.stringify(c)).toEqual({ statut: 200, corps: { contact: CONTACT } });
    const vide = { fields: {}, removeFields: [], addTags: [], removeTags: [] };
    expect(releve.fiches.map((f) => f.edits)).toEqual([
      { ...vide, fields: { ville: 'Lyon' } }, { ...vide, removeFields: ['ville'] }, { ...vide, addTags: ['salon'] }, { ...vide, removeTags: ['vip'] },
      { ...vide, profileName: 'Julie Martin' }, { ...vide, profileName: null }, { ...vide, optInStatus: 'opted_in' }, { ...vide, optInStatus: 'opted_out' },
    ]);
    expect(await appel(server, 'PATCH', '/contacts/c-inconnu', { addTags: ['salon'] })).toEqual({ statut: 404, corps: { error: 'contact inconnu' } });
    await server.close();
  });

  it('les tolérances : ce qui n’a pas sa forme ne pose rien, une valeur se lit par sa forme texte, un nom se rogne et se coupe', async () => {
    const { server, releve } = contacts();
    const vide = { fields: {}, removeFields: [], addTags: [], removeTags: [] };
    const cas: Array<[Record<string, unknown>, Record<string, unknown>]> = [
      [{ profileName: '   ' }, { ...vide, profileName: null }],
      [{ profileName: `  ${'n'.repeat(250)} ` }, { ...vide, profileName: 'n'.repeat(200) }],
      [{ fields: 5, addTags: 'vip', removeTags: {}, removeFields: 'ville', profileName: 'X', optInStatus: undefined }, { ...vide, profileName: 'X' }],
      [{ addTags: [' vip ', 'vip', 5, '', 'e'.repeat(70)] }, { ...vide, addTags: ['vip', '5', 'e'.repeat(64)] }],
      [{ removeTags: [null, true, ' a '] }, { ...vide, removeTags: ['null', 'true', 'a'] }],
      [{ removeFields: [' ville ', 'ville', 5, '', null] }, { ...vide, removeFields: ['ville', '5', 'null'] }],
      [{ removeFields: Array.from({ length: 60 }, (_, n) => `c${n}`) }, { ...vide, removeFields: Array.from({ length: 50 }, (_, n) => `c${n}`) }],
      // Une valeur se lit par sa forme texte, et se juge au type du champ : `null` devient le texte « null ».
      [{ fields: { age: 42, prenom: null } }, { ...vide, fields: { age: '42', prenom: 'null' } }],
      [{ fields: [{ ville: 'x' }], addTags: ['a'] }, { ...vide, addTags: ['a'] }],
    ];
    for (const [corps, ecrit] of cas) {
      expect((await appel(server, 'PATCH', '/contacts/c1', corps)).statut, JSON.stringify(corps)).toBe(200);
      expect(releve.fiches.at(-1)?.edits, JSON.stringify(corps)).toEqual(ecrit);
    }
    await server.close();
  });

  it('🔴 les refus, dans l’ordre d’avant : un champ avant le nom, le nom avant le consentement, « rien à modifier » en dernier', async () => {
    const { server, releve } = contacts();
    const RIEN = 'rien à modifier (fields / removeFields / addTags / removeTags / profileName / optInStatus)';
    const cas: Array<[unknown, string]> = [
      [{ fields: { inconnu: 'x' }, profileName: 5, optInStatus: 'non' }, 'champ inconnu : inconnu'],
      [{ fields: { ville: 'Lyon', reponse: '{}' }, profileName: 5 }, JSON_REFUSE],
      [{ fields: { age: 'abc' }, optInStatus: 'non' }, 'valeur invalide pour « Âge » (number)'],
      [{ profileName: 5, optInStatus: 'non' }, 'profileName invalide'], [{ profileName: ['X'] }, 'profileName invalide'],
      [{ optInStatus: 'unknown' }, 'consentement invalide (opted_in | opted_out)'], [{ optInStatus: null, addTags: ['a'] }, 'consentement invalide (opted_in | opted_out)'],
      [{}, RIEN], ['texte', RIEN], [[], RIEN], [null, RIEN], [{ inconnue: 1 }, RIEN], [{ addTags: [' ', ''], removeFields: ['  '] }, RIEN],
    ];
    for (const [corps, phrase] of cas) {
      expect(await appel(server, 'PATCH', '/contacts/c1', corps), JSON.stringify(corps)).toEqual({ statut: 400, corps: { error: phrase } });
    }
    expect(releve.fiches).toEqual([]);
    await server.close();
  });

  it('🔴 une conversion qui lève reste à sa place d’avant : les étiquettes avant les champs, les champs avant les clés à vider', async () => {
    const { server, releve } = contacts();
    expect(await appel(server, 'PATCH', '/contacts/c1', { addTags: [QUI_LEVE], fields: { inconnu: 'x' } })).toEqual(OPAQUE);
    expect(await appel(server, 'PATCH', '/contacts/c1', { fields: { inconnu: 'x' }, removeFields: [QUI_LEVE] }))
      .toEqual({ statut: 400, corps: { error: 'champ inconnu : inconnu' } });
    expect(await appel(server, 'PATCH', '/contacts/c1', { removeFields: [QUI_LEVE], profileName: 5 })).toEqual(OPAQUE);
    expect(await appel(server, 'PATCH', '/contacts/c1', { fields: { ville: QUI_LEVE }, profileName: 5 })).toEqual(OPAQUE);
    expect(releve.fiches).toEqual([]);
    await server.close();
  });
});

describe('la création d’un contact répond comme avant', () => {
  it('le corps de la console (« Ajouter un contact ») : le numéro, le nom, le prénom et l’e-mail, les étiquettes, le BSUID, l’accord', async () => {
    const { server, releve } = contacts();
    const corps = { phone: '+33612345678', name: 'Julie', fields: { prenom: 'Julie', email: 'julie@exemple.fr' }, tags: ['salon'], bsuid: 'FR.123', optIn: true };
    expect(await appel(server, 'POST', '/contacts', corps)).toEqual({ statut: 201, corps: { status: 'created', contactId: 'c-neuf' } });
    expect(await appel(server, 'POST', '/contacts', { phone: '+33612345678', optIn: false })).toEqual({ statut: 201, corps: { status: 'created', contactId: 'c-neuf' } });
    expect(releve.crees).toEqual([
      { phone: '+33612345678', name: 'Julie', fields: { prenom: 'Julie', email: 'julie@exemple.fr' }, tags: ['salon'], optIn: true, bsuid: 'FR.123' },
      { phone: '+33612345678', tags: [], optIn: false },
    ]);
    expect(releve.traces.map((t) => [t.action, t.detail])).toEqual([['contact.created', { status: 'created', optIn: true }], ['contact.created', { status: 'created', optIn: false }]]);
    await server.close();
  });

  // L'accord d'une autre forme qu'un booléen, toléré ici jusqu'à la relecture de la 8d (2026-12-02), est refusé depuis : ses
  // cas ont quitté ces tolérances pour le bloc « l'accord est un booléen », à la fin du fichier.
  it('les tolérances : un nom ou un BSUID se rogne et se coupe, l’accord absent vaut oui', async () => {
    const { server, releve } = contacts();
    const cas: Array<[Record<string, unknown>, Record<string, unknown>]> = [
      [{ phone: ' +33612345678 ', name: '  ', bsuid: 5, tags: 'salon', fields: [] }, { phone: '+33612345678', tags: [], optIn: true }],
      [{ phone: '+33612345678', name: ` ${'n'.repeat(130)} `, bsuid: ` ${'b'.repeat(210)} ` }, { phone: '+33612345678', name: 'n'.repeat(120), tags: [], optIn: true, bsuid: 'b'.repeat(200) }],
      [{ phone: '+33612345678', name: ['X'] }, { phone: '+33612345678', tags: [], optIn: true }],
      [{ phone: '+33612345678', tags: [' vip ', 'vip', 7, ''] }, { phone: '+33612345678', tags: ['vip', '7'], optIn: true }],
      // Une valeur se lit par sa forme texte et sans ses blancs ; vide ou null, elle est ignorée.
      [{ phone: '+33612345678', fields: { prenom: '   ', age: 42, ville: null } }, { phone: '+33612345678', fields: { age: '42' }, tags: [], optIn: true }],
    ];
    for (const [corps, cree] of cas) {
      expect((await appel(server, 'POST', '/contacts', corps)).statut, JSON.stringify(corps)).toBe(201);
      expect(releve.crees.at(-1), JSON.stringify(corps)).toEqual(cree);
    }
    await server.close();
  });

  it('🔴 les refus : le numéro d’abord, puis chaque champ ; une conversion qui lève reste à sa place d’avant', async () => {
    const { server, releve } = contacts();
    const cas: Array<[unknown, number, unknown]> = [
      [{ phone: 5, fields: { inconnu: 'x' } }, 400, { error: 'téléphone requis' }], [{ phone: '   ' }, 400, { error: 'téléphone requis' }],
      [{}, 400, { error: 'téléphone requis' }], ['+33612345678', 400, { error: 'téléphone requis' }], [[], 400, { error: 'téléphone requis' }],
      [null, 400, { error: 'téléphone requis' }],
      [{ phone: '+33612345678', fields: { inconnu: 'x' } }, 400, { error: 'champ inconnu : inconnu' }],
      [{ phone: '+33612345678', fields: { reponse: '{}' } }, 400, { error: JSON_REFUSE }],
      [{ phone: '+33612345678', fields: { age: 'abc' } }, 400, { error: 'valeur invalide pour « Âge » (number)' }],
      // La conversion des étiquettes vient après le numéro et les champs, celle d'une valeur avant son champ.
      [{ phone: '', tags: [QUI_LEVE] }, 400, { error: 'téléphone requis' }],
      [{ phone: '+33612345678', fields: { inconnu: 'x' }, tags: [QUI_LEVE] }, 400, { error: 'champ inconnu : inconnu' }],
      [{ phone: '+33612345678', tags: [QUI_LEVE] }, 500, OPAQUE.corps],
      [{ phone: '+33612345678', fields: { inconnu: QUI_LEVE } }, 500, OPAQUE.corps],
    ];
    for (const [corps, statut, reponse] of cas) {
      expect(await appel(server, 'POST', '/contacts', corps), JSON.stringify(corps)).toEqual({ statut, corps: reponse });
    }
    expect(releve.crees).toEqual([]);
    await server.close();
  });
});

// L'import lit son fichier hors de la boucle (un worker) : sous la charge de la suite entière, ses cas dépassent 5 s.
describe('l’import répond comme avant', { timeout: 60_000 }, () => {
  it('l’aperçu : le CSV de l’écran, passé tel quel ; ce qui n’est pas un texte non vide est refusé avec sa phrase', async () => {
    const { server } = importation();
    const r = await appel(server, 'POST', '/contacts/import/preview', { csv: CSV });
    expect(r.statut).toBe(200);
    expect(r.corps).toMatchObject({ headers: ['Nom', 'Téléphone', 'Ville'], rowCount: 2, mapping: MAPPING });
    // Tel quel : rogné, ce TSV perdrait sa première cellule d'en-tête, vide, et ses colonnes glisseraient.
    const tsv = await appel(server, 'POST', '/contacts/import/preview', { csv: '\tNom\tTéléphone\n1\tJulie\t+33611111111' });
    expect(tsv.statut).toBe(200);
    expect((tsv.corps.headers as string[]).slice(-2)).toEqual(['Nom', 'Téléphone']);
    for (const corps of [{ csv: '  \n ' }, { csv: 5 }, { csv: ['a'] }, {}, 'Nom,Téléphone', null, []]) {
      expect(await appel(server, 'POST', '/contacts/import/preview', corps), JSON.stringify(corps)).toEqual({ statut: 400, corps: { error: 'csv requis (texte brut)' } });
    }
    await server.close();
  });

  it('l’import de l’écran : le fichier, la correspondance des colonnes, les étiquettes, l’accord et l’autorité qu’il donne', async () => {
    const coche = importation();
    const rapport = await appel(coche.server, 'POST', '/contacts/import', { csv: CSV, optIn: true, tags: ['salon'], mapping: MAPPING });
    expect(rapport).toEqual({ statut: 200, corps: { created: 2, updated: 0, skipped: 0, errors: [] } });
    expect(coche.releve.lots).toEqual([{
      autorite: 'import_csv_coche', optInStatus: 'opted_in', tags: ['salon'], telephones: ['+33611111111', '+33622222222'],
      noms: ['Julie', 'Marc'], champs: [{ ville: 'Lyon' }, { ville: 'Paris' }],
    }]);
    await coche.server.close();
    const sans = importation();
    expect((await appel(sans.server, 'POST', '/contacts/import', { csv: CSV, optIn: false })).statut).toBe(200);
    expect(sans.releve.lots.map((l) => [l.autorite, l.optInStatus, l.tags])).toEqual([['import', 'unknown', []]]);
    await sans.server.close();
  });

  // L'accord d'une autre forme qu'un booléen, toléré ici jusqu'au 2026-12-02, est refusé depuis (B10, livraison 8d) : ses cas
  // ont quitté ces tolérances pour le bloc « l'accord d'un import est un booléen », plus bas.
  it('les tolérances : l’accord absent vaut oui, des étiquettes en texte « a, b », une colonne jugée par l’import', async () => {
    const cas: Array<[Record<string, unknown>, unknown]> = [
      [{ csv: CSV }, ['import_csv_coche', 'opted_in', [], 2]],
      [{ csv: CSV, tags: ' a, b ,a,, ' }, ['import_csv_coche', 'opted_in', ['a', 'b'], 2]],
      [{ csv: CSV, tags: 5 }, ['import_csv_coche', 'opted_in', [], 2]],
      [{ csv: CSV, tags: [' vip ', 'vip', 7, ''] }, ['import_csv_coche', 'opted_in', ['vip', '7'], 2]],
      // Une colonne qui n'a pas sa forme est écartée par l'import, comme une cible inconnue : le fichier passe.
      [{ csv: CSV, mapping: { columns: { Nom: 'name', Téléphone: { target: 'phone' }, Ville: { target: 'bogus' } } } }, ['import_csv_coche', 'opted_in', [], 2]],
      [{ csv: CSV, mapping: { columns: { Nom: { target: 'name' }, Téléphone: { target: 'phone' } }, autre: 1 } }, ['import_csv_coche', 'opted_in', [], 2]],
    ];
    for (const [corps, attendu] of cas) {
      const { server, releve } = importation();
      expect((await appel(server, 'POST', '/contacts/import', corps)).statut, JSON.stringify(corps)).toBe(200);
      const l = releve.lots[0]!;
      expect([l.autorite, l.optInStatus, l.tags, l.telephones.length], JSON.stringify(corps)).toEqual(attendu);
      await server.close();
    }
  });

  it('🔴 les refus : le CSV, puis la conversion des étiquettes, puis le mapping, dans cet ordre', async () => {
    const { server, releve } = importation();
    const CSV_REQUIS = { statut: 400, corps: { error: 'csv requis (texte brut)' } };
    const MAPPING_INVALIDE = { statut: 400, corps: { error: 'mapping invalide (columns requis)' } };
    const cas: Array<[unknown, unknown]> = [
      [{ csv: '  ', mapping: null }, CSV_REQUIS], [{ csv: 5 }, CSV_REQUIS], [{}, CSV_REQUIS], ['csv', CSV_REQUIS], [null, CSV_REQUIS],
      [{ csv: CSV, mapping: null }, MAPPING_INVALIDE], [{ csv: CSV, mapping: [] }, MAPPING_INVALIDE], [{ csv: CSV, mapping: {} }, MAPPING_INVALIDE],
      [{ csv: CSV, mapping: { columns: [] } }, MAPPING_INVALIDE], [{ csv: CSV, mapping: { columns: 'Nom' } }, MAPPING_INVALIDE], [{ csv: CSV, mapping: 'x' }, MAPPING_INVALIDE],
      [{ csv: ' ', tags: [QUI_LEVE], mapping: null }, CSV_REQUIS],
      [{ csv: CSV, tags: [QUI_LEVE], mapping: null }, OPAQUE],
      // Une colonne `null` fait lever l'import lui-même, comme avant (la route ne juge pas les colonnes).
      [{ csv: CSV, mapping: { columns: { Téléphone: null } } }, OPAQUE],
    ];
    for (const [corps, reponse] of cas) expect(await appel(server, 'POST', '/contacts/import', corps), JSON.stringify(corps)).toEqual(reponse);
    expect(releve.lots).toEqual([]);
    await server.close();
  });
});

describe('l’action en masse répond comme avant', () => {
  /** Ce que l'analyseur partagé lit d'une cible, ou la phrase de son refus : il existait avant la livraison. */
  const cibleLue = (cible: unknown): BulkTarget => parseBulkTarget(cible)!;
  const refusDuFiltre = (filtres: unknown): string => { try { normalizeContactFilters(filtres); return 'lu'; } catch (e) { return (e as Error).message; } };
  const SEGMENT = { filters: { fieldFilters: [filtreSegment(CLES_SEGMENT.etiquetteShopify, { etiquettes: ['Fidèle'], mode: 'toutes' })] } };

  it('les corps de la console : chaque action, par identifiants, par filtres et exclusions, par segment', async () => {
    const { server, releve } = contacts();
    const parFiltres = { filters: { tags: ['vip'], tagMode: 'or', optIn: 'opted_in', fieldFilters: [{ key: 'ville', op: 'eq', value: 'Lyon' }] }, excludeIds: ['c3'] };
    const cas: Array<[Record<string, unknown>, unknown, BulkEdits]> = [
      [{ target: { ids: ['c1', 'c2'] }, action: { type: 'add_tag', tags: ['salon'] } }, { affected: 2 }, { addTags: ['salon'] }],
      [{ target: parFiltres, action: { type: 'remove_tag', tags: ['vip'] } }, { affected: 2 }, { removeTags: ['vip'] }],
      [{ target: { ids: ['c1'] }, action: { type: 'set_field', key: 'ville', value: 'Lyon' } }, { affected: 2 }, { setField: { key: 'ville', value: 'Lyon' } }],
      [{ target: parFiltres, action: { type: 'set_optin', value: 'opted_out' } }, { affected: 2, stopsGardes: 1 }, { setOptIn: 'opted_out' }],
      [{ target: { ids: ['c1'] }, action: { type: 'set_optin', value: 'opted_in' } }, { affected: 2, stopsGardes: 1 }, { setOptIn: 'opted_in' }],
      // La copie d'une étiquette ou d'un segment Shopify (`FiltresEtiquettesShopify`, `FiltresSegmentsShopify`).
      [{ target: SEGMENT, action: { type: 'add_tag', tags: ['Fidèle Shopify'] } }, { affected: 2 }, { addTags: ['Fidèle Shopify'] }],
    ];
    for (const [corps, reponse, edits] of cas) {
      expect(await appel(server, 'POST', '/contacts/bulk', corps), JSON.stringify(corps)).toEqual({ statut: 200, corps: reponse });
      expect(releve.masse.at(-1), JSON.stringify(corps)).toEqual({ target: cibleLue(corps.target), edits });
    }
    expect(releve.traces.map((t) => [t.action, t.detail])).toEqual([['contact.optout', { affected: 2, stopsGardes: 1 }], ['contact.optin', { affected: 2, stopsGardes: 1 }]]);
    await server.close();
  });

  it('les tolérances : des identifiants et des étiquettes nettoyés, des filtres illisibles qui visent tout, une clé rognée, une valeur lue en texte', async () => {
    const { server, releve } = contacts();
    const cas: Array<[Record<string, unknown>, BulkTarget, BulkEdits]> = [
      [{ target: { ids: [' c1 ', 'c1', 5] }, action: { type: 'add_tag', tags: [' vip ', 'vip', 7, ''] } }, { ids: ['c1', '5'] }, { addTags: ['vip', '7'] }],
      [{ target: { ids: [], filters: null }, action: { type: 'remove_tag', tags: ['vip'] } }, { filters: {}, excludeIds: [] }, { removeTags: ['vip'] }],
      [{ target: { ids: 'c1', filters: 5, excludeIds: [' c2 ', 7] }, action: { type: 'add_tag', tags: ['a'] } }, { filters: {}, excludeIds: ['c2', '7'] }, { addTags: ['a'] }],
      [{ target: { ids: ['c1'] }, action: { type: 'set_field', key: ' ville ', value: 42 } }, { ids: ['c1'] }, { setField: { key: 'ville', value: '42' } }],
      [{ target: { ids: ['c1'] }, action: { type: 'set_field', key: 'ville', value: true } }, { ids: ['c1'] }, { setField: { key: 'ville', value: 'true' } }],
      [{ target: { ids: ['c1'] }, action: { type: 'add_tag', tags: ['a'], key: 'ville', value: 'x' }, inconnue: 1 }, { ids: ['c1'] }, { addTags: ['a'] }],
    ];
    for (const [corps, target, edits] of cas) {
      expect((await appel(server, 'POST', '/contacts/bulk', corps)).statut, JSON.stringify(corps)).toBe(200);
      expect(releve.masse.at(-1), JSON.stringify(corps)).toEqual({ target, edits });
    }
    await server.close();
  });

  it('🔴 les refus, dans l’ordre d’avant : la cible avant l’action, chaque action avec sa phrase', async () => {
    const { server, releve } = contacts();
    const CIBLE = 'cible invalide (target: { ids } ou { filters, excludeIds })';
    const INCONNUE = 'action inconnue (add_tag | remove_tag | set_field | set_optin)';
    const risque = { risque: 'enorme' };
    expect(refusDuFiltre(risque)).not.toBe('lu');
    const ok = { ids: ['c1'] };
    const cas: Array<[unknown, string]> = [
      [{ target: { ids: ['  '] }, action: { type: 'bogus' } }, CIBLE], [{ action: { type: 'add_tag', tags: ['a'] } }, CIBLE],
      [{ target: [], action: { type: 'add_tag', tags: ['a'] } }, CIBLE], [{ target: { ids: [] } }, CIBLE], [{ target: {} }, CIBLE],
      [{ target: { excludeIds: ['c1'] }, action: 'add_tag' }, CIBLE], ['texte', CIBLE], [[], CIBLE], [null, CIBLE],
      [{ target: { filters: risque }, action: { type: 'bogus' } }, refusDuFiltre(risque)],
      [{ target: ok, action: { type: 'add_tag', tags: [] } }, 'tag(s) requis'], [{ target: ok, action: { type: 'remove_tag', tags: [' ', ''] } }, 'tag(s) requis'],
      [{ target: ok, action: { type: 'add_tag', tags: 'vip' } }, 'tag(s) requis'], [{ target: ok, action: { type: 'add_tag' } }, 'tag(s) requis'],
      [{ target: ok, action: { type: 'set_field', key: '  ', value: 'x' } }, 'champ requis (key)'], [{ target: ok, action: { type: 'set_field', key: 5 } }, 'champ requis (key)'],
      [{ target: ok, action: { type: 'set_field', key: 'inconnu', value: 'x' } }, 'champ inconnu : inconnu'],
      [{ target: ok, action: { type: 'set_field', key: 'reponse', value: '{}' } }, JSON_REFUSE],
      [{ target: ok, action: { type: 'set_field', key: 'age', value: 'abc' } }, 'valeur invalide pour « Âge » (number)'],
      // Absente ou null, la valeur se lit vide, et un champ texte la refuse.
      [{ target: ok, action: { type: 'set_field', key: 'ville', value: null } }, 'valeur invalide pour « Ville » (text)'],
      [{ target: ok, action: { type: 'set_field', key: 'ville' } }, 'valeur invalide pour « Ville » (text)'],
      [{ target: ok, action: { type: 'set_optin', value: 'unknown' } }, 'valeur requise (opted_in | opted_out)'], [{ target: ok, action: { type: 'set_optin' } }, 'valeur requise (opted_in | opted_out)'],
      [{ target: ok, action: { type: 'bogus' } }, INCONNUE], [{ target: ok, action: 'add_tag' }, INCONNUE], [{ target: ok, action: null }, INCONNUE],
      [{ target: ok }, INCONNUE], [{ target: ok, action: [] }, INCONNUE], [{ target: ok, action: { type: 5 } }, INCONNUE], [{ target: ok, action: {} }, INCONNUE],
    ];
    for (const [corps, phrase] of cas) {
      expect(await appel(server, 'POST', '/contacts/bulk', corps), JSON.stringify(corps)).toEqual({ statut: 400, corps: { error: phrase } });
    }
    expect(releve.masse).toEqual([]);
    await server.close();
  });

  it('🔴 une conversion qui lève reste à sa place d’avant : après la cible, et la valeur d’un champ après son champ', async () => {
    const { server, releve } = contacts();
    expect(await appel(server, 'POST', '/contacts/bulk', { target: 'x', action: { type: 'add_tag', tags: [QUI_LEVE] } }))
      .toEqual({ statut: 400, corps: { error: 'cible invalide (target: { ids } ou { filters, excludeIds })' } });
    expect(await appel(server, 'POST', '/contacts/bulk', { target: { ids: ['c1'] }, action: { type: 'add_tag', tags: [QUI_LEVE] } })).toEqual(OPAQUE);
    expect(await appel(server, 'POST', '/contacts/bulk', { target: { ids: ['c1'] }, action: { type: 'set_field', key: 'inconnu', value: QUI_LEVE } }))
      .toEqual({ statut: 400, corps: { error: 'champ inconnu : inconnu' } });
    expect(await appel(server, 'POST', '/contacts/bulk', { target: { ids: ['c1'] }, action: { type: 'set_field', key: 'ville', value: QUI_LEVE } })).toEqual(OPAQUE);
    expect(await appel(server, 'POST', '/contacts/bulk', { target: { ids: [QUI_LEVE] }, action: { type: 'bogus' } })).toEqual(OPAQUE);
    expect(releve.masse).toEqual([]);
    await server.close();
  });
});

describe('la purge répond comme avant', () => {
  it('le corps de la console : la cible et la confirmation ; chaque fiche effacée tracée', async () => {
    const { server, releve } = contacts();
    for (const target of [{ ids: ['c1', 'c2'] }, { filters: { tags: ['ancien'] }, excludeIds: ['c3'] }]) {
      expect(await appel(server, 'POST', '/contacts/purge', { target, confirm: 'SUPPRIMER' }))
        .toEqual({ statut: 200, corps: { purges: 2, conversations: 3, messages: 9, analyses: 1, effacement: 'eff-1' } });
      expect(releve.cibles.at(-1)).toEqual(parseBulkTarget(target));
    }
    expect(releve.purges).toEqual([['c1', 'c2'], ['c1', 'c2']]);
    expect(releve.traces.map((t) => t.action)).toEqual(['contact.purged', 'contact.purged', 'contact.purged', 'contact.purged']);
    await server.close();
  });

  it('🔴 la confirmation d’abord : une cible, même illisible ou qui ferait lever, n’est lue qu’ensuite', async () => {
    const { server, releve } = contacts();
    const CONFIRMER = { statut: 400, corps: { error: "suppression irréversible : envoyer confirm: 'SUPPRIMER' pour confirmer" } };
    const cas: Array<[unknown, unknown]> = [
      [{ target: { ids: ['c1'] } }, CONFIRMER], [{ target: { ids: ['c1'] }, confirm: 'supprimer' }, CONFIRMER], [{ confirm: true }, CONFIRMER],
      ['SUPPRIMER', CONFIRMER], [null, CONFIRMER], [[], CONFIRMER], [{ target: 'x', confirm: 'non' }, CONFIRMER],
      [{ target: { filters: { risque: 'enorme' } }, confirm: 'non' }, CONFIRMER], [{ target: { ids: [QUI_LEVE] }, confirm: 'non' }, CONFIRMER],
      [{ confirm: 'SUPPRIMER' }, { statut: 400, corps: { error: 'cible invalide (target: { ids } ou { filters, excludeIds })' } }],
      [{ confirm: 'SUPPRIMER', target: { ids: [' '] } }, { statut: 400, corps: { error: 'cible invalide (target: { ids } ou { filters, excludeIds })' } }],
      [{ confirm: 'SUPPRIMER', target: { filters: { risque: 'enorme' } } }, { statut: 400, corps: { error: (() => { try { normalizeContactFilters({ risque: 'enorme' }); return ''; } catch (e) { return (e as Error).message; } })() } }],
      [{ confirm: 'SUPPRIMER', target: { ids: [QUI_LEVE] } }, OPAQUE],
    ];
    for (const [corps, reponse] of cas) expect(await appel(server, 'POST', '/contacts/purge', corps), JSON.stringify(corps)).toEqual(reponse);
    expect(releve.cibles).toEqual([]);
    expect(releve.purges).toEqual([]);
    await server.close();
  });
});

// ----- (3) Chaque schéma, seul, accepte ce que la lecture d'avant acceptait et rend ce qu'elle lisait. -----

/** Un corpus large : des textes (blancs, insécable, tabulation, casse), des nombres, des listes et des objets de toutes formes. */
const VALEURS: unknown[] = [
  undefined, null, true, false, 0, -0, 1, 1.5, -1, 42, 2 ** 53, Number.NaN, Number.POSITIVE_INFINITY,
  '', ' ', '   ', ' ', '\t', '\n', '﻿', 'x', ' x ', 'vip', 'e'.repeat(70), 'n'.repeat(250), '42', 'true', 'false', 'null',
  'opted_in', 'opted_out', 'unknown', 'OPTED_IN', ' opted_in', 'SUPPRIMER', 'supprimer', ' SUPPRIMER', 'add_tag', 'set_field', 'a, b ,a,, ',
  '+33612345678', ' +33612345678 ', 'Nom,Téléphone\nJulie,+33611111111', '\tNom\n1\tx',
  [], [''], [' '], ['vip'], [' vip ', 'vip', 7, '', null], ['a', ['b']], [true, false], [{}], Array.from({ length: 60 }, (_, n) => `t${n}`),
  {}, { a: 1 }, { ville: 'Lyon', age: 42, vide: '', nul: null }, { columns: {} }, { columns: { Nom: { target: 'name' } } }, { columns: [] },
  { columns: null }, { columns: 'x' }, { ids: ['c1'] }, { filters: {} }, { constructor: 'x' },
];
const quoi = (v: unknown): string => JSON.stringify(v) ?? String(v);

describe('🔴 chaque schéma confronté, valeur par valeur, à la lecture d’avant', { timeout: 60_000 }, () => {
  it('le blocage, la confirmation de la purge et le CSV : le verdict de la règle d’avant', () => {
    for (const v of VALEURS) {
      expect(corpsBlocage.safeParse({ blocked: v }).success, `blocked ${quoi(v)}`).toBe(typeof v === 'boolean');
      // « if (b.confirm !== 'SUPPRIMER') » : rien d'autre ne passe.
      expect(corpsPurge.shape.confirm.safeParse(v).success, `confirm ${quoi(v)}`).toBe(v === 'SUPPRIMER');
      // « typeof csv !== 'string' || csv.trim() === '' » : refusé ; accepté, il passe tel quel.
      const csv = corpsApercuImport.safeParse({ csv: v });
      expect(csv.success, `csv ${quoi(v)}`).toBe(typeof v === 'string' && v.trim() !== '');
      if (csv.success) expect(csv.data.csv).toBe(v);
      expect(saisieImportCsv.shape.csv.safeParse(v).success, `csv de l’import ${quoi(v)}`).toBe(csv.success);
    }
  });

  it('la fiche : un nom texte ou null, deux consentements ; les champs, les étiquettes et les clés lues comme avant', () => {
    const s = saisieFicheOperateur.shape;
    const etiquettesDAvant = (v: unknown) => (Array.isArray(v) ? nettoyerEtiquettes(v.map(String), 50) : []);
    const clesDAvant = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(String).map((c) => c.trim()).filter((c) => c !== ''))].slice(0, 50) : []);
    for (const v of VALEURS) {
      const nom = s.profileName.safeParse(v);
      expect(nom.success, `profileName ${quoi(v)}`).toBe(v === undefined || v === null || typeof v === 'string');
      if (nom.success && v !== undefined) {
        const lu = typeof v === 'string' ? v.trim().slice(0, 200) : '';
        expect(nom.data, `profileName ${quoi(v)}`).toBe(lu === '' ? null : lu);
      }
      expect(s.optInStatus.safeParse(v).success, `optInStatus ${quoi(v)}`).toBe(v === undefined || v === 'opted_in' || v === 'opted_out');
      expect(s.fields.safeParse(v).data, `fields ${quoi(v)}`).toEqual(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      expect(s.addTags.safeParse(v).data, `addTags ${quoi(v)}`).toEqual(etiquettesDAvant(v));
      expect(s.removeTags.safeParse(v).data, `removeTags ${quoi(v)}`).toEqual(etiquettesDAvant(v));
      expect(s.removeFields.safeParse(v).data, `removeFields ${quoi(v)}`).toEqual(clesDAvant(v));
    }
  });

  it('la création d’un contact : un numéro vide se refuse, chaque champ se lit comme avant ; l’accord, un booléen ou rien (relecture de la 8d)', () => {
    for (const v of VALEURS) {
      for (const w of VALEURS) {
        const corps = { phone: v, name: w, bsuid: w, fields: w, tags: w };
        const lu = saisieDeContact.safeParse(corps);
        const deux = `${quoi(v)}, ${quoi(w)}`;
        expect(lu.success, `phone ${deux}`).toBe(nonEmpty(v));
        // La règle d'avant de l'accord (« oui sauf false ») a changé de sens : seul un booléen, ou rien, se lit.
        const avecAccord = saisieDeContact.safeParse({ ...corps, optIn: w });
        expect(avecAccord.success, `optIn ${deux}`).toBe(nonEmpty(v) && (w === undefined || typeof w === 'boolean'));
        if (avecAccord.success) expect(avecAccord.data.optIn, `optIn ${deux}`).toBe(w !== false);
        if (!lu.success) continue;
        expect(lu.data.phone, deux).toBe((v as string).trim());
        expect(lu.data.name, `name ${deux}`).toBe(typeof w === 'string' && w.trim() !== '' ? w.trim().slice(0, 120) : undefined);
        expect(lu.data.bsuid, `bsuid ${deux}`).toBe(typeof w === 'string' && w.trim() !== '' ? w.trim().slice(0, 200) : undefined);
        expect(lu.data.optIn, `optIn absent ${deux}`).toBe(true);
        expect(lu.data.fields, `fields ${deux}`).toEqual(w && typeof w === 'object' && !Array.isArray(w) ? w : {});
        expect(lu.data.tags, `tags ${deux}`).toEqual(Array.isArray(w) ? w : []);
      }
    }
  });

  it('l’import : les étiquettes et le mapping lus comme avant ; l’accord, un booléen ou rien (B10, livraison 8d)', () => {
    const s = saisieImportCsv.shape;
    for (const v of VALEURS) {
      const tags = Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(',') : [];
      expect(s.tags.safeParse(v).data, `tags ${quoi(v)}`).toEqual(nettoyerEtiquettes(tags, 50));
      // « mapping fourni mais malformé (sans `columns` objet) -> 400 ».
      const colonnes = (v as { columns?: unknown } | null | undefined)?.columns;
      expect(s.mapping.safeParse(v).success, `mapping ${quoi(v)}`).toBe(v === undefined || (typeof colonnes === 'object' && colonnes !== null && !Array.isArray(colonnes)));
      // La règle d'avant (« oui sauf false ») a changé de sens le 2026-12-02 : seul un booléen, ou rien, se lit.
      const accord = s.optIn.safeParse(v);
      expect(accord.success, `optIn ${quoi(v)}`).toBe(v === undefined || typeof v === 'boolean');
      if (accord.success) expect(accord.data, `optIn ${quoi(v)}`).toBe(v !== false);
    }
  });

  it('la cible : le verdict et la lecture de l’analyseur partagé, la phrase d’un filtre refusé comprise', () => {
    const cibles: unknown[] = [...VALEURS];
    for (const v of VALEURS) cibles.push({ ids: v }, { filters: v }, { ids: v, filters: {} }, { filters: {}, excludeIds: v }, { ids: [], filters: v, excludeIds: v });
    cibles.push(
      { filters: { risque: 'enorme' } }, { filters: { risque: 'eleve' } }, { filters: { tags: ['vip'], tagMode: 'or', tagsExclude: ['x'], optIn: 'opted_in' } },
      { filters: { fieldFilters: [{ key: 'ville', op: 'eq', value: 'Lyon' }, { key: 'age', op: 'gt', value: '3' }] } },
      { filters: { fieldFilters: [filtreSegment(CLES_SEGMENT.etiquetteShopify, { etiquettes: ['x'], mode: 'toutes' })] } },
      { filters: { fieldFilters: [{ key: CLES_SEGMENT.etiquetteShopify, op: 'eq', value: 'x' }] } },
      { filters: { fieldFilters: Array.from({ length: 30 }, (_, n) => ({ key: `c${n}`, op: 'eq', value: 'x' })) } },
    );
    for (const c of cibles) {
      let attendu: { ok: true; cible: BulkTarget } | { ok: false; phrase: string };
      try {
        const lue = parseBulkTarget(c);
        attendu = lue === null ? { ok: false, phrase: 'cible invalide (target: { ids } ou { filters, excludeIds })' } : { ok: true, cible: lue };
      } catch (e) { attendu = { ok: false, phrase: (e as Error).message }; }
      const lu = corpsEnMasse.shape.target.safeParse(c);
      expect(lu.success ? { ok: true, cible: lu.data } : { ok: false, phrase: lu.error.issues[0]?.message }, quoi(c)).toEqual(attendu);
    }
  });

  it('l’action : le verdict et la phrase du handler d’avant, action par action', () => {
    /** Le handler d'avant, réécrit tel quel sur une action seule (la cible lue, avant tout champ de l'espace). */
    const dAvant = (brute: unknown): string => {
      const action = (brute ?? {}) as { type?: unknown; tags?: unknown; key?: unknown; value?: unknown };
      if (action.type === 'add_tag' || action.type === 'remove_tag') {
        return (Array.isArray(action.tags) ? nettoyerEtiquettes(action.tags.map(String), 50) : []).length === 0 ? 'tag(s) requis' : 'ok';
      }
      if (action.type === 'set_field') return (typeof action.key === 'string' ? action.key.trim() : '') === '' ? 'champ requis (key)' : 'ok';
      if (action.type === 'set_optin') return action.value === 'opted_in' || action.value === 'opted_out' ? 'ok' : 'valeur requise (opted_in | opted_out)';
      return 'action inconnue (add_tag | remove_tag | set_field | set_optin)';
    };
    const actions: unknown[] = [...VALEURS];
    for (const type of ['add_tag', 'remove_tag', 'set_field', 'set_optin', 'bogus', 'ADD_TAG', ' add_tag', 5, null]) {
      for (const v of VALEURS) actions.push({ type, tags: v }, { type, key: v, value: v }, { type, value: v }, { type, key: 'ville', value: v });
    }
    for (const a of actions) {
      const lu = corpsEnMasse.shape.action.safeParse(a);
      expect(lu.success ? 'ok' : lu.error.issues[0]?.message, quoi(a)).toBe(dAvant(a));
      if (!lu.success) continue;
      const brute = a as { tags?: unknown; key?: unknown; value?: unknown };
      if (lu.data.type === 'add_tag' || lu.data.type === 'remove_tag') expect(lu.data.tags, quoi(a)).toEqual(nettoyerEtiquettes((brute.tags as unknown[]).map(String), 50));
      if (lu.data.type === 'set_field') expect([lu.data.key, lu.data.value], quoi(a)).toEqual([(brute.key as string).trim(), brute.value]);
      if (lu.data.type === 'set_optin') expect(lu.data.value, quoi(a)).toBe(brute.value);
    }
  });
});

// ----- La livraison 8d (B10, décision de Julien du 2026-12-02) : l'accord d'un import est un booléen. Ces cas sont rouges sur
// le code d'avant, qui prenait un accord d'une autre forme (`"false"`, `null`, `0`) pour un oui, avec la case qui lève les STOP
// du fichier. -----

describe('🔴 l’accord d’un import est un booléen (B10, livraison 8d)', { timeout: 60_000 }, () => {
  const ACCORD_INVALIDE = { statut: 400, corps: { error: 'optIn invalide (booléen true ou false, ou absent)' } };

  it('un accord donné sous une autre forme est refusé en 400 avec sa phrase, et rien n’est écrit', async () => {
    const { server, releve } = importation();
    for (const optIn of ['false', 'true', null, 0, 1, '', [], {}, [false]]) {
      expect(await appel(server, 'POST', '/contacts/import', { csv: CSV, optIn }), JSON.stringify(optIn)).toEqual(ACCORD_INVALIDE);
    }
    expect(releve.lots).toEqual([]);
    await server.close();
  });

  it('absent, il vaut oui et donne la case de l’écran ; un booléen, comme avant', async () => {
    const cas: Array<[Record<string, unknown>, unknown]> = [
      [{ csv: CSV }, ['import_csv_coche', 'opted_in']],
      [{ csv: CSV, optIn: true }, ['import_csv_coche', 'opted_in']],
      [{ csv: CSV, optIn: false }, ['import', 'unknown']],
    ];
    for (const [corps, attendu] of cas) {
      const { server, releve } = importation();
      expect((await appel(server, 'POST', '/contacts/import', corps)).statut, JSON.stringify(corps)).toBe(200);
      expect([releve.lots[0]?.autorite, releve.lots[0]?.optInStatus], JSON.stringify(corps)).toEqual(attendu);
      await server.close();
    }
  });

  it('🔴 refusé à sa place : après le CSV, la conversion des étiquettes et le mapping, toujours avant d’écrire', async () => {
    const { server, releve } = importation();
    const cas: Array<[unknown, unknown]> = [
      [{ csv: '  ', optIn: 'false' }, { statut: 400, corps: { error: 'csv requis (texte brut)' } }],
      [{ csv: CSV, tags: [QUI_LEVE], optIn: 'false' }, OPAQUE],
      [{ csv: CSV, mapping: null, optIn: 'false' }, { statut: 400, corps: { error: 'mapping invalide (columns requis)' } }],
      [{ csv: CSV, mapping: MAPPING, tags: ['vip'], optIn: 'false' }, ACCORD_INVALIDE],
    ];
    for (const [corps, reponse] of cas) expect(await appel(server, 'POST', '/contacts/import', corps), JSON.stringify(corps)).toEqual(reponse);
    expect(releve.lots).toEqual([]);
    await server.close();
  });

  it('🔴 la route ne donne la case qui lève les STOP que sur un accord LU : son verdict, jamais la valeur du corps', async () => {
    // Un espion fait refuser l'accord à la lecture de la route, puis l'accepter à celle de l'import : la case ne peut venir
    // que du verdict de la route, qui ne la donne pas.
    const { server, releve } = importation();
    const espion = vi.spyOn(saisieImportCsv.shape.optIn as { safeParse: (v: unknown) => unknown }, 'safeParse')
      .mockReturnValueOnce({ success: false, error: new Error('refusé') })
      .mockReturnValueOnce({ success: true, data: true });
    expect((await appel(server, 'POST', '/contacts/import', { csv: CSV, optIn: true })).statut).toBe(200);
    expect(espion).toHaveBeenCalledTimes(2);
    expect([releve.lots[0]?.autorite, releve.lots[0]?.optInStatus]).toEqual(['import', 'opted_in']);
    await server.close();
  });
});

// ----- La relecture de la 8d (2026-12-02) : la même décision pour la création d'un contact à la main, route sœur de
// l'import, où `"false"`, `"true"`, `null`, `0`, `1` ou `""` valaient oui et écrivaient `opted_in`. Rouges sur le code
// d'avant la relecture. -----

describe('🔴 l’accord d’un contact créé à la main est un booléen (relecture de la 8d)', () => {
  const ACCORD_INVALIDE = { statut: 400, corps: { error: 'optIn invalide (booléen true ou false, ou absent)' } };

  it('un accord donné sous une autre forme est refusé en 400, avec la phrase de l’import, et rien n’est créé', async () => {
    const { server, releve } = contacts();
    for (const optIn of ['false', 'true', null, 0, 1, '', [], {}, [false]]) {
      expect(await appel(server, 'POST', '/contacts', { phone: '+33612345678', optIn }), JSON.stringify(optIn)).toEqual(ACCORD_INVALIDE);
    }
    expect(releve.crees).toEqual([]);
    expect(releve.traces).toEqual([]);
    await server.close();
  });

  it('absent, il vaut oui ; un booléen, comme avant', async () => {
    const { server, releve } = contacts();
    for (const corps of [{ phone: '+33612345678' }, { phone: '+33612345678', optIn: true }, { phone: '+33612345678', optIn: false }]) {
      expect((await appel(server, 'POST', '/contacts', corps)).statut, JSON.stringify(corps)).toBe(201);
    }
    expect(releve.crees.map((c) => c.optIn)).toEqual([true, true, false]);
    await server.close();
  });

  it('🔴 à sa place : le numéro d’abord, comme avant, puis l’accord, avant les champs', async () => {
    const { server, releve } = contacts();
    const cas: Array<[unknown, unknown]> = [
      [{ phone: '  ', optIn: 'false' }, { statut: 400, corps: { error: 'téléphone requis' } }],
      [{ optIn: null }, { statut: 400, corps: { error: 'téléphone requis' } }],
      [{ phone: '+33612345678', fields: { inconnu: 'x' }, optIn: 'false' }, ACCORD_INVALIDE],
      [{ phone: '+33612345678', fields: { inconnu: QUI_LEVE }, optIn: 0 }, ACCORD_INVALIDE],
    ];
    for (const [corps, reponse] of cas) expect(await appel(server, 'POST', '/contacts', corps), JSON.stringify(corps)).toEqual(reponse);
    expect(releve.crees).toEqual([]);
    await server.close();
  });
});
