import { describe, it, expect, vi } from 'vitest';
import type { NeeDe } from '../src/crm/contact-store.pg';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { sha256Hex } from '../src/lib/signature';
import { verdictLigne, type IdempotencyClaim } from '../src/api/idempotency-store.pg';
import { empreinteCorps } from '../src/api/idempotence';
import { formaterSuiviEnvoi } from '../src/api/suivi-envoi';
import { nomDuMessageRcs, PREFIXE_ENVOI_API } from '../src/api/cible-rcs';
import { appliquerConsentement, type IssueConsentement } from '../src/api/consentement';
import type { ApiKeyLookup } from '../src/auth/api-key-store.pg';
import type { PoolClient } from 'pg';
import type { V1SendsRouteDeps } from '../src/http/v1-sends';
import {
  COMPTEUR_ENVOI_REFUSE,
  jugerCible,
  lancerEnvoiPublic,
  type CreationEnvoiPublic,
  type DepsEnvoiPublic,
  type OptionsEnvoiPublic,
  type ResultatEnvoiPublic,
} from '../src/api/envoi-public';
import { envoyerShopify, type EnvoiShopify } from '../src/shopify/envoi';
import { envoyerPourWorkflow, type EnvoiWorkflow } from '../src/hubspot-workflow/envoi';
import { servirLigneHubspot, type DepsCircuitHubspot } from '../src/hubspot/circuit';
import type { BuiltRecipient, ChampsFiche, ContactEnvoi } from '../src/campaign/build';
import type { EnvoiApiBrut } from '../src/campaign/store.pg';
import type { ClesFiche, ModeCreation } from '../src/api/fiche';
import { modeleLuDe, verdictModele, type LectureModele } from '../src/api/modele-envoi';
import { catalogueTemplates } from '../src/http/v1-catalogues';
import type { TemplateSummary } from '../src/meta/templates';
import { lienTraceAvecJeton } from '../src/links/rewrite';
import type { WorkflowGraph, WorkflowNode } from '../src/workflow/graph';
import { cleApiDeTest, aucunJetonOauth, aucunClient, aucunNumeroGele } from './aide/cle-api';
import { contactsV1Muets } from './aide/contacts-v1';
import { MESSAGE_NUMERO_DELIE, MESSAGE_NUMERO_SUSPENDU, MESSAGE_NUMERO_GELE } from '../src/meta/numero-delie';
import { CreditWhatsappRefus, MESSAGE_REFUS_CREDIT } from '../src/credit-whatsapp/refus';
import { offresToutOuvert } from './gardes';
import { DROITS } from '../src/offres/offres';

/**
 * `POST /v1/sends` ET `GET /v1/sends/{sendId}` (spec 2026-09-24, § 3 et § 9).
 *
 * 🔴 LES TROIS DÉFAUTS DE LA SPEC ONT ICI LEUR TEST DE ROUTE, vérifié dans les deux sens : un contact bloqué
 * perdu en silence (1), l'API qui accepte ce que la console refuse (2), une cible `node` jugée sur le TYPE du
 * bloc au lieu de ce qu'il envoie en premier (3).
 *
 * ⚠️ Les cas de l'ancienne version de ce fichier sont conservés sous le nouveau contrat : destinataires
 * désignés par leur fiche (plus de chaînes nues), `out_of_window` devenu `window_closed`, `createMissing`
 * disparu (la création dépend de l'ouverture), `exigeFenetre24h` remplacé par `ouvertureApi` (ses cas vivent
 * dans `tests/ouverture-api.test.ts`).
 *
 * ⚠️ LES FICHES PORTENT DES IDENTIFIANTS AU FORMAT D'UN VRAI (`C1`…`C5`) : chaque destinataire passe par
 * `schemaClesFiche` (lot 1), dont `contactId` est un GUID. Un « c1 » serait écarté `invalid_recipient` avant
 * même d'atteindre la résolution, et presque tous les cas ci-dessous deviendraient verts ou rouges pour une
 * autre raison que la leur.
 *
 * ⚠️ LE CONSENTEMENT PASSE PAR LE VRAI `appliquerConsentement` (lot 1), sur un double du dépôt qui porte la
 * MÊME garde que `ecrireConsentementParId` : un `opted_in` ne lève jamais un STOP. C'est ce qui permet de
 * figer ici qu'un STOP ne se lève pas par un envoi, écritures et journal compris.
 */
class FakeApiKeys implements ApiKeyLookup {
  private readonly byHash = new Map<string, { id: string; tenantId: string; scopes: string[] }>();
  add(raw: string, rec: { id: string; tenantId: string; scopes: string[] }) { this.byHash.set(sha256Hex(raw), rec); return this; }
  async findActiveByHash(hash: string) { return this.byHash.get(hash) ?? null; }
  async touchLastUsed() {}
}
const SEND_KEY = cleApiDeTest('envoi');
const NOSCOPE_KEY = cleApiDeTest('sans_scope');
const C1 = '11111111-1111-4111-8111-000000000001';
const C2 = '11111111-1111-4111-8111-000000000002';
const C3 = '11111111-1111-4111-8111-000000000003';
const C4 = '11111111-1111-4111-8111-000000000004';
const C5 = '11111111-1111-4111-8111-000000000005';

const PHONE = (n: number): string => `+3361234500${n}`;
const fiche = (id: string, n: number, over: Partial<ContactEnvoi> = {}): ContactEnvoi => ({
  id, phone_e164: PHONE(n), bsuid: null, profile_name: null, fields: {}, optInStatus: 'opted_in', bloque: false, rcsDesabonne: false, ...over,
});
const noeud = (id: string, type: WorkflowNode['type'], data: Record<string, unknown> = {}): WorkflowNode => ({ id, type, position: { x: 0, y: 0 }, data });

const G_TEMPLATE: WorkflowGraph = { nodes: [noeud('t', 'template', { templateName: 'promo' })], edges: [] };
const G_SESSION: WorkflowGraph = { nodes: [noeud('q', 'quick_message', { body: 'Bonjour' })], edges: [] };
const G_RCS: WorkflowGraph = { nodes: [noeud('r', 'rcs_message', { text: 'Carte' })], edges: [] };
/** Le bloc d'ouverture porte les champs choisis dans la console (`data.variables`), pour les deux variables ou la première. */
const CHAMPS_DU_BLOC = [{ position: 1, source: { type: 'field', key: 'prenom' } }, { position: 2, source: { type: 'field', key: 'dossier' } }];
const G_SOURCES: WorkflowGraph = { nodes: [noeud('t', 'template', { templateName: 'jour_10', variables: CHAMPS_DU_BLOC })], edges: [] };
const G_SOURCES_PARTIEL: WorkflowGraph = { nodes: [noeud('t', 'template', { templateName: 'jour_10', variables: CHAMPS_DU_BLOC.slice(0, 1) })], edges: [] };
const SCENARIOS: Record<string, WorkflowGraph> = {
  scn_template: G_TEMPLATE, scn_session: G_SESSION, scn_rcs: G_RCS, scn_vide: { nodes: [], edges: [] },
  scn_sources: G_SOURCES, scn_sources_partiel: G_SOURCES_PARTIEL,
};
/**
 * Les cibles `node` : `nod_<id du bloc>`.
 *
 * ⚠️ `debut` PRÉCÈDE la condition, et il est là pour le test du défaut 3 : sans lui, `cond` serait l'ENTRÉE
 * du scénario, et « juger depuis l'entrée » rendrait le même verdict que « juger depuis le bloc visé ». Un
 * template en entrée fait diverger les deux (l'entrée ouvre par un template, le bloc par un message de session).
 */
const G_NODES: WorkflowGraph = {
  nodes: [
    noeud('debut', 'template', { templateName: 'accueil' }),
    noeud('cond', 'condition'),
    noeud('qm', 'quick_message', { body: 'On en parle ?' }),
    noeud('rcs', 'rcs_message', { text: 'Carte' }),
    noeud('tpl', 'template', { templateName: 'relance' }),
    noeud('attente', 'wait', { seconds: 60 }),
    noeud('tpl2', 'template', { templateName: 'rappel' }),
  ],
  edges: [
    { id: 'e0', source: 'debut', target: 'cond' },
    { id: 'e1', source: 'cond', target: 'qm', sourceHandle: 'true' },
    { id: 'e2', source: 'attente', target: 'tpl2' },
  ],
};

interface Monde {
  fiches: Map<string, ContactEnvoi>;
  /** wa_id -> fenêtre ouverte. Absent = fermée. */
  fenetre: Map<string, boolean>;
  modele: LectureModele;
  /** L'en-tête DOCUMENT du modèle visé : `null` (le défaut) = il n'en a pas ; sinon marqué ou non « document par destinataire ». */
  entete: { parDestinataire: boolean } | null;
  /** Ce que le téléchargement du PDF d'un destinataire rend. */
  telechargement: { octets: Buffer; mime: string } | { refus: string };
  /** `false` : toutes les places de téléchargement de la copie sont prises. */
  places: boolean;
}

/** Le client de transaction que les faux dépôts passent à la confirmation : opaque, aucun faux ne le lit. */
const TX_FACTICE = {} as PoolClient;

const statutDe = (resultat: ResultatEnvoiPublic): number | null => 'statut' in resultat ? resultat.statut : null;

/** Le dépôt et le magasin d'idempotence se surchargent membre par membre. */
type Surcharges = Partial<Omit<DepsEnvoiPublic, 'repo' | 'idempotence'>> & {
  repo?: Partial<DepsEnvoiPublic['repo']>; idempotence?: Partial<DepsEnvoiPublic['idempotence']>;
};

function app(over: Surcharges = {}, monde: Partial<Monde> = {}) {
  const { repo: surRepo, idempotence: surIdempotence, ...reste } = over;
  const m: Monde = {
    fiches: new Map([[C1, fiche(C1, 1)], [C2, fiche(C2, 2)]]),
    fenetre: new Map([['33612345001', true], ['33612345002', true]]),
    modele: { statut: 'approuve', categorie: 'utility', variables: 0 },
    entete: null,
    telechargement: { octets: Buffer.from('%PDF-1.7 bon'), mime: 'application/pdf' },
    places: true,
    ...monde,
  };
  const cap = {
    sends: [] as Array<{ input: CreationEnvoiPublic; recipients: BuiltRecipient[] }>,
    enqueued: [] as Array<{ id: string; rate: number | null }>,
    resolutions: [] as Array<{ cles: ClesFiche; creer: ModeCreation; neeDe?: NeeDe }>,
    /** Chaque demande d'écriture de consentement qui atteint le dépôt, écrite ou non. */
    consentements: [] as Array<{ contactId: string; consent: 'opted_in' | 'opted_out'; source: string; lecturesAvant: number }>,
    /** Ce que le dépôt a VRAIMENT écrit. */
    ecritures: [] as Array<{ contactId: string; consent: 'opted_in' | 'opted_out' }>,
    /** Les lignes du journal d'audit. */
    audits: [] as Array<{ action: string; contactId: string }>,
    lectures: 0,
    fenetresDemandees: [] as string[][],
    champsFiche: [] as Array<{ tx: unknown; tenant: string; contactId: string; champs: ChampsFiche }>,
    /** Le PDF d'un destinataire : ce qui a été téléchargé (adresse, borne), rangé (espace, numéro, nom), et les places. */
    telechargements: [] as Array<{ url: string; plafond: number | undefined }>,
    depots: [] as Array<{ tenantId: string; waId: string; nom: string; taille: number }>,
    places: { prises: 0, rendues: 0 },
    lecturesEntete: 0,
  };
  const idem = new Map<string, { hash: string; jeton?: string; sendId?: string; response?: unknown }>();
  const keys = new FakeApiKeys()
    .add(SEND_KEY, { id: 'k1', tenantId: 't1', scopes: ['sends:create'] })
    .add(NOSCOPE_KEY, { id: 'k2', tenantId: 't1', scopes: ['contacts:write'] });

  /** Double du dépôt : la MÊME règle que `PgContactStore.ecrireConsentementParId` (lot 1). */
  const ecrireConsentementParId = async (_t: string, id: string, statut: 'opted_in' | 'opted_out', source: string): Promise<IssueConsentement> => {
    cap.consentements.push({ contactId: id, consent: statut, source, lecturesAvant: cap.lectures });
    const f = m.fiches.get(id);
    if (!f) return 'absente';
    if (f.optInStatus === statut) return 'inchange';
    if (statut === 'opted_in' && f.optInStatus === 'opted_out') return 'refuse';
    f.optInStatus = statut;
    cap.ecritures.push({ contactId: id, consent: statut });
    return 'change';
  };

  const sends: DepsEnvoiPublic = {
    resolveScenario: async (_t, ref) => {
      if (ref === 'Ambigu') return { ok: false, reason: 'ambiguous', matches: [{ id: 'a', name: 'Ambigu', graph: G_TEMPLATE }, { id: 'b', name: 'Ambigu', graph: G_TEMPLATE }] };
      const graph = SCENARIOS[ref];
      return graph ? { ok: true, value: { id: `wf-${ref}`, name: ref, graph } } : { ok: false, reason: 'not_found' };
    },
    resolveNode: async (_t, code) => {
      const id = code.replace(/^nod_/, '');
      return G_NODES.nodes.some((n) => n.id === id)
        ? { ok: true, value: { workflowId: 'wf-nodes', nodeId: id, label: `Bloc ${id}`, graph: G_NODES } }
        : { ok: false, reason: 'not_found' };
    },
    lireModele: async () => m.modele,
    inbox: {
      getWindowOpenByWaIds: async (_t, waIds) => { cap.fenetresDemandees.push(waIds); return new Map(waIds.map((w) => [w, m.fenetre.get(w) === true])); },
    },
    repo: {
      getTenantPhoneNumberId: async () => 'pn-default',
      phoneNumberBelongsToTenant: async (pn) => pn === 'pn-mine',
      listContactsPourEnvoiApi: async (_t, ids) => {
        cap.lectures += 1;
        return ids.flatMap((id) => { const f = m.fiches.get(id); return f ? [{ ...f }] : []; });
      },
      // Comme la vraie transaction : la campagne n'existe que si la confirmation (le scellement) l'accepte.
      createWithRecipientsSiConfirme: async (input, recipients, confirmer) => {
        if (!(await confirmer(TX_FACTICE, 'camp1'))) return null;
        cap.sends.push({ input, recipients });
        return { campaignId: 'camp1', recipientCount: recipients.length };
      },
      lireEnvoiApi: async () => null,
      // Ce que l'option `champsFiche` écrit, et sous quelle transaction (le faux `tx` de la création).
      ecrireChampsFiche: async (tx, tenant, contactId, champs) => { cap.champsFiche.push({ tx, tenant, contactId, champs }); },
      ...surRepo,
    },
    numerosDelies: {
      estDelie: async () => false,
    },
    numerosSuspendus: { estSuspendu: async () => false },
    numerosGeles: { estGele: async () => false },
    // Aucun numéro sur le Crédit WhatsApp : la garde ne refuse rien (l'hypothèse des cas qui n'en parlent pas).
    creditWhatsapp: { refusAvantEffets: async () => null, refusPourMessage: async () => null },
    // Les modèles du mois sans limite (lot 6) : un espace Pro, l'hypothèse des cas qui ne parlent pas d'offre.
    modelesDuMois: { etatDuMois: async () => null },
    offres: offresToutOuvert,
    /** Double de la résolution du lot 1 : par contactId, numéro ou BSUID ; crée sur un numéro si on le demande. */
    resoudreFiche: async (tenant, cles, o) => {
      cap.resolutions.push({ cles, creer: o.creer, ...(o.neeDe ? { neeDe: o.neeDe } : {}) });
      if (tenant !== 't1') return { ok: false, code: 'unknown_contact' };
      if (!cles.contactId && !cles.externalId && !cles.phone && !cles.bsuid) return { ok: false, code: 'invalid_recipient' };
      if (cles.phone !== undefined && !/^\+\d{8,15}$/.test(cles.phone)) return { ok: false, code: 'invalid_phone' };
      const toutes = [...m.fiches.values()];
      const trouvees = new Set<string>();
      if (cles.contactId) {
        if (!m.fiches.has(cles.contactId)) return { ok: false, code: 'unknown_contact' };
        trouvees.add(cles.contactId);
      }
      const parTel = cles.phone ? toutes.find((f) => f.phone_e164 === cles.phone) : undefined;
      if (parTel) trouvees.add(parTel.id);
      const parBsuid = cles.bsuid ? toutes.find((f) => f.bsuid === cles.bsuid) : undefined;
      if (parBsuid) trouvees.add(parBsuid.id);
      // L'identifiant externe : la fiche C1 porte `crm-7781` (le double ne connaît que celui-là).
      if (cles.externalId === 'crm-7781' && m.fiches.has(C1)) trouvees.add(C1);
      if (trouvees.size > 1) return { ok: false, code: 'identity_conflict' };
      const [id] = [...trouvees];
      if (id) return { ok: true, contactId: id, cree: false };
      if (o.creer === 'jamais' || !cles.phone) return { ok: false, code: 'unknown_contact' };
      const neuf = `n${m.fiches.size + 1}`;
      m.fiches.set(neuf, { ...fiche(neuf, 0), phone_e164: cles.phone, optInStatus: 'unknown' });
      return { ok: true, contactId: neuf, cree: true };
    },
    // Le VRAI `appliquerConsentement` du lot 1, comme le câblage de production (`depsConsentementDe`).
    appliquerConsentement: (tenant, contactId, consent, source) => appliquerConsentement(
      {
        ecrireConsentementParId,
        audit: async (_t, _acteur, action, cible) => { cap.audits.push({ action, contactId: cible.id }); },
      },
      tenant, contactId, consent, source,
    ),
    enqueue: async (id, _t, _n, rate) => { cap.enqueued.push({ id, rate }); },
    idempotence: {
      // Le MÊME verdict que le magasin : c'est sa fonction pure qui décide.
      claim: async (_t, key, empreinte): Promise<IdempotencyClaim> => {
        const ligne = idem.get(key);
        if (!ligne) { const jeton = `jeton-${key}`; idem.set(key, { hash: empreinte, jeton }); return { claimed: true, jeton }; }
        return verdictLigne({ send_id: ligne.sendId ?? null, response: ligne.response ?? null, request_hash: ligne.hash }, empreinte);
      },
      // Comme le vrai magasin : seul le porteur du jeton voit sa pose, la scelle ou la libère.
      possede: async (_t, key, jeton) => { const l = idem.get(key); return l?.jeton === jeton && l.sendId === undefined; },
      complete: async (_t, key, jeton, sendId, response) => {
        const l = idem.get(key);
        if (l?.jeton !== jeton || l.sendId !== undefined) return false;
        l.sendId = sendId; l.response = response;
        return true;
      },
      release: async (_t, key, jeton) => { const l = idem.get(key); if (l?.jeton === jeton && l.sendId === undefined) idem.delete(key); },
      ...surIdempotence,
    },
    // La cible `rcsMessage` (lot 3) : un seul message dans la bibliothèque, un agent RCS actif.
    rcs: {
      messages: {
        getByName: async (_t, nom) => (nom === 'relance-panier'
          ? { name: 'relance-panier', content: { kind: 'text', text: 'Votre commande {{commande}} est prête' } }
          : null),
      },
      agents: {
        agentIdForTenant: async () => 'agent-1',
      },
    },
    // Le PDF propre à un destinataire (plan du 2026-12-18) : par défaut le modèle n'a pas d'en-tête Document.
    documents: {
      enteteDocument: async () => { cap.lecturesEntete += 1; return m.entete; },
      recopie: {
        lireFichier: async () => null,
        telecharger: async (url, plafond) => { cap.telechargements.push({ url, plafond }); return m.telechargement; },
        deposer: async (e) => { cap.depots.push({ tenantId: e.tenantId, waId: e.waId, nom: e.nom, taille: e.octets.length }); return 'doc_0123456789abcdef0123456789abcdef'; },
      },
      places: {
        prendre: () => {
          if (!m.places) return null;
          cap.places.prises += 1;
          return () => { cap.places.rendues += 1; };
        },
      },
    },
    sleep: async () => {}, // pas de temporisation réelle dans les tests de retry
    ...reste,
  };
  // Le module `/v1/contacts` n'est pas appelé ici : le double muet du lot 1 suffit à le monter.
  return { server: buildServer({ queue: new FakeQueue(), v1: { apiKeys: keys, oauth: aucunJetonOauth, clients: aucunClient, gelNumeros: aucunNumeroGele, contacts: contactsV1Muets(), sends } }), cap, idem, m, sends };
}

