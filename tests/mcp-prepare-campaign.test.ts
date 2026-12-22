import { describe, it, expect } from 'vitest';
import { monter as monterOui } from './mise-en-ligne-fixtures';
import type { DepsEnvoisAuOui } from '../src/mise-en-ligne/envois';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { RefusOutil } from '../src/mcp/saisie';
import { DROITS } from '../src/offres/offres';
import { empreinteEtat, type EtatConfirme } from '../src/campaign/confirmation';
import type { LectureModele } from '../src/api/modele-envoi';
import type { BulkTarget, ContactFilters } from '../src/crm/contact-store.pg';
import type { CreateCampaignInput } from '../src/campaign/store.pg';
import type { BuildContact, BuiltRecipient } from '../src/campaign/build';
import { REPONDEURS_ETAGE } from '../src/campaign/etages';
import { SOCLE_FIELDS } from '../web/lib/partage/champs';
import { DEBIT_MAX_CAMPAGNE, DEBIT_MIN_CAMPAGNE, DEBIT_PAR_DEFAUT_CAMPAGNE } from '../src/mcp/outils-campagnes';
import { lireVue } from '../src/mise-en-ligne/mise-en-ligne';
import { DEBIT_DEFAUT, DEBIT_MAX, DEBIT_MIN } from '../web/lib/campagne-chaine';
import { DEVENIRS } from '../src/campaign/etages';
import { ASSIGNATIONS } from '../src/http/preparation-campagne';
import { REFUS_HEURES_SANS_OUVERTURE } from '../src/campaign/pause';
import type { BusinessHours } from '../src/workflow/conditions';
import { sansDisposition, type WorkflowGraph, type WorkflowNode } from '../src/workflow/graph';
import { preparerCampagne, type PreparationCampagneDeps } from '../src/http/preparation-campagne';
import { STATUT_REFUS_OFFRE } from '../src/offres/refus';
import { APPEL_DECLARE, BOITE_EMAIL, MODELE_EMAIL } from './mise-en-ligne-fixtures';
import type { ParamHint } from '../src/crm/template-hints.pg';
import type { TemplateSummary } from '../src/meta/templates';

/**
 * `prepare_campaign` (plan « Campagnes depuis Claude », tâche 7) : la campagne complète NON lancée, par le chemin de la
 * console (`preparerCampagne` puis `createCampaignWithRecipients`), le modèle lu chez Meta comme `POST /v1/sends`, et un
 * récapitulatif avec son code. 🔴 Rien ne part ici ; la cible n'est jamais vide ; un brouillon d'ailleurs, ou de la
 * console, ou déjà lancé, n'est jamais remplacé.
 */
const T = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const AUTRE = 'ffffffff-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const C1 = '11111111-1111-4111-8111-111111111111';
const C2 = '22222222-2222-4222-8222-222222222222';
const ANCIEN = '44444444-4444-4444-8444-444444444444';
const NEUF = '55555555-5555-4555-8555-555555555555';
const C3 = '33333333-3333-4333-8333-333333333333';
const PERSONNE = { userId: 'u1', autorisationId: 'aut-1' };
const outil = OUTILS.find((o) => o.nom === 'prepare_campaign')!;
/**
 * Les membres (B10, livraison 9b), comme `list_members` les lit : un actif, un désactivé, une invitation en attente dans
 * l'espace du jeton, et un membre actif d'un AUTRE espace.
 */
const JULIEN = '99999999-9999-4999-8999-999999999991';
const PARTI = '99999999-9999-4999-8999-999999999992';
const INVITE = '99999999-9999-4999-8999-999999999993';
const AILLEURS = '99999999-9999-4999-8999-999999999994';
/** Un membre dont l'identifiant porte des lettres, que `estUuid` accepte aussi en majuscules (relecture de la 9b). */
const LUCAS = 'abcdef12-3456-4789-8abc-def012345678';
const membre = (id: string, name: string, o: { disabled?: boolean; pending?: boolean } = {}) => ({
  id, name, email: `${name.toLowerCase()}@exemple.test`, role: 'admin', disabled: o.disabled ?? false, pending: o.pending ?? false, agence: false, last_login_at: null,
});
const MEMBRES: Record<string, ReturnType<typeof membre>[]> = {
  [T]: [membre(JULIEN, 'Julien'), membre(PARTI, 'Paul', { disabled: true }), membre(INVITE, 'Inès', { pending: true }), membre(LUCAS, 'Lucas')],
  [AUTRE]: [membre(AILLEURS, 'Agathe')],
};
/** Des heures d'ouverture : du lundi au vendredi, de 9 h à 18 h (le défaut du serveur), ou aucune. */
const OUVERT = { closed: false, open: '09:00', close: '18:00' };
const FERME = { closed: true, open: '', close: '' };
const HEURES_DU_SERVEUR: BusinessHours = { '0': FERME, '1': OUVERT, '2': OUVERT, '3': OUVERT, '4': OUVERT, '5': OUVERT, '6': FERME };
const JAMAIS_OUVERT: BusinessHours = Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map((j) => [j, FERME])) as BusinessHours;

/**
 * Les scénarios du Builder (B10, livraison 9c) : un qui ouvre par un modèle approuvé, ceux que la règle de la route refuse
 * (`refusDOuverture`), un qui ouvre en RCS, un jamais publié, un qui choisit ses champs dans son bloc d'ouverture, et un
 * d'un AUTRE espace. Lus par l'identifiant ou le code, dans l'espace du jeton, comme `lireParApi`.
 */
const noeud = (id: string, type: WorkflowNode['type'], data: Record<string, unknown>): WorkflowNode => ({ id, type, position: { x: 40, y: 80 }, data });
const fleche = (source: string, target: string, sourceHandle?: string) => ({ id: `${source}>${target}>${sourceHandle ?? ''}`, source, target, ...(sourceHandle ? { sourceHandle } : {}) });
const OUVRANT = (nom: string, o: Record<string, unknown> = {}): WorkflowNode =>
  noeud('t1', 'template', { templateName: nom, language: 'fr', templateButtons: [{ type: 'QUICK_REPLY', text: 'Oui' }], ...o });
const SC = {
  relance: 'c0c0c0c0-0000-4000-8000-000000000001', session: 'c0c0c0c0-0000-4000-8000-000000000002', attente: 'c0c0c0c0-0000-4000-8000-000000000003',
  saut: 'c0c0c0c0-0000-4000-8000-000000000004', ambigu: 'c0c0c0c0-0000-4000-8000-000000000005', sansNom: 'c0c0c0c0-0000-4000-8000-000000000006',
  rcs: 'c0c0c0c0-0000-4000-8000-000000000007', vide: 'c0c0c0c0-0000-4000-8000-000000000008', champs: 'c0c0c0c0-0000-4000-8000-000000000009',
  ailleurs: 'c0c0c0c0-0000-4000-8000-00000000000a', ville: 'c0c0c0c0-0000-4000-8000-00000000000b',
} as const;
interface LigneScenario { id: string; tenantId: string; code: string; name: string; graph: WorkflowGraph }
const RELANCE: WorkflowGraph = {
  nodes: [
    OUVRANT('relance_panier'), noeud('m1', 'quick_message', { body: 'Merci, à bientôt !' }), noeud('t2', 'template', { templateName: 'suivi_commande', language: 'fr' }),
    noeud('h1', 'http', { requestId: APPEL_DECLARE }),
    noeud('e1', 'email', { emailAccountId: BOITE_EMAIL, templateId: MODELE_EMAIL, to: { kind: 'field', field: 'email' } }), noeud('i1', 'inbox', {}),
  ],
  edges: [fleche('t1', 'm1', 'btn:0'), fleche('m1', 't2'), fleche('t2', 'h1'), fleche('h1', 'e1'), fleche('e1', 'i1')],
};
const SCENARIOS: LigneScenario[] = [
  { id: SC.relance, tenantId: T, code: 'scn_t_relance', name: 'Relance panier', graph: RELANCE },
  { id: SC.session, tenantId: T, code: 'scn_t_session', name: 'Bonjour', graph: { nodes: [noeud('m1', 'quick_message', { body: 'Bonjour' }), OUVRANT('x')], edges: [fleche('m1', 't1')] } },
  { id: SC.attente, tenantId: T, code: 'scn_t_attente', name: 'Plus tard', graph: { nodes: [noeud('w', 'wait', { delay: 2, unit: 'hours' }), OUVRANT('x')], edges: [fleche('w', 't1')] } },
  { id: SC.saut, tenantId: T, code: 'scn_t_saut', name: 'Saut', graph: { nodes: [noeud('a', 'aller_a', { cible: 'nod_t_ailleurs_01' })], edges: [] } },
  {
    id: SC.ambigu, tenantId: T, code: 'scn_t_ambigu', name: 'Deux portes',
    graph: {
      nodes: [noeud('c', 'condition', { match: 'all', clauses: [] }), noeud('ta', 'template', { templateName: 'a', language: 'fr' }), noeud('tb', 'template', { templateName: 'b', language: 'fr' })],
      edges: [fleche('c', 'ta', 'true'), fleche('c', 'tb', 'false')],
    },
  },
  { id: SC.sansNom, tenantId: T, code: 'scn_t_sansnom', name: 'À finir', graph: { nodes: [noeud('t1', 'template', { templateName: '', language: 'fr' })], edges: [] } },
  { id: SC.rcs, tenantId: T, code: 'scn_t_rcs', name: 'RCS', graph: { nodes: [noeud('r', 'rcs_message', { text: 'Bonjour en RCS' })], edges: [] } },
  { id: SC.vide, tenantId: T, code: 'scn_t_vide', name: 'Brouillon seul', graph: { nodes: [], edges: [] } },
  { id: SC.champs, tenantId: T, code: 'scn_t_champs', name: 'Bienvenue', graph: { nodes: [OUVRANT('bienvenue', { variables: [{ position: 1, source: { type: 'attribute', key: 'name' } }] })], edges: [] } },
  { id: SC.ailleurs, tenantId: AUTRE, code: 'scn_a_relance', name: 'Relance ailleurs', graph: RELANCE },
  // Un champ de l'espace choisi dans le bloc d'ouverture (relecture de la 9c).
  {
    id: SC.ville, tenantId: T, code: 'scn_t_ville', name: 'Par ville',
    graph: { nodes: [OUVRANT('par_ville', { variables: [{ position: 1, source: { type: 'field', key: 'ville' } }] })], edges: [] },
  },
];

const contact = (id: string, opt: 'opted_in' | 'unknown', nom: string): BuildContact =>
  ({ id, phone_e164: `+3360000${id.slice(-4)}`, profile_name: nom, optInStatus: opt, fields: {} } as unknown as BuildContact);

