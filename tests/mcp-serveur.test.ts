import { jamaisDesabonne, toujoursDesabonne } from './consentement';
import { describe, it, expect, vi } from 'vitest';
import { buildServer } from '../src/server';
import { traiterMessage } from '../src/mcp/serveur';
import { contactsV1Muets } from './aide/contacts-v1';
import { FakeQueue } from './fake-queue';
import { sha256Hex } from '../src/lib/signature';
import type { ApiKeyLookup } from '../src/auth/api-key-store.pg';
import type { CablageMcp, DepsMcp } from '../src/mcp/outils';
import { outilsPour } from '../src/mcp/outils';
import type { ContactRow } from '../src/crm/contact-store.pg';
import type { AnalyseDeFiche } from '../src/analysis/fiche';
import { OUTILS } from '../src/mcp/outils';
import * as catalogue from '../src/mcp/outils';
import { API_SCOPES } from '../web/lib/partage/droits-api';
import { cleApiDeTest, aucunJetonOauth, aucunClient, aucunNumeroGele } from './aide/cle-api';
import { NumeroDelieError, MESSAGE_NUMERO_DELIE, NumeroSuspenduError, MESSAGE_NUMERO_SUSPENDU } from '../src/meta/numero-delie';
import { mcpAgenceInerte, mcpAgentInerte, mcpNumeroInerte, mcpAttenteInerte, mcpAgentMetaInerte, mcpDerouleInerte, mcpPrerequisInerte, mcpEvenementsInertes, mcpChiffresInertes, mcpMessagesInertes, mcpOffreInerte, mcpCampagnesInertes, mcpChampsInertes, mcpFichesInertes, mcpInboxInertes, mcpAgentReglagesInertes, mcpConnecteursInertes, mcpAppelsInertes, mcpServeursMcpInertes, mcpSuppressionInerte, mcpShopifyInerte, mcpKlaviyoInerte, mcpRcsInerte, mcpHubspotInerte, mcpChaineInerte, mcpTableauxInerte, mcpPublicitesInerte, mcpWoocommerceInerte, mcpCalendlyInerte, mcpGoogleSheetsInerte, mcpFilInerte, mcpJournalMuet, mcpMisesEnLigneInertes, mcpInerte, mcpWidgetsInertes, scenariosApiInerte } from './routes-inertes';
import { creerPoseEtiquette, LONGUEUR_MAX_ETIQUETTE } from '../src/crm/poser-etiquette';
import { DROITS } from '../src/offres/offres';
import { MetaTemplateClient, type FetchLike, type TemplateSummary } from '../src/meta/templates';
import type { GrilleMeta } from '../src/credit-whatsapp/grille';
import { modelesInertes, aucuneCampagneActive } from './routes-inertes';
import { filiereApiSeule, aucunPremierMessage } from './gardes';
import { porteEnMemoire } from './aide/porte-premier';
import { PHRASE_PREMIER_CONTACT } from '../src/application/envoi';
import { CATALOGUE_MCP } from '../web/lib/partage/catalogue-mcp';
import { refusDesClesInconnues, rendreRefus } from '../src/mcp/serveur';
import { adresseEcran } from '../src/mcp/ecran';
import { FiltreContactInvalide } from '../src/crm/contact-filters';
import { monterOuiIndividuel } from './aide/oui-individuel';
import { budgetMessagesMuet } from './aide/budget-messages';

/**
 * Le serveur MCP : `POST /mcp`, du JSON-RPC 2.0 sans état, autorisé par une clé d'API.
 *
 * Ce que ces tests protègent tient en trois phrases, et aucune n'est du protocole :
 *   1. une clé ne voit JAMAIS l'espace d'un autre client (le tenant vient de la clé, jamais des arguments) ;
 *   2. un outil hors des scopes de la clé n'est ni listé ni appelable, et le refus ne dit pas lequel des
 *      deux (« n'existe pas » ou « interdit »), ce qui renseignerait sur des capacités refusées ;
 *   3. un refus MÉTIER (fenêtre de 24 h fermée) revient comme un RÉSULTAT `isError: true` et pas comme une
 *      erreur de protocole, sinon l'agent en face croit l'outil cassé au lieu de lire la raison.
 */
class FakeApiKeys implements ApiKeyLookup {
  private readonly byHash = new Map<string, { id: string; tenantId: string; scopes: string[] }>();
  add(raw: string, rec: { id: string; tenantId: string; scopes: string[] }) { this.byHash.set(sha256Hex(raw), rec); return this; }
  async findActiveByHash(hash: string) { return this.byHash.get(hash) ?? null; }
  async touchLastUsed() { /* rien */ }
}

const CLE_TOUT = cleApiDeTest('tout');
const CLE_LECTURE = cleApiDeTest('lecture');
const CLE_AUTRE_ESPACE = cleApiDeTest('autre');

interface Traces {
  contexte: Array<{ id: string; tenant: string }>;
  envois: Array<{ tenant: string; to: string; texte: string }>;
  listes: string[];
  journal: Array<{ origine: string; auteur: string | null | undefined }>;
  /** La pose d'étiquettes, sur le VRAI module (`src/crm/poser-etiquette.ts`) : ce qui est posé, déclaré, publié. */
  poses: Array<{ tenant: string; waId: string; tags: string[] }>;
  declarees: string[];
  publiees: string[];
}

/** Ce que porte déjà la fiche du contact de `cv1` : reposer ces étiquettes ne change rien. */
const DEJA_SUR_LA_FICHE = ['vip'];

function app(
  over: Partial<Omit<CablageMcp, 'inbox' | 'contacts'>> & {
    inbox?: Partial<CablageMcp['inbox']>;
    contacts?: Partial<CablageMcp['contacts']>;
    membres?: Array<{ id: string; name: string; email: string; role: string }>;
  } = {},
) {
  const { inbox, contacts, membres, ...reste } = over;
  const traces: Traces = { contexte: [], envois: [], listes: [], journal: [], poses: [], declarees: [], publiees: [] };
  const mcp: CablageMcp = {
    paroleDe: async () => null,
    agence: mcpAgenceInerte,
    budgetMessages: budgetMessagesMuet,
    estDesabonne: jamaisDesabonne,
    inbox: {
      ...mcpInerte,
      listConversations: async (tenant) => {
        traces.listes.push(tenant);
        return tenant === 't1'
          ? [{ id: 'cv1', waId: '33600000001', profileName: 'Léa', lastPreview: 'bonjour', lastMessageAt: '2026-09-01T10:00:00.000Z', controlOwner: 'app_workflow', unread: true, assignedTo: null, assignedToName: null, enAttente: false }]
          : [];
      },
      // La garde tenant vit ICI, comme dans le store réel : une conversation d'un autre espace rend `null`,
      // donc un identifiant deviné ne se distingue pas d'un identifiant inexistant.
      getConversationContext: async (id, tenant) => {
        traces.contexte.push({ id, tenant });
        if (tenant !== 't1' || id !== 'cv1') return null;
        return { waId: '33600000001', lastInboundAt: '2026-09-01T09:00:00.000Z', windowOpen: true };
      },
      // Comme le store : les `n` derniers d'un fil de deux messages, dans l'ordre chronologique.
      getDerniersMessages: async (_id, n) => [
        { id: 'm1', direction: 'in', type: 'text', body: 'bonjour', createdAt: '2026-09-01T09:00:00.000Z' },
        { id: 'm2', direction: 'out', type: 'text', body: 'bonjour à vous', createdAt: '2026-09-01T09:01:00.000Z' },
      ].slice(-n) as never,
      recordOutbound: async (_id, _body, _msg, origine, _type, _cat, _name, auteur) => { traces.journal.push({ origine, auteur }); },
      ...inbox,
    },
    repo: {
      getTenantPhoneNumberId: async () => 'pn-1',
    },
    sendReply: async (tenant, _pn, to, texte) => { traces.envois.push({ tenant, to, texte }); return 'wamid-1'; },
    takeControl: async () => {},
    filTenuParLApplication: async () => false,
    application: filiereApiSeule,
    ecrirePremier: aucunPremierMessage,
    contacts: {
      query: async () => [],
      count: async () => 0,
      contactIdsForTarget: async () => [],
      applyEditsMany: async () => { throw new Error('applyEditsMany ne devrait pas être appelée'); },
      findByPhone: async () => null,
      getById: async () => null,
      fieldUsage: async () => ({ total: 0, parChamp: {} }),
      setBlocked: async () => { throw new Error('setBlocked ne devrait pas être appelée'); },
      isBlockedByWaId: async () => false,
      analysesEtResumes: async () => new Map(),
      filsDesContacts: async () => new Map(),
      suiviSegments: async () => ({ boutique: null }),
      produitsVus: async () => [],
      etiquettesInconnues: async () => [],
      ...contacts,
    },
    // Le VRAI module de pose, sur de faux dépôts : c'est lui que l'outil appelle en production.
    etiquettes: creerPoseEtiquette({
      ajouterAuContact: async (tenant, waId, tags) => {
        traces.poses.push({ tenant, waId, tags });
        return { added: tags.filter((t) => !DEJA_SUR_LA_FICHE.includes(t)) };
      },
      waIdDeLaFiche: async () => { throw new Error('la fiche contact n’est pas une porte du MCP'); },
      declarer: async (tenant, tag) => { traces.declarees.push(`${tenant}:${tag}`); },
      emettre: async (tenant, waId, tag) => { traces.publiees.push(`${tenant}:${waId}:${tag}`); },
    }),
    listerMembres: async () => (membres ?? [{ id: 'u1', name: 'Jean', email: 'jean@test.fr', role: 'admin' }])
      .map((m) => ({ ...m, disabled: false, pending: false, agence: false, last_login_at: null })),
    scenariosApi: scenariosApiInerte,
    // Les outils des widgets ont leur fichier (`tests/mcp-widgets.test.ts`) : ici, ils ne servent à rien.
    ...mcpWidgetsInertes,
    ...mcpAgentInerte,
    ...mcpNumeroInerte,
    ...mcpAttenteInerte,
    ...mcpAgentMetaInerte,
    ...mcpDerouleInerte,
    ...mcpPrerequisInerte,
    ...mcpEvenementsInertes,
    ...mcpChiffresInertes,
    ...mcpMessagesInertes,
    ...mcpOffreInerte,
    ...mcpCampagnesInertes,
    ...mcpChampsInertes,
    ...mcpFichesInertes, ...mcpInboxInertes, ...mcpAgentReglagesInertes, ...mcpConnecteursInertes, ...mcpAppelsInertes, ...mcpServeursMcpInertes,
    ...mcpSuppressionInerte,
    ...mcpShopifyInerte,
    ...mcpKlaviyoInerte,
    ...mcpRcsInerte,
    ...mcpHubspotInerte,
    ...mcpChaineInerte,
    ...mcpTableauxInerte,
    ...mcpPublicitesInerte,
    ...mcpWoocommerceInerte,
    ...mcpCalendlyInerte,
    ...mcpGoogleSheetsInerte,
    ...mcpFilInerte,
    ...mcpJournalMuet,
    ...mcpMisesEnLigneInertes,
    ...reste,
  };
  const keys = new FakeApiKeys()
    .add(CLE_TOUT, { id: 'k1', tenantId: 't1', scopes: ['mcp:read', 'mcp:write'] })
    .add(CLE_LECTURE, { id: 'k2', tenantId: 't1', scopes: ['mcp:read'] })
    .add(CLE_AUTRE_ESPACE, { id: 'k3', tenantId: 't2', scopes: ['mcp:read', 'mcp:write'] });
  const server = buildServer({ queue: new FakeQueue(), v1: { apiKeys: keys, oauth: aucunJetonOauth, clients: aucunClient, gelNumeros: aucunNumeroGele, contacts: contactsV1Muets(), mcp } });
  return { server, traces };
}