const H = (key: string, idemKey?: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, ...(idemKey ? { 'idempotency-key': idemKey } : {}) } });
const envoyer = (server: ReturnType<typeof app>['server'], payload: object, idemKey?: string, key = SEND_KEY) =>
  server.inject({ method: 'POST', url: '/v1/sends', ...H(key, idemKey), payload });

const TPL = { target: { template: { name: 'confirmation', language: 'fr' } } };
const SCN = (ref: string) => ({ target: { scenario: ref }, category: 'utility' as const });
const NODE = (code: string) => ({ target: { node: code }, category: 'utility' as const });
interface Rapport { sendId: string; opening: string; recipientCount: number; created: number; matched: number; skipped: Array<{ index: number; reason: string }>; skippedTotal: number }

describe('POST /v1/sends : cible template', () => {
  it('201 : catégorie LUE CHEZ META, ouverture whatsapp_template, campagne créée puis enfilée', async () => {
    const { server, cap } = app({}, { modele: { statut: 'approuve', categorie: 'marketing', variables: 0 } });
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-tpl');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ sendId: 'camp1', opening: 'whatsapp_template', recipientCount: 1, created: 0, matched: 1, skipped: [], skippedTotal: 0 });
    expect(cap.sends[0]!.input).toMatchObject({ category: 'marketing', templateName: 'confirmation', templateLanguage: 'fr', name: '[API] confirmation', phoneNumberId: 'pn-default' });
    expect(cap.sends[0]!.recipients.map((r) => r.toE164)).toEqual([PHONE(1)]);
    expect(cap.enqueued).toEqual([{ id: 'camp1', rate: null }]);
    await server.close();
  });

  it('🔴 elle ne transmet AUCUN choix de relance, et c’est ce qui lui garde la règle d’avant (0165)', async () => {
    // `insertCampaignRow` pose `reessai_par_campagne` sur `input.reessayer !== undefined` : ajouter
    // `reessayer: true` ici par symétrie avec la console ferait relancer chaque échec de l'API.
    const { server, cap } = app();
    await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-relance');
    expect(Object.keys(cap.sends[0]!.input)).not.toContain('reessayer');
    await server.close();
  });

  it('🔴 défaut 2 : un template absent ou non approuvé -> 404 template_not_found, RIEN n’est créé', async () => {
    const { server, cap } = app({}, { modele: { statut: 'absent' } });
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-absent');
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'template_not_found' });
    expect(cap.sends).toHaveLength(0);
    expect(cap.resolutions).toHaveLength(0);
    await server.close();
  });

  it('catégorie illisible chez Meta -> 422 template_category_unknown, jamais « utility » par défaut', async () => {
    const { server, cap } = app({}, { modele: { statut: 'illisible' } });
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-illisible');
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'template_category_unknown' });
    expect(cap.sends).toHaveLength(0);
    await server.close();
  });

  it('⚠️ catégorie LUE mais non envoyable (authentication) -> 422 qui la nomme, sans inviter à réessayer', async () => {
    const { server, cap } = app({}, { modele: { statut: 'categorie_non_admise', categorie: 'authentication' } });
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-auth');
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'template_category_unknown' });
    expect(res.json<{ error: string }>().error).toContain('authentication');
    expect(res.json<{ error: string }>().error).not.toMatch(/réessayez/);
    expect(cap.sends).toHaveLength(0);
    await server.close();
  });

  it('une `category` envoyée sur un template -> 400 invalid_body : elle est lue chez Meta', async () => {
    const { server } = app();
    const res = await envoyer(server, { ...TPL, category: 'utility', recipients: [{ contactId: C1 }] }, 'i-cat');
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'invalid_body' });
    expect(res.json<{ error: string }>().error).toContain('category');
    await server.close();
  });

  it('🔴 params malformé -> 400 déterministe, jamais un 500', async () => {
    const { server, cap } = app();
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }], params: [{ position: 1, source: { key: 'prenom' } }] }, 'i-params-ko');
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'invalid_body' });
    expect(cap.sends).toHaveLength(0);
    await server.close();
  });
});

describe('POST /v1/sends : cible scénario', () => {
  it('un scénario qui ouvre par un template : 201, ouverture whatsapp_template, workflowId', async () => {
    const { server, cap } = app();
    const res = await envoyer(server, { ...SCN('scn_template'), recipients: [{ contactId: C1 }] }, 'i-scn');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ opening: 'whatsapp_template', recipientCount: 1 });
    expect(cap.sends[0]!.input).toMatchObject({ workflowId: 'wf-scn_template', category: 'utility', name: '[API] scn_template' });
    expect(cap.sends[0]!.input.startNodeId).toBeUndefined();
    await server.close();
  });

  /**
   * 🔴 FIGÉ SUR SON OUVERTURE, COMME UNE CAMPAGNE DE LA CONSOLE (B10, livraison 9d) : l'ouverture du graphe que la résolution
   * a jugé part avec la campagne, que le moteur comparera au départ de chaque destinataire. Ni un modèle ni un bloc n'en
   * portent.
   */
  it('🔴 un scénario part figé sur son ouverture (un modèle, ou un message RCS) ; un modèle ou un bloc, non', async () => {
    const { server, cap } = app();
    await envoyer(server, { ...SCN('scn_template'), recipients: [{ contactId: C1 }] }, 'i-fige-tpl');
    await envoyer(server, { ...SCN('scn_rcs'), recipients: [{ contactId: C1 }] }, 'i-fige-rcs');
    await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-fige-modele');
    await envoyer(server, { ...NODE('nod_qm'), recipients: [{ contactId: C1 }] }, 'i-fige-bloc');
    expect(cap.sends.map((s) => s.input.ouvertureFigee ?? null)).toEqual([
      { ouverture: 'whatsapp_template', modele: 'promo', langue: 'fr' },
      { ouverture: 'rcs', modele: null, langue: null },
      null,
      null,
    ]);
    await server.close();
  });

  it('🔴 défaut 2 : un scénario qui ouvre par un message de session -> 422 unsendable_target, comme la console', async () => {
    const { server, cap } = app();
    const res = await envoyer(server, { ...SCN('scn_session'), recipients: [{ contactId: C1 }] }, 'i-scn-session');
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'unsendable_target' });
    // Le message DIT le chemin qui marche : viser le bloc.
    expect(res.json<{ error: string }>().error).toContain('node');
    expect(cap.sends).toHaveLength(0);
    await server.close();
  });

  it('🔴 un scénario jamais publié -> 422 unsendable_target, et le message le dit', async () => {
    const { server } = app();
    const res = await envoyer(server, { ...SCN('scn_vide'), recipients: [{ contactId: C1 }] }, 'i-scn-vide');
    expect(res.statusCode).toBe(422);
    expect(res.json<{ error: string }>().error).toMatch(/publi/);
    await server.close();
  });

  it('sans `category` ou avec une catégorie inconnue -> 400 ; des `params` sur un scénario qui ouvre en RCS -> 400', async () => {
    const { server } = app();
    expect((await envoyer(server, { target: { scenario: 'scn_template' }, recipients: [{ contactId: C1 }] }, 'i-sans-cat')).json()).toMatchObject({ code: 'invalid_body' });
    expect((await envoyer(server, { target: { scenario: 'scn_template' }, category: 'spam', recipients: [{ contactId: C1 }] }, 'i-cat-spam')).statusCode).toBe(400);
    // Un scénario qui ouvre en RCS n'a aucun template d'ouverture à paramétrer. (Ceux qui ouvrent par un
    // template acceptent `params` depuis le lot 3 : cf. le describe qui leur est consacré.)
    const params = [{ position: 1, source: { type: 'field', key: 'prenom' } }];
    const rcs = await envoyer(server, { ...SCN('scn_rcs'), recipients: [{ contactId: C1 }], params }, 'i-params');
    expect([rcs.statusCode, rcs.json<{ code: string }>().code]).toEqual([400, 'invalid_body']);
    await server.close();
  });

  it('introuvable -> 404 scenario_not_found ; nom ambigu -> 409 scenario_ambiguous ; bloc inconnu -> 404 node_not_found', async () => {
    const { server } = app();
    expect((await envoyer(server, { ...SCN('scn_absent'), recipients: [{ contactId: C1 }] }, 'i1')).json()).toMatchObject({ code: 'scenario_not_found' });
    const ambigu = await envoyer(server, { ...SCN('Ambigu'), recipients: [{ contactId: C1 }] }, 'i2');
    expect(ambigu.statusCode).toBe(409);
    expect(ambigu.json()).toMatchObject({ code: 'scenario_ambiguous' });
    const bloc = await envoyer(server, { ...NODE('nod_x'), recipients: [{ contactId: C1 }] }, 'i3');
    expect(bloc.statusCode).toBe(404);
    expect(bloc.json()).toMatchObject({ code: 'node_not_found' });
    await server.close();
  });

  it('la fenêtre n’est PAS interrogée pour un scénario ou un template', async () => {
    const { server, cap } = app();
    await envoyer(server, { ...SCN('scn_template'), recipients: [{ contactId: C1 }] }, 'i-nowin-1');
    await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-nowin-2');
    expect(cap.fenetresDemandees).toEqual([]);
    await server.close();
  });
});

describe('POST /v1/sends : cible node', () => {
  it('🔴 défaut 3 : un bloc CONDITION qui mène à un message rapide exige la fenêtre : fermée -> window_closed', async () => {
    const { server, cap } = app({}, { fenetre: new Map() });
    const res = await envoyer(server, { ...NODE('nod_cond'), recipients: [{ contactId: C1 }] }, 'i-cond');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ opening: 'whatsapp_session', recipientCount: 0, skipped: [{ index: 0, reason: 'window_closed' }], skippedTotal: 1 });
    expect(cap.sends[0]!.recipients).toEqual([]);
    await server.close();
  });

  it('bloc de session, fenêtre ouverte : 201, départ à CE bloc, libellé du bloc dans le nom', async () => {
    const { server, cap } = app();
    const res = await envoyer(server, { ...NODE('nod_qm'), recipients: [{ contactId: C1 }] }, 'i-qm');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ opening: 'whatsapp_session', recipientCount: 1 });
    expect(cap.sends[0]!.input).toMatchObject({ workflowId: 'wf-nodes', startNodeId: 'qm' });
    expect(cap.sends[0]!.input.name).toContain('Bloc qm');
    await server.close();
  });

  it('la fenêtre est interrogée avec le wa_id (chiffres nus), pas le E.164', async () => {
    const { server, cap } = app();
    await envoyer(server, { ...NODE('nod_qm'), recipients: [{ contactId: C1 }] }, 'i-waid');
    expect(cap.fenetresDemandees).toEqual([['33612345001']]);
    await server.close();
  });

  it('mélange ouvert / fermé : seul l’ouvert part', async () => {
    const { server, cap } = app({}, { fenetre: new Map([['33612345001', true], ['33612345002', false]]) });
    const res = await envoyer(server, { ...NODE('nod_qm'), recipients: [{ contactId: C1 }, { contactId: C2 }] }, 'i-mix');
    expect(res.json()).toMatchObject({ recipientCount: 1, skipped: [{ index: 1, reason: 'window_closed' }] });
    expect(cap.sends[0]!.recipients.map((r) => r.toE164)).toEqual([PHONE(1)]);
    await server.close();
  });

  it('ouverture de session : un numéro INCONNU est écarté unknown_contact, AUCUNE fiche créée', async () => {
    const { server, cap, m } = app();
    const res = await envoyer(server, { ...NODE('nod_qm'), recipients: [{ phone: '+33700000009' }] }, 'i-inconnu');
    expect(res.json()).toMatchObject({ created: 0, skipped: [{ index: 0, reason: 'unknown_contact' }] });
    expect(cap.resolutions[0]!.creer).toBe('jamais');
    expect(m.fiches.size).toBe(2);
    await server.close();
  });

  it('bloc TEMPLATE : ouverture whatsapp_template, fenêtre NON interrogée, un numéro inconnu est créé', async () => {
    const { server, cap } = app({}, { fenetre: new Map() });
    const res = await envoyer(server, { ...NODE('nod_tpl'), recipients: [{ phone: '+33700000008' }] }, 'i-bloc-tpl');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ opening: 'whatsapp_template', created: 1, recipientCount: 1, skipped: [] });
    expect(cap.fenetresDemandees).toEqual([]);
    expect(cap.resolutions[0]!.creer).toBe('phone');
    await server.close();
  });

  it('🔴 l’identifiant externe ATTEINT la résolution, avec le numéro, et le consentement n’y entre pas', async () => {
    const { server, cap } = app();
    const res = await envoyer(server, { ...TPL, recipients: [{ externalId: 'crm-7781', phone: PHONE(1), consent: 'opted_in' }] }, 'i-externe');
    expect(res.json()).toMatchObject({ recipientCount: 1, matched: 1, created: 0 });
    expect(cap.resolutions[0]!.cles).toEqual({ externalId: 'crm-7781', phone: PHONE(1) });
    await server.close();
  });

  it('bloc RCS : la fenêtre n’est PAS interrogée, et un numéro inconnu est CRÉÉ (joignable sans avoir écrit)', async () => {
    const { server, cap } = app({}, { fenetre: new Map() });
    const res = await envoyer(server, { ...NODE('nod_rcs'), recipients: [{ phone: '+33700000009' }] }, 'i-rcs');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ opening: 'rcs', created: 1, recipientCount: 1, skipped: [] });
    expect(cap.resolutions[0]!.creer).toBe('phone');
    expect(cap.fenetresDemandees).toEqual([]);
    expect(cap.sends[0]!.recipients.map((r) => r.toE164)).toEqual(['+33700000009']);
    await server.close();
  });

  it('bloc RCS : une fiche sans numéro est `no_phone`, un STOP RCS est `opted_out`', async () => {
    const fiches = new Map<string, ContactEnvoi>([
      [C3, fiche(C3, 3, { phone_e164: null, bsuid: 'BS3' })],
      [C4, fiche(C4, 4, { rcsDesabonne: true })],
    ]);
    const { server } = app({}, { fiches });
    const res = await envoyer(server, { ...NODE('nod_rcs'), recipients: [{ contactId: C3 }, { contactId: C4 }] }, 'i-rcs-ecarts');
    expect(res.json()).toMatchObject({ recipientCount: 0, skipped: [{ index: 0, reason: 'no_phone' }, { index: 1, reason: 'opted_out' }] });
    await server.close();
  });

  it('un bloc suivi d’une attente avant tout envoi -> 422 unsendable_target', async () => {
    const { server, cap } = app();
    const res = await envoyer(server, { ...NODE('nod_attente'), recipients: [{ contactId: C1 }] }, 'i-attente');
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'unsendable_target' });
    expect(res.json<{ error: string }>().error).toContain('attente');
    expect(cap.sends).toHaveLength(0);
    await server.close();
  });

  it('des params sur une cible node -> 400 (ils ne seraient jamais envoyés)', async () => {
    const { server, cap } = app();
    const params = [{ position: 1, source: { type: 'field', key: 'prenom' } }];
    const res = await envoyer(server, { ...NODE('nod_qm'), recipients: [{ contactId: C1 }], params }, 'i-node-params');
    expect(res.statusCode).toBe(400);
    expect(cap.sends).toHaveLength(0);
    await server.close();
  });
});

describe('POST /v1/sends : le template d’un bloc est lu chez Meta, comme celui d’un scénario', () => {
  /**
   * 🔴 LE DÉFAUT : une cible `node` prenait la catégorie DÉCLARÉE, sans jamais lire le template qu'elle fait
   * partir. Le catalogue publie `entryNode` : le bloc d'entrée d'un scénario qui ouvre par un template marketing,
   * visé avec `category: "utility"`, partait aux contacts sans consentement et hors du plafond marketing. La cible
   * scénario, elle, lisait la catégorie chez Meta et gardait la plus stricte.
   */
  const INCONNU = new Map<string, ContactEnvoi>([[C1, fiche(C1, 1, { optInStatus: 'unknown' })]]);

  it('🔴 le bloc d’ENTRÉE d’un scénario à template marketing, visé en « utility » : marketing, et qui n’a pas consenti est écarté', async () => {
    const lus: string[] = [];
    const { server, cap } = app(
      { lireModele: async (_t, nom, langue) => { lus.push(`${nom}|${langue}`); return { statut: 'approuve', categorie: 'marketing', variables: 0 }; } },
      { fiches: INCONNU },
    );
    const res = await envoyer(server, { ...NODE('nod_debut'), recipients: [{ contactId: C1 }] }, 'i-node-marketing');
    expect(res.statusCode).toBe(201);
    // Le template qui part DE CE BLOC, dans la langue de l'exécuteur (`fr` par défaut).
    expect(lus).toEqual(['accueil|fr']);
    expect(res.json()).toMatchObject({ opening: 'whatsapp_template', recipientCount: 0, skipped: [{ index: 0, reason: 'no_consent' }] });
    expect(cap.sends[0]!.input).toMatchObject({ category: 'marketing', startNodeId: 'debut' });
    await server.close();
  });

  it('un bloc template ailleurs dans le graphe : c’est SON template qui est lu, pas celui de l’entrée', async () => {
    const lus: string[] = [];
    const { server } = app({ lireModele: async (_t, nom, langue) => { lus.push(`${nom}|${langue}`); return { statut: 'approuve', categorie: 'utility', variables: 0 }; } });
    expect((await envoyer(server, { ...NODE('nod_tpl'), recipients: [{ contactId: C1 }] }, 'i-node-relance')).statusCode).toBe(201);
    expect(lus).toEqual(['relance|fr']);
    await server.close();
  });

  it('une déclaration plus STRICTE que la lecture est gardée : marketing déclaré sur un template utility reste marketing', async () => {
    const { server, cap } = app();
    const res = await envoyer(server, { target: { node: 'nod_tpl' }, category: 'marketing', recipients: [{ contactId: C1 }] }, 'i-node-strict');
    expect(res.statusCode).toBe(201);
    expect(cap.sends[0]!.input.category).toBe('marketing');
    await server.close();
  });

  it('illisible : 422 template_category_unknown ; absent : 404 ; non envoyable : 422 unsendable_target ; rien n’est créé', async () => {
    const cas: Array<[LectureModele, number, string]> = [
      [{ statut: 'illisible' }, 422, 'template_category_unknown'],
      [{ statut: 'absent' }, 404, 'template_not_found'],
      [{ statut: 'categorie_non_admise', categorie: 'authentication' }, 422, 'template_category_unknown'],
      [{ statut: 'non_envoyable', raison: 'son en-tête texte porte une variable, qu’aucun envoi ne remplit' }, 422, 'unsendable_target'],
    ];
    for (const [modele, statut, code] of cas) {
      const { server, cap } = app({}, { modele });
      const res = await envoyer(server, { ...NODE('nod_debut'), recipients: [{ contactId: C1 }] }, `i-node-${modele.statut}`);
      expect([res.statusCode, res.json<{ code: string }>().code], modele.statut).toEqual([statut, code]);
      expect(cap.sends, modele.statut).toEqual([]);
      expect(cap.resolutions, modele.statut).toEqual([]);
      await server.close();
    }
  });

  it('⚠️ le nombre de variables ne se compare pas : un bloc résout les siennes par les sources de la console', async () => {
    // `params` est refusé sur un bloc (400) : exiger qu'il couvre les variables du template refuserait tout
    // bloc dont le template en porte une, alors que l'exécuteur les résout contact par contact.
    const { server } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 2 } });
    expect((await envoyer(server, { ...NODE('nod_tpl'), recipients: [{ contactId: C1 }] }, 'i-node-vars')).statusCode).toBe(201);
    await server.close();
  });

  it('un bloc qui ouvre par un message de session ou en RCS n’est pas lu chez Meta, et garde la catégorie déclarée', async () => {
    let lectures = 0;
    const { server, cap } = app({ lireModele: async () => { lectures += 1; return { statut: 'absent' }; } });
    expect((await envoyer(server, { ...NODE('nod_qm'), recipients: [{ contactId: C1 }] }, 'i-node-qm')).statusCode).toBe(201);
    expect((await envoyer(server, { ...NODE('nod_rcs'), recipients: [{ contactId: C1 }] }, 'i-node-rcs')).statusCode).toBe(201);
    expect(lectures).toBe(0);
    expect(cap.sends.map((e) => e.input.category)).toEqual(['utility', 'utility']);
    await server.close();
  });
});