function deps(o: {
  modele?: LectureModele;
  ancien?: { tenant: string; confirme: boolean; status: string };
  numeros?: string[];
  /** Les numéros de l'espace tels que la console les liste (constat 3 de la relecture). */
  numerosListe?: Array<{ id: string; displayPhoneNumber: string | null; verifiedName: string | null }>;
  modeles?: { max: number; reste: number; demandes: number } | null;
  /** Un contact de la cible que la création écarte (bloqué ou supprimé) : il doit apparaître dans « other ». */
  avecBloque?: boolean;
  /** Le Crédit WhatsApp au lancement (tâche 6) : absent = hors de la ligne. */
  credit?: { montantMicroEur: number; soldeMicroEur: number; manqueMicroEur: number } | null;
  /** Les champs de l'espace (B0d) : une variable qui vise un champ absent est refusée. */
  champs?: string[];
  /** Les heures d'ouverture de l'espace (B10, livraison 9b) : par défaut, celles du serveur. */
  horaires?: BusinessHours;
  /** Les sources de chaque modèle de l'espace (la position 0 : « un document par destinataire », lot C du 2026-12-18). */
  indices?: Record<string, ParamHint[]>;
  /** La liste des modèles en cache (`list_templates`) : l'en-tête de chacun. */
  liste?: TemplateSummary[];
} = {}) {
  const trace: string[] = [];
  const crees: CreateCampaignInput[] = [];
  const supprimes: string[] = [];
  const poses: Array<{ campaignId: string; etat: string }> = [];
  const etats = new Map<string, EtatConfirme>();
  /** Les espaces dont les membres et les heures ont été lus (B10, livraison 9b). */
  const lus: string[] = [];
  const repo = {
    phoneNumberBelongsToTenant: async (pn: string, t: string) => t === T && (o.numeros ?? (o.numerosListe ?? []).map((n) => n.id).concat(['pn-1'])).includes(pn),
    listPhoneNumbers: async () => o.numerosListe ?? [{ id: 'pn-1', displayPhoneNumber: '+33 5 25 68 02 47', verifiedName: 'Démo' }],
    getTenantPhoneNumberId: async () => (o.numeros ?? ['pn-1'])[0] ?? null,
    listContactsForBuild: async () => { throw new Error('jamais « tous les contacts »'); },
    listContactsForBuildByIds: async (_t: string, ids: string[]) =>
      [contact(C1, 'opted_in', 'Léa'), contact(C2, 'unknown', 'Hugo')].filter((c) => ids.includes(c.id)),
    createWithRecipients: async (input: CreateCampaignInput, recipients: BuiltRecipient[]) => {
      trace.push('creation'); crees.push(input);
      etats.set(NEUF, {
        templateName: input.templateName, templateLanguage: input.templateLanguage, category: input.category,
        prevueLe: input.prevueLe ? input.prevueLe.toISOString() : null, paramMapping: input.paramMapping, recipientCount: recipients.length, status: 'draft',
        // Comme la base (`etatPourConfirmation`) : le débit tel que posé, et le réessai de la campagne quand sa création l'a
        // exprimé, sinon l'ancien réglage de l'espace, ici éteint.
        ratePerMinute: input.ratePerMinute ?? null, reessayer: input.reessayer ?? false,
        // Les colonnes que `insertCampaignRow` écrit (B10, livraison 9b), et l'adresse et le nom de la personne quand elle est
        // un membre actif de l'espace (relecture de la 9b).
        heuresOuvrees: input.businessHoursOnly === true, rattrapageHorsHoraires: input.rattrapageHorsHoraires ?? false,
        devenir: input.devenir ?? null, assignation: input.assignation ?? null,
        assignationUserId: input.assignation === 'personne' ? input.assignationUserId ?? null : null,
        ...(() => {
          const m = (MEMBRES[input.tenantId] ?? []).find((x) => input.assignation === 'personne' && x.id === input.assignationUserId && !x.disabled);
          return { assignationEmail: m?.email ?? null, assignationNom: m?.name ?? null };
        })(),
        repondeur: input.devenir === 'mba' ? input.repondeur ?? null : null,
        repondeurAgentId: input.devenir === 'mba' && input.repondeur === 'agent' ? input.repondeurAgentId ?? null : null,
        repondeurAgentNom: null,
        // Le scénario d'une campagne de scénario (B10, livraison 9c), comme la base le relit : la ligne de l'espace, son graphe
        // publié sans disposition, sa dernière version.
        workflowId: input.workflowId ?? null,
        scenario: (() => {
          const s = input.workflowId === undefined ? undefined : SCENARIOS.find((x) => x.id === input.workflowId && x.tenantId === input.tenantId);
          return s === undefined ? null : { nom: s.name, version: 3, publieeLe: '2026-12-01T09:00:00.000Z', graphe: sansDisposition(s.graph) };
        })(),
        // L'ouverture que la préparation a figée (B10, livraison 9d), comme `insertCampaignRow` l'écrit : un scénario seulement.
        ouverture: input.workflowId !== undefined ? input.ouvertureFigee ?? null : null, scenarioSupprime: false,
      });
      return { campaignId: NEUF, recipientCount: recipients.length };
    },
    deleteDraftCampaign: async (id: string, t: string) => {
      trace.push('suppression'); supprimes.push(id);
      return o.ancien !== undefined && t === o.ancien.tenant && o.ancien.status === 'draft';
    },
    etatPourConfirmation: async (t: string, id: string) => {
      if (id === ANCIEN && o.ancien && t === o.ancien.tenant) return { ...etats.get(NEUF)!, status: o.ancien.status } as EtatConfirme;
      return t === T ? etats.get(id) ?? null : null;
    },
    apercuDestinataires: async () => ['Léa'],
    desabonnesParmiLesDestinataires: async () => 0,
  };
  /** Les sources de modèle lues (lot C du 2026-12-18), par espace, nom et langue. */
  const indicesLus: string[] = [];
  const d = {
    // La marque « un document par destinataire » (lot C du 2026-12-18) : les sources du modèle, scopées à l'espace, et la
    // liste en cache de list_templates, qui dit son en-tête.
    modeles: {
      modeles: {
        indices: {
          get: async (t: string, name: string, language: string) => {
            indicesLus.push(`${t}/${name}/${language}`);
            return (t === T ? o.indices?.[name] : undefined) ?? [];
          },
        },
      },
      lister: async () => o.liste ?? [],
    },
    offres: { offreDe: async () => ({ droits: { fonctions: DROITS.pro.fonctions } }) },
    couteux: { consommer: async () => { trace.push('plafond'); return { accepte: true, attenteMs: 0 }; } },
    inbox: { contactIdsDesConversations: async () => [] },
    champs: { list: async () => (o.champs ?? []).map((key) => ({ key, label: key, type: 'text' })) },
    // La lecture de list_members et celle des heures d'ouverture, scopées à l'espace (B10, livraison 9b).
    listerMembres: async (t: string) => { lus.push(`membres ${t}`); return MEMBRES[t] ?? []; },
    agentIa: {
      reglages: { get: async (t: string) => { lus.push(`heures ${t}`); return { agentTransfertMode: null, timezone: 'Europe/Paris', businessHours: o.horaires ?? HEURES_DU_SERVEUR }; } },
    },
    contacts: { contactIdsForTarget: async (_t: string, cible: BulkTarget) => ('ids' in cible ? cible.ids : []) },
    // Les scénarios du Builder, par l'identifiant ou le code, dans l'espace demandé (`PgWorkflowStore.lireParApi`, B10, 9c).
    scenariosApi: {
      scenarios: {
        lireParApi: async (t: string, ref: string) => {
          lus.push(`scenario ${t}`);
          const s = SCENARIOS.find((x) => x.tenantId === t && (x.id === ref || x.code === ref));
          return s ? { ...s, rayon: 'general', origine: 'api', draftGraph: null, createdAt: '', updatedAt: '' } : null;
        },
      },
    },
    campagnes: {
      route: {
        repo,
        contacts: { contactIdsForTarget: async (_t: string, cible: BulkTarget) => ('ids' in cible ? cible.ids : (cible.filters as ContactFilters).tags?.includes('retard') ? [C1, C2, ...(o.avecBloque ? [C3] : [])] : []) },
        modelesDuLancement: async () => o.modeles ?? null,
        creditDuLancement: async () => o.credit ?? null,
        identifiantsDeTousLesContacts: async () => { throw new Error('jamais « tous les contacts »'); },
        plafondDestinataires: 10_000,
        rcs: { belongsToTenant: async () => false },
        emailTemplateBelongsToTenant: async () => false,
        webhookUsableByTenant: async () => false,
        // Le graphe PUBLIÉ du scénario, scopé à l'espace, comme la route le lit (`getById(...).graph`).
        getWorkflowGraph: async (id: string, t: string) => SCENARIOS.find((s) => s.id === id && s.tenantId === t)?.graph ?? null,
        offres: { offreDe: async () => ({ droits: { fonctions: DROITS.pro.fonctions } }) },
      },
      modeles: {
        lireModele: async (): Promise<LectureModele> => o.modele ?? { statut: 'approuve', categorie: 'utility', variables: 1 },
        repo,
      },
      confirmations: {
        existe: async (t: string, id: string) => id === ANCIEN && o.ancien !== undefined && t === o.ancien.tenant && o.ancien.confirme,
        poser: async (_t: string, campaignId: string, etat: string) => { trace.push('code'); poses.push({ campaignId, etat }); return { code: 'K7M2QP', expireLe: new Date('2027-10-30T08:30:00Z') }; },
      },
    },
  } as unknown as DepsMcp;
  // Le oui (B8) : le MÊME câblage de la route des campagnes, que le clic d'un admin relira ; les heures de l'espace, que la
  // page relit pour un brouillon aux heures ouvrées (relecture de la 9b).
  const oui = monterOui({
    envois: {
      campagnes: (d as unknown as { campagnes: { route: unknown } }).campagnes.route,
      horaires: { horairesEffectifs: async () => ({ timezone: 'Europe/Paris', businessHours: o.horaires ?? HEURES_DU_SERVEUR }) },
      suppression: {},
    } as unknown as DepsEnvoisAuOui,
  });
  (d as unknown as { misesEnLigne: unknown }).misesEnLigne = oui.deps;
  return { d, trace, crees, supprimes, poses, etats, oui, lus, indicesLus };
}

const VARIABLES = [{ position: 1, source: { type: 'attribute', key: 'name' } }];
const BASE = { tags: ['retard'], template_name: 'retard_livraison', template_language: 'fr', variables: VARIABLES };

