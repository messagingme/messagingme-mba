import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import { MetaTemplateClient, type FetchLike } from '../src/meta/templates';
import type { CampaignRepoLike } from '../src/campaign/create';
import type { CreateCampaignInput } from '../src/campaign/store.pg';
import type { BuildContact, BuiltRecipient } from '../src/campaign/build';
import type { CampaignRouteDeps } from '../src/http/campaigns';
import type { WorkflowGraph } from '../src/workflow/graph';
import { aucuneCampagneActive, campagnesInertes, campagnesRepoInerte, modelesInertes } from './routes-inertes';
// <imports des parties (1) et (3)>
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { corpsCreationModele, corpsModificationModele } from '../src/templates/corps';
import { corpsCampagne } from '../src/http/preparation-campagne';
import { corpsLancementCampagne } from '../src/http/campaigns';
import { CHAMPS } from './parite/champs';
import { aplatir } from './parite/schemas';
import { parseParamHints, validateParamMapping } from '../src/crm/template';
import { isValidTemplateLanguage } from '../web/lib/partage/langues-modeles';
import { parseBulkTarget } from '../src/http/contacts';
import { rcsOutboundSchema } from '../src/rcs/schema';
import { estUuid, nonEmpty } from '../src/http/scope';
import { REPONDEURS_ETAGE } from '../src/campaign/etages';
// </imports des parties (1) et (3)>

/**
 * LES QUATRE ROUTES DES MODÈLES ET DES CAMPAGNES QUI LISAIENT LEUR CORPS SANS SCHÉMA (CSM, B10, livraison 8c-4, plan
 * `docs/superpowers/plans/2026-11-26-csm-lot1-i-reste-du-lot.md`, livraison 8).
 *
 * 🔴 CE QUE CE FICHIER TIENT, sur des chemins d'envoi de masse et de modèles soumis à Meta. La parité des champs
 * (`tests/parite/champs.ts`) compare à l'outil MCP le schéma qu'une route APPLIQUE : il faut donc (1) que chaque route lise
 * son corps par ce schéma exporté, champ par champ dans l'ordre de ses refus, et pas par une lecture à côté, (2) que ce
 * schéma ne change rien à ce que la route répond ni à ce qu'elle fait partir (le corps soumis à Meta, la campagne créée) :
 * ces tests-là passent aussi sur le code d'avant la livraison, et (3) qu'il dise ce que la route accepte, confronté valeur
 * par valeur à la règle qui jugeait chaque champ, son schéma JSON annonçant les bornes que la parité compare.
 */

const SECRET = 'test-secret';
let adminTok = '';
beforeAll(async () => {
  adminTok = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
});
afterEach(() => { vi.restoreAllMocks(); });
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const authentification = () => ({ users: noUsers, secret: SECRET });

/**
 * Un appel de l'admin de t1, comme la console le fait (`web/lib/http.ts` pose toujours le type JSON) ; le corps part tel
 * quel en JSON, une chaîne, un tableau ou `null` compris, ou pas de corps du tout.
 */
async function appel(server: FastifyInstance, methode: 'POST' | 'PATCH', chemin: string, corps?: unknown) {
  const res = await server.inject({
    method: methode,
    url: `/tenants/t1${chemin}`,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
    ...(corps === undefined ? {} : { payload: JSON.stringify(corps) }),
  });
  return { statut: res.statusCode, corps: res.json<Record<string, unknown>>() };
}

// ----- Les montages : chaque module avec des faux qui relèvent ce qui part. -----

/** Le modèle « promo », approuvé, en français et en anglais : ce que la liste de Meta rend à une édition. */
const EXISTANTS = ['fr', 'en_US'].map((language) => ({
  id: `TID-${language}`, name: 'promo', status: 'APPROVED', category: 'MARKETING', language, components: [{ type: 'BODY', text: 'Ancien' }],
}));

function modeles() {
  const meta: Array<{ url: string; corps: Record<string, unknown> }> = [];
  const sources: Array<{ name: string; language: string; hints: unknown }> = [];
  const fetch: FetchLike = async (url, init) => {
    if ((init?.method ?? 'GET') === 'GET') return { ok: true, status: 200, json: async () => ({ data: EXISTANTS }) } as Response;
    meta.push({ url, corps: JSON.parse(String(init?.body)) as Record<string, unknown> });
    return { ok: true, status: 200, json: async () => ({ id: 'tid', status: 'PENDING', success: true }) } as Response;
  };
  const server = buildServer({
    queue: new FakeQueue(),
    auth: authentification(),
    templates: {
      ...modelesInertes,
      indices: { ...modelesInertes.indices, save: async (_t, name, language, hints) => { sources.push({ name, language, hints }); } },
      meta: { templateClientForTenant: async () => new MetaTemplateClient('tok', 'v23.0', fetch) },
      repo: { getTenantWabaId: async () => 'waba1', listActiveCampaignsForTemplate: aucuneCampagneActive },
    },
  });
  return { server, meta, sources };
}

const WF = '55555555-5555-4555-8555-555555555555';
const EMAIL = '44444444-4444-4444-8444-444444444444';
const AGENT_A = '22222222-2222-4222-8222-222222222222';
const AGENT_B = '66666666-6666-4666-8666-666666666666';
const MEMBRE_A = '11111111-1111-4111-8111-111111111111';
const MEMBRE_B = '77777777-7777-4777-8777-777777777777';
/** Un scénario qui ouvre sur un envoi de modèle : ce qu'une campagne exige. */
const OUVERTURE: WorkflowGraph = { nodes: [{ id: 'n1', type: 'template', position: { x: 0, y: 0 }, data: { templateName: 'promo', language: 'fr' } }], edges: [] };
const CONTACTS: BuildContact[] = [
  { id: 'c1', phone_e164: '+33611', profile_name: 'A', fields: {}, optInStatus: 'opted_in' },
  { id: 'c2', phone_e164: '+33622', profile_name: 'B', fields: {}, optInStatus: 'opted_in' },
];

class DepotDeCampagnes implements CampaignRepoLike {
  readonly creees: CreateCampaignInput[] = [];
  async listContactsForBuild(): Promise<BuildContact[]> { return CONTACTS; }
  async listContactsForBuildByIds(_t: string, ids: string[]): Promise<BuildContact[]> { return CONTACTS.filter((c) => ids.includes(c.id)); }
  async createWithRecipients(input: CreateCampaignInput, recipients: BuiltRecipient[]): Promise<{ campaignId: string; recipientCount: number }> {
    this.creees.push(input);
    return { campaignId: 'camp-1', recipientCount: recipients.length };
  }
}

/**
 * Les campagnes : un numéro `pn…`, un agent RCS `rcs-…`, un webhook `wh-…`, le scénario `WF`, le modèle de mail `EMAIL` et
 * les agents IA `AGENT_A` et `AGENT_B` sont de l'espace. Ce que la route demande de l'espace est relevé, dans l'ordre.
 */
function campagnes() {
  const depot = new DepotDeCampagnes();
  const releve = { lectures: [] as string[], cibles: [] as unknown[], programmees: [] as string[] };
  const lu = (quoi: string, oui: boolean): boolean => { releve.lectures.push(quoi); return oui; };
  const deps: CampaignRouteDeps = {
    ...campagnesInertes,
    repo: Object.assign(depot, {
      ...campagnesRepoInerte,
      phoneNumberBelongsToTenant: async (p: string) => lu(`numéro ${p}`, p.startsWith('pn')),
      campaignBelongsTo: async (id: string, t: string) => id === 'known' && t === 't1',
      getRunSizing: async () => ({ ratePerMinute: null, pendingCount: 0 }),
      scheduleCampaign: async (_id: string, _t: string, quand: Date) => { releve.programmees.push(quand.toISOString()); return true; },
      cancelSchedule: async () => true,
      listCampaignSummaries: async () => [],
      archiveCampaign: async () => true,
      unarchiveCampaign: async () => true,
      deleteDraftCampaign: async () => true,
      getCampaignDetail: async () => null,
      resetRecipientForRetry: async () => ({ result: 'not_found' as const }),
      listPhoneNumbers: async () => [],
    }),
    queue: new FakeQueue(),
    contacts: { contactIdsForTarget: async (_t, cible) => { releve.cibles.push(cible); return ['c1']; } },
    identifiantsDeTousLesContacts: async () => ['c1', 'c2'],
    rcs: { belongsToTenant: async (a) => lu(`agent RCS ${a}`, a.startsWith('rcs-')), listForTenant: async () => [] },
    emailTemplateBelongsToTenant: async (id) => lu(`mail ${id}`, id === EMAIL),
    webhookUsableByTenant: async (w) => lu(`webhook ${w}`, w.startsWith('wh-')),
    getWorkflowGraph: async (id) => (lu(`scénario ${id}`, id === WF) ? OUVERTURE : null),
    agents: { byId: async (_t, id) => (lu(`agent IA ${id}`, id === AGENT_A || id === AGENT_B) ? { status: 'active' } as never : null) },
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: authentification(), campaigns: deps }), depot, releve };
}

/** Une campagne de modèle seul, comme l'assistant l'envoie, sans répartition ni répondeur. */
const MODELE_SEUL_DE_LA_CONSOLE = {
  phoneNumberId: 'pn1', name: 'Rentrée', category: 'marketing', templateName: 'promo', templateLanguage: 'fr', paramMapping: [], contactIds: ['c1'],
};