describe('POST /v1/sends et GET /v1/templates jugent un template de la MÊME façon', () => {
  /**
   * 🔴 LE DÉFAUT : le catalogue écartait un en-tête texte à variable, un bouton de lien à variable non tracé, un
   * carrousel ou un visuel que le moteur refuse ; l'envoi les acceptait en 201, puis chaque destinataire échouait.
   * Les deux jugent désormais par `raisonNonEnvoyable`, construite par `modeleLuDe` : la lecture partagée de
   * production (`templateVarInfo`) est exactement `verdictModele(modeleLuDe(tpl))`, ce que ce double reproduit.
   */
  const base = (over: Partial<TemplateSummary>): TemplateSummary => ({
    id: 'x', name: 'confirmation', status: 'APPROVED', category: 'UTILITY', language: 'fr', body: 'Votre commande est prête.',
    headerFormat: null, isCarousel: false, editable: true, ...over,
  });
  const carte = { mediaUrl: 'https://exemple.test/carte.jpg', mediaFormat: 'IMAGE' as const, body: 'Découvrez', buttons: [] };
  const CAS: Array<[string, TemplateSummary]> = [
    ['ordinaire', base({})],
    ['en-tête texte fixe', base({ headerFormat: 'TEXT', headerText: 'Votre commande' })],
    ['en-tête texte à variable', base({ headerFormat: 'TEXT', headerText: 'Commande {{1}}' })],
    ['bouton de lien fixe', base({ buttons: [{ type: 'URL', text: 'Voir', url: 'https://exemple.test/commande' }] })],
    ['bouton de lien à variable', base({ buttons: [{ type: 'URL', text: 'Voir', url: 'https://exemple.test/p/{{1}}' }] })],
    ['bouton de lien tracé à jeton', base({ buttons: [{ type: 'URL', text: 'Voir', url: lienTraceAvecJeton('https://api.messagingme.app', 'k3f9qa01j8z3') }] })],
    ['carrousel envoyable', base({ isCarousel: true, carousel: { cards: [carte, carte] } })],
    ['carrousel à variable', base({ isCarousel: true, carousel: { cards: [carte, { ...carte, body: 'Pour {{1}}' }] } })],
    ['carte sans visuel', base({ isCarousel: true, carousel: { cards: [{ ...carte, mediaUrl: undefined }] } })],
    ['image avec adresse', base({ headerFormat: 'IMAGE', headerMediaUrl: 'https://exemple.test/visuel.jpg' })],
    ['image sans adresse', base({ headerFormat: 'IMAGE' })],
    ['en-tête de localisation', base({ headerFormat: 'LOCATION' })],
    ['en attente', base({ status: 'PENDING' })],
    ['authentification', base({ category: 'AUTHENTICATION' })],
  ];

  it.each(CAS)('%s', async (_nom, t) => {
    const auCatalogue = catalogueTemplates([t], []).length === 1;
    const { server, cap } = app({ lireModele: async (_t, _n, langue) => verdictModele(modeleLuDe(t), langue) });
    const res = await envoyer(server, { target: { template: { name: t.name, language: 'fr' } }, recipients: [{ contactId: C1 }] }, 'i-parite');
    expect(res.statusCode === 201, `catalogue ${auCatalogue}, envoi ${res.statusCode} ${res.body}`).toBe(auCatalogue);
    expect(cap.sends.length === 1).toBe(auCatalogue);
    await server.close();
  });

  it('🔴 les cas d’écart existent des deux côtés : six acceptés, et un refusé dit pourquoi en 422 unsendable_target', async () => {
    // Sans ce témoin, une règle qui écarterait TOUT (ou rien) rendrait la parité ci-dessus verte.
    const acceptes = CAS.filter(([, t]) => catalogueTemplates([t], []).length === 1).map(([n]) => n);
    expect(acceptes).toEqual(['ordinaire', 'en-tête texte fixe', 'bouton de lien fixe', 'bouton de lien tracé à jeton', 'carrousel envoyable', 'image avec adresse']);
    const t = base({ headerFormat: 'TEXT', headerText: 'Commande {{1}}' });
    const { server, cap } = app({ lireModele: async (_t, _n, langue) => verdictModele(modeleLuDe(t), langue) });
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-entete-var');
    expect([res.statusCode, res.json<{ code: string }>().code]).toEqual([422, 'unsendable_target']);
    // Le message dit POURQUOI, et où chercher ce qui peut partir.
    expect(res.json<{ error: string }>().error).toMatch(/en-tête texte porte une variable/);
    expect(res.json<{ error: string }>().error).toContain('GET /v1/templates');
    expect(cap.sends).toEqual([]);
    expect(cap.resolutions).toEqual([]);
    await server.close();
  });

  it('le template d’ouverture d’un scénario est jugé de même', async () => {
    const t = base({ buttons: [{ type: 'URL', text: 'Voir', url: 'https://exemple.test/p/{{1}}' }] });
    const { server, cap } = app({ lireModele: async (_t, _n, langue) => verdictModele(modeleLuDe(t), langue) });
    const res = await envoyer(server, { ...SCN('scn_template'), recipients: [{ contactId: C1 }] }, 'i-scn-non-envoyable');
    expect([res.statusCode, res.json<{ code: string }>().code]).toEqual([422, 'unsendable_target']);
    expect(cap.sends).toEqual([]);
    await server.close();
  });
});

describe('POST /v1/sends : les destinataires', () => {
  it('🔴 défaut 1 : un contact BLOQUÉ est écarté blocked_contact, jamais compté puis perdu', async () => {
    const { server, cap } = app({}, { fiches: new Map([[C1, fiche(C1, 1, { bloque: true })]]) });
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-bloque');
    expect(res.json()).toMatchObject({ matched: 1, recipientCount: 0, skipped: [{ index: 0, reason: 'blocked_contact' }], skippedTotal: 1 });
    expect(cap.sends[0]!.recipients).toEqual([]);
    await server.close();
  });

  it('🔴 aucune perte silencieuse : chaque destinataire finit envoyé OU écarté, une seule fois, avec son index', async () => {
    const fiches = new Map<string, ContactEnvoi>([
      [C1, fiche(C1, 1, { fields: { prenom: 'Camille' } })],
      [C2, fiche(C2, 2, { bloque: true })],
      [C3, fiche(C3, 3, { optInStatus: 'opted_out' })],
      [C4, fiche(C4, 4, { optInStatus: 'unknown' })],
      [C5, fiche(C5, 5)],
    ]);
    const { server } = app({}, { fiches, modele: { statut: 'approuve', categorie: 'marketing', variables: 1 } });
    const recipients = [
      { contactId: C1 },                        // 0 : part
      null,                                       // 1 : invalid_recipient
      { phone: 'pas-un-numero' },                 // 2 : invalid_phone
      { bsuid: 'inconnu' },                       // 3 : unknown_contact (un envoi ne fonde pas une fiche sur un BSUID)
      { contactId: C1 },                        // 4 : duplicate
      { contactId: C1, phone: PHONE(2) },       // 5 : identity_conflict
      { contactId: C2 },                        // 6 : blocked_contact
      { contactId: C3 },                        // 7 : opted_out
      { contactId: C4 },                        // 8 : no_consent
      { contactId: C5 },                        // 9 : missing_variable (pas de prénom)
      { phone: '+33700000001' },                  // 10 : créé, puis no_consent (marketing)
    ];
    const params = [{ position: 1, source: { type: 'field', key: 'prenom' } }];
    const res = await envoyer(server, { ...TPL, recipients, params }, 'i-invariant');
    const body = res.json<Rapport>();
    expect(body.skipped).toEqual([
      { index: 1, reason: 'invalid_recipient' },
      { index: 2, reason: 'invalid_phone' },
      { index: 3, reason: 'unknown_contact' },
      { index: 4, reason: 'duplicate' },
      { index: 5, reason: 'identity_conflict' },
      { index: 6, reason: 'blocked_contact' },
      { index: 7, reason: 'opted_out' },
      { index: 8, reason: 'no_consent' },
      { index: 9, reason: 'missing_variable' },
      { index: 10, reason: 'no_consent' },
    ]);
    expect(body.recipientCount + body.skippedTotal).toBe(recipients.length);
    expect(new Set(body.skipped.map((s) => s.index)).size).toBe(body.skipped.length);
    expect(body).toMatchObject({ recipientCount: 1, created: 1, matched: 6 });
    await server.close();
  });

  it('l’adresse WhatsApp vient de la FICHE : désignée par son BSUID, une fiche à numéro part sur son numéro', async () => {
    const { server, cap } = app({}, { fiches: new Map([[C1, fiche(C1, 1, { bsuid: 'BS1' })]]) });
    await envoyer(server, { ...TPL, recipients: [{ bsuid: 'BS1' }] }, 'i-adresse');
    expect(cap.sends[0]!.recipients.map((r) => r.toE164)).toEqual([PHONE(1)]);
    await server.close();
  });

  it('un destinataire en chaîne nue (ancienne forme) est écarté invalid_recipient, il ne fait pas tomber l’envoi', async () => {
    const { server } = app();
    const res = await envoyer(server, { ...TPL, recipients: [PHONE(1), { contactId: C1 }] }, 'i-chaine');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ recipientCount: 1, skipped: [{ index: 0, reason: 'invalid_recipient' }] });
    await server.close();
  });

  it('un `contactId` qui n’est pas au format d’un identifiant est écarté invalid_recipient, sans aller le chercher', async () => {
    const { server, cap } = app();
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: 'pas-un-uuid' }, { contactId: C1 }] }, 'i-pas-uuid');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ recipientCount: 1, skipped: [{ index: 0, reason: 'invalid_recipient' }] });
    expect(cap.resolutions.map((r) => r.cles.contactId)).toEqual([C1]);
    await server.close();
  });
});

describe('POST /v1/sends : le consentement par destinataire', () => {
  it('🔴 il est écrit AVANT la lecture des fiches, donc avant le tri marketing, et il est journalisé', async () => {
    const { server, cap } = app({}, { modele: { statut: 'approuve', categorie: 'marketing', variables: 0 }, fiches: new Map([[C1, fiche(C1, 1, { optInStatus: 'unknown' })]]) });
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1, consent: 'opted_in' }] }, 'i-consent');
    expect(res.json()).toMatchObject({ recipientCount: 1, skippedTotal: 0 });
    expect(cap.consentements).toEqual([{ contactId: C1, consent: 'opted_in', source: 'api', lecturesAvant: 0 }]);
    expect(cap.audits).toEqual([{ action: 'contact.optin', contactId: C1 }]);
    await server.close();
  });

  it('opted_out : écrit avec sa source, puis ce destinataire est écarté opted_out', async () => {
    const { server, cap } = app();
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1, consent: 'opted_out', consentSource: 'formulaire-site' }] }, 'i-optout');
    expect(res.json()).toMatchObject({ recipientCount: 0, skipped: [{ index: 0, reason: 'opted_out' }] });
    expect(cap.consentements).toEqual([{ contactId: C1, consent: 'opted_out', source: 'formulaire-site', lecturesAvant: 0 }]);
    expect(cap.ecritures).toEqual([{ contactId: C1, consent: 'opted_out' }]);
    await server.close();
  });

  it('🔴 un STOP ne se lève pas par un envoi : `opted_in` sur une fiche désabonnée, écarté opted_out, rien d’écrit ni journalisé', async () => {
    // Décision de Julien du 2026-09-24, codée au lot 1. Un template UTILITY : seul le désabonnement peut
    // écarter ce destinataire, donc s'il partait, c'est que le STOP aurait été levé.
    const { server, cap, m } = app({}, { fiches: new Map([[C1, fiche(C1, 1, { optInStatus: 'opted_out' })]]) });
    const res = await envoyer(server, { ...TPL, recipients: [{ phone: PHONE(1), consent: 'opted_in' }] }, 'i-stop');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ matched: 1, recipientCount: 0, skipped: [{ index: 0, reason: 'opted_out' }], skippedTotal: 1 });
    expect(cap.ecritures).toEqual([]);
    expect(cap.audits).toEqual([]);
    expect(m.fiches.get(C1)!.optInStatus).toBe('opted_out');
    expect(cap.sends[0]!.recipients).toEqual([]);
    await server.close();
  });

  it('🔴 le refus porté par un DOUBLON n’est pas perdu : une seule écriture, le refus l’emporte, rien ne part', async () => {
    const { server, cap } = app();
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1, consent: 'opted_in' }, { contactId: C1, consent: 'opted_out', consentSource: 'crm' }] }, 'i-doublon');
    expect(cap.consentements.map((c) => ({ consent: c.consent, source: c.source }))).toEqual([{ consent: 'opted_out', source: 'crm' }]);
    expect(res.json()).toMatchObject({ recipientCount: 0, skipped: [{ index: 0, reason: 'opted_out' }, { index: 1, reason: 'duplicate' }] });
    expect(cap.sends[0]?.recipients ?? []).toEqual([]);
    await server.close();
  });

  it('🔴 un doublon SANS consentement puis un doublon qui refuse : le refus est écrit, la personne n’est pas servie', async () => {
    const { server, cap, m } = app();
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }, { contactId: C1, consent: 'opted_out' }] }, 'i-doublon-2');
    expect(cap.ecritures).toEqual([{ contactId: C1, consent: 'opted_out' }]);
    expect(m.fiches.get(C1)!.optInStatus).toBe('opted_out');
    expect(res.json()).toMatchObject({ recipientCount: 0, skipped: [{ index: 0, reason: 'opted_out' }, { index: 1, reason: 'duplicate' }] });
    await server.close();
  });

  it('deux fois le même accord sur un doublon : une seule écriture', async () => {
    const { server, cap } = app({}, { fiches: new Map([[C1, fiche(C1, 1, { optInStatus: 'unknown' })]]) });
    await envoyer(server, { ...TPL, recipients: [{ contactId: C1, consent: 'opted_in' }, { contactId: C1, consent: 'opted_in' }] }, 'i-doublon-3');
    expect(cap.consentements.map((c) => c.consent)).toEqual(['opted_in']);
    await server.close();
  });

  it('un `consent` vide (variable de profil absente) vaut ABSENCE, comme sur /v1/contacts : le destinataire part', async () => {
    const { server, cap } = app();
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1, consent: '', consentSource: ' ' }] }, 'i-consent-vide');
    expect(res.json()).toMatchObject({ recipientCount: 1, skippedTotal: 0 });
    expect(cap.consentements).toEqual([]);
    await server.close();
  });

  it('un `consent` inconnu (« oui ») écarte ce destinataire invalid_recipient, sans rien écrire', async () => {
    const { server, cap } = app();
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1, consent: 'oui' }, { contactId: C2 }] }, 'i-consent-oui');
    expect(res.json()).toMatchObject({ recipientCount: 1, skipped: [{ index: 0, reason: 'invalid_recipient' }] });
    expect(cap.consentements).toEqual([]);
    await server.close();
  });
});

/**
 * LE CONNECTEUR SHOPIFY PASSE PAR LE VRAI CYCLE (relecture du lot 1, 2026-10-21) : le corps que construit son adaptateur
 * (`envoyerShopify`) est donné à `lancerEnvoiPublic` lui-même, pas à un faux. Un corps refusé par `schemaCorps`, ou un
 * consentement qui n'atteindrait pas le tri, ne se verraient sinon qu'en production.
 *
 * 🔴 Depuis le 2026-10-26, chaque envoi Shopify porte le consentement (le marchand en répond, aucune question ne le lui
 * demande) : c'est ici, sur le VRAI `appliquerConsentement`, que se prouve qu'il ne lève jamais un STOP.
 */
describe('le connecteur Shopify, par le vrai cycle d’envoi public', () => {
  const envoiShopify = (over: Partial<EnvoiShopify> = {}): EnvoiShopify => ({
    tenantId: 't1', cle: 'shopify:b.myshopify.com:orders/paid:1002', nomLigne: 'Shopify · commande payée · #1002',
    modele: 'confirmation', langue: 'fr', params: [], valeurs: {}, telephone: PHONE(1), sourceConsentement: 'shopify:b.myshopify.com', ...over,
  });
  const variable = (position: number, key: string) => ({ position, source: { type: 'variable' as const, key } });
  const branche = (sends: DepsEnvoiPublic) => (t: string, corps: unknown, compter: (n: number) => Promise<boolean>, options: OptionsEnvoiPublic) =>
    lancerEnvoiPublic(sends, t, corps, undefined, compter, options);

  it('🔴 une fiche sans consentement devient consentante, source shopify:<boutique>, et passe le tri marketing du même envoi', async () => {
    const { sends, cap } = app({}, { modele: { statut: 'approuve', categorie: 'marketing', variables: 0 }, fiches: new Map([[C1, fiche(C1, 1, { optInStatus: 'unknown' })]]) });
    expect(await envoyerShopify(branche(sends), envoiShopify())).toBe('envoye');
    expect(cap.consentements).toMatchObject([{ contactId: C1, consent: 'opted_in', source: 'shopify:b.myshopify.com' }]);
    expect(cap.ecritures).toEqual([{ contactId: C1, consent: 'opted_in' }]);
    expect(cap.sends[0]!.input.name).toBe('Shopify · commande payée · #1002');
  });

  it('🔴 un client qui a dit STOP le reste : le consentement d’un événement Shopify ne le lève pas, rien ne part ni ne s’écrit', async () => {
    for (const categorie of ['marketing', 'utility'] as const) {
      const { sends, cap, m } = app({}, { modele: { statut: 'approuve', categorie, variables: 0 }, fiches: new Map([[C1, fiche(C1, 1, { optInStatus: 'opted_out' })]]) });
      expect(await envoyerShopify(branche(sends), envoiShopify()), categorie).toBe('desabonne');
      // La demande atteint le dépôt, qui la refuse : ni écriture, ni journal, ni campagne.
      expect(cap.consentements, categorie).toMatchObject([{ contactId: C1, consent: 'opted_in', source: 'shopify:b.myshopify.com' }]);
      expect([cap.ecritures, cap.audits, cap.sends], categorie).toEqual([[], [], []]);
      expect(m.fiches.get(C1)!.optInStatus, categorie).toBe('opted_out');
    }
  });

  it('un utility avec ses variables : le corps passe la forme, et les valeurs partent avec le destinataire', async () => {
    const { sends, cap } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 2 } });
    const issue = await envoyerShopify(branche(sends), envoiShopify({
      params: [variable(1, 'first_name'), variable(2, 'order_number')], valeurs: { first_name: 'Julien', order_number: '#1002' },
    }));
    expect(issue).toBe('envoye');
    expect(cap.sends[0]!.recipients.map((r) => r.toE164)).toEqual([PHONE(1)]);
    // Rejoué avec la même clé : le rapport est relu, rien ne repart.
    expect(await envoyerShopify(branche(sends), envoiShopify({
      params: [variable(1, 'first_name'), variable(2, 'order_number')], valeurs: { first_name: 'Julien', order_number: '#1002' },
    }))).toBe('envoye');
    expect(cap.sends).toHaveLength(1);
  });

  it('🔴 lot 5 : TOUTES les données de l’événement partent avec le destinataire, et le pont atteint la campagne', async () => {
    // La suite du parcours peut demander le lien de la commande, que le premier message n'affiche pas.
    const { sends, cap } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 1 } });
    const pont = {
      workflowId: 'wf-1', noeudId: 'depart', type: 'evenement_shopify' as const,
      origine: 'shopify:b.myshopify.com:orders/paid:1002', boutons: [{ type: 'QUICK_REPLY', text: 'Merci' }],
    };
    const valeurs = { first_name: 'Julien', order_number: '#1002', order_status_url: 'https://b.myshopify.com/s/1002?key=k' };
    expect(await envoyerShopify(branche(sends), envoiShopify({ params: [variable(1, 'first_name')], valeurs, parcoursEvenement: pont })))
      .toBe('envoye');
    expect(cap.sends[0]!.recipients[0]!.variables).toEqual(valeurs);
    expect(cap.sends[0]!.input.parcoursEvenement).toEqual(pont);
  });
});