describe('prepare_campaign', () => {
  it('🔴 une écriture de l’offre console, au nom d’une personne, qui n’envoie rien', () => {
    expect(outil.fonction).toBe('console');
    expect(outil.exigePersonne).toBe(true);
    expect(outil.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false });
  });

  it('crée le brouillon par le chemin de la console et rend le récapitulatif avec le bouton de son oui', async () => {
    const { d, crees, poses, etats, trace } = deps();
    const r = (await outil.executer(d, T, BASE, PERSONNE)) as Record<string, unknown>;
    expect(crees[0]).toMatchObject({ tenantId: T, phoneNumberId: 'pn-1', templateName: 'retard_livraison', templateLanguage: 'fr', category: 'utility', contactIds: [C1, C2], prevueLe: null });
    expect(r).toMatchObject({
      campaign_id: NEUF, template: 'retard_livraison (fr)', category: 'utility', scheduled_for: null,
      targeted: 2, will_send: 2, excluded: { not_opted_in: 0, missing_variable: 0, unsubscribed: 0 }, sample: ['Léa'],
      billable_messages_up_to: 2, go_live: { go_live_id: expect.any(String), bouton: expect.stringMatching(/^Envoyer à \d+ contacts?$/) },
    });
    expect(r).not.toHaveProperty('confirmation_code');
    // Le code est lié à l'état RELU en base après la création.
    expect(poses).toEqual([{ campaignId: NEUF, etat: empreinteEtat(etats.get(NEUF)!) }]);
    expect(trace).toEqual(['plafond', 'creation', 'code']);
  });

  it('🔴 la catégorie vient du modèle chez Meta : un MARKETING n’atteint que les contacts qui ont consenti', async () => {
    const { d, crees } = deps({ modele: { statut: 'approuve', categorie: 'marketing', variables: 1 } });
    const r = (await outil.executer(d, T, BASE, PERSONNE)) as { will_send: number; excluded: { not_opted_in: number } };
    expect(crees[0]!.category).toBe('marketing');
    expect(r.will_send).toBe(1);
    expect(r.excluded.not_opted_in).toBe(1);
  });

  it('un modèle absent, non approuvé, ou dont les variables ne collent pas : refusé, rien n’est créé', async () => {
    for (const modele of [{ statut: 'absent' }, { statut: 'non_envoyable', raison: 'en-tête sans média' }, { statut: 'approuve', categorie: 'utility', variables: 2 }] as LectureModele[]) {
      const { d, crees } = deps({ modele });
      await expect(outil.executer(d, T, BASE, PERSONNE), modele.statut).rejects.toThrow(RefusOutil);
      expect(crees).toHaveLength(0);
    }
  });

  it('🔴 une variable qui vise un champ absent de l’espace : refusée (not_found), avant le plafond, rien n’est créé (B0d)', async () => {
    const { d, crees, trace } = deps({ champs: ['ville'] });
    const faute = { ...BASE, variables: [{ position: 1, source: { type: 'field', key: 'vile' } }] };
    await expect(outil.executer(d, T, faute, PERSONNE)).rejects.toThrow(expect.objectContaining({ code: 'not_found', message: expect.stringContaining('vile') }));
    expect([crees, trace]).toEqual([[], []]);
    // Un champ de l'espace, ou un champ de base (prénom) qui n'a encore jamais servi : le contrôle passe, la préparation
    // va jusqu'au plafond (ici, les contacts du montage n'ont pas la valeur : la garde « sans la valeur d'une variable »
    // les écarte ensuite, c'est elle qui empêche déjà d'envoyer une variable vide).
    for (const key of ['ville', SOCLE_FIELDS[0]!.key]) {
      const ok = deps({ champs: ['ville'] });
      await outil.executer(ok.d, T, { ...BASE, variables: [{ position: 1, source: { type: 'field', key } }] }, PERSONNE).catch(() => undefined);
      expect(ok.trace, key).toContain('plafond');
    }
  });

  it('🔴 la date : avec son fuseau, dans le futur, rendue en heure de Paris, passage à l’heure d’hiver compris', async () => {
    const { d, crees } = deps();
    const r = (await outil.executer(d, T, { ...BASE, scheduled_for: '2027-10-31T10:00:00+01:00' }, PERSONNE)) as { scheduled_for: { iso: string; paris: string } };
    expect(crees[0]!.prevueLe).toEqual(new Date('2027-10-31T09:00:00.000Z'));
    expect(r.scheduled_for).toEqual({ iso: '2027-10-31T09:00:00.000Z', paris: 'dimanche 31 octobre 2027 à 10 h' });
    const ete = (await outil.executer(deps().d, T, { ...BASE, scheduled_for: '2027-10-30T10:30:00+02:00' }, PERSONNE)) as { scheduled_for: { paris: string } };
    expect(ete.scheduled_for.paris).toBe('samedi 30 octobre 2027 à 10 h 30');
    for (const quand of ['2027-10-31T10:00:00', '2020-01-01T10:00:00Z']) {
      const v = deps();
      await expect(outil.executer(v.d, T, { ...BASE, scheduled_for: quand }, PERSONNE), quand).rejects.toThrow(RefusOutil);
      expect(v.crees).toHaveLength(0);
    }
  });

  it('🔴 une cible qui ne désigne personne, ou sans critère : refusé, jamais « tous les contacts »', async () => {
    for (const cible of [{ tags: ['inconnue'] }, {}]) {
      const { d, crees } = deps();
      await expect(outil.executer(d, T, { ...BASE, tags: undefined, ...cible }, PERSONNE)).rejects.toThrow(RefusOutil);
      expect(crees).toHaveLength(0);
    }
  });

  it('re-préparer remplace le brouillon de l’assistant : le nouveau d’abord, l’ancien ensuite', async () => {
    const { d, trace, supprimes } = deps({ ancien: { tenant: T, confirme: true, status: 'draft' } });
    const r = (await outil.executer(d, T, { ...BASE, replaces: ANCIEN }, PERSONNE)) as { replaced: { campaign_id: string; deleted: boolean } };
    expect(supprimes).toEqual([ANCIEN]);
    expect(trace).toEqual(['plafond', 'creation', 'suppression', 'code']);
    expect(r.replaced).toEqual({ campaign_id: ANCIEN, deleted: true });
  });

  it('🔴 jamais remplacé : le brouillon d’un autre espace, celui de la console, ou une campagne déjà lancée', async () => {
    for (const ancien of [{ tenant: AUTRE, confirme: true, status: 'draft' }, { tenant: T, confirme: false, status: 'draft' }, { tenant: T, confirme: true, status: 'running' }]) {
      const { d, crees, supprimes } = deps({ ancien });
      await expect(outil.executer(d, T, { ...BASE, replaces: ANCIEN }, PERSONNE), JSON.stringify(ancien)).rejects.toThrow(RefusOutil);
      expect(crees).toHaveLength(0);
      expect(supprimes).toHaveLength(0);
    }
  });

  it('sans personne : refusé, rien n’est lu ni créé', async () => {
    const { d, trace } = deps();
    await expect(outil.executer(d, T, BASE, null)).rejects.toThrow(RefusOutil);
    expect(trace).toEqual([]);
  });

  it('🔴 un espace à plusieurs numéros sans phone_number_id : refusé avec la liste, rien n’est créé (constat 3)', async () => {
    const numerosListe = [
      { id: 'pn-a', displayPhoneNumber: '+33 5 25 68 02 47', verifiedName: 'Démo' },
      { id: 'pn-b', displayPhoneNumber: '+33 5 25 68 02 50', verifiedName: 'Sandbox' },
    ];
    const v = deps({ numerosListe });
    await expect(outil.executer(v.d, T, BASE, PERSONNE)).rejects.toThrow(/pn-a.*pn-b/);
    expect(v.crees).toHaveLength(0);
    const ok = deps({ numerosListe });
    const r = (await outil.executer(ok.d, T, { ...BASE, phone_number_id: 'pn-b' }, PERSONNE)) as { phone_number: string };
    expect(ok.crees[0]!.phoneNumberId).toBe('pn-b');
    expect(r.phone_number).toBe('+33 5 25 68 02 50');
  });

  it('le récapitulatif boucle : les écartés sans motif sont comptés, la marge des modèles du mois est dite (constat 4)', async () => {
    const { d } = deps({ avecBloque: true, modeles: { max: 1000, reste: 900, demandes: 2 } });
    const r = (await outil.executer(d, T, BASE, PERSONNE)) as { targeted: number; will_send: number; excluded: { other: number }; monthly_templates: unknown };
    expect(r.targeted).toBe(3);
    expect(r.will_send).toBe(2);
    expect(r.excluded.other).toBe(1);
    expect(r.monthly_templates).toEqual({ limit: 1000, remaining: 900, needed: 2 });
  });

  it('🔴 sur la ligne du Crédit WhatsApp, le récapitulatif dit ce que la campagne coûterait, le solde et ce qui manque ; jamais ailleurs', async () => {
    const surLaLigne = (await outil.executer(deps({ credit: { montantMicroEur: 54_560, soldeMicroEur: 20_009, manqueMicroEur: 34_551 } }).d, T, BASE, PERSONNE)) as Record<string, unknown>;
    expect(surLaLigne.whatsapp_credit).toEqual({
      estimated_cost_eur_excl_tax: '0,06', balance_eur_excl_tax: '0,02', missing_eur_excl_tax: '0,04',
      warning: 'Solde de la ligne de crédit insuffisant pour cette campagne : il vous manque 0,04 € HT. Un administrateur peut recharger la ligne de crédit depuis Paramètres > Offre, puis relancer la campagne. Rien n’est parti.',
    });
    const couvert = (await outil.executer(deps({ credit: { montantMicroEur: 54_560, soldeMicroEur: 900_000, manqueMicroEur: 0 } }).d, T, BASE, PERSONNE)) as Record<string, unknown>;
    expect(couvert.whatsapp_credit).toEqual({ estimated_cost_eur_excl_tax: '0,06', balance_eur_excl_tax: '0,90' });
    const horsLigne = (await outil.executer(deps().d, T, BASE, PERSONNE)) as Record<string, unknown>;
    expect(horsLigne).not.toHaveProperty('whatsapp_credit');
  });

  it('🔴 un brouillon sans aucun destinataire : supprimé et refusé avec ses motifs, sans code (constat 6)', async () => {
    const { d, supprimes, poses } = deps({ modele: { statut: 'approuve', categorie: 'marketing', variables: 1 } });
    await expect(outil.executer(d, T, { ...BASE, tags: undefined, contact_ids: [C2] }, PERSONNE)).rejects.toThrow(/consentement/);
    expect(supprimes).toEqual([NEUF]);
    expect(poses).toHaveLength(0);
  });

  it('l’ancien brouillon qui n’a pas pu être supprimé : la réponse le dit (constat 5)', async () => {
    const { d } = deps({ ancien: { tenant: T, confirme: true, status: 'draft' } });
    // La suppression échoue : l'ancien a été lancé entre la vérification et la suppression.
    (d.campagnes.route.repo as unknown as { deleteDraftCampaign: () => Promise<boolean> }).deleteDraftCampaign = async () => false;
    const r = (await outil.executer(d, T, { ...BASE, replaces: ANCIEN }, PERSONNE)) as { replaced: { deleted: boolean }; warning?: string };
    expect(r.replaced.deleted).toBe(false);
    expect(r.warning).toMatch(/previous draft/i);
  });

  it('plusieurs numéros sans phone_number_id : refusé AVANT le plafond des opérations coûteuses (relecture, jaune 4)', async () => {
    const v = deps({ numerosListe: [
      { id: 'pn-a', displayPhoneNumber: '+33 5 25 68 02 47', verifiedName: 'Démo' },
      { id: 'pn-b', displayPhoneNumber: '+33 5 25 68 02 50', verifiedName: 'Sandbox' },
    ] });
    await expect(outil.executer(v.d, T, BASE, PERSONNE)).rejects.toThrow(/phone_number_id/);
    expect(v.trace).not.toContain('plafond');
  });

  it('🔴 tous les destinataires ont dit STOP : rien ne partirait, le brouillon neuf est supprimé et refusé (relecture, jaune 5)', async () => {
    const { d, supprimes, poses } = deps();
    (d.campagnes.route.repo as unknown as { desabonnesParmiLesDestinataires: () => Promise<number> }).desabonnesParmiLesDestinataires = async () => 2;
    await expect(outil.executer(d, T, BASE, PERSONNE)).rejects.toThrow(/STOP/);
    expect(supprimes).toEqual([NEUF]);
    expect(poses).toHaveLength(0);
  });

  it('🔴 replaces et aucun destinataire : seul le brouillon NEUF part, l’ancien reste (relecture, jaune 7)', async () => {
    const { d, supprimes } = deps({ ancien: { tenant: T, confirme: true, status: 'draft' }, modele: { statut: 'approuve', categorie: 'marketing', variables: 1 } });
    await expect(outil.executer(d, T, { ...BASE, tags: undefined, contact_ids: [C2], replaces: ANCIEN }, PERSONNE)).rejects.toThrow(RefusOutil);
    expect(supprimes).toEqual([NEUF]);
  });
});

