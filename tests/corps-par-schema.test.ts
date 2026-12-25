import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import { GRILLE_DEFAUT } from '../src/stats/prix';
import { inactifsInerte, remplacementInerte, sansPortailHubspot } from './hubspot';
import { champsInertes, journalMuet, metaInscriptionInerte, reglagesInertes, signupInerte, supportInerte } from './routes-inertes';
import { verrousEnMemoire } from './verrous';
import {
  corpsAgentsPeuventPrendre, corpsHeuresOuverture, corpsMentionIa, corpsModeTransfert, corpsPousseeOptout, corpsReprise,
  type SettingsRouteDeps,
} from '../src/http/settings';
import { corpsActivation, corpsDemandeCode, type EmbeddedSignupRouteDeps } from '../src/http/embedded-signup';
import { corpsSupport, type SupportRouteDeps } from '../src/http/support';
import { corpsChampCree, corpsChampModifie, type FieldsRouteDeps } from '../src/http/fields';
import { corpsEtiquetteCreee, corpsEtiquetteRenommee, type TagsRouteDeps } from '../src/http/tags';
import type { ApiKeysRouteDeps } from '../src/http/api-keys';
import { saisieDeCle } from '../src/auth/creer-cle';
import { normalizeBusinessHours } from '../src/agent/reglages';
import type { UserFieldDef } from '../src/crm/types';
import { CHAMPS } from './parite/champs';

/**
 * LES QUATORZE ROUTES QUI LISAIENT LEUR CORPS SANS SCHÉMA (CSM, B10, livraison 8c-1, plan
 * `docs/superpowers/plans/2026-11-26-csm-lot1-i-reste-du-lot.md`, livraison 8).
 *
 * 🔴 CE QUE CE FICHIER TIENT. La parité des champs (`tests/parite/champs.ts`) compare à l'outil MCP le schéma qu'une route
 * APPLIQUE : il faut donc (1) que chaque route lise son corps par ce schéma exporté, et pas par une lecture à côté,
 * (2) que ce schéma ne change rien à ce que la route répond, et (3) qu'il refuse lui-même ce qu'une fonction partagée
 * refuserait après lui (sinon la parité ne le comparerait pas). Un espion sur le schéma pendant un vrai appel ; puis, route
 * par route, les corps que la lecture d'avant traitait à sa façon (un corps qui n'est pas un objet, une valeur tolérée,
 * l'ordre de deux refus) avec la réponse qu'elle donnait, statut et phrase ; puis le schéma seul, là où la réponse de la
 * route ne dirait rien.
 */

const SECRET = 'test-secret';
let adminTok = '';
beforeAll(async () => {
  adminTok = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
});
afterEach(() => { vi.restoreAllMocks(); });
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const authentification = () => ({ users: noUsers, secret: SECRET });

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

// ----- Les montages : chaque module avec les faux de ses propres tests, et ce qu'il écrit releve. -----

function reglages() {
  const ecrits: Array<[string, unknown]> = [];
  const noter = (quoi: string) => async (_t: string, valeur: unknown): Promise<void> => { ecrits.push([quoi, valeur]); };
  const settings: SettingsRouteDeps = {
    ...reglagesInertes,
    listerRequetesConnecteur: async () => [{ id: 'rq-1', label: 'Désabonner dans le CRM' }],
    hubspotPortalConnecte: sansPortailHubspot,
    remplacement: remplacementInerte,
    inactifs: inactifsInerte,
    choixHubspot: async () => ({ analyse: true, passage: true, injoignable: true, reponse: false, modeles: false, workflows: false, automations: false, stop: true, valideLe: null }),
    reglages: {
      get: async () => ({
        mbaEnabled: false, repondeurMode: 'equipe', repondeurAgentId: null, repondeurWorkflowId: null, repondeurAdresseId: null, repondeurDelaiScenarioS: 86400,
        hubspotListsEnabled: false, campaignsPaused: false, autoRetryEnabled: false, controlHandbackSeconds: null, mbaHandoffMode: null, agentTransfertMode: null,
        agentsPeuventPrendre: false, hubspotActif: false, optoutRequestId: null, mentionIaFrequence: null, timezone: 'Europe/Paris', businessHours: {}, prix: GRILLE_DEFAUT,
      }),
      setMbaEnabled: noter('mba'),
      setHubspotListsEnabled: noter('listes'),
      setControlHandbackSeconds: noter('reprise'),
      setTimezone: noter('fuseau'),
      setBusinessHours: noter('heures'),
      setOptoutRequestId: noter('poussee'),
      setMentionIaFrequence: noter('mention'),
      setAgentTransfertMode: noter('transfert'),
      setAgentsPeuventPrendre: noter('prendre'),
      setHubspotActif: noter('hubspot'),
    },
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: authentification(), settings }), ecrits };
}