/**
 * L'ACTION DE WORKFLOW HUBSPOT PASSE PAR LE VRAI CYCLE (cadrage du 2026-10-27, lot 1) : le corps de son adaptateur
 * (`envoyerPourWorkflow`) est donné à `lancerEnvoiPublic` lui-même. 🔴 À l'inverse de Shopify, il ne porte AUCUN
 * consentement (décision 3, l'inscription dans un workflow n'est pas un accord) : c'est ici que se prouve qu'aucun accord
 * n'est écrit, qu'un modèle Marketing ne part pas et que la clé borne la répétition à 24 h (décision 11). Sauf quand le
 * client a choisi « Envoi marketing » dans l'action (2026-11-02) : l'accord est alors déclaré, écrit, et jamais sur un STOP.
 */
describe('l’action de workflow HubSpot, par le vrai cycle d’envoi public', () => {
  const branche = (sends: DepsEnvoiPublic) => (t: string, corps: unknown, compter: (n: number) => Promise<boolean>, options: OptionsEnvoiPublic) =>
    lancerEnvoiPublic(sends, t, corps, undefined, compter, options);
  const envoi = (over: Partial<EnvoiWorkflow> = {}): EnvoiWorkflow => ({
    tenantId: 't1', telephone: PHONE(1), cible: { modele: 'confirmation', langue: 'fr' }, valeurs: [], workflowId: '1234567', ...over,
  });
  const libre = async () => null;

  it('🔴 un Service à une fiche sans consentement part, et AUCUN consentement n’est écrit', async () => {
    const { sends, cap } = app({}, { fiches: new Map([[C1, fiche(C1, 1, { optInStatus: 'unknown' })]]) });
    const r = await envoyerPourWorkflow(branche(sends), envoi(), libre);
    expect(r.issue).toBe('envoye');
    expect(r.sendId).toBeTruthy();
    expect([cap.consentements, cap.ecritures]).toEqual([[], []]);
    expect(cap.sends[0]!.input).toMatchObject({ name: 'HubSpot · workflow 1234567', category: 'utility' });
  });

  it('🔴 un numéro inconnu : la fiche est créée SANS consentement, et le Service part', async () => {
    const { sends, cap, m } = app();
    expect((await envoyerPourWorkflow(branche(sends), envoi({ telephone: '+33699999999' }), libre)).issue).toBe('envoye');
    expect([...m.fiches.values()].find((f) => f.phone_e164 === '+33699999999')?.optInStatus).toBe('unknown');
    expect(cap.consentements).toEqual([]);
    expect(cap.sends[0]!.recipients.map((r) => r.toE164)).toEqual(['+33699999999']);
  });

  it('🔴 un modèle que Meta dit Marketing : refusé, rien ne part ni ne s’écrit, la clé est libérée', async () => {
    const { sends, cap, idem } = app({}, { modele: { statut: 'approuve', categorie: 'marketing', variables: 0 } });
    expect(await envoyerPourWorkflow(branche(sends), envoi(), libre)).toEqual({ issue: 'marketing_refuse' });
    expect([cap.sends, cap.consentements]).toEqual([[], []]);
    expect(idem.size).toBe(0);
  });

  it('🔴 un contact qui a dit STOP : rien ne part, aucune ligne de Campagnes', async () => {
    const { sends, cap, idem } = app({}, { fiches: new Map([[C1, fiche(C1, 1, { optInStatus: 'opted_out' })]]) });
    expect(await envoyerPourWorkflow(branche(sends), envoi(), libre)).toEqual({ issue: 'stop' });
    expect([cap.sends, idem.size]).toEqual([[], 0]);
  });

  it('🔴 24 h : le même corps rejoue le même envoi, d’autres valeurs rendent `deja_envoye`, rien ne repart ni n’est compté', async () => {
    const { sends, cap } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 1 } });
    const comptes: number[] = [];
    const compter = async (n: number) => { comptes.push(n); return null; };
    const r1 = await envoyerPourWorkflow(branche(sends), envoi({ valeurs: ['Julien'] }), compter);
    const r2 = await envoyerPourWorkflow(branche(sends), envoi({ valeurs: ['Julien'], workflowId: '999' }), compter);
    const r3 = await envoyerPourWorkflow(branche(sends), envoi({ valeurs: ['Marie'] }), compter);
    expect(r1.issue).toBe('envoye');
    expect(r2).toEqual(r1);
    expect(r3).toEqual({ issue: 'deja_envoye' });
    expect(cap.sends).toHaveLength(1);
    // Le rejeu et l'envoi déjà fait sortent à la clé, avant le compteur : seul le premier compte.
    expect(comptes).toEqual([1]);
  });

  // L'envoi marketing attesté par le client (décision de Julien du 2026-11-02) : l'accord déclaré par l'adaptateur passe
  // par le VRAI `appliquerConsentement`, donc un STOP reste infranchissable.
  it('🔴 « Envoi marketing » attesté : un Marketing part, l’accord est écrit avec la source du workflow', async () => {
    const { sends, cap, m } = app({}, {
      modele: { statut: 'approuve', categorie: 'marketing', variables: 0 },
      fiches: new Map([[C1, fiche(C1, 1, { optInStatus: 'unknown' })]]),
    });
    expect((await envoyerPourWorkflow(branche(sends), envoi({ accordMarketing: true }), libre)).issue).toBe('envoye');
    expect(cap.consentements).toMatchObject([{ contactId: C1, consent: 'opted_in', source: 'hubspot-workflow:1234567' }]);
    expect(m.fiches.get(C1)!.optInStatus).toBe('opted_in');
    expect(cap.sends[0]!.input).toMatchObject({ category: 'marketing' });
  });

  it('🔴 « Envoi marketing » attesté pour un numéro inconnu : la fiche est créée avec l’accord, et le Marketing part', async () => {
    const { sends, cap, m } = app({}, { modele: { statut: 'approuve', categorie: 'marketing', variables: 0 } });
    expect((await envoyerPourWorkflow(branche(sends), envoi({ telephone: '+33699999999', accordMarketing: true }), libre)).issue).toBe('envoye');
    expect([...m.fiches.values()].find((f) => f.phone_e164 === '+33699999999')?.optInStatus).toBe('opted_in');
    expect(cap.sends[0]!.recipients.map((r) => r.toE164)).toEqual(['+33699999999']);
  });

  it('🔴 « Envoi marketing » attesté sur un contact qui a dit STOP : rien ne part, la fiche reste désabonnée', async () => {
    for (const categorie of ['marketing', 'utility'] as const) {
      const { sends, cap, m, idem } = app({}, {
        modele: { statut: 'approuve', categorie, variables: 0 },
        fiches: new Map([[C1, fiche(C1, 1, { optInStatus: 'opted_out' })]]),
      });
      expect(await envoyerPourWorkflow(branche(sends), envoi({ accordMarketing: true }), libre), categorie).toEqual({ issue: 'stop' });
      expect([cap.sends, idem.size], categorie).toEqual([[], 0]);
      expect(m.fiches.get(C1)!.optInStatus, categorie).toBe('opted_out');
    }
  });

  it('🔴 la catégorie illisible chez Meta : `meta_indisponible` (HubSpot relance), la clé est libérée, rien ne part', async () => {
    const { sends, cap, idem } = app({}, { modele: { statut: 'illisible' } });
    expect(await envoyerPourWorkflow(branche(sends), envoi(), libre)).toEqual({ issue: 'meta_indisponible' });
    expect([cap.sends, idem.size]).toEqual([[], 0]);
  });

  it('🔴 un plafond refuse : son issue, la clé est libérée et rien ne part ; le même envoi repart ensuite', async () => {
    const { sends, cap, idem } = app();
    expect(await envoyerPourWorkflow(branche(sends), envoi(), async () => 'jour')).toEqual({ issue: 'plafond_jour' });
    expect(await envoyerPourWorkflow(branche(sends), envoi(), async () => 'minute')).toEqual({ issue: 'plafond_minute' });
    expect([cap.sends, idem.size]).toEqual([[], 0]);
    expect((await envoyerPourWorkflow(branche(sends), envoi(), libre)).issue).toBe('envoye');
  });
});

/**
 * LE LANCEMENT D'UN SCÉNARIO PAR UN WORKFLOW HUBSPOT, par le vrai cycle (cadrage du 2026-10-29, décisions 2, 5 et 6) : la
 * même porte que l'action modèle, la cible changée. Ce qui se prouve ici : la catégorie du modèle d'ouverture, lue chez
 * Meta, décide (une ouverture Marketing ne part pas), les valeurs voyagent en `literal` vers le modèle d'ouverture, la clé
 * borne la répétition à 24 h, et les refus du scénario rendent leur issue.
 */
describe('l’action « Lancer un scénario » d’un workflow HubSpot, par le vrai cycle d’envoi public', () => {
  const branche = (sends: DepsEnvoiPublic) => (t: string, corps: unknown, compter: (n: number) => Promise<boolean>, options: OptionsEnvoiPublic) =>
    lancerEnvoiPublic(sends, t, corps, undefined, compter, options);
  const lancement = (over: Partial<EnvoiWorkflow> = {}): EnvoiWorkflow => ({
    tenantId: 't1', telephone: PHONE(1), cible: { scenario: 'scn_template' }, valeurs: [], workflowId: '1234567', ...over,
  });
  const libre = async () => null;

  it('🔴 un scénario qui ouvre par un Service : la campagne le démarre, nommée par le workflow, sans consentement écrit', async () => {
    const { sends, cap } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 1 } });
    const r = await envoyerPourWorkflow(branche(sends), lancement({ valeurs: ['Julien'] }), libre);
    expect(r.issue).toBe('envoye');
    expect(cap.sends[0]!.input).toMatchObject({
      workflowId: 'wf-scn_template', category: 'utility', name: 'HubSpot · workflow 1234567',
      paramMapping: [{ position: 1, source: { type: 'literal', value: 'Julien' } }],
    });
    expect([cap.consentements, cap.ecritures]).toEqual([[], []]);
  });

  it('🔴 un modèle d’ouverture que Meta dit Marketing : refusé, rien ne part, la clé est libérée', async () => {
    const { sends, cap, idem } = app({}, { modele: { statut: 'approuve', categorie: 'marketing', variables: 0 } });
    expect(await envoyerPourWorkflow(branche(sends), lancement(), libre)).toEqual({ issue: 'marketing_refuse' });
    expect([cap.sends, idem.size]).toEqual([[], 0]);
  });

  it('🔴 lot 6b (décision 41) : le scénario d’un workflow se résout dans le rayon HubSpot, celui de `/v1/sends` dans le Builder', async () => {
    const rayons: unknown[] = [];
    const { sends, cap } = app({
      resolveScenario: async (_t, ref, rayon) => {
        rayons.push(rayon);
        return { ok: true, value: { id: `wf-${ref}`, name: ref, graph: G_TEMPLATE } };
      },
    });
    expect((await envoyerPourWorkflow(branche(sends), lancement(), libre)).issue).toBe('envoye');
    expect(statutDe(await lancerEnvoiPublic(sends, 't1', { ...SCN('scn_template'), recipients: [{ contactId: C1 }] }, 'k-api', async () => true))).toBe(201);
    // Le modèle envoyé seul par un workflow ne résout aucun scénario.
    await envoyerPourWorkflow(branche(sends), lancement({ cible: { modele: 'promo', langue: 'fr' } }), libre);
    expect(rayons).toEqual(['hubspot', 'general']);
    expect(cap.sends).toHaveLength(3);
  });

  it('🔴 introuvable, ambigu, ou qui ouvre par un message de session : `scenario_refuse`, rien ne part', async () => {
    const { sends, cap } = app();
    for (const scenario of ['scn_absent', 'Ambigu', 'scn_session', 'scn_vide']) {
      expect(await envoyerPourWorkflow(branche(sends), lancement({ cible: { scenario } }), libre), scenario).toEqual({ issue: 'scenario_refuse' });
    }
    expect(cap.sends).toEqual([]);
  });

  it('🔴 une offre sans scénarios : `hors_offre`, rien ne part', async () => {
    const base = { offreDe: async () => ({ offre: 'base' as const, droits: DROITS.base, retourEnBaseLe: null, agence: null }) };
    const { sends, cap } = app({ offres: base });
    expect(await envoyerPourWorkflow(branche(sends), lancement(), libre)).toEqual({ issue: 'hors_offre' });
    expect(cap.sends).toEqual([]);
  });

  it('🔴 24 h : le même scénario au même numéro avec d’autres valeurs rend `deja_envoye`, un modèle au même numéro reste libre', async () => {
    const { sends, cap } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 1 } });
    const r1 = await envoyerPourWorkflow(branche(sends), lancement({ valeurs: ['Julien'] }), libre);
    const r2 = await envoyerPourWorkflow(branche(sends), lancement({ valeurs: ['Julien'], workflowId: '999' }), libre);
    const r3 = await envoyerPourWorkflow(branche(sends), lancement({ valeurs: ['Marie'] }), libre);
    expect(r1.issue).toBe('envoye');
    expect(r2).toEqual(r1);
    expect(r3).toEqual({ issue: 'deja_envoye' });
    // La clé d'un modèle ne croise pas celle d'un scénario : le modèle d'ouverture envoyé seul part.
    const seul = await envoyerPourWorkflow(branche(sends), lancement({ cible: { modele: 'promo', langue: 'fr' }, valeurs: ['Julien'] }), libre);
    expect(seul.issue).toBe('envoye');
    expect(cap.sends).toHaveLength(2);
  });
});

/**
 * L'ACTION « LANCER UN SCÉNARIO (TRANSACTION) » : les champs de fiche (`champsFiche`, cadrage du 2026-10-29, décision 7),
 * par le vrai cycle d'envoi public. 🔴 Ce qui se prouve : ils ne s'écrivent que DANS la confirmation de la création (le
 * `tx` de la campagne et de sa clé), donc pour un envoi neuf qui garde son destinataire, jamais sur un rejeu, un tri vide
 * ou un refus. Sinon la fiche d'un parcours en cours prendrait le conseiller ou le devis d'une autre transaction.
 */
describe('les champs de fiche de l’action transaction, par le vrai cycle d’envoi public', () => {
  const branche = (sends: DepsEnvoiPublic) => (t: string, corps: unknown, compter: (n: number) => Promise<boolean>, options: OptionsEnvoiPublic) =>
    lancerEnvoiPublic(sends, t, corps, undefined, compter, options);
  const CHAMPS: ChampsFiche = { poser: { hubspot_conseiller: 'Carole Arnal' }, retirer: ['hubspot_lien_agenda'] };
  const lancement = (over: Partial<EnvoiWorkflow> = {}): EnvoiWorkflow => ({
    tenantId: 't1', telephone: PHONE(1), cible: { scenario: 'scn_template' }, valeurs: [], workflowId: '1234567', champsFiche: CHAMPS, ...over,
  });
  const libre = async () => null;

  it('🔴 un lancement neuf : les champs sont écrits une fois, sur la fiche du destinataire, par le `tx` de la création', async () => {
    const { sends, cap } = app();
    expect((await envoyerPourWorkflow(branche(sends), lancement(), libre)).issue).toBe('envoye');
    expect(cap.champsFiche).toEqual([{ tx: TX_FACTICE, tenant: 't1', contactId: C1, champs: CHAMPS }]);
  });

  it('🔴 un corps rejoué (une autre transaction au même corps, 24 h) : `envoye` rejoué, rien n’est réécrit', async () => {
    // Le `deja_envoye` de l'historique vient alors du connecteur (le `sendId` déjà rendu à une autre exécution).
    const { sends, cap } = app();
    await envoyerPourWorkflow(branche(sends), lancement(), libre);
    const autre: ChampsFiche = { poser: { hubspot_conseiller: 'Cédric Weiss' }, retirer: [] };
    const rejeu = await envoyerPourWorkflow(branche(sends), lancement({ champsFiche: autre, workflowId: '999' }), libre);
    expect(rejeu.issue).toBe('envoye');
    expect(cap.champsFiche).toHaveLength(1);
    expect(cap.champsFiche[0]?.champs).toEqual(CHAMPS);
  });

  it('🔴 une autre transaction au corps différent dans les 24 h (le prénom a changé) : `deja_envoye`, rien n’est réécrit', async () => {
    const { sends, cap } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 1 } });
    expect((await envoyerPourWorkflow(branche(sends), lancement({ valeurs: ['Claire'] }), libre)).issue).toBe('envoye');
    const autre: ChampsFiche = { poser: { hubspot_conseiller: 'Cédric Weiss' }, retirer: [] };
    expect(await envoyerPourWorkflow(branche(sends), lancement({ valeurs: ['Clara'], champsFiche: autre }), libre)).toEqual({ issue: 'deja_envoye' });
    expect(cap.champsFiche.map((e) => e.champs)).toEqual([CHAMPS]);
  });

  it('🔴 un destinataire écarté (STOP) : aucune campagne, aucun champ écrit', async () => {
    const { sends, cap } = app({}, { fiches: new Map([[C1, fiche(C1, 1, { optInStatus: 'opted_out' })]]) });
    expect(await envoyerPourWorkflow(branche(sends), lancement(), libre)).toEqual({ issue: 'stop' });
    expect([cap.sends, cap.champsFiche]).toEqual([[], []]);
  });

  it('🔴 une clé reprise entre-temps (la confirmation refusée) : les champs partent avec la transaction annulée', async () => {
    // La vraie création annule tout ce qui s'est écrit par son `tx` quand la confirmation rend faux : ce double ne garde
    // que ce que la confirmation a laissé passer.
    const gardes: unknown[] = [];
    const { sends } = app({
      idempotence: { complete: async () => false },
      repo: {
        createWithRecipientsSiConfirme: async (_i, _r, confirmer) => {
          const ecrits: unknown[] = [];
          const tx = { query: async (_sql: string, params: unknown[]) => { ecrits.push(params); } } as unknown as PoolClient;
          if (!(await confirmer(tx, 'camp1'))) return null;
          gardes.push(...ecrits);
          return { campaignId: 'camp1', recipientCount: 1 };
        },
        ecrireChampsFiche: async (tx, t, id, c) => { await tx.query('update', [t, id, c]); },
      },
    });
    await envoyerPourWorkflow(branche(sends), lancement(), libre);
    expect(gardes).toEqual([]);
  });

  it('sans l’option, aucun appelant n’écrit de champ ; avec plus d’un destinataire, elle est refusée en 400', async () => {
    const { sends, cap } = app();
    expect((await envoyerPourWorkflow(branche(sends), lancement({ champsFiche: undefined }), libre)).issue).toBe('envoye');
    expect(cap.champsFiche).toEqual([]);
    const deux = { idempotencyKey: 'k2', target: { scenario: 'scn_template' }, category: 'utility', recipients: [{ phone: PHONE(1) }, { phone: PHONE(2) }] };
    const r = await lancerEnvoiPublic(sends, 't1', deux, undefined, async () => true, { champsFiche: CHAMPS });
    expect('statut' in r && r.statut).toBe(400);
    expect(cap.champsFiche).toEqual([]);
  });
});