// ----- (1) Chaque route lit son corps par le schéma exporté que la parité compare. -----

describe('🔴 chaque route lit son corps par le schéma que la parité des champs compare à l’outil', () => {
  it('la parité déclare, pour chacune des quatre routes, le schéma même que la route applique ; les deux modèles partagent leurs champs', () => {
    const declares: Array<[string, unknown]> = [
      ['POST /templates', corpsCreationModele], ['PATCH /templates/:templateName', corpsModificationModele],
      ['POST /campaigns', corpsCampagne], ['POST /campaigns/:campaignId/run', corpsLancementCampagne],
    ];
    for (const [cle, schema] of declares) expect((CHAMPS[cle] as { schema?: unknown } | undefined)?.schema, cle).toBe(schema);
    const communs = Object.keys(corpsModificationModele.shape).filter((k) => k !== 'language');
    expect(communs).toHaveLength(10);
    for (const k of communs) expect(corpsCreationModele.shape[k as keyof typeof corpsCreationModele.shape], k).toBe(corpsModificationModele.shape[k as keyof typeof corpsModificationModele.shape]);
    // Un champ, un schéma : deux champs qui partageraient une instance se liraient l'un pour l'autre sous l'espion.
    for (const s of [corpsCreationModele, corpsModificationModele, corpsCampagne]) {
      expect(new Set(Object.values(s.shape)).size).toBe(Object.keys(s.shape).length);
    }
  });

  /*
   * L'espion ne fait pas que compter : il fait rendre au schéma d'un champ une AUTRE valeur valide que celle du corps, et
   * l'effet doit la suivre (une route qui appellerait le schéma puis lirait le corps à côté resterait sinon verte). Chaque
   * champ du schéma a son cas : un champ qu'aucune lecture ne passe par le schéma laisse l'espion sans appel.
   */
  type Espionnable = { safeParse: (v: unknown) => unknown };
  type Cas = { cle: string; corps: Record<string, unknown>; rendu: unknown; effet: () => unknown; attendu: unknown };

  const MODELE = { name: 'promo', language: 'fr', category: 'MARKETING', body: 'Bonjour {{1}}', example: ['Julie'] };

  it('la création d’un modèle : chaque champ, le nom compris, part chez Meta tel que le schéma le rend', async () => {
    const { server, meta, sources } = modeles();
    const soumis = () => meta.at(-1)?.corps;
    const composant = (type: string) => () => (soumis()?.components as Array<Record<string, unknown>> | undefined)?.find((c) => c.type === type);
    const cas: Cas[] = [
      { cle: 'name', corps: MODELE, rendu: 'autre_nom', effet: () => soumis()?.name, attendu: 'autre_nom' },
      { cle: 'language', corps: MODELE, rendu: 'en_US', effet: () => soumis()?.language, attendu: 'en_US' },
      { cle: 'category', corps: MODELE, rendu: 'UTILITY', effet: () => soumis()?.category, attendu: 'UTILITY' },
      { cle: 'body', corps: MODELE, rendu: 'Salut {{1}}', effet: composant('BODY'), attendu: { type: 'BODY', text: 'Salut {{1}}', example: { body_text: [['Julie']] } } },
      { cle: 'buttons', corps: { ...MODELE, buttons: [{ type: 'QUICK_REPLY', text: 'Oui' }] }, rendu: [{ type: 'QUICK_REPLY', text: 'Non' }], effet: composant('BUTTONS'), attendu: { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Non' }] } },
      { cle: 'carousel', corps: MODELE, rendu: { cards: [{ headerHandle: 'h1' }, { headerHandle: 'h2' }] }, effet: () => (composant('CAROUSEL')()?.cards as unknown[] | undefined)?.length, attendu: 2 },
      { cle: 'header', corps: { ...MODELE, header: { format: 'TEXT', text: 'Titre' } }, rendu: { format: 'IMAGE', handle: 'hdl' }, effet: composant('HEADER'), attendu: { type: 'HEADER', format: 'IMAGE', example: { header_handle: ['hdl'] } } },
      { cle: 'footer', corps: { ...MODELE, footer: 'Pied' }, rendu: 'Autre pied', effet: composant('FOOTER'), attendu: { type: 'FOOTER', text: 'Autre pied' } },
      { cle: 'example', corps: MODELE, rendu: ['Paul'], effet: () => composant('BODY')()?.example, attendu: { body_text: [['Paul']] } },
      { cle: 'ttlSecondes', corps: MODELE, rendu: 86_400, effet: () => soumis()?.message_send_ttl_seconds, attendu: 86_400 },
      { cle: 'paramHints', corps: { ...MODELE, paramHints: [{ position: 1, source: { type: 'now' } }] }, rendu: [{ position: 1, source: { type: 'attribute', key: 'name' } }], effet: () => sources.at(-1)?.hints, attendu: [{ position: 1, source: { type: 'attribute', key: 'name' } }] },
      { cle: 'enteteDepuisChamp', corps: { ...MODELE, header: { format: 'DOCUMENT', handle: 'h' }, enteteDepuisChamp: 'devis' }, rendu: 'facture', effet: () => sources.at(-1)?.hints, attendu: [{ position: 0, source: { type: 'field', key: 'facture' } }] },
    ];
    expect(cas.map((c) => c.cle).sort()).toEqual(Object.keys(corpsCreationModele.shape).sort());
    for (const c of cas) {
      const envoye = { ...c.corps, en_trop: 1 };
      const espion = vi.spyOn(corpsCreationModele.shape[c.cle as keyof typeof corpsCreationModele.shape] as Espionnable, 'safeParse').mockReturnValueOnce({ success: true, data: c.rendu });
      expect((await appel(server, 'POST', '/templates', envoye)).statut, c.cle).toBe(201);
      expect(espion, c.cle).toHaveBeenCalledWith(envoye[c.cle as keyof typeof envoye]);
      expect(c.effet(), c.cle).toEqual(c.attendu);
      espion.mockRestore();
    }
    await server.close();
  });

  it('la modification d’un modèle : chaque champ, la langue comprise, part chez Meta tel que le schéma le rend', async () => {
    const { server, meta, sources } = modeles();
    const edite = () => meta.at(-1);
    const composant = (type: string) => () => (edite()?.corps.components as Array<Record<string, unknown>> | undefined)?.find((c) => c.type === type);
    const EDITION = { language: 'fr', category: 'MARKETING', body: 'Bonjour {{1}}', example: ['Julie'] };
    const cas: Array<Cas & { statut?: number }> = [
      // La langue désigne la langue éditée : l'édition part sur l'autre.
      { cle: 'language', corps: EDITION, rendu: 'en_US', effet: () => edite()?.url.endsWith('/TID-en_US'), attendu: true },
      { cle: 'category', corps: EDITION, rendu: 'UTILITY', effet: () => edite()?.corps.category, attendu: 'UTILITY' },
      { cle: 'body', corps: EDITION, rendu: 'Salut {{1}}', effet: () => composant('BODY')()?.text, attendu: 'Salut {{1}}' },
      { cle: 'buttons', corps: EDITION, rendu: [{ type: 'URL', text: 'Voir', url: 'https://exemple.fr' }], effet: composant('BUTTONS'), attendu: { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Voir', url: 'https://exemple.fr' }] } },
      // Un carrousel ne s'édite pas : rendu par le schéma, il est refusé par la gestion des modèles.
      { cle: 'carousel', corps: EDITION, rendu: { cards: [{ headerHandle: 'h1' }, { headerHandle: 'h2' }] }, statut: 422, effet: () => meta.length, attendu: 0 },
      { cle: 'header', corps: EDITION, rendu: { format: 'TEXT', text: 'Titre' }, effet: composant('HEADER'), attendu: { type: 'HEADER', format: 'TEXT', text: 'Titre' } },
      { cle: 'footer', corps: EDITION, rendu: 'Pied', effet: composant('FOOTER'), attendu: { type: 'FOOTER', text: 'Pied' } },
      { cle: 'example', corps: EDITION, rendu: ['Paul'], effet: () => composant('BODY')()?.example, attendu: { body_text: [['Paul']] } },
      { cle: 'ttlSecondes', corps: EDITION, rendu: 43_200, effet: () => edite()?.corps.message_send_ttl_seconds, attendu: 43_200 },
      { cle: 'paramHints', corps: EDITION, rendu: [{ position: 1, source: { type: 'now' } }], effet: () => sources.at(-1)?.hints, attendu: [{ position: 1, source: { type: 'now' } }] },
      { cle: 'enteteDepuisChamp', corps: { ...EDITION, header: { format: 'DOCUMENT', handle: 'h' } }, rendu: 'devis', effet: () => sources.at(-1)?.hints, attendu: [{ position: 0, source: { type: 'field', key: 'devis' } }] },
    ];
    expect(cas.map((c) => c.cle).sort()).toEqual(Object.keys(corpsModificationModele.shape).sort());
    for (const c of cas) {
      meta.length = 0;
      const envoye = { ...c.corps, en_trop: 1 };
      const espion = vi.spyOn(corpsModificationModele.shape[c.cle as keyof typeof corpsModificationModele.shape] as Espionnable, 'safeParse').mockReturnValueOnce({ success: true, data: c.rendu });
      expect((await appel(server, 'PATCH', '/templates/promo', envoye)).statut, c.cle).toBe(c.statut ?? 200);
      expect(espion, c.cle).toHaveBeenCalledWith(envoye[c.cle as keyof typeof envoye]);
      expect(c.effet(), c.cle).toEqual(c.attendu);
      espion.mockRestore();
    }
    await server.close();
  });

  it('la création d’une campagne : chaque champ arrive à la campagne créée tel que le schéma le rend', async () => {
    const { server, depot, releve } = campagnes();
    const creee = () => depot.creees.at(-1);
    const MODELE_SEUL = { phoneNumberId: 'pn1', name: 'Rentrée', category: 'marketing', templateName: 'promo', templateLanguage: 'fr', paramMapping: [], contactIds: ['c1'] };
    const RCS = { name: 'Rentrée', category: 'marketing', channel: 'rcs', rcsAgentId: 'rcs-a', rcsMessage: { kind: 'text', text: 'Bonjour' }, phoneNumberId: '', paramMapping: [], contactIds: ['c1'] };
    const cas: Cas[] = [
      { cle: 'category', corps: MODELE_SEUL, rendu: 'utility', effet: () => creee()?.category, attendu: 'utility' },
      { cle: 'channel', corps: { ...RCS, channel: 'whatsapp', phoneNumberId: 'pn1', templateName: 'promo', templateLanguage: 'fr' }, rendu: 'rcs', effet: () => creee()?.channel, attendu: 'rcs' },
      { cle: 'rcsAgentId', corps: RCS, rendu: 'rcs-b', effet: () => creee()?.rcsAgentId, attendu: 'rcs-b' },
      { cle: 'rcsMessage', corps: RCS, rendu: { kind: 'text', text: 'Salut' }, effet: () => creee()?.rcsMessage, attendu: { kind: 'text', text: 'Salut' } },
      { cle: 'ratePerMinute', corps: { ...MODELE_SEUL, ratePerMinute: 30 }, rendu: 50, effet: () => creee()?.ratePerMinute, attendu: 50 },
      { cle: 'phoneNumberId', corps: MODELE_SEUL, rendu: 'pn2', effet: () => creee()?.phoneNumberId, attendu: 'pn2' },
      { cle: 'name', corps: MODELE_SEUL, rendu: 'Autre', effet: () => creee()?.name, attendu: 'Autre' },
      { cle: 'workflowId', corps: MODELE_SEUL, rendu: WF, effet: () => [creee()?.workflowId, creee()?.templateName], attendu: [WF, ''] },
      { cle: 'templateName', corps: MODELE_SEUL, rendu: 'autre', effet: () => creee()?.templateName, attendu: 'autre' },
      { cle: 'templateLanguage', corps: MODELE_SEUL, rendu: 'en', effet: () => creee()?.templateLanguage, attendu: 'en' },
      { cle: 'webhookId', corps: { ...MODELE_SEUL, contactIds: undefined }, rendu: 'wh-1', effet: () => [creee()?.webhookId, creee()?.contactIds], attendu: ['wh-1', undefined] },
      { cle: 'contactIds', corps: MODELE_SEUL, rendu: ['c2'], effet: () => creee()?.contactIds, attendu: ['c2'] },
      { cle: 'contactTarget', corps: { ...MODELE_SEUL, contactIds: undefined, contactTarget: { filters: { tags: ['vip'] } } }, rendu: { ids: ['c2'] }, effet: () => releve.cibles.at(-1), attendu: { ids: ['c2'] } },
      { cle: 'paramMapping', corps: MODELE_SEUL, rendu: [{ position: 1, source: { type: 'now' } }], effet: () => creee()?.paramMapping, attendu: [{ position: 1, source: { type: 'now' } }] },
      { cle: 'chaine', corps: MODELE_SEUL, rendu: [{ rang: 1, canal: 'whatsapp' }, { rang: 2, canal: 'email', emailTemplateId: EMAIL, emailChamp: 'email' }], effet: () => creee()?.chaine?.map((e) => e.canal), attendu: ['whatsapp', 'email'] },
      { cle: 'assignation', corps: MODELE_SEUL, rendu: 'tour_de_role', effet: () => creee()?.assignation, attendu: 'tour_de_role' },
      { cle: 'assignationUserId', corps: { ...MODELE_SEUL, assignation: 'personne', assignationUserId: MEMBRE_A }, rendu: MEMBRE_B, effet: () => creee()?.assignationUserId, attendu: MEMBRE_B },
      { cle: 'devenir', corps: MODELE_SEUL, rendu: 'inbox', effet: () => creee()?.devenir, attendu: 'inbox' },
      { cle: 'repondeur', corps: { ...MODELE_SEUL, devenir: 'mba' }, rendu: 'mba', effet: () => creee()?.repondeur, attendu: 'mba' },
      { cle: 'repondeurAgentId', corps: { ...MODELE_SEUL, devenir: 'mba', repondeur: 'agent', repondeurAgentId: AGENT_A }, rendu: AGENT_B, effet: () => creee()?.repondeurAgentId, attendu: AGENT_B },
      { cle: 'businessHoursOnly', corps: { ...MODELE_SEUL, businessHoursOnly: false }, rendu: true, effet: () => creee()?.businessHoursOnly, attendu: true },
      { cle: 'reessayer', corps: { ...MODELE_SEUL, reessayer: true }, rendu: false, effet: () => creee()?.reessayer, attendu: false },
      { cle: 'rattrapageHorsHoraires', corps: { ...MODELE_SEUL, rattrapageHorsHoraires: false }, rendu: true, effet: () => creee()?.rattrapageHorsHoraires, attendu: true },
    ];
    expect(cas.map((c) => c.cle).sort()).toEqual(Object.keys(corpsCampagne.shape).sort());
    for (const c of cas) {
      const envoye = { ...c.corps, en_trop: 1 };
      const espion = vi.spyOn(corpsCampagne.shape[c.cle as keyof typeof corpsCampagne.shape] as Espionnable, 'safeParse').mockReturnValueOnce({ success: true, data: c.rendu });
      expect((await appel(server, 'POST', '/campaigns', envoye)).statut, c.cle).toBe(201);
      expect(espion, c.cle).toHaveBeenCalledWith(envoye[c.cle as keyof typeof envoye]);
      expect(c.effet(), c.cle).toEqual(c.attendu);
      espion.mockRestore();
    }
    await server.close();
  });

  it('le lancement : la date programmée est celle que rend le schéma, qui reçoit le corps entier', async () => {
    const { server, releve } = campagnes();
    const envoye = { scheduledAt: '2030-06-01T08:00:00.000Z', en_trop: 1 };
    const espion = vi.spyOn(corpsLancementCampagne as Espionnable, 'safeParse').mockReturnValueOnce({ success: true, data: { scheduledAt: '2031-01-01T09:00:00.000Z' } });
    expect(await appel(server, 'POST', '/campaigns/known/run', envoye))
      .toEqual({ statut: 202, corps: { scheduled: true, campaignId: 'known', scheduledAt: '2031-01-01T09:00:00.000Z' } });
    expect(espion).toHaveBeenCalledWith(envoye);
    expect(releve.programmees).toEqual(['2031-01-01T09:00:00.000Z']);
    await server.close();
  });

  /*
   * Ce que l'espion ne voit pas (relecture de la 8c-4) : un champ lu À CÔTÉ du schéma, `b.x` dans un modèle ou `body` dans
   * `preparerCampagne`, qu'aucun schéma ne porte, donc que la parité ignore. Sur le texte du code : le corps brut ne se lit
   * que comme argument du `safeParse` de son champ, ou passé entier ; toute autre lecture est refusée, par une clé (`.`,
   * `?.`, `[`), une conversion (`as`), une déstructuration, un étalement ou un autre nom. Une seule exception : la cible
   * d'une campagne, lue pour sa PRÉSENCE (`corps.contactTarget !== undefined`), avant ses deux gardes de conflit.
   */
  it('le corps brut ne se lit que par le safeParse de son champ, jamais à côté du schéma', () => {
    // Les noms du corps brut, relus dans le code : un nom changé ou ajouté se voit ici d'abord.
    const fichiers: Array<[string, string[]]> = [
      ['src/templates/corps.ts', ['b']],
      ['src/http/templates.ts', ['b', 'req.body']],
      ['src/http/preparation-campagne.ts', ['body', 'corps']],
    ];
    const refus: string[] = [];
    for (const [fichier, attendus] of fichiers) {
      // Le code seul : un commentaire cite une lecture pour l'expliquer.
      let code = readFileSync(new URL(`../${fichier}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      const captures = (motif: RegExp): string[] => [...code.matchAll(motif)].map((m) => m[1] ?? '');
      const noms = [...new Set([
        ...captures(/\b(\w+): Record<string, unknown>/g), ...captures(/\bconst (\w+) = objetOuNull\(/g), ...captures(/\bobjetOuNull\(([\w.]+)\)/g),
      ])].sort();
      expect(noms, fichier).toEqual(attendus);
      code = code.replace('corps.contactTarget !== undefined', '');
      let parLeSchema = 0;
      for (const nom of noms) {
        const n = nom.replace('.', '\\.');
        const parSchema = new RegExp(`\\.safeParse\\(${n}(?:\\.\\w+|\\[\\w+\\])\\)`, 'g');
        parLeSchema += code.match(parSchema)?.length ?? 0;
        const reste = code.replace(parSchema, '');
        const motifs = [
          `(?<![\\w$.])${n}\\s*(?:\\?\\.|\\.|\\[)`, // une clé
          `(?<![\\w$.])${n}\\s+as\\b`, // une conversion
          `\\}\\s*=\\s*${n}(?![\\w$])`, // une déstructuration
          `\\.\\.\\.\\s*${n}(?![\\w$])`, // un étalement
          `(?<![=!<>])=\\s*${n}(?![\\w$])(?!\\s*(?:\\?\\.|\\.|\\[))`, // un autre nom
        ];
        for (const motif of motifs) {
          for (const m of reste.matchAll(new RegExp(`${motif}[^\\n]{0,40}`, 'g'))) refus.push(`${fichier} : ${m[0]}`);
        }
      }
      // Sans lecture par le schéma, ce test ne regarderait rien : chaque fichier en a.
      expect(parLeSchema, fichier).toBeGreaterThan(0);
    }
    expect(refus).toEqual([]);
  });
});

// ----- (2) Rien ne change dans ce que la route répond, ni dans ce qu'elle fait partir. -----

describe('la création et la modification d’un modèle répondent et soumettent comme avant', () => {
  /** Le corps de l'écran Modèles (`TemplateForm`, `createTemplate`) : en-tête texte, pied, exemple, deux boutons, sources, durée. */
  const ECRAN = {
    name: 'rentree_2026', category: 'MARKETING', language: 'fr', body: 'Bonjour {{1}}, la rentrée arrive !',
    header: { format: 'TEXT', text: 'La rentrée' }, footer: 'Répondez STOP pour ne plus rien recevoir', example: ['Julie'],
    buttons: [{ type: 'QUICK_REPLY', text: 'Je veux' }, { type: 'URL', text: 'Voir', url: 'https://exemple.fr/rentree' }],
    paramHints: [{ position: 1, source: { type: 'attribute', key: 'name' } }], ttlSecondes: 604_800,
  };

  it('les corps réels de l’écran : la création, le carrousel, l’en-tête Document pris d’un champ, l’édition', async () => {
    const { server, meta, sources } = modeles();
    expect(await appel(server, 'POST', '/templates', ECRAN)).toEqual({ statut: 201, corps: { id: 'tid', status: 'PENDING', category: 'MARKETING' } });
    expect(meta.at(-1)?.corps).toEqual({
      name: 'rentree_2026', category: 'MARKETING', language: 'fr',
      components: [
        { type: 'HEADER', format: 'TEXT', text: 'La rentrée' },
        { type: 'BODY', text: 'Bonjour {{1}}, la rentrée arrive !', example: { body_text: [['Julie']] } },
        { type: 'FOOTER', text: 'Répondez STOP pour ne plus rien recevoir' },
        { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Je veux' }, { type: 'URL', text: 'Voir', url: 'https://exemple.fr/rentree' }] },
      ],
      message_send_ttl_seconds: 604_800,
    });
    expect(sources.at(-1)).toEqual({ name: 'rentree_2026', language: 'fr', hints: [{ position: 1, source: { type: 'attribute', key: 'name' } }] });

    // Le carrousel (`CarouselForm`) : ses cartes passent telles quelles.
    const carrousel = {
      name: 'soldes', category: 'MARKETING', language: 'fr', body: 'Les soldes, {{1}} !', example: ['Julie'],
      carousel: { cards: [
        { headerHandle: 'h1', body: 'Robe', buttons: [{ type: 'URL', text: 'Voir', url: 'https://exemple.fr/robe' }] },
        { headerHandle: 'h2', buttons: [{ type: 'URL', text: 'Voir', url: 'https://exemple.fr/jupe' }] },
      ] },
    };
    expect((await appel(server, 'POST', '/templates', carrousel)).statut).toBe(201);
    expect(meta.at(-1)?.corps.components).toEqual([
      { type: 'BODY', text: 'Les soldes, {{1}} !', example: { body_text: [['Julie']] } },
      { type: 'CAROUSEL', cards: [
        { components: [{ type: 'HEADER', format: 'IMAGE', example: { header_handle: ['h1'] } }, { type: 'BODY', text: 'Robe' }, { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Voir', url: 'https://exemple.fr/robe' }] }] },
        { components: [{ type: 'HEADER', format: 'IMAGE', example: { header_handle: ['h2'] } }, { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Voir', url: 'https://exemple.fr/jupe' }] }] },
      ] },
    ]);

    // L'en-tête Document dont le document vient d'un champ de la fiche : sa source en position 0.
    const document = { name: 'devis', category: 'UTILITY', language: 'fr', body: 'Votre devis', header: { format: 'DOCUMENT', handle: 'hdl' }, enteteDepuisChamp: 'devis_pdf' };
    expect((await appel(server, 'POST', '/templates', document)).statut).toBe(201);
    expect(sources.at(-1)?.hints).toEqual([{ position: 0, source: { type: 'field', key: 'devis_pdf' } }]);

    // L'édition (`updateTemplate`) : la langue, la catégorie, le corps et le reste, sans le nom.
    const { name: _nom, ...edition } = ECRAN;
    expect(await appel(server, 'PATCH', '/templates/promo', edition)).toEqual({ statut: 200, corps: { success: true, status: 'PENDING' } });
    expect(meta.at(-1)?.url).toMatch(/\/TID-fr$/);
    expect(meta.at(-1)?.corps).toEqual({
      category: 'MARKETING',
      components: [
        { type: 'HEADER', format: 'TEXT', text: 'La rentrée' },
        { type: 'BODY', text: 'Bonjour {{1}}, la rentrée arrive !', example: { body_text: [['Julie']] } },
        { type: 'FOOTER', text: 'Répondez STOP pour ne plus rien recevoir' },
        { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Je veux' }, { type: 'URL', text: 'Voir', url: 'https://exemple.fr/rentree' }] },
      ],
      message_send_ttl_seconds: 604_800,
    });
    await server.close();
  });

  it('les tolérances : un en-tête et un pied rognés, vides ou null, une liste d’exemples d’une autre forme, un bouton et une clé de trop', async () => {
    const { server, meta } = modeles();
    const corps = {
      name: ' promo ', category: 'UTILITY', language: 'fr', body: ' Bonjour ', header: { format: 'TEXT', text: `  ${'t'.repeat(56)} `, example: 'ignoré' },
      footer: ` ${'p'.repeat(58)} `, example: 'pas une liste', buttons: [{ type: 'QUICK_REPLY', text: ' Oui ', couleur: 'verte' }], inconnue: 1, ttlSecondes: null, paramHints: undefined,
    };
    expect((await appel(server, 'POST', '/templates', corps)).statut).toBe(201);
    expect(meta.at(-1)?.corps).toEqual({
      name: ' promo ', category: 'UTILITY', language: 'fr',
      components: [
        { type: 'HEADER', format: 'TEXT', text: 't'.repeat(56) },
        { type: 'BODY', text: ' Bonjour ' },
        { type: 'FOOTER', text: 'p'.repeat(58) },
        { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: ' Oui ' }] },
      ],
    });
    for (const sans of [{ header: null, footer: '' }, { header: null, footer: null }]) {
      expect((await appel(server, 'POST', '/templates', { name: 'p', category: 'UTILITY', language: 'fr', body: 'x', ...sans })).statut).toBe(201);
      expect(meta.at(-1)?.corps.components).toEqual([{ type: 'BODY', text: 'x' }]);
    }
    // Un corps qui n'est pas un objet se lit comme un objet vide.
    for (const corps of ['texte', [], null, 5]) {
      expect(await appel(server, 'POST', '/templates', corps), JSON.stringify(corps)).toEqual({ statut: 400, corps: { error: 'name requis' } });
      expect(await appel(server, 'PATCH', '/templates/promo', corps), JSON.stringify(corps)).toEqual({ statut: 400, corps: { error: 'language requis' } });
    }
    await server.close();
  });

  it('🔴 chaque refus garde son statut, sa phrase et son ordre : le nom, la langue, la catégorie, le corps, puis le reste', async () => {
    const { server, meta } = modeles();
    const BASE = { name: 'promo', language: 'fr', category: 'MARKETING', body: 'Bonjour' };
    const cas: Array<[Record<string, unknown>, string]> = [
      [{ ...BASE, name: '  ', language: '' }, 'name requis'],
      [{ ...BASE, language: ' ', category: 'x' }, 'language requis'],
      [{ ...BASE, language: 'xx', category: 'x' }, 'language non supportée (hors liste WhatsApp)'],
      [{ ...BASE, category: 'marketing', body: '' }, 'category invalide (MARKETING|UTILITY)'],
      [{ ...BASE, body: '   ', buttons: null }, 'body requis'],
      [{ ...BASE, buttons: null, carousel: 'x' }, 'buttons invalides'],
      [{ ...BASE, buttons: [{ type: 'FLOW', text: 'Go', flowId: 'f1' }, { type: 'QUICK_REPLY', text: 'Oui' }] }, 'buttons invalides'],
      [{ ...BASE, buttons: [{ type: 'URL', text: 'Voir', url: 'ftp://exemple.fr' }] }, 'buttons invalides'],
      [{ ...BASE, carousel: { cards: [{ headerHandle: 'h' }] }, header: 'x' }, 'carousel : entre 2 et 10 cartes'],
      [{ ...BASE, carousel: { cards: [{ headerHandle: 'h' }, { body: 'x' }] } }, 'chaque carte doit avoir une image'],
      [{ ...BASE, carousel: { cards: [{ headerHandle: 'h', buttons: [{ type: 'QUICK_REPLY', text: 'a' }] }, { headerHandle: 'h' }] } },
        'toutes les cartes doivent avoir les mêmes types de boutons, dans le même ordre (le texte et le lien, eux, peuvent différer)'],
      [{ ...BASE, carousel: { cards: [{ headerHandle: 'h', buttons: [{ type: 'URL', text: 'b', url: 'pas' }] }, { headerHandle: 'h', buttons: [{ type: 'URL', text: 'b', url: 'pas' }] }] } },
        "carte 1, bouton 1 : « pas » n'est pas une adresse valide (commence par https://)"],
      [{ ...BASE, carousel: { cards: [{ headerHandle: 'h', buttons: [{ type: 'QUICK_REPLY', text: 'a' }] }, { headerHandle: 'h', buttons: [{ type: 'QUICK_REPLY', text: '' }] }] } },
        'carte 2, bouton 1 : invalide (réponse rapide ou lien uniquement, texte requis)'],
      [{ ...BASE, header: { format: 'AUDIO' }, footer: 5 }, 'en-tête : format invalide (TEXT|IMAGE|VIDEO|DOCUMENT)'],
      [{ ...BASE, header: { format: 'TEXT', text: ' ' } }, 'en-tête texte requis'],
      [{ ...BASE, header: { format: 'TEXT', text: `${'t'.repeat(61)}{{1}}` } }, 'en-tête texte trop long (max 60)'],
      [{ ...BASE, header: { format: 'TEXT', text: 'Salut {{1}}' } }, "variable non supportée dans l'en-tête (V1) : utilise un texte fixe"],
      [{ ...BASE, header: { format: 'VIDEO', handle: ' ' } }, "en-tête média : handle requis (uploader le fichier d'abord)"],
      [{ ...BASE, footer: ' '.repeat(61) }, 'pied de page invalide'],
      [{ ...BASE, footer: 'p'.repeat(61), body: 'A {{1}}' }, 'pied de page trop long (max 60)'],
      [{ ...BASE, body: 'A {{1}} B {{2}}', example: [''] }, 'exemples manquants : 2 variable(s) dans le corps'],
      [{ ...BASE, body: 'A {{1}}', example: ['ok', ' '] }, 'chaque exemple de variable doit être non vide (Meta rejette un exemple vide)'],
      [{ ...BASE, example: [''], ttlSecondes: 'x' }, 'chaque exemple de variable doit être non vide (Meta rejette un exemple vide)'],
      [{ ...BASE, ttlSecondes: 3_600, paramHints: 'x' }, 'durée de validité invalide : de 12 heures à 30 jours pour un modèle marketing'],
      [{ ...BASE, category: 'UTILITY', ttlSecondes: '3600' }, 'durée de validité invalide : de 30 secondes à 12 heures, ou 30 jours, pour un modèle utilitaire'],
      [{ ...BASE, paramHints: [{ position: 1, source: { type: 'now' } }, { position: 1, source: { type: 'now' } }], enteteDepuisChamp: 5 }, 'paramHints invalides'],
      [{ ...BASE, paramHints: [{ position: 1, source: { type: 'variable', key: 'x' } }] }, 'paramHints invalides'],
      [{ ...BASE, header: { format: 'IMAGE', handle: 'h' }, enteteDepuisChamp: 'devis' }, 'enteteDepuisChamp : la clé d’un champ, sur un modèle à en-tête Document seulement'],
      [{ ...BASE, header: { format: 'DOCUMENT', handle: 'h' }, enteteDepuisChamp: 'a b' }, 'enteteDepuisChamp : la clé d’un champ, sur un modèle à en-tête Document seulement'],
    ];
    for (const [corps, phrase] of cas) {
      expect(await appel(server, 'POST', '/templates', corps), JSON.stringify(corps)).toEqual({ statut: 400, corps: { error: phrase } });
      if (phrase.startsWith('name') || phrase.startsWith('language non')) continue;
      // L'édition : la même lecture, sans le nom ni la liste des langues.
      const { name: _nom, ...edition } = corps;
      expect(await appel(server, 'PATCH', '/templates/promo', edition), JSON.stringify(edition)).toEqual({ statut: 400, corps: { error: phrase } });
    }
    expect(meta).toEqual([]);
    // L'édition ne juge pas la langue sur la liste de WhatsApp : une langue que Meta n'a pas pour ce nom est introuvable.
    expect(await appel(server, 'PATCH', '/templates/promo', { ...BASE, language: 'xx' })).toEqual({ statut: 404, corps: { error: 'template introuvable' } });
    await server.close();
  });
});

describe('la création et le lancement d’une campagne répondent et créent comme avant', () => {
  /** Ce que l'assistant de la console envoie (`entreeDeCreation`, `web/lib/campagne-creation.ts`). */
  const ASSISTANT = {
    phoneNumberId: 'pn1', name: 'Rentrée', category: 'marketing', paramMapping: [{ position: 1, source: { type: 'attribute', key: 'name' } }],
    templateName: 'promo', templateLanguage: 'fr', channel: 'whatsapp', contactTarget: { filters: { tags: ['vip'] }, excludeIds: ['c2'] },
    ratePerMinute: 20, businessHoursOnly: true, reessayer: false, rattrapageHorsHoraires: false,
    assignation: 'personne', assignationUserId: MEMBRE_A, devenir: 'mba', repondeur: 'agent', repondeurAgentId: AGENT_A,
  };

  it('les corps réels de l’assistant : un modèle seul, un scénario, un message RCS, le fil de l’eau, une chaîne de repli', async () => {
    const { server, depot, releve } = campagnes();
    expect((await appel(server, 'POST', '/campaigns', ASSISTANT)).statut).toBe(201);
    expect(depot.creees.at(-1)).toEqual({
      tenantId: 't1', devenir: 'mba', repondeur: 'agent', repondeurAgentId: AGENT_A, phoneNumberId: 'pn1', name: 'Rentrée', category: 'marketing',
      templateName: 'promo', templateLanguage: 'fr', paramMapping: [{ position: 1, source: { type: 'attribute', key: 'name' } }], channel: 'whatsapp',
      contactIds: ['c1'], ratePerMinute: 20, businessHoursOnly: true, reessayer: false, rattrapageHorsHoraires: false, assignation: 'personne', assignationUserId: MEMBRE_A,
    });
    expect(releve.cibles.at(-1)).toEqual({ filters: { tags: ['vip'] }, excludeIds: ['c2'] });

    const { templateName: _m, templateLanguage: _l, contactTarget: _c, ...sansModele } = ASSISTANT;
    expect((await appel(server, 'POST', '/campaigns', { ...sansModele, workflowId: WF, contactIds: ['c1', 'c2'], devenir: undefined, repondeur: undefined, repondeurAgentId: undefined })).statut).toBe(201);
    expect(depot.creees.at(-1)).toMatchObject({ workflowId: WF, templateName: '', templateLanguage: '', contactIds: ['c1', 'c2'] });

    const rcs = { phoneNumberId: '', name: 'Promo', category: 'marketing', paramMapping: [], channel: 'rcs', rcsAgentId: 'rcs-1', rcsMessage: { kind: 'text', text: 'Bonjour' }, contactIds: ['c1'], ratePerMinute: 20, businessHoursOnly: false, reessayer: true, rattrapageHorsHoraires: true };
    expect((await appel(server, 'POST', '/campaigns', rcs)).statut).toBe(201);
    expect(depot.creees.at(-1)).toMatchObject({ channel: 'rcs', phoneNumberId: '', templateName: '', rcsAgentId: 'rcs-1', rcsMessage: { kind: 'text', text: 'Bonjour' }, reessayer: true });
    expect(depot.creees.at(-1)).not.toHaveProperty('businessHoursOnly');

    expect((await appel(server, 'POST', '/campaigns', { ...MODELE_SEUL_DE_LA_CONSOLE, contactIds: undefined, webhookId: 'wh-1' })).statut).toBe(201);
    expect(depot.creees.at(-1)).toMatchObject({ webhookId: 'wh-1' });
    expect(depot.creees.at(-1)).not.toHaveProperty('contactIds');

    const chaine = [{ rang: 1, canal: 'whatsapp' }, { rang: 2, canal: 'email', emailTemplateId: EMAIL, emailChamp: ' email ' }];
    expect((await appel(server, 'POST', '/campaigns', { ...MODELE_SEUL_DE_LA_CONSOLE, chaine })).statut).toBe(201);
    expect(depot.creees.at(-1)?.chaine).toEqual([{ rang: 1, canal: 'whatsapp' }, { rang: 2, canal: 'email', emailTemplateId: EMAIL, emailChamp: 'email' }]);
    await server.close();
  });

  it('les tolérances : null vaut absent, un champ que la campagne ne lit pas accepte toute forme, une case d’une autre forme vaut faux', async () => {
    const { server, depot } = campagnes();
    const corps = {
      ...MODELE_SEUL_DE_LA_CONSOLE, channel: null, ratePerMinute: null, paramMapping: null, assignation: null, devenir: null, repondeur: null, repondeurAgentId: null,
      rcsAgentId: 5, rcsMessage: 'ignoré', workflowId: '  ', webhookId: 7, assignationUserId: 'ignoré', businessHoursOnly: 'true', reessayer: 'oui', rattrapageHorsHoraires: null, inconnue: 1,
    };
    expect((await appel(server, 'POST', '/campaigns', corps)).statut).toBe(201);
    expect(depot.creees.at(-1)).toEqual({
      tenantId: 't1', phoneNumberId: 'pn1', name: 'Rentrée', category: 'marketing', templateName: 'promo', templateLanguage: 'fr', paramMapping: [],
      channel: 'whatsapp', contactIds: ['c1'], reessayer: false, rattrapageHorsHoraires: false,
    });
    // Un corps qui n'est pas un objet se lit comme un objet vide.
    for (const autre of ['texte', [], null, 5]) {
      expect(await appel(server, 'POST', '/campaigns', autre), JSON.stringify(autre)).toEqual({ statut: 400, corps: { error: 'category invalide (marketing|utility)' } });
    }
    await server.close();
  });

  it('🔴 chaque refus garde son statut, sa phrase et son ordre, les lectures de l’espace intercalées à leur place', async () => {
    const B = MODELE_SEUL_DE_LA_CONSOLE;
    const RCS = { ...B, channel: 'rcs', rcsAgentId: 'rcs-1', rcsMessage: { kind: 'text', text: 'Bonjour' } };
    const cas: Array<[unknown, number, string, string[]]> = [
      [{ ...B, category: 'MARKETING', channel: 'sms' }, 400, 'category invalide (marketing|utility)', []],
      [{ ...B, channel: 'sms', ratePerMinute: 0 }, 400, 'channel invalide (whatsapp|rcs)', []],
      [{ ...RCS, rcsAgentId: ' ', ratePerMinute: 0 }, 400, 'rcsAgentId requis pour une campagne RCS', []],
      // 🔴 L'agent RCS se lit dans l'espace AVANT que le débit soit jugé.
      [{ ...RCS, rcsAgentId: 'autre', ratePerMinute: 0 }, 400, 'rcsAgentId inconnu pour ce tenant', ['agent RCS autre']],
      // 🔴 La cible se lit à SA place (relecture de la 8c-4) : sa lecture peut lever (un filtre inconnu en 400, un identifiant
      // illisible en 500), donc après chaque refus et chaque lecture de l'espace qui la précédaient, jamais au départ.
      [{ ...RCS, rcsAgentId: 'autre', contactIds: undefined, contactTarget: { filters: { risque: 'zz' } } }, 400, 'rcsAgentId inconnu pour ce tenant', ['agent RCS autre']],
      [{ ...RCS, rcsMessage: { kind: 'text', text: '' }, ratePerMinute: 0 }, 400, 'rcsMessage invalide', ['agent RCS rcs-1']],
      [{ ...RCS, workflowId: WF, ratePerMinute: 0 }, 400, "Une campagne RCS envoie un message direct. Le declenchement d'un scenario par campagne n'est pas disponible sur ce canal.", ['agent RCS rcs-1']],
      [{ ...B, ratePerMinute: 80.5, phoneNumberId: '' }, 400, 'ratePerMinute invalide (entier 1..80 ou null)', []],
      [{ ...B, phoneNumberId: 5, name: '' }, 400, 'phoneNumberId requis', []],
      [{ ...B, name: '  ', templateName: '' }, 400, 'name requis', []],
      [{ ...B, name: '', contactIds: undefined, contactTarget: { filters: { fieldFilters: [{ key: 'segment_pas_achete', op: 'segment', value: '{}' }] } } }, 400, 'name requis', []],
      [{ ...B, workflowId: 'inconnu', templateName: '' }, 400, 'workflowId inconnu pour ce tenant', ['scénario inconnu']],
      [{ ...B, templateName: ' ', templateLanguage: '' }, 400, 'templateName ou workflowId requis', []],
      [{ ...B, templateLanguage: 5, contactIds: 'x' }, 400, 'templateLanguage requis', []],
      // 🔴 Le webhook se lit avant la forme de la liste, et une liste non vide le contredit, quelle qu'en soit la forme.
      [{ ...B, webhookId: 'autre', contactIds: 'x' }, 400, 'webhookId inconnu (ou désactivé) pour ce tenant', ['webhook autre']],
      [{ ...B, webhookId: 'wh-1', contactIds: [5] }, 400, "Une campagne alimentée par un webhook ne prend pas de liste de contacts : ses destinataires arrivent au fil de l'eau.", ['webhook wh-1']],
      [{ ...B, contactIds: ['c1', ''], contactTarget: null }, 400, 'contactIds invalide (tableau d\'ids)', []],
      [{ ...B, contactIds: [], contactTarget: null }, 422, 'Aucun contact ne correspond à cette sélection.', []],
      [{ ...B, contactTarget: null }, 400, 'contactIds et contactTarget désignent tous les deux les destinataires : n’en envoyer qu’un.', []],
      [{ ...B, contactTarget: { filters: { risque: 'zz' } } }, 400, 'contactIds et contactTarget désignent tous les deux les destinataires : n’en envoyer qu’un.', []],
      [{ ...B, contactTarget: { ids: [{ toString: 1 }] } }, 400, 'contactIds et contactTarget désignent tous les deux les destinataires : n’en envoyer qu’un.', []],
      [{ ...B, contactIds: undefined, webhookId: 'wh-1', contactTarget: 'x' }, 400, "Une campagne alimentée par un webhook ne prend pas de cible de contacts : ses destinataires arrivent au fil de l'eau.", ['webhook wh-1']],
      [{ ...B, contactIds: undefined, webhookId: 'wh-1', contactTarget: { filters: { risque: 'zz' } } }, 400, "Une campagne alimentée par un webhook ne prend pas de cible de contacts : ses destinataires arrivent au fil de l'eau.", ['webhook wh-1']],
      [{ ...B, contactIds: undefined, contactTarget: { ids: [] }, phoneNumberId: 'autre' }, 400, 'contactTarget invalide (ids non vides, ou filters)', []],
      // Arrivée à sa place, une cible qui lève rend son propre refus, avant la lecture du numéro.
      [{ ...B, contactIds: undefined, contactTarget: { filters: { risque: 'zz' } }, phoneNumberId: 'autre' }, 400, 'filtre de risque invalide : inconnu, faible, moyen, eleve, ou rien', []],
      [{ ...B, phoneNumberId: 'autre', paramMapping: 'x' }, 400, 'phoneNumberId inconnu pour ce tenant', ['numéro autre']],
      [{ ...B, paramMapping: [{ position: 2, source: { type: 'now' } }], chaine: 'x' }, 400, 'paramMapping invalide (positions 1..N contiguës, sources valides)', ['numéro pn1']],
      [{ ...B, chaine: 'x', assignation: 'x' }, 400, 'chaine invalide (tableau d\'étages)', ['numéro pn1']],
      [{ ...B, chaine: [{ rang: 1, canal: 'whatsapp' }, { rang: 2, canal: 'whatsapp' }], assignation: 'x' }, 422, "Deux étages d'une même chaîne ne peuvent pas partir sur le même canal.", ['numéro pn1']],
      [{ ...B, chaine: [{ rang: 1, canal: 'whatsapp' }, { rang: 2, canal: 'rcs', rcsMessage: { kind: 'text', text: 'x' } }], rcsAgentId: 5 }, 422, 'Cette chaîne comporte un étage RCS : il lui faut un agent RCS.', ['numéro pn1']],
      [{ ...B, assignation: 'x', devenir: 'x' }, 400, 'assignation invalide (personne|tour_de_role)', ['numéro pn1']],
      [{ ...B, assignation: 'personne', assignationUserId: 'pas-un-uuid', devenir: 'x' }, 422, 'Cette campagne confie ses réponses à une personne : il faut la choisir.', ['numéro pn1']],
      [{ ...B, devenir: 'x', repondeur: 'x' }, 400, 'devenir invalide (mba|inbox)', ['numéro pn1']],
      [{ ...B, devenir: 'mba', repondeur: 'x', repondeurAgentId: 5 }, 422, "Répondeur d'étage inconnu : les valeurs possibles sont mba, agent.", ['numéro pn1']],
      [{ ...B, repondeurAgentId: 'pas-un-uuid' }, 422, "Un agent IA ne se désigne que comme répondeur « agent » de l'étage.", ['numéro pn1']],
      [{ ...B, devenir: 'mba', repondeur: 'mba', repondeurAgentId: '' }, 422, "Un agent IA ne se désigne que comme répondeur « agent » de l'étage.", ['numéro pn1']],
      [{ ...B, devenir: 'inbox', repondeur: 'agent', repondeurAgentId: 5 }, 422, 'Un répondeur ne se choisit que si le répondeur automatique prend la main.', ['numéro pn1']],
      [{ ...B, devenir: 'mba', repondeur: 'agent', repondeurAgentId: 5 }, 422, 'Ce répondeur est un agent IA : il faut le choisir.', ['numéro pn1']],
      [{ ...B, devenir: 'mba', repondeur: 'agent', repondeurAgentId: MEMBRE_A }, 422, "Cette campagne confie ses réponses à un agent IA qui n'est pas un agent actif de cet espace.", ['numéro pn1', `agent IA ${MEMBRE_A}`]],
    ];
    for (const [corps, statut, phrase, lectures] of cas) {
      const { server, depot, releve } = campagnes();
      expect(await appel(server, 'POST', '/campaigns', corps), JSON.stringify(corps)).toEqual({ statut, corps: { error: phrase } });
      expect(releve.lectures, JSON.stringify(corps)).toEqual(lectures);
      expect(depot.creees).toEqual([]);
      await server.close();
    }
  });

  it('le lancement : maintenant sans corps ni date, programmé à une date lisible, refusé sur un texte puis sur une date illisible', async () => {
    // Un montage par appel : la route est sous le plafond des opérations coûteuses de l'espace.
    const lancer = async (corps: unknown, campagne = 'known') => {
      const { server, releve } = campagnes();
      const r = await appel(server, 'POST', `/campaigns/${campagne}/run`, corps);
      await server.close();
      return { ...r, programmees: releve.programmees };
    };
    // Le bouton « Lancer » de la console n'envoie aucun corps (`runCampaign`), « Plus tard » une date ISO absolue.
    for (const corps of [undefined, {}, { scheduledAt: null }, 'texte', []]) {
      expect(await lancer(corps), JSON.stringify(corps)).toEqual({ statut: 202, corps: { enqueued: true, campaignId: 'known' }, programmees: [] });
    }
    for (const date of ['2030-06-01T08:00:00.000Z', '2030-06-01', 'June 1, 2030 10:00']) {
      const quand = new Date(date).toISOString();
      expect(await lancer({ scheduledAt: date, inconnue: 1 }), date).toEqual({ statut: 202, corps: { scheduled: true, campaignId: 'known', scheduledAt: quand }, programmees: [quand] });
    }
    const cas: Array<[unknown, string]> = [
      [{ scheduledAt: 5 }, 'scheduledAt invalide (ISO)'], [{ scheduledAt: ['2030-06-01'] }, 'scheduledAt invalide (ISO)'], [{ scheduledAt: true }, 'scheduledAt invalide (ISO)'],
      [{ scheduledAt: 'demain' }, 'scheduledAt invalide (date)'], [{ scheduledAt: '' }, 'scheduledAt invalide (date)'],
    ];
    // Le corps se juge avant la campagne : une campagne inconnue ne change pas la phrase.
    for (const [corps, phrase] of cas) {
      expect(await lancer(corps, 'inconnue'), JSON.stringify(corps)).toEqual({ statut: 400, corps: { error: phrase }, programmees: [] });
    }
    expect(await lancer({ scheduledAt: '2020-01-01T00:00:00.000Z' })).toEqual({ statut: 400, corps: { error: 'scheduledAt doit être dans le futur' }, programmees: [] });
  });
});

// ----- (3) Chaque schéma dit ce que sa route accepte : la parité ne compare à l'outil que ce que le schéma dit. -----

describe('🔴 chaque schéma accepte exactement ce que la règle de son champ acceptait', () => {
  /** Des textes (blancs, casse, identifiants), des nombres (bornes, décimaux, hors des entiers sûrs) et le reste. */
  const VALEURS: unknown[] = [
    undefined, null, true, false, 0, -0, 1, 1.5, -1, 30, 80, 81, 2 ** 53, '', ' ', '   ', '\t', 'x', ' x ', 'fr', 'en_US', 'xx', ' fr',
    'MARKETING', 'UTILITY', 'marketing', 'utility', 'whatsapp', 'rcs', 'sms', 'personne', 'tour_de_role', 'mba', 'inbox', 'agent', 'Agent',
    AGENT_A, AGENT_A.toUpperCase(), `${AGENT_A} `, 'pdf_devis', 'a b', 'x'.repeat(100), 'x'.repeat(101), '2030-06-01T08:00:00.000Z', '2030-06-01', 'demain',
    [], ['c1'], [''], [5], ['c1', 'c2'], {}, { a: 1 },
  ];
  const quoi = (v: unknown): string => JSON.stringify(v) ?? String(v);

  it('les textes, les listes fermées et les identifiants, valeur par valeur', () => {
    const m = corpsCreationModele.shape;
    const c = corpsCampagne.shape;
    const dans = (l: readonly unknown[]) => (v: unknown): boolean => l.includes(v);
    const vide = (v: unknown): boolean => v === undefined || v === null;
    const regles: Array<[string, { safeParse(v: unknown): { success: boolean } }, (v: unknown) => boolean]> = [
      ['modèle name', m.name, nonEmpty], ['modèle body', m.body, nonEmpty], ['modification language', corpsModificationModele.shape.language, nonEmpty],
      ['création language', m.language, (v) => nonEmpty(v) && isValidTemplateLanguage(v)],
      ['modèle category', m.category, dans(['MARKETING', 'UTILITY'])],
      ['modèle enteteDepuisChamp', m.enteteDepuisChamp, (v) => vide(v) || (typeof v === 'string' && /^[A-Za-z0-9_.-]{1,100}$/.test(v))],
      ['campagne category', c.category, dans(['marketing', 'utility'])], ['campagne channel', c.channel, (v) => vide(v) || dans(['whatsapp', 'rcs'])(v)],
      ['campagne name', c.name, nonEmpty],
      ['campagne ratePerMinute', c.ratePerMinute, (v) => vide(v) || (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 80)],
      ['campagne assignation', c.assignation, (v) => vide(v) || dans(['personne', 'tour_de_role'])(v)],
      ['campagne devenir', c.devenir, (v) => vide(v) || dans(['mba', 'inbox'])(v)],
      ['campagne repondeur', c.repondeur, (v) => vide(v) || dans(REPONDEURS_ETAGE)(v)],
      ['campagne repondeurAgentId', c.repondeurAgentId, (v) => vide(v) || estUuid(v)],
      ['campagne contactIds', c.contactIds, (v) => v === undefined || (Array.isArray(v) && v.length > 0 && v.every(nonEmpty))],
      ['campagne contactTarget', c.contactTarget, (v) => v === undefined || parseBulkTarget(v) !== null],
      ['campagne chaine', c.chaine, (v) => v === undefined || Array.isArray(v)],
      ['lancement scheduledAt', corpsLancementCampagne.shape.scheduledAt, (v) => vide(v) || (typeof v === 'string' && !Number.isNaN(new Date(v).getTime()))],
    ];
    for (const [nom, schema, regle] of regles) {
      for (const v of VALEURS) expect(schema.safeParse(v).success, `${nom} ${quoi(v)}`).toBe(regle(v));
    }
  });

  it('les champs que la campagne ne lit que selon son canal ou sa nature : toute forme passe, un texte seul arrive', () => {
    const c = corpsCampagne.shape;
    for (const v of VALEURS) {
      for (const champ of [c.rcsAgentId, c.phoneNumberId, c.workflowId, c.templateName, c.templateLanguage, c.webhookId]) {
        expect(champ.safeParse(v), quoi(v)).toEqual({ success: true, data: typeof v === 'string' ? v : undefined });
      }
      expect(c.assignationUserId.safeParse(v), quoi(v)).toEqual({ success: true, data: estUuid(v) ? v : undefined });
      expect(c.businessHoursOnly.safeParse(v).data === true, quoi(v)).toBe(v === true);
      for (const champ of [c.reessayer, c.rattrapageHorsHoraires]) expect(champ.safeParse(v).data, quoi(v)).toBe(v === undefined ? undefined : v === true);
      // Le message RCS : celui que `rcsOutboundSchema` rend, sinon rien.
      const rcs = rcsOutboundSchema.safeParse(v);
      expect(c.rcsMessage.safeParse(v).data, quoi(v)).toEqual(rcs.success ? rcs.data : undefined);
    }
    const texte = { kind: 'text', text: 'Bonjour' };
    expect(c.rcsMessage.safeParse(texte).data).toEqual(rcsOutboundSchema.parse(texte));
  });

  it('les variables d’une campagne et les sources d’un modèle : les règles de `validateParamMapping` et de `parseParamHints`', () => {
    const s = (type: string, extra: Record<string, unknown> = {}) => ({ type, ...extra });
    const listes: unknown[] = [
      undefined, null, 'x', [], [null], [[]], [5], [{ position: 1, source: s('now') }], [{ position: 2, source: s('now') }], [{ position: 0, source: s('now') }],
      [{ position: 1.5, source: s('now') }], [{ position: '1', source: s('now') }], [{ position: 1, source: s('now') }, { position: 1, source: s('now') }],
      [{ position: 2, source: s('now') }, { position: 1, source: s('literal', { value: 'v' }), fallback: 'f' }], [{ position: 1, source: s('literal', { value: 5 }) }],
      [{ position: 1, source: s('field', { key: '' }) }], [{ position: 1, source: s('field', { key: 'ville' }) }], [{ position: 1, source: s('attribute', { key: 'wa_id' }) }],
      [{ position: 1, source: s('attribute', { key: 'email' }) }], [{ position: 1, source: s('variable', { key: 'x' }) }], [{ position: 1, source: s('now'), fallback: null }],
      [{ position: 1, source: s('now'), fallback: 5 }], [{ position: 1, source: 'now' }], [{ position: 1 }], [{ position: 3, source: s('now') }, { position: 1, source: s('now') }],
      [{ position: 1e20, source: s('now') }], [{ position: -1, source: s('now') }], [{ position: 1, source: s('now', { extra: 1 }), extra: 2 }],
    ];
    for (const v of listes) {
      expect(corpsCampagne.shape.paramMapping.safeParse(v).success, `paramMapping ${quoi(v)}`).toBe(validateParamMapping(v ?? []) !== null);
      expect(corpsCreationModele.shape.paramHints.safeParse(v).success, `paramHints ${quoi(v)}`).toBe(v === undefined || parseParamHints(v) !== null);
    }
    // Ce qu'elles rendent : les mêmes entrées, la source telle quelle.
    const avecRepli = [{ position: 1, source: s('now', { extra: 1 }), fallback: 'f', extra: 2 }];
    expect(corpsCampagne.shape.paramMapping.safeParse(avecRepli).data).toEqual(validateParamMapping(avecRepli));
    expect(corpsCreationModele.shape.paramHints.safeParse(avecRepli).data).toEqual(parseParamHints(avecRepli));
  });

  it('l’en-tête, le pied de page, les boutons et les cartes d’un modèle : leurs règles d’avant, et la phrase de la première qui refuse', () => {
    const m = corpsCreationModele.shape;
    const phrase = (r: { success: boolean; error?: z.ZodError }): string | null => (r.success ? null : r.error?.issues[0]?.message ?? '?');
    const entetes: Array<[unknown, string | null]> = [
      [undefined, null], [null, null], [{ format: 'TEXT', text: ' Promo ' }, null], [{ format: 'IMAGE', handle: 'h', text: 5 }, null], [{ format: 'TEXT', text: 'ok', handle: 5 }, null],
      ['x', 'en-tête : format invalide (TEXT|IMAGE|VIDEO|DOCUMENT)'], [[], 'en-tête : format invalide (TEXT|IMAGE|VIDEO|DOCUMENT)'], [{}, 'en-tête : format invalide (TEXT|IMAGE|VIDEO|DOCUMENT)'],
      [{ format: 'text', text: 'x' }, 'en-tête : format invalide (TEXT|IMAGE|VIDEO|DOCUMENT)'], [{ format: 'TEXT' }, 'en-tête texte requis'], [{ format: 'TEXT', text: 5 }, 'en-tête texte requis'],
      [{ format: 'TEXT', text: '   ' }, 'en-tête texte requis'], [{ format: 'TEXT', text: ` ${'y'.repeat(59)} ` }, 'en-tête texte trop long (max 60)'],
      [{ format: 'TEXT', text: `${'y'.repeat(60)}` }, null], [{ format: 'TEXT', text: 'Salut {{ 2 }}' }, "variable non supportée dans l'en-tête (V1) : utilise un texte fixe"],
      [{ format: 'TEXT', text: 'Salut {{prenom}}' }, null], [{ format: 'DOCUMENT' }, "en-tête média : handle requis (uploader le fichier d'abord)"],
    ];
    for (const [v, attendu] of entetes) expect(phrase(m.header.safeParse(v)), quoi(v)).toBe(attendu);
    expect(m.header.safeParse({ format: 'TEXT', text: ' Promo ', example: 'x' }).data).toEqual({ format: 'TEXT', text: 'Promo' });

    const pieds: Array<[unknown, string | null]> = [
      [undefined, null], [null, null], ['', null], [' Merci ', null], [` ${'p'.repeat(58)} `, null], [' ', 'pied de page invalide'], [5, 'pied de page invalide'], [false, 'pied de page invalide'],
      [' '.repeat(61), 'pied de page invalide'], [` ${'p'.repeat(59)} `, 'pied de page trop long (max 60)'],
    ];
    for (const [v, attendu] of pieds) expect(phrase(m.footer.safeParse(v)), quoi(v)).toBe(attendu);
    // Les exemples : aucune forme n'est refusée, une liste se lit en textes, une autre forme vaut une liste vide (leurs
    // deux règles, le nombre puis le vide, suivent dans `parseTemplateFields`).
    for (const v of [undefined, null, 'x', 5, {}, [], ['Julie', 5, null]]) {
      expect(m.example.safeParse(v), quoi(v)).toEqual({ success: true, data: Array.isArray(v) ? v.map(String) : [] });
    }

    const OUI = { type: 'QUICK_REPLY', text: 'Oui' };
    const boutons: Array<[unknown, boolean]> = [
      [undefined, true], [[], true], [[OUI, { type: 'URL', text: 'Voir', url: 'https://x.fr' }], true], [[{ type: 'FLOW', text: 'Go', flowId: 'f1' }], true], [[{ ...OUI, extra: 1 }], true],
      [null, false], ['x', false], [[5], false], [[[]], false], [[{ type: 'QUICK_REPLY', text: ' ' }], false], [[{ type: 'QUICK_REPLY' }], false], [[{ type: 'PHONE', text: 'x' }], false],
      [[{ type: 'URL', text: 'Voir', url: 'http://x.fr' }], true], [[{ type: 'URL', text: 'Voir', url: 'pas une url' }], false], [[{ type: 'URL', text: 'Voir', url: 'https://localhost' }], false], [[{ type: 'URL', text: 'Voir' }], false], [[{ type: 'FLOW', text: 'Go' }], false],
      [[{ type: 'FLOW', text: 'Go', flowId: 'f1' }, OUI], false], [[OUI, OUI, OUI], true],
    ];
    for (const [v, accepte] of boutons) expect(m.buttons.safeParse(v).success, quoi(v)).toBe(accepte);
    // Un bouton passe tel quel, une autre clé comprise, comme avant.
    expect(m.buttons.safeParse([{ ...OUI, extra: 1 }]).data).toEqual([{ ...OUI, extra: 1 }]);

    const carte = (b?: unknown) => ({ headerHandle: 'h', ...(b === undefined ? {} : { buttons: b }) });
    const cartes: Array<[unknown, string | null]> = [
      [undefined, null], [{ cards: [carte(), carte()] }, null], [{ cards: [carte('x'), carte(5)] }, null], [{ cards: [carte([OUI]), carte([OUI])] }, null],
      ['x', 'carousel : entre 2 et 10 cartes'], [[], 'carousel : entre 2 et 10 cartes'], [{}, 'carousel : entre 2 et 10 cartes'], [{ cards: [carte()] }, 'carousel : entre 2 et 10 cartes'],
      [{ cards: Array.from({ length: 11 }, () => carte()) }, 'carousel : entre 2 et 10 cartes'], [{ cards: [carte(), { headerHandle: ' ' }] }, 'chaque carte doit avoir une image'],
      [{ cards: [carte([OUI]), carte()] }, 'toutes les cartes doivent avoir les mêmes types de boutons, dans le même ordre (le texte et le lien, eux, peuvent différer)'],
      [{ cards: [carte([OUI, OUI, OUI]), carte([OUI, OUI, OUI])] }, 'une carte ne peut pas avoir plus de 2 boutons'],
      [{ cards: [carte([{ type: 'FLOW', text: 'x' }]), carte([{ type: 'FLOW', text: 'x' }])] }, 'carte 1, bouton 1 : invalide (réponse rapide ou lien uniquement, texte requis)'],
    ];
    for (const [v, attendu] of cartes) expect(phrase(m.carousel.safeParse(v)), quoi(v)).toBe(attendu);
  });

  it('🔴 décision de la 8c-4 : un bouton, un carrousel ou une carte à null, qui faisaient tomber la route en 500, sont refusés par leur phrase', async () => {
    const { server, meta } = modeles();
    const BASE = { name: 'promo', language: 'fr', category: 'MARKETING', body: 'Bonjour' };
    const cas: Array<[Record<string, unknown>, string]> = [
      [{ ...BASE, buttons: [null] }, 'buttons invalides'],
      [{ ...BASE, carousel: null }, 'carousel : entre 2 et 10 cartes'],
      [{ ...BASE, carousel: { cards: [null, { headerHandle: 'h' }] } }, 'chaque carte doit avoir une image'],
      [{ ...BASE, carousel: { cards: [{ headerHandle: 'h', buttons: [null] }, { headerHandle: 'h', buttons: [null] }] } }, 'carte 1, bouton 1 : invalide (réponse rapide ou lien uniquement, texte requis)'],
    ];
    for (const [corps, phrase] of cas) expect(await appel(server, 'POST', '/templates', corps), JSON.stringify(corps)).toEqual({ statut: 400, corps: { error: phrase } });
    expect(meta).toEqual([]);
    await server.close();
  });

  it('le schéma JSON annonce les bornes que la parité compare à l’outil', () => {
    const json = (s: z.ZodType) => aplatir(z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }));
    const campagne = json(corpsCampagne);
    expect(campagne.get('name')).toMatchObject({ minLength: 1 });
    expect(campagne.get('ratePerMinute')).toMatchObject({ types: new Set(['integer', 'null']), minimum: 1, maximum: 80 });
    expect(campagne.get('contactIds')).toMatchObject({ minItems: 1 });
    expect(campagne.get('contactIds[]')).toMatchObject({ minLength: 1 });
    expect(campagne.get('repondeur')).toMatchObject({ enum: [...REPONDEURS_ETAGE], types: new Set(['string', 'null']) });
    expect(campagne.get('paramMapping[].position')?.types).toEqual(new Set(['integer']));
    const modele = json(corpsCreationModele);
    expect(modele.get('name')).toMatchObject({ minLength: 1 });
    expect(modele.get('header.text')).toMatchObject({ minLength: 1, maxLength: 60 });
    expect(modele.get('footer')).toMatchObject({ maxLength: 60, types: new Set(['string', 'null']) });
    expect(modele.get('buttons[].type')?.enum).toEqual(['QUICK_REPLY', 'URL', 'FLOW']);
    expect(modele.get('carousel.cards')).toMatchObject({ minItems: 2, maxItems: 10 });
    expect(modele.get('paramHints[].position')).toMatchObject({ minimum: 1 });
    expect(modele.get('enteteDepuisChamp')).toMatchObject({ pattern: '^[A-Za-z0-9_.-]{1,100}$' });
    expect(json(corpsLancementCampagne).get('scheduledAt')?.types).toEqual(new Set(['string', 'null']));
  });
});