function numero(verifie = false) {
  const releve = { codes: [] as string[], verifies: [] as string[] };
  const deps: EmbeddedSignupRouteDeps = {
    ...signupInerte,
    configId: 'cfg-123',
    appId: 'app-1',
    graphVersion: 'v25.0',
    meta: {
      ...metaInscriptionInerte,
      exchangeCode: async () => 'BIZ_TOKEN',
      verifyWaba: async () => {},
      getPhone: async () => ({ displayPhoneNumber: null, verifiedName: null, status: 'CONNECTED' }),
      subscribeApp: async () => {},
      register: async () => {},
    },
    inscriptions: { linkTenant: async () => false, lierCompteSansNumero: async () => {} },
    saveCredentials: async () => {},
    fournisseurDeLEspace: async () => null,
    offrirCredit: async () => {},
    numeroDuTenant: async () => 'pn-1',
    etatNumero: async () => ({ status: 'PENDING', codeVerificationStatus: verifie ? 'VERIFIED' : 'NOT_VERIFIED' }),
    demanderCode: async (_t, _n, methode) => { releve.codes.push(methode); },
    verifierCode: async (_t, _n, code) => { releve.verifies.push(code); },
    enregistrerNumero: async () => {},
    sauverPin: async () => {},
    delierNumero: async () => null,
    relierNumero: async () => null,
    verrous: verrousEnMemoire(),
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: authentification(), embeddedSignup: deps }), releve };
}

function support() {
  const envoyes: Array<{ subject: string; message: string }> = [];
  const deps: SupportRouteDeps = { ...supportInerte, enabled: true, sendSupport: async (i) => { envoyes.push({ subject: i.subject, message: i.message }); } };
  return { server: buildServer({ queue: new FakeQueue(), auth: authentification(), support: deps }), envoyes };
}

function champs() {
  const releve = { crees: [] as UserFieldDef[], modifies: [] as Array<{ key: string; patch: unknown }> };
  const deps: FieldsRouteDeps = {
    ...champsInertes,
    fields: {
      list: async () => [{ key: 'ville', label: 'Ville', type: 'text' }],
      create: async (_t, def) => { releve.crees.push(def); return def.key === 'ville' ? 'exists' : 'created'; },
      updateField: async (_t, key, patch) => { releve.modifies.push({ key, patch }); return key === 'ville'; },
      deleteField: async () => true,
    },
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: authentification(), fields: deps }), releve };
}

function etiquettes() {
  const releve = { creees: [] as string[], renommees: [] as Array<[string, string]> };
  const deps: TagsRouteDeps = {
    listDistinct: async () => [],
    create: async (_t, nom) => { releve.creees.push(nom); return true; },
    rename: async (_t, de, vers) => { releve.renommees.push([de, vers]); return 2; },
    remove: async () => 0,
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: authentification(), tags: deps }), releve };
}

function cles() {
  const creees: Array<{ name: string; scopes: string[] }> = [];
  const deps: ApiKeysRouteDeps = {
    audit: journalMuet,
    cles: {
      creerSousPlafond: async (_t, name, scopes) => { creees.push({ name, scopes }); return { id: 'k1', key: 'mba_cle' }; },
      listByTenant: async () => [],
      revoke: async () => false,
    },
    limiteCles: async () => 10,
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: authentification(), apiKeys: deps }), creees };
}

// ----- (1) Chaque route lit son corps par le schéma exporté que la parité compare. -----