describe('POST /v1/sends : idempotence', () => {
  const CORPS = { ...TPL, recipients: [{ contactId: C1 }] };

  it('clé dans le CORPS seulement : acceptée, et le rejeu rend le même rapport sans seconde campagne', async () => {
    const { server, cap } = app();
    const r1 = await envoyer(server, { ...CORPS, idempotencyKey: 'k-corps' });
    const r2 = await envoyer(server, { ...CORPS, idempotencyKey: 'k-corps' });
    expect(r1.statusCode).toBe(201);
    expect(r2.json()).toEqual(r1.json());
    expect(cap.sends).toHaveLength(1);
    await server.close();
  });

  it('clé en en-tête puis dans le corps, même demande : même empreinte, rejeu', async () => {
    const { server, cap } = app();
    const r1 = await envoyer(server, CORPS, 'k-mixte');
    const r2 = await envoyer(server, { ...CORPS, idempotencyKey: 'k-mixte' });
    expect(r2.statusCode).toBe(201);
    expect(r2.json()).toEqual(r1.json());
    expect(cap.sends).toHaveLength(1);
    await server.close();
  });

  it('les deux, identiques : accepté', async () => {
    const { server } = app();
    expect((await envoyer(server, { ...CORPS, idempotencyKey: 'k-deux' }, 'k-deux')).statusCode).toBe(201);
    await server.close();
  });

  it('les deux, DIFFÉRENTES : 400 invalid_body, rien n’est créé', async () => {
    const { server, cap } = app();
    const res = await envoyer(server, { ...CORPS, idempotencyKey: 'k-b' }, 'k-a');
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'invalid_body' });
    expect(cap.sends).toHaveLength(0);
    await server.close();
  });

  it('aucune clé : 400 idempotency_key_required', async () => {
    const { server } = app();
    const res = await envoyer(server, CORPS);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'idempotency_key_required' });
    await server.close();
  });

  it('🔴 la même clé avec un AUTRE corps : 422 idempotency_key_reused, jamais le rejeu silencieux du premier', async () => {
    const { server, cap } = app();
    const r1 = await envoyer(server, CORPS, 'k-reuse');
    const r2 = await envoyer(server, { ...TPL, recipients: [{ contactId: C2 }] }, 'k-reuse');
    expect(r1.statusCode).toBe(201);
    expect(r2.statusCode).toBe(422);
    expect(r2.json()).toMatchObject({ code: 'idempotency_key_reused' });
    expect(cap.sends).toHaveLength(1);
    await server.close();
  });

  /**
   * 🔴 LE QUOTA SE COMPTE APRÈS LA CLÉ. `lancerEnvoiPublic` est le seul endroit où l'ordre se décide (la route et le clic
   * d'un envoi au oui y passent) : un compteur espion dit ce qui a été compté.
   */
  it('🔴 un rejeu, un envoi en cours ou une clé déjà servie ne comptent rien du quota', async () => {
    const { sends, idem, cap } = app();
    const comptes: number[] = [];
    const compter = async (n: number) => { comptes.push(n); return true; };
    expect(statutDe(await lancerEnvoiPublic(sends, 't1', CORPS, 'k-q', compter))).toBe(201);
    expect(statutDe(await lancerEnvoiPublic(sends, 't1', CORPS, 'k-q', compter))).toBe(201);
    expect(statutDe(await lancerEnvoiPublic(sends, 't1', { ...TPL, recipients: [{ contactId: C2 }] }, 'k-q', compter))).toBe(422);
    idem.set('k-en-cours', { hash: empreinteCorps(CORPS), jeton: 'autre' });
    expect(statutDe(await lancerEnvoiPublic(sends, 't1', CORPS, 'k-en-cours', compter))).toBe(409);
    expect(comptes).toEqual([1]);
    expect(cap.sends).toHaveLength(1);
  });

  it('🔴 un envoi refusé par le quota ne crée rien et LIBÈRE sa clé : le même appel repart ensuite', async () => {
    const { sends, idem, cap } = app();
    expect(await lancerEnvoiPublic(sends, 't1', CORPS, 'k-refus', async () => false)).toEqual(COMPTEUR_ENVOI_REFUSE);
    expect(idem.has('k-refus')).toBe(false);
    expect(cap.sends).toHaveLength(0);
    expect(statutDe(await lancerEnvoiPublic(sends, 't1', CORPS, 'k-refus', async () => true))).toBe(201);
  });

  /**
   * Les options d'un adaptateur (connecteur Shopify, 2026-10-21) : le nom de la ligne, et aucune campagne vide. Les deux
   * autres appelants n'en passent aucune : un envoi vide reste scellé, et la ligne garde `[API] `.
   */
  it('🔴 sans campagne vide : personne d’envoyable, rien n’est créé, la clé est libérée, le rapport dit pourquoi', async () => {
    const { sends, idem, cap } = app({}, { fiches: new Map([[C1, fiche(C1, 1, { optInStatus: 'opted_out' })]]) });
    const r = await lancerEnvoiPublic(sends, 't1', CORPS, 'k-vide', async () => true, { sansCampagneVide: true });
    expect(r).toMatchObject({ statut: 200, corps: { sendId: '', recipientCount: 0, skipped: [{ index: 0, reason: 'opted_out' }] } });
    expect(cap.sends).toHaveLength(0);
    expect(idem.has('k-vide')).toBe(false);
    // Sans l'option, le même envoi vide est scellé : une campagne à zéro destinataire, comme avant.
    expect(statutDe(await lancerEnvoiPublic(sends, 't1', CORPS, 'k-vide-2', async () => true))).toBe(201);
    expect(cap.sends).toHaveLength(1);
  });

  /**
   * L'origine d'une fiche créée (segments Shopify enrichis, lot 2a) : l'adaptateur Shopify la passe, la résolution la
   * reçoit ; un appelant de `/v1/sends` ne la passe jamais, elle ne se lit pas dans le corps.
   */
  it('🔴 l’origine `neeDe` d’un adaptateur part à la résolution ; ni le corps ni un autre appelant ne la posent', async () => {
    const { sends, cap } = app();
    await lancerEnvoiPublic(sends, 't1', { ...CORPS, neeDe: 'shopify' }, 'k-corps', async () => true);
    expect(cap.resolutions.every((r) => r.neeDe === undefined)).toBe(true);
    await lancerEnvoiPublic(sends, 't1', CORPS, 'k-shopify', async () => true, { neeDe: 'shopify' });
    expect(cap.resolutions.at(-1)).toMatchObject({ creer: 'phone', neeDe: 'shopify' });
  });

  it('🔴 Service seulement : un modèle que Meta dit Marketing est refusé en 422, rien n’est créé, la clé est libérée', async () => {
    const { sends, idem, cap } = app({}, { modele: { statut: 'approuve', categorie: 'marketing', variables: 0 } });
    const r = await lancerEnvoiPublic(sends, 't1', CORPS, 'k-service', async () => true, { serviceSeulement: true });
    expect(r).toMatchObject({ statut: 422, corps: { code: 'template_rejected', categorie: 'marketing' } });
    expect(cap.sends).toHaveLength(0);
    expect(idem.has('k-service')).toBe(false);
    // Sans l'option, le même Marketing part (aux consentants) : l'option ne vaut que pour son appelant.
    expect(statutDe(await lancerEnvoiPublic(sends, 't1', CORPS, 'k-service', async () => true))).toBe(201);
    // Et un Service part avec elle.
    const service = app();
    expect(statutDe(await lancerEnvoiPublic(service.sends, 't1', CORPS, 'k-s', async () => true, { serviceSeulement: true }))).toBe(201);
    expect(service.cap.sends).toHaveLength(1);
  });

  it('le nom donné par l’adaptateur remplace `[API] <cible>` ; sans lui, la ligne garde le préfixe', async () => {
    const { sends, cap } = app();
    await lancerEnvoiPublic(sends, 't1', CORPS, 'k-nom', async () => true, { nom: 'Shopify · commande payée · #1002' });
    await lancerEnvoiPublic(sends, 't1', CORPS, 'k-sans-nom', async () => true);
    expect(cap.sends.map((s) => s.input.name)).toEqual(['Shopify · commande payée · #1002', '[API] confirmation']);
  });

  it('🔴 un compteur qui LÈVE (l’outil MCP) libère aussi la clé : la même demande repart ensuite', async () => {
    const { sends, idem } = app();
    const refus = new Error('opérations lourdes : réessayer dans 20 s');
    await expect(lancerEnvoiPublic(sends, 't1', CORPS, 'k-leve', async () => { throw refus; })).rejects.toBe(refus);
    expect(idem.has('k-leve')).toBe(false);
    expect(statutDe(await lancerEnvoiPublic(sends, 't1', CORPS, 'k-leve', async () => true))).toBe(201);
  });

  it('un envoi identique en cours : 409 idempotency_in_progress', async () => {
    const { server, idem } = app();
    idem.set('k-busy', { hash: empreinteCorps(CORPS) });
    const res = await envoyer(server, CORPS, 'k-busy');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'idempotency_in_progress' });
    await server.close();
  });

  it('🔴 le rejeu d’un envoi SCELLÉ rend son rapport même si le template a changé depuis, et rien ne repart', async () => {
    // La clé est lue AVANT le numéro, la cible et le template : un rejeu légitime ne doit pas dépendre de
    // lectures qui bougent après coup, sinon l'intégrateur conclut à tort que rien n'est parti.
    const { server, cap, m } = app();
    const r1 = await envoyer(server, CORPS, 'k-scelle');
    m.modele = { statut: 'absent' };
    const r2 = await envoyer(server, CORPS, 'k-scelle');
    expect(r1.statusCode).toBe(201);
    expect(r2.statusCode).toBe(201);
    expect(r2.json()).toEqual(r1.json());
    expect(cap.sends).toHaveLength(1);
    await server.close();
  });

  it('un refus de cible LIBÈRE la clé : le même appel repart une fois le template approuvé', async () => {
    const { server, cap, m, idem } = app({}, { modele: { statut: 'absent' } });
    const r1 = await envoyer(server, CORPS, 'k-libere');
    expect(r1.statusCode).toBe(404);
    expect(idem.has('k-libere')).toBe(false);
    m.modele = { statut: 'approuve', categorie: 'utility', variables: 0 };
    const r2 = await envoyer(server, CORPS, 'k-libere');
    expect(r2.statusCode).toBe(201);
    expect(cap.sends).toHaveLength(1);
    await server.close();
  });

  it('scelle l’idempotence AVANT enqueue : un échec d’enqueue -> 201 sans release (pas de double envoi au retry)', async () => {
    const order: string[] = [];
    let released = false;
    const { server } = app({
      repo: {
        createWithRecipientsSiConfirme: async (_i, recipients, confirmer) => {
          order.push('createSend');
          return (await confirmer(TX_FACTICE, 'campX')) ? { campaignId: 'campX', recipientCount: recipients.length } : null;
        },
      },
      idempotence: {
        complete: async () => { order.push('complete'); return true; },
        release: async () => { released = true; },
      },
      enqueue: async () => { order.push('enqueue'); throw new Error('pg-boss down'); },
    });
    const res = await envoyer(server, CORPS, 'k-seal');
    expect(res.statusCode).toBe(201);
    expect(order).toEqual(['createSend', 'complete', 'enqueue', 'enqueue', 'enqueue']);
    expect(released).toBe(false);
    await server.close();
  });

  it('enqueue : échec TRANSITOIRE -> retry -> succès', async () => {
    let attempts = 0;
    let released = false;
    const { server } = app({
      enqueue: async () => { attempts += 1; if (attempts < 3) throw new Error('pg-boss saturé'); },
      idempotence: {
        release: async () => { released = true; },
      },
    });
    expect((await envoyer(server, CORPS, 'k-retry')).statusCode).toBe(201);
    expect(attempts).toBe(3);
    expect(released).toBe(false);
    await server.close();
  });

  it('enqueue : échec PERSISTANT -> borné à 3 tentatives, 201, idempotence toujours scellée', async () => {
    let attempts = 0;
    let released = false;
    const { server } = app({
      enqueue: async () => { attempts += 1; throw new Error('pg-boss down'); },
      idempotence: {
        release: async () => { released = true; },
      },
    });
    expect((await envoyer(server, CORPS, 'k-retry-ko')).statusCode).toBe(201);
    expect(attempts).toBe(3);
    expect(released).toBe(false);
    await server.close();
  });

  it('échec AVANT scellement (createSend lève) -> release (retry propre)', async () => {
    let released = false;
    const { server } = app({
      repo: {
        createWithRecipientsSiConfirme: async () => { throw new Error('db down'); },
      },
      idempotence: {
        release: async () => { released = true; },
      },
    });
    await expect(envoyer(server, CORPS, 'k-fail')).resolves.toMatchObject({ statusCode: 500 });
    expect(released).toBe(true);
    await server.close();
  });
});

/**
 * 🔴 LA CLÉ ABANDONNÉE PUIS REPRISE (second banc du 2026-10-03). Une clé en cours au-delà du bail est reprise par
 * un autre appel : le premier porteur, s'il vit encore, ne doit ni créer de campagne, ni lancer celle qu'il a
 * déjà créée, ni libérer la clé de l'autre. Chacun de ces trois gestes ferait partir l'envoi deux fois.
 */
describe('POST /v1/sends : une clé reprise par un autre appel', () => {
  const CORPS = { ...TPL, recipients: [{ contactId: C1 }] };

  it('le jeton du claim est celui que reçoivent possede, complete et release', async () => {
    const vus: string[] = [];
    const { server } = app({
      idempotence: {
        claim: async () => ({ claimed: true, jeton: 'jeton-pose' }),
        possede: async (_t, _k, jeton) => { vus.push(`possede:${jeton}`); return true; },
        complete: async (_t, _k, jeton) => { vus.push(`complete:${jeton}`); return true; },
      },
    });
    expect((await envoyer(server, CORPS, 'k-jeton')).statusCode).toBe(201);
    expect(vus).toEqual(['possede:jeton-pose', 'complete:jeton-pose']);
    // Et le refus d'une cible libère avec CE jeton, pas la ligne d'un autre.
    const liberes: string[] = [];
    const { server: s2 } = app({
      idempotence: {
        claim: async () => ({ claimed: true, jeton: 'jeton-refus' }),
        release: async (_t, _k, jeton) => { liberes.push(jeton); },
      },
    }, { modele: { statut: 'absent' } });
    expect((await envoyer(s2, CORPS, 'k-jeton-refus')).statusCode).toBe(404);
    expect(liberes).toEqual(['jeton-refus']);
    await s2.close();
    await server.close();
  });

  it('🔴 reprise AVANT la création : 409, AUCUNE campagne, et la clé de l’autre n’est pas libérée', async () => {
    let released = false;
    const { server, cap } = app({
      idempotence: {
        possede: async () => false,
        release: async () => { released = true; },
      },
    });
    const res = await envoyer(server, CORPS, 'k-reprise-avant');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'idempotency_in_progress' });
    expect(cap.sends).toHaveLength(0);
    expect(cap.enqueued).toHaveLength(0);
    expect(released).toBe(false);
    await server.close();
  });

  it('🔴 reprise APRÈS la garde (scellement refusé dans la transaction) : 409, AUCUNE campagne, rien n’est libéré', async () => {
    let released = false;
    const { server, cap } = app({
      idempotence: {
        complete: async () => false,
        release: async () => { released = true; },
      },
    });
    const res = await envoyer(server, CORPS, 'k-reprise-apres');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'idempotency_in_progress' });
    // La création et le scellement sont une seule transaction : refusé, rien n'existe, pas même un brouillon
    // qu'un admin pourrait lancer depuis la console. ⚠️ Cette ligne-ci est garantie par le CONTRAT du faux dépôt
    // (il ne crée que si la confirmation l'accepte) : la base le prouve dans `stores.integration.test.ts`. Ce que
    // ce test prouve de la ROUTE, ce sont les trois lignes qui suivent.
    expect(cap.sends).toHaveLength(0);
    expect(cap.enqueued).toHaveLength(0);
    expect(released).toBe(false);
    await server.close();
  });

  it('🔴 le scellement part avec le client de la transaction qui crée la campagne', async () => {
    // Scellée avec un autre client que celui de la création, la clé ne naîtrait plus AVEC la campagne : une copie
    // tuée entre les deux laisserait de nouveau une campagne sans clé.
    const txVus: unknown[] = [];
    const tx = { marque: 'transaction-de-creation' } as unknown as PoolClient;
    const { server } = app({
      repo: {
        createWithRecipientsSiConfirme: async (_i, recipients, confirmer) =>
          ((await confirmer(tx, 'camp-tx')) ? { campaignId: 'camp-tx', recipientCount: recipients.length } : null),
      },
      idempotence: {
        complete: async (_t, _k, _j, sendId, _r, txRecu) => { txVus.push(txRecu, sendId); return true; },
      },
    });
    const res = await envoyer(server, CORPS, 'k-tx');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ sendId: 'camp-tx' });
    expect(txVus).toEqual([tx, 'camp-tx']);
    await server.close();
  });

  it('le chemin normal pose, garde et scelle avec le même jeton (le faux magasin les exige comme le vrai)', async () => {
    // Garde du faux lui-même : s'il ignorait le jeton, un jeton perdu en route passerait ici sans bruit.
    const { server, idem } = app();
    const res = await envoyer(server, CORPS, 'k-faux');
    expect(res.statusCode).toBe(201);
    expect(idem.get('k-faux')).toMatchObject({ jeton: 'jeton-k-faux', sendId: res.json().sendId });
    await server.close();
  });
});