/**
 * QUI RÉPOND AUX RÉPONSES (plan docs/superpowers/plans/2026-10-30-repondeur-par-etage.md, tâche 5) : le couple de la
 * console, `responder` et `responder_agent_id` : ce que l'écran sait dire, Claude doit pouvoir le dire. 🔴 Validé par la MÊME
 * fonction (`preparerCampagne`, donc `problemeDeRepondeur` et la lecture scopée de l'agent), jamais par une copie.
 */
describe('prepare_campaign : qui répond quand un contact répond', () => {
  const AGENT = '66666666-6666-4666-8666-666666666666';
  const AGENT_AILLEURS = '77777777-7777-4777-8777-777777777777';
  const BROUILLON = '88888888-8888-4888-8888-888888888888';
  /** Le magasin des agents, scopé comme `PgAgentStore.byId` : un agent d'un autre espace n'existe pas. */
  const avecAgents = (d: DepsMcp, lus: Array<[string, string]> = []): DepsMcp => {
    const fiches = [{ t: T, id: AGENT, status: 'active' }, { t: AUTRE, id: AGENT_AILLEURS, status: 'active' }, { t: T, id: BROUILLON, status: 'draft' }];
    (d as unknown as { campagnes: { route: { agents: unknown } } }).campagnes.route.agents = {
      byId: async (t: string, id: string) => { lus.push([t, id]); const f = fiches.find((x) => x.t === t && x.id === id); return f ? { id: f.id, status: f.status } : null; },
    };
    return d;
  };

  it('sans responder : ni devenir ni répondeur, le répondeur de l’espace comme avant ; le récapitulatif le dit', async () => {
    const { d, crees } = deps();
    const r = (await outil.executer(avecAgents(d), T, BASE, PERSONNE)) as Record<string, unknown>;
    expect(crees[0]).not.toHaveProperty('devenir');
    expect(crees[0]).not.toHaveProperty('repondeur');
    expect(r.responder).toBeNull();
  });

  it('🔴 responder « agent » : un agent ACTIF de l’espace, lu scopé ; la campagne le porte avec « le répondeur automatique prend la main »', async () => {
    const lus: Array<[string, string]> = [];
    const { d, crees } = deps();
    const r = (await outil.executer(avecAgents(d, lus), T, { ...BASE, responder: 'agent', responder_agent_id: AGENT }, PERSONNE)) as Record<string, unknown>;
    expect(crees[0]).toMatchObject({ devenir: 'mba', repondeur: 'agent', repondeurAgentId: AGENT });
    expect(lus).toEqual([[T, AGENT]]);
    expect(r).toMatchObject({ responder: 'agent', responder_agent_id: AGENT });
  });

  it('🔴 un agent d’un AUTRE espace, un brouillon, ou « agent » sans identifiant : refusé, rien n’est créé', async () => {
    for (const args of [
      { responder: 'agent', responder_agent_id: AGENT_AILLEURS },
      { responder: 'agent', responder_agent_id: BROUILLON },
      { responder: 'agent' },
      { responder: 'agent', responder_agent_id: 'pas-un-uuid' },
    ]) {
      const { d, crees } = deps();
      await expect(outil.executer(avecAgents(d), T, { ...BASE, ...args }, PERSONNE), JSON.stringify(args)).rejects.toThrow(RefusOutil);
      expect(crees, JSON.stringify(args)).toHaveLength(0);
    }
  });

  /** Une offre qui comprend l'agent de Meta (le Business) : la fixture de base est un Pro, qui ne le comprend pas. */
  const enBusiness = (d: DepsMcp): DepsMcp => {
    (d as unknown as { campagnes: { route: { offres: unknown } } }).campagnes.route.offres = { offreDe: async () => ({ droits: { fonctions: DROITS.business.fonctions } }) };
    return d;
  };

  it('responder « mba » : l’agent de Meta, sans lecture d’agent ; un identifiant sans « agent », ou une valeur inconnue : refusés', async () => {
    const lus: Array<[string, string]> = [];
    const { d, crees } = deps();
    const r = (await outil.executer(enBusiness(avecAgents(d, lus)), T, { ...BASE, responder: 'mba' }, PERSONNE)) as Record<string, unknown>;
    expect(crees[0]).toMatchObject({ devenir: 'mba', repondeur: 'mba' });
    expect(crees[0]).not.toHaveProperty('repondeurAgentId');
    expect(r.responder).toBe('mba');
    expect(lus).toEqual([]);
    for (const args of [{ responder: 'mba', responder_agent_id: AGENT }, { responder_agent_id: AGENT }, { responder: 'humain' }]) {
      const autre = deps();
      await expect(outil.executer(enBusiness(avecAgents(autre.d)), T, { ...BASE, ...args }, PERSONNE), JSON.stringify(args)).rejects.toThrow(RefusOutil);
      expect(autre.crees, JSON.stringify(args)).toHaveLength(0);
    }
  });

  it('🔴 responder « mba » quand l’offre ne comprend pas l’agent de Meta (Pro) : refusé avec le lien de l’offre, rien n’est créé', async () => {
    const { d, crees } = deps();
    await expect(outil.executer(avecAgents(d), T, { ...BASE, responder: 'mba' }, PERSONNE)).rejects.toThrow(/agent de Meta/);
    expect(crees).toHaveLength(0);
  });

  it('le schéma annonce le couple, en anglais, avec les valeurs que la validation accepte', () => {
    const p = outil.entree.properties;
    expect(p.responder?.enum).toEqual([...REPONDEURS_ETAGE, null]);
    expect(p.responder?.description).toMatch(/set_default_responder/);
    expect(p.responder?.description).toMatch(/ACTIVE AI agent/);
    expect(p.responder_agent_id?.format).toBe('uuid');
    // Le modèle, ou un scénario (B10, livraison 9c) : ni l'un ni l'autre n'est requis seul, l'outil refuse l'absence des deux.
    expect(outil.entree.required).toBeUndefined();
  });
});

/**
 * LE DÉBIT ET LE RÉESSAI DES ÉCHECS DE LA CONSOLE (B10, livraison 8d, décision de Julien du 2026-12-02). Une campagne de
 * Claude partait au débit par défaut du serveur (30 par minute) et ne réessayait jamais ses échecs (sans `reessayer`, elle
 * suivait l'ancien réglage de l'espace, éteint et sans écran), là où la console part à 60 et coche le réessai. 🔴 Elle
 * prend désormais ceux de la console par défaut, les passe à la préparation sous les noms de la route, et la page du oui
 * les dit.
 */