describe('🔴 chaque route lit son corps par le schéma que la parité des champs compare à l’outil', () => {
  it('la parité déclare, pour chacune des quatorze routes, le schéma même que la route applique', () => {
    const declares: Array<[string, unknown]> = [
      ['PATCH /settings/mention-ia', corpsMentionIa], ['PATCH /settings/transfert-agent', corpsModeTransfert],
      ['PATCH /settings/poussee-optout', corpsPousseeOptout], ['PATCH /settings/agents-peuvent-prendre', corpsAgentsPeuventPrendre],
      ['PATCH /settings/control-handback', corpsReprise], ['PATCH /settings/business-hours', corpsHeuresOuverture],
      ['POST /numero/code', corpsDemandeCode], ['POST /numero/activer', corpsActivation], ['POST /support', corpsSupport],
      ['POST /user-fields', corpsChampCree], ['PATCH /user-fields/:key', corpsChampModifie],
      ['POST /tags', corpsEtiquetteCreee], ['PATCH /tags', corpsEtiquetteRenommee], ['POST /api-keys', saisieDeCle],
    ];
    for (const [cle, schema] of declares) expect((CHAMPS[cle] as { schema?: unknown } | undefined)?.schema, cle).toBe(schema);
  });

  /*
   * L'espion ne fait pas que compter : il fait rendre au schéma une AUTRE valeur valide que celle du corps, et l'effet doit
   * la suivre (une route qui appellerait le schéma puis lirait le corps à côté resterait sinon verte). Le corps porte une
   * clé de trop : le schéma reçoit le corps entier, jamais quelques champs repris à la main.
   */
  type Espionnable = { safeParse: (v: unknown) => unknown };

  it('les six réglages : l’écriture suit ce que rend le schéma, qui reçoit le corps entier', async () => {
    const { server, ecrits } = reglages();
    const cas: Array<[Espionnable, string, Record<string, unknown>, unknown, [string, unknown]]> = [
      [corpsMentionIa, '/settings/mention-ia', { frequence: 'session' }, { frequence: 'jamais' }, ['mention', 'jamais']],
      [corpsModeTransfert, '/settings/transfert-agent', { mode: 'never' }, { mode: 'always' }, ['transfert', 'always']],
      [corpsPousseeOptout, '/settings/poussee-optout', { requestId: 'rq-1' }, { requestId: null }, ['poussee', null]],
      [corpsAgentsPeuventPrendre, '/settings/agents-peuvent-prendre', { actif: true }, { actif: false }, ['prendre', false]],
      [corpsReprise, '/settings/control-handback', { seconds: 600 }, { seconds: 1200 }, ['reprise', 1200]],
      [corpsHeuresOuverture, '/settings/business-hours', { businessHours: semaine('09:00', '18:00') }, { businessHours: semaine('10:00', '17:00') },
        ['heures', normalizeBusinessHours(semaine('10:00', '17:00'))]],
    ];
    for (const [schema, chemin, corps, rendu, ecrit] of cas) {
      const envoye = { ...corps, en_trop: 1 };
      const espion = vi.spyOn(schema, 'safeParse').mockReturnValueOnce({ success: true, data: rendu });
      expect((await appel(server, 'PATCH', chemin, envoye)).statut, chemin).toBe(200);
      expect(espion, chemin).toHaveBeenCalledWith(envoye);
      expect(ecrits.at(-1), chemin).toEqual(ecrit);
      espion.mockRestore();
    }
    await server.close();
  });

  it('le numéro, le Support, les champs, les étiquettes et les clés : le service suit ce que rend le schéma', async () => {
    const m = { numero: numero(), support: support(), champs: champs(), etiquettes: etiquettes(), cles: cles() };
    const cas: Array<{ schema: Espionnable; server: FastifyInstance; methode: 'POST' | 'PATCH'; chemin: string; corps: Record<string, unknown>; lu?: unknown; rendu: unknown; effet: () => unknown; attendu: unknown }> = [
      { schema: corpsDemandeCode, server: m.numero.server, methode: 'POST', chemin: '/numero/code', corps: { methode: 'SMS' }, rendu: { methode: 'VOICE' }, effet: () => m.numero.releve.codes.at(-1), attendu: 'VOICE' },
      { schema: corpsActivation, server: m.numero.server, methode: 'POST', chemin: '/numero/activer', corps: { code: '123456' }, rendu: { code: '654321' }, effet: () => m.numero.releve.verifies.at(-1), attendu: '654321' },
      { schema: corpsSupport, server: m.support.server, methode: 'POST', chemin: '/support', corps: { subject: 'Bug', message: 'ça casse' }, rendu: { subject: 'Autre', message: 'Autre chose' }, effet: () => m.support.envoyes.at(-1), attendu: { subject: 'Autre', message: 'Autre chose' } },
      { schema: corpsChampCree, server: m.champs.server, methode: 'POST', chemin: '/user-fields', corps: { label: 'Code postal', type: 'text' }, rendu: { label: 'Pays', type: 'number' }, effet: () => m.champs.releve.crees.at(-1), attendu: { key: 'pays', label: 'Pays', type: 'number' } },
      // `modifierChamp` lit les deux champs un à un : chaque schéma reçoit son champ.
      { schema: corpsChampModifie.shape.label, server: m.champs.server, methode: 'PATCH', chemin: '/user-fields/ville', corps: { label: 'Cité' }, lu: 'Cité', rendu: 'Commune', effet: () => m.champs.releve.modifies.at(-1), attendu: { key: 'ville', patch: { label: 'Commune' } } },
      { schema: corpsChampModifie.shape.type, server: m.champs.server, methode: 'PATCH', chemin: '/user-fields/ville', corps: { type: 'number' }, lu: 'number', rendu: 'date', effet: () => m.champs.releve.modifies.at(-1), attendu: { key: 'ville', patch: { type: 'date' } } },
      { schema: corpsEtiquetteCreee, server: m.etiquettes.server, methode: 'POST', chemin: '/tags', corps: { name: 'vip' }, rendu: { name: 'prospect' }, effet: () => m.etiquettes.releve.creees.at(-1), attendu: 'prospect' },
      { schema: corpsEtiquetteRenommee, server: m.etiquettes.server, methode: 'PATCH', chemin: '/tags', corps: { from: 'vip', to: 'VIP' }, rendu: { from: 'salon', to: 'Salon' }, effet: () => m.etiquettes.releve.renommees.at(-1), attendu: ['salon', 'Salon'] },
      // La saisie d'une clé est lue par `creerCleApi`, la fonction que la route et `create_api_key` appellent : le corps entier.
      { schema: saisieDeCle, server: m.cles.server, methode: 'POST', chemin: '/api-keys', corps: { name: 'X', scopes: ['contacts:write'] }, rendu: { name: 'Autre', scopes: ['sends:create'] }, effet: () => m.cles.creees.at(-1), attendu: { name: 'Autre', scopes: ['sends:create'] } },
    ];
    for (const c of cas) {
      const envoye = { ...c.corps, en_trop: 1 };
      const espion = vi.spyOn(c.schema, 'safeParse').mockReturnValueOnce({ success: true, data: c.rendu });
      expect((await appel(c.server, c.methode, c.chemin, envoye)).statut, c.chemin).toBeLessThan(300);
      expect(espion, c.chemin).toHaveBeenCalledWith(c.lu ?? envoye);
      expect(c.effet(), c.chemin).toEqual(c.attendu);
      espion.mockRestore();
    }
    for (const monte of Object.values(m)) await monte.server.close();
  });
});