describe('POST /v1/sends : forme, numéro, débit, droits', () => {
  it('ratePerMinute : entier de 1 à 80, sinon 400 (plus de ramenage ni d’extinction silencieuse)', async () => {
    const { server, cap } = app();
    for (const [i, r] of ([0, 81, 2.5, '20'] as const).entries()) {
      expect((await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }], ratePerMinute: r }, `i-rate-${i}`)).statusCode, String(r)).toBe(400);
    }
    expect((await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }], ratePerMinute: 20 }, 'i-rate-ok')).statusCode).toBe(201);
    expect(cap.enqueued).toEqual([{ id: 'camp1', rate: 20 }]);
    await server.close();
  });

  it('`createMissing` a disparu : 400 invalid_body qui le nomme', async () => {
    const { server } = app();
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }], createMissing: false }, 'i-cm');
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: string }>().error).toContain('createMissing');
    await server.close();
  });

  it('recipients vide ou de plus de 50 ; cible absente -> 400 qui décrit les cibles', async () => {
    const { server } = app();
    expect((await envoyer(server, { ...TPL, recipients: [] }, 'i-vide')).statusCode).toBe(400);
    const beaucoup = Array.from({ length: 51 }, () => ({ contactId: C1 }));
    expect((await envoyer(server, { ...TPL, recipients: beaucoup }, 'i-51')).statusCode).toBe(400);
    const sansCible = await envoyer(server, { recipients: [{ contactId: C1 }] }, 'i-sans-cible');
    expect(sansCible.statusCode).toBe(400);
    expect(sansCible.json<{ error: string }>().error).toContain('template');
    await server.close();
  });

  it('une chaîne VIDE vaut absence au premier niveau : phoneNumberId prend le numéro par défaut, category est ignorée ou requise', async () => {
    const { server, cap } = app();
    const vide = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }], phoneNumberId: '' }, 'i-pn-vide');
    expect(vide.statusCode).toBe(201);
    expect(cap.sends[0]!.input.phoneNumberId).toBe('pn-default');
    expect((await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }], category: '' }, 'i-cat-vide-tpl')).statusCode).toBe(201);
    const scn = await envoyer(server, { target: { scenario: 'scn_template' }, category: '', recipients: [{ contactId: C1 }] }, 'i-cat-vide-scn');
    expect(scn.statusCode).toBe(400);
    expect(scn.json()).toMatchObject({ code: 'invalid_body' });
    expect(scn.json().error).toMatch(/requise/);
    await server.close();
  });

  it('phoneNumberId d’un autre espace -> 400 invalid_body ; espace sans numéro -> 409 no_whatsapp_number', async () => {
    const { server } = app();
    expect((await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }], phoneNumberId: 'pn-autrui' }, 'i-pn')).json()).toMatchObject({ code: 'invalid_body' });
    await server.close();
    const sans = app({ repo: { getTenantPhoneNumberId: async () => null } });
    const res = await envoyer(sans.server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-sans-pn');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'no_whatsapp_number' });
    await sans.server.close();
  });

  /**
   * 🔴 NUMÉRO DÉLIÉ : REFUSÉ AVANT DE CRÉER L'ENVOI (relecture du 2026-09-25). Rien ne l'arrêtait : l'envoi était
   * accepté en 201, sa campagne butait ensuite sur le point de passage des envois et restait en pause, sans raison
   * lisible par l'API, et ses messages partaient au premier « Relier », parfois des jours plus tard.
   */
  it.each([
    ['template', TPL],
    ['scénario qui ouvre par un template', SCN('scn_template')],
    ['bloc qui fait partir un message de session', NODE('nod_qm')],
  ])('🔴 numéro délié, cible %s -> 409 number_unlinked, rien n’est créé, la clé est LIBÉRÉE', async (_nom, cible) => {
    const lus: string[] = [];
    const { server, cap, idem } = app({ numerosDelies: { estDelie: async (pn) => { lus.push(pn); return true; } } });
    const res = await envoyer(server, { ...cible, recipients: [{ contactId: C1 }] }, 'i-delie');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: MESSAGE_NUMERO_DELIE, code: 'number_unlinked' });
    expect(lus).toEqual(['pn-default']);
    expect(cap.sends).toEqual([]);
    expect(cap.enqueued).toEqual([]);
    expect(cap.resolutions, 'aucune fiche ne doit être créée pour un envoi refusé').toEqual([]);
    expect(idem.has('i-delie'), 'la clé doit être rendue : le même appel repartira une fois le numéro relié').toBe(false);
    await server.close();
  });

  it('🔴 numéro gelé (comptes, lot 2), cible template -> 409 number_frozen, rien n’est créé, la clé est LIBÉRÉE', async () => {
    const { server, cap, idem } = app({ numerosGeles: { estGele: async () => true } });
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-gele');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: MESSAGE_NUMERO_GELE, code: 'number_frozen' });
    expect(cap.sends).toEqual([]);
    expect(cap.resolutions).toEqual([]);
    expect(idem.has('i-gele')).toBe(false);
    await server.close();
  });

  it('🔴 numéro suspendu (lot 4), cible template -> 409 number_suspended, rien n’est créé, la clé est LIBÉRÉE', async () => {
    const { server, cap, idem } = app({ numerosSuspendus: { estSuspendu: async () => true } });
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-suspendu');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: MESSAGE_NUMERO_SUSPENDU, code: 'number_suspended' });
    expect(cap.sends).toEqual([]);
    expect(cap.resolutions).toEqual([]);
    expect(idem.has('i-suspendu')).toBe(false);
    await server.close();
  });

  /**
   * LE CRÉDIT WHATSAPP (lot 2, écart 4) : épuisé ou inactif sur le numéro, l'envoi est refusé à la création avec son code
   * public, rien n'est créé et la clé est rendue. Accepté, il finirait refusé destinataire par destinataire.
   */
  it('🔴 Crédit WhatsApp épuisé, cible template -> 402 whatsapp_credit_exhausted, rien n’est créé, la clé est LIBÉRÉE', async () => {
    const vus: string[] = [];
    const { server, cap, idem } = app({
      creditWhatsapp: { refusAvantEffets: async (t, pn) => { vus.push(`${t}/${pn}`); return new CreditWhatsappRefus('solde', 1); }, refusPourMessage: async () => null },
    });
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-credit');
    expect(res.statusCode).toBe(402);
    expect(res.json()).toEqual({ error: MESSAGE_REFUS_CREDIT.solde, code: 'whatsapp_credit_exhausted' });
    expect(vus).toEqual(['t1/pn-default']);
    expect(cap.sends).toEqual([]);
    expect(cap.resolutions).toEqual([]);
    expect(idem.has('i-credit')).toBe(false);
    await server.close();
  });

  it('🔴 un solde positif qui ne couvre pas le PREMIER message -> 402 avant toute campagne, chiffré sur son destinataire et la catégorie de Meta', async () => {
    const chiffres: string[] = [];
    const { server, cap, idem } = app({
      creditWhatsapp: {
        refusAvantEffets: async () => null,
        refusPourMessage: async (t, pn, dest, categorie) => { chiffres.push(`${t}/${pn}/${dest}/${categorie}`); return new CreditWhatsappRefus('solde', 1, 74_760); },
      },
    });
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }, { contactId: C2 }] }, 'i-credit-premier');
    expect(res.statusCode).toBe(402);
    expect(res.json()).toEqual({ error: MESSAGE_REFUS_CREDIT.solde, code: 'whatsapp_credit_exhausted' });
    // Le premier destinataire réel, et la catégorie que Meta donne au modèle (utility ici), pas celle de la campagne.
    expect(chiffres).toEqual([`t1/pn-default/${PHONE(1)}/utility`]);
    expect(cap.sends).toEqual([]);
    expect(idem.has('i-credit-premier')).toBe(false);
    await server.close();
  });

  it('🔴 Crédit WhatsApp inactif sur le numéro -> 409 whatsapp_credit_line_inactive, rien n’est créé', async () => {
    const { server, cap } = app({ creditWhatsapp: { refusAvantEffets: async () => new CreditWhatsappRefus('ligne_inactive'), refusPourMessage: async () => null } });
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-credit-ligne');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: MESSAGE_REFUS_CREDIT.ligne_inactive, code: 'whatsapp_credit_line_inactive' });
    expect(cap.sends).toEqual([]);
    await server.close();
  });

  it('une cible qui ouvre en RCS ne demande rien au Crédit WhatsApp', async () => {
    const vus: string[] = [];
    const { server, cap } = app({
      repo: { getTenantPhoneNumberId: async () => null },
      creditWhatsapp: { refusAvantEffets: async (t, pn) => { vus.push(`${t}/${pn}`); return new CreditWhatsappRefus('solde', 1); }, refusPourMessage: async () => null },
    });
    const res = await envoyer(server, { target: { rcsMessage: 'relance-panier' }, category: 'utility', recipients: [{ contactId: C1, variables: { commande: '1' } }] }, 'i-credit-rcs');
    expect(res.statusCode).toBe(201);
    expect(vus).toEqual([]);
    expect(cap.sends).toHaveLength(1);
    await server.close();
  });

  /**
   * LES MODÈLES DU MOIS (lot 6, tâche 4) : un envoi qui ouvre par un modèle et ne tient pas dans ce qu'il reste ce mois-ci
   * est refusé en entier, avant toute campagne, et la clé est rendue. La décision qui fait foi reste à l'envoi.
   */
  it('🔴 cible template, plus de destinataires que de modèles restants : 402 plan_limit_reached, rien n’est créé, la clé est LIBÉRÉE', async () => {
    const { server, cap, idem } = app({ modelesDuMois: { etatDuMois: async () => ({ max: 1000, reste: 1 }) } });
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }, { contactId: C2 }] }, 'i-limite');
    expect(res.statusCode).toBe(402);
    expect(res.json()).toMatchObject({ code: 'plan_limit_reached', limite: 'envoisModelesMois', max: 1000, reste: 1, demandes: 2 });
    expect(res.json().upgradeUrl).toMatch(/\/offre$/);
    expect(cap.sends).toEqual([]);
    expect(cap.enqueued).toEqual([]);
    expect(idem.has('i-limite')).toBe(false);
    await server.close();
  });

  it('🔴 mois épuisé : 402 AVANT de résoudre les destinataires, donc aucune fiche créée pour un envoi qui ne partira pas', async () => {
    // Relecture finale du lot 6 : la résolution crée les fiches inconnues, qui entament la limite de contacts de la Base,
    // puis l'envoi était refusé en entier.
    const { server, cap, idem } = app({ modelesDuMois: { etatDuMois: async () => ({ max: 1000, reste: 0 }) } });
    const res = await envoyer(server, { ...TPL, recipients: [{ phone: '+33612345099' }, { contactId: C1 }] }, 'i-epuise');
    expect(res.statusCode).toBe(402);
    expect(res.json()).toMatchObject({ code: 'plan_limit_reached', limite: 'envoisModelesMois', reste: 0, demandes: 2 });
    expect(cap.resolutions).toEqual([]);
    expect(cap.sends).toEqual([]);
    expect(idem.has('i-epuise')).toBe(false);
    await server.close();
  });

  it('cible template qui tient dans le reste du mois : l’envoi est créé', async () => {
    const { server, cap } = app({ modelesDuMois: { etatDuMois: async () => ({ max: 1000, reste: 2 }) } });
    const res = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }, { contactId: C2 }] }, 'i-tient');
    expect(res.statusCode).toBe(201);
    expect(cap.sends).toHaveLength(1);
    await server.close();
  });

  it('🔴 en Base (lot 6, B2a) : un scénario ou un bloc est refusé TOUT DE SUITE en 402, avant le compteur et la clé ; un modèle passe', async () => {
    const base = { offreDe: async () => ({ offre: 'base' as const, droits: DROITS.base, retourEnBaseLe: null, agence: null }) };
    const { server, cap, idem } = app({ offres: base });
    for (const [corps, cle] of [[SCN('scn_template'), 'i-base-scn'], [NODE('nod_tpl'), 'i-base-nod']] as const) {
      const res = await envoyer(server, { ...corps, recipients: [{ contactId: C1 }] }, cle);
      expect(res.statusCode).toBe(402);
      expect(res.json()).toMatchObject({ code: 'plan_feature_unavailable', fonction: 'scenarios' });
      expect(res.json().upgradeUrl).toMatch(/\/offre$/);
      expect(idem.has(cle)).toBe(false);
    }
    expect(cap.resolutions).toEqual([]);
    expect(cap.sends).toEqual([]);
    expect((await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-base-tpl')).statusCode).toBe(201);
    await server.close();
  });

  it('🔴 une cible qui ouvre EN RCS ne compte aucun modèle, même limite épuisée', async () => {
    const { server, cap } = app({ modelesDuMois: { etatDuMois: async () => ({ max: 1000, reste: 0 }) } });
    const res = await envoyer(server, { ...SCN('scn_rcs'), recipients: [{ contactId: C1 }] }, 'i-rcs-limite');
    expect(res.statusCode).toBe(201);
    expect(cap.sends).toHaveLength(1);
    await server.close();
  });

  it('numéro délié, mais la cible OUVRE EN RCS : acceptée, comme les campagnes uniquement RCS que « Délier » laisse tourner', async () => {
    const { server, cap } = app({ numerosDelies: { estDelie: async () => true } });
    const res = await envoyer(server, { ...SCN('scn_rcs'), recipients: [{ contactId: C1 }] }, 'i-delie-rcs');
    expect(res.statusCode).toBe(201);
    expect(cap.sends).toHaveLength(1);
    await server.close();
  });

  it('sans clé -> 401 unauthorized ; sans le droit sends:create -> 403 missing_scope', async () => {
    const { server } = app();
    const sans = await server.inject({ method: 'POST', url: '/v1/sends', headers: { 'content-type': 'application/json' }, payload: { ...TPL, recipients: [{ contactId: C1 }] } });
    expect(sans.statusCode).toBe(401);
    expect(sans.json()).toMatchObject({ code: 'unauthorized' });
    const scope = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-scope', NOSCOPE_KEY);
    expect(scope.statusCode).toBe(403);
    expect(scope.json()).toMatchObject({ code: 'missing_scope' });
    await server.close();
  });
});

describe('GET /v1/sends/{sendId}', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  const BRUT: EnvoiApiBrut = {
    id: ID, status: 'running', createdAt: '2026-09-24T10:00:00.000Z', channel: 'whatsapp', templateName: 'confirmation', templateLanguage: 'fr',
    name: '[API] confirmation',
    workflowCode: null, startNodeId: null, graph: null,
    counts: { pending: 0, sending: 0, sent: 1, failed: 0, skipped: 0 },
    recipientsTotal: 1,
    recipients: [{ contactId: C1, externalId: 'crm-7781', rang: 1, canalEtage: 'whatsapp', status: 'sent', messageId: 'wamid.A', error: null, errorCode: null, sentAt: '2026-09-24T10:00:05.000Z', deliveryStatus: 'delivered', deliveryError: null }],
  };

  it('trouvé : 200 et le CONTRAT de l’API, pas l’objet de la console', async () => {
    const { server } = app({ repo: { lireEnvoiApi: async (id, t) => (id === ID && t === 't1' ? BRUT : null) } });
    const res = await server.inject({ method: 'GET', url: `/v1/sends/${ID}`, ...H(SEND_KEY) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(formaterSuiviEnvoi(BRUT));
    await server.close();
  });

  it('inconnu -> 404 send_not_found ; identifiant qui n’est pas un uuid -> 404 aussi, sans lecture, jamais un 500', async () => {
    let lectures = 0;
    const { server } = app({ repo: { lireEnvoiApi: async () => { lectures += 1; return null; } } });
    const inconnu = await server.inject({ method: 'GET', url: '/v1/sends/22222222-2222-4222-8222-222222222222', ...H(SEND_KEY) });
    expect(inconnu.statusCode).toBe(404);
    expect(inconnu.json()).toMatchObject({ code: 'send_not_found' });
    const pasUuid = await server.inject({ method: 'GET', url: '/v1/sends/inconnu', ...H(SEND_KEY) });
    expect(pasUuid.statusCode).toBe(404);
    expect(pasUuid.json()).toMatchObject({ code: 'send_not_found' });
    expect(lectures).toBe(1);
    await server.close();
  });
});

describe('POST /v1/sends : la cible rcsMessage et les variables par destinataire (lot 3)', () => {
  const RCS = (nom = 'relance-panier') => ({ target: { rcsMessage: nom }, category: 'utility' as const });

  it('🔴 201 : ouverture rcs, campagne RCS SANS numéro WhatsApp (l’espace n’en a même aucun), variables gardées', async () => {
    const { server, cap } = app({ repo: { getTenantPhoneNumberId: async () => null } });
    const res = await envoyer(server, { ...RCS(), recipients: [{ contactId: C1, variables: { commande: '8412' } }] }, 'i-rcs-1');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ opening: 'rcs', recipientCount: 1, skipped: [] });
    expect(cap.sends[0]!.input).toMatchObject({
      channel: 'rcs', rcsAgentId: 'agent-1', phoneNumberId: '', name: '[API] relance-panier', category: 'utility',
      templateName: '', templateLanguage: '', paramMapping: [],
      rcsMessage: { kind: 'text', text: 'Votre commande {{commande}} est prête' },
    });
    expect(cap.sends[0]!.recipients).toEqual([{ contactId: C1, toE164: PHONE(1), resolvedParams: [], variables: { commande: '8412' } }]);
    await server.close();
  });

  it('un phoneNumberId fourni est IGNORÉ sur une cible rcsMessage (§ 3 : il reste optionnel, et un RCS part de l’agent)', async () => {
    const { server, cap } = app();
    const res = await envoyer(server, { ...RCS(), phoneNumberId: 'pn-autrui', recipients: [{ contactId: C1 }] }, 'i-rcs-pn');
    expect(res.statusCode).toBe(201);
    expect(cap.sends[0]!.input.phoneNumberId).toBe('');
    await server.close();
  });

  it('message inconnu : 404 ; contenu illisible : 422 ; canal éteint : 409 ; ni campagne, ni fiche résolue', async () => {
    const { server, cap } = app({
      rcs: {
        messages: {
          getByName: async (_t, nom) => (nom === 'illisible' ? { name: 'illisible', content: null } : null),
        },
        agents: {
          agentIdForTenant: async () => 'agent-1',
        },
      },
    });
    const r1 = await envoyer(server, { ...RCS('inconnu'), recipients: [{ contactId: C1 }] }, 'i-rcs-404');
    expect([r1.statusCode, r1.json<{ code: string }>().code]).toEqual([404, 'rcs_message_not_found']);
    const r2 = await envoyer(server, { ...RCS('illisible'), recipients: [{ contactId: C1 }] }, 'i-rcs-422');
    expect([r2.statusCode, r2.json<{ code: string }>().code]).toEqual([422, 'unsendable_target']);
    expect(cap.sends).toEqual([]);
    expect(cap.resolutions).toEqual([]);
    await server.close();
    const eteint = app({ rcs: { messages: { getByName: async () => ({ name: 'x', content: { kind: 'text', text: 'x' } }) }, agents: { agentIdForTenant: async () => null } } });
    const r3 = await envoyer(eteint.server, { ...RCS('x'), recipients: [{ contactId: C1 }] }, 'i-rcs-409');
    expect([r3.statusCode, r3.json<{ code: string }>().code]).toEqual([409, 'rcs_not_enabled']);
    expect(eteint.cap.sends).toEqual([]);
    await eteint.server.close();
  });

  it('sans category : 400 ; params non vides : 400 ; une liste params VIDE vaut son absence', async () => {
    const { server, cap } = app();
    const sansCat = await envoyer(server, { target: { rcsMessage: 'relance-panier' }, recipients: [{ contactId: C1 }] }, 'i-rcs-cat');
    expect([sansCat.statusCode, sansCat.json<{ code: string }>().code]).toEqual([400, 'invalid_body']);
    const params = [{ position: 1, source: { type: 'literal', value: 'x' } }];
    expect((await envoyer(server, { ...RCS(), params, recipients: [{ contactId: C1 }] }, 'i-rcs-params')).statusCode).toBe(400);
    expect((await envoyer(server, { ...RCS(), params: [], recipients: [{ contactId: C1 }] }, 'i-rcs-params-vides')).statusCode).toBe(201);
    expect(cap.sends).toHaveLength(1);
    await server.close();
  });

  it('🔴 un nom plus long que la bibliothèque n’en accepte : 400 invalid_body, rien n’est cherché', async () => {
    const { server, cap } = app();
    expect((await envoyer(server, { ...RCS('x'.repeat(121)), recipients: [{ contactId: C1 }] }, 'i-rcs-121')).statusCode).toBe(400);
    expect(cap.sends).toEqual([]);
    await server.close();
  });

  it('🔴 un nom de 120 caractères n’est PAS coupé : le suivi relit le message entier', async () => {
    const nom = 'x'.repeat(120);
    const { server, cap } = app({ rcs: { messages: { getByName: async (_t, n) => ({ name: n, content: { kind: 'text', text: 'Bonjour' } }) }, agents: { agentIdForTenant: async () => 'agent-1' } } });
    await envoyer(server, { ...RCS(nom), recipients: [{ contactId: C1 }] }, 'i-rcs-120');
    expect(cap.sends[0]!.input.name).toBe(`${PREFIXE_ENVOI_API}${nom}`);
    expect(nomDuMessageRcs(cap.sends[0]!.input.name)).toBe(nom);
    await server.close();
  });

  it('🔴 variables sur un scénario ou un bloc : 400 invalid_body, AVANT toute résolution de fiche', async () => {
    const { server, cap } = app();
    const r1 = await envoyer(server, { ...SCN('scn_template'), recipients: [{ contactId: C1 }, { contactId: C2, variables: { a: 'b' } }] }, 'i-var-scn');
    expect([r1.statusCode, r1.json<{ code: string }>().code]).toEqual([400, 'invalid_body']);
    expect(r1.json<{ error: string }>().error).toContain('recipients.1.variables');
    const r2 = await envoyer(server, { ...NODE('nod_qm'), recipients: [{ contactId: C1, variables: { a: 'b' } }] }, 'i-var-node');
    expect([r2.statusCode, r2.json<{ code: string }>().code]).toEqual([400, 'invalid_body']);
    expect(cap.resolutions).toEqual([]);
    expect(cap.sends).toEqual([]);
    await server.close();
  });

  it('un nom de variable invalide ÉCARTE ce destinataire (invalid_recipient), sans faire tomber l’envoi', async () => {
    const { server } = app();
    const res = await envoyer(server, { ...RCS(), recipients: [{ contactId: C1, variables: { 'a b': 'x' } }, { contactId: C2 }] }, 'i-var-nom');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ recipientCount: 1, skipped: [{ index: 0, reason: 'invalid_recipient' }] });
    await server.close();
  });

  it('🔴 STOP RCS : opted_out ; fiche sans numéro : no_phone (le tri du lot 2, sur l’ouverture rcs)', async () => {
    const fiches = new Map<string, ContactEnvoi>([
      [C3, fiche(C3, 3, { rcsDesabonne: true })],
      [C4, fiche(C4, 4, { phone_e164: null, bsuid: 'BS4' })],
    ]);
    const { server } = app({}, { fiches });
    const res = await envoyer(server, { ...RCS(), recipients: [{ contactId: C3 }, { contactId: C4 }] }, 'i-rcs-ecarts');
    expect(res.json()).toMatchObject({ recipientCount: 0, skipped: [{ index: 0, reason: 'opted_out' }, { index: 1, reason: 'no_phone' }] });
    await server.close();
  });

  it('template : la source « variable » lit la variable du destinataire, sinon missing_variable à son index', async () => {
    const { server, cap } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 1 } });
    const res = await envoyer(server, {
      ...TPL, params: [{ position: 1, source: { type: 'variable', key: 'commande' } }],
      recipients: [{ contactId: C1, variables: { commande: '8412' } }, { contactId: C2 }],
    }, 'i-tpl-var');
    expect(res.statusCode).toBe(201);
    expect(cap.sends[0]!.recipients.map((r) => r.resolvedParams)).toEqual([['8412']]);
    expect(res.json()).toMatchObject({ skipped: [{ index: 1, reason: 'missing_variable' }] });
    await server.close();
  });
});