describe('prepare_campaign : le débit et le réessai des échecs de la console', () => {
  it('🔴 les défauts et les bornes sont ceux de la jauge de la console', () => {
    expect([DEBIT_MIN_CAMPAGNE, DEBIT_MAX_CAMPAGNE, DEBIT_PAR_DEFAUT_CAMPAGNE]).toEqual([DEBIT_MIN, DEBIT_MAX, DEBIT_DEFAUT]);
  });

  it('🔴 par défaut, 60 par minute et les échecs réessayés : la préparation les reçoit, le récapitulatif les dit', async () => {
    for (const args of [BASE, { ...BASE, rate_per_minute: null }]) {
      const { d, crees } = deps();
      const r = (await outil.executer(d, T, args, PERSONNE)) as Record<string, unknown>;
      expect(crees[0], JSON.stringify(args)).toMatchObject({ ratePerMinute: 60, reessayer: true });
      expect(r, JSON.stringify(args)).toMatchObject({ rate_per_minute: 60, retry_failures: true });
    }
  });

  it('un débit et un réessai donnés partent tels quels, aux deux bornes de la jauge', async () => {
    for (const [debit, reessai] of [[1, false], [80, true], [25, false]] as const) {
      const { d, crees } = deps();
      const r = (await outil.executer(d, T, { ...BASE, rate_per_minute: debit, retry_failures: reessai }, PERSONNE)) as Record<string, unknown>;
      expect(crees[0]).toMatchObject({ ratePerMinute: debit, reessayer: reessai });
      expect(r).toMatchObject({ rate_per_minute: debit, retry_failures: reessai });
    }
  });

  it('🔴 un débit hors de la jauge ou qui n’est pas un entier, un réessai qui n’est pas un booléen : refusés avant toute lecture, rien n’est créé', async () => {
    for (const args of [
      { rate_per_minute: 0 }, { rate_per_minute: 81 }, { rate_per_minute: 12.5 }, { rate_per_minute: '60' }, { rate_per_minute: true },
      { retry_failures: 'false' }, { retry_failures: null }, { retry_failures: 0 }, { retry_failures: 'true' },
    ]) {
      const { d, crees, trace } = deps();
      await expect(outil.executer(d, T, { ...BASE, ...args }, PERSONNE), JSON.stringify(args)).rejects.toMatchObject({ code: 'invalid_args' });
      expect([crees, trace], JSON.stringify(args)).toEqual([[], []]);
    }
  });

  it('le récapitulatif dit ce que la campagne porte, relu en base, pas ce que Claude a demandé', async () => {
    const { d, etats } = deps();
    const repo = d.campagnes.route.repo as unknown as { etatPourConfirmation: (t: string, id: string) => Promise<EtatConfirme | null> };
    const lire = repo.etatPourConfirmation;
    repo.etatPourConfirmation = async (t, id) => { const e = await lire(t, id); return e && { ...e, ratePerMinute: 42, reessayer: false }; };
    const r = (await outil.executer(d, T, BASE, PERSONNE)) as Record<string, unknown>;
    expect(etats.get(NEUF)).toMatchObject({ ratePerMinute: 60, reessayer: true });
    expect(r).toMatchObject({ rate_per_minute: 42, retry_failures: false });
  });

  it('🔴 la page du oui dit le débit et le réessai que la campagne porte', async () => {
    const page = async (args: Record<string, unknown>): Promise<string> => {
      const { d, oui } = deps();
      const r = (await outil.executer(d, T, { ...BASE, ...args }, PERSONNE)) as { go_live: { go_live_id: string } };
      const v = await lireVue(oui.deps, T, r.go_live.go_live_id);
      return v.ok ? v.valeur.recapitulatif.join('\n') : `refusée : ${v.erreur}`;
    };
    const parDefaut = await page({});
    expect(parDefaut).toContain('Elle part à 60 messages par minute au plus.');
    // Ce qui se fait (relecture de la 8d) : le numéro non délivrable, et la limite de Meta (131049) depuis la livraison 9e,
    // qui a réparé la fenêtre du matin et borné l'âge de l'échec (les nombres du balayage, `RELANCE_131049`).
    expect(parDefaut).toContain('Un envoi vers un numéro non délivrable est réessayé une fois ; s’il échoue encore, le numéro est marqué injoignable. '
      + 'Un envoi bloqué par une limite de Meta est remis en attente une fois, un matin entre 8 h et 12 h (heure de l’espace), au moins 24 '
      + 'heures et au plus 72 heures après son échec, puis repart au débit de la campagne.');
    const donne = await page({ rate_per_minute: 1, retry_failures: false });
    expect(donne).toContain('Elle part à 1 message par minute au plus.');
    expect(donne).toContain('Un envoi qui échoue n’est pas réessayé.');
    expect(donne).not.toMatch(/limite de Meta/);
  });

  it('le schéma annonce le débit, ses bornes et son défaut, et le réessai, en anglais', () => {
    const p = outil.entree.properties;
    expect(p.rate_per_minute).toMatchObject({ type: ['integer', 'null'], minimum: 1, maximum: 80 });
    expect(p.rate_per_minute?.description).toMatch(/Omitted or null: 60/);
    expect(p.retry_failures).toMatchObject({ type: 'boolean' });
    // La limite de Meta (131049) depuis la livraison 9e : la fenêtre (à l'heure de l'espace, celle de la remise en attente)
    // et les délais du balayage, le débit de la campagne et les heures d'ouverture, que le modèle redira.
    expect(p.retry_failures?.description).toMatch(/a send to an undeliverable number is tried once more, and the number is marked unreachable if it fails again; a send blocked by a Meta limit is queued again once, in the morning \(8:00 to 12:00 in the workspace's time zone\), at least 24 and at most 72 hours after it failed, then leaves at the campaign's rate\. With business_hours_only, both retries also wait for the workspace's opening hours\. Omitted: true/);
    expect(outil.description).toMatch(/60 messages per minute at most and retries the sends that fail/);
    // Le modèle, ou un scénario (B10, livraison 9c) : ni l'un ni l'autre n'est requis seul, l'outil refuse l'absence des deux.
    expect(outil.entree.required).toBeUndefined();
  });

  it('🔴 le rattrapage de ses échecs à toute heure, comme la console heures ouvrées décochées : la préparation le reçoit (relecture de la 8d)', async () => {
    const { d, crees } = deps();
    await outil.executer(d, T, BASE, PERSONNE);
    expect(crees[0]).toMatchObject({ rattrapageHorsHoraires: true });
    // La valeur que la console tire de « heures ouvrées » décochée, son défaut : sans business_hours_only (B10, livraison
    // 9b), une campagne de Claude ne s'y borne pas.
    expect(crees[0]).not.toHaveProperty('businessHoursOnly');
  });
});

/**
 * LES HEURES OUVRÉES, LES RÉPONSES À L'ÉQUIPE ET LEUR RÉPARTITION (B10, livraison 9b, décisions de Julien du 2026-12-02).
 * `prepare_campaign` les prend comme l'assistant de la console et les passe à la préparation sous les noms de la route :
 * le rattrapage dérivé des heures ouvrées comme la console le dérive (son contraire, jamais un autre couple), une
 * répartition seulement quand les réponses vont à l'équipe, sa personne lue dans l'espace du jeton ; le récapitulatif et la
 * page du oui les disent. 🔴 Sans eux, rien ne change.
 */
describe('prepare_campaign : les heures ouvrées, les réponses à l’équipe et leur répartition (B10, livraison 9b)', () => {
  it('🔴 sans eux, rien ne change : à toute heure, le rattrapage à toute heure, ni devenir ni répartition ; le récapitulatif le dit', async () => {
    const { d, crees, lus } = deps();
    const r = (await outil.executer(d, T, BASE, PERSONNE)) as Record<string, unknown>;
    expect(crees[0]).toMatchObject({ rattrapageHorsHoraires: true });
    for (const cle of ['businessHoursOnly', 'devenir', 'repondeur', 'assignation', 'assignationUserId']) expect(crees[0], cle).not.toHaveProperty(cle);
    expect(r).toMatchObject({ business_hours_only: false, replies_to: 'mba', assignment: null });
    expect(r).not.toHaveProperty('assignment_member_id');
    // Ni les membres ni les heures ne sont lus pour rien.
    expect(lus).toEqual([]);
  });

  it('🔴 business_hours_only : la préparation reçoit les heures ouvrées ET le rattrapage que la console en dérive, jamais un autre couple', async () => {
    for (const heures of [true, false]) {
      const { d, crees } = deps();
      const r = (await outil.executer(d, T, { ...BASE, business_hours_only: heures }, PERSONNE)) as Record<string, unknown>;
      // `entreeDeCreation` : `businessHoursOnly: heuresOuvrees`, `rattrapageHorsHoraires: !heuresOuvrees`.
      expect(crees[0]!.rattrapageHorsHoraires, String(heures)).toBe(!heures);
      expect(crees[0]!.businessHoursOnly === true, String(heures)).toBe(heures);
      expect(r.business_hours_only, String(heures)).toBe(heures);
    }
  });

  it('🔴 business_hours_only dans un espace qui n’ouvre jamais : refusé avant le plafond, rien n’est créé ; ses heures lues dans l’espace du jeton', async () => {
    const ferme = deps({ horaires: JAMAIS_OUVERT });
    await expect(outil.executer(ferme.d, T, { ...BASE, business_hours_only: true }, PERSONNE))
      .rejects.toMatchObject({ code: 'conflict', message: `business_hours_only : ${REFUS_HEURES_SANS_OUVERTURE}` });
    // La phrase dit l'espace dont les heures RÉGLÉES n'ouvrent aucun jour (relecture de la 9b), jamais « aucune heure » : un
    // espace qui n'en a réglé aucune prend celles du serveur, qui ouvrent.
    expect(REFUS_HEURES_SANS_OUVERTURE).toMatch(/^les heures d’ouverture réglées pour cet espace n’ouvrent aucun jour/);
    expect([ferme.crees, ferme.trace, ferme.lus]).toEqual([[], [], [`heures ${T}`]]);
    // Le même espace, sans les heures ouvrées : la campagne part à toute heure, ses heures ne sont pas lues.
    const toute = deps({ horaires: JAMAIS_OUVERT });
    await outil.executer(toute.d, T, BASE, PERSONNE);
    expect([toute.crees.length, toute.lus]).toEqual([1, []]);
  });

  it('replies_to « inbox » : les réponses à l’équipe ; « mba » : le répondeur automatique, posé ; le récapitulatif le dit', async () => {
    const equipe = deps();
    const r = (await outil.executer(equipe.d, T, { ...BASE, replies_to: 'inbox' }, PERSONNE)) as Record<string, unknown>;
    expect(equipe.crees[0]).toMatchObject({ devenir: 'inbox' });
    expect(equipe.crees[0]).not.toHaveProperty('repondeur');
    expect(r).toMatchObject({ replies_to: 'inbox', assignment: null });
    const auto = deps();
    const a = (await outil.executer(auto.d, T, { ...BASE, replies_to: 'mba' }, PERSONNE)) as Record<string, unknown>;
    expect(auto.crees[0]).toMatchObject({ devenir: 'mba' });
    expect(a.replies_to).toBe('mba');
  });

  it('🔴 replies_to « inbox » avec un répondeur : refusé par la règle de la route (`problemeDeRepondeur`), rien n’est créé', async () => {
    for (const args of [{ responder: 'agent', responder_agent_id: '66666666-6666-4666-8666-666666666666' }, { responder: 'mba' }]) {
      const { d, crees } = deps();
      await expect(outil.executer(d, T, { ...BASE, replies_to: 'inbox', ...args }, PERSONNE), JSON.stringify(args))
        .rejects.toThrow(/répondeur automatique prend la main/);
      expect(crees, JSON.stringify(args)).toHaveLength(0);
    }
  });

  it('🔴 assignment « personne » : un membre actif de l’espace, lu dans l’espace du jeton ; « tour_de_role » : sans personne', async () => {
    const une = deps();
    const r = (await outil.executer(une.d, T, { ...BASE, replies_to: 'inbox', assignment: 'personne', assignment_member_id: JULIEN }, PERSONNE)) as Record<string, unknown>;
    expect(une.crees[0]).toMatchObject({ devenir: 'inbox', assignation: 'personne', assignationUserId: JULIEN });
    expect(une.lus).toEqual([`membres ${T}`]);
    expect(r).toMatchObject({
      replies_to: 'inbox', assignment: 'personne', assignment_member_id: JULIEN, assignment_member_email: 'julien@exemple.test', assignment_member_name: 'Julien',
    });
    const tour = deps();
    const t = (await outil.executer(tour.d, T, { ...BASE, replies_to: 'inbox', assignment: 'tour_de_role' }, PERSONNE)) as Record<string, unknown>;
    expect(tour.crees[0]).toMatchObject({ devenir: 'inbox', assignation: 'tour_de_role' });
    expect(tour.crees[0]).not.toHaveProperty('assignationUserId');
    expect(tour.lus).toEqual([]);
    expect(t).toMatchObject({ assignment: 'tour_de_role' });
    expect(t).not.toHaveProperty('assignment_member_id');
  });

  it('🔴 l’identifiant de la personne en majuscules : la même personne, enregistrée sous l’identifiant de la base (relecture de la 9b)', async () => {
    const { d, crees } = deps();
    const r = (await outil.executer(d, T, { ...BASE, replies_to: 'inbox', assignment: 'personne', assignment_member_id: LUCAS.toUpperCase() }, PERSONNE)) as Record<string, unknown>;
    expect(crees[0]).toMatchObject({ assignation: 'personne', assignationUserId: LUCAS });
    expect(r).toMatchObject({ assignment_member_id: LUCAS, assignment_member_email: 'lucas@exemple.test', assignment_member_name: 'Lucas' });
  });

  it('🔴 la personne d’un autre espace, désactivée, invitée en attente ou inconnue : refusée avant le plafond, rien n’est créé', async () => {
    for (const id of [AILLEURS, PARTI, INVITE, '99999999-9999-4999-8999-999999999990']) {
      const { d, crees, trace, lus } = deps();
      await expect(outil.executer(d, T, { ...BASE, replies_to: 'inbox', assignment: 'personne', assignment_member_id: id }, PERSONNE), id)
        .rejects.toMatchObject({ code: 'not_found', message: expect.stringContaining('list_members') });
      expect([crees, trace, lus], id).toEqual([[], [], [`membres ${T}`]]);
    }
  });

  it('🔴 une répartition sans les réponses à l’équipe, une personne sans « personne » : refusées avant toute lecture ; « personne » sans personne : par la règle de la route', async () => {
    for (const args of [
      { assignment: 'personne', assignment_member_id: JULIEN }, { assignment: 'tour_de_role' }, { replies_to: 'mba', assignment: 'tour_de_role' },
      { replies_to: 'inbox', assignment_member_id: JULIEN }, { replies_to: 'inbox', assignment: 'tour_de_role', assignment_member_id: JULIEN },
      { assignment_member_id: JULIEN },
    ]) {
      const { d, crees, trace, lus } = deps();
      await expect(outil.executer(d, T, { ...BASE, ...args }, PERSONNE), JSON.stringify(args)).rejects.toMatchObject({ code: 'invalid_args' });
      expect([crees, trace, lus], JSON.stringify(args)).toEqual([[], [], []]);
    }
    const sans = deps();
    await expect(outil.executer(sans.d, T, { ...BASE, replies_to: 'inbox', assignment: 'personne' }, PERSONNE)).rejects.toThrow(/il faut la choisir/);
    expect(sans.crees).toHaveLength(0);
  });

  it('🔴 des valeurs hors des listes, ou d’une autre forme : refusées avant toute lecture, rien n’est créé', async () => {
    for (const args of [
      { business_hours_only: 'true' }, { business_hours_only: null }, { business_hours_only: 1 },
      { replies_to: 'team' }, { replies_to: 'agent' }, { replies_to: true },
      { replies_to: 'inbox', assignment: 'person' }, { replies_to: 'inbox', assignment: 'aucune' },
      { replies_to: 'inbox', assignment: 'personne', assignment_member_id: 'julien' }, { replies_to: 'inbox', assignment: 'personne', assignment_member_id: 42 },
    ]) {
      const { d, crees, trace, lus } = deps();
      await expect(outil.executer(d, T, { ...BASE, ...args }, PERSONNE), JSON.stringify(args)).rejects.toMatchObject({ code: 'invalid_args' });
      expect([crees, trace, lus], JSON.stringify(args)).toEqual([[], [], []]);
    }
    // `null` vaut une absence pour les trois listes, comme pour `responder`.
    const nuls = deps();
    await outil.executer(nuls.d, T, { ...BASE, replies_to: null, assignment: null, assignment_member_id: null }, PERSONNE);
    expect(nuls.crees[0]).not.toHaveProperty('devenir');
  });

  it('le récapitulatif dit ce que la campagne porte, relu en base, pas ce que Claude a demandé', async () => {
    const { d } = deps();
    const repo = d.campagnes.route.repo as unknown as { etatPourConfirmation: (t: string, id: string) => Promise<EtatConfirme | null> };
    const lire = repo.etatPourConfirmation;
    repo.etatPourConfirmation = async (t, id) => {
      const e = await lire(t, id);
      return e && { ...e, heuresOuvrees: true, devenir: 'inbox', assignation: 'personne', assignationUserId: PARTI, assignationEmail: null, assignationNom: null };
    };
    const r = (await outil.executer(d, T, BASE, PERSONNE)) as Record<string, unknown>;
    expect(r).toMatchObject({
      business_hours_only: true, replies_to: 'inbox', assignment: 'personne', assignment_member_id: PARTI, assignment_member_email: null, assignment_member_name: null,
    });
  });

  it('🔴 la page du oui dit les heures ouvrées, les réponses à l’équipe et la personne', async () => {
    const { d, oui } = deps();
    const r = (await outil.executer(d, T, { ...BASE, business_hours_only: true, replies_to: 'inbox', assignment: 'personne', assignment_member_id: JULIEN }, PERSONNE)) as { go_live: { go_live_id: string } };
    const v = await lireVue(oui.deps, T, r.go_live.go_live_id);
    const page = v.ok ? v.valeur.recapitulatif.join('\n') : `refusée : ${v.erreur}`;
    expect(page).toContain('Elle n’envoie que pendant les heures d’ouverture de l’espace');
    expect(page).toContain('réessayé une fois, pendant les heures d’ouverture de l’espace');
    expect(page).toContain('la conversation passe à l’équipe : aucun répondeur automatique ne lui répond, et elle arrive dans l’Inbox, assignée à « julien@exemple.test » (Julien) ; une conversation déjà assignée reste à qui la tient.');
  });

  it('le schéma annonce les trois réglages, en anglais, sous les valeurs que la route accepte', () => {
    const p = outil.entree.properties;
    expect(p.business_hours_only).toMatchObject({ type: 'boolean' });
    expect(p.business_hours_only?.description).toMatch(/Omitted: false/);
    // Les heures RÉGLÉES qui n'ouvrent aucun jour, pas « aucune heure » (relecture de la 9b).
    expect(p.business_hours_only?.description).toMatch(/Refused when the opening hours set for the workspace open no day/);
    expect(p.business_hours_only?.description).toMatch(/hours never set are the server's, which do open/);
    expect(p.replies_to).toMatchObject({ type: ['string', 'null'], enum: [...DEVENIRS, null] });
    expect(p.assignment).toMatchObject({ type: ['string', 'null'], enum: [...ASSIGNATIONS, null] });
    expect(p.assignment_member_id).toMatchObject({ type: ['string', 'null'], format: 'uuid' });
    expect(p.assignment_member_id?.description).toMatch(/list_members/);
    expect(outil.description).toMatch(/business_hours_only/);
    expect(outil.description).toMatch(/replies_to "inbox" gives them to the team, shared by assignment/);
    // Le modèle, ou un scénario (B10, livraison 9c) : ni l'un ni l'autre n'est requis seul, l'outil refuse l'absence des deux.
    expect(outil.entree.required).toBeUndefined();
  });
});

/**
 * LA CAMPAGNE DE SCÉNARIO DEPUIS CLAUDE (B10, livraison 9c, décision de Julien du 2026-12-02) : `prepare_campaign` prend un
 * scénario (`workflowId` côté route), comme l'assistant de la console ; chaque destinataire démarre le scénario, qui ouvre par
 * son modèle. Les mêmes refus que la console, par la même règle (`refusDOuverture`) ; les variables de son modèle
 * d'ouverture, comme pour une campagne de modèle ; les réglages des 8d et 9b qui valent pour un scénario, et le refus de
 * ceux qui n'y valent pas (le scénario répond lui-même) ; la page du oui dit tout ce que le scénario enverra.
 */
describe('prepare_campaign : la campagne de scénario (B10, livraison 9c)', () => {
  const CIBLE = { tags: ['retard'] };
  /** Les lectures du modèle chez Meta, comptées. */
  const meta = (d: DepsMcp): string[] => {
    const lues: string[] = [];
    const m = d.campagnes.modeles as unknown as { lireModele: (t: string, n: string, l: string) => Promise<LectureModele> };
    const lire = m.lireModele;
    m.lireModele = async (t, n, l) => { lues.push(`${n} (${l})`); return lire(t, n, l); };
    return lues;
  };

  it('🔴 un scénario au lieu du modèle : la campagne le démarre, sous le nom de la route, et ouvre par son modèle lu chez Meta', async () => {
    for (const ref of [SC.relance, 'scn_t_relance']) {
      const { d, crees, trace, lus } = deps({ modele: { statut: 'approuve', categorie: 'marketing', variables: 1 } });
      const lues = meta(d);
      const r = (await outil.executer(d, T, { ...CIBLE, scenario: ref, variables: VARIABLES }, PERSONNE)) as Record<string, unknown>;
      // Le scénario sous `workflowId`, aucun modèle (la route n'en lit aucun), la catégorie de son modèle d'ouverture chez Meta.
      expect(crees[0], ref).toMatchObject({ workflowId: SC.relance, templateName: '', templateLanguage: '', category: 'marketing', paramMapping: VARIABLES, name: 'Relance panier (assistant)' });
      expect(lues, ref).toEqual(['relance_panier (fr)']);
      expect(lus, ref).toEqual([`scenario ${T}`]);
      expect(trace, ref).toEqual(['plafond', 'creation', 'code']);
      // Le récapitulatif : le modèle qui ouvre, le scénario et sa version relus en base ; rien de ce qui ne vaut pas pour lui.
      expect(r, ref).toMatchObject({
        template: 'relance_panier (fr)', category: 'marketing', scenario: { id: SC.relance, name: 'Relance panier', version: 3, published_at: '2026-12-01T09:00:00.000Z' },
      });
      for (const cle of ['responder', 'replies_to', 'assignment', 'assignment_member_id', 'retry_failures']) expect(r, `${ref} ${cle}`).not.toHaveProperty(cle);
    }
  });

  it('🔴 les refus de la console, par la même règle : la phrase de la route, avant le plafond et Meta, rien n’est créé', async () => {
    // Les phrases de la console, qu'un refus de la route rend tel quel.
    const PHRASES: Record<string, RegExp> = {
      [SC.session]: /ouvre par un message rapide, une question ou un formulaire/, [SC.attente]: /attend avant son premier envoi/,
      [SC.saut]: /saute vers un autre scénario/, [SC.ambigu]: /plusieurs templates différents/, [SC.sansNom]: /n'est pas encore choisi/,
    };
    for (const id of [SC.session, SC.attente, SC.saut, SC.ambigu, SC.sansNom]) {
      const { d, crees, trace } = deps();
      const lues = meta(d);
      // La route de la console, sur le même scénario : 400, et sa phrase.
      const route = await preparerCampagne(
        { category: 'utility', phoneNumberId: 'pn-1', name: 'console', workflowId: id, contactIds: [C1] }, T, d.campagnes.route as unknown as PreparationCampagneDeps,
      );
      expect(route.ok ? null : route.status, id).toBe(400);
      const phrase = route.ok ? '' : (route.body as { error: string }).error;
      expect(phrase, id).toMatch(PHRASES[id]!);
      await expect(outil.executer(d, T, { ...CIBLE, scenario: id }, PERSONNE), id).rejects.toMatchObject({ code: 'invalid_args', message: phrase });
      expect([crees, trace, lues], id).toEqual([[], [], []]);
    }
  });

  it('🔴 un scénario qui ouvre en RCS, jamais publié, d’un autre espace ou inconnu : refusé avant le plafond, rien n’est créé', async () => {
    const cas: Array<[string, string, RegExp]> = [
      [SC.rcs, 'invalid_args', /ouvre par un message RCS/], [SC.vide, 'conflict', /pas de version publiée.*propose_go_live/],
      [SC.ailleurs, 'not_found', /list_scenarios/], ['scn_a_relance', 'not_found', /list_scenarios/], ['c0c0c0c0-0000-4000-8000-0000000000ff', 'not_found', /list_scenarios/],
    ];
    for (const [ref, code, phrase] of cas) {
      const { d, crees, trace, lus } = deps();
      const lues = meta(d);
      await expect(outil.executer(d, T, { ...CIBLE, scenario: ref }, PERSONNE), ref).rejects.toMatchObject({ code, message: expect.stringMatching(phrase) });
      // Lu dans l'espace du JETON, jamais dans celui du scénario.
      expect([crees, trace, lues, lus], ref).toEqual([[], [], [], [`scenario ${T}`]]);
    }
  });

  it('🔴 hors de l’offre des scénarios : refusé avec le lien de l’offre, avant toute lecture du scénario', async () => {
    const { d, crees, lus } = deps();
    (d as unknown as { offres: unknown }).offres = { offreDe: async () => ({ droits: { fonctions: new Set(['console']) } }) };
    await expect(outil.executer(d, T, { ...CIBLE, scenario: SC.relance }, PERSONNE)).rejects.toMatchObject({ code: 'plan_required', precisions: { action: expect.stringContaining('/offre') } });
    expect([crees, lus]).toEqual([[], []]);
    // La même phrase que la route, au même statut.
    const route = await preparerCampagne({ category: 'utility', phoneNumberId: 'pn-1', name: 'x', workflowId: SC.relance, contactIds: [C1] }, T, {
      ...(d.campagnes.route as unknown as PreparationCampagneDeps), offres: { offreDe: async () => ({ droits: { fonctions: new Set(['console']) } }) },
    } as unknown as PreparationCampagneDeps);
    expect(route.ok ? null : route.status).toBe(STATUT_REFUS_OFFRE);
  });

  it('🔴 un scénario ET un modèle, ou un réglage de la réponse : refusés avant toute lecture, rien n’est créé', async () => {
    for (const args of [
      { template_name: 'promo' }, { template_language: 'fr' }, { template_name: 'promo', template_language: 'fr' },
      { replies_to: 'inbox' }, { replies_to: 'mba' }, { assignment: 'tour_de_role' }, { assignment_member_id: JULIEN },
      { responder: 'mba' }, { responder: 'agent', responder_agent_id: '66666666-6666-4666-8666-666666666666' }, { responder_agent_id: '66666666-6666-4666-8666-666666666666' },
    ]) {
      const { d, crees, trace, lus } = deps();
      await expect(outil.executer(d, T, { ...CIBLE, scenario: SC.relance, ...args }, PERSONNE), JSON.stringify(args)).rejects.toMatchObject({ code: 'invalid_args' });
      expect([crees, trace, lus], JSON.stringify(args)).toEqual([[], [], []]);
    }
    // `null` vaut une absence ; sans scénario ni modèle, le modèle est exigé comme avant.
    const nuls = deps();
    await outil.executer(nuls.d, T, { ...CIBLE, scenario: SC.relance, variables: VARIABLES, template_name: null, replies_to: null, responder: null }, PERSONNE);
    expect(nuls.crees[0]).toMatchObject({ workflowId: SC.relance });
    await expect(outil.executer(deps().d, T, CIBLE, PERSONNE)).rejects.toThrow(/template_name/);
  });

  it('les variables de son modèle d’ouverture : données, elles priment ; omises, les champs de son bloc d’ouverture, s’ils les couvrent', async () => {
    const bloc = deps();
    await outil.executer(bloc.d, T, { ...CIBLE, scenario: SC.champs }, PERSONNE);
    expect(bloc.crees[0]!.paramMapping).toEqual([{ position: 1, source: { type: 'attribute', key: 'name' } }]);
    const donnees = deps();
    const fixe = [{ position: 1, source: { type: 'literal', value: 'Bonjour' } }];
    await outil.executer(donnees.d, T, { ...CIBLE, scenario: SC.champs, variables: fixe }, PERSONNE);
    expect(donnees.crees[0]!.paramMapping).toEqual(fixe);
    // Un modèle à une variable, que ni Claude ni le bloc ne remplissent : Meta refuserait chaque message.
    const rien = deps();
    await expect(outil.executer(rien.d, T, { ...CIBLE, scenario: SC.relance }, PERSONNE)).rejects.toThrow(/modèle d’ouverture du scénario relance_panier attend 1 variable/);
    expect(rien.crees).toHaveLength(0);
  });

  it('🔴 les réglages des 8d et 9b qui valent pour un scénario partent comme dans la console : le débit, le réessai, les heures ouvrées', async () => {
    const { d, crees } = deps();
    const r = (await outil.executer(d, T, { ...CIBLE, scenario: SC.relance, variables: VARIABLES, rate_per_minute: 20, retry_failures: false, business_hours_only: true }, PERSONNE)) as Record<string, unknown>;
    expect(crees[0]).toMatchObject({ ratePerMinute: 20, reessayer: false, businessHoursOnly: true, rattrapageHorsHoraires: false });
    for (const cle of ['devenir', 'repondeur', 'assignation', 'assignationUserId']) expect(crees[0], cle).not.toHaveProperty(cle);
    expect(r).toMatchObject({ rate_per_minute: 20, business_hours_only: true });
    // 🔴 Le réessai ne touche aucun message d'un scénario : le récapitulatif ne l'annonce pas (relecture de la 9c).
    expect(r).not.toHaveProperty('retry_failures');
    // À leurs défauts, ceux de la console : 60 par minute, le réessai coché, à toute heure.
    const defauts = deps();
    await outil.executer(defauts.d, T, { ...CIBLE, scenario: SC.relance, variables: VARIABLES }, PERSONNE);
    expect(defauts.crees[0]).toMatchObject({ ratePerMinute: 60, reessayer: true, rattrapageHorsHoraires: true });
    expect(defauts.crees[0]).not.toHaveProperty('businessHoursOnly');
  });

  it('🔴 la page du oui dit le scénario et sa version, son ouverture et ses variables, et chaque envoi de son parcours, hors de WhatsApp compris', async () => {
    const { d, oui } = deps();
    const r = (await outil.executer(d, T, { ...CIBLE, scenario: SC.relance, variables: VARIABLES }, PERSONNE)) as { go_live: { go_live_id: string; bouton: string } };
    const v = await lireVue(oui.deps, T, r.go_live.go_live_id);
    if (!v.ok) throw new Error(v.erreur);
    expect(v.valeur.libelle).toBe('Lancer le scénario pour 2 contacts');
    const page = v.valeur.recapitulatif;
    expect(page[0]).toBe('La campagne démarre le scénario « Relance panier » (sa version 3, publiée le 1 décembre 2026) pour 2 contacts, dès votre clic. Un message parti ne se rattrape pas.');
    expect(page).toContain('Il ouvre par le modèle « relance_panier » (fr, utility), avec {{1}} = le nom du contact.');
    expect(page).toContain('Selon chaque contact et ses réponses, son parcours peut ensuite lui envoyer : le message « Merci, à bientôt ! » ; le modèle « suivi_commande » (fr).');
    const tout = page.join('\n');
    expect(tout).toContain('Hors de WhatsApp, il fait partir l’appel « Chercher une commande » (GET api.boutique.fr)');
    expect(tout).toContain('l’e-mail « Confirmation », de contact@boutique.fr à l’adresse du champ « email » du contact');
    expect(tout).toContain('Il peut passer la conversation à l’équipe (« Assigner à un agent »).');
    expect(tout).toContain('Quand un contact répond, le scénario lui répond tant que son parcours attend une réponse');
  });

  it('🔴 le numéro d’un scénario : le plus ancien de l’espace, celui d’où son moteur envoie ; un autre est refusé en le nommant (relecture de la 9c)', async () => {
    const LISTE = [
      { id: 'pn-1', displayPhoneNumber: '+33 5 25 68 02 47', verifiedName: 'Démo' }, { id: 'pn-2', displayPhoneNumber: '+33 6 11 22 33 44', verifiedName: 'Boutique' },
    ];
    // Plusieurs numéros, aucun demandé : pas de refus, le plus ancien (`getTenantPhoneNumberId`), que le récapitulatif nomme.
    const sans = deps({ numerosListe: LISTE, numeros: ['pn-2', 'pn-1'] });
    const r = (await outil.executer(sans.d, T, { ...CIBLE, scenario: SC.relance, variables: VARIABLES }, PERSONNE)) as Record<string, unknown>;
    expect(sans.crees[0]).toMatchObject({ phoneNumberId: 'pn-2' });
    expect(r.phone_number).toBe('+33 6 11 22 33 44');
    // Le même, demandé : accepté.
    const meme = deps({ numerosListe: LISTE, numeros: ['pn-2', 'pn-1'] });
    await outil.executer(meme.d, T, { ...CIBLE, scenario: SC.relance, variables: VARIABLES, phone_number_id: 'pn-2' }, PERSONNE);
    expect(meme.crees[0]).toMatchObject({ phoneNumberId: 'pn-2' });
    // Un autre, de l'espace ou non : refusé avant le plafond et Meta, en nommant le numéro d'où le scénario enverrait.
    for (const demande of ['pn-1', 'pn-inconnu']) {
      const autre = deps({ numerosListe: LISTE, numeros: ['pn-2', 'pn-1'] });
      const lues = meta(autre.d);
      await expect(outil.executer(autre.d, T, { ...CIBLE, scenario: SC.relance, variables: VARIABLES, phone_number_id: demande }, PERSONNE), demande)
        .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringMatching(/plus ancien numéro de l’espace \(pn-2 = \+33 6 11 22 33 44\)/) });
      expect([autre.crees, autre.trace, lues], demande).toEqual([[], [], []]);
    }
    // Une campagne de modèle, elle, choisit toujours son numéro : sans phone_number_id, refusée avec la liste.
    await expect(outil.executer(deps({ numerosListe: LISTE }).d, T, BASE, PERSONNE)).rejects.toThrow(/plusieurs numéros WhatsApp/);
  });

  it('🔴 le scénario republié pendant la préparation : le brouillon neuf est retiré, l’ancien reste, aucun oui (relecture de la 9c)', async () => {
    const { d, crees, supprimes, poses } = deps({ ancien: { tenant: T, confirme: true, status: 'draft' } });
    const repo = d.campagnes.route.repo as unknown as { etatPourConfirmation: (t: string, id: string) => Promise<EtatConfirme | null> };
    const lire = repo.etatPourConfirmation;
    // Entre la lecture de l'outil et la création, un bloc de plus en ligne : la base relit ce graphe-là.
    const encore: WorkflowNode = { id: 'm9', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Encore' } };
    repo.etatPourConfirmation = async (t, id) => {
      const e = await lire(t, id);
      return e?.scenario && id === NEUF ? { ...e, scenario: { ...e.scenario, graphe: { ...e.scenario.graphe, nodes: [...e.scenario.graphe.nodes, encore] } } } : e;
    };
    await expect(outil.executer(d, T, { ...CIBLE, scenario: SC.relance, variables: VARIABLES, replaces: ANCIEN }, PERSONNE))
      .rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/« Relance panier » a changé pendant la préparation/) });
    expect(crees).toHaveLength(1);
    // Le neuf seul : l'ancien brouillon n'est jamais retiré sur ce refus (deux brouillons au pire, jamais zéro).
    expect(supprimes).toEqual([NEUF]);
    expect(poses).toEqual([]);
    // Supprimé entre-temps : la colonne vidée par la clé étrangère, le même refus.
    const vide = deps();
    const r2 = vide.d.campagnes.route.repo as unknown as { etatPourConfirmation: (t: string, id: string) => Promise<EtatConfirme | null> };
    const lire2 = r2.etatPourConfirmation;
    r2.etatPourConfirmation = async (t, id) => { const e = await lire2(t, id); return e && { ...e, workflowId: null, scenario: null }; };
    await expect(outil.executer(vide.d, T, { ...CIBLE, scenario: SC.relance, variables: VARIABLES }, PERSONNE)).rejects.toMatchObject({ code: 'conflict' });
    expect(vide.supprimes).toEqual([NEUF]);
  });

  it('🔴 un champ du bloc d’ouverture que l’espace n’a pas : nommé dans le refus, rien n’est créé (relecture de la 9c)', async () => {
    const { d, crees } = deps({ champs: [] });
    await expect(outil.executer(d, T, { ...CIBLE, scenario: SC.ville }, PERSONNE))
      .rejects.toMatchObject({ code: 'not_found', message: expect.stringMatching(/champ inconnu \(ville\) choisi dans le bloc d’ouverture du scénario/) });
    expect(crees).toEqual([]);
    // Le champ existe, et les fiches le portent : la campagne se prépare avec les champs de son bloc.
    const ok = deps({ champs: ['ville'] });
    (ok.d.campagnes.route.repo as unknown as { listContactsForBuildByIds: (t: string, ids: string[]) => Promise<BuildContact[]> }).listContactsForBuildByIds = async (_t, ids) =>
      [contact(C1, 'opted_in', 'Léa'), contact(C2, 'unknown', 'Hugo')].map((c) => ({ ...c, fields: { ville: 'Lyon' } })).filter((c) => ids.includes(c.id));
    await outil.executer(ok.d, T, { ...CIBLE, scenario: SC.ville }, PERSONNE);
    expect(ok.crees[0]!.paramMapping).toEqual([{ position: 1, source: { type: 'field', key: 'ville' } }]);
  });

  it('le schéma annonce le scénario, sous les bornes des outils de scénario, et ni le modèle ni le scénario n’est requis seul', () => {
    const p = outil.entree.properties;
    expect(p.scenario).toMatchObject({ type: 'string', minLength: 1, maxLength: 100 });
    expect(p.scenario?.description).toMatch(/PUBLISHED version, read at each start and at each next step/);
    expect(p.template_name?.description).toMatch(/Required without scenario, refused with it/);
    expect(p.variables?.description).toMatch(/fields chosen in its opening block/);
    expect(p.retry_failures?.description).toMatch(/reaches none of the scenario's messages/);
    // Les heures ouvrées et le numéro d'un scénario (relecture de la 9c).
    expect(p.business_hours_only?.description).toMatch(/With scenario, only the starts wait for the opening hours: the next steps of the scenario leave at their own time, unless a Wait block is set to the opening hours/);
    expect(p.phone_number_id?.description).toMatch(/With scenario, the campaign sends from the workspace's oldest number, the one its scenario sends from/);
    expect(outil.description).toMatch(/Or a scenario campaign/);
    expect(outil.description).toMatch(/summary leaves out the retry, which reaches none of its messages; it sends from the workspace's oldest number/);
    expect(outil.entree.required).toBeUndefined();
  });

  /**
   * 🔴 LA CAMPAGNE FIGÉE SUR SON MODÈLE D'OUVERTURE (B10, livraison 9d, décision de Julien du 2026-12-03) : la préparation de
   * la route pose l'ouverture du graphe qu'elle juge, et l'outil vérifie que c'est celle du modèle qu'il a lu chez Meta. Le
   * récapitulatif, la page et la description disent la règle.
   */
  it('🔴 (9d) créée figée sur l’ouverture du scénario jugé ; le récapitulatif dit la règle ; une campagne de modèle n’a rien de figé', async () => {
    const { d, crees } = deps();
    const r = (await outil.executer(d, T, { ...CIBLE, scenario: SC.relance, variables: VARIABLES }, PERSONNE)) as Record<string, unknown>;
    expect(crees[0]!.ouvertureFigee).toEqual({ ouverture: 'whatsapp_template', modele: 'relance_panier', langue: 'fr' });
    expect(r).toMatchObject({
      scenario: {
        opening_rule: 'Frozen on this opening, its variables and its category: if the scenario is published again with another opening '
          + 'template (or no longer opens with it), the next recipients receive nothing, and get_campaign gives the reason for each.',
      },
    });
    const modele = deps();
    const rm = (await outil.executer(modele.d, T, BASE, PERSONNE)) as Record<string, unknown>;
    expect(modele.crees[0]).not.toHaveProperty('ouvertureFigee');
    expect(rm).not.toHaveProperty('scenario');
  });

  it('🔴 (9d) la page du oui dit la règle nouvelle, plus la phrase d’avant', async () => {
    const { d, oui } = deps();
    const r = (await outil.executer(d, T, { ...CIBLE, scenario: SC.relance, variables: VARIABLES }, PERSONNE)) as { go_live: { go_live_id: string } };
    const v = await lireVue(oui.deps, T, r.go_live.go_live_id);
    if (!v.ok) throw new Error(v.erreur);
    expect(v.valeur.recapitulatif).toContain('La campagne est figée sur cette ouverture, ses variables et sa catégorie : si le scénario est '
      + 'republié avec un autre modèle d’ouverture (ou s’il n’ouvre plus ainsi), les contacts suivants ne reçoivent rien, et la campagne dit '
      + 'pourquoi pour chacun.');
    expect(v.valeur.recapitulatif.join('\n')).not.toMatch(/c’est ce nouveau modèle qui partira/);
  });

  it('🔴 (9d) l’ouverture figée par la route n’est pas celle du modèle que l’outil a lu chez Meta : refusé, le brouillon neuf retiré', async () => {
    const { d, crees, supprimes, poses } = deps();
    // La route relit le scénario republié avec un autre modèle d'ouverture, quand la relecture après la création retrouve le
    // graphe que l'outil a jugé : seule l'ouverture figée trahit la course.
    const route = d.campagnes.route as unknown as { getWorkflowGraph: (id: string, t: string) => Promise<WorkflowGraph | null> };
    route.getWorkflowGraph = async () => ({ nodes: [OUVRANT('promo_noel'), ...RELANCE.nodes.slice(1)], edges: RELANCE.edges });
    await expect(outil.executer(d, T, { ...CIBLE, scenario: SC.relance, variables: VARIABLES }, PERSONNE))
      .rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/« Relance panier » a changé pendant la préparation/) });
    expect(crees[0]!.ouvertureFigee).toMatchObject({ modele: 'promo_noel' });
    expect(supprimes).toEqual([NEUF]);
    expect(poses).toEqual([]);
  });

  it('(9d) le schéma et la description disent qu’une autre ouverture ne part pas', () => {
    expect(outil.entree.properties.scenario?.description).toMatch(/as long as it opens with the same template; with another opening template, the next recipients receive nothing/);
    expect(outil.description).toMatch(/the campaign is frozen on that opening template: published again with another one, the next recipients receive nothing, and get_campaign says why/);
  });
});