// ----- (2) Rien ne change dans ce que la route répond. -----

/**
 * Une semaine, du lundi au vendredi sur une plage, fermée le week-end, heures vides, comme la console la renvoie après un
 * rechargement. Quand on coche « fermé », elle garde les heures d'avant (`patchDay`) : le test des heures porte ce corps-là.
 */
function semaine(open: string, close: string): Record<string, unknown> {
  return Object.fromEntries(Array.from({ length: 7 }, (_, d) => [String(d), d === 0 || d === 6 ? { closed: true, open: '', close: '' } : { closed: false, open, close }]));
}

describe('les réglages répondent comme avant', () => {
  it('la mention d’IA et la promesse du transfert : la phrase de la fonction partagée, un corps qui n’est pas un objet compris', async () => {
    const { server, ecrits } = reglages();
    const FREQUENCE = { error: 'frequence requise (jamais | session | chaque_message)' };
    const MODE = { error: 'mode requis (always | business_hours | never)' };
    expect(await appel(server, 'PATCH', '/settings/mention-ia', { frequence: 'toujours' })).toEqual({ statut: 400, corps: FREQUENCE });
    expect(await appel(server, 'PATCH', '/settings/mention-ia', 'jamais')).toEqual({ statut: 400, corps: FREQUENCE });
    expect(await appel(server, 'PATCH', '/settings/mention-ia', { frequence: 'jamais', inconnue: 1 })).toEqual({ statut: 200, corps: { frequence: 'jamais' } });
    expect(await appel(server, 'PATCH', '/settings/transfert-agent', { mode: 'jamais' })).toEqual({ statut: 400, corps: MODE });
    expect(await appel(server, 'PATCH', '/settings/transfert-agent', null)).toEqual({ statut: 400, corps: MODE });
    expect(await appel(server, 'PATCH', '/settings/transfert-agent', { mode: 'business_hours' })).toEqual({ statut: 200, corps: { mode: 'business_hours' } });
    expect(ecrits).toEqual([['mention', 'jamais'], ['transfert', 'business_hours']]);
    await server.close();
  });

  it('la poussée des désabonnements : null débranche, un identifiant se lit sans ses blancs, le reste est refusé avec sa phrase', async () => {
    const { server, ecrits } = reglages();
    const REQUIS = { statut: 400, corps: { error: 'requestId (identifiant de requête, ou null) requis' } };
    expect(await appel(server, 'PATCH', '/settings/poussee-optout', { requestId: ' rq-1 ' })).toEqual({ statut: 200, corps: { requestId: 'rq-1' } });
    expect(await appel(server, 'PATCH', '/settings/poussee-optout', { requestId: null })).toEqual({ statut: 200, corps: { requestId: null } });
    for (const corps of [{ requestId: '   ' }, {}, { requestId: 5 }, ['rq-1'], 'rq-1']) {
      expect(await appel(server, 'PATCH', '/settings/poussee-optout', corps), JSON.stringify(corps)).toEqual(REQUIS);
    }
    expect(await appel(server, 'PATCH', '/settings/poussee-optout', { requestId: 'rq-autre' }))
      .toEqual({ statut: 400, corps: { error: 'cette requête n’existe pas dans cet espace' } });
    expect(ecrits).toEqual([['poussee', 'rq-1'], ['poussee', null]]);
    await server.close();
  });

  it('la prise par les agents et la reprise de main : un booléen, des secondes entières ou null', async () => {
    const { server, ecrits } = reglages();
    expect(await appel(server, 'PATCH', '/settings/agents-peuvent-prendre', { actif: 'true' })).toEqual({ statut: 400, corps: { error: 'actif (booléen) requis' } });
    expect(await appel(server, 'PATCH', '/settings/agents-peuvent-prendre', { actif: false })).toEqual({ statut: 200, corps: { actif: false } });
    const SECONDES = { statut: 400, corps: { error: 'seconds invalide (entier 0..604800, ou null pour le défaut)' } };
    expect(await appel(server, 'PATCH', '/settings/control-handback', 'x')).toEqual(SECONDES);
    expect(await appel(server, 'PATCH', '/settings/control-handback', { seconds: '600' })).toEqual(SECONDES);
    expect(await appel(server, 'PATCH', '/settings/control-handback', { seconds: null })).toEqual({ statut: 200, corps: { controlHandbackSeconds: null } });
    expect(await appel(server, 'PATCH', '/settings/control-handback', { seconds: 604800 })).toEqual({ statut: 200, corps: { controlHandbackSeconds: 604800 } });
    expect(ecrits).toEqual([['prendre', false], ['reprise', null], ['reprise', 604800]]);
    await server.close();
  });

  it('les heures d’ouverture : un jour fermé perd ses heures, un jour ouvert se lit comme avant, une plage cassée est refusée', async () => {
    const { server, ecrits } = reglages();
    const INVALIDE = { statut: 400, corps: { error: 'businessHours invalide (7 jours, HH:MM, close > open)' } };
    const corps = semaine('09:00', '18:00');
    // Un jour fermé garde des heures quelconques, un `closed` qui n'est pas true vaut « ouvert », et une heure se lit par sa
    // forme texte (un tableau d'une heure compris) : ce que `normalizeBusinessHours` acceptait.
    corps['0'] = { closed: true, open: 5 };
    corps['3'] = { closed: 'oui', open: ['08:30'], close: '12:00' };
    // Le corps exact de la console quand on coche « fermé » sur un jour ouvert : elle garde ses heures (`patchDay`).
    corps['5'] = { closed: true, open: '09:00', close: '18:00' };
    const r = await appel(server, 'PATCH', '/settings/business-hours', { businessHours: corps, fuseau: 'ignoré' });
    expect(r.statut).toBe(200);
    const range = (r.corps as { businessHours: Record<string, unknown> }).businessHours;
    expect(range['0']).toEqual({ closed: true, open: '', close: '' });
    expect(range['3']).toEqual({ closed: false, open: '08:30', close: '12:00' });
    expect(range['5']).toEqual({ closed: true, open: '', close: '' });
    expect(ecrits).toEqual([['heures', range]]);
    for (const mauvais of [semaine('18:00', '09:00'), { 1: { closed: false, open: '09:00', close: '18:00' } }, { ...semaine('09:00', '18:00'), 2: [] }]) {
      expect(await appel(server, 'PATCH', '/settings/business-hours', { businessHours: mauvais })).toEqual(INVALIDE);
    }
    expect(await appel(server, 'PATCH', '/settings/business-hours', [])).toEqual(INVALIDE);
    await server.close();
  });
});