const auth = (cle: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${cle}` } });
const rpc = (method: string, params?: unknown, id: number | string = 1) => ({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });
const appeler = (nom: string, args: Record<string, unknown> = {}) => rpc('tools/call', { name: nom, arguments: args });

/** Le contenu texte d'un `tools/call` réussi, reparsé. */
function contenu(res: { json: <T>() => T }): { texte: string; isError: boolean } {
  const b = res.json<{ result?: { content?: Array<{ text: string }>; isError?: boolean } }>();
  return { texte: b.result?.content?.[0]?.text ?? '', isError: b.result?.isError === true };
}

describe('serveur MCP : le rappel de l’abonnement du numéro (lot 4)', () => {
  const suspendu = {
    abonnementId: 'sub_1', etat: 'suspendu' as const, finPrevueLe: null, coupureLe: null,
    finiLe: new Date('2026-10-06T15:14:51Z'), liberationLe: new Date('2026-10-13T15:14:51Z'), libereLe: null,
  };
  const avecAbonnement = (lire: () => Promise<typeof suspendu | null>) => ({ numero: { ...mcpNumeroInerte.numero, abonnement: lire } });

  it('🔴 suspendu : chaque réponse d’outil porte le rappel, en DERNIER bloc, refus compris (après la cause d’un refus, B0a)', async () => {
    const { server } = app(avecAbonnement(async () => suspendu));
    const ok = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('list_conversations') });
    const blocs = ok.json<{ result: { content: Array<{ text: string }> } }>().result.content;
    expect(blocs).toHaveLength(2);
    expect(blocs[1]!.text).toMatch(/resubscribe_number/);
    const refus = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('get_conversation', { conversation_id: 'cv-jamais-vue' }) });
    expect(refus.json<{ result: { content: Array<{ text: string }> } }>().result.content.at(-1)!.text).toMatch(/resubscribe_number/);
    await server.close();
  });

  it('🔴 un rappel qui LÈVE en se formant (une date illisible) n’empêche pas l’outil non plus (jaune 7 de A)', async () => {
    const illisible = { ...suspendu, liberationLe: new Date(Number.NaN) };
    const { server } = app(avecAbonnement(async () => illisible as typeof suspendu));
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('list_conversations') });
    expect(res.json<{ result: { content: unknown[]; isError: boolean } }>().result).toMatchObject({ isError: false });
    expect(res.json<{ result: { content: unknown[] } }>().result.content).toHaveLength(1);
    await server.close();
  });

  it('actif ou sans abonnement : aucun rappel ; une lecture qui échoue n’empêche pas l’outil', async () => {
    for (const lire of [async () => null, async () => { throw new Error('pooler injoignable'); }]) {
      const { server } = app(avecAbonnement(lire as () => Promise<null>));
      const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('list_conversations') });
      expect(res.json<{ result: { content: unknown[]; isError: boolean } }>().result).toMatchObject({ isError: false });
      expect(res.json<{ result: { content: unknown[] } }>().result.content).toHaveLength(1);
      await server.close();
    }
  });
});

describe('serveur MCP : autorisation', () => {
  it('sans clé -> 401 ; clé inconnue -> 401', async () => {
    const { server } = app();
    expect((await server.inject({ method: 'POST', url: '/mcp', payload: rpc('tools/list') })).statusCode).toBe(401);
    expect((await server.inject({ method: 'POST', url: '/mcp', ...auth(cleApiDeTest('inconnue')), payload: rpc('tools/list') })).statusCode).toBe(401);
    await server.close();
  });

  it('🔴 une clé LECTURE SEULE ne voit aucun outil d’écriture', async () => {
    // Ne pas les lister n'est pas cosmétique : un agent qui voit un outil l'essaie, échoue, et recommence.
    const { server } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: rpc('tools/list') });
    const noms = res.json<{ result: { tools: Array<{ name: string }> } }>().result.tools.map((t) => t.name);
    expect(noms).toContain('list_conversations');
    expect(noms).not.toContain('reply_in_open_window');
    expect(noms).not.toContain('tag_conversation');
    expect(noms).not.toContain('assign_conversation');
    await server.close();
  });

  it('🔴 appeler un outil d’écriture avec une clé de lecture est REFUSÉ, sans dire pourquoi', async () => {
    const { server, traces } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: appeler('reply_in_open_window', { conversation_id: 'cv1', text: 'coucou' }) });
    const b = res.json<{ error?: { message: string } }>();
    expect(b.error?.message).toMatch(/inconnu ou non autorisé/);
    // Le message est le MÊME que pour un outil qui n'existe pas : sinon on renseigne le porteur de la clé
    // sur des capacités qu'on lui refuse.
    const fantome = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: appeler('outil_qui_n_existe_pas') });
    expect(fantome.json<{ error?: { message: string } }>().error?.message).toMatch(/inconnu ou non autorisé/);
    // Et surtout : rien n'a été envoyé.
    expect(traces.envois).toHaveLength(0);
    await server.close();
  });

  it('🔴 le tenant vient de la CLÉ : une autre clé ne voit pas les conversations de t1', async () => {
    const { server, traces } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_AUTRE_ESPACE), payload: appeler('list_conversations') });
    expect(JSON.parse(contenu(res).texte)).toEqual({ conversations: [] });
    expect(traces.listes).toEqual(['t2']); // c'est bien t2 qui est parti au store, pas t1
    await server.close();
  });

  it('🔴 get_conversation rend les actions d’agent IA de CETTE conversation, lues sur l’espace de la clé', async () => {
    const lues: string[] = [];
    const { server } = app({
      agentIa: {
        ...mcpAgentInerte.agentIa,
        actions: {
          listerDeLaConversation: async (tenant, conversationId, limite) => {
            lues.push(`${tenant}:${conversationId}:${limite}`);
            return [{ actionId: 'tool-1', nom: 'Résiliation', at: '2026-10-13T10:00:00.000Z', champs: { contrat: '12345' } }];
          },
        },
      },
    });
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('get_conversation', { conversation_id: 'cv1' }) });
    expect(JSON.parse(contenu(res).texte).agent_actions).toEqual([
      { action_id: 'tool-1', name: 'Résiliation', at: '2026-10-13T10:00:00.000Z', fields: { contrat: '12345' } },
    ]);
    expect(lues).toEqual(['t1:cv1:10']);
    await server.close();
  });

  it('🔴 get_message_stats : une clé de LECTURE le voit et l’appelle, et il rend la période et ses séries', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: appeler('get_message_stats', { maille: 'semaine' }) });
    const r = contenu(res);
    expect(r.isError, r.texte).toBeFalsy();
    const corps = JSON.parse(r.texte);
    expect(corps.periode).toMatchObject({ maille: 'semaine', fuseau: 'Europe/Paris' });
    expect(corps.modeles.totaux).toEqual({ envoyes: 0, livres: 0, lus: 0, echecs: 0, sans_accuse: 0 });
    await server.close();
  });

  it('🔴 filière application : get_conversation dit la fenêtre et ce qu’elle change, et la réponse part par le service ou par la porte', async () => {
    // Sur l'application, répondre reste toujours possible (spec du 2026-10-22) ; hors des 24 heures, la réponse d'une
    // machine est écrite en premier, par la porte (plan 2026-10-23, tâche 3).
    for (const windowOpen of [true, false]) {
      const envoisApplication: string[] = [];
      const porte = porteEnMemoire({ optIn: 'opted_in' });
      const { server, traces } = app({
        inbox: { getConversationContext: async () => ({ waId: '33600000001', lastInboundAt: '2026-09-01T09:00:00.000Z', windowOpen }) },
        application: {
          filiere: async () => 'application',
          envoyer: async (_t, waId, texte) => { envoisApplication.push(`${waId}:${texte}`); return { ok: true, messageId: 'app:c1:WA1' }; },
        },
        ecrirePremier: porte.ecrirePremier,
      });
      const lu = JSON.parse(contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('get_conversation', { conversation_id: 'cv1' }) })).texte);
      expect(lu.window_open).toBe(windowOpen);
      expect(lu.note).toMatch(/outside it, it is queued, .* never writes first to someone who did not write to it/);
      const envoi = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('reply_in_open_window', { conversation_id: 'cv1', text: 'Bonjour' }) }));
      expect(envoi.isError, envoi.texte).toBeFalsy();
      expect(envoisApplication).toEqual(windowOpen ? ['33600000001:Bonjour'] : []);
      expect(porte.lignes.map((l) => l.texte)).toEqual(windowOpen ? [] : ['Bonjour']);
      expect(traces.envois).toEqual([]);
      await server.close();
    }
  });

  it('🔴 filière application : un outil sans objet (modèles, campagnes) refuse et propose l’API, sans rien appeler', async () => {
    const appels: string[] = [];
    const { server } = app({
      application: {
        filiere: async () => 'application',
        envoyer: async () => { appels.push('envoyer'); return { ok: false, raison: 'refuse' }; },
      },
    });
    // Ceux qu'une clé d'API atteint ; les autres exigent une personne, et passent par la même garde. Les chiffres des
    // modèles et des échecs de campagne (B10, livraison 7f-1, relecture) en sont aussi.
    for (const nom of ['list_templates', 'get_template_status', 'get_message_status', 'get_campaign_stats', 'get_template_stats', 'get_error_stats', 'list_error_contacts']) {
      const r = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler(nom, {}) }));
      expect(r.isError, nom).toBe(true);
      expect(r.texte, nom).toMatch(/application WhatsApp Business/);
      expect(r.texte, nom).toMatch(/API WhatsApp/);
    }
    expect(appels).toEqual([]);
    await server.close();
  });

  it('🔴 un identifiant de conversation d’un AUTRE espace se refuse comme un inexistant', async () => {
    // IDOR : la garde est le scope tenant du store, et le message ne doit pas confirmer que l'identifiant
    // existe ailleurs. Les deux cas rendent exactement la même phrase.
    const { server } = app();
    const chezLautre = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_AUTRE_ESPACE), payload: appeler('get_conversation', { conversation_id: 'cv1' }) });
    const inexistant = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('get_conversation', { conversation_id: 'cv-jamais-vue' }) });
    expect(contenu(chezLautre)).toEqual(contenu(inexistant));
    expect(contenu(chezLautre).isError).toBe(true);
    await server.close();
  });
});

describe('serveur MCP : protocole', () => {
  it('initialize annonce ses capacités et ÉCHO la version du client quand il la connaît', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: rpc('initialize', { protocolVersion: '2025-03-26' }) });
    const b = res.json<{ result: { protocolVersion: string; capabilities: { tools: unknown }; serverInfo: { name: string } } }>();
    expect(b.result.protocolVersion).toBe('2025-03-26');
    expect(b.result.capabilities.tools).toBeDefined();
    expect(b.result.serverInfo.name).toBe('messagingme-mba');
    // Version inconnue -> on répond la NÔTRE, et c'est au client de décider s'il continue.
    const futur = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: rpc('initialize', { protocolVersion: '3000-01-01' }) });
    expect(futur.json<{ result: { protocolVersion: string } }>().result.protocolVersion).toBe('2025-06-18');
    await server.close();
  });

  it('les instructions valent pour toute offre (lot 6, B2a) : elles n’imposent pas un outil de l’Inbox, et disent le refus hors offre', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: rpc('initialize', { protocolVersion: '2025-03-26' }) });
    const instructions = res.json<{ result: { instructions: string } }>().result.instructions;
    // En Base, list_conversations refuse : « commence par » enverrait chaque session vers un refus. Les instructions
    // sont en anglais depuis le 2026-10-14 (répertoire de Claude) : la même garde, dans les deux tournures.
    expect(instructions).not.toMatch(/(start|begin) with list_conversations|list_conversations is the starting point/i);
    expect(instructions).toMatch(/plan does not include .* refuses with the plan link/);
    // Le plugin et tout client qui reprend une mise en service (lot 10) partent de là.
    expect(instructions).toMatch(/get_setup_state is the starting point/);
    // L'attente d'un message, dite à la connexion : sans elle, une IA guette en relisant la liste en boucle (plan 2026-12-27).
    expect(instructions).toMatch(/wait_for_messages waits for the next incoming message/);
    await server.close();
  });

  it('une NOTIFICATION (sans id) ne reçoit pas de corps : 202', async () => {
    // `notifications/initialized` est envoyée par tout client MCP juste après l'initialisation. Répondre
    // un corps JSON-RPC à une notification est une faute de protocole, et certains clients s'en plaignent.
    const { server } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: { jsonrpc: '2.0', method: 'notifications/initialized' } });
    expect(res.statusCode).toBe(202);
    expect(res.body).toBe('');
    await server.close();
  });

  it('méthode inconnue -> erreur JSON-RPC -32601, corps JSON cassé -> -32700, GET -> 405', async () => {
    const { server } = app();
    const inconnue = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: rpc('resources/list') });
    expect(inconnue.json<{ error: { code: number } }>().error.code).toBe(-32601);
    const casse = await server.inject({ method: 'POST', url: '/mcp', headers: { 'content-type': 'application/json', authorization: `Bearer ${CLE_TOUT}` }, payload: '"pas un objet"' });
    expect(casse.json<{ error: { code: number } }>().error.code).toBe(-32700);
    expect((await server.inject({ method: 'GET', url: '/mcp', ...auth(CLE_TOUT) })).statusCode).toBe(405);
    await server.close();
  });

  it('🔴 un LOT de messages est REFUSÉ, et aucun de ses appels n’est exécuté', async () => {
    // 🔴 C'est une garde de SÉCURITÉ avant d'être une conformité, et elle a été trouvée en revue. Le
    // plafond de débit se compte UNE FOIS PAR REQUÊTE HTTP, dans le preHandler de la clé. Un lot accepté
    // aurait donc laissé passer, pour une seule unité de quota, autant d'appels `reply_in_open_window` que
    // le corps de 1 Mo peut en contenir : des milliers d'envois Meta réels dans un seul POST. C'est le
    // mégaphone que ce lot dit avoir fermé en n'exposant pas `send_template`, rouvert par le volume.
    // Le protocole va dans le même sens : le lot a été retiré de MCP en 2025-06-18.
    const { server, traces } = app();
    const res = await server.inject({
      method: 'POST', url: '/mcp', ...auth(CLE_TOUT),
      payload: [
        appeler('reply_in_open_window', { conversation_id: 'cv1', text: 'un' }),
        appeler('reply_in_open_window', { conversation_id: 'cv1', text: 'deux' }),
      ],
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ error: { code: number; message: string } }>().error.code).toBe(-32600);
    expect(res.json<{ error: { message: string } }>().error.message).toMatch(/un seul message/);
    // Et surtout : RIEN n'est parti. C'est le seul sens qui compte ici.
    expect(traces.envois).toHaveLength(0);
    await server.close();
  });

  it('un lot VIDE est refusé de la même façon, sans traitement particulier', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: [] });
    expect(res.json<{ error: { code: number } }>().error.code).toBe(-32600);
    await server.close();
  });
});

describe('serveur MCP : les outils', () => {
  it('list_conversations rend les fils de l’espace de la clé', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('list_conversations', { limit: 10 }) });
    const { conversations } = JSON.parse(contenu(res).texte) as { conversations: Array<{ conversation_id: string; phone: string }> };
    expect(conversations).toHaveLength(1);
    expect(conversations[0]).toMatchObject({ conversation_id: 'cv1', phone: '33600000001' });
    await server.close();
  });

  /**
   * 🔴 `list_members` N'AVAIT AUCUNE BORNE, ET C'ÉTAIT LE SEUL (trouvé le 2026-09-14, absent de l'audit).
   * Ses trois voisins bornent leur `limit` entre 1 et 100 ou 200 ; celui-ci ne prenait aucun paramètre et
   * rendait l'équipe ENTIÈRE. Sur nos espaces d'aujourd'hui, c'est trois lignes ; sur un client à
   * plusieurs centaines de comptes, c'est une réponse que personne n'a dimensionnée, servie à chaque appel
   * et payée en jetons par le modèle qui la lit.
   */
  it('🔴 list_members est BORNÉ, et il dit quand il tronque', async () => {
    const { server } = app({ membres: Array.from({ length: 30 }, (_, i) => ({ id: `u${i}`, name: `M${i}`, email: `m${i}@test.fr`, role: 'agent' })) });
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('list_members', { limit: 5 }) });
    const corps = JSON.parse(contenu(res).texte) as { members: unknown[]; tronque: boolean };
    expect(corps.members).toHaveLength(5);
    // ⚠️ SANS `tronque`, un modèle qui reçoit exactement `limit` membres conclut qu'il les a tous.
    expect(corps.tronque).toBe(true);
    await server.close();
  });

  it('⚠️ une demande démesurée est RAMENÉE à la borne, pas refusée', async () => {
    // Même convention que ses voisins : on borne en silence plutôt que de renvoyer une erreur à un modèle,
    // qui n'a aucun moyen de deviner le plafond et rejouerait le même appel.
    const { server } = app({ membres: Array.from({ length: 500 }, (_, i) => ({ id: `u${i}`, name: `M${i}`, email: `m${i}@test.fr`, role: 'agent' })) });
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('list_members', { limit: 100000 }) });
    expect((JSON.parse(contenu(res).texte) as { members: unknown[] }).members).toHaveLength(200);
    await server.close();
  });

  it('🔴 reply_in_open_window envoie VRAIMENT, et par le chemin partagé avec la console', async () => {
    const { server, traces } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('reply_in_open_window', { conversation_id: 'cv1', text: 'je vous rappelle demain' }) });
    expect(contenu(res).isError).toBe(false);
    expect(JSON.parse(contenu(res).texte)).toMatchObject({ message_id: 'wamid-1' });
    expect(traces.envois).toEqual([{ tenant: 't1', to: '33600000001', texte: 'je vous rappelle demain' }]);
    await server.close();
  });

  it('les deux outils rendent un envoi accepté mais non journalisé comme résultat, sans second envoi', async () => {
    const journalErreur = vi.spyOn(console, 'error').mockImplementation(() => {});
    let ecritures = 0;
    let envoisMeta = 0;
    const { server, traces } = app({
      inbox: { recordOutbound: async () => { ecritures += 1; throw new Error('base indisponible'); } },
      envoyerMessage: async () => { envoisMeta += 1; return 'wamid.meta'; },
    });
    try {
      const appels = [
        appeler('reply_in_open_window', { conversation_id: 'cv1', text: 'Bonjour' }),
        appeler('send_message', { conversation_id: 'cv1', message: { type: 'text', text: { body: 'Bonjour' } } }),
      ];
      for (const payload of appels) {
        const res = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload }));
        expect(res.isError).toBe(false);
        expect(JSON.parse(res.texte)).toMatchObject({ journal: 'unrecorded', warning: expect.stringMatching(/Do not send it again/) });
      }
      expect(traces.envois).toHaveLength(1);
      expect(envoisMeta).toBe(1);
      expect(ecritures).toBe(4);
    } finally {
      await server.close();
      journalErreur.mockRestore();
    }
  });

  it('🔴 la réponse est journalisée « mcp », JAMAIS « scenario » ni « humain »', async () => {
    // 🔴 Le bug trouvé en revue, et sa non-régression. L'origine était DÉDUITE de l'expéditeur, et comme un
    // agent tiers n'en a pas, chaque réponse MCP partait marquée « scenario ». Le tableau « qui a écrit les
    // messages de service » aurait compté tout le trafic d'agent tiers comme du scripté, et rien ne
    // l'aurait signalé : la valeur étant écrite explicitement, le repli « indéterminée » ne pouvait pas se
    // déclencher. Les deux champs répondent à deux questions : qui SIGNE (personne), et qui a ÉCRIT (mcp).
    const { server, traces } = app();
    await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('reply_in_open_window', { conversation_id: 'cv1', text: 'bonjour' }) });
    expect(traces.journal).toHaveLength(1);
    expect(traces.journal[0]!.origine).toBe('mcp');
    expect(traces.journal[0]!.origine).not.toBe('scenario');
    expect(traces.journal[0]!.auteur ?? null).toBeNull(); // aucun opérateur ne signe ce message
    await server.close();
  });

  it('🔴 hors de la fenêtre de 24 h, l’envoi est REFUSÉ, et le refus est un RÉSULTAT pas une panne', async () => {
    // C'est la garde qui compte le plus de tout ce lot : elle est portée par `repondreDansLaFenetre`,
    // partagé avec la route de console. Un outil MCP qui aurait sa propre copie pourrait la perdre.
    const { server, traces } = app({
      inbox: {
        getConversationContext: async () => ({ waId: '33600000001', lastInboundAt: null, windowOpen: false }),
      },
    });
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('reply_in_open_window', { conversation_id: 'cv1', text: 'coucou' }) });
    expect(res.statusCode).toBe(200);
    const c = contenu(res);
    expect(c.isError).toBe(true); // un refus métier, lisible par l'agent
    expect(c.texte).toMatch(/fenêtre de 24 h fermée/);
    expect(traces.envois).toHaveLength(0); // et RIEN n'est parti
    await server.close();
  });

  /**
   * 🔴 LE CAS QUI MANQUAIT À CE CHEMIN (lot 3 du plan 2026-09-14). L'opt-out du MCP n'était gardé que par un
   * test qui relisait le source de `src/inbox/repondre.ts` à la recherche du motif : il prouvait qu'une
   * chaîne de caractères existait, jamais qu'un contact désabonné restait tranquille. Or c'est LE chemin où
   * une machine parle en notre nom, et la garde y vise `origine === 'mcp'` précisément pour ça.
   *
   * ⚠️ La fenêtre de 24 h est OUVERTE dans ce cas : sans quoi le refus viendrait d'elle, et ce test passerait
   * même si la garde d'opt-out avait disparu.
   */
  it('🔴 un contact DÉSABONNÉ ne reçoit rien du MCP, et le refus a son propre motif', async () => {
    const { server, traces } = app({ estDesabonne: toujoursDesabonne });
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('reply_in_open_window', { conversation_id: 'cv1', text: 'coucou' }) });
    expect(res.statusCode).toBe(200);
    const c = contenu(res);
    expect(c.isError).toBe(true);
    expect(c.texte, 'l’agent doit lire la VRAIE raison').toMatch(/ne plus recevoir/i);
    expect(c.texte, 'le refus ne doit PAS se déguiser en fenêtre fermée : l’agent réessaierait plus tard').not.toMatch(/fenêtre/i);
    expect(traces.envois, 'un message est parti à un contact qui a dit STOP').toHaveLength(0);
    await server.close();
  });

  /**
   * 🔴 LE NUMÉRO DÉLIÉ EST UN REFUS, PAS UNE PANNE (relecture du 2026-09-25). `NumeroDelieError` n'étant pas un
   * `RefusOutil`, le serveur la rendait en `-32603` « échec interne de l’outil » et la journalisait comme une
   * panne : l'agent tiers ne lisait pas la raison, et réessayait sur le plafond de l'espace.
   */
  it('🔴 numéro délié : un RÉSULTAT `isError` avec la phrase, jamais une erreur JSON-RPC, et rien n’est journalisé comme parti', async () => {
    const { server, traces } = app({ sendReply: async (_t, pn) => { throw new NumeroDelieError(pn); } });
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('reply_in_open_window', { conversation_id: 'cv1', text: 'coucou' }) });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ error?: unknown }>().error, 'le refus ne doit pas sortir en erreur de protocole').toBeUndefined();
    const c = contenu(res);
    expect(c.isError).toBe(true);
    expect(c.texte).toBe(MESSAGE_NUMERO_DELIE);
    expect(traces.journal).toEqual([]);
    await server.close();
  });

  /**
   * 🔴 UN FILTRE REFUSÉ PAR LE MAGASIN EST UN REFUS, PAS UNE PANNE (segments Shopify enrichis, lot 6a). Le critère de
   * collection se juge en base, à la lecture des contacts (`FiltreContactInvalide`, 400 sur les routes) : sans cette
   * traduction, l'outil rendrait « échec interne » et l'agent ne lirait jamais qu'il faut d'abord lire les collections.
   */
  it('🔴 un critère de collection refusé à la lecture des contacts : un RÉSULTAT `isError` avec la phrase du refus', async () => {
    const phrase = 'filtre « a acheté dans la collection » : les collections de la boutique n’ont pas encore été lues.';
    const refuser = async (): Promise<never> => { throw new FiltreContactInvalide(phrase); };
    const { server } = app({
      contacts: {
        suiviSegments: async () => ({ boutique: { plateforme: 'shopify' as const, devise: 'EUR', commandesDepuis: new Date('2026-11-03T10:00:00Z'), coupeeLe: null } }),
        count: refuser, query: refuser,
      },
    });
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('find_contacts', { collections: { ids: ['4401'] } }) });
    expect(res.json<{ error?: unknown }>().error, 'le refus ne doit pas sortir en erreur de protocole').toBeUndefined();
    expect(contenu(res)).toEqual({ isError: true, texte: phrase });
    await server.close();
  });

  it('🔴 numéro suspendu (lot 4) : un RÉSULTAT `isError` avec la phrase de la suspension', async () => {
    const { server } = app({ sendReply: async (_t, pn) => { throw new NumeroSuspenduError(pn); } });
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('reply_in_open_window', { conversation_id: 'cv1', text: 'coucou' }) });
    const c = contenu(res);
    expect(c.isError).toBe(true);
    expect(c.texte).toBe(MESSAGE_NUMERO_SUSPENDU);
    await server.close();
  });

  it('un texte vide est refusé avant tout appel Meta', async () => {
    const { server, traces } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('reply_in_open_window', { conversation_id: 'cv1', text: '   ' }) });
    expect(contenu(res).isError).toBe(true);
    expect(traces.envois).toHaveLength(0);
    await server.close();
  });

  it('get_messages garde les plus RÉCENTS et signale la troncature', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('get_messages', { conversation_id: 'cv1', limit: 1 }) });
    const b = JSON.parse(contenu(res).texte) as { messages: Array<{ body: string }>; tronque: boolean };
    expect(b.messages).toHaveLength(1);
    expect(b.messages[0]!.body).toBe('bonjour à vous'); // le dernier, pas le premier
    expect(b.tronque).toBe(true);
    await server.close();
  });

  /**
   * 🔴 get_messages LIT LA FIN DU FIL (lot 1 du plan 2026-10-03-mcp-remise-d-aplomb). Il lisait les 500 PREMIERS
   * messages et en gardait la fin : sur un fil plus long, l'assistant résumait le passé en croyant lire le présent.
   * Décision de Julien : les 50 plus récents, « c'est déjà bien assez ». Le faux store fait ce que fait le vrai
   * (`getDerniersMessages`, tenu en intégration) : les `n` derniers d'un fil, dans l'ordre chronologique.
   */
  describe('🔴 get_messages : les plus récents, 50 au plus', () => {
    /** Un fil de `n` messages, de « message 1 » (le plus ancien) à « message n ». */
    function monterFil(n: number) {
      const fil = Array.from({ length: n }, (_, i) => ({
        id: `0000000${i + 1}`.slice(-8) + '-0000-4000-8000-000000000000', direction: 'in' as const, type: 'text', body: `message ${i + 1}`,
        buttonPayload: null, createdAt: new Date(Date.UTC(2026, 8, 1, 9, 0, i)).toISOString(),
        curseur: new Date(Date.UTC(2026, 8, 1, 9, 0, i)).toISOString().replace('Z', '000Z'),
      }));
      const demandes: number[] = [];
      const avants: Array<{ at: string; id: string } | undefined> = [];
      const { server } = app({
        inbox: {
          // Le faux fait ce que fait le vrai (`getDerniersMessages`) : les `k` derniers AVANT le point donné.
          getDerniersMessages: async (_id, k, avant) => {
            demandes.push(k);
            avants.push(avant);
            const jusqua = avant ? fil.findIndex((m) => m.id === avant.id) : fil.length;
            return fil.slice(0, jusqua).slice(-k);
          },
        },
      });
      const lire = async (args: Record<string, unknown>, cle = CLE_TOUT) => {
        const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(cle), payload: appeler('get_messages', { conversation_id: 'cv1', ...args }) });
        return contenu(res);
      };
      return { server, demandes, avants, lire };
    }
    const corps = (texte: string) => JSON.parse(texte) as { messages: Array<{ body: string }>; tronque: boolean; before: string | null };

    it('🔴 before remonte le fil d’une page, sans doublon ni trou ; la dernière page rend before à null (lot 13)', async () => {
      const { server, avants, lire } = monterFil(120);
      const p1 = corps((await lire({})).texte);
      expect(p1.before).not.toBeNull();
      const p2 = corps((await lire({ before: p1.before })).texte);
      expect(p2.messages.map((m) => m.body)).toEqual(Array.from({ length: 50 }, (_, i) => `message ${21 + i}`));
      expect(avants[1]).toMatchObject({ id: '00000071-0000-4000-8000-000000000000' });
      const p3 = corps((await lire({ before: p2.before })).texte);
      expect(p3.messages.map((m) => m.body)).toEqual(Array.from({ length: 20 }, (_, i) => `message ${1 + i}`));
      expect([p3.tronque, p3.before]).toEqual([false, null]);
      await server.close();
    });

    it('un before illisible est refusé, sans rien lire', async () => {
      const { server, demandes, lire } = monterFil(10);
      expect((await lire({ before: 'bricole' })).isError).toBe(true);
      expect(demandes).toEqual([]);
      await server.close();
    });

    it('sans limite : demande 51 au store, rend les 50 DERNIERS du plus ancien au plus récent, et dit qu’il tronque', async () => {
      const { server, demandes, lire } = monterFil(120);
      const b = corps((await lire({})).texte);
      expect(demandes).toEqual([51]);
      expect(b.messages.map((m) => m.body)).toEqual(Array.from({ length: 50 }, (_, i) => `message ${71 + i}`));
      expect(b.tronque).toBe(true);
      await server.close();
    });

    it('une limite démesurée est RAMENÉE à 50, pas refusée', async () => {
      const { server, demandes, lire } = monterFil(300);
      const b = corps((await lire({ limit: 200 })).texte);
      expect(demandes).toEqual([51]);
      expect(b.messages).toHaveLength(50);
      expect(b.messages[49]!.body).toBe('message 300');
      await server.close();
    });

    it('🔴 tronque est juste dans les DEUX sens : 50 messages pile, faux ; 51, vrai', async () => {
      const pile = monterFil(50);
      const b50 = corps((await pile.lire({})).texte);
      expect(b50.messages).toHaveLength(50);
      expect(b50.tronque, 'le fil entier est rendu : rien ne manque').toBe(false);
      await pile.server.close();
      const unDePlus = monterFil(51);
      const b51 = corps((await unDePlus.lire({})).texte);
      expect(b51.messages[0]!.body).toBe('message 2');
      expect(b51.tronque, 'le premier message n’est pas rendu').toBe(true);
      await unDePlus.server.close();
    });

    it('🔴 la conversation d’un AUTRE espace est refusée, et RIEN n’est lu', async () => {
      const { server, demandes, lire } = monterFil(10);
      const c = await lire({}, CLE_AUTRE_ESPACE);
      expect(c.isError).toBe(true);
      expect(c.texte).toBe('conversation inconnue dans cet espace');
      expect(demandes, 'la garde d’espace passe AVANT toute lecture').toEqual([]);
      await server.close();
    });
  });

  it('tag_conversation rend ce qui a RÉELLEMENT changé', async () => {
    const { server, traces } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('tag_conversation', { conversation_id: 'cv1', tags: ['chaud', 'vip'] }) });
    // « vip » n'était pas nouveau : un agent qui repose un tag doit pouvoir s'en rendre compte, sinon il
    // boucle en croyant échouer.
    expect(JSON.parse(contenu(res).texte)).toMatchObject({ tags_ajoutes: ['chaud'], deja_presents: ['vip'] });
    // Sur le contact de la conversation, dans l'espace de la clé.
    expect(traces.poses).toEqual([{ tenant: 't1', waId: '33600000001', tags: ['chaud', 'vip'] }]);
    await server.close();
  });

  /**
   * 🔴 LA POSE DE L'OUTIL EST CELLE DE TOUTES LES PORTES (plan du 2026-10-04) : la même coupe à 64 caractères que la
   * fiche, le scénario et l'agent, et la déclaration dans le référentiel de l'espace. Mais SANS publier : un agent qui
   * boucle sur 500 fils déclencherait 500 automations, et la description de l'outil promet qu'il n'envoie rien.
   */
  it('🔴 tag_conversation coupe à 64 caractères et déclare dans le référentiel, sans RIEN publier', async () => {
    const { server, traces } = app();
    const long = 'x'.repeat(LONGUEUR_MAX_ETIQUETTE);
    // Deux saisies qui ne diffèrent qu'au-delà de la borne, et des espaces autour : UNE étiquette.
    const res = await server.inject({
      method: 'POST', url: '/mcp', ...auth(CLE_TOUT),
      payload: appeler('tag_conversation', { conversation_id: 'cv1', tags: [`  ${long}yz  `, `${long}w`, 'nouveau'] }),
    });
    expect(contenu(res).isError).toBe(false);
    expect(JSON.parse(contenu(res).texte)).toMatchObject({ tags_ajoutes: [long, 'nouveau'], deja_presents: [] });
    expect(traces.poses).toEqual([{ tenant: 't1', waId: '33600000001', tags: [long, 'nouveau'] }]);
    expect(traces.declarees).toEqual([`t1:${long}`, 't1:nouveau']);
    expect(traces.publiees, 'un tag posé par un assistant ne réveille aucune automation').toEqual([]);
    await server.close();
  });

  it('la borne de 64 caractères est ANNONCÉE dans le schéma de tag_conversation (un modèle ne respecte que ce qu’on lui dit)', () => {
    const outil = OUTILS.find((o) => o.nom === 'tag_conversation');
    expect(outil?.entree.properties.tags?.items).toMatchObject({ type: 'string', minLength: 1, maxLength: 64 });
    expect(LONGUEUR_MAX_ETIQUETTE).toBe(64);
  });

  it('assign_conversation : null LIBÈRE, une valeur bancale est refusée', async () => {
    const vus: Array<string | null> = [];
    const { server } = app({ inbox: { setAssignee: async (_t, _id, a) => { vus.push(a); return true; } } });
    await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('assign_conversation', { conversation_id: 'cv1', member_id: 'u1' }) });
    await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('assign_conversation', { conversation_id: 'cv1', member_id: null }) });
    expect(vus).toEqual(['u1', null]);
    // Une valeur bancale ne doit PAS se traduire par une libération silencieuse, qui rouvrirait le fil à tous.
    const bancal = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('assign_conversation', { conversation_id: 'cv1', member_id: 42 }) });
    expect(contenu(bancal).isError).toBe(true);
    expect(vus).toHaveLength(2);
    // Un member_id OUBLIÉ non plus : seul un null écrit libère.
    const oublie = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('assign_conversation', { conversation_id: 'cv1' }) });
    expect(contenu(oublie).isError).toBe(true);
    expect(vus).toHaveLength(2);
    await server.close();
  });
});

/**
 * 🔴 UNE CLÉ D'ARGUMENT QUE LE SCHÉMA N'ANNONCE PAS EST REFUSÉE, JAMAIS IGNORÉE (2026-11-04). Ignorée, elle élargit ce
 * que l'outil touche : sur une API remise à une image plus ancienne, un client qui garde la liste neuve enverrait
 * `countries` à `tag_contacts`, et toute la cible restante serait étiquetée.
 */
describe('🔴 serveur MCP : une clé d’argument inconnue est refusée avant l’outil', () => {
  it('le refus nomme la clé et ce que l’outil accepte, et RIEN n’est posé', async () => {
    const { server, traces } = app();
    const res = await server.inject({
      method: 'POST', url: '/mcp', ...auth(CLE_TOUT),
      payload: appeler('tag_conversation', { conversation_id: 'cv1', tags: ['chaud'], countries: ['FR'] }),
    });
    const { texte, isError } = contenu(res);
    expect(isError).toBe(true);
    expect(texte).toMatch(/^paramètre inconnu : countries \(tag_conversation accepte conversation_id, tags\) ; rien n’a été fait/);
    expect(traces.poses).toEqual([]);
    await server.close();
  });

  it('une clé héritée d’Object (toString, constructor) n’est pas une clé annoncée', async () => {
    const { server, traces } = app();
    for (const cle of ['toString', 'constructor']) {
      const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('list_conversations', { [cle]: 'x' }) });
      expect(contenu(res).isError, cle).toBe(true);
      expect(contenu(res).texte, cle).toMatch(new RegExp(`^paramètre inconnu : ${cle} \\(list_conversations accepte `));
    }
    expect(traces.listes, 'aucune lecture : le refus précède l’outil').toEqual([]);
    // Ni du côté des phrases propres d'un outil : `constructor` n'en est pas une.
    const maj = OUTILS.find((o) => o.nom === 'update_webhook_endpoint')!;
    expect(refusDesClesInconnues(maj, maj.entree, { adresse_id: 'a', constructor: 1 })).toMatch(/^paramètre inconnu : constructor /);
    await server.close();
  });

  it('un outil sans paramètre le dit', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('list_widgets', { status: 'active' }) });
    expect(contenu(res)).toMatchObject({ isError: true, texte: expect.stringMatching(/^paramètre inconnu : status \(list_widgets n’accepte aucun paramètre\)/) });
    await server.close();
  });

  it('tools/list annonce le refus : additionalProperties false sur CHAQUE outil', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: rpc('tools/list') });
    const outils = res.json<{ result: { tools: Array<{ name: string; inputSchema: { additionalProperties?: unknown } }> } }>().result.tools;
    expect(outils.length).toBeGreaterThan(0);
    for (const t of outils) expect(t.inputSchema.additionalProperties, t.name).toBe(false);
    await server.close();
  });
});

describe('serveur MCP : cohérence du catalogue', () => {
  it('🔴 les campagnes : lire, préparer sans rien envoyer, lancer sur le clic d’un admin ; rien d’autre, et le seul envoi direct vise UNE personne', () => {
    // Décision du lot MCP, et pas un oubli : ouvrir l'envoi de MASSE à un modèle, c'est lui donner un mégaphone facturé
    // sur un numéro dont Meta note la qualité. Les modèles sont entrés par une décision de Julien (spec du lot 13,
    // 2026-10-08) : les créer, suivre leur validation, les lister, et en envoyer un à UN contact, réservé à une personne
    // connectée. Ce test est là pour que chaque ajout soit une décision explicite (il faudra le modifier) et non un
    // glissement.
    // Exceptions décidées par Julien : LIRE les chiffres des campagnes (2026-10-13) ; PRÉPARER une campagne sans rien
    // envoyer, puis la LANCER avec le code de son récapitulatif, au nom d'une personne (2026-10-20, spec
    // docs/superpowers/specs/2026-10-20-campagnes-depuis-claude-design.md) ; CORRIGER et SUPPRIMER un modèle, au nom d'une
    // personne (grill du 2026-10-22, plan docs/superpowers/plans/2026-10-22-mcp-marche-arriere.md) : rien n'en part chez un
    // contact ; FREINER une campagne (pause, déprogrammation) et en PRÉPARER la reprise (même grill) : `control_campaign`
    // n'envoie rien, la reprise part par `launch_campaign`, avec un code. Depuis B8 (lot 1 du CSM virtuel, 2026-11-26), le
    // code a disparu : le lancement et la reprise partent sur le clic d'un admin dans la console, et `launch_campaign` prend
    // l'identifiant de ce oui.
    const lecture = OUTILS.find((o) => o.nom === 'get_campaign_stats')!;
    expect(lecture.annotations.readOnlyHint).toBe(true);
    expect(lecture.scope).toBe('mcp:read');
    const prepare = OUTILS.find((o) => o.nom === 'prepare_campaign')!;
    expect(prepare.exigePersonne).toBe(true);
    expect(prepare.annotations.openWorldHint).toBe(false);
    const lance = OUTILS.find((o) => o.nom === 'launch_campaign')!;
    expect(lance.exigePersonne).toBe(true);
    expect(lance.entree.required).toEqual(['campaign_id', 'go_live_id']);
    // La gestion des campagnes (lot 1 du CSM virtuel, B10, livraison 5a, plan 2026-11-26-csm-lot1-i-reste-du-lot.md) : les
    // lister, en lire une, l'archiver, supprimer un brouillon, et préparer le renvoi à un destinataire en échec, qui part
    // sur le clic d'un admin comme tout envoi.
    const campagnes = OUTILS.map((o) => o.nom).filter((n) => /campaign|campagne|broadcast/i.test(n)).sort();
    expect(campagnes).toEqual([
      'archive_campaign', 'control_campaign', 'delete_campaign', 'get_campaign', 'get_campaign_stats', 'launch_campaign',
      'list_campaign_failures', 'list_campaigns', 'prepare_campaign', 'retry_campaign_recipient',
    ]);
    expect(OUTILS.find((o) => o.nom === 'retry_campaign_recipient')!.exigePersonne).toBe(true);
    const freins = OUTILS.find((o) => o.nom === 'control_campaign')!;
    expect(freins.exigePersonne).toBe(true);
    expect(freins.annotations.openWorldHint).toBe(false);
    const noms = OUTILS.map((o) => o.nom);
    // Les modèles WhatsApp. Ceux d'e-mail (B10, livraison 7b, décision du 2026-11-30) ne partent que par le bloc « Envoi de
    // mail » d'un scénario publié, et changer ce qu'il envoie passe au oui : ils ont leurs tests,
    // `tests/mcp-email.test.ts` et `tests/mise-en-ligne-email.test.ts`.
    // L'état des modèles que nomme un scénario (B10, livraison 7e-1) : une lecture, rien n'en part. Les envois par modèle
    // et la facture de Meta (B10, livraison 7f-1) : une lecture aussi.
    expect(noms.filter((n) => /template/i.test(n) && !/email/i.test(n)).sort()).toEqual([
      'create_template', 'delete_template', 'get_scenario_templates', 'get_template_stats', 'get_template_status', 'list_templates',
      'send_template_to_contact', 'set_template_per_recipient_document', 'update_template',
    ]);
    expect(OUTILS.find((o) => o.nom === 'get_template_stats')!.scope).toBe('mcp:read');
    const envoi = OUTILS.find((o) => o.nom === 'send_template_to_contact')!;
    expect(envoi.exigePersonne).toBe(true);
    expect(envoi.entree.properties).not.toHaveProperty('recipients');
  });

  it('🔴 chaque scope d’outil est un scope de clé RÉELLEMENT attribuable', () => {
    // Un outil rattaché à un scope absent d'`API_SCOPES` serait invisible pour toujours : aucune
    // clé ne pourrait le porter, et rien ne le signalerait.
    for (const o of OUTILS) {
      expect(API_SCOPES as readonly string[], `outil « ${o.nom} »`).toContain(o.scope);
    }
  });

  it('les noms d’outils sont uniques et les schémas d’entrée bien formés', () => {
    expect(new Set(OUTILS.map((o) => o.nom)).size).toBe(OUTILS.length);
    for (const o of OUTILS) {
      expect(o.entree.type).toBe('object');
      for (const requis of o.entree.required ?? []) {
        expect(Object.keys(o.entree.properties), `outil « ${o.nom} »`).toContain(requis);
      }
      // Une liste dit ce qu'elle contient : sans `items`, un modèle ne sait pas quoi y mettre.
      for (const [cle, p] of Object.entries(o.entree.properties)) {
        if (p.type === 'array') expect(p.items, `${o.nom}.${cle}`).toBeDefined();
      }
    }
  });

  /**
   * 🔴 LES ANNOTATIONS MCP (spécification 2025-06-18) : c'est sur elles qu'un client décide d'appeler sans demander.
   * Une lecture qui se dirait écriture ferait confirmer chaque lecture ; une écriture qui se dirait lecture
   * s'appellerait sans confirmation. Et une écriture SANS `destructiveHint` est supposée destructrice par le client.
   */
  it('🔴 chaque écriture porte les valeurs DÉCIDÉES dans le plan (destructive, idempotent, monde ouvert)', () => {
    // Recopiées du plan 2026-10-03-mcp-remise-d-aplomb : changer une valeur est une décision, pas un glissement.
    // 🔴 La PREMIÈRE valeur (destructive) vaut `true` pour TOUTE écriture depuis le 2026-10-14 : c'est la règle du
    // répertoire de Claude (« destructiveHint: true for tools that modify or delete data »), décision de Julien
    // (spec 2026-10-14-repertoire-claude-design.md), que le type `AnnotationsMcp` impose. Les deux autres restent
    // celles du plan, outil par outil.
    const ecritures = Object.fromEntries(OUTILS.filter((o) => !o.annotations.readOnlyHint).map((o) => [
      o.nom,
      o.annotations.readOnlyHint ? null : [o.annotations.destructiveHint, o.annotations.idempotentHint, o.annotations.openWorldHint],
    ]));
    expect(ecritures).toEqual({
      reply_in_open_window: [true, false, true],
      // Comme reply_in_open_window : un message part chez une personne, et prend le fil (lot 13, domaine 2).
      send_message: [true, false, true],
      tag_conversation: [true, true, false],
      assign_conversation: [true, true, false],
      // La main du fil (2026-10-22) : rejouer le même geste laisse le même détenteur, et le geste peut retirer le contact
      // de la liste de l'agent de Meta, ou l'y remettre, chez Meta.
      control_conversation: [true, true, true],
      // Le blocage (2026-10-22) : bloquer un bloqué ne change rien ; rien ne part chez un tiers.
      block_contact: [true, true, false],
      create_widget: [true, false, false],
      update_widget: [true, true, false],
      // L'agent IA et le crédit : la table de la spec du lot 8a (2026-10-03-mcp-agent-ia-design.md, section 1).
      create_agent: [true, false, true],
      update_agent: [true, true, false],
      set_agent_tools: [true, true, false],
      // Les réglages de l'agent IA (B10, livraison 3a) : reposer le même état ne change rien, et rien ne sort de l'espace.
      update_agent_tool: [true, true, false],
      // Poser un outil à cible (B10, livraison 7g-3) : un outil de plus à chaque appel, rien ne sort de l'espace.
      add_agent_tool: [true, false, false],
      // Supprimer un agent (B10, livraison 3b) : chaque appel prépare un bouton de plus, rien ne part avant le clic.
      delete_agent: [true, false, false],
      // Les systèmes connectés (B10, livraison 4a) : déclarer en crée un de plus ; modifier et supprimer reposent un état ;
      // l'épreuve appelle pour de vrai le système du client.
      create_connector_system: [true, false, false],
      update_connector_system: [true, false, false],
      delete_connector_system: [true, true, false],
      test_connector_system: [true, true, true],
      // Les appels (B10, livraison 4b) : enregistrer et brancher en créent un de plus ; l'essai appelle pour de vrai.
      create_connector_call: [true, false, false],
      update_connector_call: [true, true, false],
      delete_connector_call: [true, true, false],
      test_connector_call: [true, true, true],
      attach_connector_call: [true, false, false],
      // Les serveurs MCP (B10, livraison 4c) : déclarer en crée un de plus ; l'aperçu et l'import appellent pour de vrai
      // le serveur du tiers, et rejoués, ils rendent le même plan.
      create_mcp_server: [true, false, false],
      delete_mcp_server: [true, true, false],
      preview_mcp_import: [true, true, true],
      import_mcp_tools: [true, true, true],
      update_mcp_tool: [true, true, false],
      set_mcp_tool_proposed: [true, true, false],
      set_ai_disclosure: [true, true, false],
      update_knowledge: [true, true, false],
      // Les limites d'une conversation (2026-10-23) : elles remplacent celles d'avant ; les rejouer ne change rien.
      set_agent_limits: [true, true, false],
      activate_agent: [true, true, false],
      // Monde ouvert depuis le 2026-10-05 (décision de Julien) : un connecteur GET qui intègre y interroge pour de
      // vrai le système du client.
      test_agent: [true, false, true],
      add_knowledge: [true, false, false],
      delete_knowledge: [true, true, false],
      import_site: [true, true, true],
      import_document_text: [true, true, false],
      set_transfer_mode: [true, true, false],
      // Les heures d'ouverture REMPLACENT celles d'avant ; les rejouer ne change rien.
      set_business_hours: [true, true, false],
      // Les actions de l'agent (2026-10-13) : modifier REMPLACE la cible, et sans action_id chaque appel en crée une.
      set_agent_action: [true, false, false],
      delete_agent_action: [true, true, false],
      // Le répondeur (lot 5) : l'équipe, tout de suite, fait taire l'agent de Meta chez Meta pour tous ses contacts ; un
      // robot (CSM, lot 2, B1) prépare un nouveau oui à chaque appel, qui remplace le précédent.
      set_default_responder: [true, false, true],
      buy_credit: [true, false, true],
      // La connexion du numéro (lot 3c) : un lien signé de plus à chaque appel. L'attente aussi depuis le lot 1 de l'aide
      // à la connexion (2026-11-09) : tant que rien n'a bougé, chaque réponse signe un lien neuf.
      start_whatsapp_connection: [true, false, false],
      watch_whatsapp_connection: [true, false, false],
      // L'abonnement du numéro (lot 3c, livraison B) : une session du portail est créée chez Stripe à chaque appel.
      manage_number_subscription: [true, false, true],
      // Lot 4 : une session de Stripe de plus à chaque appel, comme le portail.
      resubscribe_number: [true, false, true],
      // Lot 6, B2b : un choix en base, réversible tant que le Pro court ; rien chez Stripe.
      return_number_at_plan_end: [true, true, false],
      // Lot 12 : une adresse de plus à chaque appel ; l'essai part vers l'application du client.
      create_webhook_endpoint: [true, false, false],
      send_test_event: [true, false, true],
      // Lot 13, domaine 4 : l'envoi repart vers l'application, avec le même identifiant d'événement.
      replay_webhook_delivery: [true, true, true],
      // La marche arrière (2026-10-22) : chaque rotation tire un nouveau secret ; supprimer deux fois ne supprime rien de
      // plus ; rien ne part chez un tiers.
      update_webhook_endpoint: [true, false, false],
      delete_webhook_endpoint: [true, true, false],
      // Lot 13, domaine 3 : un modèle de plus chez Meta à chaque appel, qui y reste.
      create_template: [true, false, true],
      // La marche arrière (2026-10-22) : chaque correction use une des éditions que Meta compte ; supprimer deux fois ne
      // supprime rien de plus ; les deux se font chez Meta.
      update_template: [true, false, true],
      // La marque « un document par destinataire » (lot C du plan du 2026-12-18) : poser deux fois la même ne change rien,
      // rien ne part chez Meta (le modèle n'y est que lu).
      set_template_per_recipient_document: [true, true, false],
      delete_template: [true, true, true],
      // Les scénarios par leur recette (2026-11-02) : un scénario de plus à chaque création ; remplacer par la même recette
      // ne change rien de plus ; rien ne part chez un tiers (la publication n'écrit à personne). Supprimer un scénario fait
      // dans la console prépare un oui de plus à chaque appel (B10, livraison 7g-6), comme `delete_widget` et `delete_agent`.
      create_scenario: [true, false, false],
      update_scenario: [true, true, false],
      // Renommer (lot « parité du lot 1 », point 4) : le même nom une seconde fois ne change rien de plus.
      rename_scenario: [true, true, false],
      delete_scenario: [true, false, false],
      // Au oui depuis B8 (2026-11-26) : chaque appel prépare un bouton de plus, et rien ne part avant le clic d'un admin.
      send_scenario_to_contact: [true, false, false],
      // Le oui de mise en ligne (CSM, B2) : chaque appel prépare une mise en ligne de plus ; rien ne part chez un tiers
      // (rien n'est publié avant le clic d'un admin).
      propose_go_live: [true, false, false],
      // Livraison B, au oui depuis B8 : chaque appel prépare un bouton de plus, et rien ne part avant le clic d'un admin.
      send_template_to_contact: [true, false, false],
      // Les campagnes depuis l'assistant (2026-10-20) : reposer les mêmes étiquettes ne change rien.
      tag_contacts: [true, true, false],
      // Les segments enregistrés (B10, livraison 7g-5) : un segment de plus à chaque création (ou le refus du nom pris) ;
      // renommer, remplacer ou supprimer une seconde fois ne change rien de plus ; rien ne sort de l'espace.
      create_saved_segment: [true, false, false],
      update_saved_segment: [true, true, false],
      delete_saved_segment: [true, true, false],
      // Mes tableaux (lot 7 du CSM, livraison 7.12) : comme les segments enregistrés, rien ne sort de l'espace.
      create_scenario_report: [true, false, false],
      update_scenario_report: [true, true, false],
      delete_scenario_report: [true, true, false],
      // Les publicités (lot 7 du CSM, livraison 7.14) : la pause part chez Meta ; ranger et les brouillons restent dans l'espace.
      pause_ad: [true, true, true],
      set_ad_archived: [true, true, false],
      create_ad_draft: [true, false, false],
      update_ad_draft: [true, true, false],
      delete_ad_draft: [true, true, false],
      // Un brouillon de plus à chaque appel, et rien ne part.
      prepare_campaign: [true, false, false],
      // Le menu Contenu et la création d'un contact (lot 1 du CSM virtuel, B10) : refaire le même geste ne change rien de
      // plus (un numéro connu met sa fiche à jour), rien ne part chez un tiers.
      update_field: [true, true, false],
      delete_field: [true, true, false],
      // Déclarer une étiquette déjà déclarée ne change rien (B10, livraison 7g-1).
      create_tag: [true, true, false],
      rename_tag: [true, true, false],
      delete_tag: [true, true, false],
      create_contact: [true, true, false],
      // La fiche (B10, livraison 7g-4) : le même nom, les mêmes champs vidés, rien de plus ; rien ne part chez un tiers.
      update_contact: [true, true, false],
      // L'import d'un CSV (B10, livraison 1b) : réimporter le même fichier ne change rien de plus (les numéros connus sont
      // mis à jour, les étiquettes réunies), rien ne part chez un tiers.
      import_contacts: [true, true, false],
      // La poussée des désabonnements (B10, livraison 1c) : chaque appel prépare un bouton de plus, rien ne change avant le
      // clic d'un admin ; le clic écrit un réglage de l'espace, et la poussée elle-même part plus tard, par le worker.
      set_optout_push: [true, false, false],
      // Le consentement en masse (B10, livraison 7g-4) : chaque appel prépare un bouton de plus, rien ne change avant le clic
      // d'un admin ; les désabonnements qu'il pose partent plus tard aux outils branchés, par le worker.
      set_contacts_consent: [true, false, false],
      // L'Inbox (B10, livraison 2a) : reposer les mêmes marques ou les mêmes réglages ne change rien ; une transcription
      // déjà faite rend la même sans repayer, mais elle part chez le fournisseur d'IA.
      // `pending: true` peut retirer le contact de la liste de l'agent de Meta, comme `control_conversation`.
      update_conversation: [true, true, true],
      transcribe_message: [true, true, true],
      update_inbox_settings: [true, true, false],
      // L'effacement des messages (B10, livraison 2b) : chaque appel prépare un bouton de plus, rien ne part avant le clic
      // d'un admin, et rien ne sort de l'espace.
      erase_conversation_messages: [true, false, false],
      // Depuis B8 (2026-11-26), le clic d'un admin envoie ; l'outil prend l'identifiant de ce oui et rend toujours le même
      // résultat, une reprise coupée ne renvoie rien ; une reprise repart chez Meta.
      launch_campaign: [true, true, true],
      // Les freins et la reprise (2026-10-22) : rien ne part chez un tiers ; chaque reprise préparée fait un nouveau oui.
      control_campaign: [true, false, false],
      // La gestion des campagnes (B10, livraison 5a) : archiver et supprimer reposent un état, rien ne sort de l'espace ;
      // chaque renvoi préparé fait un nouveau oui, et rien ne part avant le clic.
      archive_campaign: [true, true, false],
      delete_campaign: [true, true, false],
      retry_campaign_recipient: [true, false, false],
      // Les gestes payants de l'offre (B10, livraison 6a) : préparés au oui, comme le renvoi ; rien ne sort avant le clic.
      change_plan_quantity: [true, false, false],
      set_pro_cancellation: [true, false, false],
      start_pro_now: [true, false, false],
      // Le budget mensuel des messages WhatsApp (lot 4 du budget) : régler deux fois le même montant ne change rien ; rien ne part
      // chez un tiers.
      set_message_budget: [true, true, false],
      // Le compte (B10, livraison 6b) : les révocations préparées au oui ; les préférences et le nom, posés tels quels.
      revoke_api_key: [true, false, false],
      revoke_authorized_app: [true, false, false],
      set_email_preferences: [true, true, false],
      rename_workspace: [true, true, false],
      // L'équipe (B10, livraison 6c) : l'invitation et le retrait préparés au oui ; rétrograder et désactiver, directs,
      // retirent un accès.
      invite_member: [true, false, false],
      rename_member: [true, true, false],
      set_member_role: [true, false, true],
      set_member_disabled: [true, false, true],
      remove_member: [true, false, false],
      // Les groupes de l'Inbox (plan du 2026-12-02, lot 2) : créer en fait un de plus à chaque appel ; poser les mêmes
      // membres ou supprimer de nouveau ne change plus rien.
      create_group: [true, false, false],
      update_group: [true, true, false],
      delete_group: [true, true, false],
      // Le numéro (B10, livraison 6d) : délier, relier et déconnecter, préparés au oui ; rien ne change avant le clic.
      set_number_link: [true, false, false],
      disconnect_number: [true, false, false],
      // Les webhooks entrants (B10, livraison 7a) : un webhook de plus à chaque création ; un réglage qui touche un webhook
      // qui envoie, sa suppression et le retrait de son secret préparent un nouveau oui à chaque appel ; un secret neuf à
      // chaque pose ; effacer le dernier contenu deux fois n'efface rien de plus. Rien ne part chez un tiers.
      create_incoming_webhook: [true, false, false],
      update_incoming_webhook: [true, false, false],
      delete_incoming_webhook: [true, false, false],
      set_incoming_webhook_secret: [true, false, false],
      erase_incoming_webhook_payload: [true, true, false],
      // L'e-mail (B10, livraison 7b) : renommer une boîte deux fois ne change rien de plus ; sa suppression, la modification
      // et la suppression d'un modèle qu'un scénario publié envoie préparent un nouveau oui à chaque appel ; un test envoie
      // un e-mail (monde ouvert) ; un modèle de plus à chaque création.
      update_email_account: [true, true, false],
      delete_email_account: [true, false, false],
      test_email_account: [true, false, true],
      create_email_template: [true, false, false],
      update_email_template: [true, false, false],
      delete_email_template: [true, false, false],
      // Les formulaires WhatsApp (B10, livraison 7c) : un brouillon de plus à chaque création ou duplication ; remplacer un
      // brouillon par le même contenu, ou relire la liste chez Meta, ne change rien de plus ; la publication et le retrait
      // préparent un nouveau oui à chaque appel, la suppression d'un brouillon ne se refait pas.
      // Chacune écrit chez Meta (monde ouvert, comme les modèles WhatsApp), sauf la publication, qui ne fait que préparer.
      create_whatsapp_form: [true, false, true],
      update_whatsapp_form: [true, true, true],
      duplicate_whatsapp_form: [true, false, true],
      refresh_whatsapp_forms: [true, true, true],
      publish_whatsapp_form: [true, false, false],
      delete_whatsapp_form: [true, false, true],
      // Les automations (B10, livraison 7d) : une automation de plus à chaque création ; une modification d'une automation
      // allumée prépare un nouveau oui à chaque appel ; une suppression ne se refait pas. Rien ne sort de l'espace.
      create_automation: [true, false, false],
      update_automation: [true, false, false],
      delete_automation: [true, true, false],
      // L'éditeur de scénario (B10, livraison 7e-1) : une copie de plus à chaque appel ; une annulation ne se refait pas.
      duplicate_scenario: [true, false, false],
      cancel_scheduled_publication: [true, true, false],
      // La 7e-2 : un même fichier déposé deux fois rend le premier, et le téléchargement sort de l'espace ; une suppression
      // ne se refait pas ; la suppression d'une bulle prépare un nouveau oui à chaque appel ; le rejeu renvoie à
      // l'application du client ce qui a échoué depuis, à chaque appel.
      add_media: [true, true, true],
      delete_media: [true, true, false],
      delete_widget: [true, false, false],
      replay_failed_deliveries: [true, false, true],
      // La suppression en masse (2026-10-26) : l'aperçu n'efface rien ; l'outil efface lui-même (2026-12-17), et un second
      // appel efface ce que la sélection désigne alors ; la purge retire les contacts de la liste de l'agent de Meta, chez Meta.
      prepare_contacts_deletion: [true, true, false],
      delete_contacts: [true, false, true],
      // Les champs (2026-10-20) : un champ de plus à chaque appel ; poser la même valeur ne change rien.
      create_field: [true, false, false],
      set_contact_field: [true, true, false],
      // Le connecteur Shopify (2026-10-21) : brancher et rebrancher donnent le même état ; la connexion appelle Shopify, et
      // un message branché part chez des clients ; couper ne touche personne hors de l'espace.
      connect_shopify: [true, true, true],
      set_shopify_message: [true, true, true],
      disconnect_shopify: [true, true, false],
      // La reprise de la boutique et le retrait de l'attestation (B10, livraison 7f-2) : refaire le même geste ne change rien.
      resume_shopify_store: [true, true, false],
      withdraw_shopify_consent: [true, true, false],
      // L'import des clients (lot 3) : rejoué, il n'écrit que les suivants, sans doublon ; il lit chez Shopify.
      import_shopify_customers: [true, true, true],
      // Le rattrapage des commandes (segments Shopify, lot 5) : relancé, il relit la même fenêtre et réécrit les mêmes
      // rattachements ; il lit chez Shopify.
      import_shopify_order_history: [true, true, true],
      // La synchronisation des étiquettes (segments Shopify, lot 6b) : rejouée, elle allume ce qui l'est déjà et relit les
      // mêmes étiquettes, une synchronisation à la fois ; elle lit chez Shopify.
      sync_shopify_customer_tags: [true, true, true],
      // L'intégration Klaviyo (lot B2) : brancher et rebrancher donnent le même état et essaient la clé chez Klaviyo ;
      // synchroniser relit les mêmes segments, une synchronisation à la fois ; débrancher ne touche personne hors de l'espace.
      connect_klaviyo: [true, true, true],
      sync_klaviyo_segments: [true, true, true],
      disconnect_klaviyo: [true, true, false],
      // Le RCS (lot 7, livraison 7.6) : chaque connexion essaie la clé chez le fournisseur et pose une adresse de rappel neuve ;
      // la déconnexion, la modification et la suppression rejouées ne changent rien de plus ; un message de plus à chaque création.
      connect_rcs_channel: [true, false, true],
      disconnect_rcs_channel: [true, true, false],
      create_rcs_message: [true, false, false],
      update_rcs_message: [true, true, false],
      delete_rcs_message: [true, true, false],
      // L'intégration WooCommerce (lot 2b) : chaque demande ouvre un lien neuf chez la boutique ; régler et débrancher donnent
      // le même état ; les trois appellent la boutique ou Meta (les messages standard).
      connect_woocommerce: [true, false, true],
      set_woocommerce_automation: [true, true, true],
      disconnect_woocommerce: [true, true, true],
      // HubSpot (lot 7, livraison 7.8) : chaque lien est neuf, signé ici sans appel au connecteur ; régler les fonctions,
      // l'Inbox et la déconnexion appellent le connecteur et donnent le même état rejoués ; la synchro ne touche que la base.
      connect_hubspot: [true, false, false],
      set_hubspot_features: [true, true, true],
      set_hubspot_inbox: [true, true, true],
      set_hubspot_sync: [true, true, false],
      disconnect_hubspot: [true, true, true],
      // Les automations HubSpot (livraison 7.9) : chaque création fait une ligne de plus ; régler et supprimer rejoués ne
      // changent rien de plus ; régler lit la liste des templates chez Meta.
      create_hubspot_line: [true, false, false],
      set_hubspot_line: [true, true, true],
      delete_hubspot_line: [true, true, false],
      // Les champs importés et les listes (livraison 7.10) : la liste des champs posée et l'import rejoués ne changent rien de
      // plus ; tous deux passent par le connecteur HubSpot.
      set_hubspot_fields: [true, true, true],
      import_hubspot_list: [true, true, true],
      // La chaîne WhatsApp (livraison 7.11) : relier essaie chez Channels Me ; chaque lien et chaque préparation sont neufs ;
      // une demande d'activation prévient l'équipe à chaque appel.
      connect_channel: [true, true, true],
      disconnect_channel: [true, true, false],
      create_channel_link: [true, false, false],
      set_channel_link: [true, true, false],
      prepare_channel_post: [true, false, false],
      request_channel_activation: [true, false, false],
      import_woocommerce_order_history: [true, true, true],
      // Offres v2 : une clé de plus à chaque appel, rien chez un tiers ; le Pro ouvre une session chez Stripe à chaque appel.
      create_api_key: [true, false, false],
      subscribe_pro: [true, false, true],
      // La ligne de crédit (plan 2026-11-13) : une session chez Stripe à chaque appel, comme le Pro.
      take_credit_line: [true, false, true],
      // Les prérequis (CSM, B7) : chaque demande fait partir un code de plus chez Meta, sur un quota de 10 par 72 heures ;
      // chaque activation est un essai de code chez Meta, sans relance automatique ; chaque demande au Support part chez
      // l’équipe par e-mail.
      request_number_code: [true, false, true],
      activate_number: [true, false, true],
      contact_support: [true, false, true],
      // L'agent de Meta (lot 7 du CSM, livraison 7.1) : chaque écriture se fait chez Meta (monde ouvert, comme les modèles) ;
      // une entrée ou une compétence de plus à chaque ajout, un essai de plus à chaque tour ; reposer la même fiche, la même
      // entrée ou la même compétence, supprimer de nouveau ou rejouer un import ne change plus rien.
      update_meta_agent_business_info: [true, true, true],
      add_meta_agent_faq: [true, false, true],
      update_meta_agent_faq: [true, true, true],
      delete_meta_agent_faq: [true, true, true],
      import_meta_agent_faq: [true, true, true],
      add_meta_agent_skill: [true, false, true],
      update_meta_agent_skill: [true, true, true],
      delete_meta_agent_skill: [true, true, true],
      test_meta_agent: [true, false, true],
      // Livraison 7.2 : un message, un site ou un document de plus à chaque création ; reposer les mêmes champs ou supprimer de
      // nouveau ne change plus rien.
      create_meta_agent_interactive_message: [true, false, true],
      update_meta_agent_interactive_message: [true, true, true],
      delete_meta_agent_interactive_message: [true, true, true],
      add_meta_agent_website: [true, false, true],
      delete_meta_agent_website: [true, true, true],
      add_meta_agent_file: [true, false, true],
      delete_meta_agent_file: [true, true, true],
      // Livraison 7.3 : reposer les mêmes réglages, le même état ou le même plafond ne change plus rien ; chacun s'écrit chez Meta.
      update_meta_agent_settings: [true, true, true],
      // L'interrupteur (CSM, lot 2, B1) : allumé quand personne ne répond, chaque appel prépare un nouveau oui, qui remplace
      // le précédent ; en veille et éteint, il s'écrit chez Meta.
      set_meta_agent_active: [true, false, true],
      set_meta_agent_budget: [true, true, true],
      // Livraison 7.4 : ses outils ne touchent que notre catalogue (Meta ne les voit qu'à l'envoi) ; créer deux fois fait
      // deux outils, ou refuse le second ; le mode de passage s'écrit chez Meta.
      add_meta_agent_mcp_tool: [true, false, false],
      add_meta_agent_tool: [true, false, false],
      update_meta_agent_tool: [true, true, false],
      delete_meta_agent_tool: [true, true, false],
      reactivate_meta_agent_tool: [true, true, false],
      set_meta_agent_hand_off_mode: [true, true, true],
      // Livraison 7.5 : l'envoi chez Meta se PRÉPARE (le oui d'un admin), rien ne sort de l'espace avant son clic.
      publish_meta_agent_tools: [true, false, false],
    });
    // Une lecture ne touche personne hors de l'espace, à VINGT exceptions nommées : `preview_site` va lire un site tiers,
    // `preview_shopify_customers` les clients de la boutique chez Shopify (lot 3), `preview_shopify_order_history` ses
    // commandes (segments Shopify, lot 5), `preview_woocommerce_order_history` celles d'une boutique WooCommerce (son lot 3), `get_account_status` relit le compte WhatsApp chez Meta (CSM, B7),
    // `get_contact_report` demande à Meta les tarifs qui chiffrent les envois d'une fiche (CSM, B10), `get_billing` lit
    // les factures et le tarif chez Stripe (CSM, B10, livraison 6a), et `get_template_stats` rend la facture de Meta
    // elle-même (CSM, B10, livraison 7f-1), quand `get_message_stats`, `get_campaign_stats` et `get_roi_stats` n'en tirent
    // qu'une estimation, calculée chez nous depuis des tarifs en cache. Les cinq lectures de l'agent de Meta (lot 7 du CSM,
    // livraison 7.1) le lisent chez Meta, comme les trois listes de la 7.2, son plafond et son tableau (7.3), l'aperçu de son envoi (7.5), et l'aperçu d'un import de sa FAQ peut aller lire
    // une page tierce ; ses essais gardés, eux, se lisent chez nous. `get_google_sheets_state` lit chez Google, sur demande,
    // les onglets d'une Sheet choisie et leurs en-têtes (intégration Google Sheets, tâche 8), et `get_hubspot_state` le portail
    // et les boîtes de l'Inbox chez le connecteur HubSpot (lot 7, livraison 7.8) ; `get_hubspot_deal_stages` les étapes de vente
    // chez le connecteur, et `list_hubspot_lines` le statut des templates chez Meta (7.9) ; `get_hubspot_fields` et
    // `list_hubspot_lists` les propriétés et les listes du portail chez le connecteur (7.10).
    const lecturesEnMondeOuvert = OUTILS.filter((x) => x.annotations.readOnlyHint && x.annotations.openWorldHint).map((o) => o.nom);
    expect(lecturesEnMondeOuvert.sort()).toEqual([
      'get_account_status', 'get_ads_state', 'get_billing', 'get_channel_state', 'get_contact_report', 'get_google_sheets_state', 'get_hubspot_deal_stages', 'get_hubspot_fields', 'get_hubspot_state', 'get_meta_agent', 'get_meta_agent_budget',
      'get_meta_agent_business_info', 'get_meta_agent_publication', 'get_meta_agent_stats', 'get_template_stats', 'list_ad_audiences', 'list_channel_posts', 'list_hubspot_lines', 'list_hubspot_lists', 'list_meta_agent_faq', 'list_meta_agent_files',
      'list_meta_agent_interactive_messages', 'list_meta_agent_skills', 'list_meta_agent_websites',
      'preview_meta_agent_faq_import',
      'preview_shopify_customers', 'preview_shopify_order_history', 'preview_site', 'preview_woocommerce_order_history',
    ]);
  });

  it('🔴 readOnlyHint vaut exactement « le scope est mcp:read », et chaque écriture déclare destructiveHint et idempotentHint', () => {
    for (const o of OUTILS) {
      expect(o.annotations.readOnlyHint, `outil « ${o.nom} »`).toBe(o.scope === 'mcp:read');
      expect(o.annotations.title.trim(), `outil « ${o.nom} »`).not.toBe('');
      expect(typeof o.annotations.openWorldHint, `outil « ${o.nom} »`).toBe('boolean');
      if (o.scope === 'mcp:write') {
        expect(o.annotations, `outil « ${o.nom} »`).toEqual(expect.objectContaining({
          destructiveHint: expect.any(Boolean), idempotentHint: expect.any(Boolean),
        }));
      }
    }
  });

  it('tools/list rend le titre et les annotations de chaque outil qu’une clé peut voir', async () => {
    // Une clé ne voit pas les outils qui exigent une personne : ceux-là sont listés par un jeton OAuth
    // (`tests/mcp-agent.test.ts`).
    const { server } = app();
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: rpc('tools/list') });
    const listes = res.json<{ result: { tools: Array<{ name: string }> } }>().result.tools;
    const visibles = OUTILS.filter((o) => o.exigePersonne !== true);
    expect(listes).toHaveLength(visibles.length);
    for (const o of visibles) {
      expect(listes.find((t) => t.name === o.nom), `outil « ${o.nom} »`).toMatchObject({ title: o.annotations.title, annotations: o.annotations });
    }
    await server.close();
  });
});

/**
 * 🔴 CHAQUE BORNE QU'UN OUTIL APPLIQUE EST ANNONCÉE DANS SON SCHÉMA (règle du dépôt, 2026-09-17) : un modèle ne
 * respecte que ce qu'on lui a dit. Les bornes appliquées vivent dans les appels `texteObligatoire` et `entierBorne`
 * de chaque `executer` : on les lit dans SA source, et le schéma de CET outil doit les porter avec la même valeur.
 * Un appel que l'extracteur ne sait pas lire le fait échouer, au lieu de passer à vide.
 */
describe('🔴 les bornes appliquées par un outil sont annoncées dans son schéma', () => {
  /** Un nombre écrit à l'appel, ou une constante exportée par `src/mcp/outils.ts`. Rien d'autre. */
  function valeur(brut: string): number {
    const v = /^\d+$/.test(brut) ? Number(brut) : (catalogue as Record<string, unknown>)[brut];
    if (typeof v !== 'number') throw new Error(`borne illisible : « ${brut} » n’est ni un nombre ni une constante exportée`);
    return v;
  }

  it('texteObligatoire (minLength 1, maxLength) et entierBorne (minimum, maximum), avec la même valeur', () => {
    let lus = 0;
    for (const o of OUTILS) {
      const source = o.executer.toString();
      const props = o.entree.properties;
      const textes = [...source.matchAll(/texteObligatoire\(\s*args\s*,\s*["'](\w+)["']\s*,\s*(\w+)\s*\)/g)];
      const entiers = [...source.matchAll(/entierBorne\(\s*args\s*,\s*["'](\w+)["']\s*,\s*\w+\s*,\s*(\w+)\s*,\s*(\w+)\s*\)/g)];
      expect(textes.length, `${o.nom} : un appel de texteObligatoire que l’extracteur ne lit pas`).toBe(source.split('texteObligatoire(').length - 1);
      expect(entiers.length, `${o.nom} : un appel d’entierBorne que l’extracteur ne lit pas`).toBe(source.split('entierBorne(').length - 1);
      for (const [, cle, maxi] of textes) {
        expect(props[cle!], `${o.nom}.${cle}`).toMatchObject({ minLength: 1, maxLength: valeur(maxi!) });
      }
      for (const [, cle, mini, maxi] of entiers) {
        expect(props[cle!], `${o.nom}.${cle}`).toMatchObject({ minimum: valeur(mini!), maximum: valeur(maxi!) });
      }
      lus += textes.length + entiers.length;
    }
    expect(lus, 'aucun appel lu : la forme de la source a changé, ce test est aveugle').toBeGreaterThan(0);
  });
});

const CONTACT_MCP: ContactRow = {
  id: '00000000-0000-4000-8000-0000000000a1', phoneE164: '+33612345678', bsuid: null, externalId: null, profileName: 'Camille',
  optInStatus: 'opted_in', fields: {}, tags: [], createdAt: '2026-09-01T10:00:00.000Z', blockedAt: null,
  whatsappJoignable: null, whatsappJoignableLe: null, risque: null,
};
const ANALYSE_MCP: AnalyseDeFiche = {
  intention: 'suivi_commande', sentiment: 'negatif', satisfaction: 0, urgence: 9, resolue: false, sujet: 'Colis en retard',
  traiteePar: 'humain', action: 'rappeler', analyseLe: new Date('2026-09-26T14:32:00.000Z'),
  fenetreFin: new Date('2026-09-26T14:30:00.000Z'), conversationId: '00000000-0000-4000-8000-0000000000c1',
};

describe('🔴 get_contact cherche la fiche au format de la fiche (essai réel du 2026-10-02)', () => {
  it('un identifiant WhatsApp sans « + », un E.164 et un national cherchent tous +33612345678', async () => {
    const cherches: string[] = [];
    const { server } = app({ contacts: { findByPhone: async (_t: string, p: string) => { cherches.push(p); return null; } } });
    for (const phone of ['33612345678', '+33612345678', '06 12 34 56 78']) {
      await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: appeler('get_contact', { phone }) });
    }
    expect(cherches).toEqual(['+33612345678', '+33612345678', '+33612345678']);
  });

  it('🔴 la fiche porte sa dernière analyse et son RÉSUMÉ, lus dans l’espace de la clé', async () => {
    const lus: Array<{ tenant: string; ids: readonly string[] }> = [];
    const { server } = app({
      contacts: {
        findByPhone: async () => CONTACT_MCP,
        analysesEtResumes: async (tenant: string, ids: readonly string[]) => {
          lus.push({ tenant, ids });
          return new Map([[CONTACT_MCP.id, { analyse: ANALYSE_MCP, resume: 'Le client attend son colis depuis dix jours.' }]]);
        },
      },
    });
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: appeler('get_contact', { phone: '33612345678' }) });
    expect(contenu(res).isError).toBe(false);
    expect(JSON.parse(contenu(res).texte).last_analysis).toEqual({
      intent: 'suivi_commande', sentiment: 'negatif', satisfaction: 0, urgency: 9, resolved: false, topic: 'Colis en retard',
      handled_by: 'humain', action_suggestion: 'rappeler', analyzed_at: '2026-09-26T14:32:00.000Z',
      summary: 'Le client attend son colis depuis dix jours.',
    });
    expect(lus).toEqual([{ tenant: 't1', ids: [CONTACT_MCP.id] }]);
  });

  it('jamais analysée : `last_analysis` vaut null ; la recherche lit TOUTE la page en UNE fois', async () => {
    const lus: Array<readonly string[]> = [];
    const autre = { ...CONTACT_MCP, id: '00000000-0000-4000-8000-0000000000b2', phoneE164: '+33698765432' };
    const { server } = app({
      contacts: {
        query: async () => [CONTACT_MCP, autre],
        analysesEtResumes: async (_t: string, ids: readonly string[]) => {
          lus.push(ids);
          return new Map([[CONTACT_MCP.id, { analyse: ANALYSE_MCP, resume: null }]]);
        },
      },
    });
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: appeler('search_contacts', { query: 'Camille' }) });
    const rendus = JSON.parse(contenu(res).texte).contacts as Array<{ id: string; last_analysis: Record<string, unknown> | null }>;
    // La recherche ne porte pas le résumé : vingt résumés dépasseraient ce qu'un outil d'agent rend.
    expect(rendus[0]?.last_analysis).toMatchObject({ sentiment: 'negatif', satisfaction: 0 });
    expect(rendus[0]?.last_analysis).not.toHaveProperty('summary');
    expect(rendus[1]?.last_analysis).toBeNull();
    expect(lus).toEqual([[CONTACT_MCP.id, autre.id]]);
  });

  it('⚠️ une lecture d’analyse ratée rend la fiche quand même, SANS la clé (et non `null`, qui dirait « jamais analysée »)', async () => {
    const { server } = app({
      contacts: { findByPhone: async () => CONTACT_MCP, analysesEtResumes: async () => { throw new Error('connexion perdue'); } },
    });
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: appeler('get_contact', { phone: '33612345678' }) });
    expect(contenu(res).isError).toBe(false);
    const fiche = JSON.parse(contenu(res).texte) as Record<string, unknown>;
    expect(fiche.id).toBe(CONTACT_MCP.id);
    expect(fiche).not.toHaveProperty('last_analysis');
  });

  it('un numéro illisible est refusé avec la forme attendue, sans rien chercher', async () => {
    const cherches: string[] = [];
    const { server } = app({ contacts: { findByPhone: async (_t: string, p: string) => { cherches.push(p); return null; } } });
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: appeler('get_contact', { phone: 'n importe quoi' }) });
    expect(contenu(res).isError).toBe(true);
    expect(contenu(res).texte).toContain('+33612345678');
    expect(cherches).toEqual([]);
  });
});

/**
 * 🔴 LES OUTILS ET L'OFFRE (lot 6, livraison B2a, spec § 4 et § 8) : chaque outil déclare la fonction qu'il exige. Hors
 * offre, il RESTE listé (à la différence des droits d'une clé) et refuse avec la phrase et le lien de l'offre : l'assistant
 * peut alors l'expliquer. Écrit ici, pas dérivé du catalogue : le comparer à lui-même ne prouverait rien.
 */
// Lire les fils (lot 13) et y répondre dans la fenêtre de 24 h sont ouverts dans toutes les offres (décisions de Julien
// du 2026-10-08) : seuls étiqueter et affecter, gestes d'équipe, restent dans l'offre de l'Inbox.
const FONCTION_DES_OUTILS: Readonly<Record<string, string>> = {
  // Le RCS (lot 7 du CSM, livraison 7.6) : l'Entreprise seule, comme ses routes.
  get_rcs_channel: 'rcs', connect_rcs_channel: 'rcs', disconnect_rcs_channel: 'rcs', list_rcs_messages: 'rcs',
  create_rcs_message: 'rcs', update_rcs_message: 'rcs', delete_rcs_message: 'rcs',
  // HubSpot (lot 7 du CSM, livraison 7.8) : le Pro et au-delà comme ses routes, et le lien d'installation le Business et
  // l'Entreprise (`hubspot`), comme sa route ; allumer une fonction juge en plus la sienne (`set_hubspot_features`).
  get_hubspot_state: 'console', connect_hubspot: 'hubspot', set_hubspot_features: 'console', set_hubspot_inbox: 'console',
  set_hubspot_sync: 'console', disconnect_hubspot: 'console',
  // Les automations HubSpot (livraison 7.9) : le Business et l'Entreprise, comme leurs routes.
  list_hubspot_lines: 'hubspot', get_hubspot_deal_stages: 'hubspot', create_hubspot_line: 'hubspot', set_hubspot_line: 'hubspot', delete_hubspot_line: 'hubspot',
  // Les champs importés et les listes (livraison 7.10) : le Business et l'Entreprise, comme leurs routes.
  get_hubspot_fields: 'hubspot', set_hubspot_fields: 'hubspot', list_hubspot_lists: 'hubspot', import_hubspot_list: 'hubspot',
  // La chaîne WhatsApp (livraison 7.11) : la fonction du menu Chaîne, comme ses routes.
  get_channel_state: 'chaines', connect_channel: 'chaines', disconnect_channel: 'chaines', list_channel_links: 'chaines',
  create_channel_link: 'chaines', set_channel_link: 'chaines', list_channel_posts: 'chaines', prepare_channel_post: 'chaines',
  request_channel_activation: 'chaines',
  tag_conversation: 'inbox', assign_conversation: 'inbox',
  // L'Inbox depuis Claude (B10, livraison 2a) : la fonction de l'Inbox, comme ses boutons.
  update_conversation: 'inbox', transcribe_message: 'inbox', get_inbox_settings: 'inbox', update_inbox_settings: 'inbox',
  // Les groupes de l'Inbox (plan du 2026-12-02, lot 2) : Business et Entreprise, comme leurs routes.
  list_groups: 'groupes', create_group: 'groupes', update_group: 'groupes', delete_group: 'groupes',
  // L'agent de Meta (lot 7 du CSM, livraison 7.1) : Business et Entreprise, comme ses routes.
  get_meta_agent: 'agent_meta', get_meta_agent_business_info: 'agent_meta', update_meta_agent_business_info: 'agent_meta',
  list_meta_agent_faq: 'agent_meta', add_meta_agent_faq: 'agent_meta', update_meta_agent_faq: 'agent_meta',
  delete_meta_agent_faq: 'agent_meta', preview_meta_agent_faq_import: 'agent_meta', import_meta_agent_faq: 'agent_meta',
  list_meta_agent_skills: 'agent_meta', add_meta_agent_skill: 'agent_meta', update_meta_agent_skill: 'agent_meta',
  delete_meta_agent_skill: 'agent_meta', test_meta_agent: 'agent_meta', list_meta_agent_tests: 'agent_meta',
  // Le reste de sa connaissance (livraison 7.2), ses réglages, son interrupteur, son plafond et son tableau (7.3).
  list_meta_agent_interactive_messages: 'agent_meta', create_meta_agent_interactive_message: 'agent_meta', update_meta_agent_interactive_message: 'agent_meta', delete_meta_agent_interactive_message: 'agent_meta', list_meta_agent_websites: 'agent_meta', add_meta_agent_website: 'agent_meta', delete_meta_agent_website: 'agent_meta', list_meta_agent_files: 'agent_meta', add_meta_agent_file: 'agent_meta', delete_meta_agent_file: 'agent_meta',
  update_meta_agent_settings: 'agent_meta', set_meta_agent_active: 'agent_meta', get_meta_agent_budget: 'agent_meta', set_meta_agent_budget: 'agent_meta', get_meta_agent_stats: 'agent_meta',
  // Ses outils et quand il passe la main (livraison 7.4).
  list_meta_agent_tools: 'agent_meta', list_meta_agent_tool_blocks: 'agent_meta', list_meta_agent_mcp_tools: 'agent_meta',
  add_meta_agent_mcp_tool: 'agent_meta', add_meta_agent_tool: 'agent_meta', update_meta_agent_tool: 'agent_meta',
  delete_meta_agent_tool: 'agent_meta', reactivate_meta_agent_tool: 'agent_meta', set_meta_agent_hand_off_mode: 'agent_meta',
  // Leur envoi chez Meta, au oui d'un admin (livraison 7.5).
  get_meta_agent_publication: 'agent_meta', publish_meta_agent_tools: 'agent_meta',
  get_message_media: 'inbox',
  erase_conversation_messages: 'inbox',
  // Les chiffres du Pro (2026-10-13) : la fonction statistiques ; get_message_stats reste ouvert (l'essentiel en Free).
  // Ce que l'analyse a compris suit la fonction `analyse_avancee` (l'Entreprise).
  get_campaign_stats: 'statistiques', get_conversation_insights: 'analyse_avancee', get_ai_stats: 'statistiques',
  // Les chiffres du reste de la console (CSM, B10, livraison 7f-1) : la fonction que l'offre applique à leur route. Les
  // statistiques par modèle, les échecs par code et le journal d'audit, la console (fermée en Free) ; la performance, le ROI
  // et la joignabilité, les statistiques.
  get_template_stats: 'console', get_error_stats: 'console', list_error_contacts: 'console', get_audit_log: 'console',
  get_team_performance: 'statistiques', get_assignment_performance: 'statistiques', get_roi_stats: 'statistiques', get_reachability_stats: 'statistiques',
  // Les campagnes depuis l'assistant (2026-10-20) : la fonction qui garde les campagnes de la console.
  find_contacts: 'console', tag_contacts: 'console', prepare_campaign: 'console', launch_campaign: 'console',
  // Les freins et la reprise (2026-10-22) : la même offre que le lancement, comme dans la console.
  control_campaign: 'console',
  // La gestion des campagnes (CSM, B10, livraison 5a) : la fonction console, comme les campagnes.
  list_campaigns: 'console', get_campaign: 'console', list_campaign_failures: 'console', archive_campaign: 'console', delete_campaign: 'console',
  retry_campaign_recipient: 'console',
  // Les segments enregistrés (CSM, B10, livraison 7g-5) : la fonction console, comme la liste des contacts qui les montre.
  list_saved_segments: 'console', create_saved_segment: 'console', update_saved_segment: 'console', delete_saved_segment: 'console',
  // Le Performance Lab (lot 7 du CSM, livraison 7.12) : la fonction de leurs routes ; « Mes tableaux » dès le Business.
  list_analyzed_conversations: 'performance_lab', get_scenario_stats: 'tableaux', list_scenario_reports: 'tableaux',
  create_scenario_report: 'tableaux', update_scenario_report: 'tableaux', delete_scenario_report: 'tableaux',
  // Les publicités (lot 7 du CSM, livraison 7.14) : la fonction de leurs routes.
  get_ads_state: 'publicites', list_ads: 'publicites', get_ad: 'publicites', pause_ad: 'publicites', set_ad_archived: 'publicites',
  list_ad_audiences: 'publicites', list_segment_audiences: 'publicites', list_ad_drafts: 'publicites', get_ad_draft: 'publicites',
  create_ad_draft: 'publicites', update_ad_draft: 'publicites', delete_ad_draft: 'publicites',
  // L'intégration Klaviyo (lot B2) : Pro et au-delà, comme ses routes (`toutes('console')`).
  get_klaviyo_state: 'console', connect_klaviyo: 'console', disconnect_klaviyo: 'console', sync_klaviyo_segments: 'console',
  // L'intégration Calendly (tâche 9 du plan Calendly) : Pro et au-delà, comme ses routes (`toutes('console')`).
  get_calendly_state: 'console',
  // L'intégration Google Sheets (tâche 8 du plan Google Sheets) : Pro et au-delà, comme ses routes (`toutes('console')`).
  get_google_sheets_state: 'console',
  // Les champs (2026-10-20) : remplir un champ en masse est une action de la console ; lister et créer suivent l'API.
  set_contact_field: 'console',
  // Le consentement en masse (CSM, B10, livraison 7g-4) : l'action en masse de la liste des contacts, comme set_contact_field.
  set_contacts_consent: 'console',
  // Les scénarios par leur recette (2026-11-02) : la fonction qui garde les scénarios de la console.
  get_scenario: 'scenarios', create_scenario: 'scenarios', update_scenario: 'scenarios', rename_scenario: 'scenarios', delete_scenario: 'scenarios',
  send_scenario_to_contact: 'scenarios',
  // Les versions et le oui de mise en ligne (CSM, B2 et B3) : la fonction qui garde les scénarios de la console. Lire un
  // oui (get_go_live) est ouvert à toutes les offres depuis B8 : un modèle envoyé à une personne s'y lit.
  list_scenario_versions: 'scenarios', propose_go_live: 'scenarios',
  // La simulation d'un parcours (CSM, B6) : une lecture, sous la même fonction que les scénarios qu'elle joue.
  simulate_scenario: 'scenarios',
  // Le lien de test et le déroulé (CSM, B6b) : des scénarios ; les deux journaux d'erreurs, ouverts comme dans la console.
  get_scenario_test_link: 'scenarios', get_contact_journey: 'scenarios',
  // Les systèmes connectés des agents (CSM, B10, livraison 4a) : la fonction console, comme leurs routes ; la Free n'a pas
  // la page où la clé se colle.
  list_connector_systems: 'console', create_connector_system: 'console', update_connector_system: 'console',
  delete_connector_system: 'console', test_connector_system: 'console',
  // Les appels des systèmes et leur branchement (CSM, B10, livraison 4b) : la fonction console, comme leurs routes.
  list_connector_calls: 'console', create_connector_call: 'console', update_connector_call: 'console',
  delete_connector_call: 'console', test_connector_call: 'console', attach_connector_call: 'console',
  // Les serveurs MCP des agents (CSM, B10, livraison 4c) : la fonction console, comme leurs routes.
  list_mcp_servers: 'console', create_mcp_server: 'console', delete_mcp_server: 'console', list_mcp_server_tools: 'console',
  preview_mcp_import: 'console', import_mcp_tools: 'console', update_mcp_tool: 'console', set_mcp_tool_proposed: 'console',
  // Les webhooks entrants (CSM, B10, livraison 7a) : la fonction console, comme leur écran, fermé en Free.
  list_incoming_webhooks: 'console', get_incoming_webhook: 'console', create_incoming_webhook: 'console',
  update_incoming_webhook: 'console', delete_incoming_webhook: 'console', set_incoming_webhook_secret: 'console',
  erase_incoming_webhook_payload: 'console',
  // L'e-mail (CSM, B10, livraison 7b) : la fonction email, comme ses écrans (E-mail SMTP, Modèles).
  list_email_accounts: 'email', update_email_account: 'email', delete_email_account: 'email', test_email_account: 'email',
  list_email_templates: 'email', create_email_template: 'email', update_email_template: 'email', delete_email_template: 'email',
  // Les formulaires WhatsApp (CSM, B10, livraison 7c) : la fonction de l'écran Formulaires, celle des scénarios.
  list_whatsapp_forms: 'scenarios', get_whatsapp_form: 'scenarios', create_whatsapp_form: 'scenarios', update_whatsapp_form: 'scenarios',
  duplicate_whatsapp_form: 'scenarios', refresh_whatsapp_forms: 'scenarios', publish_whatsapp_form: 'scenarios', delete_whatsapp_form: 'scenarios',
  // Les automations (CSM, B10, livraison 7d) : la fonction console, comme leur écran, fermé en Free.
  list_automations: 'console', create_automation: 'console', update_automation: 'console', delete_automation: 'console',
  // L'éditeur de scénario (CSM, B10, livraison 7e-1) : la fonction des scénarios, comme l'éditeur.
  duplicate_scenario: 'scenarios', test_js_function: 'scenarios', get_scenario_templates: 'scenarios',
  cancel_scheduled_publication: 'scenarios',
  // La médiathèque (CSM, B10, livraison 7e-2) : la fonction des scénarios, comme son écran (`toutes('scenarios')`).
  list_media: 'scenarios', add_media: 'scenarios', delete_media: 'scenarios',
};

describe('serveur MCP : les outils et l’offre (lot 6, B2a)', () => {
  const base = { offreDe: async () => ({ offre: 'base' as const, droits: DROITS.base, retourEnBaseLe: null, agence: null }) };

  it('🔴 chaque outil déclare sa fonction : étiqueter, affecter, les chiffres et les campagnes du Pro, aucune pour les autres', () => {
    for (const o of OUTILS) expect([o.nom, o.fonction]).toEqual([o.nom, FONCTION_DES_OUTILS[o.nom] ?? null]);
  });

  it('🔴 en Free, un outil qui écrit dans un fil RESTE listé et refuse avec le lien de l’offre ; rien n’est posé', async () => {
    const { server, traces } = app({ offres: base });
    const liste = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: rpc('tools/list') });
    expect(liste.json<{ result: { tools: Array<{ name: string }> } }>().result.tools.map((t) => t.name)).toContain('tag_conversation');
    const c = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('tag_conversation', { conversation_id: 'cv1', tags: ['chaud'] }) }));
    expect(c.isError).toBe(true);
    expect(c.texte).toMatch(/Inbox/);
    expect(c.texte).toMatch(/\/offre/);
    expect(traces.poses).toEqual([]);
    await server.close();
  });

  it('🔴 en Free, Claude LIT les fils (lot 13) : list_conversations répond', async () => {
    const { server, traces } = app({ offres: base });
    expect(contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('list_conversations') })).isError).toBe(false);
    expect(traces.listes).toHaveLength(1);
    await server.close();
  });

  it('🔴 get_message_status lit le message dans l’espace de la CLÉ, rend son statut, et refuse un message inconnu', async () => {
    const lus: Array<{ tenant: string; id: string }> = [];
    const { server } = app({
      messagesApi: {
        message: async (tenant, id) => {
          lus.push({ tenant, id });
          return id !== 'wamid.envoye' ? null : {
            id: 'wamid.envoye', idInterne: 'a1a1a1a1-0000-4000-8000-000000000001', conversationId: 'cv1', direction: 'out', channel: 'whatsapp',
            type: 'text', text: 'Bonjour', buttonPayload: null, transcription: null, media: null,
            status: 'failed', statusAt: '2026-10-08T10:00:00.000Z', error: { code: 131049, reason: 'bloqué par Meta' }, createdAt: '2026-10-08T09:59:00.000Z', imported: false,
          };
        },
      },
    });
    const ok = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('get_message_status', { message_id: 'wamid.envoye' }) }));
    expect(JSON.parse(ok.texte)).toEqual({
      message_id: 'wamid.envoye', conversation_id: 'cv1', direction: 'out', status: 'failed', status_at: '2026-10-08T10:00:00.000Z',
      error: { code: 131049, reason: 'bloqué par Meta' },
    });
    const inconnu = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('get_message_status', { message_id: 'wamid.ailleurs' }) }));
    expect([inconnu.isError, inconnu.texte]).toEqual([true, 'message inconnu de cet espace']);
    expect(lus.map((l) => l.tenant)).toEqual(['t1', 't1']);
    await server.close();
  });

  it('🔴 send_message envoie le contenu de Meta TEL QUEL (lot 13, domaine 2), ouvert en Free ; un contenu invalide est refusé sans rien envoyer', async () => {
    const partis: Array<{ tenant: string; to: string; corps: Record<string, unknown> }> = [];
    const { server, traces } = app({ offres: base, envoyerMessage: async (tenant, _pn, to, corps) => { partis.push({ tenant, to, corps }); return 'wamid.meta'; } });
    const image = { type: 'image', image: { link: 'https://exemple.fr/colis.jpg', caption: 'Votre colis' } };
    const ok = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('send_message', { conversation_id: 'cv1', message: image }) }));
    expect(ok.isError, ok.texte).toBe(false);
    expect(JSON.parse(ok.texte)).toEqual({ message_id: 'wamid.meta', conversation_id: 'cv1', journal: 'recorded' });
    expect(partis).toEqual([{ tenant: 't1', to: expect.any(String), corps: image }]);
    expect(traces.journal).toEqual([{ origine: 'mcp', auteur: null }]);
    const mauvais = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('send_message', { conversation_id: 'cv1', message: { type: 'image', image: { id: '123' } } }) }));
    expect(mauvais.isError).toBe(true);
    expect(mauvais.texte).toMatch(/^message invalide/);
    expect(partis).toHaveLength(1);
    await server.close();
  });

  it('🔴 en Free, Claude RÉPOND dans la fenêtre de 24 h, comme l’API (décision du 2026-10-08)', async () => {
    const { server, traces } = app({ offres: base });
    const c = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('reply_in_open_window', { conversation_id: 'cv1', text: 'Bonjour, c’est noté.' }) }));
    expect(c.isError, c.texte).toBe(false);
    expect(traces.envois).toHaveLength(1);
    await server.close();
  });

  it('en Base, un outil ouvert à toutes les offres répond comme avant', async () => {
    const { server } = app({ offres: base });
    expect(contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('list_members') })).isError).toBe(false);
    await server.close();
  });
});

describe('serveur MCP : les modèles (lot 13, domaine 3)', () => {
  const base = { offreDe: async () => ({ offre: 'base' as const, droits: DROITS.base, retourEnBaseLe: null, agence: null }) };

  /** Meta est un faux `fetch` qui garde le corps de chaque appel ; la création de l'écran Modèles est la vraie. */
  function modeles(reponse: unknown, liste: TemplateSummary[] = [], grille: GrilleMeta | null = null) {
    const corps: Array<Record<string, unknown> | null> = [];
    const oublis: string[] = [];
    const fetchMeta: FetchLike = async (_url, init) => {
      corps.push(typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null);
      return { ok: true, status: 200, json: async () => reponse } as Response;
    };
    return {
      corps,
      oublis,
      modeles: {
        lister: async () => liste,
        oublier: async (tenant: string) => { oublis.push(tenant); },
        grilleMeta: async () => grille,
        modeles: {
          ...modelesInertes,
          meta: { templateClientForTenant: async () => new MetaTemplateClient('tok', 'v23.0', fetchMeta) },
          repo: { getTenantWabaId: async () => 'waba1', listActiveCampaignsForTemplate: aucuneCampagneActive },
        },
        telechargerEntete: async () => ({ refus: 'jamais appelé ici' }),
        deposerEntete: async () => '4::h',
        placesEntete: { prendre: () => () => {} },
      },
    };
  }
  const MODELE = { name: 'commande_prete', language: 'fr', category: 'UTILITY', components: [{ type: 'BODY', text: 'Votre commande est prête.' }] };

  it('🔴 create_template est réservé à une PERSONNE : une clé d’API, même mcp:write, ne le voit pas et ne crée rien', async () => {
    expect(OUTILS.find((o) => o.nom === 'create_template')?.exigePersonne).toBe(true);
    expect(outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null }).map((o) => o.nom)).not.toContain('create_template');
    const m = modeles({ id: 'tid', status: 'PENDING', category: 'UTILITY' });
    const { server } = app({ offres: base, modeles: m.modeles });
    const parCle = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('create_template', { template: MODELE }) });
    expect(parCle.json<{ error?: unknown }>().error).toBeDefined();
    expect(m.corps).toHaveLength(0);
    await server.close();
  });

  it('🔴 pour une personne, create_template crée par la création de l’écran Modèles ; un corps invalide ne part pas chez Meta', async () => {
    const m = modeles({ id: 'tid', status: 'PENDING', category: 'UTILITY' });
    const outil = OUTILS.find((o) => o.nom === 'create_template')!;
    const deps = { modeles: m.modeles, couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) } } as unknown as DepsMcp;
    expect(await outil.executer(deps, 't1', { template: MODELE }, { userId: 'u1', autorisationId: 'aut-1' }))
      // `perRecipientDocument` : la marque « un document par destinataire » telle qu'elle est enregistrée (plan du
      // 2026-12-18) ; non demandée, elle vaut false.
      .toEqual({ id: 'tid', name: 'commande_prete', language: 'fr', category: 'utility', status: 'pending', perRecipientDocument: false, prix_meta: null });
    expect(m.corps).toHaveLength(1);
    // La liste en cache s'oublie : list_templates montre le modèle créé tout de suite.
    expect(m.oublis).toEqual(['t1']);
    await expect(outil.executer(deps, 't1', { template: { ...MODELE, category: 'AUTHENTICATION' } }, { userId: 'u1', autorisationId: 'aut-1' })).rejects.toThrow(/category/);
    expect(m.corps).toHaveLength(1);
    expect(m.oublis).toEqual(['t1']);
  });

  /**
   * 🔴 LA MARQUE « UN DOCUMENT PAR DESTINATAIRE » À LA CRÉATION (lot C du plan du 2026-12-18) : la MÊME création que
   * `POST /v1/templates` (`creerModeleDepuisMeta`, sa marque posée une fois le modèle accepté), jamais envoyée chez Meta.
   */
  it('🔴 create_template per_recipient_document : posée sur un en-tête DOCUMENT, absente du corps parti chez Meta ; refusée sans en-tête DOCUMENT', async () => {
    const m = modeles({ id: 'tid', status: 'PENDING', category: 'UTILITY' });
    const ecrites: Array<{ nom: string; hints: unknown }> = [];
    m.modeles.modeles = {
      ...m.modeles.modeles,
      indices: { ...m.modeles.modeles.indices, get: async () => [], save: async (_t: string, nom: string, _l: string, hints: unknown) => { ecrites.push({ nom, hints }); } },
    };
    Object.assign(m.modeles, { telechargerEntete: async () => ({ octets: Buffer.from('%PDF-1.7'), mime: 'application/pdf' }) });
    const outil = OUTILS.find((o) => o.nom === 'create_template')!;
    const deps = { modeles: m.modeles, couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) } } as unknown as DepsMcp;
    const BON = {
      name: 'bon_reservation', language: 'fr', category: 'UTILITY',
      components: [
        { type: 'HEADER', format: 'DOCUMENT', example: { header_url: ['https://exemple.fr/bon-temoin.pdf'] } },
        { type: 'BODY', text: 'Votre bon de réservation est joint.' },
      ],
    };
    expect(await outil.executer(deps, 't1', { template: BON, per_recipient_document: true }, { userId: 'u1', autorisationId: 'aut-1' }))
      .toMatchObject({ name: 'bon_reservation', perRecipientDocument: true });
    expect(ecrites).toEqual([{ nom: 'bon_reservation', hints: [{ position: 0, source: { type: 'variable', key: 'document' } }] }]);
    // Notre marque ne part jamais chez Meta.
    expect(JSON.stringify(m.corps)).not.toMatch(/per_?recipient/i);
    const avant = m.corps.length;
    await expect(outil.executer(deps, 't1', { template: MODELE, per_recipient_document: true }, { userId: 'u1', autorisationId: 'aut-1' }))
      .rejects.toThrow(/seulement sur un modèle à en-tête DOCUMENT/);
    await expect(outil.executer(deps, 't1', { template: BON, per_recipient_document: 'oui' }, { userId: 'u1', autorisationId: 'aut-1' }))
      .rejects.toThrow(/true ou false/);
    expect(m.corps).toHaveLength(avant);
    expect(ecrites).toHaveLength(1);
  });

  /** Le champ de la fiche qui porte le PDF de chaque contact (plan du 2026-12-25) : le choix de l'écran Modèles, par Claude et le CSM. */
  it('🔴 create_template document_from_field : le champ enregistré à la position 0, jamais envoyé chez Meta ; un champ inconnu, d’un autre type ou sans en-tête DOCUMENT est refusé avant tout appel', async () => {
    const m = modeles({ id: 'tid', status: 'PENDING', category: 'UTILITY' });
    const ecrites: unknown[] = [];
    let panne = false;
    // Une source laissée par un homonyme supprimé : la sienne la remplace, les variables restent.
    const trainent = [{ position: 0, source: { type: 'variable' as const, key: 'document' } }, { position: 1, source: { type: 'attribute' as const, key: 'name' as const } }];
    m.modeles.modeles = {
      ...m.modeles.modeles,
      indices: { ...m.modeles.modeles.indices, get: async () => trainent, save: async (_t: string, _n: string, _l: string, hints: unknown) => { if (panne) throw new Error('base muette'); ecrites.push(hints); } },
    };
    Object.assign(m.modeles, { telechargerEntete: async () => ({ octets: Buffer.from('%PDF-1.7'), mime: 'application/pdf' }) });
    const outil = OUTILS.find((o) => o.nom === 'create_template')!;
    const deps = {
      modeles: m.modeles, couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) },
      champs: { list: async () => [{ key: 'pdf_du_devis', label: 'PDF du devis', type: 'url' }, { key: 'ville', label: 'Ville', type: 'text' }, { key: 'hs_calc_document', label: 'PDF joint', type: 'text' }] },
    } as unknown as DepsMcp;
    const RELANCE = {
      name: 'relance_devis_pdf', language: 'fr', category: 'UTILITY',
      components: [{ type: 'HEADER', format: 'DOCUMENT', example: { header_url: ['https://exemple.fr/devis-temoin.pdf'] } }, { type: 'BODY', text: 'Votre devis est joint.' }],
    };
    const MOI = { userId: 'u1', autorisationId: 'aut-1' };
    for (const champ of ['ville', 'inconnu']) {
      await expect(outil.executer(deps, 't1', { template: RELANCE, document_from_field: champ }, MOI), champ).rejects.toThrow(/champ de type lien/);
    }
    await expect(outil.executer(deps, 't1', { template: MODELE, document_from_field: 'pdf_du_devis' }, MOI)).rejects.toThrow(/seulement sur un modèle à en-tête DOCUMENT/);
    expect(m.corps).toHaveLength(0);
    expect(await outil.executer(deps, 't1', { template: RELANCE, document_from_field: 'pdf_du_devis' }, MOI)).toMatchObject({ perRecipientDocument: true, document_from_field: 'pdf_du_devis' });
    expect(await outil.executer(deps, 't1', { template: RELANCE, document_from_field: 'hs_calc_document' }, MOI)).toMatchObject({ document_from_field: 'hs_calc_document' });
    expect(ecrites).toEqual(['pdf_du_devis', 'hs_calc_document'].map((key) => [trainent[1], { position: 0, source: { type: 'field', key } }]));
    expect(JSON.stringify(m.corps)).not.toMatch(/pdf_du_devis|from_field/);
    // Le modèle est chez Meta, sa source n'a pas pu s'écrire : la réponse le dit.
    panne = true;
    expect(await outil.executer(deps, 't1', { template: RELANCE, document_from_field: 'pdf_du_devis' }, MOI)).toMatchObject({ perRecipientDocument: false, document_from_field: null });
  });

  it('🔴 get_template_status dit per_recipient_document, lu sur la position 0 de la langue (lot C du 2026-12-18)', async () => {
    const m = modeles(
      { data: [{ name: 'bon_reservation', language: 'fr', status: 'APPROVED', category: 'UTILITY' }] },
      [{ id: '1', name: 'bon_reservation', language: 'fr', status: 'APPROVED', category: 'UTILITY', body: 'x', headerFormat: 'DOCUMENT', isCarousel: false, editable: true }],
    );
    m.modeles.modeles = {
      ...m.modeles.modeles,
      indices: { ...m.modeles.modeles.indices, get: async () => [{ position: 0, source: { type: 'variable' as const, key: 'document' } }] },
    };
    const { server } = app({ offres: base, modeles: m.modeles });
    const statut = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: appeler('get_template_status', { name: 'bon_reservation' }) }));
    expect(JSON.parse(statut.texte).languages).toMatchObject([{ language: 'fr', per_recipient_document: true }]);
    await server.close();
  });

  it('get_template_status rend chaque langue, le motif d’un refus et sa durée de validité ; list_templates la liste en minuscules', async () => {
    const m = modeles(
      { data: [{ name: 'commande_prete', language: 'fr', status: 'REJECTED', category: 'UTILITY', rejected_reason: 'INVALID_FORMAT' }] },
      // La liste dit ce que dit le statut (relecture de la 9g) : en retard sur lui, elle ne dirait pas de durée.
      [{ id: '1', name: 'commande_prete', language: 'fr', status: 'REJECTED', category: 'UTILITY', body: 'x', headerFormat: null, isCarousel: false, editable: true, ttlSecondes: 3_600 }],
    );
    // Le rattachement des variables (B10, livraison 7e-2) : la MÊME lecture que l'écran Modèles, langue par langue.
    const indicesLus: string[] = [];
    m.modeles.modeles = {
      ...m.modeles.modeles,
      indices: {
        ...m.modeles.modeles.indices,
        get: async (t: string, nom: string, langue: string) => {
          indicesLus.push(`${t}:${nom}:${langue}`);
          return [{ position: 1, source: { type: 'field' as const, key: 'prenom' } }];
        },
      },
    };
    const { server } = app({ offres: base, modeles: m.modeles });
    const statut = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: appeler('get_template_status', { name: 'commande_prete' }) }));
    // La durée de validité (B10, livraison 9g) : celle de la liste de list_templates, sous le nom de create_template. Et
    // le contenu que Meta a gardé (plan 2026-12-07, B2), lu dans la même liste : ici un corps seul.
    expect(JSON.parse(statut.texte)).toEqual({
      name: 'commande_prete',
      languages: [{
        language: 'fr', status: 'rejected', category: 'utility', rejectedReason: 'INVALID_FORMAT',
        paramHints: [{ position: 1, source: { type: 'field', key: 'prenom' } }],
        // Aucune position 0 : la langue n'est pas « un document par destinataire » (lot C du plan du 2026-12-18).
        per_recipient_document: false,
        message_send_ttl_seconds: 3_600, message_send_ttl_default: false,
        contenu: { corps: 'x', entete: null, pied: null, boutons: [] },
      }],
    });
    expect(indicesLus).toEqual(['t1:commande_prete:fr']);
    const liste = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: appeler('list_templates') }));
    expect(JSON.parse(liste.texte)).toEqual({ templates: [{ name: 'commande_prete', language: 'fr', category: 'utility', status: 'rejected' }], tronque: false, prix_meta: null });
    await server.close();
  });

  /**
   * 🔴 LE PRIX D'UN MESSAGE, LU DANS LA GRILLE DE META (plan 2026-11-06, la question de Johan) : la liste porte les tarifs
   * français de chaque catégorie, la création celui de SA catégorie. Par le vrai serveur MCP, comme Claude les lit.
   */
  const GRILLE: GrilleMeta = {
    id: 'g1', enVigueurLe: '2026-10-01',
    tarifs: [
      { marche: 'FR', categorie: 'marketing', palier: 0, prixMicroEur: 71_200 },
      { marche: 'FR', categorie: 'utility', palier: 0, prixMicroEur: 24_800 },
      { marche: 'FR', categorie: 'authentication', palier: 0, prixMicroEur: 24_800 },
      { marche: 'FR', categorie: 'service', palier: 0, prixMicroEur: 24_800 },
    ],
  };

  it('🔴 list_templates rend le prix de Meta par message livré en France, par catégorie, avec la date de la grille', async () => {
    const m = modeles({}, [], GRILLE);
    const { server } = app({ offres: base, modeles: m.modeles });
    const liste = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: appeler('list_templates') }));
    expect(JSON.parse(liste.texte).prix_meta).toEqual({
      marche: 'France', grille_du: '2026-10-01', devise: 'EUR', hors_taxes: true,
      par_message_livre: { marketing: 0.0712, utility: 0.0248, authentication: 0.0248, service: 0.0248 },
    });
    await server.close();
  });

  it('🔴 create_template rend le prix de SA catégorie : utility et marketing ne coûtent pas la même chose', async () => {
    const outil = OUTILS.find((o) => o.nom === 'create_template')!;
    const creer = async (category: string) => {
      const m = modeles({ id: 'tid', status: 'PENDING', category }, [], GRILLE);
      const deps = { modeles: m.modeles, couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) } } as unknown as DepsMcp;
      return (await outil.executer(deps, 't1', { template: { ...MODELE, category } }, { userId: 'u1', autorisationId: 'aut-1' })) as { prix_meta: unknown };
    };
    expect((await creer('UTILITY')).prix_meta)
      .toEqual({ categorie: 'utility', par_message_livre: 0.0248, marche: 'France', grille_du: '2026-10-01', devise: 'EUR', hors_taxes: true });
    expect((await creer('MARKETING')).prix_meta).toMatchObject({ categorie: 'marketing', par_message_livre: 0.0712 });
  });

  it('une grille illisible ne fait échouer ni la liste ni la création : le prix vaut null', async () => {
    const m = modeles({ id: 'tid', status: 'PENDING', category: 'UTILITY' }, []);
    const enPanne = { ...m.modeles, grilleMeta: async () => { throw new Error('base injoignable'); } };
    const { server } = app({ offres: base, modeles: enPanne });
    const liste = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: appeler('list_templates') }));
    expect(liste.isError).toBe(false);
    expect(JSON.parse(liste.texte).prix_meta).toBeNull();
    await server.close();
    const deps = { modeles: enPanne, couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) } } as unknown as DepsMcp;
    expect(await OUTILS.find((o) => o.nom === 'create_template')!.executer(deps, 't1', { template: MODELE }, { userId: 'u1', autorisationId: 'aut-1' }))
      .toMatchObject({ status: 'pending', prix_meta: null });
  });
});

/**
 * Envoyer un modèle à une personne (lot 13, domaine 3, livraison B), AU OUI depuis B8 (CSM, livraison 2) : l'outil prépare
 * le bouton, et le clic d'un admin envoie par le cycle de `POST /v1/sends` (`tests/mise-en-ligne-envois-individuels.test.ts`
 * prouve le corps, la clé et la reprise).
 */
describe('serveur MCP : envoyer un modèle à un contact, au oui (lot 13, domaine 3, livraison B ; CSM, B8)', () => {
  const outil = OUTILS.find((o) => o.nom === 'send_template_to_contact')!;
  const ARGS = { name: 'commande_prete', language: 'fr', phone: '+33612345678', values: ['Claire', '8412'] };
  const MOI = { userId: 'u1', autorisationId: 'aut-1' };

  it('🔴 réservé à une PERSONNE : une clé d’API, même mcp:write, ne le voit pas', () => {
    expect(outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne: null }).map((o) => o.nom)).not.toContain('send_template_to_contact');
  });

  it('🔴 il prépare le bouton au lieu d’envoyer : le oui garde le modèle, la personne, les valeurs et qui déclare l’accord', async () => {
    const { m, deps, jugements } = monterOuiIndividuel();
    const r = await outil.executer(deps, 't1', ARGS, MOI) as { go_live: { go_live_id: string; bouton: string }; recapitulatif: string[] };
    expect(r.go_live.bouton).toBe('Envoyer à 1 contact');
    expect(r.recapitulatif.join(' ')).toContain('Ce clic confirme l’accord de cette personne');
    const l = await m.store.lire('t1', r.go_live.go_live_id);
    expect(l).toMatchObject({
      etat: 'proposee', proposeePar: 'u1',
      actions: [{ type: 'modele', modele: 'commande_prete', langue: 'fr', valeurs: ['Claire', '8412'], declarePar: 'u1', telephone: '+33612345678' }],
    });
    // Jugé sans rien réserver ; l'envoi du faux LÈVE : rien n'est parti.
    expect(jugements).toHaveLength(1);
    expect(jugements[0]).not.toHaveProperty('idempotencyKey');
  });

  it('🔴 l’accord de la personne reste déclaré par le client, et la description dit que rien ne part avant le clic', () => {
    // Décision de Julien du 2026-10-25 : « si je demande d'envoyer à tel numéro, c'est le choix du client », sa
    // responsabilité. Aucun paramètre : Claude ne pose jamais la question ; le récapitulatif le dit à l'admin qui clique.
    expect(outil.description).toMatch(/consent is not a parameter/);
    expect(outil.description).toMatch(/NOTHING IS SENT BEFORE THAT CLICK/);
    expect(outil.entree.properties).not.toHaveProperty('idempotency_key');
  });

  it('🔴 le numéro est ramené au format de la fiche avant d’être gardé ; illisible, il est refusé', async () => {
    const { m, deps, jugements } = monterOuiIndividuel();
    const r = await outil.executer(deps, 't1', { ...ARGS, phone: '+33 6 12 34 56 78' }, MOI) as { go_live: { go_live_id: string } };
    expect((await m.store.lire('t1', r.go_live.go_live_id))!.actions).toMatchObject([{ telephone: '+33612345678' }]);
    await expect(outil.executer(deps, 't1', { ...ARGS, phone: 'pas un numéro' }, MOI)).rejects.toThrow(/numéro illisible/);
    expect(jugements).toHaveLength(1);
  });

  it('phone OU contact_id, une valeur non vide par variable : sinon rien n’est préparé ; le plafond coûteux refuse aussi', async () => {
    const { deps, jugements } = monterOuiIndividuel();
    await expect(outil.executer(deps, 't1', { ...ARGS, contact_id: '5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01' }, MOI)).rejects.toThrow(/phone OU par contact_id/);
    const { phone: _p, ...sansPersonne } = ARGS;
    await expect(outil.executer(deps, 't1', sansPersonne, MOI)).rejects.toThrow(/phone OU par contact_id/);
    await expect(outil.executer(deps, 't1', { ...ARGS, values: ['Claire', ''] }, MOI)).rejects.toThrow(/values/);
    expect(jugements).toHaveLength(0);
    const plein = monterOuiIndividuel({ couteuxAccepte: false });
    await expect(outil.executer(plein.deps, 't1', ARGS, MOI)).rejects.toThrow(/réessayer dans 4 s/);
    expect(plein.jugements).toHaveLength(0);
  });

  it('🔴 une valeur que Meta refuserait à l’envoi (retour à la ligne, tabulation, cinq espaces) est refusée avant', async () => {
    const { deps, jugements } = monterOuiIndividuel();
    for (const v of ['Claire\nDupont', 'Claire\tDupont', 'Claire     Dupont']) {
      await expect(outil.executer(deps, 't1', { ...ARGS, values: [v] }, MOI), v).rejects.toThrow(/retour à la ligne/);
    }
    expect(jugements).toHaveLength(0);
    // Quatre espaces passent ; le schéma annoncé dit la même règle.
    expect(await outil.executer(deps, 't1', { ...ARGS, values: ['Claire    Dupont'] }, MOI)).toMatchObject({ go_live: { bouton: 'Envoyer à 1 contact' } });
    const motif = new RegExp((outil.entree.properties.values as { items: { pattern: string } }).items.pattern);
    expect(['Claire\nDupont', 'Claire     Dupont'].map((v) => motif.test(v))).toEqual([false, false]);
    expect(motif.test('Claire    Dupont')).toBe(true);
  });

  /**
   * 🔴 LE PDF PROPRE À LA PERSONNE (lot C du plan du 2026-12-18) : jugé sur sa forme ici, téléchargé à la PRÉPARATION par le
   * oui, et seul son code attend le clic. Le détail du oui (le modèle jugé avant, le clic par le code, l'effacement) est
   * prouvé dans `tests/mise-en-ligne-envois-individuels.test.ts`.
   */
  const URL_PDF = 'https://bucket.exemple.fr/bons/4812.pdf?X-Amz-Signature=SECRET';

  it('🔴 document_url : le PDF est recopié à la préparation, sous le numéro visé ; le oui ne garde que son code et son nom', async () => {
    const { m, deps, horsCorps, recopies } = monterOuiIndividuel();
    const r = await outil.executer(deps, 't1', { ...ARGS, document_url: URL_PDF, document_filename: 'Bon 4812' }, MOI) as { go_live: { go_live_id: string }; recapitulatif: string[] };
    expect(recopies).toEqual([{ url: URL_PDF, waId: '33612345678', nom: 'Bon 4812.pdf' }]);
    expect(horsCorps).toEqual([true]);
    const l = await m.store.lire('t1', r.go_live.go_live_id);
    expect(l!.actions).toMatchObject([{ type: 'modele', document: { code: 'doc_essai', nom: 'Bon 4812.pdf' } }]);
    expect(JSON.stringify(l)).not.toContain('SECRET');
    expect(r.recapitulatif.join(' ')).toContain('avec le document « Bon 4812.pdf » en en-tête');
  });

  it('🔴 une adresse qui n’est pas https, un nom sans adresse, un nom trop long : refusés avant tout jugement et tout téléchargement', async () => {
    const { deps, jugements, recopies } = monterOuiIndividuel();
    await expect(outil.executer(deps, 't1', { ...ARGS, document_url: 'http://exemple.fr/bon.pdf' }, MOI)).rejects.toThrow(/^document_url : /);
    await expect(outil.executer(deps, 't1', { ...ARGS, document_url: 'https://exemple.fr/un bon.pdf' }, MOI)).rejects.toThrow(/^document_url : /);
    await expect(outil.executer(deps, 't1', { ...ARGS, document_filename: 'Bon 4812' }, MOI)).rejects.toThrow(/document_filename : seulement avec document_url/);
    await expect(outil.executer(deps, 't1', { ...ARGS, document_url: URL_PDF, document_filename: 'x'.repeat(101) }, MOI)).rejects.toThrow(/^document_filename : /);
    expect([jugements, recopies]).toEqual([[], []]);
    // Le schéma annonce les mêmes bornes.
    expect(outil.entree.properties.document_url).toMatchObject({ maxLength: 4096, pattern: '^https://\\S+$' });
    expect(outil.entree.properties.document_filename).toMatchObject({ maxLength: 100 });
    expect(outil.description).toMatch(/REQUIRED when the template is marked per_recipient_document/);
  });

  it('🔴 un PDF refusé au téléchargement : refusé avec son motif, aucun bouton', async () => {
    const { deps } = monterOuiIndividuel({ refusRecopie: 'le fichier n’est pas un document PDF' });
    await expect(outil.executer(deps, 't1', { ...ARGS, document_url: URL_PDF }, MOI)).rejects.toThrow('document_url : le fichier n’est pas un document PDF');
  });

  it('🔴 un scénario ne prend pas de document : il lit le sien sur la fiche', async () => {
    const { deps, jugements, recopies } = monterOuiIndividuel();
    const scenario = OUTILS.find((o) => o.nom === 'send_scenario_to_contact')!;
    await expect(scenario.executer(deps, 't1', { scenario: 'scn_relance', phone: '+33612345678', document_url: URL_PDF }, MOI)).rejects.toThrow(/document_url : seulement pour un modèle/);
    expect([jugements, recopies]).toEqual([[], []]);
  });
});

/**
 * 🔴 `write_first_message` EST RETIRÉ (décision de Julien du 2026-10-24) : un numéro relié par QR code n'écrit plus en
 * premier, l'outil ne pouvait plus jamais réussir. Ni au catalogue, ni dans la liste d'une personne connectée.
 */
describe('serveur MCP : plus d’outil pour écrire en premier', () => {
  it('🔴 write_first_message n’est plus listé, ni pour une clé, ni pour une personne', () => {
    expect(OUTILS.map((o) => o.nom)).not.toContain('write_first_message');
    expect(Object.keys(CATALOGUE_MCP)).not.toContain('write_first_message');
    for (const personne of [null, { userId: 'u1', autorisationId: 'aut-1' }]) {
      expect(outilsPour({ scopes: ['mcp:read', 'mcp:write'], personne }).map((o) => o.nom)).not.toContain('write_first_message');
    }
  });
});

/** Hors des 24 heures sur un numéro relié par QR code, `reply_in_open_window` passe par la porte (plan 2026-10-23, tâche 3). */
describe('serveur MCP : reply_in_open_window hors des 24 heures sur un numéro relié par QR code', () => {
  const surApplication = (porte: ReturnType<typeof porteEnMemoire>, lastInboundAt: string | null = '2026-09-01T09:00:00.000Z') => app({
    application: { filiere: async () => 'application', envoyer: async () => { throw new Error('aucun envoi direct attendu'); } },
    ecrirePremier: porte.ecrirePremier,
    inbox: { getConversationContext: async (id, tenant) => (tenant === 't1' && id === 'cv1' ? { waId: '33600000001', lastInboundAt, windowOpen: false } : null) },
  });

  it('🔴 le message est mis en file par la porte et le dit, sans rien envoyer ni tracer tout de suite', async () => {
    const porte = porteEnMemoire({ optIn: 'opted_in' });
    const { server, traces } = surApplication(porte);
    const c = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('reply_in_open_window', { conversation_id: 'cv1', text: 'Bonjour' }) }));
    expect(c.isError).toBe(false);
    const ligne = porte.lignes[0]!;
    expect(JSON.parse(c.texte)).toEqual({
      conversation_id: 'cv1', queued_id: ligne.id, scheduled_at: ligne.prevuLe.toISOString(),
      message: expect.stringMatching(/^message en file : il part vers 12:00 \(heure de Paris\)/),
    });
    // Le contact nous a écrit : la réponse différée part sans accord coché (décision de Julien, 2026-10-24).
    expect(porte.demandes[0]).toMatchObject({ origine: 'reponse', telephone: '33600000001', consentement: { mode: 'conversation' } });
    expect([traces.envois, traces.journal]).toEqual([[], []]);
    await server.close();
  });

  it('🔴 un contact qui ne nous a jamais écrit, même consentant : refusé avec la phrase du QR code, rien en file (2026-10-24)', async () => {
    const porte = porteEnMemoire({ optIn: 'opted_in' });
    const { server } = surApplication(porte, null);
    const c = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('reply_in_open_window', { conversation_id: 'cv1', text: 'Bonjour' }) }));
    expect(c.isError).toBe(true);
    expect(c.texte).toContain(PHRASE_PREMIER_CONTACT);
    expect([porte.lignes, porte.gestes]).toEqual([[], []]);
    await server.close();
  });
});

describe('serveur MCP : un refus dit sa cause, pas seulement sa phrase (lot 1 du CSM virtuel, B0a)', () => {
  type Rendu = { content: Array<{ type: string; text: string }>; structuredContent?: Record<string, unknown>; isError?: boolean };
  const rendu = (res: { json: <T>() => T }): Rendu => res.json<{ result: Rendu }>().result;

  it('🔴 la phrase reste le premier bloc, la cause suit dans structuredContent et, en JSON, dans le bloc suivant', async () => {
    const { server } = app();
    const r = rendu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('get_conversation', { conversation_id: 'inconnue' }) }));
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe('conversation inconnue dans cet espace');
    expect(r.structuredContent).toEqual({ code: 'not_found', message: 'conversation inconnue dans cet espace' });
    expect(JSON.parse(r.content[1]!.text)).toEqual(r.structuredContent);
    await server.close();
  });

  it('🔴 une clé hors du schéma de l’outil : invalid_args', async () => {
    const { server } = app();
    const r = rendu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('get_conversation', { conversation_id: 'cv1', inventee: 1 }) }));
    expect(r.structuredContent?.code).toBe('invalid_args');
    await server.close();
  });

  it('🔴 hors offre : plan_required, la cause fine de l’API et l’adresse de l’offre à proposer', async () => {
    const base = { offreDe: async () => ({ offre: 'base' as const, droits: DROITS.base, retourEnBaseLe: null, agence: null }) };
    const { server } = app({ offres: base });
    const r = rendu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('tag_conversation', { conversation_id: 'cv1', tags: ['chaud'] }) }));
    expect(r.structuredContent).toMatchObject({ code: 'plan_required', cause: 'plan_feature_unavailable' });
    expect(String(r.structuredContent?.action)).toMatch(/\/offre/);
    await server.close();
  });

  it('un résultat qui n’est pas un refus ne change pas de forme', async () => {
    const { server } = app();
    const r = rendu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('list_conversations') }));
    expect(r.isError).toBe(false);
    expect(r.structuredContent).toBeUndefined();
    await server.close();
  });
});

describe('serveur MCP : une écriture rend l’écran de ce qu’elle a fait (lot 1 du CSM virtuel, B0b)', () => {
  it('🔴 le résultat d’abord, inchangé, puis l’adresse de son écran ; une lecture n’en a pas', async () => {
    const { server } = app();
    const ecrit = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('tag_conversation', { conversation_id: 'cv1', tags: ['chaud'] }) });
    const blocs = ecrit.json<{ result: { content: Array<{ text: string }>; isError: boolean } }>().result;
    expect(blocs.isError).toBe(false);
    expect(JSON.parse(blocs.content[0]!.text)).toMatchObject({ conversation_id: 'cv1' });
    expect(JSON.parse(blocs.content[1]!.text)).toEqual({ ecran: adresseEcran('/inbox?c=cv1') });
    const lu = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('list_conversations') });
    expect(lu.json<{ result: { content: unknown[] } }>().result.content).toHaveLength(1);
    await server.close();
  });

  it('🔴 un écran qui ne se calcule pas ne fait jamais d’une écriture faite un échec : elle revient sans écran', async () => {
    const etiqueter = OUTILS.find((o) => o.nom === 'tag_conversation')!;
    const ecranDOrigine = etiqueter.ecran;
    etiqueter.ecran = () => { throw new Error('écran impossible'); };
    try {
      const { server, traces } = app();
      const ecrit = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('tag_conversation', { conversation_id: 'cv1', tags: ['chaud'] }) });
      const blocs = ecrit.json<{ result: { content: Array<{ text: string }>; isError: boolean } }>().result;
      expect(blocs.isError).toBe(false);
      expect(JSON.parse(blocs.content[0]!.text)).toMatchObject({ conversation_id: 'cv1' });
      expect(blocs.content.some((b) => b.text.includes('"ecran"'))).toBe(false);
      expect(traces.poses).toHaveLength(1);
      await server.close();
    } finally {
      etiqueter.ecran = ecranDOrigine;
    }
  });
});

describe('serveur MCP : chaque écriture réussie laisse sa trace au journal d’audit (lot 1 du CSM virtuel, B0c)', () => {
  type Ligne = { tenant: string; actor: { userId: string | null }; action: string; target: unknown; detail: unknown };
  const journalEnMemoire = () => {
    const lignes: Ligne[] = [];
    const journal: CablageMcp['journal'] = async (tenant, actor, action, target, detail) => { lignes.push({ tenant, actor, action, target, detail }); };
    return { lignes, journal };
  };

  it('🔴 une écriture par clé d’API : l’outil, la clé, l’écran ; jamais les arguments', async () => {
    const { lignes, journal } = journalEnMemoire();
    const { server } = app({ journal });
    await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('tag_conversation', { conversation_id: 'cv1', tags: ['chaud'] }) });
    expect(lignes).toEqual([{
      tenant: 't1', actor: { userId: null, email: null }, action: 'mcp.ecriture', target: { kind: 'outil', id: 'tag_conversation' },
      // L'accès (lot J2) : l'identifiant de la clé, jamais son secret.
      detail: { via: 'mcp', par: 'cle_api', acces: 'k1', ecran: '/inbox?c=cv1' },
    }]);
    expect(JSON.stringify(lignes)).not.toContain('chaud');
    await server.close();
  });

  it('🔴 le détail qu’un outil déclare (`detailTrace`) entre dans la trace, sans écraser les marques du serveur', async () => {
    const etiqueter = OUTILS.find((o) => o.nom === 'tag_conversation')!;
    etiqueter.detailTrace = () => ({ mode: 'essai', par: 'usurpe', via: 'usurpe' });
    try {
      const { lignes, journal } = journalEnMemoire();
      const { server } = app({ journal });
      await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('tag_conversation', { conversation_id: 'cv1', tags: ['chaud'] }) });
      expect(lignes[0]!.detail).toEqual({ mode: 'essai', via: 'mcp', par: 'cle_api', acces: 'k1', ecran: '/inbox?c=cv1' });
      await server.close();
    } finally {
      delete etiqueter.detailTrace;
    }
  });

  it('🔴 une lecture, ou une écriture refusée, ne laisse rien', async () => {
    const { lignes, journal } = journalEnMemoire();
    const { server } = app({ journal });
    await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('list_conversations') });
    await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('tag_conversation', { conversation_id: 'inconnue', tags: ['x'] }) });
    expect(lignes).toEqual([]);
    await server.close();
  });

  it('🔴 un journal en panne ne fait pas croire que l’écriture n’a pas eu lieu', async () => {
    const { server, traces } = app({ journal: async () => { throw new Error('base indisponible'); } });
    const c = contenu(await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_TOUT), payload: appeler('tag_conversation', { conversation_id: 'cv1', tags: ['chaud'] }) }));
    expect(c.isError).toBe(false);
    expect(traces.poses).toHaveLength(1);
    await server.close();
  });
});

describe('serveur MCP : un outil qui rend des blocs (B10, livraison 2c)', () => {
  const CONV = '00000000-0000-4000-8000-0000000000c1';
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
  const avecPhoto = {
    messagesApi: { message: async () => ({ id: 'wamid.photo', idInterne: '00000000-0000-4000-8000-0000000000e1', conversationId: CONV, media: { mimeType: 'image/png', filename: null, expired: false } }) },
    lireImageRecue: async () => ({ bytes: PNG, mime: 'image/png' }),
  } as unknown as Partial<CablageMcp>;

  it('🔴 une image part en bloc image, tel quel, et non en texte sérialisé ; les rappels de l’espace la suivent', async () => {
    const suspendu = {
      abonnementId: 'sub_1', etat: 'suspendu' as const, finPrevueLe: null, coupureLe: null,
      finiLe: new Date('2026-10-06T15:14:51Z'), liberationLe: new Date('2026-10-13T15:14:51Z'), libereLe: null,
    };
    const { server } = app({ ...avecPhoto, numero: { ...mcpNumeroInerte.numero, abonnement: async () => suspendu } });
    const res = await server.inject({ method: 'POST', url: '/mcp', ...auth(CLE_LECTURE), payload: appeler('get_message_media', { conversation_id: CONV, message_id: 'wamid.photo' }) });
    const r = res.json<{ result: { content: Array<Record<string, unknown>>; isError: boolean } }>().result;
    expect(r.isError).toBe(false);
    expect(r.content[0]).toEqual({ type: 'image', data: PNG.toString('base64'), mimeType: 'image/png' });
    expect(r.content).toHaveLength(2);
    expect(r.content[1]).toMatchObject({ type: 'text', text: expect.stringMatching(/resubscribe_number/) });
    await server.close();
  });
});

describe('serveur MCP : par où l’appel arrive, passé à l’outil (parité des deux CSM, lot 5)', () => {
  it('🔴 l’outil reçoit via : csm pour le CSM de la console, mcp sinon ; une attestation en dérive son origine', async () => {
    // Des dépendances muettes : chaque appel rend une promesse de rien (les rappels des réponses en lisent).
    const bouchon = (): unknown => new Proxy(function () {} as never, {
      get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
      apply: () => Promise.resolve(null),
    });
    const outil = OUTILS.find((o) => o.nom === 'resume_shopify_store')!;
    const reel = outil.executer;
    const vus: unknown[] = [];
    outil.executer = async (_d, _t, _a, _p, via) => { vus.push(via); return { resumed: false }; };
    try {
      for (const via of ['csm', undefined] as const) {
        const ctx = {
          tenantId: 't', scopes: ['mcp:read', 'mcp:write'], personne: { userId: 'u', autorisationId: null }, acces: 'csm:s',
          ...(via === undefined ? {} : { via }),
        };
        await traiterMessage(bouchon() as DepsMcp, ctx, {
          jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'resume_shopify_store', arguments: {} },
        });
      }
    } finally {
      outil.executer = reel;
    }
    expect(vus).toEqual(['csm', 'mcp']);
  });
});

describe('serveur MCP : wait_for_messages, l’attente du prochain message (plan 2026-12-27)', () => {
  /** L'attente vue du serveur : ce que l'outil lui passe. */
  function avecAttente() {
    const appels: Array<{ tenant: string; acces: string; entree: unknown }> = [];
    const { server } = app({
      attente: {
        attendre: async (tenant, acces, entree) => {
          appels.push({ tenant, acces, entree });
          return { messages: [], cursor: 'w1.x', more: false, suite: 'Rien de nouveau.' };
        },
      },
    });
    return { server, appels };
  }
  const envoyer = (server: ReturnType<typeof app>['server'], cle: string, payload: unknown) =>
    server.inject({ method: 'POST', url: '/mcp', ...auth(cle), payload: payload as never });

  it('une clé en lecture seule le voit et l’appelle : l’espace, l’accès et les filtres vont à l’attente', async () => {
    const { server, appels } = avecAttente();
    const liste = await envoyer(server, CLE_LECTURE, rpc('tools/list'));
    expect(liste.json<{ result: { tools: Array<{ name: string }> } }>().result.tools.map((t) => t.name)).toContain('wait_for_messages');
    const res = await envoyer(server, CLE_LECTURE, appeler('wait_for_messages', {
      conversation_id: 'cv1', a_traiter: true, since: '2026-12-27T10:00:00+01:00',
    }));
    expect(contenu(res).isError).toBe(false);
    expect(JSON.parse(contenu(res).texte)).toMatchObject({ messages: [], cursor: 'w1.x', more: false });
    // L'accès est celui de la clé : c'est lui qui borne à une attente à la fois.
    expect(appels).toEqual([{
      tenant: 't1', acces: 'k2',
      entree: { cursor: undefined, depuis: new Date('2026-12-27T09:00:00.000Z'), conversationId: 'cv1', aTraiter: true },
    }]);
    // Deux clés du même espace n'ont pas le même accès.
    await envoyer(server, CLE_TOUT, appeler('wait_for_messages', { cursor: 'w1.x' }));
    expect(appels[1]).toEqual({ tenant: 't1', acces: 'k1', entree: { cursor: 'w1.x' } });
    await server.close();
  });

  it('🔴 un fil inconnu de l’espace est refusé avant toute attente', async () => {
    const { server, appels } = avecAttente();
    const res = await envoyer(server, CLE_TOUT, appeler('wait_for_messages', { conversation_id: 'cv-d-un-autre-espace' }));
    expect(contenu(res).isError).toBe(true);
    expect(contenu(res).texte).toMatch(/conversation inconnue/);
    expect(appels).toEqual([]);
    await server.close();
  });

  it('refuse un paramètre hors de son schéma', async () => {
    const { server, appels } = avecAttente();
    const res = await envoyer(server, CLE_TOUT, appeler('wait_for_messages', { limit: 5 }));
    expect(contenu(res).texte).toMatch(/^paramètre inconnu : limit \(wait_for_messages accepte /);
    expect(appels).toEqual([]);
    await server.close();
  });

  it('list_conversations appelé avec since dit que l’attente existe, et seulement alors', async () => {
    const { server } = app();
    const avec = JSON.parse(contenu(await envoyer(server, CLE_TOUT, appeler('list_conversations', { since: '2026-12-27T00:00:00+01:00' }))).texte) as { tip?: string };
    expect(avec.tip).toContain('wait_for_messages');
    const sans = JSON.parse(contenu(await envoyer(server, CLE_TOUT, appeler('list_conversations'))).texte) as { tip?: string };
    expect(sans).not.toHaveProperty('tip');
    await server.close();
  });
});