describe('POST /v1/sends : les params d’un scénario qui ouvre par un template (correctif du lot 3)', () => {
  /**
   * 🔴 LE DÉFAUT : `params` était refusé sur toute cible scénario, alors qu'une campagne de scénario transmet ses
   * variables à son template d'ouverture (`startWorkflow`, `src/campaign/engine.ts`) et que la console
   * l'accepte. Un scénario qui ouvre par un template à variable rendait donc 201, puis chaque destinataire
   * échouait chez Meta (le template partait sans ses variables).
   */
  const PRENOM = [{ position: 1, source: { type: 'field', key: 'prenom' } }];
  const CAMILLE = new Map<string, ContactEnvoi>([[C1, fiche(C1, 1, { fields: { prenom: 'Camille' } })]]);

  it('🔴 le template d’ouverture attend une variable et aucun params ne la couvre : 422 unsendable_target, rien n’est créé', async () => {
    const { server, cap } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 1 } });
    const res = await envoyer(server, { ...SCN('scn_template'), recipients: [{ contactId: C1 }] }, 'i-scn-sans-params');
    expect([res.statusCode, res.json<{ code: string }>().code]).toEqual([422, 'unsendable_target']);
    expect(res.json<{ error: string }>().error).toContain('promo');
    expect(cap.sends).toEqual([]);
    expect(cap.resolutions).toEqual([]);
    await server.close();
  });

  it('params qui la couvrent : 201, le mapping est gardé et la valeur part résolue avec le destinataire', async () => {
    const lus: string[] = [];
    const { server, cap } = app(
      { lireModele: async (_t, nom, langue) => { lus.push(`${nom}|${langue}`); return { statut: 'approuve', categorie: 'utility', variables: 1 }; } },
      { fiches: CAMILLE },
    );
    const res = await envoyer(server, { ...SCN('scn_template'), params: PRENOM, recipients: [{ contactId: C1 }] }, 'i-scn-params');
    expect(res.statusCode).toBe(201);
    // Le template d'OUVERTURE, lu chez Meta dans la langue du bloc (`fr` par défaut, comme l'exécuteur).
    expect(lus).toEqual(['promo|fr']);
    expect(cap.sends[0]!.input).toMatchObject({ workflowId: 'wf-scn_template', paramMapping: PRENOM });
    expect(cap.sends[0]!.recipients.map((r) => r.resolvedParams)).toEqual([['Camille']]);
    await server.close();
  });

  it('un nombre de params différent de celui du template : 422 ; la source « variable » sur un scénario : 400', async () => {
    const { server, cap } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 2 }, fiches: CAMILLE });
    const trop = await envoyer(server, { ...SCN('scn_template'), params: PRENOM, recipients: [{ contactId: C1 }] }, 'i-scn-compte');
    expect([trop.statusCode, trop.json<{ code: string }>().code]).toEqual([422, 'unsendable_target']);
    const variable = await envoyer(server, {
      ...SCN('scn_template'), params: [{ position: 1, source: { type: 'variable', key: 'commande' } }], recipients: [{ contactId: C1 }],
    }, 'i-scn-variable');
    expect([variable.statusCode, variable.json<{ code: string }>().code]).toEqual([400, 'invalid_body']);
    expect(cap.sends).toEqual([]);
    await server.close();
  });

  /**
   * 🔴 LE DÉFAUT DU 2026-11-21 (bot Odalys, palier J-10) : un scénario dont le bloc d'ouverture a ses variables
   * choisies dans la console, appelé SANS `params`, était refusé en 422 alors que l'écran promet que ces choix
   * s'appliquent. Sans `params`, les champs du bloc deviennent le mapping de l'envoi, s'ils couvrent tout.
   */
  const CAMILLE_DOSSIER = new Map<string, ContactEnvoi>([[C1, fiche(C1, 1, { fields: { prenom: 'Camille', dossier: 'D-42' } })]]);

  it('🔴 sans params, les champs choisis dans le bloc d’ouverture couvrent les variables : 201, ils deviennent le mapping', async () => {
    const { server, cap } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 2 }, fiches: CAMILLE_DOSSIER });
    for (const [corps, cle] of [[{}, 'i-bloc-absent'], [{ params: [] }, 'i-bloc-vide']] as const) {
      const res = await envoyer(server, { ...SCN('scn_sources'), ...corps, recipients: [{ contactId: C1 }] }, cle);
      expect(res.statusCode, cle).toBe(201);
    }
    expect(cap.sends.map((e) => e.input.paramMapping)).toEqual([CHAMPS_DU_BLOC, CHAMPS_DU_BLOC]);
    expect(cap.sends.map((e) => e.recipients.map((r) => r.resolvedParams))).toEqual([[['Camille', 'D-42']], [['Camille', 'D-42']]]);
    await server.close();
  });

  it('params fourni prime sur les champs du bloc, et son compte reste vérifié', async () => {
    const { server, cap } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 2 }, fiches: CAMILLE_DOSSIER });
    const lit = [{ position: 1, source: { type: 'literal', value: 'Chère cliente' } }, { position: 2, source: { type: 'field', key: 'dossier' } }];
    const ok = await envoyer(server, { ...SCN('scn_sources'), params: lit, recipients: [{ contactId: C1 }] }, 'i-bloc-prime');
    expect(ok.statusCode).toBe(201);
    expect(cap.sends[0]!.input.paramMapping).toEqual(lit);
    const court = await envoyer(server, { ...SCN('scn_sources'), params: lit.slice(0, 1), recipients: [{ contactId: C1 }] }, 'i-bloc-court');
    expect([court.statusCode, court.json<{ code: string }>().code]).toEqual([422, 'unsendable_target']);
    expect(cap.sends).toHaveLength(1);
    await server.close();
  });

  it('les champs du bloc ne couvrent pas toutes les variables : le 422 reste, et dit pourquoi', async () => {
    const { server, cap } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 2 }, fiches: CAMILLE_DOSSIER });
    const res = await envoyer(server, { ...SCN('scn_sources_partiel'), recipients: [{ contactId: C1 }] }, 'i-bloc-partiel');
    expect([res.statusCode, res.json<{ code: string }>().code]).toEqual([422, 'unsendable_target']);
    expect(res.json<{ error: string }>().error).toContain('bloc d’ouverture');
    expect(cap.sends).toEqual([]);
    await server.close();
  });

  it('⚠️ un template sans variable part sans mapping, même si le bloc garde des champs d’une version précédente', async () => {
    const { server, cap } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 0 }, fiches: CAMILLE_DOSSIER });
    const res = await envoyer(server, { ...SCN('scn_sources'), recipients: [{ contactId: C1 }] }, 'i-bloc-perime');
    expect(res.statusCode).toBe(201);
    expect(cap.sends[0]!.input.paramMapping).toEqual([]);
    await server.close();
  });

  it('le template d’ouverture illisible chez Meta : 422 template_category_unknown ; absent : 404 template_not_found', async () => {
    const illisible = app({}, { modele: { statut: 'illisible' } });
    const r1 = await envoyer(illisible.server, { ...SCN('scn_template'), recipients: [{ contactId: C1 }] }, 'i-scn-illisible');
    expect([r1.statusCode, r1.json<{ code: string }>().code]).toEqual([422, 'template_category_unknown']);
    expect(illisible.cap.sends).toEqual([]);
    await illisible.server.close();
    const absent = app({}, { modele: { statut: 'absent' } });
    const r2 = await envoyer(absent.server, { ...SCN('scn_template'), recipients: [{ contactId: C1 }] }, 'i-scn-absent');
    expect([r2.statusCode, r2.json<{ code: string }>().code]).toEqual([404, 'template_not_found']);
    await absent.server.close();
  });

  it('🔴 la catégorie lue chez Meta ne se relâche jamais : un template marketing annoncé utility écarte qui n’a pas consenti', async () => {
    const { server, cap } = app({}, {
      modele: { statut: 'approuve', categorie: 'marketing', variables: 0 },
      fiches: new Map([[C1, fiche(C1, 1, { optInStatus: 'unknown' })]]),
    });
    const res = await envoyer(server, { ...SCN('scn_template'), recipients: [{ contactId: C1 }] }, 'i-scn-marketing');
    expect(res.json()).toMatchObject({ recipientCount: 0, skipped: [{ index: 0, reason: 'no_consent' }] });
    expect(cap.sends[0]!.input.category).toBe('marketing');
    await server.close();
  });

  it('un scénario qui ouvre en RCS n’est pas lu chez Meta, et garde la catégorie déclarée', async () => {
    let lectures = 0;
    const { server, cap } = app({ lireModele: async () => { lectures += 1; return { statut: 'absent' }; } });
    const res = await envoyer(server, { ...SCN('scn_rcs'), recipients: [{ contactId: C1 }] }, 'i-scn-rcs');
    expect(res.statusCode).toBe(201);
    expect(lectures).toBe(0);
    expect(cap.sends[0]!.input.category).toBe('utility');
    await server.close();
  });

  it('comme la cible template : un template à une variable sans params -> 422, et le bon nombre -> 201', async () => {
    const { server, cap } = app({}, { modele: { statut: 'approuve', categorie: 'utility', variables: 1 }, fiches: CAMILLE });
    const sans = await envoyer(server, { ...TPL, recipients: [{ contactId: C1 }] }, 'i-tpl-sans-params');
    expect([sans.statusCode, sans.json<{ code: string }>().code]).toEqual([422, 'unsendable_target']);
    const avec = await envoyer(server, { ...TPL, params: PRENOM, recipients: [{ contactId: C1 }] }, 'i-tpl-avec-params');
    expect(avec.statusCode).toBe(201);
    expect(cap.sends).toHaveLength(1);
    await server.close();
  });
});

/**
 * LE PONT DU PARCOURS D'ÉVÉNEMENT (menu « Scénario », lot 4, décision 28) : une option INTERNE de l'envoi public, que seul un
 * adaptateur pose (Shopify, au lot 5). Le corps HTTP de `/v1/sends` ne peut pas la poser : un intégrateur ne fait pas
 * naître de parcours d'événement.
 */
describe('l’option interne « parcoursEvenement » de l’envoi public (lot 4)', () => {
  const PONT = {
    workflowId: 'wf-panier', noeudId: 'tpl', type: 'evenement_shopify' as const, origine: 'shopify:b:checkouts/create:1',
    boutons: [{ type: 'QUICK_REPLY', text: 'Reprendre' }],
  };
  const compter = async () => true;
  const corps = (o: Record<string, unknown> = {}) => ({ ...TPL, recipients: [{ contactId: C1 }], ...o });

  it('🔴 posée par l’option, elle arrive à la création de la campagne template', async () => {
    const { sends, cap } = app({}, { modele: { statut: 'approuve', categorie: 'marketing', variables: 0 } });
    await lancerEnvoiPublic(sends, 't1', corps(), 'i-pont-1', compter, { parcoursEvenement: PONT });
    expect(cap.sends[0]!.input.parcoursEvenement).toEqual(PONT);
  });

  it('🔴 le corps HTTP ne peut pas la poser : refusé en 400 (champ inconnu), rien n’est créé', async () => {
    const { sends, cap } = app({}, { modele: { statut: 'approuve', categorie: 'marketing', variables: 0 } });
    const issue = await lancerEnvoiPublic(sends, 't1', corps({ parcoursEvenement: PONT }), 'i-pont-2', compter);
    expect(issue).toEqual({ statut: 400, corps: { error: 'corps : champ inconnu (parcoursEvenement)', code: 'invalid_body' } });
    expect(cap.sends).toEqual([]);
  });
});

/**
 * 🔴 LA CIBLE JUGÉE SANS RIEN ÉCRIRE (lot 1 du CSM virtuel, B8, livraison 2) : le oui d'un envoi à une personne la relit à la
 * préparation et au clic (`src/mise-en-ligne/envois.ts`). Les MÊMES pièces que l'envoi, et aucune écriture : ni clé
 * réservée, ni fiche créée ni consentement écrit, ni campagne.
 */
describe('jugerCible : la cible d’un envoi, jugée sans rien écrire (CSM, B8)', () => {
  const corps = (cible: object, params: object[] = []) => ({
    ...cible, ...(params.length > 0 ? { params } : {}),
    recipients: [{ phone: '+33612345678', consent: 'opted_in', consentSource: 'déclaré dans Claude par u1' }],
  });
  const CLAIRE = [{ position: 1, source: { type: 'literal', value: 'Claire' } }];

  it('🔴 un modèle : sa catégorie LUE CHEZ META ; absent, ou un compte de variables qui diffère : le refus de l’envoi ; rien n’est écrit', async () => {
    const { sends, cap, idem } = app({}, { modele: { statut: 'approuve', categorie: 'marketing', variables: 1 } });
    expect(await jugerCible(sends, 't1', corps(TPL, CLAIRE))).toEqual({ ok: true, categorie: 'marketing', label: 'confirmation', workflowId: null });
    expect(await jugerCible(sends, 't1', corps(TPL))).toMatchObject({ ok: false, reponse: { statut: 422, corps: { code: 'unsendable_target' } } });
    const absent = app({}, { modele: { statut: 'absent' } });
    expect(await jugerCible(absent.sends, 't1', corps(TPL))).toMatchObject({ ok: false, reponse: { statut: 404, corps: { code: 'template_not_found' } } });
    expect([idem.size, cap.resolutions.length, cap.consentements.length, cap.sends.length]).toEqual([0, 0, 0, 0]);
  });

  it('🔴 un scénario : son identifiant ; un scénario qui ouvre par un message de session, ou hors de l’offre : refusé', async () => {
    const { sends } = app();
    expect(await jugerCible(sends, 't1', corps(SCN('scn_template')))).toMatchObject({ ok: true, label: 'scn_template', workflowId: 'wf-scn_template' });
    expect(await jugerCible(sends, 't1', corps(SCN('scn_session')))).toMatchObject({ ok: false, reponse: { statut: 422, corps: { code: 'unsendable_target' } } });
    const base = { offreDe: async () => ({ offre: 'base' as const, droits: DROITS.base, retourEnBaseLe: null, agence: null }) };
    expect(await jugerCible(app({ offres: base }).sends, 't1', corps(SCN('scn_template'))))
      .toMatchObject({ ok: false, reponse: { statut: 402, corps: { code: 'plan_feature_unavailable' } } });
  });

  it('un espace sans numéro WhatsApp : le refus de l’envoi dès la préparation', async () => {
    const { sends } = app({ repo: { getTenantPhoneNumberId: async () => null } });
    expect(await jugerCible(sends, 't1', corps(TPL))).toMatchObject({ ok: false, reponse: { statut: 409, corps: { code: 'no_whatsapp_number' } } });
  });

  it('un corps mal formé : le 400 de l’envoi', async () => {
    const { sends } = app();
    expect(await jugerCible(sends, 't1', { ...TPL, recipients: [] })).toMatchObject({ ok: false, reponse: { statut: 400, corps: { code: 'invalid_body' } } });
  });
});

/**
 * LE PDF PROPRE À UN DESTINATAIRE (plan `docs/superpowers/plans/2026-12-18-pdf-par-destinataire-api.md`, lot B).
 * 🔴 L'invariant vu d'ici : un modèle MARQUÉ « document par destinataire » ne part jamais sans le PDF de son destinataire,
 * et l'adresse du PDF (signée, courte) n'est ni écrite ni journalisée : seul le code `doc_…` voyage, sur le destinataire.
 */