describe('le numéro répond comme avant', () => {
  it('le code : l’appel par défaut, un corps qui n’est pas un objet compris ; une autre méthode, null compris, est refusée', async () => {
    const METHODE = { statut: 400, corps: { error: "methode invalide ('VOICE' ou 'SMS')" } };
    // `{ methode: 'VOICE' }` : le corps par défaut de la console (`demanderCodeNumero`).
    for (const corps of [{ methode: 'VOICE' }, {}, 'SMS', [], { inconnue: 1 }]) {
      const { server, releve } = numero();
      expect((await appel(server, 'POST', '/numero/code', corps)).statut, JSON.stringify(corps)).toBe(200);
      expect(releve.codes, JSON.stringify(corps)).toEqual(['VOICE']);
      await server.close();
    }
    for (const corps of [{ methode: null }, { methode: 'sms' }, { methode: 1 }]) {
      const { server, releve } = numero();
      expect(await appel(server, 'POST', '/numero/code', corps), JSON.stringify(corps)).toEqual(METHODE);
      expect(releve.codes).toEqual([]);
      await server.close();
    }
  });

  it('🔴 l’activation : un code qui n’est pas un texte non vide compte pour absent, jamais pour un refus', async () => {
    const CODE_REQUIS = { statut: 400, corps: { error: 'code requis : ce numéro n’est pas encore vérifié chez Meta. Demande un code, puis saisis-le.' } };
    for (const corps of [{ code: 123456 }, { code: '   ' }, { code: null }, 'texte']) {
      const nonVerifie = numero(false);
      expect(await appel(nonVerifie.server, 'POST', '/numero/activer', corps), JSON.stringify(corps)).toEqual(CODE_REQUIS);
      await nonVerifie.server.close();
      const verifie = numero(true);
      expect(await appel(verifie.server, 'POST', '/numero/activer', corps), JSON.stringify(corps)).toEqual({ statut: 200, corps: { actif: true } });
      expect(verifie.releve.verifies).toEqual([]);
      await verifie.server.close();
    }
    const { server, releve } = numero(false);
    expect((await appel(server, 'POST', '/numero/activer', { code: ' 123456 ' })).statut).toBe(200);
    expect(releve.verifies).toEqual(['123456']);
    await server.close();
  });
});