/**
 * 🔴 UN MODÈLE « UN DOCUMENT PAR DESTINATAIRE » N'OUVRE PAS UNE CAMPAGNE (lot C du plan du 2026-12-18, relecture du lot B) :
 * le moteur refusait chaque contact APRÈS le clic, sur une campagne créée. Refusé ici, avant le brouillon, et seulement
 * quand la marque mord : un en-tête DOCUMENT hors carrousel.
 */
describe('prepare_campaign : un modèle marqué « un document par destinataire »', () => {
  const MARQUE: ParamHint[] = [{ position: 0, source: { type: 'variable', key: 'document' } }];
  const DE_FICHE: ParamHint[] = [{ position: 0, source: { type: 'field', key: 'hs_calc_document' } }];
  const resume = (name: string, headerFormat: string | null, isCarousel = false) =>
    ({ id: 'x', name, language: 'fr', status: 'APPROVED', category: 'UTILITY', body: 'x', headerFormat, isCarousel, editable: true }) as TemplateSummary;

  it('🔴 marqué par l’API, à en-tête DOCUMENT : refusé avant le brouillon, la phrase dit comment l’envoyer ; ses sources lues dans l’espace du jeton', async () => {
    const { d, crees, indicesLus } = deps({ indices: { retard_livraison: MARQUE }, liste: [resume('retard_livraison', 'DOCUMENT')] });
    await expect(outil.executer(d, T, BASE, PERSONNE)).rejects.toThrow(expect.objectContaining({
      code: 'conflict', message: expect.stringContaining('send_template_to_contact et document_url'),
    }));
    expect(crees).toEqual([]);
    expect(indicesLus).toEqual([`${T}/retard_livraison/fr`]);
  });

  it('🔴 son document vient d’un champ de la fiche : refusé aussi, il ne part que d’un scénario', async () => {
    const { d, crees } = deps({ indices: { retard_livraison: DE_FICHE }, liste: [resume('retard_livraison', 'DOCUMENT')] });
    await expect(outil.executer(d, T, BASE, PERSONNE)).rejects.toThrow(/champ « hs_calc_document » de la fiche/);
    expect(crees).toEqual([]);
  });

  it('une marque restée sur un modèle sans en-tête Document, ou un modèle sans marque : la campagne se prépare', async () => {
    const reste = deps({ indices: { retard_livraison: MARQUE }, liste: [resume('retard_livraison', 'IMAGE')] });
    await outil.executer(reste.d, T, BASE, PERSONNE);
    expect(reste.crees).toHaveLength(1);
    const sans = deps({ liste: [resume('retard_livraison', 'DOCUMENT')] });
    await outil.executer(sans.d, T, BASE, PERSONNE);
    expect(sans.crees).toHaveLength(1);
  });

  it('🔴 une campagne de scénario dont le modèle d’ouverture est marqué par l’API : refusée ; prise sur un champ de la fiche, elle passe', async () => {
    const SCN = { tags: ['retard'], scenario: SC.relance, variables: VARIABLES };
    const api = deps({ indices: { relance_panier: MARQUE }, liste: [resume('relance_panier', 'DOCUMENT')] });
    await expect(outil.executer(api.d, T, SCN, PERSONNE)).rejects.toThrow(/son modèle d’ouverture « relance_panier » \(fr\) attend le PDF de chaque destinataire/);
    expect(api.crees).toEqual([]);
    const fiche = deps({ indices: { relance_panier: DE_FICHE }, liste: [resume('relance_panier', 'DOCUMENT')] });
    await outil.executer(fiche.d, T, SCN, PERSONNE);
    expect(fiche.crees).toHaveLength(1);
  });
});