describe('POST /v1/sends : le PDF propre au destinataire (`recipients[0].document`)', () => {
  const ADRESSE = 'https://wp.actiff.example/bons/Bon%20de%20r%C3%A9servation%204812.pdf?Expires=1&Signature=SECRET';
  const CODE = 'doc_0123456789abcdef0123456789abcdef';
  const DOC = { url: ADRESSE };
  const SANS_MARQUE = { entete: { parDestinataire: false } };
  const MARQUE = { entete: { parDestinataire: true } };
  const etat = (a: ReturnType<typeof app>) => [a.idem.size, a.cap.sends.length, a.cap.telechargements.length, a.cap.depots.length];

  it('201 : le PDF est recopié PENDANT l’appel (5 Mo au plus), rangé au numéro, et seul son code voyage sur le destinataire', async () => {
    const a = app({}, MARQUE);
    const res = await envoyer(a.server, { ...TPL, recipients: [{ contactId: C1, document: { ...DOC, filename: 'Bon 4812' } }] }, 'i-doc');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ sendId: 'camp1', opening: 'whatsapp_template', recipientCount: 1, created: 0, matched: 1, skipped: [], skippedTotal: 0 });
    expect(a.cap.telechargements).toEqual([{ url: ADRESSE, plafond: 5 * 1024 * 1024 }]);
    // Sous le wa_id que le moteur relira (`waIdOfTarget`) : les chiffres nus du numéro.
    expect(a.cap.depots).toEqual([{ tenantId: 't1', waId: '33612345001', nom: 'Bon 4812.pdf', taille: 12 }]);
    expect(a.cap.sends[0]!.recipients).toEqual([{ contactId: C1, toE164: PHONE(1), resolvedParams: [], documentCode: CODE }]);
    expect(a.cap.places).toEqual({ prises: 1, rendues: 1 });
    // 🔴 L'adresse ne s'écrit nulle part : ni sur la campagne, ni sur le destinataire, ni dans le rapport scellé.
    expect(JSON.stringify([a.cap.sends, [...a.idem.values()], a.cap.resolutions])).not.toContain('Signature');
    await a.server.close();
  });

  it('sans `filename`, le nom est celui que porte l’adresse ; un modèle à en-tête Document NON marqué accepte aussi le document', async () => {
    const a = app({}, SANS_MARQUE);
    expect((await envoyer(a.server, { ...TPL, recipients: [{ phone: PHONE(1), document: DOC }] }, 'i-doc-nom')).statusCode).toBe(201);
    expect(a.cap.depots.map((d) => d.nom)).toEqual(['Bon de réservation 4812.pdf']);
    expect(a.cap.sends[0]!.recipients[0]!.documentCode).toBe(CODE);
    await a.server.close();
  });

  it('🔴 un modèle MARQUÉ sans document : 422 `unsendable_target`, rien n’est créé, la clé est rendue', async () => {
    for (const recipients of [[{ contactId: C1 }], [{ contactId: C1 }, { contactId: C2 }], [{ contactId: C1, document: null }]]) {
      const a = app({}, MARQUE);
      const res = await envoyer(a.server, { ...TPL, recipients }, 'i-marque');
      expect(res.statusCode, JSON.stringify(recipients)).toBe(422);
      expect(res.json()).toMatchObject({ code: 'unsendable_target', error: expect.stringContaining('document propre à chaque destinataire') });
      expect(etat(a)).toEqual([0, 0, 0, 0]);
      // Avant la résolution des destinataires : aucune fiche n'est créée pour un envoi qui ne partira pas.
      expect(a.cap.resolutions).toHaveLength(0);
      await a.server.close();
    }
  });

  it('un modèle à en-tête Document NON marqué, sans document : il part avec le fichier du modèle, comme avant', async () => {
    const a = app({}, SANS_MARQUE);
    expect((await envoyer(a.server, { ...TPL, recipients: [{ contactId: C1 }, { contactId: C2 }] }, 'i-fichier-du-modele')).statusCode).toBe(201);
    expect(a.cap.sends[0]!.recipients.map((r) => r.documentCode)).toEqual([undefined, undefined]);
    expect(a.cap.telechargements).toHaveLength(0);
    await a.server.close();
  });

  it('🔴 un document sur un modèle SANS en-tête Document : 422 `unsendable_target`, rien n’est téléchargé', async () => {
    const a = app();
    const res = await envoyer(a.server, { ...TPL, recipients: [{ contactId: C1, document: DOC }] }, 'i-sans-entete');
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'unsendable_target', error: expect.stringContaining('n’a pas d’en-tête Document') });
    expect(etat(a)).toEqual([0, 0, 0, 0]);
    await a.server.close();
  });

  it('🔴 les refus de forme (400 `invalid_body`) tombent AVANT le compteur d’usage et la clé d’idempotence', async () => {
    const cas: Array<[string, object, string]> = [
      ['un scénario', { ...SCN('scn_template'), recipients: [{ contactId: C1, document: DOC }] }, 'recipients.0.document : n’a de sens que sur un template'],
      ['un bloc', { ...NODE('nod_tpl'), recipients: [{ contactId: C1, document: DOC }] }, 'recipients.0.document : n’a de sens que sur un template'],
      ['un message RCS', { target: { rcsMessage: 'relance-panier' }, category: 'utility', recipients: [{ contactId: C1, document: DOC }] }, 'recipients.0.document : n’a de sens que sur un template'],
      ['deux destinataires', { ...TPL, recipients: [{ contactId: C1 }, { contactId: C2, document: DOC }] }, 'recipients.1.document : un seul destinataire par appel'],
      ['une adresse http', { ...TPL, recipients: [{ contactId: C1, document: { url: 'http://exemple.fr/a.pdf' } }] }, 'recipients.0.document.url : une adresse https:// est attendue'],
      ['une adresse de plus de 4 096 caractères', { ...TPL, recipients: [{ contactId: C1, document: { url: `https://exemple.fr/${'a'.repeat(4096)}` } }] }, 'recipients.0.document.url : 4096 caractère(s) au plus'],
      ['un nom de plus de 100 caractères', { ...TPL, recipients: [{ contactId: C1, document: { ...DOC, filename: 'a'.repeat(101) } }] }, 'recipients.0.document.filename : 100 caractère(s) au plus'],
      ['une clé inconnue', { ...TPL, recipients: [{ contactId: C1, document: { ...DOC, fileName: 'x' } }] }, 'recipients.0.document : champ inconnu (fileName)'],
      ['une chaîne au lieu d’un objet', { ...TPL, recipients: [{ contactId: C1, document: ADRESSE }] }, 'recipients.0.document : objet attendu'],
      ['sans adresse', { ...TPL, recipients: [{ contactId: C1, document: { filename: 'x.pdf' } }] }, 'recipients.0.document.url : texte attendu'],
    ];
    for (const [quoi, corps, debut] of cas) {
      const a = app({}, MARQUE);
      let comptes = 0;
      const r = await lancerEnvoiPublic(a.sends, 't1', corps, 'i-forme', async () => { comptes += 1; return true; });
      expect(r, quoi).toMatchObject({ statut: 400, corps: { code: 'invalid_body' } });
      expect((r as { corps: { error: string } }).corps.error, quoi).toContain(debut);
      expect([comptes, ...etat(a), a.cap.lecturesEntete], quoi).toEqual([0, 0, 0, 0, 0, 0]);
      await a.server.close();
    }
  });

  it('🔴 un PDF refusé (adresse interne, plus de 5 Mo, pas un PDF, délai) : 422 `invalid_header_media` avec son motif, rien n’est créé, la clé et la place sont rendues', async () => {
    for (const refus of ['ce nom pointe vers une adresse interne', 'fichier trop lourd : 5 Mo au plus pour cet en-tête', 'le fichier n’est pas un document PDF', 'pas de réponse en 20 s']) {
      const a = app({}, { ...MARQUE, telechargement: { refus } });
      const res = await envoyer(a.server, { ...TPL, recipients: [{ contactId: C1, document: DOC }] }, 'i-refus');
      expect(res.statusCode, refus).toBe(422);
      expect(res.json()).toEqual({ code: 'invalid_header_media', error: `recipients.0.document : ${refus}` });
      expect([a.idem.size, a.cap.sends.length, a.cap.depots.length, a.cap.enqueued.length]).toEqual([0, 0, 0, 0]);
      expect(a.cap.places).toEqual({ prises: 1, rendues: 1 });
      await a.server.close();
    }
  });

  it('toutes les places de téléchargement prises : 429 `rate_limited` avec `Retry-After`, rien n’est téléchargé, la clé est rendue', async () => {
    const a = app({}, { ...MARQUE, places: false });
    const res = await envoyer(a.server, { ...TPL, recipients: [{ contactId: C1, document: DOC }] }, 'i-occupe');
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: 'rate_limited' });
    expect(res.headers['retry-after']).toBe('2');
    expect(etat(a)).toEqual([0, 0, 0, 0]);
    await a.server.close();
  });

  it('une panne du rangement : l’erreur remonte, la clé et la place sont rendues, rien n’est créé', async () => {
    const a = app({}, MARQUE);
    a.sends.documents.recopie.deposer = async () => { throw new Error('bucket muet'); };
    await expect(lancerEnvoiPublic(a.sends, 't1', { ...TPL, recipients: [{ contactId: C1, document: DOC }] }, 'i-panne', async () => true)).rejects.toThrow('bucket muet');
    expect([a.idem.size, a.cap.sends.length]).toEqual([0, 0]);
    expect(a.cap.places).toEqual({ prises: 1, rendues: 1 });
    await a.server.close();
  });

  it('🔴 un destinataire écarté (désabonné) : rien n’est téléchargé ni rangé, et l’envoi le rapporte', async () => {
    const a = app({}, { ...MARQUE, fiches: new Map([[C1, fiche(C1, 1, { optInStatus: 'opted_out' })]]) });
    const res = await envoyer(a.server, { ...TPL, recipients: [{ contactId: C1, document: DOC }] }, 'i-ecarte');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ recipientCount: 0, skipped: [{ index: 0, reason: 'opted_out' }] });
    expect([a.cap.telechargements.length, a.cap.depots.length]).toEqual([0, 0]);
    await a.server.close();
  });

  it('un rejeu de la même clé rend le rapport scellé sans rien retélécharger (l’adresse signée a pu expirer)', async () => {
    const a = app({}, MARQUE);
    const corps = { ...TPL, recipients: [{ contactId: C1, document: DOC }] };
    const premier = await envoyer(a.server, corps, 'i-rejeu');
    const rejeu = await envoyer(a.server, corps, 'i-rejeu');
    expect([premier.statusCode, rejeu.statusCode]).toEqual([201, 201]);
    expect(rejeu.json()).toEqual(premier.json());
    expect([a.cap.telechargements.length, a.cap.sends.length]).toEqual([1, 1]);
    await a.server.close();
  });

  it('🔴 l’adresse du PDF n’est jamais journalisée, même quand tout échoue', async () => {
    const lignes: string[] = [];
    const espions = (['error', 'warn', 'log', 'info'] as const).map((n) => vi.spyOn(console, n).mockImplementation((...x) => { lignes.push(x.map(String).join(' ')); }));
    try {
      const refuse = app({}, { ...MARQUE, telechargement: { refus: 'le serveur du fichier a répondu HTTP 403' } });
      await envoyer(refuse.server, { ...TPL, recipients: [{ contactId: C1, document: DOC }] }, 'i-journal-1');
      const panne = app({}, MARQUE);
      panne.sends.documents.recopie.deposer = async () => { throw new Error('bucket muet'); };
      await envoyer(panne.server, { ...TPL, recipients: [{ contactId: C1, document: DOC }] }, 'i-journal-2');
      await refuse.server.close();
      await panne.server.close();
    } finally {
      for (const e of espions) e.mockRestore();
    }
    expect(lignes.join('\n')).not.toContain('Signature');
    expect(lignes.join('\n')).not.toContain('actiff');
  });

  it('🔴 `jugerCible` (le oui d’un envoi à une personne) refuse un modèle marqué sans document, et un document mal placé', async () => {
    const corps = (cible: object, recipients: unknown[] = [{ contactId: C1 }]) => ({ idempotencyKey: 'j-doc', ...cible, recipients });
    const a = app({}, MARQUE);
    expect(await jugerCible(a.sends, 't1', corps(TPL))).toMatchObject({ ok: false, reponse: { statut: 422, corps: { code: 'unsendable_target' } } });
    expect(await jugerCible(a.sends, 't1', corps(TPL, [{ contactId: C1, document: DOC }]))).toMatchObject({ ok: true });
    expect(await jugerCible(a.sends, 't1', corps(SCN('scn_template'), [{ contactId: C1, document: DOC }]))).toMatchObject({ ok: false, reponse: { statut: 400, corps: { code: 'invalid_body' } } });
    // Jugée sans rien écrire ni télécharger.
    expect(etat(a)).toEqual([0, 0, 0, 0]);
    await a.server.close();
  });

  /**
   * 🔴 LE DOCUMENT DÉJÀ RECOPIÉ (lot C du 2026-12-18, le oui d'un envoi de Claude) : l'option INTERNE `documentRecopie` tient
   * lieu de `recipients[0].document`, sous les MÊMES règles (un template, un destinataire, jamais avec un document dans le
   * corps), et rien n'est téléchargé : le code voyage tel quel sur le destinataire.
   */
  it('🔴 `documentRecopie` : un modèle marqué part avec ce code, sans rien télécharger ; `jugerCible` le sait par `documentHorsCorps`', async () => {
    const a = app({}, MARQUE);
    const r = await lancerEnvoiPublic(a.sends, 't1', { ...TPL, recipients: [{ contactId: C1 }] }, 'i-recopie', async () => true, { documentRecopie: CODE });
    expect(r).toMatchObject({ statut: 201 });
    expect(a.cap.sends[0]!.recipients).toEqual([{ contactId: C1, toE164: PHONE(1), resolvedParams: [], documentCode: CODE }]);
    expect([a.cap.telechargements, a.cap.depots]).toEqual([[], []]);
    const corps = { idempotencyKey: 'j-recopie', ...TPL, recipients: [{ contactId: C1 }] };
    expect(await jugerCible(a.sends, 't1', corps, { documentHorsCorps: true })).toMatchObject({ ok: true });
    expect(await jugerCible(a.sends, 't1', corps)).toMatchObject({ ok: false, reponse: { statut: 422, corps: { code: 'unsendable_target' } } });
    await a.server.close();
    // Sans en-tête Document, il n'a nulle part où aller : refusé, rien n'est créé.
    const sansEntete = app();
    expect(await lancerEnvoiPublic(sansEntete.sends, 't1', { ...TPL, recipients: [{ contactId: C1 }] }, 'i-recopie-2', async () => true, { documentRecopie: CODE }))
      .toMatchObject({ statut: 422, corps: { code: 'unsendable_target' } });
    expect(await jugerCible(sansEntete.sends, 't1', corps, { documentHorsCorps: true })).toMatchObject({ ok: false, reponse: { statut: 422 } });
    expect(sansEntete.cap.sends).toEqual([]);
    await sansEntete.server.close();
  });

  it('🔴 `documentRecopie` refusé (400) sur un scénario, avec deux destinataires, ou avec un document dans le corps ; avant le compteur et la clé', async () => {
    const cas: object[] = [
      { ...SCN('scn_template'), recipients: [{ contactId: C1 }] },
      { ...TPL, recipients: [{ contactId: C1 }, { contactId: C2 }] },
      { ...TPL, recipients: [{ contactId: C1, document: DOC }] },
    ];
    for (const corps of cas) {
      const a = app({}, MARQUE);
      let comptes = 0;
      const r = await lancerEnvoiPublic(a.sends, 't1', corps, 'i-recopie-forme', async () => { comptes += 1; return true; }, { documentRecopie: CODE });
      expect(r, JSON.stringify(corps)).toMatchObject({ statut: 400, corps: { code: 'invalid_body', error: expect.stringContaining('recopié à la préparation') } });
      expect(await jugerCible(a.sends, 't1', { idempotencyKey: 'j', ...corps }, { documentHorsCorps: true })).toMatchObject({ ok: false, reponse: { statut: 400 } });
      expect([comptes, ...etat(a)]).toEqual([0, 0, 0, 0, 0]);
      await a.server.close();
    }
  });

  /**
   * 🔴 LE CAS DE JULIEN, DE BOUT EN BOUT (2026-12-22) : une transaction change d'étape, le premier bloc de l'automation porte
   * un template MARKETING et un PDF choisi. Le vrai circuit sur le vrai cœur : la veille, chaque moitié était testée seule,
   * et le message ne partait pas (Marketing refusé) puis serait parti avec le PDF du template (choix du bloc ignoré).
   */
  describe('une automation HubSpot : template Marketing et PDF choisi dans le bloc', () => {
    const PDF = 'https://fichiers.exemple.fr/m/abc123.pdf';
    const servir = (a: ReturnType<typeof app>, documentUrl: string | undefined) => {
      const graph = { nodes: [{ id: 'depart', type: 'template', position: { x: 0, y: 0 }, data: { verrouille: true, templateName: 'proposition', language: 'fr', ...(documentUrl ? { documentUrl } : {}) } }], edges: [] };
      const deps: DepsCircuitHubspot = {
        envoyer: (t, corps, compter, options) => lancerEnvoiPublic(a.sends, t, corps, undefined, compter, options),
        filiere: async () => 'api',
        lectures: { workflows: { getById: async () => ({ id: 'wf-h', rayon: 'hubspot', graph }) as never }, indices: { get: async () => [] } },
        offres: { offreDe: async () => ({ offre: 'entreprise', droits: DROITS.entreprise, retourEnBaseLe: null, agence: null }) },
        tirs: { firedSince: async () => 0, markFired: async () => true, clearFired: async () => {} }, plafondParHeure: 0,
      };
      return servirLigneHubspot(deps, 't1', {
        ligne: { id: 'l1', famille: 'etape', config: { pipelineId: 'default', stageId: 's', stageLabel: 'RDV 2' }, actif: true, workflowId: 'wf-h', nom: 'RDV 2' },
        telephone: PHONE(1), waId: PHONE(1).slice(1), origine: 'hubspot:etape:l1:42:s:2026-12-22',
      });
    };
    const MARKETING: Partial<Monde> = { modele: { statut: 'approuve', categorie: 'marketing', variables: 0 }, entete: { parDestinataire: false } };
    const inconnu = () => new Map([[C1, { ...fiche(C1, 1), optInStatus: 'unknown' as const }]]);

    it('🔴 part à un contact sans accord connu, avec le PDF du bloc, sans rien télécharger', async () => {
      const a = app({}, { ...MARKETING, fiches: inconnu() });
      expect(await servir(a, PDF)).toBe('envoye');
      expect(a.cap.sends[0]!.recipients).toMatchObject([{ toE164: PHONE(1), documentCode: PDF }]);
      expect(a.cap.telechargements).toEqual([]);
      await a.server.close();
    });

    it('🔴 un STOP reste infranchissable', async () => {
      const a = app({}, { ...MARKETING, fiches: new Map([[C1, { ...fiche(C1, 1), optInStatus: 'opted_out' as const }]]) });
      expect(await servir(a, PDF)).toBe('desabonne');
      expect(a.cap.sends).toEqual([]);
      await a.server.close();
    });

    it('sans PDF choisi, ou sur un template sans en-tête Document : le fichier du template, comme avant ; un template marqué reste refusé', async () => {
      const sans = app({}, { ...MARKETING, fiches: inconnu() });
      expect(await servir(sans, undefined)).toBe('envoye');
      expect(sans.cap.sends[0]!.recipients[0]).not.toHaveProperty('documentCode');
      const autre = app({}, { ...MARKETING, entete: null, fiches: inconnu() });
      expect(await servir(autre, PDF)).toBe('envoye');
      expect(autre.cap.sends[0]!.recipients[0]).not.toHaveProperty('documentCode');
      const marque = app({}, { ...MARKETING, entete: { parDestinataire: true }, fiches: inconnu() });
      expect(await servir(marque, PDF)).toBe('modele_refuse');
      expect(marque.cap.sends).toEqual([]);
      for (const x of [sans, autre, marque]) await x.server.close();
    });
  });

  it('les autres adaptateurs du cycle (Shopify, workflow HubSpot) butent sur la même garde : un modèle marqué n’y part pas', async () => {
    const a = app({}, MARQUE);
    const r = await lancerEnvoiPublic(a.sends, 't1', { ...TPL, recipients: [{ phone: PHONE(1) }] }, 'i-adaptateur', async () => true, { sansCampagneVide: true, serviceSeulement: true });
    expect(r).toMatchObject({ statut: 422, corps: { code: 'unsendable_target' } });
    expect(etat(a)).toEqual([0, 0, 0, 0]);
    await a.server.close();
  });
});