describe('le Support répond comme avant', () => {
  it('le sujet d’abord, puis le message ; sans leurs blancs, coupés plutôt que refusés', async () => {
    const cas: Array<[unknown, string]> = [
      [{ subject: 5, message: 'Y' }, 'sujet requis'], [{ subject: '  ', message: 5 }, 'sujet requis'], [{ message: 'Y' }, 'sujet requis'],
      ['texte', 'sujet requis'], [{ subject: 'X', message: 5 }, 'message requis'], [{ subject: 'X', message: ' ' }, 'message requis'],
    ];
    for (const [corps, phrase] of cas) {
      const { server, envoyes } = support();
      expect(await appel(server, 'POST', '/support', corps), JSON.stringify(corps)).toEqual({ statut: 400, corps: { error: phrase } });
      expect(envoyes).toEqual([]);
      await server.close();
    }
    const { server, envoyes } = support();
    expect(await appel(server, 'POST', '/support', { subject: `  ${'s'.repeat(250)} `, message: ` ${'m'.repeat(6000)}  ` })).toEqual({ statut: 200, corps: { ok: true } });
    expect(envoyes).toEqual([{ subject: 's'.repeat(200), message: 'm'.repeat(5000) }]);
    await server.close();
  });
});

describe('les champs répondent comme avant', () => {
  it('la création : le libellé d’abord, puis le type ; le libellé sans ses blancs et sans borne haute', async () => {
    const { server, releve } = champs();
    const TYPE = 'type invalide (text|number|date|datetime|boolean|url|json)';
    const cas: Array<[unknown, number, string]> = [
      [{ label: 5, type: 'text' }, 400, 'label requis'], [{ label: '  ', type: 'bogus' }, 400, 'label requis'], ['texte', 400, 'label requis'],
      [{ label: 'X', type: 5 }, 400, TYPE], [{ label: 'X', type: 'bogus' }, 400, TYPE], [{ label: 'X' }, 400, TYPE],
      [{ label: ' Ville ', type: 'text' }, 409, 'un champ existe déjà pour cette clé (ville)'],
      [{ label: 'Nom', type: 'text' }, 409, '« Nom » correspond à un champ de base déjà présent'],
    ];
    for (const [corps, statut, phrase] of cas) {
      expect(await appel(server, 'POST', '/user-fields', corps), JSON.stringify(corps)).toEqual({ statut, corps: { error: phrase } });
    }
    const long = `Une question ${'très '.repeat(30)}longue`;
    expect((await appel(server, 'POST', '/user-fields', { label: `  ${long} `, type: 'text' })).statut).toBe(201);
    expect(releve.crees.map((c) => c.label)).toEqual(['Ville', long]);
    await server.close();
  });

  it('🔴 la modification : un champ système avant tout, le doublon d’un champ de base avant le type', async () => {
    const { server, releve } = champs();
    const cas: Array<[string, unknown, number, string]> = [
      ['prenom', { label: 5, type: 'bogus' }, 403, 'champ système (non modifiable)'],
      ['ville', { label: 'Nom', type: 'bogus' }, 409, '« Nom » correspond à un champ de base déjà présent'],
      ['ville', { label: null }, 400, 'label vide'], ['ville', { label: '  ', type: 'bogus' }, 400, 'label vide'],
      ['ville', { type: null }, 400, 'type invalide'], ['ville', { type: 'tableau' }, 400, 'type invalide'],
      ['ville', 'texte', 400, 'rien à mettre à jour (label ou type)'], ['ville', { inconnue: 1 }, 400, 'rien à mettre à jour (label ou type)'],
    ];
    for (const [cle, corps, statut, phrase] of cas) {
      expect(await appel(server, 'PATCH', `/user-fields/${cle}`, corps), JSON.stringify(corps)).toEqual({ statut, corps: { error: phrase } });
    }
    expect(releve.modifies).toEqual([]);
    expect(await appel(server, 'PATCH', '/user-fields/ville', { label: ' Cité ', type: 'number' })).toEqual({ statut: 200, corps: { key: 'ville', label: 'Cité', type: 'number' } });
    expect(releve.modifies).toEqual([{ key: 'ville', patch: { label: 'Cité', type: 'number' } }]);
    await server.close();
  });
});

describe('les étiquettes répondent comme avant', () => {
  it('la phrase de la fonction partagée, un nom sans ses blancs, coupé plutôt que refusé', async () => {
    const { server, releve } = etiquettes();
    for (const corps of [{ name: 5 }, { name: '  ' }, 'vip', {}]) {
      expect(await appel(server, 'POST', '/tags', corps), JSON.stringify(corps)).toEqual({ statut: 400, corps: { error: 'name requis' } });
    }
    for (const corps of [{ from: 'vip' }, { from: 'vip', to: 5 }, { from: ' ', to: 'VIP' }, ['vip', 'VIP']]) {
      expect(await appel(server, 'PATCH', '/tags', corps), JSON.stringify(corps)).toEqual({ statut: 400, corps: { error: 'from et to requis' } });
    }
    expect(await appel(server, 'PATCH', '/tags', { from: ' vip ', to: 'vip ' })).toEqual({ statut: 400, corps: { error: 'from et to identiques' } });
    expect((await appel(server, 'POST', '/tags', { name: ` ${'e'.repeat(70)} ` })).statut).toBe(201);
    expect((await appel(server, 'PATCH', '/tags', { from: ' vip ', to: ' VIP ' })).statut).toBe(200);
    expect(releve).toEqual({ creees: ['e'.repeat(64)], renommees: [['vip', 'VIP']] });
    await server.close();
  });
});

describe('les clés d’API répondent comme avant', () => {
  it('🔴 le nom d’abord, puis l’absence de droit, puis chaque droit inconnu nommé une fois, tel qu’il est venu', async () => {
    const { server, creees } = cles();
    const cas: Array<[unknown, string]> = [
      [{ name: 5, scopes: ['contacts:write'] }, 'name requis'], [{ name: '  ', scopes: ['god'] }, 'name requis'], ['cle', 'name requis'],
      [{ scopes: 'contacts:write' }, 'name requis'], [{ name: 'X', scopes: 'contacts:write' }, 'au moins un scope requis'],
      [{ name: 'X', scopes: [] }, 'au moins un scope requis'], [{ name: 'X' }, 'au moins un scope requis'],
      [{ name: 'X', scopes: [5, 'god', 'contacts:write', 'god', null, '5'] }, 'scope(s) inconnu(s) : 5, god, null'],
      [{ name: 'X', scopes: ['mba:relais'] }, 'scope(s) inconnu(s) : mba:relais'],
    ];
    for (const [corps, phrase] of cas) {
      expect(await appel(server, 'POST', '/api-keys', corps), JSON.stringify(corps)).toEqual({ statut: 400, corps: { error: phrase } });
    }
    expect(creees).toEqual([]);
    const long = 'n'.repeat(150);
    expect((await appel(server, 'POST', '/api-keys', { name: ` ${long} `, scopes: ['contacts:write', 'sends:create', 'contacts:write'] })).statut).toBe(201);
    expect(creees).toEqual([{ name: 'n'.repeat(100), scopes: ['contacts:write', 'sends:create'] }]);
    await server.close();
  });

  it('décision de la 8c-1 : un droit glissé dans un tableau, que la conversion d’avant rendait valide, est refusé par la route', async () => {
    const { server, creees } = cles();
    expect(await appel(server, 'POST', '/api-keys', { name: 'X', scopes: [['contacts:read']] }))
      .toEqual({ statut: 400, corps: { error: 'scope(s) inconnu(s) : contacts:read' } });
    expect(creees).toEqual([]);
    await server.close();
  });
});

// ----- (3) Ce que le schéma refuse LUI-MÊME. -----

it('🔴 le schéma refuse lui-même ce que la fonction partagée refuserait après lui : la route répondrait pareil, et la parité ne le verrait pas', () => {
  const jeudi = (open: string, close: string) => ({ businessHours: { ...semaine('09:00', '18:00'), 4: { closed: false, open, close } } });
  const refuses: Array<[{ safeParse(v: unknown): { success: boolean } }, unknown]> = [
    [corpsMentionIa, { frequence: 'toujours' }], [corpsModeTransfert, { mode: 'jamais' }],
    [corpsReprise, { seconds: 604801 }], [corpsReprise, { seconds: -1 }], [corpsReprise, { seconds: 1.5 }],
    [corpsHeuresOuverture, jeudi('18:00', '09:00')], [corpsHeuresOuverture, jeudi('09h00', '18h00')], [corpsChampCree, { label: 'X', type: 'bogus' }],
    [corpsEtiquetteCreee, { name: '  ' }], [corpsEtiquetteRenommee, { from: 'vip', to: ' ' }], [corpsEtiquetteRenommee, { from: ' ', to: 'VIP' }],
  ];
  for (const [schema, corps] of refuses) expect(schema.safeParse(corps).success, JSON.stringify(corps)).toBe(false);
});
